"""Shafts: how many vertical service shafts a building needs, where they stand, and which appliance drains into which
(H312, review round 3 R48, settings IN84; the proposal `scratch/H312/proposal.md`).

Plain data in, plain data out, numpy only, so the studio's Performance panel and a later design search (step 2 ranks
subdivisions, step 3 chooses interiors) call the same function. Everything is in world metres of the building's plan
(x right, y up), the same frame on every storey.

The model (proposal section 2, IN84):
- an appliance (WC, washbasin, shower, bathtub) is the rectangle the furnisher drew; the kitchen sink may stand anywhere
  in its kitchen, so the kitchen is its kitchen room's polygon (the room of type Kitchen or Open kitchen that holds the
  counter; the counter's rectangle when there is none); the distance to a shaft is orthogonal (|dx| + |dy|, pipes run
  along walls) from the nearest point of that rectangle or polygon (0 inside it);
- each kind has a soft reach (a normal unventilated connecting pipe in the floor build-up or the pre-wall) and a hard
  reach (possible with effort: a vent, a deeper fill); beyond the hard reach it is not served;
- a shaft is a small box at a wall: the candidates are the positions along every wall of every storey (rooms of the
  placed interiors, apartment outlines, the building's outline and cores) on the 0.625 m grid along the wall, its ends
  included; inside the outline and not inside a core; one straight stack at the same place on every storey;
- on a storey a shaft serves only the apartments it touches (inside or on their outline: each pipe stays in its own
  apartment; a shaft on a party wall serves both sides);
- a shaft must stand at a wall on every storey it passes through (IN135, 2026-12-09: a stack through the middle
  of a room on another storey is forbidden); a position free of every wall on some storey is no candidate. Inside an
  apartment without an interior that is unknown, not free, so it stays allowed until that interior is drawn. The
  earlier rule (noted, not forbidden) stays available as params {"free": "allow"}.

Two versions:
- the building: the fewest shared stacks for the whole building (greedy cover, lower bound, branch and bound, then drop,
  merge and move with the fewest free-standing storeys, fewest long pipes and the shortest pipes);
- each apartment on its own (`own`): its own fewest shafts at its own walls with no sharing, on its storey only (the
  stack does not apply to one apartment); this is what a comparison of one apartment's layouts uses
  (`analyse_apartment`).

    analyse(building, params=None) -> result      (see `analyse`)
    analyse_apartment(apartment, params=None) -> {count, optimal, at, beyond, ms}
"""
from __future__ import annotations

import math
import time

import numpy as np

G = 0.625
VERSION = "shafts@4"

# the furnisher's piece names -> the appliance kinds of the model; anything else is not drained
KIND_OF = {"Toilet": "wc", "Sinc": "basin", "Sinc112": "basin", "Shower": "shower", "Bathtube": "bath",
           "Bathtube160": "bath", "Kitchen": "sink", "Washing machine": "washer", "WashingMachine": "washer"}
KIND_WORDS = {"wc": "WC", "basin": "washbasin", "shower": "shower", "bath": "bathtub", "sink": "kitchen",
              "washer": "washing machine"}
# soft and hard reach in metres (proposal section 2, IN84): the WC runs only in its pre-wall (2.5 m), 4 m is the norm's
# limit for an unventilated connecting pipe; DN 40 and DN 50 pipes in a 100 mm fill at 1 % reach 6.0 and 5.0 m
REACH = {"wc": (2.5, 4.0), "basin": (4.0, 6.0), "shower": (4.0, 5.0), "bath": (4.0, 5.0), "sink": (4.0, 5.0),
         "washer": (4.0, 5.0)}
KITCHEN_ROOMS = ("Kitchen", "Open kitchen")

# IN114 (T025, 2026-12-08, rule C of the shaft bench): every pipe stays within its fixture's soft reach (limit
# "soft"; a fixture farther away needs another shaft) and the kitchen is measured to the counter the furnisher drew
# (kitchen "counter"). The rule before, IN84: limit "hard" (the soft reach only breaks ties) and kitchen "area" (the
# nearest point of the whole kitchen room).
DEFAULTS = {"grid": G, "reach": REACH, "free_cost": 0.1, "soft_gain": 0.25, "exact_s": 0.03, "own_exact_s": 0.005,
            "kitchen": "counter", "limit": "soft", "free": "forbid"}
EPS = 0.05          # the offset at which a candidate looks into the four quadrants around it (which apartment it touches)
TOL = 1e-3          # on a wall: within a millimetre of it


# ------------------------------------------------------------------------------------------------ geometry --

def _edge_arrays(rings):
    """The edges of the rings as arrays (ax, ay, bx, by), each ring closed."""
    e = _edges(rings)
    if not e:
        return None
    a = np.array(e, dtype=float)
    return a[:, 0], a[:, 1], a[:, 2], a[:, 3]


def _contains(rings, xs, ys) -> np.ndarray:
    """Whether each point (xs, ys) lies inside the rings (even-odd over all rings), vectorised over points and edges."""
    xs = np.asarray(xs, dtype=float)
    ys = np.asarray(ys, dtype=float)
    E = _edge_arrays(rings)
    if E is None or not xs.size:
        return np.zeros(xs.shape, dtype=bool)
    xi, yi, xj, yj = E
    keep = yi != yj
    xi, yi, xj, yj = xi[keep], yi[keep], xj[keep], yj[keep]
    px, py = xs.reshape(-1, 1), ys.reshape(-1, 1)
    cross = ((yi > py) != (yj > py)) & (px < (xj - xi) * (py - yi) / (yj - yi) + xi)
    return (cross.sum(axis=1) % 2 == 1).reshape(xs.shape)


