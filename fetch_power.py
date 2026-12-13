#!/usr/bin/env python3
"""
東京電力パワーグリッドの公開CSV（でんき予報）を取得し、
電力需給モニター用の data.json を生成する。

出力フォーマット（HTML側が読む配列）:
[
  {"ts":"2026-12-07 11:00","area":"東京","demand":3706,"supply":4272,
   "solar":null,"wind":null,"hydro":null,"thermal":null,"other":null,
   "tie":null,"solarCut":0,"windCut":0}
]
"""
import csv
import io
import json
import sys
import os
from datetime import datetime, timezone, timedelta

import urllib.request

# 当日分のCSV。月次ファイルに切り替えたい場合は URL を差し替える。
URL = "https://www.tepco.co.jp/forecast/html/images/juyo-d1-j.csv"
AREA = "東京"
OUT = "data.json"
UA = "Mozilla/5.0 (compatible; PowerGridMonitor/1.0)"

def download(url):
    req = urllib.request.Request(url, headers={
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Accept": "text/csv,text/html,*/*;q=0.8",
        "Accept-Language": "ja,en;q=0.8",
        "Referer": "https://www.tepco.co.jp/forecast/html/area_data-j.html",
    })
    with urllib.request.urlopen(req, timeout=30) as r:
        raw = r.read()
    for enc in ("shift_jis", "utf-8", "cp932"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")

def parse(text: str):
    """最初の DATE,TIME,当日実績,予測値,... 表を読む。"""
    reader = csv.reader(io.StringIO(text))
    rows = list(reader)
    start = None
    for i, r in enumerate(rows):
        if r and r[0].strip().upper() == "DATE" and any("TIME" in c.upper() for c in r):
            start = i + 1
            break
    if start is None:
        raise RuntimeError("ヘッダー(DATE,TIME...)が見つかりません")

    out = []
    for r in rows[start:]:
        if not r or all(not c.strip() for c in r):
            continue
        if len(r) < 3:
            break
        date = r[0].strip()
        # 日付行以外（翌日サマリ等）に当たったら終了
        if not (len(date) >= 8 and date[0].isdigit() and ("/" in date or "-" in date)):
            break
        try:
            time_s = r[1].strip()
            hour = int(time_s.split(":")[0])
        except (ValueError, IndexError):
            continue
        actual = _num(r[2]) if len(r) > 2 else None
        forecast = _num(r[3]) if len(r) > 3 else None
        supply = _num(r[5]) if len(r) > 5 else None
        demand = actual if (actual and actual > 0) else forecast
        if demand is None:
            continue
        parts = date.replace("/", "-").split("-")
        d = f"{int(parts[0]):04d}-{int(parts[1]):02d}-{int(parts[2]):02d}"
        ts = f"{d} {hour:02d}:00"
        out.append({
            "ts": ts, "area": AREA, "demand": demand, "supply": supply,
            "solar": None, "wind": None, "hydro": None, "thermal": None,
            "other": None, "tie": None, "solarCut": 0, "windCut": 0,
        })
    return out


def _num(s):
    try:
        v = float(str(s).replace(",", "").strip())
        return v
    except (ValueError, AttributeError):
        return None


def main():
    try:
        text = download(URL)
        data = parse(text)
    except Exception as e:
        print(f"[ERROR] 取得失敗: {e}", file=sys.stderr)
        # 既存のdata.jsonが残っていればそれを保持して正常終了扱いにする
        if os.path.exists(OUT):
            print("[WARN] 既存のdata.jsonを維持します", file=sys.stderr)
            sys.exit(0)
        sys.exit(1)

    if not data:
        print("[ERROR] パース結果が0件", file=sys.stderr)
        sys.exit(1)

    payload = {
        "updated": datetime.now(timezone(timedelta(hours=9))).isoformat(timespec="seconds"),
        "source": URL,
        "area": AREA,
        "records": data,
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)
    print(f"[OK] {len(data)}件を {OUT} に書き出しました（最終 {data[-1]['ts']}）")


if __name__ == "__main__":
    main()
