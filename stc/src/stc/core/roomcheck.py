"""Taken over from the research code: `experiments/E12_astra-designed-layouts/scripts/check.py` (sha256 0dceb0a86d52d9223974445b3160bd98fe3c6367479df029c34c1d02faf6ec79).

Rebuild R3 (decision H18): the closure of the names the studio and the archive call, copied byte for byte from the
source lines; only the imports of the other taken-over modules are rewritten (`stc.core`). Names: CELL_AREA, G, GRID, MAX_CORNERS_E12, _connected, _room_summary, _shoelace, _side_key_to_line, _width_ok, analyse, config, defaultdict, deque, furnish, furnish_layout, labels_of, outline_of_cells, parse, render, rules, run_mid_m, runs, side_maps, svg_to_png.
"""
from __future__ import annotations

from collections import defaultdict, deque

from . import furnisher_wrapper as furnish

from . import room_render as render

from . import room_rules as rules

from . import room_config as config

from .room_config import CELL_AREA, GRID

from .room_filters import outline_of_cells, run_mid_m, runs

MAX_CORNERS_E12 = 8          # relaxed R4: a designer may draw L, T, U or Z rooms up to 8 corners

G = GRID

def side_maps(shape):
    flag, door = {}, set()
    for sd in shape["sides"]:
        key = (sd["cell"][0], sd["cell"][1], sd["side"])
        flag[key] = sd["flag"]
        if sd["door"]:
            door.add(key)
    return flag, door

def _shoelace(pts):
    a = 0
    for k in range(len(pts)):
        x1, y1 = pts[k - 1]
        x2, y2 = pts[k]
        a += x1 * y2 - x2 * y1
    return abs(a) / 2

def _connected(cells):
    cs = set(cells)
    start = next(iter(cs))
    seen = {start}
    q = deque([start])
    while q:
        i, j = q.popleft()
        for n in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
            if n in cs and n not in seen:
                seen.add(n)
                q.append(n)
    return len(seen) == len(cs)

def _width_ok(cells, k):
    """Every cell lies in some k x k square fully inside the room."""
    cs = set(cells)
    covered = set()
    for (i, j) in cs:  # (i, j) as the square's lower-left corner
        sq = [(i + a, j + b) for a in range(k) for b in range(k)]
        if all(c in cs for c in sq):
            covered.update(sq)
    return covered >= cs, sorted(cs - covered)

def _side_key_to_line(i, j, sd):
    if sd == "S":
        return ("h", j, i)
    if sd == "N":
        return ("h", j + 1, i)
    if sd == "W":
        return ("v", i, j)
    return ("v", i + 1, j)

def parse(shape, lay):
    W, H = shape["W"], shape["H"]
    errs = []
    grid = lay.get("grid", [])
    if len(grid) != H:
        errs.append(f"grid has {len(grid)} rows, shape needs H={H}")
    owner = {}
    apt = {tuple(c) for c in shape["cells"]}
    for r, row in enumerate(grid[:H]):
        if len(row) != W:
            errs.append(f"row {r} (y={H - 1 - r}) has {len(row)} chars, needs W={W}")
            continue
        y = H - 1 - r
        for x, ch in enumerate(row):
            inside = (x, y) in apt
            if ch == "#":
                if inside:
                    errs.append(f"cell ({x},{y}) is inside the apartment but marked '#'")
            else:
                if not inside:
                    errs.append(f"cell ({x},{y}) is outside the apartment but marked '{ch}'")
                elif ch not in lay.get("legend", {}):
                    errs.append(f"cell ({x},{y}) char '{ch}' not in legend")
                else:
                    owner[(x, y)] = ch
    missing = apt - set(owner)
    if missing and not errs:
        errs.append(f"{len(missing)} apartment cells unassigned")
    return owner, errs

