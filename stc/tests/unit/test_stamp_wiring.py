"""T011 (H017): the dependency stamp in the provenance of every generated outcome: interiors (events), evaluations
(measuring-run records) and composed buildings (provenance.json)."""
from __future__ import annotations

import copy
import hashlib
import json

import pytest

from stc import config
from stc.archive import add as A
from stc.archive import provenance as P
from stc.archive.store import Store, canonical_bytes, tree_sha256
from stc.deps import check as DC
from stc.deps import stamp_cached, stamp_sha256
from stc.evals.measures import runs as RUNS

import neutral_rulesets as T

STAMP = {"lock_sha256": "a" * 64, "external": {}, "python": "3.12.0", "packages": {"stc": "0.1.0"}, "node": "v22.0.0"}
STAMP2 = dict(STAMP, lock_sha256="b" * 64)


# ---- interiors -----------------------------------------------------------------------------------------------------------

def _event(**kw):
    args = dict(brief_id="B30-3S", ruleset=T.resolve(T.PLAIN), who={"designer_kind": "agent", "model": "m", "tool": "t"},
                inputs={"apt_type": "2r"}, run={"run_id": "R1", "attempt": 1, "timestamp": "2026-10-15T12:00:00"}, project="C:/p")
    args.update(kw)
    return P.event(**args)


def test_event_without_a_stamp_argument_carries_the_current_stamp():
    ev = _event()
    st = ev["requirements"]["dependency_stamp"]
    assert st == stamp_cached()
    assert st["lock_sha256"] == hashlib.sha256((config.library_root() / "deps.lock.json").read_bytes()).hexdigest()
    assert set(st["external"]) == set(DC.load_lock()["external"])
    for key, e in st["external"].items():
        assert e["pin"] == DC.load_lock()["external"][key]["commit"]
    assert ev["quality"]["requirements.dependency_stamp"] == "recorded"


@pytest.mark.parametrize("mutate", ["missing", "empty", "not_a_dict"])
def test_add_rejects_an_event_without_the_dependency_stamp(tmp_path, mutate):
    ev = _event(stamp=STAMP)
    bad = copy.deepcopy(ev)
    if mutate == "missing":
        del bad["requirements"]["dependency_stamp"]
    elif mutate == "empty":
        bad["requirements"]["dependency_stamp"] = {}
    else:
        bad["requirements"]["dependency_stamp"] = "abc"
    home = tmp_path / "home"
    with pytest.raises(A.AddError, match="dependency_stamp"):
        A.add(home, {"layout": []}, bad)
    assert not home.exists() or tree_sha256(home) == {}


def test_stamp_cached_is_one_stamp_per_process_and_stamp_sha256_is_canonical():
    a, b = stamp_cached(), stamp_cached()
    assert a == b and a is not b                 # a copy: a caller cannot change the cached one
    assert stamp_sha256(a) == hashlib.sha256(canonical_bytes(a)).hexdigest()
    assert stamp_sha256(STAMP) != stamp_sha256(STAMP2)


# ---- evaluations ---------------------------------------------------------------------------------------------------------

class _Rec:
    """A table-like stand-in: `keys()` is the set of keys already present."""
    def __init__(self, have):
        self._have = set(have)

    def keys(self):
        return self._have


def test_new_keys_lists_only_lines_not_yet_in_the_table():
    t = _Rec({"a", "b"})
    assert RUNS.new_keys(t, [{"pl_id": k} for k in "abcd"], lambda r: r["pl_id"]) == ["c", "d"]


