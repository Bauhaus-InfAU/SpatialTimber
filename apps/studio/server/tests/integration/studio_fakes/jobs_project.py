"""A studio project laid out as DESIGN.md section 1 says, for the job tests (H044): option 0 of the
neutral test building T2-core's app export (`stc/tests/fixtures/T2-core/export.json`, read only) as subdivision S1, the brief from the master copy, comments; and the fake job agents
as an agent list (`STC_STUDIO_JOB_AGENTS`). The files are written here directly, so the job tests do not depend
on the project routes of WP1; the job code reads them through WP1's functions (`project`, `brief`, `canvas`).
"""
from __future__ import annotations

import json
import shutil
import sys
import time
from pathlib import Path

from stc import config

HERE = Path(__file__).resolve().parent
FAKE = HERE / "fake_job_agent.py"
# the neutral test buildings of rebuild R4 (stc/tests/fixtures/README_neutral.md)
FIXTURES = Path(__file__).resolve().parents[6] / "stc" / "tests" / "fixtures"
EXPORT = FIXTURES / "T2-core" / "export.json"
MASTER = config.library_root() / "floorplan-designer" / "design"
FILES = ("criteria", "goals", "strategies", "measures")


_T2: list = []


def t2core() -> dict:
    """Option 0 of the T2-core export: the apartments (ids F<floor>-<nn>) and their briefs (ids S1-<apt>, no message).

    Computed once per test process and handed out as a fresh copy (unpickled), so every caller still owns what it gets (H248: the
    derivation took 1 to 2.6 s per call and about 50 modules call it, some per test). The export is read only and the
    result is the same on every call (checked in H248); a change of the code is seen by the next test process."""
    import pickle
    if not _T2:
        _T2.append(pickle.dumps(_t2_fresh()))
    return pickle.loads(_T2[0])


def _t2_fresh() -> dict:
    from stc.floorplan.apartment_briefs import apartment_briefs
    d = json.loads(EXPORT.read_text(encoding="utf-8"))
    o = d["options"][0]
    apts, ids = [], {}
    for fl in o["floors"]:
        for i, u in enumerate(fl["units"]):
            aid = f"F{fl['floor'] + 1}-{i + 1:02d}"
            ids[f"{fl['floor']}/{u['id']}"] = aid
            apts.append({"id": aid, "floor": fl["floor"], "unitId": u["id"], "typeName": u.get("typeName"), "area": u.get("area"),
                         "plannedAs": u.get("plannedAs")})
    r = apartment_briefs(dict(d, options=[o], plans=[], current=None), ids, "jobs-test")
    briefs = {}
    for aid, b in r["briefs"].items():
        b = dict(b, id=f"S1-{aid}")
        b.pop("message", None)
        briefs[aid] = b
    sub = {"key": f"G{o['combo'] + 1}-{o['rank'] + 1}", "combo": o["combo"], "rank": o["rank"], "score": o.get("score"),
           "floors": o["floors"], "chosen": "2026-10-18T10:00:00", "generator": {"commit": None}, "apartments": apts, "from": None}
    return {"apartments": apts, "briefs": briefs, "subdivision": sub}


def _dump(p: Path, obj) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes((json.dumps(obj, indent=1, ensure_ascii=False) + "\n").encode("utf-8"))


def make_project(folder: Path, data: dict, name: str = "Jobs test") -> Path:
    """The project folder of section 1 with subdivision S1 chosen (current)."""
    p = Path(folder)
    p.mkdir(parents=True)
    _dump(p / "project.json", {"format": "stc-studio-project@2", "version": 1, "id": f"p-{p.name}", "name": name,
                               "created": "2026-10-18T10:00:00", "updated": "2026-10-18T10:00:00", "generator": {"repo": None, "commit": None},
                               "building": {}, "building_locked": True,
                               "subdivisions": [{"id": "S1", "key": data["subdivision"]["key"], "chosen": "2026-10-18T10:00:00",
                                                 "apartments": len(data["apartments"])}],
                               "current": "S1", "next": {"job": 1, "comment": 1, "card": 1}})
    (p / "brief").mkdir()
    for f in FILES:
        shutil.copyfile(MASTER / f"{f}.md", p / "brief" / f"{f}.md")
    s = p / "subdivisions" / "S1"
    _dump(s / "subdivision.json", data["subdivision"])
    for aid, b in data["briefs"].items():
        _dump(s / "apartments" / aid / "brief.json", b)
    _dump(p / "canvas" / "comments.json", {"format": "stc-studio-comments@1", "comments": []})
    return p


