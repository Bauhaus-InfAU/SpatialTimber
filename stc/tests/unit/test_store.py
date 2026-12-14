"""Unit tests of stc.archive.store: canonical bytes, write-once files, append-only tables, the archive lock."""
from __future__ import annotations

import json
import os
import time

import pytest

from stc.archive.store import (ArchiveLock, ImmutableConflict, LockError, Store, canonical_bytes, canonical_line,
                               sha256_bytes, tree_sha256)


def test_canonical_bytes_sorted_compact_utf8():
    obj = {"b": 1, "a": {"z": [1, 2.5, None], "y": "Größe"}, "c": True}
    b = canonical_bytes(obj)
    assert b == '{"a":{"y":"Größe","z":[1,2.5,null]},"b":1,"c":true}'.encode("utf-8")
    assert b"\r" not in b and b" " not in b
    assert json.loads(b.decode("utf-8")) == obj


def test_canonical_line_lf_only_and_cr_escaped():
    line = canonical_line({"t": "a\r\nb"})
    assert line.endswith(b"\n") and line.count(b"\n") == 1
    assert b"\r" not in line            # a CR inside a string is escaped, never written raw
    assert json.loads(line) == {"t": "a\r\nb"}


def test_canonical_rejects_nan():
    with pytest.raises(ValueError):
        canonical_bytes({"x": float("nan")})


def test_canonical_is_independent_of_insertion_order():
    assert canonical_bytes({"a": 1, "b": 2}) == canonical_bytes({"b": 2, "a": 1})


def test_write_once_same_bytes_noop_other_bytes_conflict(tmp_path):
    st = Store(tmp_path / "archive")
    with st.lock:
        assert st.put_json("drawings/ab/abc.json", {"x": 1}) is True
        assert st.put_json("drawings/ab/abc.json", {"x": 1}) is False
        with pytest.raises(ImmutableConflict):
            st.put_json("drawings/ab/abc.json", {"x": 2})
    assert (tmp_path / "archive" / "drawings" / "ab" / "abc.json").read_bytes() == b'{"x":1}\n'
    assert not list((tmp_path / "archive").rglob("*.tmp"))


def test_blob_is_addressed_by_sha256_of_its_bytes(tmp_path):
    st = Store(tmp_path / "a")
    with st.lock:
        sha, written = st.put_blob(b"hello\n", {"kind": "test"})
        assert written and sha == sha256_bytes(b"hello\n")
        assert st.put_blob(b"hello\n", {"kind": "test"}) == (sha, False)
    assert (tmp_path / "a" / "blobs" / sha).read_bytes() == b"hello\n"
    meta = json.loads((tmp_path / "a" / "blobs" / f"{sha}.meta.json").read_bytes())
    assert meta == {"bytes": 6, "kind": "test", "sha256": sha}


def test_table_appends_only_new_keys_and_survives_reopen(tmp_path):
    st = Store(tmp_path / "a")
    rows = [{"id": "x", "v": 1}, {"id": "y", "v": 2}, {"id": "x", "v": 3}]
    with st.lock:
        assert st.table("tables/t.jsonl", lambda r: r["id"]).append(rows) == 2
        assert st.table("tables/t.jsonl", lambda r: r["id"]).append(rows) == 0       # a new Table reads the file
        assert st.table("tables/t.jsonl", lambda r: r["id"]).append([{"id": "z", "v": 0}]) == 1
    data = (tmp_path / "a" / "tables" / "t.jsonl").read_bytes()
    assert data == b'{"id":"x","v":1}\n{"id":"y","v":2}\n{"id":"z","v":0}\n'


def test_sharded_table_key_unique_across_shards(tmp_path):
    st = Store(tmp_path / "a")
    rows = [{"id": "1", "t": "2026-10-01"}, {"id": "2", "t": "2026-11-02"}]
    with st.lock:
        t = st.sharded("tables/occ", lambda r: r["id"], lambda r: r["t"][:7])
        assert t.append(rows) == 2
        t2 = st.sharded("tables/occ", lambda r: r["id"], lambda r: r["t"][:7])
        assert t2.append([{"id": "1", "t": "2026-12-01"}]) == 0
    assert sorted(p.name for p in (tmp_path / "a" / "tables" / "occ").iterdir()) == ["2026-10.jsonl", "2026-11.jsonl"]


def test_write_outside_lock_is_refused(tmp_path):
    st = Store(tmp_path / "a")
    with pytest.raises(LockError):
        st.put_json("x.json", {})
    with pytest.raises(LockError):
        st.table("tables/t.jsonl", lambda r: r["id"]).append([{"id": 1}])


def test_dry_store_writes_nothing_but_counts(tmp_path):
    st = Store(tmp_path / "a", dry=True)
    assert st.put_json("x.json", {"a": 1}) is True
    assert st.put_json("x.json", {"a": 1}) is False
    assert st.table("tables/t.jsonl", lambda r: r["id"]).append([{"id": 1}]) == 1
    assert not (tmp_path / "a").exists()
    assert st.counts == {"files_written": 1, "files_same": 1, "lines_appended": 1}


def test_lock_is_exclusive_and_released(tmp_path):
    p = tmp_path / "a" / ".lock"
    with ArchiveLock(p) as lk:
        assert lk.held and p.exists()
        with pytest.raises(TimeoutError):
            ArchiveLock(p, timeout=0.2).acquire()
    assert not p.exists()
    with ArchiveLock(p, timeout=0.5):
        pass


def test_stale_lock_is_broken(tmp_path):
    p = tmp_path / ".lock"
    p.write_text("12345 2026-10-13T00:00:00")
    old = time.time() - 1000
    os.utime(p, (old, old))
    with ArchiveLock(p, timeout=1, stale=300) as lk:
        assert lk.held
    assert not p.exists()


def test_tree_sha256_skips_lock(tmp_path):
    (tmp_path / "d").mkdir()
    (tmp_path / "d" / "f.json").write_bytes(b"{}\n")
    (tmp_path / ".lock").write_bytes(b"x")
    t = tree_sha256(tmp_path)
    assert list(t) == ["d/f.json"]