def _xy(p):
    return (float(p["x"]), float(p["y"])) if isinstance(p, dict) else (float(p[0]), float(p[1]))


def _norm_rings(rings) -> list:
    return [[_xy(p) for p in r] for r in rings or [] if r]


def _edges(rings) -> list:
    """The edges (ax, ay, bx, by) of the rings (closed, a repeated first point dropped)."""
    out = []
    for r in rings or []:
        pts = list(r)
        if len(pts) >= 2 and pts[0] == pts[-1]:
            pts = pts[:-1]
        n = len(pts)
        if n < 2:
            continue
        for i in range(n):
            (ax, ay), (bx, by) = pts[i], pts[(i + 1) % n]
            if (ax, ay) != (bx, by):
                out.append((ax, ay, bx, by))
    return out


def _bbox(rings):
    pts = [p for r in rings for p in r]
    if not pts:
        return None
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return min(xs), min(ys), max(xs), max(ys)


def _l1_to_box(X, Y, b) -> np.ndarray:
    dx = np.maximum(np.maximum(b[0] - X, X - b[2]), 0.0)
    dy = np.maximum(np.maximum(b[1] - Y, Y - b[3]), 0.0)
    return dx + dy


def _l1_to_rings(X, Y, rings) -> np.ndarray:
    """Orthogonal distance |dx| + |dy| from each point to the region of the rings (0 inside): along an edge the distance
    is convex and piecewise linear, so its minimum lies at an end or where the edge passes the point's x or y
    (vectorised over points and edges)."""
    X = np.asarray(X, dtype=float)
    Y = np.asarray(Y, dtype=float)
    E = _edge_arrays(rings)
    if E is None or not X.size:
        return np.full(X.shape, np.inf)
    ax, ay, bx, by = E
    ex, ey = bx - ax, by - ay
    px, py = X.reshape(-1, 1), Y.reshape(-1, 1)
    best = np.minimum(np.abs(ax - px) + np.abs(ay - py), np.abs(bx - px) + np.abs(by - py))
    with np.errstate(divide="ignore", invalid="ignore"):
        for t in (np.where(ex != 0, (px - ax) / np.where(ex != 0, ex, 1.0), 0.0),
                  np.where(ey != 0, (py - ay) / np.where(ey != 0, ey, 1.0), 0.0)):
            t = np.clip(t, 0.0, 1.0)
            best = np.minimum(best, np.abs(ax + t * ex - px) + np.abs(ay + t * ey - py))
    out = best.min(axis=1)
    out[_contains(rings, X.reshape(-1), Y.reshape(-1))] = 0.0
    return out.reshape(X.shape)


def nearest_point(x: float, y: float, app: dict) -> tuple[float, float]:
    """The point of an appliance's region (its kitchen polygon or its rectangle) nearest to (x, y) by |dx| + |dy|."""
    if app.get("area"):
        rings = app["area"]
        if _contains(rings, np.array([x]), np.array([y]))[0]:
            return x, y
        best, at = math.inf, (x, y)
        for ax, ay, bx, by in _edges(rings):
            ex, ey = bx - ax, by - ay
            ts = [0.0, 1.0] + ([min(1.0, max(0.0, (x - ax) / ex))] if ex else []) + ([min(1.0, max(0.0, (y - ay) / ey))] if ey else [])
            for t in ts:
                px, py = ax + t * ex, ay + t * ey
                d = abs(px - x) + abs(py - y)
                if d < best - 1e-12:
                    best, at = d, (px, py)
        return at
    x0, y0, x1, y1 = app["box"]
    return min(max(x, x0), x1), min(max(y, y0), y1)


# ---------------------------------------------------------------------------------------------- appliances --

def _box(lines) -> tuple | None:
    xs, ys = [], []
    for ln in lines or []:
        for q in ln.get("points") or []:
            xs.append(float(q[0]))
            ys.append(float(q[1]))
    return (min(xs), min(ys), max(xs), max(ys)) if xs else None


def appliances_of(pieces, rooms=None) -> list[dict]:
    """The drained appliances among furniture pieces ({room, name, lines}): [{kind, name, room, box, area?}]. With the
    apartment's `rooms` ([{key, type, name, rings}]) the kitchen gets its `area`: the rings of the kitchen room (type
    Kitchen or Open kitchen) that holds the counter's centre (`area_room` its key), so the sink may stand anywhere in it."""
    kitchens = [r for r in rooms or [] if r.get("type") in KITCHEN_ROOMS]
    out = []
    for pc in pieces or []:
        k = KIND_OF.get(pc.get("name"))
        if not k:
            continue
        b = pc.get("box") or _box(pc.get("lines"))
        if not b:
            continue
        a = {"kind": k, "name": pc.get("name"), "room": pc.get("room"), "box": tuple(float(v) for v in b)}
        if k == "sink" and kitchens:
            cx, cy = (a["box"][0] + a["box"][2]) / 2, (a["box"][1] + a["box"][3]) / 2
            for r in kitchens:
                rings = _norm_rings(r.get("rings"))
                if rings and _contains(rings, np.array([cx]), np.array([cy]))[0]:
                    a.update(area=[[list(p) for p in rg] for rg in rings], area_room=r.get("key"), room=r.get("name") or a["room"])
                    break
        out.append(a)
    return out


