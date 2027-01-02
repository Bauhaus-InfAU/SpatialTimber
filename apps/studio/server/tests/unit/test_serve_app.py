"""The explorer server's route contract (`stc.serve.app`, ticket T008): mounting, dispatch, errors, static files."""
import json
import sys
import threading
import types
import urllib.error
import urllib.request

import pytest

from stc_studio import app


@pytest.fixture
def fake_apps(monkeypatch, tmp_path):
    mod = types.ModuleType("stc_test_fake_app")
    seen = {}

    def init(home):
        seen["home"] = home

    def echo(q, b):
        return 200, {"query": q, "body": b, "home": str(app.home())}

    def bad(q, b):
        raise ValueError("bad input")

    def boom(q, b):
        raise RuntimeError("boom")

    def png(q, b):
        return 200, b"\x89PNG", "image/png"
    mod.init = init
    mod.ROUTES = {("GET", "/api/interiors/echo"): echo, ("POST", "/api/interiors/echo"): echo, ("GET", "/api/interiors/bad"): bad,
                  ("GET", "/api/interiors/boom"): boom, ("GET", "/api/interiors/png"): png}
    monkeypatch.setitem(sys.modules, "stc_test_fake_app", mod)
    monkeypatch.setattr(app, "APPS", {"interiors": ("stc_test_fake_app", "Fake", "fake"),
                                      "buildings": ("stc_test_missing_module_xyz", "Missing", "missing")})
    monkeypatch.setattr(app, "_state", {"home": None, "routes": {}, "apps": {}, "locks": {}})
    app.load_routes(tmp_path)
    return seen


def test_routes_mounted_and_missing_module_tolerated(fake_apps, tmp_path):
    assert fake_apps["home"] == tmp_path
    st, ct, data = app.call_route("GET", "/api/routes", {}, None)
    d = json.loads(data)
    assert st == 200 and "GET /api/interiors/echo" in d["routes"]
    assert d["apps"]["buildings"]["error"] == "not built yet"


def test_health_answers_like_every_app(fake_apps):
    """The hub's contract (docs/APP_CONTRACT.md): {ok, app, engine, gpu}; a module that failed to load is named."""
    st, ct, data = app.call_route("GET", "/api/health", {}, None)
    d = json.loads(data)
    assert st == 200 and ct.startswith("application/json")
    assert d["app"] == "studio" and d["gpu"] is True and set(d["engine"]) == {"stc", "apartment_mix", "furnisher"}
    assert d["ok"] is False and d["error"] == {"buildings": "not built yet"}
    assert d["engine"]["apartment_mix"] and d["engine"]["furnisher"] == "furnisher-8b81e91"


def test_texts_hands_the_page_stc_tables_of_a_language(fake_apps):
    """GET /api/texts?lang=de: stc's own German sentences by code (never the English filled in, so the page shows the
    English as sent for a code without German) and the name tables a template's slots read; German by default; a
    language stc does not have is refused."""
    from stc import text as stc_text
    st, ct, data = app.call_route("GET", "/api/texts", {"lang": "de"}, None)
    d = json.loads(data)
    assert st == 200 and ct.startswith("application/json")
    assert d["lang"] == "de" and d["sentences"] == stc_text.own("de") and d["names"] == stc_text.names("de")
    assert len(d["sentences"]) > 100 and set(d["sentences"]) <= set(stc_text.codes())
    assert d["names"]["room"] and d["names"]["piece"] and d["names"]["criterion"]
    # the titles the page shows by id: the English it compares a line's title with, and the pool's names
    assert set(d["english"]) == {"criterion", "goal", "strategy", "measureline"}
    assert {k: d["english"][k] for k in stc_text.TITLE_KINDS} == stc_text.titles_en()
    # the titles of the standard's measures file, without their full stop (the page holds their German itself)
    from stc_studio import brieffiles
    ml = d["english"]["measureline"]
    assert ml == brieffiles.master_titles("measures") and len(ml) == 30 and all(t and not t.endswith(".") for t in ml.values())
    assert ml["hall-share"] == "Circulation share" and ml["daylight-depth"] == "Dark area" and ml["net-floor-area"] == "Net floor area"
    assert d["english"]["criterion"]["min-room-area"] == "Minimum room areas" and d["names"]["criterion"]["min-room-area"] == "Mindestflächen der Räume"
    assert d["names"]["goal"]["little-hall-area"] == "Wenig Flurfläche" and d["english"]["goal"]["little-hall-area"] == "Little hall area"
    assert json.loads(app.call_route("GET", "/api/texts", {}, None)[2])["lang"] == "de"
    en = json.loads(app.call_route("GET", "/api/texts", {"lang": "en"}, None)[2])
    assert en["lang"] == "en" and en["sentences"] == stc_text.own("en")
    for bad in ("fr", ["de", "en"]):
        st, _ct, data = app.call_route("GET", "/api/texts", {"lang": bad}, None)
        assert st == 400 and "lang" in json.loads(data)["error"]
    st, _ct, _data = app.call_route("POST", "/api/texts", {}, {})
    assert st == 404


