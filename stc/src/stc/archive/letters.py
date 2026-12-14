"""The room letters of a drawing as it was checked (decisions AR21, AR23; H008).

The archive stores every drawing with canonical room letters (`archive_lib.relabel`: a, b, c, ... in order of first
appearance in the canonical frame). E12 breaks ties by the room letter: the entrance room by the most votes, then the
larger letter (`check.analyse` lines 349 to 354); the hub an inferred door comes from by Corridor first, the longest
shared run, then the larger letter (lines 440 to 444). So the door completion of an old drawing runs on the drawing with
the letters of its source: the logged layout of the occurrence (a `checks.jsonl` line, a saved layout, an attempt file,
The architect's edit in `gate_exceptions.json`), or the release library entry's layout for a release placement. The paper
import completed the old drawings that way; the readers of those sources went with it (rebuild R1 and R5).

`letters_of(placed, raw, frame)` maps the canonical letters of the placed drawing to another layout's letters by cell
correspondence (the raw layout brought into the shape frame by `frame`); `relabel(lay, mp)` writes a layout in those
letters. The studio and the floorplan tools use `letters_of` to name an archive interior's rooms by a plan's letters.
Nothing here writes.
"""
from __future__ import annotations

import json
import re

from . import doors as D

ENTRANCE_RE = re.compile(r"^\?*entrance$")


def _owner(grid: list[str], H: int) -> dict:
    out = {}
    for r, row in enumerate(grid):
        for x, ch in enumerate(row):
            if ch != "#":
                out[(x, H - 1 - r)] = ch
    return out


def letters_of(placed: dict, raw: dict, frame: str, W: int, H: int) -> dict | None:
    """{canonical letter: source letter} from the cells of the placed drawing (shape frame) and the source layout brought
    into the shape frame by `frame`; None when the cell partitions or the room types differ."""
    try:
        r = D.transform({"grid": list(raw["grid"]), "legend": dict(raw.get("legend") or {}), "doors": []}, frame, W, H)
    except Exception:
        return None
    a, b = _owner(placed["grid"], H), _owner(r["grid"], H)
    if set(a) != set(b):
        return None
    mp, back = {}, {}
    for c, x in a.items():
        y = b[c]
        if mp.setdefault(x, y) != y or back.setdefault(y, x) != x:
            return None
    for x, y in mp.items():
        if placed["legend"].get(x) != (r["legend"] or {}).get(y):
            return None
    return mp


def relabel(lay: dict, mp: dict) -> dict:
    """The layout in the source's letters (grid, legend, the room and from of every door; an entrance keeps its from)."""
    def m(v):
        return mp.get(v, v) if isinstance(v, str) and not ENTRANCE_RE.match(v) else v
    return {"grid": ["".join(mp.get(ch, ch) for ch in row) for row in lay["grid"]],
            "legend": {mp.get(k, k): v for k, v in lay["legend"].items()},
            "doors": [dict(d, room=m(d.get("room")), **{"from": m(d.get("from"))}) for d in (lay.get("doors") or [])]}


def signature(mp: dict | None) -> str:
    return "canonical" if not mp or all(k == v for k, v in mp.items()) else json.dumps(sorted(mp.items()), separators=(",", ":"))

