"""The studio's page through the server (T018, H042, WP3): the built page at `/` with every asset it
references, nothing fetched from outside, and every route the page calls (`apps/studio/web/src/api.ts`) listed by the
server.

Runs once the studio is registered (`APPS["studio"]` in `stc_studio/app.py`) and the page is built
(`python -m stc_studio build`, or `npm run build` in `apps/studio/web/`); until then each test is skipped with that reason.
Nothing is written anywhere; the server runs on a free port of 127.0.0.1.
"""
from __future__ import annotations

import json
import re
import threading
import urllib.request
from pathlib import Path

import pytest

from stc import config
from stc_studio import app as A

ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)
PAGE = config.library_root() / ".." / "apps" / "studio" / "web"
DIST = PAGE / "dist"

registered = pytest.mark.skipif(
    "studio" not in getattr(A, "APPS", {}),
    reason="the studio is not registered in stc_studio.app.APPS yet (WP1, H043)",
)
built = pytest.mark.skipif(
    not (DIST / "index.html").is_file(),
    reason="the page is not built: run `python -m stc_studio build` (or `npm run build` in apps/studio/web/)",
)


@pytest.fixture(scope="module")
def server():
    srv = A.make_server(0, ROOT, quiet=True)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()
    srv.server_close()


def _get(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return r.status, r.headers.get("Content-Type") or "", r.read()


def page_routes() -> set[str]:
    """Every route the page calls, read from apps/studio/web/src/api.ts: `post<...>("name", ...)` and `get<...>("name")` (or
    `get<...>("name", query)`, H341), plus the picture URLs of apps/studio/web/src/studio/urls.ts (`${BASE}/name?`)."""
    text = (PAGE / "src" / "api.ts").read_text(encoding="utf-8") + (PAGE / "src" / "studio" / "urls.ts").read_text(encoding="utf-8")
    out = {f"POST /api/studio/{n}" for n in re.findall(r'\bpost<[^>]*>\("([a-z_]+)"', text)}
    out |= {f"GET /api/studio/{n}" for n in re.findall(r'\bget<[^>]*>\("([a-z_]+)"[,)]', text)}
    out |= {f"GET /api/studio/{n}" for n in re.findall(r"\$\{BASE\}/([a-z_]+)\?", text)}
    return out


def test_page_routes_are_read():
    """The parser of api.ts finds the routes of DESIGN.md section 6 (a guard for the route test below)."""
    routes = page_routes()
    for r in ("GET /api/studio/info", "POST /api/studio/chat_send", "POST /api/studio/job_confirm",
              "POST /api/studio/accept_brief", "GET /api/studio/job_picture", "GET /api/studio/card_picture",
              "POST /api/studio/job_answer",
              "POST /api/studio/archive_confirm", "POST /api/studio/archive_dismiss", "POST /api/studio/card_act"):
        assert r in routes, r
    assert len(routes) == 57, sorted(routes)   # 52, report_make, report_input, report_ready, report_file and report_hold since the design report's PDF; project_start_over since Start over empties a project with a kept start; 51, chat_lock_state, chat_unlock and chat_lock since the chat's lock (a PIN while the person showing the studio is away); 48, archive_ask, archive_status and archive_card since the Options panel adds to the archive without the chat; 36, card_act since E0 (H107: the architect's click on a card of a part), windows and windows_edit since W1 (H153), job_windows since W3 (H157), windows_auto since H164 (AP66), brief_take_over since H269 (IN75), building_edit since H328 (IN94), pipeline_read, pipeline_write and archive_ready since H341 (IN104 to IN108), change_card since the chat's change cards (the click on a card that changes the project)
    assert "POST /api/studio/building_edit" in routes
    assert "POST /api/studio/project_start_over" in routes
    assert {"POST /api/studio/pipeline_read", "POST /api/studio/pipeline_write", "GET /api/studio/archive_ready"} <= routes
    assert {"POST /api/studio/windows", "POST /api/studio/windows_edit", "POST /api/studio/job_windows",
            "POST /api/studio/windows_auto"} <= routes


@registered
@built
def test_page_and_assets(server):
    st, ctype, html = _get(server + "/")
    assert st == 200 and "text/html" in ctype
    text = html.decode()
    refs = re.findall(r'(?:src|href)="(/(?!/)[^"]+)"', text)
    assert refs, "the page references no built asset"
    for ref in refs:
        st, _, body = _get(server + ref)
        assert st == 200 and body, ref
    assert not re.search(r'(?:src|href)="https?:', text), "the page loads something from outside"
    # the scripts the page loads name no outside host either
    for ref in (r for r in refs if r.endswith(".js")):
        _, _, body = _get(server + ref)
        assert not re.search(rb'(?:import|fetch)\(\s*["\']https?://', body), ref


@registered
def test_every_route_the_page_calls_is_listed(server):
    """Strict once every part of stc_studio imports; while a part is skipped (WP1 or WP2 not in yet) the test
    is skipped, naming the skipped parts and the routes still missing."""
    _, _, data = _get(server + "/api/routes")
    payload = json.loads(data)
    listed = set(payload["routes"])
    missing = sorted(page_routes() - listed)
    parts = (payload.get("apps", {}).get("studio") or {}).get("parts") or {}
    skipped = sorted(k for k, v in parts.items() if str(v).startswith("skipped"))
    if missing and skipped:
        pytest.skip(f"parts not in yet: {', '.join(skipped)}; routes the page calls and the server does not list yet: {missing}")
    assert not missing, f"the page calls routes the server does not list: {missing}"
