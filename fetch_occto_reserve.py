#!/usr/bin/env python3
"""Fetch OCCTO official next-day/same-day (02) and day-after (05) reserve-rate CSVs."""
from __future__ import annotations

import csv
import io
import json
import re
import sys
import tempfile
import zipfile
from datetime import datetime, timedelta, timezone
from email.message import Message
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlencode, unquote
from urllib.request import Request, urlopen

JST = timezone(timedelta(hours=9))
OUT_NEXT = Path("occto_reserve.json")
OUT_DAY_AFTER = Path("occto_reserve_dayafter.json")

MAIN_PAGE = "https://web-kohyo.occto.or.jp/kks-web-public/"
DOWNLOAD_PAGE = "https://web-kohyo.occto.or.jp/kks-web-public/download"
DOWNLOAD_ENDPOINT = "https://web-kohyo.occto.or.jp/kks-web-public/download/downloadCsv"
DATA_TYPES = {
    "next": ("02", "広域予備率ブロック情報（翌日・当日）"),
    "day-after": ("05", "広域予備率ブロック情報（翌々日）"),
}


class DataNotPublished(RuntimeError):
    """The requested planning horizon has not been published yet."""

AREAS = ["北海道", "東北", "東京", "中部", "北陸", "関西", "中国", "四国", "九州"]
ALL_AREAS = AREAS + ["沖縄"]

COLUMN_ALIASES = {
    "target_date": ["対象年月日"],
    "time": ["時刻", "対象時刻"],
    "category": ["区分名"],
    "block_no": ["ブロックNo", "ブロックNo."],
    "area": ["エリア名"],
    "block_demand_mw": ["広域ブロック需要(MW)", "広域ブロック需要（MW）"],
    "block_supply_mw": ["広域ブロック供給力(MW)", "広域ブロック供給力（MW）"],
    "block_reserve_mw": ["広域ブロック予備力(MW)", "広域ブロック予備力（MW）"],
    "wide_reserve_rate": ["広域予備率(%)", "広域予備率（％）", "広域予備率（%）"],
    "wide_usage_rate": ["広域使用率(%)", "広域使用率（％）", "広域使用率（%）"],
    "area_demand_mw": ["エリア需要(MW)", "エリア需要（MW）"],
    "area_supply_mw": ["エリア供給力(MW)", "エリア供給力（MW）"],
    "area_reserve_mw": ["エリア予備力(MW)", "エリア予備力（MW）"],
}

EXPECTED_COLUMNS = [
    "対象年月日",
    "時刻",
    "ブロックNo",
    "エリア名",
    "広域ブロック需要(MW)",
    "広域ブロック供給力(MW)",
    "広域ブロック予備力(MW)",
    "広域予備率(%)",
    "広域使用率(%)",
    "エリア需要(MW)",
    "エリア供給力(MW)",
    "エリア予備力(MW)",
]


def normalize(value: str) -> str:
    value = str(value or "").strip().lower()
    return re.sub(r"[\s　().（）％%._]", "", value)


def find_header_index(rows: list[list[str]]) -> int | None:
    for index, row in enumerate(rows):
        values = {normalize(cell) for cell in row}
        if (
            normalize("対象年月日") in values
            and normalize("エリア名") in values
            and normalize("ブロックNo") in values
            and normalize("広域予備率(%)") in values
        ):
            return index
    return None


def parse_number(value: Any) -> float | None:
    if value is None:
        return None
    value = str(value).strip().replace(",", "").replace("−", "-")
    if value in {"", "-", "--", "—", "***", "N/A", "null"}:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number == number and abs(number) != float("inf") else None


def parse_date_time(date_value: str, time_value: str) -> datetime | None:
    date_value = str(date_value or "").strip()
    time_value = str(time_value or "").strip()
    try:
        date = datetime.strptime(date_value, "%Y/%m/%d")
    except ValueError:
        try:
            date = datetime.strptime(date_value, "%Y-%m-%d")
        except ValueError:
            return None
    match = re.search(r"(\d{1,2}):(\d{2})", time_value)
    if not match:
        return None
    hour, minute = int(match.group(1)), int(match.group(2))
    if minute not in (0, 30):
        return None
    if hour == 24 and minute == 0:
        # OCCTO uses 24:00 for the last half-hour slot of the target date.
        return date + timedelta(days=1)
    if not (0 <= hour <= 23):
        return None
    return date.replace(hour=hour, minute=minute)


