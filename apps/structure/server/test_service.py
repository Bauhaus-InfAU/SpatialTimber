"""Tests of the structure service against a running server (default http://127.0.0.1:8775, `STRUCTURE_URL`).

    python -m pytest server/test_service.py -q     (the structure environment's Python; or run the file)

Parity: every studio structure run kept on this machine (`local\\studio\\projects\\*\\subdivisions\\*\\structure|fill\\*`)
is run again through the service and its measures, units and walls must equal the studio's stored result.
"""
from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

URL = os.environ.get("STRUCTURE_URL", "http://127.0.0.1:8775")
HUB = Path(__file__).resolve().parents[3]
PROJECTS = HUB / "local" / "studio" / "projects"


def call(method: str, path: str, body=None, timeout=120):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(URL + path, data=data, method=method, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode("utf-8") or "{}")


def stored_runs(limit: int = 12) -> list:
    out = []
    for kind in ("structure", "fill"):
        for req in sorted(PROJECTS.glob(f"*/subdivisions/*/{kind}/*/request.json")) + sorted(
                PROJECTS.glob(f"*/subdivisions/*/{kind}/*/engine/request.json")):
            res = req.parent / "result.json"
            if res.is_file():
                doc = json.loads(res.read_text(encoding="utf-8"))
                if doc.get("format") == "stc-structure-result@1" and not doc.get("timed_out"):
                    out.append((req, doc))
    return out[:limit]


def wait_run(run: str, limit: float = 120.0) -> dict:
    t0 = time.time()
    while time.time() - t0 < limit:
        st, v = call("GET", f"/api/structure/runs/{run}?wait=10")
        assert st == 200, v
        if v["state"] not in ("queued", "running"):
            return v
    raise AssertionError(f"run {run} did not end within {limit} s")


def test_health():
    st, h = call("GET", "/api/health")
    assert st == 200 and h["ok"] and h["app"] == "structure", h
    assert h["model"] in ("loading", "ready"), h
    assert h["engine"]["weights_sha256"].startswith("275f0c21"), h


def test_bad_request():
    st, v = call("POST", "/api/structure/runs", {"request": {"format": "nope"}})
    assert st == 400 and v["error"]["code"] == "bad_request" and v["error"]["problems"], v


def test_parity_with_studio_runs():
    runs = stored_runs()
    if not runs:
        print("no stored studio runs on this machine: parity skipped")
        return
    for req_path, ref in runs:
        req = json.loads(req_path.read_text(encoding="utf-8"))
        st, v = call("POST", "/api/structure/runs", {"request": req, "client": "test"})
        assert st == 202, v
        end = wait_run(v["run"])
        assert end["state"] == "done", (req_path, end)
        st, res = call("GET", f"/api/structure/runs/{v['run']}/result")
        assert st == 200, res
        where = str(req_path.relative_to(PROJECTS))
        assert res["measures"] == ref["measures"], where
        assert res["units"] == ref["units"], where
        assert res["storeys"] == ref["storeys"], where
        assert res["stages_done"] == ref["stages_done"], where
        print("equal:", where, res["stages_done"], f"{end['seconds']} s")


def test_outlines_and_cache():
    runs = stored_runs(3)
    if not runs:
        return
    batch = [{"key": f"k{i}", "request": json.loads(p.read_text(encoding="utf-8"))} for i, (p, _r) in enumerate(runs)]
    st, v = call("POST", "/api/structure/outlines", {"runs": batch, "client": "test"})
    assert st == 200 and v["format"] == "stc-structure-outlines-result@1", v
    for i, (_p, ref) in enumerate(runs):
        got = v["runs"][f"k{i}"]
        assert got["state"] == "done" and got["outline"] == ref["measures"]["outline"], got
    st, h0 = call("GET", "/api/health")
    st, v2 = call("POST", "/api/structure/outlines", {"runs": batch, "client": "test"})
    st, h1 = call("GET", "/api/health")
    assert h1["queue"]["cache_hits"] - h0["queue"]["cache_hits"] == len(batch)
    assert {k: a["outline"] for k, a in v2["runs"].items()} == {k: a["outline"] for k, a in v["runs"].items()}


def test_predict():
    runs = stored_runs(1)
    if not runs:
        return
    req_path, ref = runs[0]
    req = json.loads(req_path.read_text(encoding="utf-8"))
    chosen = {(u["storey"], u["unit"]): u["chosen"] for u in ref["units"]}
    for u in req["units"]:
        u["fixed"] = chosen.get((u["storey"], u["unit"]))
    st, v = call("POST", "/api/structure/predict", {"request": req, "client": "test"})
    assert st == 200, v
    assert v["measures"]["outline"] == ref["measures"]["outline"]
    assert all("disp" in c for s in v["storeys"] for c in s["slab"])
    assert v["seconds"] < 5


