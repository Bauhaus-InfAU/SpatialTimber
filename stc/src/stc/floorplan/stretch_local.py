"""Steps and notches: the second part of the stretch of archive interiors.

Callers ask `stretch_match.stretch_matches`, the one call that gives the whole-band rows and the rows of this module
together; the functions here keep their names, arguments and results.

A stretch by whole bands (`stretch`, `stretch_index`) never changes the reduced outline pattern, and `stretch_index.match`
reads only the interiors of the target's own pattern. An interior drawn on a rectangle so never reaches a target that is
that rectangle with one step or one notch. This pass reaches it in two moves: the target is made simpler by one block of
cells, the existing match runs on the simpler outline, and the block is then added to or cut from ONE room of the
stretched interior.

- `simplifications(occ)`: each way to fill one notch or cut one bump of the target, one rectangular block of cells at
  the outline, that gives an outline with fewer corners (a simpler reduced pattern). Each says what the plan edit does:
  "add" (the target has the block's cells more than the simpler outline: the room grows into the block) or "cut" (the
  target has them fewer: the block is taken from the room). A rectangle has none.
- `simplified_brief(brief, t, simp)`: the brief of the simpler outline. Every side it shares with the target keeps the
  target's wall kind and its place in the entrance wall. A new side takes them from the target side it stands in front of
  or behind, seen straight through the block (the bottom of a bump gives its kind to the line the bump stood on; the
  inner sides of a notch give theirs to the block's outer sides). The end sides of a bump have no heir and are dropped.
- `second_pass(ix, lim, brief, ...)`: per simplification the existing `match`, unchanged, on the simpler target (once
  per mirror, so every mirror of an interior is seen), the interiors drawn on the simpler outline itself (no band; `match`
  leaves them to the exact tier), and per match `local_check`. Rows as `match` gives them, plus `local` (the block, the
  room it changes, the frame). No row is ever "certain": each is pending at least on the furniture and on the edited
  room.
- `local_check`: the block on the stretched room grid. All its cells belong to (cut) or adjoin (add) one room, which is
  no wet room and not the hall; no door, room line or free wall lies on a side of a block cell (the entrance is a door);
  the edited room is one piece and keeps the minimum width on the cells; and `stretch_index.evaluate` holds on the
  edited grid for the real target (outline, windows, hall, entrance, clear areas, clear rectangles, corners, bedroom the
  largest, maximum areas), with the entrance placed as it was on the simpler outline.
- `edit_model`, `local_plan`: the block's cells added to or removed from that room in the stretched model, in the
  target's frame; the plan that results is placed and judged as a stretched plan is today (`reuse.place_on`).

The hall is refused because a hall that grows or shrinks at the outline changes the way through the apartment and the
hall-on-facade rule at once; nothing here has been tried on it. Nothing in `stretch` or `stretch_index` is changed.
"""
from __future__ import annotations

import collections
import itertools

import numpy as np

from .. import plan2 as P2
from . import stretch as S
from . import stretch_index as SI

MAXDEPTH = S.MAXBAND                     # cells the shorter side of a block may have at most (3.75 m), as a band
REFUSED = frozenset(S.WET | {"Corridor"})  # room types a block never changes
PENDING = ("furniture", "edited room")   # what no row of this pass is certain of
_DIR = {"S": (0, -1), "N": (0, 1), "W": (-1, 0), "E": (1, 0)}


# --------------------------------------------------------------------------------------------- simplifications --

def corners(occ: np.ndarray) -> int:
    """The corners of the outline of a cell array [y, x] (true inside)."""
    p = np.zeros((occ.shape[0] + 2, occ.shape[1] + 2), dtype=np.int8)
    p[1:-1, 1:-1] = occ
    a, b, c, d = p[:-1, :-1], p[:-1, 1:], p[1:, :-1], p[1:, 1:]
    n = a + b + c + d
    diag = (n == 2) & (a == d)           # two cells meeting at a point: two corners
    return int(((n == 1) | (n == 3)).sum() + 2 * diag.sum())


