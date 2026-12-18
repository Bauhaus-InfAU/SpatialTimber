"""Structure Check's server and the resident structure service: 127.0.0.1:8775.

    python server/service.py [--port 8775] [--device auto|cpu|cuda]

Loads the structure model once at start (well under a second on the card) and answers the studio, the Apartment Mix and
this app's page. The contract is `../INTERFACE.md`. Serves the built page (`../web/dist`) at `/`.
"""
from __future__ import annotations

import argparse
import json
import mimetypes
import os
import signal
import socket
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from engine import STATE, StructureEngine, load_options, _read  # noqa: E402

API = "/api/structure/"
MAX_BODY = 256 * 1024 * 1024


class HttpError(Exception):
    def __init__(self, status: int, code: str, message: str, **extra):
        super().__init__(message)
        self.status, self.code, self.message, self.extra = status, code, message, extra


def make_handler(eng: StructureEngine, dist: Path, stop_server):
    class Handler(BaseHTTPRequestHandler):
        server_version = "StructureCheck/1"
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt, *args):      # quiet: only errors are printed
            pass

        # -------------------------------------------------------------- plumbing
        def _send(self, status: int, body: bytes, ctype: str) -> None:
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def _json(self, status: int, doc) -> None:
            self._send(status, json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8"),
                       "application/json; charset=utf-8")

        def _file(self, p: Path) -> None:
            self._send(200, p.read_bytes(), mimetypes.guess_type(p.name)[0] or "application/octet-stream")

        def _body(self):
            n = int(self.headers.get("Content-Length") or 0)
            if n > MAX_BODY:
                raise HttpError(413, "too_large", "the body is too large")
            raw = self.rfile.read(n) if n else b""
            if not raw:
                return {}
            try:
                return json.loads(raw.decode("utf-8"))
            except ValueError as e:
                raise HttpError(400, "bad_request", f"the body is not JSON: {e}") from None

        def _local(self) -> bool:
            return self.client_address[0] in ("127.0.0.1", "::1")

        def do_HEAD(self):
            self.do_GET()

        def do_GET(self):
            self._route("GET")

        def do_POST(self):
            self._route("POST")

        def _route(self, method: str) -> None:
            u = urlparse(self.path)
            q = {k: v[-1] for k, v in parse_qs(u.query).items()}
            try:
                if u.path.startswith("/api/"):
                    if not self._local():
                        raise HttpError(403, "forbidden", "only this machine may call the service")
                    self._api(method, u.path, q)
                elif method == "GET":
                    self._static(u.path)
                else:
                    raise HttpError(404, "not_found", "no such route")
            except HttpError as e:
                self._json(e.status, {"error": {"code": e.code, "message": e.message, **e.extra}})
            except (BrokenPipeError, ConnectionResetError):
                pass
            except Exception as e:  # noqa: BLE001
                import traceback

                traceback.print_exc()
                self._json(500, {"error": {"code": "internal", "message": f"{type(e).__name__}: {e}"[:400]}})

        def _static(self, path: str) -> None:
            if not dist.is_dir():
                self._send(200, b"Structure Check: the page is not built (npm run build).", "text/plain; charset=utf-8")
                return
            rel = path.lstrip("/") or "index.html"
            p = (dist / rel).resolve()
            if not p.is_relative_to(dist.resolve()) or not p.is_file():
                p = dist / "index.html"
            self._file(p)

        # -------------------------------------------------------------- the API
        def _api(self, method: str, path: str, q: dict) -> None:
            if path == "/api/health" and method == "GET":
                return self._json(200, health(eng))
            if path == "/api/shutdown" and method == "POST":
                self._json(200, {"ok": True, "stopping": True})
                threading.Thread(target=stop_server, daemon=True).start()
                return
            if path == "/api/routes" and method == "GET":
                return self._json(200, {"routes": ROUTES})
            if not path.startswith(API):
                raise HttpError(404, "not_found", "no such route")
            rest = path[len(API):].strip("/").split("/")
            if method == "POST" and rest == ["runs"]:
                return self._start_run(self._body())
            if method == "POST" and rest == ["outlines"]:
                return self._outlines(self._body())
            if method == "POST" and rest == ["options"]:
                return self._options(self._body())
            if method == "POST" and rest == ["predict"]:
                return self._predict(self._body())
            if method == "POST" and rest == ["check"]:
                return self._check(self._body())
            if len(rest) >= 2 and rest[0] == "runs":
                j = eng.get(rest[1])
                if j is None or j.kind != "run":
                    raise HttpError(404, "unknown_run", f"no run {rest[1]!r} (runs are kept 30 minutes after they end)")
                tail = rest[2:]
                if method == "GET" and not tail:
                    if q.get("wait"):
                        eng.wait(j, float(q["wait"]), eng.snapshot(j))
                    return self._json(200, j.view(eng.position(j)))
                if method == "GET" and tail == ["result"]:
                    return self._doc(j, "result.json")
                if method == "GET" and tail == ["partial"]:
                    return self._doc(j, "result.partial.json")
                if method == "GET" and tail == ["live"]:
                    return self._json(200, {"lines": live_lines(j.folder, int(q.get("since", -1)))})
                if method == "POST" and tail == ["cancel"]:
                    return self._json(200, {"cancelled": eng.cancel(j), **j.view(eng.position(j))})
            raise HttpError(404, "not_found", "no such route")

        def _engine_of(self, body: dict) -> str:
            e = body.get("engine") or "stbridge"
            if e not in ("stbridge", "standin"):
                raise HttpError(400, "bad_request", f"engine must be stbridge or standin, is {e!r}")
            if e == "stbridge" and eng.model == "failed":
                raise HttpError(503, "model_failed", f"the structure model could not be loaded: {eng.model_error}")
            return e

        def _start_run(self, body: dict) -> None:
            req = body.get("request")
            if not isinstance(req, dict):
                raise HttpError(400, "bad_request", "request must be an stc-structure-request@1 object")
            probs = eng.FM.request_problems(req)
            if probs:
                raise HttpError(400, "bad_request", "the request has problems: " + " ".join(probs[:6]), problems=probs)
            engine = self._engine_of(body)
            folder = body.get("folder")
            if folder is not None:
                if not isinstance(folder, str) or not Path(folder).is_absolute():
                    raise HttpError(400, "bad_request", "folder must be an absolute path on this machine")
                folder = Path(folder)
                for name in ("result.json", "result.partial.json", "progress.json", "live.jsonl"):
                    (folder / name).unlink(missing_ok=True)
            j = eng.submit("run", str(body.get("client") or "unknown"), engine, req, folder)
            self._json(202, j.view(eng.position(j)))

        def _wait_answer(self, j, timeout: float):
            # the time budget counts from the job's start: waiting in the queue behind other clients' jobs does not
            # use it up (studio, 12-13: an outlines batch behind a long run answered 503); at most QUEUE_MAX_S queued
            end, queued_until = time.time() + timeout, time.time() + QUEUE_MAX_S
            while j.state in ("queued", "running"):
                now = time.time()
                if j.state == "queued":
                    if now > queued_until:
                        break
                    end = now + timeout
                elif now > end:
                    break
                eng.wait(j, min(5.0, max(0.1, end - now)), eng.snapshot(j))
            if j.state != "done":
                raise HttpError(503 if j.state in ("queued", "running") else 500, "not_done",
                                j.error or f"the job is {j.state}")
            return j.answer

        def _outlines(self, body: dict) -> None:
            runs = body.get("runs")
            if not isinstance(runs, list) or not all(isinstance(r, dict) and isinstance(r.get("key"), str) for r in runs):
                raise HttpError(400, "bad_request", "runs must be a list of {key, request}")
            j = eng.submit("outlines", str(body.get("client") or "unknown"), self._engine_of(body), runs)
            self._json(200, self._wait_answer(j, 60 + 5 * len(runs)))

        def _options(self, body: dict) -> None:
            opts_mod = load_options()
            if opts_mod is None:
                raise HttpError(501, "not_available", "the option scores need stc/structure/options.py, which is not there yet")
            doc = body.get("doc")
            if not isinstance(doc, dict) or not isinstance(doc.get("options"), list):
                raise HttpError(400, "bad_request", "doc must be an apartment-mix-layouts export with options")
            want = body.get("indices")
            opts = {o.get("index"): o for o in doc["options"] if isinstance(o, dict)}
            idx = [i for i in (want if isinstance(want, list) else list(opts)) if i in opts]
            runs, out = [], {}
            for i in idx:
                o = opts[i]
                if not o.get("floors"):
                    out[str(i)] = {"state": "not available", "why": "the option has no floors", "why_code": "no_floors", "value": None}
                    continue
                runs.append({"key": str(i), "request": opts_mod.structure_request(doc, o)})
            engine = self._engine_of(body)
            if runs:
                j = eng.submit("outlines", str(body.get("client") or "unknown"), engine, runs)
                got = self._wait_answer(j, 60 + 5 * len(runs))["runs"]
                for k, a in got.items():
                    a = dict(a)
                    a["value"] = opts_mod.structure_value(a.get("outline")) if a.get("state") == "done" else None
                    if a.get("state") != "done":
                        a["why"] = a.get("error") or "the structure estimate failed"
                        a["why_code"] = "failed"
                    out[k] = a
            self._json(200, {"options": out, "engine": engine})

        def _predict(self, body: dict) -> None:
            req = body.get("request")
            if not isinstance(req, dict):
                raise HttpError(400, "bad_request", "request must be an stc-structure-request@1 object")
            probs = eng.FM.request_problems(req)
            if probs:
                raise HttpError(400, "bad_request", "the request has problems: " + " ".join(probs[:6]), problems=probs)
            j = eng.submit("predict", str(body.get("client") or "unknown"), self._engine_of(body), req)
            self._json(200, self._wait_answer(j, 60))

        def _check(self, body: dict) -> None:
            bd = body.get("building")
            if not isinstance(bd, dict) or not isinstance(bd.get("outline"), list) or not isinstance(bd.get("floors"), int):
                raise HttpError(400, "bad_request", "building must be {outline: [[x, y], ...], floors: 1..5, supports?, cores?}")
            if not isinstance(body.get("walls", []), list):
                raise HttpError(400, "bad_request", "walls must be a list of {storey, a, b}")
            j = eng.submit("check", str(body.get("client") or "unknown"), "stbridge", body)
            self._json(200, self._wait_answer(j, 60))

        def _doc(self, j, name: str) -> None:
            doc = _read(j.folder / name) if j.folder is not None else None
            if doc is None:
                raise HttpError(409 if j.state in ("queued", "running") else 404, "no_result",
                                f"no {name} (the run is {j.state})")
            self._json(200, doc)

    return Handler


