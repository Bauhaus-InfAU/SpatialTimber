"""The Shafts line of the Performance panel (H312, R48, IN84; `stc.evals.shafts` computes, this module reads the project
and answers in the panel's own row and overlay formats, so the page draws it as any other measure).

- `building_of(p, sid) -> (building, info)`: the input of `stc.evals.shafts.analyse` for subdivision `sid`: the
  building's outline and cores (project.json), per storey the apartments' outlines (the subdivision), and per apartment
  with an accepted interior that still fits its rooms and the appliances among its furniture (`designs.proposal_drawing`,
  the furniture the canvas shows; the kitchen as its kitchen room); an apartment without one, or whose furniture is still
  being placed, is unknown.
- `analysis(p, sid) -> dict`: the analysis, memoised on what it reads (the accepted designs, their plan and furniture
  files, the subdivision).
- `row(p, sid, scope_apartments) -> dict`: the row `shafts` of the answer of `performance` (contract `PerfRow` with the
  fields H102 adds), its `headline` and `detail` in words (the page shows them as they are). No threshold (IN84): the
  line describes the building; each apartment's own number is in its row of `per_apartment`. Its units (IN95, H329)
  are the wet rooms: one per room holding a drained appliance, placed by its worst appliance's run against that
  appliance's reach (`reach_pos`: 0 to 1 within the soft reach, 1 to 2 up to the hard reach, 2 to 3 beyond it), on the
  axis 0 to 3 with the two reaches as its `bands`.
- `overlay(p, sid, scope) -> dict`: the answer of `performance_overlay` for the line `shafts` (contract
  `PerfOverlayAnswer`): each shaft as a named node on every storey, a line from each appliance to its shaft.
"""
from __future__ import annotations

import os
import threading
from pathlib import Path

from stc.evals import shafts as SH
from . import jobs as J
from . import texts as T

LINE = "shafts"
TITLE = "Shafts"
ZERO_RUN = 0.05             # a run shorter than this (m) is drawn as words: the shaft touches the region
TEXT = ("Shafts. The vertical shafts the drained appliances (WC, washbasin, shower, bathtub, kitchen) need: a small box "
        "at any wall, on the 0.625 m grid along it, at one position through every storey, serving only the apartments "
        "it touches (a shaft on a party wall serves both sides). Every pipe stays within its fixture's comfortable (soft) reach, the kitchen measured to its counter (IN114), and a shaft stands at a wall on every storey, never in the middle of a room (IN135). Two "
        "numbers: the fewest shafts the building needs when apartments share them, and the sum of each apartment's own "
        "fewest shafts without sharing; the difference is what sharing saves.")

_memo: dict = {}
_lock = threading.Lock()


def _stat(path) -> tuple | None:
    try:
        s = os.stat(path)
    except OSError:
        return None
    return (s.st_mtime_ns, s.st_size)


def _ring(r) -> list:
    return [[float(q["x"]), float(q["y"])] if isinstance(q, dict) else [float(q[0]), float(q[1])] for q in r or []]


def _shapes(p, sub: dict) -> tuple[list, list]:
    """(outline rings, core rings) of the subdivision's building version in project.json; ([], []) without one."""
    from . import project as PJ
    try:
        doc = PJ.load(p)
    except Exception:   # noqa: BLE001
        return [], []
    want = sub.get("building")
    bs = [b for b in doc.get("buildings") or [] if isinstance(b, dict)]
    b = next((x for x in bs if x.get("id") == want), bs[-1] if bs else None)
    shapes = ((b or {}).get("building") or {}).get("shapes") or []
    outline = [_ring(s.get("points")) for s in shapes if s.get("kind") == "contour"]
    cores = [_ring(s.get("points")) for s in shapes if s.get("kind") == "core"]
    return outline, cores


