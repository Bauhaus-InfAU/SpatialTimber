"""G1: the layout generator's recorded results judged by the studio's own criteria, offline (no GPU, no model).

    python offline_yield.py --results <results.json> --project <a copy of the project> --out <folder> [--procs 1]

`results.json`: the layout session's result objects (apps/layout/INTERFACE.md; `results` [{key, type, seed, verdict,
rooms, labels64, grid.world_to_model, identity}]). `--project`: a studio project folder (a copy: nothing is written
there, but the studio's readers are pointed at it) whose subdivision `--sid` (default S1) holds the apartments the
results were generated for; each result is matched to the apartment whose brief names its unit
(`extra.source.value.unit_id` == `identity.unit_id`).

Every result goes through every stage, whatever an earlier stage said, so the numbers of each stage are complete:

1. the engine's verdict (recorded in the result; 2026-12-12: not a reason to reject; reported as a split);
2. conversion (`stc.floorplan.generated.convert`): a plan in the brief's frame, or a rejection with a code; a
   `doors_unreachable` rejection is confirmed by the plan rules on the partial plan (entrance and the doors found);
3. the plan rules and the ticked criteria without furniture, then 4. the Furnisher and the full judgement: both by the
   studio's own code, `stc_studio.candidates._wfacts` (measured without furniture, judged by the plan rules, measured
   in full only when they do not reject), `plan_verdict`, `judge_facts`, `_failing_keys`, exactly as the Apartments step
   judges a placed plan; `tools.facts_of` is only wrapped to time its two calls apart.

Writes `<out>/yield.json` (every sample, the summary), `<out>/yield.md` (the tables) and `<out>/plans/` (each converted
plan). Run with the studio's environment (PYTHONPATH: stc/src and apps/studio/server/src; STC_SCRATCH on a scratch
folder: the Furnisher's result cache is written there).
"""
from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

VERDICTS = ("EXACT_VALID", "COUNT_FALLBACK", "INVALID")
STAGES = ("converted", "plan_rules", "complies")


def _timed_facts():
    """Wrap `tools.facts_of` so each call's time is kept by its `furnish` flag (the studio's code is called unchanged)."""
    from stc.floorplan import tools as TL
    orig = TL.facts_of
    log: list = []

    def facts_of(*a, **kw):
        t = time.perf_counter()
        try:
            return orig(*a, **kw)
        finally:
            log.append((kw.get("furnish", True), time.perf_counter() - t))
    TL.facts_of = facts_of
    return log


def furnish_probe(brief: dict, plan: dict, files, zones) -> float:
    """Timing only (`--furnish-all`): the full measurement with the Furnisher (`tools.facts_of`) of a plan the plan rules
    rejected, which the studio never measures so; its result is not used for any verdict."""
    from stc.floorplan import tools as TL
    t = time.perf_counter()
    TL.facts_of(brief, plan, files, zones, furniture_set=TL.furniture_set_in_use())
    return round(time.perf_counter() - t, 3)


def judge_plan(brief: dict, plan: dict, files, zones, log: list) -> dict:
    """The studio's verdict on one placed plan: {plan_rules: passed / rejected / error, outcome, failing, s_bare, s_full}."""
    from stc.floorplan import tools as TL
    from stc_studio import candidates as CA
    log.clear()
    t = time.perf_counter()
    f, err = CA._wcall((TL.furniture_set_in_use(), CA._wfacts, (brief, plan, files, zones)))
    total = time.perf_counter() - t
    bare = sum(s for fu, s in log if not fu)
    full = sum(s for fu, s in log if fu)
    out = {"s_bare": round(bare, 3), "s_full": round(full, 3), "s_total": round(total, 3)}
    if f is None:
        return dict(out, plan_rules="error", outcome="error", failing=[err or "not measured"])
    if not CA.is_furnished(f):
        v = CA.plan_verdict(f, files) or {"outcome": "unreadable"}
        return dict(out, plan_rules="rejected", outcome=v.get("outcome"), failing=CA._failing_keys(v))
    t = time.perf_counter()
    v = CA.judge_facts(f, files)
    out["s_judge"] = round(time.perf_counter() - t, 3)
    return dict(out, plan_rules="passed", outcome=v.get("outcome"),
                failing=[] if v.get("outcome") == "complies" else CA._failing_keys(v))


