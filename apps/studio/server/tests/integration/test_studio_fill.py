"""Step 3, Interiors on the server (T022, H225; docs/integration/PLAN_steps-3-4.md Task 4): the candidates, the fill
routes and the run.

The project is laid out from option 0 of the T2-core test building's export (read only) in a temporary folder, with its
`export.json` as `project.choose` writes it. The placements are made here (the apartment's one-room start plan and a
two-room plan) so that the routes are tested without the archive; the judge is replaced by a rule of the test (which
plans comply); the measuring of the chosen plans and the accept are the real ones. The structure engine is
`stc.structure.client` with the stand-in engine (`STC_STRUCTURE_ENGINE=standin`) when the engine package is there, else
the test double `studio_fakes/structure_double.py` (same signatures, the stand-in's behaviour, the cells check).

1. `test_world_cells_equal_the_units_cells`: for every apartment the cells of its start plan in world metres are
   exactly the cells of its unit in the export (the double's polygon test).
2. `test_fill_places_the_chosen_interiors`: after a fill every apartment with a complying candidate has a design in use
   whose job carries `fill`; an apartment without a candidate is listed with its reason (no interior, none complies)
   and nothing else fails; a plan the judge fails is never in the request; no structure run follows (review R21, H284:
   the walls that do not carry are step 4's, which starts its own run on the interiors the fill put in use).
3. `test_second_start_is_refused_while_a_fill_runs`: a second `fill_start`, and a `structure_run`, are refused in words.
4. `test_nothing_yet`: a project without `fill/` answers `{"run": null}` and state `none`.
5. `test_unlocked_scope_and_locked_designs`: scope `empty` sends the filled apartments as `fixed`; scope `unlocked`
   fills them again; an apartment whose design came from elsewhere is locked in both.
"""
from __future__ import annotations

import importlib.util
import json
import sys
import threading
import time
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import candidates as C
from stc_studio import designs as DS
from stc_studio import edits as ED
from stc_studio import fill as F
from stc_studio import jobs as J
from stc_studio import project as PJ
from stc_studio import structure as ST

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402
import structure_double as SD   # noqa: E402
import fill_fixture as FX   # noqa: E402
from fill_fixture import COMPLY, FAILS, call, ok, request_of, wait_fill, wait_structure   # noqa: E402,F401

# 2026-12-24: an apartment nothing fills is asked of the layout generator as the last resort; in the tests nothing answers there
NO_SERVICE = "; the layout generator does not answer at http://127.0.0.1:9; the run went on without it"
ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
REAL_CLIENT = FX.REAL_CLIENT
REAL_JUDGE_FACTS = C.judge_facts   # likewise (H230: one judge per set of files)
REAL_WFACTS = C._wfacts          # the fixture replaces it; the tests of the plan rules first (H230) call the real one


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)
    yield


@pytest.fixture
def env(tmp_path, monkeypatch):
    yield FX.setup(tmp_path, monkeypatch)


# ------------------------------------------------------------------------------------------------------- 1 ---

def test_an_interior_with_a_storage_room_reaches_the_engine_under_the_surrogates_name(env):
    """The plan's legend says "Storage room" (the table Room types); the request names it "Storage", one of the
    surrogate's twelve, so the candidate is sent and not left out for its name (2026-12-18)."""
    p = env["p"]
    apt = PJ.apartments(p, "S1")[0]["id"]
    b = PJ.apartment_brief(p, "S1", apt)
    plan = ED.start_plan(b)
    row = next(i for i, r in enumerate(plan["grid"]) if any(ch not in "#." for ch in r))
    col = next(i for i, ch in enumerate(plan["grid"][row]) if ch not in "#.")
    grid = list(plan["grid"])
    grid[row] = grid[row][:col] + "s" + grid[row][col + 1:]
    plan = dict(plan, grid=grid, legend=dict(plan["legend"], s="Storage room", g="Loggia"))
    cells, types = C.world_cells(b, plan)
    assert types[-1] == "Storage room"
    cand = {"id": "with-storage", "types": types, "cells": cells, "walls": C.world_walls(b, plan)}
    left: dict = {}
    req = F.request_of(p, "S1", F.STAGES, {apt: {"complying": [cand]}}, {}, left_out=left)
    unit = next(u for u in req["units"] if u["apartment"] == apt)
    assert left == {} and [c["id"] for c in unit["candidates"]] == ["with-storage"]
    assert unit["candidates"][0]["types"] == types[:-1] + ["Storage"] and cand["types"][-1] == "Storage room"
    # a design in use that must be kept goes the same way
    fixed = F.request_of(p, "S1", F.STAGES, {}, {apt: cand}, left_out={})
    unit = next(u for u in fixed["units"] if u["apartment"] == apt)
    assert unit["fixed"] == "with-storage" and unit["candidates"][0]["types"][-1] == "Storage"
    # a name the surrogate does not have is still left out, with the reason
    left = {}
    F.request_of(p, "S1", F.STAGES, {apt: {"complying": [dict(cand, types=types[:-1] + ["Sauna"])]}}, {}, left_out=left)
    assert "room type 'Sauna' is not one of the twelve names of the surrogate" in left[apt][0]["reason"]


def test_world_cells_equal_the_units_cells(env):
    p = env["p"]
    ex = json.loads((p / "subdivisions" / "S1" / "export.json").read_text(encoding="utf-8"))
    floors = sorted(ex["options"][0]["floors"], key=lambda f: f["floor"])
    um = C.units_of(p, "S1")
    assert len(um) == len(PJ.apartments(p, "S1"))
    for a in PJ.apartments(p, "S1"):
        b = PJ.apartment_brief(p, "S1", a["id"])
        cells, types = C.world_cells(b, ED.start_plan(b))
        u = um[a["id"]]
        unit = next(x for x in floors[u["storey"]]["units"] if x["id"] == u["unit"])
        got = {(round(x, 3), round(y, 3)) for x, y, _k in cells}
        assert got == SD.unit_cells(unit), a["id"]
        assert len(got) == len(cells) and types in (["Living room"], ["Studio"]) and {k for *_xy, k in cells} == {0}


# ------------------------------------------------------------------------------------------------------- 2 ---

def _plain(rows):
    """A failing list without the codes beside its titles."""
    return [{k: v for k, v in x.items() if k != "title_code"} for x in rows]


def test_fill_places_the_chosen_interiors(env):
    p = env["p"]
    assert ok("fill_start", {"folder": str(p), "subdivision": "S1", "scope": "empty"}) == {"run": "F1"}
    s = wait_fill(p)
    assert s["state"] == "done", s
    log = ok("fill_read", {"folder": str(p), "subdivision": "S1"})
    # the engine's warnings (e.g. points off the grid, a stage over its budget) are passed on into the log and the message
    assert isinstance(log["warnings"], list)
    n = len(PJ.apartments(p, "S1"))
    assert s["error"] is None and s["message"] == f"3 of {n} apartments filled" + "".join(f"; {w}" for w in log["warnings"])
    assert log["format"] == "stc-fill-run@1" and log["run"] == "F1" and log["scope"] == "empty"
    assert log["filled"] == 3 and log["empty"] == n - 3 and log["job"] == "J1"
    by = {a["apartment"]: a for a in log["apartments"]}
    assert len(by) == n
    for apt in COMPLY:
        assert by[apt]["chosen"] and by[apt]["reason"] is None, by[apt]
    assert by["F1-01"]["chosen"] == "dF1-011:id" and by["F1-01"]["complying"] == 1 and _plain(by["F1-01"]["failing"]) == [{"id": "min-room-width", "title": "Minimum room widths.", "count": 1}]
    # (each title with its code beside it since the German version, merge 2)
    assert by["F1-01"]["failing"][0]["title_code"] == {"text": "Minimum room widths.", "code": "problem.line.dot", "params": {"line": "min-room-width"}}
    assert by["F1-02"]["complying"] == 2
    assert by[FAILS]["chosen"] is None and by[FAILS]["reason"] == "2 interiors of this shape, none complies" + NO_SERVICE
    assert _plain(by[FAILS]["failing"]) == [{"id": "min-room-width", "title": "Minimum room widths.", "count": 2}]
    assert _plain(log["failing"]) == [{"id": "min-room-width", "title": "Minimum room widths.", "count": 3}]          # the run: every interior once per line
    assert log["details"] == [] or all(isinstance(x, str) for x in log["details"])
    assert by["F1-04"]["chosen"] is None and by["F1-04"]["reason"] == "no interior of this shape in the archive" + NO_SERVICE and by["F1-04"]["fitting"] == 0
    # the designs in use: the job carries fill; measured; listed by the designs route
    job = J.load_job(p, "J1")
    assert job["kind"] == "archive" and job["agent"]["name"] == "placer" and job["fill"]["run"] == "F1" and job["fill"]["by"] == "fill"
    assert J.job_state(p, "J1") == "done"
    use = F.designs_in_use(p, "S1")
    assert use == {apt: f"J1/{apt}/A" for apt in COMPLY}
    for apt in COMPLY:
        base = J.job_dir(p, "J1") / "result" / "plans" / apt
        for part in ("layout", "measures", "check", "values", "design"):
            assert (base / f"A.{part}.json").is_file(), (apt, part)
        lay = json.loads((base / "A.layout.json").read_text(encoding="utf-8"))
        assert lay["source"]["kind"] == "archive" and lay["variant"] == "J1-A" and lay["shape_id"] == f"S1-{apt}"
    d = ok("designs", {"folder": str(p), "subdivision": "S1"})
    assert d["apartments"]["F1-02"]["accepted"]["proposal"] == "J1/F1-02/A"
    # a plan the judge fails never reaches the engine
    req = request_of(p)
    units = {u["apartment"]: u for u in req["units"]}
    assert req["stages"] == ["fill", "reloop"] and len(units) == n
    assert [c["id"] for c in units["F1-01"]["candidates"]] == ["dF1-011:id"]
    assert units[FAILS]["candidates"] == [] and units["F1-04"]["candidates"] == []
    assert all(u["fixed"] is None for u in units.values())
    assert all(isinstance(c.get("walls"), list) for u in units.values() for c in u["candidates"])
    by_id = {c["id"]: c for c in units["F1-02"]["candidates"]}
    assert by_id["dF1-021:id"]["walls"] == [] and by_id["dF1-020:id"]["walls"], "the one-room plan has no interior wall, the two-room plan has"
    # the full facts are kept in the one store of facts (H239: the test home's), none in the project's scratch folder
    assert FX.store_rows(env["store"]) == 8 and not list((p / "scratch" / "facts").glob("*.json"))
    assert log["facts"]["miss"] == 8 and log["facts"]["measured_full"] == 8 and log["facts"]["stored"] == 8 and log["facts"]["store"] == 0
    assert log["own_shape"]["way"] == C.OWN_NO_STORE          # no store when the run started: nothing left out
    # no structure run follows the fill (R21, H284): step 4 starts it, on the designs the fill put in use
    assert log["structure"] is None and "structure_error" not in log
    assert ok("structure_state", {"folder": str(p), "subdivision": "S1"})["state"] == "none"
    assert ok("structure_read", {"folder": str(p), "subdivision": "S1"})["run"] is None
    assert ok("structure_run", {"folder": str(p), "subdivision": "S1"}) == {"run": "R1"}
    s = wait_structure(p)
    assert s["state"] == "done" and s["run"] == "R1", s
    r = ok("structure_read", {"folder": str(p), "subdivision": "S1"})
    assert r["run"] == "R1" and r["current"] is True and r["inputs"]["designs"] == use and r["inputs"]["at"] and "stale_since" not in r
    assert r["result"]["format"] == "stc-structure-result@1"
    sreq = json.loads((ST.structure_dir(p, "S1") / "R1" / "request.json").read_text(encoding="utf-8"))
    assert sreq["stages"] == ["thin"]
    assert {u["apartment"]: u["fixed"] for u in sreq["units"] if u["fixed"]} == use


