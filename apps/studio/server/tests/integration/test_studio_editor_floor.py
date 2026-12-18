"""The golden file of the floor model (EDITOR.md 2.8 and section 7, P4, handover H073):
`apps/studio/web/tests/fixtures/editor/floor.json`, read by `apps/studio/web/tests/editor/floor.test.ts`.

Option 0 of the T2-core test building's export (read only) as the fakes' project lays it out (`jobs_project.t2core`), with a design
on most apartments (the fake agent's `plan_of`, the canvas fixture's `plan_rich` with a bathroom and an open kitchen,
the dense plan of the editor fixture on F1-05, the architect's furniture on F3-06) and none on F3-01. Written:

- the floors' segments as the page derives them (`floor.ts` through `tests/editor/floor_cli.ts`, node), each movable
  one with its limits either way, and the server's answer (`subedit.apply`) to a take of the band at each limit;
- chosen cases of the architect's steps outside (apartment walls moved, one split, a type, an entrance): for each move the
  `take` op found here from the geometry alone (the wall as the shared straight run of the two units' rings, the band
  the cells between the old and the new line, each inside the shrinking unit), the rings and refusals `subedit.apply`
  makes of the ops, the apartments' cells of those rings (cell centres, shapely), and the carry of a walls save made
  here by hand (each band cell takes the room of the growing apartment's cell next to the old wall in its row; a door
  left without its two rooms slides along its line, the lower place first; a door's hinge and opening side set by hand
  (AP30) kept while the door stays where it is, in world terms (both details, the hinge "high" at the higher world
  coordinate along its wall, else "low"), and dropped, the door automatic again, when it slides or the entrance moves
  along its wall (AP60, H150); an automatic door carries no details) with the server's answer to it
  (`subedit.carried_plan` and `edits.malformed` on the apartment's new brief). The doors of F3-06 (sx -1) are hinged at
  their other end and its entrance opens out, and the doors of F1-01 (sy -1) open into the room they are reached from
  (H083), so the details go through mirrored frames. (Rebuild R4: T2-core option 0 has no apartment of frame sy -1 on a
  wall along x, so the row is taken by F2-07 of frame sx -1 and the frame sy -1 is moved in case 7.)

Checked here: the file is current; the page compiles every move to the golden take and carries the plans as made by
hand; the server takes every carried plan; at every limit of the page the server never says an apartment would fall
into parts, vanish or enclose another; the movable segments are exactly the walls the units share, the fixed ones the
rest of their outlines.
"""
from __future__ import annotations

import json
import math
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
from canvas_fixture import plan_rich   # noqa: E402
from editor_fixture import _js, plan_dense   # noqa: E402
from jobs_project import EXPORT, t2core, plan_of   # noqa: E402

from stc import config   # noqa: E402

STUDIO = config.library_root() / ".." / "apps" / "studio" / "web"
OUT = STUDIO / "tests" / "fixtures" / "editor" / "floor.json"
CLI = "tests/editor/floor_cli.ts"
G = 0.625
RICH = ("F1-01", "F1-02", "F2-02", "F3-03", "F3-06")
# the apartment without a design (rebuild R4: on T2-core every apartment of floors 1 and 2 takes part in a case with its
# design; F3-01 is the one whose columns case 4 and case 9 take)
NONE = ("F3-01",)
# The architect's furniture on F3-06 (frame sx -1; plan metres; in the living room)
PIECE = {"name": "Table", "lines": [{"closed": True, "points": [[2.5, 8.0], [3.6, 8.0], [3.6, 8.7], [2.5, 8.7]]}]}
# the door details (AP30) the architect turned, in plan terms: per apartment, for its doors and for its entrance; F3-06 has the
# frame sx -1 and F1-01 the frame sy -1 on T2-core option 0
DETAILS = {"F3-06": ({"hinge": "high"}, {"opens": "from"}), "F1-01": ({"opens": "from"}, {})}
FURNISHED = "F3-06"
DENSE_APT = "F1-05"


def mv(floor, grower, shrinker, wall, k, part=False):
    return {"op": "move", "floor": floor, "grower": grower, "shrinker": shrinker, "wall": dict(zip(("axis", "line", "from", "to"), wall)), "k": k, "part": part}


