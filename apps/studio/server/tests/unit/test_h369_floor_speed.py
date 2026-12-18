"""H369: Floor's scoring of many options faster (IN116's "a few seconds").

1. The stretched count (`parametric.count_options`, since 2026-12-18 the library's `stretched_count.count_options` on
   the studio's source) tells targets apart by the brief's key and has the pool work out each target's shape
   (`stretched_count.count_targets`), kept per brief key: a second count of the same options computes nothing, a brief
   without its key is read here as before, a brief without a shape is "none". (Equal to H346's way on the 1,500
   apartments of Test_26-12-09's 125 options: scratch/H369/eq_count.py.)
2. Floor's lookup of the archive for the project's criteria is built in the background when the page reads the
   archive's readiness (`pipeline.prime_floor`), only in a server.
"""
from __future__ import annotations

import threading

from stc.floorplan import stretch_index as SI
from stc.floorplan import stretched_count as SC
from stc_studio import candidates as C
from stc_studio import parametric as PM
from stc_studio import pipeline as PL


def _setup(monkeypatch, tmp_path):
    monkeypatch.setattr(PM, "ensure_index", lambda *a, **k: {"by_key": {}})
    monkeypatch.setattr(PM, "limits_of", lambda *a, **k: {"own_key": "own", "pool": set()})
    monkeypatch.setitem(PM._IX, "key", "ix")
    monkeypatch.setitem(PM._IX, "path", str(tmp_path / "ix.pkl"))
    monkeypatch.setitem(C._KEPT, "on", False)
    monkeypatch.setattr(PM._tl(), "furniture_set_in_use", lambda: "fset")
    SC.forget()                         # the verdicts the library keeps (`PM._COUNTS` and `PM._SIGS` are its dicts)
    assert PM._COUNTS is SC.COUNTS and PM._SIGS is SC.SIGS
    calls = []

    def fake(job):
        _gd, _lim, items = job
        out = []
        for tid, ty, brief, stop in items:
            calls.append(brief["name"])
            out.append((tid, brief.get("sig"), brief.get("v", "none")))
        return out
    monkeypatch.setattr(SC, "count_targets", fake)
    monkeypatch.setattr(SI, "target_ctx", lambda b: None if b.get("sig") is None else {"sig": b["sig"]})
    return calls


def test_the_count_reads_each_shape_once_on_the_pool_and_keeps_it_per_brief_key(monkeypatch, tmp_path):
    calls = _setup(monkeypatch, tmp_path)
    A = {"key": "a", "brief": {"name": "A", "sig": "sA", "v": "certain", "apartment_type": "2r"}}
    B = {"key": "b", "brief": {"name": "B", "sig": "sB", "v": "furniture pending", "apartment_type": "3r"}}
    B2 = {"key": "b2", "brief": {"name": "B2", "sig": "sB", "v": "furniture pending", "apartment_type": "3r"}}
    N = {"key": "n", "brief": {"name": "N", "sig": None, "apartment_type": "3r"}}
    K = {"brief": {"name": "K", "sig": "sK", "v": "pending", "apartment_type": "1r"}}       # no key: read here
    opts = {0: {"apartments": [A, B]}, 1: {"apartments": [A, N, B2]}, 2: {"apartments": [K, A]}}
    got = PM.count_options(None, opts, files={}, zones={}, force=True)
    assert got["ready"] is True
    assert got["per"][0]["per"] == ["certain", "furniture pending"]
    assert got["per"][1]["per"] == ["certain", "none", "furniture pending"]
    assert got["per"][2]["per"] == ["pending", "certain"]
    assert got["per"][1]["stretched"] == 2 and got["per"][1]["none"] == 1
    assert sorted(calls) == ["A", "B", "B2", "K", "N"], "every brief key once"
    assert got["distinct"] == 3, "B and B2 are one target"
    calls.clear()
    again = PM.count_options(None, opts, files={}, zones={}, force=True)
    assert again["per"] == got["per"] and calls == [] and again["computed"] == 0, "nothing computed the second time"
    PM._COUNTS.clear()                  # the verdicts dropped (a full memo): counted again
    third = PM.count_options(None, opts, files={}, zones={}, force=True)
    assert third["per"] == got["per"] and sorted(calls) == ["A", "B", "B2", "K"]


def test_a_target_not_counted_in_time_is_not_ready(monkeypatch, tmp_path):
    _setup(monkeypatch, tmp_path)
    monkeypatch.setattr(SC, "count_targets", lambda job: [])          # the pool answered nothing
    opts = {0: {"apartments": [{"key": "a", "brief": {"name": "A", "sig": "sA", "apartment_type": "2r"}}]}}
    got = PM.count_options(None, opts, files={}, zones={}, force=True)
    assert got["ready"] is False and got["per"][0]["per"] == ["not ready"]


def test_floors_lookup_is_built_in_the_background_only_in_a_server(monkeypatch, tmp_path):
    from stc_studio import ranking as RK
    seen, go = [], threading.Event()

    def build(p, *a, **k):
        go.wait(5)
        seen.append(p)
    monkeypatch.setattr(RK, "index_of", build)
    monkeypatch.setitem(C._KEPT, "on", False)
    assert PL.prime_floor(tmp_path) is False and seen == []
    monkeypatch.setitem(C._KEPT, "on", True)
    assert PL.prime_floor(tmp_path) is True
    assert PL.prime_floor(tmp_path) is False, "one at a time"
    go.set()
    PL._PRIME["thread"].join(5)
    assert seen == [tmp_path]


def test_the_readiness_route_starts_it_when_the_archive_is_ready(monkeypatch, tmp_path):
    started = []
    monkeypatch.setattr(PL.PJ, "check_folder", lambda f: tmp_path)
    monkeypatch.setattr(PL, "prime_floor", lambda p: started.append(p) or True)
    monkeypatch.setattr(PL, "archive_ready", lambda p: {"ready": False, "key": None})
    assert PL._archive_ready({"folder": "x"}, None)[0] == 200 and started == []
    monkeypatch.setattr(PL, "archive_ready", lambda p: {"ready": True, "key": "k"})
    assert PL._archive_ready({"folder": "x"}, None) == (200, {"ready": True, "key": "k"}) and started == [tmp_path]
