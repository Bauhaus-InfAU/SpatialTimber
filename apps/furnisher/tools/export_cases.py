# Run: . setup\env.ps1; repos\SpatialTimber-Building_Composer\.venv\Scripts\python.exe apps\furnisher\tools\export_cases.py
"""The archive cases of the Furnisher app: the 52 interiors staged by H347 (archive refill, furniture set
furnisher-8130eaf), each as the studio's own judging path (refill.judge) sees it on this machine: every room (halls too)
in the clear room (inside the walls), its type, Furnisher name, windows and area; the door points; the apartment type;
the exact Furnisher request the studio sends and the studio's answer (to check the app against). Writes
web/public/cases.json. Reads the Composer clone; writes only inside apps/furnisher."""
import json, shutil, subprocess, sys
from pathlib import Path
APP = Path(__file__).resolve().parents[1]; HUB = APP.parents[1]; ROOT = HUB / "repos/SpatialTimber-Building_Composer"
STATE = APP / ".state" / "export"; STATE.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(ROOT / "src")); sys.path.insert(0, str(ROOT / "scratch/H345/work"))
from stc.floorplan import compliance as CO, designfiles as DF, tools as T
from stc.archive import refill as RF
from stc.evals.measures import furnsets as FS, furn2 as F2
FS.cache_get = lambda *a, **k: None
FS.cache_put = lambda *a, **k: None
seen = {}
_req, _cli = F2.request_of, FS.furnish_cli
def req_of(inp, apt_type):
    r = _req(inp, apt_type); seen["inp"], seen["req"], seen["apt"] = inp, r, apt_type; return r
def cli(c, req):
    out = _cli(c, req); seen["out"] = out; return out
F2.request_of, FS.furnish_cli = req_of, cli
node = subprocess.run(["node", "-v"], capture_output=True, text=True).stdout.strip()
assert T.furniture_set_in_use(None) == "furnisher-8130eaf"
files = DF.load(DF.master_dir())
if not (STATE / "facts.sqlite").is_file(): shutil.copy(ROOT / "scratch/H347/facts_work.sqlite", STATE / "facts.sqlite")
store = CO.FactsStore(STATE / "facts.sqlite"); arows, _ = CO.interiors(ROOT, None, store); store.close()
byid = {r["id"]: r for r in arows}
log = [json.loads(l) for l in open(ROOT / "scratch/H347/stage_log.jsonl", encoding="utf-8")]
cases, briefs = [], {}
for e in [x for x in log if x.get("new_hash")]:
    r = byid[e["id"]]
    d = next(iter(list((ROOT / "scratch/H347/stage/cured").glob(f"*/{e['new_hash']}")) + list((ROOT / "scratch/H347/held_out/cured").glob(f"*/{e['new_hash']}"))), None)
    if d is None: continue
    brief, _p = CO.plan_on_own_shape(r, ROOT, briefs)
    plan = json.load(open(d / "plan.json"))["plan"]
    seen.clear(); RF.judge(brief, plan, files)
    inp = seen["inp"]
    rooms = [{"id": ch, "type": x["type"], "furnisher": x["furnisher_name"], "area": x["area_m2"],
              "polygon": [[round(a, 4), round(b, 4)] for a, b in x["polygon_m"]], "windows": [[round(a, 4), round(b, 4)] for a, b in x["windows"]]}
             for ch, x in inp["rooms"].items()]
    cases.append({"id": e["new_hash"][:8], "type": r["apt_type"], "panel_m": inp.get("panel_m"), "rooms": rooms,
                  "doors": [[round(a, 4), round(b, 4)] for a, b in inp["doors"]], "aptType": seen["req"]["aptType"],
                  "studio": {"request": seen["req"], "answer": seen["out"]}})
    print(e["new_hash"][:8], r["apt_type"], len(rooms), "rooms", flush=True)
out = {"format": "furnisher-cases@1", "source": "archive interiors staged by H347 (furniture set furnisher-8130eaf), exported with the studio's judging path",
       "node": node, "cases": cases}
(APP / "web/public").mkdir(exist_ok=True)
studio = {c["id"]: c.pop("studio") for c in cases}
(STATE / "studio.json").write_text(json.dumps(studio, separators=(",", ":")), encoding="utf-8")
(APP / "web/public/cases.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
print(len(cases), "cases")
