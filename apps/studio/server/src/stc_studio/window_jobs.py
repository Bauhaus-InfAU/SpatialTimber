"""The design agents take the architect's windows only when they ask (T018; decision AP61, which amends AP32;
`WINDOWS.md` sections 3 and 7, step W3; `EXTEND.md` 3.4 and 4.1; H157).

A job carries the option `windows` (`jobs.WINDOWS_OPTIONS`, set by the orchestrator only on the architect's words about windows,
shown on the job's card and changed there by them, `jobs.set_windows`):

- `ignore` (the default): nothing here adds anything, so every brief, MESSAGE.md, the tools and the furniture program are
  exactly as before; the archive search and the reuse ignore windows.
- `respect`: when the job's folder is written (`jobfolder.write_agent`, the seam `brief_parts`), each apartment's brief
  gets the part `windows` (protocol 3.2, `floorplan-designer/protocol.md`): the windows of its floor of the subdivision's
  building version (`windows.py`, W1) that lie on the apartment's outline, in the apartment's own grid, with the sill and
  the head (a window's null: the settings `windows.sill_m` and `windows.head_m` at confirm) and the window's id. The
  tools print each as "Given window: ..." and hand the window measures back to the agent to judge (`floorplan/tools.py`
  `WINDOW_MEASURES`, `window_note`). An apartment without a window of the architect's gets no part. The brief is frozen at
  confirm: windows drawn later do not reach the job.
- `place`: as `respect`, and the agent suggests further windows per plan in `agent/plans/<apt>/<letter>.windows.json`
  (`job_protocol.md` section 12) in that plan's grid. `suggestions(p, jid)` reads them as W1's `add` steps in the
  building's grid, each checked against the building's facade and the windows as they are now (`windows.apply_ops`, a
  dry run: nothing is written); W4's `card windows` posts them with Apply and Not now. The agent applies nothing.

The frame (as `furniture.to_plan`, H072): a brief's `extra.canonical_frame` {sx, sy, ox, oy} places its plan in the
canvas's world metres, X = sx (x + ox) and Y = sy (y + oy) with x, y in the plan's metres; sx and sy are +1 or -1 (a
mirrored apartment). A building cell (i, j) (grid index k is k * 0.625 m, as the windows' grid) is the brief's cell
(sx i - ox/G, sy j - oy/G) for a +1 and (-i - 1 - ox/G, ...) for a -1; a mirror swaps the sides E and W (sx) or N and S
(sy). The sides of both grids face out the same way: S toward smaller y, N toward larger y (protocol 3.1, windows.py).

`jobs.py` keeps the option (the route `job_windows`). Route of this part (W4, H158): `window_cards {folder}`, the cards of the
suggestions of the jobs that ended done, one per floor (`window_cards.job_cards`).
"""
from __future__ import annotations

import json
import re
from pathlib import Path

from . import jobfolder as JF
from . import project as PJ

G = 0.625
SIDES = ("N", "S", "E", "W")
SUGGESTION_FORMAT = "stc-studio-window-suggestion@1"
SUGGESTION_RE = re.compile(r"^([A-C])\.windows\.json$")
MAX_SUGGESTED = 40          # per plan
PREFIX = "/api/studio/"

# the neighbour across each side, and where that side lies: (line, pos) of the side of cell (i, j)
_ACROSS = {"S": ((0, -1), lambda i, j: (j, i)), "N": ((0, 1), lambda i, j: (j + 1, i)),
           "W": ((-1, 0), lambda i, j: (i, j)), "E": ((1, 0), lambda i, j: (i + 1, j))}
_FLIP = {"sx": {"E": "W", "W": "E"}, "sy": {"N": "S", "S": "N"}}


class FrameError(ValueError):
    pass


# --------------------------------------------------------------------------------------------- the frame --

def frame(brief: dict) -> dict | None:
    """The brief's frame `{sx, sy, cx, cy}` in grid steps (cx = ox / G), or None without one; a frame off the grid is
    refused in words."""
    fr = (((brief or {}).get("extra") or {}).get("canonical_frame") or {}).get("value")
    if not isinstance(fr, dict) or not all(k in fr for k in ("sx", "sy", "ox", "oy")):
        return None
    g = float(brief.get("grid_m") or G)
    out = {"sx": int(fr["sx"]), "sy": int(fr["sy"])}
    if out["sx"] not in (1, -1) or out["sy"] not in (1, -1) or abs(g - G) > 1e-9:
        raise FrameError(f"the brief {brief.get('id')} has a frame the windows cannot follow ({fr}, grid {g} m)")
    for k, o in (("cx", "ox"), ("cy", "oy")):
        v = float(fr[o]) / G
        if abs(v - round(v)) > 1e-6:
            raise FrameError(f"the brief {brief.get('id')} lies off the 0.625 m grid ({o} {fr[o]})")
        out[k] = int(round(v))
    return out