def _kept_drawing(p, pid: str) -> dict:
    """The drawing of `designs.proposal_drawing` with only the furniture already kept in the project's cache (None when
    there is none yet): nothing is computed or queued (for `numbers.md` and the answers asked with `queue` False)."""
    from stc.floorplan import furniture as FU
    from stc.floorplan import zones as Z
    from . import designs as DS
    from . import queue as Q
    jid, apt, k = J.parse_proposal(pid)
    brief = J.plan_brief(p, pid) or {}
    plan = Q.load(J.plan_path(p, pid)) or {}
    d = DS._drawing(brief, plan)
    if not d.get("placed"):
        return d
    d["furniture"] = None
    if J.plan_path(p, pid, "measures").is_file():
        zones = Z.load_for(J.job_dir(p, jid) / "agent")
        doc = FU._kept(Path(p) / "cache" / "furniture" / jid / apt / f"{k}.json", FU.fingerprint(brief, plan, zones))
        if doc is not None:
            d["furniture"] = FU.placed(brief, doc["pieces"])
            if plan.get("furniture") is not None and d["furniture"] is not None:
                d["furniture"] = DS.with_martins_furniture(brief, plan, d, d["furniture"])
    return d


def _apartment_in(p, sid: str, a: dict, acc: dict | None, queue: bool = True) -> tuple[dict, dict]:
    """(the apartment of the analysis' input, its state for the row): its rooms and appliances when its accepted
    interior fits and its furniture is placed, else unknown with the reason. With `queue` False nothing is computed:
    only furniture already kept counts."""
    from . import designs as DS
    from . import project as PJ
    info = {"design": None, "state": "no design", "why": None}
    out = {"id": a["id"], "rings": [], "known": False, "rooms": [], "appliances": []}
    if not (isinstance(acc, dict) and acc.get("proposal")):
        return out, info
    pid = acc["proposal"]
    info["design"] = pid
    try:
        key_now = PJ.outline_key(PJ.apartment_brief(p, sid, a["id"]))
    except Exception:   # noqa: BLE001
        key_now = None
    if acc.get("outline_key") and key_now and acc["outline_key"] != key_now:
        info.update(state="not fitting", **T.why_of(T.coded(f"the outline of {a['id']} has changed since {pid.split('/')[0]} drew it",
                                                            "perf.why.outline_changed", apt=a["id"], job=pid.split("/")[0])))
        return out, info
    try:
        d = DS.proposal_drawing(p, pid) if queue else _kept_drawing(p, pid)
    except Exception as e:   # noqa: BLE001
        info.update(state="failed", why=str(e))
        return out, info
    if not d.get("placed"):
        info.update(state="failed", **T.why_of(T.coded("the design could not be placed", "shafts.why.not_placed")))
        return out, info
    if d.get("furniture") is None:
        info.update(state="computing", **T.why_of(T.coded("the furniture is being placed", "shafts.why.placing") if queue
                                                      else T.coded("the furniture is not placed yet", "shafts.why.not_yet")))
        return out, info
    if not d["furniture"]:
        info.update(state="failed", **T.why_of(T.coded("the furniture program placed nothing in this design", "shafts.why.nothing_placed")))
        return out, info
    out["rooms"] = [{"key": r.get("key"), "type": r.get("type"), "name": r.get("name"), "rings": r.get("rings") or []}
                    for r in d.get("rooms") or []]
    names = {r.get("name"): r.get("key") for r in d.get("rooms") or []}
    apps = SH.appliances_of(d["furniture"], out["rooms"])
    for x in apps:
        x["room_key"] = x.get("area_room") or names.get(x.get("room"))
    out.update(known=True, appliances=apps)
    info["state"] = "ok"
    return out, info


def _key(p, sid: str) -> tuple:
    """What the analysis reads, by file stat: the subdivision, its state, project.json, and per accepted design its plan
    and furniture files."""
    from . import designs as DS
    from . import project as PJ
    sd = PJ.subdivision_dir(p, sid)
    parts = [str(p), sid, _stat(sd / "subdivision.json"), _stat(sd / "state.json"), _stat(Path(p) / "project.json")]
    st = DS.read_state(p, sid).get("apartments") or {}
    for apt in sorted(st):
        acc = (st.get(apt) or {}).get("accepted") if isinstance(st.get(apt), dict) else None
        if isinstance(acc, dict) and acc.get("proposal"):
            pid = acc["proposal"]
            try:
                jid, a, k = J.parse_proposal(pid)
                parts += [pid, _stat(J.plan_path(p, pid)), _stat(Path(p) / "cache" / "furniture" / jid / a / f"{k}.json"),
                          _stat(PJ.apartment_dir(p, sid, apt) / "brief.json")]
            except Exception:   # noqa: BLE001
                parts.append(pid)
    return tuple(parts)


