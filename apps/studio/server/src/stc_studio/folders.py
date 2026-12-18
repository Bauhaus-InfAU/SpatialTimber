"""The projects folder and the check of a project folder: `projects_root` and `check_folder`, taken verbatim from the
old studio's `stc.serve.studio` (rebuild R1; the rest of that module stayed behind with the old studio)."""
from __future__ import annotations

import os
import re
from pathlib import Path
from stc import config


def projects_root() -> Path:
    env = os.environ.get("STC_STUDIO_PROJECTS")
    if not env and os.environ.get("PYTEST_CURRENT_TEST"):   # H108: tests/conftest.py gives every test a temporary one
        raise RuntimeError("refused: a test never uses the default projects folder (the architect's projects beside the library root); "
                           "give it a temporary one with monkeypatch.setenv(\"STC_STUDIO_PROJECTS\", ...)")
    return Path(env) if env else config.library_root().parent / "STC_studio_projects"


def check_folder(folder) -> Path:
    """The resolved project folder; ValueError when it is not absolute or lies inside the repository."""
    if not folder or not str(folder).strip():
        raise ValueError("no project folder given")
    p = Path(str(folder).strip())
    if not p.is_absolute():
        p = projects_root() / p
    p = p.resolve()
    root = config.repository_root_of(p)
    if root is not None:
        raise ValueError(f"{shown_folder(p)} lies inside the repository {Path(root).name}; a project folder must be outside it")
    return p


def shown_folder(folder) -> str:
    """A project folder (or a folder in one) as a sentence for the page names it: from the projects folder on, led by
    that folder's own name ("projects\\my project"); elsewhere its last name only. Never the machine's full path, which
    carries a user name (the page follows the same rule: web/src/studio/folderShown.ts)."""
    p = Path(str(folder))
    try:
        root = projects_root()
        rel = p.resolve().relative_to(root.resolve())
    except (ValueError, OSError, RuntimeError):
        return p.name or str(p)
    return str(Path(root.name) / rel) if rel.parts else root.name


# ------------------------------------------------------------------------------ a path inside an error's words --
# An error the code did not word itself (an OSError, a library's message) names a file by its full path, and the
# page shows the error. What goes to the page names the file by its last name only: the same rule as `shown_folder`
# for a folder outside the projects folder. The full text is for the server's log (`app.call_route`).

# where a path starts: a drive ("C:\", "c:/"), a share ("\\server\share\") or a root folder of a POSIX system
_NAME = r"""[^\\/\s"'<>|*?:,;()\[\]{}]"""
_DIRS = rf"(?:{_NAME}+(?: {_NAME}+)*[\\/]+)*"
_POSIX_ROOTS = ("home", "Users", "usr", "var", "tmp", "etc", "opt", "mnt", "srv", "root", "private", "Volumes", "media",
                "data", "run", "proc", "dev", "lib", "bin", "app", "workspace")
_START = (r"(?:(?<![A-Za-z0-9])[A-Za-z]:[\\/]+"
          r"|(?<![\\/\w.:-])[\\/]{2,}" + _NAME + r"+[\\/]+"
          r"|(?<![\\/\w.:~-])/(?:" + "|".join(_POSIX_ROOTS) + r")/+)")
# a path between quotes may hold spaces anywhere: all of it up to the closing quote
_QUOTED = re.compile(r"""(?P<q>["'])(?P<path>""" + _START + r"""(?:(?!(?P=q)).)*)(?P=q)""")
# without quotes: its folders (a folder's name may hold single spaces, it ends at a separator), then one last name
_BARE = re.compile(r"(?P<path>" + _START + _DIRS + _NAME + r"*)")


def _last_name(path: str) -> str:
    parts = [x for x in re.split(r"[\\/]+", path) if x]
    if len(parts) <= 1:
        return path                      # a drive or a root alone names no user and no folder
    return parts[-1]


def page_text(text) -> str:
    """`text` as it may go to the page: every absolute path in it (Windows or POSIX, with or without quotes, with
    single or doubled backslashes as a `repr` writes them) cut to its last name. Other words are untouched."""
    s = str(text)
    s = _QUOTED.sub(lambda m: m.group("q") + _last_name(m.group("path")) + m.group("q"), s)

    def bare(m):
        path = m.group("path")
        body = path.rstrip(".")          # a full stop after the path ends the sentence, not the name
        return _last_name(body) + path[len(body):]
    return _BARE.sub(bare, s)


def page_safe(value):
    """A payload of an error with `page_text` applied to every string in it (lists and dicts walked)."""
    if isinstance(value, str):
        return page_text(value)
    if isinstance(value, dict):
        return {k: page_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [page_safe(v) for v in value]
    return value
