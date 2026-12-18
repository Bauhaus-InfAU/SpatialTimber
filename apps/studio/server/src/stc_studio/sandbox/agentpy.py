"""`python` as an agent's command finds it (the studio's command policy, `bashpolicy.py`, puts a small folder first on
the path whose `python` starts this file):

    <python> -I -X utf8 <this file> <policy file> [Python's own arguments ...]

It takes Python's usual forms, `python <script> [args]`, `python -c <code>`, `python -` with the code on the input (a
heredoc), `python -m <module>`, and decides by what is asked for:

- a sealed tool of the job or the studio's desk tool (the script's real path is in the policy's `trusted` list and the
  file has the hash recorded there): run as before, by the same interpreter, unchanged;
- any other code, the agent's own: run in this process behind a guard (an audit hook, `install`). It may read inside
  the agent's folder, the policy's `read` folders, Python's own folders and the studio's library (`py_path`, so
  `import stc` works, read only); it may write only inside the agent's folder and never the sealed tools; it reaches no
  network, starts no other program, loads no native code from outside Python's own folders and the packages the
  policy names (`native`). A refused operation ends the script at once with one line that says what was refused, exit
  code 3: nothing is raised, so no script can catch the refusal and go on.

The guard is written so that the script cannot take it apart from inside: the hook keeps no state that could be
switched off, takes every function and constant it uses from its own default arguments (rebinding a module's or the
builtins' names does not reach it), uses only built-in functions to resolve a path (through links and junctions), and
looks at an argument only when it is exactly a `str` or an `int`, so no object of the script is ever called while the
hook decides. Packages with native code that raise events while they load (`numpy`, `shapely`, `matplotlib`, `PIL`)
are loaded before the hook when the script's text imports them; imported only from a helper module they are refused
with a line that says to import them in the main script.

Nothing of the agent's runs before the hook is in: until then modules are found only in Python's own folders, the
environment's packages and the studio's library (the path this file was started with, `-I`: no working folder, no
script folder, no `PYTHONPATH`). The script's own folder goes on the path after the hook is installed, so a file of the
agent's that carries a library's name is imported behind the guard like any other code of the agent's. `python -m` runs
a module from those same folders only; a module of the agent's own is run as `python <file.py>`. A sealed tool is
started with an environment cut down to the names of `TOOL_ENV` and the `STC_` names.

The standard modules a script may import are an allow-list (`STDLIB_OK`), and Python's own native modules are loaded
only by the file names of `NATIVE_OK`: `tkinter` (an interpreter of its own with file, program and socket commands
that raise no audit event), `ctypes`, `asyncio` and every module a later Python adds are not there.

Said plainly (as `guard.py` says of itself): this is a guard rail, not the boundary. An audit hook is not an
operating-system sandbox, and two independent reads each found ways around this one. The boundary for agents a
visitor can influence is the operating system: a separate Windows account with few rights and a firewall rule that
leaves only 127.0.0.1. What the hook does not stop: native code inside an allowed package that writes files by itself;
reading and writing the process's own memory, which switches the hook off, through numpy's own ways to make an array of any
memory and through `ctypes` data types once numpy has loaded `ctypes`: numpy
stays available because the agents are told they may use it and the studio's library, shapely and matplotlib need it,
so this way is left open and no hook can close it; code objects made from bytes through the import system's own
loader; the built-in modules, which Python makes without an audit event (what they do is refused when it raises one);
whether a file outside the
folders exists, its size, its time and its full path (`os.stat` and its kin raise no audit event; no content is read); the settings file a package that is loaded before the hook reads from the working
folder (`matplotlibrc`: values, not code). Python 3.12 is what it was written and tested for.

Standard library only; run by its path, never imported by the server.
"""
import os
import sys

