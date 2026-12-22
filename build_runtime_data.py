#!/usr/bin/env python3
"""Build the compact browser feed for Tepcon from data without OCCTO day-after input."""
from __future__ import annotations

import hashlib
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
JST = timezone(timedelta(hours=9))
def read_json(path: Path) -> dict:
    if not path.is_file():
        raise FileNotFoundError(f"必要なデータファイルがありません: {path}")
    value = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(value, dict):
        raise ValueError(f"JSONの形式が不正です: {path}")
    return value


def write_compact(path: Path, payload: dict) -> int:
    body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n"
    path.write_text(body, encoding="utf-8")
    return len(body.encode("utf-8"))


def latest_record(rows: list[dict], area: str) -> dict | None:
    candidates = [row for row in rows if isinstance(row, dict) and row.get("area") == area and row.get("ts")]
    return max(candidates, key=lambda row: str(row.get("ts", ""))) if candidates else None


def today_rows(rows: list[dict], day: str, area: str) -> list[dict]:
    return [
        row for row in rows
        if isinstance(row, dict) and row.get("date") == day and row.get("area") == area
    ]


def build_snapshot(today: str) -> dict:
    power = read_json(ROOT / "data.json")
    occto = read_json(ROOT / "occto_reserve.json")
    solar = read_json(ROOT / "solar_outlook.json")
    imbalance_index = read_json(ROOT / "imbalance_index.json")

    power_rows = power.get("records") if isinstance(power.get("records"), list) else []
    latest_tokyo_power = latest_record(power_rows, "東京")
    area_status = power.get("areaStatus") if isinstance(power.get("areaStatus"), list) else []

    occto_areas = occto.get("areas") if isinstance(occto.get("areas"), list) else []
    occto_blocks = occto.get("blocks") if isinstance(occto.get("blocks"), list) else []

    solar_areas = solar.get("areas") if isinstance(solar.get("areas"), list) else []
    tokyo_solar = next((item for item in solar_areas if isinstance(item, dict) and item.get("area") == "東京"), None)

    month_key = today[:4] + today[5:7]
    month_path = ROOT / "imbalance_data" / f"{month_key}.json"
    month = read_json(month_path)
    month_rows = month.get("records") if isinstance(month.get("records"), list) else []
    tokyo_today_prices = today_rows(month_rows, today, "東京")

    power_status = [
        {
            "area": item.get("area"),
            "latest": item.get("latest"),
            "status": item.get("status"),
            "fetchState": item.get("fetchState"),
        }
        for item in area_status if isinstance(item, dict)
    ]
    solar_stamp = None
    if tokyo_solar:
        solar_stamp = {
            "sourceUpdated": tokyo_solar.get("sourceUpdated"),
            "fetchStatus": tokyo_solar.get("fetchStatus"),
            "fetchState": tokyo_solar.get("fetchState"),
            "today": tokyo_solar.get("today"),
            "tomorrow": tokyo_solar.get("tomorrow"),
            "dayAfterTomorrow": tokyo_solar.get("dayAfterTomorrow"),
        }

    stamp_source = {
        "power": {"latestTokyo": latest_tokyo_power, "areaStatus": power_status},
        "occto": {
            "sourceDataUpdated": occto.get("sourceDataUpdated"),
            "defaultTargetDate": occto.get("defaultTargetDate"),
            "selectedAt": occto.get("selectedAt"),
            "areas": occto_areas,
            "blocks": occto_blocks,
        },
        "imbalance": {"indexUpdated": imbalance_index.get("updated"), "todayTokyo": tokyo_today_prices},
        "solarTokyo": solar_stamp,
    }
    source_stamp = hashlib.sha256(
        json.dumps(stamp_source, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()[:20]

    return {
        "schemaVersion": 1,
        "sourceStamp": source_stamp,
        "power": {
            "updated": power.get("updated"),
            "records": [latest_tokyo_power] if latest_tokyo_power else [],
            "areaStatus": area_status,
        },
        "occto": {
            "updated": occto.get("updated"),
            "sourceDataUpdated": occto.get("sourceDataUpdated"),
            "selectedAt": occto.get("selectedAt"),
            "defaultTargetDate": occto.get("defaultTargetDate"),
            "areas": occto_areas,
            "blocks": occto_blocks,
        },
        "imbalanceIndex": {"updated": imbalance_index.get("updated")},
        "solar": {
            "updated": solar.get("updated"),
            "areas": [tokyo_solar] if tokyo_solar else [],
        },
        "month": {
            "month": month_key,
            "updated": month.get("updated"),
            "records": tokyo_today_prices,
        },
    }


def self_test() -> None:
    records = [
        {"date": "2026-12-22", "area": "東京", "period": 1},
        {"date": "2026-12-22", "area": "北海道", "period": 1},
        {"date": "2026-12-21", "area": "東京", "period": 48},
    ]
    assert len(today_rows(records, "2026-12-22", "東京")) == 1
    print("[OK] 軽量ランタイムデータの自己テスト成功")


def main() -> int:
    if "--self-test" in sys.argv:
        self_test()
        return 0

    today = datetime.now(JST).date().isoformat()
    snapshot = build_snapshot(today)
    snapshot_bytes = write_compact(ROOT / "tepcon_snapshot.json", snapshot)
    print(f"[OK] テプコン用軽量データ生成: {snapshot_bytes:,} bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
