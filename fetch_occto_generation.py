#!/usr/bin/env python3
"""Fetch and aggregate OCCTO unit-level generation actuals.

The public OCCTO CSV stores energy for each 30-minute interval in kWh.
This module converts interval energy to average power (万kW), keeps interval
start timestamps, and never treats missing unit measurements as zero.
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import math
import re
import sys
import tempfile
import time
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from http.cookiejar import CookieJar
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import (
    HTTPCookieProcessor,
    Request,
    build_opener,
)

JST = timezone(timedelta(hours=9))
BASE_URL = "https://hatsuden-kokai.occto.or.jp/hks-web-public"
DISCLAIMER_URL = BASE_URL + "/disclaimer-agree/next"
SEARCH_URL = BASE_URL + "/info/hks/search"
DOWNLOAD_URL = BASE_URL + "/info/hks/downloadCsv"
SOURCE_URL = "https://hatsuden-kokai.occto.or.jp/hks-web-public/info/home"
OUT = Path("occto_generation.json")
AREAS = [
    "北海道", "東北", "東京", "中部", "北陸",
    "関西", "中国", "四国", "九州",
]
FUEL_KEYS = (
    "nuclear", "hydro", "thermalCoal", "thermalGas", "thermalOil",
    "geothermal", "wind", "solar", "biomass", "other",
)
FUEL_MAP = {
    "原子力": "nuclear",
    "水力": "hydro",
    "火力（石炭）": "thermalCoal",
    "火力(石炭)": "thermalCoal",
    "火力（ガス）": "thermalGas",
    "火力(ガス)": "thermalGas",
    "火力（LNG）": "thermalGas",
    "火力(LNG)": "thermalGas",
    "火力（石油）": "thermalOil",
    "火力(石油)": "thermalOil",
    "地熱": "geothermal",
    "風力": "wind",
    "太陽光・太陽熱": "solar",
    "太陽光太陽熱": "solar",
    "太陽光": "solar",
    "バイオマス": "biomass",
    "その他（不明含む）": "other",
    "その他(不明含む)": "other",
    "火力（その他）": "other",
    "火力(その他)": "other",
    "その他": "other",
}
USER_AGENT = "Mozilla/5.0 (compatible; PowerGridMonitor/1.0)"


def now_jst() -> datetime:
    return datetime.now(JST)


def iso_now(value: datetime | None = None) -> str:
    return (value or now_jst()).astimezone(JST).isoformat(timespec="seconds")


def parse_datetime(value: str) -> datetime | None:
    value = (value or "").strip()
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed.astimezone(JST) if parsed.tzinfo else parsed.replace(tzinfo=JST)
    except ValueError:
        pass
    for fmt in ("%Y/%m/%d %H:%M:%S", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(value, fmt).replace(tzinfo=JST)
        except ValueError:
            pass
    return None


def decode_csv(raw: bytes) -> str:
    for encoding in ("utf-8-sig", "cp932", "shift_jis"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise ValueError("OCCTO CSVの文字コードを判定できません")


def make_multipart(fields: list[tuple[str, str]]) -> tuple[bytes, str]:
    boundary = "----PGMOCCTO" + str(int(time.time() * 1000))
    chunks: list[bytes] = []
    for name, value in fields:
        chunks.extend([
            ("--" + boundary + "\r\n").encode("ascii"),
            ('Content-Disposition: form-data; name="' + name + '"\r\n\r\n').encode("ascii"),
            value.encode("utf-8"),
            b"\r\n",
        ])
    chunks.append(("--" + boundary + "--\r\n").encode("ascii"))
    return b"".join(chunks), "multipart/form-data; boundary=" + boundary


def open_request(opener, url: str, *, data: bytes | None = None,
                 headers: dict[str, str] | None = None, timeout: int = 60):
    request_headers = {
        "User-Agent": USER_AGENT,
        "Accept": "text/csv,text/plain,*/*",
        "Referer": SOURCE_URL,
    }
    if headers:
        request_headers.update(headers)
    request = Request(url, data=data, headers=request_headers)
    with opener.open(request, timeout=timeout) as response:
        body = response.read()
        if response.status < 200 or response.status >= 300:
            raise RuntimeError(f"OCCTO HTTP {response.status}")
        return body, dict(response.headers.items())


def download_csv(date_from: date, date_to: date) -> bytes:
    jar = CookieJar()
    opener = build_opener(HTTPCookieProcessor(jar))

    # Register the public-site disclaimer agreement and establish the session.
    agreed_url = DISCLAIMER_URL + "?" + urlencode({"agreed": "0"})
    open_request(
        opener, agreed_url, data=b"",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )

    params = [
        ("areaCheckbox", "99"),
        ("hatudenHosikiCheckbox", "99"),
        ("tgtDateDateFrom", date_from.strftime("%Y/%m/%d")),
        ("tgtDateDateTo", date_to.strftime("%Y/%m/%d")),
    ]
    multipart, content_type = make_multipart(params)
    open_request(
        opener, SEARCH_URL, data=multipart,
        headers={"Content-Type": content_type, "Origin": "https://hatsuden-kokai.occto.or.jp"},
    )

    download_url = DOWNLOAD_URL + "?" + urlencode(params)
    raw, headers = open_request(
        opener, download_url,
        headers={"Accept": "text/csv,application/octet-stream,*/*"},
        timeout=120,
    )
    if not raw or len(raw) < 100:
        raise RuntimeError("OCCTO CSVが空、または異常に小さいです")
    return raw


def parse_integer(value: str) -> int | None:
    text = (value or "").strip().replace(",", "")
    if text in ("", "-", "－", "—", "―", "N/A"):
        return None
    if not re.fullmatch(r"-?\d+", text):
        raise ValueError("発電実績セルが整数ではありません: " + text[:40])
    number = int(text)
    if number < 0:
        raise ValueError("発電実績に負値があります")
    return number


def parse_rows(csv_text: str) -> list[dict[str, Any]]:
    reader = csv.reader(io.StringIO(csv_text, newline=""))
    units: dict[tuple[str, str, str, str], dict[str, Any]] = {}
    for line_number, row in enumerate(reader, start=1):
        if not row or len(row) < 56:
            continue
        area = row[1].strip()
        if area not in AREAS:
            continue
        try:
            target_day = datetime.strptime(row[5].strip(), "%Y/%m/%d").date()
        except ValueError:
            continue
        plant_code, plant_name, unit_name = row[0].strip(), row[2].strip(), row[3].strip()
        fuel_label = row[4].strip()
        fuel_key = FUEL_MAP.get(fuel_label)
        if not fuel_key:
            fuel_key = "other"

        values = [parse_integer(value) for value in row[6:54]]
        if len(values) != 48:
            raise ValueError(f"{line_number}行目: 30分値が48コマではありません")
        updated = parse_datetime(row[55].strip()) if len(row) > 55 else None
        key = (area, target_day.isoformat(), plant_code, unit_name)
        record = {
            "area": area,
            "date": target_day.isoformat(),
            "plantCode": plant_code,
            "plant": plant_name,
            "unit": unit_name,
            "fuel": fuel_key,
            "fuelLabel": fuel_label,
            "valuesKwh": values,
            "updatedAt": updated.isoformat(timespec="seconds") if updated else None,
        }
        previous = units.get(key)
        if previous is None:
            units[key] = record
        else:
            old_updated = parse_datetime((previous.get("updatedAt") or "").replace("T", " "))
            if updated and (old_updated is None or updated >= old_updated):
                units[key] = record
    return list(units.values())


def kwh30_to_man_kw(value: int | float) -> float:
    # kWh per 30 min -> average kW (×2) -> 万kW (÷10,000).
    return round(float(value) / 5000.0, 4)


def aggregate_units(units: list[dict[str, Any]]) -> list[dict[str, Any]]:
    buckets: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for unit in units:
        buckets[(unit["area"], unit["date"])].append(unit)

    records: list[dict[str, Any]] = []
    for (area, day), area_units in sorted(buckets.items()):
        for slot in range(48):
            start_minute = slot * 30
            hour, minute = divmod(start_minute, 60)
            stamp = f"{day} {hour:02d}:{minute:02d}"
            unit_count = len(area_units)
            missing_units = 0
            sums = {key: 0 for key in FUEL_KEYS}
            missing_by_fuel = {key: 0 for key in FUEL_KEYS}
            known_total = 0
            known_unit_count = 0
            updated_times = []

            for unit in area_units:
                if unit.get("updatedAt"):
                    updated_times.append(unit["updatedAt"])
                value = unit["valuesKwh"][slot]
                if value is None:
                    missing_units += 1
                    missing_by_fuel[unit["fuel"]] += 1
                    continue
                sums[unit["fuel"]] += value
                known_total += value
                known_unit_count += 1

            fuel_values: dict[str, float | None] = {}
            for key in FUEL_KEYS:
                class_count = sum(1 for unit in area_units if unit["fuel"] == key)
                if class_count == 0:
                    fuel_values[key] = 0.0
                elif missing_by_fuel[key]:
                    fuel_values[key] = None
                else:
                    fuel_values[key] = kwh30_to_man_kw(sums[key])

            complete = missing_units == 0 and unit_count > 0
            generation = kwh30_to_man_kw(known_total) if complete else None
            thermal = None
            if not any(fuel_values[key] is None for key in ("thermalCoal", "thermalGas", "thermalOil")):
                thermal = round(sum(float(fuel_values[key] or 0) for key in ("thermalCoal", "thermalGas", "thermalOil")), 4)

            records.append({
                "ts": stamp,
                "area": area,
                "generation": generation,
                "generationKnownPartial": kwh30_to_man_kw(known_total),
                **fuel_values,
                "thermal": thermal,
                "unitCount": unit_count,
                "knownUnitCount": known_unit_count,
                "missingUnitCount": missing_units,
                "coverage": round(known_unit_count / unit_count, 4) if unit_count else 0,
                "complete": complete,
                "updatedAt": max(updated_times) if updated_times else None,
                "sourceType": "occto-unit",
                "sourceName": "OCCTO ユニット別発電実績公開システム",
                "energyUnit": "kWh/30分",
                "powerUnit": "万kW（30分平均）",
            })
    return records


def load_existing() -> dict[str, Any] | None:
    try:
        payload = json.loads(OUT.read_text(encoding="utf-8"))
        return payload if isinstance(payload, dict) else None
    except (OSError, ValueError):
        return None


def should_skip(existing: dict[str, Any] | None, now: datetime, force: bool) -> bool:
    if force or not existing:
        return False
    last_attempt = parse_datetime(str(existing.get("lastAttemptAt", "")).replace("T", " "))
    if last_attempt and (now - last_attempt).total_seconds() < 3600 and existing.get("status") != "ok":
        return True
    fetched = parse_datetime(str(existing.get("fetchedAt", "")).replace("T", " "))
    if existing.get("status") == "ok" and fetched and fetched.date() == now.date():
        # A pre-16:00 run targets the day before yesterday; fetch once more
        # after the OCCTO publication window to pick up the newer published day.
        if fetched.hour >= 16 or now.hour < 16:
            return True
    return False


def write_payload(payload: dict[str, Any]) -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=OUT.parent, delete=False) as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
        handle.write("\n")
        temp_name = handle.name
    Path(temp_name).replace(OUT)


def run_self_test() -> None:
    row = ["10001", "東京", "試験発電所", "1号機", "火力（ガス）", "2026/12/20"]
    row += ["10000"] * 48
    row += ["480000", "2026/12/21 15:30:00"]
    row[6 + 1] = ""  # one missing measurement must not be silently changed to zero
    parsed = parse_rows("\n".join([",".join(["発電所コード"] * 56), ",".join(row)]))
    assert len(parsed) == 1
    assert parsed[0]["valuesKwh"][1] is None
    records = aggregate_units(parsed)
    assert len(records) == 48
    assert records[0]["ts"] == "2026-12-20 00:00"
    assert records[0]["generation"] == 2.0  # 10,000 kWh / 5,000 = 2 万kW
    assert records[0]["complete"] is True
    assert records[1]["generation"] is None
    assert records[1]["missingUnitCount"] == 1
    assert records[1]["generationKnownPartial"] == 0.0

    # Biomass generation is a distinct fuel key and must not cause aggregation
    # to fail or be silently omitted from the per-area generation total.
    biomass_row = ["10002", "東京", "試験バイオマス", "1号機", "バイオマス", "2026/12/20"]
    biomass_row += ["5000"] * 48 + ["240000", "2026/12/21 15:30:00"]
    biomass_units = parse_rows("\\n".join([",".join(["発電所コード"] * 56), ",".join(biomass_row)]))
    biomass_records = aggregate_units(biomass_units)
    assert biomass_records[0]["biomass"] == 1.0
    assert biomass_records[0]["generation"] == 1.0

    assert parse_datetime("2026/12/21 15:30:00") is not None
    print("[OK] OCCTO unit generation CSV parser / 48 slots / kWh-to-万kW / missing-data tests")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--days", type=int, default=14, help="過去何日分を取得するか（最大31日）")
    parser.add_argument("--force", action="store_true", help="更新間隔の判定を無視して再取得")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        run_self_test()
        return
    if not 1 <= args.days <= 31:
        raise SystemExit("--days は1〜31の範囲で指定してください")

    now = now_jst()
    existing = load_existing()
    if should_skip(existing, now, args.force):
        print("OCCTO発電実績: 本日の取得済みデータを維持します。")
        return

    # OCCTO's public dataset is refreshed around 15:30; follow the public
    # system's established cutoff for its latest complete target date.
    end_day = now.date() - timedelta(days=1 if now.hour >= 16 else 2)
    start_day = end_day - timedelta(days=args.days - 1)
    attempt_at = iso_now(now)

    try:
        raw = download_csv(start_day, end_day)
        csv_text = decode_csv(raw)
        units = parse_rows(csv_text)
        if not units:
            raise RuntimeError("指定期間のOCCTO発電実績CSVに9エリアの有効データがありません")
        records = aggregate_units(units)
        if not records:
            raise RuntimeError("OCCTO発電実績をエリア・30分コマに集計できません")
        present_areas = sorted({row["area"] for row in records})
        present_dates = sorted({row["ts"][:10] for row in records})
        payload = {
            "schemaVersion": 1,
            "status": "ok",
            "source": "OCCTO ユニット別発電実績公開システム",
            "sourceUrl": SOURCE_URL,
            "unit": "万kW",
            "interval": "30分平均電力（元データ：kWh/30分）",
            "updatedAt": iso_now(),
            "fetchedAt": attempt_at,
            "lastAttemptAt": attempt_at,
            "targetDateFrom": start_day.isoformat(),
            "targetDateTo": end_day.isoformat(),
            "availableDates": present_dates,
            "areas": present_areas,
            "unitRecordCount": len(units),
            "records": records,
            "warning": (
                "OCCTOの速報値には欠落が含まれる場合があります。"
                "各コマの全ユニット値が揃わない場合、generationはnullとし、部分合計を正式な発電合計として扱いません。"
            ),
        }
        write_payload(payload)
        complete_count = sum(1 for row in records if row["complete"])
        print(
            f"OCCTO発電実績取得OK: {len(units)}ユニット行 / "
            f"{len(records)}エリア・コマ / {len(present_areas)}/9エリア / "
            f"完全コマ {complete_count} / 対象 {start_day}〜{end_day}"
        )
    except Exception as exc:
        message = f"{type(exc).__name__}: {exc}"
        if existing and existing.get("records"):
            existing["status"] = "stale"
            existing["lastAttemptAt"] = attempt_at
            existing["warning"] = "OCCTO再取得失敗。前回の取得済みデータを維持しています: " + message
            write_payload(existing)
        else:
            write_payload({
                "schemaVersion": 1,
                "status": "error",
                "source": "OCCTO ユニット別発電実績公開システム",
                "sourceUrl": SOURCE_URL,
                "unit": "万kW",
                "interval": "30分平均電力（元データ：kWh/30分）",
                "updatedAt": iso_now(),
                "fetchedAt": None,
                "lastAttemptAt": attempt_at,
                "targetDateFrom": start_day.isoformat(),
                "targetDateTo": end_day.isoformat(),
                "availableDates": [],
                "areas": [],
                "unitRecordCount": 0,
                "records": [],
                "warning": message,
            })
        print("::warning::OCCTO発電実績の取得に失敗しました。既存の発電実績データは保持します: " + message)


if __name__ == "__main__":
    main()
