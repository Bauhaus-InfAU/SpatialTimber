"""The studio home (EXTEND.md 2.3; T018 E1a): where the studio keeps its versions, copies, changes, checks,
nights and fixes, outside the repository and outside any synced folder.

`STC_STUDIO_HOME`, default `STC_studio/` beside the library root (`<hub>/STC_studio`). Nothing here creates the home by
itself: `ensure(root)` does, and refuses a folder inside the repository. Every JSON file is written whole (a temporary file, then `os.replace`), and
`locked(root)` serialises the writers of `versions.json`, `changes/` and the numbering.

While pytest runs (`PYTEST_CURRENT_TEST` set, also in the processes a test starts), every writer here refuses a path inside
a default studio home (`real_homes`: the default beside this library root and the one beside the main checkout of its
repository, the architect's `STC_studio`) with `RealHomeError` in words (`refuse_real`; H108). `tests/conftest.py` gives every
test a temporary home; the refusal makes a test that removes it fail loudly instead of writing the architect's studio.

Layout (`Home`): `settings.json` (layer 1, written by `settings.py`), `versions.json`, `versions/v<n>.json`,
`current.json`, `switch.json`, `live/<tree12>/`, `changes/X<n>/change.json`, `checks/quick/`, `checks/Q<n>/`,
`night/N<k>/`, `night/lanes/`, `fixes/F<n>/`, `timings.json`, `notices.jsonl`, `development_requests.md`.
"""
from __future__ import annotations

import contextlib
import datetime as _dt
import functools
import json
import os
import re
import time
from dataclasses import dataclass
from pathlib import Path

ENV = "STC_STUDIO_HOME"
CHANGE_FORMAT = "stc-studio-change@1"
OPEN_CHANGE_STATES = ("proposed", "preparing", "working", "asking", "checking", "checked", "preview", "done", "failed",
                      "updating", "needs development")
CLOSED_CHANGE_STATES = ("updated", "dropped", "stopped")


class HomeError(Exception):
    pass


class RealHomeError(HomeError):
    """A test reached a default studio home (the architect's); refused while pytest runs (H108). Not a ValueError on purpose:
    a route answers 500 with these words, so even a test that accepts any 400 fails."""


TEST_ENV = "PYTEST_CURRENT_TEST"


def now() -> str:
    return _dt.datetime.now().astimezone().isoformat(timespec="seconds")


def default_path() -> Path:
    from stc import config
    return config.library_root().parent / "STC_studio"


def studio_home(env: dict | None = None) -> Path:
    """The studio home's path (not created): `STC_STUDIO_HOME`, else `STC_studio` beside the library root."""
    env = os.environ if env is None else env
    v = (env.get(ENV) or "").strip()
    return Path(v).expanduser().resolve() if v else default_path().resolve()


# ---------------------------------------------------------------- tests never write the architect's studio home (H108)

def under_test(env: dict | None = None) -> bool:
    """True while pytest runs a test (`PYTEST_CURRENT_TEST`, inherited by the processes a test starts)."""
    env = os.environ if env is None else env
    return bool((env.get(TEST_ENV) or "").strip())


@functools.lru_cache(maxsize=8)
def _main_checkout(clone: str) -> Path | None:
    """The main checkout of the repository `clone` belongs to (a worktree reaches it too), or None without git."""
    from . import gitops as G
    try:
        r = G.git(clone, "rev-parse", "--path-format=absolute", "--git-common-dir", check=False, timeout=30)
    except Exception:   # noqa: BLE001  (no git: the default beside the library root is still refused)
        return None
    common = r.stdout.strip() if r.returncode == 0 else ""
    return Path(common).resolve().parent if common else None


def real_homes() -> list[Path]:
    """The studio homes a test never writes: the default beside this library root (`default_path`) and the default beside the
    main checkout of its repository (the architect's `STC_studio` when the tests run in a worktree)."""
    out: list[Path] = []
    try:
        out.append(default_path().resolve())
    except Exception:   # noqa: BLE001
        pass
    try:
        from stc import config
        main = _main_checkout(str(config.library_root()))
    except Exception:   # noqa: BLE001
        main = None
    if main is not None:
        out.append((main.parent / "STC_studio").resolve())
    try:
        from stc import config as _config
        hub = _config.hub_root()
    except Exception:   # noqa: BLE001
        hub = None
    if hub is not None:
        out.append((hub / "local" / "STC_studio").resolve())
    seen, uniq = set(), []
    for p in out:
        k = os.path.normcase(str(p))
        if k not in seen:
            seen.add(k)
            uniq.append(p)
    return uniq


def is_real_home(path) -> Path | None:
    """The default studio home `path` lies in (or is), else None."""
    for r in real_homes():
        if _inside(Path(path), r):
            return r
    return None


