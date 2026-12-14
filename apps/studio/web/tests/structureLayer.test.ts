// The Structure step on the canvas (T022, docs/integration/PLAN_steps-3-4.md Task 7; H226; src/parts/structureLayer.ts):
// the utilisation's colours, an excluded slab cell hatched, the storeys placed in the stack, nothing drawn from a run
// that is out of date or of another subdivision, the walls that do not carry handed to the walls only in apartments that
// show the run's designs, and the part registered as the other canvas layers are.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { LayerView } from "../src/studio/layers";
import type { StructureRead } from "../src/studio/steps";
import { partLayers } from "../src/studio/registries";
import { PAGE_PARTS } from "../src/parts/index";
import { CANVAS_LAYERS } from "../src/ui/canvasLayers";
import { EXCLUDED, LEGEND, OVER, OVER_WALL, lightSegments, onRunDesigns, setStructure, storeyIndex, structureLayer, structureNow, utilColour, utilDrawing, wallAt } from "../src/parts/structureLayer";
import type { StructureView } from "../src/parts/structureLayer";
import { MEASURE_RAMP, UTIL_OVER, UTIL_OVER_HATCH, UTIL_OVER_SWATCH } from "@spatialtimber/ui";

test("the colour of 0, 0.95 and 1.2 is ui's ramp's first and last step and ui's flat over-capacity colour above the limit; between the stops the ramp, up to 1.0 the last stop (request Q4)", () => {
  const [first, last] = [MEASURE_RAMP[0].toUpperCase(), MEASURE_RAMP[MEASURE_RAMP.length - 1].toUpperCase()];
  assert.equal(utilColour(0), first);
  assert.equal(utilColour(0.95), last);
  assert.equal(utilColour(1.2), OVER);
  assert.equal(OVER, UTIL_OVER.toUpperCase(), "ui's flat colour of over capacity (5a38f97), for 3D and the panel's bar");
  assert.equal(utilColour(1.0), last, "1.0 itself is not above 1.0");
  assert.equal(utilColour(-0.1), first);
  const mid = utilColour(0.25);
  assert.notEqual(mid, first);
  assert.notEqual(mid, last);
});

const READ: StructureRead = {
  run: "R1",
  current: true,
  inputs: { designs: { "F1-01": "J3/F1-01/A", "F2-01": "J3/F2-01/A" } },
  result: {
    format: "stc-structure-result@1",
    storeys: [
      {
        storey: 0,
        walls: [
          { a: [0, 0], b: [0.625, 0], kind: "interior", load_bearing: true, util: 0.41 },
          { a: [0.625, 0], b: [1.25, 0], kind: "interior", load_bearing: false, util: null },
          { a: [0, 0], b: [0, 0.625], kind: "outline", load_bearing: true, util: 1.3 },
        ],
        slab: [
          { x: 0, y: 0, util: 0.22, excluded: false },
          { x: 0.625, y: 0, util: 0.9, excluded: true },
        ],
      },
      { storey: 1, walls: [{ a: [2.5, 1.25], b: [2.5, 1.875], kind: "interior", load_bearing: false, util: null }], slab: [{ x: 0, y: 0, util: 1.1, excluded: false }] },
    ],
  },
};
const U = (px: number) => px / 50;

