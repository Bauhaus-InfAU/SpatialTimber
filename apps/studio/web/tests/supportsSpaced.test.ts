// IN134 (H367): the supports placed by spacing, not on every corner (site/supportsSpaced.ts). The architect's case is building
// B12 of the project "test 26-12-04" (screenshot scratch/H367/martin_supports_corners_2026-12-09.png): an outline of 10
// corners with a bump on the upper facade and a notch at the lower left, one core on the lower facade; her generator put
// a support on each of the 10 corners, some 0.6 m apart.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement, useState } from "react";
import { renderToString } from "react-dom/server";
import type { BuildingInputs } from "../src/building/model";
import { moveGroup, useBuilding } from "../src/ui/useBuilding";
import type { Building } from "../src/ui/useBuilding";
import type { Point2D, Shape, SupportPoint } from "../src/building/her";
import { evenStops, overSpacedAlong, placeSupportsKeeping, projectToOutline, spacedSupports, supportsOffOutline, supportsOnOutline } from "../src/site/supportsSpaced";
import { toolItems } from "../src/site/tools";
import { prepare } from "../src/building/model";

const P = (a: number[][]): Point2D[] => a.map(([x, y]) => ({ x, y }));
const contour = (pts: number[][]): Shape => ({ id: "c", kind: "contour", name: "Contour 1", points: P(pts) });
const core = (pts: number[][]): Shape => ({ id: "k", kind: "core", name: "Core 1", points: P(pts), coreType: "stair-wrap" } as Shape);
const B12 = contour([[0, 0.625], [6.25, 0.625], [6.25, 0], [9.375, 0], [9.375, 1.25], [15.625, 1.25], [15.625, 12.5], [0.625, 12.5], [0.625, 10], [0, 10]]);
const B12_CORE = core([[6.875, 7.5], [11.25, 7.5], [11.25, 12.5], [6.875, 12.5]]);
let n = 0;
const nextId = () => `s${++n}`;
const at = (pts: readonly SupportPoint[]) => pts.map((p) => `${p.x},${p.y}`).sort();
const G = 0.625;
const onGrid = (v: number) => Math.abs(v / G - Math.round(v / G)) < 1e-9;

/** The stretches between neighbouring supports measured along the ring, around its corners. */
function stretches(ring: Point2D[], pts: readonly Point2D[]): number[] {
  const edges = ring.map((a, i) => ({ a, b: ring[(i + 1) % ring.length] }));
  const lens = edges.map((e) => Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y));
  const L = lens.reduce((x, y) => x + y, 0);
  const arc = (p: Point2D) => {
    let s = 0;
    for (let i = 0; i < edges.length; i++) {
      const { a, b } = edges[i];
      const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (lens[i] * lens[i]);
      const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      if (t >= -1e-9 && t <= 1 + 1e-9 && Math.hypot(q.x - p.x, q.y - p.y) < 1e-6) return s + t * lens[i];
      s += lens[i];
    }
    throw new Error(`(${p.x}, ${p.y}) is not on the outline`);
  };
  const s = pts.map(arc).sort((u, v) => u - v);
  return s.map((x, i) => (i + 1 < s.length ? s[i + 1] - x : L - x + s[0]));
}

