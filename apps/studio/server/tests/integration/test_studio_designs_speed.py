"""The designs read, fast and unchanged (T022, H374): the answer of the `designs` route (`designs.apartment_states`) drew
every design of the subdivision's lineage on every read (each one twice: for its row and for the windows' flags), so it
grew with every fill. Since H374 the drawings and the windows' flags are kept in memory by the exact content they are
made from, each file is read once per read, and the route runs outside the app's lock (`unlocked`).

1. `test_the_answer_is_the_same_with_and_without_keeping`: the answer with nothing kept (the code as before H374: every
   drawing and every flag made afresh, every file read at each use) equals the answer of a first read and of a second.
2. `test_a_change_is_seen_at_once`: after an accept, a changed plan file, a new job and a changed window, the kept answer
   equals the one made afresh and shows the change.
3. `test_a_second_read_draws_nothing_and_is_quick`: the second read draws no plan and computes no flags; its time is
   lenient (a loaded machine) and is written to the test's output.
4. `test_the_route_is_read_only_and_unlocked`: the handler is marked `unlocked`; a read writes nothing in the project.

Projects lie in temporary folders; only fake agents and the archive stand-in are used.
"""
from __future__ import annotations

import contextlib
import json
import sys
import time
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import chat as CH
from stc_studio import designs as DS
from stc_studio import jobs as J
from stc_studio import project as PJ
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import window_flags as F
from stc_studio import windows as WN
from stc_studio import worker as W
from stc_studio import seams as SM

FAKES = Path(__file__).with_name("studio_fakes")
sys.path.insert(0, str(FAKES))
import archive_env as AE   # noqa: E402
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
SECOND_READ_LIMIT_S = 5.0     # lenient: a few tenths of a second on an idle machine


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)
    yield


def ok(path, body=None):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    r = json.loads(data)
    assert st == 200, r
    return r


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(AE.write_agents(tmp_path)))
    monkeypatch.delenv(SM.PREVIEW_ENV, raising=False)
    monkeypatch.delenv(SM.PREVIEW_OF_ENV, raising=False)
    monkeypatch.setenv("STC_STUDIO_WORKER", "inline")
    W.clear()
    AE.install(monkeypatch, tmp_path / "home")
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    p = JP.make_project(tmp_path / "p1", AE.option(0, "S1"))
    CH.install(p)
    monkeypatch.chdir(p / "orchestrator")
    DS.forget_kept()
    yield {"p": p, "mp": monkeypatch}
    W.wait(timeout=30)
    W.clear()
    q.close()


def run(p, **kw) -> str:
    doc, probs = J.validate_proposal(p, JP.proposal(review=False, **kw))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    ok("job_confirm", {"folder": str(p), "job": jid})
    assert R.run_job(J.job_dir(p, jid))["state"] == "done"
    return jid


def _boundary_window(p, sid: str) -> tuple[dict, str, str]:
    """A window on floor 1 across the wall between two apartments on the long facade at the smallest y (as in the window
    flags' tests): the window, the apartment to its left and the one to its right."""
    sub = PJ.subdivision(p, sid)
    ids = {(a["floor"], a["unitId"]): a["id"] for a in sub["apartments"]}
    units = [(ids[(0, u["id"])], [(q["x"], q["y"]) for q in u["rings"][0]]) for u in sub["floors"][0]["units"]]
    y0 = min(y for _a, r in units for _x, y in r)
    spans = []
    for aid, r in units:
        xs = [x for (x, y), (x2, y2) in zip(r, r[1:] + r[:1]) if abs(y - y0) < 1e-6 and abs(y2 - y0) < 1e-6 for x in (x, x2)]
        if xs:
            spans.append((min(xs), max(xs), aid))
    spans.sort()
    for (a0, a1, left), (b0, _b1, right) in zip(spans, spans[1:]):
        if abs(a1 - b0) < 1e-6 and a1 - a0 > 1.3:
            k = round(a1 / F.G)
            return {"id": "W1", "floor": 1, "side": "S", "line": round(y0 / F.G), "from": k - 2, "to": k + 1, "sill_m": None,
                    "head_m": None, "by": "architect", "at": "2026-10-28T10:00:00"}, left, right
    raise AssertionError("no two apartments side by side on the long facade")