def building_of(p, sid: str, queue: bool = True) -> tuple[dict, dict]:
    from . import designs as DS
    from . import project as PJ
    p = Path(p)
    sub = PJ.subdivision(p, sid)
    outline, cores = _shapes(p, sub)
    st = DS.read_state(p, sid).get("apartments") or {}
    units = {}
    for fl in sub.get("floors") or []:
        for u in fl.get("units") or []:
            units[u.get("id")] = [_ring(r) for r in u.get("rings") or []]
    apts = PJ.apartments(p, sid)
    n_st = max([a.get("floor", 0) for a in apts] + [-1]) + 1
    storeys = [{"apartments": []} for _ in range(n_st)]
    info = {}
    for a in apts:
        acc = (st.get(a["id"]) or {}).get("accepted") if isinstance(st.get(a["id"]), dict) else None
        x, i = _apartment_in(p, sid, a, acc, queue)
        x["rings"] = units.get(a.get("unitId")) or []
        storeys[a.get("floor", 0)]["apartments"].append(x)
        info[a["id"]] = dict(i, floor=a.get("floor", 0), type=a.get("typeName"))
    return {"outline": outline, "cores": cores, "storeys": storeys}, info


def analysis(p, sid: str, queue: bool = True) -> dict:
    """The analysis of subdivision `sid` with the apartments' states (`info`), memoised on what it reads (a result
    with furniture still being placed is not kept, so it is asked again)."""
    k = _key(p, sid) + (queue,)
    with _lock:
        m = _memo.get((str(p), sid))
        if m and m[0] == k:
            return m[1]
    b, info = building_of(p, sid, queue)
    res = SH.analyse(b)
    res["info"] = info
    if any(i["state"] == "computing" for i in info.values()):
        return res
    with _lock:
        if len(_memo) > 64:
            _memo.clear()
        _memo[(str(p), sid)] = (k, res)
    return res


# ------------------------------------------------------------------------------------------------------- the row --

def _f(x: float) -> str:
    return f"{x:.2f}".rstrip("0").rstrip(".") if x != int(x) else str(int(x))


def _n(k: int, word: str) -> str:
    return f"{k} {word}{'' if k == 1 else 's'}"


def _floor(s: int) -> str:
    return f"F{s + 1}"


def _c(text: str, code: str, **params) -> str:
    """A sentence of this row with its code (`texts.soft`: a sentence its template does not give stays as it is)."""
    return T.soft(text, "shafts." + code, params)


def _run(a: dict) -> float:
    """An appliance's run as the words write it (two digits, no trailing zeros), as a number for a template."""
    return float(_f(a["run"]))


def headline(res: dict, scope_ids: list, building: bool) -> str:
    """The line in words: for the building "9 shafts for 20 apartments · 31 if every apartment had its own · 10 with a
    long pipe · 1 free-standing · optimal"; for part of it the building's shafts these apartments use and their own sum."""
    known = [i for i in scope_ids if res["apartments"].get(i, {}).get("known")]
    if not known:
        return _c("no interior placed yet", "head.none")
    parts = []
    if building:
        parts.append(_c(f"{_n(res['count'], 'shaft')} for {_n(res['apartments_known'], 'apartment')}", "head.building",
                        n=res["count"], a=res["apartments_known"]))
        parts.append(_c(f"{res['own_total']} if every apartment had its own", "head.own_all", n=res["own_total"]))
    else:
        mine = sorted({s for i in known for s in res["apartments"][i]["shafts"]})
        parts.append(_c(f"{_n(len(mine), 'shaft')} of the building's {res['count']} for {_n(len(known), 'apartment')}", "head.part",
                        n=len(mine), total=res["count"], a=len(known)))
        own = sum(res['own'][i]['count'] for i in known if i in res['own'])
        parts.append(_c(f"{own} if each had its own", "head.own_each", n=own))
    apps = [a for a in res["appliances"] if a["apartment"] in known]
    far = sum(1 for a in apps if a["band"] == "beyond")
    band = sum(1 for a in apps if a["band"] == "hard")
    if band:
        parts.append(_c(f"{band} with a long pipe", "head.long_pipe", n=band))
    if far:
        parts.append(_c(f"{far} beyond reach", "head.beyond", n=far))
    floors = {res["apartments"][i]["storey"] for i in known}
    free = [s for s in res["shafts"] if any(f in floors for f in s["free"])] if not building else [s for s in res["shafts"] if s["free"]]
    if free:
        parts.append(_c(f"{len(free)} free-standing", "head.free", n=len(free)))
    if building:
        parts.append(_c("optimal", "head.optimal") if res["optimal"] else _c(f"at least {res['lower_bound']}", "head.at_least", n=res["lower_bound"]))
        unknown = res["apartments_total"] - res["apartments_known"]
        if unknown:
            parts.append(_c(f"{res['apartments_known']} of {res['apartments_total']} apartments known", "head.known",
                            k=res["apartments_known"], n=res["apartments_total"]))
    return T.joined(" · ", parts)          # (`headline_codes`: the parts, which a page joins with " · ")


