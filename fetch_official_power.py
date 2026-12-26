#!/usr/bin/env python3
"""
9エリアの公式送配電事業者CSVから、当日実績だけを正規化して data.json を生成する。
元データの観測間隔（5分・30分・1時間）は保持し、発電実績と供給力を混同しない。
"""
from __future__ import annotations

import concurrent.futures
import csv
import io
import json
import math
import os
import re
import sys
import time
import urllib.request
from urllib.error import HTTPError
from urllib.parse import urljoin
from datetime import datetime, timedelta, timezone
from typing import Any

from fetch_power import AREAS, JST, decode_csv, normalize, parse_number

OUT = "data.json"
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)
MAX_LAST_AVAILABLE_HOURS = 48
MAX_FUTURE_MINUTES = 8

# URLと取得方式は各事業者の公式公開仕様に合わせる。
# date=YYYYMMDD / month=YYYYMM。日付は必ず日本時間で展開する。
OFFICIAL_SOURCES: dict[str, dict[str, Any]] = {
    "北海道": {
        "name": "北海道電力ネットワーク・電力使用状況",
        "page": "https://denkiyoho.hepco.co.jp/area_forecast.html",
        "csv": "https://denkiyoho.hepco.co.jp/area/data/juyo_01_{date}.csv",
        "discover": r"juyo_01_\d{8}\.csv",
        "interval": 5, "unit": "万kW",
    },
    "東北": {
        "name": "東北電力ネットワーク・電力使用状況",
        "page": "https://setsuden.nw.tohoku-epco.co.jp/graph.html",
        "csv": "https://setsuden.nw.tohoku-epco.co.jp/common/demand/juyo_02_{date}.csv",
        "discover": r"juyo_02_\d{8}\.csv",
        "interval": 5, "unit": "万kW",
    },
    "東京": {
        "name": "東京電力・エリア需給実績",
        "page": "https://www4.tepco.co.jp/forecast/html/area_jukyu-j.html",
        "csv": "https://www4.tepco.co.jp/forecast/html/images/eria_jukyu_{month}_03.csv",
        "interval": 30, "unit": "MW",
    },
    "中部": {
        "name": "中部電力パワーグリッド・電力使用状況",
        "page": "https://powergrid.chuden.co.jp/denkiyoho/",
        "csv": "https://powergrid.chuden.co.jp/denki_yoho_content_data/juyo_cepco003.csv",
        "interval": 5, "unit": "万kW",
    },
    "北陸": {
        "name": "北陸電力送配電・エリア需給実績",
        "page": "https://www.rikuden.co.jp/nw/denki-yoho/results_jyukyu.html",
        # 公式ページのリンク検出ができない場合も、日付指定CSVを直接試す。
        "csv": "https://www.rikuden.co.jp/nw/denki-yoho/csv/juyo_05_{date}.csv",
        "discover": r"juyo_05_\d{8}\.csv",
        "interval": 5, "unit": "万kW",
    },
    "関西": {
        "name": "関西電力送配電・エリア需給実績",
        "page": "https://www.kansai-td.co.jp/denkiyoho/area-performance/index.html",
        "csv": "https://www.kansai-td.co.jp/interchange/denkiyoho/area-performance/eria_jukyu_{month}_06.csv",
        "interval": 30, "unit": "MW",
    },
    "中国": {
        "name": "中国電力ネットワーク・供給区域の需給実績",
        "page": "https://www.energia.co.jp/nw/jukyuu/eria_jukyu.html",
        # 公式ページの指定フォームから提供される当月の需給実績CSV。
        # 取得時は公式ページの案内リンクと照合し、実ファイルURLを記録する。
        "csv": "https://www.energia.co.jp/nw/jukyuu/sys/eria_jukyu_{month}_07.csv",
        "interval": 30, "unit": "MW",
    },
    "四国": {
        "name": "四国電力送配電・電力使用状況",
        "page": "https://www.yonden.co.jp/nw/denkiyoho/",
        "csv": "https://www.yonden.co.jp/nw/denkiyoho/juyo_08_{date}.csv",
        "discover": r"juyo_08_\d{8}\.csv",
        "interval": 5, "unit": "万kW",
    },
    "九州": {
        "name": "九州電力送配電・当日実績1時間値",
        "page": "https://www.kyuden.co.jp/td_power_usages/pc.html",
        "csv": "https://www.kyuden.co.jp/td_power_usages/csv/juyo-hourly-{date}.csv",
        "discover": r"juyo-hourly-\d{8}\.csv",
        "interval": 60, "unit": "万kW",
    },
}

# 電源別実績が含まれるCSV向けの列名候補。欠けている項目は null のまま保持する。
FIELD_ALIASES = {
    "nuclear": ["原子力", "Nuclear"],
    "thermal_lng": ["火力(LNG)", "火力（LNG）", "Thermal (LNG)", "LNG"],
    "thermal_coal": ["火力(石炭)", "火力（石炭）", "Thermal (Coal)", "Coal"],
    "thermal_oil": ["火力(石油)", "火力（石油）", "Thermal (Oil)", "Oil"],
    "thermal_other": ["火力(その他)", "火力（その他）", "Thermal (Other)"],
    "hydro": ["水力", "Hydroelectric", "Hydro"],
    "geothermal": ["地熱", "Geothermal"],
    "biomass": ["バイオマス", "Biomass"],
    "solar": ["太陽光発電実績", "太陽光発電量", "太陽光", "Solar PV Output", "Solar Output"],
    "solar_cut": ["太陽光出力制御量", "太陽光制御量", "Solar PV Curtailment"],
    "wind": ["風力発電実績", "風力発電量", "風力", "Wind Power Output", "Wind Output"],
    "wind_cut": ["風力出力制御量", "風力制御量", "Wind Power Curtailment"],
    "pumped": ["揚水", "Pumped Storage"],
    "battery": ["蓄電池", "Battery Storage"],
    "tie": ["連系線", "Interconnected Lines", "Tie Lines"],
    "other": ["その他", "Others", "Other Generation"],
    "total": ["合計", "Total Generation", "Total"],
}

