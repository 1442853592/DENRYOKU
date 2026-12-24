#!/usr/bin/env python3
"""Fetch official ICS monthly CSVs and publish month-sized JSON files."""
from __future__ import annotations

import csv
import io
import json
import math
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError

JST = timezone(timedelta(hours=9))
BASE = "https://www.imbalanceprices-cs.jp/api/1.0/imb"
AREAS = ["北海道", "東北", "東京", "中部", "北陸", "関西", "中国", "四国", "九州"]
OUT_DIR = Path("imbalance_data")
INDEX_PATH = Path("imbalance_index.json")
START_YEAR, START_MONTH = 2022, 4
# Actions polls every 5 minutes; refresh the current and previous month at the same cadence.
# Closed historical months are retained and rechecked on the slower historical correction cadence.
CURRENT_MONTH_REFRESH_MINUTES = 5
PREVIOUS_MONTH_REFRESH_MINUTES = 5
HISTORICAL_REFRESH_DAYS = 30
MAX_ATTEMPTS = 5
RETRY_SECONDS = 30


def decode_csv(body: bytes) -> list[list[str]]:
    for encoding in ("cp932", "utf-8-sig", "shift_jis", "utf-8"):
        try:
            return list(csv.reader(io.StringIO(body.decode(encoding))))
        except UnicodeDecodeError:
            continue
    raise RuntimeError("ICS CSVの文字コードを判定できません")


def fetch(kind: str, ym: str) -> list[list[str]] | None:
    url = f"{BASE}/{kind}/{ym}"
    for attempt in range(1, MAX_ATTEMPTS + 1):
        try:
            request = Request(
                url,
                headers={
                    "User-Agent": "DENRYOKU-Monitor/1.0 (GitHub Actions)",
                    "Accept": "text/csv",
                    "Accept-Language": "ja,en;q=0.8",
                },
            )
            with urlopen(request, timeout=60) as response:
                if response.status == 204:
                    print(f"[INFO] {kind}/{ym}: 公表データなし (204)")
                    return None
                body = response.read()

            rows = decode_csv(body)
            if not rows or not rows[-1] or rows[-1][0].strip() != "E":
                if attempt < MAX_ATTEMPTS:
                    print(f"[RETRY] {kind}/{ym}: 終端Eなし。30秒後に再取得 ({attempt}/{MAX_ATTEMPTS})")
                    time.sleep(RETRY_SECONDS)
                    continue
                raise RuntimeError(f"{kind}/{ym}: 不完全CSV（最終行Eなし）")
            return rows
        except HTTPError as exc:
            if exc.code == 204:
                return None
            if exc.code == 503 and attempt < MAX_ATTEMPTS:
                print(f"[RETRY] {kind}/{ym}: API 503。30秒後に再取得 ({attempt}/{MAX_ATTEMPTS})")
                time.sleep(RETRY_SECONDS)
                continue
            raise
    return None


def number(value: str | None) -> float | None:
    raw = (value or "").strip().replace(",", "").replace("−", "-")
    if not raw or raw in {"-", "--", "—", "***", "N/A", "n/a", "null"}:
        return None
    try:
        result = float(raw)
    except (TypeError, ValueError):
        return None
    return result if math.isfinite(result) else None


def date_key(value: str) -> str | None:
    raw = (value or "").strip()
    if len(raw) != 8 or not raw.isdigit():
        return None
    try:
        return datetime.strptime(raw, "%Y%m%d").strftime("%Y-%m-%d")
    except ValueError:
        return None


def data_rows(rows: list[list[str]]) -> list[list[str]]:
    return [row for row in rows if row and row[0].strip() == "D"]


def parse_price(rows: list[list[str]]) -> dict[tuple[str, int, str], dict]:
    parsed = {}
    for row in data_rows(rows):
        # D,date,period,start,end, then (area price, revision) pairs:
        # surplus[9] followed by shortage[9] = 41 columns.
        if len(row) < 41:
            continue
        day = date_key(row[1])
        try:
            period = int(row[2].strip())
        except (ValueError, IndexError):
            continue
        if day is None or not 1 <= period <= 48:
            continue
        for index, area in enumerate(AREAS):
            parsed[(day, period, area)] = {
                "surplus": number(row[5 + 2 * index]),
                "shortage": number(row[23 + 2 * index]),
                "volume": None,
            }
    return parsed


