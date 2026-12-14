"""AR24: old designed point doors moved to the nearest valid 2-cell position (`stc.archive.snap`), on synthetic drawings."""
from __future__ import annotations

import copy

import pytest

from stc.archive import doors as D
from stc.archive import snap as SN


def drawing(grid: list[str], legend: dict, doors: list[dict], h: str = "0" * 64) -> dict:
    lay = D.relabel_ext({"grid": grid, "legend": legend, "doors": doors}, True)
    return {"hash": h, "layout_hash": "1" * 64, "format": 1, "outline_key": "k", "W": len(grid[0]), "H": len(grid),
            "symmetries": ["id"], "apt_type": "2r", "doors_known": True, "malformed": False, "malformed_reason": None,
            "room_types": sorted(set(legend.values())), "layout": lay}


def moved_entries(doc: dict) -> list[dict]:
    return [d for d in doc["layout"]["doors"] if d.get("snapping")]


def test_vertex_door_keeps_its_place_and_gets_the_two_sides():
    # a (x 0-1) | b (x 2-3), 2 rows: the shared wall is x = 2, sides at pos 0 and 1 (a run of exactly 2)
    d = drawing(["aabb", "aabb"], {"a": "Living room", "b": "Bedroom"}, [{"room": "b", "from": "a", "at": [2, 1]}])
    r = SN.snap_drawing(d)
    assert r["skipped"] is None and not r["unmovable"] and len(r["moved"]) == 1
    m = r["moved"][0]
    assert m["distance_grids"] == 0 and sorted(m["to"]) == [[2, 0.5], [2, 1.5]]
    es = moved_entries(r["doc"])
    assert len(es) == 2 and all(e["origin"] == "designed" and e["snapping"] == SN.SNAP_VERSION for e in es)
    assert all(e["snapped_from"] == {"drawing": d["hash"], "at": [2, 1]} for e in es)


def test_half_grid_door_tie_goes_to_the_more_central_position():
    # shared wall x = 2 of 4 sides (pos 0 to 3); a door at the midpoint of side 1 is 0.5 from the vertices 1 and 2;
    # the position with sides 1 and 2 keeps 1 side from both wall ends, the one with sides 0 and 1 touches the end
    d = drawing(["aabb"] * 4, {"a": "Living room", "b": "Bedroom"}, [{"room": "b", "from": "a", "at": [2, 1.5]}])
    m = SN.snap_drawing(d)["moved"][0]
    assert m["distance_grids"] == 0.5 and m["tied_positions"] == 2
    assert sorted(m["to"]) == [[2, 1.5], [2, 2.5]]


def test_tie_on_distance_and_margin_goes_to_the_smaller_position():
    # wall of 3 sides: a door at the midpoint of side 1 ties between sides 0-1 and 1-2 (both touch one wall end)
    d = drawing(["aabb"] * 3, {"a": "Living room", "b": "Bedroom"}, [{"room": "b", "from": "a", "at": [2, 1.5]}])
    m = SN.snap_drawing(d)["moved"][0]
    assert m["tied_positions"] == 2 and sorted(m["to"]) == [[2, 0.5], [2, 1.5]]


def test_nearest_is_deterministic_under_reordering():
    sides = {("v", 2, p) for p in range(5)} | {("h", 3, p) for p in range(2)}
    a = SN.nearest(sides, [2, 2.5])
    b = SN.nearest(set(sorted(sides, reverse=True)), [2, 2.5])
    assert a == b


def test_unmovable_doors_stay_points_with_their_reason():
    # rows top first: c (Open kitchen) is the bottom cell at x = 2; b and a share one side only (x = 2, pos 1)
    grid = ["aabb", "aacb"]
    legend = {"a": "Living room", "b": "Bedroom", "c": "Open kitchen"}
    d = drawing(grid, legend, [{"room": "c", "from": "a", "at": [2, 0.5]}, {"room": "b", "from": "a", "at": [2, 1.5]}])
    r = SN.snap_drawing(d)
    assert {u["room"]: u["reason"] for u in r["unmovable"]} == {"c": "open_kitchen", "b": "no_2cell_wall"}
    assert r["doc"] is None and not r["moved"]


def test_no_two_cell_wall():
    d = drawing(["ab", "cc"], {"a": "Living room", "b": "Bedroom", "c": "Corridor"}, [{"room": "b", "from": "a", "at": [1, 1.5]}])
    r = SN.snap_drawing(d)
    assert r["doc"] is None and [u["reason"] for u in r["unmovable"]] == ["no_2cell_wall"]


def test_entrance_and_two_cell_doors_untouched_and_original_unchanged():
    doors = [{"room": "a", "from": "entrance", "at": [0, 0.5]}, {"room": "b", "from": "a", "at": [2, 1]}]
    d = drawing(["aabb", "aabb"], {"a": "Living room", "b": "Bedroom"}, doors)
    before = copy.deepcopy(d)
    r = SN.snap_drawing(d)
    assert d == before
    ent = [e for e in D.drawn_form(r["doc"]["layout"])["doors"] if D.is_entrance(e)]
    assert len(ent) == 1 and ent[0]["at"] == [0, 0.5] and "snapping" not in ent[0] and "origin" not in ent[0]
    # a drawing whose interior doors are 2-cell already has nothing to move
    again = SN.snap_drawing(dict(r["doc"], hash_version=None, doors_snapped_from=None))
    assert again["skipped"] == "no designed point door"


def test_hash_is_content_address_of_original_and_doors():
    d = drawing(["aabb", "aabb"], {"a": "Living room", "b": "Bedroom"}, [{"room": "b", "from": "a", "at": [2, 1]}])
    r = SN.snap_drawing(d)
    doc = r["doc"]
    assert doc["hash_version"] == "dz1s" and doc["doors_snapped_from"] == d["hash"]
    assert SN.recompute_snapped_hash(doc) == doc["hash"] != d["hash"]
    assert doc["layout"]["grid"] == d["layout"]["grid"] and doc["layout_hash"] == d["layout_hash"]
    other = SN.snap_drawing(dict(d, hash="2" * 64))["doc"]
    assert other["hash"] != doc["hash"]          # the original is part of the address
    line = SN.lineage_line(doc)
    assert line["relation"] == "doors_snapped" and line["child"] == {"hash": doc["hash"]} and line["parent"] == {"hash": d["hash"]}


@pytest.mark.parametrize("skip,field", [("malformed", {"malformed": True}), ("doors not logged", {"doors_known": False}),
                                        ("completed drawing", {"completed_from": "x"})])
def test_skips(skip, field):
    d = drawing(["aabb", "aabb"], {"a": "Living room", "b": "Bedroom"}, [{"room": "b", "from": "a", "at": [2, 1]}])
    assert SN.snap_drawing(dict(d, **field))["skipped"] == skip


def test_proxy_collapses_two_cell_doors_to_their_midpoint():
    d = drawing(["aabb"] * 3, {"a": "Living room", "b": "Bedroom"}, [{"room": "b", "from": "a", "at": [2, 1.5]}])
    doc = SN.snap_drawing(d)["doc"]
    px = SN._proxy(doc)
    ds = D.drawn_form(px["layout"])["doors"]
    assert len(ds) == 1 and ds[0]["at"] == [2, 1] and ds[0][SN._AXIS] == "y"
