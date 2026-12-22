"""The command line of `stc archive query|add|export|index|commit|health|facts|import-refill|remove` (T006; health: H053; facts: H209; import-refill: H220; remove: H257): argument definitions and handlers.

`stc.cli` calls `configure(name, parser)` for each of these subcommands; everything else lives here.
"""
from __future__ import annotations

import json
import sys

TOOLS = ("query", "add", "export", "index", "commit", "health", "facts", "import-refill", "remove", "relabel")


def _home(a):
    from .. import config
    h = config.resolve_home(a.home)
    if h.warning:
        print(f"warning: {h.warning}", file=sys.stderr)
    return h.path


def _fail(msg: str) -> int:
    print(f"error: {msg}", file=sys.stderr)
    return 1


def _run_query(a) -> int:
    from . import query as Q
    try:
        rows = Q.query(_home(a), level=a.level, measures=a.measure, rules=a.rule, status=a.status, prov=a.prov, status_ruleset=a.status_ruleset,
                       quant=a.quant, show=[s for x in a.show for s in x.split(",") if s], limit=a.limit, use_index=not a.no_index)
    except Q.QueryError as e:
        return _fail(str(e))
    if a.count:
        print(len(rows))
    elif a.json:
        out = Q.format_jsonl(rows)
        if out:
            print(out)
    else:
        print(Q.format_table(rows))
        print(f"{len(rows)} row(s)", file=sys.stderr)
    return 0


def _run_add(a) -> int:
    from . import add as A
    try:
        res = A.add(_home(a), a.drawing, a.event, shape_id=a.shape, sym=a.sym, check=a.check)
    except (A.AddError, OSError, json.JSONDecodeError, KeyError) as e:
        return _fail(f"not added: {e}")
    res["checked_only"] = bool(a.check)
    print(json.dumps(res, indent=1, sort_keys=True))
    return 0


def _run_export(a) -> int:
    from . import export as X
    try:
        res = X.export_csv(_home(a), a.out, prov=a.prov, ruleset=a.ruleset, with_status=not a.no_status)
    except X.ExportError as e:
        return _fail(str(e))
    print(json.dumps(res, indent=1))
    return 0


def _run_index(a) -> int:
    from . import index as I
    home = _home(a)
    if a.md_only:
        res = {"index_md": I.write_index_md(home)}
    else:
        res = I.rebuild(home, keep_cache=not a.fresh)
    print(json.dumps(res, indent=1, sort_keys=True, default=str))
    return 0


def _run_commit(a) -> int:
    from . import commit as C
    try:
        res = C.commit(_home(a), dry_run=a.dry_run, extra_message=a.message)
    except C.CommitError as e:
        return _fail(str(e))
    if res["committed"]:
        print(f"committed {res['commit']}\n{res['message']}")
    elif a.dry_run:
        print("dry run, nothing committed. The commit would say:\n" + res["message"] if res["n_paths"] else "nothing to commit under archive/")
    else:
        print("nothing to commit under archive/")
    return 0


def _run_health(a) -> int:
    from . import health as HL
    res = HL.check(_home(a), project=a.project, recheck=not a.no_recheck)
    if a.json:
        print(json.dumps(res, indent=1, ensure_ascii=False, default=str))
    else:
        print(HL.text(res))
    return 1 if res["counts"]["findings"]["stop"] else 0


