"""Mood entries -> mood score (1-5) at the hour it was logged.

Accepts either
  * a Daylio CSV export (More > Export entries > CSV), columns:
    full_date, date, weekday, time, mood, activities, note_title, note
  * or a simple manual CSV:  time,mood   (e.g. 2026-12-08T21:00,4)

Daylio mood names map to: rad=5 good=4 meh=3 bad=2 awful=1. Custom moods can be
mapped in config/config.json under "mood_map".

    python3 collectors/mood.py --file ~/Downloads/daylio_export.csv
"""
from __future__ import annotations

import argparse
import csv
import os
import sys
from datetime import datetime

try:
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover
    sys.exit("mood: Python 3.9+ is required")

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import hour_floor, iso, load_config, write_source  # noqa: E402

DEFAULT_MAP = {"rad": 5, "good": 4, "meh": 3, "bad": 2, "awful": 1,
               "harika": 5, "iyi": 4, "idare eder": 3, "kötü": 2, "berbat": 1}


def parse_clock(text: str):
    text = text.strip()
    for fmt in ("%H:%M", "%I:%M %p", "%I:%M%p"):
        try:
            return datetime.strptime(text, fmt).time()
        except ValueError:
            pass
    raise ValueError(f"unknown time format: {text!r}")


def score(mood: str, mapping: dict):
    m = mood.strip().lower()
    if m in mapping:
        return mapping[m]
    try:
        return float(m)
    except ValueError:
        return None


def to_rows(reader, tz, mapping: dict) -> list:
    per_hour = {}
    for r in reader:
        r = {(k or "").strip().lower(): (v or "") for k, v in r.items()}
        if "full_date" in r:   # Daylio
            d = datetime.strptime(r["full_date"].strip(), "%Y-%m-%d")
            t = datetime.combine(d.date(), parse_clock(r["time"]), tzinfo=tz)
        else:                  # manual
            t = datetime.fromisoformat(r["time"].strip())
            if t.tzinfo is None:
                t = t.replace(tzinfo=tz)
        s = score(r.get("mood", ""), mapping)
        if s is None:
            continue
        per_hour.setdefault(hour_floor(t), []).append(s)
    return [{"time": iso(h), "source": "mood", "category": "mood",
             "value": round(sum(v) / len(v), 2), "unit": "score"} for h, v in sorted(per_hour.items())]


def main() -> None:
    cfg = load_config()
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--file", default=cfg.get("mood_csv"))
    a = p.parse_args()
    if not a.file or not os.path.exists(os.path.expanduser(a.file)):
        sys.exit("mood: pass --file <daylio_export.csv> or set mood_csv in config/config.json")
    mapping = dict(DEFAULT_MAP, **{k.lower(): v for k, v in cfg.get("mood_map", {}).items()})
    tz = ZoneInfo(cfg.get("timezone", "Europe/Istanbul"))
    with open(os.path.expanduser(a.file), newline="", encoding="utf-8-sig") as f:
        rows = to_rows(csv.DictReader(f), tz, mapping)
    print(f"mood: {write_source(rows, ['mood'])} rows")


if __name__ == "__main__":
    main()
