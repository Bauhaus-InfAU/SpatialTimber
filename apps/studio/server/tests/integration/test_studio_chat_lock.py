"""The chat's lock (`chatlock.py`, `chat_pin.py`): no PIN means no lock; with a PIN the chat is locked at a server's
start, takes no message, no upload and no warm-up, opens with the right PIN, makes the caller wait after three wrong
ones and locks again; the PIN's file never holds the PIN.

A fake orchestrator stands in for the agent (`studio_fakes/fake_orchestrator.py`), as in `test_studio_chat_warm.py`.
"""
from __future__ import annotations

import base64
import io
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import chat as CH
from stc_studio import chat_pin as CP
from stc_studio import chatlock as CL
from stc_studio import chatwarm as CW

ROOT = config.resolve_home().path
EXPORT = Path(__file__).resolve().parents[5] / "stc" / "tests" / "fixtures" / "T2-core" / "export.json"
FAKE = Path(__file__).with_name("studio_fakes") / "fake_orchestrator.py"
PIN = "4821"


def call(path, body=None, method="POST"):
    st, ctype, data = A.call_route(method, "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def lk(is_set, locked, wait, all_agents=False):
    return {"set": is_set, "locked": locked, "wait": wait, "all_agents": all_agents}


def ok(path, body=None, method="POST"):
    st, r = call(path, body, method)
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
    ok("project_new", {"name": "Lock test", "folder": str(folder)})
    ok("subdivision_choose", {"folder": str(folder), "subdivision": sub, "doc": dict(d, options=[o], plans=[], current=None)})
    return folder


@pytest.fixture
def proj(template, tmp_path):
    p = tmp_path / "proj"
    shutil.copytree(template, p)
    return p.resolve()


@pytest.fixture(autouse=True)
def home(tmp_path, monkeypatch):
    """A studio home of this test alone, and the lock as after a server start."""
    h = tmp_path / "studio_home"
    h.mkdir()
    monkeypatch.setenv("STC_STUDIO_HOME", str(h))
    CL.reset()
    yield h
    CL.reset()


@pytest.fixture
def orch(tmp_path, monkeypatch):
    rec = tmp_path / "calls.jsonl"
    lst = {"format": "floorplan-agents@1", "agents": {}}
    for name, warm in (("reply", True), ("plain", False)):
        lst["agents"][name] = {"kind": "command", "label": f"fake ({name})", "executable": "", "models": ["opus"], "default_model": "opus",
                               "needs_confirmation": False, "warm": warm,
                               "argv": ["{python}", str(FAKE), "reply", "{prompt}", "{model}", "--add-dir", "{brief_dir}"],
                               "session_argv": {"new": ["--session-id", "{session}"], "resume": ["--resume", "{session}"]},
                               "output": "claude-stream-json"}
    f = tmp_path / "orchestrator_agents.json"
    f.write_text(json.dumps(lst), encoding="utf-8")
    monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENTS", str(f))
    monkeypatch.setenv("STC_STUDIO_AGENT_SETTINGS", str(tmp_path / "agent_settings.json"))
    monkeypatch.setenv("FAKE_ORCH_RECORD", str(rec))
    monkeypatch.setenv("FAKE_ORCH_BY_HAND", "1")
    CW.enable(False)
    CW._seen.clear()

    def use(name):
        monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENT", name)
    use.calls = lambda: [x for x in ([json.loads(x) for x in rec.read_text(encoding="utf-8").splitlines()] if rec.is_file() else []) if "behaviour" in x]
    use("plain")
    yield use
    for key in list(CW._runs):
        CW.settle(key, 0)
    CW.enable(False)
    CW._seen.clear()


def wait(pred, limit=60):
    t0 = time.time()
    while time.time() - t0 < limit:
        v = pred()
        if v:
            return v
        time.sleep(0.1)
    raise AssertionError("condition not met")


def wait_done(p):
    return wait(lambda: (lambda s: s if not s["running"] else None)(ok("chat_state", {"folder": str(p)})))


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def no_path(r: dict, *folders) -> None:
    """A refusal a visitor may meet names no folder of the machine and carries no trace."""
    text = json.dumps(r)
    assert "trace" not in r and "Traceback" not in text
    for f in folders:
        assert str(f) not in text and str(f).replace("\\", "\\\\") not in text and Path(f).as_posix() not in text


# ---------------------------------------------------------------------------------------------------------- tests --

def test_no_pin_means_no_lock(proj, orch, home):
    assert not CL.path().exists()
    assert ok("chat_lock_state", method="GET") == {"lock": lk(False, False, 0)}
    s = ok("chat_state", {"folder": str(proj)})
    assert s["lock"] == lk(False, False, 0)
    r = ok("chat_send", {"folder": str(proj), "text": "Hello."})
    assert r["turn"]["n"] == 1
    assert wait_done(proj)["turns"][-1]["state"] == "done"
    u = ok("upload_add", {"folder": str(proj), "name": "note.md", "data": b64(b"# A note\n")})["upload"]
    assert u["id"] == "U1"
    # the lock's own routes change nothing without a PIN
    assert ok("chat_lock")["lock"]["locked"] is False
    assert ok("chat_unlock", {"pin": "0000"}) == {"ok": True, "lock": lk(False, False, 0)}
    assert list(home.iterdir()) == []


def test_locked_at_start_no_message_no_upload_no_automatic_turn(proj, orch, home):
    CL.write(PIN)
    CL.reset()                                              # as a server that has just started
    assert ok("chat_lock_state", method="GET") == {"lock": lk(True, True, 0)}
    s = ok("chat_state", {"folder": str(proj)})             # reading stays, and says locked
    assert s["lock"] == lk(True, True, 0) and s["turns"] == []
    for route, body in (("chat_send", {"folder": str(proj), "text": "Hello."}),
                        ("upload_add", {"folder": str(proj), "name": "note.md", "data": b64(b"# A note\n")}),
                        ("upload_remove", {"folder": str(proj), "id": "U1"}),
                        ("option_choose", {"folder": str(proj), "card": "O1", "key": "a"}),
                        ("change_card", {"folder": str(proj), "id": 1, "act": "start"}),
                        ("chat_new", {"folder": str(proj)})):
        st, r = call(route, body)
        assert st == 423, (route, r)
        assert r["error"] == "The chat is locked." and r["locked"] is True and r["lock"]["locked"] is True
        assert r["error_code"] == {"text": "The chat is locked.", "code": "refuse.chat_locked", "params": {}}
        no_path(r, home, proj)
    with pytest.raises(CL.ChatLocked):                      # also for a caller inside the server
        CH.send(proj, "Hello.")
    time.sleep(0.5)
    assert orch.calls() == [], "no agent was started"
    assert CH.load_state(proj)["turns"] == []
    assert not (proj / "uploads").exists() or not list((proj / "uploads").iterdir())
    assert ok("uploads", {"folder": str(proj)})["uploads"] == []        # the list is still read


def test_no_warm_up_while_locked_and_one_after_the_right_pin(proj, orch):
    CL.write(PIN)
    CL.reset()
    orch("reply")                                           # an adapter that says "warm", in a served studio
    CW.enable(True)
    for _ in range(3):
        ok("chat_state", {"folder": str(proj)})
    assert CW.maybe(proj) is False
    time.sleep(0.8)
    assert CW.record(proj) is None and orch.calls() == [] and not CW.running(proj)
    assert ok("chat_unlock", {"pin": PIN})["ok"] is True
    ok("chat_state", {"folder": str(proj)})
    w = wait(lambda: (lambda w: w if w and w.get("state") != "running" else None)(CW.record(proj)))
    assert w["state"] == "done" and len(orch.calls()) == 1


def test_the_right_pin_unlocks_and_the_lock_locks_again(proj, orch):
    CL.write(PIN)
    CL.reset()
    r = ok("chat_unlock", {"pin": PIN})
    assert r == {"ok": True, "lock": lk(True, False, 0)}
    assert ok("chat_state", {"folder": str(proj)})["lock"]["locked"] is False
    assert ok("chat_send", {"folder": str(proj), "text": "Hello."})["turn"]["n"] == 1
    assert wait_done(proj)["turns"][-1]["reply"] == "Understood: The architect writes: Hello."
    assert ok("chat_lock") == {"lock": lk(True, True, 0)}
    st, r = call("chat_send", {"folder": str(proj), "text": "Again."})
    assert st == 423 and r["locked"] is True
    assert len(orch.calls()) == 1


def test_three_wrong_pins_give_a_wait_the_server_keeps(monkeypatch):
    CL.write(PIN)
    CL.reset()
    now = [1000.0]
    monkeypatch.setattr(CL, "_clock", lambda: now[0])
    assert ok("chat_unlock", {"pin": "0000"}) == {"ok": False, "lock": lk(True, True, 0), "tries_left": 2}
    assert ok("chat_unlock", {"pin": "1111"})["tries_left"] == 1
    r = ok("chat_unlock", {"pin": "2222"})
    assert r == {"ok": False, "lock": lk(True, True, 30), "tries_left": 0}
    # during the wait the right PIN is refused too, and nothing is looked at
    seen = []
    real = CL._digest
    monkeypatch.setattr(CL, "_digest", lambda *a: seen.append(a) or real(*a))
    now[0] += 12.4
    r = ok("chat_unlock", {"pin": PIN})
    assert r == {"ok": False, "lock": lk(True, True, 18), "tries_left": 0} and seen == []
    assert ok("chat_lock_state", method="GET")["lock"] == lk(True, True, 18)
    assert ok("chat_unlock", {"pin": PIN})["ok"] is False                   # a try during the wait does not lengthen it
    assert ok("chat_lock_state", method="GET")["lock"]["wait"] == 18
    now[0] += 17.5                                                           # 29.9 s: still waiting
    assert ok("chat_unlock", {"pin": PIN})["lock"] == lk(True, True, 1)
    now[0] += 0.2                                                            # the wait is over: three new tries
    assert ok("chat_lock_state", method="GET")["lock"]["wait"] == 0
    assert ok("chat_unlock", {"pin": "3333"})["tries_left"] == 2
    assert ok("chat_unlock", {"pin": PIN}) == {"ok": True, "lock": lk(True, False, 0)}
    assert len(seen) == 2
    # a right PIN clears the count
    ok("chat_lock")
    assert ok("chat_unlock", {"pin": "0000"})["tries_left"] == 2


def test_what_is_no_pin_is_wrong_and_counts():
    CL.write(PIN)
    CL.reset()
    for i, bad in enumerate((None, 4821, "48211", "482", "48 21", ["4821"], "４８２１")):
        CL.reset()
        r = ok("chat_unlock", {"pin": bad})
        assert r["ok"] is False and r["lock"]["locked"] is True and r["tries_left"] == 2, (i, r)
    st, r = call("chat_unlock", None)
    assert st == 200 and r["ok"] is False


def test_the_file_never_holds_the_pin_and_a_new_salt_each_time(home):
    f = CL.write(PIN)
    assert f == home / "chat_pin.json" and [x.name for x in home.iterdir()] == ["chat_pin.json"]
    text = f.read_text(encoding="utf-8")
    a = json.loads(text)
    assert PIN not in text
    assert set(a) == {"format", "algorithm", "iterations", "salt", "hash"}
    assert a["format"] == "stc-studio-chat-pin@1" and a["algorithm"] == "pbkdf2_sha256" and a["iterations"] == 200_000
    assert len(bytes.fromhex(a["salt"])) == 16 and len(bytes.fromhex(a["hash"])) == 32
    b = json.loads(CL.write(PIN).read_text(encoding="utf-8"))
    assert b["salt"] != a["salt"] and b["hash"] != a["hash"]
    for bad in ("", "123", "12345", "12a4", None, 1234):
        with pytest.raises(CL.PinError):
            CL.write(bad)
    # the lock's answers never hold it either
    assert PIN not in json.dumps(ok("chat_unlock", {"pin": PIN})) and PIN not in json.dumps(ok("chat_lock_state", method="GET"))


def test_a_pin_changed_while_the_server_runs_locks_again_and_a_broken_file_stays_locked(home):
    CL.write(PIN)
    assert ok("chat_unlock", {"pin": PIN})["ok"] is True
    CL.write("7305")                                        # another PIN: opened with the old one, so locked
    assert ok("chat_lock_state", method="GET")["lock"] == lk(True, True, 0)
    assert ok("chat_unlock", {"pin": PIN})["ok"] is False and ok("chat_unlock", {"pin": "7305"})["ok"] is True
    (home / "chat_pin.json").write_text("{ not json", encoding="utf-8")
    assert ok("chat_lock_state", method="GET")["lock"]["locked"] is True
    CL.reset()
    assert ok("chat_unlock", {"pin": "7305"})["ok"] is False                # nothing opens a file that cannot be read
    assert CL.clear() is True and CL.clear() is False
    assert ok("chat_lock_state", method="GET") == {"lock": lk(False, False, 0)}


def test_the_command_sets_and_clears(home, capsys):
    assert CP.main(["status"]) == 0 and "no PIN is set" in capsys.readouterr().out
    assert CP.main(["set"], stdin=io.StringIO(PIN + "\n")) == 0
    out = capsys.readouterr().out
    assert "is set" in out and PIN not in out
    assert PIN not in (home / "chat_pin.json").read_text(encoding="utf-8")
    CL.reset()
    assert ok("chat_lock_state", method="GET")["lock"]["locked"] is True and ok("chat_unlock", {"pin": PIN})["ok"] is True
    assert CP.main(["status"]) == 0 and "a PIN is set" in capsys.readouterr().out
    for bad in ("", "12345\n", "abcd\n"):
        assert CP.main(["set"], stdin=io.StringIO(bad)) == 1
        assert "four digits" in capsys.readouterr().err
    assert ok("chat_unlock", {"pin": PIN})["ok"] is True, "a refused set leaves the PIN as it was"
    with pytest.raises(SystemExit):                         # the PIN is never an argument
        CP.main(["set", PIN])
    capsys.readouterr()
    assert CP.main(["clear"]) == 0 and "removed" in capsys.readouterr().out
    assert not (home / "chat_pin.json").exists()
    assert CP.main(["clear"]) == 0 and "no PIN was set" in capsys.readouterr().out


def test_the_command_as_a_process(home):
    env = dict(os.environ, PYTHONIOENCODING="utf-8")
    r = subprocess.run([sys.executable, "-m", "stc_studio.chat_pin", "set"], input="9017\n", capture_output=True, text=True, env=env, timeout=120)
    assert r.returncode == 0, r.stderr
    assert "9017" not in r.stdout + r.stderr and "RuntimeWarning" not in r.stderr
    CL.reset()
    assert ok("chat_unlock", {"pin": "9017"})["ok"] is True
    r = subprocess.run([sys.executable, "-m", "stc_studio.chat_pin", "clear"], capture_output=True, text=True, env=env, timeout=120)
    assert r.returncode == 0 and not (home / "chat_pin.json").exists()


def test_over_http_a_locked_send_answers_423_without_a_trace(proj, orch, home):
    import threading
    import urllib.error
    import urllib.request
    CL.write(PIN)
    CL.reset()
    srv = A.make_server(0, ROOT, quiet=True)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}/api/studio/"

    def post(name, body):
        req = urllib.request.Request(base + name, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())
    try:
        st, r = post("chat_send", {"folder": str(proj), "text": "Hello."})
        assert st == 423 and r["locked"] is True
        no_path(r, home, proj)
        assert post("chat_unlock", {"pin": PIN}) == (200, {"ok": True, "lock": lk(True, False, 0)})
        st, r = post("chat_send", {"folder": str(proj), "text": "Hello."})
        assert st == 200 and r["turn"]["n"] == 1
        wait_done(proj)
    finally:
        srv.shutdown()
        srv.server_close()


