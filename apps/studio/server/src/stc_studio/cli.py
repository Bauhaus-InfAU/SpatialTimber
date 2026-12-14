"""`python -m stc_studio build [--install]`: build the studio's page into `apps/studio/web/dist/` (served at `/`;
T018).

`testmap <paths>` and `check classify <served>..<commit>` / `check fast --commit <c>
--work <dir>` / `check standard --commit <c>` / `check deep --commit <c>`: the test map, the class of a round and the
kind of check it needs, and the three kinds of check of IN63 (EXTEND.md 10): fast (the quick check: the tests the map
selects, `quick` is its old name), standard (every test not listed in tests/deep.txt, in six lanes; the gate for an
update; `complete` is its old name) and deep (everything in four lanes, as the night)."""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path


def page_dir() -> Path:
    from .paths import PAGE_DIR
    return PAGE_DIR


def configure(name: str, cp) -> None:
    if name == "build":
        cp.add_argument("--install", action="store_true", help="run `npm ci` in apps/studio/web/ first (network, once)")
        cp.set_defaults(func=_build)
    elif name == "testmap":
        cp.add_argument("paths", nargs="+", help="changed paths (repository paths with forward slashes)")
        cp.add_argument("--repo", help="the checkout to read (default: this library root)")
        cp.add_argument("--timings", help="timings.json with the seconds per test file (from the last complete check)")
        cp.add_argument("--json", action="store_true", help="machine-readable output")
        cp.set_defaults(func=_testmap)
    elif name == "check":
        cp.add_argument("what", choices=["classify", "fast", "standard", "deep", "quick", "complete"],
                        help="classify: the class of a round and the check it needs; fast (old name quick): the tests the "
                             "map selects, about a minute; standard (old name complete): every test not deep, 5 to 10 "
                             "minutes, the gate for an update; deep: everything, at night and before archive imports")
        cp.add_argument("range", nargs="?", help="classify: <served>..<commit>")
        cp.add_argument("--commit", help="quick, complete: the commit to check")
        cp.add_argument("--base", help="quick: the commit served now (default: the commit's parent)")
        cp.add_argument("--work", help="quick: the check's own worktree (made or moved there; never the main checkout or scratch/live); "
                                       "complete: the folder of its lanes and C<n> results (default scratch/night)")
        cp.add_argument("--checks", help="quick: where Q<n> folders go (default: <work>/../checks)")
        cp.add_argument("--project", help="quick: a copy of the architect's project to start the server on (it is copied again)")
        cp.add_argument("--home", help="quick: a studio home to read known failures and timings.json from; complete: run in "
                                       "the home's lanes (shared with the night, one check at a time), results in its checks/C<n>")
        cp.add_argument("--lanes", type=int, default=None,
                        help="pytest processes at once (default: fast 4, standard 6, deep 4)")
        cp.add_argument("--until", default="06:00", help="complete: give up waiting for an idle studio (quiet phase) at this time")
        cp.add_argument("--poll", type=float, default=300.0, help="complete: seconds between two looks at the studio (default 300)")
        cp.add_argument("--busy-port", type=int, default=None, help="complete: the studio whose studio_busy says idle (default 8765; 0: none)")
        cp.add_argument("--priority", choices=["low", "normal"], default=None,
                        help="normal (default of fast and standard, the gates of an update) or low (default of deep): below normal priority")
        cp.add_argument("--timings", help="complete: seconds per test file for the lanes while the place has no timings.json yet")
        cp.add_argument("--config", help=argparse.SUPPRESS)   # tests: {npm, serve_cmd, gate_file}
        cp.add_argument("--repo", help="the repository (default: this library root)")
        cp.add_argument("--json", action="store_true", help="machine-readable output")
        cp.set_defaults(func=_check)


def _repo(a) -> Path:
    from stc import config
    return Path(a.repo).resolve() if getattr(a, "repo", None) else config.library_root()


def _testmap(a) -> int:
    import json
    from .extend import testmap as M
    ix = M.Index(_repo(a))
    sel = ix.select(a.paths)
    timings = M.load_timings(a.timings) if a.timings else {}
    if a.json:
        lanes = M.balance(list(sel["files"]), timings, 4)
        print(json.dumps({**sel, "lanes": lanes, "predicted": M.predict(lanes)}, indent=1, ensure_ascii=False))
    else:
        print(M.report(sel, timings))
    return 0


