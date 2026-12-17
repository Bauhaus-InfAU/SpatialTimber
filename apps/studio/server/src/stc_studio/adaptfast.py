"""The fast adapt task: a design job of one apartment that starts from a design (a loggia added, a room made wider, a
wall aligned) run as one short conversation.

The studio agent's standard task has the agent read about 80 KB of its folder before the first check and write a job
report and a design report after the last one; measured on the three demo edits that reading and writing was more than
half of two minutes. Here the runner does both ends itself:

- before the agent starts, `prompt` builds ONE text with everything the agent needs: the architect's words, the plan as
  it is (compact), its check now (the same tool, `try_tool`), the board with the sizes (`tools.board_text`), every
  ticked line of the design files, and three worked before-and-after examples (`prompts/adapt_fast.md`). It is the
  agent's first message, so its first turn already writes drawings;
- the agent writes two or three whole drawings to `attempts/<apt>/<n>.layout.json`, tries them in one
  `python tools/try.py` call and hands in the first valid one as `plans/<apt>/A.layout.json`;
- after the agent, `take_best` hands in the best checked drawing when the agent handed in none (it ran into its limit,
  or stopped after the try), `write_report` writes `agent/report.json` and the attempts' words from the try tool's
  results, and after the runner's own measuring `design_report` fills the design report from the check and the measures
  (`stc.floorplan.report.merge`).

One repair round (`runner.adapt_fast_steps`): when the plan handed in is not valid and time is left, the same
conversation is resumed with the check's failures (`repair_message`); the task has one time limit for all its runs
(the setting `adapt.limit_min`), and at that limit the best checked drawing is kept instead of nothing.

What the agent no longer judges in writing is said in the report the architect reads (`NOT_JUDGED`): the tools checked
the plan; ticked lines no tool covers were not judged.

Where it applies (`applies`, asked at confirm): kind design, no walls, no review, exactly one apartment whose start is
a design (not `new`, not `differ`), on an agent entry with `fast_adapt: true`, with the setting `adapt.fast` on. Every
other job keeps the studio agent's standard path. The job folder is the standard one (tools sealed, same permissions);
only the first message and the three steps above differ.
"""
from __future__ import annotations

import json
import shutil
from pathlib import Path

from . import agentset as AS
from . import queue as Q

TEMPLATE = Path(__file__).resolve().parent / "prompts" / "adapt_fast.md"
INLINE_MAX = 24000          # characters of a first message passed on the command line; a longer one is read from prompt.md
POINTER = "Your task is in prompt.md in this folder. Read it and follow it; read nothing else first."
NOT_JUDGED = "Checked by the tools; lines without a tool were not judged."
BY = "studio (fast adapt)"


def settings_of() -> dict:
    """The `adapt_fast` block of a job's record, frozen at confirm."""
    return {"limit_min": float(AS.get("adapt.limit_min")), "repair_rounds": int(AS.get("adapt.repair_rounds")),
            "max_checks": int(AS.get("adapt.max_checks")), "prompt": "adapt_fast"}


def applies(job: dict, ad: dict, apts: list, walls: bool) -> bool:
    """Whether the job runs as the fast adapt task (the module's text)."""
    if job.get("kind") != "design" or walls or job.get("review") or ad.get("fast_adapt") is not True:
        return False
    if len(apts) != 1 or apts[0].get("start") in (None, "new", "differ") or not apts[0].get("base"):
        return False
    return bool(AS.get("adapt.fast"))


def is_on(job: dict) -> bool:
    return isinstance(job.get("adapt_fast"), dict) and job.get("kind") == "design"


def apt_of(job: dict) -> str:
    return (job.get("apartments") or [{}])[0].get("id") or ""


# ------------------------------------------------------------------------------------------------- the prompt --

