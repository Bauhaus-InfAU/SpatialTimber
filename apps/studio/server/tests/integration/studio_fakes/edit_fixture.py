"""The golden files of the architect's interior edits (H064; apps/studio/web/tests/editor/cells.test.ts and editDraw.test.ts): briefs of
option 0 of the neutral test building T2-core (stc/tests/fixtures/T2-core/export.json, read only), as the server's
`edit_open` gives them to the page (`edits.brief_view`), plans on them, and the drawing the server's
`stc.serve.studio.designs.drawing` makes of each plan, with the room areas inside the walls and the panel
(`stc_studio.designs.with_clear_areas`, AP49), which the page's port (`apps/studio/web/src/studio/editDraw.ts`) must equal.
The apartments with a property are picked by it (`picks`); on T2-core option 0 they are F2-01, F1-01, F3-02 and F2-07.

- `drawings.json`: three plans: `mx` (mirrored frame sx -1, cells outside the outline; `canvas_fixture.plan_rich`; a
  door hinged at its high end and opening into `from`, the entrance opening out, AP30, so its drawing carries the doors'
  details of `stc_studio.designs.with_door_details`), `my` (mirrored frame sy -1, cells outside), F1-06 (a full
  rectangle of 14 x 10 cells: a room with a hole and a room of two cells touching at a corner);
- `ops.json`: the briefs and plans the operation tests work on: `top` (a one-room type on a full rectangle, its entrance
  wall the whole top side; the fake job's plan `jobs_project.plan_of`), `three` (an entrance wall of three stretches,
  mirrored frame), and the start plan of each.

`build()` makes them; `tests/integration/test_studio_edits.py` writes them when they are missing and otherwise
checks the files equal what the server makes now.
"""
from __future__ import annotations

import json

from stc import config

from canvas_fixture import plan_rich
from jobs_project import t2core, plan_of

OUT = config.library_root() / ".." / "apps" / "studio" / "web" / "tests" / "fixtures" / "edit"


def _sx_sy(b: dict) -> tuple:
    fr = b["extra"]["canonical_frame"]["value"]
    return fr["sx"], fr["sy"]


def _cells(b: dict) -> int:
    return sum(r.count(".") for r in b["outline"]["rows"])


def picks(briefs: dict) -> dict:
    """The apartments the fixtures need, picked by their property (rebuild R4; the same picks on the old test building
    gave its F1-01, F2-07, F1-04 and F3-03):

    - `mx`: the largest apartment of mirrored frame sx -1 with cells outside its outline;
    - `my`: the largest apartment of mirrored frame sy -1 with cells outside its outline;
    - `three`: the first apartment whose entrance wall has three stretches (a mirrored frame);
    - `mx2`: the second largest apartment of mirrored frame sx -1 with cells outside its outline;
    - `top`: the largest apartment of a one-room type whose outline is a full rectangle with its entrance wall the whole
      top side (8 x 12 cells on both buildings; F1-02 on the old one)."""
    ids = sorted(briefs)
    outside = lambda b: any("#" in r for r in b["outline"]["rows"])   # noqa: E731
    big = lambda pred: sorted((a for a in ids if pred(briefs[a])), key=lambda a: (-_cells(briefs[a]), a))   # noqa: E731
    mx = big(lambda b: _sx_sy(b)[0] == -1 and outside(b))
    my = big(lambda b: _sx_sy(b)[1] == -1 and outside(b))
    three = [a for a in ids if len(briefs[a]["entrance_wall"]) == 3]
    W = lambda b: len(b["outline"]["rows"][0])   # noqa: E731
    top = big(lambda b: b["apartment_type"] == "1r" and all(set(r) == {"."} for r in b["outline"]["rows"])
              and [(s["side"], s["line"], s["from"], s["to"]) for s in b["entrance_wall"]] == [("N", len(b["outline"]["rows"]), 0, W(b))])
    return {"mx": mx[0], "my": my[0], "three": three[0], "mx2": mx[1], "top": top[0]}


