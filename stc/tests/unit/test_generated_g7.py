"""G7: review round 3 of the generated layouts' repair and ranking (`stc.floorplan.generated_repair`,
`stc.floorplan.generated_rank`): the hall trimmed of the cells no door needs, the living room against the largest
bedroom (a swap guard, a final swap, a ranking term).

Synthetic rooms on small briefs (rows of letters, facade on the south side, the bottom row) and a recorded sample of the
G4 review (`fixtures/generated/g7_*.json`: its brief and the layout service's result).
"""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from stc.floorplan import generated as GN
from stc.floorplan import generated_rank as RK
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


# ------------------------------------------------------------------------------------------- 1: hall trim ---

# a hall 4 rows deep over a living room and a bedroom on the facade, a bathroom beside it; the entrance top left
DEEP = ["CCCCCCCCCCCCBBBB"] * 4 + ["LLLLLLLLRRRRRRRR"] * 6


def test_a_deep_hall_gives_whole_sides_to_the_rooms_beside_it():
    brief, rooms = synth(DEEP)
    ent = {(0, 9), (1, 9)}
    out, rep = GR.repair(brief, rooms, "2r", frozen=ent, limits=LIM, ops=["access", "trim"])
    o = by_ch(out)
    hall = o["C"]["cells"]
    assert rep["ops"]["trim"]["moves"] >= 1 and len(hall) == 24                   # 2 rows of 12 left: its minimum width
    assert GR.connected(hall) and not GR.narrow(hall, 2) and ent <= hall
    assert len(o["L"]["cells"]) == 64 and len(o["R"]["cells"]) == 56                # each took the side it faced
    runs = GR._Plan(brief, out, "2r", ent, LIM, True).runs()
    k = {r["ch"]: j for j, r in enumerate(out)}
    for ch in "LRB":                                                                # every door wall kept
        assert runs[tuple(sorted((k["C"], k[ch])))] >= 2
    out0, rep0 = GR.repair(brief, rooms, "2r", frozen=ent, limits=LIM, ops=["access"])   # without it, nothing moves
    assert len(by_ch(out0)["C"]["cells"]) == 48


def test_the_trim_is_off_with_its_switch(monkeypatch):
    brief, rooms = synth(DEEP)
    monkeypatch.setattr(GR, "HALL_TRIM", False)
    out, rep = GR.repair(brief, rooms, "2r", frozen={(0, 9), (1, 9)}, limits=LIM, ops=["access", "trim"])
    assert rep["ops"]["trim"]["moves"] == 0 and len(by_ch(out)["C"]["cells"]) == 48


# a dead-end arm of the hall runs on past the bedroom's door wall along the living room
ARM = ["CCCCCCCCCCCCCCCC",
       "CCCCCCCCCCCCCCCC",
       "RRRRRRLLLLLLLLLL",
       "RRRRRRLLLLLLLLLL",
       "RRRRRRLLLLLLLLLL",
       "RRRRRRLLLLLLLLLL",
       "RRRRRRLLLLLLLLLL",
       "RRRRRRLLLLLLLLLL"]


def test_a_dead_end_arm_goes_to_the_living_room_and_the_bedroom_keeps_its_door_wall():
    brief, rooms = synth(ARM)
    ent = {(15, 7), (15, 6)}                                   # the entrance at the east end of the hall
    brief["edges"].append({"kind": "facade", "side": "N", "line": 8, "from": 0, "to": 16})
    out, rep = GR.repair(brief, rooms, "2r", frozen=ent, limits=LIM, ops=["access", "trim"])
    o = by_ch(out)
    hall = o["C"]["cells"]
    assert rep["ops"]["trim"]["moves"] >= 1 and len(hall) < 32
    assert ent <= hall and GR.connected(hall) and not GR.narrow(hall, 2)
    k = {r["ch"]: j for j, r in enumerate(out)}
    runs = GR._Plan(brief, out, "2r", ent, LIM, True).runs()
    assert runs[tuple(sorted((k["C"], k["R"])))] >= 2                               # the bedroom's door wall stays


def test_a_bedroom_never_grows_past_the_living_room_by_the_trim():
    rows = ["CCCCCCCCCCCCCCCC"] * 4 + ["LLLLLLLLRRRRRRRR"] * 6
    brief, rooms = synth(rows)
    rooms = [dict(r, family="bedroom") if r["ch"] == "R" else r for r in rooms]
    ent = {(0, 9), (1, 9)}
    out, rep = GR.repair(brief, rooms, "2r", frozen=ent, limits=LIM, ops=["access", "trim"])
    o = by_ch(out)
    assert GR.clear_area(o["R"]["cells"]) <= GR.clear_area(o["L"]["cells"]) + 1e-6


