"""Iuliia Osintseva's subdivision app inside the design studio: the copy and its record (decision AP7, ticket T017).

The copy lives in the studio's engine folder (`paths.ENGINE_DIR`, `apartment-mix-app/`), byte for byte the files of her
repository at one commit (read from git blobs, so no line-ending conversion can touch them), without `node_modules/`,
`inbox/` (bug-report zips) and `export/` (75 MB of study output, not source). Its `manifest.json` records the
repository, the commit, its date and the sha256 of every copied file; `load_manifest()` reads it (the page's info shows
the commit) and `verify_copy()` compares the folder with it. Files there are never edited by hand; our code sits around
them.

Until rebuild R5 this module also held the update scheme (`update`: fetch her repository, stage the studio with a new
copy, run the build, the tests, the reference inputs and the headless app path through the E9 runner of the old clone's
`sources/`, then replace the copy). That path was dropped with H19 and its code went in R5; the copy is the hub's
`engines/apartment-mix/` (orchestrator's folder; `STC_APARTMENT_MIX` overrides it).
"""
from __future__ import annotations

import hashlib
import json
import shutil
from pathlib import Path

REPO_URL = "https://github.com/Bauhaus-InfAU/SpatialTimber_DesignExplorer"
PATH_IN_REPO = "apartment-mix-app"
AUTHOR = "Iuliia Osintseva"
LICENCE = ("none: the repository has no licence file at the copied commit (all rights stay with the authors); "
           "copied into the studio with the author's permission (2026-10-16); "
           "published in this repository with the author's agreement (2026-12-11)")
EXCLUDE_DIRS = ("node_modules/", "inbox/", "export/")
EXCLUDE_SUFFIXES = (".zip",)


class VendorError(RuntimeError):
    pass


# ---- places ----------------------------------------------------------------------------------------------------------

def _engine_dir() -> Path:
    from .paths import ENGINE_DIR
    return ENGINE_DIR


def vendor_dir() -> Path:
    return _engine_dir() / PATH_IN_REPO


def manifest_path() -> Path:
    return _engine_dir() / "manifest.json"


def load_manifest() -> dict | None:
    p = manifest_path()
    return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else None


# ---- the copy --------------------------------------------------------------------------------------------------------

def folder_hashes(folder: Path) -> dict:
    out = {}
    for p in sorted(folder.rglob("*")):
        if p.is_file():
            out[p.relative_to(folder).as_posix()] = hashlib.sha256(p.read_bytes()).hexdigest()
    return out


def verify_copy() -> list:
    """Differences between the copy (`vendor_dir()`) and its manifest ([] when the copy is unchanged)."""
    man = load_manifest()
    if man is None:
        return [f"no {manifest_path()}"]
    have = folder_hashes(vendor_dir())
    want = man["files"]
    probs = [f"missing: {k}" for k in sorted(set(want) - set(have))]
    probs += [f"not in the manifest: {k}" for k in sorted(set(have) - set(want))]
    probs += [f"changed: {k}" for k in sorted(set(want) & set(have)) if want[k] != have[k]]
    return probs


def _npm() -> str:
    n = shutil.which("npm.cmd") or shutil.which("npm")
    if not n:
        raise VendorError("npm is not on PATH")
    return n
