"""Design performance P1 (H102; PERFORMANCE.md 7.1 S2, S4): the issues of each row and its overlay's drawing
items, on a small made-up design whose plan letters differ from the checker's (the values name rooms by the checker's
letters, the issues and items by the plan's), placed in the world by a mirroring frame; the mark (`perfMark.markOf`
in Python), the outline's facts, the coverage and the Check row. Nothing here reads the archive or a project.

Since the second round (PERFORMANCE.md 8, AP46; H123) the items are drawn in one dark grey: a room that kept a coloured
outline, tint or hatch is now a `focus` (it keeps its colour while the rest fades) with a `label`, the dark floor an
`area`, a path a `line` through the rooms' label points with an arrow, the shared walls of a sleeping room a graph
(nodes and edges), the door depths the nodes of the access graph, the window pieces are not drawn; the tests of those
items changed with it. The units each line counts (`perfunits`) are tested here too."""
from __future__ import annotations

import pytest

from stc_studio import overlay as OV

G = 0.625
# y = 2: l l l l b b      Living l (8 cells), Bedroom b (4), Hall h (2), Bath t (2), Kitchen k (2)
# y = 1: l l l l b b
# y = 0: h h t t k k      the entrance into the hall at the bottom left; the facade along the top (N)
PLAN = {"grid": ["llllbb", "llllbb", "hhttkk"],
        "legend": {"l": "Living room", "b": "Bedroom", "h": "Corridor", "t": "Bathroom", "k": "Kitchen"},
        "doors": [{"room": "h", "from": "entrance", "at": [0.5, 0]}, {"room": "l", "from": "h", "at": [1.5, 1]},
                  {"room": "b", "from": "l", "at": [4, 1.5]}, {"room": "t", "from": "h", "at": [2, 0.5]},
                  {"room": "k", "from": "l", "at": [4.5, 1]}]}
FRAME = {"sx": -1, "sy": 1, "ox": 10.0, "oy": 2.0}
BRIEF = {"grid_m": G, "apartment_type": "1r", "extra": {"canonical_frame": {"value": FRAME}},
         "edges": [{"kind": "facade", "side": "N", "line": 3, "from": 0, "to": 6}, {"kind": "core", "side": "S", "line": 0, "from": 0, "to": 6}]}
LETTERS = {"a": "l", "b": "h", "c": "b", "d": "t", "e": "k"}        # checker's letter -> plan's letter
VALUES = {
    "letters": LETTERS,
    "values": {
        "net-floor-area": {"area_m2": 18 * G * G},
        "apartment-type-drawn": {"type": "2r", "briefed_type": "1r", "same_as_briefed": False},
        "apartment-furniture-score": {"score": 88.0, "rooms": {"a": 42.5, "c": 79.0, "e": 100.0}, "rooms_where_a_piece_fits_nowhere": ["a"]},
        "door-tree": {"entered_from": {"a": "b", "b": "entrance", "c": "a", "d": "b", "e": "a"}},
        "zoning-paths": {"count": 1, "rooms": ["c"], "paths": {"c": "entrance>b>a>c"}},
        "walk-through-rooms": {"count": 2, "rooms": ["c", "e"]},
        "wet-rooms-outside-wall": {"n_wet_rooms": 1, "with_outside_wall": 0, "share": 0.0, "rooms": {"d": False}},
        "room-elongation": {"rooms": {"a": 1.0, "c": 2.7, "e": 1.0}, "largest": 2.7},
        "room-corners": {"rooms": {"a": 4, "b": 6, "c": 4, "d": 4, "e": 4}, "rooms_over_4_corners": 1, "largest": 6},
        "door-depth": {"depth": {"b": 1, "a": 2, "c": 2, "d": 2, "e": 3}, "living_depth": 2, "shallowest_sleeping_room": 2},
        "sleeping-beside-day-zone": {"count": 1, "rooms": {"c": ["a", "e"]}},
        "daylight-depth": {"dark_area_m2": 2 * G * G, "dark_share": 2 / 10},
        "hall-daylight": {"hall_area_beyond_m2": 2 * G * G},
    },
    "internals": {"furniture-set": {"a": {"missing": ["Dining"]}}},
    "places": {"dark": {"depth_m": 3.75, "cells": {"l": [[0, 1], [1, 1]], "k": []}, "merged": {},
                        "windows": {"l": [[[0, 3], [4, 3]]], "b": [[[4, 3], [6, 3]]], "k": []}},
               "hall": {"depth_m": 3.75, "cells": {"h": [[0, 0], [1, 0]]}, "windows": {"h": []}}},
    "check": {"valid": False, "target": False, "furnisher": None, "over_max_area": [],
              "failures": [{"rule": "R2", "title": "minimum room area", "room": "k", "room_type": "Kitchen", "from": None, "kind": None,
                            "value": 5.9, "param": 6, "missing": None, "extra": None, "failed": [], "text": "R2 room 'k' (Kitchen) 5.9 m2 < 6 m2"}]},
}
T_LOWER0 = {"better": "lower", "value": 0.0, "range": None, "unit": "", "words": "at most 0", "factor": 1}
T_FURN = {"better": "higher", "value": 90.0, "range": None, "unit": "", "words": "at least 90", "factor": 1}
T_ELONG = {"better": "lower", "value": 2.5, "range": None, "unit": "", "words": "at most 2.5", "factor": 1}
T_WET = {"better": "higher", "value": 100.0, "range": None, "unit": "%", "words": "at least 100 %", "factor": 0.01}


