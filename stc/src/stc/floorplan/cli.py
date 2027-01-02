"""`stc floorplan ...`: one design run per apartment (design, start, status, stop) and the tools of a run folder (board,
check, measure, picture, compare, similar, reuse), plus a brief from an archive shape record (brief) and the agent list (agents)."""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

COMMANDS = [
    ("design", "prepare a design run (brief, four files, message, agent, mode) and run the designer, the reviewer and the measures"),
    ("start", "run a prepared (queued) design run"),
    ("status", "the status of a design run"),
    ("stop", "stop a design run (only its own processes)"),
    ("board", "the brief board of a brief or run folder, as text and picture"),
    ("check", "the plan checker on one plan, with the ticked lines it covered and those it could not"),
    ("measure", "every measure of one plan as JSON, keyed by the measures file's ids"),
    ("picture", "a picture of one plan"),
    ("cells", "how many grid squares a room needs: a room type, an area or a rectangle of squares, inside the walls (free)"),
    ("compare", "the lines where a design report and a review report differ"),
    ("report", "fill the design report of a plan with the items of every line a tool judges or reports (H193)"),
    ("similar", "the archive's interiors most similar to a brief, placed on its outline, to pick and place or adapt (AP15)"),
    ("reuse", "designs of the archive and the project on the brief's outline, judged with the tools, filtered by conditions (AP22)"),
    ("brief", "write the brief of an archive shape record"),
    ("agents", "list the design agents of the adapter list"),
]


def _out(obj, as_json: bool, text: str | None = None) -> None:
    if as_json or text is None:
        print(json.dumps(obj, indent=1, ensure_ascii=False))
    else:
        print(text)


def _src(a) -> tuple[dict, Path | None, dict | None]:
    """(brief, run folder or None, tools/settings.json or None) from --run or --brief."""
    from . import brief as B
    run = Path(a.run).resolve() if getattr(a, "run", None) else None
    if getattr(a, "brief", None):
        b = B.load(a.brief)
    elif run is not None:
        b = B.load(run / "brief.json")
    else:
        raise SystemExit("give --run <run folder> or --brief <brief.json>")
    st = None
    if run is not None and (run / "tools" / "settings.json").is_file():
        st = json.loads((run / "tools" / "settings.json").read_text(encoding="utf-8"))
    return b, run, st


def _work(run: Path | None, st: dict | None) -> Path | None:
    return (run / (st or {}).get("work_dir", "work")) if run is not None else None


def _files(a, run):
    from . import designfiles as DF
    if getattr(a, "design", None):
        return DF.load(a.design)
    if run is not None and (run / "design").is_dir():
        return DF.load(run / "design")
    return DF.load(DF.master_dir())


def _zones(a, run):
    """The zone list in force (zones.find): --zones, else <run>/zones.md, else the studio job's, else the master copy."""
    from . import zones as Z
    return Z.load_for(run, getattr(a, "zones", None))


def _plan(path) -> dict:
    p = Path(path)
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as e:
        raise SystemExit(f"cannot read the plan {p}: {e}")


