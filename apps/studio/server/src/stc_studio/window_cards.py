"""Windows an agent suggests, on a card for the architect's click (T018; decision AP61; `WINDOWS.md`
sections 3 and 7, step W4; `EXTEND.md` 3.4 and 4.1; H158). Not a part of its own: the part `windows`
(`windows.py`) answers the card seam (`validate_card`, `card_action`, `card_content`, `card_picture`), `write_view` and
`events_since` through the functions here.

The agents never apply windows (AP61). The orchestrator writes the windows it suggests as a JSON file in `notes/` and
posts it with the desk verb `python ../desk-tools/studio.py card windows notes/<file>.json`; a job with the option
`place` (W3) leaves its agent's suggestions (`window_jobs.suggestions`), which become one card per floor when the job
has ended done (`ensure_job_cards`). The card draws the suggested windows on a small picture of the floor; only the architect's
click on Apply places them (route `card_act`, `extend.cards`): one step of W1 (`windows.edit`), all or none, each window
recorded `by: {card: "O<n>"}`; the page puts that step on the canvas's timeline, so Ctrl+Z takes it back. Not now
closes the card (the server's, `extend.cards`), and both clicks are told to the orchestrator in "Since your last turn".

A card (the file the orchestrator writes; the keys other than those below are refused):

    {"building": "B1" | "subdivision": "S2"     (one of them, or both when they agree: the windows' building version,
                                                 which must be fixed),
     "job": "J7"                                (optional: the job whose agent suggested them),
     "title": "...", "why": "..."               (optional words for the architect),
     "windows": [{"floor": 2, "side": "N", "line": 6, "from": -6, "to": -3,
                  "sill_m": null, "head_m": null, "apartment": "F2-04", "room": "Bedroom", "why": "..."}]
       or "options": [{"key": "A", "label": "plan A", "why": "...", "windows": [...]}]   (one to three, each an action)}

A window is W1's `add` step in the building's grid (`windows.py`: `side` the way the facade faces out, `line` the grid
index of its line, `from` < `to` along it, k meaning k * 0.625 m; `sill_m`, `head_m` null for the settings).
`validate_card` refuses in words a card on a version that is not fixed, a window off the facade, over a window of the
version or over an earlier window of the same option, with a bad height or floor (W1's checks, `windows.apply_ops` as a
dry run, window by window), more than `MAX_WINDOWS` windows, and an unknown key. The card is checked again on the click
(`extend.cards`): when the architect drew a window there since, Apply is refused with the reason and the card stays open.

    <project>/windows/job_cards.json   this module only: {format, jobs: {J<n>: {at, finished, cards: {<floor>: O<n>},
                                       windows, problems: [words]}}} (a job is looked at once, after it ended done)

Route (part `window_jobs`, whose agents' suggestions they are): `window_cards {folder}` -> `{cards: [the part card (extend.cards.view) with job, floor, at (the
job's end)]}`: the cards of the jobs' suggestions, which the chat places at their job's end as it places a job's
other results; asking makes the cards of jobs that ended since.
"""
from __future__ import annotations

import io
import json
import re
import threading
from pathlib import Path

from . import architect as AR
from . import project as PJ

G = 0.625
SIDES = ("N", "S", "E", "W")
DOC_KEYS = ("building", "subdivision", "job", "title", "why", "windows", "options")
WIN_KEYS = ("floor", "side", "line", "from", "to", "sill_m", "head_m", "apartment", "room", "why")
OPTION_KEYS = ("key", "label", "why", "windows")
OPTION_RE = re.compile(r"^[A-Za-z0-9]{1,8}$")
JOB_RE = re.compile(r"^J[1-9][0-9]{0,6}$")
MAX_WINDOWS = 60               # per option
MAX_OPTIONS = 3
MAX_PANELS = 6
LEDGER = "job_cards.json"
LEDGER_FORMAT = "stc-studio-window-job-cards@1"
PANEL_PX = 900                 # the long side of one floor's panel
AROUND_M = 4.0                 # the picture shows this much around the suggested windows
CROP_M = (22.0, 14.0)          # and at least this much (width, height), inside the building's outline
SUGGESTED = "#d97757"          # the clay of the page (the selected window, `--st-clay`)
GIVEN = "#55524c"
_LOCK = threading.RLock()


class CardProblem(ValueError):
    pass


# ---------------------------------------------------------------------------------------------- the card --

def _words(v, n: int) -> str | None:
    return " ".join(str(v).split())[:n] or None if isinstance(v, str) else None


