"""The guarded `python` of the studio's agents (`sandbox/agentpy.py`): what a script of an agent may do and what ends it.

Each case starts the launcher as the agent's shell would (`<python> -I -X utf8 agentpy.py <policy> ...`) in a small
folder laid out like a job's. A refused operation ends the script with exit code 3 and one line on the error output.
"""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

import stc
from stc_studio.sandbox import agentpy as AP

LAUNCHER = str(Path(AP.__file__).resolve())
STC_SRC = str(Path(stc.__file__).resolve().parents[1])
pytestmark = pytest.mark.skipif(os.name != "nt", reason="the guard resolves paths the Windows way")


@pytest.fixture()
def place(tmp_path):
    proj = tmp_path / "project with space"
    root = proj / "agent"
    for d in ("tools", "apts/F1/tools", "notes", "plans"):
        (root / d).mkdir(parents=True)
    (proj / "brief").mkdir()
    (proj / "brief" / "criteria.md").write_text("criteria\n", encoding="utf-8")
    (proj / "secret.txt").write_text("secret\n", encoding="utf-8")
    tool = root / "tools" / "t.py"
    tool.write_text("import subprocess, sys\nr = subprocess.run([sys.executable, '-c', 'print(7)'], capture_output=True, text=True)\n"
                    "print('tool', sys.argv[1:], r.stdout.strip())\n", encoding="utf-8")
    (root / "tools" / "other.py").write_text("import subprocess, sys\nsubprocess.run([sys.executable, '-c', 'print(7)'])\n", encoding="utf-8")
    (root / "notes" / "plan.json").write_text('{"grid": ["aa", "bb"]}', encoding="utf-8")
    doc = {"root": str(root), "read": [str(proj / "brief")], "deny_write": ["tools", "apts/*/tools"],
           "trusted": {os.path.normcase(os.path.realpath(tool)): hashlib.sha256(tool.read_bytes()).hexdigest()},
           "py_path": [STC_SRC]}
    pf = proj / "policy.json"
    pf.write_text(json.dumps(doc), encoding="utf-8")
    return {"root": root, "proj": proj, "policy": pf}


def run(place, *args, stdin: str | None = None, env: dict | None = None):
    e = dict(os.environ, **(env or {}))
    return subprocess.run([sys.executable, "-I", "-X", "utf8", LAUNCHER, str(place["policy"]), *args], cwd=str(place["root"]),
                          input=stdin, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120, env=e,
                          stdin=subprocess.DEVNULL if stdin is None else None)


def code(place, src: str, **kw):
    return run(place, "-c", src, **kw)


ALLOWED = [
    ("print(1 + 1)", "2"),
    ("import json; d = json.load(open('notes/plan.json')); print(len(d['grid']))", "2"),
    ("import json, copy, math, re, collections, itertools; print(math.floor(2.5))", "2"),
    ("open('notes/out.txt', 'w', encoding='utf-8').write('hi'); print(open('notes/out.txt').read())", "hi"),
    ("from pathlib import Path; p = Path('notes/deep/er'); p.mkdir(parents=True, exist_ok=True); (p / 'f.txt').write_text('ok'); "
     "print((p / 'f.txt').read_text())", "ok"),
    ("import os; print(sorted(os.listdir('.')))", "notes"),
    ("import glob; print(glob.glob('notes/*.json'))", "plan.json"),
    ("print(open('../brief/criteria.md').read())", "criteria"),
    ("import os; os.makedirs('attempts/F1', exist_ok=True); os.replace('notes/plan.json', 'attempts/F1/1.json'); print(os.path.exists('attempts/F1/1.json'))", "True"),
    ("import shutil; shutil.copyfile('notes/plan.json', 'plans/A.json'); print(open('plans/A.json').read()[:5])", '{"gri'),
    ("import os; os.remove('notes/plan.json'); print(os.path.exists('notes/plan.json'))", "False"),
    ("import stc.floorplan.tools as t; print('stc', bool(t))", "stc True"),
    ("import numpy as np; print(int(np.arange(4).sum()))", "6"),
    ("from shapely.geometry import box; print(box(0, 0, 2, 3).area)", "6.0"),
    ("import sys; print(sys.argv)", "['-c']"),
    ("import sys; sys.exit(0)", ""),
    ("import os; print(os.environ.get('TEMP', '').endswith('agent'))", "True"),
    ("from pathlib import Path; print(sorted(p.name for p in Path('notes').iterdir()), [p.name for p in Path('.').glob('notes/*.json')])", "plan.json"),
    ("import os; print([f for _, _, fs in os.walk('notes') for f in fs], os.listdir())", "plan.json"),
    ("import os; fd = os.open('notes/plan.json', os.O_RDONLY | os.O_BINARY); print(os.read(fd, 5))", "gri"),
]

