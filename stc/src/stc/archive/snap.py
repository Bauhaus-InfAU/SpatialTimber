"""Old designed point doors moved to the nearest valid 2-cell position (decision AR24, supersedes AR13).

A drawing with designed interior doors in the legacy point form (one door entry for a room, as E12's designers drew
them before 2026-10-13) gets a moved version: every such door is moved to the nearest valid 2-cell position, the form
DOOR version 2 tests (RD9, RD10): exactly 2 consecutive, collinear, grid-aligned cell sides of the straight wall the two
rooms share.

- **Candidates.** Every pair of consecutive sides on one grid line that both separate the door's room and the room it is
  entered from (`from`), in the drawing's stored frame (x to the right, y up, grid units, as the door entries).
- **Nearest.** By the Euclidean distance from the original door point (`at`) to the midpoint of the 2 sides (the grid
  vertex between them).
- **Tie-break** (deterministic, `SNAP_VERSION`): among positions at the same distance (up to 1e-9 grids), (1) the one
  farther from the nearer end of its straight wall (the door away from the corners), then (2) orientation (`h` before
  `v`), grid line and position along the line, smallest first, in the stored frame of the drawing (the canonical frame
  of its outline key, so the choice is a function of the drawing). The common tie is a door drawn at the midpoint of
  one cell side (between two grid vertices).
- **Not moved** (the door stays a point and is listed with its reason): the door's room or `from` is not a room of the
  drawing; the door enters an Open kitchen zone (R10: such a zone has no door; DOOR version 2 fails whatever the
  position); the two rooms share no straight wall of 2 or more consecutive cell sides.
- **Not touched.** Entrance entries (R12), doors already in the 2-cell form, and the four drawn drawings whose stored
  doors include doors E12's checker placed (legacy derivation `doors_by_checker`; their designer's drawing, the lineage
  parent, is moved instead). Inferred and app doors are never stored in a drawn drawing (completion adds them).
- **Imported drawings only** (decision AR31). A drawing made by `generate-interiors` (the protocol test of
  `stc.archive.doors_designed`) is never moved: it was drawn under the 2-cell door protocol, so a 1-cell door in it is a
  design failure (DOOR version 2, as in the designer's checker), not an old door form; `build` skips it and counts it.

The moved version is a new drawn drawing in the original's stored frame (same grid, legend, cell map, symmetries): each
moved door is two entries `{room, from, at: the side midpoint, origin: "designed", snapped_from: {drawing: <original
hash>, at: <original point, stored frame of the original>}, snapping: SNAP_VERSION}`; every other door entry as drawn.
Its hash `dz1s` = sha256("dz1s|" + outline key + "|" + original hash + "|" + serialisation incl. doors and their extra
fields) (`stc.archive.doors.relabel_ext`), a pure function of the original and the snapping; fields: the drawing fields,
`hash_version` `dz1s`, `doors_snapped_from` (the original hash) and `snapping` (`version`, `moved`, `unmovable`). A
drawing-level lineage line `doors_snapped` (child the moved hash, parent the original) links the two. The original
drawings, their placements and the frozen releases are not changed.

Completion (`complete_snapped`). The existing completion (`stc.archive.doors.complete`, E12's inference) reads a door
entry as a door point; it would read each entry of a 2-cell door as a door of its own, 0.5 grids from the wall end on a
wall of exactly 2 sides, and replace a valid door with an inferred one. It therefore runs on a proxy of the moved drawing
in which every 2-cell door is one entry at its midpoint (the point the measures read: `geom` D01 takes the mean of a
door's entries), and the completed drawing gets the 2 entries back before it is canonicalised and hashed (`dz1c`, as
every completion). `stc.archive.doors` is not changed, so the measure versions stay.
"""
from __future__ import annotations

import hashlib
import json
import math
from collections import Counter, defaultdict

from . import doors as D

