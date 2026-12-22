"""The furniture of a plan for the design canvas (H059): the pieces the archive's furniture program places in the plan's
rooms (the Furnisher run of `tools.run_measure`, the same run that draws the plan's picture), as simple outlines.

    pieces(brief, plan, zones)           -> (pieces | None, why | None) in the plan's own metres (x right, y up, a
                                            cell `grid_m` wide: the frame of the plan's grid, row 0 on top)
    of_run(r)                            -> the same from a `tools.run_measure` result already at hand
    placed(brief, pieces)                -> the pieces in the world metres of the canvas, through the brief's canonical
                                            frame (`extra.canonical_frame`, as `stc.serve.studio.designs.drawing`)
    for_plan(brief, plan, path, zones)   -> the placed pieces, kept in `path` (a rebuildable cache outside the job's
                                            folder, a job's folder being its record) and computed once, lazily: at once
                                            inside a `budget` block while it lasts (the first plan always), else in the
                                            background (None until then), so a route never waits on many plans at once
    budget(seconds)                      -> the block a route computes in
    room_of(piece, plan, grid_m)         -> the room character of a piece in plan metres: the cell under the centre of
                                            its box (EDITOR.md 1.4; the architect's placement is stored per room)
    to_world(brief, pieces)              -> pieces from plan metres into world metres (the same as `placed`)
    to_plan(brief, pieces)               -> pieces from world metres into plan metres, the inverse of `to_world`

A piece: {room, name, lines: [{closed, points: [[x, y], ...]}]}: the furniture program's outlines, simplified to 1 cm.
Additive: nothing else in the floorplan package uses this module.

Kept files are of format `stc-floorplan-furniture@2` since the furniture stands in the room inside the walls (decision
AP49, H127): a kept file of format 1 (furniture on the wall centre lines) is never read, and the fingerprint holds the
panel (`stc.plan2.PANEL_M`) and the plan's room lines and free-standing walls besides its cells, legend and doors.
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import threading
import time
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path

FORMAT = "stc-floorplan-furniture@2"
SIMPLIFY_M = 0.01
INLINE_S = 2.0


# ------------------------------------------------------------------------------------------------------ pieces --

def _simplify(points: list, tol: float = SIMPLIFY_M) -> list:
    """Douglas-Peucker on a polyline: the points that keep it within `tol` metres."""
    if len(points) < 3:
        return points
    a, b = points[0], points[-1]
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = (dx * dx + dy * dy) ** 0.5
    best, k = -1.0, 0
    for i in range(1, len(points) - 1):
        px, py = points[i]
        d = abs(dy * (px - a[0]) - dx * (py - a[1])) / L if L > 1e-12 else ((px - a[0]) ** 2 + (py - a[1]) ** 2) ** 0.5
        if d > best:
            best, k = d, i
    if best <= tol:
        return [a, b]
    return _simplify(points[:k + 1], tol)[:-1] + _simplify(points[k:], tol)


def _line(g: dict) -> dict | None:
    pts = [[round(float(x), 3), round(float(y), 3)] for x, y in (g.get("points") or []) if x is not None and y is not None]
    out = []
    for p in pts:
        if not out or p != out[-1]:
            out.append(p)
    closed = bool(g.get("closed"))
    if closed and len(out) > 2 and out[0] == out[-1]:
        out.pop()
    if len(out) < 2:
        return None
    out = _simplify(out + [out[0]])[:-1] if closed and len(out) > 3 else _simplify(out)
    return {"closed": closed and len(out) > 2, "points": out}


def of_run(r: dict) -> tuple[list | None, str | None]:
    """The furniture program's pieces in a `tools.run_measure` result, or (None, why)."""
    if r.get("plan_problems"):
        return None, "the plan has problems: " + "; ".join(map(str, r["plan_problems"]))[:300]
    if r.get("fit"):
        return None, "the archive's tools cannot read this brief"
    m = r.get("meas")
    if m is None:
        return None, "the plan was not measured"
    if m.get("parse_errors"):
        return None, "the plan does not parse: " + "; ".join(map(str, m["parse_errors"]))[:300]
    raw = m.get("raw") or {}
    if not isinstance(raw.get("rooms"), list):
        return None, "the furniture program did not run"
    out = []
    for rm in raw["rooms"]:
        for st in rm.get("steps") or []:
            lines = [x for x in (_line(g) for g in st.get("geometry") or [] if isinstance(g, dict)) if x]
            if lines:
                out.append({"room": rm.get("name"), "name": st.get("furnitureName"), "lines": lines})
    return out, None


