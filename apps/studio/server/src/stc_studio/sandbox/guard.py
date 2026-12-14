"""The guard an agent's script runs in (decision DP23; STEP2.md section 5.2):

    <python> -I -X utf8 <this file> <script> <out folder> <roots JSON> -- <arguments>

started by the job's sealed wrapper `tools/script.py` (through `launch.py`) in the out folder `agent/scripts/out/<name>/<n>/`,
with a minimal environment, stdin closed, a time limit, and on Windows a job object that allows no further process.
In this order:

1. the static check of the script (`static.py`); a finding refuses the run (exit code 3, `REFUSED by the static check`);
2. every module a script may import is loaded (`static.ALLOWED`, with `scriptlib`), and what the guard itself needs to
   print an error (`traceback`, `linecache`, `tokenize`);
3. the script is compiled, then an audit hook (`sys.addaudithook`) is installed, then the script runs as `__main__`.

The hook refuses, by default, every audit event it does not know as harmless, among them: loading a module not loaded
yet (`import`), making code (`compile`, and `exec` of anything but the script itself; the two places of the standard
library that make code for an allowed module, `dataclasses` and `collections.namedtuple`, are let through), every
`socket.*`, `subprocess.*`, `os.system`, `os.exec*`, `os.spawn*`, `os.posix_spawn*`, `os.startfile`, `os.kill`,
`_winapi.*`, `ctypes.*`, `winreg.*`, `msvcrt.*`, `os.add_dll_directory`, `sys.addaudithook`, `code.__new__`,
`function.__new__`, `builtins.input`, `marshal.*`, `pickle.*`, `gc.get_*`, `sys.settrace`, `sys.setprofile`,
`urllib.Request`, `webbrowser.open`. It allows `open` (also `os.open` and `io.open_code`) for reading inside the roots
or the out folder and for writing only inside the out folder; `os.listdir`, `os.scandir`, `os.walk` and globbing inside
the roots; `os.mkdir`, `os.remove`, `os.rename`, `os.rmdir`, `os.chmod`, `os.utime`, `os.truncate`, `shutil.*` and
`tempfile.*` only inside the out folder. A refusal raises `PermissionError("REFUSED by the script guard: <event>:
<detail>")` in the script, is printed at once on the error stream, and makes the run end with exit code 3 even when the
script catches it.

Roots (the JSON object `{"read": [...], "job": <job folder>, "project": <project folder>}`): the job's folder, the
project's `brief/`, `subdivisions/` and `jobs/*/result/` (a `*` stands for one folder name), the interpreter's
installation and the repository's `src/`; `scriptlib` gets the job and project folders. An optional `"deny_write":
[...]` names paths inside the out folder that no write or change may touch, nor a folder holding one (`tools/py.py`,
decision AP38, writes in the whole agent folder but never in its sealed `tools/` or the tools' settings).

Said plainly: an audit hook is a guard, not an operating-system sandbox (Python's documentation says so); code that runs
in the process could in principle get around it. What holds regardless: the agent that writes the script has no web
tool; its inputs are project files; Claude Code lets it run only the job's wrappers; the wrapper gives the script no
key or token of the user's environment, no further process (the job object) and a time limit. Standard library only
before the preload; this file is run by its path, never imported by the server.
"""
from __future__ import annotations

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REFUSED = "REFUSED by the script guard"
GUARD_MODULES = ("traceback", "linecache", "tokenize", "token", "codecs", "encodings.utf_8", "encodings.latin_1",
                 "importlib.util", "warnings", "inspect", "types", "weakref", "copyreg", "contextlib",
                 # parts of numpy that it loads on first use (attribute access, not an import of the script)
                 "numpy.fft", "numpy.dtypes", "numpy.polynomial", "numpy.ma", "numpy.exceptions", "numpy.rec", "numpy.char",
                 "numpy.strings", "numpy.lib")
# audit events that read or list a path: the index of the path argument
LIST_EVENTS = {"os.listdir": 0, "os.scandir": 0, "os.walk": 0, "os.fwalk": 0, "pathlib.Path.glob": 0,
               "pathlib.Path.rglob": 0, "glob.glob": 0, "glob.glob/2": 0}