# -------------------------------------------------------------------------------------------- candidates --

def _grid_steps(lo, hi, g):
    """The grid values k g in [lo, hi] (vectorised over arrays lo, hi): (segment index per value, value)."""
    k0 = np.ceil(lo / g - 1e-6).astype(np.int64)
    k1 = np.floor(hi / g + 1e-6).astype(np.int64)
    n = np.maximum(k1 - k0 + 1, 0)
    idx = np.repeat(np.arange(len(lo)), n)
    offs = np.arange(int(n.sum())) - np.repeat(np.cumsum(n) - n, n)
    return idx, (k0[idx] + offs) * g


def _wall_points(segs: np.ndarray, g: float) -> np.ndarray:
    """The positions along the walls `segs` (E, 4): on the grid along each wall (the wall's own coordinate as it is) and
    each wall's ends; an oblique wall every g along it. Unique to the millimetre."""
    if not len(segs):
        return np.zeros((0, 2))
    ax, ay, bx, by = segs.T
    hor = np.abs(ay - by) < 1e-9
    ver = np.abs(ax - bx) < 1e-9
    parts = [segs[:, :2], segs[:, 2:]]
    h = hor & ~ver
    i, v = _grid_steps(np.minimum(ax[h], bx[h]), np.maximum(ax[h], bx[h]), g)
    parts.append(np.stack([v, ay[h][i]], axis=1))
    w = ver & ~hor
    i, v = _grid_steps(np.minimum(ay[w], by[w]), np.maximum(ay[w], by[w]), g)
    parts.append(np.stack([ax[w][i], v], axis=1))
    for s in segs[~hor & ~ver]:
        L = math.hypot(s[2] - s[0], s[3] - s[1])
        t = np.linspace(0.0, 1.0, max(2, int(L / g) + 1))
        parts.append(np.stack([s[0] + t * (s[2] - s[0]), s[1] + t * (s[3] - s[1])], axis=1))
    pts = np.concatenate(parts)
    key = np.round(pts * 1000).astype(np.int64)
    one = (key[:, 0] + (1 << 30)) * (1 << 31) + (key[:, 1] + (1 << 30))     # x and y in mm, one sortable key
    _u, first = np.unique(one, return_index=True)
    return pts[np.sort(first)]


def _on_walls(P: np.ndarray, segs: np.ndarray) -> np.ndarray:
    """Whether each point of P (N, 2) lies on one of the walls `segs` (E, 4), to the millimetre: the axis-parallel walls
    of each direction are merged per line into intervals and looked up by one sorted search (no N x E matrix); an oblique
    wall by its distance."""
    out = np.zeros(len(P), dtype=bool)
    if not len(segs) or not len(P):
        return out
    X, Y = P[:, 0], P[:, 1]
    ax, ay, bx, by = segs.T
    BIG = 1e7       # a line's key (mm) times BIG plus the position along it (mm): one sortable number
    for line_c, a0, a1, mask, q_line, q_along in (
            (ay, np.minimum(ax, bx), np.maximum(ax, bx), (np.abs(ay - by) < 1e-9) & (np.abs(ax - bx) >= 1e-9), Y, X),
            (ax, np.minimum(ay, by), np.maximum(ay, by), (np.abs(ax - bx) < 1e-9) & (np.abs(ay - by) >= 1e-9), X, Y)):
        if not mask.any():
            continue
        key = np.round(line_c[mask] * 1000)
        lo = key * BIG + a0[mask] * 1000
        hi = key * BIG + a1[mask] * 1000
        o = np.argsort(lo, kind="stable")
        lo, hi = lo[o], hi[o]
        reach_ = np.maximum.accumulate(hi)
        start = np.ones(len(lo), dtype=bool)
        start[1:] = lo[1:] > reach_[:-1] + 1.0          # a gap of more than a millimetre starts a new interval
        st = np.nonzero(start)[0]
        m_lo = lo[st]
        m_hi = np.maximum.reduceat(hi, st)
        q = np.round(q_line * 1000) * BIG + q_along * 1000
        j = np.searchsorted(m_lo, q + 1.0, side="right") - 1
        ok = j >= 0
        jj = np.where(ok, j, 0)
        out |= ok & (q <= m_hi[jj] + 1.0)
    for sx0, sy0, sx1, sy1 in segs[(np.abs(ay - by) >= 1e-9) & (np.abs(ax - bx) >= 1e-9)]:
        ex, ey = sx1 - sx0, sy1 - sy0
        t = np.clip(((X - sx0) * ex + (Y - sy0) * ey) / (ex * ex + ey * ey), 0.0, 1.0)
        out |= np.hypot(sx0 + t * ex - X, sy0 + t * ey - Y) <= TOL
    return out


