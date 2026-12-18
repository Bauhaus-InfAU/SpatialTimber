"""The seal of an agent folder's tools: checked before every command of the agent, not only after its turn.

An agent that designs in a run folder may start the folder's tools (`python tools/<tool>.py ...`) and nothing else. The
tools are small wrappers that start the real code outside the folder, but the wrappers themselves lie inside it: an
agent that could change one would run its own program with its one allowed command. So the folder's writer

- makes the tool files read-only (`lock`),
- records the sha256 of each in a seal file OUTSIDE the agent's folder (`write`), and
- starts the agent with a hook (`hook_settings`) that runs this file before every Bash, Write and Edit call.

The hook (`main`) refuses

- any command while a sealed file differs from the seal, is gone, or a program file that is not sealed lies in `tools/`;
- a command that names the tools folder other than to start a tool (`python tools/<tool>.py`): a copy onto a tool, a
  redirection into the folder, a change of folder into it;
- a Write or Edit of a file in a tools folder of the agent's folder.

Otherwise it says nothing, and the agent's own permission rules decide as before.

This is a guard rail, not the boundary. The second refusal reads the command's text, and a shell has many ways to
write a name without spelling it; the first one catches a changed tool before the NEXT command, not inside the same
command. A hook that fails to start or runs out of time does not block. What an agent's commands may do at all is
decided by the permission rules it is started with, and beyond those by the account it runs under.

Standard library only: it is run with `-I` by the interpreter that wrote the folder.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import stat
import sys
from pathlib import Path

FORMAT = "stc-tool-seal@1"
HOOKED = "Bash|Write|Edit|MultiEdit|NotebookEdit"
TIMEOUT_S = 15
TOOL_CALL = re.compile(r"(?<![\w./\\-])python tools/[A-Za-z0-9_]+\.py(?![\w./\\-])")
NAMED = re.compile(r"(?<![A-Za-z0-9_])tools(?![A-Za-z0-9_])", re.I)
# what an agent's command does not start, whatever its other rules accept: programs that remove, move or re-mode a
# file or write one by an option or an operand (`sed` whole: a rule for its in-place option did not match the option's
# long spelling)
DENY_BASH = ["Bash(rm:*)", "Bash(mv:*)", "Bash(chmod:*)", "Bash(sed:*)", "Bash(awk:*)", "Bash(gawk:*)", "Bash(perl:*)",
             "Bash(tee:*)", "Bash(dd:*)", "Bash(install:*)", "Bash(truncate:*)", "Bash(ln:*)", "Bash(patch:*)", "Bash(git:*)"]
PROGRAM_ENDS = (".py", ".pyw", ".pyc", ".pyd", ".exe", ".bat", ".cmd", ".ps1", ".sh", ".dll", ".lnk", ".pth")


# The text a tool wrapper of an agent folder runs before it starts its tool (standard library only; `{root}` is the
# wrapper's name for the agent's folder): every argument, read as a path from the folder, lies inside the folder, links
# followed, and no argument names an option the wrapper itself sets. An argument that is no path at all (a number, a
# room type) lies inside by this reading. The shared command line the wrapper starts takes any path, for people.
ARG_GUARD = """

def _refuse_outside(root, args, own=("--run", "--archive-home", "--agents", "--project")):
    top = os.path.normcase(os.path.realpath(root))
    for a in args:
        name, eq, val = a.partition("=") if a.startswith("--") else ("", "", a)
        if len(name) > 2 and any(o.startswith(name) for o in own):
            print("REFUSED: `%s`: this tool works on this folder only; the option is set by the tool itself." % a)
            sys.exit(2)
        if a.startswith("-") and not eq:
            continue
        try:
            full = os.path.normcase(os.path.realpath(os.path.join(root, val)))
        except (OSError, ValueError):
            full = ""
        if val and full != top and not full.startswith(top + os.sep):
            print("REFUSED: `%s` names a place outside this folder; a tool reads and writes only inside it." % a)
            sys.exit(2)