def refuse_real(path, what: str = "write") -> None:
    """While pytest runs, refuse `path` inside a default studio home, in words (`RealHomeError`); otherwise nothing."""
    if not under_test():
        return
    r = is_real_home(path)
    if r is not None:
        raise RealHomeError(
            f"refused: a test never writes the default studio home (the architect's studio, {r}); this test tried to {what} "
            f"{Path(path)}. tests/conftest.py gives every test a temporary {ENV}; this test removed it or named the "
            f"default home itself: give it a temporary home with monkeypatch.setenv(\"{ENV}\", ...)")


@dataclass(frozen=True)
class Home:
    root: Path

    @property
    def versions_json(self) -> Path:
        return self.root / "versions.json"

    @property
    def versions_dir(self) -> Path:
        return self.root / "versions"

    def version_record(self, v: int) -> Path:
        return self.versions_dir / f"v{int(v)}.json"

    @property
    def current_json(self) -> Path:
        return self.root / "current.json"

    @property
    def switch_json(self) -> Path:
        return self.root / "switch.json"

    @property
    def live(self) -> Path:
        return self.root / "live"

    @property
    def changes(self) -> Path:
        return self.root / "changes"

    def change_dir(self, cid: str) -> Path:
        return self.changes / cid

    @property
    def checks(self) -> Path:
        return self.root / "checks"

    @property
    def night(self) -> Path:
        return self.root / "night"

    @property
    def fixes(self) -> Path:
        return self.root / "fixes"

    @property
    def timings_json(self) -> Path:
        return self.root / "timings.json"

    @property
    def notices(self) -> Path:
        return self.root / "notices.jsonl"

    @property
    def development_requests(self) -> Path:
        return self.root / "development_requests.md"

    @property
    def lock(self) -> Path:
        return self.root / "home.lock"


SUBDIRS = ("versions", "live", "changes", "checks", "night", "fixes")


def _inside(child: Path, parent: Path) -> bool:
    try:
        child.resolve().relative_to(parent.resolve())
        return True
    except ValueError:
        return False


def ensure(root, clone: Path | None = None) -> Home:
    """Create the home's folders (idempotent). Refuses a home inside the repository (`clone`, default the library root)."""
    root = Path(root).resolve()
    refuse_real(root, "make the studio home")
    if clone is None:
        from stc import config
        clone = config.find_library_root()
    if clone is not None and _inside(root, Path(clone)):
        raise HomeError(f"the studio home {root} lies inside the repository {clone}; it must be outside")
    root.mkdir(parents=True, exist_ok=True)
    for d in SUBDIRS:
        (root / d).mkdir(exist_ok=True)
    return Home(root)


def home(root=None) -> Home:
    """`Home` of `root` (default: `studio_home()`); nothing is created."""
    return Home(Path(root).resolve() if root is not None else studio_home())


# ---------------------------------------------------------------- JSON written whole, and a lock

def read_json(path, default=None):
    """Read a JSON file; a missing file gives `default`. Retries while a writer replaces it (Windows)."""
    path = Path(path)
    for i in range(20):
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return default
        except (PermissionError, json.JSONDecodeError):
            if i == 19:
                raise
            time.sleep(0.05)
    return default