REFUSED = "REFUSED by the studio's Python guard"
# the environment of a sealed tool: these names and every `STC_` name (the same list as `bashpolicy.ENV_KEEP`)
TOOL_ENV = ("PATH", "PWD", "SHLVL", "SYSTEMROOT", "SYSTEMDRIVE", "WINDIR", "COMSPEC", "PATHEXT", "TEMP", "TMP", "OS", "NUMBER_OF_PROCESSORS",
            "PROCESSOR_ARCHITECTURE", "PROCESSOR_IDENTIFIER", "PROCESSOR_LEVEL", "PROCESSOR_REVISION", "USERPROFILE", "HOMEDRIVE",
            "HOMEPATH", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "PROGRAMFILES", "PROGRAMW6432", "COMMONPROGRAMFILES",
            "COMMONPROGRAMW6432", "ALLUSERSPROFILE", "PUBLIC", "USERNAME", "USERDOMAIN", "COMPUTERNAME", "LANG", "LC_ALL", "LC_CTYPE",
            "TZ", "TERM", "MSYSTEM", "PYTHONIOENCODING", "PYTHONUTF8", "PYTHONUNBUFFERED", "PYTHONDONTWRITEBYTECODE")
TOOL_ENV_MORE = ("PROGRAMFILES(X86)", "COMMONPROGRAMFILES(X86)")      # names the shell cannot take away; harmless folders
TOOL_ENV_PREFIX = "STC_"
# the environment of the agent's own code
KEEP_ENV = ("SYSTEMROOT", "WINDIR", "SYSTEMDRIVE", "PATHEXT", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS", "LANG",
            "LC_ALL", "TZ", "PYTHONIOENCODING", "PYTHONUTF8", "PYTHONUNBUFFERED", "TERM", "COLUMNS", "LINES")
PRELOAD = ("numpy", "shapely", "matplotlib", "PIL", "scipy", "stc")
HARMLESS = frozenset((
    "time.sleep", "sys._getframe", "sys._getframemodulename", "object.__getattr__", "object.__setattr__", "object.__delattr__",
    "builtins.id", "sys.excepthook", "sys.unraisablehook", "cpython._PySys_ClearAuditHooks", "os.putenv", "os.unsetenv",
    "locale.setlocale", "builtins.input", "builtins.input/result", "compile", "exec", "pickle.find_class", "array.__new__",
    "_thread.start_new_thread", "marshal.dumps", "tempfile.mkstemp", "tempfile.mkdtemp", "shutil.copyfile", "shutil.copymode",
    "shutil.copystat", "shutil.copytree", "shutil.move", "shutil.rmtree", "shutil.make_archive", "shutil.unpack_archive",
    "os.times", "sys.set_asyncgen_hooks", "time.sleep_until"))
LISTING = frozenset(("os.listdir", "os.scandir", "os.walk", "os.fwalk", "glob.glob", "glob.glob/2", "pathlib.Path.glob",
                     "pathlib.Path.rglob"))
