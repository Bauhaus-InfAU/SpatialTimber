"""Apartment Archive server: the page and a JSON API over the archive (read-only) and the engine's search.

Run with ..\\..\\local\\envs\\stc\\Scripts\\python.exe server\\server.py [--port 8771] (from apps/archive).
Binds 127.0.0.1 only. The archive's place: STC_HOME, else <hub>\\archive. Everything it keeps (the parsed archive, the
engine's caches) goes under apps/archive/.state. It starts no child processes besides the engine's own short calls.

Routes:
  GET  /api/health                  {ok, app, engine, gpu, activity?}: activity while the rows build or a search runs
  GET  /api/interiors               {meta, rows}: every measured interior with the measures the plot reads
  GET  /api/interior/<id>           one interior's plan for the drawing, with its measures
  GET  /api/furniture/<id>          its furniture: the Furnisher run again on the stored plan (cached under .state)
  GET  /api/measures/<id>           what the plan draws for each measure: daylight, walking routes, shafts, wet rooms, kitchen
  POST /api/outline                 the visitor's outline: its check and the interiors with the same outline (at once)
  POST /api/fit                     one chosen interior fitted to the outline: as drawn, stretched (bands, or one room edited), or not
  POST /api/search                  start the engine's search on the outline: {id, state, ...}
  GET  /api/search/<id>             the search's state, progress and, when done, the placed and judged plans
  GET  /api/search/<id>/furniture/<result>   the furniture of one placed result (the Furnisher on the placed plan)
  POST /api/shutdown                stop (from localhost)
"""
from __future__ import annotations

import argparse
import json
import mimetypes
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

HERE = Path(__file__).resolve().parent
APP = HERE.parent
HUB = APP.parent.parent
STATE = APP / ".state"
os.environ.setdefault("STC_HOME", str(HUB / "archive"))
os.environ.setdefault("STC_SCRATCH", str(STATE / "stc"))
sys.path.insert(0, str(HERE))

import data  # noqa: E402
import match  # noqa: E402
import measures  # noqa: E402

DIST = APP / "web" / "dist"


def engine_info() -> dict:
    info = {"name": "stc", "archive": str(data.home())}
    try:
        from stc.floorplan import tools as TL
        fset = TL.furniture_set_in_use()
        info.update(furniture_set=fset, tools_stamp=TL.tools_stamp(fset)["id"])
    except Exception as e:  # noqa: BLE001
        info["error"] = f"{type(e).__name__}: {e}"[:200]
    return info


class App:
    def __init__(self):
        self.archive = data.Archive(STATE).load()
        self.searches = match.Searches(self.archive, data.home())
        self.measures = measures.Measures(self.archive, STATE)
        self.measures.start()
        self.engine = engine_info()
        self.engine["interiors"] = len(self.archive.rows)


