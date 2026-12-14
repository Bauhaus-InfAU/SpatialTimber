"""The measure families `plan2` and `furn2` (docs/open_walls.md sections 3 and 4; package P1a, handover H116) on plans
measured by hand, on H111's readings of the plan P1 and the architect's J22-A and J27-A of F1-05 (`tests/unit/plan2_fixture.py`).

- The toy plan of open_walls.md 1.3 (a kitchen open to the living room, a free wall hanging from the facade): every
  value worked out by hand.
- The same plan with the hall open to the living room (open point 6: the hall counts as part of the day zone).
- Doors read as geom reads them: a one-side door at the end of its boundary and a point door at the boundary's end do
  not join; a one-side door inside a run of 3 and a point door inside its run do; a door naming rooms its side does not
  lie between joins nothing.
- P1 today gives geom's door tree D01, qual's depths and, at a panel of 0, furn's request; its readings (a), (b) and
  (d) give the spaces, separation and walk-through of open point 6, the open lengths and the free walls; J22-A and J27-A
  give furn's request at a panel of 0 (J27-A through the lift).
- The clear room (AP49, H127): furn2's request at the tools' panel has every room inside its walls, the door points on
  both faces, the entrance and the windows on the face inside, an opening's point kept; plan2's clear areas and widths.
- `furn2.report_of` builds `check.furnish_layout`'s report; versions, `attach` and `paths.json` cover the records.
"""
from __future__ import annotations

import copy
import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc import plan2 as P
from stc.archive import doors as D
from stc.evals.measures import furn as FN
from stc.evals.measures import furn2 as F2
from stc.evals.measures import geom as GM
from stc.evals.measures import plan2 as P2
from stc.evals.measures import qual as QM
from stc.floorplan import brief as B

sys.path.insert(0, str(Path(__file__).resolve().parent))
import plan2_fixture as FX  # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
G = 0.625
P1_SHAPE = "ca9de350f9c970d9113b3e143359e1a1e9e07ce6a76a529f91a2e6191d55f31a"
F105_BRIEF = Path(__file__).resolve().parents[1] / "integration" / "zones_fixtures" / "J1_F1-05.brief.json"


def door(room, frm, ats):
    return [{"room": room, "from": frm, "at": list(a)} for a in ats]


def toy_brief(W=6, H=4) -> dict:
    """W x H cells, the entrance wall on the south side from x 0 to 2, facades north and east, party walls elsewhere."""
    return {"format": "floorplan-designer-brief@1", "id": "toy-h116", "grid_m": G, "outline": {"rows": ["." * W] * H},
            "edges": [{"kind": "core", "side": "S", "line": 0, "from": 0, "to": 2}, {"kind": "party", "side": "S", "line": 0, "from": 2, "to": W},
                      {"kind": "facade", "side": "N", "line": H, "from": 0, "to": W}, {"kind": "facade", "side": "E", "line": W, "from": 0, "to": H},
                      {"kind": "party", "side": "W", "line": 0, "from": 0, "to": H}],
            "entrance_wall": [{"side": "S", "line": 0, "from": 0, "to": 2}], "apartment_type": "2r"}


@pytest.fixture(scope="module")
def toy_shape():
    shape, fit, _notes = B.shape_of(toy_brief())
    assert not fit, fit
    return shape


def measured(plan: dict, shape: dict, panel_m=None):
    """(doc, geom record, plan2 record) of a plan given in the shape's frame (the clear room of `panel_m`, default the
    tools' panel)."""
    plan = {k: copy.deepcopy(plan[k]) for k in ("grid", "legend", "doors", "open", "walls") if k in plan}
    doc = {"layout": plan, "W": shape["W"], "H": shape["H"]}
    g = GM.measure(doc, shape, "id")
    assert g["parse"]["ok"], g["parse"]
    return doc, g, P2.measure(doc, shape, "id", g, panel_m)


def rooms_by(p: dict) -> dict:
    return {r["char"]: r for r in p["rooms"]}


# ── the toy plan of open_walls.md 1.3, by hand ──