def test_health_says_what_runs_and_answers_while_a_run_holds_its_lock(fake_apps, monkeypatch):
    """`activity` while a fill runs (its count, progress and start), left out when idle; `workers` lists the warm
    structure worker; the answer does not wait for the fill's lock."""
    from stc.structure import client as SC
    from stc_studio import fill as F
    from stc_studio import structure as ST
    monkeypatch.setattr(F, "_RUNS", {})
    monkeypatch.setattr(ST, "_WATCH", {})
    monkeypatch.setattr(SC, "warm_worker", lambda: None)
    d = json.loads(app.call_route("GET", "/api/health", {}, None)[2])
    assert "activity" not in d and d["workers"] == []
    stop = threading.Event()
    t = threading.Thread(target=stop.wait, daemon=True)
    t.start()
    F._RUNS[("p", "S1")] = {"run": "F1", "thread": t, "state": "placing", "done": 6, "total": 24, "since": "2026-12-13T20:00:00"}
    ST._WATCH[("p", "S1", "W1")] = t
    monkeypatch.setattr(SC, "warm_worker", lambda: {"pid": 4242, "state": "ready"})
    try:
        with F._LOCK:                     # held by this thread: another thread's health must still answer
            got = {}
            h = threading.Thread(target=lambda: got.update(r=app.call_route("GET", "/api/health", {}, None)))
            h.start()
            h.join(5)
            assert not h.is_alive(), "health waited for the fill's lock"
        d = json.loads(got["r"][2])
        assert d["activity"] == {"busy": True, "text": "Filling 24 apartments", "text_de": "24 Wohnungen werden gefüllt", "progress": 0.25, "queue": 1,
                                 "since": "2026-12-13T20:00:00"}
        assert d["workers"] == [{"name": "structure worker", "pid": 4242, "state": "ready"}]
    finally:
        stop.set()


def test_dispatch_and_errors(fake_apps, tmp_path):
    st, ct, data = app.call_route("POST", "/api/interiors/echo", {"a": "1"}, {"x": 2})
    d = json.loads(data)
    assert st == 200 and ct.startswith("application/json") and d["body"] == {"x": 2} and d["query"] == {"a": "1"}
    assert d["home"] == str(tmp_path)
    st, _, data = app.call_route("GET", "/api/interiors/bad", {}, None)
    assert st == 400 and json.loads(data)["error"] == "bad input"
    st, _, data = app.call_route("GET", "/api/interiors/boom", {}, None)
    assert st == 500 and json.loads(data)["type"] == "RuntimeError"
    assert app.call_route("GET", "/api/interiors/nothing", {}, None)[0] == 404
    assert app.call_route("POST", "/api/interiors/bad", {}, None)[0] == 405
    st, ct, data = app.call_route("GET", "/api/interiors/png", {}, None)
    assert (st, ct, data) == (200, "image/png", b"\x89PNG")