def _sound(occ: np.ndarray) -> bool:
    """One piece and no hole."""
    if not occ.any() or not SI.one_piece(occ):
        return False
    out = np.ones((occ.shape[0] + 2, occ.shape[1] + 2), dtype=bool)
    out[1:-1, 1:-1] = ~occ
    return SI.one_piece(out)


def simplifications(occ: np.ndarray, max_depth: int = MAXDEPTH) -> list:
    """Each way to make the outline `occ` ([y, x], true inside) simpler by one rectangular block of cells: [{kind (what
    the plan edit does: "add" when the target has the block's cells more than the simpler outline, "cut" when fewer),
    cells [(x, y)] and box [x0, y0, x1, y1] of the block in the target's frame, occ (the simpler outline in its own
    frame), off (where that frame's origin lies in the target's), corners (target, simpler)}]. The block runs along the
    lines of the reduced outline, its shorter side is at most `max_depth` cells, and the simpler outline is one piece
    without a hole and has fewer corners. A rectangle has none."""
    occ = np.asarray(occ) > 0
    mat, cl, rl = S.reduced_of(occ.astype(np.int16))
    M = np.array(mat, dtype=bool)
    xs = np.concatenate([[0], np.cumsum(cl)])
    ys = np.concatenate([[0], np.cumsum(rl)])
    c0 = corners(occ)
    out = []
    nr, nc = M.shape
    for r0, r1 in itertools.combinations_with_replacement(range(nr), 2):
        for q0, q1 in itertools.combinations_with_replacement(range(nc), 2):
            sub = M[r0:r1 + 1, q0:q1 + 1]
            if sub.all():
                kind = "add"             # the target has these cells; the simpler outline does not
            elif not sub.any():
                kind = "cut"
            else:
                continue
            x0, x1, y0, y1 = int(xs[q0]), int(xs[q1 + 1]), int(ys[r0]), int(ys[r1 + 1])
            if min(x1 - x0, y1 - y0) > max_depth:
                continue
            new = occ.copy()
            new[y0:y1, x0:x1] = kind == "cut"
            if not _sound(new):
                continue
            c1 = corners(new)
            if c1 >= c0:
                continue
            yy, xx = np.nonzero(new)
            ox, oy = int(xx.min()), int(yy.min())
            out.append({"kind": kind, "cells": [(x, y) for y in range(y0, y1) for x in range(x0, x1)],
                        "box": [x0, y0, x1 - 1, y1 - 1], "occ": new[oy:yy.max() + 1, ox:xx.max() + 1], "off": (ox, oy),
                        "corners": (c0, c1)})
    out.sort(key=lambda s: (len(s["cells"]), s["kind"], s["box"]))
    return out


# --------------------------------------------------------------------------------- the simpler target's brief --

def _boundary(cells: set) -> list:
    return sorted((i, j, s) for (i, j) in cells for s, (di, dj) in _DIR.items() if (i + di, j + dj) not in cells)


def side_sources(cells_t: set, simp: dict) -> dict:
    """{outline side (x, y, side) of the simpler outline, in the target's frame: the target's side it takes its wall
    kind and entrance wall from, or None}. A side both outlines have is its own source. A new side looks straight
    through the block: on a filled notch (cut) the block's outer side takes the notch's inner side behind it; under a
    removed bump (add) the line the bump stood on takes the bump's far side."""
    block = set(simp["cells"])
    cells_s = (cells_t - block) if simp["kind"] == "add" else (cells_t | block)
    out = {}
    for (i, j, s) in _boundary(cells_s):
        di, dj = _DIR[s]
        if (i, j) in cells_t and (i + di, j + dj) not in cells_t:
            out[(i, j, s)] = (i, j, s)
            continue
        src = None
        if simp["kind"] == "cut":                    # the side is the block's outer side: back through the block
            p = (i, j)
            while p in block:
                p = (p[0] - di, p[1] - dj)
            if p in cells_t:
                src = (p[0], p[1], s)
        else:                                        # the side faces the removed bump: out through the block
            q = (i + di, j + dj)
            while (q[0] + di, q[1] + dj) in block:
                q = (q[0] + di, q[1] + dj)
            if q in block and (q[0] + di, q[1] + dj) not in cells_t:
                src = (q[0], q[1], s)
        out[(i, j, s)] = src
    return out


