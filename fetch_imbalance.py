#!/usr/bin/env python3
"""Fetch official ICS imbalance price and basis CSVs and publish a monthly JSON cache."""
from __future__ import annotations
import csv, io, json, time, sys
from pathlib import Path
from datetime import date
from urllib.request import Request, urlopen
from urllib.error import HTTPError

BASE="https://www.imbalanceprices-cs.jp/api/1.0/imb"
AREAS=["北海道","東北","東京","中部","北陸","関西","中国","四国","九州"]
OUT=Path("imbalance_data.json")
START=(2022,4)

def decode_csv(body):
    for enc in ("cp932","utf-8-sig","shift_jis"):
        try: return list(csv.reader(io.StringIO(body.decode(enc))))
        except UnicodeDecodeError: pass
    raise RuntimeError("CSV encoding is not supported")

def fetch(kind, ym):
    url=f"{BASE}/{kind}/{ym}"
    for attempt in range(5):
        try:
            req=Request(url,headers={"User-Agent":"DENRYOKU-Monitor/1.0 (GitHub Actions)","Accept":"text/csv"})
            with urlopen(req,timeout=45) as r:
                if r.status==204: return None
                body=r.read()
            rows=decode_csv(body)
            if not rows or rows[-1][0].strip()!="E":
                raise RuntimeError(f"{kind}/{ym}: incomplete CSV (missing E row)")
            return rows
        except HTTPError as e:
            if e.code==204: return None
            if e.code==503 and attempt<4:
                time.sleep(30); continue
            raise
    return None

def n(v):
    v=(v or "").strip().replace(",","").replace("−","-")
    if not v or v in ("-","***","N/A"): return None
    try: return float(v)
    except ValueError: return None

def data_rows(rows):
    return [r for r in rows if r and r[0].strip()=="D"]

def parse_price(rows):
    out={}
    for r in data_rows(rows):
        if len(r)<32: continue
        d=r[1].strip()
        try: day=f"{d[:4]}-{d[4:6]}-{d[6:8]}"
        except Exception: continue
        period=r[2].strip()
        try: p=int(period)
        except ValueError: continue
        for i,a in enumerate(AREAS):
            out[(day,p,a)]={"surplus":n(r[5+i]),"shortage":n(r[23+i]),"volume":None}
    return out

def parse_basis(rows, out):
    for r in data_rows(rows):
        if len(r)<14: continue
        d=r[1].strip()
        try: day=f"{d[:4]}-{d[4:6]}-{d[6:8]}"; p=int(r[2].strip())
        except Exception: continue
        for i,a in enumerate(AREAS):
            key=(day,p,a)
            if key in out: out[key]["volume"]=n(r[5+i])

def month_iter():
    today=date.today()
    y,m=START
    while (y,m)<=(today.year,today.month):
        yield f"{y:04d}{m:02d}"
        m+=1
        if m==13: y+=1; m=1

def main():
    old={}
    if OUT.exists():
        try: old=json.loads(OUT.read_text(encoding="utf-8")).get("months",{})
        except Exception: old={}
    months={}
    current=f"{date.today():%Y%m}"
    for ym in month_iter():
        cached=old.get(ym)
        if cached and ym!=current:
            months[ym]=cached
            continue
        price=fetch("price",ym)
        basis=fetch("basis",ym)
        if price is None:
            if cached: months[ym]=cached
            continue
        parsed=parse_price(price)
        if basis: parse_basis(basis,parsed)
        rows=[]
        for (day,p,area),v in sorted(parsed.items()):
            rows.append({"date":day,"period":p,"area":area,**v})
        if rows:
            months[ym]={"updated":date.today().isoformat(),"records":rows}
            print(f"[OK] {ym}: {len(rows)} price records")
        elif cached:
            months[ym]=cached
    payload={"updated":date.today().isoformat(),"source":"ICS official WebAPI","sourceUrl":BASE,"unit":"円/kWh (税抜) / kWh","areas":AREAS,"months":months}
    tmp=OUT.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8")
    tmp.replace(OUT)
    total=sum(len(v.get("records",[])) for v in months.values())
    print(f"[OK] published {len(months)} months / {total} rows")

if __name__=="__main__":
    main()
