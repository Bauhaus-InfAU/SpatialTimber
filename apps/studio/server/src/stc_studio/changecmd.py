"""What the studio agent offers to change in the project (the desk verb `change`): one short, closed list of changes,
each a card the architect presses.

The rule: looking is free, changing is a click. A view command (`uicmd.py`, the desk verb `ui`) runs by itself when the
turn has ended; a change never does. It arrives under the reply as a card, and nothing of the project changes until the
architect presses Apply on it. The click runs on the page, with the functions the page's own controls call (the Run button, the
Programme's steppers, the Options panel's Apply, the step cards' settings, the Criteria's switches, L on the plan): the
server holds no second copy of that logic. This module checks a file `{changes: [...]}` against the closed list below and
the project, and writes each card's three lines: `title`, `words` (what it does) and `effect` (what it sets off). The card
and its state live with the turn in chat/chat.json (`chat._take_change`, `chat.change_act`); the page:
`web/src/studio/changeCommands.ts`, `web/src/ui/ChangeCards.tsx`.

    {"do": "run", "from": "floor" | "apartments" | "walls"}            the Run button's "Run again from"
    {"do": "run", "steps": "due", "stop_after": "floor" | "apartments"}  the Run button as it stands (stop_after optional)
    {"do": "building", "storeys": n, "per_core": n, "corridor": m, "mix": {"1r": 30, ...}}   the Programme (any of the four)
    {"do": "floor_plan", "rank": n} | {"do": "floor_plan", "id": "S2" | "<option key>"}       the Options panel's Apply
    {"do": "option", "apartment": id, "design": "J7/F1-02/B"}           an apartment's listed interior put in use
    {"do": "step_setting", "step": "apartments", "sources": {"generated": true}, "tries": n, "collect": n, "redo_unlocked": bool}
    {"do": "step_setting", "step": "walls", "tolerance": n}
    {"do": "criterion", "id": "<line id>", "on": bool} | {"do": "criterion", "id": "<line id>", "value": "9", "number": 1}
        either with "source": {"document": "U3" | "<name>", "rule": "3.2", "words": "<the rule in a few words>"} when the
        change comes from a document (the file may name the `document` once for all its changes); an id of
        `stc.floorplan.extra_checks` (apartment-living-area, no-walk-through-bedroom) the project does not hold yet is
        added to its criteria by the card (the command then carries `add`)
    {"do": "room_type", "row": "type-bedroom" | "Bedroom", "column": "count" | "min_area" | "min_width" | "max_area" | "allowed",
     "apartment": "all" | "1r".."5r", "value": "14"}       one cell of the Criteria's table Room types (`criteria_text`;
                                                            a count with "all" sets the five sizes, "allowed" the type's tick);
        with "source" as a criterion
    {"do": "mix_area", "type": "1r", "min": 35, "target": 38, "max": 40}    the areas of one apartment type of the
        Programme's mix, whole m² (any of the three; min <= target <= max); with "source" as a criterion
    {"do": "lock", "apartments": [ids], "locked": bool}

A criteria card also carries what the page draws beside its three lines: `name` (the criterion's public name), `before`
and `after` (on, off, or the number with its unit), `source` ({document, rule, words}) and `count` (what the change
means for the interiors in use: `comply.count`, real numbers from the stored facts, or the words that it could not be
counted). A room type card and a mix area card carry `name`, `before`, `after` and `source` the same way; a room type
card is a criteria card (it has a count), a mix area card has none (the floor plan is made anew for other areas). The
criteria cards (criterion, room_type) of one file that come from one document are a group (`offer`): the turn carries a
record `{type: "change_group", id, kind: "criteria", title (the document), cards [ids], count}` before them, with the
count of all its changes together and of the archive after them; its mix area cards are a group of their own (`kind:
"mix"`, no count).

A card's states: `open`, `applying` (the page is running it), `applied` (with the outcome in one line), `dismissed`
(Not now), `failed` (with the reason; it can be tried again). `act_state` is the one place that says which step may
follow which, so a card that was applied is never applied twice.

Not in the list (no clean function of the page, or out of scope by decision): the criteria mixers of Floor and
Apartments (lists of chosen criteria that must add up to 100), the outline, the cores, the supports, and every edit of
walls or furniture.
"""
from __future__ import annotations

import re
import time
from pathlib import Path

from . import pipeline as PL
from . import project as PJ

COMMANDS = ("run", "building", "floor_plan", "option", "step_setting", "criterion", "room_type", "mix_area", "lock")
CRITERIA = ("criterion", "room_type")        # the cards that change the criteria: counted, and one group a document
AREA_MIN, AREA_MAX = 10, 400                 # a type's area in the mix, whole m²
STEPS = ("floor", "apartments", "walls")
STOPS = ("floor", "apartments")
SETTING_STEPS = ("apartments", "walls")
SOURCES = ("archive", "stretched", "project", "generated")
STATES = ("open", "applying", "applied", "dismissed", "failed")
ACTS = ("start", "applied", "failed", "dismiss")
MAX_CHANGES = 8
MAX_HELD = 16           # a card group the studio builds from a regulation it holds (`regulations.expand_change`)
MAX_LOCK = 60
STOREYS_MAX = 5              # the structure model's most storeys (the page's MixTab.MAX_STOREYS)
PER_CORE_MAX = 12            # the Programme's steppers (the page's MixTab.LIMITS)
CORRIDOR_MIN = 0.5
CORRIDOR_MAX = 4
CORRIDOR_STEP = 0.125
MAX_WORDS = 300
APPLYING_S = 120             # a card left `applying` this long (the page was closed mid-way) can be tried again

STEP_NAMES = {"floor": "Floor", "apartments": "Apartments", "walls": "Walls"}
SOURCE_NAMES = {"archive": "Archive as drawn", "stretched": "Archive stretched to the outline",
                "project": "This project's designs", "generated": "Layout Generator"}