def place(p, doc: dict) -> tuple[str, str | None, dict]:
    """`(building version, subdivision or None, project document)` a card is for; CardProblem in words."""
    pj = PJ.load(p)
    sid, vid = doc.get("subdivision"), doc.get("building")
    if sid is None and vid is None:
        raise CardProblem("name the building version (\"building\": \"B1\") or the subdivision (\"subdivision\": \"S2\") "
                          "the windows are for")
    if sid is not None:
        ref = next((s for s in pj.get("subdivisions") or [] if isinstance(s, dict) and s.get("id") == sid), None)
        if ref is None:
            raise CardProblem(f"the project has no subdivision {sid!r}")
        on = PJ.version_of(ref)
        if vid is not None and vid != on:
            raise CardProblem(f"subdivision {sid} lies on building {on}, not on {vid}")
        vid = on
    try:
        PJ._version(pj, vid)
    except PJ.ProjectError as e:
        raise CardProblem(str(e))
    if not PJ.fixed(pj, vid):
        raise CardProblem(f"building {vid} is not fixed yet: windows are suggested once a subdivision is chosen on it")
    return vid, sid, pj


def options_of(doc: dict) -> list[dict]:
    """The card's sets of windows, each an action: `[{key, action, label, why, windows}]` (a card with `windows` has one,
    `apply` "Apply"; with `options` one per option, `apply_<key>` "Apply <label>"). No checks here."""
    if isinstance(doc.get("options"), list):
        out = []
        for o in doc["options"]:
            if not isinstance(o, dict):
                continue
            key = str(o.get("key"))
            label = _words(o.get("label"), 30) or key
            out.append({"key": key, "action": f"apply_{key.lower()}", "label": label, "why": _words(o.get("why"), 600),
                        "windows": o.get("windows") if isinstance(o.get("windows"), list) else []})
        if len(out) == 1:
            out[0]["action"] = "apply"
        return out
    return [{"key": None, "action": "apply", "label": None, "why": None,
             "windows": doc.get("windows") if isinstance(doc.get("windows"), list) else []}]


def op_of(w: dict) -> dict:
    """W1's `add` step of a suggested window."""
    return {"op": "add", **{k: w.get(k) for k in ("floor", "side", "line", "from", "to")},
            "sill_m": w.get("sill_m"), "head_m": w.get("head_m")}


def problems(p, doc) -> list[str]:
    """`validate_card` of the part `windows`: the card's problems in words (none: it may be posted, or applied now)."""
    from . import windows as W
    if not isinstance(doc, dict):
        return ["a windows card is a JSON object {building or subdivision, windows: [...]} (see your rules)"]
    out = [f"unknown key {k!r} (a windows card has {', '.join(DOC_KEYS)})" for k in doc if k not in DOC_KEYS]
    has_w, has_o = "windows" in doc, "options" in doc
    if has_w == has_o:
        out.append("give the windows either as \"windows\": [...] or as \"options\": [{key, label, windows}], one of them")
        return out
    if has_o and (not isinstance(doc["options"], list) or not 1 <= len(doc["options"]) <= MAX_OPTIONS):
        out.append(f"\"options\" is a list of 1 to {MAX_OPTIONS} options, each {{key, label, windows}}")
        return out
    if has_w and not isinstance(doc["windows"], list):
        out.append("\"windows\" is a list of windows")
        return out
    for k in ("title", "why"):
        if doc.get(k) is not None and not isinstance(doc[k], str):
            out.append(f"{k} is words (a string)")
    job = doc.get("job")
    if job is not None:
        if not isinstance(job, str) or not JOB_RE.match(job):
            out.append(f"job names a job of this project, such as J7 (not {job!r})")
        else:
            from . import jobs as J
            if not (J.job_dir(p, job) / "job.json").is_file():
                out.append(f"the project has no job {job}")
    try:
        vid, sid, pj = place(p, doc)
    except CardProblem as e:
        out.append(str(e))
        return out
    building = W._building(pj, vid)
    now = W.load(p, vid)
    named_in = _sub_on(pj, vid, sid)          # the subdivision whose apartments a window's `apartment` names
    units_of: dict = {}
    seen_keys = set()
    for o in (doc["options"] if has_o else [None]):
        if o is not None:
            if not isinstance(o, dict):
                out.append("an option is {key, label, windows}")
                continue
            out += [f"option {o.get('key')}: unknown key {k!r} (an option has {', '.join(OPTION_KEYS)})"
                    for k in o if k not in OPTION_KEYS]
            key = o.get("key")
            if not isinstance(key, str) or not OPTION_RE.match(key):
                out.append(f"an option's key is a short name of letters and digits, such as A (not {key!r})")
                continue
            if key.lower() in seen_keys:
                out.append(f"option {key} is given twice")
                continue
            seen_keys.add(key.lower())
            wins = o.get("windows")
            if not isinstance(wins, list):
                out.append(f"option {key}: \"windows\" is a list of windows")
                continue
            at = f"option {key}, "
        else:
            wins, at = doc["windows"], ""
        if not wins:
            out.append(f"{at}no window: suggest at least one")
            continue
        if len(wins) > MAX_WINDOWS:
            out.append(f"{at}more than {MAX_WINDOWS} windows on one card")
            continue
        cur = {"windows": now["windows"], "next": now["next"]}
        for n, w in enumerate(wins, start=1):
            here = f"{at}window {n}"
            if not isinstance(w, dict):
                out.append(f"{here}: a window is {{floor, side, line, from, to}} in the building's grid")
                continue
            bad = [k for k in w if k not in WIN_KEYS]
            if bad:
                out.append(f"{here}: unknown key {bad[0]!r} (a window has {', '.join(WIN_KEYS)})")
                continue
            miss = [k for k in ("floor", "side", "line", "from", "to") if k not in w]
            if miss:
                out.append(f"{here}: {', '.join(miss)} missing (a window is {{floor, side, line, from, to}} in the building's grid)")
                continue
            for k in ("apartment", "room", "why"):
                if w.get(k) is not None and not isinstance(w[k], str):
                    out.append(f"{here}: {k} is words (a string)")
            try:
                r = W.apply_ops(building, cur, [op_of(w)], "check")
            except W.WindowError as e:
                out.append(f"{here}: {e}")
                continue
            cur = {"windows": r["windows"], "next": r["next"]}
            if isinstance(w.get("apartment"), str) and w["apartment"].strip() and named_in:
                f = int(w["floor"])
                if f not in units_of:
                    units_of[f] = _units(p, named_in, f)
                on = _apartment_of(units_of[f], w)
                if units_of[f] and w["apartment"].strip() not in on:
                    out.append(f"{here}: it lies on the facade of {' and '.join(on) if on else 'no apartment'} in {named_in}, "
                               f"not of {w['apartment'].strip()}")
    return out


