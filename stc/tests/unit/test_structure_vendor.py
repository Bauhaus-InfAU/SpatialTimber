"""Patrick Schäferling's code is copied byte for byte (plan `docs/integration/PLAN_steps-3-4.md`, Task 1): every file
under `src/stc/structure/vendor/` has the sha256 its manifest states, and no file is unlisted."""
from __future__ import annotations

import hashlib
import os

from stc import structure as S


def test_vendor_files_match_the_manifest():
    man = S.manifest()
    assert man["format"] == "stc-vendor-manifest@1"
    v = S.vendor_dir()
    found = {}
    for p in sorted(v.rglob("*")):
        if p.is_file() and p.name != "MANIFEST.json" and "__pycache__" not in p.parts:
            found[p.relative_to(v).as_posix()] = hashlib.sha256(p.read_bytes()).hexdigest()
    assert set(found) == set(man["files"]), (sorted(set(found) ^ set(man["files"])))
    bad = [k for k in found if found[k] != man["files"][k]]
    assert bad == [], bad
    assert len([k for k in found if k.startswith("stbridge/")]) == 13
    assert sorted(k for k in found if k.startswith("surrogate/")) == ["surrogate/__init__.py", "surrogate/inference.py",
                                                                      "surrogate/model.py"]
    assert man["weights"] == {"name": "best_model.pth", "bytes": 167273983,
                              "sha256": "275f0c2155149b5335e9782db9f764ce7f6d3e134c701f0bbd77f6138a1471df"}


def test_weights_path(tmp_path, monkeypatch):
    w = tmp_path / "w.pth"
    monkeypatch.setenv(S.ENV_WEIGHTS, str(w))
    assert S.weights_path() is None
    w.write_bytes(b"x")
    assert S.weights_path() == w
    monkeypatch.delenv(S.ENV_WEIGHTS)
    p = S.weights_path()
    assert p is None or (p.is_file() and p.as_posix().endswith("models/fem_surrogate/best_model.pth"))
    assert os.environ.get(S.ENV_WEIGHTS) is None