test("The architect's outline (10 corners, a bump and a notch): no support on the short jogs, none further apart than the span along the facade", () => {
  // the jogs: the bump's two sides, the notch's side and its short foot
  const jogs = [[{ x: 6.25, y: 0.625 }, { x: 6.25, y: 0 }], [{ x: 9.375, y: 0 }, { x: 9.375, y: 1.25 }], [{ x: 0.625, y: 12.5 }, { x: 0.625, y: 10 }], [{ x: 0.625, y: 10 }, { x: 0, y: 10 }]];
  const onSeg = (p: Point2D, [a, b]: Point2D[]) => Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) < 1e-9 && p.x >= Math.min(a.x, b.x) - 1e-9 && p.x <= Math.max(a.x, b.x) + 1e-9 && p.y >= Math.min(a.y, b.y) - 1e-9 && p.y <= Math.max(a.y, b.y) + 1e-9;
  for (const span of [6.25, 6]) {
    const pts = spacedSupports([B12], [B12_CORE], span, nextId);
    assert.deepEqual(pts.filter((p) => jogs.some((j) => onSeg(p, j))), [], `span ${span}: nothing on a jog or its corners`);
    const st = stretches(B12.points, pts);
    assert.ok(Math.max(...st) <= Math.floor(span / G + 1e-9) * G + 1e-9, `span ${span}: longest stretch ${Math.max(...st)}`);
    assert.equal(overSpacedAlong([B12], pts, span).size, 0);
    assert.ok(pts.every((p) => onGrid(p.x) && onGrid(p.y)), "on the grid");
    // the core's two corners on the facade carry a support each
    for (const x of [6.875, 11.25]) assert.ok(pts.some((p) => p.x === x && p.y === 12.5), `span ${span}: the core's corner at ${x}`);
    // fewer than her 12, and no two closer than 1.25 m along the outline
    assert.ok(pts.length <= 12, `span ${span}: ${pts.length} supports`);
    assert.ok(Math.min(...st) >= 2 * G - 1e-9, `span ${span}: shortest stretch ${Math.min(...st)}`);
  }
  // 6.25 m: 11 supports, facing across the building at 1.25, 6.875, 11.25 and 15.625 m
  const six = spacedSupports([B12], [B12_CORE], 6.25, nextId);
  assert.equal(six.length, 11);
  const xs = (y: number) => six.filter((p) => Math.abs(p.y - y) < 1e-9).map((p) => p.x).sort((u, v) => u - v);
  assert.deepEqual(xs(12.5), [1.25, 6.875, 11.25, 15.625]);
  assert.deepEqual([...xs(0.625), ...xs(0), ...xs(1.25)].sort((u, v) => u - v), [1.25, 6.875, 11.25, 15.625]);
});

test("4 m: more supports, still none further apart than 3.75 m (the grid steps a 4 m span allows) along the facade", () => {
  const pts = spacedSupports([B12], [B12_CORE], 4, nextId);
  assert.ok(Math.max(...stretches(B12.points, pts)) <= 3.75 + 1e-9);
  assert.ok(pts.length > 11, `${pts.length}`);
  assert.equal(overSpacedAlong([B12], pts, 4).size, 0);
});

test("a plain rectangle: the supports face each other across the building, the gables carry their own, corners are not forced", () => {
  const rect = contour([[0, 0], [30, 0], [30, 12.5], [0, 12.5]]);
  for (const [k, span] of [[null, 6.25], [core([[12.5, 7.5], [17.5, 7.5], [17.5, 12.5], [12.5, 12.5]]), 6.25], [null, 4], [null, 5]] as [Shape | null, number][]) {
    const pts = spacedSupports([rect], k ? [k] : [], span, nextId);
    const xs = (y: number) => pts.filter((p) => Math.abs(p.y - y) < 1e-9).map((p) => p.x).sort((u, v) => u - v);
    const ys = (x: number) => pts.filter((p) => Math.abs(p.x - x) < 1e-9 && p.y > 1e-9 && p.y < 12.5 - 1e-9).map((p) => p.y).sort((u, v) => u - v);
    assert.deepEqual(xs(0), xs(12.5), `span ${span}, ${k ? "a core" : "no core"}: the same places on both long facades`);
    assert.ok(ys(0).length > 0 && ys(30).length > 0, "both gables carry supports");
    assert.ok(Math.max(...stretches(rect.points, pts)) <= Math.floor(span / G + 1e-9) * G + 1e-9);
  }
  // no core, 6.25 m: the row starts in the middle of the long facade; no support on any corner
  const none = spacedSupports([rect], [], 6.25, nextId);
  assert.ok(none.some((p) => p.x === 15 && p.y === 12.5), "the middle of the lower facade");
  assert.deepEqual(none.filter((p) => (p.x === 0 || p.x === 30) && (p.y === 0 || p.y === 12.5)), [], "no corner support");
  assert.equal(none.length, 14);
});

test("deterministic: the same outline, cores and span give the same supports, whatever the ids", () => {
  const a = spacedSupports([B12], [B12_CORE], 6.25, nextId);
  const b = spacedSupports([B12], [B12_CORE], 6.25, nextId);
  assert.deepEqual(at(a), at(b));
  // the ring may start at another corner or run the other way round
  const turned = contour([...B12.points.slice(3), ...B12.points.slice(0, 3)].map((p) => [p.x, p.y]));
  const reversed = contour([...B12.points].reverse().map((p) => [p.x, p.y]));
  assert.deepEqual(at(spacedSupports([turned], [B12_CORE], 6.25, nextId)), at(a));
  assert.deepEqual(at(spacedSupports([reversed], [B12_CORE], 6.25, nextId)), at(a));
});

