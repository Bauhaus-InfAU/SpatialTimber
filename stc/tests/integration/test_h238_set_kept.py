"""H238: no code path that runs inside a caller's process leaves the process's furniture set changed. Before H238 the inline
path of `compliance.build_facts` (and of `facts_ahead.build_ahead`, and the steps of the shape study) called
`FS.set_process(fset)` and never took it back, so after a facts build a test process (or a server) stayed switched to
`furnisher-8130eaf` and could no longer measure under an archive-family rule set (the T022 session's check C19:
`test_zones.py::test_plans_without_zones_are_unchanged` and `test_furniture_sets.py::test_the_pinned_set_is_todays_engine_and_pins`
red after `test_h209_compliance.py` in one process). A pool worker's initializer may still switch its own process."""
from __future__ import annotations

import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from stc import config
from stc.evals.measures import furn as FN
from stc.evals.measures import furnsets as FS
from stc.floorplan import compliance as CO
from stc.floorplan import designfiles as DF
from stc.floorplan import facts_ahead as FA
from stc.floorplan import tools as TL

HOME = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
ROOT = Path(__file__).resolve().parents[2]
SET = "furnisher-8130eaf"
# an archive interior that complies (test_h209_compliance.py: COMPLIES)
COMPLIES = "5f809e43a112a05101ac8a10d91a71201b07f55655e59c60305031b590c3e30d"


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    """A process nobody switched (no switch, no environment variable, no context), as a fresh test or server process."""
    try:
        FN.engine()
    except Exception as e:  # noqa: BLE001
        pytest.skip(f"no pinned Furnisher on this machine: {e}")
    monkeypatch.delenv(FS.ENV, raising=False)
    monkeypatch.setattr(FS, "_process", [None])
    assert FS.current() is None


def _state():
    return FS.current(), FS.engine()


def _same(before):
    cur, eng = _state()
    assert cur == before[0], f"the furniture set of the process changed: {before[0]!r} -> {cur!r}"
    assert eng is before[1], "FS.engine() is no longer the engine of before (the process was switched)"


def _one_row():
    rows = CO.archive_interiors(HOME, [COMPLIES])
    assert [r["id"] for r in rows] == [COMPLIES] and not rows[0].get("left_out")
    return rows


# ------------------------------------------------------------------------------------------ build_facts inline ---

def test_an_inline_facts_build_leaves_the_set_as_it_was_and_measures_under_its_set(tmp_path, monkeypatch):
    before = _state()
    seen = []
    orig = CO.facts_of

    def spy(*a, **k):
        seen.append(FS.current())
        return orig(*a, **k)
    monkeypatch.setattr(CO, "facts_of", spy)
    r = CO.build_facts(DF.load(DF.master_dir()), home=HOME, hashes=[COMPLIES], cache=tmp_path / "facts.sqlite", furniture_set=SET,
                       procs=1, progress=lambda s: None)
    assert r["measured"] == 1 and not r["failed"] and r["furniture_set"] == SET
    assert seen == [SET]                    # inside the build the set is the build's
    _same(before)


def test_an_inline_facts_build_leaves_the_set_when_a_measurement_fails(tmp_path, monkeypatch):
    before = _state()
    rows = _one_row()
    monkeypatch.setattr(CO, "interiors", lambda *a, **k: (rows, {"archive_state": "x", "list": "test"}))

    def boom(*a, **k):
        raise RuntimeError("a measurement that raises")
    monkeypatch.setattr(CO, "facts_of", boom)
    r = CO.build_facts({}, home=HOME, cache=tmp_path / "facts.sqlite", furniture_set=SET, procs=1, progress=lambda s: None)
    assert r["measured"] == 0 and len(r["failed"]) == 1 and "a measurement that raises" in r["failed"][0]["error"]
    _same(before)


def test_an_inline_facts_build_leaves_the_set_when_the_work_raises_out(tmp_path, monkeypatch):
    before = _state()
    rows = _one_row()
    monkeypatch.setattr(CO, "interiors", lambda *a, **k: (rows, {"archive_state": "x", "list": "test"}))

    def boom(job):
        assert FS.current() == SET
        raise RuntimeError("the work raises out of the build")
    monkeypatch.setattr(CO, "_wwork", boom)
    with pytest.raises(RuntimeError, match="raises out of the build"):
        CO.build_facts({}, home=HOME, cache=tmp_path / "facts.sqlite", furniture_set=SET, procs=1, progress=lambda s: None)
    _same(before)


def test_an_inline_facts_build_keeps_a_switch_the_caller_made(tmp_path, monkeypatch):
    """A command line switched its own process (`--furniture-set pinned`): the build measures under its own set and the
    process keeps the caller's switch."""
    FS.set_process("pinned")
    rows = _one_row()
    monkeypatch.setattr(CO, "interiors", lambda *a, **k: (rows, {"archive_state": "x", "list": "test"}))
    seen = []

    def boom(*a, **k):
        seen.append(FS.current())
        raise RuntimeError("x")
    monkeypatch.setattr(CO, "facts_of", boom)
    CO.build_facts({}, home=HOME, cache=tmp_path / "facts.sqlite", furniture_set=SET, procs=1, progress=lambda s: None)
    assert seen == [SET] and FS.current() == "pinned"


