"""The local explorer server (DECISIONS AP1; TASK.md section 4 item 11): one standard-library HTTP server around `stc`.

`stc serve run [--port 8765] [--home PATH]` starts it on 127.0.0.1 only and prints the URL. It serves:

- `/`: the Design Studio's built page (`STATIC_ROOTS[PAGE]`, apps/studio/web/dist): `/` its `index.html`, every other
  path a file of that folder (`index.html` for a folder), anything else 404 (the page has no client-side routes);
- `/studio-next/...`: the page's old address (`OLD_PAGE`), 301 to the same path without the prefix, the query kept
  (request Q6);
- `/common/`: shared CSS tokens, components and JS helpers in `static/common/`;
- `/api/health`: the hub's health answer `{ok, app, engine, gpu}` (GET; `ok` false and `error` naming a module that failed
  to load);
- `/api/texts?lang=de`: stc's sentences by code and its name tables in one language (GET), for the page to say a
  sentence of this server in that language (`stc.text`; the page's helper is apps/studio/web/src/texts/server.ts),
  and `english`, the English titles of the lines a project may reword (the page's texts/titles.ts); for German also
  `long`, the long texts with the English each belongs to (`longtexts`; the page's texts/long.ts);
- `/api/routes`: the mounted routes (GET), and every route of the app modules; a route under the old prefix
  `/api/studio-next/` is answered by the same handler as under `/api/studio/` (rebuild R7: a page still open from before).

Route contract (shared by `stc.serve.interiors` and `stc.serve.buildings`):

    ROUTES = {("GET" or "POST", "/api/<app>/<name>"): handler}
    handler(query: dict, body: dict | None) -> (status: int, payload: dict)

- `query` is the URL query string as a dict of str to str; a key given more than once maps to the list of its values
  (in order). `body` is the parsed JSON body of a POST (a dict), `None` for a GET or an empty body.
- `payload` is sent as JSON (`ensure_ascii=False`, UTF-8). A handler may instead return `(status, bytes, content_type)`
  for a binary answer (for example a PNG plan), or `(status, bytes, content_type, headers)` with headers of its own (the
  name of a file to save).
- A handler that raises gets status 500 with `{"error": <message>, "type": <exception class>, "trace": <traceback>}`;
  `ValueError` and `KeyError` give status 400 with the same fields (bad input). An absolute path in these words goes
  to the page as its last name only; the server's log (stderr) has the full text (`_error_answer`).
- Each app module may define `init(home: pathlib.Path) -> None`, called once at start-up with the resolved STC_HOME.
  `stc.serve.app.home()` returns that path at any time (import it inside the handler, not at module import).
- Calls into one app module are serialised by a lock of that module (the archive and library caches are not thread
  safe); the two apps answer independently of each other. A handler marked `unlocked = True` (a read-only route that is
  thread safe by itself, such as the streamed city's cells, H370) is called without that lock, so it never waits behind
  the app's other calls.

Nothing is fetched from the internet at run time: vendored JS lives in `static/common/vendor/` with its version and
licence noted. The server reads the archive and cache only; the one write it can trigger is a library first-query
measure, which goes to `<STC_HOME>/cache/` (AR25).
"""
from __future__ import annotations

import importlib
import json
import mimetypes
import sys
import threading
import time
import traceback
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlsplit

STATIC = Path(__file__).resolve().parent / "static"
APPS = {"studio": ("stc_studio", "Design studio",
                   "Talk with the orchestrating agent about one brief, select and comment on the canvas, confirm its jobs.")}
# an app whose built files live outside static/ (a Vite build: `python -m stc_studio build` writes apps/studio/web/dist/)
STATIC_ROOTS = {"studio": __import__("stc_studio.paths", fromlist=["DIST_DIR"]).DIST_DIR}
PAGE = "studio"        # the app whose built page is served at / (request Q6)
OLD_PAGE = "studio-next"   # the studio's name before rebuild R7: its page address /studio-next/ moves to / (301), its
                           # API prefix /api/studio-next/ answers as /api/studio/ (compatibility, R7)
