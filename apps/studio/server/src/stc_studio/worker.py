"""The measure worker of the studio (`STEP2.md` section 0, WP1): one thread of the server that runs the
calls into `stc.floorplan.tools` the server makes (the values of designs for the Numbers, the architect's edit checks, project
tools), so no route handler waits on a measurement (DESIGN.md D6: a handler holds the app's lock).

    submit(key, fn, priority=1) -> seq      queue `fn()` under `key`; the latest request per key wins
    state(key) -> {seq, state, result, error} | None

- `state` is `queued`, `running`, `done` or `failed` (`error`: the exception in words; `result`: what `fn` returned).
- Latest wins per key: a task still queued under the same key is replaced by the new one; a task already running ends,
  but its result is dropped when a newer one for the key was submitted meanwhile (`state` names the newest `seq`).
- Priority: a lower number runs first (`EDIT` 0 for the architect's edit checks, `NORMAL` 1, `BACKGROUND` 2), equal ones in
  the order they came.
- `STC_STUDIO_WORKER=inline` runs every task at once in the caller's thread (tests).

Nothing here knows what a task does; the callers keep results small (a path, a summary), since states stay in memory
(at most `MAX_KEPT` ended ones, the oldest dropped first).
"""
from __future__ import annotations

import heapq
import itertools
import os
import threading
import time

EDIT, NORMAL, BACKGROUND = 0, 1, 2
QUEUED, RUNNING, DONE, FAILED = "queued", "running", "done", "failed"
MAX_KEPT = 2000

_cv = threading.Condition()
_seq = itertools.count(1)
_heap: list = []            # (priority, seq, key)
_pending: dict = {}         # key -> {seq, fn, priority}: the newest queued task of a key
_states: dict = {}          # key -> {seq, state, result, error, submitted, started, ended}
_running: dict = {"key": None, "seq": None}
_thread: dict = {"t": None}


def inline() -> bool:
    return os.environ.get("STC_STUDIO_WORKER", "").strip().lower() == "inline"


def _words(e: BaseException) -> str:
    return f"{type(e).__name__}: {e}"


def _run(key, seq: int, fn) -> None:
    """Run one task and record its end, unless a newer task of the key came meanwhile."""
    try:
        res, err, st = fn(), None, DONE
    except Exception as e:   # noqa: BLE001  (a failing task fails alone; the worker goes on)
        res, err, st = None, _words(e), FAILED
    with _cv:
        cur = _states.get(key)
        if cur is not None and cur["seq"] == seq:
            cur.update(state=st, result=res, error=err, ended=time.time())
        if _running["seq"] == seq:
            _running.update(key=None, seq=None)
        _prune()
        _cv.notify_all()


def _prune() -> None:
    ended = [(s["ended"], k) for k, s in _states.items() if s["state"] in (DONE, FAILED) and s.get("ended")]
    if len(ended) > MAX_KEPT:
        for _, k in sorted(ended)[: len(ended) - MAX_KEPT]:
            _states.pop(k, None)


def _loop() -> None:
    while True:
        with _cv:
            while True:
                while _heap:
                    pr, seq, key = heapq.heappop(_heap)
                    task = _pending.get(key)
                    if task is not None and task["seq"] == seq:     # else replaced by a newer task of the key
                        del _pending[key]
                        break
                else:
                    _cv.wait(30)
                    continue
                break
            _states[key].update(state=RUNNING, started=time.time())
            _running.update(key=key, seq=seq)
            fn = task["fn"]
        _run(key, seq, fn)


def _ensure_thread() -> None:
    t = _thread["t"]
    if t is None or not t.is_alive():
        t = threading.Thread(target=_loop, name="studio-measure-worker", daemon=True)
        _thread["t"] = t
        t.start()


def submit(key, fn, priority: int = NORMAL) -> int:
    """Queue `fn()` under `key` (any hashable); returns the task's `seq`. Inline mode runs it before returning."""
    if not callable(fn):
        raise TypeError("the task must be callable")
    with _cv:
        seq = next(_seq)
        _states[key] = {"seq": seq, "state": QUEUED, "result": None, "error": None, "submitted": time.time(), "started": None,
                        "ended": None, "priority": priority}
        if inline():
            _states[key].update(state=RUNNING, started=time.time())
        else:
            _pending[key] = {"seq": seq, "fn": fn, "priority": priority}
            heapq.heappush(_heap, (int(priority), seq, key))
            _ensure_thread()
            _cv.notify_all()
            return seq
    _run(key, seq, fn)
    return seq


def state(key) -> dict | None:
    """{seq, state, result, error} of the newest task of `key`, or None when none was submitted (or it was dropped)."""
    with _cv:
        s = _states.get(key)
        return None if s is None else {k: s[k] for k in ("seq", "state", "result", "error")}


def busy(key) -> bool:
    """A task of `key` is queued or running."""
    s = state(key)
    return bool(s) and s["state"] in (QUEUED, RUNNING)


def stats() -> dict:
    with _cv:
        return {"queued": len(_pending), "running": _running["key"],
                "done": sum(1 for s in _states.values() if s["state"] == DONE),
                "failed": sum(1 for s in _states.values() if s["state"] == FAILED)}


def wait(key=None, timeout: float = 60.0) -> bool:
    """Wait until the task of `key` has ended (or, without a key, until nothing is queued or running). True when it
    did within `timeout` seconds (tests, and callers that may wait)."""
    end = time.time() + timeout
    with _cv:
        while True:
            if key is not None:
                s = _states.get(key)
                if s is None or s["state"] in (DONE, FAILED):
                    return True
            elif not _pending and _running["key"] is None:
                return True
            left = end - time.time()
            if left <= 0:
                return False
            _cv.wait(min(left, 0.5))


def clear() -> None:
    """Forget every queued task and every state (tests; a running task still ends, its result dropped)."""
    with _cv:
        _heap.clear()
        _pending.clear()
        _states.clear()
        _cv.notify_all()
