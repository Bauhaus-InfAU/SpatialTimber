# Toolbox of floorplan-designer (for agents and engineers)

The tools that exist on 2026-10-16 and what each can check or compute, with their limits; then, for every line of the four design files, which tool fits or that judgement is needed; then the commands a design agent needs (built under H033, those still open marked); last, the tool internals and the selection rules that left the design files after the architect's review (DP19 to DP21, handover H034). Taken from the inventory (`inventory.md`, the italic lines) and the code at branch `phase2`. The four design files name no tool (DP16); the agent decides per ticked line how to check it and says so in its report (`protocol.md`, sections 5 and 6). Commands run with the repo's Python (`.venv/Scripts/python.exe -m stc ...`, or `stc ...` where installed).

## 1. The tools

### 1.1 The plan checker

What it is: the designer's in-folder checker, `src/stc/designer/check.py` (entry point copied into a run folder as `scripts/check.py` from `plugin/shared/check.py`).

- `stc designer prepare --brief <B> --record <C> --kind V1|alternatives --out <run folder>` writes a run folder for one outline of a registered brief in the archive (shape record, rule set, checker, prompt); no designer is started.
- `stc designer check --run <run folder> brief <C>` (or `python scripts/check.py brief <C>` inside the folder) prints the brief as text: the outline as a board with the edge kinds (F facade, c core, r corridor, p party, d entrance wall), the facade runs, the entrance-wall runs with the positions where the 2 entrance sides may start, the programme and every rule number.
- `stc designer check --run <run folder> check <layout.json> [--final]` checks one plan: it prints the rooms with their areas, the entrance and the room it opens into, one `FAIL` line per failed rule with the room, door or cells concerned and the value against its limit, the furniture result per room (score, complete, missing pieces), `VALID DESIGN: YES|NO`, the `TARGET` line (every furnished room complete and an apartment score of at least 90), and in an alternatives run the agreement with every existing plan against 85 % and `ALTERNATIVE ACCEPTED`. It writes a picture `designs/<C>/_preview_<variant>.png` (rooms, doors, windows, furniture where it was placed) and logs the check in `designs/<C>/checks.jsonl` and `archive_spool/spool.jsonl`; `--final` saves `<variant>.result.json`.

Its parts: the drawing is parsed by the vendored checker (`parse`, E12 `check.py`, read-only under `sources/`); measured in memory by the archive's geometry measures (`stc.evals.measures.geom`, `topology`); judged by the rule set `archive/rulesets/base-2026-10-13.json` with the gate overlay (`stc.evals.rules`), plus the requirement that a new drawing has an entrance; furnished by the furniture program (1.2) through the vendored `furnish_layout`; compared with existing plans by `stc.evals.rankings.distinct`; drawn by the vendored `render_svg` and `svg_to_png`.

Rules it judges, by the name its `FAIL` lines use: `parse`, `S1`, `S2`, `R1`, `R2`, `R3`, `R4'`, `R6`, `DOOR` (version 1 point doors and version 2 doors of 2 cell sides), `R7`, `R8`, `R10`, `R11`, `R12` (with "no entrance entry"), `R13`, `F60`, and the gate `D1a`.

Limits:

- **Only outlines that are archive shape records.** The checker of `stc designer` needs `shapes/<C>.shape.json` in the archive's format `sh1`: `cells`, `W`, `H`, `type`, `outline_key`, every boundary side with a flag (`facade`, `core`, `corridor`, `party`), `app_door` (required: the checker reads its sides), and `door_wall` (optional). For a brief of the floorplan-designer (`brief.json`) the record is built in memory by `src/stc/floorplan/brief.py` (`shape_of`; cells from the rows, side flags from `edges`, `door_wall` from `entrance_wall` or the fixed `entrance` or `default_entrance`, `app_door` from `entrance`, else `default_entrance`, else a placeholder on the entrance wall, `type` from `apartment_type`, the outline key from `extra.source` or traced on the grid), so the run folder's tools read any such brief. They refuse it, with the reasons, and every line is then judgement, when the grid is not 0.625 m, the outline is in more than one piece or encloses a hole, `apartment_type` is not `1r` to `5r`, or the brief gives no `entrance`, `entrance_wall` or `default_entrance`; outline sides that no edge covers stay unknown (no window), and without any edges there is no facade (rules on windows, furniture windows and daylight are then not meaningful).
- **Fixed numbers.** It judges by the numbers of the rule set, not by the bold numbers of the project's design files: changing a number in `criteria.md` changes nothing in the checker. Where a project's number differs, the agent compares the measured value with the file's number itself.
- **Grid and room types.** Cells of 0.625 m; the 9 room type names of `protocol.md` section 4; apartment types `1r` to `5r`. The extra zones of `zones.md` (a loggia, `protocol.md` section 4.2) are taken out of the apartment the checker sees, the wall to an outdoor zone counting as facade (section 6). A plan in the polygon form (`protocol.md` section 4.1) is not read at all: every line is then judgement.
- **Budget and time.** At most 5 new drawings per variant (a 6th is refused, exit code 3; re-checking a drawing is free); 30 s per check (past it the drawing is logged as rejected, exit code 4). A picture costs a check.
- **Only the parts of today's brief.** Orientation, structural grid, supports, shafts, given windows, inside walls and neighbours are not read.
- **No quality measures.** Dark area, zoning, door depth, window directions, wet rooms and hall daylight are not computed or printed; neither are corners, widths and outside wall per room unless a rule fails.
- **Never run the vendored scripts in place**: they resolve paths relative to their own file and would write into `sources/` (read-only).

### 1.2 The furniture program

What it is: the SpatialTimber furnishing engine, repository `Bauhaus-InfAU/SpatialTimber-Furnisher` at the commit pinned in `deps.lock.json` (dist `furnisher-for-rhino/engine-cli/dist/furnisher-cli.cjs`, Node.js). It is called only through the plan checker (1.1) and the archive's measure family `furn` (`stc.evals.measures.furn`); there is no command of its own for one plan.

What it tests: per room the standard furniture set of section 4.1 (bed and wardrobe; sofa group and dining table; kitchen counter; bathtub, toilet and basin; toilet and basin), in that order, each in the space the earlier ones leave, with sizes by the furniture class of the apartment type (`1r` 1 to `4r` 4, `5r` 4); keeps a square of 0.9 m (0.8 m in wet rooms) free at every door point in every room within 0.4 m of it; no wardrobe on a wall with a window; scores each room 0 to 100 by the number of possible positions per piece and the apartment by the area-weighted mean; a room is complete when every piece fits.