QUEUE_MAX_S = 600   # the longest a synchronous request waits in the queue


def live_lines(folder: Path | None, since: int) -> list:
    if folder is None:
        return []
    try:
        raw = (folder / "live.jsonl").read_bytes()
    except OSError:
        return []
    out = []
    for line in raw.split(b"\n")[:-1]:
        try:
            doc = json.loads(line.decode("utf-8"))
        except ValueError:
            continue
        if isinstance(doc, dict) and isinstance(doc.get("seq"), int) and doc["seq"] > since:
            out.append(doc)
    return out


ROUTES = ["GET /api/health", "GET /api/routes", "POST /api/shutdown",
          "POST /api/structure/runs", "GET /api/structure/runs/{run}", "GET /api/structure/runs/{run}/result",
          "GET /api/structure/runs/{run}/partial", "GET /api/structure/runs/{run}/live",
          "POST /api/structure/runs/{run}/cancel", "POST /api/structure/outlines", "POST /api/structure/options",
          "POST /api/structure/predict", "POST /api/structure/check"]


def health(eng: StructureEngine) -> dict:
    act = eng.activity()
    return {**({"activity": act} if act else {}),"ok": eng.model != "failed", "app": "structure", "gpu": eng.device == "cuda",
            "engine": eng.info(), "model": eng.model, "error": eng.model_error, "queue": eng.queue_view(),
            "options": load_options() is not None, "pid": os.getpid()}