SNAP_VERSION = "door-2cell-nearest@1"
HASH_VERSION = "dz1s"
LINEAGE_RELATION = "doors_snapped"
REASONS = {
    "unknown_room": "the door's room or the room it is entered from is not a room of the drawing",
    "open_kitchen": "the door enters an Open kitchen zone (R10: the zone has no door; DOOR version 2 fails whatever the position)",
    "no_2cell_wall": "the two rooms share no straight wall of 2 or more consecutive cell sides",
}
_AXIS = "_snap_axis"


def is_snapped(doc: dict) -> bool:
    return doc.get("hash_version") == HASH_VERSION


def snapped_hash(key: str, original_hash: str, ser: str) -> str:
    return hashlib.sha256(f"{HASH_VERSION}|{key}|{original_hash}|{ser}".encode("utf-8")).hexdigest()


def _owner(grid: list[str], H: int) -> dict:
    out = {}
    for r, row in enumerate(grid):
        for x, ch in enumerate(row):
            if ch != "#":
                out[(x, H - 1 - r)] = ch
    return out


def shared_sides(owner: dict) -> dict[tuple, set]:
    """{(a, b) sorted: {(orientation, line, pos)}} of the cell sides two rooms share (geom's G12 convention: a vertical
    side on line x = i + 1 at pos j, a horizontal side on line y = j + 1 at pos i)."""
    out = defaultdict(set)
    for (i, j), a in owner.items():
        for di, dj in ((1, 0), (0, 1)):
            b = owner.get((i + di, j + dj))
            if b is None or b == a:
                continue
            out[tuple(sorted((a, b)))].add(("v", i + 1, j) if di == 1 else ("h", j + 1, i))
    return out


def _run_of(sides: set, o: str, line: int, p: int) -> tuple[int, int]:
    """(first, last + 1) positions of the straight run of shared sides through (o, line, p)."""
    a = p
    while (o, line, a - 1) in sides:
        a -= 1
    b = p
    while (o, line, b + 1) in sides:
        b += 1
    return a, b + 1


def positions(sides: set) -> list[dict]:
    """Every 2-cell position on the shared sides: {o, line, p (first side), mid, at (the 2 side midpoints), end_margin}."""
    out = []
    for (o, line, p) in sorted(sides):
        if (o, line, p + 1) not in sides:
            continue
        a, b = _run_of(sides, o, line, p)
        margin = min(p - a, b - (p + 2))
        if o == "v":
            mid = (float(line), float(p + 1))
            ats = [[line, p + 0.5], [line, p + 1.5]]
        else:
            mid = (float(p + 1), float(line))
            ats = [[p + 0.5, line], [p + 1.5, line]]
        out.append({"o": o, "line": line, "p": p, "mid": mid, "at": [[D._num(x) for x in a2] for a2 in ats], "end_margin": margin})
    return out


def nearest(sides: set, at) -> dict | None:
    """The nearest 2-cell position to the point `at` (module docstring: distance, then the tie-break)."""
    x, y = float(at[0]), float(at[1])
    best = None
    for c in positions(sides):
        d = math.hypot(x - c["mid"][0], y - c["mid"][1])
        k = (round(d, 9), -c["end_margin"], c["o"], c["line"], c["p"])
        if best is None or k < best[0]:
            best = (k, dict(c, distance=round(d, 6)))
    if best is None:
        return None
    # report how many positions tied on distance (diagnostics)
    best[1]["tied"] = sum(1 for c in positions(sides) if round(math.hypot(x - c["mid"][0], y - c["mid"][1]), 9) == best[0][0])
    return best[1]


def point_doors(lay: dict) -> list[int]:
    """Indices of the designed interior doors in the legacy point form (one entry for its room, `from` and origin)."""
    groups = defaultdict(list)
    for k, e in enumerate(lay.get("doors") or []):
        if D.is_entrance(e) or e.get("origin", "designed") != "designed":
            continue
        groups[(e.get("room"), e.get("from"))].append(k)
    return sorted(ix[0] for ix in groups.values() if len(ix) == 1)