def _padded_edges(polys: list) -> np.ndarray:
    """The edges of several regions (each a list of rings) as one array (K, E, 4), a shorter one padded with a point at
    its first corner (it neither crosses a ray nor lies nearer than the region's own corner)."""
    lists = [_edges(r) for r in polys]
    E = max([len(x) for x in lists] + [1])
    out = np.zeros((len(polys), E, 4))
    for k, x in enumerate(lists):
        if x:
            out[k, :len(x)] = x
            out[k, len(x):] = (x[0][0], x[0][1], x[0][0], x[0][1])
        else:
            out[k] = np.nan
    return out


def _contains_pairs(px, py, EA) -> np.ndarray:
    """Whether point m lies inside region m (EA (M, E, 4) the region's edges per point), even-odd."""
    xi, yi, xj, yj = EA[..., 0], EA[..., 1], EA[..., 2], EA[..., 3]
    px, py = px[:, None], py[:, None]
    flat = yi == yj
    with np.errstate(divide="ignore", invalid="ignore"):
        xc = (xj - xi) * (py - yi) / np.where(flat, 1.0, yj - yi) + xi
    cross = ~flat & ((yi > py) != (yj > py)) & (px < xc)
    return cross.sum(axis=1) % 2 == 1


def _l1_pairs(px, py, EA) -> np.ndarray:
    """|dx| + |dy| from point m to region m (EA (M, E, 4)), 0 inside: the minimum over the region's edges at their ends
    and where an edge passes the point's x or y."""
    ax, ay, bx, by = EA[..., 0], EA[..., 1], EA[..., 2], EA[..., 3]
    ex, ey = bx - ax, by - ay
    X, Y = px[:, None], py[:, None]
    best = np.minimum(np.abs(ax - X) + np.abs(ay - Y), np.abs(bx - X) + np.abs(by - Y))
    with np.errstate(divide="ignore", invalid="ignore"):
        for t in ((X - ax) / np.where(ex != 0, ex, 1.0) * (ex != 0), (Y - ay) / np.where(ey != 0, ey, 1.0) * (ey != 0)):
            t = np.clip(t, 0.0, 1.0)
            best = np.minimum(best, np.abs(ax + t * ex - X) + np.abs(ay + t * ey - Y))
    out = best.min(axis=1)
    out[_contains_pairs(px, py, EA)] = 0.0
    return out


def _touch_matrix(P: np.ndarray, regions: list) -> np.ndarray:
    """(N, K): whether candidate n touches region k (on its outline or inside it), all pairs at once (only the pairs
    within the region's box are tested)."""
    out = np.zeros((len(P), len(regions)), dtype=bool)
    if not regions or not len(P):
        return out
    bb = np.array([_bbox(r) or (np.nan,) * 4 for r in regions], dtype=float)
    near = ((P[:, :1] >= bb[None, :, 0] - EPS) & (P[:, :1] <= bb[None, :, 2] + EPS)
            & (P[:, 1:2] >= bb[None, :, 1] - EPS) & (P[:, 1:2] <= bb[None, :, 3] + EPS))
    pi, pk = np.nonzero(near)
    if not len(pi):
        return out
    EA = _padded_edges(regions)[pk]
    px, py = P[pi, 0], P[pi, 1]
    ax, ay, bx, by = EA[..., 0], EA[..., 1], EA[..., 2], EA[..., 3]
    ex, ey = bx - ax, by - ay
    L2 = ex * ex + ey * ey
    with np.errstate(divide="ignore", invalid="ignore"):
        t = np.clip(((px[:, None] - ax) * ex + (py[:, None] - ay) * ey) / np.where(L2 > 0, L2, 1.0), 0.0, 1.0)
    on = (np.abs(ax + t * ex - px[:, None]) <= TOL) & (np.abs(ay + t * ey - py[:, None]) <= TOL)
    hit = on.any(axis=1) | _contains_pairs(px, py, EA)        # on its outline, or inside it
    out[pi[hit], pk[hit]] = True
    return out


def _touching(P: np.ndarray, rings) -> np.ndarray:
    """Whether each point touches the region of the rings: one of the four points EPS around it lies inside (tested only
    within the rings' box)."""
    out = np.zeros(len(P), dtype=bool)
    bb = _bbox(rings)
    if bb is None or not len(P):
        return out
    near = (P[:, 0] >= bb[0] - EPS) & (P[:, 0] <= bb[2] + EPS) & (P[:, 1] >= bb[1] - EPS) & (P[:, 1] <= bb[3] + EPS)
    idx = np.nonzero(near)[0]
    if not len(idx):
        return out
    x, y = P[idx, 0], P[idx, 1]
    ox = np.array([-EPS, EPS, -EPS, EPS])
    oy = np.array([-EPS, -EPS, EPS, EPS])
    out[idx] = _contains(rings, x[:, None] + ox, y[:, None] + oy).any(axis=1)
    return out


def _within(P: np.ndarray, rings) -> np.ndarray:
    """Whether each point lies inside the rings with all four points EPS around it (inside, not on the edge)."""
    ox = np.array([-EPS, EPS, -EPS, EPS])
    oy = np.array([-EPS, -EPS, EPS, EPS])
    return _contains(rings, P[:, :1] + ox, P[:, 1:2] + oy).all(axis=1)


# ------------------------------------------------------------------------------------------------ the analysis --

