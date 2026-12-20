#!/usr/bin/env python3
"""Fetch official ICS imbalance price/basis CSVs and publish a monthly JSON cache."""
from __future__ import annotations

import csv
import io
import json
import math
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError

JST = timezone(timedelta(hours=9))
BASE = "https://www.imbalanceprices-cs.jp/api/1.0/imb"
AREAS = ["北海道", "東北", "東京", "中部", "北陸", "関西", "中国", "四国", "九州"]
OUT = Path("imbalance_data.json")
START_YEAR, START_MONTH = 2022, 4
REFRESH_MINUTES = 25
MAX_ATTEMPTS = 5
RETRY_SECONDS = 30


def decode_csv(body: bytes) -> list[list[str]]:
    for encoding in ("cp932", "utf-8-sig", "shift_jis", "utf-8"):
        try:
            return list(csv.reader(io.StringIO(body.decode(encoding))))
        except UnicodeDecodeError:
            continue
    raise RuntimeError("ICS CSVの文字コードを判定できません")


def fetch(kind: str, ym: str) -> list[list[str]] | None:
    url = f"{BASE}/{kind}/{ym}"
    for attempt in range(1, MAX_ATTEMPTS + 1):
        try:
            request = Request(
                url,
                headers={
                    "User-Agent": "DENRYOKU-Monitor/1.0 (GitHub Actions)",
                    "Accept": "text/csv",
                    "Accept-Language": "ja,en;q=0.8",
                },
            )
            with urlopen(request, timeout=60) as response:
                if response.status == 204:
                    print(f"[INFO] {kind}/{ym}: 公表データなし (204)")
                    return None
                body = response.read()

            rows = decode_csv(body)
            # ICS specifies H/T/D rows and a final E row. An absent E means
            # the file may have been downloaded while it was being generated.
            if not rows or not rows[-1] or rows[-1][0].strip() != "E":
                if attempt < MAX_ATTEMPTS:
                    print(f"[RETRY] {kind}/{ym}: 終端Eなし。{RETRY_SECONDS}秒後に再取得 ({attempt}/{MAX_ATTEMPTS})")
                    time.sleep(RETRY_SECONDS)
                    continue
                raise RuntimeError(f"{kind}/{ym}: 不完全CSV（最終行Eなし）")

            if not any(row and row[0].strip() == "D" for row in rows):
                raise RuntimeError(f"{kind}/{ym}: データ行Dがありません")
            return rows

        except HTTPError as exc:
            if exc.code == 204:
                return None
            if exc.code == 503 and attempt < MAX_ATTEMPTS:
                print(f"[RETRY] {kind}/{ym}: API 503。{RETRY_SECONDS}秒後に再取得 ({attempt}/{MAX_ATTEMPTS})")
                time.sleep(RETRY_SECONDS)
                continue
            raise
    return None


def number(value: str | None) -> float | None:
    raw = (value or "").strip().replace(",", "").replace("−", "-")
    if not raw or raw in {"-", "--", "—", "***", "N/A", "n/a", "null"}:
        return None
    try:
        result = float(raw)
    except (TypeError, ValueError):
        return None
    return result if math.isfinite(result) else None


def date_key(value: str) -> str | None:
    raw = (value or "").strip()
    if len(raw) != 8 or not raw.isdigit():
        return None
    try:
        return datetime.strptime(raw, "%Y%m%d").strftime("%Y-%m-%d")
    except ValueError:
        return None


def data_rows(rows: list[list[str]]) -> list[list[str]]:
    return [row for row in rows if row and row[0].strip() == "D"]


def parse_price(rows: list[list[str]]) -> dict[tuple[str, int, str], dict]:
    parsed = {}
    for row in data_rows(rows):
        # D,date,period,start,end, surplus[9], surplus-revision[9],
        # shortage[9], shortage-revision[9] = 41 columns.
        if len(row) < 41:
            continue
        day = date_key(row[1])
        try:
            period = int(row[2].strip())
        except (ValueError, IndexError):
            continue
        if day is None or not 1 <= period <= 48:
            continue
        for index, area in enumerate(AREAS):
            parsed[(day, period, area)] = {
                "surplus": number(row[5 + index]),
                "shortage": number(row[23 + index]),
                "volume": None,
            }
    return parsed


