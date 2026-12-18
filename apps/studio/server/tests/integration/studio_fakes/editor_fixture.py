"""The golden file of the plan editor's model (EDITOR.md section 7, P1, handover H071;
apps/studio/web/tests/editor/plan.test.ts): plans on briefs of option 0 of the neutral test building T2-core
(stc/tests/fixtures/T2-core/export.json, read only) as the server's `edit_open` gives them to the page (`edits.brief_view`), the editor's own steps on each (run by the page's code,
`apps/studio/web/tests/editor/steps_cli.ts`, through node), and the server's `edits.malformed` answer for every plan: the
plan itself, the plan after each step, and plans broken on purpose. The page's `planProblems` must equal each answer,
and the editor's steps must never give a plan the server refuses.

- the plans of `edit_fixture.py` on the apartments `edit_fixture.picks` finds by property (`mx` and `my` with mirrored
  frames sx -1 and sy -1 and cells outside the outline, the start plan of `three`, whose entrance wall has three
  stretches; F2-01, F1-01 and F2-07 on T2-core), F1-06 with a room around a hole and a WC of two cells touching at a
  corner, the fake plan of `top` (F3-02 on T2-core), and of the fakes' project (`jobs_project.plan_of` on F2-02 and F1-06,
  `canvas_fixture.plan_rich` on `mx2`, the second largest apartment of frame sx -1, F3-06 on T2-core);
- a dense plan like J4's F1-07 of the old test building on the outline of `DENSE` (a rectangle of 12 rows and at least
  19 columns: a corridor with six doors, a bathroom, a WC of two cells wide, two bedrooms, a children's room, a living
  room with an open kitchen).

`build()` makes it (node and the page's packages needed); `tests/integration/test_studio_editor_fixture.py` writes
it when it is missing and otherwise checks the file equals what the server and the page make now.
"""
from __future__ import annotations

import json
import shutil
import subprocess

from stc import config

from canvas_fixture import plan_rich
from edit_fixture import picks, plan_holes
from jobs_project import t2core, plan_of

STUDIO = config.library_root() / ".." / "apps" / "studio" / "web"
OUT = STUDIO / "tests" / "fixtures" / "editor"
CLI = "tests/editor/steps_cli.ts"

# the same script on every plan: each item becomes a concrete step on the state it meets (steps_cli.ts)
SCRIPT = [
    {"op": "move", "pick": 0, "k": "max"},
    {"op": "move", "pick": 1, "k": "min"},
    {"op": "split", "pick": 2},
    {"op": "move", "pick": "split", "k": "max"},
    {"op": "cut", "type": "WC"},
    {"op": "door_add", "pick": 0},
    {"op": "door_move", "pick": 0},
    {"op": "retype", "pick": 1, "type": "Open kitchen"},
    {"op": "entrance"},
    {"op": "piece_move"},
    {"op": "move", "pick": 3, "k": "min"},
    {"op": "remove_wall", "pick": 0},
    {"op": "delete_room", "pick": 0},
    # the door's direction (AP30, H080): a door hinged at its other end and opened to its other side, the entrance
    # opened out, then the entrance and that door moved (their details kept or dropped by the editor's rule)
    {"op": "door_hinge", "pick": 0},
    {"op": "door_opens", "pick": 0},
    {"op": "door_opens", "pick": "entrance"},
    {"op": "entrance"},
    {"op": "door_move", "pick": 0},
]


# the apartment of the dense plan (rebuild R4): on T2-core option 0 the rectangle of 22 x 12 cells F1-05, entered on its
# top row within the corridor's columns (`dense_fits` checks it); on the old test building it was a 19 x 12 rectangle
DENSE = "F1-05"


def dense_fits(b: dict) -> bool:
    """The outline is a full rectangle of at least 19 x 12 cells and every default entrance side lies on its top row
    within the corridor's columns of `plan_dense`."""
    rows = b["outline"]["rows"]
    H, W = len(rows), len(rows[0])
    ents = b.get("default_entrance") or []
    return (H == 12 and W >= 19 and all(set(r) == {"."} for r in rows) and bool(ents)
            and all(y == H and 0 < x < W - 19 + 4 for x, y in ents))


