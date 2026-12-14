"""A test double of `stc.structure.client` (T022, H225) for the fill and structure route tests while the engine package
of H224 (`src/stc/structure/`) is not merged: the signatures of docs/integration/PLAN_steps-3-4.md Task 3 and the
stand-in's behaviour of Task 2 (the candidate whose id sorts first for every unit without `fixed`; every second interior
side in the order (storey, a, b) does not carry; `util` 0.5 for carrying sides and slab cells; the stages honoured), and
the worker's refusal of a candidate whose cells are not exactly the unit's cells (computed here from the unit's rings in
the export, cell centres inside the polygon).

Switches for the tests: `HOLD` (a threading.Event: while set to a cleared event a run stays `running`), `CRASH` (a run
fails as a crashed worker would, with a sentence), `REQUESTS` (every request started, in order).
"""
from __future__ import annotations

import json
import os
import threading
import time
from pathlib import Path

REQUEST = "stc-structure-request@1"
RESULT = "stc-structure-result@1"
ERROR = "stc-structure-error@1"
STAGE_SETS = [["fill"], ["fill", "reloop"], ["fill", "thin"], ["fill", "reloop", "thin"], ["thin"]]
G = 0.625

HOLD: dict = {"event": None}
CRASH: dict = {"on": False}
REQUESTS: list = []
_THREADS: dict = {}


class StructureError(ValueError):
    pass


def python() -> str | None:
    return "double"


