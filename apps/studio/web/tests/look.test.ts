// How the studio draws and names what it shows (H084, the architect's list of 2026-10-19, backlog item 20; src/studio/look.ts):
// the zoom levels (outlines below 14 px per 0.625 m cell, rooms from 14, furniture from 40), every apartment in its
// type's colour with its id in a solid tag (an interior) or an outlined one (none), and the doors drawn at 0.90 m inside
// and 1.00 m at the entrance, centred on their opening, in all four combinations of a door's details (AP30), while the
// plan keeps its opening.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aptLook, cellPx, detailOf, doorsToDraw, drawnDoor, drawnDoors, drawnEntrance, drawnWidth, inRings, planDoors } from "../src/studio/canvasDraw";
import type { Detail, DoorMark } from "../src/studio/canvasDraw";
import { DOOR_DRAWN_M, NAMES, ZOOM_PX } from "../src/studio/look";
import type { Placed, XY } from "../src/design/model";

const fx = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "plans.json"), "utf8"));
// the second plan of the canvas fixture: the apartment canvas_fixture.drawn picks for an entrance onto two rooms
const A2 = Object.keys(fx.drawings)[1];
const D2 = fx.drawings[A2] as Placed;
const unitOf = (id: string): XY[][] => fx.floor.units.find((x: { id: string }) => x.id === id).rings;
const near = (a: number, b: number, e = 1e-9) => Math.abs(a - b) < e;
const nearXY = (p: XY, q: XY) => near(p[0], q[0]) && near(p[1], q[1]);
const mid = (d: { a: XY; b: XY }): XY => [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2];
const dist = (p: XY, q: XY) => Math.hypot(p[0] - q[0], p[1] - q[1]);

/** The centre of the SVG arc `M leaf A r r 0 0 sweep b` (the SVG spec's conversion, F.6.5, for a circle). */
function arcCentre(p1: XY, p2: XY, r: number, sweep: 0 | 1): XY {
  const x1 = (p1[0] - p2[0]) / 2;
  const y1 = (p1[1] - p2[1]) / 2;
  const d2 = x1 * x1 + y1 * y1;
  const sq = Math.sqrt(Math.max(0, (r * r - d2) / d2));
  const sign = 0 !== sweep ? 1 : -1;
  return [sign * sq * y1 + (p1[0] + p2[0]) / 2, sign * sq * -x1 + (p1[1] + p2[1]) / 2];
}

test("the names the architect reads", () => {
  assert.deepEqual(NAMES, { knowledge: "Design Knowledge", task: "task", tasks: "Tasks", sheet: "design sheet", performance: "Design performance", documents: "Documents" });
});

test("the zoom levels: outlines below 14 px per cell, rooms from 14, furniture from 40, kept in one place", () => {
  assert.deepEqual(ZOOM_PX, { rooms: 14, furniture: 40 });
  assert.equal(detailOf(5), 0, "where the rooms showed before H084, the outlines now");
  assert.equal(detailOf(13.9), 0);
  assert.equal(detailOf(14), 1);
  assert.equal(detailOf(39.9), 1);
  assert.equal(detailOf(40), 2);
  // a 62.5 m wide view on 1000 px: 10 px per cell, outlines; 30 m: 20.8 px, rooms; 20 m: 31.25 px, still rooms; 15 m: 41.7 px, furniture
  assert.equal(detailOf(cellPx(62.5, 1000)), 0);
  assert.equal(detailOf(cellPx(30, 1000)), 1);
  assert.equal(detailOf(cellPx(20, 1000)), 1);
  assert.equal(detailOf(cellPx(15, 1000)), 2);
});

test("every apartment in its type's colour until its plan is drawn; its id solid with an interior, outlined without", () => {
  for (const d of [0, 1, 2] as Detail[]) {
    assert.deepEqual(aptLook(d, false), { typeColour: true, plan: false, tag: "outlined" }, `no interior, detail ${d}`);
  }
  assert.deepEqual(aptLook(0, true), { typeColour: true, plan: false, tag: "solid" }, "an interior, zoomed out: the type colour, a solid tag");
  assert.deepEqual(aptLook(1, true), { typeColour: false, plan: true, tag: null }, "an interior, closer: its rooms, labelled");
  assert.deepEqual(aptLook(2, true), { typeColour: false, plan: true, tag: null });
});

