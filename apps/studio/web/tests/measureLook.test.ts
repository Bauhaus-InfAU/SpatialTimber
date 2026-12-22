// The analyses the Archive has too take its look on the plan (src/studio/measureLook.ts): which lines, the rooms'
// colours by the Archive's rule, the furniture score's fixed scale, an apartment handed to ui's parts as an interior
// (y turned up), and the legend's words. The ramp's direction is ui's: good clay, poor oat.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MEASURE_NONE, MEASURE_RAMP } from "@spatialtimber/ui";
import type { PerfUnits } from "../src/studio/contract";
import type { PaintUnit } from "../src/studio/perfBrush";
import { CLAY, FURNITURE_AXIS, NONE, OAT, UI_MEASURE, detailOf, lookOf, lookUnits, planOf, rampLegend, reachWords, roomFill, saysTitleAgain, shaftNumber, wetOf } from "../src/studio/measureLook";

const unit = (t: number, extra: Partial<PaintUnit> = {}): PaintUnit => ({ apartment: "A", room: "a", t, miss: false, ...extra } as PaintUnit);

test("the lines the Archive has too, and ui's name of each; every other line is the studio's own", () => {
  assert.deepEqual(
    ["apartment-furniture-score", "daylight-depth", "hall-share", "walk-through-rooms", "wet-rooms-outside-wall", "shafts"].map(lookOf),
    ["furniture", "daylight", "efficiency", "walk", "wet", "shafts"],
  );
  assert.deepEqual([lookOf("room-elongation"), lookOf(null), lookOf(undefined)], [null, null, null]);
  assert.deepEqual(UI_MEASURE, { furniture: "furn", daylight: "day", efficiency: "eff", walk: "walk", wet: "wet", shafts: "shafts" });
});

test("the two ends and the neutral are ui's: clay the ramp's high end, oat its low end", () => {
  assert.deepEqual([CLAY, OAT, NONE], [MEASURE_RAMP[9], MEASURE_RAMP[0], MEASURE_NONE]);
});

test("the furniture score stands on the Archive's 70 to 100; other lines and a line with an axis of its own stay", () => {
  const u = { kind: "number", values: [] } as unknown as PerfUnits;
  assert.deepEqual(FURNITURE_AXIS, [70, 100]);
  assert.deepEqual(lookUnits("apartment-furniture-score", u)!.axis, [70, 100]);
  assert.equal(lookUnits("hall-share", u), u);
  assert.equal(lookUnits("apartment-furniture-score", null), null);
  const own = { ...u, axis: [0, 100] } as PerfUnits;
  assert.equal(lookUnits("apartment-furniture-score", own), own);
});

test("a room's colour: the ramp with good clay for the studio's own lines, the Archive's rule for the shared ones", () => {
  const room = { type: "Bedroom" }, hall = { type: "Corridor" };
  // a line only the studio has: the unit on the ramp, good (t 0) clay, poor (t 1) oat; no unit, the room's own colour
  assert.equal(roomFill(null, room, unit(0), true), MEASURE_RAMP[9]);
  assert.equal(roomFill(null, room, unit(1), true), MEASURE_RAMP[0]);
  assert.equal(roomFill(null, room, null, true), null);
  // the furniture score and the shafts: the ramp, a room without a value in the neutral, another apartment untouched
  assert.equal(roomFill("furniture", room, unit(0.2), true), MEASURE_RAMP[8]);
  assert.equal(roomFill("furniture", room, null, true), MEASURE_NONE);
  assert.equal(roomFill("furniture", room, null, false), null);
  assert.equal(roomFill("shafts", room, null, true), MEASURE_NONE);
  // daylight: the field is its colour
  assert.equal(roomFill("daylight", room, unit(0), true), null);
  // efficiency: the hall clay, the rooms oat
  assert.deepEqual([roomFill("efficiency", hall, unit(0.5), true), roomFill("efficiency", room, unit(0.5), true), roomFill("efficiency", room, null, false)], [CLAY, OAT, null]);
  // walk-through rooms: the room pointed at clay, the rest neutral
  assert.deepEqual([roomFill("walk", room, unit(1, { yes: true }), true), roomFill("walk", room, unit(0, { yes: false }), true), roomFill("walk", room, null, true)], [CLAY, NONE, NONE]);
  // wet rooms: without an outside wall (yes) clay, with one oat, a room that is not wet neutral
  assert.deepEqual([roomFill("wet", room, unit(1, { yes: true }), true), roomFill("wet", room, unit(0, { yes: false }), true), roomFill("wet", room, null, true), roomFill("wet", room, null, false)], [CLAY, OAT, NONE, null]);
});