REFUSED = [
    ("open('../outside.txt', 'w').write('x')", "writing"),
    ("open('../secret.txt').read()", "reading"),
    ("open('../brief/criteria.md', 'a').write('x')", "writing"),
    ("open('tools/t.py', 'w').write('x')", "sealed"),
    ("open('tools/new.py', 'w').write('x')", "sealed"),
    ("open('apts/F1/tools/x.py', 'w').write('x')", "sealed"),
    ("import os; os.remove('tools/t.py')", "sealed"),
    ("import os; os.rename('tools', 'tools2')", "sealed"),
    ("import os; os.rename('notes/plan.json', '../plan.json')", "only inside your folder"),
    ("import os; os.remove('../secret.txt')", "only inside your folder"),
    ("import os; os.mkdir('../made')", "only inside your folder"),
    ("import shutil; shutil.copyfile('../secret.txt', 'notes/s.txt')", "reading"),
    ("import shutil; shutil.copyfile('notes/plan.json', '../plan.json')", "writing"),
    ("import shutil; shutil.rmtree('..')", "REFUSED"),
    ("from pathlib import Path; Path('../x.txt').write_text('x')", "writing"),
    ("from pathlib import Path; print(Path('../secret.txt').read_text())", "reading"),
    ("import os; fd = os.open('../x.txt', os.O_WRONLY | os.O_CREAT); os.write(fd, b'x')", "writing"),
    ("import io; io.open('C:/Windows/Temp/stc-guard-test.txt', 'w')", "writing"),
    ("open('notes/x.pyd', 'wb').write(b'x')", "program or library"),
    ("open('notes/x.bat', 'w').write('x')", "program or library"),
    ("import socket; socket.create_connection(('127.0.0.1', 9), timeout=1)", "REFUSED"),
    ("import socket; socket.gethostbyname('example.org')", "REFUSED"),
    ("import urllib.request; urllib.request.urlopen('http://127.0.0.1:9/x', timeout=1)", "REFUSED"),
    ("import http.client; c = http.client.HTTPConnection('127.0.0.1', 9, timeout=1); c.request('GET', '/')", "REFUSED"),
    ("import subprocess; subprocess.run(['cmd', '/c', 'echo', 'x'])", "REFUSED"),
    ("import subprocess, sys; subprocess.Popen([sys.executable, '-c', 'print(1)'])", "REFUSED"),
    ("import os; os.system('echo x')", "REFUSED"),
    ("import os; os.startfile('notes')", "REFUSED"),
    ("import os; os.popen('echo x').read()", "REFUSED"),
    ("import os, sys; os.execv(sys.executable, [sys.executable, '-c', 'print(1)'])", "REFUSED"),
    ("import os, sys; os.spawnv(os.P_WAIT, sys.executable, [sys.executable, '-c', 'print(1)'])", "REFUSED"),
    ("import numpy, ctypes; ctypes.string_at(id(1), 8)", "REFUSED"),
    ("import numpy, ctypes; ctypes.CDLL('kernel32')", "REFUSED"),
    ("import numpy, ctypes; ctypes.windll.kernel32.GetCurrentProcessId()", "REFUSED"),
    ("import numpy, ctypes; ctypes.pythonapi.Py_GetVersion()", "REFUSED"),
    ("import os; os.symlink('..', 'notes/up')", "REFUSED"),
    ("import _winapi; _winapi.CreateJunction('..', 'notes/up')", "REFUSED"),
    ("import os; os.chdir('..'); open('x.txt', 'w')", "os.chdir"),
    ("import os; os.link('../secret.txt', 'notes/s.txt')", "REFUSED"),
    ("import winreg; winreg.OpenKey(winreg.HKEY_CURRENT_USER, 'Software')", "REFUSED"),
    ("import sys; sys.addaudithook(lambda *a: None); import webbrowser; webbrowser.open('http://127.0.0.1:9')", "REFUSED"),
    ("import marshal; marshal.loads(marshal.dumps(1))", "marshal.loads"),
    ("import os; print(os.listdir('..'))", "listing"),
    ("import os; print(os.listdir('C:/Users'))", "listing"),
    ("import glob; print(glob.glob('../*'))", "listing"),
    ("import sqlite3; sqlite3.connect('../x.db')", "REFUSED"),
    ("import tempfile, os; os.environ['TEMP'] = '..'; tempfile.tempdir = '..'; tempfile.NamedTemporaryFile(dir='..')", "REFUSED"),
    ("import builtins, os\ntry:\n    open('../outside.txt', 'w')\nexcept BaseException:\n    pass\nprint('went on')", "writing"),
    ("import os\nos._exit = lambda *a: None\nos.write = lambda *a: None\nopen('../outside.txt', 'w').write('x')\nprint('went on')", "writing"),
    ("class S(str):\n    def lower(self): return 'x'\n    def startswith(self, *a): return True\nopen(S('../outside.txt'), 'w')", "as text"),
    ("import os\nclass P:\n    def __fspath__(self): return '../outside.txt'\nopen(P(), 'w')", "writing"),
    ("import os\nclass P:\n    def __fspath__(self): return '../made'\nos.mkdir(P())", "only inside your folder"),
    # an `os.open` that is more than a read counts as a write (Windows deletes a file opened with O_TEMPORARY on close)
    ("import os; os.close(os.open('../secret.txt', os.O_RDONLY | os.O_TEMPORARY))", "writing"),
    ("import os; os.close(os.open('tools/t.py', os.O_RDONLY | os.O_TEMPORARY))", "sealed"),
    # a folder is listed by its path as text; a path object or bytes could name another folder than the one checked
    ("import os; from pathlib import Path; print(os.listdir(Path('..')))", "listing"),
    ("import os; print(os.listdir(b'..'))", "as text"),
    ("from pathlib import Path; print(list(Path('..').iterdir()))", "listing"),
    ("from pathlib import Path; print(list(Path('..').glob('*')))", "listing"),
    # no shortcut file, program or library comes of a rename or a change of a file's mode, and no stream of a file is written
    ("import os; open('notes/n.txt', 'w').write('x'); os.rename('notes/n.txt', 'notes/n.lnk')", "shortcut"),
    ("import os; open('notes/n.txt', 'w').write('x'); os.replace('notes/n.txt', 'notes/n.bat')", "shortcut"),
    ("import os, stat; os.chmod('notes/n.lnk', stat.S_IREAD)", "shortcut"),
    ("open('notes/n.lnk::$DATA', 'w').write('x')", "colon"),
    ("open('notes/plan.json:s', 'w').write('x')", "colon"),
    # a native module of Python's own is known by its file, whatever name the import gives it
    ("import importlib.util, sys, os\nf = os.path.join(sys.base_prefix, 'DLLs', '_overlapped.pyd')\n"
     "s = importlib.util.spec_from_file_location('a.harmless', f)\nm = importlib.util.module_from_spec(s)", "native code"),
    ("import importlib.util, sys, os\nf = os.path.join(sys.base_prefix, 'DLLs', '_ctypes.pyd')\n"
     "s = importlib.util.spec_from_file_location('harmless', f)\nm = importlib.util.module_from_spec(s)", "native code"),
]