def write_json(path, data) -> Path:
    """Write `data` whole: a temporary file beside it, then `os.replace` (retried while a reader holds it)."""
    path = Path(path)
    refuse_real(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    for i in range(40):
        try:
            os.replace(tmp, path)
            return path
        except PermissionError:
            if i == 39:
                raise
            time.sleep(0.05)
    return path


def append_line(path, data: dict) -> None:
    path = Path(path)
    refuse_real(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "a", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(data, ensure_ascii=False) + "\n")


@contextlib.contextmanager
def locked(root, timeout: float = 30.0, stale: float = 300.0):
    """An exclusive lock of the home (`home.lock`, made with O_EXCL). A lock older than `stale` seconds is taken over."""
    lock = Home(Path(root)).lock
    refuse_real(lock, "lock")
    lock.parent.mkdir(parents=True, exist_ok=True)
    t0 = time.monotonic()
    while True:
        try:
            fd = os.open(str(lock), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.write(fd, f"{os.getpid()} {now()}".encode())
            os.close(fd)
            break
        except FileExistsError:
            try:
                if time.time() - lock.stat().st_mtime > stale:
                    lock.unlink()
                    continue
            except FileNotFoundError:
                continue
            if time.monotonic() - t0 > timeout:
                raise HomeError(f"the studio home is busy ({lock} held for more than {timeout:.0f} s)")
            time.sleep(0.05)
    try:
        yield
    finally:
        with contextlib.suppress(FileNotFoundError):
            lock.unlink()


# ---------------------------------------------------------------- the version served and a switch asked for

def current(root) -> dict | None:
    """`current.json`: `{v, commit, tree, copy, at}` of the version served (read by the supervisor)."""
    return read_json(Home(Path(root)).current_json)


def set_current(root, v: int, commit: str, tree: str, copy, why: str = "") -> dict:
    doc = {"v": int(v), "commit": commit, "tree": tree, "copy": str(copy) if copy else None, "at": now(), "why": why}
    write_json(Home(Path(root)).current_json, doc)
    return doc


def request_switch(root, to: int, copy, why: str) -> dict:
    """`switch.json` `{to, copy, why, at}`: the supervisor switches (2.9)."""
    doc = {"to": int(to), "copy": str(copy), "why": why, "at": now()}
    write_json(Home(Path(root)).switch_json, doc)
    return doc


# ---------------------------------------------------------------- numbering

def next_number(folder: Path, prefix: str) -> int:
    """The next free number of `<prefix><n>` entries in `folder` (X for changes, Q for checks, N for nights, F for fixes)."""
    rx = re.compile(rf"^{re.escape(prefix)}(\d+)$")
    best = 0
    if folder.is_dir():
        for p in folder.iterdir():
            m = rx.match(p.name)
            if m:
                best = max(best, int(m.group(1)))
    return best + 1


def new_numbered_dir(root, sub: str, prefix: str) -> Path:
    """Make `<root>/<sub>/<prefix><n>/` with the next free number, under the home's lock."""
    folder = Path(root) / sub
    with locked(root):
        folder.mkdir(parents=True, exist_ok=True)
        n = next_number(folder, prefix)
        d = folder / f"{prefix}{n}"
        d.mkdir()
    return d


# ---------------------------------------------------------------- studio changes (2.1)

def change_path(root, cid: str) -> Path:
    return Home(Path(root)).change_dir(cid) / "change.json"


def load_change(root, cid: str) -> dict | None:
    return read_json(change_path(root, cid))


def list_changes(root) -> list[dict]:
    d = Home(Path(root)).changes
    out = []
    if d.is_dir():
        for p in sorted(d.iterdir(), key=lambda q: int(q.name[1:]) if q.name[1:].isdigit() else 0):
            c = read_json(p / "change.json")
            if c:
                out.append(c)
    return out


def open_change(root) -> dict | None:
    for c in list_changes(root):
        if c.get("state") not in CLOSED_CHANGE_STATES:
            return c
    return None


def new_change(root, *, project: str, job: str, title: str, base: dict, state: str = "preparing") -> dict:
    """Record a new studio change `X<n>` (2.1). At most one is open in the whole studio: a second is refused."""
    with locked(root):
        o = open_change(root)
        if o:
            raise HomeError(f"a studio change is open ({o['id']}, {o.get('job')} in {o.get('project')}): "
                            "update or drop it first")
        folder = Home(Path(root)).changes
        folder.mkdir(parents=True, exist_ok=True)
        cid = f"X{next_number(folder, 'X')}"
        (folder / cid).mkdir()
        doc = {"format": CHANGE_FORMAT, "id": cid, "project": project, "job": job, "title": title,
               "base": {"version": base.get("version"), "commit": base.get("commit")},
               "branch": f"studio-change/{cid}", "state": state, "head": None, "tested": None, "preview": None,
               "version": None, "at": now()}
        write_json(change_path(root, cid), doc)
    return doc


def update_change(root, cid: str, **fields) -> dict:
    with locked(root):
        doc = load_change(root, cid)
        if doc is None:
            raise HomeError(f"no studio change {cid}")
        doc.update(fields)
        doc["updated_at"] = now()
        write_json(change_path(root, cid), doc)
    return doc


# ---------------------------------------------------------------- lines for the chats and the development team

def notice(root, kind: str, line: str, **extra) -> dict:
    """One studio-wide line for the chats (`notices.jsonl`): updates, nights, fixes."""
    doc = {"at": now(), "kind": kind, "line": line, **extra}
    append_line(Home(Path(root)).notices, doc)
    return doc


def notices(root, since: str | None = None) -> list[dict]:
    p = Home(Path(root)).notices
    if not p.is_file():
        return []
    out = []
    for raw in p.read_text(encoding="utf-8").splitlines():
        if raw.strip():
            d = json.loads(raw)
            if since is None or d.get("at", "") > since:
                out.append(d)
    return out


def development_request(root, project: str, words: str, lines: list[str]) -> None:
    """A line for the development orchestrator (3.3): what a studio change could not do."""
    p = Home(Path(root)).development_requests
    refuse_real(p)
    p.parent.mkdir(parents=True, exist_ok=True)
    head = "" if p.is_file() else "# Development requests\n\nWhat studio changes could not do (EXTEND.md 3.3), newest last.\n\n"
    body = f"- {now()[:10]}, project {project}, the architect's words: \"{words}\": " + "; ".join(lines) + "\n"
    with open(p, "a", encoding="utf-8", newline="\n") as fh:
        fh.write(head + body)