def _run_facts(a) -> int:
    """`stc archive facts build|judge|status` (H209, `stc.floorplan.compliance`)."""
    from pathlib import Path
    from ..evals.measures import furnsets as FS
    from ..floorplan import compliance as CO
    from ..floorplan import designfiles as DF
    if a.furniture_set:
        FS.set_process(a.furniture_set)
    home = _home(a)
    files = DF.load(Path(a.design)) if a.design else None
    cache = Path(a.cache) if a.cache else CO.default_cache(home)
    stage = a.stage or None
    if a.action == "build":
        stop = Path(a.stop_file) if a.stop_file else Path(str(cache) + ".STOP")
        if stop.exists():
            stop.unlink()
        print(f"stop: create {stop} (the plans in work finish, everything measured stays), or press Ctrl-C", flush=True)
        if a.placements:
            from ..floorplan import facts_ahead as FA
            if not a.shapes:
                print("--placements needs --shapes <shapes.json> (a shape study's catalogue)", file=sys.stderr)
                return 2
            r = FA.build_ahead(files, None, home, shapes=[Path(s) for s in a.shapes], stage=stage, cache=cache, procs=a.procs, limit=a.limit,
                               stop_file=stop, progress=lambda s: print(s, flush=True), out=a.out)
            print(json.dumps({k: v for k, v in r.items() if k != "failed"}, ensure_ascii=False))
            for f in r["failed"][:20]:
                print(f"failed: {f}")
            return 1 if r["failed"] else 0
        if files is None and stage is None:
            # every criteria set (`stc.archive.criteria_sets`): the standard first, as before and with the same line of
            # JSON, then each further set's facts under its own zone list and every set's judgement
            from . import criteria_sets as CS
            ra = CS.build(home, cache=cache, procs=a.procs, limit=a.limit, stop_file=stop, progress=lambda s: print(s, flush=True))
            r = ra["sets"][CS.STANDARD]["facts"]
            print(json.dumps({k: v for k, v in r.items() if k != "failed"}, ensure_ascii=False))
            for sid, x in ra["sets"].items():
                b = x["facts"] or {}
                print(json.dumps({"criteria_set": sid, "zones_key": x["zones_key"], "rule_set_id": x["rule_set_id"],
                                  "facts": {k: b[k] for k in ("measured", "skipped", "stale", "seconds") if k in b} or "the standard's serve",
                                  "failed": len(b.get("failed") or []), "judged": x.get("judged") or {"kept": x.get("kept")}}, ensure_ascii=False))
            for f in ra["failed"][:20]:
                print(f"failed: {f['id']} on {f['shape_id']} ({f['set']}): {f['error'][:200]}")
            return 1 if ra["failed"] else 0
        r = CO.build_facts(files, None, home, stage=stage, cache=cache, procs=a.procs, limit=a.limit, stop_file=stop,
                           progress=lambda s: print(s, flush=True))
        print(json.dumps({k: v for k, v in r.items() if k != "failed"}, ensure_ascii=False))
        for f in r["failed"][:20]:
            print(f"failed: {f['id']} on {f['shape_id']}: {f['error'][:200]}")
        return 1 if r["failed"] else 0
    if a.action == "judge":
        r = CO.archive_compliance(files, None, home, stage=stage, cache=cache)
        if a.json:
            print(json.dumps(r, ensure_ascii=False))
            return 0
        print(json.dumps({k: r[k] for k in ("ruleset", "furniture_set", "stamp", "zones_key", "archive_state", "list", "counts", "seconds",
                                             "seconds_load", "seconds_judge")}, indent=1, ensure_ascii=False))
        for lid, x in sorted(r["lines"].items(), key=lambda kv: (-kv[1]["alone"], -kv[1]["fails"], kv[0])):
            print(f"{lid}: fails {x['fails']}, alone {x['alone']}")
        return 0
    from ..floorplan import tools as T
    st = CO.FactsStore(cache)
    try:
        rows, info = CO.interiors(home, stage, st)
        fset = T.furniture_set_in_use()
        stamp = T.tools_stamp(fset)["id"]
        zk = CO.zones_key(CO.zones_in_force(files or DF.load(DF.master_dir())))
        have = st.keys(stamp, fset, zk)
    finally:
        st.close()
    want = [r for r in rows if not r.get("left_out")]
    n = sum(1 for r in want if CO.facts_key(r["id"], r["shape_id"], stamp, fset, zk) in have)
    sets = {}
    if files is None and stage is None:     # per criteria set: facts stored of wanted, judged of wanted (`criteria_sets.status`)
        from . import criteria_sets as CS
        sets = {"criteria_sets": CS.status(home, cache=cache)}
    print(json.dumps({"cache": str(cache), "interiors": len(rows), "judged_interiors": len(want), "facts_stored": n, "missing": len(want) - n,
                      "furniture_set": fset, "stamp": stamp, "zones_key": zk, **info, **sets}, indent=1, ensure_ascii=False))
    return 0


def _run_import_refill(a) -> int:
    """`stc archive import-refill` (H220, `stc.archive.refill_import`): the complying staged and cured interiors of the
    archive refill into the archive; `--dry-run` lists what would be written."""
    from pathlib import Path
    from ..evals.measures import furnsets as FS
    from ..floorplan import compliance as CO
    from ..floorplan import designfiles as DF
    from . import refill_import as RI
    if a.furniture_set:
        FS.set_process(a.furniture_set)
    home = _home(a)
    stage = Path(a.stage) if a.stage else home / "scratch" / "archive_refill"
    files = DF.load(Path(a.design)) if a.design else None
    cache = Path(a.cache) if a.cache else CO.default_cache(home)
    say = (lambda m: None) if a.quiet else (lambda m: print(m, file=sys.stderr, flush=True))
    plan = RI.make_plan(home, stage, files=files, furniture_set=a.furniture_set, cache=cache, procs=a.procs, build=not a.no_build, log=say)
    pub = RI.public_plan(plan)
    out = {"plan": {k: v for k, v in pub.items() if k != "items"}}
    if not a.dry_run:
        res = RI.run(home, plan, measure=not a.no_measure, log=say)
        out["run"] = {"counts": res["counts"], "problems": [r for r in res["items"] if r["problems"]]}
        pub["run_items"] = res["items"]
    if a.out:
        Path(a.out).write_bytes((json.dumps(pub, sort_keys=True, ensure_ascii=False, indent=1) + "\n").encode("utf-8"))
    print(json.dumps(out, indent=1, ensure_ascii=False))
    return 1 if out.get("run", {}).get("problems") else 0