# ------------------------------------------------------------- the switch chat.lock_all_agents (agent_settings.json) --

AGENT_ROUTES = (("job_confirm", {"job": "J1", "agent": "plain"}), ("job_answer", {"job": "J1", "key": "a"}),
                ("criteria_check_start", {"id": "C1"}), ("card_act", {"card": "O1", "action": "not_now"}),
                ("archive_ask", {"designs": []}), ("archive_confirm", {"card": "A1", "near": []}))


def test_the_sentence_has_its_code_in_both_languages():
    from stc import text as TX
    assert TX.own("en")["refuse.chat_locked"] == "The chat is locked."
    assert TX.own("de")["refuse.chat_locked"] == "Der Chat ist gesperrt."
    w = CL.words()
    assert str(w) == "The chat is locked." and w.code == "refuse.chat_locked"


def test_the_switch_is_off_by_default_and_then_the_lock_leaves_the_jobs_routes_alone(proj, orch, tmp_path):
    from stc_studio import agentset as AGS
    assert AGS.SPEC["chat.lock_all_agents"][0] is False and AGS.get("chat.lock_all_agents") is False
    CL.write(PIN)
    CL.reset()
    assert ok("chat_lock_state", method="GET") == {"lock": lk(True, True, 0, False)}
    assert CL.agents_locked() is False
    CL.refuse_agents()                                      # raises nothing
    for route, body in AGENT_ROUTES:
        st, r = call(route, dict(body, folder=str(proj)))
        assert st != 423 and not r.get("locked"), (route, st, r)       # each answers as without a lock (here: no such job or card)
    st, r = call("chat_send", {"folder": str(proj), "text": "Hello."})
    assert st == 423                                        # the chat itself is locked all the same


