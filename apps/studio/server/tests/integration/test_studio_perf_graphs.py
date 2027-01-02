"""Design performance, second round (PERFORMANCE.md 8.4, decision AP46; H123) on an open plan of the model
M2: the format 2 plan of `test_studio_open_walls.py` on F1-05 of the T2-core test building's export (read only): the dense
editor plan with its Open kitchen written as a Kitchen whose side to the living room is a room line, a piece of the
hall's wall to the living room opened, a second door into the bedroom and a free-standing wall in the living room.
Measured by the tools in use (no project, no agent), then drawn: the access graph passes the openings as dashed edges
and both doors of the bedroom; the ways of Separation cross the day zone through the hall, whose space holds the living
room, and the hall keeps its colour; the walk-through words name the hall as open to the living room; the corner dots
of every room equal the measure's count (the free-standing wall adds none); the units follow the values."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

from stc.floorplan import tools as TL
from stc_studio import overlay as OV
from stc_studio import perfunits as PU

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402
from editor_fixture import plan_dense   # noqa: E402

APT = "F1-05"
DX = len(JP.t2core()["briefs"][APT]["outline"]["rows"][0]) - 19                                # the dense plan's rooms sit DX columns right
OPEN = [{"rooms": ["h", "l"], "at": [9.5 + DX, 6]}, {"rooms": ["h", "l"], "at": [10.5 + DX, 6]}]  # 2 sides of the hall's wall
KITCHEN = [{"rooms": ["l", "o"], "at": [4 + DX, y + 0.5]} for y in range(6)]                      # the kitchen's whole side
FREE = [{"room": "l", "at": [8 + DX, 0.5]}, {"room": "l", "at": [8 + DX, 1.5]}]                   # 2 sides from the outline
SECOND = [{"room": "b", "from": "l", "at": [12 + DX, 2.5]}, {"room": "b", "from": "l", "at": [12 + DX, 3.5]}]  # the bedroom's 2nd door


@pytest.fixture(scope="module")
def d():
    b = JP.t2core()["briefs"][APT]
    d0 = plan_dense(b)
    legend = {c: ("Kitchen" if t == "Open kitchen" else t) for c, t in d0["legend"].items()}
    plan = dict(d0, legend=legend, doors=d0["doors"] + SECOND, open=sorted(OPEN + KITCHEN, key=lambda e: e["at"]), walls=FREE)
    v = TL.measure_values(b, plan, None, run=TL.run_measure(b, plan, None))
    return OV.Design(APT, "draft", v, plan, b, None, draft=True)


def drawn(line, d):
    _i, its = OV.issues_of(line, d, None, {}, geometry=True)
    return OV.split_focus(its)


def test_the_plans_spaces_are_the_rooms_joined_by_openings(d):
    sp = d.geo().spaces()
    assert sp["h"] == sp["l"] == sp["o"] == ("h", "l", "o") and sp["b"] == ("b",)


def test_the_access_graph_passes_openings_dashed_and_both_doors_of_the_bedroom(d):
    items, focus = drawn("door-depth", d)
    g = d.geo()
    edges = [x for x in items if x["draw"] == "line"]
    dashed = sorted(tuple(sorted(k for k in g.cells if g.room_label(k) in (e["points"][0], e["points"][-1]))) for e in edges if e["dash"])
    assert dashed == [("h", "l"), ("l", "o")]                         # the opened piece of the hall's wall, the kitchen's side
    into_b = [e for e in edges if e["room"]["key"] == "b" and not e["dash"]]
    assert len(into_b) == 2 and len({tuple(e["points"][1]) for e in into_b}) == 2     # two doors, two middles
    assert {x["room"]["key"] for x in items if x["draw"] == "node" and x["big"]} == {"b", "c", "d"} == {f["room"]["key"] for f in focus}


@pytest.fixture(scope="module")
def behind(d):
    """The same plan with the bedroom entered from the living room alone."""
    b = JP.t2core()["briefs"][APT]
    plan = dict(d.plan, doors=[x for x in d.plan["doors"] if not (x["room"] == "b" and x["from"] == "h")])
    return OV.Design(APT, "draft", TL.measure_values(b, plan, None, run=TL.run_measure(b, plan, None)), plan, b, None, draft=True)


def test_a_hall_open_to_the_living_room_is_a_hall(d):
    """The project lead, 2027-01-02: who reaches the rooms through the hall walks through no room."""
    assert d.V["open-hall"]["halls_open_to_day_rooms"]                # the hall is open to the living room ...
    for line in ("zoning-paths", "walk-through-rooms"):
        assert d.V[line]["count"] == 0 and OV.issues_of(line, d, None, {})[0] == []
    assert [u[2] for u in PU.units_of("zoning-paths", d)] == [False, False, False]


def test_a_bedroom_behind_the_living_room_is_still_walked_through_to(behind):
    issues, its = OV.issues_of("zoning-paths", behind, None, {}, geometry=True)
    items, focus = OV.split_focus(its)
    (i,) = issues
    assert i["words"].startswith("Bedroom 1: through Living")
    assert {f["room"]["key"] for f in focus} == {"b", "c", "d", "l"}  # the sleeping rooms and the room crossed, not the hall
    assert [u[2] for u in PU.units_of("zoning-paths", behind)].count(True) == 1
    (w,), _ = OV.issues_of("walk-through-rooms", behind, None, {})
    assert w["words"] == "Bedroom 1: through Living"


def test_the_corner_dots_equal_the_measure_with_a_free_standing_wall(d):
    g = d.geo()
    count = {d.L(c): n for c, n in d.V["room-corners"]["rooms"].items()}
    assert {k: len(g.corners(k)) for k in count} == count
    items, focus = drawn("room-corners", d)
    assert [(x["room"]["key"], len(x["points"])) for x in items if x["draw"] == "dots"] == [("h", 6)] and [f["room"]["key"] for f in focus] == ["h"]


def test_sleeping_beside_the_day_zone_on_the_open_plan(d):
    items, focus = drawn("sleeping-beside-day-zone", d)
    g = d.geo()
    to_day = [e for e in items if e["draw"] == "line" and e["issue"] is not None]
    assert [(e["points"][0], e["points"][1]) for e in to_day] == [(g.room_label("b"), g.room_label("l"))]
    assert {f["room"]["key"] for f in focus} == {"b", "c", "d", "l", "o"}
