// The studio on ui's shared rules for cores (decision H22, @spatialtimber/ui building/cores.ts): the rules themselves are
// tested in ui; here what the studio does with them. On an L (the project lead's rule) the first core stands at the knee,
// against the shorter inner facade with its end at the inner corner, the others on the inner facades, alternating legs,
// in every orientation and mirror, with the studio's words; "Rotate 90°" in a core's menu turns a core by ui's
// coreRotated (a core on the outline keeps its face on its facade, a loose one turns about its centre), refused with the
// reason in the menu's words, one step of the one undo, adjusted by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement, useState } from "react";
import { renderToString } from "react-dom/server";
import type { Point2D, Shape } from "../src/building/her";
import { DEFAULT_PROGRAM, DEFAULT_TYPES, coreFrame, corePlan, toWorld } from "../src/building/her";
import { coreAreaInside } from "../src/building/model";
import type { BuildingInputs } from "../src/building/model";
import { END_CLEAR, coreFacade, placeCores, placedWords, placementWord } from "../src/site/cores";
import { byOf, placeChain } from "../src/site/chain";
import { placeAgainWords } from "../src/site/SelectionBar";
import { coreRotateEdit } from "../src/studio/coreMenu";
import { layerRow } from "../src/studio/buildingLayers";
import { useBuilding } from "../src/ui/useBuilding";
import type { Building } from "../src/ui/useBuilding";
import { CoreMenu } from "../src/ui/CoreMenu";

