"""The design report as a PDF (`stc_studio.report`): Edge's command line, the file's name and its header, what is refused, and a
whole run through the server with a small program standing in for Edge: one that prints, one that never hears the
page is ready, one that writes nothing, one that hangs. Edge itself is not started here."""
from __future__ import annotations

import datetime
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from stc_studio import app as APP
from stc_studio import project as PJ
from stc_studio import report as RP

DAY = datetime.date(2026, 12, 24)
JOB = {"lang": "en", "title": "A title", "sheets": ["site", "storey-0"], "input": {"format": "x"}, "site": {"state": "none"}}

# the stand-in reads the command line as Edge does; `{act}` is what it does with the page's address and the file
STANDIN = '''
import json, os, sys, time, urllib.parse, urllib.request
args = sys.argv[1:]
out = next(a.split("=", 1)[1] for a in args if a.startswith("--print-to-pdf="))
url = args[-1]
q = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
base = url.split("/?")[0] + "/api/studio/"
def get(name):
    return urllib.request.urlopen(base + name + "?id=" + q["id"][0], timeout=20).read()
def ready():
    urllib.request.urlopen(urllib.request.Request(base + "report_ready", data=json.dumps({{"id": q["id"][0]}}).encode()), timeout=20).read()
def write(data=b"%PDF-1.4 x %%EOF"):
    open(out, "wb").write(data)
note = {note!r}
open(note, "w").write(json.dumps({{"pid": os.getpid(), "args": args, "env": sorted(os.environ), "cwd": os.getcwd()}}))
{act}
'''


@pytest.fixture()
def folder(tmp_path, monkeypatch):
    monkeypatch.setenv("STC_STUDIO_PROJECTS", str(tmp_path / "projects"))
    monkeypatch.setenv("STC_SCRATCH", str(tmp_path / "scratch"))
    (tmp_path / "projects").mkdir()
    return Path(PJ.new("Haus am Park")["folder"])


@pytest.fixture()
def server():
    srv = APP.make_server(0, quiet=True)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()
    srv.server_close()


@pytest.fixture()
def standin(tmp_path, monkeypatch):
    note = tmp_path / "note.json"

    def use(act: str):
        prog = tmp_path / "edge.py"
        prog.write_text(STANDIN.format(act=act, note=str(note)), encoding="utf-8")
        monkeypatch.setattr(RP, "edge", lambda: [sys.executable, str(prog)])
        return note
    return use


def post(base, name, body):
    try:
        r = urllib.request.urlopen(urllib.request.Request(f"{base}/api/studio/{name}", data=json.dumps(body).encode("utf-8")), timeout=30)
        return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


# ── the command line ──
def test_command_line(tmp_path):
    c = RP.command(["msedge.exe"], "http://127.0.0.1:8765/?report=print&id=a", tmp_path / "r.pdf", tmp_path / "profile")
    assert c[0] == "msedge.exe" and c[-1] == "http://127.0.0.1:8765/?report=print&id=a", "the address last"
    assert "--headless=new" in c and "--no-first-run" in c and "--no-pdf-header-footer" in c
    assert f"--print-to-pdf={tmp_path / 'r.pdf'}" in c and f"--user-data-dir={tmp_path / 'profile'}" in c
    assert "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1" in c, "no host but this machine"
    assert not any("virtual-time" in a or "debugging" in a for a in c), "the page says when it is ready"


def test_edge_is_looked_for_where_it_is_installed(tmp_path, monkeypatch):
    for k in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"):
        monkeypatch.setenv(k, str(tmp_path / "none"))
    assert RP.edge() is None
    exe = tmp_path / "here" / "Microsoft" / "Edge" / "Application" / "msedge.exe"
    exe.parent.mkdir(parents=True)
    exe.write_bytes(b"")
    monkeypatch.setenv("ProgramFiles", str(tmp_path / "here"))
    assert RP.edge() == [str(exe)]


