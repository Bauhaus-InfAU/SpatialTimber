// Run from the hub root: node ui/canvas/build.cjs && node ui/canvas/gen.cjs. Publish ui/canvas/project/** to the design-system artifact as project/** (publish_files, mode replace).
// Builds the design-canvas project for @spatialtimber/ui from the real package: every board is markup, the package's classes and its components rendered to static HTML (out/ssr.cjs), the plan as positioned elements, so each piece can be selected and commented on.
const SSR = require("./out/ssr.cjs");
const fs = require("fs"), path = require("path");
const D = __dirname, S = path.join(__dirname, "../src/styles/"), OUT = path.join(D, "project");
fs.mkdirSync(OUT, { recursive: true }); for (const f of fs.readdirSync(OUT)) fs.rmSync(path.join(OUT, f), { recursive: true, force: true }); fs.mkdirSync(path.join(OUT, "ds/spatialtimber"), { recursive: true });
fs.copyFileSync(path.join(D, "out/st.css"), path.join(OUT, "ds/spatialtimber/st.css"));

// token values per theme, read from the CSS so the labels never drift
const vars = (txt) => Object.fromEntries([...txt.matchAll(/(--st-[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const block = (file, sel) => { const t = fs.readFileSync(S + file, "utf8"); const i = t.indexOf(sel); if (i < 0) return {}; const a = t.indexOf("{", i), b = t.indexOf("}", a); return vars(t.slice(a, b)); };
const LIGHT = { ...block("tokens.css", ":root{"), ...block("plan.css", ":root, [data-theme] {"), ...block("theme-dark.css", ":root { --st-canvas") };
const DARK = { ...LIGHT, ...block("theme-dark.css", ':root[data-theme="dark"] {'), ...block("plan.css", ':root[data-theme="dark"] {') };
const val = (th, n) => (th === "dark" ? DARK : LIGHT)["--st-" + n] || "";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const HEAD = (title) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<script src="./support.js"></script>
<link rel="stylesheet" href="ds/spatialtimber/st.css">
</head><body>
<x-dc>
<helmet><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&amp;family=JetBrains+Mono:wght@400;500;600&amp;display=swap"><style>
body{margin:0;background:#151412}
.ds-h{margin:0;font:600 25px/1.15 var(--st-sans);letter-spacing:-.02em;color:var(--st-ink)}
.ds-sub{margin:4px 0 0;font-size:13.5px;line-height:1.5;color:var(--st-gray);max-width:860px}
.ds-cap{font:500 11px var(--st-mono);letter-spacing:.1em;text-transform:uppercase;color:var(--st-gray)}
.ds-spec{font:400 11px var(--st-mono);color:var(--st-gray)}
.ds-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.ds-col{display:flex;flex-direction:column;gap:12px;min-width:0}
.ds-col>.st-seg{align-self:flex-start}
.ds-frame{background:#1E1D1A;color:#ECE9E1;--st-ink:#ECE9E1;--st-gray:#A39F95;--st-line:rgba(236,233,225,.15);font-family:var(--st-sans)}
${SSR.PLAN_CSS}
${SSR.SEL_CSS}
.ds-plan-cap{font-size:13px;line-height:1.5;color:var(--st-gray);max-width:420px}
.ds-theme{padding:24px;border-radius:16px;border:1px solid var(--st-line);display:flex;flex-direction:column;gap:22px;min-width:0}
</style></helmet>
`;
const TAIL = (w, h, logic = "") => `
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${w},"height":${h}}}'>
class Component extends DCLogic {
  renderVals() { return { yes: true, no: false, noop: () => {}${logic} }; }
}
</script>
</body></html>
`;
const boards = {}; const order = [];
// heights.json: the boards' content heights as measured in a browser (a board shorter than its content is cut on the canvas)
const HEIGHTS = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, "heights.json"), "utf8")); } catch { return {}; } })();
function board(file, title, w, h, body, opts = {}) {
  h = Math.max(h, HEIGHTS[file] || 0);
  const html = HEAD(title) + `<div ${(opts.twin ?? body.includes("ds-theme")) ? 'class="ds-frame"' : `data-theme="${opts.theme || "dark"}" class="st-root"`} style="width:${w}px;min-height:${h}px;box-sizing:border-box;padding:${opts.pad ?? 32}px;display:flex;flex-direction:column;gap:26px">
${opts.noHead ? "" : `<div><h1 class="ds-h">${esc(title)}</h1>${opts.sub ? `<p class="ds-sub">${esc(opts.sub)}</p>` : ""}</div>`}
${body}
</div>` + TAIL(w, h, opts.logic);
  fs.writeFileSync(path.join(OUT, file), html);
  boards[file] = { w, h, title, ...(opts.interactive ? { is_interactive: true } : {}) }; order.push(file);
}
const twin = (fn, cols = 2) => `<div style="display:grid;grid-template-columns:repeat(${cols}, minmax(0, 1fr));gap:20px">${["dark", "light"].map((t) => `<div data-theme="${t}" class="st-root ds-theme"><span class="ds-cap">${t === "dark" ? "Dark, the default" : "Light"}</span>${fn(t)}</div>`).join("")}</div>`;

// 1 Foundations
const TOK = ["ink", "ink-2", "gray", "gray-2", "mute-2", "paper", "card", "oat", "white", "ground", "clay", "clay-dark", "peach", "olive", "sky", "ok", "warn", "line"];
const TYPE = [["display", "44", "600", "Building on top", "--st-track-display"], ["h2", "25", "600", "Heading two", ""], ["h3", "19", "600", "Heading three", ""], ["body", "16", "400", "Body text sets the reading size of panels and the About sheet.", ""], ["small", "13", "400", "Small text: panel rows, notes, help under a field.", ""], ["label", "11", "500", "LABEL IN MONO", "--st-track-label"]];
board("Foundations.dc.html", "Foundations: colour tokens, type, radii", 1440, 880, twin((t) => `
<div style="display:grid;grid-template-columns:repeat(6, minmax(0, 1fr));gap:10px">${TOK.map((n) => `<div class="ds-col" style="gap:5px"><span style="height:40px;border-radius:8px;border:1px solid var(--st-line);background:var(--st-${n})"></span><span style="font-size:12.5px;font-weight:500">${n}</span><span class="ds-spec">${esc(val(t, n))}</span></div>`).join("")}</div>
<div class="ds-col" style="gap:14px">${TYPE.map(([n, px, w, s, tr]) => `<div style="display:grid;grid-template-columns:96px minmax(0, 1fr);gap:14px;align-items:baseline"><span class="ds-spec">${n} ${px}/${w}</span><span style="font-size:var(--st-fs-${n});font-weight:${w};line-height:1.15;${tr ? `letter-spacing:var(${tr});` : ""}${n === "label" ? "font-family:var(--st-mono);color:var(--st-gray);" : ""}">${s}</span></div>`).join("")}
<div style="display:grid;grid-template-columns:96px minmax(0, 1fr);gap:14px;align-items:baseline"><span class="ds-spec">mono 13</span><span style="font:400 13px var(--st-mono)">0123456789 Â· 63.2 mÂ² Â· seed 4127</span></div></div>
<div class="ds-row" style="gap:14px">${["sm", "md", "lg", "card", "pill"].map((r) => `<div class="ds-col" style="gap:5px;align-items:center"><span style="width:${r === "pill" ? 84 : 56}px;height:40px;border:1.5px solid var(--st-ink-2);border-radius:var(--st-r-${r})"></span><span class="ds-spec">r-${r} ${esc(val(t, "r-" + r))}</span></div>`).join("")}</div>`), { sub: "Read from ui/src/styles/tokens.css and theme-dark.css. The dark theme is the default; every value on the right is what the light theme sets." });

// 2 Plan colours
const GROUPS = ["living", "studio", "bedroom", "children", "kitchen", "open-kitchen", "bathroom", "wc", "corridor", "core", "other"];
const sw = (bg, name, spec, w = 92) => `<div class="ds-col" style="gap:5px;width:${w}px"><span style="height:40px;border-radius:8px;border:1px solid var(--st-line);background:${bg}"></span><span style="font-size:12.5px;font-weight:500">${name}</span><span class="ds-spec">${esc(spec)}</span></div>`;
board("PlanColours.dc.html", "Plan colours: apartments, rooms, measures, plan lines", 1440, 950, twin((t) => `
<div class="ds-col"><span class="ds-cap">Apartment types (level 0)</span><div class="ds-row">${["1r", "2r", "3r", "4r", "5r"].map((k) => sw(`var(--st-type-${k})`, k.replace("r", " room" + (k === "1r" ? "" : "s")), val(t, "type-" + k))).join("")}</div></div>
<div class="ds-col"><span class="ds-cap">Rooms, muted by function (levels 1 and 2)</span><div class="ds-row">${GROUPS.map((g) => sw(`var(--st-plan-${g})`, g, val(t, "plan-" + g), 84)).join("")}</div></div>
<div class="ds-col"><span class="ds-cap">Measures, oat to clay (level 3)</span><div style="display:grid;grid-template-columns:repeat(10, minmax(0, 1fr));gap:4px">${[...Array(10).keys()].map((i) => `<div class="ds-col" style="gap:4px"><span style="height:34px;border-radius:4px;background:var(--st-ramp-${i})"></span><span class="ds-spec">${i / 10 + 0.05 < 1 ? (i / 10).toFixed(1) : ""}</span></div>`).join("")}</div></div>
<div class="ds-col"><span class="ds-cap">Plan lines and surfaces</span><div class="ds-row">${["wall", "surface", "furniture", "glass", "entrance", "selected", "over", "label", "dim-line"].map((n) => sw(`var(--st-plan-${n})`, n, val(t, "plan-" + n), 84)).join("")}</div></div>`), { sub: "Apartments keep the pastels of the old demonstrator; rooms are muted so furniture and labels stay readable when zoomed in; measures run oat to clay. From ui/src/styles/plan.css and plan.ts." });

// 3 Header
const hdrBox = (cap, h) => `<div class="ds-col" style="gap:6px"><span class="ds-cap">${cap}</span><div style="width:1296px;border-radius:10px;overflow:hidden;border:1px solid var(--st-line)">${h}</div></div>`;
board("Header.dc.html", "Header (AppHeader): light in both themes", 1360, 470, `<div class="ds-col" style="gap:18px">${hdrBox("A tool, engine ready", SSR.header("layout", "ready"))}${hdrBox("A tool with its own action, engine busy", SSR.header("structure", "busy", "Export"))}${hdrBox("The central app", SSR.header("home"))}</div>`, { sub: "64 px. The mark and wordmark with both universities under it, the tool in text with its one-line description, the app's own actions, engine, Home, About, theme, and the funders under Funded by. Light in the dark theme too, so the funders' logos sit on their own ground." });

// 4 Controls
const controls = () => `
<div class="ds-col"><span class="ds-cap">Buttons</span><div class="ds-row"><button class="st-btn st-btn--primary">Generate</button><button class="st-btn st-btn--ink">Ink</button><button class="st-btn st-btn--secondary">Secondary</button><button class="st-btn st-btn--ghost">Ghost</button><button class="st-btn st-btn--secondary st-btn--sm">Small</button><button class="st-btn st-btn--primary st-btn--sm">Small primary</button></div></div>
<div class="ds-col"><span class="ds-cap">Choice: segmented, tabs</span><div class="st-seg"><button class="active">3D</button><button>2D</button><button>Plan</button></div><div class="st-tabs"><button class="st-tab active">Rules</button><button class="st-tab">Measures</button><button class="st-tab">Provenance</button></div></div>
<div class="ds-col"><span class="ds-cap">Fields</span><div style="display:grid;grid-template-columns:repeat(2, minmax(0, 1fr));gap:12px"><div class="st-field"><label class="st-flabel">Corridor width</label><input class="st-input" value="1.50 m"></div><div class="st-field"><label class="st-flabel">Apartment</label><select class="st-select"><option>A3 Â· 63 mÂ²</option></select></div><div class="st-field is-error"><label class="st-flabel">Storeys</label><input class="st-input" value="14"><span class="st-help">At most 8 on this building.</span></div></div></div>
<div class="ds-col"><span class="ds-cap">Slider, check, toggle</span><div class="st-slider-row"><input class="st-slider" type="range" min="0" max="100" value="40"><span class="st-slider-val">40 %</span></div><div class="ds-row" style="gap:22px"><label class="st-check"><input type="checkbox" checked><span class="box"></span>Show furniture</label><label class="st-check"><input type="checkbox"><span class="box"></span>Show grid</label><label class="st-toggle"><input type="checkbox" checked><span class="track"></span>Measures</label><label class="st-toggle"><input type="checkbox"><span class="track"></span>Labels</label></div></div>
<div class="ds-col"><span class="ds-cap">Badges and chips</span><div class="ds-row"><span class="st-badge">Plain</span><span class="st-badge st-badge--clay">Clay</span><span class="st-badge st-badge--ink">Ink</span><span class="st-badge st-badge--ok">Passed</span><span class="st-badge st-badge--ghost">Ghost</span><span class="st-chip">8 samples</span><span class="st-chip st-chip--on">A3 Â· 3 rooms</span></div></div>`;
board("Controls.dc.html", "Controls", 1440, 800, twin(controls), { sub: "Classes from components.css and app.css, as an app writes them. Click, type and drag: they work.", interactive: true });

// 5 Panels and states
const states = () => `${SSR.states()}
<div class="st-alert st-alert--warning">Two rooms are below their minimum area. The layout is shown, the rule check marks them.</div>
<div style="display:grid;grid-template-columns:repeat(2, minmax(0, 1fr));gap:10px"><div class="st-card"><b style="font-weight:600">A card</b><div style="color:var(--st-gray);font-size:13px">st-card on the panel ground.</div></div><div class="st-panel"><b style="font-weight:600">A panel</b><div style="color:var(--st-gray);font-size:13px">st-panel, the paper ground.</div></div></div>
<div style="position:relative;height:200px;border-radius:12px;overflow:hidden;border:1px solid var(--st-line);transform:translateZ(0)">${SSR.busy()}</div>`;
board("States.dc.html", "Panels and states", 1440, 1010, twin(states), { sub: "Section, EngineChip, ErrorNote and Busy rendered from the package; table, alert, card and panel are its classes." });

// 6 Icons and tools
const ICONS = ["plus", "minus", "x", "check", "chevron", "prev", "next", "back", "open", "swap", "lock", "bin", "fit", "select", "send", "stop", "play", "layers", "refresh", "info", "sun", "moon", "undo", "redo", "reset", "download", "export", "zoomIn", "zoomOut"];
board("Icons.dc.html", "Icons and tools", 1440, 770, twin(() => `
<div style="display:grid;grid-template-columns:repeat(8, minmax(0, 1fr));gap:12px 8px">${SSR.icons(ICONS).map(({ n, svg }) => `<div class="ds-col" style="gap:6px;align-items:center"><span style="width:22px;height:22px;color:var(--st-ink);display:block">${svg}</span><span class="ds-spec">${n}</span></div>`).join("")}</div>
<div style="display:grid;grid-template-columns:repeat(2, minmax(0, 1fr));gap:10px">${SSR.tools().map((t) => `<div class="st-card" style="display:flex;flex-direction:column;gap:8px"><span class="st-mod">${t.glyph}<span class="st-mod-name">${esc(t.title)}</span></span><span style="color:var(--st-gray);font-size:13px">${esc(t.line)}</span></div>`).join("")}</div>`), { sub: "Icon: 24 px stroke icons, currentColor." });

// 7 Plan drawing: the elements, then the four levels of detail, each as positioned elements from the package's geometry
const SC = SSR.scenes(36);
const elem = (title, spec, pic) => `<div class="ds-col" style="gap:8px;overflow:hidden"><span style="font-weight:600;font-size:14px">${title}</span><span class="ds-spec">${spec}</span>${pic}</div>`;
const labelChip = (group, inner) => `<div style="position:relative;width:100%;height:64px;background:var(--st-plan-${group});border-radius:6px"><div class="pl-label" style="position:absolute;left:50%;top:32px;--halo:var(--st-plan-${group})">${inner}</div></div>`;
board("PlanElements.dc.html", "Plan drawing: every element at every zoom level", 1520, 6960, `<style>${SSR.MATRIX_CSS}</style>${SSR.elementMatrix(require("./spec.cjs"))}`, { sub: "The drawing instructions, element by element: each drawn with the package's own components at a zoom inside each level (36, 56, 84 and 128 px a metre, true to scale, so level 0 is small), the rule under it, the component and classes on the left. The same rules are ui/PLAN_SPEC.md (spec.cjs). Not drawn means not drawn at that level." });
const SPEC = require("./spec.cjs");
const LV = [
  ["Apartments", 0, "Level 0, zoomed out, as the studio draws it: no wall thickness. Each apartment in its type colour at 55 % inside a 1.5 px light outline on the walls' centre lines, type and area at its centre; the core in clay with its lift and stair; entrances as leaf and swing; corners as white handles; the floor tag above and the overall dimensions outside, a half centimetre as a raised 5."],
  ["Rooms", 1, "Level 1, as the studio draws it: light walls by kind on the dark canvas, rooms in their muted colours, windows as dark gaps, doors with a solid light swing, entrances in clay, the core in clay with lift and stair. No coloured apartment outlines: corners as small square handles. An apartment without an interior yet (A2) is hatched with its id pill, type and area. A wall can be picked (the party wall between A3 and A4, in clay)."],
  ["Furniture", 2, "Level 2, furniture with solid walls: no longer reached by zooming (the zoom goes from level 1 to level 3 at 40 px a cell, as in the studio); it is the furnished plan for an app that shows furniture below 40 px (App exceptions). From a real engine result: a furnished 4r apartment of the Furnisher's archive (case a60e4f9e), drawn with the package's own plan components. Level 1 plus the furniture: the walls stay solid by kind (facade 0.35, apartment boundary 0.25, inner 0.15 m); where two rooms meet with no wall a dashed line and no door; windows as openings with two glass lines; doors on the room the engine opens them into, with its hinge; the entrance in clay with its arrow; every piece of furniture in the library's own linework (1.1 px ink lines over a 9 % wash); the free areas of the bedroom hatched and the bedroom selected; labels with score and area; overall dimensions. Every element is its own layer."],
  ["Detail", 3, "Level 3, from 40 px a cell (64 px a metre) as in the studio, drawn here at 128 px a metre: the studio's construction drawing: the walls' build-up (CLT panels hatched, the facade's insulation with its wave and its cladding, the apartment boundary's CLT between two fire linings, dotted: a proposal), the 0.625 m grid as ticks on the rooms' faces, one heavy cut line round all walls turning at every jamb, the windows cut through their frames (frame at each jamb, glass, the sills seen below), doors and furniture in finer lines. Line weights grow with the zoom (planWeights). Every element is its own layer."],
];
LV.forEach(([name, lv, cap]) => { const p = lv >= 2 ? SSR.furnished(lv === 3 ? 128 : 62, { zonesIn: "g", selected: "g", level: lv }) : SSR.planMarkup(lv, lv === 0 ? 44 : 60); board(`Plan${name}.dc.html`, `Plan level ${lv}: ${name.toLowerCase()}`, Math.max(1440, p.width + 140), p.height + 170, `<div style="display:flex;gap:28px;align-items:flex-start">${p.html}</div>`, { sub: cap }); });
{ const p = SSR.planMarkup(3, 60); board("PlanMeasure.dc.html", "A measure shown: the overlay", 1440, p.height + 170, `<div style="display:flex;gap:28px;align-items:flex-start">${p.html}</div>`, { sub: "Not a level: a measure recolours the rooms of level 1, 2 or 3 (here over level 1). Each room in its value's colour on the ramp, oat to clay; rooms without a value faded to 38 %; labels in ink that reads on the ramp." }); }
board("PlanSpec.dc.html", "Plan drawing: the specification", 1440, 2640, `<style>${SPEC.CSS}</style>${SPEC.board()}`, { sub: "Every element of every level, for the app sessions: drawn exactly so, and what is not here is not drawn. The same text is ui/PLAN_SPEC.md in the package (generated from ui/canvas/spec.cjs)." });
{ const sc = SSR.selectionScene(62); board("Selection.dc.html", "Acting on a selection: the bar and the context menu", 1440, sc.height + 560, `<div style="display:flex;gap:28px;align-items:flex-start">${sc.html}<div class="ds-c" style="font:400 13px/1.55 var(--st-sans);color:var(--st-gray);max-width:520px">Select an element on the plan: the <b>selection bar</b> appears above it (its name, its size, rotate, mirror, duplicate, more, delete). A right click on any element, or the bar's more, opens the <b>context menu</b> beside the pointer: one slim row of icons (slimmer, icon based), groups split by a thin line, Delete last in clay. Hovering an icon shows its name and key (shown open on Rotate); the info icon shows what the element is and its figures. Escape or a click outside closes it; arrow keys and Enter work. The full list look stays available (look="list"). The studio has the bar (its selection bar in the Building step); the menu is new.<br><br>Package: SelectionBar, ContextMenu, useContextMenu, PLAN_ACTIONS (rotate R, mirror H and V, duplicate Ctrl D, replace, edit, lock L, rules I, delete Del).</div></div><div class="sel-cap" style="margin-top:34px">Each element's menu, as proposed</div><div class="sel-menus">${SSR.menus()}</div>`, { sub: "Proposal (a context menu for more information and options on a selected element). The bed of the furnished case is selected." }); }
board("PlanPieces.dc.html", "Furniture: the library's pieces", 1440, 700, `<div class="pl-pieces">${SSR.pieces(95)}</div><div class="ds-c" style="margin-top:22px;font:400 13px/1.55 var(--st-sans);color:var(--st-gray);max-width:1100px">Rules for every app: furniture is never drawn by hand. It comes from the engine's furniture library (furnisher-engine, library/default/furniture_library.json) as closed polylines in metres and is drawn as it is: each line the class st-plan-furniture, 1.1 px in the ink at 82 % over a 9 % ink wash on the room's floor colour (as the walls, light on dark), round joins, non-scaling stroke, all lines of a piece at the same weight. A piece the engine placed from its fallback list takes a clay outline (st-plan-furniture fallback). Free areas: the piece's big box minus its small box, hatched 45° in clay with a dashed outline (st-plan-free). Pieces show from level 2 (a grid cell of 40 px and more).</div>`, { sub: "Each piece of the case above alone, at 95 px per metre, on its room's floor colour, with its size from the geometry." });
{ const p = SSR.planMarkup(1, 60); board("PlanRoomsLight.dc.html", "Plan level 1, light", 1440, p.height + 170, p.html, { theme: "light", sub: "The rooms level in the light theme." }); }

// Results and measures (archive, 2026-12-12)


board("Mix.dc.html", "Apartments as polygons, walls from centre lines, timber columns", 1440, 1560, SSR.mixKit(), { sub: "Asked by the Apartment Mix: apartments as the engine gives them (rectangles and L shapes, touching on the walls' centre lines) and the timber columns, after the studio." });

// Level 0: rooms
board("Rooms0.dc.html", "Plan level 0: rooms", 1440, 1560, SSR.rooms0Kit(), { sub: "One interior, next to level 0: apartments (a floor). Asked by the Apartment Archive (the artifact plans are more legible). PlanRooms in the package, PlanPreview look=rooms for cards." });
board("Rooms0Light.dc.html", "Plan level 0: rooms, light", 1440, 1560, SSR.rooms0Kit(), { theme: "light", sub: "The same in the light theme." });

// Editing an outline (the archive's interaction spec, 2026-12-13)
board("OutlineEditor.dc.html", "Editing an outline", 1440, 1340, SSR.outlineEditorKit(), { sub: "useOutlineEditor with OutlineTools, ShapesMenu, KindLegend and ScaleBar, from the Apartment Archive's interaction spec. The states as the editor draws them; try it live in the gallery." });
// Exploring a pool (archive round 2, 2026-12-12)
board("Pool.dc.html", "Exploring a pool: the archive explorer from the package", 1440, 900, `<div style="position:relative;width:1440px;height:900px">${SSR.exploreKit()}</div>`, { pad: 0, noHead: true });
board("PoolPieces.dc.html", "Exploring a pool: option cards, shape tiles, the count, result cards", 1440, 480, SSR.poolPieces(), { sub: "From the Apartment Archive's round 2 (pretty well done). Every element from the package." });

// 8 Frame, rendered from AppShell with the plan in its stage
board("Frame.dc.html", "The app frame, dark", 1440, 900, `<div style="position:relative;width:1440px;height:900px">${SSR.frame(1)}</div>`, { pad: 0, noHead: true });
board("FrameLight.dc.html", "The app frame, light", 1440, 900, `<div style="position:relative;width:1440px;height:900px">${SSR.frame(2, true)}</div>`, { pad: 0, noHead: true, theme: "light" });

// 9 About
board("About.dc.html", "About sheet", 1000, 1120, `<div style="position:relative;width:1000px;height:1120px;transform:translateZ(0)">${SSR.about("layout")}</div>`, { pad: 0, noHead: true });

// Performance measures
board("PerfPanel.dc.html", "Performance measures: the panel", 1440, 700, SSR.perfPanel(), { sub: "The eight measures of an interior, as the Apartment Archive's measures board proposes them: PerformanceCard rows (a value, a count as steps, a choice as a share), PERFORMANCE_MEASURES. Values from its example 4r." });
board("PerfPlans.dc.html", "Performance measures: on the plan", 1440, 2240, SSR.perfPlans(), { sub: "What the plan draws when a measure is picked: PlanDaylight, PlanAccessTree with AccessGraph, PlanShafts, PlanRoomMark, PlanMeasureLine, MeasureLegend, over a stand-in 4r drawn with the package (values from the archive's example)." });
board("PerfPlot.dc.html", "Performance measures: choose the plot's axes", 1440, 560, SSR.perfPlot(), { sub: "ParallelPlot onAxes: remove, reorder and add measures on the plot itself (I like this, also with the drag to rearrange)." });

// canvas.json: rows
const rows = [["Foundations.dc.html", "PlanColours.dc.html"], ["Header.dc.html", "Controls.dc.html"], ["States.dc.html", "Icons.dc.html"], ["PlanElements.dc.html", "PlanApartments.dc.html", "Rooms0.dc.html", "PlanRooms.dc.html"], ["PlanFurniture.dc.html", "PlanDetail.dc.html"], ["PlanPieces.dc.html", "PlanMeasure.dc.html", "PlanRoomsLight.dc.html"], ["PlanSpec.dc.html"], ["Frame.dc.html", "FrameLight.dc.html", "About.dc.html"], ["Selection.dc.html"], ["Mix.dc.html"]];
const titles = ["1  Foundations", "2  Header and controls", "3  States, icons, tools", "4  Plan drawing: elements and levels of detail", "", "", "", "5  The app frame and About", "6  Acting on a selection", "8  Results and measures"];
const notes = {}; let y = 0;
rows.forEach((r, i) => { if (titles[i]) notes["t" + (i + 1)] = { x: 0, y: y - 110, text: titles[i], kind: "title1", maxW: 4400 }; y += 160; let x = 0, hh = 0; r.forEach((f) => { Object.assign(boards[f], { x, y }); x += boards[f].w + 80; hh = Math.max(hh, boards[f].h); }); y += hh + 220; });
notes.n1 = { x: 3040, y: 160, w: 380, text: "The current @spatialtimber/ui, built from the package itself: its CSS, its components rendered to markup and the plan drawn as elements from its geometry. Select and comment on any piece. Dark is the default; light boards and columns sit beside it.", size: "m", fill: "yellow" };
const canvas = { v: 3, createdOnFiles: { v: 1, at: new Date().toISOString().slice(0, 19) + "Z" }, title: "SpatialTimber design system: the current version", launch: { view: "canvas" }, pages: [], boards: Object.fromEntries(order.map((f) => [f, boards[f]])), order, notes, designSystems: [] };
fs.writeFileSync(path.join(OUT, "canvas.json"), JSON.stringify(canvas));
console.log(order.length, "boards;", JSON.stringify(Object.keys(DARK).length), "dark tokens");
