// Comment anchors and Select hits on a fixture stack (fixtures/canvas.json): a point resolves to its floor, apartment,
// the room of the design drawn there and that design, stored in the floor's own frame and drawn back where it was.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { anchorAt, anchorPlace, anchorPoint, hitAt } from "../src/studio/anchor";
import type { CanvasModel } from "../src/studio/anchor";

const fx = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "canvas.json"), "utf8"));
const m = fx as CanvasModel;

test("a point in a room of a drawn design: floor, apartment, room, design, outline key", () => {
  const a = anchorAt({ x: 3, y: 16 }, m);
  assert.deepEqual(a, { x: 3, y: 4, floor: 1, apartment: "F2-01", room: { key: "a", name: "living room" }, design: "J7/F2-01/A", outline_key: "0123456789abcdef" });
  assert.equal(anchorAt({ x: 8.5, y: 13 }, m).room?.name, "bedroom 1");
  assert.equal(anchorPlace(a), "F2-01, living room");
});

test("an apartment without a design, a point between apartments, a point outside", () => {
  const b = anchorAt({ x: 15, y: 4 }, m);
  assert.equal(b.floor, 0);
  assert.equal(b.apartment, "F1-02");
  assert.equal(b.room, null);
  assert.equal(b.design, null);
  const c = anchorAt({ x: 5, y: 8.6 }, m);
  assert.deepEqual([c.floor, c.apartment], [0, null]);
  assert.equal(anchorPlace(c), "floor 1");
  const d = anchorAt({ x: 50, y: 50 }, m);
  assert.deepEqual([d.floor, d.apartment, d.x, d.y], [null, null, 50, 50]);
  assert.equal(anchorPlace(d), "outside the building");
});

test("an anchor is drawn back where it was clicked", () => {
  for (const p of [{ x: 3, y: 16 }, { x: 15, y: 4 }, { x: 5, y: 8.6 }, { x: 50, y: 50 }]) assert.deepEqual(anchorPoint(anchorAt(p, m), m), p);
});

test("a Select click hits the apartment and the room under it", () => {
  assert.deepEqual(hitAt({ x: 8, y: 14 }, m), { apartment: "F2-01", room: { key: "b", name: "bedroom 1" }, design: "J7/F2-01/A" });
  assert.deepEqual(hitAt({ x: 12, y: 2 }, m), { apartment: "F1-02", room: null, design: null });
  assert.equal(hitAt({ x: 5, y: 9 }, m), null);
});

test("IN97 (H333): with one floor shown a point resolves on that floor only", () => {
  // floor 2 shown: its apartment is hit, floor 1's place gives nothing (it is hidden)
  assert.deepEqual(hitAt({ x: 8, y: 14 }, { ...m, only: 1 }), { apartment: "F2-01", room: { key: "b", name: "bedroom 1" }, design: "J7/F2-01/A" });
  assert.equal(hitAt({ x: 12, y: 2 }, { ...m, only: 1 }), null);
  assert.equal(anchorAt({ x: 5, y: 8.6 }, { ...m, only: 1 }).floor, null);
  // floor 1 shown: the reverse
  assert.equal(hitAt({ x: 8, y: 14 }, { ...m, only: 0 }), null);
  assert.equal(hitAt({ x: 12, y: 2 }, { ...m, only: 0 })?.apartment, "F1-02");
  // null: every floor, as before
  assert.equal(hitAt({ x: 12, y: 2 }, { ...m, only: null })?.apartment, "F1-02");
});
