"""The tool commands of a design run (toolbox section 3, commands 1 to 7), for one `brief.json` and one plan.

- `board_text(brief)`, `board_png(brief, path)`: the brief board (outline, edges, entrance, the parts no tool reads).
- `measure_plan(brief, plan, files)`: every ticked line of the project's `measures.md` the tools can compute, keyed by
  its id, from the archive's measure code (`geom`, `qual`, `furn`) and exact counts on the plan's cells; the rest sorted
  into not applicable (a brief part missing), not computed (with the reason) and judge yourself (a line the tools do not
  know, or whose numbers differ from the tools' own); the tool internals of toolbox section 4 apart. No budget, no spool.
  It is `measure_lines(measure_values(brief, plan, zones), files)`: `measure_values` is the values document of one plan
  (JSON; every measure the tools know whatever the files tick, with `tools_stamp()`), computed once per design and
  stored; `measure_lines` labels it with a measures file in under a millisecond (studio-next's Numbers, AP16).
- `check_plan(brief, plan, files)`: the archive's plan checker and, per ticked line of the project's criteria and goals,
  whether a tool covered it, and why not where it could not (a missing brief part, a changed number, an unknown line, the
  plan off the grid, no tool). The rule set is `base-2026-10-22` (docs/open_walls.md section 2, package P2, H117; its
  areas, widths, proportions and free wall passage measured inside the walls, AP49, H127): the
  five app checks (the plan readable, every room one region, the entrance, every door on the boundary of its two rooms,
  every room reached) in `valid` and the gate D1 (a); every other rule is a line of the project's criteria, added to
  `valid` when the line is ticked (`effective_ruleset`, the overlay `ticks`), so `valid` means "a plan, meeting the
  ticked design rules". The plan is read in the model M2 (`stc.plan2`: room lines, free-standing walls, several doors per
  room; an older plan lifted, its Open kitchen a Kitchen with room lines) and measured by `geom` (cells), `plan2` (the
  access graph), `plan2_checks` (`plan2_checks`: regions and the free wall passage, until the plan2 family holds them)
  and `furn2` (the Furnisher on plan2's request), with the entrance requirement AR30. `run_measure(..., ruleset=
  "base-2026-10-13")` still measures and judges as before (the archive's measures geom and furn, no ticks).
- The room inside the walls (decision AP49, studio-next/WALLS_FURNITURE.md 4.2, H127): every wall a panel of `PANEL_M`
  (0.15 m, one number, `stc.plan2.PANEL_M`) centred on its grid line; the areas, widths, proportions, the daylight
  floor, the free wall passage and the furniture of a plan read in the model M2 are those of its clear rooms; the panel
  is in `tools_stamp()`, so values computed with another are computed again. The minimums and maximums of the rules,
  written for the wall centre lines, are lowered once by the wall allowance for the panel the rule set measures with
  (decision AP50, `stc.evals.allowance`, section 4.2.1 of WALLS_FURNITURE.md): a width less one panel (2.5 m: 2.35 m),
  a minimum area to match (16 m²: 14.68 m²), a maximum area of the compact room (45 m²: 43.02 m²); ratios and counts
  stay. `ticks_overlay` adds the rules so converted, `max_area_of` the maxima; the base-2026-10-21 of the centre lines
  keeps the numbers as written.
- `picture(brief, plan, path)`: the plan as a PNG (the vendored renderer with furniture where the plan parses, else a
  plain drawing of the grid).
- `compare_reports(design, review, files)`: the lines where the design report and the review report differ.

The tools follow whatever the four files say (H035): they read the ticked lines and their ids, map each id they know
to a computation (`designfiles.TOOL_NUMBERS` holds the numbers the tools use) and report every other line as "judge
yourself" with the reason; a removed id is not read. A brief the archive's tools cannot read (`brief.shape_of` gives
reasons) is said so plainly; nothing is guessed. Nothing here writes into the archive or into `sources/`.
"""
from __future__ import annotations

import copy
import hashlib
import json
import math
import re
from collections import Counter
from pathlib import Path

from .. import plan2 as P
from . import brief as B
from . import designfiles as DF
from . import roomtypes as RT
from . import zones as Z

# the tools' rule set (docs/open_walls.md 2.3, H117): the app checks and the gate; the design rules join it through the
# ticks of the project's criteria (`effective_ruleset`). RULESET_BEFORE: the rule set of every new design until then.
RULESET = "base-2026-10-22"
RULESET_BEFORE = "base-2026-10-13"
# the furniture set in force (H204, decision IN45; `stc.evals.measures.furnsets`, the sets in src/stc/data/furniture_sets):
# the library the Furnisher places from when nobody switches (`--furniture-set`, `furnsets.use`, `furniture_set=`).
# "pinned" is the Furnisher at the pinned commit, unchanged; any other set measures and judges under its own rule set
# id (`<base>+<overlay sha256>@<set>`) and its own furniture cache. Martin's decision of IN45 is this one line.
# H206 (IN47, "use this new version immediately"): the Furnisher at 8130eaf (H205's fallback pieces and the shower of
# 1- and 2-room bathrooms); "pinned" stays a switch (`--furniture-set pinned`, `STC_FURNITURE_SET=pinned`).
# 2026-12-20: the Furnisher at 8b81e91, which is 8130eaf with smaller fallback pieces for the living room (nine rules,
# each with its own deduction); a room the regular pieces furnish completely is answered as before.
FURNITURE_SET = "furnisher-8b81e91"


def furniture_set_in_use(name: str | None = None) -> str:
    """`name`, else the set a caller switched to (`furnsets.current`), else `FURNITURE_SET`; checked."""
    from ..evals.measures import furnsets as FS
    return FS.effective(name or FS.current() or FURNITURE_SET)
# the panel of every wall (decisions AP47 to AP49): one number of the tools, the model's
PANEL_M = P.PANEL_M
# the panel a rule set of the model measures with where it is not PANEL_M: base-2026-10-21 (H117) was built on the wall
# centre lines, so a plan judged by it is measured there (a panel of 0); every later one inside the walls (AP49)
RULESET_PANEL = {"base-2026-10-21": 0.0}


def panel_of(ruleset: str | dict | None) -> float:
    """The panel the plans judged by `ruleset` (an id, an effective id `<base>+<sha>` or a resolved rule set) are measured
    with: `RULESET_PANEL` of its root, else `PANEL_M`."""
    rid = ruleset if isinstance(ruleset, str) else ((ruleset or {}).get("root") or (ruleset or {}).get("ruleset") or RULESET)
    return RULESET_PANEL.get(str(rid).split("+")[0], PANEL_M)
CHECKER = "the plan checker (stc floorplan check)"
MEASURER = "the measure command (stc floorplan measure)"
GRID_LINE = "layout-on-grid"
OPEN_KITCHEN_LINE = "open-kitchen-contact"

# criteria id -> (rule names of the checker, brief parts the line needs, note) under RULESET: "parse" is the drawing's
# own check, "GRID" and "MAXAREA" are computed here (the cell form of the plan; room areas against the maxima), "OKDEF"
# is the open kitchen's definition (always read, never failed: open_walls.md 2.4)
CRITERIA_RULES = {
    "complete-layout": (["parse"], [], ""),
    GRID_LINE: (["GRID"], [], ""),
    "programme-rooms": (["R1"], ["apartment_type"], "a `programme` part is not read by the checker"),
    "min-room-area": (["R2"], [], ""),
    "min-room-width": (["R3"], [], ""),
    "max-room-area": (["MAXAREA"], [], ""),
    "room-one-piece": (["S1"], [], ""),
    "no-hole-or-pinch": (["S2"], [], ""),
    "max-corners": (["R4'"], [], ""),
    "max-elongation": (["R6"], [], ""),
    "window-habitable": (["R7"], ["edges"], ""),
    OPEN_KITCHEN_LINE: (["OKDEF"], [], ""),
    "reach-through-circulation": (["R8"], ["entrance"], ""),
    "entrance-into-hub": (["R8", "R11"], ["entrance"], ""),
    "entrance-on-door-wall": (["R12"], ["entrance"], "with a fixed entrance (or only the building's door) the door wall is exactly those sides"),
    "interior-door-form": (["DOOR", "DOORW"], [], ""),
    "one-door-per-room": (["R13"], [], ""),
    "legacy-point-door": (["DOOR"], [], "point doors are archive plans only; for a plan with 2-cell doors DOOR judges the 2-cell form"),
    "opening-width": (["OPENW"], [], ""),
    "wall-beside-opening": (["STUB"], [], ""),
    "free-wall-passage": (["FREE"], [], ""),
    "furniture-min-score": (["F60"], ["apartment_type", "edges"], ""),
    "furniture-quality-threshold": (["D1a"], ["apartment_type", "edges"], "the TARGET line: valid, every furnished room complete, score >= the gate"),
    "loggia-in-larger-apartments": (["ZONE"], ["apartment_type"], ""),
    "loggia-on-facade": (["ZONEPART"], [], ""),
    "loggia-entry": (["ZONEPART"], [], ""),
    "storage-room-entry": (["ZONEPART"], [], ""),
    # H194: the lines from Martin's ratings of rounds 1 and 2 (`rules.builtin_design` on `design_facts`)
    "no-hall-on-facade": (["HALLF"], ["edges"], ""),
    "entrance-into-hall": (["ENTH"], ["entrance"], ""),
    "sleeping-rooms-off-the-hall": (["SLEEPH"], ["entrance"], ""),
    "private-rooms-enclosed": (["ENCL"], [], ""),
    "no-wall-jog": (["JOG"], [], ""),
    "short-hall": (["HALLD"], ["entrance"], ""),
    # H196: the lines from Martin's ratings of round 3
    "bedroom-largest": (["BEDL"], [], ""),
    "kitchen-off-living-open": (["KOPEN"], ["entrance"], ""),
}
DESIGN_RULES = ("HALLF", "ENTH", "SLEEPH", "ENCL", "JOG", "HALLD", "BEDL", "KOPEN")
DESIGN_NA = {"BEDL": "the plan has no bedroom or no children's room", "KOPEN": "the plan has no separate kitchen (none, or every kitchen open)"}
# the same under RULESET_BEFORE (a plan measured with `ruleset="base-2026-10-13"`)
CRITERIA_RULES_BEFORE = {
    "complete-layout": (["parse"], [], ""),
    GRID_LINE: (["GRID"], [], ""),
    "programme-rooms": (["R1"], ["apartment_type"], "a `programme` part is not read by the checker"),
    "min-room-area": (["R2"], [], ""),
    "min-room-width": (["R3"], [], ""),
    "max-room-area": (["MAXAREA"], [], ""),
    "room-one-piece": (["S1"], [], ""),
    "no-hole-or-pinch": (["S2"], [], ""),
    "max-corners": (["R4'"], [], ""),
    "max-elongation": (["R6"], [], ""),
    "window-habitable": (["R7"], ["edges"], ""),
    "open-kitchen-contact": (["R10"], [], ""),
    "reach-through-circulation": (["R8"], ["entrance"], ""),
    "entrance-into-hub": (["R8", "R11"], ["entrance"], ""),
    "entrance-on-door-wall": (["R12"], ["entrance"], "with a fixed entrance (or only the building's door) the door wall is exactly those sides"),
    "interior-door-form": (["DOOR"], [], ""),
    "one-door-per-room": (["R13"], [], ""),
    "legacy-point-door": (["DOOR"], [], "point doors are archive plans only; for a plan with 2-cell doors DOOR judges the 2-cell form"),
    "furniture-min-score": (["F60"], ["apartment_type", "edges"], ""),
    "furniture-quality-threshold": (["D1a"], ["apartment_type", "edges"], "the TARGET line: valid, every furnished room complete, score >= the gate"),
    "loggia-in-larger-apartments": (["ZONE"], ["apartment_type"], ""),
    "loggia-on-facade": (["ZONEPART"], [], ""),
    "loggia-entry": (["ZONEPART"], [], ""),
    "storage-room-entry": (["ZONEPART"], [], ""),
}
# H192: the zone requirement lines of the master (d53c9f2f) the zone check judges ("ZONEPART"): line id -> (zone type,
# the part of `zones.judge`); what the line asks is read from its sentence (`zones.requirement`)
ZONE_LINES = {"loggia-on-facade": ("Loggia", "facade"), "loggia-entry": ("Loggia", "entry"), "storage-room-entry": ("Storage room", "entry")}
# the app checks of RULESET (docs/open_walls.md 2.1): always on, whatever the criteria tick
APP_CHECKS = ("parse", "S1", "S2", "R12", "DOOR", "REACH")
ZONE_MIN_ROOMS = 4      # loggia-in-larger-apartments: from this apartment type on (TOOL_NUMBERS)
ZONE_MIN_COUNT = 1      # loggia-in-larger-apartments: at least this many loggias (TOOL_NUMBERS)
CRITERIA_NO_TOOL = {
    "max-hall-width": "no tool checks a hall's width against a maximum; the clear width and the rectangle of every room are in the measure room-width",
}
# the maxima of max-room-area as written for the wall centre lines (the H034 numbers); a room measured inside the walls is
# held to them less the wall allowance (AP50, `max_area_of`), the numbers of its line (TOOL_NUMBERS)
MAX_AREA = {"Living room": 45.0, "Studio": 45.0, "Bedroom": 25.0, "Children": 20.0, "Kitchen": 16.0, "Bathroom": 9.0, "WC": 4.0,
            "Corridor": 12.0, "Open kitchen": 12.0}
# goal id -> (measure ids that report it, brief parts the line needs)
GOAL_MEASURES = {
    "high-furniture-score": (["apartment-furniture-score"], ["apartment_type"]),
    "simple-room-shapes": (["room-corners"], []),
    "little-dark-area": (["daylight-depth"], ["edges"]),
    "private-sleeping-rooms": (["zoning-paths", "walk-through-rooms", "door-depth"], ["entrance"]),
    "windows-several-directions": (["window-directions"], ["edges"]),
    "little-hall-area": (["hall-share"], []),
    "wet-rooms-window": (["wet-rooms-outside-wall"], ["edges"]),
    "daylit-hall": (["hall-daylight"], ["edges"]),
}
# measure id -> brief parts the line needs ("Where the brief gives ...")
MEASURE_NEEDS = {
    "room-outside-wall": ["edges"], "door-tree": ["entrance"], "apartment-furniture-score": ["apartment_type"],
    "daylight-depth": ["edges"], "zoning-paths": ["entrance"], "walk-through-rooms": ["entrance"], "door-depth": ["entrance"],
    "window-directions": ["edges"], "wet-rooms-outside-wall": ["edges"], "hall-daylight": ["edges"],
    "north-only-rooms": ["orientation", "edges"], "hall-area-per-door": ["entrance"],
}
MEASURE_IDS = [i for (f, i) in DF.TOOL_NUMBERS if f == "measures"]
# measures whose line takes the brief's windows where it gives them; the tools only know the window model
WINDOW_MEASURES = ("daylight-depth", "window-directions", "north-only-rooms")
DEPTHS_M = (3.75, 4.375, 5.625, 6.25)          # daylight-depth: the depth and the sensitivity depths of its line
HALL_DEPTH_M = 3.75                            # hall-daylight

TYPES9 = ["Living room", "Studio", "Bedroom", "Children", "Kitchen", "Open kitchen", "Bathroom", "WC", "Corridor"]
COUNTED = ("Living room", "Studio", "Bedroom", "Children")             # apartment-type-drawn
HABITABLE = ("Living room", "Studio", "Bedroom", "Children", "Kitchen")
SLEEP = ("Bedroom", "Children")
DAY = ("Living room", "Studio", "Kitchen", "Open kitchen")
WET = ("Bathroom", "WC")
GROUPS = {"day": DAY, "sleeping": SLEEP, "wet": WET, "circulation": ("Corridor",)}
WINDS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
DIR_BEARING = {"N": 0, "E": 90, "S": 180, "W": 270}


# -------------------------------------------------------------------------------------------------- shared steps ---

def _has(brief: dict, part: str) -> bool:
    if part == "entrance":
        return bool(brief.get("entrance") or brief.get("entrance_wall") or brief.get("default_entrance"))
    if part == "orientation":
        return isinstance(brief.get("orientation"), dict) and brief["orientation"].get("north_deg") is not None
    v = brief.get(part)
    return v not in (None, [], {}, "")


def polygon_form(plan) -> bool:
    """The plan is written as room polygons in metres (the polygon form, toolbox.md "Moved from the protocol"), not in the cell form."""
    return isinstance(plan, dict) and (plan.get("form") == "polygons_m" or ("rooms" in plan and "grid" not in plan))


def plan_problems(plan) -> list[str]:
    """The form of the plan (protocol section 4): `stc.plan2.form_problems`, today's words for `grid`, `legend` and
    `doors` and the same for the two lists of drawing format 2 (`open`, `walls`)."""
    return P.form_problems(plan)


# the words of `stc.plan2.malformed` that name a side of the format 2 lists where it may not lie (the rest of its words
# are the cells' and the doors', which the checker's rules judge: parse 1 and 2, DOOR)
_LIST_WORDS = re.compile(r"^(open \d+ |free wall \d+ |the side at )")


def list_problems(brief: dict, plan: dict, zt: dict | None = None) -> list[str]:
    """Why the sides a drawing of format 2 lists do not lie where they may (the first app check, `parse` 2,
    docs/open_walls.md 2.1): a room line or a door between the two rooms it names, a free-standing wall inside the one
    room it names, nothing on the outline but the entrance, no side in two states; [] for a plan without the lists. Read
    before measuring, on the plan as drawn (zone types in force allowed)."""
    if not P.is_format2(plan):
        return []
    rows = list((brief.get("outline") or {}).get("rows") or [])
    names = [t["name"] for t in Z.in_force(zt)] if zt else []
    return [p for p in P.malformed(rows, plan, names) if _LIST_WORDS.match(p)]


def _design_rules(rs: dict | None) -> list[str]:
    """The design rules a resolved rule set added to `valid` through the overlay `ticks` ("R8 v5", ...)."""
    out = []
    for o in (rs or {}).get("overlays") or []:
        if (o.get("overlay") or {}).get("overlay") == "ticks":
            out += [f"{a['rule']} v{a['version']}" for a in o["overlay"].get("add") or []]
    return out


def fallback_words(f: dict) -> str | None:
    """A room's fallback piece in plain words (H206): "bathtub 1.60 m and ... (instead of ...), 2 points off the room
    score"; None for a room furnished with its regular pieces."""
    fb = (f or {}).get("fallback")
    if not fb:
        return None
    pen = fb.get("penalty") or 0
    return f"{fb.get('label')}, " + (f"{pen:g} point{'' if pen == 1 else 's'} off the room score" if pen else "no points off")


def optional_words(f: dict) -> str | None:
    """A room that does without an optional piece in plain words (H212, IN49), in the form of `fallback_words`: "no
    dining table, 10 points off the room score"; None for a room that placed every piece it asks for."""
    mo = (f or {}).get("missing_optional")
    if not mo:
        return None
    pen = mo.get("penalty") or 0
    return f"{mo.get('label')}, " + (f"{pen:g} point{'' if pen == 1 else 's'} off the room score" if pen else "no points off")


def furniture_facts(fa: dict | None, fr: dict, name=lambda c: c) -> dict | None:
    """The furniture block of a check and of a plan's stored facts (H206): {score, every_room_complete, rooms: {letter:
    {score, complete, missing_steps, overlaps?, fallback?, fallback_words?, missing_optional?, missing_optional_words?}}},
    and `verdict` "furnisher" where the Furnisher's answer gave the verdict (H212; absent: the Composer computed it)."""
    if not fa:
        return None
    rooms = {}
    for c, f in fr.items():
        if not f:
            continue
        x = {k: f.get(k) for k in ("score", "complete", "missing_steps")}
        if f.get("overlaps"):
            x["overlaps"] = f["overlaps"]
        if f.get("fallback"):
            x["fallback"] = f["fallback"]
            x["fallback_words"] = fallback_words(f)
        if f.get("missing_optional"):
            x["missing_optional"] = f["missing_optional"]
            x["missing_optional_words"] = optional_words(f)
        rooms[name(c)] = x
    out = {"score": fa.get("score"), "every_room_complete": fa.get("complete"), "rooms": rooms}
    if fa.get("verdict"):
        out["verdict"] = fa["verdict"]
    return out


def model_ruleset(rid: str) -> dict:
    """The authored rule set `rid` of the plan's model M2 as stored, `src/stc/data/rulesets/model_<rid>.json`: kept apart
    from the archive's rule sets (`ruleset_<id>.json`, which the archive's import writes into the archive and its counts
    expect) until the archive judges by it (package P5 of docs/open_walls.md); an archive rule set of that id otherwise."""
    from ..evals import rulesets as RS
    return RS.raw_ruleset(rid)


def _reads_model(ruleset: str | dict) -> bool:
    """True for a rule set that reads the plan's model M2 (its measure families name `plan2`)."""
    doc = model_ruleset(ruleset) if isinstance(ruleset, str) else ruleset
    return "plan2" in (doc.get("reads") or [])


# ------------------------------------------------------------------------------- the numbers of the lines (H187) ---
# Which rule a criteria line's numbers go into (WP-A of scratch/H185/numbers_from_text_design.md): the numbers are read
# by `designfiles.read_line` (by position, guarded by count and unit) and typed inside the walls; they reach the rule set
# through `ticks_overlay` only where they differ from the rule the reference alone gives, so the master's numbers give
# today's overlay and rule set id byte for byte.
_W_GROUPS = (("Living room", "Studio", "Bedroom", "Children", "Kitchen"), ("Bathroom", "Open kitchen"), ("WC", "Corridor"))
_MAX_ORDER = ("Living room", "Studio", "Bedroom", "Children", "Kitchen", "Bathroom", "WC", "Corridor", "Open kitchen")
_SIZE_LINES = ("min-room-area", "min-room-width", "max-room-area", "free-wall-passage")


def _n(v: float):
    """A number as JSON writes it: a whole number as an int, else to 6 decimals."""
    return int(round(v)) if abs(v - round(v)) < 1e-9 else round(v, 6)


