"""`tools/try.py` of a design or archive job (H094; SPEED.md section 5 item 5): one call checks, measures
and draws one or more plans of one apartment, the plans in parallel, and prints per plan a short summary in the edit
card's words. It replaces a `check.py`, a `measure.py` and a `picture.py` call per plan; those stay.

    python tools/try.py <apartment> <plan.json> [<plan2.json> ...]        (the sealed wrapper of the job, jobfolder.py)
    python -m stc_studio.try_tool <agent folder> <apartment> <plan> [<plan> ...]
    python -m stc_studio.try_tool --one <agent folder> <apartment> <plan> <check: 1|0>   (one plan, a worker)

Per plan, in the order given:

- a plan path is relative to the agent folder and must lie inside it; a file that is not JSON is "not read"; a drawing
  that is not a plan of the apartment (`edits.malformed`, the edit card's "Not a plan yet") is not checked and does not
  count against the check limit;
- the check limit of the apartment holds as for `check.py` (`apts/<apartment>/work/checks.jsonl`, the same drawing key,
  re-checking a drawing is free): a new drawing beyond the limit is measured and drawn, not checked
  (`CHECK LIMIT REACHED`);
- the plan is measured once (`floorplan.tools.run_measure`) and from that one run checked (`verdict.check`: the tools'
  check with the studio's verdict, so the headline says "Valid, target met" only for a plan that complies), measured
  against the ticked lines (`measure_lines`) and drawn (`picture`); the check in the edit card's form
  (`edits.check_detail`, `edits.check_summary`) gives the problems in the card's words (`problem_words`);
- written: `apts/<apartment>/work/try/<name>.json` (`studio-try@1`: the full check, the measures, the problems)
  and `<name>.png`, `<name>` the plan's path in the folder with `/` as `-` and without `.layout.json`.

The plans run in parallel as worker processes (`--one`), at most the machine's cores minus one at a time, each with
the job's time limit of one tool call; a single plan runs in this process. Exit codes: 0 every plan checked, measured
and drawn; 1 a plan not read or not a plan yet; 3 a check refused by the limit; 4 a plan stopped by the time limit
(the highest of these); 2 a wrong call (no such apartment, no plan, a path outside the folder, more than `MAX_PLANS`).
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

FORMAT = "studio-try@1"
MAX_PLANS = 12
TRY_DIR = "try"
CODE_ORDER = (4, 3, 1)          # the exit code of a call: the first of these any plan has


def workers(n: int) -> int:
    """Worker processes for `n` plans: at most the machine's cores minus one (at least one)."""
    return max(1, min(int(n), (os.cpu_count() or 2) - 1))


def stem_of(rel: str) -> str:
    """`attempts/F1-07/3.layout.json` -> `attempts-F1-07-3`."""
    s = rel.replace("\\", "/").strip("/")
    for ext in (".layout.json", ".json"):
        if s.endswith(ext):
            s = s[: -len(ext)]
            break
    return "".join(ch if ch.isalnum() or ch in "-_.@" else "-" for ch in s.replace("/", "-")) or "plan"


def _settings(root: Path) -> dict:
    return json.loads((root / "tools" / "settings.json").read_text(encoding="utf-8"))


def apartment_problem(root: Path, apt: str, S: dict) -> str | None:
    """Why `apt` is not an apartment of this job (as the other wrappers say it), or None."""
    base, at, letter = apt.partition("@")
    ok = bool(apt) and base in (S.get("apartments") or []) and (root / "apts" / apt).is_dir()
    if at:
        ok = ok and bool(S.get("walls")) and letter in ("A", "B", "C")
    if ok:
        return None
    return ("Give the apartment first: python tools/try.py <apartment> <plan.json> [<plan2.json> ...]. The apartments of this job: "
            + (", ".join(S.get("apartments") or []) or "(none)")
            + (" (an option of moved walls: <apartment>@<letter>, after python tools/walls.py try <letter>)" if S.get("walls") else ""))


