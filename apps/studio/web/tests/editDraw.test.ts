// The page's drawing of a plan the architect edits (WP3; src/studio/editDraw.ts) equals the server's `designs.drawing` of the
// same plan, on the golden files written by tests/integration/test_studio_edits.py (fixtures/edit/drawings.json):
// three plans of T2-core briefs (picked by property in edit_fixture.picks: the largest apartment of frame sx -1 and the
// largest of frame sy -1, both with cells outside the outline, then F1-06) with mirrored frames, cells outside the
// outline, a room with a hole and a room whose two cells touch at a corner.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { editDrawing, pyRound, roomLoops } from "../src/studio/editDraw";
import { planDoors } from "../src/studio/canvasDraw";
import type { EditBrief, EditPlan } from "../src/studio/editor/cells";
import type { Placed, XY } from "../src/design/model";

const fx = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "edit", "drawings.json"), "utf8"));
type Case = { apartment: string; brief: EditBrief; storey: number | null; plan: EditPlan; drawing: Placed };
const cases = fx.cases as Case[];

/** A ring as the set of its directed edges of one grid step (the same boundary however the loops are split). */
function edges(rings: XY[][], step: number): string[] {
  const out: string[] = [];
  for (const r of rings)
    r.forEach((a, i) => {
      const b = r[(i + 1) % r.length];
      const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step);
      for (let k = 0; k < n; k++) {
        const p = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n].map((v) => v.toFixed(4));
        const q = [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n].map((v) => v.toFixed(4));
        out.push(`${p.join(",")}>${q.join(",")}`);
      }
    });
  return out.sort();
}

/** The loops of a ring list, each started at its smallest point, sorted: equal for the same loops in any start. */
function canon(rings: XY[][]): string {
  const ls = rings.map((r) => {
    let k = 0;
    r.forEach((p, i) => {
      if (p[0] < r[k][0] || (p[0] === r[k][0] && p[1] < r[k][1])) k = i;
    });
    return JSON.stringify([...r.slice(k), ...r.slice(0, k)]);
  });
  return JSON.stringify(ls.sort());
}

test("three fixture plans: three cases, a mirrored frame each way and a room with a hole", () => {
  // on T2-core option 0 the picks are F2-01 (sx -1) and F1-01 (sy -1); F1-06 holds the hole
  assert.deepEqual(cases.map((c) => c.apartment), ["F2-01", "F1-01", "F1-06"]);
  assert.equal(cases[0].brief.canonical_frame?.sx, -1);
  assert.equal(cases[1].brief.canonical_frame?.sy, -1);
  assert.ok(cases[2].drawing.rooms.some((r) => r.rings.length > 1), "a room with more than one loop");
});

for (const c of cases) {
  test(`the drawing of ${c.apartment} equals the server's designs.drawing`, () => {
    const d = editDrawing(c.brief, c.plan, c.storey);
    assert.ok(d && d.placed);
    const py = c.drawing;
    assert.equal(d.storey, py.storey);
    assert.equal(d.grid_m, py.grid_m);
    assert.equal(d.panel_m, py.panel_m, "the panel the walls are drawn with");
    assert.deepEqual(d.rooms.map(({ rings: _r, ...x }) => x), py.rooms.map(({ rings: _r, ...x }) => x), "keys, types, names, areas, cells and labels");
    d.rooms.forEach((r, i) => {
      assert.deepEqual(edges(r.rings, c.brief.grid_m), edges(py.rooms[i].rings, c.brief.grid_m), `the boundary of ${r.name}`);
      if (c !== cases[2]) assert.equal(canon(r.rings), canon(py.rooms[i].rings), `the loops of ${r.name}`);
    });
    assert.deepEqual(d.doors, py.doors, "doors and the entrance");
  });
}

test("round as Python does: ties to even", () => {
  // the values Python gives: round(0.390625, 3), round(1.5625, 3), round(0.0625, 3), round(4.6875, 3), round(-0.00001, 4)
  assert.equal(pyRound(0.390625, 3), 0.391);
  assert.equal(pyRound(1.5625, 3), 1.562);
  assert.equal(pyRound(0.0625, 3), 0.062);
  assert.equal(pyRound(12 * 0.390625, 3), 4.688);
  assert.ok(Object.is(pyRound(-0.00001, 4), -0));
  assert.equal(pyRound(3.0, 4), 3);
});

test("the loops of cells: one square, a hole clockwise inside a counter-clockwise outline", () => {
  assert.deepEqual(roomLoops([[0, 0]]).map((l) => l.length), [4]);
  const ring: [number, number][] = [];
  for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) if (x !== 1 || y !== 1) ring.push([x, y]);
  const loops = roomLoops(ring);
  assert.equal(loops.length, 2);
  const area = (l: number[][]) => l.reduce((s, p, i) => s + p[0] * l[(i + 1) % l.length][1] - l[(i + 1) % l.length][0] * p[1], 0) / 2;
  assert.deepEqual(loops.map(area).sort((a, b) => a - b), [-1, 9]);
});

test("the rooms' areas are their floor inside the walls (AP49), the server's; a panel of 0 gives the cells'", () => {
  const c = cases[0];
  const d = editDrawing(c.brief, c.plan, c.storey)!;
  assert.equal(c.brief.panel_m, 0.15);
  for (const r of d.rooms) assert.ok(r.area_m2 < r.cells * 0.390625, `${r.name}: ${r.area_m2} m2 inside the walls`);
  const z = editDrawing({ ...c.brief, panel_m: 0 }, c.plan, c.storey)!;
  for (const r of z.rooms) assert.equal(r.area_m2, pyRound(r.cells * 0.390625, 6), r.name);
  assert.equal(z.panel_m, 0);
});

test("a brief without a canonical frame cannot be placed", () => {
  assert.equal(editDrawing({ grid_m: 0.625, canonical_frame: null }, cases[0].plan), null);
});

test("the doors' details (AP30) are drawn as the server's designs drawing has them, on the mirrored frame (sx -1) of the first case", () => {
  const c = cases[0];
  const py = c.drawing.doors;
  const turned = py.filter((d) => d.hinge === "high" && d.opens === "from" && !d.entrance);
  assert.equal(turned.length, 1, "one door hinged at its high end, opening into from");
  assert.ok(py.filter((d) => d.entrance).every((d) => d.opens === "from" && d.hinge === undefined), "the entrance opens out");
  assert.ok(py.filter((d) => !d.entrance && d !== turned[0]).every((d) => d.hinge === undefined && d.opens === undefined), "the others as before");
  // the hinge at the plan's high end: in this frame (sx -1) the drawing's `b`
  const marks = planDoors(editDrawing(c.brief, c.plan, c.storey)!);
  const m = marks.find((x) => x.room === turned[0].room && x.from === turned[0].from)!;
  assert.deepEqual([m.a, m.b], [turned[0].b, turned[0].a]);
  assert.ok(c.brief.canonical_frame!.sx === -1 && turned[0].b[0] < turned[0].a[0], "the plan's high end lies at the lower world x");
});
