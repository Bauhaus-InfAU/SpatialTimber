"""One interior's plan, furniture and measures as the apps read them, measured by stc: no state, no store.

Used by the Apartment Archive (on the stored interiors) and the Layout Generator (on generated ones), so both show a plan
the same way.
- `plan_of(rec)`: the plan in metres (y up) as the shared plan drawing needs it: the clear rooms (`stc.plan2.clear_room`),
  windows, doors, the outline's wall runs with their kinds (`wall_runs`), the stored measures (area, furniture score).
- `furniture_of(brief, plan)`: the Furnisher run by `stc.floorplan.tools.run_measure`, its pieces' linework.
- `summary_row(iid, rec)`: the row the Explore plot reads from the stored measures (area, hall share, windows, ...).
- `summary_of(...)`: the further values (efficiency, daylight, walk-through rooms, kitchen, wet rooms, shafts);
  `detail_of(...)`: what the selected plan draws for each of them (daylight cells, access routes, shafts, ...).
- `outline_rings(plan)`: the apartment's outline rings in metres.

Engines used: `stc.plan2`, `stc.floorplan.tools` (run_measure, compute_measures, daylight_spaces), `stc.archive.doors`,
`stc.evals.shafts`. Walk-through rooms are the engine's own (plan2 judges spaces).
"""
from __future__ import annotations

import heapq
import json

G = 0.625
PANEL_M = 0.15
CELL = G * G
DAY = ("Living room", "Studio", "Bedroom", "Children")
DARK_M = 3.75
DETAIL_VERSION = 4   # one interior's detail (2: the open kitchen's side; 3: open kitchens merged by their opening; 4: their windows joined)

# public room names (English, short) and the ui room group of each archive room type
ROOM_NAME = {"Living room": "Living", "Bedroom": "Bedroom", "Children": "Child", "Kitchen": "Kitchen",
             "Open kitchen": "Kitchen", "Bathroom": "Bath", "WC": "WC", "Corridor": "Hall", "Studio": "Studio"}
TYPES = ("1r", "2r", "3r", "4r", "5r")


def _num(v):
    return None if v is None else float(v)


# ------------------------------------------------------------------------------------------------ the row --
def outline_key(rec: dict) -> str | None:
    src = ((rec["brief"].get("extra") or {}).get("source") or {}).get("value") or {}
    return src.get("outline_key")


def _kitchen_hosts(rooms: dict, open_to: dict) -> dict:
    """{open kitchen: the living room or studio it opens onto} by the checker's openings (`_day_spaces` says why)."""
    out = {}
    for c, k in rooms.items():
        if k.get("type") != "Open kitchen":
            continue
        host = next((o for o in open_to.get(c, []) if rooms.get(o, {}).get("type") in ("Living room", "Studio")), None)
        if host is not None:
            out[c] = host
    return out


def _window_count(rooms: list) -> int:
    """The windows of an interior as the stored measure counts them (`windows_wm1`: each facade run of a room of at
    least 2 grids, 1.25 m, is one window), except that an open kitchen and the room it opens onto are one space: a run
    that goes on across the line between them is one window, not two (813 interiors counted one twice)."""
    by = {r["char"]: r for r in rooms}
    hosts = _kitchen_hosts(by, {c: ((r.get("plan2") or {}).get("open_to") or []) for c, r in by.items()})
    groups: dict = {}
    for c in by:
        groups.setdefault(hosts.get(c, c), []).append(c)
    n = 0
    for members in groups.values():
        if len(members) == 1:
            n += int(by[members[0]].get("windows_wm1") or 0)
            continue
        lines: dict = {}
        for c in members:
            for o, line, a, b in by[c].get("facade_runs") or []:
                lines.setdefault((o, line), []).append((a, b))
        for iv in lines.values():
            iv.sort()
            lo, hi = iv[0]
            for a, b in iv[1:]:
                if a <= hi:
                    hi = max(hi, b)
                else:
                    n += hi - lo >= 2
                    lo, hi = a, b
            n += hi - lo >= 2
    return n


