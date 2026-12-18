"""The chat's change cards (the chat demonstration, round 2; `changecmd.py`, the desk verb `change`).

Looking is free, changing is a click: the closed list of changes checked against the project (each accepted and refused
in words), the cards taken when the turn has ended as done (one card a change, checked again, its id counted per
project), the card's life told by the page through the route `change_card` (start, applied, failed, dismiss: an applied
card is never started again), the clicks named to the agent, the lines the agent reads (the prompt's Screen lines, the
end of view/project.md), and the rules.

Only fake agents are started (`studio_fakes/fake_orchestrator_demo.py`, the fake job agent). No real agent is called, and
nothing here changes a project: the click's action runs on the page.
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import changecmd as CC
from stc_studio import chat as CH
from stc_studio import desk as DK
from stc_studio import jobs as J
from stc_studio import locks as LK
from stc_studio import pipeline as PL
from stc_studio import project as PJ
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import uicmd as UC
from stc_studio import view as VW

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import context_env as CE   # noqa: E402
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path
FAKE = Path(__file__).with_name("studio_fakes") / "fake_orchestrator_demo.py"
call, ok = CE.call, CE.ok
PLANS = {"plans": {"count": 12, "in_use": 1}}
TYPES = [{"id": "t1", "name": "1r", "share": 30}, {"id": "t2", "name": "2r", "share": 50}, {"id": "t3", "name": "3r", "share": 20}]


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


@pytest.fixture(scope="module")
def t2core():
    return JP.t2core()


@pytest.fixture
def env(tmp_path, monkeypatch, t2core):
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp_path)))
    monkeypatch.setenv("FAKE_JOB_RECORD", str(tmp_path / "record.jsonl"))
    lst = {"format": "floorplan-agents@1", "agents": {}}
    for b in ("change", "reply"):
        lst["agents"][b] = {"kind": "command", "label": f"fake ({b})", "executable": "", "models": ["opus"], "default_model": "opus",
                            "needs_confirmation": False, "argv": ["{python}", str(FAKE), b, "{prompt}", "{model}", "--add-dir", "{brief_dir}"],
                            "session_argv": {"new": ["--session-id", "{session}"], "resume": ["--resume", "{session}"]},
                            "output": "claude-stream-json"}
    f = tmp_path / "orchestrator_agents.json"
    f.write_text(json.dumps(lst), encoding="utf-8")
    monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENTS", str(f))
    monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENT", "reply")
    monkeypatch.setenv("FAKE_ORCH_RECORD", str(tmp_path / "orch.jsonl"))
    monkeypatch.setenv("STC_STUDIO_ARCHIVE_FIRST", "0")
    monkeypatch.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)     # jobs run in this process (runner.run_job)
    p = JP.make_project(tmp_path / "p1", t2core)
    doc = json.loads((p / "project.json").read_text(encoding="utf-8"))   # a building with a programme and a mix
    doc["building"] = {"shapes": [], "supportPoints": [], "types": TYPES, "program": {"floors": 3, "apartmentsPerCore": 4, "corridorWidth": 1.5}}
    (p / "project.json").write_text(json.dumps(doc), encoding="utf-8")
    yield {"p": p, "tmp": tmp_path, "orch": tmp_path / "orch.jsonl", "use": lambda name: monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENT", name),
           "mp": monkeypatch}
    q.close()


def run_design(p, apt: str) -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(apartments=[apt], review=False))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    assert R.run_job(J.job_dir(p, jid))["state"] == "done"
    return jid


def turn(p, text="Hello.", context=None) -> dict:
    ok("chat_send", {"folder": str(p), "text": text, "context": context})
    return CE.wait_turn(p)["turns"][-1]


def one(p, c, screen=None) -> dict:
    cards, probs = CC.check(p, {"changes": [c]}, screen)
    assert probs == [] and len(cards) == 1, probs
    return cards[0]


def bad(p, c, screen=None) -> str:
    cards, probs = CC.check(p, {"changes": [{"do": "run", "steps": "due"}, c]}, screen)
    assert cards == [] and len(probs) == 1, (cards, probs)
    return probs[0]


def act(p, cid, what, words=None) -> dict:
    return ok("change_card", {"folder": str(p), "id": cid, "act": what, **({} if words is None else {"words": words})})


def refused(p, cid, what, words=None) -> str:
    st, r, _ = call("change_card", {"folder": str(p), "id": cid, "act": what, "words": words})
    assert st == 400, r
    return r["error"]


# --------------------------------------------------------------------------------------------- the closed list --

def test_the_list_is_closed_and_a_file_is_taken_whole_or_not_at_all(env):
    p = env["p"]
    assert CC.COMMANDS == ("run", "building", "floor_plan", "option", "step_setting", "criterion", "room_type", "mix_area", "lock")
    assert "unknown change 'walls'" in bad(p, {"do": "walls", "move": 1}) and "unknown change 'view'" in bad(p, {"do": "view", "to": "3d"})
    assert "set up with ui" in bad(p, "run")
    assert CC.check(p, {"changes": []})[1] and CC.check(p, [])[1] and CC.check(p, {"commands": [{"do": "run", "steps": "due"}]})[1]
    assert "at most 8 changes" in CC.check(p, {"changes": [{"do": "run", "steps": "due"}] * 9})[1][0]
    # every card carries its three lines, and only the fields the page runs
    c = one(p, {"do": "run", "from": "walls", "junk": 1})
    assert set(c) == {"do", "from", "title", "words", "effect"} and all(c[k].strip() for k in ("title", "words", "effect"))


def test_run(env):
    p = env["p"]
    assert one(p, {"do": "run", "from": "apartments"}) == {
        "do": "run", "from": "apartments", "title": "Run Apartments and Walls again",
        "words": "Presses the Run button with \"Run again from Apartments\".",
        "effect": "Every apartment that is not locked is placed anew; Walls runs after it. Locked apartments stay."}
    assert one(p, {"do": "run", "from": "floor"})["title"] == "Run Floor, Apartments and Walls again"
    assert one(p, {"do": "run", "from": "walls"})["title"] == "Run Walls again"
    c = one(p, {"do": "run", "steps": "due", "stop_after": "floor"})
    assert c["title"] == "Run what is out of date, up to Floor" and c["stop_after"] == "floor" and "from" not in c
    assert "stop_after" not in one(p, {"do": "run", "steps": "due"})
    assert "give from" in bad(p, {"do": "run"}) and "not both" in bad(p, {"do": "run", "from": "walls", "steps": "due"})
    assert "from must be one of floor, apartments, walls" in bad(p, {"do": "run", "from": "structure"})
    assert "steps must be \"due\"" in bad(p, {"do": "run", "steps": "all"})
    assert "stop_after must be one of floor, apartments" in bad(p, {"do": "run", "steps": "due", "stop_after": "walls"})
    assert "stop_after goes with steps" in bad(p, {"do": "run", "from": "floor", "stop_after": "floor"})
    # found live: the Run button starts at a step that is due before `from`, so such a card would run more than it says
    due = {"steps": {"floor": "stale", "apartments": "stale", "walls": "stale"}}
    assert ("Floor and Apartments are not up to date, so a run again from Walls would start at Floor; offer from: \"floor\""
            in bad(p, {"do": "run", "from": "walls"}, due))
    assert "Floor is not up to date" in bad(p, {"do": "run", "from": "apartments"}, {"steps": {"floor": "none", "apartments": "done", "walls": "done"}})
    assert one(p, {"do": "run", "from": "floor"}, due)["title"] == "Run Floor, Apartments and Walls again"
    assert one(p, {"do": "run", "from": "walls"}, {"steps": {"floor": "done", "apartments": "gaps", "walls": "stale"}})["title"] == "Run Walls again"


def test_building_and_what_a_change_of_it_starts(env):
    p = env["p"]
    bn = CC.building_now(p)
    assert bn["version"] == "B1" and bn["fixed"] and bn["next"] == "B2" and bn["program"]["floors"] == 3
    c = one(p, {"do": "building", "storeys": 4})
    assert c == {"do": "building", "storeys": 4, "title": "Set the storeys to 4",
                 "words": "Sets the Programme of the Design Brief: storeys 3 to 4.",
                 "effect": "Starts building B2, a copy of B1: Floor, Apartments and Walls are empty until they run for it. "
                           "The design on B1 stays as it is."}
    c = one(p, {"do": "building", "storeys": 3, "per_core": 6, "corridor": 1.75, "mix": {"1r": 20, "2r": 50, "3r": 30}})
    assert "storeys" not in c and c["per_core"] == 6 and c["corridor"] == 1.75, "a value that is the case already is left out"
    assert c["mix"] == [{"name": "1r", "share": 20}, {"name": "2r", "share": 50}, {"name": "3r", "share": 30}]
    assert c["title"] == "Change the building's programme"
    assert c["words"] == ("Sets the Programme of the Design Brief: apartments per core 4 to 6; corridor width 1.5 to 1.75 m; "
                          "mix 1r 20 %, 2r 50 %, 3r 30 %.")
    assert one(p, {"do": "building", "corridor": 2})["title"] == "Set the corridor width to 2 m"
    assert one(p, {"do": "building", "mix": {"1r": 40, "2r": 40, "3r": 20}})["title"] == "Change the apartment mix"
    assert "storeys must be a whole number from 1 to 5" in bad(p, {"do": "building", "storeys": 6})
    assert "storeys must be" in bad(p, {"do": "building", "storeys": 2.5}) and "storeys must be" in bad(p, {"do": "building", "storeys": True})
    assert "per_core must be a whole number from 1 to 12" in bad(p, {"do": "building", "per_core": 0})
    assert "corridor must be 0.5 to 4 m in steps of 0.125 m" in bad(p, {"do": "building", "corridor": 1.6})
    assert "corridor must be" in bad(p, {"do": "building", "corridor": 4.5})
    assert "exactly 1r, 2r, 3r" in bad(p, {"do": "building", "mix": {"1r": 50, "2r": 50}})
    assert "add up to 100, they add up to 90" in bad(p, {"do": "building", "mix": {"1r": 20, "2r": 50, "3r": 20}})
    assert "from 0 to 100" in bad(p, {"do": "building", "mix": {"1r": -10, "2r": 90, "3r": 20}})
    assert "give at least one of storeys" in bad(p, {"do": "building"})
    assert "has these values already" in bad(p, {"do": "building", "storeys": 3, "per_core": 4})
    # a building that is not fixed yet is changed itself
    assert CC.building_effect({"version": "B3", "fixed": False, "next": "B4"}) == (
        "Changes building B3, which is not fixed yet: Floor runs for it with the next Run.")


def test_floor_plan(env):
    p = env["p"]
    c = one(p, {"do": "floor_plan", "rank": 2}, PLANS)
    assert c["rank"] == 2 and c["title"] == "Use floor plan 2 of 12" and "Apartments and Walls are empty until they run for it" in c["effect"]
    assert "the floor plan ranked 1 is the one in use" in bad(p, {"do": "floor_plan", "rank": 1}, PLANS)
    assert "rank must be a whole number from 1 to 12" in bad(p, {"do": "floor_plan", "rank": 13}, PLANS)
    assert "rank must be" in bad(p, {"do": "floor_plan", "rank": 0}, PLANS)
    assert "lists no generated floor plan now" in bad(p, {"do": "floor_plan", "rank": 1})          # no page's word, none kept
    assert "lists no generated floor plan now" in bad(p, {"do": "floor_plan", "rank": 1}, {"plans": {"count": 0, "in_use": None}})
    assert "not both" in bad(p, {"do": "floor_plan"}) and "not both" in bad(p, {"do": "floor_plan", "rank": 2, "id": "S1"}, PLANS)
    assert "S1 is the floor plan in use" in bad(p, {"do": "floor_plan", "id": "S1"})
    assert "neither a floor plan of the project (S1) nor the key of a generated one" in bad(p, {"do": "floor_plan", "id": "S9"})
    # the floor plans kept from the last Generate count when the page said nothing, and one is named by its key
    PJ.write_json(p / "floor_kept.json", {"format": "stc-studio-floor-kept@1", "options": [{"key": "G1-1"}, {"key": "G1-2"}]})
    assert CC.kept_keys(p) == ["G1-1", "G1-2"]
    assert one(p, {"do": "floor_plan", "rank": 2})["title"] == "Use floor plan 2 of 2"
    c = one(p, {"do": "floor_plan", "id": "G1-2"})
    assert c["kind"] == "option" and c["title"] == "Use floor plan G1-2"
    # a floor plan of the project that is not in use is opened again
    doc = PJ.load(p)
    doc["subdivisions"].append(dict(doc["subdivisions"][0], id="S2"))
    PJ.write_json(p / "project.json", doc)
    c = one(p, {"do": "floor_plan", "id": "S2"})
    assert c["kind"] == "subdivision" and c["title"] == "Use floor plan S2 again" and "with what was made for it" in c["effect"]


def test_option(env):
    p = env["p"]
    jid = run_design(p, "F1-02")
    pid = f"{jid}/F1-02/A"
    c = one(p, {"do": "option", "apartment": "F1-02", "design": pid})
    assert c == {"do": "option", "apartment": "F1-02", "design": pid, "title": f"Use {pid} in F1-02",
                 "words": f"Puts the interior {pid} in use for F1-02, as the Options panel's Apply does.",
                 "effect": "Walls goes out of date. The interior in use now stays in History."}
    assert "'F9-99' is not an apartment of subdivision S1" in bad(p, {"do": "option", "apartment": "F9-99", "design": pid})
    assert "bad proposal id" in bad(p, {"do": "option", "apartment": "F1-02", "design": "B"})
    assert f"{pid} is a design of F1-02, not of F1-03" in bad(p, {"do": "option", "apartment": "F1-03", "design": pid})
    assert "cannot be put in use" in bad(p, {"do": "option", "apartment": "F1-02", "design": "J99/F1-02/A"})
    ok("accept", {"folder": str(p), "proposals": [pid]})
    assert f"{pid} is the interior in use of F1-02" in bad(p, {"do": "option", "apartment": "F1-02", "design": pid})


def test_step_setting(env):
    p = env["p"]
    c = one(p, {"do": "step_setting", "step": "apartments", "sources": {"generated": True, "archive": True}, "redo_unlocked": True})
    assert c["sources"] == {"generated": True}, "a switch that stands so already is left out"
    assert c["redo_unlocked"] is True and c["title"] == "Change Apartments' settings"
    assert c["words"] == "Sets on the Apartments card: Layout Generator on; \"Also redo apartments that are not locked\" on."
    assert one(p, {"do": "step_setting", "step": "apartments", "sources": {"generated": True}})["title"] == "Switch the source Layout Generator on"
    assert one(p, {"do": "step_setting", "step": "apartments", "sources": {"stretched": False}})["title"] == (
        "Switch the source Archive stretched to the outline off")
    c = one(p, {"do": "step_setting", "step": "apartments", "tries": 8, "collect": 2})
    assert (c["tries"], c["collect"]) == (8, 2) and "most tries per apartment 5 to 8; layouts to collect 1 to 2" in c["words"]
    c = one(p, {"do": "step_setting", "step": "walls", "tolerance": 10})
    assert c == {"do": "step_setting", "step": "walls", "tolerance": 10, "title": "Set Walls' tolerance to 10 %",
                 "words": "Sets the tolerance on the Walls card: 5 to 10 %.",
                 "effect": "Walls goes out of date. Nothing runs until Run is pressed."}
    assert "step must be one of apartments, walls" in bad(p, {"do": "step_setting", "step": "floor", "mix": []})
    assert "tolerance must be a whole number of percent from 0 to 20" in bad(p, {"do": "step_setting", "step": "walls", "tolerance": 25})
    assert "Walls' tolerance is 5 % already" in bad(p, {"do": "step_setting", "step": "walls", "tolerance": 5})
    assert "Walls has one setting" in bad(p, {"do": "step_setting", "step": "walls", "tolerance": 10, "tries": 3})
    assert "tolerance is a setting of Walls" in bad(p, {"do": "step_setting", "step": "apartments", "tolerance": 10})
    assert "sources must be {name: true | false}" in bad(p, {"do": "step_setting", "step": "apartments", "sources": {"web": True}})
    assert "sources must be" in bad(p, {"do": "step_setting", "step": "apartments", "sources": ["generated"]})
    assert "at least one source must stay on" in bad(p, {"do": "step_setting", "step": "apartments",
                                                         "sources": {"archive": False, "stretched": False, "project": False}})
    assert "tries must be a whole number from 1 to 50" in bad(p, {"do": "step_setting", "step": "apartments", "tries": 51})
    assert "collect must be a whole number from 1 to 10" in bad(p, {"do": "step_setting", "step": "apartments", "collect": 0})
    assert "redo_unlocked must be true or false" in bad(p, {"do": "step_setting", "step": "apartments", "redo_unlocked": "yes"})
    assert "give at least one of sources" in bad(p, {"do": "step_setting", "step": "apartments"})
    assert "has these settings already" in bad(p, {"do": "step_setting", "step": "apartments", "sources": {"archive": True}, "tries": 5})
    # the check reads the settings stored now
    PL.write(p, settings={"walls": {"tolerance": 10}})
    assert "Walls' tolerance is 10 % already" in bad(p, {"do": "step_setting", "step": "walls", "tolerance": 10})


def test_criterion(env):
    p = env["p"]
    lines = CC._criteria(p)
    on = next(i for i in lines.values() if i["ticked"] and any("b" in s for s in i["segments"]))
    off = next(i for i in lines.values() if not i["ticked"])
    name = CC._title(on)
    c = one(p, {"do": "criterion", "id": on["id"], "on": False})
    assert c["on"] is False and c["title"] == f"Switch off: {name}" and c["words"] == f"Switches the criterion \"{name}\" off in the Design Brief."
    assert one(p, {"do": "criterion", "id": off["id"], "on": True})["title"].startswith("Switch on: ")
    old = next(s["b"] for s in on["segments"] if "b" in s)
    new = "77" if old != "77" else "78"
    c = one(p, {"do": "criterion", "id": on["id"], "value": new})
    assert (c["value"], c["index"]) == (new, 0) and c["title"] == f"{name}: {old} to {new}" and "on" not in c
    assert one(p, {"do": "criterion", "id": on["id"], "value": 77})["value"] == "77"
    assert "no line 'no-such-line'" in bad(p, {"do": "criterion", "id": "no-such-line", "on": True})
    # the stored card keeps the command's own id beside its number (found live: the number once took the line's place),
    # and the command is checked again from the stored card as it was offered
    for cmd in ({"do": "criterion", "id": on["id"], "on": False}, {"do": "criterion", "id": on["id"], "value": new}):
        card = CC.card_of(one(p, cmd), 7)
        assert card["id"] == 7 and card["command"]["id"] == on["id"] and card["type"] == "change" and card["state"] == "open"
        assert set(card) == {"type", "id", "command", "title", "words", "effect", "state", "outcome", "at", "name", "before", "after"}
        assert set(card["command"]) == {"do", "id"} | ({"on"} if "on" in cmd else {"value", "index"})
        assert CC.again_problem(p, card) is None
    assert "no line" in CC.again_problem(p, dict(card, command=dict(card["command"], id="no-such-line")))
    assert "not both" in bad(p, {"do": "criterion", "id": on["id"]}) and "not both" in bad(p, {"do": "criterion", "id": on["id"], "on": True, "value": "1"})
    assert f"\"{name}\" is on already" in bad(p, {"do": "criterion", "id": on["id"], "on": True})
    assert "on must be true or false" in bad(p, {"do": "criterion", "id": on["id"], "on": "off"})
    assert f"stands at {old} already" in bad(p, {"do": "criterion", "id": on["id"], "value": old})
    assert "number must be 1 to " in bad(p, {"do": "criterion", "id": on["id"], "value": "3", "number": 9})
    assert "value must hold a number" in bad(p, {"do": "criterion", "id": on["id"], "value": "many"})
    plain = next((i for i in lines.values() if not any("b" in s for s in i["segments"])), None)
    if plain:
        assert "has no number to set" in bad(p, {"do": "criterion", "id": plain["id"], "value": "3"})
    # nothing was written: the card only offers
    assert CC._criteria(p)[on["id"]]["ticked"] is True


def test_lock(env):
    p = env["p"]
    c = one(p, {"do": "lock", "apartments": ["F1-02", "F1-03", "F1-02"], "locked": True})
    assert c == {"do": "lock", "apartments": ["F1-02", "F1-03"], "locked": True, "title": "Lock F1-02 and F1-03",
                 "words": "Locks F1-02 and F1-03, as L on the plan does.", "effect": "Every step keeps a locked apartment as it is."}
    assert "locked must be true or false" in bad(p, {"do": "lock", "apartments": ["F1-02"]})
    assert "give apartments" in bad(p, {"do": "lock", "apartments": [], "locked": True})
    assert "not an apartment of subdivision S1: F9-99" in bad(p, {"do": "lock", "apartments": ["F1-02", "F9-99"], "locked": True})
    assert "F1-02 is unlocked already" in bad(p, {"do": "lock", "apartments": ["F1-02"], "locked": False})
    LK.set_locks(p, "S1", {"F1-02": True})
    assert "F1-02 is locked already" in bad(p, {"do": "lock", "apartments": ["F1-02"], "locked": True})
    assert one(p, {"do": "lock", "apartments": ["F1-02"], "locked": False})["title"] == "Unlock F1-02"
    assert one(p, {"do": "lock", "apartments": ["F1-02", "F1-03"], "locked": True})["apartments"] == ["F1-02", "F1-03"]


# -------------------------------------------------------------------------------------- the cards of a turn --

CHANGES = {"changes": [{"do": "step_setting", "step": "walls", "tolerance": 10}, {"do": "run", "from": "walls"}]}


def test_a_turn_posts_cards_and_nothing_changes(env):
    p = env["p"]
    env["use"]("change")
    env["mp"].setenv("FAKE_CHANGE", json.dumps(CHANGES))
    env["mp"].setenv("FAKE_CHANGE_BAD", json.dumps({"changes": [{"do": "building", "storeys": 9}]}))
    before = (PL.read(p)["settings"], json.loads((p / "project.json").read_text(encoding="utf-8"))["building"])
    t = turn(p, "Set the Walls tolerance to 10 percent and run Walls again.")
    assert t["state"] == "done" and t["refused"] == [], t
    desk = [x for x in CE.records(env["orch"]) if "desk" in x]
    assert desk[0]["rc"] == 0, desk[0]
    out = desk[0]["out"].splitlines()
    assert out[0] == ("RECORDED: a card \"Set Walls' tolerance to 10 %\": Sets the tolerance on the Walls card: 5 to 10 %. Walls goes "
                      "out of date. Nothing runs until Run is pressed.")
    assert out[1].startswith("RECORDED: a card \"Run Walls again\"")
    assert out[2].startswith("2 card(s) under your reply when your turn has ended. NOTHING is changed until the architect presses Apply")
    assert desk[1]["rc"] == 2 and desk[1]["out"].startswith("REFUSED: building: storeys must be a whole number from 1 to 5"), desk[1]
    cards = [c for c in t["cards"] if c["type"] == "change"]
    assert [(c["id"], c["command"]["do"], c["state"], c["outcome"]) for c in cards] == [(1, "step_setting", "open", None), (2, "run", "open", None)]
    assert cards[0]["title"] == "Set Walls' tolerance to 10 %" and cards[0]["command"] == {"do": "step_setting", "step": "walls", "tolerance": 10}
    assert cards[1]["command"] == {"do": "run", "from": "walls"} and "do" not in cards[1]
    assert "started" not in cards[0]
    ob = p / "orchestrator" / "outbox"
    assert not list(ob.glob("change-*.json")) and len(list((ob / "done").glob("change-*.json"))) == 1
    # nothing of the project changed by posting
    assert (PL.read(p)["settings"], json.loads((p / "project.json").read_text(encoding="utf-8"))["building"]) == before
    assert CH.load_state(p)["change_seq"] == 2
    # the next cards of the project get the next ids
    env["mp"].delenv("FAKE_CHANGE_BAD")
    env["mp"].setenv("FAKE_CHANGE", json.dumps({"changes": [{"do": "building", "storeys": 4}]}))
    t2 = turn(p, "Set the storeys to 4.")
    assert [c["id"] for c in t2["cards"] if c["type"] == "change"] == [3]
    # a file is left in the outbox while its turn runs (taken only when it has ended), checked again when taken, and
    # a file of a turn that did not end as done offers nothing
    st = CH.load_state(p)
    last = st["turns"][-1]
    PJ.write_json(DK.outbox_dir(p) / "change-w.json", {"changes": [{"do": "run", "steps": "due"}]})
    old = os.path.getmtime(DK.outbox_dir(p) / "change-w.json") - 60
    os.utime(DK.outbox_dir(p) / "change-w.json", (old, old))
    assert not CH._ingest(p, st) and (DK.outbox_dir(p) / "change-w.json").is_file()
    (DK.outbox_dir(p) / "change-w.json").unlink()
    PJ.write_json(DK.outbox_dir(p) / "change-x.json", {"changes": [{"do": "lock", "apartments": ["F9-99"], "locked": True}]})
    assert CH._ingest(p, st, final=True)
    assert last["refused"][-1]["file"] == "change-x.json" and "F9-99" in last["refused"][-1]["problems"][0]
    PJ.write_json(DK.outbox_dir(p) / "change-y.json", {"changes": [{"do": "run", "steps": "due"}]})
    last["state"] = "stopped"
    assert CH._ingest(p, st, final=True)
    assert "was stopped before the change cards were posted" in last["refused"][-1]["problems"][0]
    assert [c["id"] for c in last["cards"] if c["type"] == "change"] == [3] and st["change_seq"] == 3


def test_a_card_is_applied_once_and_its_state_is_kept(env):
    p = env["p"]
    env["use"]("change")
    env["mp"].setenv("FAKE_CHANGE", json.dumps({"changes": CHANGES["changes"] + [{"do": "building", "storeys": 4},
                                                                                {"do": "lock", "apartments": ["F1-02"], "locked": True}]}))
    turn(p, "Do it all.")

    def cards():
        return {c["id"]: c for c in ok("chat_state", {"folder": str(p)})["turns"][-1]["cards"] if c["type"] == "change"}
    assert [c["state"] for c in cards().values()] == ["open"] * 4
    # Apply: the page asks to start, runs the change with its own control, and says what happened
    r = act(p, 1, "start")
    assert r["started"] is True and r["card"]["state"] == "applying" and "started" not in r["card"]
    assert "is being applied" in refused(p, 1, "start"), "a second click (or a second tab) does not start it again"
    assert "is being applied" in refused(p, 1, "dismiss")
    r = act(p, 1, "applied", "Walls' tolerance is 10 %.\nNothing ran.")
    assert r["card"]["state"] == "applied" and r["card"]["outcome"] == "Walls' tolerance is 10 %. Nothing ran." and r["card"]["at"]
    assert "started" not in r
    # applied: never again, whatever is asked
    for what in ("start", "applied", "failed", "dismiss"):
        assert "was applied already" in refused(p, 1, what), what
    assert cards()[1]["state"] == "applied" and cards()[1]["outcome"] == "Walls' tolerance is 10 %. Nothing ran."
    # the state is stored with the turn: a reload (the file read again) shows it
    kept = next(c for t in CH.load_state(p)["turns"] for c in t.get("cards") or [] if c.get("type") == "change" and c["id"] == 1)
    assert kept["state"] == "applied"
    # Not now: put aside, and it cannot be started any more
    r = act(p, 2, "dismiss")
    assert r["card"]["state"] == "dismissed" and r["card"]["outcome"] is None
    assert "was put aside" in refused(p, 2, "start") and "was put aside" in refused(p, 2, "applied", "x")
    # a card that did not apply says why and can be tried again
    assert act(p, 3, "start")["started"] is True
    r = act(p, 3, "failed", "the building cannot be changed now")
    assert r["card"]["state"] == "failed" and r["card"]["outcome"] == "the building cannot be changed now"
    assert act(p, 3, "start")["started"] is True, "Try again"
    assert act(p, 3, "applied", "Building B2 started, a copy of B1.")["card"]["state"] == "applied"
    # the outcome only follows a start; an unknown step and an unknown card are refused
    assert "is not being applied" in refused(p, 4, "applied", "x") and "is not being applied" in refused(p, 4, "failed", "x")
    assert "unknown step 'undo'" in refused(p, 4, "undo") and "no change card 99" in refused(p, 99, "start")
    # the project changed since the card was posted: the start is checked again, the card fails with the reason
    LK.set_locks(p, "S1", {"F1-02": True})
    r = act(p, 4, "start")
    assert r["started"] is False and r["card"]["state"] == "failed" and "F1-02 is locked already" in r["card"]["outcome"]
    # the agent reads the clicks in its next turn
    env["use"]("reply")
    t = turn(p, "And now?")
    prompt = (p / "chat" / "logs" / f"turn-{t['n']}.prompt.md").read_text(encoding="utf-8")
    assert "The architect applied the card \"Set Walls' tolerance to 10 %\": Walls' tolerance is 10 %. Nothing ran." in prompt
    assert "The architect put the card \"Run Walls again\" aside (Not now); nothing was changed." in prompt
    assert "The architect applied the card \"Set the storeys to 4\": Building B2 started, a copy of B1." in prompt
    assert "The architect pressed the card \"Lock F1-02\", but it could not be applied: lock: F1-02 is locked already." in prompt
    # named once: the turn after it has nothing new
    t = turn(p, "Thanks.")
    assert "The architect applied the card" not in (p / "chat" / "logs" / f"turn-{t['n']}.prompt.md").read_text(encoding="utf-8")


def test_the_states_follow_one_rule():
    c = {"title": "T", "state": "open"}
    assert CC.state_of(c) == "open" and CC.state_of({}) == "open" and CC.state_of({"state": "strange"}) == "open"
    assert CC.act_state(c, "start", now=1000.0) is None and c["state"] == "applying" and c["started"] == 1000.0
    assert CC.state_of(c, now=1000.0 + CC.APPLYING_S - 1) == "applying"
    # the page was closed before it said what happened: after a while the card reads as failed and can be tried again
    late = 1000.0 + CC.APPLYING_S + 1
    assert CC.state_of(c, now=late) == "failed" and "did not say what happened" in CC.outcome_of(c, now=late)
    assert CC.act_state(dict(c), "start", now=late) is None
    assert "is being applied" in CC.act_state(dict(c), "start", now=1001.0)
    assert CC.act_state(c, "applied", "  Done   here.  ", now=1001.0) is None
    assert c["state"] == "applied" and c["outcome"] == "Done here." and "started" not in c
    assert CC.event_of(c) == "The architect applied the card \"T\": Done here."
    assert CC.event_of({"title": "T", "state": "open"}) is None and CC.event_of({"title": "T", "state": "applying"}) is None
    long = {"title": "T", "state": "applying", "started": 1.0}
    CC.act_state(long, "failed", "x" * 900, now=2.0)
    assert len(long["outcome"]) == CC.MAX_WORDS
    assert CC.view({"id": 1, "state": "applying", "started": 0.0, "outcome": None})["state"] == "failed"


# ------------------------------------------------------------------------------------- what the agent reads --

def test_the_agent_reads_what_a_card_can_name(env):
    p = env["p"]
    screen = {"view": "plan", "plans": {"count": 35, "in_use": 3}, "steps": {"floor": "done", "apartments": "gaps", "walls": "stale"},
              "interiors": {"apartment": "F1-02", "designs": [{"id": "J4/F1-02/A", "in_use": True}, {"id": "J4/F1-02/B"}, {"id": 7}, "x"]}}
    s = UC.clean_screen(screen)
    assert s["plans"] == {"count": 35, "in_use": 3} and s["steps"] == screen["steps"]
    assert s["interiors"] == {"apartment": "F1-02", "designs": [{"id": "J4/F1-02/A", "in_use": True}, {"id": "J4/F1-02/B", "in_use": False}]}
    lines = UC.screen_lines(s)
    assert lines[1:] == ["Steps: Floor up to date, Apartments made, with gaps, Walls out of date.",
                         "Floor plans the Options panel lists: 35 generated, best first; rank 3 is in use.",
                         "Interiors the Options panel lists for F1-02: J4/F1-02/A (in use), J4/F1-02/B."], lines
    # a part of an unexpected form is dropped, not passed on
    s = UC.clean_screen({"view": "plan", "plans": {"count": -1}, "steps": {"floor": "done"}, "interiors": {"apartment": "F1-02", "designs": []}})
    assert s == {"view": "plan"}
    assert UC.clean_screen({"view": "plan", "plans": {"count": 4, "in_use": 9}})["plans"] == {"count": 4, "in_use": None}
    assert UC.screen_lines({"plans": {"count": 4, "in_use": None}})[-1] == (
        "Floor plans the Options panel lists: 4 generated, best first; none of them is in use.")
    # the page's word on the floor plans is what a rank is checked against
    assert "from 1 to 35" in bad(p, {"do": "floor_plan", "rank": 36}, s | {"plans": {"count": 35, "in_use": 3}})
    # view/project.md ends with the steps' settings as they are
    PL.write(p, settings={"apartments": {"sources": ["archive", "generated"], "place": "unlocked", "generator": {"tries": 8, "collect": 2}},
                          "walls": {"tolerance": 12}})
    VW.write(p)
    text = (p / "orchestrator" / "view" / "project.md").read_text(encoding="utf-8")
    tail = text[text.index("## The steps' settings"):].splitlines()
    assert tail[2] == ("- Apartments, sources: Archive as drawn on (`archive`), Archive stretched to the outline off (`stretched`), "
                       "This project's designs off (`project`), Layout Generator on (`generated`).")
    assert tail[3] == ("- Apartments, the Layout Generator's numbers: most tries per apartment 8, layouts to collect 2; "
                       "\"Also redo apartments that are not locked\" is on.")
    assert tail[4] == "- Walls, tolerance: 12 %."
    assert tail[5] == "- Floor: \"Same plan on every floor\" is off; no generated floor plans are kept yet."
    assert "Floors: 3; apartments per core: 4; corridor width: 1.5 m." in text and "Mix: 1-room 30 %" in text


def test_the_desk_tool_and_the_rules_name_the_verb():
    assert "studio.py change <file.json>" in DK.__doc__ and "| change <file.json>" in DK.WRAPPER
    rules = CH.RULES.read_text(encoding="utf-8")
    assert "## Changes of the project (cards the architect presses)" in rules
    assert "python ../desk-tools/studio.py change notes/<file>.json" in rules
    assert "NOTHING changes until the architect presses Apply" in rules
    assert "Never say that something was changed, started or switched: say that you have put a card" in rules
    assert "`change` combines with `ui`" in rules
    assert "Use the card when the architect asked to be asked first" in rules and "A plain \"switch X off\" you still do yourself" in rules
    for w in CC.COMMANDS + CC.SOURCES + ("storeys", "per_core", "corridor", "mix", "rank", "tries", "collect", "redo_unlocked",
                                        "tolerance", "stop_after"):
        assert f"`{w}`" in rules or f'"{w}"' in rules, w
    assert "—" not in rules and "—" not in (CC.__doc__ or "")
    assert f"1 to {CC.STOREYS_MAX}" in rules and f"1 to {CC.PER_CORE_MAX}" in rules and f"0 to {PL.TOLERANCE_MAX}" in rules


def test_the_agents_command_line_stays_short_whatever_the_rules_hold():
    """Found in the live test of round 2: with the rules as an argument the command line passed the 32767 characters
    Windows takes and no turn started. The rules go as a file."""
    import subprocess
    from stc.floorplan import agents as AG
    doc = json.loads((Path(CH.__file__).resolve().parent / "orchestrator_agents.json").read_text(encoding="utf-8"))
    ad = dict(doc["agents"]["claude-code"], name="claude-code", executable="")
    rules = CH.RULES.read_text(encoding="utf-8")
    cmd = AG.argv(ad, model="opus", prompt="x" * 6000, prompt_file=Path("C:/p/chat/rules.md"), run_dir=".", last_message="l.md",
                  role="orchestrator")
    cmd = [a.replace("{rules}", rules).replace("{brief_dir}", "C:/p/brief") for a in cmd]
    assert len(subprocess.list2cmdline(cmd)) < 12000, len(subprocess.list2cmdline(cmd))
    assert not any(rules[:200] in a for a in cmd)
