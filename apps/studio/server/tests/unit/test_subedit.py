"""The architect's subdivision edits, `subedit.apply(sub, doc, ops)` (AP14; STEP2.md section 3, WP4, H066), on
option 0 of the T2-core test building's export (read only): a column of cells taken from a neighbour changes both rings and areas
with the net factor kept and nothing else; cells over a core or a corridor change nothing there; a unit split in two,
emptied or enclosing another is refused; the entrance is kept, moved to the nearest place on its wall to the core or a
corridor, or the op is refused when no such wall is left; the explicit entrance op; a type change; a refused op is left
out while the later ones apply; moving a wall back gives her ring again; replaying the ops gives the same result.

T2-core: core-1 (x -10.625 to -5.625) and core-2 (x 4.375 to 9.375) stand on the north facade from y -2.5, their lobbies
y -2.5 to -0.263. Floor index 0 (storey 1) of option 0: F1-02 lies under core-1 (x -8.75 to -5), F1-03 is the L from
x -5.625 (above y -2.5) or -5 (below) to -1.25, F1-04 the rectangle x -1.25 to 4.375, F1-05 under core-2 from x 4.375.
Floor index 1: F2-02 lies under core-1 and F2-03 (x -7.5 to 0.625), F2-03 enters from core-1's lobby at x -5.625,
y -2.25 to -1.25; the corridor x 9.375 to 11.875, y -2.5 to -1 lies in F2-07's corner. Floor index 2: F3-01 lies west of
core-1 (x -18.125 to -10.625), F3-02 under it; F3-05 and F3-06 meet on x 13.75 and on y -2.5.
"""
from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest
from shapely.geometry import Polygon

from stc_studio import subedit as SE

EXPORT = Path(__file__).resolve().parents[5] / "stc" / "tests" / "fixtures" / "T2-core" / "export.json"
G = 0.625


@pytest.fixture(scope="module")
def t2core():
    d = json.loads(EXPORT.read_text(encoding="utf-8"))
    o = d["options"][0]
    doc = dict(d, options=[o], plans=[], current=None)
    apts = []
    for fl in o["floors"]:
        for i, u in enumerate(fl["units"]):
            apts.append({"id": f"F{fl['floor'] + 1}-{i + 1:02d}", "floor": fl["floor"], "unitId": u["id"], "typeName": u["typeName"],
                         "area": u["area"], "plannedAs": u.get("plannedAs")})
    sub = {"key": "G1-1", "floors": o["floors"], "apartments": apts}
    return {"sub": sub, "doc": doc, "ids": {a["id"]: (a["floor"], a["unitId"]) for a in apts}}


def unit(r_or_sub, t2core, apt):
    fl, uid = t2core["ids"][apt]
    sub = r_or_sub.get("sub", r_or_sub)
    return next(u for f in sub["floors"] if f["floor"] == fl for u in f["units"] if u["id"] == uid)


def ring(u):
    return [(q["x"], q["y"]) for q in u["rings"][0]]


def op(t2core, kind, apt, **kw):
    fl, uid = t2core["ids"][apt]
    return dict({"op": kind, "floor": fl, "unit": uid}, **kw)


def cells(i0, i1, j0, j1, skip=()):
    """The cells i0 <= i <= i1, j0 <= j <= j1 (cell (i, j) = [i G, (i+1) G] x [j G, (j+1) G]) without `skip`."""
    return [[i, j] for i in range(i0, i1 + 1) for j in range(j0, j1 + 1) if (i, j) not in set(skip)]


def why(r):
    return [p["why"] for p in r["problems"]]


def core(t2core, cid):
    return Polygon([(p["x"], p["y"]) for p in next(c for c in t2core["doc"]["building"]["cores"] if c["id"] == cid)["points"]])


def others_unchanged(r, t2core, but):
    for apt in t2core["ids"]:
        if apt not in but:
            assert unit(r, t2core, apt) == unit(t2core["sub"], t2core, apt), apt
    for f0, f1 in zip(t2core["sub"]["floors"], r["sub"]["floors"]):
        assert f0["corridors"] == f1["corridors"]


# --------------------------------------------------------------------------------------------------- moving walls --