def test_toy_plan_by_hand(toy_shape):
    _doc, g, p = measured(FX.TOY, toy_shape)
    a, r = p["apartment"], rooms_by(p)
    assert p["not_computable"] == {}
    # the pieces: two doors of 2 sides, one opening of 2 sides (the whole kitchen side), one free wall of 1 side
    assert [(d["room"], d["from"], d["kind"], d["sides"], d["point"], d["joins"]) for d in a["doors"]] == [
        ("a", "h", "piece", 2, [3.0, 2.0], True), ("b", "h", "piece", 2, [4.0, 1.0], True)]
    assert a["openings"] == [{"rooms": ["a", "k"], "a": [2, 2], "b": [2, 4], "sides": 2, "wall_before": 0, "wall_after": 0}]
    assert a["open_pairs"] == [{"rooms": ["a", "k"], "longest_grids": 2, "point_m": [1.25, 1.875], "sides": 2, "pieces": 1}]
    assert a["free_walls"] == [{"room": "a", "a": [4, 3], "b": [4, 4], "sides": 1}]
    # the graph: entrance -> h (1 door), h -> a and h -> b (1 door each), a -> k (an opening, 0 doors)
    assert a["entrance_room"] == "h" and a["entrance_into_hub"] is True
    assert a["tree"] == {"a": "h", "b": "h", "h": "entrance", "k": "a"}
    assert {c: x["entered_by"] for c, x in r.items()} == {"a": "door", "b": "door", "h": "entrance", "k": "open"}
    assert {c: x["door_depth"] for c, x in r.items()} == {"a": 2, "b": 2, "h": 1, "k": 2}
    assert a["reached_all"] is True and a["reached_all_through_circulation"] is True and a["unreached"] == []
    assert a["graph_is_tree"] is True and a["n_connections"] == 4
    assert a["spaces"] == [["a", "k"], ["b"], ["h"]]
    assert r["k"]["space"] == ["a", "k"] and r["k"]["open_to"] == ["a"]
    # separation: the bedroom is reached through the hall alone; walk-through: none (the kitchen is in the living room's space)
    assert r["b"]["separated"] is True and a["separation_clean"] is True and a["not_separated"] == []
    assert a["walk_through_rooms"] == [] and a["n_walk_through"] == 0
    # the bedroom shares 2 wall sides with the living room
    assert a["sleeping_beside_day"] == {"b": ["a"]} and a["sleeping_beside_day_open"] == {}
    # walls: h-k 2, h-a 2 (door), a-b 2, h-b 2 (door) = 8 sides between rooms, the free wall 1, the room line k-a 2
    assert (a["interior_wall_sides"], a["open_sides"], a["free_wall_sides"]) == (9, 2, 1)
    assert (a["interior_wall_m"], a["open_m"], a["free_wall_m"]) == (5.625, 1.25, 0.625)
    assert a["interior_wall_m_per_m2"] == pytest.approx(5.625 / (24 * G * G))
    # the kitchen opens 2 grids onto the living room: a closed kitchen with a doorway (open_walls.md 2.4)
    assert a["kitchens"] == {"k": {"kind": "closed", "opening_grids": 2, "opens_onto": "a", "toward": {"a": 2}}}
    assert a["open_kitchens"] == []
    # privacy: the living room and the bedroom both 2 doors deep
    assert a["privacy"] == {"living_depth": 2, "bedroom_depths": {"b": 2}, "n_bedrooms": 1, "bedroom_depth_min": 2, "bedroom_depth_mean": 2.0,
                            "bedroom_depth_max": 2, "privacy_gradient": False, "unreachable_rooms": []}
    assert {c: (x["n_doors"], x["n_doors_entering"], x["door_sides"], x["n_openings"]) for c, x in r.items()} == {
        "a": (1, 1, [2], 1), "b": (1, 1, [2], 0), "h": (3, 1, [2, 2], 0), "k": (0, 0, [], 1)}
    assert a["rooms_with_several_doors"] == []
    # the Furnisher's door points: per room in letter order its tree edge (a, b, h, k)
    assert a["furnisher_doors_m"] == [{"point_m": [1.875, 1.25], "edge": "door 0", "room": "a"},
                                      {"point_m": [2.5, 0.625], "edge": "door 1", "room": "b"},
                                      {"point_m": [0.625, 0.0], "edge": "entrance", "room": "h"},
                                      {"point_m": [1.25, 1.875], "edge": "open a-k", "room": "k"}]
    assert g["apartment"]["entrance_point_m"] == [0.625, 0.0]


