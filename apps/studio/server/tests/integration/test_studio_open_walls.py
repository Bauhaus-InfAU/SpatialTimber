"""The studio on plans with open pieces of wall, several doors per room and free-standing walls (docs/open_walls.md,
package P3; decisions AP41, AP43, AP44; handover H120).

A plan of drawing format 2 on F1-05 of the T2-core test building's export (read only, laid out in a temporary folder): the dense
editor fixture with its Open kitchen written as a Kitchen whose side to the living room is a room line (an open kitchen
by the model's definition), a piece of the hall's wall to the living room opened (2 sides), a second door into the
bedroom from the living room and a free-standing wall of 2 sides in the living room hanging from the outline. Through
the routes, with the measure worker inline and no agent: checked as a draft, saved as a design, read back (the designs
list and its drawing, the editor's open, the sheet), checked again and measured for Design performance; a list entry
where it may not lie is refused at a save; the plan's key; the summary's words; the drawing of an older plan through
the lift; the archive taking format 2 on both sides (H324, IN90; it refused it before); the rule set an added design records.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc import plan2 as P2
from stc.archive import studio as AST
from stc.floorplan import tools as TL
from stc_studio import app as A
from stc_studio import archive_add as AA
from stc_studio import designs as DS
from stc_studio import edits as ED
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import worker as W

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402
from editor_fixture import plan_dense   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
APT = "F1-05"
DX = len(JP.t2core()["briefs"][APT]["outline"]["rows"][0]) - 19                                # the dense plan's rooms sit DX columns right
OPEN = [{"rooms": ["h", "l"], "at": [9.5 + DX, 6]}, {"rooms": ["h", "l"], "at": [10.5 + DX, 6]}]  # 2 sides of the hall's wall
KITCHEN = [{"rooms": ["l", "o"], "at": [4 + DX, y + 0.5]} for y in range(6)]                      # the kitchen's whole side
FREE = [{"room": "l", "at": [8 + DX, 0.5]}, {"room": "l", "at": [8 + DX, 1.5]}]                   # 2 sides from the outline
SECOND = [{"room": "b", "from": "l", "at": [12 + DX, 2.5]}, {"room": "b", "from": "l", "at": [12 + DX, 3.5]}]  # the bedroom's 2nd door


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def call(path, body):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body):
    st, r = call(path, body)
    assert st == 200, r
    return r


def open_plan(b: dict) -> dict:
    """The dense plan of F1-05 in drawing format 2 (see the module's docstring)."""
    d = plan_dense(b)
    legend = {c: ("Kitchen" if t == "Open kitchen" else t) for c, t in d["legend"].items()}
    return dict(d, legend=legend, doors=d["doors"] + SECOND, open=sorted(OPEN + KITCHEN, key=lambda e: e["at"]), walls=FREE)


@pytest.fixture(scope="module")
def project(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("open_walls")
    p = JP.make_project(tmp / "proj", JP.t2core())
    with pytest.MonkeyPatch.context() as mp:
        mp.setenv("STC_STUDIO_WORKER", "inline")
        W.clear()
        try:
            yield {"p": p, "brief": JP.t2core()["briefs"][APT]}
        finally:
            W.wait(timeout=60)
            W.clear()


def body(project, **kw):
    return dict({"folder": str(project["p"]), "subdivision": "S1", "apartment": APT}, **kw)


def rules_failing(check: dict) -> set:
    return {x["rule"] for x in check["failures"]}


# ---------------------------------------------------------------------------------- checked, saved, read back --

def test_a_plan_with_an_open_piece_a_second_door_and_a_free_wall_is_checked_saved_read_back_and_measured(project):
    p, b = project["p"], project["brief"]
    plan = open_plan(b)
    assert P2.is_format2(plan) and ED.malformed(b, plan, {}) == []
    # the draft: a plan (no plan problem), every app check met, the opening and the free wall wide enough
    ok("edit_check", body(project, plan=plan, ops=[], seq=1))
    s = ok("edit_state", body(project))
    assert s["state"] == "done" and s["plan_problems"] == [], s
    failing = rules_failing(s["check"])
    assert not failing & {"parse", "S1", "S2", "DOOR", "REACH", "OPENW", "FREE", "DOORW", "R13"}, s["check"]["failures"]
    assert s["overlay"] is not None and s["furniture"] is not None
    first = json.loads(json.dumps(s["check"]))
    # the kitchen is an open kitchen by the model (its opening of 6 sides), judged as one: no window asked of it
    c = json.loads((ED.cache_dir(p, "S1", APT) / "check.json").read_text(encoding="utf-8"))
    v = c["values"]
    assert v["model_note"] and "P1b" in v["model_note"], v.get("model_note")
    assert not any(x["rule"] == "R7" and x["room"] == "o" for x in s["check"]["failures"])
    # saved as a design, edited from a design of the plan without the lists: the job's plan keeps the lists, measured at
    # once (the draft's check of this very plan), the summary names what opened and what stands free
    r0 = ok("edit_save", body(project, plan=plan_dense(b), ops=[]))
    W.wait(timeout=120)
    assert J.job_state(p, r0["job"]) == "done", r0
    ok("edit_check", body(project, plan=plan, ops=[], seq=3, **{"from": r0["design"]}))
    ok("edit_state", body(project))
    r = ok("edit_save", body(project, plan=plan, ops=[{"op": "open", "t": "2026-10-21T22:00:00"}], **{"from": r0["design"]}))
    W.wait(timeout=120)
    assert J.job_state(p, r["job"]) == "done", r
    assert r["summary"] == (f"From {r0['variant']}: open kitchen made a kitchen, a door added, the wall between the corridor and the living "
                            "room opened, a free-standing wall in the living room; 1 step."), r["summary"]
    lay = Q.load(J.plan_path(p, r["design"]))
    assert lay["open"] == plan["open"] and lay["walls"] == plan["walls"] and lay["doors"] == plan["doors"]
    chk = Q.load(J.plan_path(p, r["design"], "check"))
    assert chk["ruleset"].startswith(TL.RULESET + "+") and chk["ruleset_base"] == TL.RULESET and chk["valid"] == first["valid"]
    assert Q.load(J.plan_path(p, r["design"], "values"))["model_note"]
    # read back: the designs list draws it with its room lines and its free-standing wall, and two doors into the bedroom
    ok("accept", {"folder": str(p), "proposals": [r["design"]], "subdivision": "S1"})
    st = ok("designs", {"folder": str(p), "subdivision": "S1"})["apartments"][APT]
    d = st["drawing"]
    assert st["accepted"]["proposal"] == r["design"] and d["placed"], st
    assert len(d["room_lines"]) == 2 and len(d["free_walls"]) == 1, (d.get("room_lines"), d.get("free_walls"))
    assert sum(1 for x in d["doors"] if x["room"] == "b") == 2
    assert {r_["type"] for r_ in d["rooms"]} >= {"Kitchen", "Living room"} and "Open kitchen" not in {r_["type"] for r_ in d["rooms"]}
    # the editor opens it with its lists; checked again, the same verdict
    o = ok("edit_open", body(project, **{"from": r["design"]}))
    assert o["plan"]["open"] == plan["open"] and o["plan"]["walls"] == plan["walls"]
    ok("edit_check", body(project, plan=o["plan"], ops=[], seq=2, **{"from": r["design"]}))
    s2 = ok("edit_state", body(project))
    assert s2["state"] == "done" and s2["check"]["valid"] == first["valid"] and rules_failing(s2["check"]) == failing
    # Design performance: the design measured by the tools in use now, its daylight lines noted
    perf = ok("performance", {"folder": str(p), "subdivision": "S1", "scope": {"apartments": [APT]}})
    W.wait(timeout=120)
    perf = ok("performance", {"folder": str(p), "subdivision": "S1", "scope": {"apartments": [APT]}})
    assert perf["apartments"][0]["state"] == "ok", perf["apartments"]
    rows = {x["id"]: x for x in perf["rows"]}
    assert "daylight-depth" in rows and "1 design with open pieces of wall or free-standing walls" in rows["daylight-depth"]["note"], rows.get("daylight-depth")
    assert perf["check"]["per_apartment"][0]["valid"] == first["valid"]
    # the sheet's plan details read it (its drawing with the lists)
    sh = ok("job_sheet", {"folder": str(p), "job": r["job"]})
    assert sh["result"]["plans"][0]["drawing"]["room_lines"], sh["result"]["plans"][0].keys()


def test_a_list_entry_where_it_may_not_lie_is_refused_in_words(project):
    b = project["brief"]
    plan = open_plan(b)
    bad = dict(plan, walls=FREE + [{"room": "l", "at": [12 + DX, 0.5]}])          # between the living room and the bedroom
    probs = ED.malformed(b, bad, {})
    assert probs == ["free wall 3 lies between the rooms 'l' and 'b': a free-standing wall stands inside one room"], probs
    st, r = call("edit_save", body(project, plan=bad, ops=[]))
    assert st != 200 and "a free-standing wall stands inside one room" in json.dumps(r), r
    twice = dict(plan, open=plan["open"] + [{"rooms": ["b", "l"], "at": [12 + DX, 2.5]}])      # a door's side opened as well
    assert any("is listed twice: door" in x for x in ED.malformed(b, twice, {})), ED.malformed(b, twice, {})


def test_the_plan_key_tells_the_lists_apart_and_keeps_the_key_of_a_plan_without_them(project):
    import hashlib
    b = project["brief"]
    d = plan_dense(b)
    core = {"grid": d["grid"], "legend": d["legend"], "doors": [ED.plain_door(x) for x in d["doors"]]}
    old = hashlib.sha256(json.dumps(core, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")).hexdigest()[:24]
    assert ED.plan_key(d) == old == ED.plan_key(dict(d, open=[], walls=[]))
    plan = open_plan(b)
    assert len({ED.plan_key(plan), ED.plan_key(dict(plan, walls=[])), ED.plan_key(dict(plan, open=KITCHEN))}) == 3
    shuffled = dict(plan, open=list(reversed(plan["open"])), walls=[{"at": e["at"], "room": e["room"]} for e in reversed(plan["walls"])])
    shuffled["open"][0] = {"rooms": list(reversed(shuffled["open"][0]["rooms"])), "at": shuffled["open"][0]["at"]}
    assert ED.plan_key(shuffled) == ED.plan_key(plan)


def test_the_summary_names_what_opened_closed_and_stands_free_an_older_open_kitchen_is_no_new_opening(project):
    b = project["brief"]
    d = plan_dense(b)
    plan = open_plan(b)
    assert ED._list_words(d, d, {}) == []
    lifted = P2.lift(d)                     # the same plan read through the lift: the Open kitchen's side is no news
    assert ED._list_words(d, dict(lifted, legend=d["legend"]), {}) == []
    words = ED._list_words(d, plan, {"h": "Corridor", "l": "Living room"})
    assert "the wall between the corridor and the living room opened" in words and "a free-standing wall in the living room" in words, words
    back = ED._list_words(plan, dict(plan, open=KITCHEN, walls=[]), {"h": "Corridor", "l": "Living room"})
    assert back == ["the opening between the corridor and the living room closed", "the free-standing wall in the living room removed"], back


# --------------------------------------------------------------------------------- older plans, through the lift --

def test_an_older_plan_is_drawn_through_the_lift_its_open_kitchen_open_along_the_whole_side(project):
    b = project["brief"]
    d = plan_dense(b)
    dr = DS.drawing_m2(b, d)
    assert dr["placed"] and "free_walls" not in dr
    assert len(dr["room_lines"]) == 1, dr["room_lines"]                 # x = 4 from y = 0 to 6: the kitchen's whole side
    (a, z), = dr["room_lines"]
    assert abs(abs(a[1] - z[1]) - 6 * 0.625) < 1e-9 and abs(a[0] - z[0]) < 1e-9
    assert "Open kitchen" in {r["type"] for r in dr["rooms"]}, "the rooms keep their stored types"
    # a plan without an Open kitchen and without lists draws as before, its room areas inside the walls (AP49, H127)
    plain = dict(d, legend=dict(d["legend"], o="Kitchen"))
    from stc.floorplan import drawing as SD
    assert DS.drawing_m2(b, plain) == DS.with_clear_areas(plain, SD.drawing(b, plain))
    assert {k: v for k, v in DS.drawing_m2(b, plain).items() if k not in ("rooms", "panel_m")} == {k: v for k, v in SD.drawing(b, plain).items() if k != "rooms"}


# ------------------------------------------------------------------------------- the archive takes format 2 (IN90) --

def test_the_archive_takes_a_plan_with_open_pieces_or_free_walls_on_both_sides(project, tmp_path, monkeypatch):
    """H324 (decision IN90): the guard of P3 is gone; the archive side gives the plan its `dz2` identity (as the archive
    import writes format 2) and the studio side hands the plan to the archive side like any other. The writing itself:
    tests/integration/test_h324_studio_add_format2.py."""
    from stc.archive import refill_import as RI
    from stc.floorplan import brief as B
    b = project["brief"]
    plan = open_plan(b)
    # the archive side: the dz2 identity of the plan with its lists
    h = AST.drawing_hash(b, plan)
    key = B.shape_of(b)[0]["outline_key"]
    want = P2.hashes(RI._plain(plan), key, True)
    assert h["problems"] == [] and h["sym"] and want["hash_version"] == "dz2" and h["hash"] == want["hash"], h
    assert not hasattr(AST, "FORMAT2_REFUSAL")
    res = AST.precheck(tmp_path / "home", [{"design": "J9/F1-05/A", "brief": b, "plan": plan, "job": {"id": "J9", "state": "done"}}])
    assert [(x["status"], x["hash"]) for x in res] == [("new", h["hash"])], res
    # the plan without the lists has another identity (dz1)
    h1 = AST.drawing_hash(b, plan_dense(b))
    assert h1["problems"] == [] and h1["hash"] != h["hash"]
    # the studio side asks the archive side for every design, format 2 included
    p = project["p"]
    designs = [x["id"] for x in ok("designs", {"folder": str(p), "subdivision": "S1"})["apartments"][APT]["designs"]]
    fmt2 = [x for x in designs if P2.is_format2(Q.load(J.plan_path(p, x)))]
    assert fmt2, designs
    asked = []

    class Yes:
        def precheck(self, home, items):
            asked.extend(it["design"] for it in items)
            return [{"design": it["design"], "status": "new", "why": "new design"} for it in items]
    monkeypatch.setattr(AA, "studio_api", lambda: Yes())
    monkeypatch.setattr(AA, "archive_home", lambda: tmp_path / "home")
    rows = AA.precheck(p, fmt2)
    assert asked == fmt2 and [(x["status"], x["why"]) for x in rows] == [("new", "new design")] * len(fmt2), rows


def test_an_added_design_records_the_rule_set_its_check_was_judged_by(project):
    p = project["p"]
    pid = next(x["id"] for x in ok("designs", {"folder": str(p), "subdivision": "S1"})["apartments"][APT]["designs"]
               if P2.is_format2(Q.load(J.plan_path(p, x["id"]))))
    from stc_studio import design_ref as AP
    chk = Q.load(J.plan_path(p, pid, "check"))
    it = {"reports": {"check": chk}, "files": AP.files_used(J.job_dir(p, pid.split("/")[0]))}
    ref = AST.design_ruleset(it)
    assert ref["id"] == chk["ruleset"] and ref["id"].startswith(TL.RULESET + "+") and len(ref["hash"]) == 64, (ref, chk["ruleset"])
    assert AST.design_ruleset({"reports": {"check": {"ruleset": TL.RULESET_BEFORE}}}) == TL.RULESET_BEFORE
    assert AST.design_ruleset({}) == TL.RULESET
