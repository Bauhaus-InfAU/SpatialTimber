"""G4: every generated sample of the review through the G2 pipeline as the live loop runs it (CPU stage).

    python judge.py --root <g4 folder> [--only id,id]

Reads `<root>/outlines.json` and `<root>/samples/<id>.json` (`generate.py`). Per sample, in seed order, exactly as
the live loop judges it (`stc_studio.generator.ways` and `_judge`): the layout converted every way of
`generator.BEST_OF` (no repair, repair strict, repair bold; each tidied to the programme first, G5) and, where a way
made an Open kitchen, that way with the kitchen separate (G5, way name + "+kitchen"); a way whose plan is not converted
or has not the programme of the project (`generated_rank.room_count` with the project's limits) is dropped; each
distinct plan is measured without furniture and judged by the plan rules with the studio's own code (`tools.facts_of`,
`candidates.plan_verdict`); the best of them by that verdict (`generated_rank.rank_key`) is measured with the
Furnisher and judged in full (`candidates.judge_facts`) only when the plan rules pass it. Every time is real (no cache
between plans). `--off kwalls,grow,...` switches G5's changes off one by one (`OFF`), to measure what each bought.

Per outline and N = 1, 3, 5, 10: the best ranked of the first N samples (the layout the studio would show), complying
or not, its broken lines. Writes `<root>/judged/<id>.json` (every sample with its plans for the pictures),
`<root>/summary.json` and `<root>/review.md`. Environment: `local/scratch/g4/env.sh` (STC_SCRATCH on a scratch folder).
"""
from __future__ import annotations

import argparse
import json
import re
import statistics
import time
from collections import Counter, defaultdict
from pathlib import Path

NS = (1, 3, 5, 10)
MARGIN = 3                                                       # cells of the engine's raster shown around the outline


def _off(mod: str, name: str, value):
    def f():
        import importlib
        m = importlib.import_module(mod)
        cur = getattr(m, name)
        if isinstance(cur, list):                 # a list shared by reference (generator.BEST_OF holds ALL_OPS): in place
            for v in value:
                cur.remove(v)
        else:
            setattr(m, name, value)
    return f


# G5: each change of review round 1 can be switched off, to measure what it bought
OFF = {"kwalls": _off("stc.floorplan.generated_repair", "WALL_K", 1),
       "grow": _off("stc.floorplan.generated_judge", "ALL_OPS", ["grow"]),
       "widthguard": _off("stc.floorplan.generated_repair", "WIDTH_GUARD", False),
       "strips": _off("stc.floorplan.generated_judge", "TIDY_OPS", ["strips"]),
       "merge": _off("stc.floorplan.generated_judge", "TIDY_OPS", ["merge"]),
       "carve": _off("stc.floorplan.generated_judge", "TIDY_OPS", ["carve"]),
       "kitchens": _off("stc.floorplan.generated_judge", "KITCHENS", "open"),
       "filter": _off("stc.floorplan.generated_rank", "PROGRAMME_FILTER", False),
       "dedupe": _off("stc.floorplan.generated_rank", "DEDUPE", False),
       # G6: each change of review round 2
       "thin": _off("stc.floorplan.generated_repair", "THIN_GUARD", False),
       "maxarea": _off("stc.floorplan.generated_repair", "MAX_AREA", False),
       "mergehab": _off("stc.floorplan.generated_repair", "MERGE_HABITABLE", False),
       "extend": _off("stc.floorplan.generated_judge", "ALL_OPS", ["extend"]),
       "swap": _off("stc.floorplan.generated_judge", "ALL_OPS", ["swap"]),
       "carvebed": _off("stc.floorplan.generated_repair", "CARVE_BEDROOM", False),
       "extend1": _off("stc.floorplan.generated_repair", "EXTEND_PATHS", "shortest"),
       "extendall": _off("stc.floorplan.generated_repair", "EXTEND_PATHS", "all"),
       "maxhall": _off("stc.floorplan.generated_repair", "MAX_AREA_HALL", True),
       # G7: each change of review round 3
       "trim": _off("stc.floorplan.generated_repair", "HALL_TRIM", False),
       "livswap": _off("stc.floorplan.generated_repair", "LIVING_SWAP", False),
       "livguard": _off("stc.floorplan.generated_repair", "LIVING_GUARD", False),
       "livrank": _off("stc.floorplan.generated_rank", "LIVING_RANK", False)}


