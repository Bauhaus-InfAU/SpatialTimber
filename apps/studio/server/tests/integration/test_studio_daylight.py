"""The golden file of the daylight gradient (H152, step D1 of WINDOWS.md;
`apps/studio/web/tests/fixtures/daylight/tryout_s2.json`, which `apps/studio/web/tests/daylight.test.ts` holds the page's rule A
equal to): every apartment's drawing and daylight spaces in it are still what the server's drawing
(`stc_studio.designs.drawing_m2`) and the tools (`stc.evals.lightspace.light_spaces`) make of its stored brief and plan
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


def test_the_studios_daylight_figures_are_the_archives_on_the_golden_apartments():
    """The same interior in the two tools (the light spaces, `stc.evals.lightspace`): per apartment of the golden file the
    studio's values (`tools.measure_values`: the measure daylight-depth, its places) against the Archive's
    (`stc.archive.interiors.summary_of`): the same dark cells in every room the Archive counts, the same rooms with dark
    floor among them, and the Archive's dark floor is those cells at their whole squares. The studio alone also counts a
    separate kitchen (F2-01's) and weighs each dark cell by its floor inside the walls (AP49)."""
    from stc.archive import interiors as I
    from stc.evals import lightspace as LS
    from stc.floorplan import tools as TL, zones as Z
    fx = json.loads(DF.OUT.read_text(encoding="utf-8"))
    cell = 0.625 * 0.625
    kitchens = {}
    for a in fx["apartments"]:
        brief, plan = a["brief"], a["plan"]
        r = TL.run_measure(brief, plan, Z.load())
        v = TL.measure_values(brief, plan, Z.load(), run=r)
        lt, dd, places = v["letters"], v["values"]["daylight-depth"], v["places"]["dark"]
        arch = I.summary_of(a["id"], {"brief": brief, "plan": plan})
        types = {x["char"]: x["type"] for x in r["meas"]["g"]["rooms"]}
        spaces = [s for s in LS.light_spaces(r) if s["part"] == "dark"]
        both = {lt.get(s["room"], s["room"]) for s in spaces if LS.counted(s, types, LS.ARCHIVE_ROOMS)}
        assert set(arch["dark_rooms"]) == both and set(places["cells"]) == {lt.get(s["room"], s["room"]) for s in spaces}, a["id"]
        assert {k: round(len(places["cells"][k]) * cell, 3) for k in both} == arch["dark_rooms"], a["id"]
        assert arch["dark_m2"] == round(sum(len(places["cells"][k]) for k in both) * cell, 3), a["id"]
        only = sorted(set(places["cells"]) - both)
        assert all(plan["legend"][k] in ("Kitchen", "Open kitchen") for k in only), a["id"]
        if only:
            kitchens[a["id"]] = only
        assert dd["rooms_with_dark_area"] == sum(1 for c in places["cells"].values() if c) == \
            sum(1 for m2 in arch["dark_rooms"].values() if m2 > 0) + sum(1 for k in only if places["cells"][k]), a["id"]
        assert dd["dark_area_m2"] <= sum(len(c) for c in places["cells"].values()) * cell + 1e-9, a["id"]
    assert list(kitchens) == ["F2-01"]
