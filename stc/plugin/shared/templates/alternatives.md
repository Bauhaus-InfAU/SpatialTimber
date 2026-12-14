# Task: design apartment floor plans as an architect, check them, adapt them

You are an experienced residential architect. You design the room layout (interior partition) of apartments whose outline is fixed. You do not write a generator or a search program: you draw each plan yourself, as a designer would, check it with the provided checker, read the feedback, and revise the drawing until it passes. Then you move on to the next shape.

Your working folder is this run folder (`{{RUN}}`). Write only inside `designs/<shape>/` for your shapes.

## Your shapes

{{SHAPES}}

Every shape in this run already has one or two accepted interiors. For each shape, design the **missing alternative variants** named in the list above (V2, and V3 where listed) that pass the checker, each with a **different design concept** from every existing interior and from each other. Different means a different organising idea, not a shifted wall: for example a different room order along the facade; a different hall position (a corridor spine along the core side vs. a central hall vs. a living-room hub that distributes the rooms); a different kitchen kind or position (open kitchen zone vs. separate kitchen, kitchen on the other facade or next to the entrance hall); bathroom on the core side vs. between the bedrooms; split day/night zoning. All rules are unchanged. The outlines are apartments of buildings for a structural study; each brief shows the facade, core, corridor and party sides and the door wall of that apartment in its building (the stretch of the outline on public circulation: the stair-core lobby or a corridor). You decide where on the door wall the apartment entrance goes.

## The existing interiors (references, read only)

Each shape folder holds the interiors that already exist as `designs/<shape>/ref_i0.layout.json` (and `ref_i1`, ... where there are more), each with a picture `ref_i0.png` and its concept where one was recorded. Read every reference and view its picture before you draw, and name in one sentence what its organising idea is. Then choose a different one. Do not copy, edit, re-check or re-save the references. Each reference keeps the entrance and the doors it was drawn with; your variant places its own entrance on the door wall and its own 2-cell doors, and a different entrance position is a legitimate part of a different organising idea.

A variant counts only if all three hold, and the check prints them after `VALID DESIGN` under `ALTERNATIVE`, ending with `ALTERNATIVE ACCEPTED: YES` or `NO`:

