"""
Export -> encoded wall maps -> surrogate -> ranking files. Shared by the CLI and the server.
"""

from __future__ import annotations

import csv
import itertools
import json
import os
import time
from dataclasses import asdict, dataclass

import numpy as np

from .encode import encode_option, make_frame, reorder_floors
from .evaluate import Evaluator, rank_key
from .report import write_report


@dataclass
class Settings:
    facade_walls: bool = False
    core_walls: bool = False
    permute_floors: bool = False
    rank_by: str = "p99"
    top: int = 12


def check_export(d: dict, name: str = "export") -> dict:
    if d.get("format") != "apartment-mix-layouts":
        raise ValueError(f"{name} is not an apartment-mix export (format={d.get('format')!r})")
    if abs(d.get("gridStep", 0.625) - 0.625) > 1e-9:
        raise ValueError(f"export grid is {d['gridStep']} m, the surrogate needs 0.625 m")
    if not d.get("options"):
        raise ValueError(f"{name} has no options, run Generate first")
    return d


def load_export(path: str) -> dict:
    with open(path, encoding="utf-8") as f:
        return check_export(json.load(f), path)


def encode_all(export: dict, facade_walls=False, core_walls=False, permute_floors=False):
    """Encode every option; with `permute_floors` every stacking order of its floors.

    Returns [(option_position, floor_order, Encoded), ...], export order first.
    """
    building = export["building"]
    frame = make_frame(building)
    out = []
    for i, o in enumerate(export["options"]):
        n = len(o["floors"])
        orders = itertools.permutations(range(n)) if permute_floors else [tuple(range(n))]
        for order in orders:
            e = encode_option(building, reorder_floors(o, order), facade_walls=facade_walls,
                              core_walls=core_walls, frame=frame)
            out.append((i, order, e))
    return out


def analyze(export: dict, ev: Evaluator, out: str, s: Settings, name: str = "export") -> dict:
    """Rank all options of `export` and write ranking.csv/json, inputs.npy and report.html to `out`."""
    os.makedirs(out, exist_ok=True)

    t0 = time.perf_counter()
    cands = encode_all(export, s.facade_walls, s.core_walls, s.permute_floors)
    t1 = time.perf_counter()
    real_all, ms_all = ev.evaluate(np.stack([e.tensor for _, _, e in cands]))
    t2 = time.perf_counter()

    # per option: export order (first candidate) and the best order
    n_opt = len(export["options"])
    base = [None] * n_opt
    best = [None] * n_opt
    for c, (i, _, _) in enumerate(cands):
        if base[i] is None:
            base[i] = c
        if best[i] is None or rank_key(ms_all[c], s.rank_by) < rank_key(ms_all[best[i]], s.rank_by):
            best[i] = c
    enc = [cands[c][2] for c in best]
    floor_order = [cands[c][1] for c in best]
    x = np.stack([e.tensor for e in enc])
    real = real_all[best]
    ms = [ms_all[c] for c in best]
    ms_base = [ms_all[c] for c in base]

    order = sorted(range(n_opt), key=lambda i: rank_key(ms[i], s.rank_by))
    first_seen = {}
    dup_of = {}
    for i in range(n_opt):
        k = x[i].tobytes()
        if k in first_seen:
            dup_of[i] = export["options"][first_seen[k]]["index"]
        else:
            first_seen[k] = i
    np.save(os.path.join(out, "inputs.npy"), x)

    rows = []
    for rank, i in enumerate(order, 1):
        o = export["options"][i]
        rows.append({
            "surrogate_rank": rank,
            "option_index": o["index"],
            "layout_rank": o["rank"],
            "layout_score": o["score"],
            "same_walls_as": dup_of.get(i, ""),
            "floor_order": "-".join(str(k + 1) for k in floor_order[i]),
            "p99_export_order": ms_base[i].p99_util,
            **ms[i].as_dict(),
        })
    with open(os.path.join(out, "ranking.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)

    warnings = {export["options"][i]["index"]: e.warnings for i, e in enumerate(enc) if e.warnings}
    summary = {
        "export": name,
        "options": n_opt,
        "settings": asdict(s),
        "evaluated_wall_maps": len(cands),
        "unique_wall_maps": len(first_seen),
        "feasible": sum(m.feasible for m in ms),
        "restacked": sum(o != tuple(sorted(o)) for o in floor_order),
        "floor_order_note": "floor_order lists the export floors from bottom to top, 1 = export floor 0",
        "frame": {"swap_xy": enc[0].frame.swap, "offset_rc": [enc[0].frame.off_r, enc[0].frame.off_c]},
        "timing_s": {"encode": t1 - t0, "predict": t2 - t1},
        "device": str(ev.device),
        "ranking": rows,
        "warnings": warnings,
    }
    with open(os.path.join(out, "ranking.json"), "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=1)

    top = [i for i in order if i not in dup_of][: s.top]
    write_report(os.path.join(out, "report.html"), export, x, real, ms, top, s, name, floor_order)
    return summary
