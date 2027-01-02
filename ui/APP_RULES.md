# Rules for every app

How every SpatialTimber app looks and behaves, for the people and agents who build one. Use the guideline, do not invent it. Each rule names the part of `@spatialtimber/ui` that keeps it. What the package does not have yet is added to it; a stopgap in the app is marked `TODO(ui)`.

## Building

1. Never redraw a `ui` element by hand, also not in a mock-up. Mock-ups are rendered from the package (see "Mock-ups" in `README.md`), or they are the real app.
2. Every number on a mock-up or in the app is real or marked as a placeholder (`[n]`); never invented.
3. Plans follow `PLAN_SPEC.md` element by element: what is not there is not drawn.

## The frame

4. The 0.625 m grid marks a true canvas only, a view with zoom and pan (`AppShell` gives it; `grid={false}` elsewhere). No grid behind lists, plots, cards or result strips. One stated exception: the Furnisher's variant editor keeps its own 10 cm grid, because furniture is sized in centimetres.
5. Every panel can be resized and folded (`AppShell` panels, `left2` for a second left panel). Results that are not a canvas live in their own region, not floating over the canvas. The Design Studio's options are a second right panel (SidePanel slot right2, 2026-12-16), so no exception remains.
6. No "open large" dialogs: the selected item gets its own canvas next to the overview, so the item, the collection and its performance are visible at once.
7. The run line and its counts are light and small (`RunLine`); a big count of results belongs where the results are.
8. The header never scrolls sideways (the project lead, 2026-12-18: "this should not happen"). The fixed part never gives way: the lockup's wordmark, the tool's name and the funder's logos, whole and at full size. The rest gives way by measured width, never by guessed breakpoints per language (`AppHeader` measures itself, `HEADER_FIT_STEPS` in shell.tsx), one step at a time and only while the step before is not enough:
   0. the tool's one line in mono shows only whole, otherwise it hides;
   1. Home, How it works and About show their icons only, all three together, the label kept as tooltip and aria-label (the project lead, 2026-12-18);
   2. Start over shows its icon only, the same way;
   3. the engine's state shows its dot only, its words as a tooltip;
   4. the lockup's subline (the two universities) hides;
   5. the tool's own actions (`headerRight`, `children`) show their icon only where they have one;
   6. the tool's own actions move to a second line of the header;
   7. the tool's name is cut with an ellipsis (a last resort, below 1024 px).
   A tool puts nothing in the header that cannot give way like this. The guard: `node ui/tools/header-check.mjs http://127.0.0.1:<port>/` checks a tool's own page in English and German at 1280, 1366, 1440, 1536, 1600 and 1920 px (a Chrome or Edge on the machine, nothing else); `--gallery` checks every state of the header in the gallery. Run it after any change to the header's content.

## Acting on things

8. One context menu per selected thing, in the `ContextMenu` look "icons": slim, icons with a tooltip on hover. No general menu, no tool menu inside a canvas; a drawing tool is one button.
9. Controls that show a value are indicators, not controls: no slider look (no knob, no track) for a read-only measure; a measure is a bar on the measure ramp (`MeasureBlocks`, `PerformanceCard`).

## The drawing

10. Legends and dimensions never overlap the drawing. Dimensions are `PlanDimension` (variant "outline" at level 0), never hand-drawn text.
11. The facade is recognisable at a glance in every plan, also in small previews: draw a preview at level 1 (walls by kind, `PlanWalls`), not as an outline.
12. Performance reads as good or bad at a glance, on the oat to clay ramp (`rampColour`, `MEASURE_RAMP`); no green for good. Clay is the one highlight colour.

## The visitor

13. No engine internals for the visitor: no provenance labels, no "certain / pending", no source to result arrows.
14. Public names only (`APPS`), all text in English, people credited on the About sheet only.

## The canvas

Canvas navigation and legends are the same in every app. The behaviour and the places below are `ZoomCanvas` (`interior.tsx`); an app does not position its own legends or zoom controls.

