"""
view.json: what the app's result page (apartment-mix-app, `?run=<id>`) draws.

One entry per furnished option (the best floor order of each, in rank order).
Everything is in the export's world metres, so the page draws it like the
app draws its own plans:

- per storey (bottom first): the units with their type, the pool interior
  placed in each (room cells and interior walls), the units left empty, and
  the surrogate utilization of the storey's floor slab and walls;
- the roof slab (ceiling above the top storey) as its own utilization layer;
- the metrics of the option and where its peak sits.

Slab cells next to a support (`evaluate.excluded_cells`) are listed apart:
they do not count in the metrics.

Every unit also lists all pool interiors that fit it (`candidates`), so the
page can offer them for a swap. `state.pkl` keeps what a swap needs (wall
maps, candidate wall steps); `swap` replaces one unit's interior, evaluates
the option again and rewrites its entry in view.json.
"""

from __future__ import annotations

import json
import os
import pickle
import time

import numpy as np

from .encode import GRID, make_frame, slab_ch, xwall_ch, ywall_ch
from .evaluate import excluded_cells
from .pool import interior_steps


def _r(v: float) -> float:
    return round(float(v), 3)


def _node(frame, r: int, c: int) -> tuple[float, float]:
    """Raster node (row, col) -> world point (undoes the frame's swap)."""
    fx = frame.x0 + (c - frame.off_c) * GRID
    fy = frame.y0 + (r - frame.off_r) * GRID
    return (_r(fy), _r(fx)) if frame.swap else (_r(fx), _r(fy))


def _cell(frame, r: int, c: int) -> list:
    """Raster cell -> world [x, y] of its lower corner (cells are GRID squares)."""
    a, b = _node(frame, r, c), _node(frame, r + 1, c + 1)
    return [min(a[0], b[0]), min(a[1], b[1])]


def _segment(frame, step) -> list:
    kind, r, c = step
    a = _node(frame, r, c)
    b = _node(frame, r, c + 1) if kind == "x" else _node(frame, r + 1, c)
    return [a[0], a[1], b[0], b[1]]


def _slab(frame, util, x, excl, ch):
    """Loaded slab cells of one channel: [[x, y, util], ...] and the excluded ones [[x, y], ...]."""
    cells, skipped = [], []
    for r, c in np.argwhere(x[ch] > 0):
        if excl[ch, r, c]:
            skipped.append(_cell(frame, r, c))
        else:
            cells.append([*_cell(frame, r, c), _r(util[ch, r, c])])
    return cells, skipped


def _walls(frame, util, x, k):
    out = []
    for kind, ch in (("x", xwall_ch(k)), ("y", ywall_ch(k))):
        for r, c in np.argwhere(x[ch] > 0):
            out.append([*_segment(frame, (kind, int(r), int(c))), _r(util[ch, r, c])])
    return out


def _peak(frame, util, x, excl, n):
    """Where the exact peak (metrics.max_util) sits: storey (n = roof slab), element kind, world point."""
    present = (x[:16] > 0) & ~excl
    if not present.any():
        return None
    masked = np.where(present, util[:16], -np.inf)
    ch, r, c = (int(v) for v in np.unravel_index(int(np.argmax(masked)), masked.shape))
    k, part = divmod(ch, 3)
    if part == 0:
        (x0, y0), (x1, y1) = _node(frame, r, c), _node(frame, r + 1, c + 1)
        kind = "roof" if k == n else "slab"
    else:
        x0, y0, x1, y1 = _segment(frame, ("x" if part == 1 else "y", r, c))
        kind = "wall"
    return {"storey": k, "kind": kind, "x": _r((x0 + x1) / 2), "y": _r((y0 + y1) / 2), "value": _r(masked[ch, r, c])}


def _unit(u: dict) -> dict:
    return {k: u.get(k) for k in ("id", "typeId", "typeName", "area", "rings", "entrance", "plannedAs")}