SUB_RE = re.compile(r"^S[1-9][0-9]*$")
# the fields of a card the page runs (beside do, title, words, effect); everything else of a file is dropped
FIELDS = ("from", "steps", "stop_after", "storeys", "per_core", "corridor", "mix", "rank", "id", "kind", "apartment",
          "design", "step", "sources", "tries", "collect", "redo_unlocked", "tolerance", "on", "value", "index",
          "apartments", "locked", "add", "row", "column", "type", "min", "target", "max")


def _whole(v, lo: int, hi: int) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and lo <= v <= hi


def _num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and abs(v) != float("inf")


def _n(v) -> str:
    return f"{v:g}" if isinstance(v, float) else str(v)


def _list(xs) -> str:
    xs = [str(x) for x in xs]
    return xs[0] if len(xs) == 1 else ", ".join(xs[:-1]) + " and " + xs[-1]


def _on(v: bool) -> str:
    return "on" if v else "off"


# -------------------------------------------------------------------------------- what the project holds now --

def building_now(p) -> dict:
    """The building in use and what a change of it starts: {version, fixed, next (the version a first change starts when
    it is fixed), program {floors, apartmentsPerCore, corridorWidth}, types [{name, share}]}."""
    doc = PJ.load(p)
    cur = PJ.current_version(doc)
    vs = PJ.version_list(doc)
    v = next((x for x in vs if x["id"] == cur), None) or {}
    b = v.get("building") or {}
    nxt = f"B{1 + max([int(x['id'][1:]) for x in vs if str(x.get('id', ''))[1:].isdigit()] + [0])}"
    return {"version": cur, "fixed": bool(v.get("fixed")), "next": nxt, "program": dict(b.get("program") or {}),
            "types": [{"name": t.get("name"), "share": t.get("share"), "min": t.get("minArea"), "target": t.get("targetArea"),
                       "max": t.get("maxArea")} for t in b.get("types") or []]}


def building_effect(bn: dict) -> str:
    if bn["fixed"]:
        return (f"Starts building {bn['next']}, a copy of {bn['version']}: Floor, Apartments and Walls are empty until they run for "
                f"it. The design on {bn['version']} stays as it is.")
    return f"Changes building {bn['version']}, which is not fixed yet: Floor runs for it with the next Run."


def kept_keys(p) -> list[str]:
    """The keys of the floor plans kept from the last Generate (`floor_kept.json`), in the order they were kept."""
    doc = PJ.read_json(Path(p) / "floor_kept.json") or {}
    return [o["key"] for o in doc.get("options") or [] if isinstance(o, dict) and isinstance(o.get("key"), str)]


def _criteria(p) -> dict:
    """{line id: the line} of brief/criteria.md, as the panel reads it (nothing is written)."""
    from . import brief as BR
    f = (BR.read(p, normalise=False).get("files") or {}).get("criteria") or {}
    return {b["id"]: b for b in f.get("blocks") or [] if isinstance(b, dict) and b.get("kind") == "item" and b.get("id")}


def _title(item: dict) -> str:
    return " ".join(str(item.get("title") or item.get("text") or item.get("id")).split()).rstrip(".")[:80]


def clean_plans(raw) -> dict | None:
    """The page's word on the generated floor plans its Options panel lists (the context's `ui.plans`): {count, in_use
    (the rank of the one in use, from 1) | None}. None when the page sent none."""
    if not isinstance(raw, dict) or not _whole(raw.get("count"), 0, 10000):
        return None
    out = {"count": raw["count"], "in_use": raw["in_use"] if _whole(raw.get("in_use"), 1, raw["count"]) else None}
    return out


# ----------------------------------------------------------------------------------------------------- the check --

DUE = ("none", "stale", "failed", "stopped", "needs")   # a step the Run button runs anyway (studio/pipeline.ts `planRun`)


def _run(c, sid, steps_now=None) -> tuple[dict | None, str | None]:
    """`steps_now`: the steps' states as the page showed them with the message ({floor, apartments, walls}), when known."""
    frm, steps, stop = c.get("from"), c.get("steps"), c.get("stop_after")
    if (frm is None) == (steps is None):
        return None, ("run: give from (floor, apartments or walls: that step and the ones after it run again) or steps: \"due\" "
                      "(what the Run button runs now), not both")
    if steps is not None:
        if steps != "due":
            return None, f"run: steps must be \"due\", got {steps!r}"
        if stop is not None and stop not in STOPS:
            return None, f"run: stop_after must be one of {', '.join(STOPS)}, got {stop!r}"
        out = {"do": "run", "steps": "due", **({"stop_after": stop} if stop else {}),
               "title": "Run what is out of date" + (f", up to {STEP_NAMES[stop]}" if stop else ""),
               "words": "Presses the Run button" + (f" with \"Stop after {STEP_NAMES[stop]}\"." if stop else "."),
               "effect": "Every step that is not made or out of date runs" + (f", up to {STEP_NAMES[stop]}." if stop else ", to the end.")}
        return out, None
    if frm not in STEPS:
        return None, f"run: from must be one of {', '.join(STEPS)}, got {frm!r}"
    if stop is not None:
        return None, "run: stop_after goes with steps: \"due\" only (a run again from a step always goes to the end)"
    if frm != "floor" and not sid:
        return None, f"run: no floor plan is in use yet, so {STEP_NAMES[frm]} cannot run again; use from: \"floor\" or steps: \"due\""
    # the Run button starts at a step that is due before `from`: a card must not promise less than its click runs
    before = [s for s in STEPS[:STEPS.index(frm)] if isinstance(steps_now, dict) and steps_now.get(s) in DUE]
    if before:
        return None, (f"run: {_list([STEP_NAMES[s] for s in before])} {'is' if len(before) == 1 else 'are'} not up to date, so a run "
                      f"again from {STEP_NAMES[frm]} would start at {STEP_NAMES[before[0]]}; offer from: \"{before[0]}\" or steps: "
                      "\"due\" and say so")
    names = [STEP_NAMES[s] for s in STEPS[STEPS.index(frm):]]
    effect = {"floor": "New floor plans are generated and the best one is taken; Apartments and Walls run for it. The design in "
                       "use stays in History.",
              "apartments": "Every apartment that is not locked is placed anew; Walls runs after it. Locked apartments stay.",
              "walls": "Only Walls runs; the floor plan and the interiors stay."}[frm]
    return {"do": "run", "from": frm, "title": f"Run {_list(names)} again",
            "words": f"Presses the Run button with \"Run again from {STEP_NAMES[frm]}\".", "effect": effect}, None


