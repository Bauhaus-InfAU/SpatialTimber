// The 3D storeys' geometry (ui/src/storeys3d/model.ts): boxes, which cells and walls go where in each look, tags.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOOKS_3D, STOREYS_3D, buildLevel, levelY, wallBox } from "../src/storeys3d/model";
import type { Tris } from "../src/storeys3d/model";
import { UTIL_OVER_HATCH, utilColour } from "../src/planLoad";
import type { LoadStorey } from "../src/planLoad";

const cols = { white: "#FBFAF7", light: "#C9C4B8" };
const storey: LoadStorey = {
  slab: [{ x: 0, y: 0, util: 0.3 }, { x: 0.625, y: 0, util: 1.2 }, { x: 1.25, y: 0, util: 0.7 }, { x: 1.875, y: 0, util: null }, { x: 2.5, y: 0, util: 0.9, excluded: true }],
  walls: [
    { a: [0, 0], b: [5, 0], kind: "outline", load_bearing: true, util: 0.5 },
    { a: [2.5, 0], b: [2.5, 3], kind: "interior", load_bearing: true, util: 1.1 },
    { a: [0, 3], b: [5, 3], kind: "interior", load_bearing: false, util: null },
    { a: [5, 0], b: [5, 3], kind: "outline", load_bearing: true, util: null },
  ],
};

test("a wall box is four sides and a top, two triangles each, y up and the plan's y turned", () => {
  const t: Tris = { pos: [], col: [], uv: [] };
  wallBox(t, [0, 0], [4, 0], 0.2, 0, 2.7, "#123456", true);
  assert.equal(t.pos.length, 5 * 6 * 3);
  assert.equal(t.col.length, 30);
  assert.equal(t.uv.length, 30 * 2);
  const ys = t.pos.filter((_, i) => i % 3 === 1), zs = t.pos.filter((_, i) => i % 3 === 2);
  assert.equal(Math.min(...ys), 0);
  assert.equal(Math.max(...ys), 2.7);
  assert.ok(zs.every((z) => Math.abs(z) <= 0.1 + 1e-9), "a wall along x stays within its half thickness of z = 0");
});

test("look C (walls): only cells over capacity on the slab, hatched; walls in the ramp, over capacity hatched, no value white", () => {
  const L = buildLevel(storey, 0, 3, LOOKS_3D.walls, cols);
  assert.equal(L.cells.pos.length, 0);
  assert.equal(L.hatchCells.pos.length, 6 * 3, "one cell over capacity");
  assert.ok(L.hatchCells.col.every((c) => c === UTIL_OVER_HATCH.fill));
  assert.equal(L.hatchWalls.pos.length, 30 * 3, "one wall over capacity");
  assert.equal(L.walls.pos.length, 2 * 30 * 3, "the outline wall and the one without a value");
  assert.ok(L.walls.col.includes(utilColour(0.5)));
  assert.ok(L.walls.col.includes(cols.white), "a wall without a value is a white model wall (deflection view)");
  assert.equal(L.light.pos.length, 30 * 3, "the wall that does not carry");
});

test("look A (load): every counted cell coloured, excluded and empty cells left out", () => {
  const L = buildLevel(storey, 0, 3, LOOKS_3D.load, cols);
  assert.equal(L.cells.pos.length, 2 * 6 * 3);
  assert.equal(L.hatchCells.pos.length, 6 * 3);
});

test("no hatch at or under 1.0 (the deflection view passes 0 to 1)", () => {
  const L = buildLevel({ slab: [{ x: 0, y: 0, util: 1.0 }], walls: [{ a: [0, 0], b: [1, 0], kind: "interior", load_bearing: true, util: 1.0 }] }, 0, 3, LOOKS_3D.load, cols);
  assert.equal(L.hatchCells.pos.length + L.hatchWalls.pos.length, 0);
});

test("look D (x-ray): walls as lines, cells only from the threshold", () => {
  const L = buildLevel(storey, 0, 3, LOOKS_3D.xray, cols);
  assert.equal(L.walls.pos.length + L.hatchWalls.pos.length, 0);
  assert.equal(L.lines.length, 3 * 2, "three carrying walls, top and bottom");
  assert.equal(L.cells.pos.length, 6 * 3, "0.7 shows, 0.3 does not");
});

test("levels stack by the storey height, exploded adds the gap", () => {
  assert.equal(levelY(2, 3, 0), 6);
  assert.equal(levelY(2, 3, 1), 6 + 2 * STOREYS_3D.gap);
});

test("a core: the shaft's four sides, steps rising along the walking line to the next slab, the opening's ring", async () => {
  const { buildCore } = await import("../src/storeys3d/model");
  const c = buildCore({ x: 0, y: 0, w: 5, h: 6.25, entry: "top" }, 3, { shaft: "#888888", tread: "#ffffff", riser: "#888888" });
  assert.equal(c.shaft.pos.length, 4 * 6 * 3);
  assert.ok(c.steps.pos.length > 0);
  const ys = c.steps.pos.filter((_, i) => i % 3 === 1);
  assert.ok(Math.min(...ys) >= 0 && Math.max(...ys) <= 3 + 1e-9, "the steps stay between the two slabs");
  assert.ok(Math.max(...ys) > 2, "and climb most of the storey");
  assert.equal(c.ring.length, 5);
  assert.deepEqual(c.ring[2].slice(0, 1).concat(c.ring[2][2]), [5, 6.25], "the ring in the canvas frame: z is the canvas's y");
});

test("a core without risers (style A, flat card): treads only, half the quads, every one level", async () => {
  const { buildCore } = await import("../src/storeys3d/model");
  const at = { x: 0, y: 0, w: 5, h: 6.25, entry: "top" as const }, col = { shaft: "#888888", tread: "#ffffff", riser: "#888888" };
  const full = buildCore(at, 3, col), flat = buildCore(at, 3, col, { risers: false });
  assert.equal(flat.steps.pos.length * 2, full.steps.pos.length);
  for (let i = 0; i < flat.steps.pos.length; i += 18) {
    const ys = [1, 4, 7, 10, 13, 16].map((k) => flat.steps.pos[i + k]);
    assert.ok(Math.max(...ys) - Math.min(...ys) < 1e-9, "a tread is flat");
  }
});

test("a core's landings (asked): the floor landing at the storey's level, the turn landing part way up, each flat", async () => {
  const { buildCore, STOREYS_3D: S } = await import("../src/storeys3d/model");
  const col = { shaft: "#888888", tread: "#ffffff", riser: "#888888", floor: "#fefefe" };
  for (const at of [{ x: 0, y: 0, w: 5, h: 6.25, entry: "top" as const, type: "stair-wrap" as const }, { x: 0, y: 0, w: 5.625, h: 3.125, entry: "bottom" as const, type: "twin-lift" as const }]) {
    assert.equal(buildCore(at, 3, col).landings.pos.length, 0, "none unless asked");
    const l = buildCore(at, 3, col, { landings: true }).landings;
    assert.equal(l.pos.length, 2 * 18, `${at.type}: two landings`);
    const level = (k: number) => [1, 4, 7, 10, 13, 16].map((j) => l.pos[k * 18 + j]);
    const zs = [0, 1].map(level);
    for (const z of zs) assert.ok(Math.max(...z) - Math.min(...z) < 1e-9, "flat");
    assert.ok(Math.abs(zs[0][0] - S.lift) < 1e-9, "the floor landing at the storey's level");
    assert.ok(zs[1][0] > 0.3 && zs[1][0] < 2.7, `the turn landing part way up (${zs[1][0]})`);
    assert.equal(l.col[0], "#fefefe");
  }
});