def _cell_to_brief(fr: dict, i: int, j: int) -> tuple[int, int]:
    x = i - fr["cx"] if fr["sx"] == 1 else -i - 1 - fr["cx"]
    y = j - fr["cy"] if fr["sy"] == 1 else -j - 1 - fr["cy"]
    return x, y


def _cell_to_building(fr: dict, x: int, y: int) -> tuple[int, int]:
    i = x + fr["cx"] if fr["sx"] == 1 else -x - 1 - fr["cx"]
    j = y + fr["cy"] if fr["sy"] == 1 else -y - 1 - fr["cy"]
    return i, j


def _flip(fr: dict, side: str) -> str:
    if fr["sx"] == -1:
        side = _FLIP["sx"].get(side, side)
    if fr["sy"] == -1:
        side = _FLIP["sy"].get(side, side)
    return side


def _inside_cell(side: str, line: int, pos: int) -> tuple[int, int]:
    """The cell behind a side (side, line, pos): the cell whose side it is."""
    if side == "S":
        return pos, line
    if side == "N":
        return pos, line - 1
    if side == "W":
        return line, pos
    return line - 1, pos


def _runs(sides: list[tuple[str, int, int]]) -> list[dict]:
    """Consecutive sides of one line as stretches `{side, line, from, to}`, ordered."""
    by: dict = {}
    for s, line, pos in sides:
        by.setdefault((s, line), set()).add(pos)
    out = []
    for (s, line), ps in by.items():
        ps = sorted(ps)
        a = ps[0]
        for k in range(1, len(ps) + 1):
            if k == len(ps) or ps[k] != ps[k - 1] + 1:
                out.append({"side": s, "line": line, "from": a, "to": ps[k - 1] + 1})
                if k < len(ps):
                    a = ps[k]
    out.sort(key=lambda w: (SIDES.index(w["side"]), w["line"], w["from"]))
    return out


def outline_sides(brief: dict) -> set[tuple[str, int, int]]:
    """The sides of the brief's outline `(side, line, pos)` (a cell inside, its neighbour across outside)."""
    from stc.floorplan import brief as FB
    _, _, cells = FB.cells_of(brief)
    out = set()
    for (i, j) in cells:
        for s, ((di, dj), where) in _ACROSS.items():
            if (i + di, j + dj) not in cells:
                out.add((s, *where(i, j)))
    return out


def facade_sides_of(brief: dict) -> set[tuple[str, int, int]]:
    """The sides of the brief's edges of kind `facade`, on its outline."""
    from stc.floorplan import brief as FB
    out = set()
    for e in brief.get("edges") or []:
        if not isinstance(e, dict) or e.get("kind") != "facade":
            continue
        for (x, y, s) in FB.stretch_sides(e):
            out.add((s, *_ACROSS[s][1](x, y)))
    return out & outline_sides(brief)


def to_brief(windows: list[dict], brief: dict, sill: float, head: float) -> list[dict]:
    """The windows (W1's records of one floor, the building's grid) that lie on the brief's outline, in the brief's grid:
    `[{id, side, line, from, to, sill_m, head_m}]` (a window's null height: `sill`, `head`), ordered by side, line and
    start; a window over two apartments gives each its part. Raises `FrameError` when the brief has no usable frame."""
    fr = frame(brief)
    if fr is None:
        raise FrameError(f"the brief {brief.get('id')} has no frame (extra.canonical_frame): its windows cannot be placed")
    on = outline_sides(brief)
    out = []
    for w in windows:
        mine = []
        for k in range(int(w["from"]), int(w["to"])):
            i, j = _inside_cell(w["side"], int(w["line"]), k)
            x, y = _cell_to_brief(fr, i, j)
            s = _flip(fr, w["side"])
            side = (s, *_ACROSS[s][1](x, y))
            if side in on:
                mine.append(side)
        for r in _runs(mine):
            out.append(dict({"id": w.get("id")}, **r,
                            sill_m=w["sill_m"] if w.get("sill_m") is not None else sill,
                            head_m=w["head_m"] if w.get("head_m") is not None else head))
    out.sort(key=lambda w: (SIDES.index(w["side"]), w["line"], w["from"], str(w.get("id"))))
    return out


