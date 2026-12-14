"""The fit test (H223 task 5): which arrangements without an accepted interior of their own are served by an accepted
interior of another arrangement of the same outline and type, placed with the mirrors of the outline and judged as placed.

Per variant (sv1; the brief of its most frequent shape id, `compliance.brief_of_record`): `own` when an accepted interior
has this variant id; else every accepted interior of the same outline key and type (archive and stage, `compliance.json`),
at most `--fit-limit` of them (those designed on the more frequent arrangements first), is laid on it with every mirror
under which the outline maps onto itself (`reuse.place_on`, the archive's own placement rule: its entrance kept where the
entrance wall allows, else put on the default entrance or the entrance wall), measured once (`compliance.facts_of`,
cached in fit_facts.sqlite) and judged (`compliance.Judge`, the master's files). An interior fits when one of its mirrors
complies. A plan whose cells are not the variant's cells is never judged (counted as `not_on_outline`)."""
from __future__ import annotations

import json
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

import catalogue as C
import steps as ST

_W = {}


def _init(sys_path, home, stages, facts_p, switch=True):
    """A pool worker's initializer (`switch`: the worker switches its own process to the set); the inline path passes
    switch=False and runs inside `step_fit`'s context (H238)."""
    for p in reversed(sys_path):
        if p not in sys.path:
            sys.path.insert(0, p)
    if switch:
        ST._set_process()
    _W["files"] = ST._files()
    _W["rows"] = interior_rows(home, stages, facts_p)


def interior_rows(home, stages, facts_p) -> dict:
    from stc.floorplan import compliance as CO
    store = CO.FactsStore(facts_p)
    try:
        rows, _info = CO.interiors(home, stages, store)
    finally:
        store.close()
    return {r["id"]: r for r in rows if not r.get("left_out")}


def src_of(row: dict) -> dict:
    """The interior in the drawn form `reuse.place_on` takes (the outline key's frame): an archive row's `src`, a staged
    row's plan (its brief is the archive's record or the batch brief, both in the key's frame; checked by the cells)."""
    if "src" in row:
        return row["src"]
    p = row["plan"]
    out = {"legend": p.get("legend") or {}, "grid": p["grid"], "doors": p.get("doors") or []}
    for k in ("open", "walls"):         # drawing format 2: its room lines and free-standing walls (stc.plan2)
        if p.get(k):
            out[k] = p[k]
    return out


def place(t: dict, src: dict, q: str, room_hint) -> dict:
    """`reuse.place_on`'s plan: a format-2 plan keeps its `open` and `walls`, mirrored with the grid, since place_on
    carries them itself (H227; until then this function added them)."""
    from stc.floorplan import reuse as RU
    return RU.place_on(t, src, q, room_hint)["plan"]


def grid_cells(grid: list, H: int) -> set:
    return {(i, H - 1 - r) for r, line in enumerate(grid) for i, ch in enumerate(line) if ch != "#"}


def target(rec: dict) -> dict:
    from stc.floorplan import compliance as CO
    from stc.floorplan import reuse as RU
    b = CO.brief_of_record(rec)
    t = RU.target_of(b)
    if t.get("shape") is None:
        raise C.StudyError(f"{rec['shape_id'][:12]}: the tools cannot read the brief of this arrangement: {t.get('fit')}")
    return {"brief": b, "t": t}


def _job(job):
    """(rep shape id, record, [(interior id, sym)]) -> [(interior id, sym, facts | None, why)]"""
    from stc.floorplan import compliance as CO
    from stc.floorplan import reuse as RU
    rep, rec, tasks = job
    out = []
    try:
        tg = target(rec)
    except Exception as e:  # noqa: BLE001
        return rep, [(iid, q, None, f"target: {type(e).__name__}: {e}"[:300]) for iid, q in tasks]
    t, b = tg["t"], tg["brief"]
    for iid, q in tasks:
        row = _W["rows"].get(iid)
        if row is None:
            out.append((iid, q, None, "interior not in the list"))
            continue
        try:
            pl = place(t, src_of(row), q, row.get("entrance_room"))
            if grid_cells(pl["grid"], t["H"]) != set(t["cells"]):
                out.append((iid, q, None, "not_on_outline"))
                continue
            f = CO.facts_of(b, pl, _W["files"], furniture_set=ST.SET)
            out.append((iid, q, f, None))
        except Exception as e:  # noqa: BLE001
            out.append((iid, q, None, f"{type(e).__name__}: {e}"[:300]))
    return rep, out