# ------------------------------------------------------------------------------------------------------- 3 ---

def test_second_start_is_refused_while_a_fill_runs(env, monkeypatch):
    p = env["p"]
    gate = threading.Event()
    real = C.for_apartment

    def slow(*a, **kw):
        gate.wait(60)
        return real(*a, **kw)
    monkeypatch.setattr(C, "for_apartment", slow)
    assert ok("fill_start", {"folder": str(p), "subdivision": "S1"}) == {"run": "F1"}
    try:
        st, r = call("fill_start", {"folder": str(p), "subdivision": "S1"})
        assert st == 400 and "a fill cannot start now: the fill F1 of S1 is still running" == r["error"], r
        st, r = call("structure_run", {"folder": str(p), "subdivision": "S1"})
        assert st == 400 and "the fill F1 of S1 is still running" in r["error"], r
        s = ok("fill_state", {"folder": str(p), "subdivision": "S1"})
        assert s["run"] == "F1" and s["state"] == "collecting"
        assert ok("fill_read", {"folder": str(p), "subdivision": "S1"}) == {"run": None}
    finally:
        gate.set()
    assert wait_fill(p)["state"] == "done"
    st, r = call("fill_start", {"folder": str(p), "subdivision": "S1", "scope": "sideways"})
    assert st == 400 and "scope must be one of" in r["error"]


def test_state_names_scope_judged_and_counts(env, monkeypatch):
    """H352: while a fill collects, its state names the apartments in scope, the ones judged now (`judging`) and per
    apartment judged so far its complying interiors (`counts`), so the plan can hatch, glow and show a gap early."""
    p = env["p"]
    gate = threading.Event()
    seen = []
    real = C.for_apartment

    def slow(*a, **kw):
        seen.append(ok("fill_state", {"folder": str(p), "subdivision": "S1"}))
        gate.wait(60)
        return real(*a, **kw)
    monkeypatch.setattr(C, "for_apartment", slow)
    ok("fill_start", {"folder": str(p), "subdivision": "S1"})
    try:
        for _ in range(600):
            if seen:
                break
            time.sleep(0.05)
    finally:
        gate.set()
    s = wait_fill(p)
    assert s["state"] == "done", s
    first = seen[0]
    scope = first["apartments"]
    assert scope and first["state"] == "collecting", first
    assert first["judging"] and set(first["judging"]) <= set(scope), first
    assert first["counts"] == {}, "nothing judged yet"
    assert set(s["counts"]) == set(scope), s["counts"]
    assert all(isinstance(v, int) and v >= 0 for v in s["counts"].values())
    log = ok("fill_read", {"folder": str(p), "subdivision": "S1"})
    for a in log["apartments"]:            # the counts are the log's complying interiors of each apartment
        assert s["counts"][a["apartment"]] == a["complying"], (a["apartment"], a["complying"], s["counts"])
    assert s["judging"] == [] and s["search"] is None


# ------------------------------------------------------------------------------------------------------- 4 ---

def test_nothing_yet(env):
    p = env["p"]
    assert not (p / "subdivisions" / "S1" / "fill").exists() and not (p / "subdivisions" / "S1" / "structure").exists()
    assert ok("fill_read", {"folder": str(p), "subdivision": "S1"}) == {"run": None}
    s = ok("fill_state", {"folder": str(p), "subdivision": "S1"})
    assert s["state"] == "none" and s["run"] is None
    assert ok("structure_read", {"folder": str(p), "subdivision": "S1"}) == {"run": None, "current": False, "result": None, "inputs": None}
    s = ok("structure_state", {"folder": str(p), "subdivision": "S1"})
    assert s["state"] == "none" and s["run"] is None
    # no subdivision given: the current one
    assert ok("fill_read", {"folder": str(p)}) == {"run": None}
    # a subdivision without an export: refused in words
    (p / "subdivisions" / "S1" / "export.json").unlink()
    st, r = call("fill_start", {"folder": str(p), "subdivision": "S1"})
    assert st == 400 and "has no export" in r["error"]
    st, r = call("structure_run", {"folder": str(p), "subdivision": "S1"})
    assert st == 400 and "has no export" in r["error"]


def test_state_of_a_finished_run_read_from_its_state_file(env):
    """H230 Task 0: a new server process knows no run of its own and reads the run's state file (which holds `run`
    too); `fill_state` answered HTTP 500 there (`dict() got multiple values for keyword argument 'run'`)."""
    p = env["p"]
    ok("fill_start", {"folder": str(p), "subdivision": "S1"})
    s = wait_fill(p)
    assert s["state"] == "done", s
    with F._LOCK:
        F._RUNS.clear()                     # as a new server process finds it
    st, r = call("fill_state", {"folder": str(p), "subdivision": "S1"})
    assert st == 200, r
    assert r["run"] == "F1" and r["state"] == "done" and r["error"] is None and r["message"] == s["message"], r


# ------------------------------------------------------------------------------------------------------- 5 ---

def test_unlocked_scope_and_locked_designs(env, monkeypatch):
    p = env["p"]
    ok("fill_start", {"folder": str(p), "subdivision": "S1"})
    assert wait_fill(p)["state"] == "done"
    # F1-02's design is made by hand (an edit of the fill's design): locked from now on
    from stc_studio import worker as W
    monkeypatch.setenv("STC_STUDIO_WORKER", "inline")
    plan = json.loads(J.plan_path(p, "J1/F1-02/A").read_text(encoding="utf-8"))
    r = ED.save(p, "S1", "F1-02", "J1/F1-02/A", {k: plan[k] for k in ("legend", "grid", "doors")}, [])
    W.wait(timeout=120)
    assert J.job_state(p, r["job"]) == "done", J.job_state(p, r["job"])
    DS.accept(p, [r["design"]], subdivision="S1")
    assert F.designs_in_use(p, "S1")["F1-02"] == r["design"]
    # scope empty: the filled and the edited apartments enter fixed
    ins, outs = F.scope_of(p, "S1", "empty")
    assert set(outs) == set(COMPLY) and len(ins) == len(PJ.apartments(p, "S1")) - len(COMPLY)
    ins, outs = F.scope_of(p, "S1", "unlocked")
    assert set(outs) == {"F1-02"} and "F1-01" in ins and "F2-01" in ins
    ok("fill_start", {"folder": str(p), "subdivision": "S1", "scope": "unlocked"})
    assert wait_fill(p)["state"] == "done"
    log = ok("fill_read", {"folder": str(p), "subdivision": "S1"})
    assert log["run"] == "F2" and log["scope"] == "unlocked" and log["filled"] == 2
    req = request_of(p, "F2")
    units = {u["apartment"]: u for u in req["units"]}
    assert units["F1-02"]["fixed"] == r["design"] and [c["id"] for c in units["F1-02"]["candidates"]] == [r["design"]]
    assert units["F1-01"]["fixed"] is None and units["F1-01"]["candidates"]
    use = F.designs_in_use(p, "S1")
    # 2026-12-17: the run chose the interiors the apartments already list, so their designs stay and no job is made
    assert use["F1-02"] == r["design"] and use["F1-01"] == "J1/F1-01/A" and use["F2-01"] == "J1/F2-01/A"
    assert log["job"] is None and log["reused"] == 2
    assert {a["apartment"]: a["reused"] for a in log["apartments"] if a["reused"]} == {"F1-01": "J1/F1-01/A", "F2-01": "J1/F2-01/A"}
    # facts from the first run were read again from the store, nothing measured twice
    assert FX.store_rows(env["store"]) == 8 and not list((p / "scratch" / "facts").glob("*.json"))
    assert log["facts"]["miss"] == 0 and log["facts"]["store"] > 0 and log["facts"]["measured_full"] == 0


