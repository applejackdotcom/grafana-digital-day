"""AI tool usage -> prompts per hour (per tool) and tokens per hour.

Sources:
  * Claude Code: ~/.claude/projects/**/*.jsonl  (prompts + exact token usage)
  * ChatGPT:     conversations.json from "Settings > Data controls > Export data"
                 (prompts only; the export has no token counts)

Writes two sources:
  ai         prompts you sent, category = tool        (comparable across tools)
  ai_tokens  tokens, category = tool                  (Claude Code only)

    python3 collectors/ai_usage.py [--claude-dir ~/.claude/projects] [--chatgpt path/to/conversations.json]
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import buckets_to_rows, hour_floor, load_config, new_buckets, parse_time, since_days, write_source  # noqa: E402


def is_real_prompt(rec: dict) -> bool:
    """A user record that a human typed (not a tool result or a sub-agent turn)."""
    if rec.get("type") != "user" or rec.get("isSidechain"):
        return False
    content = (rec.get("message") or {}).get("content")
    if isinstance(content, str):
        return bool(content.strip())
    if isinstance(content, list):
        return any(isinstance(c, dict) and c.get("type") == "text" for c in content) and not any(
            isinstance(c, dict) and c.get("type") == "tool_result" for c in content
        )
    return False


def claude_code(lines, start: datetime, prompts, tokens) -> None:
    seen = set()
    for line in lines:
        try:
            rec = json.loads(line)
        except ValueError:
            continue
        ts = rec.get("timestamp")
        if not ts:
            continue
        t = parse_time(ts)
        if t < start:
            continue
        if is_real_prompt(rec):
            prompts[(hour_floor(t), "claude-code")] += 1
        elif rec.get("type") == "assistant":
            msg = rec.get("message") or {}
            usage = msg.get("usage") or {}
            # A streamed reply is logged once per content block with the same id.
            key = msg.get("id") or rec.get("requestId")
            if not usage or key in seen:
                continue
            seen.add(key)
            # Cache reads are excluded: they are re-sent context, not new work.
            total = sum(int(usage.get(k) or 0) for k in ("input_tokens", "output_tokens", "cache_creation_input_tokens"))
            tokens[(hour_floor(t), "claude-code")] += total


def chatgpt(path: str, start: datetime, prompts) -> None:
    with open(path, encoding="utf-8") as f:
        conversations = json.load(f)
    for conv in conversations:
        for node in (conv.get("mapping") or {}).values():
            msg = node.get("message") or {}
            if (msg.get("author") or {}).get("role") != "user" or not msg.get("create_time"):
                continue
            t = datetime.fromtimestamp(float(msg["create_time"]), tz=timezone.utc)
            if t >= start:
                prompts[(hour_floor(t), "chatgpt")] += 1


def main() -> None:
    cfg = load_config()
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--claude-dir", default=os.path.expanduser(cfg.get("claude_projects_dir", "~/.claude/projects")))
    p.add_argument("--chatgpt", default=cfg.get("chatgpt_export"))
    p.add_argument("--days", type=int, default=cfg.get("days", 90))
    a = p.parse_args()
    start = since_days(a.days)
    prompts, tokens = new_buckets(), new_buckets()
    files = glob.glob(os.path.join(os.path.expanduser(a.claude_dir), "**", "*.jsonl"), recursive=True)
    for path in files:
        with open(path, encoding="utf-8", errors="replace") as f:
            claude_code(f, start, prompts, tokens)
    if a.chatgpt and os.path.exists(os.path.expanduser(a.chatgpt)):
        chatgpt(os.path.expanduser(a.chatgpt), start, prompts)
    n = write_source(buckets_to_rows(prompts, "ai", "prompts", 0), ["ai"])
    m = write_source(buckets_to_rows(tokens, "ai_tokens", "tokens", 0), ["ai_tokens"])
    print(f"ai_usage: {n} prompt rows, {m} token rows from {len(files)} Claude Code transcripts")


if __name__ == "__main__":
    main()