def _interior(frame, run, src, uid, name):
    types, rooms, r0, c0 = run["geo"][(src, uid, name)]
    cells = {}
    for (i, j), room in np.ndenumerate(rooms):
        if room >= 0:
            cells.setdefault(int(room), []).append(_cell(frame, r0 + i, c0 + j))
    return {
        "drawing": name,
        "rooms": [{"type": types[room], "cells": cs} for room, cs in sorted(cells.items())],
        "walls": [_segment(frame, s) for s in sorted(interior_steps(rooms, types, r0, c0))],
    }


def _compact(frame, run, src, uid, name):
    """A candidate interior in few bytes: the room grid as text (one character per cell, "." outside,
    room index in base 36), its room types, and the world position of cell (0, 0) with the world
    steps of one grid row and one grid column. The page rebuilds cells and walls from it."""
    types, rooms, r0, c0 = run["geo"][(src, uid, name)]
    o = _node(frame, r0, c0)
    row = _node(frame, r0 + 1, c0)
    col = _node(frame, r0, c0 + 1)
    digits = "0123456789abcdefghijklmnopqrstuvwxyz"
    grid = "|".join("".join(digits[v] if v >= 0 else "." for v in line) for line in rooms.tolist())
    return {
        "drawing": name,
        "origin": [o[0], o[1]],
        "rowStep": [_r(row[0] - o[0]), _r(row[1] - o[1])],
        "colStep": [_r(col[0] - o[0]), _r(col[1] - o[1])],
        "types": list(types),
        "grid": grid,
    }


def _padded(values, n: int) -> list:
    """Older runs have no top trace: None in front, so it lines up with the peak trace."""
    values = list(values or [])
    return [None] * (n - len(values)) + values


def option_view(export, frame, run, real, m, rank) -> dict:
    """One furnished option as the page draws it. `real` is its (22, H, W) prediction, `m` its Metrics."""
    x = run["x"]
    util = real[:16]
    excl = excluded_cells(x)
    o = export["options"][run["option"]]
    floors = sorted(o["floors"], key=lambda f: f["floor"])
    n = len(run["order"])
    placed = {(p["storey"], p["unit"]): (i, p) for i, p in enumerate(run["placed"])}
    empty = {}
    for k, uid in run["empty"]:
        empty.setdefault(k, []).append(uid)

    storeys = []
    for k, src in enumerate(run["order"]):
        fl = floors[src]
        interiors, candidates = {}, {}
        for u in fl["units"]:
            uid = u["id"]
            names = [nm for nm, _ in run.get("cand", [{}] * (src + 1))[src].get(uid, [])]
            if (k, uid) in placed:
                i, p = placed[(k, uid)]
                interiors[uid] = {**_interior(frame, run, src, uid, p["interior"]), "order": i + 1, "swapped": bool(p.get("swapped"))}
            if names:
                candidates[uid] = [_compact(frame, run, src, uid, nm) for nm in names]
        slab, skipped = _slab(frame, util, x, excl, slab_ch(k))
        storeys.append({
            "storey": k,
            "exportFloor": fl["floor"],
            "units": [_unit(u) for u in fl["units"]],
            "corridors": fl.get("corridors", []),
            "interiors": interiors,
            "candidates": candidates,
            "empty": empty.get(k, []),
            "slab": slab,
            "slabExcluded": skipped,
            "walls": _walls(frame, util, x, k),
            # interior walls built non-load-bearing by the thinning (not in the surrogate's wall map)
            "nonStructural": [_segment(frame, s) for s in sorted(run.get("removed", {}).get(k, []))],
        })
    roof, roof_skipped = _slab(frame, util, x, excl, slab_ch(n))
    return {
        "rank": rank,
        "optionIndex": o["index"],
        "appRank": o["rank"],
        "floorOrder": [int(s) + 1 for s in run["order"]],
        "metrics": m.as_dict(),
        "maxUtilStart": _r(run["trace"][0]),
        "trace": [_r(v) for v in run["trace"]],
        # top 0.5 % mean per point (None before runs kept it), and where each reloop sweep ends
        "traceTop": [None if v is None else _r(v) for v in _padded(run.get("traceTop"), len(run["trace"]))],
        "traceMarks": run.get("traceMarks", []),
        "swaps": run.get("swaps", 0),
        "thinning": run.get("thinning"),
        "reloop": run.get("reloop"),
        "peak": _peak(frame, util, x, excl, n),
        "storeys": storeys,
        "roof": {"slab": roof, "slabExcluded": roof_skipped},
    }


