"""Stretching an archive interior onto a larger or smaller outline by whole bands of grid cells (T027; H336, H340, H346).

A plan (`plan2` form: grid top row first, doors, room lines `open` and free walls `walls` at side midpoints, y up) is
read into a model of cells and sides (`parse`), mirrored or transposed (`sym`), and changed by band operations along one
axis: a column copied k times (`insert_col`: everything in it is repeated, a door across it is refused) or a band of
columns removed (`delete_cols`: the lines on either side become one). `stretch_model` applies the operations of both
axes; `unparse` gives the plan back. Nothing here judges or measures a plan.

The band rules (`band_info`, `axis_options`; found by the real judge in H340's four validation rounds): a band never runs
through a bathroom, WC or kitchen, nor through a door or a free wall (a copied column) or any side at all (a removed
band); the two lines a removed band joins never carry a door, room line or free wall on both; no door, room line or free
wall lands on the outline; and every door, room line or free wall on the joined lines keeps the two rooms it lay
between. A run of the reduced outline changes by at most `MAXBAND` cells (3.75 m).
"""
from __future__ import annotations

import collections

import numpy as np

from .. import plan2 as P2

WET = frozenset({"Bathroom", "WC", "Kitchen", "Open kitchen"})
MAXBAND = 6             # cells a run of the reduced outline may change by at most (3.75 m), as H336


class Bad(Exception):
    """A band operation that would break the plan (a door split, a room gone)."""


# ------------------------------------------------------------------------------------------------ the model --

def parse(plan: dict, W: int, H: int) -> dict:
    """The plan as {W, H, cells {(x, y): char}, legend, doors, open, walls [(side, entry without `at`)]}."""
    cells = {}
    for r, row in enumerate(plan["grid"]):
        y = H - 1 - r
        for x, ch in enumerate(row):
            if ch not in ("#", "."):
                cells[(x, y)] = ch

    def ent(lst):
        out = []
        for d in lst or []:
            s = P2.side_at(d["at"])
            if s is None:
                raise Bad("point door")
            out.append((s, {k: v for k, v in d.items() if k != "at"}))
        return out
    return {"W": W, "H": H, "cells": cells, "legend": dict(plan.get("legend") or {}),
            "doors": ent(plan.get("doors")), "open": ent(plan.get("open")), "walls": ent(plan.get("walls"))}


def unparse(m: dict) -> dict:
    W, H = m["W"], m["H"]
    grid = ["".join(m["cells"].get((x, H - 1 - r), "#") for x in range(W)) for r in range(H)]
    out = {"legend": m["legend"], "grid": grid, "doors": [dict(e, at=P2.at_of(s)) for s, e in m["doors"]]}
    for k in ("open", "walls"):
        if m[k]:
            seen, lst = set(), []
            for s, e in m[k]:
                key = (s, str(sorted(e.items())))
                if key not in seen:
                    seen.add(key)
                    lst.append(dict(e, at=P2.at_of(s)))
            out[k] = lst
    return out


def _map(m, fc, fs, W, H):
    out = {"W": W, "H": H, "legend": m["legend"], "cells": {fc(c): ch for c, ch in m["cells"].items()}}
    for k in ("doors", "open", "walls"):
        out[k] = [(fs(s), e) for s, e in m[k]]
    return out


def transpose(m: dict) -> dict:
    return _map(m, lambda c: (c[1], c[0]), lambda s: ("h" if s[0] == "v" else "v", s[1], s[2]), m["H"], m["W"])


def mirror_x(m: dict) -> dict:
    W = m["W"]
    return _map(m, lambda c: (W - 1 - c[0], c[1]),
                lambda s: ("v", W - s[1], s[2]) if s[0] == "v" else ("h", s[1], W - 1 - s[2]), W, m["H"])


def mirror_y(m: dict) -> dict:
    H = m["H"]
    return _map(m, lambda c: (c[0], H - 1 - c[1]),
                lambda s: ("v", s[1], H - 1 - s[2]) if s[0] == "v" else ("h", H - s[1], s[2]), m["W"], H)


def sym(m: dict, t: int) -> dict:
    """t: bit 4 transpose first, bit 1 mirror x, bit 2 mirror y."""
    if t & 4:
        m = transpose(m)
    if t & 1:
        m = mirror_x(m)
    if t & 2:
        m = mirror_y(m)
    return m


# ------------------------------------------------------------------------------------------ band operations --

