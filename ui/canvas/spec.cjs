// The plan drawing specification: every element of every level, so nobody drawing a plan has to guess or invent. One source for ui/PLAN_SPEC.md (written by `node ui/canvas/spec.cjs`)
// and the canvas board "Plan drawing: the specification" (gen.cjs). Values are the package's (src/plan.ts, planGeom.ts,
// planDraw.tsx, styles/plan.css); level 3 is the studio's closest zoom (PlanSvg.tsx WallsSvg, OpeningsSvg; walls.ts).
const fs = require("fs"), path = require("path");

const LEVELS = [
  { n: 0, name: "Apartments", from: "below 14 px a cell", ppm: "below 22 px a metre", what: "The floor as apartments: no wall thickness, no rooms." },
  { n: 1, name: "Rooms", from: "14 px a cell", ppm: "22 px a metre", what: "Rooms in their colours, walls solid by kind, windows, doors, labels." },
  { n: 2, name: "Furniture", from: "by choice, not by zoom", ppm: "", what: "Level 1 plus the furniture, free areas and scores; walls still solid. The zoom goes from level 1 straight to level 3; level 2 is for an app that shows furniture below 40 px a cell (App exceptions)." },
  { n: 3, name: "Detail", from: "40 px a cell", ppm: "64 px a metre", what: "The furniture and the construction drawing, as the studio from 40 px: the walls' build-up, the windows cut through their frames, the grid ticks, finer doors and furniture." },
];

const ZOOM = [
  "The level follows the zoom: planDetail(cellPx, prev) with cellPx = 0.625 m on screen in px; thresholds PLAN_ZOOM_PX = { rooms: 14, furniture: 40, detail: 40 } (level 3 starts where the studio draws its build-up, so the zoom goes 0, 1, 3). One level for the whole canvas, never per element.",
  "Hysteresis: pass the level shown now as `prev`; within 10 % of a threshold the level stays, so the plan does not flicker while zooming.",
  "Changing level: the new level's group is keyed by its level and carries the class st-lod, a 0.18 s fade in (none with prefers-reduced-motion). No other animation while zooming.",
  "Inside a level the geometry scales with the zoom (SVG in metres) and lines and text do not: every stroke is in screen px with non-scaling-stroke, every text size is PLAN_TEXT_PX times planK(cellPx).",
  "Level 3 is the only level whose line weights grow with the zoom, after the studio: planWeights(ppm) gives cut 1.4 + 0.006 ppm, div 0.42 + 0.0019 ppm, light 0.35 + 0.00125 ppm px (1.78, 0.54, 0.43 px at 64 px a metre; 2.17, 0.66, 0.51 at 128). The CLT hatch is max(3 px, 0.03 m) apart; the insulation's wave has the band's thickness as its period.",
  "The canvas grid: 0.625 m cells, a stronger line every 2.50 m; the minor grid hides below 4 px a cell (PLAN_ZOOM_PX.minorGrid).",
  "A measure shown (Measure) is an overlay, not a level: it recolours the rooms of level 1, 2 or 3 and leaves everything else as the level draws it. At level 0 no measure is shown.",
];

