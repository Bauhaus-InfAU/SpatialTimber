"""
Second greedy pass over a furnished option, starting from the plans already in it
(server: POST /runs/<id>/reloop).

The first pass placed interiors one by one into a building that was still mostly
empty: early choices did not know their neighbours. Here every apartment with a
pool interior is visited once per pass, in one of three orders. Its interior is
taken out, every plan that fits it is put in instead with all other apartments
as they are, and the surrogate predicts each variant exactly (no gradient
estimate). The best one stays. Passes repeat until nothing changes.

"Best" is the run's own objective, then tie-breaks, so a change somewhere else
than at the peak still counts (a peak at a core corner often cannot move at all):
    objective "max": peak utilization, top 0.5 % mean, overloaded pixels (> 1.0), mean slab utilization
    objective "top": top 0.5 % mean, peak, overloaded pixels, mean slab utilization
each lower is better, compared in this order. The last one is over slab cells only:
their set is the same for every plan, while a mean over walls would favour plans
with more (lightly loaded) wall pixels.
"""

from __future__ import annotations

import time

import numpy as np

from .encode import slab_ch, xwall_ch, ywall_ch
from .evaluate import loaded

ORDERS = ("greedy", "reverse", "worst")
TOP_SHARE = 0.005   # as furnish.TOP_SHARE
EPS = 1e-4          # smaller gains are noise
MAX_PASSES = 3
MAX_SECONDS = 600


def _put(x: np.ndarray, k: int, steps, value: int) -> None:
    for kind, r, c in steps:
        x[xwall_ch(k) if kind == "x" else ywall_ch(k), r, c] = value


def _score(u: np.ndarray, x: np.ndarray, objective: str) -> tuple:
    pres = loaded(x)
    vals = u[:16][pres]
    if not vals.size:
        return (0.0, 0.0, 0.0, 0.0)
    k = max(1, int(TOP_SHARE * vals.size))
    peak = float(vals.max())
    top = float(np.partition(vals, -k)[-k:].mean())
    over = float((vals > 1.0).sum())
    slab = u[0:16:3][pres[0:16:3]]
    mean = float(slab.mean()) if slab.size else 0.0
    return (peak, top, over, mean) if objective == "max" else (top, peak, over, mean)


def _better(a: tuple, b: tuple) -> bool:
    """a clearly better than b: lexicographic, values within EPS count as equal."""
    for p, q in zip(a, b):
        if p < q - EPS:
            return True
        if p > q + EPS:
            return False
    return False


def _unit_peak(u: np.ndarray, x: np.ndarray, run, p, steps) -> float:
    """Highest utilization on the apartment's own slab cells and interior walls."""
    k = p["storey"]
    src = run["order"][k]
    pres = loaded(x)
    best = 0.0
    geo = run["geo"].get((src, p["unit"], p["interior"]))
    if geo is not None:
        _, rooms, r0, c0 = geo
        rr, cc = np.nonzero(rooms >= 0)
        rr, cc = rr + r0, cc + c0
        ch = slab_ch(k)
        m = pres[ch, rr, cc]
        if m.any():
            best = float(u[ch, rr[m], cc[m]].max())
    for kind, r, c in steps:
        ch = xwall_ch(k) if kind == "x" else ywall_ch(k)
        if pres[ch, r, c]:
            best = max(best, float(u[ch, r, c]))
    return best


