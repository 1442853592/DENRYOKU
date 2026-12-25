#!/usr/bin/env python3
"""
沖縄を除く日本の9電力エリアについて、30分ごとの需要・電源別発電実績を取得し、
電力需給モニター用の data.json を生成する。

データ元: Japanese Electricity Market Data Hub
https://japanesepower.org/downloadJapanesePowerMarketData.html

元データの単位は MW。画面の表示単位（万kW）に合わせて 10 で割って出力する。
このデータセットには供給力（設備・予備力）が含まれないため、supply は null とする。
発電実績合計 generation と供給力 supply を混同しないこと。
"""
from __future__ import annotations

import concurrent.futures
import csv
import io
import json
import math
import os
import re
import tempfile
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from typing import Any

JST = timezone(timedelta(hours=9))
OUT = "data.json"
SOURCE_PAGE = "https://japanesepower.org/downloadJapanesePowerMarketData.html"
MAX_STALENESS_HOURS = 3
HISTORY_DAYS = 7
USER_AGENT = "Mozilla/5.0 (compatible; DenryokuMonitor/2.0)"
OFFICIAL_DAILY_SNAPSHOT_PATH = "official_daily_snapshots.json"

AREAS = [
    ("北海道", "Hokkaido", "HokkaidoHalfHourlyData.csv"),
    ("東北", "Tohoku", "TohokuHalfHourlyData.csv"),
    ("東京", "Tokyo", "TokyoHalfHourlyData.csv"),
    ("中部", "Chubu", "ChubuuHalfHourlyData.csv"),
    ("北陸", "Hokuriku", "HokurikuHalfHourlyData.csv"),
    ("関西", "Kansai", "KansaiHalfHourlyData.csv"),
    ("中国", "Chugoku", "ChuugokuHalfHourlyData.csv"),
    ("四国", "Shikoku", "ShikokuHalfHourlyData.csv"),
    ("九州", "Kyushu", "KyushuHalfHourlyData.csv"),
]

BASE_URL = "https://japanesepower.org/"

# 月別CSVの直近実績を、当日実績とは分離して表示する対象エリア。
MONTHLY_CSV_DISPLAY_AREAS = {area for area, _english, _filename in AREAS}
MAX_MONTHLY_CSV_AGE_HOURS = 48

# 公式公表値の照合先。自動取得元（Japanese Power Market Data Hub）とは区別して表示する。
OFFICIAL_SOURCES = {
    "北海道": "https://www.hepco.co.jp/network/con_service/public_document/supply_demand_results/index.html",
    "東北": "https://nw.tohoku-epco.co.jp/consignment/retailservice/supplyanddemand/",
    "東京": "https://www4.tepco.co.jp/forecast/html/area_data-j.html",
    "中部": "https://powergrid.chuden.co.jp/denkiyoho/",
    "北陸": "https://www.rikuden.co.jp/nw_jyukyudata/area_jisseki.html",
    "関西": "https://www.kansai-td.co.jp/denkiyoho/area-performance/index.html",
    "中国": "https://www.energia.co.jp/nw/jukyuu/eria_jukyu.html",
    "四国": "https://www.yonden.co.jp/nw/supply_demand/",
    "九州": "https://www.kyuden.co.jp/td_area_jukyu/jukyu.html",
}

ALIASES = {
    "demand": [
        "Area Demand (MW)", "Area Demand", "Demand (MW)", "Demand",
        "エリア需要", "需要実績", "需要電力",
    ],
    "nuclear": ["Nuclear", "Nuclear (MW)", "原子力"],
    "thermal_lng": ["Thermal (LNG)", "LNG", "火力(LNG)", "火力（LNG）"],
    "thermal_coal": ["Thermal (Coal)", "Coal", "火力(石炭)", "火力（石炭）"],
    "thermal_oil": ["Thermal (Oil)", "Oil", "火力(石油)", "火力（石油）"],
    "thermal_other": [
        "Thermal (Other)", "Thermal Other", "火力(その他)", "火力（その他）",
    ],
    "thermal_total": ["Thermal Total", "Thermal Generation", "火力合計"],
    "hydro": ["Hydroelectric", "Hydro", "水力"],
    "geothermal": ["Geothermal", "地熱"],
    "biomass": ["Biomass", "バイオマス"],
    "solar": ["Solar PV Output", "Solar Output", "太陽光発電実績", "太陽光発電", "太陽光"],
    "solar_cut": [
        "Solar PV Curtailment", "Solar Curtailment", "太陽光出力制御量",
        "太陽光制御量",
    ],
    "wind": ["Wind Power Output", "Wind Output", "風力発電実績", "風力発電", "風力"],
    "wind_cut": [
        "Wind Power Curtailment", "Wind Curtailment", "風力出力制御量",
        "風力制御量",
    ],
    "pumped": ["Pumped Storage", "Pumped Hydro", "揚水"],
    "battery": ["Battery Storage", "Battery", "蓄電池"],
    "tie": ["Interconnected Lines", "Interconnector", "Tie Lines", "連系線"],
    "other": ["Others", "Other Generation", "その他"],
    "total": ["Total", "Total Generation", "合計"],
}

