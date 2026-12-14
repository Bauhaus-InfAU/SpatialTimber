"""H22: the one store of facts (`compliance.FactsStore`, SQLite) is read and written by several processes at once: the
studio, the archive app, the layout and mix workers. Four processes write and read the same file together; none gets
"database is locked" and every row arrives."""
from __future__ import annotations

import multiprocessing as mp
import sqlite3

from stc.floorplan import compliance as CO

PROCS, ROWS = 4, 60


def _writer(path: str, who: int) -> str | None:
    try:
        st = CO.FactsStore(path)
        for i in range(ROWS):
            st.put_list(f"{who}-{i}", {"who": who, "i": i})       # INSERT OR REPLACE, committed at once
            assert st.get_list(f"{who}-{i}") == {"who": who, "i": i}
            st.keys("s", "f", "z")                                # a read between the writes
        st.close()
        return None
    except Exception as e:  # noqa: BLE001
        return f"{type(e).__name__}: {e}"


def test_four_processes_write_and_read_one_store(tmp_path):
    p = tmp_path / "facts.sqlite"
    CO.FactsStore(p).close()
    with mp.get_context("spawn").Pool(PROCS) as pool:
        errors = pool.starmap(_writer, [(str(p), w) for w in range(PROCS)])
    assert errors == [None] * PROCS
    con = sqlite3.connect(str(p))
    assert con.execute("SELECT count(*) FROM lists").fetchone()[0] == PROCS * ROWS
    assert con.execute("PRAGMA journal_mode").fetchone()[0] == "delete"
    con.close()


def test_a_writer_waits_for_a_held_lock_instead_of_failing(tmp_path):
    """A write lock held for a while (as the bulk build held it across 20 measurements before H22) makes the others wait
    (`timeout` 60 s), not fail."""
    p = tmp_path / "facts.sqlite"
    hold = CO.FactsStore(p)
    hold.db.execute("INSERT OR REPLACE INTO lists VALUES ('held', 'now', x'00')")     # the transaction stays open
    with mp.get_context("spawn").Pool(1) as pool:
        res = pool.apply_async(_writer, (str(p), 9))
        import time
        time.sleep(2.0)
        hold.commit()
        assert res.get(timeout=120) is None
    hold.close()
