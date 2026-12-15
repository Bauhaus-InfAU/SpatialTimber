// A measure's range (ui/src/range.tsx) and its brushing in 3D (storeys3d/model.ts buildLevel with a range).
import { test } from "node:test";
import assert from "node:assert/strict";
import { binSeries, inRange, loadInRange, utilRangeSpec } from "../src/range";
import { LOOKS_3D, buildLevel } from "../src/storeys3d/model";
import type { LoadStorey } from "../src/planLoad";

const st: LoadStorey = {
  slab: [{ x: 0, y: 0, util: 0.2 }, { x: 0.625, y: 0, util: 0.6 }, { x: 1.25, y: 0, util: 1.3 }, { x: 1.875, y: 0, util: 0.65, excluded: true }],
  walls: [
    { a: [0, 0], b: [4, 0], kind: "outline", load_bearing: true, util: 0.55 },
    { a: [0, 0], b: [0, 2], kind: "interior", load_bearing: true, util: 0.1 },
    { a: [0, 2], b: [4, 2], kind: "interior", load_bearing: false, util: null },
  ],
};

test("inRange: no range takes everything, no value nothing, an open upper end (Infinity) takes everything above", () => {
  assert.equal(inRange(0.3, null), true);
  assert.equal(inRange(null, [0, 1]), false);
  assert.equal(inRange(0.5, [0.5, 0.7]), true);
  assert.equal(inRange(0.71, [0.5, 0.7]), false);
  assert.equal(inRange(4.2, [1, Infinity]), true);
});

test("binSeries: weights per bin, values past the ends in the end bins, pre-binned counts kept", () => {
  assert.deepEqual(binSeries({ label: "a", values: [0, 0.74, 0.76, 2, -1], weights: [1, 2, 3, 4, 5] }, [0, 1.5], 2), [1 + 2 + 5, 3 + 4]);
  assert.deepEqual(binSeries({ label: "b", counts: [1, 2] }, [0, 1], 3), [1, 2, 0]);
});

test("loadInRange: carrying wall metres, counted slab m², the levels touched", () => {
  const r = loadInRange([st, { slab: [], walls: [] }], [0.5, 0.7]);
  assert.equal(r.wallM, 4);
  assert.equal(r.slabM2, 0.625 * 0.625);
  assert.deepEqual(r.levels, [0]);
});

test("utilRangeSpec: utilisation from 0 to 150+, slab area and wall length as the two series", () => {
  const s = utilRangeSpec([st], null, () => undefined, 0.9);
  assert.deepEqual(s.domain, [0, 1.5]);
  assert.equal(s.series?.length, 2);
  assert.equal(s.series?.[0].values?.length, 3, "the excluded cell is not counted");
  assert.equal(s.series?.[1].values?.length, 2, "only carrying walls");
});

test("3D with a range: cells in it in colour in every look, walls outside grey, in it as usual", () => {
  const cols = { white: "#ffffff", light: "#888888" };
  const L = buildLevel(st, 0, 3, LOOKS_3D.walls, cols, [0.5, 0.7]);
  assert.equal(L.cells.pos.length, 6 * 3, "the 0.6 cell shows even in look C");
  assert.equal(L.hatchCells.pos.length, 0);
  assert.equal(L.out.pos.length, 30 * 3, "the 0.1 wall is outside");
  assert.equal(L.walls.pos.length, 30 * 3, "the 0.55 wall keeps its colour");
  const O = buildLevel(st, 0, 3, LOOKS_3D.walls, cols, [1, Infinity]);
  assert.equal(O.hatchCells.pos.length, 6 * 3, "over capacity in range stays hatched");
});

test("binSeries on a reversed domain: fewer is better, the high values in the first bins", () => {
  assert.deepEqual(binSeries({ label: "walk", values: [0, 6, 5.9] }, [6, 0], 2), [2, 1]);
});

test("tickLabels: the limit stays and an end label that would touch it is left out", async () => {
  const { tickLabels } = await import("../src/range");
  const W = 300, X = (v: number) => (v / 100) * W;
  const got = tickLabels([{ v: 0 }, { v: 50 }, { v: 90, label: "90 limit", strong: true }, { v: 100 }], X, W, (v) => String(v));
  assert.deepEqual(got.map((t) => t.text), ["0", "50", "90 limit"]);
  const apart = tickLabels([{ v: 0 }, { v: 50, label: "50 limit", strong: true }, { v: 100 }], X, W, (v) => String(v));
  assert.deepEqual(apart.map((t) => t.text), ["0", "50 limit", "100"]);
});