const G = 0.625;
const D = 13.75;
const P = (pts: [number, number][]): Point2D[] => pts.map(([x, y]) => ({ x, y }));
const rect = (x0: number, y0: number, x1: number, y1: number) => P([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
const onGrid = (v: number) => Math.abs(v / G - Math.round(v / G)) < 1e-6;
const box = (pts: readonly Point2D[]) => ({ x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), y1: Math.max(...pts.map((p) => p.y)) });
const cores = (b: BuildingInputs) => b.shapes.filter((s) => s.kind === "core");
const SIZE = { size: { width: 5, depth: 6.25 } };

/** The L of the research (local/scratch/lshape_research): leg A 40 x 13.75 along x, leg B 30 x 13.75 along y, the
 *  reflex corner at (13.75, 13.75); its inner facades 26.25 m (leg A, y = 13.75) and 16.25 m (leg B, x = 13.75). */
const L0 = P([[0, 0], [40, 0], [40, D], [D, D], [D, 30], [0, 30]]);
/** The eight orientations: turned by 0, 90, 180, 270 degrees, and each mirrored (a mirror reverses the ring's turn). */
const ORIENT: [string, (p: Point2D) => Point2D][] = [
  ["as drawn", (p) => p],
  ["turned 90", (p) => ({ x: -p.y, y: p.x })],
  ["turned 180", (p) => ({ x: -p.x, y: -p.y })],
  ["turned 270", (p) => ({ x: p.y, y: -p.x })],
  ["mirrored", (p) => ({ x: -p.x, y: p.y })],
  ["mirrored, turned 90", (p) => ({ x: -p.y, y: -p.x })],
  ["mirrored, turned 180", (p) => ({ x: p.x, y: -p.y })],
  ["mirrored, turned 270", (p) => ({ x: p.y, y: p.x })],
];
const z = (v: number) => v + 0;
const moved = (f: (p: Point2D) => Point2D, pts: readonly Point2D[]) => pts.map((p) => { const q = f(p); return { x: z(q.x), y: z(q.y) }; });

function building(ring: Point2D[], n: number, type: "stair-wrap" | "twin-lift" = "stair-wrap", extra: Partial<BuildingInputs> = {}): BuildingInputs {
  return {
    shapes: [{ id: "c0", kind: "contour", name: "Contour 1", points: ring }, ...Array.from({ length: n }, (_, i): Shape => ({ id: `k${i + 1}`, kind: "core", name: `Core ${i + 1}`, points: rect(500, 500, 505, 506.25), coreType: type }))],
    supportPoints: [],
    types: DEFAULT_TYPES.map((t) => ({ ...t })),
    program: { ...DEFAULT_PROGRAM, floors: 3 },
    diversifyFloors: false,
    ...extra,
  };
}

/** The knee core and the core on the other leg, as drawn. */
const KNEE = { x0: 7.5, x1: 13.75, y0: 13.75, y1: 18.75 };
const OTHER = { x0: 24.375, x1: 29.375, y0: 7.5, y1: 13.75 };

test("an L: the first core at the knee (the shorter inner facade, its end at the inner corner), the second on the other leg, in all eight orientations", () => {
  const base = placeCores(building(L0, 2), SIZE);
  assert.deepEqual(cores(base.building).map((k) => box(k.points)), [KNEE, OTHER]);
  assert.deepEqual(base.facade, { side: "right", why: "inner", facing: null });
  for (const [name, f] of ORIENT) {
    const ring = moved(f, L0);
    const r = placeCores(building(ring, 2), SIZE);
    assert.deepEqual([r.placed, r.dropped, r.facade?.why], [2, 0, "inner"], name);
    // the same places in every orientation: the as-drawn places carried over, in the same order
    assert.deepEqual(cores(r.building).map((k) => box(k.points)), cores(base.building).map((k) => box(moved(f, k.points))), `${name}: the as-drawn places, turned and mirrored`);
    for (const k of cores(r.building)) {
      const q = box(k.points);
      assert.ok([q.x0, q.x1, q.y0, q.y1].every(onGrid), `${name}, ${k.name}: on the grid`);
      assert.ok(coreAreaInside([{ id: "", kind: "contour", name: "", points: ring }], [k]) >= 31.25 * 0.999, `${name}, ${k.name}: inside`);
      // her frame reads a facade for the core: the stair is laid out toward it
      const fr = coreFrame(k, [{ id: "", kind: "contour", name: "", points: ring }])!;
      assert.deepEqual([fr.width, fr.depth].map((v) => Math.round(v * 1e4) / 1e4), [5, 6.25], `${name}, ${k.name}: her frame 5 wide, 6.25 deep`);
    }
  }
  // the other leg's core one apartment clear of the inner corner and of the far end
  assert.ok(OTHER.x0 - D >= END_CLEAR - 1e-9 && 40 - OTHER.x1 >= END_CLEAR - 1e-9);
  assert.equal(placedWords(base), "the 2 cores on the inner facades of the L, the first at its inner corner");
});

test("an L: one core at the knee; asking 3 gives 3 (the knee leg has no room for a second, so the third goes to the long leg too); asking 4 leaves 1 out; the north does not move them", () => {
  const one = placeCores(building(L0, 1), SIZE);
  assert.deepEqual(cores(one.building).map((k) => box(k.points)), [KNEE]);
  assert.equal(placedWords(one), "the core at the inner corner of the L");
  const three = placeCores(building(L0, 3), SIZE);
  assert.deepEqual([three.placed, three.dropped], [3, 0]);
  const ks = cores(three.building);
  assert.deepEqual(ks.map((k) => k.name), ["Core 1", "Core 2", "Core 3"]);
  assert.deepEqual(box(ks[0].points), KNEE, "core 1 at the knee");
  const long = ks.slice(1).map((k) => box(k.points)).sort((a, b) => a.x0 - b.x0);
  for (const q of long) assert.deepEqual([q.y0, q.y1, q.x1 - q.x0], [7.5, D, 5], "cores 2 and 3 on the long leg's inner facade");
  // an apartment clear of the inner corner, between the two, and of the far end
  assert.ok(long[0].x0 - D >= END_CLEAR - 1e-9 && long[1].x0 - long[0].x1 >= END_CLEAR - 1e-9 && 40 - long[1].x1 >= END_CLEAR - 1e-9);
  assert.equal(placedWords(three), "the 3 cores on the inner facades of the L, the first at its inner corner");
  const four = placeCores(building(L0, 4), SIZE);
  assert.deepEqual([four.placed, four.dropped], [3, 1]);
  for (const north of [0, 90, 180, 270, 317.68]) {
    const r = placeCores(building(L0, 2, "stair-wrap", { site: { northDeg: north } as never }), SIZE);
    assert.deepEqual(cores(r.building).map((k) => box(k.points)), [KNEE, OTHER], `north ${north}`);
    assert.equal(r.facade?.why, "inner");
  }
});

test("an L in the studio's words: the facade, the Cores layer, the bar; the chain places the cores so, the supports with them", () => {
  assert.equal(coreFacade(L0, [], 0)?.why, "inner");
  assert.equal(coreFacade(rect(0, 0, 40, D), [], null)?.why, "today");
  const two = placeCores(building(L0, 2), SIZE).building;
  assert.equal(placementWord(two), "inner facades");
  assert.equal(placeAgainWords(two), "Place all on the inner facades");
  assert.equal(placementWord(building(rect(0, 0, 40, D), 2)), "least sun");
  const chained = placeChain({ ...building(L0, 2), params: { offset: 0, cores: 2, supports: { span: 6.25 }, coreSize: { width: 5, depth: 6.25 }, coreType: "stair-wrap" } }, "cores", { nextId: (p) => `${p}-${Math.random()}` }).building;
  assert.deepEqual(cores(chained).map((k) => box(k.points)), [KNEE, OTHER], "placed by the chain");
  assert.ok(chained.supportPoints.length > 0, "the supports placed with them");
  assert.match(layerRow("cores", chained, { red: 0 } as never).value, /^2 · inner facades$/);
});

// ── the turn ──

const contour = (ring: Point2D[]): Shape => ({ id: "c0", kind: "contour", name: "Contour 1", points: ring });
const dims = (pts: readonly Point2D[]) => { const q = box(pts); return [q.x1 - q.x0, q.y1 - q.y0]; };
const withCores = (ring: Point2D[], ks: Point2D[][], type: "stair-wrap" | "twin-lift" = "stair-wrap"): BuildingInputs => {
  const b = building(ring, 0);
  return { ...b, shapes: [...b.shapes, ...ks.map((points, i): Shape => ({ id: `k${i + 1}`, kind: "core", name: `Core ${i + 1}`, points, coreType: type }))] };
};
const turned = (b: BuildingInputs, id = "k1") => {
  const e = coreRotateEdit(b, id);
  assert.ok(!("refuse" in e), JSON.stringify(e));
  return "refuse" in e ? [] : e.points;
};
const swapIn = (b: BuildingInputs, id: string, points: Point2D[]): BuildingInputs => ({ ...b, shapes: b.shapes.map((s) => (s.id === id ? { ...s, points } : s)) });

test("a core on the facade turns and keeps its face on the facade, its middle along it; turned again it is back; her frame lays the stair in it", () => {
  const ring = rect(0, 0, 40, D);
  // Type 1 on the lower facade: 6.25 m along it, 5 m deep, the face at y = 13.75, the middle at x = 20 kept
  const k = rect(17.5, D - 6.25, 22.5, D);
  const b = withCores(ring, [k]);
  const r = turned(b);
  assert.deepEqual(box(r), { x0: 16.875, x1: 23.125, y0: D - 5, y1: D });
  assert.deepEqual(box(turned(swapIn(b, "k1", r))), box(k), "turned again: back where it was");
  const t: Shape = { id: "k", kind: "core", name: "Core 1", points: r, coreType: "stair-wrap" };
  const f = coreFrame(t, [contour(ring)])!;
  assert.deepEqual([f.width, f.depth, f.fv.x + 0, f.fv.y], [6.25, 5, 0, 1], "her frame: the facade below, 6.25 wide, 5 deep");
  const plan = corePlan(t, [contour(ring)]);
  assert.ok(plan && plan.elements.length > 0, "her stair is drawn");
  const q = box(r);
  for (const e of plan!.elements) for (const p of e.points) {
    const w = toWorld(plan!.frame, p.u, p.v);
    assert.ok(w.x >= q.x0 - 1e-6 && w.x <= q.x1 + 1e-6 && w.y >= q.y0 - 1e-6 && w.y <= q.y1 + 1e-6, `${e.kind} inside the turned core`);
  }
  // the upper facade, a side facade (x), Type 2, and the knee core of the L on its inner facade
  assert.deepEqual(box(turned(withCores(ring, [rect(17.5, 0, 22.5, 6.25)]))), { x0: 16.875, x1: 23.125, y0: 0, y1: 5 });
  assert.deepEqual(box(turned(withCores(rect(0, 0, D, 40), [rect(0, 10, 6.25, 15)]))), { x0: 0, x1: 5, y0: 9.375, y1: 15.625 });
  assert.deepEqual(box(turned(withCores(ring, [rect(17.5, D - 3.125, 23.125, D)], "twin-lift"))), { x0: 18.75, x1: 21.875, y0: D - 5.625, y1: D });
  const knee = turned(placeCores(building(L0, 2), SIZE).building);
  assert.deepEqual(box(knee), { x0: 8.75, x1: D, y0: 13.125, y1: 19.375 }, "the knee core keeps its face on the inner facade x = 13.75");
});

test("a loose core turns about its centre; a turn that cannot fit or hits another core is refused with the reason; a square one too", () => {
  const ring = rect(0, 0, 40, 20);
  const k = rect(10, 5, 15, 11.25);
  const r = turned(withCores(ring, [k]));
  assert.deepEqual(box(r), { x0: 9.375, x1: 15.625, y0: 5.625, y1: 10.625 }, "the centre (12.5, 8.125) kept, the sides swapped");
  assert.deepEqual(dims(r), [6.25, 5]);
  assert.deepEqual(coreRotateEdit(withCores(rect(0, 0, 30, 6.25), [rect(10, 0, 20, 5)]), "k1"), { refuse: "Core 1 turned by 90° would reach outside the outline: not changed" });
  assert.deepEqual(coreRotateEdit(withCores(ring, [k, rect(15, 5, 20, 11.25), rect(5, 5, 10, 11.25)]), "k1"), { refuse: "Core 1 turned by 90° would overlap Core 2: not changed" });
  assert.deepEqual(coreRotateEdit(withCores(ring, [rect(10, 5, 15, 10)]), "k1"), { refuse: "Core 1 is square: turning it changes nothing" });
  assert.deepEqual(coreRotateEdit(withCores(ring, [P([[10, 5], [15, 6], [14, 11], [9, 10]])]), "k1"), { refuse: "Core 1 is not an upright rectangle: it cannot be turned" });
  assert.deepEqual(coreRotateEdit(withCores(ring, [k]), "nope"), { refuse: "No such core" });
});

test("Rotate 90° in the core's menu: one step of the one undo, adjusted by hand; the entry is in the menu", () => {
  const records: [BuildingInputs, BuildingInputs][] = [];
  let last: Building | null = null;
  const b0 = placeCores(building(L0, 2), SIZE).building;
  const k1 = cores(b0)[1];
  const e = coreRotateEdit(b0, k1.id);
  assert.ok(!("refuse" in e), JSON.stringify(e));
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
    const k = cores(s.building).find((c) => c.id === k1.id);
    return k ? createElement(CoreMenu, { s, core: k, svg: { current: null }, dy: 0, onClose: () => undefined, say: () => undefined }) : null;
  }
  const html = renderToString(createElement(Probe));
  const s = last as unknown as Building;
  const k = cores(s.building).find((c) => c.id === k1.id)!;
  assert.deepEqual(box(k.points), box(e.points));
  assert.deepEqual(box(k.points), { x0: 23.75, x1: 30, y0: 8.75, y1: D }, "turned: 6.25 m along the inner facade, its face on it");
  assert.equal(byOf(k as never), "hand", "adjusted by hand");
  assert.equal(records.length, 1, "one step of the undo");
  assert.deepEqual(box(cores(records[0][0]).find((c) => c.id === k1.id)!.points), box(k1.points), "undo brings the core back as it was");
  assert.match(html, />Rotate 90°</);
  assert.match(html, /title="Turn Core 2 by 90°, a core on the outline keeping its face on its facade \(Ctrl\+Z turns it back\)"/);
});
