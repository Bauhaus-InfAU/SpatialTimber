# apartment-mix-app

Input frontend for the apartment-mix design explorer (see `../Apartment_mix_SPEC.md`):
**draw the building, place the cores, define the brief, preview the floor
combinations, generate a layout.**

## Run

```bash
npm install
npm run dev      # http://127.0.0.1:5173
npm run build    # tsc -b && vite build
```

## Canvas

SVG drawing surface on a **0.625 m** structural grid (minor lines every module,
major every 8 modules = 5 m). Minor lines fade out when zoomed too far to be useful.

| Action | Input |
| --- | --- |
| Pan | right-drag or middle-drag |
| Zoom | scroll |
| Add point | left-click |
| Close polygon | click the first vertex, or `Enter` |
| Undo last point | `Backspace` while drawing |
| Cancel draft / deselect | `Esc` |
| Delete selected shape | `Delete` |
| Tools | `1` select · `2` contour · `3` core |
| Snap / ortho | `S` / `O` |

Two shape kinds: **contour** (buildable outline; several are allowed and their
areas sum) and **core** (stair/lift, subtracted from the usable area). Both draw
in *rectangle* mode (two corners) or *lines* mode (point by point).

**Editing after drawing.** In select mode, click a shape (a fat invisible
outline picks it up, so fill-less shapes stay clickable) to expose handles:

- **vertex** — drag a corner; snaps to the grid.
- **segment** — drag a wall perpendicular to itself. `findWallGroup` collects
  every collinear vertex first, so a wall made of several segments moves as one
  piece instead of tearing.

Both work for contours and cores. `⇄` in either shape list re-labels a shape
between contour and core without redrawing it — and a contour that sits wholly
inside another is flagged as a probable mis-drawn core, with a one-click fix
(as a contour it *adds* to the footprint instead of being cut out of it).

**Floors.** You draw one plan; the *Floors* field in step 1 repeats it down the
canvas, one labelled copy per level, spaced by the plan's own height plus a
gutter (`floorStackOffset` in `geometry.ts`). Only the top plan is editable —
the copies mirror it and are not hit-testable. This is the "floors laid out from
the same footprint" case in spec §2; per-floor divergence is not supported yet.

## Sidebar

1. **Building contour** — draw controls, contour list with areas, floor count.
2. **Cores** — core outlines, apartments per core per floor (*Spänner*), and
   the assumed corridor width. On the canvas a core shows just two dimensions —
   its bounding-box width and height.
3. **Apartment mix** — one card per type (see below). Types can be added and
   removed.
4. **Program check** — derived quantities and violations.
5. **Combinations** — *temporary preview tab*: how the unit list packs into
   floors and core groups, in three strategies (see below).
6. **Placement** — the geometric cut.

## Apartment types

