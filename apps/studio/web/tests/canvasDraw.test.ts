// The drawing of plans on the design canvas (H059; src/studio/canvasDraw.ts) on fixtures/plans.json: one floor of the
// T2-core test building's export with its support points and two plans drawn by the server's `designs.drawing` (written
// by tests/integration/studio_fakes/canvas_fixture.py, checked against it by test_studio_furniture.py). The two
// apartments are picked there by property: A1 the largest of frame sx -1 (its open kitchen meets the living room on less
// than two cell sides), A2 one whose entrance opens onto the open kitchen and the living room.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DETAIL_BAND, aptIdAt, areaText, boxInside, cellPx, detailOf, distToSeg, floorWalls, minusShared, furnitureOf, furniturePath, inRings, LABEL,
  doorsToDraw, fitPoint, planDoors, planWalls, ringSegs, roomLabelPx, roomLabels, supportStates, twoLines,
} from "../src/studio/canvasDraw";
import type { Detail, RoomLabel, Seg } from "../src/studio/canvasDraw";
import { roomLabel } from "@spatialtimber/ui/lang";
import { roomShort } from "../src/design/model";
import type { Placed, XY } from "../src/design/model";
import { ZOOM_PX } from "../src/studio/look";

// the fallbacks of the settings zoom.rooms_from_px and zoom.furniture_from_px (H087)
const ROOMS_PX = ZOOM_PX.rooms;
const FURNITURE_PX = ZOOM_PX.furniture;

const fx = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "plans.json"), "utf8"));
const [A1, A2] = Object.keys(fx.drawings) as [string, string];
const D1 = fx.drawings[A1] as Placed;
const D2 = fx.drawings[A2] as Placed;
/** The number of cell sides of a plan of the fixture where its rooms a and b meet, and of its entrance. */
function sidesBetween(apt: string, a: string, b: string): number {
  const g = fx.plans[apt].grid as string[];
  let n = 0;
  for (let r = 0; r < g.length; r++)
    for (let x = 0; x < g[r].length; x++) {
      const c = g[r][x];
      for (const o of [g[r][x + 1], g[r + 1]?.[x]]) if ((c === a && o === b) || (c === b && o === a)) n++;
    }
  return n;
}
const entranceSides = (apt: string) => (fx.plans[apt].doors as { from: string }[]).filter((d) => d.from === "entrance").length;
const areaLabel = (d: Placed, key: string) => `${d.rooms.find((r) => r.key === key)!.area_m2.toFixed(1)} m²`;
const units: XY[][][] = fx.floor.units.map((x: { rings: XY[][] }) => x.rings);
const unitOf = (id: string): XY[][] => fx.floor.units.find((x: { id: string }) => x.id === id).rings;
const contour = ringSegs(fx.contours);
const len = (s: Seg) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
const near = (a: number, b: number, e = 1e-6) => Math.abs(a - b) < e;

test("the level of detail follows the size of a 0.625 m cell on screen", () => {
  assert.equal(cellPx(62.5, 1000), 10);
  assert.equal(detailOf(2), 0);
  assert.equal(detailOf(ROOMS_PX), 1);
  assert.equal(detailOf((ROOMS_PX + FURNITURE_PX) / 2), 1);
  assert.equal(detailOf(FURNITURE_PX), 2);
  assert.equal(detailOf(50), 2);
  // a wide jump passes both thresholds at once
  assert.equal(detailOf(50, 0), 2);
  assert.equal(detailOf(1, 2), 0);
});

test("no flicker at a threshold: a level holds within the band and changes beyond it", () => {
  for (const [T, lo, hi] of [[ROOMS_PX, 0, 1], [FURNITURE_PX, 1, 2]] as [number, Detail, Detail][]) {
    assert.equal(detailOf(T * (1 - DETAIL_BAND / 2), hi), hi, "just under the threshold, coming from above: stays");
    assert.equal(detailOf(T * (1 + DETAIL_BAND / 2), lo), lo, "just over the threshold, coming from below: stays");
    assert.equal(detailOf(T * (1 - DETAIL_BAND * 1.5), hi), lo);
    assert.equal(detailOf(T * (1 + DETAIL_BAND * 1.5), lo), hi);
  }
  // her wheel zooms in steps of 10 %: one step back after crossing never flips the level back
  let d: Detail = detailOf(ROOMS_PX * 0.9);
  const seen: Detail[] = [];
  for (const c of [ROOMS_PX * 0.98, ROOMS_PX * 1.07, ROOMS_PX * 1.09, ROOMS_PX * 1.09 / 1.1, ROOMS_PX * 1.09]) {
    d = detailOf(c, d);
    seen.push(d);
  }
  assert.deepEqual(seen, [0, 0, 1, 1, 1]);
});

