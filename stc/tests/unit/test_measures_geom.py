"""Unit tests of the measures of part 1b (topology, width profile, doors G13, entrance G14/G15, tree D01) and of the
door completion on hand-made drawings. The archive's key code is `stc.core.drawing_keys` (rebuild R3: archive_lib's
`relabel`, `canonical` and the key functions copied byte for byte from the paper's archive_lib.py, sha256 in its docstring);
until R5 these tests loaded archive_lib from the old clone through stc._vendor."""
from __future__ import annotations

import random

import pytest

from stc.core import drawing_keys as A_LIB   # archive_lib's code, byte copy (R3)
from stc.archive import doors as D
from stc.evals.measures import geom as GM
from stc.evals.measures import topology as TP

G = 0.625
KEY = "0.0,0.0;5.0,0.0;5.0,2.5;0.0,2.5"   # 8 x 4 cells


def rect_shape(apt_type="1r", door_wall=True):
    W, H = 8, 4
    cells = [(i, j) for i in range(W) for j in range(H)]
    sides = []
    for (i, j) in cells:
        for sd, nb in (("S", (i, j - 1)), ("N", (i, j + 1)), ("W", (i - 1, j)), ("E", (i + 1, j))):
            if nb in cells:
                continue
            door = sd == "W" and j in (1, 2)
            flag = "facade" if sd == "S" else ("corridor" if sd == "W" else "party")
            sides.append({"cell": [i, j], "side": sd, "flag": flag, "door": door})
    return {"shape_id": "test-rect", "outline_key": KEY, "type": apt_type, "W": W, "H": H, "cells": [list(c) for c in cells],
            "sides": sides, "app_door": {"sides": [[0, 1, "W"], [0, 2, "W"]], "a_m": [0.0, 0.625], "b_m": [0.0, 1.875]},
            "door_wall": {"sides": [[0, 0, "W"], [0, 1, "W"], [0, 2, "W"], [0, 3, "W"]]} if door_wall else None}


GRID = ["hhssssss", "hhssssss", "hhssssss", "hhssssss"]   # corridor h (x 0..1), studio s (x 2..7)
LEGEND = {"h": "Corridor", "s": "Studio"}


def doc_of(doors, doors_known=True):
    return {"hash": "test", "W": 8, "H": 4, "malformed": False, "doors_known": doors_known, "layout_hash": "x", "format": 1,
            "outline_key": KEY, "apt_type": "1r", "room_types": {"Corridor": 1, "Studio": 1},
            "layout": {"grid": GRID, "legend": LEGEND, "doors": doors}}


def m_of(doors):
    return GM.measure(doc_of(doors), rect_shape(), "id")


def door(rec, room):
    return [d for d in rec["doors"] if d["room"] == room and d["kind"] == "interior"]


# ---- topology ------------------------------------------------------------------------------------------------------

def test_topology_rectangle_l_ring_pinch():
    rect = [(i, j) for i in range(3) for j in range(2)]
    t = TP.room_topology(rect)
    assert (t["components"], t["holes"], t["pinch_vertices"], t["corners"], t["simple"]) == (1, 0, 0, 4, True)
    ell = [(0, 0), (1, 0), (2, 0), (0, 1)]
    assert TP.room_topology(ell)["corners"] == 6
    ring = [(i, j) for i in range(3) for j in range(3) if (i, j) != (1, 1)]
    t = TP.room_topology(ring)
    assert (t["components"], t["holes"], t["pinch_vertices"], t["corners"], t["simple"]) == (1, 1, 0, 8, False)
    diag = [(0, 0), (1, 1)]
    t = TP.room_topology(diag)
    assert (t["components"], t["holes"], t["pinch_vertices"], t["corners"]) == (2, 0, 1, 8)
    # one room touching itself at a corner (a U closed diagonally)
    u = [(0, 0), (0, 1), (0, 2), (1, 2), (2, 2), (2, 1), (1, 0)]   # (1,0) and (2,1) meet only at the vertex (2,1)
    t = TP.room_topology(u)
    assert t["components"] == 1 and t["pinch_vertices"] == 1 and not t["simple"]


def test_width_profile_equals_check_width_ok_on_random_rooms():
    C = D.Toolkit.get().C
    rnd = random.Random(20261013)
    for _ in range(300):
        cells = {(0, 0)}
        for _ in range(rnd.randint(1, 60)):
            i, j = rnd.choice(sorted(cells))
            di, dj = rnd.choice(((1, 0), (-1, 0), (0, 1), (0, -1)))
            cells.add((i + di, j + dj))
        cells = sorted(cells)
        assert GM.width_profile(cells) == [0] + [len(C._width_ok(cells, k)[1]) for k in range(1, 9)]


