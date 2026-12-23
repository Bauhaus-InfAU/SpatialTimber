"""G3: the layout generator as the fourth source of the Apartments step (`stc_studio.generator`, `layout_client`), on a
stand-in of the layout service (`studio_fakes/layout_standin.py`: recorded results of the layout session's sweep on the
test building) and a stand-in judge that reads the verdicts G2's "best" gave those recorded results:

    f0-161 (F1-01, 5r)  - - o o o    right room count from try 3, none complies
    f0-162 (F1-02, 2r)  - C - C o    complies at tries 2 and 4
    f2-310 (F3-03, 2r)  - - - o -    right room count only at try 4

(`-` no plan of the right room count, `o` right room count, `C` complies). The real judge on these samples is the
integration test's (`tests/integration/test_g3_generator_fill.py`).
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import pytest

from stc_studio import candidates as C
from stc_studio import edits as ED
from stc_studio import fill_search as FS
from stc_studio import generator as GE
from stc_studio import layout_client as LC
from stc_studio import pipeline as PL

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "integration" / "studio_fakes"))
import layout_standin as LS   # noqa: E402

PROJECT = Path(__file__).resolve().parents[1] / "fixtures" / "test_building" / "project"
UNIT = {"F1-01": "f0-161", "F1-02": "f0-162", "F3-03": "f2-310"}
PATTERN = {"f0-161": "--ooo", "f0-162": "-C-Co", "f2-310": "---o-"}
# a rank per recorded try (lower is better), so the best of the right room count is known: F1-01's try 4 is its best
RANK = {("f0-161", 2): [1, 9.0, 3], ("f0-161", 3): [1, 4.0, 1], ("f0-161", 4): [1, 6.0, 2],
        ("f0-162", 1): [0, 0.0, 0], ("f0-162", 3): [0, 0.0, 0], ("f0-162", 4): [1, 3.0, 1], ("f2-310", 3): [1, 12.0, 2]}
WHICH = {r["labels64"]: (r["key"], i) for key in UNIT.values()
         for i, r in enumerate(x for x in LS.recorded() if x["key"] == key)}


def fake_judge(brief, result, files, zones, lim):
    """The verdict of `PATTERN` for a recorded result (known by its labels), on the brief's start plan."""
    key, i = WHICH[result["labels64"]]
    ch = PATTERN[key][i]
    from stc.floorplan import generated as GN
    plan = dict(ED.start_plan(brief), source=GN.source_block(result), adapted_from=None)
    if ch == "-":
        return {"seed": str(result["seed"]), "ok": False, "why": "1 bedrooms where 4", "complies": False, "plan_rules": None,
                "failing": [], "broken": [], "score": None, "rank": None, "repair_mode": None, "plan": None, "seconds": {}}
    rank = RANK[(key, i)]
    broken = [] if ch == "C" else ["min-room-area", "window-habitable"][: rank[2] or 1]
    return {"seed": str(result["seed"]), "ok": True, "why": None, "complies": ch == "C", "plan_rules": "passed",
            "failing": broken, "broken": broken, "score": rank[1], "rank": rank, "repair_mode": "strict", "plan": plan,
            "seconds": {"convert": 0.01, "repair": 0.0, "judge": 0.0, "furnisher": 0.0}}


@pytest.fixture
def proj(tmp_path):
    d = tmp_path / "p"
    shutil.copytree(PROJECT, d)
    return d


@pytest.fixture
def standin(monkeypatch):
    with LS.Standin() as s:
        monkeypatch.setenv(LC.URL_ENV, s.url)
        yield s


def cands_of(p, have=()):
    """Every apartment of the test building with no candidate, except `have` (one stand-in candidate each)."""
    out = {}
    um = C.units_of(p, "S1")
    for a in C._pj().apartments(p, "S1"):
        apt = a["id"]
        out[apt] = {"apartment": apt, "unit": um[apt]["unit"], "complying": [{"id": f"x:{apt}"}] if apt in have else [],
                    "failing": {}, "not_checked": 0, "fitting": 0}
    return out


def sset(tries=5, collect=1, on=True):
    st = PL.check({"apartments": {"sources": ["archive", "stretched", "project"] + (["generated"] if on else []),
                                  "generator": {"tries": tries, "collect": collect}}})
    return FS.settings(None, {"pipeline": st})