// a bedroom above a corridor in world metres, a door of 2 cells (1.25 m) between them
const BH: Placed = {
  placed: true, storey: 1, grid_m: 0.625,
  rooms: [
    { key: "b", type: "Bedroom", name: "Bedroom", area_m2: 4.6875, cells: 12, rings: [[[0, 1.25], [2.5, 1.25], [2.5, 3.125], [0, 3.125]]], label: [1.25, 2.2] },
    { key: "h", type: "Corridor", name: "Corridor", area_m2: 3.125, cells: 8, rings: [[[0, 0], [2.5, 0], [2.5, 1.25], [0, 1.25]]], label: [1.25, 0.6] },
  ],
  doors: [{ room: "b", from: "h", entrance: false, a: [0.625, 1.25], b: [1.875, 1.25] }],
};

/** A drawn door against its opening: its width, centred, hinged at the same end, its leaf and swing at the drawn width
 *  to the same side. */
function checkDrawn(x: DoorMark, open: DoorMark, w: number, what: string) {
  assert.ok(near(x.width, w), `${what}: drawn ${w} m wide (${x.width})`);
  assert.ok(near(dist(x.a, x.b), w), `${what}: the gap is the drawn width`);
  assert.ok(nearXY(mid(x), mid(open)), `${what}: centred on its opening`);
  assert.ok(near(dist(x.a, open.a), (open.width - w) / 2) && near(dist(x.b, open.b), (open.width - w) / 2), `${what}: the hinge at the same end of the opening`);
  assert.ok(nearXY(x.toward, open.toward) && nearXY(x.inward, open.inward), `${what}: opens to the same side`);
  assert.ok(nearXY(x.leaf, [x.a[0] + x.toward[0] * w, x.a[1] + x.toward[1] * w]), `${what}: the leaf from the hinge, 90 degrees, ${w} m long`);
  assert.ok(nearXY(arcCentre(x.leaf, x.b, x.width, x.sweep), x.a), `${what}: the swing is the quarter circle about the hinge`);
  // the swing's middle lies on the side the leaf opens to, inside the drawn width
  const sm: XY = [(x.leaf[0] + x.b[0]) / 2, (x.leaf[1] + x.b[1]) / 2];
  const side = (sm[0] - x.a[0]) * x.toward[0] + (sm[1] - x.a[1]) * x.toward[1];
  assert.ok(side > 0 && side < w, `${what}: the swing on the side it opens to`);
}

test("an interior door is drawn 0.90 m wide, centred on its 2 cells, in all four combinations of its details (AP30)", () => {
  assert.deepEqual(DOOR_DRAWN_M, { door: 0.9, entrance: 1.0 });
  const cases: Partial<{ hinge: "high"; opens: "from" }>[] = [{}, { hinge: "high" }, { opens: "from" }, { hinge: "high", opens: "from" }];
  for (const details of cases) {
    const d: Placed = { ...BH, doors: [{ ...BH.doors[0], ...details }] };
    const [open] = planDoors(d);
    const [x] = drawnDoors(d);
    const what = JSON.stringify(details);
    checkDrawn(x, open, 0.9, what);
    assert.ok(near(open.width, 1.25), `${what}: the plan keeps its opening of 2 cells`);
    const hingeX = details.hinge === "high" ? 1.25 + 0.45 : 1.25 - 0.45;
    assert.ok(nearXY(x.a, [hingeX, 1.25]), `${what}: hinged at ${hingeX}`);
    const into = (details.opens === "from" ? "h" : "b");
    const sm: XY = [(x.leaf[0] + x.b[0]) / 2, (x.leaf[1] + x.b[1]) / 2];
    assert.ok(inRings(sm, d.rooms.find((r) => r.key === into)!.rings), `${what}: the swing lies in the room it opens into`);
  }
  // a vertical door, the four combinations: the hinge 0.45 m from the middle along y, the leaf to the right or left
  const V: Placed = { ...BH, doors: [{ room: "b", from: "h", entrance: false, a: [1.25, 0], b: [1.25, 1.25] }] };
  for (const details of cases) {
    const d: Placed = { ...V, doors: [{ ...V.doors[0], ...details }] };
    const [open] = planDoors(d);
    const [x] = drawnDoors(d);
    checkDrawn(x, open, 0.9, `vertical ${JSON.stringify(details)}`);
    assert.ok(near(x.a[0], 1.25) && near(Math.abs(x.a[1] - 0.625), 0.45));
  }
});