# ── the name ──
def test_file_name():
    assert RP.file_name("Damerowstraße 58B to 58G", "en", DAY) == "Report Damerowstraße 58B to 58G 2026-12-24.pdf"
    assert RP.file_name("Damerowstraße 58B to 58G", "de", DAY) == "Bericht Damerowstraße 58B bis 58G 2026-12-24.pdf"
    assert RP.file_name("Hauptstraße 1; Nebenweg 2", "en", DAY) == "Report Hauptstraße 1 2026-12-24.pdf"
    assert RP.file_name("", "en", DAY) == "Report 2026-12-24.pdf"
    for bad in ("..\\..\\x", "a/b:c*d?e\"f<g>h|i", "CON.", "x\x00\ny", "z" * 300):
        n = RP.file_name(bad, "en", DAY)
        assert not set('<>:"/\\|?*\x00\n') & set(n) and ".." not in n and len(n) < 130, n


def test_disposition():
    name = "Bericht Damerowstraße 58B 2026-12-24.pdf"
    d = RP.disposition(name, False)
    assert d == "inline; filename=\"Bericht Damerowstrasse 58B 2026-12-24.pdf\"; filename*=UTF-8''Bericht%20Damerowstra%C3%9Fe%2058B%202026-12-24.pdf"
    assert RP.disposition(name, True).startswith("attachment; ")
    d.encode("latin-1")      # a header line
    assert '"a b.pdf"' in RP.disposition('a "b.pdf', False).replace("  ", " ")


def test_building_name():
    site = {"building": {"site": {"address": "Hauptstraße 1"}}}
    assert RP.building_name({"name": "P", "buildings": [dict(site, id="B1")]}) == "Hauptstraße 1"
    assert RP.building_name({"name": "P", "buildings": [{"id": "B1", "building": None}]}) == "P"
    assert RP.building_name({"name": None}) == ""


# ── what is refused ──
@pytest.mark.parametrize("change", [{"lang": "fr"}, {"title": "  "}, {"sheets": []}, {"sheets": ["site", "site"]},
                                    {"sheets": ["../x"]}, {"sheets": "site"}, {"input": None}])
def test_a_request_it_does_not_take(change):
    with pytest.raises(RP.ReportError):
        RP.checked(dict(JOB, **change))


def test_the_title_is_one_line_and_no_path_is_taken():
    j = RP.checked(dict(JOB, title=" a \n b ", path="C:\\x", file="y"))
    assert j["title"] == "a b" and set(j) == {"lang", "title", "sheets", "input", "site"}


def test_only_a_project_of_the_studio(tmp_path, server, standin):
    standin("ready(); write()")
    (tmp_path / "other").mkdir()
    for f in (str(tmp_path / "other"), None, str(tmp_path)):
        st, a = post(server, "report_make", {"folder": f, "job": JOB})
        assert st == 400, a
    assert not list(tmp_path.rglob("*.pdf"))


def test_an_unknown_id(server):
    for name in ("report_input", "report_hold"):
        with pytest.raises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(f"{server}/api/studio/{name}?id=x")
        assert e.value.code == 400
    assert post(server, "report_ready", {"id": "x"})[0] == 400
    for q in ("id=x", "", "id=..%2F..%2Fproject.json"):
        with pytest.raises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(f"{server}/api/studio/report_file?{q}")
        assert e.value.code == 404


