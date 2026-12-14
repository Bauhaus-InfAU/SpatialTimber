"""G2: the repair of generated layouts (`stc.floorplan.generated_repair`) and their ranking (`generated_rank`).

Synthetic rooms on small briefs (an outline of '.' rows, facade on the south side) for the single operations; the
recorded samples of `fixtures/generated/sweep1_samples.json` on the test building's briefs for what a repair must never
change (the outline, the entrance, the number of rooms, each room one piece).
"""
from __future__ import annotations

import json
from collections import Counter
from pathlib import Path

import pytest

from stc.floorplan import generated as GN
from stc.floorplan import generated_rank as RK
from stc.floorplan import generated_repair as GR

FIX = Path(__file__).resolve().parents[1] / "fixtures"
SAMPLES = json.loads((FIX / "generated" / "sweep1_samples.json").read_text(encoding="utf-8"))
APTS = FIX / "test_building" / "project" / "subdivisions" / "S1" / "apartments"
UNIT_APT = {"f0-161": "F1-01", "f0-163": "F1-03", "f0-164": "F1-04", "f0-165": "F1-05", "f1-189": "F2-01", "f2-311": "F3-04"}
FAM = {"L": "living", "K": "kitchen", "B": "bathroom", "C": "corridor", "R": "bedroom", "S": "bedroom"}
LIM = GR.limits_of()


def synth(rows: list[str]) -> tuple[dict, list[dict]]:
    """A brief of the rows' outline (facade on the south side) and its rooms, one per letter (top row first)."""
    H, W = len(rows), len(rows[0])
    brief = {"grid_m": 0.625, "outline": {"rows": ["." * W] * H},
             "edges": [{"kind": "facade", "side": "S", "line": 0, "from": 0, "to": W}]}
    cells = {}
    for r, row in enumerate(rows):
        for x, ch in enumerate(row):
            cells.setdefault(ch, set()).add((x, H - 1 - r))
    rooms = [{"code": k, "family": FAM[ch], "cells": cs, "ch": ch} for k, (ch, cs) in enumerate(sorted(cells.items()))]
    return brief, rooms


def picture(rooms: list[dict], H: int, W: int) -> list[str]:
    own = {c: r["ch"] for r in rooms for c in r["cells"]}
    return ["".join(own[(x, H - 1 - r)] for x in range(W)) for r in range(H)]


def test_limits_come_from_the_criteria():
    assert LIM["lines"]["max-elongation"] == 2.5 and LIM["lines"]["window-habitable"] == 1.25
    assert GR.width_cells(GR._size(LIM, "Bedroom", "min_width", "3r")) == 4       # 2.35 m inside the walls
    assert GR.width_cells(GR._size(LIM, "Bathroom", "min_width", "3r")) == 3      # 1.725 m
    assert GR.width_cells(GR._size(LIM, "Corridor", "min_width", "3r")) == 2      # 1.1 m


def test_cell_measures():
    sq = {(x, y) for x in range(4) for y in range(4)}
    assert GR.narrow(sq, 4) == set() and GR.narrow(sq, 5) == sq
    arm = sq | {(4, 0), (5, 0)}
    assert GR.narrow(arm, 4) == {(4, 0), (5, 0)}
    assert GR.corners(sq) == (4, 0, 0) and GR.corners(arm)[0] + GR.corners(arm)[1] == 6
    # 4 x 4 cells: 2.5 m less a panel each way
    assert GR.clear_area(sq) == pytest.approx((2.5 - 0.15) ** 2)
    ring = {(x, y) for x in range(3) for y in range(3)} - {(1, 1)}
    assert GR.has_hole(ring) and not GR.has_hole(sq)


def test_spurs_give_a_one_cell_spur_to_the_neighbour_it_shares_most_sides_with():
    rows = ["LLLLLLRRRRR",
            "LLLLLLRRRRR",
            "LLLLLLRRRRR",
            "LLLLLLLRRRR",
            "LLLLLLRRRRR",
            "LLLLLLRRRRR",
            "LLLLLLRRRRR"]
    brief, rooms = synth(rows)
    out, rep = GR.repair(brief, rooms, "2r", ops=["spurs"], limits=LIM)
    assert picture(out, 7, 11)[3] == "LLLLLLRRRRR"
    assert rep["ops"]["spurs"]["moves"] == 1 and rep["score_after"] < rep["score_before"]
    # a frozen cell (the entrance's) keeps its room
    out, rep = GR.repair(brief, rooms, "2r", ops=["spurs"], limits=LIM, frozen={(6, 3)})
    assert picture(out, 7, 11)[3][6] == "L"


def test_walls_widen_a_narrow_bathroom_from_a_living_room_with_slack():
    rows = ["LLLLLLLLBB"] * 8
    brief, rooms = synth(rows)
    out, rep = GR.repair(brief, rooms, "2r", ops=["walls"], limits=LIM)
    pic = picture(out, 8, 10)
    assert all(r == "LLLLLLLBBB" for r in pic), pic
    assert rep["ops"]["walls"]["moves"] == 1


def test_walls_never_take_a_donor_below_its_minimum():
    # the living room 6 x 7 cells is just above its minimum area; a column less would fail it: no move
    rows = ["LLLLLLBB"] * 7
    brief, rooms = synth(rows)
    out, rep = GR.repair(brief, rooms, "2r", ops=["walls"], limits=LIM)
    assert picture(out, 7, 8) == rows and rep["ops"]["walls"]["moves"] == 0
    assert "min-room-width" in dict(rep["left"])["Bathroom"]


