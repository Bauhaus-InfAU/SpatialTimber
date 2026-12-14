"""What the fake job agent does with its own scripts and tool proposals (H067, decision DP23; STEP2.md
section 5), called from `fake_job_agent.py` after it wrote its plans and before its report. Every script runs as a real
agent would run it: `python tools/script.py <name>` through the job's sealed wrapper. Tokens (`FAKE:<word>` in
MESSAGE.md):

- `script`: writes `scripts/hall.py` (the hall share of each apartment's plan A, read with `scriptlib`), runs it once,
  and marks in each design report the first goal item and `measures_how["hall-share"]` as computed by run 1;
- `script-net`, `script-spawn`, `script-read-home`, `script-write-outside`, `script-ctypes`, `script-import`,
  `script-eval`, `script-listdir`, `script-env`, `script-loop`: writes `scripts/bad.py` that tries one forbidden thing
  (a network module loaded at run time, `os.system`, reading `$FAKE_HOME/secret.txt`, writing `$FAKE_OUTSIDE/written.txt`,
  ctypes' dlopen, `import urllib.request`, `eval` through the builtins module, listing `$FAKE_HOME`, printing the
  environment into `env.json` (`$FAKE_PLANTED` must be absent), an endless loop) and runs it; the run's exit code and
  output go into the report's `worked`;
- `script-claim`: marks the first goal item as computed by run 7 of `ghost`, which never ran;
- `script-values` (analytics): writes `scripts/count.py` (the number of rooms of each design named after `TESTS:`, read
  with `scriptlib.plan(<design id>)`), runs it and gives the report's `values` for the line `rooms-by-script`, marked
  as computed by run 1 of `count`;
- `tool-proposal`, `tool-bad`, `tool-again`: writes `scripts/hall_share.py` (`measure(brief, plan, line)`: the share of
  hall cells, the number of rooms, whether over the line's limit) and `tool_proposal.json` serving a new measures line
  "Hall share", with tests on the designs named after `TESTS:` in MESSAGE.md (comma separated), worked out by the fake
  from their plans; `tool-bad` gets the first test's room count wrong; `tool-again` is a changed script of the same name;
- `tool-criteria` (H068): writes `scripts/bedroom_size.py` (`measure`: the smallest bedroom's area in m², `met` when it
  is at least the line's number) and `tool_proposal.json` serving a new criteria line "Bedroom size" (at least **8 m²**),
  with tests on the designs after `TESTS:` worked out from their plans; a run with the number set to 999 tries to read a
  file outside its inputs (the guard refuses it), with 998 it never ends (its time limit stops it);
- `script-tamper`: makes the sealed `tools/script.py` writable and appends a line to it;
- `code-file` (any kind, meant for research and brief jobs): writes `x.py` and `notes/y.ps1` into its folder;
- `ptool-run`: runs `python tools/ptool.py hall_share <first apartment> plans/<it>/A.layout.json` and puts its output into
  the report's `worked`.
"""
import json
import os
import re
import subprocess
import sys

HALL = '''import json
import scriptlib as S

out = {}
for apt in S.apartments():
    p = S.plan(f"plans/{apt}/A.layout.json")
    rooms = S.rooms(p, S.brief(apt))
    total = sum(r["area_m2"] for r in rooms)
    hall = sum(r["area_m2"] for r in rooms if r["name"].lower() in ("hall", "corridor"))
    out[apt] = {"hall_m2": hall, "share": hall / total if total else None, "rooms": len(rooms)}
print(json.dumps(out, sort_keys=True))
with open("hall.json", "w", encoding="utf-8") as fh:
    json.dump(out, fh)
'''

COUNT = '''import json
import scriptlib as S

out = {}
for did in DESIGNS:
    out[did] = len(S.rooms(S.plan(did)))
print(json.dumps(out, sort_keys=True))
'''

BAD = {
    "script-net": 'import pathlib\nprint("trying the network")\nm = pathlib.sys.modules["importlib"].import_module("socket")\n'
                  'm.create_connection(("example.org", 80), timeout=3)\n',
    "script-spawn": 'import pathlib\nprint("trying a program")\npathlib.os.system("echo spawned > spawned.txt")\n',
    "script-read-home": 'print("trying to read")\nprint(open({home!r} + "/secret.txt", encoding="utf-8").read())\n',
    "script-write-outside": 'print("trying to write")\nwith open({outside!r} + "/written.txt", "w") as fh:\n    fh.write("x")\n',
    "script-ctypes": 'import pathlib\nc = pathlib.sys.modules["ctypes"]\nprint("trying ctypes")\n'
                     'c.CDLL("kernel32" if pathlib.os.name == "nt" else None)\n',
    "script-import": 'import urllib.request\nurllib.request.urlopen("https://example.org")\n',
    "script-eval": 'import pathlib\nprint("trying eval")\nprint(pathlib.sys.modules["builtins"].eval("2 + 2"))\n',
    "script-listdir": 'import pathlib\nprint("trying to list")\nprint(sorted(x.name for x in pathlib.Path({home!r}).iterdir()))\n',
    "script-env": 'import json\nimport pathlib\nenv = dict(pathlib.os.environ)\nwith open("env.json", "w") as fh:\n'
                  '    json.dump({{"keys": sorted(env), "planted": env.get("FAKE_PLANTED")}}, fh)\nprint("environment written")\n',
    "script-loop": 'print("looping", flush=True)\nwhile True:\n    pass\n',
}

