"""Digital Day API: serves data/events.csv to the Grafana data source and pushes
live updates to the panel over a WebSocket. Standard library only.

  GET /health                          -> {"status": "ok", "rows": N}
  GET /api/sources                     -> [{"source", "unit", "categories": [...]}]
  GET /api/events?from=&to=&source=&category=&agg=hour|day
                                       -> {"rows": [{"time": ms, "source", "category", "value", "unit"}]}
  WS  /live                            -> {"type": "now", ...} every few seconds,
                                          {"type": "reload"} when events.csv changes

    python3 server/server.py [--port 8090] [--csv data/events.csv] [--demo-live]
"""
from __future__ import annotations

import argparse
import base64
import csv
import hashlib
import json
import os
import random
import select
import socket
import struct
import threading
import time
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"  # RFC 6455 magic string


class Store:
    """events.csv cached in memory, reloaded when the file changes."""

    def __init__(self, path: str):
        self.path = path
        self.mtime = None
        self.rows = []
        self.lock = threading.Lock()

    def load(self) -> list:
        with self.lock:
            try:
                mtime = os.path.getmtime(self.path)
            except OSError:
                self.rows, self.mtime = [], None
                return self.rows
            if mtime != self.mtime:
                rows = []
                with open(self.path, newline="", encoding="utf-8") as f:
                    for r in csv.DictReader(f):
                        try:
                            t = r["time"].replace("Z", "+00:00")
                            ms = int(datetime.fromisoformat(t).timestamp() * 1000)
                            rows.append({"time": ms, "source": r["source"], "category": r["category"],
                                         "value": float(r["value"]), "unit": r.get("unit", "")})
                        except (KeyError, ValueError):
                            continue
                rows.sort(key=lambda r: r["time"])
                self.rows, self.mtime = rows, mtime
            return self.rows


