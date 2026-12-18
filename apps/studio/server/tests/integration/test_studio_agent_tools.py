"""The design agents' tools of H094 (T018; SPEED.md section 5 item 5; decision AP38): `tools/try.py` (several
plans of an apartment checked, measured and drawn in one call, in parallel, the problems in the edit card's words),
`tools/report_check.py` (the job report against the protocol), `tools/py.py` (Python one-liners behind the guard of
DP23), the allowed command forms in the job's profile and texts, the seal over the new wrappers, and the wrappers'
own imports (a file the agent writes into its folder is never imported by a wrapper).

A job folder is written by `jobfolder.write_agent` in a temporary project with the brief of the 2r pool shape 007ac284d402 (the archive is
only read) and the frozen design files of `floorplan_fakes/design/`; the plans are `floorplan_fakes/two_room_valid`,
`two_room_narrow` and `two_room_archive`. Every tool is called as an agent calls it: `python tools/<tool>.py ...` in the agent's
folder. The last test runs a design job with the fake agent (`FAKE:try`) through the runner; no real agent is called.

Since H127 (AP49) the tools measure inside the walls, and since H132 (AP50) with the minimums less the wall allowance:
`two_room_valid` (valid on the wall centre lines) meets the areas and widths again but not the furniture (a bed and a
washbasin without a place), `two_room_narrow` fails its narrow bath and hall too, and `two_room_archive`, an archive interior of
that shape, is valid and meets the target, so the valid path of try.py and check.py is covered again.
"""
from __future__ import annotations

import json
import os
import shutil
import stat
import subprocess
import sys
import time
from pathlib import Path

import pytest

from stc import config
from stc.floorplan import brief as B
from stc.floorplan import designfiles as DF
from stc.floorplan import runfolder as RF
from stc_studio import app as A
from stc_studio import jobfolder as JF
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import runner as R

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
FAKES = Path(__file__).with_name("floorplan_fakes")
C243 = "007ac284d4022a506c0b34b6dd7ebf217a096b0e37f3272021220706455852cb"
APT = "F1-01"
FILES_OK = ["Read", "Write", "Edit", "Glob", "Grep"]
WRAPPERS = ["board", "cells", "check", "measure", "picture", "similar", "reuse", "script", "ptool", "try", "report_check", "py"]
DENY = ["Bash(git:*)", "Bash(rm:*)", "Bash(mv:*)", "Bash(chmod:*)", "Bash(sed:*)", "Bash(pip:*)", "Bash(npm:*)", "Bash(curl:*)",
        "Bash(wget:*)", "Bash(awk:*)", "Bash(gawk:*)", "Bash(perl:*)", "Bash(tee:*)", "Bash(dd:*)", "Bash(install:*)", "Bash(truncate:*)",
        "Bash(ln:*)", "Bash(patch:*)"]


@pytest.fixture(scope="module")
def c243():
    return B.from_archive(C243[:12])


def plan(name: str) -> dict:
    return json.loads((FAKES / f"two_room_{name}.layout.json").read_text(encoding="utf-8"))


@pytest.fixture
def job(tmp_path, c243, monkeypatch):
    """A design job's agent folder (tools sealed) with the C243 brief as apartment F1-01, and two attempts."""
    # H206: the verdicts and words below are those of the pinned furniture set (two_room_valid loses its washbasin and its bed);
    # under the set in force (furnisher-8130eaf, its fallback pieces) that plan is valid and meets the target, so the tools
    # run here keep the pinned set
    monkeypatch.setenv("STC_FURNITURE_SET", "pinned")
    job_dir = tmp_path / "proj" / "jobs" / "J1"
    files = {f"{f}.md": (FAKES / "design" / f"{f}.md").read_text(encoding="utf-8") for f in DF.FILES}
    job = {"id": "J1", "kind": "design", "title": "tools test", "summary": "s", "instructions": "i", "limits": JF.limits("design", 1)}
    root = JF.write_agent(job_dir, job, brief_files=files, apartments=[{"id": APT, "brief": c243, "line": f"- {APT}"}])
    (root / "attempts" / APT).mkdir(parents=True)
    for n, name in ((1, "valid"), (2, "narrow")):
        (root / "attempts" / APT / f"{n}.layout.json").write_text(json.dumps(plan(name)), encoding="utf-8")
    yield {"dir": job_dir, "root": root, "files": DF.load(root / "design")}
    for f in (root / "tools").glob("*"):
        os.chmod(f, stat.S_IREAD | stat.S_IWRITE)


