"""Shared set-up of the studio's reuse, approval and archive tests (H054): the archive stand-in put in place of the
archive side (`reuse.engine`, `archive_add.studio_api`, `archive_add.health_api`) with its store in a temporary home,
the fake agents (with the direct placement through the stand-in), a project with two subdivisions from options 0 and 1
of the T2-core test building's export (read only), and the check that the clone's `archive/` is untouched.
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

from stc import config

import archive_standin as AS
import jobs_project as JP

HERE = Path(__file__).resolve().parent
ROOT = config.resolve_home().path  # rebuild R1: the data root (the clone was the home)


def clone_archive_state() -> tuple[str, dict]:
    """(git status of the home's archive/ when the home is a git checkout, else None; sizes of its table files): equal
    before and after every test module. Rebuild R5, slice 4: the status was the old clone's (the paper root went)."""
    pr = config.resolve_home().path
    st = subprocess.run(["git", "status", "--porcelain", "--", "archive"], cwd=pr, capture_output=True, text=True).stdout if (pr / ".git").exists() else None
    sizes = {str(f.relative_to(ROOT)): f.stat().st_size for f in (config.resolve_home().path / "archive").rglob("*.jsonl")} if (config.resolve_home().path / "archive").is_dir() else {}
    return st, sizes


def install(monkeypatch, home: Path) -> dict:
    """The stand-in in place of the archive side, its store under `home`; returns a record of the index builds."""
    from stc_studio import archive_add as AA
    from stc_studio import reuse as RU
    home.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(RU, "engine", lambda: AS)
    monkeypatch.setattr(AA, "studio_api", lambda: AS)
    monkeypatch.setattr(AA, "health_api", lambda: AS)
    monkeypatch.setattr(AA, "archive_home", lambda: home)
    rec = {"index_builds": 0}

    def after(h):
        rec["index_builds"] += 1
    monkeypatch.setattr(AA, "after_add", after)

    def facts(h):
        rec["facts_builds"] += 1
        return {"measured": 0, "failed": 0, "seconds": 0}
    rec["facts_builds"] = 0
    monkeypatch.setattr(AA, "facts_after_add", facts)
    AA._RESUMED.clear()
    return rec


def write_agents(folder: Path) -> Path:
    """The fake job agents of jobs_project plus the direct placement (`placer`) through the stand-in's script."""
    f = JP.write_agents(folder)
    doc = json.loads(f.read_text(encoding="utf-8"))
    doc["agents"]["placer"] = {"kind": "placer", "label": "Direct placement (no AI)", "executable": "", "models": ["none"],
                               "model_labels": {"none": "Direct placement (no AI)"}, "default_model": "none", "needs_confirmation": False,
                               "kinds": ["archive"], "argv": ["{python}", str(HERE / "archive_standin.py"), "place", "{run_dir}"],
                               "output": "plain"}
    f.write_text(json.dumps(doc, indent=1), encoding="utf-8")
    return f


_OPTION: dict = {}


def option(i: int, sid: str) -> dict:
    """Option `i` of the T2-core export as subdivision `sid` (apartment ids F<floor>-<nn>, brief ids <sid>-<apt>).

    Computed once per test process and (i, sid), handed out as a fresh copy (unpickled) (H248, as `jobs_project.t2core`)."""
    import pickle
    if (i, sid) not in _OPTION:
        _OPTION[(i, sid)] = pickle.dumps(_option_fresh(i, sid))
    return pickle.loads(_OPTION[(i, sid)])


def _option_fresh(i: int, sid: str) -> dict:
    from stc.floorplan.apartment_briefs import apartment_briefs
    d = json.loads(JP.EXPORT.read_text(encoding="utf-8"))
    o = d["options"][i]
    apts, ids = [], {}
    for fl in o["floors"]:
        for k, u in enumerate(fl["units"]):
            aid = f"F{fl['floor'] + 1}-{k + 1:02d}"
            ids[f"{fl['floor']}/{u['id']}"] = aid
            apts.append({"id": aid, "floor": fl["floor"], "unitId": u["id"], "typeName": u.get("typeName"), "area": u.get("area"),
                         "plannedAs": u.get("plannedAs")})
    r = apartment_briefs(dict(d, options=[o], plans=[], current=None), ids, "reuse-test")
    briefs = {}
    for aid, b in r["briefs"].items():
        b = dict(b, id=f"{sid}-{aid}")
        b.pop("message", None)
        briefs[aid] = b
    sub = {"key": f"G{o['combo'] + 1}-{o['rank'] + 1}", "combo": o["combo"], "rank": o["rank"], "score": o.get("score"), "floors": o["floors"],
           "chosen": "2026-10-18T10:00:00", "generator": {"commit": None}, "apartments": apts, "from": None}
    return {"apartments": apts, "briefs": briefs, "subdivision": sub}


def add_subdivision(p: Path, sid: str, data: dict, current: bool = False) -> None:
    s = p / "subdivisions" / sid
    JP._dump(s / "subdivision.json", dict(data["subdivision"], id=sid))
    for aid, b in data["briefs"].items():
        JP._dump(s / "apartments" / aid / "brief.json", b)
    doc = json.loads((p / "project.json").read_text(encoding="utf-8"))
    doc["subdivisions"].append({"id": sid, "key": data["subdivision"]["key"], "chosen": "2026-10-18T10:00:00", "apartments": len(data["apartments"])})
    if current:
        doc["current"] = sid
    JP._dump(p / "project.json", doc)


def set_current(p: Path, sid: str) -> None:
    doc = json.loads((p / "project.json").read_text(encoding="utf-8"))
    doc["current"] = sid
    JP._dump(p / "project.json", doc)


def two_subdivisions(folder: Path) -> Path:
    """S1 = option 0 (current), S2 = option 1 of the T2-core export."""
    p = JP.make_project(folder, option(0, "S1"))
    add_subdivision(p, "S2", option(1, "S2"))
    return p


def store_bytes(home: Path) -> dict:
    d = AS.store(home)
    return {f.name: f.read_bytes() for f in sorted(d.glob("*.jsonl"))} if d.is_dir() else {}


def grew_by_appending(before: dict, after: dict) -> bool:
    """Every file of the store before is a byte prefix of the same file after (append only)."""
    return all(name in after and after[name].startswith(b) for name, b in before.items())
