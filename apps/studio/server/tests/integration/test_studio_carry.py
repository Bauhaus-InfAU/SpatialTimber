"""The rooms that follow a moved apartment wall (EDITOR.md 2.8 and section 5, AP27 point 2, H072): a walls
save with `carry`, the page's plans of the two apartments after the move in world cells and world metres, written here
by hand as the page computes them (the band of cells goes to the growing apartment, each band cell taking the room of
its cell next to the old wall in that row; a door left without its two rooms slides along its line to the nearest
place). The save makes S2 from S1 and, in S2, one design of kind `edit` per carried apartment, measured on the worker
and accepted there, adapted from the design it was carried from; the carried plans pass `edits.malformed` on the new
briefs, fit them and lie where the page put them. A plan with one wrong cell is not carried and named, and that
apartment's design shows faded as before. Apartments with a mirrored frame (`sx` -1, `sy` -1) are carried the same way,
The architect's furniture with them, also where the new brief's frame differs from the old one (F1-03's origin moves with the
band; the shrunk F2-02 is given a mirrored frame by the new derivation). A door whose direction is set by hand keeps its
hinge and opening side (AP30, H083): the page carries both in world terms (the hinge "high" at the higher world
coordinate along the door's wall, "low" at the lower) and the saved plan holds both in its new frame, turned where that
frame mirrors the door's axis, also in the drawing the page gets; an automatic door (AP60, H150) carries none and is
saved without them. A malformed `carry` is refused with nothing written; an unchanged apartment, a design of another apartment
and the same walls saved again carry nothing.

Only the fake job agent (`studio_fakes/fake_job_agent.py`) is started, through the runner's adapter path, to make
the first designs; no real agent is called. The project is laid out from option 0 of the T2-core test building's export (read
only) in a temporary folder; every test works on its own copy.
"""
from __future__ import annotations

import json
import math
import shutil
import sys
from pathlib import Path

import pytest

from stc import config
from stc.floorplan import furniture as FU
from stc_studio import app as A
from stc_studio import designs as DS
from stc_studio import edits as ED
from stc_studio import jobs as J
from stc_studio import project as PJ
from stc_studio import queue as Q
from stc_studio import runner as R
from stc_studio import worker as W

sys.path.insert(0, str(Path(__file__).with_name("studio_fakes")))
import jobs_project as JP   # noqa: E402

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
G = 0.625
APTS = ["F2-05", "F2-06", "F1-03", "F1-04", "F2-02", "F2-03", "F2-04"]
# F2-05 takes the west column of F2-06 (a wall at x = 9.375; both frames +1 +1, before and after)
COLUMN = {"op": "take", "floor": 1, "unit": "f1-240", "cells": [[15, j] for j in range(-16, -4)]}
# F1-03 (frame sx -1) takes the west column of F1-04 (a wall at x = -1.25)
COLUMN_SX = {"op": "take", "floor": 0, "unit": "f0-237", "cells": [[-2, j] for j in range(-16, 6)]}
# F2-04 (frame sy -1, before and after) takes the east column of F2-03 (a wall at x = 0.625, y -2.5 to 3.75)
COLUMN_SY = {"op": "take", "floor": 1, "unit": "f1-239", "cells": [[0, j] for j in range(-4, 6)]}
# F2-03 takes the top row of F2-02 where it lies under F2-03 (a wall at y = -2.5, x -5.625 to 0.625); the shrunk F2-02
# (frame +1 +1) is given sy -1 by the new derivation
ROW_SY = {"op": "take", "floor": 1, "unit": "f1-238", "cells": [[i, -5] for i in range(-9, 1)]}


@pytest.fixture(scope="module", autouse=True)
def routes():
    A.load_routes(ROOT)


def call(path, body):
    st, ctype, data = A.call_route("POST", "/api/studio/" + path, {}, body)
    return st, (json.loads(data) if "json" in ctype else data)


def ok(path, body, status=200):
    st, r = call(path, body)
    assert st == status, r
    return r


def export_doc() -> dict:
    d = json.loads(JP.EXPORT.read_text(encoding="utf-8"))
    return dict(d, options=[d["options"][0]], plans=[], current=None)


@pytest.fixture(scope="module")
def base(tmp_path_factory):
    """S1 with its export, J1 (a fake design for each apartment of APTS, all accepted)."""
    tmp = tmp_path_factory.mktemp("carry")
    release = tmp / "release"
    release.mkdir()
    q = Q.Queue()
    with pytest.MonkeyPatch.context() as mp:
        mp.setenv("STC_STUDIO_JOB_AGENTS", str(JP.write_agents(tmp)))
        mp.setenv("FAKE_JOB_RELEASE", str(release))
        mp.setenv("FAKE_JOB_RECORD", str(tmp / "record.jsonl"))
        mp.delenv("STC_STUDIO_JOB_AGENT_MIN", raising=False)
        mp.setattr(J, "QUEUE", q)
        mp.setattr(q, "submit", lambda out: None)
        p = JP.make_project(tmp / "proj", JP.t2core())
        PJ.write_json(p / "subdivisions" / "S1" / "export.json", export_doc())
        doc, probs = J.validate_proposal(p, JP.proposal(apartments=APTS))
        assert probs == [], probs
        jid = J.add_proposal(p, doc, 1)
        ok("job_confirm", {"folder": str(p), "job": jid})
        st = R.run_job(J.job_dir(p, jid))
        assert st["state"] == "done", st
        ok("accept", {"folder": str(p), "proposals": [f"{jid}/{a}/A" for a in APTS]})
    (release / "all").write_text("go")
    q.close()
    return {"p": p, "j1": jid}


