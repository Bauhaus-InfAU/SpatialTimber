"""The shared rows' store signature follows what the rows read, not the file's time (stc.archive.interiors.store_sig).

A write to facts.sqlite that the rows do not read (a studio Run's facts, a health check, another list) leaves the rows
"ready"; a change the rows do read (a standard fact's content key, a judgement, an added interior) makes them stale.
"""
from __future__ import annotations

import json
import os
import sqlite3

import pytest

from stc.archive import interiors as I


@pytest.fixture()
def store(tmp_path, monkeypatch):
    """A facts file that is really written (its size and time move) and the records the rows read of it."""
    db = tmp_path / "facts.sqlite"
    con = sqlite3.connect(db)
    con.execute("create table other (k text, v text)")
    con.commit()
    con.close()
    state = {"records": {
        "a": {"ckey": "ck-a", "under": None, "meets": ["standard"], "judged": ["standard", "bavaria-wfb-2023"]},
        "b": {"ckey": "ck-b", "under": "bavaria-wfb-2023", "meets": ["bavaria-wfb-2023"], "judged": ["standard", "bavaria-wfb-2023"]},
    }, "reads": 0}

    def read_store(ckeys_only=False):
        assert ckeys_only
        state["reads"] += 1
        return json.loads(json.dumps(state["records"])), {}

    monkeypatch.setattr(I, "facts_path", lambda: db)
    monkeypatch.setattr(I, "read_store", read_store)
    monkeypatch.setattr(I, "_tools_id", lambda: "tools0")
    monkeypatch.setenv("STC_ARCHIVE_ROWS", str(tmp_path / "rows"))
    I._SIG.clear()
    return db, state


def _write(db, k="x"):
    """A write the rows do not read: another table of the store; its time is moved on as well."""
    con = sqlite3.connect(db)
    con.execute("insert into other values (?, ?)", (k, "y" * 5000))
    con.commit()
    con.close()
    st = db.stat()
    os.utime(db, ns=(st.st_atime_ns, st.st_mtime_ns + 10_000_000_000))


def _built(tmp_path):
    """A rows file for the store as it is now (what build_rows would write)."""
    I._write(I.rows_path(), {"version": I.ROWS_VERSION, "store": I.store_sig(), "tools": "tools0", "built": "now",
                             "meta": {}, "rows": []})


def test_a_write_the_rows_do_not_read_keeps_them_ready(store, tmp_path):
    db, state = store
    sig = I.store_sig()
    _built(tmp_path)
    assert I.rows(build=False, stale_ok=True)["state"] == "ready"
    size, mtime = db.stat().st_size, db.stat().st_mtime_ns
    _write(db)
    assert (db.stat().st_size, db.stat().st_mtime_ns) != (size, mtime)
    assert I.store_sig() == sig
    assert I.rows(build=False, stale_ok=True)["state"] == "ready"


def test_the_store_is_read_again_only_when_the_file_moves(store):
    db, state = store
    I.store_sig()
    I.store_sig()
    assert state["reads"] == 1
    _write(db)
    I.store_sig()
    assert state["reads"] == 2


@pytest.mark.parametrize("change", ["fact", "judgement", "met", "measured_under", "added", "removed"])
def test_a_change_the_rows_read_makes_them_stale(store, tmp_path, change):
    db, state = store
    sig = I.store_sig()
    _built(tmp_path)
    rec = state["records"]
    if change == "fact":
        rec["a"]["ckey"] = "ck-a2"
    elif change == "judgement":
        rec["a"]["judged"] = ["standard"]
    elif change == "met":
        rec["b"]["meets"] = []
    elif change == "measured_under":
        rec["b"]["under"] = None
    elif change == "added":
        rec["c"] = {"ckey": "ck-c", "under": None, "meets": [], "judged": []}
    else:
        del rec["b"]
    _write(db)
    assert I.store_sig() != sig
    assert I.rows(build=False, stale_ok=True)["state"] == "stale"