DATE_NAMES = ["DATE", "Date", "日付", "対象日付", "年月日"]
TIME_NAMES = ["TIME", "Time", "時刻", "時間"]
TIMESTAMP_NAMES = ["Date and Time", "Datetime", "Timestamp", "対象日時", "日時"]


def source_url(area: str, now: datetime) -> str | None:
    cfg = OFFICIAL_SOURCES[area]
    template = cfg.get("csv")
    if not template:
        return None
    return template.format(date=now.strftime("%Y%m%d"), month=now.strftime("%Y%m"))


def download_page(url: str) -> str:
    request = urllib.request.Request(
        url,
        headers={"User-Agent": USER_AGENT, "Accept": "text/html,*/*;q=0.8",
                 "Accept-Language": "ja,en;q=0.8"},
    )
    with urllib.request.urlopen(request, timeout=35) as response:
        return decode_csv(response.read())


def discover_csv_url(area: str) -> str | None:
    cfg = OFFICIAL_SOURCES[area]
    pattern = cfg.get("discover")
    if not pattern:
        return None
    page_url = cfg["page"].split("#", 1)[0]
    html = download_page(page_url)
    # 公式ページ上のリンク文言・画像altも評価し、「翌日予測CSV」を実績として選ばない。
    anchors = re.findall(r"<a\b([^>]*)>(.*?)</a\s*>", html, re.IGNORECASE | re.DOTALL)
    candidates: list[tuple[int, str, str]] = []
    for attrs, inner in anchors:
        href_match = re.search(r"""href\s*=\s*["']([^"']+)["']""", attrs, re.IGNORECASE)
        if not href_match:
            continue
        href = href_match.group(1)
        if not re.search(pattern, href, re.IGNORECASE):
            continue
        label = re.sub(r"<[^>]+>", " ", inner)
        alts = " ".join(re.findall(r"""alt\s*=\s*["']([^"']+)["']""", inner, re.IGNORECASE))
        label = re.sub(r"\s+", " ", label + " " + alts)
        if any(word in label for word in ("翌日", "翌日の", "予測", "予想")):
            continue
        score = 10 if any(word in label for word in ("本日", "当日実績", "使用状況データ", "電力使用状況")) else 0
        url = urljoin(page_url, href)
        dates = re.findall(r"\d{8}", url)
        candidates.append((score, dates[-1] if dates else "", url))

    if candidates:
        # ラベルが明確な当日実績リンクを優先し、同点の場合のみ日付の新しいリンクを選ぶ。
        candidates.sort(key=lambda item: (item[0], item[1]))
        return candidates[-1][2]

    # 一部ページはリンクをJavaScript文字列として保持する。
    hrefs = re.findall(r"""href\s*=\s*["']([^"']+)["']""", html, re.IGNORECASE)
    matches = [urljoin(page_url, href) for href in hrefs if re.search(pattern, href, re.IGNORECASE)]
    if not matches:
        matches = [urljoin(page_url, value) for value in re.findall(
            r"""["']([^"']*""" + pattern + r"""[^"']*)["']""", html, re.IGNORECASE
        )]
    if not matches:
        return None
    dates = [(re.findall(r"\d{8}", url)[-1] if re.findall(r"\d{8}", url) else "", url) for url in matches]
    return sorted(dates)[-1][1]

def fetch_official_source(area: str, now: datetime) -> tuple[str, str]:
    cfg = OFFICIAL_SOURCES[area]
    candidates: list[str] = []
    errors: list[str] = []
    discovery_failed = False
    if cfg.get("discover"):
        try:
            discovered = discover_csv_url(area)
            if discovered:
                candidates.append(discovered)
        except Exception as exc:
            # A site-page outage must not prevent trying a known official dated CSV URL.
            discovery_failed = True
            errors.append(f"公式ページのCSVリンク検出に失敗: {type(exc).__name__}: {exc}")
    today_url = source_url(area, now)
    if today_url and today_url not in candidates:
        candidates.append(today_url)
    # 日付切替直後は今日のCSV未掲載の場合があるため、前日分も直近実績取得用に確認する。
    if cfg.get("csv") and "{date}" in cfg["csv"]:
        yesterday = now - timedelta(days=1)
        previous_url = cfg["csv"].format(date=yesterday.strftime("%Y%m%d"), month=yesterday.strftime("%Y%m"))
        if previous_url not in candidates:
            candidates.append(previous_url)
    for url in candidates:
        try:
            body = download_source(url, cfg["page"])
            if discovery_failed or (cfg.get("discover") and not candidates[0].startswith(url.split("?")[0]) and url == today_url):
                print(f"[FALLBACK] {area}: 公式ページのリンク検出に依存せず日付指定CSVを使用")
            return body, url
        except Exception as exc:
            errors.append(f"{url}: {exc}")
    if not candidates:
        try:
            page_html = download_page(cfg["page"].split("#", 1)[0])
            page_lines = [
                line.strip()[:900] for line in page_html.splitlines()
                if re.search(r"csv|download|form|date|juyo|action|select|script|input", line, re.IGNORECASE)
            ]
            scripts = re.findall(r"""<script[^>]+src=["']([^"']+)["']""", page_html, re.IGNORECASE)
            print(f"[PAGE-DEBUG] {area}: scripts={scripts} lines=" + " || ".join(page_lines[:60])[:18000])
        except Exception as page_exc:
            print(f"[PAGE-DEBUG] {area}: page inspection failed: {page_exc}")
        raise RuntimeError("公式ページに直接CSVリンクがなく、日付指定フォームのダウンロード処理を追加調査中です")
    raise RuntimeError(" / ".join(errors))

