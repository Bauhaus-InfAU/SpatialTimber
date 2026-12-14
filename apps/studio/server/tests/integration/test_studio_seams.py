"""The studio's step 2, WP0 seams (T018, H057; `STEP2.md` section 9): the parts list of
`stc_studio` skips a part that is missing or has no routes and keeps the others, names every part of
step 2, and `project.next_id` counts the new id kinds sketch K, upload U, tool card T and research note N.

No server and no agent are started; projects are made in temporary folders.
"""
from __future__ import annotations

import sys
from pathlib import Path

import stc_studio as SN
from stc_studio import project as PJ

STEP2_PARTS = ("perf", "uploads", "research", "edits", "subedit", "toolbox")


def test_the_parts_list_names_every_part_of_step_2():
    for name in STEP2_PARTS:
        assert name in SN.PART_NAMES and name in SN.PARTS, name
    assert "sketches" not in SN.PART_NAMES   # sketches live inside `canvas`
    # every part is either loaded (its routes counted) or skipped with a reason; step 1's parts all load
    for name, state in SN.PARTS.items():
        assert state.endswith("routes") or state.startswith("skipped"), (name, state)
    for name in ("project", "brief", "canvas", "chat", "jobs", "designs", "approvals", "archive_add"):
        assert SN.PARTS[name].split()[0].isdigit(), (name, SN.PARTS[name])


def test_a_missing_part_is_skipped_and_the_others_load():
    parts, routes, modules = SN.load_parts(("project", "no_such_part_h057"))
    assert parts["no_such_part_h057"].startswith("skipped: ModuleNotFoundError")
    assert "no_such_part_h057" not in modules
    assert parts["project"].endswith("routes") and "project" in modules and routes   # the other part is unharmed


def test_a_broken_part_and_a_part_without_routes_are_skipped(tmp_path, monkeypatch):
    pkg = tmp_path / "h057_parts"
    pkg.mkdir()
    (pkg / "__init__.py").write_text("", encoding="utf-8")
    (pkg / "good.py").write_text('ROUTES = {"POST good": lambda q, b: (200, {})}\n', encoding="utf-8")
    (pkg / "norouts.py").write_text("X = 1\n", encoding="utf-8")
    (pkg / "broken.py").write_text("raise RuntimeError('half built')\n", encoding="utf-8")
    monkeypatch.syspath_prepend(str(tmp_path))
    parts, routes, modules = SN.load_parts(("broken", "norouts", "good", "absent"), package="h057_parts")
    assert parts["good"] == "1 routes" and list(routes) == ["POST good"] and list(modules) == ["good"]
    assert parts["norouts"] == "skipped: the module has no ROUTES"
    assert parts["broken"] == "skipped: RuntimeError: half built"
    assert parts["absent"].startswith("skipped: ModuleNotFoundError")
    for m in [k for k in sys.modules if k.startswith("h057_parts")]:
        del sys.modules[m]


def test_next_id_counts_the_new_id_kinds(tmp_path):
    assert {"sketch": "K", "upload": "U", "tool": "T", "note": "N"}.items() <= PJ.NEXT_PREFIX.items()
    p = Path(PJ.new("Seams", str(tmp_path / "proj"))["folder"])
    assert [PJ.next_id(p, k) for k in ("sketch", "upload", "tool", "note")] == ["K1", "U1", "T1", "N1"]
    assert [PJ.next_id(p, k) for k in ("sketch", "sketch", "upload", "note")] == ["K2", "K3", "U2", "N2"]
    nx = PJ.load(p)["next"]
    assert nx["sketch"] == 4 and nx["upload"] == 3 and nx["tool"] == 2 and nx["note"] == 3
    assert PJ.next_id(p, "job") == "J1" and PJ.next_id(p, "comment") == "C1"   # the old kinds count on their own
