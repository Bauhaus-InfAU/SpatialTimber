"""Family `furn2`: the Furnisher measures F01 (per room) and F02 (per apartment) on the request of the plan's model M2,
per placement (docs/open_walls.md section 4; package P1a, handover H116). Paths in `paths.json` (`room.furn2`,
`apartment.furn2.*`).

The Furnisher is not changed (open_walls.md section 4, first step). The request is `furn`'s (per room in letter order
the polygon of its own cells, its wm1 windows, area and Furnisher name; `furn.furnisher_input`, computable when every
room is simple) with two differences read from the placement's plan2 record:

- the door points: every door of the access graph gets its clearance and every pair of rooms joined by openings one
  point in the middle of its longest straight opening (`plan2` apartment `furnisher_doors_m`: first per room in letter
  order the point of the edge the tree enters it by, then the others), so a plan whose tree is geom's door tree D01 and
  whose every door is in it sends `furn`'s request, and the Furnisher's result cache is hit;
- `subtype`: "Open kitchen" for a Kitchen that counts as open (plan2 `kitchen_kind`), else the room's type after the
  lift (an Open kitchen of an older plan that fails R10 is a closed kitchen with a doorway; `subtype` is only echoed by
  the Furnisher).

The clear room (decision AP49, studio-next/WALLS_FURNITURE.md sections 2 (a) and 4.2, handover H127; `clear_input`):
the request is made in the room inside the walls of the panel `panel_m` (the tools' `PANEL_M` by default, recorded in
the record's request): each room's polygon is its clear room (`stc.plan2.clear_room`: every walled side half a panel in,
an open side kept, a free-standing wall touching a wall a notch; the largest part where a free wall cuts the room, a
free-standing island left out, both noted), in today's winding and starting at the corner nearest today's first, so
the Furnisher walks the walls in the same order; its windows on the facade's face; its `area` the clear floor (the
weight of its score in the apartment's); the door points on the faces: a door between two rooms one point on each face,
the entrance one on the face inside, an opening's point on its room line as before. The Furnisher keeps a door's free
square from the point, so the square starts at the wall face. A panel of 0 gives `furn`'s request as before.

The request goes to the Furnisher through E10's `furnish.furnish_one_with_geometry` (the function E12's
`check.furnish_layout` calls, which sends one door per room only); the report is built as `check.furnish_layout`
builds it (lines 506 to 524, tested equal), so a report is shared with `furn` through the result cache of
`furn.cache_dir()` (keyed by the request's sha256 and the engine) where the request is the same (a panel of 0).
"""
from __future__ import annotations

import json
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import math

from ... import plan2 as P
from ...archive import doors as D
from . import furn as FN
from . import furnsets as FS
from . import geom as GM
from . import plan2 as P2M
from . import topology as TP
from . import versioning as V

FAMILY = "furn2"
OPEN_KITCHEN = "Open kitchen"


def pins(furniture_set: str | None = None) -> dict:
    """The pins of the family; the furniture set (default the set in use) enters through the Furnisher part
    (`furnsets.furnisher_pins`: today's for `pinned`)."""
    e = FS.engine(furniture_set)
    return V.pin_set(FAMILY, {"furn2.py": __file__, "furn.py": FN.__file__, "plan2.py": P2M.__file__, "plan2_model.py": P.__file__,
                              "geom.py": GM.__file__, "doors.py": D.__file__, "topology.py": TP.__file__,
                              **V.core_files(*FN.CORE)},
                     {"window_model": V.WINDOW_MODEL, "reads": {"geom": GM.version(), "plan2": P2M.version()},
                      "furnisher": FS.furnisher_pins(e), "panel_m": P.PANEL_M})


def version(furniture_set: str | None = None) -> str:
    return V.version_id(pins(furniture_set))


# ---- the request ---------------------------------------------------------------------------------------------------

