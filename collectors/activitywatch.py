"""Screen time per application from ActivityWatch -> minutes per app per hour.

ActivityWatch (https://activitywatch.net) runs locally and exposes a REST API on
http://localhost:5600. We read the window watcher bucket (which app was in
front) and drop the time the AFK watcher marks as "away from keyboard".

    python3 collectors/activitywatch.py [--days 30] [--url http://localhost:5600]
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import buckets_to_rows, iso, load_config, new_buckets, parse_time, since_days, split_interval, write_source  # noqa: E402


def get(url: str):
    with urllib.request.urlopen(url, timeout=30) as resp:
        return json.load(resp)


def find_bucket(buckets: dict, prefix: str) -> str | None:
    for bid in buckets:
        if bid.startswith(prefix):
            return bid
    return None


def events(base: str, bucket: str, start: datetime, end: datetime) -> list:
    q = urllib.parse.urlencode({"start": iso(start), "end": iso(end), "limit": -1})
    return get(f"{base}/api/0/buckets/{urllib.parse.quote(bucket)}/events?{q}")


def intervals(evts: list, keep=lambda e: True) -> list:
    out = []
    for e in evts:
        if not keep(e):
            continue
        s = parse_time(e["timestamp"])
        out.append((s, s + timedelta(seconds=float(e.get("duration", 0))), e.get("data", {})))
    return out


def subtract(start: datetime, end: datetime, away: list) -> list:
    """Remove AFK periods from one [start, end) interval."""
    pieces = [(start, end)]
    for a_start, a_end, _ in away:
        nxt = []
        for s, e in pieces:
            if a_end <= s or a_start >= e:
                nxt.append((s, e))
                continue
            if s < a_start:
                nxt.append((s, a_start))
            if a_end < e:
                nxt.append((a_end, e))
        pieces = nxt
    return pieces


def to_rows(window_events: list, afk_events: list, min_minutes: float = 0.5) -> list:
    away = intervals(afk_events, keep=lambda e: e.get("data", {}).get("status") == "afk")
    buckets = new_buckets()
    for s, e, data in intervals(window_events):
        app = data.get("app") or "unknown"
        for ps, pe in subtract(s, e, away):
            for hour, minutes in split_interval(ps, pe):
                buckets[(hour, app)] += minutes
    rows = buckets_to_rows(buckets, "screen", "min", 1)
    return [r for r in rows if r["value"] >= min_minutes]


def main() -> None:
    cfg = load_config()
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--url", default=cfg.get("activitywatch_url", "http://localhost:5600"))
    p.add_argument("--days", type=int, default=cfg.get("days", 30))
    a = p.parse_args()
    try:
        buckets = get(f"{a.url}/api/0/buckets/")
    except OSError as e:
        sys.exit(f"activitywatch: cannot reach {a.url} ({e}). Is ActivityWatch running?")
    win = find_bucket(buckets, "aw-watcher-window")
    afk = find_bucket(buckets, "aw-watcher-afk")
    if not win:
        sys.exit("activitywatch: no aw-watcher-window bucket yet; let it record for a while.")
    start, end = since_days(a.days), datetime.now(timezone.utc)
    w = events(a.url, win, start, end)
    f = events(a.url, afk, start, end) if afk else []
    rows = to_rows(w, f)
    print(f"activitywatch: {write_source(rows, ['screen'])} hourly rows")


if __name__ == "__main__":
    main()