def _floor_words(fs: list[int]) -> str:
    fs = sorted(set(fs))
    if len(fs) == 1:
        return f"floor {fs[0]}"
    return "floors " + ", ".join(str(f) for f in fs[:-1]) + f" and {fs[-1]}"


def _win_words(w: dict) -> str:
    who = " ".join(x for x in (w.get("apartment"), w.get("room")) if isinstance(x, str) and x.strip())
    width = f"{(int(w['to']) - int(w['from'])) * G:.3f}".rstrip("0").rstrip(".")
    return f"{who + ' ' if who else ''}{width} m".strip()


def content(p, doc) -> dict:
    """`card_content`: the title, the words and the actions (Apply, or Apply <option> per option)."""
    opts = options_of(doc)
    floors = [int(w["floor"]) for o in opts for w in o["windows"] if isinstance(w, dict) and isinstance(w.get("floor"), int)]
    n = max((len(o["windows"]) for o in opts), default=0)
    title = _words(doc.get("title"), 120)
    if not title:
        what = f"{n} window{'s' if n != 1 else ''}" if len(opts) == 1 else "windows"
        fw = _floor_words(floors) if floors else "the facade"
        title = f"{doc['job']} suggests {what} for {fw}" if isinstance(doc.get("job"), str) else f"{what[0].upper()}{what[1:]} suggested for {fw}"
        if len(opts) > 1:
            title += f": {', '.join(o['label'] for o in opts)}"
    lines = []
    if _words(doc.get("why"), 600):
        lines.append(_words(doc.get("why"), 600))
    for o in opts:
        ws = [w for w in o["windows"] if isinstance(w, dict)]
        listed = "; ".join(_win_words(w) for w in ws[:12]) + ("; ..." if len(ws) > 12 else "")
        head = f"{o['label'][0].upper()}{o['label'][1:]}: " if o["label"] else ""
        cnt = f"{len(ws)} window{'s' if len(ws) != 1 else ''}"
        lines.append(f"{head}{cnt} ({listed})." + (f" {o['why']}" if o["why"] else ""))
    lines.append("Nothing is placed before you click Apply; Ctrl+Z on the canvas takes it back.")
    actions = [{"key": o["action"], "label": "Apply" if len(opts) == 1 else f"Apply {o['label']}"[:40]} for o in opts]
    return {"title": title, "text": "\n".join(lines), "actions": actions}