test("even stops: whole grid steps, symmetric, never longer than the span", () => {
  assert.deepEqual(evenStops(6.25, 6.25), []);
  assert.deepEqual(evenStops(12.5, 6.25), [6.25]);
  assert.deepEqual(evenStops(6.875, 6.25), [3.125], "11 steps: 5 and 6");
  const s = evenStops(28.125, 6.25);
  const cuts = [0, ...s, 28.125];
  assert.ok(cuts.every((v, i) => i === 0 || v - cuts[i - 1] <= 6.25 + 1e-9));
  assert.ok(s.every(onGrid));
});

test("a support clicked or dragged on the plan lands on the outline, the gables included, on the grid", () => {
  assert.deepEqual(projectToOutline([B12], { x: -0.4, y: 5.1 })?.point, { x: 0, y: 5 }, "on the left gable");
  assert.deepEqual(projectToOutline([B12], { x: 7.1, y: -0.3 })?.point, { x: 6.875, y: 0 }, "on the bump");
  assert.equal(projectToOutline([], { x: 0, y: 0 }), null);
});

test("hand supports stay on a re-placement and the placed ones keep clear of them (IN93)", () => {
  const hand = { id: "h", x: 0, y: 5, by: "hand" } as SupportPoint;
  const b = { shapes: [B12, B12_CORE], supportPoints: [hand] };
  const out = placeSupportsKeeping(b, [hand], 6.25, nextId);
  assert.ok(out.includes(hand));
  assert.ok(out.every((p) => p === hand || Math.hypot(p.x - hand.x, p.y - hand.y) >= 1.25 - 1e-9), "none within two grid steps of it");
  assert.equal(overSpacedAlong([B12], out, 6.25).size, 0);
  // ids of supports standing where a placed one goes are kept
  const first = placeSupportsKeeping({ shapes: [B12, B12_CORE], supportPoints: [] }, [], 6.25, nextId);
  const again = placeSupportsKeeping({ shapes: [B12, B12_CORE], supportPoints: first }, [], 6.25, nextId);
  assert.deepEqual(again.map((p) => p.id).sort(), first.map((p) => p.id).sort());
});

test("the over-span check walks the outline around its corners: a long gable between two corner supports is too far", () => {
  const rect = contour([[0, 0], [30, 0], [30, 12.5], [0, 12.5]]);
  const pts = [{ id: "a", x: 0, y: 0 }, { id: "b", x: 0, y: 12.5 }, { id: "c", x: 6.25, y: 0 }];
  const over = overSpacedAlong([rect], pts, 6.25);
  assert.ok(over.has("a") && over.has("b"), "12.5 m down the gable");
});

/** The hook with `calls` made one per render (as tests/placeAll.test.ts), the changes it records for the undo. */
function run(calls: ((s: Building) => void)[], records: [BuildingInputs, BuildingInputs][]): Building {
  let last: Building | null = null;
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
  return last as unknown as Building;
}

test("an outline edited on the plan places the supports again: none left on the old edge, the hand ones still on the facade kept, one undo step (H365's case)", () => {
  const base: BuildingInputs = JSON.parse(readFileSync(new URL("./fixtures/building_261201_B2.json", import.meta.url), "utf8"));
  const placed = spacedSupports([B12], [B12_CORE], 6.25, nextId);
  const handOn = { id: "hand-on", x: 3.75, y: 0.625, by: "hand" } as SupportPoint;      // on the upper facade, stays on it
  const handOff = { id: "hand-off", x: 8.125, y: 0, by: "hand" } as SupportPoint;       // on the bump, which goes
  const b: BuildingInputs = { ...base, shapes: [B12, B12_CORE], supportPoints: [...placed, handOn, handOff], params: { offset: 0, cores: 1, supports: { span: 6.25 }, coreSize: { width: 4.375, depth: 5 } } };
  // the bump's top edge lined up with the facade beside it (H365: scratch/H365/proof/3_top_bump_aligned.png)
  const flat = P([[0, 0.625], [6.25, 0.625], [6.25, 0.625], [9.375, 0.625], [9.375, 1.25], [15.625, 1.25], [15.625, 12.5], [0.625, 12.5], [0.625, 10], [0, 10]]);
  const records: [BuildingInputs, BuildingInputs][] = [];
  const r = run([(s) => s.load(b), () => records.splice(0), (s) => s.onUpdateShape("c", flat)], records);
  assert.equal(records.length, 1, "one change: the outline and its supports together");
  assert.deepEqual(records[0][0].supportPoints, b.supportPoints, "Ctrl+Z brings the old supports back with the old outline");
  const after = r.building.supportPoints;
  const outline = r.building.shapes.find((x) => x.kind === "contour")!;
  assert.ok(after.every((p) => projectToOutline([outline], p)!.distance < 1e-6), "every support on the new outline");
  assert.ok(after.some((p) => p.id === "hand-on" && p.x === 3.75 && p.y === 0.625), "the hand support still on the facade stays");
  assert.ok(!after.some((p) => p.id === "hand-off"), "the hand support on the removed bump goes");
  assert.equal(overSpacedAlong([outline], after, 6.25).size, 0);
  assert.equal(r.overSpacedIds.size, 0, "the page marks none red");
});

