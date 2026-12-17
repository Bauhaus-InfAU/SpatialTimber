# Task: adapt the plan of apartment {{apt}} (a fast task)

You change one accepted apartment plan as the architect asks. Everything you need is in this message: the request, the plan as it is, its check, the board with the rules, and three worked examples. Read no file and list no folder before your first try. Work only in this folder. You have about {{limit_min}} minutes; the usual run needs one or two.

## What the architect asks

{{message}}

The architect's words win over a line of the design files they contradict (for example a loggia asked for off a bedroom although the line wants it off the living room): then that one line may stay not met, and you say so in your last message. Change only what the request needs; every room, door and opening the request does not touch stays where it is.

## How to work

1. Write two or three different drawings with the Write tool, each a whole plan: `attempts/{{apt}}/1.layout.json`, `attempts/{{apt}}/2.layout.json`, `attempts/{{apt}}/3.layout.json`. Make them differ in the one thing that is open (how deep, which side, which neighbour gives the area). Same JSON form as the plan below: keep `shape_id` `{{shape_id}}`, set `"variant": "A"` and `"adapted_from": "{{base}}"`, and say in `concept` in one sentence what this drawing changes.
2. Try them all in ONE command: `python tools/try.py {{apt}} attempts/{{apt}}/1.layout.json attempts/{{apt}}/2.layout.json attempts/{{apt}}/3.layout.json`. For each drawing it prints the verdict, every problem with its numbers, and the furniture score. At most {{max_checks}} different drawings are checked in this task.
3. Hand in at the first good one. As soon as a drawing is `Valid, target met` (or its only problem is the line the architect's words overrule), write it unchanged to `plans/{{apt}}/A.layout.json` with the Write tool and end with two sentences for the architect: what changed, and what it cost the other rooms. When a line stays not met because the architect's words overrule it, add a last line that starts `Not met on the architect's word:` and names that line. When several are good, take the one that changes the accepted plan least.
4. If none is good, fix the named problems (the numbers say by how much) in one or two new drawings, try again in one command, and hand in the best one the same way; say plainly which line is not met and why it collides with the request.

Write no report and no design report, read no protocol, take no picture, run no other tool: the studio checks, measures, draws and reports the plan itself from the tools' results.

Commands: one tool command per call, exactly in the form `python tools/<tool>.py ...`. Every command starts in this folder: no `cd`, and no `&&` or pipes are needed. Write files with the Write tool, not with a shell command. This job has no `tools/report.py`: the runner writes the report.

## Grid facts

- A cell is {{grid_m}} m. `grid` lists the rows from the top (y = H-1) down to y = 0; x counts from 0 at the left. `#` is outside the apartment and stays `#`; every other cell belongs to exactly one letter of `legend`.
- A wall is the line between two cells of different letters; nothing is written for it. `open` lists the cell sides between two rooms that have NO wall: `{"rooms": ["a", "e"], "at": [x, y]}`.
- A door is two entries in `doors`, one per cell side, two consecutive sides on one straight wall: `{"room": "<room entered>", "from": "<hall or living room it is entered from>", "at": [x, y]}`. `at` is the midpoint of the cell side: a side on the horizontal wall line y = 6 above cell column 5 is `[5.5, 6]`; a side on the vertical wall line x = 6 beside cell row 8 is `[6, 8.5]`. The entrance is the same with `"from": "entrance"`.
- When a wall moves, every door and every `open` side that lay on the old line must move with it or go; a door must lie on the wall its two rooms share after the change.
- A zone such as a loggia is a letter of its own in `legend` (`"g": "Loggia"`), cut out of the apartment's own cells, with a door like a room from the room it is entered from. The wall between a room and a loggia counts as outside wall for that room. So a hall or corridor must not touch a loggia: it would fail the line that no hall has outside wall.

## The accepted plan ({{base}})

```json
{{plan}}
```

## Its check as it is

{{check}}

## The board and the sizes

```
{{board}}
```

## The lines in force

Every ticked line of the project's design files. The check judges the criteria with a tool; lines without a tool are not judged in this task.

{{lines}}

## Three worked examples

They are on another apartment (14 cells wide, 20 high, facade at the top and at the bottom), not on yours: take the method, not the numbers. Its plan before, rows from y = 19 down to y = 0, with a Living room, b Children, c Kitchen (open to the living room), d Bathroom, e Corridor (the hall), f Bedroom, g Children:

```
y 19..12  bbbbbaaaaaaaaa   (8 rows)
y 11..8   eedddaaaaaaccc   (4 rows)
y 7..6    eeeeeeeeeeeccc   (2 rows)
y 5..0    gggggfffffffff   (6 rows)
```

Its doors: b from e at [0.5, 12], [1.5, 12]; d from e at [2.5, 8], [3.5, 8]; g from e at [3.5, 6], [4.5, 6]; f from e at [5.5, 6], [6.5, 6]; the entrance into e at [0, 10.5], [0, 11.5]. Every drawing below that says "Valid, target met" was checked with `tools/try.py`.

### Example 1: "Add a loggia to the living room."

The loggia line asks for at least 1.5 m depth, which is 3 cells of 0.625 m, and 6 m², which is 16 cells. Two drawings, one try call:

- 1: a corner block of 4 x 4 cells on the top facade, x 10..13, y 16..19: rows y 19..16 become `bbbbbaaaaaiiii`, legend gets `"i": "Loggia"`, doors get `{"room": "i", "from": "a", "at": [11.5, 16]}` and `[12.5, 16]`. Result: Valid, target met; the living room keeps its furniture (92.5).
- 2: a strip of 6 x 3 cells, x 8..13, y 17..19, door at [10.5, 17], [11.5, 17]. Result: Not valid, "Living: 1.73 m wide, at least 2.35 m": the living room keeps only 3 cells (x 5..7) beside the loggia. A cut must leave every remaining part of the room at least its minimum width.

Handed in: 1, because it takes the least floor from the living room and leaves the other rooms untouched.

### Example 2: "Make the lower children's room one cell wider."

The room g (x 0..4, y 0..5) can only grow into the bedroom f. Column x = 5 of rows y 5..0 changes from f to g: those rows become `ggggggffffffff`. The bedroom's door lay at [5.5, 6], [6.5, 6]; the side [5.5, 6] is now above the children's room, so the door moves.

- 1: the door of f moved to [6.5, 6], [7.5, 6]. Result: Valid, target met.
- 2: the same grid with the doors left as they were. Result: Not valid, "The door from the Hall into the Bedroom: not on the wall the two rooms share" and the bedroom cannot be reached.
- 3: two cells wider (x = 5 and 6 to g, rows `gggggggfffffff`), the door of f at [7.5, 6], [8.5, 6]. Result: Valid, target met.

Handed in: 1, the request said one cell. What it cost: the bedroom is 0.625 m narrower.

### Example 3: "Align the wall between the upper children's room and the living room with the wall between the lower children's room and the bedroom."

After example 2 the lower wall stands on x = 6, the upper one (between b and a) still on x = 5. Aligning means moving one of the two lines onto the other; the request names the upper wall, so column x = 5 of rows y 19..12 changes from a to b: `bbbbbbaaaaaaaa`. No door lay on the old line. Below it, at y 11..8, the living room now keeps a strip one cell wide beside the bathroom (x = 5).

- 1: only the eight rows changed. Result: Valid, target met (the strip is part of the passage to the hall, and the `open` side [5.5, 8] still joins a and e).
- 2: the strip x = 5, y 11..8 given to the bathroom as well (rows `eeddddaaaaaccc`) so the wall line x = 6 runs through, and the `open` entry at [5.5, 8] removed because a wall now stands there. Result: Valid, target met.

Handed in: 1, the smaller change. A wall is aligned by changing the letters of the cells between the old and the new line, row by row, and then looking at every door and `open` side that touched the old line.
