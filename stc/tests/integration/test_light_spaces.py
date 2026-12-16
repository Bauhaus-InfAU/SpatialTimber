"""The light spaces (`stc.evals.lightspace`): one way of counting daylight for the Design Studio and the Apartment Archive.

On real interiors (fixtures of other tests: two of the refill stage whose open kitchen the engine leaves a space of its
own, `h227_fixtures`; two of the archive whose open kitchen the engine merges itself, `h209_fixtures`):

- on the joined fixtures the shared `light_spaces` gives exactly what the Archive's own `interiors._day_spaces` gives
  (rooms, parts, cells, windows, every distance), and `kitchen_hosts` what its `_kitchen_hosts` gives;
- every space that holds an open kitchen, joined here or merged by the engine, has the facade runs of its whole floor
  as windows (a run across the kitchen's line is one window). On the engine-merged fixtures the Archive's own function
  still keeps the engine's windows (each room's own runs) until it calls the shared one: the test takes either, and
  pins how the numbers move against the engine's (`dining`: 3 windows become 2, the two that met at the kitchen's
  line; no distance and no dark cell changes there);
- the Design Studio's daylight (the measure `daylight-depth` and its places, `tools.compute_measures`) and the Archive's
  (`interiors.summary_of`, `detail_of`'s cells) agree on the same interior: the same spaces, the same dark cells in each,
  the same rooms with dark floor, and with every cell at its whole square the same dark floor and the same share;
- what stays different, on purpose, is pinned too: the studio weighs each dark cell by its floor inside the walls (AP49),
  and counts a separate kitchen and an Open kitchen that opens onto no room (`lightspace.DESIGN_ROOMS`), which the
  Archive leaves out (`ARCHIVE_ROOMS`);
- the numbers of the two joined fixtures before (the engine's spaces) and after.
"""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from stc.archive import interiors as I
from stc.evals import lightspace as LS
from stc.floorplan import tools as T

HERE = Path(__file__).parent
CELL = 0.625 * 0.625
FIXTURES = {"l_4r": HERE / "h227_fixtures" / "l_4r.json", "rect_3r": HERE / "h227_fixtures" / "rect_3r.json",
            "dining": HERE / "h209_fixtures" / "dining.json", "bedroom_only": HERE / "h209_fixtures" / "bedroom_only.json"}
JOINED = ("l_4r", "rect_3r")          # the engine leaves their open kitchen alone: the living room is open to the hall
_RUNS: dict = {}


def _run(name: str):
    if name not in _RUNS:
        fx = json.loads(FIXTURES[name].read_text(encoding="utf-8"))
        brief, plan = fx["brief"], fx["plan"]
        r = T.run_measure(brief, plan, furnish=False)
        _RUNS[name] = (brief, plan, r, T.compute_measures(brief, plan, r))
    return _RUNS[name]


def _plain(spaces: list) -> list:
    return [(s["room"], s["part"], [tuple(c) for c in s["cells"]], [[tuple(a), tuple(b)] for a, b in s["windows"]],
             sorted((tuple(c), v) for c, v in s["dist"].items())) for s in spaces]


def _whole_floor_windows(r: dict, cells: list) -> list:
    from stc.archive import doors as D
    from stc.evals.measures import qual as QM
    M, K = QM.metrics(), D.Toolkit.get()
    flags, _ = K.C.side_maps(D.shape_ctx(r["shape"]))
    fac = M.facade_segments(cells, lambda i, j, side: flags.get((i, j, side)), 1)
    return [f["seg"] for f in fac if f["grids"] >= K.rules.FACADE_MIN_GRIDS]