def criteria_titles(project: Path) -> dict:
    """{line id: its title} from the project's criteria.md (the bold words of a line, a table row's type name)."""
    t = (project / "brief" / "criteria.md").read_text(encoding="utf-8")
    out = {}
    for m in re.finditer(r"\*\*(.+?)\*\*.*?<!-- id: ([a-z0-9-]+) -->", t):
        out[m.group(2)] = m.group(1).rstrip(".")
    for m in re.finditer(r"^\| ([^|<]+?) <!-- id: ([a-z0-9-]+) -->", t, re.M):
        out.setdefault(m.group(2), m.group(1).strip())
    return out


def raw_window(brief: dict, result: dict) -> dict:
    """The engine's labels under the brief's cells and a margin of `MARGIN` cells around them (brief frame, rows top
    first, one hex digit a cell, ' ' outside the engine's grid), and which cells are the outline's."""
    from stc.floorplan import generated as GN
    labels = GN.decode_labels(result["labels64"])
    fr = GN.frame_of(brief)
    m = result["grid"]["world_to_model"]
    rows = brief["outline"]["rows"]
    H, W = len(rows), max(len(r) for r in rows)
    out = []
    for r in range(-MARGIN, H + MARGIN):
        j = H - 1 - r
        s = ""
        for i in range(-MARGIN, W + MARGIN):
            er, ec = GN.engine_cell(fr, m, i, j, float(brief.get("grid_m") or GN.G))
            s += format(labels[er][ec], "x") if 0 <= er < GN.N and 0 <= ec < GN.N else " "
        out.append(s)
    return {"margin": MARGIN, "rows": out}


def areas_of(facts: dict | None) -> dict:
    """{plan letter: gross area of its cells} from measured facts (their letters mapped back to the plan's: a plan with a
    zone is measured without it, relettered)."""
    try:
        back = facts.get("letters") or {}
        return {back.get(x["char"], x["char"]): round(float(x["area_m2"]), 2) for x in facts["meas"]["m"]["rooms"]}
    except Exception:                                            # noqa: BLE001
        return {}


def one_sample(brief: dict, result: dict, files, zones, lim, fset, order: int) -> dict:
    """One sample as the live loop judges it (module text), with every way's plan and verdict kept for the review."""
    from stc.floorplan import generated_rank as RK
    from stc.floorplan import tools as TL
    from stc_studio import candidates as CA
    from stc_studio import generator as GE
    apt = brief.get("apartment_type")
    t_conv = t_rep = t_judge = t_furn = 0.0
    seen, cands, modes = {}, [], {}
    before = None
    t = time.perf_counter()
    conv = GE.ways(brief, result, lim)
    dt = time.perf_counter() - t
    for v, c in conv:
        rs = (c.get("repair") or {}).get("s", 0.0) or 0.0
        t_rep += rs
        e = {"ok": c["ok"], "reason": c["reason"], "detail": (c.get("detail") or "")[:300], "rules": c.get("rules"),
             "s_repair": round(rs, 4)}
        if c.get("before") is not None and before is None:
            before = c["before"]
        if c.get("repair"):
            e["moves"] = {k: x["moves"] for k, x in (c["repair"].get("ops") or {}).items() if x.get("moves")}
        if c.get("tidy"):
            e["tidy"] = c["tidy"]
        modes[v] = e
        if not c["ok"]:
            if c.get("partial"):
                e["partial"] = {k: c["partial"][k] for k in ("legend", "grid", "doors")}
            continue
        plan = c["plan"]
        e["plan"] = {k: plan[k] for k in ("legend", "grid", "doors")}
        e["changed"] = bool(before is not None and before != plan["grid"])
        e["count_ok"], e["count_why"] = RK.room_count(plan, apt, lim)
        if not e["count_ok"]:
            continue
        key = json.dumps([plan["grid"], plan["legend"]])
        if key in seen:
            e["same_as"] = seen[key]
            e.update({k: modes[seen[key]].get(k) for k in ("plan_rules", "failing", "why", "areas")})
            continue
        seen[key] = v
        t = time.perf_counter()
        f = TL.facts_of(brief, plan, files, zones, furniture_set=fset, furnish=False)
        vv = CA.plan_verdict(f, files) or {"outcome": "unreadable"}
        dj = time.perf_counter() - t
        t_judge += dj
        e["s_judge"] = round(dj, 4)
        e["areas"] = areas_of(f)
        if vv.get("outcome") == "unreadable":
            e["plan_rules"] = "unreadable"
            continue
        fk = CA._failing_keys(vv) if vv.get("outcome") == "rejected" else []
        why = {str(x.get("id")): x.get("why") for x in vv.get("failed") or []}
        e.update(plan_rules="rejected" if vv.get("outcome") == "rejected" else "passed", failing=fk, why=why)
        cands.append((RK.rank_key(False, fk, why, len(cands), plan=plan), v, plan, vv.get("outcome") != "rejected", fk, why))
    t_conv = dt - t_rep
    pick = min(cands, key=lambda x: x[0]) if cands else None
    out = {"modes": modes, "before": before}
    if pick is not None:
        _k, mname, plan, passed, fk, why = pick
        complies = False
        areas = modes[mname].get("areas") or {}
        if passed:
            t = time.perf_counter()
            ff = TL.facts_of(brief, plan, files, zones, furniture_set=fset)
            vf = CA.judge_facts(ff, files)
            t_furn = time.perf_counter() - t
            complies = vf.get("outcome") == "complies"
            fk = [] if complies else CA._failing_keys(vf)
            why = {str(x.get("id")): x.get("why") for x in vf.get("failed") or []}
            areas = areas_of(ff) or areas
        out["pick"] = {"mode": mname, "complies": complies, "broken": RK.broken(fk), "failing": fk, "why": why,
                       "score": RK.score(fk, why)[0], "items": RK.score(fk, why)[1], "key": list(RK.rank_key(complies, fk, why, order, plan=plan)),
                       "furnished": passed, "areas": areas}
    out["times"] = {"convert": round(t_conv, 4), "repair": round(t_rep, 4), "judge": round(t_judge, 4),
                    "furnisher": round(t_furn, 4) if pick and pick[3] else None}
    return out