# ── a run ──
def test_a_file_is_made_kept_and_served(tmp_path, folder, server, standin, monkeypatch):
    monkeypatch.setenv("STC_SECRET", "1")
    monkeypatch.setenv("CLAUDE_X", "1")
    note = standin("""
job = json.loads(get("report_input"))
assert job["sheets"] == ["site", "storey-0"] and job["title"] == "A title"
import threading
t0 = time.time(); got = []
h = threading.Thread(target=lambda: got.append((get("report_hold")[:3], time.time() - t0))); h.start()
time.sleep(0.5)
assert not got, "the picture is held until the page is ready"
ready(); h.join()
assert got[0][0] == b"GIF"
write(b"%PDF-1.4 " + job["lang"].encode() + b" %%EOF")
""")
    st, a = post(server, "report_make", {"folder": str(folder), "job": JOB})
    assert st == 200, a
    name = f"Report Haus am Park {datetime.date.today().isoformat()}.pdf"
    assert a["name"] == name and a["bytes"] == 17 and a["seconds"] > 0
    assert (folder / "reports" / name).read_bytes() == b"%PDF-1.4 en %%EOF"
    for save, word in (("", "inline"), ("&save=1", "attachment")):
        r = urllib.request.urlopen(f"{server}/api/studio/report_file?id={a['id']}{save}")
        assert r.headers["Content-Type"] == "application/pdf" and r.headers["Content-Disposition"].startswith(word)
        assert r.read().startswith(b"%PDF-")
    seen = json.loads(note.read_text())
    assert not [k for k in seen["env"] if k.upper().startswith(("STC_", "CLAUDE"))], "none of the studio's names, none of the session's"
    assert Path(seen["cwd"]).parent == tmp_path / "scratch" / "report"
    assert not list((tmp_path / "scratch" / "report").iterdir()), "its folder is removed"
    # the same again: the file is replaced, no second one; in German it has its own name
    st, b = post(server, "report_make", {"folder": str(folder), "job": JOB})
    assert st == 200 and b["id"] != a["id"]
    assert [p.name for p in (folder / "reports").iterdir()] == [name]
    st, c = post(server, "report_make", {"folder": str(folder), "job": dict(JOB, lang="de")})
    assert c["name"].startswith("Bericht Haus am Park ") and len(list((folder / "reports").iterdir())) == 2


@pytest.mark.parametrize("act, reason", [("write()", "not_ready"), ("sys.exit(3)", "failed"), ("ready()", "failed"),
                                         ("ready(); write(b'%PDF-1.4 cut')", "failed"), ("ready(); write(b'<html>')", "failed")])
def test_no_file_without_a_drawn_page(folder, server, standin, act, reason):
    standin(act)
    st, a = post(server, "report_make", {"folder": str(folder), "job": JOB})
    assert st == 502 and a["reason"] == reason and a["error"] == RP.WORDS[reason]
    assert not (folder / "reports").exists()


@pytest.mark.parametrize("act, reason", [("time.sleep(60)", "not_ready"), ("ready(); time.sleep(60)", "timeout")])
def test_a_program_that_hangs_is_ended_with_its_children(folder, server, standin, monkeypatch, act, reason):
    import psutil
    monkeypatch.setattr(RP, "print_pdf", lambda url, ready, _f=RP.print_pdf: _f(url, ready, limit=3.0))
    note = standin(f"import subprocess; c = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)'])\nopen(note + '.child', 'w').write(str(c.pid))\n{act}")
    t0 = time.monotonic()
    st, a = post(server, "report_make", {"folder": str(folder), "job": JOB})
    assert st == 502 and a["reason"] == reason and time.monotonic() - t0 < 20
    time.sleep(0.3)
    for pid in (json.loads(note.read_text())["pid"], int(Path(str(note) + ".child").read_text())):
        assert not psutil.pid_exists(pid) or psutil.Process(pid).status() == psutil.STATUS_ZOMBIE
    assert psutil.pid_exists(os.getpid())


def test_one_at_a_time_and_no_edge(folder, server, standin, monkeypatch):
    standin("ready(); write()")
    assert RP._busy.acquire(blocking=False)
    try:
        st, a = post(server, "report_make", {"folder": str(folder), "job": JOB})
        assert (st, a["reason"]) == (409, "busy")
    finally:
        RP._busy.release()
    assert post(server, "report_make", {"folder": str(folder), "job": JOB})[0] == 200, "free again"
    monkeypatch.setattr(RP, "edge", lambda: None)
    st, a = post(server, "report_make", {"folder": str(folder), "job": JOB})
    assert (st, a["reason"]) == (503, "no_edge")
    assert not RP._jobs and not RP._busy.locked()
    monkeypatch.setattr(RP, "edge", lambda: [str(folder / "no such program.exe")])
    assert post(server, "report_make", {"folder": str(folder), "job": JOB})[1]["reason"] == "failed"


def test_the_routes_wait_behind_no_other_call():
    assert all(fn.unlocked for fn in RP.ROUTES.values())