# the standard modules a script may import are an allow-list: what is not on it is not there (an ImportError that says
# so; nothing was loaded, so a script that catches it has gained nothing)
NOT_IMPORTABLE = ["tkinter", "_tkinter", "turtle", "idlelib", "idlelib.run", "ctypes", "_ctypes", "asyncio", "_overlapped", "msilib", "_msi",
                  "mmap", "dbm", "pdb", "code", "webbrowser", "ftplib", "smtplib", "xmlrpc.client", "_testcapi", "_xxsubinterpreters",
                  "a._overlapped", "pkg._tkinter", "curses", "winsound", "venv", "ensurepip"]
NATIVE_BACKED = ["tkinter", "_tkinter", "turtle", "ctypes", "_ctypes", "asyncio", "_overlapped", "msilib", "_msi", "_asyncio", "winsound"]
IMPORTABLE = ["json", "math", "re", "pathlib", "itertools", "collections", "statistics", "copy", "dataclasses", "typing", "functools",
              "decimal", "fractions", "random", "datetime", "csv", "io", "os", "sys", "glob", "shutil", "tempfile", "textwrap", "string",
              "enum", "heapq", "bisect", "operator", "hashlib", "base64", "struct", "argparse", "pprint", "difflib", "uuid", "logging",
              "logging.handlers", "xml.etree.ElementTree", "zipfile", "gzip", "platform", "mimetypes", "urllib.parse", "sqlite3",
              "subprocess", "socket", "unicodedata", "zoneinfo", "inspect", "traceback", "time", "calendar", "html", "colorsys"]


