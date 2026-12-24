"""G3: the Apartments step (a whole fill run) with the layout generator as a source, on a stand-in of the layout service.

The test building (`tests/fixtures/test_building/`, 21 apartments) on a copy, with no archive interior for any
apartment (`candidates.placements_of` gives none), so every apartment is missing after the archive and the stretched
step. The stand-in service (`studio_fakes/layout_standin.py`) knows three units, with the recorded results of the
layout session's sweep: F1-01 (no complying layout in five tries, three of the right room count), F1-02 (complies at
its second try), F3-03 (one of the right room count, at its fourth try; since G5's repair it complies); the others come
back BLOCKED. The judging is
the studio's own (G2's best, the Furnisher on what passes the plan rules), the structure engine the stand-in engine
(or the test double), the placing and measuring the real ones.

1. `test_a_fill_places_generated_layouts`: with "Layout generator" ticked the three apartments are placed with
   generated layouts (F1-02 complying, stopped at its second try; F3-03 complying since G5, stopped at its complying
   try; F1-01 the best of its tries, named in the run's message with the lines it breaks), each design's source says
   where it came from; the others stay empty
   with the engine's reason; the layouts are kept in the project, nothing in the archive.
2. `test_without_the_source_the_generator_is_the_last_resort` (2026-12-24): with the default settings the same
   apartments, which nothing else can fill, get their layouts too; one that has an interior, also a failing one, is not
   asked for; without the service the run ends, they stay empty and it says so.
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import candidates as C
from stc_studio import comply as CP
from stc_studio import fill as F
from stc_studio import generator as GE
from stc_studio import jobs as J
from stc_studio import layout_client as LC
from stc_studio import pipeline as PL
from stc_studio import structure as ST

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import fill_fixture as FX   # noqa: E402
import layout_standin as LS   # noqa: E402
import structure_double as SD   # noqa: E402

ROOT = config.resolve_home().path
PROJECT = Path(__file__).resolve().parents[1] / "fixtures" / "test_building" / "project"


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)
    yield


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setattr(C, "PROCS", 1)
    monkeypatch.setattr(C, "placements_of", lambda *a, **kw: [])        # no archive interior anywhere: all missing
    monkeypatch.setattr(F, "POLL_S", 0.05)
    monkeypatch.setenv("STC_FILL_SEARCH", "0")
    if FX.REAL_CLIENT:
        monkeypatch.setenv("STC_STRUCTURE_ENGINE", "standin")
    else:
        monkeypatch.setattr(F, "_client", lambda: SD)
        monkeypatch.setattr(ST, "_client", lambda: SD)
        SD.REQUESTS.clear()
    monkeypatch.setattr(F, "_RUNS", {})
    store = tmp_path / "home" / "archive" / "facts.sqlite"
    monkeypatch.setattr(C, "store_path", lambda home=None: store)
    p = tmp_path / "p"
    shutil.copytree(PROJECT, p)
    with LS.Standin() as s:
        monkeypatch.setenv(LC.URL_ENV, s.url)
        yield {"p": p, "standin": s}


def settings(on: bool) -> dict:
    return PL.check({"apartments": {"sources": ["archive", "stretched", "project"] + (["generated"] if on else []),
                                    "generator": {"tries": 5, "collect": 1}}})


def test_a_fill_places_generated_layouts(env):
    p, s = env["p"], env["standin"]
    assert FX.ok("fill_start", {"folder": str(p), "subdivision": "S1", "scope": "empty", "pipeline": settings(True)}) == {"run": "F1"}
    st = FX.wait_fill(p)
    assert st["state"] == "done", st
    log = FX.ok("fill_read", {"folder": str(p), "subdivision": "S1"})
    by = {a["apartment"]: a for a in log["apartments"]}
    # one job for the three apartments the service can take, F1-02 stopped at its first complying layout
    assert len(s.submits) == 1 and sorted(a["key"] for a in s.submits[0]["apartments"]) == ["f0-161", "f0-162", "f2-310"]
    assert ("j-1", "f0-162") in s.stops
    g2 = by["F1-02"]["generated"]
    assert g2["received"] == 2 and g2["complying"] == 1 and by["F1-02"]["chosen_complies"] is True
    assert by["F1-02"]["chosen"] and by["F1-02"]["chosen_fit"] == "generated" and by["F1-02"]["complying"] == 1
    for apt in ("F1-01",):
        a = by[apt]
        assert a["chosen"] and a["chosen_fit"] == "generated" and a["chosen_complies"] is False and a["chosen_broken"], a
        assert a["generated"]["received"] == 5 and a["complying"] == 0
        assert f"{apt} has a generated layout that breaks {', '.join(a['chosen_broken'])}" in log["warnings"]
        assert f"{apt} has a generated layout that breaks" in st["message"]
    # G5: the repair (wall moves of 1 to 4 cells, grow to the minimum) and the programme make F3-03 comply
    g3 = by["F3-03"]["generated"]
    assert by["F3-03"]["chosen_complies"] is True and g3["complying"] == 1 and 1 <= g3["received"] <= 5
    assert g3["received"] == 5 or ("j-1", "f2-310") in s.stops
    assert "F3-03 has a generated layout that breaks" not in st["message"]
    assert log["filled"] == 3 and log["generator"]["ran"] is True and log["generator"]["asked"] == 15
    assert set(log["seconds"]["generator"]) == {"gpu", "cpu", "wait", "wall"}
    # the others: empty, with their reason and the generator's
    other = by["F2-02"]
    assert other["chosen"] is None and "no interior of this shape in the archive" in other["reason"]
    assert "the layout generator cannot take this outline" in other["reason"]
    # the placed designs say where they came from and what they break
    use = F.designs_in_use(p, "S1")
    for apt in ("F1-01", "F1-02", "F3-03"):
        jid, _apt, k = J.parse_proposal(use[apt])
        lay = json.loads((J.job_dir(p, jid) / "result" / "plans" / apt / f"{k}.layout.json").read_text(encoding="utf-8"))
        src = lay["source"]
        assert src["kind"] == "generated" and src["seed"] and src["checkpoint_sha256"] == LS.CHECKPOINT and src["input_sha256"]
        assert src["repair_mode"] in ("none", "strict", "bold") and isinstance(src["broken"], list)
        assert src["complies"] is (apt != "F1-01") and lay["concept"].startswith("Generated by the layout generator")
        view = J.source_view(src)
        assert view["kind"] == "generated" and view["broken"] == src["broken"] and view["seed"] == src["seed"]
    # every sample kept in the project for a rerun (5 + 2 + those of F3-03 up to its stop), none written anywhere else
    kept = sorted((p / GE.KEPT_DIR).rglob("*.json"))
    n = sum(len(json.loads(f.read_text(encoding="utf-8"))["results"]) for f in kept)
    assert len(kept) == 3 and 7 + g3["received"] <= n <= 12


def test_without_the_source_the_generator_is_the_last_resort(env):
    """2026-12-24: every apartment gets at least one layout. The source is not ticked and nothing else is there."""
    p, s = env["p"], env["standin"]
    assert FX.ok("fill_start", {"folder": str(p), "subdivision": "S1", "scope": "empty", "pipeline": settings(False)}) == {"run": "F1"}
    st = FX.wait_fill(p)
    assert st["state"] == "done", st
    log = FX.ok("fill_read", {"folder": str(p), "subdivision": "S1"})
    by = {a["apartment"]: a for a in log["apartments"]}
    assert log["filled"] == 3 and log["generator"]["ran"] is True and log["generator"]["last_resort"] is True
    assert by["F1-02"]["chosen_complies"] is True and by["F1-01"]["chosen_complies"] is False and by["F1-01"]["chosen_broken"]
    assert log["not_complying"] == ["F1-01"]
    # the one that does not comply is marked by the page like any other (`comply.failing_in_use`), with what it fails
    marks = CP.failing_in_use(p, "S1")
    assert list(marks) == ["F1-01"] and {x["criterion"] for x in marks["F1-01"]["reasons"]} >= set(by["F1-01"]["chosen_broken"])
    # the complying ones are measured too, so the chat counts every interior in use (`comply.count`)
    vs = CP.verdicts(p, [r for r in CP.in_use(p, "S1")["apartments"] if r.get("design")], C.files_of(p))
    assert sorted(vs) == ["F1-01", "F1-02", "F3-03"] and all(v is not None for v in vs.values()) and vs["F1-02"]["outcome"] == "complies"
    # an outline the service cannot take stays empty, with both reasons
    assert by["F2-02"]["chosen"] is None and "the layout generator cannot take this outline" in by["F2-02"]["reason"]


def test_an_apartment_with_an_interior_is_not_asked_for(env, monkeypatch):
    """The last resort comes after the fallback: an apartment that has a candidate, also a failing one, is left alone."""
    p, s = env["p"], env["standin"]

    def fallback(p_, sid, ins, cands, *a, **kw):
        for apt in ins:
            cands[apt]["complying"] = [{"id": "x"}]
        return {}
    seen = []
    monkeypatch.setattr(F, "_fallback_step", fallback)
    monkeypatch.setattr(F, "_generator_step", lambda *a, **kw: seen.append(kw.get("how")) or {"ran": False})
    monkeypatch.setattr(F, "request_of", lambda *a, **kw: (_ for _ in ()).throw(F.FillError("far enough")))
    FX.ok("fill_start", {"folder": str(p), "subdivision": "S1", "scope": "empty", "pipeline": settings(False)})
    FX.wait_fill(p)
    assert seen == [None, GE.from_kept] and s.submits == []


def test_a_kept_layout_that_complies_comes_before_a_failing_interior(env, monkeypatch):
    """The second run finds the layouts of the first: the complying ones are taken before the fallback, nothing is generated for them."""
    p, s = env["p"], env["standin"]
    FX.ok("fill_start", {"folder": str(p), "subdivision": "S1", "scope": "empty", "pipeline": settings(False)})
    FX.wait_fill(p)
    n = len(s.submits)
    left = {}
    real = F._fallback_step

    def fallback(p_, sid, ins, cands, *a, **kw):
        left["missing"] = GE.missing(ins, cands)
        return real(p_, sid, ins, cands, *a, **kw)
    monkeypatch.setattr(F, "_fallback_step", fallback)
    st = json.loads((p / "subdivisions" / "S1" / "state.json").read_text(encoding="utf-8"))
    for a in st["apartments"].values():
        a["accepted"] = None
    (p / "subdivisions" / "S1" / "state.json").write_text(json.dumps(st), encoding="utf-8")
    FX.ok("fill_start", {"folder": str(p), "subdivision": "S1", "scope": "empty", "pipeline": settings(False)})
    FX.wait_fill(p)
    assert "F1-02" not in left["missing"] and "F1-01" in left["missing"]        # F1-01 has none that complies: the fallback first
    assert all("f0-162" not in [x["key"] for x in b["apartments"]] for b in s.submits[n:])
    by = {a["apartment"]: a for a in FX.ok("fill_read", {"folder": str(p), "subdivision": "S1"})["apartments"]}
    assert by["F1-02"]["chosen_complies"] is True and by["F1-02"]["generated"]["kept"] >= 1 and by["F1-02"]["generated"]["asked"] == 0


def test_no_service_the_apartments_stay_empty_and_the_run_says_so(env, monkeypatch):
    p = env["p"]
    monkeypatch.setenv(LC.URL_ENV, LS.dead_url())
    FX.ok("fill_start", {"folder": str(p), "subdivision": "S1", "scope": "empty", "pipeline": settings(False)})
    st = FX.wait_fill(p)
    assert st["state"] == "done", st
    log = FX.ok("fill_read", {"folder": str(p), "subdivision": "S1"})
    assert log["filled"] == 0 and any("the layout generator does not answer" in w for w in log["warnings"])