# the walls (axis, line, from, to in grid units) are T2-core option 0's segments between the two apartments named
CASES = [
    ("F2-05 takes a column of F2-06", [mv(1, "F2-05", "F2-06", ("v", 15, -16, -4), 1)]),
    ("F2-06 takes two columns of F2-05", [mv(1, "F2-06", "F2-05", ("v", 15, -16, -4), -2)]),
    ("F2-07 (sx -1) takes a row of F2-06", [mv(1, "F2-07", "F2-06", ("h", -4, 19, 29), -1)]),
    ("F3-02 takes two columns of F3-01, which has no design", [mv(2, "F3-02", "F3-01", ("v", -17, -16, -4), -2)]),
    ("F3-06 (sx -1, with the architect's furniture) takes a column of F3-05", [mv(2, "F3-06", "F3-05", ("v", 22, -16, -4), -1)]),
    ("a split, then F3-03 takes two columns of F3-02 below it", [{"op": "split", "floor": 2, "wall": {"axis": "v", "line": -9, "from": -16, "to": -4}, "at": -10},
                                                                 mv(2, "F3-03", "F3-02", ("v", -9, -16, -10), -2, part=True)]),
    ("F1-01 (sy -1) takes two columns of F1-02", [mv(0, "F1-01", "F1-02", ("v", -14, -16, -4), 2)]),
    ("F1-05 (the dense plan) takes three columns of F1-04", [mv(0, "F1-05", "F1-04", ("v", 7, -16, -4), -3)]),
    ("two walls moved, the first moved back", [mv(2, "F3-03", "F3-02", ("v", -9, -16, -4), -1), mv(2, "F3-02", "F3-01", ("v", -17, -16, -4), -1),
                                               mv(2, "F3-02", "F3-03", ("v", -10, -16, -4), 1)]),
    ("a type, an entrance and a move the server refuses", [{"op": "type", "apartment": "F2-05", "type": "2r"},
                                                           {"op": "entrance", "apartment": "F2-05", "at": [[7.5, -2.5], [8.75, -2.5]]},
                                                           mv(0, "F1-02", "F1-03", ("h", -4, -9, -8), 9)]),
]


# ------------------------------------------------------------------------------------------------ the inputs --

def export_doc() -> dict:
    d = json.loads(EXPORT.read_text(encoding="utf-8"))
    return dict(d, options=[d["options"][0]], plans=[], current=None)


def plan_for(apt: str, b: dict) -> dict:
    if apt == DENSE_APT:
        return plan_dense(b)
    if apt in RICH:
        p = plan_rich(b)
        if apt == FURNISHED:
            p["furniture"] = {"format": "stc-plan-furniture@1", "rooms": {"l": [PIECE]}}
    else:
        p = plan_of(b, "A")
    if apt in DETAILS:
        door, entrance = DETAILS[apt]
        p["doors"] = [dict(d, **(entrance if d["from"] == "entrance" else door)) for d in p["doors"]]
    return p


def inputs() -> dict:
    from stc.floorplan import furniture as FU
    from stc_studio import edits as ED
    d = t2core()
    designs = {}
    for a in d["apartments"]:
        if a["id"] in NONE:
            continue
        b = d["briefs"][a["id"]]
        p = plan_for(a["id"], b)
        assert ED.malformed(b, p) == [], (a["id"], ED.malformed(b, p))
        if "furniture" in p:
            assert FU.room_of(PIECE, p) == "l"
        designs[a["id"]] = {"id": f"J1/{a['id']}/A", "plan": _js(p), "brief": _js(ED.brief_view(b))}
    src = {"floors": [{"floor": fl["floor"], "units": fl["units"]} for fl in d["subdivision"]["floors"]],
           "apartments": [{"id": a["id"], "floor": a["floor"], "unitId": a["unitId"]} for a in d["apartments"]], "designs": designs}
    return {"t2core": d, "source": src}


def page_run(source: dict, cases: list) -> dict:
    """The page's floor model on the source and the cases' steps (floor_cli.ts through node)."""
    node = shutil.which("node")
    if not node:
        raise RuntimeError("node is needed to run the page's floor model (apps/studio/web/tests/editor/floor_cli.ts)")
    r = subprocess.run([node, "--import", "./tests/setup/dedupe.mjs", "--import", "tsx", CLI], cwd=STUDIO, input=json.dumps({"source": source, "cases": cases}), capture_output=True,
                       text=True, encoding="utf-8", timeout=300)
    if r.returncode != 0:
        raise RuntimeError(f"floor_cli.ts failed ({r.returncode}): {r.stderr[-2000:]}")
    return json.loads(r.stdout)


# ------------------------------------------------------------------------------- geometry, independent of the page --

def _poly(u: dict):
    from shapely.geometry import Polygon
    return Polygon([(q["x"], q["y"]) for q in u["rings"][0]])