# audit events that change the file system: the indexes of the path arguments, all inside the out folder
OUT_EVENTS = {"os.mkdir": (0,), "os.remove": (0,), "os.rmdir": (0,), "os.rename": (0, 1), "os.chmod": (0,),
              "os.utime": (0,), "os.truncate": (0,), "tempfile.mkstemp": (0,), "tempfile.mkdtemp": (0,),
              "shutil.copyfile": (0, 1), "shutil.copymode": (0, 1), "shutil.copystat": (0, 1), "shutil.copytree": (0, 1),
              "shutil.move": (0, 1), "shutil.rmtree": (0,), "shutil.chown": (0,), "shutil.make_archive": (0, 2),
              "shutil.unpack_archive": (0, 1)}
# audit events that are harmless for a calculation (reading the call stack, sleeping, an object's id)
HARMLESS = {"time.sleep", "sys._getframe", "sys._getframemodulename", "object.__getattr__", "object.__setattr__",
            "object.__delattr__", "builtins.id", "sys.excepthook", "sys.unraisablehook", "cpython._PySys_ClearAuditHooks",
            "os.putenv", "os.unsetenv", "locale.setlocale"}
# the standard library's own code makers for allowed modules (`dataclasses` builds methods, `namedtuple` its __new__)
CODE_MAKERS = ("dataclasses", "collections", "typing")
# compiling to a syntax tree only (`ast.parse`, which `traceback` uses to mark an error's place): no code object
TREE_MAKERS = ("ast",)


def load_sibling(name: str, file: str):
    """A module of this folder loaded by its path under `name` (no import of the server's package)."""
    import importlib.util
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, file))
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


def preload(names) -> list[str]:
    """Import `names` (the allowed modules and the guard's own); returns the names that could not be loaded."""
    import importlib
    missing = []
    for n in names:
        if n == "scriptlib":
            if "scriptlib" not in sys.modules:
                load_sibling("scriptlib", "scriptlib.py")
            continue
        try:
            importlib.import_module(n)
        except Exception:   # noqa: BLE001  (a module this interpreter lacks: the script's import of it is refused later)
            missing.append(n)
    return missing


def _norm(p) -> str:
    return os.path.normcase(os.path.realpath(os.path.abspath(p)))


def _parts(p: str) -> list[str]:
    return [x for x in p.replace("/", os.sep).split(os.sep) if x != ""]


def _root(r) -> tuple:
    """A read root as path parts, resolved like the paths it is compared with (`*` stands for one folder name)."""
    parts = _parts(os.path.abspath(r))
    k = next((i for i, x in enumerate(parts) if "*" in x), len(parts))
    head = os.sep.join(parts[:k]) + (os.sep if k == 1 and parts[0].endswith(":") else "")
    if parts and not os.path.isabs(head) and str(r).startswith(("/", "\\")):
        head = os.sep + head
    return tuple(_parts(_norm(head)) + [os.path.normcase(x) for x in parts[k:]]) if k else tuple(os.path.normcase(x) for x in parts)


