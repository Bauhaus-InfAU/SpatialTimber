"""The plan's model M2 (`src/stc/plan2.py`; docs/open_walls.md section 1, package P0, handover H115).

Checked here: the shared cases (`apps/studio/web/tests/fixtures/plan2/cases.json`, read by the page's `tests/plan2.test.ts`)
are current; on the editor's fixture (the server's `edits.malformed` answers) a plan without `open` and `walls` gets
today's words and is written back unchanged; the toy plan of open_walls.md 1.3, the lift of J27-A and of the plan P1, the
readings of P1; the identity rule (EDITOR2.md 2.4) and the path J22-A to J27-A; the hash: `dz1` unchanged for a plan
without lists, `dz2` the same for every mirror image, relabelling and order of the lists; the clear room (AP49): a panel
of 0 gives the cells on every plan of the shared cases, walled sides in by half a panel, open sides kept, a free-standing
wall's footprint taken out, a wall alone at a grid point ending square on it, a joint filled. The whole archive is read in
`tests/integration/test_plan2_archive.py`.
"""
from __future__ import annotations

import json
import random

import pytest

import plan2_fixture as F
from stc import config
from stc import plan2 as P

EDITOR = config.library_root() / ".." / "apps" / "studio" / "web" / "tests" / "fixtures" / "editor" / "plans.json"


def test_the_shared_cases_are_current():
    """Written when missing; else the file equals what the Python model answers now (the page must give the same)."""
    text = F.text(F.build())
    if not F.OUT.is_file():
        F.OUT.parent.mkdir(parents=True, exist_ok=True)
        F.OUT.write_bytes(text.encode("utf-8"))
    assert F.OUT.read_bytes().decode("utf-8") == text, "cases.json differs: write it with `python tests/unit/plan2_fixture.py`"


def test_the_shared_cases_cover_both_formats_broken_plans_settle_and_the_path():
    fx = F.build()
    ids = [c["id"] for c in fx["plans"]]
    assert sum(i.startswith("broken: ") for i in ids) >= 15
    fmt2 = [c for c in fx["plans"] if P.is_format2(c["plan"]) and not c["id"].startswith("broken: ")]
    assert len(fmt2) >= 7
    for c in fx["plans"]:
        if not c["id"].startswith("broken: "):
            assert c["answer"]["written"] == c["plan"], c["id"]
            assert json.dumps(c["answer"]["written"]) == json.dumps(c["plan"]), c["id"]
    for c in fx["plans"]:
        if c["id"].startswith("broken: "):
            assert c["answer"]["malformed"], c["id"]
        elif c["id"] != "an archive drawing's stored form (a point door, ?entrance)":
            assert c["answer"]["malformed"] == [], (c["id"], c["answer"]["malformed"])


def _editor_plans():
    ed = json.loads(EDITOR.read_text(encoding="utf-8"))
    for c in ed["cases"]:
        rows = c["brief"]["rows"]
        yield c["id"], rows, c["plan"], c["malformed"], ed["zones"]
        for s in c["steps"]:
            if s.get("plan"):
                yield c["id"], rows, s["plan"], s["malformed"], ed["zones"]
        for k in c.get("broken") or []:
            yield f"{c['id']}: {k['name']}", rows, k["plan"], k["malformed"], ed["zones"]


def test_a_plan_without_lists_gets_todays_words_on_the_editors_fixture():
    n = 0
    for cid, rows, plan, want, zones in _editor_plans():
        assert P.malformed(rows, plan, zones) == want, cid
        n += 1
    assert n > 150


def test_every_plan_of_the_editors_fixture_is_written_back_unchanged():
    n = 0
    for cid, _rows, plan, _want, _zones in _editor_plans():
        if P.form_problems(plan):
            continue
        out = P.write(P.read(plan))
        assert json.dumps(out) == json.dumps(plan), cid
        n += 1
    assert n > 100


