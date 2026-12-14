"""Shared set-up of the fill and structure route tests (T022, H225): a project from option 0 of the T2-core test building's
export (read only) in a temporary folder with its `export.json` as `project.choose` writes it; placements made here (the
apartment's one-room start plan and a two-room plan) for `COMPLY` and `FAILS`, none elsewhere; facts and judge replaced by
the rule of the test (F1-01: only its one-room plan complies; F1-03: nothing complies); the structure engine the real
`stc.structure.client` with the stand-in engine when the engine package is there, else `structure_double`.
"""
from __future__ import annotations

import importlib.util
import json
import time
from pathlib import Path

from stc_studio import app as A
from stc_studio import candidates as C
from stc_studio import edits as ED
from stc_studio import fill as F
from stc_studio import project as PJ
from stc_studio import structure as ST

import jobs_project as JP
import structure_double as SD

COMPLY = ("F1-01", "F1-02", "F2-01")     # apartments with placements that comply (F1-01: only its one-room plan)
FAILS = "F1-03"                          # placements that all fail


def _has_client() -> bool:
    try:
        return importlib.util.find_spec("stc.structure.client") is not None
    except ModuleNotFoundError:
        return False


REAL_CLIENT = _has_client()
REAL_PLACEMENTS_OF = C.placements_of


def write_export(p: Path, option: int = 0) -> None:
    d = json.loads(JP.EXPORT.read_text(encoding="utf-8"))
    sub = PJ.subdivision(p, "S1")
    JP._dump(p / "subdivisions" / "S1" / "export.json", dict(d, options=[dict(d["options"][option], floors=sub["floors"])], plans=[], current=None))


def shared_option() -> tuple[int, list]:
    """The first option of the export with two apartments of one group (`candidates.group_key`: judged once) at different
    places in the building (their frames differ): its index and that group (apartment ids). Option 0 of T2-core has
    none."""
    import archive_env as AE
    d = json.loads(JP.EXPORT.read_text(encoding="utf-8"))
    for i in range(len(d["options"])):
        keys: dict = {}
        briefs = AE.option(i, "S1")["briefs"]
        for aid, b in briefs.items():
            keys.setdefault(C.group_key(b), []).append(aid)
        frame = lambda a: json.dumps(briefs[a]["extra"]["canonical_frame"]["value"], sort_keys=True)   # noqa: E731
        groups = [sorted(v) for v in keys.values() if len(v) == 2 and frame(v[0]) != frame(v[1])]
        if groups:
            return i, groups[0]
    raise AssertionError("no option of the export has two apartments of one outline")


def shared_shape_option() -> tuple[int, str, str]:
    """The first option of the export with two apartments A, B of one shape tier (`reuse.target_of` signature) but of
    different types (each counts only the failures of its own type, `candidates.own_fails_of`) and so of different groups
    (`candidates.group_key`: each judged on its own), neither of them F1-01: its index, A and B. Option 0 of T2-core has
    none."""
    import archive_env as AE
    from stc.floorplan import reuse as RU
    d = json.loads(JP.EXPORT.read_text(encoding="utf-8"))
    for i in range(len(d["options"])):
        briefs = AE.option(i, "S1")["briefs"]
        sigs: dict = {}
        for aid, b in briefs.items():
            sigs.setdefault(repr(RU.target_of(b)["sig"]), []).append(aid)
        for v in sigs.values():
            if (len(v) == 2 and "F1-01" not in v and RU.target_of(briefs[v[0]])["type"] != RU.target_of(briefs[v[1]])["type"]
                    and C.group_key(briefs[v[0]]) != C.group_key(briefs[v[1]])):
                return i, v[0], v[1]
    raise AssertionError("no option of the export has two apartments of one shape tier in two groups")


def two_rooms(plan: dict) -> dict:
    """The plan with its first non-outside column a Bedroom: another wall."""
    grid = list(plan["grid"])
    col = min(i for r in grid for i, ch in enumerate(r) if ch != "#")
    grid = [r[:col] + ("b" if r[col] != "#" else "#") + r[col + 1:] for r in grid]
    return dict(plan, legend=dict(plan["legend"], b="Bedroom"), grid=grid)


def placements(p, brief, **kw):
    apt = brief["id"].split("-", 1)[1]
    if apt not in COMPLY + (FAILS,):
        return []
    one = dict(ED.start_plan(brief), variant=None, concept=None)
    out = []
    for k, plan in ((1, one), (0, two_rooms(one))):     # the two-room plan's id sorts first: the stand-in takes it where it complies
        src = {"kind": "archive", "fit": "shape", "drawing": f"d{apt}{k}", "pl_id": None, "design": None, "subdivision": None, "sym": "id",
               "changed": False, "approved": None, "provenance": {}, "entrance": "test"}
        pid = f"d{apt}{k}:id"
        out.append({"id": pid, "plan": dict(plan, source=src, adapted_from=f"archive:{pid}"), "source": src, "fit": "shape",
                    "design": {"kind": "archive", "id": f"d{apt}{k}"}})
    return out


