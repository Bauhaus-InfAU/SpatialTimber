"""G6: review round 2 of the generated layouts' repair (`stc.floorplan.generated_repair`): no new part one cell wide,
a room above its table maximum gives cells away, surplus habitable pieces merged into a habitable neighbour, the hall
extended to a room reached only through another room, the types of two rooms swapped, a missing bedroom carved.

Synthetic rooms on small briefs (rows of letters, facade on the south side, the bottom row) and recorded samples of the
G4 review (`fixtures/generated/g6_*.json`: their brief and the layout service's result).
"""
from __future__ import annotations

import json
from collections import Counter
from pathlib import Path

import pytest

from stc.floorplan import generated as GN
from stc.floorplan import generated_repair as GR

FIX = Path(__file__).resolve().parents[1] / "fixtures" / "generated"
LIM = GR.limits_of()
FAM = {"L": "living", "K": "kitchen", "B": "bathroom", "W": "wc", "C": "corridor", "R": "bedroom", "S": "bedroom",
       "T": "bedroom"}


def synth(rows: list[str]) -> tuple[dict, list[dict]]:
    """A brief of the rows' outline (facade on the south side) and its rooms, one per letter."""
    H, W = len(rows), len(rows[0])
    brief = {"grid_m": 0.625, "outline": {"rows": ["." * W] * H},
             "edges": [{"kind": "facade", "side": "S", "line": 0, "from": 0, "to": W}]}
    cells = {}
    for r, row in enumerate(rows):
        for x, ch in enumerate(row):
            cells.setdefault(ch, set()).add((x, H - 1 - r))
    rooms = [{"code": k, "family": FAM[ch], "cells": cs, "ch": ch} for k, (ch, cs) in enumerate(sorted(cells.items()))]
    return brief, rooms


def by_ch(rooms: list[dict]) -> dict:
    return {r["ch"]: r for r in rooms}


def _sample(name: str):
    d = json.loads((FIX / name).read_text(encoding="utf-8"))
    return d["brief"], d["result"]


def _rooms_of_plan(plan: dict) -> dict:
    """{letter: (type, cells)} of a converted plan."""
    H = len(plan["grid"])
    out: dict = {}
    for y, row in enumerate(plan["grid"]):
        for x, c in enumerate(row):
            if c != "#":
                out.setdefault(c, (plan["legend"][c], set()))[1].add((x, H - 1 - y))
    return out


# ------------------------------------------------------------------------------------------- 1: no thin parts ---

def test_thin_ok_refuses_a_new_part_one_cell_wide_and_keeps_one_that_was_there():
    brief, rooms = synth(["KKKK", "KKKK", "KKKK"])
    P = GR._Plan(brief, rooms, "2r", set(), LIM, False)
    P.thin0 = [GR.narrow(cs, 2) for cs in P.cells]
    block = {(x, y) for x in range(4) for y in range(3)}
    assert GR._thin_ok(P, {0: block})
    assert not GR._thin_ok(P, {0: block | {(4, 0)}})                    # a new one-cell spur
    P.thin0 = [{(4, 0)}]
    assert GR._thin_ok(P, {0: block | {(4, 0)}})                        # it was there before the repair


@pytest.mark.parametrize("mode", ["strict", "bold"])
def test_no_repaired_room_gets_a_part_one_cell_wide_it_did_not_have(mode):
    """The recorded sample of P3-F2-02 (G4, sample 3): round 1 gave its kitchen an arm one cell wide down into the
    bedroom; and a set of synthetic plans: after the repair no room has a cell outside every 2 x 2 square of its own
    cells that it did not have so before."""
    cases = [_sample("g6_P3-F2-02_s3.json")]
    for brief, result in cases:
        c = GN.convert(brief, result, repair=True, lenient_doors=True, limits=LIM, mode=mode, tidy=True)
        assert c["ok"], c["reason"]
        before = GN.convert(brief, result, lenient_doors=True, limits=LIM, tidy=True)
        b = {t: cs for t, cs in _rooms_of_plan(before["plan"]).values()}
        for t, cs in _rooms_of_plan(c["plan"]).values():
            new = GR.narrow(cs, 2) - GR.narrow(b.get(t, set()), 2)
            assert not new, (t, sorted(new), c["plan"]["grid"])
    for rows in (["LLLLLLLLBB"] * 8, ["RRRRRRRRRRRR"] * 7 + ["RRRRRRRRRRRB"] * 2, ["KKKkkLLLLLLL".replace("k", "K")] * 5 + ["RRRRRRBBBCCC"] * 5):
        brief, rooms = synth(rows)
        out, _rep = GR.repair(brief, rooms, "2r", limits=LIM, mode=mode)
        for r0, r1 in zip(rooms, out):
            assert GR.narrow(r1["cells"], 2) <= GR.narrow(r0["cells"], 2), (r1["family"], rows)


