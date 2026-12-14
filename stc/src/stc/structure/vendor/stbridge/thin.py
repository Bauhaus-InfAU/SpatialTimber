"""
Thin out the load-bearing interior walls of a furnished option (server: POST /runs/<id>/thin).

The walls stay in the plan; "removed" means built as a non-load-bearing partition,
so the surrogate no longer sees them. Only interior walls of the placed pool
interiors are candidates, never unit outlines (party, corridor, core walls) or
the facade.

Unit of removal: a wall piece, the straight run of interior wall steps between
two nodes where another wall meets it or it turns. Single 0.625 m steps would
leave unbuildable stubs.

A piece may go when, against the option with all its walls, no loaded pixel
(slab or wall, any storey) rises above max(its value * (1 + tol), 1.0)
(Patrick's rule): every pixel may rise by `tol` (0.05 = 5 %), and always up to 1.0.

Greedy, guided by the surrogate gradient like the furnishing: each round ranks
the remaining pieces by how little their removal should raise a smooth stress
measure, checks the best ones exactly in one batch, and takes the largest set
of passing pieces that still passes together. A piece that fails once is not
tried again (taking walls out rarely makes things better).
"""

from __future__ import annotations

import json
import os
import pickle
import time

import numpy as np

from .encode import GRID, xwall_ch, ywall_ch
from .evaluate import UTIL_LIMIT, loaded

BATCH = 48          # pieces checked exactly per batch
MAX_COMBINE = 16    # passing pieces tried together per round
MAX_SECONDS = 600   # stop and keep what was found after this long


def _ch(kind: str, k: int) -> int:
    return xwall_ch(k) if kind == "x" else ywall_ch(k)


def interior_steps_by_storey(run) -> dict:
    """{storey: set of wall steps} of the interiors placed in the option."""
    from .view import run_steps

    out = {}
    for p in run["placed"]:
        k = p["storey"]
        src = run["order"][k]
        cands = dict(run["cand"][src].get(p["unit"], []))
        steps = cands.get(p["interior"]) or run_steps(run, src, p["unit"], p["interior"])
        out.setdefault(k, set()).update(steps)
    return out


def pieces(x: np.ndarray, k: int, steps) -> list:
    """Split the interior wall steps of storey k (those present in x) into wall pieces:
    straight runs, broken at every node where a wall of the other direction meets."""
    xw, yw = x[xwall_ch(k)] > 0, x[ywall_ch(k)] > 0
    h, w = xw.shape

    def has_y(r, c):  # a vertical wall step touches node (r, c)
        return (0 < r <= h and yw[r - 1, c]) or (0 <= r < h and yw[r, c])

    def has_x(r, c):  # a horizontal wall step touches node (r, c)
        return (0 < c <= w and xw[r, c - 1]) or (0 <= c < w and xw[r, c])

    out = []
    for kind in ("x", "y"):
        lines = {}
        for s in steps:
            if s[0] == kind and x[_ch(kind, k), s[1], s[2]] > 0:
                line, pos = (s[1], s[2]) if kind == "x" else (s[2], s[1])
                lines.setdefault(line, []).append(pos)
        for line, poss in lines.items():
            poss.sort()
            cur = []
            for pos in poss:
                if cur:
                    # node between step pos-1 and pos
                    crossed = has_y(line, pos) if kind == "x" else has_x(pos, line)
                    if pos != cur[-1] + 1 or crossed:
                        out.append([(kind, line, p) if kind == "x" else (kind, p, line) for p in cur])
                        cur = []
                cur.append(pos)
            if cur:
                out.append([(kind, line, p) if kind == "x" else (kind, p, line) for p in cur])
    return [(k, piece) for piece in out]


def _apply(x: np.ndarray, piece_list, value: int) -> None:
    for k, steps in piece_list:
        for kind, r, c in steps:
            x[_ch(kind, k), r, c] = value


class _Gradient:
    """Gradient of a smooth stress measure w.r.t. the wall map (None without torch/model)."""

    def __init__(self, ev, x):
        try:
            import torch

            from .evaluate import excluded_cells
            from .furnish import _model_input, _proximity
        except Exception:  # noqa: BLE001
            self.ok = False
            return
        self.ok = True
        self.torch = torch
        self.model = ev.model
        self.dev = self.model.device
        self.prox = _proximity(x, self.model).to(self.dev)
        self.excl = torch.from_numpy(excluded_cells(x)).to(self.dev)
        self.inp = _model_input

    def __call__(self, x: np.ndarray) -> np.ndarray:
        t = self.torch
        X = t.from_numpy(x[None].astype(np.float32)).to(self.dev).requires_grad_(True)
        util = self.model.model(self.inp(X, self.prox))[:, :16] * 85.0
        present = (X[:, :16].detach() > 0) & ~self.excl
        beta = 10.0
        j = t.where(present, t.nn.functional.softplus(beta * (util - 0.8)) / beta, t.zeros_like(util)).sum()
        j.backward()
        return X.grad[0].cpu().numpy()


