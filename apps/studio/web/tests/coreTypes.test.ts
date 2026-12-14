// IN133 (H366): her core types as a parameter of the Cores layer (src/site/chain.ts `coreType`), and the menu a click on
// a core opens on the plan (src/studio/coreMenu.ts, ui/CoreMenu.tsx): picking a type sets the layer's width and depth to
// the type's size and places the cores again; a project without a type reads as before (its first core's, else
// stair-wrap); in the menu a type, width or depth change is for one core, stays inside the outline and clear of the other
// cores or is refused with the reason, and is one step of the one undo; the menu stands beside the core, on screen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement, useState } from "react";
import { renderToString } from "react-dom/server";
import type { BuildingInputs } from "../src/building/model";
import { CORE_TYPES, DEFAULT_PROGRAM, DEFAULT_TYPES, coreFrame } from "../src/building/her";
import type { Shape } from "../src/building/her";
import { byOf, firstChanged, paramsOf, placeChain, withParams } from "../src/site/chain";
import { CORE_TYPE_SHORT, coreDims, coreSizeEdit, coreTypeEdit, menuPlace, sizeDiffers, typeSizeWords } from "../src/studio/coreMenu";
import { buildingChangeWords } from "../src/studio/buildingWords";
import { inputsFromExport } from "../src/building/io";
import { useBuilding } from "../src/ui/useBuilding";
import type { Building } from "../src/ui/useBuilding";
import type { P2, SiteRef } from "../src/site/plan";

const roof: P2[][] = [[[0, 0], [40.3, 0], [40.3, 12.7], [0, 12.7]]];
const site: SiteRef = { id: "berlin-demonstrator", buildings: ["a"], anchor: { x: 0, z: 0 }, bearingDeg: 90, roofHeight: 17.5, northDeg: 0, setback: "first-grid-line", roof };
const rect = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const cores = (b: BuildingInputs) => b.shapes.filter((s) => s.kind === "core");
const G = 0.625;
const onGrid = (v: number) => Math.abs(v / G - Math.round(v / G)) < 1e-6;
const size = (k: Shape) => {
  const xs = k.points.map((p) => p.x), ys = k.points.map((p) => p.y);
  return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)].map((v) => Math.round(v * 1e4) / 1e4).sort((a, b) => a - b);
};
let n = 0;
const ids = (p: string) => `${p}-t${++n}`;

function raw(type?: "stair-wrap" | "twin-lift"): BuildingInputs {
  return {
    shapes: [
      { id: "c0", kind: "contour", name: "Contour 1", points: rect(0, 0, 1, 1) },
      { id: "k1", kind: "core", name: "Core 1", points: rect(0, 0, 5, 6.25), ...(type ? { coreType: type } : {}) },
      { id: "k2", kind: "core", name: "Core 2", points: rect(0, 0, 5, 6.25), ...(type ? { coreType: type } : {}) },
    ],
    supportPoints: [],
    types: DEFAULT_TYPES.map((t) => ({ ...t })),
    program: { ...DEFAULT_PROGRAM, floors: 3 },
    diversifyFloors: false,
    site,
  };
}
/** A picked building (outline on the first grid line, two cores, the supports), all from the parameters. */
const picked = (type?: "stair-wrap" | "twin-lift") => placeChain(raw(type), "outline", { nextId: ids }).building;

test("her two core types are the ones offered, with her sizes, shortened labels", () => {
  assert.deepEqual(CORE_TYPES.map((t) => [t.id, t.width, t.depth]), [["stair-wrap", 5, 6.25], ["twin-lift", 5.625, 3.125]]);
  assert.equal(CORE_TYPE_SHORT["stair-wrap"], "Type 1 · L-stair");
  assert.equal(CORE_TYPE_SHORT["twin-lift"], "Type 2 · flat");
  assert.match(typeSizeWords("stair-wrap"), /^5\.00 x 6\.25 m$/);
});

