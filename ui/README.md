# @spatialtimber/ui

The shared look of the SpatialTimber demo apps: tokens, styles, React components and plan drawing, used by every app of the ensemble. Its look follows the Design Studio (`repos/SpatialTimber-Building_Composer`); where the two differ, the studio as served wins.

## Use in an app

Start from your app's `web/src/App.tsx` as the template wrote it: it already stands in `AppShell`. Everything below comes from this package; an app writes none of it itself.

```tsx
import "@spatialtimber/ui/styles.css";
import { AppShell, Section, Busy, ErrorNote, useEngine, CanvasPill, RunLine } from "@spatialtimber/ui";

export function App() {
  const { state } = useEngine();                       // polls /api/health: ready, busy, down, unknown
  return (
    <AppShell app="layout" engine={state}              // app: your key in APPS (layout, structure, mix, furnisher, archive, studio)
      headerRight={<button className="st-topbtn">Export</button>}   // optional: your own actions in the header
      leftTitle="Apartment" leftBadge="A3"             // the panels' names (default Input, Result); a badge for the folded strip
      left={<Section title="Source">...</Section>}     // optional left panel: what goes in
      right={<Section title="This result">...</Section>}   // optional right panel: what it means
      run={<RunLine message="about 6 s on the GPU" action={<button className="st-btn st-btn--primary st-btn--sm">Generate</button>}>
             <span className="st-chip st-chip--on">A3 · 3 rooms</span></RunLine>}>   // optional run line at the canvas foot
      <div className="st-stage-fill">...</div>         {/* the canvas: your plan, 3D view or result */}
      <CanvasPill at="top-right" round><button aria-pressed>Rooms</button><button>Furniture</button></CanvasPill>
    </AppShell>
  );
}
```

