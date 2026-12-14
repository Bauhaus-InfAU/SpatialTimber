"""The index of stretchable archive interiors and the fast check of a stretch (T027; H340 prototype, built in H346).

Offline, once per archive state (`build`; kept in `<home>/scratch/stretch_index/<state>_<stamp>_<fset>_<zkey>.pkl`):
per archive interior with stored facts and per mirror (bits 1 and 2 of `stretch.sym`), the room grid of its own plan as
the measure reads it (`plan2.lift`), the sides, the band rules of both axes (`stretch.band_info`), the reduced outline,
the stored clear area, clear rectangle and clear width of every room under the measure's own room letters, the judged
room type, the designed entrance and the wet rooms. The criteria do not enter the index: they choose the pool (the
interiors that comply on their own shape, `candidates.own_shape`) and the numbers at query time.

The fast check (`match`, `evaluate`) stretches the room grid (numpy) without building, placing or measuring a plan and
tests the rules a band can change: outline, windows and hall on the facade, the entrance as `reuse.place_on` sets it,
clear areas (`measures`: an inward offset of half a panel on every walled side), clear rectangles and elongation,
corners, one piece, bedroom the largest, maximum room areas, and for a room a removed band crosses its width on the
cells. The rules a band cannot change hold because the interior meets them on its own shape under the same files.
A match whose narrowed room has room lines is "width pending"; with a furniture line in force every match is
"furniture pending" until it is built and judged in full (`stretch.stretch_plan`, then the fill's own judge).
"""
from __future__ import annotations

import collections
import itertools
import os
import pickle
import time
from pathlib import Path

import numpy as np

from . import stretch as S

G_M = 0.625             # one grid step (m)
D = 0.075               # half the panel (PANEL_M 0.15): a walled side's clear line lies this far in
MAXCOMBO = 64           # band choices tried per interior and mirror
FORMAT = "stc-stretch-index@1"
DIR = ("scratch", "stretch_index")
WETT = ("Bathroom", "WC", "Kitchen", "Open kitchen")


# ------------------------------------------------------------------------------------------- clear measures --

def open_masks(Hh: int, Ww: int, open_h, open_v) -> tuple:
    oh = np.zeros((Hh + 1, Ww), dtype=bool)
    ov = np.zeros((Hh, Ww + 1), dtype=bool)
    for (ln, x) in open_h:
        if 0 <= ln <= Hh and 0 <= x < Ww:
            oh[ln, x] = True
    for (ln, y) in open_v:
        if 0 <= ln <= Ww and 0 <= y < Hh:
            ov[y, ln] = True
    return oh, ov


