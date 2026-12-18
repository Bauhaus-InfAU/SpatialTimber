"""A job's `zones.md` written from the project's table Room types (`stc_studio.zonefile`, 2026-12-18).

Tested here: nothing is written while the project's table says what the master's `zones.md` says; with the cards of the
held Bavarian regulation applied (a loggia of 3.75 m², a storage room of 1 m² off the hall) the job's file reads back to
the project's own zone list, with every other byte of the master's file kept; a line that could not be written leaves
the master's file; a design job's agent folder (`jobfolder.write_agent`) carries the file; and the job's own tool
`tools/check.py` then measures and passes a plan with a loggia and a storage room (the plan of a real design job under
those criteria, `zones_fixtures/REG_F2-02`), which under the master's file it refused to measure.

Only local files are read; no agent is started.
"""
from __future__ import annotations

import json
import os
import stat
import subprocess
import sys
from pathlib import Path

import pytest

from stc.floorplan import compliance as CO
from stc.floorplan import designfiles as DF
from stc.floorplan import zones as Z
from stc_studio import changecmd as CC
from stc_studio import comply as CP
from stc_studio import jobfolder as JF
from stc_studio import regulations as RG
from stc_studio import zonefile as ZF

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ZFX = Path(__file__).resolve().parent / "zones_fixtures"
BAV = "bavaria-wfb-2023"
APT = "F2-02"


def full_text(p) -> str:
    """The project's criteria.md with every criteria card of the held Bavarian regulation applied, in memory."""
    cards, probs = CC.check(p, RG.changes_of(RG.get(BAV), "criteria"), None, CC.MAX_HELD)
    assert probs == []
    return CP.edited(CP.criteria_text(p), [CC._edit_of(c) for c in cards])


@pytest.fixture
def project(tmp_path):
    return JP.make_project(tmp_path / "p1", JP.t2core())


def test_the_masters_file_stays_while_the_table_says_the_same(project, tmp_path):
    master = Z.master_path().read_text(encoding="utf-8")
    files = CP.files_of(project)
    assert ZF.text_for(files, master) is None and ZF.text_for(None, master) is None
    f = tmp_path / "zones.md"
    f.write_bytes(Z.master_path().read_bytes())
    assert ZF.write(f, files) is False and f.read_bytes() == Z.master_path().read_bytes()
    assert ZF.write(tmp_path / "none.md", files) is False and not (tmp_path / "none.md").exists()


def test_the_file_says_what_the_projects_table_says(project, tmp_path):
    master = Z.master_path().read_text(encoding="utf-8")
    files = CP.files_of(project, full_text(project))
    want = CO.project_zones(files)
    assert {t["name"]: t["ticked"] for t in want["types"]} == {"Loggia": True, "Storage room": True}
    text = ZF.text_for(files, master)
    got = Z.parse(text)
    assert CO.same_zone_list(got, want) and not CO.same_zone_list(Z.parse(master), want)
    by = {t["name"]: t for t in got["types"]}
    assert (by["Loggia"]["min_area_m2"], by["Loggia"]["min_depth_m"], by["Loggia"]["entry"], by["Loggia"]["outdoor"], by["Loggia"]["counts"]) == (
        3.75, 1.5, ["Living room", "Studio"], True, False)
    sr = by["Storage room"]
    assert sr["ticked"] and (sr["min_area_m2"], sr["min_depth_m"], sr["entry"], sr["outdoor"], sr["counts"], sr["facade"]) == (1.0, 1.1, ["Corridor"], False, True, False)
    assert not got.get("missing") and all(not t.get("unread") for t in got["types"])
    lines = [x for x in text.splitlines() if x.startswith("- [")]
    assert lines == [
        "- [x] **Loggia.** An outdoor space recessed into the apartment outline, open to the outside on its facade side and covered by the "
        "storey above. It is outdoor and does not count toward the living area. It lies on a facade, is entered from the living room or the studio, and "
        "is at least **1.5 m** deep and at least **3.75 m²** in area. <!-- id: loggia -->",
        "- [x] **Storage room.** A small room for storage inside the apartment, with a door. It is indoor and counts toward the living area. "
        "It needs no facade, is entered from the hall, and is at least **1.1 m** deep and at least **1 m²** in area. <!-- id: storage-room -->"]
    # everything above the zone lines is the master's, byte for byte
    head = master[:master.index("- [x] **Loggia.**")]
    assert text.startswith(head) and "## How the tools read a line" in head
    # one cell alone (the loggia's size): the storage room's line stays off
    cards, probs = CC.check(project, {"changes": [{"do": "room_type", "row": "Loggia", "column": "min_area", "value": "3.75"}]})
    part = Z.parse(ZF.text_for(CP.files_of(project, CP.edited(CP.criteria_text(project), [CC._edit_of(cards[0])])), master))
    assert probs == [] and {t["name"]: (t["ticked"], t["min_area_m2"]) for t in part["types"]} == {"Loggia": (True, 3.75), "Storage room": (False, 2.0)}
    # written into a job's file; a second write changes nothing more
    f = tmp_path / "zones.md"
    f.write_bytes(Z.master_path().read_bytes())
    assert ZF.write(f, files) is True and f.read_text(encoding="utf-8") == text and CO.same_zone_list(Z.load(f), want)
    assert ZF.write(f, files) is False


