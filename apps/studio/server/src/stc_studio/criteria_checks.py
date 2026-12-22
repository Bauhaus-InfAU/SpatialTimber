"""Criteria that are really checked (decisions IN108 to IN112; handover H343, ticket T029).

Every criteria line of the brief knows what enforces it (`stc.floorplan.linestate`): a check of the tools (`standard`),
an approved project check (`project`), or nothing yet (`none`: "not checked yet"; a line the project added, a reworded
line, a changed number the checks cannot read, a line no tool checks). A line "not checked yet" is never counted as met:
the judge of stored facts (`compliance.Judge`: the archive check, Floor's furnishable share, the fill's `own_filter`)
leaves it out, and `unchecked_lines` lists it for the step bar (`pipeline.archive_ready`, H341).

Writing a check (IN108): when a ticked criteria line is "not checked yet", the studio starts a job of kind `check` for it
(the job machinery with the Claude agent of `job_agents.json`): its folder holds the line, the brief, archive interiors
as samples (`samples/<id>.json`: the brief and the plan with the tools' measurements, `projectchecks.check_input`) and
`tools/try_check.py`; the agent writes `scripts/<name>.py` (`measure(brief, plan, line)` returning `met`, the project
toolbox form of DP23) and `tool_proposal.json` with at least 3 worked samples. After its turn the runner calls
`after_agent`: the automatic checks (static, `measure`, the line served, the worked samples within tolerance, a verdict
`met` without error within 5 s on every sample, two runs alike), then the trial on every archive interior with stored
facts (`trial`), the summary in `result/check/summary.json` ("Kitchen at least 8 m²: 1,402 of 1,711 archive interiors
comply", three that fail with the measured value, and what the archive check of the brief gives with the check). The architect
approves or rejects it in the Brief's Criteria tab (`decide`); an approved check is copied to
`<project>/toolbox/checks/<L>/` with its values and from then on counts everywhere (`annotate` puts it on the line read
by `candidates.files_of`). A reworded line loses its check; a changed number keeps it (the check reads the line's numbers).

The record `<project>/brief/checks.json`: `{format, checks: {L<n>: {id, line, text, title, job, created, decision:
approved | rejected | null, decided}}, last: {criteria (the text stamped last), stamp}}`; a check's state is read from
its job (`writing`, `failed`, `ready`) and its decision. The brief's stamp of a criteria change (IN109):
`<project>/brief/criteria_state.json` `{format, stamp, at, changes, archive: {state: checking | done | failed, complies,
interiors, key, seconds}}`, written by `sync` (after every edit route and on every brief read, so a change by the chat or
a brief job is seen too), the archive check re-run at once on a thread (3 to 5 s).
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import sys
import threading
import time
from pathlib import Path

from stc.floorplan import designfiles as DF
from stc.floorplan import linestate as LS
from stc.floorplan import option_scores as _OS
from stc.floorplan.option_scores import SHAPE_FIELDS, _PROOFS, _VIDS, _proof, _variant_of  # noqa: F401  (moved to stc)
from stc.floorplan import projectchecks as PC
from . import chatlock as CLK
from . import formats as FM
from . import project as PJ
from . import queue as Q
from . import texts as T

FORMAT = "stc-studio-criteria-checks@1"
STATE_FORMAT = "stc-studio-criteria-state@1"
SUMMARY_FORMAT = "stc-studio-check-summary@1"
FILE = "checks.json"
STATE_FILE = "criteria_state.json"
PREFIX = "/api/studio/"
N_SAMPLES = 24
N_FAILS = 3
AUTO_ENV = "STC_STUDIO_CHECK_AUTO"     # "0": no job is started by itself (a test, or the architect's choice)
RECHECK_ENV = "STC_STUDIO_CRITERIA_RECHECK"   # "0": a change is stamped, the archive is not checked again (the tests)
CACHE_ENV = "STC_STUDIO_FACTS_CACHE"   # another store of facts than <home>/archive/facts.sqlite (the tests' copy)
_LOCK = threading.RLock()
_THREADS: dict = {}


class CheckError(ValueError):
    pass


def _brief():
    from . import brief as BR
    return BR


def record_path(p) -> Path:
    return Path(p) / "brief" / FILE


def state_path(p) -> Path:
    return Path(p) / "brief" / STATE_FILE


def load(p) -> dict:
    doc = PJ.read_json(record_path(p)) or {}
    if not isinstance(doc, dict) or not FM.same(doc.get("format"), FORMAT):
        doc = {"format": FORMAT, "checks": {}, "last": None}
    doc.setdefault("checks", {})
    return doc


def save(p, doc: dict) -> None:
    PJ.write_json(record_path(p), doc)


def check_dir(p, cid: str) -> Path:
    return Path(p) / "toolbox" / "checks" / cid


def _job_dir(p, jid: str) -> Path:
    return Path(p) / "jobs" / jid


def _sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


# --------------------------------------------------------------------------------------------- the line states --

def _approved(doc: dict) -> dict:
    """{line id: the newest approved check record}."""
    out = {}
    for c in sorted(doc["checks"].values(), key=lambda c: int(c["id"][1:])):
        if c.get("decision") == "approved":
            out[c["line"]] = c
    return out


def check_entry(p, c: dict) -> dict | None:
    """The `check` a criteria line carries for an approved record (`linestate.project_check_of`), None when its files
    are missing."""
    d = check_dir(p, c["id"])
    prop = PJ.read_json(d / "proposal.json") or {}
    f = d / "tool.py"
    if not f.is_file():
        return None
    return {"id": c["id"], "tag": f"{c['id']}:{prop.get('name') or 'check'}", "sha256": _sha(f.read_bytes()), "file": str(f),
            "values": str(d / "values"), "params": prop.get("params") or [], "output": prop.get("output") or {}, "text": c["text"],
            "title": prop.get("title")}


def annotate(p, files: dict) -> dict:
    """`files` with every criteria line that has an approved check carrying it (`check`); the line keeps it only while
    its words are those the check was written for (`linestate.project_check_of`). The files' content then names the
    check (its sha256), so every key made of the files (`candidates.own_shape`) changes with an approval."""
    doc = load(p)
    ap = _approved(doc)
    if not ap:
        return files
    crit = []
    for x in files.get("criteria") or []:
        c = ap.get(x.get("id"))
        e = check_entry(p, c) if c else None
        crit.append(dict(x, check=e) if e else x)
    return dict(files, criteria=crit)


def _job_state(p, c: dict) -> str:
    """writing | failed | ready | approved | rejected | stale of a check record."""
    if c.get("decision") in ("approved", "rejected"):
        return c["decision"]
    if not c.get("job"):
        return "failed"
    d = _job_dir(p, c["job"])
    st = (Q.read_status(d) or {}).get("state")
    if st in (None, "waiting", "working", "measuring", "reviewing", "asking"):
        return "writing"
    s = PJ.read_json(d / "result" / "check" / "summary.json")
    if st == "done" and isinstance(s, dict) and s.get("ok"):
        return "ready"
    return "failed"


def summary_of(p, c: dict) -> dict | None:
    if not c.get("job"):
        return None
    s = PJ.read_json(_job_dir(p, c["job"]) / "result" / "check" / "summary.json")
    return s if isinstance(s, dict) else None


def line_states(p, files: dict | None = None) -> list[dict]:
    """Per criteria line (ticked or not): {id, title, ticked, state (standard | project | none), kind, why, check (the
    approved check's tag), writing (the newest check record for the line as it reads now, not decided: {id, state, job,
    summary})}."""
    files = files if files is not None else annotate(p, DF.load(_brief().brief_dir(p)))
    doc = load(p)
    out = []
    for x in files.get("criteria") or []:
        s = LS.line_state(x)
        pend = None
        for c in sorted(doc["checks"].values(), key=lambda c: -int(c["id"][1:])):
            if c["line"] == x.get("id") and c.get("decision") is None and (c["text"] == x["text"] or LS.numbers_only(c["text"], x["text"])):
                st = _job_state(p, c)
                sm = summary_of(p, c) if st in ("ready", "failed") else None
                pend = {"id": c["id"], "state": st, "job": c.get("job"), "summary": sm}
                break
        out.append({"id": x.get("id"), "title": x.get("title"), "ticked": bool(x.get("ticked")), "state": s["state"], "kind": s["kind"],
                    "why": s["why"], "check": (s.get("check") or {}).get("tag"), "pending": pend})
    return out


def unchecked_lines(p, files: dict | None = None) -> list[dict]:
    """The ticked criteria lines no check enforces (IN108): [{id, title, kind, why, pending}]; the seam of the step bar
    (`pipeline.unchecked_lines`, H341)."""
    return [{k: x[k] for k in ("id", "title", "kind", "why", "pending")} for x in line_states(p, files)
            if x["ticked"] and x["state"] == "none"]


# ---------------------------------------------------------------------------------- the stamp of a change (IN109) --

def _criteria_text(p) -> str:
    f = _brief().brief_dir(p) / "criteria.md"
    return f.read_bytes().decode("utf-8", errors="replace") if f.is_file() else ""


def read_state(p) -> dict | None:
    d = PJ.read_json(state_path(p))
    return d if isinstance(d, dict) and FM.same(d.get("format"), STATE_FORMAT) else None


def _archive_check(p, stamp: str) -> None:
    """The archive check under the project's criteria now (`candidates.own_shape`), into the stamp when it is still the
    newest."""
    from . import candidates as C
    t0 = time.time()
    try:
        own = C.own_shape(p, C.files_of(p), C.zones_of())
        cnt = own.get("counts") or {}
        arch = {"state": "done", "complies": cnt.get("complies"), "interiors": cnt.get("interiors"), "key": own.get("key"),
                "way": own.get("way"), "seconds": round(time.time() - t0, 2)}
        try:            # H346: the stretched criteria step on the same stamp (limits, the current subdivision's lists)
            from . import parametric as PM
            t1 = time.time()
            arch["stretched"] = dict(PM.after_criteria(p, own=own), seconds=round(time.time() - t1, 3))
        except Exception as e:   # noqa: BLE001  (the archive check stands; stretched lists follow on their next read)
            arch["stretched"] = {"error": f"{type(e).__name__}: {e}"[:300]}
    except Exception as e:   # noqa: BLE001
        arch = {"state": "failed", "error": f"{type(e).__name__}: {e}"[:300], "seconds": round(time.time() - t0, 2)}
    with _LOCK:
        st = read_state(p)
        if st and st.get("stamp") == stamp:
            st["archive"] = arch
            PJ.write_json(state_path(p), st)


def recheck(p, stamp: str, wait: bool = False) -> None:
    """Run the archive check for the stamp `stamp` on a thread (or now, `wait`)."""
    if wait:
        _archive_check(p, stamp)
        return
    t = threading.Thread(target=_archive_check, args=(p, stamp), daemon=True, name=f"criteria-recheck-{stamp}")
    _THREADS[str(p)] = t
    t.start()


def wait_recheck(p, timeout: float = 60.0) -> None:
    t = _THREADS.get(str(p))
    if t is not None:
        t.join(timeout)


def sync(p, *, background: bool = True, start: bool | None = None) -> dict | None:
    """After any change of the brief: when the criteria differ from those stamped last, stamp the change (the changed
    lines, the time), re-run the archive check at once (IN109) and start a check job for every ticked line "not checked
    yet" that has none (IN108). Returns the new stamp, or None when nothing changed. The first call of a project
    records its criteria without a change."""
    BR = _brief()
    text = _criteria_text(p)
    with _LOCK:
        doc = load(p)
        last = doc.get("last") or None
        if last is not None and last.get("criteria") == text:
            return None
        stamp = hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]
        changes = BR.diff_lines({"criteria.md": last["criteria"]}, {"criteria.md": text}) if last else []
        doc["last"] = {"criteria": text, "stamp": stamp, "at": PJ.now()}
        save(p, doc)
        if last is None:
            return None
        st = {"format": STATE_FORMAT, "stamp": stamp, "at": PJ.now(), "changes": BR.describe(changes),
              "changed": [{k: c.get(k) for k in ("id", "change")} for c in changes],
              "archive": {"state": "checking"}}
        if os.environ.get(RECHECK_ENV, "1") == "0":
            st["archive"] = {"state": "off"}
        PJ.write_json(state_path(p), st)
    if st["archive"]["state"] == "checking":
        recheck(p, stamp, wait=not background)
    if (start if start is not None else os.environ.get(AUTO_ENV, "1") != "0") and not CLK.agents_locked():
        for x in unchecked_lines(p):
            if x["pending"] is None and x["id"]:
                try:
                    start_check(p, x["id"])
                except Exception as e:   # noqa: BLE001  (the stamp stands; the line stays "not checked yet")
                    PJ.write_json(Path(p) / "brief" / ".check_error.json", {"line": x["id"], "error": str(e)[:400], "at": PJ.now()})
    return st


def criteria_state(p) -> dict:
    """{stamp, at, changes, archive {state, complies, interiors, ...}, unchecked [..]}: what the step bar shows
    ("Criteria changed: 1,249 of 1,711 archive interiors comply")."""
    st = read_state(p) or {"format": STATE_FORMAT, "stamp": None, "at": None, "changes": "", "changed": [], "archive": None}
    out = dict(st, unchecked=unchecked_lines(p))
    a = st.get("archive") or {}
    if a.get("state") == "done" and a.get("interiors"):
        out["words"] = T.coded(f"Criteria changed: {a['complies']:,} of {a['interiors']:,} archive interiors comply", "criteria.changed",
                               k=a["complies"], n=a["interiors"])
    elif a.get("state") == "checking":
        out["words"] = T.coded("Criteria changed: the archive is being checked", "criteria.changed.checking")
    return T.beside(out, "words") if "words" in out else out


def rev(p) -> str:
    """A short hash of what the Criteria tab shows of the checks: the record, the stamp and the check jobs' states."""
    h = hashlib.sha1()
    for f in (record_path(p), state_path(p)):
        try:
            st = f.stat()
            h.update(f"{f.name}{st.st_size}{st.st_mtime_ns}".encode())
        except OSError:
            h.update(b"-")
    for c in load(p)["checks"].values():
        if c.get("job") and c.get("decision") is None:
            d = _job_dir(p, c["job"])
            for f in (d / "status.json", d / "result" / "check" / "summary.json"):
                try:
                    h.update(str(f.stat().st_mtime_ns).encode())
                except OSError:
                    h.update(b"-")
    return h.hexdigest()[:8]


