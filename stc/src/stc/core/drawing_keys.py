"""Taken over from the research code: `design_archive/scripts/archive_lib.py` (sha256 22d5d934a21b0d08c00e3e32900808bf063706f6561750ac3b89a0fe8eaf985b).

Rebuild R3 (decision H18): the closure of the names the studio and the archive call, copied byte for byte from the
source lines; only the imports of the other taken-over modules are rewritten (`stc.core`). Names: CTX_FIELDS, G, LABEL_CHARS, _key_cache, _num, canonical, context_hash, context_record, grid_mask, hashlib, json, key_raster, key_symmetries, relabel, ser, sha256_text.
"""
from __future__ import annotations

import hashlib

import json

from . import symmetry as O

G = 0.625

LABEL_CHARS = "abcdefghijklmnopqrstuvwxyz"

def sha256_text(s):
    return hashlib.sha256(s.encode("utf-8")).hexdigest()

_key_cache = {}

def key_raster(key):
    """(W, H, frozenset of cells) of a canonical outline key 'x,y;x,y;...' (metres), cell centre test."""
    if key in _key_cache:
        return _key_cache[key]
    from shapely.geometry import Point, Polygon
    pts = [tuple(float(v) for v in p.split(",")) for p in key.split(";")]
    poly = Polygon(pts)
    W = int(round(max(p[0] for p in pts) / G))
    H = int(round(max(p[1] for p in pts) / G))
    cells = frozenset((i, j) for i in range(W) for j in range(H) if poly.contains(Point((i + 0.5) * G, (j + 0.5) * G)))
    _key_cache[key] = (W, H, cells)
    return _key_cache[key]

def key_symmetries(key):
    W, H, cells = key_raster(key)
    return [s for s in O.SYM if {O.sym_cell(c, s, W, H) for c in cells} == cells]

def grid_mask(grid):
    H = len(grid)
    return frozenset((x, H - 1 - r) for r, row in enumerate(grid) for x, ch in enumerate(row) if ch != "#")

def _num(v):
    v = float(v)
    return int(v) if v == int(v) else round(v, 4)

def relabel(lay, with_doors):
    """Relabel room chars in order of first appearance; returns the normalised layout dict (grid, legend, doors)."""
    grid = lay["grid"]
    legend = lay.get("legend", {}) or {}
    order = []
    for row in grid:
        for ch in row:
            if ch != "#" and ch not in order:
                order.append(ch)
    for ch in sorted(legend, key=lambda c: (legend[c], c)):   # legend chars without cells (malformed) at the end
        if ch not in order:
            order.append(ch)
    mp = {}
    for k, ch in enumerate(order):
        mp[ch] = LABEL_CHARS[k] if k < len(LABEL_CHARS) else f"?{k}"
    new_grid = ["".join(ch if ch == "#" else mp[ch] for ch in row) for row in grid]
    new_legend = {mp[ch]: legend.get(ch, "?") for ch in order}
    out = {"grid": new_grid, "legend": dict(sorted(new_legend.items()))}
    if with_doors:
        doors = []
        for d in lay.get("doors") or []:
            at = d.get("at") or [None, None]
            doors.append({"room": mp.get(d.get("room"), "?" + str(d.get("room"))), "from": mp.get(d.get("from"), "?" + str(d.get("from"))),
                          "at": [_num(at[0]) if at[0] is not None else None, _num(at[1]) if at[1] is not None else None]})
        doors.sort(key=lambda d: (d["room"], d["from"], str(d["at"])))
        out["doors"] = doors
    else:
        out["doors"] = None
    return out

def ser(norm):
    return json.dumps(norm, sort_keys=True, separators=(",", ":"))

def canonical(lay_canon_frame, key, doors_known):
    """Canonical form of a layout given in the canonical frame of `key`.
    Returns dict(hash, layout_hash, layout (stored), sym_from_stored, syms, malformed, malformed_reason)."""
    grid = lay_canon_frame.get("grid") or []
    W, H, cells = key_raster(key)
    malformed = None
    if len(grid) != H or any(len(r) != W for r in grid):
        malformed = f"grid has {len(grid)} rows of lengths {sorted({len(r) for r in grid})}, outline needs {H} rows of {W}"
    elif grid_mask(grid) != cells:
        malformed = "grid '#' mask differs from the outline raster"
    else:
        legend = lay_canon_frame.get("legend") or {}
        if any(ch != "#" and ch not in legend for row in grid for ch in row):
            malformed = "grid char not in legend"
    syms = ["id"] if malformed else key_symmetries(key)
    best = None   # (cells serialisation, full serialisation, sym, normalised layout): the cell map decides, doors break ties
    for s in syms:
        L = lay_canon_frame if (s == "id" or malformed) else O.transform_layout(lay_canon_frame, s, W, H)
        L = dict(L, doors=L.get("doors") or [])
        norm = relabel(L, doors_known)
        cand = (ser(relabel(L, False)), ser(norm), s, norm)
        if best is None or cand[:2] < best[:2]:
            best = cand
    return {"hash": sha256_text(f"dz1|{key}|{best[1]}"), "layout_hash": sha256_text(f"dz1-cells|{key}|{best[0]}"),
            "layout": best[3], "sym_from_stored": best[2], "syms": syms, "malformed": malformed is not None,
            "malformed_reason": malformed}

CTX_FIELDS = ("key", "type", "W", "H", "cells", "sides", "door", "shape_id")

def context_record(rec, typ=None):
    """Minimal record the E12 checker needs (drawn frame)."""
    out = {k: rec[k] for k in CTX_FIELDS if k in rec}
    if typ:
        out["type"] = typ
    out["door"] = {k: rec["door"][k] for k in ("sides", "a_m", "b_m") if k in rec["door"]}
    if "edge_summary" in rec:
        out["edge_summary"] = rec["edge_summary"]
    return out

def context_hash(ctx):
    sig = [ctx["key"], ctx["type"], ctx["W"], ctx["H"], sorted(tuple(c) for c in ctx["cells"]),
           sorted((sd["cell"][0], sd["cell"][1], sd["side"], sd["flag"]) for sd in ctx["sides"]),
           sorted(tuple(d) for d in ctx["door"]["sides"]), ctx["door"].get("a_m"), ctx["door"].get("b_m")]
    return sha256_text(json.dumps(sig, separators=(",", ":")))[:24]