def test_a_column_taken_from_the_neighbour_changes_both_rings_and_areas_with_the_net_factor_kept_and_nothing_else(t2core):
    col = cells(-3, -3, -16, 5)                        # x -1.875 to -1.25, the whole depth: F1-03's east column
    r = SE.apply(t2core["sub"], t2core["doc"], [op(t2core, "take", "F1-04", cells=col)])
    assert r["problems"] == [] and r["refused"] == [] and r["notes"] == []
    assert sorted(r["changed"]) == ["F1-03", "F1-04"]
    a, b = unit(r, t2core, "F1-04"), unit(r, t2core, "F1-03")
    a0, b0 = unit(t2core["sub"], t2core, "F1-04"), unit(t2core["sub"], t2core, "F1-03")
    assert ring(a) == [(-1.875, -10.0), (4.375, -10.0), (4.375, 3.75), (-1.875, 3.75), (-1.875, -10.0)]
    assert ring(b) == [(-5.0, -10.0), (-1.875, -10.0), (-1.875, 3.75), (-5.625, 3.75), (-5.625, -2.5), (-5.0, -2.5), (-5.0, -10.0)]
    moved = G * 13.75                                  # 22 cells, 8.59375 m2
    assert a["geometricArea"] == pytest.approx(a0["geometricArea"] + moved, abs=1e-3)
    assert b["geometricArea"] == pytest.approx(b0["geometricArea"] - moved, abs=1e-3)
    for x, x0 in ((a, a0), (b, b0)):                   # her net factor (area / geometricArea) kept
        assert x["area"] / x["geometricArea"] == pytest.approx(x0["area"] / x0["geometricArea"], abs=1e-4)
        assert x["entrance"] == x0["entrance"] and x["typeId"] == x0["typeId"] and x["plannedAs"] == x0["plannedAs"]
        assert Polygon(ring(x)).exterior.is_ccw
    # the mix's range is information only: F1-04 (3r, 60 to 80 m2) is above it now, and says so
    row = next(x for x in r["apartments"] if x["id"] == "F1-04")
    assert row["range"] == {"min": 60, "max": 80, "inside": False} and row["outline"] and not row["retyped"]
    assert a["violations"] == ["above 80 m² maximum"] and b["violations"] == []
    others_unchanged(r, t2core, {"F1-03", "F1-04"})
    # the subdivision's apartments and the export carry the new areas; nothing else of the export changed
    assert next(x for x in r["sub"]["apartments"] if x["id"] == "F1-04")["area"] == a["area"]
    assert r["doc"]["options"][0]["floors"] == r["sub"]["floors"] and r["doc"]["building"] == t2core["doc"]["building"]
    assert [f["floor"] for f in r["floors"]] == [0]


def test_cells_over_a_core_or_a_corridor_change_nothing_there(t2core):
    inside = cells(-13, -12, 0, 1)                    # inside core-1 only
    r = SE.apply(t2core["sub"], t2core["doc"], [op(t2core, "take", "F1-03", cells=inside)])
    assert r["refused"] == [0] and "nothing moves" in why(r)[0] and r["changed"] == []
    others_unchanged(r, t2core, set())
    # cells half in F3-02 and half in core-1: only F3-02's part moves
    half = cells(-17, -17, -5, -3)                    # x -10.625 to -10, y -3.125 to -1.25 (core-1 above y -2.5)
    r = SE.apply(t2core["sub"], t2core["doc"], [op(t2core, "take", "F3-01", cells=half)])
    assert r["problems"] == [] and sorted(r["changed"]) == ["F3-01", "F3-02"]
    a = Polygon(ring(unit(r, t2core, "F3-01")))
    assert a.intersection(core(t2core, "core-1")).area == 0
    assert a.area == pytest.approx(Polygon(ring(unit(t2core["sub"], t2core, "F3-01"))).area + G * G)
    # a corridor (floor index 1, x 9.375 to 11.875, y -2.5 to -1) never moves: F2-07 drags over it from its own cells
    r = SE.apply(t2core["sub"], t2core["doc"], [op(t2core, "take", "F2-07", cells=cells(16, 16, -4, -2))])
    assert r["changed"] == [] and r["refused"] == [0]
    others_unchanged(r, t2core, set())