def build_view(export, runs, real, ms, chosen, name: str, objective: str) -> dict:
    building = export["building"]
    frame = make_frame(building)
    options = [option_view(export, frame, runs[j], real[j], ms[j], rank) for rank, j in enumerate(chosen, 1)]
    return {
        "format": "stbridge-furnish-view",
        "version": 1,
        "createdAt": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "export": name,
        "exportedAt": export.get("exportedAt"),
        "objective": objective,
        "gridStep": GRID,
        "building": {
            "floors": len(export["options"][runs[chosen[0]]["option"]]["floors"]) if chosen else 0,
            "contours": building["contours"],
            "cores": building.get("cores", []),
            "supportPoints": building.get("supportPoints", []),
        },
        "types": export.get("types", []),
        "options": options,
    }


def write_view(path: str, *args, **kw) -> None:
    with open(path, "w", encoding="utf-8") as f:
        json.dump(build_view(*args, **kw), f, separators=(",", ":"))


# ---------------------------------------------------------------------------
# Swaps (server: POST /runs/<id>/swap)
# ---------------------------------------------------------------------------

_STATE_KEYS = ("option", "order", "x", "placed", "empty", "trace", "traceTop", "geo", "cand")
# thin.py adds "removed" ({storey: [wall steps]}) and "thinning" (its summary) to a run.


def write_state(path: str, export, runs, chosen, name, objective, support_exclude: bool) -> None:
    """What a later swap needs: the export, and per ranked option its wall map, placements and candidates."""
    state = {
        "export": export,
        "name": name,
        "objective": objective,
        "support_exclude": support_exclude,
        "runs": [{k: runs[j][k] for k in _STATE_KEYS} for j in chosen],
    }
    with open(path, "wb") as f:
        pickle.dump(state, f, protocol=pickle.HIGHEST_PROTOCOL)


def swap(folder: str, ev, rank: int, storey: int, unit: str, drawing: str) -> dict:
    """Put pool interior `drawing` into `unit` on `storey` of option `rank`, evaluate, update the run's files.

    Returns the option's new view entry. The previous interior's walls are taken
    out and the new one's put in; unit outlines, facade and supports stay.
    """
    from . import evaluate
    from .encode import xwall_ch, ywall_ch

    with open(os.path.join(folder, "state.pkl"), "rb") as f:
        state = pickle.load(f)
    if not 1 <= rank <= len(state["runs"]):
        raise ValueError(f"rank must be 1..{len(state['runs'])}")
    run = state["runs"][rank - 1]
    if not 0 <= storey < len(run["order"]):
        raise ValueError(f"storey must be 0..{len(run['order']) - 1}")
    src = run["order"][storey]
    cands = dict(run["cand"][src].get(unit, []))
    if drawing not in cands:
        raise ValueError(f"{drawing} is not a pool interior of unit {unit}")

    x = run["x"]
    # A swap starts from all walls load-bearing: a thinning of this option is undone.
    for k, steps in run.pop("removed", {}).items():
        for kind, r, c in steps:
            x[xwall_ch(k) if kind == "x" else ywall_ch(k), r, c] = 1
    run.pop("thinning", None)
    run.pop("reloop", None)

    def put(steps, value):
        for kind, r, c in steps:
            x[xwall_ch(storey) if kind == "x" else ywall_ch(storey), r, c] = value

    current = next((p for p in run["placed"] if p["storey"] == storey and p["unit"] == unit), None)
    if current:
        put(cands.get(current["interior"]) or run_steps(run, src, unit, current["interior"]), 0)
        current.update(interior=drawing, score=None, swapped=True)
    else:
        run["placed"].append({"storey": storey, "unit": unit, "interior": drawing, "score": None, "swapped": True})
        run["empty"] = [e for e in run["empty"] if e != (storey, unit)]
    put(cands[drawing], 1)
    run["swaps"] = run.get("swaps", 0) + 1

    evaluate.SUPPORT_EXCLUDE = state["support_exclude"]
    real, ms = ev.evaluate(x[None].astype(np.uint8))
    export = state["export"]
    entry = option_view(export, make_frame(export["building"]), run, real[0], ms[0], rank)

    with open(os.path.join(folder, "state.pkl"), "wb") as f:
        pickle.dump(state, f, protocol=pickle.HIGHEST_PROTOCOL)
    vpath = os.path.join(folder, "view.json")
    with open(vpath, encoding="utf-8") as f:
        view = json.load(f)
    view["options"][rank - 1] = entry
    with open(vpath, "w", encoding="utf-8") as f:
        json.dump(view, f, separators=(",", ":"))
    return entry


