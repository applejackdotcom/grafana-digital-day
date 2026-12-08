# Digital Day: a Grafana panel and data source for your own digital time

**MIS 233.01 Advanced Web Development, Boğaziçi University, final project**
**Group:** Deniz Karasakal · Tuna Taçkın

Digital Day puts one student's digital life on a single **weekday × hour grid**: screen time per
app, GitHub activity, AI tool usage (prompts and tokens), the weekly class schedule, the weather on
campus, and mood. You can see what you actually do in the gaps between classes, whether rainy days
look different, and when you code. A statistics layer tests each pattern, and an optional AI layer
**only narrates numbers it was given**. Every number in its answer is checked against the data
before it is shown.

![Digital Day dashboard](docs/screenshots/dashboard.jpg)

## What's in the repository

| Part | Folder | What it does |
|---|---|---|
| **Panel plugin** `boun-digitalday-panel` | `boun-digitalday-panel/` | Heatmap (average week or day by day), class outlines, rain markers, mood per day, hover/click details, insights with permutation tests, Claude summaries with a grounding check, live WebSocket badge. Shows "Developed by …" in the panel footer. |
| **Data source plugin** `boun-digitalday-datasource` | `boun-digitalday-datasource/` | Queries the Digital Day API through Grafana's data proxy. Query editor: sources, category filter, hour/day buckets, 3 output formats (long / time series / summary table). Template variables. Clear errors when the API is unreachable. |
| **Collectors** | `collectors/` | Python (standard library only). Turn each source into the same hourly rows: `time, source, category, value, unit`. |
| **API** | `server/server.py` | Serves `data/events.csv` over REST (`/health`, `/api/sources`, `/api/events`) and pushes live updates over a WebSocket (`/live`). Standard library only, WebSocket handshake and framing written by hand (RFC 6455). |
| **Dashboard** | `provisioning/` | Data source and a 7-panel dashboard, provisioned automatically. |
| **Tests** | `*/src/**/*.test.ts`, `tests_py/` | 30 Jest tests (both plugins) and 9 Python unit tests. Playwright e2e specs in each plugin's `tests/`. |

```
 ActivityWatch ─┐
 GitHub API ────┤
 Claude Code / ─┤   collectors/*.py        server/server.py          Grafana
 ChatGPT export │ ─────────────────► data/events.csv ──► REST /api ──► data source plugin ──► panel plugin
 Open-Meteo ────┤   (hourly rows)                    └─► WS /live ─────────────────────────────┘  │
 schedule.json ─┤                                                                               ▼
 Daylio CSV ────┘                                                        stats.ts ─► Claude (optional)
```

## Data sources