def test_hall_open_to_the_living_room(toy_shape):
    """Open point 6: the hall open to the living room is part of the day zone, so the bedroom off the hall is neither
    separated nor reached without walking through a habitable space."""
    m = P.read(FX.TOY)
    plan = P.write(P.with_states(m, {"open": P.sides_between((2, 2), (4, 2))}))
    _doc, _g, p = measured(plan, toy_shape)
    a, r = p["apartment"], rooms_by(p)
    assert [d["room"] for d in a["doors"]] == ["b"]
    assert a["spaces"] == [["a", "h", "k"], ["b"]]
    assert a["tree"] == {"a": "h", "b": "h", "h": "entrance", "k": "a"}
    assert {c: x["door_depth"] for c, x in r.items()} == {"a": 1, "b": 2, "h": 1, "k": 1}
    assert r["b"]["separated"] is False and a["not_separated"] == ["b"] and a["separation_clean"] is False
    assert a["walk_through_rooms"] == ["b"]
    assert a["sleeping_beside_day"] == {"b": ["a"]}
    assert (a["interior_wall_sides"], a["open_sides"]) == (7, 4)
    assert a["graph_is_tree"] is True


def test_doors_read_as_geom_reads_them():
    """Doors of one entry are point doors in geom's sense: they join only inside a run of at least 2 grids, at least
    0.75 grid from both ends."""
    shape, fit, _ = B.shape_of(toy_brief())
    assert not fit
    plan = {"grid": ["aaabbb", "aaabbb", "hhhhhh", "hhhhhh"], "legend": {"a": "Bedroom", "b": "Children", "h": "Corridor"},
            "doors": (door("h", "entrance", [(0.5, 0), (1.5, 0)]) + door("a", "h", [(0.5, 2)]) + door("b", "h", [(4.5, 2)])
                      + door("a", "b", [(3, 3)]) + door("a", "h", [(3, 2)]) + door("b", "h", [(1.5, 2)]))}
    _doc, g, p = measured(plan, shape)
    a, r = p["apartment"], rooms_by(p)
    got = [(d["index"], d["kind"], d["room"], d["from"], d["sides"], d["joins"], d["why_not"]) for d in a["doors"]]
    assert got == [(0, "piece", "a", "h", 1, False, "lies closer than 0.75 grid to the end of its boundary"),
                   (1, "piece", "b", "h", 1, True, None),
                   (2, "point", "a", "b", None, True, None),
                   (3, "point", "a", "h", None, False, "lies closer than 0.75 grid to the end of its boundary"),
                   (4, "piece", "b", "h", 1, False, "lies on no boundary of 'b' and 'h'")]
    # geom reads each door so (`usable`, `point_m`); geom groups every entry of one room and `from` into one door, so each
    # door is compared in a plan of its own (every committed placement has one door per room and `from`: the parity test)
    for d in a["doors"]:
        alone = dict(plan, doors=plan["doors"][:2] + [plan["doors"][i] for i in d["entries"]])
        _doc1, g1, p1 = measured(alone, shape)
        (gd,) = [x for x in g1["doors"] if x["kind"] == "interior"]
        (pd,) = p1["apartment"]["doors"]
        assert (pd["joins"], pd["point_m"]) == (gd["usable"], gd["point_m"]) == (d["joins"], d["point_m"]), d
    assert a["doors_not_joining"] == [0, 3, 4] and a["n_doors"] == 2
    # the bedroom is reached through the children's room only
    assert a["tree"] == {"a": "b", "b": "h", "h": "entrance"}
    assert {c: x["door_depth"] for c, x in r.items()} == {"a": 3, "b": 2, "h": 1}
    assert a["reached_all"] is True and a["reached_all_through_circulation"] is False
    assert a["not_reached_through_circulation"] == ["a"]
    assert r["a"]["separated"] is False and r["b"]["separated"] is True
    assert a["walk_through_rooms"] == ["a"]
    assert a["graph_is_tree"] is True
    assert (a["interior_wall_sides"], a["open_sides"], a["free_wall_sides"]) == (8, 0, 0)
    assert a["furnisher_doors_m"] == [{"point_m": [1.875, 1.875], "edge": "door 2", "room": "a"},
                                      {"point_m": [2.8125, 1.25], "edge": "door 1", "room": "b"},
                                      {"point_m": [0.625, 0.0], "edge": "entrance", "room": "h"}]