def furnisher_input(doc: dict, shape: dict, sym: str, g: dict, p: dict, panel_m: float | None = None) -> tuple[dict | None, dict]:
    """({"rooms": {char: room}, "doors": [[x, y] m], "panel_m", "clear_notes"}, {}) or (None, not_computable reasons),
    in the clear room of the panel `panel_m` (default the tools' `PANEL_M`). `g` and `p` are the placement's geom and
    plan2 records."""
    pm = P.PANEL_M if panel_m is None else panel_m
    res, nc = FN.furnisher_input(doc, shape, sym, g)
    if res is None:
        return None, {k.replace(".furnisher", ".furn2"): v for k, v in nc.items()}
    pts = (p.get("apartment") or {}).get("furnisher_doors_m")
    if pts is None:
        why = (p.get("not_computable") or {}).get("apartment.plan2.graph", "the plan2 graph is not computable")
        return None, {"apartment.furn2": why, "room.furn2": why}
    R = D.Toolkit.get().rules
    by = {r["char"]: r for r in p["rooms"]}
    rooms = {}
    for ch, r in res["rooms"].items():
        t = by[ch]["type"]
        rooms[ch] = dict(r, type=OPEN_KITCHEN if by[ch]["kitchen_kind"] == "open" else t, furnisher_name=R.FURNISHER_NAME[t],
                         lifted_type=t, door=None)
    return clear_input({"rooms": rooms, "doors": [list(x["point_m"]) for x in pts]}, P.read(P2M.placed_plan(doc, sym)), p, pm), {}


# ---- the clear room (AP49) -----------------------------------------------------------------------------------------

def _signed_area(pts) -> float:
    a = 0.0
    for i in range(len(pts)):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % len(pts)]
        a += x1 * y2 - x2 * y1
    return a / 2


def _aligned(pts: list, like: list) -> list:
    """`pts` in the winding of `like`, starting at its point nearest to like[0] (the first such point)."""
    if (_signed_area(pts) > 0) != (_signed_area(like) > 0):
        pts = pts[::-1]
    x0, y0 = like[0]
    k = min(range(len(pts)), key=lambda i: (pts[i][0] - x0) ** 2 + (pts[i][1] - y0) ** 2)
    return pts[k:] + pts[:k]


def _which(m: P.Model, pt_g, a: str, b: str):
    """The boundary between the rooms (or a room and '#') a and b at the point pt_g (grid units, on a grid line):
    ("h", +1) when a lies above it, ("h", -1) below, ("v", +1) when a lies right, ("v", -1) left; None when the cells
    beside the point are not a and b."""
    px, py = pt_g
    e = 0.01
    xs = sorted({math.floor(px - e), math.floor(px + e)})
    ys = sorted({math.floor(py - e), math.floor(py + e)})
    if abs(py - round(py)) < 1e-6:
        Y = round(py)
        ups = {m.at((x, Y)) for x in xs}
        dns = {m.at((x, Y - 1)) for x in xs}
        if ups == {a} and dns == {b}:
            return ("h", +1)
        if ups == {b} and dns == {a}:
            return ("h", -1)
    if abs(px - round(px)) < 1e-6:
        X = round(px)
        rs = {m.at((X, y)) for y in ys}
        ls = {m.at((X - 1, y)) for y in ys}
        if rs == {a} and ls == {b}:
            return ("v", +1)
        if rs == {b} and ls == {a}:
            return ("v", -1)
    return None


def _moved(pt_m, ori, d: float) -> list:
    """pt_m moved by d metres to the side the orientation points to."""
    kind, sgn = ori
    x, y = pt_m
    return [x + sgn * d, y] if kind == "v" else [x, y + sgn * d]


