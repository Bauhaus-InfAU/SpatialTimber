"""H371: Floor's scoring shown while it runs. ranking's `progress` seam changes nothing in the answer (with or without
it, and with a callback that fails), it reports every option once per stage in order, and the live routes keep the
events under the page's ticket (`stc_studio.scoring_live`). The test building of
tests/integration/test_studio_ranking.py (its fixtures, unchanged)."""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import pytest

from stc_studio import app as A
from stc_studio import ranking as RK
from stc_studio import scoring_live as SL

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_studio_ranking import _two_options, env, routes   # noqa: E402,F401  (the fixtures, as they are)


def _quiet(monkeypatch):
    monkeypatch.setattr(RK, "_ST", {"done": {}, "queue": [], "thread": None, "busy": None})
    monkeypatch.setattr(RK, "_DOCS", {})
    monkeypatch.setenv("STC_STRUCTURE_ENGINE", "standin")
    monkeypatch.delenv("STC_STRUCTURE_PYTHON", raising=False)


def _same(a: dict) -> dict:
    """The answer without its timings (they differ from call to call)."""
    return {k: v for k, v in a.items() if k != "seconds"}


def test_the_progress_changes_nothing(env, monkeypatch):
    _quiet(monkeypatch)
    doc = _two_options()
    plain = RK.scores(env["p"], doc, structure=False)
    RK._DOCS.clear()
    events = []
    seen = RK.scores(env["p"], doc, structure=False, progress=events.append)
    assert _same(seen) == _same(plain)
    RK._DOCS.clear()

    def boom(ev):
        raise RuntimeError("a broken progress report")
    assert _same(RK.scores(env["p"], doc, structure=False, progress=boom)) == _same(plain)
    # every option once per stage, the stages in their order, the counts the answer's (stretched not ready in tests)
    stages = [e["stage"] for e in events]
    assert stages[0] == "start" and events[0]["total"] == 2
    for st in ("briefs", "furnishable", "shape"):
        xs = [e for e in events if e["stage"] == st]
        assert [e["index"] for e in xs] == [0, 1] and [e["done"] for e in xs] == [1, 2] and all(e["total"] == 2 for e in xs), st
    assert stages.index("shape") > stages.index("furnishable") > stages.index("briefs")
    assert stages[-2:] == ["stretched", "stretched done"]
    by = {o["index"]: o for o in plain["options"]}
    for e in events:
        if e["stage"] == "briefs":
            assert e["apartments"] == by[e["index"]]["apartments"]
        if e["stage"] == "furnishable":
            f = by[e["index"]]["furnishable"]
            assert (e["yes"], e["maybe"], e["none"], e["apartments"]) == (f["yes"], f["maybe"], f["none"], f["apartments"])
        if e["stage"] == "shape":
            assert e["value"] == by[e["index"]]["shape"]["value"]
    # the same options asked again: one "kept" event, the same answer
    again = []
    assert _same(RK.scores(env["p"], doc, structure=False, progress=again.append)) == _same(plain)
    assert [e["stage"] for e in again] == ["kept"]


def _call(name, body) -> tuple[int, dict]:
    st, _ctype, data = A.call_route("POST", f"/api/studio/{name}", {}, body)
    return st, json.loads(data)


def _done(ticket: str, timeout_s: float = 300.0) -> dict:
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        st, pr = _call("subdivision_scores_progress", {"ticket": ticket})
        assert st == 200, pr
        if pr["done"]:
            return pr
        time.sleep(0.05)
    raise AssertionError(f"the scoring {ticket} did not end")


def test_the_live_routes(env, routes, monkeypatch):
    _quiet(monkeypatch)
    doc = _two_options()
    st, started = _call("subdivision_scores_live", {"folder": str(env["p"]), "doc": doc, "ticket": "t-1", "structure": False})
    assert st == 200 and started == {"ticket": "t-1", "started": True}, started
    _done("t-1")
    st, live = _call("subdivision_scores_result", {"ticket": "t-1"})
    assert st == 200, live
    RK._DOCS.clear()
    st, plain = _call("subdivision_scores", {"folder": str(env["p"]), "doc": doc, "structure": False})
    assert st == 200 and _same(live) == _same(plain)
    st, pr = _call("subdivision_scores_progress", {"ticket": "t-1"})
    assert st == 200 and pr["known"] and pr["done"] and pr["error"] is None and pr["total"] == 2
    assert pr["counts"] == {"briefs": 2, "furnishable": 2, "shape": 2} and pr["stretched"] in ("ready", "not ready")
    assert pr["next"] == len(pr["events"]) and all("t" in e for e in pr["events"])
    st, rest = _call("subdivision_scores_progress", {"ticket": "t-1", "since": pr["next"] - 2})
    assert st == 200 and [e["stage"] for e in rest["events"]] == ["stretched", "stretched done"] and rest["next"] == pr["next"]
    st, un = _call("subdivision_scores_progress", {"ticket": "never-sent"})
    assert st == 200 and un["known"] is False and un["events"] == []
    for bad in ({"ticket": ""}, {"ticket": "a/b"}, {}):
        st, r = _call("subdivision_scores_progress", bad)
        assert st == 400 and "error" in r
    st, r = _call("subdivision_scores_live", {"folder": str(env["p"]), "doc": {"options": "no"}, "ticket": "t-2"})
    assert st == 400 and "error" in r
    st, r = _call("subdivision_scores_result", {"ticket": "never-sent"})
    assert st == 400 and "send the options again" in r["error"]
    # a scoring that fails: the error in the progress and the result, nothing kept as an answer
    st, r = _call("subdivision_scores_live", {"folder": str(env["p"]), "doc": {"options": [], "format": "other"}, "ticket": "t-3"})
    assert st == 200, r
    pr = _done("t-3")
    assert pr["error"] and "apartment-mix" in pr["error"]
    st, r = _call("subdivision_scores_result", {"ticket": "t-3"})
    assert st == 400 and "apartment-mix" in r["error"]


def test_a_result_still_running_is_pending():
    SL.recorder("t-run")({"stage": "start", "total": 1})
    assert SL.result("t-run") == (409, {"pending": True, "error": "the scoring still runs",
                                        "error_code": {"text": "the scoring still runs", "code": "floor.error.scoring_runs", "params": {}}})
    SL.finish("t-run", answer={"ok": 1})
    assert SL.result("t-run") == (200, {"ok": 1})


def test_only_the_last_tickets_are_kept():
    for n in range(SL.KEEP + 3):
        SL.recorder(f"k{n}")({"stage": "start", "total": 1})
    assert SL.read("k0")["known"] is False and SL.read(f"k{SL.KEEP + 2}")["known"] is True
    note = SL.recorder("k-again")
    note({"stage": "start", "total": 3})
    note({"stage": "briefs", "index": 0, "done": 1, "total": 3})
    note({"stage": "kept", "total": 3})
    assert SL.read("k-again")["counts"] == {"briefs": 3, "furnishable": 3, "shape": 3}
