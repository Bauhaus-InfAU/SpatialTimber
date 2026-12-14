"""The golden file of the plan editor's model (EDITOR.md section 7, P1, handover H071): `apps/studio/web/tests/fixtures/editor/
plans.json`, written by `studio_fakes/editor_fixture.py`. Plans on T2-core briefs (read only), the editor's own steps on
each (the page's code, run through node), and the server's `edits.malformed` answer for every plan, which the page's
`planProblems` must equal (`apps/studio/web/tests/editor/plan.test.ts`). Checked here: the file is current; the editor's steps
never give a plan the server refuses; every kind of step was made on the fixture plans; every plan broken on purpose is
refused, except with a ticked zone type or well-formed furniture.
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import editor_fixture as XF   # noqa: E402

KINDS = {"move", "split", "cut", "door_add", "door_move", "retype", "entrance", "piece_move", "remove_wall", "delete_room", "door_hinge",
         "door_opens"}


@pytest.fixture(scope="module")
def made():
    if not shutil.which("node") or not any((d / "node_modules" / "tsx").is_dir() for d in (XF.STUDIO, XF.STUDIO / ".." / ".." / "..")):
        pytest.skip("node and the page's packages (npm install) are needed to run the page's editor steps")
    return XF.texts()


def test_the_golden_file_of_the_page_is_current(made):
    """Written when missing (the page's plan.test.ts reads it); else it equals what the server and the page make now."""
    if not all((XF.OUT / n).is_file() for n in made):
        XF.write()
    for name, text in made.items():
        assert (XF.OUT / name).read_bytes().decode("utf-8") == text, f"{name} differs: write it with editor_fixture.write()"


def test_the_editors_steps_never_give_a_plan_the_server_refuses(made):
    doc = json.loads(made["plans.json"])
    assert doc["zones"] == ["Loggia"]
    seen = set()
    for c in doc["cases"]:
        assert c["malformed"] == [], (c["id"], c["malformed"])
        changed = [s for s in c["steps"] if s["changed"]]
        assert len(changed) >= 6, (c["id"], [(s["item"], s["refused"]) for s in c["steps"] if not s["changed"]])
        for s in changed:
            seen.add(s["step"]["op"])
            assert s["malformed"] == [], (c["id"], s["step"], s["malformed"])
    assert seen == KINDS, KINDS - seen


def test_every_plan_broken_on_purpose_is_refused_except_with_a_ticked_zone_type_or_good_furniture(made):
    doc = json.loads(made["plans.json"])
    n = 0
    for c in doc["cases"]:
        for b in c.get("broken") or []:
            n += 1
            if b["name"].startswith("a ticked zone type") or b["name"] in ("furniture well formed", "furniture null", "door details well formed",
                                                                            "door details null"):
                assert b["malformed"] == [], (c["id"], b)
            else:
                assert b["malformed"], (c["id"], b["name"])
    assert n >= 80


def test_the_dense_plan_is_whole():
    from jobs_project import t2core
    b = t2core()["briefs"][XF.DENSE]
    assert XF.dense_fits(b)
    p = XF.plan_dense(b)
    cells = "".join(p["grid"])
    dx = len(p["grid"][0]) - 19   # the columns left of the 19 of the old 19 x 12 outline: 6 cells each to the corridor and the open kitchen
    assert len(p["grid"]) == 12 and dx >= 0 and "#" not in cells
    assert {ch: cells.count(ch) for ch in p["legend"]} == {"h": 46 + 6 * dx, "l": 48, "o": 24 + 6 * dx, "b": 42, "d": 24, "c": 20, "t": 16, "w": 8}
    assert len(p["doors"]) == len(b["default_entrance"]) + 12