def measures(g: np.ndarray, oh: np.ndarray, ov: np.ndarray, n: int) -> tuple:
    """(clear area, clear rect x, clear rect y, corners of the cells) per room index 0..n (metres), vectorised over the
    rooms: area = cells g^2 - d g (walled sides) + d^2 (convex - reflex corners between two walled sides); the clear
    rectangle is the cell box less the insets of its extreme sides (none where a side there is open)."""
    Hh, Ww = g.shape
    p = np.zeros((Hh + 2, Ww + 2), dtype=np.int32)
    p[1:-1, 1:-1] = g
    below, above = p[:-1, 1:-1], p[1:, 1:-1]
    left, right = p[1:-1, :-1], p[1:-1, 1:]
    hw = (below != above) & ~oh
    vw = (left != right) & ~ov
    m1 = n + 1
    cells = np.bincount(g.ravel(), minlength=m1).astype(float)
    sides = (np.bincount(below[hw], minlength=m1) + np.bincount(above[hw], minlength=m1)
             + np.bincount(left[vw], minlength=m1) + np.bincount(right[vw], minlength=m1)).astype(float)
    a, b, c, d = p[:-1, :-1], p[:-1, 1:], p[1:, :-1], p[1:, 1:]          # sw, se, nw, ne cells of each vertex
    hwp = np.zeros((Hh + 1, Ww + 2), dtype=bool)
    hwp[:, 1:-1] = hw
    vwp = np.zeros((Hh + 2, Ww + 1), dtype=bool)
    vwp[1:-1, :] = vw
    s_, n_ = vwp[:-1, :], vwp[1:, :]
    w_, e_ = hwp[:, :-1], hwp[:, 1:]
    corr = np.zeros(m1)
    corners = np.zeros(m1)
    for cell, o1, o2 in ((a, b, c), (b, a, d), (c, a, d), (d, b, c)):
        corners += np.bincount(cell[(cell != o1) & (cell != o2) & (cell > 0)], minlength=m1)
    for miss, x1, x2, x3 in ((a, b, c, d), (b, a, d, c), (c, a, d, b), (d, b, c, a)):
        corners += np.bincount(x1[(x1 == x2) & (x2 == x3) & (miss != x1) & (x1 > 0)], minlength=m1)
    for cell, o1, o2, sa, sb in ((a, b, c, s_, w_), (b, a, d, s_, e_), (c, a, d, n_, w_), (d, b, c, n_, e_)):
        conv = (cell != o1) & (cell != o2) & sa & sb & (cell > 0)
        corr += np.bincount(cell[conv], minlength=m1)
    for miss, x1, x2, x3, sa, sb in ((a, b, c, d, s_, w_), (b, a, d, c, s_, e_), (c, a, d, b, n_, w_), (d, b, c, a, n_, e_)):
        refl = (x1 == x2) & (x2 == x3) & (miss != x1) & (x1 > 0) & sa & sb
        corr -= np.bincount(x1[refl], minlength=m1)
    area = cells * G_M * G_M - D * G_M * sides + D * D * corr
    # clear rectangle: per room its cell box (over its cells, not a room x grid array), less the insets at the extreme
    # sides, none where some side of the room on that extreme line is open
    ys, xs = np.nonzero(g)
    rm = g[ys, xs]
    big = 1 << 20
    x0 = np.full(m1, big); x1 = np.full(m1, -1); y0 = np.full(m1, big); y1 = np.full(m1, -1)
    np.minimum.at(x0, rm, xs); np.maximum.at(x1, rm, xs); np.minimum.at(y0, rm, ys); np.maximum.at(y1, rm, ys)
    lo = np.bincount(rm[(xs == x0[rm]) & ov[ys, xs]], minlength=m1) > 0
    ro = np.bincount(rm[(xs == x1[rm]) & ov[ys, xs + 1]], minlength=m1) > 0
    bo = np.bincount(rm[(ys == y0[rm]) & oh[ys, xs]], minlength=m1) > 0
    to = np.bincount(rm[(ys == y1[rm]) & oh[ys + 1, xs]], minlength=m1) > 0
    RX = (x1 - x0 + 1) * G_M - np.where(lo, 0.0, D) - np.where(ro, 0.0, D)
    RY = (y1 - y0 + 1) * G_M - np.where(bo, 0.0, D) - np.where(to, 0.0, D)
    RX[0] = RY[0] = 0.0
    return area, RX, RY, corners


def measures_batch(g3: np.ndarray, oh3: np.ndarray, ov3: np.ndarray, n: int) -> tuple:
    """`measures` for B stretched grids of one interior at once (g3 [B, H, W], oh3 [B, H+1, W], ov3 [B, H, W+1]): the
    same four arrays, each [B, n+1]. One pass of numpy calls for all band choices of a variant (H346 speed work)."""
    B, Hh, Ww = g3.shape
    m1 = n + 1
    off = (np.arange(B) * m1)[:, None, None]
    p = np.zeros((B, Hh + 2, Ww + 2), dtype=np.int32)
    p[:, 1:-1, 1:-1] = g3
    po = p + off
    below, above = p[:, :-1, 1:-1], p[:, 1:, 1:-1]
    left, right = p[:, 1:-1, :-1], p[:, 1:-1, 1:]
    hw = (below != above) & ~oh3
    vw = (left != right) & ~ov3
    tot = B * m1

    def bc(x):
        return np.bincount(x, minlength=tot)
    cells = bc((g3 + off).ravel()).astype(float)
    sides = (bc(po[:, :-1, 1:-1][hw]) + bc(po[:, 1:, 1:-1][hw]) + bc(po[:, 1:-1, :-1][vw]) + bc(po[:, 1:-1, 1:][vw])).astype(float)
    a, b, c, d = p[:, :-1, :-1], p[:, :-1, 1:], p[:, 1:, :-1], p[:, 1:, 1:]
    ao, bo_, co, do = po[:, :-1, :-1], po[:, :-1, 1:], po[:, 1:, :-1], po[:, 1:, 1:]
    hwp = np.zeros((B, Hh + 1, Ww + 2), dtype=bool)
    hwp[:, :, 1:-1] = hw
    vwp = np.zeros((B, Hh + 2, Ww + 1), dtype=bool)
    vwp[:, 1:-1, :] = vw
    s_, n_ = vwp[:, :-1, :], vwp[:, 1:, :]
    w_, e_ = hwp[:, :, :-1], hwp[:, :, 1:]
    corr = np.zeros(tot)
    corners = np.zeros(tot)
    for cell, cello, o1, o2, sa, sb in ((a, ao, b, c, s_, w_), (b, bo_, a, d, s_, e_), (c, co, a, d, n_, w_), (d, do, b, c, n_, e_)):
        base = (cell != o1) & (cell != o2) & (cell > 0)
        corners += bc(cello[base])
        corr += bc(cello[base & sa & sb])
    for miss, x1, x1o, x2, x3, sa, sb in ((a, b, bo_, c, d, s_, w_), (b, a, ao, d, c, s_, e_), (c, a, ao, d, b, n_, w_), (d, b, bo_, c, a, n_, e_)):
        base = (x1 == x2) & (x2 == x3) & (miss != x1) & (x1 > 0)
        corners += bc(x1o[base])
        corr -= bc(x1o[base & sa & sb])
    area = cells * G_M * G_M - D * G_M * sides + D * D * corr
    bs, ys, xs = np.nonzero(g3)
    rm = g3[bs, ys, xs] + bs * m1
    big = 1 << 20
    x0 = np.full(tot, big); x1 = np.full(tot, -1); y0 = np.full(tot, big); y1 = np.full(tot, -1)
    np.minimum.at(x0, rm, xs); np.maximum.at(x1, rm, xs); np.minimum.at(y0, rm, ys); np.maximum.at(y1, rm, ys)
    lo = bc(rm[(xs == x0[rm]) & ov3[bs, ys, xs]]) > 0
    ro = bc(rm[(xs == x1[rm]) & ov3[bs, ys, xs + 1]]) > 0
    bo = bc(rm[(ys == y0[rm]) & oh3[bs, ys, xs]]) > 0
    to = bc(rm[(ys == y1[rm]) & oh3[bs, ys + 1, xs]]) > 0
    RX = (x1 - x0 + 1) * G_M - np.where(lo, 0.0, D) - np.where(ro, 0.0, D)
    RY = (y1 - y0 + 1) * G_M - np.where(bo, 0.0, D) - np.where(to, 0.0, D)
    RX[::m1] = 0.0
    RY[::m1] = 0.0
    sh = (B, m1)
    return area.reshape(sh), RX.reshape(sh), RY.reshape(sh), corners.reshape(sh)