# ------------------------------------------------------------------------------------------ the check job (IN108) --

def _line(p, lid: str) -> dict:
    x = next((x for x in DF.load(_brief().brief_dir(p)).get("criteria") or [] if x.get("id") == lid), None)
    if x is None:
        raise CheckError(f"the criteria have no line {lid!r}")
    return x


def start_check(p, lid: str, agent: str | None = None) -> dict:
    """Start the job that writes a check for criteria line `lid` as it reads now: the record `L<n>` and job `J<n>` of
    kind `check`, confirmed and queued at once (the line's edit is the architect's go, IN108)."""
    from . import jobs as JB
    CLK.refuse_agents()
    x = _line(p, lid)
    title = x.get("title") or lid
    with _LOCK:
        cid = PJ.next_id(p, "check")
        doc = load(p)
        doc["checks"][cid] = {"id": cid, "line": lid, "text": x["text"], "title": title, "job": None, "created": PJ.now(),
                              "decision": None, "decided": None}
        save(p, doc)
    job_doc = {"kind": "check", "title": f"Check for: {title}"[:120],
               "summary": f"Write the check for the criteria line \"{title}\" and try it on the archive (IN108).",
               "instructions": (f"Write a check for the criteria line {lid}: {x['text']}"), "apartments": [],
               "suggested": {"agent": agent or "claude-code"}}
    jid = JB.add_proposal(p, job_doc, None)
    job = JB.load_job(p, jid)
    job["check"] = {"id": cid, "line": lid, "text": x["text"]}
    JB.save_job(p, job)
    with _LOCK:
        doc = load(p)
        doc["checks"][cid]["job"] = jid
        save(p, doc)
    JB.confirm(p, jid, agent=agent)
    return {"check": cid, "job": jid, "line": lid}