test("the open kitchen's side to the living room is a dashed zone edge, not a wall", () => {
  const w = planWalls(D2);
  assert.deepEqual(w.openTo, { k: "l" });
  assert.equal(w.open.length, 1);
  assert.ok(near(len(w.open[0]), sidesBetween(A2, "k", "l") * 0.625), "the whole shared side");
  // no wall runs along the open side
  const mid: XY = [(w.open[0].a[0] + w.open[0].b[0]) / 2, (w.open[0].a[1] + w.open[0].b[1]) / 2];
  assert.ok(!w.walls.some((s) => distToSeg(mid, s) < 1e-6));
  // every other cell side of the rooms is a wall: the total length of all sides, each counted once
  const total = new Map<string, number>();
  for (const r of D2.rooms) for (const s of ringSegs(r.rings)) for (let k = 0; k < Math.round(len(s) / 0.625); k++) {
    const t = (k + 0.5) / Math.round(len(s) / 0.625);
    total.set(`${(s.a[0] + (s.b[0] - s.a[0]) * t).toFixed(3)},${(s.a[1] + (s.b[1] - s.a[1]) * t).toFixed(3)}`, 0.625);
  }
  const sum = [...total.values()].reduce((a, b) => a + b, 0);
  assert.ok(near(w.walls.reduce((a, s) => a + len(s), 0) + len(w.open[0]), sum, 1e-6));
});

test("an open kitchen sharing less than two cell sides with the living room keeps its walls", () => {
  assert.ok(sidesBetween(A1, "k", "l") < 2 && sidesBetween(A1, "k", "l") > 0, "the fixture's case: they meet on one side");
  const w = planWalls(D1);
  assert.deepEqual(w.openTo, { k: null });
  assert.deepEqual(w.open, []);
});

test("every door of the plan is drawn, the entrance included and marked, each opening into its room", () => {
  for (const d of [D1, D2]) {
    const doors = planDoors(d);
    assert.equal(doors.length, d.doors.length);
    assert.ok(doors.some((x) => x.entrance), "the entrance is in the list");
    assert.deepEqual(doors.map((x) => x.entrance), d.doors.map((x) => x.entrance));
    for (const x of doors) {
      const room = d.rooms.find((r) => r.key === x.room)!;
      const m: XY = [(x.a[0] + x.b[0]) / 2 + x.inward[0] * 0.3, (x.a[1] + x.b[1]) / 2 + x.inward[1] * 0.3];
      assert.ok(inRings(m, room.rings), `door into ${x.room} opens into it`);
      assert.ok(near(Math.hypot(x.leaf[0] - x.a[0], x.leaf[1] - x.a[1]), x.width));
    }
  }
  // the entrance lies on the apartment's outline
  for (const [id, d] of [[A1, D1], [A2, D2]] as [string, Placed][]) {
    const out = ringSegs(unitOf(id));
    for (const e of planDoors(d).filter((x) => x.entrance)) assert.ok(out.some((s) => distToSeg(e.a, s) < 1e-6 && distToSeg(e.b, s) < 1e-6), `${id} entrance on its outline`);
  }
});

test("the entrance is drawn as one door where it opens onto two rooms; the other doors as they are", () => {
  const d2 = doorsToDraw(planDoors(D2));
  const e2 = d2.filter((x) => x.entrance);
  assert.equal(e2.length, 1);
  assert.ok(entranceSides(A2) > 1 && near(e2[0].width, entranceSides(A2) * 0.625), "the two pieces joined");
  assert.equal(e2[0].room, "k+l");
  assert.equal(d2.filter((x) => !x.entrance).length, D2.doors.filter((x) => !x.entrance).length);
  const m: XY = [(e2[0].a[0] + e2[0].b[0]) / 2 + e2[0].inward[0] * 0.3, (e2[0].a[1] + e2[0].b[1]) / 2 + e2[0].inward[1] * 0.3];
  assert.ok(inRings(m, unitOf(A2)), "it opens into the apartment");
  const e1 = doorsToDraw(planDoors(D1)).filter((x) => x.entrance);
  assert.equal(e1.length, 1);
  assert.ok(near(e1[0].width, entranceSides(A1) * 0.625));
});

test("support points without plans: the columns her generator counts as carried on this floor", () => {
  const st = supportStates(fx.supportPoints, floorWalls({ contours: fx.contours, cores: fx.cores, units, plans: [] }), contour);
  const carrying = Object.keys(st).filter((k) => st[k] === "carrying").sort();
  assert.deepEqual(carrying, [...fx.floor.hit].sort());
  assert.ok(Object.values(st).includes("idle"));
});

