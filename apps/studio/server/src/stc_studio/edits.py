"""The architect's interior edits (decision AP14; STEP2.md section 2, WP3, handover H064).

The architect edits one apartment's design on the canvas (the Edit tool): they paint cells to move room walls, adds a room,
changes a room's type, puts doors on and off and moves the entrance along the entrance wall; the page applies each step
itself (`studio/editor/`) and draws it (`studio/editDraw.ts`). After each step the page sends the plan here; the measure
worker (`worker.py`, WP1) checks and measures it with the project's files while they go on; "Save as variant" makes it
one design of its own, a job of kind `edit` laid out like an agent's job, so every reader of designs (the designs list,
accept, the sheet, reuse, the archive) works unchanged.

    subdivisions/S<n>/drafts/<apt>.json   this module only: the edit in progress {format, from, base, plan, ops, at,
                                          started, updated}; one per apartment, removed when its design is saved
    cache/edits/<S>/<apt>/check.json, check.png
                                          this module only (on the worker): the last check of the draft, with the plan's
                                          and the inputs' keys; rebuildable, never read by agents
    jobs/J<n>/                            this module only, for kind `edit` (no runner): job.json, status.json, run.json
                                          (no steps, cost 0), edits.json (the steps with their times and the source),
                                          agent/apts/<apt>/brief.json, agent/design/*.md, agent/zones.md (the inputs of
                                          the check), result/report.json and result/plans/<apt>/A.{layout,measures,check,
                                          values,design}.json and A.png

Project checks (STEP2.md 5.3, H068): with each check the worker also runs every tool of the project's toolbox serving a
ticked criteria line on the draft (`project_key`, after the check of the same step, an older request dropped);
`edit_state` answers them as `project` ({seq, state, checks}: each "the project's tool bedroom_size@1: met (9.4 m²)",
or why it could not run), beside the check, never changing `valid` or its words.

The plan editor (EDITOR.md, AP26, AP27, H072): a plan may hold one optional part `furniture`, the architect's own
placement per room, `{"format": "stc-plan-furniture@1", "rooms": {"<char>": [{"name", "lines": [{"closed", "points":
[[x, y], ...]}]}]}}` in the plan's metres (grid point (i, j) at (i G, j G), y up); only the rooms they placed. It is
validated (`furniture_problems`), kept by a save, drawn by `designs.proposal_drawing` and read by no check, measure,
furniture program or archive (`plan_key` and the archive's `plain_plan` leave it out). The check of a draft also keeps
the program's furniture of that plan (`edit_state` answers `furniture: {pieces, why}`, each piece in plan metres with
`char`, its room). A draft and `edits.json` keep `editor` (the editor's form, `stc-plan-editor@1`; a draft without it
is the old paint editor's). `save_carried` makes the design of an apartment whose plan followed the architect's walls edit
(EDITOR.md 2.8, `subedit.save` with `carry`): a job of kind `edit` in the new subdivision, accepted there once measured.

The door's direction (AP30, H080; AP60, H150; protocol 4): a door's entries may hold two optional details, `hinge`
("low" or "high": the end of the opening the leaf turns on, the lower or higher coordinate along its grid line) and
`opens` ("room" or "from": the room the leaf swings into); a door holding either is set by hand (the page writes both),
a door holding neither is drawn in its automatic direction (into its room, hinged at the end nearer its room's corner;
derived by the page, `studio/doorRule.ts`, never stored). `malformed` refuses another value
(`door_detail_problems`); like `furniture` they are kept by a save, drawn by `designs.proposal_drawing` and read by no
check, measure or archive (`plan_key` and the archive's `plain_plan` leave them out); `room` and `from` never change
by them.

Open pieces of wall and free-standing walls (docs/open_walls.md, AP41, AP43; package P3, H120): a plan may be of
drawing format 2, today's plan plus `open` (one entry `{rooms, at}` per room-line side between two rooms) and `walls`
(one entry `{room, at}` per side of a free-standing wall inside a room); a room may have several doors. `malformed`
refuses a list entry that lies where it may not (`tools.list_problems`), `plan_key` tells two plans apart by their lists,
a save keeps them (`_layout`) and the summary names what opened and what stands free (`_list_words`). The check and the
measures read the plan in the model M2 under the project's ticked design rules (`tools.run_measure` with `files`); an
older plan is read through the lift (an Open kitchen is a Kitchen with room lines), its file unchanged.

Contracts: `draft_values(p, sid, apt)` (the values of the draft as last checked, for the Numbers of WP1),
`start_plan(brief)`, `malformed(brief, plan, zones)`, `summary_of(base, plan, steps, variant)`, `furniture_problems(fu,
legend)`, `save_carried(p, sid, apt, src, plan, frm, walls_to)`. Routes: `edit_open`, `edit_check`, `edit_state`,
`edit_save`, `edit_discard` (no handler waits on the worker: a check is queued and its state read by polling; a save
whose plan the worker has not measured yet leaves the job `measuring` until it has, with this server's process as its
runner, so a restart in that moment marks it failed and keeps the draft).
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import re
import threading
from pathlib import Path

from . import architect as AR
from . import designs as DS
from . import jobs as J
from . import queue as Q
from . import texts as T
from . import words as WD
from . import worker as W

PREFIX = J.PREFIX
KIND = "edit"
DRAFT_FORMAT = "stc-studio-edit-draft@1"
EDITS_FORMAT = "stc-studio-edits@1"
CHECK_FORMAT = "stc-studio-edit-check@1"
DESIGN_REPORT_FORMAT = "floorplan-designer-design-report@1"
TOOL = "studio-next editor"
AGENT = AR.ARCHITECT        # the `agent.name` of an edit job; one written before 2026-12-20: `architect.read`
LETTER = "A"
TYPES9 = ("Living room", "Studio", "Bedroom", "Children", "Kitchen", "Open kitchen", "Bathroom", "WC", "Corridor")
MNEMONIC = {"Living room": "l", "Studio": "s", "Bedroom": "b", "Children": "c", "Kitchen": "k", "Open kitchen": "o", "Bathroom": "t",
            "WC": "w", "Corridor": "h"}
CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
MAX_OPS = 5000
MAX_BODY = 4_000_000          # bytes of the plan and the steps of one request
FURNITURE_FORMAT = "stc-plan-furniture@1"
MAX_PIECES = 200              # pieces of the architect's furniture in one plan
DOOR_DETAILS = {"hinge": ("low", "high"), "opens": ("room", "from")}   # a door's optional details (AP30), the default first
CARRIED = "carried"           # `apartments[].start` of a design carried across a walls edit (`save_carried`)
EDIT_TOOL_S = 10.0            # the time limit of one project tool on a draft (its process start included)
_LOCK = threading.RLock()
_PAGE_SEQ: dict = {}          # worker key -> the page's seq of the newest check sent


class EditError(ValueError):
    pass


def _pj():
    return J._pj()


def _br():
    return J._brief()


def _tl():
    from stc.floorplan import tools as TL
    return TL


def _z():
    from stc.floorplan import zones as Z
    return Z


def _df():
    from stc.floorplan import designfiles as DF
    return DF


# ----------------------------------------------------------------------------------------------- where and what --

def draft_path(p, sid: str, apt: str) -> Path:
    _pj().apartment_dir(p, sid, apt)          # checks both ids
    return _pj().subdivision_dir(p, sid) / "drafts" / f"{apt}.json"


def cache_dir(p, sid: str, apt: str) -> Path:
    _pj().apartment_dir(p, sid, apt)
    return Path(p) / "cache" / "edits" / sid / apt


def worker_key(p, sid: str, apt: str) -> tuple:
    return ("edit", str(Path(p).resolve()), sid, apt)


def _sid(p, body: dict) -> str:
    sid = body.get("subdivision") or _pj().current(p)
    if not sid:
        raise EditError("the project has no subdivision yet")
    return sid


def _apartment_brief(p, sid: str, apt) -> dict:
    if not isinstance(apt, str) or not apt:
        raise EditError("give the apartment to edit")
    if not any(a.get("id") == apt for a in _pj().apartments(p, sid)):
        raise EditError(f"subdivision {sid} has no apartment {apt}")
    return _pj().apartment_brief(p, sid, apt)


def source(p, sid: str, apt: str, frm) -> dict | None:
    """The design an edit starts from (None: an apartment without a design, started as one room). Refused when it is not
    a design of this apartment that fits its current outline (AP20: its cells would not match): adapt it through a job."""
    if frm in (None, "", "new"):
        return None
    jid, a, _k = J.parse_proposal(frm)
    if a != apt:
        raise EditError(f"{frm} is a design of {a}, not of {apt}")
    f = DS.fit_of(p, frm, sid, apt)
    if f["why"] or f["fits"] is False:
        raise EditError(f"{frm} cannot be edited by hand: {f['why'] or 'it does not fit the outline'}; adapt it through a job")
    plan = Q.load(J.plan_path(p, frm))
    if not isinstance(plan, dict) or _tl().polygon_form(plan):
        raise EditError(f"{frm} is not drawn in cells, so it cannot be edited by hand; adapt it through a job")
    job = J.load_job(p, jid)
    return {"design": frm, "job": jid, "variant": f"{jid}-{_k}", "kind": job.get("kind"), "title": job.get("title"),
            "plan": plan, "concept": plan.get("concept"), "concept_codes": WD.codes_of(WD.concept(plan.get("concept"))), "zones": _z().find(J.job_dir(p, jid) / "agent")}


def zones_path(src: dict | None) -> Path:
    """The zone list of an edit's check: the one of the source design's job, else the master copy (STEP2.md section 2)."""
    return Path(src["zones"]) if src and src.get("zones") else _z().master_path()


def zones_view(zl: dict) -> list[dict]:
    return [{"title": t["name"], "outdoor": t.get("outdoor")} for t in _z().in_force(zl)]


def brief_view(brief: dict) -> dict:
    """What the page needs of the apartment's brief to draw and edit a plan; `panel_m` the panel of the walls (the tools'
    `stc.plan2.PANEL_M`, AP49: the editor's room areas are the floor inside them, as in the server's drawing)."""
    from stc import plan2 as P
    return {"id": brief.get("id"), "grid_m": float(brief.get("grid_m") or 0.625), "rows": list((brief.get("outline") or {}).get("rows") or []),
            "edges": brief.get("edges") or [], "entrance_wall": brief.get("entrance_wall") or [], "entrance": brief.get("entrance") or None,
            "default_entrance": brief.get("default_entrance") or None,
            "canonical_frame": ((brief.get("extra") or {}).get("canonical_frame") or {}).get("value"),
            "apartment_type": brief.get("apartment_type"), "panel_m": P.PANEL_M}


# ------------------------------------------------------------------------------------------------- the plans --

def _inside(rows: list[str], x: int, y: int) -> bool:
    H = len(rows)
    return 0 <= y < H and 0 <= x < len(rows[H - 1 - y]) and rows[H - 1 - y][x] != "#"


def side_cells(at) -> tuple[tuple[int, int], tuple[int, int]] | None:
    """The two cells beside a cell side written by its midpoint (protocol 3.1), or None for a point that is no side."""
    try:
        ax, ay = float(at[0]), float(at[1])
    except (TypeError, ValueError, IndexError):
        return None
    if ax.is_integer() and not ay.is_integer() and (ay - 0.5).is_integer():
        y = int(ay - 0.5)
        return (int(ax) - 1, y), (int(ax), y)
    if ay.is_integer() and not ax.is_integer() and (ax - 0.5).is_integer():
        x = int(ax - 0.5)
        return (x, int(ay) - 1), (x, int(ay))
    return None


def _wall_sides(st: dict) -> list[list[float]]:
    """The cell sides of one wall stretch `{side, line, from, to}`, in order along it."""
    line, a, b = st.get("line"), st.get("from"), st.get("to")
    if not all(isinstance(v, (int, float)) for v in (line, a, b)):
        return []
    a, b = int(round(min(a, b))), int(round(max(a, b)))
    if st.get("side") in ("N", "S"):
        return [[k + 0.5, float(line)] for k in range(a, b)]
    return [[float(line), k + 0.5] for k in range(a, b)]


def entrance_sides(brief: dict) -> list[list[float]]:
    """Where a plan started from nothing is entered: the brief's fixed entrance, else its default entrance (the building's
    own door), else the two middle sides of its first entrance wall stretch."""
    for key in ("entrance", "default_entrance"):
        v = brief.get(key)
        if isinstance(v, list) and v and all(side_cells(s) for s in v):
            return [[float(s[0]), float(s[1])] for s in v]
    for st in brief.get("entrance_wall") or []:
        sides = _wall_sides(st) if isinstance(st, dict) else []
        if len(sides) >= 2:
            k = (len(sides) - 2) // 2
            return sides[k:k + 2]
    return []


def start_plan(brief: dict) -> dict:
    """An apartment without a design starts as one room (`Living room`, `Studio` for a 1-room type), entered at the
    brief's entrance (`entrance_sides`)."""
    rows = list((brief.get("outline") or {}).get("rows") or [])
    t = "Studio" if brief.get("apartment_type") == "1r" else "Living room"
    ch = MNEMONIC[t]
    grid = ["".join("#" if c == "#" else ch for c in r) for r in rows]
    doors = []
    for s in entrance_sides(brief):
        cs = side_cells(s)
        if cs and any(_inside(rows, *c) for c in cs):
            doors.append({"room": ch, "from": "entrance", "at": s})
    return {"shape_id": brief.get("id"), "variant": "draft", "concept": "", "legend": {ch: t}, "grid": grid, "doors": doors}


