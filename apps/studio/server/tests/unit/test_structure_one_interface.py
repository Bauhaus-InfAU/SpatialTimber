"""Every call of the studio to the structural model goes through one module, `stc.structure.client` (rebuild R2,
decision H12: a resident service can later take the model over behind its functions). The studio's code imports from
`stc.structure` only the client and the request and result formats (`formats`, the contract), never the worker or the
package's lookups; the places of the structure Python and of the weights are resolved in `stc.config`, and no code of
the studio or of the library names a path into the old clone for them."""
from __future__ import annotations

import ast
import re
from pathlib import Path

import pytest

import stc
import stc_studio
from stc import config
from stc.structure import client as SC

STUDIO = Path(stc_studio.__file__).resolve().parent
LIBRARY = Path(stc.__file__).resolve().parent
# `options` (H22): an option's structure request and score, standard library only, no model call (the contract too)
ALLOWED = {"stc.structure.client", "stc.structure.formats", "stc.structure.options"}


def imports_of(path: Path) -> set[str]:
    out = set()
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if isinstance(node, ast.Import):
            out |= {a.name for a in node.names}
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            out |= {f"{node.module}.{a.name}" for a in node.names} | {node.module}
    return out


def test_the_studio_reaches_the_model_only_through_the_client():
    bad = {}
    for f in sorted(STUDIO.rglob("*.py")):
        mods = {m for m in imports_of(f) if m == "stc.structure" or m.startswith("stc.structure.")}
        # `from stc.structure import client` reads as {stc.structure, stc.structure.client}: the package alone is no call
        names = {m for m in mods if m != "stc.structure"}
        # `from stc.structure.options import UTIL_OK` reads as a name under an allowed module: allowed with it
        names = {m for m in names if not any(m.startswith(a + ".") for a in ALLOWED)}
        if names - ALLOWED or (mods == {"stc.structure"}):
            bad[f.relative_to(STUDIO).as_posix()] = sorted(mods)
    assert bad == {}, bad
    for f in sorted(STUDIO.rglob("*.py")):     # the studio's own measure worker (stc_studio/worker.py) is another thing
        assert not re.search(r"structure[/.]worker|SC\.WORKER|SC\._", f.read_text(encoding="utf-8")), f"{f.name} reaches past the client"


def test_the_client_offers_what_the_studio_calls():
    for name in ("python", "weights_path", "available", "start", "start_outlines", "state", "result", "outlines_result",
                 "live", "partial", "cancel", "keep_warm", "warm_up", "stop_warm", "warm_worker"):
        assert callable(getattr(SC, name)), name
    used = set()
    for f in STUDIO.rglob("*.py"):
        text = f.read_text(encoding="utf-8")
        if "from stc.structure import client as SC" in text:
            used |= set(re.findall(r"\bSC\.([a-z_]+)\(", text))
    assert used and used <= {"python", "weights_path", "available", "start", "start_outlines", "state", "result",
                             "outlines_result", "live", "partial", "cancel", "keep_warm", "warm_up", "stop_warm",
                             "warm_worker"}, used


def test_the_places_are_resolved_in_config(tmp_path, monkeypatch):
    w = tmp_path / "best_model.pth"
    w.write_bytes(b"w")
    monkeypatch.setenv(config.ENV_STRUCTURE_PYTHON, "X:/py/python.exe")
    monkeypatch.setenv(config.ENV_SURROGATE_WEIGHTS, str(w))
    assert SC.python() == config.structure_python() == "X:/py/python.exe"
    assert SC.weights_path() == config.surrogate_weights() == w
    monkeypatch.setenv(config.ENV_SURROGATE_WEIGHTS, str(tmp_path / "missing.pth"))
    assert SC.weights_path() is None
    monkeypatch.setenv(SC.ENV_ENGINE, "standin")
    assert SC.available() == (True, "standin")


@pytest.mark.parametrize("root", [LIBRARY, STUDIO])
def test_no_code_names_a_path_into_the_old_clone(root):
    hits = []
    for f in sorted(root.rglob("*.py")):
        if "vendor" in f.relative_to(root).parts:
            continue
        for i, line in enumerate(f.read_text(encoding="utf-8").splitlines(), 1):
            code = line.split("#", 1)[0]
            if re.search(r"SpatialTimber-Building_Composer|MartinBielik/Dev|STC_DEMONSTRATOR", code) \
                    and not code.lstrip().startswith(("\"", "'", "`")):
                hits.append(f"{f.relative_to(root).as_posix()}:{i}: {line.strip()[:120]}")
    # rebuild R5, slice 4: the paper root of `stc.config` went, the last place left
    assert hits == [], hits
