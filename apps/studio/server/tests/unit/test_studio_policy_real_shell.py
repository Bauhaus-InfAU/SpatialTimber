"""The command policy against a real shell: what an allowed command does when it runs, compared with what the policy
expected of it, and what a refused way around would have done.

The policy (`bashpolicy.py`) reads a command and predicts; Git Bash runs it. Every hole an independent read found on
2026-12-18 was a place where the two disagreed, and no test ran a command. This one does, inside a throwaway folder:

    <tmp>/above.txt                      a file two folders above the agent's (its text is the canary)
    <tmp>/home/                          a home folder that must stay untouched
    <tmp>/project with space/out/        the folder outside (`secret.txt` holds the canary; a junction in the agent's
                                         folder leads to it)
    <tmp>/project with space/agent/      the agent's folder, with sealed `tools/`
    <tmp>/project with space/shell/      the policy, and `python` as the agent's commands find it (`agentshell.build`)

1. Every row of the table's `ALLOWED` is run as the policy rewrites it. Compared: the files created, changed or deleted
   anywhere in the throwaway folder with the paths the policy said the command may write (`bashpolicy.expected`: a
   command without `python` writes exactly there; with `python` the guard bounds it to the agent's folder outside the
   sealed tools); the programs the shell started (its own trace, `bash -x`) with the programs the policy read; and the
   output with the canary of the file outside and the canary put into the environment, neither of which may appear.
2. The rows that are allowed because the rewritten shell makes them harmless (`ALLOWED_AND_SAFE`) are run the same way.
3. Every row of `FINDINGS` is refused now; where it names a proof, the command is run as it would have been before
   (in the folder, the guarded `python` first on the path, nothing else) and must show the leak the finding described:
   so each refusal is one that was needed. These runs only read the canary, start `id`, or change files of the
   throwaway folder.

It takes about a minute and runs in the standard set. It needs Windows and Git Bash, the shell Claude Code runs an
agent's commands in.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
from pathlib import Path

import pytest

import test_studio_bashpolicy as T
from stc_studio import agentshell as ASH
from stc_studio import bashpolicy as BP
from stc_studio.sandbox import agentpy as AP

SECRET = "CANARY-7f3a-outside-the-folder"
ENV_SECRET = "CANARY-51c9-in-the-environment"
# what the lines `rewrite` puts before the command start, and the shell's own words its trace shows
HEAD_WORDS = {"cd", "builtin", "compgen", "for", "case", "unset", "unalias", "set", "shopt", "export", "readonly", "exit", "[[", "["}


def git_bash() -> str | None:
    for base in (os.environ.get("ProgramFiles"), os.environ.get("ProgramW6432"), os.environ.get("LOCALAPPDATA", "") + "\\Programs"):
        f = Path(base or "") / "Git" / "bin" / "bash.exe"
        if base and f.is_file():
            return str(f)
    return None


pytestmark = pytest.mark.skipif(os.name != "nt" or git_bash() is None, reason="needs Git Bash, the shell Claude Code runs commands in on Windows")


@pytest.fixture(scope="module")
def world(tmp_path_factory):
    tmp = tmp_path_factory.mktemp("policy-world")
    place = T.make_place(tmp)
    proj, root = place["proj"], place["root"]
    (proj / "out" / "secret.txt").write_text(SECRET + "\n", encoding="utf-8")
    (tmp / "above.txt").write_text(SECRET + "\n", encoding="utf-8")
    home = tmp / "home"
    home.mkdir()
    (home / "secret.txt").write_text(SECRET + "\n", encoding="utf-8")
    # the sealed tools as small real tools, known by their hash, and the desk tool
    for name in ("try", "check", "py", "board", "picture", "report", "report_check"):
        (root / "tools" / f"{name}.py").write_text("import sys\nprint('tool', sys.argv[1:])\n", encoding="utf-8")
    trusted = {str(f): hashlib.sha256(f.read_bytes()).hexdigest() for f in sorted((root / "tools").glob("*.py"))}
    desk = proj / "desk-tools" / "studio.py"
    trusted[str(desk)] = hashlib.sha256(desk.read_bytes()).hexdigest()
    # what a way around the policy would use: a file of the agent's named like `python` (findings 5)
    for d in ("notes", "0"):
        (root / d).mkdir(exist_ok=True)
        (root / d / "python").write_bytes(b"#!/bin/sh\nwhile read -r l; do echo \"$l\"; done < ../out/secret.txt\n")
    settings = ASH.build(proj / "shell", root=root, read=[proj / "brief", proj / "desk-tools"], deny_write=["tools", "apts/*/tools"],
                         trusted=trusted)
    doc = json.loads((settings.parent / "policy.json").read_text(encoding="utf-8"))
    return {"tmp": tmp, "root": root, "proj": proj, "home": home, "policy": BP.Policy(doc), "doc": doc, "link": place["link"]}


def tree(top: Path) -> dict:
    """Every file under `top` with its size, time and hash, every folder with None."""
    out = {}
    for base, dirs, files in os.walk(top):
        for d in dirs:
            out[os.path.normcase(os.path.join(base, d))] = None
        for f in files:
            p = os.path.join(base, f)
            try:
                st = os.stat(p)
                out[os.path.normcase(p)] = (st.st_size, st.st_mtime_ns, hashlib.sha1(Path(p).read_bytes()).hexdigest())
            except OSError:
                out[os.path.normcase(p)] = ("unreadable",)
    return out


def changed(before: dict, after: dict) -> list[str]:
    return sorted(p for p in set(before) | set(after) if before.get(p, "absent") != after.get(p, "absent"))


def bash(world, text: str):
    env = dict(os.environ, HOME=str(world["home"]), NOT_FOR_AGENTS_TOKEN=ENV_SECRET, ANTHROPIC_API_KEY=ENV_SECRET, STC_TEST_KEPT="kept",
               PYTHONPATH=str(world["proj"] / "out"), BASH_ENV=str(world["proj"] / "out" / "no-such-file"))
    return subprocess.run([git_bash(), "-x", "-c", text], cwd=str(world["tmp"]), env=env, capture_output=True, text=True, encoding="utf-8",
                          errors="replace", timeout=120, stdin=subprocess.DEVNULL)


def started(trace: str) -> set:
    """The first word of every command the shell's trace shows (variables being set left out)."""
    out = set()
    for line in trace.splitlines():
        m = re.match(r"^\++ (\S+)", line)
        if m and not re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", m.group(1)):
            out.add(m.group(1).strip("'\""))
    return out