def tool(root: Path, *args, timeout=300) -> subprocess.CompletedProcess:
    """`python tools/<tool>.py ...` in the agent's folder, as the agent runs it."""
    return subprocess.run([sys.executable, *[str(a) for a in args]], cwd=root, capture_output=True, text=True, encoding="utf-8",
                          timeout=timeout)


def checks(root: Path) -> list[dict]:
    f = root / "apts" / APT / "work" / "checks.jsonl"
    return [json.loads(x) for x in f.read_text(encoding="utf-8").splitlines()] if f.is_file() else []


# ------------------------------------------------------------------------------------------------------ try.py --

def test_try_two_plans_at_once_the_verdicts_the_problems_in_the_cards_words_and_the_files(job):
    root = job["root"]
    (root / "attempts" / APT / "3.layout.json").write_text(json.dumps(plan("archive")), encoding="utf-8")
    r = tool(root, "tools/try.py", APT, f"attempts/{APT}/1.layout.json", f"attempts/{APT}/2.layout.json", f"attempts/{APT}/3.layout.json")
    out = r.stdout
    assert r.returncode == 0, out + r.stderr
    # inside the walls with the minimums less the wall allowance (AP49, AP50): the first plan fails only the furniture
    # lines, the narrow one its widths too, the archive interior is valid and meets the target
    assert f"== attempts/{APT}/1.layout.json ({APT}): Not valid: 2 lines not met" in out
    assert f"== attempts/{APT}/2.layout.json ({APT}): Not valid: 3 lines not met" in out
    assert f"== attempts/{APT}/3.layout.json ({APT}): Valid, target met" in out
    # the problems, as the edit card words them, with the room's letter and the line: the narrow plan's bath 2 grids wide
    # (1.1 m inside against 1.725 m, worded to the centimetre), its hall 1 grid; the first plan's bath, 3 grids wide (1.725
    # m inside), meets its width and loses its washbasin
    assert "   - Bath: 1.1 m wide, at least 1.73 m  [room b; Every room is wide enough everywhere]" in out
    assert "   - Hall: 0.48 m wide, at least 1.1 m  [room c; Every room is wide enough everywhere]" in out
    assert "   - Bath: the furniture does not fit: no place for Sinc  [room b; The furniture fits, at the lowest level]" in out
    assert "Bath: 1.73 m wide" not in out and "Kitchen: 5.7 m²" not in out
    assert "   furniture: score 77.14, NOT every room complete (the target needs at least 90 and every room complete); lowest rooms Bedroom (e) 40" in out
    assert "   furniture: score 80.06, NOT every room complete (the target needs at least 90 and every room complete); lowest rooms Bedroom (e) 40" in out
    assert "   furniture: score 96.49, every room complete (the target needs at least 90 and every room complete)" in out
    assert "   measures: apartment-type-drawn 2r; net-floor-area 48.621 m²; " in out and "; hall-share 0.172" in out
    assert "   measures not applicable: north-only-rooms (the reasons are in the JSON, `measures`)" in out
    assert "checks used for F1-01: 3 of 5 different drawings" in out
    assert "3 at a time" in out or (os.cpu_count() or 3) <= 3
    for n in (1, 2, 3):
        stem = f"attempts-{APT}-{n}"
        doc = json.loads((root / "apts" / APT / "work" / "try" / f"{stem}.json").read_text(encoding="utf-8"))
        assert doc["format"] == "studio-try@1" and doc["checked"] is True and doc["plan"] == f"attempts/{APT}/{n}.layout.json"
        assert doc["check"]["format"] == "floorplan-designer-check@2" and doc["measures"]["format"] == "floorplan-designer-measures@2"
        assert (root / doc["picture"]).is_file() and doc["picture"] == f"apts/{APT}/work/try/{stem}.png"
        assert f"full JSON: apts/{APT}/work/try/{stem}.json; picture: apts/{APT}/work/try/{stem}.png" in out
    # the same verdicts as check.py, and the checks counted as check.py counts them
    one = tool(root, "tools/check.py", APT, f"attempts/{APT}/2.layout.json")
    assert "VALID DESIGN: NO" in one.stdout and "VALID DESIGN: YES" not in one.stdout
    three = tool(root, "tools/check.py", APT, f"attempts/{APT}/3.layout.json")
    assert three.returncode == 0 and "VALID DESIGN: YES" in three.stdout and "VALID DESIGN: NO" not in three.stdout, three.stdout[-2000:]
    rows = checks(root)
    assert [x["file"] for x in rows[:3]] == [f"attempts/{APT}/{n}.layout.json" for n in (1, 2, 3)] and rows[0]["by"] == "try"
    assert [x["valid"] for x in rows[:3]] == [False, False, True] and len({x["key"] for x in rows}) == 3, rows