def _building(p, c) -> tuple[dict | None, str | None]:
    bn = building_now(p)
    prog = bn["program"]
    out, said = {"do": "building"}, []
    if c.get("storeys") is not None:
        if not _whole(c["storeys"], 1, STOREYS_MAX):
            return None, f"building: storeys must be a whole number from 1 to {STOREYS_MAX} (the structure model's most), got {c['storeys']!r}"
        if c["storeys"] != prog.get("floors"):
            out["storeys"] = c["storeys"]
            said.append(f"storeys {prog.get('floors')} to {c['storeys']}")
    if c.get("per_core") is not None:
        if not _whole(c["per_core"], 1, PER_CORE_MAX):
            return None, f"building: per_core must be a whole number from 1 to {PER_CORE_MAX}, got {c['per_core']!r}"
        if c["per_core"] != prog.get("apartmentsPerCore"):
            out["per_core"] = c["per_core"]
            said.append(f"apartments per core {prog.get('apartmentsPerCore')} to {c['per_core']}")
    if c.get("corridor") is not None:
        v = c["corridor"]
        if not _num(v) or not CORRIDOR_MIN <= v <= CORRIDOR_MAX or abs(v / CORRIDOR_STEP - round(v / CORRIDOR_STEP)) > 1e-9:
            return None, (f"building: corridor must be {_n(CORRIDOR_MIN)} to {CORRIDOR_MAX} m in steps of {CORRIDOR_STEP} m, got {v!r}")
        if v != prog.get("corridorWidth"):
            out["corridor"] = v
            said.append(f"corridor width {_n(prog.get('corridorWidth'))} to {_n(v)} m")
    if c.get("mix") is not None:
        mix, names = c["mix"], [t["name"] for t in bn["types"]]
        if not isinstance(mix, dict) or sorted(mix) != sorted(names):
            return None, f"building: mix must give the share of every type of the building, exactly {', '.join(map(str, names))}"
        if not all(_num(v) and 0 <= v <= 100 and abs(v * 10 - round(v * 10)) < 1e-9 for v in mix.values()):
            return None, "building: every share of the mix must be a number from 0 to 100 (at most one decimal)"
        if abs(sum(mix.values()) - 100) > 1e-9:
            return None, f"building: the shares of the mix must add up to 100, they add up to {_n(float(sum(mix.values())))}"
        if any(mix[t["name"]] != t["share"] for t in bn["types"]):
            out["mix"] = [{"name": n, "share": mix[n]} for n in names]
            said.append("mix " + ", ".join(f"{n} {_n(mix[n])} %" for n in names))
    if not any(c.get(k) is not None for k in ("storeys", "per_core", "corridor", "mix")):
        return None, "building: give at least one of storeys, per_core, corridor, mix"
    if not said:
        return None, f"building: building {bn['version']} has these values already, so there is nothing to change"
    one = len(said) == 1
    title = (f"Set the storeys to {out['storeys']}" if one and "storeys" in out else
             f"Set the apartments per core to {out['per_core']}" if one and "per_core" in out else
             f"Set the corridor width to {_n(out['corridor'])} m" if one and "corridor" in out else
             "Change the apartment mix" if one else "Change the building's programme")
    words = "Sets the Programme of the Design Brief: " + "; ".join(said) + "."
    return dict(out, title=title, words=words, effect=building_effect(bn)), None


def _floor_plan(p, c, sid, plans) -> tuple[dict | None, str | None]:
    rank, fid = c.get("rank"), c.get("id")
    if (rank is None) == (fid is None):
        return None, "floor_plan: give rank (the place in the Options panel's list of generated floor plans, 1 the best) or id, not both"
    keep = "The design in use stays in History."
    if rank is not None:
        n = plans["count"] if plans else len(kept_keys(p))
        if not n:
            return None, ("floor_plan: the Options panel lists no generated floor plan now; a run from Floor generates them "
                          "(a card {\"do\": \"run\", \"from\": \"floor\"})")
        if not _whole(rank, 1, n):
            return None, f"floor_plan: rank must be a whole number from 1 to {n} (the generated floor plans listed), got {rank!r}"
        if plans and plans.get("in_use") == rank:
            return None, f"floor_plan: the floor plan ranked {rank} is the one in use"
        return {"do": "floor_plan", "rank": rank, "title": f"Use floor plan {rank} of {n}",
                "words": f"Takes the generated floor plan ranked {rank} in the Options panel, as its Apply does.",
                "effect": f"It becomes the floor plan in use: Apartments and Walls are empty until they run for it. {keep}"}, None
    if not isinstance(fid, str) or not fid.strip():
        return None, "floor_plan: id must be a floor plan of the project (S<n>) or the key of a generated one"
    fid = fid.strip()
    subs = {s["id"]: s for s in PJ.load(p).get("subdivisions") or [] if isinstance(s, dict) and s.get("id")}
    if fid in subs:
        if fid == sid:
            return None, f"floor_plan: {fid} is the floor plan in use"
        return {"do": "floor_plan", "id": fid, "kind": "subdivision", "title": f"Use floor plan {fid} again",
                "words": f"Opens {fid} (building {PJ.version_of(subs[fid])}) again, as the Options panel's Apply does.",
                "effect": f"It becomes the design in use, with what was made for it. {keep}"}, None
    if fid in kept_keys(p):
        return {"do": "floor_plan", "id": fid, "kind": "option", "title": f"Use floor plan {fid}",
                "words": f"Takes the generated floor plan {fid}, as the Options panel's Apply does.",
                "effect": f"It becomes the floor plan in use: Apartments and Walls are empty until they run for it. {keep}"}, None
    return None, (f"floor_plan: {fid!r} is neither a floor plan of the project ({', '.join(subs) or 'none yet'}) nor the key of a "
                  "generated one")


