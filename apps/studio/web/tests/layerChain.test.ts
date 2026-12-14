// IN93 (H328, package P): the building placed from parameters in a chain (src/site/chain.ts). Each parameter places its
// own layer again (its hand adjustments go) and then the layers after it, which keep the hand adjustments that still fit;
// a parameter change is one step of the one undo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement, useState } from "react";
import { renderToString } from "react-dom/server";
import type { BuildingInputs } from "../src/building/model";
import { DEFAULT_PROGRAM, DEFAULT_TYPES } from "../src/building/her";
import type { Shape, SupportPoint } from "../src/building/her";
import { afterCoreDeleted, byOf, firstChanged, handCount, layerOf, markShape, markSupport, paramsOf, placeChain, withParams } from "../src/site/chain";
import { overSpacedFor } from "../src/site/cores";
import { setbackProposal } from "../src/site/plan";
import type { P2, SiteRef } from "../src/site/plan";
import { useBuilding } from "../src/ui/useBuilding";
import type { Building } from "../src/ui/useBuilding";

const roof: P2[][] = [[[0, 0], [40.3, 0], [40.3, 12.7], [0, 12.7]]];
const site: SiteRef = { id: "berlin-demonstrator", buildings: ["a"], anchor: { x: 0, z: 0 }, bearingDeg: 90, roofHeight: 17.5, northDeg: 0, setback: "first-grid-line", roof };
const rect = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const box = (pts: readonly { x: number; y: number }[]) => ({ x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), y1: Math.max(...pts.map((p) => p.y)) });
const cores = (b: BuildingInputs) => b.shapes.filter((s) => s.kind === "core");
const outline = (b: BuildingInputs) => b.shapes.find((s) => s.kind === "contour")!;
let n = 0;
const ids = (p: string) => `${p}-t${++n}`;

/** A picked building: the outline on the first grid line, two Type 1 cores, the supports, all from the parameters. */
function picked(): BuildingInputs {
  const b: BuildingInputs = {
    shapes: [
      { id: "c0", kind: "contour", name: "Contour 1", points: rect(0, 0, 1, 1) },
      { id: "k1", kind: "core", name: "Core 1", points: rect(0, 0, 5, 6.25), coreType: "stair-wrap" },
      { id: "k2", kind: "core", name: "Core 2", points: rect(0, 0, 5, 6.25), coreType: "stair-wrap" },
    ],
    supportPoints: [],
    types: DEFAULT_TYPES.map((t) => ({ ...t })),
    program: { ...DEFAULT_PROGRAM, floors: 3 },
    diversifyFloors: false,
    site,
  };
  return placeChain(b, "outline", { nextId: ids }).building;
}

test("old projects read with today's values: the first grid line, the cores as they are, 6.25 m; a stored mode is ignored (IN134)", () => {
  const b = { shapes: [{ id: "c", kind: "contour", name: "", points: [] }, { id: "k", kind: "core", name: "", points: [] }, { id: "k2", kind: "core", name: "", points: [] }, { id: "k3", kind: "core", name: "", points: [] }] as Shape[] };
  // IN103 (H328c) added the cores' size, read as today's (the core's type, stair-wrap 5.00 x 6.25 m)
  assert.deepEqual(paramsOf(b), { offset: 0, cores: 3, supports: { span: 6.25 }, coreSize: { width: 5, depth: 6.25 }, coreType: "stair-wrap" });
  assert.deepEqual(paramsOf({ ...b, params: { offset: 2, cores: 1, supports: { mode: "mirrored", span: 5 } as never } }), { offset: 2, cores: 1, supports: { span: 5 }, coreSize: { width: 5, depth: 6.25 }, coreType: "stair-wrap" });
  // out of range or off the grid: brought into it
  assert.deepEqual(paramsOf({ ...b, params: { offset: -3, cores: 99, supports: { mode: "x", span: 9 } as never } }).supports, { span: 6.25 });
});

test("the outline's offset: every side that many grid steps further in", () => {
  const a = box(setbackProposal(roof, 0.625, 0)!.map(([x, y]) => ({ x, y })));
  const c = box(setbackProposal(roof, 0.625, 2)!.map(([x, y]) => ({ x, y })));
  assert.deepEqual(a, { x0: 0, x1: 40, y0: 0, y1: 12.5 });
  assert.deepEqual(c, { x0: 1.25, x1: 38.75, y0: 1.25, y1: 11.25 });
});