def plan_text(plan: dict) -> str:
    """The plan as compact JSON a person can read: one grid row, one door and one legend per line; the stored source
    (where a design came from) is left out, the adapted plan gets its own."""
    keep = {k: v for k, v in plan.items() if k not in ("source", "grid", "doors", "open", "legend")}
    L = ["{"]
    for k, v in keep.items():
        L.append(f" {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)},")
    L.append(' "legend": ' + json.dumps(plan.get("legend") or {}, ensure_ascii=False) + ",")
    L.append(' "grid": [')
    rows = [str(r) for r in plan.get("grid") or []]
    L += [f"  {json.dumps(r)}{',' if i < len(rows) - 1 else ''}" for i, r in enumerate(rows)]
    L.append(" ],")
    for key in ("doors", "open"):
        items = [x for x in plan.get(key) or []]
        if key == "open" and not items and "open" not in plan:
            continue
        L.append(f' "{key}": [')
        L += [f"  {json.dumps(x, ensure_ascii=False)}{',' if i < len(items) - 1 else ''}" for i, x in enumerate(items)]
        L.append(" ],")
    L[-1] = L[-1].rstrip(",")
    L.append("}")
    return "\n".join(L)


def base_plan(d: Path, job: dict) -> tuple[str, dict]:
    """(name, plan) of the design the job starts from, as the job folder holds it (`apts/<apt>/existing/`)."""
    apt = apt_of(job)
    ex = d / "agent" / "apts" / apt / "existing"
    files = sorted(ex.glob("*.layout.json")) if ex.is_dir() else []
    if not files:
        raise FileNotFoundError(f"the job folder holds no design to start from for {apt}")
    f = files[0]
    return f.name[: -len(".layout.json")], json.loads(f.read_text(encoding="utf-8"))


def check_text(doc: dict) -> str:
    """The try tool's result of one drawing in the words the agent will see again after its own try."""
    from . import problem_words as PW
    L = [PW.verdict_words(doc.get("verdict") or doc.get("check"))]
    for p in doc.get("problems") or []:
        L.append(f"- {p.get('text')}" + (f"  [{p.get('title')}]" if p.get("title") else ""))
    fu = doc.get("furniture") or {}
    if fu.get("score") is not None:
        low = ", ".join(f"{x['name']} ({x['room']}) {x['score']:g}" for x in fu.get("lowest") or [])
        L.append(f"Furniture score {fu['score']:g}, " + ("every room complete" if fu.get("every_room_complete") else "NOT every room complete")
                 + (f"; lowest rooms {low}" if low else "") + ".")
    return "\n".join(L)


def lines_text(files: dict) -> str:
    from stc.floorplan import designfiles as DF
    L = []
    for sec in ("criteria", "goals", "strategies"):
        rows = DF.ticked(files, sec)
        if rows:
            L.append(f"{sec.capitalize()}:")
            L += [f"- {' '.join(str(x.get('text') or '').split())} ({DF.label(x)})" for x in rows]
    return "\n".join(L) or "(no ticked line)"


def message_of(job: dict) -> str:
    parts = [(job.get("summary") or "").strip(), (job.get("instructions") or "").strip()]
    return "\n\n".join(x for x in parts if x) or "Adapt this apartment's plan."


def prompt(d: Path, job: dict) -> str:
    """The whole task as one text (the module's text); also written to `agent/prompt.md`. The plan's check is made
    here with the try tool's own function, outside the agent's check limit."""
    from stc.floorplan import tools as TL
    from . import try_tool as TT
    d = Path(d)
    apt = apt_of(job)
    name, plan = base_plan(d, job)
    inp = TT.Inputs(d / "agent", apt)
    try:
        doc = TT.try_plan(inp, f"apts/{apt}/existing/{name}.layout.json", plan, True)
        check = check_text(doc)
    except Exception as e:   # noqa: BLE001  (a plan the tools cannot judge now: the agent's own try says why)
        check = f"(the check of the accepted plan could not be made here: {type(e).__name__}: {e})"
    af = job.get("adapt_fast") or {}
    sub = {"apt": apt, "message": message_of(job), "base": str(plan.get("variant") or name), "shape_id": str(plan.get("shape_id") or ""),
           "plan": plan_text(plan), "check": check, "board": TL.board_text(inp.brief, inp.zones), "lines": lines_text(inp.files),
           "max_checks": str(int((job.get("limits") or {}).get("max_checks") or af.get("max_checks") or 5)),
           "limit_min": f"{float((job.get('limits') or {}).get('agent_min') or af.get('limit_min') or 4):g}",
           "grid_m": f"{float(inp.brief.get('grid_m') or 0.625):g}"}
    text = TEMPLATE.read_text(encoding="utf-8")
    for k, v in sub.items():
        text = text.replace("{{" + k + "}}", v)
    (d / "agent" / "prompt.md").write_bytes(text.encode("utf-8"))
    return text