def add_comment(p: Path, cid: str, text: str, apt: str | None = None, design: str | None = None, status: str = "open") -> dict:
    f = Path(p) / "canvas" / "comments.json"
    doc = json.loads(f.read_text(encoding="utf-8"))
    c = {"id": cid, "text": text, "created": "2026-10-18T10:00:00", "subdivision": "S1",
         "anchor": {"x": 1.0, "y": 2.0, "floor": 0, "apartment": apt, "room": None, "design": design, "outline_key": None},
         "status": status, "sent_in": [], "used_by": None, "archived": None if status == "open" else "2026-10-18T10:00:00",
         "why": None if status == "open" else "archived by the architect"}
    doc["comments"].append(c)
    _dump(f, doc)
    return c


def write_agents(folder: Path) -> Path:
    """The fake job agents: `claude-code` (the four models; its conversation can be resumed, so its jobs may ask the architect,
    AP19) and `codex` (needs the second confirmation, design and archive only; no session), both the fake, through the
    adapter path; the reviewer is `claude-code`."""
    prof = ["--tools", "{tools}", "--allowedTools", "{allowed_tools}", "--disallowedTools", "{disallowed_tools}"]
    doc = {"format": "floorplan-agents@1", "reviewer": {"agent": "claude-code", "model": "opus"}, "agents": {
        "claude-code": {"kind": "command", "label": "Claude (fake)", "executable": "", "models": ["opus", "fable", "sonnet", "haiku"],
                        "model_labels": {"opus": "Claude Opus", "fable": "Claude Fable", "sonnet": "Claude Sonnet", "haiku": "Claude Haiku"},
                        "default_model": "opus", "needs_confirmation": False,
                        "argv": ["{python}", str(FAKE), "{role}", "{model}", "--prompt", "{prompt}", "{session_argv}"] + prof, "output": "claude-stream-json",
                        "session_argv": {"new": ["--session-id", "{session}"], "resume": ["--resume", "{session}"],
                                         "none": ["--no-session-persistence"]}},
        "codex": {"kind": "command", "label": "Codex Astra (fake)", "executable": "", "models": [], "default_model": "fake-astra",
                  "needs_confirmation": True, "kinds": ["design", "archive"],
                  "argv": ["{python}", str(FAKE), "{role}", "{model}", "--codex"], "output": "codex-text"}}}
    f = Path(folder) / "job_agents.json"
    _dump(f, doc)
    return f


def wait(pred, timeout: float = 90, step: float = 0.25):
    t0 = time.time()
    while time.time() - t0 < timeout:
        v = pred()
        if v:
            return v
        time.sleep(step)
    raise AssertionError(f"condition not met within {timeout} s")


def proposal(kind: str = "design", apartments=None, **kw) -> dict:
    doc = {"kind": kind, "title": kw.pop("title", f"A {kind} job"), "apartments": apartments or [], "floors": kw.pop("floors", []),
           "summary": kw.pop("summary", f"The architect wants a {kind} job."), "instructions": kw.pop("instructions", "Do it well."),
           "comments": kw.pop("comments", []), "agent": kw.pop("agent", "claude-code"), "model": kw.pop("model", "opus"),
           "why_agent": kw.pop("why_agent", "a careful agent"), "supersedes": kw.pop("supersedes", None)}
    doc.update(kw)
    return doc


def plan_of(b, k):
    """A plan on the brief's own outline: a living room above the middle row, a bedroom below (swapped for B), the
    entrance on the default entrance, one door between the rooms."""
    rows = b["outline"]["rows"]
    H, W = len(rows), len(rows[0])
    inside = [(x, H - 1 - r) for r, row in enumerate(rows) for x, ch in enumerate(row) if ch == "."]
    ys = sorted({y for _, y in inside})
    mid = ys[len(ys) // 2]
    upper, lower = ("l", "b") if k != "B" else ("b", "l")
    room = {c: (upper if c[1] >= mid else lower) for c in inside}
    if len(set(room.values())) < 2:
        room = {c: "l" for c in inside}
    grid = ["".join(room.get((x, H - 1 - r), "#") for x in range(W)) for r in range(H)]
    doors = []
    for s in b.get("default_entrance") or []:
        ax, ay = s
        cells = [(int(ax) - 1, int(ay - 0.5)), (int(ax), int(ay - 0.5))] if float(ax).is_integer() else \
            [(int(ax - 0.5), int(ay) - 1), (int(ax - 0.5), int(ay))]
        c = next((c for c in cells if c in room), None)
        if c is not None:
            doors.append({"room": room[c], "from": "entrance", "at": [ax, ay]})
    for (x, y), r in sorted(room.items()):
        if r == "b" and room.get((x, y + 1)) == "l":
            doors.append({"room": "b", "from": "l", "at": [x + 0.5, y + 1]})
            break
        if r == "l" and room.get((x, y + 1)) == "b":
            doors.append({"room": "b", "from": "l", "at": [x + 0.5, y + 1]})
            break
    legend = {"l": "Living room", "b": "Bedroom"} if "b" in room.values() else {"l": "Living room"}
    return {"shape_id": b["id"], "variant": k, "concept": f"fake plan {k} of {b['id']}", "legend": legend, "grid": grid, "doors": doors}


PYTHON = sys.executable
