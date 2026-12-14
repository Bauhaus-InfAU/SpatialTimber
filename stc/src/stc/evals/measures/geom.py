"""Family `geom`: the geometric and topological measures G01 to G17 and the door tree D01, per placement
(archive_design.md section 2; paths in `paths.json`).

Complete measurement, no early stop: `check.parse` (G01); then per room G02 to G10 on the cells, with no outline trace
(topology from bit quads, `topology.py`); per apartment G11 to G17 and the door tree D01 read from the stored doors (no
inference: older drawings were completed once at import, `stc.archive.doors`). A room that is not simple is never traced.
Reused read-only: E12 `check.parse`, `check.side_maps`, `check._side_key_to_line`, E10 `filters.runs` and `run_mid_m`,
the E10 `rules` constants, `doorwall_t04.entrance_of` and `side_mid`/`side_seg`/`side_line`.

Frames: every coordinate is in the shape's frame (the canonical frame of the outline key) of the placement: the stored
drawing transformed by the placement's symmetry. Door points in grid units (`at`) and metres (`point_m`).
"""
from __future__ import annotations

import hashlib
from collections import Counter, defaultdict
from pathlib import Path

from ...archive import doors as D
from ...archive.store import canonical_bytes
from . import topology as TP
from . import versioning as V

FAMILY = "geom"
G = 0.625
CELL_AREA = G * G
MAX_K = 8
# the research code the family runs, own code since rebuild R3 (before: E12 check.py, E10 filters, rules, config, doorwall_t04)
CORE = ("roomcheck", "room_filters", "room_rules", "room_config", "doorwall")


def pins() -> dict:
    return V.pin_set(FAMILY, {"geom.py": __file__, "topology.py": TP.__file__, "doors.py": D.__file__, **V.core_files(*CORE)},
                     {"window_model": V.WINDOW_MODEL})


def version() -> str:
    return V.version_id(pins())


def pl_id(h: str, shape_id: str, sym: str) -> str:
    """Placement id: sha256 of "pl1|" + canonical JSON [measured drawing hash, shape_id, symmetry]."""
    return hashlib.sha256(b"pl1|" + canonical_bytes([h, shape_id, sym])).hexdigest()


# ---- helpers ------------------------------------------------------------------------------------------------------

def width_profile(cells) -> list[int]:
    """narrow[k] = cells in no k x k square fully inside the room (k = 0 to MAX_K; narrow[0] = 0). Equals
    `len(check._width_ok(cells, k)[1])` (tested); computed with the largest-square table instead of testing every square."""
    cs = set(map(tuple, cells))
    s = {}
    for (i, j) in sorted(cs, key=lambda c: (-c[0], -c[1])):
        s[(i, j)] = 1 + min(s.get((i + 1, j), 0), s.get((i, j + 1), 0), s.get((i + 1, j + 1), 0))
    out = [0]
    for k in range(1, MAX_K + 1):
        covered = set()
        for (i, j), m in s.items():
            if m >= k:
                for a in range(k):
                    for b in range(k):
                        covered.add((i + a, j + b))
        out.append(len(cs - covered))
    return out


def _is_side_mid(at) -> bool:
    try:
        x, y = float(at[0]), float(at[1])
    except (TypeError, ValueError, IndexError):
        return False
    fx, fy = x - round(x), y - round(y)
    return (abs(fy) < 1e-6 and abs(abs(fx) - 0.5) < 1e-6) or (abs(fx) < 1e-6 and abs(abs(fy) - 0.5) < 1e-6)


def _side_line_of_mid(at):
    """('h', line, pos) or ('v', line, pos) of the cell side whose midpoint is `at` (grid units)."""
    x, y = float(at[0]), float(at[1])
    if abs(y - round(y)) < 1e-6:
        return ("h", int(round(y)), int(round(x - 0.5)))
    return ("v", int(round(x)), int(round(y - 0.5)))