def summary_row(iid: str, rec: dict) -> dict | None:
    """The Explore plot's row of one interior, from its stored measures (None: not a typed apartment with an area)."""
    m = rec["meas"]
    a = m.get("apartment") or {}
    area = _num(a.get("area_m2"))
    if not area or a.get("type") not in TYPES:
        return None
    rooms = m.get("rooms") or []
    hall = sum(float(r["area_m2"]) for r in rooms if r["type"] == "Corridor")
    win = _window_count(rooms)
    hab = [r for r in rooms if r["type"] not in ("Corridor", "Bathroom", "WC")]
    fac = sum(1 for r in hab if float(r.get("facade_grids") or 0) > 0)
    furn = ((a.get("furn2") or {}).get("score"))
    plan = rec["plan"]
    return {"id": iid, "type": a["type"], "area": round(area, 2), "rooms": int(a.get("n_rooms") or len(rooms)),
            "furn": None if furn is None else round(float(furn), 2),
            "hall": round(hall / area, 4), "win": round(win / area * 10, 3),
            "fac": round(fac / len(hab), 3) if hab else None,
            "outline": outline_key(rec), "w": len(plan["grid"][0]) * G, "h": len(plan["grid"]) * G,
            "studio": (rec["brief"].get("project") or "") != "SpatialTimber archive"}


# ------------------------------------------------------------------------------------------------ the plan --
def wall_runs(edges: list) -> list[dict]:
    """The outline's sides as runs on the grid lines (metres, y up) with their kind: what `kindFromRuns` of ui reads."""
    runs = []
    for e in edges or []:
        s, ln, a, b = e["side"], e["line"] * G, e["from"] * G, e["to"] * G
        if s in ("N", "S"):
            runs.append({"kind": e["kind"], "a": [a, ln], "b": [b, ln]})
        else:
            runs.append({"kind": e["kind"], "a": [ln, a], "b": [ln, b]})
    return runs


def _moved_in(pt, poly):
    """A window point on the centre line moved onto the nearest face of the clear room (half a panel)."""
    best, bd = list(pt), 1e9
    for k in range(len(poly)):
        (x1, y1), (x2, y2) = poly[k], poly[(k + 1) % len(poly)]
        dx, dy = x2 - x1, y2 - y1
        l2 = dx * dx + dy * dy or 1.0
        t = max(0.0, min(1.0, ((pt[0] - x1) * dx + (pt[1] - y1) * dy) / l2))
        fx, fy = x1 + dx * t, y1 + dy * t
        d = (fx - pt[0]) ** 2 + (fy - pt[1]) ** 2
        if d < bd:
            bd, best = d, [round(fx, 4), round(fy, 4)]
    return best


def plan_of(rec: dict, plan: dict | None = None, brief: dict | None = None, meas: dict | None = None) -> dict:
    """A plan (`plan2` form, y up) as the drawing needs it. `rec` gives the stored plan, brief and measures; a stretched
    or placed plan passes its own `plan` and `brief` (then the stored room measures may be missing)."""
    import stc.plan2 as P2
    plan = plan or rec["plan"]
    brief = brief or rec["brief"]
    m = meas if meas is not None else rec.get("meas") or {}
    model = P2.read(plan)
    ds = model.door_sides()
    jn = P2.joints(model, ds)
    by = {r["char"]: r for r in m.get("rooms") or []}
    # the light space each room belongs to: an open kitchen shares the one of the living room it opens onto
    hosts = _kitchen_hosts(by, {c: ((r.get("plan2") or {}).get("open_to") or []) for c, r in by.items()})
    rooms = []
    for ch, typ in sorted(plan["legend"].items()):
        try:
            cr = P2.clear_room(model, ch, PANEL_M, ds, jn)
        except Exception:  # noqa: BLE001  (a room the model cannot read is left out)
            continue
        outer = [lp for lp in cr["loops"] if _signed(lp) > 0]
        if not outer:
            continue
        loop = max(outer, key=_signed)
        poly = [[round(x * G, 4), round(y * G, 4)] for x, y in loop]
        r = by.get(ch) or {}
        wins = [_moved_in(w, poly) for w in (_lst(r.get("windows_m")))]
        furn = (r.get("furn2") or {}) if isinstance(r.get("furn2"), dict) else {}
        rooms.append({"id": ch, "type": typ, "name": ROOM_NAME.get(typ, typ), "polygon": poly, "windows": wins,
                      "area": round(float(cr["area_m2"]), 2), "area_drawn": _num(r.get("area_m2")),
                      "score": _num(furn.get("score")), "space": hosts.get(ch, ch)})
    doors = []
    for d in (m.get("doors") or []) if isinstance(m.get("doors"), list) else []:
        pt = d.get("point_m")
        if not pt or not d.get("room"):
            continue
        doors.append({"at": [float(pt[0]), float(pt[1])], "into": d["room"], "from": d.get("from"),
                      "entrance": d.get("kind") == "entrance"})
    a = m.get("apartment") or {}
    W, H = len(plan["grid"][0]) * G, len(plan["grid"]) * G
    return {"w": W, "h": H, "rooms": rooms, "doors": doors, "walls": wall_runs(brief.get("edges")),
            "entrance_wall": wall_runs([dict(e, kind="entrance") for e in brief.get("entrance_wall") or []]),
            "type": a.get("type") or brief.get("apartment_type"), "area": _num(a.get("area_m2")),
            "furn": _num((a.get("furn2") or {}).get("score")) if isinstance(a.get("furn2"), dict) else None}


