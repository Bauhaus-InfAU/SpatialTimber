"""The aggregation of a design round (H193): quality and process per run, pictures, and the page data over all rounds.

    python tools/rounds/aggregate.py <round.json> [--home <main clone>]

Writes into `<home>/scratch/rounds/<round>/`: `results.json` (quality per run), `process.json` (the process per run: the
table of H190), `pictures/<apartment>_<model>.png` (one per handed-in plan, furniture drawn), and
`<home>/scratch/rounds/page_data.json`: one list of runs over all rounds in one form, round 1 filled from
`scratch/H179/results.json` and `scratch/H190/process.json` (what round 1 did not record is "not recorded", never zero),
and per round and model the summary rows (valid of n, median minutes, median furniture score, medians of the two goals:
the dark floor at 3.75 m and the hall share).

Quality is read from the run's own result files (`result/<V>.check.json`, `.measures.json`, `.design.json`), judged with
the design files the run had. The process comes from the agent's stream (Claude: logs/designer.log; Codex: the rollout
copy logs/designer.rollout.jsonl, or the rollout named in run.json) as H190 measured it, plus what a run of round 2 records
itself (phase marks, tools/calls.jsonl, refusals, token split).
"""
from __future__ import annotations

import bisect
import json
import re
import statistics
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(REPO / "src"))
sys.path.insert(0, str(HERE))

NR = "not recorded"
TOOLS = ("board", "cells", "check", "measure", "picture", "report", "similar", "reuse")
HABITABLE = ("Living room", "Studio", "Bedroom", "Children")
WRITE_RE = re.compile(r"(Set-Content|Out-File|Add-Content|WriteAllText|write_text|\.write\(|json\.dump|apply_patch|New-Item|\bcp\b|Copy-Item|"
                      r"\btee\b|>\s*['\"]?(work|plans)|open\([^)]*['\"]w)", re.I)


