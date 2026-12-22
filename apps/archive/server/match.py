"""Match an outline: the visitor's drawn outline as an engine brief, the archive interiors with the same outline (at
once, from the stored outline keys), and the engine's own search that places and judges them on the outline
(`stc.floorplan.reuse.search`, live, about 0.5 to 2.5 s a placed plan).

Coordinates: metres, y up, on the 0.625 m grid; the outline's first point need not be the origin (it is moved there).
"""
from __future__ import annotations

import threading
import time
import traceback
import uuid

from data import G, TYPES, plan_of

KINDS = ("facade", "party", "corridor", "core")
# the engine's mirror of a placement as the stretch index's variant (`stretch.sym`: bit 1 mirror x, bit 2 mirror y)
SYM_T = {"id": 0, "mx": 1, "my": 2, "mxy": 3}


class OutlineError(ValueError):
    """An outline the server cannot take: its English words as ever, and beside them a code of server/text/*.json and
    its raw params, so the page can say it in German (ui rule 32)."""

    def __init__(self, text: str, code: str | None = None, **params):
        super().__init__(text)
        self.code, self.params = code, params

    def body(self) -> dict:
        return {"error": str(self), **({"code": self.code, "params": self.params} if self.code else {})}


def _snap(v: float) -> int:
    c = round(v / G)
    if abs(c * G - v) > 0.02:
        raise OutlineError(f"the point {v:.3f} m is not on the 0.625 m grid", "outline.grid", v=round(v, 3))
    return c


def cells_of(points: list) -> tuple[int, int, list[tuple[int, int]], list[tuple[int, int]]]:
    """(W, H, cells, the points in cells moved to the origin) of a closed axis-parallel outline."""
    if not isinstance(points, list) or len(points) < 4:
        raise OutlineError("an outline needs at least four corners", "outline.corners")
    P = [(_snap(float(x)), _snap(float(y))) for x, y in points]
    for k in range(len(P)):
        a, b = P[k], P[(k + 1) % len(P)]
        if a[0] != b[0] and a[1] != b[1]:
            raise OutlineError("every side of the outline runs along the grid (no slanted sides)", "outline.slanted")
        if a == b:
            raise OutlineError("two corners lie on one point", "outline.same_point")
    x0, y0 = min(p[0] for p in P), min(p[1] for p in P)
    P = [(x - x0, y - y0) for x, y in P]
    W, H = max(p[0] for p in P), max(p[1] for p in P)
    if W > 48 or H > 48:
        raise OutlineError("the outline is larger than 30 m", "outline.too_large")
    cells = []
    for j in range(H):
        for i in range(W):
            cx, cy = i + 0.5, j + 0.5
            inside = False
            for k in range(len(P)):
                (x1, y1), (x2, y2) = P[k], P[(k + 1) % len(P)]
                if (y1 > cy) != (y2 > cy) and cx < x1 + (cy - y1) * (x2 - x1) / (y2 - y1):
                    inside = not inside
            if inside:
                cells.append((i, j))
    return W, H, cells, P


