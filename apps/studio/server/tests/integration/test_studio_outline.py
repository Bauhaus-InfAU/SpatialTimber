"""The outline tier of the fill (T022, H255): an apartment that the shape tier leaves with fewer than
`candidates.ENOUGH_SHAPE` complying candidates also gets the placements of the outline tier (the same outline in another
arrangement), each judged in full on the apartment; the structure engine chooses among both tiers.

The set-up is the fill tests' (`studio_fakes/fill_fixture.py`: a project from option 0 of the T2-core test building's export,
placements made here, facts and judge of the test's rule, the stand-in engine or its double). Here the placements of the
outline tier (`fit: outline`) are made for F1-01 (one complying plan of the shape tier): plans with a Bedroom column,
one of which the judge fails, one with the walls of the shape tier's plan.

1. `test_one_shape_candidate_gets_its_complying_outline_ones`: F1-01 reaches three candidates, two of them of the
   outline tier, marked as such in the request's apartment, the run log (`candidates`, `chosen_fit`, `outline`); in the
   same fill the plan the judge fails is in no request and counted under the outline tier's `failing`, and the one with
   the shape tier's walls counts once (one fill for both: a fill measures its chosen plans for real).
2. `test_three_shape_candidates_are_not_searched_wider`: an apartment with three complying shape-tier candidates is
   never asked for the outline tier; the run log says `ran: False`.
3. `test_a_second_fill_reads_the_store_and_measures_nothing`: the outline tier's facts are stored by the first fill
   and read by the second, which measures nothing.
4. `test_the_outline_order_and_its_limit`: those of interiors that comply on their own shape first, at most
   `OUTLINE_MAX` judged, the rest counted under `beyond`.
5. `test_rejected_plans_are_kept_for_the_home`: plans the plan rules reject (measured without the furniture program,
   which the store refuses) are kept for the home too, so the equal apartment of another project measures nothing.
6. `test_placement_lists_are_kept_for_the_home`: a placement list of either tier is kept for the home too (same key:
   the brief, the project's designs by content, the archive's state, the tier, the reuse code, the filter), so the
   equal apartment of another project reads it without placing; other designs or another tier place again.
"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import candidates as C
from stc_studio import edits as ED
from stc_studio import project as PJ

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import fill_fixture as FX   # noqa: E402
import jobs_project as JP   # noqa: E402
from fill_fixture import ok, request_of, wait_fill, wait_structure   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
WIDE_APT = "F1-01"


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)
    yield


@pytest.fixture
def env(tmp_path, monkeypatch):
    yield FX.setup(tmp_path, monkeypatch)


def _column_plans(brief: dict) -> list[dict]:
    """The apartment's one-room plan with one column of Bedroom at a time (each with other walls)."""
    one = dict(ED.start_plan(brief), variant=None, concept=None)
    cols = sorted({i for r in one["grid"] for i, c in enumerate(r) if c != "#"})
    out = []
    for i in cols[1:-1]:
        grid = ["".join("b" if (j == i and c != "#") else c for j, c in enumerate(r)) for r in one["grid"]]
        out.append(dict(one, legend=dict(one["legend"], b="Bedroom"), grid=grid))
    return out


def _entry(name: str, plan: dict, fit: str) -> dict:
    src = {"kind": "archive", "fit": fit, "drawing": name, "pl_id": None, "design": None, "subdivision": None, "sym": "id",
           "changed": False, "provenance": {}, "entrance": "test"}
    return {"id": f"{name}:id", "plan": dict(plan, source=src, adapted_from=f"archive:{name}:id"), "source": src, "fit": fit,
            "design": {"kind": "archive", "id": name}}


def _outline_entries(brief: dict) -> list[dict]:
    """F1-01's outline tier: two plans that comply, one the judge fails (`bad`), one with the walls of the shape tier's
    one-room plan (`same`)."""
    cols = _column_plans(brief)
    one = dict(ED.start_plan(brief), variant=None, concept=None)
    return [_entry("oA", cols[0], "outline"), _entry("obad", cols[1], "outline"), _entry("osame", one, "outline"),
            _entry("oB", cols[2], "outline")]


def _judge(facts, files):
    """The fixture's rule; an outline-tier plan complies unless its drawing is `obad`."""
    src = (facts.get("plan") or {}).get("source") or {}
    if src.get("fit") == "outline":
        if src.get("drawing") == "obad":
            return {"outcome": "fails", "valid": True, "target": True, "failed": [{"id": "door-width", "why": "test"}]}
        return {"outcome": "complies", "valid": True, "target": True, "failed": []}
    return FX.fake_judge(facts, files)