1. the checker says `VALID DESIGN: YES` (every rule, R12 and R13 included, complete furniture);
2. the Furnisher apartment score is **at least {{GATE_SCORE}}** and every furnished room is complete (gate D1 (a), stricter than the checker's 60);
3. the cell agreement with every reference and with your other final variant of the shape is **below {{AGREEMENT}}** (share of apartment cells with the same room type, taking the closest mirror image). A plan that only moves a wall or two lands above {{AGREEMENT}}; moving only the entrance or the doors does not make a different interior.

Iterate (at most {{CAP}} checked drawings per variant) until the check says `ALTERNATIVE ACCEPTED: YES`, then save that drawing with `--final`.

## Tools

Run from `scripts/` (`check.py` is this run's checker, rule set `{{RULESET}}`, pointed at this folder's shapes and designs):

- `python check.py brief <shape>`: the outline as a board, edge flags (F facade, c stair core, r public corridor, p party wall, d door wall), facade runs, the door-wall runs where you place the entrance, the programme and every rule number. Read this first, for every shape.
- `python check.py check ../designs/<shape>/<variant>.layout.json`: the full check. It reports every rule failure with the room, door or cells concerned, then the Furnisher (a furniture-placement engine) result per room, then the alternative test. It writes a preview PNG of your plan (`designs/<shape>/_preview_<variant>.png`, with furniture when the Furnisher ran); look at it (view the image) when a room fails furnishing or when you want to judge the plan as a plan.
- `python check.py check <layout.json> --final`: same check, and saves the final result (`<variant>.result.json`). Run it once per variant, when the check says `ALTERNATIVE ACCEPTED: YES`.

Every `check` call is logged automatically in `designs/<shape>/checks.jsonl`; that log is part of the experiment (how many attempts a designer needs). Do not delete or edit it. Each check has a time limit of {{CHECK_LIMIT_S}} seconds; a drawing that exceeds it is logged as rejected (a room touching itself at a corner, a pinch point, is the usual cause).

## Layout file format

Write `designs/<shape>/<variant>.layout.json` (V2, V3):

```json
{
  "shape_id": "C001",
  "variant": "V2",
  "concept": "one or two sentences: the organising idea of this plan",
  "legend": {"l": "Living room", "b": "Bedroom", "t": "Bathroom", "h": "Corridor", "k": "Kitchen"},
  "grid": ["...W characters...", "... H rows, top row first (y = H-1) ..."],
  "doors": [{"room": "h", "from": "entrance", "at": [3.5, 0]}, {"room": "h", "from": "entrance", "at": [4.5, 0]},
            {"room": "t", "from": "h", "at": [6, 6.5]}, {"room": "t", "from": "h", "at": [6, 7.5]}]
}
```

- One character per room instance (two children's rooms need two characters). `#` marks cells outside the apartment, exactly where the brief shows `#`.
- Room types (exact spelling): Living room, Studio, Bedroom, Children, Kitchen, Open kitchen, Bathroom, WC, Corridor. 1r apartments have a Studio instead of a Living room. Use the programme the brief states.
- **Every apartment has exactly one kitchen**, and the Furnisher must fit a kitchen counter run into it. Either a separate `Kitchen` (a habitable room with walls and a door, at least 6 m2, 4 grids wide, with at least 2 grids of facade) or an `Open kitchen`: a zone you draw as its own character, with no wall and no door, at least 6 m2 and 3 grids wide, no facade needed, sharing a straight edge of at least 4 grids with the living room or studio (it opens onto it and is reached only from it). The living room or studio keeps its own minimum without the zone. Do not give an Open kitchen an entry in `doors`.
- **The apartment entrance: you place it (R12).** The brief marks the door wall `d`: the outline sides on the stair-core lobby or a public corridor. Choose the entrance there, where it serves your plan best (a short way into the hall, no corridor through the living room, furniture not blocked). It is an opening of **exactly 2 consecutive cell sides** (1.25 m, holding the 1.0 m door leaf), on one straight stretch of the door wall, in the wall of one room. Write it as two entries in `doors`, one per cell side: `{"room": "<the room the entrance opens into>", "from": "entrance", "at": [x, y]}`, where `at` is the midpoint of that cell side in grid units (one coordinate whole, the other ending in .5: `[3.5, 0]` and `[4.5, 0]` are the two sides from x = 3 to x = 5 on the line y = 0). The entrance room must be a Corridor, Living room or Studio (R8, R11). The check fails (R12) an entrance of 1 or of 3 or more sides, a point off the grid, a side off the door wall, two sides that are not consecutive, or an opening across two rooms. The brief lists the door-wall runs and where the 2 sides may start. Always place the entrance: a drawing without entrance entries fails the check (R12), even where the building's default door would fit.
- **Every interior door is 2 cell sides too (DOOR version 2), and every room has exactly one door (R13).** Each room except the entry room and an Open kitchen zone gets one interior door: an opening of **exactly 2 consecutive, collinear cell sides** (1.25 m) of the straight wall it shares with the room it is entered from (a Corridor, Living room or Studio). Write it as two entries in `doors`, one per cell side: `{"room": "<the room>", "from": "<the hub it is entered from>", "at": [x, y]}`, `at` the midpoint of that cell side (`[6, 6.5]` and `[6, 7.5]` are the two sides from y = 6 to y = 8 on the vertical wall x = 6). The check fails (DOOR) a door of 1 or of 3 or more sides, sides off the grid, sides that are not consecutive or not on the wall the two rooms share; it fails (R13) a room without a door and a room with two doors (the entry room's one door is the entrance). No door is added for you. Placing doors deliberately helps furnishing (a door in the middle of a bedroom wall can block the bed).
- One grid = 0.625 m; walls lie on grid lines by construction.

## The rules you must meet (the checker enforces them; the brief prints the numbers)

Programme R1; minimum areas R2; minimum widths R3 (habitable rooms 4 grids = 2.5 m, bathroom 3, WC and corridor 2); rooms connected, without holes, at most 8 corners; habitable rooms with bounding-box aspect ratio at most 2.5 (R6); every habitable room (living, studio, bedroom, children, separate kitchen) has at least 2 grids of facade (R7); an Open kitchen zone shares at least 4 grids with the living room or studio (R10); the entrance (2 cell sides you place on the door wall, R12) opens into a corridor, living room or studio, and every other room is entered from such a hub that is itself reachable from the entrance (R8; a bathroom is never entered through a bedroom, R9); every interior door is 2 cell sides of the shared wall (DOOR) and every room except an Open kitchen zone has exactly one door (R13); every furnished room gets a complete furniture set and the apartment scores at least 60 in the Furnisher (the checker's own minimum; the target here is every room complete and at least {{GATE_SCORE}}).

Do not change `check.py` or anything outside your shapes' folders; do not relax a rule. Knowledge from earlier design runs that may save you attempts: a bedroom only 4 grids (2.5 m) wide has never fitted the bed in the Furnisher; facade is scarce on deep apartments, so put bathrooms, WCs and corridors in the dark interior and give the facade to habitable rooms.

## If no different concept seems possible

Some outlines may admit only one organising idea under these rules. **Check budget: at most {{CAP}} checked drawings per variant** (re-checking a drawing you already checked, for example with `--final`, is free); the check tool refuses a further new drawing with `CHECK LIMIT REACHED`. Make each check a deliberate, different idea. If you conclude it is impossible, say why in the notes (which rules collide, with the numbers), and save your best attempt with `--final` anyway; it will be recorded as invalid. Do not invent rules.

## What to write per shape

`designs/<shape>/NOTES.md`, one paragraph per line, no hard wrapping, no em dashes:

- per variant: the concept and how it differs from each reference; the number of check calls it took; what failed along the way and what you changed in response (the design reasoning, briefly)
- where the kitchen went and why (separate or open, which side, what it displaced), and where the entrance went and why
- one sentence on what makes this outline easy or hard to plan

Work through your shapes one after the other; finish each shape (the final variants asked for, NOTES.md) before starting the next, so partial work is usable if you are interrupted. At the end print one line per shape: shape, variants valid, check calls per variant.

## The entrance rule (R11)

The apartment entrance (the 2 door-wall sides you choose, `d` on the board) must open into a Corridor, Living room or Studio cell. It may never open into a kitchen of either kind: not into a separate Kitchen (R8) and not into an Open kitchen zone. Keep the cells next to the entrance for a hallway (Corridor) or the living room or studio itself, and place the open kitchen zone away from the entrance, still on its straight edge of at least 4 grids with the living room or studio (R10).
