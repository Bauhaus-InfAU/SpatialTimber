"""The automatic placement of the windows (T018; decisions AP66, AP67, AP68, with AP60's way of the doors;
`WINDOWS.md` section 9; H164). A fixed script, no agent: one deterministic function on the server (`rule`), so
the page and the chat ask the server and there is one implementation.

The rule (`rule`, every number a named constant below): per floor, from the designs shown (the accepted design of each
apartment of the subdivision, while it fits its outline; an apartment without one gets no automatic windows, its facade
keeps counting as glazed, AP65), for each habitable space (a living room, studio, bedroom, children's room or kitchen,
an open kitchen counted with the living room or studio it opens onto: `window_flags`' spaces) and each of its walls
(AP65's wall: a room's straight run along one outside side; the facade, and since AP67 the wall between a room and its
own loggia, split by the loggia's door), windows of 1.25, 1.875 or 2.5 m on the 0.625 m grid, sill and head from the
settings, so the space reaches at least 1/8 of its floor in window area (the window area of `window_flags`' "less than
1/8", the architect's windows on its walls counted): every wall without a window gets one window centred on its free part; then,
while the space is below one eighth, the window of the least glass grows to the next size or the wall takes one more,
spread evenly; at least 1.25 m of wall between two windows and, on the facade, 0.625 m from a room's corners and a
wall's end; on a wall to the loggia a window may reach the loggia's corner and the door's jamb (AP67), so each stretch of
1.25 m beside the loggia's door takes one.
Never in front of a loggia (a loggia is no habitable room), on a loggia's side walls to a neighbour or a core, behind the
gable bracing, across a free-standing wall's end, or within 1.25 m of a window the architect placed; baths, WCs, halls and
stores get none. A support standing in a window (R20, H284) is its mullion: the window is split there and loses only
the support's width (`SUPPORT_SIDE`), its glass counted without it; a piece beside the support shorter than
`MIN_PIECE` is never left: the window is moved or widened by whole modules on its free part so the support stands at
its end or leaves both pieces at least that long, keeping its glass as near as it can (`fit`), and left out when its
wall allows none. The architect's window with such a sliver is moved or widened the same way on the facade's free modules by
the next run of its floor, else cut back to its longest part without one, else removed, and the run's words name it. Every window it places lies in front of one room only, so it passes W1's checks and raises none of W2's
window flags.

Automatic versus the architect's (AP66, the way the doors work, AP60): an automatic window has `by: "auto"` and `placed`, the
script's memory of where it put it (`{wall, span, room}`; `apartment` for one on a loggia's wall). It is placed again
whenever the designs shown on its floor change (`follow`, the page asks when its designs change: accept, replace, a saved
edit, a new subdivision; the signature `sig` per floor) or the placement runs (`place`, `on`, the chat). A window the architect
moves, resizes or changes the heights of becomes their (`windows.apply_ops`) and is kept; one they delete is remembered
(`auto.deleted`: floor, side, line, the wall and the span) and left out by every later run while that wall stays as it is;
a deletion whose wall is no longer there (the room changed) is forgotten at the next run of its floor. `place` forgets the
floor's deletions and places everything now. A run is one step of the canvas's timeline: its steps and their inverse
(`inverse_ops`) are kept with it (`auto.runs`), so Ctrl+Z on the canvas undoes it and Ctrl+Y does it again through
`windows_edit`. The architect's window on a loggia's wall that a door now crosses (AP68: a door placed where a window is takes
that stretch) is cut back by the next run to its longest part beside the door of at least 1.25 m, else removed, and the
run's words name it.

The switch (`auto.off`, the floors switched off): per building version and floor, on by default. Per building version
because the windows belong to it (AP33); per floor because "turn off the automatic windows on floor 2" is a natural wish
and each floor has its own windows (AP61). `on` switches it on and places; `off` switches it off and removes the
automatic windows (the architect's stay); `clear` removes the automatic windows and remembers each as deleted (the switch stays);
`place` switches on, forgets the deletions and places now; `auto` makes one window automatic again (the chip's way back)
and places its floor.

    <project>/windows/B<n>.json (`windows.py`'s file) gets one optional key, written by this module and `windows.py`:
        auto: {off: [floors], deleted: [{floor, side, line, apartment, wall, span}], sig: {"<floor>": <signature>},
               sub: <subdivision of the last run>, next_run: <n>, runs: [the last MAX_RUNS runs: {id: "A<n>", at, by,
               action, floors, ops, inv, words, follow}]}

Route (part `window_auto`): `windows_auto {folder, subdivision?, action: follow | place | on | off | clear | auto,
floor?, id?}` answers as `windows` with `run` (the run's record, or null when nothing changed) and `rooms` (per floor the
habitable spaces that could not reach one eighth, with why). The desk verb `windows auto place|on|off|clear [floor]` runs
the same function when the orchestrator's turn has ended (`chat.py`, `desk.py`).
"""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path

from . import architect as AR
from . import project as PJ
from . import window_flags as WF
from . import windows as W

PREFIX = "/api/studio/"
G = W.G
RULE = "auto@3"                 # the rule's version: a change of the rule places every floor again (auto@3: a support is a mullion, R20)
SIZES = (2, 3, 4)               # the window widths in modules: 1.25, 1.875 and 2.5 m
GAP = 2                         # modules of wall between two windows: 1.25 m
CORNER = 1                      # modules from a room's corner and a wall's end on the facade: 0.625 m
LOGGIA_CORNER = 0               # on a wall to a loggia none, from the loggia's corner to the door's jamb (AP67: the architect
                                # marked the whole 1.25 m stretches either side of the loggia's door, "i want windows here")