class OneServer(ThreadingHTTPServer):
    """Binds the port for itself alone. The standard server sets SO_REUSEADDR, and on Windows that lets a
    second service bind a port that already has a listener: two services then share the port and each
    loads the model. Here the second bind fails."""

    allow_reuse_address = False
    daemon_threads = True

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):   # Windows: nobody else binds this port while we hold it
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Structure Check and the resident structure service")
    ap.add_argument("--port", type=int, default=int(os.environ.get("STRUCTURE_PORT", 8775)))
    ap.add_argument("--device", default=os.environ.get("STRUCTURE_DEVICE", "auto"), choices=("auto", "cpu", "cuda"))
    ap.add_argument("--no-preload", action="store_true")
    a = ap.parse_args(argv)
    (STATE / "runs").mkdir(parents=True, exist_ok=True)
    try:   # the port first: a second service must stop here, before it loads the model
        server = OneServer(("127.0.0.1", a.port), None)
    except OSError as e:
        print(f"structure service: 127.0.0.1:{a.port} is taken, another service is listening there; "
              f"not started ({e})", file=sys.stderr, flush=True)
        return 3
    eng = StructureEngine(device=a.device, preload=not a.no_preload)
    dist = HERE.parent / "web" / "dist"

    def stop_server():
        eng.stop()
        server.shutdown()

    server.RequestHandlerClass = make_handler(eng, dist, stop_server)
    signal.signal(signal.SIGINT, lambda *_: threading.Thread(target=stop_server, daemon=True).start())
    if hasattr(signal, "SIGBREAK"):
        signal.signal(signal.SIGBREAK, lambda *_: threading.Thread(target=stop_server, daemon=True).start())
    print(f"structure service on http://127.0.0.1:{a.port}/ (pid {os.getpid()}, device {a.device})", flush=True)
    try:
        server.serve_forever(poll_interval=0.25)
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