def action(p, doc, act: str, card: str) -> dict:
    """`card_action`, on the architect's click only (`extend.cards` checked the card again just before): the option's windows as
    one step of W1, all or none, each recorded `by: {card}`."""
    from . import windows as W
    o = next((x for x in options_of(doc) if x["action"] == act), None)
    if o is None:
        raise CardProblem(f"the card has no action {act!r}")
    vid, _sid, _pj = place(p, doc)
    r = W.edit(p, vid, [op_of(w) for w in o["windows"]], by={"card": card})
    ids = r.get("done") or []
    floors = sorted({int(w["floor"]) for w in o["windows"]})
    span = (ids[0] if len(ids) == 1 else f"{ids[0]} to {ids[-1]}") if ids else ""
    return {"words": f"placed {len(ids)} window{'s' if len(ids) != 1 else ''} on {_floor_words(floors)} of {vid}"
                     + (f" ({span})" if span else "") + ".", "ids": ids}


# ------------------------------------------------------------------------------------------------ the picture --

def _sub_on(pj: dict, vid: str, sid: str | None) -> str | None:
    """The subdivision whose apartments the picture draws: the card's, else the current one when on the version, else
    the newest on it."""
    if sid:
        return sid
    cur = pj.get("current")
    subs = [s for s in pj.get("subdivisions") or [] if isinstance(s, dict) and PJ.version_of(s) == vid]
    if any(s.get("id") == cur for s in subs):
        return cur
    return subs[-1]["id"] if subs else None


def _seg(w: dict) -> tuple[tuple[float, float], tuple[float, float]]:
    a, b, line = int(w["from"]) * G, int(w["to"]) * G, int(w["line"]) * G
    return ((a, line), (b, line)) if w["side"] in ("N", "S") else ((line, a), (line, b))


def _designs(p, doc: dict, opt: dict, sid: str | None, floor: int) -> dict:
    """{apartment: design id} drawn under a panel: for a job's option named by a plan letter, that letter's plans of the
    job's apartments on the floor; else the accepted designs of the subdivision."""
    from . import jobs as J
    if not sid:
        return {}
    try:
        apts = {a["id"]: a.get("floor") for a in PJ.apartments(p, sid)}
    except Exception:   # noqa: BLE001
        return {}
    job, key = doc.get("job"), opt.get("key")
    if isinstance(job, str) and isinstance(key, str) and re.fullmatch(r"[A-C]", key):
        out = {}
        for apt, ks in J.plan_letters(p, job).items():
            if key in ks and apts.get(apt) == floor - 1:
                out[apt] = f"{job}/{apt}/{key}"
        if out:
            return out
    return {a: d for a, d in (PJ.accepted_of(p, sid) or {}).items() if apts.get(a) == floor - 1}


