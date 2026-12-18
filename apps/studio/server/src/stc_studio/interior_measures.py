"""The per-interior measures Apartments' search can weigh (T028, H364; decision IN132).

Step 2's mixer may choose, besides fewer shafts and structural stability, criteria measured on each interior and
averaged over the building's apartments (`criteria_pool.json`, `kind` "interior"). Each criterion's value of one
interior is a cost, lower is better (`cost_of`):

- furnish: 100 minus the interior's furniture score (`meas.m.apartment.furn2.score` of its full facts in the one store
  of facts, `candidates.stored_facts`: every complying candidate was judged on them, so they are there);
- dark: the dark share of the living and sleeping floor at 3.75 m (measure `daylight-depth`);
- wet: the share of bathrooms and WCs without outside wall (1 minus `wet-rooms-outside-wall`; 0 without wet rooms);
- vent: 1 when the windows face one direction only or none (`window-directions` kind single or none), else 0;
- hall: the halls' share of the net floor area (`hall-share`);
- zones: the sleeping rooms reached through a day room or another sleeping room (`zoning-paths` count);
- corners: the rooms with more than four corners (`room-corners`).

The facts store keeps the raw measurement of every judged placement (rooms, doors, furniture) but not the geometry the
quality measures read (`meas.g`), so the daylight, ventilation, hall, zoning and corner values are measured here once
per candidate plan, without the furniture program (`tools.run_measure(furnish=False)` and `tools.compute_measures`,
the measures the Performance panel shows; about 0.2 s a plan), on the fill's pool, and kept in the home
(`<home>/scratch/candidate_measures/`, keyed by the group's brief, the plan's parts the tools read, the zones in
force and the tools' stamp), so the next run reads them at once (cost "per run" the first time).

`for_candidates(p, sid, cands, ids, zones, pool)` -> ({"<apartment>|<candidate id>": {criterion: cost}}, stats).
"""
from __future__ import annotations

import hashlib
import json
import time
from pathlib import Path

from . import formats as FM
from . import queue as Q
from . import texts as T

DIR = ("scratch", "candidate_measures")
FORMAT = "stc-studio-candidate-measures@1"
GEOM = ("daylight-depth", "wet-rooms-outside-wall", "window-directions", "hall-share", "zoning-paths", "room-corners")
BY_ID = {"dark": "daylight-depth", "wet": "wet-rooms-outside-wall", "vent": "window-directions", "hall": "hall-share",
         "zones": "zoning-paths", "corners": "room-corners"}


def measure_dir(home=None) -> Path:
    from . import archive_add as AA
    return Path(home or AA.archive_home()).joinpath(*DIR)


