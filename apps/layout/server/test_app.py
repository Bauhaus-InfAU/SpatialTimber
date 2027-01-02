"""Tests of the page's side (app.py, worker.py, outline_export.py).

    ..\\..\\local\\envs\\stc\\Scripts\\python.exe server\\test_app.py           the outline as export and brief (CPU)
    ..\\..\\local\\envs\\stc\\Scripts\\python.exe server\\test_app.py --live    also a run on the running service (8773, GPU)

The live part uses the service's one session, the same the page shows: it clears what is on the page, and a page
opened meanwhile (every load starts afresh) breaks the test. Run it only when nobody is using the page.
"""
from __future__ import annotations

import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import outline_export as OX  # noqa: E402

URL = "http://127.0.0.1:8773"
DEEP = {"points": [[0, 0], [8.125, 0], [8.125, 13.75], [0, 13.75]], "kinds": ["facade", "party", "facade", "facade"],
        "entrance": {"seg": 1, "t0": 7.5, "t1": 9.375}}
CORNER = {"points": [[0, 0], [10, 0], [10, 6.25], [5, 6.25], [5, 11.25], [0, 11.25]],
          "kinds": ["facade", "facade", "party", "party", "facade", "facade"], "entrance": {"seg": 2, "t0": 1.25, "t1": 3.125}}
fails = 0


def check(ok: bool, what: str):
    global fails
    print(("PASS " if ok else "FAIL ") + what)
    fails += 0 if ok else 1


def offline():
    b = OX.brief_of(OX.export_of(DEEP, "4r"))
    kinds = {(e["kind"], e["side"]) for e in b["edges"]}
    check({("facade", "N"), ("facade", "S"), ("facade", "W"), ("party", "E"), ("corridor", "E")} <= kinds, "the drawn kinds reach the brief (outer, inner, entrance as corridor)")
    check(b["entrance_wall"] == [{"side": "E", "line": 13, "from": 12, "to": 15}], "the entrance zone is the brief's entrance wall")
    check(b["apartment_type"] == "4r" and len(b["outline"]["rows"]) == 22, "type and grid")
    for bad, why in [({**DEEP, "points": [[0, 0], [8.1, 0], [8.1, 13.75], [0, 13.75]]}, "off the grid"),
                     ({**DEEP, "kinds": ["facade"]}, "one kind per side")]:
        try:
            OX.export_of(bad, "4r")
            check(False, f"refused: {why}")
        except OX.OutlineError as e:
            check(why.split()[0] in str(e), f"refused: {why}")
    import worker, say
    from stc import text
    from stc.floorplan import generated_judge as GJ
    t = worker.op_texts({})
    check(not set(t["de"]) & set(say.TABLES["de"]), "stc's codes and this server's do not overlap")
    says = GJ.why_codes("2 Bathroom where 1; unreadable")
    check(all(m["code"] in t["de"] for m in says) and text.say(says[0]["code"], says[0]["params"], "de") == "Bad: 2 statt 1",
          "a processed why has stc's German (Bad: 2 statt 1)")
    AI = worker.tools().AI
    keep = AI.rows
    AI.rows = lambda ty, **kw: {"state": "ready", "rows": [{"id": "a"}, {"id": "b", "meets": ["standard", "munich"]},
                                                           {"id": "c", "meets": ["munich"]}, {"id": "d", "meets": []}]}
    try:
        got = [r["id"] for r in worker.op_archive({"type": "3r"})["rows"]]
    finally:
        AI.rows = keep
    check(got == ["a", "b"], f"the comparison keeps only standard interiors ({got})")
    # a hall stays a hall (the studio's rule, 2027-01-02): stc's own example, the hall b open to the living room f;
    # the measuring stubbed, so only the reading is checked
    plan = {"legend": {"a": "Bedroom", "b": "Corridor", "d": "Children", "e": "Bathroom", "f": "Living room", "z": "Loggia"},
            "grid": ["aaaaee", "aaaaee", "bbbbbb", "ffffdd", "ffffdd", "zzffdd"],
            "doors": [{"room": "b", "from": "entrance", "at": [0, 3.5]}, {"room": "a", "from": "b", "at": [1.5, 4]},
                      {"room": "e", "from": "b", "at": [4.5, 4]}, {"room": "d", "from": "f", "at": [4, 1.5]},
                      {"room": "z", "from": "f", "at": [0.5, 1]}],
            "open": [{"rooms": ["b", "f"], "at": [x + 0.5, 3]} for x in range(4)]}
    TL = worker.tools().TL
    keep = TL.run_measure, TL.compute_measures
    vals = {"walk-through-rooms": {"count": 3, "rooms": ["a", "d", "e"]}, "open-hall": {"halls_open_to_day_rooms": ["b"]}}
    TL.run_measure, TL.compute_measures = (lambda *a, **k: {}), (lambda *a, **k: {"values": vals, "letters": {}})
    try:
        opened = worker.hall_walk({}, plan, ["a", "d", "e"])
        vals["open-hall"] = {"halls_open_to_day_rooms": []}
        closed = worker.hall_walk({}, plan, ["a", "d", "e"])
    finally:
        TL.run_measure, TL.compute_measures = keep
    check(opened == ["d"] and closed is None, f"a hall open to the living room counts as a hall ({opened}, {closed})")