def snap_drawing(drawing: dict) -> dict:
    """The moved version of one drawn drawing. Returns {"doc": the moved drawing or None (no door moved), "moved": [...],
    "unmovable": [...], "skipped": reason or None}."""
    out = {"doc": None, "moved": [], "unmovable": [], "skipped": None}
    if drawing.get("completed_from"):
        out["skipped"] = "completed drawing"
        return out
    if drawing["malformed"]:
        out["skipped"] = "malformed"
        return out
    if not drawing["doors_known"]:
        out["skipped"] = "doors not logged"
        return out
    if is_snapped(drawing):
        out["skipped"] = "already a moved version"
        return out
    lay = D.drawn_form(drawing["layout"])
    legend = lay["legend"]
    owner = _owner(lay["grid"], drawing["H"])
    rooms = set(owner.values())
    shared = shared_sides(owner)
    idx = point_doors(lay)
    if not idx:
        out["skipped"] = "no designed point door"
        return out
    new_doors = []
    for k, e in enumerate(lay["doors"]):
        if k not in idx:
            new_doors.append(dict(e))
            continue
        rm, fr, at = e.get("room"), e.get("from"), e.get("at")
        reason = None
        if rm not in rooms or fr not in rooms:
            reason = "unknown_room"
        elif legend.get(rm) == "Open kitchen":
            reason = "open_kitchen"
        else:
            pos = nearest(shared.get(tuple(sorted((rm, fr))), set()), at)
            if pos is None:
                reason = "no_2cell_wall"
        if reason is not None:
            out["unmovable"].append({"room": rm, "from": fr, "at": at, "reason": reason, "why": REASONS[reason]})
            new_doors.append(dict(e))
            continue
        src = {"drawing": drawing["hash"], "at": [D._num(at[0]), D._num(at[1])]}
        for a2 in pos["at"]:
            new_doors.append({"room": rm, "from": fr, "at": a2, "origin": "designed", "snapped_from": src, "snapping": SNAP_VERSION})
        out["moved"].append({"room": rm, "from": fr, "at": src["at"], "to": pos["at"], "distance_grids": pos["distance"],
                             "tied_positions": pos["tied"], "wall": [pos["o"], pos["line"]]})
    if not out["moved"]:
        return out
    norm = D.relabel_ext({"grid": lay["grid"], "legend": legend, "doors": new_doors}, True)
    if norm["grid"] != drawing["layout"]["grid"]:
        raise RuntimeError(f"snap: relabelling changed the grid of {drawing['hash']}")
    ser = D._ser(norm)
    h = snapped_hash(drawing["outline_key"], drawing["hash"], ser)
    doc = {k: drawing[k] for k in ("layout_hash", "format", "outline_key", "W", "H", "symmetries", "apt_type", "doors_known",
                                   "malformed", "malformed_reason", "room_types")}
    doc.update(hash=h, hash_version=HASH_VERSION, layout=norm, doors_snapped_from=drawing["hash"],
               snapping={"version": SNAP_VERSION, "moved": len(out["moved"]),
                         "unmovable": [{k: v for k, v in u.items() if k != "why"} for u in out["unmovable"]]})
    out["doc"] = doc
    return out


def recompute_snapped_hash(doc: dict) -> str:
    """The dz1s hash of a stored moved drawing, from its own fields (the stored frame is the original's)."""
    return snapped_hash(doc["outline_key"], doc["doors_snapped_from"], D._ser(D.relabel_ext(D.drawn_form(doc["layout"]), True)))


def lineage_line(doc: dict) -> dict:
    return {"level": "drawing", "relation": LINEAGE_RELATION, "child": {"hash": doc["hash"]}, "parent": {"hash": doc["doors_snapped_from"]},
            "snapping": SNAP_VERSION, "moved": doc["snapping"]["moved"], "unmovable": len(doc["snapping"]["unmovable"]),
            "who": {"kind": "decision", "decision": "AR24", "by": "the architect", "tool": "stc.archive.snap"},
            "reason": "designed point doors moved to the nearest valid 2-cell position (DOOR version 2), so the interior can be judged under the new door rules (decision AR24)"}


# ---- completion of a moved drawing -----------------------------------------------------------------------------------

