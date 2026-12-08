"""Run every collector whose data is available, skipping the ones that are not.

    python3 collectors/collect_all.py
"""
from __future__ import annotations

import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
STEPS = ["schedule.py", "weather.py", "github.py", "activitywatch.py", "ai_usage.py", "mood.py"]


def main() -> None:
    failed = []
    for step in STEPS:
        print(f"--> {step}")
        r = subprocess.run([sys.executable, os.path.join(HERE, step)])
        if r.returncode != 0:
            failed.append(step)
    if failed:
        print(f"\nskipped/failed: {', '.join(failed)} (see messages above); the rest was written.")


if __name__ == "__main__":
    main()
