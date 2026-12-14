"""Step 4, Structure on the server (T022, H225; docs/integration/PLAN_steps-3-4.md Task 5): the structure routes.

Set-up as in `test_studio_fill.py` (`studio_fakes/fill_fixture.py`): a fill with the stand-in engine (the real
client when the engine package is there, else the test double) puts three designs in use, then:

1. `test_run_after_a_fill_is_current`: the structure run the fill starts and one started by hand give a valid result
   (`formats.result_problems` empty when the formats are there) with `current` true, the request with stages `["thin"]`
   and every design in use `fixed`; `R<k>.json` holds the result and the inputs.
2. `test_another_design_makes_it_out_of_date`: another design put in use for one apartment makes `current` false; the
   result is still read (the page draws none of its flags).
3. `test_nothing_yet`: a project without `structure/` answers `{"run": null, "current": false, "result": null}` (and
   `inputs` null); a run without any design in use is refused in words.
4. `test_failed_worker`: a worker that exits 3 (the real client: `STC_STRUCTURE_PYTHON` pointed at a `.py` script that exits 3;
   the double: its crash switch) gives state `failed` with a sentence, no `R<k>.json`, no process left.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import designs as DS
from stc_studio import edits as ED
from stc_studio import fill as F
from stc_studio import jobs as J
from stc_studio import project as PJ
from stc_studio import structure as ST

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import fill_fixture as FX   # noqa: E402
import structure_double as SD   # noqa: E402
from fill_fixture import COMPLY, call, ok, wait_fill, wait_structure   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)
    yield


@pytest.fixture
def env(tmp_path, monkeypatch):
    yield FX.setup(tmp_path, monkeypatch)


def filled(p) -> dict:
    """A fill, then step 4's structure run R1 (no run follows a fill by itself: review R21, H284)."""
    ok("fill_start", {"folder": str(p), "subdivision": "S1"})
    assert wait_fill(p)["state"] == "done"
    assert ok("structure_run", {"folder": str(p), "subdivision": "S1"}) == {"run": "R1"}
    s = wait_structure(p)
    assert s["state"] == "done", s
    return F.designs_in_use(p, "S1")


def result_problems(doc) -> list:
    try:
        from stc.structure import formats as SF
    except ImportError:
        return [] if doc.get("format") == "stc-structure-result@1" else ["not a result"]
    return SF.result_problems(doc)


def test_run_after_a_fill_is_current(env):
    p = env["p"]
    use = filled(p)
    assert set(use) == set(COMPLY)
    r = ok("structure_read", {"folder": str(p), "subdivision": "S1"})
    assert r["run"] == "R1" and r["current"] is True and result_problems(r["result"]) == []
    assert ok("structure_run", {"folder": str(p), "subdivision": "S1"}) == {"run": "R2"}
    s = wait_structure(p)
    assert s["state"] == "done" and s["run"] == "R2" and s["error"] is None
    r = ok("structure_read", {"folder": str(p), "subdivision": "S1"})
    assert r["run"] == "R2" and r["current"] is True and r["inputs"]["designs"] == use
    res = r["result"]
    assert result_problems(res) == []
    chosen = {u["apartment"]: u["chosen"] for u in res["units"] if u["chosen"]}
    assert chosen == use
    assert all(u["reason"] == "no candidate" for u in res["units"] if not u["chosen"])
    walls = [w for st in res["storeys"] for w in st["walls"]]
    assert walls and any(not w["load_bearing"] for w in walls) and all((w["util"] is None) == (not w["load_bearing"]) for w in walls)
    req = json.loads((ST.structure_dir(p, "S1") / "R2" / "request.json").read_text(encoding="utf-8"))
    assert req["stages"] == ["thin"] and len(req["units"]) == len(PJ.apartments(p, "S1"))
    for u in req["units"]:
        if u["apartment"] in use:
            assert u["fixed"] == use[u["apartment"]] and [c["id"] for c in u["candidates"]] == [u["fixed"]]
        else:
            assert u["fixed"] is None and u["candidates"] == []
    doc = json.loads((ST.structure_dir(p, "S1") / "R2.json").read_text(encoding="utf-8"))
    assert doc["format"] == "stc-structure-run@1" and doc["result"] == res and doc["inputs"]["designs"] == use and doc["inputs"]["at"]