def test_measure_run_record_is_written_once_per_stamp_and_lines_stay_untouched(tmp_path):
    st = Store(tmp_path / "archive")
    keys = [hashlib.sha256(str(i).encode()).hexdigest() for i in range(5)]
    with st.lock:
        rows = RUNS.record(st, STAMP, {"geom@abc": keys[:3], "furn@def": keys[:2], "qual@ghi": []}, kind="import", time="2026-10-15T10:00:00")
    assert [r["family_version"] for r in rows] == ["furn@def", "geom@abc"]        # nothing appended: no record
    assert {r["stamp_sha256"] for r in rows} == {stamp_sha256(STAMP)}
    assert (tmp_path / "archive" / "blobs" / stamp_sha256(STAMP)).is_file()
    before = tree_sha256(tmp_path / "archive")
    st2 = Store(tmp_path / "archive")
    with st2.lock:                                                                  # the same run again: identical, writes nothing new
        RUNS.record(st2, STAMP, {"geom@abc": keys[:3], "furn@def": keys[:2]}, kind="import", time="2026-10-16T10:00:00")
    assert tree_sha256(tmp_path / "archive") == before
    # a later run under another stamp appends other lines
    st3 = Store(tmp_path / "archive")
    with st3.lock:
        RUNS.record(st3, STAMP2, {"geom@abc": keys[3:]}, kind="first_query", time="2026-10-17T10:00:00")
    root = tmp_path / "archive"
    assert RUNS.stamp_of(root, "geom@abc", keys[0])["stamp"] == STAMP
    assert RUNS.stamp_of(root, "geom@abc", keys[4])["stamp"] == STAMP2
    assert RUNS.stamp_of(root, "geom@abc", keys[4])["kind"] == "first_query"
    assert RUNS.stamp_of(root, "furn@def", keys[4]) is None                          # not measured under any record: unknown
    assert RUNS.stamp_of([tmp_path / "nowhere", root], "furn@def", keys[1])["stamp"] == STAMP


def test_measure_run_record_tolerates_a_dry_store(tmp_path):
    st = Store(tmp_path / "archive", dry=True)
    rows = RUNS.record(st, STAMP, {"geom@abc": ["k" * 64]}, kind="import")
    assert len(rows) == 1 and not (tmp_path / "archive").exists()


def test_measures_step_and_library_call_the_run_record():
    """The two places that append measure lines (the import's step 8 and first-query measuring) record the stamp."""
    for rel in ("src/stc/evals/library.py",):
        text = (config.library_root() / rel).read_text(encoding="utf-8")
        assert "RUNS.record(" in text and "RUNS.new_keys(" in text, rel


def test_carry_gives_the_archive_the_run_records_of_exactly_the_moved_lines(tmp_path):
    cache, arch = tmp_path / "cache", tmp_path / "archive"
    keys = [hashlib.sha256(str(i).encode()).hexdigest() for i in range(4)]
    cs = Store(cache)
    with cs.lock:
        RUNS.record(cs, STAMP, {"geom@abc": keys}, kind="first_query", time="2026-10-15T10:00:00")
    a = Store(arch)
    rows = RUNS.carry(cache, a, {"geom@abc": keys[:2]})
    assert len(rows) == 1 and rows[0]["added"] == 2 and rows[0]["kind"] == "first_query" and rows[0]["time"] == "2026-10-15T10:00:00"
    assert RUNS.stamp_of(arch, "geom@abc", keys[1])["stamp"] == STAMP
    assert RUNS.stamp_of(arch, "geom@abc", keys[3]) is None                    # not moved: the archive does not claim it
    assert RUNS.carry(cache, a, {"geom@abc": keys[:2]}) == []                   # idempotent
    assert RUNS.carry(cache, a, {}) == [] and RUNS.carry(cache, a, {"qual@x": keys}) == []


def test_two_families_with_the_same_keys_share_the_key_blob(tmp_path):
    """geom, furn and qual of one run append the same pl_ids: one blob, one meta, three rows (regression of H017)."""
    st = Store(tmp_path / "archive")
    keys = [hashlib.sha256(str(i).encode()).hexdigest() for i in range(3)]
    with st.lock:
        rows = RUNS.record(st, STAMP, {"geom@a": keys, "furn@b": keys, "qual@c": keys}, kind="first_query")
    assert len(rows) == 3 and len({r["keys_blob"] for r in rows}) == 1