def _option(p, c, sid, known) -> tuple[dict | None, str | None]:
    apt, design = c.get("apartment"), c.get("design")
    if not sid:
        return None, "option: no floor plan is in use yet, so no apartment has an interior to put in use"
    if apt not in known:
        return None, f"option: {apt!r} is not an apartment of subdivision {sid}"
    from . import designs as DS
    from . import jobs as J
    try:
        _jid, of, _k = J.parse_proposal(design)
    except J.JobError as e:
        return None, f"option: {e}"
    if of != apt:
        return None, f"option: {design} is a design of {of}, not of {apt}"
    if (PJ.accepted_of(p, sid) or {}).get(apt) == design:
        return None, f"option: {design} is the interior in use of {apt}"
    try:
        why = DS.fit_of(p, design, sid, apt)["why"]
    except Exception as e:   # noqa: BLE001  (a design that cannot be read is not offered)
        why = str(e)
    if why:
        return None, f"option: {design} cannot be put in use: {why}"
    return {"do": "option", "apartment": apt, "design": design, "title": f"Use {design} in {apt}",
            "words": f"Puts the interior {design} in use for {apt}, as the Options panel's Apply does.",
            "effect": "Walls goes out of date. The interior in use now stays in History."}, None


def _step_setting(p, c) -> tuple[dict | None, str | None]:
    step = c.get("step")
    if step not in SETTING_STEPS:
        return None, (f"step_setting: step must be one of {', '.join(SETTING_STEPS)}, got {step!r} (the criteria mixers of Floor "
                      "and Apartments are set on their cards by the architect)")
    now = PL.settings_of(p)
    nxt = {"floor": now["floor"], "apartments": dict(now["apartments"], generator=dict(now["apartments"]["generator"])),
           "walls": dict(now["walls"])}
    out, said = {"do": "step_setting", "step": step}, []
    if step == "walls":
        if set(k for k in ("sources", "tries", "collect", "redo_unlocked") if c.get(k) is not None):
            return None, "step_setting: Walls has one setting, tolerance"
        t = c.get("tolerance")
        if not _whole(t, 0, PL.TOLERANCE_MAX):
            return None, f"step_setting: tolerance must be a whole number of percent from 0 to {PL.TOLERANCE_MAX}, got {t!r}"
        if t == now["walls"]["tolerance"]:
            return None, f"step_setting: Walls' tolerance is {t} % already"
        return {"do": "step_setting", "step": "walls", "tolerance": t, "title": f"Set Walls' tolerance to {t} %",
                "words": f"Sets the tolerance on the Walls card: {now['walls']['tolerance']} to {t} %.",
                "effect": "Walls goes out of date. Nothing runs until Run is pressed."}, None
    if c.get("tolerance") is not None:
        return None, "step_setting: tolerance is a setting of Walls (step: \"walls\")"
    ap = nxt["apartments"]
    if c.get("sources") is not None:
        src = c["sources"]
        if not isinstance(src, dict) or not src or any(k not in SOURCES or not isinstance(v, bool) for k, v in src.items()):
            return None, f"step_setting: sources must be {{name: true | false}} with names of {', '.join(SOURCES)}"
        on = [s for s in SOURCES if src.get(s, s in ap["sources"])]
        if not on:
            return None, "step_setting: at least one source must stay on"
        delta = {s: src[s] for s in SOURCES if s in src and src[s] != (s in ap["sources"])}
        if delta:
            out["sources"] = delta
            ap["sources"] = on
            said += [f"{SOURCE_NAMES[s]} {_on(v)}" for s, v in delta.items()]
    for key, name, top in (("tries", "most tries per apartment", PL.TRIES_MAX), ("collect", "layouts to collect", PL.COLLECT_MAX)):
        if c.get(key) is None:
            continue
        if not _whole(c[key], 1, top):
            return None, f"step_setting: {key} must be a whole number from 1 to {top}, got {c[key]!r}"
        if c[key] != ap["generator"][key]:
            out[key] = c[key]
            said.append(f"{name} {ap['generator'][key]} to {c[key]}")
            ap["generator"][key] = c[key]
    if c.get("redo_unlocked") is not None:
        if not isinstance(c["redo_unlocked"], bool):
            return None, "step_setting: redo_unlocked must be true or false"
        if c["redo_unlocked"] != (ap["place"] == "unlocked"):
            out["redo_unlocked"] = c["redo_unlocked"]
            ap["place"] = "unlocked" if c["redo_unlocked"] else "missing"
            said.append(f"\"Also redo apartments that are not locked\" {_on(c['redo_unlocked'])}")
    if not any(c.get(k) is not None for k in ("sources", "tries", "collect", "redo_unlocked")):
        return None, "step_setting: give at least one of sources, tries, collect, redo_unlocked"
    if not said:
        return None, "step_setting: Apartments has these settings already, so there is nothing to change"
    try:
        PL.check(nxt)
    except PL.PipelineError as e:
        return None, f"step_setting: {e}"
    title = (said[0][0].upper() + said[0][1:]) if len(said) == 1 else "Change Apartments' settings"
    if len(said) == 1 and "sources" in out:
        s, v = next(iter(out["sources"].items()))
        title = f"Switch the source {SOURCE_NAMES[s]} {_on(v)}"
    return dict(out, title=title[:80], words="Sets on the Apartments card: " + "; ".join(said) + ".",
                effect="Apartments takes it with its next run and may show as out of date. Nothing runs until Run is pressed."), None


