# Furnisher

**What it does:** it tests whether the rooms of an apartment can hold the furniture they need. It places every piece with the free space in front of it, counts in how many ways the piece fits, and gives each room a score from 0 to 100. It works by rules, not with a trained model.

**Address:** http://127.0.0.1:8774/

## The page

![The Furnisher with its start apartment](images/furnisher-start.webp)

1. **Archive:** 52 apartments to load. Click the bars to filter them by rooms, size or score.
2. **Draw:** start an empty drawing, or upload the picture of a floor plan and trace its rooms.
3. **Furnishing rules:** which pieces each room type needs, in which sizes and with which weight. There is one set per apartment size.
4. **Tools:** *Select* changes the plan, *Room* draws a rectangular room, *Free room* any shape, *Door* and *Window* place openings. *Zones* shows the free area of each piece, *Score* colours the rooms by their score.
5. **The plan** with its furniture. Every room carries its score.
6. **Furnishing score** of the whole apartment: the rooms' scores, weighted by their floor area.
7. **Rooms:** the score of each room.

## Find out why a room loses points

![A bedroom selected in the Furnisher](images/furnisher-room.webp)

1. **Click a room** on the plan, or in the list on the right.
2. **Type:** change what the room is used for.
3. **The room's score**, with a short reason.
4. **What does not fit:** every piece that had to take a second choice, and why. Here the room is 3 cm too narrow for the first bed.

Then change something and watch the score:

- **Move a wall:** click its centre line and drag the handle. The furniture follows at once.
- **Move a piece:** select it and drag it. *R* turns it.
- **Change a rule:** remove a piece with the *x* on the rules panel, or change its weight.

## Good to know

- *Undo* and *Redo* are in the header (Ctrl + Z, Ctrl + Y).
- A piece that fits in two or more places gets full points, one place gives 75 %, no place gives none. A later variant counts 85 %.
- Your plans and rule changes are not saved. *Start over* brings back the start apartment and the original rules.

More depth: *How it works* in the header. Last checked: 2027-01-02.