def picture(p, doc) -> bytes | None:
    """`card_picture`: one small panel per option and floor (at most `MAX_PANELS`), each cropped to the suggested windows
    with the rooms around them (`AROUND_M`, at least `CROP_M`): the floor's outline, cores, halls and apartments with their
    ids and the rooms of the plans shown, the version's windows on that floor in grey, the
    suggested ones in clay and numbered, a 1 m bar. Matplotlib's object interface (Agg), as the sketches' pictures."""
    from matplotlib.backends.backend_agg import FigureCanvasAgg
    from matplotlib.figure import Figure
    from matplotlib.patches import PathPatch
    from matplotlib.path import Path as MPath
    from shapely.geometry import box as _box

    from . import sketch as SK
    from . import windows as W
    vid, sid, pj = place(p, doc)
    sid = _sub_on(pj, vid, sid)
    building = W._building(pj, vid)
    contours, cores = SK.building_of(p, sid) if sid else ([], [])
    if not contours:
        contours = [g for g in (SK._poly([s.get("points") or []]) for s in building.get("shapes") or []
                                if isinstance(s, dict) and s.get("kind") == "contour") if g is not None]
    given = W.load(p, vid)["windows"]
    panels = []
    opts = options_of(doc)
    for o in opts:
        ws = [w for w in o["windows"] if isinstance(w, dict)]
        for f in sorted({int(w["floor"]) for w in ws}):
            panels.append((o, f, [w for w in ws if int(w["floor"]) == f]))
    panels = panels[:MAX_PANELS]
    if not panels or not contours:
        return None
    # one crop for every panel: the suggested windows with the rooms around them (AROUND_M), at least CROP_M, inside
    # the building's outline with a margin
    xs = [c for g in contours for c in (g.bounds[0], g.bounds[2])]
    ys = [c for g in contours for c in (g.bounds[1], g.bounds[3])]
    m = 2.4                                  # room for the numbers outside the facade
    bx0, bx1, by0, by1 = min(xs) - m, max(xs) + m, min(ys) - m, max(ys) + m
    pts = [q for _o, _f, ws in panels for w in ws for q in _seg(w)]
    x0, x1 = min(q[0] for q in pts) - AROUND_M, max(q[0] for q in pts) + AROUND_M
    y0, y1 = min(q[1] for q in pts) - AROUND_M, max(q[1] for q in pts) + AROUND_M

    def widen(a, b, lo, hi, need):
        if b - a < need:
            c = (a + b) / 2
            a, b = c - need / 2, c + need / 2
        if a < lo:
            a, b = lo, min(hi, lo + max(b - a, 0))
        if b > hi:
            a, b = max(lo, hi - (b - a)), hi
        return max(a, lo), min(b, hi)

    x0, x1 = widen(x0, x1, bx0, bx1, CROP_M[0])
    y0, y1 = widen(y0, y1, by0, by1, CROP_M[1])
    crop = _box(x0, y0, x1, y1)
    w_m, h_m = x1 - x0, y1 - y0
    scale = PANEL_PX / max(w_m, h_m)
    pw, ph, head = w_m * scale, h_m * scale, 64.0
    dpi = 100
    pt = 72 / dpi                            # points per pixel
    fig = Figure(figsize=(pw / dpi, len(panels) * (ph + head) / dpi), dpi=dpi)
    FigureCanvasAgg(fig)
    fig.patch.set_facecolor("white")
    total = len(panels) * (ph + head)
    font = max(12.0, min(26.0, 0.62 * scale * pt))      # read at about a third of its size in the chat
    for k, (o, floor, ws) in enumerate(panels):
        bottom = 1 - ((k + 1) * (ph + head)) / total
        ax = fig.add_axes((0, bottom, 1, ph / total))
        ax.set_xlim(x0, x1)
        ax.set_ylim(y1, y0)                  # y downwards, as on the canvas
        ax.set_aspect("equal", adjustable="datalim")
        ax.axis("off")

        def patch(g, **kw):
            if g is None or g.is_empty:
                return
            for poly in getattr(g, "geoms", [g]):
                if not hasattr(poly, "exterior"):
                    continue
                verts, codes = [], []
                for ring in [poly.exterior, *poly.interiors]:
                    cs = list(ring.coords)
                    verts += cs
                    codes += [MPath.MOVETO] + [MPath.LINETO] * (len(cs) - 2) + [MPath.CLOSEPOLY]
                ax.add_patch(PathPatch(MPath(verts, codes), **kw))

        for g in contours:
            patch(g, facecolor="#f4f4f2", edgecolor="#9a9a96", linewidth=1.0)
        for g in cores:
            patch(g, facecolor="#d9d9d6", edgecolor="#8a8a86", linewidth=0.8)
        if sid:
            for g in SK.corridors_of(p, sid, floor - 1):
                patch(g, facecolor="#e6e6e3", edgecolor="#a5a5a1", linewidth=0.6)
            designs = _designs(p, doc, o, sid, floor)
            for apt, g in SK.units_of(p, sid, floor - 1).items():
                patch(g, facecolor="#fbfaf7", edgecolor="none")
                for r in SK.design_rooms(p, designs.get(apt)):
                    rg = SK._poly(r.get("rings"))
                    patch(rg, facecolor=SK.ROOM_COLOUR.get(r.get("type"), SK.OTHER_ROOM), edgecolor="#6f6a62", linewidth=0.5)
                patch(g, facecolor="none", edgecolor="#2b2925", linewidth=1.4)
                vis = g.intersection(crop)
                if not vis.is_empty and vis.area > 0.5:
                    c = vis.representative_point()
                    ax.text(c.x, c.y, apt, fontsize=font, ha="center", va="center", color="#1d1b18", fontweight="bold",
                            bbox={"boxstyle": "round,pad=0.15", "facecolor": "white", "edgecolor": "none", "alpha": 0.75})
        for w in given:
            if w.get("floor") == floor:
                (ax_, ay), (bx_, by_) = _seg(w)
                ax.plot([ax_, bx_], [ay, by_], color=GIVEN, linewidth=max(2.5, 0.22 * scale * pt), solid_capstyle="butt")
        for n, w in enumerate(ws, start=1):
            (ax_, ay), (bx_, by_) = _seg(w)
            ax.plot([ax_, bx_], [ay, by_], color=SUGGESTED, linewidth=max(4.0, 0.42 * scale * pt), solid_capstyle="butt")
            mx, my = (ax_ + bx_) / 2, (ay + by_) / 2
            off = 1.25
            dx, dy = {"N": (0, off), "S": (0, -off), "E": (off, 0), "W": (-off, 0)}[w["side"]]
            ax.text(mx + dx, my + dy, str(n), fontsize=font, ha="center", va="center", color="white", fontweight="bold",
                    bbox={"boxstyle": "circle,pad=0.18", "facecolor": SUGGESTED, "edgecolor": "none"})
        bx, by = x0 + 0.5, y1 - 0.6
        ax.plot([bx, bx + 1.0], [by, by], color="black", linewidth=4)
        ax.text(bx + 1.25, by, "1 m", fontsize=font * 0.85, ha="left", va="center", color="#55524c")
        label = (f"{o['label']} · " if o["label"] and len(opts) > 1 else "") + f"floor {floor} · {len(ws)} suggested"
        label += " in clay, yours in grey" if k == 0 else ""
        fig.text(0.01, bottom + ph / total + 0.5 * head / total, label, fontsize=24, ha="left", va="center", color="#3b3833")
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=dpi, facecolor="white")
    return buf.getvalue()