def test_trim_moves_offer_single_walls_and_whole_sides():
    brief, rooms = synth(DEEP)
    P = GR._Plan(brief, rooms, "2r", {(0, 9), (1, 9)}, LIM, True)
    _s, d = P.score()
    h = next(j for j, r in enumerate(rooms) if r["ch"] == "C")
    moves = GR._trim_moves(P, h, d["types"])
    k = {r["ch"]: j for j, r in enumerate(rooms)}
    sides = [g for _c, g in moves if set(g) == {k["L"], k["R"]}]
    assert sides and max(sum(len(v) for v in g.values()) for g in sides) == 36      # 3 deep: the 4th row holds the entrance
    assert all(not (set().union(*g.values()) & {(0, 9), (1, 9)}) for _c, g in moves)   # never the entrance
    assert not any(k["B"] in g for _c, g in moves)                                    # a bathroom takes nothing


# ------------------------------------------------------------------------------------------- 2: living room ---

SMALL_LIVING = ["CCCCCCCCCCCCCCCC"] * 2 + ["LLLLLLRRRRRRRRRR"] * 6


def test_living_small_compares_the_living_room_with_the_largest_bedroom():
    brief, rooms = synth(SMALL_LIVING)
    P = GR._Plan(brief, rooms, "2r", {(0, 7), (1, 7)}, LIM, True)
    assert GR.living_small(P)
    fam = ["bedroom" if f == "living" else ("living" if f == "bedroom" else f) for f in P.fam]
    assert not GR.living_small(P, fam)


def test_a_living_room_smaller_than_the_bedroom_swaps_with_it():
    brief, rooms = synth(SMALL_LIVING)
    out, rep = GR.repair(brief, rooms, "2r", frozen={(0, 7), (1, 7)}, limits=LIM, ops=["access", "livswap"])
    o = {r["ch"]: r["family"] for r in out}
    assert rep["ops"]["livswap"]["moves"] == 1 and o["L"] == "bedroom" and o["R"] == "living"
    out, rep = GR.repair(brief, rooms, "2r", frozen={(0, 7), (1, 7)}, limits=LIM, ops=["access"])
    assert {r["ch"]: r["family"] for r in out}["L"] == "living"                      # without it, nothing swaps


def test_the_living_swap_keeps_an_open_kitchen_on_the_living_room():
    rows = ["CCCCCCCCCCCCCCCCCCCC"] * 2 + ["KKKKLLLLLLRRRRRRRRRR"] * 6
    brief, rooms = synth(rows)
    out, rep = GR.repair(brief, rooms, "2r", frozen={(0, 7), (1, 7)}, limits=LIM, ops=["access", "livswap"])
    o = {r["ch"]: r["family"] for r in out}
    assert rep["ops"]["livswap"]["moves"] == 0 and o["L"] == "living"


def test_the_living_swap_never_takes_the_entrances_room():
    rows = ["LLLLLLRRRRRRRRRR"] * 6
    brief, rooms = synth(rows)
    out, rep = GR.repair(brief, rooms, "1r", frozen={(0, 5), (1, 5)}, limits=LIM, ops=["access", "livswap"])
    assert rep["ops"]["livswap"]["moves"] == 0


def test_the_swap_guard_weighs_a_living_room_left_smaller(monkeypatch):
    # G6's case: a small living room and a large bedroom swap (the living room ends larger: the guard lets it pass)
    rows = ["RRRRRRRRLLLL"] * 8 + ["CCCCCCCCCCCC"] * 2
    brief, rooms = synth(rows[::-1])
    out, rep = GR.repair(brief, rooms, "2r", frozen={(0, 9), (1, 9)}, limits=LIM, ops=["swap"])
    assert rep["ops"]["swap"]["moves"] == 1
    # the same swap read as leaving the living room smaller, with a term heavier than its gain: refused
    monkeypatch.setattr(GR, "LIVING_WEIGHT", 1000.0)
    monkeypatch.setattr(GR, "living_small", lambda P, fam=None, cells=None, margin=0.0: fam is not None and list(fam) != list(P.fam))
    out, rep = GR.repair(brief, rooms, "2r", frozen={(0, 9), (1, 9)}, limits=LIM, ops=["swap"])
    assert rep["ops"]["swap"]["moves"] == 0
    monkeypatch.setattr(GR, "LIVING_GUARD", False)                                  # without the guard: taken
    out, rep = GR.repair(brief, rooms, "2r", frozen={(0, 9), (1, 9)}, limits=LIM, ops=["swap"])
    assert rep["ops"]["swap"]["moves"] == 1