@pytest.mark.parametrize("name", sorted(FIXTURES))
def test_the_shared_light_spaces_are_the_archives(name):
    brief, plan, r, _ = _run(name)
    mine, theirs, engine = LS.light_spaces(r), I._day_spaces(T, r), T.daylight_spaces(r)
    if name in JOINED:
        assert _plain(mine) == _plain(theirs)
    else:
        # the engine merged the kitchen itself: the Archive's own function keeps the engine's windows until it calls
        # the shared one (the Archive follows); then both sides are the same function
        assert _plain(theirs) in (_plain(mine), _plain(engine))
    rooms = {x["char"]: x for x in r["meas"]["g"]["rooms"]}
    open_to = {x.get("char"): x.get("open_to") or [] for x in r["meas"]["p2"]["rooms"]}
    assert LS.kitchen_hosts(rooms, open_to) == I._kitchen_hosts(rooms, open_to)
    joined = {c: h for c, h in mine[0]["merged"].items() if c not in engine[0]["merged"]}
    assert bool(joined) == (name in JOINED), joined
    # no open kitchen with a host is a space of its own, and every joined space holds its kitchen's cells
    hosts = LS.kitchen_hosts(rooms, open_to)
    assert not {s["room"] for s in mine} & set(hosts)
    for c, h in joined.items():
        hs = next(s for s in mine if s["room"] == h)
        ks = next(s for s in engine if s["room"] == c)
        assert set(map(tuple, ks["cells"])) <= set(map(tuple, hs["cells"]))
    # the rule of every space that holds an open kitchen, joined or engine-merged: its kitchen's cells are in it, its
    # windows are the facade runs of its whole floor, its distances are taken over that floor to those windows
    from stc.evals.measures import qual as QM
    cells_of = {x["room"]: set(map(tuple, x["cells"])) for x in engine}
    assert mine[0]["merged"], name
    for c, h in mine[0]["merged"].items():
        hs = next(s for s in mine if s["room"] == h)
        assert hs["windows"] == _whole_floor_windows(r, hs["cells"]), (name, h)
        assert hs["dist"] == QM.metrics().visible_distance(hs["cells"], hs["windows"]), (name, h)
        if c in engine[0]["merged"]:
            assert _kitchen_cells(r, c) <= set(map(tuple, hs["cells"])) == cells_of[h], (name, c)
    # a space that holds no kitchen is the engine's
    held = set(mine[0]["merged"].values())
    assert [x for x in _plain(mine) if x[0] not in held] == [x for x in _plain(engine) if x[0] not in held and x[0] not in joined]


def _kitchen_cells(r: dict, c: str) -> set:
    from stc.archive import doors as D
    meas, H = r["meas"], r["shape"]["H"]
    lay = D.placed_layout(meas["drawing"], meas["sym"])
    return {(x, H - 1 - k) for k, row in enumerate(lay["grid"]) for x, ch in enumerate(row) if ch == c}


def test_the_engine_merged_fixtures_before_and_after():
    """The windows of a space whose kitchen the engine merged: the engine's (each room's own runs of at least 1.25 m) and
    the whole floor's. dining: the living room a with its kitchen e, a facade run goes on across their line."""
    want = {"dining": ("a", 3, 2, 16, 5.9375), "bedroom_only": ("h", None, None, None, None)}
    for name, (host, n_before, n_after, dark, far) in want.items():
        brief, plan, r, cm = _run(name)
        e = next(s for s in T.daylight_spaces(r) if s["room"] == host)
        m = next(s for s in LS.light_spaces(r) if s["room"] == host)
        if n_before is None:        # no run crosses the line: nothing moves
            assert (e["windows"], e["dist"]) == (m["windows"], m["dist"]), name
            continue
        assert (len(e["windows"]), len(m["windows"])) == (n_before, n_after), name
        assert len(LS.dark_cells(e, 3.75)) == len(LS.dark_cells(m, 3.75)) == dark, name
        assert max(e["dist"].values()) == max(m["dist"].values()) == far, name
        assert set(e["dist"]) == set(m["dist"]) and all(abs(e["dist"][c] - m["dist"][c]) < 1e-9 for c in e["dist"]), name


