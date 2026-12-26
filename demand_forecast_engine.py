#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Nine-area, weather-aware, rolling-origin electricity-demand forecast engine.

No third-party Python packages are required. Observed demand is read from compact
monthly archives; weather history is refreshed from Open-Meteo ERA5; three
independent forecast candidates are compared with leakage-safe walk-forward tests.
"""
from __future__ import annotations

import argparse
import gzip
import json
import math
import statistics
import tempfile
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

JST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parent
AREAS = ("北海道", "東北", "東京", "中部", "北陸", "関西", "中国", "四国", "九州")
FORECAST_HOURS = 72
DEMAND_RETENTION_DAYS = 4500
WEATHER_DELAY_DAYS = 5
WEATHER_REFRESH_HOURS = 20
WEATHER_REFRESH_TAIL_DAYS = 14
WEATHER_CHUNK_DAYS = 90
MODEL_NAMES = ("calendar", "lag", "ridge", "haida")
NEUTRAL_WEIGHTS = {"calendar": 0.25, "lag": 0.25, "ridge": 0.25, "haida": 0.25}
WEATHER_FIELDS = (
    "temperature_2m", "relative_humidity_2m", "apparent_temperature",
    "precipitation", "wind_speed_10m", "cloud_cover", "shortwave_radiation",
)
UA = "POWER-GRID-MONITOR/2.0 (+https://github.com/1442853592/POWER-GRID-MONITOR)"


def now_jst() -> datetime:
    return datetime.now(JST)


def finite(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def parse_dt(value: Any) -> datetime | None:
    if not isinstance(value, str) or not value.strip():
        return None
    raw = value.strip().replace("Z", "+00:00")
    try:
        stamp = datetime.fromisoformat(raw)
    except ValueError:
        for pattern in ("%Y-%m-%d %H:%M", "%Y-%m-%dT%H:%M", "%Y-%m-%d"):
            try:
                stamp = datetime.strptime(raw, pattern)
                break
            except ValueError:
                stamp = None
        if stamp is None:
            return None
    if stamp.tzinfo is not None:
        return stamp.astimezone(JST).replace(tzinfo=None)
    return stamp


def stamp_text(stamp: datetime) -> str:
    return stamp.strftime("%Y-%m-%dT%H:%M")


def safe_json(path: Path, default: Any = None) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def gzip_json(path: Path, default: Any = None) -> Any:
    try:
        with gzip.open(path, "rt", encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, EOFError, ValueError):
        return default


def write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    body = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n"
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as handle:
        handle.write(body)
        temp_name = handle.name
    Path(temp_name).replace(path)


def write_gzip_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = (json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n").encode("utf-8")
    with tempfile.NamedTemporaryFile("wb", dir=path.parent, delete=False) as handle:
        temp_name = handle.name
        with gzip.GzipFile(filename="", mode="wb", fileobj=handle, mtime=0, compresslevel=8) as zipped:
            zipped.write(raw)
    Path(temp_name).replace(path)


def percentile(values: list[float], q: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    index = (len(ordered) - 1) * max(0.0, min(1.0, q))
    low, high = math.floor(index), math.ceil(index)
    if low == high:
        return float(ordered[low])
    return float(ordered[low] * (high - index) + ordered[high] * (index - low))


def clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def mean_or_none(values: list[float]) -> float | None:
    return float(statistics.mean(values)) if values else None


def load_demand_series(now: datetime) -> dict[str, list[dict]]:
    """Merge OCCTO's long hourly history with the more detailed recent TSO archive.

    OCCTO fills historical gaps; demand_history has priority on overlapping
    timestamps because it is the monitor's newer, higher-resolution source.
    """
    cutoff = now.replace(tzinfo=None) - timedelta(days=DEMAND_RETENTION_DAYS)
    upper = now.replace(tzinfo=None) + timedelta(hours=2)
    found: dict[str, dict[datetime, dict]] = {area: {} for area in AREAS}

    def load_archive(directory: Path, source: str, *, overwrite: bool) -> None:
        for path in sorted(directory.glob("*.json.gz")):
            payload = gzip_json(path, {})
            rows = payload.get("records", []) if isinstance(payload, dict) else []
            for row in rows if isinstance(rows, list) else []:
                if not isinstance(row, dict) or row.get("area") not in found:
                    continue
                stamp = parse_dt(row.get("time"))
                demand = finite(row.get("demand"))
                if not stamp or not (cutoff <= stamp <= upper) or demand is None or demand <= 0:
                    continue
                stamp = stamp.replace(minute=0, second=0, microsecond=0)
                item = {
                    "time": stamp_text(stamp), "date": stamp.date().isoformat(),
                    "demand": demand, "source": source,
                }
                if overwrite:
                    found[row["area"]][stamp] = item
                else:
                    found[row["area"]].setdefault(stamp, item)

    # Historical OCCTO hourly values are used only where the current archive
    # has no value. The recent TSO-derived archive is intentionally loaded last.
    load_archive(ROOT / "occto_demand_history", "OCCTO", overwrite=False)
    load_archive(ROOT / "demand_history", "TSO/current archive", overwrite=True)

    # Fill any remaining holes from the original records on a cold start.
    if any(not found[area] for area in AREAS):
        sources = [ROOT / "data.json"] + sorted((ROOT / "power_history").glob("*.json"))
        raw: dict[tuple[str, datetime], list[float]] = defaultdict(list)
        for path in sources:
            payload = safe_json(path, {})
            rows = payload.get("records", []) if isinstance(payload, dict) else []
            for row in rows if isinstance(rows, list) else []:
                if not isinstance(row, dict) or row.get("area") not in found:
                    continue
                stamp, demand = parse_dt(row.get("ts")), finite(row.get("demand"))
                if stamp and cutoff <= stamp <= upper and demand is not None and demand > 0:
                    raw[(row["area"], stamp.replace(minute=0, second=0, microsecond=0))].append(demand)
        for (area, stamp), values in raw.items():
            found[area].setdefault(stamp, {
                "time": stamp_text(stamp), "date": stamp.date().isoformat(),
                "demand": float(statistics.median(values)), "source": "raw fallback",
            })
    return {area: sorted(found[area].values(), key=lambda row: row["time"]) for area in AREAS}

def weather_archive_maps() -> dict[str, dict[datetime, dict[str, float]]]:
    maps: dict[str, dict[datetime, dict[str, float]]] = {area: {} for area in AREAS}
    archive_dir = ROOT / "weather_history_archive"
    for path in sorted(archive_dir.glob("*.json.gz")):
        payload = gzip_json(path, {})
        rows = payload.get("records", []) if isinstance(payload, dict) else []
        for row in rows if isinstance(rows, list) else []:
            if not isinstance(row, dict) or row.get("area") not in maps:
                continue
            stamp = parse_dt(row.get("time"))
            if not stamp:
                continue
            values = {field: value for field in WEATHER_FIELDS if (value := finite(row.get(field))) is not None}
            if values:
                maps[row["area"]][stamp.replace(minute=0, second=0, microsecond=0)] = values

    # Migrate the previous temperature-only cache in memory.
    if not any(maps[area] for area in AREAS):
        legacy = safe_json(ROOT / "weather_history.json", {})
        legacy_areas = legacy.get("areas", {}) if isinstance(legacy, dict) else {}
        for area in AREAS:
            for row in legacy_areas.get(area, []) if isinstance(legacy_areas, dict) else []:
                if not isinstance(row, dict):
                    continue
                stamp, temp = parse_dt(row.get("time")), finite(row.get("temperature"))
                if stamp and temp is not None:
                    maps[area][stamp.replace(minute=0, second=0, microsecond=0)] = {"temperature_2m": temp}
    return maps


def fetch_json(url: str, timeout: int = 120) -> Any:
    request = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8-sig"))


def normalize_multi_response(payload: Any) -> list[dict]:
    if isinstance(payload, list):
        return [row for row in payload if isinstance(row, dict)]
    if isinstance(payload, dict) and isinstance(payload.get("hourly"), dict):
        return [payload]
    raise ValueError("Open-Meteo historical response shape is invalid")


def persist_weather_maps(maps: dict[str, dict[datetime, dict[str, float]]],
                         changed_months: set[str], updated_at: datetime) -> int:
    count = 0
    for month in sorted(changed_months):
        records = []
        for area in AREAS:
            for stamp, values in maps[area].items():
                if stamp.strftime("%Y%m") == month:
                    records.append({"area": area, "time": stamp_text(stamp),
                                    **{key: round(value, 3) for key, value in values.items()}})
        records.sort(key=lambda row: (row["time"], row["area"]))
        write_gzip_json(ROOT / "weather_history_archive" / f"{month}.json.gz", {
            "schemaVersion": 1, "month": month, "unit": "weather", "records": records,
            "updatedAt": updated_at.isoformat(timespec="seconds"),
        })
        count += len(records)
    return count


def refresh_weather_history(weather_payload: dict, demand_series: dict[str, list[dict]],
                            maps: dict[str, dict[datetime, dict[str, float]]],
                            now: datetime) -> tuple[dict, str | None]:
    """Backfill missing demand/weather overlap and refresh the recent ERA5 tail."""
    meta_path = ROOT / "weather_history.json"
    old_meta = safe_json(meta_path, {})
    old_meta = old_meta if isinstance(old_meta, dict) else {}
    demand_dates = [row["date"] for rows in demand_series.values() for row in rows]
    if not demand_dates:
        return old_meta, "需要実績がないため過去気象を取得できません"
    start_date = min(date.fromisoformat(value) for value in demand_dates)
    end_date = now.date() - timedelta(days=WEATHER_DELAY_DAYS)
    if end_date < start_date:
        return old_meta, "需要実績とERA5確定値の対象期間がまだ重なっていません"

    cached_updated = parse_dt(old_meta.get("updatedAt"))
    cached_start = old_meta.get("historyCompleteFrom") or old_meta.get("rangeStart")
    cached_end = old_meta.get("historyCompleteTo") or old_meta.get("rangeEnd")
    archive_dir = ROOT / "weather_history_archive"
    has_monthly_archive = any(archive_dir.glob("*.json.gz"))
    # Old schemaVersion=1 cache is temperature-only and is not a complete ERA5 archive.
    complete = bool(has_monthly_archive and cached_start and cached_end
                    and cached_start <= start_date.isoformat() and cached_end >= end_date.isoformat())
    if complete and cached_updated and now.replace(tzinfo=None) - cached_updated < timedelta(hours=WEATHER_REFRESH_HOURS):
        return old_meta, None

    regions = weather_payload.get("regions", []) if isinstance(weather_payload, dict) else []
    by_area = {row.get("area"): row for row in regions if isinstance(row, dict) and row.get("area") in AREAS}
    available = [(area, by_area[area]) for area in AREAS if area in by_area
                 and finite(by_area[area].get("latitude")) is not None
                 and finite(by_area[area].get("longitude")) is not None]
    if len(available) != len(AREAS):
        return old_meta, f"気象の座標が不足しています（{len(available)}/9エリア）"

    # Initial install backfills available demand/weather overlap; routine runs refresh only the recent tail.
    fetch_from = max(start_date, end_date - timedelta(days=WEATHER_REFRESH_TAIL_DAYS)) if complete else start_date
    latitudes = ",".join(f"{float(region['latitude']):.5f}" for _, region in available)
    longitudes = ",".join(f"{float(region['longitude']):.5f}" for _, region in available)
    changed_months: set[str] = set()
    errors: list[str] = []
    chunk_from = fetch_from
    while chunk_from <= end_date:
        chunk_to = min(end_date, chunk_from + timedelta(days=WEATHER_CHUNK_DAYS - 1))
        expected_hours = (chunk_to - chunk_from).days * 24 + 24
        # Do not redownload successful historical chunks after a partial
        # network failure. Retry only chunks that still have material gaps.
        chunk_already_archived = all(
            sum(1 for stamp in maps[area] if chunk_from <= stamp.date() <= chunk_to) >= expected_hours - 3
            for area in AREAS
        )
        if chunk_already_archived:
            chunk_from = chunk_to + timedelta(days=1)
            continue
        params = {
            "latitude": latitudes, "longitude": longitudes,
            "start_date": chunk_from.isoformat(), "end_date": chunk_to.isoformat(),
            "hourly": ",".join(WEATHER_FIELDS), "timezone": "Asia/Tokyo",
            "temperature_unit": "celsius", "wind_speed_unit": "ms",
            "precipitation_unit": "mm", "models": "era5", "cell_selection": "land",
        }
        url = "https://archive-api.open-meteo.com/v1/archive?" + urllib.parse.urlencode(params)
        try:
            responses = normalize_multi_response(fetch_json(url))
            if len(responses) != len(available):
                raise ValueError(f"地点数が不一致（要求{len(available)} / 応答{len(responses)}）")
            for (area, _region), response in zip(available, responses):
                hourly = response.get("hourly", {})
                times = hourly.get("time", []) if isinstance(hourly, dict) else []
                arrays = {field: hourly.get(field, []) for field in WEATHER_FIELDS} if isinstance(hourly, dict) else {}
                for index, moment in enumerate(times if isinstance(times, list) else []):
                    stamp = parse_dt(moment)
                    if not stamp:
                        continue
                    values = {}
                    for field, series in arrays.items():
                        value = finite(series[index]) if isinstance(series, list) and index < len(series) else None
                        if value is not None:
                            values[field] = value
                    if values:
                        stamp = stamp.replace(minute=0, second=0, microsecond=0)
                        maps[area][stamp] = values
                        changed_months.add(stamp.strftime("%Y%m"))
        except Exception as exc:
            errors.append(f"{chunk_from.isoformat()}〜{chunk_to.isoformat()}: {type(exc).__name__}: {exc}")
        chunk_from = chunk_to + timedelta(days=1)

    if changed_months:
        persist_weather_maps(maps, changed_months, now)
    successful = not errors
    new_meta = {
        "schemaVersion": 2, "source": "Open-Meteo Historical Weather API · ERA5 hourly reanalysis",
        "updatedAt": now.isoformat(timespec="seconds"),
        "historyCompleteFrom": start_date.isoformat() if successful else cached_start,
        "historyCompleteTo": end_date.isoformat() if successful else cached_end,
        "rangeStart": min((stamp.date() for area in AREAS for stamp in maps[area]), default=start_date).isoformat(),
        "rangeEnd": max((stamp.date() for area in AREAS for stamp in maps[area]), default=end_date).isoformat(),
        "timezone": "Asia/Tokyo", "model": "era5", "variables": list(WEATHER_FIELDS),
        "archiveMonths": len(list(archive_dir.glob("*.json.gz"))),
        "warning": " / ".join(errors) if errors else None,
    }
    write_json(meta_path, new_meta)
    return new_meta, (" / ".join(errors) if errors else None)


def holiday_calendar(start: date, end: date) -> set[date]:
    """Approximate statutory Japanese holidays with substitute/citizens' holidays."""
    result: set[date] = set()
    for year in range(start.year - 1, end.year + 2):
        fixed = {date(year, 1, 1), date(year, 2, 11), date(year, 2, 23), date(year, 4, 29),
                 date(year, 5, 3), date(year, 5, 4), date(year, 5, 5), date(year, 8, 11),
                 date(year, 11, 3), date(year, 11, 23)}
        if year >= 2000:
            fixed.add(date(year, 1, 1) + timedelta(days=(7 - date(year, 1, 1).weekday()) % 7 + 7))
            fixed.add(date(year, 7, 1) + timedelta(days=(7 - date(year, 7, 1).weekday()) % 7 + 14))
            fixed.add(date(year, 9, 1) + timedelta(days=(7 - date(year, 9, 1).weekday()) % 7 + 14))
            fixed.add(date(year, 10, 1) + timedelta(days=(7 - date(year, 10, 1).weekday()) % 7 + 7))
        if 1980 <= year <= 2099:
            n = year - 1980
            fixed.add(date(year, 3, int(20.8431 + 0.242194 * n - math.floor(n / 4))))
            fixed.add(date(year, 9, int(23.2488 + 0.242194 * n - math.floor(n / 4))))
        if year == 2020:
            fixed.update({date(2020, 7, 23), date(2020, 7, 24), date(2020, 8, 10)})
        if year == 2021:
            fixed.update({date(2021, 7, 22), date(2021, 7, 23), date(2021, 8, 8), date(2021, 8, 9)})
        result.update(fixed)
        for holiday in sorted(fixed):
            if holiday.weekday() == 6:
                substitute = holiday + timedelta(days=1)
                while substitute in result:
                    substitute += timedelta(days=1)
                result.add(substitute)
        cursor = date(year, 1, 2)
        while cursor.year == year:
            if cursor not in result and cursor - timedelta(days=1) in result and cursor + timedelta(days=1) in result:
                result.add(cursor)
            cursor += timedelta(days=1)
    return {day for day in result if start - timedelta(days=3) <= day <= end + timedelta(days=3)}


