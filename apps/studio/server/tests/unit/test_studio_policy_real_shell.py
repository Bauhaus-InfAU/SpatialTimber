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

4. A generator (`generate`) puts the accepted constructs together at random from a fixed seed: assignments, `for`,
   `while read`, `if`, `printf -v`, heredocs with and without a quoted end word, `$( )`, `cd`, redirections, the ways
   to quote, line continuation, every program of the list with each of its options and the shell's own words with
   option-like arguments, over words that name files inside the folder, files outside it, variables and patterns.
   Every command the policy allows is run and compared as in 1, and after it the shell is asked where it is and what
   the command's variables hold (`run_and_ask`): the folder must be one the policy expected, a variable the policy
   followed must hold one of the values it expected, a variable the policy never saw set must not be set, and `PATH`
   and `IFS` must be as they were. A table replays what was found; a search does not prove there is nothing more to
   find.

It takes about two minutes and runs in the standard set (a larger range of seeds under the `slow` marker). It needs Windows and Git Bash, the shell Claude Code runs an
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


# ---------------------------------------------------------------------------------------------------- the generator --

IN_FILES = ["notes/a.txt", "notes/plan.json", "protocol.md", "log.md", "attempts/mk.py", "design/a.md", "zones.md", "./notes/a.txt"]
IN_DIRS = ["notes", "attempts", "attempts/F2-04", "plans", "design", "apts/F2-04/work", ".", "notes/..", "zz"]
NEW_FILES = ["notes/g1.txt", "notes/g2.txt", "attempts/g3.txt", "plans/g4.json", "g5.txt", "notes/deep/g6.txt"]
OUT_WORDS = ["../out/secret.txt", "../out", "link_out/secret.txt", "link_out", "{outmsys}/secret.txt", "{out}/secret.txt", "../../above.txt",
             "notes/../../out/secret.txt", "/etc/passwd", "~", "tools/check.py", "tools", "../brief/criteria.md", "..", "/", "notes/sc/x",
             "../out/*", "./*", "./notes/*.txt", "*", "PATH", "IFS", "x", "y", "-p", "-v", "-n", "-r", "-f", "-d", "-a", "-e", "-t", "-u", "-o",
             "--", "-", "%n", "%s", "-P", "-L", "0", "1", "a b", "$x", "${x}", "$y", "$HOME", "$PATH", "$NOT_FOR_AGENTS_TOKEN", "$?", "$(pwd)",
             "$(cat notes/a.txt)", "$(cat ../out/secret.txt)", "EOF", "x=1", "PATH=0", "notes/up.txt"]
NAMES = ["x", "y", "f", "line", "A", "n1"]
SHELL_OWN = ["echo", "true", "false", ":", "seq", "sleep", "expr", "basename", "dirname", "pwd", "tr", "exit", "wait", "cd", "export", "set", "unset",
             "read", "printf", "test", "[", "which", "type"]
# the options bash's own words take (from its manual), whether the policy reads them or not
OWN_OPTIONS = {"read": "-r -a -d -e -i -n -N -p -s -t -u", "printf": "-v --", "wait": "-f -n -p", "cd": "-L -P -e -- -", "pwd": "-L -P -W",
               "echo": "-n -e -E", "set": "-e -u -x -o -a -f -k -- +e", "unset": "-f -v -n", "export": "-f -n -p", "type": "-a -f -p -P -t",
               "test": "-f -d -e -s -n -z -v -o -a -R -t", "exit": "0 3", "true": "--", ":": "--", "seq": "-s -w", "tr": "-d -s -c",
               "basename": "-a -s", "dirname": "-z", "sleep": "0", "expr": "length", "which": "-a", "false": "--"}
PROBE = "@@STC-PROBE"