// [element, level 0, level 1, level 2, level 3, how (component, class, source)]
const EL = [
  ["Canvas", "st-canvas, the grid of 0.625 m cells", "same", "same", "same", "st-canvas with --st-cell, --st-grid-x, --st-grid-y set from the zoom"],
  ["Apartment", "type colour at 55 % (1r peach, 2r clay, 3r olive, 4r sky, 5r amber), 1.5 px ink outline on the walls' centre lines; type 13 px sans 700 and area 11 px at its centre", "not drawn as a shape: its rooms carry it", "as level 1", "as level 1", "PlanApartment (x y w h, or points / rings for an L, label at `at` or the point farthest from its edges); --st-type-1r to -5r"],
  ["Corridor, stair hall", "4 % ink wash, 1.5 px ink outline", "a room: corridor colour", "as level 1", "as level 1", "st-plan-common (level 0), st-plan-room data-room=corridor"],
  ["Core", "clay 18 % over the canvas, 1.5 px clay outline, the core's plan in clay", "the core's plan, no outline (the walls round it)", "as level 1", "as level 1", "PlanCore (corePlan): stair-wrap or twin-lift by proportion; runs 0.8 px at 75 %, shaft 1.6 px, cab cross 0.8 px at 50 %, doors cut 3 px in the canvas colour, walking line 0.8 px dashed 5 4 from a dot"],
  ["Rooms", "not drawn", "filled in the function group's colour, no outline", "as level 1", "as level 1", "st-plan-room data-room = roomGroup(type); ROOM_COLOUR_DARK / _LIGHT"],
  ["Apartment with no interior yet", "as any apartment", "hatched -45 degrees in 16 % ink over the canvas, its id in a pill, type and area", "as level 1", "as level 1", "PlanEmpty"],
  ["Walls", "none (centre lines only, the apartments' outlines)", "solid shapes in the wall colour (ink), no line inside; thickness by kind: facade 0.35 m, apartment boundary 0.25 m, inner 0.15 m, each from the room's face outward; corners exact", "as level 1", "the build-up: CLT panels hatched 45 degrees (#BFB6A6 on card, outline #45423D at div), the facade's insulation white with its wave (light) and the cladding a light band (#E9E3D9, outline at div), a boundary wall's two fire linings dotted (#9C9282 dots on #F3EEE6, outline at div), one heavy cut line round them all (ink, cut) turning at every jamb", "PlanWalls (solid), PlanWalls detail=\"buildup\" k openings (level 3); planWalls, wallLayers, wallOutline, WALL_M, WALL_BUILDUP_M"],
  ["Wall thickness", "", "facade 0.35, boundary 0.25 (to the next apartment, the corridor, the core), inner 0.15", "same", "facade: panel 0.15, insulation 0.15, cladding 0.05; boundary (party, corridor, core): fire lining 0.05, panel 0.15, fire lining 0.05, symmetric; inner: one panel 0.15", "wallThickness(kind); kinds from kindFromRuns(case walls) or the probe"],
  ["Grid ticks", "none", "none", "none", "at every 0.625 m grid point along a walled room face, a short line across the face 0.045 m into the room and into the panel; none on an open side or in an opening; #BFB6A6 at div", "PlanWalls buildup ticks (gridTicks), gridOrigin = the canvas grid's origin"],
  ["Timber columns", "a filled square of the panel's width (0.15 m) in the walls' ink at each support point, at least 5 px", "the same square with a 0.8 px hairline in the canvas colour inside its edge, so it reads in the solid wall", "as level 1", "as level 1", "PlanColumns (the studio's SupportSquares: one look for all, no legend); points from the engine on the walls' centre lines"],
  ["Support points (where inner walls may meet the outer walls)", "a hollow clay ring 9 px, stroke 2.5 px, on the outer wall; its number (mono 600 12 px, ink) 24 px inside along the wall's inward normal; selected: filled clay 35 % over the canvas, stroke 3.5 px; where the next click would place one: a dashed ring", "as level 0", "as level 0", "as level 0", "PlanSupports, legend SupportLegend (the Layout Generator's input, look D)"],
  ["Input outline too large for a model", "the outline in caution (2 px); the part beyond the model's frame hatched in caution (45 degrees); the frame a dotted caution box at the outline's corner, its long side along the outline's; one mono line under the outline saying by how much; the handles in caution", "as level 0", "as level 0", "as level 0", "PlanTooLarge with PlanHandles tone caution (the Design Studio and the Structure Check: at most 59.38 x 19.38 m)"],
  ["Open side (rooms touching, no wall)", "none", "dashed gray line 1.1 px, dash 4 3; no wall, no door", "as level 1", "as level 1", "PlanOpenSides (openSides); skip doors with onOpenSide"],
  ["Windows", "none", "an opening in the canvas colour through the facade, two glass lines 0.8 px at 40 % and 60 % of the depth; 1.50 m, 1.00 m in kitchens, baths and WCs", "as level 1", "cut at 1.1 m through the window: the opening tinted (ink 12 % over the canvas), the frame at each jamb (0.07 m wide, 0.09 m deep from the panel's outer face, ink 45 % over the canvas, outlined in ink at div), the glass between at div but at least 1.1 px, the inside sill board, the frame's bottom member and the outside sill seen below (#45423D at light); the paper drawn under the cut", "PlanWindow (plain), PlanWindow detail=\"cut\" k part (level 3; part=\"paper\" inside PlanWalls under, part=\"lines\" after); windowShape, windowDetail, PLAN_WINDOW_M, windowWidth"],
  ["Doors", "none", "the gap in the floor colour of the room it opens into, the leaf 2.2 px in the wall colour from the hinge, the quarter swing 1 px at 75 %; 0.90 m", "as level 1", "leaf 1.1 px, swing 0.7 px (class st-plan-d3 round the level)", "PlanDoor; doorShape; DOOR_DRAWN_M"],
  ["Entrance", "no leaf, no swing: a gap in the outline (4.6 px canvas colour), the sill along it in clay-dark 1.6 px, a filled arrow outside pointing in (3.5 to 12 px out, 11 px wide)", "clay-dark: leaf 2.6 px, swing 1.2 px, the gap, a filled arrow outside pointing in; 1.00 m", "as level 1", "leaf 1.8 px, swing 0.7 px, arrow as level 1", "PlanEntrance offset = boundary / 2 less half the gap (level 0); PlanDoor entrance (levels 1 to 3)"],
  ["Furniture", "none", "none", "the furniture library's own linework, never drawn by hand: ink 82 % at 1.1 px over a 9 % ink wash, details 0.7 px; a fallback piece outlined in clay", "the same lines at 0.75 px", "st-plan-furniture, st-plan-furniture-detail; geometry from the engine (furnisher library)"],
  ["Free areas", "none", "none", "on request or for the selected room only: 45 degree clay hatch, dashed clay outline 1 px, 4 3", "as level 2", "st-plan-free with PlanDefs"],
  ["Room label", "none", "name 12 px sans 500, area 10 px mono below, a 3 px halo in the room's floor colour; corridor and core: name only, muted", "as level 1 plus the score in a ramp badge 11.5 px mono 700", "as level 2, the whole label 1.35 times larger (name 16 px, score 15.5, area 13.5)", "PlanLabel size = PLAN_LABEL_SIZE[level]; PLAN_TEXT_PX"],
  ["Corner handles", "white circles r 5 px, 1.5 px canvas ring, on movable corners", "white squares 8 px", "in an editor only: the selected room's corners as white squares 8 px (how corners get edited); else none", "as level 2", "PlanHandles shape round / square"],
  ["Floor tag", "above the plan, 11 px mono 700, upper case, gray-2", "same", "none", "none", "PlanFloorTag"],
  ["Selection", "", "2.5 px clay on the selected room or wall", "as level 1", "as level 1", "st-plan-selected"],
  ["Dimensions", "outline variant: 1 px gray-2 at 70 %, square ticks, 11 px sans 600", "plan variant: 0.8 px, slashed ends, 10 px mono; a half centimetre as a raised 5", "as level 1", "as level 1", "PlanDimension variant; planDimParts"],
  ["Measure (overlay)", "not shown", "each room in its value's ramp colour (oat to clay, 10 steps), rooms without a value faded to 38 %, labels in ink that reads on the ramp", "as level 1", "as level 1", "rampColour, MEASURE_RAMP, inkOn; PlanLabel floor"],
];

