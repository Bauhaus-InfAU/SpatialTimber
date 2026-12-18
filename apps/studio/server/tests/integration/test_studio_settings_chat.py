"""The settings of the studio through the chat (T018, H086; `EXTEND.md` sections 1.2 to 1.5,
package S1): a fake orchestrator turn lists the settings, sets the doors through the desk tool and is refused in words;
the change waits in the outbox while the turn runs and applies when it has ended, as `G1` under the reply with its line
and Undo; `settings`, `info` and `chat_state` answer the new rev, also for a second project; the architect's Undo by click is a
new change `G2` that the next turn's "Since your last turn" names, and `view/settings.md` lists it; a stopped turn's
change is not applied.

Only fake orchestrators (`studio_fakes/fake_orchestrator_settings.py`) are started, through the adapter path of
Claude Code; the studio home is a temporary folder (`STC_STUDIO_HOME`), never the real one.
"""
from __future__ import annotations

import json
import shutil
import time
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import project as PJ

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
EXPORT = Path(__file__).resolve().parents[5] / "stc" / "tests" / "fixtures" / "T2-core" / "export.json"   # neutral test building (R4)
FAKE = Path(__file__).with_name("studio_fakes") / "fake_orchestrator_settings.py"
LINE = ("Changed for the whole studio: interior doors as drawn 0.80 m (was 0.90 m), entrance doors as drawn 1.10 m "
        "(was 1.00 m).")


def call(path, body=None, method="POST", query=None):
    st, ctype, data = A.call_route(method, "/api/studio/" + path, query or {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body=None, **kw):
    st, r = call(path, body, **kw)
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
           "floors": o["floors"], "supports": o.get("supports"), "generator": {"commit": None}, "chosenAt": "2026-10-20T10:00:00Z"}
    folder = tmp_path_factory.mktemp("tpl") / "proj"
    ok("project_new", {"name": "Settings test", "folder": str(folder)})
    ok("subdivision_choose", {"folder": str(folder), "subdivision": sub, "doc": dict(d, options=[o], plans=[], current=None)})
    return folder


@pytest.fixture
def home(tmp_path, monkeypatch):
    h = tmp_path / "studio_home"
    monkeypatch.setenv("STC_STUDIO_HOME", str(h))
    return h


@pytest.fixture
def proj(template, tmp_path, home):
    p = tmp_path / "proj"
    shutil.copytree(template, p)
    return p.resolve()


@pytest.fixture
def orch(tmp_path, monkeypatch):
    rec = tmp_path / "calls.jsonl"
    lst = {"format": "floorplan-agents@1", "agents": {}}
    for b in ("set", "stopped", "reply"):
        lst["agents"][b] = {"kind": "command", "label": f"fake ({b})", "executable": "", "models": ["opus"],
                            "default_model": "opus", "needs_confirmation": False,
                            "argv": ["{python}", str(FAKE), b, "{prompt}", "{model}", "--add-dir", "{brief_dir}"],
                            "session_argv": {"new": ["--session-id", "{session}"], "resume": ["--resume", "{session}"]},
                            "output": "claude-stream-json"}
    f = tmp_path / "orchestrator_agents.json"
    f.write_text(json.dumps(lst), encoding="utf-8")
    monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENTS", str(f))
    monkeypatch.setenv("FAKE_ORCH_RECORD", str(rec))

    def use(name):
        monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENT", name)
    use.records = lambda: [json.loads(x) for x in rec.read_text(encoding="utf-8").splitlines()] if rec.is_file() else []
    return use


def wait_for(pred, limit=60):
    t0 = time.time()
    while time.time() - t0 < limit:
        v = pred()
        if v:
            return v
        time.sleep(0.2)
    raise AssertionError("condition not met")


def wait_done(p, limit=90):
    return wait_for(lambda: (lambda s: s if not s["running"] else None)(ok("chat_state", {"folder": str(p)})), limit)


