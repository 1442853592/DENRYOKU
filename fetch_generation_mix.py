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
FRESH_MAX_AGE_MINUTES = 90
REVISION_HISTORY_LIMIT = 500
REVISION_FIELDS = (
    "demand", "generation", "areaSupply", "solar", "wind", "hydro",
    "thermal", "thermalLNG", "thermalCoal", "thermalOil", "thermalOther",
    "nuclear", "geothermal", "biomass", "pumped", "battery", "tie", "other",
)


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


def official_candidate_urls(area: str, now: datetime) -> list[tuple[str, str]]:
    """Official monthly fuel-mix CSV endpoints published by each TSO."""
    month = now.strftime("%Y%m")
    candidates: dict[str, list[tuple[str, str]]] = {
        "東京": [(
            f"https://www.tepco.co.jp/forecast/html/images/eria_jukyu_{month}_03.csv",
            "https://www.tepco.co.jp/forecast/html/area_jukyu-j.html",
        )],
        "北海道": [(
            f"https://denkiyoho.hepco.co.jp/area/data/{now:%Y%m%d}_hokkaido_jukyu.csv",
            "https://denkiyoho.hepco.co.jp/supply_demand_results.html",
        )],
        "四国": [(
            f"https://www.yonden.co.jp/nw/supply_demand/csv/eria_jukyu_{month}_08.csv",
            "https://www.yonden.co.jp/nw/supply_demand/",
        )],
        "東北": [
            (
                "https://setsuden.nw.tohoku-epco.co.jp/common/demand/"
                f"realtime_jukyu/realtime_jukyu_{day:%Y%m%d}_02.csv",
                "https://setsuden.nw.tohoku-epco.co.jp/realtime_jukyu.html",
            )
            for day in (now, now - timedelta(days=1))
        ],
        "中部": [(
            f"https://powergrid.chuden.co.jp/denki_yoho_content_data/eria_jukyu_{month}_04.csv",
            "https://powergrid.chuden.co.jp/denkiyoho/eriajukyu_data/",
        )],
        "北陸": [(
            f"https://www.rikuden.co.jp/nw/denki-yoho/csv/eria_jukyu_{month}_05.csv",
            "https://www.rikuden.co.jp/nw/denki-yoho/results_jyukyu.html",
        )],
        "関西": [(
            f"https://www.kansai-td.co.jp/interchange/denkiyoho/area-performance/eria_jukyu_{month}_06.csv",
            "https://www.kansai-td.co.jp/denkiyoho/area-performance/index.html",
        )],
        "中国": [(
            f"https://www.energia.co.jp/nw/jukyuu/sys/eria_jukyu_{month}_07.csv",
            "https://www.energia.co.jp/nw/jukyuu/eria_jukyu.html",
        )],
        "九州": [(
            f"https://www.kyuden.co.jp/td_area_jukyu/csv/eria_jukyu_{month}_09.csv",
            "https://www.kyuden.co.jp/td_area_jukyu/jukyu.html",
        )],
    }
    return candidates.get(area, [])


def extract_source_updated(text: str) -> str | None:
    """Read a publisher update stamp from CSV preamble without guessing from record rows."""
    for line in (text or "").splitlines()[:20]:
        if not re.search(r"UPDATE|更新|公表", line, re.I):
            continue
        patterns = (
            r"(20\d{2})[/-](\d{1,2})[/-](\d{1,2})[^0-9]+(\d{1,2}):(\d{2})",
            r"(20\d{2})年\s*(\d{1,2})月\s*(\d{1,2})日\s*(\d{1,2})時\s*(\d{2})分?",
        )
        for pattern in patterns:
            match = re.search(pattern, line)
            if not match:
                continue
            try:
                year, month, day, hour, minute = map(int, match.groups())
                stamp = datetime(year, month, day, hour, minute)
                return stamp.strftime("%Y-%m-%dT%H:%M:00+09:00")
            except (TypeError, ValueError):
                continue
    return None