# ── H111's readings of P1, J22-A and J27-A ──

@pytest.fixture(scope="module")
def p1():
    brief = B.from_archive(P1_SHAPE, ROOT, record="P1")
    shape, fit, _ = B.shape_of(brief)
    assert not fit, fit
    today = FX.p1()
    return shape, today, FX.p1_readings(today)


@pytest.fixture(scope="module")
def f105():
    shape, fit, _ = B.shape_of(json.loads(F105_BRIEF.read_text(encoding="utf-8")))
    assert not fit, fit
    return shape


def _furn_requests(doc, shape, g, p, panel_m=None):
    res, _ = FN.furnisher_input(doc, shape, "id", g)
    inp, _ = F2.furnisher_input(doc, shape, "id", g, p, panel_m)
    return FN.request_of(res, shape["type"]), F2.request_of(inp, shape["type"])


def test_p1_today_is_read_as_today(p1):
    shape, today, _rd = p1
    doc, g, p = measured(today, shape)
    a, r = p["apartment"], rooms_by(p)
    assert a["tree"] == {x["char"]: x["entered_from"] for x in g["rooms"]}            # geom's door tree D01
    q = QM.measure(doc, shape, "id", g)
    assert {c: x["door_depth"] for c, x in r.items()} == {x["char"]: x["door_depth"] for x in q["rooms"]}
    assert a["privacy"] == {k: q["apartment"]["privacy"][k] for k in a["privacy"]}
    assert a["walk_through_rooms"] == sorted(q["apartment"]["rooms_entered_through_habitable"])
    assert a["separation_clean"] == q["apartment"]["zoning_clean"]
    assert a["spaces"] == [["b"], ["c"], ["h"], ["k", "l"], ["t"]]
    assert a["kitchens"]["k"]["kind"] == "open" and r["k"]["type"] == "Kitchen" and r["k"]["type_drawn"] == "Open kitchen"
    assert (a["interior_wall_m"], a["open_m"], a["free_wall_m"]) == (20.0, 5.0, 0.0)
    assert [o["sides"] for o in a["openings"]] == [4, 4]                                # the open side turns a corner
    old, new = _furn_requests(doc, shape, g, p, 0)
    assert new == old                                                                   # a panel of 0: furn's request, the cache is hit


