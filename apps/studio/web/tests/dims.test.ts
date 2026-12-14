// The dimensions and the support points at the room level (H139, H143; AP51, AP53, AP56; src/studio/dims.ts,
// src/studio/coreLabel.ts, src/studio/supportLook.ts, src/ui/CanvasMarks.tsx), on floor 1 of the architect's project
// (fixtures/walls/floor1.json, the floor of the H136 boards) and on small hand-made plans: the number format (a half
// centimetre raised); at the outline level only the building's overall length and depth (AP56: the chains along the
// facades are gone), moved in or left out where the stack leaves no room; a selected apartment with no, one and two
// sides on the facade: a chain outside it only on a facade side (between the building and its overall), else inside it,
// never across another unit or core, a number in a label's way (its own tag too) moved along its line or to its other
// side, every number in the dimensions' style without a unit, no two lines on top
// of each other; her own sizes switched off on the design
// canvas; a selected apartment's chains to the axes and a selected room's clear width and depth equal to
// `plan2.clearRoom` (identity and mirrored frames, an open kitchen, an L-shaped room), with the building's overall
// outside them; a selected wall's dimensions on floor 1 (a vertical wall, a horizontal one, a facade wall on its inner
// side only) and after an edge move; a dimension kept clear of what stands at the wall's middle; the support points of
// option A per state (cut out of the solid with black around them, or in the ink off the walls).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { Placed, XY } from "../src/design/model";
import { floorWalls, ringSegs, supportStates } from "../src/studio/canvasDraw";
import { runsInside as runsInsideOf } from "../src/studio/dims";
import { DIM_BAND_PX, DIM_PX, aptChains, buildingDims, chainLength, chainOf, crossesInside, dimAlong, dimBand, dimText, numberBoxes, placeNumbers, roomChains, roomClear, shiftDim, wallDimLine, wallDims } from "../src/studio/dims";
import type { Box4, DimLine } from "../src/studio/dims";
import { aptLabelBox, coreLabelBox } from "../src/studio/coreLabel";
import { aptLabelAt } from "../src/studio/aptLabel";
import { inRings } from "../src/studio/canvasDraw";
import type { Shape } from "../src/building/her";
import { SP_A_PX, clearance, markScale, supportMarks } from "../src/studio/supportLook";
import { floorShapes } from "../src/studio/walls";
import type { FloorInput, WallsLook } from "../src/studio/walls";
import { DOOR_DRAWN_M } from "../src/studio/look";
import { editDrawing } from "../src/studio/editDraw";
import { clearRoom, lift, read } from "../src/studio/plan2";
import type { Plan2 } from "../src/studio/plan2";
import { apply } from "../src/studio/editor/ops";
import { segmentsOfState } from "../src/studio/editor/move";
import { refOf } from "../src/studio/editor/segments";
import { DimsSvg, SupportsSvg } from "../src/ui/CanvasMarks";
import { brief, ctxOf, mk, st } from "./editor/helpers";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = JSON.parse(readFileSync(path.join(here, "fixtures", "walls", "floor1.json"), "utf8")) as {
  contour: XY[][];
  units: { apt: string; rings: XY[][]; entrance: { a: XY; b: XY } | null }[];
  plans: Record<string, Placed>;
};
const L15: WallsLook = { panel: 0.15, insulation: 0.12, cladding: 0.05 };
const OUTER = 0.075 + 0.12 + 0.05;
const near = (a: number, b: number, e = 1e-9) => Math.abs(a - b) < e;
/** The boards' scale at the outline level (21 px per metre) and at the room level (34 px per metre). */
const u21 = (px: number) => px / 21;
const u34 = (px: number) => px / 34;
/** The cores of floor 1 (scratch/H136/data.json `cores`). */
const CORES: XY[][] = [
  [[-6.875, 3.75], [-6.875, -2.5], [-10.625, -2.5], [-11.875, -2.5], [-11.875, 3.75], [-6.875, 3.75]],
  [[10, 3.75], [10, -2.5], [8.125, -2.5], [5, -2.5], [5, 3.75], [10, 3.75]],
];
const floor1 = (): FloorInput => ({ contours: fx.contour, units: fx.units.map((x) => ({ apt: x.apt, rings: x.rings, plan: fx.plans[x.apt] ?? null, entrance: x.entrance })) });

// ------------------------------------------------------------------------------------------------- the numbers --

test("numbers: metres with two decimals, a half centimetre as a raised third digit", () => {
  assert.equal(dimText(9.375), "9.37⁵");
  assert.equal(dimText(6.875), "6.87⁵");
  assert.equal(dimText(40.0), "40.00");
  assert.equal(dimText(2.35), "2.35");
  assert.equal(dimText(2.975), "2.97⁵");
  assert.equal(dimText(1.725), "1.72⁵");
  assert.equal(dimText(13.75), "13.75");
  assert.equal(dimText(0.625), "0.62⁵");
  assert.equal(dimText(5), "5.00");
  assert.equal(dimText(3.6000000000000005), "3.60");
  assert.equal(dimText(4.2249999999), "4.22⁵");
  assert.equal(dimText(1.2345678), "1.23");
  assert.equal(dimText(0), "0.00");
  assert.equal(dimText(-2.5), "-2.50");
});

// --------------------------------------------------------------------------------- the building's overall (AP56) --