def test_the_ranking_weighs_a_living_room_smaller_than_the_largest_bedroom():
    small = {"legend": {"a": "Living room", "b": "Bedroom", "c": "Corridor"},
             "grid": ["cccccccccc", "aaaabbbbbb", "aaaabbbbbb", "aaaabbbbbb", "aaaabbbbbb"]}
    large = {"legend": dict(small["legend"]), "grid": ["cccccccccc"] + ["aaaaaabbbb"] * 4}
    assert RK.living_smaller(small) and not RK.living_smaller(large)
    assert RK.living_smaller({"legend": {"a": "Studio"}, "grid": ["aaaa"]}) is False
    # an Open kitchen is one space with the living room: 3 + 3 columns against 4 is not smaller (P3-F3-01),
    # while the same plan with a closed Kitchen is
    opened = {"legend": {"a": "Living room", "k": "Open kitchen", "b": "Bedroom", "c": "Corridor"},
              "grid": ["cccccccccc"] + ["aaakkkbbbb"] * 4}
    assert not RK.living_smaller(opened)
    assert RK.living_smaller({"legend": {**opened["legend"], "k": "Kitchen"}, "grid": opened["grid"]})
    ks = RK.rank_key(False, ["max-corners"], {}, 0, plan=small)
    kl = RK.rank_key(False, ["max-corners"], {}, 1, plan=large)
    assert ks[1] == RK.score(["max-corners"])[0] + RK.LIVING_WEIGHT and kl < ks
    assert RK.rank_key(False, ["max-corners"], {}, 0) == RK.rank_key(False, ["max-corners"], {}, 0, plan=large)
    assert RK.rank_key(True, [], {}, 5, plan=small) < RK.rank_key(False, ["max-corners"], {}, 0, plan=large)   # complying first


def test_the_ranking_term_is_off_with_its_switch(monkeypatch):
    small = {"legend": {"a": "Living room", "b": "Bedroom"}, "grid": ["aaaabbbbbb"] * 4}
    monkeypatch.setattr(RK, "LIVING_RANK", False)
    assert RK.rank_key(False, [], {}, 0, plan=small)[1] == 0


def test_block_parts_reads_a_step_joined_over_one_cell_as_two_parts():
    z = {(x, 0) for x in range(4)} | {(x, 1) for x in range(8)} | {(x, 2) for x in range(4, 8)}
    assert not GR.narrow(z, 2) and GR.block_parts(z, 2) == 2                      # every cell in a 2 x 2 square, yet pinched
    assert GR.block_parts({(x, y) for x in range(6) for y in range(2)}, 2) == 1
    assert GR.block_parts({(x, 0) for x in range(3)}, 2) == 3


def test_the_trim_never_leaves_the_hall_joined_over_one_cell():
    brief, rooms = synth(DEEP)
    ent = {(0, 9), (1, 9)}
    out, _rep = GR.repair(brief, rooms, "2r", frozen=ent, limits=LIM, ops=["access", "trim"])
    assert GR.block_parts(by_ch(out)["C"]["cells"], 2) == 1


def test_a_living_room_only_a_little_smaller_keeps_its_place():
    rows = ["CCCCCCCCCCCCCCCC"] * 2 + ["CCLLLLLLRRRRRRRR"] + ["LLLLLLLLRRRRRRRR"] * 5   # 2 cells less: under the margin
    brief, rooms = synth(rows)
    P = GR._Plan(brief, rooms, "2r", {(0, 7), (1, 7)}, LIM, True)
    assert GR.living_small(P) and not GR.living_small(P, margin=GR.LIVING_MARGIN)
    out, rep = GR.repair(brief, rooms, "2r", frozen={(0, 7), (1, 7)}, limits=LIM, ops=["access", "livswap"])
    assert rep["ops"]["livswap"]["moves"] == 0


# ------------------------------------------------------------------------------------------- recorded sample ---

def _convert_fixture(name: str, monkeypatch=None, **flags):
    d = json.loads((FIX / name).read_text(encoding="utf-8"))
    for k, v in flags.items():
        monkeypatch.setattr(GR, k, v)
    c = GN.convert(d["brief"], d["result"], repair=True, lenient_doors=True, limits=LIM, mode="strict", tidy=True)
    assert c["ok"], c["reason"]
    p = c["plan"]
    H = len(p["grid"])
    rooms: dict = {}
    for y, row in enumerate(p["grid"]):
        for x, ch in enumerate(row):
            if ch != "#":
                rooms.setdefault(p["legend"][ch], []).append((x, H - 1 - y))
    return c, rooms


def test_tb_f3_04_gets_the_living_room_on_its_larger_room_and_a_shorter_hall(monkeypatch):
    """G4 sample 4 of TB-F3-04 (4r): round 2 left the living room at 17.4 m2 beside a bedroom of 23.1 m2, and a hall arm
    past the bathroom; round 3 swaps the two and gives the arm's end to the bedroom."""
    c, rooms = _convert_fixture("g7_TB-F3-04_s4.json")
    ops = [m[0] for m in c["repair"]["moves"]]
    assert "livswap" in ops and "trim" in ops
    assert not RK.living_smaller(c["plan"])
    hall = set(rooms["Corridor"])
    assert GR.connected(hall) and GR.block_parts(hall, 2) == 1
    c0, rooms0 = _convert_fixture("g7_TB-F3-04_s4.json", monkeypatch, HALL_TRIM=False, LIVING_SWAP=False)
    assert RK.living_smaller(c0["plan"]) and len(rooms0["Corridor"]) > len(hall)
