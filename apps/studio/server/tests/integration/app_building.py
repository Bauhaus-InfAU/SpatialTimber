"""The test building as the app's fixture (T022, H261): the architect's test building (`tests/fixtures/test_building/`, 21
apartments on three floors, subdivision S1, the master criteria files) run through the stages of a fill without a server
and without the structure engine, and the expectation those stages are held to (`expect.json` beside the fixture).

Used by `test_app_building.py` and, run by hand, the script that makes the fixture and its expectation again:

    PYTHONPATH=src .venv/Scripts/python.exe tests/integration/app_building.py --from <a filled project> [--run F2]

It copies what the app reads of the project (project.json, brief/, subdivisions/S1/ without designs, fills or structure
runs), runs the stages on a copy, writes `expect.json` and prints what changed against the expectation before.

The home: the archive the stages read is `STC_TEST_APP_HOME` when set, else the clone's (`config.resolve_home().path`: the
tracked `archive/` of the commit under test). The facts the fill reads are copied into a temporary home first (the store
by SQLite's backup, the facts measured without the furniture program from the store's `scratch/facts/`): from
`STC_TEST_APP_FACTS` (a `facts.sqlite`) when set, else the home's `archive/facts.sqlite` (rebuild R5, slice 4: the
fallback to the old clone's store went with the paper root). Nothing is written into the home or the store it came from.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import time
from pathlib import Path

if __name__ == "__main__":          # run by hand: the package from the clone's src/
    sys.path.insert(0, str(config.library_root() / "src"))

from stc import config  # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
FIXTURE = Path(__file__).resolve().parents[1] / "fixtures" / "test_building"
PROJECT = FIXTURE / "project"
EXPECT = FIXTURE / "expect.json"
FORMAT = "stc-test-app-building@1"
SID = "S1"
LETTER = "A"
HOME_ENV = "STC_TEST_APP_HOME"
FACTS_ENV = "STC_TEST_APP_FACTS"
PROJECT_FILES = ("project.json",)
SUB_FILES = ("subdivision.json", "export.json")


# ------------------------------------------------------------------------------------------ the project --

def copy_project(src: Path, dest: Path) -> Path:
    """What the app reads of the project `src` for the stages (project.json, the four brief files, the subdivision,
    its export and every apartment's brief) into the new folder `dest`."""
    src, dest = Path(src), Path(dest)
    dest.mkdir(parents=True, exist_ok=False)
    for f in PROJECT_FILES:
        shutil.copyfile(src / f, dest / f)
    (dest / "brief").mkdir()
    for f in sorted((src / "brief").glob("*.md")):
        shutil.copyfile(f, dest / "brief" / f.name)
    s, d = src / "subdivisions" / SID, dest / "subdivisions" / SID
    d.mkdir(parents=True)
    for f in SUB_FILES:
        shutil.copyfile(s / f, d / f)
    for a in sorted((s / "apartments").iterdir()):
        if (a / "brief.json").is_file():
            (d / "apartments" / a.name).mkdir(parents=True)
            shutil.copyfile(a / "brief.json", d / "apartments" / a.name / "brief.json")
    return dest


# --------------------------------------------------------------------------------------------- the home --

def home() -> Path:
    h = os.environ.get(HOME_ENV)
    return Path(h).resolve() if h else ROOT


def facts_source(h: Path) -> Path | None:
    """The store of facts copied for the stages (module docstring), or None when there is none."""
    e = os.environ.get(FACTS_ENV)
    if e:
        return Path(e) if Path(e).is_file() else None
    c = h / "archive" / "facts.sqlite"
    return c if c.is_file() else None


def copy_store(src: Path, work: Path) -> Path:
    """The store `src` copied by SQLite's backup (a consistent copy while a server writes it) to
    `work/home/archive/facts.sqlite`, and the facts measured without the furniture program kept beside it
    (`<its home>/scratch/facts/`) to `work/home/scratch/facts/`. Returns the copy's path."""
    store = Path(work) / "home" / "archive" / "facts.sqlite"
    store.parent.mkdir(parents=True, exist_ok=True)
    a = sqlite3.connect(f"file:{Path(src).as_posix()}?mode=ro", uri=True, timeout=60)
    b = sqlite3.connect(str(store))
    try:
        a.backup(b)
    finally:
        a.close()
        b.close()
    bare = Path(src).parents[1] / "scratch" / "facts"
    if bare.is_dir():
        d = Path(work) / "home" / "scratch" / "facts"
        d.mkdir(parents=True, exist_ok=True)
        for f in bare.glob("*.json"):
            shutil.copyfile(f, d / f.name)
    return store


def patch_home(mp, h: Path, store: Path) -> None:
    """`mp` (a pytest MonkeyPatch): the fill reads the archive of `h` and keeps what it keeps for a home beside `store`.
    H362: the furniture the weighted search keeps for a home (`fill_search.furn_dir`, `<home>/scratch/candidate_furniture/`,
    which placing copies into the project) is read from beside `store` too, where the stages write none: else the Shafts
    row counted shafts where a fill had run in the home before (21 apartments with furniture) and stayed computing in a
    fresh clone (none)."""
    from stc_studio import archive_add as AA
    from stc_studio import candidates as C
    from stc_studio import fill_search as FS
    mp.setattr(AA, "archive_home", lambda: h)
    mp.setattr(C, "store_path", lambda home=None: store)
    furn = Path(store).parents[1].joinpath(*FS.FURN_DIR)
    mp.setattr(FS, "furn_dir", lambda home=None: furn)


# ------------------------------------------------------------------------------------------- the stages --

def collect(p: Path) -> dict:
    """Collecting (`fill.collect`, the fill's own code) for every apartment of S1, in this process (one process: the
    facts not stored are measured inline). {cands, files, zones, own, seconds}."""
    from stc_studio import candidates as C
    from stc_studio import fill as F
    from stc_studio import project as PJ
    ins = [a["id"] for a in PJ.apartments(p, SID)]
    secs: dict = {}
    t0 = time.time()
    with C.Pool(1) as pool:
        cands, files, zones, own = F.collect(p, SID, ins, pool, secs, t0)
    return {"cands": cands, "files": files, "zones": zones, "own": own, "seconds": secs}


def place(p: Path, got: dict, chosen: dict) -> dict:
    """Placing (`fill.place`, the fill's own code) of `chosen` {apartment: candidate id} among the collected
    candidates, inline. {job, accepted, problems, seconds}."""
    from stc_studio import candidates as C
    from stc_studio import fill as F
    t0 = time.time()
    with C.Pool(1) as pool:
        jid, accepted, problems = F.place(p, SID, "F1", got["cands"], chosen, got["files"], got["zones"], pool)
    return {"job": jid, "accepted": accepted, "problems": problems, "seconds": round(time.time() - t0, 1)}


def tiers(cands: dict) -> dict:
    """{apartment: [[candidate id, tier], ...] sorted}: what collecting gave, by content."""
    return {a: sorted([x["id"], x.get("fit") or "shape"] for x in c["complying"]) for a, c in sorted(cands.items())}


def request_bytes(p: Path, cands: dict) -> bytes:
    """The engine's request for the building (`fill.request_of` with the fill's stages, no fixed designs) as T021
    compares it (sorted keys, compact, UTF-8)."""
    from stc_studio import fill as F
    req = F.request_of(p, SID, F.STAGES, cands, {})
    return json.dumps(req, sort_keys=True, ensure_ascii=False, default=str).encode("utf-8")


def request_parts(b: bytes) -> dict:
    """{sha256, export, units {apartment: sha256}, rest}: the request's hash, its parts' hashes for the message."""
    req = json.loads(b.decode("utf-8"))
    h = lambda x: hashlib.sha256(json.dumps(x, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()  # noqa: E731
    return {"sha256": hashlib.sha256(b).hexdigest(), "export": h(req.get("export")),
            "units": {u["apartment"]: h(u) for u in req.get("units") or []},
            "rest": h({k: v for k, v in req.items() if k not in ("export", "units")})}


def _plain_plan(lay: dict) -> dict:
    src = lay.get("source") or {}
    return {"plan": {k: lay[k] for k in ("legend", "grid", "doors", "open", "walls") if k in lay},
            "shape_id": lay.get("shape_id"), "interior": [src.get("kind"), src.get("drawing") or src.get("design"), src.get("sym")]}


def _check_outcome(c: dict) -> dict:
    fur = c.get("furniture") or {}
    return {"valid": c.get("valid"), "target": c.get("target"), "ruleset": c.get("ruleset"), "on_grid": c.get("on_grid"),
            "rules": c.get("rules"), "failures": c.get("failures"), "plan_problems": c.get("plan_problems"),
            "brief_fit": c.get("brief_fit"),
            "lines": [[x.get("file"), x.get("id"), x.get("covered"), x.get("verdict")] for x in c.get("lines") or []],
            "furniture": {"score": fur.get("score"), "every_room_complete": fur.get("every_room_complete")},
            "rooms": [[r.get("char"), r.get("type"), r.get("area_m2")] for r in c.get("rooms") or []],
            "entrance": c.get("entrance")}


def fingerprints(p: Path, job: str) -> dict:
    """{apartment: {plan geometry and interior, check outcome}} of the placed job's plans (no times, paths, ids of runs)."""
    from stc_studio import jobs as J
    out = {}
    base = J.job_dir(p, job) / "result" / "plans"
    for d in sorted(x for x in base.iterdir() if x.is_dir()):
        lay = json.loads((d / f"{LETTER}.layout.json").read_text(encoding="utf-8"))
        chk = json.loads((d / f"{LETTER}.check.json").read_text(encoding="utf-8"))
        out[d.name] = {"layout": _plain_plan(lay), "check": _check_outcome(chk)}
    return out


def building_checks(p: Path) -> dict:
    """What the app shows for the placed building (`perf.rows` of the building, the `performance` route's answer, nothing
    queued): the Check row's counts, per apartment its design, state, verdict and number of issues, the issues by id with
    their count, the coverage, and per measures row its status, value, counts, target and issues (in all and per
    apartment, with the apartment's value)."""
    from stc_studio import perf as PF
    ans = PF.rows(p, SID, {"building": True}, queue=False)
    ck = ans.get("check") or {}
    rows = []
    for r in ans.get("rows") or []:     # H261 break 3: a row's target and issues too (a changed target showed nowhere else)
        x = {k: r.get(k) for k in ("id", "status", "value", "counts", "target", "issues_total") if k in r}
        x["per_apartment"] = [[e.get("apartment"), e.get("value"), e.get("issues"), e.get("state")] for e in r.get("per_apartment") or []]
        rows.append(x)
    cov = ans.get("coverage") or {}
    return {"check": {"counts": ck.get("counts"),
                      "per_apartment": [[e["apartment"], e["design"], e["state"], e["valid"], e["target"], e["issues"]] for e in ck.get("per_apartment") or []],
                      "issues": sorted([x.get("id") or x.get("rule"), x.get("count") or len(x.get("apartments") or [])] for x in ck.get("issues") or []),
                      "issues_total": ck.get("issues_total")},
            "coverage": {k: cov.get(k) for k in ("apartments", "designed", "states", "by_type")},
            "computing": ans.get("computing"), "stale": ans.get("stale"), "rows": rows}


# --------------------------------------------------------------------------------- the expectation made --

def chosen_of(filled: Path, run: str | None, cands: dict) -> dict:
    """{apartment: [candidate id, where from]}: the interior the fill `run` (the newest when None) of the filled project
    chose per apartment; a design of the project chosen (`J<n>/<apt>/<letter>:<sym>`, absent from the fixture, which holds
    no designs) is taken as the archive interior that fill job placed (its `fill.picks`) under the same symmetry."""
    from stc.floorplan.reuse import compose
    fd = filled / "subdivisions" / SID / "fill"
    if run is None:
        run = max((f.stem for f in fd.glob("F*.json")), key=lambda s: int(s[1:]))
    doc = json.loads((fd / f"{run}.json").read_text(encoding="utf-8"))
    out = {}
    for a in doc["apartments"]:
        apt, ch = a["apartment"], a.get("chosen")
        if ch is None:
            continue
        ids = {x["id"] for x in cands[apt]["complying"]}
        if ch in ids:
            out[apt] = [ch, f"the fill {run}"]
            continue
        pid, sym = ch.rsplit(":", 1)
        jid, papt, _letter = pid.split("/")
        job = json.loads((filled / "jobs" / jid / "job.json").read_text(encoding="utf-8"))
        pick = (job.get("fill") or {}).get("picks", {}).get(papt)
        if not pick:
            raise SystemExit(f"{apt}: the fill {run} chose {ch}, a design of {jid} that no fill job placed")
        h, s0 = pick.rsplit(":", 1)
        cid = f"{h}:{compose(s0, sym)}"
        if cid not in ids:
            raise SystemExit(f"{apt}: the fill {run} chose {ch}, placed from {pick}; {cid} is not among the fixture's candidates")
        out[apt] = [cid, f"the fill {run} chose {ch}, which {jid} placed from {pick}"]
    return out


def stamp() -> dict:
    from stc.floorplan import tools as TL
    fset = TL.furniture_set_in_use()
    return {"tools": TL.tools_stamp(fset)["id"], "furniture_set": fset}


def make(work: Path, project: Path, chosen: dict | None = None, filled: Path | None = None, run: str | None = None) -> dict:
    """Every stage on a copy of `project` under `work` (the home as in the module docstring): the expectation document.
    `chosen` {apartment: [id, from]} as stored, else read from the filled project (`chosen_of`)."""
    import pytest
    from stc_studio import candidates as C
    h = home()
    src = facts_source(h)
    if src is None:
        raise SystemExit("no store of facts to copy (set STC_TEST_APP_FACTS)")
    p = copy_project(project, work / "proj")
    store = copy_store(src, work)
    with pytest.MonkeyPatch.context() as mp:
        patch_home(mp, h, store)
        got = collect(p)
        rq = request_bytes(p, got["cands"])
        if chosen is None:
            chosen = chosen_of(filled, run, got["cands"])
        pl = place(p, got, {a: c[0] for a, c in chosen.items()})
        fp = fingerprints(p, pl["job"])
        ck = building_checks(p)
        state = C.archive_state(h)
    own = got["own"]
    return {"format": FORMAT,
            "made": {"by": "tests/integration/app_building.py", "at": time.strftime("%Y-%m-%dT%H:%M:%S"),
                     "from": {"project": str(filled) if filled else None, "run": run}, "home": str(h), "facts": str(src),
                     "archive_state": state, **stamp(), "commit": _commit(),
                     "own_shape": {"way": own.get("way"), "counts": own.get("counts")}},
            "apartments": {a: {"complying": t, "chosen": chosen.get(a)} for a, t in tiers(got["cands"]).items()},
            "placed": {"job": pl["job"], "accepted": sorted(pl["accepted"]), "problems": pl["problems"], "designs": fp},
            "checks": ck,
            "request": request_parts(rq)}


def _commit() -> str | None:
    r = subprocess.run(["git", "-C", str(config.library_root()), "rev-parse", "HEAD"], capture_output=True, text=True)   # the code's commit (R5)
    return r.stdout.strip() or None


def changes(old: dict | None, new: dict) -> list[str]:
    """What changed between two expectations, in lines a reviewer reads."""
    if not old:
        return ["no expectation before"]
    out = []
    for k in ("archive_state", "tools", "furniture_set", "commit"):
        if old["made"].get(k) != new["made"].get(k):
            out.append(f"made under {k}: {old['made'].get(k)} -> {new['made'].get(k)}")
    for a in sorted(set(old["apartments"]) | set(new["apartments"])):
        o, n = old["apartments"].get(a) or {}, new["apartments"].get(a) or {}
        os_, ns = {tuple(x) for x in o.get("complying") or []}, {tuple(x) for x in n.get("complying") or []}
        if os_ - ns:
            out.append(f"{a}: lost {sorted(os_ - ns)}")
        if ns - os_:
            out.append(f"{a}: gained {sorted(ns - os_)}")
        if o.get("chosen") != n.get("chosen"):
            out.append(f"{a}: chosen {o.get('chosen')} -> {n.get('chosen')}")
        if (old["placed"]["designs"].get(a)) != (new["placed"]["designs"].get(a)):
            out.append(f"{a}: the placed design's plan or check changed")
    if old["checks"] != new["checks"]:
        out.append("the building's checks changed")
    if old["request"]["sha256"] != new["request"]["sha256"]:
        out.append(f"the engine's request changed: {old['request']['sha256'][:12]} -> {new['request']['sha256'][:12]}")
    return out or ["nothing changed"]


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Make the test building's fixture and expectation again (H261).")
    ap.add_argument("--from", dest="filled", required=True, help="a filled project (its newest fill, or --run)")
    ap.add_argument("--run", default=None, help="the fill run whose choice is kept (F<k>; default the newest)")
    ap.add_argument("--work", default=str(config.scratch_dir() / "app_building"), help="a scratch folder (emptied)")
    a = ap.parse_args(argv)
    filled, work = Path(a.filled).resolve(), Path(a.work)
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)
    old = json.loads(EXPECT.read_text(encoding="utf-8")) if EXPECT.is_file() else None
    staged = copy_project(filled, work / "fixture")
    new = make(work / "run", staged, filled=filled, run=a.run)
    before = {f.relative_to(PROJECT).as_posix(): f.read_bytes() for f in PROJECT.rglob("*") if f.is_file()} if PROJECT.is_dir() else {}
    after = {f.relative_to(staged).as_posix(): f.read_bytes() for f in staged.rglob("*") if f.is_file()}
    lines = [f"fixture file {k}: {'new' if k not in before else 'gone' if k not in after else 'changed'}"
             for k in sorted(set(before) | set(after)) if before.get(k) != after.get(k)]
    if PROJECT.is_dir():
        shutil.rmtree(PROJECT)
    shutil.copytree(staged, PROJECT)
    EXPECT.write_bytes((json.dumps(new, indent=1, ensure_ascii=False) + "\n").encode("utf-8"))
    print("\n".join(lines + changes(old, new)))
    print(f"wrote {PROJECT} and {EXPECT}; review with git diff")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