def test_another_design_makes_it_out_of_date(env, monkeypatch):
    p = env["p"]
    filled(p)
    from stc_studio import worker as W
    monkeypatch.setenv("STC_STUDIO_WORKER", "inline")
    plan = json.loads(J.plan_path(p, "J1/F2-01/A").read_text(encoding="utf-8"))
    r = ED.save(p, "S1", "F2-01", "J1/F2-01/A", {k: plan[k] for k in ("legend", "grid", "doors")}, [])
    W.wait(timeout=120)
    assert J.job_state(p, r["job"]) == "done"
    DS.accept(p, [r["design"]], subdivision="S1")
    s = ok("structure_read", {"folder": str(p), "subdivision": "S1"})
    assert s["run"] == "R1" and s["current"] is False and s["result"] is not None
    acc = DS.read_state(p, "S1")["apartments"]["F2-01"]["accepted"]
    assert s["stale_since"] == acc["at"] and s["stale_since"] >= s["inputs"]["at"]
    assert s["inputs"]["designs"]["F2-01"] == "J1/F2-01/A"
    # back to the design of the run: current again
    DS.accept(p, ["J1/F2-01/A"], subdivision="S1")
    back = ok("structure_read", {"folder": str(p), "subdivision": "S1"})
    assert back["current"] is True and "stale_since" not in back


def test_nothing_yet(env):
    p = env["p"]
    assert ok("structure_read", {"folder": str(p), "subdivision": "S1"}) == {"run": None, "current": False, "result": None, "inputs": None}
    assert ok("structure_state", {"folder": str(p), "subdivision": "S1"})["state"] == "none"
    st, r = call("structure_run", {"folder": str(p), "subdivision": "S1"})
    assert st == 400 and "no apartment of S1 has a design in use" in r["error"], r
    assert not (ST.structure_dir(p, "S1")).exists()


def test_failed_worker(env, monkeypatch, tmp_path):
    p = env["p"]
    filled(p)
    if env["client"] is None:
        # H22: only the stand-in still runs in a local worker (`stbridge` goes to the structure service), so the worker
        # that exits 3 is the stand-in's
        script = tmp_path / "exit3.py"
        script.write_bytes(b"import sys\nsys.exit(3)\n")
        monkeypatch.setenv("STC_STRUCTURE_ENGINE", "standin")
        monkeypatch.setenv("STC_STRUCTURE_PYTHON", str(script))
    else:
        SD.CRASH["on"] = True
    assert ok("structure_run", {"folder": str(p), "subdivision": "S1"}) == {"run": "R2"}
    s = wait_structure(p)
    assert s["state"] == "failed" and s["run"] == "R2", s
    assert isinstance(s["error"], str) and len(s["error"].split()) >= 3, s     # a sentence, not a code
    assert not (ST.structure_dir(p, "S1") / "R2.json").exists()
    # the newest result that ended done is still read
    r = ok("structure_read", {"folder": str(p), "subdivision": "S1"})
    assert r["run"] == "R1" and r["current"] is True
    if env["client"] is None:
        import psutil
        run = json.loads((ST.structure_dir(p, "S1") / "R2" / "run.json").read_text(encoding="utf-8"))
        t0 = time.time()
        while psutil.pid_exists(run["pid"]) and time.time() - t0 < 10:
            time.sleep(0.2)
        assert not psutil.pid_exists(run["pid"]), "the worker's process is still there"


def test_progress_words_of_the_structure_run(env, monkeypatch):
    p = env["p"]
    filled(p)
    monkeypatch.setenv("STC_STRUCTURE_STANDIN_DELAY", "3")
    ok("structure_run", {"folder": str(p), "subdivision": "S1"})
    seen = []
    t0 = time.time()
    while time.time() - t0 < 60:
        s = ok("structure_state", {"folder": str(p), "subdivision": "S1"})
        if s["state"] != "running":
            break
        seen.append(s["message"])
        time.sleep(0.2)
    assert s["state"] == "done", s
    assert seen and all(isinstance(m, str) and m for m in seen)
    assert not any(any(len(w) >= 16 and all(c in "0123456789abcdef" for c in w) for w in m.split()) for m in seen), seen