OLD_API = f"/api/{OLD_PAGE}/"
DEFAULT_PORT = 8765


def static_root(app: str) -> Path:
    return STATIC_ROOTS.get(app, STATIC / app)

_state: dict = {"home": None, "routes": {}, "apps": {}, "locks": {}}

mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("application/json", ".json")


def home() -> Path | None:
    """The resolved STC_HOME of the running server."""
    return _state["home"]


def load_routes(home_path: Path | None) -> dict:
    """Import the app modules, call their `init`, collect `ROUTES`. A missing module is recorded, not fatal."""
    _state["home"] = home_path
    routes, apps = {}, {}
    for app, (mod_name, title, _) in APPS.items():
        info = {"module": mod_name, "title": title, "static": (static_root(app) / "index.html").is_file(), "error": None,
                "routes": []}
        try:
            mod = importlib.import_module(mod_name)
        except ModuleNotFoundError as e:
            if e.name and (e.name == mod_name or mod_name.startswith(e.name + ".")):
                info["error"] = "not built yet"
            else:
                info["error"] = f"import failed: {e!r}"
            apps[app] = info
            continue
        except Exception as e:  # a broken module must not take the other app down
            info["error"] = f"import failed: {e!r}"
            apps[app] = info
            continue
        try:
            if hasattr(mod, "init"):
                mod.init(home_path)
        except Exception as e:
            info["error"] = f"init failed: {e!r}"
        if isinstance(getattr(mod, "PARTS", None), dict):   # an app built from parts names each part's state
            info["parts"] = dict(mod.PARTS)
        for (method, path), fn in getattr(mod, "ROUTES", {}).items():
            method = method.upper()
            if method not in ("GET", "POST") or not path.startswith(f"/api/{app}/"):
                raise ValueError(f"{mod_name}: route {method} {path} breaks the contract (GET or POST, /api/{app}/...)")
            routes[(method, path)] = (app, fn)
            info["routes"].append(f"{method} {path}")
        _state["locks"].setdefault(app, threading.Lock())
        apps[app] = info
    _state["routes"], _state["apps"] = routes, apps
    return routes


def _error_code(e: BaseException) -> dict:
    """{"error_code": {text, code, params}} for a refusal whose words have a code (`stc.text.Coded`, the German version,
    merge 2), else {}: beside `error`, which stays the English words."""
    try:
        from stc.text import Coded, message_of
        a = e.args[0] if len(e.args) == 1 else None
        if isinstance(a, str) and not isinstance(a, Coded) and a == str(e):      # named by its pattern (merge 3)
            from stc_studio import words
            a = words.refusal(a)
        return {"error_code": message_of(a)} if isinstance(a, Coded) and a.code else {}
    except Exception:  # noqa: BLE001  (an answer never fails on its code)
        return {}


def _error_answer(method: str, path: str, e: BaseException, payload: dict, log: bool = False) -> dict:
    """The answer of a handler that raised, as it goes to the page: every absolute path in its words cut to its last
    name (`folders.page_text`: an OSError quotes a full file name, and the page shows the error in a notice), in the
    error, its code and the trace alike. The full text is written to the server's log (stderr): always for an error
    the code did not expect (`log`, status 500), for a refusal only when a path was cut from it."""
    try:
        from .folders import page_safe
        out = page_safe(payload)
    except Exception:  # noqa: BLE001  (an answer never fails on its wording)
        out = {"error": type(e).__name__, "type": type(e).__name__}
    if log or out.get("error") != payload.get("error"):      # (a trace always names files: it alone is no reason)
        try:
            sys.stderr.write("%s error in %s %s: %s: %s\n%s" % (time.strftime("%H:%M:%S"), method, path, type(e).__name__, e,
                                                              payload.get("trace") or ""))
        except Exception:  # noqa: BLE001  (a closed or broken stderr never fails the answer)
            pass
    return out