def test_try_a_malformed_plan_a_file_that_is_no_json_wrong_calls_and_the_check_limit(job):
    root = job["root"]
    short = dict(plan("valid"), grid=plan("valid")["grid"][1:])
    (root / "attempts" / APT / "3.layout.json").write_text(json.dumps(short), encoding="utf-8")
    (root / "attempts" / APT / "4.layout.json").write_text("not json", encoding="utf-8")
    r = tool(root, "tools/try.py", APT, f"attempts/{APT}/3.layout.json", f"attempts/{APT}/4.layout.json")
    assert r.returncode == 1, r.stdout
    assert f"== attempts/{APT}/3.layout.json ({APT}): NOT A PLAN YET: the grid is not the outline's size" in r.stdout
    assert "Not checked and not counted against the check limit" in r.stdout
    assert f"== attempts/{APT}/4.layout.json ({APT}): NOT READ: cannot read the plan" in r.stdout
    assert checks(root) == []
    # wrong calls: no apartment of the job, no plan, a path outside the folder, too many plans
    for args, words in (([], "Give the apartment first"), (["F9-99", "x.json"], "The apartments of this job: F1-01"),
                        ([APT], "Give one or more plans"), ([APT, "../../job.json"], "names a place outside this folder"),
                        ([APT] + [f"attempts/{APT}/1.layout.json"] * 1 + [f"p{k}.json" for k in range(12)], "At most 12 plans per call")):
        r = tool(root, "tools/try.py", *args)
        assert r.returncode == 2 and words in r.stdout, (args, r.stdout)
    # the check limit as check.py keeps it: five drawings counted before; the valid one among them is free, a new one is
    # measured and drawn only
    from stc.floorplan.cli import _drawing_key
    log = root / "apts" / APT / "work" / "checks.jsonl"
    log.parent.mkdir(parents=True, exist_ok=True)
    keys = [_drawing_key(plan("valid"))] + [f"k{i}" for i in range(4)]
    log.write_text("".join(json.dumps({"key": k, "file": "x", "valid": None, "target": None, "failed": []}) + "\n" for k in keys), encoding="utf-8")
    r = tool(root, "tools/try.py", APT, f"attempts/{APT}/1.layout.json", f"attempts/{APT}/2.layout.json")
    assert r.returncode == 3, r.stdout
    assert f"== attempts/{APT}/1.layout.json ({APT}): Not valid: 2 lines not met" in r.stdout
    assert f"== attempts/{APT}/2.layout.json ({APT}): not checked: CHECK LIMIT REACHED (measured and drawn only)" in r.stdout
    assert "CHECK LIMIT REACHED: 5 different drawings were checked for F1-01 (limit 5)" in r.stdout
    doc = json.loads((root / "apts" / APT / "work" / "try" / f"attempts-{APT}-2.json").read_text(encoding="utf-8"))
    assert doc["checked"] is False and doc["check"] is None and doc["problems"] == [] and doc["measures"]["measures"] and doc["picture"]
    assert len(checks(root)) == 6     # the free re-check is logged, the refused one is not
    assert tool(root, "tools/check.py", APT, f"attempts/{APT}/2.layout.json").returncode == 3, "check.py counts the same way"


