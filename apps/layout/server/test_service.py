"""Tests of the layout service. Run with local\\envs\\ag050\\python.exe server\\test_service.py [--gpu]

Without --gpu: starts the service without the model on a spare port and checks health, prepare (READY and BLOCKED,
both input forms giving the same engine condition), job errors and the BLOCKED answer.
With --gpu: also loads the model (about 52 s, 25 GB; checks the card first) and runs one job on the real engine:
f0-161 with the seed of the engine's own web app run of 2026-12-10 must give the same labels, every result carries
the engine's verdict, rooms, seed and identity, and stop ends a job early. The card is released at the end.
"""
import base64, hashlib, json, pathlib, subprocess, sys, time, urllib.error, urllib.request

HERE = pathlib.Path(__file__).resolve().parent
HUB = HERE.parents[2]
PY = HUB / "local" / "envs" / "ag050" / "python.exe"
EXPORT = HUB / "apps" / "studio" / "server" / "tests" / "fixtures" / "test_building" / "project" / "subdivisions" / "S1" / "export.json"
REF_SEED = 4036562719755857478   # web app candidate-550ba5b3... (2026-12-10), INVALID, labels64.npy sha below
REF_LABELS = HUB / "local" / "generator_state" / "live_2026-12-10" / "candidates" / "candidate-550ba5b38986da42959de6fce01f742f" / "labels64.npy"
PORT = 8783
FAILS = []


def call(method, path, body=None, timeout=60):
    req = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}", method=method,
                                 data=None if body is None else json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r: return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read())


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail and not ok else ""), flush=True)
    if not ok: FAILS.append(name)


