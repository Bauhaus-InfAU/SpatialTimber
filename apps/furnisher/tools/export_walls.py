# Run: . setup\env.ps1; repos\SpatialTimber-Building_Composer\.venv\Scripts\python.exe apps\furnisher\tools\export_walls.py
"""Adds the kind of every outline wall to the archive cases (web/public/cases.json): each archive interior's brief flags
every side of its outline facade, core, corridor, party or other (stc.floorplan.brief KINDS). Written per case as `walls`:
runs on the grid line (the wall's axis, metres, the cases' frame), one per straight stretch of one kind, with `kind`.
Reads the Composer clone; writes only inside apps/furnisher."""
import json, sys
from pathlib import Path
APP = Path(__file__).resolve().parents[1]; HUB = APP.parents[1]; ROOT = HUB / "repos/SpatialTimber-Building_Composer"
STATE = APP / ".state" / "export"
sys.path.insert(0, str(ROOT / "src")); sys.path.insert(0, str(ROOT / "scratch/H345/work"))
from stc.floorplan import compliance as CO, brief as B

store = CO.FactsStore(STATE / "facts.sqlite"); arows, _ = CO.interiors(ROOT, None, store); store.close()
byid = {r["id"]: r for r in arows}
log = [json.loads(l) for l in open(ROOT / "scratch/H347/stage_log.jsonl", encoding="utf-8")]
path = APP / "web/public/cases.json"
doc = json.load(open(path, encoding="utf-8"))
cases = {c["id"]: c for c in doc["cases"]}
briefs, done = {}, 0
G = B.G
for e in [x for x in log if x.get("new_hash")]:
    cid = e["new_hash"][:8]
    if cid not in cases: continue
    brief, _p = CO.plan_on_own_shape(byid[e["id"]], ROOT, briefs)
    rec, fit, _n = B.shape_of(brief)
    assert rec, fit
    # merge cell sides of one kind along one grid line into runs
    groups = {}
    for sd in rec["sides"]:
        i, j = sd["cell"]; s = sd["side"]
        line = (j + 1 if s == "N" else j) if s in "NS" else (i + 1 if s == "E" else i)
        pos = i if s in "NS" else j
        groups.setdefault((s, line, sd["flag"]), []).append(pos)
    runs = []
    for (s, line, kind), ps in sorted(groups.items()):
        ps.sort(); a = ps[0]; prev = ps[0]
        for p in ps[1:] + [None]:
            if p is not None and p == prev + 1: prev = p; continue
            if s in "NS": pa, pb = [a * G, line * G], [(prev + 1) * G, line * G]
            else: pa, pb = [line * G, a * G], [line * G, (prev + 1) * G]
            runs.append({"kind": kind, "side": s, "a": [round(v, 4) for v in pa], "b": [round(v, 4) for v in pb]})
            if p is not None: a = prev = p
    # check the frame: every run lies half a panel outside some room edge
    c = cases[cid]; half = (c.get("panel_m") or 0.15) / 2
    def near(pt):
        for r in c["rooms"]:
            P = r["polygon"]
            for k in range(len(P)):
                (x1, y1), (x2, y2) = P[k], P[(k + 1) % len(P)]
                L = ((x2 - x1) ** 2 + (y2 - y1) ** 2) ** .5
                if L < 1e-9: continue
                t = ((pt[0] - x1) * (x2 - x1) + (pt[1] - y1) * (y2 - y1)) / L / L
                d = abs((x2 - x1) * (y1 - pt[1]) - (x1 - pt[0]) * (y2 - y1)) / L
                if -0.2 <= t <= 1.2 and abs(d - half) < 0.01: return True
        return False
    bad = [r for r in runs if not near([(r["a"][0] + r["b"][0]) / 2, (r["a"][1] + r["b"][1]) / 2])]
    c["walls"] = runs
    kinds = {}
    for r in runs: kinds[r["kind"]] = kinds.get(r["kind"], 0) + 1
    print(cid, kinds, "off-frame runs:", len(bad), flush=True)
    done += 1
doc["walls"] = "per case: the outline's wall runs on the grid line with their kind (facade, core, corridor, party, other), from the archive brief"
path.write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8")
print(done, "cases given walls")