def test_the_switch_on_refuses_every_route_that_starts_an_agent_while_locked(proj, orch, tmp_path, home):
    (tmp_path / "agent_settings.json").write_text(json.dumps({"chat.lock_all_agents": True}), encoding="utf-8")
    # without a PIN the switch changes nothing
    assert ok("chat_lock_state", method="GET") == {"lock": lk(False, False, 0, True)}
    for route, body in AGENT_ROUTES:
        st, r = call(route, dict(body, folder=str(proj)))
        assert st != 423, (route, r)
    CL.write(PIN)
    CL.reset()
    assert ok("chat_lock_state", method="GET") == {"lock": lk(True, True, 0, True)} and CL.agents_locked() is True
    for route, body in AGENT_ROUTES:
        st, r = call(route, dict(body, folder=str(proj)))
        assert st == 423, (route, st, r)
        assert r["error"] == "The chat is locked." and r["error_code"]["code"] == "refuse.chat_locked" and r["locked"] is True
        assert r["lock"]["all_agents"] is True
        no_path(r, home, proj)
    # also for a caller inside the server, before anything of the job is read
    from stc_studio import criteria_checks as CK
    from stc_studio import jobs as JB
    for f in (lambda: JB.confirm(proj, "J1"), lambda: JB.answer(proj, "J1", key="a"), lambda: CK.start_check(proj, "C1")):
        with pytest.raises(CL.ChatLocked):
            f()
    # reading stays: the jobs list, a job's sheet route, the archive's status
    assert ok("jobs", {"folder": str(proj)})["jobs"] == []
    assert call("archive_status", {"folder": str(proj), "designs": []})[0] == 200
    time.sleep(0.3)
    assert orch.calls() == []
    # the right PIN opens them again
    assert ok("chat_unlock", {"pin": PIN})["lock"] == lk(True, False, 0, True)
    for route, body in AGENT_ROUTES:
        st, r = call(route, dict(body, folder=str(proj)))
        assert st != 423, (route, r)