def parse_source_update(rows: list[list[str]]) -> str | None:
    for row in rows[:5]:
        line = " ".join(cell.strip() for cell in row if cell.strip())
        match = re.search(r"(\d{4}/\d{2}/\d{2}\s+\d{1,2}:\d{2})\s+UPDATE", line, re.I)
        if match:
            try:
                return datetime.strptime(match.group(1), "%Y/%m/%d %H:%M").replace(
                    tzinfo=JST
                ).isoformat(timespec="minutes")
            except ValueError:
                return match.group(1) + " UPDATE"
    return None


def parse_csv_text(text: str) -> tuple[list[str], list[dict[str, Any]], str | None]:
    rows = list(csv.reader(io.StringIO(text)))
    header_index = find_header_index(rows)
    if header_index is None:
        raise RuntimeError("CSV内に『広域予備率(%)』を含むヘッダー行が見つかりません")

    columns = [cell.strip() for cell in rows[header_index]]
    normalized_columns = [normalize(cell) for cell in columns]
    indexes: dict[str, int] = {}
    for key, aliases in COLUMN_ALIASES.items():
        for alias in aliases:
            alias_normalized = normalize(alias)
            if alias_normalized in normalized_columns:
                indexes[key] = normalized_columns.index(alias_normalized)
                break
    required = {"target_date", "time", "block_no", "area", "wide_reserve_rate"}
    missing = required - indexes.keys()
    if missing:
        raise RuntimeError("CSV必須列が不足しています: " + ", ".join(sorted(missing)))

    records: list[dict[str, Any]] = []
    for row in rows[header_index + 1:]:
        if not row or all(not item.strip() for item in row):
            continue
        if max(indexes.values()) >= len(row):
            continue

        stamp = parse_date_time(row[indexes["target_date"]], row[indexes["time"]])
        if stamp is None:
            continue
        block_raw = row[indexes["block_no"]].strip()
        try:
            block_no = int(float(block_raw))
        except (ValueError, TypeError):
            continue
        area_name = row[indexes["area"]].strip()
        if not area_name:
            continue

        source_time = row[indexes["time"]].strip()
        time_match = re.search(r"(\d{1,2}):(\d{2})", source_time)
        if not time_match:
            continue
        source_hour, source_minute = int(time_match.group(1)), int(time_match.group(2))
        time_label = f"{source_hour:02d}:{source_minute:02d}"
        # Keep 24:00 attached to the requested target date instead of rolling
        # it into the following date; this is the 23:30-24:00 interval.
        target_date = (
            stamp.date() - timedelta(days=1)
            if source_hour == 24 else stamp.date()
        )
        target_date_text = target_date.strftime("%Y-%m-%d")
        record: dict[str, Any] = {
            "targetDate": target_date_text,
            "time": time_label,
            "ts": f"{target_date_text} {time_label}",
            "blockNo": block_no,
            "area": area_name,
            "category": row[indexes["category"]].strip() if "category" in indexes else None,
        }
        for key in (
            "block_demand_mw", "block_supply_mw", "block_reserve_mw",
            "wide_reserve_rate", "wide_usage_rate", "area_demand_mw",
            "area_supply_mw", "area_reserve_mw",
        ):
            if key in indexes:
                record[key] = parse_number(row[indexes[key]])
            else:
                record[key] = None
        records.append(record)

    if not records:
        raise RuntimeError("CSVから広域予備率のデータ行を読み取れませんでした")

    return columns, records, parse_source_update(rows)


def response_filename(headers: Any) -> str | None:
    disposition = headers.get("Content-Disposition", "")
    if not disposition:
        return None
    message = Message()
    message["content-disposition"] = disposition
    name = message.get_filename()
    return unquote(name) if name else None