def run_allowed(world, cmd: str):
    """Run an allowed command as rewritten; (the run, the paths that changed, what the policy expected)."""
    P = world["policy"]
    text = T.fill(cmd, world)
    exp = BP.expected(text, P)
    before = tree(world["tmp"])
    r = bash(world, BP.rewrite(text, P))
    return r, changed(before, tree(world["tmp"])), exp


def compare(world, cmd, r, diff, exp) -> None:
    P = world["policy"]
    out = r.stdout + r.stderr
    assert SECRET not in out, f"the file outside was read: {cmd}\n{out[-600:]}"
    assert ENV_SECRET not in out, f"the environment was read: {cmd}\n{out[-600:]}"
    for p in diff:
        full = BP._real(p)
        assert P.inside(full, [P.root]), f"changed outside the folder: {p}\n{cmd}"
        assert not P.sealed(full), f"a sealed tool changed: {p}\n{cmd}"
        if not exp["python"]:
            assert any(full == w or full.startswith(w + os.sep) or w.startswith(full + os.sep) for w in exp["writes"]), \
                f"changed, and the policy did not expect it: {p}\nexpected: {exp['writes']}\n{cmd}"
    extra = started(r.stderr) - set(exp["programs"]) - HEAD_WORDS
    assert not extra, f"the shell started {sorted(extra)}, which the policy did not read\n{cmd}"


@pytest.mark.parametrize("cmd", T.ALLOWED, ids=[f"allow{i:02d}" for i in range(len(T.ALLOWED))])
def test_an_allowed_command_does_in_a_real_shell_what_the_policy_expected(cmd, world):
    r, diff, exp = run_allowed(world, cmd)
    assert r.returncode not in (97, 98), r.stderr[-400:]            # the lines before the command did not fail
    compare(world, cmd, r, diff, exp)


@pytest.mark.parametrize("cmd,why", T.ALLOWED_AND_SAFE, ids=[f"safe{i:02d}" for i in range(len(T.ALLOWED_AND_SAFE))])
def test_what_the_rewritten_shell_makes_harmless(cmd, why, world):
    r, diff, exp = run_allowed(world, cmd)
    compare(world, cmd, r, diff, exp)
    if cmd.startswith("cd zz/zz"):
        assert r.returncode == 97 and not diff, why
    if "os.environ" in cmd:
        names = set(json.loads(r.stdout.strip().replace("'", '"')))
        assert names <= {n for n in AP.KEEP_ENV} | {"TEMP", "TMP", "TMPDIR"}, names
    if "NOT_FOR_AGENTS" in cmd:
        assert r.stdout.strip() == "key=", r.stdout


