"""Design performance, second round (PERFORMANCE.md 8.4, decision AP46; H123): the graphs, the ways and the
corner dots on F1-04 of the architect's project (a copy, subdivision S4, design J26/F1-04/A; fixture
`apps/studio/web/tests/fixtures/perf/f1-04.json`, made by scratch/H123/make_f104.py): the access graph of Privacy (an edge
through every door's middle, the open kitchen's side dashed, the entrance), the graph of shared walls and doors of the
sleeping rooms (the 4 edges of the approved mockup), the ways of Separation, the corner dots (as many as the measure
counts), the units of each line, and the fixture's answers equal to what the functions give now. Nothing here reads a
project."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from stc import config
from stc_studio import overlay as OV
from stc_studio import perfunits as PU

FIX = config.library_root() / ".." / "apps" / "studio" / "web" / "tests" / "fixtures" / "perf" / "f1-04.json"


@pytest.fixture(scope="module")
def fx():
    return json.loads(Path(FIX).read_text(encoding="utf-8"))


@pytest.fixture
def d(fx):
    return OV.Design(fx["apartment"], fx["design"], fx["values"], fx["plan"], fx["brief"], fx["check"])


def items(line, d):
    _issues, its = OV.issues_of(line, d, None, {}, geometry=True)
    return OV.split_focus(its)


def label(d, pl):
    return d.geo().room_label(pl)


def test_the_fixture_is_f1_04_as_measured(fx, d):
    assert fx["design"] == "J26/F1-04/A" and d.plan["legend"]["d"] == "Corridor" and d.plan["legend"]["e"] == "Open kitchen"
    assert d.V["room-corners"]["rooms"] == {"a": 4, "b": 4, "c": 4, "d": 6, "e": 4, "f": 6}


def test_privacy_is_the_access_graph_with_the_doors_from_the_entrance(d):
    drawn, focus = items("door-depth", d)
    nodes = {x["room"]["key"]: (x["text"], x["big"]) for x in drawn if x["draw"] == "node"}
    assert nodes == {"a": ("2", True), "b": ("2", True), "c": ("2", False), "d": ("1", False), "e": ("2", False), "f": ("2", False)}
    edges = [x for x in drawn if x["draw"] == "line"]
    # the entrance into the hall, the hall's doors to Bedroom, Children, Bathroom and Living room, the open kitchen's
    # side to the living room (an opening: dashed); no arrows in a graph
    ends = sorted((tuple(e["points"][0]), tuple(e["points"][-1]), e["dash"]) for e in edges)
    ent = next(x for x in drawn if x["draw"] == "entrance")["at"]
    want = sorted([(tuple(ent), tuple(label(d, "d")), False)] + [(tuple(label(d, "d")), tuple(label(d, r)), False) for r in "abcf"] +
                  [(tuple(label(d, "e")), tuple(label(d, "f")), True)])
    assert ends == want and not any(e["arrow"] for e in edges)
    doors = {e["room"]["key"]: e["points"][1] for e in edges if len(e["points"]) == 3 and not e["dash"]}
    geo = d.geo()
    assert doors == {r: geo.door("d", r) for r in "abcf"}                # each edge passes its door's middle
    assert [f["room"]["key"] for f in focus] == ["a", "b"]


def test_sleeping_rooms_beside_the_day_zone_draw_the_shared_walls_and_doors_of_the_sleeping_rooms(d):
    drawn, focus = items("sleeping-beside-day-zone", d)
    pairs = set()
    for e in (x for x in drawn if x["draw"] == "line"):
        a = next(k for k in "abcdef" if label(d, k) == e["points"][0])
        b = next(k for k in "abcdef" if label(d, k) == e["points"][-1])
        pairs.add(tuple(sorted((a, b))))
    assert pairs == {("a", "b"), ("a", "c"), ("a", "d"), ("b", "d")}      # the mockup's 4 edges: none to a day room
    assert {x["room"]["key"] for x in drawn if x["draw"] == "node" and x["big"]} == {"a", "b", "e", "f"}
    assert sorted(f["room"]["key"] for f in focus) == ["a", "b", "e", "f"]
    assert OV.issues_of("sleeping-beside-day-zone", d, None, {})[0] == []


def test_separation_draws_a_way_to_each_sleeping_room(d):
    drawn, focus = items("zoning-paths", d)
    ways = [x for x in drawn if x["draw"] == "line"]
    ent = next(x for x in drawn if x["draw"] == "entrance")["at"]
    geo = d.geo()
    assert [w["points"] for w in ways] == [[ent, label(d, "d"), geo.door("d", r), label(d, r)] for r in "ab"]
    assert all(w["arrow"] and w["issue"] is None for w in ways)          # both meet: no issue, no crossed room lit
    assert [f["room"]["key"] for f in focus] == ["a", "b"]


def test_the_corner_dots_are_as_many_as_the_measure_counts(d):
    drawn, focus = items("room-corners", d)
    dots = {x["room"]["key"]: x["points"] for x in drawn if x["draw"] == "dots"}
    assert {k: len(v) for k, v in dots.items()} == {"d": 6, "f": 6}
    geo = d.geo()
    for k, pts in dots.items():
        assert len({tuple(p) for p in pts}) == len(pts) and len(geo.corners(k)) == d.V["room-corners"]["rooms"][k]
    assert sorted(f["room"]["key"] for f in focus) == ["d", "f"] and [x["text"] for x in drawn if x["draw"] == "label"] == ["6 corners", "6 corners"]
    # every room's corners equal the measure's count, also those with 4
    assert {k: len(geo.corners(k)) for k in "abcdef"} == d.V["room-corners"]["rooms"]


def test_the_units_of_f1_04(d):
    def u(line):
        return [(pl, x) for pl, x, _y in PU.units_of(line, d)]
    assert u("apartment-furniture-score") == [("a", 100), ("b", 100), ("c", 100), ("e", 100), ("f", 50)]
    assert u("daylight-depth") == [("a", 2.3438), ("b", 1.9531), ("f", 6.25)]      # the open kitchen counted with the living room
    assert u("zoning-paths") == [("a", 0), ("b", 0)] and u("door-depth") == [("a", 2), ("b", 2)]
    assert len(u("walk-through-rooms")) == 6 and u("wet-rooms-outside-wall") == [("c", 0.0)] and u("hall-daylight") == [("d", 9.7656)]


def test_the_fixtures_answers_are_what_the_functions_give_now(fx, d):
    for line, ans in fx["overlay"].items():
        target = ans["target"]
        _issues, its = OV.issues_of(line, d, target, {}, geometry=True)
        drawn, focus = OV.split_focus(its)
        if line == "check":          # the Check's words need the brief's files: compare the drawing only
            assert [x["draw"] for x in drawn] == [x["draw"] for x in ans["items"]] and focus == ans["focus"]
            continue
        assert drawn == ans["items"] and focus == ans["focus"], line