def test_a_turn_sets_the_doors_for_the_whole_studio_and_the_architect_undoes_it(proj, orch, home, tmp_path):
    o = proj / "orchestrator"
    ob = o / "outbox"
    orch("set")
    ok("chat_send", {"folder": str(proj), "text": "Draw the doors smaller, 80 cm inside and 110 cm the entrance."})
    desk_file = wait_for(lambda: next(iter(sorted(ob.glob("settings-2*.json"))), None))
    wait_for(lambda: (ob / "settings-zz-hand.json").is_file())
    time.sleep(1.3)                                   # older than the outbox's fresh time: the running turn's ingest sees it
    s = ok("chat_state", {"folder": str(proj)})
    assert s["running"] and s["settings_rev"] == 0, "nothing applies while the turn runs"
    assert desk_file.is_file() and (ob / "settings-zz-hand.json").is_file() and not home.exists()
    (o / "notes" / "go").write_bytes(b"")
    s = wait_done(proj)
    t = s["turns"][-1]
    assert t["state"] == "done", t
    cards = [c for c in t["cards"] if c["type"] == "settings"]
    assert len(cards) == 1 and cards[0]["id"] == "G1", t["cards"]
    c = cards[0]["settings"]
    assert c["text"] == LINE and c["can_undo"] is True and c["undone"] is None and c["undo_of"] is None
    assert c["by"] == {"project": "Settings test", "folder": str(proj), "turn": 1}
    assert c["words"] == "The architect: draw the doors smaller, 80 cm inside and 110 cm the entrance"
    assert t["refused"] == [{"file": "settings-zz-hand.json",
                             "problems": ["zoom.rooms_from_px must be between 2 and 40 px, got 99"]}], t["refused"]
    assert not list(ob.glob("settings-*.json")) and (ob / "done" / desk_file.name).is_file()
    # what the desk tool answered the orchestrator
    rec = {tuple(r["desk"]): r for r in orch.records() if "desk" in r}
    lst = rec[("settings",)]
    assert lst["rc"] == 0 and "- `doors.inside_drawn_m` Interior doors as drawn: 0.90 m (default 0.90 m; 0.60 to 1.25 m)" in lst["out"]
    good = rec[("set", "notes/doors.json")]
    assert good["rc"] == 0 and good["out"].startswith("RECORDED: interior doors as drawn 0.80 m (was 0.90 m), entrance "
                                                      "doors as drawn 1.10 m (was 1.00 m) (for the whole studio"), good
    bad = rec[("set", "notes/bad.json")]
    assert bad["rc"] == 2 and bad["out"].splitlines()[0] == "REFUSED: doors.inside_drawn_m must be between 0.60 and 1.25 m, got 1.5"
    assert bad["out"].splitlines()[1].startswith("REFUSED: there is no setting colours.window"), bad
    # the studio home and the routes
    assert json.loads((home / "settings.json").read_text(encoding="utf-8")) == {
        "format": "stc-studio-settings@1", "rev": 1, "values": {"doors.inside_drawn_m": 0.8, "doors.entrance_drawn_m": 1.1}}
    assert s["settings_rev"] == 1 and ok("info", method="GET")["settings_rev"] == 1
    got = ok("settings", method="GET")
    assert got["rev"] == 1 and got["values"]["doors.inside_drawn_m"] == 0.8 and got["values"]["zoom.rooms_from_px"] == 14
    assert got["schema"]["format"] == "stc-studio-settings-schema@1" and len(got["schema"]["settings"]) == 23   # 20 until H135 removed zoom.joints_from_px (AP51), 20 again with daylight.depth_m (H152), 23 with the windows' three (H153)
    # one change, seen by a second project too
    p2 = tmp_path / "proj2"
    shutil.copytree(proj, p2, ignore=shutil.ignore_patterns("chat"))
    PJ.write_json(p2 / "chat" / "chat.json", {"format": "stc-studio-chat@1", "session": None, "session_started": False, "turns": []})
    assert ok("chat_state", {"folder": str(p2)})["settings_rev"] == 1
    # The architect's Undo by click
    r = ok("settings_undo", {"id": "G1"})
    assert r["change"]["id"] == "G2" and r["change"]["undo_of"] == "G1" and r["change"]["by"] == "architect"
    assert r["change"]["text"] == ("Undid G1 for the whole studio: interior doors as drawn 0.90 m (was 0.80 m), entrance "
                                   "doors as drawn 1.00 m (was 1.10 m).")
    assert r["undone"]["undone"] == "G2" and r["undone"]["can_undo"] is False and r["rev"] == 2
    assert r["values"]["doors.inside_drawn_m"] == 0.9 and json.loads((home / "settings.json").read_text(encoding="utf-8"))["values"] == {}
    s = ok("chat_state", {"folder": str(proj)})
    c = next(x for x in s["turns"][-1]["cards"] if x["type"] == "settings")["settings"]
    assert c["undone"] == "G2" and c["can_undo"] is False and s["settings_rev"] == 2
    assert ok("chat_state", {"folder": str(p2)})["settings_rev"] == 2
    st, err = call("settings_undo", {"id": "G1"})
    assert st == 400 and err["error"] == "G1 is undone already (by G2)"
    # the next turn: "Since your last turn" names the undo by click, view/settings.md lists the changes
    orch("reply")
    ok("chat_send", {"folder": str(proj), "text": "Thanks."})
    s = wait_done(proj)
    assert s["turns"][-1]["state"] == "done"
    prompt = [r for r in orch.records() if r.get("behaviour") == "reply"][-1]["prompt"].splitlines()
    assert prompt[1] == ("Since your last turn: studio settings, G2 by the architect's click: undid G1 for the whole studio: interior "
                         "doors as drawn 0.90 m (was 0.80 m), entrance doors as drawn 1.00 m (was 1.10 m)."), prompt[1]
    view = (o / "view" / "settings.md").read_text(encoding="utf-8")
    assert "## Every setting (rev 2)" in view and "The architect sees these names for the panels" in view
    assert "- G2, " in view and "by the architect's click: Undid G1 for the whole studio" in view
    assert "- G1, " in view and "Undone by G2." in view
    assert "`settings.md`" in (o / "view" / "README.md").read_text(encoding="utf-8")


def test_a_stopped_turn_changes_no_setting(proj, orch, home):
    orch("stopped")
    ok("chat_send", {"folder": str(proj), "text": "Call the Design Knowledge Wissen."})
    ob = proj / "orchestrator" / "outbox"
    wait_for(lambda: list(ob.glob("settings-*.json")))
    assert ok("chat_stop", {"folder": str(proj)})["stopping"] is True
    s = wait_done(proj)
    t = s["turns"][-1]
    assert t["state"] == "stopped" and not [c for c in t["cards"] if c["type"] == "settings"]
    assert len(t["refused"]) == 1 and t["refused"][0]["problems"] == [
        "the turn was stopped before the change of the settings was applied; nothing was changed"], t["refused"]
    assert s["settings_rev"] == 0 and not home.exists()
    assert ok("settings", method="GET")["values"]["names.brief"] == "Design Knowledge"