def _proxy(drawing: dict) -> dict:
    """The moved drawing with every 2-cell designed door as one entry at its midpoint (axis marked)."""
    lay = D.drawn_form(drawing["layout"])
    groups = defaultdict(list)
    for k, e in enumerate(lay["doors"]):
        if not D.is_entrance(e) and e.get("snapping"):
            groups[(e["room"], e["from"])].append(k)
    doors, done = [], set()
    for k, e in enumerate(lay["doors"]):
        g = groups.get((e.get("room"), e.get("from"))) if not D.is_entrance(e) and e.get("snapping") else None
        if not g:
            doors.append(dict(e))
            continue
        if k in done:
            continue
        done.update(g)
        ats = [lay["doors"][i]["at"] for i in g]
        if len(ats) != 2:
            raise RuntimeError(f"snap proxy: {drawing['hash']} door {e['room']}<-{e['from']} has {len(ats)} entries")
        cx, cy = (ats[0][0] + ats[1][0]) / 2, (ats[0][1] + ats[1][1]) / 2
        axis = "x" if abs(ats[0][1] - ats[1][1]) < 1e-9 else "y"
        doors.append({kk: v for kk, v in e.items() if kk != "at"} | {"at": [D._num(cx), D._num(cy)], _AXIS: axis})
    # the proxy is never stored; its layout is in the drawn form (complete() reads drawing["layout"] through drawn_form,
    # which is idempotent on a drawn-form layout without '?'-prefixed endpoints other than the entrance)
    return dict(drawing, layout={"grid": lay["grid"], "legend": lay["legend"], "doors": [_reprefix(d) for d in doors]})


def _reprefix(d: dict) -> dict:
    """Stored form of an entrance endpoint ('?entrance'), so drawn_form's undo of one '?' gives it back."""
    if D.is_entrance(d):
        return dict(d, **{"from": "?" + d["from"].lstrip("?")})
    return d


def complete_snapped(drawing: dict, shape: dict, sym: str, letters: dict | None = None, regime: str = "r11") -> dict:
    """`stc.archive.doors.complete` for a moved drawing (module docstring): run on the proxy, the completed drawing
    rebuilt with each 2-cell door's two entries, canonicalised and hashed (`dz1c`, completed from the moved hash)."""
    if not is_snapped(drawing):
        return D.complete(drawing, shape, sym, letters=letters, regime=regime)
    c = D.complete(_proxy(drawing), shape, sym, letters=letters, regime=regime)
    if not c["needs_completion"]:
        return c
    doc = c["doc"]
    W, H = doc["W"], doc["H"]
    lay = D.transform(D.drawn_form(doc["layout"]), c["measured_sym"], W, H)     # the shape frame
    doors = []
    for e in lay["doors"]:
        if _AXIS not in e:
            doors.append(e)
            continue
        x, y = float(e["at"][0]), float(e["at"][1])
        base = {k: v for k, v in e.items() if k not in ("at", _AXIS)}
        pts = [[x - 0.5, y], [x + 0.5, y]] if e[_AXIS] == "x" else [[x, y - 0.5], [x, y + 0.5]]
        doors += [dict(base, at=[D._num(p[0]), D._num(p[1])]) for p in pts]
    can = D.canonical_ext({"grid": lay["grid"], "legend": lay["legend"], "doors": doors}, doc["outline_key"], True)
    if can["layout_hash"] != drawing["layout_hash"]:
        raise RuntimeError(f"snap completion: layout_hash differs for {drawing['hash']}")
    h = D.completed_hash(doc["outline_key"], drawing["hash"], can["ser"])
    new = dict(doc, hash=h, layout=can["layout"], symmetries=can["syms"])
    return dict(c, doc=new, measured_hash=h, measured_sym=can["sym_from_stored"])


# ---- the run: moved versions written, placed and measured --------------------------------------------------------------

SNAP_SOURCE = {"kind": "doors_snapped", "tool": "stc.archive.snap",
               "what": "the moved version of a drawing with designed point doors (decision AR24), placed in a shape and symmetry where its original is placed"}