def fetch_raw_csv(target_date: datetime, end_date: datetime | None = None, *, data_type: str = "02", data_type_name: str = "広域予備率ブロック情報（翌日・当日）") -> tuple[str, dict[str, str]]:
    end_date = end_date or target_date
    date_from = target_date.strftime("%Y/%m/%d")
    date_to = end_date.strftime("%Y/%m/%d")
    params = {
        "jhSybt": data_type,
        "tgtYmdFrom": date_from,
        "tgtYmdTo": date_to,
    }
    query = urlencode(params, quote_via=quote, safe="")
    request_url = DOWNLOAD_ENDPOINT + "?" + query
    request = Request(
        request_url,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; DENRYOKU-Monitor/1.0)",
            "Accept": "application/csv,text/csv,application/zip,*/*",
            "Accept-Language": "ja,en;q=0.8",
            "Referer": DOWNLOAD_PAGE,
        },
    )
    with urlopen(request, timeout=90) as response:
        body = response.read()
        content_type = response.headers.get("Content-Type", "")
        filename = response_filename(response.headers)

    if not body:
        raise RuntimeError("OCCTOから空のレスポンスが返されました")

    if zipfile.is_zipfile(io.BytesIO(body)):
        with zipfile.ZipFile(io.BytesIO(body)) as archive:
            candidates = [
                item for item in archive.infolist()
                if item.filename.lower().endswith(".csv")
            ]
            if not candidates:
                raise RuntimeError("OCCTOのZIP内にCSVファイルがありません")
            chosen = next(
                (
                    item for item in candidates
                    if "ブロック" in item.filename or "block" in item.filename.lower()
                ),
                candidates[0],
            )
            filename = filename or chosen.filename
            body = archive.read(chosen)
            content_type = "application/zip (" + content_type + ")"

    if body.lstrip().startswith((b"<html", b"<!DOCTYPE", b"<!doctype")):
        raise RuntimeError(
            "OCCTOがCSVではなくHTMLを返しました。対象日の公表前、またはダウンロード条件を確認してください"
        )

    decoded = None
    for encoding in ("utf-8-sig", "cp932", "shift_jis"):
        try:
            decoded = body.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    if decoded is None:
        raise RuntimeError("OCCTO CSVの文字コードを判定できません")

    suggested_name = f"OCCTO_{data_type_name}_{target_date:%Y%m%d}_{end_date:%Y%m%d}.csv"
    metadata = {
        "requestUrl": request_url,
        "contentType": content_type,
        "downloadedFileName": filename or suggested_name,
        "downloadedFileNameSource": (
            "HTTP Content-Disposition" if filename
            else "HTTP応答にファイル名指定がないため情報種別・対象期間から表示名を生成"
        ),
        "suggestedFileName": suggested_name,
    }
    return decoded, metadata


def select_target_date(
    records: list[dict[str, Any]], today: datetime.date, *, day_after: bool
) -> str:
    """Select the published day-after horizon from the actual CSV dates."""
    if not day_after:
        return today.isoformat()
    today_text = today.isoformat()
    future_dates = sorted({
        str(row.get("targetDate", ""))
        for row in records
        if str(row.get("targetDate", "")) > today_text
    })
    if not future_dates:
        raise DataNotPublished(
            f"翌々日CSVに未到来の対象日がありません（基準日 {today_text}）"
        )
    # At midnight the active 05 plan may target tomorrow; after the next
    # planning publication it advances to the latest future date in the CSV.
    return future_dates[-1]


def record_datetime(record: dict[str, Any]) -> datetime:
    date_text, time_text = record["ts"].split()
    if time_text == "24:00":
        return datetime.strptime(date_text, "%Y-%m-%d") + timedelta(days=1)
    return datetime.strptime(record["ts"], "%Y-%m-%d %H:%M")


def query_date_range(today: datetime.date, *, day_after: bool) -> tuple[datetime.date, datetime.date]:
    """Return the exact OCCTO download interval for the planning horizon.

    Type 02 is requested for today and tomorrow so a newly published or
    corrected next-day schedule is picked up on the next five-minute run.
    Type 05 is requested only for the day after tomorrow.
    """
    if day_after:
        target = today + timedelta(days=2)
        return target, target
    return today, today + timedelta(days=1)


def select_active_interval(records: list[dict[str, Any]], now: datetime) -> str:
    """Select the 30-minute interval containing now (its end-time label).

    OCCTO labels each 30-minute interval by its end time. At 13:46, the
    active 13:30-14:00 interval is therefore the row labelled 14:00.
    """
    now_naive = now.astimezone(JST).replace(tzinfo=None)
    upcoming = [row for row in records if record_datetime(row) > now_naive]
    if upcoming:
        return min(upcoming, key=record_datetime)["ts"]
    previous = [row for row in records if record_datetime(row) <= now_naive]
    if previous:
        return max(previous, key=record_datetime)["ts"]
    return min(records, key=record_datetime)["ts"]




ARCHIVE_DIR = Path("occto_reserve_history")
ARCHIVE_INDEX = "index.json"


def write_json_atomic(path: Path, payload: dict[str, Any]) -> None:
    """Write one archive file atomically so interrupted runs cannot truncate it."""
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_name = None
    try:
        with tempfile.NamedTemporaryFile(
            "w", encoding="utf-8", dir=path.parent, delete=False
        ) as handle:
            json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
            handle.write("\n")
            temp_name = handle.name
        Path(temp_name).replace(path)
    except Exception:
        if temp_name:
            Path(temp_name).unlink(missing_ok=True)
        raise


