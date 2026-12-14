"""The project's toolbox of the studio: tools written by agents (decision DP23; `STEP2.md` section 5.3, as
changed by "The architect's answers": no tool reviewer, AP23).

A tool proposal (job protocol section 9): an offline job agent writes `agent/tool_proposal.json` and its script. After
the agent's turn the runner calls `check_proposal`: the proposal and the script are copied to `result/tool/`
(`proposal.json`, `tool.py`) and checked automatically, in the guard (`sandbox/ptool.py`, one process for all designs,
reading nothing, writing only its answer): the static check, `measure` exists, the line exists in the job's brief or the
new line parses with numbers matching `params`, every test value within its tolerance on at least 3 designs of the
project, the declared kind without error within 5 s on every design with measures of the current subdivision (at most
40), and two runs (two processes) give the same output. Results in `result/tool/checks.json`. When the job has ended
done, `on_done` (the jobs part's hook) makes the card `T<n>`, shown in the chat as a message of the job, with "Add to
toolbox" and "Not now" (no Add when a check failed).

The architect's click (`tool_add`): `toolbox/tools/<name>/<v>/` (`tool.py`, `tool.json`, `tests.json`, `checks.json`); a new
line in the brief's file when the tool serves none (id `tool-<name>`, `brief.apply_changes`); `toolbox/project.md`
rewritten; the measure worker computes the tool on every design with measures of the project (every subdivision, edits
included) into `cache/ptools/<name>@<v>/<design>.json` (`{value, tool: "<name>@<v>", sha256, line}`). From then on the
Numbers take the line from the tool (`tool_row`, used by `perf.rows`), the runner's measuring step runs the project's
tools frozen for a job on every plan (`<k>.ptools.json`), and job agents get `toolbox/project.md` and
`python tools/ptool.py <tool> <apartment> <plan>` (`freeze_into_job`). A tool changes only by a new proposal and
The architect's click (`v2`); the values of v1 stay recorded as v1 until v2 is computed. Every number names its tool:
`<name>@<v>` and the tool's sha256.

Ledger `toolbox/toolbox.json` (server only): `{format, cards: {T1: {id, job, name, title, state: open | added |
dismissed, ok, created, added, dismissed}}, tools: {<name>: {current, versions: [{v, card, job, added, sha256, title,
serves, params, output, aggregate}]}}}`. The general toolbox of all projects is never written by the studio: on the architect's
request the repository's orchestrator takes `toolbox/tools/<name>/<v>/` into `src/stc/floorplan/` with a code check,
tests and a commit.
"""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import sys
import threading
import time
from pathlib import Path

from stc.floorplan import designfiles as DF
from . import jobfolder as JF
from . import project as PJ
from . import queue as Q

FORMAT = "stc-studio-toolbox@1"
CHECKS_FORMAT = "stc-studio-tool-checks@1"
VALUE_FORMAT = "stc-studio-ptool-value@1"
PLAN_TOOLS_FORMAT = "stc-studio-plan-ptools@1"
PROPOSAL = "tool_proposal.json"
PREFIX = "/api/studio/"
KINDS = ("number", "count", "flag", "category")
RULES = ("sum", "mean", "mean_by_area", "lowest", "highest", "count_per", "count_if", "share")
MAX_DESIGNS = 40
ITEM_S = 5.0
BATCH_S = 20.0          # a batch's time limit: this plus ITEM_S per design (the process start, the preloads)
MIN_TESTS = 3
_LOCK = threading.RLock()


class ToolboxError(ValueError):
    pass


# --------------------------------------------------------------------------------------------------------- files --

def tdir(p) -> Path:
    return Path(p) / "toolbox"


def ledger(p) -> dict:
    doc = Q.load(tdir(p) / "toolbox.json")
    if not isinstance(doc, dict):
        doc = {"format": FORMAT, "cards": {}, "tools": {}}
    doc.setdefault("cards", {})
    doc.setdefault("tools", {})
    return doc


def _save(p, doc: dict) -> None:
    PJ.write_json(tdir(p) / "toolbox.json", doc)


def _sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def tool_dir(p, name: str, v: int) -> Path:
    return tdir(p) / "tools" / name / str(int(v))


def tag(name: str, v) -> str:
    return f"{name}@{int(v)}"


def current_tools(p) -> list[dict]:
    """The current version of every tool of the project: [{name, v, tag, title, serves, params, output, aggregate,
    sha256, file}]."""
    out = []
    for name, t in sorted(ledger(p)["tools"].items()):
        cur = next((x for x in t.get("versions") or [] if x.get("v") == t.get("current")), None)
        if cur:
            out.append(dict(cur, name=name, tag=tag(name, cur["v"]), file=str(tool_dir(p, name, cur["v"]) / "tool.py")))
    return out


def versions_of(p, name: str) -> list[dict]:
    return list((ledger(p)["tools"].get(name) or {}).get("versions") or [])


# ------------------------------------------------------------------------------------------- the guarded runner --

def run_batch(tool_file, items: list[dict], work_dir, timeout_s: float | None = None) -> dict:
    """Run a tool's `measure` on `items` ([{key, brief, plan, line}]) in one guarded process (`sandbox/ptool.py`
    through `sandbox/launch.py`); returns the answer (`ok`, `problems`, `items`) with the run's `exit` and `output`."""
    from .sandbox import launch as L
    from .sandbox import wrappers as WR
    work = Path(work_dir)
    work.mkdir(parents=True, exist_ok=True)
    batch, answer = work / "batch.json", work / "answer.json"
    batch.write_bytes(json.dumps({"items": items, "limit_s": ITEM_S}, ensure_ascii=False).encode("utf-8"))
    answer.unlink(missing_ok=True)
    s = WR.settings()
    exe, launcher = L.interpreter(sys.executable, s["base_python"])
    env = L.minimal_env(work, exe, launcher)
    limit = timeout_s if timeout_s is not None else BATCH_S + ITEM_S * max(len(items), 1)
    r = L.run_guarded([exe, "-I", "-X", "utf8", s["ptool"], str(Path(tool_file).resolve()), str(batch), str(answer)], work, env,
                      limit, size_dir=work)
    ans = Q.load(answer) if answer.is_file() else None
    if not isinstance(ans, dict):
        ans = {"ok": False, "problems": [f"the tool gave no answer (exit code {r['exit']}"
                                         + (", time limit" if r["timed_out"] else "") + ")"], "items": []}
    ans["exit"], ans["output"], ans["job_object"] = r["exit"], r["output"][-4000:], r["job_object"]
    ans["timed_out"], ans["limit_s"] = bool(r["timed_out"]), limit
    return ans


def unanswered(ans: dict) -> dict:
    """The value document of an item a batch gave no answer for (it was stopped at its time limit, or failed when
    loaded): {value None, error, refused, timed_out}."""
    return {"value": None, "error": "; ".join(ans.get("problems") or []) or "the tool gave no answer", "refused": False,
            "timed_out": bool(ans.get("timed_out"))}


def headline(value, out_spec: dict):
    """The headline of a tool's value (the field `output.headline` of the dict `measure` returns)."""
    h = (out_spec or {}).get("headline")
    if isinstance(value, dict):
        return value.get(h) if h else None
    return value


