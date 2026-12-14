"""The shaft bench (T025): every rule on every case of the test set, timed, written as one JSON the bench page draws.

    .venv/Scripts/python.exe tools/shaft_bench/bench.py [--out scratch/shaft_bench/bench.json] [--repeat 7]

A rule is a name, a sentence and the `params` of `stc.evals.shafts.analyse`; a new rule or an improved algorithm is a
new entry in RULES (or a new commit of the algorithm), then a rerun and a republish of the page. Times are the median of
`repeat` runs after one warm-up, on this machine, for the whole `analyse` (building and each apartment on its own).
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import statistics
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(HERE))

from stc.evals import shafts as SH  # noqa: E402
import cases as C  # noqa: E402


RULES = [
    {"id": "now", "name": "Old: IN84",
     "text": "The rule until 2026-12-08 (decision IN84 of 2026-12-03). As few shafts as possible; a pipe may be as long as the fixture's hard reach (WC 4 m, basin 6 m, bath, shower, kitchen 5 m). The kitchen pipe is measured to the nearest corner of the kitchen room, because the sink could be anywhere in it.",
     "params": {"limit": "hard", "kitchen": "area", "free": "allow"}},
    {"id": "A", "name": "A: kitchen to counter",
     "text": "IN84 with one change: the kitchen pipe is measured to the kitchen counter the furnisher placed, not to the nearest corner of the kitchen room.",
     "params": {"limit": "hard", "kitchen": "counter", "free": "allow"}},
    {"id": "B", "name": "B: shorter pipes",
     "text": "IN84 with one change: a pipe may only be as long as the soft reach (WC 2.5 m, basin, bath, shower, kitchen 4 m). A fixture farther away gets another shaft.",
     "params": {"limit": "soft", "kitchen": "area", "free": "allow"}},
    {"id": "C", "name": "C: A and B",
     "text": "Both changes, A and B: the kitchen pipe goes to the counter, and every pipe stays within the soft reach. Chosen by the architect on 2026-12-08 (decision IN114). A shaft could still pass through the middle of a room on another storey.",
     "params": {"limit": "soft", "kitchen": "counter", "free": "allow"}},
    {"id": "D", "name": "D: C, at a wall on every storey (in force)",
     "text": "C, and a shaft must stand at a wall on every storey it passes through, never in the middle of a room (2026-12-09, decision IN135). A fixture that only such a position could reach is reported beyond reach. The algorithm's default.",
     "params": {"limit": "soft", "kitchen": "counter", "free": "forbid"}},
]


def _git(*a) -> str:
    try:
        return subprocess.run(["git", *a], cwd=ROOT, capture_output=True, text=True, timeout=10).stdout.strip()
    except Exception:  # noqa: BLE001
        return ""


def _r(v, n=3):
    return None if v is None else round(float(v), n)


def geometry(b: dict) -> dict:
    """What the page draws: outline, cores, and per storey the apartments with rooms and appliance boxes."""
    sts = []
    for st in b["storeys"]:
        apts = []
        for a in st["apartments"]:
            apts.append({"id": a["id"], "known": bool(a.get("known", True)), "rings": a.get("rings") or [],
                         "rooms": [{"key": r.get("key"), "type": r.get("type"), "name": r.get("name"), "rings": r.get("rings") or []}
                                   for r in a.get("rooms") or []],
                         "appliances": [{"kind": x["kind"], "name": x.get("name"), "box": [_r(v) for v in x["box"]],
                                         "area_room": x.get("area_room")} for x in a.get("appliances") or []]})
        sts.append({"apartments": apts})
    return {"outline": b.get("outline") or [], "cores": b.get("cores") or [], "storeys": sts}


def run(b: dict, params: dict, repeat: int) -> dict:
    SH.analyse(b, params)
    times, res = [], None
    for _ in range(repeat):
        t = time.perf_counter()
        res = SH.analyse(b, params)
        times.append((time.perf_counter() - t) * 1000)
    keep = ("count", "lower_bound", "optimal", "own_total", "beyond_soft", "beyond_hard", "free_standing", "run_total",
            "run_max", "candidates", "walls", "ms_building", "ms_own")
    out = {k: res[k] for k in keep}
    out["ms"] = round(statistics.median(times), 2)
    out["ms_min"] = round(min(times), 2)
    out["shafts"] = res["shafts"]
    out["appliances"] = [{k: a[k] for k in ("apartment", "storey", "kind", "room", "shaft", "run", "band", "at", "from")}
                         for a in res["appliances"]]
    out["own"] = {i: {"count": o["count"], "beyond": o["beyond"], "at": o["at"]} for i, o in res["own"].items()}
    out["apartments"] = {i: v["shafts"] for i, v in res["apartments"].items()}
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(ROOT / "scratch" / "shaft_bench" / "bench.json"))
    ap.add_argument("--repeat", type=int, default=7)
    a = ap.parse_args()
    cs = C.cases()
    out = {"made": dt.datetime.now().strftime("%Y-%m-%d %H:%M"), "commit": _git("rev-parse", "--short", "HEAD"),
           "dirty": bool(_git("status", "--porcelain", "--", "src/stc/evals/shafts.py")), "algorithm": SH.VERSION,
           "repeat": a.repeat, "reach": {k: list(v) for k, v in SH.REACH.items()}, "grid": SH.G,
           "rules": [dict({k: r[k] for k in ("id", "name", "text")}, kitchen=r["params"]["kitchen"], limit=r["params"]["limit"], free=r["params"].get("free", "forbid")) for r in RULES], "cases": []}
    for c in cs:
        row = {k: c[k] for k in ("id", "kind", "title", "note", "focus")}
        row["geometry"] = geometry(c["building"])
        row["results"] = {}
        for r in RULES:
            row["results"][r["id"]] = run(c["building"], r["params"], a.repeat)
            x = row["results"][r["id"]]
            print(f"{c['id']:<14} {r['id']:<4} shafts {x['count']:>3} own {x['own_total']:>3} long {x['beyond_soft']:>3} "
                  f"beyond {x['beyond_hard']:>3} max {x['run_max']} ms {x['ms']}")
        out["cases"].append(row)
    p = Path(a.out)
    p.parent.mkdir(parents=True, exist_ok=True)
    # the timing history: one line per run of the bench, so speed can be compared across versions of the algorithm
    hist = []
    if p.exists():
        try:
            hist = json.loads(p.read_text(encoding="utf-8")).get("history") or []
        except Exception:  # noqa: BLE001
            hist = []
    hist.append({"made": out["made"], "commit": out["commit"], "dirty": out["dirty"],
                 "ms": {r["id"]: {c["id"]: c["results"][r["id"]]["ms"] for c in out["cases"]} for r in RULES},
                 "count": {r["id"]: {c["id"]: c["results"][r["id"]]["count"] for c in out["cases"]} for r in RULES}})
    out["history"] = hist[-40:]
    p.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {p} ({p.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