def run(results: list, project: Path, sid: str, outdir: Path, say=print, furnish_all: bool = False) -> dict:
    from stc.floorplan import generated as GN
    from stc_studio import candidates as CA
    from stc_studio import jobs as J
    log = _timed_facts()
    files = CA.files_of(project)
    zones = CA.zones_of()
    briefs = {}
    for d in sorted((project / "subdivisions" / sid / "apartments").iterdir()):
        if (d / "brief.json").is_file():
            b = J._pj().apartment_brief(project, sid, d.name)
            u = (((b.get("extra") or {}).get("source") or {}).get("value") or {}).get("unit_id")
            briefs[u] = (d.name, b)
    (outdir / "plans").mkdir(parents=True, exist_ok=True)
    rows = []
    for k, r in enumerate(results):
        unit = (r.get("identity") or {}).get("unit_id") or r.get("key")
        v = r.get("verdict") or {}
        row = {"unit": unit, "type": r.get("type"), "seed": str(r.get("seed")),
               "engine": {"classification": v.get("classification"), "functional": v.get("functional"),
                          "accessibility": v.get("accessibility"), "geometry": v.get("geometry"),
                          "failure_codes": v.get("failure_codes") or []},
               "engine_s": (r.get("timing") or {}).get("evaluate_s")}
        if unit not in briefs:
            row.update(apartment=None, convert={"ok": False, "reason": "no_brief", "detail": f"no apartment of {sid} has unit {unit}"})
            rows.append(row)
            continue
        apt, brief = briefs[unit]
        row["apartment"] = apt
        t = time.perf_counter()
        c = GN.convert(brief, r)
        row["convert"] = {"ok": c["ok"], "reason": c["reason"], "detail": c["detail"], "rules": c["rules"],
                          "s": round(time.perf_counter() - t, 4)}
        if c["ok"]:
            (outdir / "plans" / f"{apt}_{unit}_{row['seed']}.json").write_text(json.dumps(c["plan"], indent=1), encoding="utf-8")
            row["judge"] = judge_plan(brief, c["plan"], files, zones, log)
            if furnish_all and row["judge"]["plan_rules"] != "passed":
                row["judge"]["s_furnish_probe"] = furnish_probe(brief, c["plan"], files, zones)
        elif c.get("partial"):
            j = judge_plan(brief, c["partial"], files, zones, log)
            row["confirm"] = {"plan_rules": j["plan_rules"], "failing": j["failing"],
                              "reach_failed": "reach-through-circulation" in j["failing"], "s": j["s_total"]}
        row["complies"] = bool(row.get("judge", {}).get("outcome") == "complies")
        rows.append(row)
        say(f"{k + 1}/{len(results)} {apt} {unit} {row['seed']} {v.get('classification')}: "
            + (f"convert {c['reason']}" if not c["ok"] else f"plan rules {row['judge']['plan_rules']}, {row['judge']['outcome']} "
               f"{','.join(row['judge']['failing'][:4])}"))
    return {"rows": rows, "summary": summarise(rows)}


def _stage(row: dict) -> dict:
    conv = bool(row.get("convert", {}).get("ok"))
    pr = conv and row.get("judge", {}).get("plan_rules") == "passed"
    return {"converted": conv, "plan_rules": pr, "complies": pr and row.get("complies", False)}


def _times(xs: list) -> dict:
    xs = [x for x in xs if x is not None]
    if not xs:
        return {"n": 0}
    xs = sorted(xs)
    return {"n": len(xs), "mean": round(statistics.mean(xs), 3), "median": round(statistics.median(xs), 3),
            "p90": round(xs[min(len(xs) - 1, int(0.9 * len(xs)))], 3), "max": round(xs[-1], 3), "sum": round(sum(xs), 1)}


def summarise(rows: list) -> dict:
    def block(rs):
        n = len(rs)
        st = [_stage(r) for r in rs]
        return {"samples": n, **{s: sum(1 for x in st if x[s]) for s in STAGES}}
    by_apt = defaultdict(list)
    by_verdict = defaultdict(list)
    by_type = defaultdict(list)
    for r in rows:
        by_apt[(r.get("apartment") or "-", r["unit"], r["type"])].append(r)
        by_verdict[r["engine"]["classification"]].append(r)
        by_type[r["type"]].append(r)
    conv_reasons = Counter(r["convert"]["reason"] for r in rows if not r["convert"]["ok"])
    pr_reasons = Counter()
    full_reasons = Counter()
    for r in rows:
        j = r.get("judge")
        if not j:
            continue
        for x in j["failing"]:
            (pr_reasons if j["plan_rules"] != "passed" else full_reasons)[x] += 1
    rules = Counter()
    rules_samples = Counter()
    for r in rows:
        for k, v in (r["convert"].get("rules") or {}).items():
            rules[k] += v
            if v:
                rules_samples[k] += 1
    confirm = [r["confirm"] for r in rows if r.get("confirm")]
    # the engine's functional + accessibility filter (the plan's first test): would it have dropped a complying layout?
    eng_fa = [r for r in rows if r["engine"]["functional"] is False or r["engine"]["accessibility"] is False]
    geometry_only = [r for r in rows if r["engine"]["classification"] == "INVALID" and r["engine"]["functional"] is not False
                     and r["engine"]["accessibility"] is not False]
    times = {"engine_evaluate": _times([r.get("engine_s") for r in rows]),
             "convert": _times([r["convert"].get("s") for r in rows if "s" in r["convert"]]),
             "plan_rules_bare_measure": _times([r["judge"]["s_bare"] for r in rows if r.get("judge")]),
             "furnisher_full_measure": _times([r["judge"]["s_full"] for r in rows if r.get("judge") and r["judge"]["plan_rules"] == "passed"]),
             "judge_total_per_converted": _times([r["judge"]["s_total"] for r in rows if r.get("judge")]),
             "confirm_partial": _times([c["s"] for c in confirm]),
             "furnisher_probe_timing_only": _times([r["judge"].get("s_furnish_probe") for r in rows if r.get("judge")])}
    return {"total": block(rows),
            "by_verdict": {k: block(by_verdict[k]) for k in VERDICTS if k in by_verdict},
            "by_type": {k: block(v) for k, v in sorted(by_type.items())},
            "by_apartment": [{"apartment": a, "unit": u, "type": t, **block(v)} for (a, u, t), v in sorted(by_apt.items())],
            "conversion_reasons": dict(conv_reasons.most_common()),
            "plan_rule_failures": dict(pr_reasons.most_common()),
            "full_failures": dict(full_reasons.most_common()),
            "conversion_rules_fired": {k: {"count": rules[k], "samples": rules_samples[k]} for k in sorted(rules)},
            "doors_unreachable_confirmed": {"checked": len(confirm), "reach_failed": sum(1 for c in confirm if c["reach_failed"]),
                                            "plan_rules_rejected": sum(1 for c in confirm if c["plan_rules"] == "rejected")},
            "engine_filter": {"functional_or_access_failed": len(eng_fa), "of_them_comply": sum(1 for r in eng_fa if r.get("complies")),
                              "geometry_only_invalid": len(geometry_only),
                              "geometry_only_comply": sum(1 for r in geometry_only if r.get("complies"))},
            "times_s": times}