def ring_cells(u: dict) -> list:
    """The world cells whose centre lies inside the unit's ring (shapely)."""
    from shapely.geometry import Point
    P = _poly(u)
    x0, y0, x1, y1 = P.bounds
    return sorted([i, j] for i in range(math.floor(x0 / G) - 1, math.ceil(x1 / G) + 1)
                  for j in range(math.floor(y0 / G) - 1, math.ceil(y1 / G) + 1) if P.contains(Point((i + 0.5) * G, (j + 0.5) * G)))


def _piece(axis, line, at):
    from shapely.geometry import LineString
    return LineString([(line * G, at * G), (line * G, (at + 1) * G)]) if axis == "v" else LineString([(at * G, line * G), ((at + 1) * G, line * G)])


def take_of(sub: dict, apts: dict, step: dict) -> dict:
    """The take of a move found from the geometry alone: the wall lies on both units' outlines, is the whole straight run
    they share (unless it is a part after a split), and the band's cells lie inside the shrinking unit."""
    from shapely.geometry import box
    f, w, k = step["floor"], step["wall"], step["k"]
    units = {u["id"]: u for fl in sub["floors"] if fl["floor"] == f for u in fl["units"]}
    P, Q = _poly(units[apts[step["grower"]]]), _poly(units[apts[step["shrinker"]]])
    shared = P.boundary.intersection(Q.boundary).buffer(1e-6)
    ax, line = w["axis"], w["line"]
    assert all(_piece(ax, line, t).within(shared) for t in range(w["from"], w["to"])), ("the wall is shared", step)
    if not step["part"]:
        assert not _piece(ax, line, w["from"] - 1).within(shared) and not _piece(ax, line, w["to"]).within(shared), ("the whole run", step)
    lo, hi = (line, line + k) if k > 0 else (line + k, line)
    cells = sorted([c, r] if ax == "v" else [r, c] for r in range(w["from"], w["to"]) for c in range(lo, hi))
    for i, j in cells:
        assert Q.contains(box(i * G, j * G, (i + 1) * G, (j + 1) * G).buffer(-1e-6)), ("inside the shrinking unit", step, i, j)
    # the grower lies on the side the band is taken from
    gi, gj = (line - 1 if k > 0 else line, w["from"]) if ax == "v" else (w["from"], line - 1 if k > 0 else line)
    assert P.contains(box(gi * G, gj * G, (gi + 1) * G, (gj + 1) * G).buffer(-1e-6)), ("the grower beside the wall", step)
    return {"op": "take", "floor": f, "unit": apts[step["grower"]], "cells": cells}


# ----------------------------------------------------------------------------------- the carry, made by hand --

def world_plan(b: dict, plan: dict) -> dict:
    fr = b["extra"]["canonical_frame"]["value"]
    H = len(plan["grid"])
    cells = {}
    for r, row in enumerate(plan["grid"]):
        y = H - 1 - r
        for x, ch in enumerate(row):
            if ch not in "#.":
                cells[(math.floor(fr["sx"] * ((x + 0.5) * G + fr["ox"]) / G), math.floor(fr["sy"] * ((y + 0.5) * G + fr["oy"]) / G))] = ch
    det = world_details(fr, plan["doors"])
    doors = [{"room": d["room"], "from": d["from"], "at": [round(fr["sx"] * (d["at"][0] * G + fr["ox"]) / G * 2) / 2,
                                                         round(fr["sy"] * (d["at"][1] * G + fr["oy"]) / G * 2) / 2], **det[n]}
             for n, d in enumerate(plan["doors"])]
    from stc_studio import edits as ED
    ewall = []
    for st in b.get("entrance_wall") or []:
        sides = [(round(fr["sx"] * (x * G + fr["ox"]) / G * 2) / 2, round(fr["sy"] * (y * G + fr["oy"]) / G * 2) / 2) for x, y in ED._wall_sides(st)]
        ewall.append(sorted(sides))
    return {"cells": cells, "doors": doors, "legend": dict(plan["legend"]), "ewall": ewall}


def world_details(fr: dict, doors: list) -> list[dict]:
    """The direction set by hand (AP30, AP60) of every door entry of a plan in world terms: each door's own (its entry at
    the plan's low end counting; set by hand when it holds `hinge` or `opens`), both details written, the hinge turned
    to the other end where the frame mirrors the axis the door runs along (`sy` -1 for a door in a vertical wall, `sx`
    -1 in a horizontal one); an automatic door none."""
    out = [{} for _ in doors]
    for g in _groups(doors):
        first = doors[g["idx"][0]]
        if first.get("hinge") not in ("low", "high") and first.get("opens") not in ("room", "from"):
            continue
        high = (first.get("hinge") == "high") != ((fr["sy"] if g["vert"] else fr["sx"]) < 0)
        det = {"hinge": "high" if high else "low", "opens": "from" if first.get("opens") == "from" else "room"}
        for n in g["idx"]:
            out[n] = det
    return out