def _check(a) -> int:
    import json
    from .extend import gitops as G
    from .extend import scope as S
    repo = _repo(a)
    if a.what == "classify":
        if not a.range or ".." not in a.range:
            print("error: check classify needs <served>..<commit>", file=sys.stderr)
            return 2
        base, head = a.range.split("..", 1)
        paths = [p for _, p in G.changed(repo, G.rev(repo, base), G.rev(repo, head or "HEAD"))]
        pj = None
        if S.PACKAGE_JSON in paths:
            x, y = G.show(repo, base, S.PACKAGE_JSON), G.show(repo, head, S.PACKAGE_JSON)
            pj = (x.decode("utf-8") if x else None, y.decode("utf-8") if y else None)
        c = S.round_class(paths, pj)
        try:
            from .extend import testmap as M
            sel = M.Index(repo).select([p for p, (cls, _) in c["paths"].items() if cls == "quick"])
            unknown = list(sel["fallback"])
        except Exception as e:   # noqa: BLE001  (no map to read: the standard check, said why)
            unknown = [f"(the test map could not be read: {e})"]
        c["check"] = S.check_kind(paths, c, unknown)
        if a.json:
            print(json.dumps(c, indent=1, ensure_ascii=False))
        else:
            print(f"{c['class']}: {c['why']}")
            for p, (cls, why) in c["paths"].items():
                print(f"  {cls:7} {p}  ({why})")
            print(f"check needed: {c['check']['kind']} ({c['check']['why']})")
        return 0
    if a.what in ("standard", "complete", "deep"):
        from .extend import night as N
        a.tier = "deep" if a.what == "deep" else "standard"
        if a.lanes is None:
            a.lanes = 6 if a.tier == "standard" else 4     # H249: 8 lanes were no faster than 6 on this laptop
        return N.cli_check_complete(a)
    if a.lanes is None:
        a.lanes = 4
    from .extend import night as N
    if N.check_priority("fast", a.priority) == "low":
        N.lower_priority()
    return _check_quick(a, repo)


def _check_quick(a, repo: Path) -> int:
    import json
    from .extend import copies as C
    from .extend import quick as QK
    from .extend import testmap as M
    if not a.commit or not a.work:
        print("error: check quick needs --commit and --work", file=sys.stderr)
        return 2
    work = Path(a.work).resolve()
    if work == (repo / "scratch" / "live").resolve() or work == repo.resolve():
        print(f"error: {work} is never a check's worktree (the served copy or the main checkout)", file=sys.stderr)
        return 2
    cfg = QK.QuickConfig(lanes=a.lanes)
    if a.config:
        extra = json.loads(Path(a.config).read_text(encoding="utf-8"))
        if extra.get("npm"):
            cfg.cmds = C.Commands(npm=extra["npm"], page_dirs=("apps/studio/web",), builds=[])
        if extra.get("serve_cmd"):
            cfg.serve_cmd = extra["serve_cmd"]
        if extra.get("gate_file"):
            cfg.gate_file = Path(extra["gate_file"])
    if a.home:
        from . import studiohome as H
        from .extend import versions as V
        h = H.home(a.home)
        cfg.timings = M.load_timings(h.timings_json)
        cfg.known = V.known_failures(h.root)
    checks = Path(a.checks).resolve() if a.checks else work.parent / "checks"
    res = QK.run(repo, a.commit, work=work, checks=checks, base=a.base, project=Path(a.project) if a.project else None,
                 cfg=cfg)
    print(json.dumps(res, indent=1, ensure_ascii=False, default=str) if a.json else QK.summary(res))
    return {"passed": 0, "neutral": 0, "core": 3}.get(res["result"], 1)


def _build(a) -> int:
    from . import vendor as V
    page = page_dir()
    npm = V._npm()
    if a.install or not (page / "node_modules").is_dir():
        if not a.install:
            print(f"error: {page / 'node_modules'} is missing; run `python -m stc_studio build --install` once (npm ci, network)",
                  file=sys.stderr)
            return 2
        r = subprocess.run([npm, "ci", "--no-audit", "--no-fund"], cwd=str(page), stdin=subprocess.DEVNULL)
        if r.returncode:
            return r.returncode
    r = subprocess.run([npm, "run", "build"], cwd=str(page), stdin=subprocess.DEVNULL)
    if r.returncode == 0:
        print(f"built {page / 'dist'}; `stc serve run` serves it at /")
    return r.returncode