test("old projects read: no type in the parameters means the first core's type, else stair-wrap", () => {
  const b = picked();
  const old: BuildingInputs = { ...b, params: { offset: 0, cores: 2, supports: { mode: "independent", span: 6.25 } } };
  assert.equal(paramsOf(old).coreType, "stair-wrap", "cores without a type");
  const noCores: BuildingInputs = { ...old, shapes: old.shapes.filter((s) => s.kind !== "core") };
  assert.equal(paramsOf(noCores).coreType, "stair-wrap", "no cores at all");
  const twin: BuildingInputs = { ...old, shapes: old.shapes.map((s) => (s.kind === "core" ? { ...s, coreType: "twin-lift" as const } : s)) };
  assert.equal(paramsOf(twin).coreType, "twin-lift", "a project whose cores are flat");
  assert.deepEqual(paramsOf(twin).coreSize, { width: 5.625, depth: 3.125 }, "and its size, before IN103 stored one");
  const junk = { ...old, params: { ...old.params!, coreType: "spiral" as never } };
  assert.equal(paramsOf(junk).coreType, "stair-wrap", "an unknown type in a file reads as stair-wrap");
  // a project file (her export form) without a type keeps reading too
  const doc = { format: "apartment-mix-layouts", building: { floors: 3, contours: [{ points: rect(0, 0, 30, 12.5) }], cores: [{ points: rect(10, 6.25, 15, 12.5) }] } };
  const io = inputsFromExport(doc, { shares: [], apartmentsPerCore: 4, corridorWidth: 1.5 });
  assert.equal(cores(io)[0].coreType, undefined);
  assert.equal(paramsOf(io).coreType, "stair-wrap");
});