def first_message(d: Path, job: dict) -> str:
    """What the agent is started with: the whole task, or the pointer to `prompt.md` when it is too long for a command line."""
    text = prompt(d, job)
    return text if len(text) <= INLINE_MAX else POINTER


# ---------------------------------------------------------------------------------------- after the agent's run --

def tried(d: Path, job: dict) -> list[dict]:
    """Every drawing of the agent the try tool judged, in the order of its attempt number: [{n, file, doc, valid,
    target, problems}] (`apts/<apt>/work/try/attempts-<apt>-<n>.json`; a drawing whose file is gone is left out)."""
    apt = apt_of(job)
    agent = Path(d) / "agent"
    out = []
    adir = agent / "attempts" / apt
    for f in sorted(adir.glob("*.layout.json")) if adir.is_dir() else []:
        stem = f.name[: -len(".layout.json")]
        if not stem.isdigit():
            continue
        doc = Q.load(agent / "apts" / apt / "work" / "try" / f"attempts-{apt}-{stem}.json")
        if not isinstance(doc, dict) or not isinstance(doc.get("check"), dict):
            continue
        try:                                   # the result counts only for the drawing as it is now
            if f.stat().st_mtime > (agent / "apts" / apt / "work" / "try" / f"attempts-{apt}-{stem}.json").stat().st_mtime + 1:
                continue
        except OSError:
            continue
        c = doc["check"]
        out.append({"n": int(stem), "file": f, "doc": doc, "valid": c.get("valid") is True, "target": c.get("target") is True,
                    "problems": len(doc.get("problems") or [])})
    return sorted(out, key=lambda r: r["n"])


def best(rows: list[dict]) -> dict | None:
    """The best checked drawing: valid and on target first, then valid, then the fewest problems; the earliest of equals."""
    return min(rows, key=lambda r: (not (r["valid"] and r["target"]), not r["valid"], r["problems"], r["n"])) if rows else None


def take_best(d: Path, job: dict, run: dict) -> dict | None:
    """When the agent handed in no plan, its best checked drawing is handed in for it (at a time limit, or when it
    ended after the try): copied to `plans/<apt>/A.layout.json`. Returns the row taken, or None (a plan was handed in,
    or nothing was checked). Recorded in `run["adapt_fast"]`."""
    d = Path(d)
    apt = apt_of(job)
    rec = run.setdefault("adapt_fast", {})
    dst = d / "agent" / "plans" / apt / "A.layout.json"
    if dst.is_file():
        rec.setdefault("handed_in", "agent")           # asked a second time: who handed it in stays as recorded
        return None
    row = best(tried(d, job))
    if row is None:
        rec["handed_in"] = None
        return None
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(row["file"], dst)
    rec.update(handed_in="studio", taken_attempt=row["n"], taken_valid=row["valid"], taken_target=row["target"])
    return row