def download_source(url: str, referer: str) -> str:
    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "text/csv,application/octet-stream,text/plain,*/*;q=0.8",
        "Accept-Language": "ja-JP,ja;q=0.9,en-US;q=0.8,en;q=0.7",
        "Referer": referer,
        "Cache-Control": "no-cache",
        "Pragma": "no-cache",
    }
    last_error: Exception | None = None
    for attempt in range(3):
        request = urllib.request.Request(url, headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=55) as response:
                raw = response.read()
            if not raw:
                raise RuntimeError(f"空のCSVが返されました: {url}")
            text = decode_csv(raw)
            if text.lstrip().startswith("<!DOCTYPE html") or "<html" in text[:500].lower():
                raise RuntimeError(f"CSVではなくHTMLが返されました: {url}")
            return text
        except HTTPError as exc:
            last_error = exc
            if exc.code not in (403, 429, 500, 502, 503, 504) or attempt == 2:
                raise
        except (TimeoutError, OSError) as exc:
            last_error = exc
            if attempt == 2:
                raise
        time.sleep(1.5 * (attempt + 1))
    if last_error:
        raise last_error
    raise RuntimeError(f"CSV取得に失敗しました: {url}")

def parse_date(value: str) -> datetime | None:
    value = str(value or "").strip().strip('"').replace("年", "/").replace("月", "/")
    value = value.replace("日", "").replace("　", " ").replace("T", " ")
    value = re.sub(r"\s+", " ", value)
    if not value:
        return None
    if re.fullmatch(r"\d{8}", value):
        try:
            return datetime.strptime(value, "%Y%m%d")
        except ValueError:
            return None
    for fmt in ("%Y/%m/%d", "%Y-%m-%d", "%Y.%m.%d", "%Y/%m/%d %H:%M:%S", "%Y/%m/%d %H:%M"):
        try:
            return datetime.strptime(value, fmt)
        except ValueError:
            pass
    return None


def parse_clock(value: str) -> tuple[int, int] | None:
    value = str(value or "").strip().replace("：", ":")
    match = re.search(r"(\d{1,2}):(\d{2})", value)
    if not match:
        return None
    hour, minute = int(match.group(1)), int(match.group(2))
    if hour == 24 and minute == 0:
        return hour, minute
    if 0 <= hour <= 23 and 0 <= minute <= 59:
        return hour, minute
    return None


def find_idx(headers: list[str], aliases: list[str]) -> int | None:
    normalized_headers = [normalize(x) for x in headers]
    normalized_aliases = [normalize(x) for x in aliases]
    for alias in normalized_aliases:
        if alias and alias in normalized_headers:
            return normalized_headers.index(alias)
    for alias in sorted((x for x in normalized_aliases if x), key=len, reverse=True):
        for i, header in enumerate(normalized_headers):
            if alias in header:
                return i
    return None


def find_demand_idx(headers: list[str]) -> int | None:
    normalized = [normalize(x) for x in headers]
    # 実績列を優先。予測・太陽光・風力などを需要列と誤認しない。
    for i, name in enumerate(normalized):
        if not name or any(x in name for x in ("予測", "予想", "太陽", "風力", "発電", "使用率")):
            continue
        if "当日実績" in name:
            return i
    preferred = (
        "東京エリア需要", "関西エリア需要", "中国エリア需要", "四国エリア需要",
        "エリア需要", "需要実績", "実績需要", "需要電力", "使用電力", "電力使用量", "エリア需要量",
        "実績(万kW)", "実績(5分間隔値)(万kW)", "実績(1時間値)(万kW)",
        "Area Demand", "Demand (MW)", "Demand",
    )
    for alias in preferred:
        key = normalize(alias)
        for i, name in enumerate(normalized):
            if key and key in name and not any(x in name for x in ("予測", "予想", "太陽", "風力")):
                return i
    return None


def column_by_terms(headers: list[str], include: tuple[str, ...], exclude: tuple[str, ...] = ()) -> int | None:
    for i, raw in enumerate(headers):
        name = normalize(raw)
        if all(normalize(term) in name for term in include) and not any(normalize(term) in name for term in exclude):
            return i
    return None


def unit_factor(headers: list[str], default_unit: str) -> float:
    label = normalize(" ".join(headers))
    if "万kw" in label or "万キロワット" in label:
        return 1.0
    if "mw" in label:
        return 0.1
    if "kw" in label:
        return 0.0001
    return 1.0 if default_unit == "万kW" else 0.1


def interval_minutes(header: list[str], default_minutes: int) -> int:
    label = normalize(" ".join(header))
    if "5分" in label:
        return 5
    if "30分" in label:
        return 30
    if "1時間" in label or "1h" in label:
        return 60
    return default_minutes


def extract_source_updated(text: str) -> str | None:
    # 中部などのCSVは先頭に「YYYY/MM/DD HH:MM UPDATE」を含む。
    for line in text.splitlines()[:12]:
        match = re.search(r"(\d{4}[/-]\d{1,2}[/-]\d{1,2})\s+(\d{1,2}:\d{2}(?::\d{2})?)", line)
        if match:
            stamp = parse_date(match.group(1))
            if stamp:
                clock = parse_clock(match.group(2))
                if clock:
                    return stamp.replace(hour=clock[0] % 24, minute=clock[1]).strftime("%Y-%m-%d %H:%M")
    return None


