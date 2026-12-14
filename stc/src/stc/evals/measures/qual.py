"""Family `qual`: the plan-quality measures Q01 to Q07 per placement, as `optimizer_tasks_work/scripts/metrics.py`
(`t029-v8-3`) computes them per apartment, from the cells, the facade runs (window model `wm1`) and the stored door tree
D01 of the geom record (archive_design.md section 2; complete measurement step 5; paths in `paths.json`).

Reused (own code since rebuild R3, `stc.core.layout_metrics` and `stc.core.roomcheck`): `metrics.facade_segments`, `metrics.visible_distance`,
`metrics.privacy_depths`, `metrics.ventilation_kind` and its constants (room sets, daylight rooms, `AXIS_NAME`); E12
`check.side_maps` and `check.labels_of`. The apartment-level logic of `metrics.compute_metrics` (lines 588 to 742: the
Open kitchen zones merged into their living room, zoning, daylight per space, wet rooms, halls) is followed line by line;
the parity test compares every value with `compute_metrics` itself.

- Q01 hall share: Corridor cells / apartment cells.
- Q02 zoning: sleeping rooms, clean (no sleeping room reached through a day or sleeping room), the paths, the rooms
  entered through a habitable room.
- Q03 privacy: `metrics.privacy_depths` on the door tree (door depth per room, living and bedroom depths, gradient).
- Q04 cross-ventilation: the outward directions of the wm1 windows in the shape frame of the placement (S, N, W, E and
  metrics' axis names), their number and kind; the compass needs the brief's north and is not a measure here.
- Q05 daylight depth: for every daylight space (a habitable room with the Open kitchen zones merged into it, an Open
  kitchen zone not merged, every hall) the distance of every cell centre to the nearest visible window point, stored as a
  sorted list in cm (2 decimals; null = no visible window, at the end of the list); `dark_cells[k]` (k = 0 to 16 grids)
  derives the cells beyond k grids from the stored list. Windows: wm1 runs for habitable spaces, every facade run for a
  hall (as metrics.py). No threshold is stored.
- Q06 wet-room facade: bathrooms and WCs with any facade grid.
- Q07 daylit hall: none, daylit (every hall has a facade grid) or dark; hall area beyond k grids for every k.
- `placement.type_labels`: the room-type label of every cell (`check.labels_of`, index y * W + x), the input of the
  distinctness of the interior choice key (RD2); a drawing-derived input stored with the family.

A parse failure makes the placement not computable. Broken geometry (a room that is not simple) is measured: everything
here works on cells.
"""
from __future__ import annotations

import json
import math
import os

from ...archive import doors as D
from ...core import layout_metrics as _metrics
from . import geom as GM
from . import topology as TP
from . import versioning as V

FAMILY = "qual"
G = 0.625
CELL_AREA = G * G
METRICS_VERSION = "t029-v8-3"
K_MAX = 16                      # dark_cells[k] for k = 0 to K_MAX grids (10 m)
# room fields of Q05, null for a room that is no daylight space (a wet room, an Open kitchen zone merged into its room)
DAYLIGHT_FIELDS = ("daylight_kind", "daylight_merged", "daylight_cells", "daylight_area_m2", "daylight_window_segments",
                   "daylight_own_window_segments", "daylight_distances_cm", "dark_cells", "daylight_max_dist_cm",
                   "daylight_no_window_cells")
ROOM_FIELDS = ("xvent_windows",) + DAYLIGHT_FIELDS + ("door_depth", "merged_into")
# own code since rebuild R3 (before: metrics.py, E12 check.py, E10 rules, filters)
CORE = ("layout_metrics", "roomcheck", "room_rules", "room_filters")


def metrics():
    M = _metrics
    if M.METRICS_VERSION != METRICS_VERSION:
        raise RuntimeError(f"stc.core.layout_metrics has METRICS_VERSION {M.METRICS_VERSION}, the qual family is {METRICS_VERSION}")
    return M


def pins() -> dict:
    return V.pin_set(FAMILY, {"qual.py": __file__, "geom.py": GM.__file__, "doors.py": D.__file__, "topology.py": TP.__file__,
                              **V.core_files(*CORE)}, {"window_model": V.WINDOW_MODEL, "metrics_version": METRICS_VERSION,
                                "reads": {"geom": GM.version()}, "dark_cells_k_max": K_MAX})


