"""G2: the recorded generated layouts converted, repaired, judged and ranked offline, per N first tries (no GPU, no model).

    python offline_rank.py --results <results.json> --project <a copy of the project> --out <folder>
                           [--variants raw,doors,...] [--pictures best] [--limit 0]

Inputs as `offline_yield.py` (G1): the layout session's result objects and a studio project whose subdivision `--sid`
holds the apartments they were made for. Every result is converted under each variant (`VARIANTS`: which repair
operations, doors lenient or not), judged by the studio's own code exactly as the Apartments step judges a placed plan
(`stc_studio.candidates._wfacts`: measured without furniture and judged by the plan rules; measured with the Furnisher
and judged in full only when the plan rules do not reject it), and ranked (`stc.floorplan.generated_rank`). The variant
`best` takes per try the best of `doors` (no repair), `all` (repair, strict) and `bold` (repair, bold) by the judge's
verdict, the least changed on a tie.

For N = 1, 3, 5, 10 (the first N tries of an apartment in recorded order) it reports per variant: the share of
apartments with a complying layout, the share with at least one layout of the right room count (the hard filter), the
best layout's number of broken lines (mean, max) and which lines remain; the times per try (conversion, repair,
judging, Furnisher) and the GPU's N x 3.4 s. For `--pictures <variant>` it writes, for the best layout of each
apartment at N = 5, the character grid before and after the repair (`<out>/pictures/`).

Writes `<out>/rank.json` and `<out>/rank.md`. With `--live 5,10` it instead simulates the live loop with every time
real (`live`): `<out>/live.md`. Environment as `offline_yield.py` (STC_SCRATCH on a fresh folder for honest Furnisher
times: its result cache is kept there).
"""
from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

GPU_S = 3.4
NS = (1, 3, 5, 10)
ALL = ["spurs", "walls", "access", "wc"]
# name: (lenient doors, repair operations or None, mode)
VARIANTS = {
    "raw": (False, None, "strict"),
    "doors": (True, None, "strict"),
    "doors+spurs": (True, ["spurs"], "strict"),
    "doors+walls": (True, ["walls"], "strict"),
    "doors+spurs+walls": (True, ["spurs", "walls"], "strict"),
    "doors+wc": (True, ["wc"], "strict"),
    "all-access": (True, ["spurs", "walls", "wc"], "strict"),
    "all-spurs": (True, ["walls", "access", "wc"], "strict"),
    "all-walls": (True, ["spurs", "access", "wc"], "strict"),
    "all-wc": (True, ["spurs", "walls", "access"], "strict"),
    "all-doors": (False, ALL, "strict"),
    "all": (True, ALL, "strict"),
    "bold": (True, ALL, "bold"),
}
BEST_OF = ("doors", "all", "bold")          # the variant `best`: per try the best of these, the first on a tie


def judge(brief: dict, plan: dict, files, zones, cache: dict) -> dict:
    """The studio's verdict on one plan: {plan_rules, outcome, complies, failing, why, s_bare, s_full}; one plan is
    measured once (`cache`, keyed by its rooms and doors)."""
    from stc.floorplan import tools as TL
    from stc_studio import candidates as CA
    key = json.dumps([brief.get("id"), plan["legend"], plan["grid"], plan["doors"]], sort_keys=True)
    if key in cache:
        return dict(cache[key], cached=True)
    log = []
    orig = TL.facts_of

    def timed(*a, **kw):
        t = time.perf_counter()
        try:
            return orig(*a, **kw)
        finally:
            log.append((kw.get("furnish", True), time.perf_counter() - t))
    TL.facts_of = timed
    try:
        f, err = CA._wcall((TL.furniture_set_in_use(), CA._wfacts, (brief, plan, files, zones)))
    finally:
        TL.facts_of = orig
    out = {"s_bare": round(sum(s for fu, s in log if not fu), 4), "s_full": round(sum(s for fu, s in log if fu), 4)}
    if f is None:
        out.update(plan_rules="error", outcome="unreadable", complies=False, failing=["unreadable"], why={"unreadable": err})
    else:
        furnished = CA.is_furnished(f)
        v = CA.judge_facts(f, files) if furnished else (CA.plan_verdict(f, files) or {"outcome": "unreadable"})
        out.update(plan_rules="passed" if furnished else "rejected", outcome=v.get("outcome"),
                   complies=v.get("outcome") == "complies",
                   failing=[] if v.get("outcome") == "complies" else CA._failing_keys(v),
                   why={str(x.get("id")): x.get("why") for x in v.get("failed") or []})
    cache[key] = out
    return out


