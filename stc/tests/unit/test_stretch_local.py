"""The local edits of `stc.floorplan.stretch_local` (prototype): the simplifications of an outline, the brief of the
simpler outline, the guards of a block on small made-up plans, and the built plan."""
import numpy as np
import pytest

from stc.floorplan import reuse as RU
from stc.floorplan import stretch as S
from stc.floorplan import stretch_index as SI
from stc.floorplan import stretch_local as SL

DIRS = {"S": (0, -1), "N": (0, 1), "W": (-1, 0), "E": (1, 0)}

# a living room A (4 x 4, the whole west part), a bedroom B and a bathroom C; the entrance into A on the west outline,
# the door of B in the top row, the door of C in the bottom row
FLAT = {"legend": {"A": "Living room", "B": "Bedroom", "C": "Bathroom"},
        "grid": ["AAAABB", "AAAABB", "AAAACC", "AAAACC"],
        "doors": [{"room": "B", "from": "A", "at": [4, 3.5]}, {"room": "C", "from": "A", "at": [4, 0.5]},
                  {"room": "A", "from": "entrance", "at": [0, 1.5]}]}
ROOMS = [{"char": ch, "type": ty} for ch, ty in FLAT["legend"].items()]
LIM = {"own_key": "test", "pool": {"flat"}}


def occ_of(rows):
    return np.array([[ch == "." for ch in r] for r in rows[::-1]])


def rect(w, h, x0=0, y0=0):
    return {(x, y) for x in range(x0, x0 + w) for y in range(y0, y0 + h)}


def brief_of(cells, facade=("S",), entrance="W", typ="2r"):
    """A brief of `cells`: the sides facing `facade` are facade, those facing `entrance` the entrance wall (a corridor),
    the rest party walls."""
    kind = {(x, y, s): ("facade" if s in facade else "corridor" if s == entrance else "party")
            for (x, y) in cells for s, (dx, dy) in DIRS.items() if (x + dx, y + dy) not in cells}
    dw = {sd for sd in kind if sd[2] == entrance}
    return SL.brief_of_sides({"id": "t", "apartment_type": typ}, set(cells), kind, dw, ())


def index():
    v = SI.variant(FLAT, 6, 4, 0, ROOMS)
    v.update(iid="flat", apt_type="2r", furn=None)
    return {"by_key": {("2r", v["mat"]): [("flat", 0)]}, "vars": {("flat", 0): v}}


def shifted(cells, dx, dy):
    return {(x + dx, y + dy) for (x, y) in cells}


# ------------------------------------------------------------------------------------------- simplifications --

def test_corners():
    assert SL.corners(occ_of(["....", "...."])) == 4
    assert SL.corners(occ_of(["..##", "...."])) == 6
    assert SL.corners(occ_of(["..##", "....", "##.."])) == 8


def test_a_rectangle_has_no_simplification():
    assert SL.simplifications(occ_of(["......", "......", "......"])) == []


def test_an_l_is_simplified_by_its_notch_and_by_its_arms():
    #        y=2: ..####   the arm on the top left is 2 x 1, the notch beside it 4 x 1
    #        y=1: ......
    #        y=0: ......
    got = SL.simplifications(occ_of(["..####", "......", "......"]))
    by = {(s["kind"], tuple(s["box"])): s for s in got}
    # the notch filled, the arm cut, and the three ways to cut the rest down to one rectangle
    assert set(by) == {("cut", (2, 2, 5, 2)), ("add", (0, 2, 1, 2)), ("add", (0, 0, 5, 1)), ("add", (2, 0, 5, 1)),
                       ("add", (0, 0, 1, 2))}
    for s in got:
        assert s["corners"] == (6, 4)
    fill = by[("cut", (2, 2, 5, 2))]                 # the target has the notch's cells fewer: the plan edit cuts them
    assert fill["occ"].shape == (3, 6) and fill["occ"].all() and fill["off"] == (0, 0)
    assert fill["cells"] == [(2, 2), (3, 2), (4, 2), (5, 2)]
    arm = by[("add", (0, 2, 1, 2))]                  # the target has the arm's cells more: the plan edit adds them
    assert arm["occ"].shape == (2, 6) and arm["occ"].all() and arm["off"] == (0, 0)
    base = by[("add", (0, 0, 5, 1))]                 # ... or the wide part below the arm, which leaves the arm alone
    assert base["occ"].shape == (1, 2) and base["off"] == (0, 2)


def test_a_bump_at_the_bottom_moves_the_frame():
    got = SL.simplifications(occ_of(["......", "......", "....##"]))
    cutb = next(s for s in got if s["kind"] == "add" and s["box"] == [0, 0, 3, 0])
    assert cutb["off"] == (0, 1) and cutb["occ"].shape == (2, 6)