def _criterion(p, c, document=None) -> tuple[dict | None, str | None]:
    """`document`: the document the file names for all its changes (a change's own `source` may name another)."""
    from stc.floorplan import extra_checks as EX
    from . import comply as CP
    lines = _criteria(p)
    cid = c.get("id")
    it = lines.get(cid) if isinstance(cid, str) else None
    add = False
    if it is None and EX.known(cid):      # a check the project can add: read as the line would stand, switched off
        from . import brieffiles as BF
        from . import criteria_text as CT
        it = next((b for b in BF.parse_file(CT.check_added(CP.criteria_text(p), cid, False), "criteria")["blocks"]
                   if isinstance(b, dict) and b.get("kind") == "item" and b.get("id") == cid), None)
        add = it is not None
    if it is None:
        return None, f"criterion: no line {cid!r} in brief/criteria.md (the id stands at the end of each line)"
    more = {"add": True} if add else {}
    on, value = c.get("on"), c.get("value")
    if (on is None) == (value is None):
        return None, "criterion: give on (true or false) or value (the new number), not both"
    name = _title(it)
    source = None
    if c.get("source") is not None:
        source, why = CP.source_of(p, c["source"], document, "criterion: source")
        if why:
            return None, why
    extra = {"name": name, **({"source": source} if source else {})}
    effect = ("The criteria change at once: the archive is checked against them again and Apartments may go out of date. "
              "No interior changes until a run.")
    if on is not None:
        if not isinstance(on, bool):
            return None, "criterion: on must be true or false"
        if bool(it.get("ticked")) == on:
            return None, f"criterion: \"{name}\" is {_on(on)} already"
        if on and source:       # a rule of a document is never switched on as a line no check reads (no check is invented)
            try:
                x = CP.line_of(CP.files_of(p, CP.edited(CP.criteria_text(p), [{"id": cid, "on": True, **more}])), cid)
                ok, why = CP.check_state(x) if x else (True, None)
            except Exception:   # noqa: BLE001  (a line that cannot be read here is checked by the page's own switch)
                ok, why = True, None
            if not ok:
                return None, (f"criterion: the studio has no check for \"{name}\" ({why}); say that this rule cannot be checked "
                              "instead of offering a card for it")
        words = (f"Adds the criterion \"{name}\" to the Design Brief, switched on." if add else
                 f"Switches the criterion \"{name}\" {_on(on)} in the Design Brief.")
        if on and cid in CHECK_NOTES:       # what the check measures, in one line on its card (the page shows `effect`)
            effect = f"{CHECK_NOTES[cid]} {effect}"
        return {"do": "criterion", "id": cid, "on": on, **more, "title": f"Switch {_on(on)}: {name}", "words": words, "effect": effect,
                "card": dict(extra, before=_on(not on), after=_on(on))}, None
    bold = [s["b"] for s in it.get("segments") or [] if isinstance(s, dict) and "b" in s]
    k = c.get("number", 1)
    if not bold:
        return None, f"criterion: \"{name}\" has no number to set"
    if not _whole(k, 1, len(bold)):
        return None, f"criterion: \"{name}\" has {len(bold)} number(s) in bold; number must be 1 to {len(bold)}, got {k!r}"
    new = _n(value) if _num(value) else " ".join(value.split()) if isinstance(value, str) else ""
    if not new or len(new) > 40 or "*" in new:
        return None, "criterion: value must be the new number as the line writes it (for example \"9\" or \"1.5 m\")"
    old = bold[k - 1]
    if not any(ch.isdigit() for ch in new):
        return None, f"criterion: value must hold a number, as the line's {old!r} does"
    new = CP.with_unit(new, old)      # "1.875" beside "1.25 m" is "1.875 m": the line keeps its unit
    if new == old:
        return None, f"criterion: \"{name}\" stands at {old} already"
    # the value is one the line's check can read (its range, its unit, its grid): a number it cannot read would leave the
    # line unchecked, so it is refused here with the check's own words
    try:
        text = CP.criteria_text(p)
        if add:
            from . import criteria_text as CT
            text = CT.check_added(text, cid, False)
        was = CP.line_of(CP.files_of(p, text), cid)
        now = CP.line_of(CP.files_of(p, CP.edited(text, [{"id": cid, "value": new, "index": k - 1}])), cid)
        lost = was is not None and now is not None and CP.check_state(was)[0] and not CP.check_state(now)[0]
        why = CP.check_state(now)[1] if lost else None
    except Exception:   # noqa: BLE001  (a line that cannot be read here is checked by the page's own field)
        lost, why = False, None
    if lost:
        return None, f"criterion: \"{name}\" cannot stand at {new}: {why}"
    words = f"Sets the number of the criterion \"{name}\" from {old} to {new} in the Design Brief."
    if add:
        words += " The Design Brief gets the criterion with it, switched off until its own card is applied."
    return {"do": "criterion", "id": cid, "value": new, "index": k - 1, **more, "title": f"{name}: {old} to {new}", "words": words,
            "effect": effect, "card": dict(extra, before=old, after=new)}, None


# one line on the card that switches such a check on: what it measures (before the card's effect)
CHECK_NOTES = {"apartment-living-area": "It measures the living area inside the walls; a loggia counts with half its area, and that "
                                        "half may come on top of the maximum, up to 6 m². The areas of the apartment mix are "
                                        "outline areas, about 7 to 8 % larger."}


def _source(p, c, document, what: str) -> tuple[dict | None, str | None]:
    from . import comply as CP
    if c.get("source") is None:
        return None, None
    return CP.source_of(p, c["source"], document, f"{what}: source")


