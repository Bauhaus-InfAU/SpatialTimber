"""Up to three options per apartment after a fill (2026-12-16; `fill.place`, `fill.more_of`, `fill.listed_walls`).

The project and the stand-ins are those of `test_studio_fill.py` (`studio_fakes/fill_fixture.py`), with more placements
per apartment: its one-room start plan and four two-room plans whose wall stands in four places (five candidates with
distinct walls), and, as the reuse search does, every design of the project for the apartment as a placement of its
own (source `project`), listed first. The judge is the fixture's rule (F1-01: only its one-room plan complies); the
measuring of the plans, the accept and the designs route are the real ones.

1. `test_a_fill_offers_three_interiors_and_uses_one`: an apartment with five complying candidates has plans A, B and
   C of the run's job, each measured in full and listed by the designs route with its drawing, their walls distinct,
   A alone in use; an apartment with one complying candidate has A alone; the progress counts plans while they are
   measured and apartments when the run is done; the log names each apartment's options.
2. `test_later_fills_write_no_second_row_for_the_same_interior`: a run with scope `empty` right after leaves the
   filled apartments out; two more runs with scope `unlocked` (the project's own designs among their candidates)
   choose interiors the apartments already list: no plan and no job is written, the designs in use stay, the log
   names each reused design, and every apartment keeps its three rows.
3. `test_more_of`: which candidates are offered beside the chosen one (the rule, without a project).
4. `test_a_listed_design_not_in_use_is_put_in_use`: an option put in use by hand is locked with the pick, so the next fill
   keeps it; unlocked, the next fill that chooses the interior of plan A puts that plan A in use again and writes no row.
5. `test_a_reused_design_is_topped_up_to_three`: an apartment that lists one interior keeps it and gets plans B and C
   of the run's job, a job without a plan A for it.
6. `test_changed_project_files_give_a_new_row`: after a change of the brief files the listed designs were measured
   under other files: the fill writes its plan A as before.
7. `test_reuse_of`: the rule and its fall-backs (locked rooms, not from a fill, a job outside the lineage, other
   walls, other files).
8. `test_placing_words`: the words of the placing and of its progress.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import candidates as C
from stc_studio import edits as ED
from stc_studio import fill as F
from stc_studio import jobs as J
from stc_studio import project as PJ

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import fill_fixture as FX   # noqa: E402
from fill_fixture import COMPLY, FAILS, ok, wait_fill   # noqa: E402

ROOT = config.resolve_home().path
MANY = ("F1-02", "F2-01")       # apartments whose five candidates all comply
WALLS = 4                       # the two-room plans of an apartment: the wall after its first, second, ... column


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)
    yield


def _wall_after(plan: dict, n: int) -> dict:
    """The plan with its first `n` columns a Bedroom: a wall in another place for every `n`."""
    grid = list(plan["grid"])
    cols = sorted({i for r in grid for i, ch in enumerate(r) if ch != "#"})[:n]
    grid = ["".join("b" if i in cols and ch != "#" else ch for i, ch in enumerate(r)) for r in grid]
    return dict(plan, legend=dict(plan["legend"], b="Bedroom"), grid=grid)


def _placements(p, brief, **kw):
    apt = brief["id"].split("-", 1)[1]
    if apt not in COMPLY + (FAILS,):
        return []
    out = []
    for d in kw.get("project_designs") or []:           # the project's own designs of this apartment, first
        if d.get("apartment") != apt or d.get("studio_outline_key") != PJ.outline_key(brief):
            continue
        plan = json.loads(Path(d["plan"]).read_text(encoding="utf-8"))
        src = {"kind": "project", "fit": "shape", "drawing": None, "design": d["id"], "subdivision": d.get("subdivision"), "sym": "id",
               "changed": False, "approved": None, "provenance": {}}
        plan = {k: plan[k] for k in ("legend", "grid", "doors") if k in plan}
        out.append({"id": f"{d['id']}:id", "plan": dict(plan, source=src, adapted_from=d["id"]), "source": src, "fit": "shape",
                    "design": {"kind": "project", "id": d["id"]}})
    one = dict(ED.start_plan(brief), variant=None, concept=None)
    for k in range(WALLS + 1):
        plan = one if k == 0 else _wall_after(one, k)
        src = {"kind": "archive", "fit": "shape", "drawing": f"d{apt}{k}", "pl_id": None, "design": None, "subdivision": None, "sym": "id",
               "changed": False, "approved": None, "provenance": {}, "entrance": "test"}
        pid = f"d{apt}{k}:id"
        out.append({"id": pid, "plan": dict(plan, source=src, adapted_from=f"archive:{pid}"), "source": src, "fit": "shape",
                    "design": {"kind": "archive", "id": f"d{apt}{k}"}})
    return out


@pytest.fixture
def env(tmp_path, monkeypatch):
    e = FX.setup(tmp_path, monkeypatch)
    monkeypatch.setattr(C, "placements_of", _placements)
    yield e


def _fill(p, scope: str) -> tuple[dict, dict]:
    ok("fill_start", {"folder": str(p), "subdivision": "S1", "scope": scope})
    s = wait_fill(p)
    assert s["state"] == "done", s
    return s, ok("fill_read", {"folder": str(p), "subdivision": "S1"})


def _walls(p, pid: str) -> str:
    return C.walls_key(json.loads(J.plan_path(p, pid).read_text(encoding="utf-8")))


def _listed(p, apt: str) -> list[dict]:
    return ok("designs", {"folder": str(p), "subdivision": "S1"})["apartments"][apt]["designs"]


# ------------------------------------------------------------------------------------------------------- 1 ---

def test_a_fill_offers_three_interiors_and_uses_one(env, monkeypatch):
    p = env["p"]
    seen = []
    real = F._set

    def rec(p_, sid, r, **kw):
        real(p_, sid, r, **kw)
        seen.append({k: r.get(k) for k in ("state", "done", "total", "message")})
    monkeypatch.setattr(F, "_set", rec)
    s, log = _fill(p, "empty")
    n = len(PJ.apartments(p, "S1"))
    by = {a["apartment"]: a for a in log["apartments"]}
    # the run counts apartments: three filled, whatever the number of plans
    assert s["done"] == 3 and s["total"] == n and s["message"].startswith(f"3 of {n} apartments filled")
    assert log["filled"] == 3 and log["empty"] == n - 3 and log["job"] == "J1" and log["options"] == 7
    letters = J.plan_letters(p, "J1")
    assert letters == {"F1-01": ["A"], "F1-02": ["A", "B", "C"], "F2-01": ["A", "B", "C"]}
    # while it measures, the progress counts plans, and says so truly
    placing = [x for x in seen if x["state"] == "placing" and "measured" in (x["message"] or "")]
    assert [x["done"] for x in placing] == list(range(1, 8)) and all(x["total"] == 7 for x in placing)
    assert placing[-1]["message"] == "7 of 7 apartment layouts measured"
    # before the first plan is measured it says what is placed: the plans (A, B and C) and the apartments they are for
    first = [x for x in seen if x["state"] == "placing" and (x["message"] or "").startswith("placing ")]
    assert first[0]["message"] == "placing the apartment layouts" and first[0]["total"] == 0
    assert first[-1] == {"state": "placing", "done": 0, "total": 7, "message": "placing 7 apartment layouts into 3 apartment outlines"}
    assert seen.index(first[-1]) < seen.index(placing[0])
    assert all(a["reused"] is None for a in log["apartments"]) and log["reused"] == 0
    assert "reused" in J.load_job(p, "J1")["fill"] and J.load_job(p, "J1")["fill"]["reused"] == {}
    # A alone is in use; the job's record names the pick and the options
    assert F.designs_in_use(p, "S1") == {apt: f"J1/{apt}/A" for apt in COMPLY}
    job = J.load_job(p, "J1")
    assert job["fill"]["picks"] == {apt: by[apt]["chosen"] for apt in COMPLY}
    assert set(job["fill"]["options"]) == set(MANY) and all(sorted(v) == ["B", "C"] for v in job["fill"]["options"].values())
    assert (J.job_dir(p, "J1") / "status.json").is_file() and J.job_state(p, "J1") == "done"
    for apt in MANY:
        base = J.job_dir(p, "J1") / "result" / "plans" / apt
        for k in "ABC":         # every plan measured in full, as A is
            for part in ("layout", "measures", "check", "values", "design"):
                assert (base / f"{k}.{part}.json").is_file(), (apt, k, part)
            lay = json.loads((base / f"{k}.layout.json").read_text(encoding="utf-8"))
            assert lay["variant"] == f"J1-{k}" and lay["shape_id"] == f"S1-{apt}" and lay["source"]["kind"] == "archive"
            assert ("Placed unchanged from the archive" in lay["concept"]) == (k == "A")
            assert ("offered as an option by the fill F1" in lay["concept"]) == (k != "A")
            m = json.loads((base / f"{k}.measures.json").read_text(encoding="utf-8"))
            assert m.get("measures"), (apt, k)
        assert len({_walls(p, f"J1/{apt}/{k}") for k in "ABC"}) == 3, "three interiors with distinct walls"
        # the log: A is the chosen candidate, B and C the next complying ones
        opts = by[apt]["options"]
        assert [o["letter"] for o in opts] == ["A", "B", "C"] and opts[0]["candidate"] == by[apt]["chosen"]
        assert len({o["candidate"] for o in opts}) == 3 and {o["candidate"] for o in opts} <= {c["id"] for c in by[apt]["candidates"]}
        assert job["fill"]["options"][apt] == {o["letter"]: o["candidate"] for o in opts[1:]}
        # the route the Options panel reads: three designs, one in use, each with its drawing and its measures
        rows = _listed(p, apt)
        assert [r["id"] for r in rows] == [f"J1/{apt}/{k}" for k in "ABC"]
        assert [r["accepted"] for r in rows] == [True, False, False]
        assert all(r["kind"] == "archive" and r["measured"] and r["fits"] is not False and not r["why"] for r in rows)
        assert all(r["source"]["kind"] == "archive" and r["source"]["fit"] == "shape" for r in rows)
        d = ok("designs", {"folder": str(p), "subdivision": "S1"})["apartments"][apt]
        assert d["accepted"]["proposal"] == f"J1/{apt}/A"
        assert {x["id"] for x in d["proposals"] if (x["drawing"] or {}).get("placed")} == {f"J1/{apt}/{k}" for k in "ABC"}
    # one complying candidate: that one, and nothing beside it
    assert by["F1-01"]["complying"] == 1 and [o["letter"] for o in by["F1-01"]["options"]] == ["A"]
    assert [r["id"] for r in _listed(p, "F1-01")] == ["J1/F1-01/A"]
    assert by[FAILS]["options"] == [] and by[FAILS]["chosen"] is None
    # an option is put in use like any design of the apartment, and the fill's own design stays listed
    ok("accept", {"folder": str(p), "proposals": ["J1/F1-02/B"], "subdivision": "S1"})
    assert F.designs_in_use(p, "S1")["F1-02"] == "J1/F1-02/B"
    assert [r["accepted"] for r in _listed(p, "F1-02")] == [False, True, False]
    assert F.from_fill(p, "J1/F1-02/B"), "an option of a fill is a fill's design (not locked, IN20)"
    # the step it makes in the apartment's history says what happened, not that an agent did it
    from stc_studio import variants as VA
    node = json.loads((p / VA.FILE).read_text(encoding="utf-8"))["interiors"]["S1"]["nodes"][-1]
    assert node["by"]["kind"] == "accept" and node["by"]["fill"] == "F1" and node["designs"]["F1-02"] == "J1/F1-02/B"
    assert node["words"] == "picked from the fill (F1)"
    assert VA.by_words({"kind": "accept", "jobs": ["J7"], "job_kind": "archive"}) == "an agent (J7)", "an archive job of an agent, as before"


# ------------------------------------------------------------------------------------------------------- 2 ---

def _nodes(p) -> list:
    from stc_studio import variants as VA
    return json.loads((p / VA.FILE).read_text(encoding="utf-8"))["interiors"]["S1"]["nodes"]


def test_later_fills_write_no_second_row_for_the_same_interior(env, monkeypatch):
    p = env["p"]
    _fill(p, "empty")
    first = {apt: {_walls(p, r["id"]) for r in _listed(p, apt)} for apt in MANY}
    assert all(len(v) == 3 for v in first.values())
    # scope empty right after: an apartment with a design in use is not empty because of its options
    ins, outs = F.scope_of(p, "S1", "empty")
    assert not set(ins) & set(COMPLY) and outs == {apt: f"J1/{apt}/A" for apt in COMPLY}
    s, log = _fill(p, "empty")
    assert log["run"] == "F2" and log["filled"] == 0 and log["job"] is None and log["options"] == 0 and log["reused"] == 0
    assert J.job_ids(p) == ["J1"]
    assert {apt: len(_listed(p, apt)) for apt in MANY} == {apt: 3 for apt in MANY}
    # scope unlocked, twice: each run has the project's designs among its candidates, chooses an interior the apartment
    # lists and takes the listed design: no plan, no job, no new row, the designs in use as they were
    rows0 = {apt: [r["id"] for r in _listed(p, apt)] for apt in COMPLY}
    nodes0 = len(_nodes(p))
    seen = []
    real = F._set

    def rec(p_, sid, r, **kw):
        real(p_, sid, r, **kw)
        seen.append({k: r.get(k) for k in ("state", "done", "total", "message")})
    monkeypatch.setattr(F, "_set", rec)
    for run in ("F3", "F4"):
        s, log = _fill(p, "unlocked")
        n = len(PJ.apartments(p, "S1"))
        assert log["run"] == run and log["job"] is None and log["filled"] == 3 and log["options"] == 0 and log["reused"] == 3
        assert s["done"] == 3 and s["message"].startswith(f"3 of {n} apartments filled")
        assert J.job_ids(p) == ["J1"], "a run that writes no plan makes no job"
        by = {a["apartment"]: a for a in log["apartments"]}
        for apt in COMPLY:
            row = by[apt]
            assert row["reused"] == f"J1/{apt}/A" and row["options"] == [] and row["reason"] is None
            # the log stays true: the candidate the engine chose, its fit, and the design that holds its interior
            cand = next(c for c in row["candidates"] if c["id"] == row["chosen"])
            assert row["chosen_fit"] == cand["fit"]
            assert row["chosen"] == f"J1/{apt}/A:id", "the project's own design was the candidate chosen"
            assert [r["id"] for r in _listed(p, apt)] == rows0[apt], "no row more"
            assert sum(1 for r in _listed(p, apt) if r["accepted"]) == 1
        for apt in MANY:
            assert {_walls(p, r["id"]) for r in _listed(p, apt)} == first[apt], "the same three interiors to choose from"
        assert F.designs_in_use(p, "S1") == {apt: f"J1/{apt}/A" for apt in COMPLY}
        assert {a: by[a]["reused"] for a in COMPLY} == F.designs_in_use(p, "S1"), "the designs in use are the log's"
        assert by[FAILS]["reused"] is None and by[FAILS]["chosen"] is None
        assert all(F.from_fill(p, pid) for pid in F.designs_in_use(p, "S1").values())
        assert not F.scope_of(p, "S1", "unlocked")[1], "nothing got locked"
    assert len(_nodes(p)) == nodes0, "the designs in use did not change: no step in the history"
    assert "no new apartment layout to place: 3 apartment outlines take a layout already listed" in [x["message"] for x in seen]
    assert ok("fill_read", {"folder": str(p), "subdivision": "S1"})["run"] == "F4", "the newest run is the one shown"


# ------------------------------------------------------------------------------------------------------- 3 ---

def test_more_of(monkeypatch):
    monkeypatch.setattr(F, "_walls_key", lambda plan: (plan or {}).get("w"))
    c = lambda i, w, **kw: dict({"id": i, "plan": {"w": w}}, **kw)   # noqa: E731
    ids = lambda xs: [x["id"] for x in xs]                           # noqa: E731
    five = {"complying": [c("a", 1), c("b", 2), c("c", 3), c("d", 4), c("e", 5)]}
    assert ids(F.more_of(five, "a", set())) == ["b", "c"]
    assert ids(F.more_of(five, "d", set())) == ["a", "b"], "the next in the candidates' order, the chosen one left out"
    assert ids(F.more_of({"complying": five["complying"][:2]}, "a", set())) == ["b"], "fewer candidates, fewer options"
    assert ids(F.more_of({"complying": five["complying"][:1]}, "a", set())) == []
    # equal walls are one interior
    same = {"complying": [c("a", 1), c("b", 1), c("c", 2), c("d", 2), c("e", 3)]}
    assert ids(F.more_of(same, "a", set())) == ["c", "e"]
    # a generated layout that breaks rules is never offered beside another, and gets no company it does not have
    gen = {"complying": [c("a", 1), c("g", 2, complies=False), c("c", 3, complies=True)]}
    assert ids(F.more_of(gen, "a", set())) == ["c"]
    assert ids(F.more_of({"complying": [c("g", 2, complies=False)]}, "g", set())) == []
    # what the apartment lists already is not offered again, and counts when it is among today's complying candidates
    assert ids(F.more_of(five, "a", {2, 3})) == [], "the chosen one and two listed ones: three to choose from"
    assert ids(F.more_of(five, "a", {2})) == ["c"]
    assert ids(F.more_of(five, "b", {2, 3})) == ["a"], "the chosen one is a listed one: one more makes three"
    assert ids(F.more_of(five, "a", {8, 9})) == ["b", "c"], "a listed design that is no candidate today does not count"
    assert ids(F.more_of(gen, "a", {2})) == ["c"], "nor does a listed one that breaks rules"
    assert ids(F.more_of(five, "a", set(), n=1)) == []


# ------------------------------------------------------------------------------------------------------- 4 ---

def test_a_listed_design_not_in_use_is_put_in_use(env):
    p = env["p"]
    _fill(p, "empty")
    ok("accept", {"folder": str(p), "proposals": ["J1/F1-02/B"], "subdivision": "S1"})
    assert F.designs_in_use(p, "S1")["F1-02"] == "J1/F1-02/B"
    rows0 = [r["id"] for r in _listed(p, "F1-02")]
    # 2026-12-23: what the architect picks among a run's options is locked with the pick, on its variant too
    lock = lambda: ok("designs", {"folder": str(p), "subdivision": "S1"})["apartments"]["F1-02"]["lock"]    # noqa: E731
    assert lock() == {"locked": True, "by": "hand"} and _nodes(p)[-1]["locks"] == {"F1-02": True}
    assert "F1-02" not in F.scope_of(p, "S1", "unlocked")[0], "a run leaves it as it is"
    ok("apartments_lock", {"folder": str(p), "subdivision": "S1", "apartments": {"F1-02": None}})
    assert lock() == {"locked": False, "by": None}
    s, log = _fill(p, "unlocked")
    by = {a["apartment"]: a for a in log["apartments"]}
    # the engine chose the interior of plan A (the project's design as a candidate): that plan is in use again
    assert by["F1-02"]["chosen"] == "J1/F1-02/A:id" and by["F1-02"]["reused"] == "J1/F1-02/A"
    assert log["job"] is None and J.job_ids(p) == ["J1"] and log["filled"] == 3 and log["reused"] == 3
    assert F.designs_in_use(p, "S1") == {apt: f"J1/{apt}/A" for apt in COMPLY}
    assert [r["id"] for r in _listed(p, "F1-02")] == rows0
    assert [r["accepted"] for r in _listed(p, "F1-02")] == [True, False, False]
    # the step in the history is the fill's, with the design it took
    node = _nodes(p)[-1]
    assert node["by"]["kind"] == "fill" and node["by"]["ref"] == "F2" and node["words"] == "the fill (F2)"
    assert node["designs"]["F1-02"] == "J1/F1-02/A"
    st = ok("designs", {"folder": str(p), "subdivision": "S1"})["apartments"]["F1-02"]
    assert st["accepted"]["proposal"] == "J1/F1-02/A" and st["lock"]["locked"] is False
    assert [h["proposal"] for h in st["history"]] == ["J1/F1-02/A", "J1/F1-02/B"]


# ------------------------------------------------------------------------------------------------------- 5 ---

def test_a_reused_design_is_topped_up_to_three(env):
    p = env["p"]
    _fill(p, "empty")
    # F1-02 as a project filled before a fill offered options: its plan A alone
    base = J.job_dir(p, "J1") / "result" / "plans" / "F1-02"
    for f in list(base.glob("[BC].*")):
        f.unlink()
    assert [r["id"] for r in _listed(p, "F1-02")] == ["J1/F1-02/A"]
    s, log = _fill(p, "unlocked")
    by = {a["apartment"]: a for a in log["apartments"]}
    assert log["job"] == "J2" and log["filled"] == 3 and log["reused"] == 3 and log["options"] == 2
    assert J.plan_letters(p, "J2") == {"F1-02": ["B", "C"]}, "the further options alone, no plan A"
    job = J.load_job(p, "J2")
    assert job["fill"]["picks"] == {} and job["fill"]["reused"] == {apt: f"J1/{apt}/A" for apt in COMPLY}
    assert sorted(job["fill"]["options"]) == ["F1-02"] and [a["id"] for a in job["apartments"]] == ["F1-02"]
    assert job["summary"] == ("The fill F2 wrote no new plan for an interior it chose: 3 apartments took a design already listed for them, "
                              "the same interior as the one chosen, and got no new plan. Up to 2 more of their complying interiors are "
                              "offered as options.")
    assert J.job_state(p, "J2") == "done"
    row = by["F1-02"]
    assert row["reused"] == "J1/F1-02/A" and [o["letter"] for o in row["options"]] == ["B", "C"]
    rows = _listed(p, "F1-02")
    assert [r["id"] for r in rows] == ["J2/F1-02/B", "J2/F1-02/C", "J1/F1-02/A"]
    assert [r["accepted"] for r in rows] == [False, False, True] and all(r["measured"] and not r["why"] for r in rows)
    assert len({_walls(p, r["id"]) for r in rows}) == 3
    for k in "BC":
        lay = json.loads((J.job_dir(p, "J2") / "result" / "plans" / "F1-02" / f"{k}.layout.json").read_text(encoding="utf-8"))
        assert "offered as an option by the fill F2" in lay["concept"]
    assert F.designs_in_use(p, "S1") == {apt: f"J1/{apt}/A" for apt in COMPLY}
    # an option of such a job is put in use like any other
    ok("accept", {"folder": str(p), "proposals": ["J2/F1-02/B"], "subdivision": "S1"})
    assert F.designs_in_use(p, "S1")["F1-02"] == "J2/F1-02/B" and F.from_fill(p, "J2/F1-02/B")
    assert _nodes(p)[-1]["words"] == "picked from the fill (F2)"


# ------------------------------------------------------------------------------------------------------- 6 ---

def test_changed_project_files_give_a_new_row(env):
    from stc_studio import brief as BR
    p = env["p"]
    _fill(p, "empty")
    today = F.files_today(p)
    assert F.measured_as_today(p, "J1", today)
    name = sorted(BR.snapshot(p))[0]
    f = BR.brief_dir(p) / name
    f.write_bytes(f.read_bytes() + b"\n")
    assert not F.measured_as_today(p, "J1", F.files_today(p)), "J1 was measured under the files of before"
    s, log = _fill(p, "unlocked")
    by = {a["apartment"]: a for a in log["apartments"]}
    # as before this change: a plan A of the run's own job for every apartment, measured under today's files
    assert log["job"] == "J2" and log["reused"] == 0 and all(by[a]["reused"] is None for a in COMPLY)
    assert J.plan_letters(p, "J2") == {apt: ["A"] for apt in COMPLY}
    assert F.designs_in_use(p, "S1") == {apt: f"J2/{apt}/A" for apt in COMPLY}
    assert J.load_job(p, "J2")["fill"]["picks"] == {apt: by[apt]["chosen"] for apt in COMPLY}
    # the next run under the same files takes J2's rows
    s, log = _fill(p, "unlocked")
    assert log["job"] is None and log["reused"] == 3
    assert F.designs_in_use(p, "S1") == {apt: f"J2/{apt}/A" for apt in COMPLY}


# ------------------------------------------------------------------------------------------------------ 6b ---

def test_a_placed_plan_with_a_storage_room_is_measured_under_the_projects_zone_list(env):
    """The project's table Room types allows a storage room (the held Bavarian set, 2026-12-18), which the master's
    zones.md does not have: the fill's job keeps the project's zone list as its `zones.md` and measures its plans under
    it, so a placed plan with a storage room is stored with its values and not as a plan that does not parse; the
    job counts as measured under the files of today."""
    from stc.floorplan import compliance as CO
    from stc.floorplan import designfiles as DF
    from stc.floorplan import zones as Z
    from stc_studio import brief as BR
    from stc_studio import changecmd as CC
    from stc_studio import comply as CP
    from stc_studio import regulations as RG
    p = env["p"]
    master = Z.master_path().read_bytes().decode("utf-8", errors="replace")
    assert F.files_today(p)["zones"] == master          # the standard criteria: the master's file, as before
    cards, probs = CC.check(p, RG.changes_of(RG.get("bavaria-wfb-2023"), "criteria"), None, CC.MAX_HELD)
    assert probs == []
    (BR.brief_dir(p) / "criteria.md").write_text(CP.edited(CP.criteria_text(p), [CC._edit_of(c) for c in cards]), encoding="utf-8")
    today = F.files_today(p)
    files = DF.load(BR.brief_dir(p))
    assert today["zones"] != master and CO.same_zone_list(Z.parse(today["zones"]), CO.project_zones(files))
    apt = COMPLY[0]
    b = PJ.apartment_brief(p, "S1", apt)
    plan = ED.start_plan(b)
    row = next(i for i, r in enumerate(plan["grid"]) if any(ch not in "#." for ch in r))
    col = next(i for i, ch in enumerate(plan["grid"][row]) if ch not in "#.")
    grid = list(plan["grid"])
    grid[row] = grid[row][:col] + "s" + grid[row][col + 1:]
    plan = dict(plan, grid=grid, legend=dict(plan["legend"], s="Storage room"))
    src = {"kind": "archive", "fit": "shape", "drawing": "d" * 64, "design": None, "sym": "id", "changed": False, "provenance": {}}
    cand = {"id": "with-storage:id", "plan": dict(plan, source=src), "source": src, "fit": "shape"}
    with C.fill_pool() as pool:
        jid, _accepted, _problems = F.place(p, "S1", "F9", {apt: {"complying": [cand]}}, {apt: cand["id"]}, C.files_of(p), C.zones_of(), pool)
    d = J.job_dir(p, jid)
    assert (d / "agent" / "zones.md").read_bytes().decode("utf-8") == today["zones"] and F.measured_as_today(p, jid, today)
    vals = json.loads((d / "result" / "plans" / apt / "A.values.json").read_text(encoding="utf-8"))
    assert not vals["parse_errors"] and vals["values"], vals["parse_errors"]


# ------------------------------------------------------------------------------------------------------- 7 ---

def test_reuse_of(env):
    p = env["p"]
    _, log = _fill(p, "empty")
    apt = "F1-02"
    by = {a["apartment"]: a for a in log["apartments"]}
    same = F.listed_designs(p, "S1", [apt])[apt]
    assert sorted(x for v in same.values() for x in v) == [f"J1/{apt}/{k}" for k in "ABC"]
    assert F.listed_walls(p, "S1", [apt])[apt] == set(same)
    today = F.files_today(p)
    plan = lambda k: json.loads(J.plan_path(p, f"J1/{apt}/{k}").read_text(encoding="utf-8"))   # noqa: E731
    cand = {"id": by[apt]["chosen"], "plan": plan("A")}
    a, b = f"J1/{apt}/A", f"J1/{apt}/B"
    take = lambda **kw: F.reuse_of(p, "S1", apt, kw.get("cand", cand), kw.get("same", same), kw.get("in_use", a),   # noqa: E731
                                   kw.get("rooms"), kw.get("today", today))
    assert take() == a, "the design in use has the chosen walls: it stays"
    assert take(in_use=b) == a and take(in_use=None) == a, "listed and not in use: it is taken"
    assert take(cand={"id": "x", "plan": plan("B")}) == b
    # two rows of one interior (written before this change): the one in use, else the newest
    two = {k: (v + ["J7/F1-02/A"] if a in v else v) for k, v in same.items()}
    assert take(same=two) == a
    # fall-backs: a new plan A is written
    assert take(rooms={"match": {apt: {"x": {}}}, "design": {apt: a}}) is None, "locked rooms"
    assert take(rooms={"match": {"F2-01": {"x": {}}}}) == a, "another apartment's locked rooms do not count"
    other = dict(today, design={k: v + "\n" for k, v in today["design"].items()})
    assert take(today=other) is None, "measured under other project files"
    assert take(today=dict(today, zones=(today["zones"] or "") + "x")) is None, "measured under another zone list"
    wall = next(x for x in ({"id": "w", "plan": _wall_after(plan("A"), n)} for n in range(1, WALLS + 1))
                if C.walls_key(x["plan"]) not in same)
    assert take(cand=wall) is None, "walls the apartment does not list"
    assert take(cand={"id": "x", "plan": None}) is None, "walls that cannot be read"
    rec = J.load_job(p, "J1")
    fill = rec.pop("fill")
    J.save_job(p, rec)
    assert take(in_use=b) is None, "not a fill's design: in use it would lock the apartment"
    assert take() == a, "but the design in use stays, whoever made it"
    J.save_job(p, dict(rec, fill=fill, subdivision="S9"))
    assert take() is None and take(in_use=None) is None, "a job outside the lineage cannot be accepted"


# ------------------------------------------------------------------------------------------------------- 8 ---

def test_placing_words():
    assert F.placing_words(41, 18) == "placing 41 apartment layouts into 18 apartment outlines"
    assert F.placing_words(1, 1) == "placing 1 apartment layout into 1 apartment outline"
    assert F.placing_words(5, 3, 15) == "placing 5 apartment layouts into 3 apartment outlines; 15 take a layout already listed"
    assert F.placing_words(2, 1, 1) == "placing 2 apartment layouts into 1 apartment outline; 1 takes a layout already listed"
    assert F.placing_words(0, 0, 18) == "no new apartment layout to place: 18 apartment outlines take a layout already listed"
    assert F.placing_words(0, 0, 1) == "no new apartment layout to place: 1 apartment outline takes a layout already listed"
    assert F.placing_words(0, 0, 0) == "no apartment layout to place"
    assert F.measured_words(5, 41) == "5 of 41 apartment layouts measured"
    assert F.measured_words(1, 1) == "1 of 1 apartment layout measured"
