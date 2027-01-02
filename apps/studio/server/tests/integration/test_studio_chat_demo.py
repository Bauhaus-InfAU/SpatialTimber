"""The chat's repairs and its view commands (the chat demonstration, rounds 0 and 1).

Round 0: the agent's `python` is the server's own interpreter whatever the server's `PATH` (`owncode.python_first`,
`own_python_on_path`); a turn's cost is its own, with the conversation's total kept; the server's own files in `brief/`
are not undone by a turn and not listed; no archive offer for a job that only adapts designs; an `analytics` proposal
without apartments takes every apartment with a design in use (refused in words when that is more than a job takes); a comment's place names its
point in the apartment's own metres and the nearest wall of its room.

Round 1 (`uicmd.py`, the desk verb `ui`): the closed list of view commands checked against the project and what the page
said it shows, their words, the turn card `{type: "ui", id, commands}` taken when the turn has ended as done, its id
counted per project, the prompt's "Screen" lines.

Only fake agents are started (`studio_fakes/fake_orchestrator_demo.py`, the fake job agent). No real agent is called.
"""
from __future__ import annotations

import json
import os
import shutil
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import chat as CH
from stc_studio import design_offer as DO
from stc_studio import desk as DK
from stc_studio import jobs as J
from stc_studio import owncode as OC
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
SCREEN = {"view": "plan", "floor": 1, "floors": 2, "zoom": "rooms", "panels": {"brief": True, "options": False, "performance": True, "chat": True},
          "options": "table", "measure": "daylight-depth", "range": [0.5, 0.8],
          "measures": [{"id": "daylight-depth", "name": "Daylight", "lo": 0.2, "hi": 1, "unit": "share from 0 to 1"},
                       {"id": "shafts", "name": "Shafts"}]}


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
    for b in ("which", "ui", "server", "reply"):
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
    yield {"p": p, "tmp": tmp_path, "orch": tmp_path / "orch.jsonl", "use": lambda name: monkeypatch.setenv("STC_STUDIO_ORCHESTRATOR_AGENT", name),
           "mp": monkeypatch}
    q.close()


def run_design(p, apt: str) -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(apartments=[apt], review=False))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    assert R.run_job(J.job_dir(p, jid))["state"] == "done"
    ok("accept", {"folder": str(p), "proposals": [f"{jid}/{apt}/A"]})
    return jid


def turn(p, text="Hello.", context=None) -> dict:
    ok("chat_send", {"folder": str(p), "text": text, "context": context})
    return CE.wait_turn(p)["turns"][-1]


# ------------------------------------------------------------------------------------- repair 1: python on the path --

def test_python_first_puts_the_interpreters_folder_first():
    d = str(Path(sys.executable).parent)
    env = OC.python_first({"PATH": os.pathsep.join(["C:\\somewhere", d, "C:\\else"]), "X": "1"})
    assert env["PATH"].split(os.pathsep) == [d, "C:\\somewhere", "C:\\else"] and env["X"] == "1"
    assert OC.python_first({})["PATH"] == d
    assert OC.python_first({"Path": "a"}, folder="b") == {"Path": os.pathsep.join(["b", "a"])}
    was = os.environ.get("PATH")
    with OC.own_python_on_path():
        assert os.environ["PATH"].split(os.pathsep)[0] == d
    assert os.environ.get("PATH") == was


def test_the_agent_finds_the_servers_python_whatever_the_servers_path(env):
    p = env["p"]
    bare = os.path.join(os.environ.get("SystemRoot", "C:\\Windows"), "System32") if os.name == "nt" else "/nowhere"
    env["mp"].setenv("PATH", bare)
    assert shutil.which("python") is None, "the test's own PATH must hold no python"
    env["use"]("which")
    t = turn(p)
    assert t["state"] == "done", t
    got = next(x for x in CE.records(env["orch"]) if "which" in x)
    assert got["which"] and Path(got["which"]).resolve().parent == Path(sys.executable).resolve().parent, got
    assert got["path"].split(os.pathsep) == [str(Path(sys.executable).parent), bare]
    assert os.environ["PATH"] == bare, "the server's own PATH is put back"