def _outline_side(at, cells: set):
    """(i, j, side) of the outline side whose midpoint is `at`, or None (doorwall_t04.entrance_of's candidate test)."""
    if not _is_side_mid(at):
        return None
    o, line, pos = _side_line_of_mid(at)
    cand = [(pos, line, "S"), (pos, line - 1, "N")] if o == "h" else [(line, pos, "W"), (line - 1, pos, "E")]
    hit = None
    for (i, j, s) in cand:
        dx, dy = {"S": (0, -1), "N": (0, 1), "W": (-1, 0), "E": (1, 0)}[s]
        if (i, j) in cells and (i + dx, j + dy) not in cells:
            hit = (i, j, s)
    return hit


def _cells_across(at):
    """The two cells a side (given by its midpoint) separates."""
    o, line, pos = _side_line_of_mid(at)
    if o == "h":
        return (pos, line - 1), (pos, line)
    return (line - 1, pos), (line, pos)


def _hit_run(shared_runs: dict, rm, fr, at):
    """check.analyse lines 382 to 390: the (last) shared run of rm and fr through the point `at` (grid units)."""
    hit = None
    for rn in shared_runs.get(tuple(sorted((rm, fr))), []):
        o, line, a0, b0 = rn
        x, y = at
        if o == "v" and abs(x - line) < 1e-6 and a0 <= y <= b0:
            hit = rn
        if o == "h" and abs(y - line) < 1e-6 and a0 <= x <= b0:
            hit = rn
    return hit


# ---- the measure ---------------------------------------------------------------------------------------------------

