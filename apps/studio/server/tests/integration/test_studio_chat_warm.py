"""The chat's prepared first turn (`chatwarm.py`) and the view that is not made again when nothing changed (`view.stamp`).

A fake orchestrator stands in for the agent (`studio_fakes/fake_orchestrator.py`, started through the adapter path);
its entry in the test's agent list says `"warm": true` as the shipped Claude Code entry does.
"""
from __future__ import annotations

import json
import os
import shutil
import time
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import chat as CH
from stc_studio import chatwarm as CW
from stc_studio import view as VW

ROOT = config.resolve_home().path
EXPORT = Path(__file__).resolve().parents[5] / "stc" / "tests" / "fixtures" / "T2-core" / "export.json"
FAKE = Path(__file__).with_name("studio_fakes") / "fake_orchestrator.py"


def ok(path, body=None):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    r = json.loads(data) if "json" in ctype else data
    assert st == 200, r
    return r


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


@pytest.fixture(scope="module")
def template(tmp_path_factory):
    d = json.loads(EXPORT.read_text(encoding="utf-8"))
    o = d["options"][0]
    sub = {"key": "G1-1", "combo": o["combo"], "rank": o["rank"], "score": o.get("score"), "selection": {"combo": 0, "floors": []},
           "floors": o["floors"], "supports": o.get("supports"), "generator": {"commit": None}, "chosenAt": "2026-10-18T10:00:00Z"}
    folder = tmp_path_factory.mktemp("tpl") / "proj"
    ok("project_new", {"name": "Warm test", "folder": str(folder)})
    ok("subdivision_choose", {"folder": str(folder), "subdivision": sub, "doc": dict(d, options=[o], plans=[], current=None)})
    return folder


@pytest.fixture
def proj(template, tmp_path):
    p = tmp_path / "proj"
    shutil.copytree(template, p)
    return p.resolve()


@pytest.fixture
def orch(tmp_path, monkeypatch):
    rec = tmp_path / "calls.jsonl"
    lst = {"format": "floorplan-agents@1", "agents": {}}
    for name, b, warm in (("reply", "reply", True), ("plain", "reply", False), ("sleep", "sleep", True), ("fail", "fail", True),
                          ("edit", "edit", True)):
        lst["agents"][name] = {"kind": "command", "label": f"fake ({name})", "executable": "", "models": ["opus"], "default_model": "opus",
                               "needs_confirmation": False, "warm": warm,
                               "argv": ["{python}", str(FAKE), b, "{prompt}", "{model}", "--add-dir", "{brief_dir}"],
                               "session_argv": {"new": ["--session-id", "{session}"], "resume": ["--resume", "{session}"]},
                               "output": "claude-stream-json"}
    f = tmp_path / "orchestrator_agents.json"
    f.write_text(json.dumps(lst), encoding="utf-8")
    monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENTS", str(f))
    monkeypatch.setenv("STC_STUDIO_AGENT_SETTINGS", str(tmp_path / "agent_settings.json"))
    monkeypatch.setenv("FAKE_ORCH_RECORD", str(rec))
    monkeypatch.setenv("FAKE_ORCH_BY_HAND", "1")
    CW.enable(True)
    CW._seen.clear()

    def use(name):
        monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENT", name)
    use.calls = lambda: [x for x in ([json.loads(x) for x in rec.read_text(encoding="utf-8").splitlines()] if rec.is_file() else []) if "behaviour" in x]
    use.settings = lambda doc: (tmp_path / "agent_settings.json").write_text(json.dumps(doc), encoding="utf-8")
    yield use
    for key in list(CW._runs):
        CW.settle(key, 0)
    CW.enable(False)
    CW._seen.clear()


def wait(pred, limit=30):
    t0 = time.time()
    while time.time() - t0 < limit:
        v = pred()
        if v:
            return v
        time.sleep(0.1)
    raise AssertionError("condition not met")


def wait_done(p):
    return wait(lambda: (lambda s: s if not s["running"] else None)(ok("chat_state", {"folder": str(p)})), 60)