def _inside(x: float, y: float, ring: list) -> bool:
    c = False
    n = len(ring)
    for i in range(n):
        x1, y1 = ring[i]["x"], ring[i]["y"]
        x2, y2 = ring[(i + 1) % n]["x"], ring[(i + 1) % n]["y"]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def unit_cells(unit: dict) -> set:
    rings = unit.get("rings") or []
    pts = [p for r in rings for p in r]
    x0, x1 = min(p["x"] for p in pts), max(p["x"] for p in pts)
    y0, y1 = min(p["y"] for p in pts), max(p["y"] for p in pts)
    out = set()
    i = int((x0 // G)) - 1
    while i * G < x1 + G:
        j = int((y0 // G)) - 1
        while j * G < y1 + G:
            cx, cy = (i + 0.5) * G, (j + 0.5) * G
            if sum(1 for r in rings if _inside(cx, cy, r)) % 2 == 1:
                out.add((round(cx - G / 2, 3), round(cy - G / 2, 3)))
            j += 1
        i += 1
    return out


def _problems(req: dict) -> tuple[list[str], str | None]:
    if req.get("format") != REQUEST:
        return ["format must be stc-structure-request@1"], None
    if req.get("stages") not in STAGE_SETS:
        return [f"stages {req.get('stages')} is not one of the allowed stage lists"], None
    opts = (req.get("export") or {}).get("options") or []
    if len(opts) != 1:
        return ["export must have exactly one option"], None
    floors = sorted(opts[0]["floors"], key=lambda f: f["floor"])
    for u in req.get("units") or []:
        if u.get("fixed") is not None and u["fixed"] not in [c["id"] for c in u.get("candidates") or []]:
            return [f"unit {u['unit']}: fixed {u['fixed']} is not among its candidates"], u["unit"]
        if req["stages"] == ["thin"] and len(u.get("candidates") or []) > 0 and u.get("fixed") is None:
            return [f"unit {u['unit']}: with stages thin every unit needs fixed"], u["unit"]
        fl = floors[u["storey"]]
        unit = next((x for x in fl["units"] if x["id"] == u["unit"]), None)
        if unit is None:
            return [f"unit {u['unit']} is not on storey {u['storey']}"], u["unit"]
        want = unit_cells(unit)
        for c in u.get("candidates") or []:
            got = {(round(x, 3), round(y, 3)) for x, y, _k in c["cells"]}
            if got != want or len(c["cells"]) != len(got):
                return [f"unit {u['unit']} ({u['apartment']}): the cells of candidate {c['id']} are not the unit's cells "
                        f"({len(got)} given, {len(want)} in the unit, {len(got ^ want)} differ)"], u["unit"]
            if any(k < 0 or k >= len(c["types"]) for _x, _y, k in c["cells"]):
                return [f"unit {u['unit']}: candidate {c['id']} has a room index outside its types"], u["unit"]
    return [], None


def _sides(cells: list) -> list:
    """The interior sides between cells of two rooms of one candidate: [(a, b)] in world metres."""
    at = {(round(x, 3), round(y, 3)): k for x, y, k in cells}
    out = []
    for (x, y), k in at.items():
        for dx, dy in ((G, 0), (0, G)):
            n = (round(x + dx, 3), round(y + dy, 3))
            if n in at and at[n] != k:
                if dx:
                    out.append(([round(x + G, 4), round(y, 4)], [round(x + G, 4), round(y + G, 4)]))
                else:
                    out.append(([round(x, 4), round(y + G, 4)], [round(x + G, 4), round(y + G, 4)]))
    return out


def _result(req: dict) -> dict:
    stages = req["stages"]
    units, storeys = [], {}
    for k, u in enumerate(req["units"]):
        cs = u.get("candidates") or []
        chosen = u["fixed"] if u.get("fixed") else (sorted(c["id"] for c in cs)[0] if cs else None)
        units.append({"unit": u["unit"], "storey": u["storey"], "apartment": u.get("apartment"), "chosen": chosen, "order": k if chosen else None,
                      "reason": None if chosen else "no candidate"})
        if chosen:
            c = next(c for c in cs if c["id"] == chosen)
            st = storeys.setdefault(u["storey"], {"walls": [], "slab": []})
            st["walls"] += [{"a": a, "b": b, "kind": "interior"} for a, b in _sides(c["cells"])]
            st["slab"] += [{"x": x, "y": y, "util": 0.5, "excluded": False} for x, y, _k in c["cells"]]
    thin = "thin" in stages
    for s, st in storeys.items():
        st["walls"].sort(key=lambda w: (w["a"], w["b"]))
        for i, w in enumerate(st["walls"]):
            w["load_bearing"] = not (thin and i % 2 == 1)
            w["util"] = 0.5 if w["load_bearing"] else None
    m = {"max_util": 0.5, "p99_util": 0.5, "mean_util": 0.5, "overloaded_px": 0, "max_disp": 0.001, "wall_m": 1.0}
    n_int = sum(len(st["walls"]) for st in storeys.values())
    n_off = sum(1 for st in storeys.values() for w in st["walls"] if not w["load_bearing"])
    return {"format": RESULT, "engine": {"name": "standin", "manifest": None, "device": "cpu", "torch": None},
            "stages_done": list(stages), "timed_out": [], "seconds": {s: 0.0 for s in ["load"] + stages},
            "measures": {"outline": m, "filled": m if "fill" in stages else None, "relooped": m if "reloop" in stages else None,
                         "thinned": m if thin else None},
            "units": units, "storeys": [dict(st, storey=s) for s, st in sorted(storeys.items())], "roof": {"slab": []},
            "thinning": {"tol": req.get("tol"), "pieces": n_off, "pieces_all": n_int, "removed_m": n_off * G, "interior_m": n_int * G} if thin else None,
            "reloop": None, "trace": [], "warnings": []}


def _dump(f: Path, obj) -> None:
    f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_name(f.name + ".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, f)


def _load(f: Path):
    try:
        return json.loads(Path(f).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def start(request: dict, run_dir, *, engine: str | None = None) -> dict:
    run_dir = Path(run_dir)
    probs, unit = _problems(request)
    if probs and unit is None:
        raise StructureError("; ".join(probs))
    REQUESTS.append(json.loads(json.dumps(request)))
    _dump(run_dir / "request.json", request)
    info = {"pid": os.getpid(), "started_at": time.strftime("%Y-%m-%dT%H:%M:%S"), "engine": engine or "standin", "python": "double"}
    _dump(run_dir / "run.json", info)
    hold = HOLD["event"]
    crash = CRASH["on"]

    def work():
        total = len(request["units"])
        _dump(run_dir / "progress.json", {"stage": request["stages"][0], "done": 0, "total": total, "message": "placing interiors"})
        if hold is not None:
            hold.wait(60)
        if crash:
            _dump(run_dir / "result.json", {"format": ERROR, "error": "the worker crashed: RuntimeError: a test crash", "unit": None})
            return
        if probs:
            _dump(run_dir / "result.json", {"format": ERROR, "error": probs[0], "unit": unit})
            return
        _dump(run_dir / "result.json", _result(request))
        _dump(run_dir / "progress.json", {"stage": request["stages"][-1], "done": total, "total": total, "message": "done"})
    t = threading.Thread(target=work, daemon=True)
    _THREADS[str(run_dir.resolve())] = t
    t.start()
    return info


def state(run_dir) -> dict:
    run_dir = Path(run_dir)
    blank = {"state": "none", "stage": None, "done": 0, "total": 0, "message": None, "seconds": None, "error": None}
    if not (run_dir / "run.json").is_file():
        return blank
    pr = _load(run_dir / "progress.json") or {}
    base = dict(blank, stage=pr.get("stage"), done=pr.get("done") or 0, total=pr.get("total") or 0, message=pr.get("message"))
    res = _load(run_dir / "result.json")
    t = _THREADS.get(str(run_dir.resolve()))
    if isinstance(res, dict):
        if res.get("format") == ERROR:
            return dict(base, state="failed", error=res.get("error"))
        return dict(base, state="done")
    if t is not None and t.is_alive():
        return dict(base, state="running")
    return dict(base, state="failed", error="the worker ended without a result")


def result(run_dir) -> dict | None:
    res = _load(Path(run_dir) / "result.json")
    return res if isinstance(res, dict) and res.get("format") == RESULT else None


def cancel(run_dir) -> bool:
    return False