def clear_input(inp: dict, m: P.Model, p: dict, panel_m: float) -> dict:
    """furn2's input `inp` ({"rooms": {char: room}, "doors": [[x, y] m]}, today's polygons on the centre lines) in the
    clear room of the panel `panel_m` on the model `m` (the placed, lifted plan): every room's polygon, windows and
    area, and the door points (module docstring). Adds `panel_m` and `clear_notes` (rooms in parts, islands left out,
    points not on a boundary of their rooms, kept)."""
    G = P.G
    half = panel_m / 2
    ds = m.door_sides()
    jn = P.joints(m, ds)
    notes = []
    rooms = {}
    for ch, r in inp["rooms"].items():
        cr = P.clear_room(m, ch, panel_m, ds, jn)
        outer = [lp for lp in cr["loops"] if _signed_area(lp) > 0]
        holes = [lp for lp in cr["loops"] if _signed_area(lp) <= 0]
        if len(outer) != 1:
            notes.append(f"the clear room of {ch} is in {len(outer)} parts; the largest is sent")
        if holes:
            notes.append(f"the clear room of {ch} holds {len(holes)} free-standing wall(s) touching no wall; not sent")
        best = max(outer, key=lambda lp: _signed_area(lp)) if outer else None
        poly = r["polygon_m"] if best is None else _aligned([[x * G, y * G] for x, y in best], r["polygon_m"])
        wins = []
        for w in r["windows"]:
            ori = _which(m, [w[0] / G, w[1] / G], ch, P.OUT)
            if ori is None:
                notes.append(f"window {w} of {ch} not on its facade: kept")
            wins.append(list(w) if ori is None else _moved(w, ori, half))
        rooms[ch] = dict(r, polygon_m=poly, windows=wins, area_m2=round(cr["area_m2"], 3))
    a = p.get("apartment") or {}
    by_idx = {d["index"]: d for d in a.get("doors") or []}
    entry = a.get("entrance_room")
    doors = []
    for x, pt in zip(a.get("furnisher_doors_m") or [], inp["doors"]):
        edge = x["edge"]
        g = [pt[0] / G, pt[1] / G]
        if edge.startswith("open"):
            doors.append(list(pt))
            continue
        if edge == "entrance":
            ori = _which(m, g, entry, P.OUT)
            if ori is None:
                notes.append(f"the entrance point {pt} not on the outline of {entry}: kept")
            doors.append(list(pt) if ori is None else _moved(pt, ori, half))
            continue
        d = by_idx.get(int(edge.split()[1]))
        rms = (d or {}).get("rooms")
        ori = _which(m, g, rms[0], rms[1]) if rms else None
        if ori is None:
            notes.append(f"{edge} point {pt} not on a boundary of {rms}: kept")
            doors.append(list(pt))
            continue
        one, two = _moved(pt, ori, half), _moved(pt, (ori[0], -ori[1]), half)
        doors += [one] if one == two else [one, two]
    return {"rooms": rooms, "doors": doors, "panel_m": panel_m, "clear_notes": notes}


def request_of(inp: dict, apt_type: str) -> dict:
    """The request (as `furn.request_of`, rooms in the same order and rounding), the door points from plan2."""
    R = D.Toolkit.get().rules
    req_rooms = []
    for r in inp["rooms"].values():
        if r["furnisher_name"] is None:
            continue
        req_rooms.append({"name": r["furnisher_name"], "polygon": [[round(x, 4), round(y, 4)] for x, y in r["polygon_m"]],
                          "windows": [[round(x, 4), round(y, 4)] for x, y in r["windows"]], "area": r["area_m2"],
                          "subtype": r["type"]})
    doors = [[round(x, 4), round(y, 4)] for x, y in inp["doors"]]
    return {"rooms": req_rooms, "doors": doors, "aptType": R.APT_TYPE[apt_type]}


# ---- calling the Furnisher -----------------------------------------------------------------------------------------

def fallback_of(rm: dict) -> dict | None:
    """The fallback note of a Furnisher room answer (H205, H206): {id, label, penalty (points off the room score),
    score_before, pieces [[piece, the piece it stands in for]]}; None for a room furnished with its regular pieces."""
    fb = rm.get("fallback")
    if not isinstance(fb, dict):
        return None
    return {"id": fb.get("id"), "label": fb.get("label"), "penalty": fb.get("penaltyPoints"), "score_before": fb.get("scoreBeforePenalty"),
            "pieces": [[p.get("furnitureName"), p.get("replaces")] for p in fb.get("pieces") or []]}


VERDICT_FURNISHER = "furnisher"    # H212 (IN50): the report's `verdict` when the Furnisher's answer gave the verdict


def answer_has_verdict(out: dict | None) -> bool:
    """True for a Furnisher answer that carries its own verdict (H210's build, set furnisher-8a08d0f and later: per
    answer `apartment` {score, furnished}, per room `furnished`)."""
    return isinstance(out, dict) and isinstance(out.get("apartment"), dict) and isinstance(out.get("rooms"), list)