def choose(samples: list, n: int):
    """Index of the best ranked of the first `n` samples that have a pick (right room count), or None."""
    c = [(tuple(s["pick"]["key"]), k) for k, s in enumerate(samples[:n]) if s.get("pick")]
    return min(c)[1] if c else None


def run_outline(o: dict, root: Path, ctx: dict, say=print) -> dict:
    from stc.floorplan import generated_repair as GR
    from stc.floorplan import tools as TL
    from stc_studio import candidates as CA
    from stc_studio import jobs as J
    p = Path(o["project_dir"])
    if o["project"] not in ctx:
        files = CA.files_of(p)
        ctx[o["project"]] = {"files": files, "zones": CA.zones_of(), "lim": GR.limits_of(files), "titles": criteria_titles(p)}
    cx = ctx[o["project"]]
    fset = TL.furniture_set_in_use()
    brief = J._pj().apartment_brief(p, o["sid"], o["apartment"])
    res = json.loads((root / "samples" / f"{o['id']}.json").read_text(encoding="utf-8"))
    samples = []
    for k, r in enumerate(res["results"]):
        s = one_sample(brief, r, cx["files"], cx["zones"], cx["lim"], fset, k)
        v = r.get("verdict") or {}
        s.update(k=k + 1, seed=str(r.get("seed")), engine={"classification": v.get("classification"), "failure_codes": v.get("failure_codes") or []},
                 gpu_s=(r.get("timing") or {}).get("sample_s"), eval_s=(r.get("timing") or {}).get("evaluate_s"),
                 received_at=r.get("received_at"), raw=raw_window(brief, r),
                 engine_rooms=[{"type": x.get("type"), "area_m2": x.get("area_m2")} for x in r.get("rooms") or []])
        samples.append(s)
        pk = s.get("pick")
        say(f"{o['id']} {k + 1}: {s['engine']['classification']}; "
            + ", ".join(f"{m} {('-' + (e.get('reason') or '')) if not e['ok'] else ('count' if not e.get('count_ok') else len(e.get('failing') or []))}"
                        for m, e in s["modes"].items())
            + (f" -> {pk['mode']} {'C' if pk['complies'] else pk['broken']}" if pk else " -> nothing"))
    ch = {}
    for n in NS:
        i = choose(samples, n)
        ch[n] = None if i is None else {"k": i + 1, "complies": samples[i]["pick"]["complies"], "broken": samples[i]["pick"]["broken"],
                                         "score": samples[i]["pick"]["score"], "mode": samples[i]["pick"]["mode"],
                                         "gpu_s": round(sum(s["gpu_s"] or 0 for s in samples[:n]), 2),
                                         "cpu_s": round(sum(sum(x or 0 for x in s["times"].values()) for s in samples[:n]), 3)}
        if ch[n] is None:
            ch[n] = {"k": None, "gpu_s": round(sum(s["gpu_s"] or 0 for s in samples[:n]), 2),
                     "cpu_s": round(sum(sum(x or 0 for x in s["times"].values()) for s in samples[:n]), 3)}
    rank5 = sorted([k for k, s in enumerate(samples[:5]) if s.get("pick")], key=lambda k: tuple(samples[k]["pick"]["key"]))
    for pos, k in enumerate(rank5, 1):
        samples[k]["rank5"] = pos
    out = {"outline": o, "brief": {k: brief.get(k) for k in ("id", "outline", "edges", "entrance_wall", "default_entrance", "apartment_type", "grid_m")},
           "titles": cx["titles"], "samples": samples, "chosen": ch}
    (root / "judged").mkdir(exist_ok=True)
    (root / "judged" / f"{o['id']}.json").write_text(json.dumps(out), encoding="utf-8")
    return out