def kind_ok(x, kind: str) -> bool:
    if kind == "number":
        return isinstance(x, (int, float)) and not isinstance(x, bool)
    if kind == "count":
        return isinstance(x, int) and not isinstance(x, bool) and x >= 0
    if kind == "flag":
        return isinstance(x, bool)
    if kind == "category":
        return isinstance(x, str) and bool(x)
    return False


# --------------------------------------------------------------------------------------------- designs and lines --

def _job(p, jid: str) -> dict:
    return Q.load(Path(p) / "jobs" / jid / "job.json") or {}


def _plan_kinds() -> tuple:
    try:
        from .designs import PLAN_KINDS
        return tuple(PLAN_KINDS)
    except ImportError:
        return ("design", "archive", "edit")


def designs_with_measures(p, sid: str | None = None) -> list[str]:
    """Every design (`J7/F2-03/A`) of a done design, archive or edit job with a plan and its measures, oldest job first;
    those of subdivision `sid` and the subdivisions it was edited from when given."""
    p = Path(p)
    lineage = None
    if sid:
        lineage = {sid}
        try:
            lineage = set(PJ.lineage(p, sid))
        except Exception:   # noqa: BLE001  (before the walls part: the subdivision itself)
            pass
    jd = p / "jobs"
    out = []
    ids = sorted((x.name for x in jd.iterdir() if x.is_dir() and re.fullmatch(r"J\d+", x.name)), key=lambda j: int(j[1:])) if jd.is_dir() else []
    kinds = _plan_kinds()
    for jid in ids:
        job = _job(p, jid)
        if job.get("kind") not in kinds or (Q.read_status(jd / jid) or {}).get("state") != "done":
            continue
        if lineage is not None and job.get("subdivision") not in lineage:
            continue
        pdir = jd / jid / "result" / "plans"
        for a in sorted(x for x in pdir.iterdir() if x.is_dir()) if pdir.is_dir() else []:
            for f in sorted(a.glob("?.layout.json")):
                k = f.name[0]
                if (a / f"{k}.measures.json").is_file():
                    out.append(f"{jid}/{a.name}/{k}")
    return out


def design_inputs(p, design: str) -> tuple[dict, dict]:
    """(brief, plan) of a design: the brief the plan was measured on (`jobfolder.plan_brief_file`: a walls option's own
    `<k>.brief.json`, else the apartment's brief its job used), the plan in its result."""
    parts = str(design).split("/")
    if len(parts) != 3 or not re.fullmatch(r"J\d+", parts[0]) or not re.fullmatch(r"[A-C]", parts[2]):
        raise ToolboxError(f"{design!r} is not a design id (the form is J7/F2-03/A)")
    jid, apt, k = parts
    d = Path(p) / "jobs" / jid
    brief = Q.load(JF.plan_brief_file(d, apt, k))
    plan = Q.load(d / "result" / "plans" / apt / f"{k}.layout.json")
    if not isinstance(brief, dict) or not isinstance(plan, dict):
        raise ToolboxError(f"{design} has no plan or brief in the project")
    return brief, plan


def _number(s: str):
    m = re.search(r"-?\d+(?:[.,]\d+)?", str(s))
    return float(m.group(0).replace(",", ".")) if m else None


def line_of(x: dict | None, params: list[dict]) -> dict:
    """The `line` a tool's `measure` gets: {title, numbers (the bold numbers as written), params ({name: value}, the
    numbers its params read, else their defaults)}."""
    nums = DF.numbers(x) if x else []
    out = {}
    for prm in params or []:
        i = prm.get("index")
        v = _number(nums[i]) if isinstance(i, int) and 0 <= i < len(nums) else None
        out[prm.get("name")] = v if v is not None else prm.get("default")
    return {"title": (x or {}).get("title"), "numbers": nums, "params": out}


def _new_line_text(text: str) -> str:
    """The text of a proposed new line without its box and id: `**Title.** sentence`."""
    t = " ".join(str(text or "").split())
    t = re.sub(r"^- \[[ xX]\]\s*", "", t)
    t = re.sub(r"\s*<!--.*?-->\s*$", "", t)
    return t.strip()


def find_line(files: dict, file: str, lid: str) -> dict | None:
    return next((x for x in files.get(file) or [] if x.get("id") == lid), None)


# --------------------------------------------------------------------------------------- the proposal's checks --

def _sentences(text: str) -> int:
    return len([s for s in re.split(r"(?<=[.!?])\s+", str(text or "").strip()) if s.strip()])


def proposal_problems(doc, agent: Path) -> list[str]:
    """The fields of `tool_proposal.json` (job protocol section 9), in plain words; empty when complete."""
    from .sandbox import static as ST
    if not isinstance(doc, dict):
        return ["tool_proposal.json must be a JSON object"]
    out = []
    np_ = ST.name_problem(doc.get("name"))
    if np_:
        out.append(np_)
    if not isinstance(doc.get("title"), str) or not doc["title"].strip() or len(doc["title"]) > 80:
        out.append("title: a few plain words (at most 80 characters)")
    n = _sentences(doc.get("explains"))
    if not isinstance(doc.get("explains"), str) or not 2 <= n <= 6:
        out.append(f"explains: 2 to 6 plain sentences ({n} given)")
    sv = doc.get("serves")
    if not isinstance(sv, dict) or sv.get("file") not in ("measures", "criteria"):
        out.append("serves: {file: measures | criteria, id: the line's id or null, line: the new line when id is null}")
    elif not sv.get("id") and not (isinstance(sv.get("line"), str) and sv["line"].strip()):
        out.append("serves: give the id of the line the tool serves, or the new line it brings (serves.line)")
    scr = doc.get("script")
    if not isinstance(scr, str) or not re.fullmatch(r"scripts/[a-z][a-z0-9_]{0,39}\.py", scr) or not (agent / scr).is_file():
        out.append("script: the path of the tool's script in this folder, scripts/<name>.py")
    prm = doc.get("params")
    if not isinstance(prm, list) or not all(isinstance(x, dict) and isinstance(x.get("index"), int) and isinstance(x.get("name"), str)
                                            and x["name"].strip() for x in prm):
        out.append("params: a list of {index (the bold number of the line, from 0), name, unit, default}")
    o = doc.get("output")
    if not isinstance(o, dict) or not isinstance(o.get("headline"), str) or o.get("kind") not in KINDS \
            or o.get("better") not in ("higher", "lower", None):
        out.append("output: {headline (the field of measure's answer that is the value), unit, kind: number | count | flag | "
                   "category, better: higher | lower | null}")
    agg = doc.get("aggregate")
    rule = agg.get("rule") if isinstance(agg, dict) else agg
    if rule not in RULES:
        out.append(f"aggregate: one of {', '.join(RULES)} (share as {{rule: share, num: <field>, den: <field> | @area}})")
    tests = doc.get("tests")
    if not isinstance(tests, list) or not all(isinstance(t, dict) and isinstance(t.get("design"), str) and isinstance(t.get("expect"), dict)
                                              and t["expect"] for t in tests):
        out.append("tests: a list of {design, expect: {<field>: value}, tolerance, why}")
    elif len({t["design"] for t in tests}) < MIN_TESTS:
        out.append(f"tests: at least {MIN_TESTS} different designs of the project, worked out by hand")
    return out