def _inside(root: Path, rel: str) -> Path | None:
    try:
        p = (root / rel).resolve()
        p.relative_to(root.resolve())
        return p
    except (OSError, ValueError):
        return None


class Inputs:
    """What every plan of the call is judged with: the apartment's brief, its four files (with the project's approved
    checks, `verdict.job_files`) and the zone list in force."""

    def __init__(self, root: Path, apt: str):
        from stc.floorplan import brief as B
        from stc.floorplan import designfiles as DF
        from stc.floorplan import zones as Z
        self.root, self.apt = root, apt
        self.run = root / "apts" / apt
        self.brief = B.load(self.run / "brief.json")
        self.settings = json.loads((self.run / "tools" / "settings.json").read_text(encoding="utf-8")) \
            if (self.run / "tools" / "settings.json").is_file() else {}
        self.files = DF.load(self.run / "design") if (self.run / "design").is_dir() else DF.load(DF.master_dir())
        self.zones = Z.load_for(self.run, None)
        self.out = self.run / self.settings.get("work_dir", "work") / TRY_DIR

    def files_for(self, stem: str) -> dict:
        """The files one plan is judged with: an approved project check keeps its values beside the plan's own result,
        since the plans of a call run side by side."""
        from . import verdict as VD
        return VD.job_files(self.root, self.files, self.out / ".checks" / stem)


def _rel(root: Path, p: Path) -> str:
    try:
        return p.resolve().relative_to(root.resolve()).as_posix()
    except ValueError:
        return str(p)


def measure_targets(values: dict, files: dict) -> list[dict]:
    """The ticked lines of `measures.md`: [{id, title, where, value (the Numbers' first figure), unit, target (words),
    met (True, False or None), why}] (`edits.numbers_of`, `perf.row_target`)."""
    from stc.floorplan import designfiles as DF
    from stc.floorplan import tools as TL
    from . import edits as ED
    try:
        from . import perf as PF
        rules, head = PF.rules(), PF.headline_of
    except Exception:   # noqa: BLE001  (without the Numbers part: the values themselves)
        PF, rules, head = None, {}, None
    area = ((values.get("values") or {}).get("net-floor-area") or {}).get("area_m2")
    out = []
    for x in DF.ticked(files, "measures"):
        where, v = TL.measure_line(values, x)
        lid = DF.label(x)
        rule = rules.get(x.get("id")) if x.get("id") else None
        unit = (rule or {}).get("unit")
        row = {"id": lid, "title": ED._title(x), "where": where, "value": None, "unit": unit, "target": None, "met": None, "why": None}
        if where == "measures":
            row["value"] = head(rule, v, area) if head and rule else v
        elif where == "judge_yourself":
            row["why"] = (v or {}).get("why") if isinstance(v, dict) else v
        else:
            row["why"] = v
        t = PF.row_target(x, unit) if PF is not None else None
        if t:
            row["target"] = t.get("words") or t.get("text")
            val = row["value"]
            f = t.get("factor")
            if f is not None and isinstance(val, (int, float)) and not isinstance(val, bool):
                if t["better"] == "lower" and t.get("value") is not None:
                    row["met"] = val <= t["value"] * f + 1e-9
                elif t["better"] == "higher" and t.get("value") is not None:
                    row["met"] = val >= t["value"] * f - 1e-9
                elif t["better"] == "range" and t.get("range"):
                    row["met"] = t["range"][0] * f - 1e-9 <= val <= t["range"][1] * f + 1e-9
            elif f is None and t.get("why"):
                row["why"] = t["why"]
        out.append(row)
    return out