def measure(doc: dict, shape: dict, sym: str) -> dict:
    """The geom record of one placement (measured drawing `doc` in `shape` under `sym`), without pl_id and version."""
    T = D.Toolkit.get()
    C, R, DW = T.C, T.rules, T.DW
    ctx = D.shape_ctx(shape)
    lay = D.placed_layout(doc, sym)
    legend = lay.get("legend") or {}
    rec = {"parse": None, "rooms": [], "pairs": [], "doors": [], "apartment": {"type": shape["type"]}, "not_computable": {}}
    owner, errs = C.parse(ctx, lay)
    warnings = []
    if not errs:
        bad_types = [t for t in legend.values() if t not in R.ROOM_TYPES]
        if bad_types:
            errs = [f"unknown room type {t}; use {R.ROOM_TYPES}" for t in bad_types]
    if not errs:
        have = set(owner.values())
        warnings = [f"legend char '{ch}' ({legend[ch]}) has no cells" for ch in legend if ch not in have]
    rec["parse"] = {"ok": not errs, "errors": errs[:20], "warnings": warnings}
    if errs:
        rec["not_computable"] = {"rooms": "parse", "pairs": "parse", "doors": "parse", "apartment": "parse"}
        return rec
    flag, door_sides = C.side_maps(ctx)
    cells_shape = {tuple(c) for c in ctx["cells"]}
    chars = sorted(set(owner.values()))
    rooms = {}
    for ch in chars:
        cells = sorted(c for c, o in owner.items() if o == ch)
        t = legend[ch]
        topo = TP.room_topology(cells)
        xs = [c[0] for c in cells]
        ys = [c[1] for c in cells]
        bw, bh = max(xs) - min(xs) + 1, max(ys) - min(ys) + 1
        narrow = width_profile(cells)
        fs = []
        by_dir = {"E": 0, "N": 0, "S": 0, "W": 0}
        for (i, j) in cells:
            for sd in "SNWE":
                if flag.get((i, j, sd)) == "facade":
                    fs.append(C._side_key_to_line(i, j, sd))
                    by_dir[sd] += 1
        fr = T.runs(fs)
        rooms[ch] = {
            "char": ch, "type": t, "cells": len(cells), "area_m2": round(len(cells) * CELL_AREA, 3),
            "components": topo["components"], "euler": topo["euler"], "holes": topo["holes"], "pinch_vertices": topo["pinch_vertices"],
            "simple": topo["simple"], "corners": topo["corners"], "corners_flagged": not topo["simple"],
            "bbox": [min(xs), min(ys), bw, bh], "bbox_w_grids": bw, "bbox_h_grids": bh, "aspect": round(max(bw, bh) / min(bw, bh), 6),
            "narrow_cells": narrow, "min_width_grids": max([k for k in range(1, MAX_K + 1) if narrow[k] == 0], default=0),
            "facade_grids": len(fs), "facade_grids_by_dir": by_dir,
            "facade_runs": [list(rn) for rn in fr], "max_facade_run_grids": max((rn[3] - rn[2] for rn in fr), default=0),
            "windows_wm1": sum(1 for rn in fr if rn[3] - rn[2] >= R.FACADE_MIN_GRIDS),
            "windows_m": [T.run_mid_m(rn) for rn in fr if rn[3] - rn[2] >= R.FACADE_MIN_GRIDS],
            "_cells": cells,
        }
    # G12 adjacency (check.analyse lines 355 to 370, same order)
    shared = defaultdict(list)
    for (i, j), a in owner.items():
        for di, dj in ((1, 0), (0, 1)):
            b = owner.get((i + di, j + dj))
            if b is None or b == a:
                continue
            shared[tuple(sorted((a, b)))].append(("v", i + 1, j) if di == 1 else ("h", j + 1, i))
    shared_runs = {k: T.runs(v) for k, v in shared.items()}
    adj = defaultdict(dict)
    pairs = []
    for (a, b) in sorted(shared_runs):
        rs = shared_runs[(a, b)]
        best = max(rs, key=lambda rn: rn[3] - rn[2])
        if best[3] - best[2] >= R.SHARED_EDGE_MIN_GRIDS:
            adj[a][b] = best
            adj[b][a] = best
        pairs.append({"a": a, "b": b, "a_type": legend[a], "b_type": legend[b], "max_run_grids": best[3] - best[2],
                      "runs": [list(rn) for rn in rs]})
    for ch, r in rooms.items():
        nb = {}
        by_type = {}
        for p in pairs:
            if ch in (p["a"], p["b"]):
                other = p["b"] if p["a"] == ch else p["a"]
                nb[other] = p["max_run_grids"]
                ot = legend[other]
                by_type[ot] = max(by_type.get(ot, 0), p["max_run_grids"])
        r["neighbours"] = dict(sorted(nb.items()))
        r["max_shared_run_by_type"] = dict(sorted(by_type.items()))
    # G13 doors: entries of one room, from and origin form one door (2-cell form when 2 or more entries)
    groups = {}
    order = []
    for e in lay["doors"]:
        kind = "entrance" if D.is_entrance(e) else "interior"
        origin = e.get("origin", "designed")
        k = (kind, e.get("room"), "entrance" if kind == "entrance" else e.get("from"), origin, e.get("inference"))
        if k not in groups:
            groups[k] = []
            order.append(k)
        groups[k].append(e)
    doors = []
    for idx, k in enumerate(order):
        kind, rm, frm, origin, inference = k
        es = groups[k]
        ats = [[float(x["at"][0]), float(x["at"][1])] if x.get("at") and None not in x["at"] else None for x in es]
        n = len(es)
        form = "sides" if (kind == "entrance" or n >= 2) else "point"
        known = rm in rooms and (kind == "entrance" or frm in rooms)
        good_ats = [a for a in ats if a is not None]
        pt = [sum(a[0] for a in good_ats) / len(good_ats), sum(a[1] for a in good_ats) / len(good_ats)] if good_ats else None
        d = {"index": idx, "kind": kind, "origin": origin, "inference": inference,
             "replaces_invalid_designed": any(bool(x.get("replaces_invalid_designed")) for x in es),
             "form": form, "n_entries": n, "n_sides": n if form == "sides" else None, "room": rm, "from": frm, "known": known,
             "target_type": legend.get(rm) if rm in rooms else None, "from_type": legend.get(frm) if frm in rooms else None,
             "at": ats, "point_m": None if pt is None else [pt[0] * G, pt[1] * G],
             "on_shared_run": None, "run_grids": None, "end_distance_grids": None,
             "sides_on_grid": None, "sides_consecutive_collinear": None, "sides_on_shared_wall": None, "usable": None, "in_tree": False}
        if form == "sides":
            d["sides_on_grid"] = all(a is not None and _is_side_mid(a) for a in ats)
            if d["sides_on_grid"]:
                lines = [_side_line_of_mid(a) for a in ats]
                same = len({(o, l) for o, l, _ in lines}) == 1
                pos = sorted(p for _, _, p in lines)
                d["sides_consecutive_collinear"] = bool(n >= 2 and same and pos == list(range(pos[0], pos[0] + n)))
                if kind == "interior":
                    d["sides_on_shared_wall"] = known and all({owner.get(c) for c in _cells_across(a)} == {rm, frm} for a in ats)
            else:
                d["sides_consecutive_collinear"] = False
                if kind == "interior":
                    d["sides_on_shared_wall"] = False
        if kind == "interior" and known and pt is not None:
            hit = _hit_run(shared_runs, rm, frm, pt)
            d["on_shared_run"] = hit is not None
            if hit is not None:
                d["run_grids"] = hit[3] - hit[2]
                p = pt[1] if hit[0] == "v" else pt[0]
                d["end_distance_grids"] = round(min(p - hit[2], hit[3] - p), 6)
            d["usable"] = bool(legend[rm] != "Open kitchen" and hit is not None and hit[3] - hit[2] >= R.SHARED_EDGE_MIN_GRIDS
                               and (pt[1] if hit[0] == "v" else pt[0]) - hit[2] >= 0.75 and hit[3] - (pt[1] if hit[0] == "v" else pt[0]) >= 0.75)
        elif kind == "interior":
            d["on_shared_run"] = False if known else None
            d["usable"] = False
        doors.append(d)
    # G14 / G15 entrance
    designed_ent = [e for e in lay["doors"] if D.is_entrance(e) and e.get("origin", "designed") == "designed"]
    app_ent = [e for e in lay["doors"] if D.is_entrance(e) and e.get("origin") == "app"]
    ent = DW.entrance_of(ctx, {"grid": lay["grid"], "legend": legend, "doors": designed_ent}) if designed_ent else None
    app_sides_flagged = sorted(door_sides)
    a_m, b_m = ctx["door"]["a_m"], ctx["door"]["b_m"]
    app_point = [(a_m[0] + b_m[0]) / 2, (a_m[1] + b_m[1]) / 2]
    if ent is not None and ent["valid"]:
        e_sides = [tuple(s) for s in ent["sides"]]
        e_point = [(ent["a_m"][0] + ent["b_m"][0]) / 2, (ent["a_m"][1] + ent["b_m"][1]) / 2]
        e_source = "designed"
    elif app_ent:
        e_sides = sorted(s for s in (_outline_side(x["at"], cells_shape) for x in app_ent) if s is not None)
        if e_sides == app_sides_flagged:
            e_point = app_point
        else:
            mids = [DW.side_mid(*s) for s in e_sides] or [[0, 0]]
            e_point = [sum(m[0] for m in mids) / len(mids) * G, sum(m[1] for m in mids) / len(mids) * G]
        e_source = "app"
    else:
        e_sides = app_sides_flagged
        e_point = app_point
        e_source = "app"
    votes = defaultdict(int)
    for (i, j, _sd) in e_sides:
        if (i, j) in owner:
            votes[owner[(i, j)]] += 1
    # the entry room (decisions AR21, AR23): the room the stored entrance entries name, resolved once at door completion
    # in the letters as checked; a vote only where nothing is stored, and never a tie-break by letter (a tie without a
    # stored room is not computable)
    stored_room = {x.get("room") for x in app_ent} if (e_source == "app" and app_ent) else set()
    stored_via = {x.get("via") for x in app_ent if x.get("via")} if (e_source == "app" and app_ent) else set()
    entry_tie = False
    if len(stored_room) == 1 and next(iter(stored_room)) in rooms:
        entry = next(iter(stored_room))
        entry_from = "stored"
    elif votes:
        top = max(votes.values())
        tops = [k for k in votes if votes[k] == top]
        entry_tie = len(tops) > 1
        entry = None if entry_tie else tops[0]
        entry_from = "vote"
    else:
        entry, entry_from = None, "vote"
    # D01: the tree on the stored doors (E12's walk without inference; Open kitchen zones through their shared run)
    hubs = {c for c, r in rooms.items() if r["type"] in R.HUBS}
    explicit = {}
    for d in doors:
        if d["kind"] == "interior" and d["usable"]:
            explicit[d["room"]] = (d["from"], d["point_m"], d["index"])
    for r in rooms.values():
        r["entered_from"] = None
        r["door_point_m"] = None
        r["door_origin"] = None
        r["door_index"] = None
    reach = set()
    entry_via = None
    if len(stored_via) == 1 and entry is not None and next(iter(stored_via)) in rooms:
        # entrance rule (a), stored by the completion: the entrance enters the zone and counts as entering this room
        entry_via, entry = entry, next(iter(stored_via))
    elif R.ENTRY_INTO_OPEN_KITCHEN and entry is not None and rooms[entry]["type"] == "Open kitchen":
        living = [b for b in adj[entry] if rooms[b]["type"] in ("Living room", "Studio")
                  and adj[entry][b][3] - adj[entry][b][2] >= R.OPEN_KITCHEN_ZONE_LIVING_EDGE_GRIDS]
        if living:
            entry_via = entry
            entry = max(living, key=lambda b: (adj[entry_via][b][3] - adj[entry_via][b][2], b))
    ent_door = next((d for d in doors if d["kind"] == "entrance" and d["origin"] == e_source), None)
    if entry is not None and entry in hubs:
        first = entry if entry_via is None else entry_via
        rooms[first].update(entered_from="entrance", door_point_m=e_point, door_origin=e_source,
                            door_index=None if ent_door is None else ent_door["index"])
        if ent_door is not None:
            ent_door["in_tree"] = True
        reach.add(first)
        if entry_via is not None:
            rooms[entry].update(entered_from=entry_via, door_point_m=T.run_mid_m(adj[entry_via][entry]), door_origin=None)
        reach.add(entry)
        changed = True
        while changed:
            changed = False
            for c, r in rooms.items():
                if c in reach:
                    continue
                if c in explicit:
                    fr, pt, idx = explicit[c]
                    if fr in reach and fr in hubs:
                        r.update(entered_from=fr, door_point_m=pt, door_origin=doors[idx]["origin"], door_index=idx)
                        doors[idx]["in_tree"] = True
                        reach.add(c)
                        changed = True
                elif r["type"] == "Open kitchen":
                    cands = [(b, adj[c][b]) for b in adj[c] if b in reach and b in hubs and rooms[b]["type"] in ("Living room", "Studio")]
                    if cands:
                        b, rn = max(cands, key=lambda cr: (rooms[cr[0]]["type"] == "Corridor", cr[1][3] - cr[1][2], cr[0]))
                        r.update(entered_from=b, door_point_m=T.run_mid_m(rn), door_origin=None)
                        reach.add(c)
                        changed = True
    # room.n_doors: interior doors entering the room; the entrance in use (designer, else app) counts as one door of the
    # entry room, stored or not; a designer entrance that is not in use (invalid) counts for the room it names
    n_doors = Counter()
    for d in doors:
        if d["kind"] == "interior" or (d["kind"] == "entrance" and d["origin"] == "designed" and e_source != "designed"):
            n_doors[d["room"]] += 1
    if entry is not None:
        n_doors[entry if entry_via is None else entry_via] += 1
    for c, r in rooms.items():
        r["reached"] = c in reach
        r["n_doors"] = n_doors.get(c, 0)
    # apartment
    types = [rooms[c]["type"] for c in chars]
    simple_all = all(r["simple"] for r in rooms.values())
    ap = rec["apartment"]
    ap.update({
        "cells": len(owner), "area_m2": round(len(owner) * CELL_AREA, 3), "n_rooms": len(rooms), "room_types": types,
        "room_type_counts": dict(sorted(Counter(types).items())), "open_kitchen": "Kitchen" not in types,
        "entrance_source": e_source, "entrance_sides": [list(s) for s in e_sides], "entrance_room": entry if entry_via is None else entry_via,
        "entrance_room_type": rooms[entry if entry_via is None else entry_via]["type"] if entry is not None else None,
        "entrance_votes": dict(sorted(votes.items())), "entrance_point_m": e_point, "entrance_room_from": entry_from,
        "entrance_via": entry if entry_via is not None else None,
        "entrance_entries": len(designed_ent),
        "structure_ok": simple_all,
        "n_doors": len(doors), "door_origins": dict(sorted(Counter(d["origin"] for d in doors).items())),
        "all_doors_designed": all(d["origin"] == "designed" for d in doors),
        "rooms_without_door": sorted(c for c, r in rooms.items() if r["type"] != "Open kitchen" and r["n_doors"] == 0),
        "rooms_with_several_doors": sorted(c for c, r in rooms.items() if r["n_doors"] > 1),
        "unreached_rooms": sorted(c for c in rooms if c not in reach), "n_unreached": len(rooms) - len(reach),
    })
    if entry_tie:
        # a tied vote with no room stored by the completion: E12 broke it by the room letter, which the archive does not
        # keep; the entrance room (and what reads it) is not computable (AR21)
        ap.pop("entrance_room", None)
        ap.pop("entrance_room_type", None)
        rec["not_computable"]["apartment.entrance_room"] = "tied entrance vote and no entrance room stored by a door completion (AR21)"
    # G15
    g15 = {k: None for k in ("entrance_on_grid", "entrance_on_outline", "entrance_on_door_wall", "entrance_consecutive",
                             "entrance_same_room", "entrance_one_room_owns_cells", "entrance_valid", "entrance_fails")}
    if designed_ent:
        ats = [x.get("at") for x in designed_ent]
        sides = [_outline_side(a, cells_shape) for a in ats]
        dw = {tuple(s) for s in ctx["door_wall"]["sides"]} if ctx.get("door_wall") else None
        g15["entrance_on_grid"] = all(_is_side_mid(a) for a in ats)
        g15["entrance_on_outline"] = all(s is not None for s in sides)
        g15["entrance_on_door_wall"] = None if dw is None else all(s is not None and s in dw for s in sides)
        ok2 = len(sides) == 2 and all(s is not None for s in sides)
        if ok2:
            (s1, s2) = sorted(sides, key=lambda s: DW.side_line(*s)[2])
            o1, l1, p1 = DW.side_line(*s1)
            o2, l2, p2 = DW.side_line(*s2)
            g15["entrance_consecutive"] = bool(s1[2] == s2[2] and o1 == o2 and l1 == l2 and p2 == p1 + 1)
        else:
            g15["entrance_consecutive"] = False
        named = {x.get("room") for x in designed_ent}
        g15["entrance_same_room"] = len(named) == 1
        owners = {owner.get((s[0], s[1])) for s in sides if s is not None}
        g15["entrance_one_room_owns_cells"] = bool(len(named) == 1 and all(s is not None for s in sides) and owners == named)
        g15["entrance_valid"] = bool(ent and ent["valid"])
        g15["entrance_fails"] = list(ent["fails"]) if ent else []
        if dw is None:
            rec["not_computable"]["apartment.entrance_on_door_wall"] = "the shape has no door wall"
    else:
        rec["not_computable"]["apartment.entrance_*"] = "the drawing has no designer entrance entries (R12 does not apply)"
    ap.update(g15)
    # G16
    if simple_all:
        c6 = sum(1 for r in rooms.values() if r["corners"] == 6)
        c_over6 = sum(1 for r in rooms.values() if r["corners"] > 6)
        ap.update(rooms_6_corners=c6, rooms_over_6_corners=c_over6,
                  rooms_over_4_corners=sum(1 for r in rooms.values() if r["corners"] > 4), strict_r4=(c_over6 == 0 and c6 <= 1))
    else:
        ap.update(rooms_6_corners=None, rooms_over_6_corners=None, rooms_over_4_corners=None, strict_r4=None)
        rec["not_computable"]["apartment.rooms_*_corners"] = "a room is not simple"
    for r in rooms.values():
        r.pop("_cells", None)
    rec["rooms"] = [rooms[c] for c in chars]
    rec["pairs"] = pairs
    rec["doors"] = doors
    return rec


def record(pl: str, measured_hash: str, drawn_hash: str, shape: dict, sym: str, doc: dict, ver: str) -> dict:
    r = measure(doc, shape, sym)
    return {"pl_id": pl, "hash": measured_hash, "drawn_hash": drawn_hash, "shape_id": shape["shape_id"], "sym": sym,
            "family": FAMILY, "version": ver, **r}