SHARE = 1 / 8                   # the window area a space reaches: one eighth of its floor (Musterbauordnung section 47 (2))
SUPPORT_SIDE = 0.15             # the side of a support's square in the facade's line: the panel's width (R12, R20; the
                                # page's studio/supportSquares.ts with studio/plan2.ts PANEL_M): a window's mullion there
MIN_PIECE = 0.6                 # the least glass beside a support (R20): no rule of the repo states one; H284's choice
ACTIONS = ("follow", "place", "on", "off", "clear", "auto")
MAX_RUNS = 30


class AutoError(ValueError):
    pass


# --------------------------------------------------------------------------------------------------- the rule --

def _configs(F: int) -> list[tuple[int, int]]:
    """The window sets a free stretch of `F` modules takes: (count, size), by area, then fewer windows first."""
    out = []
    for s in SIZES:
        n = 1
        while n * s + (n - 1) * GAP <= F:
            out.append((n, s))
            n += 1
    return sorted(out, key=lambda c: (c[0] * c[1], c[0], c[1]))


def spread(a: int, b: int, n: int, s: int) -> list[tuple[int, int]]:
    """`n` windows of `s` modules spread evenly over the free stretch [a, b): each centred in its share of the stretch
    (one window: centred on it); where the shares leave less than `GAP` between two, packed `GAP` apart and centred."""
    F = b - a
    out = []
    for i in range(n):
        c = a + F * (i + 0.5) / n
        lo = math.floor(c - s / 2 + 0.5)
        out.append((lo, lo + s))
    ok = out[0][0] >= a and out[-1][1] <= b and all(out[i + 1][0] - out[i][1] >= GAP for i in range(n - 1))
    if ok:
        return out
    T = n * s + (n - 1) * GAP
    lo = a + (F - T) // 2
    return [(lo + i * (s + GAP), lo + i * (s + GAP) + s) for i in range(n)]


def _runs(keys: list[tuple]) -> list[tuple]:
    """Consecutive positions per (side, line) as runs (side, line, from, to)."""
    by: dict = {}
    for side, line, pos in keys:
        by.setdefault((side, line), set()).add(pos)
    out = []
    for (side, line), ps in by.items():
        ps = sorted(ps)
        a = ps[0]
        for k in range(1, len(ps) + 1):
            if k == len(ps) or ps[k] != ps[k - 1] + 1:
                out.append((side, line, a, ps[k - 1] + 1))
                if k < len(ps):
                    a = ps[k]
    return sorted(out, key=lambda r: (W.SIDES.index(r[0]), r[1], r[2]))


def _side_of(i: int, j: int, s: str) -> tuple:
    line, pos = W._ACROSS[s][1](i, j)
    return (s, line, pos)


def _height(w: dict, sill: float, head: float) -> float:
    s = w.get("sill_m") if w.get("sill_m") is not None else sill
    h = w.get("head_m") if w.get("head_m") is not None else head
    return max(0.0, h - s)


def _in_gable(side: str, line: int, k: int, gables: list) -> bool:
    """Module k of a facade line lies behind a braced gable bay (the flag "behind the gable bracing" of W2)."""
    h = side in ("N", "S")
    c = -1 if side in ("S", "W") else 1
    lo, hi, at = k * G, (k + 1) * G, line * G
    for g in gables:
        a, b = g["a"], g["b"]
        ax, ac = (0, 1) if h else (1, 0)
        if abs(a[ac] - b[ac]) > WF.EPS:
            continue
        out_m = (a[ac] - at) * c
        if out_m < -WF.EPS or out_m > WF.GABLE_REACH:
            continue
        if min(max(a[ax], b[ax]), hi) - max(min(a[ax], b[ax]), lo) > WF.EPS:
            return True
    return False


def _free_points(pl, side: str, line: int) -> set:
    """Grid points along a line where a free-standing wall of the plan meets it (a window must not run across one)."""
    out = set()
    h = side in ("N", "S")
    at = line * G
    for seg in pl.free:
        for p in seg:
            if abs((p[1] if h else p[0]) - at) < WF.EPS:
                out.add(round((p[0] if h else p[1]) / G))
    return out


def _cuts(supports, side: str, line: int) -> list[tuple[float, float]]:
    """The supports' squares on a facade line as intervals along it in metres (R20): a support whose point on the
    outline (`window_flags.facade_supports`) lies on the line, `SUPPORT_SIDE` wide centred there."""
    h = side in ("N", "S")
    at, half = line * G, SUPPORT_SIDE / 2
    out = []
    for f in supports or []:
        perp, along = (f[1], f[0]) if h else (f[0], f[1])
        if abs(perp - at) <= WF.EPS:
            out.append((along - half, along + half))
    return sorted(out)


def pieces(lo: int, hi: int, cuts) -> list[float]:
    """The lengths in metres of the glass of window [lo, hi) (grid indices) between the supports standing in it: a
    support is its mullion (R20)."""
    a, b = lo * G, hi * G
    out, x = [], a
    for c0, c1 in cuts:
        if c1 <= a + WF.EPS or c0 >= b - WF.EPS:
            continue
        out.append(max(0.0, c0 - x))
        x = max(x, c1)
    out.append(max(0.0, b - x))
    return [v for v in out if v > WF.EPS]


def glass_len(lo: int, hi: int, cuts) -> float:
    """The window's glass length in metres: its width less the supports standing in it."""
    return sum(pieces(lo, hi, cuts))


