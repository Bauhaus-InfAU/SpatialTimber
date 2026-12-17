"""What the studio agent sets up on the architect's screen (the desk verb `ui`): one short, closed list of view commands.

The agent has no hand on the page: every view state lives in the page. This module is the one channel's server side and
holds no copy of the page's state or logic. It checks a file `{commands: [...]}` against the closed list below and the
project (apartments, rooms of the design in use, floors) and against what the page said it shows when the architect sent
the message (the turn's context `ui`: the measures the Performance panel can show), and writes each command's one plain
line for the chat (`words`). The page runs the commands with the functions its own controls call, once, when the turn
has ended (`chat._take_ui`, the turn card `{type: "ui", id, commands}`; the page: `web/src/studio/uiCommands.ts`).

A command only changes what the architect sees. Nothing here changes the project: a later kind of command that does
(criteria, the building, the steps, picking a floor plan or an option) is to come as a card the architect clicks, with its
own entry in `COMMANDS` and its own check; `check` and `words_of` are the two places to extend.

    {"do": "view", "to": "plan" | "3d" | "variants"}
    {"do": "floor", "to": <storey number from 1> | "all"}
    {"do": "zoom", "to": "fit" | "apartments" | "rooms" | "furniture"}
    {"do": "select", "apartments": [ids]} | {"do": "select", "apartment": id, "room": name} | {"do": "select", "none": true}
    {"do": "panel", "panel": "brief" | "options" | "performance" | "chat", "open": true | false, "section": <brief only>}
    {"do": "performance", "measure": id, "on": true | false, "range": [lo, hi]}
    {"do": "options", "show": "tiles" | "table"}
    {"do": "analysis", "on": true | false, "rule": <a rule of the newest compliance table> | "all"}
"""
from __future__ import annotations

from pathlib import Path

from . import project as PJ

COMMANDS = ("view", "floor", "zoom", "select", "panel", "performance", "options", "analysis")
VIEWS = ("plan", "3d", "variants")
ZOOMS = ("fit", "apartments", "rooms", "furniture")
PANELS = ("brief", "options", "performance", "chat")
SECTIONS = ("building", "programme", "criteria", "strategies")      # the sections of the Design Brief, as the page has them
LOOKS = ("tiles", "table")
MAX_COMMANDS = 12
MAX_SELECT = 60
MAX_MEASURES = 40
MAX_INTERIORS = 30
# a step's state as the page's Run bar has it (studio/pipeline.ts `StepState`), and its words for the agent
STEP_STATES = {"none": "not made", "done": "up to date", "gaps": "made, with gaps", "stale": "out of date",
               "needs": "needs the building", "wait": "waiting", "run": "running", "stopped": "stopped", "failed": "failed",
               "busy": "busy"}

VIEW_WORDS = {"plan": "Switched to the plan", "3d": "Switched to 3D", "variants": "Switched to the variants"}
PANEL_NAMES = {"brief": "the Design Brief", "options": "the Options panel", "performance": "the Performance panel", "chat": "the chat"}
SECTION_NAMES = {"building": "Building", "programme": "Programme", "criteria": "Criteria", "strategies": "Strategies"}


# ------------------------------------------------------------------------------------ what the page said it shows --

def _num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and abs(v) != float("inf")