def _lst(v):
    if isinstance(v, str):
        try:
            return json.loads(v)
        except ValueError:
            return []
    return v or []


def _signed(lp) -> float:
    s = 0.0
    for i in range(len(lp)):
        x1, y1 = lp[i]
        x2, y2 = lp[(i + 1) % len(lp)]
        s += x1 * y2 - x2 * y1
    return s / 2


def furniture_of(brief: dict, plan: dict) -> dict:
    """The Furnisher run on one plan by the archive's own code (`stc.floorplan.tools.run_measure`): {rooms, clear, score},
    the pieces' linework and the clear rooms it was given, both in the plan's metres and under the plan's room letters."""
    from stc.floorplan import tools as T
    meas = T.run_measure(brief, plan).get("meas") or {}
    raw, fres = meas.get("raw") or {}, (meas.get("fres") or {}).get("rooms") or {}
    chars = [ch for ch, r in fres.items() if r.get("furnisher_name") is not None]
    rooms = []
    for i, r in enumerate(raw.get("rooms") or []):
        pieces = []
        for st in r.get("steps") or []:
            pieces.append({"name": st.get("furnitureName"), "fallback": bool(st.get("replaces")),
                           "lines": [{"closed": bool(g.get("closed")), "points": [[round(x, 4), round(y, 4)] for x, y in g.get("points") or []]}
                                     for g in st.get("geometry") or []]})
        rooms.append({"id": chars[i] if i < len(chars) else None, "name": r.get("name"), "pieces": pieces})
    # the clear rooms the Furnisher was given (furn2: an open side kept on the room line), so the drawing and the pieces
    # share one outline; the measured drawing's letters to the plan's, cell by cell (as stc's `_doc_with_lists`)
    mp = {}
    if meas.get("doc2") is not None and meas.get("sym"):
        from stc.archive import doors as DR
        placed = DR.placed_layout(meas["doc2"], meas["sym"])
        for rg, rp in zip(placed["grid"], plan["grid"]):
            for a_, b_ in zip(rg, rp):
                if a_ != "#" and b_ != "#":
                    mp.setdefault(a_, b_)
    clear = {mp.get(ch, ch): [[round(x, 4), round(y, 4)] for x, y in r["polygon_m"]] for ch, r in fres.items() if r.get("polygon_m")}
    for r in rooms:
        r["id"] = mp.get(r["id"], r["id"]) if r["id"] else None
    return {"rooms": rooms, "clear": clear, "score": (meas.get("rep") or {}).get("score")}


# ------------------------------------------------------------------------------------------------ measuring --
def _measured(brief: dict, plan: dict):
    from stc.floorplan import tools as T
    r = T.run_measure(brief, plan, furnish=False)
    cm = T.compute_measures(brief, plan, r)
    return T, r, cm


def outline_rings(plan: dict) -> list:
    """The apartment's outline rings in metres (y up), traced on the grid's cells."""
    H = len(plan["grid"])
    segs = set()
    for r, row in enumerate(plan["grid"]):
        y = H - 1 - r
        for x, ch in enumerate(row):
            if ch == "#":
                continue
            for a, b in (((x, y), (x + 1, y)), ((x + 1, y), (x + 1, y + 1)), ((x + 1, y + 1), (x, y + 1)), ((x, y + 1), (x, y))):
                if (b, a) in segs:
                    segs.discard((b, a))
                else:
                    segs.add((a, b))
    nxt = {a: b for a, b in segs}
    rings = []
    while nxt:
        a0, b = next(iter(nxt.items()))
        del nxt[a0]
        ring = [a0]
        while b != a0:
            ring.append(b)
            b = nxt.pop(b)
        rings.append([[p[0] * G, p[1] * G] for p in ring])
    return rings