def _details(d: dict) -> dict:
    """A door entry's direction set by hand (both details), or nothing (automatic)."""
    return {k: d[k] for k in ("hinge", "opens") if k in d}


def _plain(d: dict) -> dict:
    """A door entry without a direction set by hand (AP60: automatic)."""
    return {k: v for k, v in d.items() if k not in ("hinge", "opens")}


def _side_cells(at):
    """The two world cells beside a side midpoint in world grid units."""
    u, v = at
    if float(u).is_integer():
        return (int(u) - 1, math.floor(v)), (int(u), math.floor(v))
    return (math.floor(u), int(v) - 1), (math.floor(u), int(v))


def _groups(doors: list) -> list:
    """Door groups as the page reads them: consecutive sides on one line with the same two rooms, in the order of the
    doors' first appearance by (room, from, line)."""
    keys, out = {}, []
    for n, d in enumerate(doors):
        vert = float(d["at"][0]).is_integer()
        key = (d["room"], d["from"], vert, d["at"][0] if vert else d["at"][1])
        keys.setdefault(key, []).append((d["at"][1] if vert else d["at"][0], n))
    for key, items in keys.items():
        cur, last = None, None
        for pos, n in sorted(items):
            if cur is None or abs(pos - last - 1) > 1e-9:
                cur = {"room": key[0], "from": key[1], "vert": key[2], "idx": []}
                out.append(cur)
            cur["idx"].append(n)
            last = pos
    return out


def _inside(m: dict, side) -> str | None:
    """The room inside a side of the apartment's outline (the one of its two cells in the plan), as the page reads it."""
    a, b = (m.get(c) for c in _side_cells(side))
    if a and not b:
        return a
    if b and not a:
        return b
    return a or None


def settle(before: dict, m: dict, doors: list, ewall: list) -> tuple[list, str]:
    """Doors after the cells changed from `before` to `m`: an interior door whose sides no longer lie between its two
    rooms slides along its line to the nearest place where they do and no other door is (the lower place first), else
    it is dropped; the entrance, when the rooms inside its sides are no longer one room (they were), moves to the
    nearest place of as many consecutive sides of its entrance wall (`ewall`, world sides) with one room inside; so does
    an entrance a side of which now lies outside the apartment; with no place of its width it takes 2 sides, with none
    at all it stays ("stuck"). A door that stays keeps a direction set by hand (AP30); a door that slides, and the entrance
    moved, are automatic again (AP60). Returns the doors and what the entrance did."""
    taken = {tuple(d["at"]) for d in doors}
    at = [list(d["at"]) for d in doors]
    drop = set()
    slid = set()
    entrance = "kept"

    def holds(sides, a, b):
        return all({m.get(c) for c in _side_cells(s)} == {a, b} for s in sides)
    for g in _groups(doors):
        sides = [tuple(at[n]) for n in g["idx"]]
        if g["from"] == "entrance":
            continue
        if holds(sides, g["room"], g["from"]):
            continue
        for s in sides:
            taken.discard(s)
        new = None
        for dd in range(1, 80):
            for s in (-dd, dd):
                cand = [(x, y + s) if g["vert"] else (x + s, y) for x, y in sides]
                if not any(c in taken for c in cand) and holds(cand, g["room"], g["from"]):
                    new = cand
                    break
            if new:
                break
        if new is None:
            drop.update(g["idx"])
            continue
        for n, c in zip(g["idx"], new):
            at[n] = list(c)
            taken.add(c)
            slid.add(n)
    out = [dict(_plain(d) if n in slid else d, at=at[n]) for n, d in enumerate(doors) if n not in drop]
    ent = [d for d in out if d["from"] == "entrance"]
    if not ent:
        return out, entrance
    rooms = [_inside(m, tuple(d["at"])) for d in ent]
    was = [_inside(before, tuple(d["at"])) for d in ent]
    if len(set(rooms)) == 1 and None not in rooms:
        return [dict(d, room=rooms[0]) if d["from"] == "entrance" else d for d in out], entrance
    best = None
    if (len(set(was)) == 1 and None not in was) or None in rooms:
        n = len(ent)
        mid = ((ent[0]["at"][0] + ent[-1]["at"][0]) / 2, (ent[0]["at"][1] + ent[-1]["at"][1]) / 2)
        for width in ([n, 2] if n > 2 else [n]):
            for sides in ewall:
                for k in range(len(sides) - width + 1):
                    part = sides[k:k + width]
                    rs = {_inside(m, q) for q in part}
                    if len(rs) != 1 or None in rs:
                        continue
                    c = ((part[0][0] + part[-1][0]) / 2, (part[0][1] + part[-1][1]) / 2)
                    dist = math.hypot(c[0] - mid[0], c[1] - mid[1])
                    if best is None or dist < best[0] - 1e-9:
                        best = (dist, part, next(iter(rs)))
            if best:
                break
    if best:
        return [d for d in out if d["from"] != "entrance"] + [{"room": best[2], "from": "entrance", "at": list(q)} for q in best[1]], "moved"
    out = [dict(d, room=_inside(m, tuple(d["at"])) or d["room"]) if d["from"] == "entrance" else d for d in out]
    return out, "stuck" if (len(set(was)) == 1 and None not in was) or None in rooms else "kept"


