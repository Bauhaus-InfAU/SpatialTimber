"""
Rank the options of an apartment-mix export with the FEM surrogate.

    python -m stbridge EXPORT.json --surrogate PATH/TO/SpatialTimber-FEM_Surrogate
    python -m stbridge serve --surrogate PATH/TO/SpatialTimber-FEM_Surrogate
    python -m stbridge furnish EXPORT.json --surrogate PATH --composer PATH/TO/SpatialTimber-Building_Composer

The first form writes to --out (default: next to the export, <name>.surrogate/):
    ranking.csv     one row per option, best first
    ranking.json    the same plus settings, timing and encoding warnings
    inputs.npy      (N, 17, 32, 96) uint8 surrogate inputs, in export option order
    report.html     the top options drawn per floor, walls coloured by utilization

The second starts a local server for the "Analyze with surrogate" button in
apartment-mix-app (see server.py).
"""

from __future__ import annotations

import argparse
import os
import sys
import time

from .evaluate import RANK_BY, Evaluator
from .pipeline import Settings, analyze, load_export


def add_settings_args(ap: argparse.ArgumentParser) -> None:
    ap.add_argument("--surrogate", required=True, help="path to the SpatialTimber-FEM_Surrogate repository")
    ap.add_argument("--top", type=int, default=12, help="options drawn in the report")
    ap.add_argument("--facade-walls", action="store_true", help="count facade edges as walls")
    ap.add_argument("--core-walls", action="store_true", help="add the core outlines as walls")
    ap.add_argument("--permute-floors", action="store_true",
                    help="also try every stacking order of each option's floors and keep the best")
    ap.add_argument("--rank-by", choices=RANK_BY, default="p99", help="utilization measure to rank by")
    ap.add_argument("--device", help="cuda or cpu (default: cuda if available)")
    ap.add_argument("--batch", type=int, default=128)


def settings_from(args) -> Settings:
    return Settings(args.facade_walls, args.core_walls, args.permute_floors, args.rank_by, args.top)


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if argv and argv[0] == "serve":
        from .server import main as serve
        return serve(argv[1:])
    if argv and argv[0] == "furnish":
        from .furnish import main as furnish
        return furnish(argv[1:])

    ap = argparse.ArgumentParser(prog="stbridge", description=__doc__.split("\n\n")[0])
    ap.add_argument("export", help="JSON from 'Export all options' in apartment-mix-app")
    ap.add_argument("--out", help="output folder (default: <export>.surrogate/)")
    add_settings_args(ap)
    args = ap.parse_args(argv)

    export = load_export(args.export)
    out = args.out or os.path.splitext(args.export)[0] + ".surrogate"

    t0 = time.perf_counter()
    ev = Evaluator(args.surrogate, device=args.device, batch_size=args.batch)
    t1 = time.perf_counter()
    name = os.path.basename(args.export)
    sm = analyze(export, ev, out, settings_from(args), name)

    t = sm["timing_s"]
    if args.permute_floors:
        print(f"floor order: {sm['evaluated_wall_maps']} stackings tried, "
              f"{sm['restacked']}/{sm['options']} options better restacked")
    print(f"{sm['options']} options ({sm['unique_wall_maps']} distinct wall maps), {sm['feasible']} feasible  |  "
          f"model {t1 - t0:.2f}s, encode {t['encode']:.2f}s, predict {t['predict']:.2f}s on {sm['device']}")
    for r in sm["ranking"][:5]:
        print(f"  #{r['surrogate_rank']:<3} option {r['option_index']:<4} max util {r['max_util']:.2f}  "
              f"p99 {r['p99_util']:.2f} (export order {r['p99_export_order']:.2f}), floors {r['floor_order']}  "
              f"disp {r['max_disp_mm']:.1f} mm  walls {r['wall_m']:.0f} m")
    if sm["warnings"]:
        print(f"  encoding warnings on {len(sm['warnings'])} options, see ranking.json")
    print(f"-> {out}")


if __name__ == "__main__":
    main()