test("support points react to the walls of a drawn plan: carrying or idle", () => {
  const plans = [D1, D2];
  const walls0 = floorWalls({ contours: fx.contours, cores: fx.cores, units, plans: [] });
  const walls1 = floorWalls({ contours: fx.contours, cores: fx.cores, units, plans });
  // a room wall of A1 meeting the outer wall where no apartment wall does
  const unitCorners = units.flat(2);
  const ends = planWalls(D1).walls.flatMap((s) => [s.a, s.b]).filter((p) =>
    contour.some((e) => distToSeg(p, e) < 1e-6 && Math.hypot(p[0] - e.a[0], p[1] - e.a[1]) > 0.2 && Math.hypot(p[0] - e.b[0], p[1] - e.b[1]) > 0.2) &&
    !unitCorners.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.2));
  assert.ok(ends.length > 0, "the fixture has a room wall meeting the outer wall");
  const living = D2.rooms.find((r) => r.type === "Living room")!;
  const inner = planWalls(D2).walls.find((s) => !contour.some((e) => distToSeg(s.a, e) < 1e-6 && distToSeg(s.b, e) < 1e-6) && !ringSegs(unitOf(A2)).some((e) => distToSeg(s.a, e) < 1e-6 && distToSeg(s.b, e) < 1e-6))!;
  const open = planWalls(D2).open[0];
  const pts = [
    { id: "room-wall-end", x: ends[0][0], y: ends[0][1] },
    { id: "inside-living", x: living.label[0], y: living.label[1] },
    { id: "on-inner-wall", x: (inner.a[0] + inner.b[0]) / 2, y: (inner.a[1] + inner.b[1]) / 2 },
    { id: "on-open-side", x: (open.a[0] + open.b[0]) / 2, y: (open.a[1] + open.b[1]) / 2 },
    { id: "near-wall-end", x: ends[0][0] + 0.1, y: ends[0][1] + 0.1 },
  ];
  const before = supportStates(pts, walls0, contour);
  const after = supportStates(pts, walls1, contour);
  assert.deepEqual(before, { "room-wall-end": "idle", "inside-living": "idle", "on-inner-wall": "idle", "on-open-side": "idle", "near-wall-end": "idle" });
  assert.deepEqual(after, { "room-wall-end": "carrying", "inside-living": "idle", "on-inner-wall": "carrying", "on-open-side": "idle", "near-wall-end": "carrying" });
  // the facade columns her generator leaves idle stay idle where no room wall meets them
  const st = supportStates(fx.supportPoints, walls1, contour);
  for (const id of fx.floor.hit as string[]) assert.equal(st[id], "carrying");
});

test("room labels: name and area where both fit inside the room, never overlapping, none when zoomed far out", () => {
  const short = (n: string) => n.replace("Living room", "Living");
  const box = (l: RoomLabel, u: (px: number) => number) => {
    const w = u(roomLabelPx(l).w + 2 * LABEL.pad);
    const h = u(roomLabelPx(l).h + 2 * LABEL.pad);
    return { x0: l.at[0] - w / 2, x1: l.at[0] + w / 2, y0: l.at[1] - h / 2, y1: l.at[1] + h / 2, w, h };
  };
  const close = (px: number) => px * 0.02;   // 50 px a metre
  const mid = (px: number) => px * 0.12;     // about 8 px a metre
  const far = (px: number) => px * 0.6;
  const all = [D1, D2].flatMap((d) => roomLabels(d, close, short).map((l) => ({ ...l, d })));
  assert.ok(all.some((l) => l.area === areaLabel(D1, "l") && l.name === "Living"));
  for (const l of all) {
    const room = l.d.rooms.find((r) => r.key === l.key)!;
    const b = box(l, close);
    assert.ok(boxInside(l.at, b.w, b.h, room.rings), `${l.key} label inside its room`);
  }
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const a = box(all[i], close);
      const b = box(all[j], close);
      assert.ok(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0, "two labels overlap");
    }
  // at the threshold of rooms: the large living room has its label, the small bathroom none
  assert.deepEqual(roomLabels(D1, mid, short).find((l) => l.key === "l")?.area, areaLabel(D1, "l"));
  assert.equal(roomLabels(D2, mid, short).find((l) => l.key === "t"), undefined);
  assert.equal(roomLabels(D2, close, short).find((l) => l.key === "t")?.area, areaLabel(D2, "t"));
  assert.deepEqual(roomLabels(D2, far, short), []);
});

