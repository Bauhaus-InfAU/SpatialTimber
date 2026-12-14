"""H346 (T027): the band operations of `stc.floorplan.stretch`, the fast measures of `stc.floorplan.stretch_index`, and the
four bugs H340's validation found, as regression cases."""
import collections
import itertools

import numpy as np
import pytest

from stc.floorplan import stretch as S
from stc.floorplan import stretch_index as SI

G, D = SI.G_M, SI.D


def plan(rows, legend, doors=(), open_=(), walls=()):
    p = {"legend": legend, "grid": list(rows), "doors": [dict(d) for d in doors]}
    if open_:
        p["open"] = [dict(x) for x in open_]
    if walls:
        p["walls"] = [dict(x) for x in walls]
    return p


# a living room A, a bedroom B and a bathroom C; the entrance into A on the west outline
FLAT = plan(["AAAABB", "AAAABB", "AAAACC", "AAAACC"],
            {"A": "Living room", "B": "Bedroom", "C": "Bathroom"},
            doors=[{"room": "B", "from": "A", "at": [4, 3.5]}, {"room": "C", "from": "A", "at": [4, 0.5]},
                   {"room": "A", "from": "entrance", "at": [0, 1.5]}])


def model(p):
    return S.parse(p, len(p["grid"][0]), len(p["grid"]))


def pairs(m, kind):
    return collections.Counter(tuple(sorted(map(str, r))) for _s, r in S.side_rooms(m, kind))


# ------------------------------------------------------------------------------------------------ round trips --

def test_parse_unparse_round_trip():
    assert S.unparse(model(FLAT)) == FLAT


@pytest.mark.parametrize("t", range(8))
def test_symmetries_invert(t):
    m = model(FLAT)
    back = m
    back = S.sym(back, t)
    # undo in reverse order: mirrors are their own inverse, then the transpose
    if t & 2:
        back = S.mirror_y(back)
    if t & 1:
        back = S.mirror_x(back)
    if t & 4:
        back = S.transpose(back)
    assert S.unparse(back) == FLAT


@pytest.mark.parametrize("c,k", [(1, 1), (2, 2), (3, 3)])
def test_insert_then_delete_is_the_plan(c, k):
    m = model(FLAT)
    m2 = S.delete_cols(S.insert_col(m, c, k), c + 1, k)
    assert S.unparse(m2) == FLAT


def test_insert_refuses_a_door_across_the_column():
    m = S.transpose(model(FLAT))          # the doors at x = 4 become horizontal sides across column 0 and 3
    with pytest.raises(S.Bad):
        S.insert_col(m, 3, 1)


# ----------------------------------------------------------------------------------- the band rules hold rooms --

def _all_stretches(p, dx, dy):
    m = model(p)
    bi = S.band_info(m)
    mat, cl, rl = S.reduced_of(bi["arr"])
    cl_t = tuple(c + dx for c in cl)
    rl_t = tuple(r + dy for r in rl)
    xo = S.axis_options(bi["x"], cl, cl_t)
    yo = S.axis_options(bi["y"], rl, rl_t)
    if xo is None or yo is None:
        return m, []
    return m, [(list(xc), list(yc)) for xc, yc in itertools.product(itertools.product(*xo), itertools.product(*yo))]


@pytest.mark.parametrize("dx,dy", [(1, 0), (2, 1), (0, 2), (3, 3)])
def test_doors_and_room_lines_keep_their_rooms(dx, dy):
    m, choices = _all_stretches(FLAT, dx, dy)
    assert choices, "the flat stretches"
    for xo, yo in choices:
        m2 = S.stretch_model(m, xo, yo)
        assert pairs(m2, "doors") == pairs(m, "doors")
        assert set(m2["cells"].values()) == set(m["cells"].values())


def test_wet_rooms_never_crossed():
    m, choices = _all_stretches(FLAT, 2, 2)
    for xo, yo in choices:
        m2 = S.stretch_model(m, xo, yo)
        cells = [c for c, ch in m2["cells"].items() if ch == "C"]
        assert len(cells) == 4               # the bathroom keeps its 2 x 2 cells


def test_nothing_lands_on_the_outline():
    m, choices = _all_stretches(FLAT, 2, 2)
    for xo, yo in choices:
        m2 = S.stretch_model(m, xo, yo)
        for kind in ("doors", "open", "walls"):
            for s, (a, b) in S.side_rooms(m2, kind):
                ent = any(e.get("from") == "entrance" for ss, e in m2["doors"] if ss == s)
                assert ent or (a is not None and b is not None), (kind, s)


def test_stretch_grid_equals_the_built_plan():
    m, choices = _all_stretches(FLAT, 2, 1)
    v = SI.variant(FLAT, 6, 4, 0, [])
    for xo, yo in choices:
        g, _oh, _ov = SI.stretch_grid(v, xo, yo)
        m2 = S.stretch_model(model(FLAT), xo, yo)
        want = np.zeros_like(g)
        for (x, y), ch in m2["cells"].items():
            want[y, x] = v["chars"].index(ch) + 1
        assert (g == want).all()


# ------------------------------------------------------------------------------------------- the four bugs --