test("an excluded slab cell is drawn hatched in #B2AEA7, not coloured by its value; the others and the carrying walls by theirs", () => {
  const html = renderToStaticMarkup(createElement("svg", null, utilDrawing(READ, [0, 1], 30, U)));
  assert.match(html, /<rect x="0" y="0" width="0.625" height="0.625" fill="#[0-9A-F]{6}" class="st-util-cell"/);
  assert.ok(html.includes(`fill="${utilColour(0.22)}"`));
  assert.match(html, /<rect x="0.625" y="0" width="0.625" height="0.625" fill="url\(#st-util-hatch\)" class="st-util-excluded"/);
  assert.match(html, new RegExp(`<pattern id="st-util-hatch"[^>]*><line [^>]*stroke="${EXCLUDED}"`));
  assert.ok(!html.includes(`fill="${utilColour(0.9)}"`), "the excluded cell's value is not drawn");
  // the second storey 30 m further in the stack, overloaded: ui's hatch (5a38f97), the top clay with clay-dark lines at
  // 45°, two to a cell, each a third of the pitch wide
  assert.match(html, /<rect x="0" y="30" width="0.625" height="0.625" fill="url\(#st-util-hatch-over\)" class="st-util-cell st-util-over"/);
  const pat = html.match(/<pattern id="st-util-hatch-over"[^>]*>(.*?)<\/pattern>/);
  assert.ok(pat, "the hatch of over capacity");
  assert.match(pat![0], /width="0.3125" height="0.3125" patternTransform="rotate\(45\)"/);
  assert.ok(pat![1].includes(`fill="${UTIL_OVER_HATCH.fill}"`) && pat![1].includes(`fill="${UTIL_OVER_HATCH.line}"`));
  assert.ok(!html.includes(`fill="${OVER}"`), "no flat colour on the plan");
  // carrying walls coloured (the facade's side too); a side that does not carry has no colour
  assert.ok(html.includes(`stroke="${utilColour(0.41)}"`));
  assert.ok(html.includes(`stroke="${OVER_WALL}"`), "a wall over capacity in clay-dark");
  assert.equal(OVER_WALL, "var(--st-clay-dark)");
  assert.equal((html.match(/class="st-util-wall"/g) ?? []).length, 2);
});

test("storeys are the floors sorted by number, placed at their index in the stack", () => {
  assert.deepEqual([...storeyIndex([0, 1, 2])], [[0, 0], [1, 1], [2, 2]]);
  assert.deepEqual([...storeyIndex([2, 0, 1])], [[0, 1], [1, 2], [2, 0]]);
});

const view = (subdivision: string | null): LayerView =>
  ({
    model: { layouts: [{ floor: 0 }, { floor: 1 }], offset: 30, apartments: [], shown: {}, box: null },
    subdivision,
    selection: [],
    tool: "select",
    size: { w: 1000, h: 700 },
    worldOf: () => null,
    toScreen: () => ({ x: 0, y: 0 }),
    u: U,
  }) as unknown as LayerView;

test("the layers draw nothing when the run is not current, of another subdivision, or the switch is off", () => {
  const was = structureNow();
  try {
    setStructure({ subdivision: "S1", read: READ, util: true, light: true });
    assert.ok(structureLayer.render!(view("S1"))?.svg, "current and switched on: drawn");
    assert.equal(lightSegments(structureNow(), "S1", [0, 1]).get(0)?.length, 1);
    assert.equal(lightSegments(structureNow(), "S1", [0, 1]).get(1)?.length, 1);
    assert.equal(structureLayer.render!(view("S2")), null, "a run of another subdivision");
    assert.equal(lightSegments(structureNow(), "S2", [0, 1]).size, 0);
    setStructure({ read: { ...READ, current: false } });
    assert.equal(structureLayer.render!(view("S1")), null, "out of date: no colours");
    assert.equal(lightSegments(structureNow(), "S1", [0, 1]).size, 0, "out of date: no hollow walls");
    setStructure({ read: { run: null, current: false, result: null } });
    assert.equal(structureLayer.render!(view("S1")), null, "no run");
    setStructure({ read: READ, util: false, light: false });
    assert.equal(structureLayer.render!(view("S1")), null, "utilisation switched off");
    assert.equal(lightSegments(structureNow(), "S1", [0, 1]).size, 0, "walls switch off");
  } finally {
    setStructure(was as StructureView);
  }
});

