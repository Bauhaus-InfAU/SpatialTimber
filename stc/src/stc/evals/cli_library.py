"""Command line of `stc eval run`, `stc library show` and `stc library export` (T005; wired in `stc.cli`)."""
from __future__ import annotations

import json
import sys


def _home(a):
    from .. import config
    h = config.resolve_home(getattr(a, "home", None))
    if h.warning:
        print(f"warning: {h.warning}", file=sys.stderr)
    return h.path


def _eval_run(a) -> int:
    from .evals import evals, format_text, DEFAULT_DEPTHS_M
    try:
        e = evals(a.placement, a.ruleset, home=_home(a), depths_m=a.depth or DEFAULT_DEPTHS_M)
    except KeyError as x:
        print(f"error: {x}", file=sys.stderr)
        return 1
    if a.json and e.get("no_ruleset"):
        print(e["no_ruleset"], file=sys.stderr)
    print(json.dumps(e, indent=1, ensure_ascii=False) if a.json else format_text(e))
    return 0


def _log(m):
    print(m, file=sys.stderr, flush=True)


def _library(a):
    from .library import library
    return library(a.brief, a.version, a.ruleset, home=_home(a), measure=not a.no_measure, procs=a.procs, log=_log)


def _summary(r: dict) -> str:
    c = r["counts"]
    L = [f"{r['brief']} {r['version']} under {r['ruleset']['id']}",
         f"shapes in use {c['shapes']}: with interiors {c['shapes_with_interiors']} (1: {c['shapes_by_interiors']['1']}, 2: {c['shapes_by_interiors']['2']},"
         f" 3: {c['shapes_by_interiors']['3']}, more: {c['shapes_by_interiors']['more']}), infeasible {c['infeasible_shapes']}",
         f"interiors {c['interiors']}; candidates {c['candidates']};"
         f" measured on this query {r['first_query']['measured']}; still unmeasured {c['unmeasured_now']}",
         f"subdivisions built {r['subdivisions']['built']}"]
    return "\n".join(L)


def _library_show(a) -> int:
    try:
        r = _library(a)
    except ValueError as x:
        print(f"error: {x}", file=sys.stderr)
        return 2
    if a.json:
        print(json.dumps(r, indent=1, ensure_ascii=False))
    else:
        print(_summary(r))
        if a.shapes:
            for sid, s in r["shapes"].items():
                print(f"  {sid[:12]} {'|'.join(s['records'])} {s['type']} {s['status']}: {len(s['interiors'])} interiors"
                      f" (candidates {s['n_candidates']}, passed {s['n_passed']})")
    return 0


def _library_export(a) -> int:
    from .library import check_export_folder, export
    try:
        check_export_folder(a.out)
        r = _library(a)
        out = export(r, a.out, home=_home(a))
    except ValueError as x:
        print(f"error: {x}", file=sys.stderr)
        return 1
    print(_summary(r))
    print(f"written: {out['folder']} ({out['shapes']} shapes, {out['layouts']} interiors)")
    return 0


def configure(group: str, name: str, cp) -> None:
    cp.add_argument("--home", help="STC_HOME (default: env STC_HOME, the user config, then the library root)")
    if (group, name) == ("eval", "run"):
        cp.add_argument("placement", help="pl_id (or a unique prefix of at least 6 hex digits)")
        cp.add_argument("--ruleset", help="rule set id (without one the rules are left out: there is no default)")
        cp.add_argument("--depth", type=float, action="append", help="daylight depth D in metres (repeatable; default 2.5, 3.75, 5, 6.25, 7.5)")
        cp.add_argument("--json", action="store_true", help="machine-readable output")
        cp.set_defaults(func=_eval_run)
        return
    cp.add_argument("--brief", required=True, help="brief id, e.g. T1-bar")
    cp.add_argument("--version", help="brief version (default: its only one)")
    cp.add_argument("--ruleset", help="rule set id, e.g. base-2026-10-13 (needed: there is no default)")
    cp.add_argument("--no-measure", action="store_true", help="do not measure candidates the archive has not measured yet (they are counted)")
    cp.add_argument("--procs", type=int, help="parallel Furnisher calls for first-query measuring (default 6)")
    if name == "show":
        cp.add_argument("--json", action="store_true", help="the whole library as JSON")
        cp.add_argument("--shapes", action="store_true", help="one line per shape")
        cp.set_defaults(func=_library_show)
    else:
        cp.add_argument("--out", required=True, help="a folder outside the repo (DR12)")
        cp.set_defaults(func=_library_export)