def test_a_step_is_simplified_to_an_l():
    got = SL.simplifications(occ_of(["..####", "....##", "......"]))
    assert got and all(s["corners"] == (8, 6) for s in got)
    assert {(s["kind"], tuple(s["box"])) for s in got} >= {("cut", (2, 2, 3, 2)), ("add", (2, 1, 3, 1)), ("cut", (4, 1, 5, 1))}


def test_the_depth_of_a_block_is_bounded():
    rows = ["........##########"] * 8 + [".................."] * 8
    kinds = lambda d: {(s["kind"], tuple(s["box"])) for s in SL.simplifications(occ_of(rows), d)}   # noqa: E731
    assert ("cut", (8, 8, 17, 15)) not in kinds(6) and ("cut", (8, 8, 17, 15)) in kinds(8)


def test_no_simplification_makes_a_hole_or_two_pieces():
    for rows in (["..##..", "......", "......"], ["..####", "....##", "......"], ["##..##", "......", "..##.."]):
        for s in SL.simplifications(occ_of(rows)):
            assert SL._sound(s["occ"])


# ------------------------------------------------------------------------------- the simpler outline's brief --

def test_brief_of_sides_gives_the_target_back():
    cells = rect(6, 4) | {(0, 4), (1, 4)}
    b = brief_of(cells, facade=("S", "E"), entrance="N")
    t = RU.target_of(b)
    flag = {(sd["cell"][0], sd["cell"][1], sd["side"]): sd["flag"] for sd in t["shape"]["sides"]}
    b2 = SL.brief_of_sides(b, set(t["cells"]), flag, t["door_wall"], t["app"])
    t2 = RU.target_of(b2)
    assert t2["sig"] == t["sig"] and t2["key"] == t["key"] and t2["app"] == t["app"]
    assert SI.target_ctx(b2)["pairs"] == SI.target_ctx(b)["pairs"]


def test_under_a_removed_bump_the_line_takes_the_bumps_far_side():
    # a 6 x 4 rectangle with a bump of 4 x 1 below its west part; facade to the south, the entrance wall to the north
    cells = shifted(rect(6, 4), 0, 1) | rect(4, 1)
    b = brief_of(cells, facade=("S",), entrance="N")
    t = RU.target_of(b)
    simp = next(s for s in SL.simplifications(SI.target_ctx(b)["occ"]) if s["kind"] == "add" and len(s["cells"]) == 4)
    t2 = RU.target_of(SL.simplified_brief(b, t, simp))
    assert (t2["W"], t2["H"]) == (6, 4)
    flag = {(sd["cell"][0], sd["cell"][1], sd["side"]): sd["flag"] for sd in t2["shape"]["sides"]}
    assert all(flag[(x, 0, "S")] == "facade" for x in range(6))
    assert t2["door_wall"] == {(x, 3, "N") for x in range(6)}
    assert sum(1 for f in flag.values() if f == "party") == 8          # the bump's end side (east) has no heir


def test_a_filled_notch_takes_the_notchs_inner_sides():
    # a 6 x 4 rectangle less a notch of 2 x 2 in its south-west corner; facade to the south and the west
    cells = rect(6, 4) - rect(2, 2)
    b = brief_of(cells, facade=("S", "W"), entrance="N")
    t = RU.target_of(b)
    simp = next(s for s in SL.simplifications(SI.target_ctx(b)["occ"]) if s["kind"] == "cut")
    src = SL.side_sources(set(t["cells"]), simp)
    assert src[(0, 0, "S")] == (0, 2, "S") and src[(0, 1, "W")] == (2, 1, "W") and src[(5, 0, "S")] == (5, 0, "S")
    t2 = RU.target_of(SL.simplified_brief(b, t, simp))
    flag = {(sd["cell"][0], sd["cell"][1], sd["side"]): sd["flag"] for sd in t2["shape"]["sides"]}
    assert all(flag[(x, 0, "S")] == "facade" for x in range(6)) and all(flag[(0, y, "W")] == "facade" for y in range(4))


# ---------------------------------------------------------------------------------------------- the guards --