def test_corners_equal_the_traced_outline_on_simple_random_rooms():
    T = D.Toolkit.get()
    rnd = random.Random(7)
    n = 0
    for _ in range(300):
        cells = {(0, 0)}
        for _ in range(rnd.randint(1, 40)):
            i, j = rnd.choice(sorted(cells))
            di, dj = rnd.choice(((1, 0), (-1, 0), (0, 1), (0, -1)))
            cells.add((i + di, j + dj))
        t = TP.room_topology(cells)
        if t["simple"]:
            n += 1
            assert t["corners"] == len(T.outline_of_cells(sorted(cells)))
    assert n > 50


# ---- doors (G13), the tree (D01), R13 facts ------------------------------------------------------------------------

def test_two_cell_door_on_a_shared_wall():
    r = m_of([{"room": "s", "from": "h", "at": [2, 1.5]}, {"room": "s", "from": "h", "at": [2, 2.5]}])
    (d,) = door(r, "s")
    assert d["form"] == "sides" and d["n_sides"] == 2 and d["origin"] == "designed"
    assert d["sides_on_grid"] and d["sides_consecutive_collinear"] and d["sides_on_shared_wall"]
    assert d["point_m"] == [2 * G, 2 * G] and d["usable"] and d["in_tree"]
    rooms = {x["char"]: x for x in r["rooms"]}
    assert rooms["s"]["entered_from"] == "h" and rooms["s"]["n_doors"] == 1 and rooms["h"]["n_doors"] == 1
    assert r["apartment"]["rooms_without_door"] == [] and r["apartment"]["unreached_rooms"] == []


def test_one_cell_and_three_cell_doors():
    (d1,) = door(m_of([{"room": "s", "from": "h", "at": [2, 1.5]}]), "s")
    assert d1["form"] == "point" and d1["n_sides"] is None and d1["n_entries"] == 1
    (d3,) = door(m_of([{"room": "s", "from": "h", "at": [2, 0.5]}, {"room": "s", "from": "h", "at": [2, 1.5]},
                       {"room": "s", "from": "h", "at": [2, 2.5]}]), "s")
    assert d3["form"] == "sides" and d3["n_sides"] == 3 and d3["sides_consecutive_collinear"] and d3["sides_on_shared_wall"]
    # two sides that are not consecutive
    (dn,) = door(m_of([{"room": "s", "from": "h", "at": [2, 0.5]}, {"room": "s", "from": "h", "at": [2, 2.5]}]), "s")
    assert dn["form"] == "sides" and dn["sides_consecutive_collinear"] is False
    # a side not on the wall the two rooms share
    (dw,) = door(m_of([{"room": "s", "from": "h", "at": [3, 1.5]}, {"room": "s", "from": "h", "at": [3, 2.5]}]), "s")
    assert dw["sides_on_shared_wall"] is False and dw["usable"] is False


def test_legacy_point_door_and_e12_door_check():
    (d,) = door(m_of([{"room": "s", "from": "h", "at": [2, 2]}]), "s")
    assert d["form"] == "point" and d["on_shared_run"] and d["run_grids"] == 4 and d["end_distance_grids"] == 2 and d["usable"]
    (e,) = door(m_of([{"room": "s", "from": "h", "at": [2, 0.5]}]), "s")
    assert e["end_distance_grids"] == 0.5 and e["usable"] is False   # closer than 0.75 grids to the run end


def test_room_without_door():
    r = m_of([])
    rooms = {x["char"]: x for x in r["rooms"]}
    assert rooms["s"]["n_doors"] == 0 and rooms["s"]["reached"] is False
    assert r["apartment"]["rooms_without_door"] == ["s"] and r["apartment"]["unreached_rooms"] == ["s"]
    assert rooms["h"]["n_doors"] == 1 and rooms["h"]["entered_from"] == "entrance"   # the app entrance


# ---- entrance (G14, G15) ---------------------------------------------------------------------------------------------

def test_designer_entrance_two_sides_on_the_door_wall():
    ents = [{"room": "h", "from": "entrance", "at": [0, 1.5]}, {"room": "h", "from": "entrance", "at": [0, 2.5]}]
    r = m_of(ents + [{"room": "s", "from": "h", "at": [2, 1.5]}, {"room": "s", "from": "h", "at": [2, 2.5]}])
    a = r["apartment"]
    assert a["entrance_entries"] == 2 and a["entrance_valid"] and a["entrance_source"] == "designed"
    assert a["entrance_on_grid"] and a["entrance_on_outline"] and a["entrance_on_door_wall"] and a["entrance_consecutive"]
    assert a["entrance_same_room"] and a["entrance_one_room_owns_cells"] and a["entrance_room"] == "h"
    assert a["entrance_point_m"] == [0.0, 2 * G]
    rooms = {x["char"]: x for x in r["rooms"]}
    assert rooms["h"]["n_doors"] == 1