def _wide(monkeypatch, shape=FX.placements, asked=None):
    """placements_of of the test: the shape tier as `shape` gives it, the outline tier the shape tier's placements (reuse
    gives them too) and F1-01's outline entries; every call recorded in `asked` as (apartment, fit)."""
    def pls(p, brief, **kw):
        apt = brief["id"].split("-", 1)[1]
        fit = kw.get("fit") or C.FIT
        if asked is not None:
            asked.append((apt, fit))
        base = shape(p, brief, **kw)
        if fit == C.FIT:
            return base
        return base + (_outline_entries(brief) if apt == WIDE_APT else [])
    monkeypatch.setattr(C, "placements_of", pls)
    monkeypatch.setattr(C, "judge_facts", _judge)


def _fill(p, scope="empty", wait=False) -> dict:
    ok("fill_start", {"folder": str(p), "subdivision": "S1", "scope": scope})
    s = wait_fill(p)
    assert s["state"] == "done", s
    log = ok("fill_read", {"folder": str(p), "subdivision": "S1"})
    if wait and log.get("structure"):
        assert wait_structure(p)["state"] == "done"            # the structure run that follows a fill ends first
    return {a["apartment"]: a for a in log["apartments"]}


def test_one_shape_candidate_gets_its_complying_outline_ones(env, monkeypatch):
    p = env["p"]
    _wide(monkeypatch)
    by = _fill(p)
    a = by[WIDE_APT]
    assert a["fitting"] == 2                                           # the shape tier's placements, as before
    assert a["complying"] == 3
    assert a["candidates"] == [{"id": "dF1-011:id", "fit": "shape"}, {"id": "oA:id", "fit": "outline"}, {"id": "oB:id", "fit": "outline"}]
    o = a["outline"]
    assert o["ran"] is True and o["searched"] == 4 and o["judged"] == 4 and o["complying"] == 2 and o["beyond"] == 0
    assert isinstance(o["seconds"], (int, float))
    assert a["chosen"] and a["chosen_fit"] == {"dF1-011:id": "shape", "oA:id": "outline", "oB:id": "outline"}[a["chosen"]]
    units = {u["apartment"]: u for u in request_of(p)["units"]}
    assert [c["id"] for c in units[WIDE_APT]["candidates"]] == ["dF1-011:id", "oA:id", "oB:id"]
    assert set(units[WIDE_APT]["candidates"][0]) == {"id", "types", "cells", "walls"}     # the request's form is unchanged
    # 2. (the same fill) the plan the judge fails is no candidate; the one with the shape tier's walls counts once
    ids = [c["id"] for c in a["candidates"]]
    assert "obad:id" not in ids and "osame:id" not in ids              # failed; complies with walls already there
    assert a["outline"]["failing"] == {"door-width": 1}
    assert [(f["id"], f["count"]) for f in a["failing"]] == [("min-room-width", 1)]   # the shape tier's failures stay its own
    assert all(c["id"] != "obad:id" for u in request_of(p)["units"] for c in u["candidates"])


def test_three_shape_candidates_are_not_searched_wider(env, monkeypatch):
    p = env["p"]

    def shape3(p_, brief, **kw):
        apt = brief["id"].split("-", 1)[1]
        out = FX.placements(p_, brief, **kw)
        if apt == "F1-02":                                           # a third plan of the shape tier that complies
            out = out + [_entry("dF1-02c", _column_plans(brief)[2], "shape")]
        return out
    asked = []
    _wide(monkeypatch, shape=shape3, asked=asked)
    by = _fill(p)
    assert by["F1-02"]["complying"] == 3 and by["F1-02"]["outline"] == {
        "ran": False, "why": "3 complying interiors of the same shape",
        "why_code": {"text": "3 complying interiors of the same shape", "code": "fill.outline.enough", "params": {"n": 3}}}
    assert ("F1-02", C.WIDE) not in asked and ("F1-02", C.FIT) in asked
    assert (WIDE_APT, C.WIDE) in asked and by[WIDE_APT]["outline"]["ran"] is True    # one candidate: searched wider


def test_a_second_fill_reads_the_store_and_measures_nothing(env, monkeypatch):
    p = env["p"]
    _wide(monkeypatch)
    calls = []
    monkeypatch.setattr(C, "_wfacts", lambda job: (calls.append(job[0]["id"]), FX.fake_facts(job))[1])
    first = _fill(p, "unlocked", wait=True)
    f1 = first[WIDE_APT]["outline"]["facts"]
    assert f1["store"] + f1["miss"] == 4 and f1["miss"] >= 3 and f1["measured_full"] == f1["stored"] == f1["miss"]
    calls.clear()
    second = _fill(p, "unlocked")
    assert calls == []                                               # nothing measured, shape tier nor outline tier
    f2 = second[WIDE_APT]["outline"]["facts"]
    assert f2["store"] == 4 and f2["miss"] == 0 and f2["measured_full"] == 0 and f2["measured_unfurnished"] == 0
    assert second[WIDE_APT]["candidates"] == first[WIDE_APT]["candidates"]