def _stretch_of(i: int, j: int, s: str) -> dict:
    if s == "N":
        return {"side": s, "line": j + 1, "from": i, "to": i + 1}
    if s == "S":
        return {"side": s, "line": j, "from": i, "to": i + 1}
    if s == "E":
        return {"side": s, "line": i + 1, "from": j, "to": j + 1}
    return {"side": s, "line": i, "from": j, "to": j + 1}


def brief_of_sides(brief: dict, cells: set, flag: dict, door_wall, app, bid: str | None = None) -> dict:
    """A brief of the outline `cells` whose sides carry the wall kinds `flag` {(x, y, side): kind}, the entrance wall
    `door_wall` and the default entrance `app` (sides); type and grid as `brief`. One wall stretch per cell side."""
    from . import brief as B
    W = max(x for x, _ in cells) + 1
    H = max(y for _, y in cells) + 1
    rows = ["".join("." if (i, H - 1 - r) in cells else "#" for i in range(W)) for r in range(H)]
    bs = _boundary(cells)
    edges = [dict(kind=flag[sd], **_stretch_of(*sd)) for sd in bs if flag.get(sd) in B.KINDS]
    dw, ap = set(door_wall), set(app)
    out = {"format": brief.get("format", B.FORMAT), "id": bid or f"{brief.get('id')}", "project": brief.get("project", ""),
           "message": "", "grid_m": brief.get("grid_m", B.G), "outline": {"rows": rows}, "edges": edges,
           "entrance_wall": [_stretch_of(*sd) for sd in bs if sd in dw], "apartment_type": brief.get("apartment_type")}
    if ap:
        out["default_entrance"] = [B.side_mid(*sd) for sd in bs if sd in ap]
    return out


def simplified_brief(brief: dict, t: dict, simp: dict) -> dict:
    """The brief of the simpler outline of `simp` for the target `t` (`reuse.target_of(brief)`), in the simpler
    outline's own frame: wall kinds, entrance wall and default entrance by `side_sources`."""
    flag_t = {(sd["cell"][0], sd["cell"][1], sd["side"]): sd["flag"] for sd in t["shape"]["sides"]}
    app_t = set(t["app"])
    ox, oy = simp["off"]
    flag, dw, ap = {}, set(), set()
    for (i, j, s), src in side_sources(set(t["cells"]), simp).items():
        k = (i - ox, j - oy, s)
        if src is None:
            continue
        flag[k] = flag_t.get(src)
        if src in t["door_wall"]:
            dw.add(k)
        if src in app_t:
            ap.add(k)
    block = set(simp["cells"])
    cells_s = (set(t["cells"]) - block) if simp["kind"] == "add" else (set(t["cells"]) | block)
    cells = {(x - ox, y - oy) for (x, y) in cells_s}
    return brief_of_sides(brief, cells, flag, dw, ap, bid=f"{brief.get('id')}:simpler")


# ------------------------------------------------------------------------------------------- the local check --

def _all_sides(v: dict) -> tuple:
    """Masks of every door, room line and free wall of a variant, as `open_masks` gives the room lines: horizontal
    sides [line_y, x], vertical sides [y, line_x] (from the band rules' `line_rows` of both axes)."""
    H, W = v["arr"].shape
    ah = np.zeros((H + 1, W), dtype=bool)
    av = np.zeros((H, W + 1), dtype=bool)
    for ln, rows in enumerate(v["x"]["line_rows"]):
        for y in rows:
            av[y, ln] = True
    for ln, cols in enumerate(v["y"]["line_rows"]):
        for x in cols:
            ah[ln, x] = True
    return ah, av


