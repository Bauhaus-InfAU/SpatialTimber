"""
Local surrogate server for the "Analyze with surrogate" button in apartment-mix-app.

    python -m stbridge serve --surrogate PATH/TO/SpatialTimber-FEM_Surrogate [--composer PATH/TO/SpatialTimber-Building_Composer]

Loads the model once and keeps it warm. Listens on 127.0.0.1 only.

    GET  /health                    {"ok": true, "device": ..., "settings": {...}}
    POST /analyze                   body: the export JSON (same document as "Export all options").
                                    Optional query overrides: ?facade_walls=1&permute_floors=0&core_walls=0&rank_by=p99
                                    &support_exclude=0 counts the slab cells at the supports again.
                                    &furnish=1&furnish_options=5&objective=max fills the apartments of the best
                                    options with pool interiors (stbridge furnish; needs --composer).
                                    -> {"run": id, "report": "/runs/<id>/report.html", "summary": {...}}
    POST /runs/<id>/edit            body {"rank", "storey", "unit", "base", "grid", "types"}: a hand-edited interior
                                    (cells reassigned to rooms) put into one unit, evaluated (stbridge/view.py edit)
    POST /runs/<id>/thin            body {"rank": n, "tol": 0.05} or {"rank": n, "reset": true}: interior walls of
                                    option n built non-load-bearing where the surrogate allows it (stbridge/thin.py)
    POST /runs/<id>/reloop          body {"rank": n, "order": "greedy"|"reverse"|"worst", "keepManual": true}: a second
                                    greedy pass over option n from its current plans (stbridge/reloop.py)
    POST /coverage                  body: an export with the option(s) on screen (needs --composer)
                                    -> {"options": [[{"floor": n, "units": {unit_id: plans}}]], "seconds": ...}
                                    pool plans per apartment, with the placement's filters
    GET  /runs/<id>/<file>          report.html, ranking.csv, ranking.json, inputs.npy, furnish.json
    GET  /                          list of past runs, newest first

Runs are kept in --runs (default: surrogate-bridge/runs/).
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import threading
import time
import traceback
from dataclasses import asdict, replace
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from . import evaluate
from .evaluate import RANK_BY, Evaluator
from .furnish import coverage, furnish, write_outputs
from .pipeline import Settings, analyze, check_export
from .pool import PoolIndex, load_pool
from .thin import thin as thin_walls
from .view import edit as edit_interior
from .reloop import reloop as reloop_option
from .view import swap as swap_interior

MAX_BODY = 64 * 1024 * 1024
FILES = {"report.html", "ranking.csv", "ranking.json", "inputs.npy", "furnish.json", "view.json"}
DEFAULT_RUNS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "runs")


def _flag(q: dict, key: str, default: bool) -> bool:
    v = q.get(key, [None])[0]
    return default if v is None else v.lower() in ("1", "true", "yes", "on")


def make_handler(ev: Evaluator, defaults: Settings, runs: str, lock: threading.Lock, composer: str | None = None):
    pool = []   # loaded on the first furnish or coverage request, then kept
    indexes = {}            # frame.swap -> PoolIndex
    pool_lock = threading.Lock()

    def load():
        with pool_lock:
            if not pool:
                pool.extend(load_pool(composer))
                print(f"  pool: {len(pool)} drawings from {composer}")
        return pool

    def index_for(swap: bool):
        drawings = load()
        with pool_lock:
            if swap not in indexes:
                indexes[swap] = PoolIndex(drawings, transpose=swap)
            return indexes[swap]

    class Handler(BaseHTTPRequestHandler):
        server_version = "stbridge/1"

        def log_message(self, fmt, *a):
            print(f"[{time.strftime('%H:%M:%S')}] {self.command} {self.path} - {fmt % a}")

        def _cors(self):
            # Only the local app talks to this server; it binds to 127.0.0.1.
            self.send_header("Access-Control-Allow-Origin", self.headers.get("Origin") or "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Private-Network", "true")

        def _send(self, code: int, body: bytes, ctype: str):
            self.send_response(code)
            self._cors()
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _json(self, code: int, obj):
            self._send(code, json.dumps(obj).encode(), "application/json")

        def do_OPTIONS(self):
            self.send_response(204)
            self._cors()
            self.end_headers()

        def do_GET(self):
            url = urlparse(self.path)
            parts = [p for p in url.path.split("/") if p]
            if url.path == "/health":
                return self._json(200, {"ok": True, "device": str(ev.device), "settings": asdict(defaults)})
            if not parts:
                return self._send(200, self._index().encode(), "text/html; charset=utf-8")
            if len(parts) == 3 and parts[0] == "runs" and parts[2] in FILES and parts[1].replace("-", "").isalnum():
                path = os.path.join(runs, parts[1], parts[2])
                if os.path.isfile(path):
                    with open(path, "rb") as f:
                        body = f.read()
                    ctype = mimetypes.guess_type(path)[0] or "application/octet-stream"
                    if ctype.startswith("text/"):
                        ctype += "; charset=utf-8"
                    return self._send(200, body, ctype)
            self._json(404, {"error": "not found"})

        def do_POST(self):
            url = urlparse(self.path)
            parts = [p for p in url.path.split("/") if p]
            if len(parts) == 3 and parts[0] == "runs" and parts[2] == "swap" and parts[1].replace("-", "").isalnum():
                return self._swap(parts[1])
            if len(parts) == 3 and parts[0] == "runs" and parts[2] == "edit" and parts[1].replace("-", "").isalnum():
                return self._edit(parts[1])
            if len(parts) == 3 and parts[0] == "runs" and parts[2] == "thin" and parts[1].replace("-", "").isalnum():
                return self._thin(parts[1])
            if len(parts) == 3 and parts[0] == "runs" and parts[2] == "reloop" and parts[1].replace("-", "").isalnum():
                return self._reloop(parts[1])
            if url.path == "/coverage":
                return self._coverage()
            if url.path != "/analyze":
                return self._json(404, {"error": "not found"})
            n = int(self.headers.get("Content-Length") or 0)
            if n <= 0 or n > MAX_BODY:
                return self._json(413 if n else 400, {"error": f"body must be 1 byte to {MAX_BODY} bytes"})
            try:
                export = check_export(json.loads(self.rfile.read(n)))
                q = parse_qs(url.query)
                rank_by = q.get("rank_by", [defaults.rank_by])[0]
                if rank_by not in RANK_BY:
                    raise ValueError(f"rank_by must be one of {RANK_BY}")
                s = replace(
                    defaults,
                    facade_walls=_flag(q, "facade_walls", defaults.facade_walls),
                    core_walls=_flag(q, "core_walls", defaults.core_walls),
                    permute_floors=_flag(q, "permute_floors", defaults.permute_floors),
                    rank_by=rank_by,
                )
                support_exclude = _flag(q, "support_exclude", True)
                do_furnish = _flag(q, "furnish", False)
                n_furnish = int(q.get("furnish_options", ["5"])[0])
                objective = q.get("objective", ["max"])[0]
                if objective not in ("max", "top"):
                    raise ValueError("objective must be max or top")
                if do_furnish and not composer:
                    raise ValueError("filling from the pool needs the server started with --composer PATH/TO/SpatialTimber-Building_Composer")
            except (ValueError, KeyError, TypeError) as e:
                return self._json(400, {"error": str(e)})

            run = time.strftime("%Y%m%d-%H%M%S") + f"-{int(time.time() * 1000) % 1000:03d}"
            name = (export.get("exportedAt") or run).replace(":", "-")
            try:
                with lock:  # one model, one analysis at a time
                    evaluate.SUPPORT_EXCLUDE = support_exclude
                    t0 = time.perf_counter()
                    if do_furnish:
                        res = furnish(export, ev, load(), n_furnish, objective, facade_walls=s.facade_walls)
                        rows = write_outputs(os.path.join(runs, run), export, *res, objective, f"apartment-mix {name}",
                                             facade_walls=s.facade_walls)
                    else:
                        sm = analyze(export, ev, os.path.join(runs, run), s, f"apartment-mix {name}")
                    took = time.perf_counter() - t0
            except Exception as e:  # report to the app instead of dropping the connection
                traceback.print_exc()
                return self._json(500, {"error": f"{type(e).__name__}: {e}"})
            if do_furnish:
                top = rows[0]
                print(f"  run {run}: furnished {len(rows)} options ({objective}), {took:.2f}s")
                return self._json(200, {
                    "run": run,
                    "report": f"/runs/{run}/report.html",
                    "view": f"/runs/{run}/view.json",
                    "seconds": round(took, 3),
                    "summary": {
                        "options": len(rows),
                        "evaluated_wall_maps": len(res[0]),
                        "settings": {"furnish": True, "objective": objective, "support_exclude": support_exclude},
                        "best": {"option_index": top["option_index"], "p99_util": top["p99_util"],
                                 "max_util": top["max_util"], "floor_order": top["floor_order"]},
                    },
                })
            print(f"  run {run}: {sm['options']} options, {sm['evaluated_wall_maps']} wall maps, {took:.2f}s")
            top = sm["ranking"][0]
            self._json(200, {
                "run": run,
                "report": f"/runs/{run}/report.html",
                "seconds": round(took, 3),
                "summary": {
                    "options": sm["options"],
                    "evaluated_wall_maps": sm["evaluated_wall_maps"],
                    "settings": sm["settings"],
                    "best": {k: top[k] for k in ("option_index", "p99_util", "max_util", "floor_order")},
                },
            })

        def _edit(self, run_id: str):
            """Put a hand-edited interior (cells reassigned to rooms on the page) into one unit and evaluate."""
            folder = os.path.join(runs, run_id)
            if not os.path.isfile(os.path.join(folder, "state.pkl")):
                return self._json(404, {"error": f"run {run_id} has no state.pkl (made before swaps existed)"})
            try:
                n = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(n)) if n else {}
                args = (int(body["rank"]), int(body["storey"]), str(body["unit"]), str(body["base"]),
                        str(body["grid"]), list(body["types"]))
            except (ValueError, KeyError, TypeError) as e:
                return self._json(400, {"error": f"bad edit request: {e}"})
            try:
                with lock:
                    t0 = time.perf_counter()
                    entry = edit_interior(folder, ev, *args)
                    took = time.perf_counter() - t0
            except ValueError as e:
                return self._json(400, {"error": str(e)})
            except Exception as e:
                traceback.print_exc()
                return self._json(500, {"error": f"{type(e).__name__}: {e}"})
            print(f"  run {run_id}: option {args[0]} storey {args[1]} unit {args[2]} edited from {args[3]}, "
                  f"max {entry['metrics']['max_util']:.2f}, {took:.2f}s")
            return self._json(200, {"option": entry, "seconds": round(took, 3)})

        def _thin(self, run_id: str):
            """Build interior walls of one option non-load-bearing where the surrogate allows it (result page)."""
            folder = os.path.join(runs, run_id)
            if not os.path.isfile(os.path.join(folder, "state.pkl")):
                return self._json(404, {"error": f"run {run_id} has no state.pkl (made before swaps existed)"})
            try:
                n = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(n)) if n else {}
                rank = int(body["rank"])
                tol = None if body.get("reset") else float(body.get("tol", 0.05))
            except (ValueError, KeyError, TypeError) as e:
                return self._json(400, {"error": f"bad thin request: {e}"})
            try:
                with lock:
                    t0 = time.perf_counter()
                    entry = thin_walls(folder, ev, rank, tol)
                    took = time.perf_counter() - t0
            except ValueError as e:
                return self._json(400, {"error": str(e)})
            except Exception as e:
                traceback.print_exc()
                return self._json(500, {"error": f"{type(e).__name__}: {e}"})
            t = entry.get("thinning") or {}
            print(f"  run {run_id}: option {rank} thinned (tol {tol}): {t.get('pieces', 0)} of {t.get('piecesAll', 0)} pieces, "
                  f"{t.get('removedM', 0)} m, max {entry['metrics']['max_util']:.2f}, {took:.1f}s")
            return self._json(200, {"option": entry, "seconds": round(took, 3)})

        def _reloop(self, run_id: str):
            """Second greedy pass over one option, from the plans already in it (result page)."""
            folder = os.path.join(runs, run_id)
            if not os.path.isfile(os.path.join(folder, "state.pkl")):
                return self._json(404, {"error": f"run {run_id} has no state.pkl (made before swaps existed)"})
            try:
                n = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(n)) if n else {}
                rank = int(body["rank"])
                order = str(body.get("order", "greedy"))
                keep = bool(body.get("keepManual", True))
            except (ValueError, KeyError, TypeError) as e:
                return self._json(400, {"error": f"bad reloop request: {e}"})
            try:
                with lock:
                    t0 = time.perf_counter()
                    entry = reloop_option(folder, ev, rank, order, keep)
                    took = time.perf_counter() - t0
            except ValueError as e:
                return self._json(400, {"error": str(e)})
            except Exception as e:
                traceback.print_exc()
                return self._json(500, {"error": f"{type(e).__name__}: {e}"})
            r = entry.get("reloop") or {}
            print(f"  run {run_id}: option {rank} relooped ({order}): {r.get('changed', 0)} of {r.get('visited', 0)} changed, "
                  f"{r.get('passes', 0)} passes, max {entry['metrics']['max_util']:.2f}, {took:.1f}s")
            return self._json(200, {"option": entry, "seconds": round(took, 3)})

        def _coverage(self):
            """Pool plans per apartment of the option on screen (apartment generator, live)."""
            if not composer:
                return self._json(400, {"error": "the pool check needs the server started with --composer"})
            n = int(self.headers.get("Content-Length") or 0)
            if n <= 0 or n > MAX_BODY:
                return self._json(413 if n else 400, {"error": f"body must be 1 byte to {MAX_BODY} bytes"})
            try:
                export = check_export(json.loads(self.rfile.read(n)))
                t0 = time.perf_counter()
                out = coverage(export, index_for)
                took = time.perf_counter() - t0
            except (ValueError, KeyError, TypeError) as e:
                return self._json(400, {"error": str(e)})
            except Exception as e:
                traceback.print_exc()
                return self._json(500, {"error": f"{type(e).__name__}: {e}"})
            return self._json(200, {"options": out, "seconds": round(took, 3)})

        def _swap(self, run_id: str):
            """Put another pool interior into one unit of a furnished option and evaluate it again (result page)."""
            folder = os.path.join(runs, run_id)
            if not os.path.isfile(os.path.join(folder, "state.pkl")):
                return self._json(404, {"error": f"run {run_id} has no state.pkl (made before swaps existed)"})
            try:
                n = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(n)) if n else {}
                args = (int(body["rank"]), int(body["storey"]), str(body["unit"]), str(body["drawing"]))
            except (ValueError, KeyError, TypeError) as e:
                return self._json(400, {"error": f"bad swap request: {e}"})
            try:
                with lock:
                    t0 = time.perf_counter()
                    entry = swap_interior(folder, ev, *args)
                    took = time.perf_counter() - t0
            except ValueError as e:
                return self._json(400, {"error": str(e)})
            except Exception as e:
                traceback.print_exc()
                return self._json(500, {"error": f"{type(e).__name__}: {e}"})
            print(f"  run {run_id}: option {args[0]} storey {args[1]} unit {args[2]} -> {args[3]}, "
                  f"max {entry['metrics']['max_util']:.2f}, {took:.2f}s")
            return self._json(200, {"option": entry, "seconds": round(took, 3)})

        def _index(self) -> str:
            items = []
            if os.path.isdir(runs):
                for r in sorted(os.listdir(runs), reverse=True)[:50]:
                    if os.path.isfile(os.path.join(runs, r, "report.html")):
                        items.append(f'<li><a href="/runs/{r}/report.html">{r}</a></li>')
            return ("<!doctype html><meta charset=utf-8><title>stbridge</title>"
                    "<body style='font:14px system-ui;padding:16px'><h1 style='font-size:18px'>Surrogate-Läufe</h1>"
                    f"<p>Modell auf {ev.device}</p><ul>{''.join(items) or '<li>noch keine</li>'}</ul>")

    return Handler


def main(argv=None):
    from .cli import add_settings_args, settings_from

    ap = argparse.ArgumentParser(prog="stbridge serve", description="Local surrogate server for apartment-mix-app.")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--runs", default=DEFAULT_RUNS, help="folder for the run results")
    ap.add_argument("--composer", help="SpatialTimber-Building_Composer clone; enables filling apartments from its pool")
    add_settings_args(ap)
    args = ap.parse_args(argv)

    t0 = time.perf_counter()
    ev = Evaluator(args.surrogate, device=args.device, batch_size=args.batch)
    os.makedirs(args.runs, exist_ok=True)
    srv = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(ev, settings_from(args), args.runs, threading.Lock(), args.composer))
    print(f"model loaded on {ev.device} in {time.perf_counter() - t0:.1f}s")
    print(f"listening on http://127.0.0.1:{args.port}  (runs in {args.runs})")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
