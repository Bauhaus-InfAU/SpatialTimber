"""The golden file of the daylight gradient (H152, step D1 of WINDOWS.md;
`apps/studio/web/tests/fixtures/daylight/tryout_s2.json`, which `apps/studio/web/tests/daylight.test.ts` holds the page's rule A
equal to): every apartment's drawing and daylight spaces in it are still what the server's drawing
(`stc_studio.designs.drawing_m2`) and the tools (`stc.floorplan.tools.daylight_spaces`) make of its stored brief and plan
now, and the file is the one the prototype checked (floor 1: 5 designed apartments, 14 spaces, 723 cells).

Written by `tests/integration/studio_fakes/daylight_fixture.py` from a copy of the test project.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import daylight_fixture as DF   # noqa: E402


def test_daylight_golden_file_is_current():
    assert DF.OUT.is_file(), f"missing {DF.OUT}: write it with daylight_fixture.py <project folder>"
    fx = json.loads(DF.OUT.read_text(encoding="utf-8"))
    assert [a["id"] for a in fx["apartments"]] == ["F1-02", "F1-04", "F1-05", "F1-06", "F1-07", "F2-01", "F2-03", "F2-06", "F2-07"]
    f1 = [s for a in fx["apartments"] if a["id"].startswith("F1-") for s in a["spaces"]]
    assert (len(f1), sum(len(s["cells"]) for s in f1)) == (14, 723)
    assert fx["contours"] == [[[-20, -10], [20, -10], [20, 3.75], [-20, 3.75]]]
    for aid, drawing, spaces in DF.expected(fx):
        a = next(x for x in fx["apartments"] if x["id"] == aid)
        assert json.loads(json.dumps(drawing)) == a["drawing"], f"{aid}: the drawing changed"
        assert json.loads(json.dumps(spaces)) == a["spaces"], f"{aid}: the daylight spaces changed"