def _programme_args(vals: list[float]) -> dict:
    """R1's `args` from the numbers of programme-rooms: the children's rooms of 3, 4 and 5 rooms, the kitchens, the two
    apartment types with an optional WC (the labels and "at most 1 time" are fixed)."""
    from ..evals import rulesets as RS
    lib = RS.library_rule("R1", 2)["args"]
    req = copy.deepcopy(lib["required"])
    for k, c in zip(("3r", "4r", "5r"), vals[5:8]):
        req[k] = ["Living room", "Bedroom"] + ["Children"] * int(round(c)) + ["Bathroom"]
    wc = {f"{int(round(v))}r" for v in vals[9:11]}
    opt = {k: (["WC", "Corridor"] if k in wc else ["Corridor"]) for k in ("1r", "2r", "3r", "4r", "5r")}
    return {"required": req, "optional_at_most_once": opt, "kitchens_exactly": int(round(vals[8]))}


def line_rule_numbers(lid: str, vals: list[float]) -> tuple[str, int, dict] | None:
    """(rule, version, the entry's numbers) of a criteria line's read numbers: `param`, `args` or `leaf` + `param`, as an
    entry of the overlay `ticks` or (D1a, in the base's gate) its `set`; None for a line whose numbers no rule takes."""
    g = P.G
    if lid == "min-room-area":
        return "R2", 3, {"param": {"by_room_type": {t: _n(v) for t, v in zip(TYPES9, vals)}}}
    if lid == "min-room-width":
        return "R3", 3, {"param": {"by_room_type": {t: _n(vals[2 * i] / g) for i, grp in enumerate(_W_GROUPS) for t in grp}}}
    if lid == "free-wall-passage":
        return "FREE", 2, {"param": _n(vals[0] / g)}
    if lid == "max-corners":
        return "R4'", 1, {"param": _n(vals[0])}
    if lid == "max-elongation":
        return "R6", 3, {"param": _n(vals[0])}
    if lid == "window-habitable":
        return "R7", 2, {"param": _n(vals[0] / g)}
    if lid == "opening-width":
        return "OPENW", 1, {"args": {"min_sides": _n(vals[0] / g)}}
    if lid == "wall-beside-opening":
        return "STUB", 1, {"args": {"min_sides": _n(vals[0] / g)}}
    if lid == "furniture-min-score":
        return "F60", 2, {"leaf": "apartment.furn2.score", "param": _n(vals[0])}
    if lid == "furniture-quality-threshold":
        return "D1a", 2, {"leaf": "apartment.furn2.score", "param": _n(vals[0])}
    if lid == "programme-rooms":
        return "R1", 2, {"args": _programme_args(vals)}
    if lid == "entrance-into-hall":
        return "ENTH", 1, {"args": {"check": "entrance_hall", "min_rooms": int(round(vals[0]))}}
    if lid == "sleeping-rooms-off-the-hall":
        return "SLEEPH", 1, {"args": {"check": "sleeping_via_day", "max_count": int(round(vals[0]))}}
    if lid == "no-wall-jog":
        return "JOG", 1, {"args": {"check": "wall_jog", "offset_grids": _n(vals[0] / g), "max_count": 0}}
    if lid == "short-hall":
        return "HALLD", 1, {"args": {"check": "hall_per_door", "max_m2": _n(vals[0])}}
    return None


def _same(a, b) -> bool:
    if isinstance(a, dict) and isinstance(b, dict):
        return set(a) == set(b) and all(_same(a[k], b[k]) for k in a)
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(_same(x, y) for x, y in zip(a, b))
    if isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool) and not isinstance(b, bool):
        return abs(a - b) < 1e-9
    return a == b


def _differs(ref: dict, nums: dict) -> bool:
    """True when the numbers `nums` (an entry's param / args / leaf + param) differ from the resolved rule `ref`."""
    from ..evals import rulesets as RS
    if "leaf" in nums:
        leaves = [l for l in RS._leaves(ref) if l.get("measure") == nums["leaf"]]
        return not leaves or not all(_same(l.get("param"), nums["param"]) for l in leaves)
    if "param" in nums and not _same(ref.get("param"), nums["param"]):
        return True
    if "args" in nums and not _same({k: (ref.get("args") or {}).get(k) for k in nums["args"]}, nums["args"]):
        return True
    return False


def read_rule_numbers(files: dict, base: str = RULESET) -> dict:
    """{(rule, version): numbers} of the ticked criteria lines whose numbers the tools read (`designfiles.read_line`
    "tool" with `values`); the numbers of the sizes (min-room-area, min-room-width, free-wall-passage) only for a base
    measured inside the walls of the tools' panel, which is what they are typed for."""
    out = {}
    inside = abs(panel_of(base) - PANEL_M) < 1e-12
    for x in DF.ticked(files, "criteria"):
        if not x["id"]:
            continue
        rd = DF.read_line(x)
        if rd["status"] == "tool" and rd.get("table"):
            if x["id"] in _SIZE_LINES and not inside:
                continue
            hit = table_rule_numbers(x)
            if hit:
                out[(hit[0], hit[1])] = hit[2]
            continue
        if rd["status"] != "tool" or rd["values"] is None:
            continue
        if x["id"] in _SIZE_LINES and not inside:
            continue
        hit = line_rule_numbers(x["id"], rd["values"])
        if hit:
            out[(hit[0], hit[1])] = hit[2]
    return out


def _sized(v, f):
    """`f` of a size, per apartment type where it differs by apartment type (`{"by_apt_type": ...}`)."""
    if isinstance(v, dict) and "by_apt_type" in v:
        return {"by_apt_type": {a: f(x) for a, x in v["by_apt_type"].items()}}
    return f(v)


def table_rule_numbers(x: dict) -> tuple[str, int, dict] | None:
    """(rule, version, the entry's numbers) of a criteria line the table "Room types" feeds (H192, `roomtypes`): R2's
    and R3's `param` per room type (a value per apartment type where an override column makes them differ), R1's `args`
    from the count columns, the Allowed column and the line's number of kitchens; None for max-room-area (no rule, the
    maxima go through `max_areas`)."""
    lid, tbl = x["id"], x["room_types"]
    if lid == "min-room-area":
        v = RT.sizes(tbl, "min_area", DF.master_sizes(lid))
        return "R2", 3, {"param": {"by_room_type": {t: _sized(v[t], _n) for t in TYPES9}}}
    if lid == "min-room-width":
        v = RT.sizes(tbl, "min_width", DF.master_sizes(lid))
        return "R3", 3, {"param": {"by_room_type": {t: _sized(v[t], lambda w: _n(w / P.G)) for t in TYPES9}}}
    if lid == "programme-rooms":
        args, _ = RT.r1_args(RT.programme(tbl), DF.read_line(x)["kitchens"])
        return "R1", 2, {"args": args}
    return None


def max_areas(files: dict | None) -> dict | None:
    """{room type: maximum inside the walls} of a ticked max-room-area line whose numbers the tools read and differ from
    the master's (from the table "Room types" where the file has it, H192: a value may differ by apartment type,
    `{"by_apt_type": ...}`); None for the tools' own (`MAX_AREA` less the wall allowance)."""
    for x in DF.ticked(files or {}, "criteria"):
        if x["id"] == "max-room-area":
            rd = DF.read_line(x)
            if rd["status"] == "tool" and rd.get("table"):
                if not rd["changed"]:
                    return None
                v = RT.sizes(x["room_types"], "max_area", DF.master_sizes("max-room-area"))
                return {t: _sized(v[t], lambda a: round(a, 6)) for t in _MAX_ORDER}
            if rd["status"] == "tool" and rd["values"] is not None:
                return {t: round(v, 6) for t, v in zip(_MAX_ORDER, rd["values"])}
    return None


def loggia_numbers(x: dict) -> tuple[int, int]:
    """(from which apartment type, how many loggias at least) of loggia-in-larger-apartments: the line's numbers where the
    tools read them, else the tools' own (4, 1)."""
    rd = DF.read_line(x)
    if rd["status"] == "tool" and rd["values"] is not None:
        return int(round(rd["values"][0])), int(round(rd["values"][1]))
    return ZONE_MIN_ROOMS, ZONE_MIN_COUNT


def grid_in_force(files: dict) -> bool:
    """The plan must lie on the grid: the line layout-on-grid is ticked, or the criteria hold no such line at all (IN28:
    the three format lines left the master on 2026-11-22; a file without the line keeps its rule)."""
    lines = [x for x in files.get("criteria") or [] if x.get("id") == GRID_LINE]
    return any(x["ticked"] for x in lines) if lines else True


_EFFECTIVE: dict = {}


def ticks_overlay(files: dict | None = None, base: str = RULESET) -> dict:
    """The overlay `ticks` (docs/open_walls.md 2.3): the design rules of every ticked line of the project's criteria
    (`files`, default the master copy; a run without criteria.md reads the master copy's ticks, as the fixed rule set
    did) added to `valid`, as the rule set `base` maps lines to rules (its `ticks`). Since H187 a ticked line's numbers
    that the tools read (`designfiles.read_line`) go into its rule's entry (`param`, `args`, `leaf`) where they differ
    from the reference, and the gate's D1a gets them through `set`; a line whose numbers the tools cannot use still adds
    its rule with the rule set's numbers and is left to the agent's judgement. A rule whose numbers the wall allowance
    converts (its `allowance`, AP50) is added with the panel of `base` (`panel_of`), so a rule set measured inside the
    walls holds the centre-line numbers less the allowance (2.35 m for 2.5 m) and one measured on the centre lines the
    numbers as written."""
    from ..evals import rulesets as RS
    files = files if files is not None else DF.load(DF.master_dir())
    if "criteria.md" in (files.get("missing") or []):
        files = DF.load(DF.master_dir())
    ticks = (model_ruleset(base).get("ticks") or {}).get("criteria") or {}
    on = {x["id"] for x in DF.ticked(files, "criteria") if x["id"]}
    add = sorted({(r, v) for lid, rv in ticks.items() if lid in on for r, v in rv})
    # a rule whose numbers were written for the wall centre lines is added with the panel `base` measures with, which
    # converts them by the wall allowance (AP50, `stc.evals.allowance`): the rule set records the real numbers
    pm = panel_of(base)
    # H187: the numbers of the lines, where the tools read them and they differ from the rule the reference alone gives
    # (so the master's numbers give today's overlay byte for byte)
    nums = read_rule_numbers(files, base)
    entries = []
    for r, v in add:
        e = dict({"rule": r, "version": v, "in": "valid"}, **({"panel_m": pm} if RS.library_rule(r, v).get("allowance") else {}))
        n = nums.get((r, v))
        if n is not None and _differs(RS._rule_entry({k: e[k] for k in ("rule", "version", "panel_m") if k in e}), n):
            e.update(copy.deepcopy(n))
        entries.append(e)
    ov = {"overlay": "ticks", "base": base, "title": "the design rules of the ticked lines of the Design Knowledge (criteria.md)",
          "add": entries}
    sets = []
    base_rules = {(e.get("rule"), e.get("version")): e for e in model_ruleset(base).get("rules") or [] if isinstance(e, dict)}
    for (r, v), n in sorted(nums.items()):
        if (r, v) in base_rules and (r, v) not in add and _differs(RS._rule_entry(base_rules[(r, v)]), n):
            sets.append(dict({"rule": r, "version": v}, **copy.deepcopy(n)))
    if sets:
        ov["set"] = sets
    return ov


def effective_ruleset(files: dict | None = None, base: str = RULESET, furniture_set: str | None = None) -> dict:
    """The resolved rule set a plan is judged by under the project's criteria `files` (default the master copy): `base`
    with the overlay `ticks_overlay(files)`, id `<base>+<overlay sha256>` (registered for this process, so a reader that
    names rule sets by id finds it). Kept per overlay. Under a furniture set other than `pinned` (`furniture_set`, default
    `furniture_set_in_use()`, H204) the rule set names it: id `<base>+<overlay sha256>@<set>` and a field
    `furniture_set` (name, library and CLI sha256), so a verdict under one set is never taken for another's."""
    from ..evals import rulesets as RS
    from ..evals.measures import furnsets as FS
    fs = furniture_set_in_use(furniture_set)
    ov = ticks_overlay(files, base)
    k = (base, RS.overlay_sha256(ov), fs)
    if k not in _EFFECTIVE:
        rs = RS.resolve(model_ruleset(base), [ov])
        if fs != FS.PINNED:
            d = FS.load(fs)
            rs["furniture_set"] = {"name": fs, "commit": d["source"]["commit"], "library_sha256": d.get("library_sha256"),
                                   "cli_sha256": d["cli_sha256"]}
            rs["ruleset"] = f"{rs['ruleset']}@{fs}"
        RS.register(rs)
        _EFFECTIVE[k] = rs
    return _EFFECTIVE[k]


def table_of(files: dict | None) -> dict | None:
    """The table "Room types" of the criteria `files` (default the master copy), None without one (H192)."""
    files = files if files is not None else DF.load(DF.master_dir())
    return next((x["room_types"] for x in files.get("criteria") or [] if x.get("room_types") is not None), None)


def zone_list(zl: dict, files: dict | None) -> dict:
    """The zone list in force (H192): `zl` (from `zones.md`) as it is; where no `zones.md` exists, the zone rows of the
    criteria's table "Room types" with its requirement lines (`zones.from_table`); a size of the table that differs from
    `zones.md` is named in the list's notes."""
    tbl = table_of(files)
    if tbl is None:
        return zl
    if zl.get("missing") and RT.zone_rows(tbl):
        crit = (files if files is not None else DF.load(DF.master_dir())).get("criteria") or []
        return Z.from_table(tbl, crit)
    notes = Z.table_notes(zl, tbl)
    return dict(zl, notes=list(zl.get("notes") or []) + notes) if notes else zl


def run_measure(brief: dict, plan: dict, zones: dict | None = None, *, files: dict | None = None, ruleset: str | None = None,
                furniture_set: str | None = None, furnish: bool = True) -> dict:
    """The plan measured in memory by the archive's code: {shape, fit, notes, meas, result, ruleset, model, zones}.
    `zones`: the zone list in force (`zones.load`), default the master copy. A plan with zones of listed types is
    measured with the zone cells taken out (`zones.prepare`; `brief_used` and `plan_used` are what the checker saw).

    Under the tools' rule set (`ruleset` None: `RULESET`, which reads the plan's model M2) the plan is read with its room
    lines and free-standing walls (an older plan lifted) and measured by `measure_model` (geom, plan2, plan2_checks,
    furn2); `result` is the verdict of `effective_ruleset(files)` (`files`: the project's criteria, default the master
    copy; `check_plan` judges again when it is given other files); a plan whose listed sides lie where they may not is
    malformed (`list_problems`). Under a rule set that does not read the model (`ruleset="base-2026-10-13"`) the plan is
    measured by `designer.check.measure` (geom, furn) and judged by that rule set, as before.

    The furniture set (H204): `furniture_set`, default `furniture_set_in_use()`; a set other than `pinned` is recorded
    in `furniture_set` of the result and names the rule set (`effective_ruleset`).

    `furnish=False` (H230, the fill's plan rules first): the plan's model is measured without the Furnisher
    (`measure_model(furnish=False)`); the furniture is then not computed and every rule that reads it says so, and the
    result says `furnished: False` (a key a full result never has). Default: as before."""
    from ..evals.measures import furnsets as FS
    fset = furniture_set_in_use(furniture_set)
    if fset != FS.PINNED and furniture_set is None and FS.current() is None and not _reads_model(ruleset or RULESET):
        fset = FS.PINNED        # H206: a rule set of the archive's family furn knows only the pinned Furnisher; the set in force is furn2's
    probs = plan_problems(plan)
    zl = zone_list(zones if zones is not None else Z.load(), files)
    zinfo = None
    if not probs:
        zinfo = Z.prepare(brief, plan, zl)
    b_used, p_used = (zinfo["brief"], zinfo["plan"]) if zinfo and zinfo["brief"] is not None else (brief, plan)
    shape, fit, notes = B.shape_of(b_used)
    rs_id = ruleset or RULESET
    model = _reads_model(rs_id)
    if model and not probs and not fit:
        probs = list_problems(brief, plan, zl)
    out = {"shape": shape, "fit": fit, "notes": notes, "meas": None, "result": None, "ruleset": None, "plan_problems": probs,
           "zones": zinfo, "brief_used": b_used, "plan_used": p_used, "model": model}
    if fset != FS.PINNED:
        out["furniture_set"] = fset
    if not furnish:
        out["furnished"] = False
    if fit or out["plan_problems"]:
        return out
    from ..designer import check as CK
    from ..evals import rulesets as RS
    lay = {"grid": list(p_used["grid"]), "legend": dict(p_used["legend"]), "doors": [dict(d) for d in p_used.get("doors") or []]}
    if model:
        for k in ("open", "walls"):
            if p_used.get(k):
                lay[k] = [dict(e) for e in p_used[k]]
    out["shape_block"] = B.shape_block(shape)
    if not model and fset != FS.PINNED:
        raise FS.FurnitureSetError(f"the rule set {rs_id} measures with the archive's family furn, which knows only the pinned "
                                   f"Furnisher; the furniture set {fset} works with the rule sets of the plan's model (furn2)")
    with FS.use(fset):
        pick = None
        if model and furnish:
            from . import shaft_pick as SP
            if SP.enabled():
                pick = SP.picker(brief, plan)
        meas = (measure_model(shape, out["shape_block"], lay, panel_of(rs_id), furniture_set=fset, furnish=furnish, pick=pick) if model
                else CK.measure(shape, out["shape_block"], lay))
    if meas.get("parse_errors") and zinfo and zinfo["unknown"]:
        bad = {(plan.get("legend") or {}).get(ch): why for ch, why in zinfo["unknown"].items()}
        errs = [e for e in meas["parse_errors"] if not any(e.startswith(f"unknown room type {t};") for t in bad)]
        meas["parse_errors"] = list(bad.values()) + errs
    out["meas"] = meas
    rs = effective_ruleset(files, rs_id, fset) if model else RS.resolve(rs_id)
    out["ruleset"] = rs
    if meas["m"] is not None:
        out["result"] = CK.judge(rs, meas["m"])
    return out


def rejudge(r: dict, files: dict | None) -> dict:
    """The verdict of a measured plan (`run_measure` result `r`) under the project's criteria `files`: for a plan read in
    the model M2 judged again when the effective rule set of `files` is not the one it was judged by (`r` is updated, so
    every later reader of `r` sees the same verdict); a plan measured under an older rule set keeps its verdict."""
    mx = max_areas(files) if files is not None else None
    if mx is not None:
        r["maxima"] = mx            # the project's maxima of max-room-area (H187), for `check_detail`
    else:
        r.pop("maxima", None)
    if not r.get("model") or not r.get("meas") or (r["meas"] or {}).get("m") is None:
        return r
    from ..designer import check as CK
    base = ((r.get("ruleset") or {}).get("root")) or RULESET
    rs = effective_ruleset(files, base, r.get("furniture_set") or "pinned")     # the set it was measured with (H204)
    if (r.get("ruleset") or {}).get("ruleset") != rs["ruleset"]:
        r["ruleset"] = rs
        r["result"] = CK.judge(rs, r["meas"]["m"])
    return r


# -------------------------------------------------------------------------------------------- the model M2 measured ---

def _doc_with_lists(rec: dict, plan: dict, sym: str) -> dict:
    """The drawing record `rec` (format 1: cells, legend, doors in the archive's canonical frame and letters) with the
    `open` and `walls` of `plan` (the plan as drawn, in the frame `rec` is placed into by `sym`) brought into the record's
    frame and letters, so `stc.evals.measures.plan2.placed_plan(doc, sym)` gives the plan's lists back (the four mirror
    images are their own inverses). `rec` itself for a plan without the lists."""
    if not P.is_format2(plan):
        return rec
    from ..archive import doors as D
    placed = D.placed_layout(rec, sym)
    mp = {}
    for rg, rp in zip(placed["grid"], plan["grid"]):
        for a, b in zip(rg, rp):
            if a != "#" and b != "#":
                mp.setdefault(b, a)
    op = [{"rooms": sorted(mp.get(x, x) for x in e["rooms"]), "at": list(e["at"])} for e in plan.get("open") or []]
    wl = [{"room": mp.get(e["room"], e["room"]), "at": list(e["at"])} for e in plan.get("walls") or []]
    mir = P.mirror({"grid": list(placed["grid"]), "legend": {}, "doors": [], "open": op, "walls": wl}, sym, rec["W"], rec["H"])
    return dict(rec, layout=dict(rec["layout"], open=mir["open"], walls=mir["walls"]))


def _ends_of(s) -> tuple:
    kind, line, pos = s
    return ((line, pos), (line, pos + 1)) if kind == "v" else ((pos, line), (pos + 1, line))


def _incident(p) -> list:
    x, y = p
    return [("v", x, y - 1), ("v", x, y), ("h", y, x - 1), ("h", y, x)]