def analyse(shape, lay):
    owner, parse_errs = parse(shape, lay)
    if parse_errs:
        return {"parse_errors": parse_errs[:20], "valid": False}
    legend = lay["legend"]
    flag, door_sides = side_maps(shape)
    chars = sorted(set(owner.values()))
    rooms = {}
    for ch in chars:
        cells = sorted(c for c, o in owner.items() if o == ch)
        t = legend[ch]
        rooms[ch] = {"char": ch, "type": t, "cells": cells, "area_m2": round(len(cells) * CELL_AREA, 3)}
    for ch in legend:
        if ch not in rooms:
            parse_errs.append(f"legend char '{ch}' ({legend[ch]}) has no cells")
    bad_types = [t for t in legend.values() if t not in rules.ROOM_TYPES]
    if bad_types:
        return {"parse_errors": [f"unknown room type {t}; use {rules.ROOM_TYPES}" for t in bad_types], "valid": False}
    have = [r["type"] for r in rooms.values()]
    open_kitchen = "Kitchen" not in have
    rule_fail, soft = [], []
    # R1 programme
    prog = rules.PROGRAMME[shape["type"]]
    for f in rules.programme_fail(have, shape["type"]):
        rule_fail.append(f"R1 {f} (required {prog['required']} + one Kitchen or Open kitchen; optional "
                         f"{[o for o in prog['optional'] if o != 'Kitchen']}; each optional room at most once)")
    # room geometry
    n_L = 0
    n_nonrect = 0
    for r in rooms.values():
        t, cells = r["type"], r["cells"]
        xs = [c[0] for c in cells]
        ys = [c[1] for c in cells]
        bw, bh = max(xs) - min(xs) + 1, max(ys) - min(ys) + 1
        r["bbox"] = [min(xs), min(ys), bw, bh]
        if not _connected(cells):
            rule_fail.append(f"room '{r['char']}' ({t}) is not connected")
            r["polygon_g"] = None
            continue
        poly = outline_of_cells(cells)
        if abs(_shoelace(poly) - len(cells)) > 1e-9:
            rule_fail.append(f"room '{r['char']}' ({t}) has a hole or a pinch point")
            r["polygon_g"] = None
            continue
        r["polygon_g"] = poly
        r["corners"] = len(poly)
        if len(poly) > MAX_CORNERS_E12:
            rule_fail.append(f"R4' room '{r['char']}' ({t}) has {len(poly)} corners (max {MAX_CORNERS_E12})")
        if len(poly) == 6:
            n_L += 1
        if len(poly) > 6:
            n_nonrect += 1
        n = len(cells)
        nmin = rules.cells_min(t, open_kitchen)
        if n < nmin:
            rule_fail.append(f"R2 room '{r['char']}' ({t}) {r['area_m2']} m2 < minimum {nmin * CELL_AREA:.2f} m2 ({nmin} cells)")
        k = rules.MIN_WIDTH_GRIDS[t]
        ok, thin = _width_ok(cells, k)
        if not ok:
            rule_fail.append(f"R3 room '{r['char']}' ({t}) narrower than {k} grids at cells {thin[:6]}")
        if t in rules.MAX_WIDTH_GRIDS and min(bw, bh) > rules.MAX_WIDTH_GRIDS[t] and len(poly) == 4:
            soft.append(f"B1 corridor '{r['char']}' wider than {rules.MAX_WIDTH_GRIDS[t]} grids")
        if t in rules.MAX_ASPECT and max(bw, bh) > rules.MAX_ASPECT[t] * min(bw, bh) + 1e-9:
            rule_fail.append(f"R6 room '{r['char']}' ({t}) bbox {bw}x{bh} grids exceeds aspect {rules.MAX_ASPECT[t]}")
        if n > rules.cells_max(t, open_kitchen):
            soft.append(f"B1 room '{r['char']}' ({t}) {r['area_m2']} m2 above E10's enumeration bound")
    strict_r4 = n_nonrect == 0 and n_L <= 1
    if not strict_r4:
        soft.append(f"strict R4 not met ({n_L} L rooms, {n_nonrect} rooms with more than 6 corners)")
    if any(r.get("polygon_g") is None for r in rooms.values()):
        return {"valid": False, "rule_fail": rule_fail, "soft": soft, "rooms": _room_summary(rooms)}
    # facade and windows
    for r in rooms.values():
        fs = []
        for (i, j) in r["cells"]:
            for sd in "SNWE":
                if flag.get((i, j, sd)) == "facade":
                    fs.append(_side_key_to_line(i, j, sd))
        r["facade_grids"] = len(fs)
        r["windows"] = [run_mid_m(rn) for rn in runs(fs) if rn[3] - rn[2] >= rules.FACADE_MIN_GRIDS]
    daylight_fail = [f"R7 room '{r['char']}' ({r['type']}) has {r['facade_grids']} facade grids (needs {rules.FACADE_MIN_GRIDS})"
                     for r in rooms.values() if r["type"] in rules.HABITABLE and r["facade_grids"] < rules.FACADE_MIN_GRIDS]
    # entry room
    votes = defaultdict(int)
    for (i, j, sd) in door_sides:
        if (i, j) in owner:
            votes[owner[(i, j)]] += 1
    entry = max(votes, key=lambda k: (votes[k], k)) if votes else None
    # shared walls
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
    # explicit doors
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
    # access (R8/R9): rooms are entered from a reachable hub, through the explicit door if given
    access_fail = []
    hubs = {c for c, r in rooms.items() if r["type"] in rules.HUBS}
    for c in rooms:
        r = rooms[c]
        r["door"] = None
        r["entered_from"] = None
    reach = set()
    # Rule (a), Martin 2026-10-02: an entrance into an Open kitchen zone counts as entering the living room or studio
    # the zone opens onto (shared straight run >= R10 edge); the zone is not a hub for other rooms.
    entry_via = None
    if rules.ENTRY_INTO_OPEN_KITCHEN and entry is not None and rooms[entry]["type"] == "Open kitchen":   # R11 (2026-10-07): off by default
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
    for c, r in rooms.items():
        if r["type"] != "Open kitchen":
            continue
        living = [b for b in adj[c] if rooms[b]["type"] in ("Living room", "Studio")]
        best = max((adj[c][b][3] - adj[c][b][2] for b in living), default=0)
        if best < rules.OPEN_KITCHEN_ZONE_LIVING_EDGE_GRIDS:
            access_fail.append(f"R10 open kitchen '{c}' shares {best} grids with the living room/studio "
                               f"(needs a straight run of {rules.OPEN_KITCHEN_ZONE_LIVING_EDGE_GRIDS})")
    for c, r in rooms.items():
        r["polygon_m"] = [[x * G, y * G] for x, y in r["polygon_g"]]
        r["furnisher_name"] = rules.FURNISHER_NAME[r["type"]]
        r["L"] = r.get("corners", 4) != 4
    res = {
        "rooms": rooms, "entry": entry, "open_kitchen": open_kitchen,
        "rule_fail": rule_fail + door_errs, "daylight_fail": daylight_fail, "access_fail": access_fail,
        "soft": soft, "strict_r4": strict_r4,
    }
    res["geometry_ok"] = not res["rule_fail"]
    res["daylight_ok"] = not daylight_fail
    res["access_ok"] = not access_fail
    return res

