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
2. `test_later_fills_do_not_offer_the_same_interiors_again`: a run with scope `empty` right after leaves the filled
   apartments out; two more runs with scope `unlocked` (the project's own designs among their candidates) each give
   the apartment its new plan A and no B or C: it keeps three interiors with distinct walls to choose from.
3. `test_more_of`: which candidates are offered beside the chosen one (the rule, without a project).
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
    assert placing[-1]["message"] == "7 of 7 interiors measured"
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

def test_later_fills_do_not_offer_the_same_interiors_again(env):
    p = env["p"]
    _fill(p, "empty")
    first = {apt: {_walls(p, r["id"]) for r in _listed(p, apt)} for apt in MANY}
    assert all(len(v) == 3 for v in first.values())
    # scope empty right after: an apartment with a design in use is not empty because of its options
    ins, outs = F.scope_of(p, "S1", "empty")
    assert not set(ins) & set(COMPLY) and outs == {apt: f"J1/{apt}/A" for apt in COMPLY}
    s, log = _fill(p, "empty")
    assert log["run"] == "F2" and log["filled"] == 0 and log["job"] is None and log["options"] == 0
    assert J.job_ids(p) == ["J1"]
    assert {apt: len(_listed(p, apt)) for apt in MANY} == {apt: 3 for apt in MANY}
    # scope unlocked, twice: each run has the project's designs among its candidates and gives a new plan A only
    for run, jid in (("F3", "J2"), ("F4", "J3")):
        s, log = _fill(p, "unlocked")
        assert log["run"] == run and log["job"] == jid and log["filled"] == 3
        by = {a["apartment"]: a for a in log["apartments"]}
        assert J.plan_letters(p, jid) == {apt: ["A"] for apt in COMPLY}, "no option is offered a second time"
        assert log["options"] == 3 and J.load_job(p, jid)["fill"]["options"] == {}
        for apt in MANY:
            assert [o["letter"] for o in by[apt]["options"]] == ["A"]
            assert any(c["id"].startswith("J1/") for c in by[apt]["candidates"]), "the project's designs are candidates"
            rows = _listed(p, apt)
            assert sum(1 for r in rows if r["accepted"]) == 1 and rows[0]["id"] == f"{jid}/{apt}/A" and rows[0]["accepted"]
            assert len(rows) == 3 + int(jid[1:]) - 1, "one more row per run (its plan A), as before"
            assert {_walls(p, r["id"]) for r in rows} == first[apt], "the same three interiors to choose from"
        assert F.designs_in_use(p, "S1") == {apt: f"{jid}/{apt}/A" for apt in COMPLY}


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