def try_plan(inp: Inputs, rel: str, plan: dict, checked: bool) -> dict:
    """One plan measured once, then checked (when `checked`), measured against the ticked lines and drawn; the document
    written to `work/try/<name>.json`, the picture to `<name>.png`."""
    from stc.floorplan import hallway as HW
    from stc.floorplan import tools as TL
    from . import edits as ED
    from . import problem_words as PW
    from . import verdict as VD
    t0 = time.time()
    stem = stem_of(rel)
    inp.out.mkdir(parents=True, exist_ok=True)
    files = inp.files_for(stem)
    rf, zl = VD.in_force(files, inp.zones)
    r = TL.run_measure(inp.brief, plan, zl, files=rf)     # judged under the job's ticked design rules (P2, P3)
    comp = TL.compute_measures(inp.brief, plan, r)
    vals = HW.read(TL.measure_values(inp.brief, plan, zl, run=r, comp=comp, files=rf), plan)
    doc = {"format": FORMAT, "apartment": inp.apt, "plan": rel, "checked": bool(checked), "check": None, "verdict": None,
           "problems": [], "measures": TL.measure_lines(vals, inp.files), "targets": measure_targets(vals, inp.files),
           "furniture": None, "picture": None, "picture_error": None, "seconds": None}
    if checked:
        chk = VD.check(inp.brief, plan, files, inp.zones, r, comp)      # the studio's own verdict, on the same run
        detail = ED.check_detail(r, chk)
        verdict = ED.check_summary(chk, files, detail)
        doc.update(check=chk, verdict=verdict,
                   problems=PW.problem_lines(verdict, PW.shown_names(plan), float(inp.brief.get("grid_m") or 0.625)))
        if verdict["valid"] is False and not doc["problems"]:       # a plan that does not parse: no line names it
            doc["problems"] = [{"text": x.removeprefix("FAIL "), "room": None, "title": None} for x in chk.get("failures") or []]
        fu = chk.get("furniture")
        if fu:
            names = PW.room_names(plan)
            low = sorted(((ch, x) for ch, x in (detail.get("furnisher") or {}).get("rooms", {}).items()
                          if isinstance(x, dict) and isinstance(x.get("score"), (int, float))), key=lambda cx: cx[1]["score"])[:3]
            doc["furniture"] = {"score": fu.get("score"), "every_room_complete": fu.get("every_room_complete"),
                                "lowest": [{"room": ch, "name": PW.room_short(names.get(ch, ch)), "score": x["score"]} for ch, x in low]}
    png = inp.out / f"{stem}.png"
    try:
        tmp = png.with_name(png.name + f".{os.getpid()}.tmp.png")
        TL.picture(inp.brief, plan, tmp, run=r, title=f"{inp.apt} {rel}")
        os.replace(tmp, png)
        doc["picture"] = _rel(inp.root, png)
    except Exception as e:   # noqa: BLE001  (the plan is judged without a picture)
        doc["picture_error"] = f"{type(e).__name__}: {e}"
    doc["seconds"] = round(time.time() - t0, 2)
    _dump(inp.out / f"{stem}.json", doc)
    return doc