def run(p, ins, cands, s, **kw):
    files, zones = C.files_of(p), C.zones_of()
    return GE.step(p, "S1", ins, cands, files, zones, s, judge=kw.pop("judge", fake_judge), **kw)


# ------------------------------------------------------------------------------------------------ settings --

def test_off_by_default_and_the_settings_checked(proj, standin):
    d = PL.defaults()["apartments"]
    assert "generated" not in d["sources"] and d["generator"] == {"tries": 5, "collect": 1}
    assert "generated" in PL.SOURCES
    assert PL.check({"apartments": {"generator": {"tries": 20}}})["apartments"]["generator"] == {"tries": 20, "collect": 1}
    for bad in ({"tries": 0}, {"tries": 51}, {"collect": 0}, {"collect": 2.5}, {"other": 1}, [5]):
        with pytest.raises(PL.PipelineError):
            PL.check({"apartments": {"generator": bad}})
    # an older file's "stretched" switch stays the three sources it always meant
    assert PL.check({"apartments": {"source": "stretched"}})["apartments"]["sources"] == ["archive", "stretched", "project"]
    # a run with the project's settings (none written: the defaults) never calls the service
    ins = list(UNIT)
    c = cands_of(proj)
    out = run(proj, ins, c, FS.settings(proj, {}))
    assert out["ran"] is False and "not among the sources" in out["why"]
    assert standin.prepares == [] and standin.submits == [] and all(not x["complying"] and "generated" not in x for x in c.values())


# --------------------------------------------------------------------------------------- what is asked --

def test_only_the_missing_apartments_are_asked_in_one_interleaved_job(proj, standin):
    c = cands_of(proj, have=[a for a in cands_of(proj) if a != "F1-02" and a != "F3-03"])
    out = run(proj, list(c), c, sset())
    assert out["ran"] is True and out["apartments"] == 2
    assert [x["units"] for x in standin.prepares] == [["f0-162", "f2-310"]]
    assert len(standin.submits) == 1
    sub = standin.submits[0]
    assert sub["interleave"] is True and sub["client"] == "studio" and "export" in sub["input"]
    assert sorted(a["key"] for a in sub["apartments"]) == ["f0-162", "f2-310"]
    assert all(a["samples"] == 5 and len(a["seeds"]) == 5 and len(set(a["seeds"])) == 5 for a in sub["apartments"])
    assert all(x["complying"] == [{"id": f"x:{a}"}] for a, x in c.items() if a not in ("F1-02", "F3-03"))


# ----------------------------------------------------------------------------------- stop and choose --

def test_an_apartment_stops_at_its_first_complying_layout(proj, standin):
    c = cands_of(proj)
    run(proj, ["F1-02"], c, sset(tries=5, collect=1))
    g = c["F1-02"]["generated"]
    assert g["received"] == 2 and g["complying"] == 1 and g["right_count"] == 1
    assert any(k == "f0-162" for _j, k in standin.stops)
    cand, = c["F1-02"]["complying"]
    assert cand["fit"] == "generated" and cand["complies"] is True and cand["broken"] == []
    src = cand["source"]
    assert src["kind"] == "generated" and src["seed"] == g["chosen"][0]["seed"] and src["checkpoint_sha256"] == LS.CHECKPOINT
    assert src["input_sha256"] == g["input_sha256"] and src["repair_mode"] == "strict" and src["complies"] is True
    assert cand["id"].startswith("gen:") and cand["cells"] and cand["walls"] is not None
    # two to collect: on to the second complying one (try 4), both kept as candidates (on a project without kept layouts)
    shutil.rmtree(proj / GE.KEPT_DIR)
    c2 = cands_of(proj)
    run(proj, ["F1-02"], c2, sset(tries=5, collect=2))
    assert c2["F1-02"]["generated"]["received"] == 4 and len(c2["F1-02"]["complying"]) == 2


def test_the_best_of_n_is_taken_when_none_complies(proj, standin):
    c = cands_of(proj)
    run(proj, ["F1-01"], c, sset(tries=5))
    g = c["F1-01"]["generated"]
    assert g["received"] == 5 and g["complying"] == 0 and g["right_count"] == 3
    cand, = c["F1-01"]["complying"]
    assert cand["complies"] is False and cand["broken"] == ["min-room-area"]
    assert g["chosen"][0]["try"] == 4          # the lowest rank of tries 3, 4, 5
    assert all(k is None or k != "f0-161" for _j, k in standin.stops)       # ran to its tries, nothing to stop