test("the walls that do not carry go only to apartments that show the design the run was made with", () => {
  const segs = lightSegments({ subdivision: "S1", read: READ, light: true, util: false }, "S1", [0, 1]).get(0)!;
  const ring = [[[-1, -1], [3, -1], [3, 1], [-1, 1]]] as [number, number][][];
  assert.equal(onRunDesigns(segs, [{ apt: "F1-01", rings: ring, design: "J3/F1-01/A" }], READ.inputs!.designs!).length, 1);
  assert.equal(onRunDesigns(segs, [{ apt: "F1-01", rings: ring, design: "J9/F1-01/B" }], READ.inputs!.designs!).length, 0, "a previewed design keeps its walls");
  assert.equal(onRunDesigns(segs, [{ apt: "F1-01", rings: ring, design: null }], READ.inputs!.designs!).length, 0);
});

test("the part is registered as the other canvas layers are: tool part:structure, in Select, no key, after the studio's own", () => {
  assert.ok(PAGE_PARTS.some((p) => p.name === "structure"));
  const l = CANVAS_LAYERS.find((x) => x.tool === "part:structure");
  assert.ok(l, "on the canvas");
  assert.equal(l!.inSelect, true);
  assert.equal(l!.key, "");
  assert.equal(partLayers(PAGE_PARTS).length, 1);
});

// ── the polish after the first real run (H226) ──

const viewAt = (subdivision: string, detail: 0 | 1 | 2, at: { x: number; y: number } | null = null): LayerView =>
  ({ ...view(subdivision), detail, worldOf: () => at, toScreen: (p: { x: number; y: number }) => ({ x: p.x * 10, y: p.y * 10 }) }) as unknown as LayerView;
const press = { clientX: 0, clientY: 0, button: 0, shiftKey: false, preventDefault: () => undefined };

test("the legend while utilisation is on: a bar from little used to nearly full (0, 50, 100 %), ui's hatch swatch over the limit, the hatch next to a support", () => {
  const was = structureNow();
  try {
    setStructure({ subdivision: "S1", read: READ, util: true, light: false });
    const d = structureLayer.render!(viewAt("S1", 1))!;
    const html = renderToStaticMarkup(createElement("div", null, d.html));
    for (const w of [LEGEND.low, LEGEND.high, LEGEND.over, LEGEND.excluded, "0", "50", "100 %".replace(" ", " ")]) assert.ok(html.includes(w), w);
    assert.ok(html.includes("repeating-linear-gradient(45deg") && html.includes("var(--st-clay-dark) 3px 4.5px"), `the swatch over the limit: ${UTIL_OVER_SWATCH}`);
    assert.match(html, /class="st-util-legend"/);
    setStructure({ util: false });
    assert.equal(structureLayer.render!(viewAt("S1", 1)), null, "no legend with the switch off");
  } finally {
    setStructure(was as StructureView);
  }
});

test("at the outline level the interior walls of the run are thin lines (carrying solid in ink, the others dashed grey); not at the rooms' level, not with the switch off", () => {
  const was = structureNow();
  try {
    setStructure({ subdivision: "S1", read: READ, util: false, light: true });
    const svg = renderToStaticMarkup(createElement("svg", null, structureLayer.render!(viewAt("S1", 0))!.svg));
    assert.match(svg, new RegExp(`class="st-wall-carries"`));
    assert.match(svg, /<path d="M 0 0 L 0.625 0" stroke="#1A1917"[^>]*class="st-wall-carries"/, "the carrying interior side, solid in ink");
    assert.match(svg, /<path d="M 0.625 0 L 1.25 0 M 2.5 31.25 L 2.5 31.875" stroke="#8A867E"[^>]*stroke-dasharray="[^"]+"[^>]*class="st-wall-not"/, "the others dashed grey, the second storey 30 m on");
    assert.doesNotMatch(svg, /M 0 0 L 0 0.625/, "no outline side");
    assert.equal(structureLayer.render!(viewAt("S1", 1)), null, "the rooms' level draws its own walls");
    setStructure({ light: false });
    assert.equal(structureLayer.render!(viewAt("S1", 0)), null, "nothing changes with the switch off");
  } finally {
    setStructure(was as StructureView);
  }
});