def _close(a, b, tol) -> bool:
    if isinstance(a, bool) or isinstance(b, bool) or not isinstance(a, (int, float)) or not isinstance(b, (int, float)):
        return a == b
    t = float(tol) if isinstance(tol, (int, float)) and not isinstance(tol, bool) else 0.0
    return abs(float(a) - float(b)) <= t + 1e-9


def check_proposal(d, job: dict, run: dict | None = None) -> dict | None:
    """The automatic checks of the tool proposal of the job in folder `d` (after the agent's turn, by the runner):
    `result/tool/` with `proposal.json`, `tool.py` and `checks.json`; None when the job proposes no tool."""
    d = Path(d)
    agent, res = d / "agent", d / "result" / "tool"
    f = agent / PROPOSAL
    if not f.is_file():
        return None
    p = d.parent.parent
    res.mkdir(parents=True, exist_ok=True)
    checks: list[dict] = []

    def add(cid, title, ok, detail=""):
        checks.append({"id": cid, "title": title, "ok": bool(ok), "detail": detail})
    try:
        doc = json.loads(f.read_bytes().decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as e:
        doc = None
        add("fields", "The proposal is complete", False, f"tool_proposal.json is not valid JSON: {e}")
    if doc is not None:
        Q.dump(res / "proposal.json", doc)
        probs = proposal_problems(doc, agent)
        add("fields", "The proposal is complete", not probs, "; ".join(probs))
    else:
        probs = ["no proposal"]
    src = None
    if isinstance(doc, dict) and isinstance(doc.get("script"), str) and (agent / doc["script"]).is_file() \
            and (agent / doc["script"]).resolve().is_relative_to(agent.resolve()):
        raw = (agent / doc["script"]).read_bytes()
        (res / "tool.py").write_bytes(raw)
        src = raw.decode("utf-8", errors="replace")
    doc = doc if isinstance(doc, dict) else {}
    from .sandbox import static as ST
    if src is None:
        add("static", "The script passes the static check", False, "no script")
    else:
        sp = ST.problems(src)
        add("static", "The script passes the static check", not sp, "; ".join(sp[:6]))
        tp = [x for x in ST.tool_problems(src) if x not in sp]
        add("measure", "It defines measure(brief, plan, line)", not tp, "; ".join(tp))
    # the line: an existing one of the job's brief, or a new line in the DP22 form with numbers matching params
    files = DF.load(agent / "design")
    sv = doc.get("serves") if isinstance(doc.get("serves"), dict) else {}
    params = doc.get("params") if isinstance(doc.get("params"), list) else []
    x, line_text = None, None
    if sv.get("id"):
        x = find_line(files, sv.get("file") or "measures", sv["id"])
        add("line", "The line it serves is in the brief", x is not None,
            "" if x is not None else f"{sv.get('file')}.md of the job has no line {sv['id']!r}")
    elif sv.get("line"):
        line_text = _new_line_text(sv["line"])
        parsed = DF.parse(f"- [x] {line_text}", sv.get("file") or "measures")
        x = parsed[0] if parsed else None
        why = []
        if x is None or not x.get("titled"):
            why.append("the new line needs a title in bold ending with a full stop (`**Title.** sentence`)")
        nums = DF.numbers(x) if x else []
        bad = [prm for prm in params if not (isinstance(prm.get("index"), int) and 0 <= prm["index"] < len(nums))]
        if bad:
            why.append(f"params read bold numbers the line does not have (it has {len(nums)})")
        if len(nums) != len(params):
            why.append(f"the line has {len(nums)} bold number(s) and the proposal {len(params)} param(s)")
        add("line", "The new line reads as a line of the brief", not why, "; ".join(why))
    else:
        add("line", "The line it serves is in the brief", False, "no line named")
    line = line_of(x, params)
    out_spec = doc.get("output") if isinstance(doc.get("output"), dict) else {}
    tests = [t for t in doc.get("tests") or [] if isinstance(t, dict)]
    # the designs: the tests' and every design with measures of the current subdivision (at most MAX_DESIGNS)
    test_ids = list(dict.fromkeys(str(t.get("design")) for t in tests))
    sid = job.get("subdivision") or PJ.current(p)
    others = [x_ for x_ in designs_with_measures(p, sid) if x_ not in test_ids][: max(0, MAX_DESIGNS - len(test_ids))]
    items, missing = [], []
    for did in test_ids + others:
        try:
            b, pl = design_inputs(p, did)
            items.append({"key": did, "brief": b, "plan": pl, "line": line})
        except ToolboxError:
            missing.append(did)
    tests_out, values = [], []
    if src is not None and not [c for c in checks if c["id"] in ("static", "measure") and not c["ok"]]:
        a1 = run_batch(res / "tool.py", items, d / "frozen" / "tool_checks" / "1")
        a2 = run_batch(res / "tool.py", items, d / "frozen" / "tool_checks" / "2")
        by1 = {it.get("key"): it for it in a1.get("items") or []}
        by2 = {it.get("key"): it for it in a2.get("items") or []}
        for t in tests:
            it = by1.get(t.get("design"))
            got = {k: (it.get("value") or {}).get(k) if isinstance(it and it.get("value"), dict) else None for k in t.get("expect") or {}} if it else {}
            ok = bool(it) and not it.get("error") and all(_close(got.get(k), v, t.get("tolerance")) for k, v in (t.get("expect") or {}).items())
            tests_out.append({"design": t.get("design"), "expect": t.get("expect"), "got": got, "tolerance": t.get("tolerance"),
                              "why": t.get("why"), "ok": ok, "error": (it or {}).get("error") or (None if it else "no such design")})
        n_ok = sum(1 for t in tests_out if t["ok"])
        add("tests", f"Its values meet the agent's {len(tests_out)} worked examples", tests_out and n_ok == len(tests_out) and len(test_ids) >= MIN_TESTS and not missing,
            f"{n_ok} of {len(tests_out)} met" + (f"; designs not found: {', '.join(missing)}" if missing else ""))
        bad_kind, errors, slow = [], [], []
        for it in a1.get("items") or []:
            hv = headline(it.get("value"), out_spec)
            values.append({"design": it.get("key"), "value": it.get("value"), "headline": hv, "error": it.get("error"),
                           "wall_s": it.get("wall_s"), "refused": it.get("refused")})
            if it.get("error"):
                errors.append(f"{it.get('key')}: {it['error']}")
            elif not kind_ok(hv, out_spec.get("kind")):
                bad_kind.append(it.get("key"))
            if it.get("over_time"):
                slow.append(it.get("key"))
        n = len(a1.get("items") or [])
        detail = []
        if a1.get("problems"):
            detail += a1["problems"]
        if errors:
            detail.append(f"{len(errors)} error(s): " + "; ".join(errors[:3]))
        if bad_kind:
            detail.append(f"not a {out_spec.get('kind')} on " + ", ".join(bad_kind[:5]))
        if slow:
            detail.append(f"over {ITEM_S:g} s on " + ", ".join(slow[:5]))
        add("designs", f"It gives a {out_spec.get('kind') or '?'} without error within {ITEM_S:g} s on {n} designs",
            n > 0 and not detail and len(items) == n, "; ".join(detail) or f"{n} designs")
        same = [k for k in by1 if json.dumps((by1[k] or {}).get("value"), sort_keys=True) != json.dumps((by2.get(k) or {}).get("value"), sort_keys=True)]
        add("repeat", "Two runs give the same values", bool(by1) and not same and len(by1) == len(by2),
            ("differs on " + ", ".join(same[:5])) if same else "")
    else:
        for cid, title in (("tests", "Its values meet the agent's worked examples"), ("designs", "It runs on the project's designs"),
                           ("repeat", "Two runs give the same values")):
            add(cid, title, False, "not run: the script did not pass the checks above")
    ok = all(c["ok"] for c in checks)
    doc_out = {"format": CHECKS_FORMAT, "job": job.get("id"), "name": doc.get("name"), "ok": ok, "checks": checks, "tests": tests_out,
               "values": values, "line": line, "line_text": line_text, "serves": sv,
               "sha256": _sha((res / "tool.py").read_bytes()) if (res / "tool.py").is_file() else None, "at": PJ.now()}
    Q.dump(res / "checks.json", doc_out)
    if run is not None and not ok:
        run.setdefault("problems", []).append("the tool proposal did not pass its checks: "
                                              + "; ".join(f"{c['title']} ({c['detail']})" for c in checks if not c["ok"])[:600])
    return doc_out


# ------------------------------------------------------------------------------------------------------ the cards --

def on_done(p, jid: str, job: dict) -> str | None:
    """A job that ended done with checked tool proposal gets its card `T<n>` (once); returns the card id."""
    p = Path(p)
    chk = Q.load(p / "jobs" / jid / "result" / "tool" / "checks.json")
    if not isinstance(chk, dict):
        return None
    with _LOCK:
        doc = ledger(p)
        have = next((c for c in doc["cards"].values() if c.get("job") == jid), None)
        if have:
            return have["id"]
        prop = Q.load(p / "jobs" / jid / "result" / "tool" / "proposal.json") or {}
        cid = PJ.next_id(p, "tool")
        doc["cards"][cid] = {"id": cid, "job": jid, "name": prop.get("name"), "title": prop.get("title"), "state": "open",
                             "ok": bool(chk.get("ok")), "created": PJ.now(), "turn": (job.get("proposed") or {}).get("turn"),
                             "added": None, "dismissed": None}
        _save(p, doc)
    return cid


def _picture(p, design: str) -> str | None:
    parts = str(design).split("/")
    if len(parts) != 3:
        return None
    jid, apt, k = parts
    if not (Path(p) / "jobs" / jid / "result" / "plans" / apt / f"{k}.png").is_file():
        return None
    from urllib.parse import quote
    return f"{PREFIX}job_picture?folder={quote(str(p))}&job={quote(jid)}&path={quote(f'plans/{apt}/{k}.png')}"


def card_view(p, c: dict) -> dict:
    """A card for the page: the title, the plain explanation, the line it serves (new or existing), the tests (picture,
    the agent's value, the script's value), the checks, the script, the buttons' state."""
    from urllib.parse import quote
    p = Path(p)
    res = p / "jobs" / c["job"] / "result" / "tool"
    prop = Q.load(res / "proposal.json") or {}
    chk = Q.load(res / "checks.json") or {}
    sv = prop.get("serves") if isinstance(prop.get("serves"), dict) else {}
    out_spec = prop.get("output") if isinstance(prop.get("output"), dict) else {}
    tests = []
    for t in chk.get("tests") or []:
        tests.append(dict(t, picture_url=_picture(p, t.get("design"))))
    name = prop.get("name") or c.get("name")
    n_have = len(versions_of(p, name)) if name else 0
    v = (c.get("added") or {}).get("v") or (n_have + 1)
    script = (res / "tool.py").read_bytes().decode("utf-8", errors="replace") if (res / "tool.py").is_file() else None
    job = _job(p, c["job"])
    st = Q.read_status(p / "jobs" / c["job"]) or {}
    return {"id": c["id"], "job": c["job"], "job_title": job.get("title"), "state": c.get("state"), "ok": bool(chk.get("ok")),
            "name": name, "title": prop.get("title") or c.get("title"), "explains": prop.get("explains"),
            "serves": {"file": sv.get("file"), "id": sv.get("id") or f"tool-{name}", "new": not sv.get("id"),
                       "line": chk.get("line_text") or (chk.get("line") or {}).get("title"), "title": (chk.get("line") or {}).get("title")},
            "params": prop.get("params") or [], "output": out_spec, "aggregate": prop.get("aggregate"),
            "tests": tests, "checks": chk.get("checks") or [], "designs": len(chk.get("values") or []),
            "script": script, "script_url": f"{PREFIX}tool_file?folder={quote(str(p))}&card={quote(c['id'])}&path=tool.py",
            "version": v, "replaces": n_have if not c.get("added") and n_have else None,
            "at": st.get("finished") or c.get("created"), "turn": c.get("turn"), "added": c.get("added"), "dismissed": c.get("dismissed")}


def cards(p) -> list[dict]:
    """Every card of the project for the page, oldest first."""
    doc = ledger(p)
    out = []
    for cid in sorted(doc["cards"], key=lambda x: int(x[1:]) if x[1:].isdigit() else 0):
        try:
            out.append(card_view(p, doc["cards"][cid]))
        except Exception as e:   # noqa: BLE001  (one broken card must not hide the others)
            out.append({"id": cid, "job": doc["cards"][cid].get("job"), "state": "broken", "error": str(e)})
    return out


def _card(p, cid) -> tuple[dict, dict]:
    if not isinstance(cid, str) or not re.fullmatch(r"T\d+", cid):
        raise ToolboxError(f"bad tool card {cid!r}")
    doc = ledger(p)
    c = doc["cards"].get(cid)
    if c is None:
        raise ToolboxError(f"no tool card {cid}")
    return doc, c


def add(p, cid) -> dict:
    """The architect's click on "Add to toolbox": the tool's version folder, the brief's line when the tool brings one, the
    project's tool list, and the values of every design queued on the measure worker. Refused for a card whose checks
    failed, one already added or dismissed, and while the studio agent answers (the brief would change under it)."""
    from . import brief as BR
    from . import chat as CH
    p = Path(p)
    with _LOCK:
        doc, c = _card(p, cid)
        if c.get("state") != "open":
            raise ToolboxError(f"{cid} is {c.get('state')}")
        res = p / "jobs" / c["job"] / "result" / "tool"
        prop, chk = Q.load(res / "proposal.json") or {}, Q.load(res / "checks.json") or {}
        if not chk.get("ok"):
            raise ToolboxError(f"{cid}: the tool did not pass its checks, so it cannot be added")
        if CH.busy(p):
            raise ToolboxError("the studio agent is answering; add the tool when it has answered")
        name = prop["name"]
        raw = (res / "tool.py").read_bytes()
        sha = _sha(raw)
        if chk.get("sha256") and chk["sha256"] != sha:
            raise ToolboxError(f"{cid}: the script differs from the one checked")
        sv = dict(prop.get("serves") or {})
        file = sv.get("file") or "measures"
        lid = sv.get("id") or f"tool-{name}"
        brief_change = None
        if not sv.get("id"):
            files = DF.load(BR.brief_dir(p))
            if find_line(files, file, lid) is None:
                text = chk.get("line_text") or _new_line_text(sv.get("line"))
                r = BR.apply_changes(p, [{"file": file, "id": lid, "change": "added", "after": text, "ticked": True,
                                          "section": sv.get("section")}])
                if r.get("conflicts"):
                    raise ToolboxError(f"{cid}: the line could not be added: {r['conflicts'][0].get('why')}")
                brief_change = {"file": file, "id": lid, "text": text}
        v = 1 + max([x.get("v", 0) for x in versions_of(p, name)] + [0])
        vd = tool_dir(p, name, v)
        vd.mkdir(parents=True, exist_ok=True)
        (vd / "tool.py").write_bytes(raw)
        meta = {"format": "stc-studio-tool@1", "name": name, "v": v, "tag": tag(name, v), "title": prop.get("title"),
                "explains": prop.get("explains"), "serves": {"file": file, "id": lid}, "params": prop.get("params") or [],
                "output": prop.get("output") or {}, "aggregate": prop.get("aggregate"), "sha256": sha, "card": cid, "job": c["job"],
                "added": PJ.now(), "by": "the architect"}
        PJ.write_json(vd / "tool.json", meta)
        PJ.write_json(vd / "tests.json", {"tests": prop.get("tests") or [], "results": chk.get("tests") or []})
        shutil.copyfile(res / "checks.json", vd / "checks.json")
        entry = {k: meta[k] for k in ("v", "card", "job", "added", "sha256", "title", "serves", "params", "output", "aggregate")}
        t = doc["tools"].setdefault(name, {"current": None, "versions": []})
        t["versions"].append(entry)
        t["current"] = v
        c.update(state="added", added={"v": v, "at": meta["added"], "brief": brief_change})
        _save(p, doc)
        write_project_md(p)
    n = len(designs_with_measures(p))
    queue_values(p, name, v)
    return {"card": card_view(p, c), "tool": dict(meta, file=str(vd / "tool.py")), "brief": brief_change, "designs": n,
            "message": f"Tool '{prop.get('title')}' added; computing it for {n} designs"}


def dismiss(p, cid) -> dict:
    p = Path(p)
    with _LOCK:
        doc, c = _card(p, cid)
        if c.get("state") != "open":
            raise ToolboxError(f"{cid} is {c.get('state')}")
        c.update(state="dismissed", dismissed=PJ.now())
        _save(p, doc)
    return {"card": card_view(p, c)}


# ------------------------------------------------------------------------------------------------------ the values --

def cache_file(p, name: str, v, design: str) -> Path:
    return Path(p) / "cache" / "ptools" / tag(name, v) / (str(design).replace("/", "_") + ".json")


def _inputs(brief: dict, plan: dict) -> str:
    return _sha(json.dumps([brief, plan], sort_keys=True, ensure_ascii=False).encode("utf-8"))[:16]


def tool_line(p, t: dict) -> dict:
    """The line a tool reads in the project's brief now (its numbers as the architect set them)."""
    from . import brief as BR
    files = DF.load(BR.brief_dir(p))
    sv = t.get("serves") or {}
    return line_of(find_line(files, sv.get("file") or "measures", sv.get("id")), t.get("params") or [])


def compute_values(p, name: str, v: int, designs: list[str] | None = None) -> dict:
    """The tool `name@v` on `designs` (default: every design with measures of the project lacking a current value) in
    one guarded process; each value into `cache/ptools/<name>@<v>/<design>.json`."""
    p = Path(p)
    t = next((x for x in versions_of(p, name) if x.get("v") == v), None)
    if t is None:
        raise ToolboxError(f"the project has no tool {tag(name, v)}")
    line = tool_line(p, t)
    todo = designs if designs is not None else [d for d in designs_with_measures(p) if stored_value(p, d, name, v, line) is None]
    items = []
    for did in todo:
        try:
            b, pl = design_inputs(p, did)
        except ToolboxError:
            continue
        items.append({"key": did, "brief": b, "plan": pl, "line": line, "_inputs": _inputs(b, pl)})
    if not items:
        return {"tool": tag(name, v), "designs": 0}
    ans = run_batch(tool_dir(p, name, v) / "tool.py", [{k: x[k] for k in ("key", "brief", "plan", "line")} for x in items],
                    p / "cache" / "ptools" / "_runs" / tag(name, v))
    by = {it.get("key"): it for it in ans.get("items") or []}
    n = 0
    for x in items:
        # a design the batch gave no answer for (stopped at its time limit, or the tool failed when loaded) is stored
        # with that error, so it shows as failed instead of computing again and again
        it = by.get(x["key"]) or unanswered(ans)
        hv = headline(it.get("value"), t.get("output") or {})
        Q.dump(cache_file(p, name, v, x["key"]), {"format": VALUE_FORMAT, "design": x["key"], "tool": tag(name, v), "sha256": t.get("sha256"),
                                                  "line": line, "inputs": x["_inputs"], "value": it.get("value"), "headline": hv,
                                                  "error": it.get("error"), "refused": bool(it.get("refused")),
                                                  "timed_out": bool(it.get("timed_out")), "at": PJ.now()})
        n += 1
    return {"tool": tag(name, v), "designs": n}


def worker_key(p, name: str, v) -> tuple:
    return ("ptool", str(Path(p).resolve()), tag(name, v))


def queue_values(p, name: str, v: int) -> None:
    from . import worker as W
    key = worker_key(p, name, v)
    if not W.busy(key):
        W.submit(key, lambda: compute_values(p, name, v), W.BACKGROUND)


def stored_value(p, design: str, name: str, v: int, line: dict | None = None) -> dict | None:
    """The stored value document of tool `name@v` on `design` for `line` (the cache, else the job's `<k>.ptools.json`),
    or None."""
    c = Q.load(cache_file(p, name, v, design))
    if isinstance(c, dict) and (line is None or c.get("line") == line):
        try:
            b, pl = design_inputs(p, design)
            if c.get("inputs") == _inputs(b, pl):
                return c
        except ToolboxError:
            return None
    parts = str(design).split("/")
    if len(parts) == 3:
        pt = Q.load(Path(p) / "jobs" / parts[0] / "result" / "plans" / parts[1] / f"{parts[2]}.ptools.json")
        e = ((pt or {}).get("tools") or {}).get(tag(name, v)) if isinstance(pt, dict) else None
        if isinstance(e, dict) and (line is None or e.get("line") == line):
            return dict(e, design=design, tool=tag(name, v))
    return None


def value_of(p, design: str, t: dict, line: dict, queue: bool = True) -> tuple[dict | None, str | None, bool]:
    """(value document, version tag, stale) of the current tool `t` on `design`: its own version's value, else (while
    that is computed) the newest older version's, marked stale; a missing value is queued on the worker."""
    name, v = t["name"], t["v"]
    doc = stored_value(p, design, name, v, line)
    if doc is not None:
        return doc, tag(name, v), False
    if queue:
        queue_values(p, name, v)
        from . import worker as W
        if W.inline():
            doc = stored_value(p, design, name, v, line)
            if doc is not None:
                return doc, tag(name, v), False
    for old in sorted((x for x in versions_of(p, name) if x.get("v", 0) < v), key=lambda x: -x["v"]):
        d = stored_value(p, design, name, old["v"], None)
        if d is not None:
            return d, tag(name, old["v"]), True
    return None, None, False


def served_lines(p) -> dict:
    """{line id: the current tool serving it} of the project's tools (measures and criteria lines)."""
    return {(t.get("serves") or {}).get("id"): t for t in current_tools(p) if (t.get("serves") or {}).get("id")}


# ------------------------------------------------------------------------ the verdict of a tool on a criteria line --
# A tool serving a criteria line is a project check (STEP2.md 5.3, DP24): its verdict is shown beside the floorplan
# tools' check in the sheet and the edit bar; validity (`valid`) and the check's words stay the floorplan tools'. The
# verdict is the field `met` of the tool's answer (true or false), else its headline when its kind is flag (true is
# met). Each verdict names the tool and its version; a tool that cannot run (refused by the guard, stopped at its time
# limit, an error) says so in place of a verdict.

def criteria_tools(p, files: dict | None = None) -> list[tuple[dict, dict]]:
    """[(tool, line)] of the current tools that serve a ticked criteria line of the project's brief now."""
    from . import brief as BR
    tools = [t for t in current_tools(p) if (t.get("serves") or {}).get("file") == "criteria" and (t.get("serves") or {}).get("id")]
    if not tools:
        return []
    files = files if files is not None else DF.load(BR.brief_dir(p))
    out = []
    for t in tools:
        x = find_line(files, "criteria", t["serves"]["id"])
        if x is not None and x.get("ticked"):
            out.append((t, x))
    return out


def verdict_of(value, out_spec: dict | None) -> bool | None:
    """Whether the design meets the criteria line, from a tool's answer: its field `met`, else its headline when the
    kind is flag; None when the answer gives neither."""
    if isinstance(value, dict) and isinstance(value.get("met"), bool):
        return value["met"]
    if (out_spec or {}).get("kind") == "flag":
        h = headline(value, out_spec or {})
        return h if isinstance(h, bool) else None
    return None


def _shown(v) -> str:
    if isinstance(v, bool):
        return "yes" if v else "no"
    if isinstance(v, float):
        return f"{round(v, 2):g}"
    return str(v)


GUARD_WORDS = "REFUSED by the script guard: "


def check_entry(t: dict, x: dict | None, doc: dict | None, ver: str | None = None, stale: bool = False) -> dict:
    """One verdict of a project tool on a design (or a draft), for the sheet and the edit bar: {tool (`<name>@<v>` the
    value came from), current (the current version), name, title, line {id, title}, state (met | not met | no verdict
    | could not run | computing), reason (refused | timed out | error, when it could not run), value (the headline,
    when it is not the verdict itself), unit, stale (from an older version while the current one is computed),
    detail, words}."""
    out_spec = t.get("output") or {}
    ver = ver or t.get("tag")
    e = {"tool": ver, "current": t.get("tag"), "name": t.get("name"), "title": t.get("title"),
         "line": {"id": (t.get("serves") or {}).get("id"), "title": (x or {}).get("title")}, "state": "computing", "reason": None,
         "value": None, "unit": out_spec.get("unit") or "", "stale": bool(stale), "detail": None, "words": ""}
    who = f"the project's tool {ver}"
    if doc is None:
        e["words"] = f"{who} is computing this design"
        return e
    err = doc.get("error")
    refused = bool(doc.get("refused")) or (isinstance(err, str) and GUARD_WORDS in err)
    if refused or doc.get("timed_out") or err:
        e["state"] = "could not run"
        if refused:
            e["reason"] = "refused"
            e["detail"] = err.split(GUARD_WORDS, 1)[-1] if isinstance(err, str) else None
            e["words"] = f"{who} could not run: the guard refused what it tried" + (f" ({e['detail']})" if e["detail"] else "")
        elif doc.get("timed_out"):
            e["reason"] = "timed out"
            e["words"] = f"{who} could not run: it took longer than its time limit"
        else:
            e["reason"] = "error"
            e["detail"] = str(err)
            e["words"] = f"{who} could not run: it stopped with an error ({str(err)[:200]})"
        return e
    value = doc.get("value")
    met = verdict_of(value, out_spec)
    hv = headline(value, out_spec)
    if out_spec.get("headline") != "met" and out_spec.get("kind") != "flag" and hv is not None and not isinstance(hv, (dict, list)):
        e["value"] = hv
    shown = f" ({_shown(e['value'])}{' ' + e['unit'] if e['unit'] else ''})" if e["value"] is not None else ""
    old = f"; from version {ver.rsplit('@', 1)[-1]} while {t.get('tag')} is computed" if stale else ""
    if met is None:
        e["state"] = "no verdict"
        e["words"] = f"{who} gave no verdict: its answer has no field met (true or false){shown}{old}"
    else:
        e["state"] = "met" if met else "not met"
        e["words"] = f"{who}: {e['state']}{shown}{old}"
    return e


def project_checks(p, design: str, queue: bool = True, tools: list[tuple[dict, dict]] | None = None) -> list[dict]:
    """The verdicts of the project's criteria tools (`criteria_tools`, or `tools` when given) on a saved design
    (`J7/F2-03/A`), from their stored values (a missing one is queued on the measure worker and shows as computing)."""
    out = []
    for t, x in (tools if tools is not None else criteria_tools(p)):
        line = line_of(x, t.get("params") or [])
        doc, ver, stale = value_of(p, design, t, line, queue)
        if stale and doc is not None and doc.get("line") != line:
            # an older version's verdict holds only for the line as it was then; with another number it would mislead
            doc, ver, stale = None, t.get("tag"), False
        out.append(check_entry(t, x, doc, ver, stale))
    return out


def check_now(t: dict, x: dict, brief: dict, plan: dict, work_dir, timeout_s: float | None = None) -> dict:
    """The verdict of the criteria tool `t` (serving line `x`) on a plan not saved (the architect's draft), run now in one
    guarded process: the edit bar's project check, on the measure worker."""
    f = Path(t.get("file") or "")
    if not f.is_file():
        return check_entry(t, x, {"error": "the tool's file is missing from the toolbox"})
    if t.get("sha256") and _sha(f.read_bytes()) != t["sha256"]:
        return check_entry(t, x, {"error": "the tool's file differs from the one the architect added"})
    ans = run_batch(f, [{"key": "draft", "brief": brief, "plan": plan, "line": line_of(x, t.get("params") or [])}], work_dir, timeout_s)
    it = next((i for i in ans.get("items") or [] if i.get("key") == "draft"), None)
    return check_entry(t, x, it if it is not None else unanswered(ans))


# ------------------------------------------------------------------------------- the Documents panel's tools part --

def toolbox_view(p) -> list[dict]:
    """Every tool of the project for the Documents panel (STEP2.md section 7, "Tools of this project"): its title, the
    current version, the line it serves (measures or criteria, the line's text in the brief now) and every version,
    newest first (Open reads a version's `tool.json`, `checks.json` and `tool.py` through `tool_file`)."""
    from . import brief as BR
    led = ledger(p)
    if not led["tools"]:
        return []
    files = DF.load(BR.brief_dir(p))
    out = []
    for name, t in sorted(led["tools"].items()):
        vs = sorted((x for x in t.get("versions") or [] if isinstance(x, dict) and isinstance(x.get("v"), int)), key=lambda x: -x["v"])
        cur = next((x for x in vs if x["v"] == t.get("current")), vs[0] if vs else None)
        if cur is None:
            continue
        sv = cur.get("serves") or {}
        x = find_line(files, sv.get("file") or "measures", sv.get("id"))
        out.append({"name": name, "v": cur["v"], "tag": tag(name, cur["v"]), "title": cur.get("title"),
                    "serves": {"file": sv.get("file") or "measures", "id": sv.get("id"), "in_brief": x is not None,
                               "ticked": bool(x.get("ticked")) if x else None, "title": x.get("title") if x else None,
                               "text": x.get("text") if x else None},
                    "output": cur.get("output") or {}, "added": cur.get("added"), "job": cur.get("job"), "card": cur.get("card"),
                    "sha256": cur.get("sha256"),
                    "versions": [{"v": y["v"], "tag": tag(name, y["v"]), "current": y["v"] == cur["v"], "title": y.get("title"),
                                  "added": y.get("added"), "job": y.get("job"), "card": y.get("card"), "sha256": y.get("sha256"),
                                  "serves": y.get("serves") or {}} for y in vs]})
    return out


def _figure(t: dict) -> dict:
    agg = t.get("aggregate")
    out_spec = t.get("output") or {}
    h = out_spec.get("headline")
    unit = out_spec.get("unit") or ""
    if isinstance(agg, dict) and agg.get("rule") == "share":
        return {"rule": "share", "num": agg.get("num") or h, "den": agg.get("den") or "@area", "label": "share of the total", "unit": unit}
    rule = agg.get("rule") if isinstance(agg, dict) else agg
    fig = {"rule": rule or "mean", "of": h, "label": rule or "mean", "unit": unit}
    if rule == "count_if":
        fig["is"] = True
    return fig


def tool_row(p, x: dict, aps: list[dict], t: dict, queue: bool = True) -> dict:
    """A row of the Numbers for a line served by a project tool: the tool's values per apartment (`from: project tool`,
    its version), aggregated by the tool's rule."""
    from . import perf as PF
    lid = DF.label(x)
    line = line_of(x, t.get("params") or [])
    fig = _figure(t)
    better = (t.get("output") or {}).get("better")
    worst = {"of": (t.get("output") or {}).get("headline"), "is": "lowest" if better == "higher" else "highest",
             "label": "lowest" if better == "higher" else "highest"} if better in ("higher", "lower") else None
    rule = {"unit": fig.get("unit", ""), "figures": [fig], "worst": worst}
    c = {"apartments": len(aps), "with_design": 0, "without_design": 0, "not_fitting": 0, "counted": 0, "not_applicable": 0,
         "not_computed": 0, "judge": 0, "computing": 0, "failed": 0, "stale": 0, "preview": 0, "draft": 0, "agent": 0}
    per, counted = [], []
    for ap in aps:
        e = {"apartment": ap["apartment"], "design": ap["design"], "state": ap["state"], "value": None, "from": None, "version": None,
             "why": ap["why"], "preview": ap["preview"], "draft": ap["draft"], "stale": False}
        c["with_design"] += ap["design"] is not None
        c["preview"] += ap["preview"]
        c["draft"] += ap["draft"]
        if ap["state"] == "no design":
            c["without_design"] += 1
        elif ap["state"] == "not fitting":
            c["not_fitting"] += 1
        elif ap["draft"] or not ap["design"]:
            e.update(state="not computed", why="the project's tool runs on saved designs (save the edit to count it)")
            c["not_computed"] += 1
        else:
            doc, ver, stale = value_of(p, ap["design"], t, line, queue)
            if doc is None:
                e.update(state="computing", why=f"the tool {t['tag']} is computing this design")
                c["computing"] += 1
            elif doc.get("error"):
                e.update(state="failed", why=f"the tool {ver} failed: {doc['error']}", version=ver)
                c["failed"] += 1
            else:
                val = doc.get("value")
                e.update(state="ok", value=PF._round(headline(val, t.get("output") or {})), **{"from": "project tool"}, version=ver,
                         stale=stale, tool=ver, sha256=doc.get("sha256"))
                counted.append((ap["apartment"], val, ap["area"]))
                c["counted"] += 1
                c["stale"] += stale
        per.append(e)
    row = {"id": lid, "title": x.get("title"), "section": x.get("section"), "status": "tool", "why": None, "unit": fig.get("unit", ""),
           "rule": None, "value": None, "figures": [], "worst": None, "range": None, "from": "project tool", "tool": t["tag"],
           "tool_title": t.get("title"), "per_apartment": per, "counts": c, "note": PF._note(c)}
    if counted:
        row.update(PF.aggregate(rule, counted), **{"from": "project tool"})
    else:
        row["rule"] = PF.RULE_WORDS.get(fig["rule"], fig["rule"])
    return row


# ---------------------------------------------------------------------------------------- jobs and the runner --

def project_md(p) -> str:
    """`toolbox/project.md`: the project's tools, the line each serves, how to run one."""
    tools = current_tools(p)
    out = ["# The project's own tools", "",
           "Tools that agents of this project wrote and the architect added to its toolbox (decision DP23). Each serves one line of "
           "the brief; the studio computes it on every design and the Numbers take that line from it. In a job, run one on a "
           "plan with `python tools/ptool.py <tool> <apartment> <plan>`; its numbers name the tool and its version "
           "(`<name>@<v>`). A tool changes only by a new proposal and the architect's click (job_protocol.md section 9), never inside a job.", ""]
    if not tools:
        out.append("(none yet)")
    for t in tools:
        sv = t.get("serves") or {}
        o = t.get("output") or {}
        out += [f"## {t['tag']}: {t.get('title')}", "",
                f"- Serves: {sv.get('file')}.md line `{sv.get('id')}`.",
                f"- Value: `{o.get('headline')}` ({o.get('kind')}{', ' + o['unit'] if o.get('unit') else ''}; better: {o.get('better') or 'neither'}); "
                f"over several apartments: {t.get('aggregate') if not isinstance(t.get('aggregate'), dict) else t['aggregate'].get('rule')}.",
                f"- Reads the line's numbers: " + (", ".join(f"{x.get('name')} (bold number {x.get('index')}, default {x.get('default')})"
                                                           for x in t.get("params") or []) or "none") + ".",
                f"- Added {t.get('added')} from job {t.get('job')} (card {t.get('card')}); sha256 {str(t.get('sha256'))[:12]}.", ""]
    return "\n".join(out).rstrip() + "\n"


def write_project_md(p) -> Path:
    f = tdir(p) / "project.md"
    PJ.write_bytes(f, project_md(p).encode("utf-8"))
    return f


def freeze_into_job(p, job_dir, files: dict) -> dict:
    """At confirm (an offline job with the tool wrappers): `agent/toolbox/project.md`, a readable copy of every tool
    (`agent/toolbox/tools/<name>.py`) and the copy the wrapper runs, out of the agent's reach
    (`frozen/ptools/<name>@<v>/tool.py`); returns the `ptools` block of `tools/settings.json`: {name: {v, tag, tool,
    line (as the job's brief has it), output, title, sha256}}."""
    p, d = Path(p), Path(job_dir)
    agent = d / "agent"
    out = {}
    tools = current_tools(p)
    (agent / "toolbox").mkdir(parents=True, exist_ok=True)
    PJ.write_bytes(agent / "toolbox" / "project.md", project_md(p).encode("utf-8"))
    for t in tools:
        src = Path(t["file"])
        if not src.is_file():
            continue
        fz = d / "frozen" / "ptools" / t["tag"] / "tool.py"
        fz.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, fz)
        (agent / "toolbox" / "tools").mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, agent / "toolbox" / "tools" / f"{t['name']}.py")
        sv = t.get("serves") or {}
        line = line_of(find_line(files, sv.get("file") or "measures", sv.get("id")), t.get("params") or [])
        out[t["name"]] = {"v": t["v"], "tag": t["tag"], "tool": f"frozen/ptools/{t['tag']}/tool.py", "line": line,
                          "output": t.get("output") or {}, "title": t.get("title"), "sha256": t.get("sha256"), "serves": sv}
    return out


