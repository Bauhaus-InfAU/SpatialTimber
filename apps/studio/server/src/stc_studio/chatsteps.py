"""What the studio agent does while a chat turn runs, as names of steps out of a closed list (2026-12-27).

The page shows the steps under "working" in plain words (`CHAT.steps` in the page's texts/chat.ts, English and German).
Only the names leave the server: never a command, a path or a search query. What has no name of its own is `other`,
which the page says as "working on your request".
"""
from __future__ import annotations

import re

STEPS = ("document", "picture", "rules", "changes", "comply", "archive", "task", "options", "answer", "archive_card", "research",
         "settings", "settings_set", "windows", "view", "log", "log_write", "criteria", "brief", "brief_write", "project",
         "files", "web", "web_page", "other")
OTHER = "other"
VERBS = {"change": "changes", "comply": "comply", "similar": "archive", "reuse": "archive", "propose": "task", "options": "options",
         "answer": "answer", "archive-add": "archive_card", "archive-fix": "archive_card", "research-save": "research",
         "settings": "settings", "set": "settings_set", "windows": "windows", "ui": "view"}
DESK_RE = re.compile(r"python[0-9.]*(?:\.exe)?\s+\S*studio\.py\s+([a-z][a-z-]*)(?:\s+([^\s<>]+))?(?:\s+([^\s<>]+))?")
READ_RE = re.compile(r"^\s*(?:cat|head|tail|less|more|type|sed|grep|awk|jq|wc)\b([^<>]*)")
LOOK_RE = re.compile(r"^\s*(?:ls|dir|find|tree)\b")
QUOTED_RE = re.compile(r"'[^']*'|\"[^\"]*\"")
UPLOAD_RE = re.compile(r"^U[0-9]+$")
IMAGE_RE = re.compile(r"\.(?:png|jpe?g|webp|gif)$", re.I)
BRIEF_RE = re.compile(r"(?:^|/)brief/")


def _path(p) -> str:
    return str(p or "").replace("\\", "/")


def reading(path) -> str:
    """The step of reading one file of the project."""
    p = _path(path)
    if "/uploads/" in f"/{p}" and not re.search(r"/image\.\w+$", p):
        return "document"
    if IMAGE_RE.search(p):
        return "picture"
    if p.endswith("log.md"):
        return "log"
    if p.endswith("criteria.md"):
        return "criteria"
    if BRIEF_RE.search(p):
        return "brief"
    return "project"


def writing(path) -> str:
    p = _path(path)
    if p.endswith("log.md"):
        return "log_write"
    return "brief_write" if BRIEF_RE.search(p) else OTHER      # a file in notes/ only prepares the step that uses it


def _desk(verb: str, a: str | None, b: str | None) -> list[str]:
    if verb == "regulation":
        if b == "comply":
            return ["comply"]
        first = "document" if a and UPLOAD_RE.match(a) else "rules"
        return [first, "changes"] if b == "propose" else [first]
    return [VERBS.get(verb, OTHER)]


def command(cmd) -> list[str]:
    """The steps of one shell command: the desk tool's verbs and the files read, in their order; `other` when none is known."""
    text = QUOTED_RE.sub(lambda m: m.group(0)[1:-1] if re.fullmatch(r"[\w./\\:-]+", m.group(0)[1:-1]) else " ", str(cmd or ""))
    out: list[str] = []
    for part in re.split(r"&&|\|\||[;|\n]", re.sub(r"\d?>\s*/dev/null|2>&1", " ", text)):
        m = DESK_RE.search(part)
        if m:
            out += _desk(*m.groups())
        elif re.search(r">\s*\S*log\.md", part):
            out.append("log_write")
        elif LOOK_RE.match(part):
            out.append("files")
        elif (r := READ_RE.match(part)) and ">" not in part:
            out += [reading(x) for x in r.group(1).split() if "/" in _path(x) or x.endswith(".md")]
    return [s for s in out if s != OTHER] or [OTHER]


def of_tool(name, inp) -> list[str]:
    """The steps of one tool use of the studio agent."""
    inp = inp if isinstance(inp, dict) else {}
    path = inp.get("file_path") or inp.get("path") or inp.get("notebook_path")
    if name == "Bash":
        return command(inp.get("command"))
    if name == "Read":
        return [reading(path)]
    if name in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
        return [writing(path)]
    return [{"Glob": "files", "Grep": "files", "LS": "files", "WebSearch": "web", "WebFetch": "web_page"}.get(name, OTHER)]


def shown(steps: list[str]) -> list[str]:
    """The steps as the page lists them: `other` only while it is the latest, and none twice in a row."""
    out: list[str] = []
    for i, s in enumerate(steps):
        if (s != OTHER or i == len(steps) - 1) and (not out or out[-1] != s):
            out.append(s)
    return out