def sliver(lo: int, hi: int, cuts) -> bool:
    """A piece of glass beside a support shorter than `MIN_PIECE` (none when no support stands in the window)."""
    ps = pieces(lo, hi, cuts)
    if sum(ps) >= (hi - lo) * G - WF.EPS:
        return False
    return not ps or any(v < MIN_PIECE - WF.EPS for v in ps)


def fit(lo: int, hi: int, free: set, taken: list, gap: int, cuts, least: int = 2):
    """Window [lo, hi) moved or widened by whole modules so no support leaves a sliver in it (R20): every place [x, x +
    w) on the modules `free` (w from one module wider down to `least`), clear of the windows `taken` by `gap` modules,
    without a sliver; the one whose glass is nearest the window's width, then nearest its middle, then the lower. None
    when the wall allows none."""
    n, mid, want = hi - lo, (lo + hi) / 2, (hi - lo) * G
    best = None
    widths = [n + 1, n] + list(range(n - 1, least - 1, -1))
    for w in widths:
        if w < least:
            continue
        for x in range(min(free, default=lo), max(free, default=hi) - w + 2):
            if any(k not in free for k in range(x, x + w)):
                continue
            if any(x < t1 + gap and t0 - gap < x + w for t0, t1 in taken):
                continue
            if sliver(x, x + w, cuts):
                continue
            key = (abs(glass_len(x, x + w, cuts) - want), abs(x + w / 2 - mid), x)
            if best is None or key < best[0]:
                best = (key, (x, x + w))
    return None if best is None else best[1]


