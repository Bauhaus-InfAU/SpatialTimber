"""A screen of a brief before any design run (H202, decision IN45): proven impossible under the rules in force, or the slack.

`screen(brief, files)` reads the outline, the edges and the apartment type of a brief, the size rules of the effective
rule set (`stc.floorplan.cells.Sizes`) and the furniture table (`furniture_sizes.json`, the source of the check's
furniture failure messages), and returns

- `verdict` `impossible` with `proof` (which argument, in one plain sentence) and `margin` (how far it is off), only when
  one of the arguments below is a proof under the rules; else `verdict` `open` (the screen is silent);
- `slack`: facade squares spare, area spare, the outline's width and depth in squares, its corners (cut-outs).

The arguments (necessary conditions; each is used by hand in task 1 of H202):

A. Facade capacity. Every room the window rule (R7) names needs at least its minimum width in squares on one straight
   facade segment: a square of the minimum width that contains a point at the facade lies on that many facade squares.
   Where a segment ends at a convex corner of the outline the square cannot run past it; at an open end (the outline goes
   on along the same line, a party wall or a core) a room may use only the window rule's squares. If the segments hold
   fewer rooms than the type needs, no plan complies.
B. Exact fit on one facade (one facade side over the whole width and no row behind it wider, width = sum of the minimum widths): every
   window room is exactly its minimum width in every row it shares with the others, so the room whose top is lowest is a
   rectangle of that width entered through the wall opposite the window. If no room type of the programme can be such a
   rectangle (size rules: area, width, elongation at any depth; furniture table: no size with that many squares along the
   window wall, door at a corner or in the middle), no plan complies.
C. The narrow one-room stack (1r, rectangle, facade on one side over the whole width, entrance only on the opposite side):
   when the studio cannot share a row with the kitchen or the bathroom, and kitchen and bathroom cannot both stand beside the
   hall, studio, kitchen and bathroom are stacked, each beside the hall; their fewest rows (studio by the size rules with
   one open side, kitchen by the size rules with one open side, bathroom by the furniture table with its door in the wall
   to the hall) must fit the depth.

B and C rely on the furniture table for the bedroom and the bathroom; the table is the furnisher run over test rooms and
was confirmed by hand plans in H202 for those two cases; for an open kitchen it is not exact (a smaller kitchen also
fits), so it is never used for an open kitchen.
"""
from __future__ import annotations

from ..floorplan import brief as BR
from ..floorplan import cells as CE

SIDES = {"S": (0, -1), "N": (0, 1), "W": (-1, 0), "E": (1, 0)}


def _segments(brief: dict, cells: set, W: int, H: int) -> list[dict]:
    """The straight facade segments: {side, line, from, to, length, closed: [start closed, end closed]}. A segment end
    is closed when the cell beside it in the same row (or column) is outside the outline."""
    out = []
    edges = sorted((e for e in brief.get("edges") or [] if e.get("kind") == "facade"),
                   key=lambda e: (e["side"], e["line"], min(e["from"], e["to"])))
    merged = []
    for e in edges:
        a, b = sorted((int(e["from"]), int(e["to"])))
        if merged and merged[-1]["side"] == e["side"] and merged[-1]["line"] == e["line"] and merged[-1]["to"] == a:
            merged[-1]["to"] = b
        else:
            merged.append({"side": e["side"], "line": int(e["line"]), "from": a, "to": b})
    for m in merged:
        s, ln, a, b = m["side"], m["line"], m["from"], m["to"]
        if s in ("S", "N"):
            row = ln if s == "S" else ln - 1          # the row of cells inside the facade line
            c0, c1 = (a - 1, row) in cells, (b, row) in cells
        else:
            col = ln if s == "W" else ln - 1
            c0, c1 = (col, a - 1) in cells, (col, b) in cells
        out.append(dict(m, length=b - a, closed=[not c0, not c1]))
    return out