def install(out_dir: str | None, read_roots, script_code=None, err_fd: int | None = None, deny_write=()):
    """Install the audit hook. `out_dir`: the one folder the script may write in (None: none); `read_roots`: the folders
    it may read and list (an entry may hold `*` for one folder name); `script_code`: the one code object it may `exec`
    (once); `deny_write`: paths in the out folder no write or change may touch, nor a folder that holds one (an entry
    may hold `*`). Returns `count()`, the number of refusals so far. The hook keeps its state in this closure only."""
    out = _norm(out_dir) if out_dir else None
    roots = tuple(_root(r) for r in read_roots)
    denied_roots = tuple(_root(r) for r in deny_write or ())
    if out:
        roots += (tuple(_parts(out)),)

    def files_of(mods) -> tuple:
        out_ = []
        for m in mods:
            f = getattr(sys.modules.get(m), "__file__", None)
            if f:
                out_.append(os.path.normcase(os.path.abspath(f)))
        return tuple(out_)
    makers_t = files_of(CODE_MAKERS)
    trees_t = files_of(TREE_MAKERS)
    allow_exec = [script_code] if script_code is not None else []
    fd = os.dup(2) if err_fd is None else err_fd
    n_refused = [0]
    busy = [False]
    sep = os.sep

    def under_root(path: str) -> bool:
        ps = _parts(path)
        for r in roots:
            if len(ps) >= len(r) and all(a == "*" or a == b for a, b in zip(r, ps)):
                return True
        return False

    def under_out(path: str) -> bool:
        return bool(out) and (path == out or path.startswith(out.rstrip(sep) + sep))

    def denied(path: str) -> bool:
        """The path is a denied one, lies inside one, or is a folder that holds one."""
        ps = _parts(path)
        for r in denied_roots:
            k = min(len(ps), len(r))
            if all(a == "*" or a == b for a, b in zip(r[:k], ps[:k])):
                return True
        return False

    def refuse(event: str, detail: str):
        n_refused[0] += 1
        msg = f"{REFUSED}: {event}: {detail}"
        try:
            os.write(fd, (msg + "\n").encode("utf-8", "replace"))
        except OSError:
            pass
        raise PermissionError(msg)

    def path_of(x):
        if isinstance(x, int) or x is None:
            return x
        try:
            x = os.fspath(x)
        except TypeError:
            return None
        if isinstance(x, bytes):
            x = os.fsdecode(x)
        return _norm(x) if x != "" else _norm(".")

    def writes(mode, flags) -> bool:
        if isinstance(mode, str) and any(c in mode for c in "wax+"):
            return True
        if isinstance(flags, int) and flags & (os.O_WRONLY | os.O_RDWR | os.O_APPEND | os.O_CREAT | os.O_TRUNC):
            return True
        return False

    def caller_file() -> str:
        try:
            f = sys._getframe(2)
            return os.path.normcase(os.path.abspath(f.f_code.co_filename))
        except Exception:   # noqa: BLE001
            return ""

    def loading_name() -> str:
        """The name of the module the import machinery is loading, from its frames (or "?")."""
        try:
            f = sys._getframe(2)
            for _ in range(12):
                if f is None:
                    break
                loc = f.f_locals
                for k in ("fullname", "name"):
                    v = loc.get(k)
                    if isinstance(v, str) and v:
                        return v
                f = f.f_back
        except Exception:   # noqa: BLE001
            pass
        return "?"

    def hook(event, args):
        if event in HARMLESS:
            return
        if busy[0]:
            return                      # an event the hook's own work raised (resolving a path)
        busy[0] = True
        try:
            if event == "open":
                path = path_of(args[0]) if args else None
                mode, flags = (args[1] if len(args) > 1 else None), (args[2] if len(args) > 2 else 0)
                if isinstance(path, int) or path is None:
                    return
                if writes(mode, flags):
                    if not under_out(path):
                        busy[0] = False
                        refuse("open", f"writing {path} (a script writes only inside its out folder)")
                    if denied(path):
                        busy[0] = False
                        refuse("open", f"writing {path} (the job's sealed tools and their settings are not written)")
                elif not under_root(path):
                    busy[0] = False
                    refuse("open", f"reading {path} (outside the project's and the job's folders)")
                return
            if event in LIST_EVENTS:
                i = LIST_EVENTS[event]
                raw = args[i] if len(args) > i else "."
                if event.startswith("glob."):
                    raw = str(raw)
                    cut = min([raw.find(c) for c in "*?[" if c in raw] or [len(raw)])
                    raw = os.path.dirname(raw[:cut]) or "."
                path = path_of(raw if raw is not None else ".")
                if isinstance(path, int):
                    return
                if not under_root(path):
                    busy[0] = False
                    refuse(event, f"listing {path} (outside the project's and the job's folders)")
                return
            if event in OUT_EVENTS:
                for i in OUT_EVENTS[event]:
                    if len(args) <= i or args[i] is None:
                        continue
                    path = path_of(args[i])
                    if isinstance(path, int):
                        continue
                    if not under_out(path):
                        busy[0] = False
                        refuse(event, f"{path} (a script changes files only inside its out folder)")
                    if denied(path):
                        busy[0] = False
                        refuse(event, f"{path} (the job's sealed tools and their settings are not changed)")
                return
            if event == "exec":
                code = args[0] if args else None
                if allow_exec and code is allow_exec[0]:
                    allow_exec.pop()
                    return
                if caller_file() in makers_t:
                    return
                busy[0] = False
                refuse("exec", "running code made at run time is not allowed")
            if event == "compile":
                if caller_file() in makers_t + trees_t:
                    return
                busy[0] = False
                refuse("compile", "making code at run time (eval, exec, compile) is not allowed")
            if event in ("import", "marshal.loads", "marshal.load"):
                # a module not loaded yet: the `import` statement names it; `importlib` goes straight to loading its
                # compiled code (marshal), whose loader frame names it
                name = args[0] if event == "import" and args else loading_name()
                busy[0] = False
                refuse(event, f"the module {name!r} is not loaded; a script may import only: "
                              "math, cmath, statistics, fractions, decimal, random, itertools, functools, operator, "
                              "collections, heapq, bisect, copy, dataclasses, enum, typing, re, string, textwrap, json, "
                              "csv, io, pathlib, datetime, numpy, shapely (geometry, ops, affinity), scriptlib")
            busy[0] = False
            refuse(event, "not allowed for a script (no network, no other programs, no native calls)")
        finally:
            busy[0] = False

    for probe in (HERE, os.getcwd()):
        _norm(probe)                    # warm what resolving a path needs before the hook is in
    sys.addaudithook(hook)
    return lambda: n_refused[0]