Modelled on the mix panel in the Spatial Timber deck
([Bauhaus-InfAU/SpatialTimber-Web](https://github.com/Bauhaus-InfAU/SpatialTimber-Web)),
whose palette and type this app also uses:

```
ink #141413 · paper #F0EEE6 · kraft #E3DACC · mute #6f6c63 · rule #C2C0B6
clay #D97757 · peach #EBC9B7 · sage #788C5D · sky #6A9BCC
Inter (sans) + JetBrains Mono (figures) · uppercase 0.16em field labels
```

Each type is a collapsed row — colour dot, name, `30–45 m²`, share %, lock,
chevron — that expands into three fields:

- **Share** — 0–100 slider.
- **Area** — min and max boxes, the allowed range for the type.
- **Target** — slider between min and max; double-click the value (or the
  track) to type an exact figure. A typed value outside the range widens the
  range instead of being clamped away.

Below the list: a segmented proportion bar, the running **total share**, and
**Balance to 100%**.

### How the total stays honest

Editing an **unlocked** share auto-rebalances the others, so the total stays
at exactly 100% (`rebalanceShares`). The rows below the edited one give way,
the last row first; an increase is capped at what they hold, a decrease is
never capped. The last unlocked row has nothing below it, so the rows above it
give way instead, nearest first. Locked types never absorb
someone else's change, and their total caps everyone else — with 90% locked, an
unlocked type cannot exceed 10%.

Editing a **locked** share sets it outright with no redistribution: the lock
shields it from other rows, not from you. That is the one way the total drifts,
and the panel then shows `+10 over` / `−8 under` and enables **Balance to
100%**, which scales the unlocked shares to close the gap (`balanceShares`). So
you can pin 3-room at 35% and 2-room at 25%, type them exactly, then settle the
rest in one click. If the locks alone exceed 100%, balancing scales everything
down together rather than failing.

Deleting a type hands its share to whoever is still unlocked. Rounding is to
0.1% with the residue dropped on the largest adjustable share, so the sum is
exact, not approximate.

## How the subdivision works

The mix is settled before any geometry is cut. The program solver turns the
footprint, the core count and the type shares into a fixed shopping list of
apartments, and `combinations.ts` deals that list onto floors and around cores.
Generate then enumerates a wide set of candidates at three independent steps:
which units land on which floor (A), which units gather around which core on
each floor (B), and the order they take around their core (C). Every candidate
floor is placed by both engines. **Apartments-first** (`freeform.ts`) works in
the two rows on either side of the corridor line: it fits the units of each
core's row along the facade, pulls seams onto support columns, lets end units
wrap the building corner as L-shapes and gives corridor stubs to the flanking
unit. An end unit's L stops early enough to leave the rest of its row room
for the smallest unit still to come — grid steps are borrowed back from it
rather than leaving a strip below every minimum. **Fragments** (`placement.ts`) cuts the floor into one fragment per core
and walks each fragment as a loop of 0.625 m stripes around the core, so its
plans show a vertical cut through the building. Both engines respect the same
rules: no room-deep part narrower than 6 grids (3.75 m), double-aspect units at
least 7 grids overall, every unit reachable from a core face, a corridor stub or
a lobby, and every corridor stopping three grids into the last unit it serves.

The results are scored and pruned in two stages. Per floor, grouping and
order the plans are scored on missing units, rule violations, area drift from
the brief, extra corners, and whether the largest unit sits at a building end;
the best five orders per grouping and five groupings per floor are kept,
mixing both engines so the vertical-cut family stays visible, and plans with
the same geometry under different labels count once. Then, because the floors
of a floor group are tied together by the mix and by the support columns, the
options are ranked as whole buildings: per floor group the eight best plans
of each floor are paired, the thirty best pairs by placement score are snapped
to the columns with their floors together (next paragraph) — more, up to 64,
while the group has fewer than 25 buildings without an amber column — and the
25 best buildings are kept. A building's score adds 40 per amber column, 4 per
column without a wall, and 15 per fragment that repeats identically on two
floors. Buildings with an amber column are not kept as options, and a floor
group left without any building is dropped; only when no building of any group
avoids amber columns are the least bad shown, with a warning in steps 06 and 07.
At most five floor groups × 25 buildings gives up to 125 ranked options; the per-floor
steppers still allow hand-picked mixes, which are snapped on the fly. A unit
whose placed area falls in another type's band is re-typed to it (marked with
an asterisk) rather than flagged. Generate runs in a Web Worker and reports
its stages; the ranked catalog comes back as plain data and is rebuilt on the
main thread. Dragging a core or moving a slider afterwards re-places only the
options on screen.

Every ranked building is finished by a post-process, `snap.ts`, that ties
walls to the support columns standing on the facades. A column is served once a wall of
any floor lands on it (building corners and core flanks count everywhere).
The snap walks all floors of the building together and repeatedly applies the
move that serves the most columns: a slide of up to 3 grids, a swap of the two
neighbours across the wall when a slide would leave one of them outside its
band, a zig-zag that moves only the part of the wall between the facade and the
corridor line, and as a last resort a move that re-types a unit as long as it
still fits some band. Every move keeps the width rules, keeps both units in a
partition of the floor, and slides a front door along its face when the wall
would cut it — or, when that face keeps no door width, moves the door to the
nearest other corridor wall or core lobby face the unit still touches. A second pass deals with columns no wall can reach: where a wall
sits within 4 grids on every floor, it moves that wall away to 5 grids on one
floor so the column has room for a partition later. The canvas shows the
outcome per column: filled when a wall of
that floor stands on it, dashed when another floor carries it, white when no
wall reaches it but there is room for a partition later, amber when a wall sits
too close to fit a room yet too far to snap.

### Facade rule and middle corridor (update of 2026-11-24)

An apartment needs straight facade for its rooms with a window: 4 grids per
room, one grid to spare on a single run (`frontage.ts`). Both engines cut with
it, and a building with an apartment that fails it is not offered. Where the
band on the far side of the cores would be deeper than 8.75 m (a building
deeper than 15 m with 6.25 m cores), the corridor runs in front of the cores
instead of beside them (`middleCorridor.ts`), 1.875 m wide, so that band is
1.875 m less deep.
What changed, what it measured and how to switch it off:
[docs/2026-11-24-update.md](docs/2026-11-24-update.md).

### Same plan on every floor

`buildCombinations({ ..., sameFloors: true })` restricts the building to one
floor plan repeated on every floor. It returns up to 18 recipes for one floor
(`sameFloorCounts`: counts per type whose units fill the floor inside their
area bands, nearest to the requested shares first), each marked `sameFloors`.
`buildRankedCatalog` sees the mark, places and ranks each recipe as a one-floor
building with all its rules (facade, columns, near copies) and repeats every
plan it keeps on all floors. The catalog and its snapshot have the usual form.
A column must then have a wall of that one plan on it, and the requested mix is
matched by one floor alone, so it is matched worse than with free floors. In
the app: the checkbox "Same plan on every floor" beside "Prefer different
floors". Without the flag nothing changes.

### Known limits

- Assumes a slab-like plan with all cores on one long edge (the frame flips
  automatically for cores on the other edge or for y-axis buildings).
- L-shaped plans (a right-angled outline with six corners and one inner
  corner) are cut at the inner corner into two bars, each needing a core wholly
  inside it, or a core of the other bar standing against the cut with a face:
  that core serves both, through a passage into the bar without one; each bar is planned as above and the floors are merged
  (`lshape.ts`, `wings.ts`). Only Apartments-first plans them; Fragments
  declines an L. Other outlines (U, T, more corners, turned) still use one
  frame along the bounding box.
- The snap moves walls that end on a facade; interior walls and the horizontal
  split between the two rows stay where the engine put them.

## Export file

**Export all options (JSON)** in the sidebar footer writes one file for the
last Generate. The file holds each kept floor plan once (snapped on its own),
and the ranked options — 125 buildings for a two-floor building — each with
its floors as snapped together, which is what the app shows. About 3 MB. All coordinates are world metres on the
0.625 m grid, `y` up as drawn on the canvas, rounded to millimetres. Polygons
repeat their first point at the end.

```
{
  "format": "apartment-mix-layouts", "version": 1, "exportedAt": ISO date,
  "units": "m", "gridStep": 0.625,

  "building": {
    "floors": 2,
    "contours":      [{ "id", "name", "points": [{x,y}, …] }],
    "cores":         [{ "id", "name", "type", "points": [...], "plan": [{ "kind", "points" }, …] | null, "accessStrip": [...] | null }],
    "supportPoints": [{ "id", "x", "y" }]
  },

  "types": [{ "id", "name", "color", "targetArea", "minArea", "maxArea" }],

  "plans": [{
    "id": "c0-f1-g2-o3-freeform",   // combo, floor, grouping, order, engine
    "combo", "floor", "grouping", "order", "engine": "freeform" | "strips",
    "recipe":    [["2r","5r","1r"], ["1r","4r","4r"]],   // per core, planned types in order
    "units":     [ExportedUnit, …],
    "corridors": [[{x,y}, …], …],
    "supports":  { "hit": [column ids], "awkward": [column ids] },
    "unplaced":  0
  }],

  "options": [{
    "index", "combo", "rank", "score",
    "plans":    ["c0-f0-…", "c0-f1-…"],           // the library plans it was built from
    "floors":   [{ "floor", "units": [ExportedUnit, …], "corridors": [...] }],   // as snapped together
    "supports": { "served", "unserved", "awkward", "moved", "swapped" }
  }],

  "current": {
    "index", "selection",
    "floors": [{ "floor", "plan", "units": [ExportedUnit, …], "corridors": [...] }],
    "supports": { "served": [...], "unserved": [...], "awkward": [...] }
  } | null
}
```

An `ExportedUnit`:

```
{
  "id", "typeId", "typeName",
  "area":          net area in m² (what the label shows),
  "geometricArea": wall-to-wall area in m²,
  "rings":         [[{x,y}, …], …],       // outline; more than one ring only for stubs
  "entrance":      { "a": {x,y}, "b": {x,y}, "inward": {x,y} } | null,
  "violations":    ["over its 60 m² net maximum", …],
  "plannedAs":     "3r" | null            // the brief's type when the unit was re-typed
}
```

- `entrance` is the door opening on the unit's boundary, from `a` to `b`;
  `inward` is a unit vector from the opening into the apartment. Doors sit on a
  core face or a corridor edge.
- A core's `type` is `stair-wrap` (type 1, 5.00 × 6.25 m, L-stair round one
  lift) or `twin-lift` (type 2, 5.625 × 3.125 m, one lift, a hall and a
  straight two-flight stair). A type 2 core carries a corridor strip along its
  entry edge, given as `accessStrip`; it is also part of every plan's
  `corridors`, and apartments left, right and above it open onto it. Its `plan` is the schematic drawing as polylines; `kind` is one of
  `elevator-shaft`, `elevator-cab`, `elevator-cross`, `elevator-door`,
  `entry-door`, `service-room`, `stair-run`, `tread`, `landing`, `lobby-line`,
  `hall-line`, `walking-line`, `walking-arrow`, `walking-start` (one point);
  rectangles are closed polylines. `plan` is null when the core is too small
  for the drawing.
