#!/usr/bin/env python3
"""Fetch official renewable-energy output-control outlooks for DENRYOKU.

The published values are qualitative statuses, not MW forecasts. Unknown values
stay unknown; generation output is never treated as curtailment.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import csv
import http.cookiejar
import io
import json
import re
import sys
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

JST = ZoneInfo("Asia/Tokyo")
OUT = Path("solar_outlook.json")
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
TIMEOUT = 25

SOURCES = {
    "北海道": ("https://denkiyoho.hepco.co.jp/renewable_energy_output_control_forecast.html", ["北海道本土", "北海道エリア"]),
    "東北": ("https://setsuden.nw.tohoku-epco.co.jp/graph.html", ["東北６県・新潟エリア", "東北6県・新潟エリア", "東北"]),
    "東京": ("https://www.tepco.co.jp/forecast/output-control.html", ["東京エリア", "東京"]),
    "中部": ("https://powergrid.chuden.co.jp/denkiyoho/", ["中部エリア", "中部"]),
    "北陸": ("https://www.rikuden.co.jp/nw/denki-yoho/", ["北陸エリア", "北陸"]),
    "関西": ("https://www.kansai-td.co.jp/consignment/renewable-energy/kansai/control/disclosure.html", ["関西エリア", "関西"]),
    "中国": ("https://www.energia.co.jp/nw/jukyuu/denkiyohou.html", ["中国エリア", "中国"]),
    "四国": ("https://www.yonden.co.jp/nw/renewable_energy/output_control/outlook/", ["四国エリア", "四国"]),
    "九州": ("https://www.kyuden.co.jp/td_power_usages/pc.html", ["九州本土", "九州エリア"]),
    "沖縄": ("https://www.okiden.co.jp/denki2/index.html#re-energy", ["沖縄本島", "沖縄"]),
}

# The order matters: match the longer, more specific labels first.
STATUS_RE = re.compile(
    r"当日指示予定(?:[（(](?:バイオマス|蓄電池)[）)])?"
    r"|指示実施(?:[（(](?:バイオマス|蓄電池)[）)])?"
    r"|可能性あり(?:[（(](?:バイオマス|蓄電池)[）)])?",
)
DATE_RE = re.compile(r"(?:(20\d{2})年)?\s*(\d{1,2})月\s*(\d{1,2})日")
DASHES = {"-", "－", "―", "ー", "‐", "–", "—", "−", "ｰ"}


class HtmlTables(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.tables: list[list[list[str]]] = []
        self._table: list[list[str]] | None = None
        self._row: list[str] | None = None
        self._cell: list[str] | None = None
        self.links: list[tuple[str, str]] = []
        self.all_text: list[str] = []
        self.resources: list[str] = []
        self.data_files: list[str] = []
        self.forecast_labels: str | None = None
        self._anchor_href: str | None = None
        self._anchor_text: list[str] | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attrs_map = dict(attrs)
        if attrs_map.get("data-loadfile"):
            self.data_files.append(attrs_map["data-loadfile"] or "")
        if attrs_map.get("data-forecast-label"):
            self.forecast_labels = attrs_map["data-forecast-label"]
        if tag in {"script", "iframe"} and attrs_map.get("src"):
            self.resources.append(attrs_map["src"] or "")
        elif tag == "link" and attrs_map.get("href"):
            self.resources.append(attrs_map.get("href") or "")
        if tag == "table":
            self._table = []
        elif tag == "tr" and self._table is not None:
            self._row = []
        elif tag in {"td", "th"} and self._row is not None:
            self._cell = []
        elif tag == "br":
            if self._cell is not None:
                self._cell.append(" ")
            if self._anchor_text is not None:
                self._anchor_text.append(" ")
        elif tag == "a":
            self._anchor_href = attrs_map.get("href")
            self._anchor_text = []

    def handle_data(self, data: str) -> None:
        self.all_text.append(data)
        if self._cell is not None:
            self._cell.append(data)
        if self._anchor_text is not None:
            self._anchor_text.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag in {"td", "th"} and self._cell is not None and self._row is not None:
            self._row.append(clean("".join(self._cell)))
            self._cell = None
        elif tag == "tr" and self._row is not None and self._table is not None:
            if self._cell is not None:
                self._row.append(clean("".join(self._cell)))
                self._cell = None
            self._table.append(self._row)
            self._row = None
        elif tag == "table" and self._table is not None:
            self.tables.append(self._table)
            self._table = None
        elif tag == "a" and self._anchor_text is not None:
            text = clean("".join(self._anchor_text))
            if self._anchor_href:
                self.links.append((text, self._anchor_href))
            self._anchor_href = None
            self._anchor_text = None


def clean(value: str) -> str:
    return re.sub(r"\s+", " ", unicodedata.normalize("NFKC", value or "")).strip()


def decode(raw: bytes) -> str:
    for encoding in ("utf-8-sig", "cp932", "shift_jis", "euc_jp"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def get_url(url: str, extra_headers: dict[str, str] | None = None) -> bytes:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": UA,
            "Accept": "text/html,application/pdf,application/xhtml+xml,*/*;q=0.8",
            "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
            "DNT": "1",
            **(extra_headers or {}),
        },
    )
    with urllib.request.urlopen(req, timeout=TIMEOUT) as response:
        data = response.read()
        if not data:
            raise RuntimeError("空の応答")
        return data


def get_url_session(
    url: str,
    opener: urllib.request.OpenerDirector,
    extra_headers: dict[str, str] | None = None,
) -> bytes:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": UA,
            "Accept": "text/html,application/xhtml+xml,application/javascript,text/javascript,*/*;q=0.8",
            "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
            "DNT": "1",
            **(extra_headers or {}),
        },
    )
    with opener.open(req, timeout=TIMEOUT) as response:
        data = response.read()
        if not data:
            raise RuntimeError("空の応答")
        return data




def parse_day_matches(text: str, today: date, min_days: int = -1, max_days: int = 5) -> list[date]:
    found: list[date] = []
    for match in DATE_RE.finditer(unicodedata.normalize("NFKC", text or "")):
        year_text, month_text, day_text = match.groups()
        month, day_num = int(month_text), int(day_text)
        years = [int(year_text)] if year_text else [today.year, today.year + 1, today.year - 1]
        candidates: list[date] = []
        for year in years:
            try:
                candidates.append(date(year, month, day_num))
            except ValueError:
                pass
        if not candidates:
            continue
        selected = min(candidates, key=lambda item: abs((item - today).days))
        if min_days <= (selected - today).days <= max_days and selected not in found:
            found.append(selected)
    return found


def status_from_cell(cell: str) -> list[str]:
    value = clean(cell)
    compact = re.sub(r"\s+", "", value)
    if compact and all(char in DASHES for char in compact):
        return ["－"]
    return [clean(match.group(0)) for match in STATUS_RE.finditer(value)]


def all_status_tokens(text: str) -> list[str]:
    value = clean(text)
    token_re = re.compile(
        r"当日指示予定(?:[（(](?:バイオマス|蓄電池)[）)])?"
        r"|指示実施(?:[（(](?:バイオマス|蓄電池)[）)])?"
        r"|可能性あり(?:[（(](?:バイオマス|蓄電池)[）)])?"
        r"|(?<!\S)[-－―ー‐–—−ｰ]+(?!\S)"
    )
    return [clean(match.group(0)) for match in token_re.finditer(value)]


def normalize_status(value: str) -> dict[str, str]:
    s = clean(value).replace("(", "（").replace(")", "）")
    s = s.replace(" ", "")
    if (s and all(char in DASHES for char in s)) or s in {"なし", "出力制御なし"}:
        return {"status": "－", "label": "抑制見込みなし", "kind": "none"}
    if "バイオマス" in s:
        base = "可能性あり" if s.startswith("可能性あり") else "当日指示予定" if s.startswith("当日指示予定") else "指示実施"
        return {"status": s, "label": base + "（バイオマスのみ）", "kind": "biomass"}
    if "蓄電池" in s:
        base = "可能性あり" if s.startswith("可能性あり") else "当日指示予定" if s.startswith("当日指示予定") else "指示実施"
        return {"status": s, "label": base + "（蓄電池のみ）", "kind": "battery"}
    if s == "可能性あり":
        return {"status": s, "label": "可能性あり", "kind": "possible"}
    if s == "当日指示予定":
        return {"status": s, "label": "当日指示予定", "kind": "instruction"}
    if s == "指示実施":
        return {"status": s, "label": "指示実施", "kind": "instruction"}
    return {"status": s, "label": s or "未取得", "kind": "unknown"}


def is_relevant_table(rows: list[list[str]]) -> bool:
    joined = " ".join(cell for row in rows for cell in row)
    return "出力制御" in joined or "再生可能エネルギー" in joined


def row_matches_area(row: list[str], aliases: list[str]) -> bool:
    combined = clean(" ".join(row)).replace(" ", "")
    return any(clean(alias).replace(" ", "") in combined for alias in aliases)


def get_rows_forecast(
    tables: list[list[list[str]]],
    aliases: list[str],
    today: date,
    allow_unlabelled_single_row: bool,
    published_date: date | None = None,
) -> tuple[dict[date, dict[str, str]], bool]:
    """Extract statuses from official table rows, associating them with dated columns."""
    for rows in tables:
        if not rows or not is_relevant_table(rows):
            continue
        candidates: list[tuple[int, int, list[str]]] = []
        for row_index, row in enumerate(rows):
            statuses: list[str] = []
            for cell in row:
                statuses.extend(status_from_cell(cell))
            if not statuses:
                continue
            if row_matches_area(row, aliases):
                candidates.append((3, row_index, statuses))
            elif allow_unlabelled_single_row:
                candidates.append((1, row_index, statuses))
        if candidates:
            candidates.sort(key=lambda item: item[0], reverse=True)
            best_score, best_index, best = candidates[0]
            # Avoid interpreting several unrelated legend rows as one forecast.
            if best_score == 1:
                top = [item for item in candidates if item[0] == 1]
                if len(top) != 1:
                    continue
            # Forecast dates live in table headers before the area/status row.
            # Excluding date text in PDF links/updated labels prevents date shifts.
            table_dates: list[date] = []
            for header_row in rows[:best_index]:
                for cell in header_row:
                    for day in parse_day_matches(cell, today):
                        if day not in table_dates and 0 <= (day - today).days <= 5:
                            table_dates.append(day)
            table_dates.sort()
            # A few utility tables split the "current day" date into a
            # separate visual header outside the status table. When the row
            # has exactly one more status than dated columns, align the
            # publisher's same-day update date as the missing first column.
            if (
                published_date is not None
                and published_date not in table_dates
                and 0 <= (published_date - today).days <= 1
                and len(best) == len(table_dates) + 1
                and (not table_dates or published_date < table_dates[0])
            ):
                table_dates.insert(0, published_date)
            if table_dates and len(best) >= 1:
                mapping: dict[date, dict[str, str]] = {}
                for target, status in zip(table_dates, best):
                    mapping[target] = normalize_status(status)
                return mapping, True
    return {}, False


def extract_page_updated(text: str, today: date) -> str | None:
    patterns = [
        r"更新日時\s*[:：]?\s*((?:20\d{2}年)?\s*\d{1,2}月\s*\d{1,2}日(?:\s*\d{1,2}時(?:\d{1,2}分)?)?)",
        r"（\s*((?:20\d{2}年)?\s*\d{1,2}月\s*\d{1,2}日\s*\d{1,2}時(?:\d{1,2}分)?)(?:発表|更新)\s*）",
        r"((?:20\d{2}年)?\s*\d{1,2}月\s*\d{1,2}日\s*\d{1,2}時(?:\d{1,2}分)?)(?:発表|更新)",
    ]
    for pattern in patterns:
        m = re.search(pattern, unicodedata.normalize("NFKC", text or ""))
        if m:
            return clean(m.group(1))
    return None


def _date_from_chubu_cell(value: str) -> date:
    digits = re.sub(r"\D", "", clean(value))
    match = re.search(r"(20\d{2})(\d{2})(\d{2})", digits)
    if not match:
        raise RuntimeError(f"中部公式CSVの日付形式が不正です: {value!r}")
    return date(int(match.group(1)), int(match.group(2)), int(match.group(3)))


def parse_chubu_csv_text(csv_text: str, source_url: str, page_url: str) -> dict[str, Any]:
    """Parse the exact CSV and columns used by Chubu PG's official page JavaScript."""
    rows = list(csv.reader(io.StringIO(csv_text.lstrip("\ufeff"))))
    if len(rows) < 4:
        raise RuntimeError(f"中部公式出力制御CSVの行数が不足しています: {len(rows)}")
    forecast: dict[date, dict[str, str]] = {}
    for row_index in range(1, 4):
        row = rows[row_index]
        if len(row) < 4:
            raise RuntimeError(f"中部公式CSV {row_index + 1}行目の列数が不足しています: {row!r}")
        target = _date_from_chubu_cell(row[1])
        raw_status = clean(row[3])
        if not raw_status:
            value = empty_slot("未掲載")
        else:
            value = normalize_status(raw_status)
        forecast[target] = value
    if not forecast:
        raise RuntimeError("中部公式CSVに3日分の見通しがありません")

    update_text = clean(rows[0][0]) if rows[0] else ""
    updated = update_text or None
    if update_text:
        match = re.search(r"(20\d{2})(\d{2})(\d{2})(\d{2})?(\d{2})?", re.sub(r"\D", "", update_text))
        if match:
            updated = f"{match.group(1)}-{match.group(2)}-{match.group(3)}"
            if match.group(4) and match.group(5):
                updated += f" {match.group(4)}:{match.group(5)}"

    return {
        "area": "中部",
        "sourceUrl": source_url,
        "sourcePageUrl": page_url,
        "sourceUpdated": updated,
        "available": True,
        "forecast": forecast,
        "fetchStatus": "ok",
        "error": None,
    }


