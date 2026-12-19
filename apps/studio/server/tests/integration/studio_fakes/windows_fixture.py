"""The golden file of the windows on the facade (H153, step W1 of WINDOWS.md;
`apps/studio/web/tests/fixtures/windows/cases.json`, which `apps/studio/web/tests/windows.test.ts` holds the page's
`studio/windows.ts` equal to and `tests/integration/test_studio_windows.py` the server's `stc_studio.windows`):

- `buildings`: three buildings as the page's building inputs (shapes with their kind, the program's floors): the T2-core
  test building's app export (rebuild R4; two cores on one long side), an L with a notch, a core in its inner
  corner and a core inside that touches no facade, and a small one off the origin; per building its facade sides, the
  core sides of its outline and its straight facade stretches;
- `cases`: steps on the windows of a building (from `before`), each with what the server answers: the windows after
  (without `at` and `by`) and the next free number, or the refusal's words; both sides must give exactly these.

The golden file of the windows' flags (H155, step W2; `apps/studio/web/tests/fixtures/windows/flags.json`, which
`apps/studio/web/tests/windowFlags.test.ts` holds the page's `studio/windowFlags.ts` and `studio/frame.ts` equal to and
`tests/integration/test_studio_window_flags.py` the server's `stc_studio.window_flags`):

- `gables`: the braced bays across the gables (`window_flags.gable_bays`, the page's `frameOf` bays with `gable`) of the
  test project's building with its support points of step 1, an L whose long direction is y with points on corners and
  sides, and a building without support points;
- `cases`: one floor each (windows, the settings' sill and head, apartments with their outline and plan, gable bays) and
  the flags the server gives: hand-made floors for each rule (a wall between apartments or to the hall, two rooms, an
  Open kitchen and a room line that are no wall, a free-standing wall, a wall ending at a window's end, touching
  windows, a loggia, the gable bracing, a room without a window, less than one eighth, a bathroom, an apartment without
  windows or without a plan, heights of its own; H160: a kitchen opened by room lines counted with its room, the same
  kitchen walled on its own, a room lit only from its loggia with no window; H163, AP65: each case with its building's outline, `contour`, so a wall without a placed window counts as glazed; a room with no outside wall, a small window on a room's only outside wall, outside walls shorter than 1.25 m), and floor 1 of the test project (the try-out copy's subdivision S2:
  the outlines as chosen, the plans of the daylight fixture `fixtures/daylight/tryout_s2.json`, the eight windows H153
  drew and five more placed to clash on purpose).

To write both again: `python windows_fixture.py` with `tests/integration/studio_fakes` and `src` on the path.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from stc import config

OUT = config.library_root() / ".." / "apps" / "studio" / "web" / "tests" / "fixtures" / "windows" / "cases.json"
FLAGS_OUT = config.library_root() / ".." / "apps" / "studio" / "web" / "tests" / "fixtures" / "windows" / "flags.json"
DAYLIGHT = config.library_root() / ".." / "apps" / "studio" / "web" / "tests" / "fixtures" / "daylight" / "tryout_s2.json"
EXPORT = Path(__file__).resolve().parents[6] / "stc" / "tests" / "fixtures" / "T2-core" / "export.json"   # neutral test building (R4)


# R4, decision 2: the daylight golden (fixtures/daylight/tryout_s2.json, the try-out copy's subdivision S2) and the test
# building (tests/fixtures/test_building) were drawn on the old test building's outline, so the try-out floor keeps that
# outline (A40-shaped). Until R5 it was read from the old clone's A40-3S export; since R5 from the committed test
# building's project.json, whose contour and cores are the same geometry (checked: R5 daylight helper), only the shapes'
# ids are the project's. Decision 2 (a designed T2-core project in place of the golden) stays open: the page's daylight
# spaces and the tools' differ on archive interiors (an Open kitchen entered from the hall, halls open to rooms;
# local/rebuild/R5/daylight/).
TRYOUT_PROJECT = Path(__file__).resolve().parents[6] / "stc" / "tests" / "fixtures" / "test_building" / "project" / "project.json"


def _shape(kind: str, sid: str, pts) -> dict:
    return {"id": sid, "kind": kind, "name": sid, "points": [{"x": x, "y": y} for x, y in pts]}


def _export_building(export: Path) -> dict:
    b = json.loads(export.read_text(encoding="utf-8"))["building"]
    return {"shapes": [dict(c, kind="contour") for c in b["contours"]] + [dict({"id": c["id"], "name": c["name"], "points": c["points"]}, kind="core") for c in b["cores"]],
            "program": {"floors": b["floors"]}}


def tryout_building() -> dict:
    """The building of the try-out floor (decision 2 of R4: the old test building's outline and cores), as the page's
    building inputs, from the test building's project (its building B1: contour, cores, the program's floors)."""
    b = json.loads(TRYOUT_PROJECT.read_text(encoding="utf-8"))["buildings"][0]["building"]
    return {"shapes": [{"id": s["id"], "name": s["name"], "points": s["points"], "kind": s["kind"]}
                       for s in b["shapes"] if s["kind"] in ("contour", "core")],
            "program": {"floors": b["program"]["floors"]}}


def buildings() -> list[dict]:
    t2core = _export_building(EXPORT)
    ell = {"shapes": [_shape("contour", "c1", [(0, 0), (25, 0), (25, 10), (12.5, 10), (12.5, 22.5), (0, 22.5)]),
                      _shape("core", "k1", [(10, 7.5), (12.5, 7.5), (12.5, 12.5), (10, 12.5)]),
                      _shape("core", "k2", [(3.75, 15), (6.25, 15), (6.25, 18.75), (3.75, 18.75)]),
                      _shape("core", "k3", [(21.25, 0), (25, 0), (25, 3.75), (21.25, 3.75)])],
           "program": {"floors": 2}}
    small = {"shapes": [_shape("contour", "c1", [(3.125, 1.25), (10.625, 1.25), (10.625, 6.25), (3.125, 6.25)])], "program": {"floors": 1}}
    return [{"name": "T2-core", "building": t2core}, {"name": "L with cores", "building": ell}, {"name": "small, off the origin", "building": small}]


def _w(wid, floor, side, line, a, b, sill=None, head=None) -> dict:
    return {"id": wid, "floor": floor, "side": side, "line": line, "from": a, "to": b, "sill_m": sill, "head_m": head, "by": "architect", "at": "2026-10-28T10:00:00"}


def _add(floor, side, line, a, b, **kw) -> dict:
    return dict({"op": "add", "floor": floor, "side": side, "line": line, "from": a, "to": b}, **kw)


def _lines() -> tuple:
    """The test project's building in grid lines (0.625 m): its east and west gables and its two cores' spans along the
    north facade, (from, to) west to east (R4: read from the T2-core export, as the old cases took them from theirs)."""
    b = json.loads(EXPORT.read_text(encoding="utf-8"))["building"]
    xs = [q["x"] for c in b["contours"] for q in c["points"]]
    cores = sorted((round(min(q["x"] for q in c["points"]) / 0.625), round(max(q["x"] for q in c["points"]) / 0.625)) for c in b["cores"])
    return round(max(xs) / 0.625), round(min(xs) / 0.625), cores[0], cores[1]


def cases() -> list[dict]:
    E, Wg, k1, k2 = _lines()
    one = [_w("W1", 1, "S", -16, 0, 2), _w("W2", 1, "S", -16, 4, 7), _w("W3", 2, "E", E, -10, -8)]
    out = [
        ("a window on the long facade", 0, [], [_add(1, "S", -16, 0, 2)]),
        ("two at once, each floor its own", 0, [], [_add(1, "S", -16, 0, 2), _add(2, "S", -16, 0, 2)]),
        ("on a gable", 0, [], [_add(3, "W", Wg, -4, 0)]),
        ("one module wide", 0, [], [_add(1, "N", 6, k1[1], k1[1] + 1)]),
        ("the whole stretch between the cores", 0, [], [_add(1, "N", 6, k1[1], k2[0])]),
        ("onto a core", 0, [], [_add(1, "N", 6, k1[0] - 1, k1[0] + 1)]),
        ("all of it on a core", 0, [], [_add(1, "N", 6, k1[0], k1[0] + 2)]),
        ("round a corner", 0, [], [_add(1, "S", -16, E - 2, E + 2)]),
        ("inside the building", 0, [], [_add(1, "S", -4, 0, 2)]),
        ("no width", 0, [], [_add(1, "S", -16, 3, 3)]),
        ("ends the wrong way round", 0, [], [_add(1, "S", -16, 5, 3)]),
        ("not a side", 0, [], [_add(1, "X", -16, 0, 2)]),
        ("a floor the building has not", 0, [], [_add(4, "S", -16, 0, 2)]),
        ("floor 0", 0, [], [_add(0, "S", -16, 0, 2)]),
        ("half a grid step", 0, [], [_add(1, "S", -16, 0.5, 2)]),
        ("a whole number written with a point", 0, [], [_add(1, "S", -16, 0.0, 2.0)]),
        ("over a window", 0, one, [_add(1, "S", -16, 1, 3)]),
        ("touching a window", 0, one, [_add(1, "S", -16, 2, 4)]),
        ("the same place on another floor", 0, one, [_add(2, "S", -16, 0, 2)]),
        ("heights of its own", 0, [], [_add(1, "S", -16, 0, 4, sill_m=0, head_m=2.4)]),
        ("the sill above the head", 0, [], [_add(1, "S", -16, 0, 4, sill_m=2.4, head_m=1.2)]),
        ("a head too high", 0, [], [_add(1, "S", -16, 0, 4, head_m=4.5)]),
        ("a height in words", 0, [], [_add(1, "S", -16, 0, 4, sill_m="low")]),
        ("an id that is free (an undone removal)", 0, one, [_add(1, "S", -16, 10, 12, id="W7")]),
        ("an id in use", 0, one, [_add(1, "S", -16, 10, 12, id="W2")]),
        ("a bad id", 0, one, [_add(1, "S", -16, 10, 12, id="X2")]),
        ("moved along its wall", 0, one, [{"op": "move", "id": "W1", "from": 1, "to": 3}]),
        ("widened from an end", 0, one, [{"op": "move", "id": "W2", "from": 3, "to": 9}]),
        ("moved onto its neighbour", 0, one, [{"op": "move", "id": "W1", "from": 3, "to": 5}]),
        ("moved past the stretch's end", 0, one, [{"op": "move", "id": "W3", "from": 5, "to": 7}]),
        ("moved to nothing", 0, one, [{"op": "move", "id": "W1", "from": 1, "to": 1}]),
        ("heights set", 0, one, [{"op": "set", "id": "W1", "sill_m": 0, "head_m": 2.25}]),
        ("one height back to the setting", 0, [_w("W1", 1, "S", -16, 0, 2, 0.5, 2.0)], [{"op": "set", "id": "W1", "sill_m": None}]),
        ("a sill set over its own head", 0, [_w("W1", 1, "S", -16, 0, 2, None, 2.0)], [{"op": "set", "id": "W1", "sill_m": 2.1}]),
        ("removed", 0, one, [{"op": "remove", "id": "W2"}]),
        ("removing one that is not there", 0, one, [{"op": "remove", "id": "W9"}]),
        ("all or none", 0, one, [_add(1, "S", -16, 20, 22), _add(1, "S", -16, 21, 23)]),
        ("removed and placed again in one go", 0, one, [{"op": "remove", "id": "W1"}, _add(1, "S", -16, 0, 3)]),
        ("an unknown step", 0, one, [{"op": "rotate", "id": "W1"}]),
        ("a step that is no step", 0, one, ["W1"]),
        ("no steps", 0, one, []),
        ("L: on the notch's facade", 1, [], [_add(1, "N", 16, 22, 26), _add(2, "E", 20, 22, 30)]),
        ("L: the notch's corner", 1, [], [_add(1, "N", 16, 20, 23)]),
        ("a step without an id", 0, one, [{"op": "remove"}]),
        ("L: the core in the inner corner", 1, [], [_add(1, "E", 20, 12, 18)]),
        ("L: next to the corner core", 1, [], [_add(1, "S", 0, 30, 34)]),
        ("L: onto the corner core", 1, [], [_add(1, "S", 0, 30, 36)]),
        ("small: off the origin", 2, [], [_add(1, "W", 5, 2, 10), _add(1, "N", 10, 5, 7)]),
    ]
    return [{"name": n, "building": b, "before": before, "ops": ops} for n, b, before, ops in out]


def strip(ws: list[dict]) -> list[dict]:
    return [{k: v for k, v in w.items() if k not in ("at", "by")} for w in ws]


def answer(building: dict, before: list[dict], ops) -> dict:
    """What the server's checks answer to `ops` on `before` (a project's windows in memory: `windows.apply_ops`)."""
    from stc_studio import windows as W
    try:
        r = W.apply_ops(building, {"windows": before, "next": 1 + max([int(w["id"][1:]) for w in before] or [0])}, ops, at="2026-10-28T10:00:00")
    except W.WindowError as e:
        return {"error": str(e)}
    return {"windows": strip(r["windows"]), "next": r["next"], "done": r["done"]}


def build() -> dict:
    from stc_studio import windows as W
    bs = buildings()
    out_b = []
    for b in bs:
        out_b.append({"name": b["name"], "building": b["building"], "floors": W._floors(b["building"]),
                      "facade": sorted([list(x) for x in W.facade_sides(b["building"])]),
                      "cores": sorted([list(x) for x in W.core_sides(b["building"])]),
                      "stretches": W.stretches(b["building"])})
    cs = []
    for c in cases():
        cs.append(dict(c, answer=answer(bs[c["building"]]["building"], c["before"], c["ops"])))
    return {"format": "stc-studio-windows-golden@1", "grid_m": W.G, "buildings": out_b, "cases": cs}


def write() -> Path:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes((json.dumps(build(), ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8"))
    return OUT


# ------------------------------------------------------------------------------------------- the flags (W2) --

# floor 1 of the test project (try-out copy, subdivision S2): the apartments' outlines as chosen, the building's support
# points of step 1, the windows H153 drew on it
TRYOUT_RINGS = {
    "F1-01": [[[-20, -10], [-8.75, -10], [-8.75, -2.5], [-11.875, -2.5], [-11.875, 3.75], [-20, 3.75], [-20, -10]]],
    "F1-02": [[[-8.75, -10], [-1.875, -10], [-1.875, -2.5], [-8.75, -2.5], [-8.75, -10]]],
    "F1-03": [[[-6.875, -2.5], [-1.875, -2.5], [-1.875, 3.75], [-6.875, 3.75], [-6.875, -2.5]]],
    "F1-04": [[[-1.875, -10.0], [3.75, -10.0], [3.75, -2.5], [5.0, -2.5], [5.0, 3.75], [-1.875, 3.75], [-1.875, -10.0]]],
    "F1-05": [[[3.75, -10.0], [8.125, -10.0], [8.125, -2.5], [3.75, -2.5], [3.75, -10.0]]],
    "F1-06": [[[8.125, -10], [13.125, -10], [13.125, -2.5], [8.125, -2.5], [8.125, -10]]],
    "F1-07": [[[10, -2.5], [13.125, -2.5], [13.125, -10], [20, -10], [20, 3.75], [10, 3.75], [10, -2.5]]],
}
TRYOUT_SUPPORTS = [(-20, -10), (20, -10), (-14.375, -10), (-8.75, -10), (-4.375, -10), (0, -10), (6.25, -10), (10.625, -10),
                   (14.375, -10), (20, 3.75), (10, 3.75), (5, 3.75), (-6.875, 3.75), (-11.875, 3.75), (-20, 3.75),
                   (14.375, 3.75), (0.625, 3.75), (-3.125, 3.75), (-15.625, 3.75)]
TRYOUT_WINDOWS = [("W5", "N", 6, -2, 1), ("W6", "N", 6, 4, 6), ("W8", "N", 6, 27, 30), ("W1", "S", -16, -13, -11),
                  ("W2", "S", -16, -8, -4), ("W3", "S", -16, -2, 2), ("W4", "S", -16, 9, 11), ("W7", "E", 32, -9, -5)]
TRYOUT_ON_PURPOSE = [("W9", "S", -16, 4, 8), ("W10", "N", 6, 1, 4), ("W11", "N", 6, 20, 26), ("W12", "E", 32, -3, 2),
                     ("W13", "S", -16, 24, 28)]


def _fw(wid, side, line, a, b, sill=None, head=None) -> dict:
    return {"id": wid, "side": side, "line": line, "from": a, "to": b, "sill_m": sill, "head_m": head}


def _rect(x0, y0, x1, y1) -> list:
    return [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]]


def _room(key, typ, name, rings) -> dict:
    area = sum(abs(sum(r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1] for i in range(len(r)))) / 2 for r in rings)
    return {"key": key, "type": typ, "name": name, "area_m2": area, "rings": rings}


def _bldg(pts, supports=()) -> dict:
    return {"shapes": [_shape("contour", "c1", pts)],
            "supportPoints": [{"id": f"support-{i + 1}", "x": x, "y": y} for i, (x, y) in enumerate(supports)],
            "program": {"floors": 1}}


def flag_buildings() -> list[dict]:
    tryout = dict(tryout_building(), supportPoints=[{"id": f"support-{i + 1}", "x": x, "y": y} for i, (x, y) in enumerate(TRYOUT_SUPPORTS)])
    # an L, long in y: points on its corners (one a little off, within a quarter grid), on its sides, one inside
    ell = _bldg([(0, 0), (10, 0), (10, 15), (5, 15), (5, 25), (0, 25)],
                [(0, 0), (10.1, 0), (10, 15), (5, 15), (5, 25), (0, 25), (0, 12.5), (2.5, 25), (10, 7.5), (5, 20), (3, 10)])
    bare = _bldg([(0, 0), (10, 0), (10, 5), (0, 5)])
    return [{"name": "test project with its support points", "building": tryout}, {"name": "L, long in y", "building": ell},
            {"name": "no support points", "building": bare}]


def flag_cases() -> list[dict]:
    """Hand-made floors on a building 0..10 x 0..5 m (S at y 0, line 0; N at y 5, line 8; W at x 0; E at x 10, line 16):
    A1 (x 0..5: Living room, Bedroom, an Open kitchen opening onto the living room), A2 (x 5..10: Studio with a
    free-standing wall from the south facade, Bathroom, Loggia on the north facade); then floor 1 of the test project."""
    a1 = {"rooms": [_room("l", "Living room", "Living room", _rect(0, 0, 2.5, 5)),
                    _room("b", "Bedroom", "Bedroom", _rect(2.5, 0, 5, 2.5)),
                    _room("k", "Open kitchen", "Open kitchen", _rect(2.5, 2.5, 5, 5))]}
    a2 = {"rooms": [_room("s", "Studio", "Studio", _rect(5, 0, 10, 3.75)),
                    _room("t", "Bathroom", "Bathroom", _rect(5, 3.75, 7.5, 5)),
                    _room("a", "Loggia", "Loggia", _rect(7.5, 3.75, 10, 5))],
          "free_walls": [[[7.5, 0], [7.5, 1.25]]]}
    lined = {"rooms": [_room("l", "Living room", "Living room", _rect(0, 0, 2.5, 5)),
                       _room("b", "Bedroom", "Bedroom", _rect(2.5, 0, 5, 2.5)),
                       _room("c", "Children", "Children", _rect(2.5, 2.5, 5, 5))],
             "room_lines": [[[2.5, 0], [2.5, 2.5]]]}
    # H160: the plan editor's open kitchen, a Kitchen whose side to the living room is a room line (AP41), and the same
    # kitchen walled
    kopen = {"rooms": [_room("l", "Living room", "Living room", _rect(0, 0, 2.5, 5)),
                       _room("b", "Bedroom", "Bedroom", _rect(2.5, 0, 5, 2.5)),
                       _room("k", "Kitchen", "Kitchen", _rect(2.5, 2.5, 5, 5))],
             "room_lines": [[[2.5, 2.5], [2.5, 5]]]}
    kwall = {"rooms": kopen["rooms"]}
    # H163, AP65: a bedroom with no outside wall (between the living room, the hall, the bathroom and A2); a bedroom whose
    # only outside wall is its south one (1 module of window on it); a bedroom 1 module wide (its outside walls shorter
    # than 1.25 m)
    inner = {"rooms": [_room("l", "Living room", "Living room", _rect(0, 0, 5, 2.5)),
                       _room("h", "Corridor", "Hall", _rect(0, 2.5, 1.25, 5)),
                       _room("b", "Bedroom", "Bedroom", _rect(1.25, 2.5, 5, 3.75)),
                       _room("t", "Bathroom", "Bathroom", _rect(1.25, 3.75, 5, 5))]}
    deep = {"rooms": [_room("h", "Corridor", "Hall", _rect(0, 0, 1.25, 5)),
                      _room("b", "Bedroom", "Bedroom", _rect(1.25, 0, 5, 3.75)),
                      _room("t", "Bathroom", "Bathroom", _rect(1.25, 3.75, 5, 5))]}
    slim = {"rooms": [_room("l", "Living room", "Living room", _rect(0, 0, 4.375, 5)),
                      _room("b", "Bedroom", "Bedroom", _rect(4.375, 0, 5, 5))]}

    def apts(p1=a1, p2=a2, r1=None, r2=None):
        return [{"id": "A1", "rings": r1 or _rect(0, 0, 5, 5), "plan": p1}, {"id": "A2", "rings": r2 or _rect(5, 0, 10, 5), "plan": p2}]
    gab = [{"a": [-0.38, -0.38], "b": [-0.38, 5.38]}, {"a": [10.38, -0.38], "b": [10.38, 5.38]}]
    big = [_fw("W1", "S", 0, 0, 4), _fw("W2", "N", 8, 0, 4), _fw("W3", "S", 0, 4, 8), _fw("W4", "S", 0, 8, 16)]
    out = [
        ("a wall between two apartments ends in a window", apts(), [_fw("W1", "S", 0, 7, 9)], []),
        ("a wall between two apartments ends at a window's end", apts(), [_fw("W1", "S", 0, 8, 10)], []),
        ("a wall between two rooms ends in a window", apts(), [_fw("W1", "S", 0, 3, 5)], []),
        ("two windows touching at a wall: no clash", apts(), [_fw("W1", "S", 0, 2, 4), _fw("W2", "S", 0, 4, 6)], []),
        ("an Open kitchen opening onto its room is no wall", apts(), [_fw("W1", "N", 8, 3, 5)], []),
        ("a room line is no wall", apts(p1=lined), [_fw("W1", "S", 0, 3, 5)], []),
        ("a free-standing wall ends in a window", apts(), [_fw("W1", "S", 0, 11, 13)], []),
        ("in front of the loggia", apts(), [_fw("W1", "N", 8, 13, 15)], []),
        ("the wall to the loggia ends in a window", apts(), [_fw("W1", "N", 8, 11, 13)], []),
        ("a bathroom window, nothing else on the apartment's facade", apts(), [_fw("W1", "N", 8, 9, 11)], []),
        ("behind the gable bracing, and a window on a long side that is not", apts(), [_fw("W1", "W", 0, 2, 6), _fw("W2", "S", 0, 0, 2)], gab),
        ("the gable bracing on the other gable", apts(), [_fw("W1", "E", 16, 1, 3)], gab),
        ("a wall to the hall", apts(r1=_rect(0, 0, 4.375, 5)), [_fw("W1", "S", 0, 6, 8)], []),
        ("an apartment without a plan: only the walls between apartments", apts(p2=None), [_fw("W1", "S", 0, 7, 9), _fw("W2", "S", 0, 11, 13)], []),
        ("an apartment without windows has no flags", apts(), [_fw("W1", "S", 0, 12, 14)], []),
        ("windows enough everywhere", apts(), big + [_fw("W5", "N", 8, 15, 16)], []),
        ("heights of its own: a French window", apts(), [_fw("W1", "S", 0, 0, 2, 0, 2.4), _fw("W2", "S", 0, 4, 8, None, 2.6)], []),
        ("a kitchen opened by room lines is one space with its living room (H160)", apts(p1=kopen), [_fw("W1", "N", 8, 4, 8)], []),
        ("the same kitchen walled is a space of its own (H160)", apts(p1=kwall), [_fw("W1", "N", 8, 4, 8)], []),
        ("a studio lit only from its loggia has no window: no automatic glazing (AP62)", apts(p1=None), [_fw("W1", "N", 8, 12, 16)], []),
        ("a room with no outside wall has no window (AP65)", apts(p1=inner), [_fw("W1", "S", 0, 0, 2)], []),
        ("a small window on a room's only outside wall: less than an eighth (AP65)", apts(p1=deep), [_fw("W1", "S", 0, 3, 4)], []),
        ("outside walls shorter than 1.25 m without a window are not glazed (AP65)", apts(p1=slim), [_fw("W1", "S", 0, 0, 2)], []),
        ("other settings", apts(), [_fw("W1", "S", 0, 0, 4)], []),
    ]
    cases = [{"name": n, "windows": w, "sill": 0.9, "head": 2.25, "apartments": a, "gables": g, "contour": _rect(0, 0, 10, 5)}
             for n, a, w, g in out]
    cases[-1]["sill"], cases[-1]["head"] = 0.5, 2.6
    fx = json.loads(DAYLIGHT.read_text(encoding="utf-8"))
    drawings = {a["id"]: a["drawing"] for a in fx["apartments"]}
    from stc_studio import window_flags as F
    gables = F.gable_bays(flag_buildings()[0]["building"])
    contour = [[[q["x"], q["y"]] for q in s["points"]] for s in flag_buildings()[0]["building"]["shapes"] if s.get("kind") == "contour"]
    tw = [_fw(*w) for w in TRYOUT_WINDOWS]
    tap = [{"id": k, "rings": v,
            "plan": {x: drawings[k][x] for x in ("rooms", "room_lines", "free_walls") if x in drawings[k]} if k in drawings else None}
           for k, v in TRYOUT_RINGS.items()]
    cases.append({"name": "test project, floor 1: the windows H153 drew", "windows": tw, "sill": 0.9, "head": 2.25,
                  "apartments": tap, "gables": gables, "contour": contour})
    cases.append({"name": "test project, floor 1: and five more placed to clash on purpose",
                  "windows": tw + [_fw(*w) for w in TRYOUT_ON_PURPOSE], "sill": 0.9, "head": 2.25, "apartments": tap, "gables": gables,
                  "contour": contour})
    return cases


def build_flags() -> dict:
    from stc_studio import window_flags as F
    gs = [dict(b, bays=F.gable_bays(b["building"])) for b in flag_buildings()]
    cs = [dict(c, flags=F.flags(c)) for c in flag_cases()]
    return {"format": "stc-studio-window-flags-golden@1", "grid_m": F.G, "gables": gs, "cases": cs}


def write_flags() -> Path:
    FLAGS_OUT.parent.mkdir(parents=True, exist_ok=True)
    FLAGS_OUT.write_bytes((json.dumps(build_flags(), ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8"))
    return FLAGS_OUT


if __name__ == "__main__":
    sys.path.insert(0, str(config.library_root() / "src"))
    print(write())
    print(write_flags())