def _dump(p: Path, obj) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(p.name + f".{os.getpid()}.tmp")
    with open(tmp, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(obj, fh, indent=1, ensure_ascii=False)
        fh.write("\n")
    os.replace(tmp, p)


# ------------------------------------------------------------------------------------------------- the summary --

def _fmt(v) -> str:
    if v is None:
        return "no value"
    if isinstance(v, bool):
        return "yes" if v else "no"
    if isinstance(v, float):
        return f"{round(v, 3):g}"
    if isinstance(v, int):
        return str(v)
    if isinstance(v, dict):
        return ", ".join(f"{k} {_fmt(x)}" for k, x in list(v.items())[:8]) + (" ..." if len(v) > 8 else "") if v else "none"
    if isinstance(v, list):
        return ", ".join(_fmt(x) for x in v[:8]) + (" ..." if len(v) > 8 else "")
    return str(v)


def summary_text(item: dict) -> str:
    """The lines printed for one plan."""
    rel, apt = item["plan"], item["apartment"]
    L = []
    state = item["state"]
    if state == "not read":
        return f"== {rel} ({apt}): NOT READ: {item['why']}"
    if state == "not a plan":
        return (f"== {rel} ({apt}): NOT A PLAN YET: {item['why']}\n   Not checked and not counted against the check limit; "
                "fix the drawing and try again.")
    if state == "time limit":
        return f"== {rel} ({apt}): TIME LIMIT: this plan took longer than {item['limit_s']:g} s and was stopped (a room with a pinch point can do this)"
    if state == "failed":
        return f"== {rel} ({apt}): THE TOOL FAILED on this plan: {item['why']}"
    doc = item["doc"]
    v = doc.get("verdict")
    if doc["checked"] and v is not None:
        from .problem_words import verdict_words
        head = verdict_words(v)
    else:
        head = "not checked: CHECK LIMIT REACHED (measured and drawn only)"
    L.append(f"== {rel} ({apt}): {head}")
    if item.get("budget"):
        L.append(f"   {item['budget']}")
    if doc["checked"] and v is not None:
        ps = doc.get("problems") or []
        if ps:
            L.append(f"   problems ({len(ps)}):")
            for p in ps:
                where = "; ".join(x for x in ((f"room {p['room']}" if p.get("room") else None), p.get("title")) if x)
                L.append(f"   - {p['text']}" + (f"  [{where}]" if where else ""))
        elif v.get("valid") is None:
            why = (doc.get("check") or {}).get("plan_problems") or (doc.get("check") or {}).get("brief_fit") or []
            L.append("   the checker did not judge this plan" + (": " + "; ".join(why) if why else ""))
        if v.get("judge"):
            L.append(f"   ticked lines no tool judges, judge them yourself: {', '.join(v['judge'])}")
    fu = doc.get("furniture")
    if fu:
        low = ", ".join(f"{x['name']} ({x['room']}) {_fmt(x['score'])}" for x in fu.get("lowest") or [])
        L.append(f"   furniture: score {_fmt(fu.get('score'))}, " + ("every room complete" if fu.get("every_room_complete") else "NOT every room complete")
                 + " (the target needs at least 90 and every room complete)" + (f"; lowest rooms {low}" if low else ""))
    rows = doc.get("targets") or []
    vals, groups = [], {"judge_yourself": [], "not_applicable": [], "not_computed": []}
    for r in rows:
        if r["where"] == "measures":
            val = _fmt(r["value"]) + (f" {r['unit']}" if r.get("unit") and isinstance(r["value"], (int, float)) else "")
            if r.get("target"):
                val += f" (target {r['target']}" + {True: ": met)", False: ": NOT MET)", None: ")"}[r.get("met")]
            vals.append(f"{r['id']} {val}")
        else:
            groups.setdefault(r["where"], []).append(r["id"])
    if vals:
        L.append("   measures: " + "; ".join(vals))
    rest = [f"{w.replace('_', ' ')}: {', '.join(ids)}" for w, ids in groups.items() if ids]
    if rest:
        L.append("   measures " + "; ".join(rest) + " (the reasons are in the JSON, `measures`)")
    pic = doc.get("picture")
    L.append(f"   full JSON: {item['json']}; picture: " + (f"{pic} (open it with the Read tool)" if pic else f"none ({doc.get('picture_error')})"))
    return "\n".join(L)


# ------------------------------------------------------------------------------------------------- the call --

def _kill(p) -> None:
    if os.name == "nt":
        subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
    else:
        p.kill()


def run_parallel(root: Path, apt: str, jobs: list[dict], limit_s: float, n_workers: int) -> None:
    """Each job {rel, checked, ...} run by a worker process (`--one`), at most `n_workers` at a time, each stopped after
    `limit_s`; sets job["doc"] or job["state"] ("time limit", "failed") and job["why"]. A worker runs the code this
    process runs (`owncode.command`, H110), not what `-I -m` finds through the venv's editable install."""
    from . import owncode as OC
    pending = list(jobs)
    running: list = []
    log_dir = root / "apts" / apt / "work" / TRY_DIR
    log_dir.mkdir(parents=True, exist_ok=True)
    while pending or running:
        while pending and len(running) < n_workers:
            j = pending.pop(0)
            log = open(log_dir / f".{stem_of(j['rel'])}.log", "w", encoding="utf-8")
            argv = OC.command(sys.executable, "stc_studio.try_tool", ["--one", root, apt, j["rel"], "1" if j["checked"] else "0"],
                              flags=("-I", "-B", "-X", "utf8"))
            p = subprocess.Popen(argv, cwd=str(root), stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                                 env=dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONDONTWRITEBYTECODE="1"))
            running.append((p, j, time.time(), log))
        time.sleep(0.05)
        for x in list(running):
            p, j, t0, log = x
            code = p.poll()
            if code is None and time.time() - t0 <= limit_s:
                continue
            if code is None:
                _kill(p)
                try:
                    p.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    pass
                j["state"] = "time limit"
            running.remove(x)
            log.close()
            if j.get("state") == "time limit":
                continue
            out = log_dir / f"{stem_of(j['rel'])}.json"
            doc = None
            try:
                doc = json.loads(out.read_text(encoding="utf-8")) if code == 0 else None
            except (OSError, ValueError):
                doc = None
            if doc is None or doc.get("plan") != j["rel"]:
                tail = (log_dir / f".{stem_of(j['rel'])}.log").read_text(encoding="utf-8", errors="replace").strip().splitlines()[-3:]
                j["state"], j["why"] = "failed", (" / ".join(tail) or f"exit code {code}")
            else:
                j["doc"] = doc


