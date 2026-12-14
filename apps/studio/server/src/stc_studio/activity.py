"""What a job agent is doing now, how many tokens it has used and what it cost, read from its log while it works
(DESIGN.md section 3, "Activity and cost").

`read(log, output)` reads only the bytes added to the log since the last call (the offset is kept in memory, per log
file; a log that got shorter was started again and is read from the start):

- Claude Code (`claude-stream-json`): the last tool use or text of the agent gives the activity line (a tool command
  of the job folder in plain words, the plan or report it writes, the web search with its query, the file it reads;
  a text by its first line); tokens are the sum of `usage` over the assistant messages, each message id once; the cost
  comes only with the `result` event (`total_cost_usd`), there is none in the stream before.
- Codex (`codex-text`): the last non-empty line, tokens from the last `tokens used` block.
- anything else (`plain`): the last non-empty line.
"""
from __future__ import annotations

import json
import re
import threading
from pathlib import Path
from urllib.parse import urlsplit

_STATE: dict = {}
_LOCK = threading.Lock()
TAIL = 4096
TOKENS_RE = re.compile(r"tokens used\s*\n\s*([\d,]+)")
TOOL_RE = re.compile(r"python[0-9.]*(?:\.exe)?\s+(?:\S*[/\\])?tools[/\\](\w+)\.py(?:\s+([A-Za-z0-9][A-Za-z0-9._-]*))?")
VERBS = {"check": "checking a drawing of {apt}", "similar": "searching the archive for {apt}", "measure": "measuring a drawing of {apt}",
         "picture": "drawing a picture of {apt}", "board": "reading the outline of {apt}"}
BRIEF_FILE_RE = re.compile(r"(?:^|/)brief/(criteria|goals|strategies|measures)\.md$")
PLAN_RE = re.compile(r"(?:^|/)plans/([A-Za-z0-9][A-Za-z0-9._-]*)/")


def _cut(s: str, n: int = 140) -> str:
    s = " ".join(str(s).split())
    return s if len(s) <= n else s[: n - 1] + "…"


def _name(path: str) -> str:
    return Path(str(path).replace("\\", "/")).name or str(path)


def describe_tool(name: str, inp: dict | None) -> str:
    """One plain line for a tool use of Claude Code."""
    inp = inp if isinstance(inp, dict) else {}
    if name == "Bash":
        cmd = str(inp.get("command") or "")
        m = TOOL_RE.search(cmd)
        if m:
            tool, apt = m.group(1), m.group(2)
            if tool in VERBS and apt:
                return VERBS[tool].format(apt=apt)
            return f"running the tool {tool}"
        return "running a command"
    if name in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
        p = str(inp.get("file_path") or inp.get("path") or inp.get("notebook_path") or "").replace("\\", "/")
        m = PLAN_RE.search(p)
        if m:
            return f"writing the plan of {m.group(1)}"
        n = _name(p)
        if n in ("report.json", "report.md"):
            return "writing the report"
        if n == "review.json":
            return "writing the review"
        if n == "options.json":
            return "writing options for the architect"
        if n == "question.json":
            return "writing a question for the architect"
        m = BRIEF_FILE_RE.search(p)
        if m:
            return f"editing the brief ({m.group(1)})"
        return f"writing {n}" if n else "writing a file"
    if name == "Read":
        p = inp.get("file_path") or inp.get("path") or ""
        return f"reading {_name(p)}" if p else "reading a file"
    if name in ("Glob", "Grep", "LS"):
        return "looking through the files"
    if name == "WebSearch":
        return _cut(f"searching the web: {inp.get('query') or ''}".rstrip(": "))
    if name == "WebFetch":
        url = str(inp.get("url") or "")
        host = urlsplit(url).netloc if url else ""
        return f"reading a web page: {host or url}".rstrip(": ")
    if name == "TodoWrite":
        return "planning its next steps"
    return f"using {name}"


def _new_state() -> dict:
    return {"offset": 0, "rest": b"", "activity": None, "usage": {}, "anon": 0, "cost": None, "ended": False, "tail": ""}


def _tokens(u) -> int:
    if not isinstance(u, dict):
        return 0
    return sum(v for k in ("input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")
               if isinstance(v := u.get(k), int))


def _claude_line(st: dict, line: str) -> None:
    line = line.strip()
    if not line.startswith("{"):
        return
    try:
        ev = json.loads(line)
    except json.JSONDecodeError:
        return
    t = ev.get("type")
    if t == "system" and ev.get("subtype") == "init" and st["activity"] is None:
        st["activity"] = "starting"
    elif t == "assistant":
        msg = ev.get("message") or {}
        n = _tokens(msg.get("usage"))
        mid = msg.get("id")
        if mid:
            st["usage"][mid] = n            # the same message comes once per content block: counted once
        else:
            st["anon"] += n
        for c in msg.get("content") or []:
            if not isinstance(c, dict):
                continue
            if c.get("type") == "tool_use":
                st["activity"] = describe_tool(c.get("name") or "", c.get("input"))
            elif c.get("type") == "text" and str(c.get("text") or "").strip():
                st["activity"] = _cut(str(c["text"]).strip().splitlines()[0])
    elif t == "result":
        st["ended"] = True
        if isinstance(ev.get("total_cost_usd"), (int, float)):
            st["cost"] = float(ev["total_cost_usd"])


def read(log, output: str = "claude-stream-json") -> dict:
    """{activity, tokens, cost_usd, ended} of the agent writing `log`, from the bytes added since the last call."""
    p = Path(log)
    key = str(p.resolve()) if p.exists() else str(p)
    with _LOCK:
        st = _STATE.setdefault(key, _new_state())
        try:
            size = p.stat().st_size
        except OSError:
            size = 0
        if size < st["offset"]:
            st.clear()
            st.update(_new_state())
        if size > st["offset"]:
            with open(p, "rb") as fh:
                fh.seek(st["offset"])
                data = fh.read(size - st["offset"])
            st["offset"] += len(data)
            data = st["rest"] + data
            parts = data.split(b"\n")
            st["rest"] = parts.pop()
            text = "\n".join(x.decode("utf-8", errors="replace") for x in parts)
            if output == "claude-stream-json":
                for line in text.splitlines():
                    _claude_line(st, line)
            elif text:
                st["tail"] = (st["tail"] + "\n" + text)[-TAIL:]
        if output == "claude-stream-json":
            toks = sum(st["usage"].values()) + st["anon"]
            return {"activity": st["activity"], "tokens": toks or None, "cost_usd": st["cost"], "ended": st["ended"]}
        tail = st["tail"] + ("\n" + st["rest"].decode("utf-8", errors="replace") if st["rest"] else "")
        lines = [x.strip() for x in tail.splitlines() if x.strip() and not re.fullmatch(r"[\d,]+|tokens used", x.strip())]
        m = TOKENS_RE.findall(tail) if output == "codex-text" else []
        if m:
            st["codex_tokens"] = int(m[-1].replace(",", ""))
        return {"activity": _cut(lines[-1]) if lines else None, "tokens": st.get("codex_tokens"), "cost_usd": None, "ended": False}


def forget(log) -> None:
    """Drop the kept offset of `log` (the next read starts at its beginning)."""
    p = Path(log)
    with _LOCK:
        _STATE.pop(str(p.resolve()) if p.exists() else str(p), None)
        _STATE.pop(str(p), None)