test("a label that does not fit at the room's label point goes to the nearest place in the room where it fits", () => {
  // an L: a 5 m by 0.625 m arm along the bottom and a 2.5 m by 5 m block on the right; the label point in the thin arm
  const L: XY[][] = [[[0, 0], [7.5, 0], [7.5, 5], [5, 5], [5, 0.625], [0, 0.625]]];
  const room = { key: "l", type: "Living room", name: "Living room", area_m2: 15.625, cells: 40, rings: L, label: [1.5625, 0.3125] as XY };
  const d = { placed: true, storey: 0, rooms: [room], doors: [], grid_m: 0.625 } as Placed;
  const u = (px: number) => px * 0.04;
  const [l] = roomLabels(d, u, (n) => n.replace("Living room", "Living"));
  assert.ok(l && l.area === "15.6 m²", "both lines, though only one would fit at the label point");
  assert.ok(l.at[0] > 5 && inRings(l.at, L), "moved into the block");
  assert.notDeepEqual(l.at, room.label);
  // a box larger than the room fits nowhere; one clear of a region avoids it
  assert.equal(fitPoint(L, room.label, 8, 1), null);
  const p = fitPoint(L, [6.25, 2.5], 1, 1, 0.625, { c: [6.25, 2.5], w: 2.5, h: 1 })!;
  assert.ok(Math.abs(p[1] - 2.5) >= 1 - 1e-9 && inRings(p, L));
});

test("an apartment's id sits inside its outline: at its centre, or below her own label", () => {
  const rings = unitOf(A2);
  // the centre of its outline's bounding box (a rectangle, so the centre lies inside)
  const bx = rings[0].map((p) => p[0]), by = rings[0].map((p) => p[1]);
  const c: XY = [(Math.min(...bx) + Math.max(...bx)) / 2, (Math.min(...by) + Math.max(...by)) / 2];
  assert.ok(inRings(c, rings));
  const at = aptIdAt(A2, rings, c, (px) => px * 0.05, true);
  assert.ok(at && inRings(at, rings));
  const centre = aptIdAt(A2, rings, c, (px) => px * 0.05, false);
  assert.deepEqual(centre, c);
  assert.equal(aptIdAt(A2, rings, c, (px) => px * 2, true), null, "too small on screen: no id");
});

test("furniture: the pieces the server placed, as one path; a plan without them draws none", () => {
  assert.deepEqual(furnitureOf(D2), []);
  const withF = { ...D2, furniture: [{ room: "Bedroom", name: "bed", lines: [{ closed: true, points: [[0, 0], [1, 0], [1, 2], [0, 2]] as XY[] }, { closed: false, points: [[0, 0.5], [1, 0.5]] as XY[] }] }] } as Placed;
  assert.equal(furnitureOf(withF).length, 1);
  assert.equal(furniturePath(furnitureOf(withF), 10), "M 0 10 L 1 10 L 1 12 L 0 12 Z M 0 10.5 L 1 10.5");
});

// ------------------------------------------------------------------------------ the door's direction (AP30, H080) --

/** The centre of the SVG arc `M leaf A r r 0 0 sweep b` (the SVG spec's conversion, F.6.5, for a circle). */
function arcCentre(p1: XY, p2: XY, r: number, sweep: 0 | 1): XY {
  const x1 = (p1[0] - p2[0]) / 2;
  const y1 = (p1[1] - p2[1]) / 2;
  const d2 = x1 * x1 + y1 * y1;
  const sq = Math.sqrt(Math.max(0, (r * r - d2) / d2));
  const sign = 0 !== sweep ? 1 : -1;
  return [sign * sq * y1 + (p1[0] + p2[0]) / 2, sign * sq * -x1 + (p1[1] + p2[1]) / 2];
}

// a bedroom above a corridor in world metres (x right, y up as the drawing's numbers are), a door of 1.25 m between them
const BH: Placed = {
  placed: true, storey: 1, grid_m: 0.625,
  rooms: [
    { key: "b", type: "Bedroom", name: "Bedroom", area_m2: 4.6875, cells: 12, rings: [[[0, 1.25], [2.5, 1.25], [2.5, 3.125], [0, 3.125]]], label: [1.25, 2.2] },
    { key: "h", type: "Corridor", name: "Corridor", area_m2: 3.125, cells: 8, rings: [[[0, 0], [2.5, 0], [2.5, 1.25], [0, 1.25]]], label: [1.25, 0.6] },
  ],
  doors: [{ room: "b", from: "h", entrance: false, a: [0.625, 1.25], b: [1.875, 1.25] }],
};