test("picking a type sets the width and depth to its size and places the cores again as that type (IN133, IN103)", () => {
  const b0 = picked();
  assert.equal(paramsOf(b0).coreType, "stair-wrap");
  const r = withParams(b0, { coreType: "twin-lift" }, ids);
  const p = paramsOf(r.building);
  assert.equal(p.coreType, "twin-lift");
  assert.deepEqual(p.coreSize, { width: 5.625, depth: 3.125 }, "the type's size");
  assert.equal(cores(r.building).length, cores(b0).length, "as many as before");
  for (const k of cores(r.building)) {
    assert.equal(k.coreType, "twin-lift", `${k.name} is of the new type`);
    assert.deepEqual(size(k), [3.125, 5.625], `${k.name} at the type's size`);
    assert.ok(k.points.every((q) => onGrid(q.x) && onGrid(q.y)), `${k.name} on the grid`);
    assert.equal(byOf(k as never), "auto", "placed from the parameters");
  }
  assert.equal(firstChanged(paramsOf(b0), p), "cores");
  // width and depth stay editable after; the row says when they differ from the type's size
  const w = withParams(r.building, { coreSize: { width: 6.25, depth: 3.125 } }, ids);
  assert.equal(paramsOf(w.building).coreType, "twin-lift", "the type stays");
  assert.deepEqual(paramsOf(w.building).coreSize, { width: 6.25, depth: 3.125 });
  assert.match(sizeDiffers("twin-lift", paramsOf(w.building).coreSize) ?? "", /^Not the type's size \(5\.62.* x 3\.12.* m\): set by hand\.$/);
  assert.equal(sizeDiffers("twin-lift", { width: 5.625, depth: 3.125 }), null);
  // back to Type 1: its size again
  const back = withParams(w.building, { coreType: "stair-wrap" }, ids);
  assert.deepEqual(paramsOf(back.building).coreSize, { width: 5, depth: 6.25 });
  assert.ok(cores(back.building).every((k) => k.coreType === "stair-wrap"));
  // the same type again changes nothing
  assert.equal(withParams(back.building, { coreType: "stair-wrap" }).building, back.building);
});

test("a type change of the layer drops the cores' hand adjustments, as any Cores parameter does (IN93)", () => {
  const b0 = picked();
  const k = cores(b0)[0];
  const e = coreTypeEdit(b0, k.id, "twin-lift");
  assert.ok(!("refuse" in e));
  const hand: BuildingInputs = { ...b0, shapes: b0.shapes.map((s) => (s.id === k.id ? ({ ...s, ...e, by: "hand" } as Shape) : s)) };
  const r = withParams(hand, { coreType: "twin-lift" }, ids);
  assert.ok(cores(r.building).every((c) => byOf(c as never) === "auto"));
});

test("the menu: a type change resizes the core as her app does, keeps its facade edge and asks nothing of the others", () => {
  const b0 = picked();
  const [k1, k2] = cores(b0);
  const contours = b0.shapes.filter((s) => s.kind === "contour");
  const f0 = coreFrame(k1, contours)!;
  const e = coreTypeEdit(b0, k1.id, "twin-lift");
  assert.ok(!("refuse" in e), JSON.stringify(e));
  if ("refuse" in e) return;
  assert.equal(e.coreType, "twin-lift");
  const after = { ...k1, points: e.points, coreType: "twin-lift" as const };
  assert.deepEqual(coreDims(after, contours), { width: 5.625, depth: 3.125 });
  const f1 = coreFrame(after, contours)!;
  assert.deepEqual([f1.fv.x, f1.fv.y], [f0.fv.x, f0.fv.y], "facing the same facade");
  assert.ok(e.points.every((q) => onGrid(q.x) && onGrid(q.y)), "on the grid");
  assert.deepEqual(cores(b0)[1], k2, "the other core untouched");
  // the same type again: nothing to do
  assert.ok("refuse" in coreTypeEdit(b0, k1.id, "stair-wrap"));
});

test("the menu: width and depth by grid steps, for that core only, the facade edge kept", () => {
  const b0 = picked();
  const k1 = cores(b0)[0];
  const contours = b0.shapes.filter((s) => s.kind === "contour");
  const d0 = coreDims(k1, contours);
  const w = coreSizeEdit(b0, k1.id, "width", 1);
  assert.ok(!("refuse" in w), JSON.stringify(w));
  if ("refuse" in w) return;
  assert.deepEqual(coreDims({ ...k1, points: w.points }, contours), { width: d0.width + G, depth: d0.depth });
  const d = coreSizeEdit(b0, k1.id, "depth", -2);
  assert.ok(!("refuse" in d));
  if ("refuse" in d) return;
  assert.deepEqual(coreDims({ ...k1, points: d.points }, contours), { width: d0.width, depth: d0.depth - 2 * G });
  // the facade edge stays where it was: the edge of the core on the outline
  const f0 = coreFrame(k1, contours)!, f1 = coreFrame({ ...k1, points: d.points }, contours)!;
  const facade = (f: typeof f0) => ({ x: Math.round((f.origin.x + f.fv.x * f.depth) * 1e4) / 1e4, y: Math.round((f.origin.y + f.fv.y * f.depth) * 1e4) / 1e4 });
  const a = facade(f0), z = facade(f1);
  assert.equal(f0.fv.x !== 0 ? a.x : a.y, f1.fv.x !== 0 ? z.x : z.y, "the facade line kept");
});

test("the menu refuses what would leave the outline, overlap another core or pass the limits, with the reason", () => {
  const b0 = picked();
  const [k1, k2] = cores(b0);
  // deeper than the building
  const deep = coreSizeEdit(b0, k1.id, "depth", 20);
  assert.ok("refuse" in deep && /at most 10\.00 m deep/.test(deep.refuse), JSON.stringify(deep));
  // deeper than a shallow building (8.75 m), within the limit
  const shallow: BuildingInputs = { ...b0, shapes: [{ id: "c0", kind: "contour", name: "Contour 1", points: rect(0, 0, 30, 8.75) }, { ...k1, points: rect(10, 2.5, 15, 8.75) }] };
  assert.ok(!("refuse" in coreSizeEdit(shallow, k1.id, "depth", 4)), "up to the far facade it fits");
  const out = coreSizeEdit(shallow, k1.id, "depth", 5);
  assert.ok("refuse" in out && out.refuse === "Core 1 9.37⁵ m deep would reach outside the outline: not changed", JSON.stringify(out));
  // under the smallest size
  const small = coreSizeEdit(b0, k1.id, "width", -10);
  assert.ok("refuse" in small && /at least 2\.50 m wide/.test(small.refuse), JSON.stringify(small));
  // two cores side by side, one grid step apart: the left one cannot grow toward the other, nor at its other end beyond
  // the outline
  const o = b0.shapes.find((s) => s.kind === "contour")!;
  const x0 = Math.min(...o.points.map((p) => p.x)), y1 = Math.max(...o.points.map((p) => p.y));
  const tight: BuildingInputs = {
    ...b0,
    shapes: [o, { ...k1, points: rect(x0, y1 - 6.25, x0 + 5, y1) }, { ...k2, points: rect(x0 + 5.625, y1 - 6.25, x0 + 10.625, y1) }],
  };
  const grow = coreSizeEdit(tight, k1.id, "width", 2);
  assert.ok("refuse" in grow && /^Core 1 6\.25 m wide would (overlap another core|reach outside the outline): not changed$/.test(grow.refuse), JSON.stringify(grow));
  const one = coreSizeEdit(tight, k1.id, "width", 1);
  assert.ok(!("refuse" in one), "one step still fits between them");
  // a type change that would overlap the neighbour (or, snapped to the grid, leave the outline at the gable) is refused:
  // Type 2 is 5.625 m wide, Core 1 stands at the gable with Core 2 right beside it
  const wide: BuildingInputs = { ...tight, shapes: [o, tight.shapes[1], { ...k2, points: rect(x0 + 5, y1 - 6.25, x0 + 10, y1) }] };
  const t = coreTypeEdit(wide, k1.id, "twin-lift");
  assert.ok("refuse" in t, JSON.stringify(t));
  if ("refuse" in t) assert.match(t.refuse, /^Core 1 as Type 2 · flat \(5\.62.* x 3\.12.* m\) would (overlap another core|reach outside the outline): not changed$/);
});

test("a menu change is one step of the one undo, adjusted by hand, with words for the undo note", () => {
  const records: [BuildingInputs, BuildingInputs][] = [];
  let last: Building | null = null;
  const b0 = picked();
  const k1 = cores(b0)[0];
  const e = coreTypeEdit(b0, k1.id, "twin-lift");
  assert.ok(!("refuse" in e));
  if ("refuse" in e) return;
  const calls = [(s: Building) => s.load(b0), (s: Building) => s.editCore(k1.id, e)];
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
  const k = cores(s.building).find((c) => c.id === k1.id)!;
  assert.equal(k.coreType, "twin-lift");
  assert.equal(byOf(k as never), "hand", "adjusted by hand (IN102)");
  assert.equal(records.length, 1, "one step of the undo");
  assert.equal(cores(records[0][0]).find((c) => c.id === k1.id)!.coreType, "stair-wrap", "undo brings the old type back");
  assert.match(buildingChangeWords(records[0][0], records[0][1]), /made Core 1 twin lift/);
});

test("the menu stands beside the core, not over it, and wholly on the screen (also at phone width)", () => {
  const view = { width: 1400, height: 900 };
  const core = { left: 600, right: 660, top: 400, bottom: 440 };
  const hit = (p: { left: number; top: number }, w: number, h: number, c = core) => p.left < c.right && c.left < p.left + w && p.top < c.bottom && c.top < p.top + h;
  const inView = (p: { left: number; top: number }, w: number, h: number, v = view) => p.left >= 0 && p.top >= 0 && p.left + w <= v.width && p.top + h <= v.height;
  const a = menuPlace(core, 236, 170, view);
  assert.ok(!hit(a, 236, 170) && inView(a, 236, 170));
  assert.ok(a.left >= core.right, "right of it when there is room");
  const nearRight = { left: 1250, right: 1300, top: 400, bottom: 440 };
  const b = menuPlace(nearRight, 236, 170, view);
  assert.ok(!hit(b, 236, 170, nearRight) && inView(b, 236, 170), "left of it at the right edge");
  // phone width: 400 px, a core across most of it
  const phone = { width: 400, height: 760 };
  const wideCore = { left: 60, right: 340, top: 300, bottom: 360 };
  const c = menuPlace(wideCore, 236, 170, phone);
  assert.ok(!hit(c, 236, 170, wideCore) && inView(c, 236, 170, phone), JSON.stringify(c));
  // no room on any side: on screen all the same
  const huge = { left: 10, right: 390, top: 10, bottom: 750 };
  const d = menuPlace(huge, 236, 170, phone);
  assert.ok(inView(d, 236, 170, phone), JSON.stringify(d));
});

// ── H366 (asked with IN133, IN93): the cores after a hand edit of the outline ──

const P = (pts: [number, number][]) => pts.map(([x, y]) => ({ x, y }));
/** The architect's B12 of "test 26-12-04" (one Type 1 core by hand on the lower facade, the supports on the corners). */
function b12(): BuildingInputs {
  const ring = P([[0, 0.625], [6.25, 0.625], [6.25, 0], [9.375, 0], [9.375, 1.25], [15.625, 1.25], [15.625, 12.5], [0.625, 12.5], [0.625, 10], [0, 10]]);
  return {
    shapes: [
      { id: "contour-1", kind: "contour", name: "Contour 1", points: ring },
      { id: "core-1", kind: "core", name: "Core 1", points: P([[6.875, 7.5], [11.25, 7.5], [11.25, 12.5], [6.875, 12.5]]), coreType: "stair-wrap", by: "hand" } as Shape,
    ],
    supportPoints: ring.map((p, i) => ({ id: `s${i}`, ...p })).concat([{ id: "s-k1", x: 11.25, y: 12.5 }, { id: "s-k2", x: 6.875, y: 12.5 }]),
    types: DEFAULT_TYPES.map((t) => ({ ...t })),
    program: { ...DEFAULT_PROGRAM, floors: 3 },
    diversifyFloors: false,
    params: { offset: 0, cores: 1, supports: { mode: "independent", span: 6.25 }, coreSize: { width: 5, depth: 6.25 } },
  };
}
/** H365's refused crossing (scratch/H365/proof/report.txt, 9): the top bump's edge dragged down to y 11.25, into the core. */
const CROSSED = P([[0, 0.625], [6.25, 0.625], [6.25, 11.25], [9.375, 11.25], [9.375, 1.25], [15.625, 1.25], [15.625, 13.75], [7.5, 13.75], [7.5, 12.5], [0.625, 12.5], [0.625, 10], [0, 10]]);
const withOutline = (b: BuildingInputs, ring: { x: number; y: number }[]): BuildingInputs => ({ ...b, shapes: b.shapes.map((s) => (s.kind === "contour" ? { ...s, points: ring } : s)) });

test("an outline edit that leaves a core outside places it again, at its type and size, where it fits (H366, IN93)", async () => {
  const { refitCores, refitWords, coreFits } = await import("../src/site/cores");
  const b0 = b12();
  const b1 = withOutline(b0, CROSSED);
  const r = refitCores(b1, b0.shapes, () => ids("support"));
  assert.deepEqual(r.moved, ["Core 1"]);
  assert.deepEqual(r.stuck, []);
  const k = cores(r.building)[0];
  assert.equal(k.coreType, "stair-wrap", "its type kept");
  assert.deepEqual(size(k), [4.375, 5], "its size kept");
  // B12 is small: no side has room for the core with an apartment at each end, so it stands against a side, wholly inside
  assert.ok(coreFits(k, CROSSED, 0), "it stands against a side of the new outline, wholly inside");
  assert.ok(!coreFits(k, CROSSED), "(closer to an end than one apartment: the building is small)");
  assert.ok(k.points.every((q) => onGrid(q.x) && onGrid(q.y)), "on the grid");
  assert.equal(byOf(k as never), "auto", "placed again: no longer by hand");
  assert.match(refitWords(r), /^Core 1 no longer fitted the outline: placed again at its type and size$/);
  // the supports go the path of a core moved by hand (her syncCoreAnchors, as useBuilding's onUpdateShape for a core);
  // how they are placed is H367's (not changed here)
  const { syncCoreAnchors } = await import("../src/building/her");
  let m = 0, q = 0;
  const again = refitCores(b1, b0.shapes, () => `sp${++m}`);
  const want = syncCoreAnchors(b1.supportPoints, again.building.shapes.filter((x) => x.kind === "contour"), cores(again.building), cores(b1)[0], cores(again.building)[0], () => `sp${++q}`);
  assert.deepEqual(again.building.supportPoints, want);
});

test("an outline edit that leaves the cores fitting changes no core (H366)", async () => {
  const { refitCores } = await import("../src/site/cores");
  const b0 = b12();
  // the left step lined up (H365's first case): the core stays
  const aligned = P([[0.625, 0.625], [6.25, 0.625], [6.25, 0], [9.375, 0], [9.375, 1.25], [15.625, 1.25], [15.625, 12.5], [0.625, 12.5]]);
  const b1 = withOutline(b0, aligned);
  assert.equal(refitCores(b1, b0.shapes, () => ids("support")).building, b1, "the same building");
  // a core drawn in the middle, away from every facade, is not moved by an edit elsewhere
  const mid: BuildingInputs = { ...b0, shapes: [...b0.shapes, { id: "core-m", kind: "core", name: "Core 2", points: rect(2.5, 3.75, 5, 6.25), coreType: "stair-wrap" }] };
  assert.equal(refitCores(withOutline(mid, aligned), mid.shapes, () => ids("support")).building.shapes.find((s) => s.id === "core-m")!.points, mid.shapes[2].points);
});

test("a core that no longer fits and finds no room stays, and the words say so (H366)", async () => {
  const { refitCores, refitWords } = await import("../src/site/cores");
  const b0 = b12();
  // the outline cut down to 4.375 x 3.75 m: no side holds the core (4.375 x 5 m) at all
  const small = P([[0, 0], [4.375, 0], [4.375, 3.75], [0, 3.75]]);
  const r = refitCores(withOutline(b0, small), b0.shapes, () => ids("support"));
  assert.deepEqual(r.stuck, ["Core 1"]);
  assert.deepEqual(cores(r.building)[0].points, cores(b0)[0].points, "left where it was");
  assert.match(refitWords(r), /^Core 1 no longer fits the outline and found no room: left where it was/);
});

test("an outline edit on the plan and the core it places again are one step of the one undo, with words (H366)", () => {
  const records: [BuildingInputs, BuildingInputs][] = [];
  const told: string[] = [];
  let last: Building | null = null;
  const b0 = b12();
  const calls = [(s: Building) => s.load(b0), (s: Building) => s.onUpdateShape("contour-1", CROSSED)];
  let i = 0;
  function Probe() {
    const s = useBuilding({ locked: false, active: false, onChange: () => undefined, say: (m) => told.push(m), onRecord: (a, b) => records.push([a, b]) });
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
  assert.deepEqual(s.building.shapes.find((x) => x.kind === "contour")!.points, CROSSED);
  assert.notDeepEqual(cores(s.building)[0].points, cores(b0)[0].points, "the core placed again");
  assert.equal(records.length, 1, "one step of the undo");
  assert.deepEqual(cores(records[0][0])[0].points, cores(b0)[0].points, "undo brings the core back with the outline");
  assert.ok(told.some((m) => /Core 1 no longer fitted the outline/.test(m)), JSON.stringify(told));
});

test("H376 (IN134 with H366): an outline edit that places a core again places the supports by spacing around it: all on the new outline, none in a core, none over the span, one undo step", async () => {
  const { overSpacedAlong, projectToOutline } = await import("../src/site/supportsSpaced");
  const records: [BuildingInputs, BuildingInputs][] = [];
  let last: Building | null = null;
  const b0 = b12();
  const calls = [(s: Building) => s.load(b0), (s: Building) => s.onUpdateShape("contour-1", CROSSED)];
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
  const outline = s.building.shapes.find((x) => x.kind === "contour")!;
  const k = cores(s.building)[0];
  assert.notDeepEqual(k.points, cores(b0)[0].points, "the core placed again");
  const pts = s.building.supportPoints;
  assert.ok(pts.length > 0);
  assert.ok(pts.every((p) => projectToOutline([outline], p)!.distance < 1e-6), "every support on the new outline");
  const kb = { x0: Math.min(...k.points.map((q) => q.x)), x1: Math.max(...k.points.map((q) => q.x)), y0: Math.min(...k.points.map((q) => q.y)), y1: Math.max(...k.points.map((q) => q.y)) };
  assert.ok(!pts.some((p) => p.x > kb.x0 + 1e-6 && p.x < kb.x1 - 1e-6 && p.y > kb.y0 + 1e-6 && p.y < kb.y1 - 1e-6), "none inside the core");
  assert.equal(overSpacedAlong([outline], pts, 6.25).size, 0, "none over the span");
  assert.equal(records.length, 1, "one step of the undo");
  assert.deepEqual(records[0][0].supportPoints, b0.supportPoints, "undo brings the old supports back");
});

test("a menu change keeps the layer's type in a project from before the parameter (it would follow the first core)", () => {
  const records: [BuildingInputs, BuildingInputs][] = [];
  let last: Building | null = null;
  const b0 = { ...picked(), params: undefined };
  const k1 = cores(b0)[0];
  const e = coreTypeEdit(b0, k1.id, "twin-lift");
  if ("refuse" in e) assert.fail(e.refuse);
  const calls = [(s: Building) => s.load(b0), (s: Building) => s.editCore(k1.id, e)];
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
  assert.equal(paramsOf(s.building).coreType, "stair-wrap", "the layer stays Type 1");
  assert.deepEqual(paramsOf(s.building).coreSize, { width: 5, depth: 6.25 });
  // so Type 2 in the Building tab then places them all as Type 2
  const r = withParams(s.building, { coreType: "twin-lift" }, ids);
  assert.ok(cores(r.building).every((k) => k.coreType === "twin-lift" && byOf(k as never) === "auto"));
});