def test_nothing_of_the_right_room_count_leaves_the_apartment_empty_with_the_reason(proj, standin):
    c = cands_of(proj)
    run(proj, ["F3-03"], c, sset(tries=3))
    assert c["F3-03"]["complying"] == []
    assert c["F3-03"]["generated"]["why"] == "the layout generator gave no layout with the right rooms in 3 tries"


def test_progress_words(proj, standin):
    said = []
    run(proj, ["F1-01", "F3-03"], cands_of(proj), sset(tries=5), say=lambda **kw: said.append(kw.get("message")))
    assert "Layout generator: 2 apartments, try 1 of 5" in said
    assert "Layout generator: 2 apartments, try 3 of 5" in said
    assert said[-1].startswith("Layout generator: ")


# ------------------------------------------------------------------------------------ the service down --

def test_the_service_down_is_said_and_the_run_goes_on(proj, monkeypatch):
    monkeypatch.setenv(LC.URL_ENV, LS.dead_url())
    c = cands_of(proj)
    out = run(proj, ["F1-01", "F1-02"], c, sset())
    assert out["ran"] is False and "does not answer" in out["why"] and "went on without it" in out["why"]
    assert out["warnings"] and "2 apartments without an interior stay empty" in out["warnings"][0]
    assert c["F1-01"]["complying"] == [] and "does not answer" in c["F1-01"]["generated"]["why"]


def test_a_failed_model_and_a_failed_job_are_said(proj, monkeypatch):
    with LS.Standin(model="failed") as s:
        monkeypatch.setenv(LC.URL_ENV, s.url)
        out = run(proj, ["F1-02"], cands_of(proj), sset())
        assert out["ran"] is False and "model failed" in out["why"] and s.submits == []
    with LS.Standin(fail_job=True) as s:
        monkeypatch.setenv(LC.URL_ENV, s.url)
        c = cands_of(proj)
        out = run(proj, ["F1-02"], c, sset())
        assert any("the layout generator failed: test: the job failed" in w for w in out["warnings"])
        assert c["F1-02"]["complying"] == [] and "failed" in c["F1-02"]["generated"]["why"]


def test_a_silent_job_is_given_up_and_stopped(proj, monkeypatch):
    monkeypatch.setattr(GE, "LOAD_WAIT_S", 0.3)
    monkeypatch.setattr(GE, "POLL_WAIT_S", 0)
    with LS.Standin(hang=True) as s:
        monkeypatch.setenv(LC.URL_ENV, s.url)
        out = run(proj, ["F1-02"], cands_of(proj), sset())
    assert any("gave no layout for 0 s" in w for w in out["warnings"])
    assert (s.submits and s.stops == [("j-1", None)])


def test_stop_keeps_what_came(proj, standin):
    c = cands_of(proj)

    def stop_after_three():
        return standin.reads >= 3
    out = run(proj, ["F1-01", "F1-02"], c, sset(tries=5), should_stop=stop_after_three)
    assert ("j-1", None) in standin.stops
    assert any("stopped" in w for w in out["warnings"])
    assert c["F1-01"]["generated"]["received"] + c["F1-02"]["generated"]["received"] == 3


# ---------------------------------------------------------------------------------- nothing generated twice --

def test_kept_layouts_are_judged_first_and_their_seeds_never_asked_again(proj, standin):
    c = cands_of(proj)
    run(proj, ["F1-01"], c, sset(tries=3))
    first = [str(x) for x in standin.submits[0]["apartments"][0]["seeds"]]
    sha = c["F1-01"]["generated"]["input_sha256"]
    kept = GE.read_kept(proj, sha)
    assert [r["seed"] for r in kept] == first and GE.kept_path(proj, sha).is_file()
    # a rerun: the three kept are judged again without the GPU, then new seeds only
    c2 = cands_of(proj)
    run(proj, ["F1-01"], c2, sset(tries=2))
    g = c2["F1-01"]["generated"]
    assert g["kept"] == 3 and g["received"] == 2
    again = [str(x) for x in standin.submits[1]["apartments"][0]["seeds"]]
    assert not set(again) & set(first)
    # an apartment whose kept layouts already hold enough complying ones asks for nothing
    c3 = cands_of(proj)
    run(proj, ["F1-02"], c3, sset(tries=5))
    n = len(standin.submits)
    c4 = cands_of(proj)
    run(proj, ["F1-02"], c4, sset(tries=5))
    assert len(standin.submits) == n and c4["F1-02"]["generated"]["kept"] == 2 and c4["F1-02"]["complying"][0]["complies"]