test("a door is drawn in all four combinations of its details: the hinge at a or b, the leaf into its room or into from", () => {
  const cases: [Partial<{ hinge: "high"; opens: "from" }>, XY, XY, number][] = [
    [{}, [0.625, 1.25], [1.875, 1.25], 1],
    [{ hinge: "high" }, [1.875, 1.25], [0.625, 1.25], 1],
    [{ opens: "from" }, [0.625, 1.25], [1.875, 1.25], -1],
    [{ hinge: "high", opens: "from" }, [1.875, 1.25], [0.625, 1.25], -1],
  ];
  for (const [details, hinge, free, side] of cases) {
    const d: Placed = { ...BH, doors: [{ ...BH.doors[0], ...details }] };
    const [x] = planDoors(d);
    const what = JSON.stringify(details);
    assert.deepEqual([x.a, x.b], [hinge, free], `${what}: the hinge end first`);
    assert.ok(near(x.inward[0], 0) && near(x.inward[1], 1), `${what}: inward stays the normal into the bedroom`);
    assert.ok(near(x.toward[0], 0) && near(x.toward[1], side), `${what}: the side the leaf opens to`);
    assert.ok(near(x.leaf[0], hinge[0]) && near(x.leaf[1], hinge[1] + side * 1.25), `${what}: the leaf from the hinge, 90 degrees to that side`);
    const c = arcCentre(x.leaf, x.b, x.width, x.sweep);
    assert.ok(near(c[0], hinge[0]) && near(c[1], hinge[1]), `${what}: the swing is the quarter circle about the hinge (${c})`);
    const mid: XY = [(x.leaf[0] + x.b[0]) / 2, (x.leaf[1] + x.b[1]) / 2];
    assert.ok(inRings(mid, d.rooms.find((r) => r.key === (side > 0 ? "b" : "h"))!.rings), `${what}: the swing lies in the room it opens into`);
  }
});

test("the entrance joined from two pieces keeps the details of its first piece: hinged at its far end, opening out", () => {
  // set by hand both times (AP30, AP60): hinged at the low end into the apartment, then at the far end opening out
  const lowIn: Placed = { ...D2, doors: D2.doors.map((x) => (x.entrance ? { ...x, hinge: "low" as const, opens: "room" as const } : x)) };
  const plain = doorsToDraw(planDoors(lowIn)).find((x) => x.entrance)!;
  assert.ok(plain.hand);
  const turned: Placed = { ...D2, doors: D2.doors.map((x) => (x.entrance ? { ...x, hinge: "high" as const, opens: "from" as const } : x)) };
  const e = doorsToDraw(planDoors(turned)).find((x) => x.entrance)!;
  assert.ok(near(e.width, plain.width) && near(e.width, entranceSides(A2) * 0.625));
  assert.ok(near(e.a[0], plain.b[0]) && near(e.a[1], plain.b[1]) && near(e.b[0], plain.a[0]) && near(e.b[1], plain.a[1]), "the hinge at the other end");
  assert.ok(near(e.inward[0], plain.inward[0]) && near(e.inward[1], plain.inward[1]), "the arrow still points in");
  assert.ok(near(e.toward[0], -plain.inward[0]) && near(e.toward[1], -plain.inward[1]), "the leaf opens out");
  const c = arcCentre(e.leaf, e.b, e.width, e.sweep);
  assert.ok(near(c[0], e.a[0]) && near(c[1], e.a[1]), "the swing about the hinge");
  const out: XY = [(e.leaf[0] + e.b[0]) / 2, (e.leaf[1] + e.b[1]) / 2];
  assert.ok(!inRings(out, unitOf(A2)), "the swing lies outside the apartment");
});

// P3 (H120): a plan of drawing format 2 as the server draws it (`designs.drawing_m2`, the contract of `editDraw`): its
// room lines dashed and never a wall, its free-standing wall a wall with a free end, a room with two doors
const G = 0.625;
const sq = (x0: number, x1: number, y0: number, y1: number): XY[][] => [[[x0 * G, y0 * G], [x1 * G, y0 * G], [x1 * G, y1 * G], [x0 * G, y1 * G]]];
const OPEN2 = {
  placed: true, storey: 0, grid_m: G,
  rooms: [
    { key: "a", type: "Living room", name: "Living room", area_m2: 4 * G * G, cells: 4, rings: sq(0, 2, 0, 2), label: [G, G] as XY },
    { key: "b", type: "Bedroom", name: "Bedroom", area_m2: 4 * G * G, cells: 4, rings: sq(2, 4, 0, 2), label: [3 * G, G] as XY },
    { key: "c", type: "Corridor", name: "Corridor", area_m2: 4 * G * G, cells: 4, rings: sq(4, 6, 0, 2), label: [5 * G, G] as XY },
  ],
  doors: [
    { room: "c", from: "entrance", entrance: true, a: [4 * G, 0] as XY, b: [6 * G, 0] as XY },
    { room: "b", from: "a", entrance: false, a: [2 * G, G] as XY, b: [2 * G, 2 * G] as XY },
    { room: "b", from: "c", entrance: false, a: [4 * G, 0] as XY, b: [4 * G, 2 * G] as XY },
  ],
  room_lines: [[[2 * G, 0], [2 * G, G]]] as XY[][],
  free_walls: [[[G, 2 * G], [G, G]]] as XY[][],
} as Placed & { room_lines: XY[][]; free_walls: XY[][] };