def brief_of(o: dict) -> dict:
    """The engine's brief (floorplan-designer-brief@1) of the outline `o` = {points, kinds (one per side), entrance:
    {seg, t0, t1} (metres along that side), type}."""
    W, H, cells, P = cells_of(o.get("points"))
    if not cells:
        raise OutlineError("the outline encloses no cell", "outline.no_cell")
    kinds = o.get("kinds") or []
    if len(kinds) != len(P):
        raise OutlineError("one wall kind per side of the outline", "outline.kinds")
    S = set(cells)
    rows = ["".join("." if (i, H - 1 - r) in S else "#" for i in range(W)) for r in range(H)]
    edges, ent = [], []

    def side_of(a, b):
        """(side letter, line, from, to) of the stretch a to b on the outline: the side faces out of the cells."""
        if a[1] == b[1]:
            y, lo, hi = a[1], min(a[0], b[0]), max(a[0], b[0])
            mid = (lo + hi) / 2
            up = (int(mid), y) in S         # the cell above the line is inside: the line is its S side
            return ("S" if up else "N"), y, lo, hi
        x, lo, hi = a[0], min(a[1], b[1]), max(a[1], b[1])
        mid = (lo + hi) / 2
        right = (x, int(mid)) in S
        return ("W" if right else "E"), x, lo, hi

    for k in range(len(P)):
        kind = kinds[k]
        if kind not in KINDS:
            raise OutlineError(f"wall kind {kind!r}: one of {', '.join(KINDS)}", "outline.kind", kind=str(kind), kinds=list(KINDS))
        s, ln, lo, hi = side_of(P[k], P[(k + 1) % len(P)])
        edges.append({"kind": kind, "side": s, "line": ln, "from": lo, "to": hi})
    e = o.get("entrance")
    if not e:
        raise OutlineError("mark where the entrance may be (the entrance zone)", "outline.no_entrance")
    k = int(e["seg"])
    a, b = P[k % len(P)], P[(k + 1) % len(P)]
    L = (abs(b[0] - a[0]) + abs(b[1] - a[1])) * G
    t0, t1 = sorted((max(0.0, float(e["t0"])), min(L, float(e["t1"]))))
    c0, c1 = round(t0 / G), round(t1 / G)
    if c1 - c0 < 2:
        raise OutlineError("the entrance zone is at least 1.25 m long", "outline.entrance_short")
    d = (1 if b[0] > a[0] else -1 if b[0] < a[0] else 0, 1 if b[1] > a[1] else -1 if b[1] < a[1] else 0)
    pa = (a[0] + d[0] * c0, a[1] + d[1] * c0)
    pb = (a[0] + d[0] * c1, a[1] + d[1] * c1)
    s, ln, lo, hi = side_of(pa, pb)
    ent.append({"side": s, "line": ln, "from": lo, "to": hi})
    typ = o.get("type")
    if typ not in TYPES:
        raise OutlineError(f"apartment type: one of {', '.join(TYPES)}", "outline.type", types=list(TYPES))
    return {"format": "floorplan-designer-brief@1", "id": "visitor", "project": "Apartment Archive", "message": "",
            "grid_m": G, "outline": {"rows": rows}, "edges": edges, "entrance_wall": ent, "apartment_type": typ}


def target(brief: dict) -> dict:
    from stc.floorplan import reuse as RU
    t = RU.target_of(brief)
    if t.get("shape") is None:
        why = "; ".join(t.get("fit") or ["the engine cannot read this outline"])
        raise OutlineError(why, "outline.engine", why=why)   # stc's words: English until stc's own codes come
    return t


def windows_on(t: dict, plan: dict) -> dict:
    """{room char: [window centre, m]} as the engine's geometry measure puts them: one in the middle of every facade run
    of a room at least FACADE_MIN_GRIDS long (stc.evals.measures.geom)."""
    from stc.archive import doors as D
    T = D.Toolkit.get()
    H = len(plan["grid"])
    owner = {}
    for r, row in enumerate(plan["grid"]):
        for i, ch in enumerate(row):
            if ch in plan["legend"]:
                owner[(i, H - 1 - r)] = ch
    by = {}
    for sd in t["shape"]["sides"]:
        if sd["flag"] != "facade":
            continue
        i, j = sd["cell"]
        ch = owner.get((i, j))
        if ch:
            by.setdefault(ch, []).append(T.C._side_key_to_line(i, j, sd["side"]))
    return {ch: [T.run_mid_m(rn) for rn in T.runs(fs) if rn[3] - rn[2] >= T.rules.FACADE_MIN_GRIDS] for ch, fs in by.items()}


def drawing_of(t: dict, brief: dict, plan: dict, furn: dict | None) -> dict:
    """A placed plan in the drawing form of `data.plan_of`, with the engine's windows and per-room furniture scores."""
    wins = windows_on(t, plan)
    rooms = [{"char": ch, "windows_m": wins.get(ch, []), "furn2": {"score": (furn or {}).get("rooms", {}).get(ch)}}
             for ch in plan["legend"]]
    return plan_of({}, plan=plan, brief=brief, meas={"rooms": rooms, "doors": _doors(plan)})


def _doors(plan: dict) -> list:
    """The plan's doors as points (m, the middle of each door's sides), the room they open into, entrance or not."""
    groups = {}
    for d in plan.get("doors") or []:
        groups.setdefault((d["room"], d["from"]), []).append(d["at"])
    out = []
    for (room, frm), pts in groups.items():
        x = sum(p[0] for p in pts) / len(pts) * G
        y = sum(p[1] for p in pts) / len(pts) * G
        out.append({"point_m": [x, y], "room": room, "from": frm, "kind": "entrance" if frm == "entrance" else "interior"})
    return out