def test_the_job_runner_and_the_fast_designer_get_the_servers_python_first():
    src = Path(Q.__file__).parent
    assert "OC.python_first(OC.first_on_path(" in (src / "queue.py").read_text(encoding="utf-8")
    assert "OC.python_first(OC.first_on_path(" in (src / "fastdesign.py").read_text(encoding="utf-8")
    assert "with OC.own_python_on_path():" in (src / "runner.py").read_text(encoding="utf-8")


# ----------------------------------------------------------------------------------------- repair 2: a turn's cost --

def test_a_turns_cost_is_its_own_and_the_total_is_kept(env):
    p = env["p"]
    for total in ("0.10", "0.25", "0.25"):
        env["mp"].setenv("FAKE_COST", total)
        turn(p)
    ok("chat_new", {"folder": str(p)})
    env["mp"].setenv("FAKE_COST", "0.07")
    turn(p)
    ts = [t for t in ok("chat_state", {"folder": str(p)})["turns"] if t.get("user")]
    assert [t["cost_usd"] for t in ts] == [0.1, 0.15, 0.0, 0.07], [(t["cost_usd"], t["cost_total_usd"]) for t in ts]
    assert [t["cost_total_usd"] for t in ts] == [0.1, 0.25, 0.25, 0.07]


def test_own_cost_reads_turns_recorded_before_the_rule():
    st = {"turns": [{"n": 1, "session": "a", "cost_usd": 0.17}, {"n": 2, "session": "a", "cost_usd": 0.23},
                    {"n": 3, "state": "new-conversation"}, {"n": 4, "session": "b", "cost_total_usd": 0.5, "cost_usd": 0.5},
                    {"n": 5, "session": "b", "state": "failed", "cost_usd": None}, {"n": 6, "session": "b"}]}
    assert CH.own_cost(st, st["turns"][1], 0.23) == 0.06          # the turn before holds its total as cost_usd
    assert CH.own_cost(st, st["turns"][0], 0.17) == 0.17          # a conversation's first turn
    assert CH.own_cost(st, st["turns"][5], 0.8) == 0.3            # past a failed turn without a cost, within the conversation
    assert CH.own_cost(st, st["turns"][3], 0.5) == 0.5            # a new conversation starts at its own total
    assert CH.own_cost(st, st["turns"][5], 0.2) == 0.2            # a total that did not grow is the turn's own
    assert CH.own_cost(st, st["turns"][5], None) is None


# ------------------------------------------------------------------------- repair 3: the server's files in brief/ --

def test_the_servers_files_in_the_brief_are_not_undone_and_not_listed(env):
    p = env["p"]
    b = p / "brief"
    PJ.write_json(b / "criteria_state.json", {"format": "stc-studio-criteria-state@1", "stamp": "old-stamp"})
    PJ.write_json(b / "checks.json", {"format": "stc-studio-criteria-checks@1", "checks": {}})
    env["use"]("server")
    t = turn(p)
    assert t["state"] == "done" and t["restored"] == [], t["restored"]
    assert PJ.read_json(b / "criteria_state.json")["stamp"] == "new-stamp", "a real stamp written during the turn stays"
    assert PJ.read_json(b / "checks.json")["checks"] == {"L1": {}}
    # a deleted one is put back, and listed
    env["mp"].setenv("FAKE_DELETE", "1")
    t = turn(p)
    assert t["restored"] == [{"path": "brief/checks.json", "what": "put back"}], t["restored"]
    assert PJ.read_json(b / "checks.json")["checks"] == {"L1": {}}


# ------------------------------------------------------------------------------- repair 4: the archive's offer --

