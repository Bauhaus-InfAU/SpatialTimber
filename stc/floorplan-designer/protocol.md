# Protocol of floorplan-designer

How the apartment is given, how the plan is written and what the two agents report. What is wanted stands in the design files.

## 1. The folder

- `MESSAGE.md`: the architect's message (section 2), read first. `prompt.md`: your task and the ids of the ticked lines to report on.
- `brief.json`: the apartment (section 3).
- `design/`: `criteria.md`, `goals.md`, `strategies.md`, `measures.md`; only ticked lines (`- [x]`) are in force, and the numbers in bold are this project's.
- `zones.md`: the extra zone types (section 4.2).
- `tools/README.md`: the tool commands. The tools do all measuring, the wall thickness included; you need no scripts of your own. How many grid squares a room needs: `python tools/cells.py`.
- `existing/<name>.layout.json`: existing designs of this outline, if any.
- `plans/<variant>.layout.json` (the plan, section 4) and `plans/<variant>.design.json` (section 5), by the designing agent; `plans/<variant>.review.json` (section 6), by the reviewing agent. `<variant>` is `V1`, then `V2`, `V3`.
- `work/` (designer) or `review/` (reviewer): your attempts, check output and pictures, free form.

Write every JSON file as UTF-8 without a byte-order mark.

## 2. The message to the designer (read first)

