"""The design sheet's results in the building's orientation (H099; 2026-10-20: "the final result was cropped and
flipped, not properly oriented"). The sheet gives each result plan its drawing placed in the building as the canvas
places it (`designs.proposal_drawing`, through the brief's frame, with the doors' details), and the page draws that
drawing (apps/studio/web/src/ui/SheetPictures.tsx `ResultPic`, tests/sheetPictures.test.ts); the tools' PNG (the plan in its
own grid frame) stays in the sheet, for the agents and as the page's fallback.

Checked for a mirrored apartment of T2-core (the first with sx -1) and a turned one (the first with sx 1, sy 1, with its brief in the job turned half
way round, sx -1 and sy -1): each cell of the plan lies in its room of the drawing where the frame puts it, the rooms
cover the apartment's outline in the building (`outline_drawing` of the same brief) cell for cell, and the PNG is still
listed. Only the fake job agent is used; the project is laid out from option 0 of the T2-core test building's export (read only)
in a temporary folder.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A
from stc_studio import jobs as J
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import sheet as SH

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
# the first apartment with a mirrored frame (sx -1) and the first one drawn as is (sx 1, sy 1), turned by the test below
_FR = {a: b["extra"]["canonical_frame"]["value"] for a, b in JP.t2core()["briefs"].items()}
MIRRORED = next(a for a, f in sorted(_FR.items()) if (f["sx"], f["sy"]) == (-1, 1))
TURNED = next(a for a, f in sorted(_FR.items()) if (f["sx"], f["sy"]) == (1, 1))


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


@pytest.fixture
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp_path)))
    monkeypatch.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
    q = Q.Queue()
    monkeypatch.setattr(J, "QUEUE", q)
    monkeypatch.setattr(q, "submit", lambda out: None)
    p = JP.make_project(tmp_path / "p1", JP.t2core())
    yield p
    q.close()


def inside(pt, rings) -> bool:
    """Even-odd: the point lies inside the rings (outer loops and holes)."""
    x, y = pt
    c = False
    for r in rings:
        for i in range(len(r)):
            (x1, y1), (x2, y2) = r[i], r[(i + 1) % len(r)]
            if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
                c = not c
    return c


def test_results_on_the_sheet_are_drawn_in_the_building_for_a_mirrored_and_a_turned_apartment(env):
    p = env
    d, probs = J.validate_proposal(p, JP.proposal(kind="design", apartments=[MIRRORED, TURNED], instructions="Draw it."))
    assert probs == [], probs
    jid = J.add_proposal(p, d, 1)
    st, _, data = A.call_route("POST", "/api/studio/job_confirm", {}, {"folder": str(p), "job": jid})
    assert st == 200, data
    assert R.run_job(J.job_dir(p, jid))["state"] == "done"
    # the brief of TURNED in the job, turned half way round about the building's origin (rotation 180 degrees)
    bf = J.plan_brief_path(p, f"{jid}/{TURNED}/A")
    b = json.loads(bf.read_text(encoding="utf-8"))
    fr = b["extra"]["canonical_frame"]["value"]
    assert (fr["sx"], fr["sy"]) == (1, 1)
    b["extra"]["canonical_frame"]["value"] = dict(fr, sx=-1, sy=-1)
    bf.write_text(json.dumps(b, indent=1), encoding="utf-8")

    sh = SH.job_sheet(p, jid)
    plans = {x["apartment"]: x for x in sh["result"]["plans"]}
    assert sorted(plans) == sorted([MIRRORED, TURNED])
    seen = {}
    for apt, (sx, sy) in ((MIRRORED, (-1, 1)), (TURNED, (-1, -1))):
        pid = f"{jid}/{apt}/A"
        brief = J.plan_brief(p, pid)
        f = brief["extra"]["canonical_frame"]["value"]
        assert (f["sx"], f["sy"]) == (sx, sy), apt
        G = float(brief.get("grid_m") or 0.625)
        plan = Q.load(J.plan_path(p, pid))
        dr = plans[apt]["drawing"]
        assert dr["placed"] is True and dr["rooms"] and dr["doors"], apt
        rooms = {r["key"]: r for r in dr["rooms"]}
        out = SH.outline_drawing(brief)
        assert out["placed"] is True
        H = len(plan["grid"])
        cells = 0
        for k, row in enumerate(plan["grid"]):
            for x, ch in enumerate(row):
                if ch in "#.":
                    continue
                y = H - 1 - k
                w = (sx * ((x + 0.5) * G + f["ox"]), sy * ((y + 0.5) * G + f["oy"]))
                assert inside(w, rooms[ch]["rings"]), f"{apt}: cell {(x, y)} in room {ch} at {w}"
                assert inside(w, out["rings"]), f"{apt}: cell {(x, y)} on the outline at {w}"
                cells += 1
        # the rooms cover the outline cell for cell (the fake plan fills its outline)
        assert cells == sum(r.count(".") for r in brief["outline"]["rows"]), apt
        assert abs(sum(r["cells"] for r in dr["rooms"]) * G * G - out["area_m2"]) < 0.01, apt
        assert all(r["area_m2"] < r["cells"] * G * G for r in dr["rooms"]), apt          # each room's floor inside the walls (AP49)
        # mirrored: the plan's first column lies right of its second in the building; turned: its lowest row on top
        xs = [x for r in dr["rooms"] for ring in r["rings"] for x, _ in ring]
        ys = [y for r in dr["rooms"] for ring in r["rings"] for _, y in ring]
        assert max(xs) == pytest.approx(sx * f["ox"]) and min(xs) < max(xs), f"{apt}: grid x = 0 at the right"
        if sy < 0:
            assert max(ys) == pytest.approx(-f["oy"]), f"{apt}: grid y = 0 at the top"
        # the tools' PNG stays in the sheet (the plan in its own grid frame), for the agents and as the page's fallback
        pic = plans[apt]["picture"]
        assert pic == {"job": jid, "path": f"plans/{apt}/A.png"} and (J.job_dir(p, jid) / "result" / pic["path"]).is_file(), pic
        seen[apt] = dr
    # the route the page reads gives the same drawings
    st, _, data = A.call_route("POST", "/api/studio/job_sheet", {}, {"folder": str(p), "job": jid})
    assert st == 200
    r = {x["apartment"]: x["drawing"]["rooms"] for x in json.loads(data)["result"]["plans"]}
    assert r == {a: dr["rooms"] for a, dr in seen.items()}