def test_a_room_reached_through_a_bedroom_only_gets_its_wall_to_the_hall():
    rows = ["CCCCCCCCCC",
            "CCCCCCCCCC",
            "RRRRRRRRRB",
            "RRRRRRRBBB",
            "RRRRRRRBBB",
            "RRRRRRRBBB",
            "RRRRRRRBBB",
            "RRRRRRRBBB"]
    brief, rooms = synth(rows)
    entrance = {(0, 7)}
    P = GR._Plan(brief, rooms, "2r", entrance, LIM, True)
    assert P.score()[1]["unreached"] == 1
    out, rep = GR.repair(brief, rooms, "2r", ops=["spurs", "walls", "access"], limits=LIM, frozen=entrance)
    assert rep["unreached_before"] == 1 and rep["unreached_after"] == 0
    assert picture(out, 8, 10)[2] == "RRRRRRRBBB"


def test_wc_a_second_bathroom_where_the_table_allows_a_wc():
    rows = ["LLLLLLBBB",
            "LLLLLLBBB",
            "LLLLLLBBB",
            "LLLLLLKKK",
            "LLLLLLKKK"]
    brief, rooms = synth(rows)
    rooms.append({"code": 99, "family": "bathroom", "cells": {(8, 4), (8, 3)}, "ch": "w"})
    for r in rooms:
        if r["ch"] == "B":
            r["cells"] -= {(8, 4), (8, 3)}
    out, rep = GR.repair(brief, rooms, "4r", ops=["wc"], limits=LIM)
    assert [r["family"] for r in out].count("wc") == 1 and out[-1]["family"] == "wc"
    out, rep = GR.repair(brief, rooms, "2r", ops=["wc"], limits=LIM)          # no WC in a 2-room apartment
    assert [r["family"] for r in out].count("wc") == 0


@pytest.mark.parametrize("name", sorted(SAMPLES["results"]))
@pytest.mark.parametrize("mode", ["strict", "bold"])
def test_a_repair_keeps_the_outline_the_entrance_and_the_rooms(name, mode):
    r = SAMPLES["results"][name]
    b = json.loads((APTS / UNIT_APT[r["identity"]["unit_id"]] / "brief.json").read_text(encoding="utf-8"))
    plain = GN.convert(b, r, lenient_doors=True)
    fixed = GN.convert(b, r, repair=True, lenient_doors=True, mode=mode)
    if not plain["ok"]:
        assert fixed["reason"] in (plain["reason"], None)
        return
    if not fixed["ok"]:
        assert fixed["reason"] == plain["reason"]
        return
    p0, p1 = plain["plan"], fixed["plan"]
    assert [[c == "#" for c in row] for row in p0["grid"]] == [[c == "#" for c in row] for row in p1["grid"]]
    assert fixed["before"] == p0["grid"]
    fam = lambda t: {"Open kitchen": "Kitchen", "Bedroom": "Bed", "Children": "Bed", "WC": "Bathroom"}.get(t, t)
    assert Counter(fam(t) for t in p0["legend"].values()) == Counter(fam(t) for t in p1["legend"].values())
    ent = lambda p: sorted(tuple(d["at"]) for d in p["doors"] if d["from"] == "entrance")
    assert ent(p0) == ent(p1)
    H = len(p1["grid"])
    for ch in p1["legend"]:
        cells = {(x, H - 1 - y) for y, row in enumerate(p1["grid"]) for x, c in enumerate(row) if c == ch}
        assert GR.connected(cells) and len(cells) >= GR.MIN_CELLS
    assert fixed["repair"]["score_after"] <= fixed["repair"]["score_before"]


def test_room_count_filter():
    plan = {"legend": {"a": "Living room", "b": "Open kitchen", "c": "Bathroom", "d": "Bedroom", "e": "Children", "f": "Corridor"}}
    assert RK.room_count(plan, "3r") == (True, "")
    ok, why = RK.room_count(plan, "4r")
    assert not ok and "2 bedrooms where 3" in why
    assert not RK.room_count({"legend": {"a": "Studio", "b": "Kitchen"}}, "1r")[0]          # no bathroom
    assert RK.room_count({"legend": {"a": "Studio", "b": "Kitchen", "c": "Bathroom", "d": "WC"}}, "1r")[0]


def test_ranking_complying_first_then_lighter_lines_then_fewer_failures_then_order():
    why = {"min-room-area": "R2: fail: Bedroom 'a' 8 m2 is below 9 m2; Bathroom 'c' 3 m2 is below 3.4 m2"}
    keys = [RK.rank_key(False, ["programme-rooms", "not valid"], {}, 0),
            RK.rank_key(False, ["min-room-area", "not valid"], why, 1),
            RK.rank_key(False, ["min-room-width", "not valid"], {}, 2),
            RK.rank_key(False, ["max-elongation", "max-corners", "not valid"], {}, 3),
            RK.rank_key(True, [], {}, 4)]
    order = [k[3] for k in sorted(keys)]
    assert order == [4, 3, 2, 1, 0]
    assert RK.score(["min-room-area"], why) == (4.0, 2)
    assert RK.broken(["max-corners", "not valid", "reach-through-circulation"]) == ["reach-through-circulation", "max-corners"]