def rule(inp: dict) -> dict:
    """The automatic windows of one floor (see the module's text). `inp`: {floor, contour (the building's outline rings,
    world metres), gables ([{a, b}], `window_flags.gable_bays`), apartments: [{id, plan}] (the plans shown, placed
    drawings), keep: the floor's windows the script does not own (the architect's, a card's; with `apartment` for one on a
    loggia's wall), deleted: the floor's remembered deletions, sill, head, supports: the supports' points on the outline
    (R20, `window_flags.facade_supports`; none when left out)}. Answers {windows: [{floor, side, line, from,
    to, apartment?, placed: {wall, span, room}}], rooms: [{apartment, room, floor_m2, need_m2, glass_m2, reached, why}],
    walls: [(side, line, from, to, apartment or None)] the walls it saw (a deletion on another wall is forgotten)}."""
    floor = inp["floor"]
    contour = inp.get("contour") or []
    gables = inp.get("gables") or []
    sill, head = float(inp.get("sill", 0.9)), float(inp.get("head", 2.25))
    hgt = max(0.0, head - sill)
    keep = [w for w in inp.get("keep") or []]
    deleted = [d for d in inp.get("deleted") or []]
    supports = [(float(f[0]), float(f[1])) for f in inp.get("supports") or []]
    out_w, out_r, walls_seen = [], [], []
    for a in inp.get("apartments") or []:
        if not isinstance(a.get("plan"), dict):
            continue
        apt = a["id"]
        pl = WF._Plan(a["plan"])
        owner = {}
        for r in pl.rooms:
            for c in pl.cells[r["key"]]:
                owner[c] = r
        # the habitable spaces, as the flags count them
        spaces, idx = [], {}
        for r in pl.rooms:
            t = r.get("type")
            if (t in WF.HABITABLE or t == WF.OPEN_KITCHEN) and not pl.host.get(r["key"]):
                idx[r["key"]] = len(spaces)
                spaces.append((r, [r]))
        for r in pl.rooms:
            hk = pl.host.get(r["key"]) if r.get("type") in (WF.OPEN_KITCHEN, WF.KITCHEN) else None
            if hk and hk in idx:
                spaces[idx[hk]][1].append(r)
        for host, rooms in spaces:
            cells = set()
            for r in rooms:
                cells |= pl.cells[r["key"]]
            floor_m2 = sum(float(r.get("area_m2") or 0) for r in rooms)
            need = floor_m2 * SHARE
            # the space's walls: per room its runs to the outside (facade) and to its own loggia (split at a door)
            walls = []          # [{side, line, from, to, apartment, room, kind}]
            for r in rooms:
                fac, log = [], []
                for (i, j) in pl.cells[r["key"]]:
                    for s, (di, dj) in W._STEP.items():
                        n = (i + di, j + dj)
                        if n in pl.cells[r["key"]]:
                            continue
                        o = owner.get(n)
                        key = _side_of(i, j, s)
                        if o is not None and o.get("type") in W.OUTDOOR:
                            ax = "h" if s in ("N", "S") else "v"
                            if f"{ax}|{key[1]}|{key[2]}" not in pl.doors:
                                log.append(key)
                        elif o is None and contour and not WF.in_rings((n[0] + 0.5) * G, (n[1] + 0.5) * G, contour):
                            fac.append(key)
                for kind, keys in (("facade", fac), ("loggia", log)):
                    for (s, line, f0, t0) in _runs(keys):
                        walls.append({"side": s, "line": line, "from": f0, "to": t0, "room": r.get("name"), "kind": kind,
                                      "apartment": apt if kind == "loggia" else None})
            have = 0.0
            for w in keep:
                sc = _cuts(supports, w["side"], w["line"])
                for pos in range(w["from"], w["to"]):
                    if WF._cell_ij(w, pos) in cells:
                        have += glass_len(pos, pos + 1, sc) * _height(w, sill, head)     # less a mullion (R20)
            segs = []           # [{wall index, a, b}]
            for wi, wl in enumerate(walls):
                walls_seen.append((wl["side"], wl["line"], wl["from"], wl["to"], wl["apartment"]))
                cm = CORNER if wl["kind"] == "facade" else LOGGIA_CORNER
                ok = set(range(wl["from"] + cm, wl["to"] - cm))
                if wl["kind"] == "facade":
                    ok = {k for k in ok if not _in_gable(wl["side"], wl["line"], k, gables)}
                wl["mine"] = False
                for w in keep:
                    if w["side"] == wl["side"] and w["line"] == wl["line"]:
                        if w["from"] < wl["to"] and wl["from"] < w["to"]:
                            wl["mine"] = True
                        ok -= set(range(w["from"] - GAP, w["to"] + GAP))
                cuts = _free_points(pl, wl["side"], wl["line"])
                ps = sorted(ok)
                run = []
                for k in ps + [None]:
                    if run and (k is None or k != run[-1] + 1 or k in cuts):
                        if len(run) >= min(SIZES):
                            segs.append({"wall": wi, "a": run[0], "b": run[-1] + 1})
                        run = []
                    if k is not None:
                        run.append(k)
            for sg in segs:
                sg["cfgs"] = _configs(sg["b"] - sg["a"])
                sg["cur"] = None
            made = {}

            def realize(sg, cfg):
                """The windows of a free part with configuration `cfg`, each without a sliver at a support (R20:
                moved or widened on the part by `fit`, left out when the part allows none), and their glass."""
                k = (id(sg), cfg)
                if k not in made:
                    wl = walls[sg["wall"]]
                    sc = _cuts(supports, wl["side"], wl["line"])
                    wins = spread(sg["a"], sg["b"], *cfg)
                    done = []
                    for i, (lo, hi) in enumerate(wins):
                        if sliver(lo, hi, sc):
                            f = fit(lo, hi, set(range(sg["a"], sg["b"])), done + wins[i + 1:], GAP, sc, min(SIZES))
                            if f is None:
                                continue
                            lo, hi = f
                        done.append((lo, hi))
                    made[k] = (done, sum(glass_len(lo, hi, sc) for lo, hi in done))
                return made[k]
            glass = lambda sg: 0.0 if sg["cur"] is None else realize(sg, sg["cur"])[1] * hgt   # noqa: E731
            # every wall without a window takes one, on its longest free part (tie: nearest its middle, then the lower)
            for wi, wl in enumerate(walls):
                if wl["mine"]:
                    continue
                mid = (wl["from"] + wl["to"]) / 2
                cand = [sg for sg in segs if sg["wall"] == wi and sg["cfgs"]]
                if cand:
                    best = min(cand, key=lambda sg: (-(sg["b"] - sg["a"]), abs((sg["a"] + sg["b"]) / 2 - mid), sg["a"]))
                    best["cur"] = best["cfgs"][0]
            # then the space grows to one eighth: the window of the least glass first, a new one last
            while have + sum(glass(sg) for sg in segs) < need - 1e-9:
                grow = []
                for n, sg in enumerate(segs):
                    area = 0 if sg["cur"] is None else sg["cur"][0] * sg["cur"][1]
                    nxt = next((c for c in sg["cfgs"] if c[0] * c[1] > area), None)
                    if nxt is None:
                        continue
                    key = (0, glass(sg), -(sg["b"] - sg["a"]), n) if sg["cur"] else (1, -(sg["b"] - sg["a"]), n, 0)
                    grow.append((key, sg, nxt))
                if not grow:
                    break
                _k, sg, nxt = min(grow, key=lambda x: x[0])
                sg["cur"] = nxt
            placed_n, dropped = 0, 0
            got = have
            for sg in segs:
                if sg["cur"] is None:
                    continue
                wl = walls[sg["wall"]]
                sc = _cuts(supports, wl["side"], wl["line"])
                for lo, hi in realize(sg, sg["cur"])[0]:
                    rec = {"floor": floor, "side": wl["side"], "line": wl["line"], "apartment": wl["apartment"],
                           "wall": [wl["from"], wl["to"]]}
                    if any(all(d.get(k) == v for k, v in rec.items()) and d["span"][0] < hi and lo < d["span"][1] for d in deleted):
                        dropped += 1
                        continue
                    w = {"floor": floor, "side": wl["side"], "line": wl["line"], "from": lo, "to": hi,
                         "placed": {"wall": [wl["from"], wl["to"]], "span": [lo, hi], "room": wl["room"]}}
                    if wl["apartment"]:
                        w["apartment"] = wl["apartment"]
                    out_w.append(w)
                    placed_n += 1
                    got += glass_len(lo, hi, sc) * hgt
            reached = got >= need - 1e-9
            why = None
            if not reached:
                if not walls:
                    why = "no wall to the outside or to its loggia"
                elif dropped:
                    why = f"you deleted {dropped} of its automatic window{'s' if dropped != 1 else ''}"
                elif not any(sg["cfgs"] for sg in segs):
                    why = ("its outside walls leave no 1.25 m for a window (0.625 m from the corners, doors and the "
                           "gable bracing, 1.25 m from your windows)")
                else:
                    why = "its outside walls take no more windows (1.25 m of wall between two)"
            out_r.append({"apartment": apt, "room": host.get("name"), "floor_m2": WF.rnd(floor_m2, 2),
                          "need_m2": WF.rnd(need, 2), "glass_m2": WF.rnd(got, 2), "reached": reached, "why": why,
                          "windows": placed_n})
    out_w.sort(key=lambda w: (W.SIDES.index(w["side"]), w["line"], w["from"], w.get("apartment") or ""))
    return {"windows": out_w, "rooms": out_r, "walls": walls_seen}


