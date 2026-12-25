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


FUEL_MIX_FIELDS = (
    "nuclear", "thermalLNG", "thermalCoal", "thermalOil", "thermalOther",
    "hydro", "geothermal", "biomass", "solar", "wind", "pumped", "battery", "other",
)


def has_fuel_mix_data(rows):
    """Accept real fuel-category feeds even when an unpublished fuel prevents a complete total."""
    for row in rows:
        populated = sum(row.get(key) is not None for key in FUEL_MIX_FIELDS)
        thermal_populated = sum(
            row.get(key) is not None
            for key in ("thermalLNG", "thermalCoal", "thermalOil", "thermalOther")
        )
        nonthermal_populated = sum(
            row.get(key) is not None
            for key in ("nuclear", "hydro", "geothermal", "biomass", "solar", "wind", "pumped", "battery", "other")
        )
        if populated >= 6 and thermal_populated >= 2 and nonthermal_populated >= 3:
            return True
    return False


def fetch_area(item):
    area, _english, filename = item
    hub_url = BASE_URL + filename
    hub_error = None
    hub_rows = None
    official_error = None
    official_rows = None
    official_url = None

    # Candidate official fuel-mix feeds. Accept only rows where the parser
    # identified the full fuel-specific generation total; demand-only exports
    # must never be mistaken for a generation-mix data source.
    now = datetime.now(JST)
    official_candidates = []
    if area == "東京":
        official_candidates.append((
            "https://www.tepco.co.jp/forecast/html/images/"
            f"eria_jukyu_{now:%Y%m}_03.csv",
            "https://www.tepco.co.jp/forecast/html/area_jukyu-j.html",
        ))
    elif area == "北海道":
        official_candidates.append((
            "https://denkiyoho.hepco.co.jp/area/data/"
            f"{now:%Y%m%d}_hokkaido_jukyu.csv",
            "https://denkiyoho.hepco.co.jp/supply_demand_results.html",
        ))
    elif area == "四国":
        official_candidates.append((
            "https://www.yonden.co.jp/nw/supply_demand/csv/"
            f"eria_jukyu_{now:%Y%m}_08.csv",
            "https://www.yonden.co.jp/nw/supply_demand/",
        ))
    elif area == "東北":
        # Current official area-performance CSV (the former area_jisseki_*.csv
        # route was obsolete and did not contain the realtime_jukyu headers).
        for day in (now, now - timedelta(days=1)):
            official_candidates.append((
                "https://setsuden.nw.tohoku-epco.co.jp/common/demand/"
                "realtime_jukyu/"
                f"realtime_jukyu_{day:%Y%m%d}_02.csv",
                "https://setsuden.nw.tohoku-epco.co.jp/realtime_jukyu.html",
            ))
    elif area == "関西":
        official_candidates.append((
            "https://www.kansai-td.co.jp/interchange/denkiyoho/"
            "area-performance/"
            f"eria_jukyu_{now:%Y%m}_06.csv",
            "https://www.kansai-td.co.jp/denkiyoho/area-performance/index.html",
        ))
    elif area == "中国":
        official_candidates.append((
            "https://www.energia.co.jp/nw/jukyuu/sys/"
            f"eria_jukyu_{now:%Y%m}_07.csv",
            "https://www.energia.co.jp/nw/jukyuu/eria_jukyu.html",
        ))

    official_errors = []
    for candidate_url, referer in official_candidates:
        try:
            raw = download(candidate_url, referer=referer)
            parsed = parse_feed(raw, area)
            candidate_rows = [record for _stamp, record in parsed]
            if not candidate_rows:
                raise RuntimeError("official CSV has no parseable records")
            if not has_fuel_mix_data(candidate_rows):
                raise RuntimeError("official CSV does not expose a sufficiently detailed fuel-specific mix")
            candidate_latest = max(row["ts"] for row in candidate_rows)
            current_latest = max((row["ts"] for row in (official_rows or [])), default="")
            if candidate_latest > current_latest:
                official_url = candidate_url
                official_rows = candidate_rows
        except Exception as exc:
            official_errors.append(f"{candidate_url}: {type(exc).__name__}: {exc}")
    official_error = " / ".join(official_errors) if official_errors else None

    try:
        raw = download(hub_url)
        parsed = parse_feed(raw, area)
        hub_rows = [record for _stamp, record in parsed]
        if not hub_rows:
            raise RuntimeError("consolidated CSV has no parseable records")
    except Exception as exc:
        hub_error = f"{type(exc).__name__}: {exc}"

    if official_rows and hub_rows:
        official_latest = max(row["ts"] for row in official_rows)
        hub_latest = max(row["ts"] for row in hub_rows)
        if official_latest >= hub_latest:
            partial_total = not any(row.get("generation") is not None for row in official_rows)
            official_note = f"{area}公式CSVを使用"
            if partial_total:
                official_note += "（燃料別内訳は取得済み。未公表項目があるため発電合計は未算出）"
            return area, official_url, official_rows, "official", official_note, official_error
        return area, hub_url, hub_rows, "hub-fallback", (
            f"公式CSVの最新時刻 {official_latest} が集約CSV {hub_latest} より古いため、"
            "観測時刻が新しい集約CSVを採用"
        ), official_error

    if official_rows:
        return area, official_url, official_rows, "official", (
            f"{area}公式CSVを使用（比較用集約CSVを取得できず）"
        ), None

    if hub_rows:
        note = (
            "公式燃料種別CSVの自動取得ルート未検証のため、集約CSVを使用"
            if area not in {"東京", "北海道", "四国", "東北", "関西", "中国"}
            else f"{area}公式CSVを取得・解析できず、集約CSVへフォールバック"
        )
        if official_error:
            note += f"（公式取得エラー: {official_error}）"
        return area, hub_url, hub_rows, "hub-fallback", note, official_error

    raise RuntimeError(
        f"{area}: official={official_error or 'not configured'}; "
        f"hub={hub_error or 'not configured'}"
    )


