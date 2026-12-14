"""
Furnish apartments with pool interiors, guided by the surrogate's gradient.

    python -m stbridge furnish EXPORT.json --surrogate PATH --composer PATH [--options 5] [--objective max|top]

For the best `--options` subdivision options of the export (app rank), in
every stacking order of their floors, all at once in one batch:

1. Start from the unit outlines only (party, corridor and core walls).
2. Forward and backward pass of the objective (peak utilization) w.r.t. the
   binary wall map. The gradient g says, per wall pixel, how the objective
   changes when that pixel becomes a wall.
3. Score every pool interior of every still empty apartment by g . dx, where
   dx are the interior's wall pixels not yet set; place the best one.
4. Repeat until no empty apartment has a pool interior. No second pass.

Afterwards every run is evaluated exactly; per option the floor order with
the lowest peak utilization wins. Apartments without a pool interior stay
empty (to be generated live).

Objective: `max` is the peak utilization over all loaded pixels; its gradient
only follows the one peak pixel. `top` is the mean of the highest 0.5 % of
loaded pixels, a smoothed peak. Decisions and reports always use the exact
peak (`max_util`).
"""

from __future__ import annotations

import argparse
import csv
import itertools
import json
import os
import time

import numpy as np
import torch

from .encode import C, H, W, SUPPORT_CH, cell_mask, encode_option, make_frame, reorder_floors, ring_steps, xwall_ch, ywall_ch
from .evaluate import Evaluator, UTIL_LIMIT, excluded_cells
from .pipeline import Settings, load_export
from .pool import PoolIndex, access_ok, access_steps, daylight_ok, interior_steps, load_pool
from .report import write_report
from .view import write_state, write_view
from . import evaluate

TOP_SHARE = 0.005


def _model_input(x17: torch.Tensor, prox: torch.Tensor) -> torch.Tensor:
    """(R, 17, H, W) -> (R, 20, H, W) as FEMSurrogate.preprocess builds it (coordinates, support proximity)."""
    r = x17.shape[0]
    xv = torch.linspace(0, 1, W, device=x17.device).view(1, 1, 1, W).expand(r, 1, H, W)
    yv = torch.linspace(0, 1, H, device=x17.device).view(1, 1, H, 1).expand(r, 1, H, W)
    return torch.cat([x17, xv, yv, prox.expand(r, 1, H, W)], dim=1)


def _proximity(x: np.ndarray, model) -> torch.Tensor:
    p = model.add_proximity_map(x.astype(np.float32))[-1]
    return torch.from_numpy(p).view(1, 1, H, W)


def _objective(util: torch.Tensor, present: torch.Tensor, kind: str) -> tuple[torch.Tensor, torch.Tensor]:
    """Per run: (objective, exact peak). util and present are (R, 16, H, W)."""
    flat = torch.where(present, util, torch.full_like(util, -1e9)).flatten(1)
    peak = flat.max(1).values
    if kind == "max":
        return peak, peak
    k = max(1, int(TOP_SHARE * present[0].sum().item()))
    return flat.topk(k, dim=1).values.mean(1), peak


def candidates(building, option, frame, index, facade, geo=None):
    """Per floor of the option (export floor order): {unit_id: [(drawing hash, steps), ...]}.

    `geo`, when given, collects {(floor, unit_id, name): (room types, rooms, r0, c0)} for view.json.
    """
    enc = encode_option(building, option, frame=frame)
    slab = cell_mask(frame, [c["points"] for c in building["contours"]])
    out = []
    for fi, masks in enumerate(enc.unit_masks):
        floor = {}
        units = np.zeros_like(slab)
        for m in masks.values():
            units |= m
        for uid, m in masks.items():
            seen, cands = set(), []
            access = access_steps(m, units, slab)
            for d, name, rooms, r0, c0 in index.match(m):
                if not daylight_ok(rooms, d.types, r0, c0, facade):
                    continue
                if not access_ok(rooms, d.types, r0, c0, access):
                    continue
                steps = frozenset(interior_steps(rooms, d.types, r0, c0))
                if steps in seen:          # different drawings, same walls
                    continue
                seen.add(steps)
                cands.append((f"{d.hash[:12]}:{name}", steps))
                if geo is not None:
                    geo[(fi, uid, cands[-1][0])] = (d.types, rooms, r0, c0)
            floor[uid] = cands
        out.append(floor)
    return out


