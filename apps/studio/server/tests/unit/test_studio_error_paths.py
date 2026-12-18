"""An error's words go to the page without the machine's paths (2026-12-18): an error the code did not word itself
(an OSError, a library's message) quotes a full file name, and the page shows the error in a notice. What is sent
names the file by its last name only (`folders.page_text`, the rule of `folders.shown_folder` for a folder outside
the projects folder); the server's log keeps the full text (`app._error_answer`)."""
import json
import sys
import types

import pytest

from stc_studio import app
from stc_studio import folders as F

WIN = "C:\\Users\\some one\\studio\\projects\\my project\\brief\\criteria.md"
POSIX = "/home/some one/studio/projects/my project/brief/criteria.md"


@pytest.mark.parametrize("text, shown", [
    # an OSError as Python words it: the name in quotes, the backslashes doubled by repr
    (f"[Errno 2] No such file or directory: {WIN!r}", "[Errno 2] No such file or directory: 'criteria.md'"),
    (f"[Errno 13] Permission denied: {POSIX!r}", "[Errno 13] Permission denied: 'criteria.md'"),
    # quoted, single backslashes or forward slashes, spaces in every part
    ("[WinError 3] The system cannot find the path specified: 'C:\\Users\\some one\\x y\\file name.json'",
     "[WinError 3] The system cannot find the path specified: 'file name.json'"),
    ('cannot read "D:/Some One/a b/c.json" now', 'cannot read "c.json" now'),
    ('cannot read "/Users/some one/a b/c d.json" now', 'cannot read "c d.json" now'),
    # without quotes: up to the last name, the sentence around it kept
    ("cannot read C:\\Users\\someone\\projects\\a\\project.json: it is broken", "cannot read project.json: it is broken"),
    ("cannot read C:\\Users\\Some One\\projects\\a\\project.json, sorry", "cannot read project.json, sorry"),
    ("cannot open /home/someone/projects/a/b.json (missing)", "cannot open b.json (missing)"),
    ("it is /home/someone/projects/a/b.json.", "it is b.json."),
    ("the folder C:\\Users\\someone\\projects\\a\\ is gone", "the folder a is gone"),
    # a share, a file address, several paths in one sentence
    ("\\\\server\\share\\dir\\f.txt is locked", "f.txt is locked"),
    ("file:///C:/Users/someone/y.png failed", "file:///y.png failed"),
    ("copy C:\\a\\b\\one.json to 'D:\\c d\\two.json' failed", "copy one.json to 'two.json' failed"),
    # a traceback's line
    ('  File "C:\\Users\\someone\\repo\\src\\stc_studio\\app.py", line 219, in call_route', '  File "app.py", line 219, in call_route'),
])
def test_a_path_is_cut_to_its_last_name(text, shown):
    out = F.page_text(text)
    assert out == shown
    assert "someone" not in out.lower() and "some one" not in out.lower()


@pytest.mark.parametrize("text", [
    "bad input",
    "no route GET /api/studio/chat_send",
    "the share is 1/2 and/or m/m2",
    "see http://127.0.0.1:8765/api/health",
    "values a/b/c and /x/y stay",
    "a drive alone, C: or D:\\, names nothing",
    "step must be one of Building, Floor, Apartments, Walls",
    "projects\\my project holds no studio project",          # a folder as the code words it already (shown_folder)
    "the ratio 3:/4 and the time 10:30",
])
def test_other_words_stay_as_they_are(text):
    assert F.page_text(text) == text


def test_every_string_of_an_error_payload_is_walked():
    p = {"error": f"x {WIN!r}", "n": 3, "error_code": {"text": f"x {WIN!r}", "code": "c", "params": {"file": WIN, "k": [POSIX, 1]}}, "none": None}
    assert F.page_safe(p) == {"error": "x 'criteria.md'", "n": 3, "none": None,
                              "error_code": {"text": "x 'criteria.md'", "code": "c", "params": {"file": "criteria.md", "k": ["criteria.md", 1]}}}


@pytest.fixture
def routes(monkeypatch, tmp_path):
    mod = types.ModuleType("stc_test_fake_paths")
    missing = tmp_path / "home of someone" / "projects" / "my project" / "brief" / "criteria.md"

    def oserror(q, b):
        return 200, {"text": missing.read_text(encoding="utf-8")}

    def refusal(q, b):
        raise ValueError(f"cannot use {missing}")

    def plain(q, b):
        raise ValueError("bad input")

    def fine(q, b):
        return 200, {"folder": str(missing.parent)}
    mod.ROUTES = {("GET", "/api/interiors/oserror"): oserror, ("GET", "/api/interiors/refusal"): refusal,
                  ("GET", "/api/interiors/plain"): plain, ("GET", "/api/interiors/fine"): fine}
    monkeypatch.setitem(sys.modules, "stc_test_fake_paths", mod)
    monkeypatch.setattr(app, "APPS", {"interiors": ("stc_test_fake_paths", "Fake", "fake")})
    monkeypatch.setattr(app, "_state", {"home": None, "routes": {}, "apps": {}, "locks": {}})
    app.load_routes(tmp_path)
    return missing


def test_an_uncaught_error_goes_to_the_page_with_the_files_name_and_to_the_log_in_full(routes, tmp_path, capsys):
    st, _, data = app.call_route("GET", "/api/interiors/oserror", {}, None)
    d = json.loads(data)
    assert st == 500 and d["type"] == "FileNotFoundError"
    assert d["error"].endswith("'criteria.md'") and "No such file" in d["error"]
    sent = data.decode("utf-8")
    assert "home of someone" not in sent and str(tmp_path) not in sent and str(tmp_path).replace("\\", "\\\\") not in sent
    assert "oserror" in d["trace"] and "line" in d["trace"]                  # the trace still says where, by file name
    log = capsys.readouterr().err
    assert "error in GET /api/interiors/oserror: FileNotFoundError" in log
    assert "home of someone" in log and "Traceback" in log                  # the log keeps the full text


def test_a_refusal_with_a_path_is_cut_and_logged_and_a_plain_one_is_neither(routes, tmp_path, capsys):
    st, _, data = app.call_route("GET", "/api/interiors/refusal", {}, None)
    d = json.loads(data)
    assert st == 400 and d["error"] == "cannot use criteria.md"
    assert "home of someone" not in data.decode("utf-8")
    assert "home of someone" in capsys.readouterr().err
    st, _, data = app.call_route("GET", "/api/interiors/plain", {}, None)
    d = json.loads(data)
    assert st == 400 and d["error"] == "bad input" and d["type"] == "ValueError"
    assert "plain" in d["trace"]
    assert "error in GET /api/interiors/plain" not in capsys.readouterr().err     # an ordinary refusal is not logged


def test_an_answer_that_is_no_error_keeps_its_paths(routes, tmp_path):
    """The page holds and sends a project's real folder: only an error's words are cut."""
    st, _, data = app.call_route("GET", "/api/interiors/fine", {}, None)
    assert st == 200 and json.loads(data)["folder"] == str(routes.parent)