def run_on_plans(d, job: dict, run: dict, plans: dict) -> None:
    """The runner's measuring step: every project tool frozen for the job (`tools/settings.json` `ptools`) on every
    plan, one guarded process per tool, into `result/plans/<apt>/<k>.ptools.json`."""
    d = Path(d)
    s = Q.load(d / "agent" / "tools" / "settings.json") or {}
    pts = s.get("ptools") or {}
    if not pts or not plans:
        return
    docs: dict = {}
    for name, t in sorted(pts.items()):
        items = []
        for apt, ks in plans.items():
            for k in ks:
                brief = Q.load(JF.plan_brief_file(d, apt, k)) or {}
                plan = Q.load(d / "result" / "plans" / apt / f"{k}.layout.json") or {}
                items.append({"key": f"{apt}/{k}", "brief": brief, "plan": plan, "line": t.get("line") or {}})
        tool = d / t["tool"]
        if not tool.is_file():
            run.setdefault("problems", []).append(f"the project tool {t.get('tag')} is missing from the job's frozen copy")
            continue
        ans = run_batch(tool, items, d / "frozen" / "ptool_measure" / t["tag"])
        by = {it.get("key"): it for it in ans.get("items") or []}
        for x in items:
            it = by.get(x["key"]) or unanswered(ans)
            hv = headline(it.get("value"), t.get("output") or {})
            docs.setdefault(x["key"], {})[t["tag"]] = {"value": it.get("value"), "headline": hv, "error": it.get("error"),
                                                       "refused": bool(it.get("refused")), "timed_out": bool(it.get("timed_out")),
                                                       "sha256": t.get("sha256"), "line": t.get("line"), "serves": t.get("serves")}
            if it.get("error"):
                run.setdefault("problems", []).append(f"the project tool {t['tag']} failed on {x['key']}: {it['error']}"[:300])
    for key, tools in docs.items():
        apt, k = key.split("/")
        Q.dump(d / "result" / "plans" / apt / f"{k}.ptools.json", {"format": PLAN_TOOLS_FORMAT, "tools": tools})