def jl(p):
    p = Path(p)
    if not p.is_file():
        return None
    try:
        return json.loads(p.read_bytes().decode("utf-8-sig"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        try:
            return json.loads(p.read_bytes().decode("cp1252", errors="replace"))
        except json.JSONDecodeError:
            return None


def dump(p: Path, obj) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(obj, indent=1, ensure_ascii=False, default=str) + "\n")


def union(iv) -> float:
    iv = sorted((a, b) for a, b in iv if b is not None and a is not None and b > a)
    tot, cur = 0.0, None
    for a, b in iv:
        if cur is None:
            cur = [a, b]
        elif a <= cur[1]:
            cur[1] = max(cur[1], b)
        else:
            tot += cur[1] - cur[0]
            cur = [a, b]
    if cur:
        tot += cur[1] - cur[0]
    return tot


def tools_in(cmd: str) -> list[str]:
    return [t for t in TOOLS if re.search(r"(?<![\w])%s\.py" % t, cmd or "")]


def _cmd(c: dict) -> str:
    inp = c.get("input")
    if isinstance(inp, dict):
        return str(inp.get("command") or inp.get("file_path") or inp.get("cmd") or json.dumps(inp, ensure_ascii=False)[:300])
    return str(inp or "")


def median(v):
    v = [x for x in v if isinstance(x, (int, float)) and not isinstance(x, bool)]
    return round(statistics.median(v), 3) if v else None


# ------------------------------------------------------------------------------------------------------ quality ---

def quality(d: Path, apt_type: str) -> dict:
    """The quality of one run from its result files: valid, every line not met, every line the agent judged, furniture
    score, dark floor at 3.75 m, hall share, habitable rooms against the programme."""
    run = jl(d / "run.json") or {}
    st = jl(d / "status.json") or {}
    var = run.get("variant", "V1")
    chk, meas, des = jl(d / "result" / f"{var}.check.json"), jl(d / "result" / f"{var}.measures.json"), jl(d / "result" / f"{var}.design.json")
    m = (meas or {}).get("measures") or {}
    fa = m.get("apartment-furniture-score") or {}
    rooms = (chk or {}).get("rooms") or []
    n_prog = int(str(apt_type)[0]) if str(apt_type)[:1].isdigit() else None
    hab = sum(1 for r in rooms if r.get("type") in HABITABLE)
    lines = (chk or {}).get("lines") or []
    q = {"state": st.get("state"), "error": st.get("error"), "plan": chk is not None,
         "valid": (chk or {}).get("valid"), "target": (chk or {}).get("target"),
         "failed_rules": (chk or {}).get("failures") or [],
         "lines_not_met": [f"{x.get('file')}:{x.get('id')}" for x in lines if x.get("verdict") == "not met"],
         "lines_judged_by_agent": [f"{x.get('file')}:{x.get('id')}" for x in (des or {}).get("items") or []
                                   if isinstance(x, dict) and x.get("how") == "judgement"],
         "furniture_score": fa.get("score"), "furniture_complete": fa.get("every_room_complete"),
         "dark_area_m2": (m.get("daylight-depth") or {}).get("dark_area_m2"),
         "hall_share": (m.get("hall-share") or {}).get("share"),
         "rooms": [r.get("type") for r in rooms], "habitable_rooms": hab if chk else None, "programme_rooms": n_prog,
         "rooms_match_programme": (hab == n_prog) if (chk and n_prog) else None,
         "outcome": (des or {}).get("outcome"), "concept": (des or {}).get("concept"), "message": (des or {}).get("message"),
         "report_items": len((des or {}).get("items") or []) if des else None,
         "report_items_by_tool": sum(1 for x in (des or {}).get("items") or [] if isinstance(x, dict) and x.get("by") == "tools") if des else None}
    if (st.get("summary") or {}).get("first_valid"):        # H198: the first valid drawing, kept beside the final one
        q["first_valid"] = st["summary"]["first_valid"]
    return q


# ------------------------------------------------------------------------------------------------------ process ---

def _claude_events(log: Path):
    from stc.floorplan import recording as RC
    calls = RC.claude_calls(log)
    texts, evs = [], []
    for ev in RC._lines(log):
        T = RC._ts(ev.get("timestamp"))
        if T is None:
            continue
        if ev.get("type") in ("assistant", "user"):
            evs.append(T)
        if ev.get("type") == "assistant":
            for c in (ev.get("message") or {}).get("content") or []:
                if isinstance(c, dict) and c.get("type") == "text" and c.get("text", "").strip():
                    texts.append((T, c["text"]))
    return calls, texts, sorted(evs)


def _codex_events(ro: Path):
    from stc.floorplan import recording as RC
    calls = RC.codex_calls(ro)
    evs = sorted(t for t in (RC._ts(ev.get("timestamp")) for ev in RC._lines(ro)) if t is not None)
    return [c for c in calls if c.get("end")], [], evs


def process(d: Path, family: str) -> dict:
    """The process of one run, as H190 measured round 1, plus the records of H193."""
    from stc.floorplan import recording as RC
    run = jl(d / "run.json") or {}
    st = jl(d / "status.json") or {}
    var = run.get("variant", "V1")
    step = (run.get("steps") or {}).get("designer") or {}
    total_s = step.get("wall_s")
    row = {"total_min": round(total_s / 60, 2) if total_s else None}
    ts = step.get("token_split")
    row["tokens"] = ts if ts else NR
    row["cost_usd"] = step.get("cost_usd")
    row["phase_marks"] = st.get("phases") or NR
    calls, texts, evs = [], [], []
    if family == "claude":
        if (d / "logs" / "designer.log").is_file():
            calls, texts, evs = _claude_events(d / "logs" / "designer.log")
    else:
        ro = d / "logs" / "designer.rollout.jsonl"
        if not ro.is_file():
            src = ((step.get("rollout") or {}).get("source") if isinstance(step.get("rollout"), dict) else None) or \
                  ((run.get("h179") or {}).get("meters") or {}).get("rollout")
            ro = Path(src) if src else None
        if ro is not None and ro.is_file():
            calls, texts, evs = _codex_events(ro)
            row["reasoning_summaries"] = len(RC.reasoning_summaries(ro))
        else:
            row["rollout"] = NR
    t0 = evs[0] if evs else None
    t_last = evs[-1] if evs else None
    row["outside_stream_s"] = round(total_s - (t_last - t0), 1) if (t0 and total_s) else None
    per = {t: {"n": 0, "s": 0.0} for t in TOOLS}
    ivs, denied, own, draws, first_draw, report_t = [], 0, 0, [], None, None
    for c in calls:
        if c.get("denied"):
            denied += 1
            continue
        if not (c.get("start") and c.get("end")):
            continue
        ivs.append((c["start"], c["end"]))
        cmd = _cmd(c)
        is_shell = family == "codex" or c.get("name") == "Bash"
        found = tools_in(cmd) if is_shell else []
        for t in found:
            per[t]["n"] += 1
            per[t]["s"] += (c["end"] - c["start"]) / len(found)
        if is_shell and not found and (re.search(r"python[0-9.]*\s+(-c\b|-\s*<<|<<)", cmd) or ("python -" in cmd and "<<" in cmd)):
            own += 1
        fp = cmd.replace("\\", "/")
        if family == "claude" and c.get("name") in ("Write", "Edit") and fp.endswith(".py"):
            own += 1
        is_draw = is_rep = False
        if family == "claude" and c.get("name") == "Write":
            is_rep = fp.endswith(f"{var}.design.json")
            is_draw = (not is_rep) and bool(re.search(r"/(work|plans)/[^/]+\.json$", fp)) and not fp.endswith(".measures.json")
        elif family == "claude" and c.get("name") == "Edit":
            is_rep = fp.endswith(f"{var}.design.json")
        elif family == "codex" and WRITE_RE.search(cmd):
            is_rep = f"{var}.design.json" in cmd
            is_draw = bool(re.search(r"plans[\\/]%s\.layout\.json|work[\\/][^\s'\"`]*\.json" % var, cmd.replace(f"{var}.design.json", "")))
        # H194: since round 2 the report tool writes the design report (H193), so its first call starts the report
        # phase too (4 of 5 Sonnet runs on the known apartments began their report with it and had no report phase)
        if "report" in found and (first_draw is not None or is_draw):
            is_rep = True
        if is_draw:
            draws.append(round(c["start"] - t0, 1))
            first_draw = first_draw or c["start"]
        if is_rep and report_t is None:
            report_t = c["start"]
    tool_wait = union(ivs)
    row["calls"] = len(calls)
    row["refused_calls"] = denied if family == "claude" else "none (Codex runs have no permission refusals)"
    row["tool_calls"] = {t: per[t]["n"] for t in TOOLS}
    row["tool_seconds"] = {t: round(per[t]["s"], 1) for t in TOOLS}
    row["tool_wait_s"] = round(tool_wait, 1)
    row["own_scripts"] = own
    row["model_s"] = round(total_s - tool_wait, 1) if total_s else None

    def tw(a, b):
        return union([(max(x, a), min(y, b)) for x, y in ivs if min(y, b) > max(x, a)])
    if t0 and total_s and first_draw:
        after = report_t or t_last
        row["before_first_drawing_s"] = round((first_draw - t0) - tw(t0, first_draw), 1)
        row["between_s"] = round((after - first_draw) - tw(first_draw, after), 1)
        row["report_s"] = round((t_last - report_t) - tw(report_t, t_last), 1) if report_t else None
        row["first_drawing_at_s"] = round(first_draw - t0, 1)
    else:
        row.update(before_first_drawing_s=None, between_s=None, report_s=None, first_drawing_at_s=None)
    wd = d / "designer" / "work"
    drawings = sorted(p.name for p in wd.glob("*.json") if not p.name.endswith(".measures.json")) if wd.is_dir() else []
    row["drawings"] = len(drawings)
    ck = []
    if (wd / "checks.jsonl").is_file():
        for ln in (wd / "checks.jsonl").read_text(encoding="utf-8", errors="replace").splitlines():
            try:
                ck.append(json.loads(ln))
            except json.JSONDecodeError:
                pass
    row["checks"] = len(ck)
    row["check_calls"] = per["check"]["n"]
    if ck:
        row["first_check_passed"] = bool(ck[0].get("valid"))
        row["first_check_failed_on"] = ck[0].get("failed") or []
    else:
        row["first_check_passed"] = None
        row["first_check_failed_on"] = None
    tc = RC.tool_calls(d / "designer")
    row["tool_record"] = ({"calls": len(tc), "seconds": round(sum(c.get("seconds") or 0 for c in tc), 1),
                           "by_tool": {t: sum(1 for c in tc if c.get("tool") == t) for t in TOOLS if any(c.get("tool") == t for c in tc)}}
                          if (d / "designer" / "tools" / "calls.jsonl").is_file() else NR)
    return row


# --------------------------------------------------------------------------------------------------- the round ---

def picture(d: Path, brief_p: Path, dst: Path) -> str | None:
    run = jl(d / "run.json") or {}
    var = run.get("variant", "V1")
    src = d / "result" / f"{var}.png"
    dst.parent.mkdir(parents=True, exist_ok=True)
    if src.is_file():
        dst.write_bytes(src.read_bytes())
        return str(dst)
    plan = jl(d / "result" / f"{var}.layout.json") or jl(d / "designer" / "plans" / f"{var}.layout.json")
    brief = jl(brief_p)
    if plan is None or brief is None:
        return None
    try:
        from stc.floorplan import tools as TL
        from stc.floorplan import zones as Z
        TL.picture(brief, plan, dst, zones=Z.load_for(d / "designer") if (d / "designer").is_dir() else None)
        return str(dst)
    except Exception:   # noqa: BLE001
        return None


def aggregate(defn: dict, home: Path, log=print) -> dict:
    rnd = defn["round"]
    rdir = home / "scratch" / "rounds" / rnd
    apts = {a["id"]: a for a in defn["apartments"]}
    results, procs = [], []
    for a in defn["apartments"]:
        for m in defn["models"]:
            if a["id"] not in m["apartments"]:
                continue
            sl = m.get("slot") or m["model"]
            d = rdir / "runs" / a["id"] / sl
            fam = "codex" if m["agent"] == "codex" else "claude"
            # H198: a variant is a column of its own: `model` is the slot (`<model>__<variant>`), the model and the
            # variant's switches beside it
            base = {"round": rnd, "apartment": a["id"], "model": sl, "label": m.get("label", m["model"]), "family": fam}
            if m.get("variant"):
                base.update(agent_model=m["model"], variant=m["variant"], effort=m.get("effort"), prompt=m.get("prompt"))
            if not (d / "status.json").is_file():
                results.append(dict(base, state="not run"))
                procs.append(dict(base, state="not run"))
                continue
            q = quality(d, a["type"])
            q["picture"] = picture(d, rdir / "briefs" / f"{a['id']}.brief.json", rdir / "pictures" / f"{a['id']}_{sl}.png")
            results.append(dict(base, **q))
            procs.append(dict(base, **process(d, fam)))
    dump(rdir / "results.json", {"format": "stc-round-results@1", "round": rnd, "runs": results})
    dump(rdir / "process.json", {"format": "stc-round-process@1", "round": rnd, "runs": procs})
    log(f"{rnd}: {sum(1 for r in results if r.get('state') not in (None, 'not run'))} runs aggregated of {len(results)}")
    page = page_data(home, extra={rnd: (defn, results, procs)})
    log(f"page data: {len(page['runs'])} runs over {len(page['rounds'])} rounds")
    return {"results": results, "process": procs}


# ------------------------------------------------------------------------------------------------- page data ---

def _outline(a: dict) -> dict:
    return {"id": a["id"], "type": a.get("type"), "outline_key": a.get("outline_key"), "bbox_m": a.get("bbox_m")}


def _nr(v):
    return NR if v is None else v


def round1(home: Path) -> list[dict]:
    """Round 1 in the page's form, from scratch/H179/results.json and scratch/H190/process.json."""
    res = jl(home / "scratch" / "H179" / "results.json")
    pro = jl(home / "scratch" / "H190" / "process.json") or []
    apts = {a["id"]: a for a in (jl(home / "scratch" / "H179" / "apartments.json") or {}).get("apartments", [])}
    if not res:
        return []
    ms = res.get("models") or {}
    if isinstance(ms, dict):          # results.json of H179: {model: {label, ...}}
        labels = {k: (v or {}).get("label", k) for k, v in ms.items()}
    else:                             # a list of [provider, model, label]
        labels = {m[1]: m[2] for m in ms if isinstance(m, list) and len(m) > 2}
    pp = {(p["apartment"], p["model"]): p for p in pro}
    out = []
    for ap in res["apartments"]:
        a = apts.get(ap["id"], {"id": ap["id"], "type": ap.get("type")})
        for model, r in ap["runs"].items():
            p = pp.get((ap["id"], model), {})
            fam = "claude" if model in ("opus", "sonnet", "haiku") else "codex"
            des = jl(home / "scratch" / "H179" / "runs" / ap["id"] / model / "result" / "V1.design.json") or {}
            ck = p.get("checks_jsonl") or []
            hab = sum(1 for t in (r.get("rooms") or {}).values() if t in HABITABLE) if r.get("rooms") else None
            n_prog = int(str(a.get("type"))[0]) if str(a.get("type"))[:1].isdigit() else None
            out.append({
                "round": "round1", "apartment": _outline(a), "model": model, "label": labels.get(model, model), "family": fam,
                "state": r.get("status"), "valid": r.get("valid"), "target": r.get("target"),
                "lines_not_met": r.get("failed_lines") if r.get("status") != "not run" else None,
                "lines_judged_by_agent": [f"{x.get('file')}:{x.get('id')}" for x in des.get("items") or [] if isinstance(x, dict) and x.get("how") == "judgement"] if des else NR,
                "furniture_score": r.get("furniture_score"), "dark_area_m2": r.get("dark_area_m2"), "hall_share": r.get("hall_share"),
                "habitable_rooms": hab, "programme_rooms": n_prog, "rooms_match_programme": (hab == n_prog) if (hab is not None and n_prog) else None,
                "total_min": p.get("total_min"),
                "phases_s": {"before_first_drawing": _nr(p.get("before_first_drawing_s")), "between": _nr(p.get("between_attempts_s")),
                             "report": _nr(p.get("report_and_finish_s")), "tools": _nr(p.get("tool_wait_union_s")), "outside": _nr(p.get("outside_stream_s"))},
                "phase_marks": NR, "drawings": p.get("drawings"), "checks": len(ck) if p else None,
                "first_check_passed": (bool(ck[0]["valid"]) if ck else None) if p else None,
                "first_check_failed_on": (ck[0].get("failed") if ck else None) if p else None,
                "tool_seconds": p.get("tool_seconds") or NR,
                "tokens": {"in": _nr(p.get("tokens_in")), "cached": _nr(p.get("tokens_cached")), "out": _nr(p.get("tokens_out")),
                           "reasoning": _nr(p.get("tokens_reasoning")) if fam == "codex" else NR, "total": _nr(p.get("tokens_total"))} if p else NR,
                "own_scripts": p.get("own_scripts", NR), "refused_calls": p.get("calls_denied", NR) if fam == "claude" else "none (Codex)",
                "report_items": p.get("report_items", NR), "report_items_by_tool": NR,
                "picture": r.get("picture"), "concept": des.get("concept") if des else None, "archive_plan_used": p.get("archive_used")})
    return out


def _from_round(defn: dict, results: list, procs: list) -> list[dict]:
    apts = {a["id"]: a for a in defn["apartments"]}
    pp = {(p["apartment"], p["model"]): p for p in procs}
    out = []
    for r in results:
        p = pp.get((r["apartment"], r["model"]), {})
        out.append({
            "round": r["round"], "apartment": _outline(apts[r["apartment"]]), "model": r["model"], "label": r["label"], "family": r["family"],
            "state": r.get("state"), "valid": r.get("valid"), "target": r.get("target"), "lines_not_met": r.get("lines_not_met"),
            "lines_judged_by_agent": r.get("lines_judged_by_agent"), "furniture_score": r.get("furniture_score"),
            "dark_area_m2": r.get("dark_area_m2"), "hall_share": r.get("hall_share"), "habitable_rooms": r.get("habitable_rooms"),
            "programme_rooms": r.get("programme_rooms"), "rooms_match_programme": r.get("rooms_match_programme"),
            "total_min": p.get("total_min"),
            "phases_s": {"before_first_drawing": _nr(p.get("before_first_drawing_s")), "between": _nr(p.get("between_s")),
                         "report": _nr(p.get("report_s")), "tools": _nr(p.get("tool_wait_s")), "outside": _nr(p.get("outside_stream_s"))} if p else NR,
            "phase_marks": p.get("phase_marks", NR), "drawings": p.get("drawings"), "checks": p.get("checks"),
            "first_check_passed": p.get("first_check_passed"), "first_check_failed_on": p.get("first_check_failed_on"),
            "tool_seconds": p.get("tool_seconds", NR), "tokens": p.get("tokens", NR), "own_scripts": p.get("own_scripts", NR),
            "refused_calls": p.get("refused_calls", NR), "report_items": r.get("report_items"), "report_items_by_tool": r.get("report_items_by_tool"),
            "picture": r.get("picture"), "concept": r.get("concept"), "archive_plan_used": False,
            **{k: r[k] for k in ("agent_model", "variant", "effort", "prompt", "first_valid") if k in r}})
    return out


def summary(runs: list[dict]) -> list[dict]:
    rows = []
    keys = []
    for r in runs:
        k = (r["round"], r["model"])
        if k not in keys:
            keys.append(k)
    for rnd, model in keys:
        rs = [r for r in runs if r["round"] == rnd and r["model"] == model and r.get("state") not in (None, "not run")]
        if not rs:
            continue
        rows.append({"round": rnd, "model": model, "label": rs[0]["label"], "n": len(rs), "valid": sum(1 for r in rs if r.get("valid") is True),
                     "median_minutes": median([r.get("total_min") for r in rs]),
                     "median_furniture_score": median([r.get("furniture_score") for r in rs]),
                     "median_dark_area_m2": median([r.get("dark_area_m2") for r in rs]),
                     "median_hall_share": median([r.get("hall_share") for r in rs])})
    return rows


def page_data(home: Path, extra: dict | None = None) -> dict:
    """All rounds: round 1 from its files, every later round from `scratch/rounds/<round>/results.json` and process.json
    (with its definition from tools/rounds/<round>.json), `extra` overriding one just aggregated."""
    runs = round1(home)
    rounds = ["round1"] if runs else []
    base = home / "scratch" / "rounds"
    seen = set(extra or {})
    for rd in sorted(p for p in base.iterdir() if p.is_dir()) if base.is_dir() else []:
        if rd.name in seen or not (rd / "results.json").is_file():
            continue
        dp = REPO / "tools" / "rounds" / f"{rd.name}.json"
        if not dp.is_file():
            continue
        defn = json.loads(dp.read_text(encoding="utf-8"))
        runs += _from_round(defn, (jl(rd / "results.json") or {}).get("runs") or [], (jl(rd / "process.json") or {}).get("runs") or [])
        rounds.append(rd.name)
    for rnd, (defn, results, procs) in (extra or {}).items():
        runs += _from_round(defn, results, procs)
        rounds.append(rnd)
    doc = {"format": "stc-round-page-data@1", "rounds": rounds,
           "note": "One list of runs over all rounds. 'not recorded' marks what a round did not record (round 1: phase marks, the "
                   "tools' own call record, the report items written by the tools; Claude reasoning tokens are never reported apart).",
           "runs": runs, "summary": summary(runs)}
    dump(base / "page_data.json", doc)
    return doc


def main(argv=None) -> int:
    import argparse
    import runner as RUN
    ap = argparse.ArgumentParser()
    ap.add_argument("round")
    ap.add_argument("--home")
    a = ap.parse_args(argv)
    defn = RUN.load_round(a.round)
    aggregate(defn, Path(a.home).resolve() if a.home else RUN.main_clone())
    return 0


if __name__ == "__main__":
    sys.exit(main())