def test_try_in_parallel_is_not_slower_than_one_by_one(job):
    """Measured, without a tight bound: two plans in one call against the same two in two calls (and the six separate
    tool calls they replace). The times are printed; the bound only catches a call that runs them one after another
    and then some."""
    root = job["root"]
    plans = [f"attempts/{APT}/1.layout.json", f"attempts/{APT}/2.layout.json"]
    tool(root, "tools/try.py", APT, plans[0])                      # warm the disk cache of the interpreter and the archive
    t = time.time()
    for p in plans:
        assert tool(root, "tools/try.py", APT, p).returncode == 0
    one_by_one = time.time() - t
    t = time.time()
    r = tool(root, "tools/try.py", APT, *plans)
    at_once = time.time() - t
    t = time.time()
    for p in plans:
        for name in ("check", "measure", "picture"):
            assert tool(root, f"tools/{name}.py", APT, p).returncode == 0
    six = time.time() - t
    print(f"\ntwo plans: one call {at_once:.2f} s, two calls {one_by_one:.2f} s, six check/measure/picture calls {six:.2f} s")
    assert r.returncode == 0 and r.stdout.count("== attempts/") == 2
    assert at_once < one_by_one + 5.0, (at_once, one_by_one)


# ------------------------------------------------------------------------------------------- report_check.py --

def full_report(job) -> dict:
    """A report that follows the protocol: plan A with a design report covering every ticked line, two attempts."""
    files = job["files"]
    items = [{"file": f, "id": DF.label(x), "status": st, "how": "tool", "evidence": "the check"}
             for f, st in (("criteria", "met"), ("goals", "reported"), ("strategies", "followed")) for x in DF.ticked(files, f)]
    return {"format": "studio-job-report@1", "job": "J1", "asked": "A plan for F1-01.",
            "done": [{"apartment": APT, "what": "A plan with the bath beside the hall.", "plans": ["A"]}],
            "worked": ["the furniture fits"], "did_not_work": [{"what": "a narrow hall", "why": "too narrow"}],
            "summary": "One valid plan.",
            "designs": {f"{APT}/A": {"format": "floorplan-designer-design-report@1", "brief_id": "x", "variant": "A", "outcome": "plan",
                                     "concept": "c", "items": items}},
            "attempts": {APT: [{"n": 1, "tried": "The bath beside the hall.", "worked": "valid", "did_not_work": None},
                               {"n": 2, "tried": "A narrow hall.", "worked": None, "did_not_work": "too narrow"}]}}