def test_a_unit_split_in_two_emptied_or_enclosing_another_is_refused(t2core):
    split = cells(-8, -3, -5, -5)                     # the row y -3.125 to -2.5 across F1-03's lower part
    r = SE.apply(t2core["sub"], t2core["doc"], [op(t2core, "take", "F1-04", cells=split)])
    assert why(r) == ["F1-03 would fall into two parts"] and r["changed"] == []
    empty = cells(-14, -9, -16, -5)                   # every cell of F1-02
    r = SE.apply(t2core["sub"], t2core["doc"], [op(t2core, "take", "F1-03", cells=empty)])
    assert why(r) == ["F1-02 would vanish: merging or removing apartments is not offered"]
    block = {(1, -11), (2, -11), (1, -10), (2, -10)}  # F1-04 keeps only a block in the middle of its lower part
    ring_ = cells(-2, 6, -16, 5, skip=block)
    r = SE.apply(t2core["sub"], t2core["doc"], [op(t2core, "take", "F1-03", cells=ring_)])
    assert why(r) == ["F1-03 would enclose F1-04"]
    others_unchanged(r, t2core, set())


# --------------------------------------------------------------------------------------------------- the entrance --

def test_the_entrance_is_kept_moved_or_the_op_refused(t2core):
    e0 = unit(t2core["sub"], t2core, "F2-03")["entrance"]
    assert (e0["a"], e0["b"]) == ({"x": -5.625, "y": -2.25}, {"x": -5.625, "y": -1.25})
    # F2-02 takes F2-03's lowest cell next to the lobby: F2-03's wall to the lobby is now y -1.875 to -0.625
    r = SE.apply(t2core["sub"], t2core["doc"], [op(t2core, "take", "F2-02", cells=cells(-9, -9, -4, -4))])
    assert r["problems"] == [] and sorted(r["changed"]) == ["F2-02", "F2-03"]
    e = unit(r, t2core, "F2-03")["entrance"]
    assert e == {"a": {"x": -5.625, "y": -1.875}, "b": {"x": -5.625, "y": -0.625}, "inward": {"x": 1, "y": 0}}
    note = "the entrance of F2-03 moved to the nearest place on its wall to the core or a corridor"
    assert r["notes"] == [{"op": 0, "note": note, "note_code": {"text": note, "code": "walls.note.entrance_moved", "params": {"apt": "F2-03"}}}]
    row = next(x for x in r["apartments"] if x["id"] == "F2-03")
    assert row["entrance_moved"] and row["outline"]
    assert unit(r, t2core, "F2-02")["entrance"] == unit(t2core["sub"], t2core, "F2-02")["entrance"]   # kept
    assert [[-5.625, -1.875], [-5.625, -0.625]] in r["entrances"]["F2-03"]
    # the whole wall to the lobby taken: refused, F2-03 needs one for its entrance
    r = SE.apply(t2core["sub"], t2core["doc"], [op(t2core, "take", "F2-02", cells=cells(-9, -9, -4, -1))])
    assert why(r) == ["F2-03 would have no wall of 2 cells to the core or a corridor left; it needs one for its entrance"]
    assert r["changed"] == []


def test_the_entrance_op_puts_it_on_2_sides_of_the_wall_to_the_core_only(t2core):
    good = op(t2core, "entrance", "F2-03", at=[[-5.625, -1.875], [-5.625, -0.625]])
    r = SE.apply(t2core["sub"], t2core["doc"], [good])
    assert r["problems"] == [] and r["changed"] == ["F2-03"]
    u = unit(r, t2core, "F2-03")
    assert u["entrance"] == {"a": {"x": -5.625, "y": -1.875}, "b": {"x": -5.625, "y": -0.625}, "inward": {"x": 1, "y": 0}}
    assert ring(u) == ring(unit(t2core["sub"], t2core, "F2-03")) and u["area"] == unit(t2core["sub"], t2core, "F2-03")["area"]
    row = next(x for x in r["apartments"] if x["id"] == "F2-03")
    assert row["entrance_moved"] and not row["outline"] and not row["retyped"]
    for at in ([[-5.625, 0.0], [-5.625, 1.25]],           # beside the stair, not the lobby
               [[-5.625, -1.875], [-5.625, -1.25]],        # one side only
               [[-5.625, -2.0], [-5.625, -0.75]]):         # off the grid
        r = SE.apply(t2core["sub"], t2core["doc"], [op(t2core, "entrance", "F2-03", at=at)])
        assert why(r) == ["the entrance of F2-03 goes on 2 cell sides (1.25 m) of its wall to the core or a corridor"], at
    # the reversed ends are the same place
    r = SE.apply(t2core["sub"], t2core["doc"], [op(t2core, "entrance", "F2-03", at=[[-5.625, -0.625], [-5.625, -1.875]])])
    assert r["problems"] == []