def special_period(stamp: datetime) -> int:
    day = stamp.date()
    if (day.month == 12 and day.day >= 29) or (day.month == 1 and day.day <= 3):
        return 1
    if (day.month == 4 and day.day >= 29) or (day.month == 5 and day.day <= 5):
        return 2
    if day.month == 8 and 13 <= day.day <= 16:
        return 3
    return 0


def forecast_regime(stamp: datetime, weather: dict[str, float] | None, holidays: set[date]) -> str:
    if stamp.date() in holidays or stamp.date() + timedelta(days=1) in holidays:
        return "holiday"
    temperature = finite((weather or {}).get("temperature_2m"))
    if temperature is not None and temperature <= 8.0:
        return "cold"
    if temperature is not None and temperature >= 25.0:
        return "hot"
    return "normal"


def calendar_features(stamp: datetime, holidays: set[date]) -> list[float]:
    """Calendar terms with explicit weekday and four-hour-band effects."""
    hour = stamp.hour + stamp.minute / 60
    weekday, doy, month = stamp.weekday(), stamp.timetuple().tm_yday, stamp.month
    holiday = stamp.date() in holidays
    eve = stamp.date() + timedelta(days=1) in holidays
    special = special_period(stamp)
    hour_band = stamp.hour // 4
    return [
        math.sin(2 * math.pi * hour / 24), math.cos(2 * math.pi * hour / 24),
        math.sin(2 * math.pi * weekday / 7), math.cos(2 * math.pi * weekday / 7),
        1.0 if weekday >= 5 else 0.0, 1.0 if holiday else 0.0, 1.0 if eve else 0.0,
        1.0 if special == 1 else 0.0, 1.0 if special == 2 else 0.0, 1.0 if special == 3 else 0.0,
        math.sin(2 * math.pi * month / 12), math.cos(2 * math.pi * month / 12),
        math.sin(2 * math.pi * doy / 365.25), math.cos(2 * math.pi * doy / 365.25),
        *[1.0 if hour_band == band else 0.0 for band in range(6)],
        *[1.0 if weekday == day else 0.0 for day in range(7)],
    ]


def weather_features(weather: dict[str, float] | None,
                     previous_24h_temp: float | None = None,
                     previous_72h_temp: float | None = None) -> list[float]:
    """Nonlinear weather response with thermal-memory terms."""
    weather = weather or {}
    temp, humidity = finite(weather.get("temperature_2m")), finite(weather.get("relative_humidity_2m"))
    apparent, precip = finite(weather.get("apparent_temperature")), finite(weather.get("precipitation"))
    wind, cloud = finite(weather.get("wind_speed_10m")), finite(weather.get("cloud_cover"))
    solar = finite(weather.get("shortwave_radiation"))
    t = temp if temp is not None else 18.0
    rh = humidity if humidity is not None else 60.0
    ap = apparent if apparent is not None else t
    pr = max(0.0, precip if precip is not None else 0.0)
    wi = max(0.0, wind if wind is not None else 0.0)
    cl = cloud if cloud is not None else 50.0
    sr = max(0.0, solar if solar is not None else 0.0)
    t24 = previous_24h_temp if previous_24h_temp is not None else t
    t72 = previous_72h_temp if previous_72h_temp is not None else t
    heating = max(0.0, 18.0 - t)
    cooling = max(0.0, t - 22.0)
    return [
        t, heating / 10.0, max(0.0, 15.0 - t) / 10.0,
        cooling / 10.0, max(0.0, t - 25.0) / 10.0, max(0.0, t - 28.0) / 10.0,
        (heating / 10.0) ** 2, (cooling / 10.0) ** 2,
        rh / 100.0, ((rh - 60.0) / 40.0) ** 2, ap,
        math.log1p(pr), wi / 10.0, cl / 100.0, math.log1p(sr) / 6.0,
        (t24 - 18.0) / 10.0, (t72 - 18.0) / 10.0,
        (t - t24) / 10.0, (t - t72) / 10.0,
        1.0 if temp is None else 0.0, 1.0 if humidity is None else 0.0,
        1.0 if solar is None else 0.0,
    ]


def lookup_weather(weather_map: dict[datetime, dict[str, float]], stamp: datetime) -> dict[str, float] | None:
    return weather_map.get(stamp.replace(minute=0, second=0, microsecond=0))