def analyse(building: dict, params: dict | None = None) -> dict:
    """The shafts of one building, shared (the building) and each apartment on its own.

    `building`: {outline: [rings], cores: [rings], storeys: [{apartments: [{id, rings, known, rooms: [{key, type, name,
    rings}], appliances: [{kind, room, room_key?, box: (x0, y0, x1, y1), area?: [rings]}]}]}]} in world metres, a ring
    as [[x, y], ...] or [{x, y}, ...]; `known` False for an apartment without an interior (its appliances unknown, not
    zero).

    Returns {version, count, lower_bound, optimal, storeys, apartments_known, apartments_total,
    shafts: [{id, x, y, storeys: [storeys it serves], apartments, free: [storeys where it stands free of every wall]}],
    appliances: [{apartment, storey, kind, room, room_key, name, box, area_room, shaft, run, band: soft | hard | beyond,
    at: shaft [x, y], from: nearest point of the appliance [x, y]}], apartments: {id: {storey, known, appliances, shafts,
    own}}, own: {id: {count, optimal, at, beyond}}, own_total, beyond_soft, beyond_hard, free_standing, run_total,
    run_max, stacks, demand, candidates, walls, ms, ms_building, ms_own}."""
    t0 = time.perf_counter()
    P_ = dict(DEFAULTS, **(params or {}))
    g = P_["grid"]
    reach = P_["reach"]
    outline = _norm_rings(building.get("outline"))
    cores = [_norm_rings([r])[0] for r in building.get("cores") or [] if r]
    storeys = building.get("storeys") or []
    S = len(storeys)

    apt_ids: list[str] = []
    apt_rings: list = []
    apt_st: list[int] = []
    apt_info: dict = {}
    apps = []
    segs_of: list[list] = [[] for _ in range(S)]
    shared = _edges(outline) + [e for r in cores for e in _edges([r])]
    for s, st in enumerate(storeys):
        segs_of[s].extend(shared)
        for a in st.get("apartments") or []:
            k = len(apt_ids)
            rings = _norm_rings(a.get("rings"))
            apt_ids.append(a["id"])
            apt_rings.append(rings)
            apt_st.append(s)
            known = bool(a.get("known", True))
            apt_info[a["id"]] = {"storey": s, "known": known, "appliances": 0}
            segs_of[s].extend(_edges(rings))
            if not known:
                continue
            for rm in a.get("rooms") or []:
                segs_of[s].extend(_edges(_norm_rings(rm.get("rings"))))
            for ap in a.get("appliances") or []:
                if ap.get("kind") not in reach:
                    continue
                x = dict(ap, apartment=a["id"], k=k, storey=s)
                if x.get("area") and P_["kitchen"] == "counter":
                    x.pop("area")
                    x.pop("area_room", None)
                elif x.get("area"):
                    x["area"] = _norm_rings(x["area"])
                apps.append(x)
                apt_info[a["id"]]["appliances"] += 1
    all_segs = np.array([e for s in range(S) for e in segs_of[s]], dtype=float).reshape(-1, 4)
    if not len(all_segs) or not apps:
        res = _empty(t0)
        res["storeys"] = S
        res["apartments_total"] = len(apt_info)
        res["apartments_known"] = sum(1 for v in apt_info.values() if v["known"])
        res["apartments"] = {i: dict(v, shafts=[], own=0 if v["known"] else None) for i, v in apt_info.items()}
        res["own"] = {i: {"count": 0, "optimal": True, "at": [], "beyond": 0} for i, v in apt_info.items() if v["known"]}
        return res

    # candidates: the positions along every wall, inside the outline, not inside a core
    P = _wall_points(all_segs, g)
    keep = np.ones(len(P), dtype=bool)
    if outline:
        keep &= _touching(P, outline)
    for r in cores:
        keep &= ~_within(P, [r])
    P = P[keep]
    n_walls = len(P)
    # which apartments each candidate touches, and on which storeys it stands at a wall
    T = _touch_matrix(P, apt_rings)
    W = np.stack([_on_walls(P, np.array(segs_of[s], dtype=float).reshape(-1, 4)) for s in range(S)], axis=1)
    unknown = np.array([not apt_info[i]["known"] for i in apt_ids], dtype=bool)
    st_arr = np.array(apt_st)
    in_unknown = np.zeros((len(P), S), dtype=bool)
    for k in np.nonzero(unknown)[0]:
        in_unknown[:, st_arr[k]] |= T[:, k]
    free = ~W & ~in_unknown                                                     # (candidates, storeys)

    # distances: to the rectangle, or to the kitchen's polygon
    X, Y = P[:, 0], P[:, 1]
    a_k = np.array([a["k"] for a in apps])
    may = T[:, a_k]
    # only the pairs that may count (the candidate touches the appliance's apartment); the rest stay out of reach
    box = np.array([a["box"] for a in apps], dtype=float)
    kc = [i for i, a in enumerate(apps) if a.get("area")]
    k_of = np.full(len(apps), -1)
    k_of[kc] = np.arange(len(kc))
    pi, pj = np.nonzero(may)
    d = np.empty(len(pi))
    isb = k_of[pj] < 0
    bi, bj = pi[isb], pj[isb]
    d[isb] = _l1_to_box(X[bi], Y[bi], (box[bj, 0], box[bj, 1], box[bj, 2], box[bj, 3]))
    if kc and (~isb).any():  # the kitchens: their polygons
        EA = _padded_edges([apps[i]["area"] for i in kc])
        d[~isb] = _l1_pairs(X[pi[~isb]], Y[pi[~isb]], EA[k_of[pj[~isb]]])
    D = np.full((len(P), len(apps)), np.inf)
    D[pi, pj] = d
    soft = np.array([reach[a["kind"]][0] for a in apps])
    hard = soft.copy() if P_["limit"] == "soft" else np.array([reach[a["kind"]][1] for a in apps])
    H = may & (D <= hard[None, :] + 1e-9)
    Sft = may & (D <= soft[None, :] + 1e-9)
    useful = H.any(axis=1)
    if P_["free"] == "forbid":       # IN135: at a wall on every storey, never through the middle of a room
        useful &= ~free.any(axis=1)
    P, X, Y, T, W, free, D, H, Sft = P[useful], X[useful], Y[useful], T[useful], W[useful], free[useful], D[useful], H[useful], Sft[useful]
    n_free = free.sum(axis=1)
    t_build = time.perf_counter()

    # the building: the fewest shared stacks
    chosen, lb, proved = _solve(H, Sft, D, n_free, P_, P_["exact_s"])
    assign = _assign(chosen, H, Sft, D)
    ms_building = (time.perf_counter() - t_build) * 1000

    # each apartment on its own: its own walls on its storey, its own appliances, no sharing
    t_own = time.perf_counter()
    own = {}
    for k, aid in enumerate(apt_ids):
        if not apt_info[aid]["known"]:
            continue
        cols = np.nonzero(a_k == k)[0]
        if not len(cols):
            own[aid] = {"count": 0, "optimal": True, "at": [], "beyond": 0}
            continue
        rows = np.nonzero(T[:, k] & W[:, apt_st[k]] & H[:, cols].any(axis=1))[0]
        Hk = H[np.ix_(rows, cols)]
        beyond = int((~Hk.any(axis=0)).sum()) if len(rows) else len(cols)
        if not len(rows):
            own[aid] = {"count": 0, "optimal": True, "at": [], "beyond": beyond}
            continue
        ch, lbk, pk = _solve(Hk, Sft[np.ix_(rows, cols)], D[np.ix_(rows, cols)], np.zeros(len(rows)), P_, P_["own_exact_s"], improve=False)
        own[aid] = {"count": len(ch), "optimal": bool(pk), "lower_bound": lbk,
                    "at": [[round(float(X[rows[c]]), 4), round(float(Y[rows[c]]), 4)] for c in ch], "beyond": beyond}
    ms_own = (time.perf_counter() - t_own) * 1000

    # results
    order = sorted(chosen, key=lambda c: (round(X[c], 3), round(Y[c], 3)))
    sid_of = {c: f"S{n + 1}" for n, c in enumerate(order)}
    app_out = []
    for i, a in enumerate(apps):
        c = assign[i]
        if c is None:
            run, band, shaft, at, fr = None, "beyond", None, None, None
        else:
            run = float(D[c, i])
            band = "soft" if Sft[c, i] else ("hard" if H[c, i] else "beyond")
            shaft, at = sid_of[c], [round(float(X[c]), 4), round(float(Y[c]), 4)]
            fr = [round(v, 4) for v in nearest_point(float(X[c]), float(Y[c]), a)]
        app_out.append({"apartment": a["apartment"], "storey": a["storey"], "kind": a["kind"], "room": a.get("room"),
                        "room_key": a.get("area_room") or a.get("room_key"), "name": a.get("name"),
                        "box": [round(v, 3) for v in a["box"]], "area_room": a.get("area_room"), "shaft": shaft,
                        "run": None if run is None else round(run, 3), "band": band, "at": at, "from": fr})
    users: dict = {c: set() for c in chosen}
    used_st: dict = {c: set() for c in chosen}
    for i, a in enumerate(apps):
        c = assign[i]
        if c is not None:
            users[c].add(a["apartment"])
            used_st[c].add(a["storey"])
    res_shafts = [{"id": sid_of[c], "x": round(float(X[c]), 4), "y": round(float(Y[c]), 4), "storeys": sorted(used_st[c]),
                   "apartments": sorted(users[c]), "free": [s for s in range(S) if free[c, s]]} for c in order]
    mine: dict = {}
    for n, a in enumerate(apps):
        if assign[n] is not None:
            mine.setdefault(a["apartment"], set()).add(sid_of[assign[n]])
    apts_out = {i: dict(v, shafts=sorted(mine.get(i, ())), own=own[i]["count"] if i in own else None) for i, v in apt_info.items()}
    runs = [a["run"] for a in app_out if a["run"] is not None]
    demand = {"per_storey": [sum(1 for a in apps if a["storey"] == s) for s in range(S)],
              "kinds": {k: sum(1 for a in apps if a["kind"] == k) for k in sorted({a["kind"] for a in apps})}}
    return {"version": VERSION, "count": len(chosen), "lower_bound": int(lb), "optimal": bool(proved),
            "storeys": S, "apartments_known": sum(1 for v in apt_info.values() if v["known"]),
            "apartments_total": len(apt_info), "shafts": res_shafts, "appliances": app_out, "apartments": apts_out,
            "own": own, "own_total": sum(o["count"] for o in own.values()),
            "beyond_soft": sum(1 for a in app_out if a["band"] == "hard"),
            "beyond_hard": sum(1 for a in app_out if a["band"] == "beyond"),
            "free_standing": sum(1 for s in res_shafts if s["free"]),
            "run_total": round(sum(runs), 2), "run_max": round(max(runs), 2) if runs else None,
            "stacks": {s["id"]: len(s["storeys"]) for s in res_shafts}, "demand": demand,
            "walls": n_walls, "candidates": int(len(X)), "ms_building": round(ms_building, 2), "ms_own": round(ms_own, 2),
            "ms": round((time.perf_counter() - t0) * 1000, 2)}


