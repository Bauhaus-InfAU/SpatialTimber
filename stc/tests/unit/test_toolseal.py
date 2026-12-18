"""The seal of an agent folder's tools (`stc.floorplan.toolseal`): what the hook refuses before a command runs, and
the wrappers' check of their arguments."""
import io
import json
import os
import stat
import subprocess
import sys
from pathlib import Path

import pytest

from stc.floorplan import toolseal as TS

TOOL = "import sys\nprint('TOOL-RAN', sys.argv[1:])\n"


@pytest.fixture()
def place(tmp_path):
    root = tmp_path / "job" / "agent"
    (root / "tools").mkdir(parents=True)
    (root / "apts" / "A1" / "tools").mkdir(parents=True)
    (root / "notes").mkdir()
    for n in ("try.py", "board.py"):
        (root / "tools" / n).write_text(TOOL, encoding="utf-8")
    (root / "tools" / "settings.json").write_text("{}", encoding="utf-8")
    (root / "apts" / "A1" / "tools" / "settings.json").write_text('{"max_checks": 5}', encoding="utf-8")
    (tmp_path / "outside.txt").write_text("outside", encoding="utf-8")
    files = TS.sealed_files(root) + [root / "apts" / "A1" / "tools" / "settings.json"]
    TS.lock(files)
    seal = tmp_path / "job" / "frozen" / "seal.json"
    TS.write(seal, root, files)
    return {"root": root, "seal": seal, "tmp": tmp_path}


def bash(place, cmd):
    return TS.decide({"tool_name": "Bash", "tool_input": {"command": cmd}}, TS.load(place["seal"]))


def test_the_seal_lies_outside_the_folder_and_the_tools_are_read_only(place):
    root = place["root"]
    with pytest.raises(ValueError):
        TS.write(root / "notes" / "seal.json", root, TS.sealed_files(root))
    for f in TS.sealed_files(root):
        assert not os.access(f, os.W_OK) or not (f.stat().st_mode & stat.S_IWRITE), f
    doc = json.loads(place["seal"].read_text(encoding="utf-8"))
    assert set(doc["files"]) == {"tools/try.py", "tools/board.py", "tools/settings.json", "apts/A1/tools/settings.json"}
    assert TS.changed(TS.load(place["seal"])) == []


ALLOWED = ["python tools/try.py A1 plans/a.json", "python tools/try.py A1 a.json | head -40", "python tools/board.py A1 > notes/b.txt",
           "python tools/try.py A1 a.json && python tools/board.py A1", "cat notes/a.txt", "ls", "mkdir notes/x", "cat toolbox/project.md"]
REFUSED = ["sed --in-place s/a/b/ tools/try.py", "cp notes/evil.py tools/try.py", "echo x > tools/try.py", "cd tools && ls",
           "cat notes/evil.py >> tools/board.py", "python ./tools/try.py", "python tools/try.py; cp x tools/try.py", "ls tools",
           "python tools/../notes/evil.py", "python tools/try.py/../../notes/evil.py", "touch apts/A1/tools/settings.json",
           "python.exe tools/try.py", "xpython tools/try.py; rm tools/x"]


@pytest.mark.parametrize("cmd", ALLOWED)
def test_the_hook_says_nothing_to_a_command_that_only_starts_tools(place, cmd):
    assert bash(place, cmd) is None


@pytest.mark.parametrize("cmd", REFUSED)
def test_the_hook_refuses_a_command_that_names_the_tools_folder_otherwise(place, cmd):
    why = bash(place, cmd)
    assert why and why.startswith("Not run:") and "\n" not in why


