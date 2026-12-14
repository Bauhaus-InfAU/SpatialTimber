"""Briefs in `STC_HOME/briefs/<id>/`: load, list, content id, register, summary (T003; TASK.md section 4 item 2).

A brief folder holds `brief.json` (schema `brief.schema.json`, written next to it) and, where it has them,
`subdivisions.json`, `brief.png`, `excluded.csv` and `CHANGELOG.md`. A registered brief has a stable id (the folder
name, equal to `id` in brief.json). An unregistered brief (a project's own folder) carries its content id
`h-<12 hex>`: the SHA256 of the canonical JSON of its design problem (outline, grid, storeys, storey height, cores,
supports, target shares and type bands), so the same brief gets the same id wherever it lies.

`register` copies a project brief into `STC_HOME/briefs/<id>/` under a lock (`briefs/.lock`, the archive's lock
class), adds a CHANGELOG.md line, and is idempotent: the same content under the same version is reported as already
registered. Changed content needs a newer `--version` (decision DR3: a change to a brief's data is a new version with a
changelog line). A frozen brief (one with a `frozen` block: B30-3S, A40-3S, the stored folders of the paper's two
releases, kept as data since rebuild R5, when the code that derived them, `stc.briefs.frozen`, went) is never
overwritten by `register`; `show` prints its release block as stored.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import re
from pathlib import Path

from .. import config
from . import jsonfmt

SCHEMA_PATH = Path(__file__).resolve().parent.parent / "data" / "briefs" / "brief.schema.json"
CONTENT_ID = re.compile(r"^h-[0-9a-f]{12}$")
ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")
OPTIONAL_FILES = ("subdivisions.json", "brief.png", "excluded.csv")
CONTENT_FIELDS = ("outline", "grid", "storeys", "storey_height_m", "cores", "supports")


class BriefError(ValueError):
    pass


def schema() -> dict:
    return json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


def validate(doc: dict, where: str = "brief.json") -> None:
    import jsonschema
    try:
        jsonschema.validate(doc, schema())
    except jsonschema.ValidationError as e:
        path = "/".join(str(x) for x in e.absolute_path) or "(top)"
        raise BriefError(f"{where} does not match brief.schema.json at {path}: {e.message}") from None


def content_id(doc: dict) -> str:
    """`h-<12 hex>` of the brief's design problem (module docstring); independent of id, version, text and provenance."""
    mix = doc.get("mix") or {}
    core = {k: doc.get(k) for k in CONTENT_FIELDS}
    core["grid"] = {k: (doc.get("grid") or {}).get(k) for k in ("module_m", "origin_m", "cells_x", "cells_y")}
    core["mix"] = {"target_shares_pct": mix.get("target_shares_pct"), "types": mix.get("types")}
    b = json.dumps(_norm(core), sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    return "h-" + hashlib.sha256(b).hexdigest()[:12]


def _norm(v):
    """Numbers compared by value (550 and 550.0 hash alike)."""
    if isinstance(v, dict):
        return {k: _norm(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_norm(x) for x in v]
    if isinstance(v, float) and v.is_integer():
        return int(v)
    return v


def briefs_dir(home=None) -> Path:
    return config.resolve_home(home).path / "briefs"


def list_ids(home=None) -> list:
    d = briefs_dir(home)
    return sorted(p.name for p in d.iterdir() if (p / "brief.json").is_file()) if d.is_dir() else []


def _read_json(p: Path) -> dict:
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as e:
        raise BriefError(f"{p} cannot be read: {e}") from None


def locate(ref: str, home=None) -> tuple[Path, bool]:
    """(folder, registered) of a brief named by id (in STC_HOME/briefs/) or by a path to its folder or brief.json."""
    p = Path(ref)
    if p.is_file() and p.name.endswith(".json"):
        return p.parent.resolve(), False
    if p.is_dir() and (p / "brief.json").is_file():
        reg = p.resolve().parent == briefs_dir(home).resolve()
        return p.resolve(), reg
    if ID_PATTERN.match(ref):
        d = briefs_dir(home)
        if (d / ref / "brief.json").is_file():
            return (d / ref).resolve(), True
        have = list_ids(home)
        raise BriefError(f"no brief {ref!r} in {d} (registered: {', '.join(have) or 'none'}); "
                         "name a registered id or the path of a brief folder")
    raise BriefError(f"{ref!r} is neither a registered brief id nor a brief folder or brief.json")


def load(ref: str, home=None) -> dict:
    """The brief.json of a registered id or a brief folder, validated against brief.schema.json."""
    folder, _ = locate(ref, home)
    doc = _read_json(folder / "brief.json")
    validate(doc, str(folder / "brief.json"))
    return doc


def _version_key(v: str) -> tuple:
    m = re.fullmatch(r"v(\d+)\.(\d+)", v or "")
    if not m:
        raise BriefError(f"version {v!r} is not of the form v<major>.<minor>")
    return int(m.group(1)), int(m.group(2))


def _write(path: Path, data: bytes) -> None:
    from ..archive.store import replace_with_retry
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(data)
    replace_with_retry(tmp, path)


def register(src: str | os.PathLike, brief_id: str | None = None, version: str | None = None, home=None,
             today: str | None = None) -> dict:
    """Copy the brief folder (or brief.json) `src` into STC_HOME/briefs/<id>/. Returns {"id", "version", "path",
    "status": "registered" | "updated" | "unchanged", "content_id"}."""
    src = Path(src)
    folder = src.parent if src.is_file() else src
    bj = folder / "brief.json"
    if not bj.is_file():
        raise BriefError(f"{folder} has no brief.json (scaffold one with `stc brief new`)")
    doc = _read_json(bj)
    validate(doc, str(bj))
    cid = content_id(doc)
    bid = brief_id or (doc.get("id") if not CONTENT_ID.match(doc.get("id") or "") else None)
    if not bid:
        raise BriefError(f"{bj} has the content id {doc.get('id')}; a registered brief needs a stable id: pass --id")
    if not ID_PATTERN.match(bid) or CONTENT_ID.match(bid):
        raise BriefError(f"{bid!r} is not a usable stable id (letters, digits, '.', '_', '-'; not of the form h-<hex>)")
    ver = version or doc.get("version") or "v1.0"
    _version_key(ver)
    root = briefs_dir(home)
    dest = root / bid
    if dest.resolve() == folder.resolve():
        raise BriefError(f"{folder} is already the registered folder of {bid}")
    from ..archive.store import ArchiveLock
    root.mkdir(parents=True, exist_ok=True)
    with ArchiveLock(root / ".lock"):
        status = "registered"
        old = _read_json(dest / "brief.json") if (dest / "brief.json").is_file() else None
        if old is not None:
            if old.get("frozen"):
                raise BriefError(f"{bid} is a frozen release ({old['frozen'].get('release')}); register never changes it "
                                 "(a new version of a frozen brief needs the architect's go)")
            if content_id(old) == cid and old.get("version") == ver and _same_files(folder, dest):
                return {"id": bid, "version": ver, "path": str(dest), "status": "unchanged", "content_id": cid}
            if _version_key(ver) <= _version_key(old.get("version") or "v0.0"):
                raise BriefError(f"{bid} {old.get('version')} is registered with other content; register the change as a "
                                 f"newer version (--version, e.g. v{_version_key(old['version'])[0]}.{_version_key(old['version'])[1] + 1})")
            status = "updated"
        dest.mkdir(parents=True, exist_ok=True)
        out = dict(doc)
        out["id"], out["version"] = bid, ver
        prov = dict(out.get("provenance") or {})
        prov["registered"] = {"from_content_id": cid, "from_path": str(folder.resolve()), "as": f"{bid} {ver}"}
        out["provenance"] = prov
        validate(out, f"{bid}/brief.json")
        _write(dest / "brief.json", jsonfmt.dump_bytes(out))
        _write(dest / "brief.schema.json", SCHEMA_PATH.read_bytes())
        for name in OPTIONAL_FILES:
            if (folder / name).is_file():
                _write(dest / name, (folder / name).read_bytes())
        day = today or dt.date.today().isoformat()
        line = (f"- {ver} ({day}): {'registered' if status == 'registered' else 'updated'} from {folder.resolve()} "
                f"(content id {cid}).\n")
        cl = dest / "CHANGELOG.md"
        head = (f"# {bid} changelog\n\nEvery change to the brief's data is a new version with a line here (decision DR3).\n\n"
                if not cl.is_file() else cl.read_text(encoding="utf-8"))
        _write(cl, (head + line).encode("utf-8"))
    return {"id": bid, "version": ver, "path": str(dest), "status": status, "content_id": cid}


def _same_files(a: Path, b: Path) -> bool:
    for name in OPTIONAL_FILES:
        pa, pb = a / name, b / name
        if pa.is_file() != pb.is_file() or (pa.is_file() and pa.read_bytes() != pb.read_bytes()):
            return False
    return True


def summary(ref: str, home=None) -> dict:
    """What `stc brief show` prints: id, version, registered, content id, outline, grid, storeys, cores, supports,
    mix, the frozen release and the subdivision counts (where subdivisions.json exists)."""
    folder, registered = locate(ref, home)
    doc = _read_json(folder / "brief.json")
    validate(doc, str(folder / "brief.json"))
    mix = doc["mix"]
    out = {"id": doc["id"], "version": doc["version"], "registered": registered, "path": str(folder),
           "content_id": content_id(doc), "description": doc.get("description"),
           "outline_m": [doc["outline"]["width_m"], doc["outline"]["depth_m"]], "area_m2": doc["outline"]["area_m2"],
           "grid": [doc["grid"]["cells_x"], doc["grid"]["cells_y"], doc["grid"]["module_m"]],
           "storeys": doc["storeys"], "storey_height_m": doc.get("storey_height_m"),
           "cores": [{"id": c["id"], "type": c["type"], "size_m": _size(c["polygon_m"])} for c in doc["cores"]],
           "supports": len(doc["supports"]), "mix_pct": mix["target_shares_pct"],
           "solved_counts": mix.get("solved_counts"), "frozen": doc.get("frozen"),
           "files": sorted(p.name for p in folder.iterdir() if p.is_file() and not p.name.startswith("."))}
    sp = folder / "subdivisions.json"
    if sp.is_file():
        sub = _read_json(sp)
        out["subdivisions"] = sub.get("counts") or {"options": len(sub.get("options") or [])}
    return out


def _size(poly: list) -> list:
    xs, ys = [p[0] for p in poly], [p[1] for p in poly]
    return [round(max(xs) - min(xs), 6), round(max(ys) - min(ys), 6)]


def format_summary(s: dict) -> str:
    lines = [f"{s['id']} {s['version']}" + ("" if s["registered"] else " (not registered)") + f"  content id {s['content_id']}",
             f"  path      {s['path']}"]
    if s.get("description"):
        lines.append(f"  about     {s['description']}")
    lines += [f"  outline   {s['outline_m'][0]:g} x {s['outline_m'][1]:g} m ({s['area_m2']:g} m2), grid {s['grid'][0]} x "
              f"{s['grid'][1]} cells of {s['grid'][2]:g} m",
              f"  storeys   {s['storeys']}" + (f" of {s['storey_height_m']:g} m" if s.get("storey_height_m") else ""),
              "  cores     " + ", ".join(f"{c['id']} {c['type']} {c['size_m'][0]:g} x {c['size_m'][1]:g} m" for c in s["cores"]),
              f"  supports  {s['supports']}",
              "  mix       " + "/".join(f"{v:g}" for v in s["mix_pct"].values()) + " % (" + "/".join(s["mix_pct"]) + ")"
              + (" solved " + "/".join(str(v) for v in s["solved_counts"].values()) if s.get("solved_counts") else "")]
    if s.get("subdivisions"):
        c = s["subdivisions"]
        lines.append("  subdivisions " + ", ".join(f"{k} {v}" for k, v in c.items()))
    if s.get("frozen"):
        f = s["frozen"]
        lines.append(f"  frozen    release {f['release']} ({f['frozen']}), internal id {f['internal_id']}")
    lines.append("  files     " + ", ".join(s["files"]))
    return "\n".join(lines)