def optional_of(rm: dict) -> dict | None:
    """The note of a room that does without an optional piece (H212, IN49: the dining table of a 1-room apartment's
    living room), in the form of `fallback_of`: {id, label, penalty (points off the room score), score_before, pieces
    [[piece left out, None]]}; None for a room that placed every piece it asks for."""
    mo = rm.get("missingOptional")
    if not isinstance(mo, dict):
        return None
    ps = mo.get("pieces") or []
    return {"id": ", ".join(str(p.get("id")) for p in ps) or None, "label": ", ".join(str(p.get("label")) for p in ps) or None,
            "penalty": mo.get("penaltyPoints"), "score_before": mo.get("scoreBeforePenalty"),
            "pieces": [[p.get("furnitureName"), None] for p in ps]}


def own_report(inp: dict, out: dict) -> dict:
    """The Composer's own verdict, `check.furnish_layout`'s report from the Furnisher's answer `out` (E12 check.py
    lines 506 to 524): a room `ok` when it has no error, steps and every step placed; the apartment's score area-weighted
    over the rooms, 2 decimals; complete when every room is ok. Used for answers without the Furnisher's own verdict
    (`answer_has_verdict` false: the pinned set, furnisher-8130eaf, the study sets) and for H212's comparison. H206: a
    room the Furnisher furnished with a fallback piece carries `fallback` (`fallback_of`)."""
    area_of = [(r["char"], r["type"], r["area_m2"]) for r in inp["rooms"].values() if r["furnisher_name"] is not None]
    rep = {"error": None, "rooms": [], "score": 0.0, "complete": False}
    if "rooms" not in out:
        rep["error"] = out.get("error", "no rooms in Furnisher output")
        return rep
    wsum = asum = 0.0
    complete = True
    for (ch, t, area), rm in zip(area_of, out["rooms"]):
        sc = rm.get("score") or 0.0
        steps = [(s["furnitureName"], s["optionCount"]) for s in rm.get("steps", [])]
        ok = ("error" not in rm) and bool(steps) and all(c >= 1 for _, c in steps)
        complete = complete and ok
        x = {"char": ch, "type": t, "area_m2": area, "score": sc, "steps": steps, "ok": ok,
             "error": rm.get("error"), "warnings": rm.get("warnings", [])}
        fb = fallback_of(rm)
        if fb is not None:
            x["fallback"] = fb
        rep["rooms"].append(x)
        wsum += sc * area
        asum += area
    rep["score"] = round(wsum / asum, 2) if asum else 0.0
    rep["complete"] = complete
    return rep


def furnisher_report(inp: dict, out: dict) -> dict:
    """The report in `own_report`'s form, the verdict read from the Furnisher's answer (H212, IN50): the apartment's
    score and completeness are `apartment.score` and `apartment.furnished`, a room's `ok` its `furnished`; the room's
    `overlaps` ([{a, b, m2}]) and `missing_optional` (`optional_of`) as the Furnisher gives them; `verdict` "furnisher"
    says who judged. Nothing is computed here."""
    area_of = [(r["char"], r["type"], r["area_m2"]) for r in inp["rooms"].values() if r["furnisher_name"] is not None]
    ap = out["apartment"]
    rep = {"error": None, "rooms": [], "score": ap.get("score"), "complete": bool(ap.get("furnished")), "verdict": VERDICT_FURNISHER}
    if len(out["rooms"]) != len(area_of):
        rep.update(error=f"the Furnisher answered {len(out['rooms'])} rooms for {len(area_of)} sent", complete=False)
    for (ch, t, area), rm in zip(area_of, out["rooms"]):
        x = {"char": ch, "type": t, "area_m2": area, "score": rm.get("score") or 0.0,
             "steps": [(s["furnitureName"], s["optionCount"]) for s in rm.get("steps", [])], "ok": bool(rm.get("furnished")),
             "error": rm.get("error"), "warnings": rm.get("warnings", [])}
        if rm.get("overlaps"):
            x["overlaps"] = [{"a": o.get("a"), "b": o.get("b"), "m2": o.get("m2")} for o in rm["overlaps"]]
        fb = fallback_of(rm)
        if fb is not None:
            x["fallback"] = fb
        op = optional_of(rm)
        if op is not None:
            x["missing_optional"] = op
        rep["rooms"].append(x)
    return rep