What it leaves out: the hall (never furnished); a bed in a studio (furnished as a living room); a shower (the bathtub is always tried); the working space in front of a kitchen counter (only 0.7 m free depth); which side a door swings to (both sides kept free); the quality of the arrangement (the score counts positions); window size and position beyond one point per window of at least 1.25 m. A later piece whose free zone always overlaps an earlier piece is placed anyway and the room can count as complete. Results differ slightly between mirror images (11 of 201 apartments, up to 3.95 points).

Limits: rooms must be one piece without holes or pinch points, or it does not run; cells of 0.625 m; the 9 room types; it needs the edge kinds for the windows and the doors as drawn.

### 1.3 The measure code

What it is: the archive's measure families in `src/stc/evals/measures/`: `geom` (areas, width profile, corners, bounding-box ratio, outside wall per room, direction and straight pieces, windows of the window model, shared walls between rooms, door entries and the door tree, the entrance and its room), `topology` (one piece, holes, pinch points, corners), `qual` (hall share, zoning paths, door depth, window directions, daylight distances per cell and dark area at every depth from 0 to 10 m, wet rooms with outside wall, hall daylight, cell labels for agreement), `furn` (furniture per room and apartment), `shape` (outline measures: area, narrow cells of the outline, area fit to a brief's target). Room roles and rule numbers come from the vendored E10 `rules.py`.

How it is reached today:

- through the plan checker (1.1): `geom`, `topology` and `furn`, in memory, for the plan being checked; only failures and areas are printed;
- `stc eval run <placement id> [--ruleset R] [--depth D ...] [--json]`: every stored measure of a plan that is already in the archive (rule results, furniture per room, hall share, zoning, door depth, window directions, dark area at the given depths, wet rooms, hall daylight); not for a new plan;
- `stc archive query`: plans of the archive filtered by measure, rule result and status;
- from Python only: `geom.measure(doc, shape, sym)`, `qual.measure(doc, shape, sym, g)`, `furn.furnisher_input` and `furn.call`; an agent could call them from a small script with the repo's Python, but no archive command wraps them for a new plan; in a run folder `python tools/measure.py` does for a plan in the cell form (section 3, command 3).

Limits: cells of 0.625 m; the 9 room types (extra zones are measured apart, section 6); needs the archive shape record (edge kinds, entrance wall or app door); window directions are relative to the drawing (no north).

### 1.4 Choosing, ranking and the run outcome

- `stc designer finalize --run <run folder>`: the verdict per outline and variant of one run: the accepted attempt (saved as final, else the highest furniture score, then the latest), or the best failed attempt by the ranking `exception-v4` (exclusions, fewest failed rules, smallest total shortfall, complete furniture, score, latest).
- `stc library show --brief <B> [--ruleset R]`: the plans of a brief's outlines that pass, in the library order (choice key `interior-choice-v5`: score, own outline first, simple shapes, tie-breaks, agreement below 85 %), up to 3 per outline.
- `stc rules show <rule set>` and `stc rules diff <a> <b>`: the rule sets with every rule, version and number.

Limits: archive and run-folder data only; SpatialTimber's rule sets and rankings.

### 1.5 Building measures

`stc compose run` composes a whole building from a registered brief and a recipe and writes its building measures (vendored `metrics.py`): wall stacking per storey and kind of wall, support points served, building averages of the plan measures. `stc criteria list` lists the interior and building criteria with their directions. Limits: a whole registered building only, not one apartment; SpatialTimber's briefs.

### 1.6 The brief from the archive

`src/stc/designer/board.py` (`brief_text`, reached through `check.py brief`) prints the brief of an archive shape record; `src/stc/archive/importer/doorwall.py` computes the entrance wall from the circulation of a building; `stc brief new` and `stc brief shapes` derive the shapes, entrance walls and shape links of a new building from the subdivision app's output. Limits: SpatialTimber buildings and the 0.625 m grid.

### 1.7 Grid squares of a room

`python tools/cells.py` in a run folder (`stc floorplan cells`): how many grid squares a room needs. With a room type (`"Living room"`, the apartment type from `brief.json` or `--type 4r`) it prints the minimum area and width in force and the smallest rectangles of whole squares that meet them walled on every side; with `--area 12 [--width 2.35]` the smallest rectangles of that floor; with `5x8` the floor and clear width of that rectangle and the room types it meets. It uses the check's own rules and numbers (the effective rule set of the design files, the wall panel of 0.15 m), so it never disagrees with `check.py`; free, writes nothing, `--json` for the same as JSON. A zone type of `zones.md` is measured on the grid squares, as the zone check does.

## 2. Which tool fits each line

Per line of the master copy, by its hidden id. "Checker (R2)" means the plan checker judges it and its `FAIL` lines use that name; "judgement" means no tool computes it for a new plan today, so the agent decides by looking at the plan and counting or measuring itself. "`check.py`" and "`measure.py`" mean the run folder's tools (`python tools/check.py <plan.json>` and `python tools/measure.py <plan.json>`, `README.md`): `check.py` wraps the checker and sorts every ticked line of `criteria.md` and `goals.md` into covered by a tool (a verdict for a criterion, a reported value for a goal, which has no pass or fail), not applicable, and judge yourself; `measure.py` computes the ticked lines of `measures.md` from `geom`, `qual`, the furniture program and exact counts on the plan's cells. "Needs" names the brief part without which the line is `not applicable`. Every tool reads only the cell form on the 0.625 m grid: for a plan in the polygon form (line `layout-on-grid` unticked) every line below is judgement.