def coverage(export, index_for) -> list:
    """Pool plans that fit each apartment, with the same filters as the placement
    (outline, daylight, access). `index_for(swap)` returns a PoolIndex for the frame.

    Returns per option [{"floor": n, "units": {unit_id: plans}}, ...] in export floor order.
    """
    building = export["building"]
    frame = make_frame(building)
    index = index_for(frame.swap)
    facade = set()
    for c in building["contours"]:
        facade |= ring_steps(frame, c["points"])
    out = []
    for o in export["options"]:
        floors = sorted(o["floors"], key=lambda f: f["floor"])
        cand = candidates(building, o, frame, index, facade)
        out.append([{"floor": fl["floor"], "units": {uid: len(cs) for uid, cs in cand[k].items()}}
                    for k, fl in enumerate(floors)])
    return out


def _pixels(steps, k):
    """Wall steps of storey k -> (channel, row, col) index arrays."""
    ch = [xwall_ch(k) if s[0] == "x" else ywall_ch(k) for s in steps]
    rr = [s[1] for s in steps]
    cc = [s[2] for s in steps]
    return np.array(ch), np.array(rr), np.array(cc)


def furnish(export, ev: Evaluator, pool, n_options: int = 5, objective: str = "max",
            facade_walls: bool = True, log=print):
    """`pool` is a Building Composer path or the drawings `load_pool` returned (the server keeps them loaded)."""
    building = export["building"]
    frame = make_frame(building)
    index = PoolIndex(load_pool(pool) if isinstance(pool, str) else pool, transpose=frame.swap)
    facade = set()
    for c in building["contours"]:
        facade |= ring_steps(frame, c["points"])

    opts = sorted(range(len(export["options"])), key=lambda i: export["options"][i]["rank"])[:n_options]
    runs = []          # one per (option, floor order)
    for i in opts:
        o = export["options"][i]
        geo = {}
        cand = candidates(building, o, frame, index, facade, geo)
        for order in itertools.permutations(range(len(o["floors"]))):
            x = encode_option(building, reorder_floors(o, order), facade_walls=facade_walls, frame=frame).tensor
            free = []      # (storey, unit id, [(name, ch, rr, cc), ...])
            for k, p in enumerate(order):
                for uid, cs in cand[p].items():
                    if cs:
                        free.append((k, uid, [(nm, *_pixels(st, k)) for nm, st in cs]))
            runs.append({"option": i, "order": order, "x": x.astype(np.float32), "free": free,
                         "placed": [], "trace": [], "traceTop": [], "geo": geo, "cand": cand,
                         "empty": [(k, uid) for k, p in enumerate(order) for uid, cs in cand[p].items() if not cs]})
    covered = sum(len(r["free"]) for r in runs)
    total = covered + sum(len(r["empty"]) for r in runs)
    log(f"{len(opts)} options, {len(runs)} runs (all floor orders), apartments with a pool interior "
        f"{covered}/{total} ({100 * covered / max(total, 1):.0f}%)")

    model = ev.model
    net = model.model
    dev = model.device
    prox = _proximity(runs[0]["x"], model).to(dev)
    excl = torch.from_numpy(excluded_cells(runs[0]["x"])).to(dev)   # same supports in every run
    t0 = time.perf_counter()
    step = 0
    while True:
        active = [r for r in runs if r["free"]]
        X = torch.from_numpy(np.stack([r["x"] for r in runs])).to(dev).requires_grad_(True)
        out = net(_model_input(X, prox))
        util = out[:, :16] * 85.0
        present = (X[:, :16].detach() > 0) & ~excl
        obj, peak = _objective(util, present, objective)
        # Second line of the placement graph: mean of the top 0.5 % pixels.
        top = obj.detach() if objective != "max" else _objective(util.detach(), present, "top")[0]
        for r, p, t in zip(runs, peak.tolist(), top.tolist()):
            r["trace"].append(p)
            r["traceTop"].append(t)
        if not active:
            break
        idx = [runs.index(r) for r in active]
        obj[idx].sum().backward()
        g = X.grad.cpu().numpy()
        step += 1
        for r, gi in zip(active, (g[j] for j in idx)):
            best = None
            for a, (k, uid, cs) in enumerate(r["free"]):
                for nm, ch, rr, cc in cs:
                    new = r["x"][ch, rr, cc] == 0
                    s = float(gi[ch[new], rr[new], cc[new]].sum())
                    if best is None or s < best[0]:
                        best = (s, a, nm, ch, rr, cc)
            s, a, nm, ch, rr, cc = best
            k, uid, _ = r["free"].pop(a)
            r["x"][ch, rr, cc] = 1
            r["placed"].append({"storey": k, "unit": uid, "interior": nm, "score": s})
        log(f"  step {step}: placed in {len(active)} runs, median peak {np.median([r['trace'][-1] for r in runs]):.2f}")
    took = time.perf_counter() - t0
    log(f"greedy done in {step} steps, {took:.1f}s on {dev}")

    xs = np.stack([r["x"] for r in runs]).astype(np.uint8)
    real, ms = ev.evaluate(xs)
    for r, m in zip(runs, ms):
        r["metrics"] = m
    best = {}
    for j, r in enumerate(runs):
        if r["option"] not in best or ms[j].max_util < ms[best[r["option"]]].max_util:
            best[r["option"]] = j
    chosen = sorted(best.values(), key=lambda j: ms[j].max_util)
    return runs, real, ms, chosen, took