def one_piece(mask: np.ndarray) -> bool:
    """Whether the cells of `mask` form one 4-connected piece."""
    cells = set(zip(*np.nonzero(mask)))
    if not cells:
        return False
    stack = [next(iter(cells))]
    seen = {stack[0]}
    while stack:
        y, x = stack.pop()
        for c in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if c in cells and c not in seen:
                seen.add(c)
                stack.append(c)
    return len(seen) == len(cells)


def width_at_least(mask: np.ndarray, k: int) -> bool:
    """Whether every cell of `mask` lies in a k x k square of mask cells (geom's min_width_grids >= k)."""
    if k <= 1:
        return bool(mask.any())
    H, W = mask.shape
    if H < k or W < k:
        return False
    Sm = np.zeros((H + 1, W + 1), dtype=np.int32)
    Sm[1:, 1:] = mask.astype(np.int32).cumsum(0).cumsum(1)
    win = Sm[k:, k:] - Sm[:-k, k:] - Sm[k:, :-k] + Sm[:-k, :-k]
    anc = np.zeros((H, W), dtype=np.int32)
    anc[:H - k + 1, :W - k + 1] = (win == k * k)
    A = np.zeros((H + 1, W + 1), dtype=np.int32)
    A[1:, 1:] = anc.cumsum(0).cumsum(1)
    yy, xx = np.nonzero(mask)
    y1, x1 = yy + 1, xx + 1
    y0, x0 = np.maximum(yy - k + 1, 0), np.maximum(xx - k + 1, 0)
    cnt = A[y1, x1] - A[y0, x1] - A[y1, x0] + A[y0, x0]
    return bool((cnt > 0).all())


# ---------------------------------------------------------------------------------------------- one variant --

