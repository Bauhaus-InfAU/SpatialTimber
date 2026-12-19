"""The automatic windows and the windows on a loggia's walls (T018, H164; decisions AP66 to AP68;
WINDOWS.md section 9): the part `window_auto` and its route `windows_auto`, the rule on the golden file
(`apps/studio/web/tests/fixtures/windows/auto.json`: per room on floors 1 and 2 of the test project, every window it places
on the facade and passing W1's checks and raising none of W2's window flags; the loggia floor's back wall beside its door,
never on its side walls, behind the gable bracing or across the door), and on a project with designs accepted: the
windows follow a changed design, the architect's moved window is kept, their deleted one stays away (and is forgotten when its
wall is no longer there), `clear`, `off`, `on` and `place`, one window automatic again, a run undone and done again
through `windows_edit` with the inverse it keeps, the architect's window on a loggia's wall cut back by a door, the desk verb
`windows auto` and its ingest when the turn has ended, the refusals in words.

Projects lie in temporary folders; only fake agents and the archive stand-in are used; the clone's `archive/` is checked
unchanged.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
import stc_studio as SN
from stc_studio import chat as CH
from stc_studio import desk as DK
from stc_studio import jobs as J
from stc_studio import project as PJ
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import window_auto as WA
from stc_studio import window_flags as F
from stc_studio import windows as WN
from stc_studio import worker as W
from stc_studio import seams as SM

FAKES = Path(__file__).with_name("studio_fakes")
sys.path.insert(0, str(FAKES))
import archive_env as AE   # noqa: E402
import jobs_project as JP   # noqa: E402
import windows_auto_fixture as WAF   # noqa: E402
import windows_fixture as WF   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
WINDOW_KINDS = ("clash", "loggia", "gable", "wall", "door")


@pytest.fixture(scope="module", autouse=True)
def routes():
    before = AE.clone_archive_state()
    A.load_routes(ROOT)
    yield
    assert AE.clone_archive_state() == before, "the clone's archive/ changed"


def call(path, body=None, method="POST"):
    st, ctype, data = A.call_route(method, "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body=None):
    st, r = call(path, body)
    assert st == 200, r
    return r


def refused(path, body, words):
    st, r = call(path, body)
    assert st == 400, r
    assert words in r["error"], r["error"]


# --------------------------------------------------------------------------------------------- the golden file --

def test_the_part_is_loaded_with_its_route():
    assert "window_auto" in SN.PART_NAMES and SN.PARTS["window_auto"] == "1 routes", SN.PARTS.get("window_auto")
    assert SN.PARTS["windows"] == "2 routes"
    assert ("POST", "/api/studio/windows_auto") in SN.ROUTES


def test_the_golden_file_is_current():
    assert WAF.OUT.is_file(), f"missing {WAF.OUT}: write it with windows_auto_fixture.py"
    fx = json.loads(WAF.OUT.read_text(encoding="utf-8"))
    assert json.loads(json.dumps(WAF.build())) == fx, "the golden file is not what the server answers: write it again (windows_auto_fixture.py)"


def test_the_rule_per_room_on_the_test_projects_floors_1_and_2():
    """Per floor the windows placed and per habitable space its numbers; every window on the facade of the test project's
    building (W1's checks, all at once with the others) and raising none of W2's window flags."""
    fx = json.loads(WAF.OUT.read_text(encoding="utf-8"))
    day = json.loads(WAF.DAYLIGHT.read_text(encoding="utf-8"))
    tryout = WF.tryout_building()          # decision 2 of R4: the try-out floor keeps the old building
    contour = [[list(map(float, q)) for q in r] for r in day["contours"]]
    assert sorted(map(tuple, contour[0])) == sorted((float(q["x"]), float(q["y"])) for s in tryout["shapes"] if s["kind"] == "contour" for q in s["points"]), \
        "the daylight fixture's outline is the T2-core export's"
    t1, t2 = fx["tryout"]
    assert (len(t1["windows"]), len(t2["windows"])) == (14, 13)
    rooms = {(r["apartment"], r["room"]): r for t in fx["tryout"] for r in t["rooms"]}
    assert len(rooms) == 21
    assert sum(r["reached"] for r in rooms.values()) == 16
    assert rooms[("F1-07", "Living room")]["reached"] and rooms[("F2-07", "Living room")]["reached"], "lit through their walls to the loggia"
    assert rooms[("F1-04", "Living room")] == {"apartment": "F1-04", "room": "Living room", "floor_m2": 34.38, "need_m2": 4.3,
                                                "glass_m2": 3.38, "reached": False, "windows": 1,
                                                "why": "its outside walls take no more windows (1.25 m of wall between two)"}
    assert rooms[("F2-01", "Bedroom")]["windows"] == 0 and rooms[("F2-01", "Bedroom")]["why"].startswith("its outside walls leave no 1.25 m")
    assert rooms[("F1-04", "Bedroom")]["reached"] and rooms[("F1-04", "Bedroom")]["glass_m2"] >= rooms[("F1-04", "Bedroom")]["need_m2"]
    flags_fx = json.loads(WAF.FLAGS.read_text(encoding="utf-8"))
    loggia_wins = [(t["floor"], w["side"], w["line"], w["from"], w["to"], w["apartment"], w["placed"]["room"]) for t in fx["tryout"] for w in t["windows"] if w.get("apartment")]
    assert loggia_wins == [(1, "S", -12, 26, 28, "F1-07", "Living room"), (1, "S", -12, 30, 32, "F1-07", "Living room"),
                           (1, "E", 26, -15, -13, "F1-07", "Open kitchen"), (2, "N", -1, 30, 32, "F2-07", "Open kitchen"),
                           (2, "E", 30, -1, 1, "F2-07", "Living room"), (2, "E", 30, 4, 6, "F2-07", "Living room")], \
        "both 1.25 m stretches either side of F1-07's and F2-07's loggia doors, and the open kitchens' walls to the loggias (AP67)"
    for t in fx["tryout"]:
        apts = [a for a in day["apartments"] if a["id"].startswith(f"F{t['floor']}-")]
        ls = WN.loggia_sides({a["id"]: a["drawing"] for a in apts}, contour)
        ops = [dict({"op": "add", "auto": True}, **{k: w[k] for k in ("floor", "side", "line", "from", "to", "placed")},
                    **({"apartment": w["apartment"]} if w.get("apartment") else {})) for w in t["windows"]]
        r = WN.apply_ops(tryout, {"windows": [], "next": 1}, ops, "2026-10-28T10:00:00", "auto", {t["floor"]: ls})
        assert all(w["by"] == "auto" for w in r["windows"])
        for w in t["windows"]:
            assert w["to"] - w["from"] in WA.SIZES, w
        inp = {"windows": [{k: w.get(k) for k in ("id", "side", "line", "from", "to", "sill_m", "head_m", "apartment")} for w in r["windows"]],
               "sill": 0.9, "head": 2.25, "contour": contour, "gables": flags_fx["gables"][0]["bays"],
               "apartments": [{"id": a["id"], "rings": [g for r in a["drawing"]["rooms"] for g in r["rings"]], "plan": a["drawing"]} for a in apts]}
        bad = [f for f in F.flags(inp) if f["kind"] in WINDOW_KINDS]
        assert bad == [], bad
        # one window per space at least where a wall takes one, spaced 1.25 m and 0.625 m from the corners
        for w1 in t["windows"]:
            for w2 in t["windows"]:
                if w1 is not w2 and (w1["side"], w1["line"]) == (w2["side"], w2["line"]) and w1["from"] < w2["from"]:
                    assert w2["from"] - w1["to"] >= WA.GAP, (w1, w2)
            cm = WA.LOGGIA_CORNER if w1.get("apartment") else WA.CORNER
            assert w1["from"] - w1["placed"]["wall"][0] >= cm and w1["placed"]["wall"][1] - w1["to"] >= cm, w1


def test_the_rule_on_a_loggia_floor_back_wall_beside_the_door_never_the_side_walls_the_gable_or_the_door():
    fx = json.loads(WAF.OUT.read_text(encoding="utf-8"))
    lg = fx["loggia"]
    wins = lg["rule"]["windows"]
    back = [w for w in wins if w.get("apartment")]
    assert [(w["side"], w["line"], w["from"], w["to"], w["apartment"], w["placed"]["room"]) for w in back] == [("S", 3, 8, 10, "F1-01", "Living room"), ("S", 3, 13, 15, "F1-01", "Living room"), ("E", 8, 1, 3, "F1-01", "Living room")], \
        "left of the door its whole 1.25 m stretch from the loggia's corner to the jamb; right of it 2.5 m, one window centred; the west wall too"
    assert not any(w["side"] == "W" and w["line"] == 16 for w in wins), "never on the side wall to the core and the neighbour"
    assert not any(w["side"] == "W" and w["line"] == 0 and w["from"] < 5 for w in wins), "never behind the gable bracing"
    sides = {(s["side"], s["line"], s["pos"]): s for s in lg["sides"]}
    for w in back:
        assert all(sides[(w["side"], w["line"], k)]["kind"] == "back" for k in range(w["from"], w["to"])), "never across the door"
    ls = {(s["side"], s["line"], s["pos"]): {k: s[k] for k in ("apartment", "kind", "room", "other")} for s in lg["sides"]}
    ops = [dict({"op": "add", "auto": True}, **{k: w[k] for k in ("floor", "side", "line", "from", "to", "placed")},
                **({"apartment": w["apartment"]} if w.get("apartment") else {})) for w in wins]
    r = WN.apply_ops(lg["floor"]["building"], {"windows": [], "next": 1}, ops, "2026-10-28T10:00:00", "auto", {1: ls})
    assert len(r["windows"]) == len(wins)
    rooms = {r["room"]: r for r in lg["rule"]["rooms"]}
    assert all(x["reached"] for x in rooms.values()), rooms
    assert rooms["Living room"]["windows"] == 5


def test_spread_and_the_sizes():
    assert WA._configs(2) == [(1, 2)]
    assert WA._configs(6)[:4] == [(1, 2), (1, 3), (1, 4), (2, 2)]
    assert WA.spread(0, 6, 1, 2) == [(2, 4)], "one window centred"
    assert WA.spread(0, 12, 2, 2) == [(2, 4), (8, 10)], "two spread evenly"
    assert WA.spread(0, 6, 2, 2) == [(0, 2), (4, 6)], "packed 1.25 m apart where the shares leave less"
    assert WA.spread(3, 8, 1, 3) == [(4, 7)]


def test_inverse_ops_undo_a_run_exactly():
    b = WAF.loggia_floor()["building"]
    wd = {"windows": [{"id": "W1", "floor": 1, "side": "S", "line": 0, "from": 2, "to": 4, "sill_m": None, "head_m": None, "by": "auto",
                       "placed": {"wall": [0, 8], "span": [2, 4], "room": "Living room"}, "at": ""}],
          "next": 2, "auto": {"off": [], "deleted": [{"floor": 1, "side": "N", "line": 16, "apartment": None, "wall": [0, 8], "span": [3, 5]}]}}
    ops = [{"op": "switch", "floor": 1, "on": False}, {"op": "remove", "id": "W1", "auto": True},
           {"op": "deleted", "floor": 1, "side": "N", "line": 16, "apartment": None, "wall": [0, 8], "span": [3, 5], "on": False},
           {"op": "add", "id": "W2", "floor": 1, "side": "S", "line": 0, "from": 3, "to": 5, "sill_m": None, "head_m": None, "auto": True,
            "placed": {"wall": [0, 8], "span": [3, 5], "room": "Living room"}}]
    r = WN.apply_ops(b, wd, ops, "t", "auto")
    assert r["auto"]["off"] == [1] and r["auto"]["deleted"] == []
    inv = WA.inverse_ops(wd, ops)
    back = WN.apply_ops(b, dict(wd, windows=r["windows"], next=r["next"], auto=r["auto"]), inv, "t", "architect")
    strip = lambda ws: [{k: v for k, v in w.items() if k != "at"} for w in ws]   # noqa: E731
    assert strip(back["windows"]) == strip(wd["windows"]) and back["auto"]["off"] == [] and back["auto"]["deleted"] == wd["auto"]["deleted"]


# ---------------------------------------------------------------------------------- on a project with designs --

@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(AE.write_agents(tmp_path)))
    monkeypatch.delenv(SM.PREVIEW_ENV, raising=False)
    monkeypatch.delenv(SM.PREVIEW_OF_ENV, raising=False)
    monkeypatch.setenv("STC_STUDIO_WORKER", "inline")
    W.clear()
    home = tmp_path / "home"
    AE.install(monkeypatch, home)
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    p = JP.make_project(tmp_path / "p1", AE.option(0, "S1"))
    # the building as the page's inputs (the T2-core export's outline and cores), version B1, fixed by S1
    doc = json.loads((p / "project.json").read_text(encoding="utf-8"))
    doc.pop("building", None)
    doc.pop("building_locked", None)
    doc["buildings"] = [{"id": "B1", "created": "2026-10-18T10:00:00", "from": None, "building": WF.buildings()[0]["building"]}]
    doc["subdivisions"][0]["building"] = "B1"
    PJ.write_json(p / "project.json", doc)
    CH.install(p)
    monkeypatch.chdir(p / "orchestrator")
    yield {"p": p, "home": home, "tmp": tmp_path, "mp": monkeypatch}
    W.wait(timeout=30)
    W.clear()
    q.close()


def run_job(p, **kw) -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(review=False, **kw))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    assert R.run_job(J.job_dir(p, jid))["state"] == "done"
    return jid


def _apts_on_facade(p) -> list[str]:
    """Two apartments of floor 1 of S1."""
    return [a["id"] for a in PJ.apartments(p, "S1") if a["floor"] == 0][:2]


def test_follow_hand_edits_deletions_clear_off_on_place_undo_and_the_route(env):
    p = env["p"]
    a1, a2 = _apts_on_facade(p)
    jid = run_job(p, apartments=[a1, a2])
    body = {"folder": str(p), "subdivision": "S1"}
    assert ok("windows_auto", dict(body, action="follow"))["run"] is None, "no design accepted yet: nothing to place"
    ok("accept", {"folder": str(p), "proposals": [f"{jid}/{a1}/A"]})
    r = ok("windows_auto", dict(body, action="follow"))
    run = r["run"]
    assert run and run["follow"] and run["action"] == "follow" and run["added"] >= 1, run
    autos = [w for w in r["windows"] if w["by"] == "auto"]
    assert autos and all(w["floor"] == 1 and w["placed"]["room"] for w in autos)
    assert ok("windows_auto", dict(body, action="follow"))["run"] is None, "the same designs: nothing again"
    # W1's checks hold for every automatic window, and W2 raises no window flag on them
    shown = WA.shown_plans(p, "S1")
    plans = {a: {k: v["drawing"][k] for k in ("rooms", "room_lines", "free_walls", "doors") if k in v["drawing"]} for a, v in shown[1].items()}
    bad = [f for f in F.flags(WN.floor_input(p, "S1", 1, plans)) if f["kind"] in WINDOW_KINDS]
    assert bad == [], bad

    # The architect moves one: their, kept; they delete another: remembered
    w_move = autos[0]
    span = [w_move["from"], w_move["to"]]
    m = ok("windows_edit", dict(body, ops=[{"op": "move", "id": w_move["id"], "from": w_move["from"], "to": w_move["to"] + 1}]))
    moved = next(w for w in m["windows"] if w["id"] == w_move["id"])
    assert moved["by"] == "architect" and moved["placed"]["span"] == span
    assert len(autos) >= 2, autos
    gone = autos[1]
    if gone:
        ok("windows_edit", dict(body, ops=[{"op": "remove", "id": gone["id"]}]))
        dels = WN.load(p, "B1")["auto"]["deleted"]
        assert WN.deletion_of(gone) in dels
    # a second design accepted: the floor follows, their window and their deletion kept
    ok("accept", {"folder": str(p), "proposals": [f"{jid}/{a2}/A"]})
    r2 = ok("windows_auto", dict(body, action="follow"))
    assert r2["run"] and r2["run"]["follow"]
    now = {w["id"]: w for w in r2["windows"]}
    assert now[w_move["id"]]["by"] == "architect" and now[w_move["id"]]["to"] == w_move["to"] + 1, "their window is kept"
    if gone:
        assert not any(w["by"] == "auto" and (w["side"], w["line"]) == (gone["side"], gone["line"]) and w["from"] < gone["to"] and gone["from"] < w["to"]
                       for w in r2["windows"]), "the deleted one does not come back"
        # on (keeps the deletions): still away; place: back
        r_on = ok("windows_auto", dict(body, action="on"))
        assert not any(w["by"] == "auto" and w.get("placed") == gone["placed"] for w in r_on["windows"])
    # the chip's way back: their window automatic again, the floor placed again
    r_auto = ok("windows_auto", dict(body, action="auto", id=w_move["id"]))
    assert r_auto["run"]["action"] == "auto"
    assert any(w["by"] == "auto" and w["placed"]["span"] == span for w in r_auto["windows"]), "back where the rule puts it"
    r_place = ok("windows_auto", dict(body, action="place", floor=1))
    if gone:
        assert any(w["by"] == "auto" and w["placed"] == gone["placed"] for w in r_place["windows"]), "place brings the deleted one back"
    assert WN.load(p, "B1")["auto"]["deleted"] == []

    # clear: the automatic ones gone, remembered, the switch on; a later run leaves them away
    before = WN.load(p, "B1")
    n_auto = sum(1 for w in before["windows"] if w["by"] == "auto")
    rc = ok("windows_auto", dict(body, action="clear"))
    assert not any(w["by"] == "auto" for w in rc["windows"]) and rc["auto"]["off"] == []
    assert len(WN.load(p, "B1")["auto"]["deleted"]) == n_auto
    assert not any(w["by"] == "auto" for w in ok("windows_auto", dict(body, action="on"))["windows"])
    # its undo through windows_edit, with the inverse the run keeps: exactly as before
    back = ok("windows_edit", dict(body, ops=rc["run"]["inv"]))
    strip = lambda ws: sorted(({k: v for k, v in w.items() if k not in ("at", "by")} for w in ws), key=lambda w: w["id"])   # noqa: E731
    assert strip(back["windows"]) == strip(before["windows"])
    assert WN.load(p, "B1")["auto"]["deleted"] == before["auto"]["deleted"]
    assert sum(1 for w in back["windows"] if w["by"] == "auto") == n_auto, "back as automatic windows"
    again = ok("windows_edit", dict(body, ops=rc["run"]["ops"]))
    assert not any(w["by"] == "auto" for w in again["windows"]), "and done again"
    ok("windows_auto", dict(body, action="place"))

    # off: removed, switched off; a changed design places nothing there; on places again (a window of their on floor 3)
    hand = ok("windows_edit", dict(body, ops=[{"op": "add", "floor": 3, "side": "S", "line": -16, "from": -2, "to": 0}]))
    ro = ok("windows_auto", dict(body, action="off", floor=1))
    assert ro["auto"]["off"] == [1] and not any(w["by"] == "auto" and w["floor"] == 1 for w in ro["windows"])
    assert any(w["by"] == "architect" for w in ro["windows"]), "their stay"
    ok("accept", {"folder": str(p), "proposals": [f"{jid}/{a1}/A"]})
    WN.edit(p, "B1", [{"op": "switch", "floor": 1, "on": False}], extra=lambda au: {"sig": {}})   # forces a follow
    assert not any(w["by"] == "auto" and w["floor"] == 1 for w in ok("windows_auto", dict(body, action="follow"))["windows"])
    rn = ok("windows_auto", dict(body, action="on", floor=1))
    assert rn["auto"]["off"] == [] and any(w["by"] == "auto" and w["floor"] == 1 for w in rn["windows"])

    # a deletion on a wall that is no longer there is forgotten at the next run of its floor
    wd = WN.load(p, "B1")
    stale = {"floor": 1, "side": "N", "line": 99, "apartment": None, "wall": [0, 4], "span": [1, 3]}
    PJ.write_json(WN._file(p, "B1"), dict(wd, auto=dict(wd["auto"], deleted=[stale])))
    ok("windows_auto", dict(body, action="on", floor=1))
    assert WN.load(p, "B1")["auto"]["deleted"] == []

    # the refusals
    refused("windows_auto", dict(body, action="dance"), "action must be one of follow, place, on, off, clear, auto")
    refused("windows_auto", dict(body, action="place", floor=9), "floor must be 1 to")
    refused("windows_auto", dict(body, action="auto", id="W999"), "there is no window W999")
    refused("windows_auto", dict(body, action="auto", id=hand["done"][0]), "was drawn by hand")
    # the view tells the runs; events name them
    v = ok("windows", body)
    assert v["auto"]["runs"] and all({"id", "ops", "inv", "words"} <= set(x) for x in v["auto"]["runs"])
    assert any("(A" in words for _at, words in WN.events_since(p, "")), "the runs in the events"


def test_the_architects_window_on_a_loggias_wall_cut_back_by_a_door(env, monkeypatch):
    """AP68: a door placed where the architect's window on a loggia's wall is takes that stretch: the next run cuts it back to
    its longest part beside the door of at least 1.25 m, else removes it, and its words name it."""
    lf = WAF.loggia_floor()
    ls_before = WN.loggia_sides({a["id"]: a["plan"] for a in lf["apartments"]}, lf["contour"])
    plan2 = json.loads(json.dumps(lf["apartments"][0]["plan"]))
    plan2["doors"][0] = {"room": "g", "from": "l", "a": [8.75, 1.875], "b": [10.0, 1.875]}   # the door moved right: modules 14, 15
    ls_after = WN.loggia_sides({"F1-01": plan2, "F1-02": lf["apartments"][1]["plan"]}, lf["contour"])
    wd = {"windows": [{"id": "W1", "floor": 1, "side": "S", "line": 3, "from": 12, "to": 16, "sill_m": None, "head_m": None, "by": "architect", "apartment": "F1-01", "at": ""},
                      {"id": "W2", "floor": 1, "side": "S", "line": 3, "from": 8, "to": 10, "sill_m": None, "head_m": None, "by": "architect", "apartment": "F1-01", "at": ""}],
          "next": 3, "auto": {}}
    assert WN.active(wd["windows"][0], {1: ls_before}) and WN.active(wd["windows"][0], {1: ls_after})
    ops, words, _rooms, _n, _d = WA._floor_ops(lf["building"], wd, 1, "S1", {}, {1: ls_after}, 0.9, 2.25, False, False, 3)
    assert ops == [{"op": "move", "id": "W1", "from": 12, "to": 14}], ops
    assert words == ["W1 cut back to 1.25 m: a door to the loggia of F1-01 takes its place"]
    plan3 = json.loads(json.dumps(lf["apartments"][0]["plan"]))
    plan3["doors"][0] = {"room": "g", "from": "l", "a": [5.0, 1.875], "b": [6.25, 1.875]}   # over W2's whole stretch but one module
    ls3 = WN.loggia_sides({"F1-01": plan3, "F1-02": lf["apartments"][1]["plan"]}, lf["contour"])
    ops3, words3, *_ = WA._floor_ops(lf["building"], wd, 1, "S1", {}, {1: ls3}, 0.9, 2.25, False, False, 3)
    assert {"op": "remove", "id": "W2", "auto": True} in ops3 and "W2 removed: a door to the loggia of F1-01 takes its place" in words3
    r = WN.apply_ops(lf["building"], wd, ops, "t", "auto", {1: ls_after})
    assert next(w for w in r["windows"] if w["id"] == "W1")["by"] == "architect", "still their"


def test_the_desk_verb_and_its_ingest_when_the_turn_has_ended(env, capsys):
    p = env["p"]
    a1, a2 = _apts_on_facade(p)
    jid = run_job(p, apartments=[a1])
    ok("accept", {"folder": str(p), "proposals": [f"{jid}/{a1}/A"]})
    assert DK.main(["--project", str(p), "windows", "auto", "place"]) == 0
    out = capsys.readouterr().out
    assert out.startswith("RECORDED: place the automatic windows now") and "Ctrl+Z" in out, out
    assert DK.main(["--project", str(p), "windows", "auto", "clear", "9"]) == 2
    assert "REFUSED: floor must be 1 to 3" in capsys.readouterr().out
    files = sorted(DK.outbox_dir(p).glob("windows-*.json"))
    assert len(files) == 1 and json.loads(files[0].read_text(encoding="utf-8")) == {"action": "place", "floor": None, "subdivision": "S1"}
    # a turn that failed: nothing changed, said
    t = {"n": 3, "state": "failed", "cards": []}
    assert CH._take_windows(p, {"action": "place", "floor": None, "subdivision": "S1"}, t) == [
        "the turn failed before the automatic windows were changed; nothing was changed"]
    assert not any(w.get("by") == "auto" for w in WN.load(p, "B1")["windows"])
    # the turn ended: the run under the turn, one step for the canvas
    t = {"n": 4, "state": "done", "cards": []}
    assert CH._take_windows(p, {"action": "place", "floor": None, "subdivision": "S1"}, t) == []
    (card,) = t["cards"]
    assert card["type"] == "windows" and card["id"].startswith("A") and card["words"].startswith("Automatic windows placed again")
    rec = next(x for x in WN.load(p, "B1")["auto"]["runs"] if x["id"] == card["id"])
    assert rec["by"] == {"chat": 4} and rec["ops"] and rec["inv"]
    # and the ingest takes such a file only when the turn has ended
    st = {"turns": [{"n": 5, "state": "running", "user": "place windows now", "cards": []}]}
    assert CH._ingest(p, st) in (False, True)
    assert sorted(DK.outbox_dir(p).glob("windows-*.json")), "left in the outbox while the turn runs"
    st["turns"][0]["state"] = "done"
    assert CH._ingest(p, st, final=True)
    assert [c["type"] for c in st["turns"][0]["cards"]] == ["windows"]
    assert not sorted(DK.outbox_dir(p).glob("windows-*.json"))
    # the orchestrator's rules name the verb and the chat words
    rules = (Path(__import__("stc_studio").__file__).resolve().parent / "orchestrator_rules.md").read_text(encoding="utf-8")
    for words in ("windows auto <action> [<floor>]", '"turn off the automatic windows"', '"delete all automatic windows"', '"place windows now"'):
        assert words in rules, words


# ------------------------------------------------------------------------------- R20 (review round 2, H284) ---

def _test_supports():
    tryout = WF.tryout_building()          # decision 2 of R4: the try-out floor keeps the old building
    tb = json.loads((Path(__file__).resolve().parents[1] / "fixtures" / "test_building" / "project" / "project.json").read_text(encoding="utf-8"))["buildings"][0]["building"]
    outline = lambda b: sorted((q["x"], q["y"]) for s in b["shapes"] if s["kind"] == "contour" for q in s["points"])   # noqa: E731
    assert outline(tb) == outline(tryout), "the test building has the test project's outline"
    return tryout, F.facade_supports(dict(tryout, supportPoints=tb["supportPoints"])), len(tb["supportPoints"])


def test_r20_a_support_is_a_windows_mullion_never_a_sliver():
    """R20 ("the window should be split or something and also in some meaningfull way so that there is not 20cm window
    slide somewhere on the side"): a support standing in an automatic window is its mullion, the window split there
    and its glass less the support's width (`SUPPORT_SIDE`); no piece beside a support is shorter than `MIN_PIECE`.
    On the test project's floors 1 and 2 with the support points of the test building (the same outline)."""
    day = json.loads(WAF.DAYLIGHT.read_text(encoding="utf-8"))
    flags = json.loads(WAF.FLAGS.read_text(encoding="utf-8"))
    tryout, sup, n = _test_supports()
    assert len(sup) == n == 18, "every support point of the test building stands on the outline"
    contour = [[list(map(float, q)) for q in r] for r in day["contours"]]
    split = slivers_before = 0
    for fl in (1, 2):
        apts = [{"id": a["id"], "plan": a["drawing"]} for a in day["apartments"] if a["id"].startswith(f"F{fl}-")]
        base = {"floor": fl, "contour": contour, "gables": flags["gables"][0]["bays"], "sill": 0.9, "head": 2.25, "keep": [], "deleted": [], "apartments": apts}
        old = WA.rule(base)["windows"]
        new = WA.rule(dict(base, supports=sup))
        slivers_before += sum(WA.sliver(w["from"], w["to"], WA._cuts(sup, w["side"], w["line"])) for w in old)
        for w in new["windows"]:
            sc = WA._cuts(sup, w["side"], w["line"])
            assert not WA.sliver(w["from"], w["to"], sc), w
            assert all(v >= WA.MIN_PIECE - 1e-9 for v in WA.pieces(w["from"], w["to"], sc)), w
            split += len(WA.pieces(w["from"], w["to"], sc)) > 1
        assert WA.rule(dict(base, supports=[]))["windows"] == old, "without supports the rule is as it was"
    assert slivers_before > 0, "the case is there: without the supports the rule leaves slivers beside them"
    assert split > 0, "windows keep a support as their mullion"
    assert WA.pieces(-28, -22, WA._cuts([(-15.625, -10.0)], "S", -16)) == pytest.approx([1.8, 1.8]), "3.75 m of window, the support's 0.15 m out of it"


def test_r20_the_architects_window_with_a_sliver_is_moved_beside_the_support_one_split_well_is_kept():
    tryout, _sup, _n = _test_supports()
    b = dict(tryout, supportPoints=[{"id": "s1", "x": -15.625, "y": -10}, {"id": "s2", "x": 0.3, "y": 3.75}])
    assert F.facade_supports(b) == [(-15.625, -10.0), (0.3, 3.75)]
    win = lambda wid, side, line, f0, t0: {"id": wid, "floor": 1, "side": side, "line": line, "from": f0, "to": t0, "by": "architect"}   # noqa: E731
    # W2: 0.85 and 0.875 m of glass either side of s2, kept with s2 as its mullion; W3: 0.55 m left of s1, a sliver:
    # moved one module so s1 stands outside it, its whole 1.875 m of glass kept
    wd = {"windows": [win("W2", "N", 6, -1, 2), win("W3", "S", -16, -26, -23)], "next": 4}
    assert WA.pieces(-1, 2, WA._cuts(F.facade_supports(b), "N", 6)) == pytest.approx([0.85, 0.875])
    ops, words, _rooms, _n2, _d = WA._floor_ops(b, wd, 1, "S1", {}, {}, 0.9, 2.25, False, False, 4)
    assert ops == [{"op": "move", "id": "W3", "from": -24, "to": -21}], ops
    assert words == ["W3 moved to 1.875 m beside the support: no sliver of glass beside it"]


def test_r20_the_flags_count_a_windows_glass_without_its_mullion():
    """R20: the flags' window area (one eighth) leaves out a support's square standing in a window, as the rule does."""
    w = {"side": "S", "line": -16}
    assert F._module_glass(w, -26, [(-15.625, -10.0)]) == pytest.approx(0.55)
    assert F._module_glass(w, -25, [(-15.625, -10.0)]) == pytest.approx(0.55)
    assert F._module_glass(w, -24, [(-15.625, -10.0)]) == pytest.approx(0.625)
    assert F._module_glass(w, -26, []) == pytest.approx(0.625)