def _run_remove(a) -> int:
    """`stc archive remove` (H257, `stc.archive.remove`, AR37): the listed interiors out of the archive with the record."""
    from pathlib import Path
    from ..evals.measures import furnsets as FS
    from . import remove as RM
    if a.furniture_set:
        FS.set_process(a.furniture_set)
    try:
        res = RM.remove(_home(a), Path(a.list), dry_run=a.dry_run, date=a.date)
    except RM.RemoveError as e:
        return _fail(str(e))
    if a.out:
        Path(a.out).write_bytes((json.dumps(res, sort_keys=True, ensure_ascii=False, indent=1, default=str) + "\n").encode("utf-8"))
    print(json.dumps(res, indent=1, ensure_ascii=False, default=str) if a.json else RM.text(res))
    return 1 if res["problems"] or res["refused"] else 0


def configure(name: str, cp) -> None:
    """Add the arguments of one subcommand and set its handler."""
    cp.add_argument("--home", help="STC_HOME (default: env STC_HOME, the user config, then the library root)")
    if name == "query":
        cp.add_argument("--level", choices=("placements", "drawings", "occurrences"), default="placements", help="what a row is (default placements)")
        cp.add_argument("--measure", "-m", action="append", default=[], metavar="PATH_OP_VALUE",
                        help="measure filter, e.g. 'apartment.furnisher.score>=90' or 'room.area_m2<9' (repeatable; paths of paths.json)")
        cp.add_argument("--quant", choices=("any", "all"), default="any", help="room.*, door.*, pair.* hold for any entry (default) or all entries")
        cp.add_argument("--rule", "-r", action="append", default=[], metavar="RULESET[:RULE]=STATE",
                        help="rule result, e.g. 'base-2026-10-13=fail' or 'base-2026-10-13:R3=pass' (STATE pass|fail|nc|na)")
        cp.add_argument("--status", "-s", action="append", default=[], metavar="LABEL", help="status label or facet (passed, rejected, false_positive, edited, excluded_shape, ...; '!' negates)")
        cp.add_argument("--status-ruleset", help="rule set the status is computed under (needed by passed, rejected, not_computable, failed)")
        cp.add_argument("--prov", "-p", action="append", default=[], metavar="FIELD=VALUE",
                        help="provenance filter: model, prompt, ruleset, derivation, project, brief, designer, tool, archive, source ('~' for contains)")
        cp.add_argument("--show", action="append", default=[], metavar="PATH[,PATH]", help="add measure paths as columns")
        cp.add_argument("--limit", type=int, help="at most N rows")
        cp.add_argument("--json", action="store_true", help="JSON lines instead of a table")
        cp.add_argument("--count", action="store_true", help="print only the number of rows")
        cp.add_argument("--no-index", action="store_true", help="read the files even when index.sqlite could answer")
        cp.set_defaults(func=_run_query)
    elif name == "add":
        cp.add_argument("--drawing", required=True, help="JSON file: a drawing record, or a layout {outline_key, grid, legend, doors}")
        cp.add_argument("--event", required=True, help="JSON file: the provenance event (stc.archive.provenance.event); a drawing without one is rejected")
        cp.add_argument("--shape", help="shape_id (sh1) of the drawing's shape; default inputs.shape_id of the event; must be in the archive")
        cp.add_argument("--sym", help="symmetry that maps the stored layout into the shape (default id)")
        cp.add_argument("--check", action="store_true", help="validate and compute the hash; write nothing")
        cp.set_defaults(func=_run_add)
    elif name == "export":
        cp.add_argument("--out", "-o", required=True, help="CSV file to write (not inside sources/ or the archive)")
        cp.add_argument("--prov", "-p", action="append", default=[], metavar="FIELD=VALUE", help="restrict to occurrences (as in query)")
        cp.add_argument("--ruleset", help="rule set for the measured columns (needed unless --no-status)")
        cp.add_argument("--no-status", action="store_true", help="leave out the measured columns (fast)")
        cp.set_defaults(func=_run_export)
    elif name == "index":
        cp.add_argument("--md-only", action="store_true", help="write archive/INDEX.md only; do not rebuild index.sqlite")
        cp.add_argument("--fresh", action="store_true", help="also drop the status cache")
        cp.set_defaults(func=_run_index)
    elif name == "health":
        cp.add_argument("--project", help="a studio project folder: its ledger and current brief are checked too")
        cp.add_argument("--json", action="store_true", help="the findings as JSON")
        cp.add_argument("--no-recheck", action="store_true", help="do not run the plan checker again on the designs added from studio projects")
        cp.set_defaults(func=_run_health)
    elif name == "facts":
        cp.add_argument("action", choices=("build", "judge", "status"), help="build: measure the interiors whose facts are missing, for every criteria set "
                        "(stc.archive.criteria_sets; with --design or --stage: under those files only), and judge each set; judge: "
                        "every interior under the files from the facts (counts, lines, time); status: what is stored, per criteria set "
                        "the facts stored and the interiors judged of those wanted")
        cp.add_argument("--design", help="a project's design folder (criteria.md, ...); default the master's")
        cp.add_argument("--stage", action="append", default=[], help="a folder of staged interiors (stc.archive.refill layout; repeatable)")
        cp.add_argument("--cache", help="the facts file (default <home>/archive/facts.sqlite, beside index.sqlite)")
        cp.add_argument("--procs", type=int, default=1, help="processes for build (default 1)")
        cp.add_argument("--limit", type=int, help="build at most N")
        cp.add_argument("--stop-file", help="build stops when this file exists (default <cache>.STOP)")
        cp.add_argument("--furniture-set", help="the furniture set (default the set in force)")
        cp.add_argument("--json", action="store_true", help="judge: the whole result as JSON")
        cp.add_argument("--placements", action="store_true", help="build: the facts of the reuse search's shape tier ahead (H235): every accepted "
                        "interior on every arrangement of the catalogues --shapes, stored by content for the app's fill")
        cp.add_argument("--shapes", action="append", default=[], help="build --placements: a shape study's shapes.json (repeatable)")
        cp.add_argument("--out", help="build --placements: write the list of placements (JSON) here")
        cp.set_defaults(func=_run_facts)
    elif name == "import-refill":
        cp.add_argument("--stage", help="the refill stage (default <home>/scratch/archive_refill): its designed/ and cured/ folders")
        cp.add_argument("--design", help="the design files the interiors are judged under (default the master's)")
        cp.add_argument("--cache", help="the facts file (default <home>/archive/facts.sqlite)")
        cp.add_argument("--procs", type=int, default=1, help="processes for measuring missing facts (default 1)")
        cp.add_argument("--no-build", action="store_true", help="judge from the stored facts only (an interior without facts is not imported)")
        cp.add_argument("--furniture-set", help="the furniture set (default the set in force)")
        cp.add_argument("--dry-run", action="store_true", help="list what would be written; write nothing")
        cp.add_argument("--no-measure", action="store_true", help="do not measure the placements of format-1 drawings")
        cp.add_argument("--out", help="write the plan (and the run's items) as JSON to this file")
        cp.add_argument("--quiet", action="store_true")
        cp.set_defaults(func=_run_import_refill)
    elif name == "remove":
        cp.add_argument("--list", required=True, help="the removal list (stc-removal-list@1: criteria, interiors with id, original, class; releases, rulesets)")
        cp.add_argument("--dry-run", action="store_true", help="count what would go, per kind of file and line; write nothing")
        cp.add_argument("--date", help="the date the record carries (default today)")
        cp.add_argument("--furniture-set", help="the furniture set the refusal check judges with (default the set in force)")
        cp.add_argument("--json", action="store_true", help="the result as JSON")
        cp.add_argument("--out", help="write the result as JSON to this file")
        cp.set_defaults(func=_run_remove)
    elif name == "relabel":
        cp.add_argument("--map", default="R3", help="the relabel map: a name in stc/data/relabel (default R3) or a JSON file")
        cp.add_argument("--check", action="store_true", help="write nothing; list what would change (exit 1 when something would)")
        cp.add_argument("--json", action="store_true", help="the result as JSON")
        cp.add_argument("--project", help="relabel this project folder's kept values instead of the home (refuses the studio's real projects)")
        cp.add_argument("--force-real", action="store_true", help="with --project: allow the studio's real projects (the switch-over, after a backup)")
        cp.add_argument("--scratch", help="relabel the Furnisher answer cache of this scratch folder instead of the home")
        cp.add_argument("--set-change", dest="set_change", help="a change of the furniture set in force: a set change map in stc/data/relabel or a JSON file; "
                                                                "the facts the map's rule carries go to the new set and stamp, the others are dropped to be measured again")
        from . import relabel as RL
        cp.set_defaults(func=RL.run_cli)
    elif name == "commit":
        cp.add_argument("--dry-run", action="store_true", help="show what would be committed; commit nothing")
        cp.add_argument("--message", "-m", help="extra text for the commit message")
        cp.set_defaults(func=_run_commit)