| Signal | Collector | Where it comes from |
|---|---|---|
| Screen time per app | `activitywatch.py` | [ActivityWatch](https://activitywatch.net) local REST API; AFK time is subtracted |
| GitHub | `github.py` | GitHub events API (last 90 days); commits in a push are counted individually |
| AI usage | `ai_usage.py` | Claude Code transcripts (`~/.claude/projects/**/*.jsonl`): prompts and exact token usage, de-duplicated per message. ChatGPT data export: prompts |
| Classes | `schedule.py` | `config/schedule.json` (weekly timetable, semester dates, holidays). Boğaziçi has no public timetable API |
| Weather | `weather.py` | [Open-Meteo](https://open-meteo.com) archive + forecast (no API key), South Campus coordinates |
| Mood | `mood.py` | Daylio CSV export, or a simple `time,mood` CSV |
| Demo data | `sample_data.py` | Synthetic 8 weeks with planted effects (rain → more screen time, Thursday deadline crunch) |

Personal data never leaves the machine and is git-ignored. The repository only ships the synthetic
`data/sample_events.csv`.

## Run it

Requirements: Node.js ≥ 24, Python ≥ 3.9, and Docker Desktop (or the standalone Grafana build, see below).

```bash
# 1. build both plugins
cd boun-digitalday-panel && npm install && npm run build && cd ..
cd boun-digitalday-datasource && npm install && npm run build && cd ..

# 2. data: synthetic demo data …
python3 collectors/sample_data.py
#    … or your own (copy config/*.example.json to config/config.json and config/schedule.json first)
python3 collectors/collect_all.py

# 3. start Grafana + API
docker compose up
```

Open <http://localhost:3000>. The **Digital Day** dashboard is the home page.

**Without Docker:** extract the standalone Grafana build into `.grafana-local/` and run `./run-local.sh`.

Live updates: the API watches `events.csv`. Re-run a collector and the open dashboards refresh by
themselves over the WebSocket. With ActivityWatch running, the panel header shows the app currently
in front (`DD_DEMO_LIVE=1` simulates this).

## Panel options

| Group | Option | |
|---|---|---|
| — | Developed by | names in the footer (required by the assignment; falls back to the default if empty) |
| Grid | Rows | *Average week* (Mon–Sun, averaged per day over the range) or *Day by day* |
| Grid | Color by | combined activity, screen time, GitHub, AI prompts, AI tokens |
| Grid | Color | any Grafana color |
| Overlays | class outlines, rain dots, mood emoji per row | |
| Insights & AI | show insights, offline vs Claude, model, Turkish/English | |
| Live | WebSocket on/off, URL | |

Interaction: hover a cell for the breakdown (top apps, repos, AI prompts and tokens, class, temperature and rain). Click to pin it. The layout switches to side-by-side insights on wide panels and compresses labels on narrow ones.

## The AI part: statistics first, language model second

The idea is to *use the model for language, not for arithmetic*, and to make that checkable.

1. **Deterministic statistics in the browser** (`stats.ts`). For each pattern (rainy vs dry days, screen time vs mood, class vs free hours, gaps between classes, weekly rhythm) the panel computes the effect, the sample size and a **two-sided permutation test** p-value with a seeded PRNG, so the same data always gives the same p. Each pattern is labelled *strong*, *weak*, *none* or *insufficient data*.
2. **Only aggregates go to the model** (`ai.ts`). No window titles, no raw logs, no timestamps. Claude is told to use only the given numbers, to describe associations and never causes (single-person observational data), to respect the confidence labels, and to propose one small **self-experiment** for next week that would test the most interesting association. This turns a correlation into something the student can actually check.
3. **Grounding check.** Every number in the reply is matched against the numbers that were sent, allowing for rounding and Turkish decimal commas. The panel shows "*k/n numbers traced to the data*" and lists any unverified number, so a hallucinated figure is visible instead of convincing.
4. **Works without a key.** An offline template summary is generated from the same insights.

The API key is entered in the panel and stored only in the browser's `localStorage`. It is never saved into the dashboard JSON. The request goes directly from the browser to the Anthropic API with the official TypeScript SDK (`claude-opus-5-5` by default, low effort, server-side refusal fallback enabled).

**Validation.** `sample_data.py` plants known effects. A unit test (`stats.test.ts`) checks that the
statistics find a planted +60% rain effect as *strong* and do **not** report one when there is none.

## Tests

```bash
cd boun-digitalday-panel && npm run test:ci && npm run lint && npm run typecheck
cd boun-digitalday-datasource && npm run test:ci && npm run lint && npm run typecheck
python3 -m unittest discover tests_py
# e2e (needs Grafana running): npm run e2e  inside a plugin folder
```

## Bonus points we are claiming

| Category (assignment table) | What we did | Where |
|---|---|---|
| Datasource add (5) | Custom data source plugin with config page, query editor, data proxy route, health check | `boun-digitalday-datasource/` |
| Datasource ops (5) | REST API → long / time-series / summary frames, hour/day bucketing in the dashboard timezone, source and category filters, template variables, error handling | `datasource.ts`, `frames.ts`, `server.py` |
| Datasource usage (1) | Uses the data proxy, and the panel also accepts frames from *any* data source | `data.ts` |
| Panel ops (up to 15) | Heatmap with two modes and 5 layers, 3 overlays, hover and click details, color option, responsive layout, insights with statistics | `DigitalDayPanel.tsx`, `module.ts` |
| Additional panels | Dashboard with 6 more panels (2nd Digital Day view, pie, stat, 3 time series) | `provisioning/dashboards/` |
| AI (up to 10) + VBB | Statistics-first AI with a grounding check and n-of-1 experiments; key never stored in the dashboard | `stats.ts`, `ai.ts` |
| WebSocket (5) | Live feed: hand-written RFC 6455 server, auto-refresh on new data, "now" badge with reconnect/backoff | `server.py`, `live.ts` |
| Test (1) | 30 Jest + 9 Python unit tests, Playwright e2e specs | see above |
| Good code (1-3) | TypeScript strict, lint clean, no runtime dependencies in Python, pure tested functions | |
| Documentation (1) | This README | |
| GitHub (1) | <https://github.com/applejackdotcom/grafana-digital-day> | |
| YouTube (1) | ⟨demo video link⟩ | |

## Screenshots

| Hover/click details and offline summary | Other panels | Data source Save & test |
|---|---|---|
| ![](docs/screenshots/panel-detail-and-summary.jpg) | ![](docs/screenshots/dashboard-bottom.jpg) | ![](docs/screenshots/datasource-save-and-test.jpg) |

## Authors

Deniz Karasakal · Tuna Taçkın. MIS 233.01, Boğaziçi University, Fall 2026.