def series_features(stamp: datetime, series: dict[datetime, float],
                    weather_map: dict[datetime, dict[str, float]],
                    holidays: set[date]) -> list[float] | None:
    """Causal load/weather features: every lag is strictly before the target hour."""
    lag1 = series.get(stamp - timedelta(hours=1))
    lag6 = series.get(stamp - timedelta(hours=6))
    lag24 = series.get(stamp - timedelta(hours=24))
    lag48 = series.get(stamp - timedelta(hours=48))
    lag168 = series.get(stamp - timedelta(hours=168))
    lag336 = series.get(stamp - timedelta(hours=336))
    if lag24 is None or lag168 is None:
        return None

    recent_24 = [series.get(stamp - timedelta(hours=lag)) for lag in range(1, 25)]
    previous_24 = [series.get(stamp - timedelta(hours=lag)) for lag in range(25, 49)]
    recent_values = [value for value in recent_24 if value is not None]
    previous_values = [value for value in previous_24 if value is not None]
    mean_recent = float(statistics.mean(recent_values)) if len(recent_values) >= 18 else lag24
    mean_previous = float(statistics.mean(previous_values)) if len(previous_values) >= 18 else lag168
    lag_blend = lag168 * 0.70 + lag24 * 0.20 + (lag336 if lag336 is not None else lag168) * 0.10

    current_weather = lookup_weather(weather_map, stamp) or {}
    def trailing_temperature(hours: int) -> float | None:
        values = []
        for lag in range(1, hours + 1):
            past = lookup_weather(weather_map, stamp - timedelta(hours=lag))
            value = finite(past.get("temperature_2m")) if past else None
            if value is not None:
                values.append(value)
        return float(statistics.mean(values)) if len(values) >= math.ceil(hours * 0.70) else None

    previous_24h_temp = trailing_temperature(24)
    previous_72h_temp = trailing_temperature(72)
    features = calendar_features(stamp, holidays) + [
        lag1 if lag1 is not None else lag24,
        lag6 if lag6 is not None else lag24,
        lag24, lag48 if lag48 is not None else lag168,
        lag168, lag336 if lag336 is not None else lag168,
        lag_blend, lag24 - lag168, mean_recent, mean_previous,
        mean_recent - mean_previous,
        (lag24 / lag168 if lag168 else 1.0),
    ] + weather_features(current_weather, previous_24h_temp, previous_72h_temp)

    # Heating/cooling sensitivity differs by broad time-of-day, especially
    # around morning and evening peaks. Keep interactions compact and regularized.
    temperature = finite(current_weather.get("temperature_2m"))
    t = temperature if temperature is not None else 18.0
    heating, cooling = max(0.0, 18.0 - t) / 10.0, max(0.0, t - 22.0) / 10.0
    hour_band = stamp.hour // 4
    features += [
        (heating if hour_band == band else 0.0) for band in range(6)
    ] + [
        (cooling if hour_band == band else 0.0) for band in range(6)
    ]
    return features

def calendar_profile(samples: list[dict]) -> dict:
    buckets: dict[str, list[float]] = defaultdict(list)
    weekday_buckets: dict[str, list[float]] = defaultdict(list)
    hour_buckets: dict[str, list[float]] = defaultdict(list)
    for row in samples:
        stamp, value = parse_dt(row.get("time")), finite(row.get("demand"))
        if stamp is None or value is None:
            continue
        day_type = "holiday" if row.get("holiday") else ("weekend" if stamp.weekday() >= 5 else "weekday")
        buckets[f"{stamp.month}|{day_type}|{stamp.hour}"].append(value)
        weekday_buckets[f"{stamp.weekday()}|{stamp.hour}"].append(value)
        hour_buckets[str(stamp.hour)].append(value)
    return {
        "monthDayHour": {key: float(statistics.median(values)) for key, values in buckets.items()},
        "weekdayHour": {key: float(statistics.median(values)) for key, values in weekday_buckets.items()},
        "hour": {key: float(statistics.median(values)) for key, values in hour_buckets.items()},
        "overall": float(statistics.median([float(row["demand"]) for row in samples])) if samples else 0.0,
    }


def calendar_predict(model: dict, stamp: datetime, holidays: set[date]) -> float:
    day_type = "holiday" if stamp.date() in holidays else ("weekend" if stamp.weekday() >= 5 else "weekday")
    keys = (f"{stamp.month}|{day_type}|{stamp.hour}", f"{stamp.weekday()}|{stamp.hour}", str(stamp.hour))
    for key, bucket in ((keys[0], model["monthDayHour"]), (keys[1], model["weekdayHour"]), (keys[2], model["hour"])):
        if key in bucket:
            return max(0.0, float(bucket[key]))
    return max(0.0, float(model.get("overall", 0.0)))


def lag_predict(series: dict[datetime, float], stamp: datetime, fallback: float) -> float:
    lag24, lag168 = series.get(stamp - timedelta(hours=24)), series.get(stamp - timedelta(hours=168))
    lag336 = series.get(stamp - timedelta(hours=336))
    available = []
    if lag24 is not None:
        available.append((0.20, lag24))
    if lag168 is not None:
        available.append((0.60, lag168))
    if lag336 is not None:
        available.append((0.20, lag336))
    if not available:
        return fallback
    total = sum(weight for weight, _ in available)
    return max(0.0, sum(weight * value for weight, value in available) / total)


def solve_linear(matrix: list[list[float]], vector: list[float]) -> list[float]:
    n = len(vector)
    augmented = [matrix[i][:] + [vector[i]] for i in range(n)]
    for col in range(n):
        pivot = max(range(col, n), key=lambda row: abs(augmented[row][col]))
        if abs(augmented[pivot][col]) < 1e-10:
            augmented[pivot][col] = 1e-10
        if pivot != col:
            augmented[col], augmented[pivot] = augmented[pivot], augmented[col]
        divisor = augmented[col][col]
        for j in range(col, n + 1):
            augmented[col][j] /= divisor
        for row in range(n):
            if row == col:
                continue
            factor = augmented[row][col]
            if factor == 0:
                continue
            for j in range(col, n + 1):
                augmented[row][j] -= factor * augmented[col][j]
    return [augmented[i][n] for i in range(n)]


def fit_ridge(samples: list[dict], demand_map: dict[datetime, float],
              weather_map: dict[datetime, dict[str, float]], holidays: set[date]) -> dict | None:
    x_rows, targets = [], []
    # A distributed sample keeps the normal-equation solve bounded on each refresh.
    stride = max(1, math.ceil(len(samples) / 1000))
    for row in samples[::stride]:
        stamp, value = parse_dt(row.get("time")), finite(row.get("demand"))
        if stamp is None or value is None:
            continue
        vector = series_features(stamp, demand_map, weather_map, holidays)
        if vector is not None:
            x_rows.append(vector)
            targets.append(value)
    if not x_rows:
        return None
    minimum_samples = max(240, len(x_rows[0]) * 4)
    if len(x_rows) < minimum_samples:
        return None
    model = standardized_ridge(x_rows, targets, ridge_ratio=0.14)
    if model:
        model["featureCount"] = len(x_rows[0])
        model["minimumSamples"] = minimum_samples
        model["featureVersion"] = "calendar+hour-band+thermal-hinges+causal-load-lags-v2"
    return model

def ridge_predict(model: dict | None, stamp: datetime, series: dict[datetime, float],
                  weather_map: dict[datetime, dict[str, float]], holidays: set[date], fallback: float) -> float:
    if not model:
        return fallback
    vector = series_features(stamp, series, weather_map, holidays)
    if vector is None:
        return fallback
    z = [(vector[i] - model["means"][i]) / model["scales"][i] for i in range(len(vector))]
    predicted_z = sum(z[i] * model["coefficients"][i] for i in range(len(z)))
    return max(0.0, model["targetMean"] + model["targetScale"] * predicted_z)



def standardized_ridge(x_rows: list[list[float]], targets: list[float], ridge_ratio: float = 0.08) -> dict | None:
    if not x_rows or not targets or len(x_rows) != len(targets):
        return None
    width = len(x_rows[0])
    if width == 0 or any(len(row) != width for row in x_rows):
        return None
    means = [sum(row[i] for row in x_rows) / len(x_rows) for i in range(width)]
    scales = []
    for i in range(width):
        variance = sum((row[i] - means[i]) ** 2 for row in x_rows) / max(1, len(x_rows) - 1)
        scales.append(math.sqrt(variance) if variance > 1e-9 else 1.0)
    target_mean = sum(targets) / len(targets)
    target_variance = sum((v - target_mean) ** 2 for v in targets) / max(1, len(targets) - 1)
    target_scale = math.sqrt(target_variance) if target_variance > 1e-9 else 1.0
    normal, rhs = [[0.0] * width for _ in range(width)], [0.0] * width
    for row, target in zip(x_rows, targets):
        z = [(row[i] - means[i]) / scales[i] for i in range(width)]
        y = (target - target_mean) / target_scale
        for i in range(width):
            rhs[i] += z[i] * y
            for j in range(i, width):
                normal[i][j] += z[i] * z[j]
    ridge = max(4.0, len(x_rows) * ridge_ratio)
    for i in range(width):
        for j in range(i):
            normal[i][j] = normal[j][i]
        normal[i][i] += ridge
    return {"means": means, "scales": scales, "targetMean": target_mean,
            "targetScale": target_scale, "coefficients": solve_linear(normal, rhs),
            "trainingSamples": len(x_rows)}


def standardized_predict(model: dict | None, features: list[float], fallback: float) -> float:
    if not model or len(features) != len(model.get("means", [])):
        return fallback
    z = [(features[i] - model["means"][i]) / model["scales"][i] for i in range(len(features))]
    return max(0.0, model["targetMean"] + model["targetScale"] *
               sum(z[i] * model["coefficients"][i] for i in range(len(z))))


def haida_weather_features(stamp: datetime,
                           weather_map: dict[datetime, dict[str, float]]) -> list[float]:
    """WE_h regressors: nonlinear hourly weather and the previous-72h mean temperature."""
    wx = lookup_weather(weather_map, stamp) or {}
    temp = finite(wx.get("temperature_2m"))
    humidity = finite(wx.get("relative_humidity_2m"))
    solar = finite(wx.get("shortwave_radiation"))
    apparent = finite(wx.get("apparent_temperature"))
    precip = finite(wx.get("precipitation"))
    wind = finite(wx.get("wind_speed_10m"))
    cloud = finite(wx.get("cloud_cover"))

    previous_temperatures = []
    for lag in range(1, 73):
        past = lookup_weather(weather_map, stamp - timedelta(hours=lag))
        past_temp = finite(past.get("temperature_2m")) if past else None
        if past_temp is not None:
            previous_temperatures.append(past_temp)
    if len(previous_temperatures) >= 48:
        previous_72h_mean = float(statistics.mean(previous_temperatures))
    else:
        previous_72h_mean = temp if temp is not None else 18.0

    t = temp if temp is not None else 18.0
    rh = humidity if humidity is not None else 60.0
    sunshine = max(0.0, solar if solar is not None else 0.0)
    at = apparent if apparent is not None else t
    # The paper compares polynomial and Gaussian weather response candidates.
    # Keep both response shapes in this regularized WE component.
    return [
        1.0,
        (t - 18.0) / 10.0,
        ((t - 18.0) / 10.0) ** 2,
        ((t - 18.0) / 10.0) ** 3,
        math.exp(-(((t - 8.0) / 10.0) ** 2)),
        math.exp(-(((t - 27.0) / 10.0) ** 2)),
        (rh - 60.0) / 40.0,
        ((rh - 60.0) / 40.0) ** 2,
        math.log1p(sunshine) / 6.0,
        (math.log1p(sunshine) / 6.0) ** 2,
        (previous_72h_mean - 18.0) / 10.0,
        ((previous_72h_mean - 18.0) / 10.0) ** 2,
        (at - 18.0) / 10.0,
        math.log1p(max(0.0, precip or 0.0)),
        (wind or 0.0) / 10.0,
        (cloud if cloud is not None else 50.0) / 100.0,
        1.0 if temp is None else 0.0,
        1.0 if humidity is None else 0.0,
        1.0 if solar is None else 0.0,
    ]


def haida_daytype_key(stamp: datetime, holidays: set[date]) -> str:
    if stamp.date() in holidays or stamp.date() + timedelta(days=1) in holidays:
        return "holiday"
    special = special_period(stamp)
    if special:
        return f"special-{special}"
    if stamp.weekday() == 5:
        return "saturday"
    if stamp.weekday() == 6:
        return "sunday"
    return "weekday"