def test_the_toy_plan_of_open_walls_1_3():
    m = P.read(F.TOY)
    st = {b["side"]: b["state"] for b in P.boundary(m)}
    assert st["v:2:2"] == st["v:2:3"] == "open"           # the kitchen opens onto the living room over 2 sides
    assert st["v:4:3"] == "wall" and st["v:4:2"] == "none"  # one free wall side hanging from the facade
    assert st["h:2:2"] == st["h:2:3"] == "door" and st["h:0:0"] == st["h:0:1"] == "door"
    assert st["h:2:0"] == "wall" and st["h:4:2"] == "wall"
    assert [(o["rooms"], o["sides"]) for o in P.openings(m)] == [(["a", "k"], 2)]
    assert P.free_walls(m) == [{"room": "a", "a": [4, 3], "b": [4, 4], "sides": 1}]
    assert [(r["room"], r["cells"]) for r in P.rooms(m)] == [("k", 4), ("a", 8), ("h", 8), ("b", 4)]
    assert [(d["room"], d["from"], d["sides"]) for d in P.door_pieces(m)] == [("h", "entrance", 2), ("a", "h", 2), ("b", "h", 2)]
    assert P.write(m) == F.TOY


def test_the_lift_of_j27_a_opens_the_whole_side_of_the_open_kitchen_to_the_studio():
    L = P.lift(F.J27)
    assert L is not F.J27 and F.J27["legend"]["o"] == "Open kitchen"                  # the stored plan is not changed
    assert L["legend"] == {"s": "Studio", "b": "Bathroom", "o": "Kitchen"}
    assert L["open"] == [{"rooms": ["o", "s"], "at": [5, y + 0.5]} for y in range(5)]
    assert L["doors"] == F.J27["doors"] and list(L)[:6] == list(F.J27)[:6]
    assert P.malformed(F.rows_of(L), L) == []
    assert P.lift(F.J22) is F.J22 and P.lift(L) is L
    assert P.LIFT == "lift@1"


def test_the_lift_of_p1_and_its_readings():
    today = F.p1()
    L = P.read(P.lift(today))
    ops = P.openings(L)
    assert [(o["rooms"], o["sides"]) for o in ops] == [(["k", "l"], 4), (["k", "l"], 4)]   # an L-shaped open boundary
    rd = F.p1_readings(today)
    b = P.read(rd["b"])
    walls_left = {(tuple(o["rooms"]), o["sides"]): (o["wall_before"], o["wall_after"]) for o in P.openings(b)}
    assert walls_left[(("h", "k"), 2)] == (0, 2)          # the 2.5 m opening from the hall beside a 1.25 m wall
    assert walls_left[(("k", "l"), 2)] == (0, 2)          # the kitchen keeps 1.25 m of wall on the living side
    d = P.read(rd["d"])
    assert sorted((w["room"], w["sides"]) for w in P.free_walls(d)) == [("h", 4), ("l", 3)]
    assert len(P.rooms(d)) == 6 and all(r["room"] for r in P.rooms(d))
    for p in rd.values():
        assert P.malformed(F.rows_of(p), p) == []


def test_a_free_wall_cutting_a_room_in_two_leaves_one_letter_in_two_regions():
    rs = P.rooms(P.read(F.CUT))
    assert [(r["room"], r["cells"]) for r in rs] == [("a", 8), ("a", 4)]
    assert P.malformed(F.rows_of(F.CUT), F.CUT) == []      # readable; the app check S1 2 names it


def test_identity_closing_the_larger_part_keeps_the_room_and_a_sweep_counts_for_nobody():
    m = P.with_states(P.read(F.J22), {"wall": P.sides_between((5, 0), (5, 9)) + P.sides_between((5, 9), (8, 9))})
    q, notes = P.settle(m)
    sizes = {r["room"]: r["cells"] for r in P.rooms(q)}
    assert notes["created"] == [["s", "a"]] and sizes["a"] == 37 and sizes["s"] == 27 and q.legend["s"] == "Studio"
    cases = {c["id"]: c for c in F.build()["settle"]}
    grown = cases["a wall moved over two cells: the growing room keeps its name"]["answer"]
    assert grown["plan"]["grid"] == ["aaabb", "aaabb"] and grown["notes"]["created"] == []
    blind = cases["the same move without the swept cells: the votes decide otherwise"]["answer"]
    assert blind["plan"]["grid"] == ["bbbcc", "bbbcc"] and blind["notes"]["joined"] == [["a", "b"]]
    joined = cases["deleting part of a wall joins two rooms; the rest stands free; the doors re-read their rooms"]["answer"]
    assert joined["plan"]["walls"][-1] == {"room": "a", "at": [5.5, 2]} and joined["notes"]["joined"] == [["b", "a"]]
    assert {"room": "a", "from": "h", "at": [4, 0.5]} in joined["plan"]["doors"]
    around = cases["three rooms joined around a door: the door inside one room goes"]["answer"]
    assert around["notes"]["doors_dropped"] == [2, 3]