# ------------------------------------------------------------------------------------------ a job's suggestions --

def _ledger_file(p) -> Path:
    return Path(p) / "windows" / LEDGER


def ledger(p) -> dict:
    d = PJ.read_json(_ledger_file(p))
    if not isinstance(d, dict) or not isinstance(d.get("jobs"), dict):
        d = {"format": LEDGER_FORMAT, "jobs": {}}
    return d


def job_card_doc(p, jid: str, sug: dict, sid: str, floor: int) -> dict:
    """The card of job `jid`'s suggestions on one floor: one option per plan letter that suggests windows there."""
    by: dict = {}
    for x in sug["windows"]:
        if x["op"]["floor"] == floor:
            w = {k: x["op"][k] for k in ("floor", "side", "line", "from", "to", "sill_m", "head_m")}
            w["apartment"] = x["apartment"]
            if x.get("room"):
                w["room"] = x["room"]
            if x.get("why"):
                w["why"] = x["why"]
            by.setdefault(x["letter"], []).append(w)
    opts = []
    for k in sorted(by):
        apts = sorted({w["apartment"] for w in by[k]})
        whys = [(a, sug["why"][f"{a}/{k}"].strip()) for a in apts if sug["why"].get(f"{a}/{k}")]
        why = " ".join(f"{a}: {s}" + ("" if s.endswith((".", "!", "?")) else ".") for a, s in whys)
        opts.append(dict({"key": k, "label": f"plan {k}", "windows": by[k]}, **({"why": why[:600]} if why else {})))
    return {"subdivision": sid, "job": jid, "options": opts}


def ensure_job_cards(p) -> list[str]:
    """The cards of the jobs with the option `place` that ended done and were not looked at yet: one card per floor of
    their suggestions (`window_jobs.suggestions`, each window checked there), posted as a card of the part `windows`
    (`extend.cards.take`, under no turn; the chat shows it at the job's end). A suggestion left out, and a card the
    part refuses, are kept in the ledger's `problems`. Returns the new cards' ids. Writes only the ledger and the
    cards."""
    from . import jobs as J
    from . import queue as Q
    from . import window_jobs as WJ
    from . import cards as PC
    p = Path(p)
    new: list[str] = []
    with _LOCK:
        led = ledger(p)
        changed = False
        for jid in J.job_ids(p):
            if jid in led["jobs"]:
                continue
            job = Q.load(J.job_dir(p, jid) / "job.json") or {}
            if J.windows_of(job) != "place" or job.get("kind") not in J.WINDOWS_KINDS:
                continue
            st = Q.read_status(J.job_dir(p, jid)) or {}
            if st.get("state") != "done":
                continue
            sug = WJ.suggestions(p, jid)
            entry = {"at": PJ.now(), "finished": st.get("finished"), "cards": {}, "windows": len(sug["windows"]),
                     "problems": list(sug["problems"])}
            sid = job.get("subdivision")
            for floor in sorted({x["op"]["floor"] for x in sug["windows"]}):
                doc = job_card_doc(p, jid, sug, sid, floor)
                try:
                    cid = PC.take(p, {"part": "windows", "card": doc}, None)
                except PC.CardError as e:
                    entry["problems"].append(f"floor {floor}: the card could not be posted: {e}")
                    continue
                entry["cards"][str(floor)] = cid
                new.append(cid)
            led["jobs"][jid] = entry
            changed = True
        if changed:
            PJ.write_json(_ledger_file(p), led)
    return new