def fit_haida_variant(rows: list[dict], weather_map: dict[datetime, dict[str, float]],
                      holidays: set[date], trend_form: str) -> dict:
    """Fit 24 hourly WE + DTW + TR equations, then estimate the DTH multiplier."""
    valid = [parse_dt(row.get("time")) for row in rows]
    valid = [stamp for stamp in valid if stamp is not None]
    if not valid:
        return {"trendForm": trend_form, "hours": {}, "trainedHours": 0}

    years = sorted({stamp.year for stamp in valid})
    first_year = years[0]
    by_hour: dict[int, list[tuple[datetime, float, list[float]]]] = defaultdict(list)
    for row in rows:
        stamp, demand = parse_dt(row.get("time")), finite(row.get("demand"))
        if stamp is None or demand is None:
            continue
        by_hour[stamp.hour].append((
            stamp, demand, haida_weather_features(stamp, weather_map)
        ))

    hourly_models = {}
    for hour, observations in by_hour.items():
        observations.sort(key=lambda item: item[0])
        # There are 19 weather regressors. Require at least 90 observations
        # per clock hour so a short recent archive cannot produce an apparently
        # trained but statistically fragile hourly model.
        minimum_observations = max(90, len(observations[0][2]) * 4)
        if len(observations) < minimum_observations:
            continue
        weather_model = standardized_ridge(
            [item[2] for item in observations],
            [item[1] for item in observations],
            ridge_ratio=0.22,
        )
        if not weather_model:
            continue

        # DTW_h: weekday category effects are additive deviations around WE_h.
        weather_predictions = [
            standardized_predict(weather_model, features, target)
            for _stamp, target, features in observations
        ]
        residual_by_weekday: dict[int, list[float]] = defaultdict(list)
        for (stamp, target, _features), weather_value in zip(observations, weather_predictions):
            if stamp.weekday() < 5 and stamp.date() not in holidays:
                residual_by_weekday[stamp.weekday()].append(target - weather_value)
        daytype_weekday = {}
        for weekday in range(5):
            residuals = residual_by_weekday.get(weekday, [])
            raw = float(statistics.median(residuals)) if residuals else 0.0
            daytype_weekday[str(weekday)] = raw * len(residuals) / (len(residuals) + 12.0)

        after_daytype = []
        for (stamp, target, _features), weather_value in zip(observations, weather_predictions):
            dtw = daytype_weekday.get(str(stamp.weekday()), 0.0) if stamp.weekday() < 5 and stamp.date() not in holidays else 0.0
            after_daytype.append((stamp, target, max(1.0, weather_value + dtw), weather_value, dtw))

        # TR_h: compare additive annual offsets and multiplicative year-level
        # trend factors. Shrink each year's estimate toward the reference level.
        residual_by_year: dict[int, list[float]] = defaultdict(list)
        ratio_by_year: dict[int, list[float]] = defaultdict(list)
        for stamp, target, base, _weather_value, _dtw in after_daytype:
            residual_by_year[stamp.year].append(target - base)
            if base > 0:
                ratio_by_year[stamp.year].append(target / base)
        additive_trend = {}
        for year in years:
            values = residual_by_year.get(year, [])
            raw = float(statistics.median(values)) if values else 0.0
            shrink = len(values) / (len(values) + 48.0)
            additive_trend[str(year)] = raw * shrink
        reference_ratio = float(statistics.median(ratio_by_year.get(first_year, [1.0])))
        if not math.isfinite(reference_ratio) or reference_ratio <= 0:
            reference_ratio = 1.0
        multiplicative_trend = {}
        for year in years:
            ratios = ratio_by_year.get(year, [])
            raw = float(statistics.median(ratios)) / reference_ratio if ratios else 1.0
            shrink = len(ratios) / (len(ratios) + 48.0)
            multiplicative_trend[str(year)] = clamp(1.0 + (raw - 1.0) * shrink, 0.80, 1.20)

        # DTH_h: non-weekday day-type multiplier relative to the weekday base.
        dth_ratios: dict[str, list[float]] = defaultdict(list)
        for stamp, target, base, _weather_value, _dtw in after_daytype:
            key = haida_daytype_key(stamp, holidays)
            if key == "weekday" or base <= 0:
                continue
            if trend_form == "additive":
                denominator = base + additive_trend.get(str(stamp.year), 0.0)
            else:
                denominator = base * multiplicative_trend.get(str(stamp.year), 1.0)
            if denominator > 0:
                dth_ratios[key].append(target / denominator)
        dth_factor = {}
        for key, ratios in dth_ratios.items():
            raw = float(statistics.median(ratios))
            shrink = len(ratios) / (len(ratios) + 18.0)
            dth_factor[key] = clamp(1.0 + (raw - 1.0) * shrink, 0.70, 1.30)

        hourly_models[str(hour)] = {
            "weatherModel": weather_model,
            "weekdayEffects": daytype_weekday,
            "additiveTrend": additive_trend,
            "multiplicativeTrend": multiplicative_trend,
            "daytypeMultipliers": dth_factor,
            "sampleCount": len(observations),
        }
    return {
        "trendForm": trend_form, "years": years, "hours": hourly_models,
        "trainedHours": len(hourly_models), "minimumSamplesPerHour": 90,
    }


def haida_predict_variant(model: dict, stamp: datetime,
                          weather_map: dict[datetime, dict[str, float]],
                          holidays: set[date], fallback: float) -> float:
    hour_model = model.get("hours", {}).get(str(stamp.hour))
    if not hour_model:
        return fallback
    weather_value = standardized_predict(
        hour_model["weatherModel"], haida_weather_features(stamp, weather_map), fallback
    )
    dtw = 0.0
    if stamp.weekday() < 5 and stamp.date() not in holidays:
        dtw = float(hour_model["weekdayEffects"].get(str(stamp.weekday()), 0.0))
    base = max(0.0, weather_value + dtw)
    year_key = str(stamp.year)
    if model.get("trendForm") == "additive":
        trend = float(hour_model["additiveTrend"].get(year_key, 0.0))
        level = max(0.0, base + trend)
    else:
        trend = float(hour_model["multiplicativeTrend"].get(year_key, 1.0))
        level = max(0.0, base * trend)
    daytype = haida_daytype_key(stamp, holidays)
    multiplier = float(hour_model["daytypeMultipliers"].get(daytype, 1.0))
    return max(0.0, level * multiplier)


