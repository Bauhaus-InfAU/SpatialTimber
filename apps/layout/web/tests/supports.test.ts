import test from "node:test";
import assert from "node:assert/strict";
import { carrySupports, sideOf, snapToFacade, suggestSupports } from "../src/supports";
import type { Outline } from "../src/supports";

// The four starting outlines (corners in metres, a kind per side) and the points the training rule gave them in the
// validity comparison with and without support points (the Python version of the same rule).
const SHAPES: [string, Outline, number[][]][] = [
  ["deep", { points: [[0, 0], [8.125, 0], [8.125, 13.75], [0, 13.75]], kinds: ["facade", "party", "facade", "facade"] } as Outline,
    [[3.75, 0], [4.375, 13.75], [0, 9.375], [0, 4.375]]],
  ["wide", { points: [[0, 0], [11.25, 0], [11.25, 7.5], [0, 7.5]], kinds: ["facade", "party", "party", "party"] } as Outline,
    [[3.75, 0], [7.5, 0]]],
  ["corner", { points: [[0, 0], [10, 0], [10, 6.25], [5, 6.25], [5, 11.25], [0, 11.25]], kinds: ["facade", "facade", "party", "party", "facade", "facade"] } as Outline,
    [[5, 0], [10, 3.125], [2.5, 11.25], [0, 7.5], [0, 3.75]]],
  ["small", { points: [[0, 0], [6.25, 0], [6.25, 8.75], [0, 8.75]], kinds: ["facade", "party", "party", "facade"] } as Outline,
    [[3.125, 0], [0, 4.375]]],
];

for (const [name, o, want] of SHAPES) {
  test(`Suggest on ${name} gives the comparison's points`, () => {
    assert.deepEqual(suggestSupports(o), want);
  });
  test(`Suggest on ${name}: every point inside an outer wall, on the grid`, () => {
    for (const p of suggestSupports(o)) {
      assert.ok(sideOf(o, p) >= 0, `${p} not inside an outer wall`);
      for (const c of p) assert.ok(Math.abs(c / 0.625 - Math.round(c / 0.625)) < 1e-6, `${p} off the grid`);
    }
  });
}

test("Suggest gives nothing when no outer wall reaches 2.5 m", () => {
  const o = { points: [[0, 0], [2.5 - 0.625, 0], [1.875, 9], [0, 9]], kinds: ["facade", "party", "party", "party"] } as Outline;
  assert.deepEqual(suggestSupports(o), []);
});

test("a point on a stretched wall keeps its relative place", () => {
  const prev: Outline = { ...SHAPES[1][1], supports: [[3.75, 0]] };
  const next = { ...prev, points: [[0, 0], [15, 0], [15, 7.5], [0, 7.5]] } as Outline;
  assert.deepEqual(carrySupports(prev, next), [[5, 0]]);
});

test("a point whose wall becomes an inner wall is dropped", () => {
  const prev: Outline = { ...SHAPES[1][1], supports: [[3.75, 0]] };
  const next = { ...prev, kinds: ["party", "party", "party", "party"] } as Outline;
  assert.equal(carrySupports(prev, next), undefined);
});

test("snapping finds the nearest grid point inside an outer wall", () => {
  assert.deepEqual(snapToFacade(SHAPES[1][1], [3.8, 0.3]), [3.75, 0]);
});
