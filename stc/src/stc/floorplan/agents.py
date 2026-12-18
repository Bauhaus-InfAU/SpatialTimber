"""The adapter list of design agents (`agents.json` next to this file, or another file given with `--agents`) and the
start of one agent process in its run folder.

An adapter turns {model, prompt, run folder, role} into a command line (`argv`), starts it with stdin closed, its
output into a log file, in its own process group (so a stop ends exactly this process tree), and reads cost, time and
a usage stop from the log afterwards (`output`: `claude-stream-json`, `codex-text` or `plain`).
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

DEFAULT_FILE = Path(__file__).with_name("agents.json")
STOP_RE = re.compile(r"out of credits|usage limit|insufficient_quota|quota exceeded|exceeded your current quota|purchase more credits|"
                     r"credit balance is too low", re.I)
TOKENS_RE = re.compile(r"tokens used\s*\n\s*([\d,]+)")


class AgentError(RuntimeError):
    pass


class ConfirmationNeeded(PermissionError):
    pass


def load(path=None) -> dict:
    p = Path(path) if path else DEFAULT_FILE
    doc = json.loads(p.read_text(encoding="utf-8"))
    if doc.get("format") != "floorplan-agents@1" or not isinstance(doc.get("agents"), dict):
        raise AgentError(f"{p} is not an agent list (format floorplan-agents@1)")
    return dict(doc, path=str(p))


def get(name: str, path=None) -> dict:
    doc = load(path)
    if name not in doc["agents"]:
        raise AgentError(f"agent {name!r} is not in {doc['path']} (known: {', '.join(doc['agents'])})")
    return dict(doc["agents"][name], name=name, list_file=doc["path"])


def default_model(ad: dict) -> str | None:
    m = ad.get("default_model")
    if isinstance(m, str) and m.startswith("deps.lock.json:"):
        from .. import config
        lock = json.loads((config.library_root() / "deps.lock.json").read_text(encoding="utf-8"))
        node = lock
        for k in m.split(":", 1)[1].split("."):
            node = node.get(k) if isinstance(node, dict) else None
        return node
    return m


def require_confirmation(ad: dict, confirmed: bool) -> None:
    if ad.get("needs_confirmation") and not confirmed:
        raise ConfirmationNeeded(f"agent {ad['name']!r} needs an explicit confirmation for every run (credits are limited and shared, "
                                 "DP11): pass --confirm")


def resolve_exe(ad: dict) -> list[str]:
    """The executable as an argv prefix. A `command` adapter's executable may be empty (argv starts with {python});
    an npm shim (`.cmd`) is replaced by `node <script>` when the adapter names its node script."""
    exe = ad.get("executable")
    if not exe:
        return []
    found = shutil.which(exe)
    if found is None:
        raise AgentError(f"the executable {exe!r} of agent {ad['name']!r} is not on PATH")
    if found.lower().endswith((".cmd", ".bat")) and ad.get("node_script"):
        script = Path(found).parent / "node_modules" / ad["node_script"]
        node = shutil.which("node")
        if script.is_file() and node:
            return [node, str(script)]
    return [found]


def check_effort(ad: dict, effort: str | None) -> None:
    """H198: an effort the adapter can pass (`effort_argv`) and, where it lists them, one of its `efforts`."""
    if effort is None:
        return
    if not ad.get("effort_argv"):
        raise AgentError(f"agent {ad['name']!r} has no effort setting (no effort_argv in {ad.get('list_file')})")
    if ad.get("efforts") and effort not in ad["efforts"]:
        raise AgentError(f"effort {effort!r} is not one agent {ad['name']!r} accepts ({', '.join(ad['efforts'])})")


def with_effort(ad: dict, out: list[str], effort: str | None, model_at: int | None) -> list[str]:
    """`out` with the thinking effort `effort` (H198): the adapter's `effort_argv` ({effort} filled in) replaces a fixed
    setting of the same flag in its argv (the rounds' list carries `--effort medium`), at its place, else it follows
    the model's argument. None leaves `out` as it is (the adapter's own setting or the agent's default)."""
    if effort is None:
        return out
    check_effort(ad, effort)
    tmpl = [a.replace("{effort}", effort) for a in ad["effort_argv"]]
    flag = ad["effort_argv"][0]
    prefix = ad["effort_argv"][1].split("{effort}")[0] if len(ad["effort_argv"]) > 1 else None
    res, at, i = [], None, 0
    while i < len(out):
        if prefix is not None and out[i] == flag and i + 1 < len(out) and out[i + 1].startswith(prefix):
            at = len(res) if at is None else at
            i += 2
            continue
        res.append(out[i])
        i += 1
    if at is None:
        at = (model_at + 1) if model_at is not None else len(res)
    return res[:at] + tmpl + res[at:]


def argv(ad: dict, *, model: str | None, prompt: str, prompt_file, run_dir, last_message, role: str,
         effort: str | None = None) -> list[str]:
    exe = resolve_exe(ad)
    sub = {"{model}": model or "", "{prompt}": prompt, "{prompt_file}": str(prompt_file), "{run_dir}": str(Path(run_dir).resolve()),
           "{last_message}": str(last_message), "{role}": role, "{python}": sys.executable}
    out = []
    model_at = None
    for a in ad["argv"]:
        if a == "{exe}":
            out += exe
        elif a == "{allowed_tools}":
            out += list(ad.get("allowed_tools") or [])
        else:
            if "{model}" in a and model_at is None:
                model_at = len(out)
            for k, v in sub.items():
                a = a.replace(k, v)
            out.append(a)
    if "{model}" in ad["argv"] and not model:
        raise AgentError(f"agent {ad['name']!r} needs a model")
    out = with_effort(ad, out, effort, model_at)
    sf = ad.get("settings_file")         # a settings file of the run folder (H193: the permissions of a design run)
    if sf and (Path(run_dir) / sf).is_file():
        out += ["--settings", str((Path(run_dir) / sf).resolve())]
    return out


def start(cmd: list[str], run_dir, log_path, env: dict | None = None) -> tuple[subprocess.Popen, object]:
    """Start `cmd` in `run_dir`, stdin closed, stdout and stderr into `log_path`, in its own process group, no window.
    `env`: the environment the agent gets (default: this process's; a caller that starts agents for other people
    gives a short list of names, since every tool the agent starts inherits it)."""
    Path(log_path).parent.mkdir(parents=True, exist_ok=True)
    fh = open(log_path, "w", encoding="utf-8", errors="replace")
    flags = 0
    kw = {}
    if os.name == "nt":
        flags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | getattr(subprocess, "CREATE_NO_WINDOW", 0)
    else:
        kw["start_new_session"] = True
    env = dict(os.environ if env is None else env, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
    p = subprocess.Popen(cmd, cwd=str(run_dir), stdin=subprocess.DEVNULL, stdout=fh, stderr=subprocess.STDOUT, creationflags=flags, env=env, **kw)
    return p, fh


def read_output(ad: dict, log_path, last_message=None) -> dict:
    """{cost_usd, duration_s, tokens, turns, stop, error, final} from an agent's log (None where the agent does not say)."""
    text = Path(log_path).read_text(encoding="utf-8", errors="replace") if Path(log_path).is_file() else ""
    out = {"cost_usd": None, "duration_s": None, "tokens": None, "turns": None, "stop": False, "error": None, "final": None}
    kind = ad.get("output", "plain")
    if kind == "claude-stream-json":
        res = None
        for line in text.splitlines():
            line = line.strip()
            if not line.startswith("{"):
                continue
            try:
                ev = json.loads(line)
            except json.JSONDecodeError:
                continue
            if ev.get("type") == "result":
                res = ev
        if res is not None:
            out["cost_usd"] = res.get("total_cost_usd")
            out["duration_s"] = round(res["duration_ms"] / 1000, 1) if isinstance(res.get("duration_ms"), (int, float)) else None
            out["turns"] = res.get("num_turns")
            u = res.get("usage") or {}
            toks = [u.get(k) for k in ("input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")]
            out["tokens"] = sum(t for t in toks if isinstance(t, int)) or None
            out["final"] = (res.get("result") or "")[-2000:] if isinstance(res.get("result"), str) else None
            if res.get("is_error") or res.get("subtype") not in (None, "success"):
                out["error"] = f"{res.get('subtype')}: {(res.get('result') or '')[:300] if isinstance(res.get('result'), str) else ''}"
        else:
            out["error"] = "no result event in the agent's output"
        out["stop"] = bool(out["error"] and STOP_RE.search(out["error"]))
    elif kind == "codex-text":
        m = TOKENS_RE.findall(text)
        out["tokens"] = int(m[-1].replace(",", "")) if m else None
        out["stop"] = bool(STOP_RE.search(text))
        if last_message and Path(last_message).is_file():
            out["final"] = Path(last_message).read_text(encoding="utf-8", errors="replace")[-2000:]
    else:
        out["stop"] = bool(STOP_RE.search(text))
        # a plain agent may print one JSON line {"cost_usd": .., "duration_s": .., "tokens": ..} as its last line
        for line in reversed(text.splitlines()):
            if line.strip().startswith("{"):
                try:
                    ev = json.loads(line)
                    for k in ("cost_usd", "duration_s", "tokens", "turns"):
                        if k in ev:
                            out[k] = ev[k]
                except json.JSONDecodeError:
                    pass
                break
    if out["stop"] and not out["error"]:
        out["error"] = "the agent reported a usage or credit limit"
    return out