def test_a_fill_puts_its_run_in_use_at_once_with_its_node(env, monkeypatch):
    """H352 (H341's leftover c): `variant_record` refused the page's record ("designs are not the ones measured") after a
    Run with "the missing and every unlocked one" or after Stop then Run. Cause: the fill put its designs in use one by
    one and made its node at its very end, so a page reading the designs in between held a set that no node had. Now
    the run's designs go in use with one write and its node is made right after; every set of designs a reader can see
    is the set of a node, and the page's record of it is taken."""
    from stc_studio import variants as VA
    p = env["p"]
    ok("fill_start", {"folder": str(p), "subdivision": "S1"})
    assert wait_fill(p)["state"] == "done"
    state_file = DS.state_path(p, "S1")
    seen = []
    real_dump = DS.Q.dump

    def dump(path, doc, *a, **kw):
        out = real_dump(path, doc, *a, **kw)
        if Path(path) == Path(state_file):
            seen.append({k: (e.get("accepted") or {}).get("proposal") for k, e in (doc.get("apartments") or {}).items() if isinstance(e, dict)})
        return out
    monkeypatch.setattr(DS.Q, "dump", dump)
    before = F.designs_in_use(p, "S1")
    # the second run has to give other designs: under changed project files a fill writes its own plans A again (since
    # 2026-12-17 it otherwise takes the designs the apartments list, `fill.reuse_of`, and nothing would go in use)
    from stc_studio import brief as BR
    changed = BR.brief_dir(p) / sorted(BR.snapshot(p))[0]
    changed.write_bytes(changed.read_bytes() + b"\n")
    ok("fill_start", {"folder": str(p), "subdivision": "S1", "scope": "unlocked"})
    assert wait_fill(p)["state"] == "done"
    after = F.designs_in_use(p, "S1")
    assert after != before
    sets = [{k: v for k, v in x.items() if v} for x in seen]
    changing = [x for x in sets if x != {k: v for k, v in before.items()}]
    assert changing and all(x == after for x in changing), "no write holds a part of the run's designs"
    nodes = {n["id"]: n for n in VA.tree(p)["nodes"]}
    cur = VA.current_node(p, "S1")
    assert nodes[cur]["designs"] == after
    st, r = call("variant_record", {"folder": str(p), "id": "current", "subdivision": "S1", "designs": after,
                                    "numbers": {"fit": 0.9, "structure_p99": None, "timber_m3": None}})
    assert st == 200 and r["id"] == cur, r
    # the guard stands: designs of no node are still refused
    st, r = call("variant_record", {"folder": str(p), "id": "current", "subdivision": "S1", "designs": before,
                                    "numbers": {"fit": 0.9, "structure_p99": None, "timber_m3": None}})
    assert st == 400 and "not the ones measured" in r["error"], r


# ------------------------------------------------------------------------------------------------------- 6 ---
# the walls sent with every candidate (the orchestrator's follow-up to H225)

def _three_rooms(brief: dict, kitchen: str = "Open kitchen", kitchen_first: bool = True) -> dict:
    """The start plan with its first inside column a kitchen (`o`), its second a Bedroom (`b`), the rest Living room;
    with `kitchen_first` false the Bedroom first and the kitchen beside the Living room."""
    plan = ED.start_plan(brief)
    ch = next(iter(plan["legend"]))
    grid = list(plan["grid"])
    cols = sorted({i for r in grid for i, c in enumerate(r) if c != "#"})
    k0, k1 = (cols[0], cols[1]) if kitchen_first else (cols[1], cols[0])
    grid = ["".join(("o" if i == k0 else "b" if i == k1 else "l") if c != "#" else "#" for i, c in enumerate(r)) for r in grid]
    doors = [dict(d, room="l" if d["room"] == ch else d["room"]) for d in plan["doors"]]
    return dict(plan, legend={"l": "Living room", "o": kitchen, "b": "Bedroom"}, grid=grid, doors=doors)


def _borders(plan: dict, skip=lambda a, b: False) -> set:
    """Every side between two inside cells of different rooms (the room borders), in plan2's side form."""
    grid = plan["grid"]
    H = len(grid)

    def at(x, y):
        r = H - 1 - y
        return grid[r][x] if 0 <= r < H and 0 <= x < len(grid[r]) else "#"
    out = set()
    for y in range(H + 1):
        for x in range(max(len(r) for r in grid) + 1):
            for s, a, b in ((("v", x, y), at(x - 1, y), at(x, y)), (("h", y, x), at(x, y - 1), at(x, y))):
                if "#" not in (a, b) and a != b and not skip(a, b):
                    out.add(s)
    return out


def _on_grid(v: float) -> bool:
    return abs(v / 0.625 - round(v / 0.625)) < 1e-6


def _check_world(brief, plan, sides):
    cells, _t = C.world_cells(brief, plan)
    sq = {(round(x, 3), round(y, 3)) for x, y, _k in cells}
    walls = C.world_walls(brief, plan)
    assert len(walls) == len(sides)
    for x1, y1, x2, y2 in walls:
        assert all(_on_grid(v) for v in (x1, y1, x2, y2)) and abs(abs(x2 - x1) + abs(y2 - y1) - 0.625) < 1e-6
        if x1 == x2:     # the two squares beside a vertical side
            beside = {(round(x1 - 0.625, 3), round(y1, 3)), (round(x1, 3), round(y1, 3))}
        else:
            beside = {(round(x1, 3), round(y1 - 0.625, 3)), (round(x1, 3), round(y1, 3))}
        assert beside <= sq, (x1, y1, x2, y2)


def test_walls_of_a_format_1_plan_are_its_room_borders(env):
    p = env["p"]
    for apt in ("F1-01", "F2-04"):           # an apartment as drawn and one in a mirrored frame
        b = PJ.apartment_brief(p, "S1", apt)
        # Kitchen: every room border is a wall
        plan = _three_rooms(b, "Kitchen")
        assert set(C.interior_sides(plan)) == _borders(plan)
        _check_world(b, plan, _borders(plan))
        # Open kitchen: its border to the Living room is a room line, not a wall (the lift)
        plan = _three_rooms(b, kitchen_first=False)
        want = _borders(plan, skip=lambda a, c: {a, c} == {"o", "l"})
        assert set(C.interior_sides(plan)) == want and want != _borders(plan)
        _check_world(b, plan, want)
    fr = [C.frame_of(PJ.apartment_brief(p, "S1", a)) for a in ("F1-01", "F2-04")]
    assert any(f["sx"] * f["sy"] < 0 for f in fr) or fr[0] != fr[1]


def test_walls_of_a_format_2_plan_follow_its_own_walls(env):
    p = env["p"]
    b = PJ.apartment_brief(p, "S1", "F1-01")
    plan = _three_rooms(b, "Kitchen")
    borders = _borders(plan)
    bl = sorted(s for s in borders if s[0] == "v" and {plan["grid"][len(plan["grid"]) - 1 - s[2]][s[1] - 1], plan["grid"][len(plan["grid"]) - 1 - s[2]][s[1]]} == {"b", "l"})
    opened = bl[0]
    H = len(plan["grid"])
    inner = next(("v", x, y) for y in range(H) for x in range(1, len(plan["grid"][H - 1 - y]))
                 if plan["grid"][H - 1 - y][x - 1] == "l" and plan["grid"][H - 1 - y][x] == "l")
    from stc import plan2 as P2
    plan2 = dict(plan, open=[{"rooms": ["b", "l"], "at": P2.at_of(opened)}], walls=[{"room": "l", "at": P2.at_of(inner)}])
    assert P2.form_problems(plan2) == []
    want = (borders - {opened}) | {inner}
    assert set(C.interior_sides(plan2)) == want
    _check_world(b, plan2, want)
    assert C.walls_key(plan2) != C.walls_key(plan)


def test_place_on_keeps_open_and_walls_of_a_format_2_plan(env):
    from stc import plan2 as P2
    from stc.floorplan import reuse as RU
    p = env["p"]
    b = PJ.apartment_brief(p, "S1", "F1-01")
    plan = _three_rooms(b, "Kitchen")
    H = len(plan["grid"])
    inner = next(("v", x, y) for y in range(H) for x in range(1, len(plan["grid"][H - 1 - y]))
                 if plan["grid"][H - 1 - y][x - 1] == "l" and plan["grid"][H - 1 - y][x] == "l")
    src = dict(plan, walls=[{"room": "l", "at": P2.at_of(inner)}])
    t = RU.target_of(b)
    placed = RU.place_on(t, src, "id", "l")["plan"]
    assert placed.get("walls") == src["walls"]


def test_a_format_2_design_that_lost_its_walls_is_not_handed_over(env):
    p = env["p"]
    b = PJ.apartment_brief(p, "S1", "F1-02")
    pls = FX.placements(p, b)
    lost = dict(pls[0], id="lost:id", plan_format=2)       # its placed plan has no open and no walls
    kept = dict(pls[1], plan_format=1)
    said = []
    r = C.for_apartment(p, "S1", "F1-02", placements=[lost, kept], log=said.append)
    assert r["fitting"] == 2 and r["not_checked"] == 1 and [c["id"] for c in r["complying"]] == [kept["id"]]
    assert any("lost:id not checked: a format-2 design" in s for s in said), said
    assert all(isinstance(c["walls"], list) for c in r["complying"])


# ------------------------------------------------------------------------------------------------------- 7 ---
# a collecting stage that can be followed and does each piece of work once (the orchestrator's second follow-up)

def _record_states(monkeypatch) -> list:
    seen = []
    real = F._set

    def rec(p, sid, r, **kw):
        real(p, sid, r, **kw)
        seen.append({k: r.get(k) for k in ("state", "done", "total", "message")})
    monkeypatch.setattr(F, "_set", rec)
    return seen


def test_progress_counts_the_plans_judged(env, monkeypatch):
    p = env["p"]
    seen = _record_states(monkeypatch)
    ok("fill_start", {"folder": str(p), "subdivision": "S1"})
    assert wait_fill(p)["state"] == "done"
    col = [s for s in seen if s["state"] == "collecting"]
    assert any(s["message"].startswith("finding the interiors that fit") for s in col)
    judging = [s for s in col if s["message"].startswith("checking interiors for")]
    assert judging and all(s["total"] == 8 for s in judging)          # 4 apartments with 2 placements each
    dones = [s["done"] for s in judging]
    assert dones == sorted(dones) and dones[-1] == 8
    msgs = {s["message"] for s in judging}
    assert "checking interiors for F1-02: 2 of 2" in msgs and "checking interiors for F1-03: 1 of 2" in msgs
    log = ok("fill_read", {"folder": str(p), "subdivision": "S1"})
    assert log["seconds"]["groups"] == 19 and {a["apartment"]: a["judged"] for a in log["apartments"]}["F1-02"] == 2


