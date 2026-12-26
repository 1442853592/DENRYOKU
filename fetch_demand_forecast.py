#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build a weather-assisted 72-hour hourly electricity-demand reference forecast."""
from __future__ import annotations

import argparse
import json
import math
import statistics
import sys
import tempfile
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from typing import Any

JST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parent
AREAS = ("北海道", "東北", "東京", "中部", "北陸", "関西", "中国", "四国", "九州")
FORECAST_HOURS = 72
HISTORY_DAYS = 45
WEATHER_HISTORY_DAYS = 35
WEATHER_HISTORY_DELAY_DAYS = 5
WEATHER_HISTORY_REFRESH_HOURS = 20
HEATING_BASE_C = 18.0
COOLING_BASE_C = 24.0
MAX_WEATHER_BETA = 80.0
UA = "POWER-GRID-MONITOR/1.0 (+https://github.com/1442853592/POWER-GRID-MONITOR/issues)"


def now_jst() -> datetime:
    return datetime.now(JST)


def load_json(path: Path, default: Any = None) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def write_json_atomic(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    body = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n"
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as handle:
        handle.write(body)
        temp_name = handle.name
    Path(temp_name).replace(path)


def finite(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def parse_local_datetime(value: Any) -> datetime | None:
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


def stamp_key(stamp: datetime) -> str:
    return stamp.strftime("%Y-%m-%dT%H:00")


def weekend(stamp: datetime) -> bool:
    return stamp.weekday() >= 5


def median(values: list[float], fallback: float | None = None) -> float | None:
    usable = [value for value in values if math.isfinite(value)]
    return float(statistics.median(usable)) if usable else fallback


def clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def load_power_hourly(now: datetime) -> dict[str, list[dict]]:
    """Merge rolling official data and monthly history; aggregate each area to hourly medians."""
    records_by_key: dict[tuple[str, str], dict] = {}
    sources = [ROOT / "data.json"] + sorted((ROOT / "power_history").glob("*.json"))
    cutoff = now.replace(tzinfo=None) - timedelta(days=HISTORY_DAYS)
    for path in sources:
        payload = load_json(path, {})
        rows = payload.get("records", []) if isinstance(payload, dict) else []
        for row in rows if isinstance(rows, list) else []:
            if not isinstance(row, dict) or row.get("area") not in AREAS:
                continue
            demand = finite(row.get("demand"))
            stamp = parse_local_datetime(row.get("ts"))
            if demand is None or demand <= 0 or stamp is None or stamp < cutoff or stamp > now.replace(tzinfo=None) + timedelta(hours=2):
                continue
            key = (row["area"], stamp.strftime("%Y-%m-%d %H:%M"))
            prior = records_by_key.get(key)
            if prior is None or str(row.get("fetchedAt") or "") >= str(prior.get("fetchedAt") or ""):
                records_by_key[key] = {**row, "_parsedStamp": stamp, "_demand": demand}

    buckets: dict[str, dict[datetime, list[float]]] = {area: defaultdict(list) for area in AREAS}
    for row in records_by_key.values():
        stamp = row["_parsedStamp"].replace(minute=0, second=0, microsecond=0)
        buckets[row["area"]][stamp].append(row["_demand"])

    result: dict[str, list[dict]] = {}
    for area in AREAS:
        hourly = []
        for stamp, values in sorted(buckets[area].items()):
            value = median(values)
            if value is None:
                continue
            hourly.append({
                "time": stamp.strftime("%Y-%m-%dT%H:%M"),
                "date": stamp.date().isoformat(),
                "hour": stamp.hour,
                "weekend": weekend(stamp),
                "demand": round(value, 3),
                "sourceSamples": len(values),
            })
        result[area] = hourly
    return result


def fetch_json(url: str, timeout: int = 90) -> Any:
    request = urllib.request.Request(url, headers={
        "User-Agent": UA,
        "Accept": "application/json",
    })
    with urllib.request.urlopen(request, timeout=timeout) as response:
        raw = response.read()
    return json.loads(raw.decode("utf-8-sig"))


def archive_response_rows(payload: Any) -> list[dict]:
    """Normalize Open-Meteo multi-coordinate response into one object per coordinate."""
    if isinstance(payload, list):
        return [item for item in payload if isinstance(item, dict)]
    if isinstance(payload, dict) and isinstance(payload.get("hourly"), dict):
        return [payload]
    raise ValueError("Open-Meteo historical response shape is invalid")


def refresh_weather_history(
    weather_payload: dict, power_hourly: dict[str, list[dict]], now: datetime
) -> tuple[dict, str | None]:
    """Cache 35 days of area temperatures from the Open-Meteo Historical Weather API."""
    path = ROOT / "weather_history.json"
    previous = load_json(path, {})
    previous = previous if isinstance(previous, dict) else {}
    previous_areas = previous.get("areas", {})
    previous_areas = previous_areas if isinstance(previous_areas, dict) else {}
    updated_at = parse_local_datetime(previous.get("updatedAt"))
    if updated_at and now.replace(tzinfo=None) - updated_at < timedelta(hours=WEATHER_HISTORY_REFRESH_HOURS):
        return previous, None

    regions = weather_payload.get("regions", []) if isinstance(weather_payload, dict) else []
    region_by_area = {
        row.get("area"): row for row in regions
        if isinstance(row, dict) and row.get("area") in AREAS
    }
    available = [
        (area, region_by_area[area])
        for area in AREAS
        if area in region_by_area
        and finite(region_by_area[area].get("latitude")) is not None
        and finite(region_by_area[area].get("longitude")) is not None
    ]
    if not available:
        return previous, "weather.json に9エリアの緯度経度がありません"

    sample_dates = [
        datetime.strptime(row["date"], "%Y-%m-%d").date()
        for area in AREAS for row in power_hourly.get(area, [])
        if row.get("date")
    ]
    if not sample_dates:
        return previous, "過去の需要実績がなく、気象学習履歴を作成できません"
    today = now.date()
    start_date = max(today - timedelta(days=WEATHER_HISTORY_DAYS), min(sample_dates))
    end_date = today - timedelta(days=WEATHER_HISTORY_DELAY_DAYS)
    if end_date < start_date:
        return previous, "需要実績と気象再解析の対象期間がまだ重なっていません"

    latitudes = ",".join(f"{float(region['latitude']):.5f}" for _, region in available)
    longitudes = ",".join(f"{float(region['longitude']):.5f}" for _, region in available)
    params = {
        "latitude": latitudes,
        "longitude": longitudes,
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "hourly": "temperature_2m",
        "timezone": "Asia/Tokyo",
        "temperature_unit": "celsius",
        "models": "era5_land",
        "cell_selection": "land",
    }
    url = "https://archive-api.open-meteo.com/v1/archive?" + urllib.parse.urlencode(params)
    try:
        payload = fetch_json(url)
        responses = archive_response_rows(payload)
        if len(responses) != len(available):
            raise ValueError(
                f"気象履歴の地点数が一致しません（要求{len(available)} / 応答{len(responses)}）"
            )
        merged = {
            area: {
                str(row.get("time")): finite(row.get("temperature"))
                for row in previous_areas.get(area, [])
                if isinstance(row, dict) and row.get("time") and finite(row.get("temperature")) is not None
            }
            for area in AREAS
        }
        for (area, _region), response in zip(available, responses):
            hourly = response.get("hourly", {})
            times = hourly.get("time", []) if isinstance(hourly, dict) else []
            temps = hourly.get("temperature_2m", []) if isinstance(hourly, dict) else []
            if not isinstance(times, list) or not isinstance(temps, list):
                continue
            for moment, temperature in zip(times, temps):
                value = finite(temperature)
                if isinstance(moment, str) and value is not None:
                    merged[area][moment[:16]] = value

        floor_date = (today - timedelta(days=WEATHER_HISTORY_DAYS)).isoformat()
        areas = {
            area: [
                {"time": moment, "temperature": round(value, 2)}
                for moment, value in sorted(merged.get(area, {}).items())
                if moment[:10] >= floor_date
            ]
            for area in AREAS
        }
        result = {
            "schemaVersion": 1,
            "source": "Open-Meteo Historical Weather API · ERA5-Land",
            "updatedAt": now.isoformat(timespec="seconds"),
            "rangeStart": start_date.isoformat(),
            "rangeEnd": end_date.isoformat(),
            "timezone": "Asia/Tokyo",
            "areas": areas,
        }
        write_json_atomic(path, result)
        return result, None
    except Exception as exc:
        error = f"{type(exc).__name__}: {exc}"
        return previous, error


def historical_temperature_map(payload: dict) -> dict[str, dict[str, float]]:
    areas = payload.get("areas", {}) if isinstance(payload, dict) else {}
    result: dict[str, dict[str, float]] = {}
    for area in AREAS:
        result[area] = {}
        rows = areas.get(area, []) if isinstance(areas, dict) else []
        for row in rows if isinstance(rows, list) else []:
            if not isinstance(row, dict) or not row.get("time"):
                continue
            value = finite(row.get("temperature"))
            if value is not None:
                result[area][str(row["time"])[:16]] = value
    return result


def future_temperature_map(weather_payload: dict, area: str, now: datetime) -> dict[str, dict]:
    regions = weather_payload.get("regions", []) if isinstance(weather_payload, dict) else []
    region = next((row for row in regions if isinstance(row, dict) and row.get("area") == area), None)
    if not region:
        return {}
    models = region.get("sources", {}).get("open_meteo", {}).get("models", {})
    if not isinstance(models, dict):
        return {}
    collected: dict[str, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
    for model in models.values():
        if not isinstance(model, dict) or model.get("status") != "ok":
            continue
        rows = model.get("hourly", [])
        if not isinstance(rows, list):
            continue
        for row in rows:
            if not isinstance(row, dict) or not row.get("time"):
                continue
            stamp = parse_local_datetime(row.get("time"))
            if stamp is None or stamp <= now.replace(tzinfo=None):
                continue
            key = stamp.strftime("%Y-%m-%dT%H:%M")
            for field in ("temperature_2m", "precipitation_probability", "precipitation", "wind_speed_10m", "cloud_cover", "shortwave_radiation", "weather_code"):
                value = finite(row.get(field))
                if value is not None:
                    collected[key][field].append(value)
    result = {}
    for key, fields in sorted(collected.items()):
        result[key] = {
            field: round(float(statistics.median(values)), 2)
            for field, values in fields.items() if values
        }
        result[key]["weatherModels"] = len(fields.get("temperature_2m", []))
    return result


def degree_features(temperature: float) -> tuple[float, float]:
    return max(0.0, HEATING_BASE_C - temperature), max(0.0, temperature - COOLING_BASE_C)


def slot_key(stamp: datetime) -> str:
    return f"{stamp.hour}|{1 if weekend(stamp) else 0}"


def fit_model(samples: list[dict], weather_map: dict[str, float]) -> dict:
    """Fit a robust hour/weekend profile and ridge-regularized heating/cooling sensitivity."""
    by_slot: dict[str, list[float]] = defaultdict(list)
    by_hour: dict[str, list[float]] = defaultdict(list)
    for sample in samples:
        stamp = datetime.fromisoformat(sample["time"])
        by_slot[slot_key(stamp)].append(float(sample["demand"]))
        by_hour[str(stamp.hour)].append(float(sample["demand"]))

    profile = {key: round(float(statistics.median(values)), 4) for key, values in by_slot.items()}
    hour_profile = {key: round(float(statistics.median(values)), 4) for key, values in by_hour.items()}
    overall = median([float(row["demand"]) for row in samples], 0.0) or 0.0

    matched = []
    weather_heat_by_slot: dict[str, list[float]] = defaultdict(list)
    weather_cool_by_slot: dict[str, list[float]] = defaultdict(list)
    for sample in samples:
        temperature = weather_map.get(sample["time"])
        if temperature is None:
            continue
        stamp = datetime.fromisoformat(sample["time"])
        heat, cool = degree_features(temperature)
        key = slot_key(stamp)
        weather_heat_by_slot[key].append(heat)
        weather_cool_by_slot[key].append(cool)
        matched.append((sample, temperature, heat, cool, key))

    heat_reference = {
        key: float(statistics.median(values)) for key, values in weather_heat_by_slot.items()
    }
    cool_reference = {
        key: float(statistics.median(values)) for key, values in weather_cool_by_slot.items()
    }
    sums = {"hh": 0.0, "hc": 0.0, "cc": 0.0, "hy": 0.0, "cy": 0.0}
    for sample, _temperature, heat, cool, key in matched:
        baseline = profile.get(key, hour_profile.get(str(datetime.fromisoformat(sample["time"]).hour), overall))
        dh = heat - heat_reference.get(key, heat)
        dc = cool - cool_reference.get(key, cool)
        residual = float(sample["demand"]) - baseline
        sums["hh"] += dh * dh
        sums["hc"] += dh * dc
        sums["cc"] += dc * dc
        sums["hy"] += dh * residual
        sums["cy"] += dc * residual

    calibrated = len(matched) >= 72 and len({sample["date"] for sample, *_ in matched}) >= 4
    beta_heat = 0.0
    beta_cool = 0.0
    if calibrated:
        ridge = max(2.0, len(matched) * 0.025)
        aa = sums["hh"] + ridge
        bb = sums["hc"]
        dd = sums["cc"] + ridge
        det = aa * dd - bb * bb
        if det > 1e-9:
            beta_heat = clamp((sums["hy"] * dd - sums["cy"] * bb) / det, 0.0, MAX_WEATHER_BETA)
            beta_cool = clamp((sums["cy"] * aa - sums["hy"] * bb) / det, 0.0, MAX_WEATHER_BETA)

    return {
        "profile": profile,
        "hourProfile": hour_profile,
        "overall": round(overall, 4),
        "heatReference": heat_reference,
        "coolReference": cool_reference,
        "heatingBeta": round(beta_heat, 4),
        "coolingBeta": round(beta_cool, 4),
        "weatherCalibrated": calibrated,
        "weatherTrainingSamples": len(matched),
        "weatherTrainingDays": len({sample["date"] for sample, *_ in matched}),
    }


def predict_with_model(model: dict, stamp: datetime, temperature: float | None, trend_factor: float = 1.0) -> dict:
    key = slot_key(stamp)
    baseline = float(model["profile"].get(key, model["hourProfile"].get(str(stamp.hour), model["overall"])))
    adjustment = 0.0
    if temperature is not None and model.get("weatherCalibrated"):
        heat, cool = degree_features(temperature)
        heat_delta = heat - float(model["heatReference"].get(key, heat))
        cool_delta = cool - float(model["coolReference"].get(key, cool))
        adjustment = (
            float(model["heatingBeta"]) * heat_delta
            + float(model["coolingBeta"]) * cool_delta
        )
    trend_adjustment = baseline * (trend_factor - 1.0)
    demand = max(0.0, baseline + adjustment + trend_adjustment)
    return {
        "predictedDemand": round(demand, 2),
        "profileDemand": round(baseline, 2),
        "weatherAdjustment": round(adjustment, 2),
        "trendAdjustment": round(trend_adjustment, 2),
    }


def calculate_trend_factor(samples: list[dict], model: dict, now: datetime) -> float:
    recent_from = now.replace(tzinfo=None) - timedelta(hours=48)
    ratios = []
    for sample in samples:
        stamp = datetime.fromisoformat(sample["time"])
        if stamp < recent_from:
            continue
        key = slot_key(stamp)
        baseline = model["profile"].get(key, model["hourProfile"].get(str(stamp.hour), model["overall"]))
        if baseline > 0:
            ratios.append(float(sample["demand"]) / baseline)
    if len(ratios) < 8:
        return 1.0
    ratio = float(statistics.median(ratios))
    # Damp short-lived level changes and cap the effect so a transient spike is not extrapolated.
    return round(clamp(1.0 + (ratio - 1.0) * 0.25, 0.98, 1.02), 5)


def validate_model(samples: list[dict], weather_map: dict[str, float]) -> dict:
    matched_days = sorted({
        sample["date"] for sample in samples if sample["time"] in weather_map
    })
    if len(matched_days) < 6:
        return {"status": "insufficient-history", "mae": None, "mape": None, "baselineMae": None, "samples": 0}

    holdout_days = set(matched_days[-2:])
    first_holdout_day = matched_days[-2]
    # Strict time-ordered holdout: never train on demand observations after the test dates.
    train = [sample for sample in samples if sample["date"] < first_holdout_day]
    test = [sample for sample in samples if sample["date"] in holdout_days and sample["time"] in weather_map]
    if len(train) < 72 or len(test) < 12:
        return {"status": "insufficient-history", "mae": None, "mape": None, "baselineMae": None, "samples": len(test)}

    model = fit_model(train, weather_map)
    if not model["profile"]:
        return {"status": "insufficient-history", "mae": None, "mape": None, "baselineMae": None, "samples": 0}
    errors = []
    baseline_errors = []
    percent_errors = []
    for sample in test:
        stamp = datetime.fromisoformat(sample["time"])
        temperature = weather_map.get(sample["time"])
        prediction = predict_with_model(model, stamp, temperature)["predictedDemand"]
        baseline = float(model["profile"].get(slot_key(stamp), model["hourProfile"].get(str(stamp.hour), model["overall"])))
        actual = float(sample["demand"])
        error = abs(actual - prediction)
        errors.append(error)
        baseline_errors.append(abs(actual - baseline))
        if actual > 0:
            percent_errors.append(error / actual * 100)
    return {
        "status": "validated",
        "mae": round(float(statistics.mean(errors)), 2) if errors else None,
        "mape": round(float(statistics.mean(percent_errors)), 2) if percent_errors else None,
        "baselineMae": round(float(statistics.mean(baseline_errors)), 2) if baseline_errors else None,
        "errorP80": round(percentile(errors, 0.8), 2) if errors else None,
        "samples": len(errors),
        "holdoutDays": sorted(holdout_days),
    }


def percentile(values: list[float], q: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    index = (len(ordered) - 1) * clamp(q, 0.0, 1.0)
    low = math.floor(index)
    high = math.ceil(index)
    if low == high:
        return float(ordered[low])
    return float(ordered[low] * (high - index) + ordered[high] * (index - low))


def build_forecast(
    power_hourly: dict[str, list[dict]],
    historical_weather: dict[str, dict[str, float]],
    weather_payload: dict,
    weather_history_meta: dict,
    now: datetime,
) -> dict:
    forecast_start = now.replace(tzinfo=None, minute=0, second=0, microsecond=0) + timedelta(hours=1)
    area_outputs = []
    status_rows = []
    national_by_time: dict[str, list[float]] = defaultdict(list)

    for area in AREAS:
        samples = power_hourly.get(area, [])
        temp_history = historical_weather.get(area, {})
        future_weather = future_temperature_map(weather_payload, area, now)
        model = fit_model(samples, temp_history)
        validation = validate_model(samples, temp_history)
        trend_factor = calculate_trend_factor(samples, model, now)
        forecasts = []
        for step in range(FORECAST_HOURS):
            stamp = forecast_start + timedelta(hours=step)
            key = stamp.strftime("%Y-%m-%dT%H:%M")
            weather = future_weather.get(key, {})
            temperature = finite(weather.get("temperature_2m"))
            predicted = predict_with_model(model, stamp, temperature, trend_factor)
            demand = predicted["predictedDemand"]
            error = finite(validation.get("errorP80"))
            if error is None:
                error = max(demand * 0.05, 8.0)
            else:
                error = max(error * (1.0 + step / 180.0), demand * 0.02)
            row = {
                "time": key,
                **predicted,
                "lowerBound": round(max(0.0, demand - error), 2),
                "upperBound": round(demand + error, 2),
                "temperature": round(temperature, 1) if temperature is not None else None,
                "precipitationProbability": finite(weather.get("precipitation_probability")),
                "precipitation": finite(weather.get("precipitation")),
                "windSpeed": finite(weather.get("wind_speed_10m")),
                "cloudCover": finite(weather.get("cloud_cover")),
                "weatherCode": finite(weather.get("weather_code")),
                "weatherModels": int(weather.get("weatherModels", 0)),
            }
            forecasts.append(row)
            national_by_time[key].append(demand)

        if samples:
            latest = samples[-1]
            last_actual_time = latest["time"]
            last_actual_demand = latest["demand"]
        else:
            last_actual_time = None
            last_actual_demand = None

        peak = max(forecasts, key=lambda row: row["predictedDemand"]) if forecasts else None
        low = min(forecasts, key=lambda row: row["predictedDemand"]) if forecasts else None
        days = len({sample["date"] for sample in samples})
        weather_hours = len(temp_history)
        future_weather_hours = sum(1 for row in forecasts if row["temperature"] is not None)
        status = "ok" if len(samples) >= 96 and len(forecasts) == FORECAST_HOURS else "partial"
        warning_parts = []
        if not model["weatherCalibrated"]:
            warning_parts.append("過去気温と需要の対応データが不足し、気温補正は未学習")
        if validation["status"] != "validated":
            warning_parts.append("予測誤差の検証用履歴が不足")
        if future_weather_hours < FORECAST_HOURS:
            warning_parts.append(f"気温予報が{future_weather_hours}/{FORECAST_HOURS}時間分")
        confidence = "low"
        mape = finite(validation.get("mape"))
        if days >= 30 and mape is not None and mape < 5.0:
            confidence = "medium"
        elif days >= 14 and mape is not None and mape < 8.0:
            confidence = "medium"

        area_outputs.append({
            "area": area,
            "status": status,
            "lastActualTime": last_actual_time,
            "lastActualDemand": last_actual_demand,
            "history": [
                {"time": sample["time"], "demand": sample["demand"]}
                for sample in samples[-48:]
            ],
            "historyDays": days,
            "historyHours": len(samples),
            "weatherHistoryHours": weather_hours,
            "weatherTrainingDays": model["weatherTrainingDays"],
            "weatherTrainingSamples": model["weatherTrainingSamples"],
            "weatherCalibrated": model["weatherCalibrated"],
            "heatingSensitivity": model["heatingBeta"],
            "coolingSensitivity": model["coolingBeta"],
            "trendAdjustmentPercent": round((trend_factor - 1.0) * 100, 2),
            "validation": validation,
            "confidence": confidence,
            "forecastHours": len(forecasts),
            "peak": peak,
            "minimum": low,
            "warning": " / ".join(warning_parts) or None,
            "forecasts": forecasts,
        })
        status_rows.append({
            "area": area,
            "status": status,
            "historyDays": days,
            "historyHours": len(samples),
            "weatherCalibrated": model["weatherCalibrated"],
            "forecastHours": len(forecasts),
            "warning": " / ".join(warning_parts) or None,
        })

    national = []
    for key, values in sorted(national_by_time.items()):
        if len(values) == len(AREAS):
            national.append({
                "time": key,
                "predictedDemand": round(sum(values), 2),
                "areaCount": len(values),
            })

    all_forecasts = [row for area in area_outputs for row in area["forecasts"]]
    return {
        "schemaVersion": 1,
        "generatedAt": now.isoformat(timespec="seconds"),
        "unit": "万kW",
        "forecastStart": forecast_start.strftime("%Y-%m-%dT%H:%M"),
        "forecastEnd": (forecast_start + timedelta(hours=FORECAST_HOURS - 1)).strftime("%Y-%m-%dT%H:%M"),
        "horizonHours": FORECAST_HOURS,
        "areas": area_outputs,
        "areaStatus": status_rows,
        "national": national,
        "summary": {
            "areaCount": len(area_outputs),
            "availableAreaCount": sum(1 for row in area_outputs if row["forecastHours"] == FORECAST_HOURS),
            "weatherCalibratedAreaCount": sum(1 for row in area_outputs if row["weatherCalibrated"]),
            "totalForecastPoints": len(all_forecasts),
            "nationalForecastPoints": len(national),
            "historyWeatherSource": weather_history_meta.get("source"),
            "historyWeatherRange": {
                "start": weather_history_meta.get("rangeStart"),
                "end": weather_history_meta.get("rangeEnd"),
            },
            "historyWeatherUpdatedAt": weather_history_meta.get("updatedAt"),
        },
        "model": {
            "name": "hour-of-day + weekday/weekend profile + temperature response + damped recent level",
            "description": "Hourly demand profile learned from observed power-demand records. Temperature sensitivity is fit from matched historical demand and ERA5-Land temperature; future temperatures use the median of available Open-Meteo forecast models.",
            "temperatureBasesC": {"heating": HEATING_BASE_C, "cooling": COOLING_BASE_C},
            "weatherForecastSource": "Open-Meteo multi-model hourly forecast median",
            "historicalWeatherSource": "Open-Meteo Historical Weather API · ERA5-Land",
            "limits": [
                "参考予測であり、一般送配電事業者・OCCTOの公式需要予測ではありません。",
                "曜日は平日・土日で分類し、祝日・大型連休の個別補正は未実装です。",
                "気温感応度は蓄積済みの同時刻需要・気温データから学習し、学習量が足りない場合は気温補正を適用しません。",
                "供給力・予備率・発電量の予測には使用しません。",
            ],
        },
    }


def run_self_test() -> None:
    fixed_now = datetime(2026, 12, 26, 14, 30)
    records = []
    weather = {}
    for day_offset in range(12):
        day = (fixed_now.date() - timedelta(days=12 - day_offset)).isoformat()
        for hour in range(24):
            stamp = f"{day}T{hour:02d}:00"
            temperature = 8.0 + 7.0 * math.sin((hour - 7) * math.pi / 12) + day_offset * 0.25
            heat, cool = degree_features(temperature)
            demand = 100.0 + 1.8 * hour + (8.0 if datetime.fromisoformat(stamp).weekday() < 5 else -5.0) + 2.2 * heat + 1.4 * cool
            records.append({
                "time": stamp, "date": day, "hour": hour,
                "weekend": datetime.fromisoformat(stamp).weekday() >= 5,
                "demand": demand, "sourceSamples": 2,
            })
            weather[stamp] = temperature
    model = fit_model(records, weather)
    assert len(model["profile"]) >= 24
    assert model["weatherCalibrated"] is True
    assert model["heatingBeta"] >= 0 and model["coolingBeta"] >= 0
    test_stamp = datetime(2026, 12, 26, 18, 0)
    prediction = predict_with_model(model, test_stamp, 2.0)
    assert 0 < prediction["predictedDemand"] < 500
    validation = validate_model(records, weather)
    assert validation["status"] == "validated" and validation["samples"] > 0

    multi = archive_response_rows([
        {"hourly": {"time": ["2026-12-20T00:00"], "temperature_2m": [2.5]}},
        {"hourly": {"time": ["2026-12-20T00:00"], "temperature_2m": [7.0]}},
    ])
    assert len(multi) == 2
    print("[OK] demand forecast self-test (hourly aggregation model, weather sensitivity, validation, multi-point weather response)")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        run_self_test()
        return 0

    now = now_jst()
    weather_payload = load_json(ROOT / "weather.json", {})
    if not isinstance(weather_payload, dict):
        weather_payload = {}
    power_hourly = load_power_hourly(now)
    weather_history, history_error = refresh_weather_history(weather_payload, power_hourly, now)
    historical_weather = historical_temperature_map(weather_history if isinstance(weather_history, dict) else {})
    history_meta = weather_history if isinstance(weather_history, dict) else {}
    forecast = build_forecast(power_hourly, historical_weather, weather_payload, history_meta, now)
    if history_error:
        forecast["weatherHistoryWarning"] = history_error
        print(f"[WARN] historical weather: {history_error}")
    write_json_atomic(ROOT / "demand_forecast.json", forecast)
    print(
        f"[OK] demand forecast: {forecast['summary']['availableAreaCount']}/9 areas / "
        f"{forecast['summary']['totalForecastPoints']} hourly points / "
        f"weather calibrated {forecast['summary']['weatherCalibratedAreaCount']}/9 / "
        f"national {forecast['summary']['nationalForecastPoints']} points"
    )
    for row in forecast["areaStatus"]:
        if row["warning"]:
            print(f"[WARN] {row['area']}: {row['warning']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
