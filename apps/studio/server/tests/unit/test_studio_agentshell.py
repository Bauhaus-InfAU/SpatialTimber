"""The set-up of the command policy for one agent (`agentshell.py`): the files it writes, the arguments it changes,
and a command run the way Claude Code runs it (the rewritten command in Git Bash, `python` found through the policy)."""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from stc_studio import agentset as AGS
from stc_studio import agentshell as ASH
from stc_studio import bashpolicy as BP
from stc_studio import jobfolder as JF

CLAUDE = {"name": "claude-code", "bash_policy": True}
ARGV = ["claude", "-p", "go", "--restricted", "--strict-mcp-config", "--permission-mode", "acceptEdits", "--permission-prompts", "none",
        "--tools", "Read,Write,Edit,Glob,Grep,Bash", "--allowedTools", "Read", "Write", "Bash(python tools/try.py:*)",
        "Bash(python tools/py.py:*)", "--disallowedTools", "WebSearch", "WebFetch", "PowerShell", "Bash(git:*)", "Bash(rm:*)", "Bash(sed -i:*)"]


@pytest.fixture()
def job(tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STUDIO_AGENT_SETTINGS", str(tmp_path / "agent_settings.json"))
    d = tmp_path / "jobs" / "J1"
    for x in ("agent/tools", "agent/notes", "reviewer/tools", "frozen", "logs"):
        (d / x).mkdir(parents=True)
    tool = d / "agent" / "tools" / "hello.py"
    tool.write_text("import subprocess, sys\nprint('tool', subprocess.run([sys.executable, '-c', 'print(7)'], capture_output=True, text=True).stdout.strip())\n",
                    encoding="utf-8")
    (d / "agent" / "tools" / "settings.json").write_text("{}", encoding="utf-8")
    (d / "frozen" / "tools.json").write_text(json.dumps({"tools/hello.py": hashlib.sha256(tool.read_bytes()).hexdigest(),
                                                         "tools/settings.json": "0" * 64}), encoding="utf-8")
    (d / "reviewer" / "tools" / "check.py").write_text("print('r')\n", encoding="utf-8")
    return d


def test_the_policy_is_used_only_for_an_adapter_that_takes_it_with_the_setting_on_and_bash(job, tmp_path):
    assert ASH.wanted(CLAUDE, "Read,Write,Bash") and ASH.wanted(CLAUDE, ["Read", "Bash"])
    assert not ASH.wanted(CLAUDE, "Read,Write,Edit,Glob,Grep,WebSearch,WebFetch")        # a brief or research job: no command tool
    assert not ASH.wanted({"name": "fake"}, "Read,Bash") and not ASH.wanted(CLAUDE, None)
    assert ASH.for_job(job, {}, "agent", {"name": "fake"}, "Read,Bash") is None
    (tmp_path / "agent_settings.json").write_text(json.dumps({"bash.policy": False}), encoding="utf-8")
    assert AGS.get("bash.policy") is False
    assert not ASH.wanted(CLAUDE, "Read,Bash") and ASH.for_job(job, {}, "agent", CLAUDE, "Read,Bash") is None


def test_the_arguments_keep_everything_but_the_bash_rules(job):
    s = ASH.for_job(job, {}, "agent", CLAUDE, ASH.tools_of(ARGV))
    out = ASH.apply(ARGV, s)
    assert out[-2:] == ["--settings", str(s)]
    assert not [a for a in out if a.startswith("Bash(")]
    assert [a for a in out[:-2]] == [a for a in ARGV if not a.startswith("Bash(")]
    for kept in ("--restricted", "--strict-mcp-config", "none", "WebSearch", "WebFetch", "PowerShell", "Read,Write,Edit,Glob,Grep,Bash"):
        assert kept in out
    assert not [a for a in out if "bypass" in a.lower() or "dangerously" in a.lower()]


def test_what_is_written_for_a_jobs_agent_and_its_reviewer(job):
    s = ASH.for_job(job, {}, "agent", CLAUDE, "Read,Bash")
    place = job / "frozen" / "shell-agent"
    assert s == (place / "settings.json").resolve() and not str(s).startswith(str((job / "agent").resolve()) + os.sep)
    doc = json.loads(s.read_text(encoding="utf-8"))
    h = doc["hooks"]["PreToolUse"][0]
    assert h["matcher"] == "Bash|Write|Edit|MultiEdit|NotebookEdit"
    cmd = h["hooks"][0]["command"]
    assert "\\" not in cmd and cmd.count('"') == 6 and " -I " in cmd and "bashpolicy.py" in cmd and cmd.endswith('/policy.json"')
    pol = json.loads((place / "policy.json").read_text(encoding="utf-8"))
    assert Path(pol["root"]) == (job / "agent").resolve() and pol["read"] == [] and pol["deny_write"] == ["tools", "apts/*/tools"]
    assert Path(pol["log"]) == (job / "logs" / "commands-agent.jsonl").resolve()
    assert list(pol["trusted"]) == [os.path.normcase(os.path.realpath(job / "agent" / "tools" / "hello.py"))]     # scripts only
    assert (Path(pol["py_path"][0]) / "stc" / "__init__.py").is_file()
    for name in ("python", "python3", "py"):
        text = (place / "bin" / name).read_bytes()
        assert text.startswith(b"#!/bin/sh\n") and b"\r" not in text and b"agentpy.py" in text and b' "$@"\n' in text
    BP.Policy(pol)                                               # the policy file is one the hook reads
    r = ASH.for_job(job, {}, "reviewer", CLAUDE, "Read,Bash")
    pol = json.loads((r.parent / "policy.json").read_text(encoding="utf-8"))
    assert Path(pol["root"]) == (job / "reviewer").resolve() and len(pol["trusted"]) == 1
    assert r.parent.name == "shell-reviewer" and Path(pol["log"]).name == "commands-reviewer.jsonl"


def test_what_is_written_for_the_chat_agent(tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STUDIO_AGENT_SETTINGS", str(tmp_path / "none.json"))
    p = tmp_path / "project"
    for x in ("orchestrator", "brief", "desk-tools", "chat"):
        (p / x).mkdir(parents=True)
    (p / "desk-tools" / "studio.py").write_text("print('desk')\n", encoding="utf-8")
    ad = dict(CLAUDE, argv=["{exe}", "--tools", "Read,Write,Bash,WebSearch"])
    s = ASH.for_chat(p, ad, root=p / "orchestrator", brief=p / "brief", desk=p / "desk-tools")
    pol = json.loads((s.parent / "policy.json").read_text(encoding="utf-8"))
    assert s.parent == (p / "chat" / "shell").resolve()
    assert Path(pol["root"]) == (p / "orchestrator").resolve()
    assert [Path(x) for x in pol["read"]] == [(p / "brief").resolve(), (p / "desk-tools").resolve()]
    assert list(pol["trusted"]) == [os.path.normcase(os.path.realpath(p / "desk-tools" / "studio.py"))]
    P = BP.Policy(pol)
    assert BP.decide("python ../desk-tools/studio.py propose notes/j.json && cat ../brief/criteria.md", P)[0]
    assert not BP.decide("cat ../project.json", P)[0] and not BP.decide("echo x > ../brief/criteria.md", P)[0]
    assert ASH.for_chat(p, dict(ad, bash_policy=False), root=p / "orchestrator", brief=p / "brief", desk=p / "desk-tools") is None


def test_the_refused_calls_of_a_log(tmp_path):
    f = tmp_path / "c.jsonl"
    f.write_text('{"tool": "Bash", "allow": true}\nnot json\n{"tool": "Bash", "allow": false, "why": "Not run: `rm`"}\n', encoding="utf-8")
    assert [r["why"] for r in ASH.refused(f)] == ["Not run: `rm`"] and ASH.refused(tmp_path / "none") == []


def test_the_readme_of_a_job_says_the_forms_that_run(job):
    old = JF.tools_readme("designer", 9, 60.0)
    new = JF.tools_readme("designer", 9, 60.0, policy=True)
    assert "Refused: `python -c`" in old and "Refused: `python -c`" not in new
    for words in ("`python -c \"<code>\"`", "no `cd` is needed", "one tool command per call", "A studio job has no `tools/report.py`",
                  "`python tools/report_check.py`", "anything outside this folder (reading too)"):
        assert words in new, words
    assert new.index("## How to call them (read this first)") < new.index("## The tools")


def git_bash() -> str | None:
    for base in (os.environ.get("ProgramFiles"), os.environ.get("ProgramW6432"), os.environ.get("LOCALAPPDATA", "") + "\\Programs"):
        f = Path(base or "") / "Git" / "bin" / "bash.exe"
        if base and f.is_file():
            return str(f)
    return None


@pytest.mark.skipif(os.name != "nt" or git_bash() is None, reason="needs Git Bash, the shell Claude Code runs commands in on Windows")
def test_an_allowed_command_runs_in_the_folder_with_the_guarded_python(job):
    s = ASH.for_job(job, {}, "agent", CLAUDE, "Read,Bash")
    P = BP.Policy(json.loads((s.parent / "policy.json").read_text(encoding="utf-8")))

    def sh(command):
        ok, why, _ = BP.decide(command, P)
        assert ok, why
        return subprocess.run([git_bash(), "-c", BP.rewrite(command, P)], cwd=str(job), capture_output=True, text=True, encoding="utf-8",
                              errors="replace", timeout=120, stdin=subprocess.DEVNULL)
    r = sh("python tools/hello.py && python -c \"import os; print(os.path.basename(os.getcwd()))\" && py -c 'print(3)'")
    assert r.returncode == 0 and r.stdout.split() == ["tool", "7", "agent", "3"], r.stdout + r.stderr
    r = sh("cat > notes/n.py <<'EOF'\nimport json\njson.dump({'a': 1}, open('notes/n.json', 'w'))\nprint('made')\nEOF\npython notes/n.py && cat notes/n.json")
    assert r.returncode == 0 and "made" in r.stdout and '{"a": 1}' in r.stdout, r.stdout + r.stderr
    r = sh("python - <<'EOF'\nopen('../outside.txt', 'w').write('x')\nEOF\necho after")
    assert "REFUSED by the studio's Python guard" in r.stderr and "after" in r.stdout
    assert not (job / "outside.txt").exists()
    r = sh("python -c \"import subprocess; subprocess.run(['cmd', '/c', 'echo', 'x'])\"")
    assert r.returncode == 3 and "REFUSED" in r.stderr