const ORDER = "rooms, PlanWalls (level 3: the windows' paper as `under`), PlanOpenSides, PlanCore, windows, doors, furniture, free areas, labels, selection, handles, floor tag, dimensions.";

const NEVER = [
  "Do not draw furniture, cores, stairs or doors by hand: use the components and the engine's geometry.",
  "Do not invent wall build-ups: an inner wall is one panel; a boundary wall is a panel between two fire linings; the facade is panel, insulation, cladding. Panel joints (seams), load-bearing versus light walls and railings are not drawn until an engine supplies them.",
  "Do not draw a wall, a door or a window on an open side.",
  "Do not use colours outside the tokens (styles/tokens.css, styles/plan.css); no new line widths.",
  "Do not show level 3 elements or furniture below 40 px a cell (except an app listed under App exceptions).",
  "Do not scale lines or text with the zoom, except level 3's planWeights.",
];

const EXCEPTIONS = [
  "Furnisher: draws only levels 2 and 3. Furniture is shown at every zoom, and zooming out stops at the whole plan, so levels 0 and 1 never appear in this app. Every other rule of levels 2 and 3 applies as written.",
];

const OPEN = [
  "Boundary wall build-up (a proposal: a fire protection layer round the load-bearing structure): the 0.15 m CLT panel between two 0.05 m fire linings (gypsum fibre boards, the encapsulation between two fire compartments), dotted, so 0.25 m in all and read the same from either side. The panel lines up with the inner walls' and the facade's panels; the linings run unbroken past an inner wall and stop at the facade's panel. Thicknesses to be checked with the engineers.",
];

