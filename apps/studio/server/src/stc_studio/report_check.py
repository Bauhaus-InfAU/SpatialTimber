"""`tools/report_check.py` of a job (H094; SPEED.md section 5 item 5): the agent checks its report against
the protocol before it finishes, in one call, instead of validating JSON with commands the job may not run.

    python tools/report_check.py                (the sealed wrapper, jobfolder.py): report.json of this folder
    python tools/report_check.py <file.json>    any JSON file of this folder: readable JSON, and the form of a report,
                                                a plan, an attempt, options.json or question.json where it is one
    python -m stc_studio.report_check <agent folder> [<file.json>]

What it checks in `report.json` (job_protocol.md sections 1, 8 and 11; protocol.md section 5): the format and the job's
id; `asked`, `summary`; `done` with one entry per apartment of the job; `worked`, `did_not_work`; in a design or archive
job every plan in `plans/` with its design report in `designs` (and no report without a plan), each report's
`outcome` and one item per ticked line of criteria, goals and strategies with a status the protocol knows; a number
marked as computed by the agent's script against the studio's record of its runs; every plan a plan of its apartment
(the edit card's "Not a plan yet"); the attempts of section 11 (each file with its words and each entry with its file,
numbered 1 to 12, a drawing of the apartment); `options.json` where there is one. A reviewer's folder: `review.json`
(section 5). It prints `OK` or each problem in words; exit code 0 OK, 1 problems, 2 no such file or a path outside
the folder. It reads only; it changes nothing.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

from . import formats as FM

REPORT_FORMAT = "studio-job-report@1"
REVIEW_FORMAT = "studio-job-review@1"
DESIGN_REPORT_FORMAT = "floorplan-designer-design-report@1"
OUTCOMES = ("plan", "best attempt", "no plan")
STATUS = {"criteria": ("met", "not met", "not applicable", "not checked"),
          "goals": ("reported", "not applicable"),
          "strategies": ("followed", "not followed", "not applicable")}
HOW = ("tool", "judgement", "none", "script")
APT_KINDS = ("design", "archive")
LETTER_RE = re.compile(r"^([A-C])\.layout\.json$")
ATTEMPT_RE = re.compile(r"^([1-9][0-9]?)\.layout\.json$")
MAX_ATTEMPTS = 12
SCRIPT_RE = re.compile(r"[a-z][a-z0-9_]{0,39}")


def _load(p: Path):
    """(object, None) or (None, why)."""
    try:
        return json.loads(p.read_text(encoding="utf-8")), None
    except FileNotFoundError:
        return None, f"there is no {p.name}"
    except UnicodeDecodeError as e:
        return None, f"{p.name} is not UTF-8 text ({e.reason})"
    except json.JSONDecodeError as e:
        return None, f"{p.name} is not valid JSON: {e.msg} at line {e.lineno}, column {e.colno}"
    except OSError as e:
        return None, f"{p.name} cannot be read: {e}"


def _text(v) -> bool:
    return isinstance(v, str) and bool(v.strip())


class Job:
    """The job as its folder says: id, kind, role, apartments, walls (tools/settings.json), the ticked lines per
    apartment (`apts/<apt>/design/`)."""

    def __init__(self, root: Path):
        self.root = Path(root)
        s, _ = _load(self.root / "tools" / "settings.json")
        s = s if isinstance(s, dict) else {}
        self.id, self.kind, self.role = s.get("job"), s.get("kind"), s.get("role")
        self.apartments = list(s.get("apartments") or [])
        self.walls = bool(s.get("walls"))
        self._ticked: dict = {}

    def ticked(self, apt: str) -> dict:
        """{file: [label, ...]} of the ticked lines of criteria, goals and strategies the apartment's report covers."""
        if apt not in self._ticked:
            from stc.floorplan import designfiles as DF
            d = self.root / "apts" / apt / "design"
            if not d.is_dir():
                d = self.root / "design"
            files = DF.load(d) if d.is_dir() else {}
            self._ticked[apt] = {f: [DF.label(x) for x in DF.ticked(files, f)] for f in STATUS}
        return self._ticked[apt]

    def brief(self, folder: str) -> dict | None:
        b, _ = _load(self.root / "apts" / folder / "brief.json")
        return b if isinstance(b, dict) else None