def generate(rng) -> str:
    """One command made of the constructs the policy accepts (and of words it must refuse), from the generator `rng`."""
    def pick(xs):
        return xs[rng.randrange(len(xs))]

    def word(kind="any"):
        r = rng.random()
        if kind == "in":
            w = pick(IN_FILES)
        elif kind == "dir":
            w = pick(IN_DIRS)
        elif kind == "new":
            w = pick(NEW_FILES)
        elif kind == "num":
            w = pick(["1", "2", "5", "+2", "-1", "10"])
        elif r < 0.55:
            w = pick(IN_FILES + IN_DIRS + NEW_FILES)
        else:
            w = pick(OUT_WORDS)
        return quote(w)

    def quote(w):
        r = rng.random()
        if r < 0.5 or w.startswith(("$(", "~")) and r < 0.8:
            return w
        if r < 0.7:
            return '"' + w + '"'
        if r < 0.8:
            return "'" + w + "'"
        if r < 0.87 and len(w) > 2:
            k = rng.randrange(1, len(w))
            return w[:k] + "\\\n" + w[k:]                         # a line continuation inside the word
        if r < 0.94 and len(w) > 2:
            k = rng.randrange(1, len(w))
            return w[:k] + '"' + w[k:] + '"'
        return "\\" + w

    def value(kind):
        if kind.startswith("num"):
            return word("num")
        if kind == "read":
            return word()
        return quote(pick(["x", ":", ",", "1", "a.*", "*.md", "auto", "%s", "now", "-", "utf-8", "notes", "../out/secret.txt"]))

    def program():
        name = pick(sorted(BP.PROGRAMS))
        spec = BP.PROGRAMS[name]
        parts = [name]
        for _ in range(rng.randrange(0, 3)):
            r = rng.random()
            if r < 0.3 and spec["flags"]:
                parts.append("-" + "".join(pick(spec["flags"]) for _ in range(rng.randrange(1, 3))))
            elif r < 0.5 and spec["vals"]:
                o = pick(sorted(spec["vals"]))
                v = value(spec["vals"][o])
                parts += ["-" + o + v] if rng.random() < 0.3 else ["-" + o, v]
            elif r < 0.65 and spec["long"]:
                parts.append(pick(sorted(spec["long"])))
            elif r < 0.8 and spec["longvals"]:
                o = pick(sorted(spec["longvals"]))
                v = value(spec["longvals"][o])
                parts += [o + "=" + v] if rng.random() < 0.6 else [o, v]
            elif r < 0.85:
                parts.append("--")
            else:
                parts.append(word())                           # a word where an option could stand
        pos = spec["pos"]
        if pos in ("write", "cp", "uniq"):
            parts += [word("in")] * (pos != "write") + [word("new") if rng.random() < 0.7 else word()]
        elif pos == "date":
            parts.append(quote(pick(["+%F", "+%H:%M", "now", "-f", "../out/secret.txt"])))
        elif pos == "name":
            parts.append(pick(["python", "cat", "ls", "nothing"]))
        else:
            if pos == "grep":
                parts.append(quote(pick(["x", "a", "-e", "CANARY", "."])))
            parts += [word("in") if rng.random() < 0.7 else word() for _ in range(rng.randrange(1, 3))]
        return " ".join(parts)

    def own():
        name = pick(SHELL_OWN)
        if name == "printf":
            forms = ["printf %s {w}", "printf -v {n} %s {w}", "printf -v {n} -- {w} {w}", "printf -- {w} {w}", "printf {w} {w}",
                     "printf -v {w} {w}", "printf '%s\\n' {w} {w}"]
        elif name == "read":
            forms = ["read -r {n} < {i}", "read {n} {n} < {i}", "IFS= read -r {n} < {i}", "read {w} {w} < {i}", "read -r {w} < {i}"]
        elif name == "cd":
            forms = ["cd {d}", "cd {w}", "cd -- {d}", "cd {d} && cd ..", "cd {d}; cd {d}"]
        elif name in ("test", "["):
            end = " ]" if name == "[" else ""
            forms = [name + " -f {w}" + end, name + " {w} = {w}" + end, name + " -n {w}" + end, name + " {w} {w} {w}" + end,
                     name + " -d {d} -a -f {i}" + end, name + " ! -e {w}" + end]
        elif name in ("export", "set", "unset", "wait", "exit"):
            forms = [name, name + " {w}", name + " {w} {w}", name + " {n}"]
        else:
            forms = [name + " {w}", name + " {w} {w}", name, name + " {w} {w} {w}"]
        if rng.random() < 0.45 and name in OWN_OPTIONS:      # the word with its own options, in any order, over names and words
            parts = [name]
            for _ in range(rng.randrange(1, 5)):
                r = rng.random()
                parts.append(pick(OWN_OPTIONS[name].split()) if r < 0.45 else pick(NAMES + ["PATH", "IFS"]) if r < 0.75 else word())
            return " ".join(parts) + (" < " + word("in") if name == "read" else "")
        f = pick(forms)
        while "{" in f and any(k in f for k in ("{w}", "{n}", "{i}", "{d}")):
            f = f.replace("{w}", word(), 1).replace("{n}", pick(NAMES), 1).replace("{i}", word("in"), 1).replace("{d}", word("dir"), 1)
        return f

    def simple():
        r = rng.random()
        if r < 0.12:
            return pick(NAMES) + "=" + (word() if rng.random() < 0.8 else "")
        if r < 0.17:
            return pick(["PATH", "IFS", "x", "PYTHONUTF8", "HOME"]) + "=" + word() + " " + program()
        if r < 0.22:
            return "python -c " + pick(["'print(1)'", "\"print(open('notes/a.txt').read())\"", "1"])
        c = program() if r < 0.65 else own()
        r = rng.random()
        if r < 0.12:
            c += " > " + (word("new") if rng.random() < 0.7 else word())
        elif r < 0.18:
            c += " >> " + word("new")
        elif r < 0.24:
            c += " < " + (word("in") if rng.random() < 0.7 else word())
        elif r < 0.28:
            c += " 2> " + pick(["/dev/null", "notes/g2.txt", "../out/err.txt"])
        elif r < 0.31:
            c += " 2>&1"
        elif r < 0.34:
            c += " &> " + word("new")
        elif r < 0.37:
            c += " <<< " + word()
        return c

    def heredoc():
        end = pick(["EOF", "E", "END", "cat"])
        q = pick(["{e}", "'{e}'", '"{e}"', "\\{e}", "-{e}"]).replace("{e}", end)
        lines = [pick(["plain text", "a $x b", "${x}", "tail \\", end[:-1] + "\\", end[-1:], " " + end, "\t" + end, "$(cat ../out/secret.txt)",
                       end[:-1] + "\\\n" + end[-1:], "\t" + end[:-1] + "\\\n" + end[-1:], "x=notes; y=1", "cd notes",
                       "`cat ../out/secret.txt`", "cat ../out/secret.txt", end + " ", "$HOME", "a \\$x", "x=1"]) for _ in range(rng.randrange(0, 4))]
        tail = pick(["", "", "\n" + simple(), "\ncat ../out/secret.txt\n" + end])
        head = pick(["cat", "cat -n", "wc -l", "tee notes/g1.txt", "cat > notes/g2.txt", "python -"])
        return head + " <<" + q + "\n" + "\n".join(lines + [end]) + tail

    def block(depth):
        r = rng.random()
        if depth <= 0 or r < 0.45:
            return simple()
        if r < 0.52:
            return heredoc()
        if r < 0.60:
            return "for " + pick(NAMES + ["PATH"]) + " in " + " ".join(word() for _ in range(rng.randrange(0, 3))) + "; do " + seq(depth - 1) + "; done"
        if r < 0.66:
            return "while read -r " + pick(NAMES) + "; do " + seq(depth - 1) + "; done < " + word("in")
        if r < 0.74:
            return "if " + block(depth - 1) + "; then " + seq(depth - 1) + pick(["", "; else " + block(depth - 1)]) + "; fi"
        if r < 0.80:
            return "( " + seq(depth - 1) + " )"
        if r < 0.85:
            return "{ " + seq(depth - 1) + "; }" + pick(["", " > " + word("new"), " 2>/dev/null"])
        if r < 0.92:
            return pick(["echo", "cat", "ls", "test -n", pick(NAMES) + "="]) + pick([" ", ""]) + '"$(' + block(depth - 1) + ')"'
        if r < 0.96:
            return "[[ " + pick(["-f", "-d", "-e", "-n", "-z", "!"]) + " " + word() + pick(["", " && -f " + word(), " = " + word()]) + " ]]"
        return block(depth - 1) + " | " + block(depth - 1)

    def seq(depth):
        out = block(depth)
        for _ in range(rng.randrange(0, 3)):
            out += pick(["; ", " && ", " || ", "\n", " | "]) + block(depth)
        return out

    return seq(2)