def parse_chubu(today: date) -> dict[str, Any]:
    """Fetch saiene_shutsuryoku_seigyo.csv via Chubu PG's official CSV endpoint."""
    page_url = SOURCES["中部"][0]
    endpoint = urllib.parse.urljoin(page_url, "/denkiyoho/resource/php/getCsv.php")
    source_url = endpoint + "?" + urllib.parse.urlencode({"file": "saiene_shutsuryoku_seigyo.csv"})
    raw = get_url(
        source_url,
        extra_headers={
            "Referer": page_url,
            "X-Requested-With": "XMLHttpRequest",
        },
    )
    csv_text = decode(raw)
    result = parse_chubu_csv_text(csv_text, source_url, page_url)
    print(
        "[OK] 中部: 公式出力制御CSV "
        + ", ".join(
            f"{key.isoformat()}={value['label']}"
            for key, value in sorted(result["forecast"].items())
        )
    )
    return result


def parse_tokyo_csv_text(csv_text: str, source_url: str, page_url: str) -> dict[str, Any]:
    """Parse the official TEPCO three-day outlook CSV using the fields its JS displays."""
    lines = [line.strip() for line in csv_text.lstrip("\ufeff").splitlines() if line.strip()]
    rows = list(csv.reader(lines))
    if len(rows) < 2:
        raise RuntimeError(f"東京公式出力制御CSVにデータ行がありません: {len(rows)}")
    data = rows[1]  # output-control.js uses lines.slice(1)[0]
    if len(data) < 10:
        raise RuntimeError(f"東京公式出力制御CSVの列数が不足しています: {len(data)}")

    forecast: dict[date, dict[str, str]] = {}
    for date_index, status_index in ((1, 3), (4, 6), (7, 9)):
        raw_date = re.sub(r"\D", "", clean(data[date_index]))
        if len(raw_date) < 8:
            raise RuntimeError(f"東京公式CSVの日付形式が不正です: {data[date_index]!r}")
        try:
            target = datetime.strptime(raw_date[:8], "%Y%m%d").date()
        except ValueError as exc:
            raise RuntimeError(f"東京公式CSVの日付が不正です: {data[date_index]!r}") from exc
        raw_status = clean(data[status_index])
        forecast[target] = normalize_status(raw_status) if raw_status else empty_slot("未掲載")

    update_text = re.sub(r"\D", "", clean(data[0]))
    source_updated = update_text or None
    if len(update_text) >= 12:
        source_updated = (
            f"{update_text[0:4]}-{update_text[4:6]}-{update_text[6:8]} "
            f"{update_text[8:10]}:{update_text[10:12]}"
        )
    return {
        "area": "東京",
        "sourceUrl": source_url,
        "sourcePageUrl": page_url,
        "sourceUpdated": source_updated,
        "available": True,
        "forecast": forecast,
        "fetchStatus": "ok",
        "error": None,
    }


