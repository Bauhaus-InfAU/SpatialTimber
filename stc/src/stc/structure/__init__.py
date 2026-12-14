"""Steps 3 and 4 of the studio: Patrick Schäferling's structural surrogate (`stbridge`) as a separate worker.

Their code lies byte for byte under `vendor/` (`vendor/MANIFEST.json` names source, date and the sha256 of every file and
of the weights). Nothing here imports torch: `worker.py` is a standalone script run in a Python with torch, numpy and
scipy, spoken to through three files (request, progress, result); `client.py` starts and watches it; `formats.py`
holds the two formats and their checks. Plan: `docs/integration/PLAN_steps-3-4.md`, decision IN56.
"""
from __future__ import annotations

import json
import os
from pathlib import Path

ENV_WEIGHTS = "STC_SURROGATE_WEIGHTS"
WEIGHTS_REL = Path("models") / "fem_surrogate" / "best_model.pth"


def package_dir() -> Path:
    return Path(__file__).resolve().parent


def vendor_dir() -> Path:
    """The folder of their copied files (`stbridge/`, `surrogate/`, `MANIFEST.json`)."""
    return package_dir() / "vendor"


def manifest() -> dict:
    """`vendor/MANIFEST.json` as a dict."""
    return json.loads((vendor_dir() / "MANIFEST.json").read_text(encoding="utf-8"))


def weights_path() -> Path | None:
    """The surrogate's weights: `STC_SURROGATE_WEIGHTS`, else `models/fem_surrogate/best_model.pth` of the library root,
    else of the main checkout when the library root is in a worktree (`config.library_roots`); None when no such file exists."""
    from stc import config

    return config.surrogate_weights()      # rebuild R2: resolved in stc.config (same order)