@pytest.fixture
def env(base, tmp_path, monkeypatch):
    p = tmp_path / "proj"
    shutil.copytree(base["p"], p)
    monkeypatch.setenv("STC_STUDIO_WORKER", "inline")
    W.clear()
    yield dict(base, p=p, f=str(p))
    W.wait(timeout=60)
    W.clear()


# --------------------------------------------------------------------------------- the page's carry, by hand --

def frame(b: dict) -> dict:
    return b["extra"]["canonical_frame"]["value"]


def world_cells(b: dict, plan: dict) -> dict:
    """{(i, j): room character} of a plan's cells in the floor's world cells, through the brief's frame."""
    fr = frame(b)
    H = len(plan["grid"])
    out = {}
    for r, row in enumerate(plan["grid"]):
        y = H - 1 - r
        for x, ch in enumerate(row):
            if ch != "#":
                out[(math.floor(fr["sx"] * ((x + 0.5) * G + fr["ox"]) / G), math.floor(fr["sy"] * ((y + 0.5) * G + fr["oy"]) / G))] = ch
    return out


def world_door(b: dict, d: dict) -> dict:
    """A plan's door entry in world metres with its direction set by hand (AP30, AP60) in world terms, as the page
    carries it: both details, the hinge "high" at the higher world coordinate along its wall (the plan's high end turned
    where the frame mirrors that axis: `sy` for a door in a vertical wall, `sx` in a horizontal one), else "low", `opens`
    as written ("room" where only the hinge is); an automatic door (neither detail) none."""
    fr = frame(b)
    ax, ay = d["at"]
    out = {"room": d["room"], "from": d["from"], "at": [round(fr["sx"] * (ax * G + fr["ox"]), 4), round(fr["sy"] * (ay * G + fr["oy"]), 4)]}
    if d.get("hinge") is None and d.get("opens") is None:
        return out
    out["hinge"] = "high" if (d.get("hinge") == "high") != ((fr["sy"] if float(ax).is_integer() else fr["sx"]) < 0) else "low"
    out["opens"] = d.get("opens") or "room"
    return out


def side_cells(at) -> tuple:
    u, v = at[0] / G, at[1] / G
    if abs(u - round(u)) < 1e-9:
        return (round(u) - 1, math.floor(v)), (round(u), math.floor(v))
    return (math.floor(u), round(v) - 1), (math.floor(u), round(v))


def door_fits(m: dict, d: dict) -> bool:
    a, b = side_cells(d["at"])
    if d["from"] == "entrance":
        return sorted([m.get(a) == d["room"], m.get(b) == d["room"]]) == [False, True] and (a not in m or b not in m)
    return {m.get(a), m.get(b)} == {d["room"], d["from"]}


def slide(m: dict, d: dict) -> dict:
    """A door left without its two rooms moved along its line to the nearest place where it has them (lower first),
    automatic again there (AP60: a direction set by hand is dropped)."""
    if door_fits(m, d):
        return d
    a, b = side_cells(d["at"])
    along = (1, 0) if a[1] == b[1] - 1 else (0, 1)          # a horizontal side moves along x, a vertical one along y
    for k in range(1, 40):
        for s in (-k, k):
            e = dict({k: v for k, v in d.items() if k not in ("hinge", "opens")}, at=[round(d["at"][0] + s * along[0] * G, 4), round(d["at"][1] + s * along[1] * G, 4)])
            if door_fits(m, e):
                return e
    raise AssertionError(f"no place for {d}")


def carry_of(p: Path, j1: str, take: dict, grower: str, shrinker: str, step: tuple) -> dict:
    """The page's `carry` of both apartments after `take` (the band: the take's cells in `shrinker`), `step` the
    direction the wall moves (from `grower` into `shrinker`)."""
    out = {}
    briefs = {a: PJ.apartment_brief(p, "S1", a) for a in (grower, shrinker)}
    plans = {a: json.loads(J.plan_path(p, f"{j1}/{a}/A").read_text(encoding="utf-8")) for a in (grower, shrinker)}
    maps = {a: world_cells(briefs[a], plans[a]) for a in (grower, shrinker)}
    band = [tuple(c) for c in take["cells"] if tuple(c) in maps[shrinker]]
    assert band, "the take moves cells"
    for c in band:
        nb = (c[0] - step[0], c[1] - step[1])
        assert nb in maps[grower], (c, nb)
        maps[grower][c] = maps[grower][nb]
        del maps[shrinker][c]
    for a in (grower, shrinker):
        doors = [slide(maps[a], world_door(briefs[a], d)) for d in plans[a]["doors"]]
        assert all(door_fits(maps[a], d) for d in doors), a
        out[a] = {"from": f"{j1}/{a}/A", "legend": plans[a]["legend"], "cells": [[i, j, ch] for (i, j), ch in sorted(maps[a].items())],
                  "doors": doors}
    return out


