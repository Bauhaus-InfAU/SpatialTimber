"""The recording of a design run (H193, T021 round 2): the process, not only the outcome.

Round 1 had to rebuild where the time went from the agents' own streams (H190). A run now records it as it goes:

    the run folder's tools   `tools/calls.jsonl`: one line per tool call (tool, arguments, start, seconds, exit code),
                             written by the wrapper (`runfolder.WRAPPER`); `work/checks.jsonl` carries `at` and `seconds`
    phases(run_dir, variant, t0, marks)
                             the phase marks of `status.json` (`phases`): started, first drawing written, first check,
                             first valid plan, report started, finished; seconds from the start and the clock time
    claude_meters(log)       the usage meters of a Claude stream (rate_limit_event: five-hour and seven-day utilisation)
    claude_tokens(log)       the token split of a Claude run (in, out, cache read, cache created; Claude reports no
                             reasoning tokens apart)
    claude_calls(log)        the agent's tool calls from its stream (kept whole in logs/<role>.log): name, input, start,
                             end, refused or not
    codex_rollout(run_dir, t0)  the session rollout of a Codex run (under CODEX_HOME, default ~/.codex), found by its
                             working folder; `run._run_agent` copies it into logs/<role>.rollout.jsonl
    codex_usage(rollout)     the token split (in, cached, out, reasoning, total) and meters of a Codex run, and a
                             usage stop (`limit_reached`: a rate limit or the spend control reached)
    codex_calls(rollout)     the tool calls of a Codex rollout with times
    reasoning_summaries(rollout)  the reasoning summaries in a rollout (switched on with
                             `-c model_reasoning_summary=detailed`, see tools/rounds/agents.json)

Everything is read with UTF-8 (`errors="replace"`) and written as UTF-8.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import time
from pathlib import Path

PHASES = ("started", "first_drawing", "first_check", "first_valid", "report_started", "finished")
NOT_DRAWINGS = ("checks.jsonl", "calls.jsonl")


def _ts(s: str | None) -> float | None:
    if not s:
        return None
    try:
        d = dt.datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    except ValueError:
        return None
    return d.timestamp() if d.tzinfo else d.astimezone().timestamp()


def _iso(t: float) -> str:
    return dt.datetime.fromtimestamp(t).isoformat(timespec="seconds")


def _lines(p: Path):
    if not Path(p).is_file():
        return
    with open(p, encoding="utf-8", errors="replace") as fh:
        for line in fh:
            line = line.strip()
            if line.startswith("{"):
                try:
                    yield json.loads(line)
                except json.JSONDecodeError:
                    continue


# ---------------------------------------------------------------------------------------------------- phases ---

def drawing_files(run_dir: Path, variant: str) -> list[Path]:
    """The drawings of a designer's folder: JSON files in work/ (not measures, checks or calls) and the plan handed in."""
    run_dir = Path(run_dir)
    out = []
    wd = run_dir / "work"
    if wd.is_dir():
        out += [p for p in wd.glob("*.json") if not p.name.endswith(".measures.json") and p.name not in NOT_DRAWINGS]
    lp = run_dir / "plans" / f"{variant}.layout.json"
    if lp.is_file():
        out.append(lp)
    return out


def phases(run_dir, variant: str, t0: float, marks: dict | None = None) -> dict:
    """Fill the phase marks that can be read from the folder now; a mark once set is kept. Each mark: {at, s} (clock time
    and seconds from the start `t0`). Called once a second by the runner while the agent works and once at the end."""
    marks = dict(marks or {})
    run_dir = Path(run_dir)

    def put(k, t):
        if k not in marks and t is not None:
            marks[k] = {"at": _iso(t), "s": round(max(0.0, t - t0), 1)}
    put("started", t0)
    ds = drawing_files(run_dir, variant)
    if ds:
        put("first_drawing", min(p.stat().st_mtime for p in ds))
    for d in ("work", "review"):
        ck = list(_lines(run_dir / d / "checks.jsonl"))
        if ck:
            put("first_check", ck[0].get("t") or _ts(ck[0].get("at")) or (run_dir / d / "checks.jsonl").stat().st_mtime)
            v = next((c for c in ck if c.get("valid")), None)
            if v is not None:
                put("first_valid", v.get("t") or _ts(v.get("at")))
    rp = run_dir / "plans" / f"{variant}.design.json"
    if rp.is_file():
        put("report_started", rp.stat().st_mtime)
    return marks