def _attempt_words(row: dict) -> dict:
    doc = row["doc"]
    concept = ""
    try:
        concept = str(json.loads(row["file"].read_text(encoding="utf-8")).get("concept") or "")
    except (OSError, ValueError):
        pass
    probs = "; ".join(str(p.get("text")) for p in (doc.get("problems") or [])[:4])
    fu = doc.get("furniture") or {}
    good = "Valid, target met" if row["valid"] and row["target"] else ("Valid" if row["valid"] else None)
    if good and fu.get("score") is not None:
        good += f"; furniture score {fu['score']:g}"
    return {"n": row["n"], "tried": concept or f"drawing {row['n']}", "worked": good,
            "did_not_work": probs or (None if row["valid"] and row["target"] else "target not met")}


def write_report(d: Path, job: dict, run: dict, step: dict, failed: str | None = None) -> dict:
    """`agent/report.json` written by the studio from the try tool's results and the agent's last words: what was
    asked, the plan handed in, every drawing tried with its verdict (`attempts`, which the sheet shows), and the plain
    sentence on what was not judged."""
    d = Path(d)
    apt = apt_of(job)
    rows = tried(d, job)
    rec = run.get("adapt_fast") or {}
    has_plan = (d / "agent" / "plans" / apt / "A.layout.json").is_file()
    said = (step.get("final") or "").strip()
    done, worked, dnw = [], [], []
    if has_plan:
        who = "the studio took the best checked drawing" if rec.get("handed_in") == "studio" else "handed in by the agent"
        rr = int(rec.get("repair_rounds") or 0)
        done.append({"apartment": apt, "what": f"the accepted design adapted ({who}; {len(rows)} drawing{'s' if len(rows) != 1 else ''} tried"
                                               + (f"; {rr} repair round{'s' if rr != 1 else ''}" if rr else "") + ")",
                     "plans": ["A"]})
    else:
        dnw.append({"what": f"{apt}: no plan", "why": failed or "no drawing was handed in and none was checked"})
    for r in rows:
        w = _attempt_words(r)
        if w["worked"]:
            worked.append(f"Drawing {r['n']}: {w['tried']} ({w['worked']})")
        else:
            dnw.append({"what": f"Drawing {r['n']}: {w['tried']}", "why": w["did_not_work"] or "not valid"})
    if failed and has_plan:
        dnw.append({"what": "the agent's run", "why": failed})
    summary = " ".join(x for x in (said, NOT_JUDGED) if x)
    rep = {"asked": message_of(job), "done": done, "worked": worked, "did_not_work": dnw, "summary": summary,
           "attempts": {apt: [_attempt_words(r) for r in rows]} if rows else {}, "written_by": BY, "not_judged": NOT_JUDGED}
    Q.dump(d / "agent" / "report.json", rep)
    return rep


def design_report(d: Path, job: dict, run: dict, step: dict, plans: dict) -> None:
    """After the runner measured the plan: `result/plans/<apt>/A.design.json` filled from the check and the measures
    (`report.merge`), with the plan's own `concept`, the agent's last words as `message`, and the ticked lines no tool
    covers named as not judged (`left_open`, `not_judged`)."""
    from stc.floorplan import designfiles as DF
    from stc.floorplan import report as RP
    d = Path(d)
    files = DF.load(d / "agent" / "design")
    for apt, ks in plans.items():
        for k in ks:
            base = d / "result" / "plans" / apt
            check, plan = Q.load(base / f"{k}.check.json"), Q.load(base / f"{k}.layout.json")
            if not isinstance(check, dict) or not isinstance(plan, dict):
                continue
            own = {"concept": str(plan.get("concept") or ""), "message": (step.get("final") or "").strip()}
            des = RP.merge(own, check, Q.load(base / f"{k}.measures.json"), files, brief_id=plan.get("shape_id"), variant=k,
                           agent={"kind": (job.get("agent") or {}).get("name"), "model": (job.get("agent") or {}).get("model")})
            des["not_judged"] = NOT_JUDGED
            des["written_by"] = BY
            Q.dump(base / f"{k}.design.json", des)
            run.setdefault("adapt_fast", {})[f"{apt}/{k}"] = {"valid": check.get("valid"), "target": check.get("target"),
                                                             "by_tool": len(des.get("filled_by_tool") or []),
                                                             "left_open": list(des.get("left_open") or [])}
            rep = Q.load(d / "result" / "report.json")
            if isinstance(rep, dict) and rep.get("written_by") == BY and des.get("left_open"):
                rep["not_judged_lines"] = list(des["left_open"])       # the report the architect reads names them
                rep["summary"] = (str(rep.get("summary") or "") + " Not judged: " + ", ".join(des["left_open"]) + ".").strip()
                Q.dump(d / "result" / "report.json", rep)