def _paste(a: np.ndarray, shape: tuple, ox: int, oy: int) -> np.ndarray:
    out = np.zeros(shape, dtype=a.dtype)
    out[oy:oy + a.shape[0], ox:ox + a.shape[1]] = a
    return out


def local_check(v: dict, xops, yops, entrance, simp: dict, tc: dict, lim: dict, memo: SI.Memo | None = None) -> tuple:
    """(True, None, detail {room (its letter), room_type, grid (the edited room grid in the target's frame), areas,
    entrance, pending}) | (False, reason, words) for the block of `simp` on variant `v` stretched by `xops`, `yops`
    onto the simpler outline; `entrance`: as the match on the simpler outline placed it ("own" or a pair of sides in
    that outline's frame); `tc`: the real target (`stretch_index.target_ctx`)."""
    memo = SI.MEMO if memo is None else memo
    key = (v["iid"], v["t"], tuple(xops), tuple(yops))
    g, oh, ov = memo.get(("g",) + key, lambda: SI.stretch_grid(v, xops, yops))
    Ht, Wt = tc["occ"].shape
    ox, oy = simp["off"]
    if g.shape[0] + oy > Ht or g.shape[1] + ox > Wt:
        return False, "outline mismatch", ""
    G0 = _paste(g, (Ht, Wt), ox, oy)
    bx = np.array([c[0] for c in simp["cells"]])
    by = np.array([c[1] for c in simp["cells"]])
    inb = np.zeros((Ht, Wt), dtype=bool)
    inb[by, bx] = True
    # 1. one room, not a wet room, not the hall
    if simp["kind"] == "cut":
        rooms = set(int(r) for r in np.unique(G0[by, bx]))
    else:
        if G0[by, bx].any():
            return False, "outline mismatch", ""
        pad = np.zeros((Ht + 2, Wt + 2), dtype=G0.dtype)
        pad[1:-1, 1:-1] = np.where(inb, 0, G0)
        nb = np.concatenate([pad[by, bx + 1], pad[by + 2, bx + 1], pad[by + 1, bx], pad[by + 1, bx + 2]])
        rooms = set(int(r) for r in np.unique(nb) if r)
    if 0 in rooms or not rooms:
        return False, "outline mismatch", ""
    if len(rooms) != 1:
        return False, "the block touches several rooms", ", ".join(sorted(str(v["jt"][r]) for r in rooms))
    r = rooms.pop()
    if v["types"][r] in REFUSED or v["jt"][r] in REFUSED:
        return False, "the block lies on a wet room or the hall", str(v["jt"][r])
    # 2. no door, room line or free wall on a side of a block cell (the entrance is a door)
    def marks():
        h, w = _all_sides(v)
        return SI.stretch_grid({"arr": v["arr"], "oh": h, "ov": w}, xops, yops)[1:]
    ah, av = memo.get(("la",) + key, marks)
    AH = _paste(ah, (Ht + 1, Wt), ox, oy)
    AV = _paste(av, (Ht, Wt + 1), ox, oy)
    if (AH[by, bx] | AH[by + 1, bx] | AV[by, bx] | AV[by, bx + 1]).any():
        return False, "a door, room line or free wall on the block", ""
    # 3. the edited grid: the room one piece, its width on the cells, then every rule of the fast check for the real target
    G2 = G0.copy()
    G2[by, bx] = r if simp["kind"] == "add" else 0
    if not ((G2 > 0) == tc["occ"]).all():
        return False, "outline mismatch", ""
    if not SI.one_piece(G2 == r):
        return False, "room-one-piece", str(v["jt"][r])
    mw = lim.get("min_width")
    if mw and v["jt"][r] in mw:
        from ..evals.measures import geom as GM
        if not SI.width_at_least(G2 == r, min(int(np.ceil(mw[v["jt"][r]] - 1e-9)), GM.MAX_K)):
            return False, "min-room-width", str(v["jt"][r])
    n = len(v["chars"])
    OH = _paste(oh, (Ht + 1, Wt), ox, oy)
    OV = _paste(ov, (Ht, Wt + 1), ox, oy)
    f2 = SI.measures(G2, OH, OV, n)[0]
    ent = []
    for (s, room) in v["ent"]:
        kd, ln, pos = s
        if kd == "v":
            ent.append((("v", S.map_line(ln, xops) + ox, S.map_line(pos, yops) + oy), room))
        else:
            ent.append((("h", S.map_line(ln, yops) + oy, S.map_line(pos, xops) + ox), room))
    v2 = dict(v, iid=("local",) + key + (simp["kind"], tuple(simp["box"])), arr=G2, oh=OH, ov=OV, ent=ent,
              cells0=np.bincount(G2.ravel(), minlength=n + 1), f0=f2, A0=v["A0"] + (f2 - v["f0"]))
    ok, why, det = SI.evaluate(v2, [], [], tc, lim, SI.Memo(16))
    if ok is False:
        return False, why, det
    # 4. the entrance stays where the simpler outline had it
    e1 = entrance if entrance == "own" else [(x + ox, y + oy, s) for (x, y, s) in entrance]
    e2 = det["entrance"]
    if (e1 == "own") != (e2 == "own") or (e1 != "own" and [tuple(x) for x in e1] != [tuple(x) for x in e2]):
        return False, "the entrance moves", ""
    return True, None, {"room": v["chars"][r - 1], "room_type": v["jt"][r], "grid": G2, "areas": det["areas"],
                        "entrance": e2, "pending": list(det["pending"])}