test("the entrance is drawn 1.00 m wide, centred on its joined opening, opening in or out; her canvas's entrance too", () => {
  const plain = doorsToDraw(planDoors(D2)).find((x) => x.entrance)!;
  const e = drawnDoors(D2).find((x) => x.entrance)!;
  checkDrawn(e, plain, 1.0, `the entrance of ${A2}`);
  const sm: XY = [(e.leaf[0] + e.b[0]) / 2, (e.leaf[1] + e.b[1]) / 2];
  assert.ok(inRings(sm, unitOf(A2)), "it opens into the apartment");
  const turned: Placed = { ...D2, doors: D2.doors.map((x) => (x.entrance ? { ...x, hinge: "high" as const, opens: "from" as const } : x)) };
  const plainOut = doorsToDraw(planDoors(turned)).find((x) => x.entrance)!;
  const out = drawnDoors(turned).find((x) => x.entrance)!;
  checkDrawn(out, plainOut, 1.0, "the entrance hinged at its far end, opening out");
  const so: XY = [(out.leaf[0] + out.b[0]) / 2, (out.leaf[1] + out.b[1]) / 2];
  assert.ok(!inRings(so, unitOf(A2)), "its swing lies outside the apartment");
  // the interior doors of the same plan: 0.90 m each, every one centred on its opening
  const opens = doorsToDraw(planDoors(D2)).filter((x) => !x.entrance);
  const drawn = drawnDoors(D2).filter((x) => !x.entrance);
  assert.equal(drawn.length, opens.length);
  drawn.forEach((x, i) => checkDrawn(x, opens[i], Math.min(0.9, opens[i].width), `door ${i} of ${A2}`));
  // her canvas's entrance (2 cells, hinged at a, swung inward): 1.00 m, centred
  const her = drawnEntrance({ a: { x: 0, y: 5 }, b: { x: 1.25, y: 5 }, inward: { x: 0, y: -1 } });
  assert.deepEqual([near(her.a.x, 0.125), near(her.b.x, 1.125), her.a.y, her.b.y, her.inward], [true, true, 5, 5, { x: 0, y: -1 }]);
});

test("an opening narrower than the drawn width is drawn at its own width; the widths come from one place", () => {
  assert.equal(drawnWidth(false, 0.625), 0.625);
  assert.equal(drawnWidth(true, 0.625), 0.625);
  assert.equal(drawnWidth(false, 1.25), DOOR_DRAWN_M.door);
  assert.equal(drawnWidth(true, 1.875), DOOR_DRAWN_M.entrance);
  const one: Placed = { ...BH, doors: [{ ...BH.doors[0], a: [0.625, 1.25], b: [1.25, 1.25] }] };
  const [x] = drawnDoors(one);
  assert.ok(near(x.width, 0.625) && nearXY(x.a, [0.625, 1.25]));
  // other widths given (a setting changed, AP31): the drawing follows
  const [y] = drawnDoors(BH, { door: 0.8, entrance: 1.0 });
  assert.ok(near(y.width, 0.8) && nearXY(mid(y), [1.25, 1.25]));
  assert.equal(drawnDoor(x), x, "unchanged when it is drawn at its opening");
});