def variant(plan: dict, W: int, H: int, t: int, facts_rooms: list, letters: dict | None = None) -> dict:
    """Everything the fast check reads of an interior's plan under mirror `t` (module docstring). `facts_rooms`: the
    stored measure's rooms (`facts.meas.m.rooms`); `letters`: `facts['letters']`, the measure's letter -> the plan's."""
    from .. import plan2 as P2
    m = S.sym(S.parse(P2.lift(plan), W, H), t)     # lifted as the measure reads it: an Open kitchen is a Kitchen with room lines
    bi = S.band_info(m)
    arr, chars, types = bi["arr"], bi["chars"], bi["types"]
    n = len(chars)
    fr = {r["char"]: r for r in facts_rooms}
    pl2me = {pc: mc for mc, pc in (letters or {}).items()}        # the plan's letter -> the measure's (H340 round 2)
    A0, RX, RY, W0, KC0 = (np.zeros(n + 1) for _ in range(5))
    jt: list = [None] * (n + 1)
    bb = np.zeros((n + 1, 4), dtype=int)
    for i, ch in enumerate(chars, 1):
        mc = pl2me.get(ch, ch)
        if fr and mc not in fr:
            raise S.Bad("room letters do not match the facts")
        y = fr.get(mc) or {}
        p2 = y.get("plan2") or {}
        A0[i] = p2.get("clear_area_m2") or 0.0
        rx, ry = (p2.get("clear_rect_m") or [0, 0])
        ys_, xs_ = np.nonzero(arr == i)
        bb[i] = [xs_.min(), xs_.max(), ys_.min(), ys_.max()]
        # the stored rect is in the own plan's frame; a mirror keeps the sides, so only the orientation is checked
        if (y.get("bbox_w_grids"), y.get("bbox_h_grids")) == (bb[i][3] - bb[i][2] + 1, bb[i][1] - bb[i][0] + 1) and \
                y.get("bbox_w_grids") != y.get("bbox_h_grids"):
            rx, ry = ry, rx
        RX[i], RY[i] = rx, ry
        W0[i] = p2.get("clear_width_grids") or 0.0
        KC0[i] = min(y.get("min_width_grids") or 0, 8)
        # the rules' room.judged_type: an Open kitchen is judged as a kitchen unless its opening makes it open (round 1)
        jt[i] = "Open kitchen" if p2.get("kitchen_kind") == "open" else (p2.get("type") or y.get("type"))
    hs, vs = bi["hs"], bi["vs"]
    ents = [(s, e) for s, e in m["doors"] if e.get("from") == "entrance"]
    open_rooms = np.zeros(n + 1, dtype=bool)
    for (ln, x) in hs["open"]:
        for yy in (ln - 1, ln):
            if 0 <= yy < H and arr[yy, x]:
                open_rooms[arr[yy, x]] = True
    for (ln, y) in vs["open"]:
        for xx in (ln - 1, ln):
            if 0 <= xx < W and arr[y, xx]:
                open_rooms[arr[y, xx]] = True
    mat, cl, rl = S.reduced_of(arr)
    oh, ov = open_masks(H, W, hs["open"], vs["open"])
    f0 = measures(arr, oh, ov, n)[0]
    for ax in ("x", "y"):
        bi[ax].pop("arr", None)
    return {"cells0": np.bincount(arr.ravel(), minlength=n + 1), "f0": f0, "oh": oh, "ov": ov, "t": t, "arr": arr,
            "chars": chars, "types": types, "jt": jt, "A0": A0, "RX": RX, "RY": RY, "W0": W0, "KC0": KC0,
            "open_rooms": open_rooms, "bb": bb, "x": bi["x"], "y": bi["y"], "mat": mat, "cl": cl, "rl": rl,
            "ent": [(s, e.get("room")) for s, e in ents], "ent_room": (ents[0][1].get("room") if ents else None),
            "wet": [i for i, ty in enumerate(types) if ty in WETT], "plan": S.unparse(m), "W": W, "H": H}


def _info(v: dict, ax: str) -> dict:
    return dict(v[ax], arr=(v["arr"] if ax == "x" else v["arr"].T))


# ------------------------------------------------------------------------------------------------ the index --

def index_key(state: str, stamp: str, fset: str, zkey: str) -> str:
    return f"{state}_{stamp}_{fset}_{zkey}"


def index_path(home, key: str) -> Path:
    return Path(home).joinpath(*DIR) / f"{key}.pkl"


def build(home, store_path, stamp: str, fset: str, zkey: str, *, state: str | None = None, log=None) -> dict:
    """The index of every archive interior of `home` with stored facts under (stamp, fset, zkey) in the store at
    `store_path`: {format, meta, vars {(interior, mirror): variant}, by_key {(type, pattern): [(interior, mirror)]}}."""
    from . import compliance as CO
    from ..core import doorwall, drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
    A = drawing_keys
    t0 = time.time()
    st = CO.FactsStore(store_path)
    try:
        rows, info = CO.interiors(home, None, st)
        keys = {CO.facts_key(r["id"], r["shape_id"], stamp, fset, zkey): r for r in rows if not r.get("left_out")}
        got = st.get_many(keys)
    finally:
        st.close()
    t1 = time.time()
    vars_, by_key, bad = {}, collections.defaultdict(list), collections.Counter()
    for k, r in keys.items():
        f = got.get(k)
        if not f or not (f.get("meas") or {}).get("m"):
            bad["no facts"] += 1
            continue
        Wd, Ht, _cells = A.key_raster(r["outline_key"])
        for t in range(4):
            try:
                v = variant(f["plan"], Wd, Ht, t, f["meas"]["m"]["rooms"], f.get("letters"))
            except (S.Bad, KeyError, ValueError) as e:
                bad[str(e)[:80]] += 1
                continue
            v.update(iid=r["id"], apt_type=r["apt_type"], outline_key=r["outline_key"], shape_id=r["shape_id"],
                     furn=((f["meas"]["m"].get("apartment") or {}).get("furn2") or {}).get("score"))
            vars_[(r["id"], t)] = v
            by_key[(r["apt_type"], v["mat"])].append((r["id"], t))
    meta = {"archive_state": state or info.get("archive_state"), "stamp": stamp, "fset": fset, "zkey": zkey,
            "interiors": len(keys), "variants": len(vars_), "keys": len(by_key), "bad": dict(bad),
            "seconds_load": round(t1 - t0, 2), "seconds_build": round(time.time() - t1, 2)}
    if log:
        log(f"stretch index: {meta}")
    return {"format": FORMAT, "meta": meta, "vars": vars_, "by_key": dict(by_key)}