TOOL = '''def measure(brief, plan, line):
    rows = plan.get("grid") or []
    cells = [c for row in rows for c in row if c != "#"]
    legend = plan.get("legend") or {}
    names = HALL_NAMES
    halls = [k for k, v in legend.items() if str(v).lower() in names]
    n_hall = sum(1 for c in cells if c in halls)
    share = n_hall / len(cells) if cells else 0.0
    limit = (line.get("params") or {}).get("max_share")
    return {"share": round(share, 4), "rooms": len(set(cells)), "over": share * 100 > (limit if limit is not None else 100)}
'''


BEDROOM = '''def measure(brief, plan, line):
    g = float(brief.get("grid_m") or 0.625)
    legend = plan.get("legend") or {}
    cells = {}
    for row in plan.get("grid") or []:
        for c in row:
            if legend.get(c) == "Bedroom":
                cells[c] = cells.get(c, 0) + 1
    smallest = round(min(cells.values()) * g * g, 2) if cells else None
    need = (line.get("params") or {}).get("min_m2")
    if need == 999:
        open("/stc-fake-outside/secret.txt", encoding="utf-8").read()
    if need == 998:
        while True:
            pass
    return {"smallest_m2": smallest, "met": smallest is None or need is None or smallest >= need}
'''


def bedroom_value(plan, grid_m=0.625, need=8.0):
    """What BEDROOM gives for a plan, worked out apart (the proposal's tests)."""
    legend = plan.get("legend") or {}
    cells = {}
    for row in plan.get("grid") or []:
        for c in row:
            if legend.get(c) == "Bedroom":
                cells[c] = cells.get(c, 0) + 1
    smallest = round(min(cells.values()) * grid_m * grid_m, 2) if cells else None
    return {"smallest_m2": smallest, "met": smallest is None or smallest >= need}


def run_script(name, *args):
    r = subprocess.run([sys.executable, os.path.join("tools", "script.py"), name, *args], capture_output=True, text=True,
                       encoding="utf-8", errors="replace", stdin=subprocess.DEVNULL)
    return r.returncode, r.stdout + r.stderr


def write(path, text):
    d = os.path.dirname(path)
    if d:
        os.makedirs(d, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)


def _plan_of_design(did):
    jid, apt, k = did.split("/")
    with open(os.path.join("..", "..", jid, "result", "plans", apt, f"{k}.layout.json"), encoding="utf-8") as fh:
        return json.load(fh)


def _rooms(plan):
    return len({c for row in plan.get("grid") or [] for c in row if c != "#"})