def query(rows: list, params: dict) -> list:
    def one(name, default=None):
        v = params.get(name)
        return v[0] if v else default

    t_from = int(one("from", 0))
    t_to = int(one("to", 2 ** 53))
    sources = {s for s in (one("source") or "").split(",") if s}
    cats = {c for c in (one("category") or "").split(",") if c}
    agg = one("agg", "hour")
    out = [r for r in rows if t_from <= r["time"] <= t_to
           and (not sources or r["source"] in sources) and (not cats or r["category"] in cats)]
    if agg == "day":
        day = 86400000
        tz_offset = int(one("tzOffsetMinutes", 0)) * 60000  # bucket days in the viewer's timezone
        sums, counts = {}, {}
        for r in out:
            d = ((r["time"] + tz_offset) // day) * day - tz_offset
            k = (d, r["source"], r["category"], r["unit"])
            sums[k] = sums.get(k, 0) + r["value"]
            counts[k] = counts.get(k, 0) + 1
        # weather and mood are levels, everything else is an amount
        out = [{"time": k[0], "source": k[1], "category": k[2], "unit": k[3],
                "value": round(v / counts[k], 2) if k[1] in ("weather", "mood") else round(v, 2)}
               for k, v in sorted(sums.items())]
    return out


def sources(rows: list) -> list:
    seen = {}
    for r in rows:
        s = seen.setdefault(r["source"], {"source": r["source"], "unit": r["unit"], "categories": set()})
        s["categories"].add(r["category"])
    return [dict(v, categories=sorted(v["categories"])) for _, v in sorted(seen.items())]


# ---------------------------------------------------------------- live feed --
def current_activity(aw_url: str, demo: bool) -> dict | None:
    """What is in front right now: from ActivityWatch, or simulated in demo mode."""
    if aw_url:
        try:
            with urllib.request.urlopen(f"{aw_url}/api/0/buckets/", timeout=2) as resp:
                buckets = json.load(resp)
            win = next((b for b in buckets if b.startswith("aw-watcher-window")), None)
            if win:
                with urllib.request.urlopen(f"{aw_url}/api/0/buckets/{win}/events?limit=1", timeout=2) as resp:
                    ev = (json.load(resp) or [None])[0]
                if ev:
                    return {"app": ev["data"].get("app"), "title": ev["data"].get("title", "")[:80],
                            "since": ev["timestamp"], "source": "activitywatch"}
        except (OSError, ValueError, KeyError):
            pass
    if demo:
        app = random.choice(["Code", "Safari", "Notion", "Claude", "Terminal", "Spotify"])
        return {"app": app, "title": "", "since": datetime.now(timezone.utc).isoformat(), "source": "demo"}
    return None


def ws_frame(text: str) -> bytes:
    payload = text.encode("utf-8")
    n = len(payload)
    if n < 126:
        header = struct.pack("!BB", 0x81, n)
    elif n < 65536:
        header = struct.pack("!BBH", 0x81, 126, n)
    else:
        header = struct.pack("!BBQ", 0x81, 127, n)
    return header + payload


def ws_accept_key(key: str) -> str:
    return base64.b64encode(hashlib.sha1((key + WS_GUID).encode()).digest()).decode()


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # browsers refuse a WebSocket upgrade over HTTP/1.0
    store: Store = None  # set in main
    aw_url = ""
    demo_live = False
    interval = 5.0

    def log_message(self, fmt, *args):  # quieter logs
        pass

    def send_json(self, obj, status=200):
        body = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.end_headers()

    def do_GET(self):
        url = urlparse(self.path)
        # Grafana's data proxy forwards /<route>/api/... ; accept any prefix.
        path = url.path
        for p in ("/health", "/api/sources", "/api/events", "/live"):
            if path.endswith(p):
                path = p
                break
        try:
            if path == "/health":
                self.send_json({"status": "ok", "rows": len(self.store.load())})
            elif path == "/api/sources":
                self.send_json(sources(self.store.load()))
            elif path == "/api/events":
                self.send_json({"rows": query(self.store.load(), parse_qs(url.query))})
            elif path == "/live" and self.headers.get("Upgrade", "").lower() == "websocket":
                self.live()
            else:
                self.send_json({"error": "not found", "path": url.path}, 404)
        except (ValueError, TypeError) as e:
            self.send_json({"error": f"bad request: {e}"}, 400)

    def live(self):
        key = self.headers.get("Sec-WebSocket-Key", "")
        self.send_response(101, "Switching Protocols")
        self.send_header("Upgrade", "websocket")
        self.send_header("Connection", "Upgrade")
        self.send_header("Sec-WebSocket-Accept", ws_accept_key(key))
        self.end_headers()
        self.wfile.flush()
        sock = self.connection
        last_mtime = self.store.mtime
        try:
            sock.sendall(ws_frame(json.dumps({"type": "hello", "rows": len(self.store.load())})))
            while True:
                readable, _, _ = select.select([sock], [], [], self.interval)
                if readable:
                    data = sock.recv(2)
                    if not data or (data[0] & 0x0F) == 0x8:  # closed / close frame
                        break
                    # drain the rest of the (masked) client frame; we ignore its content
                    sock.recv(4096)
                    continue
                self.store.load()
                if self.store.mtime != last_mtime:
                    last_mtime = self.store.mtime
                    sock.sendall(ws_frame(json.dumps({"type": "reload"})))
                now = current_activity(self.aw_url, self.demo_live)
                sock.sendall(ws_frame(json.dumps({"type": "now", "time": int(time.time() * 1000), "current": now})))
        except (OSError, socket.error):
            pass
        self.close_connection = True


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--port", type=int, default=int(os.environ.get("PORT", 8090)))
    p.add_argument("--csv", default=os.environ.get("DD_EVENTS_CSV", os.path.join(ROOT, "data", "events.csv")))
    p.add_argument("--activitywatch", default=os.environ.get("AW_URL", "http://localhost:5600"))
    p.add_argument("--demo-live", action="store_true", default=os.environ.get("DD_DEMO_LIVE") == "1")
    a = p.parse_args()
    Handler.store = Store(a.csv)
    Handler.aw_url = a.activitywatch
    Handler.demo_live = a.demo_live
    print(f"Digital Day API on :{a.port}  csv={a.csv}  rows={len(Handler.store.load())}  demo_live={a.demo_live}")
    ThreadingHTTPServer(("0.0.0.0", a.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
