#!/usr/bin/env python3
"""Fetch the latest half-hourly generation mix for all nine Japanese areas.

The consolidated source is Japanese Electricity Market Data Hub. Its inventory
identifies the nine regional half-hourly CSVs and their source-area data.
All values are normalized to 万kW by fetch_power.parse_feed; missing fields
remain null and are never converted to zero.
"""
from __future__ import annotations
import concurrent.futures
import json
import re
from datetime import datetime, timedelta
from pathlib import Path
from fetch_power import AREAS, JST, BASE_URL, download, parse_feed

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "generation_mix.json"
HISTORY = ROOT / "generation_history"
MAX_HISTORY_DAYS = 30
MAX_AGE_HOURS = 72


def load_json(path: Path, fallback):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return fallback


def fetch_area(item):
    area, _english, filename = item
    url = BASE_URL + filename
    raw = download(url)
    parsed = parse_feed(raw, area)
    rows = [record for _stamp, record in parsed]
    if not rows:
        raise RuntimeError(f"{area}: generation CSV has no parseable records")
    return area, url, rows


def self_test():
    from fetch_power import parse_feed
    sample = """Date and Time,Area Demand (MW),Nuclear,Thermal (LNG),Thermal (Coal),Thermal (Oil),Thermal (Other),Hydroelectric,Geothermal,Biomass,Solar PV Output,Solar PV Curtailment,Wind Power Output,Wind Power Curtailment,Pumped Storage,Battery Storage,Interconnected Lines,Others,Total
2026-12-24 00:00,1000,100,200,100,10,0,50,0,10,20,0,5,0,0,0,30,0,525
"""
    rows = parse_feed(sample, "北海道")
    assert len(rows) == 1
    row = rows[0][1]
    assert row["generation"] == 52.5
    assert row["solar"] == 2.0 and row["demand"] == 100.0
    assert row["supply"] is None
    print("[OK] generation mix parser self-test")


def main():
    now = datetime.now(JST).replace(tzinfo=None)
    today = now.strftime("%Y-%m-%d")
    previous = load_json(OUT, {})
    old_latest = {x.get("area"): x for x in previous.get("latestByArea", []) if isinstance(x, dict)}
    old_status = {x.get("area"): x for x in previous.get("areaStatus", []) if isinstance(x, dict)}
    fetched = {}
    errors = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=9) as pool:
        futures = {pool.submit(fetch_area, item): item[0] for item in AREAS}
        for future in concurrent.futures.as_completed(futures):
            area = futures[future]
            try:
                fetched[area] = future.result()
            except Exception as exc:
                errors[area] = f"{type(exc).__name__}: {exc}"

    latest = []
    statuses = []
    today_records = []
    window_records = []
    cutoff = now - timedelta(hours=48)
    for area, _english, _filename in AREAS:
        if area in fetched:
            _area, url, rows = fetched[area]
            rows = sorted(rows, key=lambda x: x["ts"])
            usable = []
            for row in rows:
                try:
                    stamp = datetime.strptime(row["ts"], "%Y-%m-%d %H:%M")
                except (TypeError, ValueError):
                    continue
                if stamp > now + timedelta(minutes=10):
                    continue
                if stamp >= cutoff:
                    usable.append(row)
                if stamp.strftime("%Y-%m-%d") == today:
                    today_records.append(row)
            if usable:
                newest = usable[-1]
                latest.append({**newest, "sourceUrl": url, "sourceName": "Japanese Electricity Market Data Hub（各エリア需給・電源別実績CSV）", "sourceUpdated": None, "fetchedAt": now.strftime("%Y-%m-%dT%H:%M:%S+09:00"), "recordKind": "generation-mix"})
                window_records.extend({**row, "sourceUrl": url, "recordKind": "generation-mix"} for row in usable)
                statuses.append({"area": area, "status": "ok" if newest["ts"][:10] == today else "stale", "latest": newest["ts"], "fetchedAt": now.strftime("%Y-%m-%dT%H:%M:%S+09:00"), "sourceUrl": url, "records48h": len(usable), "fetchError": None})
            else:
                errors[area] = "No recent records within 48 hours"
        if area in errors:
            old = old_latest.get(area)
            old_st = old_status.get(area, {})
            if old:
                latest.append({**old, "retainedAfterFetchError": True})
            statuses.append({"area": area, "status": "error", "latest": old.get("ts") if old else None, "fetchedAt": now.strftime("%Y-%m-%dT%H:%M:%S+09:00"), "sourceUrl": old_st.get("sourceUrl"), "records48h": 0, "fetchError": errors[area]})

    latest.sort(key=lambda x: next((i for i, item in enumerate(AREAS) if item[0] == x.get("area")), 99))
    statuses.sort(key=lambda x: next((i for i, item in enumerate(AREAS) if item[0] == x.get("area")), 99))
    window_records.sort(key=lambda x: (x["ts"], x["area"]))
    payload = {
        "schemaVersion": 1,
        "updated": now.strftime("%Y-%m-%dT%H:%M:%S+09:00"),
        "source": "https://japanesepower.org/downloadJapanesePowerMarketData.html",
        "sourceDescription": "9エリアの30分需要・電源別発電実績。データ元一覧に掲載された地域別CSV。元データの観測時刻を維持し、エリアごとに最新コマを選択。",
        "unit": "万kW",
        "interval": "30分値",
        "areas": [x[0] for x in AREAS],
        "latestByArea": latest,
        "areaStatus": statuses,
        "records48h": window_records,
        "errors": errors,
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")

    # Immutable-by-date archive: one daily JSON file, updated as the source
    # publishes additional periods during that day. Keep the latest 30 days.
    HISTORY.mkdir(exist_ok=True)
    archive_path = HISTORY / f"{today}.json"
    old_archive = load_json(archive_path, {"schemaVersion": 1, "date": today, "records": []})
    by_key = {(r.get("area"), r.get("ts")): r for r in old_archive.get("records", []) if isinstance(r, dict)}
    for row in today_records:
        by_key[(row.get("area"), row.get("ts"))] = row
    archive = {
        "schemaVersion": 1,
        "date": today,
        "updated": payload["updated"],
        "source": payload["source"],
        "unit": "万kW",
        "records": sorted(by_key.values(), key=lambda x: (x.get("ts", ""), x.get("area", ""))),
    }
    archive_path.write_text(json.dumps(archive, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    keep_after = now.date() - timedelta(days=MAX_HISTORY_DAYS - 1)
    for path in HISTORY.glob("????-??-??.json"):
        match = re.fullmatch(r"(\d{4}-\d{2}-\d{2})\.json", path.name)
        if match and datetime.strptime(match.group(1), "%Y-%m-%d").date() < keep_after:
            path.unlink()
    print(f"[OK] generation mix: {len(latest)}/9 areas / {len(window_records)} records / archive {archive_path} ({len(archive['records'])} rows)")
    if errors:
        print("[WARN] " + json.dumps(errors, ensure_ascii=False))
    if len(latest) != 9:
        raise SystemExit("generation mix latest data missing for one or more areas; last-known values retained but feed status is error")


if __name__ == "__main__":
    import sys
    if "--self-test" in sys.argv:
        self_test()
    else:
        main()