# ------------------------------------------------------------------------------------------- the second pass --

def _by_mirror(ix: dict, gk) -> dict:
    out = collections.defaultdict(list)
    for (iid, t) in ix["by_key"].get(gk, []):
        out[t].append((iid, t))
    return out


def same_outline(ix: dict, lim: dict, tc: dict, apt_type: str, pool: set, memo: SI.Memo | None = None) -> list:
    """The interiors drawn on the outline of `tc` itself (no band), per mirror, that the fast check passes for `tc`:
    rows as `match` gives them, with no operations. `match` leaves these to the exact tier and never lists them."""
    mat, cl_t, rl_t = tc["red"]
    out = []
    for (iid, t) in ix["by_key"].get((apt_type, mat), []):
        v = ix["vars"][(iid, t)]
        if iid not in pool or tuple(v["cl"]) != tuple(cl_t) or tuple(v["rl"]) != tuple(rl_t):
            continue
        ok, _why, det = SI.evaluate(v, [], [], tc, lim, memo)
        if ok is False:
            continue
        cert, pend = SI.certainty(lim, det["pending"])
        out.append({"iid": iid, "t": t, "xops": [], "yops": [], "certainty": cert, "pending": pend,
                    "wet": SI.wet_boxes(v, det["grid"]), "entrance": det["entrance"], "src_furn": v.get("furn")})
    return out


def band_choices(v: dict, tc: dict) -> list:
    """The band choices `match` tries for variant `v` on target `tc`, in its order: [(xops, yops)]; [] when it tries
    none (same outline, over the largest stretch, no band)."""
    _mat, cl_t, rl_t = tc["red"]
    dx = [b - a for a, b in zip(v["cl"], cl_t)]
    dy = [b - a for a, b in zip(v["rl"], rl_t)]
    if len(v["cl"]) != len(cl_t) or len(v["rl"]) != len(rl_t) or (not any(dx) and not any(dy)):
        return []
    if max(abs(d) for d in dx + dy) > S.MAXBAND:
        return []
    xo = S.axis_options(SI._info(v, "x"), v["cl"], cl_t)
    yo = S.axis_options(SI._info(v, "y"), v["rl"], rl_t) if xo is not None else None
    if xo is None or yo is None:
        return []
    return [(list(xc), list(yc)) for xc, yc in
            itertools.islice(itertools.product(itertools.product(*xo), itertools.product(*yo)), SI.MAXCOMBO)]


