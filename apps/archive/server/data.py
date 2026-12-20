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

from stc.archive.interiors import (CRITERIA_KEYS, G, PANEL_M, ROOM_NAME, TYPES, _num, furniture_of, outline_key,  # noqa: F401
                       plan_of, read_store, summary_row, wall_runs)


def home() -> Path:
    """The archive's home: STC_HOME, else the hub's `archive` folder."""
    h = os.environ.get("STC_HOME")
    return Path(h) if h else Path(__file__).resolve().parents[3] / "archive"


def store_path() -> Path:
    return home() / "archive" / "facts.sqlite"


def _jsonl(path: Path):
    if path.is_file():
        for ln in path.read_text(encoding="utf-8").splitlines():
            if ln.strip():
                yield json.loads(ln)


def studio_made(h: Path, ids: set) -> dict:
    """{interior id: how it was made} for the interiors that came into the archive from the Design Studio alone: every
    occurrence of the drawing is one the studio's archive addition wrote (`stc archive add` with `inputs.studio`, brief
    id `studio-next:...`; the studio's archive fill uses the same path). The archive's own interiors (the imported design
    archives and the refill runs) are not listed. A facts id is the drawing's hash or its doors-snapped version
    (`stc.floorplan.compliance.archive_interiors`), so the lineage maps the version back to the drawing.
    Each entry: {designer: agent|human, model, time (the event's)} from the provenance event (the project's name stays out:
    it is the studio's working name, not public)."""
    root = h / "archive" / "tables"
    parent = {}
    for ln in _jsonl(root / "lineage.jsonl"):
        if ln.get("relation") == "doors_snapped":
            c, p = (ln.get("child") or {}).get("hash"), (ln.get("parent") or {}).get("hash")
            if c and p:
                parent[c] = p
    occ: dict = {}
    for f in sorted((root / "occurrences").glob("*.jsonl")) if (root / "occurrences").is_dir() else []:
        for o in _jsonl(f):
            occ.setdefault(o.get("hash"), []).append(o)

    def studio(o):
        return (o.get("archive") == "stc_add" and isinstance((o.get("inputs") or {}).get("studio"), dict)) \
            or str((o.get("inputs") or {}).get("brief_id") or o.get("brief_id") or "").startswith("studio-next:")

    out = {}
    for iid in ids:
        os_ = occ.get(iid) or occ.get(parent.get(iid)) or []
        if os_ and all(studio(o) for o in os_):
            o = min(os_, key=lambda o: o.get("time") or "~")
            who = o.get("who") or {}
            out[iid] = {"designer": "human" if who.get("designer_kind") == "human" else "agent",
                        "model": who.get("model"), "time": o.get("time")}
    return out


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
                if got.get("sig") == sig and got.get("version") == 4:
                    self._set(got["records"], got["meta"])
                    return self
            except Exception:  # noqa: BLE001  (rebuilt below)
                pass
        # the store as stc reads it for the shared rows: the standard's facts, or another criteria set's where only that
        # set reads the plan, with the sets each interior meets and was judged under (`interiors.read_store`)
        records, meta = read_store()
        self.state_dir.mkdir(parents=True, exist_ok=True)
        tmp = cache.with_suffix(".tmp")
        with open(tmp, "wb") as f:
            pickle.dump({"sig": sig, "version": 4, "records": records, "meta": meta}, f, protocol=pickle.HIGHEST_PROTOCOL)
        os.replace(tmp, cache)
        self._set(records, meta)
        return self

    def _set(self, records: dict, meta: dict) -> None:
        self.records = records
        made = studio_made(home(), set(records))
        self.meta = {**meta, "studio_made": len(made)}
        rows = [summary_row(iid, r) for iid, r in records.items()]
        rows = [r for r in rows if r is not None]
        for r in rows:
            r.update({k: records[r["id"]].get(k) for k in CRITERIA_KEYS})
            if r["id"] in made:
                r["made"] = made[r["id"]]
        rows.sort(key=lambda r: r["id"])
        self.rows = rows
        # what Match places on an outline: only plans that meet the project standard, as Layout and Mix (2026-12-20)
        self.match_rows = [r for r in rows if "standard" in (r.get("meets") or [])]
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
        got = furniture_of(rec["brief"], rec["plan"], rec.get("under"))
        stored = (((rec["meas"] or {}).get("apartment") or {}).get("furn2") or {}).get("score")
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