def _query_dict(qs: str) -> dict:
    out = {}
    for k, vs in parse_qs(qs, keep_blank_values=True).items():
        out[k] = vs[0] if len(vs) == 1 else vs
    return out


def _engine_pins() -> dict:
    """The pins the studio runs (hub contract item 3, `GET /api/health`): stc's version, the apartment mix engine's commit
    and the Furnisher's furniture set, read from the engines' manifests (a missing manifest gives None, never an error)."""
    hub = Path(__file__).resolve().parents[5]
    out: dict = {}
    try:
        from importlib.metadata import version
        out["stc"] = version("stc")
    except Exception:  # noqa: BLE001
        out["stc"] = None
    for key, rel, field in (("apartment_mix", "engines/apartment-mix/manifest.json", "commit"),
                            ("furnisher", "engines/furnisher/manifest.json", "set")):
        try:
            out[key] = json.loads((hub / rel).read_text(encoding="utf-8")).get(field)
        except Exception:  # noqa: BLE001
            out[key] = None
    return out


def call_route(method: str, path: str, query: dict, body: dict | None):
    """Dispatch one API call: `(status, content_type, bytes)`. Used by the HTTP handler and by tests."""
    return answer(method, path, query, body)[:3]


def answer(method: str, path: str, query: dict, body: dict | None) -> tuple:
    """`call_route` with the headers a route adds as the fourth part, where it adds any."""
    if (method, path) == ("GET", "/api/health"):   # the hub's contract (docs/APP_CONTRACT.md), like every app
        failed = {a: i["error"] for a, i in _state["apps"].items() if i.get("error")}
        payload = {"ok": not failed, "app": "studio", "engine": _engine_pins(), "gpu": True}
        if failed:
            payload["error"] = failed
        try:                                       # 2026-12-15: the map data the site reads, "preview" or "full"
            from . import site as SI
            md = SI.map_data()
            payload["map_data"] = {k: md[k] for k in ("kind", "built", "extent") if k in md}
        except Exception:  # noqa: BLE001
            pass
        try:                                       # what the studio does now (left out when idle) and its workers
            from . import health as HE
            act = HE.activity()
            if act:
                payload["activity"] = act
            payload["workers"] = HE.workers()
        except Exception:  # noqa: BLE001  (health answers even when this part cannot be read)
            pass
        return 200, "application/json; charset=utf-8", json.dumps(payload, ensure_ascii=False).encode("utf-8")
    if (method, path) == ("GET", "/api/texts"):    # the German version: the tables the page fills a sentence's code from
        from stc import text as stc_text
        lang = query.get("lang") or "de"
        if not isinstance(lang, str) or lang not in stc_text.LANGS:
            msg = {"error": f"lang is one of {', '.join(stc_text.LANGS)}"}
            return 400, "application/json; charset=utf-8", json.dumps(msg).encode("utf-8")
        # `english`: the English titles of the lines a project may reword (criteria, goals, strategies), so the page
        # shows a title in `lang` only while it is the standard's (stc.text `titles_en`); `measureline`: the titles of
        # the standard's measures file as it stands, whose German the page holds itself (the Performance panel's rows)
        from . import brieffiles
        english = dict(stc_text.titles_en(), measureline=brieffiles.master_titles("measures"))
        payload = {"lang": lang, "sentences": stc_text.own(lang), "names": stc_text.names(lang), "english": english}
        if lang != "en":    # the long texts (a line's sentence, a file's paragraphs, the pool's words) with their English
            from . import longtexts
            payload["long"] = longtexts.table(lang)
        return 200, "application/json; charset=utf-8", json.dumps(payload, ensure_ascii=False).encode("utf-8")
    if (method, path) == ("GET", "/api/routes"):
        payload = {"routes": sorted(f"{m} {p}" for m, p in _state["routes"]), "apps": _state["apps"],
                   "home": str(_state["home"]) if _state["home"] else None}
        return 200, "application/json; charset=utf-8", json.dumps(payload, ensure_ascii=False).encode("utf-8")
    if path.startswith(OLD_API):            # the old prefix (rebuild R7): the same handler as under /api/<PAGE>/
        path = f"/api/{PAGE}/" + path[len(OLD_API):]
    hit = _state["routes"].get((method, path))
    if hit is None:
        other = "POST" if method == "GET" else "GET"
        st = 405 if (other, path) in _state["routes"] else 404
        msg = {"error": f"no route {method} {path}"}
        return st, "application/json; charset=utf-8", json.dumps(msg).encode("utf-8")
    app, fn = hit
    try:
        if getattr(fn, "unlocked", False):   # H370: read-only and thread safe by itself (see the module's words)
            res = fn(query, body)
        else:
            with _state["locks"][app]:
                res = fn(query, body)
    except (ValueError, KeyError) as e:
        res = (400, _error_answer(method, path, e, {"error": str(e), "type": type(e).__name__, "trace": traceback.format_exc(), **_error_code(e)}))
    except Exception as e:
        res = (500, _error_answer(method, path, e, {"error": str(e), "type": type(e).__name__, "trace": traceback.format_exc()}, log=True))
    if len(res) >= 3:
        st, data, ctype, *more = res
        return (int(st), ctype, bytes(data), *more)
    st, payload = res
    return int(st), "application/json; charset=utf-8", json.dumps(payload, ensure_ascii=False, default=str).encode("utf-8")


