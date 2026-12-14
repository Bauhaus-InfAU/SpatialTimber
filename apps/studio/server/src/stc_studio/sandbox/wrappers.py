"""The sealed wrappers of a job for agent-written scripts and project tools (STEP2.md sections 5.2, 5.3):
`tools/script.py` and `tools/ptool.py`, written at confirm by `jobfolder.write_agent`, read-only and kept in
`frozen/tools.json` with every other wrapper (H054: a changed wrapper is flagged after the agent's turn).

Each wrapper is `launch.py` (standard library only) followed by its own part, so it runs with any Python the agent
starts it with and needs nothing of the studio's package. What it reads from `tools/settings.json` (written at confirm,
sealed too): the interpreter (`python`, `scripts.base_python`), the guard and the tool runner by their paths
(`scripts.guard`, `scripts.ptool`), the repository's `src/` (`scripts.src`), the limits, the job's apartments and, for
`ptool.py`, the project's tools frozen for this job (`ptools`). The job's folder and the project's are the wrapper's own
place: `<project>/jobs/J<n>/agent/tools/`.

`python tools/script.py <name> [arguments]` runs `scripts/<name>.py` behind the guard (`guard.py`) in
`scripts/out/<name>/<n>/` and records the run in `jobs/J<n>/frozen/scripts/<name>/<n>/` (outside the agent's folder):
`script.py` (the script as run, which is what the guard runs), `run.json` (sha256, arguments, exit code, times, the
refusals, the files written with their sha256, what the job object took), `output.txt` (stdout and stderr, cut at
64 kB), `context.json` (the project's designs for `scriptlib`) and `out/` (copies of the files written). Exit codes: the
script's own, 2 a name without a file, 3 refused (by the static check or the guard), 4 the time limit, 5 the size limit
of the out folder.

`python tools/py.py -c "<code>" [arguments]` or `python tools/py.py <file.py> [arguments]` (decision AP38) runs a short
piece of Python behind the same guard, in the agent's folder: it reads what a script reads, writes anywhere in the
agent's folder except its sealed `tools/`, the apartments' `tools/settings.json` and the reuse inputs (the guard's
`deny_write`), and is recorded as run `<n>` of the name `py` (`frozen/scripts/py/<n>/`, `run.json` with the files it
wrote or changed), so a number it printed is cited as `{"name": "py", "run": <n>}` like a script's.

Every wrapper starts with `PREAMBLE`: it drops the wrapper's own folder (and the current folder) from `sys.path` before
anything is imported, so a file the agent writes into `tools/` (say `tools/json.py`) is never imported by a wrapper
(H094: such a file would run outside the guard).

`python tools/ptool.py <tool> <apartment> <plan>` runs one project tool (the version frozen for the job, in
`frozen/ptools/<name>@<v>/tool.py`) on one plan with the apartment's brief and the tool's line as the job's brief has
it, behind the guard (reading nothing, writing only its answer), and prints its value. In a job that may move walls
(STEP3.md section 2.2) `<apartment>@<letter>` takes the brief of that option (`apts/<apartment>@<letter>/`).
"""
from __future__ import annotations

from pathlib import Path

HERE = Path(__file__).resolve().parent