def plan2_checks(plan: dict, panel_m: float | None = None) -> dict:
    """The facts of the plan's model M2 that the rules of `RULESET` read and the plan2 family does not hold yet (package
    P1b will move them there; family `plan2_checks` of `paths.json`, computed in memory only), on the placed, lifted plan
    (`stc.evals.measures.plan2.placed_plan`): per room the regions holding its letter (cells joined across sides of state
    none: a room cut apart by its own free-standing walls is in several, app check S1 2) and its free-standing walls with
    the passage they leave (FREE 1 and 2, docs/open_walls.md 3.3, studio-next/WALLS_FURNITURE.md 4.2):

    - a free-standing wall is a chain of wall sides inside one room joined at their ends (`stc.plan2.free_walls` gives its
      straight runs);
    - its passage is the narrowest gap it leaves, in grids (0.625 m): from every side of the chain on both its sides the
      cells across to the next side that is a wall, a door or the outline (a room line and the floor are passed); and
      from each free end (an end no other wall, door or the outline touches) the grid steps ahead along the wall's line to
      the next point a wall, a door or the outline touches. A diagonal corner near a free end is not caught.
    - the same between the wall faces (`*_clear_grids`, AP49; the panel `panel_m`, default the tools' `PANEL_M`): beside
      the wall the cells across less a panel (half at each face); ahead of a free end, which ends square on its grid
      point, the steps less half a panel, unless the one wall at the point reached only continues the line (it ends square
      there too).

    {"rooms": {char: {regions, n_free_walls (straight runs), free_wall_gap_grids (the smallest of its chains; None
    without), free_wall_gap_clear_grids, free_walls: [{sides, gap_grids, gap_clear_grids, free_ends, a, b}]}},
    "apartment": {free_wall_gap_grids, free_wall_gap_clear_grids, n_free_wall_chains, rooms_in_several_regions,
    panel_m}}."""
    pm = PANEL_M if panel_m is None else panel_m
    hg = P.half_grids(pm)
    m = P.read(plan)
    ds = m.door_sides()
    state = {}

    def st(s):
        if s not in state:
            state[s] = P.state(m, s, ds)
        return state[s]

    def blocking(s):
        return st(s) in ("wall", "door")
    letters = sorted({m.at(c) for c in m.cells()})
    regs = P.regions(m)
    nreg = Counter(m.at(reg[0]) for reg in regs)
    runs = P.free_walls(m)
    free = [s for s in m.sides() if st(s) == "wall" and m.at(P.cells_of(s)[0]) == m.at(P.cells_of(s)[1]) != P.OUT]
    # chains: free sides of one room joined at their end points
    up = {s: s for s in free}

    def find(s):
        while up[s] != s:
            up[s] = up[up[s]]
            s = up[s]
        return s
    at_point = {}
    for s in free:
        room = m.at(P.cells_of(s)[0])
        for q in _ends_of(s):
            k = (room, q)
            if k in at_point:
                a, b = find(s), find(at_point[k])
                if a != b:
                    up[max(a, b)] = min(a, b)
            else:
                at_point[k] = s
    chains = {}
    for s in free:
        chains.setdefault(find(s), []).append(s)
    rooms = {ch: {"regions": nreg.get(ch, 0), "n_free_walls": sum(1 for r in runs if r["room"] == ch), "free_wall_gap_grids": None,
                  "free_wall_gap_clear_grids": None, "free_walls": []} for ch in letters}
    for _root, ss in sorted(chains.items()):
        ss = sorted(ss)
        room = m.at(P.cells_of(ss[0])[0])
        own = set(ss)
        gaps, clear = [], []
        for s in ss:
            kind, line, pos = s
            for step in (1, -1):
                n = 0
                if kind == "v":
                    x = line if step == 1 else line - 1
                    while m.inside((x, pos)):
                        n += 1
                        if blocking(("v", x + 1, pos) if step == 1 else ("v", x, pos)):
                            break
                        x += step
                else:
                    y = line if step == 1 else line - 1
                    while m.inside((pos, y)):
                        n += 1
                        if blocking(("h", y + 1, pos) if step == 1 else ("h", y, pos)):
                            break
                        y += step
                gaps.append(n)
                clear.append(n - 2 * hg)
        deg = Counter(q for s in ss for q in _ends_of(s))
        ends = 0
        for s in ss:
            for q in _ends_of(s):
                if deg[q] != 1 or any(blocking(o) for o in _incident(q) if o not in own):
                    continue
                ends += 1
                a, b = _ends_of(s)
                d = (b[0] - a[0], b[1] - a[1]) if q == b else (a[0] - b[0], a[1] - b[1])
                t, p = 0, q
                while True:
                    t += 1
                    p = (p[0] + d[0], p[1] + d[1])
                    near = [c for c in ((p[0] - 1, p[1] - 1), (p[0], p[1] - 1), (p[0] - 1, p[1]), (p[0], p[1])) if m.inside(c)]
                    if not near or any(blocking(o) for o in _incident(p)):
                        break
                gaps.append(t)
                at_p = [o for o in _incident(p) if blocking(o)]
                ahead = (("v", p[0], p[1]) if d == (0, 1) else ("v", p[0], p[1] - 1) if d == (0, -1)
                         else ("h", p[1], p[0]) if d == (1, 0) else ("h", p[1], p[0] - 1))
                clear.append(t if at_p == [ahead] else t - hg)
        g = min(gaps) if gaps else None
        gc = round(min(clear), 6) if clear else None
        pts = [q for s in ss for q in _ends_of(s)]
        rooms[room]["free_walls"].append({"sides": len(ss), "gap_grids": g, "gap_clear_grids": gc, "free_ends": ends,
                                          "a": list(min(pts)), "b": list(max(pts))})
        cur = rooms[room]["free_wall_gap_grids"]
        rooms[room]["free_wall_gap_grids"] = g if cur is None else min(cur, g)
        cur = rooms[room]["free_wall_gap_clear_grids"]
        rooms[room]["free_wall_gap_clear_grids"] = gc if cur is None else min(cur, gc)
    allg = [r["free_wall_gap_grids"] for r in rooms.values() if r["free_wall_gap_grids"] is not None]
    allc = [r["free_wall_gap_clear_grids"] for r in rooms.values() if r["free_wall_gap_clear_grids"] is not None]
    return {"rooms": rooms, "apartment": {"free_wall_gap_grids": min(allg) if allg else None,
                                          "free_wall_gap_clear_grids": min(allc) if allc else None, "n_free_wall_chains": len(chains),
                                          "rooms_in_several_regions": sorted(ch for ch, r in rooms.items() if r["regions"] > 1),
                                          "panel_m": pm}}


def attach_checks(m: dict, pc: dict | None) -> dict:
    """Merge `plan2_checks` into a measure dict: each room's under `room.plan2_checks`, the apartment's under
    `apartment.plan2_checks`."""
    if pc is None:
        return m
    for r in m.get("rooms") or []:
        r["plan2_checks"] = pc["rooms"].get(r["char"])
    m.setdefault("apartment", {})["plan2_checks"] = pc["apartment"]
    return m


# ------------------------------------------------------------------- the design facts of Martin's ratings (H194) ---
# The facts the design rules HALLF, ENTH, SLEEPH, ENCL, JOG and HALLD read (`rules.builtin_design`) and the measures
# open-hall, day-space-shape, wall-jogs, hall-area-per-door and size-relations report, computed here on the placed,
# lifted plan and the plan2 record (as `plan2_checks`, until the plan2 family holds them) and attached under
# `apartment.plan2_checks.design`. The rule SLEEPH judges the rooms themselves, so a hall open to the living room is not a
# day room for it; `separated` and `walk_through` are plan2's definitions with the hall kept as circulation, reported
# beside zoning-paths and walk-through-rooms (which follow AP44, open point 6: a hall open to the living room counts as
# day zone) in the measure open-hall, for Martin's decision.
D_DAY = ("Living room", "Studio", "Kitchen", "Open kitchen")
D_LIVING = ("Living room", "Studio")
D_SLEEP = ("Bedroom", "Children")
D_PRIVATE = ("Bedroom", "Children", "Bathroom", "WC")
D_HALL = "Corridor"
JOG_MAX_GRIDS = 3           # wall-jogs: offsets reported (0.625, 1.25, 1.875 m)


def _wall_runs(mm) -> list:
    """The straight runs of wall (wall or door sides between two different rooms; room lines, free-standing walls and the
    outline left out) of a plan model: [(kind, line, start, end)] in grid steps."""
    ds = mm.door_sides()
    by = {}
    for s in mm.sides():
        a, b = P.cells_of(s)
        la, lb = mm.at(a), mm.at(b)
        if P.OUT in (la, lb) or la == lb:
            continue
        if P.state(mm, s, ds) in ("wall", "door"):
            by.setdefault((s[0], s[1]), []).append(s[2])
    out = []
    for (kind, line), ps in sorted(by.items()):
        ps.sort()
        a = prev = ps[0]
        for p in ps[1:] + [None]:
            if p is not None and p == prev + 1:
                prev = p
                continue
            out.append((kind, line, a, prev + 1))
            if p is not None:
                a = prev = p
    return out


def wall_jogs(runs: list, max_offset: int = JOG_MAX_GRIDS) -> list[dict]:
    """Where a wall run ends and another continues on a parallel line `offset` grid steps away (1 to `max_offset`), the
    second starting where the first ends: [{offset_grids, at (the point where the first ends, grid units), runs}]."""
    out = []
    for i, (k1, l1, a1, b1) in enumerate(runs):
        for (k2, l2, a2, b2) in runs[i + 1:]:
            d = abs(l1 - l2)
            if k1 != k2 or not 1 <= d <= max_offset:
                continue
            for e in ({a1} & {b2}) | ({b1} & {a2}):
                at = [min(l1, l2) + d / 2, e] if k1 == "v" else [e, min(l1, l2) + d / 2]
                out.append({"offset_grids": d, "at": at, "runs": [[k1, l1, a1, b1], [k2, l2, a2, b2]]})
    return out


def outline_of(cells: set) -> dict:
    """The outline of a set of cells: its corners (a diagonal touch counts 2) and the lengths of its straight edges in
    grid steps."""
    pts = set()
    for (x, y) in cells:
        pts.update(((x, y), (x + 1, y), (x, y + 1), (x + 1, y + 1)))
    corners = 0
    for (px, py) in pts:
        q = [(px - 1, py - 1) in cells, (px, py - 1) in cells, (px - 1, py) in cells, (px, py) in cells]
        s = sum(q)
        if s in (1, 3):
            corners += 1
        elif s == 2 and q[0] == q[3]:
            corners += 2
    units = {}
    for (x, y) in cells:
        for (nx, ny, key) in ((x, y - 1, ("h", y, 0)), (x, y + 1, ("h", y + 1, 1)), (x - 1, y, ("v", x, 0)), (x + 1, y, ("v", x + 1, 1))):
            if (nx, ny) not in cells:
                units.setdefault(key, []).append(x if key[0] == "h" else y)
    edges = []
    for key, ps in sorted(units.items()):
        ps.sort()
        a = prev = ps[0]
        for p in ps[1:] + [None]:
            if p is not None and p == prev + 1:
                prev = p
                continue
            edges.append(prev + 1 - a)
            if p is not None:
                a = prev = p
    return {"corners": corners, "edges_grids": sorted(edges)}


def design_facts(placed: dict, p2: dict, g: dict) -> dict:
    """The design facts of a plan (H194) from the placed, lifted plan `placed`, its plan2 record `p2` and geom record
    `g`, by the checker's letters: {apt_rooms, entrance_room, entrance_room_type, types (as drawn), halls {h: {facade_grids,
    connections, n_connections, area_m2, m2_per_connection, open_to {room: grids}}}, sleeping_via_day {room: the day room
    it is reached through}, not_enclosed {room: [rooms it is open to]}, separated {sleeping room: bool}, walk_through
    {room: bool}, wall_jogs [...], day_space {rooms, corners, edges_grids}, sleeping_m2 {bedroom or children's room: floor
    inside the walls} and kitchens {kitchen: {kind, opening_grids, living_neighbours, connections, only_via_living}} (H196)};
    None where the plan2 record has no graph."""
    pa = p2.get("apartment") or {}
    prs = {x["char"]: x for x in p2.get("rooms") or []}
    grs = {x["char"]: x for x in g.get("rooms") or []}
    typ = {c: x["type"] for c, x in grs.items()}             # as drawn (geom): an open kitchen zone is "Open kitchen"
    entry = pa.get("entrance_room")
    if entry is None or entry not in typ:
        return None
    adj = {c: set() for c in typ}
    adj["entrance"] = {entry}
    adj[entry].add("entrance")
    for d in pa.get("doors") or []:
        if d.get("joins") and d["room"] in adj and d["from"] in adj:
            adj[d["room"]].add(d["from"])
            adj[d["from"]].add(d["room"])
    open_len = {}
    for po in pa.get("open_pairs") or []:
        a, b = po["rooms"]
        if a in adj and b in adj:
            adj[a].add(b)
            adj[b].add(a)
            open_len[(a, b)] = open_len[(b, a)] = po.get("sides")
    space = {}
    for s in pa.get("spaces") or []:
        for c in s:
            space[c] = list(s)
    for c in typ:
        space.setdefault(c, [c])

    def reach(target, ok) -> bool:
        seen, todo = {"entrance"}, ["entrance"]
        while todo:
            u = todo.pop()
            for v in adj[u]:
                if v == target:
                    return True
                if v in seen or not ok(v):
                    continue
                seen.add(v)
                todo.append(v)
        return False

    def holds(c, types) -> bool:
        """The room's space holds a room of `types`; a hall stays circulation even when open to such a room."""
        return typ[c] != D_HALL and any(typ[o] in types for o in space[c])

    # the sleeping rooms reached only through a day room (the room itself, not its space: an open hall is circulation)
    via = {}
    for s in sorted(c for c, t in typ.items() if t in D_SLEEP):
        own = [o for o in space[s] if typ[o] in D_DAY]
        if own:
            via[s] = sorted(own)[0]
            continue
        if reach(s, lambda r: typ[r] not in D_DAY):
            continue
        cur, seen, hit = (prs.get(s) or {}).get("entered_from"), set(), None
        while cur not in (None, "entrance") and cur not in seen:
            seen.add(cur)
            if typ.get(cur) in D_DAY:
                hit = cur
            cur = (prs.get(cur) or {}).get("entered_from")
        via[s] = hit or next((o for o in sorted(adj[s]) if typ.get(o) in D_DAY), None) or entry
    # the separation of every sleeping room and the walk-through rooms (plan2's definitions, a hall staying circulation)
    from ..archive import doors as D
    habitable = set(D.Toolkit.get().rules.HABITABLE) | {"Open kitchen"}
    sep = {s: bool(not holds(s, D_DAY) and reach(s, lambda r, s=s: not holds(r, D_DAY) and not any(
        typ[o] in D_SLEEP and o != s for o in ([r] if typ[r] == D_HALL else space[r])))) for s in typ if typ[s] in D_SLEEP}
    walk = {}
    for c in typ:
        if not (prs.get(c) or {}).get("reached"):
            walk[c] = False
            continue
        walk[c] = not reach(c, lambda r, c=c: r in space[c] or not holds(r, habitable))
    halls = {}
    for h in sorted(c for c, t in typ.items() if t == D_HALL):
        conn = sorted(o for o in adj[h])
        area = (prs.get(h) or {}).get("clear_area_m2")
        if area is None:
            area = grs[h].get("area_m2")
        halls[h] = {"facade_grids": grs[h].get("facade_grids") or 0, "connections": conn, "n_connections": len(conn),
                    "area_m2": round(float(area), 6) if area is not None else None,
                    "m2_per_connection": round(float(area) / len(conn), 4) if (area is not None and conn) else None,
                    "open_to": {o: open_len[(h, o)] for o in sorted(adj[h]) if (h, o) in open_len}}
    not_enclosed = {c: sorted(o for o in adj[c] if (c, o) in open_len) for c, t in typ.items() if t in D_PRIVATE}
    not_enclosed = {c: v for c, v in sorted(not_enclosed.items()) if v}
    mm = P.read(placed)
    jogs = wall_jogs(_wall_runs(mm))
    day = next((sorted(space[c]) for c in sorted(typ) if typ[c] in D_LIVING), [])
    cells = {c for c in mm.cells() if mm.at(c) in day}
    ds = dict(outline_of(cells), rooms=day) if cells else {"rooms": [], "corners": None, "edges_grids": []}
    apt = str((g.get("apartment") or {}).get("type") or "")

    # H196: the floor of the sleeping rooms inside the walls (as min-room-area, R2 3: `room_area_m2`)
    def floor(c):
        a = (prs.get(c) or {}).get("clear_area_m2")
        a = grs[c].get("area_m2") if a is None else a
        return round(float(a), 6) if a is not None else None
    sleeping_m2 = {c: floor(c) for c in sorted(typ) if typ[c] in D_SLEEP}
    # H196: every kitchen room (a Kitchen after the lift, a drawn open kitchen zone too) with its kind by the open
    # kitchen's definition (plan2 `kitchen_kind`, the number of open-kitchen-contact) and whether it is reached only
    # through a living room or studio (no way from the entrance into it that avoids them)
    kitchens = {}
    for c in sorted(typ):
        pt = (prs.get(c) or {}).get("type")
        if pt != "Kitchen" and typ[c] not in ("Kitchen", "Open kitchen"):
            continue
        kk = (pa.get("kitchens") or {}).get(c) or {}
        kind = (prs.get(c) or {}).get("kitchen_kind") or kk.get("kind")
        living = sorted(o for o in adj[c] if o != "entrance" and typ.get(o) in D_LIVING)
        only = bool(living) and not reach(c, lambda r: typ[r] not in D_LIVING)
        kitchens[c] = {"kind": kind, "opening_grids": kk.get("opening_grids"), "living_neighbours": living,
                       "connections": sorted(adj[c]), "only_via_living": only}
    return {"apt_rooms": int(apt[0]) if apt[:1].isdigit() else None, "entrance_room": entry, "entrance_room_type": typ[entry],
            "types": dict(sorted(typ.items())), "halls": halls, "sleeping_via_day": via, "not_enclosed": not_enclosed,
            "separated": dict(sorted(sep.items())), "walk_through": dict(sorted(walk.items())), "wall_jogs": jogs, "day_space": ds,
            "sleeping_m2": sleeping_m2, "kitchens": kitchens}


def measure_model(shape: dict, shape_block: dict | None, lay: dict, panel_m: float | None = None,
                  furniture_set: str | None = None, furnish: bool = True, pick=None) -> dict:
    """The plan measured in memory for a rule set that reads the plan's model M2 (docs/open_walls.md 3.5): what
    `designer.check.measure` gives (drawing record of the cells, legend and doors, the symmetry it is placed by, the geom
    record, the Furnisher's report and raw answer, the measure dict `m`), with the plan2 record of the plan placed and
    lifted (`p2`; its `open` and `walls` brought into the record's frame and letters, `_doc_with_lists`), `plan2_checks`
    (`p2c`) and one Furnisher run on furn2's request (each room's own outline, a clearance for every door and every
    opened pair, `subtype` Open kitchen for a kitchen that counts as open) instead of furn's; `m` holds geom, plan2,
    plan2_checks and furn2 (`apartment.furn2`, `room.furn2`), not furn. A plan with lists also gets its `dz2` hash
    (`hash2`; `hash` stays the format-1 hash of its cells and doors). The plan2 record, plan2_checks and furn2's request
    are those of the clear room of the panel `panel_m` (default `PANEL_M`, AP49), recorded; `doc2` is the drawing record with
    the plan's lists (the clear room's model is `stc.plan2.read(plan2.placed_plan(doc2, sym))`). Raises on malformed
    input that E12's parse does not catch. The Furnisher is the furniture set's (`furniture_set`, default the set in
    use; `furnsets.furnish_one`: the pinned set through E10's `furnish_one_with_geometry` as before). `furnish=False`
    (H230): the Furnisher is not run; furn2 is recorded as not computable (`apartment.furn2`: `NOT_FURNISHED`)."""
    from ..archive import doors as D
    from ..archive.add import drawing_record
    from ..evals.measures import furn as FN
    from ..evals.measures import furn2 as F2
    from ..evals.measures import furnsets as FS
    from ..evals.measures import geom as GM
    from ..evals.measures import plan2 as P2M
    T = D.Toolkit.get()
    ctx = D.shape_ctx(shape)
    draw = {"grid": list(lay["grid"]), "legend": dict(lay["legend"]), "doors": [dict(d) for d in (lay.get("doors") or [])]}
    out = {"hash": None, "sym": None, "parse_errors": None, "g": None, "rep": None, "raw": None, "fres": None, "m": None,
           "p2": None, "p2c": None, "hash2": None, "request_sha256": None, "panel_m": PANEL_M if panel_m is None else panel_m,
           "doc2": None}
    pm = out["panel_m"]
    owner, errs = T.C.parse(ctx, draw)
    if not errs:
        bad = [t for t in draw["legend"].values() if t not in T.rules.ROOM_TYPES]
        if bad:
            errs = [f"unknown room type {t}; use {T.rules.ROOM_TYPES}" for t in bad]
    if errs:
        out["parse_errors"] = list(errs)[:20]
        return out
    rec = drawing_record(dict(draw, outline_key=shape["outline_key"], apt_type=shape["type"], doors_known=True), shape["type"])
    sym = T.A.canonical(draw, shape["outline_key"], True)["sym_from_stored"]
    out.update(hash=rec["hash"], layout_hash=rec["layout_hash"], sym=sym, drawing=rec)
    if P.is_format2(lay):
        try:
            h2 = P.hashes(lay, shape["outline_key"])
            out["hash2"] = {"hash": h2["hash"], "hash_version": h2["hash_version"]}
        except Exception as e:   # noqa: BLE001  (the check stands without the drawing's dz2 hash)
            out["hash2"] = {"error": f"{type(e).__name__}: {e}"}
    pl = GM.pl_id(rec["hash"], shape["shape_id"], sym)
    g = GM.record(pl, rec["hash"], rec["hash"], shape, sym, rec, GM.version())
    out["g"] = g
    doc = _doc_with_lists(rec, lay, sym)
    out["doc2"] = doc
    p = P2M.record(pl, rec["hash"], rec["hash"], shape, sym, doc, g, "in-memory", pm)
    out["p2"] = p
    placed = P2M.placed_plan(doc, sym) if g["parse"]["ok"] else None
    pc = plan2_checks(placed, pm) if placed is not None else None
    if pc is not None:      # H194: the design facts beside the free wall passage
        try:
            pc["apartment"]["design"] = design_facts(placed, p, g)
        except Exception as e:   # noqa: BLE001  (the rules that read the facts are then not computable, with the reason)
            pc["apartment"]["design"] = None
            pc["apartment"]["design_error"] = f"{type(e).__name__}: {e}"
    out["p2c"] = pc
    fin, nc = F2.furnisher_input(doc, shape, sym, g, p, pm)
    if not furnish:
        fin, nc = None, {"apartment.furn2": NOT_FURNISHED}
    rep = raw = req = sha = None
    if fin is not None:
        req = F2.request_of(fin, shape["type"])
        sha = FN.request_sha256(req)
        fset = furniture_set_in_use(furniture_set)
        raw = FS.furnish_one(req, fset)
        rep = F2.report_of(fin, raw)
        if rep.get("error"):
            raw2 = FS.furnish_one(req, fset)
            rep2 = F2.report_of(fin, raw2)
            if not rep2.get("error"):
                rep, raw = rep2, raw2
        if FS.reads_verdict(fset) and isinstance(raw, dict) and "rooms" in raw and not F2.answer_has_verdict(raw):
            raise FS.FurnitureSetError(f"furniture set {fset}: its answers carry the Furnisher's verdict (apartment block), this one does not")
        if pick is not None and not rep.get("error"):
            # H349 (T026, off by default): the shaft pick may take other placements the Furnisher ranks as equally good
            raw2, note = pick(req, raw, lambda rq: FS.furnish_one(rq, fset))
            out["shaft_pick"] = note
            if raw2 is not raw:
                rep2 = F2.report_of(fin, raw2)
                if not rep2.get("error") and rep2.get("score") == rep.get("score") and rep2.get("complete") == rep.get("complete"):
                    req = dict(req, selections=note["selections"], selectionMode="flat")
                    sha = FN.request_sha256(req)
                    raw, rep = raw2, rep2
                else:
                    note.update(why="the report of the chosen ranks differs; kept as it was", own_after=note["own_before"],
                                run_after=note["run_before"], changed=[])
        rep = amend_furniture(json.loads(json.dumps(rep)), raw)
        entry = {r["char"]: r.get("entry_point_m") for r in p["rooms"]}
        out["fres"] = {"rooms": {ch: dict(r, door=entry.get(ch)) for ch, r in fin["rooms"].items()}}   # the picture's doors
    out.update(rep=rep, raw=raw, request_sha256=sha)
    frec = F2.record_from_report({"pl_id": pl, "hash": rec["hash"], "drawn_hash": rec["hash"], "shape_id": shape["shape_id"],
                                  "sym": sym, "version": "in-memory"}, p, fin, nc, req, sha, rep)
    by_rep = {x["char"]: x for x in (rep or {}).get("rooms") or []}
    for fr_ in frec.get("rooms") or []:         # H198: the overlaps and the fallback notes beside the room's furn2 result
        f2, x = fr_.get("furn2"), by_rep.get(fr_["char"])
        if f2 and x:
            for k in ("overlaps", "notes"):
                if x.get(k):
                    f2[k] = copy.deepcopy(x[k])
    out["frec"] = frec
    m = {k: copy.deepcopy(g[k]) for k in ("parse", "rooms", "pairs", "doors", "apartment", "not_computable") if k in g}
    if shape_block is not None:
        m["shape"] = copy.deepcopy(shape_block)
    P2M.attach(m, copy.deepcopy(p))
    attach_checks(m, copy.deepcopy(pc))
    F2.attach(m, copy.deepcopy(frec))
    m.setdefault("placement", {}).update({"pl_id": pl, "sym": sym, "shape_id": shape["shape_id"], "hash": rec["hash"],
                                          "drawn_hash": rec["hash"], "in_archive": False})
    out["m"] = m
    return out