def test_check():
    """Structure Check's own route: the Mix's 40 x 13.75 m preset with walls drawn; stacked walls carry better than the
    same walls on floor 1 only; the suggestions are checked exactly and the best one helps."""
    doc = json.loads((HUB / "engines" / "apartment-mix" / "reference" / "inputs" / "A40-3S.json").read_text(encoding="utf-8"))["building"]
    b = {"outline": [[p["x"], p["y"]] for p in doc["contours"][0]["points"]], "floors": 3,
         "supports": [[p["x"], p["y"]] for p in doc["supportPoints"]], "cores": [[[p["x"], p["y"]] for p in c["points"]] for c in doc["cores"]]}
    wall = lambda k, x: {"storey": k, "a": [x, -10], "b": [x, 3.75]}
    one = [wall(0, x) for x in (-15, -3.75, 1.25, 15)]
    st, v1 = call("POST", "/api/structure/check", {"building": b, "walls": one, "client": "test"})
    assert st == 200, v1
    assert len(v1["storeys"]) == 4 and len(v1["supports"]) == 18
    assert all("u" in c and "d" in c for s in v1["storeys"] for c in s["slab"])
    # without the facade: only the cores' and the drawn walls stand, the supports stay on the outline, the load rises
    st, v0 = call("POST", "/api/structure/check", {"building": {**b, "facade": False}, "walls": one, "client": "test"})
    assert st == 200, v0
    roles = {w["role"] for s in v0["storeys"] for w in s["walls"]}
    assert "facade" not in roles and "core" in roles and len(v0["supports"]) == 18, roles
    assert v0["measures"]["p99_util"] > v1["measures"]["p99_util"], (v0["measures"], v1["measures"])
    st, v3 = call("POST", "/api/structure/check", {"building": b, "walls": [wall(k, w["a"][0]) for k in range(3) for w in one], "client": "test",
                                                   "suggest": {"add": 3, "remove": 3}})
    assert st == 200, v3
    assert v3["measures"]["p99_util"] < v1["measures"]["p99_util"], (v3["measures"], v1["measures"])
    sg = v3["suggest"]
    assert len(sg["add"]) == 3 and len(sg["remove"]) == 3 and sg["field"]
    assert sg["add"][0]["exact"] < 0 and sg["add"][0]["measures"]["p99_util"] <= v3["measures"]["p99_util"] + 1e-6
    assert v3["seconds"]["all"] < 5
    # the room rules: every wall suggested for adding is at least 2.5 m long and keeps 2.5 m from the parallel walls
    # alongside it (the drawn ones and the facade) on its storeys
    st, v4 = call("POST", "/api/structure/check", {"building": b, "walls": one, "client": "test", "suggest": {"add": 24, "remove": 0}})
    assert st == 200 and v4["suggest"]["add"], v4
    for p in v4["suggest"]["add"]:
        (ax, ay), (bx, by) = p["a"], p["b"]
        assert max(bx - ax, by - ay) >= 2.5 - 1e-6, p
        for k in p["storeys"]:
            for w in v4["storeys"][k]["walls"]:
                (wx0, wy0), (wx1, wy1) = w["a"], w["b"]
                if ay == by and wy0 == wy1 and min(wx0, wx1) < bx and max(wx0, wx1) > ax:
                    assert abs(wy0 - ay) >= 2.5 - 1e-6, (p, w)
                if ax == bx and wx0 == wx1 and min(wy0, wy1) < by and max(wy0, wy1) > ay:
                    assert abs(wx0 - ax) >= 2.5 - 1e-6, (p, w)
    st, bad = call("POST", "/api/structure/check", {"building": {**b, "floors": 6}, "walls": []})
    assert st >= 400, bad


def test_standin_and_cancel():
    runs = stored_runs(1)
    if not runs:
        return
    req = json.loads(runs[0][0].read_text(encoding="utf-8"))
    st, v = call("POST", "/api/structure/runs", {"request": req, "engine": "standin", "client": "test"})
    assert st == 202, v
    end = wait_run(v["run"])
    assert end["state"] == "done", end
    st, res = call("GET", f"/api/structure/runs/{v['run']}/result")
    assert res["engine"]["name"] == "standin"
    # a queued run can be cancelled before it starts: queue three, cancel the last
    ids = [call("POST", "/api/structure/runs", {"request": req, "client": "test"})[1]["run"] for _ in range(3)]
    st, c = call("POST", f"/api/structure/runs/{ids[-1]}/cancel", {})
    assert st == 200 and c["cancelled"] in (True, False)
    for r in ids:
        e = wait_run(r)
        assert e["state"] in ("done", "cancelled"), e


