"""What an agent's commands run in: the studio's command policy set up for one agent (a job's agent, its reviewer, the
chat agent).

`build` writes three things into a folder outside the agent's reach and returns the settings file Claude Code is
started with (`--settings`):

- `policy.json`: the agent's folder (`root`), what it may also read (`read`), what no command writes (`deny_write`,
  the sealed tools), the tools that run as before (`trusted`: real path -> sha256), the studio's library for `import
  stc` (`py_path`), the log of decisions (`log`);
- `bin/python`, `bin/python3`, `bin/py`: what `python` is for the agent's commands, the guarded launcher
  (`sandbox/agentpy.py`) started with the server's interpreter (the policy puts this folder first on the path);
- `settings.json`: Claude Code's hook before every Bash, Write and Edit call, `bashpolicy.py` with the policy file.

`apply` changes an agent's argument list to use it: `--settings <file>` is added and the `Bash(...)` rules are taken
out of the allowed and the refused tools, because the hook now decides every Bash call (with no hook and no rule a
Bash call is refused: `--permission-prompts none`). Everything else of the start stays: `--restricted`,
`--strict-mcp-config`, no bypass mode, the tools of the job's kind (no web for a job agent).

Used when the agent's adapter says `"bash_policy": true` (Claude Code), the studio setting `bash.policy` is on and the
agent has the Bash tool; another agent or a fake one in a test starts as before.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import sys
from pathlib import Path

from . import agentset as AGS

HOOKED = "Bash|Write|Edit|MultiEdit|NotebookEdit"
HOOK_TIMEOUT_S = 20
NAMES = ("python", "python3", "py")


def _sha(f: Path) -> str:
    return hashlib.sha256(Path(f).read_bytes()).hexdigest()


def _real(p) -> str:
    return os.path.normcase(os.path.realpath(os.path.abspath(str(p))))


def _fwd(p) -> str:
    return str(p).replace("\\", "/")


def _write(f: Path, text: str) -> None:
    data = text.encode("utf-8")
    if not f.is_file() or f.read_bytes() != data:
        f.parent.mkdir(parents=True, exist_ok=True)
        tmp = f.with_name(f.name + ".tmp")
        tmp.write_bytes(data)
        os.replace(tmp, f)


def wanted(ad: dict, tools) -> bool:
    """The policy is used for this start: the adapter takes it, the setting is on, the agent has the Bash tool."""
    names = tools.split(",") if isinstance(tools, str) else list(tools or [])
    return bool(ad.get("bash_policy")) and bool(AGS.get("bash.policy")) and "Bash" in [str(x).strip() for x in names]


def library() -> list[str]:
    """The folder that holds the package `stc` the server runs (a script of an agent may import it, read only)."""
    import stc
    return [str(Path(stc.__file__).resolve().parent.parent)]


def build(place, *, root, read=(), deny_write=(), trusted=None, log=None) -> Path:
    """Write the policy, the `python` of the agent's commands and Claude Code's settings into `place`; the settings file."""
    place, root = Path(place).resolve(), Path(root).resolve()
    here = Path(__file__).resolve().parent
    policy = {"format": "stc-studio-bash-policy@1", "root": str(root), "read": [str(Path(x).resolve()) for x in read],
              "deny_write": list(deny_write), "shim": str(place / "bin"),
              "log": str(Path(log).resolve()) if log else None,
              "trusted": {_real(k): v for k, v in (trusted or {}).items()}, "py_path": library()}
    _write(place / "policy.json", json.dumps(policy, indent=1, ensure_ascii=False) + "\n")
    launcher = ("#!/bin/sh\n# `python` for the commands of a studio agent: the guarded launcher (written by the studio; rewritten at every start)\n"
                f"exec '{_fwd(sys.executable)}' -I -X utf8 '{_fwd(here / 'sandbox' / 'agentpy.py')}' '{_fwd(place / 'policy.json')}' \"$@\"\n")
    for name in NAMES:
        _write(place / "bin" / name, launcher)
    hook = f'"{_fwd(sys.executable)}" -I "{_fwd(here / "bashpolicy.py")}" "{_fwd(place / "policy.json")}"'
    settings = {"hooks": {"PreToolUse": [{"matcher": HOOKED, "hooks": [{"type": "command", "command": hook, "timeout": HOOK_TIMEOUT_S}]}]}}
    _write(place / "settings.json", json.dumps(settings, indent=1) + "\n")
    return place / "settings.json"


def apply(cmd: list[str], settings: Path) -> list[str]:
    """The agent's arguments with the policy: no `Bash(...)` rule of its own, the settings file with the hook."""
    out = [a for a in cmd if not re.fullmatch(r"Bash\(.*\)", a or "", re.S)]
    return out + ["--settings", str(settings)]