def malformed(job: Job, folder: str, plan) -> list[str]:
    """Why `plan` is not a plan of the apartment of `folder` (`edits.malformed`), [] when it is one."""
    brief = job.brief(folder)
    if brief is None:
        if "@" in folder:
            return []           # an option of moved walls not tried yet: the studio derives its brief itself
        return [f"apts/{folder}/brief.json is missing, so the drawing cannot be compared with the outline"]
    try:
        from stc.floorplan import zones as Z
        from . import edits as ED
        return list(ED.malformed(brief, plan, Z.load_for(job.root)))
    except Exception as e:   # noqa: BLE001  (a plan the check cannot read is malformed)
        return [f"the plan could not be read: {type(e).__name__}: {e}"]


def _folder_ok(job: Job, folder: str) -> str | None:
    apt, at, letter = folder.partition("@")
    if apt not in job.apartments:
        return f"{apt} is not an apartment of this job (its apartments: {', '.join(job.apartments) or 'none'})"
    if at and not (job.walls and letter in ("A", "B", "C")):
        return f"{folder}: only a job that may move walls has options <apartment>@<letter>"
    return None


def plans_of(job: Job, probs: list) -> dict:
    """{apartment: [letters]} of the plans in `plans/` the studio takes; problems for the files it would drop."""
    out: dict = {}
    pdir = job.root / "plans"
    for f in sorted(pdir.rglob("*.layout.json")) if pdir.is_dir() else []:
        rel = f.relative_to(pdir).as_posix()
        parts = rel.split("/")
        m = LETTER_RE.match(parts[-1]) if len(parts) == 2 else None
        if not m:
            probs.append(f"plans/{rel}: a plan is written as plans/<apartment>/<A, B or C>.layout.json; the studio drops this file")
            continue
        if parts[0] not in job.apartments:
            probs.append(f"plans/{rel}: {parts[0]} is not an apartment of this job; the studio drops this plan")
            continue
        plan, why = _load(f)
        if why or not isinstance(plan, dict):
            probs.append(f"plans/{rel}: {why or 'not a JSON object'}")
            continue
        option = f"{parts[0]}@{m.group(1)}"
        bad = malformed(job, option if job.walls and (job.root / "apts" / option).is_dir() else parts[0], plan)
        if bad:
            probs.append(f"plans/{rel} is not a plan of {parts[0]} yet: " + "; ".join(bad[:3]))
        if job.kind == "design" and "source" in plan:
            probs.append(f"plans/{rel}: a plan of a design job carries no source block (only plans of archive jobs do)")
        out.setdefault(parts[0], []).append(m.group(1))
    return out


def _script_run(job: Job, sc) -> str | None:
    """Why a `how: script` mark does not hold (the studio's record of the run, `frozen/scripts/<name>/<n>/run.json`)."""
    sc = sc if isinstance(sc, dict) else {}
    name, n = sc.get("name"), sc.get("run")
    if not isinstance(name, str) or not SCRIPT_RE.fullmatch(name) or not isinstance(n, int) or isinstance(n, bool):
        return 'give the run as "script": {"name": "<name>", "run": <n>}'
    rec, _ = _load(job.root.parent / "frozen" / "scripts" / name / str(n) / "run.json")
    if not isinstance(rec, dict) or rec.get("name") != name or rec.get("run") != n:
        return f"there is no run {n} of the script {name!r} (python tools/script.py {name} prints its run number)"
    if rec.get("exit") != 0:
        return f"run {n} of the script {name!r} ended with exit code {rec.get('exit')}"
    return None