def one(brief: dict, result: dict, spec: tuple, files, zones, lim: dict, cache: dict) -> dict:
    """One try under one variant: conversion (and repair), the hard filter, the verdict, the times."""
    from stc.floorplan import generated as GN
    from stc.floorplan import generated_rank as RK
    lenient, ops, mode = spec
    t = time.perf_counter()
    c = GN.convert(brief, result, repair=ops, lenient_doors=lenient, limits=lim, mode=mode)
    s_conv = time.perf_counter() - t
    rep = c.get("repair") or {}
    e = {"ok": c["ok"], "reason": c["reason"], "s_convert": round(s_conv - rep.get("s", 0.0), 4), "s_repair": rep.get("s"),
         "repair": {k: v["moves"] for k, v in (rep.get("ops") or {}).items()} if rep else None,
         "changed": bool(c["ok"] and c.get("before") is not None and c["before"] != c["plan"]["grid"])}
    if not c["ok"]:
        return e
    plan = c["plan"]
    e["plan"] = plan
    e["before"] = c.get("before")
    e["count_ok"], e["count_why"] = RK.room_count(plan, brief.get("apartment_type"))
    j = judge(brief, plan, files, zones, cache)
    e.update(judge=j)
    e["readable"] = j["outcome"] != "unreadable"
    return e


def pick_best(es: list[dict]) -> dict:
    """The best of one try's entries under `BEST_OF` (filtered first, then by rank), the first on a tie."""
    from stc.floorplan import generated_rank as RK

    def key(k_e):
        k, e = k_e
        if not (e.get("ok") and e.get("readable") and e.get("count_ok")):
            return (1, 0, 0, 0, k)
        j = e["judge"]
        return (0,) + RK.rank_key(j["complies"], j["failing"], j["why"], 0)[:3] + (k,)
    k, e = min(enumerate(es), key=key)
    return dict(e, from_variant=BEST_OF[k], s_repair=sum(x.get("s_repair") or 0 for x in es),
                s_judge_all=sum((x.get("judge") or {}).get("s_bare", 0) for x in es if not (x.get("judge") or {}).get("cached")))


def ranking(entries: dict, order: list, n: int) -> dict:
    """Per apartment: the best of its first `n` tries that pass the hard filter (rank: `generated_rank.rank_key`)."""
    from stc.floorplan import generated_rank as RK
    out = {}
    for apt, idx in order:
        tries = [(i, entries[i]) for i in idx[:n]]
        cands = [(i, e) for i, e in tries if e.get("ok") and e.get("readable") and e.get("count_ok")]
        if not cands:
            out[apt] = None
            continue
        i, e = min(cands, key=lambda ie: RK.rank_key(ie[1]["judge"]["complies"], ie[1]["judge"]["failing"], ie[1]["judge"]["why"], idx.index(ie[0])))
        out[apt] = {"index": i, "complies": e["judge"]["complies"], "broken": RK.broken(e["judge"]["failing"]),
                    "score": RK.score(e["judge"]["failing"], e["judge"]["why"])[0]}
    return out


def n_table(entries: dict, order: list) -> dict:
    out = {}
    na = len(order)
    for n in NS:
        r = ranking(entries, order, n)
        best = [x for x in r.values() if x]
        nb = [len(x["broken"]) for x in best]
        left = Counter(l for x in best for l in x["broken"])
        out[n] = {"apartments": na, "complying": sum(1 for x in best if x["complies"]),
                  "right_count": len(best), "broken_mean": round(statistics.mean(nb), 2) if nb else None,
                  "broken_max": max(nb) if nb else None, "score_mean": round(statistics.mean(x["score"] for x in best), 2) if best else None,
                  "lines_left": dict(left.most_common()), "gpu_s": round(n * GPU_S, 1)}
    return out


def _mean(xs):
    xs = [x for x in xs if x is not None]
    return (round(statistics.mean(xs), 4), len(xs), round(max(xs), 4)) if xs else (None, 0, None)


