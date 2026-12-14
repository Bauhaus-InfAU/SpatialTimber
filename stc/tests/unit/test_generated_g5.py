"""G5: review round 1 of the generated layouts' repair and ranking (`stc.floorplan.generated_repair`, `generated_rank`,
`generated`): wall moves of 1 to 4 cells and grow to the minimum, the programme (merge, carve, the hard filter), balcony
strips, the width guard of strict mode, the double counting of one rule, both namings of a kitchen.

Synthetic rooms on small briefs (rows of letters, facade on the south side) and one recorded sample of the G4 review
(`fixtures/generated/g4_P1-F1-04_s1.json`: its brief and the layout service's result).
"""
from __future__ import annotations

import json
from collections import Counter
from pathlib import Path

from stc.floorplan import generated as GN
from stc.floorplan import generated_rank as RK
from stc.floorplan import generated_repair as GR

FIX = Path(__file__).resolve().parents[1] / "fixtures" / "generated"
LIM = GR.limits_of()
FAM = {"L": "living", "K": "kitchen", "k": "kitchen", "B": "bathroom", "b": "bathroom", "C": "corridor", "c": "corridor",
       "R": "bedroom", "S": "bedroom", "G": "balcony"}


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


def picture(rooms: list[dict], H: int, W: int) -> list[str]:
    own = {c: r.get("ch", r["family"][0]) for r in rooms for c in r["cells"]}
    return ["".join(own.get((x, H - 1 - r), "?") for x in range(W)) for r in range(H)]


def fams(rooms) -> Counter:
    return Counter(r["family"] for r in rooms)


# ------------------------------------------------------------------------------------------- 1: k walls, grow ---

def test_a_wall_moves_by_two_cells_where_one_cell_would_leave_the_room_as_narrow():
    rows = ["RRRRRRRRSS"] * 6               # S: a children's room 1.25 m wide beside a large bedroom
    brief, rooms = synth(rows)
    out, rep = GR.repair(brief, rooms, "3r", ops=["walls"], limits=LIM)
    assert picture(out, 6, 10) == ["RRRRRRSSSS"] * 6
    assert rep["ops"]["walls_k"]["moves"] == 1 and rep["ops"]["walls"]["moves"] == 0
    old = GR.WALL_K
    try:                                   # one cell at a time stalls: the room is as narrow after the first step
        GR.WALL_K = 1
        out, rep = GR.repair(brief, rooms, "3r", ops=["walls"], limits=LIM)
        assert picture(out, 6, 10) == rows
    finally:
        GR.WALL_K = old


def test_grow_brings_a_one_cell_bathroom_to_its_minimum_in_one_step():
    rows = ["RRRRRRRRRRRR"] * 7 + ["RRRRRRRRRRRB"] * 2
    brief, rooms = synth(rows)
    out, rep = GR.repair(brief, rooms, "2r", ops=["walls", "spurs"], limits=LIM)
    assert sum(1 for r in picture(out, 9, 12) for c in r if c == "B") == 2      # walls and spurs alone: stalled
    out, rep = GR.repair(brief, rooms, "2r", ops=["walls", "spurs", "grow"], limits=LIM)
    bath = next(r["cells"] for r in out if r["ch"] == "B")
    assert rep["ops"]["grow"]["moves"] >= 1
    assert not GR.narrow(bath, GR.width_cells(GR._size(LIM, "Bathroom", "min_width", "2r")))
    assert GR.clear_area(bath) >= GR._size(LIM, "Bathroom", "min_area", "2r")
    bed = next(r["cells"] for r in out if r["ch"] == "R")
    assert GR.connected(bed) and not GR.narrow(bed, 4)                           # the donor keeps its own minimum


# ------------------------------------------------------------------------------------------- 2: the programme ---

def test_a_second_kitchen_is_merged_into_the_kitchen_it_touches():
    rows = ["KKKkkLLLLLLL"] * 5 + ["RRRRRRBBBCCC"] * 5
    brief, rooms = synth(rows)
    out, rep = GR.tidy(brief, rooms, "2r", ops=["merge"], limits=LIM)
    assert fams(out)["kitchen"] == 1 and rep["merge"] == [["kitchen", "kitchen"]]
    assert len(next(r for r in out if r["family"] == "kitchen")["cells"]) == 25


def test_a_kitchen_that_touches_no_kitchen_goes_to_the_living_room():
    rows = ["KKKLLLLLLkk"] * 5 + ["RRRRRRBBBCC"] * 5
    brief, rooms = synth(rows)
    out, rep = GR.tidy(brief, rooms, "2r", ops=["merge"], limits=LIM)
    assert fams(out)["kitchen"] == 1 and rep["merge"] == [["kitchen", "living"]]
    assert next(r for r in out if r["ch"] == "K")["cells"]                       # the larger kitchen stays


