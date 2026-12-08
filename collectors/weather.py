"""Hourly weather from Open-Meteo (free, no API key).

The archive API lags a few days behind, so the last week comes from the
forecast API's `past_days`. Categories: temperature (°C), precipitation (mm),
cloud_cover (%), weather_code (WMO code).

    python3 collectors/weather.py [--days 90] [--lat 41.0839 --lon 29.0509]
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.parse
import urllib.request
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import iso, load_config, parse_time, write_source  # noqa: E402

VARS = {"temperature_2m": ("temperature", "°C"), "precipitation": ("precipitation", "mm"),
        "cloud_cover": ("cloud_cover", "%"), "weather_code": ("weather_code", "wmo")}


def fetch(url: str, params: dict) -> dict:
    with urllib.request.urlopen(f"{url}?{urllib.parse.urlencode(params)}", timeout=30) as resp:
        return json.load(resp)


def to_rows(payload: dict) -> dict:
    """Return {(time, category): row}; keyed so archive and forecast can be merged."""
    out = {}
    hourly = payload.get("hourly") or {}
    times = hourly.get("time") or []
    for var, (cat, unit) in VARS.items():
        for t, v in zip(times, hourly.get(var) or []):
            if v is None:
                continue
            stamp = iso(parse_time(t + ":00Z" if len(t) == 16 else t))
            out[(stamp, cat)] = {"time": stamp, "source": "weather", "category": cat, "value": v, "unit": unit}
    return out


def main() -> None:
    cfg = load_config()
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--days", type=int, default=cfg.get("days", 90))
    p.add_argument("--lat", type=float, default=cfg.get("latitude", 41.0839))   # Boğaziçi South Campus
    p.add_argument("--lon", type=float, default=cfg.get("longitude", 29.0509))
    a = p.parse_args()
    common = {"latitude": a.lat, "longitude": a.lon, "hourly": ",".join(VARS), "timezone": "GMT"}
    today = date.today()
    rows = to_rows(fetch("https://archive-api.open-meteo.com/v1/archive", dict(
        common, start_date=(today - timedelta(days=a.days)).isoformat(), end_date=(today - timedelta(days=6)).isoformat())))
    rows.update(to_rows(fetch("https://api.open-meteo.com/v1/forecast", dict(common, past_days=7, forecast_days=1))))
    print(f"weather: {write_source(list(rows.values()), ['weather'])} hourly rows")


if __name__ == "__main__":
    main()
