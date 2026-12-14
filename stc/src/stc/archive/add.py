"""`stc archive add`: one drawing with its occurrence (and so its provenance event), written under the archive lock.

The drawing is given either as an archive drawing record (format 1, with `hash`; the hash is recomputed and must match)
or as a layout in the canonical frame of an outline key (`outline_key`, `grid`, `legend`, optional `doors`; the record is
built with `archive_lib.canonical`). The event is a schema-1 provenance event (`stc.archive.provenance.event`); a drawing
without one, or with an incomplete one, is rejected and nothing is written. The shape the drawing belongs to must be in
the archive (`shapes/`): shapes come with the briefs, not with a drawing.

Idempotent: the drawing is content-addressed and the occurrence id is the sha256 of the drawing hash, the shape, the
symmetry and the event, so adding the same drawing and event again writes nothing.
"""
from __future__ import annotations

import json
import re
from collections import Counter
from pathlib import Path

from ..core import doorwall, drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
from . import provenance as P
from .store import ArchiveLock, Store, canonical_bytes, sha256_bytes

SOURCE_ARCHIVE = "stc_add"
DRAWING_FIELDS = ("hash", "layout_hash", "format", "outline_key", "W", "H", "symmetries", "apt_type", "doors_known",
                  "malformed", "malformed_reason", "layout", "room_types")


class AddError(ValueError):
    pass


def archive_root(home) -> Path:
    """`<STC_HOME>/archive`, always. A home may itself be named `archive` (the hub's archive repository, H13); an older
    rule took such a home for the archive folder and read and wrote the wrong folder (found in the R6 dry run)."""
    return Path(home) / "archive"


def _load(x):
    if isinstance(x, (str, Path)):
        return json.loads(Path(x).read_text(encoding="utf-8"))
    return x


def _canon_layout(layout: dict) -> dict:
    return {"grid": layout["grid"], "legend": layout.get("legend") or {}, "doors": layout.get("doors") or []}


def drawing_record(doc: dict, apt_type: str | None = None) -> dict:
    """The format-1 drawing record of `doc` (a record or a layout), hash recomputed with the vendored `archive_lib`."""
    A = drawing_keys
    if "hash" in doc and "layout" in doc:
        from .importer import drawings as D
        c = D.recompute(doc)
        bad = [k for k, a, b in (("hash", c["hash"], doc["hash"]), ("layout_hash", c["layout_hash"], doc["layout_hash"]),
                                 ("layout", c["layout"], doc["layout"]), ("symmetries", c["syms"], doc["symmetries"]),
                                 ("malformed", c["malformed"], doc["malformed"])) if a != b]
        if bad:
            raise AddError(f"the drawing's {', '.join(bad)} do not match its layout (recomputed hash {c['hash']})")
        rec = {k: doc[k] for k in DRAWING_FIELDS}
        if apt_type is not None and rec["apt_type"] is None:
            rec["apt_type"] = apt_type
        return rec
    for k in ("outline_key", "grid"):
        if k not in doc:
            raise AddError(f"a drawing needs a record (hash, layout, ...) or a layout (outline_key, grid, legend); {k} missing")
    doors_known = bool(doc.get("doors_known", "doors" in doc))
    key = doc["outline_key"]
    c = A.canonical(_canon_layout(doc), key, doors_known)
    W, H, _ = A.key_raster(key)
    return {"hash": c["hash"], "layout_hash": c["layout_hash"], "format": 1, "outline_key": key, "W": W, "H": H,
            "symmetries": c["syms"], "apt_type": doc.get("apt_type", apt_type), "doors_known": doors_known,
            "malformed": c["malformed"], "malformed_reason": c["malformed_reason"], "layout": c["layout"],
            "room_types": dict(sorted(Counter(c["layout"]["legend"].values()).items()))}


def _shard(t: str | None) -> str:
    return t[:7] if t and re.match(r"^\d{4}-\d{2}", t) else "undated"


def occurrence_record(rec: dict, ev: dict, shape_id: str, sym: str) -> dict:
    """The occurrence line of a drawing added with `ev` (same sections as an imported occurrence)."""
    occ_id = sha256_bytes(canonical_bytes({"hash": rec["hash"], "shape_id": shape_id, "sym": sym, "event": ev}))[:20]
    req = ev["requirements"]
    rs = {"id": req["rule_set_id"], "hash": req["rule_set_hash"]}
    return {
        "provenance_schema": P.SCHEMA, "occ_id": occ_id, "archive": SOURCE_ARCHIVE, "time": ev["time"], "time_source": "event",
        "hash": rec["hash"], "layout_hash": rec["layout_hash"], "malformed": rec["malformed"], "shape_id": shape_id, "sym": sym,
        "ctx_hash": None, "frame_to_canonical": None, "record": None, "kind": "added", "source": "stc archive add",
        "source_ref": None, "line": None,
        **{s: ev[s] for s in P.SECTIONS}, "quality": ev["quality"], "project": ev["project"],
        "design_time_ruleset": {"id": rs["id"], "base": rs, "adds": [], "effective": {"id": rs["id"], "hash": rs["hash"], "gate": []}},
        "protocol": None, "design_time_check": None, "run_error": None, "first_archived": None, "quality_import": {},
        "event": {"event_id": ev["event_id"], "event_type": ev["event_type"]}, "log": None,
    }


def add(home, drawing, event, shape_id: str | None = None, sym: str | None = None, check: bool = False) -> dict:
    """Write `drawing` and its occurrence into `<home>/archive`. Returns what was written: `{"hash", "occ_id",
    "drawing_written", "occurrence_added"}`. `check=True` validates and writes nothing."""
    ev = _load(event)
    if not ev:
        raise AddError("no provenance event: a drawing is archived only with the event that says how it was made")
    try:
        P.validate_event(ev)
    except P.ProvenanceError as e:
        raise AddError(f"provenance event rejected: {e}") from e
    doc = _load(drawing)
    root = archive_root(home)
    rec = drawing_record(doc, (ev.get("inputs") or {}).get("apt_type"))
    sid = shape_id or (ev.get("inputs") or {}).get("shape_id")
    if not sid or not re.fullmatch(r"[0-9a-f]{64}", sid):
        raise AddError(f"the shape id (sh1, 64 hex) is missing: pass it or set inputs.shape_id of the event (got {sid!r})")
    if not (root / Store.shape_rel(sid)).is_file():
        raise AddError(f"shape {sid} is not in the archive ({root / Store.shape_rel(sid)})")
    sy = sym or (ev.get("inputs") or {}).get("sym") or "id"
    if sy not in rec["symmetries"]:
        raise AddError(f"symmetry {sy!r} is not one of the drawing's symmetries {rec['symmetries']}")
    occ = occurrence_record(rec, ev, sid, sy)
    res = {"hash": rec["hash"], "occ_id": occ["occ_id"], "drawing_written": False, "occurrence_added": False, "shape_id": sid}
    if check:
        return res
    st = Store(root)
    with st.lock:
        res["drawing_written"] = st.put_drawing(rec)
        n = st.sharded("tables/occurrences", lambda o: o["occ_id"], lambda o: _shard(o.get("time"))).append([occ])
        res["occurrence_added"] = bool(n)
    return res