def W(x, y):
    return [round(FRAME["sx"] * (x * G + FRAME["ox"]), 4), round(FRAME["sy"] * (y * G + FRAME["oy"]), 4)]


@pytest.fixture
def d():
    return OV.Design("F9-01", "J1/F9-01/A", VALUES, PLAN, BRIEF, None)


def of(line, d, target=None, geometry=True):
    return OV.issues_of(line, d, target, {}, geometry=geometry)


# ------------------------------------------------------------------------------------------------- the mark --

@pytest.mark.parametrize("value, target, mark", [
    (0, T_LOWER0, "good"), (1, T_LOWER0, "bad"), (95, T_FURN, "good"), (87, T_FURN, "ok"), (81, T_FURN, "ok"), (80.9, T_FURN, "bad"),
    (2.4, T_ELONG, "good"), (2.7, T_ELONG, "ok"), (2.76, T_ELONG, "bad"), (1.0, T_WET, "good"), (0.95, T_WET, "ok"), (0.0, T_WET, "bad"),
    (5, {"better": "range", "value": None, "range": [4, 6], "factor": 1}, "good"), (6.5, {"better": "range", "range": [6, 4], "factor": 1}, "ok"),
    (None, T_FURN, "none"), (True, T_FURN, "none"), (3, None, "none"), (3, dict(T_FURN, factor=None), "none"),
])
def test_the_mark_is_perfmarks_rule(value, target, mark):
    assert OV.mark_of(value, target) == mark


# ------------------------------------------------------------------------------------------ issues and items --

def test_rooms_are_named_by_the_plans_letters_and_the_drawings_names(d):
    issues, _ = of("apartment-furniture-score", d, T_FURN)
    assert [(i["room"], i["words"], i["kind"], i["value"]) for i in issues] == [
        ({"key": "l", "name": "Living room"}, "Living: no place for Dining (42.5)", "bad", 42.5),
        ({"key": "b", "name": "Bedroom"}, "Bedroom: 79 of 100", "warn", 79.0)]
    assert all(i["line"] == "apartment-furniture-score" and i["apartment"] == "F9-01" and i["design"] == "J1/F9-01/A" for i in issues)


def test_furnishability_focuses_the_rooms_below_100_and_labels_them(d):
    # AP46: no tinted room; the room keeps its colour (focus) and carries its words at its label point (world metres)
    _, items = of("apartment-furniture-score", d, T_FURN)
    drawn, focus = OV.split_focus(items)
    assert focus == [{"apartment": "F9-01", "room": {"key": "l", "name": "Living room"}}, {"apartment": "F9-01", "room": {"key": "b", "name": "Bedroom"}}]
    # every scored room carries its score: the rooms at 100 first (no issue of theirs), then the issues' rooms
    *full, living, bed = drawn
    assert full and all(x["draw"] == "label" and x["issue"] is None and x["kind"] == "note" and x["text"] == "100" for x in full)
    assert living["draw"] == "label" and living["issue"] == 0 and living["text"].endswith(" \u00b7 no place for Dining") and living["at"] == W(1.5, 1.5)
    assert living["text"].split(" ")[0].replace(".", "").isdigit(), "the score first"
    assert bed["draw"] == "label" and bed["issue"] == 1 and bed["text"] == "79" and bed["at"] == W(4.5, 1.5)