def _write_windows(p, wins) -> None:
    PJ.write_json(p / "windows" / "B1.json", {"format": WN.FORMAT, "building": "B1", "next": 1 + len(wins), "windows": wins,
                                              "history": []})


def _afresh(p, sid="S1") -> dict:
    """The answer as before H374: nothing kept, every drawing and flag made afresh, every file read at each use."""
    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(DS, "drawing_m2_kept", DS.drawing_m2)
        mp.setattr(DS, "drawing_kept", DS._drawing)
        mp.setattr(WN, "_flags_kept", F.flags)
        mp.setattr(WN, "flags_batch", contextlib.nullcontext)
        mp.setattr(Q, "reading_once", contextlib.nullcontext)
        return DS.apartment_states(p, sid)


def _kept(p, sid="S1") -> dict:
    return DS.apartment_states(p, sid)


def _settled(p, sid="S1") -> dict:
    """The kept answer once the furniture of new plans, made in the background by a first read, is kept (so the answer
    made afresh right after it has the same furniture)."""
    from stc.floorplan import furniture as FU
    _kept(p, sid)
    t0 = time.time()
    while FU.pending() and time.time() - t0 < 120:
        time.sleep(0.1)
    return _kept(p, sid)


def _same(a: dict, b: dict) -> bool:
    x, y = json.dumps(a, sort_keys=True, default=str), json.dumps(b, sort_keys=True, default=str)
    if x != y:
        import difflib
        print("\n".join(list(difflib.unified_diff(json.dumps(a, sort_keys=True, indent=1, default=str).splitlines(),
                                                   json.dumps(b, sort_keys=True, indent=1, default=str).splitlines(), lineterm=""))[:60]))
    return x == y


@pytest.fixture
def two_jobs(env):
    """Two design jobs on the two apartments beside a window across their shared wall; one design accepted."""
    p = env["p"]
    win, left, right = _boundary_window(p, "S1")
    j1 = run(p, apartments=[left, right])
    j2 = run(p, apartments=[left])
    _write_windows(p, [win])
    ok("accept", {"folder": str(p), "proposals": [f"{j1}/{left}/A"]})
    return dict(env, win=win, left=left, right=right, j1=j1, j2=j2)


def test_the_answer_is_the_same_with_and_without_keeping(two_jobs):
    p, left = two_jobs["p"], two_jobs["left"]
    _settled(p)                                   # the furniture kept, as the page's first read leaves it
    before = _afresh(p)
    rows = before["apartments"][left]["designs"]
    assert len(rows) >= 2 and any(r["plan_flags"] for r in rows), "the fixture has designs with windows' flags"
    assert before["apartments"][left]["drawing"]["placed"] is True
    DS.forget_kept()
    first = _kept(p)
    second = _kept(p)
    assert _same(first, before), "the first read (nothing kept yet) answers as before"
    assert _same(second, before), "the second read (all kept) answers as before"
    assert _same(ok("designs", {"folder": str(p), "subdivision": "S1"}), before), "the route answers the same"