def plan_dense(b: dict) -> dict:
    """A plan as dense as J4's F1-07 (of the old test building) on a rectangle of 12 rows and at least 19 columns: rooms
    by rectangles (x0, x1, y0, y1 inclusive) on the 19 right-hand columns, the columns left of them (if any) added to the
    corridor and the open kitchen; the entrance on the default entrance into the corridor, doors of 2 sides from the
    corridor into every room but the open kitchen, which opens onto the living room."""
    rows = b["outline"]["rows"]
    H, W = len(rows), len(rows[0])
    dx = W - 19
    rects = [("h", 0, 3 + dx, 6, 11), ("h", 4, 14, 6, 7), ("t", 4, 7, 8, 11), ("w", 8, 9, 8, 11), ("c", 10, 14, 8, 11), ("d", 15, 18, 6, 11),
             ("o", 0, 3 + dx, 0, 5), ("l", 4, 11, 0, 5), ("b", 12, 18, 0, 5)]
    room = {}
    for ch, x0, x1, y0, y1 in rects:
        x0 = x0 if x0 == 0 else x0 + dx
        x1 = x1 if x1 == 3 + dx else x1 + dx
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                room[(x, y)] = ch
    grid = ["".join(room.get((x, H - 1 - r), "#") if rows[r][x] == "." else "#" for x in range(W)) for r in range(H)]
    doors = [{"room": "h", "from": "entrance", "at": list(s)} for s in b.get("default_entrance") or []]
    for ch, sides in (("t", [[5.5, 8], [6.5, 8]]), ("w", [[8.5, 8], [9.5, 8]]), ("c", [[11.5, 8], [12.5, 8]]), ("d", [[15, 6.5], [15, 7.5]]),
                      ("l", [[6.5, 6], [7.5, 6]]), ("b", [[12.5, 6], [13.5, 6]])):
        doors += [{"room": ch, "from": "h", "at": [x + dx, y]} for x, y in sides]
    legend = {"h": "Corridor", "l": "Living room", "o": "Open kitchen", "b": "Bedroom", "d": "Bedroom", "c": "Children", "t": "Bathroom", "w": "WC"}
    return {"shape_id": b["id"], "variant": "A", "concept": "editor fixture: a dense plan like J4's F1-07", "legend": legend, "grid": grid, "doors": doors}


def _js(v):
    """The value as the page's JSON carries it: a whole float written as an int (JSON.stringify writes 12.0 as 12)."""
    if isinstance(v, float) and v.is_integer():
        return int(v)
    if isinstance(v, list):
        return [_js(x) for x in v]
    if isinstance(v, dict):
        return {k: _js(x) for k, x in v.items()}
    return v


def plans(briefs: dict) -> list:
    from stc_studio import edits as ED
    pk = picks(briefs)
    mx, my, three, mx2, top = pk["mx"], pk["my"], pk["three"], pk["mx2"], pk["top"]
    # F1-06 and F2-02: full rectangles (14 x 10 and 13 x 12 cells on T2-core), as their plans need
    out = [(f"{mx} rich, sx -1", mx, plan_rich(briefs[mx])), (f"{my} rich, sy -1", my, plan_rich(briefs[my])),
           ("F1-06 holes", "F1-06", plan_holes(briefs["F1-06"])), (f"{top} fake A", top, plan_of(briefs[top], "A")),
           (f"{three} start", three, ED.start_plan(briefs[three])), ("F2-02 fake A", "F2-02", plan_of(briefs["F2-02"], "A")),
           ("F1-06 fake B", "F1-06", plan_of(briefs["F1-06"], "B")), (f"{mx2} rich, sx -1", mx2, plan_rich(briefs[mx2])),
           (f"{DENSE} dense", DENSE, plan_dense(briefs[DENSE]))]
    return [(cid, apt, _js(p)) for cid, apt, p in out]