# The modules of Python's standard library a script may import: an allow-list. On it are what an agent's script needs
# (json, math, re, pathlib, itertools, collections, statistics, copy, dataclasses, typing and their kin), what the
# studio's library, numpy, shapely, matplotlib and PIL import themselves, and the modules behind those (`_json`,
# `_decimal`). A module that reaches the network, files or other programs is on it only when every such act of its
# raises an audit event, which the hook refuses (`socket`, `subprocess`, `sqlite3`, `urllib`). Not on it, and so not
# importable once the hook is in: everything that carries an interpreter or file, program and socket commands of its
# own without audit events (`tkinter`, `_tkinter`, `turtle`, `idlelib`), native calls and memory (`ctypes`, `_ctypes`:
# there only when numpy, shapely, matplotlib or PIL was loaded before the hook because the script's text imports it),
# `asyncio` and `_overlapped`, `msilib`, `mmap`, `dbm`, the debuggers, the test modules, and every module a later Python
# adds. A standard module is known by `sys.stdlib_module_names`; a name that is not one is a package of the
# environment or a file of the agent's own, bounded by the hook's other rules (native code only from `NATIVE_OK` and
# the named packages). What the list binds: the `import` statement, and every native module whatever loads it (Python
# raises the event for those in the loader itself). Python-only code of a standard module can still be loaded through
# `importlib` or read and run as text, as any code can; without its native part it has no power the hook does not see.
STDLIB_OK = frozenset("""
__future__ __main__ abc argparse array ast atexit base64 binascii bisect builtins bz2 calendar cmath codecs collections
colorsys concurrent configparser contextlib contextvars copy copyreg csv dataclasses datetime decimal difflib dis email
encodings enum errno fnmatch fractions functools gc genericpath getopt gettext glob graphlib gzip hashlib heapq hmac html
http importlib inspect io itertools json keyword linecache locale logging lzma math mimetypes multiprocessing nt ntpath
nturl2path numbers opcode operator os pathlib pickle pkgutil platform plistlib posixpath pprint queue quopri random re
reprlib secrets select selectors shlex shutil signal socket sqlite3 sre_compile sre_constants sre_parse ssl stat
statistics string stringprep struct subprocess sys sysconfig tempfile textwrap threading time timeit token tokenize
tomllib traceback types typing unicodedata unittest urllib uuid warnings weakref xml zipfile zipimport zlib zoneinfo
msvcrt winreg
_abc _ast _bisect _blake2 _bz2 _codecs _codecs_cn _codecs_hk _codecs_iso2022 _codecs_jp _codecs_kr _codecs_tw
_collections _collections_abc _compat_pickle _compression _contextvars _csv _datetime _decimal _elementtree _functools
_hashlib _heapq _imp _io _json _locale _lzma _markupbase _md5 _multibytecodec _multiprocessing _opcode _operator
_pickle _pydatetime _pydecimal _pylong _queue _random _sha1 _sha2 _sha3 _signal _sitebuiltins _socket _sqlite3 _sre
_ssl _stat _statistics _string _strptime _struct _thread _threading_local _tokenize _typing _uuid _warnings _weakref
_weakrefset _winapi _wmi _zoneinfo pyexpat
""".split())
# the native modules of Python's own folders that may be loaded, by the file's name (whatever name the import gives it)
NATIVE_OK = frozenset(("_bz2", "_decimal", "_elementtree", "_hashlib", "_lzma", "_multiprocessing", "_queue", "_socket", "_sqlite3",
                       "_ssl", "_uuid", "_wmi", "_zoneinfo", "pyexpat", "select", "unicodedata"))
# native modules that open files or pipes without telling the hook: none may be loaded when the hook goes in
NOT_BEFORE_HOOK = ("_overlapped", "_msi", "msilib", "asyncio", "asyncio.windows_events", "tkinter", "_tkinter", "turtle", "idlelib")