def test_check_issues_in_the_edit_cards_words(d):
    issues, items = of("check", d)
    assert [(i["room"], i["words"], i["kind"]) for i in issues] == [({"key": "k", "name": "Kitchen"}, "Kitchen: 5.9 m², at least 6 m²", "bad")]
    drawn, focus = OV.split_focus(items)
    assert focus == [{"apartment": "F9-01", "room": {"key": "k", "name": "Kitchen"}}]
    assert drawn[0]["draw"] == "label" and drawn[0]["text"] == "5.9 m², at least 6 m²" and drawn[0]["at"] == W(4.5, 0.5)
    assert OV.apartment_mark("check", d, None) == "bad" and OV.apartment_value("check", d) == (False, False)


def test_separation_draws_the_way_from_the_entrance_through_the_rooms_and_doors(d):
    # AP46: the way passes each room's label point and each door's middle, an arrow at its end; the crossed day room
    # keeps its colour with the sleeping room (no tint)
    issues, items = of("zoning-paths", d, T_LOWER0)
    (i,) = issues
    assert i["words"] == "Bedroom: through Living (entrance, Hall, Living, Bedroom)" and i["kind"] == "bad"
    assert [r["key"] for r in i["rooms"]] == ["h", "l"]
    drawn, focus = OV.split_focus(items)
    ent = next(x for x in drawn if x["draw"] == "entrance")
    assert ent["at"] == W(0.5, 0) and ent["room"]["key"] == "h"
    (way,) = [x for x in drawn if x["draw"] == "line"]
    assert way["points"] == [W(0.5, 0), W(0.5, 0.5), W(1.5, 1), W(1.5, 1.5), W(4, 1.5), W(4.5, 1.5)]
    assert way["arrow"] is True and way["dash"] is False and way["issue"] == 0 and way["room"]["key"] == "b"
    assert [f["room"]["key"] for f in focus] == ["b", "l"]


def test_walk_through_focuses_the_rooms_reached_only_through_another_and_draws_their_ways(d):
    # AP46: the walk-through rooms keep their colour (the room walked through is no longer hatched); a way to each
    issues, items = of("walk-through-rooms", d, T_LOWER0)
    assert [i["words"] for i in issues] == ["Bedroom: through Living", "Kitchen: through Living"]
    drawn, focus = OV.split_focus(items)
    assert [f["room"]["key"] for f in focus] == ["b", "k"]
    ways = [x for x in drawn if x["draw"] == "line"]
    assert [w["room"]["key"] for w in ways] == ["b", "k"] and all(w["arrow"] for w in ways)
    assert ways[1]["points"] == [W(0.5, 0), W(0.5, 0.5), W(1.5, 1), W(1.5, 1.5), W(4.5, 1), W(4.5, 0.5)]


def test_a_bath_behind_a_studio_without_a_hall_is_named():
    plan = {"grid": ["sstt"], "legend": {"s": "Studio", "t": "Bathroom"}, "doors": [{"room": "s", "from": "entrance", "at": [0.5, 0]}, {"room": "t", "from": "s", "at": [2, 0.5]}]}
    vals = {"letters": {"a": "s", "b": "t"}, "values": {"walk-through-rooms": {"count": 1, "rooms": ["b"]},
                                                       "door-tree": {"entered_from": {"a": "entrance", "b": "a"}}}}
    issues, _ = of("walk-through-rooms", OV.Design("F9-02", "J1/F9-02/A", vals, plan, BRIEF), T_LOWER0)
    assert [i["words"] for i in issues] == ["Bath: through Studio (a studio without a hall)"]


