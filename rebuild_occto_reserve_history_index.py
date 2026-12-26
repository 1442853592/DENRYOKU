#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Rebuild the OCCTO daily-archive index from immutable per-day JSON files.

This is used after concurrent Git rebases because two workflows can safely add
different date files while their single shared index.json cannot be line-merged.
The per-day files are the source of truth; this command deterministically
reconstructs the compact index without discarding type 02 or type 05 snapshots.
"""
from __future__ import annotations

import argparse
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fetch_occto_reserve import ARCHIVE_DIR, JST, write_json_atomic

DATE_FILE = re.compile(r"^\d{4}-\d{2}-\d{2}\.json$")


def build_index(archive_dir: Path = ARCHIVE_DIR) -> dict[str, Any]:
    days: dict[str, dict[str, Any]] = {}
    for path in sorted(archive_dir.glob("*.json")):
        if path.name == "index.json" or not DATE_FILE.fullmatch(path.name):
            continue
        day = path.stem
        try:
            datetime.strptime(day, "%Y-%m-%d")
            archive = json.loads(path.read_text(encoding="utf-8"))
        except (ValueError, OSError, json.JSONDecodeError) as exc:
            raise RuntimeError(f"{path}: 日別アーカイブを読み取れません: {exc}") from exc
        if not isinstance(archive, dict) or archive.get("date") != day:
            raise RuntimeError(f"{path}: 日別アーカイブの日付メタデータが一致しません")
        sources = archive.get("sources", {})
        if not isinstance(sources, dict):
            raise RuntimeError(f"{path}: sources がオブジェクトではありません")
        summaries: dict[str, dict[str, Any]] = {}
        for code, source in sources.items():
            if not isinstance(source, dict):
                continue
            rows = source.get("records", [])
            if not isinstance(rows, list):
                rows = []
            summaries[str(code)] = {
                "records": len(rows),
                "areas": sorted({
                    str(row.get("area"))
                    for row in rows
                    if isinstance(row, dict) and row.get("area")
                }),
                "intervals": len({
                    str(row.get("time"))
                    for row in rows
                    if isinstance(row, dict) and row.get("time")
                }),
                "sourceDataUpdated": source.get("sourceDataUpdated"),
            }
        if not summaries:
            continue
        days[day] = {
            "file": path.name,
            "updated": archive.get("updated"),
            "dataTypes": sorted(summaries.keys()),
            "sources": summaries,
        }
    dates = sorted(days)
    if not dates:
        raise RuntimeError(f"{archive_dir}: 有効な日別アーカイブがありません")
    updated_values = [
        str(days[day].get("updated") or "")
        for day in dates
        if days[day].get("updated")
    ]
    latest_updated = max(updated_values) if updated_values else datetime.now(JST).isoformat(timespec="seconds")
    return {
        "schemaVersion": 1,
        "updated": latest_updated,
        "dateCount": len(dates),
        "dates": dates,
        "days": days,
    }


def rebuild(archive_dir: Path = ARCHIVE_DIR) -> dict[str, Any]:
    payload = build_index(archive_dir)
    write_json_atomic(archive_dir / "index.json", payload)
    return payload


def self_test() -> None:
    import tempfile

    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        day_a = {
            "schemaVersion": 1,
            "date": "2025-04-01",
            "updated": "2026-12-26T17:00:00+09:00",
            "sources": {
                "02": {
                    "records": [
                        {"area": "東京", "time": "00:30", "wide_reserve_rate": 14.2},
                        {"area": "北海道", "time": "00:30", "wide_reserve_rate": 14.2},
                    ],
                    "sourceDataUpdated": "2025-04-01T16:00+09:00",
                }
            },
        }
        day_b = {
            "schemaVersion": 1,
            "date": "2025-04-02",
            "updated": "2026-12-26T17:05:00+09:00",
            "sources": {
                "02": {"records": [{"area": "東京", "time": "00:30"}]},
                "05": {"records": [{"area": "東京", "time": "00:30"}]},
            },
        }
        (root / "2025-04-01.json").write_text(json.dumps(day_a), encoding="utf-8")
        (root / "2025-04-02.json").write_text(json.dumps(day_b), encoding="utf-8")
        (root / "not-a-date.json").write_text("{}", encoding="utf-8")
        payload = rebuild(root)
        assert payload["dates"] == ["2025-04-01", "2025-04-02"]
        assert payload["dateCount"] == 2
        assert payload["days"]["2025-04-01"]["sources"]["02"]["records"] == 2
        assert payload["days"]["2025-04-02"]["dataTypes"] == ["02", "05"]
        reread = json.loads((root / "index.json").read_text(encoding="utf-8"))
        assert reread == payload
    print("[OK] OCCTO archive-index rebuild self-test (merge of per-day 02/05 files)")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--archive-dir", type=Path, default=ARCHIVE_DIR)
    args = parser.parse_args()
    if args.self_test:
        self_test()
        return 0
    payload = rebuild(args.archive_dir)
    print(
        f"[OK] OCCTO archive index rebuilt: {payload['dateCount']} days / "
        f"{payload['dates'][0]}〜{payload['dates'][-1]}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