def _drawing_key(plan: dict) -> str:
    d = {"grid": plan.get("grid"), "legend": plan.get("legend"), "doors": plan.get("doors") or []}
    return hashlib.sha256(json.dumps(d, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()[:16]


# ------------------------------------------------------------------------------------------------------- tools ---

def _board(a) -> int:
    from . import tools as TL
    b, run, st = _src(a)
    print(TL.board_text(b, _zones(a, run)))
    if a.png:
        p = Path(a.png)
        if run is not None and not p.is_absolute():
            p = Path.cwd() / p
        print(f"picture: {TL.board_png(b, p)}")
    return 0


ATTEMPTS = "checked"        # H198: <work>/checked/<n>_<key>.json, every different drawing as it was checked


def _keep_attempt(wd: Path, log: Path, key: str | None, plan) -> str | None:
    """Keep a copy of a drawing the first time it is checked (H198: an agent overwrites its attempt files, so the first
    valid drawing could not be compared with the one handed in); the copy's path relative to the work folder, or the
    earlier copy's for a drawing checked before. None without a drawing key."""
    if key is None or not isinstance(plan, dict):
        return None
    d = wd / ATTEMPTS
    old = sorted(d.glob(f"*_{key}.json")) if d.is_dir() else []
    if old:
        return f"{ATTEMPTS}/{old[0].name}"
    d.mkdir(parents=True, exist_ok=True)
    n = len(list(d.glob("*.json"))) + 1
    p = d / f"{n:02d}_{key}.json"
    with open(p, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(plan, indent=1, ensure_ascii=False) + "\n")
    return f"{ATTEMPTS}/{p.name}"


def _check(a) -> int:
    from . import compliance as CO
    from . import tools as TL
    from . import zone_gate as ZG
    b, run, st = _src(a)
    plan = _plan(a.plan)
    wd = _work(run, st)
    key = _drawing_key(plan) if isinstance(plan, dict) else None
    log = wd / "checks.jsonl" if wd is not None else None
    if log is not None and st and st.get("max_checks"):
        seen = []
        if log.is_file():
            for line in log.read_text(encoding="utf-8").splitlines():
                try:
                    k = json.loads(line).get("key")
                except json.JSONDecodeError:
                    continue
                if k not in seen:
                    seen.append(k)
        if key not in seen and len(seen) >= int(st["max_checks"]):
            print(f"CHECK LIMIT REACHED: {len(seen)} different drawings were checked in this folder (limit {st['max_checks']}); "
                  "re-checking one of them is free. Decide with what you have.")
            return 3
    import datetime as dt
    import time
    t0 = time.time()
    files = _files(a, run)
    c = ZG.gate(TL.check_plan(b, plan, files, zones=CO.zones_in_force(files, _zones(a, run))))      # TARGET counts the zones
    if log is not None:
        log.parent.mkdir(parents=True, exist_ok=True)
        copy = _keep_attempt(wd, log, key, plan)
        with open(log, "a", encoding="utf-8", newline="\n") as fh:      # `at`, `t` and `seconds`: the recording of H193
            fh.write(json.dumps({"key": key, "file": str(Path(a.plan)), "valid": c["valid"], "target": c["target"],
                                 "failed": [k for k, v in c["rules"].items() if v == "fail"],
                                 "at": dt.datetime.fromtimestamp(t0).isoformat(timespec="seconds"), "t": round(t0, 3),
                                 "seconds": round(time.time() - t0, 3), "copy": copy,
                                 "furniture_score": (c.get("furniture") or {}).get("score")}, ensure_ascii=False) + "\n")
    _out(c, a.json, ZG.check_text(c))
    return 0


def _measure(a) -> int:
    from . import tools as TL
    b, run, st = _src(a)
    m = TL.measure_plan(b, _plan(a.plan), _files(a, run), zones=_zones(a, run))
    if a.out:
        p = Path(a.out)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(m, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"measures written to {p}")
        if m["not_computed"]:
            print("not computed: " + "; ".join(f"{k}: {v}" for k, v in m["not_computed"].items()))
        if m["judge_yourself"]:
            print("judge yourself: " + "; ".join(f"{k}: {v['why']}" for k, v in m["judge_yourself"].items()))
    else:
        print(json.dumps(m, indent=1, ensure_ascii=False))
    return 0


def _picture(a) -> int:
    from . import tools as TL
    b, run, st = _src(a)
    plan = _plan(a.plan)
    out = a.out
    if not out:
        wd = _work(run, st) or Path.cwd()
        out = wd / (Path(a.plan).name.replace(".layout.json", "").replace(".json", "") + ".png")
    from . import zone_picture as ZP
    print(f"picture: {ZP.picture(b, plan, out, zones=_zones(a, run))}")
    return 0


def _cells(a) -> int:
    from . import cells as CE
    b, run = None, None
    note = None
    try:
        b, run, _st = _src(a)
    except SystemExit:
        b = None                      # no brief: every room type, no apartment type
    except Exception as e:            # noqa: BLE001  (a brief the tools cannot read: answer without it)
        run = Path(a.run).resolve() if getattr(a, "run", None) else None
        note = f"(the brief could not be read, so no apartment type is known: {e})"
    ans = CE.answer(a.what, files=_files(a, run), brief=b, apt=a.type, area=a.area, width=a.width, zt=_zones(a, run))
    if note:
        ans["lines"].insert(0, note)
    _out(ans, a.json, CE.text(ans))
    return 0


def _compare(a) -> int:
    from . import designfiles as DF
    from . import tools as TL
    d = json.loads(Path(a.design_report).read_text(encoding="utf-8")) if Path(a.design_report).is_file() else None
    r = json.loads(Path(a.review_report).read_text(encoding="utf-8")) if Path(a.review_report).is_file() else None
    c = TL.compare_reports(d, r, DF.load(a.design) if a.design else None)
    print(json.dumps(c, indent=1, ensure_ascii=False))
    return 0


def _design_report(a) -> int:
    """`report`: the design report of the plan filled by the tools (report.merge), written to plans/<variant>.design.json
    of the run folder (or --out), with the lines left to the agent printed."""
    from . import report as RP
    from . import tools as TL
    b, run, st = _src(a)
    plan = _plan(a.plan)
    files = _files(a, run)
    zt = _zones(a, run)
    r = TL.run_measure(b, plan, zt, files=files)
    comp = TL.compute_measures(b, plan, r)
    c = TL.check_plan(b, plan, files, run=r, comp=comp, zones=zt)
    m = TL.measure_plan(b, plan, files, run=r, comp=comp, zones=zt)
    var = plan.get("variant") or (st or {}).get("variant") or "V1"
    out = Path(a.out) if a.out else ((run / "plans" / f"{var}.design.json") if run is not None else None)
    own = None
    if out is not None and out.is_file():
        try:
            own = json.loads(out.read_text(encoding="utf-8-sig"))
        except json.JSONDecodeError as e:
            print(f"error: {out} is not valid JSON ({e}); fix it and call again", file=sys.stderr)
            return 2
    rep = RP.merge(own, c, m, files, brief_id=b.get("id"), variant=var)
    if out is not None:
        out.parent.mkdir(parents=True, exist_ok=True)
        with open(out, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(json.dumps(rep, indent=1, ensure_ascii=False) + "\n")
        print(f"design report written to {out}")
    _out(rep, a.json, RP.text(rep, RP.left_to_agent(c, files)))
    return 0


def _similar(a) -> int:
    from .. import config
    from . import similar as SM
    say = (lambda s: print(s, file=sys.stderr, flush=True))
    try:
        if a.build_index:
            doc = SM.load_index(a.archive_home, log=say)
            print(f"similarity index: {doc.get('path')} ({doc['counts']['indexed']} placements; built {doc['built']} in {doc['build_s']} s)")
            if not (a.run or a.brief):
                return 0
        run = Path(a.run).resolve() if a.run else None
        if a.brief:
            b = SM.load_brief(a.brief)
        elif run is not None:
            b = SM.load_brief(run / "brief.json")
        else:
            print("error: give --run <run folder> or --brief <brief.json> (or --build-index alone)", file=sys.stderr)
            return 2
        st = None
        if run is not None and (run / "tools" / "settings.json").is_file():
            st = json.loads((run / "tools" / "settings.json").read_text(encoding="utf-8"))
        out = Path(a.out) if a.out else (_work(run, st) / "similar" if run is not None else
                                         config.scratch_dir() / "similar" / "".join(ch if ch.isalnum() or ch in "-_" else "_" for ch in str(b.get("id"))))
        types = [t.strip() for t in a.types.split(",") if t.strip()] if a.types else None
        res = SM.search(b, a.archive_home, n=a.n, types=types, neighbour_types=a.neighbour_types, judge=a.judge, out_dir=out,
                        pictures=not a.no_pictures, log=say)
    except SM.SimilarError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    _out(res, a.json, SM.text(res))
    return 0


def _setting_file(v, bases):
    """A setting naming a file (absolute, or relative to one of `bases`) or holding the object itself."""
    if v is None or isinstance(v, (dict, list)):
        return v
    for b in bases:
        q = Path(v) if Path(v).is_absolute() else Path(b) / v
        if q.is_file():
            return json.loads(q.read_text(encoding="utf-8"))
    raise SystemExit(f"the file {v} named in tools/settings.json does not exist")


def reuse_inputs(run: Path | None, st: dict | None) -> dict:
    """What `reuse` reads from a run folder (ARCHIVE.md section 1.5): `reuse_conditions`, `reuse_designs` and
    `archive_home` from the apartment's `tools/settings.json`, else the job's (`apts/<apt>` in a studio job folder), else
    the job's frozen `conditions.json` and `project_designs.json`; without any, the archive only with the default
    conditions."""
    out = {"conditions": None, "designs": [], "home": None, "from": "defaults (archive only)"}
    if run is None:
        return out
    job = run.parent.parent if run.parent.name == "apts" else None
    jst = None
    if job is not None and (job / "tools" / "settings.json").is_file():
        jst = json.loads((job / "tools" / "settings.json").read_text(encoding="utf-8"))
    bases = [run] + ([job] if job is not None else [])
    for src in (st or {}, jst or {}):
        if any(k in src for k in ("reuse_conditions", "reuse_designs", "archive_home")):
            out["conditions"] = _setting_file(src.get("reuse_conditions"), bases)
            d = _setting_file(src.get("reuse_designs"), bases)
            out["designs"] = (d.get("designs") if isinstance(d, dict) else d) or []
            out["home"] = src.get("archive_home")
            out["from"] = "tools/settings.json"
            if out["conditions"] is None and job is not None and (job / "conditions.json").is_file():
                out["conditions"] = json.loads((job / "conditions.json").read_text(encoding="utf-8"))
            if not out["designs"] and "reuse_designs" not in src and job is not None and (job / "project_designs.json").is_file():
                d = json.loads((job / "project_designs.json").read_text(encoding="utf-8"))
                out["designs"] = (d.get("designs") if isinstance(d, dict) else d) or []
            return out
    if job is not None and ((job / "conditions.json").is_file() or (job / "project_designs.json").is_file()):
        c = json.loads((job / "conditions.json").read_text(encoding="utf-8")) if (job / "conditions.json").is_file() else None
        d = json.loads((job / "project_designs.json").read_text(encoding="utf-8")) if (job / "project_designs.json").is_file() else []
        out.update(conditions=c, designs=(d.get("designs") if isinstance(d, dict) else d) or [],
                   **{"from": "the job's conditions.json and project_designs.json"})
    return out


def _reuse(a) -> int:
    from . import reuse as RU
    from . import brief as B
    say = (lambda s: print(s, file=sys.stderr, flush=True))
    run = Path(a.run).resolve() if a.run else None
    if a.brief:
        b = B.load(a.brief)
    elif run is not None:
        b = B.load(run / "brief.json")
    else:
        print("error: give --run <run folder> or --brief <brief.json>", file=sys.stderr)
        return 2
    st = None
    if run is not None and (run / "tools" / "settings.json").is_file():
        st = json.loads((run / "tools" / "settings.json").read_text(encoding="utf-8"))
    got = reuse_inputs(run, st)
    cond = json.loads(Path(a.conditions).read_text(encoding="utf-8")) if a.conditions else got["conditions"]
    if isinstance(cond, dict) and isinstance(cond.get("conditions"), dict):
        cond = cond["conditions"]
    designs = got["designs"]
    if a.designs:
        d = json.loads(Path(a.designs).read_text(encoding="utf-8"))
        designs = (d.get("designs") if isinstance(d, dict) else d) or []
    home = a.archive_home or got["home"]
    out = Path(a.out) if a.out else (_work(run, st) / "reuse" if run is not None else None)
    try:
        res = RU.search(b, conditions=cond, project_designs=designs, files=_files(a, run), zones=_zones(a, run), home=home,
                        n=a.n, limit_eval=a.limit_eval, out_dir=out, pictures=not a.no_pictures, log=say)
    except RU.ReuseError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    _out(res, a.json, RU.text(res) + (f"\nfiles: {out}" if out is not None else ""))
    return 0


def _brief(a) -> int:
    from . import brief as B
    b = B.from_archive(a.shape, a.archive_home, record=a.name)
    text = json.dumps(b, indent=1, ensure_ascii=False) + "\n"
    if a.out:
        Path(a.out).parent.mkdir(parents=True, exist_ok=True)
        Path(a.out).write_text(text, encoding="utf-8")
        print(f"brief written to {a.out}")
    else:
        print(text, end="")
    return 0


def _agents(a) -> int:
    from . import agents as AG
    doc = AG.load(a.agents)
    for name, ad in doc["agents"].items():
        print(f"{name}: {ad.get('label', '')} (kind {ad['kind']}, models {ad.get('models') or '-'}, default {AG.default_model(dict(ad, name=name))}, "
              f"confirmation {'required' if ad.get('needs_confirmation') else 'not required'})")
    print(f"(list: {doc['path']})")
    return 0


# --------------------------------------------------------------------------------------------------------- runs ---

def _design(a) -> int:
    from . import agents as AG
    from . import run as RN
    msg = a.message
    if a.message_file:
        msg = Path(a.message_file).read_text(encoding="utf-8")
    try:
        run = RN.prepare(a.out, brief_path=a.brief_file, design_dir=a.design, message=msg, mode=a.mode, existing=a.existing or (),
                         adapt=a.adapt, instructions=a.instructions, variant=a.variant, agent=a.agent, model=a.model,
                         reviewer_agent=a.reviewer_agent, reviewer_model=a.reviewer_model, agents_file=a.agents, confirm=a.confirm,
                         no_review=a.no_review, max_checks=a.max_checks, tool_timeout_s=a.tool_timeout_s, agent_timeout_min=a.timeout_min,
                         archive_lookup=not a.no_archive_lookup, prompt=a.prompt, effort=a.effort,
                         furniture_set=getattr(a, "furniture_set", None))
    except AG.ConfirmationNeeded as e:
        print(f"refused: {e}", file=sys.stderr)
        return 5
    except (RN.RunError, AG.AgentError, FileExistsError, FileNotFoundError, ValueError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    print(f"prepared {run['brief_id']} {run['variant']} ({run['mode']}) in {Path(a.out).resolve()}; designer {run['agents']['designer']['name']} "
          f"{run['agents']['designer']['model']}, "
          + (f"reviewer {run['agents']['reviewer']['name']} {run['agents']['reviewer']['model']}" if "reviewer" in run["agents"] else "no review"))
    if run["brief_fit"]:
        print("note: the archive's tools cannot read this brief: " + "; ".join(run["brief_fit"]))
    if a.prepare_only:
        print("status: queued (start it with `stc floorplan start <out>`)")
        return 0
    return _report(RN.start(a.out, agents_file=a.agents, no_review=a.no_review))


def _report(st: dict) -> int:
    print(json.dumps({k: st.get(k) for k in ("state", "brief_id", "variant", "error", "summary")}, indent=1, ensure_ascii=False))
    return 0 if st["state"] == "done" else 1


def _start(a) -> int:
    from . import agents as AG
    from . import run as RN
    try:
        return _report(RN.start(a.out, agents_file=a.agents, no_review=a.no_review))
    except AG.ConfirmationNeeded as e:
        print(f"refused: {e}", file=sys.stderr)
        return 5
    except RN.RunError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2


def _files_status(a) -> int:
    """H192 task 7: what the tools make of the design files (`status.read`); with --against only the differences."""
    from . import status as S
    d = Path(a.design) if a.design else DF_master()
    files = _df().load(d)
    st = S.read(files, S.zones_for(d))
    if a.against is None:
        _out(st, a.json, S.text(st))
        return 0
    if Path(a.against).is_dir():
        ref = S.read(_df().load(a.against), S.zones_for(a.against))
    else:
        try:
            fs, zl = S.load_revision(a.against, d)
        except Exception as e:      # noqa: BLE001  (a revision git does not know, a folder outside the repo)
            print(f"error: {a.against} is neither a folder nor a git revision of {d}: {e}", file=sys.stderr)
            return 2
        ref = S.read(fs, zl)
    lines = S.diff(ref, st)
    out = {"against": str(a.against), "summary_before": ref["summary"], "summary_after": st["summary"], "differences": lines}
    body = "\n".join(lines) if lines else "no difference in what the tools read"
    _out(out, a.json, f"before ({a.against}): {ref['summary']}\nafter: {st['summary']}\n{body}\n")
    return 0


def _df():
    from . import designfiles as DF
    return DF


def DF_master():
    return _df().master_dir()


def _status(a) -> int:
    if a.out is None:
        return _files_status(a)
    from . import run as RN
    try:
        st = RN.read_status(a.out)
    except RN.RunError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    if a.json:
        print(json.dumps(st, indent=1, ensure_ascii=False))
    else:
        print(f"{st.get('brief_id')} {st.get('variant')}: {st['state']} (updated {st.get('updated')})" + (f", error: {st['error']}" if st.get("error") else ""))
        if st.get("summary"):
            print(json.dumps(st["summary"], ensure_ascii=False))
    return 0


def _stop(a) -> int:
    from . import run as RN
    try:
        st = RN.stop(a.out)
    except RN.RunError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    print(f"{st.get('brief_id')} {st.get('variant')}: {st['state']}" + (f" (ended processes {st.get('killed')})" if st.get("killed") else ""))
    return 0


def configure(name: str, cp) -> None:
    cp.add_argument("--furniture-set", dest="furniture_set", default=None,
                    help="the furniture set the Furnisher places from (src/stc/data/furniture_sets; default: the run folder's "
                         "tools/settings.json, else env STC_FURNITURE_SET, else the set in force, tools.FURNITURE_SET; H204)")

    def src(p, plan=True):
        p.add_argument("--run", help="the run folder (default brief: <run>/brief.json, design files: <run>/design)")
        p.add_argument("--brief", help="a brief.json (instead of --run)")
        if plan:
            p.add_argument("plan", help="the plan file (protocol section 4)")
        p.add_argument("--zones", help="the list of extra zone types (default: <run>/zones.md, else the job's, else floorplan-designer/zones.md)")
    if name == "design":
        cp.add_argument("brief_file", metavar="brief", help="the brief of the apartment (floorplan-designer-brief@1)")
        cp.add_argument("--out", required=True, help="the output folder of this run (must be new or empty)")
        cp.add_argument("--design", help="the folder with the project's four files (default: the master copy floorplan-designer/design)")
        cp.add_argument("--message", help="the message to the designer (replaces the brief's message)")
        cp.add_argument("--message-file", help="the message to the designer from a text file")
        cp.add_argument("--mode", choices=("new", "alternative", "adapt"), default="new")
        cp.add_argument("--existing", action="append", help="an existing plan (.layout.json) the new plan must differ from (repeatable)")
        cp.add_argument("--adapt", help="the plan (.layout.json) to adapt (mode adapt)")
        cp.add_argument("--instructions", help="what to change in the plan to adapt (mode adapt)")
        cp.add_argument("--variant", help="the variant name (default: V1 for new, else the next free V<k>)")
        cp.add_argument("--agent", default="claude-code", help="the designing agent (an entry of the agent list; default claude-code)")
        cp.add_argument("--model", help="the designer's model (default: the agent's default)")
        cp.add_argument("--reviewer-agent", help="the reviewing agent (default: the designing agent)")
        cp.add_argument("--reviewer-model", help="the reviewer's model (default: the designer's)")
        cp.add_argument("--agents", help="another agent list file (default: src/stc/floorplan/agents.json)")
        cp.add_argument("--confirm", action="store_true", help="explicit confirmation for an agent that needs it (Codex, DP11)")
        cp.add_argument("--no-review", action="store_true", help="no reviewing agent: the designer, then the measures, check and picture (DP25)")
        cp.add_argument("--max-checks", type=int, default=5, help="different drawings each agent may check (0: no limit; default 5)")
        cp.add_argument("--tool-timeout-s", type=float, default=90, help="time limit of one tool call (default 90 s)")
        cp.add_argument("--timeout-min", type=float, default=60, help="time limit of each agent (default 60 min)")
        cp.add_argument("--no-archive-lookup", action="store_true",
                        help="leave the archive lookup (similar.py, reuse.py) out of the run folder, its tool list and task text (IN32)")
        cp.add_argument("--prompt", choices=("standard", "fast"), default="standard",
                        help="the designer's task text: standard, or fast (hand in at the first check that reaches TARGET, the tools "
                             "fill the report and make the picture; less to read; H198)")
        cp.add_argument("--effort", help="the agents' thinking effort (Claude Code: low, medium, high, xhigh, max; default: the agent "
                                         "list's own setting)")
        cp.add_argument("--prepare-only", action="store_true", help="write the run folder and the status queued; start later")
        cp.set_defaults(func=_design)
    elif name == "start":
        cp.add_argument("out", help="the output folder of a prepared run")
        cp.add_argument("--agents", help="another agent list file")
        cp.add_argument("--no-review", action="store_true", help="skip the reviewing agent (DP25)")
        cp.set_defaults(func=_start)
    elif name == "status":
        cp.add_argument("out", nargs="?", help="the output folder of a run; without it, what the tools make of the design files (H192)")
        cp.add_argument("--design", help="without a run: the folder of the four files (default: the master copy)")
        cp.add_argument("--against", help="without a run: only the differences to another folder or a git revision (HEAD~1)")
        cp.add_argument("--json", action="store_true")
        cp.set_defaults(func=_status)
    elif name == "stop":
        cp.add_argument("out")
        cp.set_defaults(func=_stop)
    elif name == "board":
        src(cp, plan=False)
        cp.add_argument("--png", help="also write the board as a picture")
        cp.set_defaults(func=_board)
    elif name == "check":
        src(cp)
        cp.add_argument("--design", help="the folder of the four files (default: <run>/design, else the master copy)")
        cp.add_argument("--json", action="store_true")
        cp.set_defaults(func=_check)
    elif name == "measure":
        src(cp)
        cp.add_argument("--design", help="the folder of the four files (default: <run>/design, else the master copy)")
        cp.add_argument("--out", help="write the JSON to this file")
        cp.set_defaults(func=_measure)
    elif name == "picture":
        src(cp)
        cp.add_argument("--out", help="the PNG (default: <work folder>/<plan name>.png)")
        cp.set_defaults(func=_picture)
    elif name == "cells":
        cp.add_argument("what", nargs="?", help="a room type (\"Living room\") or a zone type of zones.md, or a rectangle of squares (5x8); "
                                                "nothing: every room type of the apartment type")
        cp.add_argument("--run", help="the run folder (brief: <run>/brief.json, design files: <run>/design)")
        cp.add_argument("--brief", help="a brief.json (instead of --run)")
        cp.add_argument("--design", help="the folder of the four files (default: <run>/design, else the master copy)")
        cp.add_argument("--zones", help="the list of extra zone types (default: <run>/zones.md, else the job's, else floorplan-designer/zones.md)")
        cp.add_argument("--type", help="the apartment type (1r to 5r; default: the brief's)")
        cp.add_argument("--area", type=float, help="the smallest rectangles with at least this floor inside the walls (m²)")
        cp.add_argument("--width", type=float, help="with --area: and at least this clear width (m)")
        cp.add_argument("--json", action="store_true")
        cp.set_defaults(func=_cells)
    elif name == "compare":
        cp.add_argument("design_report")
        cp.add_argument("review_report")
        cp.add_argument("--design", help="the folder of the four files (default: the master copy)")
        cp.set_defaults(func=_compare)
    elif name == "report":
        src(cp)
        cp.add_argument("--design", help="the folder of the four files (default: <run>/design, else the master copy)")
        cp.add_argument("--out", help="the design report to fill and write (default: <run>/plans/<variant>.design.json)")
        cp.add_argument("--json", action="store_true", help="print the whole report as JSON")
        cp.set_defaults(func=_design_report)
    elif name == "similar":
        cp.add_argument("--run", help="the run folder (brief: <run>/brief.json; output: <run>/<work>/similar/)")
        cp.add_argument("--brief", help="a brief.json (instead of --run); the cell form or the polygon form (room polygons in metres)")
        cp.add_argument("--n", type=int, default=5, help="how many candidates (default 5)")
        cp.add_argument("--types", help="apartment types to search, comma separated (default: the brief's apartment_type)")
        cp.add_argument("--neighbour-types", action="store_true", help="also the types one room smaller and larger")
        cp.add_argument("--judge", choices=("either", "base", "release", "all"), default="either",
                        help="which drawings count: passing their release rule set or base-2026-10-13 (either, the default), "
                             "only base-2026-10-13, only their release rule set, or all (also failed ones)")
        cp.add_argument("--out", help="the folder for the plans, pictures and similar.json (default: <run>/<work>/similar, "
                                      "else scratch/similar/<brief id>)")
        cp.add_argument("--no-pictures", action="store_true", help="write no pictures")
        cp.add_argument("--json", action="store_true", help="print the full result as JSON")
        cp.add_argument("--build-index", action="store_true", help="build the similarity index now (it is built on the first query otherwise)")
        cp.add_argument("--archive-home", help="STC_HOME (default: env STC_HOME, the user config, then the library root)")
        cp.set_defaults(func=_similar)
    elif name == "reuse":
        cp.add_argument("--run", help="the run folder (brief: <run>/brief.json; design files: <run>/design; output: <run>/<work>/reuse/; "
                                      "conditions, project designs and archive home from tools/settings.json or the job folder)")
        cp.add_argument("--brief", help="a brief.json (instead of --run)")
        cp.add_argument("--conditions", help="a JSON file with the conditions (ARCHIVE.md section 1.2)")
        cp.add_argument("--designs", help="the project's designs (project_designs.json); default: from the run folder, else none")
        cp.add_argument("--design", help="the folder of the four files (default: <run>/design, else the master copy)")
        cp.add_argument("--zones", help="the list of extra zone types (default: <run>/zones.md, else the job's, else floorplan-designer/zones.md)")
        cp.add_argument("--n", type=int, default=3, help="candidates kept (default 3; the conditions' n wins)")
        cp.add_argument("--limit-eval", type=int, default=None,
                        help="placed plans checked and measured at most (default 8, or twice --n when that is more)")
        cp.add_argument("--out", help="the folder for the plans, pictures, candidate files and reuse.json")
        cp.add_argument("--no-pictures", action="store_true", help="write no pictures")
        cp.add_argument("--json", action="store_true", help="print the full result as JSON")
        cp.add_argument("--archive-home", help="STC_HOME (default: tools/settings.json, env STC_HOME, the user config, then the library root)")
        cp.set_defaults(func=_reuse)
    elif name == "brief":
        cp.add_argument("--shape", required=True, help="the archive shape id (at least 8 characters)")
        cp.add_argument("--name", help="the apartment id of the brief (default: the record name of its shape link)")
        cp.add_argument("--out", help="write the brief to this file (default: print it)")
        cp.add_argument("--archive-home", help="STC_HOME (default: env STC_HOME, the user config, then the library root)")
        cp.set_defaults(func=_brief)
    elif name == "agents":
        cp.add_argument("--agents", help="another agent list file")
        cp.set_defaults(func=_agents)