def test_the_outline_order_and_its_limit(env, monkeypatch):
    p = env["p"]
    brief = PJ.apartment_brief(p, "S1", "F1-02")
    plans = _column_plans(brief)
    n = C.OUTLINE_MAX + 6
    wide = [_entry(f"o{k:02d}", plans[k % len(plans)], "outline") for k in range(n)]
    own = {"interiors": {"o29": {"outcome": "complies"}, "o28": {"outcome": "fails"}, "o00": {"outcome": "fails"},
                         "o27": {"outcome": "not_checked"}}}
    order = [x["id"].split(":")[0] for x in C.outline_order(C.outline_only(wide), own)]
    assert order[0] == "o29" and order[-2:] == ["o00", "o28"] and order.index("o27") < order.index("o00")
    assert C.outline_only(wide + [_entry("s1", plans[0], "shape")], ["o01:id"]) == [x for x in wide if x["id"] != "o01:id"]
    judged = []

    def jf(facts, files):
        judged.append(facts["plan"]["source"]["drawing"])
        return {"outcome": "fails", "valid": True, "target": True, "failed": [{"id": "door-width", "why": "test"}]}
    monkeypatch.setattr(C, "judge_facts", jf)
    res = {"complying": [], "facts": {}}
    C.widen(p, "S1", "F1-02", res, placements=wide, files=C.files_of(p), zones=C.zones_of(), own=own)
    assert len(judged) == C.OUTLINE_MAX == 24 and judged[0] == "o29" and "o28" not in judged and "o00" not in judged
    assert res["outline"]["judged"] == 24 and res["outline"]["beyond"] == 6 and res["outline"]["searched"] == n
    assert res["complying"] == []


def test_rejected_plans_are_kept_for_the_home(env, monkeypatch, tmp_path):
    p = env["p"]
    q = JP.make_project(tmp_path / "q", JP.t2core())                  # another project with the same apartments and files
    FX.write_export(q)
    measured = []

    def wf(job):
        measured.append(1)
        f, err = FX.fake_facts(job)
        return dict(f, furnished=False), err
    monkeypatch.setattr(C, "_wfacts", wf)
    monkeypatch.setattr(C, "plan_verdict", lambda facts, files: {"outcome": "rejected", "valid": False,
                                                                 "failed": [{"id": "min-room-width", "why": "test"}]})
    wide = [_entry(f"o{k}", pl, "outline") for k, pl in enumerate(_column_plans(PJ.apartment_brief(p, "S1", "F1-02"))[:3])]
    r1 = C.widen(p, "S1", "F1-02", {"complying": []}, placements=wide, files=C.files_of(p), zones=C.zones_of())
    assert len(measured) == 3 and r1["outline"]["facts"]["measured_unfurnished"] == 3 and r1["outline"]["failing"] == {"min-room-width": 3, "not valid": 3}
    assert FX.store_rows(env["store"]) == 0                         # never in the store
    assert len(list(C.home_facts_dir().glob("*.json"))) == 3
    measured.clear()
    r2 = C.widen(q, "S1", "F1-02", {"complying": []}, placements=wide, files=C.files_of(q), zones=C.zones_of())
    assert measured == [] and r2["outline"]["facts"]["home_unfurnished"] == 3 and r2["outline"]["failing"] == r1["outline"]["failing"]


def test_placement_lists_are_kept_for_the_home(env, monkeypatch, tmp_path):
    from stc_studio import reuse as SR
    p = env["p"]
    q = JP.make_project(tmp_path / "q", JP.t2core())
    monkeypatch.setattr(C, "placements_of", FX.REAL_PLACEMENTS_OF)
    calls = []

    class Eng:
        @staticmethod
        def placements(brief, **kw):
            calls.append((brief["id"], kw["conditions"]["fit"]))
            return FX.placements(p, brief)
    monkeypatch.setattr(SR, "engine", lambda: Eng)
    b = PJ.apartment_brief(p, "S1", "F1-02")
    assert PJ.apartment_brief(q, "S1", "F1-02") == b
    for fit in (C.FIT, C.WIDE):
        a1 = C.placements_of(p, b, project_designs=[], state="s1", fit=fit)
        a2 = C.placements_of(q, b, project_designs=[], state="s1", fit=fit)     # another project: read, not placed
        assert a1 == a2
    assert calls == [("S1-F1-02", "shape"), ("S1-F1-02", "outline")]
    assert len(list((C.home_placements_dir() ).glob("*.json"))) == 2
    other = [{"id": "J1/F1-02/A", "plan": {"grid": ["a"]}, "brief": {"id": "x"}, "accepted": True}]
    C.placements_of(q, b, project_designs=other, state="s1")                   # other designs: placed again
    C.placements_of(q, b, project_designs=[], state="s2")                      # another archive state: placed again
    assert len(calls) == 4
