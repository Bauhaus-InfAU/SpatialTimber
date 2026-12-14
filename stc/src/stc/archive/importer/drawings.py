"""The drawing code of the archive's first form (migration step 2 of the paper import, whose reading half went in rebuild
R5): a stored `dz1` drawing in its drawn form (`drawn_form`, `unprefix`) and its keys recomputed with
`stc.core.drawing_keys.canonical` (`recompute`, the archive_lib definition byte for byte since rebuild R3).

The import united every drawing of the three design archives by its drawing hash, checked each recomputed hash, and wrote
`drawings/<h2>/<hash>.json` in drawing format 1 (canonical JSON with the drawing fields only; see `archive/FORMAT.md`,
"Drawings", for why the files are not byte copies).
"""
from __future__ import annotations

from ...core import drawing_keys  # own code since rebuild R3 (stc.core)

# the drawing content of today's format 1 (archive_lib.add_occurrence)
DRAWING_FIELDS = ("hash", "layout_hash", "format", "outline_key", "W", "H", "symmetries", "apt_type", "doors_known",
                  "malformed", "malformed_reason", "layout", "room_types")


def unprefix(v, legend: dict):
    """archive_lib.relabel writes a door endpoint that is not a room character as "?" + value (so a designer entrance
    "entrance" is stored as "?entrance"); canonicalising a stored layout again would add a second "?". This undoes the
    one prefix, giving the drawn form whose canonical form is the stored one."""
    if isinstance(v, str) and v.startswith("?") and v not in legend:
        return v[1:]
    return v


def drawn_form(lay: dict) -> dict:
    legend = lay.get("legend") or {}
    doors = [dict(d, room=unprefix(d.get("room"), legend), **{"from": unprefix(d.get("from"), legend)}) for d in (lay.get("doors") or [])]
    return {"grid": lay["grid"], "legend": legend, "doors": doors}


def recompute(doc: dict) -> dict:
    A = drawing_keys
    return A.canonical(drawn_form(doc["layout"]), doc["outline_key"], bool(doc["doors_known"]))


def prefixed_doors(doc: dict) -> int:
    legend = doc["layout"].get("legend") or {}
    return sum(1 for d in (doc["layout"].get("doors") or []) for k in ("room", "from")
               if isinstance(d.get(k), str) and d[k].startswith("?") and d[k] not in legend)


def drawing_record(doc: dict) -> dict:
    return {k: doc[k] for k in DRAWING_FIELDS}