def checker_children(lineage: list[dict]) -> set[str]:
    """Drawn drawings whose stored doors include doors E12's checker placed (legacy `doors_by_checker`)."""
    return {l["child"]["hash"] for l in lineage
            if l.get("relation") == "doors_completed" and l.get("legacy_relation") == "doors_by_checker" and l.get("level") == "drawing"}


SKIP_PROTOCOL = "skipped: made by generate-interiors (AR31)"


def build(archive) -> dict:
    """The moved versions of every drawn drawing of an archive view (`stc.evals.status.Archive`), nothing written; the
    drawings made by `generate-interiors` are skipped (AR31). Returns {"docs": [moved drawings], "lineage": [lines],
    "report": {...}}."""
    from . import doors_designed as DD
    skip = checker_children(archive.lineage)
    protocol = DD.protocol_drawings(archive.occurrences.values())
    docs, lines, unmovable, moved_doors = [], [], [], []
    rep = Counter()
    for p in archive.drawing_files():
        d = json.loads(p.read_bytes().decode("utf-8"))
        if d.get("completed_from") or is_snapped(d):
            continue
        rep["drawn drawings"] += 1
        if d["hash"] in skip:
            rep["skipped: doors placed by the checker (doors_by_checker; the designer's drawing is moved)"] += 1
            continue
        if d["hash"] in protocol:
            rep[SKIP_PROTOCOL] += 1
            continue
        r = snap_drawing(d)
        if r["skipped"]:
            rep[f"skipped: {r['skipped']}"] += 1
            continue
        rep["drawings with designed point doors"] += 1
        unmovable += [dict(u, drawing=d["hash"], outline_key=d["outline_key"], apt_type=d["apt_type"]) for u in r["unmovable"]]
        moved_doors += [dict(m, drawing=d["hash"]) for m in r["moved"]]
        if r["doc"] is None:
            rep["drawings with no door moved"] += 1
            continue
        docs.append(r["doc"])
        lines.append(lineage_line(r["doc"]))
    rep["moved drawings"] = len(docs)
    rep["doors moved"] = len(moved_doors)
    rep["doors not moved"] = len(unmovable)
    by_reason = Counter(u["reason"] for u in unmovable)
    ties = Counter(m["tied_positions"] for m in moved_doors)
    dist = Counter("0" if m["distance_grids"] == 0 else ("<= 0.5" if m["distance_grids"] <= 0.5 else "> 0.5") for m in moved_doors)
    return {"docs": docs, "lineage": lines,
            "report": {"counts": dict(rep), "not_moved_by_reason": dict(by_reason), "positions_tied_on_distance": dict(ties),
                       "distance_grids": dict(dist), "not_moved": unmovable, "version": SNAP_VERSION}}


def run(home, log=None, procs: int | None = None, measure: bool = True) -> dict:
    """AR24 over an archive: write the moved versions and their `doors_snapped` lines into the archive (drawings and
    lineage, under the archive lock), then place and measure each moved version in every shape and drawn symmetry where
    its original is placed (`stc.evals.library.Library.measure_missing`: the completion of `complete_snapped`, the
    families geom, furn, qual; written to the cache, AR25; `stc.archive.cache.split` moves what the archive keeps)."""
    from ..evals import library as LIB
    from ..evals.status import Archive
    from .keys import lineage_key
    from .store import Store
    a = Archive(home)
    b = build(a)
    store = Store(a.root)
    w = Counter()
    with store.lock:
        for d in b["docs"]:
            w["drawings"] += store.put_drawing(d)
        lt = store.table("tables/lineage.jsonl", lineage_key)
        w["lineage"] += lt.append(b["lineage"])
    if log:
        log(f"snap: {b['report']['counts']}; written {dict(w)}")
    out = {"report": b["report"], "written": dict(w)}
    if not measure:
        return out
    L = LIB.Library(home=home)
    child = {d["doors_snapped_from"]: d["hash"] for d in b["docs"]}
    keys = set()
    for k, p in L.a.placements.items():
        h2 = child.get(p["drawn_hash"])
        if h2 is not None and L.a.pl_of_drawn(h2, p["shape_id"], p["drawn_sym"]) is None:
            keys.add((h2, p["shape_id"], p["drawn_sym"]))
    out["placements_to_measure"] = len(keys)
    if log:
        log(f"snap: {len(keys)} placements of moved versions to measure")
    out["measured"] = L.measure_missing(sorted(keys), procs=procs, log=log, source=SNAP_SOURCE) if keys else {}
    return out