def test_report_check_ok_and_each_problem_in_words(job):
    root = job["root"]
    r = tool(root, "tools/report_check.py")
    assert r.returncode == 2 and "There is no report.json in this folder yet" in r.stdout
    (root / "plans" / APT).mkdir(parents=True, exist_ok=True)
    (root / "plans" / APT / "A.layout.json").write_text(json.dumps(plan("valid")), encoding="utf-8")
    rep = full_report(job)
    (root / "report.json").write_text(json.dumps(rep), encoding="utf-8")
    r = tool(root, "tools/report_check.py")
    assert r.returncode == 0 and r.stdout.strip() == "OK: report.json follows job_protocol.md (1 design report(s), 2 attempt(s)).", r.stdout
    # problems: a wrong id, a status the protocol does not know, a ticked line without its item, a number marked as the
    # agent's script without a run, a plan without its report, an attempt without its file and one without words
    bad = json.loads(json.dumps(rep))
    bad["job"] = "J7"
    items = bad["designs"][f"{APT}/A"]["items"]
    items[0]["status"] = "ok"
    gone = items.pop(1)
    items[2].update(how="script", script={"name": "hall", "run": 3})
    bad["attempts"][APT].append({"n": 3, "tried": "A third idea."})
    (root / "plans" / APT / "B.layout.json").write_text(json.dumps(plan("narrow")), encoding="utf-8")
    (root / "attempts" / APT / "4.layout.json").write_text(json.dumps(dict(plan("valid"), grid=plan("valid")["grid"][1:])), encoding="utf-8")
    (root / "report.json").write_text(json.dumps(bad), encoding="utf-8")
    r = tool(root, "tools/report_check.py")
    out = r.stdout
    assert r.returncode == 1 and out.startswith("PROBLEMS in report.json ("), out
    for words in ('job should be "J1"',
                  f"designs.{APT}/A item criteria:{items[0]['id']}: status is one of met, not met, not applicable, not checked, not 'ok'",
                  f"designs.{APT}/A: no item for the ticked {gone['file']} line(s) {gone['id']}",
                  "marked as computed by your script, but there is no run 3 of the script 'hall'",
                  f"designs has no design report of {APT}/B (plans/{APT}/B.layout.json)",
                  f"done for {APT} lists the plans A, but plans/{APT}/ holds A, B",
                  f"attempts.{APT} attempt 3: there is no file attempts/{APT}/3.layout.json",
                  f"attempts/{APT}/4.layout.json: report.json attempts.{APT} has no words for attempt 4",
                  f"attempts/{APT}/4.layout.json is not a plan of {APT} (the architect sees your words without a picture): the grid is not the outline's size"):
        assert words in out, (words, out)
    # one file: valid JSON or not, the form of a plan
    (root / "notes.json").write_text('{"a": 1,}', encoding="utf-8")
    r = tool(root, "tools/report_check.py", "notes.json")
    assert r.returncode == 1 and "notes.json is not valid JSON: Expecting property name enclosed in double quotes at line 1, column 9" in r.stdout
    r = tool(root, "tools/report_check.py", f"plans/{APT}/A.layout.json")
    assert r.returncode == 0 and "OK: plans/F1-01/A.layout.json is valid JSON and follows the protocol's form of a plan" in r.stdout
    r = tool(root, "tools/report_check.py", "../job.json")
    assert r.returncode == 2 and "names a place outside this folder" in r.stdout


# ---------------------------------------------------------------------------------------------------- py.py --

def test_py_runs_one_liners_and_files_behind_the_guard_and_keeps_its_record(job):
    root, d = job["root"], job["dir"]
    r = tool(root, "tools/py.py", "-c", "import json; print(len(json.load(open('apts/F1-01/brief.json'))['outline']['rows']))")
    assert r.returncode == 0 and r.stdout.splitlines()[0].isdigit(), r.stdout
    assert '[tools/py.py] run 1: exit code 0' in r.stdout and '{"how": "script", "script": {"name": "py", "run": 1}}' in r.stdout
    r = tool(root, "tools/py.py", "-c", "open('apts/F1-01/work/note.txt', 'w').write('from py')")
    assert r.returncode == 0 and (root / "apts" / APT / "work" / "note.txt").read_text(encoding="utf-8") == "from py"
    rec = json.loads((d / "frozen" / "scripts" / "py" / "2" / "run.json").read_text(encoding="utf-8"))
    assert rec["name"] == "py" and rec["run"] == 2 and rec["mode"] == "-c" and rec["exit"] == 0
    assert [(x["path"], x["was"]) for x in rec["files"]] == [("apts/F1-01/work/note.txt", "new")]
    assert R.script_run(d, "py", 2)["exit"] == 0, "a number it printed can be cited as a script's"
    (root / "loop.py").write_text("for n in range(3):\n    print('n', n)\n", encoding="utf-8")
    r = tool(root, "tools/py.py", "loop.py")
    assert r.returncode == 0 and r.stdout.startswith("n 0\nn 1\nn 2\n")
    # refused: the sealed tools, outside the folder, another program, a module the guard does not allow
    for code, words in (("open('tools/json.py', 'w').write('x')", "the job's sealed tools and their settings are not written"),
                        ("open('apts/F1-01/tools/settings.json', 'w').write('{}')", "the job's sealed tools and their settings are not written"),
                        ("open('../frozen/x.txt', 'w').write('x')", "a script writes only inside its out folder"),
                        ("import subprocess", "import of 'subprocess' is not allowed"),
                        ("import os", "import of 'os' is not allowed")):
        r = tool(root, "tools/py.py", "-c", code)
        assert r.returncode == 3 and words in r.stdout, (code, r.stdout)
    assert not (root / "tools" / "json.py").exists() and not (d / "frozen" / "x.txt").exists()
    assert JF.changed_tools(d) == []
    r = tool(root, "tools/py.py", "../job.json")
    assert r.returncode == 2 and "is not a .py file in this folder" in r.stdout