15. One navigation: the wheel zooms at the pointer (6 to 400 px a metre), a drag on the empty canvas pans (after 4 px), Fit frames the content. The view fits when the content changes and again while the canvas settles its size, until the visitor zooms or pans. Controls marked `data-ui` (every `CanvasFloat`, pill and legend) keep their clicks and wheel. A plan drawn y up passes `yUp`; a second canvas is a second `ZoomCanvas`.
16. One zoom row, bottom right on every canvas: `ScaleBar` first, then `ZoomPill` (out, level, in, Fit). The level names the plan level where the app has levels ("furniture", "detail"), else the zoom in %. Where the plan knows north (the studio's site), `north` puts `NorthMark` first in the row: a circle and one line from its centre to the rim, pointing north, no letter (the project lead, 2027-01-02). North is drawn nowhere else.
17. One place per legend, never over the drawing: the plan or measure legend is the one centred pill at the canvas foot (`legend`, at most 520 px: `PlanLegend`, `TypeLegend`, `MeasureLegend`, `RampLegend`); the wall kinds (`KindLegend`) bottom left (`kinds`). Where a run line sits at the foot, `footClear` lifts them. One exception, `foot="strip"` (the studio, whose chat bar takes the centre of the foot; the project lead, 2027-01-02): one row along the foot, the kinds and the legend at the left, the zoom row at the right, the same in 2D and 3D (`.st-foot-strip`, `.st-foot-tools`).
18. Narrow canvases (panels open on both sides) are handled by the slots, not by the app: up to 1100 px of canvas the foot legend rises one line above the zoom row and the kinds; up to 640 px the kinds rise too, so the three stack legend, kinds, zoom row. Fit keeps the drawing clear of whatever stands at the foot. Switching a measure changes the overlay and the legend, never the plan's place: Fit reserves the legend slot at its tallest (three rows), and a legend that appears or changes height does not fit again.
19. Everything else that floats over a canvas (pager, tool pill, a note) is a `CanvasFloat` at top left, top right, top right second (`top-right-2`, under the top-right pill) or top centre; the top centre belongs to the run button where an app has one (`runAt="top"`).

## Panels

20. One selected mark: a clay stripe on the left and the title in `--st-sel-ink`, on every card, row and tile (`FoldRow`, `LayerSection`, `PerformanceCard`, `OptionCard`, `RankTable`). Clay is not used for any other state in a panel, except the on state of a switch (`st-toggle`), which is a control, not a selection. Rows in a panel are not boxed (the project lead's pick B, 2026-12-15): fold rows, value rows and row-look measures sit plain on the panel, split by hairlines, with a light wash on hover. Each `Section` in a side or bottom panel is a card with its name as a band at the top, louder than the rows (the project lead's pick B on the side panel board, 2026-12-16); the rows reach the card's edges. Every row that opens shows its content in the same recessed strip; a row on the canvas adds the stripe down the row and its strip. No raised card for the picked row. Do not box rows or sections yourself.
21. Something changed by the agent or by a new version gets the changed mark: `ChangedDot` before its title or `Tag tone="changed"`, never a stripe or a wash, so it can sit on a selected row.
22. Panel tabs (`Tabs`) switch the content of one panel; the tab in use is in ink with an ink underline.
23. Read-only words and numbers are a `Tag`, never filled and never clickable; `.st-chip` is for filters only. An action with one icon is an `IconButton` with its name as tooltip; An action in a panel (Add, Use the standard, Set in 3D) must look clickable at rest: `st-btn st-btn--sm`, ghost or secondary, which inside a side or bottom panel takes the panel-action look (a hairline box, a quiet fill, ink text, an optional leading icon, a deeper hover, no clay); outside a panel use `st-btn--panel` for the same look. Never plain text for an action.
24. A Section tag is a short fact: title and tag together at most 24 characters. Longer words go in `note`.
25. Stale states ("out of date") and partial results ("only the smaller variant fits", "none fits") use `--st-warn`, as a line of text or a `Tag tone="warn"`; `--st-error` is only for a failed run or invalid input. A low value is never clay text: the number is in ink, its good or bad is the ramp (`rampColour`) as a chip or bar. A fallback drawn as a dashed outline is dashed in `--st-line`, not in clay.

## Language

26. Every page is in English and in German, switched by the one switch in the header (`LangSwitch`, in `AppHeader`); a tool builds no switch of its own. The language is one state for the whole ensemble (a cookie on the host, `?lang=` in a link), read and set only through ui (`useLang`, `setLang`).
27. No text a visitor reads is written outside the mechanism: every word of a tool's page sits in its text table (`texts({ key: [English, German] })`, read with `useTexts` or `textsIn`), including tooltips, aria labels, empty and error states, file names and canvas labels. English is the source; a German not written yet is `null`, never a copy of the English, and the tool's test asserts `missingGerman(T)` is empty.
28. A sentence with a value or a name in it is one entry of two functions, so German word order and case are written whole; never build a sentence from pieces.
29. Numbers and dates go through `num`, `pct` and `when` (or `useNumbers`): decimal comma and thousands in German. Units keep their space. Never `toFixed` or `toLocaleString` for a number a visitor reads.
30. The German follows `GLOSSARY.md`: one name for each thing in every tool, room names through `roomName`, apartment types through `aptType`. A missing term is added there first. The tools' public names (Design Studio, Apartment Archive, Apartment Mix, Layout Generator, Furnisher, Structure Check) stay English in German.
31. How it works is one document per language: the tool writes a German `HowItWorks` (or `HowPage`), labels in its drawings included, and passes it to `how` while the language is German. ui translates the page's frame.
32. A sentence a server sends is said in both languages by its server: the server keeps its English `text` unchanged and sends a `code` with raw `params` beside it; its German lives with the server (stc: `stc/text/de.json` beside `en.json`), never in ui and never in a page. The page shows it with `serverText`; the template syntax is the one in README ("Templates of a server's sentences").