def normalize_official_rows(area: str, rows: list[dict]) -> list[dict]:
    """Normalize TSO-specific interval labels/signs to the dashboard convention."""
    if area != "九州":
        return rows
    normalized = []
    for source_row in rows:
        row = dict(source_row)
        # Kyuden's monthly CSV labels each 30-minute interval by its END time.
        # The dashboard stores the interval start (00:30 -> 00:00, 24:00 -> 23:30).
        try:
            stamp = datetime.strptime(str(row.get("ts", "")), "%Y-%m-%d %H:%M")
        except ValueError:
            normalized.append(row)
            continue
        row["ts"] = (stamp - timedelta(minutes=30)).strftime("%Y-%m-%d %H:%M")
        # Kyuden publishes the tie-line flow positive in the send-out direction;
        # other area feeds in this dashboard use positive for imports/receipts.
        if row.get("tie") is not None:
            row["tie"] = round(-float(row["tie"]), 3)
        row["sourceNormalization"] = "九州:30分終了時刻を開始時刻へ変換・連系線符号反転"
        normalized.append(row)
    return normalized


def audit_generation_record(row: dict) -> dict:
    """Check fuel subtotal consistency without filling or correcting publisher values."""
    fuel_fields = (
        "nuclear", "thermalLNG", "thermalCoal", "thermalOil", "thermalOther",
        "hydro", "geothermal", "biomass", "solar", "wind", "other",
    )
    fuel_values = [row.get(key) for key in fuel_fields]
    generation = row.get("generation")
    quality = {
        "fuelBreakdownStatus": "not-comparable",
        "fuelSubtotal": None,
        "generationDelta": None,
        "thermalBreakdownStatus": "not-comparable",
        "warnings": [],
    }
    if generation is not None and all(value is not None for value in fuel_values):
        subtotal = sum(float(value) for value in fuel_values)
        for key in ("pumped", "battery"):
            value = row.get(key)
            if value is not None:
                subtotal += max(0.0, float(value))
        delta = round(float(generation) - subtotal, 3)
        tolerance = max(0.2, abs(float(generation)) * 0.005)
        quality.update({
            "fuelBreakdownStatus": "matched" if abs(delta) <= tolerance else "mismatch",
            "fuelSubtotal": round(subtotal, 3),
            "generationDelta": delta,
        })
        if abs(delta) > tolerance:
            quality["warnings"].append(
                f"燃料別内訳合計と発電合計が{delta:+.3f}万kW乖離"
            )
    thermal_fields = ("thermalLNG", "thermalCoal", "thermalOil", "thermalOther")
    thermal_values = [row.get(key) for key in thermal_fields]
    if row.get("thermal") is not None and all(value is not None for value in thermal_values):
        thermal_sum = sum(float(value) for value in thermal_values)
        thermal_delta = abs(float(row["thermal"]) - thermal_sum)
        tolerance = max(0.2, abs(float(row["thermal"])) * 0.005)
        quality["thermalBreakdownStatus"] = (
            "matched" if thermal_delta <= tolerance else "mismatch"
        )
        if thermal_delta > tolerance:
            quality["warnings"].append("火力合計と燃料別火力内訳が一致しません")
    return quality