def times_of(es: list[dict]) -> dict:
    js = [e["judge"] for e in es if e.get("judge") and not e["judge"].get("cached")]
    jb = [e["s_judge_all"] for e in es if "s_judge_all" in e] or [j["s_bare"] for j in js]
    return {"convert": _mean([e.get("s_convert") for e in es]), "repair": _mean([e.get("s_repair") for e in es]),
            "judge_bare": _mean(jb),
            "furnisher": _mean([j["s_full"] for j in js if j.get("plan_rules") == "passed"])}


def run(results: list, project: Path, sid: str, variants: list[str], say=print) -> dict:
    from stc.floorplan import generated_repair as GR
    from stc_studio import candidates as CA
    from stc_studio import jobs as J
    files = CA.files_of(project)
    zones = CA.zones_of()
    lim = GR.limits_of(files)
    briefs = {}
    for d in sorted((project / "subdivisions" / sid / "apartments").iterdir()):
        if (d / "brief.json").is_file():
            b = J._pj().apartment_brief(project, sid, d.name)
            u = (((b.get("extra") or {}).get("source") or {}).get("value") or {}).get("unit_id")
            briefs[u] = (d.name, b)
    by_apt = defaultdict(list)
    for i, r in enumerate(results):
        u = (r.get("identity") or {}).get("unit_id") or r.get("key")
        if u in briefs:
            by_apt[briefs[u][0]].append(i)
    order = sorted(by_apt.items())
    cache: dict = {}
    entries = {v: {} for v in variants}
    need = list(dict.fromkeys([v for v in variants if v != "best"] + (list(BEST_OF) if "best" in variants else [])))
    for v in need:
        entries.setdefault(v, {})
    for i, r in enumerate(results):
        u = (r.get("identity") or {}).get("unit_id") or r.get("key")
        if u not in briefs:
            continue
        apt, brief = briefs[u]
        for v in need:
            entries[v][i] = one(brief, r, VARIANTS[v], files, zones, lim, cache)
        if "best" in variants:
            entries["best"][i] = pick_best([entries[v][i] for v in BEST_OF])
        say(f"{i + 1}/{len(results)} {apt} {r.get('seed')}: " + ", ".join(
            f"{v} {'-' if not e.get('ok') else ('C' if e['judge']['complies'] else len([x for x in e['judge']['failing'] if x != 'not valid']))}"
            for v, e in ((v, entries[v][i]) for v in variants)))
    out = {"variants": {}, "order": order, "lim": lim}
    for v in variants:
        es = entries[v]
        out["variants"][v] = {"spec": VARIANTS.get(v), "n": n_table(es, order), "times_s": times_of(list(es.values())),
                              "converted": sum(1 for e in es.values() if e.get("ok")),
                              "right_count": sum(1 for e in es.values() if e.get("ok") and e.get("readable") and e.get("count_ok")),
                              "plan_rules_passed": sum(1 for e in es.values() if (e.get("judge") or {}).get("plan_rules") == "passed"),
                              "complies": sum(1 for e in es.values() if (e.get("judge") or {}).get("complies")),
                              "reasons": dict(Counter(e["reason"] for e in es.values() if not e.get("ok")).most_common()),
                              "repair_moves": dict(sum((Counter(e.get("repair") or {}) for e in es.values()), Counter())),
                              "changed": sum(1 for e in es.values() if e.get("changed"))}
    return out, entries