def pieces(brief: dict, plan: dict, zones: dict | None = None) -> tuple[list | None, str | None]:
    """The furniture program's pieces of the plan (measured with the zone list `zones`, default the master copy), or
    (None, why) when it cannot be furnished. An error of the measure code itself is raised."""
    from . import tools as TL
    return of_run(TL.run_measure(brief, plan, zones))


def _frame(brief: dict):
    fr = ((brief.get("extra") or {}).get("canonical_frame") or {}).get("value")
    return fr if isinstance(fr, dict) and all(k in fr for k in ("sx", "sy", "ox", "oy")) else None


def placed(brief: dict, pcs: list | None) -> list | None:
    """The pieces in world metres: (sx * (x + ox), sy * (y + oy)), x and y the plan's metres (a grid point (i, j) is
    (i * grid_m, j * grid_m)); None without a frame."""
    fr = _frame(brief)
    if fr is None or pcs is None:
        return None
    sx, sy, ox, oy = fr["sx"], fr["sy"], fr["ox"], fr["oy"]
    return [dict(pc, lines=[dict(ln, points=[[round(sx * (x + ox), 3), round(sy * (y + oy), 3)] for x, y in ln["points"]])
                            for ln in pc["lines"]]) for pc in pcs]


def to_world(brief: dict, pcs: list | None) -> list | None:
    """Pieces in plan metres placed in world metres through the brief's canonical frame (`placed`); None without one."""
    return placed(brief, pcs)


def to_plan(brief: dict, pcs: list | None) -> list | None:
    """Pieces in world metres taken into the plan's metres: (sx * X - ox, sy * Y - oy), the inverse of `to_world` (sx
    and sy are +1 or -1); None without a frame. Every other field of a piece is kept."""
    fr = _frame(brief)
    if fr is None or pcs is None:
        return None
    sx, sy, ox, oy = fr["sx"], fr["sy"], fr["ox"], fr["oy"]
    return [dict(pc, lines=[dict(ln, points=[[round(sx * x - ox, 3), round(sy * y - oy, 3)] for x, y in ln["points"]])
                            for ln in pc["lines"]]) for pc in pcs]


def room_of(piece: dict, plan: dict, grid_m: float = 0.625) -> str | None:
    """The room character of a piece in plan metres: the character of the plan's cell under the centre of the piece's
    box (the box of all its points; cell `(floor(cx / grid_m), floor(cy / grid_m))`, y up, so a centre on a grid line
    belongs to the cell above or to the right). None for a piece without points or a centre outside the apartment (`#`,
    `.` or off the grid)."""
    pts = [q for ln in (piece.get("lines") or []) if isinstance(ln, dict) for q in (ln.get("points") or [])]
    if not pts:
        return None
    xs = [float(q[0]) for q in pts]
    ys = [float(q[1]) for q in pts]
    G = float(grid_m)
    x = math.floor((min(xs) + max(xs)) / 2 / G)
    y = math.floor((min(ys) + max(ys)) / 2 / G)
    grid = plan.get("grid") or []
    H = len(grid)
    if not 0 <= y < H:
        return None
    row = grid[H - 1 - y]
    if not 0 <= x < len(row) or row[x] in "#.":
        return None
    return row[x]


# ------------------------------------------------------------------------------------------------- kept files --

def fingerprint(brief: dict, plan: dict, zones: dict | None = None) -> str:
    """What the kept furniture of a plan was computed from: the brief, the plan's cells, legend, doors, room lines and
    free-standing walls, the zones in force, the panel of the clear room, the shaft pick in force (IN136) and the
    furniture set in use (2026-12-20: another set places other pieces, so furniture kept under one set is computed
    again under the next and never drawn as the new set's)."""
    from .. import plan2 as P
    from . import tools as TL
    from . import zones as Z
    core = {"grid": plan.get("grid"), "legend": plan.get("legend"), "doors": plan.get("doors"), "open": plan.get("open"),
            "walls": plan.get("walls")}
    from . import shaft_pick as SP
    zt = [{k: v for k, v in t.items() if k != "line"} for t in Z.in_force(zones)] if zones else None
    # IN136: the shaft pick changes the pieces, so its state is part of what they were computed from (off: the key as before)
    pick = [SP.VERSION, SP.MAX_KITCHEN_RUN] if SP.enabled() else None
    key = {"brief": brief, "plan": core, "zones": zt, "panel_m": P.PANEL_M, "furniture_set": TL.furniture_set_in_use()}
    if pick:
        key["shaft_pick"] = pick
    return hashlib.sha256(json.dumps(key, sort_keys=True,
                                     ensure_ascii=False).encode("utf-8")).hexdigest()


