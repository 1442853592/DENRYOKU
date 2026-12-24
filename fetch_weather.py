#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Fetch public weather feeds and optional contracted providers for POWER GRID MONITOR."""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

JST = ZoneInfo("Asia/Tokyo")
OUT = Path("weather.json")
UA = "POWER-GRID-MONITOR/1.0 (+https://github.com/1442853592/POWER-GRID-MONITOR/issues)"
AREAS = [
    {"area": "北海道", "city": "札幌", "lat": 43.0618, "lon": 141.3545, "jma": "016000"},
    {"area": "東北", "city": "仙台", "lat": 38.2682, "lon": 140.8694, "jma": "040000"},
    {"area": "東京", "city": "東京", "lat": 35.6812, "lon": 139.7671, "jma": "130000"},
    {"area": "中部", "city": "名古屋", "lat": 35.1815, "lon": 136.9066, "jma": "230000"},
    {"area": "北陸", "city": "金沢", "lat": 36.5613, "lon": 136.6562, "jma": "170000"},
    {"area": "関西", "city": "大阪", "lat": 34.6937, "lon": 135.5023, "jma": "270000"},
    {"area": "中国", "city": "広島", "lat": 34.3853, "lon": 132.4553, "jma": "340000"},
    {"area": "四国", "city": "高松", "lat": 34.3428, "lon": 134.0466, "jma": "370000"},
    {"area": "九州", "city": "福岡", "lat": 33.5902, "lon": 130.4017, "jma": "400000"},
    {"area": "沖縄", "city": "那覇", "lat": 26.2124, "lon": 127.6809, "jma": "471000"},
]
MODELS = {
    "jma_msm": ("JMA MSM（Open-Meteo経由）", "jma_seamless"),
    "ecmwf": ("ECMWF IFS", "ecmwf_ifs025"),
    "gfs": ("NOAA GFS", "ncep_gfs_seamless"),
    "icon": ("DWD ICON", "icon_seamless"),
}
PROVIDERS = {
    "jma": {
        "name": "気象庁", "kind": "official", "url": "https://www.jma.go.jp/bosai/forecast/",
        "intervalMinutes": 30, "note": "公式の地域予報・防災情報。警報・注意報は発表主体の情報を優先。"
    },
    "open_meteo": {
        "name": "Open-Meteo（複数数値予報モデル）", "kind": "model_aggregator",
        "url": "https://open-meteo.com/", "intervalMinutes": 60,
        "note": "JMA・ECMWF・NOAA/GFS・DWD/ICONのモデル出力。提供サイトは同一のため、4社の独立した予報サイトとして数えない。"
    },
    "met_no": {
        "name": "MET Norway", "kind": "national_meteorological_service",
        "url": "https://api.met.no/weatherapi/locationforecast/2.0/documentation",
        "intervalMinutes": 180, "note": "世界対応の公式予報API。日本地点の同一リクエストは3時間以上の間隔を確保。"
    },
    "weathernews": {
        "name": "ウェザーニュース WxTech", "kind": "commercial_api",
        "url": "https://wxtech.weathernews.com/products/data/api/",
        "intervalMinutes": 30, "note": "1kmメッシュ予報API。WEATHERNEWS_API_KEYが必要。"
    },
    "yahoo": {
        "name": "Yahoo!気象情報API", "kind": "developer_api",
        "url": "https://developer.yahoo.co.jp/webapi/map/openlocalplatform/v1/weather.html",
        "intervalMinutes": 10, "note": "Yahoo!公式の降水ナウキャストAPI。YAHOO_WEATHER_APP_IDが必要。天気全般の予報APIではない。"
    },
    "jwa": {
        "name": "日本気象協会 / tenki.jp", "kind": "contract_api",
        "url": "https://weather-jwa.jp/service/weather_api",
        "intervalMinutes": None, "note": "tenki.jpページの自動取得は禁止。日本気象協会のWeather Data API契約が必要。"
    },
}
HOURLY = [
    "temperature_2m", "relative_humidity_2m", "apparent_temperature",
    "precipitation_probability", "precipitation", "rain", "showers",
    "weather_code", "wind_speed_10m", "wind_direction_10m", "wind_gusts_10m",
    "cloud_cover", "cloud_cover_low", "cloud_cover_mid", "cloud_cover_high",
    "shortwave_radiation", "direct_radiation", "diffuse_radiation",
    "direct_normal_irradiance", "sunshine_duration", "is_day",
]
DAILY = [
    "weather_code", "temperature_2m_max", "temperature_2m_min",
    "precipitation_probability_max", "precipitation_sum",
    "wind_speed_10m_max", "wind_gusts_10m_max",
]
WEATHER_HOURLY_LIMIT = 168  # Seven full days for the interactive forecast card.