def archive_daily_records(
    records: list[dict[str, Any]],
    data_type: str,
    metadata: dict[str, Any],
    out_dir: Path = ARCHIVE_DIR,
) -> dict[str, int]:
    """Keep one JSON per target date; replace that source's full daily snapshot.

    Type 02 and type 05 are stored separately within each date file so an update
    from one horizon never overwrites the other. All-area CSV rows are retained,
    including Okinawa, while the dashboard's existing nine-area feed stays intact.
    """
    if data_type not in {"02", "05"}:
        raise ValueError(f"未対応のアーカイブ情報種別です: {data_type}")

    grouped: dict[str, dict[tuple[str, str], dict[str, Any]]] = {}
    for row in records:
        if not isinstance(row, dict):
            continue
        day = str(row.get("targetDate", "")).strip()
        area = str(row.get("area", "")).strip()
        try:
            datetime.strptime(day, "%Y-%m-%d")
        except ValueError:
            continue
        if area not in ALL_AREAS:
            continue
        time_label = str(row.get("time", "")).strip()
        if not re.fullmatch(r"(?:[01]\d|2[0-4]):(?:00|30)", time_label):
            continue
        grouped.setdefault(day, {})[(time_label, area)] = dict(row)

    if not grouped:
        raise RuntimeError("日別アーカイブに保存できるOCCTOレコードがありません")

    fetched_at = str(metadata.get("updated") or datetime.now(JST).isoformat(timespec="seconds"))
    changed_days = 0
    total_records = 0
    day_summaries: dict[str, dict[str, Any]] = {}

    for day, keyed_rows in sorted(grouped.items()):
        day_rows = sorted(
            keyed_rows.values(),
            key=lambda row: (
                str(row.get("time", "")),
                ALL_AREAS.index(str(row.get("area", ""))),
            ),
        )
        path = out_dir / f"{day}.json"
        old_archive: dict[str, Any] = {}
        if path.is_file():
            old_archive = json.loads(path.read_text(encoding="utf-8"))
            if not isinstance(old_archive, dict):
                raise ValueError(f"{path}: JSONの最上位がオブジェクトではありません")

        sources = old_archive.get("sources", {})
        if not isinstance(sources, dict):
            sources = {}
        previous_source = sources.get(data_type, {})
        if not isinstance(previous_source, dict):
            previous_source = {}

        source_snapshot = {
            "dataType": data_type,
            "dataTypeName": metadata.get("dataTypeName"),
            "sourceDataUpdated": metadata.get("sourceDataUpdated"),
            "sourcePageTitle": metadata.get("sourcePageTitle"),
            "sourcePageUrl": metadata.get("sourcePageUrl"),
            "downloadPageTitle": metadata.get("downloadPageTitle"),
            "downloadPageUrl": metadata.get("downloadPageUrl"),
            "downloadedFileName": metadata.get("downloadedFileName"),
            "requestUrl": metadata.get("requestUrl"),
            "queryDateFrom": metadata.get("queryDateFrom"),
            "queryDateTo": metadata.get("queryDateTo"),
            "updated": fetched_at,
            "records": day_rows,
        }

        # Avoid a new commit every five minutes when the official publication
        # has not changed. A changed same-date feed replaces the complete set.
        source_changed = (
            previous_source.get("records") != day_rows
            or previous_source.get("sourceDataUpdated") != source_snapshot["sourceDataUpdated"]
            or previous_source.get("dataTypeName") != source_snapshot["dataTypeName"]
        )
        if source_changed or data_type not in sources:
            sources[data_type] = source_snapshot
            archive_updated = max(
                [str(item.get("updated", "")) for item in sources.values() if isinstance(item, dict)]
                + [fetched_at]
            )
            archive_payload = {
                "schemaVersion": 1,
                "date": day,
                "updated": archive_updated,
                "sources": sources,
                "dataTypes": sorted(sources.keys()),
            }
            write_json_atomic(path, archive_payload)
            changed_days += 1
        else:
            archive_payload = old_archive

        total_records += sum(
            len(item.get("records", []))
            for item in archive_payload.get("sources", {}).values()
            if isinstance(item, dict) and isinstance(item.get("records"), list)
        )
        source_summaries = {}
        for code, snapshot in archive_payload.get("sources", {}).items():
            if not isinstance(snapshot, dict):
                continue
            snapshot_rows = snapshot.get("records", [])
            if not isinstance(snapshot_rows, list):
                snapshot_rows = []
            source_summaries[str(code)] = {
                "records": len(snapshot_rows),
                "areas": sorted({
                    str(row.get("area")) for row in snapshot_rows
                    if isinstance(row, dict) and row.get("area")
                }),
                "intervals": len({
                    str(row.get("time")) for row in snapshot_rows
                    if isinstance(row, dict) and row.get("time")
                }),
                "sourceDataUpdated": snapshot.get("sourceDataUpdated"),
            }
        day_summaries[day] = {
            "file": f"{day}.json",
            "updated": archive_payload.get("updated", fetched_at),
            "dataTypes": sorted(source_summaries.keys()),
            "sources": source_summaries,
        }

    out_dir.mkdir(parents=True, exist_ok=True)
    index_path = out_dir / ARCHIVE_INDEX
    old_index: dict[str, Any] = {}
    if index_path.is_file():
        old_index = json.loads(index_path.read_text(encoding="utf-8"))
        if not isinstance(old_index, dict):
            raise ValueError(f"{index_path}: JSONの最上位がオブジェクトではありません")
    old_days = old_index.get("days", {})
    days = dict(old_days) if isinstance(old_days, dict) else {}
    days.update(day_summaries)
    index_payload = {
        "schemaVersion": 1,
        "updated": fetched_at,
        "dateCount": len(days),
        "dates": sorted(days.keys()),
        "days": days,
    }
    index_changed = (
        old_index.get("dates") != index_payload["dates"]
        or old_index.get("days") != index_payload["days"]
    )
    if index_changed or not index_path.is_file():
        write_json_atomic(index_path, index_payload)

    return {
        "changed_days": changed_days,
        "dates": len(days),
        "records": total_records,
        "index_updated": int(index_changed or not index_path.is_file()),
    }