def call(path, body=None):
    req = urllib.request.Request(URL + path, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json"})
    try:
        return json.loads(urllib.request.urlopen(req, timeout=60).read())
    except urllib.error.HTTPError as e:
        return {"http": e.code, **json.loads(e.read())}


def live():
    h = call("/api/health")
    if h.get("model") != "ready" or h.get("worker") != "ready":
        check(False, f"the service is ready (model {h.get('model')}, worker {h.get('worker')})")
        return
    v = call("/api/app/reset", {"outline": CORNER})
    check(v["designs"] == [] and v["outline"] == CORNER, "reset keeps the outline, no designs")
    check(call("/api/app/run", {"outline": CORNER, "rooms": 9, "designs": 2})["http"] == 400, "rooms out of range is refused")
    v = call("/api/app/run", {"outline": CORNER, "rooms": 3, "designs": 2, "stop_after_valid": None})
    gen, after, t0 = v["gen"], 0, time.time()
    while time.time() - t0 < 180:
        s = call(f"/api/app/state?after={after}&gen={gen}&wait=20")
        after = s["v"]
        full = call("/api/app/state")
        if full["runs"] and full["runs"][-1]["state"] in ("done", "stopped", "failed"):
            break
    run, ds = full["runs"][-1], full["designs"]
    check(run["state"] == "done" and run["drawn"] == 2 and len(ds) == 2, f"a run of 2 designs ends done ({run['state']}, {len(ds)} designs)")
    check(all(d["raw"] and d["raw"]["plan"]["rooms"] for d in ds), "every design has its raw version")
    check(all(d["processed"] and "valid" in d["processed"] for d in ds), "every design has its processed version")
    ok = [d for d in ds if d["processed"]["valid"]]
    if ok:
        p = ok[0]["processed"]
        xs = [q[0] for r in p["plan"]["rooms"] for q in r["polygon"]]
        ys = [q[1] for r in p["plan"]["rooms"] for q in r["polygon"]]
        check(0 <= min(xs) and max(xs) <= 10 and 0 <= min(ys) and max(ys) <= 11.25, "a processed plan lies on the drawn outline")
        check(p["row"]["furn"] is not None and p["furniture"]["rooms"], "a valid design is furnished and measured")
        import worker
        ids = {r["id"] for r in p["plan"]["rooms"]}
        rf = {k: p["row"].get(k) for k in worker.ROOM_FIELDS}
        check(all(v is not None for v in rf.values()) and bool(rf["dark_rooms"]) and set(rf["dark_rooms"]) <= ids
              and set(rf["wet_rooms"]) <= ids and set(rf["walk_rooms"]) <= ids and set(rf["kitchen_rooms"]) <= ids,
              f"a design's row carries the per-room fields the tiles read, on the plan's rooms ({sorted(rf['dark_rooms'] or {})})")
        cells = [c for sp in (p["detail"] or {}).get("daylight") or [] for c in sp["cells"]]
        inside = [OX._inside(CORNER["points"], (c[0] + 0.5) * OX.G, (c[1] + 0.5) * OX.G) for c in cells]
        check(bool(cells) and all(inside), f"the daylight cells lie on the drawn outline (mirrored frame, {sum(inside)} of {len(cells)})")
        wins = [q for sp in (p["detail"] or {}).get("daylight") or [] for w in sp["windows"] for q in w]
        check(bool(wins) and all(min(xs) - .5 <= q[0] <= max(xs) + .5 and min(ys) - .5 <= q[1] <= max(ys) + .5 for q in wins),
              f"the daylight windows lie on the drawn outline too ({wins[:2]})")
    v = call("/api/app/run", {"outline": CORNER, "rooms": 3, "designs": 1})
    while v["runs"][-1]["state"] in ("starting", "running"):
        v = call(f"/api/app/state?after=0&gen={gen}&wait=5")
    check(len(call("/api/app/state")["designs"]) == 3 and len(call("/api/app/state")["runs"]) == 2, "a second run on the same outline adds its designs")
    v = call("/api/app/outline", {"outline": DEEP})
    check(v["designs"] == [] and v["runs"] == [], "another outline clears the designs")
    check(len(call("/api/app/archive?type=3r")["rows"]) > 100, "the archive's interiors for the comparison")


if __name__ == "__main__":
    offline()
    if "--live" in sys.argv:
        live()
    print("ALL PASS" if not fails else f"{fails} FAILED")
    raise SystemExit(1 if fails else 0)