def table(summary: dict, title: str) -> str:
    def line(name, b):
        n = b["samples"]
        return f"| {name} | {n} | {b['converted']} | {b['plan_rules']} | {b['complies']} |"
    out = [f"# {title}", "", "| | samples | converted | plan rules passed | complies (Furnisher, full judgement) |", "|---|---|---|---|---|",
           line("total", summary["total"])]
    out += [line(f"engine {k}", v) for k, v in summary["by_verdict"].items()]
    out += [line(f"type {k}", v) for k, v in summary["by_type"].items()]
    out += ["", "| apartment | unit | type | samples | converted | plan rules passed | complies |", "|---|---|---|---|---|---|---|"]
    out += [f"| {x['apartment']} | {x['unit']} | {x['type']} | {x['samples']} | {x['converted']} | {x['plan_rules']} | {x['complies']} |"
            for x in summary["by_apartment"]]
    for k, words in (("conversion_reasons", "Conversion rejections"), ("plan_rule_failures", "Plan rules: failed lines (a plan counts under each)"),
                     ("full_failures", "Full judgement: failed lines of plans that passed the plan rules")):
        out += ["", f"## {words}", ""] + [f"- {r}: {n}" for r, n in summary[k].items()]
    out += ["", "## Conversion rules fired (count, samples)", ""] + [f"- {k}: {v['count']} ({v['samples']} samples)"
                                                                     for k, v in summary["conversion_rules_fired"].items()]
    c = summary["doors_unreachable_confirmed"]
    e = summary["engine_filter"]
    out += ["", "## Checks", "", f"- doors_unreachable confirmed by the plan rules on the partial plan: {c['reach_failed']} of {c['checked']} fail reach-through-circulation, {c['plan_rules_rejected']} rejected",
            f"- engine functional or accessibility failed: {e['functional_or_access_failed']}, of them comply with ours: {e['of_them_comply']}",
            f"- engine INVALID on geometry only: {e['geometry_only_invalid']}, of them comply with ours: {e['geometry_only_comply']}"]
    out += ["", "## Times per sample (s)", "", "| stage | n | mean | median | p90 | max | sum |", "|---|---|---|---|---|---|---|"]
    out += [f"| {k} | {v.get('n')} | {v.get('mean', '')} | {v.get('median', '')} | {v.get('p90', '')} | {v.get('max', '')} | {v.get('sum', '')} |"
            for k, v in summary["times_s"].items()]
    return "\n".join(out) + "\n"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--results", required=True)
    ap.add_argument("--project", required=True)
    ap.add_argument("--sid", default="S1")
    ap.add_argument("--out", required=True)
    ap.add_argument("--title", default="Generated layouts judged by the studio's criteria")
    ap.add_argument("--limit", type=int, default=0, help="only the first N results (a quick try)")
    ap.add_argument("--furnish-all", action="store_true",
                    help="also time the Furnisher on every converted plan the plan rules reject (timing only, no verdict changes)")
    a = ap.parse_args(argv)
    res = json.loads(Path(a.results).read_text(encoding="utf-8"))
    results = res["results"] if isinstance(res, dict) else res
    if a.limit:
        results = results[:a.limit]
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    t = time.time()
    r = run(results, Path(a.project), a.sid, out, furnish_all=a.furnish_all)
    r["made"] = {"results": str(a.results), "project": str(a.project), "sid": a.sid, "furnish_all": a.furnish_all, "seconds": round(time.time() - t, 1),
                 "time": time.strftime("%Y-%m-%d %H:%M:%S")}
    (out / "yield.json").write_text(json.dumps(r, indent=1), encoding="utf-8")
    (out / "yield.md").write_text(table(r["summary"], a.title), encoding="utf-8")
    sys.stdout.write(table(r["summary"], a.title))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