# --------------------------------------------------------------------------------------------------------- types --

def test_a_type_change_keeps_the_outline_and_says_the_range_no_longer_holds(t2core):
    r = SE.apply(t2core["sub"], t2core["doc"], [op(t2core, "type", "F3-01", type="1r")])
    assert r["problems"] == [] and r["changed"] == ["F3-01"]
    u, u0 = unit(r, t2core, "F3-01"), unit(t2core["sub"], t2core, "F3-01")
    assert (u["typeId"], u["typeName"], u["plannedAs"]) == ("t1", "1r", None)
    assert u["rings"] == u0["rings"] and u["area"] == u0["area"] and u["entrance"] == u0["entrance"]
    assert u["violations"] == ["above 40 m² maximum"]
    row = next(x for x in r["apartments"] if x["id"] == "F3-01")
    assert row["retyped"] and not row["outline"] and row["range"] == {"min": 27, "max": 40, "inside": False}
    assert next(x for x in r["sub"]["apartments"] if x["id"] == "F3-01")["typeName"] == "1r"
    # F2-04 was placed as a 1r and re-typed by her app (plannedAs): a type change ends that
    r = SE.apply(t2core["sub"], t2core["doc"], [op(t2core, "type", "F2-04", type="t1")])
    assert unit(r, t2core, "F2-04")["plannedAs"] is None and unit(r, t2core, "F2-04")["typeName"] == "1r"
    assert why(SE.apply(t2core["sub"], t2core["doc"], [op(t2core, "type", "F3-01", type="7r")]))[0].startswith("the mix has no type '7r'")
    assert why(SE.apply(t2core["sub"], t2core["doc"], [op(t2core, "type", "F3-01", type="4r")])) == ["F3-01 is a 4r already"]


# ------------------------------------------------------------------------------------------------- the op list --

def test_a_refused_op_is_left_out_and_the_later_ones_apply(t2core):
    ops = [op(t2core, "take", "F1-04", cells=cells(-8, -3, -5, -5)),     # refused: F1-03 in two parts
           {"op": "move", "floor": 0, "unit": "f0-238"},              # refused: no such op
           op(t2core, "take", "F1-04", cells=cells(-3, -3, -16, 5)),
           op(t2core, "type", "F3-01", type="1r")]
    r = SE.apply(t2core["sub"], t2core["doc"], ops)
    assert r["refused"] == [0, 1] and sorted(r["changed"]) == ["F1-03", "F1-04", "F3-01"]
    assert SE.apply(t2core["sub"], t2core["doc"], ops[2:])["sub"] == r["sub"]
    with pytest.raises(SE.WallsError):
        SE.apply(t2core["sub"], t2core["doc"], {"op": "take"})


def test_a_wall_moved_and_moved_back_gives_her_ring_again(t2core):
    col = cells(-3, -3, -16, 5)
    back = cells(-3, -3, -16, 5)
    r = SE.apply(t2core["sub"], t2core["doc"], [op(t2core, "take", "F1-04", cells=col), op(t2core, "take", "F1-03", cells=back)])
    assert r["problems"] == [] and r["changed"] == [] and r["floors"] == []
    others_unchanged(r, t2core, set())