def insert_col(m: dict, c: int, k: int) -> dict:
    """Column `c` copied `k` times (the copies to its right); a horizontal door across it is refused (it would split)."""
    if any(s[0] == "h" and s[2] == c for s, _e in m["doors"]):
        raise Bad("door in the column")
    cells = {}
    for (x, y), ch in m["cells"].items():
        if x < c:
            cells[(x, y)] = ch
        elif x == c:
            for j in range(k + 1):
                cells[(c + j, y)] = ch
        else:
            cells[(x + k, y)] = ch

    def fs(s, rep):
        if s[0] == "v":
            return [("v", s[1] if s[1] <= c else s[1] + k, s[2])]
        if s[2] < c:
            return [s]
        if s[2] == c:
            return [("h", s[1], c + j) for j in range(k + 1)] if rep else [s]
        return [("h", s[1], s[2] + k)]
    out = {"W": m["W"] + k, "H": m["H"], "legend": m["legend"], "cells": cells}
    for key, rep in (("doors", False), ("open", True), ("walls", True)):
        out[key] = [(t, e) for s, e in m[key] for t in fs(s, rep)]
    return out


def delete_cols(m: dict, b: int, k: int) -> dict:
    """Columns b .. b+k-1 removed; refused when a room would vanish or a door lies inside the band."""
    cells = {}
    for (x, y), ch in m["cells"].items():
        if x < b:
            cells[(x, y)] = ch
        elif x >= b + k:
            cells[(x - k, y)] = ch
    if set(cells.values()) != set(m["cells"].values()):
        raise Bad("a room vanishes")

    def fs(s, door):
        if s[0] == "v":
            if b < s[1] < b + k:
                if door:
                    raise Bad("door inside the band")
                return []
            return [("v", s[1] if s[1] <= b else s[1] - k, s[2])]
        if b <= s[2] < b + k:
            if door:
                raise Bad("door inside the band")
            return []
        return [("h", s[1], s[2] if s[2] < b else s[2] - k)]
    out = {"W": m["W"] - k, "H": m["H"], "legend": m["legend"], "cells": cells}
    for key in ("doors", "open", "walls"):
        lst, seen = [], set()
        for s, e in m[key]:
            for t in fs(s, key == "doors"):
                kk = (t, str(sorted(e.items())))
                if kk not in seen:
                    seen.add(kk)
                    lst.append((t, e))
        out[key] = lst
    return out


def apply_ops(m: dict, ops) -> dict:
    """The operations [(ins | del, position, k)] of one axis (x), right to left so positions stay valid."""
    for op, pos, k in sorted(ops, key=lambda o: -o[1]):
        m = insert_col(m, pos, k) if op == "ins" else delete_cols(m, pos, k)
    return m


def stretch_model(m: dict, xops, yops) -> dict:
    """The model with the x operations, then the y operations (on the transposed model) applied."""
    mx = apply_ops(m, xops)
    return transpose(apply_ops(transpose(mx), yops))


def stretch_plan(plan: dict, W: int, H: int, t: int, xops, yops) -> dict:
    """The plan of an interior (its own frame, W x H) mirrored by `t` and stretched; in `plan2` form."""
    return unparse(stretch_model(sym(parse(plan, W, H), t), xops, yops))


def map_line(ln: int, ops) -> int:
    """Where a grid line (or the cell on its high side) lies after the operations of its axis."""
    for op, pos, k in sorted(ops, key=lambda o: -o[1]):
        if op == "ins" and ln > pos:
            ln += k
        elif op == "del" and ln >= pos + k:
            ln -= k
    return ln


# ------------------------------------------------------------------------------------------------ band rules --

def reduced_of(arr: np.ndarray) -> tuple:
    """The reduced outline of a cell array [y, x] (> 0 inside): (pattern, column runs, row runs); equal neighbouring
    columns (rows) form one run."""
    occ = arr > 0
    H, W = occ.shape
    cl, rl, xs, ys = [], [], [], []
    for x in range(W):
        if x and (occ[:, x] == occ[:, x - 1]).all():
            cl[-1] += 1
        else:
            cl.append(1)
            xs.append(x)
    for y in range(H):
        if y and (occ[y, :] == occ[y - 1, :]).all():
            rl[-1] += 1
        else:
            rl.append(1)
            ys.append(y)
    mat = tuple(tuple(bool(occ[y, x]) for x in xs) for y in ys)
    return mat, tuple(cl), tuple(rl)


