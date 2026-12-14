"""The shape code of the archive (migration step 3 of the paper import, whose reading half went in rebuild R5): shapes
in the canonical frame of their outline key, with door walls, and the shape links of a brief's records. Its users are
`stc.briefs.shapes` (a brief's derivation) and `stc.floorplan.brief`.

- A context record is mapped into the canonical frame of its outline key (`to_canonical`, `occupancy.sym_cell` /
  `sym_side`; door segment mirrored in metres) and checked against the outline raster (`drawing_keys.key_raster`).
- A brief record (`records.json` form) is a shape too (records are already in the canonical frame).
- Door wall: from `doorwall.compute_records` (the A40-3S method, decision AR11), stored as the shape's `door_wall`
  block with the method and its version.
- `shape_id` (`sh1`) = sha256 of the UTF-8 bytes of "sh1|" + canonical JSON of
  [outline key, type, W, H, sorted cells, sorted [i, j, side, flag], sorted app door sides, app door segment (a_m, b_m
  sorted), sorted door-wall sides or null]. The door-wall method and its version are stored in the shape record.
- The `ctx_hash` (`drawing_keys.context_hash` over the context in its drawn frame) is kept as an alias.
- The natural key of a shape link is `stc.archive.keys.link_key` (moved there in R5).
"""
from __future__ import annotations

import hashlib
from collections import defaultdict

from ...core import drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
from ..store import canonical_bytes

G = 0.625
ID_VERSION = "sh1"
SHAPE_FORMAT = 1


def _num(v):
    v = float(v)
    return int(v) if v == int(v) else round(v, 4)


def to_canonical(rec: dict, sym: str) -> dict:
    """Context record (drawn frame) -> canonical frame under `sym` (an outline mirror, an involution)."""
    O = occupancy
    W, H = rec["W"], rec["H"]
    fx, fy = O.SYM[sym]
    cells = sorted([list(O.sym_cell(tuple(c), sym, W, H)) for c in rec["cells"]])
    sides = []
    for sd in rec["sides"]:
        d = dict(sd)
        d["cell"] = list(O.sym_cell(tuple(sd["cell"]), sym, W, H))
        d["side"] = O.sym_side(sd["side"], sym)
        sides.append(d)
    sides.sort(key=lambda s: (s["cell"][0], s["cell"][1], s["side"]))
    door = rec["door"]
    dsides = sorted([[*O.sym_cell((d[0], d[1]), sym, W, H), O.sym_side(d[2], sym)] for d in door["sides"]])

    def pt(p):
        if p is None:
            return None
        x, y = p
        return [_num(W * G - x if fx < 0 else x), _num(H * G - y if fy < 0 else y)]
    seg = sorted([pt(door.get("a_m")), pt(door.get("b_m"))], key=lambda p: (p is None, p))
    return {"key": rec["key"], "type": rec["type"], "W": W, "H": H, "cells": cells, "sides": sides,
            "app_door": {"sides": dsides, "a_m": seg[0], "b_m": seg[1]}, "edge_summary": rec.get("edge_summary")}


def geometry_sig(c: dict) -> tuple:
    return (c["key"], c["type"], c["W"], c["H"], tuple(map(tuple, c["cells"])),
            tuple((s["cell"][0], s["cell"][1], s["side"], s["flag"]) for s in c["sides"]),
            tuple(map(tuple, c["app_door"]["sides"])), tuple(c["app_door"]["a_m"] or ()), tuple(c["app_door"]["b_m"] or ()))


def sh1(c: dict, dw_sides) -> str:
    sig = [c["key"], c["type"], c["W"], c["H"], c["cells"], [[s["cell"][0], s["cell"][1], s["side"], s["flag"]] for s in c["sides"]],
           c["app_door"]["sides"], c["app_door"]["a_m"], c["app_door"]["b_m"], sorted(dw_sides) if dw_sides is not None else None]
    return hashlib.sha256(b"sh1|" + canonical_bytes(sig)).hexdigest()


def door_wall_block(e: dict, method: dict) -> dict:
    """The `door_wall` block of a shape record from a door-wall entry (`doorwall.compute_records`)."""
    return {"sides": e["sides"], "runs": e["runs"], "length_m": e["length_m"], "n_sides": e["n_sides"],
            "max_run_grids": e["max_run_grids"], "flags": e["flags"], "app_door_on_door_wall": e["app_door_on_door_wall"],
            "method": method}


def shape_doc(c: dict, dw: dict | None, reason: str | None) -> dict:
    """A shape record (format 1, `sh1`) of canonical geometry `c` with its door wall block (or None and the reason);
    aliases and origins empty (the caller adds them)."""
    sid = sh1(c, [tuple(x) for x in dw["sides"]] if dw else None)
    return {"format": SHAPE_FORMAT, "id_version": ID_VERSION, "shape_id": sid, "outline_key": c["key"], "type": c["type"],
            "W": c["W"], "H": c["H"], "cells": c["cells"], "sides": c["sides"], "app_door": c["app_door"],
            "edge_summary": c["edge_summary"], "door_wall": dw, "door_wall_null_reason": reason,
            "aliases": {"ctx_hash": []}, "origins": []}


def brief_shape(rec: dict) -> tuple[dict, str, str | None]:
    """(canonical geometry, ctx_hash alias, raster problem or None) of a brief's shape record (records.json form; records
    are in the canonical frame already)."""
    A = drawing_keys
    ctx = A.context_record(rec)
    c = to_canonical(ctx, "id")
    return c, A.context_hash(ctx), check_raster(c)


def brief_link(rec: dict, sid: str, e: dict, brief: str, version, types: dict, refs: dict) -> dict:
    """The shape link of a brief record `rec` (records.json form) to shape `sid`, with its door-wall entry `e` and the
    brief's type bands `types` ({name: {target_area_m2, min_area_m2, max_area_m2}}). `refs`: what says where the record
    came from: `task`, `brief_status`, `brief_refs`, `door_wall_source`, `area_target_source`."""
    by_storey = defaultdict(list)
    for us in rec["units"]:
        sname, fname, uid = us.split("/")
        by_storey[fname].append(us)
    ty = types.get(rec["type"])
    return {
        "shape_id": sid, "brief": brief, "version": version, "record": rec["shape_id"], "task": refs["task"], "type": rec["type"],
        "brief_status": refs["brief_status"],
        "n_apartments": rec.get("n_apartments"), "n_subdivisions": rec.get("n_subdivisions"), "subdivisions": rec.get("subdivisions"),
        "units": rec["units"], "units_by_storey": {k: by_storey[k] for k in sorted(by_storey)},
        "representative": rec.get("representative"), "rank": rec.get("rank"),
        "net_area_m2": rec.get("net_area_m2"), "area_m2": rec.get("area_m2"),
        "area_target": None if ty is None else {"target_m2": ty["target_area_m2"], "band_m2": [ty["min_area_m2"], ty["max_area_m2"]],
                                               "source": refs["area_target_source"]},
        "brief_refs": refs["brief_refs"],
        "door_wall_source": refs["door_wall_source"], "door_wall_units": {"n_units": e["n_units"], "units_disagree": e["units_disagree"]},
    }


def check_raster(c: dict) -> str | None:
    A = drawing_keys
    W, H, cells = A.key_raster(c["key"])
    if (W, H) != (c["W"], c["H"]):
        return f"W x H {c['W']} x {c['H']} != raster {W} x {H}"
    if {tuple(x) for x in c["cells"]} != set(cells):
        return "cells differ from the outline raster of the key"
    return None