def detail(res: dict, scope_ids: list) -> str | None:
    """Each apartment's own number, for the expanded row: "Each apartment on its own: F1-01 2 · F1-02 1 · ... (31)"."""
    own = [(i, res["own"][i]["count"]) for i in sorted(scope_ids) if i in res.get("own", {})]
    if not own:
        return None
    each = " · ".join(f"{i} {k}" for i, k in own)
    return _c(f"Each apartment on its own, no sharing: {each} (together {sum(k for _i, k in own)}).", "detail", own=each, n=sum(k for _i, k in own))


def c_known(res: dict, ids: list) -> bool:
    return any((res["apartments"].get(i) or {}).get("known") for i in ids)


def row(p, sid: str, scope: dict, queue: bool = True) -> dict:
    """The row `shafts` for the apartments of the scope (`perf.resolve_scope`); `queue` as `perf.rows`."""
    res = analysis(p, sid, queue)
    ids = list(scope.get("apartments") or [])
    building = scope.get("kind") == "building"
    per, units = [], []
    c = {"apartments": len(ids), "with_design": 0, "without_design": 0, "not_fitting": 0, "counted": 0, "not_applicable": 0,
         "not_computed": 0, "judge": 0, "computing": 0, "failed": 0, "stale": 0, "preview": 0, "draft": 0, "agent": 0}
    for i in ids:
        inf = res["info"].get(i) or {"state": "no design", "design": None, "why": None}
        a = res["apartments"].get(i) or {}
        e = {"apartment": i, "design": inf["design"], "state": inf["state"], "value": None, "from": None, "version": None,
             "why": inf["why"], "preview": False, "draft": False, "stale": False, "type": inf.get("type"), "strip": None,
             "issues": 0}
        c["with_design"] += inf["design"] is not None
        st = inf["state"]
        if st == "ok" and a.get("known"):
            v = a.get("own") or 0
            e.update(value=v, strip=v, **{"from": "tool"}, version=SH.VERSION)
            e["issues"] = sum(1 for x in res["appliances"] if x["apartment"] == i and x["band"] != "soft")
            c["counted"] += 1
            units.extend(wet_units(res, i, inf["design"]))
        elif st == "no design":
            c["without_design"] += 1
        elif st == "not fitting":
            c["not_fitting"] += 1
        elif st == "computing":
            c["computing"] += 1
        else:
            c["failed"] += 1
        per.append(e)
    issues = issues_of(res, ids)
    known = c_known(res, ids)
    fig = lambda label, code, rule, value: T.beside({"label": _c(label, "figure." + code), "rule": rule, "value": value}, "label")   # noqa: E731
    return _row_codes({"id": LINE, "title": TITLE, "text": TEXT, "section": "Infrastructure", "status": "tool", "why": None, "unit": "",
            "rule": "shafts", "value": res["count"] if building and known else None,
            "figures": [fig("shafts for the building", "building", "count", res["count"]),
                        fig("if every apartment had its own", "own", "sum", res["own_total"]),
                        fig("with a long pipe", "long_pipe", "count", res["beyond_soft"]),
                        fig("beyond reach", "beyond", "count", res["beyond_hard"]),
                        fig("free-standing", "free", "count", res["free_standing"])] if known else [],
            "worst": None, "range": None, "from": "tool" if c["counted"] else None, "per_apartment": per, "counts": c,
            "note": _c(f"{c['counted']} of {c['apartments']} apartments with placed appliances", "note", k=c["counted"], n=c["apartments"]),
            "target": None, "headline": headline(res, ids, building), "detail": detail(res, ids) if known else None,
            "overlay": True, "strip": T.beside({"label": _c("own shafts per apartment", "strip"), "unit": ""}, "label"), "issues": issues[:50],
            "issues_total": len(issues),
            "units": T.beside({"unit": _c("wet room", "unit"), "units": _c("wet rooms", "units"), "kind": "number", "from": 0, "whole": False,
                               "percent": False, "value_unit": "", "worse": "higher", "finding": None, "yes": None, "no": None, "compare": "value",
                               "target": None, "axis": [0, 3], "bands": BANDS, "values": units}, "unit", "units"),
            "shafts": {k: res[k] for k in ("count", "lower_bound", "optimal", "own_total", "beyond_soft", "beyond_hard",
                                          "free_standing", "run_total", "run_max", "stacks", "demand", "ms", "ms_building",
                                          "ms_own", "walls", "candidates", "apartments_known", "apartments_total", "storeys")}})