def is_header_row(row: list[str]) -> bool:
    headers = [str(x or "").strip().lstrip("\ufeff") for x in row]
    return (
        find_demand_idx(headers) is not None
        and (find_idx(headers, DATE_NAMES) is not None or find_idx(headers, TIMESTAMP_NAMES) is not None)
        and (find_idx(headers, TIME_NAMES) is not None or find_idx(headers, TIMESTAMP_NAMES) is not None)
    )


def parse_official_csv(text: str, area: str, now: datetime | None = None) -> list[tuple[datetime, dict[str, Any]]]:
    now = now or datetime.now(JST).replace(tzinfo=None)
    cfg = OFFICIAL_SOURCES[area]
    rows = list(csv.reader(io.StringIO(text)))
    candidates: dict[str, tuple[int, tuple[datetime, dict[str, Any]]]] = {}
    current_date: datetime | None = None
    parsed_headers = 0

    for header_pos, raw_header in enumerate(rows):
        headers = [str(x or "").strip().lstrip("\ufeff") for x in raw_header]
        demand_idx = find_demand_idx(headers)
        date_idx = find_idx(headers, DATE_NAMES)
        time_idx = find_idx(headers, TIME_NAMES)
        timestamp_idx = find_idx(headers, TIMESTAMP_NAMES)
        if demand_idx is None or (timestamp_idx is None and (date_idx is None or time_idx is None)):
            continue
        parsed_headers += 1
        factor = unit_factor(headers, cfg["unit"])
        minutes = interval_minutes(headers, int(cfg["interval"]))
        interval_label = "1時間値" if minutes == 60 else f"{minutes}分値"
        supply_idx = column_by_terms(headers, ("供給力",), ("需要ピーク", "予備率", "使用率"))
        solar_idx = column_by_terms(headers, ("太陽光",), ("制御", "抑制", "割合", "使用率"))
        wind_idx = column_by_terms(headers, ("風力",), ("制御", "抑制", "割合", "使用率"))
        columns = {name: find_idx(headers, aliases) for name, aliases in FIELD_ALIASES.items()}

        for row in rows[header_pos + 1:]:
            if not row or all(not str(cell).strip() for cell in row):
                continue
            if is_header_row(row):
                break
            stamp = None
            if timestamp_idx is not None and timestamp_idx < len(row):
                raw_stamp = str(row[timestamp_idx]).strip()
                stamp = parse_date(raw_stamp)
                if stamp is None:
                    # Timestamp may include both date and time in one cell.
                    m = re.match(r"(.+?)\s+(\d{1,2}:\d{2})", raw_stamp)
                    if m:
                        day = parse_date(m.group(1))
                        clock = parse_clock(m.group(2))
                        if day and clock:
                            stamp = day + timedelta(hours=clock[0], minutes=clock[1])
            else:
                if date_idx is not None and date_idx < len(row) and str(row[date_idx]).strip():
                    current_date = parse_date(row[date_idx])
                day = current_date
                clock = parse_clock(row[time_idx]) if time_idx is not None and time_idx < len(row) else None
                if day and clock:
                    stamp = day + timedelta(hours=clock[0], minutes=clock[1])

            if stamp is None:
                continue
            demand = parse_number(row[demand_idx] if demand_idx < len(row) else None)
            # 当日実績の列には未来時間帯のゼロ埋めがある場合がある。
            if demand is None or demand <= 0:
                continue
            if stamp > now + timedelta(minutes=MAX_FUTURE_MINUTES):
                continue

            def value_at(index: int | None) -> float | None:
                if index is None or index >= len(row):
                    return None
                value = parse_number(row[index])
                return None if value is None else round(value * factor, 3)

            fields = {name: value_at(index) for name, index in columns.items()}
            supply_parts = [fields.get(key) for key in ("thermal_lng", "thermal_coal", "thermal_oil", "thermal_other")]
            supply_parts = [x for x in supply_parts if x is not None]
            thermal = round(sum(supply_parts), 3) if supply_parts else None
            if thermal is None:
                thermal = fields.get("thermal_other")
            other_parts = [fields.get(key) for key in ("nuclear", "geothermal", "biomass", "other")]
            other = round(sum(x for x in other_parts if x is not None), 3) if any(x is not None for x in other_parts) else None
            generation = fields.get("total")
            if generation is None:
                gen_parts = [
                    fields.get(key) for key in (
                        "nuclear", "thermal_lng", "thermal_coal", "thermal_oil", "thermal_other",
                        "hydro", "geothermal", "biomass", "solar", "wind", "pumped", "battery", "tie", "other",
                    )
                ]
                generation = round(sum(x for x in gen_parts if x is not None), 3) if any(x is not None for x in gen_parts) else None
            solar = value_at(solar_idx) if solar_idx is not None else fields.get("solar")
            wind = value_at(wind_idx) if wind_idx is not None else fields.get("wind")
            published_supply = value_at(supply_idx)

            record = {
                "ts": stamp.strftime("%Y-%m-%d %H:%M"),
                "area": area,
                "demand": round(demand * factor, 3),
                # 供給力は別項目として保持。supply（分析用入力）には転用しない。
                "supply": None,
                "publishedSupply": published_supply,
                "generation": generation,
                "solar": solar,
                "wind": wind,
                "hydro": fields.get("hydro"),
                "thermal": thermal,
                "nuclear": fields.get("nuclear"),
                "geothermal": fields.get("geothermal"),
                "biomass": fields.get("biomass"),
                "other": other,
                "tie": fields.get("tie"),
                "solarCut": fields.get("solar_cut"),
                "windCut": fields.get("wind_cut"),
                "measurementInterval": interval_label,
                "_intervalMinutes": minutes,
            }
            key = record["ts"]
            old = candidates.get(key)
            # 同一時刻に1時間値と5分値があるときは、より細かい実績値を採用。
            # 細かい行に含まれない供給力などは、同時刻の粗い行からのみ補助する。
            rank = 1000 - minutes
            if old is None or rank >= old[0]:
                if old is not None:
                    prior = old[1][1]
                    for name in ("publishedSupply", "generation", "solar", "wind", "hydro", "thermal",
                                 "nuclear", "geothermal", "biomass", "other", "tie", "solarCut", "windCut"):
                        if record.get(name) is None and prior.get(name) is not None:
                            record[name] = prior[name]
                candidates[key] = (rank, (stamp, record))
            else:
                prior = old[1][1]
                for name in ("publishedSupply", "generation", "solar", "wind", "hydro", "thermal",
                             "nuclear", "geothermal", "biomass", "other", "tie", "solarCut", "windCut"):
                    if prior.get(name) is None and record.get(name) is not None:
                        prior[name] = record[name]

    if not parsed_headers:
        preview = " | ".join(",".join(row[:10]) for row in rows[:8])
        raise RuntimeError(f"{area}: 日時と需要実績を含むCSVヘッダーを検出できませんでした。先頭行={preview[:1400]}")
    parsed = [entry[1] for entry in candidates.values()]
    parsed.sort(key=lambda item: item[0])
    if not parsed:
        preview = " | ".join(",".join(row[:10]) for row in rows[:12])
        raise RuntimeError(f"{area}: CSV内に有効な需要実績行がありません。先頭行={preview[:1400]}")
    return parsed