def reloop_option(ev, run, order: str = "greedy", objective: str = "max", keep_manual: bool = True,
                  log=print, max_passes: int = MAX_PASSES, max_seconds: float = MAX_SECONDS) -> dict:
    """Improve one option's run in place (run["x"], run["placed"]). Returns a summary."""
    if order not in ORDERS:
        raise ValueError(f"order must be one of {', '.join(ORDERS)}")
    x = run["x"]
    # Like a swap: start from all walls load-bearing, a thinning is undone.
    for k, steps in run.pop("removed", {}).items():
        _put(x, k, steps, 1)
    run.pop("thinning", None)

    def cands_of(p):
        return run["cand"][run["order"][p["storey"]]].get(p["unit"], [])

    # The placement graph goes on: a point per change, a mark after every complete sweep.
    def peak_top(sc):
        return (sc[0], sc[1]) if objective == "max" else (sc[1], sc[0])

    trace = run.setdefault("trace", [])
    tops = run.get("traceTop") or []
    run["traceTop"] = tops = [None] * (len(trace) - len(tops)) + list(tops)
    marks = run.setdefault("traceMarks", [])

    def point(sc):
        pk, tp = peak_top(sc)
        trace.append(pk)
        tops.append(tp)

    items = [p for p in run["placed"] if not (keep_manual and p.get("swapped")) and len(cands_of(p)) > 1]
    t0 = time.perf_counter()
    u0 = ev.predict(x[None].astype(np.uint8))[0]
    cur = _score(u0, x, objective)
    start = cur
    if not trace:
        point(cur)
    else:
        # the run may have changed since the last point (swap, edit, thinning undone): start from now
        pk, tp = peak_top(cur)
        if abs(trace[-1] - pk) > EPS or tops[-1] is None or abs(tops[-1] - tp) > EPS:
            point(cur)
    if not marks or marks[-1] != len(trace) - 1:
        marks.append(len(trace) - 1)
    evals = 1
    changed = set()
    passes = 0
    timed_out = False
    u = u0
    while passes < max_passes and not timed_out:
        passes += 1
        if order == "greedy":
            seq = list(items)
        elif order == "reverse":
            seq = list(reversed(items))
        else:
            steps_of = {id(p): dict(cands_of(p)).get(p["interior"], ()) for p in items}
            seq = sorted(items, key=lambda p: -_unit_peak(u, x, run, p, steps_of[id(p)]))
        moved = 0
        for p in seq:
            if time.perf_counter() - t0 > max_seconds:
                timed_out = True
                break
            k = p["storey"]
            cands = cands_of(p)
            now = dict(cands).get(p["interior"])
            if now is None:
                continue
            xs = np.repeat(x[None], len(cands), axis=0)
            for j, (_, steps) in enumerate(cands):
                _put(xs[j], k, now, 0)
                _put(xs[j], k, steps, 1)
            us = ev.predict(xs.astype(np.uint8))
            evals += len(cands)
            scores = [_score(us[j], xs[j], objective) for j in range(len(cands))]
            j = None
            for i in range(len(cands)):
                if cands[i][0] != p["interior"] and _better(scores[i], cur if j is None else scores[j]):
                    j = i
            if j is not None:
                _put(x, k, now, 0)
                _put(x, k, cands[j][1], 1)
                log(f"  reloop: storey {k} unit {p['unit']} {p['interior']} -> {cands[j][0]}, "
                    f"{cur[0]:.3f} -> {scores[j][0]:.3f}")
                p.update(interior=cands[j][0], score=None, relooped=True)
                cur = scores[j]
                u = us[j]
                changed.add((k, p["unit"]))
                moved += 1
                point(cur)
        if not moved:
            point(cur)  # a sweep without a change still shows, as a flat step
        marks.append(len(trace) - 1)
        if not moved:
            break
    return {
        "order": order,
        "keepManual": keep_manual,
        "passes": passes,
        "changed": len(changed),
        "visited": len(items),
        "kept": sum(1 for p in run["placed"] if p.get("swapped")) if keep_manual else 0,
        "evaluations": evals,
        "seconds": round(time.perf_counter() - t0, 1),
        "timedOut": timed_out,
        "objective": objective,
        "scoreBefore": [round(v, 4) for v in start],
        "scoreAfter": [round(v, 4) for v in cur],
        "overBefore": int(start[2]),
        "overAfter": int(cur[2]),
    }


def reloop(folder: str, ev, rank: int, order: str, keep_manual: bool = True, log=print) -> dict:
    """Reloop option `rank` of a run, update state.pkl and view.json. Returns the option's new view entry."""
    import json
    import os
    import pickle

    from . import evaluate
    from .encode import make_frame
    from .view import option_view

    with open(os.path.join(folder, "state.pkl"), "rb") as f:
        state = pickle.load(f)
    if not 1 <= rank <= len(state["runs"]):
        raise ValueError(f"rank must be 1..{len(state['runs'])}")
    run = state["runs"][rank - 1]
    evaluate.SUPPORT_EXCLUDE = state["support_exclude"]

    _, ms0 = ev.evaluate(run["x"][None].astype(np.uint8))
    summary = reloop_option(ev, run, order, state.get("objective", "max"), keep_manual, log)
    summary["before"] = ms0[0].as_dict()
    run["reloop"] = summary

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
