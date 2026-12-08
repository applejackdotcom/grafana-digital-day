"""Generate a realistic, fully synthetic events.csv for demos and the public repo.

Real personal data should never be committed. This generator creates N weeks
of a plausible student's digital life with a few *planted* effects, so the
analysis in the panel has something real to discover and we can check that it
finds it:

  * rainy hours  -> ~35% more screen time (indoor effect)
  * class hours  -> less phone/browser, more Notes
  * evenings     -> GitHub pushes; AI prompts cluster before deadlines (Thu)
  * mood         -> slightly lower on days with > 7h screen time

    python3 collectors/sample_data.py [--weeks 8] [--seed 42]
"""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import sys
from datetime import date, datetime, timedelta, timezone

try:
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover
    sys.exit("sample_data: Python 3.9+ is required")

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import CONFIG_DIR, EVENTS_CSV, hour_floor, iso, write_source  # noqa: E402
from schedule import expand  # noqa: E402

TZ = ZoneInfo("Europe/Istanbul")
APPS = {  # app: (base minutes per active hour, weight in class, weight when raining)
    "Safari": (14, 0.5, 1.3), "Code": (12, 0.2, 1.4), "WhatsApp": (6, 0.6, 1.2),
    "Spotify": (4, 0.3, 1.1), "Notion": (5, 1.8, 1.2), "Claude": (5, 0.4, 1.3),
    "Instagram": (6, 0.4, 1.6), "Terminal": (4, 0.1, 1.3),
}
REPOS = ["grafana-digital-day", "cv-site", "pomodoro", "assignment5"]


def activity(hour: int, weekday: int) -> float:
    """Probability-like activity curve over the day (late riser, night owl)."""
    if 2 <= hour < 9:
        return 0.02
    base = 0.25 + 0.55 * math.exp(-((hour - 21) ** 2) / 18) + 0.35 * math.exp(-((hour - 14) ** 2) / 10)
    return min(1.0, base * (1.15 if weekday >= 5 else 1.0))


def rain_series(days: list, rng: random.Random) -> dict:
    """Rainy *spells* (a few days long), as in an Istanbul winter."""
    rain, raining = {}, False
    for d in days:
        raining = rng.random() < (0.55 if raining else 0.22)
        for h in range(24):
            wet = raining and rng.random() < 0.55
            rain[(d, h)] = round(rng.uniform(0.2, 3.5), 1) if wet else 0.0
    return rain


def generate(weeks: int, seed: int, end: date | None = None) -> list:
    rng = random.Random(seed)
    end = end or date.today()
    days = [end - timedelta(days=i) for i in range(weeks * 7 - 1, -1, -1)]
    with open(os.path.join(CONFIG_DIR, "schedule.example.json"), encoding="utf-8") as f:
        sched = json.load(f)
    sched["semester_start"] = days[0].isoformat()
    sched["semester_end"] = end.isoformat()
    class_rows = expand(sched)
    in_class = {r["time"] for r in class_rows if r["value"] >= 30}
    rain = rain_series(days, rng)
    rows = list(class_rows)
    screen_per_day = {}
    for d in days:
        wd = d.weekday()
        day_temp = 11 - 4 * (d.toordinal() % 60) / 60 + rng.uniform(-2, 2)
        for h in range(24):
            local = datetime(d.year, d.month, d.day, h, tzinfo=TZ)
            t = iso(hour_floor(local))
            mm = rain[(d, h)]
            temp = day_temp + 4 * math.sin((h - 9) / 24 * 2 * math.pi) - (1.5 if mm else 0)
            code = 61 if mm > 1.5 else 51 if mm > 0 else (3 if rng.random() < 0.4 else 1)
            rows += [
                {"time": t, "source": "weather", "category": "temperature", "value": round(temp, 1), "unit": "°C"},
                {"time": t, "source": "weather", "category": "precipitation", "value": mm, "unit": "mm"},
                {"time": t, "source": "weather", "category": "weather_code", "value": code, "unit": "wmo"},
            ]
            act = activity(h, wd)
            if rng.random() > act + 0.1:
                continue
            klass = t in in_class
            wet = mm > 0
            for app, (base, w_class, w_rain) in APPS.items():
                m = base * act * rng.uniform(0.3, 1.6) * (w_class if klass else 1) * (w_rain if wet else 1)
                if app == "Code" and wd == 3 and 19 <= h <= 23:   # Thursday deadline crunch
                    m *= 2.2
                m = min(m, 45)
                if m >= 1:
                    rows.append({"time": t, "source": "screen", "category": app, "value": round(m, 1), "unit": "min"})
                    screen_per_day[d] = screen_per_day.get(d, 0) + m
            if 19 <= h <= 24 and not klass and rng.random() < 0.35 + (0.3 if wd == 3 else 0):
                rows.append({"time": t, "source": "github", "category": rng.choice(REPOS),
                             "value": rng.randint(1, 4), "unit": "events"})
            p_ai = 0.25 + (0.35 if wd in (2, 3) else 0) + (0.1 if wet else 0)
            if not klass and rng.random() < p_ai * act * 1.6:
                n = rng.randint(1, 6)
                tool = "claude-code" if rng.random() < 0.65 else "chatgpt"
                rows.append({"time": t, "source": "ai", "category": tool, "value": n, "unit": "prompts"})
                if tool == "claude-code":
                    rows.append({"time": t, "source": "ai_tokens", "category": tool,
                                 "value": n * rng.randint(2500, 9000), "unit": "tokens"})
    for d in days:  # one evening mood entry per day (Daylio style)
        if rng.random() < 0.85:
            hours = screen_per_day.get(d, 0) / 60
            m = 3.8 - (0.9 if hours > 7 else 0) + rng.uniform(-1.1, 1.1)
            local = datetime(d.year, d.month, d.day, 22, tzinfo=TZ)
            rows.append({"time": iso(local), "source": "mood", "category": "mood",
                         "value": max(1, min(5, round(m))), "unit": "score"})
    return rows


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--weeks", type=int, default=8)
    p.add_argument("--seed", type=int, default=42)
    a = p.parse_args()
    rows = generate(a.weeks, a.seed)
    sources = {r["source"] for r in rows}
    write_source(rows, sources)
    print(f"sample_data: wrote {len(rows)} synthetic rows ({', '.join(sorted(sources))}) to {EVENTS_CSV}")


if __name__ == "__main__":
    main()