def test_a_second_bathroom_is_merged_unless_the_programme_allows_a_wc():
    rows = ["LLLLLLLLKKK"] * 5 + ["RRRRRRBBBbb"] * 5
    brief, rooms = synth(rows)
    out, rep = GR.tidy(brief, rooms, "3r", ops=["merge"], limits=LIM)          # 3 rooms: no WC
    assert fams(out)["bathroom"] == 1 and rep["merge"] == [["bathroom", "bathroom"]]
    out, rep = GR.tidy(brief, rooms, "4r", ops=["merge"], limits=LIM)          # 4 rooms: a WC may stay
    assert fams(out)["bathroom"] == 2 and rep["merge"] == []


def test_two_hall_pieces_become_one_and_the_entrance_piece_is_never_merged_away():
    rows = ["CCLLLLLLcc"] * 4 + ["RRRRRKKKBB"] * 5
    brief, rooms = synth(rows)
    hall = next(r for r in rooms if r["ch"] == "C")
    out, rep = GR.tidy(brief, rooms, "2r", ops=["merge"], limits=LIM, frozen={next(iter(hall["cells"]))})
    assert fams(out)["corridor"] == 1 and next(r for r in out if r["ch"] == "C")["cells"] == hall["cells"]
    assert rep["merge"] and rep["merge"][0][0] == "corridor"


def test_the_hard_filter_is_the_programme_of_programme_rooms():
    three = {"a": "Living room", "b": "Open kitchen", "c": "Bathroom", "d": "Bedroom", "e": "Children", "f": "Corridor"}
    assert RK.room_count({"legend": three}, "3r", LIM) == (True, "")
    ok, why = RK.room_count({"legend": dict(three, g="Kitchen")}, "3r", LIM)                    # two kitchens
    assert not ok and "2 kitchens where 1" in why
    assert RK.room_count({"legend": dict(three, g="Kitchen")}, "3r")[0]                         # G2's filter took it
    assert not RK.room_count({"legend": dict(three, g="WC")}, "3r", LIM)[0]                     # no WC in 3 rooms
    assert not RK.room_count({"legend": dict(three, g="Corridor")}, "3r", LIM)[0]               # one hall at most
    four = dict(three, g="Children", h="WC", i="Loggia", j="Storage room")
    assert RK.room_count({"legend": four}, "4r", LIM) == (True, "")
    off = dict(LIM, programme=dict(LIM["programme"], ticked=False))                             # unticked: G2's
    assert RK.room_count({"legend": dict(three, g="Kitchen")}, "3r", off)[0]


# ------------------------------------------------------------------------------------------- 3: missing rooms ---

def test_a_missing_bathroom_is_carved_from_a_neighbour_of_the_hall_that_keeps_its_minimum():
    rows = ["LLLLLLLLLLLLLLLL"] * 5 + ["CCCCCCCCCCCCCCCC"] * 2 + ["RRRRRRRRSSSSKKKK"] * 8
    brief, rooms = synth(rows)
    out, rep = GR.tidy(brief, rooms, "3r", ops=["carve"], limits=LIM)
    assert rep["carve"] and rep["carve"][0][0] == "bathroom" and fams(out)["bathroom"] == 1
    bath = next(r["cells"] for r in out if r["family"] == "bathroom")
    hall = next(r["cells"] for r in out if r["family"] == "corridor")
    assert GR._run_on_line(bath, hall) >= 2                                      # its door from the hall
    assert not GR.narrow(bath, 3) and GR.clear_area(bath) >= GR._size(LIM, "Bathroom", "min_area", "3r")
    for r in out:
        if r["family"] in ("bedroom", "living"):
            assert GR.connected(r["cells"]) and not GR.narrow(r["cells"], 4)


def test_a_missing_kitchen_is_carved_as_an_open_kitchen_from_the_living_room_at_the_facade():
    rows = ["RRRRRRRRBBBB"] * 5 + ["CCCCCCCCCCCC"] * 2 + ["LLLLLLLLLLLL"] * 6
    brief, rooms = synth(rows)
    out, rep = GR.tidy(brief, rooms, "2r", ops=["carve"], limits=LIM)
    assert rep["carve"] == [["kitchen", "living"]]
    k = next(r["cells"] for r in out if r["family"] == "kitchen")
    liv = next(r["cells"] for r in out if r["family"] == "living")
    assert any(y == 0 for (_x, y) in k)                                          # at the facade
    assert GR._run_on_line(k, liv) * 0.625 >= LIM["lines"]["open-kitchen-contact"] - 1e-9
    assert GR.clear_area(liv) >= GR._size(LIM, "Living room", "min_area", "2r")


# ------------------------------------------------------------------------------------------- 4: balcony strips ---

def test_a_balcony_strip_goes_to_the_rooms_behind_it_and_a_deep_one_stays_a_loggia():
    rows = ["RRRRRRLLLLLL"] * 6 + ["GGGGGGGGGGGG"]
    brief, rooms = synth(rows)
    out, rep = GR.tidy(brief, rooms, "2r", ops=["strips"], limits=LIM)
    assert rep["strips"] == 1 and rep["strip_cells"] == 12 and "balcony" not in fams(out)
    assert picture(out, 7, 12)[-1] == "RRRRRRLLLLLL"
    rows = ["RRRRRRLLLLLL"] * 6 + ["GGGGGGGGGGGG"] * 3                          # 1.875 m deep: a loggia
    brief, rooms = synth(rows)
    out, rep = GR.tidy(brief, rooms, "2r", ops=["strips"], limits=LIM)
    assert rep["strips"] == 0 and rep["loggias"] == 1 and fams(out)["balcony"] == 1