# ------------------------------------------------------------------------------------ the old door form on a plan ---
# H200 (T021, decision IN44), moved here by H201: the old door form converted to today's on a plan as the tools check it
# ({legend, grid, doors}, doors {room, from, at} in grid units, x to the right, y up; one entry per cell side,
# protocol.md 4.1). The old form: an interior door is one entry, a point at a grid vertex (E12's inferred doors, old
# designed doors) or the midpoint of one cell side. Today's form: exactly 2 consecutive collinear cell sides of the wall
# the two rooms share (DOOR version 3, DOORW version 1). The conversion takes the 2-cell positions above (AR24: nearest
# to the point, then its tie-break) but only where the result is unambiguous:
#
# - the point lies on the wall the two rooms share (a side of it, or a vertex that ends a side of it), never another wall;
# - the nearest 2-cell position covers the point (the door stays where it was drawn, only widened);
# - no equally near position lies on another straight wall (a corner or a junction where two walls meet at the point);
# - the 2 sides are no side of another door.
#
# A tie between two positions on the same straight wall (a one-side door widened to the left or to the right) is broken
# by AR24's rule (away from the wall's ends, then the smallest coordinate) and flagged `tie_same_wall`. Per group of
# entries of one (room, from): side entries in straight runs; a run of exactly 2 is a door in today's form and stays; a
# run of 1 and every vertex entry are old-form doors and are converted; a run of 3 or more is a design matter (`other`,
# not touched). Unlike `snap_drawing` this works on a plan as placed on its shape (no drawing record, no hash).

OLD_FORM_REASONS = {
    "unknown_room": "the door names a room the plan does not have",
    "open_kitchen": "the door enters or leaves an Open kitchen zone (today such a zone has no door)",
    "no_shared_wall": "the two rooms share no wall",
    "not_on_shared_wall": "the point does not lie on the wall the two rooms share (a wall would have to be guessed)",
    "wall_too_short": "the shared wall at the point is shorter than 2 cell sides (the door would move to another stretch)",
    "two_walls": "two walls are equally near (the point is a corner or junction of the shared wall)",
    "overlaps_door": "the 2-cell position takes a side of another door",
}


def _pt_kind(at) -> str:
    x2, y2 = round(2 * at[0]), round(2 * at[1])
    fx, fy = x2 % 2 == 1, y2 % 2 == 1
    if not fx and not fy:
        return "vertex"
    if fx != fy:
        return "side"
    return "inside"


def _pt_side(at) -> tuple:
    """(o, line, pos) of a side midpoint, the convention of `shared_sides`."""
    x, y = at
    if round(2 * x) % 2 == 1:
        return ("h", int(round(y)), int(round(x - 0.5)))
    return ("v", int(round(x)), int(round(y - 0.5)))


def _side_at(s) -> list:
    o, line, p = s
    return [line, p + 0.5] if o == "v" else [p + 0.5, line]


def _pt_num(v):
    return int(v) if float(v).is_integer() else float(v)


def _side_runs(sides: set) -> list[list]:
    out, seen = [], set()
    for s in sorted(sides):
        if s in seen:
            continue
        o, line, p = s
        a, b = _run_of(sides, o, line, p)
        run = [(o, line, q) for q in range(a, b)]
        seen.update(run)
        out.append(run)
    return out


def _covers(c: dict, at) -> bool:
    x, y = float(at[0]), float(at[1])
    if c["o"] == "v":
        return abs(x - c["line"]) < 1e-9 and c["p"] - 1e-9 <= y <= c["p"] + 2 + 1e-9
    return abs(y - c["line"]) < 1e-9 and c["p"] - 1e-9 <= x <= c["p"] + 2 + 1e-9