def to_building(w: dict, brief: dict) -> dict:
    """A window in the brief's grid (`{side, line, from, to}`, wall stretch form) in the building's grid `{side, line,
    from, to}` (W1's form, without the floor). Raises `FrameError` without a frame."""
    from stc.floorplan import brief as FB
    fr = frame(brief)
    if fr is None:
        raise FrameError(f"the brief {brief.get('id')} has no frame (extra.canonical_frame)")
    sides = []
    for (x, y, s) in FB.stretch_sides(w):
        i, j = _cell_to_building(fr, x, y)
        b = _flip(fr, s)
        sides.append((b, *_ACROSS[b][1](i, j)))
    runs = _runs(sides)
    if len(runs) != 1:
        raise FrameError("a window lies on one straight line")
    return runs[0]


# ------------------------------------------------------------------------------------- brief_parts (respect) --

def _heights() -> tuple[float, float]:
    from . import windows as W
    return W._heights()


def floor_windows(p, sid: str, floor: int) -> list[dict]:
    """The windows of floor `floor` (from 1) of the building version of subdivision `sid` (W1's records)."""
    from . import windows as W
    doc = PJ.load(p)
    ref = next((s for s in doc.get("subdivisions") or [] if isinstance(s, dict) and s.get("id") == sid), None)
    if ref is None:
        return []
    return [w for w in W.load(p, PJ.version_of(ref))["windows"] if w.get("floor") == floor]


def brief_parts(p, job: dict, apartment: dict):
    """The hook `brief_parts` (EXTEND.md 3.4): `{"windows": [...]}` for an apartment of a job with the option `respect`
    or `place` that has windows of the architect's on its outline; None otherwise (the default `ignore` adds nothing)."""
    from . import jobs as J
    if J.windows_of(job) == J.WINDOWS_DEFAULT or job.get("kind") not in J.WINDOWS_KINDS:
        return None
    sid, apt, brief = job.get("subdivision"), apartment.get("id"), apartment.get("brief")
    if not sid or not isinstance(brief, dict):
        return None
    a = next((x for x in PJ.apartments(p, sid) if x.get("id") == apt), None)
    if a is None or not isinstance(a.get("floor"), int):
        return None
    wins = floor_windows(p, sid, a["floor"] + 1)
    if not wins:
        return None
    sill, head = _heights()
    got = to_brief(wins, brief, sill, head)
    return {"windows": got} if got else None


# ------------------------------------------------------------------------------------- suggestions (place) --

def suggestion_files(job_dir) -> list[tuple[str, str, Path]]:
    """`[(apartment, letter, path)]` of the suggestion files an agent wrote (`agent/plans/<apt>/<letter>.windows.json`)."""
    pdir = Path(job_dir) / "agent" / "plans"
    out = []
    if pdir.is_dir():
        for f in sorted(pdir.glob("*/*.windows.json")):
            m = SUGGESTION_RE.match(f.name)
            if m:
                out.append((f.parent.name, m.group(1), f))
    return out


def _num(v):
    return None if v is None or isinstance(v, bool) or not isinstance(v, (int, float)) else float(v)