def _room_type(p, c, document=None) -> tuple[dict | None, str | None]:
    """One cell of the table Room types (`criteria_text.cell_edited`, on the text in memory): refused in the table
    reader's words, and when a line the table feeds would lose its check with the value."""
    from stc.floorplan import roomtypes as RT
    from . import comply as CP
    from . import criteria_text as CT
    column, apartment = c.get("column"), c.get("apartment", "all")
    text = CP.criteria_text(p)
    try:
        after, done = CT.cell_edited(text, c.get("row"), column, apartment, c.get("value"))
    except CT.CellError as e:
        return None, f"room_type: {e}"
    source, why = _source(p, c, document, "room_type")
    if why:
        return None, why
    try:
        f0, f1 = CP.files_of(p, text), CP.files_of(p, after)
        for lid in RT.TABLE_LINES:
            was, now = CP.line_of(f0, lid), CP.line_of(f1, lid)
            if was is not None and now is not None and CP.check_state(was)[0] and not CP.check_state(now)[0]:
                return None, f"room_type: the cell cannot stand at {done['new']}: {CP.check_state(now)[1]}"
    except Exception:   # noqa: BLE001  (a table that cannot be judged here is checked by the brief's own route)
        pass
    name = CT.cell_words(done["name"], column, apartment)
    before, new = CT.shown(done["old"], done["unit"]), CT.shown(done["new"], done["unit"])
    return {"do": "room_type", "row": done["row"], "column": column, "apartment": apartment, "value": done["new"],
            "title": f"{name}: {before} to {new}"[:120],
            "words": f"Sets the cell {done['heading']} of {done['name']} in the table Room types of the Design Brief from {before} to {new}.",
            "effect": ("The criteria change at once: the archive is checked against them again and Apartments may go out of date. "
                       "No interior changes until a run."),
            "card": {"name": name, "before": before, "after": new, **({"source": source} if source else {})}}, None


def _mix_area(p, c, document=None) -> tuple[dict | None, str | None]:
    """The areas of one apartment type of the mix: any of min, target, max in whole m², min <= target <= max."""
    bn = building_now(p)
    names = [t["name"] for t in bn["types"]]
    t = next((x for x in bn["types"] if x["name"] == c.get("type")), None)
    if t is None:
        return None, f"mix_area: type must be one of the building's types ({', '.join(map(str, names))}), got {c.get('type')!r}"
    if not any(c.get(k) is not None for k in ("min", "target", "max")):
        return None, "mix_area: give at least one of min, target, max (whole m²)"
    now = {k: t.get(k) for k in ("min", "target", "max")}
    nxt = dict(now)
    for k in ("min", "target", "max"):
        if c.get(k) is None:
            continue
        if not _whole(c[k], AREA_MIN, AREA_MAX):
            return None, f"mix_area: {k} must be a whole number of m² from {AREA_MIN} to {AREA_MAX} (the mix takes whole m²), got {c[k]!r}"
        nxt[k] = c[k]
    if not all(_num(v) for v in nxt.values()) or not nxt["min"] <= nxt["target"] <= nxt["max"]:
        return None, (f"mix_area: the areas of {t['name']} would be min {_n(nxt['min'])}, target {_n(nxt['target'])}, max {_n(nxt['max'])} m²; "
                      "they must run min <= target <= max (give the others too)")
    if nxt == now:
        return None, f"mix_area: {t['name']} has these areas already"
    source, why = _source(p, c, document, "mix_area")
    if why:
        return None, why
    three = lambda d: f"{_n(d['min'])} / {_n(d['target'])} / {_n(d['max'])} m²"   # noqa: E731
    n = str(t["name"])
    name = f"{n[0]} room apartments, area" if len(n) == 2 and n[0].isdigit() and n[1] == "r" else f"{n}, area"
    return {"do": "mix_area", "type": t["name"], **nxt, "title": f"{name}: {three(now)} to {three(nxt)}"[:120],
            "words": f"Sets the areas of {t['name']} in the Programme's apartment mix (minimum / target / maximum): {three(now)} to {three(nxt)}.",
            "effect": building_effect(bn),
            "card": {"name": f"{name} (min / target / max)", "before": three(now), "after": three(nxt), **({"source": source} if source else {})}}, None


def _lock(p, c, sid, known) -> tuple[dict | None, str | None]:
    apts, locked = c.get("apartments"), c.get("locked")
    if not sid:
        return None, "lock: no floor plan is in use yet, so there is no apartment to lock"
    if not isinstance(locked, bool):
        return None, "lock: locked must be true or false"
    if not isinstance(apts, list) or not apts or len(apts) > MAX_LOCK:
        return None, f"lock: give apartments: [ids], at most {MAX_LOCK}"
    bad = [a for a in apts if a not in known]
    if bad:
        return None, f"lock: not an apartment of subdivision {sid}: {', '.join(map(str, bad))}"
    apts = list(dict.fromkeys(apts))
    from . import locks as LK
    now = LK.locks_of(p, sid)
    if all(bool((now.get(a) or {}).get("locked")) == locked for a in apts):
        return None, f"lock: {_list(apts)} {'is' if len(apts) == 1 else 'are'} {'locked' if locked else 'unlocked'} already"
    who = _list(apts) if len(apts) <= 6 else f"{len(apts)} apartments"
    return {"do": "lock", "apartments": apts, "locked": locked, "title": f"{'Lock' if locked else 'Unlock'} {who}",
            "words": f"{'Locks' if locked else 'Unlocks'} {who}, as L on the plan does.",
            "effect": "Every step keeps a locked apartment as it is." if locked else
                      "A run of Apartments that redoes the unlocked ones may place them anew."}, None