def test_p1_readings(p1):
    shape, _today, rd = p1
    out = {}
    for k in ("a", "b", "d"):
        doc, g, p = measured(rd[k], shape)
        out[k] = (doc, g, p)
        a = p["apartment"]
        assert a["spaces"] == [["b"], ["c"], ["h", "k", "l"], ["t"]], k
        assert a["tree"] == {"b": "h", "c": "h", "h": "entrance", "k": "h", "l": "h", "t": "h"}, k
        assert {c: x["door_depth"] for c, x in rooms_by(p).items()} == {"b": 2, "c": 2, "h": 1, "k": 1, "l": 1, "t": 2}, k
        # the hall is part of the day zone: the bedrooms are not separated and every room off the hall is walked through
        assert a["not_separated"] == ["b", "c"] and a["walk_through_rooms"] == ["b", "c", "t"], k
        assert a["reached_all_through_circulation"] is True and a["graph_is_tree"] is False, k     # hall, kitchen, living: a loop
        assert a["kitchens"]["k"]["kind"] == "open" and a["open_kitchens"] == ["k"], k
        assert [d["room"] for d in a["doors"]] == ["b", "c", "t"], k
    lens = {k: (v[2]["apartment"]["interior_wall_m"], v[2]["apartment"]["open_m"], v[2]["apartment"]["free_wall_m"]) for k, v in out.items()}
    assert lens == {"a": (16.25, 8.75, 0.0), "b": (18.75, 6.25, 0.0), "d": (20.625, 8.75, 4.375)}
    # (b): 2.5 m from the hall (2 sides to the living room, 2 to the kitchen), the kitchen keeps 1.25 m of wall on the living side
    assert out["b"][2]["apartment"]["openings"] == [
        {"rooms": ["k", "l"], "a": [6, 6], "b": [10, 6], "sides": 4, "wall_before": 0, "wall_after": 0},
        {"rooms": ["h", "l"], "a": [4, 10], "b": [6, 10], "sides": 2, "wall_before": 0, "wall_after": 0},
        {"rooms": ["h", "k"], "a": [6, 10], "b": [8, 10], "sides": 2, "wall_before": 0, "wall_after": 2},
        {"rooms": ["k", "l"], "a": [6, 6], "b": [6, 8], "sides": 2, "wall_before": 0, "wall_after": 2}]
    assert out["d"][2]["apartment"]["free_walls"] == [{"room": "l", "a": [6, 5], "b": [9, 5], "sides": 3},
                                                       {"room": "h", "a": [5, 11], "b": [9, 11], "sides": 4}]
    # the request: the open kitchen's subtype, a point per door and per opened pair (h-k, h-l, k-l)
    doc, g, p = out["a"]
    old, new = _furn_requests(doc, shape, g, p, 0)
    assert [x["subtype"] for x in new["rooms"]] == ["Bedroom", "Children", "Open kitchen", "Living room", "Bathroom"]
    assert [x["edge"] for x in p["apartment"]["furnisher_doors_m"]] == ["door 0", "door 1", "entrance", "open h-k", "open h-l", "door 2", "open k-l"]
    assert len(new["doors"]) == 7 and len(old["doors"]) == 4
    _old, clear = _furn_requests(doc, shape, g, p)
    assert len(clear["doors"]) == 10                                                    # each door on both faces


def test_j22_j27(f105):
    for plan, want in ((FX.J22, {"a": "entrance", "b": "a", "c": "a"}), (FX.J27, {"b": "s", "o": "s", "s": "entrance"})):
        doc, g, p = measured(plan, f105)
        a = p["apartment"]
        assert a["tree"] == want
        assert a["tree"] == {x["char"]: x["entered_from"] for x in g["rooms"]}
        q = QM.measure(doc, f105, "id", g)
        assert {c: x["door_depth"] for c, x in rooms_by(p).items()} == {x["char"]: x["door_depth"] for x in q["rooms"]}
        assert a["walk_through_rooms"] == sorted(q["apartment"]["rooms_entered_through_habitable"])
        old, new = _furn_requests(doc, f105, g, p, 0)
        assert new == old
    _doc, _g, p = measured(FX.J27, f105)
    assert p["apartment"]["kitchens"] == {"o": {"kind": "open", "opening_grids": 5, "opens_onto": "s", "toward": {"s": 5}}}
    assert p["apartment"]["spaces"] == [["b"], ["o", "s"]]


# ── the clear room (AP49, H127) ──