def main():
    gpu = "--gpu" in sys.argv
    if gpu:
        used = int(subprocess.check_output(["nvidia-smi", "--query-gpu=memory.used,memory.total", "--format=csv,noheader,nounits"], text=True).split(",")[0])
        total = int(subprocess.check_output(["nvidia-smi", "--query-gpu=memory.total", "--format=csv,noheader,nounits"], text=True))
        if total - used < 28000: print(f"not enough free memory on the card ({used} of {total} MiB used)"); sys.exit(2)
    state = HUB / "apps" / "layout" / ".state" / "test"
    args = [str(PY), str(HERE / "service.py"), "--port", str(PORT), "--state", str(state)] + ([] if gpu else ["--no-model"])
    proc = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        t = time.time()
        while True:
            try: s, h = call("GET", "/api/health", timeout=2); break
            except OSError:
                if time.time() - t > 60: raise
                time.sleep(0.3)
        t = time.perf_counter(); s, h = call("GET", "/api/health"); ht = time.perf_counter() - t
        check("health answers 200 within 1 s", s == 200 and ht < 1, f"{s} {ht:.2f}s")
        check("health names app, engine and gpu", h.get("app") == "layout" and h.get("gpu") is True and h["engine"]["version"] == "0.5.0")
        check("health says the model state", h.get("model") == ("loading" if gpu else "off"), h.get("model"))

        # A second start on the same port must end at once, before a model or a worker (no --gpu here: it must not get that far).
        try:
            second = subprocess.run([str(PY), str(HERE / "service.py"), "--port", str(PORT), "--state", str(state), "--no-model"],
                                    capture_output=True, text=True, timeout=30)
            check("a second start on the taken port exits with code 1", second.returncode == 1 and "already in use" in second.stderr,
                  f"{second.returncode} {second.stderr[-200:]}")
        except subprocess.TimeoutExpired: check("a second start on the taken port exits with code 1", False, "still running after 30 s")
        s, h2 = call("GET", "/api/health")
        check("the first service still answers after the refused start", s == 200 and h2.get("app") == "layout")

        s, p = call("POST", "/api/model/prepare", {"export_path": str(EXPORT), "units": ["f0-161", "f1-192"]})
        a = {x["key"]: x for x in p.get("apartments", [])}
        check("prepare: f0-161 READY", s == 200 and a.get("f0-161", {}).get("status") == "READY", str(p)[:200])
        check("prepare: f1-192 BLOCKED with the engine's reason", a.get("f1-192", {}).get("blockers") == ["canonical_polygon_off_grid_no_silent_snap"])
        doc = json.loads(EXPORT.read_text(encoding="utf-8")); fl = doc["options"][0]["floors"][0]
        plain = {"building": {k: doc["building"][k] for k in ("contours", "cores", "supportPoints")}, "corridors": fl.get("corridors", []),
                 "units": [{k: u[k] for k in ("id", "typeName", "rings", "entrance")} for u in fl["units"] if u["id"] == "f0-161"]}
        s, p2 = call("POST", "/api/model/prepare", plain)
        check("form (b) gives the engine condition of form (a)", s == 200 and p2["apartments"][0]["condition_id"] == a["f0-161"]["condition_id"])
        check("f0-161 is the web app's input", a["f0-161"]["condition_id"].endswith("a3f8") and a["f0-161"]["input_sha256"].startswith("fae22f8a"))

        s, e = call("POST", "/api/model/jobs", {"input": {"export_path": str(EXPORT)}, "apartments": [{"key": "f1-192"}]})
        check("a job of BLOCKED apartments is refused with 409", s == 409 and e["error"]["code"] == "blocked")
        s, e = call("POST", "/api/model/jobs", {"input": {"export_path": str(EXPORT)}, "apartments": [{"key": "f0-161", "samples": 0}]})
        check("bad sample count is refused with 400", s == 400)
        s, e = call("POST", "/api/model/jobs", {"input": {"export_path": str(EXPORT)}, "apartments": [{"key": "f0-161", "bedrooms": 7}]})
        check("bad bedroom count is refused with 400", s == 400)
        s, e = call("GET", "/api/model/jobs/j-none")
        check("unknown job is 404", s == 404)

        if gpu:
            s, j = call("POST", "/api/model/jobs", {"client": "test", "input": {"export_path": str(EXPORT)},
                                                    "apartments": [{"key": "f0-161", "samples": 2, "seeds": [REF_SEED]},
                                                                   {"key": "f0-163", "samples": 6, "until": "first_valid"}]})
            check("job accepted 202", s == 202, str(j)[:200])
            jid = j["job"]; after = 0; results = []; t0 = time.time()
            while time.time() - t0 < 400:
                s, v = call("GET", f"/api/model/jobs/{jid}?after={after}&wait=20", timeout=40)
                results += v["results"]; after = len(results)
                if v["state"] in ("done", "stopped", "failed"): break
            check("job ends", v["state"] in ("done", "stopped"), f"{v['state']} {v.get('error')}")
            ref = [r for r in results if r["key"] == "f0-161" and r["seed"] == str(REF_SEED)]
            import numpy as np
            if ref:
                y = np.frombuffer(base64.b64decode(ref[0]["labels64"]), np.uint8).reshape(64, 64)
                check("same input and seed as the web app give the same labels", np.array_equal(y, np.load(REF_LABELS)))
                check("and the same verdict (INVALID, 3 of 4 bedrooms)", ref[0]["verdict"]["classification"] == "INVALID" and ref[0]["verdict"]["bedrooms"] == 3)
            else: check("reference result present", False)
            r0 = results[0] if results else {}
            check("results carry verdict, rooms, identity, timing", all(k in r0 for k in ("verdict", "rooms", "identity", "timing", "seed")))
            check("identity has checkpoint and input sha", bool(r0.get("identity", {}).get("checkpoint_sha256")) and bool(r0.get("identity", {}).get("input_sha256")))
            keys = [r["key"] for r in results]
            check("interleaved: the second apartment starts before the first ends", "f0-163" in keys[:2], str(keys))
            f63 = [r for r in results if r["key"] == "f0-163"]
            stopped_ok = (any(r["verdict"]["classification"] == "EXACT_VALID" for r in f63) and f63[-1]["verdict"]["classification"] == "EXACT_VALID") or len(f63) == 6
            check("until first_valid stops at the first valid one", stopped_ok, str([r["verdict"]["classification"] for r in f63]))
            st = [r["timing"]["sample_s"] for r in results]
            print(f"  {len(results)} samples, {min(st)} to {max(st)} s each; load {call('GET', '/api/health')[1].get('load_s')} s")
            s, j = call("POST", "/api/model/jobs", {"client": "test", "input": {"export_path": str(EXPORT)}, "apartments": [{"key": "f0-164", "samples": 10}]})
            time.sleep(4); call("POST", f"/api/model/jobs/{j['job']}/stop", {})
            time.sleep(4); s, v = call("GET", f"/api/model/jobs/{j['job']}")
            check("stop ends a job early", v["state"] == "stopped" and v["done"] < 10, f"{v['state']} {v['done']}")
    finally:
        try: call("POST", "/api/shutdown", {}, timeout=10)
        except OSError: pass
        try: proc.wait(30)
        except subprocess.TimeoutExpired: proc.kill(); FAILS.append("shutdown within 30 s")
        tail = proc.stdout.read()[-1500:] if proc.stdout else ""
        check("service stopped and released the card", proc.returncode is not None and "card released" in tail, tail[-300:])
    print(f"{'ALL PASS' if not FAILS else str(len(FAILS)) + ' FAILED: ' + ', '.join(FAILS)}")
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    main()
