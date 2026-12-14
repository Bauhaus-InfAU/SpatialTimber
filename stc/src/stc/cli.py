"""Command line `stc`: the command groups of T003.

A subcommand not built yet prints `not implemented yet (ticket T0xx)` and exits with code 2.
"""
from __future__ import annotations

import argparse
import json
import sys

from . import __version__

# group -> (help, [(subcommand, help, ticket)])
GROUPS = {
    "brief": ("briefs", [("new", "scaffold a brief from an outline, storeys, cores, supports and mix, or from an app export", None),
                         ("register", "copy a project brief into the central repo with a stable id", None),
                         ("show", "show a brief (registered id or brief folder)", None),
                         ("shapes", "derive a brief's shapes, door walls and shape links from its subdivisions", None)]),
    "eval": ("evaluations", [("run", "evaluate one interior (placement): rule results, Furnisher, apartment measures", None)]),
    "library": ("interior library", [("show", "the library of a brief under a rule set (counts per shape)", None),
                                     ("export", "write the library of a brief to a folder outside the repo (DR12)", None)]),
    "archive": ("the single archive", [("query", "filter placements and drawings by measure, rule result, status and provenance", None),
                                       ("add", "add a drawing with its provenance event (rejected without one)", None),
                                       ("export", "export events joined with outcomes as a flat CSV", None),
                                       ("index", "rebuild index.sqlite and archive/INDEX.md", None),
                                       ("commit", "commit new archive data with git in STC_HOME (never pushes)", None),
                                       ("health", "check the archive (duplicates, outdated checks, missing records, links); read only", None),
                                       ("facts", "the stored facts of every interior for the fast re-check against a project's files: build (resumable, stoppable), judge, status", None),
                                       ("import-refill", "import the complying staged and cured interiors of the archive refill (idempotent; --dry-run lists)", None),
                                       ("remove", "remove listed interiors that fail the criteria in force, with the record tables/removed.jsonl (AR37; --dry-run counts)", None),
                                       ("relabel", "give the stored measures the version labels of a relabel map (rebuild R3; copies only; --check lists)", None)]),
    "rules": ("rulesets", [("show", "show a resolved rule set: id, hash, overlays, each rule with version and parameters", None),
                           ("diff", "diff two rule sets: rules added, removed and changed (version, parameters)", None)]),
    "floorplan": ("floorplan-designer: one design run per apartment (designer, reviewer, measures) and the tools of its run folder (T017)",
                  [(n, h, None) for n, h in __import__("stc.floorplan.cli", fromlist=["COMMANDS"]).COMMANDS]),
    "deps": ("dependencies", [("update-check", "list newer upstream commits of the pinned repos", None)]),
}


# STC_HOME check before a command runs (T003): the folders each group reads; `brief` checks its own (a brief named by
# path needs no home).
HOME_NEEDS = {"archive": ("archive",), "eval": ("archive",), "library": ("archive",), "rules": ("archive",)}
HOME_UNCHECKED = ("brief", "deps", "serve", "studio")


def _deps_update_check(a) -> int:
    from . import deps
    recs = deps.update_check(fetch=a.fetch)
    if a.json:
        print(json.dumps(recs, indent=1, ensure_ascii=False))
    else:
        print(deps.format_report(recs, fetch=a.fetch))
    return 0


def _serve_run(a) -> int:
    from stc_studio import app
    return app.run(port=a.port, home_option=a.home, quiet=a.quiet)


def _stub(ticket):
    def run(a) -> int:
        print(f"not implemented yet (ticket {ticket})")
        return 2
    return run


def _furniture_set_switch(a) -> None:
    """The furniture set of a `stc floorplan` command (H204): `--furniture-set`, else the one a run folder's
    tools/settings.json names (a design run's tool calls), else none (the set in force)."""
    import json
    from pathlib import Path
    from .evals.measures import furnsets as FS
    name = getattr(a, "furniture_set", None)
    if not name and getattr(a, "run", None):
        try:
            name = json.loads((Path(a.run) / "tools" / "settings.json").read_text(encoding="utf-8")).get("furniture_set")
        except (OSError, ValueError):
            name = None
    if name:
        FS.set_process(name)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="stc", description="SpatialTimber Building Composer")
    ap.add_argument("--version", action="version", version=f"stc {__version__}")
    sub = ap.add_subparsers(dest="group", title="command groups", metavar="<group>")
    for g, (ghelp, cmds) in GROUPS.items():
        gp = sub.add_parser(g, help=f"{ghelp} ({'|'.join(c[0] for c in cmds)})", description=f"{ghelp}: " + ", ".join(c[0] for c in cmds))
        gsub = gp.add_subparsers(dest="cmd", title="subcommands", metavar="<subcommand>")
        gp.set_defaults(_group_parser=gp)
        for name, chelp, ticket in cmds:
            cp = gsub.add_parser(name, help=chelp if ticket is None else f"{chelp} (not implemented yet, {ticket})")
            if ticket:
                cp.add_argument("rest", nargs="*", help=argparse.SUPPRESS)
                cp.set_defaults(func=_stub(ticket))
            elif g == "designer":
                from .designer import cli as designer_cli
                designer_cli.configure(name, cp)
            elif g == "brief":
                from .briefs import cli as brief_cli
                brief_cli.configure(name, cp)
            elif g == "rules":
                from .evals import rules_cli
                rules_cli.configure(name, cp)
            elif g in ("eval", "library"):
                from .evals import cli_library
                cli_library.configure(g, name, cp)
            elif g == "archive" and name in ("query", "add", "export", "index", "commit", "health", "facts", "import-refill", "remove", "relabel"):
                from .archive import cli_tools
                cli_tools.configure(name, cp)
            elif g == "studio":
                from .serve.studio import cli as studio_cli
                studio_cli.configure(name, cp)
            elif g == "floorplan":
                from .floorplan import cli as floorplan_cli
                floorplan_cli.configure(name, cp)
            elif (g, name) == ("serve", "run"):
                cp.add_argument("--port", type=int, default=8765, help="port on 127.0.0.1 (default 8765; 0 picks a free one)")
                cp.add_argument("--home", help="STC_HOME (default: env STC_HOME, the user config, then the library root)")
                cp.add_argument("--quiet", action="store_true", help="do not log each request")
                cp.set_defaults(func=_serve_run)
            elif (g, name) == ("deps", "update-check"):
                cp.add_argument("--fetch", action="store_true", help="run `git fetch` in the clones first (network); default: local state only")
                cp.add_argument("--json", action="store_true", help="machine-readable output")
                cp.set_defaults(func=_deps_update_check)
    a = ap.parse_args(argv)
    if not getattr(a, "func", None):
        (getattr(a, "_group_parser", None) or ap).print_help()
        return 2
    from . import config
    if a.group == "floorplan":
        _furniture_set_switch(a)
    try:
        if hasattr(a, "home") and a.group not in HOME_UNCHECKED:
            config.require_home(a.home, HOME_NEEDS.get(a.group, config.HOME_PARTS))
        return a.func(a)
    except config.HomeError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