def test_toy_plan_inside_the_walls_by_hand(toy_shape):
    _doc, g, p = measured(FX.TOY, toy_shape)
    r = rooms_by(p)
    # every room 0.075 m in from each walled side; the living room keeps its side open to the kitchen; its free wall,
    # from the facade down to one grid above the wall to the hall, is cut out and leaves a neck of 1 - 0.12 grid under
    # its end, the living room's clear width
    assert {c: (x["clear_area_m2"], x["clear_rect_m"], x["clear_width_grids"], x["clear_width_m"]) for c, x in r.items()} == {
        "a": (2.585, [2.425, 1.1], 0.88, 0.55), "b": (1.21, [1.1, 1.1], 1.76, 1.1), "h": (2.585, [2.35, 1.1], 1.76, 1.1),
        "k": (1.2925, [1.175, 1.1], 1.76, 1.1)}
    assert r["a"]["clear_aspect"] == round(2.425 / 1.1, 6) and r["b"]["clear_aspect"] == 1.0
    assert p["apartment"]["panel_m"] == P.PANEL_M == 0.15 and p["apartment"]["clear_area_m2"] == 7.6725
    # a panel of 0: geom's area (to its 3 decimals), rectangle, aspect and width (the free wall then takes nothing)
    _doc, g0, p0 = measured(FX.TOY, toy_shape, 0)
    for x in g0["rooms"]:
        y = rooms_by(p0)[x["char"]]
        assert y["clear_area_m2"] == round(x["cells"] * G * G, 6) and round(y["clear_area_m2"], 3) == x["area_m2"], x["char"]
        assert (y["clear_rect_m"], y["clear_aspect"], y["clear_width_grids"]) == (
            [x["bbox_w_grids"] * G, x["bbox_h_grids"] * G], x["aspect"], x["min_width_grids"]), x["char"]


def test_the_clear_width_takes_a_step_at_an_opening_as_no_neck():
    """A kitchen opening 2 grids onto the living room along a line whose other 2 grids are wall: the clear outline steps
    by half a panel there, which is no narrow part of the room; the kitchen is 3 grids deep between walls (2.76 clear)."""
    grid = ["kkkkllll", "kkkkllll", "kkkkllll", "llllllll", "llllllll", "hhhhbbbb", "hhhhbbbb"]
    plan = {"grid": grid, "legend": {"k": "Kitchen", "l": "Living room", "h": "Corridor", "b": "Bedroom"}, "doors": [],
            "open": [{"rooms": ["k", "l"], "at": [0.5, 4]}, {"rooms": ["k", "l"], "at": [1.5, 4]}]}
    m = P.read(plan)
    assert P2.stepped_open_sides(m, "k") == [("h", 4, 0), ("h", 4, 1)]
    c = P2.clear_measures(m, ["k"])["k"]
    assert c["clear_width_grids"] == 2.76 and c["clear_rect_m"] == [round(3.76 * G, 6), round(2.88 * G, 6)]
    assert P2.clear_width(P.clear_parts(m, "k")) == 1.88       # taken literally, the step would be a neck of 1.88 grids


def test_the_clear_request_puts_rooms_doors_and_windows_on_the_faces(toy_shape):
    doc, g, p = measured(FX.TOY, toy_shape)
    res, _ = FN.furnisher_input(doc, toy_shape, "id", g)
    inp, _ = F2.furnisher_input(doc, toy_shape, "id", g, p)
    rq = F2.request_of(inp, toy_shape["type"])
    assert inp["panel_m"] == 0.15 and inp["clear_notes"] == []
    # a door between two rooms: one point on each face; the entrance: one on the face inside; the opening: on its line
    assert [x["edge"] for x in p["apartment"]["furnisher_doors_m"]] == ["door 0", "door 1", "entrance", "open a-k"]
    assert rq["doors"] == [[1.875, 1.325], [1.875, 1.175], [2.575, 0.625], [2.425, 0.625], [0.625, 0.075], [1.25, 1.875]]
    by = {r["name"]: r for r in rq["rooms"]}
    old = {r["name"]: r for r in FN.request_of(res, toy_shape["type"])["rooms"]}
    a = by[next(n for n, r in old.items() if r["subtype"] == "Living room")]
    # the living room: walled sides in, the side open to the kitchen (x = 1.25 m) kept, the free wall a notch to (2.5, 1.875)
    assert a["polygon"] == [[1.25, 1.325], [3.675, 1.325], [3.675, 2.425], [2.575, 2.425], [2.575, 1.875], [2.425, 1.875], [2.425, 2.425], [1.25, 2.425]]
    assert a["windows"] == [[2.5, 2.425], [3.675, 1.875]] and a["area"] == 2.585
    # today's winding and first corner (the Furnisher walks the walls in the same order)
    o = old[next(n for n, r in old.items() if r["subtype"] == "Living room")]
    assert a["polygon"][0] == [1.25, 1.325] and o["polygon"][0] == [1.25, 1.25]
    # a panel of 0: furn's rooms, plan2's door points (and the opening's)
    z = F2.request_of(F2.furnisher_input(doc, toy_shape, "id", g, p, 0)[0], toy_shape["type"])
    assert z["rooms"] == FN.request_of(res, toy_shape["type"])["rooms"]
    assert z["doors"] == [x["point_m"] for x in p["apartment"]["furnisher_doors_m"]]