def test_replaying_the_ops_gives_the_same_result(t2core):
    ops = [op(t2core, "take", "F1-04", cells=cells(-3, -3, -16, 5)),
           op(t2core, "take", "F2-02", cells=cells(-9, -9, -4, -4)),
           op(t2core, "entrance", "F1-03", at=[[-5.625, -1.875], [-5.625, -0.625]]),
           op(t2core, "type", "F3-01", type="1r")]
    r1 = SE.apply(copy.deepcopy(t2core["sub"]), copy.deepcopy(t2core["doc"]), copy.deepcopy(ops))
    r2 = SE.apply(copy.deepcopy(t2core["sub"]), copy.deepcopy(t2core["doc"]), copy.deepcopy(ops))
    assert json.dumps(r1, sort_keys=True) == json.dumps(r2, sort_keys=True)
    # in two goes (the first two, then the rest on what they made) the same rings, entrances and types
    h = SE.apply(t2core["sub"], t2core["doc"], ops[:2])
    r3 = SE.apply(h["sub"], h["doc"], ops[2:])
    for apt in t2core["ids"]:
        u1, u3 = unit(r1, t2core, apt), unit(r3, t2core, apt)
        assert (u1["rings"], u1["entrance"], u1["typeId"]) == (u3["rings"], u3["entrance"], u3["typeId"]), apt
        assert u1["area"] == pytest.approx(u3["area"], abs=2e-3) and u1["geometricArea"] == pytest.approx(u3["geometricArea"], abs=2e-3)
    # the input is not changed
    assert SE.apply(t2core["sub"], t2core["doc"], [])["sub"]["floors"] == t2core["doc"]["options"][0]["floors"]


def test_the_walls_document_of_step_3(t2core):
    ops = [op(t2core, "type", "F3-01", type="1r")]
    doc = SE.walls_doc("S2", ops)
    assert SE.read_walls(json.loads(json.dumps(doc))) == ("S2", ops)
    with pytest.raises(SE.WallsError):
        SE.read_walls({"format": "something else", "from": "S2", "ops": []})


# ------------------------------------------------------------------- a job's agent moves walls (step 3, H076) --

JOB = ["F1-03", "F1-04"]


def walls(steps, frm="S2", why="F1-04 takes a column of F1-03 for a larger living room."):
    return {"format": SE.WALLS_FORMAT, "from": frm, "ops": steps, "why": why}


def agent(t2core, steps, job=JOB, **kw):
    return SE.agent_apply(t2core["sub"], t2core["doc"], walls(steps, **kw), job, frm="S2", name="walls/B.json")


def test_agent_apply_turns_a_rect_into_cells_and_applies_as_apply_does(t2core):
    by_rect = agent(t2core, [{"op": "take", "apartment": "F1-04", "rect": [-3, 5, -3, -16]}])      # corners in any order
    by_cells = agent(t2core, [{"op": "take", "apartment": "F1-04", "cells": cells(-3, -3, -16, 5)}])
    assert by_rect["problems"] == [] and by_rect["words"] == [] and by_rect["notes"] == []
    assert by_rect["ops"] == by_cells["ops"] == [op(t2core, "take", "F1-04", cells=cells(-3, -3, -16, 5))]   # subedit's form
    plain = SE.apply(t2core["sub"], t2core["doc"], by_rect["ops"])
    assert by_rect["result"]["sub"] == by_cells["result"]["sub"] == plain["sub"]
    assert by_rect["result"]["changed"] == ["F1-03", "F1-04"] and by_rect["why"].startswith("F1-04 takes")
    # the job's apartments by their floor and unit (the walls block of tools/settings.json) give the same
    units = {a: {"floor": t2core["ids"][a][0], "unit": t2core["ids"][a][1]} for a in JOB}
    same = SE.agent_apply(t2core["sub"], t2core["doc"], walls([{"op": "take", "apartment": "F1-04", "rect": [-3, -16, -3, 5]}]), units, frm="S2")
    assert same["result"]["sub"] == plain["sub"]