def report_of(inp: dict, out: dict) -> dict:
    """The furniture report of the Furnisher's answer `out`. The switch (H212, IN50): an answer that carries the
    Furnisher's own verdict (`answer_has_verdict`) is read (`furnisher_report`, `verdict` "furnisher"); any other answer
    is judged by the Composer (`own_report`, no `verdict` field), so the pinned set, furnisher-8130eaf, the study sets,
    the frozen releases and the archive's stored reports stay as they were."""
    if answer_has_verdict(out):
        return furnisher_report(inp, out)
    return own_report(inp, out)


def call(inp: dict, req: dict, furniture_set: str | None = None) -> dict:
    """One Furnisher run (one node subprocess) of the furniture set (default the set in use; `furnsets.furnish_one`: the
    pinned set through E10's `furnish_one_with_geometry`). An answer that is not JSON is retried once, as `furn.call`."""
    fset = FS.effective(furniture_set)

    def one():
        out = FS.furnish_one(req, fset)
        if FS.reads_verdict(fset) and isinstance(out, dict) and "rooms" in out and not answer_has_verdict(out):
            raise FS.FurnitureSetError(f"furniture set {fset}: its answers carry the Furnisher's verdict (apartment block), this one does not")
        return report_of(inp, out)
    rep = one()
    if rep.get("error"):
        rep2 = one()
        if not rep2.get("error"):
            rep = rep2
    return json.loads(json.dumps(rep))


# ---- the record ----------------------------------------------------------------------------------------------------

def record_from_report(base: dict, p: dict, inp: dict | None, nc: dict, req: dict | None, sha: str | None, rep: dict | None) -> dict:
    rec = dict(base, family=FAMILY, computable=inp is not None, not_computable=dict(nc), request_sha256=sha, request=None,
               apartment={"furn2": None}, rooms=[])
    if inp is None:
        rec["rooms"] = [{"char": r["char"], "type": r["type"], "furn2": None} for r in p.get("rooms") or []]
        return rec
    rec["request"] = {"rooms": len(req["rooms"]), "doors": len(req["doors"]), "apt_type": req["aptType"],
                      "panel_m": inp.get("panel_m"), "clear_notes": list(inp.get("clear_notes") or []),
                      "door_edges": [x["edge"] for x in p["apartment"]["furnisher_doors_m"]],
                      "rooms_not_entered": sorted(r["char"] for r in p["rooms"] if r["entered_from"] is None),
                      "rooms_not_furnished": sorted(c for c, r in inp["rooms"].items() if r["furnisher_name"] is None),
                      "open_kitchens": sorted(c for c, r in inp["rooms"].items() if r["type"] == OPEN_KITCHEN)}
    by = {fr["char"]: fr for fr in rep.get("rooms") or []}
    rooms = []
    for c, r in inp["rooms"].items():
        name = r["furnisher_name"]
        if name is None:
            rooms.append({"char": c, "type": r["lifted_type"], "furn2": None})
            continue
        fr = by.get(c)
        if fr is None:
            rooms.append({"char": c, "type": r["lifted_type"], "furn2": None})
            rec["not_computable"][f"room.furn2[{c}]"] = "no room result (the Furnisher answered with an error or fewer rooms)"
            continue
        steps = [[s[0], s[1]] for s in fr["steps"]]
        left_out = {p[0] for p in ((fr.get("missing_optional") or {}).get("pieces") or [])}
        f2 = {"name": name, "subtype": r["type"], "area_m2": fr["area_m2"], "score": fr["score"],
              "complete": bool(fr["ok"]), "missing_steps": [n for n, k in steps if k < 1 and n not in left_out], "steps": steps,
              "error": fr.get("error"), "warnings": list(fr.get("warnings") or [])}
        if fr.get("fallback"):                     # H206: the fallback piece and its reduction (H205's Furnisher)
            f2["fallback"] = json.loads(json.dumps(fr["fallback"]))
        if fr.get("missing_optional"):             # H212: the piece the room does without and its reduction (IN49)
            f2["missing_optional"] = json.loads(json.dumps(fr["missing_optional"]))
        rooms.append({"char": c, "type": r["lifted_type"], "furn2": f2})
    rec["rooms"] = rooms
    err = rep.get("error")
    rec["apartment"]["furn2"] = {"score": rep["score"], "complete": bool(rep["complete"]), "error": err,
                                 "incomplete_rooms": None if err else sum(1 for fr in rep.get("rooms") or [] if not fr["ok"]),
                                 "n_rooms": len(rep.get("rooms") or [])}
    if rep.get("verdict"):                         # H212: who judged; absent: the Composer (own_report)
        rec["apartment"]["furn2"]["verdict"] = rep["verdict"]
    return rec