def _row_codes(row: dict) -> dict:
    """The row with the codes of its own sentences beside them: `title_code`, `note_code`, `detail_code`, and
    `headline_codes` (the headline's parts, joined with " · ")."""
    row["title_code"] = T.message_of(_c(row["title"], "title"))
    T.beside(row, "note", "detail")
    row["headline_codes"] = T.messages_of(row["headline"])
    return row


# the strip's bands of a wet room (IN95, H329): where its worst appliance's run stands against that appliance's reach
BANDS = [T.beside({"upto": 1, "words": _c("within reach", "band.within")}, "words"),
         T.beside({"upto": 2, "words": _c("with a long pipe", "figure.long_pipe")}, "words"),
         T.beside({"upto": None, "words": _c("beyond reach", "figure.beyond")}, "words")]


def reach_pos(a: dict) -> float:
    """Where an appliance's run stands against its kind's reach (`stc.evals.shafts.REACH`), by the analysis' band: 0 to 1
    within the soft reach (the run over the soft reach), 1 to 2 between soft and hard, 2 to 3 beyond the hard reach (the
    run past it over the hard reach, at most 1; 3 without a shaft at all)."""
    soft, hard = SH.REACH.get(a.get("kind"), (4.0, 5.0))
    r = a.get("run")
    band = a.get("band")
    clamp = lambda x: max(0.0, min(1.0, x))   # noqa: E731
    if band == "soft" and r is not None:
        return round(clamp(r / soft), 4)
    if band == "hard" and r is not None:
        return round(1 + clamp((r - soft) / (hard - soft) if hard > soft else 1.0), 4)
    if r is None:
        return 3.0
    return round(2 + clamp((r - hard) / hard if hard > 0 else 1.0), 4)


def wet_units(res: dict, apartment: str, design) -> list:
    """The units of one apartment (contract `PerfUnitValue` with `words`): one per room holding a drained appliance (the
    apartment itself for an appliance outside every room), its value the worst `reach_pos` of its appliances, its words
    that appliance's run ("WC 3.1 m to S2", "kitchen with no shaft within reach"); no miss (no threshold, IN84)."""
    rooms: dict = {}
    for a in res.get("appliances") or []:
        if a.get("apartment") != apartment:
            continue
        k = a.get("room_key")
        pos = reach_pos(a)
        cur = rooms.get(k)
        if cur is None or pos > cur[0]:
            rooms[k] = (pos, a)
    out = []
    for k in sorted(rooms, key=lambda x: (x is None, x or "")):
        pos, a = rooms[k]
        kw = SH.KIND_WORDS.get(a.get("kind"), a.get("kind") or "appliance")
        words = _c(f"{kw} {_f(a['run'])} m to {a['shaft']}", "unit.run", kind=kw, run=_run(a), shaft=a["shaft"]) if a.get("run") is not None \
            else _c(f"{kw} with no shaft within reach", "unit.no_shaft", kind=kw)
        out.append(T.beside({"apartment": apartment, "design": design, "room": {"key": k, "name": a.get("room")} if k else None,
                             "value": pos, "yes": pos > 1, "miss": None, "words": words}, "words"))
    return out


