"""Weekly class schedule -> minutes of class per hour.

There is no public API for the Boğaziçi timetable, so the schedule is a small
hand-written JSON file (config/schedule.json):

    {
      "timezone": "Europe/Istanbul",
      "semester_start": "2026-09-21",
      "semester_end": "2027-01-02",
      "classes": [
        {"code": "MIS 233", "day": "Tue", "start": "10:00", "end": "11:50"},
        ...
      ]
    }

    python3 collectors/schedule.py [--file config/schedule.json]
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import date, datetime, timedelta

try:
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover
    sys.exit("schedule: Python 3.9+ is required")

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import CONFIG_DIR, buckets_to_rows, new_buckets, split_interval, write_source  # noqa: E402

DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def expand(schedule: dict, until: date | None = None) -> list:
    tz = ZoneInfo(schedule.get("timezone", "Europe/Istanbul"))
    start = date.fromisoformat(schedule["semester_start"])
    end = date.fromisoformat(schedule["semester_end"])
    if until:
        end = min(end, until)
    holidays = {date.fromisoformat(d) for d in schedule.get("holidays", [])}
    buckets = new_buckets()
    d = start
    while d <= end:
        if d not in holidays:
            for c in schedule["classes"]:
                if DAYS.index(c["day"][:3].title()) != d.weekday():
                    continue
                sh, sm = map(int, c["start"].split(":"))
                eh, em = map(int, c["end"].split(":"))
                s = datetime(d.year, d.month, d.day, sh, sm, tzinfo=tz)
                e = datetime(d.year, d.month, d.day, eh, em, tzinfo=tz)
                for hour, minutes in split_interval(s, e):
                    buckets[(hour, c["code"])] += minutes
        d += timedelta(days=1)
    return buckets_to_rows(buckets, "schedule", "min", 0)


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--file", default=os.path.join(CONFIG_DIR, "schedule.json"))
    a = p.parse_args()
    if not os.path.exists(a.file):
        a.file = os.path.join(CONFIG_DIR, "schedule.example.json")
    with open(a.file, encoding="utf-8") as f:
        sched = json.load(f)
    rows = expand(sched, until=date.today() + timedelta(days=7))
    print(f"schedule: {write_source(rows, ['schedule'])} hourly rows from {os.path.basename(a.file)}")


if __name__ == "__main__":
    main()