def second_pass(ix: dict, lim: dict, brief: dict, apt_type: str | None = None, pool: set | None = None, *,
                tc: dict | None = None, memo: SI.Memo | None = None, retry: bool = True, max_depth: int = MAXDEPTH) -> tuple:
    """([row], {reason: count}) for the target of `brief`: the interiors a whole-band stretch plus one local edit turns
    into a plan of the target's outline that the fast check passes (module docstring). A row is `match`'s
    {iid, t, xops, yops, certainty, pending, wet, entrance, src_furn} plus `local` {kind, cells, box, room, room_type,
    off, W, H, simplification}; `certainty` is always "pending" and `pending` names at least "furniture" and "edited
    room". One row per interior and simplification: the first mirror and band choice that pass. `retry`: when the band
    choice `match` lists fails the block, its other band choices are tried (the fast check first, then the block)."""
    return run_pass(ix, lim, brief, apt_type, pool, tc=tc, memo=memo, retry=retry, max_depth=max_depth)


def run_pass(ix: dict, lim: dict, brief: dict, apt_type: str | None = None, pool: set | None = None, *,
             tc: dict | None = None, memo: SI.Memo | None = None, retry: bool = True, max_depth: int = MAXDEPTH,
             stop: int | None = None, inner: collections.Counter | None = None) -> tuple:
    """`second_pass` itself (it calls this with neither of the two extras, so its rows and reasons are what they were),
    for `stretch_match.stretch_matches`. `stop`: return after that many rows (1: "is there any"); the rows found are
    the first of the full answer, in its order, and the mirrors and simplifications after them are not read. `inner`:
    a counter that takes the reasons of the whole-band match on each simpler outline (why an interior of the simpler
    pattern did not reach it), which `second_pass` does not report."""
    tc = SI.target_ctx(brief) if tc is None else tc
    why: collections.Counter = collections.Counter()
    if tc is None:
        return [], why
    apt_type = brief.get("apartment_type") if apt_type is None else apt_type
    pool = lim["pool"] if pool is None else pool
    Ht, Wt = tc["occ"].shape
    rows = []
    for si, simp in enumerate(simplifications(tc["occ"], max_depth)):
        gk = (apt_type, S.reduced_of(simp["occ"].astype(np.int16))[0])
        if not ix["by_key"].get(gk):
            why["no interior on the simpler pattern"] += 1
            continue
        tc2 = SI.target_ctx(simplified_brief(brief, tc["t"], simp))
        if tc2 is None:
            why["the simpler outline has no entrance wall"] += 1
            continue
        found = {}
        for m, banded in _candidates(ix, lim, tc2, gk, apt_type, pool, memo, inner):
            if m["iid"] in found:
                continue
            v = ix["vars"][(m["iid"], m["t"])]
            ok, reason, det = local_check(v, m["xops"], m["yops"], m["entrance"], simp, tc, lim, memo)
            if not ok and retry and banded:
                for xc, yc in band_choices(v, tc2):
                    if (xc, yc) == (m["xops"], m["yops"]):
                        continue
                    ok1, _r, d1 = SI.evaluate(v, xc, yc, tc2, lim, memo)
                    if ok1 is False:
                        continue
                    ok, r2, det = local_check(v, xc, yc, d1["entrance"], simp, tc, lim, memo)
                    if ok:
                        cert, pend = SI.certainty(lim, d1["pending"])
                        m = dict(m, xops=xc, yops=yc, certainty=cert, pending=pend)
                        break
            if not ok:
                why["block: " + str(reason)] += 1
                continue
            pend = list(PENDING) + [x for x in list(m["pending"]) + det["pending"] if x not in PENDING]
            found[m["iid"]] = dict(m, certainty="pending", pending=list(dict.fromkeys(pend)), wet=SI.wet_boxes(v, det["grid"]),
                                   entrance=det["entrance"],
                                   local={"kind": simp["kind"], "cells": list(simp["cells"]), "box": list(simp["box"]),
                                          "room": det["room"], "room_type": det["room_type"], "off": tuple(simp["off"]),
                                          "W": Wt, "H": Ht, "simplification": si})
            if stop and len(rows) + len(found) >= stop:
                break
        rows += list(found.values())
        if stop and len(rows) >= stop:
            break
    return rows, why