_refuse_outside({root}, sys.argv[1:])
"""


def _sha(f) -> str | None:
    try:
        return hashlib.sha256(Path(f).read_bytes()).hexdigest()
    except OSError:
        return None


def _real(p) -> str:
    return os.path.normcase(os.path.realpath(os.path.abspath(str(p))))


def lock(files) -> None:
    """Make the files read-only (the agent's file tools and a plain redirection cannot write them)."""
    for f in files:
        try:
            os.chmod(f, stat.S_IREAD | stat.S_IRGRP | stat.S_IROTH)
        except OSError:
            pass


def sealed_files(root) -> list[Path]:
    """What is sealed in a run folder of the shared library: every file of `tools/` as the writer left it."""
    d = Path(root) / "tools"
    return sorted(f for f in d.glob("*") if f.is_file()) if d.is_dir() else []


def write(seal_file, root, files, also=None) -> dict:
    """Write the seal of `files` (paths inside `root`) to `seal_file`, which must lie outside `root`. `also`: a JSON
    file `{"files": {relative path: sha256}}` a trusted tool keeps outside the folder for the files it writes later."""
    root, seal_file = Path(root).resolve(), Path(seal_file).resolve()
    if _real(seal_file).startswith(_real(root) + os.sep):
        raise ValueError("the seal lies outside the agent's folder")
    doc = {"format": FORMAT, "root": str(root), "files": {Path(f).resolve().relative_to(root).as_posix(): _sha(f) for f in files},
           "also": str(Path(also).resolve()) if also else None}
    seal_file.parent.mkdir(parents=True, exist_ok=True)
    tmp = seal_file.with_name(seal_file.name + ".tmp")
    tmp.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, seal_file)
    return doc


def hook_settings(seal_file, python=None) -> dict:
    """The part of an agent's settings that runs the check before every command and every write."""
    cmd = f'"{_fwd(python or sys.executable)}" -I "{_fwd(Path(__file__).resolve())}" "{_fwd(Path(seal_file).resolve())}"'
    return {"hooks": {"PreToolUse": [{"matcher": HOOKED, "hooks": [{"type": "command", "command": cmd, "timeout": TIMEOUT_S}]}]}}


def _fwd(p) -> str:
    return str(p).replace("\\", "/")


def changed(seal: dict) -> list[str]:
    """The sealed files that are not as sealed, and the program files of `tools/` that are not sealed."""
    root = Path(seal["root"])
    out = [rel for rel, sha in sorted((seal.get("files") or {}).items()) if _sha(root / rel) != sha]
    known = set(seal.get("files") or {})
    try:
        for f in sorted((root / "tools").iterdir()):
            rel = "tools/" + f.name
            if rel not in known and (f.is_dir() or f.name.lower().endswith(PROGRAM_ENDS)) and f.name != "__pycache__":
                out.append(rel)
    except OSError:
        out.append("tools")
    return out


def in_tools(seal: dict, path: str) -> bool:
    """`path` (as a file tool names it) is a sealed file or lies in a `tools` folder of the agent's folder."""
    root = _real(seal["root"])
    full = _real(path if os.path.isabs(path) else os.path.join(seal["root"], path))
    if full != root and not full.startswith(root + os.sep):
        return False
    rel = full[len(root):].strip(os.sep).replace(os.sep, "/")
    if rel in {os.path.normcase(k) for k in (seal.get("files") or {})}:
        return True
    return "tools" in rel.split("/")[:-1] or rel == "tools"


def decide(event: dict, seal: dict) -> str | None:
    """Why the call is refused, or None (the agent's own rules decide)."""
    tool, inp = event.get("tool_name"), event.get("tool_input") or {}
    if tool in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
        p = inp.get("file_path") or inp.get("notebook_path") or ""
        if isinstance(p, str) and p and in_tools(seal, p):
            return f"Not written: `{p}`: the tools of this folder and their settings are not written."
        return None
    if tool != "Bash":
        return None
    bad = changed(seal)
    if bad:
        return ("Not run: the tools of this folder are not as they were written (" + ", ".join(bad[:4])
                + "); no command runs here any more. Finish with what you have and say so in your report.")
    cmd = inp.get("command")
    if not isinstance(cmd, str):
        return "Not run: no command."
    if NAMED.search(TOOL_CALL.sub(" ", cmd)):
        return ("Not run: a command names the tools folder only to start a tool, as `python tools/<tool>.py <arguments>`; "
                "read a file of it with the Read tool.")
    return None


def load(seal_file) -> dict:
    seal = json.loads(Path(seal_file).read_text(encoding="utf-8"))
    if not isinstance(seal, dict) or seal.get("format") != FORMAT:
        raise ValueError("not a tool seal")
    also = seal.get("also")
    if also:
        try:
            more = json.loads(Path(also).read_text(encoding="utf-8")).get("files") or {}
        except (OSError, ValueError, AttributeError):
            more = {}
        seal["files"] = dict(seal.get("files") or {}, **{k: v for k, v in more.items() if isinstance(v, str)})
    return seal


def main(argv=None) -> int:
    """The hook: the seal file as the one argument, the event as JSON on the input, a refusal on the output."""
    argv = list(sys.argv[1:] if argv is None else argv)
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        event = json.loads(sys.stdin.buffer.read().decode("utf-8", "replace") or "{}")
        why = decide(event, load(argv[0]))
    except Exception as e:   # noqa: BLE001  (a seal that cannot be read refuses)
        why = f"Not run: the seal of this folder's tools could not be checked ({type(e).__name__})."
    if why:
        sys.stdout.write(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
                                                            "permissionDecisionReason": why}}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