NOT_FURNISHED = "the furniture program was not run (measure_model furnish=False: the plan rules first)"
OVERLAP_M2 = 0.01           # H198: two pieces of one room whose solid outlines share more than this floor overlap
FALLBACK_WARNING = "interfere with clearance zones"     # the Furnisher's warning when it falls back to a placement it had rejected


def _solid(step: dict):
    """The solid floor of one Furnisher step: the union of its closed outlines (the pieces themselves; the open
    polylines are its clearance and drawing lines), or None."""
    from shapely.geometry import Polygon
    from shapely.ops import unary_union
    ps = []
    for g in step.get("geometry") or []:
        if g.get("closed") and len(g.get("points") or []) >= 3:
            p = Polygon(g["points"]).buffer(0)
            if p.area > 0:
                ps.append(p)
    return unary_union(ps) if ps else None


def furniture_overlaps(raw_room: dict, tol_m2: float = OVERLAP_M2) -> list[dict]:
    """The pairs of steps of one room of the Furnisher's answer whose solid outlines overlap by more than `tol_m2`:
    [{"a", "b" (the pieces' names), "m2" (the shared floor, 2 decimals)}] in step order (H195: the dining group placed
    on the sofa group after the Furnisher lost the sofa from the free floor and fell back to a rejected placement)."""
    steps = [(s.get("furnitureName"), _solid(s)) for s in raw_room.get("steps") or []]
    out = []
    for i in range(len(steps)):
        for j in range(i + 1, len(steps)):
            (na, a), (nb, b) = steps[i], steps[j]
            if a is None or b is None:
                continue
            x = a.intersection(b).area
            if x > tol_m2:
                out.append({"a": na, "b": nb, "m2": round(x, 2)})
    return out


def amend_furniture(rep: dict, raw: dict | None) -> dict:
    """The Furnisher report (`furn2.report_of`) amended on our side (H198), the Furnisher itself unchanged: a room whose
    pieces overlap (`furniture_overlaps`) is not complete (`ok` False, `overlaps` named), so the apartment is not complete
    and D1a fails; a room where the Furnisher fell back to a rejected placement without a solid overlap stays complete
    and gets the warning as a note (`notes`). The rooms of the report and of the answer are in the same order."""
    if not rep or rep.get("error") or not isinstance(raw, dict) or not isinstance(raw.get("rooms"), list):
        return rep
    if rep.get("verdict") == "furnisher":
        # H212 (IN50): the Furnisher judged the overlaps itself (room `furnished`, `overlaps`); nothing is recomputed
        # here, only the warning note of a room it counts as furnished
        for fr in rep.get("rooms") or []:
            if fr.get("ok") and any(FALLBACK_WARNING in str(w) for w in fr.get("warnings") or []):
                fr["notes"] = [str(w) for w in fr.get("warnings") or [] if FALLBACK_WARNING in str(w)]
        return rep
    for fr, ro in zip(rep.get("rooms") or [], raw["rooms"]):
        ov = furniture_overlaps(ro)
        if ov:
            fr["overlaps"] = ov
            fr["ok"] = False
        elif any(FALLBACK_WARNING in str(w) for w in fr.get("warnings") or []):
            fr["notes"] = [str(w) for w in fr.get("warnings") or [] if FALLBACK_WARNING in str(w)]
    rep["complete"] = all(fr.get("ok") for fr in rep.get("rooms") or []) and bool(rep.get("rooms"))
    return rep


def furniture_words(m: dict, letters: dict | None = None) -> list[str]:
    """What the furniture asks of each room that is not complete, in plain words (H198), the rooms by the plan's letters
    where `letters` ({checker's letter: plan's letter}) match them: pieces that overlap ("Living room 'l' is not
    furnished: the Sofa and the Dining overlap by 0.49 m²"), pieces placed nowhere with the sizes of the table of
    furniture sizes (`cells.furniture_text`: the smallest rectangles in which the furniture program places every piece of
    the room type) where the table has the type; without a row nothing is added. No number is made up."""
    from . import cells as CE
    fa, fr = furniture_of(m)
    if not fa:
        return []
    apt = str(((m.get("apartment") or {}).get("type")) or "")
    n = int(apt[0]) if apt[:1].isdigit() else None
    types = {x["char"]: x.get("type") for x in m.get("rooms") or []}
    out = []
    for c, f in fr.items():
        if not f or f.get("complete"):
            continue
        t = types.get(c) or f.get("subtype")
        shown = RT.SHOWN.get(t, t)
        nm = (letters or {}).get(c, c)
        for o in f.get("overlaps") or []:
            out.append(f"{shown} '{nm}' is not furnished: the {o['a']} and the {o['b']} overlap by {o['m2']:g} m² "
                       "(the furniture program found no free place for one of them and put it on the other)")
        miss = f.get("missing_steps") or []
        if miss:
            words = f"{shown} '{nm}': the {', the '.join(miss)} fit{'s' if len(miss) == 1 else ''} nowhere"
            sub = f.get("subtype") if f.get("subtype") else t
            txt, _row = CE.furniture_text(sub, n)
            if txt is None and sub != t:
                txt, _row = CE.furniture_text(t, n)
            if txt:
                words += "; " + txt.replace("furniture: every piece placed from", "the furniture program places every piece of this room type in", 1)
            out.append(words)
        elif not f.get("overlaps") and f.get("error"):
            out.append(f"{shown} '{nm}': the furniture program answered with an error: {f['error']}")
    return out


def furniture_notes(m: dict, letters: dict | None = None) -> list[str]:
    """The rooms counted complete where the Furnisher fell back to a placement it had rejected without a solid overlap
    (H198: a clearance zone covers another piece), as notes."""
    fa, fr = furniture_of(m)
    types = {x["char"]: x.get("type") for x in m.get("rooms") or []}
    out = []
    for c, f in (fr or {}).items():
        if f and f.get("complete") and f.get("notes"):
            t = types.get(c)
            out.append(f"{RT.SHOWN.get(t, t)} '{(letters or {}).get(c, c)}' counts as furnished, but the furniture program warned: "
                       + "; ".join(f.get("notes")))
    return out


def furniture_of(m: dict) -> tuple[dict | None, dict]:
    """(apartment block, {char: room block}) of the Furnisher's result in a measure dict: furn2 for a plan measured in
    the model M2, else furn (`apartment.furnisher`, `room.furnisher`)."""
    ap = m.get("apartment") or {}
    key = "furn2" if "furn2" in ap else "furnisher"
    return ap.get(key), {x["char"]: x.get(key) for x in m.get("rooms") or []}


# -------------------------------------------------------------------------------------------------------- board ---

def board_text(brief: dict, zones: dict | None = None) -> str:
    shape, fit, notes = B.shape_of(brief)
    W, H, cells = B.cells_of(brief)
    L = [f"BRIEF {brief['id']}  ({brief.get('project') or 'no project'})  type {brief.get('apartment_type') or 'not given'}, "
         f"{W} x {H} cells of {brief['grid_m']} m, {len(cells)} cells = {len(cells) * brief['grid_m'] ** 2:g} m2"]
    msg = (brief.get("message") or "").strip()
    L.append("MESSAGE TO THE DESIGNER (read first): " + (msg if msg else "(none)"))
    if fit:
        L.append("THE ARCHIVE'S TOOLS CANNOT READ THIS BRIEF (no checker, no measure code, no furniture program); judge every line yourself:")
        L += [f"  - {r}" for r in fit]
        L.append("Outline (top row = y=H-1; '.' inside, '#' outside):")
        L.append("      " + "".join(str(i % 10) for i in range(W)))
        for r, row in enumerate(brief["outline"]["rows"]):
            L.append(f"{H - 1 - r:>3}   {row}")
        if brief.get("edges"):
            L.append("Edges (wall stretches):")
            L += [f"  {e.get('kind')}: side {e.get('side')} on line {e.get('line')} from {e.get('from')} to {e.get('to')}" for e in brief["edges"]]
        if brief.get("entrance_wall"):
            L.append("Entrance wall: " + "; ".join(f"side {e['side']} line {e['line']} {e['from']}..{e['to']}" for e in brief["entrance_wall"]))
        if brief.get("entrance"):
            L.append(f"Fixed entrance (cell sides): {brief['entrance']}")
    else:
        from ..designer.board import brief_text
        L.append(brief_text(shape, brief["id"], {"n_apartments": brief.get("occurrences")}))
        from ..evals import allowance as AL
        L.append(f"(The minimums above are on the grid, between the wall centre lines; the checker's rule set {RULESET} holds "
                 f"them inside the walls less the wall allowance, {AL.width_m(4 * B.G, PANEL_M):g} m for 4 grids and "
                 f"{AL.min_area_m2(16, 4 * B.G, PANEL_M):g} m2 for 16 m2, which a rectangle drawn at them meets. Where the "
                 "project's design files set other numbers, the design files count; compare the measured values with them yourself.)")
        mode = B.entrance_info(brief, cells)["mode"]
        if mode == "fixed":
            L.append(f"FIXED ENTRANCE: the entrance is given at the cell sides {brief.get('entrance')}; draw it exactly there "
                     "(the door wall on the board is exactly these sides).")
        elif mode == "default":
            L.append(f"ENTRANCE: the brief has no entrance wall; the building's own door {brief.get('default_entrance')} is the "
                     "entrance, drawn as the door wall on the board.")
    L += _new_parts(brief)
    L += Z.board_lines(zones if zones is not None else Z.load())
    if notes:
        L.append("Notes on reading the brief:")
        L += [f"  - {n}" for n in notes]
    return "\n".join(L)