def suggestions(p, jid: str) -> dict:
    """The windows the agent of job `jid` suggested (option `place`), for W4's card: `{job, windows: [{apartment,
    letter, op, room, why}], why: {<apt>/<letter>: words}, problems: [words]}`. `op` is W1's `add` step in the building's
    grid (`{op: add, floor, side, line, from, to, sill_m, head_m}`), checked against the building's facade, the windows
    as they are now and the plan's other suggestions (`windows.apply_ops`, a dry run). A window the check refuses, or one
    off the plan's facade or over a given window, is named in `problems` and left out. Nothing is written."""
    from . import jobs as J
    from . import windows as W
    p = Path(p)
    job = J.load_job(p, jid)
    out: dict = {"job": jid, "windows": [], "why": {}, "problems": []}
    if J.windows_of(job) != "place":
        return out
    d = J.job_dir(p, jid)
    sid = job.get("subdivision")
    doc = PJ.load(p)
    ref = next((s for s in doc.get("subdivisions") or [] if isinstance(s, dict) and s.get("id") == sid), None)
    if ref is None:
        out["problems"].append(f"the job's subdivision {sid} is gone")
        return out
    vid = PJ.version_of(ref)
    building = next((v.get("building") for v in PJ.versions(doc) if v.get("id") == vid), None) or {}
    now = W.load(p, vid)
    floors = {a.get("id"): a.get("floor") for a in PJ.apartments(p, sid)}
    apts = {a.get("id") for a in job.get("apartments") or []}
    for apt, k, f in suggestion_files(d):
        where = f"plans/{apt}/{k}.windows.json"
        if apt not in apts or not isinstance(floors.get(apt), int):
            out["problems"].append(f"{where}: {apt} is not an apartment of {jid}")
            continue
        try:
            sug = json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            out["problems"].append(f"{where}: not readable JSON ({e})")
            continue
        if not isinstance(sug, dict) or not isinstance(sug.get("windows"), list):
            out["problems"].append(f"{where}: a suggestion is {{\"format\": \"{SUGGESTION_FORMAT}\", \"why\", \"windows\": [...]}}")
            continue
        try:
            brief = json.loads(JF.plan_brief_file(d, apt, k).read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            out["problems"].append(f"{where}: the plan's brief cannot be read ({e})")
            continue
        if isinstance(sug.get("why"), str) and sug["why"].strip():
            out["why"][f"{apt}/{k}"] = " ".join(sug["why"].split())[:600]
        facade = facade_sides_of(brief)
        given = {(w["side"], w["line"], x) for w in brief.get("windows") or [] if isinstance(w, dict)
                 for x in range(int(w.get("from", 0)), int(w.get("to", 0)))}
        taken: dict = {}            # the plan's earlier suggestions: their sides in the brief's grid, by number
        for n, w in enumerate(sug["windows"][:MAX_SUGGESTED], start=1):
            at = f"{where}, window {n}"
            try:
                if not isinstance(w, dict) or w.get("side") not in SIDES:
                    raise FrameError("a window is {\"side\", \"line\", \"from\", \"to\"} in the plan's grid")
                st = {"side": w["side"]}
                for key in ("line", "from", "to"):
                    v = w.get(key)
                    if isinstance(v, bool) or not isinstance(v, (int, float)) or not float(v).is_integer():
                        raise FrameError(f"{key} must be a whole number of grid steps")
                    st[key] = int(v)
                if st["to"] <= st["from"]:
                    raise FrameError("a window is at least one cell side wide: `to` must be past `from`")
                mine = {(st["side"], st["line"], x) for x in range(st["from"], st["to"])}
                if not mine <= facade:
                    raise FrameError("it is not all on the apartment's facade (the brief's edges of kind facade)")
                if mine & given:
                    raise FrameError("it lies over a window the architect drew (a given window stays as it is)")
                both = next((m for m, s in taken.items() if s & mine), None)
                if both is not None:
                    raise FrameError(f"it overlaps window {both} of this file")
                b = to_building(st, brief)
                op = {"op": "add", "floor": floors[apt] + 1, **b, "sill_m": _num(w.get("sill_m")), "head_m": _num(w.get("head_m"))}
                W.apply_ops(building, now, [op], "dry-run")      # the facade, the heights, the windows as they are now
            except (FrameError, W.WindowError, KeyError, TypeError, ValueError) as e:
                out["problems"].append(f"{at}: {e}")
                continue
            taken[n] = mine
            out["windows"].append({"apartment": apt, "letter": k, "op": op,
                                   "room": " ".join(str(w.get("room") or "").split())[:80] or None,
                                   "why": " ".join(str(w.get("why") or "").split())[:300] or None})
        if len(sug["windows"]) > MAX_SUGGESTED:
            out["problems"].append(f"{where}: only the first {MAX_SUGGESTED} windows are read")
    return out


# ------------------------------------------------------------------------------------- the cards (W4, H158) --

def _window_cards(query, body):
    from . import window_cards as WC
    body = body or {}
    return 200, {"cards": WC.job_cards(PJ.body_project(body))}


ROUTES = {("POST", PREFIX + "window_cards"): _window_cards}