def apply_demand_cross_checks(latest_rows: list[dict], window_rows: list[dict]) -> dict:
    """Compare only identical area/interval demand values from the official TSO feed."""
    power_payload = load_json(ROOT / "data.json", {})
    power_records = power_payload.get("records", []) if isinstance(power_payload, dict) else []
    references = {}
    for row in power_records:
        if not isinstance(row, dict) or row.get("recordKind") != "actual":
            continue
        if row.get("demand") is None or not row.get("area") or not row.get("ts"):
            continue
        references[(row["area"], row["ts"])] = row

    counts = {"consistent": 0, "review": 0, "notComparable": 0}

    def attach(row: dict, count: bool = True) -> None:
        reference = references.get((row.get("area"), row.get("ts")))
        if reference is None:
            row["demandCrossCheck"] = {"status": "not-comparable"}
            if count:
                counts["notComparable"] += 1
            return
        left = row.get("demand")
        right = reference.get("demand")
        mix_interval = row.get("measurementInterval") or "30分値"
        reference_interval = reference.get("measurementInterval")
        if (
            left is None or right is None
            or not reference_interval
            or reference_interval != mix_interval
        ):
            row["demandCrossCheck"] = {
                "status": "not-comparable",
                "reason": "measurement-interval-mismatch" if reference_interval != mix_interval else "missing-demand",
                "mixInterval": mix_interval,
                "referenceInterval": reference_interval,
            }
            if count:
                counts["notComparable"] += 1
            return
        delta = round(float(left) - float(right), 3)
        percent = abs(delta) / max(abs(float(right)), 1.0) * 100
        status = "consistent" if percent <= 2.5 else "review"
        row["demandCrossCheck"] = {
            "status": status,
            "referenceDemand": right,
            "referenceTimestamp": reference.get("ts"),
            "referenceSourceName": reference.get("sourceName"),
            "difference": delta,
            "differencePercent": round(percent, 2),
        }
        if count:
            counts[status] += 1
        if status == "review":
            note = f"同一対象時刻の公式需給CSVと需要が{percent:.1f}%乖離"
            existing = str(row.get("warning") or "")
            row["warning"] = " / ".join(part for part in (existing, note) if part)

    for item in latest_rows:
        attach(item)
    for item in window_rows:
        attach(item, count=False)
    return {
        **counts,
        "referenceSource": "data.json の各エリア公式需要実績",
        "comparisonRule": "同一エリア・同一対象時刻のみ比較。2.5%超は要確認、異なるコマは比較しない。",
    }


def build_revision_changes(
    previous_rows: list[dict], current_rows: list[dict], detected_at: str
) -> list[dict]:
    """Record changed values for an identical area/interval key (publisher revisions)."""
    previous_by_key = {
        (row.get("area"), row.get("ts")): row
        for row in previous_rows if isinstance(row, dict)
    }
    revisions = []
    for row in current_rows:
        old = previous_by_key.get((row.get("area"), row.get("ts")))
        if old is None:
            continue
        changes = {
            key: {"previous": old.get(key), "current": row.get(key)}
            for key in REVISION_FIELDS
            if old.get(key) != row.get(key)
        }
        source_changed = (
            old.get("sourceType") != row.get("sourceType")
            or old.get("sourceUrl") != row.get("sourceUrl")
        )
        if changes or source_changed:
            revisions.append({
                "area": row.get("area"),
                "ts": row.get("ts"),
                "detectedAt": detected_at,
                "sourceChanged": source_changed,
                "previousSourceType": old.get("sourceType"),
                "currentSourceType": row.get("sourceType"),
                "previousSourceUrl": old.get("sourceUrl"),
                "currentSourceUrl": row.get("sourceUrl"),
                "changes": changes,
            })
    return revisions