The tools follow whatever the four files say: they read the ticked lines and their ids, and map each id they know to a computation with the numbers of the master copy. Three kinds of line go back to the agent as "judge yourself", each with its reason: a line a tool does not know (a line added by hand under a new id), a line whose bold numbers differ from the numbers the tools use (the tools do not read numbers from the text; the tool's own value is given as a help), and a line without an id (keyed `line-<n>` by its line number). A removed line is not read. Where the brief gives windows, the window lines (`daylight-depth`, `window-directions`, `north-only-rooms` and the goals that report them) are also judge yourself, because the tools use the window model of section 4.2; the tool's value is given as a help.

### Criteria

| Id | Tool | Needs | Note |
|---|---|---|---|
| `complete-layout` | checker (`parse`) | outline | |
| `layout-on-grid` | `check.py` (cell form check) | | met when the plan is in the cell form on the brief's grid (every wall, door and entrance on grid lines by construction); a plan in the polygon form is not read: judgement |
| `programme-rooms` | checker (`R1`) | apartment type | a `programme` part is not read: judgement |
| `min-room-area` | checker (`R2`) | | areas also printed per room |
| `min-room-width` | checker (`R3`) | | |
| `max-room-area` (unticked) | `check.py` when ticked | | room areas from the plan's cells against the maxima of the line (there is no checker rule); a room type without a maximum: judgement |
| `max-hall-width` (unticked) | judgement | | no tool checks a hall's width against a maximum; `measure.py` prints the clear width and the rectangle of every room (`room-width`) |
| `room-one-piece` | checker (`S1`) | | |
| `no-hole-or-pinch` | checker (`S2`) | | |
| `max-corners` | checker (`R4'`) | | |
| `max-elongation` | checker (`R6`) | | |
| `window-habitable` | checker (`R7`) | edges | |
| `open-kitchen-contact` | checker (`R10`) | | |
| `reach-through-circulation` | checker (`R8`) | entrance wall or entrance | |
| `entrance-into-hub` | checker (`R8`, `R11`) | entrance wall or entrance | |
| `entrance-on-door-wall` | checker (`R12`) | entrance wall | a fixed `entrance` is not read: judgement |
| `interior-door-form` | checker (`DOOR` version 2) | | |
| `one-door-per-room` | checker (`R13`) | | |
| `legacy-point-door` | checker (`DOOR` version 1) | | archive plans only; a new plan with 2-cell doors is not judged by it |
| `furniture-min-score` | checker (`F60`, furniture program) | apartment type, edges | |
| `furniture-quality-threshold` | checker (`TARGET` line, `D1a`) | apartment type, edges | |
| `loggia-in-larger-apartments` (unticked) | `check.py` (the zone check, section 6) | apartment type | met for an apartment of fewer than 4 rooms, else when a zone of the line `loggia` of `zones.md` meets its line |

The checker of an alternatives run still prints the agreement with the existing plans and `ALTERNATIVE ACCEPTED`; no criterion asks for it any more (section 4.5).

### Goals

| Id | Tool | Needs | Note |
|---|---|---|---|
| `little-dark-area` | `check.py` (reports `daylight-depth`) | edges | the depth of the line and its sensitivity depths; window model only |
| `little-hall-area` | `check.py` (reports `hall-share`) | | hall area over apartment area |

These six ids are no lines of the master since 2026-11-22: `high-furniture-score`, `simple-room-shapes`, `private-sleeping-rooms`, `windows-several-directions`, `wet-rooms-window` and `daylit-hall`. The tools still know them and judge them when a project's own `goals.md` holds them (existing projects keep their copy):

| Id | Tool | Needs | Note |
|---|---|---|---|
| `high-furniture-score` | `check.py` (reports `apartment-furniture-score`) | apartment type | |
| `simple-room-shapes` | `check.py` (reports `room-corners`) | | rooms over 4 corners and the largest number of corners |
| `private-sleeping-rooms` | `check.py` (reports `zoning-paths`, `walk-through-rooms`, `door-depth`) | entrance wall or entrance | merges the former `sleeping-off-day-zone` and `private-bedrooms` |
| `windows-several-directions` | `check.py` (reports `window-directions`) | edges | directions relative to the drawing; with `orientation` also as compass names |
| `wet-rooms-window` | `check.py` (reports `wet-rooms-outside-wall`) | edges | |
| `daylit-hall` | `check.py` (reports `hall-daylight`) | edges | |

### Strategies

Strategies are not checked; the agent follows them by judgement. Two have tool support: `look-at-picture` (the checker's picture, which costs a check) and `know-when-to-stop` (the checker's budget line and `CHECK LIMIT REACHED`).

### Measures

| Id | Tool | Note |
|---|---|---|
| `apartment-type-drawn` | `measure.py` | the number of living rooms, studios, bedrooms and children's rooms, as `<n>r`, against the briefed type |
| `net-floor-area`, `room-area` | `measure.py` | areas from the plan's cells: per room with its type, and the sum for the apartment |
| `room-width` | `measure.py` (from `geom`: `bbox_w_grids`, `bbox_h_grids`, `min_width_grids`) | per room the rectangle in m and the clear width in m (the largest whole number of cells k such that every cell lies in a k x k square inside the room); always printed |
| `room-roles` | `measure.py` | rooms, number, area and share of the apartment for the day zone (living room, studio, kitchen, open kitchen zone), sleeping rooms, wet rooms and circulation; and the habitable rooms |
| `room-count` | `measure.py` | rooms by type and in total |
| `wet-room-count` | `measure.py` | bathrooms and WCs |
| `kitchen-kind` | `measure.py` | per kitchen: separate kitchen or open kitchen zone, its area, and the room an open kitchen zone opens onto (the measure code's door tree, else the living room or studio sharing the longest run of at least 2 cell sides with it) |
| `sleeping-places` | `measure.py` | 2 per bedroom and 1 per children's room, with the two counts |
| `room-outside-wall` | `measure.py` (from `geom`: `facade_grids`, `facade_grids_by_dir`) | needs edges; per room and for the apartment, in m, in total and by side of the drawing (N = up); with `orientation` also the compass names of the sides |
| `door-tree` | `measure.py` | needs the entrance wall or the entrance; the entrance room and its type, the entrance sides, the room each room is entered from (an open kitchen zone from the room it opens onto), rooms without a door, with several doors and unreached; the fallback for the entrance room in section 4.4 |
| `apartment-furniture-score` | `measure.py` (furniture program) | needs apartment type; the apartment score, whether every room is complete, the room scores and the rooms where a piece fits nowhere; scoring in section 4.1 |
| `daylight-depth` | `measure.py` (from `qual`) | needs edges; at the line's depth (3.75 m) the dark area, dark share and number of rooms with dark area, also at the sensitivity depths, at every depth from 0 to 10 m in steps of 0.625 m, and each habitable room's greatest distance; an open kitchen zone counts with its room; windows by the model of section 4.2 (judge yourself where the brief gives windows) |
| `hall-share` | `measure.py` (from `qual`) | hall area and its share of the apartment |
| `zoning-paths` | `measure.py` (from the door tree) | needs the entrance wall or the entrance; the sleeping rooms whose path from the entrance leads through a day-zone room or another sleeping room, or that are unreached, with every path; not applicable without a bedroom or children's room |
| `walk-through-rooms` | `measure.py` (from `qual`: `n_through_habitable`, `rooms_entered_through_habitable`) | needs the entrance wall or the entrance |
| `door-depth` | `measure.py` (from `qual`: `privacy`) | needs the entrance wall or the entrance; the door depth of every room, the shallowest sleeping room, the living room's depth and whether every sleeping room is deeper; not applicable without a sleeping room |
| `window-directions` | `measure.py` (from `qual`: `xvent_kind`, `xvent_directions`) | needs edges; the directions, their number and the kind, relative to the drawing (N = up), with `orientation` also as compass names; window model only |
| `wet-rooms-outside-wall` | `measure.py` (from `qual`) | needs edges; the number of bathrooms and WCs, how many have outside wall, the share and whether all have |
| `hall-daylight` | `measure.py` (from `qual`) | needs edges; at the line's depth (3.75 m) the hall area beyond it and whether every hall owns outside wall, and the area beyond at every depth |
| `room-elongation` | `measure.py` (from `geom`: `aspect`) | habitable rooms only; the ratio per room and the largest |
| `room-corners` | `measure.py` (from `geom`: `corners`) | corners per room, the number of rooms over 4 and the largest; the checker itself prints corners only above 8 |
| `sleeping-beside-day-zone` | `measure.py` | the bedrooms and children's rooms that share at least one cell side with a living room, studio, kitchen or open kitchen zone, counted on the plan's cells (exact) |
| `north-only-rooms` | `measure.py` | needs `orientation` and edges; habitable rooms (including a separate kitchen) whose windows all face within 45 degrees of north, by the window model of section 4.2 (`qual` `xvent_windows`); also whether a living room or studio is among them and which rooms have no window |
| `interior-wall-length` | `measure.py` | the cell sides of 0.625 m shared by two rooms, without those between an open kitchen zone and the room it opens onto, over the net floor area (m per m2); door openings count as wall, walls on the outline do not |

Every measure above is taken without the extra zones of a plan; `measure.py` reports the zones apart under `zones` (section 6).

## 3. Commands a design agent needs (H033)

Commands 1 to 7 and 10 exist now for a plan in the cell form, as the run folder's tools (`python tools/board.py`, `check.py`, `measure.py`, `picture.py`) and as `stc floorplan board|check|measure|picture|compare` (`src/stc/floorplan/`); open are 8 (partly) and 9. Where a command is missing, the agent uses the tools above where they fit and judgement elsewhere.

1. **Brief to run folder.** Done (`brief.py` `shape_of`, H033): a `brief.json` (`protocol.md` section 3) is mapped in memory onto the archive shape record (cells from the rows, side flags from `edges`, `door_wall` from `entrance_wall`, `app_door` from `default_entrance` or `entrance`, `type`, the outline key), so the checker works on any outline, not only on records of a registered brief; a brief the archive's tools cannot read (grid other than 0.625 m, more than one piece, a hole, no apartment type 1r to 5r, no entrance) is said so plainly and every line is then judgement (section 1.1).
2. **Brief board.** Done (`tools/board.py`, `stc floorplan board [--png]`): the text board of a `brief.json`, as `check.py brief` does for an archive record, with the checker's numbers and the further parts of the brief (programme, north and compass names of the sides, structural grid, supports, shafts, given windows, inside walls, neighbours, existing designs, the message to the designer); no check of those parts (command 8).
3. **Measure one plan.** Done for the cell form (`tools/measure.py`, H035): every ticked line of `measures.md` keyed by its id, with no attempt budget and no write to the archive spool; a plan in the polygon form is not read (command 9). Print every measure of one plan as JSON keyed by the measures file's ids (areas, width profile, corners, ratio, outside wall, windows, shared walls, door tree, furniture per room, dark area at any depth, zoning, door depth, window directions, wet rooms, hall daylight), without using the attempt budget and without writing to the archive spool.
4. **Check against the project's numbers.** Done (`tools/check.py`, `stc floorplan check`): the checker on one plan and, per ticked line of `criteria.md` and `goals.md` keyed by its id, a verdict (met, not met, not applicable) for a criterion or the reported value for a goal; a line is taken as checked only when its bold numbers equal the numbers the tools use (`designfiles.TOOL_NUMBERS`), otherwise, like a line without a tool, an unknown line or a line without an id, it is listed as "judge yourself" with the reason and the tool's value as a help. The fixed rule set `base-2026-10-13` still judges the rules, not the project's numbers.
5. **Picture.** Done (`tools/picture.py`, `stc floorplan picture`): the plan with rooms, doors, windows and furniture where it fits, without a check and free; a plan that does not parse or a brief the tools cannot read gets a plain drawing of the grid.
6. **Compare with existing designs.** Done: the cell agreement of the plan with each design in `existing_designs` that has a layout, printed by `check.py` as the `alternative` block (also outside an alternatives run; a design with role `adapt` is left out of the distinct verdict) and by `measure.py` as the internal `cell-agreement`.
7. **Compare the two reports.** Done (`stc floorplan compare <design report> <review report>`): per ticked line of `criteria.md` and `goals.md` the designer's status and the reviewer's verdict, the lines where they differ, lines missing from either report and report items for lines the files do not tick.
8. **New brief parts.** Partly: the board prints them and the compass names of the sides follow from `orientation`, and `north-only-rooms` is computed; no tool checks the parts themselves. Open: walls on the structural grid and supports served for one storey; wet rooms next to a shaft; inside walls kept; given windows used instead of the window model in furnishing and daylight; window directions and sun by north in the criteria; rooms next to the neighbours' rooms.
9. **Plans without the grid.** Read a plan in the polygon form (`protocol.md` section 4.1): turn it into the cell form when all its walls lie on a grid, otherwise measure it directly (areas, clear widths, corners, rectangles, outside wall, distances to windows, the door tree), so that criteria and measures need no judgement for such plans.
10. **The new quality measures.** Done for the cell form (`tools/measure.py`, H035): `walk-through-rooms`, `sleeping-beside-day-zone`, `interior-wall-length` from `geom`, `qual` and exact counts on the plan's cells, and `north-only-rooms` from the brief's `orientation`.

## 4. Moved out of the design files (H034)

These lines stood in the design files until the architect's review (DP19 to DP21, handover H034). They describe what the tools do inside, how plans are compared and chosen after designing, or the building as a whole; they are neither measures of an apartment's quality nor guidelines for a good layout. They are kept here by their former hidden id, word for word, so the tools' behaviour stays documented; a design or review report does not cover them, and their ids are not reused.

### 4.1 The furniture test (inside the furniture program, section 1.2)

- `furniture-set`: What goes into each room. Where the brief gives the apartment type: a bedroom gets a double bed, then a wardrobe; a children's room a single bed, then a wardrobe; a living room and a studio a sofa group, then a dining table; a separate kitchen and an open kitchen zone a kitchen counter; a bathroom a bathtub, a toilet and a basin; a WC a toilet and a basin; the hall nothing. The pieces are placed in this order, each in the space the earlier ones leave, and their sizes grow with the apartment type. The studio is furnished as a living room, so a **1**-room apartment is never tried with a bed, and a **5**-room apartment gets the furniture of a **4**-room one. Open question: the bathroom is always tried with a bathtub of 1.7 m and never with the shower that exists for small apartments, and no 1-room plan is ever tried with a bed; intended?
- `furniture-sizes`: Furniture sizes and free zones. Double bed **2.0 m x 2.1 m** with a free zone **3.0 m** deep (**0.9 m** at the foot), its head on a wall of at least **3.7 m** (**0.85 m** free on both sides) or, as a fallback, in a corner with walls of **2.9 m** and **3.0 m**; single bed **1.0 m x 2.1 m** with **0.9 m** free beside it and at the foot; wardrobe **0.6 m** deep with **0.6 m** free in front, **2.7 m** long in a bedroom (**1.8 m** or **0.9 m** as fallbacks) and **1.8 m** in a children's room (**0.9 m** as fallback). Sofa group from **1.4 m x 0.8 m** (1 room) over **2.1 m x 1.8 m** (2 rooms) and **3.1 m x 1.8 m** (3 rooms) to an L group of **2.1 m x 3.1 m** (4 and 5 rooms), with **0.5 m** to **1.0 m** free in front; dining table with chairs **1.4 m x 0.8 m** (1 and 2 rooms), **1.4 m x 1.6 m** (3 rooms) or **1.4 m x 1.9 m** (4 and 5 rooms), free-standing in a free zone of **2.4 m x 1.4 m** up to **2.3 m x 2.7 m**. Kitchen counter **0.6 m** deep, starting in a room corner: **2.4 m** straight (1 room), an L of **2.4 m + 1.8 m** or **3.6 m** straight (2 and 3 rooms), an L of **3.0 m + 2.4 m** or **4.8 m** straight (4 and 5 rooms), each arm with **0.7 m** of free depth and not across a door; bathtub **1.7 m x 0.75 m**, toilet **0.4 m x 0.6 m** and basin **0.5 m x 0.44 m**, each in a free zone about **0.9 m** wide (about **1.2 m** deep at toilet and basin). Open question: the working space of 1.2 m in front of a kitchen counter, the reason for the minimum width of an open kitchen zone, is not tried anywhere; add it here or as a requirement?
- `furniture-doors-windows`: Door swings and windows in furnishing. Every door counts as one point (a 1.25 m opening as its middle) and keeps a square of **0.9 m** (**0.8 m** in bathrooms and WCs) free of furniture inside every room whose outline passes within **0.4 m** of that point, so on both sides of an interior door; a kitchen counter never runs across a door. Where the brief gives the edge kinds of the outline, a wardrobe is never placed on a wall with a window; windows play no other part in furnishing. Open question: a real door swings into one room only, and the opening of 1.25 m is treated as one door of 0.9 m at its middle; keep this cautious reading?
- `room-furniture-score`: The furniture score of a room. Each piece earns **0** when it fits nowhere, **0.75** when it fits in exactly 1 position and **1.0** in 2 or more, times **0.85** when only a fallback size or placement fits; the room score is the weighted sum times 100, with the bed at **60 %** and the wardrobe at **40 %** in a bedroom, the bed at **70 %** and the wardrobe at **30 %** in a children's room, and equal shares elsewhere. So the score measures how freely the furniture can be placed, not how good the arrangement is. A room is complete when every piece fits somewhere and furnishing reports no error. Open question: when every position of a later piece puts its free zone over an earlier piece, such a position is used anyway and the room can still count as complete; should it count as incomplete? Open question: is "furnishable with some choice" the intended meaning of the score, given that a room scoring 100 can still be awkward?

### 4.2 The window model (inside `geom`, `qual` and the furniture program)

- `windows-model`: Windows (model). Where the brief gives the edge kinds of the outline and no window positions, a room has one window on every straight piece of its own outside wall at least **1.25 m** long, and nowhere else; window size and height are not modelled. For furnishing each such window is one point in the middle of its piece; for daylight the whole piece counts; for bathrooms, WCs and halls any outside wall counts.

### 4.3 Shared walls between rooms (inside `geom`; used by the checker's `R8` and `R10`)

- `shared-walls`: Shared walls between rooms. For every pair of rooms, the longest straight stretch of wall they share, in cells of 0.625 m; a stretch shorter than **1.25 m** counts as no contact, both for access and for the contact of an open kitchen zone. Open question: the contact of 1.25 m is an own choice of the code, not yet confirmed.

### 4.4 The entrance wall and the entrance room (the brief and `geom`)

- `entrance-wall`: The entrance wall. The part of the apartment outline shared with public circulation: the stair-core lobby or a public corridor, not stair, lift or service rooms; a side of the outline counts only when the cell beyond it lies fully inside the circulation. Given per outline with its straight runs and the positions where an entrance of 2 cell sides (**1.25 m**) may start. It needs the circulation of the building; in SpatialTimber it comes from the building's plan. Open question: another project must give the entrance wall with the outline; whether a project without one may fall back to a default entrance is not decided.
- `door-tree` (part): The entrance room is the room that owns both cells behind a valid entrance drawn by the designer, otherwise the room owning most cells behind the building's default entrance.

### 4.5 Comparing plans (the checker of an alternatives run, `stc.evals.rankings.distinct`)

- `alternative-distinct` (former criterion): An alternative plan differs from every existing plan of the same outline. Where the brief gives existing plans of the outline, a second or third plan counts only when fewer than **85 %** of the apartment's cells carry the same room type as in each existing plan (taking the mirror image of the outline that agrees most), and when it, too, holds the full standard furniture set in every room except the hall with a furniture score of at least **90**. Moving only the entrance or the doors does not make a different plan.
- `cell-agreement`: Cell agreement between two plans. Where the brief gives existing plans of the outline, the share (0 to 1) of the apartment's cells that carry the same room type in both plans, taking the mirror image of the outline that gives the highest share.

The agreement with the existing designs is printed as the check's `alternative` block (`check.py`: per existing design that has a layout, the agreement and whether it is below 85 %, for information; no criterion asks for it) and, in `measure.py`, as the internal `cell-agreement`.

### 4.6 Choosing among plans and attempts (`stc library show`, `stc designer finalize`, `stc compose`)

Selection is done later and elsewhere (DP20); these rules describe what today's tools do.

- `plan-choice-order` (former goal): Choosing among the plans of one outline. Among the plans that meet every requirement and reach a furniture score of at least **90**, the choice takes, in this order: the highest furniture score; a plan drawn for exactly this outline before one re-checked from another outline; plans with no room above **6** corners and at most **1** room with 6; fewer rooms above **4** corners; then the design round, the design label and the mirror image as tie-breaks, skipping a plan whose cells agree in **85 %** or more with a plan already taken. Up to **3** plans per outline are kept as first, second and third choice, and in a released SpatialTimber building the released plans come first and do not change. Where the brief gives existing plans of the outline, they take part in this choice. Open question: this is an order of preference over finished plans and could stand in a group of its own ("choice") or in the working rules of the designer instead of the goals.
- `best-failed-attempt` (former goal): The best failed attempt when no plan reaches the threshold. When none of the **5** attempts for an outline's first plan reaches a furniture score of **90** with every requirement met, the best failed attempt is used and flagged. A drawing with a room in two pieces, a room with a hole or a pinch point, or a living room, studio, bedroom, children's room or separate kitchen with less than **1.25 m** of outside wall is never chosen. Among the rest: the fewest failed requirements; then the smallest total shortfall (how far each failed requirement is missed, as a share of its limit, other failures counting 1); then a complete furniture set first; then the higher furniture score; then the latest attempt. Applies to first plans only; a failed alternative is simply missing. Open question: the three exclusions above are requirements for a fallback plan and could stand as criteria of their own; the whole line could also stand in a group of its own ("choice") or in the working rules of the designer.
- `frozen-failed-rankings` (former goal): Older rankings of failed attempts stay frozen. Three earlier rankings of failed attempts stay fixed for the released SpatialTimber buildings: one that put "entrance not into a kitchen" first and excluded nothing, one that counted an incomplete furniture set as one more failed requirement, and one that excluded broken rooms and rooms without a window but did not count the two door requirements (2-cell doors, one door per room). Open question: this could stand in a group of its own ("choice") or in the working rules of the designer instead of the goals.
- `accepted-attempt-choice` (former goal): Which accepted attempt becomes the plan. When several attempts for one plan are accepted, the one the designer saved as final is used, otherwise the accepted one with the highest furniture score, then the latest. Open question: this could stand in a group of its own ("choice") or in the working rules of the designer instead of the goals.
- `weighted-combinations` (former goal): Weighted combinations of goals. A choice may combine several goals with weights, each scaled from worst (0) to best (1) over the options compared. The two combinations that exist are examples of the format, not decisions: the furniture score with the dark share at **1 to 1**, and the apartment mix with the wall stacking at **2 to 1**.
- `requirement-shortfall`: Shortfall of a failed requirement. How far a failed requirement is missed, as a share of its limit: area (minimum minus area, over the minimum), width (narrow cells over all cells of the room), outside wall (**1.25 m** minus the outside wall, over 1.25 m), open kitchen contact (**2.5 m** minus the contact, over 2.5 m), corners (corners minus **8**, over 8), elongation (ratio minus **2.5**, over 2.5); every other failure counts 1. Used only to rank failed attempts.

### 4.7 Narrow parts of the outline (the `shape` family)

- `outline-narrow-parts`: Narrow parts of the outline. The cells of the apartment outline that lie in no square of **3 by 3** cells inside it; an outline with an arm only **0.625 m** wide cannot hold any room. A property of the given outline, not of the plan; in SpatialTimber one such outline was excluded.

### 4.8 The building (`stc compose run`, section 1.5)

- `building-level-goals` (former goal): Building-level goals that depend on the plans. Where the brief gives the whole building (its storeys and support points), it is better when more of each storey's wall length stands on a wall of the storey below, when more support points of the existing building have a wall ending on them (interior walls counted), and when the building averages are better: a higher furniture score, less dark area, more apartments whose sleeping rooms are off the day zone, more apartments with windows in two directions, more bathrooms and WCs with a window, fewer dark halls, deeper bedrooms. Today these choose between buildings, not between the plans of one apartment.
- `wall-stacking`: Wall stacking (building). Where the brief gives the storeys of the building, the share of a storey's wall length, counted in pieces of **0.625 m**, that stands directly on a wall of the storey below, for all walls, for walls other than facade and core, and per kind of wall (facade, core, corridor, party, interior). A geometric stand-in for continuous load paths before any structural analysis.
- `supports-served`: Support points served (building). Where the brief gives the support points and the storeys of the building, a support point of the existing building is served when, on some storey, a wall between apartments, at a core or at the access corridor ends on it, or it stands at a building corner (within **0.156 m**); a second count admits interior walls too. An unserved support is awkward when the nearest apartment wall along the facade is closer than **3.125 m** on every storey. In SpatialTimber the new storeys of the *Aufstockung* (vertical extension) rest on these supports.

## 5. Similar interiors from the archive (H041)

What it is: the similarity search of decision AP15, `src/stc/floorplan/similar.py`, as the run folder's tool `python tools/similar.py` and as `stc floorplan similar --run <run folder>` or `--brief <brief.json>`. It finds the archive's drawn apartments most like the brief's outline and places each on that outline, so a design agent can pick and place one (an exact fit) or pick one and adapt it. It reads the archive and never writes into it.

- **Candidates.** Every drawing of the archive (and its rebuildable cache) placed on a shape of the brief's apartment type (`--types 2r,3r` names others, `--neighbour-types` adds the types one room smaller and larger), from any brief and from the experiments, whose drawing parses, that carries no false-positive verdict and that passes a rule set (`--judge`): `either` (default: its release rule set or `base-2026-10-13`), `base`, `release`, or `all` (failed drawings too, with their failed rules). A drawing and its version with moved doors (AR24) count as one design: the version that passes `base-2026-10-13` is offered (its doors are of 2 cell sides), else the one that passes its release rule set. Of the placements of one design the most similar is offered; on a tie, the one drawn for the brief's own archive shape first.
- **How outlines are compared.** As areas in metres, so an outline off the grid works too (the polygon form of `protocol.md` section 3.5, `outline.polygon_m`, or rows on another grid). Each candidate outline is tried in the 8 rotations and mirror images; in each, it is moved to where it overlaps the brief's outline most, then where most of the edge kinds agree, then where the centres lie closest. An outline turned off the axes is first turned along its longest facade (else its longest edge); the results are given back in the brief's frame.
- **The score (0 to 100), in plain parts.** Overlap, weight 40: the share of both outlines covered by the other (twice the common area over the sum of both areas), with the share of the brief's outline covered and the share of the drawing inside. Area, weight 15: one minus the area difference over the larger area. Size, weight 15: the mean of the width ratio and the depth ratio of the two bounding boxes. Edge kinds, weight 20: of the brief's outline with a known kind, the share where the drawing's outline lies on it with the same kind (facade; core or corridor; party wall), per kind. Entrance, weight 10: 1 when the drawing's entrance lies on the brief's entrance wall (or fixed entrance), falling to 0 at 5 m away. A part the brief cannot give (no edges, no entrance) is left out and the other weights are scaled up.
- **What each candidate brings.** The score with its parts as points and in words; the transform (for example "mirrored left to right") and the shift in metres; the fit: what sticks out of the outline and the gaps it leaves, in m2, each piece with its extent and where it lies (for example "at the NE corner") and the rooms concerned; the drawing's own measures (furniture score and completeness, area, rooms, hall share, zoning, walk-through rooms, bedroom door depth, cross-ventilation, dark area beyond 3.75 m, wet rooms with a facade, hall daylight, rooms with more than 4 corners); its verdicts under `base-2026-10-13` and its release rule set; its provenance (placement, drawing, the original of moved doors, shape, brief records, release slots, first drawn when and by whom); one line on what to adapt, or "Fits as it is".
- **The plan.** In the cell form (on the 0.625 m grid) `<work>/similar/<rank>.layout.json` is a whole plan in the format of `protocol.md` section 4 that `check.py` reads: cells that stick out are dropped, gap cells are given to the neighbouring rooms (breadth first), doors on dropped cells are left out, and where the drawing has no entrance of its own (it was measured with its shape's default door) the entrance is taken from that door, widened to 2 cell sides along the entrance wall when it is only 1. Doors drawn before the 2-cell door protocol (single points) and doors the archive inferred are kept as they are and named in the adapt line. In the polygon form the plan is written as room polygons (`protocol.md` section 4.1) cut to the outline, and the gaps stay empty. A picture per candidate (`<rank>.png`) shows the drawing over the outline: rooms in colour, red where it sticks out, blue hatching where it leaves a gap, the brief's edge kinds as coloured lines, the entrance wall green, the drawing's entrance as a dot. `similar.json` holds everything.
- **The index.** The facts the search needs (verdicts, entrance, measures, provenance of every placement) are read once into `<STC_HOME>/cache/similar/` (rebuildable, outside git, AR25). After the archive changed, the next query builds it again (about a minute; a build stopped by the tool's time limit goes on where it stopped at the next call; `stc floorplan similar --build-index` builds it ahead). A query then takes a second or two.
- **Limits.** Only the outline, its edge kinds, the entrance wall and the apartment type are compared; programme, orientation, windows, structural grid, supports, shafts and neighbours are not. The rotations are quarter turns and mirror images only. The measures shown are the archive's, measured on the drawing's own shape; once placed on another outline they hold only as far as the fit is exact, so check the plan with `check.py` and `measure.py`. A plan in the polygon form cannot be checked by the tools (section 1.1).

## 6. Extra zones (H050, DP24)

What it is: the list of extra zone types `zones.md` (`floorplan-designer/zones.md`; in a run folder its copy; for an apartment folder of a studio job the job's own `zones.md` where there is one, else the master copy; `--zones <file>` names another) and `src/stc/floorplan/zones.py`, used by `check.py`, `measure.py`, `picture.py` and `board.py` (which prints the zone types in force). A plan names a zone type in its legend (`protocol.md` section 4.2).

- **The treatment for the plan checker.** The zone cells are taken out of the apartment the checker sees, like cells outside the outline: the brief's outline and the plan's grid get `#` there, the zone leaves the legend and its doors are left out, and the wall between a room and an outdoor zone counts as facade (a window by the window model of section 4.2, so a room may take its window and its daylight from a loggia, although a covered loggia lets in less light than the open facade), the wall to an indoor zone, or to a zone whose line says neither, as an inside wall without windows; nothing is moved or turned. So the checker, the furniture program and the measure code judge the rooms as a plan whose outline ends at the zone. A zone that cuts the apartment in two or leaves a hole in it makes the outline unreadable for them, which is said plainly.
- **Each zone against its line**, by the tools' own code on the plan as drawn: facade (at least one piece of the zone's outline on a facade of the brief, with the length per side of the drawing), entry (at least one door into the zone, each from a room of the named types and on a wall between the two), depth (the clear width: the largest square that fits at every point of the zone, in steps of 0.625 m, against the minimum) and area (against the minimum). The verdict is met, not met, or judge yourself where the line does not say a part in the words of `zones.md` or holds a number in bold the tools do not read; without edges in the brief the facade is not applicable. `check.py` prints a `ZONES` block and writes `zones` into its JSON; a legend name that is neither a room type nor a ticked zone type is printed as `UNKNOWN TYPE`, and the plan then does not parse.
- **Measures.** Every line of `measures.md` is taken without the zones (net floor area, room areas, roles and shares, daylight, furniture, walls). `measure.py` reports the zones apart under `zones`: per zone its type and line, area, depth, facade per side (with compass names where the brief gives north), doors, whether it is outdoor and whether it counts toward the living area; and the totals: the area of all zones, the area of those that count, and the net floor area without the zones and with the zones that count.
- **Limits.** The cell form on the 0.625 m grid only; the picture draws a zone as outside (blank) and names it in its title; the shape of a zone (corners, pieces) and its furniture are not judged; the tools read only the parts of a line that `zones.md` names. In a studio job the agent gets a copy of the master's list at the top of its folder; a type it adds there is read by its own tools, by the reviewer (whose folder gets the list as the agent left it) and by the final measures.

## 7. Existing designs on exactly this outline (H053, AP22)

What it is: the reuse search of decision AP22, `src/stc/floorplan/reuse.py`, as the run folder's tool `python tools/reuse.py` (in a studio job `python tools/reuse.py <apartment>`) and as `stc floorplan reuse --run <run folder>` or `--brief <brief.json>`. Where `similar` (section 5) looks for outlines that are alike, `reuse` takes the designs that have exactly this outline (the archive outline key of the brief), from the archive and, in a studio job, from every done design and archive job of the project (`project_designs.json`), and judges each one on this brief with the tools of this folder. It reads the archive and never writes into it.

- **Placed, not compared.** Each design is laid on the brief's cells as it was drawn (an old archive drawing with the doors the archive completed for it, its version with moved doors where one exists; a new drawing with its own doors only), in every mirror image of the outline (`mirror: false`: only as drawn; for a project design also keeping its handedness in the building). Its entrance stays where it lies on the brief's entrance wall and opens into the same room; else it is put on two sides of the brief's default entrance or entrance wall that open into the room the design was entered through; else the plan has no entrance and the check says so.
- **Judged here.** Up to 8 placed plans, or twice the candidates you ask for (`--n`) when that is more (`--limit-eval` sets another number; chosen by fit, approval and the stored furniture score), are checked and measured with this folder's four files and zone list, as `check.py` and `measure.py` would: the values are the plan's on this apartment (windows and the entrance follow this brief), never the archive's stored ones.
- **Conditions** (the job's `conditions.json` or `--conditions <file>`; every field optional): `sources` (`project`, `archive`), `fit` (`shape`: the same outline, side kinds and entrance wall; `outline`, the default: the same outline; `similar`: also the similar outlines of section 5, to adapt), `same_type` (the type as placed equals the brief's), `mirror`, `approved` (only designs a designer approved, decision AR35), `brief` (`meets`: only plans that are valid, meet the target line and every criterion the tools check; `rank`, the default: all, those that meet first; `ignore`), `measures` (`[{"id": "hall-share", "max": 0.12}]`, on the value as placed; a measure with several parts is named `<id>.<part>`), `rank_by` (default the furniture score, higher first), `provenance` (`model`, `project`, `brief`, `designer`, `tool`; `~` in front for a part of the text), `exclude`, `judge` (the architect's words no tool can evaluate: they come back as `judge`, for you to judge), `n` (3).
- **Each candidate** (`<work>/reuse/<rank>.layout.json`, `.png`, `.candidate.json`): the plan with its `source` block (archive or project, fit, the drawing, the mirror image, approved, provenance; `changed` false), the check (valid, target met, failed criteria, lines to judge yourself), the measures, and per condition met, not met, judge (with the reason) or not evaluated, and `meets_all`. Candidates that agree in 85 % of the cells or more are offered once.
- **Placing one unchanged.** Copy the candidate's plan to `plans/` as it is (with its `source` block); the studio recomputes the block from the frozen candidate files and the plan, so a plan you changed is marked `changed` and a claimed approval is never taken over.
- **Limits.** Only drawings with exactly this outline (an outline that differs needs `similar` and an adaptation); a design with an extra zone (a loggia) is found by its outline but the archive's own measures do not read it (its checks come from these tools); about a second per plan checked.

## Moved from the protocol (2026-11-22)

What engineers need and a designing agent does not, moved word for word out of `protocol.md` when it was shortened; section numbers are those of the protocol before the cut.

### Protocol section 1: encodings

Every JSON file an agent writes (plan, design report, review report) is written as UTF-8 without a byte-order mark; the run still reads UTF-8 with a mark or the Windows code page 1252 and saves its copy in `result/` as plain UTF-8.

### Protocol section 3.2: the column "Today" of the parts table

"Today" says which parts today's designer brief has (`board.py` `brief_text`, from the archive's shape record); "new" parts are named in DP18 and are given by no source today, so no tool reads them yet (`toolbox.md`).

### 3.3 Example: a brief as today's archive gives it

Apartment C243 of A40-3S (archive shape `007ac284d402`), a 2-room apartment of 10.0 m x 6.25 m, with only the parts today's brief has:

```json
{
  "format": "floorplan-designer-brief@1",
  "id": "C243",
  "project": "SpatialTimber A40-3S v1.0",
  "message": "",
  "grid_m": 0.625,
  "outline": {"rows": [
    "....############",
    "....############",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................"]},
  "edges": [
    {"kind": "facade", "side": "S", "line": 0, "from": 0, "to": 16},
    {"kind": "facade", "side": "W", "line": 0, "from": 0, "to": 10},
    {"kind": "party", "side": "N", "line": 10, "from": 0, "to": 4},
    {"kind": "corridor", "side": "E", "line": 4, "from": 8, "to": 10},
    {"kind": "corridor", "side": "N", "line": 8, "from": 4, "to": 16},
    {"kind": "core", "side": "E", "line": 16, "from": 0, "to": 8}],
  "entrance_wall": [
    {"side": "E", "line": 4, "from": 8, "to": 10},
    {"side": "E", "line": 16, "from": 7, "to": 8},
    {"side": "N", "line": 8, "from": 4, "to": 16}],
  "default_entrance": [[14.5, 8]],
  "apartment_type": "2r",
  "occurrences": 1
}
```

The stretch on the core at `x = 16` from `y = 7` to `y = 8` is entrance wall although its edge kind is `core`: it faces the stair-core lobby. It is 1 cell side long, too short for an entrance of 2.

### 3.4 How today's archive record maps onto the brief

For an outline from the archive (`archive/shapes/<h2>/<shape_id>.json`, format `sh1`): `outline.rows` from `cells`, `W`, `H` (row 0 is `y = H-1`); `edges` from `sides[].flag` grouped into stretches (`board.py` `wall_runs`); `entrance_wall` from `door_wall.sides`; `default_entrance` from `app_door.sides` written as side midpoints; `apartment_type` from `type`; `occurrences` from the brief's shape link (`n_apartments`); `existing_designs` from the library's interiors of the shape. The archive works in the canonical frame of the outline key; a brief taken from the archive uses that frame, so the plan needs no transformation. The reverse mapping (a brief from the studio to a shape record a checker can read) does not exist yet (`toolbox.md`, missing commands).

### 3.5 With or without the grid

The grid applies when the project's criteria tick the line that puts the layout on a grid (hidden id `layout-on-grid`): then `grid_m` is that line's grid size (SpatialTimber: 0.625 m), the brief is given in the cell form above, and the plan is written in the cell form of section 4. When that line is not ticked, the layout need not follow any grid. Proposal, to be confirmed by the architect: the brief then gives `grid_m` as `null`, the outline as a polygon in metres, `{"polygon_m": [[x, y], ...]}` (corners in order, counter-clockwise, `x` to the right and `y` upward, walls without thickness), and every wall stretch and point in metres in the same keys, a stretch as `{"from_m": [x, y], "to_m": [x, y]}` (with `kind` in `edges`) and a point as `[x, y]`; the plan may then be written as room polygons (section 4.1). No tool reads this form yet (`toolbox.md`).

### Protocol section 4: notes on the plan fixed in the code

- `doors`: every door as 2 entries, one per cell side: `room` the room it enters, `from` the room it is entered from or `"entrance"`, `at` the side midpoint (section 3.1). An open kitchen zone gets no entry. The archive stores an entrance's `from` as `"?entrance"`; that is the archive's concern, the plan writes `"entrance"`.
- A door's entries may hold two details of its swing that the architect set in the studio (AP30): `"hinge": "high"` (the leaf turns on the end of the opening with the higher coordinate along its grid line, y on a vertical line, x on a horizontal one; `"low"`, the default, the lower end) and `"opens": "from"` (the leaf swings into the room it is entered from, for the entrance out of the apartment; `"room"`, the default, into `room`). Written on every entry of the door (where they differ, its entry at the low end counts); without them a door is drawn as before. No tool reads them: the check, the measures, the door tree and the archive (which keeps `room`, `from`, `at`) keep their own rule, and `room` and `from` never change by them.
- A plan may hold `furniture`: the furniture the architect placed by hand in some of its rooms in the studio, `{"format": "stc-plan-furniture@1", "rooms": {"<room character>": [{"name": "Bed", "lines": [{"closed": true, "points": [[x, y], ...]}]}]}}` in the plan's metres (grid point (i, j) at (i G, j G), y up). No tool reads it: the check, the measures and the furniture test place the furniture program's own pieces. An adapted plan keeps it for the rooms that stay as they were (the same character and cells) and leaves the other rooms out of it.

To enter the archive, a plan needs the outline as an archive shape record and a provenance event (`stc archive add`); the archive then computes its hash, symmetries, measures and verdicts with its own procedures. `floorplan-designer` never writes into the archive.

### Protocol section 7: limits of today's designer

Fixed: the file names and formats above, the coordinates, the room type names (the zone types are free: a line added to `zones.md` is a new type), the door notation, and the rule that each report covers every ticked line by its id. Free: how the designer works inside `work/`, how many tools it uses, the wording of its reports. The number of attempts, the time per check and similar limits of a run are settings of the run (the driver or the app), not of this protocol; today's designer uses at most 5 checked drawings per plan and 30 s per check.