def parse_tokyo(today: date) -> dict[str, Any]:
    """Read the CSV explicitly referenced by TEPCO's official output-control.js."""
    candidate_urls = [
        "https://www.tepco.co.jp/forecast/output-control.html",
        "https://www4.tepco.co.jp/forecast/output-control.html",
    ]
    page_headers = {
        "Referer": "https://www.tepco.co.jp/forecast/",
        "Origin": "https://www.tepco.co.jp",
        "Sec-Fetch-Dest": "document",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Site": "same-origin",
        "Upgrade-Insecure-Requests": "1",
    }
    errors = []
    for page_url in candidate_urls:
        try:
            cookie_jar = http.cookiejar.CookieJar()
            opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cookie_jar))
            html = decode(get_url_session(page_url, opener, extra_headers=page_headers))
            parser = HtmlTables()
            parser.feed(html)

            js_paths = [
                value for value in parser.resources
                if "output-control.js" in value
            ]
            csv_path = "/forecast/html/images/saiene_mitoshi_jukyu.csv"
            if js_paths:
                script_url = urllib.parse.urljoin(page_url, js_paths[0])
                script_text = decode(get_url_session(
                    script_url,
                    opener,
                    extra_headers={
                        "Referer": page_url,
                        "Origin": "https://www.tepco.co.jp",
                        "Accept": "application/javascript,text/javascript,*/*;q=0.8",
                        "Sec-Fetch-Dest": "script",
                        "Sec-Fetch-Mode": "no-cors",
                        "Sec-Fetch-Site": "same-origin",
                    },
                ))
                csv_match = re.search(r"csvPath\s*=\s*['\"]([^'\"]+)['\"]", script_text)
                if csv_match:
                    csv_path = csv_match.group(1)

            csv_url = urllib.parse.urljoin(page_url, csv_path)
            csv_bytes = get_url_session(
                csv_url,
                opener,
                extra_headers={
                    "Referer": page_url,
                    "Origin": "https://www.tepco.co.jp",
                    "Accept": "text/csv,text/plain,*/*;q=0.8",
                    "Sec-Fetch-Dest": "empty",
                    "Sec-Fetch-Mode": "cors",
                    "Sec-Fetch-Site": "same-origin",
                },
            )
            result = parse_tokyo_csv_text(decode(csv_bytes), csv_url, page_url)
            print(
                "[OK] 東京: 公式CSV "
                + ", ".join(
                    f"{key.isoformat()}={value['label']}"
                    for key, value in sorted(result["forecast"].items())
                )
            )
            return result
        except Exception as exc:
            errors.append(f"{page_url}: {type(exc).__name__}: {exc}")
    raise RuntimeError("東京公式CSV取得失敗: " + " / ".join(errors))



def parse_kansai_csv_text(
    csv_text: str,
    forecast_labels: dict[str, Any] | list[Any],
    today: date,
    source_url: str,
    page_url: str,
) -> dict[str, Any]:
    """Parse Kansai TD's official saiene_mitoshi.csv + page-owned label map."""
    if isinstance(forecast_labels, list):
        label_map = {str(index): value for index, value in enumerate(forecast_labels)}
    elif isinstance(forecast_labels, dict):
        label_map = {str(key): value for key, value in forecast_labels.items()}
    else:
        raise RuntimeError("関西公式ページの forecast-label は配列またはオブジェクトである必要があります")

    rows = list(csv.reader(io.StringIO(csv_text.lstrip("\ufeff"))))
    if len(rows) < 3:
        raise RuntimeError(f"関西公式見通しCSVの行数が不足しています: {len(rows)}")

    published_text = ",".join(rows[0]).strip()
    date_row = [clean(value) for value in rows[1] if clean(value)]
    status_row = [clean(value) for value in rows[2]]
    if len(date_row) < 3 or len(status_row) < 3:
        raise RuntimeError(
            f"関西公式見通しCSVに3日分の列がありません: dates={date_row} statuses={status_row}"
        )

    mapping: dict[date, dict[str, str]] = {}
    for raw_date, raw_code in zip(date_row[:3], status_row[:3]):
        try:
            target = datetime.strptime(raw_date, "%Y%m%d").date()
        except ValueError as exc:
            raise RuntimeError(f"関西公式見通しCSVの日付が不正です: {raw_date}") from exc
        if not raw_code:
            continue
        try:
            code = str(int(raw_code))
        except ValueError as exc:
            raise RuntimeError(f"関西公式見通しCSVのコードが不正です: {raw_code}") from exc
        label = label_map.get(code)
        if not isinstance(label, str) or not label.strip():
            raise RuntimeError(f"関西公式ページのラベル辞書にコード {code} がありません")
        mapping[target] = normalize_status(label)

    if not mapping:
        raise RuntimeError("関西公式見通しCSVから有効なステータスを取得できませんでした")

    published = None
    if len(rows[0]) >= 2 and re.fullmatch(r"20\d{6}", clean(rows[0][0])):
        try:
            published_day = datetime.strptime(clean(rows[0][0]), "%Y%m%d").date()
            published = published_day.strftime("%Y年%-m月%-d日") + " " + clean(rows[0][1])[:2] + ":" + clean(rows[0][1])[2:4]
        except ValueError:
            published = published_text or None

    return {
        "area": "関西",
        "sourceUrl": source_url,
        "sourcePageUrl": page_url,
        "sourceUpdated": published or published_text or None,
        "available": True,
        "forecast": mapping,
        "fetchStatus": "ok",
        "error": None,
    }


def parse_kansai(today: date) -> dict[str, Any]:
    """Fetch the official CSV that the Kansai page's own JavaScript renders."""
    page_url = SOURCES["関西"][0]
    html = decode(get_url(page_url))
    parser = HtmlTables()
    parser.feed(html)

    if not parser.forecast_labels:
        raise RuntimeError("関西公式ページの data-forecast-label 辞書を検出できませんでした")
    try:
        raw_labels = json.loads(parser.forecast_labels)
    except json.JSONDecodeError as exc:
        raise RuntimeError("関西公式ページの forecast-label がJSONではありません") from exc
    if isinstance(raw_labels, list):
        forecast_labels = {str(index): value for index, value in enumerate(raw_labels)}
    elif isinstance(raw_labels, dict):
        forecast_labels = {str(key): value for key, value in raw_labels.items()}
    else:
        raise RuntimeError(f"関西公式ページの forecast-label 形式が不正です: {type(raw_labels).__name__}")

    data_urls = [
        urllib.parse.urljoin(page_url, value)
        for value in parser.data_files
        if "saiene_mitoshi.csv" in value
    ]
    if not data_urls:
        # Official page data-loadfile attribute used by its Vue loader.
        data_urls = ["https://www.kansai-td.co.jp/yamasou/saiene_mitoshi.csv"]

    last_error: Exception | None = None
    for data_url in data_urls:
        try:
            csv_text = decode(get_url(data_url))
            result = parse_kansai_csv_text(
                csv_text, forecast_labels, today, data_url, page_url
            )
            dates = sorted(result["forecast"])
            if not dates:
                raise RuntimeError("関西公式CSVに日付がありません")
            print(
                "[OK] 関西: 公式CSV "
                + ", ".join(
                    f"{key.isoformat()}={value['label']}"
                    for key, value in sorted(result["forecast"].items())
                )
            )
            return result
        except Exception as exc:
            last_error = exc
    raise RuntimeError(f"関西公式CSVの解析に失敗しました: {last_error}")