def parse_basis(rows: list[list[str]], parsed: dict) -> None:
    for row in data_rows(rows):
        # D,date,period,start,end, imbalance-volume[9], ...
        if len(row) < 14:
            continue
        day = date_key(row[1])
        try:
            period = int(row[2].strip())
        except (ValueError, IndexError):
            continue
        if day is None or not 1 <= period <= 48:
            continue
        for index, area in enumerate(AREAS):
            key = (day, period, area)
            if key in parsed:
                parsed[key]["volume"] = number(row[5 + index])


def month_iter(now: datetime):
    year, month = START_YEAR, START_MONTH
    while (year, month) <= (now.year, now.month):
        yield f"{year:04d}{month:02d}"
        month += 1
        if month == 13:
            year += 1
            month = 1


def previous_month(ym: str) -> str:
    year, month = int(ym[:4]), int(ym[4:])
    if month == 1:
        return f"{year - 1:04d}12"
    return f"{year:04d}{month - 1:02d}"


def is_fresh(cache: dict, now: datetime) -> bool:
    stamp = cache.get("fetchedAt")
    if not stamp:
        return False
    try:
        fetched = datetime.fromisoformat(stamp)
        if fetched.tzinfo is None:
            fetched = fetched.replace(tzinfo=JST)
        return now - fetched.astimezone(JST) < timedelta(minutes=REFRESH_MINUTES)
    except (TypeError, ValueError):
        return False


def self_test() -> None:
    price_row = ["D", "20261220", "01", "00:00", "00:30"]
    price_row += [str(i + 1) for i in range(9)]
    price_row += ["0"] * 9
    price_row += [str(i + 11) for i in range(9)]
    price_row += ["0"] * 9
    price = parse_price([["H", "sample"], price_row, ["E"]])
    assert len(price) == 9
    assert price[("2026-12-20", 1, "北海道")]["surplus"] == 1
    assert price[("2026-12-20", 1, "九州")]["surplus"] == 9
    assert price[("2026-12-20", 1, "北海道")]["shortage"] == 11

    basis_row = ["D", "20261220", "01", "00:00", "00:30"]
    basis_row += ["-10"] + [str(i) for i in range(1, 9)]
    parse_basis([basis_row], price)
    assert price[("2026-12-20", 1, "北海道")]["volume"] == -10
    assert price[("2026-12-20", 1, "東北")]["volume"] == 1
    assert date_key("20260230") is None
    assert number("***") is None
    assert number("−1,234.5") == -1234.5
    print("[OK] ICS価格・算定根拠CSVパーサーテスト成功")


def main() -> int:
    now = datetime.now(JST)
    current = now.strftime("%Y%m")
    refresh_months = {current, previous_month(current)}

    old_months = {}
    if OUT.exists():
        try:
            old_months = json.loads(OUT.read_text(encoding="utf-8")).get("months", {})
        except (OSError, json.JSONDecodeError, AttributeError):
            old_months = {}

    months = {}
    for ym in month_iter(now):
        cached = old_months.get(ym)
        if cached and ym not in refresh_months:
            months[ym] = cached
            continue
        if cached and is_fresh(cached, now):
            months[ym] = cached
            continue

        price_rows = fetch("price", ym)
        if price_rows is None:
            if cached:
                months[ym] = cached
            continue

        parsed = parse_price(price_rows)
        basis_rows = fetch("basis", ym)
        if basis_rows:
            parse_basis(basis_rows, parsed)

        records = [
            {"date": day, "period": period, "area": area, **values}
            for (day, period, area), values in sorted(parsed.items())
        ]
        if records:
            months[ym] = {
                "updated": now.date().isoformat(),
                "fetchedAt": now.isoformat(timespec="seconds"),
                "records": records,
            }
            print(f"[OK] {ym}: {len(records)} records")
        elif cached:
            months[ym] = cached
        else:
            print(f"[WARN] {ym}: 価格データ行がありません")

    total = sum(len(month.get("records", [])) for month in months.values())
    if total == 0:
        raise RuntimeError("インバランス料金データが1件も取得できませんでした")

    payload = {
        "updated": now.isoformat(timespec="seconds"),
        "source": "ICS official WebAPI",
        "sourceUrl": BASE,
        "unit": "円/kWh (税抜) / kWh",
        "areas": AREAS,
        "months": months,
    }
    temp = OUT.with_suffix(".tmp")
    temp.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temp.replace(OUT)
    print(f"[OK] {len(months)} months / {total} records -> {OUT}")
    return 0


if __name__ == "__main__":
    import sys
    if "--self-test" in sys.argv:
        self_test()
    else:
        raise SystemExit(main())