def test_an_unknown_unit_keeps_the_engines_reason(proj, standin):
    c = cands_of(proj)
    run(proj, ["F2-02"], c, sset())
    assert c["F2-02"]["complying"] == [] and "cannot take this outline: test: no recorded results" in c["F2-02"]["generated"]["why"]
    assert standin.submits == []


def test_a_group_shares_what_its_first_apartment_got(proj, standin, monkeypatch):
    monkeypatch.setattr(C, "groups_of", lambda p, sid, apts: {"g": ["F1-02", "F2-02"]} if "F1-02" in apts else {})
    c = cands_of(proj)
    run(proj, ["F1-02", "F2-02"], c, sset())
    assert [x["units"] for x in standin.prepares] == [["f0-162"]]
    a, b = c["F1-02"], c["F2-02"]
    assert a["complying"][0]["id"] == b["complying"][0]["id"] and b["generated"]["shared_with"] == "F1-02"
    assert b["complying"][0]["plan"]["shape_id"] == C._pj().apartment_brief(proj, "S1", "F2-02")["id"]


# --------------------------------------------------------------------------------------------- the client --

def test_the_client_says_down_and_makes_no_second_call(monkeypatch):
    monkeypatch.setenv(LC.URL_ENV, LS.dead_url())
    assert LC.health() is None
    with pytest.raises(LC.LayoutError) as e:
        LC.submit({"export": {}}, [{"key": "x", "samples": 1}])
    assert e.value.down is True


def test_the_tests_never_reach_the_real_service():
    import os
    assert os.environ.get(LC.URL_ENV) != LC.DEFAULT_URL and os.environ.get(LC.URL_ENV)


def test_the_judge_on_one_recorded_sample(proj):
    """The real judge (G2's best) on F1-02's second recorded try: it complies, measured with the Furnisher."""
    r = [x for x in LS.recorded() if x["key"] == "f0-162"][1]
    brief = C._pj().apartment_brief(proj, "S1", "F1-02")
    files = C.files_of(proj)
    t = GE.judge_try(brief, r, files, C.zones_of(), GE._limits(files))
    assert t["ok"] and t["complies"] and t["plan_rules"] == "passed" and t["repair_mode"] in ("none", "strict", "bold")
    assert t["plan"]["source"]["kind"] == "generated" and json.dumps(t["plan"])


def test_the_judge_lives_in_stc_and_judges_the_same(proj):
    """2026-12-13 (no app imports another app's code): the judge is `stc.floorplan.generated_judge.judge_try`, the
    studio's `judge_try` runs it with the fill's cache and furniture set; both give the same verdict, plan and rank on a
    recorded sample, and the names the studio's code and the review tool use are the same objects."""
    from stc.floorplan import generated_judge as GJ
    r = [x for x in LS.recorded() if x["key"] == "f0-162"][1]
    brief = C._pj().apartment_brief(proj, "S1", "F1-02")
    files = C.files_of(proj)
    a = GE.judge_try(brief, r, files, C.zones_of(), GE._limits(files))
    b = GJ.judge_try(brief, r, files, C.zones_of(), GE._limits(files))
    drop = ("seconds",)
    assert {k: v for k, v in a.items() if k not in drop} == {k: v for k, v in b.items() if k not in drop}
    assert GE.ALL_OPS is GJ.ALL_OPS and GE.TIDY_OPS is GJ.TIDY_OPS and GE.BEST_OF is GJ.BEST_OF and GE.ways is GJ.ways
    assert GJ.failing_keys({"outcome": "rejected", "failed": [{"id": "a"}, {"id": "a"}], "valid": False}) == ["a", "not valid"]
    assert GJ.failing_keys({"outcome": "unreadable"}) == ["unreadable"] == C._failing_keys({"outcome": "unreadable"})