def test_a_loggia_off_the_living_room_is_entered_from_the_largest_habitable_room():
    grid = ["aaaaaa", "aaaaaa", "aaaaaa", "bbcccc", "bb####", "bb####", "bb####", "bb####", "bb####"]
    plan = {"legend": {"a": "Loggia", "b": "Bedroom", "c": "Children"}, "grid": grid}
    doors = GN._zone_doors(plan, Counter())
    assert {d["from"] for d in doors} == {"b"} and {d["room"] for d in doors} == {"a"}
    plan["legend"]["c"] = "Living room"                                           # the living room first
    assert {d["from"] for d in GN._zone_doors(plan, Counter())} == {"c"}


# ------------------------------------------------------------------------------------------- 5: width guard ---

def _sample():
    d = json.loads((FIX / "g4_P1-F1-04_s1.json").read_text(encoding="utf-8"))
    return d["brief"], d["result"]


def _cells(plan: dict, types) -> set:
    H = len(plan["grid"])
    chs = {c for c, t in plan["legend"].items() if t in types}
    return {(x, H - 1 - y) for y, row in enumerate(plan["grid"]) for x, c in enumerate(row) if c in chs}


def test_strict_repair_never_leaves_a_room_narrower_the_open_kitchen_of_p1_f1_04():
    brief, result = _sample()
    plain = GN.convert(brief, result, lenient_doors=True, limits=LIM)
    k0 = _cells(plain["plan"], ("Open kitchen", "Kitchen"))
    assert GR.min_width_cells(k0, 4) == 3
    for ops in (True, ["spurs", "walls", "access", "wc"]):
        fixed = GN.convert(brief, result, repair=ops, lenient_doors=True, limits=LIM, mode="strict")
        assert fixed["ok"]
        k1 = _cells(fixed["plan"], ("Open kitchen", "Kitchen"))
        assert GR.min_width_cells(k1, 4) >= 3, fixed["plan"]["grid"]          # G4: a 1-cell arm (0.47 m) was left


def test_the_width_guard_reads_a_thinner_arm_as_a_further_failure_whatever_the_type():
    P = GR._Plan(*synth(["KKKKKKKK", "KKKKKKKK", "KKKKKKKK"]), "2r", set(), LIM, False)
    three = {(x, y) for x in range(8) for y in range(3)}
    arm = {(x, y) for x in range(3, 8) for y in range(2)} | {(x, 2) for x in range(8)}
    for t in ("Kitchen", "Open kitchen", "Kitchen*", "Bedroom", "Bathroom"):
        _s, f0 = P.room_score(t, three)
        _s, f1 = P.room_score(t, arm)
        if "min-room-width" in f0:
            assert not GR._no_new_fail({"rooms": {0: f0}}, {"rooms": {0: f1}}, strict=True), t
            assert GR._no_new_fail({"rooms": {0: f0}}, {"rooms": {0: f1}}, strict=False), t


# ------------------------------------------------------------------------------------------- 6: double count ---

def test_entrance_into_hub_failing_only_by_the_reach_rule_counts_once():
    why = {"entrance-into-hub": "R8, R11: fail, pass", "reach-through-circulation": "R8: fail: Bedroom 'c' is not reached"}
    assert RK.score(["entrance-into-hub", "reach-through-circulation", "not valid"], why) == (10.0, 1)
    why2 = dict(why, **{"entrance-into-hub": "R8, R11: fail, fail"})                   # R11 itself fails: both count
    assert RK.score(["entrance-into-hub", "reach-through-circulation"], why2)[0] == 20.0
    assert RK.score(["entrance-into-hub"], why)[0] == 10.0                               # alone it counts
    assert RK.broken(["entrance-into-hub", "reach-through-circulation"]) == ["entrance-into-hub", "reach-through-circulation"]


# ------------------------------------------------------------------------------------------- 7: both namings ---

def test_an_open_kitchen_is_also_given_as_a_separate_kitchen_with_a_door():
    brief, result = _sample()
    c = GN.convert(brief, result, lenient_doors=True, limits=LIM, kitchens="both")
    assert c["ok"] and "Open kitchen" in c["plan"]["legend"].values()
    alt = c["alt"]
    assert alt["ok"] and "Open kitchen" not in alt["plan"]["legend"].values()
    k = next(ch for ch, t in alt["plan"]["legend"].items() if t == "Kitchen")
    assert any(d["room"] == k for d in alt["plan"]["doors"])
    assert alt["plan"]["source"]["kitchen"] == "separate"
    assert alt["plan"]["grid"] == c["plan"]["grid"]
    assert "alt" not in GN.convert(brief, result, lenient_doors=True, limits=LIM)                 # "open": one naming
    assert GN.convert(brief, result, lenient_doors=True, limits=LIM, kitchens="closed")["plan"]["legend"] == alt["plan"]["legend"]