def test_a_line_that_cannot_be_written_leaves_the_masters_file():
    t = {"name": "Loggia", "id": "loggia", "ticked": True, "outdoor": True, "counts": False, "facade": True, "entry": ["Living room"],
         "min_depth_m": 1.5, "min_area_m2": 3.75, "unread": []}
    assert ZF.line_of(t).startswith("- [x] **Loggia.** ") and ZF.line_of(t).endswith("<!-- id: loggia -->")
    assert ZF.line_of(dict(t, entry=["*"])).count("is entered from any room") == 1
    assert "is entered from the bedroom or the bathroom." in ZF.line_of(dict(t, entry=["Bedroom", "Bathroom"], min_depth_m=None, min_area_m2=None))
    for bad in (dict(t, outdoor=None), dict(t, counts=None), dict(t, facade=None), dict(t, entry=[]), dict(t, entry=["Sauna"]), dict(t, unread=["entry"])):
        assert ZF.line_of(bad) is None, bad
    # a file without zone lines, or one that is no zone list: nothing is made of it
    assert ZF.text_for({"criteria": []}, "# Extra zones\n\nno lines\n") is None and ZF.text_for({"criteria": "x"}, "") is None


def test_a_design_jobs_folder_carries_the_projects_zone_list_and_its_tools_measure_a_storage_room(project, tmp_path):
    brief = json.loads((ZFX / "REG_F2-02.brief.json").read_text(encoding="utf-8"))
    plan = (ZFX / "REG_F2-02.layout.json").read_text(encoding="utf-8")
    assert {"Storage room", "Loggia"} <= set(json.loads(plan)["legend"].values())
    job = {"id": "J1", "kind": "design", "title": "zones test", "summary": "s", "instructions": "i", "limits": JF.limits("design", 1)}
    # the standard criteria: the master's file, as before
    files = {f"{f}.md": (project / "brief" / f"{f}.md").read_text(encoding="utf-8") for f in DF.FILES}
    plain = JF.write_agent(tmp_path / "a" / "jobs" / "J1", job, brief_files=files, apartments=[{"id": APT, "brief": brief, "line": f"- {APT}"}])
    assert (plain / "zones.md").read_bytes() == Z.master_path().read_bytes()
    # the regulation's criteria: the project's list, which the job's tools read (`zones.load_for` of an apartment folder)
    files["criteria.md"] = full_text(project)
    root = JF.write_agent(tmp_path / "b" / "jobs" / "J1", job, brief_files=files, apartments=[{"id": APT, "brief": brief, "line": f"- {APT}"}])
    try:
        want = CO.project_zones(DF.load(root / "design"))
        assert CO.same_zone_list(Z.load_for(root / "apts" / APT), want) and Z.type_named(Z.load_for(root / "apts" / APT), "Storage room")["ticked"]
        (root / "attempts" / APT).mkdir(parents=True)
        (root / "attempts" / APT / "1.layout.json").write_text(plan, encoding="utf-8")
        r = subprocess.run([sys.executable, "tools/check.py", APT, f"attempts/{APT}/1.layout.json"], cwd=root, capture_output=True, text=True,
                           encoding="utf-8", timeout=600)
        assert r.returncode == 0 and "VALID DESIGN: YES" in r.stdout and "could not be measured" not in r.stdout, r.stdout[-3000:] + r.stderr[-2000:]
    finally:
        for folder in (plain, root):
            for f in (folder / "tools").glob("*"):
                os.chmod(f, stat.S_IREAD | stat.S_IWRITE)
