"""The projects folder and the check of a project folder: `projects_root` and `check_folder`, taken verbatim from the
old studio's `stc.serve.studio` (rebuild R1; the rest of that module stayed behind with the old studio)."""
from __future__ import annotations

import os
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
        raise ValueError(f"{p} lies inside the repository {root}; a project folder must be outside it")
    return p
