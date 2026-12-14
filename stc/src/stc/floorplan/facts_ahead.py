"""The facts of the reuse search's shape tier, measured ahead (H235; `stc archive facts build --placements`).

Every accepted interior (complying under the files from the stored facts, `compliance.archive_compliance`: the archive's
and, with `stage`, the staged ones) is laid on every arrangement of a shape study's catalogue (`--shapes <shapes.json>`;
its records in `<folder>/setups/*.json`) that has its outline key and type, exactly as `reuse.search` and
`reuse.placements` lay a design: every symmetry of the outline (`reuse._allowed_syms` with mirrors allowed),
`reuse.place_on`, byte-equal placements once per design (the first symmetry in `reuse.SYM_ORDER` kept, its tier raised to
`shape` when a later symmetry with the same plan is of that tier), the tier by `reuse._fit_of`; only the placements of
the tier `fit == "shape"` are kept (the same outline, side kinds and entrance wall, as drawn or mirrored). Each kept
placement is measured once (`compliance.facts_of`) and stored under its content key (`compliance.content_key`) in the
facts store, which is what `compliance.lookup_facts` reads in the app's fill.

The arrangement's brief is `compliance.brief_of_record` of the catalogue's shape record: in every field the measurement
reads equal to the brief the app writes for an apartment of that arrangement (`stc.serve.studio.briefs.brief_of`; H235:
checked on 190 apartments of six setups and in the proof of the 30 apartments), so the keys are the keys the fill
computes. Arrangements whose briefs are equal in those fields (they differ only where the subdivision app's 1 m door
lies on its two sides) are placed once.

An archive interior is a design of kind `archive` (its source layout, the symmetry it was placed in and every (shape,
symmetry) it is placed or occurred on: `compliance.archive_interiors`); a staged one a design of kind `project` (its plan
and its brief, as `reuse._project_designs` takes a project's design), which is how the search sees it until it is
imported."""
from __future__ import annotations

import json
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

from . import compliance as CO

AHEAD_FORMAT = "stc-facts-ahead@1"


# ------------------------------------------------------------------------------------------------ the catalogue ---

def catalogue_briefs(shapes_json) -> list[dict]:
    """The arrangements of a shape study's catalogue as briefs, one per brief that differs in a field the measurement
    reads: [{brief, mkey, shape_ids, n_apartments, outline_key, type}], the most frequent first."""
    p = Path(shapes_json)
    cat = json.loads(p.read_text(encoding="utf-8"))
    want = {s["shape_id"]: s for s in cat["shapes"]}
    docs = {}
    for sp in sorted((p.parent / "setups").glob("*.json")):
        for d in json.loads(sp.read_text(encoding="utf-8"))["shapes"]:
            if d["shape_id"] in want:
                docs.setdefault(d["shape_id"], d)
    missing = sorted(set(want) - set(docs))
    if missing:
        raise ValueError(f"{len(missing)} arrangements of {p} have no record in {p.parent / 'setups'} (first {missing[0][:12]})")
    out = {}
    for sid in sorted(docs):
        b = CO.brief_of_record(docs[sid])
        mk = CO._canon_bytes(CO.measured_brief(b))
        e = out.get(mk)
        if e is None:
            e = out[mk] = {"brief": b, "mkey": mk, "shape_ids": [], "n_apartments": 0, "outline_key": docs[sid]["outline_key"],
                           "type": docs[sid]["type"]}
        e["shape_ids"].append(sid)
        e["n_apartments"] += int(want[sid].get("n_apartments") or 0)
    return sorted(out.values(), key=lambda e: (-e["n_apartments"], e["shape_ids"][0]))


# -------------------------------------------------------------------------------------------------- the designs ---

def designs_of(rows: list[dict]) -> list[dict]:
    """The interiors (rows of `compliance.interiors`) as the reuse search's designs: archive rows as `_archive_designs`
    gives them (kind `archive`), staged rows as `_project_designs` gives a project's design (kind `project`)."""
    from ..archive import studio as ST
    from . import brief as B
    from . import reuse as RU
    out = []
    for r in rows:
        if r.get("left_out"):
            continue
        if "src" in r:
            out.append({"kind": "archive", "id": r["id"], "src": r["src"], "src_sym": r["src_sym"], "owns": [tuple(x) for x in r["owns"]],
                        "entrance_room": r.get("entrance_room"), "outline_key": r.get("outline_key"), "apt_type": r.get("apt_type")})
        else:
            plan, eb = r["plan"], r["brief"]
            own, _fit, _n = B.shape_of(eb)
            if own is None:
                continue
            ents = [d for d in plan.get("doors") or [] if d.get("from") == "entrance"]
            out.append({"kind": "project", "id": r["id"], "src": dict(ST.plain_plan(plan), **RU.placed_lists(plan, "id", 0, 0)),
                        "src_sym": "id", "own_shape_doc": own, "owns": [], "entrance_room": ents[0]["room"] if ents else None,
                        "outline_key": own["outline_key"], "apt_type": r.get("apt_type") or eb.get("apartment_type")})
    return out