def install(write_root, read_roots, sealed, native_roots, own_native=()):
    """Install the audit hook (the module's text). `write_root`: the one folder written in; `read_roots`: the folders
    read; `sealed`: paths under the write root that are never written; `native_roots`: the folders of packages native
    modules may be loaded from; `own_native`: Python's own folders of native modules, from which only the files of
    `NATIVE_OK` are loaded. All are resolved here once, the way the hook resolves the paths it is asked about."""
    import importlib._bootstrap_external as _be
    import nt

    def norm(p, _full=nt._getfullpathname, _final=nt._getfinalpathname, _OSError=OSError, _ValueError=ValueError, _len=len):
        """The path absolute, through links for the part that exists, lower case; None when it is not a path."""
        try:
            s = _full(p)
        except (_OSError, _ValueError):
            return None
        head, tail = s, ""
        while True:
            try:
                r = _final(head)
                break
            except (_OSError, _ValueError):
                i = head.rfind("\\")
                if i <= 2:
                    r = head
                    break
                tail = head[i:] + tail
                head = head[:i]
        if r.startswith("\\\\?\\UNC\\"):
            r = "\\\\" + r[8:]
        elif r.startswith("\\\\?\\"):
            r = r[4:]
        r = (r + tail).lower()
        while _len(r) > 3 and r.endswith("\\"):
            r = r[:-1]
        return r

    W = norm(write_root)
    R = tuple(x for x in (norm(p) for p in list(read_roots) + [write_root]) if x)
    S = tuple(x for x in (norm(p) for p in sealed) if x)
    N = tuple(x for x in (norm(p) for p in native_roots) if x)
    D = tuple(x for x in (norm(p) for p in own_native) if x)
    STD = frozenset(sys.stdlib_module_names)
    # the flags of an `os.open` that only reads; any other flag (writing, creating, or deleting on close) is a write
    flags_r = os.O_RDONLY | os.O_BINARY | os.O_TEXT | os.O_NOINHERIT | os.O_SEQUENTIAL | os.O_RANDOM

    def hook(event, args, _type=type, _str=str, _int=int, _tuple=tuple, _len=len, _norm=norm, _write=os.write, _exit=os._exit,
             _getframe=sys._getframe, _final=nt._getfinalpathname, _OSError=OSError, W=W, R=R, S=S, N=N, D=D, FR=flags_r, HARMLESS=HARMLESS, LISTING=LISTING, STD=STD, STD_OK=STDLIB_OK, NAT_OK=NATIVE_OK,
             _ImportError=ImportError,
             CB=_be._compile_bytecode.__code__, REFUSED=REFUSED, NUL="\\\\.\\nul",
             CHANGES=(("os.mkdir", (0,)), ("os.remove", (0,)), ("os.rmdir", (0,)), ("os.rename", (0, 1)), ("os.chmod", (0,)),
                      ("os.utime", (0,)), ("os.truncate", (0,))),
             BAD_END=(".pyd", ".dll", ".exe", ".pyc", ".pyo", ".bat", ".cmd", ".ps1", ".lnk", ".com", ".scr")):
        if _type(event) is not _str or event in HARMLESS:
            return
        why = None
        n_args = _len(args) if _type(args) is _tuple else 0
        if event == "open" or event == "_winapi.CopyFile2":
            if n_args < 1:
                return
            copy = event != "open"
            for k in ((0, 1) if copy else (0,)):
                p = args[k] if k < n_args else None
                if _type(p) is _int and not copy:
                    return
                if _type(p) is not _str:
                    why = "open: give the file's path as text (str(path))"
                    break
                w = k == 1
                if not copy:
                    mode = args[1] if n_args > 1 else None
                    fl = args[2] if n_args > 2 else 0
                    if _type(mode) is _str:
                        w = ("w" in mode) or ("a" in mode) or ("x" in mode) or ("+" in mode)
                    elif mode is not None:
                        w = True
                    if _type(fl) is _int:
                        w = w or (fl & ~FR) != 0
                    else:
                        w = True
                n = _norm(p)
                if n is None:
                    why = "open: " + p + " is not a path"
                    break
                if n == NUL:
                    continue
                if w:
                    ok = n == W or n.startswith(W + "\\")
                    if not ok:
                        why = "writing " + p + " (a script writes only inside your folder)"
                        break
                    if n.find(":", 2) >= 0:
                        why = "writing " + p + " (a colon in a file name is not allowed)"
                        break
                    for s in S:
                        if n == s or n.startswith(s + "\\"):
                            why = "writing " + p + " (the job's sealed tools and their settings are not written)"
                            break
                    if why is None and n.endswith(BAD_END):
                        why = "writing " + p + " (a program or library file is not written by a script)"
                    if why is not None:
                        break
                else:
                    ok = False
                    for r in R:
                        if n == r or n.startswith(r + "\\"):
                            ok = True
                            break
                    if not ok:
                        why = "reading " + p + " (outside your folder and the studio's library)"
                        break
                    if n.endswith((".pyc", ".pyo")) and (n == W or n.startswith(W + "\\")):
                        try:
                            _final(p)                  # the import system asks for a cache file that is not there: let it miss
                        except _OSError:
                            continue
                        why = "reading " + p + " (compiled Python from your folder is not loaded)"
                        break
            if why is None:
                return
        elif event in LISTING:
            p = args[0] if n_args else None
            if p is None:
                p = "."                        # no folder given: the working folder
            elif _type(p) is not _str:
                if event == "os.listdir" or event == "os.scandir" or event == "glob.glob" or event == "glob.glob/2":
                    why = event + ": give the folder as text (str(path))"
                else:
                    return                     # os.walk, Path.glob: they list through os.scandir, which is asked again
            if why is not None:
                pass
            elif event == "glob.glob" or event == "glob.glob/2":
                cut = _len(p)
                for ch in ("*", "?", "["):
                    i = p.find(ch)
                    if 0 <= i < cut:
                        cut = i
                p = p[:cut]
                i = p.rfind("/")
                j = p.rfind("\\")
                if j > i:
                    i = j
                p = p[:i] if i > 0 else (p[:1] if i == 0 else ".")
            if why is None:
                n = _norm(p if p != "" else ".")
                ok = False
                if n is not None:
                    for r in R:
                        if n == r or n.startswith(r + "\\"):
                            ok = True
                            break
                if ok:
                    return
                why = "listing " + p + " (outside your folder and the studio's library)"
        elif event == "os.chdir":
            p = args[0] if n_args else None
            if _type(p) is _str:
                n = _norm(p)
                if n is not None:
                    for r in R:
                        if n == r or n.startswith(r + "\\"):
                            return
            why = "os.chdir outside your folder"
        elif event == "import":
            name = args[0] if n_args else None
            fname = args[1] if n_args > 1 else None
            if _type(name) is not _str:
                why = "import (the module's name is not text)"
            else:
                i = name.find(".")
                top = name if i < 0 else name[:i]
                j = name.rfind(".")
                last = name if j < 0 else name[j + 1:]
                if (top in STD and top not in STD_OK) or last[:5] == "_test" or last[:2] == "xx" or last[:3] == "_xx" or (last in STD and last not in STD_OK and last[:1] == "_"):
                    # not on the list: the import fails as for a module that is not there (nothing was loaded, so a
                    # script that catches this has gained nothing; Python's own `try: import x` goes on as it should)
                    raise _ImportError(REFUSED + ": import " + name + " (not among the standard modules available to a script)")
            if why is not None:
                pass
            elif fname is not None:
                ok = False
                if _type(fname) is _str:
                    n = _norm(fname)
                    if n is not None:
                        for r in N:
                            if n.startswith(r + "\\"):
                                ok = True
                                break
                        if not ok:
                            for r in D:
                                if n.startswith(r + "\\"):
                                    # the file's own name decides, not the name the import gives the module
                                    b = n[_len(r) + 1:]
                                    i = b.find(".")
                                    ok = b.find("\\") < 0 and (b if i < 0 else b[:i]) in NAT_OK
                                    break
                if ok:
                    return
                why = ("import " + (name if _type(name) is _str else "?") + " (native code from outside Python's own folders; if it is "
                       "numpy, shapely, matplotlib or PIL, import it in the main script, not only in a helper module)")
            else:
                return
        elif event == "marshal.loads":
            if _getframe(1).f_code is CB:
                return                         # the import system reading a module's cached code
            why = "marshal.loads (code is not made from bytes by a script)"
        else:
            for name, idx in CHANGES:
                if event == name:
                    for k in idx:
                        p = args[k] if k < n_args else None
                        if p is None or _type(p) is _int:
                            continue
                        if _type(p) is not _str:
                            why = event + ": give the path as text (str(path))"
                            break
                        n = _norm(p)
                        if n is None or not (n == W or n.startswith(W + "\\")):
                            why = event + " " + p + " (a script changes files only inside your folder)"
                            break
                        if n.find(":", 2) >= 0:
                            why = event + " " + p + " (a colon in a file name is not allowed)"
                            break
                        if n.endswith(BAD_END) and event != "os.remove":
                            why = event + " " + p + " (a program, library or shortcut file is not made or changed by a script)"
                            break
                        for s in S:
                            if n == s or n.startswith(s + "\\") or s.startswith(n + "\\"):
                                why = event + " " + p + " (the job's sealed tools and their settings are not changed)"
                                break
                        if why is not None:
                            break
                    if why is None:
                        return
                    break
            if why is None:
                why = event + " (not allowed for a script: no network, no other programs, no native calls)"
        try:
            _write(2, (REFUSED + ": " + why + "\n").encode("utf-8", "replace"))
        except:   # noqa: E722  (no name is looked up here: the refusal ends the script whatever happens)
            pass
        _exit(3)

    sys.addaudithook(hook)