def test_the_path_j22_a_to_j27_a_ends_at_j27_a_lifted():
    c = F.path_cases()[0]
    end = F.answer_path(c)[-1]["plan"]
    goal = P.lift(F.J27)
    types = lambda p: [[p["legend"].get(ch, ch) if ch != "#" else ch for ch in row] for row in p["grid"]]   # noqa: E731
    assert types(end) == types(goal)
    assert P.read(end).open == P.read(goal).open
    doors = lambda p: sorted((tuple(d["at"]), p["legend"][d["room"]], d["from"] if d["from"] == "entrance" else p["legend"][d["from"]],   # noqa: E731
                              d.get("hinge")) for d in p["doors"])
    assert doors(end) == doors(goal)


def test_malformed_words_of_format_2():
    fx = {c["id"]: c["answer"]["malformed"] for c in F.build()["plans"]}
    assert fx["broken: open on the outline"] == ["open 3 lies on the apartment's outline: a room line lies between two rooms"]
    assert fx["broken: a side open and a free wall"][-1] == "the side at [2, 2.5] is listed twice: open 1 and free wall 2"
    assert fx["broken: door inside one room"] == ["door 7 lies inside room 'a': a door joins two rooms"]
    assert fx["broken: door outside the apartment"] == ["door 11 lies outside the apartment"]
    assert fx["broken: form: an open entry with one room"][0].startswith('open[0] must be {"rooms": [<char>, <char>], "at": [x, y]}')


# ── the hash (Python only) ──

KEY = "0,0;3.75,0;3.75,2.5;0,2.5"          # a 6 x 4 rectangle of 0.625 m cells: every mirror is a symmetry


def test_a_plan_without_lists_keeps_its_dz1():
    from stc.core import drawing_keys as A        # the archive's archive_lib, own code since rebuild R3 (stc.core)
    plain = {k: F.TOY[k] for k in ("grid", "legend", "doors")}
    h = P.hashes(plain, KEY)
    c = A.canonical(plain, KEY, True)
    assert (h["hash"], h["layout_hash"], h["hash_version"]) == (c["hash"], c["layout_hash"], "dz1")
    assert P.hashes(dict(plain, open=[], walls=[]), KEY)["hash"] == c["hash"]


def test_dz2_is_the_same_for_every_mirror_image_relabelling_and_order_of_the_lists():
    h0 = P.hashes(F.TOY, KEY)
    assert h0["hash_version"] == "dz2"
    plain = {k: F.TOY[k] for k in ("grid", "legend", "doors")}
    assert h0["layout_hash"] == P.hashes(plain, KEY)["layout_hash"] and h0["hash"] != P.hashes(plain, KEY)["hash"]
    for s in ("mx", "my", "mxy"):
        assert P.hashes(P.mirror(F.TOY, s, 6, 4), KEY)["hash"] == h0["hash"], s
    ren = {"a": "z", "k": "q", "h": "e", "b": "r"}
    R = {"grid": ["".join(ren[ch] for ch in row) for row in F.TOY["grid"]], "legend": {ren[k]: v for k, v in F.TOY["legend"].items()},
         "doors": [dict(d, room=ren[d["room"]], **{"from": ren.get(d["from"], d["from"])}) for d in F.TOY["doors"]],
         "open": [dict(e, rooms=[ren[r] for r in reversed(e["rooms"])]) for e in reversed(F.TOY["open"])],
         "walls": [dict(e, room=ren[e["room"]]) for e in F.TOY["walls"]]}
    assert P.hashes(R, KEY)["hash"] == h0["hash"]
    rng = random.Random(7)
    shuffled = dict(F.TOY, open=rng.sample(F.TOY["open"], 2), doors=rng.sample(F.TOY["doors"], 6))
    assert P.hashes(shuffled, KEY)["hash"] == h0["hash"]
    other = dict(F.TOY, walls=[{"room": "a", "at": [5, 3.5]}])
    assert P.hashes(other, KEY)["hash"] != h0["hash"]
    with pytest.raises(ValueError):
        P.hashes(F.TOY, KEY, doors_known=False)


