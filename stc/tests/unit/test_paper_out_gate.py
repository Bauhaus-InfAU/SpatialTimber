"""Rebuild R5, slice 4: the old Building Composer clone is out of the code. No tracked text file of `stc/src`, `stc/tools`
or `apps/studio/server/src` names `paper_root`, `sources_dir`, `_vendor`, `STC_PAPER_ROOT` or a path under `repos/` (the
clones beside the hub), and no code file has a default path for the Furnisher checkout (`E10_FURNISHER_REPO` is only an
override: without it the pinned build is the hub's `engines/furnisher-d9d6a25`).

Left out, each with its reason: `stc/src/stc/archive/door_inference.py`, whose sha256 is part of the door version of
every stored drawing (`stc.archive.doors`), so its docstring keeps naming the old loader; the files of `__pycache__`."""
from __future__ import annotations

import re
import subprocess
from pathlib import Path

HUB = Path(__file__).resolve().parents[3]
TREES = ("stc/src", "stc/tools", "apps/studio/server/src")
WORDS = re.compile(r"paper_root|sources_dir|_vendor|STC_PAPER_ROOT|repos[\\/]")
FURNISHER_DEFAULT = re.compile(r"(?i)[A-Z]:[\\/][^\"'\s]*furnisher|E10_FURNISHER_REPO\"?\)?\s*or\s+(?!\"\"|'')[A-Za-z_\"']")
PINNED = {"stc/src/stc/archive/door_inference.py": "its sha256 is in the door version of every stored drawing"}
BINARY = (".gz", ".pth", ".png", ".jpg", ".sqlite", ".pyc", ".whl", ".zip")


def _files() -> list[str]:
    r = subprocess.run(["git", "-C", str(HUB), "ls-files", "--", *TREES], capture_output=True, text=True, check=True)
    out = [f for f in r.stdout.splitlines() if f and "__pycache__" not in f and not f.endswith(BINARY)]
    assert len(out) > 100, f"too few files under {TREES}: {len(out)}"
    return out


def test_no_old_clone_names_in_the_library_the_tools_and_the_server():
    hits = []
    for rel in _files():
        if rel in PINNED:
            continue
        p = HUB / rel
        try:
            text = p.read_text(encoding="utf-8")
        except (UnicodeDecodeError, FileNotFoundError):
            continue
        for i, line in enumerate(text.splitlines(), 1):
            if WORDS.search(line):
                hits.append(f"{rel}:{i}: {line.strip()[:140]}")
            if rel.endswith(".py") and FURNISHER_DEFAULT.search(line):
                hits.append(f"{rel}:{i} (Furnisher default): {line.strip()[:140]}")
    assert hits == [], "\n".join(hits)


def test_the_pinned_files_left_out_are_still_pinned():
    """The one file left out names the old loader only in its docstring, and is still read into the door version."""
    text = (HUB / "stc/src/stc/archive/doors.py").read_text(encoding="utf-8")
    assert "door_inference" in text
    di = (HUB / "stc/src/stc/archive/door_inference.py").read_text(encoding="utf-8")
    assert [l for l in di.splitlines() if WORDS.search(l)] == [l for l in di.splitlines() if "`stc._vendor`" in l]