def test_a_group_is_judged_once(tmp_path, monkeypatch):
    # option 0 of T2-core has no two apartments of one outline: the first option of its export that has (A, B)
    i, (A_, B_) = FX.shared_option()
    p = FX.setup(tmp_path, monkeypatch, option=i)["p"]
    monkeypatch.setattr(FX, "FAILS", None)       # both of the group comply (the fixture's failing apartment is option 0's)
    groups = list(C.groups_of(p, "S1", [a["id"] for a in PJ.apartments(p, "S1")]).values())
    assert [A_, B_] in groups
    asked, judged, wide = [], [], []

    def pls(p_, brief, **kw):
        apt = brief["id"].split("-", 1)[1]
        if kw.get("fit", C.FIT) != C.FIT:       # H255: the outline tier, asked for a group with fewer than three candidates
            wide.append(apt)
            return []
        asked.append(apt)
        if apt in (A_, B_):
            return FX.placements(p_, dict(brief, id="S1-F1-02"))     # two plans that comply, made on this brief
        return []

    def jf(facts, files):
        judged.append(facts["apt"])
        return FX.fake_judge(facts, files)
    monkeypatch.setattr(C, "placements_of", pls)
    monkeypatch.setattr(C, "judge_facts", jf)
    ok("fill_start", {"folder": str(p), "subdivision": "S1"})
    s = wait_fill(p)
    assert s["state"] == "done", s
    assert B_ not in asked and asked.count(A_) == 1 and len(asked) == len(groups)
    assert B_ not in wide and wide.count(A_) == 1 and len(wide) == len(groups)     # the outline tier once per group too
    assert len(judged) == 2
    log = ok("fill_read", {"folder": str(p), "subdivision": "S1"})
    by = {a["apartment"]: a for a in log["apartments"]}
    assert by[B_]["shared_with"] == A_ and by[B_]["chosen"] and by[A_]["chosen"]
    # the shared candidates sit on B's own cells (the worker refuses any other; it took the request)
    req = request_of(p)
    units = {u["apartment"]: u for u in req["units"]}
    a, b = units[A_]["candidates"][0], units[B_]["candidates"][0]
    assert a["id"] == b["id"] and a["cells"] != b["cells"] and len(a["walls"]) == len(b["walls"])
    use = F.designs_in_use(p, "S1")
    lay = json.loads(J.plan_path(p, use[B_]).read_text(encoding="utf-8"))
    assert lay["shape_id"] == f"S1-{B_}"


def test_judging_stops_at_enough(env, monkeypatch):
    p = env["p"]
    b = PJ.apartment_brief(p, "S1", "F1-02")
    one = dict(ED.start_plan(b), variant=None, concept=None)
    H = len(one["grid"])
    rows = [k for k in range(H) if any(c != "#" for c in one["grid"][k])]
    plans = []
    for k in rows[1:-1]:                             # one inner row of Bedroom at a time: every plan has other walls
        grid = [("".join("b" if c != "#" else "#" for c in r) if i == k else r) for i, r in enumerate(one["grid"])]
        plans.append(dict(one, legend=dict(one["legend"], b="Bedroom"), grid=grid))
    cols = sorted({i for r in one["grid"] for i, c in enumerate(r) if c != "#"})
    for i in cols:                                   # and one column of Bedroom at a time
        grid = ["".join("b" if (j == i and c != "#") else c for j, c in enumerate(r)) for r in one["grid"]]
        plans.append(dict(one, legend=dict(one["legend"], b="Bedroom"), grid=grid))
    assert len(plans) > C.ENOUGH + 2
    src = {"kind": "archive", "fit": "shape", "sym": "id"}
    pls = [{"id": f"r{k:02d}:id", "plan": dict(pl, source=src), "source": src, "fit": "shape", "plan_format": 1}
           for k, pl in enumerate(plans)]
    calls = []
    monkeypatch.setattr(C, "_wfacts", lambda job: (calls.append(1), FX.fake_facts(job))[1])
    r = C.for_apartment(p, "S1", "F1-02", placements=pls)
    assert len(r["complying"]) == C.ENOUGH == 12 and r["judged"] == 12
    assert r["not_checked"] == len(pls) - 12 and r["fitting"] == len(pls)
    assert [c["id"] for c in r["complying"]] == [x["id"] for x in pls[:12]]
    assert len(calls) == 12                          # measured: the 12 judged (inline, batch of 2 per process)


# ------------------------------------------------------------------------------------------------------- 8 ---
# plain words for a project lead (the orchestrator's third follow-up)

def test_warnings_are_plain_and_the_rest_are_details():
    off = "3 points off the 0.625 m grid, rounded to the nearest node: (9.375, -1), (3.125, -1), (-6.875, -1)"
    w, d = F.plain_warnings({"warnings": [off], "timed_out": []}, {"units": []})
    assert w == [] and d == [off]
    late = "the fill reached its budget of 600 s; 2 apartments got their first candidate without the surrogate's choice: f1-7, f2-9"
    req = {"units": [{"unit": "f1-7", "apartment": "F2-01"}, {"unit": "f2-9", "apartment": "F3-02"}]}
    w, d = F.plain_warnings({"warnings": [off, late], "timed_out": ["fill", "reloop"]}, req)
    assert w[0] == "2 apartments got the first fitting interior because the time for choosing ran out: F2-01, F3-02"
    assert w[1].startswith("the second pass over the apartments was cut short") and len(w) == 2
    assert d == ["timed out: fill, reloop", off, late]
    assert all("0.625" not in x and "f1-7" not in x for x in w)


def test_failing_titles_and_counts():
    from stc.floorplan import designfiles as DF
    titles = C.titles_of(DF.load(JP.MASTER))
    assert titles["min-room-width"] == "Minimum room widths."
    assert C._failing_keys({"outcome": "fails", "valid": False, "failed": [{"id": "a"}, {"id": "a"}, {"id": "b"}]}) == ["a", "b", "not valid"]
    out = C.failing_list({"min-room-width": 2, "not valid": 5, "zz-unknown": 2}, titles)
    # (each title with its code beside it since the German version, merge 2: `title_code`)
    assert [{k: v for k, v in x.items() if k != "title_code"} for x in out] == [
        {"id": "not valid", "title": "the plan is not valid (a design rule of the brief fails)", "count": 5},
        {"id": "min-room-width", "title": "Minimum room widths.", "count": 2},
        {"id": "zz-unknown", "title": "zz-unknown", "count": 2}]
    assert [x["title_code"]["code"] for x in out] == ["check.fails.not_valid", "problem.line.dot", None]


def test_engine_words():
    assert F.engine_words({"stage": "fill", "message": "choosing interiors: 3 of 10 apartments", "done": 3, "total": 10}) == \
        "choosing interiors: 3 of 10 apartments"
    assert F.engine_words({"stage": "fill", "message": "", "done": 3, "total": 10}) == "choosing interiors: 3 of 10 apartments"
    assert F.engine_words({"stage": "reloop", "message": None}) == "second pass over the apartments"
    assert F.engine_words({"stage": "thin", "done": 120, "total": 310}) == "checking which walls can be left out: 120 of 310"


def test_placements_are_kept_per_brief_and_archive_state(env, monkeypatch, tmp_path):
    from stc_studio import reuse as SR
    p = env["p"]
    monkeypatch.setattr(C, "placements_of", FX.REAL_PLACEMENTS_OF)
    calls = []

    class Eng:
        @staticmethod
        def placements(brief, **kw):
            calls.append(brief["id"])
            return FX.placements(p, brief)
    monkeypatch.setattr(SR, "engine", lambda: Eng)
    b = PJ.apartment_brief(p, "S1", "F1-02")
    a1 = C.placements_of(p, b, project_designs=[], home=tmp_path, state="s1")
    a2 = C.placements_of(p, b, project_designs=[], home=tmp_path, state="s1")
    assert a1 == a2 and len(a1) == 2 and calls == ["S1-F1-02"]
    C.placements_of(p, b, project_designs=[], home=tmp_path, state="s2")             # the archive changed
    assert calls == ["S1-F1-02", "S1-F1-02"]
    C.placements_of(p, PJ.apartment_brief(p, "S1", "F1-01"), project_designs=[], home=tmp_path, state="s1")
    assert len(calls) == 3 and len(list((p / "scratch" / "placements").glob("*.json"))) == 3


# ------------------------------------------------------------------------------------------------------- 9 ---
# the plan rules first (H230): the furniture program runs only for plans the plan rules accept

def _count_furnish(monkeypatch) -> list:
    from stc.evals.measures import furnsets as FS
    calls = []
    real = FS.furnish_one

    def counted(*a, **kw):
        calls.append(1)
        return real(*a, **kw)
    monkeypatch.setattr(FS, "furnish_one", counted)
    return calls




def test_a_plan_the_plan_rules_reject_is_not_furnished(env, monkeypatch, tmp_path):
    from stc.floorplan import compliance as CO
    from stc.floorplan import tools as TL
    p = env["p"]
    files, zones = C.files_of(p), C.zones_of()
    b = PJ.apartment_brief(p, "S1", "F1-02")
    plan = ED.start_plan(b)                       # one Living room: no bathroom, the plan rules reject it
    calls = _count_furnish(monkeypatch)
    facts, err = REAL_WFACTS((b, plan, files, zones))
    assert err is None and facts is not None
    assert facts["furnished"] is False and not C.is_furnished(facts) and calls == []
    assert facts["stamp"] == TL.tools_stamp()["id"] + CO.UNFURNISHED_STAMP          # never the full stamp
    assert TL.run_measure(b, plan, zones, files=files, furnish=False)["furnished"] is False and calls == []
    # the judge gives no verdict on facts without furniture; the plan rules alone reject the plan
    assert TL.judge(facts, files)["outcome"] == "not_checked"
    pv = CO.Judge(files).plan_rules(facts)
    assert pv["outcome"] == "rejected" and pv["valid"] is False
    with pytest.raises(ValueError):               # never stored with the archive's facts
        CO.FactsStore(tmp_path / "facts.sqlite").put("i", "s", facts)
    full = TL.facts_of(b, plan, files, zones)     # today's facts: the furniture program runs
    assert calls and "furnished" not in full and C.is_furnished(full)
    w = TL.judge(full, files)
    assert w["valid"] is False and w["outcome"] == "fails"
    assert pv["failed"] == [x for x in w["failed"] if x["id"] not in CO.FURNITURE_LINES]
    assert pv["rules_failed"] == [r for r in w["rules_failed"] if r not in CO.FURNITURE_RULES]
    assert CO.Judge(files).plan_rules(full) == pv  # the plan rules read no furniture


def test_a_plan_the_plan_rules_accept_gets_todays_facts(env, monkeypatch):
    from stc.floorplan import tools as TL
    p = env["p"]
    files, zones = C.files_of(p), C.zones_of()
    b = PJ.apartment_brief(p, "S1", "F1-02")
    plan = _three_rooms(b)
    monkeypatch.setattr(C, "plan_verdict", lambda facts, files_: {"outcome": "accepted", "valid": True, "failed": []})
    calls = _count_furnish(monkeypatch)
    facts, err = REAL_WFACTS((b, plan, files, zones))
    assert err is None and C.is_furnished(facts) and calls
    assert json.dumps(facts, sort_keys=True) == json.dumps(TL.facts_of(b, plan, files, zones), sort_keys=True)


