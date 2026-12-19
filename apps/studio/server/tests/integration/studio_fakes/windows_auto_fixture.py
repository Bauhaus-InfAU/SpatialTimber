"""The golden file of the automatic windows and the windows on a loggia's walls (H164; decisions AP66 to AP68;
`apps/studio/web/tests/fixtures/windows/auto.json`, which `apps/studio/web/tests/windowsAuto.test.ts` holds the page's
`studio/windows.ts` and `studio/windowFlags.ts` equal to, and `tests/integration/test_studio_window_auto.py` the
server's `stc_studio.window_auto`, `windows` and `window_flags`):

- `tryout`: the rule (`window_auto.rule`) on floors 1 and 2 of the test project (the try-out copy's subdivision S2: the
  plans of the daylight fixture `fixtures/daylight/tryout_s2.json`, the A40-shaped outline of the test building (`windows_fixture.tryout_building`), the gable bays of
  its frame from `fixtures/windows/flags.json`), without windows of the architect's: per floor the windows placed and per
  habitable space its floor, its need (one eighth), its glass and why it could not reach the eighth (the page does not
  run the rule: the server's is the one implementation; the file is the golden record per room);
- `loggia`: a hand-made floor with a loggia (its door in its back wall, a side wall to a core and to the neighbour, the
  living room around two of its sides, a gable bay on the west facade): the loggia's walls (`loggia_sides`, both sides),
  the rule's windows and rooms there, steps on its windows (`apply_ops` with the loggias' walls: on the back wall, across
  the door, on a side wall, off the loggia, overlapping), and the flags of hand-placed windows (the side walls, the door,
  a back wall), both sides.

To write it again: `python windows_auto_fixture.py` with `tests/integration/studio_fakes` and `src` on the path.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from stc import config

OUT = config.library_root() / ".." / "apps" / "studio" / "web" / "tests" / "fixtures" / "windows" / "auto.json"
DAYLIGHT = config.library_root() / ".." / "apps" / "studio" / "web" / "tests" / "fixtures" / "daylight" / "tryout_s2.json"
FLAGS = config.library_root() / ".." / "apps" / "studio" / "web" / "tests" / "fixtures" / "windows" / "flags.json"

sys.path.insert(0, str(Path(__file__).resolve().parent))
import windows_fixture as WFX   # noqa: E402


def _ring(*pts):
    return [[float(x), float(y)] for x, y in pts]


def _room(key, typ, ring, area):
    return {"key": key, "type": typ, "name": typ, "area_m2": area, "rings": [ring]}


def loggia_floor() -> dict:
    """The hand-made floor: building 15 x 10 m with a small core in the south-east, F1-01 (living room around its
    loggia's west and north sides, the loggia's door in its north wall, a bedroom, a bath, a hall) and F1-02 (a studio
    beside the loggia and the core)."""
    building = {"shapes": [{"id": "c1", "kind": "contour", "name": "c1", "points": [{"x": x, "y": y} for x, y in ((0, 0), (15, 0), (15, 10), (0, 10))]},
                           {"id": "k1", "kind": "core", "name": "k1", "points": [{"x": x, "y": y} for x, y in ((10, 0), (11.25, 0), (11.25, 1.25), (10, 1.25))]}],
                "program": {"floors": 1}}
    a = {"placed": True, "rooms": [
        _room("l", "Living room", _ring((0, 0), (5, 0), (5, 1.875), (10, 1.875), (10, 6.25), (0, 6.25)), 53.13),
        _room("g", "Loggia", _ring((5, 0), (10, 0), (10, 1.875), (5, 1.875)), 9.38),
        _room("b", "Bedroom", _ring((0, 6.25), (5, 6.25), (5, 10), (0, 10)), 18.75),
        _room("t", "Bathroom", _ring((5, 6.25), (7.5, 6.25), (7.5, 10), (5, 10)), 9.38),
        _room("h", "Corridor", _ring((7.5, 6.25), (10, 6.25), (10, 10), (7.5, 10)), 9.38)],
        "doors": [{"room": "g", "from": "l", "a": [6.25, 1.875], "b": [7.5, 1.875]},
                  {"room": "b", "from": "h", "a": [7.5, 7.5], "b": [7.5, 8.75]}]}
    b = {"placed": True, "rooms": [
        _room("s", "Studio", _ring((11.25, 0), (15, 0), (15, 10), (10, 10), (10, 1.25), (11.25, 1.25)), 48.44)], "doors": []}
    apts = [{"id": "F1-01", "rings": [_ring((0, 0), (10, 0), (10, 10), (0, 10))], "plan": a},
            {"id": "F1-02", "rings": [_ring((11.25, 0), (15, 0), (15, 10), (10, 10), (10, 1.25), (11.25, 1.25))], "plan": b}]
    contour = [_ring((0, 0), (15, 0), (15, 10), (0, 10))]
    cores = [_ring((10, 0), (11.25, 0), (11.25, 1.25), (10, 1.25))]
    gables = [{"a": [-0.38, 0.0], "b": [-0.38, 3.125]}]
    return {"building": building, "apartments": apts, "contour": contour, "cores": cores, "gables": gables}


def _sides_list(ls: dict) -> list:
    return [dict({"side": k[0], "line": k[1], "pos": k[2]}, **v) for k, v in sorted(ls.items(), key=lambda kv: (kv[0][0], kv[0][1], kv[0][2]))]


def build() -> dict:
    from stc_studio import window_auto as WA
    from stc_studio import window_flags as F
    from stc_studio import windows as W
    day = json.loads(DAYLIGHT.read_text(encoding="utf-8"))
    flags = json.loads(FLAGS.read_text(encoding="utf-8"))
    tryout_b = WFX.tryout_building()           # decision 2 of R4: the daylight golden's building
    contour = [[list(map(float, q)) for q in r] for r in day["contours"]]
    gables = flags["gables"][0]["bays"]
    tryout = []
    for fl in (1, 2):
        apts = [{"id": a["id"], "plan": a["drawing"]} for a in day["apartments"] if a["id"].startswith(f"F{fl}-")]
        r = WA.rule({"floor": fl, "contour": contour, "gables": gables, "sill": 0.9, "head": 2.25, "keep": [], "deleted": [],
                     "apartments": apts})
        tryout.append({"floor": fl, "windows": r["windows"], "rooms": r["rooms"]})
    lf = loggia_floor()
    plans = {a["id"]: a["plan"] for a in lf["apartments"]}
    ls = W.loggia_sides(plans, lf["contour"])
    rule = WA.rule({"floor": 1, "contour": lf["contour"], "gables": lf["gables"], "sill": 0.9, "head": 2.25, "keep": [],
                    "deleted": [], "apartments": [{"id": a["id"], "plan": a["plan"]} for a in lf["apartments"]]})
    win = lambda wid, side, line, f0, t0, apt=None: dict({"id": wid, "floor": 1, "side": side, "line": line, "from": f0, "to": t0,   # noqa: E731
                                                          "sill_m": None, "head_m": None}, **({"apartment": apt} if apt else {}))
    steps = [
        ("on the back wall beside the door", [], [{"op": "add", "floor": 1, "side": "S", "line": 3, "from": 13, "to": 15, "apartment": "F1-01"}]),
        ("across the loggia's door", [], [{"op": "add", "floor": 1, "side": "S", "line": 3, "from": 9, "to": 12, "apartment": "F1-01"}]),
        ("on the side wall to the core and the neighbour, by hand", [], [{"op": "add", "floor": 1, "side": "W", "line": 16, "from": 0, "to": 3, "apartment": "F1-01"}]),
        ("on the loggia's west wall to its own living room", [], [{"op": "add", "floor": 1, "side": "E", "line": 8, "from": 0, "to": 3, "apartment": "F1-01"}]),
        ("off the loggia's walls", [], [{"op": "add", "floor": 1, "side": "S", "line": 4, "from": 13, "to": 15, "apartment": "F1-01"}]),
        ("another apartment's loggia", [], [{"op": "add", "floor": 1, "side": "S", "line": 3, "from": 13, "to": 15, "apartment": "F1-02"}]),
        ("over another window on the back wall", [win("W1", "S", 3, 12, 14, "F1-01")], [{"op": "add", "floor": 1, "side": "S", "line": 3, "from": 13, "to": 15, "apartment": "F1-01"}]),
        ("a window of another apartment's loggia on the same line is no overlap", [win("W1", "S", 3, 13, 15, "F1-09")], [{"op": "add", "floor": 1, "side": "S", "line": 3, "from": 13, "to": 15, "apartment": "F1-01"}]),
        ("moved onto the door", [win("W1", "S", 3, 12, 14, "F1-01")], [{"op": "move", "id": "W1", "from": 11, "to": 13}]),
        ("an automatic window moved becomes the architect's, keeping the script's memory",
         [dict(win("W1", "S", 0, 2, 4), by="auto", placed={"wall": [0, 8], "span": [2, 4], "room": "Living room"})],
         [{"op": "move", "id": "W1", "from": 3, "to": 5}]),
        ("made automatic again", [dict(win("W1", "S", 0, 3, 5), by="architect", placed={"wall": [0, 8], "span": [2, 4], "room": "Living room"})],
         [{"op": "set", "id": "W1", "auto": True}]),
        ("an automatic add, and the switch and a deletion steps", [],
         [{"op": "add", "floor": 1, "side": "S", "line": 0, "from": 2, "to": 4, "auto": True, "placed": {"wall": [0, 8], "span": [2, 4], "room": "Living room"}},
          {"op": "switch", "floor": 1, "on": False},
          {"op": "deleted", "floor": 1, "side": "N", "line": 16, "apartment": None, "wall": [0, 8], "span": [3, 5], "on": True}]),
    ]
    cases = []
    for name, before, ops in steps:
        b = {"windows": [dict(w, by=w.get("by", "architect"), at="") for w in before],
             "next": 1 + max([int(w["id"][1:]) for w in before] or [0])}
        try:
            r = W.apply_ops(lf["building"], b, ops, "2026-10-28T10:00:00", "architect", {1: ls})
            ans = {"windows": [{k: v for k, v in w.items() if k != "at"} for w in r["windows"]], "next": r["next"], "done": r["done"]}
        except W.WindowError as e:
            ans = {"error": str(e)}
        cases.append({"name": name, "before": b["windows"], "ops": ops, "answer": ans})
    hand = [
        ("a back wall window beside the door", [win("W1", "S", 3, 13, 15, "F1-01")], plans),
        ("a side wall window to the core and the neighbour", [win("W1", "W", 16, 0, 3, "F1-01")], plans),
        ("a door placed over a back wall window", [win("W1", "S", 3, 8, 11, "F1-01")], plans),
        ("a loggia window while the plan has no loggia", [win("W1", "S", 3, 13, 15, "F1-01")],
         {"F1-01": dict(plans["F1-01"], rooms=[r for r in plans["F1-01"]["rooms"] if r["key"] != "g"]), "F1-02": plans["F1-02"]}),
    ]
    flag_cases = []
    for name, wins, pls in hand:
        inp = {"windows": wins, "sill": 0.9, "head": 2.25, "gables": lf["gables"], "contour": lf["contour"], "cores": lf["cores"],
               "apartments": [{"id": a["id"], "rings": a["rings"], "plan": pls.get(a["id"])} for a in lf["apartments"]]}
        flag_cases.append({"name": name, "input": inp, "flags": F.flags(inp)})
    return {"tryout": tryout, "loggia": {"floor": lf, "sides": _sides_list(ls), "rule": rule, "cases": cases, "flags": flag_cases},
            "a40_facade": len(W.facade_sides(tryout_b))}


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes((json.dumps(build(), ensure_ascii=False, indent=1) + "\n").encode("utf-8"))
    print(f"written {OUT}")


if __name__ == "__main__":
    main()