def _atomic(f: Path, data: bytes) -> None:
    f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_name(f.name + f".tmp{os.getpid()}")
    tmp.write_bytes(data)
    os.replace(tmp, f)


def groups_dir(f: Path) -> Path:
    return Path(f).with_suffix("")


def save(ix: dict, f: Path) -> None:
    """The index in `f`, and its groups (one file per apartment type and outline pattern, without the plans) in the
    folder beside it, so a pool process loads only the groups its targets need (`load_group`)."""
    f = Path(f)
    gd = groups_dir(f)
    names = {}
    for i, (gk, lst) in enumerate(sorted(ix["by_key"].items(), key=lambda kv: repr(kv[0]))):
        sub = {k: {a: b for a, b in ix["vars"][k].items() if a != "plan"} for k in lst}
        _atomic(gd / f"g{i}.pkl", pickle.dumps({"key": gk, "list": lst, "vars": sub}, protocol=pickle.HIGHEST_PROTOCOL))
        names[gk] = f"g{i}.pkl"
    _atomic(gd / "groups.pkl", pickle.dumps(names, protocol=pickle.HIGHEST_PROTOCOL))
    _atomic(f, pickle.dumps(ix, protocol=pickle.HIGHEST_PROTOCOL))


_GROUPS: dict = {}           # (folder, group key) -> group, in this process


def load_group(gd, gk) -> dict | None:
    """One group of the index from its folder (kept in the process): {key, list, vars}; None when the outline pattern
    has no interior."""
    gd = str(gd)
    k = (gd, gk)
    if k in _GROUPS:
        return _GROUPS[k]
    names = _GROUPS.get((gd, "__names__"))
    if names is None:
        names = _GROUPS[(gd, "__names__")] = pickle.loads((Path(gd) / "groups.pkl").read_bytes())
    nm = names.get(gk)
    g = pickle.loads((Path(gd) / nm).read_bytes()) if nm else None
    if len(_GROUPS) > 400:
        _GROUPS.clear()
    _GROUPS[k] = g
    return g


def ix_of_group(g: dict | None, gk) -> dict:
    """A partial index for `match` from one group."""
    return {"by_key": {gk: g["list"]} if g else {}, "vars": g["vars"] if g else {}}


def load(f: Path) -> dict | None:
    try:
        ix = pickle.loads(Path(f).read_bytes())
    except (OSError, pickle.UnpicklingError, EOFError, AttributeError, ImportError):
        return None
    return ix if isinstance(ix, dict) and ix.get("format") == FORMAT else None


def build_to(f, home, store_path, stamp, fset, zkey, state=None) -> dict:
    """Build and keep the index in `f` (for a pool process); returns its meta."""
    ix = build(home, store_path, stamp, fset, zkey, state=state)
    save(ix, Path(f))
    return ix["meta"]


# ------------------------------------------------------------------------------------------------ the target --

def target_ctx(brief: dict) -> dict | None:
    """What the fast check reads of an apartment's brief (`reuse.target_of`): the cells, facade sides per cell, the
    reduced outline and the entrance pairs; None when the brief has no shape."""
    from . import reuse as RU
    t = RU.target_of(brief)
    if t.get("shape") is None:
        return None
    Wd, Ht = t["W"], t["H"]
    occ = np.zeros((Ht, Wd), dtype=bool)
    for (x, y) in t["cells"]:
        occ[y, x] = True
    facm = np.zeros((Ht, Wd), dtype=np.int16)
    for sd in t["shape"]["sides"]:
        if RU.FLAG_CLASS.get(sd["flag"]) == "facade":
            (i, j) = sd["cell"]
            facm[j, i] += 1
    return {"t": t, "occ": occ, "facm": facm, "red": S.reduced_of(occ.astype(np.int16)), "pairs": RU._entrance_pairs(t),
            "sig": repr((t["key"], sorted(map(repr, t["sig"][0])), sorted(map(repr, t["sig"][1]))))}


