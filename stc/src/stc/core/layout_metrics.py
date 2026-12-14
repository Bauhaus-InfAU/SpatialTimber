"""Taken over from the research code: `optimizer_tasks_work/scripts/metrics.py` (sha256 9323eb98b36a6d29d2dba56f477f8ce8630c2f680b2ee22fc943950986061eda).

Rebuild R3 (decision H18): the closure of the names the studio and the archive call, copied byte for byte from the
source lines; only the imports of the other taken-over modules are rewritten (`stc.core`). Names: AXIS_NAME, DAYLIGHT_ROOMS, DAY_OR_SLEEP, G, HABITABLE, HALL_ROOMS, LIVING_ROOMS, METRICS_VERSION, OPPOSITE, SLEEP_ROOMS, WET_ROOMS, defaultdict, facade_segments, math, np, privacy_depths, r, ventilation_kind, visible_distance.
"""
from __future__ import annotations

import math

from collections import Counter, defaultdict

import numpy as np

from . import room_rules as rules

METRICS_VERSION = "t029-v8-3"   # v8-3 (H015, 2026-10-07): privacy measure (topological depth from the entrance)

G = 0.625

#: habitable rooms for daylight depth (T029 V8): living room, studio, bedrooms, children's rooms, a separate kitchen.
#: An open kitchen zone has no wall to its living room (E12 rule R10, E13 wall model), so it is merged into that room.
DAYLIGHT_ROOMS = {"Living room", "Studio", "Bedroom", "Children", "Kitchen"}

SLEEP_ROOMS = {"Bedroom", "Children"}

#: rooms whose passage breaks day/night zoning on the way to a bedroom (T029 V8)
DAY_OR_SLEEP = {"Living room", "Studio", "Kitchen", "Open kitchen", "Bedroom", "Children"}

HABITABLE = set(rules.HABITABLE)   # E10 rules.HABITABLE: Living room, Studio, Bedroom, Children, Kitchen

WET_ROOMS = {"Bathroom", "WC"}

HALL_ROOMS = {"Corridor"}          # E12 legend: the apartment's hallway / internal corridor is type "Corridor"

AXIS_NAME = {"S": "-y", "N": "+y", "W": "-x", "E": "+x"}

OPPOSITE = {"S": "N", "N": "S", "W": "E", "E": "W"}

def r(x, n=4):
    return None if x is None else round(float(x), n)

def visible_distance(cells, windows, step=G / 8.0):
    """Per cell centre (local grid units -> metres), the straight-line distance to the nearest point of any window
    segment of the space whose connecting segment stays inside the closed union of the space's cells; inf if none.
    cells: list of (i, j); windows: list of ((x1, y1), (x2, y2)) in metres (on the space's boundary)."""
    cset = set(cells)
    if not windows:
        return {c: math.inf for c in cells}
    # window sample points every G/4 (ends included)
    pts = []
    for (a, b) in windows:
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        n = max(1, int(round(L / (G / 4))))
        for k in range(n + 1):
            t = k / n
            pts.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
    P = np.array(pts)                                        # (m, 2)
    C = np.array([((i + 0.5) * G, (j + 0.5) * G) for i, j in cells])   # (n, 2)
    imin = min(i for i, _ in cells) - 1
    jmin = min(j for _, j in cells) - 1
    imax = max(i for i, _ in cells) + 2
    jmax = max(j for _, j in cells) + 2
    occ = np.zeros((imax - imin + 1, jmax - jmin + 1), dtype=bool)
    for i, j in cset:
        occ[i - imin, j - jmin] = True
    D = np.linalg.norm(C[:, None, :] - P[None, :, :], axis=2)  # (n, m)
    nsamp = int(math.ceil(D.max() / step)) + 1
    t = np.linspace(0.0, 1.0, nsamp)
    vis = np.ones(D.shape, dtype=bool)
    eps = 1e-7
    for tk in t:
        Q = C[:, None, :] + tk * (P[None, :, :] - C[:, None, :])   # (n, m, 2)
        gx = Q[..., 0] / G
        gy = Q[..., 1] / G
        # a point is inside the closed union if any cell whose closure contains it is in the set
        inside = np.zeros(D.shape, dtype=bool)
        for dx in (-eps, eps):
            for dy in (-eps, eps):
                ii = np.floor(gx + dx).astype(int) - imin
                jj = np.floor(gy + dy).astype(int) - jmin
                ii = np.clip(ii, 0, occ.shape[0] - 1)
                jj = np.clip(jj, 0, occ.shape[1] - 1)
                inside |= occ[ii, jj]
        vis &= inside
    Dv = np.where(vis, D, np.inf)
    best = Dv.min(axis=1)
    return {c: float(best[k]) for k, c in enumerate(cells)}