def test_wet_rooms_with_the_facade_of_the_brief(d):
    issues, items = of("wet-rooms-outside-wall", d, T_WET)
    assert [(i["room"]["key"], i["words"], i["kind"]) for i in issues] == [("t", "Bath: no outside wall", "bad")]
    drawn, focus = OV.split_focus(items)
    assert [f["room"]["key"] for f in focus] == ["t"]
    assert [x["text"] for x in drawn if x["draw"] == "label"] == ["no outside wall"]
    (fac,) = [x for x in drawn if x["draw"] == "line"]
    assert fac["points"] == [W(0, 3), W(6, 3)] and fac["issue"] is None and fac["arrow"] is False and fac["room"] is None


def test_room_proportions_mark_the_rooms_beyond_the_target_and_label_every_room(d):
    issues, items = of("room-elongation", d, T_ELONG)
    assert [(i["room"]["key"], i["words"], i["kind"]) for i in issues] == [("b", "Bedroom: 2.7 : 1 (at most 2.5)", "warn")]
    drawn, focus = OV.split_focus(items)
    assert [f["room"]["key"] for f in focus] == ["b", "k", "l"]
    labels = {x["room"]["key"]: x for x in drawn}
    assert set(labels) == {"l", "b", "k"} and labels["b"]["issue"] == 0 and labels["l"]["issue"] is None
    assert labels["l"]["angle"] == 0 and labels["b"]["angle"] == 0 and labels["b"]["text"] == "2.7 : 1"
    issues, _ = of("room-elongation", d, None)
    assert [(i["room"]["key"], i["kind"]) for i in issues] == [("b", "note")]


def test_sleeping_beside_the_day_zone_draws_the_graph_of_shared_walls_and_doors(d):
    # AP46: the graph replaces the shared walls drawn red: a node on every room (big for sleeping and day rooms), an
    # edge from the sleeping room to every room it shares a cell side with; the sleeping and day rooms keep their colour
    issues, items = of("sleeping-beside-day-zone", d)
    assert [(i["room"]["key"], i["words"], [r["key"] for r in i["rooms"]]) for i in issues] == [("b", "Bedroom: wall to Kitchen and Living", ["k", "l"])]
    drawn, focus = OV.split_focus(items)
    edges = [x for x in drawn if x["draw"] == "line"]
    assert [(e["points"], e["issue"]) for e in edges] == [([W(4.5, 1.5), W(4.5, 0.5)], 0), ([W(4.5, 1.5), W(1.5, 1.5)], 0)]
    nodes = {x["room"]["key"]: x["big"] for x in drawn if x["draw"] == "node"}
    assert nodes == {"b": True, "h": False, "k": True, "l": True, "t": False}
    assert [f["room"]["key"] for f in focus] == ["b", "k", "l"]


def test_dark_floor_is_an_area_and_its_room_keeps_its_colour(d):
    # AP46: the dark cells are an area (rounded dark grey hatch on the page); the window pieces are no longer drawn
    issues, items = of("daylight-depth", d)
    assert [(i["room"]["key"], i["words"], i["value"], i["kind"]) for i in issues] == [("l", "Living: 0.8 m² dark", round(2 * G * G, 4), "note")]
    drawn, focus = OV.split_focus(items)
    (area,) = drawn
    assert area["draw"] == "area" and area["area_m2"] == round(2 * G * G, 4) and area["text"] == "0.8 m²" and area["issue"] == 0
    assert sorted(map(tuple, area["rings"][0])) == sorted(map(tuple, [W(0, 1), W(2, 1), W(2, 2), W(0, 2)]))
    assert [f["room"]["key"] for f in focus] == ["l"]
    hall, hitems = of("hall-daylight", d)
    assert [i["words"] for i in hall] == ["Hall: 0.8 m² more than 3.75 m from an outside wall"]
    assert [x["draw"] for x in hitems] == ["focus", "area"]