def thin_option(ev, run, tol: float, log=print, max_seconds: float = MAX_SECONDS) -> dict:
    """Thin one option's run in place (run["x"], run["removed"]). Returns a summary."""
    x = run["x"]
    # Start from all walls: an earlier thinning is undone first.
    for k, steps in run.get("removed", {}).items():
        _apply(x, [(k, steps)], 1)
    run["removed"] = {}

    base = ev.predict(x[None].astype(np.uint8))[0][:16]
    limit = np.maximum(base * (1 + tol), UTIL_LIMIT)

    def check(us, xs):
        """Per candidate map: (passes, harm)."""
        out = []
        for u, xx in zip(us, xs):
            pres = loaded(xx)
            bad = pres & (u[:16] > limit)
            harm = float(np.maximum(u[:16] - base, 0)[pres].sum())
            out.append((not bad.any(), harm))
        return out

    cands = []
    for k, steps in sorted(interior_steps_by_storey(run).items()):
        cands += pieces(x, k, steps)
    n_all = len(cands)
    grad = _Gradient(ev, x)
    remaining = list(range(n_all))
    taken = []
    t0 = time.perf_counter()
    evals = 0
    rounds = 0
    timed_out = False
    while remaining:
        if time.perf_counter() - t0 > max_seconds:
            timed_out = True
            break
        rounds += 1
        if grad.ok:
            g = grad(x)
            # removing a piece sets its pixels 1 -> 0: change ~ -sum(g); smallest change first
            score = {i: -sum(float(g[_ch(kd, cands[i][0]), r, c]) for kd, r, c in cands[i][1]) for i in remaining}
            order = sorted(remaining, key=lambda i: score[i])
        else:
            order = list(remaining)
        passing = []
        for a in range(0, len(order), BATCH):
            chunk = order[a:a + BATCH]
            xs = np.repeat(x[None], len(chunk), axis=0)
            for j, i in enumerate(chunk):
                _apply(xs[j], [cands[i]], 0)
            us = ev.predict(xs.astype(np.uint8))
            evals += len(chunk)
            res = check(us, xs)
            failed = {i for i, (ok, _) in zip(chunk, res) if not ok}
            remaining = [i for i in remaining if i not in failed]
            passing = sorted(((h, i) for i, (ok, h) in zip(chunk, res) if ok))
            if passing:
                break
            if time.perf_counter() - t0 > max_seconds:
                timed_out = True
                break
        if not passing:
            break
        # The largest prefix (least harmful first) that still passes together.
        ids = [i for _, i in passing[:MAX_COMBINE]]
        xs = np.repeat(x[None], len(ids), axis=0)
        for j in range(len(ids)):
            _apply(xs[j], [cands[i] for i in ids[: j + 1]], 0)
        us = ev.predict(xs.astype(np.uint8))
        evals += len(ids)
        res = check(us, xs)
        best = max(j for j, (ok, _) in enumerate(res) if ok or j == 0)
        chosen = ids[: best + 1]
        _apply(x, [cands[i] for i in chosen], 0)
        taken += chosen
        remaining = [i for i in remaining if i not in chosen]
        log(f"  thin round {rounds}: -{len(chosen)} pieces, {len(taken)} of {n_all} out, {evals} evaluations")

    removed = {}
    for i in taken:
        k, steps = cands[i]
        removed.setdefault(k, []).extend(steps)
    run["removed"] = removed
    steps_out = sum(len(s) for s in removed.values())
    steps_all = sum(len(s) for _, s in cands)
    return {
        "tol": tol,
        "pieces": len(taken),
        "piecesAll": n_all,
        "removedM": round(steps_out * GRID, 3),
        "interiorM": round(steps_all * GRID, 3),
        "evaluations": evals,
        "seconds": round(time.perf_counter() - t0, 1),
        "timedOut": timed_out,
        "gradient": grad.ok,
    }


def thin(folder: str, ev, rank: int, tol: float | None, log=print) -> dict:
    """Thin option `rank` of a run with tolerance `tol` (None: undo the thinning), update state.pkl and view.json.
    Returns the option's new view entry."""
    from . import evaluate
    from .encode import make_frame
    from .view import option_view

    with open(os.path.join(folder, "state.pkl"), "rb") as f:
        state = pickle.load(f)
    if not 1 <= rank <= len(state["runs"]):
        raise ValueError(f"rank must be 1..{len(state['runs'])}")
    run = state["runs"][rank - 1]
    evaluate.SUPPORT_EXCLUDE = state["support_exclude"]

    if tol is None:
        for k, steps in run.get("removed", {}).items():
            _apply(run["x"], [(k, steps)], 1)
        run["removed"] = {}
        run.pop("thinning", None)
    else:
        if not 0 <= tol <= 1:
            raise ValueError("tolerance must be 0 to 100 %")
        summary = thin_option(ev, run, tol, log)
        _, ms0 = ev.evaluate(_full(run)[None].astype(np.uint8))
        summary["before"] = ms0[0].as_dict()
        run["thinning"] = summary

    real, ms = ev.evaluate(run["x"][None].astype(np.uint8))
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


def _full(run) -> np.ndarray:
    """The option's wall map with every removed wall back in."""
    x = run["x"].copy()
    for k, steps in run.get("removed", {}).items():
        _apply(x, [(k, steps)], 1)
    return x
