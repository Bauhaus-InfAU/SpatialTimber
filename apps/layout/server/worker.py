"""The layout app's processing worker: a resident child of service.py in local/envs/stc, one JSON request per line on
stdin, one JSON answer per line on stdout ({"id", "ok", "result" | "error"}). Everything is kept in memory.

Requests (`op`):
- `outline` {outline, type}: the drawn outline as the engine's export and the studio's brief (outline_export.py); the
  brief is kept under its id for the designs that follow. Answer {brief_id, export, w, h, frame}.
- `design` {brief_id, n, result} (or `raw` and `processed` alone, which also take the `brief` itself, so that any of
  several workers can serve them): one sample of the model (the service's result: labels64, grid, verdict, timing) in
  its two versions, both in world coordinates of the drawn outline:
  - raw: the model's labels on the apartment's cells, rooms traced as drawn; valid when the model's own count of
    bedrooms is the one asked for and no other functional check fails (a living room, kitchen and bath are there).
  - processed: the studio's conversion, repair and judgement (`stc.floorplan.generated_judge.judge_try`, as the studio's fill
    run judges a sample), the plan rules the studio's master brief files (`stc.floorplan.designfiles.master_dir`);
    valid when it gives a plan of the right number of rooms (nothing else decides validity).
    A valid plan is measured and furnished as the archive measures its interiors (`stc.archive.interiors`: plan_of,
    furniture_of, summary_of, detail_of, summary_row, the Furnisher through `stc.floorplan.tools`).
- `archive` {type}: the archive's interiors of that type with the measures its plot reads, for the comparison
  (the shared rows file through `stc.archive.interiors.rows`, read only; none when the file is missing).

Run: ..\\..\\local\\envs\\stc\\Scripts\\python.exe server\\worker.py (service.py starts it).
"""
from __future__ import annotations

import json
import os
import sys
import time
import traceback
from pathlib import Path

HERE = Path(__file__).resolve().parent
HUB = HERE.parents[2]
STATE = HERE.parent / ".state"
sys.path[:0] = [str(HERE)]
os.environ.setdefault("STC_SCRATCH", str(STATE / "stc"))
os.environ.setdefault("E10_FURNISHER_REPO", str(HUB / "repos" / "SpatialTImber_Furnisher"))
G = 0.625

import outline_export as OX  # noqa: E402
from say import msg  # noqa: E402

NAMES = {"Living room": "Living", "Studio": "Living", "Kitchen": "Kitchen", "Open kitchen": "Kitchen", "Bathroom": "Bath",
         "Corridor": "Hall", "Bedroom": "Bedroom", "Children": "Child", "Storage room": "Store", "Loggia": "Loggia"}
CODE_TYPE = {1: "Loggia", 2: "Storage room", 3: "Corridor", 4: "Living room", 5: "Kitchen"}
KEEP = ("id", "type", "area", "furn", "hall", "win", "fac", "eff", "day", "walk", "kitchen", "wet", "wet_n", "wet_fac", "shafts")
# what ui's design tiles colour each room by (measureFill: day, walk, kitchen, wet): stc's summary_of gives them; a
# design's row carries them, the archive rows for the comparison do not need them
ROOM_FIELDS = ("dark_rooms", "walk_rooms", "kitchen_rooms", "wet_rooms")


class Tools:
    """stc's code (the studio's judge, the archive's interiors), imported once (slow the first time)."""

    def __init__(self):
        from stc.floorplan import designfiles as DF
        from stc.floorplan import generated as GN
        from stc.floorplan import generated_repair as GR
        from stc.floorplan import tools as TL
        from stc.floorplan import zones as Z
        from stc.floorplan import generated_judge as GJ
        import stc.archive.interiors as AI
        self.GN, self.TL, self.GJ, self.AI = GN, TL, GJ, AI
        self.files = DF.load(DF.master_dir())
        self.zones = Z.load()
        self.lim = GR.limits_of(self.files)


T: Tools | None = None
BRIEFS: dict[str, dict] = {}


def tools() -> Tools:
    global T
    if T is None:
        T = Tools()
    return T


# ------------------------------------------------------------------------------------------------ geometry --

