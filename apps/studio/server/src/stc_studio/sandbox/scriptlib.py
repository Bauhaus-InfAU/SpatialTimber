"""Read helpers for an agent's script (STEP2.md section 5.2): `import scriptlib` in a script run through
`python tools/script.py <name>`. Plans, briefs, cells, rooms and doors of the job, the project's designs and their
stored values; nothing here writes. Paths are relative to the job's agent folder unless absolute.

    import scriptlib as S
    b = S.brief("F2-03")                       # agent/apts/F2-03/brief.json
    p = S.plan("plans/F2-03/A.layout.json")    # a plan of this job, or a design id of the project: S.plan("J7/F2-03/A")
    for r in S.rooms(p, b): print(r["key"], r["name"], r["area_m2"])
    for d in S.designs(): print(d["id"], d["apartment"], S.values(d["id"]) is not None)
    print(S.args())                            # the arguments after the script's name

A plan's grid is protocol section 4: rows from the top, `#` outside; a cell (x, y) counts x from the left and y from
the bottom row, so a door's `at` (a cell side's midpoint) reads in the same frame.

Loaded by the guard before the script starts (standard library only); the guard tells it the job's folder, the
project's folder and the list of the project's designs (`configure`).
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

_CTX: dict = {"job": None, "project": None, "context": None}
_CACHE: dict = {}


def configure(job=None, project=None, context=None) -> None:
    """Called by the guard: the job's folder, the project's folder and the file with the project's designs."""
    _CTX.update(job=str(job) if job else None, project=str(project) if project else None,
                context=str(context) if context else None)
    _CACHE.clear()


def args() -> list[str]:
    """The arguments given after the script's name (`python tools/script.py <name> <arguments>`)."""
    return list(sys.argv[1:])


def out_dir() -> Path:
    """The run's out folder (the working folder; the one place a script may write)."""
    return Path(os.getcwd())


def job_dir() -> Path | None:
    return Path(_CTX["job"]) if _CTX["job"] else None


def agent_dir() -> Path | None:
    j = job_dir()
    return j / "agent" if j else None


def project_dir() -> Path | None:
    return Path(_CTX["project"]) if _CTX["project"] else None


def _path(path) -> Path:
    p = Path(path)
    if not p.is_absolute() and agent_dir() is not None:
        p = agent_dir() / p
    return p


def read_json(path):
    """A JSON file (relative paths from the job's agent folder)."""
    with open(_path(path), encoding="utf-8") as fh:
        return json.load(fh)


def _context() -> dict:
    if "context" not in _CACHE:
        doc = {}
        if _CTX["context"]:
            try:
                doc = read_json(_CTX["context"])
            except (OSError, ValueError):
                doc = {}
        _CACHE["context"] = doc if isinstance(doc, dict) else {}
    return _CACHE["context"]


def apartments() -> list[str]:
    """The apartments of this job."""
    return list(_context().get("apartments") or [])


def brief(apartment: str) -> dict:
    """The brief of one apartment of this job (`apts/<apartment>/brief.json`)."""
    return read_json(Path("apts") / apartment / "brief.json")


def grid_m(b: dict | None = None) -> float:
    """The grid unit in metres (0.625 m unless the brief says otherwise)."""
    return float((b or {}).get("grid_m") or 0.625)


def designs(subdivision: str | None = None) -> list[dict]:
    """The project's designs with a plan: [{id ("J7/F2-03/A"), job, kind, apartment, letter, subdivision, state,
    accepted}], those of `subdivision` only when given."""
    out = [d for d in _context().get("designs") or [] if isinstance(d, dict)]
    return [d for d in out if subdivision is None or d.get("subdivision") == subdivision]


def _design_file(design: str, ext: str) -> Path:
    parts = str(design).split("/")
    if len(parts) != 3 or project_dir() is None:
        raise ValueError(f"{design!r} is not a design id J<n>/<apartment>/<letter>")
    jid, apt, k = parts
    return project_dir() / "jobs" / jid / "result" / "plans" / apt / f"{k}.{ext}"


def plan(path_or_design) -> dict:
    """A plan: a path (relative to the job's agent folder) or a design id of the project (`J7/F2-03/A`)."""
    s = str(path_or_design)
    if s.count("/") == 2 and not s.endswith(".json") and s.split("/")[0].startswith("J"):
        return read_json(_design_file(s, "layout.json"))
    return read_json(s)


def values(design: str) -> dict | None:
    """The stored values of a design (`<k>.values.json`: every measure the tools know, with their stamp), or None."""
    try:
        return read_json(_design_file(design, "values.json"))
    except (OSError, ValueError):
        return None


def measures(design: str) -> dict | None:
    """The stored measures of a design (`<k>.measures.json`, labelled with its job's measures file), or None."""
    try:
        return read_json(_design_file(design, "measures.json"))
    except (OSError, ValueError):
        return None


def cells(p: dict) -> dict[str, list[tuple[int, int]]]:
    """{character: [(x, y), ...]} of a plan's grid (y from the bottom row; `#` left out)."""
    rows = p.get("grid") or []
    h = len(rows)
    out: dict = {}
    for r, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch != "#":
                out.setdefault(ch, []).append((x, h - 1 - r))
    return out


def rooms(p: dict, b: dict | None = None) -> list[dict]:
    """The rooms of a plan: [{key, name, cells, n_cells, area_m2}], in the legend's order."""
    g = grid_m(b)
    cs = cells(p)
    legend = p.get("legend") or {}
    keys = list(legend) + sorted(k for k in cs if k not in legend)
    return [{"key": k, "name": legend.get(k, k), "cells": cs.get(k, []), "n_cells": len(cs.get(k, [])),
             "area_m2": round(len(cs.get(k, [])) * g * g, 6)} for k in keys if cs.get(k)]


def doors(p: dict) -> list[dict]:
    """The doors of a plan ({room, from, at}); the entrance is the door `from` "entrance"."""
    return [d for d in p.get("doors") or [] if isinstance(d, dict)]


def entrance(p: dict) -> list[dict]:
    return [d for d in doors(p) if d.get("from") == "entrance"]


def neighbours(cell: tuple[int, int]) -> list[tuple[int, int]]:
    x, y = cell
    return [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)]


def room_of(p: dict, cell: tuple[int, int]) -> str | None:
    """The character of the plan at a cell, None outside the grid or at `#`."""
    rows = p.get("grid") or []
    h = len(rows)
    x, y = cell
    r = h - 1 - y
    if not (0 <= r < h) or not (0 <= x < len(rows[r])):
        return None
    ch = rows[r][x]
    return None if ch == "#" else ch


def polygon(cell_list, g: float = 0.625):
    """The cells as one shapely shape in metres (needs shapely, which the guard loads)."""
    from shapely.geometry import box
    from shapely.ops import unary_union
    return unary_union([box(x * g, y * g, (x + 1) * g, (y + 1) * g) for x, y in cell_list])