def clean_screen(raw) -> dict | None:
    """The page's `ui` of a message's context, kept only where it is of the expected form (anything else is dropped):
    {view, floor, floors, zoom, panels {brief, options, performance, chat}, options, measure, range, measures [{id, name,
    lo, hi, unit}], plans {count, in_use}, steps {floor, apartments, walls}, interiors {apartment, designs [{id,
    in_use}]}}; the last three are what a `change` card needs to name (`changecmd.py`). None when the page sent none."""
    if not isinstance(raw, dict):
        return None
    out: dict = {}
    if raw.get("view") in VIEWS:
        out["view"] = raw["view"]
    fl = raw.get("floor")
    if fl == "all" or (isinstance(fl, int) and not isinstance(fl, bool) and 1 <= fl <= 200):
        out["floor"] = fl
    if isinstance(raw.get("floors"), int) and not isinstance(raw.get("floors"), bool) and 1 <= raw["floors"] <= 200:
        out["floors"] = raw["floors"]
    if raw.get("zoom") in ZOOMS[1:]:
        out["zoom"] = raw["zoom"]
    if isinstance(raw.get("panels"), dict):
        out["panels"] = {k: bool(raw["panels"].get(k)) for k in PANELS}
    if raw.get("options") in LOOKS:
        out["options"] = raw["options"]
    ms = []
    for m in raw.get("measures") if isinstance(raw.get("measures"), list) else []:
        if not isinstance(m, dict) or not isinstance(m.get("id"), str) or not m["id"].strip() or len(ms) >= MAX_MEASURES:
            continue
        x = {"id": m["id"].strip()[:80], "name": " ".join(str(m.get("name") or m["id"]).split())[:80]}
        if _num(m.get("lo")) and _num(m.get("hi")):
            x["lo"], x["hi"] = m["lo"], m["hi"]
        if isinstance(m.get("unit"), str) and m["unit"].strip():
            x["unit"] = " ".join(m["unit"].split())[:80]
        if x["id"] not in {y["id"] for y in ms}:
            ms.append(x)
    if ms:
        out["measures"] = ms
    if isinstance(raw.get("measure"), str) and raw["measure"].strip():
        out["measure"] = raw["measure"].strip()[:80]
        r = raw.get("range")
        if isinstance(r, list) and len(r) == 2 and all(_num(v) for v in r):
            out["range"] = [r[0], r[1]]
    an = raw.get("analysis")      # the compliance table shown on the plan: {on, document, rule (None: all rules)}
    if isinstance(an, dict) and isinstance(an.get("on"), bool):
        out["analysis"] = {"on": an["on"]}
        if an["on"]:
            out["analysis"]["document"] = " ".join(str(an.get("document") or "").split())[:120]
            out["analysis"]["rule"] = " ".join(an["rule"].split())[:40] if isinstance(an.get("rule"), str) and an["rule"].strip() else None
    from . import changecmd as CC
    plans = CC.clean_plans(raw.get("plans"))    # the generated floor plans the Options panel lists (for a `change` card)
    if plans:
        out["plans"] = plans
    if isinstance(raw.get("steps"), dict) and all(raw["steps"].get(k) in STEP_STATES for k in CC.STEPS):
        out["steps"] = {k: raw["steps"][k] for k in CC.STEPS}
    its = raw.get("interiors")
    if isinstance(its, dict) and isinstance(its.get("apartment"), str) and isinstance(its.get("designs"), list):
        ds = [{"id": d["id"][:80], "in_use": d.get("in_use") is True} for d in its["designs"]
              if isinstance(d, dict) and isinstance(d.get("id"), str) and d["id"].strip()][:MAX_INTERIORS]
        if ds:
            out["interiors"] = {"apartment": its["apartment"][:40], "designs": ds}
    return out or None


def _n(v) -> str:
    return f"{v:.3g}" if isinstance(v, float) else str(v)


def screen_lines(screen: dict | None) -> list[str]:
    """The prompt's lines for what the architect's screen shows (after the Canvas line): one for the view, one for the measures
    the Performance panel can show. Empty when the page sent nothing."""
    if not screen:
        return []
    bits = []
    if screen.get("view"):
        bits.append({"plan": "the plan", "3d": "the 3D view", "variants": "the variants"}[screen["view"]])
    if screen.get("floor") is not None:
        of = f" of {screen['floors']}" if screen.get("floors") else ""
        bits.append("all floors" if screen["floor"] == "all" else f"floor {screen['floor']}{of}")
    elif screen.get("floors"):
        bits.append(f"{screen['floors']} floors")
    if screen.get("zoom"):
        bits.append(f"zoom level {screen['zoom']}")
    line = "Screen: " + ", ".join(bits) if bits else "Screen:"
    if screen.get("panels"):
        names = {"brief": "Design Brief", "options": "Options", "performance": "Performance", "chat": "chat"}
        on = [names[k] for k in PANELS if screen["panels"].get(k)]
        line += f"; open panels: {', '.join(on) if on else 'none'}"
    if screen.get("options"):
        line += f"; Options listed as {'a table' if screen['options'] == 'table' else 'tiles'}"
    if screen.get("measure"):
        r = screen.get("range")
        line += f"; Performance shows {screen['measure']}" + (f" between {_n(r[0])} and {_n(r[1])}" if r else "")
    else:
        line += "; no measure shown"
    an = screen.get("analysis")
    if an:      # the compliance table on the plan (the `analysis` command, or the card's switch)
        line += (f"; the plan shows the compliance with \"{an.get('document')}\" ({'rule ' + an['rule'] if an.get('rule') else 'all rules'})"
                 if an["on"] else "; no compliance shown on the plan")
    out = [line + "."]
    if screen.get("measures"):
        def one(m):
            span = f"{_n(m['lo'])} to {_n(m['hi'])}" + (f" {m['unit']}" if m.get("unit") else "") if "lo" in m else "values not read yet"
            return f"{m['id']} \"{m['name']}\" ({span})"
        late = any("lo" not in m for m in screen["measures"])
        out.append("Measures the Performance panel can show: " + "; ".join(one(m) for m in screen["measures"]) + "."
                   + (" A measure without values here has them once the Performance panel is open." if late else ""))
    if screen.get("steps"):
        out.append("Steps: " + ", ".join(f"{k.capitalize()} {STEP_STATES[v]}" for k, v in screen["steps"].items()) + ".")
    pl = screen.get("plans")
    if pl:
        out.append(f"Floor plans the Options panel lists: {pl['count']} generated, best first"
                   + (f"; rank {pl['in_use']} is in use." if pl.get("in_use") else "; none of them is in use." if pl["count"] else "."))
    its = screen.get("interiors")
    if its:
        out.append(f"Interiors the Options panel lists for {its['apartment']}: "
                   + ", ".join(d["id"] + (" (in use)" if d["in_use"] else "") for d in its["designs"]) + ".")
    return out