def main(argv=None):
    from .cli import add_settings_args

    ap = argparse.ArgumentParser(prog="stbridge furnish", description="Furnish apartments with pool interiors, gradient-guided.")
    ap.add_argument("export")
    ap.add_argument("--composer", required=True, help="path to the SpatialTimber-Building_Composer clone (pool)")
    ap.add_argument("--options", type=int, default=5, help="best subdivision options to furnish (app rank)")
    ap.add_argument("--objective", choices=("max", "top"), default="max")
    ap.add_argument("--out", help="output folder (default: <export>.furnished/)")
    add_settings_args(ap)
    args = ap.parse_args(argv)

    export = load_export(args.export)
    out = args.out or os.path.splitext(args.export)[0] + f".furnished-{args.objective}"
    ev = Evaluator(args.surrogate, device=args.device, batch_size=args.batch)
    runs, real, ms, chosen, took = furnish(export, ev, args.composer, args.options, args.objective, facade_walls=True)
    rows = write_outputs(out, export, runs, real, ms, chosen, took, args.objective, os.path.basename(args.export))
    for row in rows:
        print(f"  #{row['rank']} option {row['option_index']} floors {row['floor_order']}: max {row['max_util_start']:.2f} -> "
              f"{row['max_util']:.2f}, p99 {row['p99_util']:.2f}, placed {len(row['placed'])}, empty {len(row['empty_apartments'])}")
    print(f"-> {out}")


def write_outputs(out, export, runs, real, ms, chosen, took, objective, name, facade_walls=True) -> list:
    """furnish.json, ranking.csv, report.html and view.json (the best floor order of every option) in `out`; returns the rows."""
    os.makedirs(out, exist_ok=True)
    rows = []
    for rank, j in enumerate(chosen, 1):
        r = runs[j]
        rows.append({
            "rank": rank,
            "option_index": export["options"][r["option"]]["index"],
            "floor_order": "-".join(str(k + 1) for k in r["order"]),
            "max_util_start": r["trace"][0],
            "max_util_trace": [round(v, 3) for v in r["trace"]],
            "placed": r["placed"],
            "empty_apartments": [f"storey {k}: {u}" for k, u in r["empty"]],
            **ms[j].as_dict(),
        })
    summary = {"export": name, "objective": objective, "options": len(chosen), "runs": len(runs),
               "greedy_seconds": took, "ranking": rows}
    with open(os.path.join(out, "furnish.json"), "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=1)
    flat = [{k: (len(v) if isinstance(v, list) else v) for k, v in row.items() if k != "max_util_trace"} for row in rows]
    with open(os.path.join(out, "ranking.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(flat[0]))
        w.writeheader()
        w.writerows(flat)

    # report: the chosen run of every option, walls coloured by utilization
    opt_export = {**export, "options": [export["options"][runs[j]["option"]] for j in chosen]}
    xs = np.stack([runs[j]["x"] for j in chosen]).astype(np.uint8)
    settings = Settings(facade_walls=facade_walls, permute_floors=True, rank_by="max", top=len(chosen))
    write_report(os.path.join(out, "report.html"), opt_export, xs, real[chosen], [ms[j] for j in chosen],
                 list(range(len(chosen))), settings, f"Bestückt ({objective}) · {name}",
                 [runs[j]["order"] for j in chosen])
    write_view(os.path.join(out, "view.json"), export, runs, real, ms, chosen, name, objective)
    write_state(os.path.join(out, "state.pkl"), export, runs, chosen, name, objective, evaluate.SUPPORT_EXCLUDE)
    return rows


if __name__ == "__main__":
    main()