/** Her cores of floor 1 as her canvas has them (rectangles: her core plan, the label in the lobby). */
const coreShape = (id: string, name: string, x0: number, x1: number): Shape => ({ id, kind: "core", name, points: [{ x: x0, y: -2.5 }, { x: x1, y: -2.5 }, { x: x1, y: 3.75 }, { x: x0, y: 3.75 }] });
const CORE_SHAPES: Shape[] = [coreShape("c1", "Core 1", -11.875, -6.875), coreShape("c2", "Core 2", 5, 10)];
const CONTOUR_SHAPES: Shape[] = [{ id: "o", kind: "contour", name: "Outline", points: fx.contour[0].map(([x, y]) => ({ x, y })) }];
const labelBoxes = (u: (px: number) => number): Box4[] => CORE_SHAPES.map((c) => coreLabelBox(c, CONTOUR_SHAPES, u)).filter((b): b is Box4 => b !== null);
const overlap = (a: [number, number, number, number], b: [number, number, number, number]) => Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > 1e-9 && Math.min(a[3], b[3]) - Math.max(a[2], b[2]) > 1e-9;
/** Every <text> of the drawn dimensions: its class and its words. */
const textsOf = (html: string) => [...html.matchAll(/<text[^>]*class="([^"]*)"[^>]*>([^<]*)<\/text>/g)].map((m) => ({ cls: m[1], text: m[2] }));
const NUMBER = /^\d+\.\d\d⁵?$/;
const boxMeet = (a: Box4, b: Box4) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 1e-9 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 1e-9;
/** A line's own box (overrun and ticks), world [x0, y0, x1, y1]. */
const lineBoxOf = (d: DimLine, u: (px: number) => number): Box4 => {
  const [lo, hi] = [Math.min(...d.stops) - u(DIM_PX.overrun), Math.max(...d.stops) + u(DIM_PX.overrun)];
  const t = u(DIM_PX.tickHalf);
  return d.axis === "x" ? [lo, d.at - t, hi, d.at + t] : [d.at - t, lo, d.at + t, hi];
};
/** The one dimension system: every number drawn in the dimensions' style, two decimals, no unit; no two lines along the
 *  same axis closer than the 20 px between a chain and its overall where they run side by side (no chain on top of or
 *  beside another); no number on another number, on another line or on a label of `avoid`. */
function oneSystem(dims: DimLine[], u: (px: number) => number, what: string, avoid: readonly Box4[] = []) {
  const html = renderToString(createElement("svg", null, createElement(DimsSvg, { dims, u })));
  const texts = textsOf(html);
  assert.equal(texts.length, dims.reduce((t, d) => t + d.labels.length, 0), `${what}: a number per piece`);
  for (const t of texts) {
    assert.equal(t.cls, "dz-dim-num", `${what}: ${t.text} in the dimensions' style`);
    assert.match(t.text, NUMBER, `${what}: ${t.text} two decimals, no unit`);
  }
  assert.ok(!/\bm<|m²/.test(html), `${what}: no unit anywhere`);
  for (let i = 0; i < dims.length; i++)
    for (let j = i + 1; j < dims.length; j++) {
      const [a, b] = [dims[i], dims[j]];
      const along = Math.min(Math.max(...a.stops), Math.max(...b.stops)) - Math.max(Math.min(...a.stops), Math.min(...b.stops));
      if (a.axis === b.axis && along > 1e-9) assert.ok(Math.abs(a.at - b.at) >= u(DIM_PX.overall) - 1e-9, `${what}: ${a.labels} and ${b.labels} closer than 20 px`);
    }
  const nums = dims.flatMap((d, li) => numberBoxes(d, u).map((bx, k) => ({ li, bx, text: d.labels[k] })));
  for (let i = 0; i < nums.length; i++) {
    for (let j = i + 1; j < nums.length; j++) assert.ok(!boxMeet(nums[i].bx, nums[j].bx), `${what}: ${nums[i].text} on ${nums[j].text}`);
    dims.forEach((d, li) => li !== nums[i].li && assert.ok(!boxMeet(nums[i].bx, lineBoxOf(d, u)), `${what}: ${nums[i].text} on the line of ${d.labels}`));
    for (const x of avoid) assert.ok(!boxMeet(nums[i].bx, x), `${what}: ${nums[i].text} on a label`);
  }
}

test("outline level, nothing selected: the building's overall length and depth only, no chain along a facade (AP56)", () => {
  // replaces H139's facade-chain checks (the Facade board's cuts along each facade): AP56 removed those chains; the one
  // dimension per direction left is the building's overall, in the dimensions' style
  const dims = buildingDims(fx.contour, OUTER, u21);
  assert.equal(dims.length, 2, "one per direction");
  const [len, depth] = dims;
  assert.equal(len.axis, "x");
  assert.deepEqual(len.stops, [-20, 20]);
  assert.deepEqual(len.labels, ["40.00"]);
  assert.equal(len.side, 1);
  assert.ok(near(len.at, 3.75 + OUTER + u21(18 + 20)), "below the bottom facade where the facade's overall stood");
  assert.deepEqual(len.ext, [3.75 + OUTER, 3.75 + OUTER]);
  assert.equal(depth.axis, "y");
  assert.deepEqual(depth.stops, [-10, 3.75]);
  assert.deepEqual(depth.labels, ["13.75"]);
  assert.ok(near(depth.at, 20 + OUTER + u21(38)), "right of the right gable");
  assert.deepEqual(depth.ext, [20 + OUTER, 20 + OUTER]);
  // no chain: every line one piece; nothing above the top facade or left of the left gable
  assert.ok(dims.every((d) => d.stops.length === 2));
  assert.ok(dims.every((d) => d.at > (d.axis === "x" ? 3.75 : 20)));
  // none of the Facade board's chain numbers is drawn any more
  const html = renderToString(createElement("svg", null, createElement(DimsSvg, { dims, u: u21 })));
  for (const gone of ["9.37⁵", "8.12⁵", "6.87⁵", "3.75", "10.00"]) assert.ok(!html.includes(`>${gone}<`), `${gone} gone`);
  oneSystem(dims, u21, "nothing selected");
  // an L-shaped outline: the overall between its outermost axes, the extension lines from the outer face where it ends
  const L = buildingDims([[[0, 0], [10, 0], [10, 4], [6, 4], [6, 8], [0, 8]]], OUTER, u21);
  assert.deepEqual(L.map((d) => d.labels[0]), ["10.00", "8.00"]);
  assert.deepEqual(L[0].ext, [8 + OUTER, 4 + OUTER]);
  assert.deepEqual(L[1].ext, [10 + OUTER, 6 + OUTER]);
  assert.ok(near(L[0].at, 8 + OUTER + u21(38)) && near(L[1].at, 10 + OUTER + u21(38)));
  assert.deepEqual(buildingDims([], OUTER, u21), []);
});

