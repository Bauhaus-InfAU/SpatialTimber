"""Floor's options kept with the project (T028, H352; H341's leftover b).

A Generate of Floor runs in the page (her worker, 27 to 80 s) and its options with their scores lived only in the page:
after a reload a Run whose Floor was out of date only by its shares had to generate again. The page now keeps the last
Generate's options here once the server ranked them, and reads them back when the project opens: when the building is
the one they were generated on (the same inputs, compared whole), the options, their order and scores come back without
a Generate and a Run takes the first of them by the shares (as it does in the page that generated them).

    floor_kept.json   this module only: {format, at, building (the inputs generated on), snapshot (her catalog's snapshot,
                      as her worker sent it), options (the option refs in their order), scores ([[key, score], ...]),
                      ranking ("ranked" or "best": every score in, or the first certain)}

One file, the last Generate only (a new one replaces it). Routes: `floor_kept_write {folder, building, snapshot, options,
scores, ranking?}` -> {at, options}; `floor_kept_read {folder}` -> {kept: the file, or null}. The page compares the
building itself (`useBuilding`): the server keeps what it is given and never judges whether it is still of use.
"""
from __future__ import annotations

import json
from pathlib import Path

from . import formats as FM
from . import project as PJ

PREFIX = PJ.PREFIX
FILE = "floor_kept.json"
FORMAT = "stc-studio-floor-kept@1"
MAX_BYTES = 40 * 1024 * 1024


class KeptError(ValueError):
    pass


def write(p, building, snapshot, options, scores, ranking="ranked") -> dict:
    if not isinstance(building, dict):
        raise KeptError("building must be the building's inputs")
    if snapshot is None:
        raise KeptError("snapshot is needed (her catalog's snapshot)")
    if not isinstance(options, list) or not options or not all(isinstance(o, dict) and isinstance(o.get("key"), str) for o in options):
        raise KeptError("options must be the option refs, each with its key")
    if not isinstance(scores, list) or not all(isinstance(x, list) and len(x) == 2 and isinstance(x[0], str) for x in scores):
        raise KeptError("scores must be [[key, score], ...]")
    if ranking not in ("ranked", "best"):
        raise KeptError("ranking must be ranked or best")
    doc = {"format": FORMAT, "at": PJ.now(), "building": building, "snapshot": snapshot, "options": options,
           "scores": scores, "ranking": ranking}
    data = (json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
    if len(data) > MAX_BYTES:
        raise KeptError(f"the options are too large to keep ({len(data) // 1024 // 1024} MB)")
    PJ.write_bytes(Path(p) / FILE, data)
    return {"at": doc["at"], "options": len(options)}


def read(p) -> dict:
    doc = PJ.read_json(Path(p) / FILE)
    if not isinstance(doc, dict) or not FM.same(doc.get("format"), FORMAT):
        return {"kept": None}
    return {"kept": doc}


def _floor_kept_write(query, body):
    b = body or {}
    p = PJ.body_project(b)
    try:
        return 200, write(p, b.get("building"), b.get("snapshot"), b.get("options"), b.get("scores"), b.get("ranking", "ranked"))
    except KeptError as e:
        return 400, {"error": str(e)}


def _floor_kept_read(query, body):
    return 200, read(PJ.body_project(body))


ROUTES = {("POST", PREFIX + "floor_kept_write"): _floor_kept_write,
          ("POST", PREFIX + "floor_kept_read"): _floor_kept_read}
