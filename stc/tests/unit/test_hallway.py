"""A hall stays a hall, also one open to the living room (`stc.floorplan.hallway`; the project lead, 2027-01-02)."""
from __future__ import annotations

import copy

from stc.floorplan import hallway as HW

# the hall b opens to the living room f over its whole length; the bedroom a and the bath e have doors to the hall, the
# child's room d has its door to the living room
PLAN = {"legend": {"a": "Bedroom", "b": "Corridor", "d": "Children", "e": "Bathroom", "f": "Living room", "z": "Loggia"},
        "grid": ["aaaaee", "aaaaee", "bbbbbb", "ffffdd", "ffffdd", "zzffdd"],
        "doors": [{"room": "b", "from": "entrance", "at": [0, 3.5]}, {"room": "a", "from": "b", "at": [1.5, 4]},
                  {"room": "e", "from": "b", "at": [4.5, 4]}, {"room": "d", "from": "f", "at": [4, 1.5]},
                  {"room": "z", "from": "f", "at": [0.5, 1]}],
        "open": [{"rooms": ["b", "f"], "at": [x + 0.5, 3]} for x in range(4)]}


def doc(walk, zoning, open_hall=True):
    return {"letters": {}, "values": {"walk-through-rooms": {"count": len(walk), "rooms": walk},
                                      "zoning-paths": {"count": len(zoning), "rooms": zoning, "paths": {}},
                                      "open-hall": {"halls_open_to_day_rooms": ["b"] if open_hall else []}}}


def test_only_the_room_behind_the_living_room_is_walked_through_to():
    assert HW.ways(PLAN) == {"walk": ["d"], "through_day": ["d"]}


def test_a_hall_between_closed_walls_gives_the_same():
    plan = dict(PLAN, open=[], doors=PLAN["doors"] + [{"room": "f", "from": "b", "at": [1.5, 3]}])
    assert HW.ways(plan) == {"walk": ["d"], "through_day": ["d"]}


def test_a_studio_is_still_walked_through():
    plan = {"legend": {"s": "Studio", "e": "Bathroom"}, "grid": ["sse", "sse"], "open": [],
            "doors": [{"room": "s", "from": "entrance", "at": [0, 0.5]}, {"room": "e", "from": "s", "at": [2, 0.5]}]}
    assert HW.ways(plan)["walk"] == ["e"]


def test_the_values_are_read_anew_and_the_stored_ones_kept():
    d = doc(["a", "d", "e"], ["a", "d"])
    was = copy.deepcopy(d)
    got = HW.read(d, PLAN)["values"]
    assert got["walk-through-rooms"]["rooms"] == ["d"] and got["walk-through-rooms"]["count"] == 1
    assert got["zoning-paths"]["rooms"] == ["d"] and d == was
    assert HW.read(HW.read(d, PLAN), PLAN)["values"] == got, "read twice is read once"


def test_the_checkers_letters():
    d = dict(doc(["A", "D"], []), letters={"A": "a", "D": "d"})
    assert HW.read(d, PLAN)["values"]["walk-through-rooms"]["rooms"] == ["D"]


def test_nothing_changes_without_an_open_hall_or_a_plan():
    d = doc(["a"], [], open_hall=False)
    assert HW.read(d, PLAN) is d
    d = doc(["a"], [])
    assert HW.read(d, None) is d and HW.read(None, PLAN) is None and HW.read(d, {"grid": 3}) is d


def test_an_open_kitchen_without_drawn_openings_joins_the_living_room():
    plan = {"legend": {"f": "Living room", "k": "Open kitchen", "b": "Corridor"}, "grid": ["ffkk", "ffkk", "bbbb"],
            "doors": [{"room": "b", "from": "entrance", "at": [0, 0.5]}, {"room": "f", "from": "b", "at": [0.5, 1]}]}
    assert HW.graph(plan)[1] == [("f", "k")] and HW.ways(plan)["walk"] == []
