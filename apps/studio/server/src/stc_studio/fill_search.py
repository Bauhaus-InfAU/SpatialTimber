"""The fill's search for few shafts and structural stability, server side (T028, H351, H363; decisions IN107, IN114,
IN129; the approved proposal H337 v3, section 04). The search itself runs in the structure worker
(`stc.structure.search`, stages build and improve); this module gives it what only the studio knows. Since IN129 the
search takes no wall out: step Walls runs on its own after Apartments, as before H351 (no run of the fill is reused).

- `settings(p, r)`: the mix of the run (H364, IN132: the criteria Apartments' mixer chose and their shares): the
  pipeline settings the run was started with (H341, `r["pipeline"]`), else the project's (`pipeline.settings_of`),
  else the default fewer shafts 50 / structural stability 50; `shafts` the shafts' share as before, `weights` every
  criterion's share, `interior` the chosen per-interior criteria (module `interior_measures`), `sources` the sources,
  `generator` the layout generator's {tries, collect} (G3).
- `keep_sources(cands, sources)`: the candidates of the sources not chosen taken out (H364).
- `interiors(...)`: every complying candidate's rooms and drained appliances in world metres, the input of the building's
  shaft count (`stc.evals.shafts.analyse`). The stored facts hold no furniture, so the Furnisher runs on each distinct
  candidate plan (1.4 s a plan on the laptop, H351 measure 1), on the fill's pool, once per group of apartments (the
  pieces in plan metres are the same for every apartment of a group, `candidates.group_key`; each member places them
  through its own frame), and is kept in the home (`<home>/scratch/candidate_furniture/`, keyed by the group's brief,
  the plan's cells, legend, doors, room lines and walls, the zones in force, the panel and the furniture set), so a
  second run on the same building reads them. A design kept as it is (out of scope or locked) enters with the rooms and
  appliances the Shafts line of the Performance panel uses (`shafts._apartment_in`, the architect's own furniture included).
  Independent of where a candidate comes from (archive, project design, later stretched layouts, H346): whatever
  `complying` holds is furnished the same way.
- `request_part(...)`: the request's `search` (`stc.structure.search`), the building's outline, cores and apartment
  outlines per storey of the request.
- `prewrite_furniture(...)`: the furniture computed for a chosen candidate written where the canvas looks for it
  (`cache/furniture/<job>/<apt>/<k>.json`), so the canvas and the Shafts line need no second Furnisher run.

`STC_FILL_SEARCH=0` turns the search off: the fill runs as before H351 (fill and reloop by peak load).
"""
from __future__ import annotations

import hashlib
import json
import os
import time
from pathlib import Path

from . import formats as FM
from . import jobs as J
from . import queue as Q
from . import texts as T

ENV = "STC_FILL_SEARCH"
FURN_DIR = ("scratch", "candidate_furniture")
FURN_FORMAT = "stc-studio-candidate-furniture@1"
DEFAULT_SHAFTS = 50


def enabled() -> bool:
    return os.environ.get(ENV, "1").strip() not in ("0", "off", "false", "no")


def settings(p, r: dict | None = None) -> dict:
    """{shafts, weights {criterion: share}, interior [criterion ids], sources} of the run (module docstring)."""
    from . import pipeline as PL
    st = (r or {}).get("pipeline")
    try:
        st = PL.check(st) if isinstance(st, dict) else PL.settings_of(p)
    except Exception:   # noqa: BLE001  (a project without pipeline settings, or a bad one: the defaults)
        st = PL.defaults()
    w = PL.shares_of(st, "apartments")
    from . import criteria_pool as CP
    interior = [k for k, v in w.items() if v > 0 and (CP.info("apartments", k) or {}).get("kind") == "interior"]
    ap = st.get("apartments") or {}
    return {"shafts": int(w.get("shafts", 0)), "weights": w, "interior": interior,
            "sources": list(ap.get("sources") or PL.SOURCES_DEFAULT),
            "generator": dict(ap.get("generator") or PL.GENERATOR_DEFAULTS)}


def kind_of(x: dict) -> str:
    """The source of a candidate: "stretched", "project" (this project's designs), "generated" (G3) or "archive"."""
    k = (x.get("source") or {}).get("kind")
    return k if k in ("stretched", "project", "generated") else "archive"