test("the building's overall in the stack: the length moves in where the gap to the next floor is small, then goes", () => {
  const roomy = buildingDims(fx.contour, OUTER, u21, [], u21(38 + DIM_BAND_PX));
  assert.ok(near(roomy[0].at, 3.75 + OUTER + u21(38)));
  const tight = buildingDims(fx.contour, OUTER, u21, [], u21(25 + DIM_BAND_PX));
  assert.equal(tight.length, 2);
  assert.ok(near(tight[0].at, 3.75 + OUTER + u21(25)), "moved in to fit");
  const none = buildingDims(fx.contour, OUTER, u21, [], u21(17 + DIM_BAND_PX));
  assert.equal(none.length, 1, "the length left out, the depth stays");
  assert.equal(none[0].axis, "y");
  // a floor further down the stack: everything shifted by its offset
  const d = buildingDims(fx.contour, OUTER, u21)[0];
  const s = shiftDim(d, 18.75);
  assert.ok(near(s.at, d.at + 18.75));
  assert.deepEqual(s.stops, d.stops);
});

/** The labels of floor 1 at a scale: the cores' labels and each apartment's tag (its id, a type, an area). */
const floorLabels = (u: (px: number) => number): Box4[] => [
  ...labelBoxes(u),
  ...fx.units.flatMap((x) => {
    const xs = x.rings[0].map((p) => p[0]);
    const ys = x.rings[0].map((p) => p[1]);
    const l = aptLabelAt(x.apt, "3r", { text: "75.3 m²", warn: false }, x.rings, [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2], u);
    return l ? [aptLabelBox(x.apt, l, u)] : [];
  }),
];
/** Is the point strictly inside a ring (not within 0.1 mm of its edges)? */
const strictlyIn = (p: XY, rings: XY[][]) => inRings(p, rings) && ringSegs(rings).every((e) => Math.hypot(...([0, 1].map((i) => p[i] - (e.a[i] + Math.max(0, Math.min(1, ((p[0] - e.a[0]) * (e.b[0] - e.a[0]) + (p[1] - e.a[1]) * (e.b[1] - e.a[1])) / (Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]) ** 2 || 1))) * (e.b[i] - e.a[i]))) as [number, number])) > 1e-4);
/** A chain never crosses another unit or core: no point of its line or its extension lines strictly inside another
 *  apartment's outline or a core. */
function crossesNothing(apt: string, dims: DimLine[]) {
  const others = [...fx.units.filter((x) => x.apt !== apt).map((x) => ({ id: x.apt, rings: x.rings })), ...CORES.map((r, i) => ({ id: `core ${i + 1}`, rings: [r] }))];
  for (const d of dims) {
    const P = (along: number, across: number): XY => (d.axis === "x" ? [along, across] : [across, along]);
    const segs: [XY, XY][] = [[P(d.stops[0], d.at), P(d.stops[d.stops.length - 1], d.at)], ...d.stops.flatMap((v, i) => (d.ext[i] === null ? [] : [[P(v, d.ext[i]!), P(v, d.at)] as [XY, XY]]))];
    for (const [a, b] of segs)
      for (let t = 0.01; t < 1; t += 0.01) {
        const q: XY = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        for (const o of others) assert.ok(!strictlyIn(q, o.rings), `${apt} ${d.labels}: crosses ${o.id} at ${q}`);
      }
  }
}

