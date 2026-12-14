"""The server's start warms what the first fill would pay for (H250): the archive read into the fills' memo in a thread
of its own (`candidates.warm_archive`), and the structure worker kept (`fill.warm_up`). The reading itself
(`candidates.fill_memo`) reads only through the memo `reuse` reads; on the trial project the fills after it chose the
same interiors and placed the same files (scratch/H250, compared there: the clone's archive takes about 30 s to read,
too long for a test)."""
from __future__ import annotations

import threading
import time

import pytest

from stc_studio import candidates as C
from stc_studio import fill as F
from stc.structure import client as SC


@pytest.fixture
def fresh(monkeypatch):
    monkeypatch.setenv(SC.ENV_ENGINE, "standin")            # no torch worker started by a test
    monkeypatch.setattr(C, "_MEMO", {"key": None, "memo": None})
    monkeypatch.setattr(C, "_WARMING", {"thread": None, "key": None, "done": None})
    monkeypatch.setattr(C, "archive_state", lambda home: "s1")
    monkeypatch.setattr(C, "start_pool", lambda: None)         # no measuring processes started by a test
    calls = []
    gate = threading.Event()

    def fake_fill_memo(home, memo, stop=None):
        calls.append(str(home))
        gate.wait(10)                       # the part that is not stopped (the tables)
        memo["read"] = len(calls)
        memo["records"] = 0
        for _k in range(100):               # the records, one at a time, stopped when a fill waits
            if stop is not None and stop():
                return {"stopped": "geom"}
            time.sleep(0.02)
            memo["records"] += 1
        return {"stopped": None}
    monkeypatch.setattr(C, "fill_memo", fake_fill_memo)
    yield calls, gate
    gate.set()
    SC.keep_warm(False)
    C.keep_pool(False)


def test_a_fill_during_the_warm_up_waits_for_it_and_never_reads_twice(fresh, tmp_path):
    calls, gate = fresh
    t = C.warm_archive(tmp_path)
    assert t is not None and C.warm_archive(tmp_path) is None            # one warm-up of a home at a time
    while not calls:
        time.sleep(0.01)
    got = {}

    def fill_like():
        with C.archive_memo(tmp_path, "s1") as memo:                     # what `fill._run` does before finding
            got["memo"] = dict(memo)
    f = threading.Thread(target=fill_like)
    f.start()
    time.sleep(0.3)
    assert f.is_alive() and "memo" not in got                            # it waits for the warm-up's memo
    gate.set()
    f.join(10)
    t.join(10)
    assert got["memo"]["read"] == 1 and calls == [str(tmp_path)]         # read once, by the warm-up
    assert got["memo"]["records"] < 100                                  # the warm-up let the waiting fill in early
    assert C._WARMING["done"]["state"] == "s1" and C._WARMING["done"]["stopped"] == "geom"
    assert C.memo_wanted() is False


def test_without_a_fill_waiting_the_warm_up_reads_everything(fresh, tmp_path):
    calls, gate = fresh
    gate.set()
    C.warm_archive(tmp_path).join(10)
    with C.archive_memo(tmp_path, "s1") as memo:
        assert memo["records"] == 100
    assert C._WARMING["done"]["stopped"] is None
    with C.archive_memo(tmp_path, "s2") as memo:                         # the archive changed: the next fill reads anew
        assert memo == {}


def test_the_start_returns_at_once(fresh, tmp_path):
    calls, gate = fresh
    t0 = time.time()
    F.warm_up(tmp_path)
    assert time.time() - t0 < 1.0
    assert SC._WARM["on"] is True
    gate.set()
    C._WARMING["thread"].join(10)
    assert calls == [str(tmp_path)]


def test_no_home_no_archive_warm_up(fresh):
    calls, _gate = fresh
    F.warm_up(None)
    assert C._WARMING["thread"] is None and calls == []


def test_a_failing_warm_up_leaves_the_fill_as_before(monkeypatch, tmp_path):
    monkeypatch.setattr(C, "_MEMO", {"key": None, "memo": None})
    monkeypatch.setattr(C, "_WARMING", {"thread": None, "key": None, "done": None})
    monkeypatch.setattr(C, "archive_state", lambda home: "s1")

    def broken(home, memo, stop=None):
        memo["half"] = True
        raise OSError("disk gone")
    monkeypatch.setattr(C, "fill_memo", broken)
    C.warm_archive(tmp_path).join(10)
    assert C._WARMING["done"] == {"error": "OSError: disk gone"}
    with C.archive_memo(tmp_path, "s1") as memo:
        assert memo == {}                   # nothing half read is left: the fill reads the archive as before


def test_the_warm_up_judges_the_master_files_on_their_own_shape(fresh, monkeypatch, tmp_path):
    from stc.floorplan import designfiles as DF
    calls, gate = fresh
    seen = []
    monkeypatch.setattr(C, "own_shape", lambda p, files, zones, home=None, state=None, log=None:
                        seen.append((files == DF.load(DF.master_dir()), str(home), state)) or {"way": "test"})
    gate.set()
    C.warm_archive(tmp_path).join(10)
    assert seen == [(True, str(tmp_path), "s1")] and C._WARMING["own_shape"] == {"way": "test"}


def test_one_judging_of_the_own_shape_for_two_callers(monkeypatch, tmp_path):
    store = tmp_path / "archive" / "facts.sqlite"
    store.parent.mkdir(parents=True)
    store.write_bytes(b"")
    monkeypatch.setattr(C, "store_path", lambda home=None: store)
    monkeypatch.setattr(C, "_inputs_key", lambda files, zones, home=None: {"stamp": "s", "fset": "f", "zkey": "z"})
    monkeypatch.setattr(C, "_own_rows", lambda cache, stamp, fset, zkey: (5, "sha"))
    judged = []

    def judge(out, files, zones, ahome, cache, ik, rows, d, f, key, t0, say):
        judged.append(key)
        time.sleep(0.3)
        d.mkdir(parents=True, exist_ok=True)
        f.write_text('{"format": "%s", "counts": {}, "interiors": {}}' % C.OWN_FORMAT, encoding="utf-8")
        out.update(computed=True, counts={}, interiors={})
        return out
    monkeypatch.setattr(C, "_own_judge", judge)
    res = []
    ts = [threading.Thread(target=lambda: res.append(C.own_shape(tmp_path / "p", {"criteria": []}, {}, home=tmp_path, state="s1")))
          for _ in range(2)]
    for t in ts:
        t.start()
    for t in ts:
        t.join(10)
    assert len(judged) == 1 and sorted(r["computed"] for r in res) == [False, True]     # the second read the first's