def summarise(all_: list, gen: dict) -> dict:
    def block(xs):
        d = {"outlines": len(xs)}
        for n in NS:
            c = [x["chosen"][n] for x in xs]
            d[n] = {"complying": sum(1 for y in c if y.get("complies")), "right_count": sum(1 for y in c if y.get("k")),
                    "right_programme": sum(1 for y in c if y.get("k") and "programme-rooms" not in (y.get("broken") or [])),
                    "gpu_s_mean": round(statistics.mean(y["gpu_s"] for y in c), 1) if c else None,
                    "cpu_s_mean": round(statistics.mean(y["cpu_s"] for y in c), 2) if c else None,
                    "broken_mean": round(statistics.mean(len(y["broken"]) for y in c if y.get("k")), 2) if any(y.get("k") for y in c) else None}
        return d
    by_type = defaultdict(list)
    by_kind = defaultdict(list)
    by_src = defaultdict(list)
    for x in all_:
        by_type[x["outline"]["type"]].append(x)
        k = x["outline"]["shape"]["kind"]
        by_kind["rectangle" if k == "rectangle" else ("L shape" if k == "L shape" else "other")].append(x)
        by_src[x["outline"]["project"]].append(x)
    S = [s for x in all_ for s in x["samples"]]
    stage = Counter()
    reasons = Counter()
    for s in S:
        stage["samples"] += 1
        stage["engine_" + str(s["engine"]["classification"])] += 1
        if any(e["ok"] for e in s["modes"].values()):
            stage["converted (any way)"] += 1
        else:
            reasons[s["modes"]["none"]["reason"]] += 1
        if s.get("pick"):
            stage["right room count"] += 1
            if s["pick"]["furnished"]:
                stage["plan rules passed"] += 1
            if s["pick"]["complies"]:
                stage["complies"] += 1
            stage["chosen way: " + s["pick"]["mode"]] += 1
    fired_any, fired_pick = Counter(), Counter()                  # G5: how often each rule of tidy and repair fired
    for s in S:
        anyk = set()
        for m, e in s["modes"].items():
            anyk |= {k for k, v in (e.get("rules") or {}).items() if v and (k.startswith("tidy_") or k.startswith("repair_"))}
        for k in anyk:
            fired_any[k] += 1
        if s.get("pick"):
            e = s["modes"][s["pick"]["mode"]]
            for k, v in (e.get("rules") or {}).items():
                if v and (k.startswith("tidy_") or k.startswith("repair_")):
                    fired_pick[k] += 1
            if s["pick"]["mode"].endswith("+kitchen"):
                fired_pick["separate_kitchen_naming"] += 1
        if any(m.endswith("+kitchen") for m in s["modes"]):
            fired_any["separate_kitchen_naming"] += 1
    lines = Counter(l for s in S if s.get("pick") for l in s["pick"]["broken"])
    chosen_lines = Counter(l for x in all_ for l in (x["chosen"][5].get("broken") or []))
    t = {k: [s["times"][k] for s in S if s["times"].get(k) is not None] for k in ("convert", "repair", "judge", "furnisher")}
    times = {k: {"n": len(v), "mean": round(statistics.mean(v), 4), "max": round(max(v), 3), "sum": round(sum(v), 1)} for k, v in t.items() if v}
    g = [s["gpu_s"] for s in S if s.get("gpu_s")]
    times["gpu_sample"] = {"n": len(g), "mean": round(statistics.mean(g), 3), "max": round(max(g), 3), "sum": round(sum(g), 1)}
    return {"total": block(all_), "by_type": {k: block(v) for k, v in sorted(by_type.items())},
            "by_kind": {k: block(v) for k, v in sorted(by_kind.items())}, "by_source": {k: block(v) for k, v in sorted(by_src.items())},
            "stages": dict(stage), "convert_reasons": dict(reasons.most_common()), "lines_all_picks": dict(lines.most_common()),
            "lines_chosen_n5": dict(chosen_lines.most_common()), "times_s": times,
            "fired_any_way": dict(sorted(fired_any.items())), "fired_in_pick": dict(sorted(fired_pick.items())),
            "generate": {k: gen.get(k) for k in ("started", "ended", "seconds", "gpu_s", "engine_eval_s", "results")},
            "queue_max_jobs": max([(q.get("queue") or {}).get("jobs") or 0 for q in gen.get("queue") or []] or [0]),
            "jobs": [{k: j.get(k) for k in ("job", "outlines", "posted_s", "ended_s", "position", "state")} for j in gen.get("jobs") or []]}