test("format 2 as the server draws it: a room line dashed and no wall, a free-standing wall drawn as a wall, two doors into one room", () => {
  const w = planWalls(OPEN2);
  assert.equal(w.open.length, 1);
  assert.ok(near(len(w.open[0]), G) && near(w.open[0].a[0], 2 * G) && near(w.open[0].b[0], 2 * G), "the opening: the lower half of the wall between a and b");
  const mid: XY = [2 * G, G / 2];
  assert.ok(!w.walls.some((s) => distToSeg(mid, s) < 1e-6), "no wall runs along the room line");
  assert.ok(w.walls.some((s) => distToSeg([2 * G, 1.5 * G], s) < 1e-6), "the rest of that wall stands");
  const free = w.walls.filter((s) => distToSeg([G, 1.5 * G], s) < 1e-6);
  assert.equal(free.length, 1, "the free-standing wall is a wall");
  assert.ok(!w.walls.some((s) => s !== free[0] && distToSeg([G, G], s) < 1e-6), "its lower end stands free inside the room");
  const doors = planDoors(OPEN2).filter((x) => x.room === "b");
  assert.equal(doors.length, 2, "the bedroom has two doors");
  for (const x of doors) assert.ok(inRings([(x.a[0] + x.b[0]) / 2 + x.inward[0] * 0.3, (x.a[1] + x.b[1]) / 2 + x.inward[1] * 0.3], OPEN2.rooms[1].rings), "each opens into it");
  // a support point on the free-standing wall is carried, one on the room line is not
  const st = supportStates([{ id: "free", x: G, y: 1.5 * G }, { id: "open", x: 2 * G, y: G / 2 }], floorWalls({ contours: [], cores: [], units: [], plans: [OPEN2] }), []);
  assert.deepEqual(st, { free: "carrying", open: "idle" });
});

test("room labels inside the clear rooms (AP48, WALLS.md 5; H128): half a panel from every wall of the plan, a free-standing wall too; the area the server's", () => {
  const H = 0.075;
  // D3 round 3: names 12 px, areas 10 px (were 9.5 and 8.5): the plan this close is 62.5 px a metre (was 50)
  const close = (px: number) => px * 0.016;
  const boxOf = (l: RoomLabel, u: (px: number) => number) => {
    const w = u(roomLabelPx(l).w + 2 * LABEL.pad);
    const h = u(roomLabelPx(l).h + 2 * LABEL.pad);
    return { x0: l.at[0] - w / 2, x1: l.at[0] + w / 2, y0: l.at[1] - h / 2, y1: l.at[1] + h / 2 };
  };
  // the distance of an axis-aligned wall from a box, the larger of its distances along x and y (0: it touches or crosses)
  const apart = (s: Seg, b: { x0: number; x1: number; y0: number; y1: number }) => {
    const [sx0, sx1] = [Math.min(s.a[0], s.b[0]), Math.max(s.a[0], s.b[0])];
    const [sy0, sy1] = [Math.min(s.a[1], s.b[1]), Math.max(s.a[1], s.b[1])];
    return Math.max(0, sx0 - b.x1, b.x0 - sx1, sy0 - b.y1, b.y0 - sy1);
  };
  let n = 0;
  for (const d of [D1, D2, OPEN2]) {
    const walls = planWalls(d).walls;
    for (const l of roomLabels(d, close, (x) => x, H)) {
      const b = boxOf(l, close);
      const room = d.rooms.find((r) => r.key === l.key)!;
      assert.ok(inRings(l.at, room.rings));
      for (const s of walls) assert.ok(apart(s, b) >= H - 1e-9, `${l.key}: a wall ${JSON.stringify(s)} within half a panel of its label`);
      if (l.area) assert.equal(l.area, areaText(room.area_m2), "the area the server sends");
      n++;
    }
  }
  assert.ok(n >= 10, String(n));
  // a room 1.25 m wide: its name and area fit between the centre lines, only its name inside the panels
  const room = { key: "t", type: "Bathroom", name: "Bath", area_m2: 7.8, cells: 16, rings: [[[0, 0], [1.25, 0], [1.25, 5], [0, 5]]] as XY[][], label: [0.625, 2.5] as XY };
  const one = { placed: true, storey: 0, rooms: [room], doors: [], grid_m: G } as Placed;
  const u = (px: number) => px * 0.028; // (was 0.032 with the smaller words)
  assert.equal(roomLabels(one, u, (x) => x)[0].area, "7.8 m²", "on the centre lines both lines fit");
  const clear = roomLabels(one, u, (x) => x, H)[0];
  assert.equal(clear.name, "Bath");
  assert.equal(clear.area, null, "inside the clear room only the name fits");
  // the free-standing wall of OPEN2 keeps the bedroom's label half a panel away
  const fw = OPEN2.free_walls[0];
  for (const l of roomLabels(OPEN2, close, (x) => x, H)) assert.ok(apart({ a: fw[0], b: fw[1] }, boxOf(l, close)) >= H - 1e-9);
});