def plan_holes(b: dict) -> dict:
    """A living room around a 2 x 2 bathroom (a room with a hole) and a WC of two cells touching at a corner (one room,
    two loops meeting at a point), entered at the default entrance."""
    rows = b["outline"]["rows"]
    H, W = len(rows), len(rows[0])
    inside = [(x, H - 1 - r) for r, row in enumerate(rows) for x, ch in enumerate(row) if ch == "."]
    room = {c: "l" for c in inside}
    cx, cy = W // 2, H // 2
    for c in ((cx, cy), (cx + 1, cy), (cx, cy + 1), (cx + 1, cy + 1)):
        room[c] = "t"
    for c in ((2, 2), (3, 3)):
        room[c] = "w"
    grid = ["".join(room.get((x, H - 1 - r), "#") for x in range(W)) for r in range(H)]
    doors = [{"room": "l", "from": "entrance", "at": list(s)} for s in b.get("default_entrance") or []]
    doors += [{"room": "t", "from": "l", "at": [cx + 0.5, cy]}, {"room": "t", "from": "l", "at": [cx + 1.5, cy]}]
    return {"shape_id": b["id"], "variant": "A", "concept": "edit fixture: a room with a hole", "legend": {"l": "Living room", "t": "Bathroom", "w": "WC"},
            "grid": grid, "doors": doors}


def turned(plan: dict) -> dict:
    """The plan with its first door between rooms hinged at its high end and opening into its `from`, and the entrance
    opening out of the apartment (AP30), on every entry of each."""
    first = next(d for d in plan["doors"] if d["from"] != "entrance")
    doors = []
    for d in plan["doors"]:
        if d["from"] == "entrance":
            d = dict(d, opens="from")
        elif (d["room"], d["from"]) == (first["room"], first["from"]):
            d = dict(d, hinge="high", opens="from")
        doors.append(d)
    return dict(plan, doors=doors)


def build() -> dict:
    from stc.floorplan import drawing as SD
    from stc_studio import designs as DS
    from stc_studio import edits as ED
    briefs = t2core()["briefs"]
    pk = picks(briefs)
    out = {"drawings": {"what": "plans on briefs of T2-core option 0 (stc/tests/fixtures/T2-core/export.json, read only) and their drawing by "
                                "stc.serve.studio.designs.drawing, with the doors' details (stc_studio.designs.with_door_details) and the room areas "
                                "inside the walls (stc_studio.designs.with_clear_areas); "
                                "written by tests/integration/studio_fakes/edit_fixture.py",
                        "cases": []},
           "ops": {"what": "briefs (as edit_open gives them) and plans for the edit operation tests; written by "
                           "tests/integration/studio_fakes/edit_fixture.py", "cases": {}}}
    # F1-06: a full rectangle (14 x 10 cells on T2-core) that holds plan_holes' 2 x 2 bathroom and its WC cells
    for apt, plan in ((pk["mx"], turned(plan_rich(briefs[pk["mx"]]))), (pk["my"], plan_rich(briefs[pk["my"]])), ("F1-06", plan_holes(briefs["F1-06"]))):
        b = briefs[apt]
        out["drawings"]["cases"].append({"apartment": apt, "brief": ED.brief_view(b), "storey": (b.get("position_in_building") or {}).get("storey"),
                                         "plan": plan, "drawing": DS.with_clear_areas(plan, DS.with_door_details(plan, SD.drawing(b, plan)))})
    for apt, plan in ((pk["top"], plan_of(briefs[pk["top"]], "A")), (pk["three"], ED.start_plan(briefs[pk["three"]]))):
        out["ops"]["cases"][apt] = {"brief": ED.brief_view(briefs[apt]), "plan": plan, "start": ED.start_plan(briefs[apt])}
    return out


def texts() -> dict:
    return {f"{k}.json": json.dumps(v, indent=1, ensure_ascii=False) + "\n" for k, v in build().items()}


def write() -> list:
    OUT.mkdir(parents=True, exist_ok=True)
    out = []
    for name, text in texts().items():
        (OUT / name).write_bytes(text.encode("utf-8"))
        out.append(OUT / name)
    return out