def test_the_split_is_a_list_checked_against_the_rule_set(env, monkeypatch):
    from stc.floorplan import compliance as CO
    from stc.floorplan import tools as TL
    J = CO.Judge(C.files_of(env["p"]))
    fset = TL.furniture_set_in_use()
    rules, lines = J.split(TL.RULESET, fset)
    assert rules == {"D1a", "F60"} and {"furniture-quality-threshold", "furniture-min-score"} <= lines
    rs, comp = J.ruleset(TL.RULESET, fset)
    J._rs[(TL.RULESET, "valid-reads")] = (dict(rs, valid=list(rs["valid"]) + ["D1a"]), comp)
    assert J.split(TL.RULESET, "valid-reads") is None                  # a furniture rule among the plan rules
    extra = {"rule": "ZZ", "when": {"measure": "room.furn2.score", "op": ">=", "param": 1}}
    J._rs[(TL.RULESET, "unlisted")] = (dict(rs, rules=list(rs["rules"]) + [extra]), comp)
    assert J.split(TL.RULESET, "unlisted") is None                     # a rule reads the furniture and is not listed
    monkeypatch.setattr(CO, "answer_is_verdict", lambda f: True)
    J._rs.pop(("split", TL.RULESET, fset))
    assert J.split(TL.RULESET, fset) is None                           # the answer carries its own verdict


def test_unfurnished_facts_have_their_own_key(env, monkeypatch):
    p = env["p"]
    reject = {"on": True}
    measured = []

    def wf(job):
        measured.append(1)
        f, err = FX.fake_facts(job)
        return (dict(f, furnished=False) if reject["on"] else f), err

    def pv(facts, files):
        if reject["on"]:
            return {"outcome": "rejected", "valid": False, "failed": [{"id": "min-room-width", "why": "test"}]}
        return {"outcome": "accepted", "valid": True, "failed": []}
    monkeypatch.setattr(C, "_wfacts", wf)
    monkeypatch.setattr(C, "plan_verdict", pv)
    r1 = C.for_apartment(p, "S1", FAILS)
    assert len(measured) == 2 and r1["judged"] == 2 and r1["complying"] == []
    assert r1["failing"] == {"min-room-width": 2, "not valid": 2}      # no furniture line claimed
    b = PJ.apartment_brief(p, "S1", FAILS)
    ik = C._inputs_key(C.files_of(p), C.zones_of())
    pls = FX.placements(p, b)
    for x in pls:                                  # kept under the key without furniture, never under the full one
        k_full, k_bare = C.facts_key(b, x["plan"], ik), C.facts_key(b, x["plan"], ik, furnished=False)
        assert k_full != k_bare and not (C.facts_dir(p) / f"{k_full}.json").exists()
        assert C._read_facts(p, k_bare, furnished=False)["furnished"] is False
        assert C._read_facts(p, k_bare) is None   # never read as full facts
    r2 = C.for_apartment(p, "S1", FAILS)           # read again while the plan rules still reject the plans
    assert len(measured) == 2 and {k: r2[k] for k in ("judged", "failing", "complying")} == {k: r1[k] for k in ("judged", "failing", "complying")}
    reject["on"] = False                           # the files changed: the plans are measured in full
    C.for_apartment(p, "S1", FAILS)
    assert len(measured) == 4
    for x in pls:                                  # full facts in the one store (H239), never in the project
        assert C.is_furnished(C.stored_facts(p, b, x["plan"], ik))
        assert not (C.facts_dir(p) / f"{C.facts_key(b, x['plan'], ik)}.json").exists()


def test_procs_follow_the_machine(monkeypatch):
    import os
    monkeypatch.delenv(C.PROCS_ENV, raising=False)
    monkeypatch.setattr(os, "cpu_count", lambda: 20)
    assert C.procs_default() == C.PROCS_CAP == 8
    monkeypatch.setattr(os, "cpu_count", lambda: 4)
    assert C.procs_default() == 2
    monkeypatch.setattr(os, "cpu_count", lambda: None)
    assert C.procs_default() == 1
    monkeypatch.setenv(C.PROCS_ENV, "12")
    assert C.procs_default() == 12
    monkeypatch.setenv(C.PROCS_ENV, "many")
    assert C.procs_default() == 1


def test_one_judge_per_files_and_zone_list(env, monkeypatch, tmp_path):
    from stc.floorplan import tools as TL
    from stc.floorplan import zones as Z
    p = env["p"]
    files, zones = C.files_of(p), C.zones_of()
    b = PJ.apartment_brief(p, "S1", "F1-02")
    facts = TL.facts_of(b, _three_rooms(b), files, zones)
    assert json.dumps(REAL_JUDGE_FACTS(facts, files), sort_keys=True) == json.dumps(TL.judge(facts, files), sort_keys=True)
    j = C._judge_of(files)
    assert C._judge_of(json.loads(json.dumps(files))) is j            # equal files: the same judge
    zp = tmp_path / "zones.md"
    zp.write_text(Z.master_path().read_text(encoding="utf-8") if Z.master_path().is_file() else "", encoding="utf-8")
    monkeypatch.setattr(Z, "master_path", lambda: zp)
    j2 = C._judge_of(files)
    assert j2 is not j                                                   # another zone list file: a new judge
    zp.write_text(zp.read_text(encoding="utf-8") + "\n", encoding="utf-8")
    assert C._judge_of(files) is not j2                                  # the zone list changed on disk


# ------------------------------------------------------------------------------------------------------ 10 ---
# H231: the fill searches the stored interiors of the same shape only, reads the archive once per run, keys its
# placement lists by content, and asks for stored facts through one pair of functions

def test_the_fill_asks_for_the_shape_tier_with_one_memo(env, monkeypatch, tmp_path):
    from stc_studio import reuse as SR
    p = env["p"]
    monkeypatch.setattr(C, "placements_of", FX.REAL_PLACEMENTS_OF)
    seen = []

    class Eng:
        @staticmethod
        def placements(brief, **kw):
            seen.append(kw)
            return FX.placements(p, brief)
    monkeypatch.setattr(SR, "engine", lambda: Eng)
    ok("fill_start", {"folder": str(p), "subdivision": "S1"})
    s = wait_fill(p)
    assert s["state"] == "done", s
    shape = [kw for kw in seen if kw.get("conditions") == {"fit": "shape"}]
    wide = [kw for kw in seen if kw.get("conditions") == {"fit": "outline"}]      # H255: groups with fewer than three
    assert shape and wide and len(shape) + len(wide) == len(seen)
    memos = {id(kw.get("memo")) for kw in seen}
    assert len(memos) == 1 and isinstance(seen[0].get("memo"), dict)       # one memo for the whole run
    log = ok("fill_read", {"folder": str(p), "subdivision": "S1"})
    assert log["fit"] == "shape"


def test_placements_key_reads_content_not_paths(env, monkeypatch, tmp_path):
    import shutil
    from stc_studio import reuse as SR
    p = env["p"]
    d1 = tmp_path / "one"
    d1.mkdir()
    (d1 / "plan.json").write_text('{"grid": ["a"]}', encoding="utf-8")
    (d1 / "brief.json").write_text('{"id": "x"}', encoding="utf-8")
    d2 = tmp_path / "elsewhere" / "two"
    shutil.copytree(d1, d2)
    e = lambda d: [{"id": "J1/F1-02/A", "plan": str(d / "plan.json"), "brief": str(d / "brief.json"), "accepted": True}]   # noqa: E731
    b = PJ.apartment_brief(p, "S1", "F1-02")
    k1 = C.placements_key(b, e(d1), "s1")
    assert C.placements_key(b, e(d2), "s1") == k1                       # a copied or moved project: the same key
    (d2 / "plan.json").write_text('{"grid": ["b"]}', encoding="utf-8")
    assert C.placements_key(b, e(d2), "s1") != k1                       # another plan: another key
    assert C.placements_key(b, [dict(e(d1)[0], accepted=False)], "s1") != k1   # the entry's other fields count too


def test_stored_facts_go_through_one_pair_of_functions(env, monkeypatch):
    p = env["p"]
    files, zones = C.files_of(p), C.zones_of()
    b = PJ.apartment_brief(p, "S1", "F1-02")
    plan = dict(_three_rooms(b), source={"kind": "archive"}, adapted_from="archive:x:id")
    ik = C._inputs_key(files, zones)
    assert ik["cache"] == env["store"]
    assert C.stored_facts(p, b, plan, ik) is None
    assert not env["store"].exists()                                    # a read never makes a store
    full = FX.fake_facts((b, plan, files, zones))[0]
    C.store_facts(p, b, plan, ik, full)
    assert FX.store_rows(env["store"]) == 1                             # H239: in the one store of facts
    assert not list(C.facts_dir(p).glob("*.json"))                      # not in the project
    got = C.stored_facts(p, b, plan, ik)
    assert got["apt"] == "F1-02" and got["brief"] == b and got["plan"] == plan
    with pytest.raises(ValueError):
        C.store_facts(p, b, plan, ik, dict(full, furnished=False))   # facts without furniture never enter the store
    assert FX.store_rows(env["store"]) == 1
    # the fill asks through the pair: a plan whose facts are stored is not measured
    measured = []
    monkeypatch.setattr(C, "_wfacts", lambda job: (measured.append(1), FX.fake_facts(job))[1])
    pls = FX.placements(p, b)
    for x in pls:
        C.store_facts(p, b, x["plan"], ik, FX.fake_facts((b, x["plan"], files, zones))[0])
    asked = []
    real = C.stored_facts
    monkeypatch.setattr(C, "stored_facts", lambda *a: (asked.append(a[2]), real(*a))[1])
    r = C.for_apartment(p, "S1", "F1-02", files=files, zones=zones, project_designs=[], placements=pls)
    assert measured == [] and len(asked) == len(pls)
    assert all(a is x["plan"] for a, x in zip(asked, pls))             # the placed plan exactly as the placements give it
    assert r["facts"]["store"] == len(pls) and r["facts"]["miss"] == 0


# ------------------------------------------------------------------------------------------------------ 11 ---
# H239: the one store of facts, and way (a): only archive interiors that comply on their own shape are searched