def test_a_free_standing_island_is_noted_and_not_sent():
    shape, fit, _ = B.shape_of(toy_brief(8, 6))
    assert not fit, fit
    doc, g, p = measured(FX._canon(FX.FREE), shape)
    inp, _ = F2.furnisher_input(doc, shape, "id", g, p)
    assert inp["clear_notes"] == ["the clear room of l holds 2 free-standing wall(s) touching no wall; not sent"]
    # the wall hanging from the facade is a notch of the polygon sent
    poly = F2.request_of(inp, shape["type"])["rooms"][0]["polygon"]
    assert [0.55, 3.675] in poly and [0.7, 3.125] in poly


# ── furn2's report, versions, attach and paths ──

def test_furn2_report_equals_furnish_layout(p1):
    shape, today, _rd = p1
    doc, g, p = measured(today, shape)
    res, _ = FN.furnisher_input(doc, shape, "id", g)
    inp, _ = F2.furnisher_input(doc, shape, "id", g, p, 0)          # a panel of 0: the areas E12's report weighs by
    T = D.Toolkit.get()
    F = T.C.furnish
    sent = []
    answers = [{"rooms": [{"score": 40 + 7 * i, "steps": [{"furnitureName": "Bed", "optionCount": i % 2}, {"furnitureName": "Desk", "optionCount": 2}],
                           "warnings": [f"w{i}"]} for i in range(5)]},
               {"rooms": [{"score": 80, "steps": []}, {"error": "no space", "steps": [{"furnitureName": "Bed", "optionCount": 1}]}]},
               {"error": "the engine failed"}]
    orig = F.furnish_one_with_geometry
    try:
        for out in answers:
            F.furnish_one_with_geometry = lambda req, out=out: (sent.append(req), copy.deepcopy(out))[1]
            rep1, _raw = T.C.furnish_layout(D.shape_ctx(shape), res)
            rep2 = F2.report_of(inp, F.furnish_one_with_geometry(F2.request_of(inp, shape["type"])))
            assert rep2 == rep1
    finally:
        F.furnish_one_with_geometry = orig
    assert all(sent[2 * k] == sent[2 * k + 1] for k in range(len(answers)))


def test_versions_pin_what_they_read():
    pv = P2.pins()
    assert P2.version().startswith("plan2@") and len(P2.version()) == len("plan2@") + 16
    assert pv["extra"]["reads"] == {"geom": GM.version()} and pv["extra"]["lift"] == P.LIFT and pv["extra"]["panel_m"] == P.PANEL_M
    # since rebuild R3 the research code it reads is own code (stc.core), pinned with the rest
    assert set(pv["code"]) == {"plan2.py", "plan2_model.py", "geom.py", "doors.py", "topology.py", "core/roomcheck.py",
                               "core/room_rules.py", "core/room_filters.py", "core/occupancy.py", "core/room_config.py"}
    assert "vendored" not in pv
    try:
        fv = F2.pins()
    except FN.FurnisherError as e:
        pytest.skip(f"the Furnisher engine is not here: {e}")
    assert F2.version().startswith("furn2@")
    assert fv["extra"]["reads"] == {"geom": GM.version(), "plan2": P2.version()}
    assert fv["extra"]["furnisher"] == FN.pins()["extra"]["furnisher"] and fv["extra"]["panel_m"] == P.PANEL_M
    assert {k: v for k, v in fv["code"].items() if k.startswith("core/")} == {k: v for k, v in FN.pins()["code"].items() if k.startswith("core/")}


