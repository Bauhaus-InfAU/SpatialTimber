"""The pinned Furnisher build (`engines/furnisher-d9d6a25`, rebuild R5): the build the archive's furniture measures
(family `furn`) were made with. Its manifest names the repository, the commit, the authors, the licence line and its
role; the copy matches the manifest and the pin of `deps.lock.json` byte for byte; without `E10_FURNISHER_REPO` the
library finds it. Read here without the measure modules, so a fault there cannot hide a changed copy."""
from __future__ import annotations

import hashlib
import json
import subprocess
from pathlib import Path

import pytest

from stc import config

HUB = config.hub_root()
pytestmark = pytest.mark.skipif(HUB is None, reason="not inside the hub")
ENGINE = (HUB or Path(".")) / "engines" / "furnisher-d9d6a25"


def _man() -> dict:
    return json.loads((ENGINE / "manifest.json").read_text(encoding="utf-8"))


def test_the_manifest_names_the_source_the_authors_the_licence_and_the_role():
    m = _man()
    assert m["source"]["repo"] == "https://github.com/Bauhaus-InfAU/SpatialTimber-Furnisher"
    assert m["source"]["commit"] == "d9d6a25ff1d32c8f653bd4d38bd7444781eb4fcd"
    assert m["authors"] and m["licence"] and "keep their ids" in m["role"]


def test_the_copy_matches_the_manifest_and_the_pin():
    m = _man()
    files = {p.relative_to(ENGINE).as_posix() for p in ENGINE.rglob("*") if p.is_file()} - {"manifest.json", ".gitattributes", ".gitignore"}
    assert files == set(m["files"])
    lock = json.loads((config.library_root() / "deps.lock.json").read_text(encoding="utf-8"))["external"]["furnisher"]
    assert lock["commit"] == m["source"]["commit"]
    for rel, f in m["files"].items():
        data = (ENGINE / rel).read_bytes()
        assert hashlib.sha256(data).hexdigest() == f["sha256"] and len(data) == f["bytes"]
        if rel in lock["dist"]:
            assert f["sha256"] == lock["dist"][rel]
    assert set(lock["dist"]) & set(m["files"]) == {"furnisher-for-rhino/engine-cli/dist/furnisher-cli.cjs"}


def test_every_file_of_the_manifest_is_tracked_by_git():
    """The hub ignores `dist/` folders: a copy present on disk but never committed would pass the byte test here and be
    missing in every other checkout (rebuild R5: it happened once)."""
    if not (HUB / ".git").exists():
        pytest.skip("not a git checkout of the hub")
    r = subprocess.run(["git", "-C", str(HUB), "ls-files", "--", "engines/furnisher-d9d6a25"], capture_output=True, text=True)
    if r.returncode != 0:
        pytest.skip(f"git ls-files failed: {r.stderr.strip()}")
    tracked = {line[len("engines/furnisher-d9d6a25/"):] for line in r.stdout.splitlines()}
    assert set(_man()["files"]) <= tracked


def test_without_the_variable_the_library_finds_the_copy(monkeypatch):
    monkeypatch.delenv(config.ENV_FURNISHER_REPO, raising=False)
    assert config.furnisher_repo() == ENGINE
    monkeypatch.setenv(config.ENV_FURNISHER_REPO, "X:/elsewhere")
    assert config.furnisher_repo() == Path("X:/elsewhere")