test("a selected apartment (no, one and two facade sides): a chain outside only on a facade side, nested inside the building's overall, else inside the apartment, never across another unit or core; numbers out of the labels' way, one style", () => {
  // replaces the H143 check of a9db9380 and ff85fb31 (the right chain of F1-04 outside the apartment, over F1-05 and
  // Core 2): the orchestrator's review of the renders, "a chain never crosses another unit or core"
  const contour = ringSegs(fx.contour);
  const rings = (apt: string) => fx.units.find((x) => x.apt === apt)!.rings;
  const boxes = labelBoxes(u21);
  assert.equal(boxes.length, 2);
  // Core 2's label in its lobby, as her canvas puts it (the lobby 2.24 m deep behind the entry at y = -2.5)
  const c2 = boxes[1];
  assert.ok(near((c2[0] + c2[2]) / 2, 7.5, 1e-9));
  assert.ok(c2[1] > -2.5 && c2[3] < 0, `Core 2's label in its lobby: ${c2}`);
  const all = (apt: string, u: (px: number) => number = u21) => {
    const raw = aptChains(rings(apt), contour, OUTER, u);
    const overall = buildingDims(fx.contour, OUTER, u, raw);
    const placed = placeNumbers([...raw, ...overall], u, floorLabels(u));
    return { raw, sel: placed.slice(0, raw.length), overall: placed.slice(raw.length), dims: placed };
  };

  // F1-04, one facade side: the bottom on the north facade, outside between the building and its overall; the right
  // faces F1-05 and Core 2: inside the apartment, 18 px in from its innermost right edge (x = 3.125), the numbers on the
  // inner side; its overall 13.75 left out (the building's depth, drawn already)
  {
    const { sel, overall, dims } = all("F1-04");
    const [bottom, right] = sel;
    assert.equal(sel.length, 2);
    assert.deepEqual(bottom.labels, ["6.87⁵"]);
    assert.equal(bottom.side, 1);
    assert.ok(near(bottom.at, 3.75 + OUTER + u21(18)));
    assert.deepEqual(bottom.ext, [3.75 + OUTER, 3.75 + OUTER]);
    assert.equal(dims.filter((d) => d.axis === "x" && d.at > 3.75).length, 2, "below the building: the apartment's and the building's");
    assert.ok(near(overall[0].at, 3.75 + OUTER + u21(38)));
    assert.deepEqual(overall[0].labels, ["40.00"]);
    assert.deepEqual(right.labels, ["7.50", "6.25"]);
    assert.equal(right.axis, "y");
    assert.equal(right.side, -1);
    assert.ok(near(right.at, 3.125 - u21(18)), "inside, 18 px in from the edge");
    assert.deepEqual(right.stops, [-10, -2.5, 3.75]);
    assert.deepEqual(right.ext, [3.125, 3.125, 5], "each extension line from the corner nearest the line");
    assert.ok(!dims.some((d) => d.axis === "y" && d.labels[0] === "13.75" && d.at < 20), "no overall 13.75 inside");
    assert.ok(near(overall[1].at, 20 + OUTER + u21(38)));
    crossesNothing("F1-04", sel);
    oneSystem(dims, u21, "F1-04", floorLabels(u21));
  }

  // F1-07, two facade sides (the bottom on the north facade, the right on the east gable): both outside, one piece
  // each; the building's depth left out right of the gable (the apartment's 13.75 is the whole depth)
  {
    const { sel, overall, dims } = all("F1-07");
    assert.deepEqual(sel.map((d) => [d.axis, d.side, d.labels]), [["x", 1, ["10.00"]], ["y", 1, ["13.75"]]]);
    assert.ok(near(sel[1].at, 20 + OUTER + u21(18)));
    assert.equal(overall.length, 1);
    assert.ok(overall[0].axis === "x" && near(overall[0].at, 3.75 + OUTER + u21(38)));
    assert.equal(dims.filter((d) => d.labels.includes("13.75")).length, 1, "13.75 once");
    crossesNothing("F1-07", sel);
    oneSystem(dims, u21, "F1-07", floorLabels(u21));
  }

  // F1-01, one facade side with a step: the bottom chain through its corners on the facade only (8.12⁵; the corner at
  // x = -10.625 behind Core 1 would cross the core); the right inside, 7.50 and 6.25, no overall
  {
    const { sel, dims } = all("F1-01");
    assert.deepEqual(sel.map((d) => [d.axis, d.side, d.labels]), [["x", 1, ["8.12⁵"]], ["y", -1, ["7.50", "6.25"]]]);
    assert.ok(near(sel[1].at, -11.875 - u21(18)));
    crossesNothing("F1-01", sel);
    oneSystem(dims, u21, "F1-01", floorLabels(u21));
  }

  // F1-05, no facade side (its bottom on the corridor and Core 2, its right against F1-06): both inside, the building's
  // overall where it stands without a selection
  {
    const { sel, overall, dims } = all("F1-05");
    assert.deepEqual(sel.map((d) => [d.axis, d.side, d.labels]), [["x", -1, ["5.00"]], ["y", -1, ["7.50"]]]);
    assert.ok(near(sel[0].at, -2.5 - u21(18)) && near(sel[1].at, 8.125 - u21(18)));
    assert.ok(near(overall[0].at, 3.75 + OUTER + u21(38)) && near(overall[1].at, 20 + OUTER + u21(38)));
    crossesNothing("F1-05", sel);
    oneSystem(dims, u21, "F1-05", floorLabels(u21));
  }

  // an outside chain of more than one piece (a corner of the outline on the facade): its overall takes the building's
  // place, the building's length moves out 20 px beyond it (nested)
  {
    const box: XY[][] = [[[0, 0], [10, 0], [10, 5], [0, 5]]];
    const apt: XY[][] = [[[0, 0], [6, 0], [6, 5], [3, 5], [0, 5]]];
    const sel = aptChains(apt, ringSegs(box), OUTER, u21);
    const bottom = sel.filter((d) => d.axis === "x");
    assert.deepEqual(bottom.map((d) => [d.side, d.labels]), [[1, ["3.00", "3.00"]], [1, ["6.00"]]]);
    const overall = buildingDims(box, OUTER, u21, sel);
    assert.ok(near(overall[0].at, bottom[1].at + u21(20)));
    oneSystem(placeNumbers([...sel, ...overall], u21), u21, "nested");
  }

  // every apartment of floor 1: one style, no line on another, no number on a label (its own tag included), a number
  // or a line; no chain across another unit or core; each chain adds up: inside, to the apartment's extent along it;
  // outside, to its edges on the facade
  for (const x of fx.units) {
    const { sel, dims } = all(x.apt);
    oneSystem(dims, u21, x.apt, floorLabels(u21));
    crossesNothing(x.apt, sel);
    const xs = x.rings[0].map((p) => p[0]);
    const ys = x.rings[0].map((p) => p[1]);
    for (const d of sel.filter((q) => q.side < 0)) {
      const want = d.axis === "x" ? Math.max(...xs) - Math.min(...xs) : Math.max(...ys) - Math.min(...ys);
      assert.ok(near(chainLength(d), want), `${x.apt} ${d.axis} inside`);
    }
  }
  // zoomed in to the room level: the same, at 34 px per metre
  for (const x of fx.units) {
    const { sel, dims } = all(x.apt, u34);
    oneSystem(dims, u34, `${x.apt} at the room level`, floorLabels(u34));
    crossesNothing(x.apt, sel);
  }
});