def test_shapes_privacy_and_the_type_as_drawn(d):
    issues, items = of("room-corners", d)
    assert [i["words"] for i in issues] == ["Hall: 6 corners"]
    drawn, focus = OV.split_focus(items)
    (dots,) = [x for x in drawn if x["draw"] == "dots"]       # the corners of the hall's cells (2 cells: 4 corners)
    assert sorted(map(tuple, dots["points"])) == sorted(map(tuple, [W(0, 0), W(2, 0), W(2, 1), W(0, 1)])) and dots["issue"] == 0
    assert [x["text"] for x in drawn if x["draw"] == "label"] == ["6 corners"] and [f["room"]["key"] for f in focus] == ["h"]
    # AP46: the door depths are the nodes of the access graph (an edge through every door's middle, the entrance's square)
    issues, items = of("door-depth", d)
    assert [i["words"] for i in issues] == ["Bedroom: 2 doors deep, the living room 2"]
    drawn, focus = OV.split_focus(items)
    assert {x["room"]["key"]: x["text"] for x in drawn if x["draw"] == "node"} == {"h": "1", "l": "2", "b": "2", "t": "2", "k": "3"}
    assert {x["room"]["key"] for x in drawn if x["draw"] == "node" and x["big"]} == {"b"} and [f["room"]["key"] for f in focus] == ["b"]
    edges = [x for x in drawn if x["draw"] == "line"]
    assert len(edges) == 5 and not any(e["dash"] or e["arrow"] for e in edges)       # the entrance and 4 doors
    assert [W(0.5, 0.5), W(1.5, 1), W(1.5, 1.5)] in [e["points"] for e in edges]     # hall to living through its door
    assert next(x for x in drawn if x["draw"] == "entrance")["at"] == W(0.5, 0)
    issues, items = of("apartment-type-drawn", d)
    assert [(i["room"], i["words"]) for i in issues] == [(None, "Drawn as 2r, briefed as 1r")] and items == []


def test_without_geometry_no_items_and_without_a_frame_issues_only(d):
    assert of("zoning-paths", d, T_LOWER0, geometry=False)[1] == []
    nof = OV.Design("F9-01", "J1/F9-01/A", VALUES, PLAN, {"grid_m": G})
    issues, items = of("zoning-paths", nof, T_LOWER0)
    assert len(issues) == 1 and items == []


def test_a_line_that_does_not_apply_has_no_issues(d):
    assert of("north-only-rooms", d) == ([], [])
    assert of("hall-share", d) == ([], [])


def test_items_follow_their_issue_when_the_issues_are_sorted():
    issues = [{"value": 1}, {"value": 3}, {"value": 2}]
    items = [{"issue": 0}, {"issue": 1}, {"issue": 2}, {"issue": None}]
    out_i, out_t = OV._apply_order(issues, items, [1, 2, 0])
    assert [i["value"] for i in out_i] == [3, 2, 1]
    assert [t["issue"] for t in out_t] == [2, 0, 1, None]


def test_issues_of_several_apartments_worst_first():
    a = [{"apartment": "A", "kind": "warn", "value": 90}, {"apartment": "A", "kind": "bad", "value": 40}]
    b = [{"apartment": "B", "kind": "warn", "value": 75}]
    assert [(i["apartment"], i["value"]) for i in OV.merge_issues("apartment-furniture-score", [a, b], T_FURN)] == [("A", 40), ("B", 75), ("A", 90)]
    c = [{"apartment": "C", "kind": "note", "value": 2.0}, {"apartment": "C", "kind": "note", "value": 15.6}]
    assert [i["value"] for i in OV.merge_issues("daylight-depth", [c], None)] == [15.6, 2.0]


# ------------------------------------------------------------------------------ outline facts and coverage --

def test_outline_facts_of_a_brief():
    b = {"grid_m": G, "apartment_type": "2r", "outline": {"rows": ["......", "......"]},
         "edges": [{"kind": "facade", "side": "N", "line": 2, "from": 0, "to": 6}, {"kind": "facade", "side": "E", "line": 6, "from": 0, "to": 1},
                   {"kind": "facade", "side": "S", "line": 0, "from": 0, "to": 2}, {"kind": "party", "side": "W", "line": 0, "from": 0, "to": 2}]}
    f = OV.outline_facts(b)
    assert f == {"type": "2r", "area_m2": 12 * G * G, "facade_m": 9 * G, "directions": ["N", "S"], "kind": "through"}
    assert OV.outline_total({"A": f, "B": dict(f, kind="single", type="1r", area_m2=10.0)})["kinds"] == {"through": 1, "corner": 0, "single": 1, "none": 0}