def test_full_facts_of_an_earlier_run_are_read_from_the_project(env):
    p = env["p"]
    files, zones = C.files_of(p), C.zones_of()
    b = PJ.apartment_brief(p, "S1", "F1-02")
    plan = _three_rooms(b)
    ik = C._inputs_key(files, zones)
    old = FX.fake_facts((b, plan, files, zones))[0]
    C._write_facts(p, C.facts_key(b, plan, ik), old)                  # as a run before H239 kept it
    ik2 = dict(ik, count={})
    assert C.stored_facts(p, b, plan, ik2) == old and ik2["count"] == {"project": 1}
    assert not env["store"].exists()


def test_unfurnished_facts_never_reach_the_store(env, monkeypatch):
    from stc.floorplan import compliance as CO
    p = env["p"]

    def wf(job):
        f, err = FX.fake_facts(job)
        return dict(f, furnished=False), err
    monkeypatch.setattr(C, "_wfacts", wf)
    monkeypatch.setattr(C, "plan_verdict", lambda facts, files: {"outcome": "rejected", "valid": False, "failed": []})
    r = C.for_apartment(p, "S1", FAILS)
    assert r["facts"]["measured_unfurnished"] == 2 and r["facts"]["stored"] == 0
    assert FX.store_rows(env["store"]) == 0 and len(list(C.facts_dir(p).glob("*.json"))) == 2
    b = PJ.apartment_brief(p, "S1", FAILS)
    x = FX.placements(p, b)[0]
    f = dict(FX.fake_facts((b, x["plan"], C.files_of(p), C.zones_of()))[0], furnished=False)
    with pytest.raises(ValueError):
        CO.store_facts(b, x["plan"], f, cache=env["store"])           # the store itself refuses them too
    assert FX.store_rows(env["store"]) == 0


def _own(outcomes: dict) -> dict:
    return {"way": C.OWN_JUDGED, "interiors": {k: {"outcome": v} for k, v in outcomes.items()}}


def test_own_filter_keeps_what_complies_on_its_own_shape_or_was_not_judged():
    def pl(kind, i):
        return {"id": f"{i}:id", "design": {"kind": kind, "id": i}}
    pls = [pl("archive", "a"), pl("archive", "b"), pl("archive", "c"), pl("archive", "d"), pl("archive", "e"), pl("project", "J1/F1-01/A")]
    own = _own({"a": "complies", "b": "fails", "c": "not_checked", "e": "unreadable"})
    kept, c = C.own_filter(pls, own)
    assert [x["id"] for x in kept] == ["a:id", "c:id", "d:id", "J1/F1-01/A:id"]      # in the order of the placements
    assert c == {"placed": 6, "project": 1, "archive": 5, "own_complies": 1, "own_fails": 2, "own_not_checked": 2}
    for none in (None, {"way": C.OWN_NO_STORE, "interiors": {}}):    # no judgement: nothing left out
        kept, c = C.own_filter(pls, none)
        assert kept == pls and c["own_fails"] == 0 and c["own_not_checked"] == 5


def test_own_shape_ways_and_the_kept_judgement(env, monkeypatch):
    from stc.floorplan import compliance as CO
    from stc.floorplan import tools as TL
    p = env["p"]
    files, zones = C.files_of(p), C.zones_of()
    said = []
    o = C.own_shape(p, files, zones, log=said.append)
    assert o["way"] == C.OWN_NO_STORE and o["interiors"] == {} and not env["store"].exists() and said
    st = CO.FactsStore(env["store"])                                   # a store without own facts of the archive
    st.close()
    assert C.own_shape(p, files, zones)["way"] == C.OWN_NO_FACTS
    b = PJ.apartment_brief(p, "S1", "F1-02")
    x = FX.placements(p, b)[0]
    st = CO.FactsStore(env["store"])
    st.put("dF1-020", "shape-1", FX.fake_facts((b, x["plan"], files, zones))[0])     # one interior's own facts
    st.commit()
    st.close()
    calls = []

    def comp(files_, zones_, home, **kw):
        calls.append(kw)
        return {"archive_state": "s", "list": "kept",
                "counts": {"interiors": 3, "complies": 1, "fails": 1, "unreadable": 0, "not_checked": 0, "left_out": 1},
                "interiors": [{"id": "dF1-021", "outcome": "complies", "failed": []},
                              {"id": "dF1-020", "outcome": "fails", "valid": False, "failed": [{"id": "min-room-width", "why": "t"}]},
                              {"id": "z", "outcome": "left_out"}]}
    monkeypatch.setattr(TL, "archive_compliance", comp)
    o1 = C.own_shape(p, files, zones)
    assert o1["way"] == C.OWN_JUDGED and o1["computed"] and o1["rows"] == 1 and calls[0]["cache"] == env["store"]
    assert o1["interiors"]["dF1-020"] == {"outcome": "fails", "shape_id": None, "variant_id": None, "outline_key": None, "apt_type": None, "valid": False,
                                          "target": None, "failed": ["min-room-width"], "reason": None}
    assert Path(o1["kept_in"]).is_file() and Path(o1["kept_in"]).parent == env["store"].parents[1] / "scratch" / "own_shape" == C.own_dir()
    o2 = C.own_shape(p, files, zones)                                   # a repeat reads the kept judgement
    assert not o2["computed"] and len(calls) == 1 and o2["interiors"] == o1["interiors"] and o2["key"] == o1["key"]
    f2 = json.loads(json.dumps(files))
    f2["criteria"] = list(f2.get("criteria") or []) + [{"id": "x", "ticked": True, "text": "another line"}]
    assert C.own_shape(p, f2, zones)["key"] != o1["key"] and len(calls) == 2     # other files: judged again


def test_a_fill_leaves_out_what_fails_on_its_own_shape(env, monkeypatch):
    p = env["p"]
    _tier_by_sig(monkeypatch)
    # F1-02: dF1-020 fails on its own shape (left out), dF1-021 complies there; F1-03: both fail there
    own = _own_of(p, {"dF1-020": "fails", "dF1-021": "complies", "dF1-030": "fails", "dF1-031": "fails"})
    monkeypatch.setattr(C, "own_shape", lambda p_, files, zones, **kw: own)
    ok("fill_start", {"folder": str(p), "subdivision": "S1"})
    assert wait_fill(p)["state"] == "done"
    log = ok("fill_read", {"folder": str(p), "subdivision": "S1"})
    assert log["own_shape"]["way"] == C.OWN_JUDGED and log["own_shape"]["rows"] == 2
    by = {a["apartment"]: a for a in log["apartments"]}
    assert by["F1-02"]["fitting"] == 1 and by["F1-02"]["own_shape"]["own_fails"] == 1 and by["F1-02"]["complying"] == 1
    assert by["F1-02"]["own_shape"]["own_fails_placed"] == 1           # the fixture's placements ignore skip: the guard drops it
    assert by[FAILS]["fitting"] == 0 and by[FAILS]["judged"] == 0
    assert by[FAILS]["reason"] == "2 interiors of this shape in the archive, none complies on its own shape under the project's files" + NO_SERVICE
    units = {u["apartment"]: u for u in request_of(p)["units"]}
    assert [c["id"] for c in units["F1-02"]["candidates"]] == ["dF1-021:id"]
    assert by["F1-01"]["own_shape"]["own_not_checked"] == 2                # not in the judgement: searched as before


def test_reason_words_claim_no_check_that_was_not_made():
    assert F._reason({"complying": [], "fitting": 0, "own_shape": {"own_fails": 0}}) == "no interior of this shape in the archive"
    assert F._reason({"complying": [], "fitting": 3, "not_checked": 0}) == "3 interiors of this shape, none complies"
    assert F._reason({"complying": [], "fitting": 3, "not_checked": 1, "own_shape": {"own_fails": 2}}) == (
        "2 of 3 interiors of this shape checked, none complies; 1 could not be checked; "
        "2 more do not comply on their own shape and were not tried")


def test_the_store_serves_fills_in_other_threads(env):
    p = env["p"]
    files, zones = C.files_of(p), C.zones_of()
    b = PJ.apartment_brief(p, "S1", "F1-02")
    plan = _three_rooms(b)
    ik = C._inputs_key(files, zones)
    C.store_facts(p, b, plan, ik, FX.fake_facts((b, plan, files, zones))[0])
    got, errs = [], []

    def other():
        try:
            got.append(C.stored_facts(p, b, plan, ik))
        except Exception as e:   # noqa: BLE001
            errs.append(e)
    for _ in range(2):            # every fill runs in a thread of its own; the store's connection is per thread
        t = threading.Thread(target=other)
        t.start()
        t.join()
    assert errs == [] and len(got) == 2 and all(g is not None and g["apt"] == "F1-02" for g in got)
    assert C.stored_facts(p, b, plan, ik)["apt"] == "F1-02"


# ------------------------------------------------------------------------------------------------------ 12 ---
# H239 follow-up: a new project of a home finds the archive read and the own-shape judgement of an earlier fill

def test_the_archive_read_is_kept_per_home_and_state(tmp_path):
    with C.archive_memo(tmp_path, "s1") as m1:
        m1["x"] = 1
    with C.archive_memo(tmp_path, "s1") as m2:
        assert m2 is m1                                                  # the same home and archive: kept
    with C.archive_memo(tmp_path, "s2") as m3:
        assert m3 is not m1 and m3 == {}                                 # the archive changed: read anew
    with C.archive_memo(tmp_path / "other", "s2") as m4:
        assert m4 is not m3 and m4 == {}                                 # another home: one home kept at a time
    with C.archive_memo(tmp_path, "s2") as m5:
        assert m5 is not m3


def test_a_fill_in_another_project_finds_the_archive_read(env, monkeypatch, tmp_path):
    from stc_studio import reuse as SR
    p = env["p"]
    monkeypatch.setattr(C, "placements_of", FX.REAL_PLACEMENTS_OF)
    monkeypatch.setattr(C, "_MEMO", {"key": None, "memo": None})
    seen = []

    class Eng:
        @staticmethod
        def placements(brief, **kw):
            seen.append(kw["memo"])
            return FX.placements(p, brief)
    monkeypatch.setattr(SR, "engine", lambda: Eng)
    q = JP.make_project(tmp_path / "q", JP.t2core())
    FX.write_export(q)
    for proj in (p, q):
        ok("fill_start", {"folder": str(proj), "subdivision": "S1"})
        assert wait_fill(proj)["state"] == "done"
    assert seen and len({id(m) for m in seen}) == 1                     # both projects' fills read one memo


