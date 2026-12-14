"""Hold and busy: what the supervisor asks the server before it restarts it (EXTEND.md 2.9 steps 1 and 2; T018 E2).

- `GET studio_busy`: `{idle, turns, tasks, update, hold, version, pid}`. `turns`: the chat turns that run (`[{project, n}]`);
  `tasks`: the jobs of the queue (`[{job, state}]`, state `running`, `adopted` (started by an earlier server, still alive) or
  `waiting`); `update`: a studio update or Go back being recorded (`busy.json` of the studio home) or null; `hold`: the hold now
  or null; `version`: `STC_STUDIO_VERSION`, set by the supervisor to the version it started this server for. `idle` is true when no
  chat turn runs, no task runs and no update is being recorded (tasks that only wait in the queue do not count: they rejoin after a
  restart). Running tasks are children of the server's process tree, so the supervisor stops the tree only when `idle` is true.
- `POST studio_hold {hold, why}`: `hold` true refuses new chat turns and starts no waiting task until released; the supervisor
  repeats it every poll, and a hold that is not refreshed within `HOLD_TTL_S` (90 s) lapses by itself, so a supervisor that dies
  cannot leave the studio held. Answers like `studio_busy`.

`held()` is read by `chat.send` (a refused turn says so in words) and by the job queue (`Queue.tick` starts no waiting task).
"""
from __future__ import annotations

import os
import threading
import time
from pathlib import Path

PREFIX = "/api/studio/"
HOLD_TTL_S = 90.0
WORDS = "The studio is updating, a moment; try again in a few seconds."

_lock = threading.Lock()
_hold: dict | None = None


def _mono() -> float:
    return time.monotonic()


def held() -> dict | None:
    """The hold now (`{since, why}`), or None. A hold not refreshed within `HOLD_TTL_S` lapses."""
    global _hold
    with _lock:
        if _hold is not None and _mono() - _hold["beat"] > HOLD_TTL_S:
            _hold = None
        return {"since": _hold["since"], "why": _hold["why"]} if _hold is not None else None


def set_hold(on: bool, why: str = "") -> dict | None:
    global _hold
    with _lock:
        if not on:
            _hold = None
        elif _hold is None:
            import datetime as dt
            _hold = {"since": dt.datetime.now().astimezone().isoformat(timespec="seconds"), "why": why[:200], "beat": _mono()}
        else:
            _hold["beat"] = _mono()
            if why:
                _hold["why"] = why[:200]
    return held()


def turns() -> list[dict]:
    from . import chat as CH
    with CH._lock:
        return [{"project": k, "n": r.get("n")} for k, r in CH._running.items()]


def tasks() -> list[dict]:
    from . import jobs as J
    from . import queue as Q
    out = []
    with J.QUEUE.lock:
        for k, r in J.QUEUE.running.items():
            if r["proc"].poll() is None:
                out.append({"job": k, "state": "running"})
        for k, a in J.QUEUE.adopted.items():
            # judged by its own recorded state too, as `Queue.tick` does: an adopted job that has come to rest is not busy,
            # even while no queue thread has run to reap it (2026-12-01: three ended fills held the studio busy for hours)
            if (Q.read_status(k) or {}).get("state") in Q.RESTING:
                continue
            if Q.proc_alive(a.get("pid"), a.get("create_time")):
                out.append({"job": k, "state": "adopted"})
        for k in J.QUEUE.waiting:
            out.append({"job": k, "state": "waiting"})
    return out


def update_busy() -> dict | None:
    """A studio update or Go back being recorded (`busy.json`), or None."""
    try:
        from . import studio as ST
        b = ST.busy(ST.cfg_now())
    except Exception:   # noqa: BLE001  (no studio home yet: nothing is being recorded)
        return None
    return {k: b.get(k) for k in ("what", "change", "since", "words")} if b else None


def version() -> int | None:
    try:
        return int(os.environ.get("STC_STUDIO_VERSION", ""))
    except ValueError:
        return None


def view() -> dict:
    t, k, u = turns(), tasks(), update_busy()
    running = [x for x in k if x["state"] != "waiting"]
    return {"idle": not t and not running and u is None, "turns": t, "tasks": k, "update": u, "hold": held(),
            "version": version(), "pid": os.getpid()}


def _busy(query, body):
    return 200, view()


def _hold_route(query, body):
    body = body or {}
    set_hold(bool(body.get("hold")), str(body.get("why") or ""))
    return 200, view()


ROUTES = {("GET", PREFIX + "studio_busy"): _busy,
          ("POST", PREFIX + "studio_hold"): _hold_route}
