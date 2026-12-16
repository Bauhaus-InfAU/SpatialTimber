"""The golden file of the daylight gradient (H152, D1 of WINDOWS.md; apps/studio/web/tests/daylight.test.ts):
floors 1 and 2 of the test project (subdivision S2 of the try-out project, the floor of the H151 prototype: open kitchens,
a separate kitchen, halls, studios, loggias), each designed apartment with the brief its plan was measured on, the plan,
the drawing the page gets (`stc_studio.designs.drawing_m2`) and the light spaces exactly as the tools form them
(`stc.evals.lightspace.light_spaces` on `stc.floorplan.tools.daylight_spaces`, the spaces of the measure daylight-depth and
of the Apartment Archive: zones out, an open kitchen merged into the room it opens onto, the window model of
facade runs of at least 1.25 m, every facade run for a hall, `metrics.visible_distance`), in the world metres of the
canvas: per space its room (the plan's key), part, cells (world cell indices), windows and the distance of each cell centre
to the nearest window point it sees (null: none). The building's contour comes along, so the page's own facade rule (a
room's side to the outside of the contour or to a loggia) is tested against the briefs' facade.

`build(project)` makes it from a project folder (the try-out project's copy; the plans are stored in the file, so the
file alone is the fixture); `expected(fx)` recomputes every apartment's spaces and drawing from the stored brief and plan
with the master zone list, and `tests/integration/test_studio_daylight.py` checks the file holds them. To write it
again: `python daylight_fixture.py <project folder>` with `tests/integration/studio_fakes` and `src` on the path.
"""
from __future__ import annotations

import json
import math
import os
import sys
from pathlib import Path

os.environ.setdefault("STC_STUDIO_WORKER", "inline")

from stc import config

OUT = config.library_root() / ".." / "apps" / "studio" / "web" / "tests" / "fixtures" / "daylight" / "tryout_s2.json"
SID = "S2"
FLOORS = ("F1", "F2")
G = 0.625


def _letters(r: dict) -> dict:
    from stc_studio import edits as ED
    return ED._letters(r)


def spaces_of(brief: dict, plan: dict) -> list:
    """The daylight spaces of a plan on its brief as the tools form them, in the world (the brief's canonical frame):
    room (the plan's key), part, merged (plan keys of the open kitchens merged into it), cells [[i, j]] (world cell
    indices, sorted), windows [[a, b]] (world metres), dist (per cell, metres to the nearest window point seen; null for
    none)."""
    from stc.evals import lightspace as LS
    from stc.floorplan import tools as TL, zones as Z
    from stc.floorplan import drawing as SD
    r = TL.run_measure(brief, plan, Z.load())
    lt = _letters(r)
    fr = SD._frame(brief)

    def W(x, y):
        return [round(fr["sx"] * (x * G + fr["ox"]), 4), round(fr["sy"] * (y * G + fr["oy"]), 4)]

    def cell(c):
        x, y = W(c[0] + 0.5, c[1] + 0.5)
        return [int(math.floor(x / G)), int(math.floor(y / G))]
    out = []
    for sp in LS.light_spaces(r):
        cells = [(cell(c), sp["dist"][c]) for c in sp["cells"]]
        cells.sort(key=lambda x: (x[0][0], x[0][1]))
        out.append({"room": lt.get(sp["room"], sp["room"]), "part": sp["part"],
                    "merged": sorted(lt.get(c2, c2) for c2, h in sp["merged"].items() if h == sp["room"]),
                    "cells": [c for c, _ in cells],
                    "windows": [[W(a[0] / G, a[1] / G), W(b[0] / G, b[1] / G)] for a, b in sp["windows"]],
                    "dist": [None if v == math.inf else round(v, 6) for _, v in cells]})
    out.sort(key=lambda s: s["room"])
    return out


def drawing_of(brief: dict, plan: dict) -> dict:
    from stc_studio import designs as DN
    return DN.drawing_m2(brief, plan)


def build(project) -> dict:
    from stc_studio import jobs as J
    P = Path(project)
    st = json.loads((P / "subdivisions" / SID / "state.json").read_text(encoding="utf-8"))
    pj = json.loads((P / "project.json").read_text(encoding="utf-8"))
    shapes = pj["buildings"][0]["building"]["shapes"]
    apts = []
    for aid in sorted(st["apartments"]):
        if not aid.split("-")[0] in FLOORS:
            continue
        acc = ((st["apartments"].get(aid) or {}).get("accepted") or {}).get("proposal")
        if not acc:
            continue
        brief = J.plan_brief(P, acc)
        plan = json.loads(Path(J.plan_path(P, acc)).read_text(encoding="utf-8"))
        apts.append({"id": aid, "proposal": acc, "brief": brief, "plan": plan, "drawing": drawing_of(brief, plan), "spaces": spaces_of(brief, plan)})
    return {"what": "Floors 1 and 2 of the test project (try-out copy, subdivision S2) for the daylight gradient (H152, WINDOWS.md D1): "
                    "per designed apartment the brief and plan, the page's drawing (stc_studio.designs.drawing_m2) and the light "
                    "spaces of stc.evals.lightspace.light_spaces in world metres (cells as world cell indices, dist per cell, null: "
                    "no window seen); written by tests/integration/studio_fakes/daylight_fixture.py",
            "grid_m": G,
            "contours": [[[q["x"], q["y"]] for q in s["points"]] for s in shapes if s.get("kind") == "contour"],
            "apartments": apts}


def expected(fx: dict) -> list:
    """Every apartment's drawing and spaces made again from its stored brief and plan: [(id, drawing, spaces)]."""
    return [(a["id"], drawing_of(a["brief"], a["plan"]), spaces_of(a["brief"], a["plan"])) for a in fx["apartments"]]


def write(project) -> Path:
    fx = build(project)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(json.dumps(fx, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    return OUT


if __name__ == "__main__":
    p = write(sys.argv[1])
    fx = json.loads(p.read_text(encoding="utf-8"))
    for a in fx["apartments"]:
        print(a["id"], [(s["room"], s["part"], len(s["cells"]), len(s["windows"])) for s in a["spaces"]])
    print("written", p, p.stat().st_size, "bytes")