def carry_by_hand(d: dict, source: dict, steps: list, refused: set) -> tuple[dict, list, list]:
    """The carry of the case after its moves (the refused ops left out), made from the plans and the moves alone, and
    the apartments whose entrance found no place inside one room (it stays; the check reports it) and those whose
    entrance moved."""
    from stc.floorplan import furniture as FU
    apts = {a["id"]: a for a in d["apartments"]}
    plans = {a: world_plan(d["briefs"][a], x["plan"]) for a, x in source["designs"].items()}
    owner = {}
    for a, x in apts.items():
        fl = next(f for f in d["subdivision"]["floors"] if f["floor"] == x["floor"])
        u = next(u for u in fl["units"] if u["id"] == x["unitId"])
        for i, j in ring_cells(u):
            owner[(x["floor"], i, j)] = a
    start = dict(owner)
    stuck, moved = {}, {}
    n_op = -1
    for st in steps:
        if st["op"] in ("type", "entrance"):
            n_op += 1
            continue
        if st["op"] != "move":
            continue
        n_op += 1
        if n_op in refused:
            continue
        w, k, f = st["wall"], st["k"], st["floor"]
        g, s = st["grower"], st["shrinker"]
        lo, hi = (w["line"], w["line"] + k) if k > 0 else (w["line"] + k, w["line"])
        before = {a: dict(plans[a]["cells"]) for a in (g, s) if a in plans}
        for r in range(w["from"], w["to"]):
            src = (w["line"] - 1 if k > 0 else w["line"], r) if w["axis"] == "v" else (r, w["line"] - 1 if k > 0 else w["line"])
            for c in range(lo, hi):
                cell = (c, r) if w["axis"] == "v" else (r, c)
                assert owner[(f,) + cell] == s
                owner[(f,) + cell] = g
                if s in plans:
                    del plans[s]["cells"][cell]
                if g in plans:
                    plans[g]["cells"][cell] = plans[g]["cells"][src]
        for a in (g, s):
            if a in plans:
                plans[a]["doors"], how = settle(before[a], plans[a]["cells"], plans[a]["doors"], plans[a]["ewall"])
                stuck[a] = how == "stuck"
                moved[a] = moved.get(a, False) or how == "moved"
    out = {}
    for a in sorted(plans):
        mine = {k for k, v in owner.items() if v == a}
        if mine == {k for k, v in start.items() if v == a}:
            continue
        p = plans[a]
        present = set(p["cells"].values())
        c = {"from": source["designs"][a]["id"], "legend": {k: v for k, v in p["legend"].items() if k in present},
             "cells": [[i, j, ch] for (i, j), ch in sorted(p["cells"].items())],
             "doors": [{"room": x["room"], "from": x["from"], "at": [round(x["at"][0] * G, 4), round(x["at"][1] * G, 4)], **_details(x)} for x in p["doors"]]}
        fu = source["designs"][a]["plan"].get("furniture")
        if fu:
            c["furniture"] = {"format": fu["format"], "rooms": {ch: FU.to_world(d["briefs"][a], pcs) for ch, pcs in fu["rooms"].items() if ch in present}}
        out[a] = c
    return out, sorted(a for a, v in stuck.items() if v), sorted(a for a, v in moved.items() if v)


# ------------------------------------------------------------------------------------------------- the file --