def shafts_of(iid: str, rec: dict, planj: dict, furniture: dict) -> dict:
    """The fewest shafts this interior needs on its own and where (stc.evals.shafts), with each fixture's shaft."""
    from stc.evals import shafts as SH
    rooms = [{"key": r["id"], "type": r["type"], "name": r["name"], "rings": [r["polygon"]]} for r in planj["rooms"]]
    pieces = [{"room": rm["id"], "name": p["name"], "lines": p["lines"]} for rm in furniture.get("rooms") or [] for p in rm["pieces"]]
    apt = {"id": iid, "rings": outline_rings(rec["plan"]), "rooms": rooms, "appliances": SH.appliances_of(pieces, rooms)}
    sh = SH.analyse_apartment(apt)
    at = [list(map(float, p)) for p in sh.get("at") or []]

    def l1(box, s):
        x0, y0, x1, y1 = box
        return max(x0 - s[0], 0, s[0] - x1) + max(y0 - s[1], 0, s[1] - y1)
    fixtures = []
    for a in apt["appliances"]:
        k = min(range(len(at)), key=lambda i: l1(a["box"], at[i])) if at else None
        x0, y0, x1, y1 = a["box"]
        near = [min(max(at[k][0], x0), x1), min(max(at[k][1], y0), y1)] if k is not None else [(x0 + x1) / 2, (y0 + y1) / 2]
        fixtures.append({"kind": a.get("kind"), "room": a.get("room"), "at": [round(near[0], 3), round(near[1], 3)], "shaft": k})
    return {"count": sh.get("count"), "at": at, "beyond": sh.get("beyond"), "fixtures": fixtures}


def _day_spaces(T, r) -> list:
    """The engine's daylight spaces, with every open kitchen that opens onto a living room or studio counted as part of
    it. The engine merges an open kitchen only through `entered_from`; where the living room is itself open to the
    hall neither room has one, and the kitchen stayed a space of its own, so the living room's light stopped at the
    kitchen (1,315 of the archive's 1,672 open kitchens). Here the opening the checker found (`p2` rooms' `open_to`) decides:
    the kitchen's cells and windows join the room it opens onto and the distances are taken again over the joined floor."""
    from ..archive import doors as D
    from ..evals.measures import qual as QM
    S = T.daylight_spaces(r)
    rooms = {x["char"]: x for x in r["meas"]["g"]["rooms"]}
    open_to = {x.get("char"): x.get("open_to") or [] for x in ((r["meas"].get("p2") or {}).get("rooms") or [])}
    own = {s["room"]: s for s in S if s["part"] == "dark"}
    hosts = {c: h for c, h in _kitchen_hosts(rooms, open_to).items() if c in own and h in own}
    if not hosts:
        return S
    M, K = QM.metrics(), D.Toolkit.get()
    flags, _ = K.C.side_maps(D.shape_ctx(r["shape"]))
    for c, host in hosts.items():
        h, s = own[host], own.pop(c)
        h["cells"] = list(h["cells"]) + list(s["cells"])
        # the windows of the joined floor: a facade run that goes on across the kitchen line is one window
        fac = M.facade_segments(h["cells"], lambda i, j, side: flags.get((i, j, side)), 1)
        h["windows"] = [f["seg"] for f in fac if f["grids"] >= K.rules.FACADE_MIN_GRIDS]
        h["dist"] = M.visible_distance(h["cells"], h["windows"])
        S.remove(s)
    return S


def summary_of(iid: str, rec: dict, furniture=None, planj=None) -> dict:
    """The panel's and the plot's values of one interior (module docstring), with the rooms each concerns."""
    T, r, cm = _measured(rec["brief"], rec["plan"])
    V, L = cm["values"], cm.get("letters") or {}
    types = {x["char"]: x["type"] for x in r["meas"]["g"]["rooms"]}
    day_floor = dark = 0.0
    dark_rooms = {}
    for s in _day_spaces(T, r):
        if s["part"] != "dark" or types.get(s["room"]) not in DAY:
            continue
        n = len(s["cells"])
        k = sum(1 for v in s["dist"].values() if v > DARK_M)
        day_floor += n * CELL
        dark += k * CELL
        dark_rooms[L.get(s["room"], s["room"])] = round(k * CELL, 3)
    hall = (V.get("hall-share") or {}).get("share")
    walk = V.get("walk-through-rooms") or {}
    kit = (V.get("kitchen-kind") or {}).get("kitchens") or []
    wet = V.get("wet-rooms-outside-wall") or {}
    out = {"eff": None if hall is None else round(1 - hall, 4),
           "day": round(1 - dark / day_floor, 4) if day_floor else None, "dark_m2": round(dark, 3), "dark_rooms": dark_rooms,
           "walk": walk.get("count"), "walk_rooms": walk.get("rooms") or [],
           "kitchen": ("open" if any(k.get("kind") == "open kitchen zone" for k in kit) else "separate") if kit else None,
           "kitchen_rooms": [k.get("room") for k in kit],
           "wet_n": wet.get("n_wet_rooms"), "wet_fac": wet.get("with_outside_wall"),
           "wet": round(wet["with_outside_wall"] / wet["n_wet_rooms"], 4) if wet.get("n_wet_rooms") else None,
           "wet_rooms": wet.get("rooms") or {}, "shafts": None}
    if furniture is not None and planj is not None:
        out["shafts"] = shafts_of(iid, rec, planj, furniture)["count"]
    return out