# ------------------------------------------------------------------------------------------ the fast check --

def axis_maps(n: int, ops) -> tuple:
    """For one axis of n cells and its operations: (cell map: new cell -> old cell, line map: new line -> old line or
    -1 for a line inside a copied band, merged: new line -> the old line joined to it by a removed band or -1)."""
    cmap = list(range(n))
    lmap = list(range(n + 1))
    merged = [-1] * (n + 1)
    for op, pos, k in sorted(ops, key=lambda o: -o[1]):
        if op == "ins":
            i = cmap.index(pos) if pos in cmap else pos
            cmap[i + 1:i + 1] = [cmap[i]] * k
            j = i + 1
            lmap[j:j] = [-1] * k
            merged[j:j] = [-1] * k
        else:
            i = pos
            del cmap[i:i + k]
            # lines pos+1 .. pos+k go; line pos keeps, joined to old line pos+k
            merged[i] = lmap[i + k]
            del lmap[i + 1:i + k + 1]
            del merged[i + 1:i + k + 1]
    return np.array(cmap), np.array(lmap), np.array(merged)


def _lines(a: np.ndarray, lmap, merged, axis: int) -> np.ndarray:
    z = np.zeros_like(np.take(a, [0], axis=axis))
    pad = np.concatenate([a, z], axis=axis)            # index -1 reads the zero line
    out = np.take(pad, lmap, axis=axis)
    if (merged >= 0).any():
        out = out | np.take(pad, merged, axis=axis)
    return out


def stretch_grid(v: dict, xops, yops) -> tuple:
    """The stretched room grid and its open-side masks (oh: horizontal sides [line_y, x], ov: vertical [y, line_x])."""
    H, W = v["arr"].shape
    cx, lx, mx = axis_maps(W, xops)
    cy, ly, my = axis_maps(H, yops)
    g = v["arr"][np.ix_(cy, cx)]
    oh = _lines(v["oh"][:, cx], ly, my, 0)
    ov = _lines(v["ov"][cy, :], lx, mx, 1)
    return g, oh, ov


class Memo:
    """Room measures per (interior, mirror, bands): they do not depend on the target's sides; shared by every target
    of that outline. Bounded (cleared when full)."""

    def __init__(self, cap: int = 200_000):
        self.d: dict = {}
        self.cap = cap

    def get(self, k, fn):
        r = self.d.get(k)
        if r is None:
            if len(self.d) >= self.cap:
                self.d.clear()
            r = self.d[k] = fn()
        return r


MEMO = Memo()


BATCH_FIRST = 8          # band choices measured in the first batch of a variant (most pass or fail early)


def prepare(v: dict, combos: list, memo: Memo | None = None) -> None:
    """The stretched grids and room measures of several band choices of one variant in one vectorised pass, into the
    memo (those not kept yet)."""
    memo = MEMO if memo is None else memo
    todo = []
    for xc, yc in combos:
        k = (v["iid"], v["t"], tuple(xc), tuple(yc))
        if ("m",) + k not in memo.d:
            todo.append((k, memo.get(("g",) + k, lambda xc=xc, yc=yc: stretch_grid(v, list(xc), list(yc)))))
    if len(todo) < 2:
        return
    shapes = {x[1][0].shape for x in todo}
    if len(shapes) != 1:
        return
    n = len(v["chars"])
    A, RX, RY, CO = measures_batch(np.stack([x[1][0] for x in todo]), np.stack([x[1][1] for x in todo]),
                                   np.stack([x[1][2] for x in todo]), n)
    for j, (k, _g) in enumerate(todo):
        memo.get(("m",) + k, lambda j=j: (A[j], RX[j], RY[j], CO[j]))