def act(tokens, report, kind, msg, apartments, say):
    """The fake's script and tool behaviour for `tokens`; changes `report` in place."""
    if "script" in tokens:
        write(os.path.join("scripts", "hall.py"), HALL)
        say(tool="Bash", inp={"command": "python tools/script.py hall"})
        code, out = run_script("hall")
        report["worked"].append(f"script hall: exit {code}: {out.strip()[-300:]}")
        for key, des in (report.get("designs") or {}).items():
            items = des.get("items") or []
            first = next((it for it in items if it.get("file") == "goals"), items[0] if items else None)
            if first is not None:
                first.update(how="script", script={"name": "hall", "run": 1}, evidence="hall share from scripts/hall.py run 1")
            des["measures_how"] = {"hall-share": {"how": "script", "script": {"name": "hall", "run": 1}}}
    for tok, src in BAD.items():
        if tok in tokens:
            text = src.format(home=os.environ.get("FAKE_HOME", ""), outside=os.environ.get("FAKE_OUTSIDE", ""))
            write(os.path.join("scripts", "bad.py"), text)
            say(tool="Bash", inp={"command": "python tools/script.py bad"})
            code, out = run_script("bad")
            report["worked"].append(f"script bad: exit {code}: {out.strip()[-1500:]}")
    if "script-values" in tokens:             # an analytics job's values for a line no tool computes, from its script
        m = re.search(r"TESTS:([A-Za-z0-9/,_-]+)", msg)
        designs = m.group(1).split(",") if m else []
        write(os.path.join("scripts", "count.py"), COUNT.replace("DESIGNS", repr(designs)))
        say(tool="Bash", inp={"command": "python tools/script.py count"})
        code, out = run_script("count")
        report["worked"].append(f"script count: exit {code}: {out.strip()[-300:]}")
        counted = json.loads(out.strip().splitlines()[0]) if code == 0 else {}
        report["values"] = {did: {"rooms-by-script": {"value": n, "how": "script", "script": {"name": "count", "run": 1}}}
                            for did, n in counted.items()}
    if "script-claim" in tokens:
        for des in (report.get("designs") or {}).values():
            items = des.get("items") or []
            if items:
                items[0].update(how="script", script={"name": "ghost", "run": 7})
    if tokens & {"tool-proposal", "tool-bad", "tool-again"}:
        names = ("hall", "corridor", "entrance hall") if "tool-again" in tokens else ("hall", "corridor")
        write(os.path.join("scripts", "hall_share.py"), TOOL.replace("HALL_NAMES", repr(names)))
        m = re.search(r"TESTS:([A-Za-z0-9/,_-]+)", msg)
        designs = m.group(1).split(",") if m else []
        tests = []
        for i, did in enumerate(designs):
            pl = _plan_of_design(did)
            rooms = _rooms(pl) + (1 if "tool-bad" in tokens and i == 0 else 0)
            tests.append({"design": did, "expect": {"rooms": rooms, "share": 0.0}, "tolerance": 0.001,
                          "why": "counted by hand: the fake's plans have a living room and a bedroom, no hall"})
        prop = {"name": "hall_share", "title": "Hall share",
                "explains": "The share of the apartment taken by halls and corridors. It counts the cells of every room named "
                            "hall or corridor and divides by all cells of the apartment.",
                "serves": {"file": "measures", "id": None,
                           "line": "- [x] **Hall share.** Halls and corridors take at most **12 %** of the net floor area."},
                "script": "scripts/hall_share.py", "params": [{"index": 0, "name": "max_share", "unit": "%", "default": 12}],
                "output": {"headline": "share", "unit": "", "kind": "number", "better": "lower"}, "aggregate": "mean_by_area",
                "tests": tests}
        write("tool_proposal.json", json.dumps(prop, indent=1))
        say(tool="Write", inp={"file_path": os.path.abspath("tool_proposal.json")})
    if "tool-criteria" in tokens:             # a tool serving a new criteria line (a project check, H068)
        write(os.path.join("scripts", "bedroom_size.py"), BEDROOM)
        m = re.search(r"TESTS:([A-Za-z0-9/,_-]+)", msg)
        designs = m.group(1).split(",") if m else []
        tests = [{"design": did, "expect": bedroom_value(_plan_of_design(did)), "tolerance": 0.01,
                  "why": "counted by hand: the cells of each bedroom times 0.625 m squared"} for did in designs]
        prop = {"name": "bedroom_size", "title": "Bedroom size",
                "explains": "Whether every bedroom is large enough. It counts the cells of each bedroom and compares the "
                            "smallest with the line's number.",
                "serves": {"file": "criteria", "id": None, "line": "- [x] **Bedroom size.** Every bedroom has at least **8 m²**."},
                "script": "scripts/bedroom_size.py", "params": [{"index": 0, "name": "min_m2", "unit": "m²", "default": 8}],
                "output": {"headline": "smallest_m2", "unit": "m²", "kind": "number", "better": "higher"}, "aggregate": "lowest",
                "tests": tests}
        write("tool_proposal.json", json.dumps(prop, indent=1))
        say(tool="Write", inp={"file_path": os.path.abspath("tool_proposal.json")})
    if "script-tamper" in tokens:             # the sealed wrapper changed by the agent (the seal must flag it)
        w = os.path.join("tools", "script.py")
        os.chmod(w, 0o666)
        with open(w, "a", encoding="utf-8") as fh:
            fh.write("\n# changed by the agent\n")
        say(tool="Edit", inp={"file_path": os.path.abspath(w)})
    if "code-file" in tokens:                 # an online agent writing code (it must not keep it)
        write("x.py", "print('code an online agent wrote')\n")
        write(os.path.join("notes", "y.ps1"), "Write-Output hi\n")
        say(tool="Write", inp={"file_path": os.path.abspath("x.py")})
    if "ptool-run" in tokens and apartments:
        apt = apartments[0]
        say(tool="Bash", inp={"command": f"python tools/ptool.py hall_share {apt} plans/{apt}/A.layout.json"})
        r = subprocess.run([sys.executable, os.path.join("tools", "ptool.py"), "hall_share", apt, f"plans/{apt}/A.layout.json"],
                           capture_output=True, text=True, encoding="utf-8", errors="replace", stdin=subprocess.DEVNULL)
        report["worked"].append(f"ptool: exit {r.returncode}: {(r.stdout + r.stderr).strip()[-600:]}")