def _say(fd: int, text: str) -> None:
    try:
        os.write(fd, (text.rstrip("\n") + "\n").encode("utf-8", "replace"))
    except OSError:
        pass


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if len(argv) < 3:
        _say(2, "usage: guard.py <script> <out folder> <roots JSON> -- <arguments>")
        return 2
    script, out_dir, roots_json = argv[0], argv[1], argv[2]
    rest = argv[3:]
    if rest[:1] == ["--"]:
        rest = rest[1:]
    import json
    roots = json.loads(roots_json)
    static = load_sibling("_stc_script_static", "static.py")
    with open(script, "rb") as fh:
        raw = fh.read()
    try:
        src = raw.decode("utf-8")
    except UnicodeDecodeError:
        _say(2, "REFUSED by the static check: the script is not UTF-8 text")
        return 3
    probs = static.problems(src)
    if probs:
        for x in probs:
            _say(2, f"REFUSED by the static check: {x}")
        return 3
    missing = preload(list(static.ALLOWED) + list(GUARD_MODULES))
    lib = sys.modules.get("scriptlib")
    if lib is not None and hasattr(lib, "configure"):
        lib.configure(job=roots.get("job"), project=roots.get("project"), context=roots.get("context"))
    read = list(roots.get("read") or []) + [sys.prefix, sys.base_prefix, sys.exec_prefix, HERE]
    code = compile(src, script, "exec", dont_inherit=True)
    os.environ.pop("__PYVENV_LAUNCHER__", None)
    sys.argv = [script] + rest
    err_fd = os.dup(2)
    count = install(out_dir, read, code, err_fd, deny_write=roots.get("deny_write") or ())
    if missing:
        _say(err_fd, "note: not available in this interpreter: " + ", ".join(missing))
    import builtins
    g = {"__name__": "__main__", "__file__": script, "__builtins__": builtins}
    status = 0
    try:
        exec(code, g)
    except SystemExit as e:
        status = e.code if isinstance(e.code, int) else (0 if e.code is None else 1)
        if not isinstance(e.code, int) and e.code is not None:
            _say(err_fd, str(e.code))
    except BaseException:   # noqa: BLE001  (the script's own error, printed as Python would)
        import traceback
        try:
            text = "".join(traceback.format_exc())
        except Exception:   # noqa: BLE001
            text = "the script failed (its traceback could not be formatted)"
        _say(err_fd, text)
        status = 1
    try:
        sys.stdout.flush()
    except Exception:   # noqa: BLE001
        pass
    if count():
        _say(err_fd, f"{REFUSED}: {count()} operation(s) refused; the run counts as refused (exit code 3)")
        return 3
    return status if isinstance(status, int) else 1


if __name__ == "__main__":
    code = main()
    try:
        sys.stdout.flush()
        sys.stderr.flush()
    except Exception:   # noqa: BLE001
        pass
    os._exit(code)
