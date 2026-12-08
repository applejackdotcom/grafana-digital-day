"""Generates provisioning/dashboards/digital-day.json (kept as code so it stays consistent)."""
import json
import os

DS = {"type": "boun-digitalday-datasource", "uid": "digitalday"}
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "provisioning", "dashboards", "digital-day.json")


def q(ref, sources, fmt="long", agg="hour", category=""):
    return {"refId": ref, "datasource": DS, "sources": sources, "category": category, "agg": agg, "format": fmt}


def dd_panel(pid, title, grid, mode, layer, insights=True):
    return {
        "id": pid, "type": "boun-digitalday-panel", "title": title, "datasource": DS, "gridPos": grid,
        "targets": [q("A", [])],
        "options": {"authors": "Deniz Karasakal & Tuna Taçkın", "mode": mode, "layer": layer, "color": "blue",
                    "showSchedule": True, "showWeather": True, "showMood": True, "showInsights": insights,
                    "aiProvider": "offline", "aiModel": "claude-opus-5-5", "language": "en",
                    "liveEnabled": True, "liveUrl": "ws://localhost:8090/live"},
    }


panels = [
    dd_panel(1, "Digital Day: average week", {"x": 0, "y": 0, "w": 24, "h": 14}, "week", "combined"),
    dd_panel(2, "Day by day (screen time)", {"x": 0, "y": 14, "w": 14, "h": 16}, "days", "screen", insights=False),
    {
        "id": 3, "type": "piechart", "title": "Screen time per app", "datasource": DS,
        "gridPos": {"x": 14, "y": 14, "w": 10, "h": 8},
        "targets": [q("A", ["screen"], fmt="summary")],
        "options": {"reduceOptions": {"values": True, "calcs": ["lastNotNull"], "fields": ""},
                    "pieType": "donut", "legend": {"displayMode": "table", "placement": "right", "values": ["value"]},
                    "displayLabels": ["name"]},
        "fieldConfig": {"defaults": {"unit": "m"}, "overrides": []},
        "transformations": [{"id": "organize", "options": {"excludeByName": {"source": True, "unit": True}}}],
    },
    {
        "id": 4, "type": "stat", "title": "AI usage in range", "datasource": DS,
        "gridPos": {"x": 14, "y": 22, "w": 10, "h": 8},
        "targets": [q("A", ["ai", "ai_tokens"], fmt="summary")],
        "options": {"reduceOptions": {"values": True, "calcs": ["lastNotNull"], "fields": ""},
                    "colorMode": "background", "graphMode": "none", "textMode": "value_and_name"},
        "fieldConfig": {"defaults": {"unit": "short", "decimals": 0, "color": {"mode": "fixed", "fixedColor": "purple"}}, "overrides": []},
        "transformations": [{"id": "organize", "options": {"excludeByName": {"unit": True}}}],
    },
    {
        "id": 5, "type": "timeseries", "title": "Daily screen time per app", "datasource": DS,
        "gridPos": {"x": 0, "y": 30, "w": 14, "h": 9},
        "targets": [q("A", ["screen"], fmt="timeseries", agg="day")],
        "fieldConfig": {"defaults": {"unit": "m", "custom": {"drawStyle": "bars", "fillOpacity": 80,
                                                           "stacking": {"mode": "normal"}}}, "overrides": []},
        "options": {"legend": {"displayMode": "list", "placement": "bottom"}, "tooltip": {"mode": "multi"}},
    },
    {
        "id": 6, "type": "timeseries", "title": "Weather (Boğaziçi)", "datasource": DS,
        "gridPos": {"x": 14, "y": 30, "w": 10, "h": 9},
        "targets": [q("A", ["weather"], fmt="timeseries", agg="day", category="temperature,precipitation")],
        "fieldConfig": {"defaults": {"custom": {"drawStyle": "line", "fillOpacity": 10}},
                        "overrides": [{"matcher": {"id": "byName", "options": "precipitation"},
                                       "properties": [{"id": "custom.drawStyle", "value": "bars"},
                                                      {"id": "custom.axisPlacement", "value": "right"},
                                                      {"id": "color", "value": {"mode": "fixed", "fixedColor": "light-blue"}}]}]},
    },
    {
        "id": 7, "type": "timeseries", "title": "GitHub & AI prompts per day", "datasource": DS,
        "gridPos": {"x": 0, "y": 39, "w": 24, "h": 8},
        "targets": [q("A", ["github", "ai"], fmt="timeseries", agg="day")],
        "fieldConfig": {"defaults": {"custom": {"drawStyle": "bars", "fillOpacity": 70, "stacking": {"mode": "normal"}}},
                        "overrides": []},
    },
]

dashboard = {
    "uid": "digital-day",
    "title": "Digital Day",
    "tags": ["mis233", "digital-day"],
    "timezone": "browser",
    "schemaVersion": 41,
    "time": {"from": "now-30d", "to": "now"},
    "refresh": "",
    "panels": panels,
}

with open(OUT, "w", encoding="utf-8") as f:
    json.dump(dashboard, f, indent=2, ensure_ascii=False)
print("wrote", OUT)