def test_attach_keeps_geom_and_qual_names(p1):
    shape, today, _rd = p1
    _doc, g, p = measured(today, shape)
    m = json.loads(json.dumps(g))
    before = json.loads(json.dumps(m))
    P2.attach(m, P2.record("pl", "h", "h", shape, "id", {"layout": today, "W": shape["W"], "H": shape["H"]}, g, "plan2@test"))
    for r0, r1 in zip(before["rooms"], m["rooms"]):
        assert {k: v for k, v in r1.items() if k != "plan2"} == r0
        assert r1["plan2"]["type"] == ("Kitchen" if r0["type"] == "Open kitchen" else r0["type"])
    assert {k: v for k, v in m["apartment"].items() if k != "plan2"} == before["apartment"]
    assert m["apartment"]["plan2"]["tree"] == p["apartment"]["tree"]


def _resolve(obj, steps):
    for s in steps:
        if not isinstance(obj, dict) or s not in obj:
            return False, None
        obj = obj[s]
    return True, obj


def test_paths_json_covers_the_records(toy_shape, p1):
    paths = json.loads((Path(GM.__file__).parent / "paths.json").read_text(encoding="utf-8"))
    mine = [x for x in paths["paths"] if x["family"] in ("plan2", "furn2")]
    assert {"plan2", "furn2"} <= set(paths["record_layout"])
    assert all(x["status"] == "provided" and x["path"].split(".")[1] in ("plan2", "furn2") for x in mine)
    shape, today, rd = p1
    ms = []
    for plan, sh in ((FX.TOY, toy_shape), (today, shape), (rd["d"], shape)):
        doc, g, p = measured(plan, sh)
        m = P2.attach(json.loads(json.dumps(g)), p)
        inp, nc = F2.furnisher_input(doc, sh, "id", g, p)
        req = F2.request_of(inp, sh["type"])
        fake = {"error": None, "score": 50.0, "complete": True,
                "rooms": [{"char": c, "type": r["type"], "area_m2": r["area_m2"], "score": 50.0, "steps": [["Bed", 1]], "ok": True,
                           "error": None, "warnings": []} for c, r in inp["rooms"].items() if r["furnisher_name"]]}
        # H206: a room with a fallback note, so its path is held (H211: the living room without its dining table and its
        # paths score_without_dining, complete_but_dining, gate_complete, gate_score, dining_table_missing left again)
        fake["rooms"][0]["fallback"] = {"id": "bathtub-160", "label": "x", "penalty": 2, "score_before": 52.0, "pieces": [["Bathtube160", "Bathtube"]]}
        frec = F2.record_from_report({"pl_id": "pl", "hash": "h", "drawn_hash": "h", "shape_id": sh["shape_id"], "sym": "id", "version": "t"},
                                     p, inp, nc, req, FN.request_sha256(req), fake)
        ms.append(F2.attach(m, frec))
    registered = {x["path"] for x in mine}
    for x in mine:
        scope, rest = x["path"].split(".", 1)
        steps = rest.split(".")
        if scope == "apartment":
            assert any(_resolve(m["apartment"], steps)[0] for m in ms), x["path"]
        else:
            assert any(_resolve(r, steps)[0] for m in ms for r in m["rooms"] if r.get(steps[0]) is not None), x["path"]
    # every field the records hold is registered (both directions)
    for m in ms:
        for k in m["apartment"]["plan2"]:
            assert f"apartment.plan2.{k}" in registered, k
        for r in m["rooms"]:
            for k in r["plan2"]:
                if k != "char":
                    assert f"room.plan2.{k}" in registered, k
            if r["furn2"]:
                for k in r["furn2"]:
                    assert f"room.furn2.{k}" in registered, k
        for k in m["apartment"]["furn2"]:
            assert f"apartment.furn2.{k}" in registered, k