# ------------------------------------------------------------------------------------------- the designs shown --

def accepted_on(p, sid: str) -> dict:
    """{floor (from 1): {apartment: design id}}: the accepted design of each apartment of subdivision `sid` that still
    fits its outline (the canvas fades one that does not). Cheap: the subdivision's state and briefs only."""
    st = PJ.read_json(PJ.subdivision_dir(p, sid) / PJ.STATE_FILE) or {}
    floors = {a.get("id"): a.get("floor") for a in PJ.apartments(p, sid) if isinstance(a, dict)}
    out: dict = {}
    for apt, e in sorted((st.get("apartments") or {}).items()):
        acc = (e or {}).get("accepted") if isinstance(e, dict) else None
        if not isinstance(acc, dict) or not acc.get("proposal") or not isinstance(floors.get(apt), int):
            continue
        try:
            key_now = PJ.outline_key(PJ.apartment_brief(p, sid, apt))
        except Exception:   # noqa: BLE001
            key_now = None
        if key_now is not None and acc.get("outline_key") not in (None, key_now):
            continue
        out.setdefault(floors[apt] + 1, {})[apt] = acc["proposal"]
    return out


def drawings_of(p, ids: dict) -> dict:
    """{apartment: {pid, drawing}} of `ids` ({apartment: design id}) placed in the building (`designs.drawing_m2`); a
    plan that cannot be placed is left out."""
    from . import designs as DS
    from . import seams as SM
    out = {}
    for apt, pid in sorted(ids.items()):
        pl = SM.plan_of(p, pid)
        if not pl or not isinstance(pl.get("layout"), dict) or not isinstance(pl.get("brief"), dict):
            continue
        try:
            d = DS.drawing_m2(pl["brief"], pl["layout"])
        except Exception:   # noqa: BLE001  (a plan that cannot be placed gets no windows)
            continue
        if d.get("placed"):
            out[apt] = {"pid": pid, "drawing": d}
    return out


def shown_plans(p, sid: str, floors=None) -> dict:
    """{floor (from 1): {apartment: {pid, drawing}}}: the accepted designs that fit (`accepted_on`), placed; only
    `floors` when given."""
    return {fl: drawings_of(p, ids) for fl, ids in accepted_on(p, sid).items() if floors is None or fl in floors}


def draft_plans(p, sid: str) -> dict:
    """{floor: {apartment: drawing}} of the apartments being edited (their drafts): a window the architect places on a loggia's
    wall in the plan editor is checked against the plan as it is now."""
    from . import designs as DS
    from . import edits as ED
    out: dict = {}
    try:
        apts = {a.get("id"): a.get("floor") for a in PJ.apartments(p, sid) if isinstance(a, dict)}
    except Exception:   # noqa: BLE001
        return out
    for apt, fl in apts.items():
        if not isinstance(fl, int):
            continue
        try:
            d = ED.read_draft(p, sid, apt)
            if not d or not isinstance(d.get("plan"), dict):
                continue
            dr = DS.drawing_m2(PJ.apartment_brief(p, sid, apt), d["plan"])
        except Exception:   # noqa: BLE001
            continue
        if dr.get("placed"):
            out.setdefault(fl + 1, {})[apt] = dr
    return out


def loggias_for(p, sid: str, building: dict, with_drafts: bool = True) -> dict:
    """{floor: loggia sides} of the subdivision's plans shown (and the drafts being edited): what a window on a loggia's
    wall is checked against (`windows.check`)."""
    contour = [[list(q) for q in r] for r in W._rings(building, "contour")]
    shown = shown_plans(p, sid)
    drafts = draft_plans(p, sid) if with_drafts else {}
    out = {}
    for fl in set(shown) | set(drafts):
        plans = {a: v["drawing"] for a, v in (shown.get(fl) or {}).items()}
        ls = W.loggia_sides(plans, contour)
        if drafts.get(fl):
            for k, v in W.loggia_sides(dict(plans, **drafts[fl]), contour).items():
                ls.setdefault(k, v)
        out[fl] = ls
    return out


def _sig(sid: str, ids: dict, sill: float, head: float) -> str:
    obj = {"rule": RULE, "sub": sid, "plans": sorted(ids.items()), "sill": sill, "head": head,
           "consts": [SIZES, GAP, CORNER, LOGGIA_CORNER, SHARE]}
    return hashlib.sha256(json.dumps(obj, sort_keys=True).encode("utf-8")).hexdigest()[:16]


# ------------------------------------------------------------------------------------------------- the inverse --