def test_contract_violation_rejected(monkeypatch, tmp_path):
    mod = types.ModuleType("stc_test_bad_app")
    mod.ROUTES = {("GET", "/api/other/x"): lambda q, b: (200, {})}
    monkeypatch.setitem(sys.modules, "stc_test_bad_app", mod)
    monkeypatch.setattr(app, "APPS", {"interiors": ("stc_test_bad_app", "Bad", "bad")})
    monkeypatch.setattr(app, "_state", {"home": None, "routes": {}, "apps": {}, "locks": {}})
    with pytest.raises(ValueError, match="breaks the contract"):
        app.load_routes(tmp_path)


def test_query_dict_repeats_become_lists():
    assert app._query_dict("a=1&b=2&b=3&c=") == {"a": "1", "b": ["2", "3"], "c": ""}


@pytest.fixture
def page_dist(monkeypatch, tmp_path):
    """A built page of its own (index.html, an asset, a site file, the editor's page) in place of the studio's dist."""
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "sites" / "x").mkdir(parents=True)
    (dist / "editor").mkdir()
    (dist / "index.html").write_text("<!doctype html><title>Design Studio</title>", encoding="utf-8")
    (dist / "assets" / "main.js").write_text("console.log(1)", encoding="utf-8")
    (dist / "sites" / "x" / "addresses.json").write_text("{}", encoding="utf-8")
    (dist / "editor" / "index.html").write_text("<!doctype html><title>editor</title>", encoding="utf-8")
    (tmp_path / "secret.txt").write_text("outside", encoding="utf-8")
    monkeypatch.setitem(app.STATIC_ROOTS, app.PAGE, dist)
    return dist


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


def _get(url: str) -> tuple[int, dict, bytes]:
    """Status, headers and body of a GET, a redirect not followed."""
    try:
        r = urllib.request.build_opener(_NoRedirect).open(url)
        return r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()


def test_http_localhost_static_and_api(fake_apps, page_dist, tmp_path):
    srv = app.make_server(0, tmp_path, quiet=True)
    assert srv.server_address[0] == "127.0.0.1"
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    try:
        r = urllib.request.urlopen(base + "/")
        assert r.status == 200 and r.headers["Content-Type"].startswith("text/html") and b"Design Studio" in r.read()
        r = urllib.request.urlopen(base + "/common/tokens.css")
        assert r.headers["Content-Type"].startswith("text/css") and b"--st-clay:#D97757" in r.read()
        r = urllib.request.urlopen(urllib.request.Request(base + "/api/interiors/echo?k=v", data=b'{"n": 1}', method="POST",
                                                          headers={"Content-Type": "application/json"}))
        assert json.loads(r.read())["body"] == {"n": 1}
        with pytest.raises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(base + "/common/..%2F..%2Fapp.py")
        assert e.value.code in (403, 404)
        with pytest.raises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(urllib.request.Request(base + "/api/interiors/echo", data=b"{not json", method="POST"))
        assert e.value.code == 400
    finally:
        srv.shutdown()
        srv.server_close()