def test_the_first_turn_is_prepared_when_the_page_asks_for_the_conversation(proj, orch):
    orch("reply")
    s = ok("chat_state", {"folder": str(proj)})
    assert s["turns"] == [] and s["running"] is False
    w = wait(lambda: (lambda w: w if w and w.get("state") != "running" else None)(CW.record(proj)))
    assert w["state"] == "done" and w["cost_usd"] == 0.0421 and w["error"] is None and "pid" not in w
    call = orch.calls()[-1]
    assert call["prompt"] == CW.PROMPT and "--session-id" in call["rest"] and Path(call["cwd"]).resolve() == (proj / "orchestrator").resolve()
    st = CH.load_state(proj)
    assert st["session_started"] is True and st["session"] == w["session"] == call["rest"][call["rest"].index("--session-id") + 1]
    assert st["turns"] == [] and ok("chat_state", {"folder": str(proj)})["turns"] == []          # hidden: no turn, nothing shown
    assert (proj / "chat" / "logs" / "warm.log").is_file() and (proj / "orchestrator" / "view" / "README.md").is_file()
    ok("chat_state", {"folder": str(proj)})
    time.sleep(0.5)
    assert len(orch.calls()) == 1, "once per conversation"
    # the architect's first message resumes the prepared session; the warm-up's cost is not the turn's
    r = ok("chat_send", {"folder": str(proj), "text": "Hello."})
    assert r["turn"]["n"] == 1 and r["turn"]["resumed"] is True
    t = wait_done(proj)["turns"][-1]
    assert t["state"] == "done" and t["reply"] == "Understood: The architect writes: Hello." and t["cost_usd"] == 0.0
    call = orch.calls()[-1]
    assert call["rest"][2:4] == ["--resume", w["session"]]
    # a new conversation is prepared again
    ok("chat_new", {"folder": str(proj)})
    assert CW.record(proj) is None
    ok("chat_state", {"folder": str(proj)})
    w2 = wait(lambda: (lambda w: w if w and w.get("state") == "done" else None)(CW.record(proj)))
    assert w2["session"] != w["session"] and len(orch.calls()) == 3


def test_no_warm_up_without_the_served_studio_the_adapters_word_or_the_setting(proj, orch):
    orch("plain")                                    # an adapter that does not say "warm"
    ok("chat_state", {"folder": str(proj)})
    time.sleep(0.8)
    assert CW.record(proj) is None and orch.calls() == []
    CW._seen.clear()
    orch("reply")
    orch.settings({"chat.warm": False})              # the setting off
    ok("chat_state", {"folder": str(proj)})
    time.sleep(0.8)
    assert CW.record(proj) is None and orch.calls() == []
    CW._seen.clear()
    orch.settings({})
    CW.enable(False)                                 # not the served studio (a test's server, the library)
    ok("chat_state", {"folder": str(proj)})
    time.sleep(0.8)
    assert CW.record(proj) is None and orch.calls() == []
    r = ok("chat_send", {"folder": str(proj), "text": "Hello."})
    assert r["turn"]["resumed"] is False
    wait_done(proj)


def test_a_conversation_that_has_started_is_not_prepared(proj, orch):
    orch("reply")
    CW.enable(False)
    ok("chat_send", {"folder": str(proj), "text": "Hello."})
    wait_done(proj)
    CW.enable(True)
    ok("chat_state", {"folder": str(proj)})
    time.sleep(0.8)
    assert CW.record(proj) is None and len(orch.calls()) == 1


def test_a_failed_warm_up_leaves_a_cold_first_turn(proj, orch):
    orch("fail")
    ok("chat_state", {"folder": str(proj)})
    w = wait(lambda: (lambda w: w if w and w.get("state") != "running" else None)(CW.record(proj)))
    assert w["state"] == "failed" and w["error"]
    st = CH.load_state(proj)
    assert st["session_started"] is False
    orch("reply")
    r = ok("chat_send", {"folder": str(proj), "text": "Hello."})
    assert r["turn"]["resumed"] is False
    t = wait_done(proj)["turns"][-1]
    assert t["state"] == "done" and t["cost_usd"] == 0.0421