class Stretched:
    """Archive interiors stretched onto the outline by whole 0.625 m bands (the engine's stretch index and fast check,
    `stc.floorplan.stretch_index`): the archive's own index under `<home>/scratch/stretch_index/`, read only, for
    today's tools stamp, furniture set and zone key; the plan rules' numbers from the master files' rule set, as the
    studio reads them. Listed are the matches the fast check finds certain on every plan rule a band can change (the
    furniture is judged by Search); each is built and placed on the outline at once (`stretch.stretch_model`,
    `reuse.place_on`). Both parts come from stc's one stretch call (`stretch_match.stretch_matches`, the studio's too):
    after the whole-band rows the step and notch rows, whole bands plus one block of cells added to or cut from one room, which reaches a step or a notch of the outline.
    Those are never certain (pending on the furniture and the edited room): they are judged in full (`judge`: plan rules
    and furniture, `compliance.facts_of` and the master files' judge) before they are shown as valid, by Search for the
    list and by `Searches.fit` for the followed one. Loaded on a thread at start (about 1.5 s); not ready until then."""

    MAX = 24                            # stretched interiors built and listed per outline at most (as the studio's MAX_BUILT)

    def __init__(self, home):
        self.home = home
        self.ix = None
        self.lim = None
        self.error = None
        self.lock = threading.Lock()
        self.kept: dict = {}            # (outline signature, type, local) -> matches
        self.files = None               # the master files (the judge of the edited plans)
        self.J = None
        self.judged: dict = {}          # sha of (brief, plan) -> the full judgment
        threading.Thread(target=self._load, daemon=True, name="stretch-index").start()

    def _load(self) -> None:
        try:
            from pathlib import Path
            from stc.floorplan import compliance as CO
            from stc.floorplan import designfiles as DF
            from stc.floorplan import stretch_index as SI
            from stc.floorplan import tools as TL
            fset = TL.furniture_set_in_use()
            stamp = TL.tools_stamp(fset)["id"]
            J = CO.Judge(DF.load(DF.master_dir()))
            d = Path(self.home) / "scratch" / "stretch_index"
            fs = sorted(d.glob(f"*_{stamp}_{fset}_{J.store_zkey}.pkl"), key=lambda f: f.stat().st_mtime)
            if not fs:
                raise RuntimeError(f"no stretch index for {stamp} {fset} {J.store_zkey} in {d}")
            ix = SI.load(fs[-1])
            if ix is None:
                raise RuntimeError(f"the stretch index {fs[-1].name} cannot be read")
            rs, _ = J.ruleset(TL.RULESET, fset)
            inforce = set(rs.get("valid") or []) | set(rs.get("gate") or [])
            by = {r["rule"]: r for r in rs["rules"]}

            def par(rule):
                return None if rule not in by or rule not in inforce else by[rule].get("param")

            def types(rule):
                return tuple((by.get(rule) or {}).get("applies_to", {}).get("room_types") or ())
            lim = {"own_key": "archive", "pool": {k[0] for k in ix["vars"]},
                   "min_area": (par("R2") or {}).get("by_room_type") if par("R2") else None,
                   "min_width": (par("R3") or {}).get("by_room_type") if par("R3") else None,
                   "max_corners": par("R4'"), "max_aspect": par("R6"), "aspect_types": types("R6"),
                   "min_facade": par("R7"), "facade_types": types("R7"),
                   "hall_facade_max": (by.get("HALLF") or {}).get("args", {}).get("max_grids", 0) if "HALLF" in inforce else None,
                   "bedl": "BEDL" in inforce, "furniture_min": None, "f60": False, "max_areas": None}
            with self.lock:
                self.ix, self.lim, self.J, self.files = ix, lim, J, J.files
            print(f"stretch index: {fs[-1].name}, {ix['meta'].get('interiors')} interiors", flush=True)
        except Exception as e:  # noqa: BLE001  (no index: stretched to fit says so)
            self.error = f"{type(e).__name__}: {e}"[:300]
            traceback.print_exc()

    def matches(self, brief: dict, ty: str, local: bool = True) -> list | None:
        """The certain matches of type `ty` on `brief`'s outline, best source score first, then (`local`) the step and
        notch rows of the interiors not among them (each with `local`, never certain); None while not ready. With
        `local` both parts come from stc's one call; without it only its first part (`stretch_index.match`), for the
        other types' counts: the step and notch part costs 0.1 to 0.5 s per type on a new outline."""
        from stc.floorplan import stretch_index as SI
        from stc.floorplan import stretch_match as SM
        with self.lock:
            ix, lim = self.ix, self.lim
        if ix is None:
            return None
        tc = SI.target_ctx(brief)
        if tc is None:
            return []
        k = (tc["sig"], ty, local)
        with self.lock:
            got = self.kept.get(k)
        if got is None:
            # stc's one stretch call, the same as the studio's: whole-band rows, then the step and notch rows (`local`)
            rows, _why = (SM.stretch_matches(ix, lim, dict(brief, apartment_type=ty), ty, lim["pool"], tc=tc) if local
                          else SI.match(ix, lim, tc, ty, lim["pool"]))
            key = lambda m: (-(m.get("src_furn") or 0), m["iid"], m["t"])
            got = sorted((m for m in rows if "local" not in m and m["certainty"] == "certain"), key=key)
            seen = {m["iid"] for m in got}
            # one per interior: the edit that needs the fewest bands (pushing out the living room's part of a side
            # reads as the living room grown, not as the whole side out and the bedroom cut back)
            cells = lambda m: sum(k for _op, _p, k in m["xops"] + m["yops"])
            best: dict = {}
            for m in rows:
                if "local" in m and m["iid"] not in seen and (m["iid"] not in best or cells(m) < cells(best[m["iid"]])):
                    best[m["iid"]] = m
            got += sorted(best.values(), key=key)
            with self.lock:
                if len(self.kept) > 256:
                    self.kept.clear()
                self.kept[k] = got
        return got

    def any_fit(self, brief: dict, ty: str) -> int | None:
        """Whether an interior of type `ty` reaches `brief`'s outline, as the studio's floor count asks it (stc's one
        call with `stop=1`: the whole-band part stops at its first rows, the step and notch part runs only when that
        found none and stops at its first row): 0 none, else the rows found (a step or notch row is a "maybe"); None
        while not ready."""
        from stc.floorplan import stretch_index as SI
        from stc.floorplan import stretch_match as SM
        with self.lock:
            ix, lim = self.ix, self.lim
        if ix is None:
            return None
        tc = SI.target_ctx(brief)
        if tc is None:
            return 0
        k = (tc["sig"], ty, "any")
        with self.lock:
            got = self.kept.get(k)
        if got is None:
            rows, _why = SM.stretch_matches(ix, lim, dict(brief, apartment_type=ty), ty, lim["pool"], tc=tc, stop=1)
            got = sum(1 for m in rows if "local" in m or m["certainty"] == "certain")
            with self.lock:
                self.kept[k] = got
        return got

    def placed(self, brief: dict, m: dict) -> dict:
        """Match `m` built and placed on `brief`: {rid, plan, dx, dy} (dx, dy: metres added across and along, net)."""
        import hashlib
        import json
        from stc.floorplan import reuse as RU
        from stc.floorplan import stretch as S
        from stc.floorplan import stretch_local as SL
        v = self.ix["vars"][(m["iid"], m["t"])]
        lo = m.get("local")
        raw = SL.local_plan(v, m) if lo else S.unparse(S.stretch_model(S.parse(v["plan"], v["W"], v["H"]), m["xops"], m["yops"]))
        plan = RU.place_on(RU.target_of(brief), raw, "id", v["ent_room"])["plan"]
        net = lambda ops: round(sum(k if op == "ins" else -k for op, _p, k in ops) * G, 3)
        # the block is part of the id: two edits of one interior on one outline never share a placement
        block = [lo["kind"], lo["room"], sorted(map(list, lo["cells"]))] if lo else None
        bands = json.dumps([brief, m["iid"], m["t"], m["xops"], m["yops"]] + ([block] if block else []), sort_keys=True, separators=(",", ":"))
        out = {"rid": "s" + hashlib.sha1(bands.encode()).hexdigest()[:12], "plan": plan, "dx": net(m["xops"]), "dy": net(m["yops"])}
        if lo:
            out["local"] = {"kind": lo["kind"], "room": lo["room_type"], "m2": round(len(lo["cells"]) * G * G, 2)}
        return out

    def judge(self, brief: dict, plan: dict) -> dict:
        """The full judgment of one placed plan (plan rules and furniture, under the master files): {valid, complies,
        failed [rule ids], furn}. About half a second; kept in memory."""
        import hashlib
        import json
        from stc.floorplan import compliance as CO
        k = hashlib.sha1(json.dumps([brief, plan], sort_keys=True).encode()).hexdigest()
        with self.lock:
            got = self.judged.get(k)
        if got is None:
            j = self.J.judge(CO.facts_of(brief, plan, self.files))
            got = {"valid": j.get("valid"), "complies": j.get("outcome") == "complies",
                   "failed": [x.get("id") for x in (j.get("failed") or [])] or list(j.get("rules_failed") or []),
                   "furn": (j.get("furniture") or {}).get("score")}
            with self.lock:
                if len(self.judged) > 2048:
                    self.judged.clear()
                self.judged[k] = got
        return got

    def listed(self, brief: dict, t: dict, archive) -> tuple[list, dict]:
        """(the items the page lists, {rid: (brief, plan)}) for `brief`'s own type, at most MAX."""
        items, placed = [], {}
        rows = {r["id"]: r for r in archive.rows}
        cells = len(t["cells"])
        for m in (self.matches(brief, brief["apartment_type"]) or [])[:self.MAX]:
            pl = self.placed(brief, m)
            row = rows.get(m["iid"])
            placed[pl["rid"]] = (brief, pl["plan"])
            items.append({"id": pl["rid"], "drawing": m["iid"], "type": brief["apartment_type"],
                          "furn": row["furn"] if row else m.get("src_furn"), "area": round(cells * G * G, 2),
                          "dx": pl["dx"], "dy": pl["dy"], "t": m["t"], **({"local": pl["local"]} if "local" in pl else {}),
                          "placed": {"rid": pl["rid"], "plan": drawing_of(t, brief, pl["plan"], None)}})
        return items, placed