def test_after_an_inline_facts_build_an_archive_family_rule_set_still_measures(tmp_path):
    """The kind of test the check tripped over (`test_zones.py::test_plans_without_zones_are_unchanged`): in one process
    the facts build first, then a measurement under the rule set `base-2026-10-13` (the archive's family furn, which knows
    only the pinned Furnisher)."""
    r = CO.build_facts(DF.load(DF.master_dir()), home=HOME, hashes=[COMPLIES], cache=tmp_path / "facts.sqlite", furniture_set=SET,
                       procs=1, progress=lambda s: None)
    assert r["measured"] == 1 and not r["failed"]
    b, p = CO.plan_on_own_shape(_one_row()[0], HOME, {})
    run = TL.run_measure(b, p, ruleset=TL.RULESET_BEFORE)      # before H238: FurnitureSetError
    assert run is not None
    assert FS.engine() is FN.engine()                          # nobody switched: pinned, furn's own engine


def test_archive_compliance_with_build_leaves_the_set(tmp_path):
    before = _state()
    r = CO.archive_compliance(DF.load(DF.master_dir()), home=HOME, hashes=[COMPLIES], cache=tmp_path / "facts.sqlite", furniture_set=SET,
                              build=True, procs=1)
    assert r["built"]["measured"] == 1 and r["counts"]["complies"] == 1
    _same(before)


# --------------------------------------------------------------------------------------- the fill-ahead inline ---

def _fake_ahead(monkeypatch, wmeasure):
    """build_ahead down to its inline measuring loop with one placement to measure, everything before it faked."""
    monkeypatch.setattr(CO, "archive_compliance", lambda *a, **k: {"interiors": [], "counts": {"not_checked": 0}})
    monkeypatch.setattr(CO, "interiors", lambda *a, **k: ([], {}))
    monkeypatch.setattr(FA, "catalogue_briefs", lambda sp: [{"mkey": "m", "brief": {"fake": True}, "shape_ids": ["s"], "n_apartments": 1}])
    monkeypatch.setattr(FA, "plan_placements", lambda *a, **k: [{"ckey": "k" * 64, "brief": 0, "interior": "i", "sym": "id", "kind": "archive",
                                                                 "plan": {"fake": True}}])
    monkeypatch.setattr(FA, "_wmeasure", wmeasure)


def test_the_fill_ahead_inline_leaves_the_set(tmp_path, monkeypatch):
    before = _state()
    seen = []

    def wm(job):
        seen.append((FS.current(), CO._W.get("fset")))
        return None, "a measurement that fails", 0.0
    _fake_ahead(monkeypatch, wm)
    r = FA.build_ahead({}, None, HOME, shapes=["fake.json"], cache=tmp_path / "facts.sqlite", furniture_set=SET, procs=1, progress=lambda s: None)
    assert seen == [(SET, SET)] and len(r["failed"]) == 1
    _same(before)


def test_the_fill_ahead_inline_leaves_the_set_when_the_work_raises_out(tmp_path, monkeypatch):
    before = _state()

    def wm(job):
        raise RuntimeError("the work raises out of the fill-ahead")
    _fake_ahead(monkeypatch, wm)
    with pytest.raises(RuntimeError, match="raises out of the fill-ahead"):
        FA.build_ahead({}, None, HOME, shapes=["fake.json"], cache=tmp_path / "facts.sqlite", furniture_set=SET, procs=1, progress=lambda s: None)
    _same(before)


# ---------------------------------------------------------------------------------------- the shape study steps ---

@pytest.fixture
def study():
    for d in ("study", "refill"):
        p = str(config.library_root() / "tools" / d)
        if p not in sys.path:
            sys.path.insert(0, p)
    import fit
    import steps
    return steps, fit


def _record_and_raise(seen):
    def f(*a, **k):
        seen.append(FS.current())
        raise RuntimeError("stop the step here")
    return f


def test_the_compliance_step_runs_under_its_set_and_leaves_the_process(tmp_path, monkeypatch, study):
    steps, _fit = study
    before = _state()
    seen = []
    monkeypatch.setattr(CO, "build_facts", _record_and_raise(seen))
    a = SimpleNamespace(stage=[str(tmp_path / "stage")], facts=None, home=str(HOME), procs=1)
    with pytest.raises(RuntimeError, match="stop the step here"):
        steps.step_compliance(a, tmp_path, lambda out, m: None)
    assert seen == [steps.SET]
    _same(before)


def test_the_screen_and_the_fit_step_run_under_their_set_and_leave_the_process(tmp_path, monkeypatch, study):
    steps, fit = study
    before = _state()
    seen = []
    monkeypatch.setattr(steps, "_files", _record_and_raise(seen))
    a = SimpleNamespace(stage=None, home=str(HOME), procs=1, screen_cache=None)
    with pytest.raises(RuntimeError, match="stop the step here"):
        steps.step_screen(a, tmp_path, lambda out, m: None)
    with pytest.raises(RuntimeError, match="stop the step here"):
        fit.step_fit(a, tmp_path, lambda out, m: None)
    assert seen == [steps.SET, steps.SET]
    _same(before)