test("a pick places everything from the parameters; nothing is by hand", () => {
  const b = picked();
  assert.deepEqual(box(outline(b).points), { x0: 0, x1: 40, y0: 0, y1: 12.5 });
  assert.equal(cores(b).length, 2);
  assert.ok(b.supportPoints.length > 0);
  assert.equal(overSpacedFor([outline(b)], b.supportPoints).size, 0);
  assert.equal(handCount(b, "outline") + handCount(b, "cores") + handCount(b, "supports"), 0);
  assert.deepEqual(b.params, { offset: 0, cores: 2, supports: { span: 6.25 }, coreSize: { width: 5, depth: 6.25 }, coreType: "stair-wrap" }, "IN103: the cores' size stored with the rest");
});

test("the number of cores: the cores placed again (their hand moves go), the hand supports that still fit stay", () => {
  const b0 = picked();
  // a core moved by hand, one support moved by hand on the far facade (y = 12.5, away from the cores at y = 0), one by
  // hand where the third core will stand
  const k = cores(b0)[0];
  const movedCore = markShape(k, { ...k, points: k.points.map((p) => ({ x: p.x + 0.625, y: p.y })) });
  const far = b0.supportPoints.find((p) => Math.abs(p.y - 12.5) < 1e-6 && p.x > 1 && p.x < 39)!;
  const farHand = markSupport({ ...far, x: far.x + 0.625 });
  const b1: BuildingInputs = { ...b0, shapes: b0.shapes.map((s) => (s.id === k.id ? movedCore : s)), supportPoints: b0.supportPoints.map((p) => (p.id === far.id ? farHand : p)) };
  assert.equal(handCount(b1, "cores"), 1);
  assert.equal(handCount(b1, "supports"), 1);
  const r = withParams(b1, { cores: 3 }, ids);
  const b2 = r.building;
  assert.equal(cores(b2).length, 3);
  assert.equal(handCount(b2, "cores"), 0, "the layer changed drops its hand adjustments");
  assert.ok(b2.supportPoints.some((p) => p.id === farHand.id && p.x === farHand.x && byOf(p as never) === "hand"), "the hand support on the far facade stays");
  assert.equal(b2.params?.cores, 3);
  assert.match(r.words, /1 support adjusted by hand kept/);
  // back to 2: placed again, the hand support still kept
  const b3 = withParams(b2, { cores: 2 }, ids).building;
  assert.equal(cores(b3).length, 2);
  assert.ok(b3.supportPoints.some((p) => p.id === farHand.id));
});

test("a hand support that no longer fits (in a core after the cores are placed again) is placed again and the words say so", () => {
  const b0 = picked();
  const c = cores(b0)[0];
  const k = box(c.points);
  // a support by hand in the middle of the first core's facade side (y = 0): the cores placed again stand where they
  // stood, so it is in a core
  const s: SupportPoint = markSupport({ id: "sx", x: (k.x0 + k.x1) / 2, y: 0 });
  const r = placeChain({ ...b0, supportPoints: [...b0.supportPoints, s] }, "cores", { nextId: ids });
  assert.ok(!r.building.supportPoints.some((p) => p.id === "sx"));
  assert.equal(r.dropped.supports, 1);
  assert.match(r.words, /1 adjusted by hand no longer fits and was placed again/);
});

test("the outline's offset: the outline placed again, its hand corners go; a hand core that still fits stays", () => {
  const b0 = picked();
  const o = outline(b0);
  const dragged = markShape(o, { ...o, points: o.points.map((p) => (p.x === 40 ? { ...p, x: 40.625 } : p)) });
  assert.ok(handCount({ ...b0, shapes: b0.shapes.map((s) => (s.id === o.id ? dragged : s)) }, "outline") > 0);
  const k = cores(b0)[1];
  const movedCore = markShape(k, { ...k, points: k.points.map((p) => ({ x: p.x - 0.625, y: p.y })) });
  const b1 = { ...b0, shapes: b0.shapes.map((s) => (s.id === o.id ? dragged : s.id === k.id ? movedCore : s)) };
  const b2 = withParams(b1, { offset: 1 }, ids).building;
  assert.deepEqual(box(outline(b2).points), { x0: 0.625, x1: 39.375, y0: 0.625, y1: 11.875 });
  assert.equal(handCount(b2, "outline"), 0);
  assert.equal(cores(b2).length, 2);
  // the hand core stood on y = 0, which moved in to 0.625: it no longer stands on the facade, so it is placed again
  assert.equal(handCount(b2, "cores"), 0);
  assert.ok(cores(b2).every((c) => box(c.points).y0 === 0.625), "the cores stand on the new facade");
});