def build() -> dict:
    """The fixture, and the page's own answers on it (for the checks here)."""
    from stc.floorplan.apartment_briefs import apartment_briefs
    from stc_studio import edits as ED
    from stc_studio import subedit as SE
    inp = inputs()
    d, source = inp["t2core"], inp["source"]
    sub, doc = d["subdivision"], export_doc()
    apts = {a["id"]: a["unitId"] for a in d["apartments"]}
    idmap = {f"{a['floor']}/{a['unitId']}": a["id"] for a in d["apartments"]}
    page_steps = []
    for _, steps in CASES:
        ps = []
        for st in steps:
            if st["op"] == "move":
                ps.append({"op": "move", "floor": st["floor"], "wall": st["wall"], "k": st["k"]})
            else:
                ps.append(st)
        page_steps.append(ps)
    page = page_run(source, [{"id": cid, "steps": ps} for (cid, _), ps in zip(CASES, page_steps)])
    # the segments with their limits, and the server's answer to the band at each limit
    segs = {}
    for f, rows in page["segments"].items():
        out = []
        for s in rows:
            row = dict(s)
            if s["movable"]:
                for key, sign in (("plus", 1), ("minus", -1)):
                    lim = s[key]
                    if lim["k"] == 0:
                        row[key] = dict(lim, server=None)
                        continue
                    grower = s["low"] if sign > 0 else s["high"]
                    w = s["wall"]
                    lo, hi = (w["line"], w["line"] + sign * lim["k"]) if sign > 0 else (w["line"] - lim["k"], w["line"])
                    cells = sorted([c, r] if w["axis"] == "v" else [r, c] for r in range(w["from"], w["to"]) for c in range(lo, hi))
                    r = SE.apply(sub, doc, [{"op": "take", "floor": int(f), "unit": apts[grower], "cells": cells}])
                    row[key] = dict(lim, server=[p["why"] for p in r["problems"]])
            out.append(row)
        segs[f] = out
    # the cases
    cases = []
    for (cid, steps), ps, got in zip(CASES, page_steps, page["cases"]):
        ops = []
        for st in steps:
            if st["op"] == "move":
                cur = SE.apply(sub, doc, ops)["sub"]
                ops.append(take_of(cur, apts, st))
            elif st["op"] == "type":
                a = next(x for x in d["apartments"] if x["id"] == st["apartment"])
                ops.append({"op": "type", "floor": a["floor"], "unit": a["unitId"], "type": st["type"]})
            elif st["op"] == "entrance":
                a = next(x for x in d["apartments"] if x["id"] == st["apartment"])
                ops.append({"op": "entrance", "floor": a["floor"], "unit": a["unitId"], "at": st["at"]})
        r = SE.apply(sub, doc, ops)
        refused = set(r["refused"])
        floors = sorted({st["floor"] for st in steps if "floor" in st} | {a["floor"] for a in d["apartments"] if a["id"] in {st.get("apartment") for st in steps}})
        rings = {str(f): [{"id": u["id"], "rings": u["rings"]} for fl in r["sub"]["floors"] if fl["floor"] == f for u in fl["units"]] for f in floors}
        cells = {idmap[f"{f}/{u['id']}"]: ring_cells(u) for f in floors for u in rings[str(f)]}
        carry, stuck, moved = carry_by_hand(d, source, steps, refused)
        briefs = apartment_briefs(r["doc"], idmap, "floor-test")["briefs"]
        server = {}
        for a, c in carry.items():
            plan, why = SE.carried_plan(briefs[a], c)
            wall = {tuple(float(v) for v in q) for st in briefs[a].get("entrance_wall") or [] for q in ED._wall_sides(st)}
            ent = [tuple(float(v) for v in x["at"]) for x in (plan or {}).get("doors") or [] if x["from"] == "entrance"]
            server[a] = {"why": why, "malformed": ED.malformed(briefs[a], plan) if plan is not None else None,
                         "entrance_on_its_wall": bool(ent) and all(q in wall for q in ent)}
        cases.append({"id": cid, "steps": ps, "take": ops, "problems": r["problems"], "notes": r["notes"], "rings": rings, "cells": cells,
                      "carry": carry, "stuck": stuck, "moved": moved, "server": server, "page": got})
    doc_out = {"what": "the floor model (EDITOR.md 2.8) on T2-core option 0 (stc/tests/fixtures/T2-core/export.json, read only) with the fakes' "
                       "designs: the page's segments and limits with the server's answer at each limit, and chosen steps with the take "
                       "found from the geometry, the rings subedit.apply makes, and the carry made by hand with the server's answer; "
                       "written by tests/integration/test_studio_editor_floor.py",
               "source": source, "segments": segs, "cases": cases}
    return _js(doc_out)