def test_unlocked_route_answers_while_the_app_lock_is_held(monkeypatch, tmp_path):
    """H370: a route marked `unlocked` (the streamed city's cells) is not serialised behind a slow call of its app."""
    mod = types.ModuleType("stc_test_lock_app")
    started, release = threading.Event(), threading.Event()

    def slow(q, b):
        started.set()
        release.wait(5)
        return 200, {"slow": True}

    def quick(q, b):
        return 200, {"quick": True}

    def quick_locked(q, b):
        return 200, {"quick": True}
    quick.unlocked = True
    mod.ROUTES = {("GET", "/api/interiors/slow"): slow, ("GET", "/api/interiors/quick"): quick,
                  ("GET", "/api/interiors/locked"): quick_locked}
    monkeypatch.setitem(sys.modules, "stc_test_lock_app", mod)
    monkeypatch.setattr(app, "APPS", {"interiors": ("stc_test_lock_app", "Fake", "fake")})
    monkeypatch.setattr(app, "_state", {"home": None, "routes": {}, "apps": {}, "locks": {}})
    app.load_routes(tmp_path)
    t = threading.Thread(target=app.call_route, args=("GET", "/api/interiors/slow", {}, None))
    t.start()
    try:
        assert started.wait(5)
        got = {}

        def ask(path):
            got[path] = app.call_route("GET", path, {}, None)[0]
        a = threading.Thread(target=ask, args=("/api/interiors/quick",))
        b = threading.Thread(target=ask, args=("/api/interiors/locked",))
        a.start(); b.start()
        a.join(2)
        assert got.get("/api/interiors/quick") == 200          # answered while the slow call holds the lock
        b.join(0.3)
        assert "/api/interiors/locked" not in got              # an ordinary route still waits for the lock
    finally:
        release.set()
        t.join(5)
    b.join(5)
    assert got.get("/api/interiors/locked") == 200


def test_a_burst_of_connections_waits_while_the_server_is_busy(fake_apps, tmp_path):
    """The page opens with about 15 calls at once; while the server is busy (warm-up), they wait in the accept queue
    instead of being refused (rebuild R5: the default queue of 5 refused the rest on Windows)."""
    import socket
    srv = app.make_server(0, tmp_path, quiet=True)
    socks = []
    try:
        assert srv.request_queue_size >= 64
        port = srv.server_address[1]
        for _ in range(40):                     # nothing accepts yet: every one of them must wait in the queue
            s = socket.create_connection(("127.0.0.1", port), timeout=5)
            socks.append(s)
    finally:
        for s in socks:
            s.close()
        srv.server_close()


def test_the_page_at_root_and_its_old_address(fake_apps, page_dist, tmp_path):
    """Request Q6: the studio's built page is served at /, its old address /studio-next/ answers 301 to the same path
    without the prefix (the query kept), /common/ and /api/ are unchanged, nothing outside the dist is served."""
    srv = app.make_server(0, tmp_path, quiet=True)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    try:
        st, h, body = _get(base + "/")
        assert st == 200 and h["Content-Type"].startswith("text/html") and b"Design Studio" in body
        st, h, body = _get(base + "/assets/main.js")
        assert st == 200 and h["Content-Type"].startswith("text/javascript") and body == b"console.log(1)"
        assert _get(base + "/sites/x/addresses.json")[0] == 200
        st, _, body = _get(base + "/editor/")
        assert st == 200 and b"editor" in body
        # the old address: 301 to the same path without the prefix, the query kept
        for old, new in (("/studio-next/", "/"), ("/studio-next", "/"), ("/studio-next/?q1=off", "/?q1=off"),
                         ("/studio-next/?q1=off&b=2", "/?q1=off&b=2"), ("/studio-next/editor/", "/editor/"),
                         ("/studio-next/assets/main.js", "/assets/main.js"),
                         ("/studio-next/sites/x/addresses.json?v=1", "/sites/x/addresses.json?v=1")):
            st, h, _ = _get(base + old)
            assert (st, h.get("Location")) == (301, new), old
        r = urllib.request.urlopen(base + "/studio-next/?q1=off")     # followed, it ends on the page
        assert r.status == 200 and r.url == base + "/?q1=off" and b"Design Studio" in r.read()
        # /common/ and /api/ as before
        st, h, body = _get(base + "/common/tokens.css")
        assert st == 200 and h["Content-Type"].startswith("text/css") and b"--st-clay:#D97757" in body
        st, h, _ = _get(base + "/common")
        assert (st, h.get("Location")) == (301, "/common/")
        st, _, body = _get(base + "/api/interiors/echo?k=v")
        assert st == 200 and json.loads(body)["query"] == {"k": "v"}
        assert json.loads(_get(base + "/api/routes")[2])["routes"]
        assert _get(base + "/api/nothing")[0] == 404
        # neither a dist file nor a route: 404 (the page has no client-side routes, so not the index)
        assert _get(base + "/no/such/page")[0] == 404
        assert _get(base + "/assets/none.js")[0] == 404
        # outside the dist: refused
        for bad in ("/..%2Fsecret.txt", "/assets/..%2F..%2Fsecret.txt", "/%2E%2E/secret.txt"):
            st, _, body = _get(base + bad)
            assert st in (403, 404) and b"outside" not in body, bad
    finally:
        srv.shutdown()
        srv.server_close()