def broken(plan: dict, rows: list, furniture: bool = False) -> list:
    """The plan broken on purpose in every way `malformed` names (and two zone types it accepts), a door's details
    (AP30) in every way `edits.door_detail_problems` names (and two forms it accepts); with `furniture` also the architect's
    furniture part in every way `edits.furniture_problems` names (and two forms it accepts)."""
    first = next(iter(plan["legend"]))
    H = len(plan["grid"])

    def cell(ch_new, want_hash=False):
        g = [list(r) for r in plan["grid"]]
        for k, r in enumerate(g):
            for x, c in enumerate(r):
                if (c == "#") == want_hash:
                    g[k][x] = ch_new
                    return ["".join(x) for x in g]
        return None

    out = []

    def add(name, **changes):
        p = dict(plan)
        for k, v in changes.items():
            if v is None:
                p.pop(k, None)
            else:
                p[k] = v
        out.append((name, p))

    add("a # added", grid=cell("#"))
    if any("#" in r for r in rows):
        add("a # removed", grid=cell(first, want_hash=True))
    add("a cell of no room", grid=cell("."))
    add("an unknown character", grid=cell("Z"))
    add("a legend key of two characters", legend=dict(plan["legend"], ab="Bedroom"))
    add("a legend key #", legend=dict(plan["legend"], **{"#": "Bedroom"}))
    add("an unknown type", legend=dict(plan["legend"], **{first: "Sauna"}))
    add("a type that is no string", legend=dict(plan["legend"], **{first: 5}))
    add("a ticked zone type", legend=dict(plan["legend"], **{first: "Loggia"}))
    add("a ticked zone type, other case", legend=dict(plan["legend"], **{first: "loggia"}))
    add("a door naming a missing room", doors=plan["doors"] + [{"room": "Q", "from": first, "at": [0.5, 1]}])
    add("a door off a cell side", doors=plan["doors"] + [{"room": first, "from": first, "at": [1.25, 2]}])
    add("an entrance written ?entrance", doors=plan["doors"] + [{"room": first, "from": "?entrance", "at": [0.5, H]}])
    add("doors not a list", doors={"a": 1})
    add("doors null", doors=[])
    out[-1][1]["doors"] = None
    add("a door without at", doors=plan["doors"] + [{"room": first, "from": first}])
    add("a door with text in at", doors=plan["doors"] + [{"room": first, "from": first, "at": ["1", 2.5], "note": "café"}])
    add("grid not a list", grid="abc")
    add("grid empty", grid=[])
    add("legend not an object", legend=[])
    add("a row too short", grid=[plan["grid"][0][:-1]] + plan["grid"][1:])
    add("polygon form", form="polygons_m", rooms=[])
    add("no room", grid=["".join("#" if c == "#" else "." for c in r) for r in plan["grid"]])
    add("several problems", grid=cell("Z"), legend=dict(plan["legend"], **{first: "Sauna", "xy": "WC"}))
    # a door's details (AP30; `edits.door_detail_problems`)
    doors = plan["doors"]
    add("door details well formed", doors=[dict(d, hinge="high", opens="from") for d in doors])
    add("door details null", doors=[dict(d, hinge=None, opens=None) for d in doors])
    add("a door hinged left", doors=[dict(d, hinge="left") if k == 0 else d for k, d in enumerate(doors)])
    add("a door opening out", doors=[dict(d, opens="out") if k == len(doors) - 1 else d for k, d in enumerate(doors)])
    add("door details of other types", doors=[dict(d, hinge=1, opens=True) if k == 0 else dict(d, hinge=["high"], opens={"to": "from"}) for k, d in enumerate(doors)])
    add("door details on a door naming a missing room", doors=doors + [{"room": "Q", "from": first, "at": [0.5, 1], "hinge": "HIGH", "opens": "Room"}])
    if not furniture:
        return out
    # The architect's furniture (EDITOR.md 1.5; `edits.furniture_problems`)
    piece = {"name": "Bed", "lines": [{"closed": True, "points": [[0.1, 0.1], [1.5, 0.1], [1.5, 2.1], [0.1, 2.1]]}, {"closed": False, "points": [[0.2, 0.3], [1.4, 0.3]]}]}
    fu = lambda rooms, fmt="stc-plan-furniture@1": {"format": fmt, "rooms": rooms}   # noqa: E731
    add("furniture well formed", furniture=fu({first: [piece, piece], plan_rooms(plan)[-1]: []}))
    add("furniture null", furniture=fu({}))
    out[-1][1]["furniture"] = None
    add("furniture of another format", furniture=fu({first: [piece]}, "stc-plan-furniture@2"))
    add("furniture not an object", furniture=[piece])
    add("furniture without rooms", furniture=fu([]))
    add("furniture of a room the legend lacks", furniture=fu({"Q": [piece]}))
    add("furniture of a room not a list", furniture=fu({first: {"0": piece}}))
    add("a piece without lines", furniture=fu({first: [{"name": "Bed", "lines": []}]}))
    add("a piece that is no object", furniture=fu({first: ["Bed"]}))
    add("a line of one point", furniture=fu({first: [{"name": "Bed", "lines": [{"closed": False, "points": [[0, 0]]}]}]}))
    add("a point of three numbers", furniture=fu({first: [{"name": "Bed", "lines": [{"closed": False, "points": [[0, 0, 0], [1, 1]]}]}]}))
    add("a point with text and one with true", furniture=fu({first: [{"name": "A", "lines": [{"points": [["a", 0], [1, 1]]}]},
                                                                   {"name": "B", "lines": [{"points": [[True, 0], [1, 1]]}]}]}))
    add("201 pieces", furniture=fu({first: [piece] * 201}))
    add("several furniture problems", furniture=fu({"Q": 5, first: [piece, {"lines": [{"points": [[0, 0]]}]}, {"lines": None}]}))
    return out


