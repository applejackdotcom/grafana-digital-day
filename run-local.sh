#!/usr/bin/env bash
# Run everything WITHOUT Docker (macOS / Linux):
#   ./run-local.sh            uses data/events.csv (create it with collectors/sample_data.py or collect_all.py)
# Grafana: download the standalone build once from https://grafana.com/grafana/download (OS: macOS / Linux, "Standalone")
# and extract it into .grafana-local/ (any grafana-* folder there is picked up).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
GRAFANA_HOME="$(ls -d "$ROOT"/.grafana-local/grafana-* 2>/dev/null | head -1 || true)"
if [ -z "$GRAFANA_HOME" ]; then
  echo "Grafana not found in .grafana-local/. See the comment at the top of this script." >&2
  exit 1
fi
[ -f "$ROOT/data/events.csv" ] || python3 "$ROOT/collectors/sample_data.py"

STATE="$ROOT/.grafana-local/state"
mkdir -p "$STATE/plugins" "$STATE/data" "$STATE/logs"
ln -sfn "$ROOT/boun-digitalday-panel/dist" "$STATE/plugins/boun-digitalday-panel"
ln -sfn "$ROOT/boun-digitalday-datasource/dist" "$STATE/plugins/boun-digitalday-datasource"

python3 "$ROOT/server/server.py" --port 8090 ${DD_DEMO_LIVE:+--demo-live} &
API_PID=$!
trap 'kill $API_PID 2>/dev/null || true' EXIT

export DD_API_URL="http://localhost:8090" DD_DASHBOARDS_PATH="$ROOT/provisioning/dashboards"
export GF_PATHS_DATA="$STATE/data" GF_PATHS_LOGS="$STATE/logs" GF_PATHS_PLUGINS="$STATE/plugins"
export GF_PATHS_PROVISIONING="$ROOT/provisioning"
export GF_PLUGINS_ALLOW_LOADING_UNSIGNED_PLUGINS="boun-digitalday-panel,boun-digitalday-datasource"
export GF_AUTH_ANONYMOUS_ENABLED=true GF_AUTH_ANONYMOUS_ORG_ROLE=Admin
export GF_DASHBOARDS_DEFAULT_HOME_DASHBOARD_PATH="$ROOT/provisioning/dashboards/digital-day.json"
echo "Grafana: http://localhost:3000   API: http://localhost:8090"
"$GRAFANA_HOME/bin/grafana" server --homepath "$GRAFANA_HOME"