def fake_facts(job):
    """Facts of the test's rule, with what the one store of facts keys them by (H239: the stamp, the furniture set, the
    zone key, the brief and the plan), so they can be stored and found as real facts are."""
    brief, plan, files, zones = job
    ik = C._inputs_key(files, zones)
    return {"apt": brief["id"].split("-", 1)[1], "rooms": len(plan["legend"]), "stamp": ik["stamp"], "furniture_set": ik["fset"],
            "zones_key": ik["zkey"], "brief": brief, "plan": plan}, None


def store_rows(cache) -> int:
    """The facts in a store (content rows; 0 when the file does not exist)."""
    import sqlite3
    if not Path(cache).is_file():
        return 0
    db = sqlite3.connect(str(cache))
    try:
        return db.execute("SELECT COUNT(*) FROM content").fetchone()[0]
    finally:
        db.close()


def fake_judge(facts, files):
    apt, rooms = facts["apt"], facts["rooms"]
    ok = apt != FAILS and not (apt == "F1-01" and rooms > 1)
    if ok:
        return {"outcome": "complies", "valid": True, "target": True, "failed": []}
    return {"outcome": "fails", "valid": True, "target": True, "failed": [{"id": "min-room-width", "why": "test"}]}


def call(path, body=None):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body=None):
    st, r = call(path, body)
    assert st == 200, r
    return r


# The waits follow the work: they return as soon as the run ends and give up only at a generous limit. H258 (C23): beside
# five other lanes and a design round, a fill's third interior was measured after 321 s (its pool process still starting),
# and the earlier limit of 300 s failed a fill that ended.
FILL_LIMIT_S = 1200
STRUCTURE_LIMIT_S = 600


def wait_fill(p, sid="S1", timeout=FILL_LIMIT_S) -> dict:
    t0 = time.time()
    while time.time() - t0 < timeout:
        s = ok("fill_state", {"folder": str(p), "subdivision": sid})
        if s["state"] in ("done", "failed"):
            return s
        time.sleep(0.1)
    raise AssertionError(f"the fill did not end in {timeout} s: {s}")


def wait_structure(p, sid="S1", timeout=STRUCTURE_LIMIT_S) -> dict:
    t0 = time.time()
    while time.time() - t0 < timeout:
        s = ok("structure_state", {"folder": str(p), "subdivision": sid})
        if s["state"] in ("done", "failed"):
            return s
        time.sleep(0.1)
    raise AssertionError(f"the structure run did not end in {timeout} s: {s}")


def request_of(p, run="F1") -> dict:
    return json.loads((F.fill_dir(p, "S1") / run / "engine" / "request.json").read_text(encoding="utf-8"))




def setup(tmp_path: Path, monkeypatch, option: int = 0) -> dict:
    monkeypatch.setattr(C, "PROCS", 1)
    monkeypatch.setattr(C, "placements_of", placements)
    monkeypatch.setattr(C, "_wfacts", fake_facts)
    monkeypatch.setattr(C, "judge_facts", fake_judge)
    monkeypatch.setattr(F, "POLL_S", 0.05)
    if REAL_CLIENT:
        monkeypatch.setenv("STC_STRUCTURE_ENGINE", "standin")
        client = None
    else:
        monkeypatch.setattr(F, "_client", lambda: SD)
        monkeypatch.setattr(ST, "_client", lambda: SD)
        SD.REQUESTS.clear()
        SD.HOLD["event"] = None
        SD.CRASH["on"] = False
        client = SD
    monkeypatch.setattr(F, "_RUNS", {})
    # H351: the weighted search is on by default; these tests pin the fill without it (STC_FILL_SEARCH=0, today's fill and
    # reloop), the search has its own tests (test_studio_fill_search.py), which set it to 1. Its furniture is kept in
    # the test home.
    monkeypatch.setenv("STC_FILL_SEARCH", "0")
    from stc_studio import fill_search as FS
    furn = tmp_path / "home" / "scratch" / "candidate_furniture"
    monkeypatch.setattr(FS, "furn_dir", lambda home=None: furn)
    store = tmp_path / "home" / "archive" / "facts.sqlite"     # H239: the test home's own store of facts
    monkeypatch.setattr(C, "store_path", lambda home=None: store)
    if option:
        import archive_env as AE
        data = AE.option(option, "S1")
    else:
        data = JP.t2core()
    p = JP.make_project(tmp_path / "p", data)
    write_export(p, option)
    return {"p": p, "client": client, "store": store}