# ------------------------------------------------------------------------------------------------- the view --

def write_view(p, view_dir) -> list[str]:
    """`toolbox.md` of the orchestrator's view: the project's tools and the open cards (the view's hook)."""
    p = Path(p)
    doc = ledger(p)
    if not doc["tools"] and not doc["cards"]:
        return []
    lines = [project_md(p).rstrip(), "", "## Tool cards", ""]
    for c in cards(p):
        lines.append(f"- {c['id']} from {c.get('job')}: {c.get('title')} ({c.get('name')}), {c.get('state')}"
                     + ("" if c.get("ok") else ", its checks failed (no Add)") + ".")
    f = Path(view_dir) / "toolbox.md"
    f.parent.mkdir(parents=True, exist_ok=True)
    data = ("\n".join(lines).rstrip() + "\n").encode("utf-8")
    if not (f.is_file() and f.read_bytes() == data):
        PJ.write_bytes(f, data)
    return ["toolbox.md"]


# ------------------------------------------------------------------------------------------------------ routes --

def _project(body) -> Path:
    return PJ.body_project(body)


def _tool_add(query, body):
    body = body or {}
    return 200, add(_project(body), body.get("card"))


def _tool_dismiss(query, body):
    body = body or {}
    return 200, dismiss(_project(body), body.get("card"))