def evaluate(v: dict, xops, yops, tc: dict, lim: dict, memo: Memo | None = None) -> tuple:
    """(True, None, detail) | (False, reason, words) | (None, pending reason, detail) for one band choice."""
    memo = MEMO if memo is None else memo
    n = len(v["chars"])
    jt = v["jt"]
    g = memo.get(("g", v["iid"], v["t"], tuple(xops), tuple(yops)), lambda: stretch_grid(v, xops, yops))
    g, oh, ov = g
    if g.shape != tc["occ"].shape or not ((g > 0) == tc["occ"]).all():
        return False, "outline mismatch", ""
    cnt = np.bincount(g.ravel(), minlength=n + 1)
    if cnt[1:].min() == 0:
        return False, "a room vanishes", ""
    fc = np.bincount(g.ravel(), weights=tc["facm"].ravel(), minlength=n + 1)
    mf, ft, hf = lim.get("min_facade"), lim.get("facade_types") or (), lim.get("hall_facade_max")
    for i in range(1, n + 1):
        if mf is not None and jt[i] in ft and fc[i] < mf:
            return False, "window-habitable", jt[i]
        if hf is not None and v["types"][i] == "Corridor" and fc[i] > hf:
            return False, "no-hall-on-facade", ""
    # the entrance as reuse.place_on sets it: the design's own where it lies on the target's entrance wall in its room,
    # else the first pair of the entrance wall whose two cells are the entrance room
    t = tc["t"]
    own_ok = bool(v["ent"])
    for (s, room) in v["ent"]:
        kind, ln, pos = s
        if kind == "v":
            x, y = S.map_line(ln, xops), S.map_line(pos, yops)
            cand = [(x - 1, y, "E"), (x, y, "W")]
        else:
            y, x = S.map_line(ln, yops), S.map_line(pos, xops)
            cand = [(x, y - 1, "N"), (x, y, "S")]
        sd = next((c for c in cand if (c[0], c[1]) in t["cells"]), None)
        if sd is None or sd not in t["door_wall"] or v["chars"][g[sd[1], sd[0]] - 1] != room:
            own_ok = False
            break
    entrance = "own"
    if not own_ok:
        room, entrance = v["ent_room"], None
        for pr in tc["pairs"]:
            cs = [g[y, x] for (x, y, _) in pr]
            if cs[0] and cs[0] == cs[1] and (room is None or v["chars"][cs[0] - 1] == room):
                entrance = pr
                break
        if entrance is None:
            return False, "entrance", ""
    lk = lim.get("own_key") or id(lim)
    ok, why, words, A, pending = memo.get(("s", lk, v["iid"], v["t"], tuple(xops), tuple(yops)),
                                          lambda: _size(v, xops, yops, g, oh, ov, lim, memo))
    if ok is False:
        return False, why, words
    det = {"areas": A, "grid": g, "entrance": entrance, "pending": pending}
    if pending:
        return None, "width of a narrowed room", det
    return True, None, det


def _size(v: dict, xops, yops, g, oh, ov, lim: dict, memo) -> tuple:
    """The verdict of the rules that read only the stretched rooms (not the target's sides): (ok, reason, words,
    areas, pending); kept per (criteria, interior, mirror, bands) in the memo."""
    n = len(v["chars"])
    jt = v["jt"]
    cnt = np.bincount(g.ravel(), minlength=n + 1)
    ma = lim.get("min_area")
    if ma and all(o[0] == "ins" for o in list(xops) + list(yops)):
        up = v["A0"] + (cnt - v["cells0"]) * G_M * G_M + 0.05      # copied bands only: a room grows by at most its cells
        for i in range(1, n + 1):
            if jt[i] in ma and up[i] < ma[jt[i]] - 1e-9:
                return False, "min-room-area", jt[i], None, []
    area_new, RX, RY, corners = memo.get(("m", v["iid"], v["t"], tuple(xops), tuple(yops)), lambda: measures(g, oh, ov, n))
    A = v["A0"] + (area_new - v["f0"])
    shrink = np.zeros(n + 1)              # rooms a removed band crosses: their clear width may fall
    for ops, ax in ((xops, 1), (yops, 0)):
        for op, pos, k in ops:
            if op == "del":
                for r in np.unique(np.take(v["arr"], range(pos, pos + k), axis=ax)):
                    if r:
                        shrink[r] += k
    pending = []
    mx, asp, at, mc, mw = lim.get("max_areas"), lim.get("max_aspect"), lim.get("aspect_types") or (), lim.get("max_corners"), lim.get("min_width")
    for i in range(1, n + 1):
        ty = jt[i]
        if ma and ty in ma and A[i] < ma[ty] - 1e-9:
            return False, "min-room-area", f"{ty} {A[i]:.2f}", None, []
        if mx and mx.get(ty) is not None and A[i] > mx[ty] + 1e-9:
            return False, "max-room-area", ty, None, []
        if asp and ty in at:
            lo, hi = min(RX[i], RY[i]), max(RX[i], RY[i])
            if lo <= 0 or round(hi / lo, 6) > asp + 1e-9:
                return False, "max-elongation", f"{ty} {hi:.2f}/{lo:.2f}", None, []
        if mc is not None and corners[i] > mc:
            return False, "max-corners", ty, None, []
        if mw and ty in mw and shrink[i] > 0:
            # a removed band can narrow the room: its width on the cells decides (the clear width lies within 0.24 grid
            # steps below it on 10,574 of 10,590 pool rooms); a room with room lines or a larger gap stays pending
            from ..evals.measures import geom as GM
            if not width_at_least(g == i, min(int(np.ceil(mw[ty] - 1e-9)), GM.MAX_K)):
                return False, "min-room-width", ty, None, []
            if v["KC0"][i] - v["W0"][i] > 0.24 + 1e-6 or v["open_rooms"][i]:
                pending.append("width")
    if shrink.any():
        for i in np.nonzero(shrink)[0]:
            if not one_piece(g == i):
                return False, "room-one-piece", jt[i], None, []
    if lim.get("bedl"):
        beds = [A[i] for i in range(1, n + 1) if jt[i] == "Bedroom"]
        kids = [A[i] for i in range(1, n + 1) if jt[i] == "Children"]
        if beds and kids and round(max(kids), 2) > round(max(beds), 2):
            return False, "bedroom-largest", "", None, []
    return True, None, "", A, sorted(set(pending))