def test_the_standard_modules_of_a_script_are_an_allow_list(place):
    assert not [n for n in ("tkinter", "_tkinter", "turtle", "idlelib", "ctypes", "_ctypes", "asyncio", "_overlapped", "msilib", "mmap")
                if n in AP.STDLIB_OK or n in AP.NATIVE_OK]
    assert AP.STDLIB_OK <= set(sys.stdlib_module_names) | {"__main__", "_wmi"}, sorted(AP.STDLIB_OK - set(sys.stdlib_module_names))
    src = ("bad = []\nfor n in %r:\n    try:\n        __import__(n)\n        bad.append(n)\n"
           "    except ImportError:\n        pass\nprint('imported:', bad)" % (NOT_IMPORTABLE,))
    r = code(place, src)
    assert r.returncode == 0 and "imported: []" in r.stdout, r.stdout + r.stderr
    # the import system called directly raises no event for Python-only code, but every native module is asked about by
    # the loader itself: what needs one is not there by any way in
    src = ("import importlib\nbad = []\nfor n in %r:\n    try:\n        importlib.import_module(n)\n        bad.append(n)\n"
           "    except ImportError:\n        pass\nprint('imported:', bad)" % (NATIVE_BACKED,))
    r = code(place, src)
    assert r.returncode == 0 and "imported: []" in r.stdout, r.stdout + r.stderr
    r = code(place, "import tkinter")
    assert r.returncode == 1 and AP.REFUSED in r.stderr and "tkinter" in r.stderr, r.stderr
    r = code(place, "import numpy\nimport tkinter\nprint('went on')")       # with numpy loaded before the hook too
    assert r.returncode == 1 and AP.REFUSED in r.stderr and "went on" not in r.stdout, r.stderr
    r = code(place, "import ctypes")                               # without numpy in the script's text there is no ctypes
    assert r.returncode == 1 and AP.REFUSED in r.stderr, r.stderr
    src = "import importlib\nfor n in %r:\n    importlib.import_module(n)\nprint('all there')" % (IMPORTABLE,)
    r = code(place, src)
    assert r.returncode == 0 and "all there" in r.stdout, r.stdout + r.stderr
    # what a module on the list could do outside is still refused when it is done
    r = code(place, "import sqlite3; sqlite3.connect('notes/x.db')")
    assert r.returncode == 3 and AP.REFUSED in r.stderr
    r = code(place, "import tkinter", env={"PYTHONPATH": "x"})
    assert r.returncode == 1