def _tools(query, body):
    p = _project(body or {})
    return 200, {"cards": cards(p), "tools": current_tools(p), "toolbox": toolbox_view(p)}


CTYPES = {".py": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8",
          ".json": "application/json", ".png": "image/png", ".csv": "text/plain; charset=utf-8"}


def tool_file(p, *, tool=None, v=None, card=None, job=None, path=None) -> tuple[bytes, str]:
    """A file under `toolbox/tools/<tool>/<v>/`, the card's `result/tool/`, or a job's `result/scripts/`, nothing else."""
    p = Path(p)
    if not isinstance(path, str) or not path or ".." in path.replace("\\", "/").split("/"):
        raise ToolboxError("give the file's path inside the tool's folder")
    if tool is not None:
        if not isinstance(tool, str) or not re.fullmatch(r"[a-z][a-z0-9_]{0,39}", tool) or not str(v or "").isdigit():
            raise ToolboxError("give a tool name and its version")
        base = tool_dir(p, tool, int(v))
    elif card is not None:
        _, c = _card(p, card)
        base = p / "jobs" / c["job"] / "result" / "tool"
    elif job is not None:
        if not isinstance(job, str) or not re.fullmatch(r"J\d+", job) or not path.replace("\\", "/").startswith("scripts/"):
            raise ToolboxError("a job's file is one of its result/scripts/")
        base = p / "jobs" / job / "result"
    else:
        raise ToolboxError("give tool and v, card, or job")
    f = (base / path).resolve()
    if not f.is_relative_to(base.resolve()) or not f.is_file():
        raise ToolboxError(f"no file {path}")
    return f.read_bytes(), CTYPES.get(f.suffix.lower(), "application/octet-stream")


def _tool_file(query, body):
    q = query or {}
    p = _project({"folder": q.get("folder")})
    data, ctype = tool_file(p, tool=q.get("tool"), v=q.get("v"), card=q.get("card"), job=q.get("job"), path=q.get("path"))
    return 200, data, ctype


ROUTES = {("POST", PREFIX + "tool_add"): _tool_add,
          ("POST", PREFIX + "tool_dismiss"): _tool_dismiss,
          ("POST", PREFIX + "tools"): _tools,
          ("GET", PREFIX + "tool_file"): _tool_file}