@pytest.mark.parametrize("name", sorted(FIXTURES))
def test_the_studios_daylight_is_the_archives(name):
    brief, plan, r, cm = _run(name)
    L = cm["letters"]
    types = {x["char"]: x["type"] for x in r["meas"]["g"]["rooms"]}
    dd, places = cm["values"]["daylight-depth"], cm["places"]["dark"]
    rec = {"brief": brief, "plan": plan}
    arch = I.summary_of(name, rec)
    spaces = LS.light_spaces(r)
    in_archive = {L.get(s["room"], s["room"]) for s in spaces if LS.counted(s, types, I.DAY)}
    in_studio = {L.get(s["room"], s["room"]) for s in spaces if LS.counted(s, types, LS.DESIGN_ROOMS)}
    # the same spaces: the studio's places and units, the Archive's rooms
    assert set(places["cells"]) == in_studio == {L.get(c, c) for c in dd["max_distance_m"]}
    # the Archive counts the studio's rooms, a kitchen included (the project lead, 2026-12-16)
    assert tuple(I.DAY) == tuple(LS.DESIGN_ROOMS)
    assert set(arch["dark_rooms"]) == in_archive == in_studio
    # the same dark cells in each (the Archive's test is `distance > 3.75`, the studio's the stored centimetre test)
    assert places["depth_m"] == I.DARK_M == dd["depth_m"] == 3.75
    for s in spaces:
        if s["part"] != "dark":
            continue
        room = L.get(s["room"], s["room"])
        plain = sorted([int(c[0]), int(c[1])] for c, v in s["dist"].items() if v > I.DARK_M)
        assert places["cells"][room] == plain == sorted([int(c[0]), int(c[1])] for c in LS.dark_cells(s, I.DARK_M))
        if room in in_archive:
            assert arch["dark_rooms"][room] == round(places["m2"][room], 3)      # inside the walls in both
    # the Archive's detail draws the same cells
    det = [{"room": L.get(s["room"], s["room"]), "dark": sorted([int(c[0]), int(c[1])] for c, v in s["dist"].items() if v > I.DARK_M)}
           for s in I._day_spaces(T, r) if s["part"] == "dark" and types.get(s["room"]) in I.DAY]
    assert {d["room"]: d["dark"] for d in det} == {k: v for k, v in places["cells"].items() if k in in_archive}
    # the same rooms with dark floor
    arch_dark = {k for k, v in arch["dark_rooms"].items() if v > 0}
    studio_dark = {k for k, v in places["cells"].items() if v}
    assert arch_dark == studio_dark & in_archive
    assert dd["rooms_with_dark_area"] == len(studio_dark)
    assert places["merged"] == {L.get(c, c): L.get(h, h) for c, h in spaces[0]["merged"].items()} == \
        {L.get(c, c): L.get(h, h) for c, h in dd["open_kitchen_counted_with"].items()}
    # the same dark floor and the same share, both inside the walls (AP49)
    whole = T.clear_daylight(r, None)
    clear = T.clear_daylight(r, T.clear_cell_m2(r))
    assert arch["dark_m2"] == pytest.approx(clear["dark_area_m2"][6], abs=1e-3) and dd["dark_area_m2"] == pytest.approx(clear["dark_area_m2"][6], abs=1e-6)
    assert arch["day"] == pytest.approx(1 - clear["dark_share"][6], abs=1e-4)
    # inside the walls (AP49) the studio's dark floor is the same cells, each weighing its clear floor: never more
    assert dd["dark_area_m2"] <= whole["dark_area_m2"][6] + 1e-9
    assert dd["dark_area_m2"] == pytest.approx(sum(places["m2"].values()), abs=1e-6)


def test_the_joined_fixtures_before_and_after():
    """l_4r: the living room L with its open kitchen k (24 cells); rect_3r: the living room l with its kitchen k (18)."""
    want = {  # name: (the engine's dark spaces {room: (cells, dark cells)}, the light spaces', rooms with dark floor, dark m2 inside the walls)
        "l_4r": ({"c": (30, 0), "d": (30, 0), "L": (96, 69), "b": (60, 0), "k": (24, 0)},
                 {"c": (30, 0), "d": (30, 0), "L": (120, 48), "b": (60, 0)}, 1, 18.0),
        "rect_3r": ({"l": (82, 4), "k": (18, 18), "c": (30, 0), "b": (30, 0)},
                    {"l": (100, 16), "c": (30, 0), "b": (30, 0)}, 1, 5.9275),
    }
    for name, (before, after, n_dark, m2) in want.items():
        brief, plan, r, cm = _run(name)
        L = cm["letters"]

        def table(spaces):
            return {L.get(s["room"], s["room"]): (len(s["cells"]), len(LS.dark_cells(s, 3.75))) for s in spaces if s["part"] == "dark"}
        assert table(T.daylight_spaces(r)) == before, name
        assert table(LS.light_spaces(r)) == after, name
        dd = cm["values"]["daylight-depth"]
        assert (dd["rooms_with_dark_area"], dd["dark_area_m2"]) == (n_dark, m2), name
    # rect_3r: the engine's spaces gave 2 rooms with dark floor (the living room and the windowless kitchen), now 1
    assert sum(1 for v in want["rect_3r"][0].values() if v[1]) == 2
