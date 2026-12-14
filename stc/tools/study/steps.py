"""The steps after the catalogue (H223): compliance, screen, list, compare, fit. See shape_study.py and README.md."""
from __future__ import annotations

import hashlib
import json
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

import catalogue as C

SET = "furnisher-8130eaf"
TYPES = C.TYPES


def dump(p: Path, obj, indent=1) -> None:
    import os
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(p.name + ".tmp")
    tmp.write_bytes((json.dumps(obj, indent=indent, ensure_ascii=False) + "\n").encode("utf-8"))
    os.replace(tmp, p)


def _files():
    from stc.floorplan import designfiles as DF
    return DF.load(DF.master_dir())


def _set_process():
    """A pool worker's initializer only (`_sinit`, `fit._init` in a pool): the worker is a process of its own (H238)."""
    from stc.evals.measures import furnsets as FS
    FS.set_process(SET)


def _in_set(fn):
    """A step runs under SET as a context (`FS.use`), so the calling process (the tool's, or a test's) keeps its
    furniture set when the step ends or raises (H238)."""
    import functools

    @functools.wraps(fn)
    def run(*args, **kw):
        from stc.evals.measures import furnsets as FS
        with FS.use(SET):
            return fn(*args, **kw)
    return run


def stages_of(a) -> list[Path]:
    if a.stage:
        return [Path(s).resolve() for s in a.stage]
    root = Path(a.home) / "scratch" / "archive_refill"
    return [root / "designed", root / "cured"]


def facts_path(a, out: Path) -> Path:
    return Path(a.facts).resolve() if a.facts else out / "facts.sqlite"


def ruleset_id(files) -> str:
    from stc.floorplan import tools as T
    return T.effective_ruleset(files, furniture_set=SET)["ruleset"]


# ------------------------------------------------------------------------------------------------- compliance ---

@_in_set
def step_compliance(a, out: Path, log) -> None:
    """The accepted interiors: every interior of the archive and the stage folders judged under the master's files from
    the facts (`archive_compliance`); facts missing under the tools in force are measured first (`build_facts`)."""
    from stc.floorplan import compliance as CO
    files = _files()
    st = stages_of(a)
    fp = facts_path(a, out)
    built = CO.build_facts(files, home=a.home, stage=st, cache=fp, furniture_set=SET, procs=a.procs, progress=lambda s: log(out, "  " + s))
    if built["failed"]:
        log(out, f"compliance: {len(built['failed'])} interiors could not be measured; first: {built['failed'][0]}")
    comp = CO.archive_compliance(files, home=a.home, stage=st, cache=fp, furniture_set=SET)
    acc = [{k: r.get(k) for k in ("id", "original", "source", "folder", "shape_id", "variant_id", "outline_id", "outline_key", "apt_type")}
           for r in comp["interiors"] if r.get("complies")]
    doc = {"what": "the accepted interiors: complying under the master's files (archive_compliance), archive and stage", "ruleset": comp["ruleset"],
           "furniture_set": comp["furniture_set"], "stamp": comp["stamp"], "zones_key": comp["zones_key"], "archive_state": comp["archive_state"],
           "stages": {str(s): CO.stage_state(s) for s in st}, "facts": str(fp), "built": {k: v for k, v in built.items() if k != "failed"},
           "build_failed": built["failed"], "counts": comp["counts"], "not_checked": [r["id"] for r in comp["interiors"] if r["outcome"] == "not_checked"],
           "accepted": acc}
    dump(out / "compliance.json", doc)
    log(out, f"compliance: {len(acc)} accepted of {comp['counts']['interiors']} ({json.dumps(comp['counts']['by_source'])}); "
             f"not checked {comp['counts']['not_checked']}")


# ------------------------------------------------------------------------------------------------------ screen ---

def load_docs(out: Path) -> dict:
    """{shape id: the derived shape record} over every setup."""
    docs = {}
    for p in sorted((out / "setups").glob("*.json")):
        for s in C.jf(p)["shapes"]:
            docs.setdefault(s["shape_id"], s)
    return docs


_SW = {}


def _sinit(sys_path):
    for p in reversed(sys_path):
        if p not in sys.path:
            sys.path.insert(0, p)
    _set_process()
    _SW["files"] = _files()


def hard_of(r) -> bool:
    sl = r.get("slack") or {}
    fs, ar = sl.get("facade_spare_squares"), sl.get("area_spare_m2")
    return (fs is not None and fs <= 0) or (ar is not None and ar < 0)