def inverse_ops(wd: dict, ops: list) -> list:
    """The steps that undo `ops` applied to the windows `wd` (in reverse order; the ids are those the steps name: a run
    names every id). The undo goes through `windows_edit` as the architect's step: an add undone is the placement's own removal
    (`auto: true`, nothing remembered), a window put back keeps whether it was automatic and the script's memory, a switch
    and a deletion are set back."""
    cur = {w["id"]: dict(w) for w in wd.get("windows") or []}
    au = wd.get("auto") or {}
    off = set(au.get("off") or [])
    dels = [dict(x) for x in au.get("deleted") or []]
    inv = []
    for op in ops:
        k = op["op"]
        if k == "switch":
            inv.append({"op": "switch", "floor": op["floor"], "on": op["floor"] not in off})
            off = (off - {op["floor"]}) if op["on"] else (off | {op["floor"]})
        elif k == "deleted":
            rec = {x: op.get(x) for x in ("floor", "side", "line", "apartment", "wall", "span")}
            inv.append(dict(op, on=rec in dels))
            dels = [x for x in dels if x != rec] + ([rec] if op["on"] else [])
        elif k == "add":
            inv.append({"op": "remove", "id": op["id"], "auto": True})
            w = {x: op.get(x) for x in ("id", "floor", "side", "line", "from", "to", "sill_m", "head_m", "apartment", "placed")}
            w["by"] = "auto" if op.get("auto") else AR.ARCHITECT
            cur[op["id"]] = w
        elif k == "remove":
            w = cur.pop(op["id"])
            back = {"op": "add", "id": w["id"], "floor": w["floor"], "side": w["side"], "line": w["line"], "from": w["from"],
                    "to": w["to"], "sill_m": w.get("sill_m"), "head_m": w.get("head_m"), "auto": w.get("by") == "auto"}
            for x in ("apartment", "placed"):
                if w.get(x) is not None:
                    back[x] = w[x]
            inv.append(back)
        elif k == "move":
            w = cur[op["id"]]
            inv.append({"op": "move", "id": w["id"], "from": w["from"], "to": w["to"]})
            w["from"], w["to"] = op["from"], op["to"]
        elif k == "set":
            w = cur[op["id"]]
            back = {"op": "set", "id": w["id"]}
            for x in ("sill_m", "head_m"):
                if x in op:
                    back[x] = w.get(x)
                    w[x] = op[x]
            if "auto" in op:
                back["auto"] = w.get("by") == "auto"
                w["by"] = "auto" if op["auto"] else AR.ARCHITECT
            inv.append(back)
    return list(reversed(inv))


# --------------------------------------------------------------------------------------------------- the runs --

def _floor_ops(b: dict, wd: dict, floor: int, sid: str, plans: dict, loggias: dict, sill: float, head: float,
               auto_now: bool, forget: bool, nxt: int) -> tuple[list, list, list, int, list]:
    """The steps of one floor's run: the architect's windows on a loggia's wall a door now crosses cut back or removed; then,
    when `auto_now`, the automatic windows placed anew (kept where they stay the same). Returns (ops, words, rooms, next
    free number, deletions kept)."""
    ops, words = [], []
    au = wd.get("auto") or {}
    on_floor = [w for w in wd.get("windows") or [] if w.get("floor") == floor]
    ls = loggias.get(floor) or {}
    # a door placed where the architect's window is takes that stretch (AP68)
    for w in on_floor:
        if w.get("by") == "auto" or not w.get("apartment") or not W.active(w, loggias):
            continue
        door = [(ls.get((w["side"], w["line"], k)) or {}).get("kind") == "door" for k in range(w["from"], w["to"])]
        if not any(door):
            continue
        best, run = None, None
        for k, d in zip(range(w["from"], w["to"]), door):
            if not d:
                run = (run[0], k + 1) if run else (k, k + 1)
                if run[1] - run[0] >= 2 and (best is None or run[1] - run[0] > best[1] - best[0]):
                    best = run
            else:
                run = None
        if best:
            ops.append({"op": "move", "id": w["id"], "from": best[0], "to": best[1]})
            words.append(f"{w['id']} cut back to {W._m(best[1] - best[0])} m: a door to the loggia of {w['apartment']} takes its place")
        else:
            ops.append({"op": "remove", "id": w["id"], "auto": True})
            words.append(f"{w['id']} removed: a door to the loggia of {w['apartment']} takes its place")
    # a support stands in the architect's window (R20, H284): it is the window's mullion; only a sliver beside it (a piece under
    # `MIN_PIECE`) is not left: the window is moved or widened on the facade's free modules (`fit`), else cut back to its
    # longest part without one, else removed, as a door cuts one back (AP68)
    supports = WF.facade_supports(b)
    facade = None
    for w in on_floor:
        if w.get("by") == "auto" or w.get("apartment") or any(o["id"] == w["id"] and o["op"] == "remove" for o in ops):
            continue
        prev = next((o for o in ops if o["id"] == w["id"] and o["op"] == "move"), None)
        f0, t0 = (prev["from"], prev["to"]) if prev else (w["from"], w["to"])
        sc = _cuts(supports, w["side"], w["line"])
        if not sliver(f0, t0, sc):
            continue
        if facade is None:
            facade = W.facade_sides(b)
        free = {k for (sd, ln, k) in facade if sd == w["side"] and ln == w["line"]}
        others = [(o["from"], o["to"]) for o in on_floor if o is not w and o["side"] == w["side"] and o["line"] == w["line"]]
        best = fit(f0, t0, free, others, 0, sc, 1)
        if best is None:
            parts = [(x, y) for x in range(f0, t0) for y in range(x + 1, t0 + 1) if not sliver(x, y, sc)]
            best = max(parts, key=lambda r: (glass_len(r[0], r[1], sc), -r[0]), default=None)
        if prev:
            ops.remove(prev)
        if best and best != (w["from"], w["to"]):
            ops.append({"op": "move", "id": w["id"], "from": best[0], "to": best[1]})
            words.append(f"{w['id']} moved to {W._m(best[1] - best[0])} m beside the support: no sliver of glass beside it")
        elif not best:
            ops.append({"op": "remove", "id": w["id"], "auto": True})
            words.append(f"{w['id']} removed: a support stands in it and leaves only a sliver of glass")
    gone = {o["id"] for o in ops if o["op"] == "remove"}
    moved = {o["id"]: o for o in ops if o["op"] == "move"}
    dels = [d for d in au.get("deleted") or [] if d.get("floor") == floor]
    if not auto_now:
        return ops, words, [], nxt, dels
    if forget:
        for d in dels:
            ops.append(dict({"op": "deleted", "on": False}, **d))
        dels = []
    keep = []
    for w in on_floor:
        if w.get("by") == "auto" or w["id"] in gone or not W.active(w, loggias):
            continue
        keep.append(dict(w, **({"from": moved[w["id"]]["from"], "to": moved[w["id"]]["to"]} if w["id"] in moved else {})))
    contour = [[list(q) for q in r] for r in W._rings(b, "contour")]
    try:
        gables = WF.gable_bays(b)
    except Exception:   # noqa: BLE001
        gables = []
    res = rule({"floor": floor, "contour": contour, "gables": gables, "sill": sill, "head": head, "keep": keep,
                "deleted": dels, "supports": supports, "apartments": [{"id": a, "plan": v["drawing"]} for a, v in sorted(plans.items())]})
    # deletions on a wall no longer there are forgotten
    seen = set(res["walls"])
    for d in list(dels):
        if (d["side"], d["line"], d["wall"][0], d["wall"][1], d.get("apartment")) not in seen:
            ops.append(dict({"op": "deleted", "on": False}, **d))
            dels.remove(d)
    sig = lambda w: (w["side"], w["line"], w["from"], w["to"], w.get("apartment"), json.dumps(w.get("placed"), sort_keys=True))   # noqa: E731
    want = {sig(w): w for w in res["windows"]}
    have = {sig(w): w for w in on_floor if w.get("by") == "auto" and w.get("sill_m") is None and w.get("head_m") is None}
    for w in on_floor:
        if w.get("by") == "auto" and sig(w) not in want:
            ops.append({"op": "remove", "id": w["id"], "auto": True})
    for w in on_floor:
        if w.get("by") == "auto" and sig(w) in want and have.get(sig(w)) is not w:
            ops.append({"op": "remove", "id": w["id"], "auto": True})
    for k, w in want.items():
        if k in have:
            continue
        op = {"op": "add", "id": f"W{nxt}", "floor": floor, "side": w["side"], "line": w["line"], "from": w["from"],
              "to": w["to"], "sill_m": None, "head_m": None, "auto": True, "placed": w["placed"]}
        if w.get("apartment"):
            op["apartment"] = w["apartment"]
        ops.append(op)
        nxt += 1
    return ops, words, res["rooms"], nxt, dels