test("the supports' span: placed again, hand ones dropped; no gap over the span; an old stored mode changes nothing", () => {
  const b0 = picked();
  const s0 = markSupport({ ...b0.supportPoints[2], x: b0.supportPoints[2].x + 0.625 });
  const b1 = { ...b0, supportPoints: b0.supportPoints.map((p, i) => (i === 2 ? s0 : p)) };
  const b2 = withParams(b1, { supports: { span: 5 } }, ids).building;
  assert.equal(handCount(b2, "supports"), 0);
  assert.equal(b2.params?.supports.span, 5);
  assert.equal(overSpacedFor([outline(b2)], b2.supportPoints, 5).size, 0, "no two supports further apart than 5 m");
  assert.ok(overSpacedFor([outline(b0)], b0.supportPoints, 5).size > 0, "at 6.25 m some were");
  const b3 = withParams(b2, { supports: { span: 5.625 } }, ids).building;
  assert.equal(withParams(b3, { supports: { span: 5.625 } }, ids).building, b3, "no change: the same building");
  assert.equal(firstChanged(paramsOf(b2), paramsOf(b3)), "supports");
  // IN134: a project that stored the old mode reads the same as one without it
  const old = { ...b3, params: { ...b3.params!, supports: { mode: "mirrored" as const, span: 5.625 } } };
  assert.equal(firstChanged(paramsOf(b3), paramsOf(old)), null);
});

test("marks: a moved corner by hand, a core by hand, a support by hand; Delete of a core sets the count", () => {
  const b = picked();
  const o = outline(b);
  const m = markShape(o, { ...o, points: o.points.map((p, i) => (i === 1 ? { ...p, x: p.x + 0.625 } : p)) }) as Shape & { cornersBy?: string[] };
  assert.deepEqual(m.cornersBy, o.points.map((_, i) => (i === 1 ? "hand" : "auto")));
  assert.equal(layerOf(b, o.id), "outline");
  assert.equal(layerOf(b, cores(b)[0].id), "cores");
  assert.equal(layerOf(b, b.supportPoints[0].id), "supports");
  const one = { ...b, shapes: b.shapes.filter((s) => s.id !== cores(b)[0].id) };
  assert.equal(afterCoreDeleted(one).params?.cores, 1);
});

test("a parameter change is one step of the one undo; its hand adjustments come back with it", () => {
  const records: [BuildingInputs, BuildingInputs][] = [];
  let last: Building | null = null;
  const b0 = picked();
  const calls = [(s: Building) => s.load(b0), (s: Building) => s.onMoveSupport(b0.supportPoints[3].id, { x: b0.supportPoints[3].x + 0.625, y: b0.supportPoints[3].y }), (s: Building) => s.setLayerParams({ cores: 3 })];
  let i = 0;
  function Probe() {
    const s = useBuilding({ locked: false, active: false, onChange: () => undefined, say: () => undefined, onRecord: (a, b) => records.push([a, b]) });
    const [, tick] = useState(0);
    last = s;
    if (i < calls.length) {
      calls[i++](s);
      tick((t) => t + 1);
    }
    return null;
  }
  renderToString(createElement(Probe));
  const s = last as unknown as Building;
  assert.equal(records.length, 2, "the hand move and the parameter change: two steps");
  assert.equal(cores(s.building).length, 3);
  assert.equal(handCount(records[1][0], "supports"), 1, "undoing the change brings the building with the hand move back");
  assert.equal(records[1][0].params?.cores ?? cores(records[1][0]).length, 2);
});

