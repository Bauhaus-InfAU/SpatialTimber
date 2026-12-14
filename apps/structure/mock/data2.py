"""Real data from the structure service: the Apartment Mix's preset "Slab on columns" (40 x 13.75 m, 3 storeys,
2 cores, its 18 columns), asked through the running structure service (POST /api/structure/check on 8775).

    python apps/structure/mock/data2.py   (the structure environment's Python; writes mock/data2.json)

Forward (draw, see at once): no inner walls; a spine and four cross walls on floor 1 only; the same on every floor.
Backward (ask the model): the gradient's suggestions from no inner walls, four rounds of taking the best one, and what
matters least in the drawn building. mock/howfig.py draws the reading figure of How it works from it; mock/howdata.py uses its building.
"""
from __future__ import annotations

import json
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
HUB = HERE.parents[2]
URL = "http://127.0.0.1:8775/api/structure/check"

doc = json.loads((HUB / "engines" / "apartment-mix" / "reference" / "inputs" / "A40-3S.json").read_text(encoding="utf-8"))["building"]
BUILDING = {"outline": [[p["x"], p["y"]] for p in doc["contours"][0]["points"]], "floors": 3,
            "supports": [[p["x"], p["y"]] for p in doc["supportPoints"]],
            "cores": [[[p["x"], p["y"]] for p in c["points"]] for c in doc["cores"]]}


def check(walls, suggest=None):
    body = {"client": "structure-mock", "building": BUILDING, "walls": walls, **({"suggest": suggest} if suggest else {})}
    req = urllib.request.Request(URL, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read())


def W(k, a, b):
    return {"storey": k, "a": a, "b": b}


def spine(k, y=-2.5):
    return [W(k, [-20, y], [-11.875, y]), W(k, [-6.875, y], [5, y]), W(k, [10, y], [20, y])]


def cross(k, xs):
    return [W(k, [x, -10], [x, -2.5 if (-11.875 <= x <= -6.875 or 5 <= x <= 10) else 3.75]) for x in xs]


XS = [-15, -3.75, 1.25, 15]


def cut(w, piece):
    """Wall `w` without the stretch `piece` covers (both on one grid line), as 0, 1 or 2 walls."""
    (ax, ay), (bx, by), (px, py), (qx, qy) = w["a"], w["b"], piece["a"], piece["b"]
    if ax == bx == px == qx:
        lo, hi = sorted((ay, by))
        if qy <= lo or py >= hi:
            return [w]
        return [W(w["storey"], [ax, u], [ax, v]) for u, v in ((lo, py), (qy, hi)) if v - u > 1e-6]
    if ay == by == py == qy:
        lo, hi = sorted((ax, bx))
        if qx <= lo or px >= hi:
            return [w]
        return [W(w["storey"], [u, ay], [v, ay]) for u, v in ((lo, px), (qx, hi)) if v - u > 1e-6]
    return [w]


def compact(a, walls):
    """Only what the boards draw: per level slab cells [x, y, u, d], walls [ax, ay, bx, by, u, role]."""
    out = {"measures": a["measures"], "seconds": a["seconds"], "supports": a["supports"], "walls_in": walls,
           "levels": [{"slab": [[c["x"], c["y"], c["u"], c["d"]] for c in s["slab"]],
                       "walls": [[*w["a"], *w["b"], w["u"], w["role"][0]] for w in s["walls"]]} for s in a["storeys"]]}
    if "suggest" in a:
        sg = a["suggest"]
        out["suggest"] = {k: sg[k] for k in ("add", "remove", "candidates", "seconds")}
        out["suggest"]["field"] = sg["field"]
    return out


def main():
    S = {}
    S["empty"] = compact(check([], {"add": 5, "remove": 0}), [])
    f1 = spine(0) + cross(0, XS)
    S["floor1"] = compact(check(f1), f1)
    f12 = f1 + spine(1) + cross(1, XS)
    S["floors12"] = compact(check(f12), f12)
    fa = f12 + spine(2) + cross(2, XS)
    S["all"] = compact(check(fa, {"add": 3, "remove": 5}), fa)
    # backward: four rounds of the best suggestion from no inner walls
    walls, steps = [], []
    for i in range(5):
        a = check(walls, {"add": 5, "remove": 0})
        steps.append(compact(a, list(walls)))
        best = a["suggest"]["add"][0]
        walls = walls + [W(k, best["a"], best["b"]) for k in best["storeys"]]
    S["steps"] = steps
    # what matters least in the drawn building: take the first removal out
    r0 = S["all"]["suggest"]["remove"][0]
    fr = []
    for w in fa:
        fr += cut(w, r0) if w["storey"] in r0["storeys"] else [w]
    S["removed1"] = compact(check(fr), fr)
    S["building"] = BUILDING
    (HERE / "data2.json").write_text(json.dumps(S, separators=(",", ":")), encoding="utf-8")
    for k in ("empty", "floor1", "floors12", "all", "removed1"):
        m = S[k]["measures"]
        print(f"{k:9s} p99 {m['p99_util']:.2f} max {m['max_util']:.2f} over {m['overloaded_px']:4d} disp {m['max_disp_mm']:.3f} wall {m['wall_m']:.0f} {S[k]['seconds']}")
    for i, s in enumerate(steps):
        m = s["measures"]
        b = s["suggest"]["add"][0]
        print(f"step {i}: p99 {m['p99_util']:.2f} over {m['overloaded_px']:4d}  best next {b['storeys']} {b['a']} {b['b']} exact {b['exact']} -> p99 {b['measures']['p99_util']}  grad {s['suggest']['seconds']}")
    for r in S["all"]["suggest"]["remove"]:
        print("remove", r["storeys"], r["a"], r["b"], r["m"], "exact", r["exact"], "p99", r["measures"]["p99_util"], "max", r["measures"]["max_util"])
    print("size", round((HERE / "data2.json").stat().st_size / 1e6, 2), "MB")


if __name__ == "__main__":
    main()
