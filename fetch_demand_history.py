#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Maintain compact monthly hourly demand archives for the forecast model.

The upstream power_history archive keeps its existing retention and detail.
This companion compacts observed demand to one hourly median per area and keeps
up to three years, so the model can learn across seasons without repeatedly
parsing or publishing the full-size source records.
"""
from __future__ import annotations

import argparse
import gzip
import json
import math
import statistics
import tempfile
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

JST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parent
AREAS = ("北海道", "東北", "東京", "中部", "北陸", "関西", "中国", "四国", "九州")
RETENTION_DAYS = 1095
LOOKBACK_DAYS = 10
OUT_DIR = ROOT / "demand_history"


def finite(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def parse_ts(value: Any) -> datetime | None:
    if not isinstance(value, str):
        return None
    raw = value.strip().replace("Z", "+00:00")
    try:
        parsed = datetime.fromisoformat(raw)
    except ValueError:
        try:
            parsed = datetime.strptime(raw, "%Y-%m-%d %H:%M").replace(tzinfo=JST)
        except ValueError:
            return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=JST)
    return parsed.astimezone(JST).replace(tzinfo=None, second=0, microsecond=0)


def load_json(path: Path, default: Any = None) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def load_gzip_json(path: Path, default: Any = None) -> Any:
    try:
        with gzip.open(path, "rt", encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, EOFError, ValueError):
        return default


def write_gzip_json_atomic(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = (json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n").encode("utf-8")
    with tempfile.NamedTemporaryFile("wb", dir=path.parent, delete=False) as handle:
        temp_name = handle.name
        with gzip.GzipFile(filename="", mode="wb", fileobj=handle, mtime=0, compresslevel=9) as zipped:
            zipped.write(raw)
    Path(temp_name).replace(path)


def source_paths(now: datetime, cold_start: bool) -> list[Path]:
    paths = [ROOT / "data.json"]
    archives = sorted((ROOT / "power_history").glob("*.json"))
    if cold_start:
        paths.extend(archives)
    else:
        first = (now.date() - timedelta(days=LOOKBACK_DAYS)).strftime("%Y%m")
        current = now.strftime("%Y%m")
        months = {first, current, (now.replace(day=1) - timedelta(days=1)).strftime("%Y%m")}
        paths.extend(path for path in archives if path.stem in months)
    return paths


def archive_payload(now: datetime | None = None) -> dict[str, int]:
    now = (now or datetime.now(JST)).astimezone(JST).replace(tzinfo=None)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    existing = list(OUT_DIR.glob("*.json.gz"))
    cold_start = not existing
    cutoff = now - timedelta(days=RETENTION_DAYS)
    latest_allowed = now + timedelta(hours=2)

    by_key: dict[tuple[str, str], dict[str, Any]] = {}
    input_files = source_paths(now, cold_start)
    for path in input_files:
        payload = load_json(path, {})
        records = payload.get("records", []) if isinstance(payload, dict) else []
        for row in records if isinstance(records, list) else []:
            if not isinstance(row, dict) or row.get("area") not in AREAS:
                continue
            demand = finite(row.get("demand"))
            stamp = parse_ts(row.get("ts"))
            if demand is None or demand <= 0 or stamp is None or stamp < cutoff or stamp > latest_allowed:
                continue
            key = (row["area"], stamp.strftime("%Y-%m-%dT%H:%M"))
            previous = by_key.get(key)
            if previous is None or str(row.get("fetchedAt") or "") >= str(previous.get("fetchedAt") or ""):
                by_key[key] = {"area": row["area"], "time": key[1], "demand": demand,
                               "fetchedAt": str(row.get("fetchedAt") or "")}

    buckets: dict[tuple[str, str], list[float]] = defaultdict(list)
    for row in by_key.values():
        stamp = datetime.strptime(row["time"], "%Y-%m-%dT%H:%M").replace(minute=0)
        buckets[(row["area"], stamp.strftime("%Y-%m-%dT%H:%M"))].append(row["demand"])

    compact_by_month: dict[str, dict[tuple[str, str], dict[str, Any]]] = defaultdict(dict)
    for (area, stamp), values in buckets.items():
        month = stamp[:7].replace("-", "")
        compact_by_month[month][(area, stamp)] = {
            "area": area, "time": stamp, "demand": round(float(statistics.median(values)), 3),
            "sourceSamples": len(values),
        }

    changed_months = 0
    total_points = 0
    for month, incoming in compact_by_month.items():
        path = OUT_DIR / f"{month}.json.gz"
        old_payload = load_gzip_json(path, {}) if path.exists() else {}
        old_rows = old_payload.get("records", []) if isinstance(old_payload, dict) else []
        merged: dict[tuple[str, str], dict[str, Any]] = {}
        for row in old_rows if isinstance(old_rows, list) else []:
            if not isinstance(row, dict):
                continue
            stamp = str(row.get("time") or "")
            if len(stamp) < 10 or stamp[:10] < cutoff.date().isoformat():
                continue
            area, demand = row.get("area"), finite(row.get("demand"))
            if area in AREAS and demand is not None:
                merged[(area, stamp)] = {"area": area, "time": stamp, "demand": round(demand, 3),
                                         "sourceSamples": int(row.get("sourceSamples") or 1)}
        merged.update(incoming)
        ordered = sorted(merged.values(), key=lambda row: (row["time"], row["area"]))
        output = {"schemaVersion": 1, "month": month, "updatedAt": now.isoformat(timespec="seconds"),
                  "unit": "万kW", "records": ordered}
        if old_rows != ordered or old_payload.get("month") != month:
            write_gzip_json_atomic(path, output)
            changed_months += 1
        total_points += len(ordered)

    removed_months = 0
    cutoff_month = cutoff.strftime("%Y%m")
    for path in OUT_DIR.glob("*.json.gz"):
        if path.stem < cutoff_month:
            path.unlink()
            removed_months += 1
    return {"changedMonths": changed_months, "sourceFiles": len(input_files),
            "sourceRows": len(by_key), "hourlyPoints": total_points,
            "removedMonths": removed_months, "coldStart": int(cold_start)}


def run_self_test() -> None:
    import tempfile
    global ROOT, OUT_DIR
    original_root, original_out = ROOT, OUT_DIR
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        ROOT = root
        OUT_DIR = root / "demand_history"
        (root / "power_history").mkdir()
        source = {"records": [
            {"ts": "2026-12-20 10:00", "area": "東京", "demand": 100.0, "fetchedAt": "2026-12-20T10:01"},
            {"ts": "2026-12-20 10:30", "area": "東京", "demand": 110.0, "fetchedAt": "2026-12-20T10:31"},
            {"ts": "2026-12-20 10:00", "area": "北海道", "demand": 50.0},
        ]}
        (root / "data.json").write_text(json.dumps(source), encoding="utf-8")
        result = archive_payload(datetime(2026, 12, 20, 11, 0, tzinfo=JST))
        assert result["coldStart"] == 1 and result["hourlyPoints"] == 2
        payload = load_gzip_json(OUT_DIR / "202612.json.gz", {})
        rows = payload["records"]
        tokyo = next(row for row in rows if row["area"] == "東京")
        assert tokyo["demand"] == 105.0 and tokyo["sourceSamples"] == 2
        result2 = archive_payload(datetime(2026, 12, 20, 11, 5, tzinfo=JST))
        assert result2["changedMonths"] == 0
    ROOT, OUT_DIR = original_root, original_out
    print("[OK] compact demand-history archive self-test")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        run_self_test()
        return
    result = archive_payload()
    print("[OK] demand history: {hourlyPoints} hourly points / {changedMonths} monthly archives changed / "
          "cold-start={coldStart} / removed={removedMonths}".format(**result))


if __name__ == "__main__":
    main()