def shape_tier(t: dict, d: dict, A) -> list[dict]:
    """The placements of design `d` on target `t` (`reuse.target_of`) of the tier `shape`, exactly as `reuse.search`
    makes them (module docstring): [{sym, plan, entrance}]."""
    from . import reuse as RU
    seen = {}
    for q in RU._allowed_syms(t, d, True):
        pl = RU.place_on(t, d["src"], q, d["entrance_room"])
        key = A.ser(A.relabel(dict(pl["plan"]), True))
        if pl["plan"].get("open") or pl["plan"].get("walls"):
            key += "|" + RU._lists_key(pl["plan"], A)
        fit = RU._fit_of(t, d, q)
        if key in seen:
            if fit == "shape" and seen[key]["fit"] != "shape":
                seen[key].update(fit="shape", sym=q)
            continue
        seen[key] = {"sym": q, "fit": fit, "plan": pl["plan"], "entrance": pl["entrance"]}
    return [x for x in seen.values() if x["fit"] == "shape"]


def plan_placements(briefs: list[dict], designs: list[dict], home, stamp: str, fset: str, zkey: str) -> list[dict]:
    """[{brief index, interior, kind, sym, plan, ckey}] of every catalogue brief and every design of its outline key and
    type, the shape tier only."""
    from ..core import doorwall, drawing_keys, occupancy  # own code since rebuild R3 (stc.core)
    from ..evals.library import LazyArchive
    from . import reuse as RU
    A = drawing_keys
    arch = LazyArchive(home)
    shapes = {}
    by_pair = defaultdict(list)
    for d in designs:
        by_pair[(d["outline_key"], d["apt_type"])].append(d)
    out = []
    for i, e in enumerate(briefs):
        ds = by_pair.get((e["outline_key"], e["type"]))
        if not ds:
            continue
        t = RU.target_of(e["brief"])
        if t["shape"] is None:
            continue
        t["_archive"], t["_shapes"] = arch, shapes
        for d in ds:
            if d["kind"] == "archive" and d["outline_key"] != t["key"]:
                continue
            for x in shape_tier(t, d, A):
                out.append({"brief": i, "interior": d["id"], "kind": d["kind"], "sym": x["sym"], "plan": x["plan"],
                            "ckey": CO.content_key(e["brief"], x["plan"], stamp, fset, zkey)})
    return out


# ------------------------------------------------------------------------------------------------------ building ---

_W = {}


def _winit(fset, home, sys_path):
    CO._winit(fset, home, sys_path)


def _wmeasure(job):
    brief, plan, files, zones = job
    t0 = time.time()
    try:
        return CO.facts_of(brief, plan, files, zones, furniture_set=CO._W["fset"]), None, round(time.time() - t0, 3)
    except Exception as e:   # noqa: BLE001
        return None, f"{type(e).__name__}: {e}"[:300], round(time.time() - t0, 3)