TIMESTAMP_ALIASES = [
    "Date and Time", "Datetime", "DateTime (JST)", "Timestamp",
    "Target Datetime", "対象日時", "日時",
]
DATE_ALIASES = ["Date", "年月日", "対象日付", "日付"]
TIME_ALIASES = ["Time", "時刻", "時間"]
PERIOD_ALIASES = ["PeriodID", "Period ID", "時刻コード", "コマ番号"]


def normalize(value: str) -> str:
    value = str(value or "").strip().lower()
    return re.sub(r"[^a-z0-9ぁ-んァ-ヶ一-龠]", "", value)


def find_column(headers: list[str], aliases: list[str]) -> int | None:
    normalized_headers = [normalize(value) for value in headers]
    normalized_aliases = [normalize(value) for value in aliases]

    for alias in normalized_aliases:
        if not alias:
            continue
        for index, header in enumerate(normalized_headers):
            if header == alias:
                return index

    # Header strings may include units or region labels. Prefer the longest
    # alias to avoid matching "Thermal (Other)" as generic "Other".
    candidates = sorted(
        (alias for alias in normalized_aliases if alias),
        key=len,
        reverse=True,
    )
    for alias in candidates:
        for index, header in enumerate(normalized_headers):
            if alias in header:
                # Do not classify "Thermal (Other)" / "火力(その他)" as
                # the separate "Other" generation category.
                if alias in {"other", "その他"} and (
                    "thermal" in header or "火力" in header
                ):
                    continue
                return index
    return None


def decode_csv(raw: bytes) -> str:
    for encoding in ("utf-8-sig", "cp932", "shift_jis", "utf-8"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            pass
    return raw.decode("utf-8", errors="replace")


def download(url: str, referer: str = SOURCE_PAGE) -> str:
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "text/csv,text/plain,*/*;q=0.8",
            "Accept-Language": "ja,en;q=0.8",
            "Referer": referer,
        },
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        raw = response.read()
    if not raw:
        raise RuntimeError(f"空のCSVが返されました: {url}")
    return decode_csv(raw)


def parse_datetime(value: str) -> datetime | None:
    value = str(value or "").strip().strip('"').replace("年", "/").replace("月", "/")
    value = value.replace("日", "").replace("　", " ").replace("T", " ")
    value = re.sub(r"\s+", " ", value)
    if not value:
        return None

    # ISO 8601, including an optional timezone suffix.
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if parsed.tzinfo is not None:
            return parsed.astimezone(JST).replace(tzinfo=None)
        return parsed
    except ValueError:
        pass

    formats = (
        "%Y/%m/%d %H:%M:%S",
        "%Y/%m/%d %H:%M",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d %H:%M",
        "%Y.%m.%d %H:%M",
        "%Y/%m/%d",
        "%Y-%m-%d",
        "%Y.%m.%d",
        "%d/%m/%Y %H:%M",
        "%d/%m/%Y",
        "%m/%d/%Y %H:%M",
        "%m/%d/%Y",
    )
    for fmt in formats:
        try:
            return datetime.strptime(value, fmt)
        except ValueError:
            continue

    # Some CSVs use "20 Dec 2026 12:00" or similar English month names.
    for fmt in ("%d %b %Y %H:%M", "%b %d, %Y %H:%M"):
        try:
            return datetime.strptime(value, fmt)
        except ValueError:
            continue
    return None


def parse_time(value: str) -> tuple[int, int] | None:
    value = str(value or "").strip().replace("：", ":")
    if not value:
        return None
    match = re.search(r"(\d{1,2}):(\d{2})", value)
    if match:
        hour, minute = int(match.group(1)), int(match.group(2))
        if hour == 24 and minute == 0:
            return 24, 0
        if 0 <= hour <= 23 and 0 <= minute <= 59:
            return hour, minute
    return None


def parse_number(value: Any) -> float | None:
    if value is None:
        return None
    raw = str(value).strip().replace(",", "").replace("−", "-")
    if not raw or raw in {"-", "--", "—", "N/A", "n/a", "null"}:
        return None
    try:
        number = float(raw)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def row_value(row: list[str], index: int | None) -> float | None:
    if index is None or index >= len(row):
        return None
    return parse_number(row[index])