def screen_of(p) -> dict | None:
    """What the page showed when the architect sent the message of the turn that runs (else of the last turn): the context's
    `ui` as stored in chat/chat.json. For the desk tool's process, which sees no page."""
    doc = PJ.read_json(Path(p) / "chat" / "chat.json") or {}
    turns = [t for t in doc.get("turns") or [] if isinstance(t, dict) and "user" in t]
    t = next((x for x in reversed(turns) if x.get("state") == "running"), turns[-1] if turns else None)
    return ((t or {}).get("context") or {}).get("ui")


# ----------------------------------------------------------------------------------------------------- the check --

def _floors(p) -> int:
    """The storeys of the building version the subdivision in use is on (1 when it cannot be read)."""
    try:
        doc = PJ.load(p)
        sid = PJ.in_use(doc)["subdivision"]
        ref = next((s for s in doc.get("subdivisions") or [] if isinstance(s, dict) and s.get("id") == sid), None)
        vid = PJ.version_of(ref) if ref else PJ.in_use(doc).get("building")
        b = next((v.get("building") or {} for v in PJ.versions(doc) if v["id"] == vid), {})
        return max(1, int(((b or {}).get("program") or {}).get("floors") or 1))
    except Exception:   # noqa: BLE001
        return 1


def _rooms(p, sid: str, apt: str) -> tuple[str | None, list[dict]]:
    """(the design in use of `apt`, its rooms [{key, name}])."""
    design = (PJ.accepted_of(p, sid) or {}).get(apt)
    if not design:
        return None, []
    from . import sketch as SK
    return design, [{"key": r.get("key"), "name": r.get("name") or r.get("key")} for r in SK.design_rooms(p, design) if r.get("key")]


def tables_of(p, cards: list | None = None) -> list[dict]:
    """The compliance tables an `analysis` command can show, oldest first (the page shows the newest): [{id, document,
    rules (the rules that were checked), stale}]. `cards`: the conversation's cards as the chat holds them now (a
    turn being taken); None: read from chat/chat.json, and after them the `comply` files that wait in the outbox for
    the turn's end (the desk tool: the table of this turn is not a card yet, `id` None)."""
    from . import comply as CP
    p = Path(p)
    pending = []
    if cards is None:
        doc = PJ.read_json(p / "chat" / "chat.json") or {}
        cards = [c for t in doc.get("turns") or [] if isinstance(t, dict) for c in t.get("cards") or []]
        ob = p / "orchestrator" / "outbox"
        for f in sorted(ob.glob("comply-*.json")) if ob.is_dir() else []:
            d = PJ.read_json(f) or {}
            rules = [CP._clean(r.get("rule"), CP.MAX_RULE) for r in d.get("rules") or [] if isinstance(r, dict) and r.get("criterion")]
            pending.append({"id": None, "document": CP.document_name(p, d.get("document")), "rules": rules, "stale": False})
    out, now = [], None
    for c in cards:
        if not isinstance(c, dict) or c.get("type") != "compliance":
            continue
        now = now or CP.stamp(p)
        out.append({"id": c.get("id"), "document": c.get("document"), "stale": bool(c.get("stamp")) and c["stamp"] != now,
                    "rules": [r["rule"] for r in c.get("rules") or [] if isinstance(r, dict) and r.get("checkable")]})
    return out + pending