def build_ahead(files: dict | None = None, zones: dict | None = None, home=None, *, shapes=(), stage=None, cache=None,
                furniture_set: str | None = None, procs: int = 1, limit: int | None = None, progress=print, stop_file=None,
                out=None, hashes=None) -> dict:
    """Measure and store the facts of every shape-tier placement of every accepted interior on every arrangement of the
    catalogues `shapes` (module docstring). Resumable (a placement whose content key is stored is found, not measured),
    stoppable (Ctrl-C or `stop_file`). The accepted interiors are judged from the stored facts (`archive_compliance`,
    measuring missing own facts first). Older rows of the store are turned into index rows first (`FactsStore.migrate`).
    Returns {catalogues: [{shapes, briefs, arrangements, apartments}], accepted, placements, distinct, found, measured,
    failed, seconds, ...}; `out`: the list of placements as JSON (interior, kind, sym, arrangements, content key). `hashes`:
    only these interiors (archive and staged ids; as `archive_compliance`)."""
    from . import tools as T
    t0 = time.time()
    home = CO._home(home)
    files = CO._files(files)
    fset = T.furniture_set_in_use(furniture_set)
    cpath = Path(cache) if cache else CO.default_cache(home)
    stamp, zkey = T.tools_stamp(fset)["id"], CO.zones_key(CO.zones_in_force(files, zones))
    st = CO.FactsStore(cpath)
    try:
        mig = st.migrate(progress)
    finally:
        st.close()
    progress(f"ahead: migrated {json.dumps(mig)}")
    comp = CO.archive_compliance(files, zones, home, stage=stage, cache=cpath, furniture_set=fset, build=True, procs=procs,
                                  hashes=hashes)
    acc = {r["id"] for r in comp["interiors"] if r.get("complies")}
    st = CO.FactsStore(cpath)
    rows, _info = CO.interiors(home, stage, st, hashes=hashes)
    st.close()
    designs = [d for d in designs_of(rows) if d["id"] in acc]
    progress(f"ahead: {len(acc)} accepted interiors ({Counter(d['kind'] for d in designs)}); not checked {comp['counts']['not_checked']}")
    cats, briefs, offs = [], [], []
    seen_b = {}
    for sp in shapes:
        bs = catalogue_briefs(sp)
        new = 0
        for e in bs:
            if e["mkey"] in seen_b:
                seen_b[e["mkey"]]["catalogues"].append(str(sp))
                continue
            e["catalogues"] = [str(sp)]
            seen_b[e["mkey"]] = e
            briefs.append(e)
            new += 1
        cats.append({"shapes": str(sp), "briefs": len(bs), "briefs_new": new, "arrangements": sum(len(e["shape_ids"]) for e in bs),
                     "apartments": sum(e["n_apartments"] for e in bs)})
    t1 = time.time()
    pls = plan_placements(briefs, designs, home, stamp, fset, zkey)
    t_place = time.time() - t1
    st = CO.FactsStore(cpath)
    have = st.content_keys(stamp, fset, zkey)
    distinct = {}
    for x in pls:
        distinct.setdefault(x["ckey"], x)
    todo = [x for k, x in distinct.items() if k not in have][:limit]
    progress(f"ahead: {len(briefs)} briefs, {len(pls)} placements ({len(distinct)} distinct plans) in {t_place:.1f} s; "
             f"{len(distinct) - len([k for k in distinct if k not in have])} stored, {len(todo)} to measure ({procs} processes)")
    stop = Path(stop_file) if stop_file else None
    done, failed, secs = 0, [], []
    t2 = time.time()

    def take(x, res):
        nonlocal done
        f, err, s = res
        secs.append(s)
        if err:
            failed.append({"interior": x["interior"], "sym": x["sym"], "brief": briefs[x["brief"]]["shape_ids"][0], "error": err})
        else:
            ck, _new = st.put_content(f)
            if ck != x["ckey"]:
                failed.append({"interior": x["interior"], "sym": x["sym"], "error": f"content key of the measured facts {ck[:12]} is not the placement's {x['ckey'][:12]}"})
        done += 1
        if done % 20 == 0:
            st.commit()
        if done % 100 == 0 or done == len(todo):
            el = time.time() - t2
            progress(f"ahead: {done} of {len(todo)} in {el:.0f} s (about {el / done * (len(todo) - done):.0f} s left)")
    try:
        jobs = [(briefs[x["brief"]]["brief"], x["plan"], files, zones) for x in todo]
        if procs <= 1:
            with CO._inline(fset, home):          # H238: the caller's process keeps its furniture set
                for x, j in zip(todo, jobs):
                    if stop is not None and stop.exists():
                        progress("ahead: stopped by the stop file")
                        break
                    take(x, _wmeasure(j))
        else:
            import multiprocessing as mp
            with mp.get_context("spawn").Pool(procs, initializer=_winit, initargs=(fset, home, list(sys.path))) as pool:
                for x, res in zip(todo, pool.imap(_wmeasure, jobs, chunksize=2)):
                    take(x, res)
                    if stop is not None and stop.exists():
                        progress("ahead: stopped by the stop file")
                        pool.terminate()
                        break
    except KeyboardInterrupt:
        progress("ahead: interrupted; what was measured is stored")
    finally:
        st.commit()
        n_content = st.db.execute("SELECT COUNT(*) FROM content WHERE stamp=? AND fset=? AND zones=?", (stamp, fset, zkey)).fetchone()[0]
        st.close()
    res = {"format": AHEAD_FORMAT, "catalogues": cats, "briefs": len(briefs), "accepted": len(acc),
           "accepted_by_kind": dict(Counter(d["kind"] for d in designs)), "placements": len(pls),
           "placements_by_kind": dict(Counter(x["kind"] for x in pls)), "placements_by_sym": dict(Counter(x["sym"] for x in pls)),
           "distinct": len(distinct), "found": len(distinct) - len([k for k in distinct if k not in have]), "measured": done - len(failed),
           "failed": failed, "seconds_place": round(t_place, 1), "seconds_measure": round(time.time() - t2, 1),
           "seconds_per_measure_median": sorted(secs)[len(secs) // 2] if secs else None, "seconds": round(time.time() - t0, 1),
           "content_rows": n_content, "store_bytes": cpath.stat().st_size, "stamp": stamp, "furniture_set": fset, "zones_key": zkey,
           "cache": str(cpath), "migrated": mig}
    if out is not None:
        doc = dict(res, items=[{"interior": x["interior"], "kind": x["kind"], "sym": x["sym"], "arrangements": briefs[x["brief"]]["shape_ids"],
                                "ckey": x["ckey"]} for x in pls])
        Path(out).write_bytes((json.dumps(doc, ensure_ascii=False, indent=1) + "\n").encode("utf-8"))
    return res