def _screen_one(rec):
    from stc.archive import screen as S
    from stc.floorplan import compliance as CO
    t0 = time.time()
    row = {"shape_id": rec["shape_id"], "type": rec["type"]}
    try:
        b = CO.brief_of_record(rec)
        r = S.screen(b, _SW["files"], furniture_set=SET)
        row.update({k: r.get(k) for k in ("verdict", "argument", "proof", "margin", "slack", "ruleset", "furniture_set")},
                   hard=r["verdict"] != "impossible" and hard_of(r))
    except Exception as e:  # noqa: BLE001
        row.update(verdict="error", error=f"{type(e).__name__}: {e}"[:400])
    row["seconds"] = round(time.time() - t0, 3)
    return row


@_in_set
def step_screen(a, out: Path, log) -> None:
    """The screen on every arrangement (brief of its derived record, `compliance.brief_of_record`; master's files), cached
    per (shape id, rule set) in screen_cache.jsonl; then the impossible set (screen, plus the hand proofs of the unfit
    list by variant id when the list's rule set is the files') and the divisions it discards (discard.json)."""
    from stc.floorplan import compliance as CO
    files = _files()
    rs = ruleset_id(files)
    shapes = C.jf(out / "shapes.json")["shapes"]
    docs = load_docs(out)
    cache_p = out.parent / "screen_cache.jsonl" if a.screen_cache is None else Path(a.screen_cache)
    cache = {}
    if cache_p.is_file():
        for ln in cache_p.read_text(encoding="utf-8").splitlines():
            if ln.strip():
                r = json.loads(ln)
                if r.get("ruleset") == rs and r.get("verdict") != "error":
                    cache[r["shape_id"]] = r
    todo = [docs[s["shape_id"]] for s in shapes if s["shape_id"] not in cache]
    log(out, f"screen: {len(shapes)} arrangements, {len(shapes) - len(todo)} cached, {len(todo)} to screen ({a.procs} processes; rule set {rs[:40]})")
    t0 = time.time()
    if todo:
        with open(cache_p, "a", encoding="utf-8", newline="\n") as fh:
            if a.procs <= 1:
                _SW["files"] = files
                res = map(_screen_one, todo)
                pool = None
            else:
                import multiprocessing as mp
                pool = mp.get_context("spawn").Pool(a.procs, initializer=_sinit, initargs=(list(sys.path),))
                res = pool.imap_unordered(_screen_one, todo, chunksize=8)
            for i, r in enumerate(res, 1):
                if r["verdict"] != "error" and r.get("ruleset") != rs:
                    r["verdict"], r["error"] = "error", f"screened under {r.get('ruleset')}, not {rs}"
                fh.write(json.dumps(r, ensure_ascii=False) + "\n")
                cache[r["shape_id"]] = r
                if i % 500 == 0:
                    fh.flush()
                    log(out, f"  screen {i} of {len(todo)} in {time.time() - t0:.0f} s")
            if pool is not None:
                pool.close()
                pool.join()
    rows = {s["shape_id"]: cache[s["shape_id"]] for s in shapes}
    errs = [r for r in rows.values() if r["verdict"] == "error"]
    if errs:
        raise C.StudyError(f"screen: {len(errs)} arrangements with an error; first {errs[0]['shape_id'][:12]}: {errs[0].get('error')}")
    # the hand proofs of the unfit list (rows whose proof is not the screen), by variant id, only under the list's rule set
    unfit = CO.load_unfit(a.unfit, SET)
    hand_v, hand_rows = set(), []
    if unfit and unfit.get("ruleset") == rs and (unfit.get("furniture_set") or "pinned") == SET:
        for r in unfit.get("impossible") or []:
            if not str(r.get("proof") or "").startswith("screen"):
                hand_v |= set(r.get("variant_ids") or [])
                hand_rows.append({"slug": r.get("slug"), "proof": r.get("proof"), "variant_ids": r.get("variant_ids"), "shape_ids": r.get("shape_ids")})
    imp_screen = {s for s, r in rows.items() if r["verdict"] == "impossible"}
    hand_s = {sid for r in hand_rows for sid in r.get("shape_ids") or []}
    if getattr(a, "hand_by", "variant_id") == "shape_id":     # H216's reading: the row's own shape ids only
        imp_hand = (hand_s & set(rows)) - imp_screen
    else:                                                     # H209: a proof by hand holds for the variant (sv1)
        imp_hand = {s["shape_id"] for s in shapes if s["variant_id"] in hand_v} - imp_screen
    imp = imp_screen | imp_hand
    runs = [C.jf(p) for p in sorted((out / "setups").glob("*.json"))]
    disc = discard(runs, imp)
    # the same with the hand proof by its shape ids only (H216's reading), to show what reading by variant id changes
    disc_s = discard(runs, imp_screen | (hand_s & set(rows)))
    srow = []
    for s in shapes:
        r = rows[s["shape_id"]]
        srow.append({"shape_id": s["shape_id"], "variant_id": s["variant_id"], "outline_key": s["outline_key"], "type": s["type"],
                     "n_apartments": s["n_apartments"], "verdict": "impossible" if s["shape_id"] in imp else r["verdict"],
                     "by": "screen" if s["shape_id"] in imp_screen else ("hand" if s["shape_id"] in imp_hand else None),
                     "argument": r.get("argument"), "hard": bool(r.get("hard")) and s["shape_id"] not in imp, "proof": r.get("proof"),
                     "slack": r.get("slack")})
    cnt = Counter((x["verdict"] if x["verdict"] == "impossible" else ("hard" if x["hard"] else "neither")) for x in srow)
    doc = {"hand_by": getattr(a, "hand_by", "variant_id"), "what": "the screen on every arrangement (stc.archive.screen.screen on compliance.brief_of_record of its derived record, the master's files)",
           "ruleset": rs, "furniture_set": SET, "counts": dict(cnt), "impossible_by_screen": len(imp_screen),
           "impossible_by_argument": dict(Counter(rows[s]["argument"] for s in imp_screen)), "impossible_by_hand": len(imp_hand),
           "hand_rows": hand_rows, "shapes": srow}
    dump(out / "screen.json", doc)
    dump(out / "discard.json", dict(disc, impossible_shape_ids=sorted(imp),
                                    by_hand_shape_ids_only={k: disc_s[k] for k in ("discarded", "apartments_remaining", "per_depth")}))
    log(out, f"screen: {dict(cnt)} (screen {len(imp_screen)}: {doc['impossible_by_argument']}; hand {len(imp_hand)}); "
             f"divisions discarded {disc['discarded']} of {disc['divisions']}, per depth "
             + ", ".join(f"{d}: {v['discarded']}/{v['divisions']}" for d, v in disc["per_depth"].items())
             + f"; apartments remaining {disc['apartments_remaining']} (hand proof by its shape ids only: discarded {disc_s['discarded']})")