def test_a_block_below_one_room_is_accepted_and_built():
    # the living room's part of the south side pushed out by one band
    cells = shifted(rect(6, 4), 0, 1) | rect(4, 1)
    b = brief_of(cells)
    ix = index()
    assert SI.match(ix, LIM, SI.target_ctx(b), "2r", LIM["pool"])[0] == []       # the whole-band pass has nothing
    rows, why = SL.second_pass(ix, LIM, b)
    assert len(rows) == 1, dict(why)
    r = rows[0]
    assert (r["iid"], r["t"], r["xops"], r["yops"]) == ("flat", 0, [], [])
    assert r["certainty"] == "pending" and r["pending"][:2] == ["furniture", "edited room"]
    lo = r["local"]
    assert (lo["kind"], lo["room"], lo["room_type"], lo["off"]) == ("add", "A", "Living room", (0, 1))
    assert sorted(lo["cells"]) == [(0, 0), (1, 0), (2, 0), (3, 0)]
    assert r["entrance"] == "own"
    plan = SL.local_plan(ix["vars"][("flat", 0)], r)
    assert plan["grid"] == ["AAAABB", "AAAABB", "AAAACC", "AAAACC", "AAAA##"]
    assert ["".join("." if ch != "#" else "#" for ch in row) for row in plan["grid"]] == b["outline"]["rows"]
    # the entrance moved with the frame; the placed plan keeps the design's own entrance
    assert {"room": "A", "from": "entrance", "at": [0, 2.5]} in plan["doors"]
    placed = RU.place_on(RU.target_of(b), plan, "id", "A")
    assert placed["entrance"]["how"] == "the design's own entrance"


def test_a_notch_in_one_room_is_accepted_and_built():
    cells = rect(6, 4) - {(0, 0), (1, 0)}
    b = brief_of(cells)
    ix = index()
    rows, why = SL.second_pass(ix, LIM, b)
    assert len(rows) == 1, dict(why)
    assert (rows[0]["local"]["kind"], rows[0]["local"]["room"]) == ("cut", "A")
    plan = SL.local_plan(ix["vars"][("flat", 0)], rows[0])
    assert plan["grid"] == ["AAAABB", "AAAABB", "AAAACC", "##AACC"]


def test_a_stretch_and_a_block_together():
    # one band wider (a column of the living room copied), and the living room's part pushed out
    cells = shifted(rect(7, 4), 0, 1) | rect(5, 1)
    b = brief_of(cells)
    ix = index()
    rows, why = SL.second_pass(ix, LIM, b)
    assert len(rows) == 1, dict(why)
    assert rows[0]["yops"] == [] and [(o, k) for o, _p, k in rows[0]["xops"]] == [("ins", 1)]
    plan = SL.local_plan(ix["vars"][("flat", 0)], rows[0])
    assert plan["grid"] == ["AAAAABB", "AAAAABB", "AAAAACC", "AAAAACC", "AAAAA##"]


def _block(cells, kind, box, ix=None, lim=LIM, **kw):
    """`local_check` of the one simplification (kind, box) of the target `cells` on the flat as drawn (no band)."""
    ix = index() if ix is None else ix
    b = brief_of(cells, **kw)
    tc = SI.target_ctx(b)
    simp = next(s for s in SL.simplifications(tc["occ"]) if (s["kind"], s["box"]) == (kind, list(box)))
    tc2 = SI.target_ctx(SL.simplified_brief(b, tc["t"], simp))
    v = ix["vars"][("flat", 0)]
    ok, _why, det = SI.evaluate(v, [], [], tc2, lim, SI.Memo())
    assert ok, "the flat fits the simpler outline as drawn"
    return SL.local_check(v, [], [], det["entrance"], simp, tc, lim, SI.Memo())[:2]


def test_refused_when_the_block_touches_two_rooms():
    # the bump lies below the living room and the bathroom
    assert _block(shifted(rect(6, 4), 0, 1) | rect(5, 1), "add", (0, 0, 4, 0)) == (False, "the block touches several rooms")
    assert _block(shifted(rect(6, 4), 0, 1) | rect(4, 1), "add", (0, 0, 3, 0)) == (True, None)


def test_refused_on_a_wet_room():
    # the bump lies below the bathroom alone; the notch is cut from it
    wet = (False, "the block lies on a wet room or the hall")
    assert _block(shifted(rect(6, 4), 0, 1) | rect(2, 1, 4, 0), "add", (4, 0, 5, 0)) == wet
    assert _block(rect(6, 4) - {(5, 0)}, "cut", (5, 0, 5, 0), facade=("S", "E")) == wet


def test_refused_on_a_door():
    # the notch takes the bedroom's top row, where its door lies; one cell of it, away from the door, is taken
    assert _block(rect(6, 4) - {(4, 3), (5, 3)}, "cut", (4, 3, 5, 3)) == (False, "a door, room line or free wall on the block")
    assert _block(rect(6, 4) - {(5, 3)}, "cut", (5, 3, 5, 3)) == (True, None)


def test_refused_on_the_entrance():
    # the notch takes the cells the entrance opens into; the bump stands before the entrance
    door = (False, "a door, room line or free wall on the block")
    assert _block(rect(6, 4) - {(0, 0), (0, 1)}, "cut", (0, 0, 0, 1)) == door
    assert _block(shifted(rect(6, 4), 1, 0) | {(0, 1), (0, 2), (0, 3)}, "add", (0, 1, 0, 3)) == door
    # a bump on the entrance wall beside the entrance is taken (the entrance stays the design's own)
    assert _block(shifted(rect(6, 4), 1, 0) | {(0, 2), (0, 3)}, "add", (0, 2, 0, 3)) == (True, None)