def turned(carry: dict) -> dict:
    """The carry as the page sends it when the architect had set the doors of the designs it came from by hand (AP30, AP60), in
    world terms, both details: every door between rooms hinged at its lower world end and opening into the room it is
    reached from, the entrance hinged at its higher world end and opening out of the apartment."""
    out = {}
    for a, c in carry.items():
        doors = [dict(d, hinge="high" if d["from"] == "entrance" else "low", opens="from") for d in c["doors"]]
        out[a] = dict(c, doors=doors)
    return out


def plan_hinge(world: str, b: dict, d: dict) -> str:
    """A world hinge in the terms of the plan of brief `b` (turned where its frame mirrors the door's axis)."""
    fr = frame(b)
    return "high" if (world == "high") != ((fr["sy"] if float(d["at"][0]).is_integer() else fr["sx"]) < 0) else "low"


def saved_plan(p: Path, design: str) -> dict:
    return json.loads(J.plan_path(p, design).read_text(encoding="utf-8"))


def carried_world(p: Path, pid: str) -> tuple[dict, list]:
    """A saved plan's cells and doors in world cells and metres, through the brief of its job."""
    jid, apt, _ = J.parse_proposal(pid)
    b = json.loads((J.job_dir(p, jid) / "agent" / "apts" / apt / "brief.json").read_text(encoding="utf-8"))
    plan = json.loads(J.plan_path(p, pid).read_text(encoding="utf-8"))
    return world_cells(b, plan), sorted((world_door(b, d) for d in plan["doors"]), key=json.dumps)


def check_carried(env: dict, r: dict, carry: dict, frm: str = "S1") -> dict:
    """Every carried apartment: one done edit job in the new subdivision, accepted there, adapted from its source, its
    plan malformed-free on the new brief, fitting, and lying where the page put it."""
    p, j1, sid = env["p"], env["j1"], r["id"]
    got = {x["apartment"]: x for x in r["carried"]}
    assert sorted(got) == sorted(carry) and r["not_carried"] == []
    st = DS.read_state(p, sid)["apartments"]
    for apt, c in carry.items():
        x = got[apt]
        jid = x["job"]
        assert x["design"] == f"{jid}/{apt}/A" and J.job_state(p, jid) == "done", x
        job = J.load_job(p, jid)
        assert job["kind"] == "edit" and job["subdivision"] == sid and job["accept_when_done"] is True
        assert job["title"] == f"The architect's edit of {apt}, carried to {sid}"
        assert job["apartments"] == [{"id": apt, "start": "carried", "base": c["from"], "outline_key": PJ.outline_key(PJ.apartment_brief(p, sid, apt))}]
        other = next(a for a in carry if a != apt) if len(carry) > 1 else None
        if other:
            assert job["summary"] == f"Carried from {j1}-A when the wall to {other} moved ({sid} from {frm}).", job["summary"]
        lay = json.loads(J.plan_path(p, x["design"]).read_text(encoding="utf-8"))
        assert lay["adapted_from"] == c["from"] and lay["shape_id"] == f"{sid}-{apt}" and lay["variant"] == f"{jid}-A"
        assert ED.malformed(PJ.apartment_brief(p, sid, apt), lay) == []
        assert DS.fit_of(p, x["design"], sid, apt) == {"fits": True, "why": None, "outline_key": PJ.outline_key(PJ.apartment_brief(p, sid, apt))}
        cells, doors = carried_world(p, x["design"])
        assert cells == {(i, j): ch for i, j, ch in c["cells"]}, apt
        assert doors == sorted(c["doors"], key=json.dumps), apt
        # accepted in the new subdivision, the source design in its history
        e = st[apt]
        assert e["accepted"]["proposal"] == x["design"] and e["history"][-1]["proposal"] == c["from"]
        assert json.loads((J.job_dir(p, jid) / "edits.json").read_text(encoding="utf-8"))["accept"]["accepted"] is True
        for k in ("measures", "check", "values", "design"):
            assert J.plan_path(p, x["design"], k).is_file(), k
    return got


# ------------------------------------------------------------------------------------------------------ the tests --