# ------------------------------------------------------------------------------------------- the repair round --

MIN_REPAIR_S = 45.0         # a repair round is started only with at least this much of the task's time left
OVERRULED = "Not met on the architect's word:"


def plan_file(d: Path, job: dict) -> Path:
    return Path(d) / "agent" / "plans" / apt_of(job) / "A.layout.json"


def judge(d: Path, job: dict) -> dict | None:
    """The plan handed in, judged by the try tool's own function (the same check the runner's measuring makes later; it
    does not count against the agent's check limit); None when there is no plan or it cannot be read as one."""
    from . import try_tool as TT
    apt = apt_of(job)
    f = plan_file(d, job)
    try:
        plan = json.loads(f.read_text(encoding="utf-8"))
        return TT.try_plan(TT.Inputs(Path(d) / "agent", apt), f"plans/{apt}/A.layout.json", plan, True)
    except Exception:   # noqa: BLE001  (no plan, or one the tools cannot read: nothing to repair from)
        return None


def is_valid(doc: dict | None) -> bool:
    return isinstance(doc, dict) and (doc.get("check") or {}).get("valid") is True


def overruled(step: dict, doc: dict) -> bool:
    """The agent said that the one line not met is not met on the architect's word (the task's step 3): no repair round."""
    failed = (doc.get("verdict") or {}).get("failed") or []
    return OVERRULED.lower() in (step.get("final") or "").lower() and len(failed) <= 1


def repair_message(d: Path, job: dict, doc: dict, left_s: float) -> str:
    """The next message of the same conversation: what the studio measured on the plan handed in, and what to do once."""
    apt = apt_of(job)
    adir = Path(d) / "agent" / "attempts" / apt
    ns = [int(f.name.split(".")[0]) for f in adir.glob("*.layout.json") if f.name.split(".")[0].isdigit()] if adir.is_dir() else []
    n = max(ns, default=0) + 1
    return (f"The studio measured the plan you handed in (`plans/{apt}/A.layout.json`). It is not valid yet:\n\n{check_text(doc)}\n\n"
            f"Repair it once. Write the corrected whole drawing as `attempts/{apt}/{n}.layout.json`, try it with one command, "
            f"`python tools/try.py {apt} attempts/{apt}/{n}.layout.json`, and when it is valid write it unchanged to "
            f"`plans/{apt}/A.layout.json`. Keep what the architect asked for and change nothing else. If the plan cannot be both "
            f"valid and what the architect asked for, leave it as it is and end with a line that starts `{OVERRULED}` and names the "
            f"line that collides. About {max(int(left_s), 0)} seconds are left; end with two sentences for the architect.")


def top_attempt(d: Path, job: dict) -> int:
    return max((r["n"] for r in tried(d, job)), default=0)


def take_repaired(d: Path, job: dict, run: dict, since_n: int) -> dict | None:
    """After a repair round that ended without a new plan (its limit, or the agent stopped after the try): a valid
    drawing it tried in that round replaces the plan that was not valid. Returns the row taken, or None."""
    rows = [r for r in tried(d, job) if r["n"] > since_n and r["valid"]]
    row = best(rows)
    if row is None:
        return None
    shutil.copyfile(row["file"], plan_file(d, job))
    run.setdefault("adapt_fast", {}).update(handed_in="studio", taken_attempt=row["n"], taken_valid=True, taken_target=row["target"])
    return row