def version() -> str:
    return V.version_id(pins())


def _cm(v: float):
    return None if v == math.inf else round(v * 100.0, 2)


def dark_cells(dist_cm: list) -> list[int]:
    """Cells beyond k grids, k = 0 to K_MAX, from a stored distance list (null = no visible window = beyond every k).
    metrics.py counts v > k * G + 1e-9 on the metre values; on the stored cm values the same test is cm > k * 62.5."""
    out = []
    for k in range(K_MAX + 1):
        lim = k * G * 100.0
        out.append(sum(1 for v in dist_cm if v is None or v > lim + 1e-6))
    return out


def measure(doc: dict, shape: dict, sym: str, g: dict) -> dict:
    """The qual record of one placement (without pl_id and version)."""
    M = metrics()
    T = D.Toolkit.get()
    R = T.rules
    rec = {"rooms": [], "apartment": {}, "placement": {}, "not_computable": {}}
    if not g["parse"]["ok"]:
        rec["not_computable"] = {"rooms": "parse", "apartment": "parse", "placement.type_labels": "parse"}
        rec["placement"] = {"type_labels": None}
        return rec
    W, H = shape["W"], shape["H"]
    lay = D.placed_layout(doc, sym)
    rec["placement"]["type_labels"] = T.C.labels_of({"W": W, "H": H}, lay)
    ctx = D.shape_ctx(shape)
    flag_map, _door = T.C.side_maps(ctx)

    def flag_of(i, j, s):
        return flag_map.get((i, j, s))

    cells_of = {}
    for r_, row in enumerate(lay["grid"]):
        y = H - 1 - r_
        for x, ch in enumerate(row):
            if ch != "#":
                cells_of.setdefault(ch, []).append((x, y))
    rooms = {r["char"]: {"type": r["type"], "entered_from": r["entered_from"], "facade_grids": r["facade_grids"],
                         "cells": sorted(cells_of[r["char"]])} for r in g["rooms"]}
    # Open kitchen zones merged into the living room / studio they open onto (metrics.py lines 588 to 597)
    merged_into = {}
    for c, rm in rooms.items():
        if rm["type"] == "Open kitchen" and rm.get("entered_from") in rooms and rooms[rm["entered_from"]]["type"] in ("Living room", "Studio"):
            merged_into[c] = rm["entered_from"]
        elif rm["type"] == "Open kitchen":
            for c2, rm2 in rooms.items():
                if rm2["type"] in ("Living room", "Studio") and rm2.get("entered_from") == c:
                    merged_into[c] = c2
    apt_cells = g["apartment"]["cells"]
    ks = range(K_MAX + 1)
    dark = [0.0 for _ in ks]
    rooms_dark = [0 for _ in ks]
    hab_cells = 0
    directions = set()
    room_rows = {}
    for c, rm in sorted(rooms.items()):
        t = rm["type"]
        cells = rm["cells"]
        fac = M.facade_segments(cells, flag_of, 1)
        win = [f for f in fac if f["grids"] >= R.FACADE_MIN_GRIDS]
        for f in win:
            directions.add(f["side"])
        row = {"char": c, "type": t, "xvent_windows": [[f["side"], f["grids"]] for f in win], **{k: None for k in DAYLIGHT_FIELDS}}
        if t in M.DAYLIGHT_ROOMS or (t == "Open kitchen" and c not in merged_into) or t in M.HALL_ROOMS:
            space = list(cells)
            space_win = [f["seg"] for f in win] if t not in M.HALL_ROOMS else [f["seg"] for f in fac]
            n_win = len(space_win)
            merged = []
            if t in M.DAYLIGHT_ROOMS:
                for c2, host in merged_into.items():
                    if host == c:
                        cells2 = list(rooms[c2]["cells"])
                        space += cells2
                        fac2 = M.facade_segments(cells2, flag_of, 1)
                        space_win += [f["seg"] for f in fac2 if f["grids"] >= R.FACADE_MIN_GRIDS]
                        merged.append(c2)
            dist = M.visible_distance(space, space_win)
            vals = [_cm(v) for v in dist.values()]
            dist_cm = sorted(v for v in vals if v is not None) + [None] * sum(1 for v in vals if v is None)
            dc = dark_cells(dist_cm)
            kind = "hall" if t in M.HALL_ROOMS else "habitable"
            row.update(daylight_kind=kind, daylight_merged=sorted(merged), daylight_cells=len(space),
                       daylight_area_m2=round(len(space) * CELL_AREA, 6), daylight_window_segments=len(space_win),
                       daylight_own_window_segments=n_win, daylight_distances_cm=dist_cm, dark_cells=dc,
                       daylight_max_dist_cm=max((v for v in dist_cm if v is not None), default=None),
                       daylight_no_window_cells=sum(1 for v in dist_cm if v is None))
            if t in M.DAYLIGHT_ROOMS or t == "Open kitchen":
                hab_cells += len(space)
                for k in ks:
                    dark[k] += dc[k] * CELL_AREA
                    rooms_dark[k] += dc[k] > 0
        room_rows[c] = row
    # Q02 zoning (metrics.py lines 677 to 704)
    parent = {c: rm.get("entered_from") for c, rm in rooms.items()}
    sleep = [c for c, rm in rooms.items() if rm["type"] in M.SLEEP_ROOMS]
    paths = {}
    clean = True
    for c in sleep:
        chain, cur, seen = [], parent.get(c), set()
        while cur not in (None, "entrance") and cur not in seen:
            seen.add(cur)
            chain.append(cur)
            cur = parent.get(cur)
        bad = [x for x in chain if rooms[x]["type"] in M.DAY_OR_SLEEP]
        reached = cur == "entrance"
        paths[c] = ">".join(["entrance"] + list(reversed(chain)) + [c]) + ("" if reached else " (unreachable)")
        clean = clean and not bad and reached
    through_hab = []
    for c, rm in rooms.items():
        if c in merged_into or rm["type"] == "Open kitchen":
            continue
        cur, seen, hit = parent.get(c), set(), False
        while cur not in (None, "entrance") and cur not in seen:
            seen.add(cur)
            if rooms[cur]["type"] in M.HABITABLE:
                hit = True
            cur = parent.get(cur)
        if hit:
            through_hab.append(c)
    # Q03 privacy
    pv = M.privacy_depths({c: {"type": rm["type"], "entered_from": rm["entered_from"]} for c, rm in rooms.items()}, merged_into)
    # Q04 cross-ventilation
    dirs = sorted(directions, key="SNWE".index)
    # Q06 wet rooms
    wets = {c: rooms[c]["facade_grids"] > 0 for c in sorted(rooms) if rooms[c]["type"] in M.WET_ROOMS}
    # Q07 halls
    halls = [c for c in sorted(rooms) if rooms[c]["type"] in M.HALL_ROOMS]
    if not halls:
        hstat = "none"
    elif all(rooms[c]["facade_grids"] > 0 for c in halls):
        hstat = "daylit"
    else:
        hstat = "dark"
    hall_cells = sum(len(rooms[c]["cells"]) for c in halls)
    for c in sorted(rooms):
        row = room_rows[c]
        row["door_depth"] = pv["depth"].get(c)
        row["merged_into"] = merged_into.get(c)
        rec["rooms"].append(row)
    rec["apartment"] = {
        # Q01
        "hall_cells": hall_cells, "hall_area_m2": round(hall_cells * CELL_AREA, 6), "hall_share": hall_cells / apt_cells,
        # Q02
        "n_sleep_rooms": len(sleep), "zoning_clean": (clean if sleep else None), "sleep_paths": dict(sorted(paths.items())),
        "rooms_entered_through_habitable": sorted(through_hab), "n_through_habitable": len(through_hab),
        "open_kitchen_merged_into": dict(sorted(merged_into.items())),
        # Q03
        "privacy": {k: pv[k] for k in ("entrance_room", "entrance_room_type", "living_depth", "bedroom_depths", "n_bedrooms",
                                        "bedroom_depth_min", "bedroom_depth_mean", "bedroom_depth_max", "privacy_gradient",
                                        "unreachable_rooms")},
        # Q04
        "xvent_directions": dirs, "xvent_axes": [M.AXIS_NAME[d] for d in dirs], "xvent_n_directions": len(dirs),
        "xvent_kind": M.ventilation_kind(dirs),
        # Q05
        "daylight_habitable_cells": hab_cells, "daylight_habitable_area_m2": round(hab_cells * CELL_AREA, 6),
        "dark_area_m2": [round(v, 6) for v in dark], "rooms_with_dark_area": rooms_dark,
        "dark_share": [v / (hab_cells * CELL_AREA) if hab_cells else None for v in dark],   # ratios unrounded (no double rounding)
        # Q06
        "n_wet_rooms": len(wets), "wet_rooms_with_facade": sum(wets.values()),
        "wet_rooms_all_facade": (all(wets.values()) if wets else None), "wet_rooms": wets,
        # Q07
        "hall_status": hstat, "halls": halls,
        "hall_area_beyond_m2": [round(sum((room_rows[c]["dark_cells"][k] if room_rows[c]["dark_cells"] is not None else 0)
                                          for c in halls) * CELL_AREA, 6) for k in ks],
    }
    rec["not_computable"]["apartment.xvent_compass"] = "the compass names need the brief's north (not a placement measure)"
    return rec


