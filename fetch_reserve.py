import csv, io, json, urllib.request
from datetime import datetime, timedelta, timezone

JST = timezone(timedelta(hours=9))
today = datetime.now(JST).strftime("%Y/%m/%d")
URL = ("https://web-kohyo.occto.or.jp/kks-web-public/download/downloadCsv"
       f"?jhSybt=02&tgtYmdFrom={today}&tgtYmdTo={today}")

req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0"})
raw = urllib.request.urlopen(req, timeout=60).read()

for enc in ("utf-8-sig", "cp932"):
    try:
        text = raw.decode(enc)
        break
    except UnicodeDecodeError:
        pass

rows = list(csv.DictReader(io.StringIO(text)))
print("columns:", list(rows[0].keys()) if rows else "EMPTY")

def num(v):
    try:
        return float(str(v).replace(",", ""))
    except ValueError:
        return None

latest = {}
for r in rows:
    area = r.get("エリア名")
    key = (r.get("対象年月日", ""), r.get("時刻", ""))
    if area and (area not in latest or key > latest[area][0]):
        latest[area] = (key, r)

areas = []
for area, (key, r) in latest.items():
    areas.append({
        "area": area,
        "date": key[0],
        "time": key[1],
        "reserve_rate": num(r.get("広域予備率(%)")),
        "demand_mw": num(r.get("エリア需要(MW)")),
        "supply_mw": num(r.get("エリア供給力(MW)")),
    })

out = {"updated": datetime.now(JST).isoformat(timespec="minutes"),
       "source": "OCCTO 広域予備率Web公表システム",
       "areas": areas}
json.dump(out, open("reserve.json", "w", encoding="utf-8"),
          ensure_ascii=False, indent=1)