def parse_regular_source(
    area: str,
    url: str,
    aliases: list[str],
    today: date,
    extra_headers: dict[str, str] | None = None,
    opener: urllib.request.OpenerDirector | None = None,
) -> dict[str, Any]:
    raw = (
        get_url_session(url, opener, extra_headers=extra_headers)
        if opener is not None
        else get_url(url, extra_headers=extra_headers)
    )
    html = decode(raw)
    parser = HtmlTables()
    parser.feed(html)
    page_updated = extract_page_updated(re.sub(r"<[^>]+>", " ", html), today)
    published_dates = parse_day_matches(page_updated or "", today)
    forecast, available = get_rows_forecast(
        parser.tables,
        aliases,
        today,
        allow_unlabelled_single_row=area in {"東京", "中部", "北陸", "関西", "中国", "四国", "沖縄", "北海道"},
        published_date=published_dates[0] if published_dates else None,
    )
    if not available:
        relevant = [
            [" | ".join(row) for row in table[:8]]
            for table in parser.tables
            if is_relevant_table(table)
        ][:4]
        flat = clean(" ".join(parser.all_text))
        position = flat.find("出力制御")
        snippet = flat[max(0, position - 120):position + 900] if position >= 0 else flat[:600]
        print(f"[DEBUG] {area}: tables={len(parser.tables)} relevant={relevant} resources={parser.resources[:30]} text={snippet[:1100]}")
    if area in {"北海道", "北陸", "四国", "九州"}:
        forecast_summary = {k.isoformat(): v.get("status") for k, v in forecast.items()}
        print(f"[DEBUG] {area}: published={page_updated} forecast={forecast_summary}")
    return {
        "area": area,
        "sourceUrl": url,
        "sourceUpdated": page_updated,
        "available": available,
        "forecast": forecast,
        "fetchStatus": "ok" if available else "unparsed",
        "error": None if available else "公式ページ内で日付付きの出力制御ステータス表を検出できませんでした",
    }


def parse_kyushu(today: date) -> dict[str, Any]:
    """Read Kyuden's current electricity forecast page, with its temporary page as fallback.

    The short-term renewable output-control outlook is now embedded in
    td_power_usages/pc.html. The old temporary URL is retained only as a
    fallback because the utility has used it during maintenance periods.
    """
    aliases = SOURCES["九州"][1]
    candidates = [
        "https://www.kyuden.co.jp/td_power_usages/pc.html",
        "https://www.kyuden.co.jp/td/power-usages/temporary.html",
    ]
    errors: list[str] = []
    for page_url in candidates:
        try:
            result = parse_regular_source("九州", page_url, aliases, today)
            if result.get("available") and result.get("forecast"):
                result["sourceUrl"] = page_url
                result["sourcePageUrl"] = page_url
                summary = {
                    key.isoformat(): value.get("status")
                    for key, value in sorted(result["forecast"].items())
                }
                print(f"[OK] 九州: 九州本土の公式見通し {summary} ({page_url})")
                return result
            errors.append(
                f"{page_url}: {result.get('error') or '日付付きの九州本土見通しを検出できません'}"
            )
        except Exception as exc:
            errors.append(f"{page_url}: {type(exc).__name__}: {exc}")
    raise RuntimeError("九州電力送配電の公式見通しを取得できません: " + " / ".join(errors))


def parse_okinawa(today: date) -> dict[str, Any]:
    """Try the official Okinawa pages and their legacy route with a shared session."""
    # All URLs below stay on Okinawa Electric's official domain. Some edge
    # configurations return different responses for the canonical path,
    # trailing-slash path, legacy page, or non-www redirect.
    candidates = [
        # The public /denki/ route is also used by Okinawa Electric's denki-yohou pages.
        "https://www.okiden.co.jp/denki/",
        "https://okiden.co.jp/denki/",
        "https://www.okiden.co.jp/denki/index.html",
        "https://www.okiden.co.jp/denki2/index.html",
        "https://www.okiden.co.jp/denki2/",
        "https://okiden.co.jp/denki2/index.html",
        "http://www.okiden.co.jp/denki2/index.html",
    ]
    errors: list[str] = []
    cookie_jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cookie_jar))
    landing_pages = [
        "https://www.okiden.co.jp/",
        "https://www.okiden.co.jp/denki/",
        "https://www.okiden.co.jp/business-support/purchase/control/",
    ]
    landing_page = landing_pages[0]
    for seed in landing_pages:
        try:
            get_url_session(
                seed,
                opener,
                extra_headers={
                    "Referer": "https://www.okiden.co.jp/",
                    "Sec-Fetch-Dest": "document",
                    "Sec-Fetch-Mode": "navigate",
                    "Sec-Fetch-Site": "same-origin",
                    "Upgrade-Insecure-Requests": "1",
                    "Cache-Control": "no-cache",
                },
            )
            landing_page = seed
            break
        except Exception as exc:
            errors.append(f"公式ページCookie取得 {seed}: {type(exc).__name__}: {exc}")

    for page_url in candidates:
        try:
            result = parse_regular_source(
                "沖縄",
                page_url,
                ["沖縄本島", "沖縄"],
                today,
                extra_headers={
                    "Referer": landing_page,
                    "Origin": "https://www.okiden.co.jp",
                    "Sec-Fetch-Dest": "document",
                    "Sec-Fetch-Mode": "navigate",
                    "Sec-Fetch-Site": "same-origin",
                    "Upgrade-Insecure-Requests": "1",
                    "Cache-Control": "no-cache",
                    "Pragma": "no-cache",
                },
                opener=opener,
            )
            if result.get("available") and result.get("forecast"):
                result["sourcePageUrl"] = page_url + "#re-energy"
                print(f"[OK] 沖縄: 公式でんき予報ページ {page_url} から出力制御見通しを取得")
                return result
            errors.append(f"{page_url}: {result.get('error') or '日付付き見通し表を検出できません'}")
        except Exception as exc:
            errors.append(f"{page_url}: {type(exc).__name__}: {exc}")
    raise RuntimeError("沖縄電力の公式見通しページを取得できません: " + " / ".join(errors)[:1800])


def extract_labeled_update(text: str) -> str | None:
    """Return a source update date only when it is explicitly labeled as such."""
    normalized = unicodedata.normalize("NFKC", text or "")
    match = re.search(
        r"(?:更新|公表|発表|公開)(?:日時|日)\s*[:：]?\s*"
        r"(20\d{2}[年/.-]\s*\d{1,2}[月/.-]\s*\d{1,2}日?"
        r"(?:\s*\d{1,2}[:時]\s*\d{1,2}分?)?)",
        normalized,
        flags=re.IGNORECASE,
    )
    return clean(match.group(1)) if match else None


def extract_tohoku_announcement_date(text: str, today: date) -> date | None:
    """Extract the publication date printed above Tohoku's forecast table."""
    normalized = unicodedata.normalize("NFKC", text or "")
    match = re.search(
        r"(?:(20\d{2})年)?\s*(\d{1,2})月\s*(\d{1,2})日"
        r"\s*\d{1,2}時\s*\d{1,2}分?\s*発表",
        normalized,
    )
    if not match:
        return None
    year_text, month_text, day_text = match.groups()
    month, day_num = int(month_text), int(day_text)
    years = [int(year_text)] if year_text else [today.year, today.year - 1, today.year + 1]
    candidates: list[date] = []
    for year in years:
        try:
            candidates.append(date(year, month, day_num))
        except ValueError:
            continue
    return min(candidates, key=lambda item: abs((item - today).days)) if candidates else None


