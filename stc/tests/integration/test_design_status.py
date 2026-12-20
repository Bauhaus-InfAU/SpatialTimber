"""What the tools make of a set of design files (H192 task 7): `stc floorplan status`, text only and fast, nothing dropped
without being named; with `--against` only the differences."""
from __future__ import annotations

from stc import config  # rebuild R1

import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

from stc.floorplan import designfiles as DF
from stc.floorplan import status as S
from stc.floorplan import tools as TL

HERE = Path(__file__).resolve().parent
OLD = HERE / "floorplan_fakes" / "design_old_form"
# H211 (IN48, IN49): the line furniture-dining-table-exception left again, the id is the one of before H206 (with the line, H206 to H208: fcccf5a2..; H196: BEDL and KOPEN, before: c45ce698..), and the
# set in force furnisher-8b81e91 names itself in the id (before 2026-12-20 furnisher-8130eaf; before H206 the set in force was pinned, which adds nothing)
MASTER_ID = "base-2026-10-22+e6e9b922e29e64e79addadad37c353e4391df520142f75754593cc103c0684eb@furnisher-8b81e91"
# the five measures lines that held a target sentence until 2026-11-22 (IN35 put them back on the studio's branch, ac4c8d7e)
TARGETS = {"apartment-furniture-score": "Target: at least **90**.", "zoning-paths": "Target: at most **0**.",
           "walk-through-rooms": "Target: at most **0**.", "wet-rooms-outside-wall": "Target: at least **100 %**.",
           "room-elongation": "Target: at most **2**."}
GRID = "- [x] **Layout on a grid.** Every wall, door and entrance runs along the lines of a square grid of **0.625 m**; a grid square is **0.390625 m²**. <!-- id: layout-on-grid -->"


def copy_master(tmp_path: Path) -> Path:
    d = tmp_path / "design"
    shutil.copytree(DF.master_dir(), d)
    return d


def edit(path: Path, f) -> None:
    path.write_bytes(f(path.read_bytes().decode("utf-8")).encode("utf-8"))


def with_targets(text: str) -> str:
    out = []
    for ln in text.split("\n"):
        for lid, t in TARGETS.items():
            if f"<!-- id: {lid} -->" in ln and "Target" not in ln:
                ln = ln.replace(f" <!-- id: {lid} -->", f" {t} <!-- id: {lid} -->")
        out.append(ln)
    return "\n".join(out)


def test_the_status_of_the_master_names_every_line_and_is_fast():
    t0 = time.perf_counter()
    st = S.read(DF.load(DF.master_dir()))
    dt = time.perf_counter() - t0
    assert dt < 1.0, dt
    n = sum(len(DF.load(DF.master_dir())[f]) for f in DF.FILES)
    assert len(st["lines"]) == n
    assert {x["state"] for x in st["lines"]} <= {"script", "agents", "not read"}
    assert all(x["why"] for x in st["lines"] if x["state"] != "script")
    assert st["summary"].startswith(f"{sum(x['state'] == 'script' for x in st['lines'])} lines checked by scripts, ")
    assert st["ruleset"] == MASTER_ID and f"effective rule set: {MASTER_ID}" in st["facts"]
    by = {x["id"]: x for x in st["lines"] if x["file"] == "criteria"}
    assert by["min-room-area"]["state"] == "script" and "the table Room types (Min. area)" in by["min-room-area"]["numbers"]
    assert by["loggia-entry"]["state"] == "script" and by["max-room-area"]["state"] == "not read"
    cells = {(c["row"], c["column"]): c for c in st["table"]}
    assert cells[("Bathroom", "Min. area (m²)")] == {"row": "Bathroom", "column": "Min. area (m²)", "value": "3.42", "used_by": "min-room-area (R2)", "why": None}
    assert cells[("Bathroom", "Max. area (m²)")]["used_by"] is None and "unticked" in cells[("Bathroom", "Max. area (m²)")]["why"]
    assert "not read: the zone check reads the zone list" in cells[("Loggia", "Min. area (m²)")]["why"]
    t = S.text(st)
    assert t.splitlines()[0] == st["summary"] and "table Room types:" in t


def test_the_status_of_the_old_form():
    st = S.read(DF.load(OLD))
    assert any(f.startswith("the table Room types is absent") for f in st["facts"])
    assert st["table"] == [] and not any(f.endswith("line absent") for f in st["facts"])
    by = {x["id"]: x for x in st["lines"] if x["file"] == "criteria"}
    assert by["min-room-area"]["state"] == "script" and "14.68 m²" in by["min-room-area"]["numbers"]
    assert st["ruleset"] == "base-2026-10-22+2421abe968a67ddbffaf50011322484702125f7ee1fc3d15e30fbbc48494d540@furnisher-8b81e91"  # H206: the set in force names itself (before: without the set's name)