test("a number in a label's way: along its line to the nearest free spot, else to the other side, else it stays", () => {
  const d = chainOf("x", 0, [0, 4], [null, null], 1);
  // nothing in the way: in the middle, nothing set
  assert.equal(placeNumbers([d], u21)[0].place, undefined);
  // a label over the middle below the line: the nearest free spot along it, on the same side
  const mid: Box4 = [1.6, 0.05, 2.3, 1];
  const along = placeNumbers([d], u21, [mid])[0].place![0];
  assert.equal(along.side, 1);
  const w = u21((4 * DIM_PX.text * 0.62 + 4) / 2);   // the numbers' size (11 px since R45, H302)
  // (the right of the label, 0.97 m from the middle, is nearer than its left, 1.08 m)
  assert.ok(near(along.along, 2.3 + w + u21(1), 1e-9), `right of the label: ${along.along}`);
  // a label over the whole piece below the line: the other side, in the middle
  const flip = placeNumbers([d], u21, [[-1, 0.05, 5, 1]])[0].place![0];
  assert.deepEqual(flip, { along: 2, side: -1 });
  // labels on both sides all along: it stays in the middle on its side
  const stay = placeNumbers([d], u21, [[-1, 0.05, 5, 1], [-1, -1, 5, -0.01]])[0];
  assert.deepEqual(stay.place ?? [{ along: 2, side: 1 }], [{ along: 2, side: 1 }]);
  // a vertical line: the same along y; and shifted down the stack with its line
  const v = chainOf("y", 0, [0, 4], [null, null], 1);
  const pv = placeNumbers([v], u21, [[0.05, 1.6, 1, 2.3]])[0];
  assert.ok(near(pv.place![0].along, 2.3 + w + u21(1), 1e-9) && pv.place![0].side === 1);
  assert.ok(near(shiftDim(pv, 18.75).place![0].along, pv.place![0].along + 18.75));
});