# ------------------------------------------------------------------------------------------- the launcher's part --

def _say(text: str) -> None:
    try:
        os.write(2, (text.rstrip("\n") + "\n").encode("utf-8", "replace"))
    except OSError:
        pass


def _real(p: str) -> str:
    return os.path.normcase(os.path.realpath(os.path.abspath(p)))


def parse(args: list):
    """Python's own arguments: ("c", code, rest) | ("m", module, rest) | ("stdin", None, rest) | ("file", path, rest) |
    ("version", None, []) | ("bad", why, [])."""
    i = 0
    while i < len(args):
        a = args[i]
        if a == "-c":
            return ("c", args[i + 1], args[i + 2:]) if i + 1 < len(args) else ("bad", "the code after -c is missing", [])
        if a == "-m":
            return ("m", args[i + 1], args[i + 2:]) if i + 1 < len(args) else ("bad", "the module after -m is missing", [])
        if a == "-":
            return ("stdin", None, args[i + 1:])
        if a in ("-V", "--version"):
            return ("version", None, [])
        if a in ("-X", "-W"):
            i += 2
            continue
        if a.startswith("-") and len(a) > 1:
            if a in ("-i", "-h", "--help", "-?") or "i" in a[1:] and not a.startswith("--"):
                return ("bad", f"the option {a} is not available here", [])
            i += 1
            continue
        return ("file", a, args[i + 1:])
    return ("stdin", None, [])