def archive_self_test() -> None:
    with tempfile.TemporaryDirectory() as temporary:
        out_dir = Path(temporary) / "history"
        rows_02 = [
            {
                "targetDate": "2026-12-24", "time": "00:30", "area": "東京",
                "blockNo": 3, "wide_reserve_rate": 15.4,
            },
            {
                "targetDate": "2026-12-24", "time": "00:30", "area": "沖縄",
                "blockNo": 5, "wide_reserve_rate": 60.1,
            },
        ]
        metadata_02 = {
            "updated": "2026-12-24T15:30:00+09:00",
            "sourceDataUpdated": "2026-12-24T15:28+09:00",
            "dataTypeName": "広域予備率ブロック情報（翌日・当日）",
        }
        first = archive_daily_records(rows_02, "02", metadata_02, out_dir)
        assert first["changed_days"] == 1
        path = out_dir / "2026-12-24.json"
        saved = json.loads(path.read_text(encoding="utf-8"))
        assert len(saved["sources"]["02"]["records"]) == 2
        assert any(row["area"] == "沖縄" for row in saved["sources"]["02"]["records"])

        rows_05 = [dict(row, wide_reserve_rate=16.0) for row in rows_02]
        metadata_05 = {
            "updated": "2026-12-24T15:35:00+09:00",
            "sourceDataUpdated": "2026-12-24T15:34+09:00",
            "dataTypeName": "広域予備率ブロック情報（翌々日）",
        }
        archive_daily_records(rows_05, "05", metadata_05, out_dir)
        saved = json.loads(path.read_text(encoding="utf-8"))
        assert set(saved["sources"]) == {"02", "05"}
        assert saved["sources"]["02"]["records"][0]["wide_reserve_rate"] == 15.4

        # A corrected same-day 02 snapshot replaces its old rows without duplicates.
        corrected = [dict(rows_02[0], wide_reserve_rate=18.2), rows_02[1]]
        result = archive_daily_records(
            corrected, "02",
            dict(metadata_02, updated="2026-12-24T15:40:00+09:00",
                 sourceDataUpdated="2026-12-24T15:39+09:00"),
            out_dir,
        )
        saved = json.loads(path.read_text(encoding="utf-8"))
        assert len(saved["sources"]["02"]["records"]) == 2
        assert saved["sources"]["02"]["records"][0]["wide_reserve_rate"] == 18.2
        assert saved["sources"]["05"]["records"][0]["wide_reserve_rate"] == 16.0
        assert result["changed_days"] == 1

        # Re-reading the identical official snapshot must not create a new write.
        repeated = archive_daily_records(
            corrected, "02",
            dict(metadata_02, updated="2026-12-24T15:45:00+09:00",
                 sourceDataUpdated="2026-12-24T15:39+09:00"),
            out_dir,
        )
        assert repeated["changed_days"] == 0
        index = json.loads((out_dir / ARCHIVE_INDEX).read_text(encoding="utf-8"))
        assert index["dates"] == ["2026-12-24"]
        assert index["days"]["2026-12-24"]["sources"]["02"]["records"] == 2
    print("[OK] OCCTO daily archive self-test (date split / replace / dual data types / Okinawa)")