def ap(apt, state, design=None, **kw):
    return dict({"apartment": apt, "floor": 0, "design": design, "state": state, "fits": None, "preview": False, "draft": False, "stale": False,
                 "values": None, "area": None, "why": None}, **kw)


def test_coverage_counts_every_state_and_type_and_never_counts_unfinished_work():
    aps = [ap("A", "ok", "J1/A/A"), ap("B", "no design"), ap("C", "not fitting", "J1/C/A", why="the outline changed"), ap("D", "computing", "J2/D/A"),
           ap("E", "ok", "draft", draft=True)]
    c = OV.coverage(aps, {"A": "1r", "B": "1r", "C": "2r", "D": "2r", "E": "3r"})
    assert c["designed"] == 3 and c["states"] == {"ok": 2, "no design": 1, "not fitting": 1, "computing": 1, "failed": 0}
    assert c["by_type"] == {"1r": {"apartments": 2, "designed": 1}, "2r": {"apartments": 2, "designed": 1}, "3r": {"apartments": 1, "designed": 1}}
    assert c["without_design"] == ["B"] and c["not_fitting"] == [{"apartment": "C", "design": "J1/C/A", "why": "the outline changed"}]
    assert c["computing"] == ["D"] and c["draft"] == 1


def test_the_check_row(d):
    good = OV.Design("A", "J1/A/A", {"values": {}, "check": {"valid": True, "target": True, "failures": [], "over_max_area": [], "furnisher": None}}, PLAN, BRIEF)
    aps = [ap("A", "ok", "J1/A/A"), ap("F9-01", "ok", "J1/F9-01/A"), ap("B", "no design")]
    row = OV.check_row(aps, {"A": good, "F9-01": d}, {"A": "1r", "F9-01": "1r", "B": "2r"}, {})
    assert row["counts"] == {"apartments": 3, "counted": 2, "valid": 1, "not_valid": 1, "not_judged": 0, "without_design": 1, "not_fitting": 0,
                             "computing": 0, "failed": 0}
    assert [(e["apartment"], e["valid"], e["issues"]) for e in row["per_apartment"]] == [("A", True, 0), ("F9-01", False, 1), ("B", None, 0)]
    assert [i["words"] for i in row["issues"]] == ["Kitchen: 5.9 m², at least 6 m²"] and row["overlay"] is True


def test_the_stored_check_wins_over_the_values_verdict(d):
    d2 = OV.Design("F9-01", "J1/F9-01/A", VALUES, PLAN, BRIEF, {"valid": None, "target": None, "lines": []})
    assert OV.check_verdict(d2) == (None, None) and OV.check_verdict(d) == (False, False)


def test_value_words():
    assert OV.value_words({"words": "percent"}, 0.4211) == "42 %"
    assert OV.value_words({"words": "count", "unit": "rooms"}, 2) == "2"
    assert OV.value_words({"words": "number", "unit": "m²"}, 7.03) == "7.0 m²"       # one decimal, as the edit card writes it
    assert OV.value_words({"words": "number", "unit": ""}, 87.01) == "87.0"
    assert OV.value_words({"words": "number", "unit": ""}, 100) == "100"
    assert OV.value_words(None, False) == "not valid" and OV.value_words(None, None) is None


# ------------------------------------------------------------------------------ the units of a line (AP46, 8.1) --

UNITS_VALUES = dict(VALUES, values=dict(VALUES["values"], **{
    "room-area": {"types": {"a": "Living room", "b": "Corridor", "c": "Bedroom", "d": "Bathroom", "e": "Kitchen"}},
    "room-roles": {"habitable": ["a", "c", "e"]},
    "interior-wall-length": {"m_per_m2": 0.3, "interior_wall_m": 2.1},
    "north-only-rooms": {"count": 1, "rooms": ["c"], "rooms_without_window": ["e"]},
    "daylight-depth": {"dark_area_m2": 2 * G * G, "dark_share": 2 / 10, "max_distance_m": {"a": 4.2, "e": 2.0}},
    "hall-daylight": {"hall_area_beyond_m2": 2 * G * G, "halls": ["b"]},
}))