LEGACY_MONTHLY_MW_SOURCES = {
    "東京": "東京電力・エリア需給実績",
    "関西": "関西電力送配電・エリア需給実績",
    "中国": "中国電力ネットワーク・供給区域の需給実績",
}
LEGACY_POWER_FIELDS = (
    "demand", "supply", "publishedSupply", "generation", "solar", "wind",
    "hydro", "thermal", "nuclear", "geothermal", "biomass", "other",
    "tie", "solarCut", "windCut",
)


def normalize_legacy_monthly_record(record: dict[str, Any]) -> bool:
    """Convert pre-fix MW values in old monthly-source records to 万kW once."""
    area = record.get("area")
    expected_source = LEGACY_MONTHLY_MW_SOURCES.get(area)
    if (
        not expected_source
        or record.get("sourceName") != expected_source
        or record.get("recordKind") != "actual"
        or record.get("measurementInterval") != "30分値"
        or record.get("defaultSourceUnit")
        or record.get("unitNormalization")
    ):
        return False
    for key in LEGACY_POWER_FIELDS:
        value = record.get(key)
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            record[key] = round(float(value) * 0.1, 3)
    record["defaultSourceUnit"] = "MW"
    record["unitNormalization"] = "legacy-MW-to-万kW (x0.1)"
    return True


def official_record(area: str, record: dict[str, Any], url: str, fetched_at: str, source_updated: str | None) -> dict[str, Any]:
    cfg = OFFICIAL_SOURCES[area]
    output = dict(record)
    output.pop("_intervalMinutes", None)
    output.update({
        "source": url,
        "sourceName": cfg["name"],
        "defaultSourceUnit": cfg["unit"],
        "sourceUpdated": source_updated,
        "fetchedAt": fetched_at,
        "recordKind": "actual",
    })
    return output


def record_stamp(record: dict[str, Any]) -> datetime | None:
    try:
        return datetime.strptime(str(record.get("ts", "")), "%Y-%m-%d %H:%M")
    except ValueError:
        return None


def is_official_record(area: str, record: dict[str, Any]) -> bool:
    cfg = OFFICIAL_SOURCES.get(area)
    return bool(cfg and record.get("sourceName") == cfg["name"] and str(record.get("source", "")).startswith("https://"))