def facade_segments(cells, flag_of, min_grids=1):
    """Facade runs of a cell set as segments in local metres, with their outward side (S/N/W/E).
    flag_of(i, j, side) -> flag. Only runs of at least min_grids grids."""
    fs = defaultdict(list)   # (side, line) -> positions
    for (i, j) in cells:
        for s in "SNWE":
            if flag_of(i, j, s) == "facade":
                if s in "SN":
                    fs[(s, j + (1 if s == "N" else 0))].append(i)
                else:
                    fs[(s, i + (1 if s == "E" else 0))].append(j)
    out = []
    for (s, line), ps in fs.items():
        ps = sorted(set(ps))
        start = prev = ps[0]
        for p in ps[1:] + [None]:
            if p is None or p != prev + 1:
                a, b = start, prev + 1
                if b - a >= min_grids:
                    if s in "SN":
                        out.append({"side": s, "grids": b - a, "seg": ((a * G, line * G), (b * G, line * G))})
                    else:
                        out.append({"side": s, "grids": b - a, "seg": ((line * G, a * G), (line * G, b * G))})
                if p is not None:
                    start = p
            if p is not None:
                prev = p
    return out

LIVING_ROOMS = {"Living room", "Studio"}

def privacy_depths(rooms, merged_into):
    """Privacy (T029 V8, Martin 2026-10-07): topological depth of every room from the apartment entrance in the door graph
    of the checker (`entered_from`; every room has exactly one door to the room it is entered from, so the graph is a
    tree rooted at the entrance). The room the entrance opens into has depth 1; each further door adds 1. An Open
    kitchen zone is part of the living room or studio it opens onto (no wall, no door, rule R10), so it has that room's
    depth and is not a step (`merged_into`: zone char -> living room char).

    rooms: char -> {"type", "entered_from"}. Returns the entrance room, the depth per room, the living room or studio
    depth, the depth per Bedroom / Children room with min, mean and max, and `privacy_gradient`: every bedroom is deeper
    than the living room (None for an apartment without bedrooms or without a living room or studio). Higher bedroom
    depth = more private; no direction is claimed for the living room depth."""
    depth = {}

    def dep(c, stack=()):
        if c in depth:
            return depth[c]
        if c in stack:
            return None
        p = rooms[c].get("entered_from")
        if p == "entrance":
            v = 1
        elif p is None or p not in rooms:
            v = None
        else:
            pv = dep(p, stack + (c,))
            if pv is None:
                v = None
            elif merged_into.get(c) == p or merged_into.get(p) == c:
                v = pv          # an open kitchen zone and its living room / studio are one space
            else:
                v = pv + 1
        depth[c] = v
        return v

    for c in rooms:
        dep(c)
    entr = [c for c, rm in rooms.items() if rm.get("entered_from") == "entrance"]
    living = [depth[c] for c, rm in rooms.items() if rm["type"] in LIVING_ROOMS and depth[c] is not None]
    living_depth = min(living) if living else None
    beds = {c: depth[c] for c, rm in sorted(rooms.items()) if rm["type"] in SLEEP_ROOMS}
    bvals = [v for v in beds.values() if v is not None]
    if not beds or living_depth is None:
        grad = None
    else:
        grad = len(bvals) == len(beds) and all(v > living_depth for v in bvals)
    return {"entrance_room": entr[0] if entr else None, "entrance_room_type": rooms[entr[0]]["type"] if entr else None,
            "depth": {c: depth[c] for c in sorted(rooms)},
            "living_depth": living_depth, "bedroom_depths": beds, "n_bedrooms": len(beds),
            "bedroom_depth_min": min(bvals) if bvals else None,
            "bedroom_depth_mean": r(sum(bvals) / len(bvals), 4) if bvals else None,
            "bedroom_depth_max": max(bvals) if bvals else None,
            "privacy_gradient": grad,
            "unreachable_rooms": sorted(c for c, v in depth.items() if v is None)}

def ventilation_kind(dirs):
    """'none' (no window), 'single' (one outward direction), 'through' (two opposite directions present),
    'corner' (two or more directions, none opposite)."""
    dirs = set(dirs)
    if not dirs:
        return "none"
    if len(dirs) == 1:
        return "single"
    if any(OPPOSITE[d] in dirs for d in dirs):
        return "through"
    return "corner"