def test_bug_removed_band_puts_a_room_line_on_the_outline():
    """H340 round 2: a band removed at the outline's edge put a room line on the outline (the plan was unreadable)."""
    bad = plan(["#AB", "AAB"], {"A": "Living room", "B": "Bedroom"}, doors=[{"room": "B", "from": "A", "at": [2, 0.5]}],
               open_=[{"at": [2, 1.5]}])
    bi = S.band_info(model(bad))
    assert not S.del_ok(bi["x"], 1, 1)
    good = plan(["#AB", "AAB"], {"A": "Living room", "B": "Bedroom"}, doors=[{"room": "B", "from": "A", "at": [2, 1.5]}],
                open_=[{"at": [2, 0.5]}])
    bi = S.band_info(model(good))
    # the door at y = 1 would land on the outline too: only the room line at y = 0 is safe; both lie on line 2
    assert not S.del_ok(bi["x"], 1, 1)
    ok = plan(["#AAB", "AAAB"], {"A": "Living room", "B": "Bedroom"}, doors=[{"room": "B", "from": "A", "at": [3, 0.5]}])
    bi = S.band_info(model(ok))
    assert S.del_ok(bi["x"], 2, 1)


def test_bug_joined_lines_keep_the_rooms_of_a_door():
    """H340 round 3: a removed band joined two lines and a door on them ended between other rooms."""
    p = plan(["ABBDC", "ADDDC"], {"A": "Living room", "B": "Bedroom", "C": "Bedroom", "D": "Children"},
             doors=[{"room": "B", "from": "A", "at": [1, 1.5]}, {"room": "C", "from": "D", "at": [4, 0.5]},
                    {"room": "D", "from": "A", "at": [1, 0.5]}])
    bi = S.band_info(model(p))
    assert not S.del_ok(bi["x"], 1, 2)       # the door A|B would lie between A and D


def test_bug_measure_letters_map_to_plan_letters():
    """H340 round 2: the measure names rooms by its own letters (`facts['letters']`: measure letter -> plan letter)."""
    rooms = [{"char": "x", "type": "Living room", "plan2": {"clear_area_m2": 11.0, "clear_rect_m": [2.35, 2.35]}},
             {"char": "y", "type": "Bedroom", "plan2": {"clear_area_m2": 22.0, "clear_rect_m": [1, 1]}},
             {"char": "z", "type": "Bathroom", "plan2": {"clear_area_m2": 33.0, "clear_rect_m": [1, 1]}}]
    v = SI.variant(FLAT, 6, 4, 0, rooms, {"x": "A", "y": "B", "z": "C"})
    assert list(v["A0"][1:]) == [11.0, 22.0, 33.0]
    with pytest.raises(S.Bad):
        SI.variant(FLAT, 6, 4, 0, rooms, None)


def test_bug_open_kitchen_judged_as_kitchen_unless_open():
    """H340 round 1: an "Open kitchen" is judged as a kitchen unless its opening makes it open (`kitchen_kind`)."""
    p = plan(["AAAAKK", "AAAAKK", "AAAACC", "AAAACC"], {"A": "Living room", "K": "Open kitchen", "C": "Bathroom"},
             doors=[{"room": "C", "from": "A", "at": [4, 0.5]}, {"room": "A", "from": "entrance", "at": [0, 1.5]}])
    def rooms(kind):
        return [{"char": "A", "plan2": {"type": "Living room"}}, {"char": "C", "plan2": {"type": "Bathroom"}},
                {"char": "K", "plan2": {"type": "Kitchen", "kitchen_kind": kind}}]
    assert SI.variant(p, 6, 4, 0, rooms("open"))["jt"][3] == "Open kitchen"
    assert SI.variant(p, 6, 4, 0, rooms("closed"))["jt"][3] == "Kitchen"


# ------------------------------------------------------------------------------------------------ measures --

def test_clear_area_of_a_square_room():
    g = np.ones((4, 4), dtype=np.int16)
    oh, ov = SI.open_masks(4, 4, [], [])
    area, rx, ry, corners = SI.measures(g, oh, ov, 1)
    assert area[1] == pytest.approx((4 * G - 2 * D) ** 2)
    assert rx[1] == pytest.approx(4 * G - 2 * D) and ry[1] == pytest.approx(4 * G - 2 * D)
    assert corners[1] == 4


def test_open_side_has_no_inset():
    g = np.array([[1, 1, 2, 2]], dtype=np.int16)
    oh, ov = SI.open_masks(1, 4, [], [(2, 0)])
    area, rx, _ry, _c = SI.measures(g, oh, ov, 2)
    assert rx[1] == pytest.approx(2 * G - D)


def test_batch_equals_single():
    m, choices = _all_stretches(FLAT, 2, 1)
    v = SI.variant(FLAT, 6, 4, 0, [])
    gs = [SI.stretch_grid(v, xo, yo) for xo, yo in choices]
    B = SI.measures_batch(np.stack([g[0] for g in gs]), np.stack([g[1] for g in gs]), np.stack([g[2] for g in gs]), 3)
    for j, g in enumerate(gs):
        one = SI.measures(*g, 3)
        for q in range(4):
            assert np.allclose(B[q][j], one[q])


def test_width_and_one_piece():
    m = np.zeros((4, 4), dtype=bool)
    m[:, :2] = True
    assert SI.width_at_least(m, 2) and not SI.width_at_least(m, 3)
    assert SI.one_piece(m)
    m[:, 1] = False
    m[:, 3] = True
    assert not SI.one_piece(m)