def _one(p, c, sid, known, plans, steps_now=None, document=None) -> tuple[dict | None, str | None]:
    """One change checked: (the card's fields: the command as the page runs it, its `title`, `words` and `effect`; or None
    and the problem)."""
    if not isinstance(c, dict) or c.get("do") not in COMMANDS:
        got = c.get("do") if isinstance(c, dict) else c
        return None, (f"unknown change {got!r}: change knows only {', '.join(COMMANDS)} (what the architect sees is set up with ui; "
                      "walls and furniture are changed by a job)")
    do = c["do"]
    if do == "run":
        return _run(c, sid, steps_now)
    if do == "building":
        return _building(p, c)
    if do == "floor_plan":
        return _floor_plan(p, c, sid, plans)
    if do == "option":
        return _option(p, c, sid, known)
    if do == "step_setting":
        return _step_setting(p, c)
    if do == "criterion":
        return _criterion(p, c, document)
    if do == "room_type":
        return _room_type(p, c, document)
    if do == "mix_area":
        return _mix_area(p, c, document)
    return _lock(p, c, sid, known)


def _context(p) -> tuple[str | None, set]:
    sid = PJ.current(p)
    return sid, ({a["id"] for a in PJ.apartments(p, sid)} if sid else set())


def check(p, doc, screen: dict | None = None, most: int = MAX_CHANGES) -> tuple[list[dict], list[str]]:
    """A `change` file checked: (the cards' fields, one per change; the problems). Nothing is taken when one change is
    refused. `screen`: what the page showed with the turn's message (`uicmd.screen_of`; its `plans`)."""
    if not isinstance(doc, dict) or not isinstance(doc.get("changes"), list) or not doc["changes"]:
        return [], ["a change file must be {\"changes\": [...]} with at least one change"]
    if len(doc["changes"]) > most:
        return [], [f"at most {most} changes in one file (each is a card the architect presses)"]
    sid, known = _context(p)
    plans = clean_plans((screen or {}).get("plans"))
    out, probs = [], []
    for c in doc["changes"]:
        card, why = _one(p, c, sid, known, plans, (screen or {}).get("steps"), doc.get("document"))
        if why:
            probs.append(why)
        else:
            out.append(card)
    seen = set()
    for c in out:                 # one card a criterion and kind of change: the second would be the case already once the first is pressed
        if c["do"] == "criterion":
            k = (c["id"], "on" if "on" in c else c.get("index"))
            if k in seen:
                probs.append(f"criterion: two changes set the same part of the line {c['id']!r}; one card per change")
            seen.add(k)
        elif c["do"] == "room_type":
            k = ("cell", c["row"], c["column"], c["apartment"])
            if k in seen:
                probs.append(f"room_type: two changes set the same cell of {c['row']}; one card per cell")
            seen.add(k)
        elif c["do"] == "mix_area":
            k = ("mix", c["type"])
            if k in seen:
                probs.append(f"mix_area: two changes set the areas of {c['type']}; one card per type")
            seen.add(k)
    return ([] if probs else out), probs


def _edit_of(c: dict) -> dict:
    """A checked criteria change (criterion, room_type) as an edit of the criteria text (`comply.edited`)."""
    if c["do"] == "room_type":
        return {"cell": {k: c[k] for k in ("row", "column", "apartment", "value")}}
    more = {"add": True} if c.get("add") else {}
    return {"id": c["id"], "on": c["on"], **more} if "on" in c else {"id": c["id"], "value": c["value"], "index": c["index"], **more}


def offer(p, doc, screen: dict | None = None, most: int = MAX_CHANGES) -> tuple[list[dict], list[dict], list[str]]:
    """A `change` file checked and counted: (the cards' fields as `check` gives them, every criteria card with its
    `count`; the groups [{title (the document), members [places in the cards], count}], one per document that criteria
    cards name as their source; the problems). The counts read the stored facts of the interiors in use and, per group,
    of the archive (`comply.count`); a count that cannot be made is said in its words."""
    from . import comply as CP
    cards, probs = check(p, doc, screen, most)
    crit = [(i, c) for i, c in enumerate(cards) if c["do"] in CRITERIA]
    mixes: dict = {}
    for i, c in enumerate(cards):
        src = (c.get("card") or {}).get("source") if c["do"] == "mix_area" else None
        if src:
            mixes.setdefault(src["document"], []).append(i)
    mix_groups = [{"title": title, "kind": "mix", "members": members, "count": None} for title, members in mixes.items()]
    if probs or not crit:
        return cards, ([] if probs else mix_groups), probs
    try:
        rows = CP.in_use(p)["apartments"]
    except Exception:   # noqa: BLE001  (each count then says that it could not be made)
        rows = None
    by: dict = {}
    for i, c in crit:
        src = (c.get("card") or {}).get("source")
        if src:
            by.setdefault(src["document"], []).append(i)
    alone = len(crit) == 1
    for i, c in crit:
        c["card"]["count"] = CP.count(p, [_edit_of(c)], rows, archive=alone)
    groups = []
    for title, members in by.items():
        one = len(members) == 1
        cnt = cards[members[0]]["card"]["count"] if one and alone else CP.count(
            p, [_edit_of(cards[i]) for i in members], rows, archive=True, group=len(members))
        groups.append({"title": title, "kind": "criteria", "members": members, "count": cnt})
    return cards, groups + mix_groups, []


def card_of(c: dict, cid: int) -> dict:
    """The card stored with the turn for one checked change `c` (of `check` or `offer`): its number `id`, the page's
    command under `command` (kept apart: a command has an `id` of its own, the criterion's line or the floor plan), the
    texts, what a criteria card draws beside them (`c["card"]`: name, before, after, source, count) and the state `open`."""
    texts = ("title", "words", "effect")
    return {"type": "change", "id": cid, "command": {k: v for k, v in c.items() if k not in texts + ("card",)},
            **{k: c[k] for k in texts}, **(c.get("card") or {}), "state": "open", "outcome": None, "at": None}


def group_of(g: dict, ids: list[int]) -> dict:
    """The record of a group of criteria cards stored with the turn before them (`offer`'s group, the cards' ids)."""
    return {"type": "change_group", "id": ids[0], "kind": g.get("kind") or "criteria", "title": g["title"], "cards": list(ids),
            "count": g["count"], "verified": bool(g.get("verified"))}