test("IN113 (H344): minusShared leaves out the collinear overlap only; the floor's walls have no core wall where a corridor meets the core", () => {
  const s: Seg = { a: [0, 0], b: [0, 6] };
  assert.deepEqual(minusShared([s], [{ a: [0, 5], b: [0, 2] }]), [{ a: [0, 0], b: [0, 2] }, { a: [0, 5], b: [0, 6] }]);
  assert.deepEqual(minusShared([s], [{ a: [0.1, 2], b: [0.1, 5] }, { a: [-1, 3], b: [1, 3] }]), [s], "parallel or crossing: kept whole");
  assert.deepEqual(minusShared([s], [{ a: [0, -1], b: [0, 7] }]), [], "covered: gone");
  const sc = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "walls", "stair_corridor.json"), "utf8")) as { contour: XY[][]; cores: XY[][]; corridors: XY[][]; units: { rings: XY[][] }[] };
  const base = { contours: sc.contour, cores: sc.cores, units: sc.units.map((u) => u.rings), plans: [] };
  const at = (walls: Seg[], p: XY) => walls.some((w) => distToSeg(p, w) < 1e-6);
  assert.ok(at(floorWalls(base), [20.625, 5.5]), "the core's outline without the corridors");
  const open = floorWalls({ ...base, corridors: sc.corridors });
  assert.ok(!at(open, [20.625, 5.5]) && !at(open, [20.625, 6.0]), "no wall where the corridor meets Core 2");
  assert.ok(at(open, [20.625, 2.5]) && at(open, [20.625, 4.75]), "the core's wall to F3-02 stays");
});

// ---- names that fit their rooms (ui PLAN_SPEC rule 7a): two lines, then smaller, after the steps of before ----

/** A plan of one rectangular room `w` by `h` metres, its label point at the centre. */
const oneRoom = (name: string, w: number, h: number, area = 2.3): Placed =>
  ({ placed: true, storey: 0, rooms: [{ key: "a", type: name, name, area_m2: area, cells: 6, rings: [[[0, 0], [w, 0], [w, h], [0, h]]] as XY[][], label: [w / 2, h / 2] as XY }], doors: [], grid_m: G }) as Placed;
const german = (n: string) => roomLabel(n, n, "de");

test("a room's label that fitted before is the same: the same point, one line, full size, in English and in German", () => {
  let n = 0;
  for (const u of [(px: number) => px * 0.016, (px: number) => px * 0.02, (px: number) => px * 0.04, (px: number) => px * 0.12])
    for (const short of [roomShort, german, (x: string) => x])
      for (const inset of [0, 0.075])
        for (const d of [D1, D2, OPEN2]) {
          const now = roomLabels(d, u, short, inset);
          const clear = inset > 0 ? { walls: planWalls(d).walls, inset } : null;
          for (const r of d.rooms) {
            // the two steps of before, written out
            const name = short(r.name), area = areaText(r.area_m2);
            const wName = name.length * LABEL.name * LABEL.charSans, wArea = area.length * LABEL.area * LABEL.charMono;
            const two = fitPoint(r.rings, r.label, u(Math.max(wName, wArea) + 2 * LABEL.pad), u(LABEL.name + LABEL.area + LABEL.gap + 2 * LABEL.pad), d.grid_m || G, null, clear);
            const one = two ? null : fitPoint(r.rings, r.label, u(wName + 2 * LABEL.pad), u(LABEL.name + 2 * LABEL.pad), d.grid_m || G, null, clear);
            const was = two ? { key: r.key, at: two, name, area } : one ? { key: r.key, at: one, name, area: null } : null;
            if (!was) continue;
            assert.deepEqual(now.find((l) => l.key === r.key), { ...was, lines: [name], scale: 1 }, `${r.key} ${name}`);
            n++;
          }
        }
  assert.ok(n >= 100, String(n));
  // and it is drawn where it was: the name's line and the area's as far from the label point as before
  const two = (LABEL.name + LABEL.area + LABEL.gap) / 2;
  const a = roomLabelPx({ lines: ["Living"], scale: 1, area: "15.6 m²" });
  assert.deepEqual([a.size, a.nameY, a.areaY], [LABEL.name, -two + LABEL.name / 2, two - LABEL.area / 2]);
  const b = roomLabelPx({ lines: ["Living"], scale: 1, area: null });
  assert.deepEqual([b.size, b.nameY, b.h], [LABEL.name, 0, LABEL.name]);
});