// 2026-12-10: "the supports are placed outside the outline, this should not be possible, if outline is adjusted
// support should update" (a 13.12 m deep row of supports around a 8.75 m deep plan)
test("no change of the building leaves a support off the outline: a group move of the outline and its core without the supports places them again", () => {
  const base: BuildingInputs = JSON.parse(readFileSync(new URL("./fixtures/building_261201_B2.json", import.meta.url), "utf8"));
  const placed = spacedSupports([B12], [B12_CORE], 6.25, nextId);
  const b: BuildingInputs = { ...base, shapes: [B12, B12_CORE], supportPoints: placed, params: { offset: 0, cores: 1, supports: { span: 6.25 }, coreSize: { width: 4.375, depth: 5 } } };
  const records: [BuildingInputs, BuildingInputs][] = [];
  const r = run([(s) => s.load(b), () => records.splice(0), (s) => s.setBuilding((x) => moveGroup(x, ["c", "k"], { x: 1.25, y: 2.5 }, [B12]))], records);
  assert.equal(records.length, 1, "one change: the move and its supports together");
  const outline = r.building.shapes.find((x) => x.kind === "contour")!;
  assert.ok(r.building.supportPoints.length > 0);
  assert.ok(r.building.supportPoints.every((p) => projectToOutline([outline], p)!.distance < 1e-6), "every support on the moved outline");
  assert.equal(supportsOffOutline(r.building).length, 0);
});

test("supportsOnOutline leaves a building whose supports all stand on the outline as it is (the same object)", () => {
  const base: BuildingInputs = JSON.parse(readFileSync(new URL("./fixtures/building_261201_B2.json", import.meta.url), "utf8"));
  const b: BuildingInputs = { ...base, shapes: [B12, B12_CORE], supportPoints: spacedSupports([B12], [B12_CORE], 6.25, nextId) };
  assert.equal(supportsOnOutline(b, nextId), b);
  const off: BuildingInputs = { ...b, supportPoints: [...b.supportPoints, { id: "far", x: 3, y: -4 }] };
  const fixed = supportsOnOutline(off, nextId);
  assert.notEqual(fixed, off);
  assert.ok(!fixed.supportPoints.some((p) => p.id === "far"));
  assert.equal(supportsOffOutline(fixed).length, 0);
  assert.deepEqual(supportsOnOutline({ ...off, shapes: [B12_CORE] }, nextId).supportPoints, [], "no outline, no supports");
});

test("a project saved with supports off the outline: the Supports section is not set, so nothing runs, and says how to fix it", () => {
  const base: BuildingInputs = JSON.parse(readFileSync(new URL("./fixtures/building_261201_B2.json", import.meta.url), "utf8"));
  const b: BuildingInputs = { ...base, shapes: [B12, B12_CORE], supportPoints: [...spacedSupports([B12], [B12_CORE], 6.25, nextId), { id: "far", x: 3, y: -4 }] };
  const items = toolItems(b, prepare(b));
  const sup = items.find((i) => i.id === "supports")!;
  assert.equal(sup.done, false);
  assert.match(sup.value, /^1 of \d+ outside the outline: \+ Add, Supports places them again$/);
  const ok = toolItems({ ...b, supportPoints: b.supportPoints.filter((p) => p.id !== "far") }, prepare(b)).find((i) => i.id === "supports")!;
  assert.equal(ok.done, true);
});