def parse_basis(rows: list[list[str]], parsed: dict) -> None:
    for row in data_rows(rows):
        # D,date,period,start,end, then (imbalance volume, revision) pairs.
        if len(row) < 23:
            continue
        day = date_key(row[1])
        try:
            period = int(row[2].strip())
        except (ValueError, IndexError):
            continue
        if day is None or not 1 <= period <= 48:
            continue
        for index, area in enumerate(AREAS):
            key = (day, period, area)
            if key in parsed:
                parsed[key]["volume"] = number(row[5 + 2 * index])


def available_date_keys(records: list[dict]) -> list[str]:
    """Return only days with at least one published surplus/shortage price."""
    dates = set()
    for record in records:
        day = record.get("date")
        if not isinstance(day, str) or len(day) != 10:
            continue
        has_price = any(
            value is not None and math.isfinite(float(value))
            for value in (record.get("surplus"), record.get("shortage"))
        )
        if has_price:
            dates.add(day)
    return sorted(dates)


def available_dates_by_area(records: list[dict]) -> dict[str, list[str]]:
    """Return only dates with published prices, grouped by area."""
    grouped: dict[str, set[str]] = {}
    for record in records:
        area = record.get("area")
        day = record.get("date")
        if area not in AREAS or not isinstance(day, str) or len(day) != 10:
            continue
        has_price = any(
            value is not None and math.isfinite(float(value))
            for value in (record.get("surplus"), record.get("shortage"))
        )
        if has_price:
            grouped.setdefault(area, set()).add(day)
    return {area: sorted(days) for area, days in grouped.items()}


def month_iter(now: datetime):
    year, month = START_YEAR, START_MONTH
    while (year, month) <= (now.year, now.month):
        yield f"{year:04d}{month:02d}"
        month += 1
        if month == 13:
            year += 1
            month = 1


def previous_month(ym: str) -> str:
    year, month = int(ym[:4]), int(ym[4:])
    return f"{year - 1:04d}12" if month == 1 else f"{year:04d}{month - 1:02d}"


def cache_age_minutes(meta: dict, now: datetime) -> float | None:
    stamp = meta.get("fetchedAt")
    if not stamp:
        return None
    try:
        fetched = datetime.fromisoformat(stamp)
        if fetched.tzinfo is None:
            fetched = fetched.replace(tzinfo=JST)
        return (now - fetched.astimezone(JST)).total_seconds() / 60
    except (TypeError, ValueError):
        return None


def self_test() -> None:
    price_row = ["D", "20261220", "01", "00:00", "00:30"]
    for i in range(9):
        price_row += [str(i + 1), "0"]
    for i in range(9):
        price_row += [str(i + 11), "0"]
    price = parse_price([["H", "sample"], price_row, ["E"]])
    assert len(price) == 9
    assert price[("2026-12-20", 1, "北海道")]["surplus"] == 1
    assert price[("2026-12-20", 1, "九州")]["surplus"] == 9
    assert price[("2026-12-20", 1, "北海道")]["shortage"] == 11

    basis_row = ["D", "20261220", "01", "00:00", "00:30"]
    for i in range(9):
        basis_row += [str(-10 if i == 0 else i), "0"]
    parse_basis([basis_row], price)
    assert price[("2026-12-20", 1, "北海道")]["volume"] == -10
    assert price[("2026-12-20", 1, "東北")]["volume"] == 1
    assert date_key("20260230") is None
    assert number("***") is None
    assert number("−1,234.5") == -1234.5
    sample_records = [
        {"date": "2026-12-20", "area": "東京", "surplus": 1.2, "shortage": None},
        {"date": "2026-12-20", "area": "北海道", "surplus": None, "shortage": 0.0},
        {"date": "2026-12-21", "area": "東京", "surplus": None, "shortage": None},
    ]
    assert available_date_keys(sample_records) == ["2026-12-20"]
    assert available_dates_by_area(sample_records) == {
        "東京": ["2026-12-20"], "北海道": ["2026-12-20"]
    }
    print("[OK] ICS価格・算定根拠CSVパーサーテスト成功")