test("a click on an interior wall while the Structure step is open notes it at the wall; the click is never kept", () => {
  const was = structureNow();
  try {
    setStructure({ subdivision: "S1", read: READ, util: false, light: true, active: false, note: null });
    assert.equal(structureLayer.onPointerDown!(press, viewAt("S1", 1, { x: 0.3, y: 0.02 })), false);
    assert.equal(structureNow().note ?? null, null, "the step is not open: nothing noted");
    setStructure({ active: true });
    assert.equal(structureLayer.onPointerDown!(press, viewAt("S1", 1, { x: 0.3, y: 0.02 })), false, "the canvas still selects");
    assert.deepEqual(structureNow().note, { at: [0.3125, 0], words: "carries, used 41 %" });
    const html = renderToStaticMarkup(createElement("div", null, structureLayer.render!(viewAt("S1", 1))!.html));
    assert.match(html, /class="st-wall-note" style="left:70px;top:34px">carries, used 41 %</, "kept inside the canvas (the wall lies at its corner here)");
    structureLayer.onPointerDown!(press, viewAt("S1", 1, { x: 0.9, y: -0.03 }));
    assert.equal(structureNow().note!.words, "does not carry");
    structureLayer.onPointerDown!(press, viewAt("S1", 1, { x: 2.5, y: 31.5 }));
    assert.equal(structureNow().note!.words, "does not carry", "a wall of the second storey, 30 m on in the stack");
    structureLayer.onPointerDown!(press, viewAt("S1", 1, { x: 0.02, y: 0.3 }));
    assert.equal(structureNow().note ?? null, null, "an outline side or empty space clears the note");
    assert.deepEqual(wallAt(READ, [0, 1], 30, { x: 9, y: 9 }, 0.2), null);
  } finally {
    setStructure(was as StructureView);
  }
});

test("H278: the interior sides of a unit the engine moved onto its grid are drawn back where its interior is; the others stay", async () => {
  const { alignToInteriors } = await import("../src/parts/structureLayer");
  const sq = (x0: number, y0: number, x1: number, y1: number) => [[{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]];
  // unit u1 drawn from y 0.25 to 5.25 (a quarter metre off the 0.625 grid), u2 on the grid beside it
  const layouts = [{ floor: 3, units: [{ id: "u1", rings: sq(0, 0.25, 5, 5.25) }, { id: "u2", rings: sq(5, 0, 10, 5) }] }];
  const read: StructureRead = {
    run: "R1", current: true, inputs: null,
    result: {
      format: "x",
      units: [{ unit: "u1", storey: 0, apartment: "F1-01", chosen: "c", moved: [0, -0.25] }, { unit: "u2", storey: 0, chosen: "d" }],
      storeys: [{ storey: 0, slab: [], walls: [
        { a: [2.5, 2.5], b: [2.5, 3.125], kind: "interior", load_bearing: true, util: 0.4 },
        { a: [7.5, 2.5], b: [7.5, 3.125], kind: "interior", load_bearing: false, util: null },
        { a: [0, 0], b: [0.625, 0], kind: "outline", load_bearing: true, util: 0.2 },
      ] }],
    },
  };
  const out = alignToInteriors(read, layouts);
  const w = out.result!.storeys![0].walls;
  assert.deepEqual([w[0].a, w[0].b], [[2.5, 2.75], [2.5, 3.375]], "u1's interior side moved back by its 0.25 m");
  assert.deepEqual([w[1].a, w[1].b], [[7.5, 2.5], [7.5, 3.125]], "u2 was not moved");
  assert.deepEqual([w[2].a, w[2].b], [[0, 0], [0.625, 0]], "outline sides stay on the building's grid");
  assert.equal(read.result!.storeys![0].walls[0].a[1], 2.5, "the run itself is not changed");
  assert.equal(alignToInteriors(read, layouts), out, "the same run and floors give the same answer");
  const none: StructureRead = { ...read, result: { ...read.result!, units: [{ unit: "u2", storey: 0, chosen: "d" }] } };
  assert.equal(alignToInteriors(none, layouts), none, "nothing moved: the run as it is");
});