def plan_rooms(plan: dict) -> list:
    """The legend's rooms that have cells, in the legend's order."""
    cells = set("".join(plan["grid"]))
    return [ch for ch in plan["legend"] if ch in cells]


def _steps(cases: list) -> dict:
    node = shutil.which("node")
    if not node:
        raise RuntimeError("node is needed to run the page's editor steps (apps/studio/web/tests/editor/steps_cli.ts)")
    r = subprocess.run([node, "--import", "./tests/setup/dedupe.mjs", "--import", "tsx", CLI], cwd=STUDIO, input=json.dumps({"cases": cases}), capture_output=True, text=True,
                       encoding="utf-8", timeout=300)
    if r.returncode != 0:
        raise RuntimeError(f"steps_cli.ts failed ({r.returncode}): {r.stderr[-2000:]}")
    return {c["id"]: c for c in json.loads(r.stdout)["cases"]}


def build() -> dict:
    from stc.floorplan import zones as Z
    from stc_studio import edits as ED
    zl = Z.load(Z.master_path())
    zones = [z["title"] for z in ED.zones_view(zl)]
    briefs = t2core()["briefs"]
    items = plans(briefs)
    run = _steps([{"id": cid, "brief": ED.brief_view(briefs[apt]), "plan": p, "zones": zones, "script": SCRIPT} for cid, apt, p in items])
    cases = []
    for k, (cid, apt, p) in enumerate(items):
        b = briefs[apt]
        steps = []
        for s in run[cid]["steps"]:
            steps.append(dict(s, malformed=ED.malformed(b, s["plan"], zl) if s["plan"] is not None else None))
        case = {"id": cid, "apartment": apt, "brief": ED.brief_view(b), "plan": p, "malformed": ED.malformed(b, p, zl), "steps": steps}
        if k in (0, 4, 8):   # broken on purpose: a plan with cells outside the outline, a one-room start, the dense plan
            case["broken"] = [{"name": n, "plan": q, "malformed": ED.malformed(b, q, zl)} for n, q in broken(p, b["outline"]["rows"], furniture=k == 8)]
        cases.append(case)
    return {"what": "plans on briefs of T2-core option 0 (stc/tests/fixtures/T2-core/export.json, read only), the plan editor's steps on each (run by "
                    "apps/studio/web/tests/editor/steps_cli.ts) and the server's edits.malformed answer for every plan; written by "
                    "tests/integration/studio_fakes/editor_fixture.py",
            "zones": zones, "cases": cases}


def _text(doc: dict) -> str:
    """The file: one line per plan (a case's head, each step, each broken plan), so a change shows where it is."""
    d = lambda v: json.dumps(v, ensure_ascii=False)   # noqa: E731
    L = ["{" + f'"what": {d(doc["what"])},', f' "zones": {d(doc["zones"])},', ' "cases": [']
    for i, c in enumerate(doc["cases"]):
        head = ", ".join(f"{d(k)}: {d(v)}" for k, v in c.items() if k not in ("steps", "broken"))
        L.append("  {" + head + ",")
        parts = [k for k in ("steps", "broken") if k in c]
        for j, k in enumerate(parts):
            L.append(f'   {d(k)}: [')
            L += [f"    {d(x)}" + ("," if n < len(c[k]) - 1 else "") for n, x in enumerate(c[k])]
            L.append("   ]" + ("," if j < len(parts) - 1 else ""))
        L.append("  }" + ("," if i < len(doc["cases"]) - 1 else ""))
    L.append(" ]")
    L.append("}")
    return "\n".join(L) + "\n"


def texts() -> dict:
    return {"plans.json": _text(build())}


def write() -> list:
    OUT.mkdir(parents=True, exist_ok=True)
    out = []
    for name, text in texts().items():
        (OUT / name).write_bytes(text.encode("utf-8"))
        out.append(OUT / name)
    return out