SCRIPT_PART = r'''

# ------------------------------------------------------------------------------------- tools/script.py (the wrapper) --
"""`python tools/script.py <name> [arguments]`: run `scripts/<name>.py` of this job behind the studio's guard (no
network, no other programs, reading only the project, writing only its out folder `scripts/out/<name>/<n>/`, a time
limit) and record the run where the studio checks it. Cite a number it computed as {"name": "<name>", "run": <n>}."""
import hashlib
import json
import re
import shutil

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
JOB = os.path.dirname(ROOT)
PROJECT = os.path.dirname(os.path.dirname(JOB))
with open(os.path.join(HERE, "settings.json"), encoding="utf-8") as fh:
    S = json.load(fh)
SC = S.get("scripts") or {}


def _now():
    return time.strftime("%Y-%m-%dT%H:%M:%S")


def _dump(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(obj, fh, indent=1, ensure_ascii=False)
        fh.write("\n")


def _sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _load(path):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def designs():
    """The project's designs with a plan, for scriptlib.designs()."""
    out, accepted = [], set()
    sdir = os.path.join(PROJECT, "subdivisions")
    for sid in sorted(os.listdir(sdir)) if os.path.isdir(sdir) else []:
        st = _load(os.path.join(sdir, sid, "state.json")) or {}
        for a in (st.get("apartments") or {}).values():
            acc = (a or {}).get("accepted") if isinstance(a, dict) else None
            if isinstance(acc, dict) and acc.get("proposal"):
                accepted.add(acc["proposal"])
    jdir = os.path.join(PROJECT, "jobs")
    for jid in sorted(os.listdir(jdir), key=lambda j: int(j[1:]) if j[1:].isdigit() else 0) if os.path.isdir(jdir) else []:
        pdir = os.path.join(jdir, jid, "result", "plans")
        if not os.path.isdir(pdir):
            continue
        job = _load(os.path.join(jdir, jid, "job.json")) or {}
        st = _load(os.path.join(jdir, jid, "status.json")) or {}
        for apt in sorted(os.listdir(pdir)):
            for f in sorted(os.listdir(os.path.join(pdir, apt))) if os.path.isdir(os.path.join(pdir, apt)) else []:
                m = re.match(r"^([A-C])\.layout\.json$", f)
                if m:
                    did = f"{jid}/{apt}/{m.group(1)}"
                    out.append({"id": did, "job": jid, "kind": job.get("kind"), "apartment": apt, "letter": m.group(1),
                                "subdivision": job.get("subdivision"), "state": st.get("state"), "accepted": did in accepted})
    return out


def say(text, code):
    print(text)
    sys.exit(code)


def main():
    args = sys.argv[1:]
    if not args:
        say("Give the script's name: `python tools/script.py <name> [arguments]` runs scripts/<name>.py of this folder.", 2)
    name, rest = args[0], args[1:]
    name = name.replace("\\", "/")
    if name.startswith("scripts/"):
        name = name[len("scripts/"):]
    if name.endswith(".py"):
        name = name[:-3]
    if not re.fullmatch(r"[a-z][a-z0-9_]{0,39}", name):
        say(f"REFUSED: {name!r} is not a script name (lower case letters, digits and _, starting with a letter, at most 40); "
            "write the script to scripts/<name>.py", 2)
    src = os.path.join(ROOT, "scripts", name + ".py")
    if not os.path.isfile(src):
        say(f"REFUSED: there is no scripts/{name}.py in this folder; write the script there first", 2)
    frozen = os.path.join(JOB, "frozen", "scripts", name)
    try:
        os.makedirs(frozen, exist_ok=True)
    except OSError as e:
        say(f"REFUSED: the studio could not record this run outside your folder ({e}); without its record no number of it "
            "counts, so the script was not run", 2)
    n = 1 + max([int(x) for x in os.listdir(frozen) if x.isdigit()] + [0])
    while True:
        run_dir = os.path.join(frozen, str(n))
        try:
            os.mkdir(run_dir)
            break
        except FileExistsError:
            n += 1
    with open(src, "rb") as fh:
        raw = fh.read()
    script = os.path.join(run_dir, "script.py")
    with open(script, "wb") as fh:
        fh.write(raw)
    out = os.path.join(ROOT, "scripts", "out", name, str(n))
    if os.path.exists(out):
        shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out, exist_ok=True)
    ctx = os.path.join(run_dir, "context.json")
    _dump(ctx, {"job": JOB, "project": PROJECT, "apartments": S.get("apartments") or [], "designs": designs()})
    roots = {"read": [JOB, os.path.join(PROJECT, "brief"), os.path.join(PROJECT, "subdivisions"),
                      os.path.join(PROJECT, "jobs", "*", "result"), SC.get("src") or ""],
             "job": JOB, "project": PROJECT, "context": ctx}
    roots["read"] = [r for r in roots["read"] if r]
    exe, launcher = interpreter(S["python"], SC.get("base_python"))
    env = minimal_env(out, exe, launcher)
    argv = [exe, "-I", "-X", "utf8", SC["guard"], script, out, json.dumps(roots), "--"] + rest
    started = _now()
    limit = float(SC.get("time_s") or 120)
    r = run_guarded(argv, out, env, limit, out_cap=int(SC.get("output_bytes") or OUT_CAP), size_dir=out,
                    size_cap=int(SC.get("out_bytes") or SIZE_CAP), mem_bytes=int(SC.get("mem_bytes") or MEM_BYTES))
    files, total = [], 0
    for base, _dirs, fs in os.walk(out):
        for f in sorted(fs):
            full = os.path.join(base, f)
            rel = os.path.relpath(full, out).replace(os.sep, "/")
            size = os.path.getsize(full)
            total += size
            files.append({"path": rel, "size": size, "sha256": _sha(full)})
    if total <= int(SC.get("out_bytes") or SIZE_CAP):
        for x in files:
            dst = os.path.join(run_dir, "out", *x["path"].split("/"))
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copyfile(os.path.join(out, *x["path"].split("/")), dst)
    text = r["output"]
    refusals = [ln.strip() for ln in text.splitlines() if ln.startswith("REFUSED")]
    if r["timed_out"]:
        text += f"\nTIME LIMIT: the script ran longer than {limit:g} s and was stopped (exit code 4)\n"
    if r["size_exceeded"]:
        text += f"\nSIZE LIMIT: the out folder grew over {int(SC.get('out_bytes') or SIZE_CAP) // (1024 * 1024)} MB; the script was stopped (exit code 5)\n"
    if r["cut"]:
        text += f"\n[the output was cut at {len(r['output'].encode('utf-8'))} bytes of {r['output_bytes']}]\n"
    with open(os.path.join(run_dir, "output.txt"), "w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)
    rec = {"format": "stc-studio-script-run@1", "job": S.get("job"), "name": name, "run": n, "sha256": hashlib.sha256(raw).hexdigest(),
           "arguments": rest, "exit": r["exit"], "refused": bool(refusals) or r["exit"] == 3, "refusals": refusals[:40],
           "timed_out": r["timed_out"], "size_exceeded": r["size_exceeded"], "output_cut": r["cut"], "wall_s": r["wall_s"],
           "started": started, "finished": _now(), "files": files, "job_object": r["job_object"], "guard": "audit hook (a guard, not an operating-system sandbox)"}
    _dump(os.path.join(run_dir, "run.json"), rec)
    sys.stdout.write(text if text.endswith("\n") or not text else text + "\n")
    print(f"[tools/script.py] {name} run {n}: exit code {r['exit']} after {r['wall_s']:g} s; {len(files)} file(s) in "
          f"scripts/out/{name}/{n}/. Recorded by the studio as run {n}: cite a number from it as "
          f'{{"how": "script", "script": {{"name": "{name}", "run": {n}}}}}.')
    sys.exit(r["exit"] if isinstance(r["exit"], int) else 1)


main()
'''