# ------------------------------------------------------------------------------------------------------ Claude ---

def claude_meters(log) -> dict:
    five, seven, rejected = [], [], False
    for ev in _lines(log):
        if ev.get("type") != "rate_limit_event":
            continue
        info = ev.get("rate_limit_info") or {}
        if str(info.get("status", "")).startswith("rejected"):
            rejected = True
        uw = info.get("unifiedWindows") or {}
        if "five_hour" in uw:
            five.append(uw["five_hour"].get("utilization"))
        elif info.get("rateLimitType") == "five_hour":
            five.append(info.get("utilization"))
        if "seven_day" in uw:
            seven.append(uw["seven_day"].get("utilization"))
    pct = (lambda v: None if v is None else round(100 * v, 1))
    return {"five_hour_first_pct": pct(five[0]) if five else None, "five_hour_last_pct": pct(five[-1]) if five else None,
            "seven_day_first_pct": pct(seven[0]) if seven else None, "seven_day_last_pct": pct(seven[-1]) if seven else None,
            "events": len(five) + len(seven), "rejected": rejected}


def claude_tokens(log) -> dict | None:
    """The token split from the result event of a Claude stream; None without one."""
    res = None
    think_ms = 0
    for ev in _lines(log):
        if ev.get("type") == "result":
            res = ev
        elif ev.get("type") == "assistant":
            think_ms += ev.get("thinking_duration_ms") or 0
    if res is None:
        return None
    u = res.get("usage") or {}
    parts = {"in": u.get("input_tokens"), "out": u.get("output_tokens"), "cached": u.get("cache_read_input_tokens"),
             "cache_created": u.get("cache_creation_input_tokens"), "reasoning": None}
    tot = sum(v for v in parts.values() if isinstance(v, int))
    return dict(parts, total=tot or None, api_ms=res.get("duration_api_ms"), turns=res.get("num_turns"),
                thinking_s=round(think_ms / 1000, 1), reasoning_note="Claude reports no reasoning tokens apart (in `out`)")


def claude_calls(log) -> list[dict]:
    """The tool calls of a Claude stream: {name, input, start, end, seconds, denied}; times from the events' stamps."""
    uses, calls = {}, []
    for ev in _lines(log):
        t = ev.get("type")
        msg = ev.get("message") if isinstance(ev.get("message"), dict) else {}
        cont = msg.get("content") if isinstance(msg.get("content"), list) else []
        T = _ts(ev.get("timestamp"))
        if t == "assistant":
            for c in cont:
                if isinstance(c, dict) and c.get("type") == "tool_use":
                    uses[c.get("id")] = {"name": c.get("name"), "input": c.get("input"), "start": T}
        elif t == "user":
            for c in cont:
                if isinstance(c, dict) and c.get("type") == "tool_result" and c.get("tool_use_id") in uses:
                    u = uses.pop(c["tool_use_id"])
                    text = c.get("content") if isinstance(c.get("content"), str) else json.dumps(c.get("content"), ensure_ascii=False)
                    u.update(end=T, seconds=round(T - u["start"], 3) if (T and u["start"]) else None,
                             denied="Permission for this tool use was denied" in (text or "")[:200] or "requires approval" in (text or "")[:200],
                             error=bool(c.get("is_error")))
                    calls.append(u)
    calls.sort(key=lambda c: c.get("start") or 0)
    return calls


# ------------------------------------------------------------------------------------------------------- Codex ---

def codex_home() -> Path:
    return Path(os.environ.get("CODEX_HOME") or (Path.home() / ".codex"))