def design_report_problems(job: Job, key: str, des, apt: str) -> list[str]:
    """The design report `designs[key]` against protocol.md section 5 and job_protocol.md section 8."""
    if not isinstance(des, dict):
        return [f"designs.{key} must be an object (the design report of protocol.md section 5)"]
    out = []
    if des.get("format") != DESIGN_REPORT_FORMAT:
        out.append(f"designs.{key}: format should be \"{DESIGN_REPORT_FORMAT}\"")
    if des.get("outcome") not in OUTCOMES:
        out.append(f"designs.{key}: outcome is one of {', '.join(OUTCOMES)}, not {des.get('outcome')!r}")
    items = des.get("items")
    if not isinstance(items, list):
        out.append(f"designs.{key}: items must be a list, one entry per ticked line of criteria, goals and strategies")
        items = []
    want = job.ticked(apt)
    have: dict = {f: set() for f in STATUS}
    for k, it in enumerate(items):
        if not isinstance(it, dict):
            out.append(f"designs.{key}.items[{k}] is not an object")
            continue
        f, i = it.get("file"), it.get("id")
        where = f"designs.{key} item {f}:{i}"
        if f not in STATUS:
            out.append(f"designs.{key}.items[{k}]: file is criteria, goals or strategies, not {f!r}")
            continue
        if i not in want[f]:
            out.append(f"{where}: no ticked line of {f}.md has this id")
        have[f].add(i)
        st = it.get("status")
        if st not in STATUS[f]:
            out.append(f"{where}: status is one of {', '.join(STATUS[f])}, not {st!r}")
        if f != "strategies" and it.get("how") not in HOW:
            out.append(f"{where}: how is one of {', '.join(HOW)}, not {it.get('how')!r}")
        if it.get("how") == "script":
            why = _script_run(job, it.get("script"))
            if why:
                out.append(f"{where}: marked as computed by your script, but {why}")
    for f in STATUS:
        miss = [i for i in want[f] if i not in have[f]]
        if miss:
            out.append(f"designs.{key}: no item for the ticked {f} line(s) {', '.join(miss)}")
    mh = des.get("measures_how")
    for mid, h in (mh.items() if isinstance(mh, dict) else []):
        if isinstance(h, dict) and h.get("how") == "script":
            why = _script_run(job, h.get("script"))
            if why:
                out.append(f"designs.{key}.measures_how.{mid}: marked as computed by your script, but {why}")
    if des.get("measures") is not None and not isinstance(des.get("measures"), dict):
        out.append(f"designs.{key}: measures must be an object keyed by the measure ids")
    return out


def attempts_problems(job: Job, said) -> list[str]:
    """The attempts of job_protocol.md section 11: the files in `attempts/` and the report's words."""
    out = []
    adir = job.root / "attempts"
    if said is not None and not isinstance(said, dict):
        return ['attempts must be an object: {"<apartment>": [{"n": 1, "tried": "...", "worked": "...", "did_not_work": "..."}]}']
    said = said or {}
    files: dict = {}
    for f in sorted(adir.rglob("*.layout.json")) if adir.is_dir() else []:
        parts = f.relative_to(adir).as_posix().split("/")
        m = ATTEMPT_RE.match(parts[-1]) if len(parts) == 2 else None
        if not m:
            out.append(f"attempts/{'/'.join(parts)}: an attempt is attempts/<apartment>/<n>.layout.json with n from 1 to {MAX_ATTEMPTS}")
            continue
        files.setdefault(parts[0], {})[int(m.group(1))] = f
    for folder in sorted(set(files) | {k for k in said if isinstance(k, str)}):
        why = _folder_ok(job, folder)
        if why:
            out.append(f"attempts of {why}")
            continue
        listed = said.get(folder)
        if folder in said and not isinstance(listed, list):
            out.append(f"attempts.{folder} must be a list of attempts")
            listed = []
        words: dict = {}
        for k, w in enumerate(listed or []):
            n = w.get("n") if isinstance(w, dict) else None
            if not isinstance(n, int) or isinstance(n, bool) or not 1 <= n <= MAX_ATTEMPTS:
                out.append(f"attempts.{folder}[{k}]: n must be the attempt's number, 1 to {MAX_ATTEMPTS}")
                continue
            if n in words:
                out.append(f"attempts.{folder}: attempt {n} is listed twice")
            words[n] = w
            if not _text(w.get("tried")):
                out.append(f"attempts.{folder} attempt {n}: say in tried what you tried, in one sentence")
        have = files.get(folder, {})
        for n in sorted(set(words) - set(have)):
            out.append(f"attempts.{folder} attempt {n}: there is no file attempts/{folder}/{n}.layout.json (the architect sees no picture)")
        for n in sorted(set(have) - set(words)):
            out.append(f"attempts/{folder}/{n}.layout.json: report.json attempts.{folder} has no words for attempt {n}")
        if len(set(have) | set(words)) > MAX_ATTEMPTS:
            out.append(f"attempts of {folder}: more than {MAX_ATTEMPTS}; the studio keeps the first {MAX_ATTEMPTS}")
        for n in sorted(have):
            plan, why = _load(have[n])
            bad = [why] if why else (malformed(job, folder, plan) if isinstance(plan, dict) else ["not a JSON object"])
            if bad:
                out.append(f"attempts/{folder}/{n}.layout.json is not a plan of {folder} (the architect sees your words without a picture): "
                           + "; ".join(bad[:3]))
    return out