def table(out: dict, title: str) -> str:
    V = out["variants"]
    L = [f"# {title}", "", "Per variant, all tries (200 = 20 apartments x 10 seeds):", "",
         "| variant | converted | right room count | plan rules passed | complies | plans changed by repair | repair moves |",
         "|---|---|---|---|---|---|---|"]
    for v, x in V.items():
        L.append(f"| {v} | {x['converted']} | {x['right_count']} | {x['plan_rules_passed']} | {x['complies']} | {x['changed']} | "
                 + ", ".join(f"{k} {n}" for k, n in x["repair_moves"].items()) + " |")
    for n in NS:
        L += ["", f"## First N = {n} tries per apartment (GPU {round(n * GPU_S, 1)} s per apartment)", "",
              "| variant | apartments complying | apartments with right room count | best: broken lines mean | max | score mean | lines left in the best |",
              "|---|---|---|---|---|---|---|"]
        for v, x in V.items():
            t = x["n"][n]
            L.append(f"| {v} | {t['complying']}/{t['apartments']} | {t['right_count']}/{t['apartments']} | {t['broken_mean']} | "
                     f"{t['broken_max']} | {t['score_mean']} | " + ", ".join(f"{k} {c}" for k, c in t["lines_left"].items()) + " |")
    L += ["", "## Times per try (s): mean (count, max)", "", "| variant | convert | repair | judge (plan rules) | Furnisher (plans passing the plan rules) |",
          "|---|---|---|---|---|"]
    for v, x in V.items():
        t = x["times_s"]
        L.append(f"| {v} | " + " | ".join(f"{a[0]} ({a[1]}, {a[2]})" for a in (t["convert"], t["repair"], t["judge_bare"], t["furnisher"])) + " |")
    L += ["", "## Conversion rejections", ""] + [f"- {v}: " + ", ".join(f"{k} {n}" for k, n in x["reasons"].items()) for v, x in V.items()]
    return "\n".join(L) + "\n"


def pictures(entries: dict, out: dict, variant: str, folder: Path, results: list) -> None:
    """For the best layout of each apartment at N = 5 under `variant`: its grid before and after the repair, the legend,
    the broken lines before (the same try without repair, `doors`) and after."""
    from stc.floorplan import generated_rank as RK
    folder.mkdir(parents=True, exist_ok=True)
    r = ranking(entries[variant], out["order"], 5)
    allmd = [f"# Best layout per apartment at N = 5 ({variant}): before and after the repair", ""]
    for apt, idx in out["order"]:
        b = r.get(apt)
        if b is None:
            txt = f"{apt}: no layout of the right room count among the first 5 tries\n"
        else:
            i = b["index"]
            e = entries[variant][i]
            raw = entries.get("doors", {}).get(i) or {}
            res = results[i]
            leg = e["plan"]["legend"]
            before = e.get("before") or (raw.get("plan") or {}).get("grid") or e["plan"]["grid"]
            after = e["plan"]["grid"]
            w = max(len(x) for x in before)
            lines = [f"{apt} ({res.get('type')}), seed {res.get('seed')}, try {idx.index(i) + 1} of 5"
                     + (f", from variant {e.get('from_variant')}" if e.get("from_variant") else ""),
                     "legend after: " + ", ".join(f"{k} {t}" for k, t in leg.items()),
                     "legend before: " + (", ".join(f"{k} {t}" for k, t in raw["plan"]["legend"].items()) if raw.get("plan") else
                                          f"(without repair: {raw.get('reason')})"),
                     "", "before".ljust(w + 4) + "after"]
            lines += [a.ljust(w + 4) + c for a, c in zip(before, after)]
            fb = RK.broken(raw["judge"]["failing"]) if raw.get("judge") else [f"not converted: {raw.get('reason')}"]
            lines += ["", "broken before: " + (", ".join(fb) or "none (complies)" if raw.get("judge") and raw["judge"]["complies"] else ", ".join(fb) or "none"),
                      "broken after: " + (", ".join(b["broken"]) or "none") + (" (complies)" if b["complies"] else "")]
            txt = "\n".join(lines) + "\n"
        (folder / f"{apt}.txt").write_text(txt, encoding="utf-8")
        allmd += ["```", txt.rstrip("\n"), "```", ""]
    (folder / "all.md").write_text("\n".join(allmd), encoding="utf-8")