def sha256(path: str) -> str:
    import hashlib
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def trusted(policy: dict, path: str) -> bool:
    want = {os.path.normcase(str(k)): v for k, v in (policy.get("trusted") or {}).items()}.get(_real(path))
    try:
        return bool(want) and sha256(path) == want
    except OSError:
        return False


def imports_of(src: str) -> list:
    import re
    names = []
    for m in re.finditer(r"^[ \t]*(?:import|from)[ \t]+([A-Za-z_][\w.]*(?:[ \t]*,[ \t]*[A-Za-z_][\w.]*)*)", src, re.M):
        for n in m.group(1).split(","):
            n = n.strip()
            if n and n.split(".")[0] in PRELOAD and n not in names:
                names.append(n)
    return names


def preload(names: list, root: str) -> None:
    """Load the packages with native code the script's text imports, before the hook is in."""
    import importlib
    if any(n.split(".")[0] == "matplotlib" for n in names):
        os.environ.setdefault("MPLBACKEND", "Agg")
        os.environ["MPLCONFIGDIR"] = os.path.join(root, ".cache", "matplotlib")
    for n in names:
        try:
            importlib.import_module(n)
        except Exception:   # noqa: BLE001  (not there, or it is a name of the script's own: its import says so later)
            pass


def patch_pathlib() -> None:
    """`Path.mkdir` and its kin hand the path object itself to the operating system call, and the guard looks only at
    text: here they hand it over as text. A convenience for the script, not part of the guard."""
    import pathlib

    def mkdir(self, mode=0o777, parents=False, exist_ok=False):
        try:
            os.makedirs(str(self), mode, exist_ok=exist_ok) if parents else os.mkdir(str(self), mode)
        except FileExistsError:
            if not exist_ok or not os.path.isdir(str(self)):
                raise

    def unlink(self, missing_ok=False):
        try:
            os.unlink(str(self))
        except FileNotFoundError:
            if not missing_ok:
                raise

    def rename(self, target):
        os.rename(str(self), str(target))
        return type(self)(target)

    def replace(self, target):
        os.replace(str(self), str(target))
        return type(self)(target)

    def touch(self, mode=0o666, exist_ok=True):
        if os.path.exists(str(self)):
            if not exist_ok:
                raise FileExistsError(str(self))
            os.utime(str(self), None)
        else:
            open(str(self), "a").close()

    def iterdir(self):
        for name in os.listdir(str(self)):
            yield self._make_child_relpath(name)
    P = pathlib.Path
    P.iterdir = iterdir
    P._scandir = lambda self: os.scandir(str(self))
    P.mkdir, P.unlink, P.rename, P.replace, P.touch = mkdir, unlink, rename, replace, touch
    P.rmdir = lambda self: os.rmdir(str(self))
    P.chmod = lambda self, mode, *, follow_symlinks=True: os.chmod(str(self), mode)


