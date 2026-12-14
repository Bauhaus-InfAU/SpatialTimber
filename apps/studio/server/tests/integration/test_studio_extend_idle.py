"""Hold and busy (EXTEND.md 2.9 steps 1 and 2; T018 E2, H095): the routes `studio_busy` and `studio_hold` of the
part `extend.idle`, the hold that lapses when it is not refreshed, what counts as idle (a chat turn, a running or adopted task and
an update being recorded do not; a task that only waits does), and the two places that obey a hold: `chat.send` refuses a new turn
in words and the job queue starts no waiting task."""
from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import chat as CH
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import idle as IDLE

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)


def call(path, body=None, method="POST"):
    st, ctype, data = A.call_route(method, "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    IDLE.set_hold(False)
    monkeypatch.setattr(J, "QUEUE", Q.Queue())
    monkeypatch.setattr(CH, "_running", {})
    monkeypatch.setattr(IDLE, "update_busy", lambda: None)
    yield
    IDLE.set_hold(False)


class Proc:
    def __init__(self, code=None):
        self.code = code

    def poll(self):
        return self.code


def test_the_part_and_its_two_routes_are_mounted():
    st, doc = A.call_route("GET", "/api/routes", {}, None)[0], json.loads(A.call_route("GET", "/api/routes", {}, None)[2])
    assert st == 200 and doc["apps"]["studio"]["parts"]["idle"] == "2 routes"
    assert "GET /api/studio/studio_busy" in doc["routes"] and "POST /api/studio/studio_hold" in doc["routes"]


def test_idle_when_nothing_runs_and_the_version_the_supervisor_set(monkeypatch):
    monkeypatch.setenv("STC_STUDIO_VERSION", "7")
    st, v = call("studio_busy", method="GET")
    assert st == 200 and v["idle"] is True and v["turns"] == [] and v["tasks"] == [] and v["update"] is None and v["hold"] is None
    assert v["version"] == 7 and v["pid"] == os.getpid()
    monkeypatch.delenv("STC_STUDIO_VERSION")
    assert call("studio_busy", method="GET")[1]["version"] is None


def test_what_counts_as_busy(monkeypatch):
    CH._running["C:/p/Design A"] = {"n": 3}
    st, v = call("studio_busy", method="GET")
    assert v["idle"] is False and v["turns"] == [{"project": "C:/p/Design A", "n": 3}]
    CH._running.clear()
    J.QUEUE.running["C:/p/jobs/J1"] = {"proc": Proc(None)}
    J.QUEUE.running["C:/p/jobs/J0"] = {"proc": Proc(0)}              # its runner ended, not reaped yet: not running
    st, v = call("studio_busy", method="GET")
    assert v["idle"] is False and v["tasks"] == [{"job": "C:/p/jobs/J1", "state": "running"}]
    J.QUEUE.running.clear()
    monkeypatch.setattr(Q, "proc_alive", lambda pid, ct: pid == 111)
    J.QUEUE.adopted["C:/p/jobs/J2"] = {"pid": 111, "create_time": 1.0}
    J.QUEUE.adopted["C:/p/jobs/J3"] = {"pid": 222, "create_time": 1.0}   # gone
    v = call("studio_busy", method="GET")[1]
    assert v["idle"] is False and v["tasks"] == [{"job": "C:/p/jobs/J2", "state": "adopted"}]
    J.QUEUE.adopted.clear()
    J.QUEUE.waiting.append("C:/p/jobs/J4")                           # waiting jobs rejoin after a restart: not waited for
    v = call("studio_busy", method="GET")[1]
    assert v["idle"] is True and v["tasks"] == [{"job": "C:/p/jobs/J4", "state": "waiting"}]
    J.QUEUE.waiting.clear()
    monkeypatch.setattr(IDLE, "update_busy", lambda: {"what": "update", "change": "X1", "since": "t", "words": "updating"})
    v = call("studio_busy", method="GET")[1]
    assert v["idle"] is False and v["update"]["what"] == "update"


def test_the_hold_is_set_released_and_lapses_without_a_refresh(monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr(IDLE, "_mono", lambda: clock[0])
    st, v = call("studio_hold", {"hold": True, "why": "update to version 8"})
    assert st == 200 and v["hold"]["why"] == "update to version 8" and IDLE.held()
    since = v["hold"]["since"]
    clock[0] += 60
    assert call("studio_hold", {"hold": True})[1]["hold"]["since"] == since          # a refresh keeps the first time
    clock[0] += 60                                                                    # 120 s from the first, 60 s from the refresh
    assert IDLE.held() is not None
    clock[0] += IDLE.HOLD_TTL_S + 1                                                    # a supervisor that died: the hold lapses
    assert IDLE.held() is None and call("studio_busy", method="GET")[1]["hold"] is None
    call("studio_hold", {"hold": True})
    assert call("studio_hold", {"hold": False})[1]["hold"] is None and IDLE.held() is None
    assert call("studio_hold", {})[1]["hold"] is None                                  # an empty call (the start check) holds nothing


def test_a_hold_refuses_a_new_chat_turn_in_words(tmp_path):
    IDLE.set_hold(True, "update")
    with pytest.raises(CH.ChatError) as e:
        CH.send(tmp_path, "draw a window")
    assert str(e.value) == IDLE.WORDS and "updating" in IDLE.WORDS
    IDLE.set_hold(False)
    with pytest.raises(CH.ChatError) as e2:                          # released: the next refusal is a different one
        CH.send(tmp_path, "   ")
    assert "empty" in str(e2.value)


def test_a_hold_starts_no_waiting_task(monkeypatch):
    q = Q.Queue()
    started = []
    monkeypatch.setattr(q, "_start", lambda key: started.append(key) or q.running.__setitem__(key, {"proc": Proc(None), "fh": None}))
    monkeypatch.setattr(Q, "read_status", lambda key: {"state": "waiting"})
    q.waiting.extend(["jobA", "jobB"])
    IDLE.set_hold(True, "update")
    q.tick()
    assert started == [] and q.waiting == ["jobA", "jobB"], "a held server starts no task"
    IDLE.set_hold(False)
    q.tick()
    assert started == ["jobA", "jobB"] and q.waiting == []


def test_the_module_imports_chat_and_jobs_only_inside_its_functions():
    """chat.py and queue.py import `extend.idle` at the top, so it must not import them back at module level."""
    import ast
    tree = ast.parse(Path(IDLE.__file__).read_text(encoding="utf-8"))
    top = [n for n in tree.body if isinstance(n, (ast.Import, ast.ImportFrom))]
    names = {a.name for n in top for a in n.names} | {n.module for n in top if isinstance(n, ast.ImportFrom) and n.module}
    assert not ({"chat", "jobs", "queue", "studio"} & names), names


def test_an_adopted_job_that_has_ended_is_not_busy(monkeypatch, tmp_path):
    """2026-12-01: three fills of the architect's had ended ("done" in their status) while the queue still held them as adopted with a
    live pid; no queue thread ran to reap them, so the studio said busy for hours and no update or quiet phase could start.
    The probe judges an adopted job by its own recorded state as `Queue.tick` does: a resting state is not busy."""
    monkeypatch.setattr(Q, "proc_alive", lambda pid, ct: True)
    done, live = tmp_path / "jobs" / "J1", tmp_path / "jobs" / "J2"
    for d, state in ((done, "done"), (live, "measuring")):
        d.mkdir(parents=True)
        (d / "status.json").write_text('{"format": "stc-studio-job-status@1", "state": "%s"}' % state, encoding="utf-8")
    J.QUEUE.adopted[str(done)] = {"pid": 111, "create_time": 1.0}
    J.QUEUE.adopted[str(live)] = {"pid": 111, "create_time": 1.0}
    try:
        v = call("studio_busy", method="GET")[1]
        assert v["idle"] is False and v["tasks"] == [{"job": str(live), "state": "adopted"}]
        (live / "status.json").write_text('{"format": "stc-studio-job-status@1", "state": "failed"}', encoding="utf-8")
        v = call("studio_busy", method="GET")[1]
        assert v["idle"] is True and v["tasks"] == []
    finally:
        J.QUEUE.adopted.clear()