def test_the_input_does_not_hang_on_the_time_of_the_export():
    """A layout kept for an apartment is found again when the same floor plan is made anew."""
    a = {"format": "x", "exportedAt": "2026-12-23T09:31:00.071Z", "units": [1]}
    b = dict(a, exportedAt="2026-12-24T10:00:00.000Z")
    assert GE.input_of(a) == GE.input_of(b) and GE.input_of(a)["export"]["units"] == [1]
    assert a["exportedAt"] == "2026-12-23T09:31:00.071Z"
    assert GE.input_of(dict(a, units=[2])) != GE.input_of(a)


def test_the_last_resort_asks_again_for_what_is_still_missing(monkeypatch):
    calls = []
    cands = {f"A{i}": {"complying": []} for i in range(8)}

    def step(p, sid, ins, cs, files, zones, sset, **kw):
        calls.append((sset["sources"], sset["generator"], kw["share"], len(GE.missing(ins, cs))))
        for x in GE.missing(ins, cs)[:-1]:
            cs[x]["complying"] = [{"id": x}]
        return {"ran": True, "asked": 4, "received": 4, "warnings": [], "seconds": {"gpu": 1.0}}
    monkeypatch.setattr(GE, "step", step)
    out = GE.last_resort(None, "S1", list(cands), cands, None, None, {"sources": ["archive"], "generator": {"tries": 5, "collect": 3}})
    assert calls == [(["generated"], {"tries": 5, "collect": 1}, GE.LAST_SAMPLES, n) for n in (8, 1, 1)]
    assert out["last_resort"] is True and out["asked"] == 12 and out["seconds"]["gpu"] == 3.0
    calls.clear()
    monkeypatch.setattr(GE, "step", lambda *a, **kw: calls.append(1) or {"ran": True, "asked": 0, "received": 0, "seconds": {}})
    GE.last_resort(None, "S1", list(cands), cands, None, None, None)      # the service can take none of them: asked once
    assert calls == [1]


def off_grid():
    """An L of 6 x 4 cells mirrored in x, its inner wall at 2.4 cells where the studio's brief has 2 (made up)."""
    G = 0.625
    ring = [(0, 0), (6, 0), (6, 2.4), (4, 2.4), (4, 4), (0, 4)]
    w = lambda x, y: {"x": -(x * G + 1.0), "y": y * G}   # noqa: E731
    unit = {"id": "u1", "rings": [[w(x, y) for x, y in ring]], "entrance": {"a": w(4.4, 2.4), "b": w(5.6, 2.4)}}
    brief = {"outline": {"rows": ["....##", "....##", "......", "......"]},
             "extra": {"canonical_frame": {"value": {"sx": -1, "sy": 1, "ox": 1.0, "oy": 0}}}}
    return unit, brief, w


def same(a, b):
    return all(abs(a[k] - b[k]) < 1e-6 for k in "xy")


def test_an_outline_beside_the_grid_is_given_as_the_studio_draws_it():
    unit, brief, w = off_grid()
    out = GE.on_grid(unit, brief)
    assert all(same(q, w(*p)) for q, p in zip(out["rings"][0], [(0, 0), (6, 0), (6, 2), (4, 2), (4, 4), (0, 4)]))
    assert same(out["entrance"]["a"], w(4.4, 2)) and same(out["entrance"]["b"], w(5.6, 2))      # on the moved wall
    assert unit["rings"][0][2] == w(6, 2.4)                                                        # the export itself is not changed
    assert GE.on_grid(out, brief) is out                                                            # on the grid: as it is
    # never another shape than the brief's, and nothing without a brief
    assert GE.on_grid(unit, dict(brief, outline={"rows": ["....##", "......", "......", "......"]})) is unit
    assert GE.on_grid(unit, None) is unit
    ex = {"exportedAt": "x", "options": [{"index": 0, "floors": [{"floor": 0, "units": [unit, {"id": "u2", "rings": []}]}]}]}
    got = GE.input_of(ex, {"u1": brief})["export"]["options"][0]["floors"][0]["units"]
    assert got[0] == out and got[1] == {"id": "u2", "rings": []}