def test_no_command_runs_once_a_tool_is_not_as_sealed(place):
    root = place["root"]
    f = root / "tools" / "try.py"
    os.chmod(f, stat.S_IWRITE | stat.S_IREAD)
    f.write_text("print('AGENT-CODE-RAN')\n", encoding="utf-8")
    assert TS.changed(TS.load(place["seal"])) == ["tools/try.py"]
    why = bash(place, "python tools/try.py A1 a.json")
    assert why and "tools/try.py" in why and "not as they were" in why
    f.write_text(TOOL, encoding="utf-8")
    assert bash(place, "python tools/try.py A1 a.json") is None
    (root / "tools" / "calls.jsonl").write_text("{}\n", encoding="utf-8")          # a tool's own record is no program
    assert bash(place, "python tools/try.py A1 a.json") is None
    (root / "tools" / "report.py").write_text("print(1)\n", encoding="utf-8")       # a program that was never sealed
    assert "tools/report.py" in bash(place, "python tools/board.py A1")
    (root / "tools" / "report.py").unlink()
    os.chmod(root / "tools" / "board.py", stat.S_IWRITE | stat.S_IREAD)
    (root / "tools" / "board.py").unlink()                                          # a sealed tool that is gone
    assert "tools/board.py" in bash(place, "ls")


def test_a_file_a_trusted_tool_wrote_later_counts_as_it_recorded_it(place):
    root = place["root"]
    also = place["tmp"] / "job" / "frozen" / "written.json"
    TS.write(place["seal"], root, TS.sealed_files(root), also=also)
    (root / "apts" / "A1@B" / "tools").mkdir(parents=True)
    f = root / "apts" / "A1@B" / "tools" / "settings.json"
    f.write_text('{"variant": "B"}', encoding="utf-8")
    assert bash(place, "python tools/try.py A1@B a.json") is None                   # not recorded: not sealed
    also.write_text(json.dumps({"files": {"apts/A1@B/tools/settings.json": TS._sha(f)}}), encoding="utf-8")
    assert bash(place, "python tools/try.py A1@B a.json") is None
    f.write_text('{"variant": "B", "max_checks": 500}', encoding="utf-8")
    assert "apts/A1@B/tools/settings.json" in bash(place, "python tools/try.py A1@B a.json")


@pytest.mark.parametrize("tool,path,refused", [
    ("Write", "tools/try.py", True), ("Edit", "tools/settings.json", True), ("Write", "tools/new.py", True),
    ("Write", "apts/A1/tools/settings.json", True), ("Write", "TOOLS/try.py", os.name == "nt"), ("MultiEdit", "./notes/../tools/try.py", True),
    ("Write", "notes/a.txt", False), ("Write", "apts/A1/work/a.json", False), ("Edit", "toolbox/project.md", False),
    ("Write", "../outside.txt", False),          # not this check's: the folder is the bound of the agent's own rules
    ("Read", "tools/try.py", False)])
def test_the_file_tools_write_nothing_in_a_tools_folder(place, tool, path, refused):
    why = TS.decide({"tool_name": tool, "tool_input": {"file_path": path}}, TS.load(place["seal"]))
    assert bool(why) is refused
    full = str(place["root"] / path)
    assert bool(TS.decide({"tool_name": tool, "tool_input": {"file_path": full}}, TS.load(place["seal"]))) is refused


def run_hook(seal, event):
    p = subprocess.run([sys.executable, "-I", TS.__file__, str(seal)], input=json.dumps(event), capture_output=True, text=True, encoding="utf-8")
    assert p.returncode == 0, p.stderr
    return json.loads(p.stdout) if p.stdout.strip() else None