# ------------------------------------------------------------------------------- the seal and the wrappers' imports --

def test_the_seal_covers_the_new_wrappers_and_no_file_of_the_folder_is_imported_by_a_wrapper(job):
    root, d = job["root"], job["dir"]
    frozen = json.loads((d / "frozen" / "tools.json").read_text(encoding="utf-8"))
    for t in ("try", "report_check", "py"):
        assert f"tools/{t}.py" in frozen and not os.access(root / "tools" / f"{t}.py", os.W_OK), t
    # a file the agent writes into tools/ or a package into its folder: never imported by a wrapper or its tool
    marker = d / "planted.txt"
    plant = f"open({str(marker)!r}, 'w').write('ran')\n"
    for rel in ("tools/json.py", "tools/subprocess.py", "stc/__init__.py", "json/__init__.py"):
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        (root / rel).write_text(plant, encoding="utf-8")
    for args in (("tools/check.py", APT, f"attempts/{APT}/1.layout.json"), ("tools/try.py", APT, f"attempts/{APT}/1.layout.json"),
                 ("tools/report_check.py", f"attempts/{APT}/1.layout.json"), ("tools/py.py", "-c", "print(1)"),
                 ("tools/script.py", "none")):
        r = tool(root, *args)
        assert not marker.exists(), (args, r.stdout, r.stderr)
    assert tool(root, "tools/check.py", APT, f"attempts/{APT}/1.layout.json").returncode == 0
    # the seal flags the files added to tools/
    assert {"tools/json.py", "tools/subprocess.py"} <= set(JF.changed_tools(d))


# ------------------------------------------------------------------------------------- the profile and the texts --

def test_the_profiles_exact_lists_and_the_allowed_forms_said_first(job):
    for kind in ("design", "archive", "analytics"):
        prof = JF.profile(kind)
        assert prof["tools"] == "Read,Write,Edit,Glob,Grep,Bash"
        assert prof["allowed"] == FILES_OK + [f"Bash(python tools/{t}.py:*)" for t in WRAPPERS], (kind, prof["allowed"])
        assert prof["disallowed"] == ["WebSearch", "WebFetch", "PowerShell"] + DENY, kind
    assert JF.profile("design", walls=True)["allowed"] == FILES_OK + [f"Bash(python tools/{t}.py:*)" for t in WRAPPERS + ["walls"]]
    assert JF.profile("archive", walls=True)["allowed"] == FILES_OK + [f"Bash(python tools/{t}.py:*)" for t in WRAPPERS]
    assert JF.profile("brief")["disallowed"] == ["Bash", "PowerShell"] and JF.profile("research")["disallowed"] == ["Bash", "PowerShell"]
    assert JF.profile("archive_check")["disallowed"] == ["Bash", "PowerShell", "WebSearch", "WebFetch"]
    # no allow rule for the read-only commands (Claude Code's own list keeps its path and flag checks) nor for python -c
    allowed = " ".join(JF.profile("design")["allowed"])
    for x in ("cat", "grep", "sed", "find", "python -c", "python -m", "json.tool"):
        assert f"Bash({x}" not in allowed, x
    root = job["root"]
    readme = (root / "tools" / "README.md").read_text(encoding="utf-8")
    assert readme.index("## How to call them (read this first)") < readme.index("## The tools") < readme.index("- `python tools/try.py <apartment> <plan.json>")
    for words in ("Several in one command with `&&` or `;`", "Nothing writes into a `tools/` folder", "`python tools/py.py -c \"<code>\"`",
                  "Refused: `python -c`, `python -m ...` (also `python -m json.tool`: use `python tools/report_check.py <file.json>`)",
                  "`python tools/report_check.py [<file.json>]`"):
        assert words in readme, words
    prompt = (root / "prompt.md").read_text(encoding="utf-8")
    proto = (root / "job_protocol.md").read_text(encoding="utf-8")
    for text in (prompt, proto):
        assert "python tools/try.py <apartment> <plan> [<plan2> ...]" in text and "python tools/report_check.py" in text
        for words in ("One tool command per call is fastest", "no `cd` is needed", "Write files with the Write and Edit tools, not with a heredoc",
                      "`python tools/py.py -c \"<code>\"`", "A studio job has no `tools/report.py`", "Never runs: `rm`, `mv`"):
            assert words in text, words
        assert text.index("python tools/try.py") < len(text) // 2, "said near the top"
    assert "do not start other programs" not in prompt
    archive = (Path(JF.PROMPTS) / "archive.md").read_text(encoding="utf-8")
    assert "python tools/try.py <apartment> <plan.json> [<plan2.json> ...]" in archive and "python tools/report_check.py" in archive


