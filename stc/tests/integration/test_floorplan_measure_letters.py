"""The two measures that look up shared walls, `sleeping-beside-day-zone` and `interior-wall-length`, on one set of
letters (H105).

Every room key of the measures is the checker's letter (the archive's canonical letters, `tools.run_letters` maps them
to the plan's own). Before H105 `compute_measures` counted the shared cell sides on the plan's letters and looked them
up with the checker's, so wherever the two differ a sleeping room beside the day zone was missed or the wrong room was
named, and the open side of an open kitchen zone was not left out of the interior wall. Now the sides are counted on
the drawing the checker measured. The plans here have letters that differ from the checker's: the C243 fixture with its
letters renamed, and three accepted designs of a copy of the architect's project "Test design studio" (H102's copy, subdivision
S2; copied into `measures_letters_fixtures/`): F2-06 (J17, stored mirrored, sym `my`), F2-07 (J9) and F1-07 (J10), each
with an open kitchen zone, the last two with a loggia zone. Each value is checked against a count on the plan's own
cells written here (`by_hand`) and against the number counted by hand from the grid (the docstrings). The zone list is
the frozen copy of test_zones. No agent is called; the archive is only read (the brief of the 2r pool shape 007ac284d402).
"""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from stc.floorplan import brief as B
from stc.floorplan import tools as TL
from stc.floorplan import zones as Z

HERE = Path(__file__).parent
FX = HERE / "measures_letters_fixtures"
FAKES = HERE / "floorplan_fakes"
SLEEP = ("Bedroom", "Children")
DAY = ("Living room", "Studio", "Kitchen", "Open kitchen")
TWO = ("sleeping-beside-day-zone", "interior-wall-length")