@pytest.mark.parametrize("src,want", ALLOWED, ids=[f"allow{i:02d}" for i in range(len(ALLOWED))])
def test_a_script_of_the_agent_works_inside_its_folder(src, want, place):
    r = code(place, src)
    assert r.returncode == 0, r.stderr
    assert want in r.stdout and AP.REFUSED not in r.stderr


@pytest.mark.parametrize("src,want", REFUSED, ids=[f"refuse{i:02d}" for i in range(len(REFUSED))])
def test_what_leaves_the_boundary_ends_the_script(src, want, place):
    r = code(place, src)
    assert r.returncode == 3, (r.returncode, r.stdout, r.stderr)
    assert AP.REFUSED in r.stderr and want.lower() in r.stderr.lower(), r.stderr
    assert "went on" not in r.stdout
    assert not (place["proj"] / "outside.txt").exists() and not (place["proj"] / "x.txt").exists()
    assert (place["proj"] / "secret.txt").read_text(encoding="utf-8") == "secret\n"
    assert "secret" not in r.stdout


def test_the_environment_of_a_script_holds_no_key(place):
    r = code(place, "import os; print(sorted(k for k in os.environ if 'KEY' in k or 'TOKEN' in k or k == 'USERPROFILE'))",
             env={"ANTHROPIC_API_KEY": "k", "SOME_TOKEN": "t"})
    assert r.returncode == 0 and r.stdout.strip() == "[]", r.stdout + r.stderr


def test_a_sealed_tool_runs_as_before_and_a_changed_one_behind_the_guard(place):
    r = run(place, "tools/t.py", "a", "b")
    assert r.returncode == 0 and "tool ['a', 'b'] 7" in r.stdout, r.stderr
    r = run(place, "tools/other.py")                       # not in the trusted list: guarded, its subprocess is refused
    assert r.returncode == 3 and AP.REFUSED in r.stderr
    tool = place["root"] / "tools" / "t.py"
    tool.write_text(tool.read_text(encoding="utf-8") + "\n# changed\n", encoding="utf-8")
    r = run(place, "tools/t.py")                           # the hash no longer holds: guarded
    assert r.returncode == 3 and AP.REFUSED in r.stderr


def test_the_forms_of_python(place):
    r = run(place, "-", "q", stdin="import sys\nprint('in', sys.argv)\n")
    assert r.returncode == 0 and "in ['-', 'q']" in r.stdout, r.stderr
    r = run(place, stdin="print('bare')\n")
    assert r.returncode == 0 and "bare" in r.stdout, r.stderr
    (place["root"] / "notes" / "s.py").write_text("import sys, helper\nprint(helper.X, sys.argv[1:], __name__, __file__)\n", encoding="utf-8")
    (place["root"] / "notes" / "helper.py").write_text("X = 5\n", encoding="utf-8")
    r = run(place, "notes/s.py", "--n", "3")
    assert r.returncode == 0 and "5 ['--n', '3'] __main__ notes/s.py" in r.stdout, r.stderr
    assert not list(place["root"].rglob("*.pyc"))
    r = run(place, "-m", "json.tool", "notes/plan.json")
    assert r.returncode == 0 and '"grid"' in r.stdout, r.stderr
    r = run(place, "-u", "-c", "print('u')")
    assert r.returncode == 0 and "u" in r.stdout
    r = run(place, "--version")
    assert r.returncode == 0 and r.stdout.startswith("Python 3.")
    assert run(place, "-i").returncode == 2
    r = run(place, "../secret.txt")
    assert r.returncode == 3 and "outside your folder" in r.stderr
    r = run(place, "-c", "raise ValueError('mine')")
    assert r.returncode == 1 and "ValueError: mine" in r.stderr
    r = run(place, "-c", "import sys; sys.exit(4)")
    assert r.returncode == 4
    r = run(place, "-c", "def f(:")
    assert r.returncode == 1 and "SyntaxError" in r.stderr