def _on_wall(shared: set, at) -> bool:
    if _pt_kind(at) == "side":
        return _pt_side(at) in shared
    x, y = int(round(at[0])), int(round(at[1]))
    return any(s in shared for s in (("v", x, y), ("v", x, y - 1), ("h", y, x), ("h", y, x - 1)))


def convert_old_doors(plan: dict) -> dict:
    """The plan with every old-form interior door converted where that is unambiguous (see above). Returns {plan (the new
    plan; the door entries that stay first, in their order, then the converted ones), converted [{room, from, at, form,
    to, tie_same_wall, moved_grids}], ambiguous [{room, from, at, form, reason}] (`OLD_FORM_REASONS`), other [doors of 3
    or more sides], old_form (the number of old-form doors)}."""
    grid, legend = plan["grid"], plan.get("legend") or {}
    owner = _owner(grid, len(grid))
    rooms = set(owner.values())
    shared_all = shared_sides(owner)
    doors = plan.get("doors") or []
    groups = defaultdict(list)
    for k, d in enumerate(doors):
        if d.get("from") == "entrance":
            continue
        groups[(d.get("room"), d.get("from"))].append(k)
    used = set()                       # sides of doors that stay
    old = []                           # (group key, [entry indices], at) of old-form doors
    other = []
    for key, ix in groups.items():
        sides = {}
        for k in ix:
            at = doors[k]["at"]
            if _pt_kind(at) == "side":
                sides[_pt_side(at)] = k
            else:
                old.append((key, [k], at))
        for run in _side_runs(set(sides)):
            if len(run) == 2:
                used.update(run)
            elif len(run) == 1:
                old.append((key, [sides[run[0]]], doors[sides[run[0]]]["at"]))
            else:
                used.update(run)
                other.append({"room": key[0], "from": key[1], "sides": len(run), "why": "a door of 3 or more cell sides (a design matter)"})
    converted, ambiguous, drop, add = [], [], set(), []
    for key, ix, at in sorted(old, key=lambda t: (str(t[0]), t[1])):
        rm, fr = key
        info = {"room": rm, "from": fr, "at": [_pt_num(at[0]), _pt_num(at[1])],
                "form": "vertex point" if _pt_kind(at) == "vertex" else "one cell side"}
        reason = None
        if rm not in rooms or fr not in rooms:
            reason = "unknown_room"
        elif "Open kitchen" in (legend.get(rm), legend.get(fr)):
            reason = "open_kitchen"
        else:
            shared = shared_all.get(tuple(sorted((rm, fr))), set())
            if not shared:
                reason = "no_shared_wall"
            elif _pt_kind(at) == "inside" or not _on_wall(shared, at):
                reason = "not_on_shared_wall"
            else:
                pos = nearest(shared, at)
                if pos is None or not _covers(pos, at):
                    reason = "wall_too_short"
                else:
                    tied = [c for c in positions(shared)
                            if abs(((c["mid"][0] - at[0]) ** 2 + (c["mid"][1] - at[1]) ** 2) ** 0.5 - pos["distance"]) < 1e-6]
                    walls = {(c["o"], c["line"], _run_of(shared, c["o"], c["line"], c["p"])) for c in tied}
                    if len(walls) > 1:
                        reason = "two_walls"
                    else:
                        new = {(pos["o"], pos["line"], pos["p"]), (pos["o"], pos["line"], pos["p"] + 1)}
                        if new & used:
                            reason = "overlaps_door"
                        else:
                            used |= new
                            drop.update(ix)
                            ats = [_side_at(s) for s in sorted(new)]
                            add += [{"room": rm, "from": fr, "at": [_pt_num(a[0]), _pt_num(a[1])]} for a in ats]
                            converted.append(dict(info, to=[[_pt_num(a[0]), _pt_num(a[1])] for a in ats], tie_same_wall=len(tied) > 1,
                                                  moved_grids=pos["distance"]))
        if reason:
            ambiguous.append(dict(info, reason=reason))
    new_doors = [dict(d) for k, d in enumerate(doors) if k not in drop] + add
    return {"plan": dict(plan, doors=new_doors), "converted": converted, "ambiguous": ambiguous, "other": other, "old_form": len(old)}