def test_no_archive_offer_for_a_job_that_only_adapts(env):
    assert DO.wanted({"kind": "design", "apartments": [{"id": "F1-01", "start": "new"}]})
    assert DO.wanted({"kind": "design", "apartments": [{"id": "F1-01"}]})
    assert DO.wanted({"kind": "design", "apartments": [{"id": "F1-01", "start": "differ"}]})
    assert DO.wanted({"kind": "design", "apartments": [{"id": "F1-01", "start": "accepted"}, {"id": "F1-02", "start": "new"}]})
    assert not DO.wanted({"kind": "design", "apartments": [{"id": "F1-01", "start": "accepted"}]})
    assert not DO.wanted({"kind": "design", "apartments": [{"id": "F1-01", "start": "J7/F1-01/A"}]})
    assert not DO.wanted({"kind": "design", "walls": True, "apartments": [{"id": "F1-01", "start": "new"}]})
    assert not DO.wanted({"kind": "analytics", "apartments": [{"id": "F1-01", "start": "new"}]})
    # through the chat's ingest: a proposal that adapts the accepted design gets no offer card, one that designs anew does
    p = env["p"]
    env["mp"].setenv("STC_STUDIO_ARCHIVE_FIRST", "1")
    asked = []
    env["mp"].setattr(DO, "collect", lambda p, sid, apts: asked.append(list(apts)) or {})
    run_design(p, "F1-02")
    t = {"n": 1, "user": "Add a loggia to F1-02.", "cards": []}
    doc, probs = J.validate_proposal(p, JP.proposal(apartments=[{"id": "F1-02", "start": "accepted"}], review=False))
    assert probs == []
    CH._offer(p, J.add_proposal(p, doc, 1), t)
    assert t["cards"] == [] and asked == []
    doc, probs = J.validate_proposal(p, JP.proposal(apartments=[{"id": "F1-02", "start": "accepted"}, "F1-03"], review=False))
    assert probs == []
    jid = J.add_proposal(p, doc, 1)
    t["user"] = "Design F1-02 and F1-03."             # a wish in the message would go to the design agent (wish_words)
    CH._offer(p, jid, t)
    assert t["cards"] == [{"type": "options", "id": DO.card_id(jid)}]
    th = DO._THREADS.get((str(p), jid))
    if th is not None:
        th.join(30)
    assert asked == [["F1-03"]], "the look asks only for the apartments designed anew"


# ----------------------------------------------------------------------- repair 5: analytics without apartments --

def test_an_analytics_proposal_without_apartments_takes_the_designs_in_use(env):
    p = env["p"]
    doc, probs = J.validate_proposal(p, JP.proposal(kind="analytics"))
    assert probs == [] and doc["apartments"] == [], "no design in use yet: as before (a job that only writes a tool takes none)"
    run_design(p, "F1-02")
    run_design(p, "F1-03")
    doc, probs = J.validate_proposal(p, JP.proposal(kind="analytics"))
    assert probs == [] and [a["id"] for a in doc["apartments"]] == ["F1-02", "F1-03"], (doc, probs)
    doc, probs = J.validate_proposal(p, JP.proposal(kind="analytics", apartments=["F1-03"]))
    assert probs == [] and [a["id"] for a in doc["apartments"]] == ["F1-03"]
    env["mp"].setattr(J, "MAX_APTS", 1)
    _doc, probs = J.validate_proposal(p, JP.proposal(kind="analytics"))
    assert any("would take all 2 apartments with a design in use" in x and "name the apartments or the floors" in x for x in probs), probs


# ------------------------------------------------------------------------ repair 6: a comment's point and wall --