def analyse_apartment(apartment: dict, params: dict | None = None) -> dict:
    """One apartment on its own ({id, rings, known, rooms, appliances} as in `analyse`): its own fewest shafts at its own
    walls, no sharing. {count, optimal, at, beyond, ms}; the same numbers as `analyse(...)["own"][id]`."""
    t0 = time.perf_counter()
    res = analyse({"outline": [], "cores": [], "storeys": [{"apartments": [dict(apartment, known=True)]}]}, params)
    o = res["own"].get(apartment["id"], {"count": 0, "optimal": True, "at": [], "beyond": 0})
    return dict(o, ms=round((time.perf_counter() - t0) * 1000, 2))


def _empty(t0) -> dict:
    return {"version": VERSION, "count": 0, "lower_bound": 0, "optimal": True, "storeys": 0, "apartments_known": 0,
            "apartments_total": 0, "shafts": [], "appliances": [], "apartments": {}, "own": {}, "own_total": 0,
            "beyond_soft": 0, "beyond_hard": 0, "free_standing": 0, "run_total": 0.0, "run_max": None, "stacks": {},
            "demand": {"per_storey": [], "kinds": {}}, "walls": 0, "candidates": 0, "ms_building": 0.0, "ms_own": 0.0,
            "ms": round((time.perf_counter() - t0) * 1000, 2)}