def plain_door(d):
    """A door entry without its optional details (`hinge`, `opens`; AP30), as the check and the archive read it."""
    return {k: v for k, v in d.items() if k not in DOOR_DETAILS} if isinstance(d, dict) else d


def _list_key(entries) -> list:
    """The entries of `open` or `walls` in one order (by their side's midpoint, then as written), `rooms` sorted."""
    out = []
    for e in entries or []:
        if isinstance(e, dict):
            e = dict(e, rooms=sorted(e["rooms"])) if isinstance(e.get("rooms"), list) and all(isinstance(r, str) for r in e["rooms"]) else e
        out.append(e)
    return sorted(out, key=lambda e: json.dumps(e, sort_keys=True, ensure_ascii=False))


def plan_key(plan: dict) -> str:
    """The plan's content (cells, legend, doors; for a plan of drawing format 2 also its room lines `open` and its
    free-standing walls `walls`, in one order) as one key: two plans with the same key are the same drawing (a door's
    optional details, which no check reads, left out). A plan without the lists keeps the key it had before format 2."""
    core = {"grid": plan.get("grid"), "legend": plan.get("legend"), "doors": [plain_door(d) for d in plan.get("doors") or []]}
    for k in ("open", "walls"):
        if plan.get(k):
            core[k] = _list_key(plan[k])
    return hashlib.sha256(json.dumps(core, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")).hexdigest()[:24]


def inputs_key(brief: dict, files_text: dict, zones_text: str) -> str:
    """The inputs of a check (the apartment's brief, the four files, the zone list) as one key."""
    s = json.dumps({"brief": brief, "files": files_text, "zones": zones_text}, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(s.encode("utf-8")).hexdigest()[:24]


def _number(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _piece_problem(pc) -> tuple | None:
    """Why one piece of the architect's furniture is malformed (the end of a sentence, and the end of its code), or None."""
    lines = pc.get("lines") if isinstance(pc, dict) else None
    if not isinstance(lines, list) or not lines:
        return "has no lines", "no_lines"
    for ln in lines:
        pts = ln.get("points") if isinstance(ln, dict) else None
        if not isinstance(pts, list) or len(pts) < 2:
            return "has a line of fewer than two points", "short_line"
        if not all(isinstance(q, (list, tuple)) and len(q) == 2 and all(_number(v) for v in q) for q in pts):
            return "has a point that is not two numbers", "bad_point"
    return None


def furniture_problems(fu, legend: dict) -> list[str]:
    """Why the optional `furniture` part of a plan (the architect's placement per room, EDITOR.md 1.5) is malformed; [] when
    it is absent (or null) or well formed: the format `stc-plan-furniture@1`, `rooms` an object, each key a room
    character of the legend, each value a list of pieces, each piece with at least one line of at least two points,
    each point two numbers (the first problem of each piece only), and at most 200 pieces in all. Where a piece stands
    is not judged (a piece crossing a wall is flagged on the page, never refused)."""
    if fu is None:
        return []
    if not isinstance(fu, dict) or fu.get("format") != FURNITURE_FORMAT:
        return [T.coded(f"the furniture is not in the form {FURNITURE_FORMAT}", "plan.problem.furniture.form", format=FURNITURE_FORMAT)]
    rooms = fu.get("rooms")
    if not isinstance(rooms, dict):
        return [T.coded("the furniture has no rooms (an object by room character)", "plan.problem.furniture.no_rooms")]
    probs, n = [], 0
    for ch, pcs in rooms.items():
        if ch not in legend:
            probs.append(T.coded(f"the furniture names the room {ch!r}, which the legend lacks", "plan.problem.furniture.unknown_room", room=repr(ch)))
        elif not isinstance(pcs, list):
            probs.append(T.coded(f"the furniture of room {ch!r} is not a list of pieces", "plan.problem.furniture.not_a_list", room=repr(ch)))
        else:
            n += len(pcs)
            for k, pc in enumerate(pcs):
                why = _piece_problem(pc)
                if why:
                    probs.append(T.coded(f"piece {k + 1} of the furniture of room {ch!r} {why[0]}", "plan.problem.furniture.piece." + why[1],
                                         k=k + 1, room=repr(ch)))
    if n > MAX_PIECES:
        probs.append(T.coded(f"the furniture has {n} pieces, more than {MAX_PIECES}", "plan.problem.furniture.too_many", n=n, max=MAX_PIECES))
    return probs


def door_detail_problems(d: dict, k: int) -> list[str]:
    """Why the optional details of door entry `k` + 1 (AP30) are malformed; [] when each is absent (or null) or one of
    its two values: `hinge` "low" or "high", `opens` "room" or "from"."""
    out = []
    h, o = d.get("hinge"), d.get("opens")
    if h is not None and not (isinstance(h, str) and h in DOOR_DETAILS["hinge"]):
        out.append(T.coded(f'door {k + 1} has the hinge {h!r}: "low" or "high"', "plan.problem.door_hinge", k=k + 1, hinge=repr(h)))
    if o is not None and not (isinstance(o, str) and o in DOOR_DETAILS["opens"]):
        out.append(T.coded(f'door {k + 1} opens to {o!r}: "room" or "from"', "plan.problem.door_opens", k=k + 1, opens=repr(o)))
    return out


def malformed(brief: dict, plan, zl: dict | None = None) -> list[str]:
    """Why `plan` is not a plan of this apartment at all (refused at a save; a plan that only misses the criteria is
    saved): the form of protocol 4, the grid of the outline's size with `#` exactly where the brief has it, every cell
    of the apartment in a room of the legend, each legend entry one character naming one of the nine room types or a
    ticked zone type, doors naming rooms of the legend with their optional details well formed (`door_detail_problems`),
    at least one room, and the optional `furniture` part well formed (`furniture_problems`, checked last). A plan of
    drawing format 2 (`open`, `walls`; docs/open_walls.md 1.3, P3) also has every room line between the two rooms it
    names, every free-standing wall inside the one room it names and no side listed twice (`tools.list_problems`, the
    words of `stc.plan2.malformed`, the first app check `parse` 2), after the problems of the cells and doors."""
    TL = _tl()
    probs = [WD.plan_problem(x) for x in TL.plan_problems(plan)]      # (stc's words, named by their pattern: merge 3)
    if probs:
        return probs
    if TL.polygon_form(plan):
        return [T.coded("the plan is in the polygon form; an edit is drawn in cells", "plan.problem.polygon")]
    rows = list((brief.get("outline") or {}).get("rows") or [])
    grid, legend = plan["grid"], plan["legend"]
    zone_names = {t["name"].casefold() for t in _z().in_force(zl or {})}
    for ch, t in legend.items():
        if not isinstance(ch, str) or len(ch) != 1 or ch in "#. ":
            probs.append(T.coded(f"the legend key {ch!r} is not one character for a room", "plan.problem.legend_key", key=repr(ch)))
        elif not isinstance(t, str) or (t not in TYPES9 and t.casefold() not in zone_names):
            probs.append(T.coded(f"the room {ch!r} has the unknown type {t!r}", "plan.problem.unknown_type", room=repr(ch), type=repr(t)))
    if len(grid) != len(rows) or any(len(g) != len(r) for g, r in zip(grid, rows)):
        probs.append(T.coded(f"the grid is not the outline's size ({len(rows)} rows of {len(rows[0]) if rows else 0} cells)",
                             "plan.problem.grid_size", rows=len(rows), cells=len(rows[0]) if rows else 0))
        return probs
    changed, unknown, empty = 0, set(), 0
    for g, r in zip(grid, rows):
        for gc, rc in zip(g, r):
            if (rc == "#") != (gc == "#"):
                changed += 1
            elif gc == ".":
                empty += 1
            elif gc != "#" and gc not in legend:
                unknown.add(gc)
    if changed:
        probs.append(T.coded(f"{changed} cell(s) changed against the outline (a # added or removed)", "plan.problem.outline_changed", n=changed))
    if empty:
        probs.append(T.coded(f"{empty} cell(s) of the apartment belong to no room", "plan.problem.empty_cells", n=empty))
    if unknown:
        probs.append(T.coded(f"unknown character(s) {', '.join(sorted(unknown))} in the grid (not in the legend)", "plan.problem.unknown_chars",
                             chars=", ".join(sorted(unknown))))
    present = {c for g in grid for c in g if c not in "#."}
    if not present:
        probs.append(T.coded("the plan has no room", "plan.problem.no_room"))
    for k, d in enumerate(plan.get("doors") or []):
        if d["room"] not in legend or (d["from"] != "entrance" and d["from"] not in legend):
            probs.append(T.coded(f"door {k + 1} names a room the legend lacks", "plan.problem.door_room", k=k + 1))
        elif side_cells(d["at"]) is None:
            probs.append(T.coded(f"door {k + 1} is not on a cell side ({d['at']})", "plan.problem.door_side", k=k + 1, at=str(d["at"])))
        probs.extend(door_detail_problems(d, k))
    if not probs:
        probs.extend(TL.list_problems(brief, plan, zl or {}))
    probs.extend(furniture_problems(plan.get("furniture"), legend))
    return probs


def _cells(plan: dict) -> dict:
    out: dict = {}
    grid = plan.get("grid") or []
    H = len(grid)
    for k, row in enumerate(grid):
        for x, ch in enumerate(row):
            if ch not in "#.":
                out.setdefault(ch, set()).add((x, H - 1 - k))
    return out


def _door_groups(plan: dict) -> set:
    """The interior doors, each the set of its consecutive sides on one grid line with its two rooms (order free)."""
    lines: dict = {}
    for d in plan.get("doors") or []:
        at = d.get("at") if isinstance(d, dict) else None
        if not isinstance(at, (list, tuple)) or len(at) != 2 or d.get("from") in ("entrance", "?entrance"):
            continue
        ax, ay = float(at[0]), float(at[1])
        vertical = ax.is_integer()
        key = (tuple(sorted((str(d.get("room")), str(d.get("from"))))), vertical, ax if vertical else ay)
        lines.setdefault(key, []).append(ay if vertical else ax)
    out = set()
    for (pair, vertical, line), pos in lines.items():
        run: list = []
        for v in sorted(pos) + [None]:
            if run and (v is None or abs(v - run[-1] - 1) > 1e-9):
                out.add((pair, frozenset((line, q) if vertical else (q, line) for q in run)))
                run = []
            if v is not None:
                run.append(v)
    return out


def _swings(plan: dict) -> dict:
    """{(rooms, sides): (hinge, opens)} of every door: its consecutive sides on one grid line, `rooms` its (room, from)
    or ("entrance",), and the details of its entry at the low end as written (AP30; None where absent: since AP60 a door
    without details is drawn in its automatic direction, so setting one by hand or back to automatic is a change)."""
    lines: dict = {}
    for d in plan.get("doors") or []:
        at = d.get("at") if isinstance(d, dict) else None
        if not isinstance(at, (list, tuple)) or len(at) != 2:
            continue
        ax, ay = float(at[0]), float(at[1])
        vertical = ax.is_integer()
        rooms = ("entrance",) if d.get("from") in ("entrance", "?entrance") else (str(d.get("room")), str(d.get("from")))
        lines.setdefault((rooms, vertical, ax if vertical else ay), []).append((ay if vertical else ax, d))
    out = {}
    for (rooms, vertical, line), items in lines.items():
        items.sort(key=lambda t: t[0])
        run: list = []
        for it in items + [None]:
            if run and (it is None or abs(it[0] - run[-1][0] - 1) > 1e-9):
                first = run[0][1]
                sides = frozenset((line, q) if vertical else (q, line) for q, _ in run)
                out[(rooms, sides)] = (first.get("hinge"), first.get("opens"))
                run = []
            if it is not None:
                run.append(it)
    return out


def _swing_words(base: dict, plan: dict) -> list[str]:
    """"the swing of a door changed", "the swing of the entrance changed": doors in the same place in both plans whose
    hinge or opening side the architect turned (AP30)."""
    sb, sp = _swings(base), _swings(plan)
    turned = [k for k in sp if k in sb and sp[k] != sb[k]]
    n = sum(1 for k in turned if k[0] != ("entrance",))
    out = [f"the swing of {'a door' if n == 1 else f'{n} doors'} changed"] if n else []
    if any(k[0] == ("entrance",) for k in turned):
        out.append("the swing of the entrance changed")
    return out


def _entrance(plan: dict) -> frozenset:
    return frozenset(tuple(d.get("at") or ()) for d in plan.get("doors") or [] if isinstance(d, dict) and d.get("from") in ("entrance", "?entrance"))


def _named(legend: dict, cells: dict) -> dict:
    """{char: name} as the drawing names rooms ("Bedroom 2" where a type repeats)."""
    count: dict = {}
    for ch in cells:
        count[legend.get(ch, "?")] = count.get(legend.get(ch, "?"), 0) + 1
    seen: dict = {}
    out = {}
    for ch in sorted(cells, key=lambda c: (list(legend).index(c) if c in legend else 99, c)):
        t = legend.get(ch, "?")
        seen[t] = seen.get(t, 0) + 1
        out[ch] = f"{t} {seen[t]}" if count[t] > 1 else t
    return out


def _furniture_rooms(plan) -> dict:
    fu = plan.get("furniture") if isinstance(plan, dict) else None
    rooms = fu.get("rooms") if isinstance(fu, dict) else None
    return rooms if isinstance(rooms, dict) else {}


def _furniture_words(base: dict | None, plan: dict, names: dict) -> list[str]:
    """"furniture placed in the bedroom" (rooms whose pieces the architect placed or changed), "the program's furniture again
    in the kitchen" (rooms they gave back), in the order of the plan's legend."""
    fb, fp = _furniture_rooms(base), _furniture_rooms(plan)
    order = list((plan.get("legend") or {})) + list(((base or {}).get("legend") or {}))
    rank = lambda ch: (order.index(ch) if ch in order else len(order), ch)   # noqa: E731

    def where(chs):
        ws = [f"the {str(names.get(ch) or ch).lower()}" for ch in sorted(chs, key=rank)]
        return ws[0] if len(ws) == 1 else ", ".join(ws[:-1]) + " and " + ws[-1]
    placed = [ch for ch in fp if fb.get(ch) != fp[ch]]
    back = [ch for ch in fb if ch not in fp]
    return ([f"furniture placed in {where(placed)}"] if placed else []) + \
        ([f"the program's furniture again in {where(back)}"] if back else [])


def _lists_of(plan) -> tuple[dict, dict]:
    """({(a, b): room-line sides between rooms a and b}, {room: free-standing wall sides in it}) of a plan read through
    the lift (`stc.plan2.lift`: an Open kitchen's side to its living room or studio is a room line), so an older plan's
    open kitchen is no new opening; ({}, {}) for a plan the model cannot read."""
    from stc import plan2 as P
    try:
        m = P.read(P.lift(plan))
    except (ValueError, KeyError, TypeError, AttributeError):
        return {}, {}
    pairs: dict = {}
    free: dict = {}
    for s in m.open:
        la, lb = (m.at(c) for c in P.cells_of(s))
        if P.OUT not in (la, lb) and la != lb:
            k = tuple(sorted((la, lb)))
            pairs[k] = pairs.get(k, 0) + 1
    for s in m.walls:
        la, lb = (m.at(c) for c in P.cells_of(s))
        if la == lb and la != P.OUT:
            free[la] = free.get(la, 0) + 1
    return pairs, free


def _list_words(base: dict, plan: dict, names: dict) -> list[str]:
    """"the wall between the kitchen and the living room opened", "the opening between the hall and the living room
    wider", "the opening between ... closed", "a free-standing wall in the living room", "the free-standing wall in the
    bedroom removed" (drawing format 2, P3), by the rooms' letters as the rest of the summary."""
    pb, fb = _lists_of(base)
    pp, fp = _lists_of(plan)
    nm = lambda ch: str(names.get(ch) or ch).lower()   # noqa: E731
    out = []
    for k in sorted(set(pb) | set(pp)):
        a, b = nm(k[0]), nm(k[1])
        if k not in pb:
            out.append(f"the wall between the {a} and the {b} opened")
        elif k not in pp:
            out.append(f"the opening between the {a} and the {b} closed")
        elif pp[k] != pb[k]:
            out.append(f"the opening between the {a} and the {b} {'wider' if pp[k] > pb[k] else 'narrower'}")
    for ch in sorted(set(fb) | set(fp)):
        if ch not in fb:
            out.append(f"a free-standing wall in the {nm(ch)}")
        elif ch not in fp:
            out.append(f"the free-standing wall in the {nm(ch)} removed")
        elif fp[ch] != fb[ch]:
            out.append(f"the free-standing wall in the {nm(ch)} changed")
    return out


def summary_of(base: dict | None, plan: dict, steps: int, variant: str | None) -> str:
    """The edit in a sentence, from the plan it started from and the plan saved: "From J7-A: living room larger, a door
    moved, the wall between the kitchen and the living room opened, furniture placed in the bedroom; 9 steps."."""
    head = f"From {variant}" if variant else "From one room"
    if not base:
        fw = _furniture_words(None, plan, _named(plan.get("legend") or {}, _cells(plan)))
        return f"{head}{': ' + ', '.join(fw) if fw else ''}; {steps} step{'s' if steps != 1 else ''}."
    cb, cp = _cells(base), _cells(plan)
    lb, lp = base.get("legend") or {}, plan.get("legend") or {}
    nb, np_ = _named(lb, cb), _named(lp, cp)
    bits = []
    order = list(dict.fromkeys([c for c in lp if c in cp] + [c for c in lb if c in cb] + sorted(set(cb) | set(cp))))
    for ch in order:   # in the order of the legend
        if ch in cb and ch in cp:
            if lb.get(ch) != lp.get(ch):
                bits.append(f"{nb[ch].lower()} made a {str(lp.get(ch)).lower()}")
            elif len(cp[ch]) > len(cb[ch]):
                bits.append(f"{np_[ch].lower()} larger")
            elif len(cp[ch]) < len(cb[ch]):
                bits.append(f"{np_[ch].lower()} smaller")
        elif ch in cp:
            bits.append(f"a new {str(lp.get(ch)).lower()}")
        else:
            bits.append(f"{nb[ch].lower()} taken out")
    gb, gp = _door_groups(base), _door_groups(plan)
    added, removed = len(gp - gb), len(gb - gp)
    moved = min(added, removed)
    added, removed = added - moved, removed - moved
    for n, word in ((moved, "moved"), (added, "added"), (removed, "removed")):
        if n:
            bits.append(f"{'a door' if n == 1 else f'{n} doors'} {word}")
    bits += _list_words(base, plan, dict(nb, **np_))
    if _entrance(base) != _entrance(plan):
        bits.append("the entrance moved")
    bits += _swing_words(base, plan)
    bits += _furniture_words(base, plan, dict(nb, **np_))
    what = ", ".join(bits) if bits else "nothing changed"
    return f"{head}: {what}; {steps} step{'s' if steps != 1 else ''}."


def _clean_ops(ops) -> list:
    if ops is None:
        return []
    if not isinstance(ops, list):
        raise EditError("ops must be a list of the edit's steps")
    if len(ops) > MAX_OPS:
        raise EditError(f"at most {MAX_OPS} steps per edit")
    if not all(isinstance(o, dict) for o in ops):
        raise EditError("each step must be an object")
    return ops


def _check_body(plan, ops) -> None:
    if not isinstance(plan, dict):
        raise EditError("give the plan (grid, legend, doors)")
    if len(json.dumps({"plan": plan, "ops": ops}, ensure_ascii=False)) > MAX_BODY:
        raise EditError("the plan and its steps are too large")


def _clean_editor(editor) -> str | None:
    """The editor that made the steps (`stc-plan-editor@1`), kept with them; None for the old paint editor."""
    if editor is None:
        return None
    if not isinstance(editor, str) or not editor.strip() or len(editor) > 64:
        raise EditError("editor names the editor that made the steps, such as stc-plan-editor@1")
    return editor


# ------------------------------------------------------------------------------------------------- the draft --

def read_draft(p, sid: str, apt: str) -> dict | None:
    d = Q.load(draft_path(p, sid, apt))
    return d if isinstance(d, dict) and isinstance(d.get("plan"), dict) else None


def open_edit(p, sid: str, apt: str, frm=None) -> dict:
    """What the Edit tool needs to edit `apt` from design `frm` (None: the apartment has no design yet): the plan to start
    from, the draft when it was started from the same design (resumed with its steps; its `editor` null when the old
    paint editor made them), the brief's geometry, the nine room types and the ticked zone types (DP24)."""
    p = Path(p)
    brief = _apartment_brief(p, sid, apt)
    src = source(p, sid, apt, frm)
    zl = _z().load(zones_path(src))
    plan = dict(src["plan"]) if src else start_plan(brief)
    dr = read_draft(p, sid, apt)
    if dr and (dr.get("from") or None) != (src["design"] if src else None):
        dr = None
    if dr is not None:
        dr = dict(dr, editor=dr.get("editor"))
    return {"subdivision": sid, "apartment": apt, "from": src["design"] if src else None,
            "source": {k: src[k] for k in ("design", "job", "variant", "kind", "title", "concept")} if src else None,
            "plan": plan, "draft": dr, "brief": brief_view(brief), "room_types": list(TYPES9), "zones": zones_view(zl)}


def _write_draft(p, sid: str, apt: str, frm, plan: dict, ops: list, base=None, at=None, editor=None) -> dict:
    f = draft_path(p, sid, apt)
    old = read_draft(p, sid, apt)
    same = old is not None and (old.get("from") or None) == (frm or None)
    t = J.now()
    started = (old or {}).get("started") if same else None
    if not started:
        started = next((o.get("t") for o in ops if isinstance(o.get("t"), str)), None) or t
    doc = {"format": DRAFT_FORMAT, "from": frm or None, "base": base if isinstance(base, dict) else (old or {}).get("base") if same else None,
           "plan": plan, "ops": ops, "at": at if isinstance(at, int) else len(ops), "editor": editor, "started": started, "updated": t}
    Q.dump(f, doc)
    return doc


def discard(p, sid: str, apt: str) -> dict:
    f = draft_path(p, sid, apt)
    had = f.is_file()
    f.unlink(missing_ok=True)
    return {"apartment": apt, "discarded": had}


# ------------------------------------------------------------------------------------------ the check (worker) --

def _inputs(p, sid: str, apt: str, frm) -> dict:
    """The inputs of a check now: the apartment's brief, the project's four files (parsed, with the approved project
    checks on their lines, and as text), the zone list."""
    from . import criteria_checks as CC
    DF = _df()
    brief = _apartment_brief(p, sid, apt)
    src = source(p, sid, apt, frm) if frm else None
    zp = zones_path(src)
    zt = zp.read_bytes().decode("utf-8", errors="replace") if zp.is_file() else ""
    ft = _br().snapshot(p)
    return {"brief": brief, "src": src, "zones_path": zp, "zones_text": zt, "zones": _z().parse(zt, _z().label(zp)) if zt else _z().load(zp),
            "files_text": ft, "files": CC.annotate(p, DF.load(_br().brief_dir(p))), "key": inputs_key(brief, ft, zt)}


def program_furniture(r: dict, plan: dict, brief: dict) -> dict:
    """The furniture program's pieces of a measured plan (`furniture.of_run` on the `run_measure` result `r`), in the
    plan's metres, each with `char`, the room character under the centre of its box (`furniture.room_of`): {pieces,
    why} (why the program placed nothing, or None)."""
    from stc.floorplan import furniture as FU
    try:
        pcs, why = FU.of_run(r)
    except Exception as e:   # noqa: BLE001  (the check stands without the furniture)
        return {"pieces": [], "why": f"the furniture could not be read: {type(e).__name__}: {e}"}
    G = float(brief.get("grid_m") or 0.625)
    return {"pieces": [dict(pc, char=FU.room_of(pc, plan, G)) for pc in pcs or []], "why": why}


def measure(brief: dict, plan: dict, files: dict, zl: dict, png: Path | None = None, title: str | None = None,
            furniture: bool = False) -> dict:
    """The plan measured and checked as the runner does it for an agent's plan (`runner.measure`): its values, its
    measures labelled with the files, its check, its picture into `png`, and with `furniture` the program's furniture of
    the same run (`program_furniture`). The architect's own `furniture` part of the plan is read by none of them. The plan is
    judged under `files` throughout (the design rules of their ticked lines, `tools.effective_ruleset`), so its values
    hold the same verdict as its check; the check carries the studio's own verdict (`verdict.check`)."""
    from stc.floorplan import hallway as HW
    from . import verdict as VD
    TL = _tl()
    rf, zi = VD.in_force(files, zl)
    r = TL.run_measure(brief, plan, zi, files=rf)
    comp = TL.compute_measures(brief, plan, r)
    vals = HW.read(TL.measure_values(brief, plan, zi, run=r, comp=comp, files=rf), plan)
    out = {"values": vals, "measures": TL.measure_lines(vals, files), "check": VD.check(brief, plan, files, zl, r, comp),
           "picture": None}
    if furniture:
        out["furniture"] = program_furniture(r, plan, brief)
        out["detail"] = check_detail(r, out["check"])
    if png is not None:
        try:
            png.parent.mkdir(parents=True, exist_ok=True)
            tmp = png.with_name(png.name + f".{os.getpid()}.tmp.png")
            TL.picture(brief, plan, tmp, run=r, title=title)
            os.replace(tmp, png)
            out["picture"] = png.name
        except Exception as e:   # noqa: BLE001  (the plan is saved without a picture)
            out["picture_error"] = f"{type(e).__name__}: {e}"
    return out


def _title(x: dict) -> str:
    from stc.floorplan import drawing as SD
    return SD._plain_name(x.get("text") or "") or str(x.get("id"))


def _letters(r: dict) -> dict:
    """{checker's letter: plan's letter} of a measured plan (`run_measure` result `r`): the checker names the rooms by the
    archive's canonical letters (a, b, c in the canonical frame), the page by the plan's own; matched cell by cell
    (`archive.letters.letters_of`, the plan brought into the canonical frame by the symmetry it was stored in, the room
    types equal). {} when they cannot be matched."""
    meas = r.get("meas") or {}
    rec = meas.get("drawing") or {}
    if not rec.get("layout") or meas.get("sym") is None:
        return {}
    from stc.archive import letters as LT
    try:
        mp = LT.letters_of(rec["layout"], r["plan_used"], meas["sym"], rec["W"], rec["H"])
    except Exception:   # noqa: BLE001  (the check stands without the room names)
        return {}
    return mp or {}


MAX_ITEMS = 12      # failing items of one rule passed to the page (as `designer.check.rule_messages` prints them)
_QUOTED = re.compile(r"'([^'\s])'")
_MAXAREA = re.compile(r"(\S) (.+?) ([\d.]+) m2 > ([\d.]+) m2")


def check_detail(r: dict, chk: dict) -> dict:
    """The check's own details for the edit card (H091), every room named by the plan's letter (`_letters`):
    `failures`, one per failing item of a checker rule, {rule, title (the rule's), room, room_type, from (a door's other
    room), kind, value, param, missing, extra, failed (the failed conditions), text (the check's line for it, as
    `designer.check.rule_messages` prints it, without "FAIL")}, and per room over its maximum area one of rule
    `MAXAREA` (the check's line `max-room-area`); `furnisher`, the Furnisher's {score, complete, rooms: {letter: {score,
    complete, missing_steps}}} (null when it gave none). Nothing is judged here: values as the check gave them."""
    res, meas = r.get("result"), r.get("meas") or {}
    m = meas.get("m")
    lt = _letters(r)
    name = lambda ch: lt.get(ch, ch) if isinstance(ch, str) and lt else (ch if isinstance(ch, str) else None)   # noqa: E731
    mapped = lambda s: _QUOTED.sub(lambda mo: f"'{lt.get(mo.group(1), mo.group(1))}'", s) if lt else s   # noqa: E731
    out = {"failures": [], "furnisher": None}
    if res and m:
        from stc.designer import check as CK
        rs = r.get("ruleset") or {}
        titles = {(x.get("rule"), x.get("version")): x.get("title") for x in rs.get("rules") or []}
        doors = m.get("doors") or []
        for rid, x in (res.get("rules") or {}).items():
            if x.get("status") != "fail":
                continue
            for it in (x.get("items") or [{}])[:MAX_ITEMS]:
                lines = CK.rule_messages(rs, {"rules": {rid: {"status": "fail", "items": [it]}}}, m)
                door = doors[it["door"]] if isinstance(it.get("door"), int) and it["door"] < len(doors) else None
                room = it.get("room") if "room" in it else (door or {}).get("room")
                out["failures"].append({
                    "rule": rid, "title": titles.get((rid, it.get("version"))) or next((t for (k, _v), t in titles.items() if k == rid), None),
                    "room": name(room), "room_type": it.get("type"), "from": name((door or {}).get("from")) if door else None,
                    "kind": it.get("kind"), "value": it.get("value"), "param": it.get("param"), "missing": it.get("missing"),
                    "extra": it.get("extra"), "failed": [f for f in it.get("failed") or [] if isinstance(f, str)],
                    "text": "; ".join(mapped(s[5:] if s.startswith("FAIL ") else s) for s in lines) or None})
    for ln in chk.get("lines") or []:
        if ln.get("id") == "max-room-area" and ln.get("verdict") == "not met":
            for mo in _MAXAREA.finditer(ln.get("why") or ""):
                out["failures"].append({"rule": "MAXAREA", "title": None, "room": name(mo.group(1)), "room_type": mo.group(2), "from": None,
                                        "kind": None, "value": float(mo.group(3)), "param": float(mo.group(4)), "missing": None, "extra": None,
                                        "failed": [], "text": f"room '{name(mo.group(1))}' ({mo.group(2)}) {mo.group(3)} m2 > {mo.group(4)} m2"})
    fu = chk.get("furniture")
    if fu:
        out["furnisher"] = {"score": fu.get("score"), "complete": fu.get("every_room_complete"),
                            "rooms": {name(ch): x for ch, x in (fu.get("rooms") or {}).items()}}
    return out


def check_summary(chk: dict, files: dict, detail: dict | None = None, plan: dict | None = None) -> dict:
    """The check in the bar's words: {valid, target_met, words, failed: [{id, title, why, rules}], judge: [titles]};
    `rules` the checker's rules a failed line reads (`floorplan.tools.CRITERIA_RULES`). With `detail` (`check_detail`)
    also its `failures` and `furnisher`, the problems the edit card names (H091). The verdict is the studio's
    (`verdict.of`): every line the judge fails is in `failed`, a zone that misses its row and a line of the studio's own
    checks too (each with `room` and `parts`, its reasons one by one), and `target_met` holds only without one."""
    from . import verdict as VD
    DF = _df()
    crit = getattr(_tl(), "CRITERIA_RULES", {})
    titles = {DF.label(x): _title(x) for f in ("criteria", "goals") for x in files.get(f) or []}
    lines = chk.get("lines") or []
    valid, target, missed = VD.of(chk)
    failed = []
    for f in missed:
        row = {"id": f["id"], "title": f.get("title") or titles.get(f["id"], f["id"]), "why": f.get("why"),
               "rules": list((crit.get(f["id"]) or ([],))[0]) if f.get("kind") == "line" else []}
        if f.get("kind") != "line":
            row.update(kind=f["kind"], room=f.get("room"), parts=list(f.get("parts") or []), no_verdict=bool(f.get("no_verdict")))
        failed.append(row)
    judge = [titles.get(ln["id"], ln["id"]) for ln in lines if not ln.get("covered") and ln.get("verdict") is None]
    out = {"valid": valid, "target_met": target, "words": J.check_words(valid, target),
           "failed": failed, "judge": judge}
    if detail is not None:
        out.update(failures=detail.get("failures") or [], furnisher=detail.get("furnisher"))
    return check_codes(out, [ln["id"] for ln in lines if not ln.get("covered") and ln.get("verdict") is None], plan)


def check_codes(out: dict, judge_ids: list, plan: dict | None = None) -> dict:
    """The check's summary with the codes of its sentences beside them (the German version, merge 2; `texts`):
    `words_code`; per failed line `title_code` (the line's name by its id) and `why_code` (the checker's own words,
    named by `stc.text.checkwords`); `judge_codes`, one per title of `judge`; `verdict_code`, the edit card's verdict
    line ("Not valid: 2 lines not met"); and with the `plan` (for the rooms' names) `problems`, the card's problem
    lines of `stc.text.reasons.problem_codes`, [{text, room, title, line, code, params}], most specific first. Nothing
    the summary had is changed, but for a failed line's `why` that says what the brief lacks: its parts stand by their
    English names (`checkwords.shown`)."""
    from stc.text import checkwords as CW
    from stc.text import reasons as RS
    T.beside(out, "words")
    for f in out["failed"]:
        f["title_code"] = T.message_of(T.matched_line(f["title"], f["id"]))
        f["why_code"] = CW.line_why_code(f.get("why"))
        if f.get("parts") and f["why_code"] and f["why_code"]["code"] is None and len(CW.why_codes(f["why"])) == 1:
            f["why_code"] = CW.why_codes(f["why"])[0]       # one reason of a zone or of the studio's own checks
        f["why"] = CW.shown(f.get("why"))      # what a brief lacks: its parts by their English names ("apartment type")
    out["judge_codes"] = [T.message_of(T.matched_line(t, i)) for t, i in zip(out["judge"], judge_ids)]
    out["verdict_code"] = RS.verdict_code(out)
    if plan is not None:
        try:
            out["problems"] = RS.problem_codes(out, RS.shown_names(plan))
        except Exception:   # noqa: BLE001  (the check stands without the coded lines)
            out["problems"] = None
    return out


def numbers_of(values: dict, files: dict) -> dict:
    """{measure id: headline} of the ticked lines of `measures.md` the tools compute (the Numbers' first figure)."""
    DF, TL = _df(), _tl()
    try:
        from . import perf as PF
        rules, head = PF.rules(), PF.headline_of
    except Exception:   # noqa: BLE001  (without the Numbers part: the values themselves)
        rules, head = {}, None
    area = ((values.get("values") or {}).get("net-floor-area") or {}).get("area_m2")
    out = {}
    for x in DF.ticked(files, "measures"):
        where, v = TL.measure_line(values, x)
        if where == "measures":
            rule = rules.get(x.get("id")) if x.get("id") else None
            out[DF.label(x)] = head(rule, v, area) if head and rule else v
    return out


def bar_of(values: dict) -> dict:
    """The four numbers the edit bar shows: net area, the apartment type as drawn, the furniture score, the hall share."""
    V = values.get("values") or {}
    g = lambda k, f: (V.get(k) or {}).get(f) if isinstance(V.get(k), dict) else None   # noqa: E731
    return {"net_area_m2": g("net-floor-area", "area_m2"), "type_drawn": g("apartment-type-drawn", "type"),
            "type_briefed": g("apartment-type-drawn", "briefed_type"), "furniture_score": g("apartment-furniture-score", "score"),
            "circulation_share": g("hall-share", "share")}


def _check_task(p: Path, sid: str, apt: str, frm, plan: dict, seq) -> dict:
    """On the worker: the draft checked and measured; the full documents kept in the cache for a save."""
    inp = _inputs(p, sid, apt, frm)
    probs = malformed(inp["brief"], plan, inp["zones"])
    out = {"seq": seq, "plan_key": plan_key(plan), "check": None, "numbers": {}, "bar": {}, "plan_problems": probs,
           "plan_problems_codes": [T.message_of(x) for x in probs], "error": None, "furniture": None, "overlay": None}
    if probs:
        return out
    cd = cache_dir(p, sid, apt)
    m = measure(inp["brief"], plan, inp["files"], inp["zones"], cd / "check.png", f"{apt}, the architect's edit", furniture=True)
    Q.dump(cd / "check.json", {"format": CHECK_FORMAT, "seq": seq, "plan_key": out["plan_key"], "inputs_key": inp["key"], "at": J.now(),
                               "values": m["values"], "measures": m["measures"], "check": m["check"], "picture": m["picture"]})
    out.update(check=check_summary(m["check"], inp["files"], m.get("detail"), plan), numbers=numbers_of(m["values"], inp["files"]), bar=bar_of(m["values"]),
               furniture=m["furniture"], overlay=draft_overlay(apt, m, plan, inp, seq))
    return out


def draft_overlay(apt: str, m: dict, plan: dict, inp: dict, seq) -> dict | None:
    """The draft's items of every Design performance row with an overlay (PERFORMANCE.md 7.1 S5, H102): the same
    functions as the route `performance_overlay` on the values and the check just computed, so the canvas swaps the
    edited apartment's items each step; None when they could not be made (the check stands without them)."""
    try:
        from . import overlay as OV
        return OV.edit_overlay(apt, m["values"], plan, inp["brief"], m["check"], inp["files"], seq)
    except Exception:   # noqa: BLE001  (the overlay is a help beside the check, never its condition)
        return None


def project_key(p, sid: str, apt: str) -> tuple:
    """The worker key of the project checks of an apartment's draft (the criteria tools, run after the check)."""
    return ("editptool", str(Path(p).resolve()), sid, apt)


def _criteria_tools(p) -> list:
    try:
        from . import toolbox as TB
    except ImportError:          # without WP5's toolbox part: no project checks
        return []
    return TB.criteria_tools(p)


def _project_task(p: Path, sid: str, apt: str, frm, plan: dict, seq) -> dict:
    """On the worker, after the check of the same step: the verdict of each project tool serving a ticked criteria
    line on the draft (STEP2.md 5.3), each tool in one guarded process; none for a malformed plan."""
    from . import toolbox as TB
    tools = _criteria_tools(p)
    inp = _inputs(p, sid, apt, frm)
    if not tools or malformed(inp["brief"], plan, inp["zones"]):
        return {"seq": seq, "checks": []}
    work = cache_dir(p, sid, apt) / "ptools"
    return {"seq": seq, "checks": [TB.check_now(t, x, inp["brief"], plan, work / t["tag"], EDIT_TOOL_S) for t, x in tools]}


def check(p, sid: str, apt: str, frm, plan, ops, seq=None, base=None, at=None, editor=None) -> dict:
    """Store the draft (with `editor`, the editor that made its steps) and ask the worker to check it (the architect's checks
    first; an older request for the apartment dropped), then to run the project's criteria tools on it (`project_key`,
    an older request dropped the same way). Answers at once."""
    p = Path(p)
    ops = _clean_ops(ops)
    _check_body(plan, ops)
    editor = _clean_editor(editor)
    _apartment_brief(p, sid, apt)
    src = source(p, sid, apt, frm)
    frm = src["design"] if src else None
    _write_draft(p, sid, apt, frm, plan, ops, base, at, editor)
    key = worker_key(p, sid, apt)
    plan_c = json.loads(json.dumps(plan))
    _PAGE_SEQ[key] = seq
    tools = _criteria_tools(p)
    pkey = project_key(p, sid, apt)
    _PAGE_SEQ[pkey] = ("asked", seq) if tools else None
    W.submit(key, lambda: _check_task(p, sid, apt, frm, plan_c, seq), W.EDIT)
    if tools:
        W.submit(pkey, lambda: _project_task(p, sid, apt, frm, plan_c, seq), W.EDIT)
    return {"seq": seq, "state": W.QUEUED}


def project_state(p, sid: str, apt: str) -> dict | None:
    """{seq, state, checks, error} of the project checks asked with the newest check of the draft, or None when that
    check asked none (the project has no tool serving a ticked criteria line)."""
    pkey = project_key(p, sid, apt)
    asked = _PAGE_SEQ.get(pkey)
    if not asked:
        return None
    s = W.state(pkey)
    if s is None:
        return None
    res = s.get("result") or {}
    done = s["state"] == W.DONE
    return {"seq": res.get("seq", asked[1]) if done else asked[1], "state": s["state"], "checks": res.get("checks") or [] if done else [],
            "error": s.get("error")}


def check_state(p, sid: str, apt: str) -> dict:
    """{seq, state (queued, running, done, failed, or none when no check was asked since the server started), check,
    numbers, bar, plan_problems, error, project, furniture, overlay} of the newest check of the apartment's draft;
    `project` the verdicts of the project's criteria tools on it (`project_state`), beside the check, never changing
    it; `furniture` the program's furniture of the draft checked, {pieces (plan metres, each with `char`, its room),
    why}, null for a malformed plan or before a check ended; `overlay` the draft's items of every Design performance
    row with an overlay (`draft_overlay`, contract `EditOverlay`), null likewise; `plan_flags` the lines of the studio's
    parts about the draft as it is now (EXTEND.md 3.4, E0: `plan_flags(p, "<S>/<apt>/draft")` of every registered part),
    beside the check, never changing it."""
    key = worker_key(p, sid, apt)
    s = W.state(key)
    if s is None:
        return {"seq": None, "state": "none", "check": None, "numbers": {}, "bar": {}, "plan_problems": [], "plan_problems_codes": [],
                "error": None, "project": None,
                "furniture": None, "overlay": None, "plan_flags": draft_flags(p, sid, apt)}
    res = s.get("result") or {}
    return {"seq": res.get("seq", _PAGE_SEQ.get(key)) if s["state"] == W.DONE else _PAGE_SEQ.get(key), "state": s["state"],
            "check": res.get("check"), "numbers": res.get("numbers") or {}, "bar": res.get("bar") or {},
            "plan_problems": res.get("plan_problems") or [], "plan_problems_codes": res.get("plan_problems_codes") or [],
            "error": s.get("error"), "project": project_state(p, sid, apt),
            "furniture": res.get("furniture"), "overlay": res.get("overlay"), "plan_flags": draft_flags(p, sid, apt)}


def draft_flags(p, sid: str, apt: str) -> list[dict]:
    """The lines of the studio's parts about the apartment's draft (`extend.seams.plan_flags` on `<S>/<apt>/draft`),
    `[{part, words, tone}]`; none without a draft."""
    try:
        if read_draft(p, sid, apt) is None:
            return []
        from . import seams as SM
        return SM.plan_flags(p, f"{sid}/{apt}/draft")
    except Exception:   # noqa: BLE001  (the edit bar must not fail on the parts)
        return []


def draft_values(p, sid: str, apt: str) -> dict | None:
    """The values document of the apartment's draft as last checked (counted by the Numbers in place of its design,
    marked "draft"), or None without a draft or a check."""
    try:
        if read_draft(p, sid, apt) is None:
            return None
        c = Q.load(cache_dir(p, sid, apt) / "check.json")
    except (ValueError, OSError):
        return None
    return c.get("values") if isinstance(c, dict) and isinstance(c.get("values"), dict) else None


# ---------------------------------------------------------------------------------------------------- the save --

def _server_runner() -> dict:
    try:
        import psutil
        return {"pid": os.getpid(), "create_time": psutil.Process(os.getpid()).create_time(), "kind": "server"}
    except Exception:   # noqa: BLE001
        return {"pid": os.getpid(), "create_time": None, "kind": "server"}


def _stamp() -> dict | None:
    try:
        from stc.deps.check import stamp_cached
        return stamp_cached()
    except Exception as e:   # noqa: BLE001
        return {"error": f"no stamp: {e}"}


def design_report(job: dict, apt: str, layout: dict, chk: dict, meas: dict, started: str, finished: str) -> dict:
    """The design report of protocol 5 for a plan the architect drew: agent kind human, outcome plan, the items from the tools'
    check (`how` tool), the measures the tools computed."""
    items = []
    for ln in chk.get("lines") or []:
        if ln.get("covered"):
            it = {"file": ln.get("file"), "id": ln.get("id"), "status": ln.get("verdict"), "how": "tool", "tool": ln.get("tool"),
                  "evidence": ln.get("why")}
            if ln.get("value") is not None:
                it["value"] = ln["value"]
            items.append(it)
        elif ln.get("verdict") == "not applicable":
            items.append({"file": ln.get("file"), "id": ln.get("id"), "status": "not applicable", "how": "none", "evidence": ln.get("why")})
    return {"format": DESIGN_REPORT_FORMAT, "brief_id": layout.get("shape_id"), "variant": layout.get("variant"),
            "agent": {"kind": "human", "model": None, "name": "the architect", "tool": TOOL, "started": started, "finished": finished},
            "outcome": "plan", "message_read": None, "concept": layout.get("concept"), "strategy": job.get("summary"),
            "worked": [], "did_not_work": [], "items": items, "measures": dict((meas or {}).get("measures") or {})}


def _finish(p: Path, jid: str, sid: str, apt: str, m: dict, png: Path | None, draft_seen: str | None, drop_draft: bool = True) -> None:
    """Write the measured files of an edit job's plan and end it done; the apartment's draft is removed (unless it
    was changed after the save, or `drop_draft` is false: a carried design leaves the architect's drafts alone); a job with
    `accept_when_done` (a carried design, `save_carried`) is then accepted in its subdivision (`_accept_carried`)."""
    d = J.job_dir(p, jid)
    job = J.load_job(p, jid)
    base = d / "result" / "plans" / apt
    layout = Q.load(base / f"{LETTER}.layout.json") or {}
    Q.dump(base / f"{LETTER}.values.json", m["values"])
    Q.dump(base / f"{LETTER}.measures.json", m["measures"])
    Q.dump(base / f"{LETTER}.check.json", m["check"])
    if png is not None and png.is_file() and png != base / f"{LETTER}.png":
        tmp = base / f"{LETTER}.png.tmp"
        tmp.write_bytes(png.read_bytes())
        os.replace(tmp, base / f"{LETTER}.png")
    st = Q.read_status(d) or {}
    t = J.now()
    Q.dump(base / f"{LETTER}.design.json", design_report(job, apt, layout, m["check"], m["measures"], st.get("started") or t, t))
    Q.set_status(d, "done", runner=None, summary={"plans": 1, "valid": m["check"].get("valid"), "target": m["check"].get("target"),
                                                  "cost_usd": 0, "kind": KIND})
    if drop_draft:
        dr = read_draft(p, sid, apt)
        if dr is not None and (draft_seen is None or dr.get("updated") == draft_seen):
            draft_path(p, sid, apt).unlink(missing_ok=True)
    if job.get("accept_when_done"):
        _accept_carried(p, jid, sid, apt, job)


def _accept_carried(p: Path, jid: str, sid: str, apt: str, job: dict) -> None:
    """A carried design accepted in its subdivision through `designs.accept` (the one writer of state.json), unless
    The architect accepted another design of the apartment there meanwhile; the outcome is kept in `edits.json` (`accept`)."""
    d = J.job_dir(p, jid)
    pid = f"{jid}/{apt}/{LETTER}"
    src = next((a.get("base") for a in job.get("apartments") or [] if isinstance(a, dict) and a.get("id") == apt), None)
    e = (DS.read_state(p, sid)["apartments"].get(apt) or {})
    acc = e.get("accepted") if isinstance(e, dict) else None
    now = acc.get("proposal") if isinstance(acc, dict) else None
    if now not in (None, src, pid):
        out = {"accepted": False, "why": f"{now} was accepted for {apt} in {sid} meanwhile", "at": J.now()}
    else:
        try:
            DS.accept(p, [pid], subdivision=sid)
            out = {"accepted": True, "why": None, "at": J.now()}
        except Exception as ex:   # noqa: BLE001  (the design stays, done and listed; the architect can accept it by hand)
            out = {"accepted": False, "why": f"{type(ex).__name__}: {ex}", "at": J.now()}
    try:
        doc = Q.load(d / "edits.json")
        if isinstance(doc, dict):
            Q.dump(d / "edits.json", dict(doc, accept=out))
    except (OSError, ValueError):
        pass


def _save_task(p: Path, jid: str, sid: str, apt: str, draft_seen: str | None, drop_draft: bool = True) -> dict:
    """On the worker: an edit job's plan measured with the inputs frozen into the job, then the job ends done."""
    from . import verdict as VD
    d = J.job_dir(p, jid)
    try:
        DF = _df()
        a = d / "agent"
        brief = json.loads((a / "apts" / apt / "brief.json").read_text(encoding="utf-8"))
        plan = json.loads((d / "result" / "plans" / apt / f"{LETTER}.layout.json").read_text(encoding="utf-8"))
        m = measure(brief, plan, VD.job_files(a, DF.load(a / "design")), _z().load(a / "zones.md"), d / "result" / "plans" / apt / f"{LETTER}.png",
                    f"{jid} {apt} {LETTER}")
        _finish(p, jid, sid, apt, m, None, draft_seen, drop_draft)
        return {"job": jid, "state": "done"}
    except Exception as e:   # noqa: BLE001
        Q.set_status(d, "failed", runner=None, error=f"the edit could not be measured: {type(e).__name__}: {e}")
        raise


def _lay_out(p: Path, jid: str, sid: str, apt: str, brief: dict, files_text: dict, zones_text: str, layout: dict, job: dict,
             edits: dict, summary: str, asked: str, steps: int, started: str, t: str) -> Path:
    """The files of an edit job as an agent's job has them (inside `_LOCK`): status `measuring` first (never seen as
    proposed), the inputs of the check frozen into `agent/`, the plan, job.json, edits.json, run.json, report.json."""
    d = J.job_dir(p, jid)
    a = d / "agent"
    Q.set_status(d, "measuring", started=started, runner=_server_runner())   # before job.json: never seen as proposed
    Q.dump(a / "apts" / apt / "brief.json", brief)
    for name, text in files_text.items():
        _write_text(a / "design" / name, text)
    _write_text(a / "zones.md", zones_text)
    res = d / "result"
    Q.dump(res / "plans" / apt / f"{LETTER}.layout.json", layout)
    Q.dump(d / "job.json", dict({"format": J.JOB_FORMAT, "id": jid, "kind": KIND, "subdivision": sid, "summary": summary, "comments": [],
                                 "review": False, "agent": {"name": AGENT, "model": None, "effort": None}, "suggested": None,
                                 "proposed": {"turn": None, "at": t}, "confirmed": {"at": t}, "dismissed": None, "can_ask": False}, **job))
    Q.dump(d / "edits.json", dict({"format": EDITS_FORMAT, "job": jid, "subdivision": sid, "apartment": apt, "started": started, "saved": t},
                                  **edits))
    Q.dump(d / "run.json", {"format": "stc-studio-run@1", "job": jid, "kind": KIND, "tool": TOOL, "steps": {}, "problems": [],
                            "cost_usd": 0, "stamp": _stamp(), "summary": {"plans": 1, "cost_usd": 0, "steps": steps}})
    Q.dump(res / "report.json", {"format": "studio-job-report@1", "job": jid, "asked": asked,
                                 "done": [{"apartment": apt, "what": summary, "plans": [LETTER]}], "worked": [], "did_not_work": [],
                                 "summary": summary, "written_by": TOOL})
    return d


def _layout(brief: dict, jid: str, concept: str, plan: dict, adapted_from: str | None) -> dict:
    """The saved plan: protocol 4's fields, `adapted_from` the design it started from, the architect's `furniture` kept; a plan
    of drawing format 2 keeps its room lines `open` and free-standing walls `walls` after `doors` (each list as the page
    wrote it, only when not empty, so a plan without them is saved as before)."""
    layout = {"shape_id": brief.get("id"), "variant": f"{jid}-{LETTER}", "concept": concept,
              "legend": dict(plan["legend"]), "grid": list(plan["grid"]), "doors": [dict(x) for x in plan.get("doors") or []]}
    for k in ("open", "walls"):
        if plan.get(k):
            layout[k] = json.loads(json.dumps(plan[k]))
    if adapted_from:
        layout["adapted_from"] = adapted_from
    if plan.get("furniture") is not None:
        layout["furniture"] = json.loads(json.dumps(plan["furniture"]))
    return layout


def save(p, sid: str, apt: str, frm, plan, ops, note=None, base=None, editor=None) -> dict:
    """The architect's edit saved as one design of its own: job `J<n>` of kind `edit`, done at once when the worker has measured
    this very plan with today's inputs, else `measuring` until it has. Refused (the reason) when the plan is malformed
    or has no room; a plan that misses the criteria is saved and shown "not valid", as an agent's would be. The plan's
    `furniture` (the architect's placement) is kept; `editor` (else the draft's) is kept in `edits.json`."""
    p = Path(p)
    ops = _clean_ops(ops)
    _check_body(plan, ops)
    editor = _clean_editor(editor)
    if note is not None and not isinstance(note, str):
        raise EditError("note must be text")
    inp = _inputs(p, sid, apt, frm)
    brief, src = inp["brief"], inp["src"]
    probs = malformed(brief, plan, inp["zones"])
    if probs:
        raise EditError("the plan cannot be saved: " + "; ".join(probs[:6]))
    dr = read_draft(p, sid, apt)
    if dr is not None and (dr.get("from") or None) != (src["design"] if src else None):
        dr = None
    base_plan = src["plan"] if src else (base if isinstance(base, dict) else (dr or {}).get("base"))
    summary = summary_of(src["plan"] if src else None, plan, len(ops), src["variant"] if src else None)
    t = J.now()
    started = (dr or {}).get("started") or next((o.get("t") for o in ops if isinstance(o.get("t"), str)), None) or t
    with _LOCK:
        jid = _pj().next_id(p, "job")
        concept = " ".join(x for x in ((src or {}).get("concept") or "", "Edited by the architect.") if x).strip()
        layout = _layout(brief, jid, concept, plan, src["design"] if src else None)
        job = {"title": f"The architect's edit of {apt}", "instructions": note or "",
               "apartments": [{"id": apt, "start": src["design"] if src else "new", "base": src["design"] if src else None,
                               "outline_key": _pj().outline_key(brief)}]}
        edits = {"from": src["design"] if src else None, "from_variant": src["variant"] if src else None, "base": base_plan, "steps": ops,
                 "note": note or "", "editor": editor if editor is not None else (dr or {}).get("editor")}
        _lay_out(p, jid, sid, apt, brief, inp["files_text"], inp["zones_text"], layout, job, edits, summary,
                 note or f"The architect's own edit of {apt}.", len(ops), started, t)
        cd = cache_dir(p, sid, apt)
        c = Q.load(cd / "check.json")
        hit = (isinstance(c, dict) and c.get("plan_key") == plan_key(layout) and c.get("inputs_key") == inp["key"]
               and isinstance(c.get("check"), dict))
        seen = (dr or {}).get("updated")
        if hit:
            _finish(p, jid, sid, apt, {"values": c["values"], "measures": c["measures"], "check": c["check"]},
                    cd / "check.png" if c.get("picture") else None, seen)
        else:
            W.submit(("editsave", str(p.resolve()), jid), lambda: _save_task(p, jid, sid, apt, seen), W.EDIT)
    state = J.job_state(p, jid)
    return {"job": jid, "design": f"{jid}/{apt}/{LETTER}", "variant": f"{jid}-{LETTER}", "state": state, "summary": summary,
            "summary_codes": WD.codes_of(WD.summary(summary))}


def _and(words: list[str]) -> str:
    return words[0] if len(words) == 1 else ", ".join(words[:-1]) + " and " + words[-1]


def save_carried(p, sid: str, apt: str, src: str, plan, frm: str, walls_to=(), notes=()) -> dict:
    """The architect's design `src` of `apt`, carried across their walls edit (EDITOR.md 2.8, AP27 point 2): `plan` (the page's
    plan after the moved walls, already in the grid of the apartment's new brief in subdivision `sid`, the walls save
    `S<n+1>` edited from `frm`) saved as a design of kind `edit` in `sid`: title "The architect's edit of F2-03, carried to S2",
    `apartments[].start` "carried" and `base` the source design, `adapted_from` the source design, summary "Carried
    from J7-A when the wall to F2-04 moved (S2 from S1).", `accept_when_done`: measured on the worker and then accepted in
    `sid` (`_accept_carried`). Refused (EditError) when `src` is no design of `apt` or the plan is malformed on the new
    brief (`malformed`, with the source job's zone list). The architect's drafts are left alone. `notes`: the page's words of
    what the moves did to the plan's room lines and free-standing walls (followed the moved wall, dropped; P3), added to
    the summary and kept in `edits.json` (`carried.notes`), so nothing of the plan goes unsaid."""
    p = Path(p)
    _check_body(plan, [])
    try:
        sjid, sapt, sk = J.parse_proposal(src)
        J.load_job(p, sjid)
    except (J.JobError, TypeError, ValueError) as e:
        raise EditError(f"{src!r} is no design: {e}")
    if sapt != apt:
        raise EditError(f"{src} is a design of {sapt}, not of {apt}")
    src_plan = Q.load(J.plan_path(p, src))
    if not isinstance(src_plan, dict):
        raise EditError(f"{src} has no plan")
    brief = _apartment_brief(p, sid, apt)
    zp = _z().find(J.job_dir(p, sjid) / "agent")
    zt = zp.read_bytes().decode("utf-8", errors="replace") if zp.is_file() else ""
    zl = _z().parse(zt, _z().label(zp)) if zt else _z().load(zp)
    probs = malformed(brief, plan, zl)
    if probs:
        raise EditError("the plan does not fit the new outline: " + "; ".join(probs[:6]))
    variant = f"{sjid}-{sk}"
    walls = [w for w in (walls_to or []) if isinstance(w, str) and w != apt]
    why = f"the wall{'s' if len(walls) > 1 else ''} to {_and(walls)} moved" if walls else "its outline changed"
    said = [str(x).strip().rstrip(".") for x in (notes or []) if isinstance(x, str) and x.strip()]
    summary = f"Carried from {variant} when {why} ({sid} from {frm})" + "".join(f"; {x}" for x in said) + "."
    ft = _br().snapshot(p)
    t = J.now()
    with _LOCK:
        jid = _pj().next_id(p, "job")
        concept = " ".join(x for x in (src_plan.get("concept") or "", "Carried by the architect's walls edit.") if x).strip()
        layout = _layout(brief, jid, concept, plan, src)
        job = {"title": f"The architect's edit of {apt}, carried to {sid}", "instructions": "", "accept_when_done": True,
               "carried": {"from": src, "subdivision": frm, "walls_to": walls},
               "apartments": [{"id": apt, "start": CARRIED, "base": src, "outline_key": _pj().outline_key(brief)}]}
        edits = {"from": src, "from_variant": variant, "base": src_plan, "steps": [], "note": "", "editor": None,
                 "carried": dict({"from_subdivision": frm, "walls_to": walls}, **({"notes": said} if said else {}))}
        _lay_out(p, jid, sid, apt, brief, ft, zt, layout, job, edits, summary, f"The architect's design of {apt} carried across their walls edit.",
                 0, t, t)
        W.submit(("editsave", str(p.resolve()), jid), lambda: _save_task(p, jid, sid, apt, None, False), W.EDIT)
    return {"job": jid, "design": f"{jid}/{apt}/{LETTER}", "variant": f"{jid}-{LETTER}", "state": J.job_state(p, jid), "summary": summary,
            "summary_codes": WD.codes_of(WD.summary(summary))}


def _write_text(f: Path, text: str) -> None:
    f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_name(f.name + f".{os.getpid()}.tmp")
    tmp.write_bytes(text.encode("utf-8"))
    os.replace(tmp, f)


# ------------------------------------------------------------------------------------------------------ routes --

def _body(body) -> tuple[Path, str, dict]:
    body = body or {}
    p = J._project(body)
    return p, _sid(p, body), body


def _edit_open(query, body):
    p, sid, b = _body(body)
    return 200, open_edit(p, sid, b.get("apartment"), b.get("from"))


def _edit_check(query, body):
    p, sid, b = _body(body)
    return 200, check(p, sid, b.get("apartment"), b.get("from"), b.get("plan"), b.get("ops"), b.get("seq"), b.get("base"), b.get("at"),
                   b.get("editor"))


def _edit_state(query, body):
    p, sid, b = _body(body)
    _apartment_brief(p, sid, b.get("apartment"))
    return 200, check_state(p, sid, b.get("apartment"))


def _edit_save(query, body):
    p, sid, b = _body(body)
    return 200, save(p, sid, b.get("apartment"), b.get("from"), b.get("plan"), b.get("ops"), b.get("note"), b.get("base"),
                  b.get("editor"))


def _edit_discard(query, body):
    p, sid, b = _body(body)
    _apartment_brief(p, sid, b.get("apartment"))
    return 200, discard(p, sid, b.get("apartment"))


ROUTES = {("POST", PREFIX + "edit_open"): _edit_open,
          ("POST", PREFIX + "edit_check"): _edit_check,
          ("POST", PREFIX + "edit_state"): _edit_state,
          ("POST", PREFIX + "edit_save"): _edit_save,
          ("POST", PREFIX + "edit_discard"): _edit_discard}