def test_a_message_ends_a_warm_up_that_takes_too_long(proj, orch, monkeypatch):
    import psutil
    monkeypatch.setattr(CW, "WAIT_S", 1.0)
    orch("sleep")
    ok("chat_state", {"folder": str(proj)})
    w = wait(lambda: (lambda w: w if w and w.get("pid") else None)(CW.record(proj)))
    pid = w["pid"]
    assert psutil.pid_exists(pid) and CW.running(proj)
    orch("reply")
    r = ok("chat_send", {"folder": str(proj), "text": "Hello."})
    assert r["turn"]["resumed"] is False, "the warm-up had not ended: the turn starts cold"
    w = CW.record(proj)
    assert w["state"] == "failed" and "architect's message" in w["error"] and not CW.running(proj)
    wait(lambda: not psutil.pid_exists(pid) or psutil.Process(pid).status() == psutil.STATUS_ZOMBIE, 15)
    assert wait_done(proj)["turns"][-1]["state"] == "done"


def test_what_a_warm_up_changed_against_its_word_is_undone(proj, orch):
    before = (proj / "orchestrator" / "CLAUDE.md").read_bytes()
    orch("edit")                                      # it writes CLAUDE.md, scratch.txt, ../brief/extra.md and deletes ../brief/goals.md
    ok("chat_state", {"folder": str(proj)})
    wait(lambda: (lambda w: w if w and w.get("state") == "done" else None)(CW.record(proj)))
    assert (proj / "orchestrator" / "CLAUDE.md").read_bytes() == before
    assert not (proj / "orchestrator" / "scratch.txt").exists() and not (proj / "brief" / "extra.md").exists()
    assert (proj / "brief" / "goals.md").is_file()


# ------------------------------------------------------------------------------------------------- the view --

def test_the_view_is_not_made_again_when_nothing_changed(proj, monkeypatch, tmp_path):
    monkeypatch.setenv("STC_STUDIO_AGENT_SETTINGS", str(tmp_path / "agent_settings.json"))
    VW._STAMPS.clear()
    made = []
    real = VW._write
    monkeypatch.setattr(VW, "_write", lambda *a, **k: made.append(1) or real(*a, **k))
    ctx = CH._context(proj, None)
    text = CH.canvas_text(proj, ctx)
    r1 = VW.write(proj, text, ctx)
    r2 = VW.write(proj, text, ctx)
    assert len(made) == 1 and r2 == {"files": r1["files"], "removed": [], "skipped": True} and "skipped" not in r1
    v = proj / "orchestrator" / "view"
    # another canvas text: made again
    VW.write(proj, text + "\nThe architect selected F1-01.", ctx)
    assert len(made) == 2 and "selected F1-01" in (v / "context.md").read_text(encoding="utf-8")
    VW.write(proj, text + "\nThe architect selected F1-01.", ctx)
    assert len(made) == 2
    # a file of the project changed: made again
    f = proj / "brief" / "criteria.md"
    f.write_text(f.read_text(encoding="utf-8") + "\n", encoding="utf-8")
    VW.write(proj, text + "\nThe architect selected F1-01.", ctx)
    assert len(made) == 3
    # a file of the view is gone: made again, and it is back
    (v / "project.md").unlink()
    VW.write(proj, text + "\nThe architect selected F1-01.", ctx)
    assert len(made) == 4 and (v / "project.md").is_file()
    # what the agent's own folders hold does not count
    (proj / "orchestrator" / "notes" / "n.md").write_text("x\n", encoding="utf-8")
    VW.write(proj, text + "\nThe architect selected F1-01.", ctx)
    assert len(made) == 4
    # the setting off: made every time
    (tmp_path / "agent_settings.json").write_text(json.dumps({"chat.view_skip": False}), encoding="utf-8")
    VW.write(proj, text + "\nThe architect selected F1-01.", ctx)
    VW.write(proj, text + "\nThe architect selected F1-01.", ctx)
    assert len(made) == 6
