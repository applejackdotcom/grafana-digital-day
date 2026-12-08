"""Unit tests for the collectors and the API (stdlib unittest; run: python3 -m unittest discover tests_py)."""
import io
import os
import sys
import tempfile
import unittest
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "collectors"))
sys.path.insert(0, os.path.join(ROOT, "server"))

import activitywatch  # noqa: E402
import ai_usage  # noqa: E402
import common  # noqa: E402
import mood  # noqa: E402
import schedule  # noqa: E402
import server  # noqa: E402
from zoneinfo import ZoneInfo  # noqa: E402

UTC = timezone.utc


class CommonTests(unittest.TestCase):
    def test_split_interval_across_hours(self):
        s = datetime(2026, 12, 8, 10, 50, tzinfo=UTC)
        e = datetime(2026, 12, 8, 11, 20, tzinfo=UTC)
        parts = list(common.split_interval(s, e))
        self.assertEqual([(h.hour, m) for h, m in parts], [(10, 10.0), (11, 20.0)])

    def test_write_source_replaces_only_that_source(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "events.csv")
            common.write_source([{"time": "2026-12-08T10:00:00Z", "source": "a", "category": "x", "value": 1, "unit": ""}], ["a"], path)
            common.write_source([{"time": "2026-12-08T10:00:00Z", "source": "b", "category": "y", "value": 2, "unit": ""}], ["b"], path)
            common.write_source([{"time": "2026-12-08T11:00:00Z", "source": "a", "category": "x", "value": 3, "unit": ""}], ["a"], path)
            rows = common.read_events(path)
            self.assertEqual(sorted((r["source"], r["value"]) for r in rows), [("a", 3.0), ("b", 2.0)])


class ActivityWatchTests(unittest.TestCase):
    def test_afk_time_is_removed(self):
        window = [{"timestamp": "2026-12-08T10:00:00+00:00", "duration": 3600, "data": {"app": "Code"}}]
        afk = [{"timestamp": "2026-12-08T10:20:00+00:00", "duration": 600, "data": {"status": "afk"}}]
        rows = activitywatch.to_rows(window, afk)
        self.assertEqual(rows, [{"time": "2026-12-08T10:00:00Z", "source": "screen", "category": "Code", "value": 50.0, "unit": "min"}])


class AiUsageTests(unittest.TestCase):
    def test_claude_code_prompts_and_deduplicated_tokens(self):
        lines = [
            '{"type":"user","timestamp":"2026-12-08T10:05:00Z","message":{"content":"hello"}}',
            '{"type":"user","timestamp":"2026-12-08T10:06:00Z","message":{"content":[{"type":"tool_result"}]}}',
            '{"type":"assistant","timestamp":"2026-12-08T10:07:00Z","message":{"id":"m1","usage":{"input_tokens":100,"output_tokens":50,"cache_read_input_tokens":9999}}}',
            '{"type":"assistant","timestamp":"2026-12-08T10:07:01Z","message":{"id":"m1","usage":{"input_tokens":100,"output_tokens":50}}}',
            'not json',
        ]
        prompts, tokens = common.new_buckets(), common.new_buckets()
        ai_usage.claude_code(lines, datetime(2026, 1, 1, tzinfo=UTC), prompts, tokens)
        self.assertEqual(list(prompts.values()), [1])
        self.assertEqual(list(tokens.values()), [150])


class ScheduleTests(unittest.TestCase):
    def test_weekly_class_is_expanded_into_hours(self):
        sched = {"timezone": "Europe/Istanbul", "semester_start": "2026-12-07", "semester_end": "2026-12-13",
                 "classes": [{"code": "MIS 233", "day": "Tue", "start": "10:00", "end": "11:50"}]}
        rows = schedule.expand(sched)
        # 10:00 Istanbul == 07:00 UTC
        self.assertEqual([(r["time"], r["value"]) for r in rows], [("2026-12-08T07:00:00Z", 60), ("2026-12-08T08:00:00Z", 50)])


class MoodTests(unittest.TestCase):
    def test_daylio_export(self):
        csv_text = "full_date,date,weekday,time,mood,activities,note_title,note\n2026-12-08,Dec 8,Tuesday,9:30 PM,good,,,\n2026-12-07,Dec 7,Monday,21:10,awful,,,\n"
        import csv
        rows = mood.to_rows(csv.DictReader(io.StringIO(csv_text)), ZoneInfo("Europe/Istanbul"), mood.DEFAULT_MAP)
        self.assertEqual([(r["time"], r["value"]) for r in rows], [("2026-12-07T18:00:00Z", 1.0), ("2026-12-08T18:00:00Z", 4.0)])


class ServerTests(unittest.TestCase):
    rows = [
        {"time": 0, "source": "screen", "category": "Code", "value": 10.0, "unit": "min"},
        {"time": 3600000, "source": "screen", "category": "Code", "value": 20.0, "unit": "min"},
        {"time": 3600000, "source": "weather", "category": "temperature", "value": 10.0, "unit": "°C"},
        {"time": 7200000, "source": "weather", "category": "temperature", "value": 20.0, "unit": "°C"},
    ]

    def test_filter_by_source(self):
        out = server.query(self.rows, {"source": ["weather"]})
        self.assertEqual(len(out), 2)

    def test_daily_aggregation_sums_amounts_and_averages_levels(self):
        out = {(r["source"], r["category"]): r["value"] for r in server.query(self.rows, {"agg": ["day"]})}
        self.assertEqual(out[("screen", "Code")], 30.0)
        self.assertEqual(out[("weather", "temperature")], 15.0)

    def test_websocket_accept_key(self):
        # example from RFC 6455 section 1.3
        self.assertEqual(server.ws_accept_key("dGhlIHNhbXBsZSBub25jZQ=="), "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=")


if __name__ == "__main__":
    unittest.main()
