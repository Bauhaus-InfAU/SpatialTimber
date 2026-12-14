"""Where the furniture fits (H193, T021): the smallest rectangles of grid squares in which the furniture program places
every piece of a room type, per apartment type. Writes `src/stc/floorplan/furniture_sizes.json`, which `cells.py` reads.

    python tools/furniture_sizes.py [--max 10] [--out <file>] [--furniture-set <name>] [--procs N]

With `--furniture-set` (H204) the table is the set's (default file `furniture_sizes.<set>.json`, `cells.furniture_sizes_file`);
`--procs` measures the rectangles in that many processes (the table is the same).

How: for every apartment type (1r to 5r), room type and rectangle of `a x b` squares (2 to --max on each side) the script
builds a small test apartment and runs the same measure as the check (`tools.run_measure`, the archive's furniture
program, rooms inside the walls):

    north   core wall, entrance into the hall
    rows    2 rows of hall (Corridor) across the whole width
            b rows of the room, a squares wide
    south   facade (the room's window wall, `a` squares long); west and east party walls

The room's door is 2 squares wide in the wall between hall and room (opposite the facade), in two places: at a corner
(the door's outer edge on the room's west wall) and in the middle. So `a x b` means `a` along the facade and `b` deep; the
facade on the other side is the rectangle `b x a`. A rectangle fits when the program reports the room complete (every
step of its furniture placed). The result per apartment type, room type and door place: every fitting rectangle, the
smallest by floor (minimal: no smaller rectangle inside it fits), and whether every larger rectangle up to the limit fits
as well (`stable`). The door and window place matter (a bedroom of 5 x 6 squares fits with the door at the corner, not with
the door in the middle), so the sizes are given with their condition.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
import time
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "src"))

TYPES = ("Living room", "Studio", "Bedroom", "Children", "Kitchen", "Open kitchen", "Bathroom", "WC")
APTS = ("1r", "2r", "3r", "4r", "5r")
DOORS = ("corner", "middle")


def brief(a: int, b: int, apt: str) -> dict:
    h = b + 2
    return {"format": "floorplan-designer-brief@1", "id": "furniture-sizes", "message": "", "grid_m": 0.625,
            "outline": {"rows": ["." * a] * h},
            "edges": [{"kind": "facade", "side": "S", "line": 0, "from": 0, "to": a},
                      {"kind": "core", "side": "N", "line": h, "from": 0, "to": a},
                      {"kind": "party", "side": "W", "line": 0, "from": 0, "to": h},
                      {"kind": "party", "side": "E", "line": a, "from": 0, "to": h}],
            "entrance_wall": [{"side": "N", "line": h, "from": 0, "to": a}],
            "default_entrance": [[0.5, h], [1.5, h]], "apartment_type": apt}


def plan(a: int, b: int, rtype: str, door: str) -> dict:
    h = b + 2
    xs = [0.5, 1.5] if door == "corner" else [a / 2 - 0.5, a / 2 + 0.5]
    return {"shape_id": "furniture-sizes", "variant": "V1", "legend": {"h": "Corridor", "r": rtype},
            "grid": ["h" * a] * 2 + ["r" * a] * b,
            "doors": [{"room": "h", "from": "entrance", "at": [0.5, h]}, {"room": "h", "from": "entrance", "at": [1.5, h]}]
            + [{"room": "r", "from": "h", "at": [x, b]} for x in xs]}


def fits(a: int, b: int, rtype: str, apt: str, door: str, files) -> tuple[bool, float | None]:
    from stc.floorplan import tools as TL
    r = TL.run_measure(brief(a, b, apt), plan(a, b, rtype, door), files=files)
    m = (r.get("meas") or {}).get("m")
    if not m:
        return False, None
    _, fr = TL.furniture_of(m)
    room = [f for c, f in fr.items() if f and f.get("score") is not None]
    if not room:
        return False, None
    f = room[0]
    return bool(f.get("complete")), f.get("score")


def _init(fset):
    if fset:
        from stc.evals.measures import furnsets as FS
        FS.set_process(fset)


def _fits_job(job):
    from stc.floorplan import designfiles as DF
    x, y, rtype, apt, door = job
    return job, fits(x, y, rtype, apt, door, DF.load(DF.master_dir()))


def minimal(ok: set) -> list[list[int]]:
    """The fitting rectangles with no smaller fitting rectangle inside them, smallest floor first."""
    out = [(a, b) for a, b in ok if not any((x, y) != (a, b) and x <= a and y <= b for x, y in ok)]
    return [list(r) for r in sorted(out, key=lambda r: (r[0] * r[1], r[0]))]


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--max", type=int, default=10)
    ap.add_argument("--out", default=None, help="default: the set's table file (cells.furniture_sizes_file)")
    ap.add_argument("--furniture-set", dest="furniture_set", default=None)
    ap.add_argument("--procs", type=int, default=1)
    a = ap.parse_args(argv)
    _init(a.furniture_set)
    from stc.floorplan import cells as CE
    from stc.floorplan import designfiles as DF
    from stc.floorplan import tools as TL
    if a.out is None:
        a.out = str(CE.furniture_sizes_file())
    files = DF.load(DF.master_dir())
    t0 = time.time()
    table: dict = {}
    n = 0
    pre = {}
    if a.procs > 1:
        from multiprocessing import Pool
        jobs = [(x, y, rtype, apt, door) for apt in APTS for rtype in TYPES for door in DOORS for x in range(2, a.max + 1)
                for y in range(2, a.max + 1) if not (door == "middle" and x < 4)]
        with Pool(a.procs, initializer=_init, initargs=(a.furniture_set,)) as pool:
            for job, res in pool.imap_unordered(_fits_job, jobs, chunksize=4):
                pre[job] = res
    for apt in APTS:
        for rtype in TYPES:
            for door in DOORS:
                ok, scores = set(), {}
                for x in range(2, a.max + 1):
                    for y in range(2, a.max + 1):
                        if door == "middle" and x < 4:
                            continue                    # a door of 2 squares in the middle needs 4 squares of wall
                        f, s = pre[(x, y, rtype, apt, door)] if pre else fits(x, y, rtype, apt, door, files)
                        n += 1
                        if f:
                            ok.add((x, y))
                            scores[f"{x}x{y}"] = s
                mins = minimal(ok)
                stable = {f"{x}x{y}": all((p, q) in ok for p in range(x, a.max + 1) for q in range(y, a.max + 1)
                                          if not (door == "middle" and p < 4)) for x, y in mins}
                table.setdefault(apt, {}).setdefault(rtype, {})[door] = {"smallest": mins, "stable": stable,
                                                                          "fitting": sorted([list(r) for r in ok])}
            print(f"{apt} {rtype}: corner {table[apt][rtype]['corner']['smallest'][:3]}, middle {table[apt][rtype]['middle']['smallest'][:3]} "
                  f"({n} rectangles, {round(time.time() - t0)} s)", flush=True)
    fset = TL.furniture_set_in_use()
    doc = {"format": "stc-furniture-sizes@1", "made_by": "tools/furniture_sizes.py", "made": dt.date.today().isoformat(),
           **({"furniture_set": fset} if fset != "pinned" else {}),
           "tools_stamp": TL.tools_stamp().get("id"), "grid_m": 0.625, "max_side": a.max,
           "how": ("a x b: a squares along the facade (the window wall), b squares deep; a hall of 2 rows on the side opposite the "
                   "facade, the room's door 2 squares wide in that wall, at a corner or in the middle; fits = the furniture program "
                   "places every piece (the room complete); smallest = no smaller fitting rectangle inside it; stable = every larger "
                   "rectangle up to max_side fits too"),
           "sizes": table, "rectangles_measured": n, "seconds": round(time.time() - t0)}
    p = Path(a.out)
    p.parent.mkdir(parents=True, exist_ok=True)
    with open(p, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(doc, indent=1, ensure_ascii=False) + "\n")
    print(f"written {p}: {n} rectangles in {round(time.time() - t0)} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