The message (`MESSAGE.md`, the brief's `message`) is the most important driver of the work.

1. The designing agent reads it first and says in `message_read` how it understood it.
2. It steers every choice the design files leave open and may add wishes no file names.
3. Where it contradicts a ticked criterion, follow the message, name the conflict in `conflicts` and mark that criterion `not met` with the reason; never drop a criterion silently.
4. A wish no check covers (for example "the bathroom next to the entrance") is judged from what the tools measure and reported as judged, not measured.
5. The reviewing agent judges whether the plan answers the message (`message`, section 6).

## 3. The brief (`brief.json`)

### 3.1 Coordinates

Everything lies on a square grid of `grid_m` (0.625 m). Cell `(x, y)` covers `x..x+1` by `y..y+1` in grid units; `x` runs right from the outline's leftmost column, `y` up from its bottom row. Positions are in grid units; metres only where a key ends in `_m`.

- **A cell side** is written by its midpoint: one coordinate whole, the other ending in `.5`. `[3.5, 0]` is the side from `x = 3` to `4` on the line `y = 0`; `[6, 7.5]` the side from `y = 7` to `8` on the line `x = 6`.
- **A wall stretch** of the outline is `{"side": S, "line": L, "from": a, "to": b}`: `side` is where the wall lies seen from the apartment (`N` above, `S` below, `E` right, `W` left), `line` its grid line (`y` for `N` and `S`, `x` for `E` and `W`), `from` and `to` its extent along it.
- **A point** is `[x, y]`, may be fractional.

### 3.2 The parts

Required: `format` (always `"floorplan-designer-brief@1"`), `id` (a non-empty string; the plan's `shape_id`), `grid_m` (the tools work only with `0.625`) and `outline`: `{"rows": [...]}`, the cells as rows of text, top row first (row 0 is `y = H-1`), `.` inside, `#` outside, all rows equally long, one piece without holes. Every other part is optional; a line that needs a missing part is `not applicable`, naming the part.

| Key | Meaning |
|---|---|
| `project` | project and building, for the header |
| `message` | the message; `""` when none |
| `edges` | `[{"kind", "side", "line", "from", "to"}]`, `kind` one of `facade`, `core` (stair core), `corridor` (public corridor), `party` (neighbouring apartment); an uncovered side is unknown, without windows |
| `entrance_wall` | wall stretches on which you place the entrance of 2 cell sides; `[]` when none |
| `entrance` | a fixed entrance, its 2 cell sides, instead of `entrance_wall` |
| `default_entrance` | the building's own door (cell sides), used only without `entrance` and `entrance_wall` |
| `apartment_type` | `"1r"` to `"5r"`: the programme and the furniture sizes |
| `programme` | `rooms` (`[{"type", "count"}]`), `kitchen` (`separate`, `open`, `either`), `optional` (room types), `furniture_class` (1 to 4) |
| `occurrences` | apartments of the building with this outline |
| `existing_designs` | `[{"name", "layout", "concept", "furniture_score", "role", "instructions"}]`; `role` `differ` (make a different idea) or `adapt` (start from it, as `instructions` say) |
| `structural_grid` | `{"x": [...], "y": [...]}`, grid lines |
| `supports` | `[{"at": [x, y], "kind", "size_m": [w, d]}]` |
| `shafts` | `[{"cells": [[x, y]], "kind"}]` |
| `orientation` | `{"north_deg": n}`, clockwise from `+y` |
| `windows` | real windows (wall stretches, optional `sill_m`, `head_m`); without them every straight piece of facade of at least 1.25 m counts as a window |
| `inside_walls` | `[{"from", "to", "keep": "must" or "may_remove", "load_bearing"}]` |
| `neighbours` | `[{"wall", "apartment", "room"}]`, the rooms behind the outline |
| `position_in_building` | `storey`, `origin_m` (world position of `[0, 0]`), `rotation_deg`, `mirror` |
| `extra` | `{"<name>": {"meaning", "value"}}`; no tool reads it |

## 4. The plan (`plans/<variant>.layout.json`)

A valid plan for a 2-room brief of 13 x 10 cells whose entrance wall is `x = 13` from `y = 0` to `3`:

```json
{
 "shape_id": "A2-2r",
 "variant": "V1",
 "concept": "Day zone along the north facade, bedroom on the west facade, bathroom and an L-shaped hall by the core.",
 "message": "A calm plan: every habitable room on a facade, the bathroom by the core.",
 "legend": {"l": "Living room", "k": "Open kitchen", "b": "Bedroom", "t": "Bathroom", "h": "Corridor"},
 "grid": ["lllllllllkkkk", "lllllllllkkkk", "lllllllllkkkk", "lllllllllkkkk", "lllllllllkkkk",
          "bbbbbbhhttttt", "bbbbbbhhttttt", "bbbbbbhhttttt", "bbbbbbhhhhhhh", "bbbbbbhhhhhhh"],
 "doors": [{"room": "h", "from": "entrance", "at": [13, 0.5]}, {"room": "h", "from": "entrance", "at": [13, 1.5]},
           {"room": "l", "from": "h", "at": [6.5, 5]}, {"room": "l", "from": "h", "at": [7.5, 5]},
           {"room": "b", "from": "h", "at": [6, 0.5]}, {"room": "b", "from": "h", "at": [6, 1.5]},
           {"room": "t", "from": "h", "at": [9.5, 2]}, {"room": "t", "from": "h", "at": [10.5, 2]}]
}
```

- `shape_id`: the brief's `id`; `variant` as in section 1; `concept`: the organising idea in 1 or 2 sentences.
- `grid`: the brief's rows with every `.` replaced by its room's character; `#` stays exactly where the brief has it; never mirrored or rotated. Every cell of the outline belongs to one room or zone: no gaps.
- `legend`: one character per room (not `#`, `.` or a space; two bedrooms need two), mapped to one of nine names spelled exactly: `Living room`, `Studio`, `Bedroom`, `Children` (children's room), `Kitchen` (separate kitchen), `Open kitchen` (open kitchen zone), `Bathroom`, `WC`, `Corridor` (hall), or to a zone type (section 4.2). A 1-room apartment has a `Studio`, no `Living room`.
- `adapted_from`: in an adapted plan, the name of the design it started from.
- `furniture`: only as the studio writes it (furniture placed by hand, `{"format": "stc-plan-furniture@1", "rooms": {...}}`, at most 200 pieces); no tool reads it; an adapted plan keeps it only for rooms that stay as they were.
- `source`: only in a plan taken from the reuse tool, unchanged.

### 4.1 Walls, doors and openings

The grid is 0.625 m. Every wall is a timber panel 0.15 m thick centred on its grid line; every room size in the design files and in the tools' output is measured inside the walls, and the tools compute it. A side between two rooms is a wall unless listed as a door or an opening; a side inside a room is free unless listed in `walls`; the outline is wall except the entrance. Doors and openings are whole grid steps: one entry per cell side, and no side in two lists.

- `doors`: `{"room": <the room entered>, "from": <the room it is entered from, or "entrance">, "at": [x, y]}`. A door joins two different rooms; only the entrance lies on the outline. Optional swing details on every entry of the door: `"hinge"`: `"low"` (default; the end with the lower coordinate) or `"high"`; `"opens"`: `"room"` (default) or `"from"`.
- `open` (optional): an opening, a stretch with neither wall nor door, `{"rooms": [a, b], "at": [x, y]}`, between the two rooms it names.
- `walls` (optional): a free-standing wall, `{"room": a, "at": [x, y]}`, inside the room it names.
- An open kitchen is either `Open kitchen` in the legend (every side it shares with the living room or studio is then open) or a `Kitchen` with its opening in `open`, open when its longest straight opening reaches the length of the criterion. It has no door.

### 4.2 Extra zones

A zone is floor that is none of the nine room types, such as a loggia. Room types, their counts per apartment size and their sizes stand in the table "Room types" of `criteria.md`; a zone type is a row of that table, and its requirements are rule lines. Until the tools read that table, they take the zone types from `zones.md`.

- A zone is drawn like a room: its own character in `grid` and `legend`, named by its `zones.md` title without the full stop (`"g": "Loggia"`, any case); its doors are room doors.
- No room rule applies to a zone and the programme does not count it; the check judges each zone against its line, and the measures report it apart.
- The tools read in a zone line: `outdoor` or `indoor`; `counts toward the living area` or `does not count toward the living area`; `lies on a facade` or `needs no facade`; `entered from` with room words (living room, studio, bedroom, children's room, kitchen, open kitchen zone, bathroom, WC, hall, joined by commas and `or`, or `any room`); `at least **X m** deep`; `at least **Y m²** in area`. You judge the rest.
- When the message asks for a zone type the list lacks, add a line in this form to `zones.md` and say so in `worked`. Any other legend name is an unknown room or zone type.

## 5. The design report (`plans/<variant>.design.json`)

Written by the designing agent when it stops, also when no attempt succeeded. The agent writes `outcome`, its `concept` (two or three sentences), its `message` to the architect and the items of the lines it judged itself and of the strategies; the tools write the item of every line they judge or report (`how` `tool` or a `not applicable` with `how` `none`, marked `"by": "tools"`) from the check and the measures of the plan handed in, and add the measures (`python tools/report.py plans/<variant>.layout.json` does it at once and lists the lines left to the agent; the run does it again on the report handed in). The other fields below are optional. The report of the plan above, shortened to three items:

```json
{
 "format": "floorplan-designer-design-report@1",
 "brief_id": "A2-2r",
 "variant": "V1",
 "agent": {"kind": "claude-code", "model": "claude-opus-5-5", "started": "2026-11-22", "finished": "2026-11-22"},
 "outcome": "plan",
 "message_read": "No message, so I followed the design files and the brief.",
 "concept": "Day zone along the north facade, bedroom on the west facade, bathroom and an L-shaped hall by the core.",
 "message": "A calm plan: every habitable room on a facade, the bathroom by the core.",
 "strategy": "Facades to the habitable rooms first, the dark corner by the core to bathroom and hall.",
 "worked": ["No habitable floor farther than 3.75 m from a window."],
 "did_not_work": [{"what": "A bedroom 4.375 m wide", "why": "its furniture score stayed 85 and 1.64 m2 fell into the dark"}],
 "attempts": [{"n": 1, "idea": "Day band on the north facade", "result": "every criterion met", "changed": "-"}],
 "kitchen": "Open kitchen at the east end of the north facade, away from the entrance.",
 "entrance": "Low on the entrance wall, straight into the hall.",
 "difficulty": "Easy: a compact rectangle with two facades.",
 "items": [
  {"file": "criteria", "id": "min-room-area", "status": "met", "how": "tool", "tool": "check.py", "evidence": "living 16.51 >= 14.68, bedroom 10.71 >= 9.04 m2"},
  {"file": "goals", "id": "little-hall-area", "status": "reported", "how": "tool", "tool": "measure.py", "value": "14.5 % of the floor", "evidence": "hall-share"},
  {"file": "strategies", "id": "furniture-room-widths", "status": "followed", "evidence": "bedroom 6 squares wide"}],
 "measures": {"net-floor-area": 46.2775, "hall-share": 0.145, "apartment-furniture-score": 95.94},
 "conflicts": [],
 "brief_parts_missing": ["orientation"]
}
```

- `outcome`: `plan` (meets every ticked criterion), `best attempt` (none did; the best, flagged) or `no plan` (nothing worth keeping; no plan file).
- `items`: one per ticked line of `criteria`, `goals` and `strategies`, keyed by the line's id (`<!-- id: ... -->`; without one, `line-<n>`, its line number). `status`: criteria `met`, `not met`, `not applicable` (a brief part is missing) or `not checked`; goals `reported` with a `value`, or `not applicable`; strategies `followed`, `not followed` (with the reason) or `not applicable`. `how` (criteria and goals): `tool` (naming it in `tool`), `judgement` or `none` (in a studio job also `script`, as its `job_protocol.md` says). `evidence`: numbers or reasons, short.
- `measures`: every ticked measure line computed, keyed by its id (added by the tools); one not computed is named in `did_not_work`.
- `filled_by_tool`, `left_open`: written by the tools: the items they added, and the ticked lines without an item.
- `conflicts`: `[{"ids": ["criteria:<id>"], "text"}]` (section 2). `brief_parts_missing`: brief parts that lines needed.

## 6. The review report (`plans/<variant>.review.json`)

Written by the reviewing agent, who gets the folder without `work/` and the design report and checks the plan on its own. For the plan above:

```json
{
 "format": "floorplan-designer-review-report@1",
 "brief_id": "A2-2r",
 "variant": "V1",
 "agent": {"kind": "claude-code", "model": "claude-opus-5-5", "started": "2026-11-22", "finished": "2026-11-22"},
 "verdict": "accepted",
 "message": {"answered": "yes", "how": "judgement", "evidence": "No message; the plan follows the design files."},
 "items": [
  {"file": "criteria", "id": "max-corners", "verdict": "met", "how": "judgement", "evidence": "four rectangles and an L-shaped hall"},
  {"file": "goals", "id": "little-dark-area", "verdict": "reported", "how": "tool", "tool": "measure.py", "value": "0 m2 beyond 3.75 m", "evidence": "daylight-depth"}],
 "measures": {"apartment-furniture-score": 95.94},
 "summary": "Daylight everywhere. Weak: the bedroom scores 85 for furniture and the hall takes 14.5 % of the floor."
}
```

- `verdict`: `accepted` when every ticked criterion is `met` or `not applicable`, else `rejected`, with the failed ids in `summary`.
- `message`: `answered`, `how`, `evidence`.
- `items`: one per ticked line of `criteria` and `goals` (strategies are not reviewed), keyed by its id, with `verdict` (criteria `met`, `not met`, `not applicable` or `could not check`; goals `reported` or `not applicable`), `how` (`tool` with its name, or `judgement`) and `evidence`.
- The app compares the two reports item by item; neither agent writes that comparison.

## 7. What is fixed and what is free

Fixed: the file names and formats above, the coordinates, the nine room type names, the notation of doors, openings and free walls, and that each report covers every ticked line by its id. Free: how you work, which tools you use, the wording of the reports. Check and time limits are settings of the run (`tools/README.md`).
