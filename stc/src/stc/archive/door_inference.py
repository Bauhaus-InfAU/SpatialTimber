"""Cell-based port of E12's door inference (check.analyse lines 271 to 278 and 349 to 463), for drawings E12 stops on.

E12 (`experiments/E12_astra-designed-layouts/scripts/check.py`) returns early at its structure stage (a disconnected room,
a hole or a pinch point), before it infers doors, and its outline trace can loop at a pinch point. The inference itself
needs no polygon: the entry vote, the shared wall runs, the explicit door checks and the access walk read cells only.
This module runs exactly that part on the cells, for every drawing, in the same order as E12 (the owner dict of
`check.parse`, the run lists of `filters.runs`, the same tie breaks), so it gives E12's tree wherever E12 runs (tested on
every placement where it does, `tests/integration/test_doors.py`) and a tree for the placements E12 stops on.

The vendored helpers are reached through `stc._vendor` (read-only): `check.parse`, `check.side_maps`, `filters.runs`,
`filters.run_mid_m`, the E10 `rules` constants. The inference version of a door this port places is
`e12-infer-cells@<sha256 of this file>` (`stc.archive.doors.INFER_CELLS`).
"""
from __future__ import annotations

from collections import defaultdict

G = 0.625


def analyse_tree(check, rules, runs, run_mid_m, shape: dict, lay: dict) -> dict:
    """E12's door tree on the cells. Returns
    {"stage": "parse", "errors": [...]} or
    {"stage": "tree", "rooms": {char: {"char", "type", "cells", "door", "entered_from"}}, "entry", "entry_via",
     "explicit": {char: (from, [x_m, y_m])}, "door_errs": [...], "access_fail": [...], "adj": {...}, "shared_runs": {...}}.
    `door` is in metres (shape frame), as E12 stores it in the rooms of its result."""
    owner, parse_errs = check.parse(shape, lay)
    if parse_errs:
        return {"stage": "parse", "errors": parse_errs[:20]}
    legend = lay["legend"]
    _flag, door_sides = check.side_maps(shape)
    chars = sorted(set(owner.values()))
    rooms = {}
    for ch in chars:
        cells = sorted(c for c, o in owner.items() if o == ch)
        rooms[ch] = {"char": ch, "type": legend[ch], "cells": cells}
    bad_types = [t for t in legend.values() if t not in rules.ROOM_TYPES]
    if bad_types:
        return {"stage": "parse", "errors": [f"unknown room type {t}; use {rules.ROOM_TYPES}" for t in bad_types]}
    # entry room (check.analyse lines 349 to 354)
    votes = defaultdict(int)
    for (i, j, sd) in door_sides:
        if (i, j) in owner:
            votes[owner[(i, j)]] += 1
    entry = max(votes, key=lambda k: (votes[k], k)) if votes else None
    # shared walls (lines 355 to 370)
    shared = defaultdict(list)
    for (i, j), a in owner.items():
        for di, dj in ((1, 0), (0, 1)):
            b = owner.get((i + di, j + dj))
            if b is None or b == a:
                continue
            side = ("v", i + 1, j) if di == 1 else ("h", j + 1, i)
            shared[tuple(sorted((a, b)))].append(side)
    shared_runs = {k: runs(v) for k, v in shared.items()}
    adj = defaultdict(dict)
    for (a, b), rs in shared_runs.items():
        best = max(rs, key=lambda rn: rn[3] - rn[2])
        if best[3] - best[2] >= rules.SHARED_EDGE_MIN_GRIDS:
            adj[a][b] = best
            adj[b][a] = best
    # explicit doors (lines 371 to 401)
    explicit = {}
    door_errs = []
    for d in lay.get("doors", []) or []:
        rm, fr, at = d.get("room"), d.get("from"), d.get("at")
        if rm not in rooms or fr not in rooms:
            door_errs.append(f"door {d}: unknown room char")
            continue
        if rooms[rm]["type"] == "Open kitchen":
            door_errs.append(f"door {d}: an Open kitchen has no door (it opens onto the living room); remove this entry")
            continue
        key = tuple(sorted((rm, fr)))
        hit = None
        for rn in shared_runs.get(key, []):
            o, line, a0, b0 = rn
            x, y = at
            if o == "v" and abs(x - line) < 1e-6 and a0 <= y <= b0:
                hit = rn
            if o == "h" and abs(y - line) < 1e-6 and a0 <= x <= b0:
                hit = rn
        if hit is None:
            door_errs.append(f"door {rm}<-{fr} at {at}: not on a wall shared by '{rm}' and '{fr}'")
            continue
        if hit[3] - hit[2] < rules.SHARED_EDGE_MIN_GRIDS:
            door_errs.append(f"door {rm}<-{fr} at {at}: shared wall run only {hit[3] - hit[2]} grids (needs {rules.SHARED_EDGE_MIN_GRIDS})")
            continue
        pos = at[1] if hit[0] == "v" else at[0]
        if pos - hit[2] < 0.75 or hit[3] - pos < 0.75:
            door_errs.append(f"door {rm}<-{fr} at {at}: closer than 0.75 grids to the end of the shared wall (leaf 0.9 m needs room)")
            continue
        explicit[rm] = (fr, [at[0] * G, at[1] * G])
    # access walk (lines 402 to 463)
    access_fail = []
    hubs = {c for c, r in rooms.items() if r["type"] in rules.HUBS}
    for c in rooms:
        rooms[c]["door"] = None
        rooms[c]["entered_from"] = None
    reach = set()
    entry_via = None
    if rules.ENTRY_INTO_OPEN_KITCHEN and entry is not None and rooms[entry]["type"] == "Open kitchen":
        living = [b for b in adj[entry] if rooms[b]["type"] in ("Living room", "Studio")
                  and adj[entry][b][3] - adj[entry][b][2] >= rules.OPEN_KITCHEN_ZONE_LIVING_EDGE_GRIDS]
        if living:
            entry_via = entry
            entry = max(living, key=lambda b: (adj[entry_via][b][3] - adj[entry_via][b][2], b))
    if entry is None:
        access_fail.append("R8 no room owns the entrance door cells")
    elif entry not in hubs:
        access_fail.append(f"R8 entrance opens into '{entry}' ({rooms[entry]['type']}); must be Corridor, Living room or Studio; never a kitchen (R11)")
    else:
        a, b = shape["door"]["a_m"], shape["door"]["b_m"]
        first = entry if entry_via is None else entry_via
        rooms[first]["door"] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
        rooms[first]["entered_from"] = "entrance"
        reach.add(first)
        if entry_via is not None:
            rooms[entry]["door"] = run_mid_m(adj[entry_via][entry])
            rooms[entry]["entered_from"] = entry_via
        reach.add(entry)
        changed = True
        while changed:
            changed = False
            for c, r in rooms.items():
                if c in reach:
                    continue
                if c in explicit:
                    fr, pt = explicit[c]
                    if fr in reach and fr in hubs:
                        r["door"], r["entered_from"] = pt, fr
                        reach.add(c)
                        changed = True
                else:
                    cands = [(b, adj[c][b]) for b in adj[c] if b in reach and b in hubs]
                    if r["type"] == "Open kitchen":
                        cands = [(b, rn) for b, rn in cands if rooms[b]["type"] in ("Living room", "Studio")]
                    if cands:
                        b, rn = max(cands, key=lambda cr: (rooms[cr[0]]["type"] == "Corridor", cr[1][3] - cr[1][2], cr[0]))
                        r["door"], r["entered_from"] = run_mid_m(rn), b
                        reach.add(c)
                        changed = True
        for c, r in rooms.items():
            if c in reach:
                continue
            if c in explicit and explicit[c][0] not in hubs:
                fr = explicit[c][0]
                access_fail.append(f"R8/R9 room '{c}' ({r['type']}) entered from '{fr}' ({rooms[fr]['type']}), which is not a hub")
            else:
                nb = [f"'{b}' ({rooms[b]['type']})" for b in adj[c]]
                access_fail.append(f"R8 room '{c}' ({r['type']}) not reachable: no shared wall >= 2 grids with a reachable hub "
                                   f"(neighbours with >= 2 grids: {', '.join(nb) or 'none'})")
    return {"stage": "tree", "rooms": rooms, "entry": entry, "entry_via": entry_via, "explicit": explicit,
            "door_errs": door_errs, "access_fail": access_fail, "adj": {k: dict(v) for k, v in adj.items()},
            "shared_runs": shared_runs}