def build_payload(now: datetime | None = None, *, data_type: str = "02") -> dict[str, Any]:
    if data_type not in {item[0] for item in DATA_TYPES.values()}:
        raise ValueError(f"未対応のOCCTO情報種別です: {data_type}")
    is_day_after = data_type == DATA_TYPES["day-after"][0]
    data_type_name = DATA_TYPES["day-after" if is_day_after else "next"][1]

    now = now or datetime.now(JST)
    today = now.astimezone(JST).date()
    # Keep each download focused on the live planning horizon.
    # 02: today through tomorrow; 05: day after tomorrow only.
    date_from, date_to = query_date_range(today, day_after=is_day_after)
    start_dt = datetime(date_from.year, date_from.month, date_from.day)
    end_dt = datetime(date_to.year, date_to.month, date_to.day)
    csv_text, metadata = fetch_raw_csv(
        start_dt, end_dt, data_type=data_type, data_type_name=data_type_name
    )
    columns, day_records, source_update = parse_csv_text(csv_text)

    display_date_text = select_target_date(day_records, today, day_after=is_day_after)
    display_date = datetime.strptime(display_date_text, "%Y-%m-%d").date()
    display_records = [
        row for row in day_records
        if row["targetDate"] == display_date_text and row["area"] != "沖縄"
    ]
    if not display_records:
        label = "翌々日" if is_day_after else "当日"
        raise DataNotPublished(
            f"{label} {display_date:%Y/%m/%d} の広域予備率はまだ公表されていません"
        )

    if is_day_after:
        selected_ts = min(row["ts"] for row in display_records)
    else:
        selected_ts = select_active_interval(display_records, now)

    selected_rows = [
        row for row in display_records
        if row["ts"] == selected_ts and row["area"] != "沖縄"
    ]
    grouped: dict[tuple[int, str], dict[str, Any]] = {}
    area_by_name: dict[str, dict[str, Any]] = {}
    for row in selected_rows:
        key = (row["blockNo"], row["ts"])
        if key not in grouped:
            grouped[key] = {
                "targetDate": row["targetDate"], "time": row["time"], "ts": row["ts"],
                "blockNo": row["blockNo"], "areas": [],
                "blockDemandMW": row["block_demand_mw"],
                "blockSupplyMW": row["block_supply_mw"],
                "blockReserveMW": row["block_reserve_mw"],
                "reserveRate": row["wide_reserve_rate"],
                "usageRate": row["wide_usage_rate"],
            }
        if row["area"] not in grouped[key]["areas"]:
            grouped[key]["areas"].append(row["area"])
        if row["area"] in AREAS:
            demand, supply, reserve = (
                row["area_demand_mw"], row["area_supply_mw"], row["area_reserve_mw"]
            )
            reserve_rate = (
                reserve / demand * 100
                if reserve is not None and demand is not None and demand > 0
                else None
            )
            area_by_name[row["area"]] = {
                "area": row["area"], "targetDate": row["targetDate"], "time": row["time"],
                "ts": row["ts"], "blockNo": row["blockNo"], "demandMW": demand,
                "supplyMW": supply, "reserveMW": reserve, "reserveRate": reserve_rate,
                "blockReserveRate": row["wide_reserve_rate"],
            }

    blocks = list(grouped.values())
    for block in blocks:
        block["areas"].sort(key=lambda name: AREAS.index(name) if name in AREAS else 99)
        block["label"] = "・".join(block["areas"])
    blocks.sort(key=lambda block: block["blockNo"])
    area_rates = sorted(
        area_by_name.values(), key=lambda item: AREAS.index(item["area"])
    )
    if not blocks or not any(block["reserveRate"] is not None for block in blocks):
        raise RuntimeError("有効な広域ブロック予備率がありません")

    return {
        "updated": now.astimezone(JST).isoformat(timespec="seconds"),
        "sourceDataUpdated": source_update,
        "selectedAt": selected_ts,
        "defaultTargetDate": display_date_text,
        "sourcePageTitle": "広域予備率情報表示（翌々日）" if is_day_after else "広域予備率情報表示（翌日・当日）",
        "sourcePageUrl": MAIN_PAGE,
        "downloadPageTitle": "情報ダウンロード",
        "downloadPageUrl": DOWNLOAD_PAGE,
        "downloadEndpoint": DOWNLOAD_ENDPOINT,
        "dataType": data_type,
        "dataTypeName": data_type_name,
        "queryDateFrom": date_from.strftime("%Y/%m/%d"),
        "queryDateTo": date_to.strftime("%Y/%m/%d"),
        "downloadedFileName": metadata["downloadedFileName"],
        "downloadedFileNameSource": metadata["downloadedFileNameSource"],
        "suggestedFileName": metadata["suggestedFileName"],
        "contentType": metadata["contentType"],
        "requestUrl": metadata["requestUrl"],
        "unit": "MW / %",
        "excludedAreas": ["沖縄"],
        "csvColumns": columns,
        "columnsUsed": list(COLUMN_ALIASES.keys()),
        "blocks": blocks,
        "areas": area_rates,
        "records": [row for row in day_records if row["area"] != "沖縄"],
        "_archiveRecords": day_records,
    }