def _capacity(length: int, closed: list[bool], w: int, r7: int) -> int:
    """The most window rooms one segment holds: rooms inside it take w squares, a room at an open end r7."""
    best = 0
    opens = sum(1 for c in closed if not c)
    for k in range(opens + 1):
        rest = length - k * max(r7, 1)
        if rest < 0:
            break
        best = max(best, k + rest // w)
    return best


def _corners(cells: set) -> int:
    key = BR.trace_key(cells)
    return len([p for p in key.split(";") if p]) if key else 0


def _rows_for_area(sz, area: float, width_sq: int, open_side: bool) -> int | None:
    """The fewest rows b of a room `width_sq` squares wide whose floor reaches `area` (one open side gains half a panel)."""
    G, t = CE.G, sz.panel
    for b in range(1, CE.MAX_SIDE + 1):
        depth = b * G - (t / 2 if open_side else t)
        if (width_sq * G - t) * depth >= area - 1e-9:
            return b
    return None


def _fits(row: dict | None, a: int, b: int) -> bool:
    """Whether the furniture table fits `a x b` (a along the window wall) with the door at a corner or in the middle."""
    if not row:
        return False
    return any([a, b] in ((row.get(d) or {}).get("fitting") or []) for d in ("corner", "middle"))


def screen(brief: dict, files: dict, furniture_set: str | None = None) -> dict:
    """The screen of `brief` under the design files `files` and the furniture set (default the set in use,
    `tools.furniture_set_in_use`, H204): its rule set and its furniture table; a set other than `pinned` is named in
    `furniture_set` of the answer."""
    from ..floorplan import tools as TL
    fset = TL.furniture_set_in_use(furniture_set)
    rs = TL.effective_ruleset(files, furniture_set=fset)
    sz = CE.Sizes(rs)
    n = CE.apt_n(brief.get("apartment_type"))
    apt = f"{n}r" if n else None
    sz.apt = apt
    W, H, cells = BR.cells_of(brief)
    rect = len(cells) == W * H
    req = list((sz.r1.get("required") or {}).get(apt) or []) if apt else []
    wr = CE.window_rule(rs) or {"types": [], "squares": 0}
    win = [t for t in req if t in wr["types"]]
    wsq = {t: max(CE.width_squares(sz, t) or 0, wr["squares"]) for t in set(win)}
    segs = _segments(brief, cells, W, H)
    fac = CE.facade_squares(brief)
    doc = CE.furniture_sizes(fset) or {}
    ftab = (doc.get("sizes") or {}).get(apt or "3r", {})
    G = CE.G

    # slack
    def min_cells(t):
        r = CE.smallest(lambda a, b: sz.meets(t, a, b))
        return min(a * b for a, b in r) if r else 0
    kitchens = sz.r1.get("kitchen_types") or []
    need_cells = sum(min_cells(t) for t in req) + (min(min_cells(t) for t in kitchens) if kitchens else 0)
    if "Corridor" in sz.types_of(n):
        need_cells += min_cells("Corridor")
    wmin = min(wsq.values()) if wsq else 0
    cap = sum(_capacity(s["length"], s["closed"], wmin, wr["squares"]) for s in segs) if wmin else None
    slack = {"facade_squares": fac["total"], "facade_by_side": fac["by_side"], "segments": len(segs),
             "window_rooms": len(win), "facade_need_squares": sum(wsq[t] for t in win),
             "facade_spare_squares": fac["total"] - sum(wsq[t] for t in win),
             "facade_room_capacity": cap, "area_m2": round(len(cells) * G * G, 3),
             "area_need_m2": round(need_cells * G * G, 3), "area_spare_m2": round((len(cells) - need_cells) * G * G, 3),
             "width_squares": W, "depth_squares": H, "narrowest_squares": min(W, H), "rectangle": rect,
             "corners": _corners(cells)}
    out = {"apartment_type": apt, "ruleset": sz.ruleset, "furniture_table": {k: doc.get(k) for k in ("made", "tools_stamp")},
           "verdict": "open", "proof": None, "margin": None, "argument": None, "slack": slack}
    if fset != "pinned":
        out["furniture_set"] = fset

    # A. facade capacity (rooms of different widths: the narrowest width gives an upper bound on the count)
    if win and cap is not None and cap < len(win):
        out.update(verdict="impossible", argument="A",
                   proof=(f"The facade holds at most {cap} room(s) with a window ({fac['total']} facade squares, each such room "
                          f"needs at least {wmin} squares of it), the {apt} needs {len(win)}."),
                   margin={"facade_rooms_short": len(win) - cap, "facade_squares": fac["total"],
                           "facade_squares_short_in_all": max(0, sum(wsq[t] for t in win) - fac["total"]) or None})
        return out

    one_side = len(segs) == 1 and segs[0]["closed"] == [True, True]
    if one_side:
        s0 = segs[0]
        across = W if s0["side"] in ("S", "N") else H
        deep = H if s0["side"] in ("S", "N") else W
        # no line of cells parallel to the facade is longer than the facade (a cut-out behind it only narrows the rows)
        lines = {}
        for (x, y) in cells:
            k = y if s0["side"] in ("S", "N") else x
            lines[k] = lines.get(k, 0) + 1
        narrow_behind = s0["length"] == across and max(lines.values()) <= s0["length"]
        # B. exact fit
        if narrow_behind and win and len(win) >= 2 and across == sum(wsq[t] for t in win) and len({wsq[t] for t in win}) == 1:
            w = wsq[win[0]]
            why = {}
            for t in dict.fromkeys(win):
                size_ok = any(sz.meets(t, w, b) for b in range(w, deep + 1))
                furn_ok = any(_fits(ftab.get(t), w, b) for b in range(1, deep + 1))
                if not size_ok:
                    lim = sz.limits(t)
                    why[t] = f"no {CE.SHOWN[t].lower()} {w} squares wide meets the minimum area {lim['area_m2']} m² within the elongation limit {lim['aspect']}"
                elif ftab.get(t) is None:
                    why = {}
                    break
                elif not furn_ok:
                    why[t] = f"no {CE.SHOWN[t].lower()} with {w} squares along the window wall and the door opposite is furnished (furniture table)"
                else:
                    why = {}
                    break
            if why:
                out.update(verdict="impossible", argument="B",
                           proof=(f"The {across} facade squares are exactly the minimum widths of the {len(win)} rooms with a window, "
                                  f"so the lowest of them is a rectangle {w} squares wide entered opposite its window, and "
                                  + "; ".join(why.values()) + "."),
                           margin={"facade_squares_short": 1, "facade_squares": across})
                return out
        # C. the narrow one-room stack
        ent_sides = {e.get("side") for e in brief.get("entrance_wall") or []}
        opposite = {"S": "N", "N": "S", "W": "E", "E": "W"}[s0["side"]]
        if rect and apt == "1r" and ent_sides == {opposite}:
            hw = CE.width_squares(sz, "Corridor") or 2
            ws, wk, wb = wsq.get("Studio") or CE.width_squares(sz, "Studio"), CE.width_squares(sz, "Open kitchen"), CE.width_squares(sz, "Bathroom")
            if ws and wk and wb and across < ws + min(wk, wb) and across < hw + wk + wb:
                lim_s, lim_k = sz.limits("Studio"), sz.limits("Open kitchen")
                rows_s = _rows_for_area(sz, lim_s["area_m2"], across, True)
                kw = across - hw
                open_min = 4          # an open kitchen opens at least 2.5 m (4 squares) toward the studio (its definition)
                if kw >= open_min:
                    rows_k = _rows_for_area(sz, lim_k["area_m2"], kw, True)
                else:
                    lim_sep = sz.limits("Kitchen")
                    rows_k = _rows_for_area(sz, lim_sep["area_m2"], kw, False) if kw >= (CE.width_squares(sz, "Kitchen") or 99) else None
                bt = ftab.get("Bathroom")
                rows_b = None
                if bt:
                    side = [a for bw in range(wb, kw + 1) for a in range(1, deep + 1) if _fits(bt, a, bw)]
                    end = [r + hw for bw in range(wb, kw + 1) for r in range(1, deep + 1) if _fits(bt, bw, r)]
                    rows_b = min(side + end) if (side or end) else None
                if rows_s and rows_b and (rows_k is None or rows_s + rows_k + rows_b > deep):
                    if rows_k is None:
                        proof = (f"Beside a hall of {hw} squares only {kw} squares are left, too narrow for a kitchen that opens 2.5 m to the studio "
                                 "or for a separate kitchen.")
                        margin = {"kitchen_squares_short": None}
                    else:
                        tot = rows_s + rows_k + rows_b
                        proof = (f"Studio, kitchen and bathroom cannot share a row of {across} squares and stand one behind the other beside the hall: "
                                 f"studio {rows_s} + kitchen {rows_k} + bathroom {rows_b} = {tot} rows, the shape is {deep} deep.")
                        margin = {"rows_short": tot - deep, "metres_short": round((tot - deep) * G, 3), "rows": {"studio": rows_s, "kitchen": rows_k, "bathroom": rows_b}}
                    out.update(verdict="impossible", argument="C", proof=proof, margin=margin)
                    return out
    return out