def self_test():
    from fetch_power import parse_feed

    sample = """Date and Time,Area Demand (MW),Nuclear,Thermal (LNG),Thermal (Coal),Thermal (Oil),Thermal (Other),Hydroelectric,Geothermal,Biomass,Solar PV Output,Solar PV Curtailment,Wind Power Output,Wind Power Curtailment,Pumped Storage,Battery Storage,Interconnected Lines,Others,Total
2026-12-24 00:00,1000,100,200,100,10,0,50,0,10,20,0,5,0,0,0,30,0,525
"""
    rows = parse_feed(sample, "北海道")
    assert len(rows) == 1
    row = rows[0][1]
    assert row["generation"] == 49.5
    assert row["areaSupply"] == 52.5
    assert row["solar"] == 2.0 and row["demand"] == 100.0
    assert row["supply"] is None

    # A blank fuel cell must not be silently treated as zero in a generation total.
    incomplete_sample = sample.replace("1000,100,200", "1000,,200")
    incomplete_rows = parse_feed(incomplete_sample, "北海道")
    assert len(incomplete_rows) == 1
    assert incomplete_rows[0][1]["generation"] is None
    assert has_fuel_mix_data([incomplete_rows[0][1]]) is True
    assert has_fuel_mix_data([{"solar": 20.0, "wind": 2.0}]) is False

    # Shikoku official rows may omit unreported categories (for example geothermal/other).
    # Keep their published fuel detail, but do not invent a complete generation total.
    shikoku_like = dict(row)
    shikoku_like.update({"geothermal": None, "other": None, "generation": None})
    assert has_fuel_mix_data([shikoku_like]) is True

    tepco_sample = """エリア需給実績（万kW）
日付,時刻,エリア需要（万kW）,原子力,火力LNG,火力石炭,火力石油,火力その他,水力,地熱,バイオマス,太陽光発電,風力発電,揚水発電,蓄電池,連系線受電,その他,合計（万kW）
2026/12/24,00:00,100,10,20,15,2,1,5,0,1,3,4,0,0,0,1,62
"""
    rows = parse_feed(tepco_sample, "東京")
    assert len(rows) == 1
    official = rows[0][1]
    assert official["demand"] == 100.0
    assert official["generation"] == 62.0
    assert official["thermal"] == 38.0
    assert official["solar"] == 3.0 and official["wind"] == 4.0
    print("[OK] generation mix parser self-test (hub + TEPCO official)")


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
    window_records = []
    cutoff = now - timedelta(hours=48)
    for area, _english, _filename in AREAS:
        if area in fetched:
            _area, url, rows, source_type, source_warning, official_error = fetched[area]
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
            if usable:
                newest = usable[-1]
                age_hours = max(0.0, (now - datetime.strptime(newest["ts"], "%Y-%m-%d %H:%M")).total_seconds() / 3600)
                fresh = newest["ts"][:10] == today and age_hours <= 3
                status = "ok" if fresh and source_type == "official" else ("fallback" if fresh else "stale")
                official_names = {
                    "東京": "東京電力公式",
                    "北海道": "北海道電力ネットワーク公式",
                    "四国": "四国電力送配電公式",
                    "東北": "東北電力ネットワーク公式",
                    "関西": "関西電力送配電公式",
                    "中国": "中国電力ネットワーク公式",
                }
                source_name = (
                    official_names.get(area, "一般送配電事業者公式")
                    + "・燃料種別需給実績CSV"
                    if source_type == "official"
                    else "Japanese Electricity Market Data Hub（公式未対応エリアの代替CSV）"
                )
                warning = source_warning if source_type != "official" else (
                    "公式燃料別実績に未公表・欠測項目があるため、発電合計は未算出"
                    if newest.get("generation") is None else None
                )
                latest.append({
                    **newest, "sourceUrl": url, "sourceName": source_name,
                    "sourceType": source_type, "sourceUpdated": None,
                    "dataTimestamp": newest["ts"],
                    "fetchedAt": now.strftime("%Y-%m-%dT%H:%M:%S+09:00"),
                    "recordKind": "generation-mix", "warning": warning,
                })
                window_records.extend({
                    **row, "sourceUrl": url, "sourceName": source_name,
                    "sourceType": source_type, "recordKind": "generation-mix",
                } for row in usable)
                statuses.append({
                    "area": area, "status": status, "fetchState": "success",
                    "sourceType": source_type, "latest": newest["ts"],
                    "dataTimestamp": newest["ts"],
                    "fetchedAt": now.strftime("%Y-%m-%dT%H:%M:%S+09:00"),
                    "sourceUrl": url, "sourceName": source_name,
                    "records48h": len(usable), "warning": warning,
                    "officialFetchError": official_error, "fetchError": None,
                })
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
        "source": "hybrid: official TSO CSV + Japanese Electricity Market Data Hub fallback",
        "sourceDescription": "北海道・東北・東京・関西・中国・四国の公式CSVを照会し、燃料別の複数項目を解析できる場合に採用。未公表の燃料項目がある場合は内訳を表示しつつ発電合計を未算出とする。公式CSVの観測時刻が集約CSVより古い場合や取得に失敗した場合は、観測時刻と代替ソースを明示して集約CSVを使用。",
        "unit": "万kW",
        "interval": "30分値",
        "areas": [x[0] for x in AREAS],
        "latestByArea": latest,
        "areaStatus": statuses,
        "fallbackAreas": [row["area"] for row in statuses if row.get("sourceType") != "official"],
        "records48h": window_records,
        "errors": errors,
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")

    # Archive every observed date in the rolling 48-hour window. At midnight
    # the newest published half-hourly row is commonly still yesterday's 23:30;
    # never create an empty "today" archive or relabel yesterday's record.
    HISTORY.mkdir(exist_ok=True)
    records_by_date = {}
    for row in window_records:
        day = str(row.get("ts", ""))[:10]
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", day):
            records_by_date.setdefault(day, []).append(row)
    for day, day_rows in records_by_date.items():
        archive_path = HISTORY / f"{day}.json"
        old_archive = load_json(archive_path, {"schemaVersion": 1, "date": day, "records": []})
        by_key = {(r.get("area"), r.get("ts")): r for r in old_archive.get("records", []) if isinstance(r, dict)}
        for row in day_rows:
            by_key[(row.get("area"), row.get("ts"))] = row
        archive = {
            "schemaVersion": 1,
            "date": day,
            "updated": payload["updated"],
            "source": payload["source"],
            "unit": "万kW",
            "records": sorted(by_key.values(), key=lambda x: (x.get("ts", ""), x.get("area", ""))),
        }
        archive_path.write_text(json.dumps(archive, ensure_ascii=False, separators=(",", ":")) + chr(10), encoding="utf-8")
    keep_after = now.date() - timedelta(days=MAX_HISTORY_DAYS - 1)
    for path in HISTORY.glob("????-??-??.json"):
        match = re.fullmatch(r"(\d{4}-\d{2}-\d{2})\.json", path.name)
        if match and datetime.strptime(match.group(1), "%Y-%m-%d").date() < keep_after:
            path.unlink()
    print(f"[OK] generation mix: {len(latest)}/9 areas / {len(window_records)} records / daily archives {len(records_by_date)} dates")
    for row in latest:
        print(f"[LATEST] {row['area']} {row['ts']} generation={row['generation']} 万kW source={row['sourceUrl']}")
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