- `plans[].supports.hit` lists the columns a wall of that plan stands on;
  `awkward` the columns no wall reaches and none could, because a wall sits
  within 4 grids on every floor. Column ids refer to `building.supportPoints`.
- Every plan in `plans` is snapped to the columns on its own; an option's
  `floors` are the same plans snapped with the building's floors together,
  which can differ where one floor's wall lets another floor's stay. Use
  `options[].floors` for a building, `plans` for a single floor. `current` is
  the option that was on screen.
- `options[].index` is the position in the app's option browser: floor group
  first, then rank within the group. `recipe` shows the intended order around
  each core; the placed order can differ where the snap swapped two neighbours.

To rebuild one option: draw `building.contours`, `building.cores` (with
`plan`), `building.supportPoints` and, per floor, the option's `floors[].units`
with their `entrance`s and `corridors`.

## Shape study

`scripts/shape-study.mjs` reads an export and lists the different unit
outlines per apartment type:

```
npm run shapes                                   # every *.json in export/
npm run shapes -- export/1_export_40m_sym_sp.json  # one export
npm run shapes -- export/studies                 # a folder: one page per export,
                                                 # index.html and all.shapes.html
```

It writes `<name>.shapes.html` next to the input. The study takes the
ranked options (`options[].floors`, the floors as snapped together) and
groups outlines that coincide after translation or mirroring (a shape and
its mirror image count as one). Per type the page shows every distinct
shape, drawn to a common scale, with its bounding box (m and grids),
outline area, net area range, corner count, how often it occurs and in how
many options. Every door position the shape was seen with is drawn in red,
darker where more frequent. The page sorts by occurrences, area, width or
corners and hides rare shapes. A folder run also writes `all.shapes.html`,
the general study: every option of every export in the folder counted as one
population, with each shape stating in how many exports it occurs, and an
`index.html` overview linking every page.

