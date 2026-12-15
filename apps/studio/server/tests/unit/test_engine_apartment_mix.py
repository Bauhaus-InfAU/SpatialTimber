"""The apartment mix engine copy (`engines/apartment-mix`, rebuild R2): its manifest names the repository, the commit
(with its date and subject), the author and the licence line, and the sha256 of every copied file; the copy on disk matches
it file for file. Read here without the studio's own vendor module, so a fault there cannot hide a changed copy. When the
engine's repository is beside the hub (`repos/SpatialTimber_DesignExplorer`), the manifest also matches that commit."""
from __future__ import annotations

import hashlib
import json
import re
import subprocess
from pathlib import Path

import pytest

from stc import config

ENGINE = config.library_root().parent / "engines" / "apartment-mix"
COPY = ENGINE / "apartment-mix-app"
MAN = json.loads((ENGINE / "manifest.json").read_text(encoding="utf-8"))


def hashes(folder: Path) -> dict:
    return {p.relative_to(folder).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(folder.rglob("*")) if p.is_file()}


def test_the_manifest_names_the_source_the_author_and_the_licence():
    assert MAN["repo"] == "https://github.com/Bauhaus-InfAU/SpatialTimber_DesignExplorer" and MAN["path_in_repo"] == "apartment-mix-app"
    assert re.fullmatch(r"[0-9a-f]{40}", MAN["commit"]) and MAN["commit"].startswith("6691678f")
    assert MAN["commit_date"].startswith("2026-12-15T00:38:28") and MAN["commit_subject"]
    assert MAN["author"] == "Iuliia Osintseva" and MAN["licence"]
    assert MAN["patches"] == [] and len(MAN["files"]) > 0
    assert all(re.fullmatch(r"[0-9a-f]{64}", h) for h in MAN["files"].values())


def test_the_copy_matches_the_manifest_file_for_file():
    have = hashes(COPY)
    assert sorted(set(MAN["files"]) - set(have)) == [], "missing from the copy"
    assert sorted(set(have) - set(MAN["files"])) == [], "in the copy but not in the manifest"
    assert [k for k in MAN["files"] if MAN["files"][k] != have[k]] == [], "changed in the copy"


def test_the_manifest_matches_the_engine_repository_at_its_commit():
    repo = config.library_root().parent / "repos" / "SpatialTimber_DesignExplorer"
    if not (repo / ".git").exists():
        pytest.skip("the engine's repository is not beside the hub")
    git = ["git", "-C", str(repo)]
    r = subprocess.run(git + ["cat-file", "-e", MAN["commit"] + "^{commit}"], capture_output=True)
    if r.returncode != 0:
        pytest.skip(f"commit {MAN['commit'][:8]} is not in the local clone of the engine")
    head = subprocess.run(git + ["log", "-1", "--format=%aI%n%s", MAN["commit"]], capture_output=True, text=True,
                          encoding="utf-8").stdout.splitlines()
    assert head == [MAN["commit_date"], MAN["commit_subject"]]
    names = subprocess.run(git + ["ls-tree", "-r", "--name-only", MAN["commit"], MAN["path_in_repo"] + "/"],
                           capture_output=True, text=True, encoding="utf-8").stdout.split("\n")
    want = {}
    for n in filter(None, names):
        rel = n[len(MAN["path_in_repo"]) + 1:]
        if rel.split("/")[0] + "/" in MAN["excluded"] or any(rel.endswith(x.lstrip("*")) for x in MAN["excluded"] if x.startswith("*")):
            continue
        blob = subprocess.run(git + ["show", f"{MAN['commit']}:{n}"], capture_output=True).stdout
        want[rel] = hashlib.sha256(blob).hexdigest()
    assert want == MAN["files"]