def self_test() -> None:
    sample = """2026/12/20 16:30 UPDATE
対象年月日,時刻,ブロックNo,エリア名,広域ブロック需要(MW),広域ブロック供給力(MW),広域ブロック予備力(MW),広域予備率(%),広域使用率(%),エリア需要(MW),エリア供給力(MW),エリア予備力(MW)
2026/12/20,16:30,1,北海道,10000,12000,2000,20.00,83.33,10000,12000,2000
2026/12/20,16:30,2,東北,20000,25000,5000,25.00,80.00,20000,25000,5000
2026/12/20,16:30,3,東京,30000,36000,6000,20.00,83.33,30000,36000,6000
2026/12/20,16:30,4,中部,40000,50000,10000,25.00,80.00,15000,18000,3000
2026/12/20,16:30,4,北陸,40000,50000,10000,25.00,80.00,5000,6500,1500
2026/12/20,16:30,4,関西,40000,50000,10000,25.00,80.00,20000,25500,5500
2026/12/20,16:30,5,中国,30000,37000,7000,23.33,81.08,10000,12500,2500
2026/12/20,16:30,5,四国,30000,37000,7000,23.33,81.08,5000,6500,1500
2026/12/20,16:30,5,九州,30000,37000,7000,23.33,81.08,15000,18000,3000
2026/12/20,16:30,6,沖縄,1000,1500,500,50.00,66.67,1000,1500,500
2026/12/20,24:00,1,北海道,10000,12000,2000,20.00,83.33,10000,12000,2000
"""
    columns, rows, update = parse_csv_text(sample)
    assert columns[0] == "対象年月日"
    assert len(rows) == 11
    assert update == "2026-12-20T16:30+09:00"
    assert rows[-1]["targetDate"] == "2026-12-20"
    assert rows[-1]["time"] == "24:00"
    assert rows[-1]["ts"] == "2026-12-20 24:00"
    assert rows[0]["wide_reserve_rate"] == 20.0
    assert rows[0]["area_reserve_mw"] == 2000.0

    day_after_sample = """2026/12/20 18:05 UPDATE
対象年月日,区分名,時刻,ブロックNo,エリア名,広域ブロック需要(MW),広域ブロック供給力(MW),広域ブロック予備力(MW),広域予備率(%),広域使用率(%),エリア需要(MW),エリア供給力(MW),エリア予備力(MW)
2026/12/22,***,00:30,1,北海道,10000,12000,2000,20.00,83.33,10000,12000,2000
"""
    day_columns, day_rows, day_update = parse_csv_text(day_after_sample)
    assert day_columns[1] == "区分名"
    assert len(day_rows) == 1
    assert day_rows[0]["category"] == "***"
    assert day_rows[0]["wide_reserve_rate"] == 20.0
    assert day_update == "2026-12-20T18:05+09:00"

    # OCCTO rows are labelled by the interval end: 13:46 belongs to 13:30-14:00.
    interval_rows = [
        {"ts": "2026-12-24 13:30"},
        {"ts": "2026-12-24 14:00"},
        {"ts": "2026-12-24 14:30"},
        {"ts": "2026-12-24 24:00"},
    ]
    assert select_active_interval(
        interval_rows, datetime(2026, 12, 24, 13, 46, tzinfo=JST)
    ) == "2026-12-24 14:00"
    assert select_active_interval(
        interval_rows, datetime(2026, 12, 24, 13, 30, tzinfo=JST)
    ) == "2026-12-24 14:00"
    assert select_active_interval(
        interval_rows, datetime(2026, 12, 24, 13, 29, tzinfo=JST)
    ) == "2026-12-24 13:30"
    assert select_active_interval(
        interval_rows, datetime(2026, 12, 24, 23, 46, tzinfo=JST)
    ) == "2026-12-24 24:00"

    # Type 05 is fetched for the exact day-after-tomorrow date, while type 02
    # spans today and tomorrow so later next-day revisions are captured.
    base_day = datetime.strptime("2026-12-22", "%Y-%m-%d").date()
    assert select_target_date(
        [{"targetDate": "2026-12-21"}, {"targetDate": "2026-12-23"}],
        base_day, day_after=True
    ) == "2026-12-23"
    assert select_target_date(
        [{"targetDate": "2026-12-22"}, {"targetDate": "2026-12-23"},
         {"targetDate": "2026-12-24"}],
        base_day, day_after=True
    ) == "2026-12-24"
    assert select_target_date(
        [{"targetDate": "2026-12-22"}, {"targetDate": "2026-12-23"}],
        base_day, day_after=False
    ) == "2026-12-22"

    # 02 requests both today and tomorrow; 05 requests only the +2 day.
    query_today = datetime.strptime("2026-12-24", "%Y-%m-%d").date()
    assert query_date_range(query_today, day_after=False) == (
        datetime.strptime("2026-12-24", "%Y-%m-%d").date(),
        datetime.strptime("2026-12-25", "%Y-%m-%d").date(),
    )
    assert query_date_range(query_today, day_after=True) == (
        datetime.strptime("2026-12-26", "%Y-%m-%d").date(),
        datetime.strptime("2026-12-26", "%Y-%m-%d").date(),
    )
    print("[OK] OCCTO CSV parser self-test passed (02 / 05 layouts, target date and download range)")
    archive_self_test()


