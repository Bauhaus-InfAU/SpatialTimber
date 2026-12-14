"""H201: the mechanical cures of H200 moved into the tools: the old door form converted on a plan
(`stc.archive.snap.convert_old_doors`) and the label swap (`stc.archive.refill.swap_labels`), on synthetic plans."""
from __future__ import annotations

from stc.archive import refill as RF
from stc.archive import snap as SN


def plan(grid, legend, doors):
    return {"grid": grid, "legend": legend, "doors": doors}


def test_a_point_at_a_grid_corner_gets_the_two_sides_of_the_shared_wall():
    p = plan(["aabb", "aabb"], {"a": "Living room", "b": "Bedroom"}, [{"room": "b", "from": "a", "at": [2, 1]}])
    r = SN.convert_old_doors(p)
    assert r["old_form"] == 1 and not r["ambiguous"] and len(r["converted"]) == 1
    c = r["converted"][0]
    assert c["form"] == "vertex point" and c["to"] == [[2, 0.5], [2, 1.5]] and c["moved_grids"] == 0 and not c["tie_same_wall"]
    assert sorted(d["at"] for d in r["plan"]["doors"]) == [[2, 0.5], [2, 1.5]]
    assert p["doors"] == [{"room": "b", "from": "a", "at": [2, 1]}]          # the input is not changed


def test_a_single_cell_side_is_widened_on_its_wall_with_the_tie_rule_of_ar24():
    # the shared wall x = 2 runs over 4 sides; the door is the side at pos 1. Positions p0 (sides 0, 1) and p1 (sides 1,
    # 2) are equally near; AR24 takes the one farther from the wall's ends: p1.
    p = plan(["aabb"] * 4, {"a": "Living room", "b": "Bedroom"}, [{"room": "b", "from": "a", "at": [2, 1.5]}])
    r = SN.convert_old_doors(p)
    c = r["converted"][0]
    assert c["form"] == "one cell side" and c["tie_same_wall"] is True
    assert c["to"] == [[2, 1.5], [2, 2.5]]


def test_a_door_already_of_two_sides_stays_and_three_sides_are_left_alone():
    two = [{"room": "b", "from": "a", "at": [2, 0.5]}, {"room": "b", "from": "a", "at": [2, 1.5]}]
    r = SN.convert_old_doors(plan(["aabb"] * 4, {"a": "Living room", "b": "Bedroom"}, two))
    assert r["old_form"] == 0 and r["plan"]["doors"] == two
    three = two + [{"room": "b", "from": "a", "at": [2, 2.5]}]
    r = SN.convert_old_doors(plan(["aabb"] * 4, {"a": "Living room", "b": "Bedroom"}, three))
    assert r["old_form"] == 0 and len(r["other"]) == 1 and r["other"][0]["sides"] == 3 and r["plan"]["doors"] == three


def test_ambiguous_wall_too_short():
    # a and b share one cell side only (x = 2, pos 1)
    p = plan(["aab", "ccb"], {"a": "Living room", "b": "Bedroom", "c": "Bathroom"}, [{"room": "b", "from": "a", "at": [2, 1.5]}])
    r = SN.convert_old_doors(p)
    assert [a["reason"] for a in r["ambiguous"]] == ["wall_too_short"] and not r["converted"]
    assert r["plan"]["doors"] == p["doors"]


def test_ambiguous_no_shared_wall():
    p = plan(["abc", "abc"], {"a": "Living room", "b": "Corridor", "c": "Bedroom"}, [{"room": "c", "from": "a", "at": [2, 1]}])
    r = SN.convert_old_doors(p)
    assert [a["reason"] for a in r["ambiguous"]] == ["no_shared_wall"]


def test_ambiguous_overlaps_door():
    doors = [{"room": "b", "from": "a", "at": [2, 0.5]}, {"room": "b", "from": "a", "at": [2, 1.5]},
             {"room": "a", "from": "b", "at": [2, 1]}]
    r = SN.convert_old_doors(plan(["aabb", "aabb"], {"a": "Living room", "b": "Bedroom"}, doors))
    assert [a["reason"] for a in r["ambiguous"]] == ["overlaps_door"] and r["plan"]["doors"] == doors


def test_the_entrance_and_an_open_kitchen_are_not_converted():
    doors = [{"room": "a", "from": "entrance", "at": [0, 1]}, {"room": "b", "from": "a", "at": [2, 1]}]
    r = SN.convert_old_doors(plan(["aabb", "aabb"], {"a": "Living room", "b": "Open kitchen"}, doors))
    assert r["old_form"] == 1 and [a["reason"] for a in r["ambiguous"]] == ["open_kitchen"]
    assert set(SN.OLD_FORM_REASONS) >= {a["reason"] for a in r["ambiguous"]}


BEDL = "FAIL BEDL Children's room 'c' (14.06 m²) is larger than the bedroom 'b' (12.5 m²); the bedroom is the largest bedroom (swap the two labels)"


def test_the_swap_reads_the_bedl_line_and_swaps_the_two_types():
    p = plan(["bbcc"], {"b": "Bedroom", "c": "Children", "a": "Living room"}, [])
    q, info = RF.swap_labels(p, {"failures": [BEDL]})
    assert q["legend"] == {"b": "Children", "c": "Bedroom", "a": "Living room"}
    assert info == {"children_to_bedroom": "c", "bedroom_to_children": "b", "areas_m2": [14.06, 12.5]}
    assert p["legend"]["b"] == "Bedroom"


def test_the_swap_takes_the_largest_childrens_room_of_several_lines():
    lines = [BEDL, "FAIL BEDL Children's room 'd' (16.0 m²) is larger than the bedroom 'b' (12.5 m²); the bedroom is the largest bedroom (swap the two labels)"]
    q, info = RF.swap_labels(plan(["bcd"], {"b": "Bedroom", "c": "Children", "d": "Children"}, []), {"failures": lines})
    assert info["children_to_bedroom"] == "d" and q["legend"] == {"b": "Children", "c": "Children", "d": "Bedroom"}


def test_no_swap_without_a_readable_line_or_with_other_room_types():
    p = plan(["bc"], {"b": "Bedroom", "c": "Children"}, [])
    assert RF.swap_labels(p, {"failures": ["FAIL R2 something"]})[0] is None
    q, why = RF.swap_labels(plan(["bc"], {"b": "Bedroom", "c": "Living room"}, []), {"failures": [BEDL]})
    assert q is None and "not a children's room and a bedroom" in why