def cell_rings(cells: set) -> list:
    """Rings (grid units, y up) around a set of (x, y) cells, largest first, collinear points dropped."""
    segs = set()
    for x, y in cells:
        for a, b in (((x, y), (x + 1, y)), ((x + 1, y), (x + 1, y + 1)), ((x + 1, y + 1), (x, y + 1)), ((x, y + 1), (x, y))):
            if (b, a) in segs:
                segs.discard((b, a))
            else:
                segs.add((a, b))
    nxt = {}
    for a, b in segs:
        nxt.setdefault(a, []).append(b)
    rings = []
    while nxt:
        a0 = next(iter(nxt))
        ring, a = [a0], a0
        while True:
            b = nxt[a].pop()
            if not nxt[a]:
                del nxt[a]
            if b == a0:
                break
            ring.append(b)
            a = b
        n = len(ring)
        rings.append([p for i, p in enumerate(ring) if not (
            (ring[i - 1][0] == p[0] == ring[(i + 1) % n][0]) or (ring[i - 1][1] == p[1] == ring[(i + 1) % n][1]))])
    area = lambda r: sum(r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1] for i in range(len(r))) / 2
    rings.sort(key=lambda r: -abs(area(r)))
    return [[[q[0] * G, q[1] * G] for q in r] for r in rings]


def to_world(obj, fr: dict, rings=("polygon", "points")):
    """Every point [x, y] (metres in the brief's frame) of a plan or furniture as world metres of the drawn outline:
    (sx (x + ox), sy (y + oy)). A mirror turns rings round; they are reversed back to keep their sense."""
    sx, sy, ox, oy = fr["sx"], fr["sy"], fr["ox"], fr["oy"]
    flip = sx * sy < 0

    def pt(p):
        return [round(sx * (p[0] + ox), 4), round(sy * (p[1] + oy), 4)]

    def cell(c):
        # a grid cell (i, j[, value]) of the brief's grid: the cell under the mapped centre ((i + 0.5) G)
        i = round(sx * ((c[0] + 0.5) * G + ox) / G - 0.5)
        j = round(sy * ((c[1] + 0.5) * G + oy) / G - 0.5)
        return [i, j, *c[2:]]

    def walk(o, key=None):
        # tuples as lists: the shared light spaces give their windows as tuples (facade runs), they move with the rest
        if key == "cells" and isinstance(o, (list, tuple)):
            return [cell(c) for c in o]
        if isinstance(o, (list, tuple)):
            o = list(o)
            if len(o) == 2 and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in o):
                return pt(o)
            out = [walk(v, key) for v in o]
            if flip and key in rings and out and isinstance(out[0], list) and len(out[0]) == 2 and isinstance(out[0][0], (int, float)):
                out = out[::-1]
            return out
        if isinstance(o, dict):
            return {k: walk(v, k) for k, v in o.items()}
        return o

    out = walk(obj)
    return out


# ------------------------------------------------------------------------------------------------ requests --

def op_outline(req: dict) -> dict:
    ty = req["type"]
    ex = OX.export_of(req["outline"], ty)
    brief = OX.brief_of(ex)
    bid = f"b{len(BRIEFS) + 1}"
    BRIEFS[bid] = brief
    rows = brief["outline"]["rows"]
    fr = tools().GN.frame_of(brief)
    walls = tools().AI.wall_runs(brief.get("edges"))
    ent = tools().AI.wall_runs([dict(e, kind="entrance") for e in brief.get("entrance_wall") or []])
    return {"brief_id": bid, "brief": brief, "export": ex, "frame": fr, "type": ty, "w": len(rows[0]) * G, "h": len(rows) * G,
            "walls": to_world(walls, fr), "entrance_wall": to_world(ent, fr)}


