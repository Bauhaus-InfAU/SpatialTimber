"""Measure versions (archive_design.md section 1, "Fingerprints"): family name + sha256 of the measure code + the
dependency pins. Since rebuild R3 the research code a family runs is own code (`stc.core`), pinned with the family's
code as `core/<module>.py` (`core_files`); the pin set has no `vendored` part any more. The version id is `<family>@<first 16 hex of sha256 over the canonical JSON of the pin set>`; the full
pin set is written next to the measure lines as `measures/<family>@<version>/version.json`."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

from ... import core as _core

WINDOW_MODEL = {"id": "wm1", "definition": "a window along every straight facade run of at least 2 grids of a room (no position or size)"}


def sha256_file(p) -> str:
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def core_files(*names: str) -> dict:
    """{"core/<name>.py": path} of modules of `stc.core` (the code taken over from the research code in rebuild R3)."""
    d = Path(_core.__file__).resolve().parent
    return {f"core/{n}.py": d / f"{n}.py" for n in names}


def pin_set(family: str, code_files: dict, extra: dict | None = None) -> dict:
    """code_files: {name: path} of stc code (the family's modules and its `core_files`)."""
    return {"family": family,
            "code": {k: sha256_file(v) for k, v in sorted(code_files.items())},
            **({"extra": extra} if extra else {})}


def version_id(pins: dict) -> str:
    b = json.dumps(pins, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return f"{pins['family']}@{hashlib.sha256(b).hexdigest()[:16]}"
