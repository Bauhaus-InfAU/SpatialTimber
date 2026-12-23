"""A project that can be made empty again: the kept start of a project, and starting it over from there.

At the fair one prepared project (a building, its programme and its criteria, nothing run yet) serves every
demonstration: a visitor runs it, changes it, and "Start over" gives the next visitor the same empty project.

    <project>/start_state/start.json   {format, base, at}: `base` the folder name the copies are counted from
    <project>/start_state/files/       project.json, the brief, the pipeline's settings as they were when it was kept

- `keep(p)` keeps the project as it is now as its start. Only for a project nothing was run in yet: no floor plan, no
  job, and a building to start from. Done once by hand, never by the page:
  `python -m stc_studio keep-start <folder> [<folder> ...]`.
- `start_over(p)` makes a new project folder beside it from that start (`fair 1 start`, `fair 1 start 2`, ...), with the
  same name, a new id, an empty chat and the same kept start, so it can be started over again. The project it came from
  is left as it is, every design in it, and is taken off the list of projects (`started_over` in its project.json: when,
  and the folder that follows it). Nothing is deleted.

Why a new folder and not the old one emptied: the server and the page keep drawings, scores and runs in memory by
project folder and id (J1, S1); in an emptied folder the next J1 would meet what is remembered of the last one. A run
still working in the project it came from ends there by itself and touches nothing of the new one; an answer of the
chat is asked to stop.

Route: `project_start_over {folder}` -> {folder: the new project's folder, from: the one it came from}. `project_open`
says `can_start_over` (a start is kept).
"""
from __future__ import annotations

import re
import shutil
import time
import uuid
from pathlib import Path

from . import project as PJ

PREFIX = PJ.PREFIX
FORMAT = "studio-start-state@1"
DIR = "start_state"
FILES = "files"
# what a project makes again by itself (chat, the agent's folder, the desk tool, rebuildable stores) is not part of its start
LEFT_OUT = {DIR, "cache", "chat", "orchestrator", "desk-tools", "scratch", "jobs", "subdivisions"}


def _doc(p) -> dict | None:
    d = PJ.read_json(Path(p) / DIR / "start.json")
    return d if isinstance(d, dict) and (Path(p) / DIR / FILES / PJ.PROJECT_FILE).is_file() else None


def has(p) -> bool:
    """Whether the project has a kept start."""
    try:
        return _doc(p) is not None
    except (OSError, ValueError):
        return False


def keep(p) -> dict:
    """Keep the project as it is now as its start (module docstring). An earlier kept start is replaced."""
    p = PJ.check_folder(p)
    with PJ.LOCK:
        doc = PJ.load(p)
        if doc.get("subdivisions") or (p / "jobs").is_dir() and any((p / "jobs").iterdir()):
            raise PJ.ProjectError(f"{PJ.shown_folder(p)} was run already: only a project nothing was run in can be kept as a start")
        if not any(v.get("building") for v in PJ.versions(doc)):
            raise PJ.ProjectError(f"{PJ.shown_folder(p)} has no building yet: there is nothing to start from")
        new = p / f"{DIR}.new"
        shutil.rmtree(new, ignore_errors=True)
        (new / FILES).mkdir(parents=True)
        for f in sorted(p.iterdir()):
            if f.name in LEFT_OUT or f == new or f.name.endswith(".tmp"):
                continue
            (shutil.copytree if f.is_dir() else shutil.copy2)(f, new / FILES / f.name)
        PJ.write_json(new / "start.json", {"format": FORMAT, "base": p.name, "at": PJ.now()})
        shutil.rmtree(p / DIR, ignore_errors=True)
        _rename(new, p / DIR)
    return {"folder": str(p), "kept": True}


def _rename(a: Path, b: Path) -> None:
    for k in range(20):   # Windows: a scanner may hold a file just written for a moment (as in `project.write_bytes`)
        try:
            a.rename(b)
            return
        except PermissionError:
            time.sleep(0.05 * (k + 1))
    a.rename(b)


def _next_folder(p: Path, base: str) -> Path:
    """The next free folder beside `p`: `<base> 2`, `<base> 3`, ..."""
    n = 2
    for d in p.parent.iterdir():
        m = re.fullmatch(re.escape(base) + r" (\d+)", d.name, re.IGNORECASE)
        if m:
            n = max(n, int(m.group(1)) + 1)
    return p.parent / f"{base} {n}"


def _latest(p: Path) -> Path:
    """The project that follows `p` after it was started over (another window did), else `p`."""
    seen = set()
    while p not in seen:
        seen.add(p)
        nxt = (PJ.read_json(p / PJ.PROJECT_FILE) or {}).get("started_over")
        into = p.parent / str(nxt.get("into")) if isinstance(nxt, dict) and nxt.get("into") else None
        if into is None or not (into / PJ.PROJECT_FILE).is_file():
            break
        p = into
    return p


def start_over(p) -> dict:
    """The project empty again, as a new folder (module docstring). Returns {folder, from}."""
    from . import canvas as CV
    from . import chat as CH
    from . import desk as DK
    came = PJ.check_folder(p)
    p = _latest(came)
    if p != came:                       # started over already: the project that follows it is the one to go on with
        return {"folder": str(p), "from": str(came)}
    start = _doc(p)
    if start is None:
        raise PJ.ProjectError("this project has no start to go back to")
    with PJ.LOCK:
        new = _next_folder(p, str(start.get("base") or p.name))
        half = new.with_name(f"{new.name}.new")      # listed only once it is whole: the folder gets its name at the end
        shutil.rmtree(half, ignore_errors=True)
        shutil.copytree(p / DIR / FILES, half)
        shutil.copytree(p / DIR, half / DIR)
        doc = PJ.read_json(half / PJ.PROJECT_FILE)
        doc = dict(doc, id=f"p-{uuid.uuid4().hex[:12]}", created=PJ.now())
        doc.pop("started_over", None)
        PJ.save(half, doc)
        for d in ("jobs", "subdivisions"):
            (half / d).mkdir(exist_ok=True)
        _rename(half, new)
        CV.install(new)
        CH.install(new)
        DK.install(new)
        PJ.save(p, dict(PJ.load(p), started_over={"at": PJ.now(), "into": new.name}))
    try:
        CH.stop(p)                      # an answer still being written belongs to the last visitor
    except Exception:   # noqa: BLE001  (the new project is there; the old answer ends by itself)
        pass
    return {"folder": str(new), "from": str(p)}


# ------------------------------------------------------------------------------------------------------- routes --

def _start_over(query, body):
    return 200, start_over(PJ.body_project(body))


ROUTES = {("POST", PREFIX + "project_start_over"): _start_over}