def keep_sources(cands: dict, sources) -> dict:
    """{apartment: number taken out}: the complying candidates whose source is not in `sources` taken out of `cands`
    (in place; every source chosen: nothing changes)."""
    keep = set(sources or ())
    out = {}
    if {"archive", "stretched", "project"} <= keep:      # G3: generated candidates come after this filter (`generator`)
        return out
    for apt, c in cands.items():
        xs = c.get("complying") or []
        ys = [x for x in xs if kind_of(x) in keep]
        if len(ys) != len(xs):
            c["complying"] = ys
            c["sources_out"] = len(xs) - len(ys)
            out[apt] = len(xs) - len(ys)
    return out


# ------------------------------------------------------------------------------------------ the furniture --

def furn_dir(home=None) -> Path:
    from . import archive_add as AA
    return Path(home or AA.archive_home()).joinpath(*FURN_DIR)


def furniture_key(brief: dict, plan: dict, zones) -> str:
    """The key of a candidate's furniture: the group's brief (`candidates.group_key`: the brief without what only places
    it in the building), the plan's parts the Furnisher reads, the zones in force, the panel, the furniture set."""
    from stc import plan2 as P
    from stc.floorplan import tools as TL
    from stc.floorplan import zones as Z
    from . import candidates as C
    core = {k: plan.get(k) for k in ("grid", "legend", "doors", "open", "walls")}
    zt = [{k: v for k, v in t.items() if k != "line"} for t in Z.in_force(zones)] if zones else None
    doc = {"group": C.group_key(brief), "plan": core, "zones": zt, "panel_m": P.PANEL_M, "fset": TL.furniture_set_in_use()}
    return hashlib.sha256(json.dumps(doc, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()


def _read_furn(d: Path, key: str):
    doc = Q.load(d / key[:2] / f"{key}.json")
    if isinstance(doc, dict) and FM.same(doc.get("format"), FURN_FORMAT) and doc.get("key") == key and isinstance(doc.get("pieces"), list):
        return doc
    return None


def _wpieces(job):
    """In a pool process (or inline): the Furnisher's pieces of one plan in plan metres: (pieces | None, why | None),
    or (None, "error: ...") on an error of the measure code."""
    brief, plan, zones = job
    try:
        from stc.floorplan import furniture as FU
        return FU.pieces(brief, plan, zones)
    except Exception as e:   # noqa: BLE001
        return None, f"error: {type(e).__name__}: {e}"[:300]


def interiors(p, sid: str, cands: dict, outs: dict, zones, pool, say=None, home=None) -> tuple[dict, dict]:
    """({"<apartment>|<candidate id>": {rooms, appliances}}, stats {plans, kept, furnished, failed, seconds}) for every
    complying candidate of `cands` and every design kept as it is (`outs` {apartment: design id})."""
    from stc.evals import shafts as SH
    from stc.floorplan import furniture as FU
    from . import designs as DS
    from . import shafts as SS
    t0 = time.time()
    say = say or (lambda **kw: None)
    PJ = J._pj()
    d = furn_dir(home)
    stats = {"plans": 0, "kept": 0, "furnished": 0, "failed": 0, "seconds": 0.0}
    reps = [a for a, c in cands.items() if not c.get("shared_with")]
    pieces: dict = {}           # (representative, candidate id) -> pieces | None
    todo = []
    for rep in reps:
        brief = PJ.apartment_brief(p, sid, rep)
        for x in cands[rep]["complying"]:
            key = furniture_key(brief, x["plan"], zones)
            stats["plans"] += 1
            doc = _read_furn(d, key)
            if doc is not None:
                pieces[(rep, x["id"])] = doc["pieces"] if not doc.get("why") else None
                stats["kept"] += 1
            else:
                todo.append((rep, x["id"], key, (brief, x["plan"], zones)))
    if todo:
        say(message=T.coded(f"finding the appliances of {len(todo)} interiors (for the shafts)", "fill.msg.appliances", n=len(todo)),
            done=0, total=len(todo))
        for n, ((rep, cid, key, _job), (pcs, why)) in enumerate(zip(todo, pool.imap(_wpieces, [t[3] for t in todo]))):
            if why and str(why).startswith("error:"):
                stats["failed"] += 1
                pieces[(rep, cid)] = None
            else:
                stats["furnished"] += 1
                pieces[(rep, cid)] = pcs if pcs else None
                try:
                    Q.dump(d / key[:2] / f"{key}.json", {"format": FURN_FORMAT, "key": key, "pieces": pcs or [], "why": why})
                except OSError:
                    pass
            say(message=T.coded(f"finding the appliances of the interiors: {n + 1} of {len(todo)}", "fill.msg.appliances.count",
                                k=n + 1, n=len(todo)), done=n + 1, total=len(todo))
    out = {}
    for apt, c in cands.items():
        rep = c.get("shared_with") or apt
        brief = PJ.apartment_brief(p, sid, apt)
        for x in c["complying"]:
            pcs = pieces.get((rep, x["id"]))
            if pcs is None:
                continue            # no furniture: the shaft count does not know this interior's appliances
            dr = DS._drawing(brief, x["plan"])
            rooms = [{"key": r.get("key"), "type": r.get("type"), "name": r.get("name"), "rings": r.get("rings") or []}
                     for r in dr.get("rooms") or []]
            out[f"{apt}|{x['id']}"] = {"rooms": rooms, "appliances": SH.appliances_of(FU.placed(brief, pcs) or [], rooms)}
    if outs:
        st = DS.read_state(p, sid).get("apartments") or {}
        apts = {a["id"]: a for a in PJ.apartments(p, sid)}
        with FU.budget(120.0):
            for apt, pid in outs.items():
                a = apts.get(apt)
                acc = (st.get(apt) or {}).get("accepted") if isinstance(st.get(apt), dict) else None
                if a is None or not isinstance(acc, dict):
                    continue
                try:
                    x, _info = SS._apartment_in(p, sid, a, acc, queue=True)
                except Exception:   # noqa: BLE001  (unknown to the count)
                    continue
                if x.get("known"):
                    out[f"{apt}|{pid}"] = {"rooms": x["rooms"], "appliances": x["appliances"]}
    stats["seconds"] = round(time.time() - t0, 2)
    return out, stats


def geometry(p, sid: str) -> dict:
    """{outline, cores, storeys: [[{apartment, rings}]]} in the request's storey order (`candidates.units_of`)."""
    from . import candidates as C
    from . import shafts as SS
    PJ = J._pj()
    sub = PJ.subdivision(p, sid)
    outline, cores = SS._shapes(p, sub)
    rings = {u.get("id"): [SS._ring(r) for r in u.get("rings") or []] for fl in sub.get("floors") or [] for u in fl.get("units") or []}
    um = C.units_of(p, sid)
    n = max([v["storey"] for v in um.values() if isinstance(v.get("storey"), int)] + [-1]) + 1
    storeys = [[] for _ in range(n)]
    for a in PJ.apartments(p, sid):
        k = (um.get(a["id"]) or {}).get("storey")
        if isinstance(k, int):
            storeys[k].append({"apartment": a["id"], "rings": rings.get(a.get("unitId")) or []})
    return {"outline": outline, "cores": cores, "storeys": storeys}


def request_part(p, sid: str, shafts: int, inter: dict, sset: dict | None = None, measures: dict | None = None) -> dict:
    """The request's `search` (module `stc.structure.search`); with the run's settings `sset` (H364) every criterion's
    share (`weights`), the smallest first value of each interior criterion (`floors`) and each candidate's costs
    (`measures` {"<apartment>|<candidate id>": {criterion: cost}}, module `interior_measures`)."""
    out = {"shafts": int(shafts), "building": geometry(p, sid), "interiors": inter}
    if sset and sset.get("weights"):
        from . import criteria_pool as CP
        out["weights"] = dict(sset["weights"])
        out["floors"] = {k: float((CP.info("apartments", k) or {}).get("floor") or 1.0) for k in sset.get("interior") or ()}
        out["measures"] = dict(measures or {})
    return out


# ------------------------------------------------------------------------------------- after the placing --

def prewrite_furniture(p, jid: str, apt: str, letter: str, brief: dict, plan: dict, zones, home=None) -> bool:
    """The kept furniture of the candidate placed as `<jid>/<apt>/<letter>` written into the project's furniture cache
    (`furniture.for_plan`'s file, its fingerprint), when this module computed it; True when written."""
    from stc.floorplan import furniture as FU
    doc = _read_furn(furn_dir(home), furniture_key(brief, plan, zones))
    if doc is None:
        return False
    path = Path(p) / "cache" / "furniture" / jid / apt / f"{letter}.json"
    if path.is_file():
        return False
    try:
        FU._write(path, FU._doc(FU.fingerprint(brief, plan, zones), doc["pieces"], doc.get("why")))
    except OSError:
        return False
    return True