# ------------------------------------------------------------------------------------------------ the routes --
def _cells(plan: dict) -> dict:
    """Room letter -> its cells (x, y up)."""
    R = len(plan["grid"])
    out: dict[str, set] = {}
    for r, row in enumerate(plan["grid"]):
        for x, c in enumerate(row):
            if c != "#":
                out.setdefault(c, set()).add((x, R - 1 - r))
    return out


def _route(S: set, P, Q) -> list:
    """A walker's way through one room (its cells S) from P to Q, metres: the cheapest way over the cells kept off the
    walls (in the middle of a hall, half a metre in a room), pulled straight wherever the room lets one see through."""
    clr, front = {}, [c for c in S if any((c[0] + dx, c[1] + dy) not in S for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)))]
    for c in front:
        clr[c] = 1
    k = 1
    while front:
        k += 1
        nxt = []
        for c in front:
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                n_ = (c[0] + dx, c[1] + dy)
                if n_ in S and n_ not in clr:
                    clr[n_] = k
                    nxt.append(n_)
        front = nxt
    cap = 3

    def snap(q):
        return min(S, key=lambda c: ((c[0] + .5) * G - q[0]) ** 2 + ((c[1] + .5) * G - q[1]) ** 2)
    c0, c1 = snap(P), snap(Q)
    dist, prev, pq = {c0: 0.0}, {}, [(0.0, c0)]
    while pq:
        dcur, c = heapq.heappop(pq)
        if c == c1:
            break
        if dcur > dist[c]:
            continue
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                if not (dx or dy):
                    continue
                n_ = (c[0] + dx, c[1] + dy)
                if n_ not in S or (dx and dy and ((c[0] + dx, c[1]) not in S or (c[0], c[1] + dy) not in S)):
                    continue
                w = (1.4142 if dx and dy else 1) * (1 + 1.6 * (cap - min(clr[n_], cap)) / cap)
                if dcur + w < dist.get(n_, 1e9):
                    dist[n_] = dcur + w
                    prev[n_] = c
                    heapq.heappush(pq, (dcur + w, n_))
    cells, c = [c1], c1
    while c != c0 and c in prev:
        c = prev[c]
        cells.append(c)
    cells.reverse()
    pts = [tuple(P)] + [((x + .5) * G, (y + .5) * G) for x, y in cells[1:-1]] + [tuple(Q)]
    segs = []
    for x, y in S:
        if (x + 1, y) not in S: segs.append(((x + 1) * G, y * G, (x + 1) * G, (y + 1) * G))
        if (x - 1, y) not in S: segs.append((x * G, y * G, x * G, (y + 1) * G))
        if (x, y + 1) not in S: segs.append((x * G, (y + 1) * G, (x + 1) * G, (y + 1) * G))
        if (x, y - 1) not in S: segs.append((x * G, y * G, (x + 1) * G, y * G))

    def clear(x, y):
        m = 1e9
        for x0, y0, x1, y1 in segs:
            dx, dy = x1 - x0, y1 - y0
            t = max(0, min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy)))
            m = min(m, ((x - x0 - t * dx) ** 2 + (y - y0 - t * dy) ** 2) ** .5)
        return m
    need = min(.5, .9 * max(clear((cx + .5) * G, (cy + .5) * G) for cx, cy in S))

    def see(u, v):
        n_ = max(2, int(((u[0] - v[0]) ** 2 + (u[1] - v[1]) ** 2) ** .5 / (G / 4)))
        for i in range(1, n_):
            t = i / n_
            x, y = u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t
            if (int(x // G), int(y // G)) not in S:
                return False
            near_end = min((x - P[0]) ** 2 + (y - P[1]) ** 2, (x - Q[0]) ** 2 + (y - Q[1]) ** 2) < .55 ** 2
            if not near_end and clear(x, y) < need - 1e-6:
                return False
        return True
    out, i = [pts[0]], 0
    while i < len(pts) - 1:
        j = len(pts) - 1
        while j > i + 1 and not see(pts[i], pts[j]):
            j -= 1
        out.append(pts[j])
        i = j
    return [[round(x, 3), round(y, 3)] for x, y in out]


def _centre(S: set):
    x = sum(c[0] + .5 for c in S) / len(S) * G
    y = sum(c[1] + .5 for c in S) / len(S) * G
    if (int(x // G), int(y // G)) in S:
        return (x, y)
    b = min(S, key=lambda c: (c[0] + .5 - x / G) ** 2 + (c[1] + .5 - y / G) ** 2)
    return ((b[0] + .5) * G, (b[1] + .5) * G)


def routes(plan: dict, legend: dict, doors: list, entered_from: dict) -> dict:
    """The access tree as walking routes (metres, y up): for every room the way from the door its parent room is
    entered by, through the parent, through the door between them, to the room's own point (a hall's point just inside
    the door it is entered by, any other room's its middle)."""
    cells = _cells(plan)
    ent = next((d for d in doors if d.get("entrance")), None)

    def gate(a, b):
        for d in doors:
            if {d["into"], d.get("from")} == {a, b}:
                return tuple(d["at"])
        pairs = [((x + .5 + dx / 2) * G, (y + .5 + dy / 2) * G) for (x, y) in cells.get(a, ())
                 for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)) if (x + dx, y + dy) in cells.get(b, ())]
        if not pairs:
            return _centre(cells[b])
        mx, my = sum(q[0] for q in pairs) / len(pairs), sum(q[1] for q in pairs) / len(pairs)
        return min(pairs, key=lambda q: (q[0] - mx) ** 2 + (q[1] - my) ** 2)

    def entry(ch):
        par = entered_from.get(ch)
        if par == "entrance":
            return tuple(ent["at"]) if ent else _centre(cells[ch])
        return gate(par, ch)
    point = {}
    for ch, S in cells.items():
        if legend.get(ch) == "Corridor" and ch in entered_from:
            q = entry(ch)
            c = min(S, key=lambda c: ((c[0] + .5) * G - q[0]) ** 2 + ((c[1] + .5) * G - q[1]) ** 2)
            point[ch] = ((c[0] + .5) * G, (c[1] + .5) * G)
        else:
            point[ch] = _centre(S)
    out = {}
    for ch, par in entered_from.items():
        if ch not in cells or (par != "entrance" and par not in cells):
            continue
        g = entry(ch)
        pts = [] if par == "entrance" else _route(cells[par], entry(par), g)
        out[ch] = (pts[:-1] if pts else []) + _route(cells[ch], g, point[ch])
    return {"routes": out, "points": {ch: [round(p[0], 3), round(p[1], 3)] for ch, p in point.items()},
            "entrance": list(ent["at"]) if ent else None}


def shared_side(plan: dict, a: str, b: str) -> list:
    """Where rooms a and b meet on the grid: the runs of cell edges between them, metres, y up, merged where collinear."""
    cells = _cells(plan)
    A, B = cells.get(a, set()), cells.get(b, set())
    edges = []
    for x, y in A:
        if (x + 1, y) in B: edges.append(("v", x + 1, y, y + 1))
        if (x - 1, y) in B: edges.append(("v", x, y, y + 1))
        if (x, y + 1) in B: edges.append(("h", y + 1, x, x + 1))
        if (x, y - 1) in B: edges.append(("h", y, x, x + 1))
    runs = []
    for kind, line, t0, t1 in sorted(edges):
        if runs and runs[-1][0] == kind and runs[-1][1] == line and runs[-1][3] == t0:
            runs[-1][3] = t1
        else:
            runs.append([kind, line, t0, t1])
    return [[[ln * G, t0 * G], [ln * G, t1 * G]] if k == "v" else [[t0 * G, ln * G], [t1 * G, ln * G]] for k, ln, t0, t1 in runs]


def detail_of(iid: str, rec: dict, planj: dict, furniture: dict | None) -> dict:
    """What the selected plan draws for each measure (module docstring), in the plan's metres, y up."""
    T, r, cm = _measured(rec["brief"], rec["plan"])
    V, L = cm["values"], cm.get("letters") or {}
    types = {x["char"]: x["type"] for x in r["meas"]["g"]["rooms"]}
    daylight = []
    for s in _day_spaces(T, r):
        if s["part"] != "dark" or types.get(s["room"]) not in DAY:
            continue
        daylight.append({"room": L.get(s["room"], s["room"]), "windows": s["windows"],
                         "cells": [[c[0], c[1], None if v == float("inf") else round(v, 3)] for c, v in s["dist"].items()]})
    dt = V.get("door-tree") or {}
    ef = dt.get("entered_from") or {}
    walk = V.get("walk-through-rooms") or {}
    kitchens = []
    for k in (V.get("kitchen-kind") or {}).get("kitchens") or []:
        k = dict(k)
        if k.get("opens_onto"):
            k["side"] = shared_side(rec["plan"], k["room"], k["opens_onto"])
        kitchens.append(k)
    out = {"id": iid, "version": DETAIL_VERSION, "dark_m": DARK_M, "daylight": daylight,
           "walk": {"rooms": walk.get("rooms") or [], "entered_from": ef, **routes(rec["plan"], rec["plan"]["legend"], planj["doors"], ef)},
           "kitchens": kitchens,
           "wet": (V.get("wet-rooms-outside-wall") or {}).get("rooms") or {},
           "hall_m2": (V.get("hall-share") or {}).get("hall_area_m2"),
           "shafts": shafts_of(iid, rec, planj, furniture) if furniture else None}
    return out

# ------------------------------------------------------------------------------------------------ the shared rows --
# Every measured interior of the archive as one row (`summary_row` with `summary_of`'s values): what the Archive's plot
# and the Layout Generator's comparison read. Kept in one file in a shared place, `<hub>/local/cache/archive_rows/`
# (`STC_ARCHIVE_ROWS` overrides), named by the archive store's and the tools' stamp; rebuilt when missing or stale, an
# interior whose stored content (ckey) is unchanged keeps its row from the last file of the same tools. Two processes
# building at once are safe: each writes a temp name and renames it in place (the last one wins, both are equal).
ROWS_VERSION = 3   # 2: daylight with every open kitchen merged into the living room it opens onto; 3: windows joined across it
ROW_KEYS_EXTRA = ("eff", "day", "walk", "kitchen", "wet", "shafts")


def archive_home():
    import os
    from pathlib import Path
    from stc import config
    h = os.environ.get("STC_HOME")
    if h:
        return Path(h)
    hub = config.hub_root()
    return hub / "archive" if hub is not None else config.library_root()


def facts_path():
    return archive_home() / "archive" / "facts.sqlite"


def rows_dir():
    import os
    from pathlib import Path
    from stc import config
    d = os.environ.get("STC_ARCHIVE_ROWS")
    if d:
        return Path(d)
    hub = config.hub_root()
    return (hub / "local" / "cache" / "archive_rows") if hub is not None else config.scratch_dir() / "archive_rows"


def _dec(blob):
    import zlib
    try:
        blob = zlib.decompress(blob)
    except Exception:  # noqa: BLE001  (stored plain)
        pass
    return json.loads(blob)


def store_sig() -> str:
    st = facts_path().stat()
    return f"{st.st_size}:{int(st.st_mtime)}"


def read_store(ckeys_only: bool = False):
    """The facts store read-only: (records {id: {shape, brief, plan, meas, ckey}}, meta {interiors, facts}). With
    `ckeys_only` the records hold only their ckey (fast: no content is read)."""
    import sqlite3
    src = facts_path()
    con = sqlite3.connect(f"file:{src.as_posix()}?mode=ro", uri=True)
    try:
        if ckeys_only:
            return {iid: {"ckey": ck} for iid, ck in con.execute("select interior, ckey from facts")}, {}
        q = ("select f.interior, f.shape, f.stamp, f.fset, f.zones, f.ckey, ct.data from facts f "
             "join content ct on ct.ckey = f.ckey")
        records, stamps = {}, set()
        for iid, shape, stamp, fset, zones, ckey, blob in con.execute(q):
            J = _dec(blob)
            records[iid] = {"shape": shape, "brief": J["brief"], "plan": J["plan"], "meas": J["meas"]["m"], "ckey": ckey}
            stamps.add((stamp, fset, zones))
    finally:
        con.close()
    return records, {"interiors": len(records), "facts": [list(s) for s in sorted(stamps)]}


def _tools_id() -> str:
    from stc.floorplan import tools as T
    return T.tools_stamp(T.furniture_set_in_use())["id"]


def measured_row(iid: str, rec: dict, furniture=None) -> dict | None:
    """One interior's shared row: the stored measures (`summary_row`) with the further ones (`summary_of`); the latter
    null with an `error` when they cannot be measured. `furniture` is the Furnisher's result for the stored plan if
    the caller keeps it (else it is run here)."""
    row = summary_row(iid, rec)
    if row is None:
        return None
    try:
        fu = furniture if furniture is not None else furniture_of(rec["brief"], rec["plan"])
        extra = summary_of(iid, rec, fu, plan_of(rec))
    except Exception as e:  # noqa: BLE001  (the interior's further measures stay empty)
        extra = {k: None for k in ROW_KEYS_EXTRA}
        extra["error"] = f"{type(e).__name__}: {e}"[:300]
    return {**row, **extra, "ckey": rec.get("ckey")}


def _write(path, obj) -> None:
    import os
    import uuid
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.stem}.{os.getpid()}.{uuid.uuid4().hex[:8]}.tmp")
    tmp.write_text(json.dumps(obj, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, path)


def _current(tools: str):
    """The newest rows file of these tools (any store stamp), or None."""
    d = rows_dir()
    got = sorted(d.glob(f"rows-v{ROWS_VERSION}-{tools}-*.json"), key=lambda p: p.stat().st_mtime, reverse=True) if d.is_dir() else []
    for p in got:
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
    return None


_W = None


def _pool_init():
    global _W
    _W = read_store()[0]


def _pool_work(iid):
    return iid, measured_row(iid, _W[iid])


def build_rows(*, furniture=None, processes: int = 1, log=None, progress=None) -> dict:
    """Build the shared rows file now (module comment) and return it. `furniture(iid)` gives a kept Furnisher result
    (else it is run); `processes` > 1 measures in a process pool (only from a `__main__`-guarded script); `progress(done,
    total)` is called as interiors are measured."""
    import time
    sig, tools = store_sig(), _tools_id()
    records, meta = read_store()
    old = _current(tools)
    keep = {r["id"]: r for r in (old or {}).get("rows") or [] if r.get("ckey") and "error" not in r}
    out, todo = {}, []
    for iid, rec in records.items():
        r = keep.get(iid)
        if r is not None and r["ckey"] == rec["ckey"]:
            out[iid] = r
        else:
            todo.append(iid)
    t = time.time()
    if processes > 1 and len(todo) > 50:
        from multiprocessing import Pool
        with Pool(processes, initializer=_pool_init) as p:
            for k, (iid, r) in enumerate(p.imap_unordered(_pool_work, todo, chunksize=8)):
                out[iid] = r
                if progress:
                    progress(k + 1, len(todo))
                if log and k % 200 == 0:
                    log(f"{k}/{len(todo)} {time.time() - t:.0f}s")
    else:
        for k, iid in enumerate(todo):
            out[iid] = measured_row(iid, records[iid], furniture(iid) if furniture else None)
            if progress:
                progress(k + 1, len(todo))
            if log and k % 200 == 0:
                log(f"{k}/{len(todo)} {time.time() - t:.0f}s")
    rows = sorted((r for r in out.values() if r is not None), key=lambda r: r["id"])
    doc = {"version": ROWS_VERSION, "store": sig, "tools": tools, "built": time.strftime("%Y-%m-%d %H:%M"),
           "meta": {**meta, "measured_now": len(todo), "errors": sum(1 for r in rows if "error" in r)}, "rows": rows}
    _write(rows_path(sig, tools), doc)
    # keep the two newest files (a reader may still be on the last one); the rest go
    old_files = sorted(rows_dir().glob("rows-v*.json"), key=lambda p: p.stat().st_mtime, reverse=True)[2:]
    for p in old_files:
        try:
            p.unlink()
        except OSError:
            pass
    return doc


def rows_path(sig: str | None = None, tools: str | None = None):
    sig, tools = sig or store_sig(), tools or _tools_id()
    import hashlib
    return rows_dir() / f"rows-v{ROWS_VERSION}-{tools}-{hashlib.sha256(sig.encode()).hexdigest()[:12]}.json"


def rows(type: str | None = None, *, build: bool = True, stale_ok: bool = False, **kw) -> dict:
    """The shared rows of the archive (module comment): {meta, rows, state}, `type` ('1r' to '5r') filters. State
    'ready' (current file), 'stale' (`stale_ok`: the newest file of these tools while the store has changed), or
    'missing' (no file and `build` false: rows empty). With `build` a missing or stale file is built first (minutes
    when none of these tools exists yet; seconds when only some interiors changed); `kw` go to `build_rows`."""
    p = rows_path()
    doc, state = None, "ready"
    try:
        doc = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        if build:
            doc = build_rows(**kw)
        elif stale_ok:
            doc, state = _current(_tools_id()), "stale"
    if doc is None:
        return {"meta": {}, "rows": [], "state": "missing"}
    rs = doc["rows"] if type is None else [r for r in doc["rows"] if r["type"] == type]
    return {"meta": {**doc["meta"], "built": doc["built"], "store": doc["store"], "tools": doc["tools"]}, "rows": rs,
            "state": state}