## Program solver

`src/mix.ts` is the pure-numeric part of spec §9.1 — no geometry:

```
gross    = footprint × floors
corridor = ½ × long side × corridorWidth, per floor   (placeholder rule)
net      = gross − cores × floors − corridor × floors
XX       = Σ share%_i × targetArea_i        # area 100 units in this mix need
divider  = net / XX                         # how many 100-unit packages fit
units    = round(100 × divider)
count_i  = largest-remainder apportionment of units by share_i
size_i   = targetArea_i trued-up so Σ count_i × size_i == net,
           clamped to each type's min/max band
```

The corridor allowance is a stand-in until corridors are drawn for real; it is
subtracted from the net exactly like the cores. The true-up spreads the drift
per *unit* (a type with 7 units absorbs 7 shares of it), and iterates so
unclamped types re-absorb what clamped ones refuse. The Program check shows the
adjusted size next to the wished one (`33→35 m²`).

It reports realized mix vs. target, realized average size, leftover area, and
warnings for: shares not summing to 100, target area outside a type's own range,
units exceeding core capacity, and drift the bands could not absorb.

## Combinations (`combinations.ts`)

Temporary preview between Program check and Placement — the web distillation of
the two Grasshopper prototypes (BFD packing + uniform adjustment; smart
multi-strategy distributor), without DataTrees. Two *independent* controls:

