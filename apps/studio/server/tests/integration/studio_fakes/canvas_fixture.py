"""The fixture of the design canvas's drawing tests (H059; apps/studio/web/tests/canvasDraw.test.ts): one floor of option 0 of
the neutral test building T2-core (stc/tests/fixtures/T2-core/export.json, read only) with the building's contour, cores
and support points, her own count of the columns a wall of each floor stands on (`supports.hitOnFloor`), and plans of two
apartments drawn by the server's `stc.serve.studio.designs.drawing` (a living room with an open kitchen beside it, a
bedroom, a bathroom, the entrance). The two apartments are picked by property (`drawn`): the largest apartment of frame
sx -1 (its open kitchen meets the living room on less than two cell sides) and the first other apartment of its floor
whose entrance opens onto two rooms (F2-01 and F2-05 on floor 2 of T2-core; F1-01 and F1-02 on the old test building).

`build()` makes it; `tests/integration/test_studio_furniture.py` checks the file in `apps/studio/web/tests/fixtures/`
equals it. To write it again, run `write()` with `tests/integration/studio_fakes` and `src` on the path
(from the clone).
"""
from __future__ import annotations

import json
from pathlib import Path

from stc import config

from jobs_project import EXPORT, t2core

OUT = config.library_root() / ".." / "apps" / "studio" / "web" / "tests" / "fixtures" / "plans.json"


def plan_rich(b: dict) -> dict:
    """A plan on the brief's outline: above the middle row a living room with an open kitchen on its three left columns,
    below a bedroom with a bathroom on its three left columns and top two rows; the entrance on the default entrance;
    doors living room to bedroom and bedroom to bathroom."""
    rows = b["outline"]["rows"]
    H, W = len(rows), len(rows[0])
    inside = [(x, H - 1 - r) for r, row in enumerate(rows) for x, ch in enumerate(row) if ch == "."]
    ys = sorted({y for _, y in inside})
    mid = ys[len(ys) // 2]
    x0 = min(x for x, _ in inside)
    room = {}
    for (x, y) in inside:
        if y >= mid:
            room[(x, y)] = "k" if x < x0 + 3 else "l"
        else:
            room[(x, y)] = "t" if (x < x0 + 3 and y >= mid - 2) else "b"
    grid = ["".join(room.get((x, H - 1 - r), "#") for x in range(W)) for r in range(H)]
    doors = []
    for s in b.get("default_entrance") or []:
        ax, ay = s
        cells = [(int(ax) - 1, int(ay - 0.5)), (int(ax), int(ay - 0.5))] if float(ax).is_integer() else \
            [(int(ax - 0.5), int(ay) - 1), (int(ax - 0.5), int(ay))]
        c = next((c for c in cells if c in room), None)
        if c is not None:
            doors.append({"room": room[c], "from": "entrance", "at": [ax, ay]})
    for want in (("b", "l"), ("t", "b")):
        for (x, y), r in sorted(room.items()):
            if r == want[0] and room.get((x, y + 1)) == want[1]:
                doors.append({"room": want[0], "from": want[1], "at": [x + 0.5, y + 1]})
                break
            if r == want[1] and room.get((x, y + 1)) == want[0]:
                doors.append({"room": want[0], "from": want[1], "at": [x + 0.5, y + 1]})
                break
    names = {"l": "Living room", "k": "Open kitchen", "b": "Bedroom", "t": "Bathroom"}
    legend = {c: n for c, n in names.items() if c in room.values()}
    return {"shape_id": b["id"], "variant": "A", "concept": f"canvas fixture plan of {b['id']}", "legend": legend, "grid": grid, "doors": doors}


def drawn(data: dict) -> tuple:
    """The two apartments drawn: the largest apartment of frame sx -1 with cells outside its outline
    (`edit_fixture.picks`, `mx`), and the first other apartment of its floor whose rich plan's entrance opens onto two
    rooms."""
    from edit_fixture import picks
    first = picks(data["briefs"])["mx"]
    floor = next(a["floor"] for a in data["apartments"] if a["id"] == first)
    two = lambda b: len({d["room"] for d in plan_rich(b)["doors"] if d["from"] == "entrance"}) == 2   # noqa: E731
    second = next(a["id"] for a in data["apartments"] if a["floor"] == floor and a["id"] != first and two(data["briefs"][a["id"]]))
    return first, second


def build() -> dict:
    from stc.floorplan import drawing as SD
    d = json.loads(EXPORT.read_text(encoding="utf-8"))
    o = d["options"][0]
    data = t2core()
    xy = lambda pts: [[p["x"], p["y"]] for p in pts]   # noqa: E731
    bld = d["building"]
    DRAWN = drawn(data)
    floor = next(a["floor"] for a in data["apartments"] if a["id"] == DRAWN[0])
    fl = next(f for f in o["floors"] if f["floor"] == floor)
    ids = {a["unitId"]: a["id"] for a in data["apartments"] if a["floor"] == fl["floor"]}
    drawings, plans = {}, {}
    for apt in DRAWN:
        plans[apt] = plan_rich(data["briefs"][apt])
        drawings[apt] = SD.drawing(data["briefs"][apt], plans[apt])
    return {"what": f"T2-core option 0 floor {floor + 1} (stc/tests/fixtures/T2-core/export.json, read only) with two plans drawn by stc.serve.studio.designs.drawing; "
                    "written by tests/integration/studio_fakes/canvas_fixture.py",
            "contours": [xy(c["points"]) for c in bld["contours"]],
            "cores": [xy(c["points"]) for c in bld["cores"]],
            "supportPoints": [{"id": p["id"], "x": p["x"], "y": p["y"]} for p in bld["supportPoints"]],
            "floor": {"floor": fl["floor"], "units": [{"id": ids[u["id"]], "rings": [xy(r) for r in u["rings"]]} for u in fl["units"]],
                      "hit": o["supports"]["hitOnFloor"][fl["floor"]]},
            "plans": plans,
            "drawings": drawings}


def text() -> str:
    return json.dumps(build(), indent=1, ensure_ascii=False) + "\n"


def write(path: Path = OUT) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text().encode("utf-8"))
    return path
