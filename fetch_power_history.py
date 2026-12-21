#!/usr/bin/env python3
"""Maintain a bounded monthly archive of recently published power records.

The source fetcher intentionally keeps a short rolling window. This companion
copies that window into month files so the dashboard can compare older dates.
It never fabricates history: only records actually present in data.json enter
the archive.
"""
from __future__ import annotations

import argparse
import json
import tempfile
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

JST = timezone(timedelta(hours=9))
DEFAULT_DATA = Path("data.json")
DEFAULT_OUT = Path("power_history")
RETENTION_DAYS = 400


def parse_ts(value: Any) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        return datetime.strptime(value.strip(), "%Y-%m-%d %H:%M").replace(tzinfo=JST)
    except ValueError:
        try:
            parsed = datetime.fromisoformat(value)
            return parsed if parsed.tzinfo else parsed.replace(tzinfo=JST)
        except ValueError:
            return None


def record_key(record: dict[str, Any]) -> tuple[str, str]:
    return str(record.get("ts", "")), str(record.get("area", ""))


def archive_payload(data_path: Path = DEFAULT_DATA,
                    out_dir: Path = DEFAULT_OUT,
                    now: datetime | None = None) -> dict[str, int]:
    now = (now or datetime.now(JST)).astimezone(JST)
    payload = json.loads(data_path.read_text(encoding="utf-8"))
    incoming = payload.get("records")
    if not isinstance(incoming, list):
        raise ValueError("data.json の records が配列ではありません")

    cutoff = now - timedelta(days=RETENTION_DAYS)
    grouped: dict[str, dict[tuple[str, str], dict[str, Any]]] = defaultdict(dict)
    for record in incoming:
        if not isinstance(record, dict):
            continue
        stamp = parse_ts(record.get("ts"))
        area = record.get("area")
        if stamp is None or not isinstance(area, str) or not area.strip():
            continue
        if stamp < cutoff or stamp > now + timedelta(hours=12):
            continue
        month = stamp.strftime("%Y%m")
        grouped[month][record_key(record)] = record

    out_dir.mkdir(parents=True, exist_ok=True)
    changed_months = 0
    total_records = 0

    # Merge current rolling data with already archived records. Corrections in
    # the latest seven-day source window replace the matching archived record.
    for month, new_records in grouped.items():
        path = out_dir / f"{month}.json"
        old_payload: dict[str, Any] = {}
        if path.is_file():
            old_payload = json.loads(path.read_text(encoding="utf-8"))
        merged: dict[tuple[str, str], dict[str, Any]] = {}
        old_records = old_payload.get("records", [])
        if isinstance(old_records, list):
            for record in old_records:
                if not isinstance(record, dict):
                    continue
                stamp = parse_ts(record.get("ts"))
                if stamp is not None and stamp >= cutoff:
                    merged[record_key(record)] = record
        merged.update(new_records)
        ordered = sorted(merged.values(), key=lambda r: (r["ts"], r["area"]))
        total_records += len(ordered)
        if old_records == ordered and old_payload.get("month") == month:
            continue
        output = {
            "month": month,
            "updated": now.isoformat(timespec="seconds"),
            "records": ordered,
        }
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=out_dir,
                                         delete=False) as handle:
            json.dump(output, handle, ensure_ascii=False, separators=(",", ":"))
            handle.write("\n")
            temp_name = handle.name
        Path(temp_name).replace(path)
        changed_months += 1

    # Retain the 400-day window, removing month files fully outside it.
    earliest_month = (cutoff.year, cutoff.month)
    removed = 0
    for path in out_dir.glob("*.json"):
        if len(path.stem) != 6 or not path.stem.isdigit():
            continue
        year, month = int(path.stem[:4]), int(path.stem[4:])
        if (year, month) < earliest_month:
            path.unlink()
            removed += 1

    return {
        "changed_months": changed_months,
        "records": total_records,
        "removed_months": removed,
    }


def run_self_test() -> None:
    import tempfile

    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        source = root / "data.json"
        target = root / "power_history"
        sample = {
            "records": [
                {"ts": "2026-12-21 00:00", "area": "東京", "demand": 100},
                {"ts": "2026-12-21 00:30", "area": "東京", "demand": 105},
            ]
        }
        source.write_text(json.dumps(sample), encoding="utf-8")
        fixed_now = datetime(2026, 12, 21, 1, 0, tzinfo=JST)
        result = archive_payload(source, target, fixed_now)
        assert result["changed_months"] == 1
        month = json.loads((target / "202612.json").read_text(encoding="utf-8"))
        assert len(month["records"]) == 2
        assert month["records"][0]["demand"] == 100

        # A correction must replace, not duplicate, the matching interval.
        sample["records"][0]["demand"] = 101
        source.write_text(json.dumps(sample), encoding="utf-8")
        result = archive_payload(source, target, fixed_now)
        month = json.loads((target / "202612.json").read_text(encoding="utf-8"))
        assert len(month["records"]) == 2
        assert month["records"][0]["demand"] == 101
        assert result["changed_months"] == 1

        result = archive_payload(source, target, fixed_now)
        assert result["changed_months"] == 0
    print("[OK] power history archive self-test")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA)
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        run_self_test()
        return
    if not args.data.is_file():
        raise SystemExit(f"{args.data} がありません")
    result = archive_payload(args.data, args.out_dir)
    print(
        "[OK] power history: "
        f"{result['changed_months']}か月更新 / {result['records']}件 / "
        f"{result['removed_months']}か月削除"
    )


if __name__ == "__main__":
    main()