def _write(path: Path, doc: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_bytes((json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8"))
    os.replace(tmp, path)


def _kept(path: Path, fp: str) -> dict | None:
    try:
        doc = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else None
    except (OSError, ValueError):
        return None
    ok = isinstance(doc, dict) and doc.get("format") == FORMAT and doc.get("fingerprint") == fp and isinstance(doc.get("pieces"), list)
    return doc if ok else None


def _doc(fp: str, pcs, why) -> dict:
    return {"format": FORMAT, "fingerprint": fp, "frame": "plan metres (x right, y up)", "pieces": pcs or [], "why": why}


def _compute(brief: dict, plan: dict, path: Path, zones, fp: str) -> dict | None:
    """Computes and keeps the furniture; None (nothing kept) on an error of the measure code."""
    try:
        pcs, why = pieces(brief, plan, zones)
    except Exception:   # noqa: BLE001  (the canvas draws the plan without furniture; tried again next time)
        return None
    doc = _doc(fp, pcs, why)
    try:
        _write(path, doc)
    except OSError:
        pass
    return doc


# --------------------------------------------------------------------------------- at once or in the background --

_LOCK = threading.Lock()
_BUDGET: ContextVar = ContextVar("furniture_budget", default=None)   # [seconds left] of the call in progress
_PENDING: dict = {}       # path -> (brief, plan, zones, fp), waiting for the background worker
_BUSY: set = set()        # paths being computed now
_WORKER: dict = {"thread": None}


@contextmanager
def budget(seconds: float = INLINE_S):
    """Within this block `for_plan` computes furniture at once until `seconds` are spent (always the first plan), the
    rest in the background; outside any such block it never computes at once."""
    tok = _BUDGET.set([float(seconds)])
    try:
        yield
    finally:
        _BUDGET.reset(tok)


def _work() -> None:
    while True:
        with _LOCK:
            if not _PENDING:
                _WORKER["thread"] = None
                return
            path, job = next(iter(_PENDING.items()))
            del _PENDING[path]
            _BUSY.add(path)
        try:
            _compute(job[0], job[1], Path(path), job[2], job[3])
        finally:
            with _LOCK:
                _BUSY.discard(path)


def pending() -> int:
    """Plans waiting for or being furnished in the background."""
    with _LOCK:
        return len(_PENDING) + len(_BUSY)


def for_plan(brief: dict, plan: dict, path, zones: dict | None = None) -> list | None:
    """The plan's furniture placed in the world, kept in `path` (a cache file outside the job's folder; recomputed when
    the brief, the plan or the zones in force differ from the ones it was computed for). Not kept yet: computed at once
    inside a `budget` block while it lasts (the first plan always), else in the background, None until it is kept. A plan
    the furniture program cannot furnish keeps an empty list with the reason; an error of the measure code is not kept
    (tried again next time)."""
    path = Path(path)
    fp = fingerprint(brief, plan, zones)
    doc = _kept(path, fp)
    if doc is not None:
        return placed(brief, doc["pieces"])
    key = str(path)
    left = _BUDGET.get()
    with _LOCK:
        if key in _BUSY or key in _PENDING:
            return None
        inline = left is not None and left[0] > 0
        if inline:
            _BUSY.add(key)
        else:
            _PENDING[key] = (brief, plan, zones, fp)
            if _WORKER["thread"] is None:
                t = threading.Thread(target=_work, name="furniture", daemon=True)
                _WORKER["thread"] = t
                t.start()
    if not inline:
        return None
    t0 = time.monotonic()
    try:
        doc = _compute(brief, plan, path, zones, fp)
    finally:
        with _LOCK:
            _BUSY.discard(key)
        left[0] -= time.monotonic() - t0
    return placed(brief, doc["pieces"]) if doc is not None else None