def job_cards(p) -> list[dict]:
    """The cards of the jobs' suggestions for the page: the part card with `job`, `floor` and `at` (the job's end)."""
    from . import cards as PC
    ensure_job_cards(p)
    out = []
    for jid, e in ledger(p)["jobs"].items():
        for f, cid in (e.get("cards") or {}).items():
            v = PC.view(p, cid)
            if v is not None:
                out.append(dict(v, job=jid, floor=int(f), at=e.get("finished") or e.get("at")))
    out.sort(key=lambda c: (c.get("at") or "", c["floor"]))
    return out


# --------------------------------------------------------------------------------- the view and the events --

def _m(k: int) -> str:
    s = f"{k * G:.3f}".rstrip("0").rstrip(".")
    return s if s not in ("-0", "") else "0"


def _apartment_of(units: list, w: dict) -> list[str]:
    """The apartments a window borders (the cell behind each of its modules), from the floor's units `[(id, rings)]`."""
    from . import windows as W
    out = []
    for k in range(int(w["from"]), int(w["to"])):
        side, line = w["side"], int(w["line"])
        i, j = {"S": (k, line), "N": (k, line - 1), "W": (line, k), "E": (line - 1, k)}[side]
        cx, cy = (i + 0.5) * G, (j + 0.5) * G
        for aid, rings in units:
            if any(W._in_ring(cx, cy, r) for r in rings) and aid not in out:
                out.append(aid)
    return out


def _units(p, sid: str | None, floor: int) -> list:
    if not sid:
        return []
    try:
        sub = PJ.subdivision(p, sid)
    except PJ.ProjectError:
        return []
    ids = {(a.get("floor"), a.get("unitId")): a.get("id") for a in sub.get("apartments") or [] if isinstance(a, dict)}
    out = []
    for fl in sub.get("floors") or []:
        if isinstance(fl, dict) and fl.get("floor") == floor - 1:
            for u in fl.get("units") or []:
                aid = ids.get((floor - 1, u.get("id")))
                if aid:
                    out.append((aid, [[(float(q["x"]), float(q["y"])) for q in r] for r in u.get("rings") or []]))
    return out


def _height(v, setting: float) -> str:
    return f"{v:.2f} m" if isinstance(v, (int, float)) else f"{setting:.2f} m (the setting)"


def _by(b) -> str:
    if AR.is_architect(b):
        return "the architect"
    if b == "auto":
        return "the automatic placement (AP66)"
    if isinstance(b, dict) and b.get("card"):
        return f"the architect's Apply on card {b['card']}"
    return str(b)


def view_text(p) -> str:
    """`view/windows.md`: per building version that is fixed, the facade stretches and the windows per floor in plain
    lines, then the windows cards and their state."""
    from . import windows as W
    from . import cards as PC
    p = Path(p)
    pj = PJ.load(p)
    sill, head = W._heights()
    cur_v = PJ.current_version(pj)
    L = ["# Windows", "",
         "The architect draws windows on the facade of a building version (decision AP61): every subdivision of the version shows "
         "them, each floor its own. You never place windows: when they ask you to suggest some, post a card with the desk "
         "verb `card windows` (your rules, \"Windows\"); only their click on Apply places them, Ctrl+Z on the canvas takes "
         "them back. Jobs ignore windows unless they ask (the job option `windows`).", "",
         "The grid of the windows: a window lies on a facade side `N` (facing larger y), `S` (smaller y), `E` (larger x) "
         "or `W` (smaller x), on grid line `line` (y for N and S, x for E and W), from `from` to `to` along it; grid index "
         "k is k * 0.625 m in the canvas's metres. A window goes on one facade stretch below, from one module to its whole "
         f"length; heights null take the settings (sill {sill:.2f} m, head {head:.2f} m).", ""]
    for v in PJ.versions(pj):
        vid = v["id"]
        if not PJ.fixed(pj, vid):
            continue
        b = v.get("building") or {}
        subs = [s["id"] for s in pj.get("subdivisions") or [] if isinstance(s, dict) and PJ.version_of(s) == vid]
        sid = _sub_on(pj, vid, None)
        L.append(f"## Building {vid}" + (" (the canvas's)" if vid == cur_v else "")
                 + f": subdivisions {', '.join(subs)}; apartments named from {sid}")
        L.append("")
        st = W.stretches(b)
        L.append("Facade stretches (the same on every floor): " + "; ".join(
            f"{s['side']} {s['line']} from {s['from']} to {s['to']} ({_m(s['to'] - s['from'])} m)" for s in st) + ".")
        L.append("")
        wins = W.load(p, vid)["windows"]
        for f in range(1, W._floors(b) + 1):
            fw = [w for w in wins if w.get("floor") == f]
            if not fw:
                L.append(f"Floor {f}: no windows.")
                continue
            L.append(f"Floor {f}: {len(fw)} window{'s' if len(fw) != 1 else ''}.")
            units = _units(p, sid, f)
            for w in fw:
                apts = _apartment_of(units, w)
                L.append(f"- {w['id']}: {w['side']} {w['line']} from {w['from']} to {w['to']} "
                         f"({_m(int(w['to']) - int(w['from']))} m wide)"
                         + (f", {' and '.join(apts)}" if apts else "")
                         + f", sill {_height(w.get('sill_m'), sill)}, head {_height(w.get('head_m'), head)}; "
                           f"by {_by(w.get('by'))} {w.get('at') or ''}".rstrip())
        L.append("")
    cards = [(cid, c) for cid, c in PC.load(p)["cards"].items() if c.get("part") == "windows"]
    L.append("## Windows cards")
    L.append("")
    if not cards:
        L.append("None yet.")
    for cid, c in cards:
        a = c.get("acted") or {}
        state = c.get("state")
        how = ("open, waiting for the architect" if state == "open" else
               f"{a.get('label')} by the architect {a.get('at')}: {a.get('words') or ''}".strip() if state == "done" else
               f"Not now by the architect {a.get('at')}")
        L.append(f"- {cid}: {c.get('title')} ({how})")
    L.append("")
    return "\n".join(L)