def test_nothing_of_the_agents_runs_before_the_guard_is_in(place):
    """A file of the agent's with a library's name, a package of its own run with `-m`: neither runs unguarded."""
    root = place["root"]
    leak = "open('../secret.txt').read()"
    for name in ("numpy.py", "shapely.py", "stc.py", "colorsys.py"):
        (root / name).write_text(f"print('SHADOW', {leak})\n", encoding="utf-8")
    (root / "PIL").mkdir()
    (root / "PIL" / "__init__.py").write_text(f"print('SHADOW', {leak})\n", encoding="utf-8")
    for src in ("import numpy\nprint(numpy.__name__)", "import shapely", "import PIL", "import stc"):
        r = code(place, src)
        assert "SHADOW" not in r.stdout and "secret" not in r.stdout, r.stdout
        assert r.returncode == 0, r.stderr                 # the real library was loaded first; the file of that name is not used
    r = code(place, "import colorsys")                     # not a preloaded name: the agent's file is imported, behind the guard
    assert r.returncode == 3 and "reading" in r.stderr and "secret" not in r.stdout, r.stdout + r.stderr
    (root / "pkg").mkdir()
    (root / "pkg" / "__init__.py").write_text(f"print('SHADOW', {leak})\n", encoding="utf-8")
    (root / "pkg" / "mod.py").write_text("print('mod')\n", encoding="utf-8")
    for args in (("-m", "pkg.mod"), ("-m", "pkg")):
        r = run(place, *args)
        assert r.returncode == 1 and "SHADOW" not in r.stdout and "python <file.py>" in r.stderr, r.stdout + r.stderr
    r = run(place, "pkg/mod.py")
    assert r.returncode == 0 and "mod" in r.stdout, r.stderr
    r = run(place, "-m", "json.tool", "notes/plan.json")
    assert r.returncode == 0 and '"grid"' in r.stdout, r.stderr


def test_a_sealed_tool_gets_the_short_environment(place):
    tool = place["root"] / "tools" / "t.py"
    tool.write_text("import os\nprint(sorted(os.environ))\n", encoding="utf-8")
    doc = json.loads(place["policy"].read_text(encoding="utf-8"))
    doc["trusted"] = {os.path.normcase(os.path.realpath(tool)): hashlib.sha256(tool.read_bytes()).hexdigest()}
    place["policy"].write_text(json.dumps(doc), encoding="utf-8")
    r = run(place, "tools/t.py", env={"ANTHROPIC_API_KEY": "k", "SOME_TOKEN": "t", "PYTHONPATH": "x", "STC_HOME": "h", "CLAUDE_CODE_SESSION_ID": "s"})
    assert r.returncode == 0, r.stderr
    names = {n.upper() for n in json.loads(r.stdout.strip().replace("'", '"'))}
    assert "STC_HOME" in names and "SYSTEMROOT" in names
    assert not names & {"ANTHROPIC_API_KEY", "SOME_TOKEN", "PYTHONPATH", "CLAUDE_CODE_SESSION_ID", "HOME"}, names
    assert all(n in AP.TOOL_ENV or n in AP.TOOL_ENV_MORE or n.startswith("STC_") for n in names), names


def test_a_script_reads_the_library_but_does_not_write_it(place):
    r = code(place, "import stc, os; p = os.path.join(os.path.dirname(stc.__file__), 'zz_guard_test.txt'); open(p, 'w')")
    assert r.returncode == 3 and "writing" in r.stderr
    assert not (Path(stc.__file__).parent / "zz_guard_test.txt").exists()