def _same(a, b) -> bool:
    return "".join(str(a).lower().split()) == "".join(str(b).lower().split())


def _list(xs) -> str:
    xs = [str(x) for x in xs]
    return xs[0] if len(xs) == 1 else ", ".join(xs[:-1]) + " and " + xs[-1]


def _one(p, c, sid, known, screen, tables=None) -> tuple[dict | None, str | None]:
    """One command checked: (the command as the page gets it, with its `words`; or None and the problem)."""
    if not isinstance(c, dict) or c.get("do") not in COMMANDS:
        got = c.get("do") if isinstance(c, dict) else c
        return None, (f"unknown command {got!r}: ui knows only {', '.join(COMMANDS)}; it changes what the architect sees, never the "
                      "project")
    do = c["do"]
    if do == "view":
        if c.get("to") not in VIEWS:
            return None, f"view: to must be one of {', '.join(VIEWS)}, got {c.get('to')!r}"
        return {"do": do, "to": c["to"], "words": VIEW_WORDS[c["to"]]}, None
    if do == "floor":
        to, n = c.get("to"), _floors(p)
        if to == "all":
            return {"do": do, "to": "all", "words": "Showing all floors"}, None
        if not isinstance(to, int) or isinstance(to, bool) or not 1 <= to <= n:
            return None, f"floor: to must be a floor from 1 to {n} (the storeys of the building in use) or \"all\", got {to!r}"
        return {"do": do, "to": to, "words": f"Showing floor {to}"}, None
    if do == "zoom":
        if c.get("to") not in ZOOMS:
            return None, f"zoom: to must be one of {', '.join(ZOOMS)}, got {c.get('to')!r}"
        to = c["to"]
        return {"do": do, "to": to, "words": "Fitted the plan to the screen" if to == "fit" else f"Zoomed to the {to} level"}, None
    if do == "select":
        if c.get("none") is True:
            return {"do": do, "none": True, "words": "Cleared the selection"}, None
        if not sid:
            return None, "select: no floor plan is in use yet, so there is no apartment to select"
        if c.get("apartment") is not None or c.get("room") is not None:
            apt, room = c.get("apartment"), c.get("room")
            if apt not in known:
                return None, f"select: {apt!r} is not an apartment of subdivision {sid}"
            if not isinstance(room, str) or not room.strip():
                return None, "select: room must be the room's name as the design names it (or use apartments: [ids])"
            design, rooms = _rooms(p, sid, apt)
            if not rooms:
                return None, f"select: {apt} has no design in use, so it has no room to select; select the apartment instead"
            hit = [r for r in rooms if _same(r["name"], room) or _same(r["key"], room)]
            if len(hit) != 1:
                return None, (f"select: {apt} has {'no' if not hit else 'more than one'} room {room!r}; its rooms: "
                              + ", ".join(str(r["name"]) for r in rooms))
            return {"do": do, "apartment": apt, "room": hit[0], "design": design,
                    "words": f"Selected the {hit[0]['name']} of {apt}"}, None
        apts = c.get("apartments")
        if not isinstance(apts, list) or not apts:
            return None, "select: give apartments: [ids], or apartment and room, or none: true"
        if len(apts) > MAX_SELECT:
            return None, f"select: at most {MAX_SELECT} apartments"
        bad = [a for a in apts if a not in known]
        if bad:
            return None, f"select: not an apartment of subdivision {sid}: {', '.join(map(str, bad))}"
        apts = list(dict.fromkeys(apts))
        return {"do": do, "apartments": apts, "words": f"Selected {_list(apts)}" if len(apts) <= 6 else
                f"Selected {len(apts)} apartments"}, None
    if do == "panel":
        pn, op, sec = c.get("panel"), c.get("open"), c.get("section")
        if pn not in PANELS:
            return None, f"panel: panel must be one of {', '.join(PANELS)}, got {pn!r}"
        if not isinstance(op, bool):
            return None, "panel: open must be true or false"
        if sec is not None and (pn != "brief" or sec not in SECTIONS or not op):
            return None, f"panel: section is only for opening the brief, one of {', '.join(SECTIONS)}, got {sec!r}"
        words = f"{'Opened' if op else 'Closed'} {PANEL_NAMES[pn]}" + (f" at {SECTION_NAMES[sec]}" if sec else "")
        return {"do": do, "panel": pn, "open": op, **({"section": sec} if sec else {}), "words": words}, None
    if do == "performance":
        mid, on, rng = c.get("measure"), c.get("on", True), c.get("range")
        if not isinstance(on, bool):
            return None, "performance: on must be true or false"
        if mid is None and not on and rng is None:
            return {"do": do, "measure": None, "on": False, "words": "No measure shown on the plan"}, None
        ms = (screen or {}).get("measures") or []
        m = next((x for x in ms if x["id"] == mid), None)
        if m is None:
            if not ms:
                return None, ("performance: the page listed no measure with this message (the Performance panel has none to show "
                              "yet: no interiors, or the page is an older one)")
            return None, f"performance: no measure {mid!r}; the Performance panel can show: {', '.join(x['id'] for x in ms)}"
        if rng is not None:
            if not on:
                return None, "performance: a range goes with on: true"
            if not (isinstance(rng, list) and len(rng) == 2 and all(_num(v) for v in rng) and rng[0] <= rng[1]):
                return None, "performance: range must be [low, high] in the measure's own values, low first"
            if "lo" not in m:
                return None, f"performance: {mid} has no values yet, so no range can be shown"
            words = f"Showing {m['name']} between {_n(rng[0])} and {_n(rng[1])}"
            return {"do": do, "measure": mid, "on": True, "range": [rng[0], rng[1]], "name": m["name"], "words": words}, None
        return {"do": do, "measure": mid, "on": on, "name": m["name"],
                "words": f"Showing {m['name']} on the plan" if on else f"{m['name']} no longer shown"}, None
    if do == "analysis":
        on, rule = c.get("on", True), c.get("rule")
        if not isinstance(on, bool):
            return None, "analysis: on must be true or false"
        if not on:
            return {"do": do, "on": False, "words": "Compliance no longer shown on the plan"}, None
        ts = tables_of(p, tables)
        if not ts:
            return None, "analysis: there is no compliance table in this conversation yet; judge the design with `comply` first"
        t = ts[-1]
        if t["stale"]:
            return None, (f"analysis: the compliance table of \"{t['document']}\" was made before the last change of the criteria or "
                          "the interiors in use; run `comply` again, then show it")
        if rule in (None, "all"):
            return {"do": do, "on": True, "rule": None, "card": t["id"], "document": t["document"],
                    "words": f"Showing the compliance with \"{t['document']}\" on the plan"}, None
        hit = [r for r in t["rules"] if isinstance(rule, str) and _same(r, rule)]
        if len(hit) != 1:
            return None, (f"analysis: rule must be \"all\" or a rule that was checked in the compliance table of \"{t['document']}\" "
                          f"({', '.join(t['rules']) or 'none was checked'}), got {rule!r}")
        return {"do": do, "on": True, "rule": hit[0], "card": t["id"], "document": t["document"],
                "words": f"Showing rule {hit[0]} of \"{t['document']}\" on the plan"}, None
    look = c.get("show")
    if look not in LOOKS:
        return None, f"options: show must be one of {', '.join(LOOKS)}, got {look!r}"
    return {"do": do, "show": look, "words": f"Options listed as {'a table' if look == 'table' else 'tiles'}"}, None


def check(p, doc, screen: dict | None = None, tables: list | None = None) -> tuple[list[dict], list[str]]:
    """A `ui` file checked: (the commands as the page gets them, each with its `words`; the problems). Nothing is taken
    when one command is refused. `screen`: what the page showed with the turn's message (`screen_of`). `tables`: the
    conversation's cards when a turn is being taken (`tables_of`)."""
    if not isinstance(doc, dict) or not isinstance(doc.get("commands"), list) or not doc["commands"]:
        return [], ["a ui file must be {\"commands\": [...]} with at least one command"]
    if len(doc["commands"]) > MAX_COMMANDS:
        return [], [f"at most {MAX_COMMANDS} commands in one ui file"]
    sid = PJ.current(p)
    known = {a["id"] for a in PJ.apartments(p, sid)} if sid else set()
    out, probs = [], []
    for c in doc["commands"]:
        cmd, why = _one(p, c, sid, known, screen, tables)
        if why:
            probs.append(why)
        else:
            out.append(cmd)
    return ([] if probs else out), probs