def _base(item: dict, ver: str) -> dict:
    return {"pl_id": item["pl_id"], "hash": item["hash"], "drawn_hash": item["drawn_hash"], "shape_id": item["shape"]["shape_id"],
            "sym": item["sym"], "version": ver}


def prepare(items: list[dict], panel_m: float | None = None) -> list[tuple]:
    """[(item, inp, nc, req, sha)] of the items ({pl_id, hash, drawn_hash, doc, shape, sym, g, p}), in the clear room of
    `panel_m` (default the tools' `PANEL_M`)."""
    out = []
    for it in items:
        inp, nc = furnisher_input(it["doc"], it["shape"], it["sym"], it["g"], it["p"], panel_m)
        req = sha = None
        if inp is not None:
            req = request_of(inp, it["shape"]["type"])
            sha = FN.request_sha256(req)
        out.append((it, inp, nc, req, sha))
    return out


def run_many(items: list[dict], procs: int = 6, ver: str | None = None, log=None, calls_allowed: bool = True,
             panel_m: float | None = None, furniture_set: str | None = None) -> tuple[list[dict], dict]:
    """furn2 records of many placements, through `furn`'s result cache. Returns the records (in item order) and stats
    (placements, computable, distinct requests, cache hits, Furnisher calls, seconds). With `calls_allowed` false a
    request missing from the cache raises instead of calling the Furnisher. `panel_m`: the clear room's panel (default
    the tools' `PANEL_M`; 0 gives the requests on the wall centre lines, `furn`'s where the plan has no lists).
    `furniture_set`: default the set in use (`furnsets.effective`), fixed at the start for every worker thread; the
    result cache is the set's (`furnsets.cache_dir`; `furn`'s for pinned)."""
    t0 = time.time()
    fset = FS.effective(furniture_set)
    ver = ver or version(fset)
    prepared = prepare(items, panel_m)
    by_sha = {}
    for it, inp, _nc, req, sha in prepared:
        if sha is not None:
            by_sha.setdefault(sha, (inp, req))
    reports, hits, todo = {}, 0, []
    for sha in sorted(by_sha):
        rep = FS.cache_get(sha, fset)
        if rep is not None:
            reports[sha] = rep
            hits += 1
        else:
            todo.append(sha)
    if todo and not calls_allowed:
        raise RuntimeError(f"furn2: {len(todo)} request(s) not in the Furnisher cache and calls are not allowed")
    calls = 0
    if todo:
        lock = threading.Lock()
        done = [0]

        def work(sha):
            inp, req = by_sha[sha]
            t = time.time()
            rep = call(inp, req, fset)
            FS.cache_put(sha, req, rep, time.time() - t, fset)
            with lock:
                done[0] += 1
                if log and done[0] % 100 == 0:
                    log(f"furn2: {done[0]} of {len(todo)} Furnisher calls")
            return sha, rep

        with ThreadPoolExecutor(max_workers=max(1, procs)) as ex:
            for sha, rep in ex.map(work, todo):
                reports[sha] = rep
                calls += 1
    recs = [record_from_report(_base(it, ver), it["p"], inp, nc, req, sha, reports.get(sha) if sha else None)
            for it, inp, nc, req, sha in prepared]
    stats = {"placements": len(items), "computable": sum(1 for x in prepared if x[1] is not None), "distinct_requests": len(by_sha),
             "cache_hits": hits, "furnisher_calls": calls, "seconds": round(time.time() - t0, 1)}
    return recs, stats


def attach(m: dict, rec: dict | None) -> dict:
    """Merge a furn2 record into a measure dict (a geom record): `apartment.furn2` and `room.furn2`."""
    if rec is None:
        return m
    m.setdefault("apartment", {})["furn2"] = rec["apartment"]["furn2"]
    by = {r["char"]: r["furn2"] for r in rec["rooms"]}
    for r in m.get("rooms") or []:
        r["furn2"] = by.get(r["char"])
    nc = m.setdefault("not_computable", {})
    for k, v in rec.get("not_computable", {}).items():
        nc.setdefault(k, v)
    return m