def test_a_comments_place_names_its_point_and_the_nearest_wall(env):
    from shapely.geometry import Point
    from stc_studio import sketch as SK
    p = env["p"]
    jid = run_design(p, "F1-02")
    design = f"{jid}/F1-02/A"
    rooms = [(r, SK._poly(r["rings"])) for r in SK.design_rooms(p, design)]
    assert len(rooms) >= 2
    a_room, a_poly = rooms[0]
    b_room, b_poly = next((r, g) for r, g in rooms[1:] if g.intersection(a_poly).length > 0.5)
    mid = a_poly.intersection(b_poly).interpolate(0.5, normalized=True)
    # a point in room A, 0.3 m from the middle of the wall it shares with room B
    inside = next(Point(mid.x + dx, mid.y + dy) for dx, dy in ((0.3, 0), (-0.3, 0), (0, 0.3), (0, -0.3)) if a_poly.contains(Point(mid.x + dx, mid.y + dy)))
    anchor = {"x": inside.x, "y": inside.y, "floor": 0, "apartment": "F1-02", "room": {"key": a_room["key"], "name": a_room["name"]}, "design": design}
    cm = ok("comment_add", {"folder": str(p), "text": "move this wall", "anchor": anchor})["comment"]
    line = VW.comment_line(cm, p)
    brief = PJ.apartment_brief(p, "S1", "F1-02")
    lx, ly = SK.to_local(brief, [[[inside.x, inside.y]]])[0][0]
    assert line == (f"Comment {cm['id']} at F1-02 {a_room['name']} (design {design}), at ({lx * 0.625:.1f}, {ly * 0.625:.1f}) m in the "
                    f"apartment's own frame, nearest {VW.side_between(a_room, b_room)}: \"move this wall\"."), line
    assert VW.side_between({"name": "Bathroom", "type": "Bathroom"}, {"name": "Hall", "type": "Corridor"}) == "the wall between Bathroom and Hall"
    assert (VW.side_between({"name": "Living room", "type": "Living room"}, {"name": "Open kitchen", "type": "Open kitchen"})
            == "the open side between Living room and Open kitchen")
    assert (VW.side_between({"name": "Open kitchen", "type": "Open kitchen"}, {"name": "Bathroom", "type": "Bathroom"})
            == "the wall between Open kitchen and Bathroom")
    assert VW.comment_line(cm) == f"Comment {cm['id']} at F1-02 {a_room['name']} (design {design}): \"move this wall\"."
    # the prompt of a turn carries it
    t = turn(p, "Please act on my comment.", {"comments": [cm["id"]]})
    prompt = (p / "chat" / "logs" / f"turn-{t['n']}.prompt.md").read_text(encoding="utf-8")
    assert f"nearest {VW.side_between(a_room, b_room)}" in prompt
    # a wall on the apartment's edge: the facade, a neighbour, the corridor or the core, never another room
    unit = SK.units_of(p, "S1", 0)["F1-02"]
    kinds = set()
    for r, g in rooms:
        ring = list(g.exterior.coords)
        for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
            m = Point((x1 + x2) / 2, (y1 + y2) / 2)
            if unit.exterior.distance(m) > 1e-6 or ((x2 - x1) ** 2 + (y2 - y1) ** 2) ** 0.5 < 1.0:
                continue
            q = next((Point(m.x + dx, m.y + dy) for dx, dy in ((0.2, 0), (-0.2, 0), (0, 0.2), (0, -0.2)) if g.contains(Point(m.x + dx, m.y + dy))), None)
            if q is None:
                continue
            w = VW.nearest_wall(p, "S1", "F1-02", design, {"x": q.x, "y": q.y, "floor": 0, "room": {"key": r["key"]}})
            assert w and " between " not in w and w.startswith(f"the {r['name']}'s "), w
            kinds.add(w[len(f"the {r['name']}'s "):].split(" F")[0])
    assert kinds and kinds <= {"facade wall", "outer wall", "wall to", "wall to the corridor", "wall to the core"}, kinds
    # a comment on no apartment: the words as before
    c2 = ok("comment_add", {"folder": str(p), "text": "here", "anchor": {"x": 1.0, "y": 1.0, "floor": 0}})["comment"]
    assert VW.comment_line(c2, p) == f"Comment {c2['id']} at floor 1 at (1.0, 1.0) m: \"here\"."


