"""The archive as the app reads it: every measured interior of the archive's facts store, read-only.

Two forms:
- `summary` rows for the Explore screen's plot (one small dict per interior, all of them at once);
- `interior(id)`: one interior's plan in metres (y up, the engine's frame) as the shared plan drawing needs it: the clear
  rooms (inside the walls, the engine's own `stc.plan2.clear_room`), windows, doors, the outline's wall runs with their
  kinds, and the stored measures (area per room, furniture score per room).

Nothing is written to the archive. The parsed index is kept in memory; a pickle under `.state/` makes later starts fast.
"""
from __future__ import annotations

import json
import os
import pickle
import sqlite3
import threading
import zlib
from pathlib import Path

from stc.archive.interiors import (G, PANEL_M, ROOM_NAME, TYPES, _num, furniture_of, outline_key, plan_of,  # noqa: F401
                       summary_row, wall_runs)


def home() -> Path:
    """The archive's home: STC_HOME, else the hub's `archive` folder."""
    h = os.environ.get("STC_HOME")
    return Path(h) if h else Path(__file__).resolve().parents[3] / "archive"


def store_path() -> Path:
    return home() / "archive" / "facts.sqlite"


def _dec(blob):
    try:
        blob = zlib.decompress(blob)
    except Exception:  # noqa: BLE001  (stored plain)
        pass
    return json.loads(blob)


class Archive:
    def __init__(self, state_dir: Path):
        self.state_dir = Path(state_dir)
        self.lock = threading.Lock()
        self.rows: list[dict] = []
        self.by_id: dict[str, dict] = {}
        self.records: dict[str, dict] = {}     # id -> the stored record (brief, plan, meas), parsed
        self.plans: dict[str, dict] = {}       # id -> plan for the drawing (built on demand)
        self.meta: dict = {}

    # ------------------------------------------------------------------------------------------------ loading --
    def load(self) -> "Archive":
        src = store_path()
        st = src.stat()
        sig = f"{st.st_size}:{int(st.st_mtime)}"
        cache = self.state_dir / "archive_index.pkl"
        if cache.is_file():
            try:
                with open(cache, "rb") as f:
                    got = pickle.load(f)
                if got.get("sig") == sig and got.get("version") == 3:
                    self._set(got["records"], got["meta"])
                    return self
            except Exception:  # noqa: BLE001  (rebuilt below)
                pass
        con = sqlite3.connect(f"file:{src.as_posix()}?mode=ro", uri=True)
        try:
            q = "select f.interior, f.shape, f.stamp, f.fset, f.zones, ct.data from facts f join content ct on ct.ckey = f.ckey"
            records = {}
            stamps = set()
            for iid, shape, stamp, fset, zones, blob in con.execute(q):
                J = _dec(blob)
                records[iid] = {"shape": shape, "brief": J["brief"], "plan": J["plan"], "meas": J["meas"]["m"]}
                stamps.add((stamp, fset, zones))
        finally:
            con.close()
        meta = {"interiors": len(records), "facts": [list(s) for s in sorted(stamps)]}
        self.state_dir.mkdir(parents=True, exist_ok=True)
        tmp = cache.with_suffix(".tmp")
        with open(tmp, "wb") as f:
            pickle.dump({"sig": sig, "version": 3, "records": records, "meta": meta}, f, protocol=pickle.HIGHEST_PROTOCOL)
        os.replace(tmp, cache)
        self._set(records, meta)
        return self

    def _set(self, records: dict, meta: dict) -> None:
        self.records = records
        self.meta = meta
        rows = [summary_row(iid, r) for iid, r in records.items()]
        rows = [r for r in rows if r is not None]
        rows.sort(key=lambda r: r["id"])
        self.rows = rows
        self.by_id = {r["id"]: r for r in rows}

    # ------------------------------------------------------------------------------------------------ summary --
    outline_key = staticmethod(outline_key)

    def _summary(self, iid: str, rec: dict) -> dict | None:
        return summary_row(iid, rec)

    # ------------------------------------------------------------------------------------------------ furniture --
    def furniture(self, iid: str) -> dict | None:
        """The furniture of one interior: the Furnisher run again on the stored plan by the archive's own code
        (`stc.floorplan.tools.run_measure`, the request the stored score was measured with), its pieces' linework in the
        plan's metres. Kept under `.state/furniture/` (the stored facts hold the scores, not the pieces)."""
        rec = self.records.get(iid)
        if rec is None:
            return None
        f = self.state_dir / "furniture" / f"{iid}.json"
        if f.is_file():
            try:
                got = json.loads(f.read_text(encoding="utf-8"))
                if got.get("version") == 2:
                    return got
            except ValueError:
                pass
        got = furniture_of(rec["brief"], rec["plan"])
        stored = ((rec["meas"].get("apartment") or {}).get("furn2") or {}).get("score")
        out = {"id": iid, "version": 2, **got, "stored_score": stored}
        f.parent.mkdir(parents=True, exist_ok=True)
        tmp = f.with_suffix(".tmp")
        tmp.write_text(json.dumps(out), encoding="utf-8")
        os.replace(tmp, f)
        return out

    # ------------------------------------------------------------------------------------------------ one plan --
    def interior(self, iid: str) -> dict | None:
        """The plan of one interior for the drawing, with its stored measures (module docstring)."""
        with self.lock:
            got = self.plans.get(iid)
        if got is not None:
            return got
        rec = self.records.get(iid)
        if rec is None:
            return None
        out = plan_of(rec)
        out["summary"] = self.by_id.get(iid)
        with self.lock:
            self.plans[iid] = out
        return out