PTOOL_PART = r'''

# -------------------------------------------------------------------------------------- tools/ptool.py (the wrapper) --
"""`python tools/ptool.py <tool> <apartment> <plan>`: run one of the project's tools (toolbox/project.md) on a plan of
this job, behind the studio's guard, and print its value. The tool is the version frozen for this job."""
import json

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
JOB = os.path.dirname(ROOT)
with open(os.path.join(HERE, "settings.json"), encoding="utf-8") as fh:
    S = json.load(fh)
SC = S.get("scripts") or {}
PT = S.get("ptools") or {}


def say(text, code):
    print(text)
    sys.exit(code)


def main():
    args = sys.argv[1:]
    names = ", ".join(sorted(PT)) or "(none: this project has no tools yet)"
    if len(args) != 3:
        say(f"Use: python tools/ptool.py <tool> <apartment> <plan>. The project's tools: {names}", 2)
    tool, apt, plan_rel = args
    tool = tool.split("@")[0]
    t = PT.get(tool)
    if t is None:
        say(f"REFUSED: the project has no tool {tool!r}. Its tools: {names}", 2)
    base, at, letter = apt.partition("@")       # <apartment>@<letter>: the apartment in an option of moved walls (STEP3.md 2.2)
    ok = base in (S.get("apartments") or []) and os.path.isdir(os.path.join(ROOT, "apts", apt))
    if at:
        ok = ok and bool(S.get("walls")) and letter in ("A", "B", "C")
    if not ok:
        say("Give an apartment of this job: " + (", ".join(S.get("apartments") or []) or "(none)")
            + (" (an option of moved walls: <apartment>@<letter>, after python tools/walls.py try <letter>)" if S.get("walls") else ""), 2)
    plan_f = os.path.join(ROOT, plan_rel)
    if not os.path.isfile(plan_f):
        say(f"There is no plan {plan_rel} in this folder.", 2)
    with open(os.path.join(ROOT, "apts", apt, "brief.json"), encoding="utf-8") as fh:
        brief = json.load(fh)
    with open(plan_f, encoding="utf-8") as fh:
        plan = json.load(fh)
    runs = os.path.join(JOB, "frozen", "ptool_runs")
    os.makedirs(runs, exist_ok=True)
    n = 1 + max([int(x) for x in os.listdir(runs) if x.isdigit()] + [0])
    while True:
        d = os.path.join(runs, str(n))
        try:
            os.mkdir(d)
            break
        except FileExistsError:
            n += 1
    batch, answer = os.path.join(d, "batch.json"), os.path.join(d, "answer.json")
    with open(batch, "w", encoding="utf-8") as fh:
        json.dump({"items": [{"key": f"{apt}:{plan_rel}", "brief": brief, "plan": plan, "line": t.get("line") or {}}],
                   "limit_s": float(SC.get("ptool_item_s") or 5)}, fh)
    exe, launcher = interpreter(S["python"], SC.get("base_python"))
    env = minimal_env(d, exe, launcher)
    r = run_guarded([exe, "-I", "-X", "utf8", SC["ptool"], os.path.join(JOB, t["tool"]), batch, answer], d, env,
                    float(SC.get("ptool_s") or 60), size_dir=d)
    try:
        with open(answer, encoding="utf-8") as fh:
            ans = json.load(fh)
    except (OSError, ValueError):
        ans = None
    if not isinstance(ans, dict) or not ans.get("items"):
        say(f"The tool {tool}@{t.get('v')} gave no answer (exit code {r['exit']}). " + (r["output"] or "")[-2000:], 1)
    it = ans["items"][0]
    if it.get("error"):
        say(f"The tool {tool}@{t.get('v')} failed on {plan_rel}: {it['error']}", 1)
    head = (t.get("output") or {}).get("headline")
    val = it.get("value")
    hv = val.get(head) if isinstance(val, dict) and head else val
    print(json.dumps({"tool": f"{tool}@{t.get('v')}", "apartment": apt, "plan": plan_rel, "headline": head, "value": hv,
                      "unit": (t.get("output") or {}).get("unit"), "all": val}, ensure_ascii=False))
    sys.exit(0)


main()
'''