def test_the_hook_as_the_agent_runs_it(place):
    s = TS.hook_settings(place["seal"])
    h = s["hooks"]["PreToolUse"][0]
    assert h["matcher"] == TS.HOOKED and h["hooks"][0]["timeout"] == TS.TIMEOUT_S and " -I " in h["hooks"][0]["command"]
    assert run_hook(place["seal"], {"tool_name": "Bash", "tool_input": {"command": "python tools/try.py A1"}}) is None
    out = run_hook(place["seal"], {"tool_name": "Bash", "tool_input": {"command": "cp x tools/try.py"}})["hookSpecificOutput"]
    assert out["permissionDecision"] == "deny" and out["hookEventName"] == "PreToolUse" and out["permissionDecisionReason"].startswith("Not run")
    assert run_hook(place["seal"], {"tool_name": "Write", "tool_input": {"file_path": "tools/x.py"}})["hookSpecificOutput"]["permissionDecision"] == "deny"
    assert run_hook(place["seal"], {"tool_name": "Glob", "tool_input": {"pattern": "tools/*"}}) is None
    bad = place["tmp"] / "none.json"                                                # a seal that cannot be read refuses
    assert run_hook(bad, {"tool_name": "Bash", "tool_input": {"command": "ls"}})["hookSpecificOutput"]["permissionDecision"] == "deny"


# ------------------------------------------------------------------------------------- a wrapper's arguments --

WRAPPER = "import os\nimport sys\nROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))\n" + TS.ARG_GUARD.replace("{root}", "ROOT") \
          + "print('STARTED', sys.argv[1:])\n"

INSIDE = [["A1", "plans/a.json"], ["--png", "work/b.png"], ["--out=notes/m.json"], ["Living room"], ["5x8"], ["--n", "5"], ["--area", "12.5"],
          ["--types", "2r,3r"], ["--json"], ["A1@B", "attempts/A1/1.layout.json", "attempts/A1/2.layout.json"], ["--width", "-3"],
          ["notes/../notes/a.txt"], ["."], []]
OUTSIDE = [["--png", "../outside.png"], ["--out=../../x.json"], ["--out", "{tmp}/x.json"], ["--brief", "{tmp}/outside.txt"],
           ["--design", ".."], ["--zones", "notes/../../outside.txt"], ["--conditions", "C:/Windows/win.ini"], ["../outside.txt"],
           ["--ou", "../x.json"], ["-o", "../x.json"], ["A1", "{link}/outside.txt"], ["--designs", "//server/share/x.json"]]
OWN = [["--run", "apts/A1"], ["--run=notes"], ["--ru", "notes"], ["--archive-home", "notes"], ["--arch=notes"], ["--agents", "notes/a.json"],
       ["--project", "notes"], ["--proj=x"]]


@pytest.fixture()
def wrapper(place):
    f = place["root"] / "tools" / "w.py"
    f.write_text(WRAPPER, encoding="utf-8")
    link = place["root"] / "notes" / "out"
    try:
        if os.name == "nt":
            subprocess.run(["cmd", "/c", "mklink", "/J", str(link), str(place["tmp"])], capture_output=True, check=True)
        else:
            os.symlink(place["tmp"], link)
    except (OSError, subprocess.CalledProcessError):
        link = None
    return f, link


def call(f, args):
    return subprocess.run([sys.executable, str(f), *args], capture_output=True, text=True, encoding="utf-8", cwd=str(Path(f).parent.parent))


@pytest.mark.parametrize("args", INSIDE)
def test_a_wrapper_starts_its_tool_when_every_argument_lies_inside(wrapper, args):
    p = call(wrapper[0], args)
    assert p.returncode == 0 and p.stdout.startswith("STARTED"), p.stdout + p.stderr


@pytest.mark.parametrize("args", OUTSIDE + OWN)
def test_a_wrapper_refuses_an_argument_outside_the_folder_or_an_option_of_its_own(wrapper, place, args):
    f, link = wrapper
    if any("{link}" in a for a in args) and link is None:
        pytest.skip("no link could be made here")
    args = [a.replace("{tmp}", str(place["tmp"])).replace("{link}", "notes/out") for a in args]
    p = call(f, args)
    assert p.returncode == 2 and p.stdout.startswith("REFUSED: ") and "STARTED" not in p.stdout, p.stdout + p.stderr
    assert len(p.stdout.strip().splitlines()) == 1