test("an apartment as ui's interior: y turned up, rooms by the plan's letters, a room without a ring left out", () => {
  const p = planOf([
    { key: "a", type: "Bedroom", name: "Bedroom", area_m2: 12, rings: [[[0, 0], [3, 0], [3, 4], [0, 4]]] },
    { key: "b", type: "Bathroom", name: "Bathroom", area_m2: 4, rings: [] },
  ]);
  assert.deepEqual(p.rooms.map((r) => r.id), ["a"]);
  assert.deepEqual(p.rooms[0].polygon, [[0, -0], [3, -0], [3, -4], [0, -4]]);
  assert.equal(p.rooms[0].area, 12);
  const d = detailOf("A", { entrance: [1, 2], routes: { a: [[1, 2], [3, 4]] }, points: { a: [3, 4] }, entered_from: { a: "h" }, walk: ["a"] }, { b: true });
  assert.deepEqual(d.walk, { rooms: ["a"], entered_from: { a: "h" }, routes: { a: [[1, -2], [3, -4]] }, points: { a: [3, -4] }, entrance: [1, -2] });
  assert.deepEqual(d.wet, { b: true });
  const none = detailOf("B", null);
  assert.deepEqual([none.walk.rooms, none.walk.entrance, none.wet], [[], null, {}]);
});

test("the wet rooms' answers from the units (yes = without an outside wall), a shaft's number from its name", () => {
  assert.deepEqual(wetOf([unit(1, { room: "b", yes: true }), unit(0, { room: "c", yes: false }), unit(0, { room: null, yes: true }), unit(0, { room: "d" })]), { b: false, c: true });
  assert.deepEqual([shaftNumber("S3"), shaftNumber("S12 free"), shaftNumber("free"), shaftNumber(null)], [3, 12, undefined, undefined]);
});

test("the legend says which end is good: the poor end at the oat (left), the good end at the clay (right)", () => {
  const ends = { poor: "70", good: "100" };
  assert.deepEqual(rampLegend({ line: "apartment-furniture-score", title: "Furnishability", ends }), { label: "Furniture score per room", lo: "poor 70", hi: "100 good" });
  assert.deepEqual(rampLegend({ line: "room-elongation", title: "Proportions", ends: { poor: "2.5", good: "1.0" } }), { label: "Proportions", lo: "poor 2.5", hi: "1.0 good" });
  assert.equal(rampLegend({ line: "hall-share", title: "Efficiency", ends }), null, "its marks have a legend of their own");
  assert.equal(rampLegend({ line: "room-elongation", title: "Proportions" }), null);
  assert.equal(reachWords({ ends: { poor: "beyond reach", good: "within reach" } }), "wet rooms: pale beyond reach, clay within reach");
  assert.equal(reachWords({}), null);
});

test("the legend chip says a title once: the ramp's name goes where it only repeats it", () => {
  const ends = { poor: "2.5", good: "1.0" };
  assert.equal(saysTitleAgain({ line: "room-elongation", title: "Proportions", ends }, "Proportions: 3 apartments"), true);
  assert.equal(saysTitleAgain({ line: "apartment-furniture-score", title: "Furnishability", ends }, "Furnishability: 12 apartments"), false, "a name of its own stays");
  assert.equal(saysTitleAgain({ line: "room-elongation", title: "Proportions", ends: { poor: "2", good: "2", one: "same" } } as Parameters<typeof saysTitleAgain>[0], "Proportions: 3 apartments"), false, "the one value is no name");
  assert.equal(saysTitleAgain({ line: "hall-share", title: "Efficiency", ends }, "Efficiency: 22 coloured"), false, "marks of its own");
  assert.equal(saysTitleAgain(null, "Proportions"), false);
});