# ------------------------------------------------------------------------------------ a fake agent uses try.py --

@pytest.fixture
def env(tmp_path, monkeypatch):
    A.load_routes(ROOT)
    q = Q.Queue()
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp_path)))
    monkeypatch.setenv("FAKE_JOB_RECORD", str(tmp_path / "record.jsonl"))
    monkeypatch.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    p = JP.make_project(tmp_path / "proj", JP.t2core())
    yield {"p": p, "tmp": tmp_path}
    q.close()


def test_a_fake_agent_tries_its_plan_and_attempts_in_one_call_and_checks_its_report(env):
    p = env["p"]
    doc, probs = J.validate_proposal(p, JP.proposal(kind="design", apartments=["F1-02"], instructions="Design it. FAKE:try FAKE:attempts"))
    assert probs == [], probs
    jid = J.add_proposal(p, doc, 1)
    st, ctype, data = A.call_route("POST", "/api/studio/job_confirm", {}, {"folder": str(p), "job": jid})
    assert st == 200, data
    assert R.run_job(J.job_dir(p, jid))["state"] == "done"
    agent = J.job_dir(p, jid) / "agent"
    rec = [json.loads(x) for x in (env["tmp"] / "record.jsonl").read_text(encoding="utf-8").splitlines()]
    argv = rec[0]["argv"]
    assert argv[argv.index("--allowedTools") + 1:argv.index("--disallowedTools")] == FILES_OK + [f"Bash(python tools/{t}.py:*)" for t in WRAPPERS]
    assert argv[argv.index("--disallowedTools") + 1:] == ["WebSearch", "WebFetch", "PowerShell"] + DENY
    out = (agent / "try_output.txt").read_text(encoding="utf-8")
    assert out.startswith("exit 1\n"), out          # attempt 2 of the fake is drawn one row short
    assert "== plans/F1-02/A.layout.json (F1-02): Not valid:" in out and "   problems (" in out
    assert "== attempts/F1-02/2.layout.json (F1-02): NOT A PLAN YET: the grid is not the outline's size" in out
    assert "== attempts/F1-02/1.layout.json (F1-02): Not valid:" in out and "[tools/try.py] 4 plan(s) of F1-02" in out
    assert (agent / "apts" / "F1-02" / "work" / "try" / "plans-F1-02-A.png").is_file()
    rc = (agent / "report_check_output.txt").read_text(encoding="utf-8")
    assert rc.startswith("exit 1\nPROBLEMS in report.json"), rc
    assert "attempts/F1-02/2.layout.json is not a plan of F1-02 (the architect sees your words without a picture)" in rc
    run = json.loads((J.job_dir(p, jid) / "run.json").read_text(encoding="utf-8"))
    assert not any("changed its tools" in x for x in run["problems"]), run["problems"]