@ST._in_set
def step_fit(a, out: Path, log) -> None:
    from stc.floorplan import compliance as CO
    from stc.floorplan import tools as T
    files = ST._files()
    shapes = C.jf(out / "shapes.json")["shapes"]
    scr = {r["shape_id"]: r for r in C.jf(out / "screen.json")["shapes"]}
    disc = C.jf(out / "discard.json")
    imp = set(disc["impossible_shape_ids"])
    comp = C.jf(out / "compliance.json")
    acc = comp["accepted"]
    stages = [Path(s) for s in comp["stages"]]
    facts_p = Path(comp["facts"])
    docs = ST.load_docs(out)
    runs = [C.jf(p) for p in sorted((out / "setups").glob("*.json"))]
    # apartments per shape id and depth, all and on the remaining divisions
    per = defaultdict(Counter)
    for setup, depth, _k, vs in C.divisions(runs):
        bad = any(v in imp for v in vs)
        for v in vs:
            per[v][("all", str(depth))] += 1
            if not bad:
                per[v][("kept", str(depth))] += 1
    by_v = defaultdict(list)
    for s in shapes:
        by_v[s["variant_id"]].append(s)
    acc_v = defaultdict(list)
    acc_p = defaultdict(list)
    for r in acc:
        acc_v[r["variant_id"]].append(r)
        acc_p[(r["outline_key"], r["apt_type"])].append(r)
    # how frequent the arrangement an interior was designed on is (its variant's apartments here): candidates first
    v_apts = {v: sum(s["n_apartments"] for s in ss) for v, ss in by_v.items()}
    docs_v = {s["shape_id"]: s["variant_id"] for s in shapes}
    plan = {}
    limited = 0
    for v, ss in by_v.items():
        rep = sorted(ss, key=lambda s: (-s["n_apartments"], s["shape_id"]))[0]
        if acc_v.get(v):
            plan[v] = {"rep": rep["shape_id"], "own": len(acc_v[v]), "cands": []}
            continue
        if all(s["shape_id"] in imp for s in ss):
            plan[v] = {"rep": rep["shape_id"], "own": 0, "cands": [], "impossible": True}
            continue
        cs = [r for r in acc_p.get((rep["outline_key"], rep["type"]), []) if r["variant_id"] != v]
        cs.sort(key=lambda r: (-v_apts.get(r["variant_id"], 0), r["id"]))
        if len(cs) > a.fit_limit:
            limited += 1
        plan[v] = {"rep": rep["shape_id"], "own": 0, "cands": [r["id"] for r in cs[:a.fit_limit]], "cands_all": len(cs)}
    # the mirrors of every target with candidates, and what is cached
    stamp, zkey = T.tools_stamp(ST.SET)["id"], CO.zones_key(CO.zones_in_force(files, None))
    store = CO.FactsStore(out.parent / "fit_facts.sqlite" if a.fit_facts is None else Path(a.fit_facts))
    have = store.keys(stamp, ST.SET, zkey)
    jobs, syms_of = [], {}
    from stc.core import doorwall, drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
    A = drawing_keys
    for v, p in plan.items():
        if not p["cands"]:
            continue
        rec = docs[p["rep"]]
        syms = [q for q in ("id", "mx", "my", "mxy") if q in A.key_symmetries(rec["outline_key"])]
        syms_of[v] = syms
        tasks = [(iid, q) for iid in p["cands"] for q in syms if CO.facts_key(f"{iid}@{q}", p["rep"], stamp, ST.SET, zkey) not in have]
        if tasks:
            jobs.append((p["rep"], rec, tasks))
    # the most frequent variants first, so a run cut short (--fit-max-tasks) has measured most of the apartments
    jobs.sort(key=lambda j: (-v_apts.get(docs_v[j[0]], 0), j[0]))
    n_tasks = sum(len(j[2]) for j in jobs)
    n_all = sum(len(p["cands"]) * len(syms_of.get(v, [])) for v, p in plan.items())
    log(out, f"fit: {len(plan)} variants; own {sum(1 for p in plan.values() if p['own'])}, impossible {sum(1 for p in plan.values() if p.get('impossible'))}, "
             f"with candidates {sum(1 for p in plan.values() if p['cands'])} (limited to {a.fit_limit}: {limited}); placements {n_all}, to measure {n_tasks} "
             f"({a.procs} processes)")
    if a.fit_max_tasks is not None and n_tasks > a.fit_max_tasks:
        jobs = sample_jobs(jobs, a.fit_max_tasks)
        n_tasks = sum(len(j[2]) for j in jobs)
        log(out, f"fit: measuring the {sum(len(j[2]) for j in jobs)} placements of the {len(jobs)} most frequent targets (--fit-max-tasks)")
    why = Counter()
    t0 = time.time()
    done = 0
    if jobs:
        if a.procs <= 1:
            _init([], a.home, stages, facts_p, switch=False)
            res = map(_job, jobs)
            pool = None
        else:
            import multiprocessing as mp
            pool = mp.get_context("spawn").Pool(a.procs, initializer=_init, initargs=(list(sys.path), a.home, stages, facts_p))
            res = pool.imap_unordered(_job, jobs)
        try:
            for rep, items in res:
                for iid, q, f, w in items:
                    if f is not None:
                        store.put(f"{iid}@{q}", rep, f)
                    else:
                        store.put_list(f"fitwhy|{iid}@{q}|{rep}|{stamp}", w)
                        why[w.split(":")[0]] += 1
                    done += 1
                store.commit()
                if done and done % 200 < len(items):
                    el = time.time() - t0
                    log(out, f"  fit {done} of {n_tasks} placements in {el:.0f} s")
        finally:
            if pool is not None:
                pool.close()
                pool.join()
    secs = time.time() - t0
    # judge every placement from the facts
    J = CO.Judge(files)
    got = store.get_many([CO.facts_key(f"{iid}@{q}", p["rep"], stamp, ST.SET, zkey) for v, p in plan.items() for iid in p["cands"]
                          for q in syms_of.get(v, [])])
    res_v = {}
    unmeasured = 0
    for v, p in plan.items():
        fits, tried = [], 0
        for iid in p["cands"]:
            ok, seen = [], False
            for q in syms_of.get(v, []):
                f = got.get(CO.facts_key(f"{iid}@{q}", p["rep"], stamp, ST.SET, zkey))
                if f is None:
                    continue
                seen = True
                if J.judge(f)["outcome"] == "complies":
                    ok.append(q)
            if seen:
                tried += 1
            elif store.get_list(f"fitwhy|{iid}@{syms_of[v][0]}|{p['rep']}|{stamp}") is None:
                unmeasured += 1
            if ok:
                fits.append({"interior": iid, "mirrors": ok})
        res_v[v] = {"rep": p["rep"], "own": p["own"], "impossible": bool(p.get("impossible")), "candidates": len(p["cands"]),
                    "candidates_all": p.get("cands_all", 0), "tried": tried, "fits": fits}
    store.close()
    # apartments served: per shape id (an impossible shape id is `impossible` even when its variant is served)
    tot = {"all": Counter(), "kept": Counter()}
    by_type = {"all": defaultdict(Counter), "kept": defaultdict(Counter)}
    by_depth = {"all": defaultdict(Counter), "kept": defaultdict(Counter)}
    for s in shapes:
        r = res_v[s["variant_id"]]
        cls = ("impossible" if s["shape_id"] in imp else "own" if r["own"] else "fit" if r["fits"] else
               "none (not all candidates measured)" if r["tried"] < r["candidates"] else "none")
        for (which, depth), n in per[s["shape_id"]].items():
            tot[which][cls] += n
            by_type[which][s["type"]][cls] += n
            by_depth[which][depth][cls] += n

    def share(c):
        n = sum(c.values())
        return {"apartments": n, **{k: {"apartments": v, "share": round(v / n, 4) if n else None} for k, v in sorted(c.items())}}
    doc = {"what": __doc__.split("\n\n")[0], "rule": __doc__.split("\n\n")[1], "ruleset": ST.ruleset_id(files), "furniture_set": ST.SET,
           "accepted_interiors": len(acc), "fit_limit": a.fit_limit, "variants": len(res_v), "variants_limited": limited,
           "placements": n_all, "measured_now": done, "measure_seconds": round(secs, 1), "not_measured_why": dict(why), "unmeasured": unmeasured,
           "counts": {"own": sum(1 for r in res_v.values() if r["own"]), "impossible": sum(1 for r in res_v.values() if r["impossible"]),
                      "fit": sum(1 for r in res_v.values() if not r["own"] and r["fits"]),
                      "none_with_candidates": sum(1 for r in res_v.values() if not r["own"] and not r["fits"] and r["candidates"]),
                      "none_without_candidates": sum(1 for r in res_v.values() if not r["own"] and not r["impossible"] and not r["candidates"])},
           "served": {w: share(tot[w]) for w in tot},
           "by_type": {w: {t: share(c) for t, c in sorted(by_type[w].items())} for w in by_type},
           "by_depth": {w: {d: share(c) for d, c in sorted(by_depth[w].items(), key=lambda kv: float(kv[0]))} for w in by_depth},
           "variants_detail": res_v}
    ST.dump(out / "fit.json", doc)
    log(out, f"fit: {json.dumps(doc['counts'])}; served (all apartments) {json.dumps({k: v for k, v in doc['served']['all'].items()})}; "
             f"measured {done} placements in {secs:.0f} s")


def sample_jobs(jobs, n):
    """The first whole targets (every candidate and mirror of a target) up to about n placements, in the order given (the
    most frequent variants first)."""
    out, k = [], 0
    for j in jobs:
        if k >= n:
            break
        out.append(j)
        k += len(j[2])
    return out