# --------------------------------------------------------------------------------------- round 1: the view commands --

def test_the_closed_list_is_checked_and_worded(env):
    from stc_studio import sketch as SK
    p = env["p"]
    jid = run_design(p, "F1-02")
    design = f"{jid}/F1-02/A"
    room = SK.design_rooms(p, design)[0]
    good = {"commands": [{"do": "view", "to": "3d"}, {"do": "floor", "to": "all"}, {"do": "zoom", "to": "furniture"},
                         {"do": "select", "apartments": ["F1-02", "F1-03"]},
                         {"do": "select", "apartment": "F1-02", "room": str(room["name"]).upper()},
                         {"do": "select", "none": True},
                         {"do": "panel", "panel": "brief", "open": True, "section": "criteria"},
                         {"do": "panel", "panel": "performance", "open": False},
                         {"do": "performance", "measure": "daylight-depth", "on": True, "range": [0.5, 0.8]},
                         {"do": "performance", "on": False}, {"do": "options", "show": "table"}]}
    cmds, probs = UC.check(p, good, UC.clean_screen(SCREEN))
    assert probs == [], probs
    assert [c["words"] for c in cmds] == [
        "Switched to 3D", "Showing all floors", "Zoomed to the furniture level", "Selected F1-02 and F1-03",
        f"Selected the {room['name']} of F1-02", "Cleared the selection", "Opened the Design Brief at Criteria",
        "Closed the Performance panel", "Showing Daylight between 0.5 and 0.8", "No measure shown on the plan", "Options listed as a table"]
    assert cmds[4] == {"do": "select", "apartment": "F1-02", "room": {"key": room["key"], "name": room["name"]}, "design": design,
                       "words": f"Selected the {room['name']} of F1-02"}
    floors = UC._floors(p)

    def bad(c, screen=SCREEN):
        cmds, probs = UC.check(p, {"commands": [{"do": "view", "to": "plan"}, c]}, UC.clean_screen(screen))
        assert cmds == [] and len(probs) == 1, (cmds, probs)
        return probs[0]
    assert "unknown command 'storeys'" in bad({"do": "storeys", "to": 4}) and "never the project" in bad({"do": "criteria"})
    assert "view: to must be one of plan, 3d, variants" in bad({"do": "view", "to": "map"})
    assert f"floor: to must be a floor from 1 to {floors}" in bad({"do": "floor", "to": floors + 1})
    assert "floor: to must be" in bad({"do": "floor", "to": 0}) and "floor: to must be" in bad({"do": "floor", "to": True})
    assert "zoom: to must be one of fit, apartments, rooms, furniture" in bad({"do": "zoom", "to": "walls"})
    assert "not an apartment of subdivision S1: F9-99" in bad({"do": "select", "apartments": ["F1-02", "F9-99"]})
    assert "'F9-99' is not an apartment" in bad({"do": "select", "apartment": "F9-99", "room": "Hall"})
    assert "has no room 'Sauna'; its rooms: " in bad({"do": "select", "apartment": "F1-02", "room": "Sauna"})
    assert "F1-03 has no design in use" in bad({"do": "select", "apartment": "F1-03", "room": "Hall"})
    assert "give apartments" in bad({"do": "select"})
    assert "panel: panel must be one of brief, options, performance, chat" in bad({"do": "panel", "panel": "tasks", "open": True})
    assert "open must be true or false" in bad({"do": "panel", "panel": "brief"})
    assert "section is only for opening the brief" in bad({"do": "panel", "panel": "options", "open": True, "section": "criteria"})
    assert "section is only for opening the brief" in bad({"do": "panel", "panel": "brief", "open": True, "section": "goals"})
    assert "no measure 'sunshine'; the Performance panel can show: daylight-depth, shafts" in bad({"do": "performance", "measure": "sunshine"})
    assert "the page listed no measure" in bad({"do": "performance", "measure": "daylight-depth"}, screen={"view": "plan"})
    assert "range must be [low, high]" in bad({"do": "performance", "measure": "daylight-depth", "range": [0.8, 0.5]})
    assert "shafts has no values yet" in bad({"do": "performance", "measure": "shafts", "range": [0, 1]})
    assert "options: show must be one of tiles, table" in bad({"do": "options", "show": "cards"})
    assert UC.check(p, {"commands": []})[1] and UC.check(p, [])[1] and UC.check(p, {"commands": [{"do": "view", "to": "plan"}] * 13})[1]


