import test from "node:test";
import assert from "node:assert/strict";
import { PRESETS, buildingOf, floorDy } from "@spatialtimber/ui/building";
import type { Pt } from "@spatialtimber/ui";
import { G, addPiece, canvasBox, coreBoxes, cutOut, inCore, levelAt, requestOf, toCanvas, wallFrom, wallsInside, words } from "../src/model";
import type { Wall } from "../src/api";

// The page's own logic (src/model.ts): the question for the structure service, the plans' frame, the walls.
const slab = PRESETS.find((p) => p.key === "slab")!;

test("the start building asks the service with its outline, floors, supports and cores", () => {
  const b = buildingOf(slab), r = requestOf(b, slab.floors);
  assert.equal(r.floors, 3);
  assert.equal(r.outline.length, b.outline.points.length);
  assert.equal(r.supports.length, b.columns.length);
  assert.equal(r.cores.length, b.cores.length);
  assert.ok(r.cores.length >= 1, "the slab preset has cores");
});

test("a slab cell inside a core is known as such, one outside is not", () => {
  const boxes = coreBoxes(buildingOf(slab)), c = boxes[0];
  assert.ok(inCore(boxes, c.x0, c.y0));
  assert.ok(!inCore(boxes, c.x1, c.y0), "the cell right of the core");
});

test("a drawn wall snaps to the grid and runs along its longer direction, a before b", () => {
  assert.deepEqual(wallFrom(1, [5.1, 2.0], [0.2, 2.4]), { storey: 1, a: [0, 1.875], b: [5, 1.875] });
  assert.deepEqual(wallFrom(0, [3.0, 9.0], [3.3, 1.0]), { storey: 0, a: [3.125, 1.25], b: [3.125, 8.75] });
  assert.equal(wallFrom(0, [3.0, 3.0], [3.2, 3.1]), null, "under one cell: no wall");
});

test("taking a piece out of a wall splits the wall round it, on the piece's storeys only", () => {
  const walls: Wall[] = [
    { storey: 0, a: [0, 5], b: [10, 5] },
    { storey: 1, a: [0, 5], b: [10, 5] },
    { storey: 0, a: [4, 0], b: [4, 5] },
  ];
  const out = cutOut(walls, { storeys: [0], a: [2.5, 5], b: [5, 5] });
  assert.deepEqual(out, [
    { storey: 0, a: [0, 5], b: [2.5, 5] },
    { storey: 0, a: [5, 5], b: [10, 5] },
    { storey: 1, a: [0, 5], b: [10, 5] },
    { storey: 0, a: [4, 0], b: [4, 5] },
  ]);
  assert.deepEqual(cutOut(walls, { storeys: [0, 1], a: [0, 5], b: [10, 5] }), [walls[2]], "a whole wall on both floors");
  assert.deepEqual(cutOut(addPiece([], { storeys: [0, 1], a: [1, 1], b: [1, 4] }), { storeys: [0, 1], a: [1, 1], b: [1, 4] }), [], "added and taken out again");
});

test("the plans' frame: a point on each level maps back to its level and world point", () => {
  const o = buildingOf(slab).outline.points.map((p) => [p[0], p[1]] as Pt);
  const bb = canvasBox(o), levels = slab.floors + 1;
  const w: Pt = [bb.x + bb.w / 2, -(bb.y + bb.h / 2)];
  for (let i = 0; i < levels; i++) {
    const hit = levelAt(toCanvas(i, w, bb.h), o, levels);
    assert.ok(hit, `level ${i}`);
    assert.equal(hit!.level, i);
    assert.ok(Math.abs(hit!.p[0] - w[0]) < 1e-9 && Math.abs(hit!.p[1] - w[1]) < 1e-9);
  }
  assert.equal(levelAt([bb.x + bb.w / 2, bb.y + bb.h + (floorDy(1, bb.h) - bb.h) / 2], o, levels), null, "the gap between two floors");
});

test("walls outside a smaller building or above its floors are dropped", () => {
  const o: Pt[] = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const ws: Wall[] = [{ storey: 0, a: [5, 0], b: [5, 10] }, { storey: 0, a: [15, 0], b: [15, 10] }, { storey: 3, a: [5, 0], b: [5, 10] }];
  assert.deepEqual(wallsInside(ws, o, 2), [ws[0]]);
});

test("a piece in words", () => {
  assert.equal(words({ storeys: [0, 1, 2], a: [0, 5], b: [7.5, 5] }, 3), "7.50 m along, every floor");
  assert.equal(words({ storeys: [1], a: [4, 0], b: [4, G * 2] }, 3), "1.25 m across, floor 2");
});