def _room_summary(rooms):
    return [{k: r.get(k) for k in ("char", "type", "area_m2", "bbox", "corners", "facade_grids", "entered_from")} for r in rooms.values()]

def furnish_layout(shape, res):
    req_rooms, doors, area_of = [], [], []
    for r in res["rooms"].values():
        if r["furnisher_name"] is None:
            continue
        req_rooms.append({"name": r["furnisher_name"], "polygon": [[round(x, 4), round(y, 4)] for x, y in r["polygon_m"]],
                          "windows": [[round(x, 4), round(y, 4)] for x, y in r["windows"]], "area": r["area_m2"],
                          "subtype": r["type"]})
        area_of.append((r["char"], r["type"], r["area_m2"]))
    for r in res["rooms"].values():
        if r["door"]:
            doors.append([round(r["door"][0], 4), round(r["door"][1], 4)])
    req = {"rooms": req_rooms, "doors": doors, "aptType": rules.APT_TYPE[shape["type"]]}
    out = furnish.furnish_one_with_geometry(req)
    rep = {"error": None, "rooms": [], "score": 0.0, "complete": False}
    if "rooms" not in out:
        rep["error"] = out.get("error", "no rooms in Furnisher output")
        return rep, out
    wsum = asum = 0.0
    complete = True
    for (ch, t, area), rm in zip(area_of, out["rooms"]):
        sc = rm.get("score") or 0.0
        steps = [(s["furnitureName"], s["optionCount"]) for s in rm.get("steps", [])]
        ok = ("error" not in rm) and bool(steps) and all(c >= 1 for _, c in steps)
        complete = complete and ok
        rep["rooms"].append({"char": ch, "type": t, "area_m2": area, "score": sc, "steps": steps, "ok": ok,
                             "error": rm.get("error"), "warnings": rm.get("warnings", [])})
        wsum += sc * area
        asum += area
    rep["score"] = round(wsum / asum, 2) if asum else 0.0
    rep["complete"] = complete
    return rep, out

def labels_of(shape, lay):
    W, H = shape["W"], shape["H"]
    out = ["."] * (W * H)
    for r, row in enumerate(lay["grid"]):
        y = H - 1 - r
        for x, ch in enumerate(row):
            if ch != "#":
                out[y * W + x] = rules.CODE[lay["legend"][ch]]
    return "".join(out)

def svg_to_png(svg, path, zoom=2.0):
    import fitz  # PyMuPDF
    doc = fitz.open(stream=svg.encode("utf-8"), filetype="svg")
    doc[0].get_pixmap(matrix=fitz.Matrix(zoom, zoom)).save(path)