def run_steps(run, src, unit, name):
    """Wall steps of a placed interior that is not among the unit's candidates (should not happen)."""
    types, rooms, r0, c0 = run["geo"][(src, unit, name)]
    return interior_steps(rooms, types, r0, c0)


# ---------------------------------------------------------------------------
# Hand edits (server: POST /runs/<id>/edit)
# ---------------------------------------------------------------------------

ROOM_TYPES = {"Living room", "Studio", "Open kitchen", "Kitchen", "Bedroom", "Children", "Bathroom", "WC", "Corridor",
              "Storage", "Loggia", "Balcony"}


def edit(folder: str, ev, rank: int, storey: int, unit: str, base: str, grid: str, types: list) -> dict:
    """Put a hand-edited interior into `unit`: the room grid of interior `base` with cells reassigned.

    `grid` is the compact grid of view.json candidates (rows "|"-separated, room index in base 36,
    "." outside) on the same cells as `base`; `types` the room types by index. The edit is kept in
    the run as a new candidate ("edit-<n>"), then put in like a swap and evaluated.
    Not checked by the pool's rules (doors, furnishing): the page flags it as edited.
    """
    with open(os.path.join(folder, "state.pkl"), "rb") as f:
        state = pickle.load(f)
    if not 1 <= rank <= len(state["runs"]):
        raise ValueError(f"rank must be 1..{len(state['runs'])}")
    run = state["runs"][rank - 1]
    if not 0 <= storey < len(run["order"]):
        raise ValueError(f"storey must be 0..{len(run['order']) - 1}")
    src = run["order"][storey]
    key = (src, unit, base)
    if key not in run["geo"]:
        raise ValueError(f"{base} is not an interior of unit {unit}")
    _, rooms0, r0, c0 = run["geo"][key]
    try:
        rooms = np.array([[-1 if ch == "." else int(ch, 36) for ch in line] for line in grid.split("|")], dtype=int)
    except ValueError as e:
        raise ValueError(f"bad grid: {e}") from None
    if rooms.shape != rooms0.shape or not np.array_equal(rooms >= 0, rooms0 >= 0):
        raise ValueError("the edited grid must cover exactly the apartment's cells")
    types = [str(t) for t in types]
    if rooms.max() >= len(types):
        raise ValueError("a cell names a room without a type")
    unknown = sorted({t for t in types if t not in ROOM_TYPES})
    if unknown:
        raise ValueError(f"unknown room type(s): {', '.join(unknown)}")

    run["edits"] = run.get("edits", 0) + 1
    name = f"edit-{run['edits']}"
    run["geo"][(src, unit, name)] = (types, rooms, r0, c0)
    run["cand"][src].setdefault(unit, []).insert(0, (name, frozenset(interior_steps(rooms, types, r0, c0))))
    with open(os.path.join(folder, "state.pkl"), "wb") as f:
        pickle.dump(state, f, protocol=pickle.HIGHEST_PROTOCOL)
    return swap(folder, ev, rank, storey, unit, name)
