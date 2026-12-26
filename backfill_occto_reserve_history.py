#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Resumable monthly backfill for OCCTO type-02 wide-area reserve CSVs.

Each public download request is limited to 31 calendar days. The current
OCCTO wide-area reserve disclosure system began operation on 2022-03-24, so
that is the earliest date this importer attempts. The importer requests one
calendar month at a time and keeps type 02 and type 05 snapshots independent.
"""
from __future__ import annotations

import argparse
import calendar
import json
import sys
import tempfile
import time
from datetime import date, datetime, time as day_time, timedelta
from pathlib import Path
from typing import Any

from fetch_occto_reserve import (
    ARCHIVE_DIR,
    ALL_AREAS,
    DATA_TYPES,
    JST,
    archive_daily_records,
    fetch_raw_csv,
    parse_csv_text,
)

STATE_PATH = ARCHIVE_DIR / "backfill_02_state.json"
HISTORY_START_DATE = date(2022, 3, 24)
DATA_TYPE = "02"
DATA_TYPE_NAME = DATA_TYPES["next"][1]


def minimum_download_date(today: date) -> date:
    """Earliest date covered by the current OCCTO public disclosure system."""
    return HISTORY_START_DATE


def monthly_windows(start: date, end: date) -> list[tuple[date, date]]:
    """Split an inclusive date range into calendar months (never over 31 days)."""
    if end < start:
        raise ValueError("終了日は開始日以降にしてください")
    windows: list[tuple[date, date]] = []
    cursor = start
    while cursor <= end:
        month_last = date(cursor.year, cursor.month, calendar.monthrange(cursor.year, cursor.month)[1])
        window_end = min(month_last, end)
        if (window_end - cursor).days + 1 > 31:
            raise AssertionError("OCCTO要求期間が31日を超えています")
        windows.append((cursor, window_end))
        cursor = window_end + timedelta(days=1)
    return windows


def load_state(path: Path = STATE_PATH) -> dict[str, Any]:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        payload = {}
    if not isinstance(payload, dict):
        payload = {}
    completed = payload.get("completedRequests")
    errors = payload.get("lastErrors")
    payload["completedRequests"] = completed if isinstance(completed, dict) else {}
    payload["lastErrors"] = errors if isinstance(errors, dict) else {}
    payload.setdefault("schemaVersion", 1)
    payload.setdefault("source", "OCCTO 広域予備率ブロック情報（翌日・当日）")
    return payload


def write_state(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary: str | None = None
    try:
        with tempfile.NamedTemporaryFile(
            "w", encoding="utf-8", dir=path.parent, delete=False
        ) as handle:
            json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
            handle.write("\n")
            temporary = handle.name
        Path(temporary).replace(path)
    except Exception:
        if temporary:
            Path(temporary).unlink(missing_ok=True)
        raise


def request_key(start: date, end: date) -> str:
    return f"{start.isoformat()}_{end.isoformat()}"


def validate_daily_shape(rows: list[dict[str, Any]], expected_dates: list[date]) -> None:
    """Require one row per area and half-hour interval for every requested day."""
    expected_times = {
        f"{minute // 60:02d}:{minute % 60:02d}"
        for minute in range(30, 1441, 30)
    }
    rows_by_day: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        rows_by_day.setdefault(str(row.get("targetDate", "")), []).append(row)
    for expected_day in expected_dates:
        day_text = expected_day.isoformat()
        day_rows = rows_by_day.get(day_text, [])
        areas = {str(row.get("area", "")) for row in day_rows}
        times = {str(row.get("time", "")) for row in day_rows}
        pairs = {(str(row.get("area", "")), str(row.get("time", ""))) for row in day_rows}
        if (
            len(day_rows) != len(ALL_AREAS) * 48
            or areas != set(ALL_AREAS)
            or times != expected_times
            or len(pairs) != len(ALL_AREAS) * 48
        ):
            raise RuntimeError(
                f"{day_text}: 30分値の完全性チェック失敗 "
                f"(rows={len(day_rows)}/480, areas={len(areas)}/10, "
                f"intervals={len(times)}/48, unique area×time={len(pairs)}/480)"
            )


def archived_day(day: date, archive_dir: Path = ARCHIVE_DIR) -> bool:
    """True only when that date already has a type-02 source snapshot."""
    path = archive_dir / f"{day.isoformat()}.json"
    if not path.is_file():
        return False
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
        source = payload.get("sources", {}).get(DATA_TYPE, {})
        records = source.get("records", []) if isinstance(source, dict) else []
        return isinstance(records, list) and bool(records)
    except (OSError, ValueError, AttributeError):
        return False


def run_backfill(
    start: date,
    end: date,
    *,
    max_requests: int = 1,
    force: bool = False,
    sleep_seconds: float = 2.0,
    archive_dir: Path = ARCHIVE_DIR,
    state_path: Path = STATE_PATH,
) -> dict[str, Any]:
    if max_requests < 1:
        raise ValueError("--max-requests は1以上にしてください")
    state = load_state(state_path)
    completed = state["completedRequests"]
    errors = state["lastErrors"]
    attempted = successful = skipped = failed = imported = changed = 0
    pending: list[str] = []

    for window_start, window_end in monthly_windows(start, end):
        key = request_key(window_start, window_end)
        prior = completed.get(key)
        if not force and isinstance(prior, dict):
            if prior.get("dateFrom") == window_start.isoformat() and prior.get("dateTo") == window_end.isoformat():
                skipped += 1
                continue

        expected_days = (window_end - window_start).days + 1
        already_archived = sum(
            1 for offset in range(expected_days)
            if archived_day(window_start + timedelta(days=offset), archive_dir)
        )
        if not force and already_archived == expected_days:
            completed[key] = {
                "dateFrom": window_start.isoformat(),
                "dateTo": window_end.isoformat(),
                "days": expected_days,
                "coverageDays": already_archived,
                "points": None,
                "completedAt": datetime.now(JST).isoformat(timespec="seconds"),
                "method": "existing-daily-archive",
            }
            errors.pop(key, None)
            skipped += 1
            continue

        if attempted >= max_requests:
            pending.append(key)
            continue

        attempted += 1
        requested_at = datetime.now(JST).isoformat(timespec="seconds")
        try:
            start_dt = datetime.combine(window_start, day_time.min)
            end_dt = datetime.combine(window_end, day_time.min)
            # Retry transient OCCTO/network responses without marking the month
            # complete. Keep parsing in the retry block because an incomplete
            # download can return a syntactically valid but truncated CSV.
            last_error: Exception | None = None
            for retry_index in range(3):
                try:
                    csv_text, download_meta = fetch_raw_csv(
                        start_dt,
                        end_dt,
                        data_type=DATA_TYPE,
                        data_type_name=DATA_TYPE_NAME,
                    )
                    columns, parsed_rows, source_update = parse_csv_text(csv_text)
                    last_error = None
                    break
                except Exception as exc:
                    last_error = exc
                    if retry_index >= 2:
                        raise
                    wait_seconds = 5 * (2 ** retry_index)
                    print(
                        f"[RETRY] OCCTO {window_start}〜{window_end}: "
                        f"{type(exc).__name__}: {exc} / {wait_seconds}秒後に再試行"
                    )
                    time.sleep(wait_seconds)
            if last_error is not None:
                raise last_error
            in_range_rows = [
                row for row in parsed_rows
                if window_start.isoformat() <= str(row.get("targetDate", "")) <= window_end.isoformat()
            ]
            covered_dates = sorted({
                str(row.get("targetDate"))
                for row in in_range_rows
                if row.get("targetDate")
            })
            missing_dates = [
                (window_start + timedelta(days=offset)).isoformat()
                for offset in range(expected_days)
                if (window_start + timedelta(days=offset)).isoformat() not in set(covered_dates)
            ]
            if not in_range_rows:
                raise RuntimeError("指定期間内のCSVレコードが0件です")
            if missing_dates:
                raise RuntimeError(
                    f"CSVの対象日が不足しています（{len(missing_dates)}/{expected_days}日、"
                    f"例: {', '.join(missing_dates[:5])}）。不完全な月は完了扱いにしません"
                )
            validate_daily_shape(
                in_range_rows,
                [window_start + timedelta(days=offset) for offset in range(expected_days)],
            )

            archive_meta = {
                "updated": requested_at,
                "sourceDataUpdated": source_update,
                "sourcePageTitle": "広域予備率情報表示（翌日・当日）",
                "sourcePageUrl": "https://web-kohyo.occto.or.jp/kks-web-public/",
                "downloadPageTitle": "情報ダウンロード",
                "downloadPageUrl": "https://web-kohyo.occto.or.jp/kks-web-public/download",
                "downloadedFileName": download_meta.get("downloadedFileName"),
                "requestUrl": download_meta.get("requestUrl"),
                "queryDateFrom": window_start.strftime("%Y/%m/%d"),
                "queryDateTo": window_end.strftime("%Y/%m/%d"),
                "dataTypeName": DATA_TYPE_NAME,
            }
            archive_result = archive_daily_records(
                in_range_rows, DATA_TYPE, archive_meta, archive_dir
            )
            completed[key] = {
                "dateFrom": window_start.isoformat(),
                "dateTo": window_end.isoformat(),
                "days": expected_days,
                "coverageDays": len(covered_dates),
                "points": len(in_range_rows),
                "firstDate": covered_dates[0],
                "lastDate": covered_dates[-1],
                "changedDays": archive_result["changed_days"],
                "sourceDataUpdated": source_update,
                "requestUrl": download_meta.get("requestUrl"),
                "completedAt": requested_at,
            }
            errors.pop(key, None)
            successful += 1
            imported += len(in_range_rows)
            changed += archive_result["changed_days"]
            print(
                f"[OK] OCCTO 02 {window_start}〜{window_end}: "
                f"{len(in_range_rows):,}行 / {len(covered_dates)}/{expected_days}日"
            )
            print(f"[CSV] {' | '.join(columns)}")
        except Exception as exc:
            failed += 1
            errors[key] = {
                "dateFrom": window_start.isoformat(),
                "dateTo": window_end.isoformat(),
                "at": requested_at,
                "error": f"{type(exc).__name__}: {exc}",
            }
            pending.append(key)
            print(
                f"[WARN] OCCTO 02 {window_start}〜{window_end}: "
                f"{type(exc).__name__}: {exc}",
                file=sys.stderr,
            )

        state["completedRequests"] = completed
        state["lastErrors"] = errors
        state["updatedAt"] = datetime.now(JST).isoformat(timespec="seconds")
        state["requestedRange"] = {
            "dateFrom": start.isoformat(),
            "dateTo": end.isoformat(),
        }
        write_state(state_path, state)
        if sleep_seconds > 0 and attempted < max_requests:
            time.sleep(sleep_seconds)

    state["completedRequests"] = completed
    state["lastErrors"] = errors
    state["updatedAt"] = datetime.now(JST).isoformat(timespec="seconds")
    state["requestedRange"] = {
        "dateFrom": start.isoformat(),
        "dateTo": end.isoformat(),
    }
    write_state(state_path, state)
    result = {
        "attempted": attempted,
        "successful": successful,
        "failed": failed,
        "skipped": skipped,
        "importedPoints": imported,
        "changedDays": changed,
        "complete": not pending,
        "pendingRequests": pending,
        "completedRequests": len(completed),
        "errors": errors,
    }
    print(
        f"[SUMMARY] attempted={attempted} success={successful} failed={failed} "
        f"skipped={skipped} rows={imported} changedDays={changed} "
        f"pending={len(pending)}"
    )
    return result


def self_test() -> None:
    assert minimum_download_date(date(2026, 12, 26)) == date(2022, 3, 24)
    assert minimum_download_date(date(2027, 2, 15)) == date(2022, 3, 24)
    assert minimum_download_date(date(2027, 4, 1)) == date(2022, 3, 24)
    assert monthly_windows(date(2022, 3, 24), date(2022, 4, 2)) == [
        (date(2022, 3, 24), date(2022, 3, 31)),
        (date(2022, 4, 1), date(2022, 4, 2)),
    ]
    windows = monthly_windows(date(2025, 4, 1), date(2025, 6, 2))
    assert windows == [
        (date(2025, 4, 1), date(2025, 4, 30)),
        (date(2025, 5, 1), date(2025, 5, 31)),
        (date(2025, 6, 1), date(2025, 6, 2)),
    ]
    assert all((end - start).days + 1 <= 31 for start, end in windows)
    sample_times = [
        f"{minute // 60:02d}:{minute % 60:02d}"
        for minute in range(30, 1441, 30)
    ]
    complete_day = [
        {"targetDate": "2025-04-01", "area": area, "time": time_label}
        for area in ALL_AREAS for time_label in sample_times
    ]
    validate_daily_shape(complete_day, [date(2025, 4, 1)])
    try:
        validate_daily_shape(complete_day[:-1], [date(2025, 4, 1)])
        raise AssertionError("欠落した30分コマを検出できませんでした")
    except RuntimeError:
        pass
    print("[OK] OCCTO monthly backfill self-test (fiscal-year floor / <=31-day chunks / 480 rows per day)")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="OCCTO 02の広域予備率CSVを2022-03-24以降、月単位で再開可能にバックフィルします"
    )
    parser.add_argument("--start-date", help="開始日 YYYY-MM-DD（既定：OCCTO画面の最古選択可能日）")
    parser.add_argument("--end-date", help="終了日 YYYY-MM-DD（既定：JSTの本日）")
    parser.add_argument("--max-requests", type=int, default=1, help="1回の実行で取得する月数（既定：1）")
    parser.add_argument("--sleep", type=float, default=2.0, help="要求間の待機秒数")
    parser.add_argument("--force", action="store_true", help="取得済みの月も再取得")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        self_test()
        return 0

    today = datetime.now(JST).date()
    min_date = minimum_download_date(today)
    try:
        start = date.fromisoformat(args.start_date) if args.start_date else min_date
        end = date.fromisoformat(args.end_date) if args.end_date else today
    except ValueError as exc:
        parser.error(f"日付はYYYY-MM-DD形式で指定してください: {exc}")
    if start < min_date:
        parser.error(
            f"開始日は{min_date.isoformat()}以降にしてください。"
            "現行OCCTO広域予備率公開システムの運用開始日より前は対象外です。"
        )
    if start > end:
        parser.error("開始日は終了日以前にしてください")
    if end > today:
        parser.error(f"終了日は本日（{today.isoformat()}）以前にしてください")

    try:
        run_backfill(
            start,
            end,
            max_requests=args.max_requests,
            force=args.force,
            sleep_seconds=args.sleep,
        )
    except Exception as exc:
        print(f"[ERROR] OCCTO予備率バックフィルを実行できません: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