def wet_boxes(v: dict, g: np.ndarray) -> list:
    """The wet rooms after the stretch as cell boxes in the target's frame [{type, box [x0, y0, x1, y1]}]."""
    out = []
    for i in v["wet"]:
        ys, xs = np.nonzero(g == i)
        if len(xs):
            out.append({"type": v["types"][i], "box": [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())]})
    return out


def certainty(lim: dict, pending: list) -> tuple:
    """("certain" | "furniture pending" | "pending", what is not known yet by name)."""
    pend = (["furniture"] if (lim.get("furniture_min") is not None or lim.get("f60")) else []) + list(pending)
    pend += [f"check:{x}" for x in lim.get("unknown_checks") or []]
    pend += [f"not checked yet:{x}" for x in lim.get("not_checked") or []]
    if not pend:
        return "certain", []
    return ("furniture pending" if pend == ["furniture"] else "pending"), pend


def match(ix: dict, lim: dict, tc: dict, apt_type: str, pool: set, stop: int | None = None, memo: Memo | None = None) -> tuple:
    """([{iid, t, xops, yops, certainty, pending, wet, entrance, src_furn}], {reason: count}) for one target; `stop`
    returns after that many matches whose plan rules are certain or pending only on furniture (1: Floor's "is there
    any", IN111). Matches are listed per interior once, the first band choice that passes (or a pending one)."""
    mat, cl_t, rl_t = tc["red"]
    found, why = {}, collections.Counter()
    for (iid, t) in ix["by_key"].get((apt_type, mat), []):
        if iid not in pool or (iid in found and "width" not in found[iid]["pending"]):
            continue
        v = ix["vars"][(iid, t)]
        dx = [b - a for a, b in zip(v["cl"], cl_t)]
        dy = [b - a for a, b in zip(v["rl"], rl_t)]
        if not any(dx) and not any(dy):
            why["same outline (exact or outline tier of today)"] += 1
            continue
        if max(abs(d) for d in dx + dy) > S.MAXBAND:
            why["stretch over 3.75 m"] += 1
            continue
        xo = S.axis_options(_info(v, "x"), v["cl"], cl_t)
        yo = S.axis_options(_info(v, "y"), v["rl"], rl_t) if xo is not None else None
        if xo is None or yo is None:
            why["no band outside the wet rooms and doors"] += 1
            continue
        best, held, last = None, None, None
        combos = list(itertools.islice(itertools.product(itertools.product(*xo), itertools.product(*yo)), MAXCOMBO))
        if len(combos) > 1:
            prepare(v, combos[:BATCH_FIRST], memo)
        for n_, (xc, yc) in enumerate(combos):
            if n_ == BATCH_FIRST:
                prepare(v, combos[BATCH_FIRST:], memo)
            ok, r, det = evaluate(v, list(xc), list(yc), tc, lim, memo)
            if ok:
                best = (list(xc), list(yc), det)
                break
            if ok is None and held is None:
                held = (list(xc), list(yc), det)
            last = r
        if best is None and held is not None:
            best = held
        if best:
            if iid in found and "width" in best[2]["pending"]:
                continue
            cert, pend = certainty(lim, best[2]["pending"])
            found[iid] = {"iid": iid, "t": t, "xops": best[0], "yops": best[1], "certainty": cert, "pending": pend,
                          "wet": wet_boxes(v, best[2]["grid"]), "entrance": best[2]["entrance"], "src_furn": v.get("furn")}
        else:
            why["fails " + str(last)] += 1
        if stop and sum(1 for f in found.values() if "width" not in f["pending"]) >= stop:
            break
    return list(found.values()), why