def _moved(parts: list[str], path: str, query: str) -> str:
    """The new address of a page path under the old `/studio-next/` (`OLD_PAGE`, request Q6): the same path without the prefix, the
    query string kept (`/studio-next/?q1=off` -> `/?q1=off`)."""
    rest = "/".join(quote(p) for p in parts[1:])
    loc = "/" + rest + ("/" if rest and path.endswith("/") else "")
    return loc + (f"?{query}" if query else "")


class Handler(BaseHTTPRequestHandler):
    server_version = "stc-serve/1"
    quiet = False

    def log_message(self, fmt, *args):
        if not self.quiet:
            sys.stderr.write("%s %s\n" % (time.strftime("%H:%M:%S"), fmt % args))

    def _send(self, status: int, ctype: str, data: bytes, extra: dict | None = None):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def _static(self, path: str, query: str = ""):
        parts = [p for p in unquote(path).split("/") if p]
        if parts and parts[0] == OLD_PAGE:   # the old address of the page (request Q6)
            return self._send(301, "text/plain", b"", {"Location": _moved(parts, path, query)})
        if parts and parts[0] == "common":
            if len(parts) == 1 and not path.endswith("/"):
                return self._send(301, "text/plain", b"", {"Location": "/common/"})
            root, rel = static_root("common").resolve(), parts[1:]
        else:                                # the studio's built page at /
            root, rel = static_root(PAGE).resolve(), parts
            if not (root / "index.html").is_file():
                msg = (f"<!doctype html><meta charset=utf-8><title>Design Studio</title><p>The page is not built yet."
                       f" Run <code>python -m stc_studio build</code>, then reload.</p>")
                return self._send(404, "text/html; charset=utf-8", msg.encode())
        target = (root / "/".join(rel)).resolve() if rel else root
        if target.is_dir():
            target = target / "index.html"
        try:
            target.relative_to(root)
        except ValueError:
            return self._send(403, "text/plain; charset=utf-8", b"forbidden")
        if not target.is_file():
            return self._send(404, "text/plain; charset=utf-8", b"not found")
        ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/json", "image/svg+xml"):
            ctype += "; charset=utf-8"
        return self._send(200, ctype, target.read_bytes())

    def _dispatch(self, method: str):
        u = urlsplit(self.path)
        if u.path.startswith("/api/"):
            body = None
            if method == "POST":
                n = int(self.headers.get("Content-Length") or 0)
                raw = self.rfile.read(n) if n else b""
                if raw.strip():
                    try:
                        body = json.loads(raw.decode("utf-8"))
                    except (UnicodeDecodeError, json.JSONDecodeError) as e:
                        return self._send(400, "application/json; charset=utf-8",
                                          json.dumps({"error": f"body is not JSON: {e}"}).encode())
            st, ctype, data, *more = answer(method, u.path, _query_dict(u.query), body)
            return self._send(st, ctype, data, more[0] if more else None)
        if method == "POST":
            return self._send(405, "text/plain; charset=utf-8", b"POST only under /api/")
        return self._static(u.path, u.query)

    def do_GET(self):
        self._dispatch("GET")

    def do_HEAD(self):
        self._dispatch("GET")

    def do_POST(self):
        self._dispatch("POST")