def test_a_line_without_an_id_or_unknown_is_named_with_the_reason(tmp_path):
    d = copy_master(tmp_path)
    edit(d / "criteria.md", lambda t: t + "- [x] **My own rule.** Every bedroom has a balcony.\n- [x] **Another.** Bedrooms face south. <!-- id: south-bedrooms -->\n")
    st = S.read(DF.load(d))
    x = [x for x in st["lines"] if x["title"] in ("My own rule", "Another")]
    assert [y["state"] for y in x] == ["agents", "agents"]
    assert "has no id" in x[0]["why"] and "no tool knows this line" in x[1]["why"]


def without_targets(text: str) -> str:
    return re.sub(r" Target: [^<]*?\. (?=<!-- id: )", " ", text)


def test_the_diff_of_todays_two_cases(tmp_path):
    """The line layout-on-grid removed (IN28; IN34 keeps it on the studio's branch until the merge). Since H208 the branch's
    measures.md holds the five target sentences of IN35 as the studio's branch does (before: removed here, five "-> no target"),
    so the targets are the same on both sides."""
    before = copy_master(tmp_path / "a")
    edit(before / "measures.md", with_targets)
    edit(before / "criteria.md", lambda t: t.replace("## Shape of rooms", GRID + "\n\n## Shape of rooms", 1))
    after = DF.master_dir()
    d = S.diff(S.read(DF.load(before)), S.read(DF.load(after)))
    assert sum(" -> no target" in x for x in d) == 0, d
    g = [x for x in d if x.startswith("layout-on-grid")]
    assert g == ["layout-on-grid (Layout on a grid): checked by a script (the cell form on the grid; 0.625 m, 0.390625 m²) -> "
                 "line absent: the grid rule still applies (a file without the line keeps it)"], g
    assert len(d) == 1, d
    assert S.diff(S.read(DF.load(after)), S.read(DF.load(after))) == []


def test_the_diff_names_a_changed_cell(tmp_path):
    d = copy_master(tmp_path)
    edit(d / "criteria.md", lambda t: t.replace("| Bathroom <!-- id: type-bathroom --> | [x] | 1 | 1 | 1 | 1 | 1 | 3.42 |",
                                                 "| Bathroom <!-- id: type-bathroom --> | [x] | 1 | 1 | 1 | 1 | 1 | 4.0 |"))
    out = S.diff(S.read(DF.load(DF.master_dir())), S.read(DF.load(d)))
    assert "Bathroom Min. area (m²): 3.42, used by min-room-area (R2) -> 4, used by min-room-area (R2)" in out, out
    assert any(x.startswith("effective rule set: ") for x in out)


def cli(*args):
    return subprocess.run([sys.executable, "-c", "import sys; from stc.cli import main; sys.exit(main(sys.argv[1:]))", *map(str, args)],
                          capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120,
                          env=dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8"))


def test_the_command(tmp_path):
    r = cli("floorplan", "status")
    assert r.returncode == 0, r.stderr
    assert "lines checked by scripts" in r.stdout.splitlines()[0]
    r = cli("floorplan", "status", "--json")
    assert json.loads(r.stdout)["ruleset"] == MASTER_ID
    r = cli("floorplan", "status", "--against", "HEAD")
    assert r.returncode == 0 and "no difference" in r.stdout, r.stdout + r.stderr
    # the master holds the targets of IN35 since H208, so the copy drops them (before: the copy added them to a master
    # without targets and the command said "no target -> at least 90")
    d = copy_master(tmp_path)
    edit(d / "measures.md", without_targets)
    assert "Target:" not in (d / "measures.md").read_text(encoding="utf-8")
    r = cli("floorplan", "status", "--design", d, "--against", DF.master_dir())
    assert r.returncode == 0 and "Furnishability: target: at least 90 -> no target" in r.stdout, r.stdout + r.stderr
    assert "Walk-through rooms: target: at most 0 -> no target" in r.stdout and r.stdout.count(" -> no target") == 6, r.stdout
    # the sixth since 2026-12-01: the circulation share's target of at most 15 % (IN80, IN81; H292 c93ad12b)
    assert "Circulation share: target: at most 15 % -> no target" in r.stdout, r.stdout


def test_check_text_names_the_lines_no_script_judged():
    sys.path.insert(0, str(HERE.parent / "unit"))
    from test_numbers_from_text import one_room
    brief, plan = one_room("Bedroom", 5, 5)
    t = config.library_root() / "floorplan-designer" / "design" / "criteria.md"
    text = t.read_bytes().decode("utf-8") + "- [x] **Quiet bedrooms.** Bedrooms face the courtyard. <!-- id: quiet-bedrooms -->\n"
    f = DF.load(DF.master_dir())
    f["criteria"] = DF.parse(text, "criteria")
    c = TL.check_plan(brief, plan, f)
    head = TL.check_text(c).splitlines()[:3]
    assert any(h.startswith("NOT JUDGED BY A SCRIPT (1): criteria:quiet-bedrooms") for h in head), head
    c = TL.check_plan(brief, plan, DF.load(DF.master_dir()))
    assert not any(h.startswith("NOT JUDGED BY A SCRIPT") for h in TL.check_text(c).splitlines())