def test_the_screen_of_a_message_is_cleaned_and_named_in_the_prompt(env):
    p = env["p"]
    dirty = dict(SCREEN, junk={"x": 1}, zoom="huge", measures=SCREEN["measures"] + [{"id": 7}, "x", {"id": "shafts", "name": "again"}],
                 panels={"brief": 1, "tasks": True})
    s = UC.clean_screen(dirty)
    assert "junk" not in s and "zoom" not in s and [m["id"] for m in s["measures"]] == ["daylight-depth", "shafts"]
    assert s["panels"] == {"brief": True, "options": False, "performance": False, "chat": False}
    assert UC.clean_screen(None) is None and UC.clean_screen({"view": "moon"}) is None
    assert UC.screen_lines(None) == []
    lines = UC.screen_lines(UC.clean_screen(SCREEN))
    assert lines == ["Screen: the plan, floor 1 of 2, zoom level rooms; open panels: Design Brief, Performance, chat; Options listed as a "
                     "table; Performance shows daylight-depth between 0.5 and 0.8.",
                     "Measures the Performance panel can show: daylight-depth \"Daylight\" (0.2 to 1 share from 0 to 1); shafts \"Shafts\" "
                     "(values not read yet). A measure without values here has them once the Performance "
                     "panel is open."], lines
    t = turn(p, "Switch to 3D.", {"ui": SCREEN})
    prompt = (p / "chat" / "logs" / f"turn-{t['n']}.prompt.md").read_text(encoding="utf-8").splitlines()
    counts = prompt[5]      # the Design Brief's counts as its panel shows them (`brief.counts_line`), after the screen
    assert prompt[2] == "Canvas: nothing selected." and prompt[3:5] == lines and counts.startswith("Design Brief, lines on as its panel counts them: ")
    assert prompt[6] == "The architect writes: Switch to 3D." and len(prompt) == 7
    assert t["context"]["ui"] == UC.clean_screen(SCREEN)
    # without the page's `ui` the prompt is as before
    t = turn(p, "Hello.")
    prompt = (p / "chat" / "logs" / f"turn-{t['n']}.prompt.md").read_text(encoding="utf-8").splitlines()
    assert len(prompt) == 5 and prompt[2] == "Canvas: nothing selected." and prompt[3] == counts


def test_a_message_sent_while_options_is_open_is_taken(env):
    """The Options panel's chips (part `options`, a part of the page only) go with a message; an unknown part is refused."""
    p = env["p"]
    chip = {"part": "options", "key": "list", "words": "The architect has Options open on the floor plans of this building."}
    t = turn(p, "Hello.", {"parts": [chip]})
    assert t["state"] == "done" and t["context"]["parts"] == [chip]
    prompt = (p / "chat" / "logs" / f"turn-{t['n']}.prompt.md").read_text(encoding="utf-8")
    assert "The architect has Options open on the floor plans of this building." in prompt
    with pytest.raises(CH.ChatError, match="the studio has no part 'no_such_part'"):
        CH.send(p, "Hello.", {"parts": [dict(chip, part="no_such_part")]})