def test_designer_entrance_one_side_and_no_door_wall():
    r = m_of([{"room": "h", "from": "entrance", "at": [0, 1.5]}])
    a = r["apartment"]
    assert a["entrance_entries"] == 1 and a["entrance_valid"] is False and a["entrance_consecutive"] is False
    assert a["entrance_source"] == "app"   # the checker falls back to the app door
    r2 = GM.measure(doc_of([{"room": "h", "from": "entrance", "at": [0, 1.5]}, {"room": "h", "from": "entrance", "at": [0, 2.5]}]),
                    rect_shape(door_wall=False), "id")
    assert r2["apartment"]["entrance_on_door_wall"] is None and r2["apartment"]["entrance_valid"] is False


def test_no_entrance_entries_means_g15_not_computable():
    a = m_of([])["apartment"]
    assert a["entrance_entries"] == 0 and a["entrance_valid"] is None and a["entrance_on_door_wall"] is None
    assert a["entrance_source"] == "app" and a["entrance_room"] == "h" and a["entrance_point_m"] == [0.0, 1.25]


# ---- completion ------------------------------------------------------------------------------------------------------

def test_relabel_ext_equals_archive_lib_without_extra_fields():
    A = A_LIB
    lay = {"grid": GRID, "legend": LEGEND, "doors": [{"room": "s", "from": "h", "at": [2, 2]}]}
    assert D.relabel_ext(lay, True) == A.relabel(lay, True)
    assert D.relabel_ext(lay, False) == A.relabel(lay, False)
    ext = D.relabel_ext({**lay, "doors": [{"room": "s", "from": "h", "at": [2, 2], "origin": "inferred", "inference": "x"}]}, True)
    assert ext["doors"][0]["origin"] == "inferred" and ext["doors"][0]["room"] == "b"


def _drawn(doors, doors_known):
    A = A_LIB
    c = A.canonical({"grid": GRID, "legend": LEGEND, "doors": doors}, KEY, doors_known)
    return {"hash": c["hash"], "layout_hash": c["layout_hash"], "format": 1, "outline_key": KEY, "W": 8, "H": 4,
            "symmetries": c["syms"], "apt_type": "1r", "doors_known": doors_known, "malformed": False, "malformed_reason": None,
            "layout": c["layout"], "room_types": {"Corridor": 1, "Studio": 1}}, c["sym_from_stored"]


def test_complete_a_doors_unknown_drawing():
    d, sym = _drawn([], False)
    c = D.complete(d, rect_shape(), sym)
    assert c["category"] == "needs_inferred" and c["subcategory"] == "no_logged_doors" and c["needs_completion"]
    doc = c["doc"]
    assert doc["completed_from"] == d["hash"] and doc["hash"] != d["hash"] and doc["layout_hash"] == d["layout_hash"]
    origins = sorted(x["origin"] for x in doc["layout"]["doors"])
    assert origins == ["app", "app", "inferred"]
    assert all(x["inference"] == D.versions()["e12"] for x in doc["layout"]["doors"] if x["origin"] == "inferred")
    assert D.complete(d, rect_shape(), sym)["measured_hash"] == doc["hash"] == D.recompute_completed_hash(doc)
    # the measured drawing's tree is E12's
    m = GM.measure(doc, rect_shape(), c["measured_sym"])
    assert {x["char"]: (x["entered_from"], x["door_point_m"]) for x in m["rooms"]} == c["tree"]
    assert m["apartment"]["door_origins"] == {"app": 1, "inferred": 1}


def test_all_designed_drawing_needs_no_completion():
    d, sym = _drawn([{"room": "s", "from": "h", "at": [2, 2]}], True)
    c = D.complete(d, rect_shape(), sym)
    assert c["category"] == "all_designed" and not c["needs_completion"] and c["measured_hash"] == d["hash"]


def test_invalid_designed_door_is_kept_and_replaced():
    d, sym = _drawn([{"room": "s", "from": "h", "at": [2, 0.25]}], True)   # 0.25 grids from the run end: invalid
    c = D.complete(d, rect_shape(), sym)
    assert c["needs_completion"] and c["replaced_rooms"] and c["subcategory"] == "logged_none_designed"
    ds = c["doc"]["layout"]["doors"]
    assert sorted(x["origin"] for x in ds) == ["app", "app", "designed", "inferred"]
    (inf,) = [x for x in ds if x["origin"] == "inferred"]
    assert inf.get("replaces_invalid_designed") is True


def test_pl_id():
    assert GM.pl_id("a", "b", "id") == GM.pl_id("a", "b", "id") != GM.pl_id("a", "b", "mx")
    assert len(GM.pl_id("a", "b", "id")) == 64