def sealed_paths(root: str, patterns) -> list:
    """`tools`, `apts/*/tools` under the root as the paths that exist now (a `*` stands for one folder name)."""
    out = []
    for pat in patterns or []:
        found = [root]
        for part in [x for x in str(pat).replace("\\", "/").split("/") if x]:
            nxt = []
            for base in found:
                if part == "*":
                    try:
                        nxt += [os.path.join(base, n) for n in os.listdir(base) if os.path.isdir(os.path.join(base, n))]
                    except OSError:
                        pass
                else:
                    nxt.append(os.path.join(base, part))
            found = nxt
        out += found
    return out


def main() -> int:
    import json
    if len(sys.argv) < 2:
        _say("usage: agentpy.py <policy file> [python arguments]")
        return 2
    with open(sys.argv[1], encoding="utf-8") as fh:
        policy = json.load(fh)
    kind, what, rest = parse(sys.argv[2:])
    if kind == "bad":
        _say(f"python: {what}")
        return 2
    if kind == "version":
        print("Python " + sys.version.split()[0])
        return 0
    root = policy["root"]
    if kind == "file" and trusted(policy, what):
        import subprocess
        env = {k: v for k, v in os.environ.items()
               if k.upper() in TOOL_ENV or k.upper() in TOOL_ENV_MORE or k.upper().startswith(TOOL_ENV_PREFIX)}
        return subprocess.call([sys.executable, what] + rest, env=env)
    read = [str(x) for x in policy.get("read") or []]
    if kind == "file":
        full = _real(what)
        if not any(full == r or full.startswith(r.rstrip(os.sep) + os.sep) for r in [_real(root)] + [_real(x) for x in read]):
            _say(f"{REFUSED}: the script {what} is outside your folder")
            return 3
        try:
            with open(what, "rb") as fh:
                src = fh.read().decode("utf-8")
        except (OSError, UnicodeDecodeError) as e:
            _say(f"python: can't open file {what!r}: {e}")
            return 2
        name, first = what, os.path.dirname(os.path.abspath(what))
    elif kind == "c":
        src, name, first = what, "<string>", ""
    elif kind == "stdin":
        src, name, first = sys.stdin.buffer.read().decode("utf-8", "replace"), "<stdin>", ""
    else:
        src, name, first = None, what, ""
    # the script's surroundings: no key or token of the user's environment, modules from its own folder and the library
    keep = {k: v for k, v in os.environ.items() if k.upper() in KEEP_ENV}
    for k in list(os.environ):
        del os.environ[k]
    os.environ.update(keep, TEMP=root, TMP=root, TMPDIR=root)
    try:
        import nt
        nt.environ.clear()
    except Exception:   # noqa: BLE001
        pass
    sys.dont_write_bytecode = True
    py_path = [str(x) for x in policy.get("py_path") or []]
    # until the hook is in, modules come only from Python's own folders, the environment's packages and the studio's
    # library: no folder the agent writes is on the path (the script's own folder is added after `install`)
    mine = [_real(root)] + [_real(x) for x in read]

    def agents(p: str) -> bool:
        full = _real(p or ".")
        return any(full == r or full.startswith(r.rstrip(os.sep) + os.sep) for r in mine)
    sys.path[:] = [p for p in sys.path + [x for x in py_path if x not in sys.path] if p and not agents(p)]
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(line_buffering=True)
        except Exception:   # noqa: BLE001
            pass
    spec = None
    if kind == "m":
        import importlib.util
        try:
            spec = importlib.util.find_spec(what)
        except Exception:   # noqa: BLE001
            spec = None
        if spec is None or not spec.origin or not spec.origin.endswith(".py") or agents(spec.origin):
            _say(f"python: no module named {what} that can be run with -m here (-m runs Python's own modules and the studio's "
                 f"library; run a file of your own as `python <file.py>`)")
            return 1
        with open(spec.origin, "rb") as fh:
            src = fh.read().decode("utf-8", "replace")
        name = spec.origin
    preload(imports_of(src), root)
    patch_pathlib()
    try:
        code = compile(src, name, "exec", dont_inherit=True)
    except SyntaxError:
        import traceback
        _say("".join(traceback.format_exc(limit=0)))
        return 1
    import builtins
    import traceback      # noqa: F401  (loaded before the hook so an error can be printed)
    import types
    main_mod = types.ModuleType("__main__")
    main_mod.__dict__.update(__builtins__=builtins, __file__=name if kind in ("file", "m") else None)
    if kind != "file" and kind != "m":
        del main_mod.__dict__["__file__"]
    sys.modules["__main__"] = main_mod
    sys.argv = [what if kind == "file" else ("-c" if kind == "c" else name if kind == "m" else "-")] + list(rest)
    base = [sys.prefix, sys.base_prefix, sys.exec_prefix]
    own_native = [os.path.join(b, "DLLs") for b in base] + [os.path.join(b, "Lib", "lib-dynload") for b in base]
    native = []
    for b in base:
        sp = os.path.join(b, "Lib", "site-packages")
        native += [os.path.join(sp, n) for n in policy.get("native") or PRELOAD if n != "stc"]
    early = [m for m in NOT_BEFORE_HOOK if m in sys.modules]
    if early:
        _say(f"{REFUSED}: {', '.join(early)} was loaded before the guard (not available to a script)")
        return 3
    import linecache
    linecache.getlines(install.__code__.co_filename)      # this file's text, for the traceback of an import the hook refuses
    install(root, read + base + py_path, sealed_paths(root, policy.get("deny_write")), native, own_native)
    sys.path.insert(0, first)                  # the script's own folder (or the working folder), only now
    status = 0
    try:
        exec(code, main_mod.__dict__)
    except SystemExit as e:
        status = e.code if isinstance(e.code, int) else (0 if e.code is None else 1)
        if not isinstance(e.code, int) and e.code is not None:
            _say(str(e.code))
    except BaseException as e:   # noqa: BLE001  (the script's own error, printed as Python would, from the script's own frame on)
        try:
            text = "".join(traceback.format_exception(type(e), e, e.__traceback__.tb_next if e.__traceback__ else None))
        except Exception:   # noqa: BLE001
            text = "the script failed (its traceback could not be formatted)"
        _say(text)
        status = 1
    return status


if __name__ == "__main__":
    rc = main()
    try:
        sys.stdout.flush()
        sys.stderr.flush()
    except Exception:   # noqa: BLE001
        pass
    os._exit(rc if isinstance(rc, int) else 1)
