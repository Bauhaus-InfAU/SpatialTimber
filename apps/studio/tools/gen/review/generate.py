"""G4: ask the resident layout service for 10 samples of every outline, with recorded seeds (the GPU stage).

    python generate.py --root <g4 folder> [--samples 10] [--service http://127.0.0.1:8773]

Reads `<root>/outlines.json` (`outlines.py`). One job per export (project and subdivision), all its outlines in it,
`interleave` on (one sample of each in turn); the seeds are drawn here from a fixed generator per outline id (so the run
can be repeated bit for bit) and sent with the job. The service is never started, stopped or restarted here: if it does
not answer or its model is not ready, the script stops. Other clients may use the service at the same time (the queue
serves jobs in turns); their share shows in the wall clock and in the queue snapshots kept in `<root>/queue.json`.

Writes `<root>/samples/<id>.json` (the service's result objects of that outline, in seed order, each with
`received_at`, seconds since the start), `<root>/generate.json` (jobs, times, queue snapshots).
"""
from __future__ import annotations

import argparse
import json
import random
import threading
import time
import urllib.request
from collections import defaultdict
from pathlib import Path


def call(service: str, path: str, body: dict | None = None, timeout: float = 60):
    data = None if body is None else json.dumps(body).encode()
    r = urllib.request.Request(service + path, data=data, headers={"Content-Type": "application/json"},
                               method="GET" if body is None else "POST")
    try:
        return json.load(urllib.request.urlopen(r, timeout=timeout))
    except urllib.error.HTTPError as e:
        return {"http": e.code, "error": e.read().decode("utf-8", "replace")[:2000]}


def seeds_of(oid: str, n: int) -> list[int]:
    rng = random.Random(f"G4:{oid}")
    return [rng.getrandbits(63) for _ in range(n)]


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--root", required=True)
    ap.add_argument("--samples", type=int, default=10)
    ap.add_argument("--service", default="http://127.0.0.1:8773")
    ap.add_argument("--only", default="", help="comma-separated outline ids (a quick try)")
    a = ap.parse_args(argv)
    root = Path(a.root)
    S = a.service
    try:
        h = call(S, "/api/health", timeout=5)
    except Exception as e:                                    # noqa: BLE001
        print(f"the service does not answer: {e}")
        return 2
    if h.get("model") != "ready":
        print(f"the service's model is not ready: {h}")
        return 2
    outlines = json.loads((root / "outlines.json").read_text(encoding="utf-8"))
    if a.only:
        keep = set(a.only.split(","))
        outlines = [o for o in outlines if o["id"] in keep]
    groups = defaultdict(list)
    for o in outlines:
        if (o.get("prepare") or {}).get("status") == "READY":
            groups[o["export_path"]].append(o)
    (root / "samples").mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    lock = threading.Lock()
    log = {"started": time.strftime("%Y-%m-%d %H:%M:%S"), "health": h, "samples": a.samples, "jobs": [], "queue": []}
    got = defaultdict(list)
    jobs = []
    for exp, os_ in groups.items():
        body = {"client": "studio-g4-review", "input": {"export_path": exp, "units": [o["unit"] for o in os_]},
                "apartments": [{"key": o["unit"], "samples": a.samples, "seeds": seeds_of(o["id"], a.samples)} for o in os_],
                "interleave": True}
        r = call(S, "/api/model/jobs", body)
        if "job" not in r:
            print(f"job refused for {exp}: {r}")
            return 3
        jobs.append({"job": r["job"], "export": exp, "outlines": [o["id"] for o in os_], "posted_s": round(time.time() - t0, 2),
                     "position": r.get("position"), "by_unit": {o["unit"]: o["id"] for o in os_}})
        print(f"job {r['job']} {len(os_)} outlines, position {r.get('position')}", flush=True)
    log["jobs"] = jobs
    stop = threading.Event()

    def watch_queue():
        while not stop.is_set():
            try:
                q = call(S, "/api/health", timeout=5).get("queue")
            except Exception as e:                            # noqa: BLE001
                q = {"error": str(e)}
            with lock:
                log["queue"].append({"t": round(time.time() - t0, 1), "queue": q})
            stop.wait(15)

    def follow(j):
        after = 0
        while True:
            try:
                r = call(S, f"/api/model/jobs/{j['job']}?after={after}&wait=30", timeout=90)
            except Exception as e:                            # noqa: BLE001
                print(f"{j['job']}: poll failed {e}", flush=True)
                time.sleep(2)
                continue
            now = round(time.time() - t0, 2)
            for res in r.get("results") or []:
                res["received_at"] = now
                oid = j["by_unit"].get(res.get("key"))
                with lock:
                    got[oid].append(res)
                after = max(after, int(res.get("index", after)) + 1)
                print(f"{now:8.1f}s {oid} seed {res.get('seed')} {(res.get('verdict') or {}).get('classification')} "
                      f"{(res.get('timing') or {}).get('sample_s')} s", flush=True)
            j["state"] = r.get("state")
            if r.get("state") in ("done", "stopped", "failed"):
                j["ended_s"] = now
                j["error"] = r.get("error")
                return

    wq = threading.Thread(target=watch_queue, daemon=True)
    wq.start()
    th = [threading.Thread(target=follow, args=(j,)) for j in jobs]
    for t in th:
        t.start()
    for t in th:
        t.join()
    stop.set()
    for o in outlines:
        want = [str(s) for s in seeds_of(o["id"], a.samples)]
        rs = sorted(got.get(o["id"], []), key=lambda r: want.index(str(r.get("seed"))) if str(r.get("seed")) in want else 99)
        (root / "samples" / f"{o['id']}.json").write_text(json.dumps({"outline": o, "seeds": want, "results": rs}), encoding="utf-8")
    log["seconds"] = round(time.time() - t0, 1)
    log["ended"] = time.strftime("%Y-%m-%d %H:%M:%S")
    log["gpu_s"] = round(sum((r.get("timing") or {}).get("sample_s") or 0 for v in got.values() for r in v), 1)
    log["engine_eval_s"] = round(sum((r.get("timing") or {}).get("evaluate_s") or 0 for v in got.values() for r in v), 1)
    log["results"] = sum(len(v) for v in got.values())
    (root / ("generate_only.json" if a.only else "generate.json")).write_text(json.dumps(log, indent=1), encoding="utf-8")
    print(f"done: {log['results']} results in {log['seconds']} s, GPU {log['gpu_s']} s", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