PY_PART = r'''

# ---------------------------------------------------------------------------------------- tools/py.py (the wrapper) --
"""`python tools/py.py -c "<code>" [arguments]` or `python tools/py.py <file.py> [arguments]`: run a short piece of
Python behind the studio's guard (decision AP38, the guard of DP23), in this folder: it may import what a script may
(job_protocol.md section 8), reads this job's folder and the project's brief, subdivisions and job results, writes only
inside this folder and never in tools/ or the tools' settings, starts no program, has no network and stops after its
time limit. The studio keeps its record as run <n> of `py`: cite a number it printed as {"name": "py", "run": <n>}."""


def snapshot():
    """{path in this folder: (size, mtime)} of every file of the agent's folder."""
    out = {}
    for base, _dirs, fs in os.walk(ROOT):
        for f in fs:
            full = os.path.join(base, f)
            try:
                st = os.stat(full)
            except OSError:
                continue
            out[os.path.relpath(full, ROOT).replace(os.sep, "/")] = (st.st_size, st.st_mtime_ns)
    return out


def py_main():
    args = sys.argv[1:]
    usage = ('Use: python tools/py.py -c "<code>" [arguments], or python tools/py.py <file.py> [arguments] for a file in '
             "this folder.")
    if not args:
        say(usage, 2)
    if args[0] == "-c":
        if len(args) < 2:
            say(usage, 2)
        raw, rest, rel = args[1].encode("utf-8"), args[2:], None
    else:
        rel = args[0].replace("\\", "/")
        full = os.path.realpath(os.path.join(ROOT, rel))
        if not rel.endswith(".py") or not full.startswith(os.path.realpath(ROOT) + os.sep) or not os.path.isfile(full):
            say(f"REFUSED: {args[0]} is not a .py file in this folder. " + usage, 2)
        with open(full, "rb") as fh:
            raw = fh.read()
        rest = args[1:]
    frozen = os.path.join(JOB, "frozen", "scripts", "py")
    try:
        os.makedirs(frozen, exist_ok=True)
    except OSError as e:
        say(f"REFUSED: the studio could not record this run outside your folder ({e}); without its record nothing of it "
            "counts, so the code was not run", 2)
    n = 1 + max([int(x) for x in os.listdir(frozen) if x.isdigit()] + [0])
    while True:
        run_dir = os.path.join(frozen, str(n))
        try:
            os.mkdir(run_dir)
            break
        except FileExistsError:
            n += 1
    script = os.path.join(run_dir, "script.py")
    with open(script, "wb") as fh:
        fh.write(raw)
    tmp = os.path.join(ROOT, "scripts", "out", "py", str(n))
    os.makedirs(tmp, exist_ok=True)
    ctx = os.path.join(run_dir, "context.json")
    _dump(ctx, {"job": JOB, "project": PROJECT, "apartments": S.get("apartments") or [], "designs": designs()})
    roots = {"read": [JOB, os.path.join(PROJECT, "brief"), os.path.join(PROJECT, "subdivisions"),
                      os.path.join(PROJECT, "jobs", "*", "result"), SC.get("src") or ""],
             "job": JOB, "project": PROJECT, "context": ctx,
             "deny_write": [os.path.join(ROOT, "tools"), os.path.join(ROOT, "apts", "*", "tools"),
                            os.path.join(ROOT, "conditions.json"), os.path.join(ROOT, "project_designs.json")]}
    roots["read"] = [r for r in roots["read"] if r]
    exe, launcher = interpreter(S["python"], SC.get("base_python"))
    env = minimal_env(tmp, exe, launcher)
    argv = [exe, "-I", "-X", "utf8", SC["guard"], script, ROOT, json.dumps(roots), "--"] + rest
    before = snapshot()
    cap = int(SC.get("out_bytes") or SIZE_CAP)
    base = dir_size(ROOT)
    started = _now()
    limit = float(SC.get("time_s") or 120)
    r = run_guarded(argv, ROOT, env, limit, out_cap=int(SC.get("output_bytes") or OUT_CAP), size_dir=ROOT,
                    size_cap=base + cap, mem_bytes=int(SC.get("mem_bytes") or MEM_BYTES))
    after = snapshot()
    files = []
    for k in sorted(set(before) | set(after)):
        if before.get(k) == after.get(k) or k.startswith("scripts/out/py/"):
            continue
        if k in after:
            files.append({"path": k, "size": after[k][0], "sha256": _sha(os.path.join(ROOT, k)), "was": "changed" if k in before else "new"})
        else:
            files.append({"path": k, "size": None, "sha256": None, "was": "removed"})
    text = r["output"]
    refusals = [ln.strip() for ln in text.splitlines() if ln.startswith("REFUSED")]
    if r["timed_out"]:
        text += f"\nTIME LIMIT: the code ran longer than {limit:g} s and was stopped (exit code 4)\n"
    if r["size_exceeded"]:
        text += f"\nSIZE LIMIT: the folder grew by more than {cap // (1024 * 1024)} MB; the code was stopped (exit code 5)\n"
    if r["cut"]:
        text += f"\n[the output was cut at {len(r['output'].encode('utf-8'))} bytes of {r['output_bytes']}]\n"
    with open(os.path.join(run_dir, "output.txt"), "w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)
    rec = {"format": "stc-studio-script-run@1", "job": S.get("job"), "name": "py", "run": n,
           "sha256": hashlib.sha256(raw).hexdigest(), "mode": "file" if rel else "-c", "file": rel, "arguments": rest,
           "exit": r["exit"], "refused": bool(refusals) or r["exit"] == 3, "refusals": refusals[:40], "timed_out": r["timed_out"],
           "size_exceeded": r["size_exceeded"], "output_cut": r["cut"], "wall_s": r["wall_s"], "started": started,
           "finished": _now(), "files": files, "job_object": r["job_object"],
           "guard": "audit hook (a guard, not an operating-system sandbox)"}
    _dump(os.path.join(run_dir, "run.json"), rec)
    sys.stdout.write(text if text.endswith("\n") or not text else text + "\n")
    written = (f"{len(files)} file(s) written, changed or removed in this folder: " + ", ".join(x["path"] for x in files[:8])
               + (" ..." if len(files) > 8 else "")) if files else "no file written"
    print(f"[tools/py.py] run {n}: exit code {r['exit']} after {r['wall_s']:g} s; {written}. Recorded by the studio as run "
          f'{n} of py: cite a number from it as {{"how": "script", "script": {{"name": "py", "run": {n}}}}}.')
    sys.exit(r["exit"] if isinstance(r["exit"], int) else 1)


py_main()
'''

