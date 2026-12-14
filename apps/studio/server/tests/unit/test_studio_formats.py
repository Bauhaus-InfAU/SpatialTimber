"""The studio's file formats across its rename (rebuild R7, `stc_studio.formats`): every file is written under the new
name (`stc-studio-<name>@<n>`, `studio-<name>@<n>`, the project `stc-studio-project@2`), and every reader takes a file
written before R7 under its old name (`stc-studio-next-...`, `studio-next-...`) as the same: a project, its pipeline
settings, windows, kept floor options, variants and criteria checks read from files in the old names give what they
hold, not the defaults. The repository's own project copy (tests/fixtures/test_building/project) is kept in the old
format on purpose, so the tests that read it read an old project."""
from __future__ import annotations

import json
import re
import shutil
from pathlib import Path

import pytest

from stc_studio import formats as FM

SRC = Path(FM.__file__).resolve().parent
OLD_PROJECT = Path(__file__).resolve().parents[1] / "fixtures" / "test_building" / "project"


def test_names_now_and_before():
    assert FM.PROJECT == "stc-studio-project@2" and FM.old_name(FM.PROJECT) == "stc-studio-next-project@1"
    assert FM.old_name("stc-studio-windows@1") == "stc-studio-next-windows@1"
    assert FM.old_name("studio-job-report@1") == "studio-next-job-report@1"
    assert FM.old_name("stc-fill-state@1") is None
    assert FM.same("stc-studio-pipeline@1", "stc-studio-pipeline@1") and FM.same("stc-studio-next-pipeline@1", "stc-studio-pipeline@1")
    assert not FM.same("stc-studio-project", FM.PROJECT), "the dropped old studio's projects stay refused"
    assert not FM.same(None, FM.PROJECT) and not FM.same("stc-studio-next-windows@1", "stc-studio-pipeline@1")


def test_no_reader_compares_a_studio_format_by_its_one_name():
    """Every `format` check of the studio's own formats goes through `FM.same` (a plain == or != would refuse a file
    written before R7 and fall back to defaults without a word)."""
    studio_consts = {}
    for f in SRC.rglob("*.py"):
        for m in re.finditer(r'^([A-Z_]*FORMAT) = "((?:stc-)?studio-[a-z0-9-]+@\d+)"', f.read_text(encoding="utf-8"), re.M):
            studio_consts.setdefault(f.name, set()).add(m.group(1))
    bad = []
    for f in SRC.rglob("*.py"):
        text = f.read_text(encoding="utf-8")
        for c in studio_consts.get(f.name, ()):
            for m in re.finditer(r'get\("format"\)\s*[!=]=\s*' + c + r"\b", text):
                bad.append(f"{f.name}: {m.group(0)}")
    kept = {"candidates.py", "subedit.py",   # the own-shape result and the walls keep their one name (formats.py)
            "settings.py"}                   # stc-studio-settings@1 and its schema never had another name
    assert [b for b in bad if b.split(":")[0] not in kept] == []


@pytest.fixture
def old_project(tmp_path, monkeypatch):
    p = tmp_path / "Old project"
    shutil.copytree(OLD_PROJECT, p)
    return p


def test_the_project_copy_in_the_old_format_opens(old_project, monkeypatch):
    from stc_studio import project as PJ
    doc = json.loads((old_project / "project.json").read_text(encoding="utf-8"))
    assert doc["format"] == "stc-studio-next-project@1"
    assert PJ.check_folder(old_project) == old_project.resolve() or PJ.check_folder(old_project)
    assert PJ.load(old_project)["id"] == doc["id"]
    monkeypatch.setenv("STC_STUDIO_PROJECTS", str(old_project.parent))
    assert [x["name"] for x in PJ.list_projects()["projects"]] == [doc["name"]]


def test_the_project_files_in_the_old_names_read_as_written(old_project):
    from stc_studio import criteria_checks as CC
    from stc_studio import floor_kept as FK
    from stc_studio import pipeline as PL
    from stc_studio import variants as VA
    from stc_studio import windows as WN
    p = old_project
    st = PL.defaults()
    st_changed = json.loads(json.dumps(st))
    made = {"floor": {"at": "2026-12-01T10:00:00"}} if "floor" in PL.STEPS else {}
    (p / PL.FILE).write_text(json.dumps({"format": "stc-studio-next-pipeline@1", "settings": st_changed, "made": made, "floors": {}}), encoding="utf-8")
    assert PL.read(p)["made"] == made
    vid = json.loads((p / "project.json").read_text(encoding="utf-8"))["buildings"][0]["id"]
    win = {"id": "W1", "floor": 1, "side": "S", "line": 0, "from": 0, "to": 2, "sill_m": 0.9, "head_m": 2.2}
    wf = WN._file(p, vid)
    wf.parent.mkdir(parents=True, exist_ok=True)
    wf.write_text(json.dumps({"format": "stc-studio-next-windows@1", "building": vid, "next": 2, "windows": [win], "history": []}), encoding="utf-8")
    assert WN.load(p, vid)["windows"] == [win]
    (p / FK.FILE).write_text(json.dumps({"format": "stc-studio-next-floor-kept@1", "at": "t", "options": [1]}), encoding="utf-8")
    assert FK.read(p)["kept"]["options"] == [1]
    (p / VA.FILE).write_text(json.dumps({"format": "stc-studio-next-variants@1", "names": {"S1": "kept"}, "interiors": {}}), encoding="utf-8")
    assert VA._load(p)["names"] == {"S1": "kept"}
    CC.record_path(p).parent.mkdir(parents=True, exist_ok=True)
    CC.record_path(p).write_text(json.dumps({"format": "stc-studio-next-criteria-checks@1", "checks": {"c1": {"ok": True}}, "last": "c1"}), encoding="utf-8")
    assert CC.load(p)["checks"] == {"c1": {"ok": True}}
    CC.state_path(p).write_text(json.dumps({"format": "stc-studio-next-criteria-state@1", "stamp": "s"}), encoding="utf-8")
    assert CC.read_state(p)["stamp"] == "s"


def test_a_job_report_in_the_old_name_passes_the_format_check(tmp_path):
    from stc_studio import report_check as RC
    for fmt, ok in (("studio-job-report@1", True), ("studio-next-job-report@1", True), ("other@1", False)):
        (tmp_path / "report.json").write_text(json.dumps({"format": fmt}), encoding="utf-8")
        probs, _ = RC.report_problems(tmp_path)
        assert (not any(x.startswith("format should be") for x in probs)) == ok, (fmt, probs)
