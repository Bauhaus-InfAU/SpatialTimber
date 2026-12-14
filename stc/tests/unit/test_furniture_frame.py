"""The frame helpers of `stc.floorplan.furniture` for the architect's furniture (EDITOR.md 1.4, 1.5, section 5,
H072): `to_world` and `to_plan` are each other's inverse under the four signs of a canonical frame (a mirror, never a
rotation), `to_world` equals `placed`, and `room_of` gives the room character of the cell under the centre of a piece's
box (None outside the apartment or without points).
"""
from __future__ import annotations

import itertools

import pytest

from stc.floorplan import furniture as FU

PIECES = [{"room": "Bedroom", "name": "Bed 1", "lines": [{"closed": True, "points": [[0.1, 0.2], [1.5, 0.2], [1.5, 2.25], [0.1, 2.25]]}]},
          {"room": "Living room", "name": "Sofa", "lines": [{"closed": False, "points": [[2.5, 3.125], [4.375, 3.125]]},
                                                            {"closed": True, "points": [[2.6, 3.2], [4.2, 3.2], [4.2, 4.0]]}]}]


def brief(sx: int, sy: int, ox: float = -6.875, oy: float = 3.75) -> dict:
    return {"grid_m": 0.625, "extra": {"canonical_frame": {"value": {"sx": sx, "sy": sy, "ox": ox, "oy": oy}}}}


@pytest.mark.parametrize("sx,sy", list(itertools.product((1, -1), (1, -1))))
def test_to_world_and_to_plan_are_inverse_under_every_frame_sign(sx, sy):
    b = brief(sx, sy)
    w = FU.to_world(b, PIECES)
    assert w == FU.placed(b, PIECES)
    back = FU.to_plan(b, w)
    assert back == PIECES, (sx, sy)
    # a point goes where the frame says: (sx (x + ox), sy (y + oy))
    x, y = PIECES[0]["lines"][0]["points"][1]
    assert w[0]["lines"][0]["points"][1] == [round(sx * (x - 6.875), 3), round(sy * (y + 3.75), 3)]
    # every other field of a piece is kept
    assert [(p["room"], p["name"], [ln["closed"] for ln in p["lines"]]) for p in back] == \
        [(p["room"], p["name"], [ln["closed"] for ln in p["lines"]]) for p in PIECES]
    # and the other way round: world points taken into the plan and back
    wp = [{"name": "Desk", "lines": [{"closed": True, "points": [[-3.1, 7.45], [-2.0, 7.45], [-2.0, 8.0]]}]}]
    assert FU.to_world(b, FU.to_plan(b, wp)) == wp


def test_without_a_frame_both_give_none():
    assert FU.to_world({}, PIECES) is None and FU.to_plan({"extra": {}}, PIECES) is None
    assert FU.to_plan(brief(1, 1), None) is None


PLAN = {"grid": ["##bb", "llbb", "llkk"], "legend": {"l": "Living room", "b": "Bedroom", "k": "Kitchen"}}   # 4 x 3 cells, row 0 on top


def box(x0, y0, x1, y1) -> dict:
    return {"name": "x", "lines": [{"closed": True, "points": [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]}]}


def test_room_of_is_the_cell_under_the_centre_of_the_box():
    G = 0.625
    assert FU.room_of(box(0.1, 0.1, 0.5, 0.5), PLAN) == "l"              # cell (0, 0)
    assert FU.room_of(box(2 * G + 0.1, 0.1, 4 * G - 0.1, 0.5), PLAN) == "k"
    assert FU.room_of(box(2 * G + 0.1, G + 0.1, 3 * G, 3 * G - 0.1), PLAN) == "b"
    # a piece reaching into another room belongs to the room of its centre
    assert FU.room_of(box(0.9, 0.1, 2.4, 0.5), PLAN) == "k"              # from cell 1 (living room); centre x 1.65: cell 2
    assert FU.room_of(box(0.1, 0.1, 1.5, 0.5), PLAN) == "l"              # centre x 0.8: cell 1
    # the box of all its lines, not its first line
    two = {"name": "x", "lines": [{"closed": False, "points": [[0.1, 0.1], [0.2, 0.1]]}, {"closed": False, "points": [[2.4, 1.8], [2.45, 1.8]]}]}
    assert FU.room_of(two, PLAN) == "b"                                   # centre (1.275, 0.95): cell (2, 1)
    # a centre on a grid line belongs to the cell above or to the right
    assert FU.room_of(box(G - 0.25, 0.125, G + 0.25, 0.5), PLAN) == "l"  # x = G exactly: cell 1, the living room
    assert FU.room_of(box(2 * G - 0.25, 0.125, 2 * G + 0.25, 0.5), PLAN) == "k"   # x = 2 G exactly: cell 2, the kitchen
    assert FU.room_of(box(2 * G + 0.125, G - 0.25, 2 * G + 0.5, G + 0.25), PLAN) == "b"   # y = G exactly: row 1
    # outside the apartment: a # cell, off the grid, no points
    assert FU.room_of(box(0.1, 2 * G + 0.1, 0.5, 3 * G - 0.1), PLAN) is None
    assert FU.room_of(box(-1.0, -1.0, -0.5, -0.5), PLAN) is None
    assert FU.room_of(box(10.0, 0.1, 11.0, 0.5), PLAN) is None
    assert FU.room_of({"name": "x", "lines": []}, PLAN) is None
    # another grid size
    assert FU.room_of(box(0.1, 0.1, 0.9, 0.9), PLAN, grid_m=1.0) == "l"