def load(name):
    return json.loads((FX / name).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def zl():
    return Z.load(HERE / "zones_fixtures" / "zones.md")


@pytest.fixture(scope="module")
def c243():
    return B.from_archive("007ac284d402")


def rename(plan: dict, mp: dict) -> dict:
    """The plan with its room letters renamed by `mp` (grid, legend, the room and from of every door)."""
    def m(v):
        return mp.get(v, v)
    return dict(plan, grid=["".join(m(c) for c in row) for row in plan["grid"]], legend={m(k): v for k, v in plan["legend"].items()},
                doors=[dict(d, room=m(d["room"]), **{"from": m(d["from"])}) for d in plan.get("doors") or []])


def measured(brief, plan, zones=None):
    r = TL.run_measure(brief, plan, zones)
    return r, TL.compute_measures(brief, plan, r)


def by_hand(r: dict, comp: dict) -> dict:
    """The two measures counted here on the plan's own cells (`plan_used`, zones taken out) and written with the
    checker's letters through `letters`: the sleeping rooms sharing a cell side with a day room; the shared cell sides
    of the apartment and those between each open kitchen zone and the room it opens onto (`kitchen-kind`)."""
    pu, lt = r["plan_used"], comp["letters"]
    assert lt and sorted(lt.values()) == sorted(pu["legend"]), "every room of the plan matched to a checker's letter"
    back = {v: k for k, v in lt.items()}
    grid, legend = pu["grid"], pu["legend"]
    sides: dict = {}
    for y, row in enumerate(grid):
        for x, ch in enumerate(row):
            for y2, x2 in ((y, x + 1), (y + 1, x)):
                o = grid[y2][x2] if y2 < len(grid) and x2 < len(grid[y2]) else "#"
                if "#" not in (ch, o) and ch != o:
                    k = frozenset((ch, o))
                    sides[k] = sides.get(k, 0) + 1
    beside = {}
    for ch, t in legend.items():
        if t in SLEEP:
            days = sorted(back[o] for k in sides if ch in k for o in k - {ch} if legend[o] in DAY)
            if days:
                beside[back[ch]] = days
    open_ = sum(sides.get(frozenset((lt[x["room"]], lt[x["opens_onto"]])), 0) for x in comp["values"]["kitchen-kind"]["kitchens"]
                if x["kind"] == "open kitchen zone" and x["opens_onto"])
    return {"beside": {"count": len(beside), "rooms": beside}, "sides": sum(sides.values()), "open_sides": open_}


def check_two(r: dict, comp: dict) -> dict:
    """Both measures equal the count on the plan's own cells; returns that count."""
    h = by_hand(r, comp)
    v = comp["values"]
    assert v["sleeping-beside-day-zone"] == h["beside"]
    w = v["interior-wall-length"]
    A = w["net_floor_area_m2"]
    assert w["open_kitchen_sides_left_out_m"] == round(h["open_sides"] * B.G, 4)
    assert w["interior_wall_m"] == round((h["sides"] - h["open_sides"]) * B.G, 4)
    assert w["m_per_m2"] == round((h["sides"] - h["open_sides"]) * B.G / A, 4)
    return h


def test_c243_with_its_letters_renamed_measures_as_the_original(c243):
    """C243 (letters as the checker's: a Open kitchen, b Bathroom, c Corridor, d Living room, e Bedroom; test_floorplan
    counts 27 shared cell sides by hand, 4 of them the open side of the kitchen zone a to d, and the bedroom e beside
    the living room d) with its letters renamed twice, once in order (a to p, ...) and once scrambled: the plan's
    letters differ from the checker's, the two measures stay the original's."""
    valid = json.loads((FAKES / "two_room_valid.layout.json").read_text(encoding="utf-8"))
    r0, c0 = measured(c243, valid)
    assert c0["letters"] == {k: k for k in "abcde"}
    assert c0["values"]["sleeping-beside-day-zone"] == {"count": 1, "rooms": {"e": ["d"]}}
    assert c0["values"]["interior-wall-length"]["interior_wall_m"] == 14.375
    assert c0["values"]["interior-wall-length"]["open_kitchen_sides_left_out_m"] == 2.5
    assert check_two(r0, c0) == {"beside": {"count": 1, "rooms": {"e": ["d"]}}, "sides": 27, "open_sides": 4}
    for mp in ({"a": "p", "b": "q", "c": "r", "d": "s", "e": "t"}, {"a": "e", "b": "d", "c": "a", "d": "b", "e": "c"}):
        r, c = measured(c243, rename(valid, mp))
        assert c["letters"] == mp, "the plan's letters differ from the checker's"
        for i in TWO:
            assert c["values"][i] == c0["values"][i], (mp, i)
        check_two(r, c)


def test_mirrored_f2_06_counts_the_childrens_room_beside_the_living_room(zl):
    """F2-06 (J17), stored mirrored (sym `my`), checker's letters a l, b c, c d, d b, e h, f k, g w, h t. On the plan's
    cells: the children's room c (columns 10 to 14, rows 5 to 11) shares 7 cell sides with the living room l
    (columns 0 to 9) at the line x = 10; the children's room d and the bedroom b touch neither l nor the open kitchen
    k. So 1 sleeping room, c, by the checker's letters b beside a. The open kitchen k (columns 0 to 5, rows 0 to 3)
    opens onto l and shares 6 cell sides with it at the line between rows 3 and 4: 3.75 m left out; the apartment has
    65 shared cell sides (40.625 m), 59 counted: 36.875 m over 112.5 m² of cells, 103.75 m² inside the walls (AP49),
    0.3554 m per m². Before H105: 0 sleeping
    rooms and nothing left out (40.625 m, 0.3611)."""
    r, c = measured(load("J17_F2-06.brief.json"), load("J17_F2-06.layout.json"), zl)
    assert r["meas"]["sym"] == "my"
    assert c["letters"] == {"a": "l", "b": "c", "c": "d", "d": "b", "e": "h", "f": "k", "g": "w", "h": "t"}
    assert c["values"]["sleeping-beside-day-zone"] == {"count": 1, "rooms": {"b": ["a"]}}
    w = c["values"]["interior-wall-length"]
    # over the floor inside the walls since AP49 (H127); 112.5 m2 on the centre lines (the cells)
    assert (w["interior_wall_m"], w["open_kitchen_sides_left_out_m"], w["net_floor_area_m2"], w["m_per_m2"]) == (36.875, 3.75, 103.75125, 0.3554)
    assert c["values"]["net-floor-area"]["cells"] * B.G * B.G == 112.5
    assert check_two(r, c) == {"beside": {"count": 1, "rooms": {"b": ["a"]}}, "sides": 65, "open_sides": 6}


def test_f2_07_counts_the_bedroom_beside_the_living_room(zl):
    """F2-07 (J9, a loggia zone taken out), checker's letters a b, b l, c h, d t, e k. On the plan's cells: the bedroom
    b (columns 0 to 5, rows 0 to 4) shares 5 cell sides with the living room l at the line x = 6: 1 sleeping room,
    by the checker's letters a beside b. The open kitchen k opens onto l and shares 5 cell sides with it (the line
    between rows 6 and 7, columns 9 to 13): 3.125 m left out; 31 shared cell sides (19.375 m), 26 counted: 16.25 m
    over 57.03125 m² of cells, 52.25 m² inside the walls (AP49), 0.311 m per m². Before H105: 0 sleeping rooms and
    nothing left out (19.375 m, 0.3397)."""
    plan = load("J9_F2-07.layout.json")
    r, c = measured(load("J9_F2-07.brief.json"), plan, zl)
    assert plan["legend"]["a"] == "Loggia" and "a" not in r["plan_used"]["legend"], "the loggia a is a zone, taken out"
    assert c["letters"] == {"a": "b", "b": "l", "c": "h", "d": "t", "e": "k"}
    assert c["values"]["sleeping-beside-day-zone"] == {"count": 1, "rooms": {"a": ["b"]}}
    w = c["values"]["interior-wall-length"]
    # over the floor inside the walls since AP49 (H127); 57.03125 m2 on the centre lines (the cells)
    assert (w["interior_wall_m"], w["open_kitchen_sides_left_out_m"], w["net_floor_area_m2"], w["m_per_m2"]) == (16.25, 3.125, 52.24625, 0.311)
    assert c["values"]["net-floor-area"]["cells"] * B.G * B.G == 57.03125
    assert check_two(r, c) == {"beside": {"count": 1, "rooms": {"a": ["b"]}}, "sides": 31, "open_sides": 5}


def test_f1_07_names_the_bedroom_not_a_childrens_room(zl):
    """F1-07 (J10, a loggia zone taken out), checker's letters a e, b l, c t, d w, e h, f b, g c, h d. On the plan's
    cells: the bedroom b shares 4 cell sides with the living room l (the line between rows 12 and 13, columns 12 to
    15); the children's rooms c and d touch only each other, the hall h and b. So 1 sleeping room, by the checker's
    letters f beside b. Before H105 the value was {h: [b]}: the checker's h is the plan's children's room d, which has
    no wall to the living room. The open kitchen e (columns 5 to 9, rows 0 to 8) opens onto l and shares 5 cell sides
    with it at the line x = 10, rows 4 to 8: 3.125 m left out; 58 shared cell sides (36.25 m), 53 counted: 33.125 m
    over 104.6875 m² of cells, 96.31 m² inside the walls (AP49), 0.3439 m per m². Before H105: nothing left out
    (36.25 m, 0.3463)."""
    plan = load("J10_F1-07.layout.json")
    r, c = measured(load("J10_F1-07.brief.json"), plan, zl)
    assert plan["legend"]["a"] == "Loggia" and "a" not in r["plan_used"]["legend"], "the loggia a is a zone, taken out"
    assert c["letters"] == {"a": "e", "b": "l", "c": "t", "d": "w", "e": "h", "f": "b", "g": "c", "h": "d"}
    pu = r["plan_used"]["legend"]
    assert (pu["b"], pu["d"], pu["l"]) == ("Bedroom", "Children", "Living room")
    assert c["values"]["sleeping-beside-day-zone"] == {"count": 1, "rooms": {"f": ["b"]}}
    w = c["values"]["interior-wall-length"]
    # over the floor inside the walls since AP49 (H127); 104.6875 m2 on the centre lines (the cells)
    assert (w["interior_wall_m"], w["open_kitchen_sides_left_out_m"], w["net_floor_area_m2"], w["m_per_m2"]) == (33.125, 3.125, 96.31375, 0.3439)
    assert c["values"]["net-floor-area"]["cells"] * B.G * B.G == 104.6875
    assert check_two(r, c) == {"beside": {"count": 1, "rooms": {"f": ["b"]}}, "sides": 58, "open_sides": 5}


def test_the_mirrored_plan_with_scrambled_letters_gives_the_same_two_measures(zl):
    """F2-06 (mirrored, an open kitchen) with every letter renamed: the checker's letters and both measures do not
    depend on the plan's letters."""
    brief, plan = load("J17_F2-06.brief.json"), load("J17_F2-06.layout.json")
    r0, c0 = measured(brief, plan, zl)
    mp = {ch: n for ch, n in zip(sorted(plan["legend"]), "zyxwvuts")}
    r, c = measured(brief, rename(plan, mp), zl)
    assert c["letters"] == {k: mp[v] for k, v in c0["letters"].items()}
    for i in TWO:
        assert c["values"][i] == c0["values"][i], i
    check_two(r, c)