def raw_of(brief: dict, r: dict) -> dict:
    t = tools()
    fr = t.GN.frame_of(brief)
    lab = t.GN.decode_labels(r["labels64"])
    m = r["grid"]["world_to_model"]
    rows = brief["outline"]["rows"]
    H = len(rows)
    cells = {}
    for j, row in enumerate(rows):
        for i, ch in enumerate(row):
            if ch == "#":
                continue
            rr, cc = t.GN.engine_cell(fr, m, i, H - 1 - j)
            code = lab[rr][cc] if 0 <= rr < 64 and 0 <= cc < 64 else 0
            cells.setdefault(code, set()).add((i, H - 1 - j))
    rooms = []
    for code, cs in sorted(cells.items()):
        for k, piece in enumerate(t.GN._pieces(cs)):
            typ = "Bathroom" if 6 <= code <= 9 else "Bedroom" if code >= 10 else CODE_TYPE.get(code)
            rooms.append({"id": f"r{code}_{k}", "type": typ or "none", "name": NAMES.get(typ, "unread") if typ else "unread",
                          "polygon": cell_rings(piece)[0], "windows": [], "area": round(len(piece) * G * G, 2),
                          "area_drawn": None, "score": None})
    v = r["verdict"]
    ok = v["bedrooms"] == v["requested_bedrooms"] and not any(
        f.startswith("Functional:") and f != "Functional:bedroom_count_mismatch" for f in v["failure_codes"])
    why_say = None if ok else (msg("raw.bedrooms", n=v["bedrooms"], of=v["requested_bedrooms"]) if v["bedrooms"] != v["requested_bedrooms"]
                               else msg("raw.missing"))
    why = why_say and why_say["text"]
    walls = t.AI.wall_runs(brief.get("edges"))
    ent = t.AI.wall_runs([dict(e, kind="entrance") for e in brief.get("entrance_wall") or []])
    plan = {"w": len(rows[0]) * G, "h": H * G, "rooms": rooms, "doors": [], "walls": walls, "entrance_wall": ent,
            "type": brief.get("apartment_type"), "area": round(sum(x["area"] for x in rooms), 2), "furn": None}
    return {"valid": ok, "why": why, "why_say": why_say, "plan": to_world(plan, fr)}


def stored_meas(brief: dict, plan: dict) -> dict:
    """The measurement in the form the archive stores it ({apartment, rooms, doors}): the studio's measure of the plan
    with the Furnisher's scores, room letters as the plan's."""
    TL = tools().TL
    r = TL.run_measure(brief, plan)          # furnished (the default), the same call as the archive's furniture_of
    cm = TL.compute_measures(brief, plan, r)
    g = r["meas"]["g"]
    L = cm.get("letters") or {}
    to = lambda c: L.get(c, c) if c else c
    afs = cm["values"].get("apartment-furniture-score") or {}
    per = afs.get("rooms") or {}
    rooms = [{**x, "char": to(x["char"]), "furn2": {"score": per.get(x["char"])}} for x in g.get("rooms") or []]
    doors = [{**d, "room": to(d.get("room")), "from": to(d.get("from"))} for d in g.get("doors") or []]
    return {"apartment": {**g["apartment"], "furn2": {"score": afs.get("score")}}, "rooms": rooms, "doors": doors}


def hall_walk(brief: dict, plan: dict, walk_rooms: list) -> list | None:
    """The walk-through rooms with a hall read as a hall, also one open to the living room (`stc.floorplan.hallway`,
    the Design Studio's rule since 2027-01-02): `walk_rooms` less the rooms counted for their hall only; None where the
    rule changes nothing. Measured inside `one_furnishing`, so the Furnisher does not run again."""
    from stc.floorplan import hallway as HW
    TL = tools().TL
    cm = TL.compute_measures(brief, plan, TL.run_measure(brief, plan))
    doc = {"values": cm["values"], "letters": cm.get("letters") or {}}
    got = HW.read(doc, plan)
    if got is doc:
        return None
    keep = set((got["values"].get("walk-through-rooms") or {}).get("rooms") or [])
    return [c for c in walk_rooms if c in keep]


class one_furnishing:
    """The measures and the drawn furniture both ask `run_measure` for the same plan (stored_meas, then the archive's
    furniture_of): within this block the Furnisher runs once and the second asks get the first answer."""

    def __init__(self, TL):
        self.TL, self.orig, self.memo = TL, TL.run_measure, {}

    def __enter__(self):
        def run_measure(brief, plan, *a, **k):
            key = json.dumps([brief.get("id"), plan.get("grid"), plan.get("legend"), plan.get("doors"), a, sorted(k.items())], sort_keys=True, default=str)
            if key not in self.memo:
                self.memo[key] = self.orig(brief, plan, *a, **k)
            return self.memo[key]
        self.TL.run_measure = run_measure
        return self

    def __exit__(self, *exc):
        self.TL.run_measure = self.orig
        return False