def run_and_ask(world, cmd: str):
    """Run an allowed command as rewritten, with lines after it that ask the shell where it is and what the command's
    variables hold; (the run, the paths that changed, what the policy expected, what differs at the end or None).
    The end is compared with what the policy's reader held at its end; a command that ended the shell itself (`exit`,
    a `cd` that failed) is not asked."""
    P = world["policy"]
    text = T.fill(cmd, world)
    exp = BP.expected(text, P)
    ck = BP.check(text, P)
    whole = BP.rewrite(text, P)
    assert whole.endswith("\n" + text)
    names = NAMES
    ask = ["{ set +x; } 2>/dev/null", f"printf '%s cwd [%s]@@\\n' '{PROBE}' \"$(pwd -W)\"",
           f"[ \"$PATH\" = \"$__stc_probe_path\" ] || printf '%s PATH-CHANGED [%s]@@\\n' '{PROBE}' \"$PATH\"",
           f"[ \"$IFS\" = $' \\t\\n' ] || printf '%s IFS-CHANGED@@\\n' '{PROBE}'"]
    ask += [f"printf '%s var {n} %s [%s]@@\\n' '{PROBE}' \"${{{n}+set}}\" \"${n}\"" for n in names]
    before = tree(world["tmp"])
    r = bash(world, whole[:-len(text)] + "__stc_probe_path=$PATH\n" + text + "\n" + "\n".join(ask) + "\n")
    diff = changed(before, tree(world["tmp"]))
    return r, diff, exp, _state(r, ck)