def report_problems(root) -> tuple[list[str], dict]:
    """(problems, counts) of `report.json` in the agent folder `root`."""
    job = Job(root)
    rep, why = _load(job.root / "report.json")
    if why:
        return [why + " (write it as job_protocol.md section 1 says)"], {}
    if not isinstance(rep, dict):
        return ["report.json must be a JSON object"], {}
    probs = []
    if not FM.same(rep.get("format"), REPORT_FORMAT):
        probs.append(f"format should be \"{REPORT_FORMAT}\"")
    if job.id and rep.get("job") != job.id:
        probs.append(f"job should be \"{job.id}\", the id of this job")
    for k in ("asked", "summary"):
        if not _text(rep.get(k)):
            probs.append(f"{k} is empty: " + ("what the job asked for, in your words" if k == "asked" else "two or three plain sentences for the architect"))
    done = rep.get("done")
    if not isinstance(done, list):
        probs.append("done must be a list: one entry per apartment of the job (apartment, what, plans)")
        done = []
    for k, d in enumerate(done):
        if not isinstance(d, dict):
            probs.append(f"done[{k}] is not an object")
        elif not _text(d.get("what")):
            probs.append(f"done[{k}] ({d.get('apartment')}): say in what what was done")
    named = {d.get("apartment") for d in done if isinstance(d, dict)}
    if job.apartments:
        miss = [a for a in job.apartments if a not in named]
        if miss:
            probs.append(f"done has no entry for {', '.join(miss)} (one per apartment of the job, also when no plan was made)")
    elif done and None not in named:
        probs.append("done: a job without apartments has one entry with \"apartment\": null")
    if not isinstance(rep.get("worked", []), list):
        probs.append("worked must be a list of short texts")
    dnw = rep.get("did_not_work", [])
    if not isinstance(dnw, list) or any(not isinstance(x, dict) for x in dnw):
        probs.append('did_not_work must be a list of {"what": ..., "why": ...}')
    counts = {"designs": 0, "attempts": 0}
    if job.kind in APT_KINDS:
        plans = plans_of(job, probs)
        designs = rep.get("designs")
        if designs is not None and not isinstance(designs, dict):
            probs.append("designs must be an object keyed <apartment>/<letter>")
            designs = {}
        designs = designs or {}
        for apt, ks in sorted(plans.items()):
            for k in ks:
                key = f"{apt}/{k}"
                des = designs.get(key)
                if des is None and (job.root / "plans" / apt / f"{k}.design.json").is_file():
                    des, why = _load(job.root / "plans" / apt / f"{k}.design.json")
                    if why:
                        probs.append(f"plans/{apt}/{k}.design.json: {why}")
                        continue
                if des is None:
                    probs.append(f"designs has no design report of {key} (plans/{apt}/{k}.layout.json)")
                    continue
                counts["designs"] += 1
                probs += design_report_problems(job, key, des, apt)
            listed = next((d.get("plans") for d in done if isinstance(d, dict) and d.get("apartment") == apt), None)
            if isinstance(listed, list) and sorted(listed) != sorted(ks):
                probs.append(f"done for {apt} lists the plans {', '.join(map(str, listed)) or 'none'}, but plans/{apt}/ holds {', '.join(ks)}")
        for key in sorted(designs):
            apt, _, k = str(key).partition("/")
            if k not in plans.get(apt, []):
                probs.append(f"designs.{key}: there is no plan plans/{apt}/{k}.layout.json for this report")
        att = rep.get("attempts")
        probs += attempts_problems(job, att)
        counts["attempts"] = sum(len(v) for v in att.values() if isinstance(v, list)) if isinstance(att, dict) else 0
    vals = rep.get("values")
    for design, lines in (vals.items() if isinstance(vals, dict) else []):
        for lid, v in (lines.items() if isinstance(lines, dict) else []):
            if isinstance(v, dict) and v.get("how") == "script":
                why = _script_run(job, v.get("script"))
                if why:
                    probs.append(f"values.{design}.{lid}: marked as computed by your script, but {why}")
    if (job.root / "options.json").is_file():
        opts, why = _load(job.root / "options.json")
        from . import runner as R
        ps = [why] if why else R.options_problems(opts)
        probs += [f"options.json: {x}" for x in ps]
    return probs, counts