def failed_row(scope: dict, why: str) -> dict:
    """The row when the analysis failed: no number, the reason in its headline and note."""
    ids = list(scope.get("apartments") or [])
    c = {k: 0 for k in ("with_design", "without_design", "not_fitting", "counted", "not_applicable", "not_computed", "judge",
                        "computing", "failed", "stale", "preview", "draft", "agent")}
    c.update(apartments=len(ids), failed=len(ids))
    return _row_codes({"id": LINE, "title": TITLE, "text": TEXT, "section": "Infrastructure", "status": "tool", "why": why, "unit": "",
                       "rule": "shafts", "value": None, "figures": [], "worst": None, "range": None, "from": None,
                       "per_apartment": [], "counts": c, "note": _c(f"the analysis failed: {why}", "note.failed", why=why), "target": None,
                       "headline": _c("the analysis failed", "head.failed"), "detail": None, "overlay": False, "strip": None, "issues": [],
                       "issues_total": 0, "units": None})


def issues_of(res: dict, ids: list) -> list:
    """The row's issues (contract `PerfIssue`), worst first: appliances beyond reach, then those with a long pipe, then
    the shafts that stand free of every wall on a storey (named by an apartment of that floor in the scope)."""
    out = []
    info = res.get("info") or {}
    for a in sorted(res["appliances"], key=lambda a: (a["band"] != "beyond", -(a["run"] or 0))):
        if a["apartment"] not in ids or a["band"] == "soft":
            continue
        kw = SH.KIND_WORDS.get(a["kind"], a["kind"])
        words = (f"{a.get('room') or 'the apartment'}: {kw} {_f(a['run'])} m from {a['shaft']}" if a["run"] is not None
                 else f"{a.get('room') or 'the apartment'}: {kw} with no shaft within reach")
        words += ", beyond reach" if a["band"] == "beyond" else ", a long pipe"
        more = dict({"kind": kw, "beyond": int(a["band"] == "beyond")}, **({"room": a["room"]} if a.get("room") else {}),
                    **({"run": _run(a), "shaft": a["shaft"]} if a["run"] is not None else {}))
        words = T.soft(words, "shafts.issue." + ("run" if a["run"] is not None else "no_shaft") + ("" if a.get("room") else ".apartment"), more)
        out.append(T.beside({"line": LINE, "apartment": a["apartment"], "design": (info.get(a["apartment"]) or {}).get("design"),
                             "room": {"key": a["room_key"], "name": a.get("room")} if a.get("room_key") else None,
                             "kind": "bad" if a["band"] == "beyond" else "warn", "words": words, "value": a["run"]}, "words"))
    for s in res["shafts"]:
        for f in s["free"]:
            on = sorted(i for i in ids if (info.get(i) or {}).get("floor") == f)
            if not on:
                continue
            host = next((i for i in s["apartments"] if i in on), on[0])
            out.append(T.beside({"line": LINE, "apartment": host, "design": (info.get(host) or {}).get("design"), "room": None, "kind": "note",
                                 "words": _c(f"shaft {s['id']} free-standing on {_floor(f)}", "issue.free", id=s["id"], floor=_floor(f)),
                                 "value": None}, "words"))
    return out


# --------------------------------------------------------------------------------------------------- the overlay --