def test_the_own_shape_judgement_is_kept_per_home(env, monkeypatch, tmp_path):
    from stc.floorplan import compliance as CO
    from stc.floorplan import tools as TL
    p = env["p"]
    files, zones = C.files_of(p), C.zones_of()
    b = PJ.apartment_brief(p, "S1", "F1-02")
    x = FX.placements(p, b)[0]
    st = CO.FactsStore(env["store"])
    st.put("dF1-020", "shape-1", FX.fake_facts((b, x["plan"], files, zones))[0])
    st.commit()
    st.close()
    calls = []

    def comp(files_, zones_, home, **kw):
        calls.append(1)
        return {"archive_state": "s", "list": "kept", "counts": {"interiors": 1, "complies": 1, "fails": 0, "unreadable": 0, "not_checked": 0, "left_out": 0},
                "interiors": [{"id": "dF1-021", "outcome": "complies", "failed": []}]}
    monkeypatch.setattr(TL, "archive_compliance", comp)
    q = JP.make_project(tmp_path / "q", JP.t2core())
    o1 = C.own_shape(p, files, zones)
    o2 = C.own_shape(q, C.files_of(q), zones)                         # another project, the same files
    assert o1["computed"] and not o2["computed"] and o2["kept_in"] == o1["kept_in"] and len(calls) == 1
    assert Path(o1["kept_in"]).parent == C.own_dir() and not (p / "scratch" / "own_shape").exists()
    f2 = json.loads(json.dumps(files))
    f2["criteria"] = list(f2.get("criteria") or []) + [{"id": "x", "ticked": True, "text": "another line"}]
    assert C.own_shape(q, f2, zones)["computed"] and len(calls) == 2     # edited files: their own judgement
    # a judgement kept in the project by H239's first version is still read
    old = p / "scratch" / "own_shape" / f"{o1['key']}.json"
    old.parent.mkdir(parents=True)
    old.write_bytes(Path(o1["kept_in"]).read_bytes())
    Path(o1["kept_in"]).unlink()
    o3 = C.own_shape(p, files, zones)
    assert not o3["computed"] and o3["kept_in"] == str(old) and len(calls) == 2


# ------------------------------------------------------------------------------------------------------ 13 ---
# H239 second follow-up: what fails on its own shape is not placed at all (reuse's `skip`), the filter is part of the
# placement list's key, and a replaced own fact gives another own-shape key

def _own_of(p, outcomes: dict) -> dict:
    """An own-shape judgement for the fixture's interiors d<apt><k>: {interior: outcome}, on the shape of <apt>; `owns`
    names the shape tier of <apt> by its signature, which `_tier_by_sig` (in place of `reuse._fit_of`) reads."""
    from stc.floorplan import reuse as RU
    out = {}
    for i, o in outcomes.items():
        b = PJ.apartment_brief(p, "S1", i[1:-1])
        t = RU.target_of(b)
        out[i] = {"outcome": o, "variant_id": C.variant_of(b), "outline_key": C.outline_key_of(b), "apt_type": t["type"],
                  "src_sym": "id", "owns": [[repr(t["sig"]), "id"]]}
    return {"way": C.OWN_JUDGED, "interiors": out, "store": "s", "rows": 2, "key": "k", "kept_in": None, "computed": True, "seconds": 0.1,
            "counts": {"interiors": len(out)}}


def _tier_by_sig(monkeypatch):
    """`reuse._fit_of` for the fixture's interiors, which are in no archive: of the tier where `owns` names the target."""
    from stc.floorplan import reuse as RU
    monkeypatch.setattr(RU, "_fit_of", lambda t, d, q: "shape" if any(sid == repr(t["sig"]) for sid, _q in d["owns"]) else "outline")


def test_the_fill_skips_what_fails_on_its_own_shape_before_placing(tmp_path, monkeypatch):
    from stc_studio import reuse as SR
    # two apartments of one shape tier, each judged on its own: none in option 0 of T2-core, so the first option that has
    # them; A complies in part (as the fixture's F1-02), B fails (as its failing apartment), F1-01 has a shape of its own
    i, A_, B_ = FX.shared_shape_option()
    p = FX.setup(tmp_path, monkeypatch, option=i)["p"]
    monkeypatch.setattr(FX, "COMPLY", ("F1-01", A_))
    monkeypatch.setattr(FX, "FAILS", B_)
    _tier_by_sig(monkeypatch)
    monkeypatch.setattr(C, "placements_of", FX.REAL_PLACEMENTS_OF)
    own = _own_of(p, {f"d{A_}0": "fails", f"d{A_}1": "complies", f"d{B_}0": "fails", f"d{B_}1": "unreadable", "dF1-010": "not_checked"})
    monkeypatch.setattr(C, "own_shape", lambda p_, files, zones, **kw: own)
    skips, wide_skips = {}, []

    class Eng:
        @staticmethod
        def placements(brief, **kw):
            if kw.get("conditions") == {"fit": "outline"}:    # H255: the outline tier, no own-shape shortcut
                wide_skips.append(kw.get("skip"))
                return FX.placements(p, brief)
            skips.setdefault(brief["id"], kw.get("skip"))          # the search's call (2026-12-20: the fallback places them later, without the skip)
            sk = kw.get("skip") or set()
            return [x for x in FX.placements(p, brief) if x["design"]["id"] not in sk]     # reuse's skip: before placing
    monkeypatch.setattr(SR, "engine", lambda: Eng)
    ok("fill_start", {"folder": str(p), "subdivision": "S1"})
    assert wait_fill(p)["state"] == "done"
    # the failures with the brief's shape tier (A and B share it; F1-01 has another)
    assert skips[f"S1-{A_}"] == skips[f"S1-{B_}"] == {f"d{A_}0", f"d{B_}0", f"d{B_}1"}
    assert skips["S1-F1-01"] == set()                        # not checked on its own shape: placed as before
    assert wide_skips and all(x is None for x in wide_skips)  # the outline tier places every interior of the outline
    log = ok("fill_read", {"folder": str(p), "subdivision": "S1"})
    by = {a["apartment"]: a for a in log["apartments"]}
    assert by[A_]["own_shape"]["own_fails"] == 1 and by[A_]["own_shape"]["own_fails_placed"] == 0      # counted, not placed
    assert by[A_]["fitting"] == 1 and [c for c in by[A_]["chosen"].split(":")][0] == f"d{A_}1"
    assert by[B_]["fitting"] == 0 and by[B_]["own_shape"]["own_fails"] == 2
    assert by[B_]["reason"] == "2 interiors of this shape in the archive, none complies on its own shape under the project's files" + NO_SERVICE
    assert by["F1-01"]["fitting"] == 2 and by["F1-01"]["own_shape"]["own_fails"] == 0


def test_of_two_failing_plans_with_as_many_lines_the_one_with_the_whole_programme_is_nearer(monkeypatch):
    # a plan without its loggia and storage room fails one line (`programme-rooms`), a plan whose dining table fits
    # nowhere fails one line too: the second is the nearer one, whichever was judged first; fewer lines still come first
    monkeypatch.setattr(C, "rooms_fit", lambda brief, plan: True)
    monkeypatch.setattr(C, "drops_walls", lambda x: False)
    lacks = {"id": "lacks", "plan": {}, "source": {"kind": "archive"}}
    table = {"id": "table", "plan": {}, "source": {"kind": "archive"}}
    own = {"id": "own", "plan": {}, "source": {"kind": "project"}}
    for first, second in ((lacks, table), (table, lacks)):
        out: dict = {}
        C.note_near(out, {}, first, ["programme-rooms" if first is lacks else "furniture-quality-threshold"], None, None)
        C.note_near(out, {}, second, ["programme-rooms" if second is lacks else "furniture-quality-threshold"], None, None)
        assert C.nearest(out["near"])["placement"]["id"] == "table"
    out = {}
    C.note_near(out, {}, own, ["programme-rooms"], None, None)                       # one source each: the rule holds across them
    C.note_near(out, {}, table, ["furniture-quality-threshold"], None, None)
    assert C.nearest(out["near"])["placement"]["id"] == "table" and C.nearest(out["near"], ("project",))["placement"]["id"] == "own"
    out = {}
    C.note_near(out, {}, lacks, ["programme-rooms"], None, None)
    C.note_near(out, {}, table, ["furniture-quality-threshold", "apartment-living-area"], None, None)
    assert C.nearest(out["near"])["placement"]["id"] == "lacks"