def main() -> int:
    args = set(sys.argv[1:])
    if "--self-test" in args:
        self_test()
        return 0

    is_day_after = "--day-after" in args
    data_type, data_type_name = DATA_TYPES["day-after" if is_day_after else "next"]
    output_path = OUT_DAY_AFTER if is_day_after else OUT_NEXT

    try:
        payload = build_payload(data_type=data_type)
        if len(payload["blocks"]) < 1:
            raise RuntimeError("広域ブロックが0件です")
    except DataNotPublished as exc:
        # Keep the last known-good snapshot instead of replacing it with blanks.
        print(f"[INFO] {exc}", file=sys.stderr)
        return 0 if is_day_after else 1
    except Exception as exc:
        if is_day_after:
            # The day-after product may be unpublished or temporarily unavailable.
            # Do not block the main 02 feed, and never replace the previous good file.
            print(f"[WARN] OCCTO翌々日データを更新できません。前回の正常データを保持します: {exc}", file=sys.stderr)
            return 0
        print(f"[ERROR] OCCTO広域予備率の取得に失敗しました: {exc}", file=sys.stderr)
        return 1

    archive_records = payload.pop("_archiveRecords", [])
    try:
        archive_result = archive_daily_records(
            archive_records,
            data_type,
            {
                "updated": payload.get("updated"),
                "sourceDataUpdated": payload.get("sourceDataUpdated"),
                "sourcePageTitle": payload.get("sourcePageTitle"),
                "sourcePageUrl": payload.get("sourcePageUrl"),
                "downloadPageTitle": payload.get("downloadPageTitle"),
                "downloadPageUrl": payload.get("downloadPageUrl"),
                "downloadedFileName": payload.get("downloadedFileName"),
                "requestUrl": payload.get("requestUrl"),
                "queryDateFrom": payload.get("queryDateFrom"),
                "queryDateTo": payload.get("queryDateTo"),
                "dataTypeName": payload.get("dataTypeName"),
            },
        )
    except Exception as exc:
        print(f"[ERROR] OCCTO日別アーカイブを更新できません: {exc}", file=sys.stderr)
        return 1

    temp = output_path.with_suffix(".json.tmp")
    temp.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temp.replace(output_path)
    print(
        f"[OK] OCCTO {data_type_name} / {len(payload['blocks'])}ブロック / "
        f"{len(payload['areas'])}エリア selected={payload['selectedAt']} "
        f"sourceUpdated={payload['sourceDataUpdated']}"
    )
    print(f"[FILE] {output_path}: {payload['downloadedFileName']} ({payload['downloadedFileNameSource']})")
    print(f"[ARCHIVE] {archive_result['changed_days']}日分更新 / 累積 {archive_result['dates']}日 / {archive_result['records']}件 / {ARCHIVE_DIR}")
    print(f"[COLUMNS] {' | '.join(payload['csvColumns'])}")
    print(f"[PAGE] {payload['sourcePageTitle']} -> {payload['downloadPageTitle']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