def _log_checks(inp: Inputs, jobs: list[dict]) -> None:
    """The checks of this call appended to `checks.jsonl` as `check.py` writes them (the same drawing key)."""
    log = inp.run / inp.settings.get("work_dir", "work") / "checks.jsonl"
    rows = [j for j in jobs if j.get("checked") and j.get("doc")]
    if not rows:
        return
    log.parent.mkdir(parents=True, exist_ok=True)
    with open(log, "a", encoding="utf-8", newline="\n") as fh:
        for j in rows:
            c = j["doc"].get("check") or {}
            fh.write(json.dumps({"key": j["key"], "file": j["rel"], "valid": c.get("valid"), "target": c.get("target"),
                                 "failed": [k for k, v in (c.get("rules") or {}).items() if v == "fail"], "by": "try"},
                                ensure_ascii=False) + "\n")


def _seen(inp: Inputs) -> list:
    log = inp.run / inp.settings.get("work_dir", "work") / "checks.jsonl"
    seen: list = []
    if log.is_file():
        for line in log.read_text(encoding="utf-8").splitlines():
            try:
                k = json.loads(line).get("key")
            except (json.JSONDecodeError, AttributeError):
                continue
            if k not in seen:
                seen.append(k)
    return seen


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if argv[:1] == ["--one"]:
        return _one(argv[1:])
    if not argv:
        print("usage: try_tool <agent folder> <apartment> <plan.json> [<plan2.json> ...]")
        return 2
    root = Path(argv[0]).resolve()
    apt, rels = (argv[1] if len(argv) > 1 else ""), argv[2:]
    S = _settings(root)
    why = apartment_problem(root, apt, S)
    if why:
        print(why)
        return 2
    if not rels:
        print(f"Give one or more plans: python tools/try.py {apt} <plan.json> [<plan2.json> ...] (paths in this folder, at most {MAX_PLANS}).")
        return 2
    if len(rels) > MAX_PLANS:
        print(f"At most {MAX_PLANS} plans per call; you gave {len(rels)}. Split them into two calls.")
        return 2
    t0 = time.time()
    from stc.floorplan.cli import _drawing_key
    from . import edits as ED
    inp = Inputs(root, apt)
    jobs: list[dict] = []
    for rel0 in dict.fromkeys(rels):
        rel = rel0.replace("\\", "/")
        p = _inside(root, rel)
        if p is None:
            print(f"The plan {rel0} is not inside this job's folder; give a path in this folder, such as attempts/{apt}/1.layout.json.")
            return 2
        j = {"rel": _rel(root, p), "path": p, "checked": False, "key": None, "doc": None, "state": None, "why": None, "budget": None}
        try:
            plan = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            j.update(state="not read", why=f"cannot read the plan {rel0}: {type(e).__name__}: {e}"[:300])
            jobs.append(j)
            continue
        try:
            probs = ED.malformed(inp.brief, plan, inp.zones)
        except Exception as e:   # noqa: BLE001  (a plan the check cannot read is no plan)
            probs = [f"the plan could not be read: {type(e).__name__}: {e}"]
        if probs:
            j.update(state="not a plan", why="; ".join(probs[:4]))
        else:
            j.update(plan=plan, key=_drawing_key(plan))
        jobs.append(j)
    # the check limit, as check.py counts it: a drawing checked before is free, a new one counts
    max_checks = int(inp.settings.get("max_checks") or 0)
    seen = _seen(inp)
    for j in jobs:
        if j["state"] is not None:
            continue
        if not max_checks or j["key"] in seen:
            j["checked"] = True
        elif len(seen) < max_checks:
            seen.append(j["key"])
            j["checked"] = True
    for j in jobs:
        if j["state"] is None and max_checks:
            j["budget"] = (f"checks used for {apt}: {len(seen)} of {max_checks} different drawings (re-checking a drawing is free)"
                           if j["checked"] else
                           f"CHECK LIMIT REACHED: {len(seen)} different drawings were checked for {apt} (limit {max_checks}); re-checking "
                           "one of them is free. Decide with what you have.")
    todo = [j for j in jobs if j["state"] is None]
    limit_s = float(S.get("tool_timeout_s") or 90)
    n_w = workers(len(todo))
    if len(todo) == 1:
        j = todo[0]
        try:
            j["doc"] = try_plan(inp, j["rel"], j["plan"], j["checked"])
        except Exception as e:   # noqa: BLE001
            j["state"], j["why"] = "failed", f"{type(e).__name__}: {e}"
    elif todo:
        run_parallel(root, apt, todo, limit_s, n_w)
    _log_checks(inp, jobs)
    codes = set()
    for j in jobs:
        if j["state"] is None and j.get("doc") is None:
            j["state"] = "failed"
        st = j["state"] or "done"
        j.update(state=st, apartment=apt, plan=j["rel"], limit_s=limit_s,
                 json=_rel(root, inp.out / f"{stem_of(j['rel'])}.json"))
        if st == "done":
            if not j["checked"]:
                codes.add(3)
        else:
            codes.add({"time limit": 4, "not read": 1, "not a plan": 1, "failed": 1}[st])
        print(summary_text(j))
    print(f"[tools/try.py] {len(jobs)} plan(s) of {apt} in {time.time() - t0:.1f} s"
          + (f", {min(n_w, len(todo))} at a time" if len(todo) > 1 else ""))
    return next((c for c in CODE_ORDER if c in codes), 0)


def _one(argv) -> int:
    """A worker: one plan of the call (`run_parallel`), its document written by `try_plan`."""
    root, apt, rel, checked = Path(argv[0]).resolve(), argv[1], argv[2], argv[3] == "1"
    inp = Inputs(root, apt)
    plan = json.loads((root / rel).read_text(encoding="utf-8"))
    try_plan(inp, rel, plan, checked)
    return 0


if __name__ == "__main__":
    code = main()
    sys.stdout.flush()
    sys.exit(code)