# -------------------------------------------------------------------------------------------------- the search --

def _solve(H, Sft, D, n_free, P_, exact_s, improve=True) -> tuple[list, int, bool]:
    """(chosen candidates, lower bound, proved): greedy cover, the lower bound, branch and bound when they differ, then
    (for the building) drop, merge and move."""
    covered = ~H.any(axis=0)       # appliances no candidate can serve are left to the band "beyond"
    cost = 1.0 + P_["free_cost"] * n_free
    chosen = _greedy(H, Sft, cost, covered.copy(), P_["soft_gain"])
    lb = _lower_bound(H)
    proved = lb >= len(chosen)
    if not proved and exact_s > 0:
        better, proved = _exact(H, len(chosen), exact_s)
        if better is not None:
            chosen = better
    if improve:
        chosen = _improve(chosen, H, Sft, D, n_free)
    if proved:
        lb = len(chosen)
    return chosen, lb, proved


def _greedy(H, Sft, cost, covered, soft_gain) -> list:
    """Greedy weighted set cover: the candidate that newly serves the most appliances (soft ones a little more) per cost,
    until every appliance is served; the gains are kept up to date incrementally (one matrix-vector step per pick)."""
    W = H.astype(np.float64) + soft_gain * Sft.astype(np.float64)
    gain = W[:, ~covered].sum(axis=1)
    chosen = []
    while not covered.all():
        c = int(np.argmax(gain / cost))
        if gain[c] <= 0:
            break
        chosen.append(c)
        new = H[c] & ~covered
        covered |= H[c]
        gain -= W[:, new].sum(axis=1)
    return chosen


def _assign(chosen, H, Sft, D) -> list:
    """Each appliance to its nearest chosen shaft that serves it (within the soft reach first, then the hard); None
    when none does."""
    n = H.shape[1]
    if not chosen:
        return [None] * n
    ch = np.array(chosen)
    Dc = np.where(H[ch], D[ch], np.inf)
    key = Dc + np.where(Sft[ch], 0.0, 1000.0)
    best = np.argmin(key, axis=0)
    ok = np.isfinite(Dc[best, np.arange(n)])
    return [int(ch[b]) if k else None for b, k in zip(best, ok)]


def _score(c, idx, Sft, D, n_free) -> tuple:
    return (int(n_free[c]), int((~Sft[c, idx]).sum()), round(float(D[c, idx].sum()), 6))


def _best(fits, idx, Sft, D, n_free) -> int:
    """Among the candidates `fits`, the one serving the appliances `idx` with the fewest free-standing storeys, then the
    fewest beyond the soft reach, then the shortest pipes."""
    fits = np.asarray(fits)
    beyond = (~Sft[np.ix_(fits, idx)]).sum(axis=1)
    run = D[np.ix_(fits, idx)].sum(axis=1)
    order = np.lexsort((run, beyond, n_free[fits]))
    return int(fits[order[0]])