def test_a_turn_posts_view_commands_and_the_card_is_taken_when_it_has_ended(env):
    p = env["p"]
    env["use"]("ui")
    env["mp"].setenv("FAKE_UI", json.dumps({"commands": [{"do": "view", "to": "3d"}, {"do": "performance", "measure": "daylight-depth", "on": True}]}))
    env["mp"].setenv("FAKE_UI_BAD", json.dumps({"commands": [{"do": "storeys", "to": 4}]}))
    t = turn(p, "Show me the daylight in 3D.", {"ui": SCREEN})
    assert t["state"] == "done" and t["refused"] == [], t
    desk = [x for x in CE.records(env["orch"]) if "desk" in x]
    assert desk[0]["rc"] == 0 and desk[0]["out"].startswith(
        "RECORDED: Switched to 3D; Showing Daylight on the plan (on the architect's screen when your turn has ended"), desk[0]
    assert desk[1]["rc"] == 2 and desk[1]["out"].startswith("REFUSED: unknown command 'storeys'"), desk[1]
    cards = [c for c in t["cards"] if c["type"] == "ui"]
    assert cards == [{"type": "ui", "id": 1, "commands": [{"do": "view", "to": "3d", "words": "Switched to 3D"},
                                                          {"do": "performance", "measure": "daylight-depth", "on": True, "name": "Daylight",
                                                           "words": "Showing Daylight on the plan"}]}], cards
    ob = p / "orchestrator" / "outbox"
    assert not list(ob.glob("ui-*.json")) and len(list((ob / "done").glob("ui-*.json"))) == 1
    # the next card of the project gets the next id
    env["mp"].delenv("FAKE_UI_BAD")
    env["mp"].setenv("FAKE_UI", json.dumps({"commands": [{"do": "zoom", "to": "fit"}]}))
    t2 = turn(p, "Fit it.", {"ui": SCREEN})
    assert [c["id"] for c in t2["cards"] if c["type"] == "ui"] == [2]
    assert CH.load_state(p)["ui_seq"] == 2
    # a file is left in the outbox while its turn runs (taken only when it has ended), checked again when taken, and
    # a file of a turn that did not end as done changes nothing
    st = CH.load_state(p)
    last = st["turns"][-1]
    PJ.write_json(DK.outbox_dir(p) / "ui-w.json", {"commands": [{"do": "view", "to": "plan"}]})
    old = os.path.getmtime(DK.outbox_dir(p) / "ui-w.json") - 60
    os.utime(DK.outbox_dir(p) / "ui-w.json", (old, old))
    assert not CH._ingest(p, st) and (DK.outbox_dir(p) / "ui-w.json").is_file()
    (DK.outbox_dir(p) / "ui-w.json").unlink()
    PJ.write_json(DK.outbox_dir(p) / "ui-x.json", {"commands": [{"do": "select", "apartments": ["F9-99"]}]})
    assert CH._ingest(p, st, final=True)
    assert last["refused"][-1]["file"] == "ui-x.json" and "F9-99" in last["refused"][-1]["problems"][0]
    PJ.write_json(DK.outbox_dir(p) / "ui-y.json", {"commands": [{"do": "view", "to": "plan"}]})
    last["state"] = "stopped"
    assert CH._ingest(p, st, final=True)
    assert "was stopped before the view was changed" in last["refused"][-1]["problems"][0]
    assert [c["id"] for c in last["cards"] if c["type"] == "ui"] == [2] and st["ui_seq"] == 2


def test_the_desk_tool_and_the_rules_name_the_verb():
    assert "studio.py ui <file.json>" in DK.__doc__ and "| ui <file.json>" in DK.WRAPPER
    rules = CH.RULES.read_text(encoding="utf-8")
    assert "## What the architect sees (the screen)" in rules and "python ../desk-tools/studio.py ui notes/<file>.json" in rules
    assert "never claim a change of the screen you did not post with `ui`" in rules
    for w in UC.COMMANDS + UC.VIEWS + UC.ZOOMS + UC.PANELS + UC.SECTIONS + UC.LOOKS:
        assert f"`{w}`" in rules or f'"{w}"' in rules, w
    assert "\u2014" not in rules