def _text(doc: dict) -> str:
    """The file: one line per input part, per floor's segment and per case, so a change shows where it is."""
    dj = lambda v: json.dumps(v, ensure_ascii=False)   # noqa: E731
    src = doc["source"]
    L = ["{" + f'"what": {dj(doc["what"])},', ' "source": {', f'  "apartments": {dj(src["apartments"])},', '  "floors": [']
    L += [f"   {dj(f)}" + ("," if n < len(src["floors"]) - 1 else "") for n, f in enumerate(src["floors"])]
    L += ["  ],", '  "designs": {']
    ds = list(src["designs"].items())
    L += [f"   {dj(a)}: {dj(x)}" + ("," if n < len(ds) - 1 else "") for n, (a, x) in enumerate(ds)]
    L += ["  }", " },", ' "segments": {']
    fs = list(doc["segments"].items())
    for n, (f, rows) in enumerate(fs):
        L.append(f"  {dj(f)}: [")
        L += [f"   {dj(s)}" + ("," if m < len(rows) - 1 else "") for m, s in enumerate(rows)]
        L.append("  ]" + ("," if n < len(fs) - 1 else ""))
    L += [" },", ' "cases": [']
    cs = [{k: v for k, v in c.items() if k != "page"} for c in doc["cases"]]
    L += [f"  {dj(c)}" + ("," if n < len(cs) - 1 else "") for n, c in enumerate(cs)]
    L += [" ]", "}"]
    return "\n".join(L) + "\n"


@pytest.fixture(scope="module")
def made():
    if not shutil.which("node") or not any((d / "node_modules" / "tsx").is_dir() for d in (STUDIO, STUDIO / ".." / ".." / "..")):
        pytest.skip("node and the page's packages (npm install) are needed to run the page's floor model")
    return build()


def write() -> Path:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(_text(build()).encode("utf-8"))
    return OUT


# ------------------------------------------------------------------------------------------------- the tests --

def test_the_golden_file_of_the_page_is_current(made):
    """Written when missing (the page's floor.test.ts reads it); else it equals what the server and the page make now."""
    text = _text(made)
    if not OUT.is_file():
        OUT.parent.mkdir(parents=True, exist_ok=True)
        OUT.write_bytes(text.encode("utf-8"))
    assert OUT.read_bytes().decode("utf-8") == text, "floor.json differs: write it with test_studio_editor_floor.write()"


def test_the_page_compiles_every_move_to_the_take_found_from_the_geometry(made):
    n = 0
    for c in made["cases"]:
        page = c["page"]
        assert [o["refused"] for o in page["outcomes"]] == [None] * len(c["steps"]), (c["id"], page["outcomes"])
        assert len(page["ops"]) == len(c["take"]), c["id"]
        for got, want in zip(page["ops"], c["take"]):
            if want["op"] == "take":
                n += 1
                assert dict(got, cells=sorted(got["cells"])) == want, c["id"]
            else:
                assert got == want, c["id"]
    assert n == 12


def test_the_server_refuses_only_the_move_the_page_cannot_judge(made):
    """The page knows the rooms, not the core: a band that leaves F1-03 no wall to the core is the server's to refuse."""
    for c in made["cases"]:
        if c["id"].startswith("a type, an entrance"):
            assert [p["op"] for p in c["problems"]] == [2], c["problems"]
            assert c["problems"][0]["why"] == "F1-03 would have no wall of 2 cells to the core or a corridor left; it needs one for its entrance"
        else:
            assert c["problems"] == [], (c["id"], c["problems"])


def test_the_page_carries_the_plans_as_made_by_hand_and_the_server_takes_them(made):
    carried = set()
    for c in made["cases"]:
        page = c["page"]
        refused = {p["op"] for p in c["problems"]}
        if not refused:
            assert page["carry"] == c["carry"], c["id"]
            assert page["not_carried"] == [], (c["id"], page["not_carried"])
        for a, s in c["server"].items():
            assert (s["why"], s["malformed"]) == (None, []), (c["id"], a, s)
            # the plan's entrance lies on its new entrance wall, except where the band took the cells inside it and
            # its wall has no place left for it (it stays; the page says so and the check reports it)
            assert s["entrance_on_its_wall"] is (a not in c["stuck"]), (c["id"], a, s)
            moved_in = [n for o in page["outcomes"] for n in o["notes"] if n.startswith(f"{a}: the entrance moved along the entrance wall")]
            assert bool(moved_in) is (a in c["moved"]), (c["id"], a, moved_in)
            carried.add(a)
        for a in c["stuck"]:
            words = f"{a}: the entrance now lies partly outside the apartment"
            assert any(n.startswith(words) for o in page["outcomes"] for n in o["notes"]), (c["id"], page["outcomes"])
    assert carried >= {"F2-05", "F2-06", "F2-07", "F3-02", "F3-06", "F3-05", "F3-03", "F1-01", "F1-02", "F1-04", "F1-05"}, carried
    by = {c["id"]: c for c in made["cases"]}
    assert sorted(by["F3-02 takes two columns of F3-01, which has no design"]["carry"]) == ["F3-02"], "F3-01 has no design to carry"
    assert sorted(by["two walls moved, the first moved back"]["carry"]) == ["F3-02"], "F3-03 is as it was"
    assert by["F3-06 (sx -1, with the architect's furniture) takes a column of F3-05"]["carry"]["F3-06"]["furniture"]["rooms"]["l"][0]["name"] == "Table"