// H328b (IN100): the architect's project, Damerowstrasse 4 picked after Stiftsweg 14: the outline has a notch on each long
// side, no core fits with an apartment at each end, and placeCores hands the building back as it was. The chain took
// that core over, so it stayed 8 m beyond the new outline and Floor said "needs the cores". A core that finds no room goes.
test("a core that finds no room on a new outline goes; it never stays at its old place outside the outline", () => {
  const P = (xy: [number, number][]) => xy.map(([x, y]) => ({ x, y }));
  const b: BuildingInputs = {
    shapes: [
      { id: "o", kind: "contour", name: "Contour 1", points: P([[0, 0.625], [7.5, 0.625], [7.5, 0], [10, 0], [10, 0.625], [16.25, 0.625], [16.25, 10.625], [9.375, 10.625], [9.375, 11.875], [8.75, 11.875], [8.75, 12.5], [8.125, 12.5], [8.125, 10.625], [0, 10.625]]) },
      { id: "k", kind: "core", name: "Core 1", points: P([[24.375, 0], [28.75, 0], [28.75, 5], [24.375, 5]]) },
    ],
    supportPoints: [],
    types: DEFAULT_TYPES,
    program: { ...DEFAULT_PROGRAM, floors: 3 },
    diversifyFloors: false,
    site: { id: "berlin-demonstrator", buildings: ["x"], anchor: { x: 0, z: 0 }, bearingDeg: 0, roofHeight: 20, northDeg: 29.0231, setback: "first-grid-line", roof: [], address: "Damerowstrasse 4" } as unknown as SiteRef,
    params: { offset: 0, cores: 1, supports: { mode: "independent", span: 6.25 } },
  };
  const p = placeChain(b, "cores", { params: paramsOf(b) });
  assert.equal(p.building.shapes.filter((s) => s.kind === "core").length, 0, "no core left outside the outline");
  assert.equal(p.dropped.cores, 1);
  assert.match(p.words, /1 core found no room/);
});

// IN102 (H328c): a core drawn by hand on the plan is one step of the one undo, counts as adjusted by hand, and the
// Cores layer's number follows it (as a core deleted by hand lowers it)
test("a core drawn by hand: one undo step, adjusted by hand, the number of cores follows (IN102)", () => {
  const records: [BuildingInputs, BuildingInputs][] = [];
  let last: Building | null = null;
  const b0 = picked();
  const n0 = cores(b0).length;
  const free = (() => {
    const o = outline(b0).points;
    const x1 = Math.max(...o.map((p) => p.x)), y0 = Math.min(...o.map((p) => p.y));
    return [{ x: x1 - 5, y: y0 }, { x: x1 - 1.25, y: y0 }, { x: x1 - 1.25, y: y0 + 5 }, { x: x1 - 5, y: y0 + 5 }];
  })();
  const calls = [(s: Building) => s.load(b0), (s: Building) => s.addCore(free)];
  let i = 0;
  function Probe() {
    const s = useBuilding({ locked: false, active: false, onChange: () => undefined, say: () => undefined, onRecord: (a, b) => records.push([a, b]) });
    const [, tick] = useState(0);
    last = s;
    if (i < calls.length) {
      calls[i++](s);
      tick((t) => t + 1);
    }
    return null;
  }
  renderToString(createElement(Probe));
  const s = last as unknown as Building;
  assert.equal(cores(s.building).length, n0 + 1);
  assert.equal(handCount(s.building, "cores"), 1);
  assert.equal(paramsOf(s.building).cores, n0 + 1);
  assert.equal(records.length, 1, "one step of the undo");
  assert.equal(cores(records[0][0]).length, n0, "undo brings the building without it back");
});

// IN103 (H328c): the architect, "the parameters of the core placement should be also dimensions not only count". The Cores
// layer sets the cores' width (along the facade) and depth (into the building); the default is the size placement
// used before: the core's type (her CORE_TYPES, "stair-wrap" 5.00 x 6.25 m).
test("the cores' size is a parameter of the Cores layer: the default is today's, a change places them again at it (IN103)", () => {
  const b0 = picked();
  assert.deepEqual(paramsOf(b0).coreSize, { width: 5, depth: 6.25 }, "today's size");
  const r = withParams(b0, { coreSize: { width: 6.25, depth: 5.6 } });
  assert.deepEqual(paramsOf(r.building).coreSize, { width: 6.25, depth: 5.625 }, "stored, on the grid");
  for (const k of cores(r.building)) {
    const xs = k.points.map((p) => p.x), ys = k.points.map((p) => p.y);
    const w = Math.max(...xs) - Math.min(...xs), d = Math.max(...ys) - Math.min(...ys);
    assert.deepEqual([w, d].sort(), [5.625, 6.25].sort(), `${k.name} placed at the new size`);
  }
  assert.equal(cores(r.building).length, cores(b0).length, "as many as before");
  assert.equal(firstChanged(paramsOf(b0), paramsOf(r.building)), "cores");
});