def _candidates(ix, lim, tc2, gk, apt_type, pool, memo, inner):
    """The matches on one simpler outline `tc2`, in the pass's order, one mirror at a time: (match, whether it has
    bands). The interiors drawn on the simpler outline itself first, then per mirror the whole-band `match`."""
    for m in same_outline(ix, lim, tc2, apt_type, pool, memo):
        yield m, False
    for _t, lst in sorted(_by_mirror(ix, gk).items()):
        ms, w = SI.match({"by_key": {gk: lst}, "vars": ix["vars"]}, lim, tc2, apt_type, pool, memo=memo)
        if inner is not None:
            inner.update(w)
        for m in ms:
            yield m, True


# ------------------------------------------------------------------------------------------------- the plan --

def edit_model(m: dict, kind: str, cells, char: str, W: int, H: int, off=(0, 0)) -> dict:
    """The model `m` (in the simpler outline's frame, which lies at `off` in the target's) in the target's frame
    W x H, with the block's `cells` (target frame) added to ("add") or removed from ("cut") room `char`. Refused
    (`stretch.Bad`) when a cell to remove is not that room's, a cell to add is taken or does not touch the room, the
    room would vanish, or a door, room line or free wall lies on a side of a block cell."""
    if kind not in ("add", "cut"):
        raise S.Bad(f"kind {kind!r}")
    ox, oy = off
    block = {tuple(c) for c in cells}
    out = {"W": W, "H": H, "legend": m["legend"], "cells": {(x + ox, y + oy): ch for (x, y), ch in m["cells"].items()}}
    for k in ("doors", "open", "walls"):
        lst = []
        for s, e in m[k]:
            s2 = (s[0], s[1] + ox, s[2] + oy) if s[0] == "v" else (s[0], s[1] + oy, s[2] + ox)
            if any(tuple(c) in block for c in P2.cells_of(s2)):
                raise S.Bad("a door, room line or free wall on the block")
            lst.append((s2, e))
        out[k] = lst
    cs = out["cells"]
    if kind == "cut":
        if any(cs.get(c) != char for c in block):
            raise S.Bad("a block cell is not the room's")
        for c in block:
            del cs[c]
        if char not in cs.values():
            raise S.Bad("a room vanishes")
    else:
        if any(c in cs for c in block):
            raise S.Bad("a block cell is taken")
        if any(not (0 <= x < W and 0 <= y < H) for (x, y) in block):
            raise S.Bad("a block cell outside the frame")
        near = {cs.get((x + dx, y + dy)) for (x, y) in block for dx, dy in _DIR.values()} - {None}
        if near != {char}:
            raise S.Bad("the block does not adjoin the room alone")
        for c in block:
            cs[c] = char
    return out


def local_plan(v: dict, row: dict) -> dict:
    """The plan of a row of `second_pass` on variant `v` (the index's, with its plan): stretched by the row's bands,
    then the block added or cut; in `plan2` form and the target's frame, as `stretch.stretch_plan` gives a stretched
    one. The caller places it (`reuse.place_on`) and judges it."""
    lo = row["local"]
    mod = S.stretch_model(S.parse(v["plan"], v["W"], v["H"]), row["xops"], row["yops"])
    return S.unparse(edit_model(mod, lo["kind"], lo["cells"], lo["room"], lo["W"], lo["H"], lo["off"]))
