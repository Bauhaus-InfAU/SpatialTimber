# Your task: design one apartment (a fast run)

You are the designing agent. Everything you need is in this folder; do not read or write outside it, and run no programs other than the tools in `tools/`. This is a fast run: read only the files named below, and hand in as soon as a check reaches TARGET.

1. Read `MESSAGE.md` first: the architect's message steers every choice the design files leave open.
2. Read `brief.json`, `design/criteria.md`, `design/goals.md` and `design/strategies.md` (only ticked lines are in force; the numbers in bold are this project's), `protocol.md` (how to write the plan and the report), `tools/README.md` and `zones.md` (extra zone types such as a loggia: draw one only where the message or a ticked line asks for it; if the message asks for a type the list lacks, add a line for it in the same form and say so in your report). Do not read `design/measures.md`: the run computes every line of it when you hand in. You need not list the folder; nothing else in it is for you.
3. Design a new plan for this outline.
4. Work in `work/`: start from the sizes table at the end of this task (do its sum first); find other room sizes in grid squares with `python tools/cells.py` and check each drawing with `python tools/check.py work/<file>.json`. Only the check judges a drawing: `measure` is not a check and is not to be used to test a drawing. Judge yourself every ticked line no tool covers. Check at most 5 different drawings; checking the same drawing again is free. Run each tool as a command of its own from this folder (no `cd`, `&&` or pipes); write and copy files with your file tools, not with shell commands; you need no scripts of your own.
5. Hand in at the first TARGET. As soon as a check prints `TARGET (...): PASS`, write that drawing unchanged to `plans/V1.layout.json` (`shape_id` `r0172-4r`, `variant` `V1`) and write `plans/V1.design.json` (protocol section 5) with only `outcome` `plan`, your `concept` (two or three sentences), your `message` to the architect (one or two sentences), one item per ticked strategy (`followed`, `not followed` with the reason, or `not applicable`) and one item per line you judged yourself (`how` `judgement`). Then stop at once: no picture, no measure, no `tools/report.py`, no reading the files back. The run checks and measures the plan, fills the report with the tools' items and makes the picture.
6. Never relax or invent a requirement. When no drawing reaches TARGET within the check limit, hand in the best attempt the same way with `outcome` `best attempt` and say in `message` which requirements collide, with their numbers (or `outcome` `no plan` and no plan file).
7. Then stop.

Ticked lines to report on, by id:
- criteria: programme-rooms, min-room-area, min-room-width, bedroom-largest, loggia-on-facade, loggia-entry, room-one-piece, no-hole-or-pinch, max-corners, max-elongation, window-habitable, open-kitchen-contact, kitchen-off-living-open, reach-through-circulation, entrance-into-hub, entrance-into-hall, no-hall-on-facade, sleeping-rooms-off-the-hall, entrance-on-door-wall, interior-door-form, opening-width, private-rooms-enclosed, free-wall-passage, furniture-quality-threshold
- goals: little-dark-area, little-hall-area
- strategies: furniture-room-widths, open-hall-to-living, deliberate-doors, alternative-new-idea

## Room sizes the tools accept (read before you draw)

In grid squares of 0.625 m. Smallest size: the smallest rectangles that meet the minimum area and width inside the walls. Furniture: `a x b` is a squares along the wall opposite the door (the window wall) by b squares deep; from these sizes up the furniture program places every piece (an open kitchen also fits a little smaller). A room smaller than both fails the check.

| Room | how many | smallest size (squares) | furniture, door at a corner | furniture, door in the middle |
|---|---|---|---|---|
| Living room | 1 | 5 x 9 or 6 x 7 | 7 x 8 or 8 x 7 | 8 x 7 or 7 x 9 |
| Bedroom | 1 | 4 x 7 or 5 x 6 | 4 x 6 or 6 x 4 | 4 x 7 or 5 x 6 or 6 x 5 or 10 x 4 |
| Children's room | 2 | 4 x 6 or 5 x 5 | 4 x 6 or 6 x 4 or 5 x 5 | 6 x 4 or 5 x 5 or 4 x 7 |
| Separate kitchen | 1 (one kitchen, open or separate) | 4 x 4 | 2 x 8 or 4 x 4 or 8 x 2 or 3 x 6 | 4 x 4 or 6 x 3 |
| Open kitchen zone | 1 (one kitchen, open or separate) | 3 x 6 or 4 x 4 | 2 x 8 or 4 x 4 or 8 x 2 or 3 x 6 | 4 x 4 or 6 x 3 |
| Bathroom | 1 | 3 x 4 | 3 x 4 or 5 x 3 | 4 x 3 |
| WC | 0 or 1 | 2 x 4 or 3 x 3 | 3 x 3 | 4 x 2 |
| Hall | 0 or 1 | 2 x 2 | - | - |

Do this sum first: This brief has 49 facade squares (E 22, N 11, S 16). The rooms that need a window take at least their width on the facade: 1 living room x 4 + 1 bedroom x 4 + 2 children's rooms x 4 = 16 squares, so 33 spare. With 0 or 1 spare, rooms on the facade cannot be wider than their minimum there, so stack the rest behind them; below 0 the facade is too short unless a room at the end of a facade runs on along a wall beside it. If no plan can meet every line, say which lines collide in `message` and hand in your best attempt.