def live(results: list, project: Path, sid: str, n_max: int = 10, collect: int = 1, say=print) -> dict:
    """The live loop as the Apartments step would run it, timed: per apartment the tries in recorded order; each try
    converted three ways (`BEST_OF`: no repair, repair strict, repair bold), each distinct plan measured without furniture
    and judged by the plan rules; the best of the three by that verdict (hard filter, then `generated_rank.rank_key`)
    is measured with the Furnisher and judged in full only when the plan rules pass it (as `candidates._wfacts`); the
    apartment stops at `collect` complying layouts or at `n_max` tries. No cache between plans: every time is real."""
    from stc.floorplan import generated as GN
    from stc.floorplan import generated_rank as RK
    from stc.floorplan import generated_repair as GR
    from stc.floorplan import tools as TL
    from stc_studio import candidates as CA
    from stc_studio import jobs as J
    files = CA.files_of(project)
    zones = CA.zones_of()
    lim = GR.limits_of(files)
    fset = TL.furniture_set_in_use()
    briefs = {}
    for d in sorted((project / "subdivisions" / sid / "apartments").iterdir()):
        if (d / "brief.json").is_file():
            b = J._pj().apartment_brief(project, sid, d.name)
            briefs[(((b.get("extra") or {}).get("source") or {}).get("value") or {}).get("unit_id")] = (d.name, b)
    by_apt = defaultdict(list)
    for i, r in enumerate(results):
        u = (r.get("identity") or {}).get("unit_id") or r.get("key")
        if u in briefs:
            by_apt[briefs[u][0]].append(i)
    apts = []
    tries = []
    for apt, idx in sorted(by_apt.items()):
        brief = briefs[(results[idx[0]].get("identity") or {}).get("unit_id")][1]
        best, got, steps = None, 0, []
        for n, i in enumerate(idx[:n_max], 1):
            t_conv = t_rep = t_judge = t_furn = 0.0
            seen, cands = set(), []
            for v in BEST_OF:
                lenient, ops, mode = VARIANTS[v]
                t = time.perf_counter()
                c = GN.convert(brief, results[i], repair=ops, lenient_doors=lenient, limits=lim, mode=mode)
                dt = time.perf_counter() - t
                rs = (c.get("repair") or {}).get("s", 0.0)
                t_rep += rs
                t_conv += dt - rs
                if not c["ok"] or not RK.room_count(c["plan"], brief.get("apartment_type"))[0]:
                    continue
                key = json.dumps([c["plan"]["grid"], c["plan"]["legend"]])
                if key in seen:
                    continue
                seen.add(key)
                t = time.perf_counter()
                f = TL.facts_of(brief, c["plan"], files, zones, furniture_set=fset, furnish=False)
                vv = CA.plan_verdict(f, files) or {"outcome": "unreadable"}
                t_judge += time.perf_counter() - t
                if vv.get("outcome") == "unreadable":
                    continue
                fk = CA._failing_keys(vv) if vv.get("outcome") == "rejected" else []
                why = {str(x.get("id")): x.get("why") for x in vv.get("failed") or []}
                cands.append((RK.rank_key(False, fk, why, len(cands)), v, c["plan"], vv.get("outcome") != "rejected", fk, why))
            pick = min(cands, key=lambda x: x[0]) if cands else None
            out = None
            if pick is not None:
                _k, v, plan, passed, fk, why = pick
                complies = False
                if passed:
                    t = time.perf_counter()
                    ff = TL.facts_of(brief, plan, files, zones, furniture_set=fset)
                    vf = CA.judge_facts(ff, files)
                    t_furn = time.perf_counter() - t
                    complies = vf.get("outcome") == "complies"
                    fk = [] if complies else CA._failing_keys(vf)
                    why = {str(x.get("id")): x.get("why") for x in vf.get("failed") or []}
                out = {"variant": v, "complies": complies, "broken": RK.broken(fk), "key": RK.rank_key(complies, fk, why, n)}
                if best is None or out["key"] < best["key"]:
                    best = dict(out, try_=n, seed=str(results[i].get("seed")))
                got += complies
            tries.append({"apartment": apt, "try": n, "convert": t_conv, "repair": t_rep, "judge": t_judge, "furnisher": t_furn if pick and pick[3] else None})
            steps.append(n)
            if got >= collect:
                break
        a = {"apartment": apt, "type": results[idx[0]].get("type"), "tries": len(steps), "complies": got > 0,
             "shown": None if best is None else {k: best[k] for k in ("variant", "complies", "broken", "try_", "seed")},
             "cpu_s": round(sum(t["convert"] + t["repair"] + t["judge"] + (t["furnisher"] or 0) for t in tries if t["apartment"] == apt), 3),
             "gpu_s": round(len(steps) * GPU_S, 1)}
        apts.append(a)
        say(f"live {apt}: {a['tries']} tries, complies {a['complies']}, shown {a['shown'] and a['shown']['broken']}, cpu {a['cpu_s']} s")
    furn = [t["furnisher"] for t in tries if t["furnisher"] is not None]
    return {"n_max": n_max, "collect": collect, "apartments": apts,
            "per_try_s": {k: _mean([t[k] for t in tries]) for k in ("convert", "repair", "judge")} | {"furnisher": _mean(furn)},
            "furnisher_median_s": round(statistics.median(furn), 3) if furn else None,
            "furnisher_first_s": round(furn[0], 3) if furn else None,
            "complying": sum(1 for a in apts if a["complies"]), "shown": sum(1 for a in apts if a["shown"]),
            "gpu_s_total": round(sum(a["gpu_s"] for a in apts), 1), "cpu_s_total": round(sum(a["cpu_s"] for a in apts), 1),
            "tries_total": sum(a["tries"] for a in apts)}