def build_payload(
    previous_data_path: str | None = None,
    now: datetime | None = None,
    *,
    log_context: str = "LIVE",
) -> dict[str, Any]:
    now = now or datetime.now(JST).replace(tzinfo=None)
    if now.tzinfo is not None:
        now = now.astimezone(JST).replace(tzinfo=None)
    today = now.date()
    checked_at = datetime.now(JST).isoformat(timespec="seconds")
    previous_records: dict[str, list[dict[str, Any]]] = {area: [] for area, _, _ in AREAS}
    previous_available: dict[str, dict[str, Any]] = {}
    previous_status: dict[str, dict[str, Any]] = {}
    if previous_data_path and os.path.isfile(previous_data_path):
        try:
            with open(previous_data_path, encoding="utf-8") as handle:
                previous = json.load(handle)
            previous_status = {
                item.get("area"): item for item in previous.get("areaStatus", [])
                if isinstance(item, dict) and item.get("area")
            }
            for row in previous.get("records", []):
                if isinstance(row, dict) and row.get("area") in previous_records and is_official_record(row["area"], row):
                    cached_row = dict(row)
                    normalize_legacy_monthly_record(cached_row)
                    previous_records[row["area"]].append(cached_row)
            for row in previous.get("lastAvailableRecords", []):
                if isinstance(row, dict) and row.get("area") in previous_records and is_official_record(row["area"], row):
                    cached_row = dict(row)
                    normalize_legacy_monthly_record(cached_row)
                    stamp = record_stamp(cached_row)
                    if stamp and now - stamp <= timedelta(hours=MAX_LAST_AVAILABLE_HOURS):
                        old = previous_available.get(cached_row["area"])
                        if old is None or str(cached_row["ts"]) > str(old["ts"]):
                            previous_available[cached_row["area"]] = cached_row
        except (OSError, json.JSONDecodeError, TypeError) as exc:
            print(f"[WARN] 前回の公式データキャッシュを読み込めません: {exc}")

    downloaded: dict[str, tuple[str | None, str | None, Exception | None]] = {}
    def fetch_one(area: str) -> tuple[str | None, str | None, Exception | None]:
        try:
            text, url = fetch_official_source(area, now)
            print(f"[GET] {area}: {url}")
            return text, url, None
        except Exception as exc:
            return None, source_url(area, now), exc

    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        futures = {pool.submit(fetch_one, area): area for area, _, _ in AREAS}
        for future in concurrent.futures.as_completed(futures):
            downloaded[futures[future]] = future.result()

    all_records: list[dict[str, Any]] = []
    area_status: list[dict[str, Any]] = []
    last_available: dict[str, dict[str, Any]] = dict(previous_available)

    for area, _, _ in AREAS:
        cfg = OFFICIAL_SOURCES[area]
        source_text, url, source_error = downloaded.get(area, (None, source_url(area, now), RuntimeError("CSV取得結果なし")))
        url = url or cfg["page"].split("#", 1)[0]
        cached_today = [
            row for row in previous_records[area]
            if (stamp := record_stamp(row)) is not None and stamp.date() == today
        ]
        try:
            if source_error is not None:
                raise source_error
            if source_text is None:
                raise RuntimeError("CSV本文がありません")
            parsed = parse_official_csv(source_text, area, now=now)
            source_updated = extract_source_updated(source_text)
            converted = [
                official_record(area, row, url, checked_at, source_updated)
                for _stamp, row in parsed
            ]
            print(f"[SOURCE] {area}: parsed={len(converted)} / today={sum(1 for row in converted if row['ts'].startswith(today.isoformat()))} / latest={converted[-1]['ts'] if converted else 'none'} / updated={source_updated or 'unknown'}")
            # 48時間以内の直近値は独立保持し、当日実績の配列へ前日値を混ぜない。
            recent = [
                row for row in converted
                if (stamp := record_stamp(row)) is not None
                and now - stamp <= timedelta(hours=MAX_LAST_AVAILABLE_HOURS)
                and stamp <= now + timedelta(minutes=MAX_FUTURE_MINUTES)
            ]
            if recent:
                candidate = max(recent, key=lambda row: row["ts"])
                previous_candidate = last_available.get(area)
                if previous_candidate is None or str(candidate["ts"]) >= str(previous_candidate["ts"]):
                    last_available[area] = candidate

            today_rows = [
                row for row in converted
                if (stamp := record_stamp(row)) is not None
                and stamp.date() == today
                and stamp <= now + timedelta(minutes=MAX_FUTURE_MINUTES)
            ]
            if not today_rows and cached_today:
                today_rows = cached_today
                status = "fallback"
                warning = "公式CSVの当日取得に失敗または当日行が未掲載のため、同じ日本時間当日に取得済みの公式値で補完しています"
                fetch_state = "success" if source_error is None else "error"
                fetch_error = str(source_error)[:500] if source_error else None
            elif not today_rows:
                status = "stale"
                warning = "公式CSVの取得には成功しましたが、本日の需要実績行がありません。前日以前の値は当日実績に使用していません"
                fetch_state = "success"
                fetch_error = None
            else:
                latest = max(today_rows, key=lambda row: row["ts"])
                stamp = record_stamp(latest)
                interval = int(cfg["interval"])
                stale_minutes = 30 if interval <= 5 else 90 if interval <= 30 else 180
                age_minutes = max(0, (now - stamp).total_seconds() / 60) if stamp else 99999
                status = "stale" if age_minutes > stale_minutes else "ok"
                warning = (
                    f"公式CSVの当日実績です。対象間隔は{latest.get('measurementInterval')}。"
                    f"CSVの公表更新時刻は{source_updated or '記載なし'}。"
                    "エリア間で観測時刻・間隔は一致しない場合があります。"
                )
                fetch_state = "success"
                fetch_error = None
                all_records.extend(today_rows)

            if status == "fallback":
                all_records.extend(today_rows)
            latest_stamp = max((row["ts"] for row in today_rows), default=None)
            area_status.append({
                "area": area,
                "source": url,
                "csvUrl": url if url != cfg["page"].split("#", 1)[0] else None,
                "sourceName": cfg["name"],
                "defaultSourceUnit": cfg["unit"],
                "officialSource": cfg["page"],
                "measurementInterval": f"標準{cfg['interval']}分値" if cfg["interval"] != 60 else "標準1時間値",
                "latestMeasurementInterval": max(today_rows, key=lambda row: row["ts"]).get("measurementInterval") if today_rows else None,
                "latest": latest_stamp,
                "records": len(today_rows),
                "status": status,
                "warning": warning,
                "fetchedAt": checked_at if source_error is None else previous_status.get(area, {}).get("fetchedAt"),
                "lastAttemptAt": checked_at,
                "fetchState": fetch_state,
                "fetchError": fetch_error,
                "sourceDataUpdated": source_updated,
                "latestAvailable": last_available.get(area, {}).get("ts"),
                "latestAvailableSource": cfg["name"] if area in last_available else None,
            })
            print(f"[OK] {area}: {len(today_rows)}件 / 最新 {latest_stamp or '本日分なし'} / {status}")
        except Exception as exc:
            if cached_today:
                cached_latest = max(cached_today, key=lambda row: row["ts"])
                all_records.extend(cached_today)
                status = "fallback"
                latest_stamp = cached_latest.get("ts")
                warning = f"公式CSV取得に失敗したため、同じ日本時間当日に取得済みの公式データを表示しています: {exc}"
                fetch_state = "error"
                fetch_error = str(exc)[:500]
            else:
                status = "error"
                latest_stamp = None
                warning = f"公式CSVの取得・解析に失敗しました: {exc}"
                fetch_state = "error"
                fetch_error = str(exc)[:500]
            old_available = last_available.get(area)
            area_status.append({
                "area": area,
                "source": url,
                "csvUrl": url,
                "sourceName": cfg["name"],
                "defaultSourceUnit": cfg["unit"],
                "officialSource": cfg["page"],
                "measurementInterval": f"標準{cfg['interval']}分値" if cfg["interval"] != 60 else "標準1時間値",
                "latestMeasurementInterval": None,
                "latest": latest_stamp,
                "records": len(cached_today),
                "status": status,
                "warning": warning,
                "fetchedAt": previous_status.get(area, {}).get("fetchedAt"),
                "lastAttemptAt": checked_at,
                "fetchState": fetch_state,
                "fetchError": fetch_error,
                "sourceDataUpdated": None,
                "latestAvailable": old_available.get("ts") if old_available else None,
                "latestAvailableSource": cfg["name"] if old_available else None,
            })
            error_tag = "SELF-TEST-EXPECTED" if log_context == "SELF-TEST" else "ERROR"
            print(f"[{error_tag}] {area}: {warning}")

    all_records.sort(key=lambda row: (row["ts"], row["area"]))
    last_available_records = sorted(last_available.values(), key=lambda row: (row["ts"], row["area"]))
    return {
        "updated": datetime.now(JST).isoformat(timespec="seconds"),
        "source": "official-per-area",
        "sourceNote": (
            "9エリアの一般送配電事業者が公開する公式CSVをエリア別に取得しています。"
            "各社の実績間隔は5分・30分・1時間など異なるため、元の対象時刻と間隔を保持します。"
            "本日分(records)と48時間以内の直近実績(lastAvailableRecords)は分離し、前日値を当日実績へ混ぜません。"
            "発電実績・太陽光等がCSVに含まれないエリアではnullのまま表示し、推定で補いません。"
            "公表供給力(publishedSupply)は発電実績やOCCTO広域予備率の代用にしません。"
        ),
        "unit": "万kW",
        "areas": [area for area, _, _ in AREAS],
        "areaStatus": area_status,
        "records": all_records,
        "lastAvailableRecords": last_available_records,
    }