def discard(runs: list[dict], imp: set) -> dict:
    """The divisions with a proven-impossible arrangement, per depth and per setup; per shape id [apartments on all
    divisions, on the remaining] (tools/refill/kept_floors.py's `shapes`)."""
    n = Counter()
    pdep = defaultdict(Counter)
    pset = defaultdict(Counter)
    shapes = defaultdict(lambda: [0, 0])
    for setup, depth, _k, vs in C.divisions(runs):
        bad = any(v in imp for v in vs)
        for c in (n, pdep[str(depth)], pset[setup]):
            c["divisions"] += 1
            c["discarded"] += bad
            c["apartments"] += len(vs)
            c["apartments_remaining"] += 0 if bad else len(vs)
        for v in vs:
            shapes[v][0] += 1
            if not bad:
                shapes[v][1] += 1
    key = lambda d: float(d)
    return {"divisions": n["divisions"], "discarded": n["discarded"], "apartments": n["apartments"], "apartments_remaining": n["apartments_remaining"],
            "per_depth": {d: dict(pdep[d]) for d in sorted(pdep, key=key)}, "per_setup": {s: dict(pset[s]) for s in sorted(pset)},
            "shapes": {k: shapes[k] for k in sorted(shapes)}}


# -------------------------------------------------------------------------------------------------------- list ---

def cut80(pc: dict, rank_of: dict, share: float = 0.8) -> list[str]:
    """tools/refill/kept_floors.py cut80 (the same rule; ties by the rank in the list given, then the pair key)."""
    tot = sum(v[1] for v in pc.values())
    order = sorted((k for k, v in pc.items() if v[1] > 0), key=lambda k: (-pc[k][1], rank_of.get(k, 10 ** 9), k))
    out, cum = [], 0
    for k in order:
        cum += pc[k][1]
        out.append(k)
        if cum >= share * tot:
            break
    return out


def accepted_by(out: Path) -> tuple[dict, dict]:
    """({(outline key, type): [interior ids]}, {variant id: [interior ids]}) of the accepted interiors."""
    cp = out / "compliance.json"
    if not cp.is_file():
        return {}, {}
    bp, bv = defaultdict(list), defaultdict(list)
    for r in C.jf(cp)["accepted"]:
        bp[(r["outline_key"], r["apt_type"])].append(r["id"])
        bv[r["variant_id"]].append(r["id"])
    return dict(bp), dict(bv)