def main() -> int:
    now = datetime.now(JST)
    current = now.strftime("%Y%m")
    refresh_months = {current, previous_month(current)}
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    old_index = {}
    if INDEX_PATH.exists():
        try:
            old_index = json.loads(INDEX_PATH.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError, AttributeError):
            old_index = {}
    old_months = old_index.get("months", {})
    if not isinstance(old_months, dict):
        old_months = {}

    months = {}
    data_changed = False
    for ym in month_iter(now):
        month_path = OUT_DIR / f"{ym}.json"
        cached = old_months.get(ym, {})
        file_exists = month_path.is_file()
        age = cache_age_minutes(cached, now)
        historical_ttl = HISTORICAL_REFRESH_DAYS * 24 * 60

        if file_exists and ym not in refresh_months and age is not None and age < historical_ttl:
            months[ym] = cached
            continue
        if file_exists and ym in refresh_months and age is not None:
            refresh_ttl = (
                CURRENT_MONTH_REFRESH_MINUTES
                if ym == current
                else PREVIOUS_MONTH_REFRESH_MINUTES
            )
            if age < refresh_ttl:
                months[ym] = cached
                continue

        price_rows = fetch("price", ym)
        if price_rows is None:
            if file_exists:
                months[ym] = cached or {"count": 0}
            continue

        parsed = parse_price(price_rows)
        basis_rows = fetch("basis", ym)
        if basis_rows:
            parse_basis(basis_rows, parsed)

        records = [
            {"date": day, "period": period, "area": area, **values}
            for (day, period, area), values in sorted(parsed.items())
        ]
        if not records:
            if file_exists:
                months[ym] = cached or {"count": 0}
            else:
                print(f"[WARN] {ym}: 価格データ行がありません")
            continue

        previous_payload = {}
        if file_exists:
            try:
                previous_payload = json.loads(month_path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                previous_payload = {}

        if previous_payload.get("records") != records:
            month_payload = {
                "month": ym,
                "updated": now.isoformat(timespec="seconds"),
                "records": records,
            }
            temp = month_path.with_suffix(".tmp")
            temp.write_text(
                json.dumps(month_payload, ensure_ascii=False, separators=(",", ":")) + "\n",
                encoding="utf-8",
            )
            temp.replace(month_path)
            data_changed = True
            updated = month_payload["updated"]
            print(f"[UPDATE] {ym}: {len(records)} records (new/changed)")
        else:
            updated = previous_payload.get("updated") or cached.get("updated") or now.isoformat(timespec="seconds")
            print(f"[OK] {ym}: {len(records)} records (no content change)")

        months[ym] = {
            "updated": updated,
            "fetchedAt": now.isoformat(timespec="seconds"),
            "count": len(records),
        }

    # A compact date index lets the dashboard offer only dates with real prices
    # without downloading every month file in the browser.
    available_dates = []
    area_dates: dict[str, set[str]] = {area: set() for area in AREAS}
    for ym in sorted(months):
        month_path = OUT_DIR / f"{ym}.json"
        try:
            month_payload = json.loads(month_path.read_text(encoding="utf-8"))
            records = month_payload.get("records", [])
            available_dates.extend(available_date_keys(records))
            for area, dates in available_dates_by_area(records).items():
                area_dates[area].update(dates)
        except (OSError, json.JSONDecodeError, AttributeError, TypeError, ValueError) as exc:
            print(f"[WARN] {ym}: 利用可能日一覧の読込に失敗: {exc}")
    available_dates = sorted(set(available_dates))
    available_dates_by_area_payload = {
        area: sorted(dates) for area, dates in area_dates.items() if dates
    }

    total = sum(int(meta.get("count", 0)) for meta in months.values())
    if total == 0:
        raise RuntimeError("インバランス料金データが1件も取得できませんでした")

    index_updated = (
        now.isoformat(timespec="seconds")
        if data_changed
        or available_dates != old_index.get("availableDates")
        or available_dates_by_area_payload != old_index.get("availableDatesByArea")
        or not old_index.get("updated")
        else old_index["updated"]
    )
    payload = {
        "updated": index_updated,
        "source": "ICS official WebAPI",
        "sourceUrl": BASE,
        "unit": "円/kWh (税抜) / kWh",
        "areas": AREAS,
        "availableDates": available_dates,
        "availableDatesByArea": available_dates_by_area_payload,
        "months": months,
    }
    temp = INDEX_PATH.with_suffix(".tmp")
    temp.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    temp.replace(INDEX_PATH)
    print(f"[OK] {len(months)} months / {total} records -> {INDEX_PATH}")
    return 0

if __name__ == "__main__":
    import sys
    if "--self-test" in sys.argv:
        self_test()
    else:
        raise SystemExit(main())