def _compass(north_deg: float, d: str) -> str:
    b = (DIR_BEARING[d] - float(north_deg)) % 360
    return WINDS[int((b + 22.5) // 45) % 8]


def _new_parts(b: dict) -> list[str]:
    L = []
    if b.get("programme"):
        L.append(f"Programme asked for (not read by the checker; check it yourself): {json.dumps(b['programme'], ensure_ascii=False)}")
    if b.get("orientation") and "north_deg" in b["orientation"]:
        n = b["orientation"]["north_deg"]
        L.append(f"Orientation: north is {n:g} degrees clockwise from the drawing's up direction; the drawing's sides face "
                 + ", ".join(f"{d} -> {_compass(n, d)}" for d in ("N", "E", "S", "W")) + " (compass)")
    if b.get("structural_grid"):
        L.append(f"Structural grid lines (grid units): {json.dumps(b['structural_grid'])}")
    for s in b.get("supports") or []:
        L.append(f"Support: {s.get('kind', '?')} at {s.get('at')}" + (f", size {s['size_m']} m" if s.get("size_m") else ""))
    for s in b.get("shafts") or []:
        L.append(f"Shaft: {s.get('kind', '?')} in cells {s.get('cells')}")
    for w in b.get("windows") or []:
        L.append(f"Given window: side {w.get('side')} line {w.get('line')} from {w.get('from')} to {w.get('to')}"
                 + "".join(f", {k} {w[k]}" for k in ("sill_m", "head_m") if k in w))
    for w in b.get("inside_walls") or []:
        L.append(f"Inside wall from {w.get('from')} to {w.get('to')}: keep {w.get('keep', '?')}, load-bearing {w.get('load_bearing', '?')}")
    for n in b.get("neighbours") or []:
        L.append(f"Neighbour: {n.get('room', '?')} of {n.get('apartment', '?')} behind {n.get('wall')}")
    for e in b.get("existing_designs") or []:
        L.append(f"Existing design {e.get('name')} (role {e.get('role')}): {e.get('concept') or ''}"
                 + (f"; instructions: {e['instructions']}" if e.get("instructions") else ""))
    for k, v in (b.get("extra") or {}).items():
        if k in ("source", "canonical_frame"):
            continue
        if isinstance(v, dict):
            L.append(f"Extra {k}: {v.get('meaning', '')} = {json.dumps(v.get('value'), ensure_ascii=False)[:200]}")
    if L:
        L.insert(0, "Further parts of the brief (no tool reads these except the compass line; judge them yourself):")
    return L


def board_png(brief: dict, path) -> str:
    """A picture of the brief: outline cells, edge kinds, entrance wall and entrance, supports, shafts, inside walls,
    given windows, north."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    W, H, cells = B.cells_of(brief)
    colors = {"facade": "#1f77b4", "core": "#d62728", "corridor": "#ff7f0e", "party": "#7f7f7f"}
    fig, ax = plt.subplots(figsize=(max(4, W * 0.35 + 1.5), max(3, H * 0.35 + 1.5)))
    for (i, j) in cells:
        ax.add_patch(plt.Rectangle((i, j), 1, 1, facecolor="#f2efe6", edgecolor="#dddddd", lw=0.4))
    for e in brief.get("edges") or []:
        try:
            for (i, j, s) in B.stretch_sides(e):
                (x0, y0), (x1, y1) = [(p[0] / B.G, p[1] / B.G) for p in B._side_ends_m(i, j, s)]
                ax.plot([x0, x1], [y0, y1], color=colors.get(e.get("kind"), "black"), lw=3, solid_capstyle="butt")
        except B.BriefError:
            pass
    for st in brief.get("entrance_wall") or []:
        for (i, j, s) in B.stretch_sides(st):
            (x0, y0), (x1, y1) = [(p[0] / B.G, p[1] / B.G) for p in B._side_ends_m(i, j, s)]
            ax.plot([x0, x1], [y0, y1], color="#2ca02c", lw=1.2, ls="--")
    for at in (brief.get("entrance") or brief.get("default_entrance") or []):
        ax.plot([at[0]], [at[1]], marker="s", color="#2ca02c", ms=7)
    for s in brief.get("supports") or []:
        ax.plot([s["at"][0]], [s["at"][1]], marker="o", color="black", ms=6)
    for s in brief.get("shafts") or []:
        for c in s.get("cells") or []:
            ax.add_patch(plt.Rectangle((c[0], c[1]), 1, 1, facecolor="#9467bd", alpha=0.5))
    for w in brief.get("inside_walls") or []:
        ax.plot([w["from"][0], w["to"][0]], [w["from"][1], w["to"][1]], color="black", lw=2.5 if w.get("load_bearing") else 1.2)
    for w in brief.get("windows") or []:
        for (i, j, s) in B.stretch_sides(w):
            (x0, y0), (x1, y1) = [(p[0] / B.G, p[1] / B.G) for p in B._side_ends_m(i, j, s)]
            ax.plot([x0, x1], [y0, y1], color="#17becf", lw=6, alpha=0.6, solid_capstyle="butt")
    if (brief.get("orientation") or {}).get("north_deg") is not None:
        a = math.radians(float(brief["orientation"]["north_deg"]))
        ax.annotate("N", xy=(W + 1 + 0.8 * math.sin(a), H - 1 + 0.8 * math.cos(a)), xytext=(W + 1, H - 1),
                    arrowprops={"arrowstyle": "->"}, ha="center", va="center")
    ax.set_xlim(-1, W + 2)
    ax.set_ylim(-1, H + 1)
    ax.set_aspect("equal")
    ax.set_xticks(range(0, W + 1))
    ax.set_yticks(range(0, H + 1))
    ax.tick_params(labelsize=6)
    ax.grid(False)
    handles = [plt.Line2D([], [], color=c, lw=3, label=k) for k, c in colors.items()]
    handles.append(plt.Line2D([], [], color="#2ca02c", lw=1.2, ls="--", label="entrance wall"))
    ax.legend(handles=handles, fontsize=6, loc="upper left", bbox_to_anchor=(1.0, 1.0))
    ax.set_title(f"{brief['id']}  {brief.get('apartment_type') or ''}  (grid units, y up)", fontsize=8)
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(str(path), dpi=110, bbox_inches="tight")
    plt.close(fig)
    return str(path)


# ------------------------------------------------------------------------------------------------------ measure ---

def _r(v, n=4):
    return None if v is None else round(float(v), n)


def _k(depth_m: float) -> int:
    """The index of a depth in the qual lists (one entry per 0.625 m)."""
    return int(round(depth_m / B.G))


def shared_sides(plan: dict) -> dict:
    """{(a, b): number of cell sides of 0.625 m the rooms a < b share}, counted on the plan's cells (exact)."""
    grid = plan["grid"]
    out = {}
    for r_, row in enumerate(grid):
        for x, ch in enumerate(row):
            if ch == "#":
                continue
            for r2, x2 in ((r_, x + 1), (r_ + 1, x)):
                if r2 < len(grid) and x2 < len(grid[r2]):
                    ch2 = grid[r2][x2]
                    if ch2 not in ("#", ch):
                        k = tuple(sorted((ch, ch2)))
                        out[k] = out.get(k, 0) + 1
    return out


def _opens_onto(rooms: list[dict], pairs: list[dict], merged: dict | None) -> dict:
    """{open kitchen zone: the living room or studio it opens onto}: the measure code's choice (the door tree), else the
    living room or studio sharing the longest straight run of at least 2 cell sides with it."""
    types = {x["char"]: x["type"] for x in rooms}
    out = {}
    for c, t in types.items():
        if t != "Open kitchen":
            continue
        if merged and merged.get(c):
            out[c] = merged[c]
            continue
        best = None
        for p in pairs or []:
            if c in (p["a"], p["b"]):
                o = p["b"] if p["a"] == c else p["a"]
                if types.get(o) in ("Living room", "Studio") and p["max_run_grids"] >= 2 and (best is None or p["max_run_grids"] > best[1]):
                    best = (o, p["max_run_grids"])
        out[c] = best[0] if best else None
    return out


def compute_measures(brief: dict, plan: dict, r: dict) -> dict:
    """Every measure the tools know (`MEASURE_IDS`), whatever the files tick: {values, not_computed, not_applicable,
    window_note, internals, internals_not_computed, computed_with, parse_errors, letters (`run_letters`), places
    (`daylight_places`, None where neither daylight line is computed)}.

    For a plan read in the model M2 (`run_measure` under `RULESET`) the access and wall measures come from `plan2` (the
    access graph of doors and openings: door-tree, zoning-paths, walk-through-rooms, door-depth, sleeping-beside-day-zone,
    interior-wall-length, kitchen-kind) and the furniture from `furn2`; they equal today's values for an older plan
    except where the P1a parity lists a difference (a room the door tree D01 leaves unreached, an Open kitchen touching
    its living room by single sides, an Open kitchen failing R10 now a closed kitchen). Daylight and the hall measures stay
    `qual` on the cells (daylight through openings and free walls casting shadows are package P1b; a plan with room lines
    or free walls carries `model_note`), with one difference: daylight-depth and its places are taken on the plan's light
    spaces (`stc.evals.lightspace`, shared with the Apartment Archive), where every Open kitchen that opens onto a living
    room or studio by the checker's openings is one space with it, also where the engine's own merge (through
    `entered_from`) leaves it alone; `max_distance_m` and `open_kitchen_counted_with` follow those spaces.

    Inside the walls (AP49, studio-next/WALLS_FURNITURE.md 4.2): for such a plan every area (room-area, net-floor-area,
    room-roles, kitchen-kind, hall-share) is the clear floor of the plan2 family (`clear_area_m2`), room-width gives the
    clear room's rectangle and its exact clear width, room-elongation its rectangle's ratio, interior-wall-length divides
    by the clear floor, and daylight-depth and hall-daylight count the dark squares (the same squares, the distance taken
    from each square's centre as `qual` takes it) with their clear area, over the clear floor of the habitable rooms."""
    out = {"values": {}, "not_computed": {}, "not_applicable": {}, "window_note": None, "internals": {}, "internals_not_computed": {},
           "computed_with": None, "parse_errors": None, "letters": {}, "places": None, "model_note": None}
    brief0, plan0 = brief, plan
    brief, plan = r.get("brief_used") or brief, r.get("plan_used") or plan   # with zones: what the checker saw (zones.prepare)
    V, NC, NA = out["values"], out["not_computed"], out["not_applicable"]
    for i in MEASURE_IDS:
        miss = [p for p in MEASURE_NEEDS.get(i, []) if not _has(brief, p)]
        if miss:
            NA[i] = f"the brief lacks {', '.join(miss)}"
    todo = [i for i in MEASURE_IDS if i not in NA]
    if r["fit"] or r["plan_problems"]:
        why = ("the archive's measure code cannot read this brief: " + "; ".join(r["fit"])) if r["fit"] else "the plan is malformed: " + "; ".join(r["plan_problems"])
        for i in todo:
            NC[i] = why
        return out
    meas = r["meas"]
    if meas["parse_errors"]:
        out["parse_errors"] = meas["parse_errors"]
        for i in todo:
            NC[i] = "the plan does not parse: " + "; ".join(meas["parse_errors"][:5])
        return out
    from ..archive import doors as D
    from ..evals.measures import geom as GM
    from ..evals.measures import qual as QM
    T = D.Toolkit.get()
    R = T.rules
    shape, g, m = r["shape"], meas["g"], meas["m"]
    p2 = meas.get("p2") if r.get("model") else None
    pa = (p2 or {}).get("apartment") or {}
    pr = {x["char"]: x for x in (p2 or {}).get("rooms") or []}
    model = p2 is not None and bool(pa)
    fmt2 = model and P.is_format2(r.get("plan_used") or {})      # the new keys only where room lines or free walls are drawn
    out["computed_with"] = {"geom": GM.version(), "qual": QM.version(),
                            "ruleset": ((r.get("ruleset") or {}).get("root") or RULESET) if r.get("model") else RULESET_BEFORE,
                            "frame": "the brief's grid units, y up", "cell_m": B.G}
    if r.get("model"):
        from ..evals.measures import plan2 as P2M
        out["computed_with"].update(plan2=P2M.version(), furn2="the Furnisher on plan2's request, in memory")
    if fmt2:
        out["model_note"] = ("the plan has room lines or free-standing walls: daylight and the hall measures are taken per room on its cells "
                             "(daylight through openings and free walls casting shadows are package P1b)")
    rooms = g["rooms"]
    ap = g["apartment"]
    types = {x["char"]: x["type"] for x in rooms}
    cells = {x["char"]: x["cells"] for x in rooms}
    # the room inside the walls (AP49): the plan2 family's clear floor wherever it measured every room inside a panel
    # (a panel of 0, the rule set of H117, gives the cells' values on the path they always took)
    clear = model and bool(pa.get("panel_m")) and all("clear_area_m2" in (pr.get(c) or {}) for c in types)
    panel = pa.get("panel_m") if clear else None

    def area_of(c) -> float:
        return pr[c]["clear_area_m2"] if clear else cells[c] * B.G * B.G
    A = pa["clear_area_m2"] if clear else ap["cells"] * B.G * B.G
    if clear:
        out["computed_with"]["panel_m"] = panel
    north = (brief.get("orientation") or {}).get("north_deg") if _has(brief, "orientation") else None
    try:
        q = QM.measure(meas["drawing"], shape, meas["sym"], g)
        q_err = None if q.get("apartment") else f"not computable: {q.get('not_computable')}"
    except Exception as e:   # noqa: BLE001
        q, q_err = None, f"the qual measures failed: {e!r}"
    qa = (q or {}).get("apartment") or {}
    qr = {x["char"]: x for x in (q or {}).get("rooms") or []}
    oko = _opens_onto(rooms, g.get("pairs") or [], qa.get("open_kitchen_merged_into"))
    # the shared cell sides by the checker's letters, as every room key here (`rooms`, `types`, `oko`): counted on the
    # drawing the checker measured (its canonical letters, placed by `sym`), not on the plan's own letters (H105: the
    # two differ wherever the plan's letters are not the canonical ones; the counts per pair are the same cells)
    sides_box: list = []

    def sides_of() -> dict:
        if not sides_box:
            sides_box.append(shared_sides(D.placed_layout(meas["drawing"], meas["sym"])))
        return sides_box[0]

    def put(i, fn):
        if i in NA:
            return
        try:
            V[i] = fn()
        except Exception as e:   # noqa: BLE001
            NC[i] = f"the computation failed: {e!r}"

    def need_q(i, fn):
        if i in NA:
            return
        if q_err:
            NC[i] = q_err
            return
        put(i, fn)

    # basic measures
    def apt_type():
        n = sum(1 for t in types.values() if t in COUNTED)
        bt = brief.get("apartment_type")
        return {"rooms": n, "type": f"{n}r", "briefed_type": bt, "same_as_briefed": (f"{n}r" == bt) if bt else None}
    put("apartment-type-drawn", apt_type)
    put("net-floor-area", lambda: dict({"area_m2": _r(A, 6), "cells": ap["cells"]}, **({"panel_m": panel} if clear else {})))
    if clear:
        put("room-area", lambda: {"rooms": {c: _r(area_of(c), 3) for c in types}, "types": dict(types), "apartment_m2": _r(A, 3),
                                  "inside_walls": f"the floor inside panels of {panel:g} m on the grid lines"})
        put("room-width", lambda: {c: {"type": t, "rectangle_m": [_r(v) for v in pr[c]["clear_rect_m"]], "clear_width_m": _r(pr[c]["clear_width_m"]),
                                       "clear_width_note": (f"inside panels of {panel:g} m on the grid lines: the side of the largest square such that "
                                                            "every point of the room lies in such a square inside it (at most 5 m)")}
                                   for c, t in types.items()})
    else:
        put("room-area", lambda: {"rooms": {x["char"]: x["area_m2"] for x in rooms}, "types": dict(types), "apartment_m2": ap["area_m2"]})
        put("room-width", lambda: {x["char"]: {"type": x["type"], "rectangle_m": [_r(x["bbox_w_grids"] * B.G), _r(x["bbox_h_grids"] * B.G)],
                                               "clear_width_m": _r((x.get("min_width_grids") or 0) * B.G),
                                               "clear_width_note": "the largest whole number of cells k such that every cell lies in a k x k square inside the room"}
                                   for x in rooms})

    def roles():
        grp = {}
        for name, ts in GROUPS.items():
            cs = [c for c, t in types.items() if t in ts]
            a = sum(area_of(c) for c in cs) if clear else sum(cells[c] for c in cs) * B.G * B.G
            grp[name] = {"rooms": sorted(cs), "n_rooms": len(cs), "area_m2": _r(a, 6), "share": _r(a / A, 4) if A else None}
        return {"groups": grp, "habitable": sorted(c for c, t in types.items() if t in HABITABLE)}
    put("room-roles", roles)

    def count():
        n = {t: sum(1 for v in types.values() if v == t) for t in TYPES9}
        other = sorted({t for t in types.values() if t not in TYPES9})
        return {"by_type": n, "total": len(types), **({"other_types": other} if other else {})}
    put("room-count", count)
    put("wet-room-count", lambda: {"bathrooms": sum(1 for t in types.values() if t == "Bathroom"),
                                   "wcs": sum(1 for t in types.values() if t == "WC")})
    if model:
        def kinds():
            ks = []
            for c, k in sorted((pa.get("kitchens") or {}).items()):
                x = {"room": c, "kind": "open kitchen zone" if k["kind"] == "open" else "separate kitchen",
                     "area_m2": _r(area_of(c), 3) if clear else next(y["area_m2"] for y in rooms if y["char"] == c),
                     "opens_onto": k["opens_onto"] if k["kind"] == "open" else None}
                if fmt2:
                    x["opening_m"] = _r(k["opening_grids"] * B.G)
                ks.append(x)
            return {"kitchens": ks}
        put("kitchen-kind", kinds)
    else:
        put("kitchen-kind", lambda: {"kitchens": [{"room": c, "kind": "separate kitchen" if t == "Kitchen" else "open kitchen zone",
                                                   "area_m2": next(x["area_m2"] for x in rooms if x["char"] == c),
                                                   "opens_onto": oko.get(c) if t == "Open kitchen" else None}
                                                  for c, t in sorted(types.items()) if t in ("Kitchen", "Open kitchen")]})
    put("sleeping-places", lambda: {"places": 2 * sum(1 for t in types.values() if t == "Bedroom") + sum(1 for t in types.values() if t == "Children"),
                                    "bedrooms": sum(1 for t in types.values() if t == "Bedroom"),
                                    "childrens_rooms": sum(1 for t in types.values() if t == "Children")})

    def outside():
        per, tot = {}, {"N": 0, "E": 0, "S": 0, "W": 0}
        for x in rooms:
            bd = x.get("facade_grids_by_dir") or {}
            for d in tot:
                tot[d] += bd.get(d, 0)
            per[x["char"]] = {"total_m": _r((x.get("facade_grids") or 0) * B.G), "by_direction_m": {d: _r(bd.get(d, 0) * B.G) for d in ("N", "E", "S", "W")}}
        v = {"apartment": {"total_m": _r(sum(tot.values()) * B.G), "by_direction_m": {d: _r(n * B.G) for d, n in tot.items()}}, "rooms": per,
             "directions": "sides of the drawing (N = up)"}
        if north is not None:
            v["compass"] = {d: _compass(north, d) for d in ("N", "E", "S", "W")}
        return v
    put("room-outside-wall", outside)

    def tree():
        if model:
            if pa.get("tree") is None:
                raise ValueError("the access graph has no entrance room")
            v = {"entrance_room": ap.get("entrance_room"), "entrance_room_type": ap.get("entrance_room_type"), "entrance_sides": ap.get("entrance_sides"),
                 "entered_from": dict(pa["tree"]),
                 "rooms_without_door": sorted(c for c, x in pr.items() if not x.get("n_doors") and not x.get("n_openings")),
                 "rooms_with_several_doors": list(pa.get("rooms_with_several_doors") or []), "unreached_rooms": list(pa.get("unreached") or [])}
            if fmt2:
                v.update(entered_by={c: x.get("entered_by") for c, x in pr.items()}, open_to={c: x["open_to"] for c, x in pr.items() if x.get("open_to")},
                         graph_is_tree=pa.get("graph_is_tree"), graph="doors and openings (an opening joins two rooms like a door, counting no door)")
            return v
        ef = {x["char"]: x.get("entered_from") for x in rooms}
        for c, h in oko.items():
            if h:
                ef[c] = h
        return {"entrance_room": ap.get("entrance_room"), "entrance_room_type": ap.get("entrance_room_type"), "entrance_sides": ap.get("entrance_sides"),
                "entered_from": ef, "rooms_without_door": ap.get("rooms_without_door"), "rooms_with_several_doors": ap.get("rooms_with_several_doors"),
                "unreached_rooms": ap.get("unreached_rooms")}
    put("door-tree", tree)

    # quality measures
    fa, furn_rooms = furniture_of(m)
    if "apartment-furniture-score" not in NA:
        if fa:
            nowhere = sorted(c for c, f in furn_rooms.items() if f and f.get("missing_steps"))
            V["apartment-furniture-score"] = {"score": fa.get("score"), "every_room_complete": fa.get("complete"), "error": fa.get("error"),
                                              "rooms": {c: f.get("score") for c, f in furn_rooms.items() if f},
                                              "rooms_where_a_piece_fits_nowhere": nowhere, "n_rooms_where_a_piece_fits_nowhere": len(nowhere)}
        else:
            nck = "apartment.furn2" if model else "apartment.furnisher"
            NC["apartment-furniture-score"] = str((m.get("not_computable") or {}).get(nck, "the furniture program did not run"))

    dl_box: list = []
    ls_box: list = []

    def spaces() -> list:
        """The plan's light spaces (`stc.evals.lightspace`), formed once for the lists and the places."""
        if not ls_box:
            from ..evals import lightspace as LS
            ls_box.append(LS.light_spaces(r))
        return ls_box[0]

    def daylight_lists() -> dict:
        """qual's daylight lists taken on the light spaces (an open kitchen joined to the room it opens onto), for a plan
        measured inside the walls the squares counted with their clear floor."""
        if not dl_box:
            dl_box.append(clear_daylight(r, clear_cell_m2(r) if clear else None, spaces()))
        return dl_box[0]

    def dark():
        dl = daylight_lists()
        far = {}
        for sp in spaces():
            if sp["part"] == "dark":
                cms = [cm for v in sp["dist"].values() if (cm := QM._cm(v)) is not None]
                far[sp["room"]] = _r(max(cms) / 100) if cms else None

        def at(d):
            k = _k(d)
            return {"dark_area_m2": dl["dark_area_m2"][k], "dark_share": _r(dl["dark_share"][k]), "rooms_with_dark_area": dl["rooms_with_dark_area"][k]}
        v = {"depth_m": DEPTHS_M[0], **at(DEPTHS_M[0]), "also_at": {f"{d:g}": at(d) for d in DEPTHS_M[1:]},
             "floor_area_m2": dl["daylight_habitable_area_m2"],
             "every_depth_m": {f"{k * B.G:g}": {"dark_area_m2": a, "rooms_with_dark_area": n} for k, (a, n) in enumerate(zip(dl["dark_area_m2"], dl["rooms_with_dark_area"]))},
             "max_distance_m": far,
             "open_kitchen_counted_with": dict(sorted((spaces()[0]["merged"] if spaces() else {}).items()))}
        return v
    need_q("daylight-depth", dark)
    if clear:
        need_q("hall-share", lambda: {"hall_area_m2": _r(sum(area_of(c) for c in qa["halls"]), 6),
                                      "share": _r(sum(area_of(c) for c in qa["halls"]) / A) if A else None})
    else:
        need_q("hall-share", lambda: {"hall_area_m2": qa["hall_area_m2"], "share": _r(qa["hall_share"])})

    parent = dict(pa["tree"]) if (model and pa.get("tree") is not None) else {x["char"]: x.get("entered_from") for x in rooms}

    def chain_of(c):
        ch, cur, seen = [], parent.get(c), set()
        while cur not in (None, "entrance") and cur not in seen and cur in types:
            seen.add(cur)
            ch.append(cur)
            cur = parent.get(cur)
        return list(reversed(ch)), cur == "entrance"

    sleepers = sorted(c for c, t in types.items() if t in SLEEP)
    if not sleepers:
        for i in ("zoning-paths", "door-depth"):
            NA.setdefault(i, "the plan has no bedroom or children's room")

    ap_pc = (m.get("apartment") or {}).get("plan2_checks") or {}
    dz = (ap_pc.get("design") or {}) if model else {}

    def zoning():
        bad, paths = [], {}
        for c in sleepers:
            ch, ok = chain_of(c)
            paths[c] = ">".join(["entrance"] + ch + [c]) + ("" if ok else " (unreachable)")
            if model:
                if (pr.get(c) or {}).get("separated") is not True:
                    bad.append(c)
            elif not ok or any(types[x] in DAY + SLEEP for x in ch):
                bad.append(c)
        v = {"count": len(bad), "rooms": bad, "paths": paths}
        if fmt2:
            v["judged_on"] = "spaces (rooms joined by openings), every way through doors and openings"
        return v
    if model and pa.get("tree") is None:
        for i in ("zoning-paths", "walk-through-rooms", "door-depth"):
            if i not in NA:
                NC[i] = "the access graph has no entrance room"
    else:
        put("zoning-paths", zoning)
    if model:
        if pa.get("tree") is not None:
            put("walk-through-rooms", lambda: dict({"count": pa["n_walk_through"], "rooms": list(pa["walk_through_rooms"])},
                                                   **({"judged_on": "spaces (rooms joined by openings)"} if fmt2 else {})))
    else:
        need_q("walk-through-rooms", lambda: {"count": qa["n_through_habitable"], "rooms": qa["rooms_entered_through_habitable"]})

    def depth():
        if model:
            pv = pa["privacy"]
            return {"depth": {c: x.get("door_depth") for c, x in pr.items()}, "shallowest_sleeping_room": pv.get("bedroom_depth_min"),
                    "sleeping_room_depths": pv.get("bedroom_depths"), "living_depth": pv.get("living_depth"),
                    "every_sleeping_room_deeper_than_living": pv.get("privacy_gradient")}
        pv = qa["privacy"]
        return {"depth": {c: x.get("door_depth") for c, x in qr.items()}, "shallowest_sleeping_room": pv.get("bedroom_depth_min"),
                "sleeping_room_depths": pv.get("bedroom_depths"), "living_depth": pv.get("living_depth"),
                "every_sleeping_room_deeper_than_living": pv.get("privacy_gradient")}
    if model:
        if pa.get("tree") is not None:
            put("door-depth", depth)
    else:
        need_q("door-depth", depth)

    def wdirs():
        v = {"directions": qa["xvent_directions"], "n_directions": qa["xvent_n_directions"], "kind": qa["xvent_kind"],
             "directions_are": "sides of the drawing (N = up)"}
        v["compass"] = [_compass(north, d) for d in qa["xvent_directions"]] if north is not None else None
        return v
    need_q("window-directions", wdirs)
    need_q("wet-rooms-outside-wall", lambda: {"n_wet_rooms": qa["n_wet_rooms"], "with_outside_wall": qa["wet_rooms_with_facade"],
                                              "share": _r(qa["wet_rooms_with_facade"] / qa["n_wet_rooms"]) if qa["n_wet_rooms"] else None,
                                              "all": qa["wet_rooms_all_facade"], "rooms": qa["wet_rooms"]})
    hs = {"daylit": "every hall owns outside wall", "dark": "not every hall owns outside wall", "none": "no hall"}
    need_q("hall-daylight", lambda: {"depth_m": HALL_DEPTH_M, "hall_area_beyond_m2": daylight_lists()["hall_area_beyond_m2"][_k(HALL_DEPTH_M)],
                                     "status": hs.get(qa["hall_status"], qa["hall_status"]), "halls": qa["halls"],
                                     "every_depth_m": {f"{k * B.G:g}": v for k, v in enumerate(daylight_lists()["hall_area_beyond_m2"])}})

    def elong():
        per = {x["char"]: _r(pr[x["char"]]["clear_aspect"] if clear else x.get("aspect")) for x in rooms if x["type"] in HABITABLE}
        return {"rooms": per, "largest": max(per.values()) if per else None}
    put("room-elongation", elong)

    def corners():
        per = {x["char"]: x.get("corners") for x in rooms}
        return {"rooms": per, "rooms_over_4_corners": sum(1 for v in per.values() if v is not None and v > 4),
                "largest": max((v for v in per.values() if v is not None), default=None)}
    put("room-corners", corners)

    def beside():
        if model:
            bd = pa.get("sleeping_beside_day") or {}
            v = {"count": len(bd), "rooms": {c: list(o) for c, o in sorted(bd.items())}}
            if fmt2 and pa.get("sleeping_beside_day_open"):
                v["open_to"] = {c: list(o) for c, o in sorted(pa["sleeping_beside_day_open"].items())}
            return v
        out_ = {}
        sides = sides_of()
        for c in sleepers:
            nb = sorted(o for (a, b), n in sides.items() if n > 0 and c in (a, b) for o in [b if a == c else a] if types.get(o) in DAY)
            if nb:
                out_[c] = nb
        return {"count": len(out_), "rooms": out_}
    put("sleeping-beside-day-zone", beside)

    def north_only():
        rows, without = [], []
        for c, x in sorted(qr.items()):
            if types.get(c) not in HABITABLE:
                continue
            dirs = sorted({s for s, _n in x.get("xvent_windows") or []})
            if not dirs:
                without.append(c)
                continue
            bear = [(DIR_BEARING[s] - float(north)) % 360 for s in dirs]
            if all(min(b, 360 - b) <= 45 + 1e-9 for b in bear):
                rows.append(c)
        return {"count": len(rows), "rooms": rows, "living_room_among_them": any(types[c] in ("Living room", "Studio") for c in rows),
                "rooms_without_window": without, "north_deg": north}
    need_q("north-only-rooms", north_only)

    def walls():
        if model:
            L = pa["interior_wall_m"]
            v = {"m_per_m2": _r(L / A, 4) if A else None, "interior_wall_m": _r(L), "net_floor_area_m2": _r(A, 6),
                 "open_kitchen_sides_left_out_m": _r(pa["open_m"]), "note": "door openings count as wall; walls on the outline do not"}
            if fmt2:
                v.update(open_m=_r(pa["open_m"]), free_wall_m=_r(pa["free_wall_m"]),
                         note=("door openings count as wall; walls on the outline do not; room lines (openings) are left out, free-standing "
                               "walls counted"))
            return v
        sides = sides_of()
        tot = sum(sides.values())
        open_ = sum(n for (a, b), n in sides.items() if oko.get(a) == b or oko.get(b) == a)
        L = (tot - open_) * B.G
        return {"m_per_m2": _r(L / A, 4) if A else None, "interior_wall_m": _r(L), "net_floor_area_m2": _r(A, 6),
                "open_kitchen_sides_left_out_m": _r(open_ * B.G), "note": "door openings count as wall; walls on the outline do not"}
    put("interior-wall-length", walls)

    # H194: the measures of Martin's ratings, from the design facts (`design_facts`)
    def facts():
        if not model:
            raise ValueError("the measure reads the plan's model M2 (rule set base-2026-10-22)")
        if not dz:
            raise ValueError(ap_pc.get("design_error") or "the design facts were not computed (no entrance room)")
        return dz

    def open_hall():
        d = facts()
        halls = {h: {"open_to": {o: _r(n * B.G) for o, n in x["open_to"].items()}, "open_m": _r(sum(x["open_to"].values()) * B.G)}
                 for h, x in d["halls"].items()}
        to_day = sorted(h for h, x in d["halls"].items() if any(d["types"].get(o) in D_DAY for o in x["open_to"]))
        # zoning-paths and walk-through-rooms judge on spaces, so a hall open to the living room counts as day zone
        # (AP44, open_walls.md open point 6); beside them the same counts with the hall kept as circulation, for Martin
        sep, wt = d.get("separated") or {}, d.get("walk_through") or {}
        return {"halls": halls, "count": len(to_day), "halls_open_to_day_rooms": to_day,
                "open_m": _r(sum(x["open_m"] for x in halls.values())) if halls else 0,
                "if_the_hall_stays_circulation": {"zoning_paths": sum(1 for v in sep.values() if v is not True),
                                                  "walk_through_rooms": sum(1 for v in wt.values() if v)}}
    put("open-hall", open_hall)

    def day_shape():
        d = facts()["day_space"]
        e = d.get("edges_grids") or []
        return {"rooms": d["rooms"], "corners": d["corners"], "short_steps": sum(1 for k in e if k <= 1),
                "shortest_edge_m": _r(min(e) * B.G) if e else None}
    put("day-space-shape", day_shape)

    def jogs():
        js = facts()["wall_jogs"]
        by = {f"{k * B.G:g}": sum(1 for j in js if j["offset_grids"] == k) for k in range(1, JOG_MAX_GRIDS + 1)}
        return {"count": by[f"{B.G:g}"], "by_offset_m": by, "places": [j["at"] for j in js if j["offset_grids"] == 1],
                "at": "grid units, y up; the point where the first wall ends"}
    put("wall-jogs", jogs)

    def per_door():
        d = facts()
        hs = {h: {"area_m2": _r(x["area_m2"], 3), "doors_and_openings": x["n_connections"], "m2_per_door": _r(x["m2_per_connection"], 3),
                  "serves": x["connections"]} for h, x in d["halls"].items()}
        vals = [x["m2_per_door"] for x in hs.values() if x["m2_per_door"] is not None]
        return {"halls": hs, "largest": max(vals) if vals else None}
    put("hall-area-per-door", per_door)

    def sizes():
        living = max((area_of(c) for c, t in types.items() if t in ("Living room", "Studio")), default=None)
        sleep = max((area_of(c) for c, t in types.items() if t in SLEEP), default=None)
        kit = sum(area_of(c) for c, t in types.items() if t in ("Kitchen", "Open kitchen"))
        wet = sum(area_of(c) for c, t in types.items() if t in WET)
        return {"largest_sleeping_room_to_living": _r(sleep / living, 3) if (sleep and living) else None,
                "kitchen_to_living": _r(kit / living, 3) if (kit and living) else None,
                "kitchen_share": _r(kit / A, 3) if A else None, "wet_share": _r(wet / A, 3) if A else None,
                "living_share": _r(living / A, 3) if (living and A) else None}
    put("size-relations", sizes)

    if brief.get("windows"):
        out["window_note"] = ("the brief gives windows, but the tools use their window model (every straight piece of a room's outside "
                              "wall of at least 1.25 m); judge the line with the given windows yourself, the tool's value is a help")

    # the tool internals of toolbox section 4 (not measures of the design files)
    I, INC = out["internals"], out["internals_not_computed"]
    I["windows-model"] = {x["char"]: {"windows": x.get("windows_wm1"), "points_m": x.get("windows_m")} for x in rooms}
    I["shared-walls"] = [{"rooms": [p["a"], p["b"]], "types": [p["a_type"], p["b_type"]], "longest_run_grids": p["max_run_grids"]}
                         for p in g.get("pairs") or []]
    dw = shape.get("door_wall") or {}
    if dw:
        I["entrance-wall"] = {"runs": dw.get("runs"), "length_m": dw.get("length_m"), "mode": (dw.get("method") or {}).get("mode")}
    else:
        INC["entrance-wall"] = "the brief gives no entrance wall"
    if fa:
        I["furniture-set"] = {c: {"complete": f.get("complete"), "missing": f.get("missing_steps"), "steps": f.get("steps")} for c, f in furn_rooms.items() if f}
        I["furniture-sizes"] = {"apartment_type": shape["type"], "furniture_class": R.APT_TYPE.get(shape["type"])}
        I["furniture-doors-windows"] = {c: {"warnings": f.get("warnings"), "error": f.get("error")} for c, f in furn_rooms.items() if f}
        I["room-furniture-score"] = {c: f.get("score") for c, f in furn_rooms.items() if f}
    ag = agreements(*_agreement_args(brief0, plan0, r, shape))
    if ag is None:
        INC["cell-agreement"] = "the brief has no existing designs with a layout"
    else:
        I["cell-agreement"] = ag
    res = r["result"]
    if res is not None:
        I["requirement-shortfall"] = {k: v.get("deficit") for k, v in res["rules"].items() if v.get("status") == "fail"}
    sb = r.get("shape_block")
    if sb:
        I["outline-narrow-parts"] = sb
    else:
        INC["outline-narrow-parts"] = "the outline measures could not be computed"
    out["letters"] = run_letters(r)
    if not q_err and ("daylight-depth" in V or "hall-daylight" in V):
        try:
            out["places"] = daylight_places(r, out["letters"], clear_cell_m2(r) if clear else None, spaces())
        except Exception as e:   # noqa: BLE001  (the measures stand without the places of the overlays)
            out["places"] = {"error": f"the dark cells could not be computed: {e!r}"}
    return out


# ------------------------------------------------------------------------------- where on the plan (the overlays) ---

def run_letters(r: dict) -> dict:
    """{checker's letter: plan's letter} of a measured plan (`run_measure` result `r`): the checker names the rooms by the
    archive's canonical letters, the plan (and the canvas) by its own; matched cell by cell (`archive.letters.letters_of`,
    the plan brought into the canonical frame by the symmetry it was stored in, the room types equal), as
    `studio_next.edits._letters` does. {} when they cannot be matched. A run rebuilt from stored facts (H209,
    `compliance.run_of`) carries the letters computed when it was measured (`letters`)."""
    if isinstance(r.get("letters"), dict):
        return dict(r["letters"])
    meas = r.get("meas") or {}
    rec = meas.get("drawing") or {}
    if not rec.get("layout") or meas.get("sym") is None:
        return {}
    from ..archive import letters as LT
    try:
        mp = LT.letters_of(rec["layout"], r["plan_used"], meas["sym"], rec["W"], rec["H"])
    except Exception:   # noqa: BLE001  (the values stand without the plan's letters)
        return {}
    return mp or {}


PLACES_FRAME = "the plan's cells [x, y]: x the column of the plan's grid, y = (rows - 1 - row), y up; segments in the same grid units"


def daylight_spaces(r: dict) -> list:
    """The daylight spaces of a measured plan, as the archive's `qual` family forms them (metrics.py line for line: the
    cells the checker saw, zones taken out, an Open kitchen zone merged into the living room or studio it opens onto, the
    window model of facade runs of at least 1.25 m, every facade run for a hall, `metrics.visible_distance`): [{room (the
    checker's letter), part ("dark" for a habitable room's space, "hall"), cells, windows (segments, metres), dist
    ({cell: metres to the nearest visible window point, inf where none})}] in letter order; `qual.py` itself is not
    touched (its sha256 is the archive's measure version)."""
    from ..archive import doors as D
    from ..evals.measures import qual as QM
    M = QM.metrics()
    T = D.Toolkit.get()
    R = T.rules
    meas, shape = r["meas"], r["shape"]
    g = meas["g"]
    W, H = shape["W"], shape["H"]
    lay = D.placed_layout(meas["drawing"], meas["sym"])
    flag_map, _door = T.C.side_maps(D.shape_ctx(shape))

    def flag_of(i, j, s):
        return flag_map.get((i, j, s))

    cells_of: dict = {}
    for r_, row in enumerate(lay["grid"]):
        y = H - 1 - r_
        for x, ch in enumerate(row):
            if ch != "#":
                cells_of.setdefault(ch, []).append((x, y))
    rooms = {x["char"]: {"type": x["type"], "entered_from": x["entered_from"], "cells": sorted(cells_of.get(x["char"]) or [])}
             for x in g["rooms"]}
    merged_into = {}
    for c, rm in rooms.items():
        if rm["type"] == "Open kitchen" and rm.get("entered_from") in rooms and rooms[rm["entered_from"]]["type"] in ("Living room", "Studio"):
            merged_into[c] = rm["entered_from"]
        elif rm["type"] == "Open kitchen":
            for c2, rm2 in rooms.items():
                if rm2["type"] in ("Living room", "Studio") and rm2.get("entered_from") == c:
                    merged_into[c] = c2
    out = []
    for c, rm in sorted(rooms.items()):
        t = rm["type"]
        if not (t in M.DAYLIGHT_ROOMS or (t == "Open kitchen" and c not in merged_into) or t in M.HALL_ROOMS):
            continue
        cells = rm["cells"]
        fac = M.facade_segments(cells, flag_of, 1)
        win = [f for f in fac if f["grids"] >= R.FACADE_MIN_GRIDS]
        space = list(cells)
        space_win = [f["seg"] for f in win] if t not in M.HALL_ROOMS else [f["seg"] for f in fac]
        if t in M.DAYLIGHT_ROOMS:
            for c2, host in merged_into.items():
                if host == c:
                    cells2 = list(rooms[c2]["cells"])
                    space += cells2
                    fac2 = M.facade_segments(cells2, flag_of, 1)
                    space_win += [f["seg"] for f in fac2 if f["grids"] >= R.FACADE_MIN_GRIDS]
        dist = None
        if t in M.HALL_ROOMS:
            # H194: a hall open to other rooms (the open hall, plan2's spaces) sees their windows through the opening:
            # the distance is taken over the joined floor and kept for the hall's own cells
            sp2 = next((s for s in ((meas.get("p2") or {}).get("apartment") or {}).get("spaces") or [] if c in s), [c])
            joined, jwin = list(space), list(space_win)
            for c2 in sp2:
                if c2 == c or c2 not in rooms:
                    continue
                cells2 = list(rooms[c2]["cells"])
                joined += cells2
                fac2 = M.facade_segments(cells2, flag_of, 1)
                jwin += [f["seg"] for f in fac2 if f["grids"] >= R.FACADE_MIN_GRIDS]
            if len(joined) > len(space):
                own = set(space)
                dist = {k: v for k, v in M.visible_distance(joined, jwin).items() if k in own}
                space_win = jwin
        out.append({"room": c, "part": "hall" if t in M.HALL_ROOMS else "dark", "cells": space, "windows": space_win,
                    "dist": dist if dist is not None else M.visible_distance(space, space_win)})
    for x in out:
        x["merged"] = {c2: host for c2, host in merged_into.items()}
    return out


def _beyond(dist: dict, k: int) -> list:
    """The cells of a space farther than k grid steps from a window, by `qual`'s stored centimetre test."""
    from ..evals.measures import qual as QM
    lim = k * B.G * 100.0
    return [c for c, v in dist.items() if (cm := QM._cm(v)) is None or cm > lim + 1e-6]


class _WholeCells:
    """Every cell at the whole square of the grid (a plan not measured inside the walls)."""

    def __getitem__(self, cell) -> float:
        return B.G * B.G


def clear_cell_m2(r: dict) -> dict:
    """{cell: its floor inside the walls in m²} of every room of a plan measured in the model M2 (`run_measure` result
    `r`), in the frame and letters the checker saw (the panel of `measure_model`)."""
    from ..evals.measures import plan2 as P2M
    meas = r["meas"]
    m2 = P.read(P2M.placed_plan(meas["doc2"], meas["sym"]))
    ds = m2.door_sides()
    jn = P.joints(m2, ds)
    out = {}
    for ch in sorted({m2.at(c) for c in m2.cells()} - {"."}):
        out.update(P2M.clear_cell_areas(m2, ch, meas.get("panel_m", PANEL_M), ds, jn))
    return out


def clear_daylight(r: dict, cell_m2: dict | None, spaces: list | None = None) -> dict:
    """`qual`'s daylight lists (per k = 0 to its K_MAX grid steps: dark_area_m2, dark_share, rooms_with_dark_area;
    daylight_habitable_area_m2; hall_area_beyond_m2) taken on the plan's light spaces (`stc.evals.lightspace`: every
    open kitchen that opens onto a living room or studio joined to it, as the Apartment Archive counts daylight), with
    every square counted by its floor inside the walls (`cell_m2`; None: the whole square): the same squares are dark,
    they weigh less. On a plan where the engine had merged every such kitchen already, with the cells' own areas, the
    lists equal `qual`'s. `spaces`: the light spaces where the caller has them."""
    from ..evals import lightspace as LS
    from ..evals.measures import qual as QM
    ks = range(QM.K_MAX + 1)
    dark, rooms_dark, hall = [0.0 for _ in ks], [0 for _ in ks], [0.0 for _ in ks]
    hab = 0.0
    if cell_m2 is None:
        cell_m2 = _WholeCells()
    for sp in (spaces if spaces is not None else LS.light_spaces(r)):
        if sp["part"] == "dark":
            hab += sum(cell_m2[c] for c in sp["cells"])
        for k in ks:
            bc = _beyond(sp["dist"], k)
            a = sum(cell_m2[c] for c in bc)
            if sp["part"] == "dark":
                dark[k] += a
                rooms_dark[k] += bool(bc)
            else:
                hall[k] += a
    return {"dark_area_m2": [round(v, 6) for v in dark], "dark_share": [v / hab if hab else None for v in dark],
            "rooms_with_dark_area": rooms_dark, "daylight_habitable_area_m2": round(hab, 6),
            "hall_area_beyond_m2": [round(v, 6) for v in hall]}


def daylight_places(r: dict, letters: dict, cell_m2: dict | None = None, spaces: list | None = None) -> dict:
    """Where the dark floor lies (studio-next/PERFORMANCE.md 7.1 S3): per light space of a habitable room (keyed by the
    host room's plan letter, an Open kitchen zone that opens onto a living room or studio counted with it:
    `stc.evals.lightspace.light_spaces`, the spaces the Apartment Archive counts daylight on; `spaces` where the caller
    has them) the cells whose centre lies farther than the depth of daylight-depth (3.75 m) from the nearest visible
    window point, and per hall the cells beyond the depth of hall-daylight; with each space's window segments and `m2`,
    per space the floor of those cells (inside the walls with `cell_m2`, AP49; else whole squares). The cells are told as
    the archive's `qual` family tells `dark_cells[k]` (the stored centimetre test), so for a space no kitchen was joined
    to here the count equals `qual`'s `dark_cells[k]`. `merged`: every kitchen counted with a room, the engine's
    merges and the joined ones."""
    L = (lambda ch: letters.get(ch, ch)) if letters else (lambda ch: ch)
    G = B.G

    def grid_seg(seg):
        (x0, y0), (x1, y1) = seg
        return [[_r(x0 / G, 6), _r(y0 / G, 6)], [_r(x1 / G, 6), _r(y1 / G, 6)]]

    if spaces is None:
        from ..evals import lightspace as LS
        spaces = LS.light_spaces(r)
    merged = spaces[0]["merged"] if spaces else {}
    dark = {"depth_m": DEPTHS_M[0], "cells": {}, "windows": {}, "m2": {}, "merged": {L(c): L(h) for c, h in sorted(merged.items())}}
    hall = {"depth_m": HALL_DEPTH_M, "cells": {}, "windows": {}, "m2": {}}
    for sp in spaces:
        part = hall if sp["part"] == "hall" else dark
        bc = _beyond(sp["dist"], _k(part["depth_m"]))
        part["cells"][L(sp["room"])] = sorted([int(cx), int(cy)] for cx, cy in bc)
        part["windows"][L(sp["room"])] = [grid_seg(s) for s in sp["windows"]]
        part["m2"][L(sp["room"])] = round(sum(cell_m2[c] for c in bc) if cell_m2 is not None else len(bc) * G * G, 6)
    return {"frame": PLACES_FRAME, "dark": dark, "hall": hall}


def room_area_m2(y: dict) -> float:
    """A room's floor in a measure dict: inside the walls where the plan2 family measured it (AP49), else its cells'."""
    c = (y.get("plan2") or {}).get("clear_area_m2")
    return float(c) if isinstance(c, (int, float)) and not isinstance(c, bool) else y["cells"] * B.G * B.G


def room_area_panel(meas: dict, y: dict) -> float:
    """The panel the floor `room_area_m2(y)` was measured with: the plan's `panel_m` where the plan2 family measured the
    room inside the walls, else 0 (its cells, the wall centre lines)."""
    c = (y.get("plan2") or {}).get("clear_area_m2")
    if isinstance(c, (int, float)) and not isinstance(c, bool):
        return float((meas or {}).get("panel_m") or 0.0)
    return 0.0


def max_area_of(rtype: str, panel_m: float = 0.0, maxima: dict | None = None, apt: str | None = None) -> float | None:
    """The maximum of max-room-area of a room type for a floor measured with the panel `panel_m`: the number as written
    for the wall centre lines less the wall allowance (AP50, `stc.evals.allowance.max_area_m2`: the most compact room of
    that floor with every side walled, (sqrt(A) - t)² up to 0.01 m²; 45 m² becomes 43.02 m² at 0.15 m); a panel of 0 the
    number as written; None for a type without a maximum. `maxima`: the project's maxima inside the walls (`max_areas`,
    H187), used as typed for a floor measured with the tools' panel; `apt` the apartment type ("3r") where a maximum
    differs by apartment type (H192)."""
    from ..evals import allowance as AL
    if maxima is not None and abs(float(panel_m or 0) - PANEL_M) < 1e-12 and rtype in maxima:
        v = maxima[rtype]
        if isinstance(v, dict) and "by_apt_type" in v:
            return v["by_apt_type"].get(apt)
        return v
    mx = MAX_AREA.get(rtype)
    if mx is None:
        return None
    return mx if not panel_m else AL.max_area_m2(mx, panel_m)


CHECK_MAX_ITEMS = 12        # failing items of one rule kept (as `studio_next.edits.MAX_ITEMS`)
_QUOTED = re.compile(r"'([^'\s])'")


def check_detail(r: dict, letters: dict) -> dict | None:
    """The checker's verdict on a measured plan with its failures by the plan's letter, as `studio_next.edits.check_detail`
    gives them to the edit card (H091) and for any criteria file: {valid, target (valid and the gate), failures (one per
    failing item of a checker rule: rule, title, room, room_type, from, kind, value, param, missing, extra, failed, text),
    over_max_area (the rooms above their maximum of max-room-area, in the form of a failure of rule MAXAREA; the check
    counts them only where the files tick that line), furnisher ({score, complete, rooms: {letter: {score, complete,
    missing_steps}}}, None when the Furnisher gave none)}; None when the plan was not judged (a malformed plan, a brief
    the checker cannot read). A plan that does not parse: valid False with its parse errors."""
    res, meas = r.get("result"), r.get("meas") or {}
    m = meas.get("m")
    if res is None or not m:
        if meas.get("parse_errors") and not r.get("fit") and not r.get("plan_problems"):
            return {"valid": False, "target": False, "failures": [{"rule": "parse", "title": None, "room": None, "room_type": None, "from": None,
                                                                  "kind": None, "value": None, "param": None, "missing": None, "extra": None,
                                                                  "failed": [], "text": f"parse: {e}"} for e in meas["parse_errors"]],
                    "over_max_area": [], "furnisher": None}
        return None
    from ..designer import check as CK
    name = (lambda ch: letters.get(ch, ch) if isinstance(ch, str) else None) if letters else (lambda ch: ch if isinstance(ch, str) else None)

    def mapped(s):
        return _QUOTED.sub(lambda mo: f"'{letters.get(mo.group(1), mo.group(1))}'", s) if letters else s
    rs = r.get("ruleset") or {}
    titles = {(x.get("rule"), x.get("version")): x.get("title") for x in rs.get("rules") or []}
    doors = m.get("doors") or []
    failures = []
    for rid, x in (res.get("rules") or {}).items():
        if x.get("status") != "fail":
            continue
        for it in (x.get("items") or [{}])[:CHECK_MAX_ITEMS]:
            lines = CK.rule_messages(rs, {"rules": {rid: {"status": "fail", "items": [it]}}}, m)
            door = doors[it["door"]] if isinstance(it.get("door"), int) and it["door"] < len(doors) else None
            room = it.get("room") if "room" in it else (door or {}).get("room")
            failures.append({
                "rule": rid, "title": titles.get((rid, it.get("version"))) or next((t for (k, _v), t in titles.items() if k == rid), None),
                "room": name(room), "room_type": it.get("type"), "from": name((door or {}).get("from")) if door else None,
                "kind": it.get("kind"), "value": it.get("value"), "param": it.get("param"), "missing": it.get("missing"),
                "extra": it.get("extra"), "failed": [f for f in it.get("failed") or [] if isinstance(f, str)],
                "text": "; ".join(mapped(s[5:] if s.startswith("FAIL ") else s) for s in lines) or None})
    over, unknown = [], False
    apt = (m.get("apartment") or {}).get("type")
    for y in m.get("rooms") or []:
        mx = max_area_of(y["type"], room_area_panel(meas, y), r.get("maxima"), apt)
        if mx is None:
            unknown = True
        elif room_area_m2(y) > mx + 1e-9:
            a, p = f"{room_area_m2(y):g}", f"{mx:g}"
            over.append({"rule": "MAXAREA", "title": None, "room": name(y["char"]), "room_type": y["type"], "from": None, "kind": None,
                         "value": float(a), "param": float(p), "missing": None, "extra": None, "failed": [],
                         "text": f"room '{name(y['char'])}' ({y['type']}) {a} m2 > {p} m2"})
    fa, fr = furniture_of(m)
    furn = None
    if fa:
        ff = furniture_facts(fa, fr, name)
        furn = {"score": ff["score"], "complete": ff["every_room_complete"],
                "rooms": {c: {k: v for k, v in x.items() if k != "overlaps"} for c, x in ff["rooms"].items()}}
    valid = res["valid"] == "pass"
    return {"valid": valid, "target": valid and res["gate"] == "pass", "failures": failures, "over_max_area": [] if unknown else over,
            "furnisher": furn}


def measure_plan(brief: dict, plan: dict, files: dict | None = None, *, run: dict | None = None, comp: dict | None = None,
                 zones: dict | None = None) -> dict:
    """Every ticked line of the project's `measures.md` (`files`, default the master copy), keyed by its id: `measures`
    (computed by the tools), `not_applicable` (the brief lacks a part the line needs), `not_computed` (a known line the
    tools cannot compute here, with the reason) and `judge_yourself` (a line the tools do not know, a line without an id,
    a line whose bold numbers differ from the tools' own, or a window measure where the brief gives windows; with the
    tool's value where there is one). `internals`: the tool internals of toolbox section 4. `zones`: the plan's extra
    zones reported apart (`zones.measure_block`; None without zones), every other measure taken without them. `run`:
    the result of `run_measure` when the caller has it already; `comp`: the result of `compute_measures`; `zones` (the
    argument): the zone list in force, default the master copy."""
    return measure_lines(measure_values(brief, plan, zones, run=run, comp=comp), files)


VALUES_FORMAT = "stc-floorplan-values@1"
_STAMP: dict = {}


def _sha256_of(path: Path) -> str | None:
    try:
        return hashlib.sha256(Path(path).read_bytes()).hexdigest()
    except OSError:
        return None


# the code of this process: the files as they were when the module was loaded (a file changed on disk later is not
# the code that computes here)
_CODE_SHA = {"tools": _sha256_of(Path(__file__)), "zones": _sha256_of(Path(__file__).with_name("zones.py")),
             "lightspace": _sha256_of(Path(__file__).parents[1] / "evals" / "lightspace.py")}


def tools_stamp(furniture_set: str | None = None) -> dict:
    """What the values of a plan were computed with: the versions of the archive's measure code (`geom`, `qual`, `plan2`,
    `furn2`), the panel of the clear room (`panel_m`, AP49), the rule set and the sha256 of `floorplan/tools.py`,
    `zones.py` and `evals/lightspace.py` as loaded in this process; `id` is the first 16 hex digits of the sha256 over
    the rest. Computed once per process (the measure code's versions take some 0.3 s). Without the Furnisher `furn2`
    says why. Per furniture set
    (H204; default the set in use): a set other than `pinned` adds `furniture_set` and its own furn2 version, so values
    of one set are never read for another."""
    from ..evals.measures import furnsets as FS
    fset = furniture_set_in_use(furniture_set)
    key = "stamp" if fset == FS.PINNED else f"stamp:{fset}"
    if key not in _STAMP:
        from ..evals.measures import furn2 as F2
        from ..evals.measures import geom as GM
        from ..evals.measures import qual as QM
        from ..evals.measures import plan2 as P2M
        try:
            f2 = F2.version(fset)
        except Exception as e:   # noqa: BLE001  (no Furnisher on this machine: the stamp says so)
            f2 = f"unavailable: {type(e).__name__}"
        s = {"geom": GM.version(), "qual": QM.version(), "plan2": P2M.version(), "furn2": f2, "panel_m": PANEL_M, "ruleset": RULESET,
             "tools_sha256": _CODE_SHA["tools"], "zones_sha256": _CODE_SHA["zones"], "lightspace_sha256": _CODE_SHA["lightspace"]}
        if fset != FS.PINNED:
            s["furniture_set"] = fset
        s["id"] = hashlib.sha256(json.dumps(s, sort_keys=True).encode("utf-8")).hexdigest()[:16]
        _STAMP[key] = s
    return dict(_STAMP[key])


def tools_stamp_ready() -> dict | None:
    """`tools_stamp()` when it is computed in this process already, else None (for a caller that must not wait)."""
    from ..evals.measures import furnsets as FS
    fset = furniture_set_in_use()
    s = _STAMP.get("stamp" if fset == FS.PINNED else f"stamp:{fset}")
    return dict(s) if s else None


def measure_values(brief: dict, plan: dict, zones: dict | None = None, *, run: dict | None = None, comp: dict | None = None,
                   files: dict | None = None) -> dict:
    """The values document of one plan (JSON): every measure the tools know whatever the files tick (`values`,
    `not_applicable`, `not_computed` and `window_note` of `compute_measures`, keyed by measure id), the parts of
    `run_measure` that `measure_lines` reads (`brief_fit`, `brief_notes`, `plan_problems`, `parse_errors`, the zones
    block), the tool internals, and `stamp` (`tools_stamp()`). `measure_lines(values, files)` gives exactly
    `measure_plan`'s answer for any measures file. `run`, `comp`: the results of `run_measure` and `compute_measures`
    when the caller has them already; `zones`: the zone list in force, default the master copy.

    For studio-next's overlays (PERFORMANCE.md 7.1 S1 to S3), read by no measures line, no report and no agent:
    `letters` {checker's letter: plan's letter} (every room key of `values` is the checker's letter; {} when unmatched),
    `places` (`daylight_places`: the dark cells and the hall cells beyond, by the plan's letter; None where not
    computed) and `check` (`check_detail`: the checker's verdict and failures by the plan's letter; None when not
    judged; under the project's criteria `files` when given, else the verdict the run holds, `rejudge`)."""
    r = run if run is not None else run_measure(brief, plan, zones, files=files)
    if files is not None:
        rejudge(r, files)
    c = comp if comp is not None else compute_measures(brief, plan, r)
    bu = r["zones"]["brief"] if r.get("zones") and r["zones"].get("brief") is not None else None
    # the apartment's net floor area without the zones: the measure's own (inside the walls, AP49), else the cells'
    nfa = (c["values"].get("net-floor-area") or {}).get("area_m2") if isinstance(c.get("values"), dict) else None
    net = (nfa if isinstance(nfa, (int, float)) else len(B.cells_of(bu)[2]) * float(bu["grid_m"]) ** 2) if bu else None
    letters = c.get("letters") if c.get("letters") is not None else run_letters(r)
    try:
        chk = check_detail(r, letters)
    except Exception as e:   # noqa: BLE001  (the values stand without the check's detail)
        chk = {"error": f"the check's detail could not be read: {e!r}"}
    return {"format": VALUES_FORMAT, "brief_id": brief.get("id"), "variant": plan.get("variant") if isinstance(plan, dict) else None,
            "computed_with": c["computed_with"], "brief_fit": r["fit"], "brief_notes": r["notes"], "plan_problems": r["plan_problems"],
            "parse_errors": c["parse_errors"], "values": c["values"], "not_applicable": c["not_applicable"],
            "not_computed": c["not_computed"], "window_note": c["window_note"], "internals": c["internals"],
            "internals_not_computed": c["internals_not_computed"], "zones": Z.measure_block(r.get("zones"), net), "stamp": tools_stamp(),
            "letters": letters, "places": c.get("places"), "check": chk, "model_note": c.get("model_note")}


def measure_line(values: dict, x: dict) -> tuple[str, object]:
    """How one ticked line `x` of a measures file reads in a values document: ("measures", value), ("not_applicable",
    why), ("judge_yourself", {why, tool_value}) or ("not_computed", why); the order of `measure_plan`."""
    st, why = DF.line_status(x)
    i = x["id"]
    V, NA, NC = values.get("values") or {}, values.get("not_applicable") or {}, values.get("not_computed") or {}
    if i in NA:
        return "not_applicable", NA[i]
    if st == "judge":
        return "judge_yourself", {"why": why, "tool_value": V.get(i) if i else None}
    if i in V:
        if i in WINDOW_MEASURES and values.get("window_note"):
            return "judge_yourself", {"why": values["window_note"], "tool_value": V[i]}
        return "measures", V[i]
    return "not_computed", NC.get(i, "no tool computes this line")


def measure_lines(values: dict, files: dict | None = None) -> dict:
    """`measure_plan`'s answer from a values document (`measure_values`) and a measures file (`files`, default the
    master copy): every ticked line keyed by its id, sorted into `measures`, `not_applicable`, `not_computed` and
    `judge_yourself`; nothing is computed again."""
    files = files if files is not None else DF.load(DF.master_dir())
    out = {"format": "floorplan-designer-measures@2", "brief_id": values.get("brief_id"), "variant": values.get("variant"),
           "computed_with": values.get("computed_with"), "brief_fit": values.get("brief_fit"), "brief_notes": values.get("brief_notes"),
           "plan_problems": values.get("plan_problems"), "parse_errors": values.get("parse_errors"), "measures": {}, "not_applicable": {},
           "not_computed": {}, "judge_yourself": {}, "unticked": [DF.label(x) for x in files.get("measures") or [] if not x["ticked"]],
           "internals": values.get("internals"), "internals_not_computed": values.get("internals_not_computed")}
    if "measures.md" in (files.get("missing") or []):
        out["note"] = "the run has no measures.md, so no measure line is ticked"
    for x in DF.ticked(files, "measures"):
        where, v = measure_line(values, x)
        out[where][DF.label(x)] = v
    out["zones"] = values.get("zones")
    return out


def _agreement_args(brief: dict, plan: dict, r: dict, shape: dict) -> tuple:
    """(brief, plan, shape) for `agreements`: with zones, the plan as drawn with every zone cell outside (same size) on the
    brief's whole outline, so zone cells count as cells that differ from an existing design's rooms."""
    z = r.get("zones")
    if not z or z.get("masked") is None:
        return brief, plan, shape
    W, H, cells = B.cells_of(brief)
    return brief, z["masked"], {"W": W, "H": H, "cells": sorted([list(c) for c in cells])}


def agreements(brief: dict, plan: dict, shape: dict) -> list[dict] | None:
    """The cell agreement of `plan` with every existing design of the brief that has a layout (rankings.distinct)."""
    ex = [e for e in brief.get("existing_designs") or [] if isinstance(e.get("layout"), dict) and e["layout"].get("grid")]
    if not ex:
        return None
    from ..evals import rankings as K
    W, H = shape["W"], shape["H"]
    cells = {tuple(c) for c in shape["cells"]}
    lab = K.type_labels(plan, W, H)
    syms = K.outline_symmetries(lab, W, H, cells)
    out = []
    for e in ex:
        try:
            ok, a = K.distinct(lab, K.type_labels(e["layout"], W, H), W, H, threshold=0.85, syms=syms)
            out.append({"with": e.get("name"), "role": e.get("role"), "agreement": _r(a, 6), "distinct_below_0.85": ok})
        except Exception as ex_:   # noqa: BLE001
            out.append({"with": e.get("name"), "role": e.get("role"), "agreement": None, "error": repr(ex_)})
    return out


# -------------------------------------------------------------------------------------------------------- check ---

def check_plan(brief: dict, plan: dict, files: dict | None = None, *, run: dict | None = None, comp: dict | None = None,
               zones: dict | None = None) -> dict:
    """The checker's verdict and, per ticked line of the project's criteria and goals, how far the tools covered it.
    With extra zones (`zones`: the zone list in force, default the master copy) the checker judges the rooms with the
    zone cells taken out (`zones.prepare`) and `zones` (the output key) judges each zone against its line."""
    files = files if files is not None else DF.load(DF.master_dir())
    r = run if run is not None else run_measure(brief, plan, zones, files=files)
    rejudge(r, files)
    on_grid = grid_in_force(files)
    model = bool(r.get("model"))
    rs_name = ((r.get("ruleset") or {}).get("ruleset") or RULESET) if model else RULESET_BEFORE
    out = {"format": "floorplan-designer-check@2", "brief_id": brief.get("id"), "variant": plan.get("variant") if isinstance(plan, dict) else None,
           "tool": CHECKER, "ruleset": rs_name, "brief_fit": r["fit"], "brief_notes": r["notes"], "plan_problems": r["plan_problems"],
           "on_grid": on_grid, "lines": [], "valid": None, "target": None, "rules": {}, "failures": [], "rooms": None, "entrance": None,
           "furniture": None, "alternative": None, "zones": Z.check_block(r.get("zones"))}
    if model:
        out["ruleset_base"] = RULESET if not r.get("ruleset") else r["ruleset"].get("root", r["ruleset"]["ruleset"])
        out["design_rules"] = _design_rules(r.get("ruleset"))
    meas, res = r["meas"], r["result"]
    if not on_grid:
        res = None      # off the grid the checker's fixed rule set (cells of 0.625 m) does not judge the plan
    if res is not None:
        from ..designer import check as CK
        m = meas["m"]
        ap = m.get("apartment") or {}
        out["rules"] = {k: v.get("status") for k, v in res["rules"].items()}
        letters = run_letters(r) if model else {}
        out["letters"] = letters
        out["failures"] = plan_failures(r["ruleset"], res, m, letters) if model else CK.rule_messages(r["ruleset"], res, m)
        notes = furniture_notes(m, letters) if model else []
        if notes:
            out["furniture_notes"] = notes
        out["valid"] = res["valid"] == "pass"
        out["target"] = out["valid"] and res["gate"] == "pass"
        out["rooms"] = [{"char": x["char"], "type": x["type"], "area_m2": x["area_m2"]} for x in m.get("rooms") or []]
        out["entrance"] = {"sides": ap.get("entrance_sides"), "room": ap.get("entrance_room"), "room_type": ap.get("entrance_room_type")}
        fa, fr = furniture_of(m)
        if fa:
            out["furniture"] = furniture_facts(fa, fr)
    elif on_grid and meas is not None and meas.get("parse_errors"):
        out["failures"] = [f"FAIL parse: {e}" for e in meas["parse_errors"]]
        out["rules"] = {"parse": "fail"}
        out["valid"] = out["target"] = False
    if on_grid and not r["fit"] and not r["plan_problems"] and res is not None:
        ag = agreements(*_agreement_args(brief, plan, r, r["shape"]))
        if ag is not None:
            diff = [a for a in ag if a.get("role") != "adapt"]
            out["alternative"] = {"agreements": ag, "distinct": (all(a.get("distinct_below_0.85") for a in diff) if diff else None),
                                  "note": "the cell agreement with the existing designs (below 85 % counts as distinct); no criterion asks for it "
                                          "any more, it is printed for an alternative run"}
    comp_ = None
    for x in DF.ticked(files, "criteria"):
        out["lines"].append(_criterion_line(x, brief, r, res, on_grid, out["zones"], plan))
    if model and res is not None:
        out["app_checks"] = {k: res["rules"].get(k, {}).get("status") for k in ((r.get("ruleset") or {}).get("valid") or [])
                             if k in APP_CHECKS}
    for x in DF.ticked(files, "goals"):
        if comp_ is None:
            comp_ = comp if comp is not None else compute_measures(brief, plan, r)
        out["lines"].append(_goal_line(x, brief, r, comp_, on_grid))
    return out


def _zone_criterion(line: dict, x: dict, brief: dict, r: dict, st: str, why_st) -> dict:
    """`loggia-in-larger-apartments`: from the zone check of the plan as drawn (zones.judge), not from the checker."""
    zi = r.get("zones")
    if r["plan_problems"] or zi is None:
        line["why"] = "the plan is malformed: " + "; ".join(r["plan_problems"]) if r["plan_problems"] else "the plan's zones could not be read"
        return line
    zid = "loggia"
    t = next((y for y in Z.in_force(zi.get("list")) if y["id"] == zid), None)
    if t is None:
        line["why"] = f"the zone list in force ({zi.get('source')}) has no ticked line `{zid}`, so no tool knows what a loggia is here; judge yourself"
        return line
    n = int(str(brief.get("apartment_type"))[0])
    mine = [z for z in zi["judged"] if z["line"] == zid]
    from_n, at_least = loggia_numbers(x)
    if n < from_n:
        line.update(covered=True, verdict="met", how="tool", why=f"a {n}-room apartment; the line asks for a loggia only from {from_n} rooms")
    elif sum(z["verdict"] == "met" for z in mine) >= at_least:
        line.update(covered=True, verdict="met", how="tool",
                    why="; ".join(f"the {t['name'].lower()} '{z['char']}' meets its line of the zone list" for z in mine if z["verdict"] == "met"))
    elif any(z["verdict"] is None for z in mine):
        line["why"] = "; ".join(f"the {t['name'].lower()} '{z['char']}' needs your judgement: {z['why']}" for z in mine if z["verdict"] is None)
        return line
    elif any(z["verdict"] == "met" for z in mine):
        k = sum(z["verdict"] == "met" for z in mine)
        line.update(covered=True, verdict="not met", how="tool",
                    why=f"{k} {t['name'].lower()} zone(s) meet their line; the line asks for at least {at_least} in a {n}-room apartment")
    else:
        line.update(covered=True, verdict="not met", how="tool",
                    why=("; ".join(f"the {t['name'].lower()} '{z['char']}' does not meet its line: {z['why']}" for z in mine) if mine
                         else f"the plan has no zone of the type {t['name']!r} (a {n}-room apartment)"))
    if st == "judge":
        line.update(covered=False, checker_verdict=line["verdict"], verdict=None, how="judgement",
                    why=f"{why_st}; the tool judged its own numbers: {line['verdict']} ({line['why']})")
    line["tool"] = CHECKER if line["covered"] else None
    return line


def _zone_line(line: dict, x: dict, brief: dict, r: dict, plan, st: str, why_st) -> dict:
    """A zone requirement line (`ZONE_LINES`, H192): every zone of its type in the plan as drawn against what the line's
    sentence asks (`zones.requirement`), by the zone check's own part (`zones.judge_part`); "not applicable" when the plan
    has no zone of the type."""
    zname, part = ZONE_LINES[x["id"]]
    zi = r.get("zones")
    if r["plan_problems"] or zi is None or not isinstance(plan, dict):
        line["why"] = ("the plan is malformed: " + "; ".join(r["plan_problems"])) if r["plan_problems"] else "the plan's zones could not be read"
        return line
    if st == "judge":
        line["why"] = why_st
        return line
    want, why = Z.requirement(x.get("sentence") or "", part)
    if want is None:
        line["why"] = why
        return line
    got = Z.judge_part(brief, plan, zi.get("list"), zname, part, want)
    if not got:
        line.update(verdict="not applicable", how="none", why=f"the plan has no {zname.lower()}")
        return line
    vs = [g["verdict"] for g in got]
    words = "; ".join(f"{zname.lower()} '{g['char']}': {g['why']}" for g in got)
    if "not met" in vs:
        line.update(covered=True, verdict="not met", how="tool", why=words)
    elif None in vs:
        line["why"] = words + "; judge yourself"
        return line
    elif all(v == "not applicable" for v in vs):
        line.update(verdict="not applicable", how="none", why=words)
        return line
    else:
        line.update(covered=True, verdict="met", how="tool", why=words)
    line["tool"] = CHECKER
    return line


def _m2s(v) -> str:
    return f"{round(float(v), 2):g}"


def failure_words(rid: str, items: list, apt: str | None = None, letters: dict | None = None) -> list[str]:
    """The failures of R1, R2 or R3 in plain words, naming the room and the number (H192): "Bathroom 'c' 3.1 m² is below
    3.42 m²", "Hall 'd' is 0.85 m wide, below 1.1 m", "a Bathroom is missing (the table Room types in a 3-room apartment)";
    rooms by the plan's letters where `letters` ({checker's letter: plan's letter}, `run_letters`) match them."""
    out = []

    def nm(c):
        return (letters or {}).get(c, c)

    def num(a):
        return isinstance(a, (int, float)) and not isinstance(a, bool)
    for it in (items or [])[:CHECK_MAX_ITEMS]:
        if not isinstance(it, dict):
            continue
        t = RT.SHOWN.get(it.get("type"), it.get("type"))
        v, p = it.get("value"), it.get("param")
        if rid == "R2" and num(v) and num(p):
            out.append(f"{t} '{nm(it.get('room'))}' {_m2s(v)} m² is below {p:g} m²")
        elif rid == "R3" and num(v) and num(p):
            out.append(f"{t} '{nm(it.get('room'))}' is {_m2s(v * P.G)} m wide, below {round(p * P.G, 4):g} m")
        elif rid == "R1":
            k = it.get("kind")
            where = f" in a {apt[0]}-room apartment" if apt else ""
            if k == "missing":
                out.append(f"a {RT.SHOWN.get(it.get('missing'), it.get('missing'))} is missing (the table Room types{where})")
            elif k == "kitchens":
                out.append(f"{v} kitchens where the line asks for exactly {p}")
            elif k == "programme":
                out.append("rooms the table does not allow" + where + ": " + ", ".join(RT.SHOWN.get(e, e) for e in it.get("extra") or []))
            elif it.get("message"):
                out.append(str(it["message"]))
    return out


def plan_failures(rs: dict, res: dict, m: dict, letters: dict | None = None) -> list[str]:
    """The FAIL lines of the check (`designer.check.rule_messages`, one per failing item) in the plan's own terms (H198):
    the rooms by the plan's letters where `letters` ({checker's letter: plan's letter}, `run_letters`) match them, so the
    FAIL line and the criteria line name the same room; R2 and R3 in the words and units of the criteria line
    (`failure_words`: m² and metres, R3's width no longer in grid units); and where D1a fails, one line per room that
    is not furnished with what the room needs (`furniture_words`)."""
    from ..designer import check as CK
    apt = (m.get("apartment") or {}).get("type")
    titles = {(x.get("rule"), x.get("version")): x.get("title") for x in rs.get("rules") or []}

    def mapped(s):
        return _QUOTED.sub(lambda mo: f"'{(letters or {}).get(mo.group(1), mo.group(1))}'", s) if letters else s
    out = []
    for rid, x in (res.get("rules") or {}).items():
        if x.get("status") != "fail":
            continue
        one = {"rules": {rid: x}}
        if rid in ("R2", "R3") and x.get("items"):
            for it in (x.get("items") or [])[:CHECK_MAX_ITEMS]:
                words = failure_words(rid, [it], apt, letters)
                if words:
                    ver = f" v{it['version']}" if it.get("version") is not None else ""
                    out.append(f"FAIL {rid}{ver} ({titles.get((rid, it.get('version'))) or ''}) {words[0]}")
                else:
                    out += [mapped(s) for s in CK.rule_messages(rs, {"rules": {rid: dict(x, items=[it])}}, m)]
            continue
        out += [mapped(s) for s in CK.rule_messages(rs, one, m)]
        if rid == "D1a":
            out += [f"FAIL D1a {w}" for w in furniture_words(m, letters)]
    return out


def design_words(items: list, letters: dict | None = None) -> list[str]:
    """The failures of a design rule of H194 (HALLF, ENTH, SLEEPH, ENCL, JOG, HALLD) in plain words, the rooms by the
    plan's letters where `letters` ({checker's letter: plan's letter}) match them: "Children's room 'c' is reached only
    through the living room 'd'"."""
    out = []
    for it in (items or [])[:CHECK_MAX_ITEMS]:
        msg = str((it or {}).get("message") or "")
        msg = msg.split(" ", 1)[1] if msg[:1].isupper() and " " in msg and msg.split(" ", 1)[0] in DESIGN_RULES else msg
        out.append(_QUOTED.sub(lambda mo: f"'{(letters or {}).get(mo.group(1), mo.group(1))}'", msg))
    return out


def _zone_count_words(tbl: dict, brief: dict, r: dict) -> list[str] | None:
    """Where the plan's zones do not meet the table's count of their type for the brief's apartment type (the zone rows
    of programme-rooms, H192): [] when they do, None when the table asks nothing of the zones."""
    zc = RT.zone_counts(tbl)
    apt = str(brief.get("apartment_type") or "")
    if not zc or apt not in RT.APTS:
        return None
    have = Counter(t["name"].casefold() for t in ((r.get("zones") or {}).get("zones") or {}).values())
    out = []
    for name, by in zc.items():
        lo, hi = by[apt]
        n = have.get(name.casefold(), 0)
        if n < lo or (hi is not None and n > hi):
            ask = f"at least {lo}" if hi is None else (f"{lo}" if lo == hi else f"{lo} to {hi}")
            out.append(f"{n} {name.lower()} zone(s) where the table asks for {ask} in a {apt[0]}-room apartment")
    return out


def _programme_note(x: dict, brief: dict) -> str:
    """What the check makes of the brief's `programme` (H192): which wishes the run's table carries, which it does not,
    and which are left to the agent's judgement (`roomtypes.apply_wish`)."""
    wish = brief.get("programme")
    if not wish:
        return ""
    tbl = x.get("room_types")
    if tbl is None:
        return "a `programme` part is not read by the checker"
    prog = RT.programme(tbl)
    zc = {z["name"]: {a: z["counts"].get(a, (0, None)) for a in RT.APTS} for z in RT.zone_rows(tbl)}
    new, read, left = RT.apply_wish(prog, brief, zc)
    bits = []
    same = new["counts"] == prog["counts"] and new["allowed"] == prog["allowed"] and all(
        (new.get("zones") or {}).get(k, v) == v for k, v in zc.items())
    if read and same:
        bits.append("the table Room types carries the brief's wish (" + "; ".join(read) + ")")
    elif read:
        bits.append("the brief asks for what the table Room types does not say (" + "; ".join(read) + "), so the check holds the plan "
                    "to the table; judge the wish yourself")
    if left:
        bits.append("not read by the tools, judge yourself: " + "; ".join(left))
    return "; ".join(bits)


def _criterion_line(x, brief, r, res, on_grid, zones_block=None, plan=None, rd=None) -> dict:
    """One ticked criteria line of the check. `rd`: `DF.read_line(x)` when the caller has it already (H209: the judge of
    stored facts reads each line once for the whole archive); it depends on the line alone."""
    line = {"file": "criteria", "id": DF.label(x), "covered": False, "verdict": None, "how": "judgement", "why": None}
    rd = rd if rd is not None else DF.read_line(x)
    st, why_st = rd["status"], rd["why"]
    if st == "tool" and x.get("id") in _SIZE_LINES and r.get("model") and abs(panel_of(r.get("ruleset")) - PANEL_M) > 1e-12:
        if rd["changed"]:       # H187: the line's sizes are typed inside the walls; this rule set measures elsewhere
            rid = (r.get("ruleset") or {}).get("root") or (r.get("ruleset") or {}).get("ruleset")
            what = "the table Room types' numbers" if rd.get("table") else f"the line's numbers in bold ({', '.join(DF.numbers(x))})"
            st, why_st = "judge", (f"{what} differ from the master's and are read as the "
                                   f"floor inside the walls, but the rule set {rid} measures the rooms on the wall centre lines, so "
                                   "judge the line yourself with the tool's values below as a help")
    if not x["id"] or (x["file"], x["id"]) not in DF.TOOL_NUMBERS:
        line["why"] = why_st
        return line
    if x["id"] in CRITERIA_NO_TOOL:
        line["why"] = CRITERIA_NO_TOOL[x["id"]]
        return line
    crit = CRITERIA_RULES if r.get("model") else CRITERIA_RULES_BEFORE
    if x["id"] not in crit:
        line["why"] = f"the rule set {RULESET_BEFORE} has no rule for this line (it came with {RULESET}); judge it yourself"
        return line
    rules, needs, note = crit[x["id"]]
    missing = [p for p in needs if not _has(brief, p)]
    if missing:
        line.update(verdict="not applicable", how="none", why=f"the brief lacks {', '.join(missing)}")
        return line
    if not on_grid:
        line["why"] = (f"the line {GRID_LINE} is not ticked, so the plan need not lie on the grid; the tools read only the cell form "
                       "on the 0.625 m grid")
        return line
    if rules == ["ZONE"]:
        return _zone_criterion(line, x, brief, r, st, why_st)
    if rules == ["ZONEPART"]:
        return _zone_line(line, x, brief, r, plan, st, why_st)
    mode = (((r.get("shape") or {}).get("door_wall") or {}).get("method") or {}).get("mode")
    if x["id"] == "programme-rooms":
        note = _programme_note(x, brief)
    if x["id"] == "entrance-on-door-wall" and mode not in ("fixed", "default"):
        note = ""
    if r["fit"]:
        line["why"] = "the checker cannot read this brief: " + "; ".join(r["fit"])
        return line
    if rules == ["GRID"]:
        if r["plan_problems"]:
            line.update(covered=True, verdict="not met", how="tool", why="the plan is not in the cell form: " + "; ".join(r["plan_problems"]))
        else:
            line.update(covered=True, verdict="met", how="tool",
                        why=f"the plan is in the cell form on the brief's grid of {brief.get('grid_m')} m (every wall, door and entrance on grid lines by construction)")
    elif r["plan_problems"]:
        line["why"] = "the plan is malformed: " + "; ".join(r["plan_problems"])
        return line
    elif res is None:
        if rules == ["parse"]:
            unk = list(((r.get("zones") or {}).get("unknown") or {}).values())
            line.update(covered=True, verdict="not met", how="tool", why="the plan does not parse" + (": " + "; ".join(unk) if unk else ""))
        else:
            line["why"] = "the plan does not parse, so the checker could not judge this line"
            return line
    elif rules == ["OKDEF"]:
        ks = ((r["meas"].get("p2") or {}).get("apartment") or {}).get("kitchens") or {}
        bits = []
        for c, k in sorted(ks.items()):
            if k["kind"] == "open":
                bits.append(f"kitchen '{c}' opens onto '{k['opens_onto']}' over {k['opening_grids'] * B.G:g} m: an open kitchen")
            else:
                bits.append(f"kitchen '{c}' opens over {k['opening_grids'] * B.G:g} m" + (f" onto '{k['opens_onto']}'" if k.get("opens_onto") else "")
                            + ": a closed kitchen (its own window, the width of a kitchen)")
        line.update(covered=True, verdict="met", how="tool",
                    why=("the definition of an open kitchen (a longest straight opening toward the living room or studio of at least 2.5 m), "
                         "read, never failed: " + ("; ".join(bits) if bits else "the plan has no kitchen")))
    elif rules == ["MAXAREA"]:
        rooms = (r["meas"]["m"] or {}).get("rooms") or []
        over, unknown = [], []
        apt = ((r["meas"]["m"] or {}).get("apartment") or {}).get("type")
        for y in rooms:
            mx = max_area_of(y["type"], room_area_panel(r["meas"], y), max_areas({"criteria": [x]}), apt)
            if mx is None:
                unknown.append(y["char"])
            elif room_area_m2(y) > mx + 1e-9:
                over.append(f"{y['char']} {y['type']} {room_area_m2(y):g} m2 > {mx:g} m2")
        if unknown:
            line["why"] = f"no maximum for the room types of {', '.join(unknown)}"
            return line
        inside = any((y.get("plan2") or {}).get("clear_area_m2") is not None for y in rooms)
        line.update(covered=True, verdict="not met" if over else "met", how="tool",
                    why=("; ".join(over) if over else "every room at or below its maximum")
                    + (" (room areas inside the walls, the maxima less the wall allowance)" if inside else " (room areas from the plan's cells)"))
    else:
        st_ = [res["rules"].get(k, {}).get("status") for k in rules]
        if any(s is None or s == "not_computable" for s in st_):
            line["why"] = f"the checker could not compute {', '.join(k for k, s in zip(rules, st_) if s in (None, 'not_computable'))}"
            return line
        if rules[0] in DESIGN_RULES and all(s == "not_applicable" for s in st_):      # H196: BEDL, KOPEN
            line.update(verdict="not applicable", how="none", why=f"{', '.join(rules)}: not applicable: " + DESIGN_NA.get(rules[0], "the plan has no room it concerns"))
            return line
        if rules == ["parse"] and (zones_block or {}).get("zones"):
            note = ("the zones " + ", ".join(f"'{z['char']}' {z['type']}" for z in zones_block["zones"])
                    + " lie outside the rooms, as the zone list allows; each is judged against its line under ZONES")
        words = []
        if r.get("model") and rules[0] in ("R1", "R2", "R3") and any(s == "fail" for s in st_):
            apt = (((r["meas"] or {}).get("m") or {}).get("apartment") or {}).get("type")
            words = failure_words(rules[0], res["rules"][rules[0]].get("items") or [], apt, run_letters(r))
        elif r.get("model") and rules[0] == "D1a" and any(s == "fail" for s in st_):      # H198: what the rooms need
            words = furniture_words((r["meas"] or {}).get("m") or {}, run_letters(r))
        elif rules[0] in DESIGN_RULES and any(s == "fail" for s in st_):
            words = design_words(res["rules"][rules[0]].get("items") or [], run_letters(r))
        zwords = _zone_count_words(x["room_types"], brief, r) if x["id"] == "programme-rooms" and x.get("room_types") else None
        ok = all(s == "pass" for s in st_) and not zwords
        line.update(covered=True, verdict="met" if ok else "not met", how="tool",
                    why=f"{', '.join(rules)}: {', '.join(st_)}" + (f": {'; '.join(words)}" if words else "")
                    + (f"; zones: {'; '.join(zwords)}" if zwords else "") + (f" ({note})" if note else ""))
    if st == "judge":
        line.update(covered=False, checker_verdict=line["verdict"], verdict=None, how="judgement",
                    why=f"{why_st}; the tool judged its own numbers: {line['verdict']} ({line['why']})")
    elif x.get("room_types") is not None and line["why"]:
        tn = rd.get("note")
        if tn:
            line["why"] += f" ({tn})"
    line["tool"] = CHECKER if line["covered"] else None
    return line


def _goal_line(x, brief, r, comp, on_grid) -> dict:
    line = {"file": "goals", "id": DF.label(x), "covered": False, "verdict": None, "how": "judgement", "why": None, "value": None}
    st, why_st = DF.line_status(x)
    if not x["id"] or (x["file"], x["id"]) not in DF.TOOL_NUMBERS or x["id"] not in GOAL_MEASURES:
        line["why"] = why_st or "no tool reports this line"
        return line
    ids, needs = GOAL_MEASURES[x["id"]]
    missing = [p for p in needs if not _has(brief, p)]
    if missing:
        line.update(verdict="not applicable", how="none", why=f"the brief lacks {', '.join(missing)}")
        return line
    vals = {k: comp["values"][k] for k in ids if k in comp["values"]}
    if not vals:
        na = [k for k in ids if k in comp["not_applicable"]]
        if na and len(na) == len(ids):
            line.update(verdict="not applicable", how="none", why="; ".join(f"{k}: {comp['not_applicable'][k]}" for k in ids))
        else:
            line["why"] = "; ".join(f"{k}: {comp['not_computed'].get(k) or comp['not_applicable'].get(k)}" for k in ids)
        return line
    if st == "judge":
        hint = " (the measure daylight-depth gives every depth in steps of 0.625 m)" if x["id"] in ("little-dark-area", "daylit-hall") else ""
        line.update(why=why_st + hint, tool_value=vals)
        return line
    if comp["window_note"] and any(k in WINDOW_MEASURES for k in ids):
        line.update(why=comp["window_note"], tool_value=vals)
        return line
    line.update(covered=True, verdict="reported", how="tool", tool=MEASURER, value=vals,
                why="the value is reported; a goal has no pass or fail" + ("" if on_grid else f" (measured on the plan's cells although {GRID_LINE} is not ticked)"))
    return line


def check_text(c: dict) -> str:
    L = [f"CHECK {c['brief_id']} {c['variant']}  ({c['tool']}, rule set {c['ruleset']})"]
    if c.get("ruleset_base"):
        dr = c.get("design_rules") or []
        L.append(f"rule set {c['ruleset_base']}: the app checks {', '.join(APP_CHECKS)} always; the design rules of the ticked lines: "
                 + (", ".join(dr) if dr else "none"))
    nj = [f"{x['file']}:{x['id']}" for x in c.get("lines") or [] if not x.get("covered") and x.get("verdict") != "not applicable"]
    if nj:      # H192: the ticked lines no script judged for this plan, named in the head so a run's result carries them
        L.append(f"NOT JUDGED BY A SCRIPT ({len(nj)}): " + ", ".join(nj) + " (judge these yourself; `stc floorplan status` says why)")
    if not c.get("on_grid", True):
        L.append(f"THE LINE {GRID_LINE} IS NOT TICKED: the plan need not lie on the grid, and the checker reads only the cell form on the "
                 "0.625 m grid; judge every criterion yourself.")
    if c["brief_fit"]:
        L.append("THE CHECKER CANNOT READ THIS BRIEF: " + "; ".join(c["brief_fit"]))
        L.append("Judge every line yourself.")
    if c["plan_problems"]:
        L.append("THE PLAN IS MALFORMED: " + "; ".join(c["plan_problems"]))
    lt = c.get("letters") or {}         # H198: the rooms by the plan's own letters, as in the FAIL and criteria lines

    def nm(ch):
        return lt.get(ch, ch)
    if c["rooms"]:
        L.append("rooms: " + ", ".join(f"{nm(x['char'])} {x['type']} {x['area_m2']:g} m2" for x in c["rooms"]))
        e = c["entrance"]
        L.append(f"entrance: {e['sides']} into room '{nm(e['room'])}' ({e['room_type']})")
    L += c["failures"]
    if c["furniture"]:
        f = c["furniture"]
        L.append(f"furniture: apartment score {f['score']}, every room complete: {f['every_room_complete']}"
                 + (" (the furniture program's own verdict)" if f.get("verdict") == "furnisher" else ""))
        for ch, x in f["rooms"].items():
            L.append(f"  {nm(ch)}: score {x['score']}, complete {x['complete']}" + (f", missing {x['missing_steps']}" if x.get("missing_steps") else "")
                     + ("".join(f", the {o['a']} and the {o['b']} overlap by {o['m2']:g} m2" for o in x.get("overlaps") or []))
                     + (f", fallback: {x['fallback_words']}" if x.get("fallback_words") else "")
                     + (f", does without: {x['missing_optional_words']}" if x.get("missing_optional_words") else ""))
        for s in c.get("furniture_notes") or []:
            L.append(f"  note: {s}")
    if c["valid"] is not None:
        L.append(f"VALID DESIGN: {'YES' if c['valid'] else 'NO'}")
        L.append(f"TARGET (valid, every furnished room complete, apartment score >= 90): {'PASS' if c['target'] else 'FAIL'}")
    if c.get("alternative"):
        a = c["alternative"]
        L.append("EXISTING DESIGNS (cell agreement, below 0.85 counts as distinct; for information, no criterion asks for it): "
                 + "; ".join(f"{x['with']} ({x['role']}) {x['agreement']}" for x in a["agreements"])
                 + ("" if a["distinct"] is None else f"; distinct from every design to differ from: {'YES' if a['distinct'] else 'NO'}"))
    L += Z.check_lines(c.get("zones"))
    cov = [x for x in c["lines"] if x["covered"]]
    na = [x for x in c["lines"] if x["verdict"] == "not applicable"]
    unc = [x for x in c["lines"] if not x["covered"] and x["verdict"] != "not applicable"]
    L.append(f"TICKED LINES COVERED BY THE TOOLS ({len(cov)}):")
    for x in cov:
        val = f" = {json.dumps(x['value'], ensure_ascii=False)[:160]}" if x.get("value") is not None else ""
        L.append(f"  {x['file']}:{x['id']}: {x['verdict']} ({x['why']}){val}")
    L.append(f"TICKED LINES NOT APPLICABLE ({len(na)}):")
    L += [f"  {x['file']}:{x['id']}: {x['why']}" for x in na]
    L.append(f"TICKED LINES THE TOOLS COULD NOT CHECK, judge them yourself ({len(unc)}):")
    for x in unc:
        val = f" [tool value: {json.dumps(x['tool_value'], ensure_ascii=False)[:160]}]" if x.get("tool_value") is not None else ""
        L.append(f"  {x['file']}:{x['id']}: {x['why']}{val}")
    if c["brief_notes"]:
        L.append("Notes on reading the brief: " + "; ".join(c["brief_notes"]))
    return "\n".join(L)


# ------------------------------------------------------------------------------------------------------ picture ---

def picture(brief: dict, plan: dict, path, *, run: dict | None = None, title: str | None = None, zones: dict | None = None) -> str:
    """The plan as a PNG: the vendored renderer (rooms, doors, windows, furniture) where the plan parses and the brief
    fits, else a plain drawing of the grid and the doors. Extra zones are drawn as outside (blank), named in the title."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    r = run if run is not None else run_measure(brief, plan, zones)
    title = title or f"{brief.get('id')} {plan.get('variant') if isinstance(plan, dict) else ''}"
    if r["meas"] is not None and not r["meas"]["parse_errors"]:
        from ..designer import check as CK
        fa = furniture_of(r["meas"]["m"] or {})[0] or {}
        lines = [title, f"furniture score {fa.get('score')}"]
        zj = (r.get("zones") or {}).get("judged") or []
        if zj:
            lines.append("zones (blank here): " + ", ".join(f"{z['char']} {z['type']} {z['area_m2']:g} m2" for z in zj))
        res = CK.write_preview(r["shape"], r["meas"], path, lines)
        if res == str(path) and path.is_file():
            return str(path)
    return _plain_picture(brief, plan, path, title)


def _plain_picture(brief: dict, plan: dict, path: Path, title: str) -> str:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    grid = plan.get("grid") if isinstance(plan, dict) else None
    W, H, cells = B.cells_of(brief)
    legend = (plan.get("legend") if isinstance(plan, dict) else None) or {}
    pal = ["#e6d3a3", "#a3c4e6", "#c9e6a3", "#e6a3b5", "#d0a3e6", "#a3e6dc", "#e6c2a3", "#b5b5b5", "#f0e68c", "#9fd5b0"]
    col = {ch: pal[k % len(pal)] for k, ch in enumerate(sorted(legend))}
    fig, ax = plt.subplots(figsize=(max(4, W * 0.35 + 1.5), max(3, H * 0.35 + 1.5)))
    for r_, row in enumerate(grid or []):
        for x, ch in enumerate(row if isinstance(row, str) else ""):
            y = len(grid) - 1 - r_
            if ch == "#":
                continue
            ax.add_patch(plt.Rectangle((x, y), 1, 1, facecolor=col.get(ch, "#ff0000"), edgecolor="white", lw=0.3))
    for (i, j) in cells:
        ax.add_patch(plt.Rectangle((i, j), 1, 1, fill=False, edgecolor="#999999", lw=0.2))
    for d in (plan.get("doors") if isinstance(plan, dict) else None) or []:
        at = d.get("at") if isinstance(d, dict) else None
        if isinstance(at, list) and len(at) == 2:
            ax.plot([at[0]], [at[1]], marker="s", ms=5, color="#2ca02c" if d.get("from") == "entrance" else "black")
    hs = [plt.Rectangle((0, 0), 1, 1, color=col[ch], label=f"{ch} {legend[ch]}") for ch in sorted(legend)]
    if hs:
        ax.legend(handles=hs, fontsize=6, loc="upper left", bbox_to_anchor=(1.0, 1.0))
    ax.set_xlim(-0.5, W + 0.5)
    ax.set_ylim(-0.5, H + 0.5)
    ax.set_aspect("equal")
    ax.set_title(title + " (plain drawing: the plan could not be measured)", fontsize=8)
    fig.savefig(str(path), dpi=110, bbox_inches="tight")
    plt.close(fig)
    return str(path)


# -------------------------------------------------------------------------------------------- compare reports ---

AGREE = {("met", "met"), ("not met", "not met"), ("not applicable", "not applicable"), ("reported", "reported")}


def compare_reports(design: dict | None, review: dict | None, files: dict | None = None) -> dict:
    """Per ticked line of the project's criteria and goals (keyed by its id, or `line-<n>` for a line without one): the
    designer's status, the reviewer's verdict and whether they agree; lines missing from either report are listed
    (protocol section 6, last point), and so are report items for lines the files do not tick (a removed or unticked
    line), which never break the comparison. `judged_by_agents`: the ticked lines no tool can judge as written."""
    files = files if files is not None else DF.load(DF.master_dir())

    def items(rep):
        return {(x.get("file"), str(x.get("id"))): x for x in (rep or {}).get("items") or [] if isinstance(x, dict)}
    di, ri = items(design), items(review)
    rows, diff = [], []
    for f in ("criteria", "goals"):
        for x in DF.ticked(files, f):
            k = (f, DF.label(x))
            d, r = di.get(k), ri.get(k)
            ds, rs = (d or {}).get("status"), (r or {}).get("verdict")
            same = (ds, rs) in AGREE
            row = {"file": f, "id": k[1], "design": ds, "design_how": (d or {}).get("how"), "review": rs, "review_how": (r or {}).get("how"),
                   "agree": same}
            rows.append(row)
            if not same:
                diff.append(row)
    ticked_s = {(f, DF.label(x)) for f in ("criteria", "goals", "strategies") for x in DF.ticked(files, f)}
    return {"format": "floorplan-designer-compare@1", "design_outcome": (design or {}).get("outcome"), "review_verdict": (review or {}).get("verdict"),
            "n_lines": len(rows), "n_differ": len(diff), "differ": diff, "lines": rows,
            "missing_in_design": [f"{f}:{i}" for f, i in sorted(ticked_s) if (f, i) not in di],
            "missing_in_review": [f"{f}:{i}" for f, i in sorted(ticked_s) if f != "strategies" and (f, i) not in ri],
            "not_ticked_in_design": [f"{f}:{i}" for f, i in sorted(di, key=str) if (f, i) not in ticked_s],
            "not_ticked_in_review": [f"{f}:{i}" for f, i in sorted(ri, key=str) if (f, i) not in ticked_s],
            "judged_by_agents": [f"{x['file']}:{x['id']}" for x in DF.to_judge(files) if x["file"] != "measures"],
            "design_report_present": design is not None, "review_report_present": review is not None}


# ---------------------------------------------------------------------------- the archive against a brief (H209) ---
# The fast re-check of the archive (IN42, item 12 of docs/design-skill/for-the-app.md) lives in `compliance`; these are
# the names the app calls (it reaches the archive's checks only through this module).

def archive_compliance(files: dict | None = None, zones: dict | None = None, home=None, hashes=None, **kw) -> dict:
    """Every interior of the archive (and of the staged folders `stage`) judged under the project's files from the stored
    facts: `compliance.archive_compliance`."""
    from . import compliance as CO
    return CO.archive_compliance(files, zones, home, hashes, **kw)


def facts_of(brief: dict, plan: dict, files: dict | None = None, zones: dict | None = None, **kw) -> dict:
    """What the rules and the criteria lines read of one placed plan, measured once: `compliance.facts_of`."""
    from . import compliance as CO
    return CO.facts_of(brief, plan, files, zones, **kw)


def judge(facts: dict, files: dict | None = None) -> dict:
    """The verdict of stored facts under the project's files, without measuring again: `compliance.judge`."""
    from . import compliance as CO
    return CO.judge(facts, files)


def shape_answer(brief_or_record: dict, files: dict | None = None, home=None, **kw) -> dict:
    """The one answer per apartment shape (has, none_yet, none_yet_hard, cannot): `compliance.shape_answer`."""
    from . import compliance as CO
    return CO.shape_answer(brief_or_record, files, home, **kw)


def variant_id(brief_or_record: dict) -> str | None:
    """The shape variant's id (outline, side kinds, entrance wall, type; equal under the mirrors and the half turn, as the archive places drawings), the id the
    unfit list and the compliance counts use: `compliance.variant_id`."""
    from . import compliance as CO
    return CO.variant_id(brief_or_record)