def overlay(p, sid: str, scope: dict) -> dict:
    """The answer of `performance_overlay` for the line `shafts`: per apartment of the scope its own number (no mark:
    no threshold, IN84); items: each shaft a big node with its name on every storey (named by an apartment of that
    storey, so the canvas places it on that floor; "free" where it stands free of every wall), a line with an arrow from
    the appliance's nearest point (for the kitchen the nearest point of the kitchen) to its shaft along x then y (dashed
    beyond the soft reach, with its length as a label)."""
    res = analysis(p, sid)
    ids = list(scope.get("apartments") or [])
    on_floor: dict = {}
    for i, inf in res["info"].items():
        on_floor.setdefault(inf.get("floor", 0), []).append(i)
    floors = sorted({res["info"][i].get("floor", 0) for i in ids if i in res["info"]})
    items, apts = [], []
    for i in ids:
        inf = res["info"].get(i) or {"state": "no design", "design": None, "why": None}
        a = res["apartments"].get(i) or {}
        v = a.get("own") if inf["state"] == "ok" and a.get("known") else None
        apts.append(T.beside({"apartment": i, "floor": inf.get("floor"), "design": inf["design"], "state": inf["state"],
                              "value": v, "words": None if v is None else _c(f"own {v}", "own", n=v), "mark": "none",
                              "preview": False, "draft": False, "stale": False,
                              "issues": sum(1 for x in res["appliances"] if x["apartment"] == i and x["band"] != "soft"), "why": inf["why"]},
                             "words"))
    for s in res["shafts"]:
        for f in floors:
            host = next((u for u in s["apartments"] if res["info"].get(u, {}).get("floor") == f), None)                 or next(iter(sorted(on_floor.get(f, []))), None)
            if host is None:
                continue
            text = _c(s["id"] + " free", "label.free", id=s["id"]) if f in s["free"] else s["id"]
            items.append(T.beside({"draw": "node", "apartment": host, "room": None, "kind": "note", "issue": None,
                                   "at": [s["x"], s["y"]], "big": True, "text": text}, "text"))
    for a in res["appliances"]:
        if a["apartment"] not in ids or a["at"] is None:
            continue
        sx, sy = a["at"]
        px, py = a["from"]
        pts = [[round(px, 3), round(py, 3)], [round(px, 3), round(sy, 3)], [round(sx, 3), round(sy, 3)]]
        room = {"key": a["room_key"], "name": a.get("room")} if a.get("room_key") else None
        items.append({"draw": "line", "apartment": a["apartment"], "room": room,
                      "kind": "note" if a["band"] == "soft" else ("warn" if a["band"] == "hard" else "bad"), "issue": None,
                      "points": pts, "arrow": True, "dash": a["band"] != "soft"})
        if a["run"] is not None and a["run"] < ZERO_RUN:
            # the shaft touches the appliance's region (a kitchen corner): the line has no length, so say it in words
            # (2026-12-04: "the shaft is not connecting the kitchen")
            kw = SH.KIND_WORDS.get(a["kind"], a["kind"])
            items.append(T.beside({"draw": "label", "apartment": a["apartment"], "room": room, "kind": "note", "issue": None,
                                   "text": _c(f"{kw} at the shaft", "label.at_shaft", kind=kw), "at": [round(sx, 3), round(sy + 0.45, 3)],
                                   "angle": 0}, "text"))
        if a["band"] != "soft":
            items.append({"draw": "label", "apartment": a["apartment"], "room": room, "kind": "bad" if a["band"] == "beyond" else "warn",
                          "issue": None, "text": f"{_f(a['run'])} m", "at": [round((px + sx) / 2, 3), round((py + sy) / 2, 3)], "angle": 0})
    issues = issues_of(res, ids)
    n = len(res["shafts"])
    legend = (f"{TITLE}: {_n(n, 'shaft')}, {res['own_total']} if every apartment had its own"
              + (f", {res['beyond_hard']} beyond reach" if res["beyond_hard"] else "")) if c_known(res, ids) else f"{TITLE}: no interior placed yet"
    if not c_known(res, ids):
        legend = _c(legend, "legend.none")
    elif res["beyond_hard"]:
        legend = _c(legend, "legend.beyond", n=n, own=res["own_total"], b=res["beyond_hard"])
    else:
        legend = _c(legend, "legend", n=n, own=res["own_total"])
    return T.beside({"format": "stc-studio-perf-overlay@1", "subdivision": sid, "line": LINE, "title": TITLE,
                     "title_code": T.message_of(_c(TITLE, "title")), "overlay": True,
                     "scope": scope, "target": None, "unit": "", "apartments": apts, "items": items, "focus": [],
                     "issues": issues, "legend": legend, "computing": sum(1 for x in apts if x["state"] == "computing"), "stale": 0,
                     "tools": SH.VERSION}, "legend")