def again_problem(p, card: dict) -> str | None:
    """Why a card posted earlier cannot be applied now (the project changed since), or None: the card's own command
    checked again against the project of this moment, at the architect's click."""
    cmd = card.get("command") if isinstance(card.get("command"), dict) else {}
    c = {k: cmd[k] for k in ("do",) + FIELDS if k in cmd}
    if c.get("do") == "criterion" and "index" in c:
        c["number"] = c.pop("index") + 1
    if c.get("do") == "building" and isinstance(c.get("mix"), list):
        c["mix"] = {m.get("name"): m.get("share") for m in c["mix"] if isinstance(m, dict)}
    if c.get("do") == "floor_plan":
        c.pop("kind", None)
    c.pop("add", None)          # whether the line must be added is read from the project of this moment
    sid, known = _context(p)
    return _one(p, c, sid, known, None)[1]


# ----------------------------------------------------------------------------------------------- the card's states --

def state_of(card: dict, now: float | None = None) -> str:
    """A card's state as it is shown: one left `applying` longer than `APPLYING_S` (the page was closed before it said
    what happened) reads as failed, so it can be tried again."""
    s = card.get("state") if card.get("state") in STATES else "open"
    if s == "applying" and (now if now is not None else time.time()) - float(card.get("started") or 0) > APPLYING_S:
        return "failed"
    return s


def outcome_of(card: dict, now: float | None = None) -> str | None:
    if card.get("state") == "applying" and state_of(card, now) == "failed":
        return "The page did not say what happened (it was closed or reloaded meanwhile): look at the project before you try again."
    return card.get("outcome")


def view(card: dict) -> dict:
    """The card as `chat_state` gives it to the page: its stored fields, the state as shown and the outcome line; the
    rule it comes from with the codes of its sentence beside it (`source.words_codes`, `regulations.words_codes`: a rule
    of a regulation the studio holds; [] for a sentence of the agent's), and the codes of the studio's own words, read
    from them (`changewords.beside`: the name, before and after, the title, what it does, what it sets off, the count,
    the outcome), so a card stored earlier has them too."""
    from . import changewords as CGW
    out = CGW.beside(dict({k: v for k, v in card.items() if k not in ("started", "told")}, state=state_of(card), outcome=outcome_of(card)))
    if isinstance(out.get("source"), dict):
        from . import regulations as RG
        out["source"] = dict(out["source"], words_codes=RG.words_codes(out["source"].get("words")))
    return out


def act_state(card: dict, act: str, words=None, now: float | None = None, words_de=None) -> str | None:
    """One step of a card's life, written into `card`; the problem in words when the step may not follow (the card
    stays as it was). `start` (the architect pressed Apply) only from open or failed: so nothing is applied twice.
    `applied` and `failed` (the page says what happened) only from applying. `dismiss` (Not now) from open or failed.
    `words` is the line in English (the agent reads it, `event_of`); `words_de` the same in German, kept beside it as
    `outcome_de` for a page that shows German."""
    now = time.time() if now is None else now
    s = state_of(card, now)
    said = {"applying": "this change is being applied", "applied": "this change was applied already", "dismissed": "this change was put aside"}
    if act not in ACTS:
        return f"unknown step {act!r} (one of {', '.join(ACTS)})"
    if act in ("start", "dismiss"):
        if s not in ("open", "failed"):
            return said[s]
        if act == "start":
            card.update(state="applying", started=now, outcome=None)
            card.pop("outcome_de", None)
        else:
            card.update(state="dismissed", outcome=None, at=PJ.now())
            card.pop("outcome_de", None)
            card.pop("told", None)
        return None
    if card.get("state") != "applying":
        return said.get(s, "this change is not being applied")
    text = " ".join(str(words or "").split())[:MAX_WORDS]
    card.update(state=act, outcome=text or ("Done." if act == "applied" else "It could not be applied."), at=PJ.now())
    german = " ".join(str(words_de or "").split())[:MAX_WORDS] if isinstance(words_de, str) else ""
    if text and german:
        card["outcome_de"] = german
    else:
        card.pop("outcome_de", None)
    card.pop("started", None)
    card.pop("told", None)   # the agent reads this click in its next turn (`chat._change_events`)
    return None


def event_of(card: dict) -> str | None:
    """The sentence the agent reads about a card the architect pressed (the prompt's "Since your last turn")."""
    s = card.get("state")
    name = f"the card \"{card.get('title')}\""
    if s == "applied":
        return f"The architect applied {name}: {str(card.get('outcome') or 'done').rstrip('.')}."
    if s == "dismissed":
        return f"The architect put {name} aside (Not now); nothing was changed."
    if s == "failed":
        return f"The architect pressed {name}, but it could not be applied: {str(card.get('outcome') or '').rstrip('.')}."
    return None


# ------------------------------------------------------------------------- what the agent reads (view/project.md) --

def steps_lines(p) -> list[str]:
    """The settings of the step cards and the floor plans kept, for view/project.md: what a `change` card can set."""
    st = PL.settings_of(p)
    ap = st["apartments"]
    src = ", ".join(f"{SOURCE_NAMES[s]} {_on(s in ap['sources'])} (`{s}`)" for s in SOURCES)
    keys = kept_keys(p)
    L = ["## The steps' settings (the cards of Floor, Apartments, Walls)", "",
         f"- Apartments, sources: {src}.",
         f"- Apartments, the Layout Generator's numbers: most tries per apartment {ap['generator']['tries']}, layouts to collect "
         f"{ap['generator']['collect']}; \"Also redo apartments that are not locked\" is {_on(ap['place'] == 'unlocked')}.",
         f"- Walls, tolerance: {st['walls']['tolerance']} %.",
         f"- Floor: \"Same plan on every floor\" is {_on(bool(st['floor'].get('sameFloors')))}; "
         + (f"{len(keys)} generated floor plans are kept from the last run of Floor (the prompt's \"Screen\" line says how many "
            "the Options panel lists now and which rank is in use)." if keys else "no generated floor plans are kept yet.")]
    return L
