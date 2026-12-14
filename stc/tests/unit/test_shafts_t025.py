"""T025: the case of the architect's screenshot of 2026-12-04 (apartment F1-01, 1r, 31.8 m2, shaft S1 at its corner;
`scratch/T025/martin_F1-01_shaft_2026-12-04.png`), rebuilt from the screenshot at about 131 px per metre (the drawn
6.25 m and 5.00 m dimensions), with a neighbour F1-03 below whose bathroom sits at the shared corner.

The rule in force (IN84) gives what the screenshot shows: one shaft at the corner, shared with the neighbour, the bathtub
4.3 m, the WC 3.6 m and the washbasin 5.4 m from it (screenshot 4.31, 3.57, 5.38 m), all within the hard reach, and the
kitchen counted 3.75 m "within reach" because its distance is taken to the nearest corner of the kitchen area, while the
sink drawn at the far facade stands 5.05 m from the shaft, past the kitchen's hard reach of 5 m. `test_screenshot_reproduced`
pins this diagnosis under the IN84 settings; under the corrected rule IN114 (rule C of the shaft bench, the architect
2026-12-08: every pipe within its soft reach, the kitchen measured to its counter) F1-01 gets the two shafts they asked for.
"""
from __future__ import annotations

import pytest

from stc.evals import shafts as SH


def rect(x0, y0, x1, y1):
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]


def f1_01():
    rooms = [{"key": "b", "type": "Bathroom", "name": "Bath", "rings": [rect(3.75, 3.125, 6.25, 5.0)]},
             {"key": "s", "type": "Living room", "name": "Studio",
              "rings": [[[0, 0], [6.25, 0], [6.25, 3.125], [3.75, 3.125], [3.75, 5], [0, 5]]]},
             {"key": "k", "type": "Open kitchen", "name": "Kitchen", "rings": [rect(0, 0, 2.5, 2.5)]}]
    pieces = [{"name": "Bathtube", "room": "Bath", "box": (4.4, 4.15, 6.1, 4.9)},
              {"name": "Toilet", "room": "Bath", "box": (5.55, 3.45, 6.1, 3.9)},
              {"name": "Sinc", "room": "Bath", "box": (3.8, 3.4, 4.25, 3.9)},
              {"name": "Kitchen", "room": "Kitchen", "box": (0.6, 0.1, 1.3, 0.65)}]
    return {"id": "F1-01", "rings": [rect(0, 0, 6.25, 5)], "known": True, "rooms": rooms,
            "appliances": SH.appliances_of(pieces, rooms)}


def f1_03():
    rooms = [{"key": "nb", "type": "Bathroom", "name": "Bath", "rings": [rect(6.25, -2.5, 8.75, 0)]}]
    pieces = [{"name": "Toilet", "room": "Bath", "box": (6.35, -0.6, 6.85, -0.1)},
              {"name": "Sinc", "room": "Bath", "box": (7.5, -0.5, 8.0, -0.1)},
              {"name": "Shower", "room": "Bath", "box": (6.3, -2.4, 7.2, -1.5)}]
    return {"id": "F1-03", "rings": [rect(6.25, -5, 12.5, 0)], "known": True, "rooms": rooms,
            "appliances": SH.appliances_of(pieces, rooms)}


def building():
    return {"outline": [rect(0, -5, 12.5, 5)], "cores": [], "storeys": [{"apartments": [f1_01(), f1_03()]}]}


def runs_of(res, apartment):
    return {a["kind"]: (a["run"], a["band"], a["shaft"]) for a in res["appliances"] if a["apartment"] == apartment}


IN84 = {"limit": "hard", "kitchen": "area"}


def test_screenshot_reproduced():
    res = SH.analyse(building(), IN84)
    assert res["count"] == 1
    s = res["shafts"][0]
    assert (s["x"], s["y"]) == (6.25, 0.0) and s["apartments"] == ["F1-01", "F1-03"]
    r = runs_of(res, "F1-01")
    # the screenshot's runs, all past the soft reach but within the hard one, so the count of one shaft stands
    assert r["bath"][:2] == (pytest.approx(4.3, abs=0.05), "hard")
    assert r["wc"][:2] == (pytest.approx(3.6, abs=0.05), "hard")
    assert r["basin"][:2] == (pytest.approx(5.4, abs=0.05), "hard")
    # the kitchen is measured to the nearest point of the kitchen area (IN84), not to the sink drawn at the counter
    assert r["sink"][:2] == (pytest.approx(3.75, abs=0.05), "soft")
    sink = next(a for a in f1_01()["appliances"] if a["kind"] == "sink")
    x0, y0, x1, y1 = sink["box"]
    assert max(x0 - s["x"], s["x"] - x1, 0) + max(y0 - s["y"], s["y"] - y1, 0) == pytest.approx(5.05, abs=0.05)
    # on its own the apartment's shaft sits at the bathroom wall; sharing with the neighbour moves it to the corner
    assert SH.analyse_apartment(f1_01(), IN84)["at"] == [[3.75, 3.125]]


def test_in114_screenshot_gets_two_shafts_for_f1_01():
    res = SH.analyse(building())
    assert len(res["apartments"]["F1-01"]["shafts"]) == 2
    # every pipe of F1-01 within its soft reach; the kitchen measured to the sink box, not to the kitchen room
    r = runs_of(res, "F1-01")
    assert {k: v[1] for k, v in r.items()} == {"bath": "soft", "wc": "soft", "basin": "soft", "sink": "soft"}
    assert r["wc"][0] <= 2.5 and max(v[0] for v in r.values()) <= 4.0
    assert res["beyond_soft"] == 0 and res["beyond_hard"] == 0