def fit_haida_hourly(samples: list[dict], weather_map: dict[datetime, dict[str, float]],
                     holidays: set[date]) -> dict:
    """Select additive/multiplicative TR on a chronological inner holdout."""
    ordered = sorted(
        [row for row in samples if parse_dt(row.get("time")) is not None and finite(row.get("demand")) is not None],
        key=lambda row: row["time"],
    )
    if len(ordered) < 48:
        return {"trendForm": "additive", "variants": {}, "trainedHours": 0,
                "selectionMetrics": {"additive": None, "multiplicative": None}}
    holdout_count = max(48, min(len(ordered) // 4, 24 * 14))
    split = max(24 * 14, len(ordered) - holdout_count)
    if split >= len(ordered):
        split = max(24, int(len(ordered) * 0.8))
    train, holdout = ordered[:split], ordered[split:]
    # The inner holdout must never use the held-out actual as its fallback.
    # Build this fallback only from the earlier training window.
    inner_calendar = calendar_profile([
        {**row, "holiday": parse_dt(row["time"]).date() in holidays}
        for row in train if parse_dt(row.get("time")) is not None
    ])
    selection = {}
    for form in ("additive", "multiplicative"):
        candidate = fit_haida_variant(train, weather_map, holidays, form)
        errors = []
        for row in holdout:
            stamp = parse_dt(row["time"])
            actual = float(row["demand"])
            baseline = calendar_predict(inner_calendar, stamp, holidays)
            prediction = haida_predict_variant(candidate, stamp, weather_map, holidays, baseline)
            errors.append(abs(actual - prediction))
        selection[form] = statistics.mean(errors) if errors else float("inf")
    selected = min(("additive", "multiplicative"), key=lambda form: selection[form])
    variants = {
        form: fit_haida_variant(ordered, weather_map, holidays, form)
        for form in ("additive", "multiplicative")
    }
    chosen = variants[selected]
    trained_hours = chosen.get("trainedHours", 0)
    if trained_hours == 0:
        selected = "untrained"
    return {
        "trendForm": selected, "variants": variants,
        "trainedHours": trained_hours,
        "selectionMetrics": {key: round(value, 4) if math.isfinite(value) else None
                             for key, value in selection.items()},
    }


def haida_predict(model: dict, stamp: datetime,
                  weather_map: dict[datetime, dict[str, float]],
                  holidays: set[date], fallback: float) -> float:
    selected = model.get("trendForm", "additive")
    variant = model.get("variants", {}).get(selected, {})
    if not variant:
        return fallback
    return haida_predict_variant(variant, stamp, weather_map, holidays, fallback)


def weighted_errors(errors_by_model: dict[str, list[float]]) -> dict[str, float]:
    usable = {name: statistics.mean(values) for name, values in errors_by_model.items() if values}
    if not usable:
        return dict(NEUTRAL_WEIGHTS)
    inverse = {name: 1.0 / max(0.5, float(error)) for name, error in usable.items()}
    total = sum(inverse.values())
    weights = {name: inverse.get(name, 0.0) / total for name in MODEL_NAMES}
    weights = {name: max(0.03, min(0.82, value)) for name, value in weights.items()}
    norm = sum(weights.values())
    return {name: weights[name] / norm for name in MODEL_NAMES}


def conformal_abs_quantile(values: list[float], coverage: float = 0.90) -> float | None:
    """Finite-sample split-conformal quantile of absolute residuals."""
    if not values:
        return None
    ordered = sorted(abs(value) for value in values)
    rank = min(len(ordered), max(1, math.ceil((len(ordered) + 1) * coverage)))
    return float(ordered[rank - 1])


def metrics(actuals: list[float], predictions: list[float]) -> dict:
    errors = [abs(a - p) for a, p in zip(actuals, predictions)]
    pct = [e / a * 100 for a, e in zip(actuals, errors) if a > 0]
    smape_values = [
        200.0 * error / (abs(actual) + abs(prediction))
        for actual, prediction, error in zip(actuals, predictions, errors)
        if abs(actual) + abs(prediction) > 0
    ]
    total_actual = sum(abs(value) for value in actuals)
    signed_errors = [p - a for a, p in zip(actuals, predictions)]
    return {"mae": round(mean_or_none(errors), 3) if errors else None,
            "rmse": round(math.sqrt(statistics.mean([e * e for e in errors])), 3) if errors else None,
            "mape": round(mean_or_none(pct), 3) if pct else None,
            "smape": round(mean_or_none(smape_values), 3) if smape_values else None,
            "wape": round(sum(errors) / total_actual * 100, 3) if total_actual > 0 else None,
            "bias": round(mean_or_none(signed_errors), 3) if signed_errors else None,
            "errorP80": round(percentile(errors, 0.80), 3) if errors else None,
            "errorP90": round(conformal_abs_quantile(errors, 0.90), 3) if errors else None,
            "samples": len(errors)}

def fit_candidates(samples: list[dict], area_weather: dict[datetime, dict[str, float]],
                   holidays: set[date]) -> tuple[dict, dict | None, dict, dict[datetime, float]]:
    demand_map: dict[datetime, float] = {}
    for row in samples:
        stamp, value = parse_dt(row.get("time")), finite(row.get("demand"))
        if stamp is not None and value is not None:
            demand_map[stamp.replace(minute=0, second=0, microsecond=0)] = value
    calendar = calendar_profile([{**row, "holiday": (parse_dt(row.get("time")).date() in holidays)}
                                 for row in samples if parse_dt(row.get("time"))])
    ridge = fit_ridge(samples, demand_map, area_weather, holidays)
    haida = fit_haida_hourly(samples, area_weather, holidays)
    return calendar, ridge, haida, demand_map


def predict_path(start: datetime, horizon: int, weather_map: dict[datetime, dict[str, float]],
                 holidays: set[date], calendar_model: dict, ridge_model: dict | None,
                 haida_model: dict, demand_map: dict[datetime, float]) -> dict[str, list[float]]:
    candidates = {name: dict(demand_map) for name in MODEL_NAMES}
    outputs = {name: [] for name in MODEL_NAMES}
    for step in range(horizon):
        stamp = start + timedelta(hours=step)
        weather = lookup_weather(weather_map, stamp)
        cal = calendar_predict(calendar_model, stamp, holidays)
        for name in MODEL_NAMES:
            series = candidates[name]
            if name == "calendar":
                pred = cal
            elif name == "lag":
                pred = lag_predict(series, stamp, cal)
            elif name == "ridge":
                pred = ridge_predict(ridge_model, stamp, series, weather_map, holidays, cal)
            else:
                pred = haida_predict(haida_model, stamp, weather_map, holidays, cal)
            outputs[name].append(pred)
            series[stamp] = pred
    return outputs

def rolling_backtest(samples: list[dict], weather_map: dict[datetime, dict[str, float]],
                     now: datetime) -> dict:
    stamps = [parse_dt(row.get("time")) for row in samples]
    valid_stamps = sorted(set(stamp for stamp in stamps if stamp is not None))
    empty = {"status": "insufficient-history", "reason": None, "folds": 0, "samples": 0,
             "mae": None, "mape": None, "smape": None, "rmse": None,
             "errorP80": None, "errorP90": None, "candidateMetrics": {},
             "byHorizon": {}, "weightsByHorizon": {},
             "historyCoverage": {}, "minimumFoldCount": 3}
    if not valid_stamps:
        empty["reason"] = "有効な時刻付き需要実績がありません"
        return empty
    latest, earliest = max(valid_stamps), min(valid_stamps)
    span_hours = max(1, int((latest - earliest).total_seconds() // 3600) + 1)
    recent_cutoff = latest - timedelta(days=14)
    recent_samples = sum(1 for stamp in valid_stamps if recent_cutoff <= stamp <= latest)
    recent_coverage = recent_samples / (24 * 14)
    overall_coverage = len(valid_stamps) / span_hours
    empty["historyCoverage"] = {
        "uniqueHourlySamples": len(valid_stamps),
        "spanHours": span_hours,
        "spanDays": round(span_hours / 24.0, 2),
        "overallCoveragePercent": round(overall_coverage * 100, 2),
        "recent14dSamples": recent_samples,
        "recent14dCoveragePercent": round(recent_coverage * 100, 2),
        "minimumSpanDays": 17,
        "minimumRecent14dCoveragePercent": 75,
    }
    if span_hours < 24 * 17:
        empty["reason"] = f"履歴期間が不足（{span_hours / 24.0:.1f}日／最低17日）"
        return empty
    if len(valid_stamps) < 24 * 16:
        empty["reason"] = f"有効な時間値が不足（{len(valid_stamps)}件／最低384件）"
        return empty
    if recent_coverage < 0.75:
        empty["reason"] = f"直近14日間の実績カバレッジが不足（{recent_coverage * 100:.1f}%／最低75%）"
        return empty
    first_origin = earliest + timedelta(days=14)
    last_origin = latest.replace(hour=0, minute=0) - timedelta(hours=72)
    origin_days = []
    if (latest - earliest).days >= 365:
        # For long archives, score the model across multiple seasons as well
        # as the recent month. Otherwise weights would mostly learn one season.
        seasonal_and_recent_offsets = (330, 255, 180, 105, 45, 28, 21, 14, 7, 3)
        for days_back in seasonal_and_recent_offsets:
            candidate = latest.replace(hour=0, minute=0) - timedelta(days=days_back)
            if first_origin <= candidate <= last_origin:
                origin_days.append(candidate)
    else:
        # Retain weekly folds while the archive is still shorter than one year.
        cursor = max(first_origin, latest - timedelta(days=98)).replace(hour=0, minute=0)
        while cursor <= last_origin:
            origin_days.append(cursor)
            cursor += timedelta(days=7)
        if last_origin >= first_origin and (not origin_days or last_origin - origin_days[-1] >= timedelta(days=5)):
            origin_days.append(last_origin)
    origin_days = sorted(set(origin_days))[-12:]
    rows_by_stamp = {parse_dt(row["time"]): row for row in samples if parse_dt(row.get("time")) is not None}
    holidays = holiday_calendar(earliest.date(), latest.date() + timedelta(days=5))
    folds = []
    for origin in origin_days:
        train = [row for row in samples if (stamp := parse_dt(row.get("time"))) is not None and stamp < origin]
        train_recent_count = sum(
            1 for row in train
            if (stamp := parse_dt(row.get("time"))) is not None
            and origin - timedelta(days=14) <= stamp < origin
        )
        if len(train) < 240 or train_recent_count < int(24 * 14 * 0.75):
            continue
        actuals = {}
        horizon_counts = {"1-24h": 0, "25-48h": 0, "49-72h": 0}
        for step in range(FORECAST_HOURS):
            stamp = origin + timedelta(hours=step)
            row = rows_by_stamp.get(stamp)
            if row is not None and finite(row.get("demand")) is not None:
                actuals[stamp_text(stamp)] = float(row["demand"])
                bucket = "1-24h" if step < 24 else ("25-48h" if step < 48 else "49-72h")
                horizon_counts[bucket] += 1
        # A fold is valid only when every forecast horizon has sufficient
        # observed actuals. A single dense first day must not validate 72 hours.
        if len(actuals) < 54 or any(count < 18 for count in horizon_counts.values()):
            continue
        cal, ridge, haida, demand_map = fit_candidates(train, weather_map, holidays)
        predictions = predict_path(origin, FORECAST_HOURS, weather_map, holidays, cal, ridge, haida, demand_map)
        folds.append({"origin": stamp_text(origin), "actuals": actuals,
                      "horizonCounts": horizon_counts,
                      "predictions": {name: {stamp_text(origin + timedelta(hours=i)): value
                                             for i, value in enumerate(predictions[name])}
                                      for name in MODEL_NAMES}})
    if len(folds) < 3:
        empty["status"] = "insufficient-folds"
        empty["reason"] = f"有効な72時間バックテストfoldが不足（{len(folds)}件／最低3件）"
        empty["availableFolds"] = len(folds)
        empty["foldOrigins"] = [fold["origin"] for fold in folds]
        empty["foldCoverage"] = [{"origin": fold["origin"], **fold["horizonCounts"]} for fold in folds]
        return empty

    candidate_errors = {name: [] for name in MODEL_NAMES}
    candidate_errors_by_horizon = {
        bucket: {name: [] for name in MODEL_NAMES}
        for bucket in ("1-24h", "25-48h", "49-72h")
    }
    candidate_errors_by_regime = {
        regime: {name: [] for name in MODEL_NAMES}
        for regime in ("normal", "cold", "hot", "holiday")
    }
    candidate_metrics = {}
    for name in MODEL_NAMES:
        actuals, predictions = [], []
        for fold in folds:
            origin = parse_dt(fold["origin"])
            for key, actual in fold["actuals"].items():
                prediction = fold["predictions"][name].get(key)
                if prediction is None:
                    continue
                actuals.append(actual); predictions.append(prediction)
                candidate_errors[name].append(abs(actual - prediction))
                stamp = parse_dt(key)
                horizon = int((stamp - origin).total_seconds() // 3600) + 1
                bucket = "1-24h" if horizon <= 24 else ("25-48h" if horizon <= 48 else "49-72h")
                candidate_errors_by_horizon[bucket][name].append(abs(actual - prediction))
                regime = forecast_regime(stamp, lookup_weather(weather_map, stamp), holidays)
                candidate_errors_by_regime[regime][name].append(abs(actual - prediction))
        candidate_metrics[name] = metrics(actuals, predictions)

    long_weights = weighted_errors(candidate_errors)
    recent_folds = folds[-3:]
    recent_errors = {name: [] for name in MODEL_NAMES}
    older_errors = {name: [] for name in MODEL_NAMES}
    for fold_index, fold in enumerate(folds):
        target = recent_errors if fold_index >= len(folds) - len(recent_folds) else older_errors
        for name in MODEL_NAMES:
            for key, actual in fold["actuals"].items():
                prediction = fold["predictions"][name].get(key)
                if prediction is not None:
                    target[name].append(abs(actual - prediction))
    recent_mean = mean_or_none([v for values in recent_errors.values() for v in values])
    older_mean = mean_or_none([v for values in older_errors.values() for v in values])
    shift_ratio = recent_mean / older_mean if recent_mean is not None and older_mean and older_mean > 0 else 1.0
    shift_detected = len(folds) >= 5 and shift_ratio >= 1.15
    recent_share = 0.70 if shift_detected else (0.30 if len(folds) >= 4 else 0.0)
    recent_weights = weighted_errors(recent_errors)
    production_weights = {name: (1.0 - recent_share) * long_weights[name] + recent_share * recent_weights[name]
                          for name in MODEL_NAMES}
    weight_sum = sum(production_weights.values()) or 1.0
    production_weights = {name: value / weight_sum for name, value in production_weights.items()}

    weights_by_horizon = {}
    for bucket in ("1-24h", "25-48h", "49-72h"):
        long_horizon = weighted_errors(candidate_errors_by_horizon[bucket])
        short_errors = {name: [] for name in MODEL_NAMES}
        for fold in recent_folds:
            origin = parse_dt(fold["origin"])
            for key, actual in fold["actuals"].items():
                stamp = parse_dt(key)
                horizon = int((stamp - origin).total_seconds() // 3600) + 1
                target_bucket = "1-24h" if horizon <= 24 else ("25-48h" if horizon <= 48 else "49-72h")
                if target_bucket == bucket:
                    for name in MODEL_NAMES:
                        prediction = fold["predictions"][name].get(key)
                        if prediction is not None:
                            short_errors[name].append(abs(actual - prediction))
        short_horizon = weighted_errors(short_errors)
        blended = {name: (1.0 - recent_share) * long_horizon[name] + recent_share * short_horizon[name]
                   for name in MODEL_NAMES}
        total = sum(blended.values()) or 1.0
        weights_by_horizon[bucket] = {name: value / total for name, value in blended.items()}

    weights_by_regime = {
        regime: weighted_errors(errors)
        for regime, errors in candidate_errors_by_regime.items()
        if sum(len(values) for values in errors.values()) >= 48
    }

    # Strict forward meta-validation: for every scored fold, learn model,
    # horizon and regime weights only from earlier folds. Build interval widths
    # from previous out-of-fold ensemble residuals, then score their coverage on
    # the next unseen fold.
    actual_all, ensemble_all, baseline_all = [], [], []
    horizon_actual = {key: [] for key in ("1-24h", "25-48h", "49-72h")}
    horizon_pred = {key: [] for key in horizon_actual}
    oof_errors_by_horizon = {key: [] for key in horizon_actual}
    interval_coverage = {key: {"covered": 0, "count": 0, "radii": []} for key in horizon_actual}
    for fold_index, fold in enumerate(folds):
        prior_folds = folds[:fold_index]
        prior_errors_by_horizon = {
            bucket: {name: [] for name in MODEL_NAMES}
            for bucket in horizon_actual
        }
        prior_errors_by_regime = {
            regime: {name: [] for name in MODEL_NAMES}
            for regime in ("normal", "cold", "hot", "holiday")
        }
        prior_recent_by_horizon = {
            bucket: {name: [] for name in MODEL_NAMES}
            for bucket in horizon_actual
        }
        prior_older_by_horizon = {
            bucket: {name: [] for name in MODEL_NAMES}
            for bucket in horizon_actual
        }
        recent_origin_cut = max(0, len(prior_folds) - 3)
        for prior_index, prior in enumerate(prior_folds):
            prior_origin = parse_dt(prior["origin"])
            for key, actual in prior["actuals"].items():
                stamp = parse_dt(key)
                if not stamp or not prior_origin:
                    continue
                horizon = int((stamp - prior_origin).total_seconds() // 3600) + 1
                bucket = "1-24h" if horizon <= 24 else ("25-48h" if horizon <= 48 else "49-72h")
                regime = forecast_regime(stamp, lookup_weather(weather_map, stamp), holidays)
                target = prior_recent_by_horizon if prior_index >= recent_origin_cut else prior_older_by_horizon
                for name in MODEL_NAMES:
                    prediction = prior["predictions"][name].get(key)
                    if prediction is not None:
                        error = abs(actual - prediction)
                        prior_errors_by_horizon[bucket][name].append(error)
                        prior_errors_by_regime[regime][name].append(error)
                        target[bucket][name].append(error)

        origin = parse_dt(fold["origin"])
        fold_errors_by_horizon = {key: [] for key in horizon_actual}
        for key, actual in fold["actuals"].items():
            stamp = parse_dt(key)
            if not stamp or not origin:
                continue
            horizon = int((stamp - origin).total_seconds() // 3600) + 1
            bucket = "1-24h" if horizon <= 24 else ("25-48h" if horizon <= 48 else "49-72h")
            regime = forecast_regime(stamp, lookup_weather(weather_map, stamp), holidays)

            # Detect recent performance deterioration using only prior folds.
            recent_errors = [v for values in prior_recent_by_horizon.values()
                             for per_model in values.values() for v in per_model]
            older_errors = [v for values in prior_older_by_horizon.values()
                            for per_model in values.values() for v in per_model]
            recent_mean, older_mean = mean_or_none(recent_errors), mean_or_none(older_errors)
            shift_ratio_cf = recent_mean / older_mean if recent_mean is not None and older_mean and older_mean > 0 else 1.0
            short_share = 0.70 if len(prior_folds) >= 5 and shift_ratio_cf >= 1.15 else (
                0.30 if len(prior_folds) >= 4 else 0.0
            )

            long_weights_cf = weighted_errors(prior_errors_by_horizon[bucket])
            recent_weights_cf = weighted_errors(prior_recent_by_horizon[bucket])
            horizon_cf = {
                name: (1.0 - short_share) * long_weights_cf[name] + short_share * recent_weights_cf[name]
                for name in MODEL_NAMES
            }
            horizon_total = sum(horizon_cf.values()) or 1.0
            horizon_cf = {name: value / horizon_total for name, value in horizon_cf.items()}

            regime_samples = sum(len(values) for values in prior_errors_by_regime[regime].values())
            if regime_samples >= 48:
                regime_cf = weighted_errors(prior_errors_by_regime[regime])
                local_weights = {
                    name: 0.5 * horizon_cf[name] + 0.5 * regime_cf[name]
                    for name in MODEL_NAMES
                }
            else:
                local_weights = horizon_cf
            local_total = sum(local_weights.values()) or 1.0
            local_weights = {name: value / local_total for name, value in local_weights.items()}

            values = {name: fold["predictions"][name].get(key) for name in MODEL_NAMES}
            prediction = sum(local_weights[name] * values[name] for name in MODEL_NAMES if values[name] is not None)
            actual_all.append(actual); ensemble_all.append(prediction)
            baseline_all.append(values["calendar"] if values["calendar"] is not None else prediction)
            horizon_actual[bucket].append(actual); horizon_pred[bucket].append(prediction)
            fold_errors_by_horizon[bucket].append(abs(actual - prediction))

            # The interval for this fold is calibrated only from out-of-fold
            # residuals produced by folds strictly before this fold.
            radius = conformal_abs_quantile(oof_errors_by_horizon[bucket], 0.90)
            if radius is not None:
                interval_coverage[bucket]["covered"] += int(abs(actual - prediction) <= radius)
                interval_coverage[bucket]["count"] += 1
                interval_coverage[bucket]["radii"].append(radius)

        for bucket, errors in fold_errors_by_horizon.items():
            oof_errors_by_horizon[bucket].extend(errors)
    result = metrics(actual_all, ensemble_all)
    baseline = metrics(actual_all, baseline_all)
    interval_by_horizon = {
        key: {
            "targetCoverage": 0.90,
            "observedCoverage": round(
                interval_coverage[key]["covered"] / interval_coverage[key]["count"], 4
            ) if interval_coverage[key]["count"] else None,
            "samples": interval_coverage[key]["count"],
            "meanRadius": round(mean_or_none(interval_coverage[key]["radii"]), 3)
                if interval_coverage[key]["radii"] else None,
        }
        for key in interval_coverage
    }
    interval_total = sum(value["count"] for value in interval_coverage.values())
    interval_hits = sum(value["covered"] for value in interval_coverage.values())
    skill_vs_calendar = (
        (baseline["mae"] - result["mae"]) / baseline["mae"] * 100.0
        if baseline.get("mae") is not None and baseline["mae"] > 0 and result.get("mae") is not None
        else None
    )
    production_fallback = skill_vs_calendar is None or skill_vs_calendar < 0.0
    if production_fallback:
        # Never deploy a more complicated ensemble that loses to the
        # calendar-only baseline in strict out-of-fold evaluation.
        calendar_only = {name: (1.0 if name == "calendar" else 0.0) for name in MODEL_NAMES}
        production_weights = dict(calendar_only)
        weights_by_horizon = {bucket: dict(calendar_only) for bucket in horizon_actual}
        weights_by_regime = {regime: dict(calendar_only) for regime in weights_by_regime}
    result.update({
        "status": "validated", "reason": None, "folds": len(folds),
        "baselineMae": baseline["mae"], "baselineMetrics": baseline,
        "skillVsCalendarMaePercent": round(skill_vs_calendar, 3) if skill_vs_calendar is not None else None,
        "productionFallback": production_fallback,
        "productionFallbackReason": "ensemble-did-not-beat-calendar-baseline" if production_fallback else None,
        "historyCoverage": empty["historyCoverage"], "minimumFoldCount": 3,
        "foldCoverage": [{"origin": fold["origin"], **fold["horizonCounts"]} for fold in folds],
        "intervalCalibration": {
            "targetCoverage": 0.90,
            "observedCoverage": round(interval_hits / interval_total, 4) if interval_total else None,
            "samples": interval_total, "byHorizon": interval_by_horizon,
            "evaluation": "previous-fold-only residual quantiles",
        },
        "candidateMetrics": candidate_metrics, "ensembleWeights": production_weights,
        "recentWeights": recent_weights, "weightsByHorizon": weights_by_horizon,
        "weightsByRegime": weights_by_regime,
        "regimeSampleCounts": {regime: sum(len(values) for values in errors.values())
                               for regime, errors in candidate_errors_by_regime.items()},
        "distributionShiftDetected": shift_detected, "recentVsLongErrorRatio": round(shift_ratio, 3),
        "recentWeightShare": round(recent_share, 3),
        "bestModel": min(MODEL_NAMES, key=lambda name: candidate_metrics[name]["mae"]
                         if candidate_metrics[name]["mae"] is not None else float("inf")),
        "byHorizon": {key: metrics(horizon_actual[key], horizon_pred[key]) for key in horizon_actual},
        "foldOrigins": [fold["origin"] for fold in folds],
        "evaluation": "rolling-origin 72h · strictly forward cross-fitted adaptive weights",
        "intervalMethod": "90% finite-sample conformal absolute residual interval from rolling-origin forecasts",
    })
    return result

def future_weather_by_area(weather_payload: dict, area: str, now: datetime) -> dict[datetime, dict[str, float]]:
    regions = weather_payload.get("regions", []) if isinstance(weather_payload, dict) else []
    region = next((row for row in regions if isinstance(row, dict) and row.get("area") == area), None)
    if not region:
        return {}
    models = region.get("sources", {}).get("open_meteo", {}).get("models", {})
    if not isinstance(models, dict):
        return {}
    collected: dict[datetime, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
    for model in models.values():
        if not isinstance(model, dict) or model.get("status") != "ok":
            continue
        for row in model.get("hourly", []) if isinstance(model.get("hourly"), list) else []:
            if not isinstance(row, dict):
                continue
            stamp = parse_dt(row.get("time"))
            if stamp is None:
                continue
            stamp = stamp.replace(minute=0, second=0, microsecond=0)
            for field in WEATHER_FIELDS + ("precipitation_probability",):
                value = finite(row.get(field))
                if value is not None:
                    collected[stamp][field].append(value)
    result = {}
    for stamp, fields in collected.items():
        row = {field: float(statistics.median(values)) for field, values in fields.items() if values}
        row["weatherModels"] = len(fields.get("temperature_2m", []))
        row["weatherRanges"] = {
            field: {"min": min(values), "max": max(values), "spread": max(values) - min(values)}
            for field, values in fields.items() if len(values) >= 2
        }
        result[stamp] = row
    return result


def forecast_area(area: str, samples: list[dict], weather_history: dict[datetime, dict[str, float]],
                  weather_payload: dict, now: datetime) -> dict:
    if not samples:
        return {"area": area, "status": "partial", "history": [], "historyDays": 0,
                "historyHours": 0, "forecasts": [], "forecastHours": 0, "confidence": "low",
                "validation": {"status": "insufficient-history", "mae": None, "mape": None, "rmse": None, "samples": 0}}
    all_stamps = [parse_dt(row["time"]) for row in samples if parse_dt(row.get("time")) is not None]
    min_date, max_date = min(all_stamps).date(), max(all_stamps).date()
    holidays = holiday_calendar(min_date - timedelta(days=3), max_date + timedelta(days=5))
    validation = rolling_backtest(samples, weather_history, now)
    weights = validation.get("ensembleWeights") or dict(NEUTRAL_WEIGHTS)
    weights_by_horizon = validation.get("weightsByHorizon") or {}
    calendar_model, ridge_model, haida_model, demand_map = fit_candidates(samples, weather_history, holidays)
    start = now.replace(tzinfo=None, minute=0, second=0, microsecond=0) + timedelta(hours=1)
    weather_future = future_weather_by_area(weather_payload, area, now)
    prediction_weather = dict(weather_history)
    prediction_weather.update(weather_future)
    series_by_model = {name: dict(demand_map) for name in MODEL_NAMES}
    forecasts = []
    for step in range(FORECAST_HOURS):
        stamp = start + timedelta(hours=step)
        weather = weather_future.get(stamp)
        cal = calendar_predict(calendar_model, stamp, holidays)
        candidates = {
            "calendar": cal,
            "lag": lag_predict(series_by_model["lag"], stamp, cal),
            "ridge": ridge_predict(ridge_model, stamp, series_by_model["ridge"], prediction_weather, holidays, cal),
            "haida": haida_predict(haida_model, stamp, prediction_weather, holidays, cal),
        }
        horizon_key = "1-24h" if step < 24 else ("25-48h" if step < 48 else "49-72h")
        horizon_weights = weights_by_horizon.get(horizon_key, weights)
        regime = forecast_regime(stamp, weather, holidays)
        regime_weights = validation.get("weightsByRegime", {}).get(regime)
        if regime_weights:
            blended = {name: 0.5 * horizon_weights.get(name, 0.0) + 0.5 * regime_weights.get(name, 0.0)
                       for name in MODEL_NAMES}
            blend_total = sum(blended.values()) or 1.0
            step_weights = {name: value / blend_total for name, value in blended.items()}
        else:
            step_weights = horizon_weights
        prediction = sum(step_weights.get(name, 0.0) * candidates[name] for name in MODEL_NAMES)
        if not math.isfinite(prediction):
            prediction = cal
        prediction = max(0.0, prediction)
        for name in MODEL_NAMES:
            series_by_model[name][stamp] = max(0.0, candidates[name])
        horizon_metrics = validation.get("byHorizon", {}).get(horizon_key, {})
        error = finite(horizon_metrics.get("errorP90"))
        if error is None:
            error = max(prediction * 0.07, 10.0)
        else:
            error = max(error * (1.0 + step / 360.0), prediction * 0.015)
        weather_ranges = weather.get("weatherRanges", {}) if weather else {}
        weather_margin = 0.0
        for weather_field in ("temperature_2m", "relative_humidity_2m", "shortwave_radiation", "apparent_temperature"):
            limits = weather_ranges.get(weather_field)
            if not isinstance(limits, dict):
                continue
            for bound_name in ("min", "max"):
                shifted_weather = dict(weather)
                shifted_weather[weather_field] = limits[bound_name]
                shifted_candidates = {
                    "calendar": cal,
                    "lag": candidates["lag"],
                    "ridge": ridge_predict(ridge_model, stamp, series_by_model["ridge"], {**prediction_weather, stamp: shifted_weather}, holidays, cal),
                    "haida": haida_predict(haida_model, stamp, {**prediction_weather, stamp: shifted_weather}, holidays, cal),
                }
                shifted_prediction = sum(step_weights.get(name, 0.0) * shifted_candidates[name] for name in MODEL_NAMES)
                weather_margin = max(weather_margin, abs(shifted_prediction - prediction))
        error = max(error, weather_margin)
        forecasts.append({
            "time": stamp_text(stamp), "predictedDemand": round(prediction, 2),
            "lowerBound": round(max(0.0, prediction - error), 2), "upperBound": round(prediction + error, 2),
            "temperature": round(weather["temperature_2m"], 1) if weather and finite(weather.get("temperature_2m")) is not None else None,
            "relativeHumidity": round(weather["relative_humidity_2m"], 1) if weather and finite(weather.get("relative_humidity_2m")) is not None else None,
            "apparentTemperature": round(weather["apparent_temperature"], 1) if weather and finite(weather.get("apparent_temperature")) is not None else None,
            "precipitationProbability": finite(weather.get("precipitation_probability")) if weather else None,
            "precipitation": finite(weather.get("precipitation")) if weather else None,
            "windSpeed": finite(weather.get("wind_speed_10m")) if weather else None,
            "cloudCover": finite(weather.get("cloud_cover")) if weather else None,
            "shortwaveRadiation": finite(weather.get("shortwave_radiation")) if weather else None,
            "weatherModels": int(weather.get("weatherModels", 0)) if weather else 0,
            "weatherDisagreementC": round(float(weather_ranges.get("temperature_2m", {}).get("spread", 0.0)), 2),
            "conformalError90": round(error, 2),
            "modelCandidates": {name: round(value, 2) for name, value in candidates.items()},
            "modelWeights": step_weights,
            "modelRegime": regime,
        })
    peak = max(forecasts, key=lambda row: row["predictedDemand"])
    low = min(forecasts, key=lambda row: row["predictedDemand"])
    history_days = len({row["date"] for row in samples})
    weather_days = len({stamp.date() for stamp in weather_history})
    weather_training = sum(1 for row in samples if (stamp := parse_dt(row["time"])) in weather_history)
    mape, folds = finite(validation.get("mape")), int(validation.get("folds") or 0)
    baseline_skill = finite(validation.get("skillVsCalendarMaePercent"))
    if history_days >= 180 and folds >= 8 and mape is not None and mape < 3.5 and baseline_skill is not None and baseline_skill >= 0:
        confidence = "high"
    elif history_days >= 60 and folds >= 5 and mape is not None and mape < 5.0 and baseline_skill is not None and baseline_skill >= 0:
        confidence = "medium"
    else:
        confidence = "low"
    future_weather_count = sum(row["temperature"] is not None for row in forecasts)
    warnings = []
    if history_days < 90:
        warnings.append(f"需要履歴が{history_days}日分。季節性の学習には90日以上が目安")
    if validation.get("status") != "validated":
        reason = validation.get("reason") or "時系列検証に必要な履歴が不足"
        warnings.append(f"バックテスト未確定：{reason}")
    if future_weather_count < FORECAST_HOURS:
        warnings.append(f"気温予報が{future_weather_count}/{FORECAST_HOURS}時間分")
    if ridge_model is None:
        warnings.append("ラグ付き回帰の学習件数が不足し、回帰候補は暦・ラグ基準値へフォールバック")
    if haida_model.get("trainedHours", 0) < 24:
        warnings.append(f"論文準拠の時刻別回帰は{haida_model.get('trainedHours', 0)}/24時刻を学習。不足時刻はカレンダーモデルで補完")
    if validation.get("distributionShiftDetected"):
        warnings.append("直近検証誤差が長期平均より15%以上増加。短期データを重視して配分を調整")
    if validation.get("productionFallback"):
        warnings.append("アンサンブルが暦基準モデルを上回らず、実運用配分を暦基準モデルへ安全に戻しています")
    return {
        "area": area, "status": "ok", "lastActualTime": samples[-1]["time"],
        "lastActualDemand": samples[-1]["demand"],
        "history": [{"time": row["time"], "demand": row["demand"]} for row in samples[-48:]],
        "historyDays": history_days, "historyHours": len(samples), "weatherHistoryDays": weather_days,
        "weatherTrainingDays": len({parse_dt(row["time"]).date() for row in samples if parse_dt(row["time"]) in weather_history}),
        "weatherTrainingSamples": weather_training, "weatherCalibrated": weather_training >= 240,
        "heatingSensitivity": None, "coolingSensitivity": None, "trendAdjustmentPercent": 0.0,
        "validation": validation, "confidence": confidence, "modelWeights": weights,
        "bestModel": validation.get("bestModel"), "modelWeightsByHorizon": weights_by_horizon,
        "haidaTrendForm": haida_model.get("trendForm"),
        "haidaSelectionMetrics": haida_model.get("selectionMetrics", {}),
        "haidaTrainedHours": haida_model.get("trainedHours", 0),
        "ridgeTrainingSamples": ridge_model.get("trainingSamples", 0) if ridge_model else 0,
        "ridgeFeatureCount": ridge_model.get("featureCount", 0) if ridge_model else 0,
        "forecastHours": len(forecasts),
        "peak": peak, "minimum": low, "warning": " / ".join(warnings) or None, "forecasts": forecasts,
    }


def build_forecast(demand: dict[str, list[dict]], weather_maps: dict[str, dict[datetime, dict[str, float]]],
                   weather_payload: dict, weather_meta: dict, now: datetime) -> dict:
    outputs, national_by_time = [], defaultdict(list)
    for area in AREAS:
        output = forecast_area(area, demand.get(area, []), weather_maps.get(area, {}), weather_payload, now)
        outputs.append(output)
        for row in output.get("forecasts", []):
            national_by_time[row["time"]].append(row["predictedDemand"])
    national = [{"time": key, "predictedDemand": round(sum(values), 2), "areaCount": len(values)}
                for key, values in sorted(national_by_time.items()) if len(values) == len(AREAS)]
    all_forecasts = [row for area in outputs for row in area.get("forecasts", [])]
    return {
        "schemaVersion": 1, "generatedAt": now.isoformat(timespec="seconds"), "unit": "万kW",
        "forecastStart": all_forecasts[0]["time"] if all_forecasts else None,
        "forecastEnd": all_forecasts[-1]["time"] if all_forecasts else None,
        "horizonHours": FORECAST_HOURS, "areas": outputs,
        "areaStatus": [{"area": row["area"], "status": row["status"], "historyDays": row["historyDays"],
                        "historyHours": row["historyHours"], "weatherCalibrated": row["weatherCalibrated"],
                        "forecastHours": row["forecastHours"], "warning": row["warning"]} for row in outputs],
        "national": national,
        "summary": {
            "areaCount": len(outputs), "availableAreaCount": sum(row["forecastHours"] == FORECAST_HOURS for row in outputs),
            "weatherCalibratedAreaCount": sum(row["weatherCalibrated"] for row in outputs),
            "totalForecastPoints": len(all_forecasts), "nationalForecastPoints": len(national),
            "historyWeatherSource": weather_meta.get("source"),
            "historyWeatherRange": {"start": weather_meta.get("rangeStart"), "end": weather_meta.get("rangeEnd")},
            "historyWeatherUpdatedAt": weather_meta.get("updatedAt"), "demandHistoryRetentionDays": DEMAND_RETENTION_DAYS,
            "demandHistorySources": {
                source: sum(1 for rows in demand.values() for row in rows if row.get("source") == source)
                for source in ("OCCTO", "TSO/current archive", "raw fallback")
            },
        },
        "model": {
            "name": "Haida hourly regression + adaptive calendar/lag/ridge ensemble",
            "description": "Four area-specific candidates: calendar, lag-24/168/336, weather-aware ridge regression, and 24 independent Haida-structured hourly regressions. Ridge features add explicit weekday/time bands, nonlinear heating/cooling thresholds, prior-24h/72h thermal memory, causal recent-load means and lag changes, plus time-of-day heating/cooling interactions. The Haida-style candidate estimates WE (nonlinear weather including prior-72h mean temperature), additive weekday DTW, annual TR, and multiplicative non-weekday DTH. It selects additive WE+DTW+TR then DTH versus multiplicative (WE+DTW)*TR*DTH by a chronological inner holdout. Weights adapt by forecast horizon, recent error shift and weather/day-type regime; long archives also use seasonal rolling-origin folds.",
            "methodReferences": [
                {"author": "Takeshi Haida", "year": 2009, "title": "Study on Daily Electric Load Curve Forecasting Method based on Regression Type Hourly Load Modeling with Yearly Load Trends, Day-types and Insolations", "doi": "10.1541/ieejpes.129.1477"},
                {"year": 2025, "title": "Load forecasting under distribution shift: An online quantile ensembling approach", "doi": "10.1016/j.apenergy.2025.126812"},
                {"year": 2026, "title": "Short-Term Electricity Demand Forecasting: A Comparative Evaluation of Models Based on Performance Criteria and Future Research Directions", "doi": "10.3390/pr14142265"},
                {"year": 2026, "title": "Short-Term Load Forecasting in Smart Distribution Networks: A Systematic Review of Data Analytics, Clustering Techniques, and Forecasting Models", "doi": "10.3390/en19194571"}
            ],
            "candidates": list(MODEL_NAMES),
            "haidaEquationForms": {
                "additive": "P_h = (WE_h + DTW_h + TR_h) × DTH_h",
                "multiplicative": "P_h = (WE_h + DTW_h) × TR_h × DTH_h",
            },
            "haidaWeatherFeatures": ["hourly temperature polynomial/Gaussian response", "relative humidity", "insolation polynomial/Gaussian response", "preceding 72-hour mean temperature"],
            "weatherVariables": list(WEATHER_FIELDS),
            "historicalWeatherSource": "Open-Meteo Historical Weather API · ERA5 hourly reanalysis",
            "forecastWeatherSource": "Open-Meteo hourly model median per available model",
            "validation": "rolling-origin 72h with strictly forward meta-weight cross-fitting, horizon-specific adaptive weights and 90% finite-sample conformal residual intervals",
            "validationWeather": "ERA5 reanalysis; forecast-weather uncertainty is approximated at inference from weather-model spread",
            "limits": [
                "独自の参考予測であり、一般送配電事業者・OCCTOの公式需要予測ではありません。",
                "OCCTOの2016年4月以降の1時間需要実績を長期履歴として利用し、最近の公式エリア実績アーカイブと重なる時間は後者を優先します。",
                "OCCTOの過去データ取得が未完了・失敗した期間は欠損のまま扱い、需要値を推定して実績へ混ぜません。",
                "過去の気象はOpen-Meteo ERA5の取得可能な期間に依存し、需要と気象の両方が揃った時間だけが気象回帰の学習に有効です。",
                "降水・風・湿度・日射は候補特徴量として検証し、改善しない変数があればモデルの有効性が指標に反映されます。",
                "供給力・予備率・発電量の予測には使用しません。",
            ],
        },
    }


def self_test() -> None:
    global ROOT
    now = datetime(2026, 12, 26, 14, 30)
    start = now.replace(hour=0, minute=0) - timedelta(days=180)
    dates = holiday_calendar(start.date(), now.date() + timedelta(days=4))
    samples, series, weather = [], {}, {}
    stamp = start
    while stamp < now.replace(hour=0, minute=0):
        temp = 12 + 12 * math.sin(2 * math.pi * (stamp.timetuple().tm_yday - 110) / 365) + 5 * math.sin(2 * math.pi * (stamp.hour - 8) / 24)
        rh = 58 + 22 * math.sin(2 * math.pi * stamp.hour / 24)
        wx = {"temperature_2m": temp, "relative_humidity_2m": rh, "apparent_temperature": temp - 1.2,
              "precipitation": 0.2 if stamp.weekday() == 2 else 0, "wind_speed_10m": 3.0, "cloud_cover": 42.0,
              "shortwave_radiation": max(0, 500 * math.sin(math.pi * (stamp.hour - 6) / 12))}
        weather[stamp] = wx
        prev24, prev168 = series.get(stamp - timedelta(hours=24), 1000.0), series.get(stamp - timedelta(hours=168), 1000.0)
        demand = 1000 + 100 * math.sin(2 * math.pi * stamp.hour / 24) + 40 * math.sin(2 * math.pi * stamp.weekday() / 7)
        demand += max(0, 18 - temp) * 4 + max(0, temp - 24) * 5 + (35 if stamp.date() in dates else 0)
        demand += 0.14 * (prev24 - 1000) + 0.16 * (prev168 - 1000) + (12 if special_period(stamp) else 0)
        series[stamp] = demand
        samples.append({"time": stamp_text(stamp), "date": stamp.date().isoformat(), "demand": demand})
        stamp += timedelta(hours=1)
    holidays = holiday_calendar(start.date(), now.date() + timedelta(days=5))
    cal, ridge, haida, demand_map = fit_candidates(samples, weather, holidays)
    assert len(cal["hour"]) == 24 and ridge is not None
    assert ridge["featureCount"] > 60 and ridge["trainingSamples"] >= ridge["minimumSamples"]
    latest_stamp = parse_dt(samples[-1]["time"])
    causal_features = series_features(latest_stamp, demand_map, weather, holidays)
    with_future_value = dict(demand_map)
    with_future_value[latest_stamp + timedelta(hours=1)] = 99999.0
    assert causal_features == series_features(latest_stamp, with_future_value, weather, holidays)
    metric_check = metrics([100.0, 200.0], [110.0, 180.0])
    assert metric_check["wape"] == 10.0 and metric_check["bias"] == -5.0
    assert metric_check["smape"] is not None and metric_check["smape"] > 0
    assert haida["trainedHours"] == 24
    assert haida["trendForm"] in {"additive", "multiplicative"}
    assert set(haida["selectionMetrics"]) == {"additive", "multiplicative"}

    # A short-history regime must fall back instead of fitting 19 weather terms
    # on eight samples per hour; an abrupt holdout level shift also proves the
    # model selector uses a training-only baseline, not the held-out actual.
    short_samples, short_weather = [], {}
    short_start = datetime(2026, 10, 1)
    for index in range(24 * 10):
        short_stamp = short_start + timedelta(hours=index)
        actual = (400.0 if index >= 24 * 8 else 100.0) + short_stamp.hour
        short_samples.append({"time": stamp_text(short_stamp), "date": short_stamp.date().isoformat(),
                              "demand": actual})
        short_weather[short_stamp] = {"temperature_2m": 16.0, "relative_humidity_2m": 55.0,
                                      "shortwave_radiation": 100.0}
    short_model = fit_haida_hourly(
        short_samples, short_weather,
        holiday_calendar(short_start.date(), (short_start + timedelta(days=10)).date())
    )
    assert short_model["trendForm"] == "untrained" and short_model["trainedHours"] == 0
    assert short_model["selectionMetrics"]["additive"] > 100.0
    assert short_model["selectionMetrics"]["multiplicative"] > 100.0

    predictions = predict_path(now.replace(hour=0) - timedelta(days=3), 72, weather, holidays, cal, ridge, haida, demand_map)
    assert all(len(predictions[name]) == 72 for name in MODEL_NAMES)
    validation = rolling_backtest(samples, weather, now)
    assert validation["status"] == "validated" and validation["folds"] >= 3
    assert validation["samples"] > 0 and validation["mape"] is not None
    assert validation["wape"] is not None and validation["bias"] is not None
    assert set(validation["ensembleWeights"]) == set(MODEL_NAMES)
    assert set(validation["weightsByHorizon"]) == {"1-24h", "25-48h", "49-72h"}
    assert abs(sum(validation["ensembleWeights"].values()) - 1.0) < 1e-6
    assert all(abs(sum(row.values()) - 1.0) < 1e-6 for row in validation["weightsByHorizon"].values())
    assert all("errorP90" in row for row in validation["byHorizon"].values())
    sparse_validation = rolling_backtest(samples[::24], weather, now)
    assert sparse_validation["status"] == "insufficient-history"
    assert sparse_validation["reason"] is not None
    assert validation["intervalCalibration"]["targetCoverage"] == 0.90
    assert validation["intervalCalibration"]["samples"] > 0
    assert validation["intervalCalibration"]["observedCoverage"] is not None
    assert validation["baselineMetrics"]["mae"] is not None
    assert validation["skillVsCalendarMaePercent"] is not None
    assert validation["minimumFoldCount"] == 3
    assert all(min(row[key] for key in ("1-24h", "25-48h", "49-72h")) >= 18
               for row in validation["foldCoverage"])
    assert all(abs(sum(row.values()) - 1.0) < 1e-6 for row in validation["weightsByRegime"].values())
    assert date(2026, 1, 1) in holiday_calendar(date(2026, 1, 1), date(2026, 1, 2))

    # OCCTO fills the long-history gap, while the recent detailed TSO archive
    # must win for overlapping hours.
    original_root = ROOT
    try:
        with tempfile.TemporaryDirectory() as temp:
            ROOT = Path(temp)
            occto_dir = ROOT / "occto_demand_history"
            current_dir = ROOT / "demand_history"
            write_gzip_json(occto_dir / "202001.json.gz", {
                "records": [
                    {"area": "東京", "time": "2020-01-01T00:00", "demand": 100.0},
                    {"area": "東京", "time": "2020-01-01T01:00", "demand": 105.0},
                ]
            })
            write_gzip_json(current_dir / "202001.json.gz", {
                "records": [
                    {"area": "東京", "time": "2020-01-01T00:00", "demand": 98.0},
                ]
            })
            loaded = load_demand_series(datetime(2026, 12, 26, 14, 30))
            by_time = {row["time"]: row for row in loaded["東京"]}
            assert by_time["2020-01-01T00:00"]["demand"] == 98.0
            assert by_time["2020-01-01T00:00"]["source"] == "TSO/current archive"
            assert by_time["2020-01-01T01:00"]["demand"] == 105.0
            assert by_time["2020-01-01T01:00"]["source"] == "OCCTO"
    finally:
        ROOT = original_root

    print(f"[OK] forecast engine self-test: {validation['folds']} folds / {validation['samples']} samples / MAPE {validation['mape']}%")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return 0
    now = now_jst()
    demand = load_demand_series(now)
    weather_payload = safe_json(ROOT / "weather.json", {})
    if not isinstance(weather_payload, dict):
        weather_payload = {}
    weather_maps = weather_archive_maps()
    weather_meta, weather_error = refresh_weather_history(weather_payload, demand, weather_maps, now)
    forecast = build_forecast(demand, weather_maps, weather_payload, weather_meta, now)
    if weather_error:
        forecast["weatherHistoryWarning"] = weather_error
        print(f"[WARN] weather history: {weather_error}")
    write_json(ROOT / "demand_forecast.json", forecast)
    print(f"[OK] demand forecast ensemble: {forecast['summary']['availableAreaCount']}/9 areas / "
          f"{forecast['summary']['totalForecastPoints']} hours / "
          f"weather calibrated {forecast['summary']['weatherCalibratedAreaCount']}/9 / "
          f"national {forecast['summary']['nationalForecastPoints']} hours")
    for row in forecast["areaStatus"]:
        if row["warning"]:
            print(f"[WARN] {row['area']}: {row['warning']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