PREAMBLE = """# the wrapper's own folder and the current folder leave sys.path before anything else is imported (H094): a file
# written into tools/ (say tools/json.py) is never imported by a wrapper
import os as _os
import sys as _sys
_HERE = _os.path.normcase(_os.path.dirname(_os.path.abspath(__file__)))
_sys.path[:] = [_p for _p in _sys.path if _p and _os.path.normcase(_os.path.abspath(_p)) != _HERE]
"""


def launch_source() -> str:
    return (HERE / "launch.py").read_text(encoding="utf-8")


def script_wrapper() -> str:
    """The text of `tools/script.py`."""
    return PREAMBLE + launch_source() + SCRIPT_PART


def ptool_wrapper() -> str:
    """The text of `tools/ptool.py`."""
    return PREAMBLE + launch_source() + PTOOL_PART


def py_wrapper() -> str:
    """The text of `tools/py.py`: the script wrapper's helpers (its `main` not called) and `py_main`."""
    part = SCRIPT_PART.rstrip()
    assert part.endswith("main()")
    return PREAMBLE + launch_source() + part[: -len("main()")] + PY_PART


def settings(*, time_s: float | None = None) -> dict:
    """The `scripts` block of a job's `tools/settings.json`: the interpreters, the guard and the tool runner by path, the
    repository's `src/`, the limits (`STC_STUDIO_SCRIPT_S` replaces the 120 s of a script; the tests shorten it)."""
    import os
    import sys
    env = os.environ.get("STC_STUDIO_SCRIPT_S")
    t = float(env) if env else (float(time_s) if time_s else 120.0)
    return {"base_python": getattr(sys, "_base_executable", None) or sys.executable, "guard": str(HERE / "guard.py"),
            "ptool": str(HERE / "ptool.py"), "src": str(Path(__import__("stc").__file__).resolve().parents[1]), "time_s": t, "output_bytes": 64 * 1024,
            "out_bytes": 20 * 1024 * 1024, "mem_bytes": 2 * 1024 * 1024 * 1024, "ptool_item_s": 5.0, "ptool_s": 60.0}