@pytest.fixture
def du():
    return OV.Design("F9-01", "J1/F9-01/A", UNITS_VALUES, PLAN, BRIEF, None)


def test_the_unit_of_each_line_by_the_plans_letters(du):
    from stc_studio import perfunits as PU
    u = lambda line: PU.units_of(line, du)        # noqa: E731
    assert u("apartment-furniture-score") == [("b", 79.0, None), ("k", 100.0, None), ("l", 42.5, None)]
    assert u("daylight-depth") == [("k", 0.0, None), ("l", round(2 * G * G, 4), None)]          # the rooms measured, dark m² each
    assert u("walk-through-rooms") == [("b", 1, True), ("h", 0, False), ("k", 1, True), ("l", 0, False), ("t", 0, False)]
    assert u("zoning-paths") == [("b", 1, True)]
    assert u("wet-rooms-outside-wall") == [("t", 0.0, True)]
    assert u("room-elongation") == [("b", 2.7, None), ("k", 1.0, None), ("l", 1.0, None)]
    assert u("sleeping-beside-day-zone") == [("b", 1, True)]
    assert u("door-depth") == [] and u("room-corners")[0] == ("b", 4, None)
    assert u("hall-daylight") == [("h", round(2 * G * G, 4), None)]
    assert u("north-only-rooms") == [("b", 1, True), ("l", 0, False)]        # the habitable rooms with a window
    assert u("interior-wall-length") == [(None, round(2.1 / (18 * G * G), 4), None)] and u("check") == [(None, 0.0, True)]
    assert u("hall-share") == []                                             # no value: no unit


def test_a_unit_misses_the_rows_target_read_the_same_per_unit(du):
    from stc_studio import perfunits as PU
    r = PU.row_units("apartment-furniture-score", [du], T_FURN)
    assert (r["unit"], r["units"], r["kind"], r["from"], r["compare"]) == ("room", "rooms", "number", 0, "value")
    assert [(v["room"]["key"], v["value"], v["miss"]) for v in r["values"]] == [("b", 79.0, True), ("k", 100.0, False), ("l", 42.5, True)]
    assert r["target"] == {"better": "higher", "value": 90.0, "range": None}
    w = PU.row_units("walk-through-rooms", [du], T_LOWER0)                  # a count of units: 1 for a unit with the finding
    assert [(v["room"]["key"], v["yes"], v["miss"]) for v in w["values"]] == [("b", True, True), ("h", False, False), ("k", True, True),
                                                                               ("l", False, False), ("t", False, False)]
    assert w["kind"] == "yesno" and w["target"] is None and w["yes"] == "only through another room"
    wet = PU.row_units("wet-rooms-outside-wall", [du], T_WET)               # a share: 0 % for a unit without the wall
    assert [(v["room"]["key"], v["value"], v["yes"], v["miss"]) for v in wet["values"]] == [("t", 0.0, True, True)]
    c = PU.row_units("room-corners", [du], T_LOWER0)                       # rooms over 4 corners at most 0: the edge at 4
    assert c["target"] == {"better": "lower", "value": 4, "range": None}
    assert [(v["room"]["key"], v["miss"]) for v in c["values"] if v["miss"]] == [("h", True)]
    e = PU.row_units("room-elongation", [du], T_ELONG)
    assert [(v["room"]["key"], v["miss"]) for v in e["values"]] == [("b", True), ("k", False), ("l", False)]   # 2.7: ok is a miss
    n = PU.row_units("daylight-depth", [du], None)
    assert all(v["miss"] is None for v in n["values"]) and [v["yes"] for v in n["values"]] == [False, True]   # a finding: dark floor
    chk = PU.row_units("check", [du], None)
    assert [(v["room"], v["value"], v["yes"], v["miss"]) for v in chk["values"]] == [(None, 0.0, True, True)]
    other = PU.row_units("net-floor-area", [du], None, "m²")                  # a line the table does not know: the apartment's number
    assert other["unit"] == "apartment" and other["value_unit"] == "m²" and [v["value"] for v in other["values"]] == [round(18 * G * G, 4)]