- **The header** (`AppHeader`, inside `AppShell`): a 64 px bar across the window, light in both themes (the dark frame starts under it). Left: the SpatialTimber lockup (links to the launcher) with "Bauhaus-Universität Weimar & TU Dresden" under the wordmark, the tool's name in text and its one line from `APPS`. Right, in this order: your `headerRight` actions (use `st-topbtn` for a quiet text button), the engine's state, Home, About, light or dark, a hairline, and at the very right the ministry and Zukunft Bau logos under "Funded by", with nothing drawn around them (`PartnerLogos`). Do not add a header of your own or other logos.
- **The frame** (`AppShell`, the studio's): the canvas fills the window between the two side panels, edge to edge, told apart by its 0.625 m grid (off with `grid={false}`; the launcher has none). Each panel has its title and a fold button, scrolls on its own, resizes by the grip on its inner edge (240 to 560 px, double-click resets) and folds to a 40 px strip with its title upright and its badge; width and state are kept per app in the browser, once the visitor resizes or folds a panel; a new default width from the app replaces a width kept against the old one. Over the canvas: `CanvasPill` (glass pills at `top-left`, `top-right`, `left`, `bottom-left`, `bottom-right`; buttons inside with `aria-pressed` for the chosen one) and `run` with a `RunLine` (idle: chips, a message, the run button; running: `running`, `message`, `detail`, `progress` 0..1, `onStop`). In the gallery: "See the frame in a tool".
- **About** opens from the header: the project, the partners with links to their chairs, practice, duration, this tool's people (only those who worked on it, one line each with their contribution), coordination, supervision, funding, logos, version. All from `PROJECT` and `toolCredits(app)`; `credits` passed to `AppShell` adds a note under them; it no longer replaces them.
- **The version** is the build date (`YYYY.MM.DD`), set when you build with `appConfig(port)` from `@spatialtimber/ui/vite` in your `vite.config.ts` (the template does this).
- **Theme:** dark by default; the header's switch flips it. Use the tokens (`var(--st-ink)`, `--st-gray`, `--st-paper`, `--st-canvas`, `--st-clay`, `--st-line`, ...) and the component classes, never fixed colours, so both themes work.
- **Plans** on the stage: see "Plan drawing" below (`st-canvas` for the grid, `st-plan-*` classes, `planDetail`, `roomGroup`, `rampColour`).
- **Components:** `styles.css` brings fonts (Inter and JetBrains Mono, bundled, nothing fetched), tokens (`--st-*`), the studio's component classes (`st-btn`, `st-seg`, `st-tabs`, `st-slider`, `st-input`, `st-card`, `st-badge`, `st-toggle`, `st-table`, `st-toast`, ...), the dark theme and the frame. React parts: `CanvasPill`, `RunLine`, `Section`, `Busy`, `ErrorNote`, `EngineChip`, `useEngine`, `Mark`, `Wordmark`, `Glyph` (the app glyphs: isometric timber blocks, `animated` plays their loop, `size` in px; launcher tiles and the header), `Icon`.
- **Data:** `APPS`, `PROJECT`, `LAUNCHER_URL`, `VERSION`, `toolCredits`: names, ports, credits. Never written in an app.
- **Need something missing:** add it here rather than in the app; a stopgap in an app is marked `TODO(ui)`.

Gallery of everything: `npm run gallery` in the hub root, then http://127.0.0.1:8790/.

## Rules for every app

The rules for how every app looks and behaves are in **APP_RULES.md**: read it before designing a screen or a mock-up.

## Mock-ups

Use the guideline, do not invent it: a design board is never drawn by hand in HTML or SVG: it is the package's own components rendered to static HTML with the package's CSS, the way the design canvas is built.
1. Once: `node ui/canvas/build.cjs` (from the hub root) writes `ui/canvas/out/st.css`, the package CSS with both themes.
2. Write `apps/<app>/mock/boards.tsx`: it imports from `@spatialtimber/ui` as the app does and default-exports an array of boards `{ file: "Name.dc.html", title, w, h, theme?, sub?, body }`, `body` being React (`AppShell`, `CanvasPill`, `RunLine`, `ContextMenu`, `SelectionBar`, the `Plan*` components, `Section`, the `st-*` classes). Start from `ui/canvas/mock-example.tsx`.
3. `node ui/canvas/mock.cjs apps/<app>/mock/boards.tsx <out dir>` renders each board with react-dom/server into `<out dir>/<file>`, copies the CSS to `<out dir>/ds/spatialtimber/st.css` and writes a `canvas.json` with the boards in a row (an existing `canvas.json` is kept, since the canvas may hold a layout).
4. Publish `<out dir>/**` as `project/**` to the app's design canvas (publish_files).
A board is static: no effects, no state changes. Show each state as its own board (a selected room with its menu open, a run in progress).
What the package lacks for a board belongs in the package; meanwhile draw it in the app's own file, marked `TODO(ui)`, so it is easy to find and replace.

## Panels: one behaviour (2026-12-15)

The project lead's decision for the panels of every tool, the boxed version. Three levels: panel, section, row. Every row sits in one rounded box (card fill, hairline); hover brightens the hairline, nothing else moves.
- `Section fold summary open defaultOpen onOpen`: a click on the header closes the section; closed, the header shows `summary` (one line) at the right. Without `fold` it stays as before. In a side or bottom panel every Section is a card (2026-12-16): the head a band in the sans at 14 px, the content in `.st-sec-body` with the rows edge to edge; an opened row's content sits in a recessed strip, the same for every row, and clay (the stripe down the row and its strip) marks only what is on the canvas. Elsewhere (the main column, a dialog) a Section reads as before.
- `FoldRow({ title, summary, summaryOpen, open, defaultOpen, onOpen, selected })`: the chevron, the title, the summary at the right; opens in place. `ValueRow({ label, children })`: one control at the right, never folds, its label where the fold rows' titles stand. `st-rows` spaces rows by 6 px. `Chevron` alone for an app's own fold.
- The chevron says open. Clay says on the canvas now (shown or edited). The one selected mark, in every tool and both panels: a 3 px clay stripe at the left edge and the title in `--st-sel-ink` (clay-dark on paper, clay on dark); no clay border, no clay wash. `FoldRow selected`, `LayerSection` (the building rows, now with a chevron, open while the plan edits them), the preset tiles, `PerformanceCard` (both looks), `OptionCard`, `ShapeTile`, `PlanPreview`, the archive cards and `RankTable` (the row number in clay) all carry it.
- Toggles and choices: a measure and a plan edit let go on a second click; a preset and a ranked option are choices, one always on. `PerformanceCard` with `bar="range"`: once opened its head (the name and the value) stays the button, so a kept measure can be let go while the range bar takes the pointer.
- `MixEditor mixRow` (`mixOpen`, `onMixOpen`, `mixTitle`): the mix as a fold row, its shares as the summary; the three steppers are value rows.
- The thin minimal scrollbar on every scrolling part of the shell (`.st-app` and its dialogs), at no weight so an app's own rule still wins. `.st-side-fill`: a panel with a fixed head and one scrolling part below (the part in `.st-side-fill`; the panel stops scrolling as a whole).
- Section tag: a short fact (a count, a reference). Title and tag together are at most 24 characters: at the narrowest panel (240 px) that is what fits beside either header look (measured 2026-12-15: beside "Performance" 13 characters, beside "Where the area goes" 4). A title of 20 characters or more takes no tag. It stays on one line; a longer tag is cut with an ellipsis and shows in full in its tooltip. An instruction or a longer sentence goes in `note`: one quiet line under the header, shown while the section is open.


## Small parts (2026-12-15)

In `parts.tsx`, sample "Small parts" in the gallery. Rules 20 to 25 of `APP_RULES.md` say when to use them.

- `Tabs({tabs, value, onChange, label?})`: panel tabs, `tabs` as `{id, label, count?, disabled?}`. The tab in use is in ink with an ink underline (`.st-tab.active` changed from clay to ink everywhere).
- `Tag({children, tone?: "plain" | "changed" | "warn", title?})`: a read-only word or number, mono on a hairline.
- `ChangedDot({title?})`: the changed mark, a 7 px dot in the new token `--st-changed` (light #9A6F1E, dark #D9AE5C).
- `IconButton({icon, label, onClick?, tone?: "danger", pressed?, disabled?, size?: "sm" | "md"})`: a square ghost button, 26 or 32 px, `label` as tooltip and accessible name.
- `ShareBars({rows, unit?, onHot?})`: one bar per type, `rows` as `ShareRow {id, label, share, target?, count?, colour}` (shares 0 to 100): the reached share in the type colour, an ink tick at the target, share and count. `onHot` reports the row under the pointer.
- `SplitBar({parts, keys?, label?})`: one bar split by count with a key under it, `parts` as `{id, label, value, colour}`.
- Icons `brief`, `pin` and `seal` added to `Icon`.
- A panel head that stays while the part below scrolls: put the scrolling part in `.st-side-fill` (in since d2d1a21).

## Panel actions (2026-12-15)

- The project lead: clickable items in panels must be recognisable. Inside a side or bottom panel, every `st-btn--ghost` and `st-btn--secondary` has a resting box: a hairline, a 5 % ink fill, ink text and an optional leading `Icon` (grey, ink on hover); hover deepens fill and line. No clay, so it stays apart from the selected mark and from values. `st-btn--panel` gives the same look outside a panel.
- No change is needed in an app that already uses ghost or secondary buttons in its panels. Give each action a leading icon where one fits (plus for Add, swap for Pick another, layers for Set in 3D).

## For the studio's panels (2026-12-15)

- `AppShell` `leftOpen`/`onLeftOpen`, `rightOpen`/`onRightOpen`, `left2Open`/`onLeft2Open`: the open state held by the app, so a button outside opens a folded panel; the width stays the panel's.
- `FoldRow control`: a control at the right end of the head (a `st-toggle` for a criterion or a strategy); a click on it does not fold the row.
- `PerformanceCard meter` (an app's own bar in place of ui's, such as the studio's MeasureStrip), `limit` (0..1, an ink tick at a limit; a lower-is-better measure gives its share and the limit's share) and `waiting` (the value reads "…", the bar is pale).
- A `.st-select` in a `ValueRow` takes the row's height (28 px).
- A Section or FoldRow summary may be a small picture (a mini bar): pass it as the `summary` node; it sits on the text's middle line.

## The run button: a tab hanging from the header (2026-12-15)

- The project lead picked alternative E on the Mix's canvas. `RunButton` with `AppShell runAt="top"` hangs from the header's lower edge at the canvas top centre: square top corners, rounded bottom ones (`--st-r-md`), 40 px high, a small shadow only.
- One run button in every tool (2026-12-15, for the studio's Run): `RunButton` also has `state` "failed" (clay, refresh icon, a press runs again), "done" (nothing to run: quiet, a check, not pressable) and "waiting" (quiet, dots, not pressable); `menu` (`RunMenu`: label, items, value, onChange, hint) splits a chevron off the right end for a choice for the next press, keyboard included, a dot while a choice other than the first is set; `onPreview(on)` on hover and focus in idle and failed, for the app to show what a press would do; `onBlocked` makes a blocked button a way to what is missing; `look="inline"` is the same button with round corners in ink, for a bar of the app's own (it reads on clay). The same props work in both placements, so moving a run from an app's bar to the hanging tab is one line.
- A choice inside the run (2026-12-15, the Mix's floors choice, the project lead's way B): `RunButton`'s `choice` (`RunChoice`: label, items `{id, label, title?}`, value, onChange, disabled, title) puts a segmented control inside the tab, right of the run part, on a darker inset with the picked segment in ink. A click sets the choice and never runs; arrow keys move between segments. It shows in every state but running; `disabled` (with `title` saying why) and "waiting" grey it out. It goes with `menu` too.
- `SidePanel` is AppShell's side panel for an app that keeps its own frame: put it in a row with the class `st-frame`, with the same props as AppShell's panels plus `side` and `slot`. Two panels on one side: two SidePanels with the same `side` and different `slot`s (e.g. "right2"), the outer one at the row's end. `defaultOpen={false}` folds a panel on a first visit; the visitor's own fold or open is kept after that.
- Idle: clay with the play icon, the label and the estimate in mono. Running: paper with a clay edge on its three free sides, the progress as a fill behind the message, the stop button inside. Blocked: quiet, the reason in `--st-warn`.
- Every tool with one run action uses it in this place.

## Side panels: head slot, strip mark, over the canvas, pulse (2026-12-15)

- `AppShell` takes per panel (left, left2, right): `…Head` (a slot in the open head before the collapse button), `…Mark` (above the title on the folded strip, e.g. `ChangedDot`), `…Badge` (the count under it, as before) and `…Pulse` (a number; each change lights the panel's edge in clay for a second, only lit with reduced motion).
- Dragged narrower than 150 px a panel folds to its strip. Dragged wider than its column's widest (560 px, or a quarter of a wide screen) it lies over the canvas with a shadow, up to 900 px or 70 % of the screen; the canvas keeps its width.
- Sample: the gallery's own frame (the pin in the States head pulses it, the Controls strip has a mark and a count).

## Panel type sizes and fixed colours (2026-12-15)

- Five panel sizes in `tokens.css`: `--st-fs-panel-title` 13 px (row, card and tab titles, body text), `--st-fs-panel-text` 12 px (notes, keys), `--st-fs-panel-value` 11.5 px (figures, mono), `--st-fs-panel-meta` 10.5 px (section heads, row summaries, tags), `--st-fs-panel-micro` 9.5 px (table heads, section tags). Use them for anything in a side panel; ui's own panel parts use them.
- Colours that stay the same in both themes: `--st-ink-fixed`, `--st-white-fixed`, `--st-gray-fixed`, `--st-gray-2-fixed`, for text on ramp chips and type colours, the white logo strip and the QR card. Text on clay is `--st-on-clay` (white in light, ink in dark).
- `MEASURE_NONE` (`--st-measure-none`): a room or apartment the measure says nothing about.
- No hex value is left in `app.css` outside token blocks. `plan.css` keeps the drawing colours that `PLAN_SPEC.md` fixes.

## Results and measures

- **Results under the canvas:** `AppShell` `bottom` (content), `bottomTitle` (default "Results"), `bottomCount` (a ReactNode: the number in `<b>`, shown large, then a short breakdown), `bottomHeight` (default 260). No grid; resizes by the grip on its top edge (120 to 720 px), folds to a 40 px bar; kept per app.
- **PlanPreview** `{ plan: PreviewPlan, size?, yUp?, fill?(roomId), title?, sub?, selected?, onClick? }`: a small plan at level 1 in a card, walls by kind (from `plan.walls`, the grid-line runs) so the facade reads, windows, no labels, no grid. `PreviewPlan` is the archive's shape: `{ rooms: { id, type, polygon, windows? }[], walls?: KindRun[] }`. `yUp` flips an engine's frame; `fill` colours rooms by a measure (`rampColour`).
- **MeasureBlocks** `{ value 0..1 | null, label?, text? }`: ten blocks on the measure ramp, read-only (APP_RULES 9). **PerformanceCard** `{ label, value, unit?, share 0..1, compare? }`. **AreaWaffle** `{ rooms: { group, area, name? }[], cols?, cell?, legend? }`: one square per m² in the rooms' colours, the legend under it.
- **PlanOutline** `{ points, kinds (per segment), k, side? ("mid"), entrance?: { seg, t0, t1 } in metres along the segment, selectedSeg?, selectedPoint?, onPointDown?(i, e), onSegClick?(i), onEntranceDown?(end, e) }`: an outline being edited, each segment a wall band of its kind (corridor with a thin line along its middle, core dashed), split ticks where the kind changes, the entrance zone in clay with end handles, square corner handles; `selectedSeg` draws that side as a clay dashed line on its centre line, 4 px, the dashes running (still under reduced motion), with a white capsule handle across its middle (`onSideDown`, ns or ew cursor). Corners are clay dots in the PlanPoints look, shown only while `over` or with a selection (`corners`: "active" default, "always", "never"); `over` (the app hit-tests) draws the whole outline in clay, 3 px. `outlineSideMenu(points, i, k, {w, h}, view)` places a side's ContextMenu beside the side, outside when it fits, else inside. The app does the dragging: corners are only selected and removed, a side is dragged by its handle.
- **PlanPlaced** `{ plan: PlacedPlan, outline, kinds, k, at?, yUp?, fill?, labels?, half? }`: a found interior placed in a visitor's outline at level 1, its walls taking the outline's kinds (a room face whose wall centre line lies on an outline segment takes its kind, the rest inner), windows, doors, labels at the point farthest from the walls. `PlacedPlan` is PreviewPlan plus `doors: { at, into, entrance? }[]`. Draw `<PlanOutline bands={false}>` over it: the outline as a line (dashed for a corridor, dotted for a core), the entrance, the handles.
- **PlanPoints** `{ points: { at, off? }[], k, selected?, onSelect?(i) }` with `POINT_ACTIONS` (leaveOut, useAgain) for its ContextMenu: fixed points on the facade (the layout's partition points), used as a clay dot, left out as a dashed ring.
- **Icons** for the outline editor: `wallFacade`, `wallParty`, `wallCorridor`, `wallCore`, `entrance`, `pen`, `pointAdd`, `pointRemove`.

## Engine-fed plans

- **PlanApartment** takes `points` (or `rings`, several shapes of one apartment) as well as `x y w h`, its label at `at` or at the point farthest from its edges (`labelPoint`); `outline={false}` draws it filled with no outline (a level 1 apartment with no interior yet).
- **PlanWalls `centreLines`**: rooms given on their walls' centre lines, touching, as an engine gives apartments. Each edge's kind is read there (`kindOf`, else facade where nothing touches it and party where a room does), the edge is brought in by half its wall (`insetPolygon`), and the walls are drawn from those faces. No inset step in the app.
- **PlanColumns** `{ points: { id?, at, state? }[], k, panel?, level? }`: timber columns as the studio's supports, a square of the panel's width in the wall ink (at least 5 px), with a hairline in the canvas colour from level 1. A point's `state` (ColumnState) says whether a wall stands on it: `served` (or none) filled, `unserved` an empty square with a warning edge, `awkward` filled in the warning colour; those two at least 7 px.
- **PlanColumns** `selected`, `hover` (index or null): a clay square ring 4 px outside the column, at 45 % for hover; `onPick(i, e)` adds a 16 px hit square on each column.
Caution as text and thin lines uses `--st-caution-ink` (a darker ochre in the light theme, readable on paper; the same as `--st-caution` in the dark); fills and hatches keep `--st-caution`. `st-alert st-alert--caution` is the alert in caution. On clay or another strong fill no caution colour reads as text: keep the words in ink (or `--st-on-clay`) and put `<i className="st-caution-mark" />` before them.
- **PlanTooLarge** `{ outline, frame: [short, long], k, words?, model? }`: an input outline too large for a model: the outline in caution, the part beyond the frame hatched in caution, the frame a dotted caution box at the outline's corner, one line under it saying by how much; nothing while it fits. With **PlanHandles** `tone="caution"`. Gallery: Plan, "Outline too large for a model".
- **PlanSupports** `{ points: { at, inward?, label? }[], k, outline?, selected?, ghost?, onPick? }`: support points on the outer walls (where inner walls may meet them; the Layout Generator's input): a hollow clay ring 9 px with its number 24 px inside along the wall's inward normal (given per point, or found from `outline`, the corners as drawn); `selected` filled; `ghost` a dashed ring where the next click would place one; `onPick(i, e)` a 14 px hit circle. Legend: **SupportLegend** `{ count?, label? }`, a small clay ring. Gallery: Plan, "Support points".
- **PlanCore** `selected`: the running clay dash round the core and a white capsule on each end across the corridor (`onHandleDown(end, e)`) to drag it along.
- **useOutlineEditor** `entrance: false` (no entrance zone, a drawing closes all facade; `validOutline(o, min, false)` skips the entrance check), `kinds: []` (no kind entries), `sideEntries(side)` and `onSidePick(id, side)` for the app's own side-menu entries (for a building outline, as in the Apartment Mix).
- **ColumnLegend** `{ states?, labels? }`: the column states named, in the KindLegend look.
- **PlanApartment `empty`**: an apartment with no rooms yet, filled with the studio's no-design hatch (`#st-plan-hatch-nodesign` from PlanDefs, 7 px at 45 degrees, mute lines on paper) instead of its type colour, for an app that wants it. The Apartment Mix draws every apartment in its type colour.

## Plan level 0: rooms

- One interior is drawn in a style of its own, `PlanRooms` (src/rooms0.tsx), next to level 0: apartments. Both stay: apartments for a floor, rooms for one interior (cards, results strips, a placed plan, the archive canvas).
- Rooms are flat fills (group colour, or `fill` by id from the measure ramp), no wall bands, no windows, no doors. Walls, three weights in one ink: between rooms a solid line in the ink at 90 %, unbroken from junction to junction, 2 px below 12 px a cell (cards), 3 px above; the apartment's own walls one closed contour, dashed, 1 px dash 3 2.5 below 12 px a cell, 1.5 px dash 6 4 above; the facade a band on the contour, 6 or 9 px, its ends flush with the contour's outer face. Weights from `roomsWeights(cellPx)`.
- Corners within `snap` (0.1 m) of the 0.625 m grid are put on it, an open side has no gap, the entrance is a clay line across the wall. Labels (name, area) from 14 px a cell, only where they fit. `windows` and `doorWidth` are accepted and ignored.
- Outer wall kinds from `outline` and `kinds` (a visitor's outline) or `plan.walls`; `half` is how far a room face lies inside the centre lines (0 for rooms given as touching cell unions).
- Cards: `<PlanPreview look="rooms">`.

## Exploring a pool

- `ParallelPlot<R>({ rows, axes, value, ranges, onRanges, colour, picked, onPick, height, width, smooth })`: rails with a histogram beside them, ticks at the ends and middle, a categorical axis as colour blocks (`categories`); smooth lines, out of range faint, in range on the measure ramp by `colour` (0 to 1); drag on a rail for a range, drag a handle, click a rail to clear, click a block to toggle, click a line to pick: the picked line bright with value pills. `inRanges` filters rows the same way. Types `PlotAxis`, `PlotRanges`, `PlotValue`. Classes `st-pcp-*`.
- Canvas pills of a result viewer: `PlanPager` (name, n of N, previous, next), `ZoomPill` (out, level, in, Fit), `RampLegend` (a measure and its ramp). `KindLegend` lists the outline's wall kinds.
- Panel pieces: `OptionCard` (icon, title, line, count, switch), `ShapeTile` (a preset shape), `BigCount` (a search's total and its parts).
- `PerformanceCard look="row"` (name and value on one line, blocks, comparison and `note`), `selected` and `onClick` for the measure shown on the plans.
- `PlanPreview` `tag` and `value` for a result card's caption row; `PlanRooms` `score` puts a dark score chip between a room's name and area.
- The results region (`st-bottom`) now takes the card tone, apart from the canvas.
- `KindLegend` takes `labels` (by kind) to rename its entries, e.g. `kinds={["facade", "party", "entrance"]} labels={{ facade: "outer wall", party: "inner wall" }}` for the archive's two wall kinds.
- `ScaleBar({ pxPerM, min = 48 })`: the plan canvas's scale, a ticked bar of a round length (0.5 to 50 m) at least `min` px long, the length in mono, in a pill like `ZoomPill`; put both in `st-zoomrow`, the scale first.
- `NorthMark({ deg, size = 18 })`: where north is, a circle and one line from its centre to the rim turned `deg` clockwise from up, in a round 30 px pill like `ScaleBar`, named "North, n degrees clockwise from up" in EN and DE. First in the zoom row (`ZoomCanvas` and `CanvasFoot` prop `north`).
- `ParallelPlot` `accent` (the shown measure's rail in clay), `bins` (24), tick marks, value pills right of the rail, neutral ink lines without `colour`; `PerformanceCard look="row"` blocks as ten full-width segments; `AreaWaffle fit` spans its width; `RampLegend wide` stretches across a canvas foot; `Section look="label"` heads in the sans, 12 px bold capitals.
- Handles easy to find: cursor ns-resize over a range end or its value pill (an end catches within 12 px), crosshair over a rail (drag a new range), grab over the range bar (drag it to move the range whole, span kept, clamped to the axis; a click without movement clears it); a hovered handle fills full ink with a 1 px clay ring. The live demo is in the gallery under Parallel plot.

## Performance measures

- Gallery: Performance measures, Parallel plot.
- `PERFORMANCE_MEASURES`: the eight measures in the panel's order (Furniture fits, Efficiency, Daylight, Windows, Walk-through rooms, Open kitchen, Wet rooms on the facade, Shafts), each with `kind` bar, steps or share, its text, what the plan draws and its plot axis. Types `PerformanceMeasure`, `MeasureKind`.
- Every bar reads longer is better. `PerformanceCard bar="steps"` with `steps` and `step` for a count (`MeasureSteps`: one segment a step, best first, this one raised in its ramp colour); `bar="share"` for a choice (`MeasureShare`: the share of the type that chose the same, solid clay).
- On the plan (measurePlan.tsx, plan metres, `k` metres per px; put `PlanDefs` in the svg for the clay hatch `#st-plan-hatch-bad`):
- `PlanDaylight({ cells: { x, y, s, d }[], k, reach = 3.75, dark? })`: each day-room cell by its distance to a window, clay (bright, high) at the window to oat (dim, low) continuously (`rampMix`), beyond `reach` or `d` null hatched in clay, a pill per dark patch.
- `PlanRoomMark({ points | rings, look: "good" | "bad" | "faint", label?, at?, k })`: oat with a window, clay hatch (no outside wall, the hall), washed out (a room the measure leaves out).
- `PlanAccessTree({ entrance, routes: { points, through? }[], rooms: { at, label?, crossed? }[], k, tag? })`: the walking routes as smooth lines (`smoothPath`), clay through another room, a ring on the crossed room, the entrance a clay square. `AccessGraph({ root: AccessNode })` is the same tree for the card, smooth branches, walk-through and crossed marked.
- `PlanShafts({ shafts: { at, n? }[], pipes, fixtures?, k })`: numbered shaft squares, drains dashed in clay. `PlanMeasureLine({ points, k, dashed, label? })`: the open kitchen's side. `PlanMeasurePill`: the clay or ink pill they use. `MeasureLegend({ items: { mark, label }[] })` names the marks under the plan.
- `ParallelPlot` `onAxes(ids)`, `spare`, `active`: the visitor edits the axes on the plot. Pointing at (or tapping) a head shows × (remove; its range is let go) and a grip (drag to reorder, a dashed ghost line at the drop slot); a dashed + slot at the right end opens a list menu of `spare`.

## Target mix editor

`MixEditor<T extends MixType>` is the studio's target mix interface with its behaviour kept: steppers (storeys, apartments per core, corridor), the capacity line, a share bar with draggable borders, one row per type on a shared m2 axis with draggable ends and target, a click on a row for its exact numbers.
The shares' balancing is the apartment mix engine's: pass `balance` (balanceShares, used at the start of a border drag when the sum is not 100) and `rebalance` (rebalanceShares, for a typed unlocked share), or `onShare` to take typed shares yourself. Never copy them into an app.
Props for the app: `program` and `onProgram` with `limits`, `capacity` (from `capacityOf`, null shows `capacityEmpty`), `counts`, `drawn` (dots per type name), `diversify` and `onDiversify`, `warnings`, `colour` (default `mixColour`: TYPE_COLOUR by name), `disabled` with a `note`, `onAddType`, `onRemoveType`, `onReset`.
The pure rules are exported and tested (`npm test` in ui): `borderPlaces`, `dragBorder`, `pickBorder`, `axisOf`, `rangeTo`, `grouped`, `capacityOf`, `frameQueue`; `MixStepper` is the one-line stepper. Classes `st-mx-*` in app.css.

## Layer sections and ranked options

`LayerSection` is one layer as a card: `name`, `set` (the mark), `selected` with `onSelect(on)` (a click in the card selects, a click on the title of the selected one lets go), `off` (rows greyed, "placed when you pick"), `help` (a "?"), `tag`, and a foot line with `onPlace` ("Place again"), `onClear` and `hand`.
Inside: `LayerRow` (name left, a value or a control right), `LayerStepper` (− value +, with `step`, `min`, `max` or the app's own `onMinus` and `onPlus`), `LayerChoice` (a small segmented pick, the core type 1 | 2), `LayerNote`.
`RankTable` lists generated options: `columns` {key, label, title, higherBetter, sortable}, `rows` {id, values, text, titles, n, lead, inUse}, each value a chip on the measure ramp from pale (best of the list) to clay (weakest), an unknown as a dashed "[n]". `sort` and `onSort` (the column heads, and with `sortRow` a "Sort by" row), `selected`, `onPick`, `onHover`, `action` (a Use button on the selected row), `lead` (a column for a mix bar or a plan), `limit` with "N more below".
`rankCells` and `rampStep` are the studio's own rules for the places and steps.

## Interiors on a canvas and their panels

Shared by the Apartment Archive and the Layout Generator; the archive's original names on the left, ui's on the right where they differ.
interior.tsx: the server JSON types (Plan to `InteriorPlan`, Row to `InteriorRow`, Furniture to `InteriorFurniture`, MeasureDetail to `InteriorMeasures`, AptType to `InteriorType`, plus `InteriorRoom`, `InteriorDoor`, `InteriorWallRun`), D to `flipY`, PlanDetail to `PlanDrawing` (ui already has the type PlanDetail, the level 0 to 3), View to `CanvasView`, and unchanged `ZoomCanvas`, `FurnitureLayer`, `withClearRooms`, `boundsOf`, `Bounds`, `detailLevel`, `BoardSize`, `outlineOfPlan`.
interiorPanels.tsx: Tile to `PlanTile`, Performance to `PerformancePanel`, Head to `PanelHead`, MEASURES to `INTERIOR_MEASURES`, Measure to `InteriorMeasure`, share to `betterShare`, AccessTree to `InteriorAccessTree`, newMeasureLegend to `measureLegend`, and unchanged `RoomWaffle`, `PlanLegend`, `measureFill`, `MeasureOverlay`.
Efficiency on the plan: `EfficiencyUnder` in PlanDrawing's `under` draws the ways from the entrance as clay bands `WAY_M` (0.9 m) wide with the hall hatched; `gettingAround(plan, detail)` gives that floor in m² and as a share; `PlanLegend` takes `detail` to name it. The Performance bars show `perf` (0..1, full is as good as it gets, solid on every line) with the rank in the type under it; the open kitchen is not in the panel. Windows on the plan: `WindowsUnder` in `under` draws each window's light as a soft fan, clay (bright) at the window to oat (dim) 3 m in, clipped to the rooms of the window's light space (`InteriorRoom.space`: an open kitchen and its living room are one), over rooms in `WINDOWS_GROUND`, the oat end (measureFill gives that for win); `DaylightUnder` runs the same way, lit clay, dim oat; MeasureOverlay marks rooms with no window. Tiles (`st-ar-cards`) keep 104 px and the panel shows as many columns as fit. Room-type highlight: `RoomWaffle`, `PlanLegend` and `AreaWaffle` take `highlight` and `onHighlight(group)`; pointing at a square or a room legend entry gives its group, and with the same state on `PlanDrawing highlight` the other rooms fade to 18 %, the furniture to 45 %, the other squares and legend marks fade too; leaving restores all. `FurnitureLayer look="analysis"` draws the furniture in dark ink, for plans coloured by a measure.
CSS: the archive's `ar-*` classes as `st-ar-*` (st-ar-left, st-ar-cards, st-ar-card, st-ar-float with data-at, st-ar-search, st-ar-placed, st-ar-note, st-ar-head ...). Gallery "Interior on a canvas" runs on one real interior saved from the archive (gallery/fixtures).

## The canvas of every app (APP_RULES.md 15 to 19)

`ZoomCanvas` is every app's canvas: wheel zoom at the pointer, drag to pan, Fit, the zoom row bottom right (default `zoomAt`). New props: `legend` (the one centred foot pill), `kinds` (KindLegend bottom left), `footClear` (px to lift them over a run line at the foot), `yUp` (bounds, children and pointer y up), `onDoubleClick(p, e)`, `onLeave`, and `onPointer` gets the view as its fourth argument. On a narrow canvas the slots stack themselves (1100 px, 640 px); Fit keeps the drawing clear of them. `minFit` (default 8 px a metre) lets Fit go lower for a tall drawing such as stacked floors; wheel and zoom pill then go down to the same floor (otherwise 6).
`onView(view)` reports each new view before paint. A legend that appears or changes height does not move the plan: Fit reserves the legend slot at `legendReserve` px (default 52, three rows) plus the pad, so a measure switched on changes only the overlay. `measureFoot(host, legendReserve?)` takes the same reserve. `CanvasFoot` (legend, kinds, zoom row) and `measureFoot(host)` are the same foot for an app with its own canvas (host class `st-zc`, `--st-foot`). KindLegend has the kind `inner` ("inner wall").
`ZoomCanvas` and `CanvasFoot` take `north` (degrees, a NorthMark first in the zoom row; CanvasFoot shows the row with north alone when it has no zoom) and `foot`: "centre" (default, unchanged) or "strip" (the studio): one row along the foot, the kinds and then the legend at the left (`.st-foot-strip`, wrapping 420 px short of the right edge, rising one line above the tools below 760 px of canvas), north, scale and zoom at the right (`.st-foot-tools`), in the strip one pill with thin dividers. A 3D view renders the same CanvasFoot without `pxPerM` (no scale) in a host of class `st-zc`, so its foot stands where the plan's does.
`CanvasFloat` places any other floating piece (top-left, top-right, top-right-2, top-center, bottom-left, bottom-center, bottom); `TypeLegend` is the Mix's foot legend (types in their colours, with `columns` the column states).

## Centre line network and outline editor

- `MeasureBlocks` and `PerformanceCard` draw one solid bar by default (`look`/`bar` "solid": a track filled to the share, the ramp from oat to clay along it with no gaps); "blocks" keeps the ten segments. With `layer(k, { placed: true })` the outline editor keeps the outline on top of the placed plan all the time, the hover look made permanent: the 3 px clay line (st-outline-on) leaving out the selected side, whose own running dash (clay, round caps) then shows with real gaps, the entrance band as usual; hover there adds only the corner points, the entrance zone with it; hover only adds the corner points.
- **Outline editor** (`outlineEdit.tsx`): `useOutlineEditor({ value, onChange, grid = 0.625, minCorners = 4, kinds, entranceLength = 2.5, onDrawn, onPlace })` runs every state of the spec on any pan and zoom canvas. The host passes pointer events as metres on the canvas (y down) with its metres per px (`pointer(kind, q, k, e)`, `doubleClick(q, k)`; true when used, so the host does not pan). It draws `layer(k, { placed })` in its svg and `menu(view, size)` over the stage. The outline menu takes `outlineEntries(shapes)` and `pickOutline(id, shapes)`. The outline is `EditOutline` { points (y up), kinds, entrance }; every change passes through `withEntrance`. `OutlineTools` is the tool pill (Draw outline, Shapes with `ShapesMenu`, the hint, Cancel); an app adds its own toggles with `tools` (`OutlineTool` { id, label, icon, pressed, onClick, title }, after Shapes, hidden while drawing) and replaces the hint with `hint` while one is pressed. Icon `support` (a ring on a line) for support points. The pure operations, each null when refused: `splitAt`, `removePoint`, `slidePoint`, `moveSide`, `tidy`; also `withEntrance`, `validOutline`, `closeDrawing`, `alignTip`, `cornerKey`. Hit radii in px: entrance ends 9, the side handle 14, points 10, sides 10. The gallery has it live under Outline editor.
- `PlanCentreLines` draws walls edited by their centre lines: `net` ({ nodes: {at}[], segs: {id, a, b, kind?}[] }) in metres, `k` metres per px, `yUp`. Lines dashed clay at rest, solid 2 px on hover, 3 px selected; nodes 7 px circles, hollow at rest (clay edge, a transparent fill that still takes the pointer), filled on hover, clay with a white edge when selected; `ghost` a dashed square where a point would be added. `onSegDown` and `onNodeDown` get the index; the selected segment is drawn as a selected outline side (the running clay dash) with the white capsule handle across its middle (`onSegHandleDown`, ns or ew cursor: the app moves the wall); `lineSideMenu(a, b, k, {w, h}, view)` places its menu beside the line on the side that fits, never across. The app keeps its model and its dragging.
- Helpers: `nearestOnNet(net, p, within)`, `addCentrePoint(net, seg, at, grid?)` (splits the segment, both halves keep its kind), `removeCentrePoint(net, node)` (joins the two segments at a point between exactly two, else null). Menu entries: `CENTRE_LINE_ACTIONS` (addPoint, removePoint).
- Classes `st-cl-*` (the furnisher's fu-cl look).

## Plan drawing

Apartments in the old demonstrator's apartment-type pastels (1r peach, 2r clay, 3r olive, 4r sky, 5r amber); measures on the ramp from oat to clay; rooms in the apartment types' own hues, one per room function (living and studio a quiet plum, the project lead's L3 of 2026-12-16, so clay stays the highlight and big rooms do not dominate; kitchen olive, bedroom sky, children amber, bath teal, WC light teal, hall grey), 62 % over the dark canvas and 55 % over the light one, so rooms and types read as one family (the project lead's pick A on the room colours board, 2026-12-15). The same hue means a room function inside an apartment and a type on a floor: the two are not shown in one view at the same level. Clay is the one highlight colour (checks, the chosen item, the main button). The rest follows the studio's design canvas, simplified.

The drawing rules hold for every app. In short: geometry in metres scales with the zoom, lines and text do not.

- Plans are SVG in metres inside `<svg class="st-plan">`, on a stage with the class `st-canvas`: the grid of 0.625 m cells at 7 % ink with a stronger line every 2.50 m at 14 %, over the whole canvas. Set `--st-cell` (one cell in px from the zoom) and `--st-grid-x` / `--st-grid-y` (the plan origin on screen in px) so the grid lines up with the plan; `data-minor="off"` below 4 px.
- **Screen units** (rule 1): `planK(cellPx)` is metres per screen px. Every `st-plan-*` stroke is in screen px with non-scaling-stroke and overrides a `strokeWidth` on the element (`PLAN_LINE_PX`: furniture 1.1, details 0.7, door leaf 1.6, swing solid, glass 0.8, dimensions 0.8, selection 2.5). Text sizes: `PLAN_TEXT_PX` times `k` (the components do this). `PLAN_LINE_M` and `PLAN_TEXT_M` stay for older code; do not use them for new drawing.
- **Draw in this order**, all inside the svg: rooms (`st-plan-room` with `data-room` from `roomGroup(type)`), `<PlanWalls rooms>`, `<PlanWindow>` per window, `<PlanDoor>` per door, furniture, free areas, `<PlanLabel>` per room, the selection, `<PlanDimension>`. Put `<PlanDefs k>` once (the hatch).
- **Walls** (rule 2, three kinds): `<PlanWalls rooms={polygons} kindOf>` draws each run of a room's boundary at its kind's thickness, measured outward from the room's face (`WALL_M`): `facade` 0.35 m; the apartment boundary `party`, `core` or `corridor` 0.25 m; `inner` 0.15 m (the archive's gap). These are for the drawing only; the studio's model gives every wall a 0.15 m panel. Solid fills (`st-plan-wallfill` with `data-kind`), no outlines.
  - Where the kinds come from: for archive plans, `kindOf={kindFromRuns(case.walls)}`. The archive keeps a kind per outline cell side, and the Furnisher's `cases.json` carries it as runs on the wall's axis (half a panel outside the room faces). Runs split wherever the kind changes, also along a straight wall. Where no kind is given (hand-drawn rooms, `other`), the probe decides: no other room within 0.25 m outward makes a facade, the rest is inner.
  - Settings: one thickness (`facade`, `boundary`, `inner`) and one side per kind (`facadeSide`, `boundarySide`, `innerSide`: `"inner"`, `"mid"` or `"outer"`, which face of the wall the room's edge is, for rooms traced over an image). `outer` and `outerSide` stay as the facade's older names.
  - Picking a wall: `onSelect(id, kind)` makes the runs clickable, and `selected={id}` outlines one in clay. Run ids are `"room.n"`, stable while the rooms and kinds stay. The tool that reassigns a kind is the app's: keep the user's choices and feed them back through `kindOf`. `wallRuns` and `runAt` give the runs and the run at a point.
  - Openings by kind: windows only in a facade (`windowAllowed`). The entrance on a corridor or core wall, else on a party wall (`ENTRANCE_KINDS`); give `PlanDoor` that wall's band, `wallBand(WALL_M.boundary, side)`.
- **Windows** (rule 3): `<PlanWindow room centre width band>`: an opening through the exterior wall in the canvas colour with two glass lines. The archive gives a centre point only; `windowWidth(type)` gives 1.50 m, or 1.00 m in kitchens, bathrooms and WCs (the engine's assumption). `band` is `wallBand(WALL_M.facade, facadeSide)`.
- **Doors** (rule 4): `<PlanDoor room at band into k>`: the opening exactly as deep as the wall in the floor colour of the room it opens into, the leaf from the hinge, the quarter swing solid and thin; `hinge="end"` for the other jamb. `entrance` (the apartment's entrance, a door on an exterior wall): 1.00 m, leaf 2 px and swing 0.8 px in the entrance colour, a small arrow outside pointing in. Every plan shows its entrance.
- **Furniture** (rule 5): only the engine library's own linework, never drawn by hand. `st-plan-furniture` for its closed pieces (ink lines 1.1 px at 82 % over a 9 % ink wash, so the room's floor colour shows through), `st-plan-furniture-detail` for inner lines (0.7 px), `fallback` added for a smaller fallback piece (outline in clay).
- **Free areas** (rule 6), only on request or for the selected room: `st-plan-free` (45 degree clay hatch from `PlanDefs`, dashed clay outline).
- **Labels** (rule 7): `<PlanLabel x y name group area score scoreFill k>`: the name plain (sans 12 px), then the score in a small badge filled from the ramp (`scoreFill={rampColour(v, lo, hi)}`, dark mono text) and the area beside it (mono 10 px, muted); a 3 px halo in the room's floor colour. Corridors and cores: the name only, muted. `floor` overrides the halo for a room shown in a measure's colour.
- **Selection** (rule 8): `st-plan-selected` on the room's outline (2.5 px clay). **Dimensions** (rule 10): `<PlanDimension a b k>` outside the plan, slashed ends, mono 10 px; half centimetres as a raised 5 (`planDimParts`). `variant="outline"` at level 0.
- **Levels of detail** by zoom (every element of every level and the dynamic zoom: **PLAN_SPEC.md**, generated by `node canvas/spec.cjs`; read it before drawing a plan) (`planDetail(cellPx)`, thresholds `PLAN_ZOOM_PX`), in the studio's look:
  - 0 apartments, below 14 px per cell: no wall thickness. Corridor and stair hall as `st-plan-common` rects, the core as `<PlanCore>`, each apartment as `<PlanApartment x y w h type k>` on the walls' centre lines (type colour at 55 %, 1.5 px ink outline, type and area at its centre), the entrances as `<PlanDoor entrance>` inside `<g className="st-plan-l0">` (thin leaf and swing only), `<PlanHandles points k>` (round), `<PlanFloorTag x y text k>` ("FLOOR 2 · 4 UNITS"), two `<PlanDimension variant="outline">`. `st-plan-idtag` stays for older code.
  - 1 rooms, from 14 px: rooms, walls, windows, doors and labels as above; no apartment outline (`st-plan-apt-line` stays for older code); the core in clay (`--st-plan-core`) with `<PlanCore outline={false}>` over it; square `<PlanHandles shape="square">` on the apartments' corners; an apartment with no interior yet as `<PlanEmpty x y w h id type k>` (hatched, its id in a pill; skip its rooms, labels and inner doors); the floor tag.
  - 2 furniture, chosen by an app, not reached by zoom (the Furnisher below 40 px): level 1 plus the furniture, free areas of the selected room, scores in the labels; no handles. The walls stay solid by kind.
  - 3 detail, from 40 px (64 px a metre, as in the studio, so zooming goes 0, 1, 3; level 2 is drawn only by an app that shows furniture below 40 px): the studio's construction drawing. `<PlanWalls detail="buildup" k openings under>` (CLT panels hatched, the facade's insulation with its wave and its cladding, an apartment boundary's panel between two fire linings, dotted (`st-plan-fire`, `WALL_BUILDUP_M.fire`, a proposal), the 0.625 m grid ticks `gridTicks`, the cut heaviest round them all, weights `planWeights(ppm)`); windows `<PlanWindow detail="cut" k part>` (`windowDetail`, `PLAN_WINDOW_M`: the paper inside `under`, the lines after the walls); class `st-plan-d3` round the level for finer doors and furniture.
- **Open sides** (as in the studio): where two rooms touch with no gap (an open kitchen, a living room open to the hall) there is no wall; `<PlanOpenSides rooms>` draws a dashed gray line there (levels 1 and 2, `openSides`), and no door is drawn on it (`onOpenSide(rooms, p)` to skip one).
- **The core** at every level: `<PlanCore x y w h entry k>` draws the studio's core plan (`corePlan`): Type 1 "stair-wrap", an L-stair round one lift with the lobby on the entry side, or Type 2 "twin-lift", a lift, a hall and a straight two-flight stair; by default the type that fits the core's proportions. `entry` is the side the corridor is on.
- **A measure** over the whole plan: each room filled with `rampColour(value, lo, hi)`, labels with `floor` set to it; what it is not about gets the class `faded`; over a limit `st-plan-over`.
- The gallery's plan (`ui/gallery/plan.tsx`) uses all of this on a sample floor drawn the archive's way: start from it.

## Project identity, credits, version

Every About sheet carries the Zukunft Bau logo, the partners with links to each chair, a link to the project page, the project authors and a version from the build date. Credits (the project lead's form A, 2026-12-15): a tool names only the people who worked on it, one line each, the name and then the contribution in quiet words; the lead first and larger ("lead · concept, development"), a co-author smaller with the contributions only (`TOOL_CREDITS`, `toolCredits(app).people`); the Research team fold lists everyone (`PROJECT.research`); every sheet names the coordination and the supervision (`PROJECT.coordination`, `PROJECT.supervision`).

- `PROJECT` holds the facts: `title`, `url` (the project page), `partners`, `research` (per institution: `institution`, `chair`, `url` of the chair, `lead`, `authors` with `name` and `role`), `practice`, `funding`, `duration`.
- `TOOL_AUTHORS[app]` lists who built each tool; the About sheet shows it as "This tool" (or the `credits` prop when an app passes one).
- `VERSION` is the build date as `YYYY.MM.DD` (CalVer), set by `appConfig` from `vite.shared.mjs` through `buildVersion()`; without a build it reads `dev`.
- The About sheet (in `AppShell`) shows the title, the project page link, one card per institution with its chair link and authors, practice, duration, this tool's authors, funding, the Zukunft Bau and BMWSB logos and the version. People are named only there.

## Rules

- Exports are a contract: add, do not rename or remove without changing every app that imports them.
- An app that needs something missing gets it added here; a stopgap in the app is marked `TODO(ui)`.
- `tokens.css` and `components.css` are the studio's files, unchanged at v0. `theme-dark.css` is the studio's dark token block.

## The design canvas

The design system's review canvas is built from this package, not from screenshots.
`node ui/canvas/build.cjs` bundles the components as `window.St` (React from the canvas) and the CSS with the themes scoped by `@scope`, so dark and light can sit side by side.
`node ui/canvas/glyph-src.cjs` writes `src/glyphArt.ts` (the package's glyphs) from the chosen glyphs in `canvas/glyphs.cjs`. `node ui/canvas/gen.cjs` writes the boards (and `node ui/canvas/glyphs.cjs` after it, the glyph proposal row) and `canvas.json` into `ui/canvas/project/` (ignored by git); publish that folder as `project/`.

`PlanColumns editable`: a 15 px clay square behind every column so editable columns are always visible; the selected one stronger.

`RankTable look="focus"`: the selected row marked as the archive marks a selection (full strength, a 3 px clay bar at the left, the other rows at 50 %, 85 % when pointed at). The row in use (`inUse`) at full strength on a lighter band with a solid "in use" badge and a check (ink on light in dark, the reverse on paper); the others dim once a row is picked or in use, so picked (clay) and in use (badge) never look alike. `pinUse` puts the row in use first when the order places it further down or past `limit`, with its own place number. `useAt="lead"` puts the tag or badge under the picture in the lead cell instead of a column of its own (the studio's 285 px Options panel). The default look ("studio") is unchanged.
`RankTable ramp="high"`: the chips coloured by value, the lowest pale and the highest clay, the sort by merit unchanged. Default "merit" (best pale) is unchanged.

## The load layer of a structure estimate

`PlanLoad({ storey, k, yUp, selected, removed })` draws one storey of the engine's result (`LoadStorey`: walls a, b, kind, load_bearing, util; slab cells x, y lower-left on the 0.625 m grid, util, excluded): slab cells by `utilColour` at 78 %, outline and carrying walls in their colour, carrying inner walls with a thin casing in the canvas colour so they stay visible on a slab of the same colour, walls that do not carry thin and dashed, cells over a support hatched, `selected` walls in clay, `removed` (taken out by the visitor) in clay dashed. `utilColour(u)`: the measure ramp from 0 to 0.95, the ink above 1.0 (`UTIL_OVER`). `LoadLegend({ removed, excluded })` is its foot legend. Lifted from the studio's parts/structureLayer.ts, its colours kept.

## Setting up a building (`@spatialtimber/ui/building`)

The Apartment Mix's building setup, for the Mix and the Structure Check, behaviour unchanged. A separate entry: it imports the engine (engines/apartment-mix, used, never edited) and its reference inputs, so only the apps that use it compile them (they need `resolveJsonModule`).
Model: `Building`, `PRESETS`, `L_PRESET` (an L, 50 × 19.38 m, 3 floors, two cores by the L rule, within the Structure Check's envelope; not in PRESETS, an app adds it to its own list, `useBuildingSetup({ presets })`, which the panel's tiles follow), `buildingOf`, `placeCores`, `placeColumns` (the engine's generateSupportPoints, seeded so the same building gets the same columns), `replace`, `setCoreType`, `removeCore`, `coreMoved`, `blockedWhy(b, drawing, limits)` with `BuildingLimits` (`maxFloors`, `maxSize` [short, long] m, words for too large), the floor stack `fl`, `floorDy`, `FLOOR_GAP`, `stackBounds`.
`useBuildingSetup({ value, onChange(next, { live }), disabled, onPreset, onFit, onDrawn, onSelect, columnState })` gives `hostProps` (spread on the stage that holds the ZoomCanvas: double-click, right-click), `onPointer`, `onBackground`, `onView`, `layer(k, { columnState })` (floor 1: outline editor, cores, editable columns, corners), `overlay(view, size)` (the outline menu and the building, core and column menus), the actions (`choosePreset`, `startDraw`, `setCores`, `setFacing`, `setColumns`, `resetColumns`, `resetCores`, `addColumnOn`) and the selection. `@spatialtimber/ui/building/model` is the model alone (no React, no styles), for node tests and servers. `BuildingGhosts` draws floors 2 .. n greyed; `BuildingSections` the preset tiles and the Outline, Cores and Supports sections; `BuildingPresets` the tiles alone. Gallery "Building setup".
The editor places cores by the one shared rule (`placeEditorCores`, the Design Studio's: one apartment clear of the facade's ends and between the cores, on the long facade the cores stand on, else the one with the larger y; the cores that do not fit left out, `Building.dropped`, said in the Cores section). The editor's cores: a core drags freely inside the outline on the 0.625 m grid, stopping at walls and other cores; the core menu has "Rotate 90°" (greyed with the reason when it does not fit); entries are drawn by the engine's facade rule (`coreEntry`).
The rules for cores live once, in `@spatialtimber/ui/building/cores` (no React, no engine; also re-exported by `@spatialtimber/ui/building`), for every caller: the building editor and the Design Studio's canvas.
- `placeCores(outline, { count, type, width, depth }, opts?)`: without `opts` the editor's placement (the longest facade, the one with the larger y of equals, cores in the middle of equal stretches); with `opts` the Design Studio's (`keep` the cores as they stand, `clearance` such as `APARTMENT_CLEAR`, `north` in degrees, `size`, `sizesOn`, `typeSizes`, `leaveOut`; the plan's y pointing down). It gives `{ cores, facade, dropped, unchanged? }` or `{ why }`.
- On an L (six right-angled corners, one pointing in; `isL`) both give the same: the first core at the knee, against the shorter inner facade with its end at the inner corner, the others along the inner facades, alternating legs (a core whose leg in turn has no room goes to the other leg; it is left out only when neither has room); the knee core needs no clearance at the corner, the others keep the caller's.
- `sideEdges(ring)` and `sideOfCore(core, edges)`: the outline's axis-parallel edges with their outward side, and the side a core stands on.
- `coreWhy(outline, cores, j, points)`: null, or why core `j` cannot stand there ("it would leave the outline", "it would overlap Core 2").
- `coreToward(outline, cores, j, from, to)` and `coreMovedTo(outline, cores, j, centre)`: a free move, one grid step at a time, never through a wall or a core.
- `coreRotated(outline, cores, j)`: the core turned by 90 degrees on the grid: a core in a corner keeps both sides on the outline, a core standing on a facade stays on it with its middle kept along it (nudged along it up to two grid steps), a loose one turns about its centre (nudged up to two grid steps); or the reason. On a `Building`: `rotateCore(b, j)`, the columns following.

## The site in 3D

`SITE_3D` (`src/site3d.ts`): the site view's states as JS values for three.js, per theme (`dark`, `light`). `pick` the picked building, usable (walls, roof, edges and the clay lines on its roof); `unavailable` a picked building that cannot be used, a warm grey with a darker 45 degree hatch on its roof (`hatch`: angle, pitch and line width in metres). The city's own styles stay the Design Studio's.

`EXTENSION_3D` (`src/site3d.ts`): the extension in 3D, style A "Cardboard", per theme. `room` the faces (the plan's light room colours in both themes, the core white); `roomLine` each face's line, `roomLine3D(face)` a darker hue of the face that steps back; `apartmentLine` the main line, dashed and thick (`widthPx`, `dashM`, `gapM`); `core` all white (shaft, treads, landings and shared circulation `floor`, its `line`), stairs as flat card with `buildCore(c, h, EXTENSION_3D[t].core, { risers: false })`; `fade` the rest of the building while one apartment is selected (`fade3D(colour, fade)` mixes a colour, faces and lines at their opacities); `missing` a missing apartment or value, no fill and a hatch that drifts (`missingHatch`, standing still under reduced motion); `base.built` the base building once an extension stands, `base.editing` the clay pick while Design Brief > Building is edited or before any extension. Tuned after the first render: `apartmentLine.gapColour` a two-tone dash (dark theme) so the line reads against the city; `core.shaftOpacity` keeps the shaft from hiding the stair; `fade.roomLines` false draws faded apartments by their outline only; `below` the storeys under the one the floor picker picked; `utilColour3D(u)` the utilisation on the model, the measure ramp from sand so a low value is not white on the light base. `buildCore(c, h, col, { risers: false, landings: true })` adds the stair's landings (`coreLandings` gives them as rectangles): the floor landing at the storey's level in `col.floor`, the turn landing where the walking line has got to. Closer to the old demonstrator (2026-12-15): the apartment line white in both themes with empty gaps (dash 0.8, gap 0.25 m); `ghost` the other apartments on the selected one's storey (faces at 0.1, edges readable; other storeys not drawn, so `fade` and `below` stay for other uses); `hover` what can be picked a lighter hue of its own colour (`hover3D(face, hover)`, lightness `lighten` of the way to white; the emissive glow was too bright, its intensity is 0). Tuned after the full render: `hover.lighten` 0.32; `apartmentLine.halo` a soft dark band under each dash only (gaps stay empty) so the white dash reads on pale rooms and a light city; the light ghosts' edges a mid grey at 0.35; `detail.cutTop` a warm mid grey instead of ink; `analysis.facadeOpacity` the facade slabs see-through in the Walls analysis; level 3 walls take the plan's real build-up thickness, WALL_M only for the Walls slabs; `unfurnished` an apartment placed without an interior, a still 45 degree hatch every 0.8 m, 0.06 m wide, in a darker tone of the face under it (`unfurnished3D(face, unfurnished)`), on solid faces, ghosts and analysis colours alike (not the drifting `missing` hatch); `analysis` rooms or apartments on the measure ramp (`rampColour`), out of the hovered band at `dimOpacity`, Walls utilisation as carrying wall slabs in `utilColour3D` with the rooms ghosted at `roomsUnderWalls`; `detail` the selected apartment at level 3 (wall faces by kind with WALL_M thickness, cut tops in ink, frame, glass, door, furniture lines on a floor in the room's colour, no ceiling). `level3` the selected apartment, look A "plan on top": the cut tops carry the plan's level 3 build-up (CLT white with a 45 degree hatch, insulation, cladding, layer lines) inside one heavy ink cut line; paper wall sides shaded by the light, lines only at corners, foot and openings; floors in the room colours with edges in `roomLine`; furniture modelled (`furniture.style` "modelled": opaque blocks, small parts with their plan detail on top in `block.detail`; "drawn" kept); door leaf and swing, the entrance in clay-dark with a panel closing its doorway; glass and frame; `cut.heightM` 1.5 m, furniture above it cut with the CLT hatch on its top. `context` the rest while one apartment is selected, K3 "thin line": other apartments see-through with a thin outline (no dash), their rooms as floor hairlines, the core in clay, the storeys below receding. Types `Line3D`, `Level3D`, `Context3D`.

`Tip3D({x, y, eyebrow?, label, value?, swatch?})` (`src/tip3d.tsx`): the hover label of a 3D view, the inverse surface of the tooltips, centred 10 px above a screen point the app projects; it never takes the pointer.

## Start over, About with links, How it works

Three parts every tool carries; the gallery shows them in a tool with the header button "Start over, About, How it works" (`gallery/template.tsx`).
Start over: `AppShell` and `AppHeader` take `onStartOver` (the app's own reset to its opening state: what a visitor sees when the app first loads, with the start example in place and the undo history cleared) and `startOverAsk` (a sentence; set it only while work would be lost, then the button asks first; without it the button starts over at once). The header shows "Started over" briefly. No launcher endpoint is involved.
About: `links?: Link[]` on `AppShell` or `AppHeader` lists the tool's own links on its card; the project's links (`PROJECT_LINKS` in `src/links.ts`) are shared. Every live link has a QR button; the code shows over the sheet and a click anywhere goes back. A link without a real address keeps `state: "coming"` and an `address` placeholder until the address exists.
Reading figures (`HowFigure`) draw in outlines or ramp colours: a fill in `--st-paper` reads as a dark box in the dark theme.
How it works: `how?: HowItWorks` on `AppShell` or `AppHeader` adds the header button and the page (`src/how.tsx`). The page has seven fixed sections: what it does, inputs and outputs (`IoDiagram`), how it works (`StepDiagram`), where it comes from (facts and text), how to read the result (`HowFigure` on the canvas grid, with scale bar and ramp legend), limits, sources and links.
How it works in detail: inputs and outputs drawn, algorithms step by step. Two ways, both in `src/how.tsx`, both in the diagram language E4; the gallery's "Start over, About, How it works" tool shows the detailed page filled (`gallery/howDetail.tsx`) and switches to the seven-section one.
- `more` on the seven-section `HowItWorks`: `more?: { [1..7]: ReactNode }` puts any of the parts below under that section, after ui's own content, full width.
- `HowPage` (pass it to `how` as before): `headline`, `kind`, `lead` (up to 400 characters), `sections: { title, short?, note?, body }[]` (4 to 8, of the app's own choosing), `sources`. ui adds "Sources and links" as the last section. The contents rail on the left follows the reading (the section passing the top third is marked); below 1000 px the rail gives way to a row of numbered chips at the top.
- `IoFigure({ inputs, engine, outputs })`: drawn inputs left, the model or procedure in the middle (clay outline, its own facts), drawn outputs right, open arrows between. A panel is `{ title, caption, drawing, facts? }`: the drawing a `HowSketch`, facts `{ label, value, note? }` rows (sizes, grid, channels, limits). Stacks below 1000 px.
- `StepSequence({ steps, columns?: 3 | 4, title? })`: numbered steps row by row with arrows; a step is `{ title, lines (two), drawing?, key? }`, `key` outlines the step the algorithm turns on in clay.
- `Walkthrough({ stages })`: numbered stages on one example joined by a line; a stage is `{ title, by? ("Rule engine", "Learned model", "Procedure", "You"), text (up to 500), figure? (any ReactNode, a 400 px column beside the text), wide? (the figure above the text at full width), steps? (the algorithm, 3 to 6 numbered lines), measured? (rows) }`.
- `FactsTable({ rows, caption? })` (label, value, note; columns line up across tables), `CannotDo({ items: { title, text }[] })`, `HowFacts` (the big-number row), `HowText`, `HowSub`, `HowList`, `HowSplit({ figure })` (figure beside text), `HowFigureRow({ items: { figure, caption }[] })`.
- Drawings: `HowSketch({ label, width = 240, height = 160, keyed? })` is the canvas grid scaled with the drawing (cell 10 units, a stronger line every 40). Inside: `SketchDim` (dimension line with its size), `SketchArrow` (E4 curve, open head), `SketchRaster` (cells filled from the ramp: a model's grid), `SketchStack` (a model's input layers, `names`, `count`); classes `st-sk` (ink line), `st-sk--key` (clay), `--thin`, `--dash`, `--heavy`, `st-sk-fill`, `st-sk-fill--key`, `st-sk-layer`, `st-sk-t` (label), `--ink`, `--key`. Draw in tokens (`var(--st-ink)`), never fixed dark colours: the page has a dark theme.
- Link state `accepted` for a paper accepted but not yet published.
- `openHowItWorks(section?)` opens the page from anywhere in the app, at a section by number (from 1) or by title or short title (a "How scoring works" link opens the scoring section).
- Notes from use: a `HowSketch` takes the full width of its box, so in a flex row give its box a width; `HowList` wraps each item in a span, so text with `<b>` stays one line of flow (wrap items yourself in a hand-made `st-how-list`).
Diagram language E4 (technical line, curved and open): square boxes in one line weight, the key element outlined in clay, links curved where they change height, open line-drawn arrowheads, Inter only. `Diagram` draws any flowchart or structure from `DiagramNode` (shape box, pill, decision, part) and `DiagramEdge`.
QR codes are made in `src/qr.ts` (byte mode, level M, versions 1 to 10, up to 213 bytes), tested in `tests/qr.test.ts`.

## The chat lock in the header (2026-12-18)

`AppHeader`'s `lock` shows a small lock, icon only, after About; without `lock` there is none (the other tools). A click opens four thin slots inside the same button; the PIN is typed on the keyboard, Backspace takes a digit back, Esc cancels. The piece never keeps or checks a PIN: the app's server answers.

- `state`: "locked", "entering", "checking" (the four digits are with the server), "wrong" (slots cleared, typing goes on), "waiting" (no typing; `wait` = seconds left, counted by the server), "unlocked" (the lock shows open; a click locks again).
- `onOpen()` from the closed lock, `onSubmit(pin)` at the fourth digit, `onCancel()` on Esc, `onLock()` from the open lock. The app sets the next state.
- `LockButton` alone takes the same props. Texts in English and German. The gallery's "Chat lock" plays the server (demo PIN 2027).

## The header gives way, it never scrolls (2026-12-18)

`AppHeader` measures itself after every render and whenever it or a part of it changes size, and gives way step by step (APP_RULES 8, `HEADER_FIT_STEPS`): first Home, How it works and About show icons only, all three together; then Start over; then the engine's dot; then the lockup's subline; then the tool's own actions. The funder's logos, the wordmark and the tool's name never give way. The tool's own actions (`children`, `headerRight`) now sit in their own group (`.st-topline-own`) before the shared buttons, no longer inside `nav.st-topline-right`.
The check: `checkHeader(el)` measures one header (exported); a page opened with `?st-check=header` writes its result into the page; `node ui/tools/header-check.mjs http://127.0.0.1:<port>/` reads it in English and German at 1280, 1366, 1440, 1536, 1600 and 1920 px with a headless Chrome or Edge, exit code 1 on a failure. `--gallery` runs the gallery's matrix of every header state (also the section "Header fit" in the gallery, button "Run the check"). It talks to the browser over a WebSocket: global in Node 22; under Node 20 the script starts itself again with `--experimental-websocket`, or run it as `node --experimental-websocket ui/tools/header-check.mjs ...`. A page gets 30 s to report (`--wait` in ms for a slow one).
A room's name wider than its room wraps onto two lines and then shrinks: give `PlanLabel` the room's outline as `room` (`fitRoomName` is exported for a drawing of its own).

## Storeys in 3D (`@spatialtimber/ui/storeys3d`)

`Storeys3D` draws a building's storeys with their loads beside the 2D plans, from the same data as `PlanLoad` (`LoadStorey[]`, level 0 up; storey k's walls stand on slab k and reach slab k + 1), so 2D and 3D read alike: the load ramp, the over-capacity hatch, walls without a value as a white model.
Props: `storeys`, `outline`, `supports` (the pinned-support symbol, facing the camera), `storeyH` (3 m), `mode` compact or exploded (animated, the camera refits keeping the visitor's direction), `focus` (the level under the pointer in 2D; the others fade), `look` (preset `load`, `model`, `walls`, `xray`, the Structure Check's looks A to D, or a `Look3D` of material settings; default `walls`), `suggestions` (ghost walls to add or take away, on a level, a list of levels or all), `selected`, `tags` ("Floor 1" up, "Roof"), `cores` (PlanCore's arguments in the canvas frame: the lift's shaft, the stair from corePlan rising along its walking line, the slab's opening outlined in clay; the roof stays closed), `onLevel`.
It fills its box with a transparent background, orbits from a calm default view (front-left, 30° above), renders on demand and loads nothing from the network.
A separate export so only apps that use it compile three 0.183.2, @react-three/fiber 9.5.0 and @react-three/drei 10.7.7 (the studio's versions); such an app lists them in its own package.json. The geometry is in `src/storeys3d/model.ts`, tested in node (`tests/storeys3d.test.ts`); the gallery's section "Storeys in 3D" shows every look and mode. `buildCore(core, storeyH, { shaft, tread, riser })` builds one level of a core (shaft and steps from corePlan, as in 2D) for an app's own 3D.

## A measure's range, brushed onto the plans

`PerformanceCard` with `look="row"`, `bar="range"` and a `range` spec: picked (`selected`, the clay rail, no box), its bar opens into `RangeBar`, the measure's ramp with rounded ends (utilisation: `utilColour` to 100 %, the over-capacity hatch above, ticks 0, 50, "100 limit", 150+; any other measure: `MEASURE_RAMP` across its `domain`), a histogram over it (up to two series, 30 bins, square-root scale), a triangle at the card's own value, two handles, outside the range dimmed, and a foot with the keys and "Clear range" or "drag on the ramp for a range". Not picked, the card keeps its plain bar. An opened card is not a button.
`RangeSpec.figures` ({label, value}[], 2 or 3): a row of figures under the bar's foot (label small in gray, value in mono), spread over the width and wrapping in a narrow panel; while a range is set a line above them names it in clay ("25 to 150+ selected", "Auswahl 25 bis 150+", or `figuresHead`). The caller passes the figures of the whole or of the range; the bar only draws them. `markerLabel` names the triangle in the foot (default "this design"; `utilRangeSpec` says "the building", spread it and set your own: `{ ...utilRangeSpec(...), markerLabel }`).
A range is `[lo, hi]`, `hi` = Infinity when the upper handle sits at the ramp's end; `inRange(v, range)` tests a value. `utilRangeSpec(storeys, range, setRange, marker)` builds the spec for a load result (slab area and wall length), `loadInRange(storeys, range)` counts what is in it (wall metres, slab m², levels) for the panel.
Brushing: `PlanLoad range` draws no cell outside and carrying walls outside thin grey; `Storeys3D range` draws cells in the range in their colour in every look, none outside, walls outside grey at 16 %. Other apps do the same with their own measures: the card is where the range is picked, the plan dims what is outside (`inRange`). The gallery's section "Storeys in 3D, a measure's range brushed onto 2D and 3D" shows card, plan and 3D together. `Storeys3D` refits when its host changes size, and keeps room inside its box for the floor tags (they may overflow it too). A quick drag on a `RangeBar` sets its range even when the release comes before the re-render.
`PerformancePanel` takes the same hook: `range`, `onRange` and `extra` open the kept card into a `RangeBar` over the measure's built-in `domain` (series: the same type's rows, plus `extra` as a line; marker: the row's value); `rangeOf(measure)` returns a whole `RangeSpec` instead and wins. Unkeeping a card clears the range. `measureFill(plan, m, row, range)` brushes the plan for Furniture fits only (the other measures have no value per room); an app greys the designs outside with `inRange`.
A `domain` may run reversed (`[6, 0]`) for measures where fewer is better: the ramp reads left to right from worse to better, the range is still `[lo, hi]` with `lo <= hi`. Walk-through rooms and Shafts use `[6, 0]`.

## Tab icons

A dark rounded tile (`FAVICON_TILE`) for all seven, the app's pictogram as a 1 px line and a faint rim in the app's colour (`FAVICON_COLOURS`, the palette in lighter shades); the tile holds on a light and a dark browser alike. The pictograms: the launcher a house, the Design Studio an open sheet with a pencil writing on it, the Apartment Archive four plans, the Apartment Mix a floor split into apartments, the Layout Generator a plan with rooms and a door, the Furnisher a chair from the side, the Structure Check a beam on two supports bending under a load. Colours: launcher near-white, Studio clay, Archive sky, Mix ochre, Layout olive, Furnisher peach, Structure red clay.
The source is `favicons.mjs` (`@spatialtimber/ui/favicons`: `FAVICON_PATHS`, `FAVICON_COLOURS`, `FAVICON_TILE`, `faviconSvg(app)`, `faviconDataUrl(app)`; `FAVICON_INK`, line shades for a light or dark ground); the files in `src/assets/favicon/` are written from it.
An app built with `appConfig(port)` gets its icon without a change: the config finds the app by its port and puts the icon into the page's head, in place of any icon link there. An app with its own Vite config adds `faviconPlugin("<app>")` from `@spatialtimber/ui/vite` to its plugins.
The tab title is the app's public name, then " · SpatialTimber" (the launcher: "SpatialTimber"), as each index.html has it.
No PNG or ICO fallback: current Chrome and Edge take the SVG.

## Language: English and German (2026-12-17)

The project lead asked for a DE/EN switch in every page and a German version of all of them. ui gives the mechanism, the switch, its own German and the glossary (`GLOSSARY.md`); the rules are APP_RULES 26 to 31.

- The state: `useLang()` in a component, `getLang()` elsewhere, `onLang(f)` to follow switches outside React. It is a cookie `st-lang` on the host, so it carries across the ports of 127.0.0.1 with no code of the tool's; `?lang=de` in an address wins and is stored, then removed from the address. First visit: English (the project lead's decision). `<html lang>` follows.
- Call `useLang()` once in the app's root component: the whole page then draws again on a switch, also the parts that read words from ui's exported lists (measures, menu actions).
- The switch: `LangSwitch` (EN DE) sits in `AppHeader` beside light or dark. Every page that uses `AppShell` or `AppHeader` has it.
- Links to another page of the ensemble: `withLang(url)` (the launcher's tiles; the header's Home already does).
- An app whose own texts are not translated yet shows English only: `fixLang("en")` once in its entry, before the first render (the project lead, 2026-12-18, for the Design Studio). The switch hides, the cookie stays as the visitor set it, so the other pages keep German; `visitorLang()` gives that choice for links (the header's Home uses it).
- Texts: one table per tool, English and German side by side:

```tsx
import { texts, useTexts, textsIn, missingGerman, plural, useNumbers } from "@spatialtimber/ui";

// apps/<name>/web/src/texts.ts
export const T = texts({
  run: ["Furnish", "Möblieren"],
  empty: ["No plan yet", "Noch kein Grundriss"],
  rooms: [(n: number) => `${n} ${plural(n, "room", "rooms")}`, (n: number) => `${n} ${plural(n, "Raum", "Räume")}`],
  none: [(room: string) => `Nothing fits in the ${room}`, (room: string) => `Kein Möbelstück passt in den Raum „${room}“`],
  later: ["Not written yet in German", null],   // shows ⟨...⟩ in dev, English in a build, and fails the test below
});

// in a component
const t = useTexts(T), { num, pct } = useNumbers();
<RunButton label={t.run} estimate={`${num(area, 1)} m²`} />

// outside React (a module-level table, a canvas label, a file name): the language now
const label = textsIn(T).empty;

// apps/<name>/web/tests/texts.test.ts
assert.deepEqual(missingGerman(T), []);
```

- Numbers: `num(v, digits)` ("72,5"; German groups thousands from 10 000 on, "12.500", English from 1,000 on, "2,136"), `pct(share, digits)` ("42 %"), `when(date, "time" | "date" | "datetime")`; `useNumbers()` gives them bound to the language.
- ui's exported lists that carry words (the measures, PLAN_ACTIONS and the other menu actions, OUTLINE_KINDS, UTIL_TICKS) read German while German is on (`withGerman`); a copy made with `{...x}` keeps the language of its moment.
- Names: `roomName(type)` for a room type, `aptType("2r")` for an apartment type ("2r", in German "2 Zi."), `appLine(app)` for a tool's one line, `linkTitle(link)` with a `Link`'s optional `titleDe`.
- How it works: write a second document in German and pass it while German is on: `how={useLang() === "de" ? HOW_DE : HOW}`.
- ui's own words (header, About, How it works frame, panel strips, run button defaults, legends and states) are German already when the switch says so; a word of ui still in English in German is a ui bug: tell the design system session.

### Templates of a server's sentences (the contract with stc, 2026-12-17)

A server keeps each English sentence as it is (`text`) and sends beside it a `code` and its `params`, raw values never formatted. The sentences live with their server, one table per language (stc: `stc/text/en.json` and `de.json`), and the server hands them to its page. The page shows `serverText(msg, de, lang, names?)`: in English the `text` as sent, in German the template of `code` filled. A code without German shows the English, marked ⟨...⟩ in development. `missingCodes(en, de)` lists the gaps for a test.

The syntax, and nothing more:

- `{name}`: the value as sent. A string as it is, a number with as many digits as sent ("3,5"), a list joined ("A, B und C").
- `{name:kind}` and `{name:kind:digits}`, where kind is one of:
  - `num`: digits as sent unless given;
  - `m`: 2 digits by default, "6,25 m";
  - `m2`: 1 digit by default, "72,5 m²";
  - `pct`: the value is a share 0..1, 0 digits by default, "42 %";
  - `duration`: seconds, "2 min 30 s";
  - `list`: "A, B und C";
  - `room`: a room type by id, through `roomName`;
  - `apt`: an apartment type, through `aptType`;
  - any other kind is a name by id from the name tables handed in beside the sentences (`{c:criterion}` with `{ criterion: { daylight: "Belichtung" } }`); an id without a name shows the id.
- `{name:kind:~1}`: at most that many digits, none when the value is whole at that precision: "9 m²", "9,5 m²" (added 2026-12-17 for the studio).
- A numbered id without a name of its own ("Bedroom 2") takes its base's name and keeps the number: "Schlafzimmer 2" (2026-12-18).
- Furniture pieces: `PIECES`, `pieceName(id)`, and `pieceNames(lang)` as the name table `piece` (2026-12-18).
- `{name:list:kind}`: a list of ids, each named through `room`, `apt` or a name table's kind, then joined: "Sofa und Esstisch" (added 2026-12-17 for the studio).
- `{name:commas}` and `{name:commas:kind}`: a list joined by commas alone, without "and", each id named first when a kind is given: "(Flur, Wohnzimmer, Schlafzimmer 2)" (added 2026-12-18 for the studio).
- `{name}` whose value is a whole sentence (`{text, code, params}`): that sentence in the language shown, its code's template filled from the same table; its English `text` when the table has no such code. `serverText` hands its table on; `fillTemplate` takes it as a fifth argument (added 2026-12-18 for the studio).
- `{name|one|other}`: the word for one or for many, chosen by the number in `name`: "{n} {n|Wand|Wände} überlastet".
- A slot without a value stays as written.

For a tool's node tests (a missing-German test, say) import from `@spatialtimber/ui/lang`: the language mechanism, the templates and the room and type names, with no components, SVGs or CSS, so plain `node --import tsx` runs it without an asset hook (added 2026-12-17 for the launcher).

`tests/lang-golden.json` holds the examples; ui's test and stc's `say(code, params, lang)` must both give each `out`.
stc's test reads this file directly: a new case fails stc's test on main until the studio mirrors it, so every new case goes to the studio session by message, with its commit.