def live_table(L: dict) -> str:
    out = [f"# Live loop, timed: at most {L['n_max']} tries per apartment, stop at {L['collect']} complying", "",
           f"- apartments complying: {L['complying']}/{len(L['apartments'])}; with a layout to show (right room count): {L['shown']}/{len(L['apartments'])}",
           f"- tries: {L['tries_total']}; GPU at {GPU_S} s a try: {L['gpu_s_total']} s; CPU (convert, repair, judge, Furnisher): {L['cpu_s_total']} s",
           "- per try (s, mean (count, max)): " + "; ".join(f"{k} {v[0]} ({v[1]}, {v[2]})" for k, v in L["per_try_s"].items()),
           f"- Furnisher median {L['furnisher_median_s']} s, its first call {L['furnisher_first_s']} s (loads the Furnisher)", "",
           "| apartment | type | tries | complies | shown: try, variant, broken lines | GPU s | CPU s |", "|---|---|---|---|---|---|---|"]
    for a in L["apartments"]:
        sh = a["shown"]
        out.append(f"| {a['apartment']} | {a['type']} | {a['tries']} | {'yes' if a['complies'] else 'no'} | "
                   + (f"{sh['try_']}, {sh['variant']}, {', '.join(sh['broken']) or 'none'}" if sh else "nothing of the right room count")
                   + f" | {a['gpu_s']} | {a['cpu_s']} |")
    return "\n".join(out) + "\n"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--results", required=True)
    ap.add_argument("--project", required=True)
    ap.add_argument("--sid", default="S1")
    ap.add_argument("--out", required=True)
    ap.add_argument("--variants", default=",".join(list(VARIANTS) + ["best"]))
    ap.add_argument("--pictures", default="best")
    ap.add_argument("--title", default="Generated layouts: repair and ranking under the studio's criteria")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--live", default="", help="only the timed live loop for these numbers of tries (e.g. 5,10)")
    a = ap.parse_args(argv)
    res = json.loads(Path(a.results).read_text(encoding="utf-8"))
    results = res["results"] if isinstance(res, dict) else res
    if a.limit:
        results = results[:a.limit]
    variants = [v for v in a.variants.split(",") if v]
    outdir = Path(a.out)
    outdir.mkdir(parents=True, exist_ok=True)
    if a.live:
        txt = []
        for n in [int(x) for x in a.live.split(",")]:
            L = live(results, Path(a.project), a.sid, n_max=n)
            (outdir / f"live_{n}.json").write_text(json.dumps(L, indent=1, default=str), encoding="utf-8")
            txt.append(live_table(L))
        (outdir / "live.md").write_text("\n".join(txt), encoding="utf-8")
        sys.stdout.write("\n".join(txt))
        return 0
    t = time.time()
    out, entries = run(results, Path(a.project), a.sid, variants)
    out["made"] = {"results": str(a.results), "project": str(a.project), "sid": a.sid, "seconds": round(time.time() - t, 1),
                   "time": time.strftime("%Y-%m-%d %H:%M:%S")}
    if a.pictures and a.pictures in entries:
        pictures(entries, out, a.pictures, outdir / "pictures", results)
    slim = {v: {str(i): {k: x for k, x in e.items() if k not in ("plan", "before")} for i, e in es.items()} for v, es in entries.items()}
    (outdir / "rank.json").write_text(json.dumps(dict(out, entries=slim), indent=1, default=str), encoding="utf-8")
    (outdir / "rank.md").write_text(table(out, a.title), encoding="utf-8")
    sys.stdout.write(table(out, a.title))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
