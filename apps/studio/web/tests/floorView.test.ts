// IN97 (H333): the top view's floor selector (studio/floorView.ts). One floor shown at the first floor's place over the
// map (the stack looked at `offset * f` lower down, the other floors cut away), or all with the map faded; a change is a
// short eased move of the pose. Pure.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bandOf, clampPick, clipOf, ease, floorForSelection, floorKey, floorsShown, lerpPose, poseOf, shiftView, unshiftView } from "../src/studio/floorView";

test("a pick's pose: one floor with the map, all without; picks kept within the floors there are", () => {
  assert.deepEqual(poseOf(1, 3), { f: 1, a: 1, b: 1, map: 1 });
  assert.deepEqual(poseOf("all", 3), { f: 0, a: 0, b: 2, map: 0 });
  assert.equal(clampPick(5, 3), 2);
  assert.equal(clampPick(-1, 3), 0);
  assert.equal(clampPick("all", 1), 0, "one floor: nothing to roll out");
});

test("the move is eased and lands on the pick's pose", () => {
  assert.equal(ease(0), 0);
  assert.equal(ease(1), 1);
  assert.ok(ease(0.25) < 0.25 && ease(0.75) > 0.75);
  const p = poseOf(2, 3), q = poseOf("all", 3);
  assert.deepEqual(lerpPose(p, q, 0), p);
  assert.deepEqual(lerpPose(p, q, 1), q);
  const mid = lerpPose(p, q, 0.5);
  assert.ok(mid.f === 1 && mid.a === 1 && mid.b === 2 && mid.map === 0.5);
});

test("the camera means the floor shown at the first floor's place: the stack is looked at offset * f lower down", () => {
  const cam = { metresAcross: 60, centerX: 5, centerY: 7 };
  const v = shiftView(cam, 2 * 17.5);
  assert.deepEqual(v, { metresAcross: 60, centerX: 5, centerY: 42 });
  assert.deepEqual(unshiftView(v, 35), cam);
  assert.equal(shiftView(cam, 0), cam);
});

test("the band of the floors shown runs from the middle of the gap above to the middle of the gap under; none with all", () => {
  // the outline from y 0 to 12, the floors 17.5 apart: gaps of 5.5 m
  assert.deepEqual(bandOf(poseOf(0, 3), 3, 0, 12, 17.5), [-2.75, 14.75]);
  assert.deepEqual(bandOf(poseOf(1, 3), 3, 0, 12, 17.5), [14.75, 32.25]);
  assert.equal(bandOf(poseOf("all", 3), 3, 0, 12, 17.5), null);
  assert.equal(bandOf(poseOf(0, 1), 1, 0, 12, 17.5), null);
  assert.deepEqual(bandOf(poseOf(1, 3), 3, 0, 12, 17.5, true), [12, 32.25], "the chips' band: the gap above floor 2 is its own");
  // on screen: floor 2 shown, the view on it, 10 px per metre on a 600 x 400 canvas
  const view = shiftView({ metresAcross: 60, centerX: 0, centerY: 6 }, 17.5);
  const c = clipOf([14.75, 32.25], view, 600, 400);
  assert.ok(Math.abs(c.top - (200 + (14.75 - 23.5) * 10)) < 1e-9 && Math.abs(c.bottom - (400 - (200 + (32.25 - 23.5) * 10))) < 1e-9);
  assert.deepEqual(clipOf([-100, 100], view, 600, 400), { top: 0, bottom: 0 });
});

test("the floors a moving pose shows", () => {
  assert.deepEqual(floorsShown(poseOf(1, 3), 3), [1]);
  assert.deepEqual(floorsShown(poseOf("all", 3), 3), [0, 1, 2]);
  assert.deepEqual(floorsShown({ f: 1.5, a: 1.5, b: 1.5, map: 1 }, 3), [1, 2]);
});

test("PageUp and PageDown step through the floors and all; nothing else, nothing with one floor", () => {
  assert.equal(floorKey("PageUp", 0, 3), 1);
  assert.equal(floorKey("PageUp", 2, 3), "all");
  assert.equal(floorKey("PageUp", "all", 3), null);
  assert.equal(floorKey("PageDown", "all", 3), 2);
  assert.equal(floorKey("PageDown", 0, 3), null);
  assert.equal(floorKey("1", 0, 3), null, "the digits stay the walls proposal's");
  assert.equal(floorKey("PageUp", 0, 1), null);
});

test("a selection on a floor not shown switches to its floor; one on the floor shown, or with all, does not", () => {
  const fl = (id: string) => ({ "F1-01": 0, "F2-03": 1, "F3-02": 2 } as Record<string, number>)[id] ?? null;
  const sel = (...ids: string[]) => ids.map((apartment) => ({ apartment }));
  assert.equal(floorForSelection(sel("F2-03"), fl, 0), 1);
  assert.equal(floorForSelection(sel("F2-03"), fl, 1), null);
  assert.equal(floorForSelection(sel("F1-01", "F3-02"), fl, 1), 2, "the last item's floor");
  assert.equal(floorForSelection(sel("F1-01", "F3-02"), fl, 0), null, "one item lies on the floor shown");
  assert.equal(floorForSelection(sel("F2-03"), fl, "all"), null);
  assert.equal(floorForSelection(sel("X"), fl, 0), null);
});