class Handler(BaseHTTPRequestHandler):
    app: App = None  # type: ignore[assignment]
    server_version = "ApartmentArchive/1"

    def log_message(self, fmt, *args):  # quiet
        pass

    def _json(self, code: int, obj) -> None:
        body = json.dumps(obj, separators=(",", ":")).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        if n > 1_000_000:
            raise match.OutlineError("request too large")
        raw = self.rfile.read(n) if n else b"{}"
        try:
            v = json.loads(raw or b"{}")
        except ValueError:
            raise match.OutlineError("the request is not JSON")
        if not isinstance(v, dict):
            raise match.OutlineError("the request is not a JSON object")
        return v

    def do_GET(self):  # noqa: N802
        p = urlparse(self.path).path
        a = self.app
        if p == "/api/health":
            h = {"ok": True, "app": "archive", "engine": a.engine, "gpu": False}
            act = a.measures.activity or a.searches.activity()     # while something builds in the background
            if act:
                h["activity"] = act
            return self._json(200, h)
        if p == "/api/texts":
            # the server's sentences by code, English and German (ui rule 32; OutlineError, the fit reasons)
            # with stc's names by id (criteria and rules a plan can fail, room types; stc.text), so the page names them
            from stc import text as stc_text
            got = {l: json.loads((APP / "server" / "text" / f"{l}.json").read_text(encoding="utf-8")) for l in ("en", "de")}
            return self._json(200, {**got, "names": {l: stc_text.names(l) for l in ("en", "de")}})
        if p == "/api/interiors":
            # the stored measures with the new ones (measures.py); while those are still being built they are null
            rows = [{**r, **a.measures.row_extra(r["id"])} for r in a.archive.rows]
            return self._json(200, {"meta": {**a.archive.meta, "measures": a.measures.state}, "rows": rows})
        if p.startswith("/api/measures/"):
            try:
                got = a.measures.detail(p.rsplit("/", 1)[1])
            except Exception as e:  # noqa: BLE001
                return self._json(500, {"error": f"{type(e).__name__}: {e}"[:300]})
            return self._json(200, got) if got else self._json(404, {"error": "no such interior"})
        if p.startswith("/api/furniture/"):
            try:
                got = a.archive.furniture(p.rsplit("/", 1)[1])
            except Exception as e:  # noqa: BLE001
                return self._json(500, {"error": f"{type(e).__name__}: {e}"[:300]})
            return self._json(200, got) if got else self._json(404, {"error": "no such interior"})
        if p.startswith("/api/interior/"):
            got = a.archive.interior(p.rsplit("/", 1)[1])
            return self._json(200, got) if got else self._json(404, {"error": "no such interior"})
        if p.startswith("/api/search/") and "/furniture/" in p:
            parts = p.split("/")       # ['', 'api', 'search', jid, 'furniture', rid]
            try:
                got = a.searches.furniture(parts[3], parts[5])
            except Exception as e:  # noqa: BLE001
                return self._json(500, {"error": f"{type(e).__name__}: {e}"[:300]})
            return self._json(200, got) if got else self._json(404, {"error": "no such result"})
        if p.startswith("/api/search/"):
            v = a.searches.view(p.rsplit("/", 1)[1])
            return self._json(200, v) if v else self._json(404, {"error": "no such search (it ended more than 10 minutes ago)"})
        if p.startswith("/api/"):
            return self._json(404, {"error": "no such route"})
        return self._static(p)

    def do_POST(self):  # noqa: N802
        p = urlparse(self.path).path
        try:
            if p == "/api/outline":
                return self._json(200, self.app.searches.outline(self._body()))
            if p == "/api/fit":
                return self._json(200, self.app.searches.fit(self._body()))
            if p == "/api/search":
                return self._json(200, self.app.searches.start(self._body()))
            if p == "/api/shutdown":
                if self.client_address[0] != "127.0.0.1":
                    return self._json(403, {"error": "only from this machine"})
                self._json(200, {"ok": True})
                threading.Thread(target=self.server.shutdown, daemon=True).start()
                return None
        except match.OutlineError as e:
            return self._json(400, e.body())
        except Exception as e:  # noqa: BLE001
            return self._json(500, {"error": f"{type(e).__name__}: {e}"[:300]})
        return self._json(404, {"error": "no such route"})

    def _static(self, p: str):
        f = (DIST / p.lstrip("/")).resolve()
        if p in ("", "/") or not f.is_file() or DIST.resolve() not in f.parents:
            f = DIST / "index.html"
        if not f.is_file():
            body = b"The page is not built yet: npm run build --workspace @spatialtimber/app-archive"
            self.send_response(503)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        body = f.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(f.name)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(len(body)))
        if f.suffix == ".html":   # the page names its hashed assets: always asked again, so a new build shows on reload
            self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)


def main(argv=None) -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8771)
    args = ap.parse_args(argv)
    measures.JUDGE = True         # the server itself may judge the archive under its criteria sets (measures.py)
    Handler.app = App()
    srv = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    srv.daemon_threads = True
    print(f"Apartment Archive on http://127.0.0.1:{args.port}/ ({len(Handler.app.archive.rows)} interiors)", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