def step_list(a, out: Path, log) -> None:
    """The pairs that cover 80 % of the apartments on the remaining divisions, each with the arrangement it is designed on
    (`stc.archive.refill.chosen_variant`), its screen verdict and its accepted interiors (to_design.json)."""
    from stc.archive import refill as RF
    shapes = C.jf(out / "shapes.json")["shapes"]
    disc = C.jf(out / "discard.json")
    scr = {r["shape_id"]: r for r in C.jf(out / "screen.json")["shapes"]}
    imp = set(disc["impossible_shape_ids"])
    kept = disc["shapes"]
    pc = defaultdict(lambda: [0, 0])
    for s in shapes:
        c = kept.get(s["shape_id"])
        if c:
            k = f"{s['outline_key']}|{s['type']}"
            pc[k][0] += c[0]
            pc[k][1] += c[1]
    pc = dict(pc)
    present = C.jf(a.present_list) if a.present_list else None
    rank_of = {p["pair"]: int(p["rank"]) for p in (present or {}).get("pairs") or []}
    top = cut80(pc, rank_of)
    by_pair = RF.variants_by_pair(shapes)
    vid = {s["shape_id"]: s["variant_id"] for s in shapes}
    acc_p, acc_v = accepted_by(out)
    tot = sum(v[1] for v in pc.values())
    rows, cum = [], 0
    for i, q in enumerate(top, 1):
        ok, t = q.rsplit("|", 1)
        v = RF.chosen_variant({"pair": q, "outline_key": ok, "type": t}, by_pair, kept, imp)
        if v["shape_id"] in imp:
            raise C.StudyError(f"{q}: the arrangement chosen to design on is proven impossible")
        cum += pc[q][1]
        sr = scr[v["shape_id"]]
        rows.append({"order": i, "pair": q, "rank_in_list_given": rank_of.get(q), "outline_key": ok, "type": t, "occurrences": pc[q][0],
                     "occurrences_kept": pc[q][1], "share_cum_kept": round(cum / tot, 4), "in_80": True,
                     "variant": v["shape_id"], "variant_id": vid[v["shape_id"]], "variant_apartments_kept": v.get("n_apartments_kept"),
                     "variant_share": v["share"], "n_variants": v["n_variants"], "screen": sr["verdict"], "hard": sr["hard"],
                     "accepted_on_pair": len(acc_p.get((ok, t), [])), "accepted_on_variant": len(acc_v.get(vid[v["shape_id"]], [])),
                     "missing_for_2": max(0, 2 - len(acc_v.get(vid[v["shape_id"]], [])))})
    doc = {"what": "the outline-and-type pairs that cover 80 % of the apartments on the divisions that remain (IN53, IN55), most frequent there first, "
                   "with the arrangement each is designed on (the most frequent on the remaining divisions, never a proven-impossible one)",
           "remaining": {k: disc[k] for k in ("divisions", "discarded", "apartments", "apartments_remaining")}, "pairs_80": len(top),
           "interiors_missing_for_2_on_variant": sum(r["missing_for_2"] for r in rows), "pairs": rows}
    if present:
        old_in = {p["pair"] for p in present["pairs"] if p.get("in_80") and not p.get("left_out")}
        doc["against_list_given"] = {"list": str(a.present_list), "in_80_there": len(old_in), "here": len(top), "same": len(old_in & set(top)),
                                     "only_here": sorted(set(top) - old_in), "only_there": sorted(old_in - set(top))}
    dump(out / "to_design.json", doc)
    log(out, f"list: {len(top)} pairs cover 80 % of {tot} apartments on the remaining divisions; "
             + (f"against the list given: same {doc['against_list_given']['same']}, only here {len(doc['against_list_given']['only_here'])}, "
                f"only there {len(doc['against_list_given']['only_there'])}" if present else "no list given"))


# ----------------------------------------------------------------------------------------------------- compare ---

def _catalogue_of(folder: Path) -> dict:
    """shapes, per-depth counts and (if there) the list and the discard of an output folder of this tool or of H174."""
    folder = Path(folder)
    shapes = C.jf(folder / "shapes.json")["shapes"]
    summ = C.jf(folder / "summary.json")
    lst = C.jf(folder / "to_design.json") if (folder / "to_design.json").is_file() else None
    disc = C.jf(folder / "discard.json") if (folder / "discard.json").is_file() else None
    return {"shapes": shapes, "summary": summ, "list": lst, "discard": disc}