def test_spurs_give_an_existing_one_cell_arm_to_the_neighbour_along_it():
    rows = ["LLLLLLLLLL"] * 4 + ["RLLLLLLLLL"] * 2 + ["RRRRRRRRRR"] * 6       # the bedroom's arm one cell wide
    brief, rooms = synth(rows)
    out, rep = GR.repair(brief, rooms, "2r", ops=["spurs"], limits=LIM)
    bed = by_ch(out)["R"]["cells"]
    assert not GR.narrow(bed, 2) and rep["ops"]["spurs"]["moves"] + rep["ops"]["spurs1"]["moves"] >= 1
    assert len(bed) == 60


# ------------------------------------------------------------------------------------------- 2: maximum area ---

def test_a_wc_above_its_maximum_gives_cells_to_the_hall_and_stays_two_cells_wide():
    rows = ["CCCCCCWWWW"] * 4 + ["LLLLLLLLLL"] * 8
    brief, rooms = synth(rows)
    mx = GR._size(LIM, "WC", "max_area", "5r")
    w0 = by_ch(rooms)["W"]["cells"]
    assert GR.clear_area(w0) > mx
    out, rep = GR.repair(brief, rooms, "5r", ops=["walls", "spurs"], limits=LIM)
    w = by_ch(out)["W"]["cells"]
    assert GR.clear_area(w) <= mx + 1e-6, sorted(w)
    assert GR.clear_area(w) >= GR._size(LIM, "WC", "min_area", "5r")
    assert not GR.narrow(w, 2)
    assert rep["ops"]["max"]["moves"] >= 1
    old = GR.MAX_AREA
    try:                                                                 # switched off: the WC keeps its cells
        GR.MAX_AREA = False
        out, _rep = GR.repair(brief, rooms, "5r", ops=["walls", "spurs"], limits=LIM)
        assert by_ch(out)["W"]["cells"] == w0
    finally:
        GR.MAX_AREA = old


def test_the_wc_of_p1_f1_01_is_brought_to_its_maximum():
    """G4 sample 3 of P1-F1-01: round 1 kept the second bathroom as a WC of 5.5 m2 (maximum 3.43 m2)."""
    brief, result = _sample("g6_P1-F1-01_s3.json")
    c = GN.convert(brief, result, repair=True, lenient_doors=True, limits=LIM, mode="strict", tidy=True)
    assert c["ok"], c["reason"]
    wc = [cs for t, cs in _rooms_of_plan(c["plan"]).values() if t == "WC"]
    assert len(wc) == 1
    assert GR.clear_area(wc[0]) <= GR._size(LIM, "WC", "max_area", "5r") + 1e-6
    assert not GR.narrow(wc[0], 2)


# ------------------------------------------------------------------------------------------- 3: surplus merges ---

def test_a_surplus_bedroom_piece_goes_to_the_living_room_before_the_hall():
    # 2r: one bedroom too many; the small one (S) touches no bedroom, the hall over 3 sides, the living room over 2
    rows = ["RRRRRRRRCC",
            "RRRRRRRRCC",
            "RRRRRRRRCC",
            "LLLLLLLLCC",
            "LLLLLLLLCC",
            "LLLLLKSSCC",
            "LLLLLKSSCC",
            "LLLLLKSSCC"]
    brief, rooms = synth(rows)
    out, rep = GR.tidy(brief, rooms, "2r", ops=["merge"], limits=LIM)
    assert rep["merge"] == [["bedroom", "living"]]
    old = GR.MERGE_HABITABLE
    try:                                                                 # round 1: the neighbour with most wall, the hall
        GR.MERGE_HABITABLE = False
        _out, rep = GR.tidy(brief, rooms, "2r", ops=["merge"], limits=LIM)
        assert rep["merge"] == [["bedroom", "corridor"]]
    finally:
        GR.MERGE_HABITABLE = old


# ------------------------------------------------------------------------------------------- 4: extend the hall ---

REACH = ["CCSSSSSSRRRRRR"] * 6 + ["CCLLLLLLBBBBBB"] * 4