# ------------------------------------------------------------------------------------------- the clear room (AP49) --

def _cell_loops(m, ch):
    from stc.floorplan import drawing as SD
    return sorted(tuple(sorted(tuple(float(v) for v in q) for q in lp)) for lp in SD._room_loops({c for c in m.cells() if m.at(c) == ch}))


def test_a_panel_of_0_gives_the_cells_of_every_room_of_the_shared_cases():
    n = 0
    for c in F.build()["plans"]:
        if P.form_problems(c["plan"]):
            continue
        m = P.read(P.lift(c["plan"]))
        for r in P.clear_rooms(m, 0):
            cells = [q for q in m.cells() if m.at(q) == r["room"]]
            assert r["area_m2"] == round(len(cells) * P.G * P.G, 6), (c["id"], r["room"])
            assert sorted(tuple(sorted(tuple(q) for q in lp)) for lp in r["loops"]) == _cell_loops(m, r["room"]), (c["id"], r["room"])
            n += 1
    assert n >= 100


def test_the_clear_room_of_a_room_walled_all_round_is_half_a_panel_in_on_every_side():
    m = P.read({"grid": ["aaaa"] * 4, "legend": {"a": "Bedroom"}, "doors": []})
    r = P.clear_room(m, "a")
    assert P.PANEL_M == 0.15 and P.half_grids(P.PANEL_M) == pytest.approx(0.12)
    assert r["loops"] == [[[0.12, 3.88], [0.12, 0.12], [3.88, 0.12], [3.88, 3.88]]]
    assert r["area_m2"] == 5.5225 and r["bbox"] == [0.12, 0.12, 3.88, 3.88]
    assert P.clear_room(m, "a", 0.1)["area_m2"] == round((2.5 - 0.1) ** 2, 6)
    with pytest.raises(ValueError):
        P.clear_room(m, "a", 0.625)


def test_an_open_side_stays_a_door_moves_and_a_free_wall_takes_its_footprint():
    m = P.read(P.lift(F.TOY))
    a = P.clear_room(m, "a")
    # the living room 4 x 2 cells: its room line to the kitchen on x = 2 stays, its doors to the hall (y = 2) move in like
    # a wall, its free-standing wall from the outline down to (4, 3) is cut out, 0.24 grid wide, ending square on (4, 3)
    assert a["loops"] == [[[2.0, 3.88], [2.0, 2.12], [5.88, 2.12], [5.88, 3.88], [4.12, 3.88], [4.12, 3.0], [3.88, 3.0], [3.88, 3.88]]]
    assert a["area_m2"] == pytest.approx((3.88 * 1.76 - 0.24 * 0.88) * 0.390625)
    k = P.clear_room(m, "k")
    assert k["loops"] == [[[0.12, 3.88], [0.12, 2.12], [2.0, 2.12], [2.0, 3.88]]]


def test_a_wall_alone_at_a_grid_point_ends_square_on_it_and_a_joint_is_filled():
    m = P.read(P.lift(F._canon(F.L_OPEN)))
    # the kitchen opens to the living room on x = 4 and on y = 2 from x = 4 to 5; the wall left beside the opening (y = 2,
    # x = 5 to 6) ends square on (5, 2), where no other wall meets it, and runs into the joint at the outline (6, 2)
    assert (5, 2) not in P.joints(m) and (6, 2) in P.joints(m)
    assert P.clear_room(m, "k")["loops"] == [[[4.0, 3.88], [4.0, 2.0], [5.0, 2.0], [5.0, 2.12], [5.88, 2.12], [5.88, 3.88]]]
    # a free-standing island (a cross) is a hole, its four free ends square on their grid points, its middle a joint
    f = P.clear_room(P.read(F._canon(F.FREE)), "l")
    assert [[2.88, 4.0], [3.12, 4.0], [3.12, 3.12], [4.0, 3.12], [4.0, 2.88], [3.12, 2.88], [3.12, 2.0], [2.88, 2.0], [2.88, 2.88],
            [2.0, 2.88], [2.0, 3.12], [2.88, 3.12]] in f["loops"]