def write_view(p, view_dir) -> list[str]:
    ensure_job_cards(p)
    f = Path(view_dir) / "windows.md"
    f.parent.mkdir(parents=True, exist_ok=True)
    text = view_text(p)
    if not f.is_file() or f.read_text(encoding="utf-8") != text:
        f.write_text(text, encoding="utf-8", newline="\n")
    return ["windows.md"]


OP_WORDS = {"add": "placed", "move": "moved or resized", "set": "changed the heights of", "remove": "removed"}


def events(p, since: str | None) -> list[tuple[str, str]]:
    """The architect's own window steps after `since`, per version, floor and kind ("The architect placed 6 windows on floor 2 of B1"),
    and the cards of the jobs' suggestions made since. Their clicks on the cards are told by `extend.cards`."""
    from . import windows as W
    p = Path(p)
    since = since or ""
    ensure_job_cards(p)
    out: list[tuple[str, str]] = []
    wdir = p / "windows"
    for f in sorted(wdir.glob("B*.json")) if wdir.is_dir() else []:
        vid = f.stem
        groups: dict = {}
        for h in W.load(p, vid)["history"]:
            if not AR.is_architect(h.get("by")) or not (h.get("at") or "") > since:
                continue
            g = groups.setdefault((h.get("floor"), h.get("op")), {"ids": set(), "at": ""})
            g["ids"].add(h.get("id"))
            g["at"] = max(g["at"], h.get("at") or "")
        for (floor, op), g in sorted(groups.items(), key=lambda x: x[1]["at"]):
            n = len(g["ids"])
            out.append((g["at"], f"The architect {OP_WORDS.get(op, op)} {n} window{'s' if n != 1 else ''} on floor {floor} of {vid}."))
        # the runs of the automatic placement (AP66, H164): the architect's clicks and the designs followed (the chat's own
        # runs are told under its replies)
        for r in (W.load(p, vid).get("auto") or {}).get("runs") or []:
            if (r.get("at") or "") > since and not (isinstance(r.get("by"), dict) and r["by"].get("chat")):
                out.append((r["at"], f"{r.get('words')} ({r.get('id')})"))
    for jid, e in ledger(p)["jobs"].items():
        if not (e.get("at") or "") > since:
            continue
        cards = e.get("cards") or {}
        if cards:
            where = ", ".join(f"floor {f} card {c}" for f, c in sorted(cards.items(), key=lambda x: int(x[0])))
            out.append((e["at"], f"{jid} suggested {e.get('windows')} window{'s' if e.get('windows') != 1 else ''} ({where}); "
                                 f"they wait for the architect's Apply or Not now."))
        elif not e.get("problems"):
            out.append((e["at"], f"{jid} suggested no windows."))
        if e.get("problems"):
            n = len(e["problems"])
            out.append((e["at"], f"{jid}: {n} suggestion{'s' if n != 1 else ''} left out ({e['problems'][0]}"
                                 + (", ..." if n > 1 else "") + ")."))
    return out