def now_jst() -> datetime:
    return datetime.now(timezone.utc).astimezone(JST)


def stamp(value: datetime | None = None) -> str:
    return (value or now_jst()).isoformat(timespec="seconds")


def parse_stamp(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        result = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        if result.tzinfo is None:
            result = result.replace(tzinfo=JST)
        return result.astimezone(JST)
    except (ValueError, TypeError):
        return None


def request_json(url: str, headers: dict | None = None, timeout: int = 22):
    request_headers = {"User-Agent": UA, "Accept": "application/json"}
    if headers:
        request_headers.update(headers)
    req = urllib.request.Request(url, headers=request_headers)
    with urllib.request.urlopen(req, timeout=timeout) as response:
        if response.status < 200 or response.status >= 300:
            raise RuntimeError(f"HTTP {response.status}")
        raw = response.read()
    if len(raw) > 8_000_000:
        raise RuntimeError("response too large")
    return json.loads(raw.decode("utf-8"))


def load_existing() -> dict:
    try:
        value = json.loads(OUT.read_text(encoding="utf-8"))
        if value.get("schemaVersion") == 1 and isinstance(value.get("regions"), list):
            return value
    except (OSError, ValueError, AttributeError):
        pass
    return {"schemaVersion": 1, "regions": [], "providers": {}}


def due(last: str | None, minutes: int) -> bool:
    parsed = parse_stamp(last)
    return parsed is None or now_jst() - parsed >= timedelta(minutes=minutes)


def finite(value):
    if value in (None, "") or isinstance(value, bool):
        return None
    try:
        number = float(value)
        return number if math.isfinite(number) else None
    except (ValueError, TypeError):
        return None


def as_list(value):
    return value if isinstance(value, list) else []


JMA_AREA_SELECTION = {
    # Regional forecast area + representative observation station for each site.
    "北海道": ("石狩地方", "札幌"),
    "東北": ("東部", "仙台"),
    "東京": ("東京地方", "東京"),
    "中部": ("西部", "名古屋"),
    "北陸": ("加賀", "金沢"),
    "関西": ("大阪府", "大阪"),
    "中国": ("南部", "広島"),
    "四国": ("香川県", "高松"),
    "九州": ("福岡地方", "福岡"),
    "沖縄": ("本島中南部", "那覇"),
}


def choose_jma_area(areas, preferred_name=None):
    candidates = [area for area in as_list(areas) if isinstance(area, dict)]
    if not candidates:
        return None
    if preferred_name:
        for area in candidates:
            name = str((area.get("area") or {}).get("name") or "")
            if name == preferred_name:
                return area
    return candidates[0]


def parse_jma(payload, preferred_weather_area=None, preferred_temperature_area=None) -> dict:
    documents = as_list(payload)
    if not documents:
        raise ValueError("気象庁の予報JSONが空です")
    document = documents[0] if isinstance(documents[0], dict) else {}
    series = as_list(document.get("timeSeries"))
    result = {
        "status": "ok",
        "publishedAt": document.get("reportDatetime"),
        "office": document.get("publishingOffice", "気象庁"),
        "daily": [],
        "warning": None,
    }
    by_date = {}
    for item in series:
        if not isinstance(item, dict):
            continue
        times = as_list(item.get("timeDefines"))
        available_areas = as_list(item.get("areas"))
        is_temperature_series = any(
            isinstance(area, dict) and any(key in area for key in ("temps", "tempsMin", "tempsMax"))
            for area in available_areas
        )
        selected_area = choose_jma_area(
            available_areas,
            preferred_temperature_area if is_temperature_series else preferred_weather_area,
        )
        if not isinstance(selected_area, dict):
            continue
        for area in [selected_area]:
            area_name = (area.get("area") or {}).get("name", "")
            if any(key in area for key in ("weatherCodes", "weathers")):
                for index, moment in enumerate(times):
                    date = str(moment)[:10]
                    row = by_date.setdefault(date, {"date": date})
                    codes, weathers = as_list(area.get("weatherCodes")), as_list(area.get("weathers"))
                    winds, waves = as_list(area.get("winds")), as_list(area.get("waves"))
                    row["weatherCode"] = codes[index] if index < len(codes) else None
                    row["weather"] = weathers[index] if index < len(weathers) else None
                    row["wind"] = winds[index] if index < len(winds) else None
                    row["wave"] = waves[index] if index < len(waves) else None
                    row["jmaArea"] = area_name
            if "pops" in area:
                for index, moment in enumerate(times):
                    date = str(moment)[:10]
                    row = by_date.setdefault(date, {"date": date})
                    values = as_list(area.get("pops"))
                    value = finite(values[index]) if index < len(values) else None
                    if value is not None:
                        previous = finite(row.get("pop"))
                        row["pop"] = max(previous, value) if previous is not None else value
            for min_key, max_key in (("tempsMin", "tempsMax"), ("temps", "temps")):
                if min_key in area or max_key in area:
                    mins, maxs = as_list(area.get(min_key)), as_list(area.get(max_key))
                    vals = as_list(area.get("temps")) if min_key == "temps" else []
                    for index, moment in enumerate(times):
                        date = str(moment)[:10]
                        row = by_date.setdefault(date, {"date": date})
                        if mins and index < len(mins):
                            row["minTemp"] = finite(mins[index])
                        if maxs and index < len(maxs):
                            row["maxTemp"] = finite(maxs[index])
                        if vals and index < len(vals):
                            row["temperature"] = finite(vals[index])
    result["daily"] = [by_date[key] for key in sorted(by_date)][:7]
    if result["daily"]:
        result["weatherArea"] = next((row.get("jmaArea") for row in result["daily"] if row.get("jmaArea")), "")
    return result


def parse_jma_warning(payload) -> dict:
    if not isinstance(payload, dict):
        raise ValueError("警報JSONの形式が不正です")
    active = []
    for area_type in as_list(payload.get("areaTypes")):
        for area in as_list((area_type or {}).get("areas")):
            for warning in as_list((area or {}).get("warnings")):
                status = str((warning or {}).get("status") or "")
                code = str((warning or {}).get("code") or "")
                if code and status not in ("解除", "発表警報・注意報はなし"):
                    active.append({"code": code, "status": status})
    return {
        "publishedAt": payload.get("reportDatetime"),
        "headline": str(payload.get("headlineText") or "")[:700],
        "activeCount": len(active),
        "items": active[:30],
        "scope": "予報区・管内全体。選択地点と完全一致する警戒情報とは限りません。",
    }


def parse_open_meteo(payload) -> dict:
    current = payload.get("current") if isinstance(payload, dict) else {}
    hourly = payload.get("hourly") if isinstance(payload, dict) else {}
    daily = payload.get("daily") if isinstance(payload, dict) else {}
    current = current if isinstance(current, dict) else {}
    hourly = hourly if isinstance(hourly, dict) else {}
    daily = daily if isinstance(daily, dict) else {}
    current_keys = (
        "temperature_2m", "relative_humidity_2m", "apparent_temperature",
        "precipitation", "rain", "weather_code", "wind_speed_10m",
        "wind_direction_10m", "wind_gusts_10m", "cloud_cover", "shortwave_radiation",
    )
    current_out = {key: current.get(key) for key in current_keys if key in current}
    hours = []
    times = as_list(hourly.get("time"))
    for index, moment in enumerate(times[:WEATHER_HOURLY_LIMIT]):
        row = {"time": moment}
        for key in HOURLY:
            values = as_list(hourly.get(key))
            if index < len(values):
                row[key] = values[index]
        hours.append(row)
    days = []
    dates = as_list(daily.get("time"))
    for index, date in enumerate(dates[:7]):
        row = {"date": date}
        for key in DAILY:
            values = as_list(daily.get(key))
            if index < len(values):
                row[key] = values[index]
        days.append(row)
    return {
        "status": "ok",
        "modelRunAt": payload.get("generationtime_ms"),
        "timezone": payload.get("timezone"),
        "current": current_out,
        "hourly": hours,
        "daily": days,
    }


def parse_met_no(payload) -> dict:
    properties = payload.get("properties", {}) if isinstance(payload, dict) else {}
    points = as_list(properties.get("timeseries"))
    if not points:
        raise ValueError("MET Norway予報データが空です")
    hourly = []
    for point in points[:12]:
        data = point.get("data", {})
        instant = ((data.get("instant") or {}).get("details") or {})
        next_hour = data.get("next_1_hours") or data.get("next_6_hours") or {}
        details = next_hour.get("details") or {}
        summary = next_hour.get("summary") or {}
        hourly.append({
            "time": point.get("time"),
            "temperature_2m": instant.get("air_temperature"),
            "relative_humidity_2m": instant.get("relative_humidity"),
            "wind_speed_10m": instant.get("wind_speed"),
            "wind_direction_10m": instant.get("wind_from_direction"),
            "precipitation": details.get("precipitation_amount"),
            "precipitation_probability": details.get("probability_of_precipitation"),
            "symbol": summary.get("symbol_code"),
        })
    first = hourly[0] if hourly else {}
    return {"status": "ok", "current": first, "hourly": hourly}


def parse_weathernews(payload) -> dict:
    rows = as_list((payload or {}).get("wxdata"))
    if not rows:
        raise ValueError("WxTech wxdataが空です")
    row = rows[0]
    short = as_list(row.get("srf"))
    medium = as_list(row.get("mrf"))
    def clean(item):
        return {
            "time": item.get("date"),
            "temperature": finite(item.get("temp")),
            "feelsLike": finite(item.get("feeltmp")),
            "humidity": finite(item.get("rhum")),
            "precipitation": finite(item.get("prec")),
            "weatherCode": item.get("wx"),
            "windSpeed": finite(item.get("wndspd")),
            "windDirection": item.get("wnddir"),
        }
    def clean_day(item):
        return {
            "date": str(item.get("date") or "")[:10],
            "weatherCode": item.get("wx"),
            "minTemp": finite(item.get("mintemp")),
            "maxTemp": finite(item.get("maxtemp")),
            "pop": finite(item.get("pop")),
        }
    return {
        "status": "ok",
        "current": clean(short[0]) if short else {},
        "hourly": [clean(item) for item in short[:24]],
        "daily": [clean_day(item) for item in medium[:10]],
    }


def parse_yahoo(payload) -> dict:
    ydf = payload.get("YDF", {}) if isinstance(payload, dict) else {}
    result_info = ydf.get("ResultInfo", {})
    if str(result_info.get("Status", "")) not in ("200", "None", ""):
        raise ValueError("Yahoo API status " + str(result_info.get("Status")))
    features = ydf.get("Feature", [])
    if isinstance(features, dict):
        features = [features]
    if not features:
        raise ValueError("Yahoo APIに地点データがありません")
    parsed = []
    for feature in as_list(features):
        prop = feature.get("Property", {}) or {}
        weather_list = prop.get("WeatherList", {}) or {}
        weather = weather_list.get("Weather", [])
        if isinstance(weather, dict):
            weather = [weather]
        parsed.append({
            "coordinates": (feature.get("Geometry") or {}).get("Coordinates"),
            "weatherAreaCode": prop.get("WeatherAreaCode"),
            "name": feature.get("Name"),
            "items": [{
                "type": item.get("Type"),
                "time": item.get("Date"),
                "rainfall": finite(item.get("Rainfall")),
            } for item in as_list(weather)[:20]],
        })
    return {"status": "ok", "locations": parsed}


def region_map(payload: dict) -> dict[str, dict]:
    rows = payload.get("regions") if isinstance(payload.get("regions"), list) else []
    return {str(row.get("area")): row for row in rows if isinstance(row, dict) and row.get("area")}


def ensure_region(payload: dict, config: dict) -> dict:
    regions = region_map(payload)
    region = regions.get(config["area"])
    if not region:
        region = {
            "area": config["area"], "city": config["city"],
            "latitude": config["lat"], "longitude": config["lon"], "sources": {},
        }
        payload.setdefault("regions", []).append(region)
    region.setdefault("sources", {})
    return region


def should_refresh(provider: dict, ttl: int) -> bool:
    return due(provider.get("checkedAt") or provider.get("lastAttemptAt"), ttl)


def update_provider(payload: dict, key: str, status: str, checked_at: str, updated_at=None, error=None):
    item = payload["providers"].setdefault(key, {})
    item.update({
        "id": key,
        "name": PROVIDERS[key]["name"],
        "kind": PROVIDERS[key]["kind"],
        "url": PROVIDERS[key]["url"],
        "status": status,
        "checkedAt": checked_at,
        "sourceUpdatedAt": updated_at or item.get("sourceUpdatedAt"),
        "note": PROVIDERS[key]["note"],
    })
    if error:
        item["message"] = str(error)[:220]
    elif status == "ok":
        item.pop("message", None)


def fresh_or_stale(old: dict | None, new: dict, success_time: str, error: Exception):
    if old and old.get("status") in ("ok", "stale", "partial"):
        result = dict(old)
        result["status"] = "stale"
        result["lastError"] = str(error)[:180]
        result["lastAttemptAt"] = success_time
        return result
    return {"status": "error", "lastAttemptAt": success_time, "lastError": str(error)[:180]}


def fetch_jma(payload: dict, regions: dict[str, dict]):
    provider = payload["providers"].get("jma", {})
    # A parser version bump forces one refresh of old cached JMA area mappings.
    if provider.get("parserVersion") == 2 and not should_refresh(provider, 30):
        return
    checked = stamp()
    successes, errors, latest_publish = 0, [], None
    for config in AREAS:
        region = regions[config["area"]]
        old = region["sources"].get("jma", {})
        try:
            forecast_url = f"https://www.jma.go.jp/bosai/forecast/data/forecast/{config['jma']}.json"
            forecast = request_json(forecast_url)
            preferred_weather_area, preferred_temperature_area = JMA_AREA_SELECTION.get(
                config["area"], (None, config["city"])
            )
            parsed = parse_jma(
                forecast,
                preferred_weather_area=preferred_weather_area,
                preferred_temperature_area=preferred_temperature_area,
            )
            try:
                warning_url = f"https://www.jma.go.jp/bosai/warning/data/warning/{config['jma']}.json"
                parsed["warning"] = parse_jma_warning(request_json(warning_url))
            except Exception as warning_error:
                parsed["warning"] = {"status": "unavailable", "message": str(warning_error)[:160]}
            parsed["checkedAt"] = checked
            parsed["sourceUrl"] = forecast_url
            region["sources"]["jma"] = parsed
            successes += 1
            published = parsed.get("publishedAt")
            if published and (not latest_publish or published > latest_publish):
                latest_publish = published
        except Exception as error:
            errors.append(config["area"] + ": " + str(error))
            region["sources"]["jma"] = fresh_or_stale(old, {}, checked, error)
    status = "ok" if successes == len(AREAS) else "partial" if successes else "error"
    update_provider(payload, "jma", status, checked, latest_publish, "; ".join(errors) if errors else None)
    if successes:
        payload["providers"]["jma"]["parserVersion"] = 2


def fetch_open_meteo(payload: dict, regions: dict[str, dict]):
    provider = payload["providers"].get("open_meteo", {})
    if not should_refresh(provider, 60):
        return
    checked = stamp()
    latitudes = ",".join(str(item["lat"]) for item in AREAS)
    longitudes = ",".join(str(item["lon"]) for item in AREAS)
    params = {
        "latitude": latitudes,
        "longitude": longitudes,
        "current": "temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,rain,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,shortwave_radiation",
        "hourly": ",".join(HOURLY),
        "daily": ",".join(DAILY),
        "timezone": "Asia/Tokyo",
        "forecast_days": "7",
    }
    errors, successes = [], 0
    latest_run = None
    for model_id, (model_label, model_name) in MODELS.items():
        try:
            query = dict(params)
            query["models"] = model_name
            url = "https://api.open-meteo.com/v1/forecast?" + urllib.parse.urlencode(query)
            response = request_json(url, timeout=28)
            if isinstance(response, dict):
                responses = [response]
            elif isinstance(response, list):
                responses = response
            else:
                raise ValueError("Open-Meteo response format invalid")
            if len(responses) != len(AREAS):
                raise ValueError(f"Open-Meteo returned {len(responses)} locations, expected {len(AREAS)}")
            for index, config in enumerate(AREAS):
                region = regions[config["area"]]
                current = region["sources"].setdefault("open_meteo", {"models": {}})
                current.setdefault("models", {})
                parsed = parse_open_meteo(responses[index])
                parsed["modelId"] = model_id
                parsed["modelName"] = model_label
                parsed["checkedAt"] = checked
                current["models"][model_id] = parsed
                current["status"] = "ok"
                current["checkedAt"] = checked
                latest_run = checked
            successes += 1
        except Exception as error:
            errors.append(model_id + ": " + str(error))
    status = "ok" if successes == len(MODELS) else "partial" if successes else "error"
    update_provider(payload, "open_meteo", status, checked, latest_run, "; ".join(errors) if errors else None)


def fetch_met_no(payload: dict, regions: dict[str, dict]):
    provider = payload["providers"].get("met_no", {})
    if not should_refresh(provider, 180):
        return
    checked = stamp()
    errors, successes = [], 0
    for config in AREAS:
        region = regions[config["area"]]
        old = region["sources"].get("met_no", {})
        try:
            url = (
                "https://api.met.no/weatherapi/locationforecast/2.0/compact?"
                + urllib.parse.urlencode({"lat": config["lat"], "lon": config["lon"]})
            )
            payload_met = request_json(url, headers={"User-Agent": UA}, timeout=25)
            parsed = parse_met_no(payload_met)
            parsed["checkedAt"] = checked
            parsed["sourceUrl"] = url
            region["sources"]["met_no"] = parsed
            successes += 1
        except Exception as error:
            errors.append(config["area"] + ": " + str(error))
            region["sources"]["met_no"] = fresh_or_stale(old, {}, checked, error)
    status = "ok" if successes == len(AREAS) else "partial" if successes else "error"
    update_provider(payload, "met_no", status, checked, checked if successes else None, "; ".join(errors) if errors else None)


def fetch_weathernews(payload: dict, regions: dict[str, dict]):
    key = os.getenv("WEATHERNEWS_API_KEY", "").strip()
    provider = payload["providers"].get("weathernews", {})
    if not key:
        if provider.get("status") != "not_configured":
            update_provider(payload, "weathernews", "not_configured", stamp(), error="GitHub Actions Secret WEATHERNEWS_API_KEY を設定すると接続します。")
        return
    if not should_refresh(provider, 30):
        return
    checked = stamp()
    errors, successes = [], 0
    for config in AREAS:
        region = regions[config["area"]]
        old = region["sources"].get("weathernews", {})
        try:
            url = "https://wxtech.weathernews.com/api/v1/ss1wx?" + urllib.parse.urlencode({
                "lat": config["lat"], "lon": config["lon"]
            })
            parsed = parse_weathernews(request_json(url, headers={"X-API-Key": key}, timeout=25))
            parsed["checkedAt"] = checked
            parsed["sourceUrl"] = "https://wxtech.weathernews.com/products/data/api/"
            region["sources"]["weathernews"] = parsed
            successes += 1
        except Exception as error:
            errors.append(config["area"] + ": " + str(error))
            region["sources"]["weathernews"] = fresh_or_stale(old, {}, checked, error)
    status = "ok" if successes == len(AREAS) else "partial" if successes else "error"
    update_provider(payload, "weathernews", status, checked, checked if successes else None, "; ".join(errors) if errors else None)


def nearest_area(lon_lat: str) -> str | None:
    try:
        lon, lat = [float(value) for value in str(lon_lat).split(",")[:2]]
    except (ValueError, TypeError):
        return None
    return min(AREAS, key=lambda item: (item["lat"] - lat) ** 2 + (item["lon"] - lon) ** 2)["area"]


def fetch_yahoo(payload: dict, regions: dict[str, dict]):
    app_id = os.getenv("YAHOO_WEATHER_APP_ID", "").strip()
    provider = payload["providers"].get("yahoo", {})
    if not app_id:
        if provider.get("status") != "not_configured":
            update_provider(payload, "yahoo", "not_configured", stamp(), error="GitHub Actions Secret YAHOO_WEATHER_APP_ID を設定すると接続します。")
        return
    if not should_refresh(provider, 10):
        return
    checked = stamp()
    coords = " ".join(f"{item['lon']},{item['lat']}" for item in AREAS)
    url = "https://map.yahooapis.jp/weather/V1/place?" + urllib.parse.urlencode({
        "coordinates": coords, "appid": app_id, "output": "json", "interval": 10
    })
    try:
        parsed = parse_yahoo(request_json(url, timeout=25))
        matched = 0
        for item in parsed["locations"]:
            area = nearest_area(item.get("coordinates"))
            if area:
                region = regions[area]
                region["sources"]["yahoo"] = {
                    "status": "ok",
                    "checkedAt": checked,
                    "rainNowcast": item.get("items", []),
                    "weatherAreaCode": item.get("weatherAreaCode"),
                    "name": item.get("name"),
                    "sourceUrl": PROVIDERS["yahoo"]["url"],
                }
                matched += 1
        status = "ok" if matched == len(AREAS) else "partial" if matched else "error"
        update_provider(payload, "yahoo", status, checked, checked, None if matched else "Yahoo APIから地点データを特定できませんでした。")
    except Exception as error:
        for config in AREAS:
            region = regions[config["area"]]
            region["sources"]["yahoo"] = fresh_or_stale(region["sources"].get("yahoo"), {}, checked, error)
        update_provider(payload, "yahoo", "error", checked, error=str(error))


def build_initial() -> dict:
    return {
        "schemaVersion": 1,
        "updatedAt": None,
        "providers": {},
        "regions": [],
        "notes": [
            "気象庁の予報・警報は公式発表を優先します。",
            "Open-Meteoの複数モデルは予報モデル間の差を見るためのものです。同一サイトが配信するモデルを別会社の独立予報として重複計数しません。",
            "WeathernewsとYahooは公式APIキーが未設定なら未接続です。画面スクレイピングで代替しません。",
            "tenki.jpの自動取得は行いません。日本気象協会Weather Data APIの契約が必要です。",
        ],
    }


def self_test():
    jma_sample = [{
        "publishingOffice": "気象庁",
        "reportDatetime": "2026-12-24T11:00:00+09:00",
        "timeSeries": [
            {"timeDefines": ["2026-12-24T11:00:00+09:00", "2026-12-25T00:00:00+09:00"],
             "areas": [{"area": {"name": "東京地方", "code": "130010"},
                        "weatherCodes": ["100", "203"], "weathers": ["晴れ", "くもり時々雨"],
                        "winds": ["北風", "南風"]}]},
            {"timeDefines": ["2026-12-24T12:00:00+09:00", "2026-12-25T00:00:00+09:00"],
             "areas": [{"area": {"name": "東京地方", "code": "130010"}, "pops": ["10", "60"]}]},
            {"timeDefines": ["2026-12-24T09:00:00+09:00", "2026-12-25T00:00:00+09:00"],
             "areas": [{"area": {"name": "東京", "code": "44132"}, "temps": ["12", "5"]}]},
        ],
    }]
    # A multi-area forecast must keep Tokyo's local forecast and never let Ogasawara overwrite it.
    jma_sample[0]["timeSeries"][0]["areas"].append({
        "area": {"name": "小笠原諸島", "code": "130040"},
        "weatherCodes": ["201", "202"], "weathers": ["くもり", "雨"],
        "winds": ["南風", "南東の風"]
    })
    jma_sample[0]["timeSeries"][1]["areas"].append({
        "area": {"name": "小笠原諸島", "code": "130040"}, "pops": ["90", "90"]
    })
    parsed = parse_jma(jma_sample, preferred_weather_area="東京地方", preferred_temperature_area="東京")
    assert parsed["status"] == "ok" and parsed["daily"][0]["weather"] == "晴れ"
    assert parsed["daily"][0]["jmaArea"] == "東京地方" and parsed["daily"][0]["pop"] == 10
    assert parsed["daily"][0]["pop"] == 10 and parsed["daily"][0]["temperature"] == 12
    assert parsed["daily"][1]["pop"] == 60, "JMA daily POP must retain the maximum time-slot probability"
    seven_day_hourly_sample = {
        "current": {"temperature_2m": 10},
        "hourly": {
            "time": [f"2026-12-{24 + index // 24:02d}T{index % 24:02d}:00" for index in range(WEATHER_HOURLY_LIMIT)],
            **{key: list(range(WEATHER_HOURLY_LIMIT)) for key in HOURLY},
        },
        "daily": {"time": [f"2026-12-{24 + index:02d}" for index in range(7)]},
    }
    parsed_hourly = parse_open_meteo(seven_day_hourly_sample)
    assert len(parsed_hourly["hourly"]) == WEATHER_HOURLY_LIMIT
    assert parsed_hourly["hourly"][-1]["time"] == seven_day_hourly_sample["hourly"]["time"][-1]
    assert parsed_hourly["hourly"][0]["shortwave_radiation"] == 0
    assert parsed_hourly["hourly"][0]["cloud_cover"] == 0

    met_sample = {"properties": {"timeseries": [{
        "time": "2026-12-24T12:00:00+09:00",
        "data": {"instant": {"details": {"air_temperature": 10, "wind_speed": 2}},
                 "next_1_hours": {"details": {"precipitation_amount": 0.2, "probability_of_precipitation": 30},
                                  "summary": {"symbol_code": "rain"}}}
    }]}}
    assert parse_met_no(met_sample)["current"]["temperature_2m"] == 10
    yahoo_sample = {"YDF": {"ResultInfo": {"Status": 200}, "Feature": [{
        "Geometry": {"Coordinates": "139.7671,35.6812"},
        "Property": {"WeatherList": {"Weather": [
            {"Type": "observation", "Date": "202612241200", "Rainfall": "0.1"},
            {"Type": "forecast", "Date": "202612241210", "Rainfall": "0.5"},
        ]}}
    }]}}
    assert parse_yahoo(yahoo_sample)["locations"][0]["items"][1]["rainfall"] == 0.5
    print("weather parser self-test: OK")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return
    payload = load_existing()
    if payload.get("schemaVersion") != 1:
        payload = build_initial()
    if not isinstance(payload.get("providers"), dict):
        payload["providers"] = {}
    if not isinstance(payload.get("regions"), list):
        payload["regions"] = []
    regions = {config["area"]: ensure_region(payload, config) for config in AREAS}
    payload["regions"] = [regions[config["area"]] for config in AREAS]
    # Contract-based providers stay explicitly unavailable until their official credentials exist.
    if not os.getenv("WEATHERNEWS_API_KEY", "").strip():
        update_provider(payload, "weathernews", "not_configured",
                        payload["providers"].get("weathernews", {}).get("checkedAt") or stamp(),
                        error="GitHub Actions Secret WEATHERNEWS_API_KEY が必要です。")
    if not os.getenv("YAHOO_WEATHER_APP_ID", "").strip():
        update_provider(payload, "yahoo", "not_configured",
                        payload["providers"].get("yahoo", {}).get("checkedAt") or stamp(),
                        error="GitHub Actions Secret YAHOO_WEATHER_APP_ID が必要です。")
    update_provider(payload, "jwa", "contract_required",
                    payload["providers"].get("jwa", {}).get("checkedAt") or stamp(),
                    error="日本気象協会Weather Data APIの契約・APIキーが必要です。tenki.jpのスクレイピングは行いません。")
    fetch_jma(payload, regions)
    fetch_open_meteo(payload, regions)
    fetch_met_no(payload, regions)
    fetch_weathernews(payload, regions)
    fetch_yahoo(payload, regions)
    payload["regions"] = [regions[config["area"]] for config in AREAS]
    checked_times = [parse_stamp(item.get("checkedAt")) for item in payload["providers"].values() if isinstance(item, dict)]
    payload["updatedAt"] = max((item for item in checked_times if item), default=parse_stamp(payload.get("updatedAt")) or now_jst()).isoformat(timespec="seconds")
    payload["timezone"] = "Asia/Tokyo"
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    states = {key: item.get("status") for key, item in payload["providers"].items()}
    print("weather.json updated:", json.dumps(states, ensure_ascii=False))


if __name__ == "__main__":
    main()