function md() {
  const row = (c) => "| " + c.map((x) => String(x).replace(/\|/g, "/")).join(" | ") + " |";
  return [
    "# Plan drawing: the specification",
    "",
    "For anyone who draws plans with @spatialtimber/ui. Generated from `ui/canvas/spec.cjs` (run `node ui/canvas/spec.cjs`); the canvas board \"Plan drawing: the specification\" shows the same. Every element below is drawn exactly so; what is not here is not drawn.",
    "",
    "## The levels",
    "",
    row(["Level", "Name", "From", "That is", "What it shows"]), row(["---", "---", "---", "---", "---"]),
    ...LEVELS.map((l) => row([l.n, l.name, l.from, l.ppm, l.what])),
    "",
    "## Dynamic zoom across the levels",
    "",
    ...ZOOM.map((x) => "- " + x),
    "",
    "## Every element at every level",
    "",
    "Weights at level 3: cut, div and light are planWeights(ppm).",
    "",
    row(["Element", "Level 0", "Level 1", "Level 2", "Level 3", "How"]), row(["---", "---", "---", "---", "---", "---"]),
    ...EL.map((e) => row(e.map((x) => x || "none"))),
    "",
    "## Drawing order",
    "",
    ORDER,
    "",
    "## Never",
    "",
    ...NEVER.map((x) => "- " + x),
    "",
    "## App exceptions",
    "",
    "Deviations for one app only. Every other app follows the levels above.",
    "",
    ...EXCEPTIONS.map((x) => "- " + x),
    "",
    "## Open",
    "",
    ...OPEN.map((x) => "- " + x),
    "",
  ].join("\n");
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/`/g, "");
function board() {
  const ladder = `<div class="sp-ladder">${LEVELS.map((l) => `<div class="sp-step"><b>${l.n}  ${l.name}</b><span class="sp-from">${l.from} · ${l.ppm}</span><span>${esc(l.what)}</span></div>`).join("")}</div>`;
  const zoom = `<ul class="sp-list">${ZOOM.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  const table = `<table class="sp-table"><thead><tr><th>Element</th><th>Level 0</th><th>Level 1</th><th>Level 2</th><th>Level 3</th><th>How</th></tr></thead><tbody>${EL.map((e) => `<tr>${e.map((x, i) => `<td${i === 0 ? ' class="sp-el"' : i === 5 ? ' class="sp-how"' : x === "as level 1" || x === "as level 2" || x === "same" ? ' class="sp-same"' : ""}>${esc(x || "none")}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const lists = `<div class="sp-cols"><div><h3>Drawing order</h3><p>${esc(ORDER)}</p></div><div><h3>Never</h3><ul class="sp-list">${NEVER.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div><div><h3>Open</h3><ul class="sp-list">${OPEN.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div></div>`;
  return `<h3>The levels and the dynamic zoom</h3>${ladder}${zoom}<h3>Every element at every level</h3>${table}${lists}`;
}
const CSS = `.sp-ladder{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:8px 0 10px}.sp-step{display:flex;flex-direction:column;gap:4px;padding:12px;border:1px solid var(--st-line);border-radius:8px;font:400 12.5px/1.45 var(--st-sans);color:var(--st-gray)}.sp-step b{font:600 14px var(--st-sans);color:var(--st-ink)}.sp-from{font:500 11px var(--st-mono);color:var(--st-clay)}
.sp-list{margin:6px 0 14px;padding-left:18px;font:400 12.5px/1.55 var(--st-sans);color:var(--st-ink-2)}.sp-list li{margin:2px 0}
.sp-table{width:100%;border-collapse:collapse;font:400 11.5px/1.45 var(--st-sans);color:var(--st-ink-2);margin:6px 0 16px}.sp-table th{text-align:left;font:600 11px var(--st-mono);letter-spacing:.04em;text-transform:uppercase;color:var(--st-gray);padding:6px 8px;border-bottom:1px solid var(--st-line)}.sp-table td{vertical-align:top;padding:7px 8px;border-bottom:1px solid var(--st-line)}.sp-el{font-weight:600;color:var(--st-ink);white-space:nowrap}.sp-how{font-family:var(--st-mono);font-size:10.5px;color:var(--st-gray)}.sp-same{color:var(--st-gray)}
.sp-cols{display:grid;grid-template-columns:1fr 1.3fr 1.3fr;gap:20px;font:400 12.5px/1.55 var(--st-sans);color:var(--st-ink-2)}
h3{font:600 15px var(--st-sans);color:var(--st-ink);margin:14px 0 4px}`;

module.exports = { LEVELS, ZOOM, EL, ORDER, NEVER, EXCEPTIONS, OPEN, md, board, CSS };
if (require.main === module) { fs.writeFileSync(path.join(__dirname, "..", "PLAN_SPEC.md"), md()); console.log("PLAN_SPEC.md", EL.length, "elements"); }
