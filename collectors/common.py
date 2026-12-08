"""Shared helpers for all collectors.

Every collector turns its raw data into *hourly buckets* with the same shape:

    time (UTC hour start, ISO-8601) | source | category | value | unit

so that very different signals (GitHub events, app minutes, tokens, rain mm,
class minutes, mood) can be lined up on the same day x hour grid.
"""
from __future__ import annotations

import csv
import json
import os
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Dict, Iterable, List, Optional, Tuple

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")
EVENTS_CSV = os.environ.get("DD_EVENTS_CSV") or os.path.join(DATA_DIR, "events.csv")
CONFIG_DIR = os.path.join(ROOT, "config")

FIELDS = ["time", "source", "category", "value", "unit"]

Row = Dict[str, object]
BucketKey = Tuple[datetime, str]  # (hour start in UTC, category)


def load_config() -> dict:
    """Read config/config.json, falling back to config.example.json."""
    for name in ("config.json", "config.example.json"):
        path = os.path.join(CONFIG_DIR, name)
        if os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                return json.load(f)
    return {}


def parse_time(value: str) -> datetime:
    """Parse an ISO-8601 string (with 'Z' or offset) into an aware UTC datetime."""
    value = value.strip()
    if value.endswith("Z"):
        value = value[:-1] + "+00:00"
    dt = datetime.fromisoformat(value)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def hour_floor(dt: datetime) -> datetime:
    return dt.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)


def iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def split_interval(start: datetime, end: datetime) -> Iterable[Tuple[datetime, float]]:
    """Split [start, end) into (hour_start, minutes) pieces.

    An app used from 10:50 to 11:20 yields (10:00, 10.0) and (11:00, 20.0).
    """
    if end <= start:
        return
    cur = start
    while cur < end:
        bucket = hour_floor(cur)
        nxt = min(end, bucket + timedelta(hours=1))
        yield bucket, (nxt - cur).total_seconds() / 60.0
        cur = nxt


def buckets_to_rows(buckets: Dict[BucketKey, float], source: str, unit: str, ndigits: int = 2) -> List[Row]:
    rows = []
    for (hour, category), value in sorted(buckets.items()):
        if value == 0:
            continue
        rows.append({"time": iso(hour), "source": source, "category": category,
                     "value": round(value, ndigits), "unit": unit})
    return rows


def new_buckets() -> Dict[BucketKey, float]:
    return defaultdict(float)


def read_events(path: str = EVENTS_CSV) -> List[Row]:
    if not os.path.exists(path):
        return []
    with open(path, newline="", encoding="utf-8") as f:
        rows = []
        for r in csv.DictReader(f):
            try:
                r["value"] = float(r["value"])
            except (TypeError, ValueError):
                continue
            rows.append(r)
        return rows


def write_source(source_rows: List[Row], sources: Iterable[str], path: str = EVENTS_CSV) -> int:
    """Replace every row of the given source(s) in events.csv with source_rows.

    Rows of other sources are kept, so collectors can run independently.
    Returns the number of rows written for these sources.
    """
    sources = set(sources)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    kept = [r for r in read_events(path) if r["source"] not in sources]
    merged = kept + list(source_rows)
    merged.sort(key=lambda r: (r["time"], r["source"], r["category"]))
    tmp = path + ".tmp"
    with open(tmp, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        for r in merged:
            w.writerow({k: r[k] for k in FIELDS})
    os.replace(tmp, path)  # atomic: the API server never reads a half-written file
    return len(source_rows)


def since_days(days: int, now: Optional[datetime] = None) -> datetime:
    now = now or datetime.now(timezone.utc)
    return hour_floor(now - timedelta(days=days))