class StudioServer(ThreadingHTTPServer):
    """The standard library's server with a longer accept queue. Its default of 5 waiting connections overflowed when the
    page opened (about 15 calls at once) while the warm-up threads kept the server busy, and Windows refused the rest:
    the page then opened with the steps unread (rebuild R5, seen in walks; version 53 has the same latent fault)."""
    request_queue_size = 128


def make_server(port: int = DEFAULT_PORT, home_path: Path | None = None, quiet: bool = False) -> ThreadingHTTPServer:
    """Load the routes and bind 127.0.0.1:`port` (0 picks a free port). The caller runs `serve_forever`."""
    load_routes(home_path)
    Handler.quiet = quiet
    srv = StudioServer(("127.0.0.1", port), Handler)
    srv.daemon_threads = True
    _state["port"] = srv.server_address[1]      # the studio's own address, for the page a report is printed from (report.py)
    return srv


def warm_up(home_path: Path | None) -> None:
    """At the start of a server that serves (`run`, not the tests' `make_server`): each app module's `warm_up(home)`,
    which must return at once (its work runs in the background, H250). A failing warm-up is skipped."""
    for app, (mod_name, _title, _blurb) in APPS.items():
        mod = sys.modules.get(mod_name)
        fn = getattr(mod, "warm_up", None) if mod is not None else None
        if callable(fn):
            try:
                fn(home_path)
            except Exception as e:  # noqa: BLE001
                print(f"warning: the warm-up of /{app}/ failed: {type(e).__name__}: {e}", file=sys.stderr)


def run(port: int = DEFAULT_PORT, home_option=None, quiet: bool = False) -> int:
    from stc import config
    from stc_studio import agentenv
    agentenv.scrub_own()      # the names of the session the server was started from (an editor's, a coding agent's) end here
    h = config.require_home(home_option)
    if h.warning:
        print(f"warning: {h.warning}", file=sys.stderr)
    try:
        srv = make_server(port, h.path, quiet=quiet)
    except OSError as e:
        print(f"error: cannot bind 127.0.0.1:{port}: {e} (another server running? try --port)", file=sys.stderr)
        return 1
    url = f"http://127.0.0.1:{srv.server_address[1]}/"
    warm_up(h.path)
    try:                  # the served studio prepares a conversation's first turn (the setting `chat.warm`); a test's server never does
        from stc_studio import chatwarm
        chatwarm.enable()
    except Exception as e:  # noqa: BLE001
        print(f"warning: the chat's warm-up is off: {type(e).__name__}: {e}", file=sys.stderr)
    for app, info in _state["apps"].items():
        state = "ready" if info["static"] and not info["error"] else (info["error"] or "not built yet")
        print(f"  {'/' if app == PAGE else f'/{app}/'}  {state}  ({len(info['routes'])} routes)")
    print(f"STC_HOME {h.path}")
    print(f"serving on {url}  (Ctrl+C stops)", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()
    return 0