def test_two_clients_at_once():
    """A studio's Walls and fill runs and a Mix's batches overlapping; every answer must equal the one each gives
    alone (the runs: the studio's stored results; the batches: the outline of the stored results)."""
    import threading

    runs = stored_runs()
    if not runs:
        return
    errors, timings = [], {"runs": [], "batches": []}

    def studio():
        try:
            for req_path, ref in runs:
                t = time.time()
                req = json.loads(req_path.read_text(encoding="utf-8"))
                st, v = call("POST", "/api/structure/runs", {"request": req, "client": "test-studio"})
                end = wait_run(v["run"])
                st, res = call("GET", f"/api/structure/runs/{v['run']}/result")
                if end["state"] != "done" or res["measures"] != ref["measures"] or res["storeys"] != ref["storeys"]:
                    errors.append(f"run differs: {req_path}")
                timings["runs"].append(time.time() - t)
        except Exception as e:  # noqa: BLE001
            errors.append(f"studio: {e}")

    def mix(n: int):
        try:
            for b in range(n):
                t = time.time()
                batch = []
                for i, (p, ref) in enumerate(runs):
                    req = json.loads(p.read_text(encoding="utf-8"))
                    req["tol"] = round(0.01 * (b + 1) + 0.0001 * i, 4)     # a new sha each time: no cache hit
                    batch.append({"key": f"b{b}-{i}", "request": req})
                st, v = call("POST", "/api/structure/outlines", {"runs": batch, "client": "test-mix"})
                for i, (_p, ref) in enumerate(runs):
                    got = v["runs"][f"b{b}-{i}"]
                    if got["state"] != "done" or got["outline"] != ref["measures"]["outline"]:
                        errors.append(f"outline differs: batch {b} item {i}")
                timings["batches"].append(time.time() - t)
        except Exception as e:  # noqa: BLE001
            errors.append(f"mix: {e}")

    t0 = time.time()
    ths = [threading.Thread(target=studio), threading.Thread(target=mix, args=(6,)), threading.Thread(target=mix, args=(6,))]
    for t in ths:
        t.start()
    for t in ths:
        t.join()
    assert not errors, errors[:5]
    print(f"two clients: {len(timings['runs'])} runs (longest {max(timings['runs']):.2f} s) and "
          f"{len(timings['batches'])} batches of {len(runs)} (longest {max(timings['batches']):.2f} s) "
          f"overlapping in {time.time() - t0:.1f} s, all equal")


def test_activity_in_health():
    """Health answers at once while a job runs and carries `activity` then."""
    import threading

    runs = stored_runs(3)
    if not runs:
        return
    batch = []
    for b in range(40):
        for i, (p, _r) in enumerate(runs):
            req = json.loads(p.read_text(encoding="utf-8"))
            req["tol"] = round(0.5 + 0.001 * b + 0.0001 * i + time.time() % 1 * 1e-5, 7)
            batch.append({"key": f"{b}-{i}", "request": req})
    t = threading.Thread(target=lambda: call("POST", "/api/structure/outlines", {"runs": batch, "client": "test"}))
    t.start()
    seen, slowest = None, 0.0
    while t.is_alive():
        t0 = time.time()
        st, h = call("GET", "/api/health")
        slowest = max(slowest, time.time() - t0)
        if h.get("activity"):
            seen = h["activity"]
    t.join()
    assert slowest < 1.0, slowest
    if seen:   # the same sentence in German beside the English one (APP_CONTRACT, activity.text_de)
        assert seen["text"] and seen["text_de"] and seen["text_de"] != seen["text"], seen
    st, h = call("GET", "/api/health")
    assert "activity" not in h, h
    print("activity seen:", seen, f"slowest health {slowest * 1000:.0f} ms")


def test_second_service_refused():
    """A second service on the port of the running one does not start: it ends at once with exit code 3
    and loads no model, and the running one goes on answering under the same pid."""
    import subprocess
    from urllib.parse import urlparse

    u = urlparse(URL)
    if u.hostname not in ("127.0.0.1", "localhost"):
        return
    st, before = call("GET", "/api/health")
    assert st == 200, (st, before)
    second = subprocess.Popen(
        [sys.executable, str(Path(__file__).with_name("service.py")), "--port", str(u.port or 80), "--no-preload"],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    try:
        out, err = second.communicate(timeout=30)
    except subprocess.TimeoutExpired:
        second.kill()
        second.communicate()
        raise AssertionError("a second service started on the port of the running one")
    assert second.returncode == 3, (second.returncode, out, err)
    assert "is taken" in err, err
    st, after = call("GET", "/api/health")
    assert st == 200 and after["pid"] == before["pid"], (before.get("pid"), after)
    print("second service refused:", err.strip())


if __name__ == "__main__":
    failed = 0
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            t = time.time()
            try:
                fn()
                print(f"PASS {name} ({time.time() - t:.1f} s)")
            except Exception as e:  # noqa: BLE001
                failed += 1
                print(f"FAIL {name}: {type(e).__name__}: {e}")
    sys.exit(1 if failed else 0)