def samples(home, n: int = N_SAMPLES, cache=None) -> list[dict]:
    """`n` archive interiors with stored facts for a check job: spread over the apartment types, in the archive's order
    (the same choice every time): [{key (the interior id), apt_type, brief, plan (with `measured`)}]."""
    got = sorted(archive_facts(home, cache=cache), key=lambda rf: rf[0]["id"])
    by: dict = {}
    for r, f in got:
        by.setdefault(str(r.get("apt_type")), []).append((r, f))
    types = sorted(by)
    per = {t: n // len(types) + (1 if i < n % len(types) else 0) for i, t in enumerate(types)} if types else {}
    out = []
    for t in types:
        lst, m = by[t], min(per[t], len(by[t]))
        for i in range(m):          # evenly over the type's interiors (sorted by id): the same choice every time
            r, f = lst[(i * len(lst)) // m]
            b, pl = PC.check_input(f)
            out.append({"key": r["id"], "apt_type": r.get("apt_type"), "brief": b, "plan": pl})
    return out


def archive_facts(home, cache=None) -> list[tuple[dict, dict]]:
    """[(interior row, facts)] of every archive interior with stored facts on its own shape under the master's zone
    list (as the archive check reads them)."""
    from stc.floorplan import compliance as CO
    from stc.floorplan import tools as T
    home = Path(home)
    cache = cache or os.environ.get(CACHE_ENV) or None
    cpath = Path(cache) if cache else CO.default_cache(home)
    if not cpath.is_file():
        return []
    fset = T.furniture_set_in_use()
    stamp = T.tools_stamp(fset)["id"]
    zkey = CO.store_zones_key(None)
    st = CO.FactsStore(cpath)
    try:
        rows, _info = CO.interiors(home, None, st)
        keys = {CO.facts_key(r["id"], r["shape_id"], stamp, fset, zkey): r for r in rows if not r.get("left_out")}
        got = st.get_many(keys)
    finally:
        st.close()
    return [(r, got[k]) for k, r in keys.items() if k in got and got[k].get("meas")]


CHECK_FORM = """# The check you write (job_protocol.md section 9, as a check of one criteria line)

Write `scripts/<name>.py` with `measure(brief, plan, line)` and `tool_proposal.json` in this folder.

- `measure` gets one apartment: `brief` (its outline, edges, type), `plan` (the drawing: `grid`, `legend` letter -> room type, `doors`) and `plan["measured"]`, the tools' measurements of that plan: `rooms` [{letter, type, area_m2 (the floor inside the walls, what the size rules read), cells, cell_area_m2 (on the wall centre lines), width_m (clear width), corners, aspect, facade_m, windows, n_doors, entered_from, kitchen_kind}], `apartment` {type ("1r" to "5r"), n_rooms, area_m2}, `zones` [{letter, type, area_m2, depth_m}]. `line` is `{"title", "numbers" (the line's bold numbers as written), "params": {<name>: value}}`. Room types are: Living room, Studio, Bedroom, Children, Kitchen, Open kitchen, Bathroom, WC, Corridor.
- Return a dict with `met` (true or false: does the apartment meet the line?) and the value you measured as the headline (for example `{"met": false, "kitchen_m2": 6.4, "words": "the kitchen has 6.4 m², the line asks at least 8 m²"}`). An apartment the line does not concern (no kitchen at all, when the line is about kitchens) meets it: `met` true, and say so in `words`. Read the line's numbers through `line["params"]`, so a number the architect changes reaches the check.
- `tool_proposal.json`: `{"name", "title", "explains" (2 to 6 plain sentences for the architect), "serves": {"file": "criteria", "id": "<the line's id>"}, "script": "scripts/<name>.py", "params": [{"index", "name", "unit", "default"}], "output": {"headline": "<field>", "unit", "kind": "number" | "count" | "flag" | "category", "better": "higher" | "lower" | null}, "aggregate": "lowest", "tests": [{"design": "<sample id>", "expect": {"met": true, "<field>": value}, "tolerance": 0.01, "why": "worked out by hand"}]}`: at least 3 tests on samples of `samples/` you worked out by hand, among them at least one that fails the line when a sample does.
- Try it with `python tools/try_check.py scripts/<name>.py` (every sample, the value and the verdict per sample) before you finish. The script may import only what job_protocol.md section 8 allows and reads no file.
"""

CHECK_PROMPT = """# Your task: job {job}, a check for one criteria line

You write the check of one line of the design criteria, so the studio can enforce it on every archive interior and every design (decision IN108). Everything you need is in this folder; do not read or write outside it.

1. The line: `line.json` (also in `design/criteria.md`, where only ticked lines are in force):

   {text}

2. Read `check_form.md` (the form of the check and of `tool_proposal.json`), then a few samples in `samples/` (archive interiors: the brief and the plan with the tools' measurements) to see the data.
3. Write `scripts/<name>.py` and try it on every sample: `python tools/try_check.py scripts/<name>.py`. Check by hand, on at least 3 samples, that the values are right; put them as `tests` into `tool_proposal.json`.
4. When the line cannot be checked from the plan and its measurements (it asks for something the drawing does not hold), say so in `report.md` in two sentences and write no proposal.
5. Write `report.md`: two or three sentences for the architect on how the check reads the line. Then stop. Your time limit is {time_limit} minutes; aim to finish within a few minutes.
"""


def write_agent(job_dir, job: dict, brief_files: dict, home) -> Path:
    """The agent folder of a check job (`jobfolder.write_agent` hands over): `design/`, `line.json`, `samples/`,
    `check_form.md`, `prompt.md`, the tools `try_check.py` and `py.py`."""
    from . import jobfolder as JF
    from .sandbox import wrappers as SW
    root = Path(job_dir) / "agent"
    for f in DF.FILES:
        JF._write(root / "design" / f"{f}.md", brief_files.get(f"{f}.md", ""))
    files = DF.load(root / "design")
    ck = job.get("check") or {}
    x = next((x for x in files.get("criteria") or [] if x.get("id") == ck.get("line")), None)
    if x is None:
        raise CheckError(f"the job's brief has no criteria line {ck.get('line')!r}")
    JF._dump(root / "line.json", {"file": "criteria", "id": x["id"], "title": x["title"], "text": x["text"], "sentence": x["sentence"],
                                  "numbers": DF.numbers(x), "ticked": x["ticked"]})
    for s in samples(home):
        JF._dump(root / "samples" / f"{s['key']}.json", s)
    JF._write(root / "check_form.md", CHECK_FORM)
    lim = job["limits"]
    JF._common(root, job, [], CHECK_PROMPT.replace("{job}", job["id"]).replace("{text}", x["text"]).replace(
        "{time_limit}", f"{lim['agent_min']:g}"))
    s = {"job": job["id"], "kind": job["kind"], "role": "check", "python": sys.executable, "src": JF.OC.src(),
         "tool_timeout_s": float(lim["tool_s"]), "apartments": [], "scripts": SW.settings(), "ptools": {}}
    JF._dump(root / "tools" / "settings.json", s)
    JF._write(root / "tools" / "py.py", SW.py_wrapper())
    JF._write(root / "tools" / "try_check.py", JF.module_wrapper("try_check"))
    JF._write(root / "tools" / "README.md", "# Tools of this job\n\n- `python tools/try_check.py scripts/<name>.py`: runs your "
              "check on every sample of `samples/` behind the studio's guard and prints per sample the verdict and the value.\n"
              "- `python tools/py.py -c \"<code>\"`: Python behind the studio's guard (job_protocol.md section 8).\n")
    (root / "scripts").mkdir(exist_ok=True)
    JF.seal_tools(job_dir)
    return root


def _sample_items(root: Path, line: dict) -> list[dict]:
    out = []
    for f in sorted((root / "samples").glob("*.json")):
        s = json.loads(f.read_bytes().decode("utf-8"))
        out.append({"key": s["key"], "brief": s["brief"], "plan": s["plan"], "line": line})
    return out


def _proposal_line(root: Path, prop: dict) -> tuple[dict, dict]:
    files = DF.load(root / "design")
    lj = json.loads((root / "line.json").read_bytes().decode("utf-8"))
    x = next((x for x in files.get("criteria") or [] if x.get("id") == lj["id"]), None) or {}
    return x, PC.line_arg(x, prop.get("params") or [])


def try_check(root, script: str) -> int:
    """`python tools/try_check.py scripts/<name>.py`: the script on every sample, behind the guard."""
    from . import toolbox as TB
    root = Path(root)
    f = (root / script).resolve()
    if not f.is_file() or not f.is_relative_to(root.resolve()):
        print(f"no script {script!r} in this folder (give scripts/<name>.py)")
        return 2
    prop = PJ.read_json(root / "tool_proposal.json") or {}
    _x, line = _proposal_line(root, prop if isinstance(prop, dict) else {})
    items = _sample_items(root, line)
    ans = TB.run_batch(f, items, root / "scripts" / "out" / "try_check", timeout_s=TB.BATCH_S + 6 * len(items))
    if ans.get("problems"):
        print("PROBLEMS: " + "; ".join(ans["problems"]))
    types = {it["key"]: (it["brief"].get("apartment_type") or "") for it in items}
    n_met = n_not = n_none = 0
    for it in ans.get("items") or []:
        met, words = PC.verdict(it, prop.get("output") if isinstance(prop, dict) else None)
        n_met += met is True
        n_not += met is False
        n_none += met is None
        v = json.dumps(it.get("value"), ensure_ascii=False)[:300]
        print(f"{it['key']} {types.get(it['key'], '')}: {'met' if met else 'NOT MET' if met is False else 'NO VERDICT'}  {v}"
              + (f"  ERROR {it['error']}" if it.get("error") else ""))
    print(f"{len(ans.get('items') or [])} samples: {n_met} met, {n_not} not met, {n_none} without a verdict; line params {line['params']}")
    return 0 if not ans.get("problems") else 1


def after_agent(d, job: dict, run: dict) -> dict | None:
    """After the agent's turn (by the runner): the automatic checks of the proposal and the trial on the archive into
    `result/check/` (`checks.json`, `tool.py`, `proposal.json`, `values/`, `summary.json`). None without a proposal."""
    from . import toolbox as TB
    from .sandbox import static as ST
    d = Path(d)
    root, res = d / "agent", d / "result" / "check"
    res.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    ck = job.get("check") or {}
    f = root / "tool_proposal.json"
    if not f.is_file():
        s = {"format": SUMMARY_FORMAT, "ok": False, "words": "The agent wrote no check (see its report).",
             "report": (root / "report.md").read_text(encoding="utf-8", errors="replace")[:1500] if (root / "report.md").is_file() else None}
        PJ.write_json(res / "summary.json", s)
        return s
    checks = []

    def add(cid, title, ok, detail=""):
        checks.append({"id": cid, "title": title, "ok": bool(ok), "detail": detail})
    try:
        prop = json.loads(f.read_bytes().decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as e:
        prop = {}
        add("fields", "The proposal is complete", False, f"tool_proposal.json is not valid JSON: {e}")
    if prop:
        probs = TB.proposal_problems(prop, root)
        add("fields", "The proposal is complete", not probs, "; ".join(probs))
    PJ.write_json(res / "proposal.json", prop)
    sv = prop.get("serves") if isinstance(prop.get("serves"), dict) else {}
    add("line", "It serves the line", sv.get("file") == "criteria" and sv.get("id") == ck.get("line"),
        f"serves {sv.get('file')}:{sv.get('id')}, the job's line is criteria:{ck.get('line')}")
    src = None
    scr = root / str(prop.get("script") or "")
    if prop.get("script") and scr.is_file() and scr.resolve().is_relative_to(root.resolve()):
        (res / "tool.py").write_bytes(scr.read_bytes())
        src = scr.read_bytes().decode("utf-8", errors="replace")
        sp = ST.problems(src)
        add("static", "The script passes the static check", not sp, "; ".join(sp[:6]))
        tp = [x for x in ST.tool_problems(src) if x not in sp]
        add("measure", "It defines measure(brief, plan, line)", not tp, "; ".join(tp))
    else:
        add("static", "The script passes the static check", False, "no script")
    x, line = _proposal_line(root, prop)
    out_spec = prop.get("output") if isinstance(prop.get("output"), dict) else {}
    tests = [t for t in prop.get("tests") or [] if isinstance(t, dict)]
    if src is not None and all(c["ok"] for c in checks if c["id"] in ("static", "measure")):
        items = _sample_items(root, line)
        a1 = TB.run_batch(res / "tool.py", items, d / "frozen" / "check" / "1", timeout_s=TB.BATCH_S + 6 * len(items))
        a2 = TB.run_batch(res / "tool.py", items, d / "frozen" / "check" / "2", timeout_s=TB.BATCH_S + 6 * len(items))
        by1 = {it.get("key"): it for it in a1.get("items") or []}
        by2 = {it.get("key"): it for it in a2.get("items") or []}
        ok_t = []
        for t in tests:
            it = by1.get(t.get("design"))
            got = {k: (it.get("value") or {}).get(k) if it and isinstance(it.get("value"), dict) else None for k in t.get("expect") or {}}
            ok_t.append(bool(it) and not it.get("error") and all(TB._close(got.get(k), v, t.get("tolerance")) for k, v in (t.get("expect") or {}).items()))
        add("tests", f"Its values meet the agent's {len(tests)} worked samples", len(tests) >= TB.MIN_TESTS and all(ok_t),
            f"{sum(ok_t)} of {len(tests)} met")
        bad = [k for k, it in by1.items() if it.get("error") or it.get("over_time") or PC.verdict(it, out_spec)[0] is None]
        add("samples", f"It gives a verdict without error within {TB.ITEM_S:g} s on {len(by1)} samples",
            len(by1) == len(items) and not bad and not a1.get("problems"),
            "; ".join((a1.get("problems") or []) + ([f"no verdict or an error on {', '.join(bad[:5])}"] if bad else [])))
        same = [k for k in by1 if json.dumps((by1[k] or {}).get("value"), sort_keys=True) != json.dumps((by2.get(k) or {}).get("value"), sort_keys=True)]
        add("repeat", "Two runs give the same values", bool(by1) and not same, ("differs on " + ", ".join(same[:5])) if same else "")
    ok = all(c["ok"] for c in checks)
    PJ.write_json(res / "checks.json", {"format": "stc-studio-check-checks@1", "ok": ok, "checks": checks, "line": line,
                                        "seconds": round(time.time() - t0, 1)})
    if not ok:
        s = {"format": SUMMARY_FORMAT, "ok": False, "checks": checks,
             "words": "The check did not pass the automatic checks: " + "; ".join(f"{c['title']} ({c['detail']})" for c in checks if not c["ok"])[:600]}
        PJ.write_json(res / "summary.json", s)
        run.setdefault("problems", []).append(s["words"])
        return s
    s = trial(res, x, line, prop, Path(job.get("archive_home") or _home()), files=DF.load(root / "design"))
    s.update(checks=checks, ok=True, seconds_checks=round(time.time() - t0 - s["seconds"], 1))
    PJ.write_json(res / "summary.json", s)
    return s


def _home() -> Path:
    from . import archive_add as AA
    return AA.archive_home()


def trial(res: Path, x: dict, line: dict, prop: dict, home, files: dict | None = None, cache=None) -> dict:
    """The check `res/tool.py` on every archive interior with stored facts (one guarded batch), kept as the values of
    the check (`res/values/`, the form `projectchecks.Values` reads), and the summary: how many interiors meet the line,
    three that do not with the measured value, and the archive check of the brief with and without the check."""
    from stc.floorplan import compliance as CO
    t0 = time.time()
    res = Path(res).resolve()
    cache = cache or os.environ.get(CACHE_ENV) or None
    rows = archive_facts(home, cache=cache)
    out_spec = prop.get("output") or {}
    tool = res / "tool.py"
    check = {"id": "trial", "tag": f"trial:{prop.get('name')}", "sha256": _sha(tool.read_bytes()), "file": str(tool),
             "values": str(res / "values"), "params": prop.get("params") or [], "output": out_spec, "text": x.get("text"),
             "title": prop.get("title")}
    vals = PC.Values(check, line)
    keyed = []
    for r, f in rows:
        b, pl = PC.check_input(f)
        keyed.append((r, PC.input_key(b, pl), b, pl))
    t1 = time.time()
    vals.compute([{"key": k, "brief": b, "plan": pl} for _r, k, b, pl in keyed])
    t_run = time.time() - t1
    met_n, not_n, none_n, fails = 0, 0, 0, []
    for r, k, _b, _pl in keyed:
        met, words = PC.verdict(vals.get(k), out_spec)
        if met is True:
            met_n += 1
        elif met is False:
            not_n += 1
            fails.append({"id": r["id"], "apt_type": r.get("apt_type"), "value": PC._shown((vals.get(k) or {}).get("value"), out_spec) or words,
                          "words": ((vals.get(k) or {}).get("value") or {}).get("words") if isinstance((vals.get(k) or {}).get("value"), dict) else None})
        else:
            none_n += 1
            fails.append({"id": r["id"], "apt_type": r.get("apt_type"), "value": words, "words": None})
    step = max(1, len(fails) // N_FAILS) if fails else 1
    shown = fails[::step][:N_FAILS]
    n = len(keyed)
    title = (x.get("title") or prop.get("title") or "the line").rstrip(".")
    s = {"format": SUMMARY_FORMAT, "line": {"id": x.get("id"), "title": title, "text": x.get("text")}, "tool": {k: prop.get(k) for k in ("name", "title", "explains", "params", "output")},
         "sha256": check["sha256"], "interiors": n, "meet": met_n, "fail": not_n, "no_verdict": none_n, "fails": shown,
         "words": f"{title}: {met_n:,} of {n:,} archive interiors comply" + (f" ({none_n} without a verdict, counted as not met)" if none_n else ""),
         "seconds_run": round(t_run, 1)}
    if files is not None and n:
        try:
            before = CO.archive_compliance(files, home=home, cache=cache)["counts"]
            fx = dict(files, criteria=[dict(y, check=dict(check)) if y.get("id") == x.get("id") else y for y in files.get("criteria") or []])
            after = CO.archive_compliance(fx, home=home, cache=cache)["counts"]
            s["brief"] = {"before": before.get("complies"), "after": after.get("complies"), "interiors": before.get("interiors")}
            s["words_brief"] = (f"With this check the archive check of the brief gives {after.get('complies'):,} of {before.get('interiors'):,} "
                                f"(now {before.get('complies'):,})")
        except Exception as e:   # noqa: BLE001
            s["brief_error"] = f"{type(e).__name__}: {e}"[:300]
    s["seconds"] = round(time.time() - t0, 1)
    return s


# ----------------------------------------------------------------------------------- impossible shapes (IN111) --

# Since 2026-12-13 in the library (`stc.floorplan.option_scores`, the Mix scores options without the studio): the
# variant ids and proofs are kept there (imported above); `impossible` asks this module's `_proof`, so a patch of it here
# is the one used.

def impossible(apts: list, ix, files: dict) -> dict:
    """The apartments of one Floor option whose shape no interior can satisfy under the current criteria (IN111):
    `stc.floorplan.option_scores.impossible` (its docstring) with this module's `_proof`. {count, apartments [{storey,
    unit, type, proof, reason}]}. Floor ranks an option with such apartments last; nothing is removed."""
    return _OS.impossible(apts, ix, files, proof=_proof)


# ------------------------------------------------------------------------------------------- the architect's decision --

def decide(p, cid: str, decision: str) -> dict:
    """Approve or reject check `cid` (`approve` | `reject`). Approving needs a ready check written for the line as it
    reads now (or with other numbers only); the tool, its proposal and its values go to `toolbox/checks/<cid>/`."""
    if decision not in ("approve", "reject"):
        raise CheckError("decision must be approve or reject")
    with _LOCK:
        doc = load(p)
        c = doc["checks"].get(cid)
        if c is None:
            raise CheckError(f"no check {cid!r}")
        if c.get("decision"):
            raise CheckError(f"{cid} is {c['decision']} already")
        if decision == "approve":
            st = _job_state(p, c)
            if st != "ready":
                raise CheckError(f"{cid} is {st}; only a ready check can be approved")
            x = _line(p, c["line"])
            if not (x["text"] == c["text"] or LS.numbers_only(c["text"], x["text"])):
                raise CheckError(f"the line {c['line']} was reworded since the check was written; it needs a new check")
            src = _job_dir(p, c["job"]) / "result" / "check"
            dst = check_dir(p, cid)
            if dst.exists():
                shutil.rmtree(dst)
            dst.mkdir(parents=True)
            for n in ("tool.py", "proposal.json", "summary.json", "checks.json"):
                if (src / n).is_file():
                    shutil.copyfile(src / n, dst / n)
            if (src / "values").is_dir():
                shutil.copytree(src / "values", dst / "values")
        c["decision"] = "approved" if decision == "approve" else "rejected"
        c["decided"] = PJ.now()
        save(p, doc)
        # the archive check under the new rules at once (IN109): the stamp names the decision
        stamp = hashlib.sha256((_criteria_text(p) + cid + c["decision"]).encode("utf-8")).hexdigest()[:16]
        PJ.write_json(state_path(p), {"format": STATE_FORMAT, "stamp": stamp, "at": PJ.now(),
                                      "changes": f"criteria {c['line']}: check {cid} {c['decision']}",
                                      "changed": [{"id": c["line"], "change": f"check {c['decision']}"}],
                                      "archive": {"state": "checking" if os.environ.get(RECHECK_ENV, "1") != "0" else "off"}})
    if os.environ.get(RECHECK_ENV, "1") != "0":
        recheck(p, stamp)
    return dict(c)


def view(p) -> dict:
    """What the Criteria tab shows of the checks: {lines {id: state}, state (`criteria_state`)}."""
    return {"lines": {x["id"]: x for x in line_states(p) if x["id"]}, "state": criteria_state(p)}


# ------------------------------------------------------------------------------------------------------ routes --

def _criteria_checks(query, body):
    from .project import body_project
    p = body_project(body)
    return 200, view(p)


def _criteria_check_decide(query, body):
    from .project import body_project
    body = body or {}
    p = body_project(body)
    done = decide(p, body.get("check"), body.get("decision"))
    return 200, {"done": done, "checks": view(p)}


def _criteria_check_start(query, body):
    from .project import body_project
    body = body or {}
    p = body_project(body)
    return 200, {"done": start_check(p, body.get("id")), "checks": view(p)}


ROUTES = {("POST", PREFIX + "criteria_checks"): _criteria_checks,
          ("POST", PREFIX + "criteria_check_decide"): _criteria_check_decide,
          ("POST", PREFIX + "criteria_check_start"): CLK.guard_agents(_criteria_check_start)}


def main(argv=None) -> int:
    """`tools/try_check.py` of a check job: `<agent folder> scripts/<name>.py`."""
    argv = list(sys.argv[1:] if argv is None else argv)
    if len(argv) != 2:
        print("usage: python tools/try_check.py scripts/<name>.py")
        return 2
    return try_check(argv[0], argv[1])


if __name__ == "__main__":
    sys.exit(main())