def test_refused_on_the_hall():
    p = dict(FLAT, legend={"A": "Corridor", "B": "Bedroom", "C": "Bathroom"})
    v = SI.variant(p, 6, 4, 0, [{"char": ch, "type": ty} for ch, ty in p["legend"].items()])
    v.update(iid="flat", apt_type="2r", furn=None)
    ix = {"by_key": {("2r", v["mat"]): [("flat", 0)]}, "vars": {("flat", 0): v}}
    assert _block(rect(6, 4) - {(0, 0), (1, 0)}, "cut", (0, 0, 1, 0), ix=ix) == (False, "the block lies on a wet room or the hall")


def test_refused_when_the_piece_left_is_too_narrow():
    # a notch of 3 x 1 leaves the living room one cell beside it: under a minimum width of two cells it is refused
    cells = rect(6, 4) - {(0, 0), (1, 0), (2, 0)}
    assert _block(cells, "cut", (0, 0, 2, 0), lim=dict(LIM, min_width={"Living room": 1.76})) == (False, "min-room-width")
    assert _block(cells, "cut", (0, 0, 2, 0), lim=dict(LIM, min_width={"Living room": 0.76})) == (True, None)


def test_the_rules_of_the_fast_check_hold_on_the_edited_grid():
    # a notch gives the living room six corners: refused under a maximum of four, taken under six
    cells = rect(6, 4) - {(0, 0), (1, 0)}
    assert _block(cells, "cut", (0, 0, 1, 0), lim=dict(LIM, max_corners=6)) == (True, None)
    assert _block(cells, "cut", (0, 0, 1, 0), lim=dict(LIM, max_corners=4)) == (False, "max-corners")


def test_the_entrance_must_stay_where_the_simpler_outline_had_it():
    # the flat's own entrance lies off the entrance wall (north), so it is placed on a pair of the wall's sides in the
    # living room; the simpler outline keeps the target's default entrance, so the pair is the same on both
    cells = rect(6, 4) - {(0, 3)}
    b = brief_of(cells, entrance="N")
    tc = SI.target_ctx(b)
    simp = next(s for s in SL.simplifications(tc["occ"]) if s["kind"] == "cut")
    tc2 = SI.target_ctx(SL.simplified_brief(b, tc["t"], simp))
    v = index()["vars"][("flat", 0)]
    ok, _why, det = SI.evaluate(v, [], [], tc2, LIM, SI.Memo())
    assert ok and det["entrance"] == [(1, 3, "N"), (2, 3, "N")]
    assert SL.local_check(v, [], [], det["entrance"], simp, tc, LIM, SI.Memo())[:2] == (True, None)
    # an entrance the simpler outline had elsewhere (another pair, or the design's own) is refused
    assert SL.local_check(v, [], [], [(2, 3, "N"), (3, 3, "N")], simp, tc, LIM, SI.Memo())[:2] == (False, "the entrance moves")
    assert SL.local_check(v, [], [], "own", simp, tc, LIM, SI.Memo())[:2] == (False, "the entrance moves")


# ---------------------------------------------------------------------------------------------- the model --

def test_edit_model_refuses_what_the_guards_refuse():
    m = S.parse(FLAT, 6, 4)
    with pytest.raises(S.Bad):
        SL.edit_model(m, "cut", [(3, 0), (4, 0)], "A", 6, 4)             # a cell of another room (and a door's side)
    with pytest.raises(S.Bad):
        SL.edit_model(m, "cut", [(0, 1)], "A", 6, 4)                     # the entrance
    with pytest.raises(S.Bad):
        SL.edit_model(m, "add", [(3, 0), (4, 0)], "A", 6, 5, (0, 1))     # adjoins two rooms
    with pytest.raises(S.Bad):
        SL.edit_model(m, "add", [(0, 0)], "A", 6, 4)                     # taken
    out = SL.edit_model(m, "add", [(0, 0), (1, 0)], "A", 6, 5, (0, 1))
    assert S.unparse(out)["grid"][-1] == "AA####" and out["H"] == 5
    assert sorted(s for s, _e in out["doors"]) == sorted((s[0], s[1], s[2] + 1) if s[0] == "v" else (s[0], s[1] + 1, s[2])
                                                          for s, _e in m["doors"])


def test_the_existing_match_is_not_changed_by_the_pass():
    ix = index()
    b = brief_of(rect(7, 4))
    before = SI.match(ix, LIM, SI.target_ctx(b), "2r", LIM["pool"])
    SL.second_pass(ix, LIM, brief_of(shifted(rect(7, 4), 0, 1) | rect(5, 1)))
    after = SI.match(ix, LIM, SI.target_ctx(b), "2r", LIM["pool"])
    assert repr(before) == repr(after) and len(before[0]) == 1