def measure_key(brief: dict, plan: dict, zones) -> str:
    from stc.floorplan import tools as TL
    from stc.floorplan import zones as Z
    from . import candidates as C
    core = {k: plan.get(k) for k in ("grid", "legend", "doors", "open", "walls")}
    zt = [{k: v for k, v in t.items() if k != "line"} for t in Z.in_force(zones)] if zones else None
    doc = {"group": C.group_key(brief), "plan": core, "zones": zt, "stamp": TL.tools_stamp()["id"]}
    return hashlib.sha256(json.dumps(doc, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()


def _read(d: Path, key: str):
    doc = Q.load(d / key[:2] / f"{key}.json")
    if isinstance(doc, dict) and FM.same(doc.get("format"), FORMAT) and doc.get("key") == key and isinstance(doc.get("values"), dict):
        return doc["values"]
    return None


def _slim(values: dict) -> dict:
    """The parts of the measure values the costs read."""
    v = values or {}
    dd = v.get("daylight-depth") or {}
    wr = v.get("wet-rooms-outside-wall") or {}
    wd = v.get("window-directions") or {}
    hs = v.get("hall-share") or {}
    zp = v.get("zoning-paths") or {}
    rc = v.get("room-corners") or {}
    return {"daylight-depth": {"dark_share": dd.get("dark_share")} if dd else None,
            "wet-rooms-outside-wall": {"n_wet_rooms": wr.get("n_wet_rooms"), "share": wr.get("share")} if wr else None,
            "window-directions": {"kind": wd.get("kind")} if wd else None,
            "hall-share": {"share": hs.get("share")} if hs else None,
            "zoning-paths": {"count": zp.get("count")} if zp else None,
            "room-corners": {"rooms_over_4_corners": rc.get("rooms_over_4_corners")} if rc else None}


def _wmeasure(job):
    """In a pool process (or inline): the slim measure values of one plan without the furniture program, or
    {"error": ...}."""
    brief, plan, zones = job
    try:
        from stc.floorplan import tools as TL
        r = TL.run_measure(brief, plan, zones, furnish=False)
        c = TL.compute_measures(brief, plan, r)
        return _slim(c.get("values") or {})
    except Exception as e:   # noqa: BLE001
        return {"error": f"{type(e).__name__}: {e}"[:300]}


def _num(x):
    return float(x) if isinstance(x, (int, float)) and not isinstance(x, bool) else None


def cost_of(cid: str, vals: dict | None, facts: dict | None) -> float | None:
    """One interior's cost for criterion `cid` (module docstring), None when it cannot be read."""
    if cid == "furnish":
        f2 = ((((facts or {}).get("meas") or {}).get("m") or {}).get("apartment") or {}).get("furn2") or {}
        s = _num(f2.get("score"))
        return None if s is None else round(max(0.0, 100.0 - s), 4)
    v = (vals or {}).get(BY_ID.get(cid, ""))
    if not isinstance(v, dict):
        return None
    if cid == "dark":
        return _num(v.get("dark_share"))
    if cid == "wet":
        if not v.get("n_wet_rooms"):
            return 0.0
        s = _num(v.get("share"))
        return None if s is None else round(1.0 - s, 4)
    if cid == "vent":
        k = v.get("kind")
        return None if k is None else (0.0 if k in ("through", "corner") else 1.0)
    if cid == "hall":
        return _num(v.get("share"))
    if cid == "zones":
        return _num(v.get("count"))
    if cid == "corners":
        return _num(v.get("rooms_over_4_corners"))
    return None


def for_candidates(p, sid: str, cands: dict, ids, zones, pool, say=None, home=None) -> tuple[dict, dict]:
    """({"<apartment>|<candidate id>": {criterion: cost}}, stats {plans, kept, measured, failed, facts, seconds}) of the
    interior criteria `ids` for every complying candidate of `cands` (module docstring)."""
    from . import candidates as C
    from . import jobs as J
    t0 = time.time()
    say = say or (lambda **kw: None)
    ids = [i for i in ids if i == "furnish" or i in BY_ID]
    stats = {"plans": 0, "kept": 0, "measured": 0, "failed": 0, "facts": 0, "seconds": 0.0}
    if not ids:
        return {}, stats
    PJ = J._pj()
    d = measure_dir(home)
    geom = any(i in BY_ID for i in ids)
    files = C.files_of(p) if "furnish" in ids else None
    ik = C._inputs_key(files, zones, home) if "furnish" in ids else None
    reps = [a for a, c in cands.items() if not c.get("shared_with")]
    vals: dict = {}             # (representative, candidate id) -> slim values | None
    facts: dict = {}
    todo = []
    for rep in reps:
        brief = PJ.apartment_brief(p, sid, rep)
        for x in cands[rep]["complying"]:
            stats["plans"] += 1
            if ik is not None:
                try:
                    facts[(rep, x["id"])] = C.stored_facts(p, brief, x["plan"], ik)
                    stats["facts"] += 1 if facts[(rep, x["id"])] is not None else 0
                except Exception:   # noqa: BLE001  (unknown to the furnishability)
                    facts[(rep, x["id"])] = None
            if not geom:
                continue
            key = measure_key(brief, x["plan"], zones)
            got = _read(d, key)
            if got is not None:
                vals[(rep, x["id"])] = got
                stats["kept"] += 1
            else:
                todo.append((rep, x["id"], key, (brief, x["plan"], zones)))
    if todo:
        say(message=T.coded(f"measuring {len(todo)} interiors for the chosen criteria", "fill.msg.measuring", n=len(todo)), done=0, total=len(todo))
        it = pool.imap(_wmeasure, [t[3] for t in todo]) if pool is not None else map(_wmeasure, [t[3] for t in todo])
        for n, ((rep, cid, key, _job), got) in enumerate(zip(todo, it)):
            if "error" in got:
                stats["failed"] += 1
                vals[(rep, cid)] = None
            else:
                stats["measured"] += 1
                vals[(rep, cid)] = got
                try:
                    Q.dump(d / key[:2] / f"{key}.json", {"format": FORMAT, "key": key, "values": got})
                except OSError:
                    pass
            say(message=T.coded(f"measuring the interiors for the chosen criteria: {n + 1} of {len(todo)}", "fill.msg.measuring.count", k=n + 1, n=len(todo)), done=n + 1, total=len(todo))
    out = {}
    for apt, c in cands.items():
        rep = c.get("shared_with") or apt
        for x in c["complying"]:
            k = (rep, x["id"])
            row = {i: cost_of(i, vals.get(k), facts.get(k)) for i in ids}
            out[f"{apt}|{x['id']}"] = {i: v for i, v in row.items() if v is not None}
    stats["seconds"] = round(time.time() - t0, 2)
    return out, stats