def parse_feed(text: str, area: str) -> list[tuple[datetime, dict[str, Any]]]:
    reader = csv.reader(io.StringIO(text))
    rows = list(reader)
    header_index = None
    headers: list[str] = []

    for index, row in enumerate(rows):
        if not row:
            continue
        candidate = [cell.strip().lstrip("\ufeff") for cell in row]
        if find_column(candidate, ALIASES["demand"]) is not None:
            has_datetime = (
                find_column(candidate, TIMESTAMP_ALIASES) is not None
                or (
                    find_column(candidate, DATE_ALIASES) is not None
                    and (
                        find_column(candidate, TIME_ALIASES) is not None
                        or find_column(candidate, PERIOD_ALIASES) is not None
                    )
                )
            )
            if has_datetime:
                header_index = index
                headers = candidate
                break

    if header_index is None:
        raise RuntimeError(
            f"{area}: 需要・日時のヘッダーが見つかりません。CSV形式が変更された可能性があります"
        )

    columns = {
        name: find_column(headers, aliases)
        for name, aliases in ALIASES.items()
    }
    timestamp_index = find_column(headers, TIMESTAMP_ALIASES)
    date_index = find_column(headers, DATE_ALIASES)
    time_index = find_column(headers, TIME_ALIASES)
    period_index = find_column(headers, PERIOD_ALIASES)
    # "時刻コード" partially matches "時刻"; treat it as PeriodID, not HH:MM.
    if period_index is not None and time_index == period_index:
        time_index = None

    # The hub documents these feeds in MW. Convert MW to the dashboard's
    # 10,000 kW unit (万kW) using 1 MW = 0.1 万kW.
    unit_text = " ".join(cell for row in rows[:header_index + 1] for cell in row).lower()
    if "万kw" in unit_text or "10,000kw" in unit_text:
        factor = 1.0
    elif "kw" in unit_text and "mw" not in unit_text:
        factor = 0.0001
    else:
        factor = 0.1

    records: list[tuple[datetime, dict[str, Any]]] = []
    for row in rows[header_index + 1:]:
        if not row or all(not cell.strip() for cell in row):
            continue
        if timestamp_index is not None and timestamp_index < len(row):
            stamp = parse_datetime(row[timestamp_index])
        else:
            stamp = None
            if date_index is not None and date_index < len(row):
                day = parse_datetime(row[date_index])
                if day is not None:
                    clock = None
                    if time_index is not None and time_index < len(row):
                        clock = parse_time(row[time_index])
                    elif period_index is not None and period_index < len(row):
                        period = parse_number(row[period_index])
                        if period is not None and 1 <= int(period) <= 48:
                            minutes = int(period) * 30
                            clock = (minutes // 60, minutes % 60)
                    if clock is not None:
                        hour, minute = clock
                        stamp = day.replace(hour=0, minute=0, second=0, microsecond=0)
                        stamp += timedelta(hours=hour, minutes=minute)

        if stamp is None:
            continue

        demand_mw = row_value(row, columns["demand"])
        if demand_mw is None or demand_mw < 0:
            continue

        def value(name: str) -> float | None:
            raw_value = row_value(row, columns[name])
            return None if raw_value is None else round(raw_value * factor, 3)

        solar_value = value("solar")
        wind_value = value("wind")
        source_warnings = []
        if solar_value is not None and solar_value < 0:
            source_warnings.append("太陽光出力が負値のため欠損扱い")
            solar_value = None
        if wind_value is not None and wind_value < 0:
            source_warnings.append("風力出力が負値のため欠損扱い")
            wind_value = None

        thermal_keys = ("thermal_lng", "thermal_coal", "thermal_oil", "thermal_other")
        thermal_parts = [row_value(row, columns[key]) for key in thermal_keys]
        if columns.get("thermal_total") is not None and value("thermal_total") is not None:
            thermal = value("thermal_total")
        elif all(columns.get(key) is not None for key in thermal_keys) and all(
            item is not None and item >= 0 for item in thermal_parts
        ):
            thermal = round(sum(thermal_parts) * factor, 3)
        else:
            thermal = None

        # Keep "other" as the dedicated source category only. Do not fold
        # nuclear/geothermal/biomass into it, or later breakdowns double-count.
        other = value("other")

        # "Total" is area supply and may include interconnector imports.
        # Actual generation must sum local generation sources only, excluding tie lines.
        generation_keys = (
            "nuclear", "thermal_lng", "thermal_coal", "thermal_oil",
            "thermal_other", "hydro", "geothermal", "biomass", "solar",
            "wind", "other",
        )
        if all(columns.get(key) is not None for key in generation_keys):
            local_values = [row_value(row, columns[key]) for key in generation_keys]
            pumped_value = row_value(row, columns["pumped"]) if columns.get("pumped") is not None else 0.0
            battery_value = row_value(row, columns["battery"]) if columns.get("battery") is not None else 0.0
            # A blank fuel cell is unknown, not zero. Publish a complete local
            # generation total only when every required component is present.
            optional_values_complete = (
                columns.get("pumped") is not None and pumped_value is not None
                and columns.get("battery") is not None and battery_value is not None
            )
            if all(value is not None and value >= 0 for value in local_values) and optional_values_complete:
                generation = round((sum(local_values) + max(pumped_value or 0.0, 0.0) + max(battery_value or 0.0, 0.0)) * factor, 3)
            else:
                generation = None
        else:
            generation = None

        record = {
            "ts": stamp.strftime("%Y-%m-%d %H:%M"),
            "area": area,
            "demand": round(demand_mw * factor, 3),
            # This source contains generation output, not available supply capacity.
            "supply": None,
            "generation": generation,
            "areaSupply": value("total"),
            "solar": solar_value,
            "wind": wind_value,
            "sourceWarnings": source_warnings,
            "hydro": value("hydro"),
            "thermal": thermal,
            "thermalLNG": value("thermal_lng"),
            "thermalCoal": value("thermal_coal"),
            "thermalOil": value("thermal_oil"),
            "thermalOther": value("thermal_other"),
            "pumped": value("pumped"),
            "battery": value("battery"),
            "nuclear": value("nuclear"),
            "geothermal": value("geothermal"),
            "biomass": value("biomass"),
            "other": other,
            "tie": value("tie"),
            "solarCut": value("solar_cut"),
            "windCut": value("wind_cut"),
        }
        records.append((stamp, record))

    if not records:
        raise RuntimeError(f"{area}: CSVから有効な需要データを取得できませんでした")

    # Remove duplicate timestamps, keeping the last source row.
    unique: dict[str, tuple[datetime, dict[str, Any]]] = {}
    for stamp, record in records:
        unique[record["ts"]] = (stamp, record)
    return sorted(unique.values(), key=lambda item: item[0])


def merge_official_daily_snapshots(
    records: list[dict[str, Any]],
    area_status: list[dict[str, Any]],
    *,
    now: datetime | None = None,
    snapshot_path: str = OFFICIAL_DAILY_SNAPSHOT_PATH,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Merge manually verified, dated official-source snapshots without fabricating 30-minute rows."""
    now = now or datetime.now(JST).replace(tzinfo=None)
    today = now.date()
    if not os.path.isfile(snapshot_path):
        return records, area_status

    with open(snapshot_path, encoding="utf-8") as file:
        payload = json.load(file)
    if not isinstance(payload, dict) or payload.get("schemaVersion") != 1:
        raise ValueError(f"{snapshot_path}: スナップショットJSONの形式が不正です")
    if payload.get("date") != today.isoformat():
        # Dated snapshots must never leak into another day.
        return records, area_status

    status_by_area = {
        item.get("area"): item for item in area_status
        if isinstance(item, dict) and item.get("area")
    }
    latest_by_area: dict[str, datetime] = {}
    for row in records:
        if not isinstance(row, dict):
            continue
        stamp = parse_datetime(row.get("ts", ""))
        area = row.get("area")
        if area in {name for name, _english, _filename in AREAS} and stamp and stamp.date() == today:
            previous = latest_by_area.get(area)
            if previous is None or stamp > previous:
                latest_by_area[area] = stamp

    existing_keys = {
        (str(row.get("ts", "")), str(row.get("area", "")))
        for row in records if isinstance(row, dict)
    }
    checked_at = datetime.now(JST).isoformat(timespec="seconds")
    expected_areas = {name for name, _english, _filename in AREAS}
    added_by_area: dict[str, list[dict[str, Any]]] = {}

    for raw in payload.get("records", []):
        if not isinstance(raw, dict):
            continue
        area = raw.get("area")
        stamp = parse_datetime(raw.get("ts", ""))
        if area not in expected_areas or stamp is None or stamp.date() != today:
            continue
        demand = raw.get("demand")
        if isinstance(demand, bool) or not isinstance(demand, (int, float)) or not math.isfinite(demand) or demand < 0:
            raise ValueError(f"{snapshot_path}: {area} の需要実績が不正です")
        source = raw.get("source")
        if not isinstance(source, str) or not source.startswith("https://"):
            raise ValueError(f"{snapshot_path}: {area} の公式公表URLがありません")
        if not raw.get("recordKind") == "actual" or not raw.get("measurementInterval"):
            raise ValueError(f"{snapshot_path}: {area} の実績種別または対象時間帯がありません")

        row = dict(raw)
        key = (str(row["ts"]), area)
        if key not in existing_keys:
            records.append(row)
            existing_keys.add(key)
        added_by_area.setdefault(area, []).append(row)

    for area, rows in added_by_area.items():
        newest_row = max(rows, key=lambda row: str(row.get("ts", "")))
        newest_stamp = parse_datetime(newest_row["ts"])
        current_stamp = latest_by_area.get(area)
        if current_stamp is not None and current_stamp > newest_stamp:
            continue

        age_hours = (now - newest_stamp).total_seconds() / 3600
        status = "stale" if age_hours > MAX_STALENESS_HOURS else "ok"
        warning = (
            "公式公表元の当日実績スナップショットです。"
            f"対象時間帯：{newest_row.get('measurementInterval')}。"
            f"公表更新：{newest_row.get('sourceUpdated') or '不明'}。"
            "全エリア同時刻の30分値ではありません。"
        )
        status_by_area[area] = {
            "area": area,
            "source": newest_row["source"],
            "officialSource": newest_row["source"],
            "latest": newest_stamp.strftime("%Y-%m-%d %H:%M"),
            "records": len(added_by_area[area]),
            "status": status,
            "warning": warning,
            "fetchedAt": checked_at,
            "lastAttemptAt": checked_at,
            "fetchState": "success",
            "fetchError": None,
        }

    ordered_status = [status_by_area.get(name, {"area": name, "status": "error"}) for name, _e, _f in AREAS]
    print(
        f"[INFO] 公式公表元の当日実績スナップショットを追加: "
        f"{sum(len(rows) for rows in added_by_area.values())}件 / "
        f"{'・'.join(added_by_area) if added_by_area else '該当なし'}"
    )
    return records, ordered_status


def build_payload(previous_data_path: str | None = None) -> dict[str, Any]:
    checked_at = datetime.now(JST).isoformat(timespec="seconds")
    now = datetime.now(JST).replace(tzinfo=None)
    today = now.date()
    stale_before = now - timedelta(hours=MAX_STALENESS_HOURS)
    records: list[dict[str, Any]] = []
    area_status: list[dict[str, Any]] = []
    monthly_csv_latest: dict[str, dict[str, Any]] = {}

    # 前回保存分を使う場合も、日本時間の本日分だけを候補にする。
    # 前日以前のレコードを当日データとして補完することは禁止。
    cached_by_area: dict[str, list[tuple[datetime, dict[str, Any]]]] = {
        area: [] for area, _english, _filename in AREAS
    }
    previous_status_by_area: dict[str, dict[str, Any]] = {}
    if previous_data_path:
        try:
            with open(previous_data_path, encoding="utf-8") as file:
                previous_payload = json.load(file)
            previous_status_by_area = {
                item.get("area"): item
                for item in previous_payload.get("areaStatus", [])
                if isinstance(item, dict) and item.get("area")
            }
            for record in previous_payload.get("records", []):
                if not isinstance(record, dict):
                    continue
                area = record.get("area")
                stamp = parse_datetime(record.get("ts", ""))
                if area in cached_by_area and stamp is not None and stamp.date() == today:
                    cached_by_area[area].append((stamp, record))
        except (OSError, json.JSONDecodeError, TypeError) as exc:
            print(f"[WARN] 前回データを読み込めません。取得元データのみで処理します: {exc}")

    # 各エリアのCSVを並列取得して待ち時間を短縮する。
    # 同一ホストへの同時接続数は5に制限し、公開元への過剰な負荷を避ける。
    def fetch_area_csv(area: str, filename: str) -> tuple[str | None, Exception | None]:
        url = BASE_URL + filename
        try:
            print(f"[GET] {area}: {url}")
            return download(url), None
        except Exception as exc:
            return None, exc

    downloaded: dict[str, tuple[str | None, Exception | None]] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        futures = {
            pool.submit(fetch_area_csv, area, filename): area
            for area, _english, filename in AREAS
        }
        for future in concurrent.futures.as_completed(futures):
            downloaded[futures[future]] = future.result()

    for area, _english, filename in AREAS:
        url = BASE_URL + filename
        cached = cached_by_area[area]
        try:
            source_text, source_error = downloaded.get(
                area, (None, RuntimeError("CSV取得結果がありません"))
            )
            if source_error is not None:
                raise source_error
            if source_text is None:
                raise RuntimeError("CSVが空です")

            parsed = parse_feed(source_text, area)
            if not parsed:
                raise RuntimeError("CSVに有効な需給実績レコードがありません")
            latest_source_stamp = parsed[-1][0]
            if latest_source_stamp > now + timedelta(hours=6):
                raise RuntimeError(
                    f"データ時刻が未来になっています（{latest_source_stamp:%Y-%m-%d %H:%M}）"
                )

            # 月別CSVの最後の実績行は、当日分が未掲載でも「直近実績」として分離保持する。
            # 前日以前の値を records（当日実績）へ混ぜず、対象日・鮮度を必ず画面に示す。
            if area in MONTHLY_CSV_DISPLAY_AREAS:
                csv_stamp, csv_record = parsed[-1]
                csv_age = now - csv_stamp
                if (
                    csv_stamp.strftime("%Y%m") == now.strftime("%Y%m")
                    and csv_age <= timedelta(hours=MAX_MONTHLY_CSV_AGE_HOURS)
                    and csv_age >= -timedelta(hours=6)
                ):
                    latest_record = dict(csv_record)
                    latest_record.update({
                        "source": url,
                        "sourceName": "Japanese Power Market Data Hub・月別CSV",
                        "measurementInterval": "30分実績（CSV）",
                        "recordKind": "monthly-csv-actual",
                        "csvRecordUpdated": csv_stamp.strftime("%Y-%m-%d %H:%M"),
                        "fetchedAt": checked_at,
                    })
                    monthly_csv_latest[area] = latest_record

            today_rows = [(stamp, record) for stamp, record in parsed if stamp.date() == today]
            if not today_rows:
                # 取得元への通信は成功していても、本日のレコードがなければ昨日分は採用しない。
                cached_latest = max((stamp for stamp, _ in cached), default=None)
                if cached_latest is not None:
                    selected = [record for _stamp, record in cached]
                    warning = "取得元に本日分がないため、本日中に取得済みのデータで補完しています"
                    records.extend(selected)
                    area_status.append({
                        "area": area,
                        "source": url,
                        "officialSource": OFFICIAL_SOURCES.get(area),
                        "latest": cached_latest.strftime("%Y-%m-%d %H:%M"),
                        "records": len(selected),
                        "status": "fallback",
                        "warning": warning,
                        "fetchedAt": checked_at,
                        "lastAttemptAt": checked_at,
                        "fetchState": "success",
                        "fetchError": None,
                    })
                    print(f"[WARN] {area}: 本日分を前回の本日データで補完 / {cached_latest:%Y-%m-%d %H:%M} JST")
                else:
                    warning = f"本日（{today:%Y-%m-%d}）の需給実績は取得元で未公表です。前日以前のデータは採用していません"
                    area_status.append({
                        "area": area,
                        "source": url,
                        "officialSource": OFFICIAL_SOURCES.get(area),
                        "latest": None,
                        "records": 0,
                        "status": "stale",
                        "warning": warning,
                        "fetchedAt": checked_at,
                        "lastAttemptAt": checked_at,
                        "fetchState": "success",
                        "fetchError": None,
                    })
                    print(f"[WAIT] {area}: {warning}")
                continue

            latest_stamp = max(stamp for stamp, _record in today_rows)
            selected = [record for _stamp, record in today_rows]
            status = "ok"
            warning = None
            if latest_stamp < stale_before:
                age_hours = (now - latest_stamp).total_seconds() / 3600
                status = "stale"
                warning = f"本日分の更新待ち（最終実績から約{age_hours:.1f}時間）"

                # 本日分のキャッシュが取得元より新しい場合に限り補完する。
                cached_latest = max((stamp for stamp, _ in cached), default=None)
                if cached_latest is not None and cached_latest > latest_stamp:
                    selected = [record for _stamp, record in cached]
                    latest_stamp = cached_latest
                    status = "fallback"
                    warning += "。本日中に取得済みのデータで補完しています"

            records.extend(selected)
            area_status.append({
                "area": area,
                "source": url,
                "officialSource": OFFICIAL_SOURCES.get(area),
                "latest": latest_stamp.strftime("%Y-%m-%d %H:%M"),
                "records": len(selected),
                "status": status,
                "warning": warning,
                "fetchedAt": checked_at,
                "lastAttemptAt": checked_at,
                "fetchState": "success",
                "fetchError": None,
            })
            if status == "ok":
                print(f"[OK] {area}: {len(selected)}件 / 本日最新 {latest_stamp:%Y-%m-%d %H:%M} JST")
            else:
                print(f"[WARN] {area}: {status} / 本日最新 {latest_stamp:%Y-%m-%d %H:%M} JST / {warning}")

        except Exception as exc:
            previous_status = previous_status_by_area.get(area, {})
            if not cached:
                warning = f"本日データの取得失敗・補完データなし: {exc}"
                area_status.append({
                    "area": area,
                    "source": url,
                    "officialSource": OFFICIAL_SOURCES.get(area),
                    "latest": None,
                    "records": 0,
                    "status": "error",
                    "warning": warning,
                    "fetchedAt": previous_status.get("fetchedAt"),
                    "lastAttemptAt": checked_at,
                    "fetchState": "error",
                    "fetchError": str(exc)[:500],
                })
                print(f"[ERROR] {area}: {warning}")
                continue

            cached_latest = max(stamp for stamp, _record in cached)
            cached_records = [record for _stamp, record in cached]
            records.extend(cached_records)
            warning = f"取得元に接続できないため、本日中に取得済みのデータで補完しています: {exc}"
            area_status.append({
                "area": area,
                "source": url,
                "officialSource": OFFICIAL_SOURCES.get(area),
                "latest": cached_latest.strftime("%Y-%m-%d %H:%M"),
                "records": len(cached_records),
                "status": "fallback",
                "warning": warning,
                "fetchedAt": previous_status.get("fetchedAt"),
                "lastAttemptAt": checked_at,
                "fetchState": "error",
                "fetchError": str(exc)[:500],
            })
            print(f"[WARN] {area}: 本日中のキャッシュで補完 / {cached_latest:%Y-%m-%d %H:%M} JST / {exc}")

    records, area_status = merge_official_daily_snapshots(records, area_status, now=now)

    # 当日分の公式スナップショットが月別CSVの最終行より新しければ、直近値を上書きする。
    for record in records:
        area = record.get("area")
        if area not in MONTHLY_CSV_DISPLAY_AREAS:
            continue
        old = monthly_csv_latest.get(area)
        if old is None or str(record.get("ts", "")) > str(old.get("ts", "")):
            monthly_csv_latest[area] = dict(record)

    last_available_records = sorted(
        monthly_csv_latest.values(), key=lambda record: (record["ts"], record["area"])
    )
    last_available_by_area = {
        record["area"]: record for record in last_available_records
    }
    for status in area_status:
        last_row = last_available_by_area.get(status.get("area"))
        status["latestAvailable"] = last_row.get("ts") if last_row else None
        status["latestAvailableSource"] = last_row.get("sourceName") if last_row else None
        if status.get("latest") is None and last_row:
            status["warning"] = (
                f"本日分は未掲載。月別CSVの直近実績は {last_row['ts']} "
                "（前日以前の値を本日実績としては使用していません）"
            )

    records.sort(key=lambda record: (record["ts"], record["area"]))
    return {
        "updated": datetime.now(JST).isoformat(timespec="seconds"),
        "source": SOURCE_PAGE,
        "sourceNote": (
            "日本時間の本日分のみ表示します。本日データ未公表・取得失敗時は前日以前の値で補完しません。"
            "元データの更新時刻・精度・提供可用性は各地域で異なる場合があります。"
            "日付・対象時間帯を明記した公式公表元の確認済みスナップショットを追加する場合があります。"
        ),
        "unit": "万kW",
        "areas": [area for area, _english, _filename in AREAS],
        "areaStatus": area_status,
        "records": records,
        "lastAvailableRecords": last_available_records,
    }

def self_test() -> None:
    english = """Date and Time,Area Demand (MW),Nuclear,Thermal (LNG),Thermal (Coal),Thermal (Oil),Thermal (Other),Hydroelectric,Geothermal,Biomass,Solar PV Output,Solar PV Curtailment,Wind Power Output,Wind Power Curtailment,Pumped Storage,Battery Storage,Interconnected Lines,Others,Total
2026-12-20 12:00,10000,0,3000,1000,100,50,500,10,20,2000,100,300,10,-20,0,40,30,7030
"""
    rows = parse_feed(english, "東京")
    assert len(rows) == 1
    stamp, record = rows[0]
    assert stamp == datetime(2026, 12, 20, 12, 0)
    assert record["demand"] == 1000.0
    assert record["solar"] == 200.0
    assert record["solarCut"] == 10.0
    assert record["thermal"] == 415.0
    assert record["supply"] is None
    assert record["generation"] == 701.0
    assert record["other"] == 3.0
    assert record["areaSupply"] == 703.0

    # A feed that omits pumped storage or batteries must not imply these as zero
    # when publishing a supposedly complete local-generation total.
    no_optional_header = """Date and Time,Area Demand (MW),Nuclear,Thermal (LNG),Thermal (Coal),Thermal (Oil),Thermal (Other),Hydroelectric,Geothermal,Biomass,Solar PV Output,Wind Power Output,Others,Total
2026-12-20 12:00,10000,0,3000,1000,100,50,500,10,20,2000,300,30,7030
"""
    no_optional_rows = parse_feed(no_optional_header, "東京")
    assert no_optional_rows[0][1]["generation"] is None
    assert record["thermalLNG"] == 300.0
    assert record["thermalCoal"] == 100.0
    assert record["thermalOil"] == 10.0
    assert record["thermalOther"] == 5.0
    assert record["pumped"] == -2.0
    assert record["battery"] == 0.0

    japanese = """年月日,時刻コード,エリア需要,原子力,火力(LNG),火力(石炭),火力(石油),火力(その他),水力,地熱,バイオマス,太陽光発電実績,太陽光出力制御量,風力発電実績,風力出力制御量,揚水,蓄電池,連系線,その他,合計(MW)
2026/12/20,25,10000,0,3000,1000,100,50,500,10,20,2000,100,300,10,-20,0,40,30,7030
"""
    rows = parse_feed(japanese, "関西")
    assert rows[0][0] == datetime(2026, 12, 20, 12, 30)
    assert rows[0][1]["demand"] == 1000.0

    # Generic "太陽光"/"風力" substrings must not capture curtailment columns.
    ambiguous = """年月日,時刻コード,エリア需要,太陽光出力制御量,風力出力制御量,合計(MW)
2026/12/20,25,10000,-500,-100,9400
"""
    ambiguous_rows = parse_feed(ambiguous, "東北")
    assert ambiguous_rows[0][1]["solar"] is None
    assert ambiguous_rows[0][1]["wind"] is None
    assert ambiguous_rows[0][1]["solarCut"] == -50.0
    assert ambiguous_rows[0][1]["windCut"] == -10.0

    # A single area's HTTP failure must not discard the other eight areas.
    from unittest.mock import patch
    now = datetime.now(JST).replace(tzinfo=None).replace(second=0, microsecond=0)
    live_csv = (
        "Date and Time,Area Demand (MW),Solar PV Output,Total\n"
        f"{now:%Y-%m-%d %H:%M},10000,2500,10000\n"
    )
    def mocked_download(url: str) -> str:
        if "TohokuHalfHourlyData.csv" in url:
            raise OSError("simulated source outage")
        return live_csv
    with patch.object(sys.modules[__name__], "download", side_effect=mocked_download):
        isolated = build_payload()
    assert len(isolated["areaStatus"]) == 9
    assert isolated["areaStatus"][1]["area"] == "東北"
    assert isolated["areaStatus"][1]["status"] == "error"
    assert len([r for r in isolated["records"] if r["area"] == "東北"]) == 0
    assert len({r["area"] for r in isolated["records"]}) == 8
    assert all(item.get("lastAttemptAt") for item in isolated["areaStatus"])
    assert all(item.get("officialSource", "").startswith("https://") for item in isolated["areaStatus"])
    assert set(OFFICIAL_SOURCES) == {area for area, _english, _filename in AREAS}
    assert all(item.get("fetchedAt") for item in isolated["areaStatus"] if item["status"] == "ok")
    # 前日だけのCSV・前日キャッシュは、本日データとして絶対に採用しない。
    yesterday = now - timedelta(days=1)
    old_csv = (
        "Date and Time,Area Demand (MW),Solar PV Output,Total\n"
        f"{yesterday:%Y-%m-%d %H:%M},10000,2500,10000\n"
    )
    previous_records = [
        {"area": area, "ts": f"{yesterday:%Y-%m-%d %H:%M}", "demand": 1000.0}
        for area, _english, _filename in AREAS
    ]
    previous_payload = {"records": previous_records, "areaStatus": []}
    previous_path = None
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", suffix=".json", delete=False) as file:
        json.dump(previous_payload, file, ensure_ascii=False)
        previous_path = file.name
    try:
        with patch.object(sys.modules[__name__], "download", return_value=old_csv):
            no_today = build_payload(previous_path)
    finally:
        if previous_path and os.path.exists(previous_path):
            os.unlink(previous_path)
    assert len(no_today["areaStatus"]) == 9
    monthly_areas = {area for area, _english, _filename in AREAS}
    monthly_rows = no_today["lastAvailableRecords"]
    assert {row["area"] for row in monthly_rows} == monthly_areas
    assert all(row["recordKind"] in {"monthly-csv-actual", "actual"} for row in monthly_rows)
    assert {row["area"] for row in monthly_rows} == monthly_areas
    assert all(row["ts"] for row in monthly_rows)
    tokyo_status = next(item for item in no_today["areaStatus"] if item["area"] == "東京")
    assert tokyo_status["latest"] is None
    assert tokyo_status["latestAvailable"] == f"{yesterday:%Y-%m-%d %H:%M}"
    expected_snapshot_areas = {"北陸", "四国", "九州"}
    assert {row["area"] for row in no_today["records"]} == expected_snapshot_areas
    assert all(row["ts"].startswith(now.date().isoformat()) for row in no_today["records"])
    for item in no_today["areaStatus"]:
        assert item["status"] == "stale" and item["fetchState"] == "success"
        if item["area"] in expected_snapshot_areas:
            assert item["records"] == 1 and item["latest"].startswith(now.date().isoformat())
            assert item["officialSource"].startswith("https://")
        else:
            assert item["latest"] is None and item["records"] == 0
            assert item["area"] in monthly_areas
            assert "月別CSVの直近実績は" in item["warning"]
            assert "本日実績としては使用していません" in item["warning"]

    # Official daily snapshots are admitted only for their exact JST date,
    # retain their original observation intervals, and keep public supply
    # separate from the source feed's supply/generation calculation fields.
    snapshot = {
        "schemaVersion": 1,
        "date": now.date().isoformat(),
        "records": [{
            "ts": f"{now:%Y-%m-%d} 10:00",
            "area": "北海道",
            "demand": 321.0,
            "supply": None,
            "publishedSupply": 333.0,
            "generation": None,
            "recordKind": "actual",
            "measurementInterval": "10:00〜11:00（1時間実績）",
            "sourceUpdated": f"{now:%Y-%m-%d} 11:05",
            "sourceName": "自己テスト公式公表元",
            "source": "https://example.com/official",
        }]
    }
    snapshot_path = None
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", suffix=".json", delete=False) as file:
        json.dump(snapshot, file, ensure_ascii=False)
        snapshot_path = file.name
    try:
        base_status = [{"area": area, "status": "stale", "records": 0, "latest": None}
                       for area, _english, _filename in AREAS]
        merged, merged_status = merge_official_daily_snapshots(
            [], base_status, now=now, snapshot_path=snapshot_path
        )
    finally:
        if snapshot_path and os.path.exists(snapshot_path):
            os.unlink(snapshot_path)
    assert len(merged) == 1
    assert merged[0]["publishedSupply"] == 333.0
    assert merged[0]["supply"] is None and merged[0]["generation"] is None
    hokkaido_status = next(item for item in merged_status if item["area"] == "北海道")
    assert hokkaido_status["officialSource"] == "https://example.com/official"
    assert hokkaido_status["latest"] == f"{now:%Y-%m-%d} 10:00"

    print("[OK] 英語・日本語CSV / 個別障害分離 / 本日限定 / 公式実績スナップショットのテストに成功しました")


def main() -> int:
    if "--self-test" in sys.argv:
        self_test()
        return 0

    try:
        previous_data_path = None
        if "--previous-data" in sys.argv:
            option_index = sys.argv.index("--previous-data")
            if option_index + 1 >= len(sys.argv):
                raise ValueError("--previous-data の後にファイルパスが必要です")
            previous_data_path = sys.argv[option_index + 1]
        payload = build_payload(previous_data_path)
    except Exception as exc:
        print(f"[ERROR] 全国9エリアのデータ取得に失敗しました: {exc}", file=sys.stderr)
        return 1

    if len(payload["areaStatus"]) != len(AREAS):
        print("[ERROR] 9エリア分の取得ステータスが揃っていません", file=sys.stderr)
        return 1

    temp_path = OUT + ".tmp"
    with open(temp_path, "w", encoding="utf-8") as file:
        json.dump(payload, file, ensure_ascii=False, indent=2)
        file.write("\n")
    # Replace atomically so a failed write cannot corrupt the last good file.
    import os
    os.replace(temp_path, OUT)

    print(
        f"[OK] {len(payload['areas'])}エリア / {len(payload['records'])}件を "
        f"{OUT} に書き出しました（更新 {payload['updated']}）"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