def review_problems(root) -> list[str]:
    """`review.json` of a reviewer's folder (job_protocol.md section 5)."""
    job = Job(root)
    rv, why = _load(job.root / "review.json")
    if why:
        return [why]
    if not isinstance(rv, dict):
        return ["review.json must be a JSON object"]
    out = []
    if not FM.same(rv.get("format"), REVIEW_FORMAT):
        out.append(f"format should be \"{REVIEW_FORMAT}\"")
    reviews = rv.get("reviews") if isinstance(rv.get("reviews"), dict) else {}
    pdir = job.root / "plans"
    for f in sorted(pdir.rglob("*.layout.json")) if pdir.is_dir() else []:
        apt, k = f.parent.name, f.name.split(".")[0]
        if f"{apt}/{k}" not in reviews:
            out.append(f"reviews has no review of {apt}/{k}")
    if not _text(rv.get("summary")):
        out.append("summary is empty: two or three plain sentences for the architect")
    return out


def file_problems(root, rel: str) -> tuple[list[str], str]:
    """(problems, what was checked) of one JSON file of the folder."""
    root = Path(root).resolve()
    p = (root / rel).resolve()
    data, why = _load(p)
    if why:
        return [why], "file"
    r = p.relative_to(root).as_posix()
    job = Job(root)
    if r == "report.json":
        probs, _ = report_problems(root)
        return probs, "report"
    if r == "review.json":
        return review_problems(root), "review"
    if r == "options.json":
        from . import runner as R
        return [f"options.json: {x}" for x in R.options_problems(data)], "options"
    if r == "question.json":
        if not isinstance(data, dict) or not _text(data.get("question")):
            return ["question.json: the question is empty (job_protocol.md section 6)"], "question"
        from . import runner as R
        opts = data.get("options")
        return ([f"question.json: {x}" for x in R.options_problems(data)] if opts else []), "question"
    parts = r.split("/")
    if len(parts) == 3 and parts[0] in ("plans", "attempts") and parts[2].endswith(".layout.json"):
        folder = parts[1]
        why = _folder_ok(job, folder)
        if why:
            return [why], "plan"
        if not isinstance(data, dict):
            return ["a plan is a JSON object (protocol.md section 4)"], "plan"
        bad = malformed(job, folder, data)
        return ([f"{r} is not a plan of {folder} yet: " + "; ".join(bad[:4])] if bad else []), "plan"
    return [], "file"


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv:
        print("usage: report_check <agent folder> [<file.json>]")
        return 2
    root = Path(argv[0]).resolve()
    rel = argv[1] if len(argv) > 1 else None
    if rel is not None:
        p = (root / rel).resolve()
        try:
            p.relative_to(root)
        except ValueError:
            print(f"The file {rel} is not inside this job's folder; give a path in this folder.")
            return 2
        if not p.is_file():
            print(f"There is no file {rel} in this folder.")
            return 2
        probs, what = file_problems(root, rel)
        label = p.relative_to(root).as_posix()
        if probs:
            print(f"PROBLEMS in {label} ({len(probs)}):")
            print("\n".join(f"- {x}" for x in probs))
            return 1
        print(f"OK: {label} is valid JSON" + ("" if what == "file" else f" and follows the protocol's form of a {what}"))
        return 0
    job = Job(root)
    if job.role == "reviewer":
        probs, label, counts = review_problems(root), "review.json", {}
    else:
        if not (root / "report.json").is_file():
            print("There is no report.json in this folder yet; write it as job_protocol.md section 1 says, then run this again.")
            return 2
        probs, counts = report_problems(root)
        label = "report.json"
    if probs:
        print(f"PROBLEMS in {label} ({len(probs)}); fix them, then run python tools/report_check.py again:")
        print("\n".join(f"- {x}" for x in probs))
        return 1
    extra = f" ({counts['designs']} design report(s), {counts['attempts']} attempt(s))" if counts else ""
    print(f"OK: {label} follows job_protocol.md{extra}.")
    return 0


if __name__ == "__main__":
    code = main()
    sys.stdout.flush()
    sys.exit(code)
