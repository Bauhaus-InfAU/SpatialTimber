"""The fill with its weighted search on (T028, H351, H363; IN107, IN129): the server side of `stc.structure.search`.

The shared fill set-up (`fill_fixture`: option 0 of the T2-core export, made-up placements and judge, the stand-in engine)
turns the search off for the older fill tests; these tests turn it on (`STC_FILL_SEARCH=1`) and pin:

1. The request: the stages fill and reloop (IN129: no wall comes out in Apartments, no `tol`, no `keep_walls`); `search`
   with the run's shafts share and the building; an interior (rooms and appliances) for every complying candidate.
2. The fill's log and `fill_state` carry the search (weights shafts and stability, first and final); the fill makes no
   structure run and stamps no Walls; Walls runs on its own after it, a new run every time (H351's reuse of the fill's
   run went with H363).
3. A locked apartment enters the fill fixed, its interior counted for the shafts; the Walls run after it keeps its walls.

Removed with H363: H351's `test_the_fill_writes_the_search_and_walls_reuses_its_run` (now
`test_the_fill_writes_the_search_and_walls_runs_on_its_own`) and the reuse half of
`test_a_locked_apartment_enters_fixed_with_its_walls_kept` (now `..._and_walls_keeps_its_walls`).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import designs as DS
from stc_studio import edits as ED
from stc_studio import fill as F
from stc_studio import jobs as J
from stc_studio import pipeline as PL
from stc_studio import project as PJ
from stc_studio import structure as ST

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import fill_fixture as FX   # noqa: E402
from fill_fixture import COMPLY, ok, request_of, wait_fill, wait_structure   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)

pytestmark = pytest.mark.skipif(not FX.REAL_CLIENT, reason="the search runs in the structure worker (stand-in engine)")


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)
    yield


@pytest.fixture
def env(tmp_path, monkeypatch):
    e = FX.setup(tmp_path, monkeypatch)
    monkeypatch.setenv("STC_FILL_SEARCH", "1")
    yield e


def settings(shafts=50, tolerance=5) -> dict:
    st = PL.defaults()
    st["apartments"]["mix"] = [{"id": "shafts", "share": shafts}, {"id": "stability", "share": 100 - shafts}]
    st["walls"]["tolerance"] = tolerance
    return PL.check(st)


def fill(p, shafts=50, tolerance=5, scope="empty") -> dict:
    F.start(p, "S1", scope, pipeline=settings(shafts, tolerance), by_run=True)
    s = wait_fill(p)
    assert s["state"] == "done", s
    return s


# ------------------------------------------------------------------------------------------------------- 1 ---

def test_the_request_carries_the_search_and_every_candidates_interior(env):
    p = env["p"]
    fill(p, shafts=70, tolerance=8)
    req = request_of(p)
    assert req["stages"] == ["fill", "reloop"]               # IN129: no wall comes out in Apartments
    assert "keep_walls" not in req
    s = req["search"]
    assert s["shafts"] == 70
    names = {a["apartment"] for st in s["building"]["storeys"] for a in st}
    assert set(COMPLY) <= names and len(names) == len(PJ.apartments(p, "S1"))          # every apartment's outline, filled or not
    ids = {f"{u['apartment']}|{c['id']}" for u in req["units"] for c in u["candidates"]}
    assert ids and ids == set(s["interiors"]), (sorted(ids), sorted(s["interiors"]))
    for k, it in s["interiors"].items():
        assert it["rooms"] and isinstance(it["appliances"], list), k
    log = F.read(p, "S1")
    assert log["seconds"]["appliances_plans"]["plans"] >= 1 and log["seconds"]["appliances_plans"]["failed"] == 0


# ------------------------------------------------------------------------------------------------------- 2 ---

def test_the_fill_writes_the_search_and_walls_runs_on_its_own(env):
    p = env["p"]
    st = fill(p, shafts=50, tolerance=5)
    srch = st.get("search")
    assert srch and srch["stage"] == "done" and srch["weights"] == {"shafts": 50, "stability": 50}
    log = F.read(p, "S1")
    ls = log["search"]
    assert ls["weights"] == {"shafts": 50, "stability": 50}
    assert {"first", "final", "swaps", "rounds"} <= set(ls) and not {"checked", "walls_run", "tolerance"} & set(ls)
    assert ls["first"]["stability"] == pytest.approx(1.0) and ls["final"]["total"] <= ls["first"]["total"]
    # H363: the fill makes no structure run and stamps no Walls; Walls runs on its own, every time anew
    assert ST.run_ids(p, "S1") == [] and "walls" not in PL.read(p)["made"]
    r1 = ST.start(p, "S1", tolerance=5, by_run=True)
    assert r1 == {"run": "R1"}
    assert wait_structure(p)["state"] == "done"
    cur = ST.read(p, "S1")
    assert cur["run"] == "R1" and cur["result"]["thinning"] is not None and "from_fill" not in cur["inputs"]
    inputs = json.loads((ST.structure_dir(p, "S1") / "R1" / "inputs.json").read_text(encoding="utf-8"))
    assert "from_fill" not in inputs and inputs["designs"] == F.designs_in_use(p, "S1")
    assert PL.read(p)["made"]["walls"]["run"] == "R1"
    # the same designs and tolerance again: a new run (nothing of a fill is reused)
    assert ST.start(p, "S1", tolerance=5, by_run=True) == {"run": "R2"}
    assert wait_structure(p)["state"] == "done"


def test_without_the_search_walls_runs_as_before(env, monkeypatch):
    p = env["p"]
    monkeypatch.setenv("STC_FILL_SEARCH", "0")
    fill(p)
    assert request_of(p)["stages"] == ["fill", "reloop"] and "search" not in request_of(p)
    assert ST.run_ids(p, "S1") == [] and F.read(p, "S1").get("search") is None
    assert ST.start(p, "S1", tolerance=5) == {"run": "R1"}
    assert wait_structure(p)["state"] == "done"


# ------------------------------------------------------------------------------------------------------- 3 ---

def test_a_locked_apartment_enters_fixed_and_walls_keeps_its_walls(env, monkeypatch):
    p = env["p"]
    fill(p)
    from stc_studio import worker as W
    monkeypatch.setenv("STC_STUDIO_WORKER", "inline")
    plan = json.loads(J.plan_path(p, "J1/F1-02/A").read_text(encoding="utf-8"))
    r = ED.save(p, "S1", "F1-02", "J1/F1-02/A", {k: plan[k] for k in ("legend", "grid", "doors")}, [])
    W.wait(timeout=120)
    assert J.job_state(p, r["job"]) == "done", J.job_state(p, r["job"])
    DS.accept(p, [r["design"]], subdivision="S1")
    fill(p, scope="unlocked")
    req = request_of(p, "F2")
    units = {u["apartment"]: u for u in req["units"]}
    assert units["F1-02"]["fixed"] == r["design"] and "keep_walls" not in req
    assert f"F1-02|{r['design']}" in req["search"]["interiors"]      # the fixed interior counts for the building's shafts
    assert F.designs_in_use(p, "S1")["F1-02"] == r["design"]
    assert ST.run_ids(p, "S1") == []
    # Walls, on its own: the locked apartment's walls are not offered to the thinning
    assert ST.start(p, "S1", tolerance=5) == {"run": "R1"}
    assert wait_structure(p)["state"] == "done"
    inputs = json.loads((ST.structure_dir(p, "S1") / "R1" / "inputs.json").read_text(encoding="utf-8"))
    assert inputs["locked"] == ["F1-02"] and "from_fill" not in inputs
    sreq = json.loads((ST.structure_dir(p, "S1") / "R1" / "request.json").read_text(encoding="utf-8"))
    assert [units["F1-02"]["storey"], units["F1-02"]["unit"]] in sreq["keep_walls"] and "search" not in sreq