def test_the_old_api_prefix_answers_as_the_new_one(monkeypatch, tmp_path):
    """Rebuild R7: the studio's routes live under /api/studio/; a page still open from before calls /api/studio-next/
    and gets the same handler (GET and POST, over HTTP too); an unknown name stays 404 under both prefixes."""
    mod = types.ModuleType("stc_test_studio_app")
    mod.ROUTES = {("GET", "/api/studio/echo"): lambda q, b: (200, {"query": q, "body": b}),
                  ("POST", "/api/studio/echo"): lambda q, b: (200, {"query": q, "body": b})}
    monkeypatch.setitem(sys.modules, "stc_test_studio_app", mod)
    monkeypatch.setattr(app, "APPS", {"studio": ("stc_test_studio_app", "Studio", "fake")})
    monkeypatch.setattr(app, "_state", {"home": None, "routes": {}, "apps": {}, "locks": {}})
    srv = app.make_server(0, tmp_path, quiet=True)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    try:
        for prefix in ("/api/studio/", "/api/studio-next/"):
            st, _, body = _get(base + prefix + "echo?k=v")
            assert st == 200 and json.loads(body)["query"] == {"k": "v"}, prefix
            st, _, data = app.call_route("POST", prefix + "echo", {}, {"x": 1})
            assert st == 200 and json.loads(data)["body"] == {"x": 1}, prefix
            assert app.call_route("GET", prefix + "nothing", {}, None)[0] == 404
        assert app.call_route("GET", "/api/studio-nextecho", {}, None)[0] == 404
    finally:
        srv.shutdown()
        srv.server_close()


def test_root_without_a_built_page_names_the_build(fake_apps, monkeypatch, tmp_path):
    monkeypatch.setitem(app.STATIC_ROOTS, app.PAGE, tmp_path / "no_dist")
    srv = app.make_server(0, tmp_path, quiet=True)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    try:
        st, _, body = _get(base + "/")
        assert st == 404 and b"python -m stc_studio build" in body and b"Composer" not in body
        assert _get(base + "/common/tokens.css")[0] == 200
    finally:
        srv.shutdown()
        srv.server_close()


def test_the_pools_criteria_and_groups_have_their_names_in_stc_text():
    """Every criterion of the pool (the Floor and Apartments step cards) has its name in stc.text's table `pool` by its
    id, the English there the pool's own `name`; every group its name in `poolgroup` by the pool's English. The pool's
    file itself stays English."""
    from stc import text as stc_text
    from stc_studio import criteria_pool as CP
    en, de = stc_text.names("en"), stc_text.names("de")
    every = [c for step in CP.STEPS for c in CP.criteria(step, listed_only=False)]
    assert len({c["id"] for c in every}) == len(every) == 17                 # an id names one criterion over both steps
    assert en["pool"] == {c["id"]: c["name"] for c in every}
    assert sorted(de["pool"]) == sorted(en["pool"]) and all(v.strip() for v in de["pool"].values())
    assert de["pool"]["shape"] == "Zuschnitt" and de["pool"]["stability"] == "Standsicherheit" and de["pool"]["program"] == "Programmerfüllung"
    groups = {c["group"] for c in every}
    assert set(en["poolgroup"]) == groups == set(de["poolgroup"]) and all(en["poolgroup"][g] == g for g in groups)