def _per_depth(cat) -> dict:
    out = {}
    for r in cat["summary"]["per_building_depth"]:
        d = out.setdefault(str(r["depth"]), Counter())
        d["divisions"] += r["subdivisions"]
        d["apartments"] += r["apartments"]
    per_sh = defaultdict(set)
    for s in cat["shapes"]:
        for dp in s["depths"]:
            per_sh[str(dp)].add(s["shape_id"])
    for d in out:
        out[d]["arrangements"] = len(per_sh[d])
        out[d]["variants"] = len({s.get("variant_id") for s in cat["shapes"] if str(d) in map(str, s["depths"])} - {None})
    if cat["discard"]:
        for d, v in cat["discard"]["per_depth"].items():
            out.setdefault(d, Counter())["discarded"] = v["discarded"]
            out[d]["apartments_remaining"] = v["apartments_remaining"]
    return {d: dict(v) for d, v in sorted(out.items(), key=lambda kv: float(kv[0]))}


def step_compare(a, out: Path, log) -> None:
    if not a.earlier:
        log(out, "compare: no --earlier given, skipped")
        return
    new, old = _catalogue_of(out), _catalogue_of(a.earlier)
    pn, po = Counter(), Counter()
    for s in new["shapes"]:
        pn[f"{s['outline_key']}|{s['type']}"] += s["n_apartments"]
    for s in old["shapes"]:
        po[f"{s['outline_key']}|{s['type']}"] += s["n_apartments"]
    sn, so = {s["shape_id"]: s for s in new["shapes"]}, {s["shape_id"]: s for s in old["shapes"]}
    vn = Counter()
    for s in new["shapes"]:
        vn[s["variant_id"]] += s["n_apartments"]
    vo = Counter()
    if all("variant_id" in s for s in old["shapes"]):
        for s in old["shapes"]:
            vo[s["variant_id"]] += s["n_apartments"]

    def three(nw, ol, unit):
        gone = set(ol) - set(nw)
        stay = set(ol) & set(nw)
        new_ = set(nw) - set(ol)
        return {"unit": unit, "disappear": {"n": len(gone), "apartments_before": sum(ol[k] for k in gone)},
                "stay": {"n": len(stay), "apartments_before": sum(ol[k] for k in stay), "apartments_now": sum(nw[k] for k in stay)},
                "new": {"n": len(new_), "apartments_now": sum(nw[k] for k in new_)},
                "new_most_frequent": [{"key": k, "apartments": nw[k]} for k in sorted(new_, key=lambda k: -nw[k])[:30]]}
    doc = {"earlier": str(a.earlier), "per_depth": {"now": _per_depth(new), "earlier": _per_depth(old)},
           "totals": {"now": new["summary"]["totals"], "earlier": old["summary"]["totals"]},
           "pairs": three(pn, po, "outline and type"), "arrangements": three({k: v["n_apartments"] for k, v in sn.items()},
                                                                              {k: v["n_apartments"] for k, v in so.items()}, "shape id (sh1)")}
    if vo:
        doc["variants"] = three(vn, vo, "variant id (sv1)")
    if new["list"]:
        rows = new["list"]["pairs"]
        old_in = {r["pair"] for r in (old["list"] or {}).get("pairs") or []} if old["list"] else set(po)
        doc["list"] = {"pairs": len(rows), "with_accepted_on_variant": sum(1 for r in rows if r["accepted_on_variant"]),
                       "with_accepted_on_pair": sum(1 for r in rows if r["accepted_on_pair"]),
                       "interiors_missing_for_2": sum(r["missing_for_2"] for r in rows),
                       "pairs_new_to_the_earlier_catalogue": sum(1 for r in rows if r["pair"] not in po),
                       "pairs_not_in_the_earlier_list": sum(1 for r in rows if r["pair"] not in old_in) if old["list"] else None,
                       "missing_on_pairs_new_to_the_earlier_catalogue": sum(r["missing_for_2"] for r in rows if r["pair"] not in po)}
    dump(out / "compare.json", doc)
    log(out, f"compare: pairs disappear {doc['pairs']['disappear']['n']}, stay {doc['pairs']['stay']['n']}, new {doc['pairs']['new']['n']} "
             f"({doc['pairs']['new']['apartments_now']} apartments)" + (f"; list {json.dumps(doc['list'])}" if "list" in doc else ""))


# --------------------------------------------------------------------------------------------------------- fit ---

def step_fit(a, out: Path, log) -> None:
    import fit
    fit.step_fit(a, out, log)