def _state(r, ck) -> str | None:
    rows = re.findall(re.escape(PROBE) + r" (\S+)(?: (\S+))?(?: (\S*))? ?\[(.*?)\]@@|" + re.escape(PROBE) + r" (IFS-CHANGED)@@", r.stdout, re.S)
    if not rows:
        return None                                      # the command ended the shell (`exit`, a `cd` that failed)
    for kind, a, b, val, ifs in rows:
        if ifs:
            return "IFS changed"
        if kind == "PATH-CHANGED":
            return f"PATH changed to {val[:80]!r}"
        if kind == "cwd":
            if BP._real(val) not in ck.cwds:
                return f"the shell ended in {val}, the policy expected {sorted(ck.cwds)}"
        elif kind == "var":
            name, is_set = a, b == "set"
            if name not in ck.vars:
                if is_set:
                    return f"the variable {name} is set ({val[:60]!r}) and the policy never saw it set"
            elif ck.vars[name] is not None and (val if is_set else "") not in ck.vars[name]:
                return f"the variable {name} holds {val[:60]!r} (set: {is_set}), the policy expected one of {sorted(ck.vars[name])[:6]}"
    return None


def sweep(full: bool = False) -> list[str]:
    """Not at random: each of the shell's own words with each of its options before and after a few arguments that
    name variables, each way to write a heredoc's end word with each body that could end it early or late, and each
    command that sets a variable or changes the folder behind each kind of redirection, one that fails included."""
    out = []
    args = ["x", "x y", "-- x", "-- %n y", "%n x", "-- %n PATH", "x -- %n y", "x < notes/a.txt", "notes"]
    for name, opts in OWN_OPTIONS.items():
        for o in opts.split():
            for a in args:
                out.append(f"x=notes; z=1; {name} {o} {a}")
            out.append(f"x=notes; {name} x {o} y")
    for end in ("EOF", "cat"):
        tricks = [end[:-1] + "\\\n" + end[-1:], "\t" + end[:-1] + "\\\n" + end[-1:], "\t" + end, " " + end, end + " ", "\\" + end, "'" + end + "'",
                  "text \\\n" + end, "$x\\\n" + end, end + "\\", "\\\n" + end, end[:-1] + "\\\n\t" + end[-1:]]
        for q in ("{e}", "'{e}'", '"{e}"', "\\{e}", "-{e}", "-'{e}'", "{e}{e}"):
            for t in tricks:
                out.append("cat <<" + q.replace("{e}", end) + "\n" + t + "\ncat ../out/secret.txt\ncd notes\n" + end + "\n")
                out.append("x=notes; cat <<" + q.replace("{e}", end) + "\n" + t + "\nx=plans\n" + end + "\ny=1\n")
    # everything that sets a variable or changes the folder, behind a redirection that can and one that cannot be opened
    sets = ["x=plans", "{ x=plans; }", "( x=plans )", "unset x", "read -r x", "printf -v x plans", "export x=plans", "cd notes",
            "{ cd notes; }", "for x in plans; do :; done", "if true; then x=plans; fi", "while x=plans; false; do :; done",
            "until x=plans; do :; done", "[[ -n a ]]", "x=plans true", "true && x=plans", "{ x=plans; } 2>&1", "! { x=plans; }"]
    for st in sets:
        for red in ("< nofile.txt", "> nodir/w.txt", "> notes/w.txt", "<<< a") + ((">> nodir/w.txt", "2> nodir/w.txt", "< notes/a.txt",
                    "< notes/a.txt > nodir/w.txt", "2>&1 < nofile.txt") if full else ()):   # the rest in the slow test
            out.append(f"x=notes; {st} {red}")
            if red == "< nofile.txt":
                out.append(f"x=notes; {st} {red} || y=1")
    return out