def test_the_fallback_places_the_nearest_failing_interior_where_none_complies(tmp_path, monkeypatch):
    # 2026-12-20: B's two interiors fail on their own shape and are left out of the search; the fallback places them on B,
    # judges them and puts the nearest in use, marked as not complying. A, which has a complying interior, is as before.
    monkeypatch.setattr(C, "rooms_fit", lambda brief, plan: True)      # the fixture's plans carry no room programme
    from stc_studio import reuse as SR
    # two apartments of one shape tier, each judged on its own: none in option 0 of T2-core, so the first option that has
    # them; A complies in part (as the fixture's F1-02), B fails (as its failing apartment), F1-01 has a shape of its own
    i, A_, B_ = FX.shared_shape_option()
    p = FX.setup(tmp_path, monkeypatch, option=i)["p"]
    monkeypatch.setattr(FX, "COMPLY", ("F1-01", A_))
    monkeypatch.setattr(FX, "FAILS", B_)
    _tier_by_sig(monkeypatch)
    monkeypatch.setattr(C, "placements_of", FX.REAL_PLACEMENTS_OF)
    own = _own_of(p, {f"d{A_}0": "fails", f"d{A_}1": "complies", f"d{B_}0": "fails", f"d{B_}1": "unreadable", "dF1-010": "not_checked"})
    monkeypatch.setattr(C, "own_shape", lambda p_, files, zones, **kw: own)
    skips, wide_skips = {}, []

    class Eng:
        @staticmethod
        def placements(brief, **kw):
            if kw.get("conditions") == {"fit": "outline"}:    # H255: the outline tier, no own-shape shortcut
                wide_skips.append(kw.get("skip"))
                return FX.placements(p, brief)
            skips.setdefault(brief["id"], kw.get("skip"))          # the search's call (2026-12-20: the fallback places them later, without the skip)
            sk = kw.get("skip") or set()
            return [x for x in FX.placements(p, brief) if x["design"]["id"] not in sk]     # reuse's skip: before placing
    monkeypatch.setattr(SR, "engine", lambda: Eng)
    ok("fill_start", {"folder": str(p), "subdivision": "S1"})
    assert wait_fill(p)["state"] == "done"
    log = ok("fill_read", {"folder": str(p), "subdivision": "S1"})
    by = {a["apartment"]: a for a in log["apartments"]}
    b = by[B_]
    assert b["chosen"] == f"d{B_}1:id" and b["chosen_complies"] is False and b["chosen_broken"] == ["min-room-width"] and b["complying"] == 0
    assert b["fallback"]["candidate"] == b["chosen"] and [x["id"] for x in b["fallback"]["lines"]] == ["min-room-width"]
    assert b["fallback"]["lines"][0]["title"] == "Minimum room widths." and b["fallback"]["lines"][0]["title_code"]["code"]
    assert log["fallback"] == [B_] and log["not_complying"] == [B_] and log["filled"] == 3
    warn = f"1 apartment has no complying interior and got the nearest one, which does not comply: {B_}"
    assert warn in log["warnings"] and {"text": warn, "code": "fill.warn.fallback", "params": {"n": 1, "names": B_}} in log["warnings_codes"]
    assert wait_fill(p)["message"].startswith("3 of 19 apartments filled; 1 of them with an interior that does not comply; ")
    assert DS.read_state(p, "S1")["apartments"][B_]["accepted"]                              # in use, like any placed interior
    # an apartment with a complying interior is as before: the complying one, no mark
    a = by[A_]
    assert a["chosen"] == f"d{A_}1:id" and a["complying"] == 1 and a.get("fallback") is None and a.get("chosen_complies") is None


def test_the_filter_is_part_of_the_placement_list_key(env):
    p = env["p"]
    b = PJ.apartment_brief(p, "S1", "F1-02")
    k0 = C.placements_key(b, [], "s1")
    assert C.placements_key(b, [], "s1", skip=None) == k0                # no filter: the key as before
    k1 = C.placements_key(b, [], "s1", skip={"a", "b"})
    assert k1 != k0 and C.placements_key(b, [], "s1", skip={"b", "a"}) == k1 and C.placements_key(b, [], "s1", skip={"a"}) != k1
    assert C.placements_key(b, [], "s1", skip=set()) != k0               # an empty filter is a filter (a judgement was made)


def test_a_replaced_own_fact_gives_another_own_shape_key(env, monkeypatch):
    import sqlite3
    from stc.floorplan import compliance as CO
    from stc.floorplan import tools as TL
    p = env["p"]
    files, zones = C.files_of(p), C.zones_of()
    b = PJ.apartment_brief(p, "S1", "F1-02")
    x = FX.placements(p, b)[0]
    st = CO.FactsStore(env["store"])
    st.put("dF1-020", "shape-1", FX.fake_facts((b, x["plan"], files, zones))[0])
    st.commit()
    st.close()
    monkeypatch.setattr(TL, "archive_compliance", lambda f, z, h, **kw: {"archive_state": "s", "list": "kept", "counts": {"interiors": 0},
                                                                         "interiors": []})
    o1 = C.own_shape(p, files, zones)
    db = sqlite3.connect(str(env["store"]))
    db.execute("UPDATE facts SET ckey='a-new-measurement'")            # the row replaced by a later build: the count unchanged
    db.commit()
    db.close()
    o2 = C.own_shape(p, files, zones)
    assert o2["rows"] == o1["rows"] == 1 and o2["key"] != o1["key"] and o2["computed"]


# ------------------------------------------------------------------------------------------------------ H276 ---
# a fill never fails as a whole because of one candidate: what cannot be used is left out, named, and the rest fills

def test_a_candidate_the_engine_cannot_use_is_left_out_and_the_rest_fills(env, monkeypatch):
    """F1-01's one complying plan gets a cell outside its unit (the engine cannot lay it onto the building), one of
    F1-02's two a room type the engine does not know (the request check names it before the engine): each is left out
    with its reason in the record, F1-01 stays empty with the reason in words, F1-02 and F2-01 are filled."""
    p = env["p"]
    real = C.for_apartment

    def spoil(pp, sid, apt, *a, **kw):
        r = real(pp, sid, apt, *a, **kw)
        if apt == "F1-01" and r["complying"]:
            c = r["complying"][0]
            x, y, k = c["cells"][0]
            c["cells"] = [[x - 60 * 0.625, y, k]] + [list(v) for v in c["cells"][1:]]
        if apt == "F1-02" and len(r["complying"]) == 2:
            r["complying"][0]["types"] = ["Ballroom"] + list(r["complying"][0]["types"][1:])
        return r
    monkeypatch.setattr(C, "for_apartment", spoil)
    assert ok("fill_start", {"folder": str(p), "subdivision": "S1", "scope": "empty"}) == {"run": "F1"}
    s = wait_fill(p)
    assert s["state"] == "done" and s["error"] is None, s
    log = ok("fill_read", {"folder": str(p), "subdivision": "S1"})
    by = {a["apartment"]: a for a in log["apartments"]}
    assert log["filled"] == 2 and by["F1-02"]["chosen"] and by["F2-01"]["chosen"]
    a = by["F1-01"]
    assert a["chosen"] is None and [x["candidate"] for x in a["left_out"]] == ["dF1-011:id"], a
    assert "not the unit's cells" in a["left_out"][0]["reason"]
    assert a["reason"] == "1 complying interior, none could be laid onto the building for the structural engine", a["reason"]
    b = by["F1-02"]
    assert len(b["left_out"]) == 1 and "Ballroom" in b["left_out"][0]["reason"], b
    assert b["chosen"] != b["left_out"][0]["candidate"]
    assert by["F2-01"]["left_out"] == []
    req = request_of(p)
    assert req["leave_out"] is True
    units = {u["apartment"]: u for u in req["units"]}
    assert b["left_out"][0]["candidate"] not in [c["id"] for c in units["F1-02"]["candidates"]]


# --------------------------------------------------- 2026-12-18: interiors that no longer comply are placed anew ---

def test_a_run_places_anew_what_no_longer_complies_and_keeps_what_is_locked(env, monkeypatch):
    """After a change of the criteria an apartment whose interior in use fails them is treated like an empty one: another
    interior that complies takes its place, or the apartment is left empty with the reason; a locked apartment stays
    as it is and is named. The criteria change is the test's rule (the judge of the fixture and the verdicts of the
    interiors in use follow it): F1-02 complies only with one room, F2-01 and F1-01 with nothing."""
    from stc_studio import comply as CP
    from stc_studio import locks as LK
    p = env["p"]
    ok("fill_start", {"folder": str(p), "subdivision": "S1"})
    assert wait_fill(p)["state"] == "done"
    use0 = F.designs_in_use(p, "S1")
    assert set(use0) == set(COMPLY) and F.not_complying(p, "S1") == {}
    ins, outs = F.scope_of(p, "S1", "empty")
    assert set(outs) == set(COMPLY)

    def rule(apt: str, rooms: int) -> dict:
        good = {"F1-02": rooms == 1, "F2-01": False, "F1-01": False}.get(apt, apt != FAILS)
        if good:
            return {"outcome": "complies", "valid": True, "target": True, "failed": []}
        return {"outcome": "fails", "valid": True, "target": True, "failed": [{"id": "min-room-width", "why": "test"}]}

    monkeypatch.setattr(C, "judge_facts", lambda facts, files: rule(facts["apt"], facts["rooms"]))
    monkeypatch.setattr(CP, "verdicts", lambda p_, rows, files: {r["apartment"]: rule(r["apartment"], len(r["plan"]["legend"])) for r in rows})
    LK.set_locks(p, "S1", {"F1-01": True})
    fails = F.not_complying(p, "S1")
    assert set(fails) == {"F1-01", "F1-02", "F2-01"}
    assert fails["F2-01"] == {"design": use0["F2-01"], "lines": ["Minimum room widths"], "words": "Minimum room widths"}
    # the scope of a run of the missing ones: the two that fail and are not locked count as missing
    ins, outs = F.scope_of(p, "S1", "empty")
    assert "F1-02" in ins and "F2-01" in ins and set(outs) == {"F1-01"}
    assert F.scope_of(p, "S1", "empty", {})[1].keys() == set(COMPLY)            # without a failure: as before
    ok("fill_start", {"folder": str(p), "subdivision": "S1"})
    assert wait_fill(p)["state"] == "done"
    log = ok("fill_read", {"folder": str(p), "subdivision": "S1"})
    assert log["run"] == "F2"
    assert log["redone"] == {"replaced": ["F1-02"], "emptied": ["F2-01"],
                             "locked": [{"apartment": "F1-01", "design": use0["F1-01"], "lines": ["Minimum room widths"]}]}
    use = F.designs_in_use(p, "S1")
    assert use["F1-01"] == use0["F1-01"]                         # locked: it stays
    assert use["F1-02"] != use0["F1-02"] and "F2-01" not in use  # replaced; emptied
    rows = {a["apartment"]: a for a in log["apartments"]}
    assert rows["F1-02"]["redone"] == {"design": use0["F1-02"], "lines": ["Minimum room widths"], "replaced": True, "emptied": False}
    assert rows["F2-01"]["redone"]["emptied"] is True and rows["F2-01"]["chosen"] is None
    assert rows["F2-01"]["reason"].startswith(f"its interior {use0['F2-01']} no longer complies with the criteria (Minimum room widths); ")
    assert "2 interiors no longer complied with the criteria: 1 replaced, 1 left empty" in log["warnings"]
    assert "F1-01 is locked and does not comply (Minimum room widths): it stays as it is" in log["warnings"]
    # the emptied apartment keeps its earlier interior in its history, and the next run finds nothing more to redo there
    st = DS.read_state(p, "S1")["apartments"]["F2-01"]
    assert st["accepted"] is None and st["history"][-1]["proposal"] == use0["F2-01"]
    assert set(F.not_complying(p, "S1")) == {"F1-01"}
    # the compliance table's reason for the empty apartment is the run's
    assert CP.empty_reasons(p, "S1")["F2-01"].startswith(f"its interior {use0['F2-01']} no longer complies")
    assert CP.locked_of(p, "S1") >= {"F1-01"}