def processed_of(brief: dict, r: dict, n: int) -> dict:
    t = tools()
    fr = t.GN.frame_of(brief)
    t0 = time.perf_counter()
    jt = t.GJ.judge_try(brief, r, t.files, t.zones, t.lim)
    out = {"valid": bool(jt["ok"]), "why": jt["why"], "rank": jt["rank"], "score": jt["score"], "complies": jt["complies"],
           "failing": jt["failing"], "seconds": round(time.perf_counter() - t0, 2), "furnish_s": None,
           "plan": None, "furniture": None, "row": None, "detail": None}
    if not jt["ok"]:
        out["why_says"] = t.GJ.why_codes(jt["why"])      # stc's sentences of the why, one per part, for the German
        return out
    plan = jt["plan"]
    t1 = time.perf_counter()
    with one_furnishing(t.TL):
        rec = {"brief": brief, "plan": plan, "meas": stored_meas(brief, plan)}
        planj = t.AI.plan_of(rec)
        fu = t.AI.furniture_of(brief, plan)
        summ = t.AI.summary_of(f"g{n}", rec, fu, planj)
        walk = hall_walk(brief, plan, summ.get("walk_rooms") or [])
    # what the plan draws for each measure (daylight field, walk routes, shafts...): the archive's own detail_of,
    # the form ui's DaylightUnder and MeasureOverlay read (InteriorMeasures)
    detail = t.AI.detail_of(f"g{n}", rec, planj, fu)
    if walk is not None:     # a hall stays a hall: the count, the tiles' colours and the drawn rooms by the same rule
        summ = {**summ, "walk": len(walk), "walk_rooms": walk}
        if isinstance(detail.get("walk"), dict):
            detail = {**detail, "walk": {**detail["walk"], "rooms": [c for c in detail["walk"].get("rooms") or [] if c in walk]}}
    row = t.AI.summary_row(f"g{n}", {**rec, "brief": {**brief, "project": "generated"}})
    row = {**(row or {}), **summ, "furn": fu.get("score")}
    out.update(furnish_s=round(time.perf_counter() - t1, 2), plan=to_world(planj, fr), furniture=to_world(fu, fr),
               detail=to_world(detail, fr),
               row={k: row.get(k) for k in KEEP + ROOM_FIELDS})
    return out


def op_design(req: dict) -> dict:
    brief = BRIEFS[req["brief_id"]]
    r = req["result"]
    return {"raw": raw_of(brief, r), "processed": processed_of(brief, r, req.get("n", 0))}


def _brief(req: dict) -> dict:
    return req["brief"] if "brief" in req else BRIEFS[req["brief_id"]]


def op_raw(req: dict) -> dict:
    return raw_of(_brief(req), req["result"])


def op_processed(req: dict) -> dict:
    return processed_of(_brief(req), req["result"], req.get("n", 0))


def op_archive(req: dict) -> dict:
    """The archive's measured interiors of the type, from the shared rows file through stc (no app needs
    another app running): never built here (that can take minutes), a stale file is fine; none gives no rows."""
    got = tools().AI.rows(req["type"], build=False, stale_ok=True)
    state = got.get("state")
    if state == "missing":
        return {"from": None, "state": state, "rows": []}
    # only interiors that meet the standard criteria set (`meets`, judged by stc); a row without `meets` is from a file
    # before regulation sets were told apart, when every interior was a standard one
    rows = [x for x in got["rows"] if "meets" not in x or "standard" in (x["meets"] or [])]
    return {"from": "archive rows file", "state": state, "rows": [{k: x.get(k) for k in KEEP} for x in rows]}


def op_texts(req: dict) -> dict:
    """stc's German sentences and its names in both languages, for the page's German (stc.text)."""
    from stc import text
    return {"de": text.own("de"), "names": {"en": text.names("en"), "de": text.names("de")}}


OPS = {"texts": op_texts, "outline": op_outline, "design": op_design, "raw": op_raw, "processed": op_processed, "archive": op_archive, "ping": lambda req: {"pong": True}}


def main() -> int:
    out = os.fdopen(os.dup(sys.stdout.fileno()), "w", encoding="utf-8", buffering=1)
    sys.stdout = sys.stderr                 # the libraries' prints go to the log, never into the answers
    tools()
    out.write(json.dumps({"id": None, "ok": True, "result": {"ready": True}}) + "\n")
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req = json.loads(line)
        try:
            res = OPS[req["op"]](req)
            ans = {"id": req.get("id"), "ok": True, "result": res}
        except OX.OutlineError as e:
            ans = {"id": req.get("id"), "ok": False, "error": str(e), "say": e.say, "user": True}
        except Exception as e:  # noqa: BLE001
            traceback.print_exc()
            ans = {"id": req.get("id"), "ok": False, "error": f"{type(e).__name__}: {e}"[:400]}
        out.write(json.dumps(ans) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