class Searches:
    """The engine's search as background jobs: one at a time (the engine's judge is the slow part)."""

    def __init__(self, archive, home=None):
        self.archive = archive
        self.stretched = Stretched(home) if home is not None else None
        self.jobs: dict[str, dict] = {}
        self.lock = threading.Lock()
        self.run_lock = threading.Lock()
        self.memo: dict = {}            # the engine's archive tables, read once (reuse.placements memo)
        self.memo_lock = threading.Lock()

    def activity(self) -> dict | None:
        """A search queued or running, for the health route (the launcher's control panel), else None."""
        with self.lock:
            live = [j for j in self.jobs.values() if j["state"] in ("queued", "running")]
        if not live:
            return None
        j = min(live, key=lambda j: j["started"])
        el = time.time() - j["started"]
        est = j.get("estimate_s") or 0
        return {"busy": True, "text": "Searching the archive for this outline", "text_de": "Das Archiv wird für diesen Umriss durchsucht",
                "progress": round(min(0.95, el / est), 3) if est else None,
                "since": time.strftime("%Y-%m-%dT%H:%M:%S%z", time.localtime(j["started"]))}

    def outline(self, o: dict) -> dict:
        """At once: the brief's check and the archive interiors with this outline, per type, each already placed on
        the outline by the engine (`reuse.placements`, no judging, well under a second): the entrance where the visitor's
        entrance zone says (the door outside the zone on the plans as drawn). The placements are kept
        as a job of their own (`placed` id) so the furniture route serves them."""
        import hashlib
        import json
        from stc.floorplan import reuse as RU
        brief = brief_of(o)
        t = target(brief)
        same = [r for r in self.archive.match_rows if r["outline"] == t["key"]]
        by_type = {ty: sum(1 for r in same if r["type"] == ty) for ty in TYPES}
        cells = len(t["cells"])
        mine = [r for r in same if r["type"] == brief["apartment_type"]]
        placed, jid = {}, None
        st_by: dict = {ty: None for ty in TYPES}
        st_items, st_placed = [], {}
        if self.stretched is not None:
            own = brief["apartment_type"]
            ms = self.stretched.matches(brief, own)
            st_by[own] = None if ms is None else len(ms)
            # the other types matter to the page only when the outline's own type has nothing (it then turns to the
            # type with most): then each is asked as the studio's floor count asks (`any_fit`, a step or notch row
            # counts as a maybe); else their whole-band counts, the cheap first part (the step and notch part costs
            # 0.1 to 0.6 s a type on a new outline)
            empty = st_by[own] is not None and st_by[own] + by_type[own] == 0
            for ty in TYPES:
                if ty != own:
                    if empty:
                        st_by[ty] = self.stretched.any_fit(brief, ty)
                    else:
                        ms = self.stretched.matches(dict(brief, apartment_type=ty), ty, local=False)
                        st_by[ty] = None if ms is None else len(ms)
            st_items, st_placed = self.stretched.listed(brief, t, self.archive)
        if mine or st_items:
            ids = {r["id"] for r in mine}
            pl = []
            if ids:
                with self.memo_lock:
                    pl = RU.placements(brief, conditions={"sources": ["archive"], "fit": "outline"}, memo=self.memo, only=ids)
            jid = "p" + hashlib.sha1(json.dumps(brief, sort_keys=True).encode()).hexdigest()[:12]
            job = {"id": jid, "state": "done", "started": time.time(), "ended": time.time(), "designs": len(mine),
                   "results": [], "error": None, "estimate_s": 0, "counts": None, "placed": {}}
            has_door = lambda e: any(x.get("from") == "entrance" for x in e["plan"].get("doors") or [])
            # per drawing its first placement in the engine's order (own entrance kept first) among those with an entrance
            # door in the zone; only when no mirror of it has one, its first placement (shown without an entrance)
            for e in sorted(pl, key=lambda e: not has_door(e)):   # stable: the engine's order kept within each group
                d = (e.get("design") or {}).get("drawing")
                if d in ids and d not in placed:
                    rec = self.archive.records.get(d) or {}   # the stored room scores (as drawn), as the tiles show them
                    furn = {"rooms": {r.get("char"): ((r.get("furn2") or {}).get("score") if isinstance(r.get("furn2"), dict) else None)
                                      for r in ((rec.get("meas") or {}).get("rooms") or [])}}
                    placed[d] = {"rid": e["id"], "plan": drawing_of(t, brief, e["plan"], furn)}
                    job["placed"][e["id"]] = (brief, e["plan"])
            job["placed"].update(st_placed)
            with self.lock:
                for k in [k for k, j in self.jobs.items() if k.startswith("p") and time.time() - j["started"] > 600]:
                    del self.jobs[k]
                self.jobs[jid] = job
        return {"key": t["key"], "area": round(cells * G * G, 2), "cells": cells, "notes": t.get("notes") or [],
                "same": len(same), "same_type": by_type[brief["apartment_type"]], "by_type": by_type, "placed_job": jid,
                "stretched": st_by[brief["apartment_type"]], "stretched_by_type": st_by, "stretched_items": st_items,
                "stretched_error": None if self.stretched is None else self.stretched.error,
                "items": [{"id": r["id"], "type": r["type"], "furn": r["furn"], "area": r["area"], "placed": placed.get(r["id"])}
                          for r in mine]}

    def fit(self, o: dict) -> dict:
        """One chosen interior (`o["drawing"]`) fitted to the outline `o` at once, so the page can follow it while the
        visitor changes the outline: as drawn when the outline is its own (placed by the engine, its entrance in the
        zone), else stretched by whole bands when the stretch index finds that certain on every plan rule (the variant
        `o["t"]` kept when it still fits, so the plan does not flip). {ok, fit, rid, job, plan, dx, dy, t} or {ok: false,
        reason}. The placement is kept as a job of its own so the furniture route serves it."""
        import hashlib
        import json
        from stc.floorplan import reuse as RU
        iid = str(o.get("drawing") or "")
        row = next((r for r in self.archive.match_rows if r["id"] == iid), None)
        if row is None:
            raise OutlineError(f"no interior {iid!r} in the archive", "outline.no_interior", id=str(iid))
        brief = brief_of(dict(o, type=row["type"]))
        t = target(brief)
        jid = "f" + hashlib.sha1(json.dumps([brief, iid], sort_keys=True).encode()).hexdigest()[:12]
        got = None
        if row["outline"] == t["key"]:
            with self.memo_lock:
                pl = RU.placements(brief, conditions={"sources": ["archive"], "fit": "outline"}, memo=self.memo, only={iid})
            pl = [e for e in pl if (e.get("design") or {}).get("drawing") == iid]
            has_door = lambda e: any(x.get("from") == "entrance" for x in e["plan"].get("doors") or [])
            pl.sort(key=lambda e: not has_door(e))
            if pl:
                rec = self.archive.records.get(iid) or {}
                furn = {"rooms": {r.get("char"): ((r.get("furn2") or {}).get("score") if isinstance(r.get("furn2"), dict) else None)
                                  for r in ((rec.get("meas") or {}).get("rooms") or [])}}
                got = {"fit": "same", "rid": pl[0]["id"], "raw": pl[0]["plan"], "plan": drawing_of(t, brief, pl[0]["plan"], furn),
                       "dx": 0.0, "dy": 0.0, "t": SYM_T.get(pl[0].get("sym"))}
        failed = None
        if got is None and self.stretched is not None:
            ms = [m for m in (self.stretched.matches(brief, row["type"]) or []) if m["iid"] == iid]
            # whole bands first (certain), the variant kept when it still fits; then the local edits, each judged in
            # full before it is taken (the first that is valid)
            ms.sort(key=lambda m: ("local" in m, not (o.get("t") is not None and m["t"] == o.get("t"))))
            for m in ms:
                pl = self.stretched.placed(brief, m)
                if "local" in pl:
                    j = self.stretched.judge(brief, pl["plan"])
                    if not j["valid"]:
                        failed = failed or j["failed"]
                        continue
                got = {"fit": "stretched", "rid": pl["rid"], "raw": pl["plan"], "plan": drawing_of(t, brief, pl["plan"], None),
                       "dx": pl["dx"], "dy": pl["dy"], "t": m["t"], **({"local": pl["local"]} if "local" in pl else {})}
                break
        if got is None:
            why, code, params = (("the stretch index is still loading", "fit.loading", {})
                                 if self.stretched is not None and self.stretched.ix is None
                                 else (f"its edited plan breaks a plan rule ({', '.join(failed[:3])})", "fit.rule", {"rule": failed[0], "n": len(failed)})
                                 if failed
                                 else ("it cannot be stretched to this outline, nor one room edited to it, without breaking a plan rule",
                                       "fit.none", {}))
            return {"ok": False, "drawing": iid, "type": row["type"], "reason": why, "reason_code": code, "reason_params": params}
        job = {"id": jid, "state": "done", "started": time.time(), "ended": time.time(), "designs": 1, "results": [],
               "error": None, "estimate_s": 0, "counts": None, "placed": {got["rid"]: (brief, got.pop("raw"))}}
        with self.lock:
            for k in [k for k, j in self.jobs.items() if k.startswith("f") and time.time() - j["started"] > 600]:
                del self.jobs[k]
            self.jobs[jid] = job
        return {"ok": True, "drawing": iid, "type": row["type"], "job": jid, **got}

    def start(self, o: dict) -> dict:
        brief = brief_of(o)
        t = target(brief)
        jid = uuid.uuid4().hex[:10]
        n = sum(1 for r in self.archive.match_rows if r["outline"] == t["key"] and r["type"] == brief["apartment_type"])
        ns = min(Stretched.MAX, len((self.stretched.matches(brief, brief["apartment_type"]) or [])) if self.stretched else 0)
        job = {"id": jid, "state": "queued", "started": time.time(), "ended": None, "designs": n + ns, "same": n, "stretched": ns,
               "results": [], "error": None, "estimate_s": max(3.0, n * 4 * 1.2 + ns * 1.5), "counts": None, "placed": {}}
        with self.lock:
            for k in [k for k, j in self.jobs.items() if j["ended"] and time.time() - j["ended"] > 600]:
                del self.jobs[k]
            self.jobs[jid] = job
        threading.Thread(target=self._run, args=(job, brief, t), daemon=True, name=f"search-{jid}").start()
        return self.view(jid)

    def _run(self, job: dict, brief: dict, t: dict) -> None:
        from stc.floorplan import reuse as RU
        with self.run_lock:
            job["state"] = "running"
            job["started"] = time.time()
            try:
                if job["same"]:
                    res = RU.search(brief, conditions={"sources": ["archive"], "fit": "outline", "n": 12},
                                    pictures=False, limit_eval=4 * job["designs"])
                    job["counts"] = res.get("counts")
                    best = {}
                    for c in res.get("candidates") or []:
                        src = c.get("source") or {}
                        fs = (c.get("measures") or {}).get("apartment-furniture-score") or {}
                        d = src.get("drawing")
                        if d is None:
                            continue
                        if d in best and (best[d]["furn"] or -1) >= (fs.get("score") or -1):
                            continue      # one result per archive interior: its best placement
                        best[d] = {"id": c["id"], "drawing": d, "sym": src.get("sym"), "furn": fs.get("score"),
                                   "meets": bool(c.get("meets_all")), "valid": (c.get("check") or {}).get("valid"),
                                   "failed": (c.get("check") or {}).get("failed") or [],
                                   "stored": c.get("stored_furniture_score"), "fit": "same",
                                   "plan": drawing_of(t, brief, c["plan"], fs)}
                        job["placed"][c["id"]] = (brief, c["plan"])
                    job["results"] = sorted(best.values(), key=lambda r: -(r["furn"] or -1))
                if job["stretched"]:
                    # the stretched plans: every plan rule a band can change is certain by the fast check; the Furnisher
                    # scores each on the outline (kept under .state, so the picked one opens at once)
                    items, placed = self.stretched.listed(brief, t, self.archive)
                    job["placed"].update(placed)
                    out = []
                    for it in items:
                        if "local" in it:   # a local edit is pending: judged in full (plan rules and furniture)
                            j = self.stretched.judge(brief, placed[it["id"]][1])
                            meets, valid, failed = j["complies"], j["valid"], j["failed"]
                            furn = j["furn"] if valid else None   # shown as "fails", listed last
                        else:
                            furn = self._furniture_cached(brief, placed[it["id"]][1], it["id"]).get("score")
                            meets, valid, failed = True, True, []
                        out.append({"id": it["id"], "drawing": it["drawing"], "sym": "stretched", "furn": furn,
                                    "meets": meets, "valid": valid, "failed": failed, "stored": it["furn"], "fit": "stretched",
                                    "dx": it["dx"], "dy": it["dy"], "plan": it["placed"]["plan"],
                                    **({"local": it["local"]} if "local" in it else {})})
                        job["stretched_results"] = sorted(out, key=lambda r: -(r["furn"] or -1))
                job["state"] = "done"
            except Exception as e:  # noqa: BLE001  (shown on screen with a way back)
                job["state"] = "failed"
                job["error"] = f"{type(e).__name__}: {e}"
                traceback.print_exc()
            finally:
                job["ended"] = time.time()

    def furniture(self, jid: str, rid: str) -> dict | None:
        """The furniture of one placed result (the Furnisher on the plan as placed on the outline), cached under .state."""
        with self.lock:
            j = self.jobs.get(jid)
        got = (j or {}).get("placed", {}).get(rid)
        if got is None:
            return None
        brief, plan = got
        return self._furniture_cached(brief, plan, rid)

    def _furniture_cached(self, brief: dict, plan: dict, rid: str) -> dict:
        import hashlib
        import json
        import os
        from data import furniture_of
        key = hashlib.sha1(json.dumps([brief, plan], sort_keys=True).encode()).hexdigest()[:16]
        f = self.archive.state_dir / "furniture" / f"placed-{key}.json"
        if f.is_file():
            try:
                return json.loads(f.read_text(encoding="utf-8"))
            except ValueError:
                pass
        out = {"id": rid, "version": 2, **furniture_of(brief, plan), "stored_score": None}
        f.parent.mkdir(parents=True, exist_ok=True)
        tmp = f.with_suffix(".tmp")
        tmp.write_text(json.dumps(out), encoding="utf-8")
        os.replace(tmp, f)
        return out

    def view(self, jid: str) -> dict | None:
        with self.lock:
            j = self.jobs.get(jid)
        if j is None:
            return None
        el = (j["ended"] or time.time()) - j["started"]
        return {"id": j["id"], "state": j["state"], "designs": j["designs"], "seconds": round(el, 1),
                "progress": 1.0 if j["state"] in ("done", "failed") else min(0.95, el / j["estimate_s"]),
                "error": j["error"], "counts": j["counts"], "results": j["results"] if j["state"] == "done" else [],
                "stretched_results": j.get("stretched_results", []) if j["state"] == "done" else []}