def _improve(chosen, H, Sft, D, n_free) -> list:
    """Drop shafts the others make redundant, merge two shafts into one candidate that serves all their appliances, then
    move each shaft to the candidate serving its appliances with the fewest free-standing storeys, fewest beyond the
    soft reach and the shortest pipes."""
    chosen = list(dict.fromkeys(chosen))
    need = H.any(axis=0)
    changed = True
    while changed:
        changed = False
        for c in sorted(chosen, key=lambda c: H[c].sum()):
            if c not in chosen:
                continue
            rest = [x for x in chosen if x != c]
            if rest and (H[rest].any(axis=0) | ~need).all():
                chosen = rest
                changed = True
        done = False
        for a in range(len(chosen)):
            for b in range(a + 1, len(chosen)):
                ca, cb = chosen[a], chosen[b]
                rest = [x for x in chosen if x not in (ca, cb)]
                others = H[rest].any(axis=0) if rest else np.zeros(H.shape[1], dtype=bool)
                excl = (H[ca] | H[cb]) & ~others & need
                fits = np.nonzero(H[:, excl].all(axis=1))[0]
                if len(fits):
                    idx = np.nonzero(excl)[0]
                    chosen = rest + [_best(fits, idx, Sft, D, n_free)]
                    changed = done = True
                    break
            if done:
                break
    for _ in range(2):
        moved = False
        for n, c in enumerate(list(chosen)):
            rest = [x for x in chosen if x != c]
            others = H[rest].any(axis=0) if rest else np.zeros(H.shape[1], dtype=bool)
            assign = _assign(chosen, H, Sft, D)
            mine = np.array([x == c for x in assign])
            must = (mine | (H[c] & ~others)) & need
            if not must.any():
                continue
            idx = np.nonzero(must)[0]
            fits = np.nonzero(H[:, must].all(axis=1))[0]
            best = _best(fits, idx, Sft, D, n_free)
            if best != c and _score(best, idx, Sft, D, n_free) < _score(c, idx, Sft, D, n_free):
                chosen[n] = int(best)
                moved = True
        if not moved:
            break
    return list(dict.fromkeys(chosen))


def _exact(H, upper: int, budget_s: float) -> tuple[list | None, bool]:
    """The fewest candidates serving every servable appliance, by branch and bound on bit sets: candidates whose
    appliances another serves too are left out (dominated), then the appliance with the fewest candidates is branched
    on, with the independent-set bound. Returns (candidates or None when none better than `upper` was found, proved):
    `proved` True when the search ended within `budget_s` seconds, so the count is the minimum."""
    need = H.any(axis=0)
    idx = np.nonzero(need)[0]
    Hn = H[:, idx]
    n = Hn.shape[1]
    if n == 0:
        return [], True
    packed = np.packbits(Hn, axis=1)
    _u, first = np.unique(packed, axis=0, return_index=True)
    first = np.sort(first)
    U = Hn[first].astype(np.float32)
    size = U.sum(axis=1)
    inter = U @ U.T
    sub = (inter >= size[:, None] - 0.5) & (size[None, :] > size[:, None])
    keep = first[~sub.any(axis=1) & (size > 0)]
    weights = 1 << np.arange(n, dtype=object)
    cols = [int(sum(weights[Hn[c]])) for c in keep]
    by_el = [[k for k, m in enumerate(cols) if m >> e & 1] for e in range(n)]
    compat = [0] * n
    for m in cols:
        b = m
        while b:
            low = b & -b
            e = low.bit_length() - 1
            compat[e] |= m
            b ^= low
    order_el = sorted(range(n), key=lambda e: bin(compat[e]).count("1"))
    full = (1 << n) - 1
    t_end = time.perf_counter() + budget_s
    best = {"n": upper, "set": None}
    state = {"timeout": False, "nodes": 0}

    def lb(unc: int) -> int:
        k = 0
        for e in order_el:
            if unc >> e & 1:
                k += 1
                unc &= ~compat[e]
                if not unc:
                    break
        return k

    def go(unc: int, picked: list) -> None:
        state["nodes"] += 1
        if state["nodes"] % 256 == 0 and time.perf_counter() > t_end:
            state["timeout"] = True
        if state["timeout"]:
            return
        if not unc:
            if len(picked) < best["n"]:
                best["n"], best["set"] = len(picked), list(picked)
            return
        if len(picked) + lb(unc) >= best["n"]:
            return
        e = min((e for e in range(n) if unc >> e & 1), key=lambda e: len(by_el[e]))
        for k in sorted(by_el[e], key=lambda k: -bin(cols[k] & unc).count("1")):
            picked.append(k)
            go(unc & ~cols[k], picked)
            picked.pop()
            if state["timeout"]:
                return

    go(full, [])
    found = [int(keep[k]) for k in best["set"]] if best["set"] is not None else None
    return found, not state["timeout"]


def _lower_bound(H) -> int:
    """Appliances that no candidate serves together each need a shaft of their own: a greedy independent set in the
    graph of appliances that some candidate serves together (smallest degree first) gives a lower bound on the count."""
    need = H.any(axis=0)
    Hn = H[:, need].astype(np.float32)
    if Hn.shape[1] == 0:
        return 0
    K = (Hn.T @ Hn) > 0
    alive = np.ones(K.shape[0], dtype=bool)
    n = 0
    while alive.any():
        idx = np.nonzero(alive)[0]
        deg = K[np.ix_(idx, idx)].sum(axis=1)
        v = int(idx[np.argmin(deg)])
        n += 1
        alive &= ~K[v]
        alive[v] = False
    return n