def test_a_target_in_other_units_marks_no_unit(du):
    from stc_studio import perfunits as PU
    r = PU.row_units("apartment-furniture-score", [du], dict(T_FURN, factor=None))
    assert all(v["miss"] is None for v in r["values"]) and r["target"] is None


def test_the_daylight_line_is_shown_as_daylight_its_id_and_the_briefs_unchanged():
    """AP62 (H160): the measure `daylight-depth`, "Dark area" in the briefs, is shown as "Daylight" (the panel's row, its
    sentence, the legend chip, the design sheet); every other line by its own title."""
    from stc_studio import perfunits as PU
    assert PU.SHOWN_TITLES == {"daylight-depth": "Daylight"}
    assert PU.shown_title("daylight-depth", "Dark area.") == "Daylight."
    assert PU.shown_title("daylight-depth", "Dark area") == "Daylight"
    assert PU.shown_title("daylight-depth", None) is None
    assert PU.shown_title("walk-through-rooms", "Walk-through rooms.") == "Walk-through rooms."
    assert PU.shown_text("daylight-depth", "Dark area. Where the brief gives the edge kinds") == "Daylight. Where the brief gives the edge kinds"
    assert PU.shown_text("daylight-depth", "No title here at all and a long first sentence that runs on. Then more") == \
        "No title here at all and a long first sentence that runs on. Then more"
    assert PU.shown_text("hall-share", "Circulation share. The hall") == "Circulation share. The hall"
    assert OV.legend_words("Daylight", "daylight-depth", [{"apartment": "A", "issues": 1}], [{"apartment": "A"}]).startswith("Daylight:")


# --------------------------------------------------------------------- the ways from the entrance (2026-12-15) --

def test_access_is_the_archives_routes_in_world_metres(d):
    """The ways the Archive draws (ui's PlanAccessTree and EfficiencyUnder), for the rows in `ACCESS`: the door tree of
    the stored values by the plan's letters, a way to every room from the door its parent is entered by, in the world."""
    from stc.archive import interiors as AI
    assert OV.ACCESS == ("walk-through-rooms", "hall-share")
    acc = OV.access_of(d)
    assert acc["entered_from"] == {"b": "l", "h": "entrance", "k": "l", "l": "h", "t": "h"}      # the plan's letters
    def near(p, q):        # the Archive's routes are rounded to the millimetre
        return abs(p[0] - q[0]) < 1e-3 and abs(p[1] - q[1]) < 1e-3
    assert acc["walk"] == ["b", "k"] and near(acc["entrance"], W(0.5, 0))
    assert set(acc["routes"]) == set(acc["points"]) == {"b", "h", "k", "l", "t"}
    # the hall's way starts at the entrance; the living room's runs through the hall and the door between them
    assert near(acc["routes"]["h"][0], W(0.5, 0)) and near(acc["routes"]["l"][0], W(0.5, 0))
    assert any(near(q, W(1.5, 1)) for q in acc["routes"]["l"])
    # the bedroom is reached through the living room: its way starts at the living room's door and ends at its middle
    assert near(acc["routes"]["b"][0], W(1.5, 1)) and any(near(q, W(4, 1.5)) for q in acc["routes"]["b"])
    assert acc["routes"]["b"][-1] == acc["points"]["b"] and near(acc["points"]["b"], W(5, 2))
    # the Archive's own routes, only moved into the world (the frame mirrors x)
    doors = [{"at": [x * G, y * G], "into": r, "from": f, "entrance": f == "entrance"} for r, f, (x, y) in d.geo().doors]
    own = AI.routes(PLAN, PLAN["legend"], doors, acc["entered_from"])
    assert acc["routes"] == {ch: [W(x / G, y / G) for x, y in pts] for ch, pts in own["routes"].items()}
    assert acc is OV.access_of(d), "kept per plan, doors and door tree"
    # a design without a door tree, or whose plan is no grid, has no ways
    bare = dict(VALUES, values={k: v for k, v in VALUES["values"].items() if k != "door-tree"})
    assert OV.access_of(OV.Design("F9-01", "J1/F9-01/A", bare, PLAN, BRIEF, None)) is None
    assert OV.access_of(OV.Design("F9-01", "J1/F9-01/A", VALUES, {"legend": PLAN["legend"]}, BRIEF, None)) is None