def parse_tohoku_forecast_dates(text: str, today: date) -> list[date]:
    """Remove the image's publication stamp before mapping its three forecast columns."""
    dates = parse_day_matches(text, today, min_days=-1, max_days=5)
    publication_date = extract_tohoku_announcement_date(text, today)
    # A dated notice plus three forecast columns yields four distinct dates
    # when the notice is from the previous day. The old code took dates[:3],
    # incorrectly treating the publication date as the first forecast day.
    if publication_date and len(dates) >= 4 and publication_date in dates:
        dates = [value for value in dates if value != publication_date]
    return dates



def build_tohoku_forecast_mapping(
    forecast_dates: list[date], status_tokens: list[str]
) -> tuple[dict[date, dict[str, str]], bool]:
    """Keep only dated columns that OCR actually read; never invent the unread slot."""
    count = min(3, len(forecast_dates), len(status_tokens))
    if count < 2:
        raise RuntimeError(
            f"東北の公式見通しを2日分以上読み取れません: "
            f"dates={forecast_dates}, statuses={status_tokens}"
        )
    mapping = {
        target: normalize_status(status)
        for target, status in zip(forecast_dates[:count], status_tokens[:count])
    }
    return mapping, count < 3

def parse_tohoku(today: date) -> dict[str, Any]:
    """Read Tohoku's official forecast GIF first, then fall back to its dated PDF notices."""
    page_url = "https://setsuden.nw.tohoku-epco.co.jp/graph.html"
    primary_errors: list[str] = []
    try:
        html = decode(get_url(page_url, extra_headers={
            "Referer": "https://nw.tohoku-epco.co.jp/",
            "Cache-Control": "no-cache",
        }))
        # The outlook is published as an image, not an HTML table. Resolve its
        # current URL from the official page rather than hard-coding a filename.
        image_match = re.search(
            r"""(?:src|data-src)=["']([^"']*(?:seigyo|mitoshi)[^"']*\.(?:gif|png|jpe?g)(?:\?[^"']*)?)["']""",
            html,
            flags=re.I,
        )
        image_url = urllib.parse.urljoin(page_url, image_match.group(1)) if image_match else (
            "https://setsuden.nw.tohoku-epco.co.jp/common/demand/seigyo_mitoshi.gif"
        )
        image_headers = {
            "Referer": page_url,
            "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
            "Cache-Control": "no-cache, no-store, max-age=0",
            "Pragma": "no-cache",
        }
        # The utility can update the GIF in place at the same URL. Add a
        # timestamp query parameter so CDN/proxy caches do not keep an older
        # two-day image after the forecast has rolled forward.
        cache_token = datetime.now(JST).strftime("%Y%m%d%H%M%S")
        separator = "&" if "?" in image_url else "?"
        cache_busted_url = f"{image_url}{separator}_pgm_refresh={cache_token}"
        try:
            image_bytes = get_url(cache_busted_url, extra_headers=image_headers)
            print(f"[SOURCE] 東北: 最新見通しGIFをキャッシュ回避して取得 ({cache_token})")
        except Exception as cache_exc:
            print(f"[WARN] 東北: キャッシュ回避URL失敗、通常URLへ再試行: {type(cache_exc).__name__}: {cache_exc}")
            image_bytes = get_url(image_url, extra_headers=image_headers)
        # The region caption is HTML text below this dedicated forecast image.
        # Validate the official page and image identity, then OCR the whole image.
        import subprocess
        from PIL import Image, ImageEnhance, ImageOps
        image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
        if not (
            "再生可能エネルギー出力制御見通し" in html
            and ("東北６県・新潟エリア" in html or "東北6県・新潟エリア" in html)
            and "seigyo_mitoshi" in image_url.lower()
        ):
            raise RuntimeError("公式ページ上で東北エリア見通し画像を確認できません")
        scale = max(2, min(4, 1800 // max(1, image.width)))
        enlarged = image.resize((image.width * scale, image.height * scale))
        gray = ImageOps.autocontrast(ImageOps.grayscale(enlarged))
        variants = [gray, ImageEnhance.Contrast(gray).enhance(1.8),
                    gray.point(lambda px: 255 if px > 170 else 0)]
        ocr_candidates: list[str] = []
        for variant in variants:
            image_buffer = io.BytesIO()
            variant.save(image_buffer, format="PNG")
            for psm in ("6", "11", "12"):
                result = subprocess.run(
                    ["tesseract", "stdin", "stdout", "-l", "jpn+eng", "--psm", psm],
                    input=image_buffer.getvalue(), stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE, check=True, timeout=30,
                ).stdout.decode("utf-8", errors="replace")
                ocr_candidates.append(result)
        def score_ocr(candidate: str) -> tuple[int, int]:
            found_dates = len(parse_day_matches(candidate, today, min_days=-1, max_days=5))
            found_statuses = len(all_status_tokens(candidate))
            return (min(found_dates, 3) + min(found_statuses, 3), found_dates)
        ocr = max(ocr_candidates, key=score_ocr)
        lines = [clean(line) for line in unicodedata.normalize("NFKC", ocr).splitlines() if clean(line)]
        row_index = next(
            (i for i, line in enumerate(lines)
             if "東北" in line and ("新潟" in line or "６県" in line or "6県" in line)),
            -1,
        )
        if row_index < 0:
            row_index = next((i for i, line in enumerate(lines) if "東北" in line), -1)
        # A missing OCR label is expected: the official HTML caption identifies
        # this image as the Tohoku outlook, so use all text in the image.
        row_text = (" ".join(lines[max(0, row_index - 1):row_index + 3])
                    if row_index >= 0 else clean(" ".join(lines)))
        date_text = ocr
        slash_dates = re.findall(r"(?<!\d)(\d{1,2})\s*/\s*(\d{1,2})(?!\d)", ocr)
        if slash_dates:
            date_text += " " + " ".join(f"{month}月{day}日" for month, day in slash_dates)
        dates = parse_tohoku_forecast_dates(date_text, today)
        tokens = all_status_tokens(row_text)
        if len(dates) < 2 or len(tokens) < 2:
            best_text = max(ocr_candidates, key=score_ocr)
            date_text = best_text
            slash_dates = re.findall(r"(?<!\d)(\d{1,2})\s*/\s*(\d{1,2})(?!\d)", best_text)
            if slash_dates:
                date_text += " " + " ".join(f"{month}月{day}日" for month, day in slash_dates)
            dates = parse_tohoku_forecast_dates(date_text, today)
            tokens = all_status_tokens(best_text)
        # Two correctly dated columns are more useful than reverting the whole
        # area to an old PDF. Any unread third column is explicitly left
        # unpublished by build_area_output; it is never inferred as "no control".
        mapping, is_partial = build_tohoku_forecast_mapping(dates, tokens)
        updated = extract_labeled_update(html)
        coverage = f"{len(mapping)}/3日分"
        print(
            f"[OK] 東北: 公式GIF OCR {image_url} ({coverage}) "
            f"{ {key.isoformat(): value.get('status') for key, value in mapping.items()} }"
        )
        return {
            "area": "東北",
            "sourceUrl": image_url,
            "sourcePageUrl": page_url,
            "sourceUpdated": updated,
            "available": True,
            "forecast": mapping,
            "fetchStatus": "partial" if is_partial else "ok",
            "error": "公式GIFから読み取れた日付分のみ表示。未読列は未掲載扱いです" if is_partial else None,
        }
    except Exception as exc:
        primary_errors.append(f"{type(exc).__name__}: {exc}")
        print(f"[WARN] 東北: 公式GIF取得/OCRに失敗、PDFへフォールバック: {primary_errors[-1]}")

    # Fallback: use the dated official announcement/PDF if the live image
    # cannot be downloaded or OCR does not confidently identify three columns.
    listing_url = "https://nw.tohoku-epco.co.jp/information/index.html"
    listing_parser = HtmlTables()
    listing_parser.feed(decode(get_url(listing_url)))
    article_candidates: list[tuple[date, str, str]] = []
    for title, href in listing_parser.links:
        full_url = urllib.parse.urljoin(listing_url, href)
        if "出力制御見通し" not in title and "出力制御見通し" not in full_url:
            continue
        match = re.search(r"(20\d{2})年\s*(\d{1,2})月\s*(\d{1,2})日", title)
        if match:
            try:
                published = date(int(match.group(1)), int(match.group(2)), int(match.group(3)))
            except ValueError:
                published = date.min
        else:
            published = date.min
        article_candidates.append((published, title, full_url))
    if not article_candidates:
        raise RuntimeError(
            "公式GIF取得/OCRに失敗し、お知らせ一覧からも出力制御見通しを検出できません: "
            + " / ".join(primary_errors)
        )
    article_candidates.sort(key=lambda item: (item[0], item[2]), reverse=True)
    published, title, article_url = article_candidates[0]
    pdf_url = article_url if ".pdf" in article_url.lower() else ""
    if not pdf_url:
        article_parser = HtmlTables()
        article_parser.feed(decode(get_url(article_url)))
        pdf_links = [
            (link_title, urllib.parse.urljoin(article_url, href))
            for link_title, href in article_parser.links if ".pdf" in href.lower()
        ]
        if not pdf_links:
            raise RuntimeError("最新のお知らせ本文からPDFを検出できませんでした")
        preferred = [
            item for item in pdf_links
            if "出力制御見通し" in item[0] or "出力制御見通し" in item[1]
        ]
        pdf_url = (preferred or pdf_links)[0][1]
    pdf_bytes = get_url(pdf_url)
    try:
        from pypdf import PdfReader  # type: ignore
    except Exception as exc:
        raise RuntimeError("PDF解析ライブラリ pypdf がありません") from exc
    reader = PdfReader(io.BytesIO(pdf_bytes))
    pdf_text = "\n".join(page.extract_text() or "" for page in reader.pages)
    normalized = clean(pdf_text)
    aliases = ("東北６県・新潟エリア", "東北6県・新潟エリア")
    position = max((normalized.find(alias) for alias in aliases), default=-1)
    if position < 0:
        raise RuntimeError("東北エリアの対象行をPDF内で検出できませんでした")
    statuses = all_status_tokens(normalized[position:position + 220])
    all_dates = parse_day_matches(pdf_text, today, min_days=-7)
    issue_date = published if published != date.min else (all_dates[0] if len(all_dates) >= 2 else date.min)
    forecast_dates = [d for d in all_dates if d != issue_date]
    if len(forecast_dates) >= 3 and len(statuses) >= 3:
        mapping = {d: normalize_status(s) for d, s in zip(forecast_dates[-3:], statuses[:3])}
    elif forecast_dates and statuses:
        mapping = {d: normalize_status(s) for d, s in zip(forecast_dates, statuses)}
    else:
        raise RuntimeError(
            f"PDFから対象日と出力制御ステータスを抽出できません: dates={forecast_dates}, statuses={statuses}"
        )
    is_stale = issue_date != date.min and (today - issue_date).days > 1
    return {
        "area": "東北",
        "sourceUrl": pdf_url,
        "sourcePageUrl": article_url,
        "sourceUpdated": issue_date.isoformat() if issue_date != date.min else (title or None),
        "available": True,
        "forecast": mapping,
        "fetchStatus": "stale" if is_stale else "ok",
        "error": "最新のお知らせが確認できず、前回公表PDFを表示しています" if is_stale else None,
        "primarySourceError": " / ".join(primary_errors) if primary_errors else None,
    }

def empty_slot(label: str) -> dict[str, str]:
    return {"status": "", "label": label, "kind": "unknown"}


def _previous_forecast_by_date(previous: dict[str, Any] | None) -> dict[str, dict[str, str]]:
    """Read date-keyed values, with compatibility for the older two-slot schema."""
    if not previous:
        return {}
    raw = previous.get("forecastByDate")
    if isinstance(raw, dict):
        result = {
            str(key): dict(value)
            for key, value in raw.items()
            if isinstance(value, dict) and value.get("label") not in {"未取得", "未掲載"}
        }
        if result:
            return result

    result: dict[str, dict[str, str]] = {}
    for slot, date_key in (
        ("today", "todayDate"),
        ("tomorrow", "tomorrowDate"),
        ("dayAfterTomorrow", "dayAfterTomorrowDate"),
    ):
        value = previous.get(slot)
        target = previous.get(date_key)
        if (
            isinstance(value, dict)
            and value.get("label") not in {"未取得", "未掲載"}
            and isinstance(target, str)
        ):
            result[target] = dict(value)
    return result


def build_area_output(
    area: str,
    result: dict[str, Any] | None,
    today: date,
    previous: dict[str, Any] | None,
    fetched_at: str | None = None,
) -> dict[str, Any]:
    """Publish the first three dated outlook columns actually provided by each utility.

    Utilities do not all roll their forecast table at the same clock time.
    Therefore each area carries its own source dates and is never silently
    shifted onto a calendar date that the source did not publish.
    """
    slot_names = ("today", "tomorrow", "dayAfterTomorrow")
    base: dict[str, Any] = {
        "area": area,
        "sourceUrl": SOURCES[area][0],
        "sourceUpdated": None,
        "available": False,
        "fetchStatus": "error",
        "fetchState": "error",
        "error": None,
        "fetchedAt": None,
        "lastAttemptAt": fetched_at,
        "forecastByDate": {},
    }

    forecast_by_date: dict[str, dict[str, str]] = {}
    fetched_ok = bool(result and result.get("available"))
    if fetched_ok:
        raw_forecast = result.get("forecast", {})
        if isinstance(raw_forecast, dict):
            for target, value in raw_forecast.items():
                if not isinstance(target, date) or not isinstance(value, dict):
                    continue
                offset = (target - today).days
                if 0 <= offset <= 7:
                    forecast_by_date[target.isoformat()] = dict(value)

    # If this fetch failed, retain the last official values only for dates that
    # are still upcoming. The UI marks these as previous values (stale).
    used_previous = False
    if not forecast_by_date:
        old_map = _previous_forecast_by_date(previous)
        forecast_by_date = {
            key: value
            for key, value in old_map.items()
            if _valid_iso_date(key) and 0 <= (date.fromisoformat(key) - today).days <= 7
        }
        used_previous = bool(forecast_by_date)

    if fetched_ok and forecast_by_date:
        base.update({k: v for k, v in result.items() if k != "forecast"})
        base["available"] = True
        base["fetchStatus"] = result.get("fetchStatus") or "ok"
        base["fetchState"] = "success"
        base["fetchedAt"] = fetched_at
        base["lastAttemptAt"] = fetched_at
        base["forecastByDate"] = forecast_by_date
    elif used_previous:
        base.update({
            "sourceUpdated": previous.get("sourceUpdated"),
            "sourceUrl": previous.get("sourceUrl", base["sourceUrl"]),
            "sourcePageUrl": previous.get("sourcePageUrl"),
            "available": True,
            "fetchStatus": "stale",
            "fetchState": "error",
            "error": (result or {}).get("error") or "今回の取得に失敗したため前回公表値を表示しています",
            "fetchedAt": previous.get("fetchedAt"),
            "lastAttemptAt": fetched_at,
            "forecastByDate": forecast_by_date,
        })
    else:
        if result:
            base.update({k: v for k, v in result.items() if k != "forecast"})
        base["available"] = False
        base["fetchStatus"] = result.get("fetchStatus", "error") if result else "error"
        base["forecastByDate"] = {}

    # Use the earliest future date in this utility's published table as its
    # "当日" column, then display the following two calendar days.
    dated_values = sorted(
        date.fromisoformat(key)
        for key in base["forecastByDate"]
        if _valid_iso_date(key) and date.fromisoformat(key) >= today
    )
    first_day = dated_values[0] if dated_values else today
    day_dates = [first_day + timedelta(days=offset) for offset in range(3)]
    for slot, target in zip(slot_names, day_dates):
        key = target.isoformat()
        missing_label = "未掲載" if base["available"] else "未取得"
        base[slot] = dict(base["forecastByDate"].get(key, empty_slot(missing_label)))
        base[f"{slot}Date"] = key

    return base


def _valid_iso_date(value: str) -> bool:
    try:
        return date.fromisoformat(value).isoformat() == value
    except (TypeError, ValueError):
        return False


def load_previous() -> dict[str, Any]:
    try:
        return json.loads(OUT.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}


def fetch_one(area: str, today: date) -> tuple[str, dict[str, Any] | None]:
    url, aliases = SOURCES[area]
    try:
        if area == "東北":
            result = parse_tohoku(today)
        elif area == "東京":
            result = parse_tokyo(today)
        elif area == "中部":
            result = parse_chubu(today)
        elif area == "関西":
            result = parse_kansai(today)
        elif area == "九州":
            result = parse_kyushu(today)
        elif area == "沖縄":
            result = parse_okinawa(today)
        else:
            result = parse_regular_source(area, url, aliases, today)
        return area, result
    except Exception as exc:
        return area, {
            "area": area,
            "sourceUrl": url,
            "sourceUpdated": None,
            "available": False,
            "forecast": {},
            "fetchStatus": "error",
            "error": f"{type(exc).__name__}: {exc}"[:300],
        }


def run() -> int:
    now = datetime.now(JST)
    today = now.date()
    previous = load_previous()
    old_areas = {item.get("area"): item for item in previous.get("areas", []) if isinstance(item, dict)}
    results: dict[str, dict[str, Any] | None] = {}

    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        futures = {pool.submit(fetch_one, area, today): area for area in SOURCES}
        for future in concurrent.futures.as_completed(futures):
            area, result = future.result()
            results[area] = result
            if result and result.get("available"):
                print(f"[OK] {area}: 公式見通しを取得")
            else:
                reason = (result or {}).get("error", "取得不可")
                print(f"[WARN] {area}: {reason}")

    areas = [
        build_area_output(
            area, results.get(area), today, old_areas.get(area),
            fetched_at=now.isoformat(timespec="seconds"),
        )
        for area in SOURCES
    ]

    # Areas whose official page could not be read still use the dominant
    # published forecast start date, so the 10-area comparison stays aligned.
    start_date_counts: dict[str, int] = {}
    for item in areas:
        if not item.get("available"):
            continue
        values = [item.get(slot, {}) for slot in ("today", "tomorrow", "dayAfterTomorrow")]
        if not any(isinstance(value, dict) and value.get("label") not in {"未取得", "未掲載"} for value in values):
            continue
        start_key = item.get("todayDate")
        if isinstance(start_key, str):
            start_date_counts[start_key] = start_date_counts.get(start_key, 0) + 1
    common_start = (
        max(start_date_counts.items(), key=lambda pair: pair[1])[0]
        if start_date_counts else today.isoformat()
    )
    common_date = date.fromisoformat(common_start)
    for item in areas:
        if item.get("available"):
            continue
        for offset, slot in enumerate(("today", "tomorrow", "dayAfterTomorrow")):
            item[slot] = empty_slot("未取得")
            item[f"{slot}Date"] = (common_date + timedelta(days=offset)).isoformat()

    payload = {
        "schemaVersion": 1,
        "updated": now.strftime("%Y-%m-%d %H:%M:%S JST"),
        "today": today.isoformat(),
        "tomorrow": (today + timedelta(days=1)).isoformat(),
        "dayAfterTomorrow": (today + timedelta(days=2)).isoformat(),
        "areas": areas,
        "note": "各社公式の出力制御見通し。公表されるステータスを表示し、万kWの数値予測ではありません。",
    }

    # Keep the published file unchanged when the actual source values are unchanged.
    comparable = lambda obj: {
        "today": obj.get("today"), "tomorrow": obj.get("tomorrow"),
        "dayAfterTomorrow": obj.get("dayAfterTomorrow"),
        "todayDate": obj.get("todayDate"), "tomorrowDate": obj.get("tomorrowDate"),
        "dayAfterTomorrowDate": obj.get("dayAfterTomorrowDate"),
        "forecastByDate": obj.get("forecastByDate"),
        "sourceUpdated": obj.get("sourceUpdated"), "sourceUrl": obj.get("sourceUrl"),
        "available": obj.get("available"), "fetchStatus": obj.get("fetchStatus"),
        "fetchState": obj.get("fetchState"), "fetchedAt": obj.get("fetchedAt"), "lastAttemptAt": obj.get("lastAttemptAt"),
    }
    old_map = {item.get("area"): item for item in previous.get("areas", []) if isinstance(item, dict)}
    changed = (
        previous.get("today") != payload["today"]
        or previous.get("tomorrow") != payload["tomorrow"]
        or previous.get("dayAfterTomorrow") != payload["dayAfterTomorrow"]
        or any(comparable(item) != comparable(old_map.get(item["area"], {})) for item in areas)
    )
    if not changed and previous:
        print("公式公表値に変更がないため solar_outlook.json は維持します。")
        return 0
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"solar_outlook.json 更新: {sum(1 for a in areas if a['fetchStatus']=='ok')} / {len(areas)} エリアを今回取得")
    return 0


def self_test() -> int:
    assert extract_labeled_update("<p>2015年3月31日以前に契約申込みを受付した設備</p>") is None
    assert extract_labeled_update("<p>最終更新日：2026年12月24日 12:10</p>") == "2026年12月24日 12:10"
    parser = HtmlTables()
    parser.feed("""
      <table>
        <tr><th colspan="4">再生可能エネルギー出力制御見通し</th></tr>
        <tr><th>地域</th><th>12月21日</th><th>12月22日</th><th>12月23日</th></tr>
        <tr><th>四国</th><td>当日指示予定</td><td>可能性あり</td><td>－</td></tr>
      </table>
    """)
    today = date(2026, 12, 21)
    mapping, available = get_rows_forecast(
        parser.tables, ["四国"], today, allow_unlabelled_single_row=False
    )
    assert available, "forecast row must be detected"
    assert mapping[today]["kind"] == "instruction"
    assert mapping[today + timedelta(days=1)]["kind"] == "possible"
    assert mapping[today + timedelta(days=2)]["kind"] == "none"

    # Kyuden moved its short-term outlook into the current electricity forecast
    # page. Keep the Kyushu main-island row and all three dated status columns.
    kyushu_parser = HtmlTables()
    kyushu_parser.feed("""
      <html><body>
        <h2>再生可能エネルギー出力制御見通し（12月22日 17時0分発表）</h2>
        <table>
          <tr><th colspan="4">出力制御</th></tr>
          <tr><th>地域</th><th>12月23日（水曜日）</th><th>12月24日（木曜日）</th><th>12月25日（金曜日）</th></tr>
          <tr><th>九州本土</th><td>―</td><td>可能性あり</td><td>―</td></tr>
        </table>
      </body></html>
    """)
    kyushu_dates = parse_day_matches("12月22日 17時0分", date(2026, 12, 22))
    kyushu_mapping, kyushu_available = get_rows_forecast(
        kyushu_parser.tables,
        SOURCES["九州"][1],
        date(2026, 12, 22),
        allow_unlabelled_single_row=False,
        published_date=kyushu_dates[0] if kyushu_dates else None,
    )
    assert kyushu_available is True
    assert kyushu_mapping[date(2026, 12, 23)]["kind"] == "none"
    assert kyushu_mapping[date(2026, 12, 24)]["kind"] == "possible"
    assert kyushu_mapping[date(2026, 12, 25)]["kind"] == "none"
    assert SOURCES["九州"][0] == "https://www.kyuden.co.jp/td_power_usages/pc.html"

    three_day = build_area_output(
        "四国",
        {
            "area": "四国",
            "sourceUpdated": "2026-12-21 17:00",
            "available": True,
            "fetchStatus": "ok",
            "forecast": mapping,
        },
        today,
        None,
        fetched_at="2026-12-21T17:00:00+09:00",
    )
    assert three_day["todayDate"] == "2026-12-21"
    assert three_day["tomorrowDate"] == "2026-12-22"
    assert three_day["dayAfterTomorrowDate"] == "2026-12-23"
    assert three_day["dayAfterTomorrow"]["kind"] == "none"
    assert three_day["fetchedAt"] == "2026-12-21T17:00:00+09:00"
    assert three_day["fetchState"] == "success"

    # A failed fetch preserves still-relevant official values, but marks them as old.
    previous = {
        "sourceUpdated": "2026-12-21 17:00",
        "fetchedAt": "2026-12-21T17:00:00+09:00",
        "forecastByDate": {
            "2026-12-22": normalize_status("可能性あり"),
            "2026-12-23": normalize_status("－"),
        },
    }
    stale = build_area_output(
        "沖縄",
        {"available": False, "fetchStatus": "error", "error": "HTTP 403", "forecast": {}},
        today,
        previous,
        fetched_at="2026-12-22T02:00:00+09:00",
    )
    assert stale["available"] is True
    assert stale["fetchStatus"] == "stale"
    assert stale["fetchState"] == "error"
    assert stale["fetchedAt"] == previous["fetchedAt"]
    assert stale["lastAttemptAt"] == "2026-12-22T02:00:00+09:00"
    assert stale["today"]["kind"] == "possible"

    # Okinawa source fallback must proceed to the next official page candidate.
    from unittest.mock import patch
    calls = []
    def fake_regular(area, url, aliases, current_day, extra_headers=None, opener=None):
        calls.append(url)
        if len(calls) == 1:
            return {"area": area, "available": False, "fetchStatus": "unparsed", "forecast": {}}
        return {"area": area, "available": True, "fetchStatus": "ok", "forecast": {today: normalize_status("－")}}
    with patch.object(sys.modules[__name__], "parse_regular_source", side_effect=fake_regular), patch.object(
        sys.modules[__name__], "get_url_session", return_value=b"<html></html>"
    ):
        okinawa = parse_okinawa(today)
    assert len(calls) == 2
    assert okinawa["available"] is True
    assert re.match(r"https://(?:www\.)?okiden\.co\.jp/", okinawa["sourcePageUrl"])

    # Some utilities publish tomorrow as the first column before midnight.
    next_day_start = build_area_output(
        "北海道",
        {
            "available": True,
            "fetchStatus": "ok",
            "forecast": {
                today + timedelta(days=1): normalize_status("－"),
                today + timedelta(days=2): normalize_status("可能性あり"),
                today + timedelta(days=3): normalize_status("当日指示予定"),
            },
        },
        today,
        None,
    )
    assert next_day_start["todayDate"] == "2026-12-22"
    assert next_day_start["tomorrowDate"] == "2026-12-23"
    assert next_day_start["dayAfterTomorrowDate"] == "2026-12-24"

    tohoku_ocr_sample = "12月23日 17時02分 発表 12月24日 12月25日 12月26日"
    assert extract_tohoku_announcement_date(tohoku_ocr_sample, date(2026, 12, 24)) == date(2026, 12, 23)
    assert parse_tohoku_forecast_dates(tohoku_ocr_sample, date(2026, 12, 24)) == [
        date(2026, 12, 24), date(2026, 12, 25), date(2026, 12, 26)
    ]
    # Same-day publication and first forecast column share one date; keep it.
    same_day_ocr = "12月24日 17時02分 発表 12月24日 12月25日 12月26日"
    assert parse_tohoku_forecast_dates(same_day_ocr, date(2026, 12, 24)) == [
        date(2026, 12, 24), date(2026, 12, 25), date(2026, 12, 26)
    ]
    partial_tohoku, partial_flag = build_tohoku_forecast_mapping(
        [date(2026, 12, 26), date(2026, 12, 27), date(2026, 12, 28)],
        ["－", "可能性あり"],
    )
    assert partial_flag is True
    assert set(partial_tohoku) == {date(2026, 12, 26), date(2026, 12, 27)}
    assert partial_tohoku[date(2026, 12, 26)]["kind"] == "none"
    assert partial_tohoku[date(2026, 12, 27)]["kind"] == "possible"
    try:
        build_tohoku_forecast_mapping([date(2026, 12, 26)], ["－"])
    except RuntimeError:
        pass
    else:
        raise AssertionError("one OCR column must not be treated as a complete Tohoku forecast")

    assert normalize_status("－")["kind"] == "none"
    assert normalize_status("ーー")["kind"] == "none"
    assert all_status_tokens("東北６県・新潟エリア ーー ーー ーー") == ["ーー", "ーー", "ーー"]
    assert normalize_status("可能性あり（バイオマス）")["kind"] == "biomass"
    kansai = parse_kansai_csv_text(
        "20261221,2359\r\n20261222,20261223,20261224\r\n0,1,2\r\n",
        {"0": "－", "1": "当日指示予定", "2": "可能性あり（バイオマス）"},
        today,
        "https://www.kansai-td.co.jp/yamasou/saiene_mitoshi.csv",
        SOURCES["関西"][0],
    )
    assert kansai["forecast"][date(2026, 12, 22)]["kind"] == "none"
    assert kansai["forecast"][date(2026, 12, 23)]["kind"] == "instruction"
    assert kansai["forecast"][date(2026, 12, 24)]["kind"] == "biomass"
    kansai_array = parse_kansai_csv_text(
        "20261221,2359\r\n20261222,20261223,20261224\r\n0,1,2\r\n",
        ["－", "当日指示予定", "可能性あり"],
        today,
        "https://www.kansai-td.co.jp/yamasou/saiene_mitoshi.csv",
        SOURCES["関西"][0],
    )
    assert kansai_array["forecast"][date(2026, 12, 23)]["kind"] == "instruction"
    tokyo = parse_tokyo_csv_text(
        "更新日時,日付1,曜日1,見通し1,日付2,曜日2,見通し2,日付3,曜日3,見通し3\r\n202612211700,20261222,火,－,20261223,水,可能性あり,20261224,木,当日指示予定\r\n",
        "https://www.tepco.co.jp/forecast/html/images/saiene_mitoshi_jukyu.csv",
        SOURCES["東京"][0],
    )
    assert tokyo["forecast"][date(2026, 12, 22)]["kind"] == "none"
    assert tokyo["forecast"][date(2026, 12, 23)]["kind"] == "possible"
    assert tokyo["forecast"][date(2026, 12, 24)]["kind"] == "instruction"
    chubu = parse_chubu_csv_text(
        "202612211700\r\n,20261222,火曜日,－\r\n,20261223,水曜日,可能性あり\r\n,20261224,木曜日,当日指示予定\r\n",
        "https://powergrid.chuden.co.jp/denkiyoho/resource/php/getCsv.php?file=saiene_shutsuryoku_seigyo.csv",
        SOURCES["中部"][0],
    )
    assert chubu["forecast"][date(2026, 12, 22)]["kind"] == "none"
    assert chubu["forecast"][date(2026, 12, 23)]["kind"] == "possible"
    assert chubu["forecast"][date(2026, 12, 24)]["kind"] == "instruction"
    assert all_status_tokens("東北エリア - - - 佐渡 - - -")[:3] == ["-", "-", "-"]
    print("solar outlook parser self-test: OK")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    sys.exit(self_test() if args.self_test else run())