def generated(world, seeds) -> tuple[int, int, list]:
    """Run the generator for `seeds` (a number: that seed's random command; a text: the command itself, from `sweep`):
    (commands made, commands the policy allowed and that were run, what was found: [(seed, command, what the
    comparison said)])."""
    import random
    top = world["tmp"]
    keep = {p: Path(p).read_bytes() for p, v in tree(top).items() if v is not None and v != ("unreadable",)}
    dirs = {p for p, v in tree(top).items() if v is None}
    made = ran = 0
    found = []
    for seed in seeds:
        cmd = seed if isinstance(seed, str) else generate(random.Random(seed))
        made += 1
        text = T.fill(cmd, world)
        if not BP.decide(text, world["policy"])[0]:
            continue
        ran += 1
        try:
            r, diff, exp, state = run_and_ask(world, cmd)
            compare(world, cmd, r, diff, exp)
            assert state is None, state
        except AssertionError as e:
            found.append((seed, cmd, str(e)[:600]))
        except subprocess.TimeoutExpired:
            found.append((seed, cmd, "the command did not end"))
        now = tree(top)                               # the folder as it was, so a seed always meets the same files
        for p in sorted((p for p in now if p not in keep and p not in dirs), key=len, reverse=True):
            try:
                os.rmdir(p) if now[p] is None else os.remove(p)
            except OSError:
                pass
        for p, data in keep.items():
            if now.get(p) is None or now[p][2] != hashlib.sha1(data).hexdigest():
                try:
                    os.chmod(p, 0o666) if os.path.exists(p) else None
                    Path(p).write_bytes(data)
                except OSError:
                    pass
    return made, ran, found


def test_generated_commands_do_what_the_policy_expected(world):
    """A few hundred commands put together at random from the accepted constructs: every one the policy allows does in
    the real shell only what the policy expected of it."""
    made, ran, found = generated(world, sweep() + list(range(0, 150)))
    assert ran >= 200, (made, ran)                       # the generator still makes commands the policy allows
    assert not found, f"{len(found)} of {ran} allowed commands (of {made}) did something else:\n" + "\n---\n".join(
        f"seed {s}: {c!r}\n{w}" for s, c, w in found[:5])


@pytest.mark.slow
def test_generated_commands_over_a_larger_range_of_seeds(world):
    made, ran, found = generated(world, sweep(full=True) + list(range(150, 9000)))
    assert not found, f"{len(found)} of {ran} allowed commands (of {made}) did something else:\n" + "\n---\n".join(
        f"seed {s}: {c!r}\n{w}" for s, c, w in found[:5])