def axis_info(arr: np.ndarray, hs: dict, vs: dict, wet_idx) -> dict:
    """For the columns of `arr` ([y, x]); `hs` {kind: {(line_y, x)}} the sides across the columns, `vs` {kind:
    {(line_x, y)}} the sides on the column lines. {ins_ok (a column may be copied: no wet room, no door or free wall
    across it), clean (a column may be removed: no wet room, no side of any kind across it), line_rows (per line the rows
    holding a door, room line or free wall), same_next (a column equal to the next in rooms and sides), out_left,
    out_right (per line the rows where it is the outline on that side), arr}."""
    H, W = arr.shape
    in_col = collections.defaultdict(set)
    cols_h = collections.defaultdict(set)
    for kd in ("doors", "open", "walls"):
        for (ln, x) in hs[kd]:
            in_col[x].add(kd)
            cols_h[x].add((kd, ln))
    line_rows = [set() for _ in range(W + 1)]
    for kd in ("doors", "open", "walls"):
        for (ln, y) in vs[kd]:
            if 0 <= ln <= W:
                line_rows[ln].add(y)
    occ = arr > 0
    out_left = [set(range(H)) if ln == 0 else {y for y in range(H) if not occ[y, ln - 1]} for ln in range(W + 1)]
    out_right = [set(range(H)) if ln == W else {y for y in range(H) if not occ[y, ln]} for ln in range(W + 1)]
    same_next = [bool(c + 1 < W and (arr[:, c] == arr[:, c + 1]).all() and cols_h[c] == cols_h[c + 1] and not line_rows[c + 1])
                 for c in range(W)]
    wet = np.isin(arr, list(wet_idx)).any(axis=0) if len(wet_idx) else np.zeros(W, dtype=bool)
    ins_ok = [bool(not wet[c] and not (in_col[c] & {"doors", "walls"})) for c in range(W)]
    clean = [bool(not wet[c] and not in_col[c]) for c in range(W)]
    return {"ins_ok": ins_ok, "clean": clean, "line_rows": line_rows, "same_next": same_next,
            "out_left": out_left, "out_right": out_right, "arr": arr}


def del_ok(info: dict, b: int, k: int) -> bool:
    """Whether columns b .. b+k-1 may be removed (the band rules of the module docstring)."""
    if not all(info["clean"][b:b + k]):
        return False
    lr = info["line_rows"]
    if any(lr[ln] for ln in range(b + 1, b + k)):
        return False
    if lr[b] & lr[b + k]:
        return False
    # the two lines become one: a door, room line or free wall must not land on the outline
    if (lr[b + k] & info["out_left"][b]) or (lr[b] & info["out_right"][b + k]):
        return False
    # ... and every door, room line or free wall on them keeps the two rooms it lies between
    a = info["arr"]
    W = a.shape[1]
    for y in lr[b]:
        if b + k >= W or a[y, b] != a[y, b + k]:
            return False
    for y in lr[b + k]:
        if b == 0 or a[y, b + k - 1] != a[y, b - 1]:
            return False
    return True


def axis_options(info: dict, runs_s, runs_t):
    """Per run of the source's reduced outline that differs from the target's: the operations that may make it
    [(ins | del, position, k)]; None when a run cannot change. Copying any column of a block of equal columns gives the
    same plan, so one column per block is offered."""
    out, start = [], 0
    same = info.get("same_next") or [False] * len(info["ins_ok"])
    for ls, lt in zip(runs_s, runs_t):
        d = lt - ls
        if d > 0:
            o = [("ins", c, d) for c in range(start, start + ls) if info["ins_ok"][c] and not (c + 1 < start + ls and same[c])]
            if not o:
                return None
            out.append(o)
        elif d < 0:
            k = -d
            o = [("del", b, k) for b in range(start, start + ls - k + 1) if del_ok(info, b, k)]
            if not o:
                return None
            out.append(o)
        start += ls
    return out


def band_info(m: dict) -> dict:
    """What the band rules read of a model: {arr (room numbers 1..n by sorted char, [y, x]), chars, types, hs, vs (the
    sides by kind), x, y (`axis_info` of both axes)}. The entrance counts as a door (no band runs through it)."""
    chars = sorted(set(m["cells"].values()))
    idx = {ch: i + 1 for i, ch in enumerate(chars)}
    arr = np.zeros((m["H"], m["W"]), dtype=np.int16)
    for (x, y), ch in m["cells"].items():
        arr[y, x] = idx[ch]
    types = [None] + [m["legend"].get(ch, "?") for ch in chars]
    hs = {k: set() for k in ("doors", "open", "walls")}
    vs = {k: set() for k in ("doors", "open", "walls")}
    for kd in ("doors", "open", "walls"):
        for s, _e in m[kd]:
            (hs if s[0] == "h" else vs)[kd].add((s[1], s[2]))
    wet_idx = [i for i, ty in enumerate(types) if ty in WET]
    return {"arr": arr, "chars": chars, "types": types, "hs": hs, "vs": vs, "wet_idx": wet_idx,
            "x": axis_info(arr, hs, vs, wet_idx), "y": axis_info(arr.T, vs, hs, wet_idx)}


def side_rooms(m: dict, kind: str) -> list:
    """[(side, (room char or None, room char or None))] of the sides of `kind` (doors, open, walls): the rooms on the
    two sides (None outside). A test of the band rules: a stretch keeps these pairs."""
    out = []
    for s, _e in m[kind]:
        a, b = P2.cells_of(s)
        out.append((s, (m["cells"].get(tuple(a)), m["cells"].get(tuple(b)))))
    return out