test("a name breaks at a space or after a hyphen, where the longer line is shortest", () => {
  assert.deepEqual(twoLines("Wohn- und Schlafraum"), ["Wohn- und", "Schlafraum"]);
  assert.deepEqual(twoLines("Offene Küche"), ["Offene", "Küche"]);
  assert.deepEqual(twoLines("Wohn-Schlafraum"), ["Wohn-", "Schlafraum"]);
  assert.equal(twoLines("Abstellraum"), null);
  assert.equal(twoLines("Storage"), null);
});

test("a long name in a narrow room: on two lines, then smaller down to 75 %, then none", () => {
  const u = (px: number) => px * 0.02;   // 50 px a metre
  const name = "Wohn- und Schlafraum";   // one line 139 px, two lines 70 px, at 75 % 52 px (and 6 px around)
  // wide enough: as before
  const [wide] = roomLabels(oneRoom("Studio", 3.2, 4), u, german);
  assert.deepEqual([wide.name, wide.lines, wide.scale, wide.area], [name, [name], 1, "2.3 m²"]);
  // 2 m: two lines at the full size, the area kept, the block centred on the label point
  const [two] = roomLabels(oneRoom("Studio", 2, 4), u, german);
  assert.deepEqual([two.name, two.lines, two.scale, two.area, two.at], [name, ["Wohn- und", "Schlafraum"], 1, "2.3 m²", [1, 2]]);
  const px = roomLabelPx(two);
  assert.ok(near(px.h, LABEL.name * (1 + LABEL.lineH) + LABEL.gap + LABEL.area) && near(px.step, LABEL.name * LABEL.lineH));
  assert.ok(near(px.nameY - LABEL.name / 2, -px.h / 2) && near(px.areaY + LABEL.area / 2, px.h / 2), "the block from -h/2 to h/2");
  // 2 m wide but low: two lines without the area
  const [low] = roomLabels(oneRoom("Studio", 2, 0.75), u, german);
  assert.deepEqual([low.lines.length, low.scale, low.area], [2, 1, null]);
  // 1.3 m: two lines, smaller (the largest step that fits), never under 75 %
  const [small] = roomLabels(oneRoom("Studio", 1.3, 4), u, german);
  assert.deepEqual([small.lines, small.scale, small.area], [["Wohn- und", "Schlafraum"], 0.8, "2.3 m²"]);
  assert.ok(boxInside(small.at, u(roomLabelPx(small).w + 2 * LABEL.pad), u(roomLabelPx(small).h + 2 * LABEL.pad), oneRoom("Studio", 1.3, 4).rooms[0].rings));
  // 1.1 m: not even at 75 %: no label
  assert.deepEqual(roomLabels(oneRoom("Studio", 1.1, 4), u, german), []);
  // a name of one word is made smaller on its one line
  const [word] = roomLabels(oneRoom("Storage room", 1.45, 4), u, german);
  assert.deepEqual([word.lines, word.scale], [["Abstellraum"], 0.85]);
});

test("a storage room of 1.1 by 2.1 m has its label: Storage in English, Abstellraum made smaller in German", () => {
  const u = (px: number) => px * 0.016;   // 62.5 px a metre, the plan close
  const d = oneRoom("Storage room", 1.1, 2.1);
  const [en] = roomLabels(d, u, roomShort);
  assert.deepEqual([en.name, en.lines, en.scale, en.area, en.at], ["Storage", ["Storage"], 1, "2.3 m²", [0.55, 1.05]]);
  // inside the clear room (half a panel from the walls) too
  assert.deepEqual(roomLabels(d, u, roomShort, 0.075).map((l) => [l.name, l.scale, l.area]), [["Storage", 1, "2.3 m²"]]);
  const [de] = roomLabels(d, u, german);
  assert.deepEqual([de.name, de.lines, de.scale, de.area], ["Abstellraum", ["Abstellraum"], 0.8, "2.3 m²"]);
  // the unshortened English name would need two lines
  assert.deepEqual(roomLabels(d, u, (x) => x)[0].lines, ["Storage", "room"]);
});