@pytest.mark.parametrize("steps, words", [
    ([{"op": "type", "apartment": "F1-03", "type": "3r"}], "step 1: an agent keeps the apartment types (decision AP14); F1-03 stays 2r"),
    ([{"op": "entrance", "apartment": "F1-03", "at": [[-5.625, -1.875], [-5.625, -0.625]]}],
     "step 1: the entrance of the subdivision follows the walls by itself; draw the apartment's entrance in its plan on its wall "
     "to the core or a corridor"),
    ([{"op": "take", "apartment": "F1-02", "rect": [-8, -16, -8, -14]}],
     "step 1: F1-02 is not part of this job; walls move only between F1-03 and F1-04"),
    ([{"op": "take", "apartment": "F1-04", "rect": [7, -16, 8, -14]}], "step 1: 6 of the cells lie in F1-05, which is not part of this job"),
    ([{"op": "take", "apartment": "F1-03", "rect": [-2, -16, 8, -16]}],                       # reaches from F1-04 into F1-05
     "step 1: 2 of the cells lie in F1-05, which is not part of this job"),
    ([{"op": "take", "apartment": "F1-03", "rect": [-13, 0, -12, 1]}],                          # core-1 only
     "step 1: nothing moves: the cells lie in F1-03 already, or on a core, a corridor or outside"),
    ([{"op": "take", "apartment": "F1-03", "rect": [-1, 6, 0, 7]}],                             # outside the building only
     "step 1: nothing moves: the cells lie in F1-03 already, or on a core, a corridor or outside"),
    ([{"op": "take", "apartment": "F1-04", "rect": [-8, -5, -3, -5]}], "step 1: F1-03 would fall into two parts"),
    ([{"op": "take", "apartment": "F1-04", "rect": [-3, -16, -3, 5]}, {"op": "move", "apartment": "F1-04"}],
     "step 2: op must be take, got 'move'"),
    ([{"op": "take", "apartment": "F9-99", "rect": [0, 0, 0, 0]}], "step 1: 'F9-99' is no apartment of S2"),
    ([{"op": "take", "apartment": "F1-04", "rect": [0, 0, 1]}],
     "step 1: a rectangle is [i0, j0, i1, j1], four whole numbers (both corners included)"),
    ([{"op": "take", "apartment": "F1-04", "cells": [[0, 0.5]]}], "step 1: a cell is [i, j], two whole numbers"),
    ([{"op": "take", "apartment": "F1-04", "rect": [0, 0, 100, 100]}], "step 1: at most 5000 cells in one step"),
    (["take"], "step 1: " + SE.STEP_FORM),
])
def test_agent_apply_refuses_with_its_words_and_changes_nothing(t2core, steps, words):
    a = agent(t2core, steps)
    assert words in a["words"], a["words"]
    assert [p["step"] for p in a["problems"]] == sorted(p["step"] for p in a["problems"])
    if len(steps) == 1:
        assert a["result"]["changed"] == []
        others_unchanged(a["result"], t2core, set())


def test_agent_apply_refuses_the_document_itself(t2core):
    a = SE.agent_apply(t2core["sub"], t2core["doc"], walls([{"op": "take", "apartment": "F1-04", "rect": [-3, -16, -3, 5]}], frm="S1"), JOB,
                       frm="S2", name="walls/B.json")
    assert a["words"] == ["walls/B.json names S1; this job works on S2"] and a["result"] is None
    a = SE.agent_apply(t2core["sub"], t2core["doc"], {"format": "x"}, JOB, frm="S2", name="walls/B.json")
    assert a["words"] == ["walls/B.json is not a stc-studio-next-walls@1 document ({format, from, ops, why})"]
    a = SE.agent_apply(t2core["sub"], t2core["doc"], walls([{"op": "take", "apartment": "F1-04", "rect": [-3, -16, -3, 5]}], why=" "), JOB,
                       frm="S2", name="walls/B.json")
    assert a["words"] == ["walls/B.json needs why: two or three plain sentences for the architect, what moves and why"]
    a = SE.agent_apply(t2core["sub"], t2core["doc"], walls([]), JOB, frm="S2", name="walls/B.json")
    assert a["words"] == ["walls/B.json needs ops, a list of steps"]
    a = SE.agent_apply(t2core["sub"], t2core["doc"], walls([{"op": "take"}] * 501), JOB, frm="S2", name="walls/B.json")
    assert a["words"] == ["walls/B.json has 501 steps; at most 500"]
    long = agent(t2core, [{"op": "take", "apartment": "F1-04", "rect": [-3, -16, -3, 5]}], why="x " * 400)
    assert long["problems"] == [] and long["notes"] == ["why has 799 characters; the studio keeps the first 600"]
    assert len(SE.cut(long["why"], SE.MAX_WHY)) == SE.MAX_WHY


