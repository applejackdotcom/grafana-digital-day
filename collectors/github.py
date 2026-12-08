"""GitHub activity -> hourly event counts per repository.

Uses the public events API (last 90 days, max 300 events). A personal access
token in the GITHUB_TOKEN environment variable raises the rate limit and also
includes your private-repo events; it is optional.

    python3 collectors/github.py --user <github-username> [--days 90]
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import buckets_to_rows, hour_floor, load_config, new_buckets, parse_time, since_days, write_source  # noqa: E402

API = "https://api.github.com"


def fetch_events(user: str, token: str | None, pages: int = 3) -> list:
    events = []
    for page in range(1, pages + 1):
        req = urllib.request.Request(
            f"{API}/users/{user}/events?per_page=100&page={page}",
            headers={"Accept": "application/vnd.github+json", "User-Agent": "digital-day-collector"},
        )
        if token:
            req.add_header("Authorization", f"Bearer {token}")
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                batch = json.load(resp)
        except urllib.error.HTTPError as e:
            if e.code == 422:  # GitHub refuses pages past the 300-event window
                break
            raise
        if not batch:
            break
        events.extend(batch)
    return events


def to_rows(events: list, days: int) -> list:
    start = since_days(days)
    buckets = new_buckets()
    for ev in events:
        t = parse_time(ev["created_at"])
        if t < start:
            continue
        repo = ev.get("repo", {}).get("name", "unknown").split("/")[-1]
        # A push may contain several commits; count each commit as activity.
        weight = 1
        if ev.get("type") == "PushEvent":
            weight = max(1, int(ev.get("payload", {}).get("size") or 1))
        buckets[(hour_floor(t), repo)] += weight
    return buckets_to_rows(buckets, "github", "events", 0)


def main() -> None:
    cfg = load_config()
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--user", default=cfg.get("github_user"))
    p.add_argument("--days", type=int, default=cfg.get("days", 90))
    a = p.parse_args()
    if not a.user:
        sys.exit("github: set github_user in config/config.json or pass --user")
    rows = to_rows(fetch_events(a.user, os.environ.get("GITHUB_TOKEN")), a.days)
    print(f"github: {write_source(rows, ['github'])} hourly rows")


if __name__ == "__main__":
    main()