def job_uses(job: dict) -> bool:
    """The policy decides the commands of this job's agent (its adapter takes it and the setting is on): what the job's
    `tools/README.md` says about commands follows it."""
    from stc.floorplan import agents as AG
    try:
        ad = AG.get(job["agent"]["name"], job["agent"].get("list_file"))
    except Exception:   # noqa: BLE001  (no such agent: the start says so)
        return False
    return bool(ad.get("bash_policy")) and bool(AGS.get("bash.policy"))


def tools_of(cmd: list[str]):
    """The value of `--tools` in an argument list, or None."""
    return cmd[cmd.index("--tools") + 1] if "--tools" in cmd[:-1] else None


def for_job(d, job: dict, role: str, ad: dict, tools) -> Path | None:
    """The settings file of a job's agent (`role` "agent") or its reviewer, or None when the policy is not used. The
    tools that run as before are the sealed ones with the hash recorded at confirm (`frozen/tools.json`); the
    reviewer's, written by the runner just before it starts, are taken as they are now."""
    if not wanted(ad, tools):
        return None
    d = Path(d)
    root = d / ("agent" if role == "agent" else "reviewer")
    trusted: dict = {}
    if role == "agent":
        try:
            sealed = json.loads((d / "frozen" / "tools.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            sealed = {}
        for rel, sha in (sealed.items() if isinstance(sealed, dict) else []):
            if str(rel).endswith(".py") and isinstance(sha, str):
                trusted[str(root / rel)] = sha
    else:
        for f in sorted((root / "tools").glob("*.py")) if (root / "tools").is_dir() else []:
            trusted[str(f)] = _sha(f)
    return build(d / "frozen" / f"shell-{role}", root=root, deny_write=["tools", "apts/*/tools"], trusted=trusted,
                 log=d / "logs" / f"commands-{role}.jsonl")


def seal_for_job(d, role: str, ad: dict | None = None) -> Path | None:
    """When the policy is NOT used (the fixed prefixes decide the agent's commands): the settings file with the hook
    that checks the sealed tools of the job's agent or reviewer before every command and refuses a write into a tools
    folder (`stc.floorplan.toolseal`, the seal `jobfolder.seal_tools` wrote), or None (no seal: a job without tools,
    or an agent that takes no settings file)."""
    from stc.floorplan import toolseal as TS
    d = Path(d)
    seal = d / "frozen" / f"seal-{role}.json"
    if not seal.is_file() or (ad is not None and not ad.get("bash_policy")):
        return None
    f = d / "frozen" / f"seal-{role}.settings.json"
    _write(f, json.dumps(TS.hook_settings(seal), indent=1) + "\n")
    return f


def for_chat(project, ad: dict, *, root, brief, desk) -> Path | None:
    """The settings file of the chat agent, or None: its folder is `orchestrator/`, it also reads the project's brief
    and the desk tool's folder, and the desk tool (`desk-tools/studio.py`, as the studio just wrote it) runs as before."""
    if not wanted(ad, tools_of(list(ad.get("argv") or []))):
        return None
    desk = Path(desk)
    tool = desk / "studio.py"
    place = Path(project) / "chat" / "shell"
    return build(place, root=root, read=[brief, desk], deny_write=[], trusted={str(tool): _sha(tool)} if tool.is_file() else {},
                 log=Path(project) / "chat" / "logs" / "commands.jsonl")


def refused(log) -> list[dict]:
    """The refused calls of a decisions log (`commands-<role>.jsonl`), oldest first."""
    out = []
    try:
        for line in Path(log).read_text(encoding="utf-8", errors="replace").splitlines():
            try:
                row = json.loads(line)
            except ValueError:
                continue
            if isinstance(row, dict) and row.get("allow") is False:
                out.append(row)
    except OSError:
        pass
    return out