def test_a_take_partly_over_a_core_moves_only_the_apartments_part_and_notes_the_rest(t2core):
    # a job of F3-01 and F3-02 at core-1: the rectangle i -17 to -16, j -6 to -3 is half F3-02 (j -6, -5), half core-1
    a = agent(t2core, [{"op": "take", "apartment": "F3-01", "rect": [-17, -6, -16, -3]}], job=["F3-01", "F3-02"])
    assert a["problems"] == [] and a["result"]["changed"] == ["F3-01", "F3-02"]
    assert a["notes"] == ["step 1: 4 cells on a core, a corridor or outside stay as they are (the building outline and the cores are fixed)"]
    f1 = Polygon(ring(unit(a["result"], t2core, "F3-01")))
    assert f1.intersection(core(t2core, "core-1")).area == 0
    assert f1.area == pytest.approx(Polygon(ring(unit(t2core["sub"], t2core, "F3-01"))).area + 4 * G * G)
    assert a["result"]["doc"]["building"] == t2core["doc"]["building"]
    others_unchanged(a["result"], t2core, {"F3-01", "F3-02"})
    # The architect's edits are unchanged: without `allowed` the same op gives no note and no refusal
    plain = SE.apply(t2core["sub"], t2core["doc"], a["ops"])
    assert plain["notes"] == [] and plain["sub"] == a["result"]["sub"]


def test_derive_briefs_changes_the_keys_of_the_two_apartments_only(t2core):
    r = agent(t2core, [{"op": "take", "apartment": "F1-04", "rect": [-3, -16, -3, 5]}])["result"]
    apts = t2core["sub"]["apartments"]
    before = SE.derive_briefs(t2core["doc"], apts, "p-test")
    after = SE.derive_briefs(r["doc"], apts, "p-test", changed=r["changed"])
    assert before["problems"] == [] and after["problems"] == [] and len(after["keys"]) == len(t2core["ids"]) == 19
    assert {x for x in after["keys"] if after["keys"][x] != before["keys"][x]} == {"F1-03", "F1-04"}


def test_the_board_and_the_shared_walls_the_tool_shows(t2core):
    text = SE.show_text(t2core["sub"], t2core["doc"], JOB, pictures={0: "walls/now/floor1.png"})
    assert text.startswith("Floor 1. Cell (i, j) spans x from 0.625·i to 0.625·(i + 1) m and y from 0.625·j to 0.625·(j + 1) m")
    rows = [ln for ln in text.splitlines() if len(ln) == 64 and ln[:6].strip().lstrip("-").isdigit()]
    assert len(rows) == 22 and rows[0].startswith("  -16 ") and rows[-1].startswith("    5 ")   # j downwards, as on the canvas
    row = rows[16 - 4]                                     # j = -4: F1-01, core-1, F1-03 with its entrance cell, F1-04, core-2
    assert row[6:].startswith("oooooooooooo########Aaaaaaabbbbbbbb") and row[6 + 35] == "B"
    assert "a | b: the vertical wall on x = -1.25 m, between the columns i = -3 (a) and i = -2 (b), j from -16 to 5 (22 cells)." in text
    assert ('east {"op": "take", "apartment": "F1-03", "rect": [-2, -16, -2, 5]}; '
            'west {"op": "take", "apartment": "F1-04", "rect": [-3, -16, -3, 5]}.') in text
    # an L-shaped shared wall: F3-05 and F3-06 meet on x = 13.75 m and on y = -2.5 m
    walls_ = SE.shared_walls(SE._FloorView(t2core["sub"], t2core["doc"], SE.job_units(t2core["sub"], ["F3-05", "F3-06"]), 2))
    assert sorted((w["axis"], w["at"], w["k0"], w["k1"]) for w in walls_) == [("h", -2.5, 15, 21), ("v", 13.75, -16, -5)]
    h = next(w for w in walls_ if w["axis"] == "h")
    assert h["steps"] == {"down": {"op": "take", "apartment": "F3-05", "rect": [15, -4, 21, -4]},
                          "up": {"op": "take", "apartment": "F3-06", "rect": [15, -5, 21, -5]}}
    assert agent(t2core, [h["steps"]["up"]], job=["F3-05", "F3-06"])["problems"] == []   # a ready-made step holds