def record(pl: str, measured_hash: str, drawn_hash: str, shape: dict, sym: str, doc: dict, g: dict, ver: str) -> dict:
    r = measure(doc, shape, sym, g)
    return {"pl_id": pl, "hash": measured_hash, "drawn_hash": drawn_hash, "shape_id": shape["shape_id"], "sym": sym,
            "family": FAMILY, "version": ver, **r}


def _work(args):
    return [record(*a) for a in args]


def run_many(items: list[dict], procs: int = 6, ver: str | None = None, min_parallel: int = 60) -> list[dict]:
    """Q records of many placements (items: {pl_id, hash, drawn_hash, doc, shape, sym, g}), in item order. With
    `procs` > 1 the items are split over `procs` worker subprocesses (`python -m stc.evals.measures.qual --worker`,
    JSON through stdin and stdout; not multiprocessing, which would re-run a calling script's top-level code)."""
    ver = ver or version()
    args = [(it["pl_id"], it["hash"], it["drawn_hash"], it["shape"], it["sym"], it["doc"], it["g"], ver) for it in items]
    if procs <= 1 or len(args) < min_parallel:
        return _work(args)
    import subprocess
    import sys
    n = min(procs, len(args))
    parts = [list(range(k, len(args), n)) for k in range(n)]
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
    ps = []
    for idx in parts:
        p = subprocess.Popen([sys.executable, "-B", "-m", "stc.evals.measures.qual", "--worker"], stdin=subprocess.PIPE,
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
        ps.append((idx, p, json.dumps([args[k] for k in idx]).encode("utf-8")))
    out: list = [None] * len(args)
    errors = []
    import threading
    results = {}

    def talk(i, p, data):
        results[i] = p.communicate(data)
    ts = [threading.Thread(target=talk, args=(i, p, data)) for i, (_idx, p, data) in enumerate(ps)]
    for t in ts:
        t.start()
    for t in ts:
        t.join()
    for i, (idx, p, _data) in enumerate(ps):
        so, se = results[i]
        if p.returncode != 0:
            errors.append(se.decode("utf-8", "replace")[-2000:])
            continue
        recs = json.loads(so.decode("utf-8"))
        for k, r in zip(idx, recs):
            out[k] = r
    if errors or any(r is None for r in out):
        raise RuntimeError("qual worker failed: " + " | ".join(errors))
    return out


def _worker_main() -> None:
    import sys
    args = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    recs = _work(args)
    sys.stdout.buffer.write(json.dumps(recs).encode("utf-8"))
    sys.stdout.buffer.flush()


if __name__ == "__main__":
    import sys as _sys
    if _sys.argv[1:] == ["--worker"]:
        _worker_main()


def attach(m: dict, rec: dict | None) -> dict:
    """Merge a qual record into a measure dict (a geom record) for the rule evaluator: the room fields of ROOM_FIELDS
    under `room.<field>`, the apartment fields under `apartment.<field>`, `placement.type_labels`."""
    if rec is None:
        return m
    by = {r["char"]: r for r in rec["rooms"]}
    for r in m.get("rooms") or []:
        q = by.get(r["char"])
        if q is None:
            continue
        for k in ROOM_FIELDS:
            r[k] = q[k]
    m.setdefault("apartment", {}).update(rec["apartment"])
    m.setdefault("placement", {})["type_labels"] = rec["placement"].get("type_labels")
    nc = m.setdefault("not_computable", {})
    for k, v in rec.get("not_computable", {}).items():
        nc.setdefault(k, v)
    return m