def fetch_area(item):
    area, _english, filename = item
    hub_url = BASE_URL + filename
    hub_error = None
    hub_rows = None
    hub_source_updated = None
    official_error = None
    official_rows = None
    official_url = None
    official_source_updated = None

    # Try the TSO's own fuel-mix CSV first. The central data hub remains a
    # transparent fallback where a current official feed is unavailable.
    now = datetime.now(JST)
    official_candidates = official_candidate_urls(area, now)
    official_errors = []
    for candidate_url, referer in official_candidates:
        try:
            raw = download(candidate_url, referer=referer)
            parsed = parse_feed(raw, area)
            candidate_rows = [record for _stamp, record in parsed]
            candidate_rows = normalize_official_rows(area, candidate_rows)
            if not candidate_rows:
                raise RuntimeError("official CSV has no parseable records")
            if not has_fuel_mix_data(candidate_rows):
                raise RuntimeError("official CSV does not expose a sufficiently detailed fuel-specific mix")
            candidate_latest = max(row["ts"] for row in candidate_rows)
            current_latest = max((row["ts"] for row in (official_rows or [])), default="")
            if candidate_latest > current_latest:
                official_url = candidate_url
                official_rows = candidate_rows
                official_source_updated = extract_source_updated(raw)
        except Exception as exc:
            official_errors.append(f"{candidate_url}: {type(exc).__name__}: {exc}")
    official_error = " / ".join(official_errors) if official_errors else None

    try:
        raw = download(hub_url)
        parsed = parse_feed(raw, area)
        hub_rows = [record for _stamp, record in parsed]
        hub_source_updated = extract_source_updated(raw)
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
            return (
                area, official_url, official_rows, "official", official_note,
                official_error, official_source_updated,
            )
        return (
            area, hub_url, hub_rows, "hub-fallback",
            f"公式CSVの最新時刻 {official_latest} が集約CSV {hub_latest} より古いため、観測時刻が新しい集約CSVを採用",
            official_error, hub_source_updated,
        )

    if official_rows:
        return (
            area, official_url, official_rows, "official",
            f"{area}公式CSVを使用（比較用集約CSVを取得できず）",
            official_error, official_source_updated,
        )

    if hub_rows:
        note = (
            "公式燃料種別CSVの取得または解析に失敗したため、集約CSVへフォールバック"
            if official_candidates
            else "公式燃料種別CSVの自動取得ルート未設定のため、集約CSVを使用"
        )
        if official_error:
            note += f"（公式取得エラー: {official_error}）"
        if hub_error:
            note += f"（集約CSV取得エラー: {hub_error}）"
        return area, hub_url, hub_rows, "hub-fallback", note, official_error, hub_source_updated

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
    assert "eria_jukyu_202612_04.csv" in " ".join(url for url, _ in official_candidate_urls("中部", datetime(2026, 12, 26)))
    assert "eria_jukyu_202612_05.csv" in " ".join(url for url, _ in official_candidate_urls("北陸", datetime(2026, 12, 26)))
    assert "eria_jukyu_202612_09.csv" in " ".join(url for url, _ in official_candidate_urls("九州", datetime(2026, 12, 26)))

    source_stamp = extract_source_updated("2026/12/26 13:50 UPDATE\nDATE,TIME,Demand\n")
    assert source_stamp == "2026-12-26T13:50:00+09:00"

    normalized_kyushu = normalize_official_rows("九州", [
        {"ts": "2026-12-26 00:30", "tie": 12.5},
        {"ts": "2026-12-27 00:00", "tie": -3.0},
    ])
    assert normalized_kyushu[0]["ts"] == "2026-12-26 00:00"
    assert normalized_kyushu[0]["tie"] == -12.5
    assert normalized_kyushu[1]["ts"] == "2026-12-26 23:30"
    assert normalized_kyushu[1]["tie"] == 3.0

    quality_sample = {
        "generation": 5.0, "nuclear": 1.0, "thermalLNG": 2.0,
        "thermalCoal": 0.0, "thermalOil": 0.0, "thermalOther": 0.0,
        "hydro": 1.0, "geothermal": 0.0, "biomass": 0.0,
        "solar": 1.0, "wind": 0.0, "other": 0.0,
        "pumped": 0.0, "battery": 0.0, "thermal": 2.0,
    }
    assert audit_generation_record(quality_sample)["fuelBreakdownStatus"] == "matched"
    check_rows = [
        {"area": "東京", "ts": "2026-12-26 13:00", "demand": 100.0,
         "measurementInterval": "30分値", "warning": None},
    ]
    from unittest.mock import patch
    with patch(
        __name__ + ".load_json",
        return_value={"records": [{
            "area": "東京", "ts": "2026-12-26 13:00", "demand": 100.0,
            "measurementInterval": "30分値", "recordKind": "actual",
        }]},
    ):
        check = apply_demand_cross_checks(
            check_rows,
            [{"area": "東京", "ts": "2026-12-26 13:00", "demand": 100.0,
              "measurementInterval": "30分値"}],
        )
    assert check_rows[0]["demandCrossCheck"]["status"] == "consistent"
    mismatched_rows = [
        {"area": "中部", "ts": "2026-12-26 13:00", "demand": 100.0,
         "measurementInterval": "30分値", "warning": None},
    ]
    with patch(
        __name__ + ".load_json",
        return_value={"records": [{
            "area": "中部", "ts": "2026-12-26 13:00", "demand": 100.0,
            "measurementInterval": "5分値", "recordKind": "actual",
        }]},
    ):
        apply_demand_cross_checks(
            mismatched_rows,
            [{"area": "中部", "ts": "2026-12-26 13:00", "demand": 100.0,
              "measurementInterval": "30分値"}],
        )
    assert mismatched_rows[0]["demandCrossCheck"]["status"] == "not-comparable"
    assert all(value >= 0 for value in check.values() if isinstance(value, int))
    revised = dict(quality_sample, generation=5.2, solar=1.2)
    changes = build_revision_changes(
        [{"area": "東京", "ts": "2026-12-26 13:00", **quality_sample}],
        [{"area": "東京", "ts": "2026-12-26 13:00", **revised}],
        "2026-12-26T14:00:00+09:00",
    )
    assert len(changes) == 1 and "generation" in changes[0]["changes"]

    print("[OK] generation mix self-test (official TSO endpoints, Kyushu interval/sign, source stamps, fuel balance, revision log)")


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
            _area, url, rows, source_type, source_warning, official_error, source_updated = fetched[area]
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
                age_minutes = max(0.0, (now - datetime.strptime(newest["ts"], "%Y-%m-%d %H:%M")).total_seconds() / 60)
                fresh = newest["ts"][:10] == today and age_minutes <= FRESH_MAX_AGE_MINUTES
                quality = audit_generation_record(newest)
                status = "ok" if fresh and source_type == "official" else ("fallback" if fresh else "stale")
                official_names = {
                    "東京": "東京電力公式",
                    "北海道": "北海道電力ネットワーク公式",
                    "四国": "四国電力送配電公式",
                    "東北": "東北電力ネットワーク公式",
                    "中部": "中部電力パワーグリッド公式",
                    "北陸": "北陸電力送配電公式",
                    "関西": "関西電力送配電公式",
                    "中国": "中国電力ネットワーク公式",
                    "九州": "九州電力送配電公式",
                }
                source_name = (
                    official_names.get(area, "一般送配電事業者公式")
                    + "・燃料種別需給実績CSV"
                    if source_type == "official"
                    else "Japanese Electricity Market Data Hub（代替データ）"
                )
                warning_parts = []
                if source_type != "official" and source_warning:
                    warning_parts.append(source_warning)
                if source_type == "official" and newest.get("generation") is None:
                    warning_parts.append("公式燃料別実績に未公表・欠測項目があるため、発電合計は未算出")
                warning_parts.extend(quality.get("warnings", []))
                if not fresh:
                    warning_parts.append(
                        f"最新の対象時刻から{int(age_minutes)}分経過（鮮度基準{FRESH_MAX_AGE_MINUTES}分）"
                    )
                warning = " / ".join(dict.fromkeys(warning_parts)) or None
                source_meta = {
                    "sourceUrl": url, "sourceName": source_name,
                    "sourceType": source_type, "sourceUpdated": source_updated,
                    "measurementInterval": "30分値",
                    "freshnessThresholdMinutes": FRESH_MAX_AGE_MINUTES,
                    "recordKind": "generation-mix",
                }
                latest.append({
                    **newest, **source_meta,
                    "dataTimestamp": newest["ts"],
                    "ageMinutes": round(age_minutes, 1),
                    "fetchedAt": now.strftime("%Y-%m-%dT%H:%M:%S+09:00"),
                    "qualityCheck": quality, "warning": warning,
                })
                window_records.extend({
                    **row, **source_meta,
                    "dataTimestamp": row["ts"],
                    "qualityCheck": audit_generation_record(row),
                } for row in usable)
                statuses.append({
                    "area": area, "status": status, "fetchState": "success",
                    "sourceType": source_type, "latest": newest["ts"],
                    "dataTimestamp": newest["ts"], "sourceUpdated": source_updated,
                    "ageMinutes": round(age_minutes, 1),
                    "freshnessThresholdMinutes": FRESH_MAX_AGE_MINUTES,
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

    demand_cross_check = apply_demand_cross_checks(latest, window_records)
    latest_warnings = {row.get("area"): row.get("warning") for row in latest}
    for status_row in statuses:
        warning = latest_warnings.get(status_row.get("area"))
        if warning:
            status_row["warning"] = warning
    latest.sort(key=lambda x: next((i for i, item in enumerate(AREAS) if item[0] == x.get("area")), 99))
    statuses.sort(key=lambda x: next((i for i, item in enumerate(AREAS) if item[0] == x.get("area")), 99))
    window_records.sort(key=lambda x: (x["ts"], x["area"]))
    detected_at = now.strftime("%Y-%m-%dT%H:%M:%S+09:00")
    new_revision_changes = build_revision_changes(
        previous.get("records48h", []), window_records, detected_at
    )
    revision_history = (
        list(previous.get("revisionChanges", [])) + new_revision_changes
    )[-REVISION_HISTORY_LIMIT:]
    payload = {
        "schemaVersion": 1,
        "updated": now.strftime("%Y-%m-%dT%H:%M:%S+09:00"),
        "source": "hybrid: official TSO CSV + Japanese Electricity Market Data Hub fallback",
        "sourceDescription": "9エリアの一般送配電事業者が公開する燃料別CSVを優先取得。公式CSVが未公表・取得失敗・集約CSVより古い場合のみ、観測時刻と代替ソースを明示して集約CSVを使用。九州は終了時刻表記と連系線符号を補正。",
        "unit": "万kW",
        "interval": "30分値",
        "areas": [x[0] for x in AREAS],
        "latestByArea": latest,
        "areaStatus": statuses,
        "fallbackAreas": [row["area"] for row in statuses if row.get("sourceType") != "official"],
        "freshnessPolicy": {
            "maxAgeMinutes": FRESH_MAX_AGE_MINUTES,
            "description": "対象時刻から90分以内を新鮮と判定。公表時刻と取得時刻は別フィールドで保持。",
        },
        "demandCrossCheck": demand_cross_check,
        "records48h": window_records,
        "revisionChanges": revision_history,
        "newRevisionChanges": new_revision_changes,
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
        day_revisions = [
            item for item in new_revision_changes
            if str(item.get("ts", "")).startswith(day)
        ]
        archive_revisions = list(old_archive.get("revisions", [])) + day_revisions
        archive = {
            "schemaVersion": 1,
            "date": day,
            "updated": payload["updated"],
            "source": payload["source"],
            "unit": "万kW",
            "records": sorted(by_key.values(), key=lambda x: (x.get("ts", ""), x.get("area", ""))),
            "revisions": archive_revisions[-300:],
        }
        archive_path.write_text(json.dumps(archive, ensure_ascii=False, separators=(",", ":")) + chr(10), encoding="utf-8")
    keep_after = now.date() - timedelta(days=MAX_HISTORY_DAYS - 1)
    for path in HISTORY.glob("????-??-??.json"):
        match = re.fullmatch(r"(\d{4}-\d{2}-\d{2})\.json", path.name)
        if match and datetime.strptime(match.group(1), "%Y-%m-%d").date() < keep_after:
            path.unlink()
    print(f"[OK] generation mix: {len(latest)}/9 areas / {len(window_records)} records / daily archives {len(records_by_date)} dates / revisions detected {len(new_revision_changes)} / fallbacks {len(payload['fallbackAreas'])}")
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