def self_test() -> None:
    now = datetime(2026, 12, 24, 12, 5)
    chubu = """2026/12/24 12:07 UPDATE
DATE,TIME,当日実績(万kW),予測値(万kW),使用率(%),供給力(万kW)
2026/12/24,12:00,1500,1510,75,2000
DATE,TIME,当日実績(5分間隔値)(万kW),太陽光発電実績(5分間隔値)(万kW)
2026/12/24,12:00,1501,420
2026/12/24,12:05,1512,430
"""
    parsed = parse_official_csv(chubu, "中部", now=now)
    by_time = {stamp.strftime("%H:%M"): row for stamp, row in parsed}
    assert by_time["12:00"]["demand"] == 1501.0
    assert by_time["12:00"]["solar"] == 420.0
    assert by_time["12:00"]["measurementInterval"] == "5分値"
    assert by_time["12:05"]["demand"] == 1512.0
    assert by_time["12:00"]["publishedSupply"] == 2000.0

    tokyo = """DATE,TIME,東京エリア需要,供給力,,,原子力,火力(LNG),火力(石炭),火力(石油),火力(その他),水力,地熱,バイオマス,太陽光発電実績,太陽光出力制御量,風力発電実績,風力出力制御量,揚水,蓄電池,連系線,その他,合計
2026/12/24,12:00,3300,0,,,0,1000,500,20,10,100,0,5,900,0,20,0,0,0,10,5,2570
"""
    parsed_tokyo = parse_official_csv(tokyo, "東京", now=now)
    assert len(parsed_tokyo) == 1
    legacy_tokyo = {
        "area": "東京", "sourceName": OFFICIAL_SOURCES["東京"]["name"],
        "recordKind": "actual", "measurementInterval": "30分値",
        "demand": 3300.0, "generation": 2570.0, "solar": 900.0,
    }
    assert normalize_legacy_monthly_record(legacy_tokyo) is True
    assert legacy_tokyo["demand"] == 330.0 and legacy_tokyo["generation"] == 257.0
    assert normalize_legacy_monthly_record(legacy_tokyo) is False
    assert legacy_tokyo["demand"] == 330.0
    # Tokyo monthly CSV values are MW even though the human-facing chart uses 万kW.
    assert parsed_tokyo[0][1]["demand"] == 330.0
    assert parsed_tokyo[0][1]["solar"] == 90.0
    assert parsed_tokyo[0][1]["generation"] == 257.0
    assert parsed_tokyo[0][1]["measurementInterval"] == "30分値"
    assert unit_factor(["DATE", "TIME", "東京エリア需要"], OFFICIAL_SOURCES["東京"]["unit"]) == 0.1
    assert unit_factor(["DATE", "TIME", "関西エリア需要"], OFFICIAL_SOURCES["関西"]["unit"]) == 0.1
    assert unit_factor(["DATE", "TIME", "需要実績"], OFFICIAL_SOURCES["中国"]["unit"]) == 0.1

    kyushu = """DATE,TIME,当日実績(1時間値)(万kW),予測値(万kW),使用率(%),供給力(万kW)
2026/12/24,11:00,1000,1010,75,1300
2026/12/24,12:00,1010,1020,76,1320
"""
    parsed_kyushu = parse_official_csv(kyushu, "九州", now=now)
    assert len(parsed_kyushu) == 2
    assert parsed_kyushu[-1][1]["publishedSupply"] == 1320.0
    assert parsed_kyushu[-1][1]["measurementInterval"] == "1時間値"

    # All nine official feeds are requested individually; a single-area outage does not block others.
    from unittest.mock import patch
    sample = (
        "DATE,TIME,当日実績(万kW),供給力(万kW)\n"
        f"{now:%Y/%m/%d},{now:%H:%M},1000,1200\n"
    )
    def mocked_download(url: str, referer: str) -> str:
        if "juyo_02_" in url:
            raise OSError("simulated Tohoku outage")
        return sample
    with patch(__name__ + ".download_source", side_effect=mocked_download), patch(__name__ + ".download_page", return_value=""):
        payload = build_payload(now=now, log_context="SELF-TEST")
    assert len(payload["areaStatus"]) == 9
    assert {x["area"] for x in payload["areaStatus"]} == {a for a, _, _ in AREAS}
    assert next(x for x in payload["areaStatus"] if x["area"] == "東北")["status"] == "error"
    assert {x["area"] for x in payload["records"]} == {a for a, _, _ in AREAS if a != "東北"}
    assert all(x.get("sourceName") == OFFICIAL_SOURCES[x["area"]]["name"] for x in payload["areaStatus"])
    assert all(x.get("officialSource", "").startswith("https://") for x in payload["areaStatus"])
    assert all(x.get("source", "").startswith("https://") for x in payload["records"])

    # A prior-day feed row is retained only in lastAvailableRecords, never in today's records.
    yesterday = now - timedelta(days=1)
    old_sample = (
        "DATE,TIME,当日実績(万kW),供給力(万kW)\n"
        f"{yesterday:%Y/%m/%d},{yesterday:%H:%M},990,1190\n"
    )
    with patch(__name__ + ".download_source", return_value=old_sample), patch(__name__ + ".download_page", return_value=""):
        old_payload = build_payload(now=now, log_context="SELF-TEST")
    assert old_payload["records"] == []
    assert len(old_payload["lastAvailableRecords"]) == 9
    assert all(row["ts"].startswith("2026-12-23") for row in old_payload["lastAvailableRecords"])
    assert all(status["latest"] is None for status in old_payload["areaStatus"])
    assert not {x["area"] for x in old_payload["areaStatus"] if x["status"] == "error"}

    # When a provider publishes both today's actual and tomorrow's forecast,
    # the human-facing anchor label must win over the numerically newer date.
    hokuriku_page = """
    <a href="csv/juyo_05_20261223.csv"><img alt="本日の電力使用状況"></a>
    <a href="csv/juyo_05_20261224.csv"><img alt="翌日の電力使用予測"></a>
    """
    with patch(__name__ + ".download_page", return_value=hokuriku_page):
        assert discover_csv_url("北陸").endswith("juyo_05_20261223.csv")

    assert source_url("北海道", now) == "https://denkiyoho.hepco.co.jp/area/data/juyo_01_20261224.csv"
    assert source_url("東北", now) == "https://setsuden.nw.tohoku-epco.co.jp/common/demand/juyo_02_20261224.csv"
    assert source_url("東京", now).endswith("eria_jukyu_202612_03.csv")
    assert source_url("中部", now).endswith("juyo_cepco003.csv")
    assert source_url("北陸", now) == "https://www.rikuden.co.jp/nw/denki-yoho/csv/juyo_05_20261224.csv"
    assert source_url("関西", now).endswith("eria_jukyu_202612_06.csv")
    assert source_url("中国", now) == "https://www.energia.co.jp/nw/jukyuu/sys/eria_jukyu_202612_07.csv"
    assert OFFICIAL_SOURCES["北海道"]["discover"] == r"juyo_01_\d{8}\.csv"
    assert OFFICIAL_SOURCES["北陸"]["discover"] == r"juyo_05_\d{8}\.csv"
    assert OFFICIAL_SOURCES["東北"]["discover"] == r"juyo_02_\d{8}\.csv"
    assert OFFICIAL_SOURCES["四国"]["discover"] == r"juyo_08_\d{8}\.csv"
    assert OFFICIAL_SOURCES["九州"]["discover"] == r"juyo-hourly-\d{8}\.csv"
    assert source_url("四国", now).endswith("juyo_08_20261224.csv")
    assert source_url("九州", now).endswith("juyo-hourly-20261224.csv")

    # Even if the HTML page is unavailable, the two feeds with known date-based URLs
    # must still attempt their official CSV endpoints.
    for area in ("東北", "北陸"):
        with patch(__name__ + ".download_page", side_effect=OSError("simulated page outage")), patch(
            __name__ + ".download_source", return_value=sample
        ):
            _body, resolved_url = fetch_official_source(area, now)
        assert resolved_url == source_url(area, now)

    print("[OK] 9エリア公式CSVパーサー・公式URLフォールバック・時刻粒度維持テスト成功")


def main() -> int:
    if "--self-test" in sys.argv:
        self_test()
        return 0
    previous_data_path = None
    if "--previous-data" in sys.argv:
        index = sys.argv.index("--previous-data")
        if index + 1 >= len(sys.argv):
            raise SystemExit("--previous-data の後にファイルパスが必要です")
        previous_data_path = sys.argv[index + 1]
    try:
        payload = build_payload(previous_data_path)
    except Exception as exc:
        print(f"[ERROR] 公式需給CSVの取得に失敗しました: {exc}", file=sys.stderr)
        return 1
    if len(payload["areaStatus"]) != 9:
        raise SystemExit("9エリアすべての取得状態が揃っていません")
    temp = OUT + ".tmp"
    with open(temp, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    os.replace(temp, OUT)
    print(f"[OK] {len(payload['areas'])}エリア / 当日{len(payload['records'])}件 / 直近{len(payload['lastAvailableRecords'])}件を {OUT} に出力")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
