"""The structure worker: one request file in, one result file out, progress in a third file (plan Task 2).

    <python> src/stc/structure/worker.py --request R --result OUT --progress P [--engine stbridge|standin] [--weights W]

Exit code 0: `OUT` holds an `stc-structure-result@1`. After every stage but the last, `<OUT stem>.partial.json` holds a
valid result of the stages finished so far (kept when a later stage crashes or the run is stopped). Exit code 2: the request was refused (`OUT` holds an
`stc-structure-error@1` naming the reason and, where one is to blame, the unit). Exit code 3: a crash (the same form,
the traceback's last line as the error).

This script imports nothing from `stc`: it runs in a Python that has torch, numpy and scipy (engine `stbridge`) or
only numpy (engine `standin`). It puts `vendor/` (Patrick Schäferling's code, byte for byte) on `sys.path` itself and
loads `formats.py` by its file path.

Engine `stbridge` follows `scratch/H218/contract.md` sections 0 to 3 and the proven script `scratch/H218/scripts/
smoke_run.py`: the weights read by a subclass with `torch.load(weights_only=True)` (never a pickle), one run with the
fixed floor order, our candidates handed in as world cells, a copy of their greedy loop (`furnish.furnish`, lines 166 to
205) for that one run, then their `reloop_option` and `thin_option` unchanged. Engine `standin` (no torch) shares every
conversion and the result building, but chooses the candidate whose id sorts first, gives every carrying side and slab
cell a utilisation of 0.5 and marks every second interior side as not carrying; both engines take a candidate's
interior walls from its optional `walls` (world sides) when it has the key, else from the room borders; it exists for the tests and for a
studio without torch. For tests: `STC_STRUCTURE_STANDIN_DELAY` (seconds) slows each of its steps down (a worker that
is still running), `STC_STRUCTURE_STANDIN_FAIL_AT=<stage>` makes it crash at the start of that stage (exit code 3).
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import sys
import time
import traceback
from pathlib import Path

sys.dont_write_bytecode = True       # no __pycache__ beside their copied files

HERE = Path(__file__).resolve().parent
VENDOR = HERE / "vendor"
WEIGHTS_REL = Path("models") / "fem_surrogate" / "best_model.pth"


def _load_formats():
    spec = importlib.util.spec_from_file_location("stc_structure_formats", HERE / "formats.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


FM = _load_formats()


class Refused(Exception):
    """The request cannot be run as it is (exit code 2)."""

    def __init__(self, message: str, unit: str | None = None):
        super().__init__(message)
        self.unit = unit


# --------------------------------------------------------------------------- files

def write_json(path: Path, doc: dict) -> None:
    """Atomic: a reader sees the old file or the new one, never half of it."""
    path = Path(path)
    tmp = path.with_name(path.name + f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    for i in range(20):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:       # a reader holds the file open on Windows: try again shortly
            time.sleep(0.05 * (i + 1))
    os.replace(tmp, path)


# The progress message is read by people who are not engineers: plain words, no ids, no hashes (the second pass sets
# its own message, see `reloop_words`).
WORDS = {"load": "loading the structural model",
         "fill": "choosing interiors: {done} of {total} apartments",
         "thin": "checking which walls can be left out: {done} of {total}",
         "outlines": "scoring the structure of the subdivisions: {done} of {total}"}


def reloop_words(apartment: int, apartments: int, rnd: int, rounds: int) -> str:
    return f"second pass: apartment {apartment} of {apartments}, round {rnd} of {rounds}"


class Progress:
    """The progress file, rewritten atomically after every step (at most every 0.2 s within a stage; always on a new
    stage and on the stage's last step)."""

    EVERY = 0.2

    def __init__(self, path: Path | None):
        self.path = path
        self.stage, self.done, self.total, self.message = "load", 0, 0, ""
        self.last = 0.0

    def set(self, stage=None, done=None, total=None, message=None):
        new_stage = stage is not None and stage != self.stage
        if stage is not None:
            self.stage = stage
        if done is not None:
            self.done = done
        if total is not None:
            self.total = total
        if message is not None:
            self.message = message
        elif self.stage in WORDS:
            self.message = WORDS[self.stage].format(done=self.done, total=self.total)
        now = time.monotonic()
        if not (new_stage or self.done >= self.total or now - self.last >= self.EVERY):
            return
        self.last = now
        if self.path is not None:
            write_json(self.path, {"stage": self.stage, "done": self.done, "total": self.total, "message": self.message,
                                   "pid": os.getpid(), "at": time.strftime("%Y-%m-%dT%H:%M:%S%z")})


# --------------------------------------------------------------------------- the run shown while it runs (H280)
# `live.jsonl` beside the progress file: one line of JSON a step, appended as the run goes, so the page can draw the
# load while interiors are placed and walls taken out. Nothing in it changes a choice or the result: the loads are read
# from predictions the engine makes anyway (the greedy loop's own utilisation, the last batch the reloop and the
# thinning predicted), never from a prediction of their own. Lines, each with `seq` (0, 1, ...) and `kind`:
#   grid   {storeys: [{storey, cells: [[x, y, excluded], ...]}], units: [{storey, unit, apartment, fixed, moved}]}
#          the slab cells in the order of the result's `slab` (by x, then y), once at the start
#   start  {stage, load}                       the load before the stage's first step
#   place  {stage "fill", storey, unit, apartment, interior, moved, n, of, load}
#   swap   {stage "reloop", storey, unit, apartment, from, to, moved, load}
#   thin   {stage "thin", removed: [[storey, x1, y1, x2, y2], ...], out, pieces, load}
# `load` per storey the slab cells' utilisation in hundredths as one byte each (255: 2.55 or more), base64; null when
# the step has no prediction of its own (an apartment the fill's budget left to its first candidate). The stand-in gives
# the same lines with made-up loads. `STC_STRUCTURE_LIVE=0` writes no file (the proof that results do not change).

LIVE_NAME = "live.jsonl"
THIN_RE = __import__("re").compile(r"(\d+) of (\d+) out")


def live_path(progress: Path | None) -> Path | None:
    if progress is None or os.environ.get("STC_STRUCTURE_LIVE", "1") == "0":
        return None
    return Path(progress).with_name(LIVE_NAME)


class Live:
    """The lines of `live.jsonl` (the block above); a no-op without a path."""

    def __init__(self, path: Path | None):
        self.path, self.f, self.seq = path, None, 0
        self.cells = []          # per storey (rows, cols) of its slab cells, in the result's order
        self.slab_ch = []
        self.spent = 0.0         # the seconds the lines cost the run (the end line says it)
        if path is not None:
            self.f = open(path, "w", encoding="utf-8", newline="\n")

    @property
    def on(self) -> bool:
        return self.f is not None

    def close(self) -> None:
        if self.f is not None:
            self.emit("end", spent_s=round(self.spent, 4))
            self.f.close()
            self.f = None

    def emit(self, kind: str, **kw) -> None:
        if self.f is None:
            return
        t = time.perf_counter()
        self.f.write(json.dumps({"seq": self.seq, "kind": kind, **kw}, ensure_ascii=False, separators=(",", ":")) + "\n")
        self.f.flush()
        self.seq += 1
        self.spent += time.perf_counter() - t

    def grid(self, bld: "Building") -> None:
        if self.f is None:
            return
        t = time.perf_counter()
        np, E, EV, V, frame = bld.np, bld.E, bld.EV, bld.V, bld.frame
        excl = EV.excluded_cells(bld.base.astype(np.uint8))
        storeys = []
        for k in range(bld.n):
            ch = E.slab_ch(k)
            cells = []
            for r, c in np.argwhere(bld.base[ch] > 0):
                cx, cy = V._cell(frame, int(r), int(c))
                cells.append((round(float(cx), 3), round(float(cy), 3), int(r), int(c)))
            cells.sort(key=lambda t: (t[0], t[1]))
            self.cells.append((np.array([t[2] for t in cells], dtype=np.int64), np.array([t[3] for t in cells], dtype=np.int64)))
            self.slab_ch.append(ch)
            storeys.append({"storey": k, "cells": [[t[0], t[1], bool(excl[ch, t[2], t[3]])] for t in cells]})
        units = [{"storey": u["storey"], "unit": u["unit"], "apartment": u["apartment"], "fixed": u["fixed"],
                  "moved": u["moves"].get(u["fixed"]) if u["fixed"] is not None else None} for u in bld.units]
        self.spent += time.perf_counter() - t
        self.emit("grid", storeys=storeys, units=units)

    def load(self, util) -> list | None:
        """Per storey the slab cells' utilisation of `util` (16 or more channels, H, W: numpy; or the greedy loop's
        torch tensor of 1, 16, H, W) as base64 bytes."""
        if util is None or self.f is None:
            return None
        t = time.perf_counter()
        import base64
        import numpy as np
        if hasattr(util, "detach"):
            util = util.detach()[0].cpu().numpy()
        out = []
        for (rr, cc), ch in zip(self.cells, self.slab_ch):
            v = np.clip(np.rint(np.asarray(util[ch], dtype=np.float64)[rr, cc] * 100.0), 0, 255).astype(np.uint8)
            out.append(base64.b64encode(v.tobytes()).decode("ascii"))
        self.spent += time.perf_counter() - t
        return out

    def made_up(self, level: float) -> list | None:
        """The stand-in's load: every slab cell at `level` with a small ripple along the building."""
        if self.f is None:
            return None
        import base64
        import numpy as np
        out = []
        for rr, cc in self.cells:
            v = level + 0.15 * np.sin(cc.astype(np.float64) / 6.0 + rr / 9.0)
            out.append(base64.b64encode(np.clip(np.rint(v * 100.0), 0, 255).astype(np.uint8).tobytes()).decode("ascii"))
        return out


def _apartment_of(bld: "Building", k: int, uid) -> str | None:
    return next((u["apartment"] for u in bld.units if u["storey"] == k and u["unit"] == uid), None)


def _moved_of(bld: "Building", k: int, uid, cid):
    u = next((u for u in bld.units if u["storey"] == k and u["unit"] == uid), None)
    return (u or {}).get("moves", {}).get(cid)


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def manifest_sha() -> str:
    return hashlib.sha256((VENDOR / "MANIFEST.json").read_bytes()).hexdigest()


def default_weights() -> Path | None:
    env = os.environ.get("STC_SURROGATE_WEIGHTS")
    if env:
        return Path(env)
    for parent in HERE.parents:
        if (parent / WEIGHTS_REL).is_file():
            return parent / WEIGHTS_REL
    return None


# --------------------------------------------------------------------------- the building and the candidates

def _modules():
    if str(VENDOR) not in sys.path:
        sys.path.insert(0, str(VENDOR))
    import numpy as np
    from stbridge import encode as E
    from stbridge import evaluate as EV
    from stbridge import pool as P
    from stbridge import view as V
    return np, E, EV, P, V


class Building:
    """The request turned into their raster: frame, outline map, per unit the candidates as (id, wall steps)."""

    def __init__(self, req: dict):
        np, E, EV, P, V = _modules()
        self.np, self.E, self.EV, self.P, self.V = np, E, EV, P, V
        EV.SUPPORT_EXCLUDE = bool(req.get("support_exclude", True))      # once, for this process only
        export = req["export"]
        self.export = export
        building = export["building"]
        option = export["options"][0]
        try:
            self.frame = E.make_frame(building)
        except ValueError as e:
            raise Refused(f"the building does not fit the surrogate's raster: {e}") from None
        try:
            self.enc = E.encode_option(building, option, facade_walls=bool(req.get("facade_walls", True)),
                                       frame=self.frame)
        except ValueError as e:
            raise Refused(f"the subdivision cannot be encoded: {e}") from None
        self.n = len(FM.floors_of(export))
        self.base = self.enc.tensor.copy()                      # outlines (and facade): uint8 (17, 32, 96)
        self.leave_out = bool(req.get("leave_out", False))      # H276: a candidate that cannot be used is left out
        self.notes = []                                         # H276: candidates moved onto the grid or left out
        self.units = []                                         # in request order
        for u in req["units"]:
            self.units.append(self._unit(u))

    def _unit(self, u: dict) -> dict:
        """One unit of the request: its candidates as (id, wall steps) and their geometry. A candidate whose cells lie
        off the building's grid by one and the same amount is moved onto it, as the outline's points are (`_shift`,
        H276). A candidate that cannot be used refuses the whole request (Refused), or, when the request says
        `leave_out`, is left out with its reason (`left_out`) and the unit keeps the others."""
        np = self.np
        k, uid = u["storey"], u["unit"]
        self._uid = uid
        name = f"unit {uid} on storey {k}" + (f" (apartment {u['apartment']})" if u.get("apartment") else "")
        out = {"storey": k, "unit": uid, "apartment": u.get("apartment"), "fixed": u.get("fixed"), "cands": [],
               "geo": {}, "left_out": [], "moves": {}}
        mask = self.enc.unit_masks[k].get(uid)
        why = None
        if mask is None:
            why = f"{name} is not in the export's option."
        else:
            rr, cc = np.nonzero(mask)
            if not len(rr) and u["candidates"]:
                why = f"{name} has no cell on the surrogate's raster."
        if why is not None:
            if not self.leave_out:
                raise Refused(why, uid)
            out["left_out"] = [{"candidate": c["id"], "reason": why} for c in u["candidates"]]
            self.notes += [f"{name}: candidate {c['id']!r} left out: {why}" for c in u["candidates"]]
            return out
        want = set(zip(rr.tolist(), cc.tolist()))
        for c in u["candidates"]:
            try:
                steps, geo = self._candidate(name, c, want, rr, cc)
            except Refused as e:
                if not self.leave_out:
                    raise
                out["left_out"].append({"candidate": c["id"], "reason": str(e)})
                self.notes.append(f"{name}: candidate {c['id']!r} left out: {e}")
                continue
            out["cands"].append((c["id"], steps))
            out["geo"][(k, uid, c["id"])] = geo[:4]
            if geo[4] is not None:
                out["moves"][c["id"]] = geo[4]
        return out

    @staticmethod
    def _shift(vals) -> float | None:
        """The move in squares that puts every value of `vals` (one candidate's cell corners in grid units, along one
        axis) on a whole number as one translation: 0 when they are on the grid already; the move to the nearest node
        when they all share one fraction (a half moves up); None when their fractions differ."""
        import math
        f0 = None
        for v in vals:
            f = v - math.floor(v)
            if f > 1 - 1e-3:
                f = 0.0
            if f0 is None:
                f0 = f
            elif abs(f - f0) > 1e-3:
                return None
        if f0 is None or f0 < 1e-3:
            return 0.0
        return -f0 if f0 < 0.5 else 1 - f0

    def _candidate(self, name: str, c: dict, want: set, rr, cc) -> tuple:
        """(wall steps, (types, rooms, r0, c0, move)) of one candidate, or Refused naming why it cannot be used; `move`
        is the world move [x, y] in metres that put it onto the grid (H276), None when it lay on the grid."""
        np, frame, G = self.np, self.frame, FM.GRID
        grid = []
        for x, y, idx in c["cells"]:
            fx, fy = frame.world(x, y)
            grid.append(((fx - frame.x0) / G, (fy - frame.y0) / G, x, y, idx))
        dj, di = self._shift(g[0] for g in grid), self._shift(g[1] for g in grid)
        if dj is None or di is None:
            j0, i0 = grid[0][0] % 1, grid[0][1] % 1
            x, y = next((g[2], g[3]) for g in grid if abs(g[0] % 1 - j0) > 1e-3 or abs(g[1] % 1 - i0) > 1e-3)
            raise Refused(f"{name}: candidate {c['id']!r} has cell [{x}, {y}] off the {G} m grid, and no single move "
                          f"puts all its cells on it.", self._uid)
        got = {}
        for j, i, _x, _y, idx in grid:
            got[(frame.off_r + round(i + di), frame.off_c + round(j + dj))] = idx
        if set(got) != want:
            miss, extra = len(want - set(got)), len(set(got) - want)
            raise Refused(f"{name}: the cells of candidate {c['id']!r} are not the unit's cells "
                          f"({len(got)} cells against {len(want)}: {miss} missing, {extra} outside the unit).", self._uid)
        r0, c0 = int(rr.min()), int(cc.min())
        rooms = np.full((int(rr.max()) - r0 + 1, int(cc.max()) - c0 + 1), -1, dtype=np.int16)
        for (r, cl), idx in got.items():
            rooms[r - r0, cl - c0] = idx
        if "walls" in c:            # the plan's exact interior walls (plan format 2: open lines, free walls)
            steps = frozenset(self._wall_steps(name, c, set(got), dj, di))
        else:
            steps = frozenset(self.P.interior_steps(rooms, list(c["types"]), r0, c0))
        move = None
        if dj or di:
            mx, my = (di * G, dj * G) if frame.swap else (dj * G, di * G)
            move = [round(mx, 4), round(my, 4)]
            moves = " and ".join(f"{abs(round(v, 4)):g} m in {'+' if v > 0 else '-'}{ax}"
                                 for ax, v in (("x", mx), ("y", my)) if abs(v) > 1e-9)
            self.notes.append(f"{name}: candidate {c['id']!r} lies off the {G} m grid as its outline does; its cells "
                              f"and walls were moved {moves}, to the nearest node as the outline's points are.")
        return steps, (list(c["types"]), rooms, r0, c0, move)

    def _wall_steps(self, name: str, c: dict, own: set, dj: float = 0.0, di: float = 0.0) -> set:
        """A candidate's `walls` (world sides) as their wall steps, through `frame.node` (contract section 3), moved by
        the candidate's own move onto the grid (`dj`, `di` squares, H276); each side must be one grid side with both
        neighbouring cells among the candidate's cells."""
        frame, out = self.frame, set()
        for w in c["walls"]:
            x1, y1, x2, y2 = w
            if abs(abs(x2 - x1) + abs(y2 - y1) - FM.GRID) > 1e-6 or min(abs(x2 - x1), abs(y2 - y1)) > 1e-6:
                raise Refused(f"{name}: candidate {c['id']!r} has wall {w}, not one grid side.", self._uid)
            nodes = []
            for x, y in ((x1, y1), (x2, y2)):
                fx, fy = frame.world(x, y)
                j, i = (fx - frame.x0) / FM.GRID + dj, (fy - frame.y0) / FM.GRID + di
                if abs(j - round(j)) > 1e-3 or abs(i - round(i)) > 1e-3:
                    raise Refused(f"{name}: candidate {c['id']!r} has wall {w} off the {FM.GRID} m grid.", self._uid)
                nodes.append((frame.off_r + round(i), frame.off_c + round(j)))
            (ra, ca), (rb, cb) = nodes
            if ra == rb:
                step, pair = ("x", ra, min(ca, cb)), ((ra - 1, min(ca, cb)), (ra, min(ca, cb)))
            else:
                step, pair = ("y", min(ra, rb), ca), ((min(ra, rb), ca - 1), (min(ra, rb), ca))
            if not all(p in own for p in pair):
                raise Refused(f"{name}: candidate {c['id']!r} has wall {w}, not strictly inside the unit.", self._uid)
            out.add(step)
        return out

    def run(self) -> dict:
        """Their run dict (contract section 1, point 5) with the fixed units placed (marked `swapped`)."""
        np = self.np
        x = self.base.astype(np.float32)
        cand = [dict() for _ in range(self.n)]
        geo, placed, empty = {}, [], []
        for u in self.units:
            k, uid = u["storey"], u["unit"]
            geo.update(u["geo"])
            cs = [c for c in u["cands"] if c[0] == u["fixed"]] if u["fixed"] is not None else u["cands"]
            cand[k][uid] = cs
            if not cs:
                empty.append((k, uid))
            elif u["fixed"] is not None:
                self.put(x, k, cs[0][1])
                placed.append({"storey": k, "unit": uid, "interior": u["fixed"], "score": None, "swapped": True})
        return {"option": 0, "order": tuple(range(self.n)), "x": x, "placed": placed, "empty": empty,
                "trace": [], "traceTop": [], "geo": geo, "cand": cand}

    def free(self, run) -> list:
        """(storey, unit, [(id, wall steps)]) of every unit the engine chooses for, in request order."""
        return [(u["storey"], u["unit"], u["cands"]) for u in self.units if u["fixed"] is None and u["cands"]]

    def put(self, x, k: int, steps, value: int = 1) -> None:
        E = self.E
        for kind, r, c in steps:
            x[E.xwall_ch(k) if kind == "x" else E.ywall_ch(k), r, c] = value

    def steps_of(self, run, p) -> frozenset:
        return dict(run["cand"][run["order"][p["storey"]]].get(p["unit"], [])).get(p["interior"], frozenset())

    def interior_steps(self, run) -> dict:
        out = {}
        for p in run["placed"]:
            out.setdefault(p["storey"], set()).update(self.steps_of(run, p))
        return out


def measure(EV, real, x) -> dict:
    m = EV.metrics(real, x.astype("uint8"))
    return {"max_util": round(m.max_util, 4), "p99_util": round(m.p99_util, 4), "mean_util": round(m.mean_util, 4),
            "overloaded_px": int(m.overloaded_px), "max_disp": round(m.max_disp_mm, 5), "wall_m": round(m.wall_m, 3)}


# --------------------------------------------------------------------------- engines

class StandIn:
    """No torch: deterministic choices and numbers, the same conversions and result as the real engine."""

    name = "standin"

    def __init__(self, req, bld: Building, prog: Progress):
        self.req, self.b, self.prog = req, bld, prog
        self.delay = float(os.environ.get("STC_STRUCTURE_STANDIN_DELAY") or 0)
        self.fail_at = os.environ.get("STC_STRUCTURE_STANDIN_FAIL_AT") or None
        self.device, self.torch = "cpu", "none"
        self.live = Live(None)

    def _wait(self):
        if self.delay:
            time.sleep(self.delay)

    def _maybe_fail(self, stage: str):
        if self.fail_at == stage:
            raise RuntimeError(f"the stand-in was told to fail at stage {stage} (STC_STRUCTURE_STANDIN_FAIL_AT)")

    def predict(self, x):
        np = self.b.np
        real = np.zeros((22, *x.shape[1:]), dtype=np.float32)
        real[:16][x[:16] > 0] = 0.5
        return real

    def fill(self, run, budget):
        self._maybe_fail("fill")
        free = self.b.free(run)
        self.prog.set("fill", 0, len(free))
        lv = self.live
        lv.emit("start", stage="fill", load=lv.made_up(0.25))
        for i, (k, uid, cs) in enumerate(free):
            self._wait()
            nm, steps = sorted(cs, key=lambda c: c[0])[0]
            self.b.put(run["x"], k, steps)
            run["placed"].append({"storey": k, "unit": uid, "interior": nm, "score": None})
            self.prog.set(done=i + 1)
            if lv.on:
                lv.emit("place", stage="fill", storey=k, unit=uid, apartment=_apartment_of(self.b, k, uid), interior=nm,
                        moved=_moved_of(self.b, k, uid, nm), n=i + 1, of=len(free),
                        load=lv.made_up(0.25 + 0.5 * (i + 1) / max(1, len(free))))
        return False

    def reloop(self, run, budget):
        self._maybe_fail("reloop")
        n = sum(1 for p in run["placed"] if not p.get("swapped")
                and len(run["cand"][p["storey"]].get(p["unit"], [])) > 1)
        self.prog.set("reloop", 0, 1, reloop_words(min(1, n), n, 1, 1))
        self._wait()
        self.prog.set(done=1, message=reloop_words(n, n, 1, 1))
        return {"order": "greedy", "changed": 0, "visited": 0, "passes": 1, "evaluations": 0, "seconds": 0.0,
                "timed_out": False}, False

    def thin(self, run, tol, budget):
        self._maybe_fail("thin")
        b, V = self.b, self.b.V
        by = b.interior_steps(run)
        sides = []
        for k in sorted(by):
            present = [s for s in by[k] if run["x"][b.E.xwall_ch(k) if s[0] == "x" else b.E.ywall_ch(k), s[1], s[2]] > 0]
            for s in sorted(present, key=lambda s: V._segment(b.frame, s)):
                sides.append((k, s))
        self.prog.set("thin", 0, len(sides))
        lv = self.live
        lv.emit("start", stage="thin", load=lv.made_up(0.75))
        removed = {}
        batch = []
        for i, (k, s) in enumerate(sides):
            if i % 2 == 1:
                b.put(run["x"], k, [s], 0)
                removed.setdefault(k, []).append(s)
                batch.append((k, s))
            if i % 20 == 19:
                self._wait()
            self.prog.set(done=i + 1)
            if lv.on and batch and (i % 20 == 19 or i == len(sides) - 1):
                out = sum(len(v) for v in removed.values())
                lv.emit("thin", stage="thin", removed=[[k_, *[round(float(v), 3) for v in V._segment(b.frame, s_)]] for k_, s_ in batch],
                        out=out, pieces=len(sides), checked=i + 1, total=len(sides),
                        load=lv.made_up(0.75 + 0.1 * (i + 1) / len(sides)))
                batch = []
        run["removed"] = removed
        out = sum(len(v) for v in removed.values())
        return {"tol": tol, "pieces": out, "pieces_all": len(sides), "removed_m": round(out * FM.GRID, 3),
                "interior_m": round(len(sides) * FM.GRID, 3), "evaluations": 0, "seconds": 0.0,
                "timed_out": False}, False


_MODELS: dict = {}       # (weights path, device) -> the surrogate read from them, kept for the life of the process (H250)
_CHECKED: dict = {}      # (weights path, size, mtime_ns) -> True: the weights file checked against the manifest (H250)


def device_of(torch, dev: str) -> str:
    if dev == "auto":
        dev = "cuda" if torch.cuda.is_available() else "cpu"
    if dev == "cuda" and not torch.cuda.is_available():
        raise Refused("device 'cuda' was asked for, but torch sees no GPU.")
    return dev


def surrogate(weights: Path, dev: str):
    """The surrogate read from `weights` onto `dev`, read once per process (H250: a warm worker serves many runs; the
    model is only read, never trained, so a kept model answers as a freshly read one). The checkpoint is read with
    torch.load(weights_only=True) (contract section 0), never as a pickle."""
    import torch
    key = (str(Path(weights).resolve()), dev)
    m = _MODELS.get(key)
    if m is None:
        if str(VENDOR) not in sys.path:
            sys.path.insert(0, str(VENDOR))
        from surrogate.inference import FEMSurrogate
        from surrogate.model import ResNetUNet

        class SafeSurrogate(FEMSurrogate):
            """FEMSurrogate with the checkpoint read by torch.load(weights_only=True) (contract section 0)."""

            def __init__(self, path: str, device: str):
                self.device = torch.device(device)
                self.model = ResNetUNet(in_channels=20, out_channels=22, cbam_bridge=True, cbam_decoder=True)
                ck = torch.load(path, map_location=self.device, weights_only=True)
                self.model.load_state_dict(ck["model_state_dict"])
                self.model.to(self.device).float()
                self.model.eval()

        m = _MODELS[key] = SafeSurrogate(str(weights), dev)
    for prm in m.model.parameters():      # the gradients a run leaves on the weights are never read; dropped as a fresh model has none
        prm.grad = None
    return m


def check_weights(weights: Path) -> None:
    """Refused when `weights` is not the file the manifest names (size and sha256); a file checked once in this process
    is not hashed again while its size and time are unchanged."""
    p = Path(weights)
    if not p.is_file():
        raise Refused(f"the surrogate's weights are missing ({weights}): set STC_SURROGATE_WEIGHTS.")
    st = p.stat()
    key = (str(p.resolve()), st.st_size, st.st_mtime_ns)
    if key in _CHECKED:
        return
    man = json.loads((VENDOR / "MANIFEST.json").read_text(encoding="utf-8"))["weights"]
    if st.st_size != man["bytes"] or _sha256(p) != man["sha256"]:
        raise Refused(f"the weights file {weights} is not the one the manifest names (sha256 {man['sha256']}).")
    _CHECKED[key] = True


class Stbridge:
    """Their library: weights read safely, the copied greedy loop, their reloop and thinning unchanged."""

    name = "stbridge"

    def __init__(self, req, bld: Building, prog: Progress, weights: Path):
        import numpy as np
        import torch

        self.np, self.torch_mod = np, torch
        self.req, self.b, self.prog = req, bld, prog
        torch.set_num_threads(int(req.get("threads", 4)))
        dev = device_of(torch, req.get("device", "auto"))
        self.device, self.torch = dev, torch.__version__
        from stbridge import evaluate as EV
        from stbridge import furnish as F
        from stbridge import reloop as R
        from stbridge import thin as TH

        self.EV, self.F, self.R, self.TH = EV, F, R, TH
        engine = self

        class Counting(EV.Evaluator):
            """Their Evaluator built without its constructor (which reads the weights as a pickle); counts predictions."""

            def predict(self, tensors):
                out = super().predict(tensors)
                engine.last = (tensors, out)       # H280: the live lines read their loads from it, never predict anew
                engine.tick(len(tensors))
                return out

        ev = Counting.__new__(Counting)
        ev.model = surrogate(weights, dev)
        ev.batch_size = 128
        self.ev = ev
        self.counter = None
        self.live = Live(None)
        self.last = None

    def last_load(self, x):
        """The live load of the wall map `x` from the last batch predicted (the row that is `x`), or None."""
        if self.last is None or not self.live.on:
            return None
        np = self.np
        t0 = time.perf_counter()
        t, out = self.last
        t = np.asarray(t)
        xx = np.asarray(x).astype(np.uint8).reshape(1, -1)
        hit = np.flatnonzero((t.reshape(len(t), -1) == xx).all(1))
        self.live.spent += time.perf_counter() - t0
        return self.live.load(out[hit[0]]) if len(hit) else None

    def tick(self, n: int) -> None:
        if self.counter is not None:
            self.counter(n)

    def predict(self, x):
        return self.ev.predict(x[None].astype(self.np.uint8))[0]

    def fill(self, run, budget):
        """furnish.furnish lines 166 to 205 for one run with a fixed order (as smoke_run.py part B, proven equal)."""
        np, torch, F, EV = self.np, self.torch_mod, self.F, self.EV
        objective = self.req.get("objective", "max")
        x = run["x"]
        free = [(k, uid, [(nm, *F._pixels(st, k)) for nm, st in cs]) for k, uid, cs in self.b.free(run)]
        total = len(free)
        self.prog.set("fill", 0, total)
        model, net, dev = self.ev.model, self.ev.model.model, self.ev.model.device
        prox = F._proximity(x, model).to(dev)
        excl = torch.from_numpy(EV.excluded_cells(x)).to(dev)
        t0 = time.perf_counter()
        timed_out = False
        lv, pending, started = self.live, None, False
        while True:
            X = torch.from_numpy(x[None]).to(dev).requires_grad_(True)
            util = net(F._model_input(X, prox))[:, :16] * 85.0
            present = (X[:, :16].detach() > 0) & ~excl
            obj, peak = F._objective(util, present, objective)
            run["trace"].append(float(peak[0].detach()))
            if lv.on:           # H280: the load the loop has just computed, after the interior placed last
                load = lv.load(util)
                if not started:
                    lv.emit("start", stage="fill", load=load)
                    started = True
                elif pending is not None:
                    lv.emit("place", **pending, load=load)
                pending = None
            if not free:
                break
            if time.perf_counter() - t0 > budget:
                timed_out = True
                break
            obj.sum().backward()
            g = X.grad[0].cpu().numpy()
            best = None
            for a, (k, uid, cs) in enumerate(free):
                for nm, ch, rr, cc in cs:
                    new = x[ch, rr, cc] == 0
                    s = float(g[ch[new], rr[new], cc[new]].sum())
                    if best is None or s < best[0]:
                        best = (s, a, nm, ch, rr, cc)
            s, a, nm, ch, rr, cc = best
            k, uid, _ = free.pop(a)
            x[ch, rr, cc] = 1
            run["placed"].append({"storey": k, "unit": uid, "interior": nm, "score": s})
            self.prog.set(done=total - len(free))
            if lv.on:
                pending = {"stage": "fill", "storey": k, "unit": uid, "apartment": _apartment_of(self.b, k, uid),
                           "interior": nm, "moved": _moved_of(self.b, k, uid, nm), "n": total - len(free), "of": total}
        if timed_out:
            # The units the budget left out get their first candidate, so that no apartment with a candidate stays
            # empty; the result's warnings say so.
            run["late"] = []
            for k, uid, cs in free:
                nm, ch, rr, cc = cs[0]
                x[ch, rr, cc] = 1
                run["placed"].append({"storey": k, "unit": uid, "interior": nm, "score": None})
                run["late"].append(uid)
                lv.emit("place", stage="fill", storey=k, unit=uid, apartment=_apartment_of(self.b, k, uid), interior=nm,
                        moved=_moved_of(self.b, k, uid, nm), n=len(run["placed"]), of=total, load=None)
            self.prog.set(done=total)
        return timed_out

    def reloop(self, run, budget):
        R = self.R
        items = [p for p in run["placed"] if not p.get("swapped") and len(run["cand"][p["storey"]].get(p["unit"], [])) > 1]
        total = max(1, len(items) * R.MAX_PASSES)
        calls = {"n": -1}                                     # the first prediction is the start state

        n_apts = max(1, len(items))

        def count(_n):
            calls["n"] += 1
            v = max(calls["n"], 1)                            # the visit now running, 1, 2, ...
            self.prog.set(done=min(calls["n"] if calls["n"] > 0 else 0, total),
                          message=reloop_words((v - 1) % n_apts + 1, len(items), min((v - 1) // n_apts + 1,
                                                                                     R.MAX_PASSES), R.MAX_PASSES))

        self.prog.set("reloop", 0, total, reloop_words(min(1, len(items)), len(items), 1, R.MAX_PASSES))
        self.counter = count
        lv = self.live

        def log(msg="", *_a):
            """H280: their line for an exchanged interior ("reloop: storey k unit U old -> new, a -> b") as a live line,
            with the load of the batch it was chosen from."""
            if "reloop: storey " not in str(msg):
                return
            head = str(msg).rsplit(", ", 1)[0].strip()
            for p in run["placed"]:
                pre = f"reloop: storey {p['storey']} unit {p['unit']} {p['interior']} -> "
                if head.startswith(pre):
                    new = head[len(pre):]
                    lv.emit("swap", stage="reloop", storey=p["storey"], unit=p["unit"],
                            apartment=_apartment_of(self.b, p["storey"], p["unit"]), to=new,
                            moved=_moved_of(self.b, p["storey"], p["unit"], new), load=self.last_load(run["x"]),
                            words=self.prog.message,
                            **{"from": p["interior"]})
                    return
        try:
            s = R.reloop_option(self.ev, run, "greedy", self.req.get("objective", "max"), True,
                                log if lv.on else (lambda *a: None), max_seconds=budget)
        finally:
            self.counter = None
        self.prog.set(done=total)
        return {"order": s["order"], "changed": s["changed"], "visited": s["visited"], "passes": s["passes"],
                "evaluations": s["evaluations"], "seconds": s["seconds"], "timed_out": s["timedOut"],
                "score_before": s["scoreBefore"], "score_after": s["scoreAfter"]}, bool(s["timedOut"])

    def thin(self, run, tol, budget):
        TH = self.TH
        total = sum(len(TH.pieces(run["x"], k, st)) for k, st in sorted(TH.interior_steps_by_storey(run).items()))
        evals = {"n": -1}                                     # the start prediction is no check

        lv, E, V = self.live, self.b.E, self.b.V
        seen = {"steps": None}                                # H280: the interior steps present at the start, not yet out

        def ch_of(k, st):
            return E.xwall_ch(k) if st[0] == "x" else E.ywall_ch(k)

        def count(n):
            evals["n"] += n
            self.prog.set(done=min(max(evals["n"], 0), total))
            if lv.on and seen["steps"] is None:               # the start prediction: the load with every wall
                x = run["x"]
                seen["steps"] = [(k, st) for k, sts in sorted(TH.interior_steps_by_storey(run).items()) for st in sorted(sts)
                                 if x[ch_of(k, st), st[1], st[2]] > 0]
                lv.emit("start", stage="thin", load=self.last_load(x))

        def log(msg="", *_a):
            """H280: after each round their line ("thin round r: -n pieces, t of N out, ...") as a live line: the sides
            taken out in the round and the load of the batch they were checked in."""
            if "thin round" not in str(msg) or seen["steps"] is None:
                return
            x = run["x"]
            gone = [(k, st) for k, st in seen["steps"] if x[ch_of(k, st), st[1], st[2]] == 0]
            if not gone:
                return
            left = set(gone)
            seen["steps"] = [ks for ks in seen["steps"] if ks not in left]
            m = THIN_RE.search(str(msg))
            lv.emit("thin", stage="thin", removed=[[k, *[round(float(v), 3) for v in V._segment(self.b.frame, st)]] for k, st in gone],
                    out=int(m.group(1)) if m else None, pieces=int(m.group(2)) if m else None, checked=self.prog.done,
                    total=self.prog.total, load=self.last_load(x))

        self.prog.set("thin", 0, total)
        self.counter = count
        try:
            s = TH.thin_option(self.ev, run, tol, log if lv.on else (lambda *a: None), max_seconds=budget)
        finally:
            self.counter = None
        self.prog.set(done=total)
        return {"tol": s["tol"], "pieces": s["pieces"], "pieces_all": s["piecesAll"], "removed_m": s["removedM"],
                "interior_m": s["interiorM"], "evaluations": s["evaluations"], "seconds": s["seconds"],
                "timed_out": s["timedOut"]}, bool(s["timedOut"])


# --------------------------------------------------------------------------- the run

DEFAULT_BUDGET = {"fill": 600, "reloop": 300, "thin": 600}


def run_request(req: dict, engine_name: str, weights: Path | None, prog: Progress,
                partial: Path | None = None) -> dict:
    """The stages of the request; after every stage but the last, `partial` (when given) holds a valid result of the
    stages done so far."""
    t0 = time.perf_counter()
    prog.set("load", 0, 1)
    bld = Building(req)
    if engine_name == "standin":
        eng = StandIn(req, bld, prog)
    else:
        if weights is None:
            raise Refused(f"the surrogate's weights are missing ({weights}): set STC_SURROGATE_WEIGHTS.")
        check_weights(Path(weights))
        eng = Stbridge(req, bld, prog, Path(weights))
    eng.live = live = Live(live_path(prog.path))            # H280: the run shown while it runs
    try:
        return _stages(req, eng, bld, prog, partial, engine_name, t0, live)
    finally:
        live.close()


def _stages(req, eng, bld, prog, partial, engine_name, t0, live) -> dict:
    EV, np = bld.EV, bld.np
    live.grid(bld)
    stages = list(req["stages"])
    budget = {**DEFAULT_BUDGET, **(req.get("budget_s") or {})}
    run = bld.run()
    real = eng.predict(bld.base.astype(np.float32))
    srch = _search(req, bld, eng, prog, live)      # H351, H363: the fill's weighted search (build, improve), None without `search`
    st = {"real": real, "done": [], "timed_out": [], "warnings": list(bld.enc.warnings) + list(bld.notes), "thinning": None,
          "reloop": None, "seconds": {"load": time.perf_counter() - t0},
          "measures": {"outline": measure(EV, real, bld.base), "filled": None, "relooped": None, "thinned": None}}
    prog.set(done=1)

    def doc_now() -> dict:
        trace = [round(float(v), 4) for v in run.get("trace", []) if v is not None]
        if not trace:
            trace = [st["measures"]["outline"]["max_util"], measure(EV, st["real"], run["x"])["max_util"]]
        seconds = {k: (0.0 if engine_name == "standin" else round(v, 2)) for k, v in st["seconds"].items()}
        doc = {
            "format": FM.RESULT,
            "engine": {"name": eng.name, "manifest": manifest_sha(), "device": eng.device, "torch": eng.torch},
            "stages_done": list(st["done"]), "timed_out": list(st["timed_out"]), "seconds": seconds,
            "measures": dict(st["measures"]), "units": _units(bld, run), **_drawing(bld, run, st["real"]),
            "thinning": st["thinning"], "reloop": st["reloop"], "trace": trace, "warnings": list(st["warnings"]),
        }
        if srch is not None:
            doc["search"] = srch.result()
        probs = FM.result_problems(doc)
        if probs:
            raise RuntimeError("the worker built an invalid result: " + " ".join(probs[:3]))
        return doc

    def finish(stage: str, t: float, key: str) -> None:
        st["seconds"][stage] = time.perf_counter() - t
        st["done"].append(stage)
        st["real"] = eng.predict(run["x"])
        st["measures"][key] = measure(EV, st["real"], run["x"])
        if partial is not None and stage != stages[-1]:
            write_json(partial, doc_now())          # what a later crash or stop leaves behind

    if "fill" in stages:
        t = time.perf_counter()
        if (srch.build if srch is not None else eng.fill)(run, budget["fill"]):
            st["timed_out"].append("fill")
            late = run.get("late", [])
            st["warnings"].append(f"the fill reached its budget of {budget['fill']} s; {len(late)} apartments got "
                                  f"their first candidate without the surrogate's choice: " + ", ".join(late))
        finish("fill", t, "filled")
    if "reloop" in stages:
        t = time.perf_counter()
        st["reloop"], to = (srch.improve if srch is not None else eng.reloop)(run, budget["reloop"])
        if engine_name == "standin":
            st["reloop"]["seconds"] = 0.0
        if to:
            st["timed_out"].append("reloop")
        finish("reloop", t, "relooped")
    if "thin" in stages:
        t = time.perf_counter()
        st["thinning"], to = thin_keeping_locks(eng, bld, run, req, st["warnings"], float(req.get("tol", 0.05)), budget["thin"])
        if to:
            st["timed_out"].append("thin")
        finish("thin", t, "thinned")
    return doc_now()


def _search(req, bld, eng, prog, live):
    """H351: the search of `search.py` (loaded by its file path) when the request has `search`, else None. Since H363
    (IN129) it has no stage of its own for the walls: a search request has the stages fill and reloop only."""
    if not req.get("search"):
        return None
    mod = sys.modules.get("stc_structure_search")
    if mod is None:
        spec = importlib.util.spec_from_file_location("stc_structure_search", HERE / "search.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        sys.modules["stc_structure_search"] = mod
    return mod.Search(req, bld, eng, prog, live, write_json)


def thin_keeping_locks(eng, bld: Building, run, req: dict, warnings: list, tol: float, budget) -> tuple:
    """The thinning under the one lock rule (H342, H350): (thinning summary, timed out). Their `thin_option` (or the
    stand-in's) runs unchanged; what is locked is kept from it for its run and put back after:

    - `keep_walls` [[storey, unit]] (locked apartments): the unit's placed interior is hidden from the thinning, so none
      of its interior walls is a candidate; they stay in the map and carry;
    - `keep_sides` [[storey, unit, [[x1, y1, x2, y2], ...]]] (H350, locked rooms of an apartment that is not locked):
      those sides of the unit's interior are no candidates (its step set is cut for the run), the others are;
    - `keep_walls_off` [[storey, unit, [[x1, y1, x2, y2], ...]]] (H350): the walls an earlier run made non-load-bearing
      in a locked unit or locked room leave the map before the thinning (its start state and tolerance are without
      them) and join its removed walls after it, so the locked part is exactly as it was; thin_option starts by putting
      back run["removed"], so they are added only after it.

    The summary gets `kept_units`, `kept_sides`, `kept_off` (sides) and `kept_off_m`."""
    keep = {(int(k), str(u)) for k, u in req.get("keep_walls") or []}
    sides = {(int(k), str(u)): w for k, u, w in req.get("keep_sides") or []}
    placed = run["placed"]
    off = kept_off(bld, run, req.get("keep_walls_off") or [], keep | set(sides), warnings)
    for k, steps in off.items():
        bld.put(run["x"], k, steps, 0)
    cut, saved, hide = 0, [], set(keep)
    for p in placed:
        ws = sides.get((p["storey"], p["unit"]))
        if not ws or (p["storey"], p["unit"]) in keep:
            continue
        mine = unit_sides(bld, run, p)
        drop = {mine[kk] for kk in {_side_key(w[:2], w[2:]) for w in ws} if kk in mine}
        cut += len(drop)
        if drop >= set(mine.values()):      # every wall locked: hidden as a locked unit is (an empty set would be derived again)
            hide.add((p["storey"], p["unit"]))
            continue
        cs = run["cand"][run["order"][p["storey"]]][p["unit"]]
        saved.append((cs, list(cs)))
        cs[:] = [(cid, frozenset(st) - drop if cid == p["interior"] else st) for cid, st in cs]
    if hide:
        run["placed"] = [x for x in placed if (x["storey"], x["unit"]) not in hide]
    try:
        th, to = eng.thin(run, tol, budget)
    finally:
        run["placed"] = placed
        for cs, before in saved:
            cs[:] = before
    for k, steps in off.items():
        run.setdefault("removed", {}).setdefault(k, []).extend(steps)
    if th is not None:
        th["kept_units"] = sum(1 for x in placed if (x["storey"], x["unit"]) in keep)
        th["kept_sides"] = cut
        n_off = sum(len(v) for v in off.values())
        th["kept_off"] = n_off
        th["kept_off_m"] = round(n_off * FM.GRID, 3)
    return th, to


def _side_key(a, b) -> tuple:
    p, q = (round(float(a[0]), 2), round(float(a[1]), 2)), (round(float(b[0]), 2), round(float(b[1]), 2))
    return (p, q) if p <= q else (q, p)


def unit_sides(bld: Building, run, p) -> dict:
    """{world side key: wall step} of the interior walls of placed interior `p`."""
    out = {}
    for s in bld.steps_of(run, p):
        x1, y1, x2, y2 = bld.V._segment(bld.frame, s)
        out[_side_key((x1, y1), (x2, y2))] = s
    return out


def kept_off(bld: Building, run, given: list, keep: set, warnings: list) -> dict:
    """{storey: [wall steps]} of `given` ([[storey, unit, [[x1, y1, x2, y2], ...]]], request `keep_walls_off`): per
    locked unit (also in `keep`, placed with its fixed interior) the interior wall steps of its interior whose world
    side is one of its walls; a side that is no wall of the unit's interior is not used (another unit's wall), a unit
    not placed is named in `warnings`."""
    at = {(p["storey"], p["unit"]): p for p in run["placed"]}
    out = {}
    for k, uid, walls in given:
        k, uid = int(k), str(uid)
        p = at.get((k, uid))
        if (k, uid) not in keep or p is None:
            warnings.append(f"unit {uid} on storey {k}: its kept walls were not used (nothing of it is locked, or it is not placed).")
            continue
        mine = unit_sides(bld, run, p)
        want = {_side_key(w[:2], w[2:]) for w in walls}
        steps = sorted(mine[kk] for kk in want if kk in mine)
        if steps:
            out.setdefault(k, []).extend(steps)
    return out


def _units(bld: Building, run) -> list:
    at = {(p["storey"], p["unit"]): (i + 1, p["interior"]) for i, p in enumerate(run["placed"])}
    out = []
    for u in bld.units:
        hit = at.get((u["storey"], u["unit"]))
        e = {"unit": u["unit"], "storey": u["storey"], "apartment": u["apartment"],
             "chosen": hit[1] if hit else None, "order": hit[0] if hit else None,
             "reason": None if hit else "no candidate"}
        if u.get("left_out"):           # H276: the candidates left out (request `leave_out`), each with its reason
            e["left_out"] = list(u["left_out"])
        if hit and u.get("moves", {}).get(hit[1]):   # H278: the chosen candidate was moved onto the grid by [x, y] m
            e["moved"] = list(u["moves"][hit[1]])
        out.append(e)
    return out


def _drawing(bld: Building, run, real) -> dict:
    """Per storey every grid side (carrying, with its utilisation; not carrying, null) and every slab cell; the roof.
    Contract section 3: a side carries when it is set in the final map, it does not when the thinning removed it."""
    np, E, EV, V, frame = bld.np, bld.E, bld.EV, bld.V, bld.frame
    x = run["x"]
    excl = EV.excluded_cells(x.astype(np.uint8))
    removed = run.get("removed", {})

    def pt(v):
        return [round(float(v[0]), 3), round(float(v[1]), 3)]

    def slab(ch):
        out = []
        for r, c in np.argwhere(x[ch] > 0):
            cx, cy = V._cell(frame, int(r), int(c))
            out.append({"x": round(float(cx), 3), "y": round(float(cy), 3), "util": round(float(real[ch, r, c]), 4),
                        "excluded": bool(excl[ch, r, c])})
        out.sort(key=lambda d: (d["x"], d["y"]))
        return out

    storeys = []
    for k in range(bld.n):
        walls = []
        for kind, ch in (("x", E.xwall_ch(k)), ("y", E.ywall_ch(k))):
            for r, c in np.argwhere(x[ch] > 0):
                x1, y1, x2, y2 = V._segment(frame, (kind, int(r), int(c)))
                walls.append({"a": pt((x1, y1)), "b": pt((x2, y2)),
                              "kind": "outline" if bld.base[ch, r, c] else "interior",
                              "load_bearing": True, "util": round(float(real[ch, r, c]), 4)})
        for s in removed.get(k, []):
            x1, y1, x2, y2 = V._segment(frame, tuple(s))
            walls.append({"a": pt((x1, y1)), "b": pt((x2, y2)), "kind": "interior", "load_bearing": False,
                          "util": None})
        walls.sort(key=lambda w: (w["a"], w["b"]))
        storeys.append({"storey": k, "walls": walls, "slab": slab(E.slab_ch(k))})
    return {"storeys": storeys, "roof": {"slab": slab(E.slab_ch(bld.n))}}


def partial_path(result: Path) -> Path:
    """`result.json` -> `result.partial.json`: the result of the stages finished so far."""
    return result.with_name(result.stem + ".partial" + result.suffix)


def _unit_of(problem: str) -> str | None:
    import re

    m = re.match(r"units\[\d+\] \(([^)]+)\)", problem)
    return m.group(1) if m else None


def one(request: Path, result: Path, progress: Path, engine: str, weights_arg) -> int:
    """One run: the request file in, the result file out (the exit codes of the module docstring)."""
    result, prog = Path(result), Progress(Path(progress))
    try:
        try:
            req = json.loads(Path(request).read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            raise Refused(f"the request file cannot be read: {e}") from None
        probs = FM.request_problems(req)
        if probs:
            raise Refused(" ".join(probs), _unit_of(probs[0]))
        weights = Path(weights_arg) if weights_arg else default_weights()
        doc = run_request(req, engine, weights, prog, partial_path(result))
    except Refused as e:
        write_json(result, {"format": FM.ERROR, "error": str(e), "unit": e.unit})
        return 2
    except BaseException as e:  # noqa: BLE001 - every crash becomes an error document
        last = traceback.format_exception_only(type(e), e)[-1].strip()
        try:
            write_json(result, {"format": FM.ERROR, "error": last, "unit": None})
        finally:
            traceback.print_exc()
        return 3
    write_json(result, doc)
    return 0


# --------------------------------------------------------------------------- the outlines of many requests (H331)
# The ranking of a Generate needs per option only `measures.outline`: the first prediction of a run, on the outlines'
# walls before any stage. A run of its own per option costs its stages, its drawing and a result of about 0.4 MB besides
# that one prediction (0.2 s against 0.05 s on the test building, and the client's files and polls on top). A batch file
# (`FM.OUTLINES`) lists the requests; each is predicted alone exactly as `_stages` makes its first prediction (the same
# Building, engine and call), never in a stack with others (a batched prediction differs in the fourth decimal).

def outline_of(req: dict, engine_name: str, weights: Path | None, prog: Progress) -> dict:
    """{state done, outline, engine, seconds} of one request, or {state failed, error}."""
    t0 = time.perf_counter()
    try:
        probs = FM.request_problems(req)
        if probs:
            raise Refused(" ".join(probs), _unit_of(probs[0]))
        bld = Building(req)
        if engine_name == "standin":
            eng = StandIn(req, bld, prog)
        else:
            if weights is None:
                raise Refused(f"the surrogate's weights are missing ({weights}): set STC_SURROGATE_WEIGHTS.")
            check_weights(Path(weights))
            eng = Stbridge(req, bld, prog, Path(weights))
        real = eng.predict(bld.base.astype(bld.np.float32))
        return {"state": "done", "outline": measure(bld.EV, real, bld.base), "engine": eng.name,
                "seconds": round(time.perf_counter() - t0, 3)}
    except Exception as e:  # noqa: BLE001 - one request that fails leaves the others
        return {"state": "failed", "error": (str(e) if isinstance(e, Refused) else f"{type(e).__name__}: {e}")[:300]}


def outlines(batch: Path, result: Path, progress: Path, engine: str, weights_arg) -> int:
    """The batch file in, `{format OUTLINES_RESULT, runs {key: answer}}` out (exit codes as `one`)."""
    result, prog = Path(result), Progress(Path(progress))
    try:
        try:
            doc = json.loads(Path(batch).read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            raise Refused(f"the batch file cannot be read: {e}") from None
        runs = doc.get("runs") if isinstance(doc, dict) and doc.get("format") == FM.OUTLINES else None
        if not isinstance(runs, list) or not all(isinstance(r, dict) and isinstance(r.get("key"), str) for r in runs):
            raise Refused(f"the batch file is not an {FM.OUTLINES} with runs [{{key, request}}]")
        weights = Path(weights_arg) if weights_arg else default_weights()
        prog.set("outlines", 0, len(runs))
        out = {}
        for i, r in enumerate(runs):
            out[r["key"]] = outline_of(r.get("request"), engine, weights, prog)
            prog.set(done=i + 1)
    except Refused as e:
        write_json(result, {"format": FM.ERROR, "error": str(e), "unit": e.unit})
        return 2
    except BaseException as e:  # noqa: BLE001
        last = traceback.format_exception_only(type(e), e)[-1].strip()
        try:
            write_json(result, {"format": FM.ERROR, "error": last, "unit": None})
        finally:
            traceback.print_exc()
        return 3
    write_json(result, {"format": FM.OUTLINES_RESULT, "runs": out})
    return 0


# --------------------------------------------------------------------------- the warm worker (H250)
# `--serve`: the worker stays and runs one job after the other, each a line of JSON on its standard input
# {request, result, progress, cwd, env}; the surrogate is read once (`surrogate`) and kept. Each job runs as a run of its
# own would: its working folder `cwd` (the run folder), the environment's `STC_STRUCTURE_*` names as the client had them
# (`env`, null: not set), its own output in `<cwd>/worker.log`, the same result file. A job line that cannot be read is
# skipped. The worker ends when its standard input closes (the server ended). `--preload` reads the surrogate before the
# first job (engine stbridge, device auto), so even the first run finds it read.

def _preload(weights) -> None:
    try:
        import torch
        torch.set_num_threads(4)
        w = Path(weights) if weights else default_weights()
        if w is None:
            return
        check_weights(w)
        surrogate(w, device_of(torch, "auto"))
        _modules()
        from stbridge import furnish, reloop, thin  # noqa: F401  (imported once, as a run imports them)
    except BaseException:  # noqa: BLE001  (the first run reads it then and says what is wrong)
        traceback.print_exc()


def _job(job: dict, engine: str, weights_arg) -> int:
    old_env = {k: v for k, v in os.environ.items() if k.startswith("STC_STRUCTURE_")}
    old_cwd = os.getcwd()
    out, err = sys.stdout, sys.stderr
    cwd = Path(job.get("cwd") or Path(job["result"]).parent)
    for k in list(os.environ):
        if k.startswith("STC_STRUCTURE_"):
            del os.environ[k]
    for k, v in (job.get("env") or {}).items():
        if k.startswith("STC_STRUCTURE_") and v is not None:
            os.environ[k] = str(v)
    log = None
    try:
        os.chdir(cwd)
        log = open(cwd / "worker.log", "w", encoding="utf-8", buffering=1)
        sys.stdout = sys.stderr = log
        run = outlines if job.get("kind") == "outlines" else one       # H331: a batch of outline measures
        return run(Path(job["request"]), Path(job["result"]), Path(job["progress"]), engine, weights_arg)
    finally:
        sys.stdout, sys.stderr = out, err
        if log is not None:
            log.close()
        os.chdir(old_cwd)
        for k in list(os.environ):
            if k.startswith("STC_STRUCTURE_"):
                del os.environ[k]
        os.environ.update(old_env)


def serve(engine: str, weights_arg, preload: bool) -> int:
    if preload and engine == "stbridge":
        _preload(weights_arg)
    print("ready", flush=True)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            job = json.loads(line)
            if not all(isinstance(job.get(k), str) for k in ("request", "result", "progress")):
                raise ValueError("a job names request, result and progress")
        except ValueError as e:
            print(f"job skipped: {e}", flush=True)
            continue
        try:
            code = _job(job, engine, weights_arg)
        except BaseException as e:  # noqa: BLE001  (the run folder may be gone; the worker goes on)
            code = 3
            print(f"job failed: {type(e).__name__}: {e}", flush=True)
        print(json.dumps({"result": job["result"], "code": code}), flush=True)
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="The studio's structure worker (Patrick Schäferling's surrogate).")
    ap.add_argument("--request")
    ap.add_argument("--result")
    ap.add_argument("--progress")
    ap.add_argument("--engine", choices=("stbridge", "standin"), default="stbridge")
    ap.add_argument("--weights")
    ap.add_argument("--serve", action="store_true", help="stay and run the jobs given on standard input (H250)")
    ap.add_argument("--preload", action="store_true", help="with --serve: read the surrogate before the first job")
    ap.add_argument("--outlines", action="store_true", help="--request is a batch of requests: their outline measures (H331)")
    a = ap.parse_args(argv)
    if a.serve:
        return serve(a.engine, a.weights, a.preload)
    if not (a.request and a.result and a.progress):
        ap.error("--request, --result and --progress are required (or --serve)")
    return (outlines if a.outlines else one)(Path(a.request), Path(a.result), Path(a.progress), a.engine, a.weights)


if __name__ == "__main__":
    sys.exit(main())