def codex_rollout(run_dir, t0: float, home=None):
    """The newest rollout under <home>/sessions started after `t0` (less a minute) whose first line names `run_dir`."""
    base = Path(home) / "sessions" if home else codex_home() / "sessions"
    if not base.is_dir():
        return None
    want = str(Path(run_dir).resolve()).lower().replace("/", "\\")
    for p in sorted(base.rglob("rollout-*.jsonl"), key=lambda q: q.stat().st_mtime, reverse=True):
        if p.stat().st_mtime < t0 - 60:
            break
        try:
            with open(p, encoding="utf-8", errors="replace") as fh:
                first = fh.readline()
        except OSError:
            continue
        if want in first.lower().replace("\\\\", "\\").replace("/", "\\"):
            return p
    return None


def codex_usage(rollout) -> dict:
    out = {"rollout": str(rollout) if rollout else None, "five_hour_first_pct": None, "five_hour_last_pct": None,
           "seven_day_first_pct": None, "seven_day_last_pct": None, "tokens": None, "events": 0, "no_credits": None,
           "limit_reached": None}
    if not rollout or not Path(rollout).is_file():
        return out
    prim, sec = [], []
    for ev in _lines(rollout):
        pl = ev.get("payload") or {}
        if pl.get("type") != "token_count":
            continue
        out["events"] += 1
        rl = pl.get("rate_limits") or {}
        if (rl.get("primary") or {}).get("used_percent") is not None:
            prim.append(rl["primary"]["used_percent"])
        if (rl.get("secondary") or {}).get("used_percent") is not None:
            sec.append(rl["secondary"]["used_percent"])
        cr = rl.get("credits") or {}
        if cr:       # information only: a plan account has no credits and still runs (round 1); the stop is limit_reached
            out["no_credits"] = not cr.get("has_credits") and not cr.get("unlimited")
        if rl.get("rate_limit_reached_type") or rl.get("spend_control_reached"):
            out["limit_reached"] = rl.get("rate_limit_reached_type") or "spend control reached"
        tu = ((pl.get("info") or {}).get("total_token_usage")) or {}
        if tu:
            out["tokens"] = {"in": tu.get("input_tokens"), "cached": tu.get("cached_input_tokens"), "out": tu.get("output_tokens"),
                             "reasoning": tu.get("reasoning_output_tokens"), "total": tu.get("total_tokens"),
                             "note": "Codex counts cached tokens inside `in` and reasoning tokens inside `out`"}
    if prim:
        out["five_hour_first_pct"], out["five_hour_last_pct"] = prim[0], prim[-1]
    if sec:
        out["seven_day_first_pct"], out["seven_day_last_pct"] = sec[0], sec[-1]
    return out


def codex_calls(rollout) -> list[dict]:
    """The tool calls of a Codex rollout: {name, input, start, end, seconds}."""
    calls, order = {}, []
    for ev in _lines(rollout):
        pl = ev.get("payload") or {}
        T = _ts(ev.get("timestamp"))
        if ev.get("type") != "response_item":
            continue
        if pl.get("type") in ("custom_tool_call", "function_call"):
            cid = pl.get("call_id")
            calls[cid] = {"name": pl.get("name"), "input": pl.get("input") if "input" in pl else pl.get("arguments"), "start": T}
            order.append(cid)
        elif pl.get("type") in ("custom_tool_call_output", "function_call_output") and pl.get("call_id") in calls:
            c = calls[pl["call_id"]]
            c.update(end=T, seconds=round(T - c["start"], 3) if (T and c["start"]) else None, denied=False)
    return [calls[k] for k in order]


def reasoning_summaries(rollout) -> list[dict]:
    out = []
    for ev in _lines(rollout):
        pl = ev.get("payload") or {}
        if ev.get("type") == "response_item" and pl.get("type") == "reasoning":
            text = " ".join(s.get("text", "") for s in pl.get("summary") or [] if isinstance(s, dict)).strip()
            if text:
                out.append({"at": ev.get("timestamp"), "text": text})
    return out


def write_jsonl(p: Path, rows) -> None:
    p = Path(p)
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, "w", encoding="utf-8", newline="\n") as fh:
        for r in rows:
            fh.write(json.dumps(r, ensure_ascii=False) + "\n")


def tool_calls(run_dir) -> list[dict]:
    """The lines of the folder's tools/calls.jsonl (the wrapper's own record)."""
    return list(_lines(Path(run_dir) / "tools" / "calls.jsonl"))


def now() -> float:
    return time.time()