- **Combination** (slider, also on the canvas) — which units land on which
  floor. All packing personalities (balanced, clustered, staggered seeds) are
  run, duplicate floor splits are collapsed, and the distinct survivors are
  numbered. A split is only kept as dealt when every floor is *fillable* —
  its units' minimum areas fit the floor's net area and their maximum areas
  cover it. Otherwise units are moved or swapped between floors until every
  floor is (the building's mix never changes, only which floor holds what);
  a floor no move can fix is reported in the combination's warnings. After
  packing, each floor's areas are trued-up uniformly (band-clamped) so the
  floor's total lands on its net area.
- **Variant** (buttons) — how one floor's units are shuffled between its
  cores: *Balanced* (each core gets a spread of big and small), *Clustered*
  (big units together on one core), *Staggered* (seeded asymmetric). Changing
  it never changes what is on the floor, only who serves what.

One row in the preview = one core (a unit connects to exactly one core; cores
are treated as equals until the geometry pass decides which is which). All
strategies respect core capacity (slots) and floor area, and prefer mixing big
and small units — big units suit the floor ends, small ones sit opposite the
cores; rows display big-ends-small-middle.

> The five defaults in `src/types.ts` (`DEFAULT_TYPES`) are the HOWOGE figures
> from the Grasshopper definition: wished sizes 33 / 52 / 70 / 93 / 100 m²,
> area domains 27–40 / 40–60 / 60–80 / 80–100 / 100–115, mix 30/30/10/20/10.

## Files

```
src/
├── main.tsx            # entry
├── App.tsx             # state: shapes, tools, types, program, generate/export
├── Canvas.tsx          # SVG grid, drawing, vertex editing, pan/zoom, plans, columns
├── Sidebar.tsx         # the pipeline steps, Generate and Export buttons
├── generate.worker.ts  # Generate and Export off the main thread
├── catalog.ts          # candidate enumeration, scoring, pruning, assembly of an option
├── variants.ts         # the option space (A floor groups, B groupings, C orders) and browsing order
├── freeform.ts         # Apartments-first engine
├── placement.ts        # Fragments engine (stripe loop)
├── frontage.ts         # facade rule: straight facade an apartment needs for its rooms
├── middleCorridor.ts   # deep buildings: corridor in front of the cores, its allowance
├── snap.ts             # post-process: walls onto support columns
├── exportLayouts.ts    # the JSON export document
├── corePlan.ts         # schematic stair-and-elevator drawing of a core
├── supports.ts         # support column generation along the facades
├── combinations.ts     # floor/core packing variants
├── mix.ts              # program solver + share normalization
├── layout.ts           # shared layout types and the width/band rules
├── walls.ts            # wall factor (net ↔ geometric area)
├── geometry.ts         # polygon helpers, snapping, ortho constraint
├── types.ts            # shared types, GRID_STEP, defaults
└── styles.css          # design tokens shared with furnisher-app
scripts/
└── shape-study.mjs     # export → HTML study of distinct unit outlines per type
```