def test_a_change_is_seen_at_once(two_jobs):
    p, left, right, j1, j2 = (two_jobs[k] for k in ("p", "left", "right", "j1", "j2"))
    _settled(p)                                   # everything kept

    # an accept: the other job's design in use
    ok("accept", {"folder": str(p), "proposals": [f"{j2}/{left}/A"]})
    now = _settled(p)
    assert now["apartments"][left]["accepted"]["proposal"] == f"{j2}/{left}/A"
    assert _same(now, _afresh(p))

    # a plan file changed (as an edit of the file would): the rooms of the design are drawn afresh
    f = J.plan_path(p, f"{j1}/{right}/A")
    plan = json.loads(f.read_text(encoding="utf-8"))
    old = next(x for x in now["apartments"][right]["proposals"] if x["id"] == f"{j1}/{right}/A")["drawing"]
    ch = next(iter(plan["legend"]))
    plan["legend"][ch] = "Children" if plan["legend"][ch] != "Children" else "Bedroom"
    f.write_text(json.dumps(plan), encoding="utf-8")
    now = _settled(p)
    new = next(x for x in now["apartments"][right]["proposals"] if x["id"] == f"{j1}/{right}/A")["drawing"]
    assert [r["type"] for r in new["rooms"]] != [r["type"] for r in old["rooms"]], "the changed plan is drawn afresh"
    assert _same(now, _afresh(p))

    # a new job: its designs are in the answer
    j3 = run(p, apartments=[right])
    now = _settled(p)
    assert f"{j3}/{right}/A" in [x["id"] for x in now["apartments"][right]["proposals"]]
    assert _same(now, _afresh(p))

    # a window moved to another floor: the flags go
    rows = {r["id"]: r for r in now["apartments"][left]["designs"]}
    assert any(r["plan_flags"] for r in rows.values())
    _write_windows(p, [dict(two_jobs["win"], floor=2)])
    now = _settled(p)
    assert all(r["plan_flags"] == [] for r in now["apartments"][left]["designs"])
    assert _same(now, _afresh(p))


def test_a_second_read_draws_nothing_and_is_quick(two_jobs, monkeypatch):
    p = two_jobs["p"]
    drawn, flagged = [], []
    real_draw, real_flags = DS.drawing_m2, F.flags
    monkeypatch.setattr(DS, "drawing_m2", lambda b, pl: (drawn.append(1), real_draw(b, pl))[1])
    monkeypatch.setattr(F, "flags", lambda inp: (flagged.append(1), real_flags(inp))[1])
    _settled(p)                                   # the furniture kept (a first read leaves it in the project's cache)
    DS.forget_kept()
    drawn.clear()
    flagged.clear()
    t0 = time.perf_counter()
    first = _kept(p)
    t1 = time.perf_counter()
    n_designs = len({r["id"] for a in first["apartments"].values() for r in a["designs"]})
    assert 0 < len(drawn) <= n_designs, (len(drawn), n_designs)   # each design drawn once (before: twice, the accepted three times)
    drawn.clear()
    flagged.clear()
    t2 = time.perf_counter()
    second = _kept(p)
    t3 = time.perf_counter()
    assert drawn == [] and flagged == [], "the second read draws nothing and computes no flags"
    assert _same(first, second)
    print(f"designs read: first {t1 - t0:.3f} s, second {t3 - t2:.3f} s, {n_designs} designs")
    assert t3 - t2 < SECOND_READ_LIMIT_S, f"the second read took {t3 - t2:.1f} s"


def _tree(folder: Path) -> dict:
    return {str(f.relative_to(folder)): (f.stat().st_size, f.stat().st_mtime_ns) for f in sorted(folder.rglob("*")) if f.is_file()}


def test_the_route_is_read_only_and_unlocked(two_jobs):
    p = two_jobs["p"]
    fn = A._state["routes"][("POST", "/api/studio/designs")][1]
    assert getattr(fn, "unlocked", False) is True, "the designs route runs outside the app's lock"
    ok("designs", {"folder": str(p), "subdivision": "S1"})       # the furniture is kept in the project's cache now
    W.wait(timeout=60)
    from stc.floorplan import furniture as FU
    t0 = time.time()
    while FU.pending() and time.time() - t0 < 60:
        time.sleep(0.1)
    before = _tree(p)
    ok("designs", {"folder": str(p), "subdivision": "S1"})
    assert _tree(p) == before, "a read writes nothing in the project"