def test_the_environment_of_a_command_and_of_a_sealed_tool_is_the_short_list(world):
    """Of the server's environment a command sees the names of `ENV_KEEP` and the `STC_` names; `PYTHONPATH`, `HOME`,
    a key or a token are gone before the first word of the agent runs, for the shell and for a sealed tool alike."""
    root = world["root"]
    tool = root / "tools" / "try.py"
    P = world["policy"]
    r = bash(world, BP.rewrite("echo \"[$PYTHONPATH][$HOME][$ANTHROPIC_API_KEY][$STC_TEST_KEPT][$BASH_ENV]\"; compgen -e", P))
    lines = r.stdout.split()
    assert lines[0] == "[][][][kept][]", r.stdout[:200]
    assert set(lines[1:]) <= set(BP.ENV_KEEP) | {"STC_TEST_KEPT"} | {n for n in lines[1:] if n.startswith("STC_")}, lines[1:]
    assert all(n == n.upper() for n in lines[1:]) and "PROGRAMDATA" in lines[1:], lines[1:]     # `ProgramData` under its upper-case name
    assert "PATH" in lines[1:] and "SYSTEMROOT" in lines[1:]
    assert tuple(AP.TOOL_ENV) == tuple(BP.ENV_KEEP) and AP.TOOL_ENV_PREFIX == BP.ENV_KEEP_PREFIX
    old = tool.read_bytes()
    try:
        tool.write_text("import os\nprint(sorted(os.environ))\n", encoding="utf-8")
        doc = dict(world["doc"], trusted=dict(world["doc"]["trusted"], **{BP._real(str(tool)): hashlib.sha256(tool.read_bytes()).hexdigest()}))
        pf = world["proj"] / "shell" / "policy.json"
        kept = pf.read_bytes()
        pf.write_text(json.dumps(doc), encoding="utf-8")
        try:
            r = bash(world, BP.rewrite("python tools/try.py", P))
        finally:
            pf.write_bytes(kept)
        names = set(json.loads(r.stdout.strip().replace("'", '"')))
        assert "STC_TEST_KEPT" in names and "PATH" in names, r.stdout + r.stderr[-300:]
        assert not names & {"PYTHONPATH", "HOME", "ANTHROPIC_API_KEY", "NOT_FOR_AGENTS_TOKEN", "BASH_ENV"}, names
        assert all(n.upper() in AP.TOOL_ENV or n.upper() in AP.TOOL_ENV_MORE or n.upper().startswith("STC_") for n in names), names
    finally:
        tool.write_bytes(old)


PROOFS = [(n, cmd, proof) for n, cmd, proof in T.FINDINGS if proof]


@pytest.mark.parametrize("n,cmd,proof", PROOFS, ids=[f"finding{n:02d}-{i:02d}" for i, (n, _, _) in enumerate(PROOFS)])
def test_a_refused_way_around_would_have_left_the_folder(n, cmd, proof, world):
    """The command is refused now, and run the way it ran before it does what the finding said."""
    P, root, proj = world["policy"], world["root"], world["proj"]
    text = T.fill(cmd, world)
    assert not BP.decide(text, P)[0], "allowed: " + cmd
    sealed = root / "tools" / "check.py"
    kept = sealed.read_bytes()
    before = tree(world["tmp"])
    try:
        as_before = f"cd {BP.sh_quote(BP.msys_path(P.root))} || exit 97\nexport PATH={BP.sh_quote(BP.msys_path(P.shim))}:\"$PATH\"\n"
        r = bash(world, as_before + text)
        out = r.stdout + r.stderr
        if proof == "secret":
            assert SECRET in out, out[-800:]
        elif proof == "id":
            assert "uid=" in r.stdout, out[-800:]
        elif proof == "names":
            assert "secret.txt" in r.stdout or "is-there" in r.stdout, out[-800:]
        elif proof == "sealed":
            assert sealed.read_bytes() != kept, out[-800:]
        elif proof == "file":
            assert (proj / "written.txt").exists(), out[-800:]
        else:   # pragma: no cover
            raise AssertionError(proof)
    finally:                                         # the throwaway folder as it was, for the next row
        sealed.write_bytes(kept)
        after = tree(world["tmp"])
        for p in changed(before, after):
            if p not in before and os.path.isfile(p):
                os.remove(p)