def _plural(n: int, what: str) -> str:
    return f"{n} {what}{'s' if n != 1 else ''}"


def _floors_words(fs: list[int]) -> str:
    fs = sorted(fs)
    if not fs:
        return "no floor"
    if len(fs) == 1:
        return f"floor {fs[0]}"
    if fs == list(range(fs[0], fs[-1] + 1)):
        return f"floors {fs[0]} to {fs[-1]}"
    return "floors " + ", ".join(map(str, fs[:-1])) + f" and {fs[-1]}"


def run(p, sid: str | None, action: str, floor: int | None = None, wid: str | None = None, who=AR.ARCHITECT) -> dict:
    """One run of the placement (see the module's text) on subdivision `sid` (None: the current one), on `floor` or
    every floor; saved at once. Answers the version's windows (`windows.view`) with `run` (its record, None when nothing
    changed) and `rooms` (per floor the spaces below one eighth)."""
    if action not in ACTIONS:
        raise AutoError(f"action must be one of {', '.join(ACTIONS)}")
    p = Path(p)
    with W.LOCK:
        doc = PJ.load(p)
        sid = sid or PJ.in_use(doc)["subdivision"]
        ref = next((s for s in doc.get("subdivisions") or [] if isinstance(s, dict) and s.get("id") == sid), None)
        if ref is None:
            raise AutoError("the automatic windows follow the designs of a subdivision: choose one first" if not sid else
                            f"the project has no subdivision {sid!r}")
        vid = PJ.version_of(ref)
        b = W._building(doc, vid)
        nfl = W._floors(b)
        if floor is not None:
            if isinstance(floor, bool) or not isinstance(floor, int) or not 1 <= floor <= nfl:
                raise AutoError(f"floor must be 1 to {nfl} (the floors of the building)")
        floors = [floor] if floor is not None else list(range(1, nfl + 1))
        wd = W.load(p, vid)
        au = dict(wd.get("auto") or {})
        off = set(au.get("off") or [])
        sill, head = W._heights()
        acc = accepted_on(p, sid)
        sigs = dict(au.get("sig") or {})
        if action == "follow":
            # only the floors whose designs changed are placed again (the drawings are the costly part)
            need = [fl for fl in range(1, nfl + 1)
                    if sigs.get(str(fl)) != _sig(sid, acc.get(fl) or {}, sill, head) or au.get("sub") != sid]
        else:
            need = list(range(1, nfl + 1))
        shown = {fl: drawings_of(p, acc.get(fl) or {}) for fl in need}
        loggias = {}
        contour = [[list(q) for q in r] for r in W._rings(b, "contour")]
        for fl in need:
            loggias[fl] = W.loggia_sides({a: v["drawing"] for a, v in (shown.get(fl) or {}).items()}, contour)
        ops, words, rooms = [], [], {}
        nxt = int(wd.get("next") or 1)
        cur = wd
        target = None
        if action == "auto":
            target = next((w for w in wd["windows"] if w.get("id") == wid), None)
            if target is None:
                raise AutoError(f"there is no window {wid}" if isinstance(wid, str) else "name the window (id)")
            if not target.get("placed"):
                raise AutoError(f"{wid} was drawn by hand: the automatic placement never placed it")
            floors = [target["floor"]]
            if target.get("by") != "auto":
                ops.append({"op": "set", "id": wid, "auto": True})
        changed_floors = []
        for fl in floors:
            plans = shown.get(fl) or {}
            sig_now = _sig(sid, acc.get(fl) or {}, sill, head)
            f_ops: list = []
            if action == "follow":
                if fl not in need:
                    continue
                f_ops, f_words, f_rooms, nxt, _d = _floor_ops(b, _after(b, cur, ops, loggias), fl, sid, plans, loggias,
                                                              sill, head, fl not in off, False, nxt)
            elif action in ("place", "on", "auto"):
                if fl in off:
                    f_ops.append({"op": "switch", "floor": fl, "on": True})
                more, f_words, f_rooms, nxt, _d = _floor_ops(b, _after(b, cur, ops, loggias), fl, sid, plans, loggias,
                                                             sill, head, True, action == "place", nxt)
                f_ops += more
            elif action == "off":
                f_words, f_rooms = [], []
                if fl not in off:
                    f_ops.append({"op": "switch", "floor": fl, "on": False})
                f_ops += [{"op": "remove", "id": w["id"], "auto": True} for w in cur["windows"]
                          if w.get("floor") == fl and w.get("by") == "auto"]
            else:   # clear
                f_words, f_rooms = [], []
                for w in cur["windows"]:
                    if w.get("floor") == fl and w.get("by") == "auto":
                        f_ops.append({"op": "remove", "id": w["id"], "auto": True})
                        if w.get("placed"):
                            f_ops.append(dict({"op": "deleted", "on": True}, **W.deletion_of(w)))
            sigs[str(fl)] = sig_now
            ops += f_ops
            words += f_words
            if f_rooms:
                rooms[fl] = [r for r in f_rooms if not r["reached"]]
            if f_ops:
                changed_floors.append(fl)
        at = PJ.now()
        rec = None
        if ops:
            r = W.apply_ops(b, wd, ops, at, "auto", loggias)
            added = sum(1 for o in ops if o["op"] == "add")
            removed = sum(1 for o in ops if o["op"] == "remove")
            words = _words(action, ops, wd, changed_floors or floors, words, vid)
            n = int(au.get("next_run") or 1)
            rec = {"id": f"A{n}", "at": at, "by": who, "action": action, "floors": changed_floors or floors, "ops": ops,
                   "inv": inverse_ops(wd, ops), "words": words, "follow": action == "follow", "added": added,
                   "removed": removed}
            au = dict(r["auto"], sig=sigs, sub=sid, next_run=n + 1,
                      runs=(list(au.get("runs") or []) + [rec])[-MAX_RUNS:])
            out = {"format": W.FORMAT, "building": vid, "next": r["next"], "windows": r["windows"],
                   "history": (wd["history"] + r["history"])[-W.MAX_HISTORY:], "auto": au}
        else:
            au = dict(au, sig=sigs, sub=sid, off=sorted(off), deleted=list(au.get("deleted") or []))
            out = dict({k: wd[k] for k in ("format", "building", "next", "windows", "history") if k in wd}, auto=au)
            out.setdefault("format", W.FORMAT)
            out.setdefault("building", vid)
        PJ.write_json(W._file(p, vid), out)
    rooms_out = {str(k): v for k, v in sorted(rooms.items())}
    return dict(W.view(p, vid, doc), run=rec, rooms=rooms_out)