test("the design canvas draws one dimension system: her sizes switched off, ours only (H143, AP56)", () => {
  const css = readFileSync(path.join(here, "..", "src", "styles", "studio.css"), "utf8");
  assert.match(css, /\.sn-own-dims \.building-dims, \.sn-own-dims \.edge-labels \{ display: none; \}/);
  const canvas = readFileSync(path.join(here, "..", "src", "ui", "DesignCanvas.tsx"), "utf8");
  assert.match(canvas, /className=\{`sd-viewer viewer-surface sn-canvas sn-own-dims /, "the design canvas carries the class");
  assert.ok(!/facadeChains|facadeEdges/.test(canvas), "no facade chain on the canvas");
  // her sizes are the ones the architect saw (apartment-mix-app Canvas.tsx): the classes the rule switches off
  const hers = readFileSync(path.join(here, "..", "..", "..", "..", "engines", "apartment-mix", "apartment-mix-app", "src", "Canvas.tsx"), "utf8");
  assert.match(hers, /<g className="building-dims"/);
  assert.equal((hers.match(/<g className="edge-labels"/g) ?? []).length, 2, "BoxDims (the cores) and EdgeLabels");
  // the building stage keeps hers while the outline is drawn there by hand (its live lengths); once the floor plan is
  // in use (read only) it carries ours instead: the roof's top and left, the outline's bottom and right, the edge
  // lengths only while an edge is dragged in the Outline layer (IN93, H328 package D; was: hers always)
  const stage = readFileSync(path.join(here, "..", "src", "ui", "BuildingCanvas.tsx"), "utf8");
  assert.match(stage, /sn-plan-dims st-zc\$\{readOnly \? " sn-own-dims" : ""\}/, "ours only on the read-only stage");
  // the editor's length of a selected wall in the dimensions' numbers (no unit)
  for (const f of ["EditorLayer.tsx", "FloorLevel.tsx"]) {
    const src = readFileSync(path.join(here, "..", "src", "ui", "editor", f), "utf8");
    const spans = [...src.matchAll(/<span className="ex-len[^>]*>\{([^}]*)\}<\/span>/g)].map((m) => m[1]);
    assert.ok(spans.length > 0, f);
    assert.ok(spans.every((s) => s.startsWith("dimText(")), `${f}: ${spans}`);
  }
});

// ------------------------------------------------------------------------------------------ a selected apartment --

test("a selected apartment: F1-04's corners seen from each side; the context box pushes an outside bottom chain down", () => {
  // H139's check of the chains' places is replaced by the inside/outside rule (the test above); kept: the corners seen
  // from a side, the push of the context box
  const ring = fx.units.find((x) => x.apt === "F1-04")!.rings;
  const contour = ringSegs(fx.contour);
  // seen from below: the corners on x = -1.875 and x = 5 (x = 3.125 lies behind the apartment's inside)
  assert.equal(crossesInside([3.125, -2.5], [3.125, 100], ring), true);
  assert.equal(crossesInside([5, -2.5], [5, 100], ring), false);
  const dims = aptChains(ring, contour, OUTER, u21);
  const pushed = aptChains(ring, contour, OUTER, u21, 46);
  assert.ok(near(pushed[0].at, dims[0].at + u21(46)), "outside: below the context box");
  assert.ok(near(pushed[1].at, dims[1].at), "inside: unmoved");
  // an inside bottom chain is not pushed (F1-05)
  const f5 = fx.units.find((x) => x.apt === "F1-05")!.rings;
  assert.ok(near(aptChains(f5, contour, OUTER, u21, 46)[0].at, aptChains(f5, contour, OUTER, u21)[0].at));
});

// ------------------------------------------------------------------------------------------- a selected room --

/** The open kitchen beside the living room (an open side of 3 cells), an L-shaped bedroom, a bath and a hall. */
const ROOMS = mk(
  ["llllkkkk", "llllkkkk", "llllkkkk", "bbbbtttt", "bbbbtttt", "bbhhhhhh"],
  [
    { room: "b", from: "h", at: [2, 0.5] },
    { room: "t", from: "h", at: [5.5, 1] },
    { room: "l", from: "b", at: [1.5, 3] },
  ],
  { l: "Living room", k: "Open kitchen", b: "Bedroom", t: "Bathroom", h: "Corridor" },
);

test("a selected room: its clear width and depth equal plan2.clearRoom, in any frame", () => {
  for (const frame of [{ sx: 1, sy: 1, ox: 0, oy: 0 }, { sx: -1, sy: -1, ox: 3.125, oy: -1.25 }, { sx: 1, sy: -1, ox: -10, oy: 2.5 }]) {
    const b = { ...brief(ROOMS, { frame }), panel_m: 0.15 };
    const d = editDrawing(b, ROOMS)!;
    const m = read(lift(ROOMS as unknown as Plan2));
    for (const ch of ["l", "k", "b", "t", "h"]) {
      const want = clearRoom(m, ch, 0.15).bbox!;
      const got = roomClear(d, ch, 0.15)!;
      // the plan's box through the frame (a frame mirrors, never turns)
      const xs = [want[0], want[2]].map((x) => frame.sx * (x * 0.625 + frame.ox));
      const ys = [want[1], want[3]].map((y) => frame.sy * (y * 0.625 + frame.oy));
      const exp = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      exp.forEach((v, i) => assert.ok(near(got[i], v, 1e-6), `${JSON.stringify(frame)} ${ch} ${i}: ${got[i]} vs ${v}`));
    }
  }
  // the open kitchen keeps its open side to the living room: its clear width 4 cells less half a panel (the outline)
  const d = editDrawing({ ...brief(ROOMS), panel_m: 0.15 }, ROOMS)!;
  const k = roomClear(d, "k", 0.15)!;
  assert.ok(near(k[2] - k[0], 2.5 - 0.075));
  const l = roomClear(d, "l", 0.15)!;
  assert.ok(near(l[2] - l[0], 2.5 - 0.075));
  // the dimensions: the clear width along the bottom, the clear depth along the right; no facade here, so both inside
  // the room, 16 px in from its clear faces, the numbers on the inner side (H143: inside where it faces another room)
  const dims = roomChains(d, "l", 0.15, [], OUTER, u34);
  assert.equal(dims.length, 2);
  assert.deepEqual(dims.map((x) => x.labels[0]), [dimText(l[2] - l[0]), dimText(l[3] - l[1])]);
  assert.deepEqual(dims.map((x) => x.labels[0]), ["2.42⁵", "1.72⁵"]);
  assert.ok(near(dims[0].at, l[3] - u34(16)), "16 px in from the clear face");
  assert.ok(near(dims[1].at, l[2] - u34(16)));
  assert.deepEqual(dims.map((x) => x.side), [-1, -1]);
  assert.deepEqual(dims[0].ext, [l[3], l[3]]);
  // every room of the plan: both lines inside the room
  for (const ch of ["l", "k", "b", "t", "h"]) {
    const r = d.rooms.find((q) => q.key === ch)!;
    for (const x of roomChains(d, ch, 0.15, [], OUTER, u34)) {
      const P = (along: number): XY => (x.axis === "x" ? [along, x.at] : [x.at, along]);
      assert.ok(inRings(P((x.stops[0] + x.stops[1]) / 2), r.rings), `${ch} ${x.axis} inside the room`);
    }
  }
});

test("a selected room on floor 1: F1-04's bedroom, its clear sizes outside beyond the facade, inside toward the next room", () => {
  const d = fx.plans["F1-04"];
  const c = roomClear(d, "a", 0.15)!;
  assert.deepEqual(c.map((v) => Math.round(v * 1e6) / 1e6), [-1.8, -0.55, 1.8, 3.675]);
  const dims = roomChains(d, "a", 0.15, ringSegs(fx.contour), OUTER, u34);
  assert.deepEqual(dims.map((x) => x.labels[0]), ["3.60", "4.22⁵"]);
  // the bedroom's bottom is the north facade: the line beyond the facade's outer face; its right faces the children's
  // room: inside the bedroom, 16 px in from the clear face (H143)
  assert.ok(near(dims[0].at, 3.75 + OUTER + u34(16)));
  assert.equal(dims[0].side, 1);
  assert.ok(near(dims[1].at, 1.875 - 0.075 - u34(16)));
  assert.equal(dims[1].side, -1);
  // the corridor (an L: x = 3.125 above y = -2.5, x = 5 below): its depth inside, in from the innermost right edge
  const cor = roomChains(d, "d", 0.15, ringSegs(fx.contour), OUTER, u34);
  assert.ok(near(cor[1].at, 3.125 - 0.075 - u34(16)) && cor[1].side === -1);
  // every room of F1-04: a line on the facade outside, else inside its own room
  for (const r of d.rooms)
    for (const x of roomChains(d, r.key, 0.15, ringSegs(fx.contour), OUTER, u34)) {
      if (x.side > 0) continue;
      const P = (along: number): XY => (x.axis === "x" ? [along, x.at] : [x.at, along]);
      assert.ok(runsInsideOf(P(x.stops[0]), P(x.stops[1]), r.rings), `${r.key} ${x.axis} inside`);
    }
  // the building's overall stays outside the room's dimension (16 px off the facade's outer face, the overall at 38 px),
  // every number in the one style
  const overall = buildingDims(fx.contour, OUTER, u34, dims);
  assert.ok(near(overall[0].at, 3.75 + OUTER + u34(38)));
  assert.ok(!overlap(dimBand(dims[0], u34), dimBand(overall[0], u34)));
  oneSystem(placeNumbers([...dims, ...overall], u34), u34, "F1-04's bedroom");
  // in the second floor of a stack
  const up = roomChains(d, "a", 0.15, ringSegs(fx.contour), OUTER, u34, 18.75);
  assert.ok(near(up[0].at, dims[0].at + 18.75));
  assert.deepEqual(up[1].stops, dims[1].stops.map((v) => v + 18.75));
});

// ------------------------------------------------------------------------------------------- a selected wall --

test("a selected wall on floor 1: a vertical wall, a horizontal wall and a facade wall on its inner side", () => {
  const d = fx.plans["F1-04"];
  // the wall between the bedroom and the children's room, x = 1.875
  const v = wallDims(d, { axis: "v", line: 1.875, lo: -0.625, hi: 3.75 }, 0.15);
  assert.deepEqual(v.map((w) => [w.side, w.text]), [[-1, "3.60"], [1, "2.97⁵"]]);
  assert.ok(v.every((w) => near(w.along, (-0.625 + 3.75) / 2)), "through the middle of the wall");
  assert.ok(near(v[0].from, 1.8) && near(v[0].to, -1.8) && near(v[1].from, 1.95) && near(v[1].to, 4.925));
  // the wall between the children's room and the hall, y = -0.625 from x = 1.875 to 5: above it the hall's notch (only
  // the part from x = 3.125 faces it), below it the north facade
  const h = wallDims(d, { axis: "h", line: -0.625, lo: 1.875, hi: 5 }, 0.15);
  assert.deepEqual(h.map((w) => [w.side, w.text]), [[-1, "1.72⁵"], [1, "4.22⁵"]]);
  assert.ok(near(h[0].along, (3.125 + 5) / 2), "through the middle of the part facing the neighbour");
  assert.deepEqual(h[0].facing, [3.125, 5]);
  assert.ok(near(h[1].along, (1.875 + 5) / 2));
  // the north facade behind the bedroom: only its inner side
  const f = wallDims(d, { axis: "h", line: 3.75, lo: -1.875, hi: 1.875 }, 0.15);
  assert.deepEqual(f.map((w) => [w.side, w.text]), [[-1, "4.22⁵"]]);
  // the west wall of F1-04 (its outline, a party wall): inner side only, to the bedroom's other wall
  const w = wallDims(d, { axis: "v", line: -1.875, lo: -0.625, hi: 3.75 }, 0.15);
  assert.deepEqual(w.map((x) => [x.side, x.text]), [[1, "3.60"]]);
  // as drawn: a horizontal line for a vertical wall, the numbers above it
  const line = wallDimLine("v", v[1]);
  assert.equal(line.axis, "x");
  assert.deepEqual(line.stops, [1.95, 4.925]);
  assert.equal(line.side, -1);
  assert.equal(wallDimLine("h", h[0]).axis, "y");
});

test("a selected wall's numbers follow an edge move", () => {
  const plan = mk(["aaaabbbb", "aaaabbbb", "aaaabbbb", "aaaabbbb", "aaaabbbb", "aaaabbbb"], [{ room: "a", from: "b", at: [4, 2.5] }], { a: "Bedroom", b: "Studio" });
  const ctx = ctxOf(plan);
  const b = { ...brief(plan), panel_m: 0.15 };
  const seg = segmentsOfState(st(plan)).find((s) => s.axis === "v" && s.line === 4)!;
  const before = wallDims(editDrawing(b, plan)!, { axis: "v", line: 2.5, lo: 0, hi: 3.75 }, 0.15);
  assert.deepEqual(before.map((w) => w.text), ["2.35", "2.35"]);
  const r = apply(st(plan), { op: "move", wall: refOf(seg), k: 1 }, ctx);
  assert.ok(r.changed);
  const after = wallDims(editDrawing(b, r.state.plan)!, { axis: "v", line: 3.125, lo: 0, hi: 3.75 }, 0.15);
  assert.deepEqual(after.map((w) => w.text), ["2.97⁵", "1.72⁵"]);
  const back = apply(r.state, { op: "move", wall: refOf(segmentsOfState(r.state).find((s) => s.axis === "v" && s.line === 5)!), k: -3 }, ctx);
  assert.ok(back.changed);
  assert.deepEqual(wallDims(editDrawing(b, back.state.plan)!, { axis: "v", line: 1.25, lo: 0, hi: 3.75 }, 0.15).map((w) => w.text), ["1.10", "3.60"]);
});

test("a wall's dimension keeps clear of the label and the chips at the wall's middle", () => {
  // nothing in the way: the middle
  assert.equal(dimAlong(100, 0, 200, [], [-14.5, 2]), 100);
  // the length label at the middle (90 to 110): the nearest clear place, above or below it
  assert.equal(dimAlong(100, 0, 200, [[89, 111]], [-14.5, 2]), 86);
  assert.equal(dimAlong(108, 0, 200, [[89, 111]], [-14.5, 2]), 126.5);
  // no clear place within the wall: the middle stays
  assert.equal(dimAlong(100, 92, 108, [[89, 111]], [-14.5, 2]), 100);
});

// ------------------------------------------------------------------------------------ the support points (A) --

/** The building's support points on floor 1 and their states on the H136 boards (gen_report.json `supports`). */
const CARRYING: XY[] = [[-20, -10], [20, -10], [10.625, -10], [20, 3.75], [10, 3.75], [5, 3.75], [-6.875, 3.75], [-11.875, 3.75], [-20, 3.75]];
const IDLE: XY[] = [[-14.375, -10], [-8.75, -10], [-4.375, -10], [0, -10], [6.25, -10], [14.375, -10], [14.375, 3.75], [0.625, 3.75], [-3.125, 3.75], [-15.625, 3.75]];
const POINTS = [...CARRYING, ...IDLE].map(([x, y], i) => ({ id: `S${i}`, x, y }));

test("support points at the room level: the states of the boards, each cut out of the wall with black around it", () => {
  const units = fx.units.map((x) => x.rings);
  const plans = Object.values(fx.plans);
  const states = supportStates(POINTS, floorWalls({ contours: fx.contour, cores: CORES, units, plans }), ringSegs(fx.contour));
  assert.deepEqual(POINTS.filter((p) => states[p.id] === "carrying").map((p) => [p.x, p.y]), CARRYING);
  const { shapes } = floorShapes(floor1(), L15, DOOR_DRAWN_M);
  const marks = supportMarks(POINTS, states, shapes.solid);
  assert.equal(marks.length, POINTS.length);
  for (const m of marks) {
    const p = POINTS.find((q) => q.id === m.id)!;
    assert.equal(m.carrying, states[p.id] === "carrying");
    if (!m.onWall) continue;
    // centred across the facade's band (from the panel's inner face to the cladding): 0.085 m outward of the grid line
    const facade = near(p.y, -10) ? -1 : near(p.y, 3.75) ? 1 : 0;
    const corner = near(Math.abs(p.x), 20);
    if (facade && !corner) {
      assert.ok(near(m.at[0], p.x) && near(m.at[1], p.y + facade * 0.085, 1e-6), `${p.x},${p.y} -> ${m.at}`);
      assert.ok(near(m.clear, 0.16, 1e-6));
    }
    // the mark at the board's size and scale leaves black on both faces: its half size within the solid, a margin left
    const k = markScale(m, u34);
    const half = u34((m.carrying ? SP_A_PX.square / 2 : SP_A_PX.ring + SP_A_PX.ringLine / 2) * k);
    assert.ok(clearance(m.at, shapes.solid) - half >= u34(1.5), `${p.x},${p.y}: clearance ${clearance(m.at, shapes.solid)} half ${half}`);
  }
  // a corner of the facade: in the middle of its corner square
  const corner = marks.find((m) => POINTS.find((q) => q.id === m.id)!.x === -20 && POINTS.find((q) => q.id === m.id)!.y === -10)!;
  assert.deepEqual(corner.at, [-20.085, -10.085]);
  // a point on an interior wall stays on its grid line, its marks smaller to keep the black on both faces; a point in a
  // door's gap stands off the walls
  const extra = supportMarks([{ id: "in", x: 1.875, y: 1.25 }, { id: "gap", x: 1.25, y: -0.625 }], { in: "carrying", gap: "idle" }, shapes.solid);
  assert.deepEqual(extra[0].at, [1.875, 1.25]);
  assert.ok(extra[0].onWall && near(extra[0].clear, 0.075, 1e-9));
  assert.ok(near(markScale(extra[0], u34), (0.15 * 34) / SP_A_PX.full, 1e-9));
  assert.ok(clearance(extra[0].at, shapes.solid) - u34((SP_A_PX.square / 2) * markScale(extra[0], u34)) >= u34(0.8));
  assert.equal(extra[1].onWall, false);
  // the idle point on the loggia's railing stands off the walls: drawn in the ink
  const rail = marks.find((m) => POINTS.find((q) => q.id === m.id)!.x === 0)!;
  assert.equal(rail.onWall, false);
  assert.equal(rail.carrying, false);
  assert.deepEqual(rail.at, [0, -10]);
  // the facade carries most: at the board's scale the band is 0.32 m, about 11 px, the marks at full size
  assert.ok(marks.filter((m) => m.onWall).every((m) => markScale(m, u34) === 1));
  // zoomed out to the threshold of the room level (14 px a cell, 22.4 px per metre) the marks shrink with the band
  const u22 = (px: number) => (px * 0.625) / 14;
  assert.ok(marks.filter((m) => m.onWall).every((m) => markScale(m, u22) <= 1 && clearance(m.at, shapes.solid) - u22(SP_A_PX.square / 2) * markScale(m, u22) > 0));
  // drawn: a light square cut out where a point carries, a light ring where it is idle, the ink off the walls
  const html = renderToString(createElement("svg", null, createElement(SupportsSvg, { marks, u: u34 })));
  const count = (re: RegExp) => (html.match(re) ?? []).length;
  assert.equal(count(/class="dz-spa cut carrying"/g), marks.filter((m) => m.onWall && m.carrying).length);
  assert.equal(count(/class="dz-spa cut idle"/g), marks.filter((m) => m.onWall && !m.carrying).length);
  assert.equal(count(/class="dz-spa ink idle"/g), 1);
  assert.equal(count(/<rect/g), CARRYING.length);
  assert.equal(count(/<circle/g), IDLE.length);
});