def md(sm: dict, all_: list) -> str:
    L = ["# G4: review of generated and repaired layouts", "", f"{len(all_)} outlines x 10 samples; made {time.strftime('%Y-%m-%d %H:%M')}", ""]

    def table(title, d):
        L.extend([f"## {title}", "", "| group | outlines | " + " | ".join(f"N={n} complying | N={n} right programme | N={n} right count" for n in NS) + " | GPU s at N=5 | CPU s at N=5 |",
                  "|---|---|" + "---|---|---|" * len(NS) + "---|---|"])
        for k, b in d.items():
            L.append(f"| {k} | {b['outlines']} | " + " | ".join(f"{b[n]['complying']} | {b[n].get('right_programme', '')} | {b[n]['right_count']}" for n in NS)
                     + f" | {b[5]['gpu_s_mean']} | {b[5]['cpu_s_mean']} |")
        L.append("")
    table("All", {"all": sm["total"]})
    table("By room count", sm["by_type"])
    table("By shape kind", sm["by_kind"])
    table("By source", sm["by_source"])
    L += ["## Stages over all samples", ""] + [f"- {k}: {v}" for k, v in sm["stages"].items()]
    L += ["", "## Not converted (no way)", ""] + [f"- {k}: {v}" for k, v in sm["convert_reasons"].items()]
    L += ["", "## Lines broken by the chosen layouts at N = 5", ""] + [f"- {k}: {v}" for k, v in sm["lines_chosen_n5"].items()]
    L += ["", "## Tidy and repair: samples where a rule fired (any way / the chosen way)", ""] + \
        [f"- {k}: {sm.get('fired_any_way', {}).get(k, 0)} / {sm.get('fired_in_pick', {}).get(k, 0)}"
         for k in sorted(set(sm.get("fired_any_way") or {}) | set(sm.get("fired_in_pick") or {}))]
    L += ["", "## Times (s)", ""] + [f"- {k}: {v}" for k, v in sm["times_s"].items()]
    L += ["", "## Per outline", "", "| id | type | shape | N=1 | N=3 | N=5 | N=10 |", "|---|---|---|---|---|---|---|"]
    for x in all_:
        def w(c):
            if not c.get("k"):
                return "nothing"
            return f"s{c['k']} {'complies' if c['complies'] else ', '.join(c['broken'])} ({c['mode']})"
        L.append(f"| {x['outline']['id']} | {x['outline']['type']} | {x['outline']['shape']['kind']} | " + " | ".join(w(x["chosen"][n]) for n in NS) + " |")
    return "\n".join(L) + "\n"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--root", required=True)
    ap.add_argument("--only", default="")
    ap.add_argument("--off", default="", help="G5 ablation: switch these changes off (" + ", ".join(OFF) + ")")
    a = ap.parse_args(argv)
    for x in [x for x in a.off.split(",") if x]:
        OFF[x]()
    root = Path(a.root)
    outlines = json.loads((root / "outlines.json").read_text(encoding="utf-8"))
    todo = [o for o in outlines if o["id"] in set(a.only.split(","))] if a.only else outlines
    t0 = time.time()
    ctx: dict = {}
    done = {o["id"]: run_outline(o, root, ctx) for o in todo if (root / "samples" / f"{o['id']}.json").is_file()}
    all_ = []                                     # the summary covers every outline judged so far (--only keeps the others)
    for o in outlines:
        f = root / "judged" / f"{o['id']}.json"
        if o["id"] in done:
            all_.append(done[o["id"]])
        elif f.is_file():
            x = json.loads(f.read_text(encoding="utf-8"))
            x["chosen"] = {int(k): v for k, v in x["chosen"].items()}
            all_.append(x)
    gen = json.loads((root / "generate.json").read_text(encoding="utf-8")) if (root / "generate.json").is_file() else {}
    sm = summarise(all_, gen)
    sm["judge_seconds"] = round(time.time() - t0, 1)
    (root / "summary.json").write_text(json.dumps(sm, indent=1), encoding="utf-8")
    (root / "review.md").write_text(md(sm, all_), encoding="utf-8")
    print(md(sm, all_)[:4000])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