def _after(b: dict, wd: dict, ops: list, loggias: dict) -> dict:
    """The windows once `ops` are applied (the steps of the floors before, and the one window made automatic again)."""
    if not ops:
        return wd
    r = W.apply_ops(b, wd, ops, "", "auto", loggias)
    return dict(wd, windows=r["windows"], next=r["next"], auto=r["auto"])


def _words(action: str, ops: list, wd: dict, floors: list[int], extra: list[str], vid: str) -> str:
    adds = sum(1 for o in ops if o["op"] == "add")
    autos = {w["id"] for w in wd.get("windows") or [] if w.get("by") == "auto"}
    rems = sum(1 for o in ops if o["op"] == "remove" and o["id"] in autos)
    where = f"{_floors_words(floors)} of {vid}"
    if action == "off":
        s = f"Automatic windows switched off for {where}" + (f": {_plural(rems, 'automatic window')} removed, yours kept" if rems else "")
    elif action == "clear":
        s = f"{_plural(rems, 'automatic window')} deleted on {where}, yours kept; they stay away while their walls stay as they are"
    elif action == "follow":
        s = f"The automatic windows followed the designs on {where}: {adds} placed, {rems} removed"
    elif action == "auto":
        s = f"Automatic again on {where}: {adds} placed, {rems} removed"
    else:
        s = (f"Automatic windows placed again on {where}" if action == "place" else
             f"Automatic windows switched on for {where}") + f": {adds} placed, {rems} removed"
    if extra:
        s += "; " + "; ".join(extra)
    return s + "."


# ------------------------------------------------------------------------------------------------------- route --

def _windows_auto(query, body):
    body = body or {}
    p = PJ.body_project(body)
    fl = body.get("floor")
    return 200, run(p, body.get("subdivision"), body.get("action"), fl, body.get("id"), AR.ARCHITECT)


ROUTES = {("POST", PREFIX + "windows_auto"): _windows_auto}