def test_the_moved_column_is_the_carry_tests_column(made):
    """Case 1 is test_studio_carry's COLUMN (F2-05 takes the west column of F2-06) with the same fake designs: the
    band is that column, F2-05's rooms grow into it row by row, F2-06 keeps its rooms on the rest, every door of both
    lies between its two rooms."""
    c = next(x for x in made["cases"] if x["id"] == "F2-05 takes a column of F2-06")
    column = [[15, j] for j in range(-16, -4)]
    assert c["take"] == [{"op": "take", "floor": 1, "unit": "f1-240", "cells": column}]
    m3 = {(i, j): ch for i, j, ch in c["carry"]["F2-05"]["cells"]}
    m4 = {(i, j): ch for i, j, ch in c["carry"]["F2-06"]["cells"]}
    assert all(m3[(15, j)] == m3[(14, j)] for j in range(-16, -4)) and not any((15, j) in m4 for j in range(-16, -4))
    for m, doors in ((m3, c["carry"]["F2-05"]["doors"]), (m4, c["carry"]["F2-06"]["doors"])):
        for x in doors:
            a, b = _side_cells((x["at"][0] / G, x["at"][1] / G))
            got = {m.get(a), m.get(b)}
            assert (x["room"] in got and None in got) if x["from"] == "entrance" else got == {x["room"], x["from"]}, x


def test_at_every_limit_of_the_page_no_apartment_would_fall_into_parts_vanish_or_enclose(made):
    n = 0
    for f, rows in made["segments"].items():
        for s in rows:
            if not s["movable"]:
                assert s["kind"] == "fixed" and s["plus"] is None
                continue
            assert s["kind"] == "apartment"
            for key in ("plus", "minus"):
                lim = s[key]
                assert lim["why"] in ("narrow", "parts"), lim
                for why in lim["server"] or []:
                    n += 1
                    assert "no wall of 2 cells to the core" in why, (f, s["wall"], key, why)
    assert n > 0, "some limits are the server's to refuse (the wall to the core)"


def test_the_movable_segments_are_the_walls_the_units_share(made):
    """On every floor the movable segments cover exactly the boundary two units share, and each lies between those two
    units; the fixed segments are the rest of the units' outlines."""
    from shapely.geometry import LineString
    from shapely.ops import unary_union
    d = t2core()
    name = {(a["floor"], a["unitId"]): a["id"] for a in d["apartments"]}
    for fl in d["subdivision"]["floors"]:
        polys = {name[(fl["floor"], u["id"])]: _poly(u) for u in fl["units"]}
        rows = made["segments"][str(fl["floor"])]

        def line(w):
            a, b = (w["line"] * G, w["from"] * G), (w["line"] * G, w["to"] * G)
            return LineString([a, b] if w["axis"] == "v" else [(a[1], a[0]), (b[1], b[0])])
        movable = unary_union([line(s["wall"]) for s in rows if s["movable"]])
        shared = unary_union([polys[a].boundary.intersection(polys[b].boundary) for a in polys for b in polys if a < b])
        shared = unary_union([g for g in getattr(shared, "geoms", [shared]) if g.length > 1e-9])
        assert abs(movable.length - shared.length) < 1e-6 and movable.symmetric_difference(shared).length < 1e-6, fl["floor"]
        for s in rows:
            if s["movable"]:
                L = line(s["wall"])
                assert L.within(polys[s["low"]].boundary.buffer(1e-6)) and L.within(polys[s["high"]].boundary.buffer(1e-6)), s
        # the fixed walls: the rest of the outlines of the units' cells (an edge off the grid, as the old test building's
        # F1-04 had at y = -1 m, lies on its cells' outline, there at y = -1.25 m)
        from shapely.geometry import box
        cells = unary_union([unary_union([box(i * G, j * G, (i + 1) * G, (j + 1) * G) for i, j in ring_cells(u)]).boundary for u in fl["units"]])
        walls = unary_union([line(s["wall"]) for s in rows])
        assert walls.symmetric_difference(cells).length < 1e-6, fl["floor"]
        assert all(not s["movable"] for s in rows if not line(s["wall"]).within(shared.buffer(1e-6)))