def test_the_hall_is_extended_through_a_room_to_a_room_reached_only_through_it():
    brief, rooms = synth(REACH)
    ent = {(0, 0), (1, 0)}
    out, rep = GR.repair(brief, rooms, "3r", frozen=ent, limits=LIM, ops=["walls", "spurs", "access", "extend"])
    assert rep["unreached_before"] == 1 and rep["unreached_after"] == 0
    assert rep["ops"]["extend"]["moves"] == 1
    o = by_ch(out)
    assert GR._run_on_line(o["C"]["cells"], o["R"]["cells"]) >= 2                     # R now has a wall on the hall
    s = o["S"]["cells"]
    assert GR.connected(s) and not GR.narrow(s, GR.width_cells(GR._size(LIM, "Children", "min_width", "3r")))
    assert GR.clear_area(s) >= GR._size(LIM, "Children", "min_area", "3r")            # the donor keeps its minimum
    _out, rep = GR.repair(brief, rooms, "3r", frozen=ent, limits=LIM, ops=["walls", "spurs", "access"])
    assert rep["unreached_after"] == 1                                                # without it R stays behind S


def test_path2_is_two_cells_wide_and_ends_on_a_whole_side_of_the_goal():
    hall = {(0, y) for y in range(6)} | {(1, y) for y in range(6)}
    free = {(x, y) for x in range(2, 8) for y in range(6)}
    goal = {(x, y) for x in range(8, 12) for y in range(6)}
    cs = GR._path2(hall, free, goal)
    assert cs and len(cs) == 12 and not GR.narrow(set(cs) | hall, 2)
    assert GR._run_on_line(set(cs) | hall, goal) >= 2


# ------------------------------------------------------------------------------------------- 5: swap types ---

SWAP = ["RRRRRRLLLLLL"] * 5 + ["BBBBBBLLLLLL"] * 5


def test_an_inner_bedroom_and_a_facade_bathroom_swap_types():
    brief, rooms = synth(SWAP)
    ent = {(6, 0), (7, 0)}
    out, rep = GR.repair(brief, rooms, "2r", frozen=ent, limits=LIM, ops=["swap"])
    assert rep["ops"]["swap"]["moves"] == 1
    o = {r["ch"]: r["family"] for r in out}
    assert o["R"] == "bathroom" and o["B"] == "bedroom"                               # the room on the facade sleeps
    out, rep = GR.repair(brief, rooms, "2r", frozen=ent, limits=LIM, ops=[])       # without it, nothing swaps
    assert {r["ch"]: r["family"] for r in out}["R"] == "bedroom"


def test_a_swap_is_refused_when_a_room_would_miss_its_minimum():
    rows = ["RRRRRRLLLLLL"] * 5 + ["BBBLLLLLLLLL"] * 5                                 # the bathroom is too small a bedroom
    brief, rooms = synth(rows)
    out, rep = GR.repair(brief, rooms, "2r", frozen={(6, 0), (7, 0)}, limits=LIM, ops=["swap"])
    assert rep["ops"]["swap"]["moves"] == 0


def test_a_small_living_room_and_a_large_bedroom_swap():
    rows = ["RRRRRRRRLLLL"] * 8 + ["CCCCCCCCCCCC"] * 2
    brief, rooms = synth(rows[::-1])                     # the hall on the top row, the rooms on the facade
    brief["edges"] = [{"kind": "facade", "side": "S", "line": 0, "from": 0, "to": 12}]
    out, rep = GR.repair(brief, rooms, "2r", frozen={(0, 9), (1, 9)}, limits=LIM, ops=["swap"])
    o = {r["ch"]: r["family"] for r in out}
    assert rep["ops"]["swap"]["moves"] == 1 and o["R"] == "living" and o["L"] == "bedroom"


# ------------------------------------------------------------------------------------------- 6: missing bedroom ---

def test_a_missing_bedroom_is_carved_at_the_facade_on_the_hall():
    rows = ["BBBBCCCCCCCCCCCCKKKK"] * 2 + ["RRRRRRLLLLLLLLLLLLLL"] * 6
    brief, rooms = synth(rows)
    ent = {(6, 7), (7, 7)}
    out, rep = GR.tidy(brief, rooms, "3r", frozen=ent, ops=["carve"], limits=LIM)
    assert rep["carve"] == [["bedroom", "living"]]
    new = out[-1]
    assert new["family"] == "bedroom"
    hall = by_ch(rooms)["C"]["cells"]
    assert GR._run_on_line(new["cells"], hall) >= 2
    assert any(y == 0 for (_x, y) in new["cells"])                                      # on the facade
    liv = next(r for r in out if r.get("ch") == "L")["cells"]
    assert GR.clear_area(liv) >= GR._size(LIM, "Living room", "min_area", "3r")
    assert not GR.narrow(new["cells"], GR.width_cells(GR._size(LIM, "Children", "min_width", "3r")))
    old = GR.CARVE_BEDROOM
    try:
        GR.CARVE_BEDROOM = False
        _out, rep = GR.tidy(brief, rooms, "3r", frozen=ent, ops=["carve"], limits=LIM)
        assert rep["carve"] == []
    finally:
        GR.CARVE_BEDROOM = old