def test_a_column_taken_across_a_wall_carries_both_designs_into_S2(env):
    p, f, j1 = env["p"], env["f"], env["j1"]
    carry = carry_of(p, j1, COLUMN, "F2-05", "F2-06", (1, 0))
    n1 = len(carry["F2-05"]["cells"])
    r = ok("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN], "carry": carry})
    assert (r["id"], r["from"]) == ("S2", "S1") and sorted(r["outline_changed"]) == ["F2-05", "F2-06"]
    got = check_carried(env, r, carry)
    # the designs list of S2: the carried design accepted and fitting, the design it came from not fitting (faded)
    d = ok("designs", {"folder": f, "subdivision": "S2"})["apartments"]
    for apt in ("F2-05", "F2-06"):
        assert d[apt]["accepted"]["proposal"] == got[apt]["design"] and d[apt]["fits"] is True
        rows = {x["id"]: x for x in d[apt]["designs"]}
        assert rows[got[apt]["design"]]["fits"] is True and rows[got[apt]["design"]]["edited_from"] == f"{j1}/{apt}/A"
        assert rows[f"{j1}/{apt}/A"]["fits"] is False
        assert d[apt]["designs"][0]["id"] == got[apt]["design"], "the carried design on top"
    # F2-05 grew by the band, its rooms grew into it; F2-06's door slid along its line
    lay = json.loads(J.plan_path(p, got["F2-05"]["design"]).read_text(encoding="utf-8"))
    assert sum(ch not in "#" for row in lay["grid"] for ch in row) == n1
    src4 = json.loads(J.plan_path(p, f"{j1}/F2-06/A").read_text(encoding="utf-8"))
    assert [world_door(PJ.apartment_brief(p, "S1", "F2-06"), x) for x in src4["doors"]] != carry["F2-06"]["doors"], "a door slid"
    # S1 is as it was: its designs fit there
    d1 = ok("designs", {"folder": f, "subdivision": "S1"})["apartments"]
    assert d1["F2-05"]["accepted"]["proposal"] == f"{j1}/F2-05/A" and d1["F2-05"]["fits"] is True
    # the carried apartments do not count as not fitting: in the answer, the subdivision's record and its words
    assert r["not_fitting"] == []
    ed = PJ.subdivision(p, "S2")["edited"]
    assert ed["not_fitting"] == [] and ed["not_carried"] == []
    assert ed["carried"] == [{"apartment": a, "design": got[a]["design"]} for a in ("F2-05", "F2-06")]
    assert ed["words"] == ("F2-05, F2-06 changed their outlines; the designs of F2-05, F2-06 followed the moved walls "
                           "(carried as the architect's edits, accepted once measured)")
    # the orchestrator reads it so: the walls edit, and each carried design accepted without the architect's click
    ev = " ".join(J.events_since(p, None))
    assert f"The architect edited the subdivision: S2 from S1; {ed['words']}. S2 is a subdivision of its own" in ev
    assert "no longer fit" not in ev
    for apt in ("F2-05", "F2-06"):
        assert f"The architect's walls edit (S2 from S1) carried their design of {apt} (from {j1}-A) into S2 as {got[apt]['job']}: " \
               f"design {got[apt]['design']}, checked by the tools" in ev
    assert ev.count("it is accepted in S2 automatically once measured, without their click.") == 2
    assert "accepted only by their click" not in ev
    from stc_studio import view as VW
    assert "followed the moved walls" in VW.project_md(p, PJ.load(p), "S2") and "no longer fit" not in VW.project_md(p, PJ.load(p), "S2")
    sh = ok("job_sheet", {"folder": f, "job": got["F2-06"]["job"]})
    assert sh["head"]["kind"] == "edit" and sh["result"]["plans"][0]["fits"] is True and sh["inputs"]["edit"]["from"] == f"{j1}/F2-06/A"


def test_a_plan_with_one_wrong_cell_is_not_carried_and_its_design_shows_faded(env):
    p, f, j1 = env["p"], env["f"], env["j1"]
    carry = carry_of(p, j1, COLUMN, "F2-05", "F2-06", (1, 0))
    wrong = dict(carry["F2-06"], cells=carry["F2-06"]["cells"] + [[15, -10, "l"]])    # a cell F2-05 took
    before = set(J.job_ids(p))
    r = ok("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN], "carry": {"F2-05": carry["F2-05"], "F2-06": wrong}})
    assert r["id"] == "S2"
    assert r["not_carried"] == [{"apartment": "F2-06", "why": "1 cell of the plan lies outside its new outline"}]
    assert [x["apartment"] for x in r["carried"]] == ["F2-05"]
    assert set(J.job_ids(p)) - before == {r["carried"][0]["job"]}, "one design carried, none for F2-06"
    # only the apartment not carried stays not fitting, with the reason it was not carried
    assert r["not_fitting"] == ["F2-06"]
    ed = PJ.subdivision(p, "S2")["edited"]
    assert ed["not_fitting"] == ["F2-06"] and ed["not_carried"] == r["not_carried"]
    assert ed["words"] == ("F2-05, F2-06 changed their outlines; the design of F2-05 followed the moved walls (carried as the architect's "
                           "edit, accepted once measured); the accepted design of F2-06 no longer fits (shown faded; adapt through a "
                           "job or choose another); F2-06 not carried: 1 cell of the plan lies outside its new outline")
    assert ed["words"] in " ".join(J.events_since(p, None))
    d = ok("designs", {"folder": f, "subdivision": "S2"})["apartments"]
    assert d["F2-06"]["accepted"]["proposal"] == f"{j1}/F2-06/A" and d["F2-06"]["fits"] is False, "shown faded as before"
    assert [x["id"] for x in d["F2-06"]["designs"]] == [f"{j1}/F2-06/A"]
    assert d["F2-05"]["fits"] is True
    # one cell missing, two rooms on one cell, a door off the cell sides, a frame the page could not match
    brief = PJ.apartment_brief(p, "S2", "F2-06")
    from stc_studio import subedit as SE
    c = carry["F2-06"]
    assert SE.carried_plan(brief, dict(c, cells=c["cells"][1:]))[1] == "1 cell of its new outline has no room"
    i, j, ch = c["cells"][0]
    assert SE.carried_plan(brief, dict(c, cells=c["cells"] + [[i, j, "z" if ch != "z" else "y"]]))[1] == f"two rooms on the cell ({i}, {j})"
    door = dict(c["doors"][0], at=[c["doors"][0]["at"][0] + 0.1, c["doors"][0]["at"][1]])
    assert SE.carried_plan(brief, dict(c, doors=[door]))[1] == "door 1 is not on a cell side of its new grid"
    off = json.loads(json.dumps(brief))
    off["extra"]["canonical_frame"]["value"]["ox"] += 0.3
    assert SE.carried_plan(off, c)[1] == "its new outline is not on the floor's 0.625 m grid"
    assert SE.carried_plan(brief, c)[1] is None


def test_an_apartment_with_frame_sx_minus_1_is_carried_with_the_architects_furniture(env):
    p, f, j1 = env["p"], env["f"], env["j1"]
    b13 = PJ.apartment_brief(p, "S1", "F1-03")
    assert frame(b13)["sx"] == -1 and frame(PJ.apartment_brief(p, "S1", "F1-04"))["sx"] == 1
    carry = carry_of(p, j1, COLUMN_SX, "F1-03", "F1-04", (1, 0))
    plan13 = json.loads(J.plan_path(p, f"{j1}/F1-03/A").read_text(encoding="utf-8"))
    ch = next(iter(plan13["legend"]))
    piece = {"name": "Table", "lines": [{"closed": True, "points": [[0.8, 1.0], [1.9, 1.0], [1.9, 1.7], [0.8, 1.7]]}]}
    world = FU.to_world(b13, [piece])
    carry["F1-03"]["furniture"] = {"format": ED.FURNITURE_FORMAT, "rooms": {ch: world}}
    r = ok("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN_SX], "carry": carry})
    got = check_carried(env, r, carry)
    b2 = PJ.apartment_brief(p, r["id"], "F1-03")
    lay = json.loads(J.plan_path(p, got["F1-03"]["design"]).read_text(encoding="utf-8"))
    assert lay["furniture"]["format"] == ED.FURNITURE_FORMAT and list(lay["furniture"]["rooms"]) == [ch]
    assert FU.to_world(b2, lay["furniture"]["rooms"][ch]) == world, "The architect's piece stays where it stood in the building"
    # the new outline has its own frame (still mirrored, its origin moved by the band), so the piece's plan metres change
    assert frame(b2)["sx"] == -1 and frame(b2) != frame(b13)
    assert lay["furniture"]["rooms"][ch] == FU.to_plan(b2, world) != [piece]


def test_an_apartment_with_frame_sy_minus_1_is_carried(env):
    p, f, j1 = env["p"], env["f"], env["j1"]
    # F2-04 (sy -1) grows into F2-03 and keeps its mirrored frame
    assert frame(PJ.apartment_brief(p, "S1", "F2-04"))["sy"] == -1 and frame(PJ.apartment_brief(p, "S1", "F2-03"))["sy"] == 1
    carry = carry_of(p, j1, COLUMN_SY, "F2-04", "F2-03", (-1, 0))
    r = ok("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN_SY], "carry": carry})
    assert sorted(r["outline_changed"]) == ["F2-03", "F2-04"]
    check_carried(env, r, carry)
    assert frame(PJ.apartment_brief(p, r["id"], "F2-04"))["sy"] == -1
    # the shrunk F2-02 is given a mirrored frame by the new derivation: the plan is still carried cell for cell
    assert frame(PJ.apartment_brief(p, "S1", "F2-02"))["sy"] == 1
    carry = carry_of(p, j1, ROW_SY, "F2-03", "F2-02", (0, -1))
    r = ok("walls_save", {"folder": f, "from": "S1", "ops": [ROW_SY], "carry": carry})
    assert sorted(r["outline_changed"]) == ["F2-02", "F2-03"]
    check_carried(env, r, carry)
    assert frame(PJ.apartment_brief(p, r["id"], "F2-02"))["sy"] == -1


def test_turned_doors_keep_their_hinge_and_opening_side_through_a_mirrored_frame_sx(env):
    p, f, j1 = env["p"], env["f"], env["j1"]
    plain_carry = carry_of(p, j1, COLUMN_SX, "F1-03", "F1-04", (1, 0))
    assert all("hinge" not in x and "opens" not in x for c in plain_carry.values() for x in c["doors"]), "the fake designs' doors are automatic"
    carry = turned(plain_carry)
    # F1-03 (sx -1): its door between the living room and the bedroom lies in a horizontal wall, so its world low end
    # is the plan's high end
    d13 = [x for x in carry["F1-03"]["doors"] if x["from"] != "entrance"]
    assert d13 and all(x["hinge"] == "low" and x["opens"] == "from" for x in d13), d13
    r = ok("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN_SX], "carry": carry})
    got = check_carried(env, r, carry)    # the saved plans' doors in world terms equal the carry's, details included
    b13 = PJ.apartment_brief(p, r["id"], "F1-03")
    assert frame(b13)["sx"] == -1
    for apt in ("F1-03", "F1-04"):
        b = PJ.apartment_brief(p, r["id"], apt)
        doors = saved_plan(p, got[apt]["design"])["doors"]
        inner = [x for x in doors if x["from"] != "entrance"]
        ent = [x for x in doors if x["from"] == "entrance"]
        assert inner and all(x.get("hinge") == plan_hinge("low", b, x) and x.get("opens") == "from" for x in inner), (apt, inner)
        assert ent and all(x.get("hinge") == plan_hinge("high", b, x) and x.get("opens") == "from" for x in ent), (apt, ent)
    assert all(x["hinge"] == "high" for x in saved_plan(p, got["F1-03"]["design"])["doors"] if x["from"] != "entrance"), "sx -1: turned"
    # the page's drawing of the accepted design draws them so (designs.with_door_details)
    dr = ok("designs", {"folder": f, "subdivision": r["id"]})["apartments"]["F1-03"]["drawing"]
    assert dr["doors"] and all(x.get("opens") == "from" for x in dr["doors"]), dr["doors"]
    assert any(x.get("hinge") == "high" for x in dr["doors"] if not x.get("entrance")), dr["doors"]


def test_turned_doors_keep_their_hinge_and_opening_side_where_the_new_frame_turns_sy(env):
    p, f, j1 = env["p"], env["f"], env["j1"]
    carry = turned(carry_of(p, j1, COLUMN_SY, "F2-04", "F2-03", (-1, 0)))
    r = ok("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN_SY], "carry": carry})
    got = check_carried(env, r, carry)
    # F2-04 (sy -1): its entrance lies in a vertical wall, so its world hinge "high" is the plan's low end (written)
    assert frame(PJ.apartment_brief(p, r["id"], "F2-04"))["sy"] == -1
    ent = [x for x in carry["F2-04"]["doors"] if x["from"] == "entrance"]
    assert ent and all(x.get("hinge") == "high" and float(x["at"][0] / G).is_integer() for x in ent), ent
    doors = saved_plan(p, got["F2-04"]["design"])["doors"]
    assert all(x["hinge"] == "low" and x["opens"] == "from" for x in doors if x["from"] == "entrance"), doors
    # F2-02 is given sy -1 by the new derivation (it had +1): a door in a vertical wall has its hinge turned by the new
    # frame, one in a horizontal wall not; a value of neither kind is kept for edits.malformed to name; a door set by
    # hand gets both details, an automatic door (neither) none
    carry = turned(carry_of(p, j1, ROW_SY, "F2-03", "F2-02", (0, -1)))
    r = ok("walls_save", {"folder": f, "from": "S1", "ops": [ROW_SY], "carry": carry})
    check_carried(env, r, carry)
    from stc_studio import subedit as SE
    b2 = PJ.apartment_brief(p, r["id"], "F2-02")
    assert frame(PJ.apartment_brief(p, "S1", "F2-02"))["sy"] == 1 and frame(b2)["sy"] == -1
    c = carry["F2-02"]
    i, j, _ = c["cells"][0]
    vertical = {"room": "l", "from": "b", "at": [round(i * G, 4), round((j + 0.5) * G, 4)]}
    horizontal = {"room": "l", "from": "b", "at": [round((i + 0.5) * G, 4), round(j * G, 4)]}
    for door, sign in ((vertical, frame(b2)["sy"]), (horizontal, frame(b2)["sx"])):
        for world in (None, "low", "high"):
            plan, why = SE.carried_plan(b2, dict(c, doors=[dict(door, **({"hinge": world} if world else {}), opens="room")]))
            assert why is None, why
            high = ((world or "low") == "high") != (sign < 0)
            assert plan["doors"][0] == {"room": "l", "from": "b", "at": plan["doors"][0]["at"], "hinge": "high" if high else "low", "opens": "room"}, (door, world)
            plan, why = SE.carried_plan(b2, dict(c, doors=[dict(door, **({"hinge": world} if world else {}))]))
            assert why is None, why
            want = {"room": "l", "from": "b", "at": plan["doors"][0]["at"]}
            assert plan["doors"][0] == (dict(want, hinge="high" if high else "low", opens="room") if world else want), (door, world)
    plan, why = SE.carried_plan(b2, dict(c, doors=[dict(vertical, hinge="up", opens="out")]))
    assert why is None and (plan["doors"][0]["hinge"], plan["doors"][0]["opens"]) == ("up", "out")
    probs = ED.malformed(b2, plan)
    assert "door 1 has the hinge 'up': \"low\" or \"high\"" in probs and "door 1 opens to 'out': \"room\" or \"from\"" in probs, probs


def test_a_malformed_carry_is_refused_with_nothing_written_and_others_are_not_carried(env):
    p, f, j1 = env["p"], env["f"], env["j1"]
    carry = carry_of(p, j1, COLUMN, "F2-05", "F2-06", (1, 0))
    before = sorted(x.relative_to(p).as_posix() for x in p.rglob("*") if x.is_file())
    for bad, words in ((["F2-05"], "carry maps an apartment"), ({"F2-05": dict(carry["F2-05"], cells=[[0, 0]])}, "a cell is [i, j, <char>]"),
                       ({"F2-05": dict(carry["F2-05"], **{"from": None})}, "from must name the design"),
                       ({"F2-05": dict(carry["F2-05"], doors=[{"room": "l", "from": "b", "at": [0, "x"]}])}, "a door is"),
                       ({"F2-05": dict(carry["F2-05"], legend={})}, "legend must map"),
                       ({"../x": carry["F2-05"]}, "bad apartment id")):
        st, e = call("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN], "carry": bad})
        assert st == 400 and words in e["error"], (bad, e)
    assert sorted(x.relative_to(p).as_posix() for x in p.rglob("*") if x.is_file()) == before, "nothing written"
    # an unchanged apartment, a design of another apartment, a source that does not fit: not carried, named
    plan02 = carry_of(p, j1, ROW_SY, "F2-03", "F2-02", (0, -1))["F2-02"]
    r = ok("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN],
                          "carry": {"F2-02": plan02, "F2-05": dict(carry["F2-05"], **{"from": f"{j1}/F2-06/A"}), "F2-06": carry["F2-06"]}})
    why = {x["apartment"]: x["why"] for x in r["not_carried"]}
    assert why["F2-02"] == "its outline did not change, so its design still fits"
    assert why["F2-05"].startswith(f"{j1}/F2-06/A is no design of F2-05 that fits it in S1")
    assert [x["apartment"] for x in r["carried"]] == ["F2-06"]
    # the same walls again: S2 becomes current, nothing is carried
    again = ok("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN], "carry": carry})
    assert again["again"] is True and again["carried"] == []
    assert {x["apartment"] for x in again["not_carried"]} == {"F2-05", "F2-06"}
    # without carry the answer says so and nothing follows, as in S3 before
    r3 = ok("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN_SX]})
    assert r3["carried"] == [] and r3["not_carried"] == []


# ------------------------------------------------- drawing format 2 carried (P3 of docs/open_walls.md, H120) --

def world_side(b: dict, at) -> tuple:
    """A plan's side midpoint (grid units) in world metres, through the brief's frame."""
    fr = frame(b)
    return (round(fr["sx"] * (at[0] * G + fr["ox"]), 4), round(fr["sy"] * (at[1] * G + fr["oy"]), 4))


def plan_side(b: dict, xy) -> list:
    """A world side midpoint (metres) in the plan's grid units, through the brief's frame (as `subedit.carried_plan`)."""
    fr = frame(b)
    v = [(fr["sx"] * xy[0] - fr["ox"]) / G, (fr["sy"] * xy[1] - fr["oy"]) / G]
    return [int(q) if float(q).is_integer() else q for q in (round(x * 2) / 2 for x in v)]


def test_a_plan_with_an_open_piece_and_a_free_wall_is_carried_its_pieces_follow_the_moved_wall_and_are_named(env):
    """F2-05 with a room line and a free-standing wall, each one side next to the wall F2-05 moves into F2-06 (a design
    of the architect's, drawing format 2, saved and accepted in S1): carried, both pieces follow the wall through the band (as
    the page's floor model carries them, `floor.ts` settleLists), the carry's words in the carried design's summary and
    in its edits.json; a carried piece off the cell sides, or one lying where it may not, keeps the design from being
    carried, named."""
    p, f, j1 = env["p"], env["f"], env["j1"]
    b3 = PJ.apartment_brief(p, "S1", "F2-05")
    src = saved_plan(p, f"{j1}/F2-05/A")
    m = world_cells(b3, src)
    doors = {tuple(world_side(b3, d["at"])) for d in src["doors"]}
    col = sorted(j for (i, j) in m if i == 14 and -16 < j < -4)
    # in F2-05's column next to the wall: a side between two rooms (the room line) and one inside a room (the free wall)
    pair = next(j for j in col if (14, j - 1) in m and m[(14, j - 1)] != m[(14, j)] and (14.5 * G, j * G) not in doors)
    same = next(j for j in col if (14, j - 1) in m and m[(14, j - 1)] == m[(14, j)] and abs(j - pair) > 1)
    rooms = sorted([m[(14, pair - 1)], m[(14, pair)]])
    plan = dict(src, open=[{"rooms": rooms, "at": plan_side(b3, (14.5 * G, pair * G))}],
                walls=[{"room": m[(14, same)], "at": plan_side(b3, (14.5 * G, same * G))}])
    assert ED.malformed(b3, plan) == [], ED.malformed(b3, plan)
    s = ED.save(p, "S1", "F2-05", f"{j1}/F2-05/A", plan, [])
    W.wait(timeout=120)
    assert J.job_state(p, s["job"]) == "done", s
    ok("accept", {"folder": f, "proposals": [s["design"]], "subdivision": "S1"})
    # the page's carry: F2-05 from its new design, F2-06 as before; F2-05's pieces copied into the band side by side
    carry = carry_of(p, j1, COLUMN, "F2-05", "F2-06", (1, 0))
    words = [f"the room line between the {src['legend'][rooms[0]].lower()} and the {src['legend'][rooms[1]].lower()} follows the "
             "moved wall (0.63 m longer)", f"the free-standing wall in the {src['legend'][m[(14, same)]].lower()} follows the moved wall (0.63 m longer)"]
    c3 = dict(carry["F2-05"], **{"from": s["design"]},
              open=[{"rooms": rooms, "at": [14.5 * G, pair * G]}, {"rooms": rooms, "at": [15.5 * G, pair * G]}],
              walls=[{"room": m[(14, same)], "at": [14.5 * G, same * G]}, {"room": m[(14, same)], "at": [15.5 * G, same * G]}],
              notes=words)
    r = ok("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN], "carry": {"F2-05": c3, "F2-06": carry["F2-06"]}})
    assert r["not_carried"] == [], r["not_carried"]
    got = {x["apartment"]: x for x in r["carried"]}
    d3 = got["F2-05"]["design"]
    lay = saved_plan(p, d3)
    b3n = json.loads((J.job_dir(p, got["F2-05"]["job"]) / "agent" / "apts" / "F2-05" / "brief.json").read_text(encoding="utf-8"))
    assert sorted(tuple(world_side(b3n, e["at"])) for e in lay["open"]) == sorted(tuple(e["at"]) for e in c3["open"]), lay["open"]
    assert all(e["rooms"] == rooms for e in lay["open"])
    assert sorted(tuple(world_side(b3n, e["at"])) for e in lay["walls"]) == sorted(tuple(e["at"]) for e in c3["walls"]), lay["walls"]
    assert ED.malformed(PJ.apartment_brief(p, "S2", "F2-05"), lay) == []
    job = J.load_job(p, got["F2-05"]["job"])
    assert job["summary"] == f"Carried from {s['variant']} when the wall to F2-06 moved (S2 from S1); {words[0]}; {words[1]}.", job["summary"]
    assert json.loads((J.job_dir(p, got["F2-05"]["job"]) / "edits.json").read_text(encoding="utf-8"))["carried"]["notes"] == words
    st = DS.read_state(p, "S2")["apartments"]["F2-05"]
    assert st["accepted"]["proposal"] == d3
    dr = ok("designs", {"folder": f, "subdivision": "S2"})["apartments"]["F2-05"]["drawing"]
    assert dr["room_lines"] and dr["free_walls"], "drawn with its lists in S2"
    # F2-06 (no lists) is carried as before: no lists, the summary without words
    lay4 = saved_plan(p, got["F2-06"]["design"])
    assert "open" not in lay4 and "walls" not in lay4
    assert J.load_job(p, got["F2-06"]["job"])["summary"] == f"Carried from {j1}-A when the wall to F2-05 moved (S2 from S1)."
    # a carried piece off the cell sides is named; one lying where it may not keeps the design from being carried
    from stc_studio import subedit as SE
    brief = PJ.apartment_brief(p, "S2", "F2-05")
    off = dict(c3, walls=[dict(c3["walls"][0], at=[c3["walls"][0]["at"][0] + 0.1, c3["walls"][0]["at"][1]])])
    assert SE.carried_plan(brief, off)[1] == "free-standing wall 1 is not on a cell side of its new grid"
    pl, why = SE.carried_plan(brief, dict(c3, open=[{"rooms": rooms, "at": c3["walls"][0]["at"]}]))
    assert why is None and any("open 1" in x for x in ED.malformed(brief, pl)), ED.malformed(brief, pl)
    with pytest.raises(ED.EditError, match="the plan does not fit the new outline: open 1"):
        ED.save_carried(p, "S2", "F2-05", s["design"], pl, "S1")
    for bad in ({"open": [{"rooms": ["a"], "at": [0, 0]}]}, {"walls": [{"room": 3, "at": [0, 0]}]}, {"notes": [7]}):
        st_, ans = call("walls_save", {"folder": f, "from": "S1", "ops": [COLUMN], "carry": {"F2-05": dict(c3, **bad)}})
        assert st_ != 200, ans
