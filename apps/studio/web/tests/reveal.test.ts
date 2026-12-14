// Showing what a reference points at (PERFORMANCE.md 5.3; T018 H106; src/studio/reveal.ts): the view the canvas chooses
// when the Design performance panel selects a room or an apartment. In view with a margin and readable: the view stays.
// Off screen: a pan at the same zoom when the box fits, else the box fitted. Very small on screen: the room's apartment
// fitted, when that really zooms in. The channel from the panel to the canvas. The canvas is 1000 by 700 px throughout.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fitBox } from "../src/studio/editor/gestures";
import type { Box, View } from "../src/studio/editor/gestures";
import { REVEAL_EDGE, REVEAL_MIN_PX, onReveal, requestReveal, revealBoxes, revealFor, revealView, ringsBox } from "../src/studio/reveal";
import type { RevealGeo } from "../src/studio/reveal";
import type { SelectionItem } from "../src/studio/contract";

const SIZE = { w: 1000, h: 700 };
/** A view centred on (cx, cy), `across` metres across the 1000 px canvas. */
const at = (across: number, cx = 0, cy = 0): View => ({ metresAcross: across, centerX: cx, centerY: cy });
const box = (x: number, y: number, w: number, h: number): Box => ({ minX: x, minY: y, maxX: x + w, maxY: y + h });
/** The metres per pixel and the pixels of a larger side, to keep the numbers below honest. */
const px = (b: Box, t: View) => Math.max(b.maxX - b.minX, b.maxY - b.minY) / (t.metresAcross / SIZE.w);

// an apartment of 10 by 8 m with a living room of 4 by 3 m and a closet of 0.7 by 0.7 m inside it
const APT = box(-5, -4, 10, 8);
const ROOM = box(-3, -2, 4, 3);
const CLOSET = box(2, 1, 0.7, 0.7);

test("in view with a margin and readable: the view stays", () => {
  const t = at(40);
  assert.ok(px(ROOM, t) > REVEAL_MIN_PX, "the room is readable here");
  assert.equal(revealView(ROOM, APT, t, SIZE), null);
  assert.equal(revealView(APT, APT, t, SIZE), null);
});

test("off screen at a readable zoom: a pan to the box, the zoom is not touched", () => {
  const t = at(40);
  const far = box(100, 20, 4, 3);
  assert.ok(px(far, t) > REVEAL_MIN_PX);
  const r = revealView(far, box(95, 16, 10, 8), t, SIZE);
  assert.deepEqual(r, { kind: "pan", centerX: 102, centerY: 21.5 });
  // the pan puts the box inside the view with its margin
  const after = at(40, 102, 21.5);
  const k = after.metresAcross / SIZE.w;
  assert.ok(far.minX >= after.centerX - (SIZE.w * k * (1 - 2 * REVEAL_EDGE)) / 2 && far.maxX <= after.centerX + (SIZE.w * k * (1 - 2 * REVEAL_EDGE)) / 2);
  assert.ok(far.minY >= after.centerY - (SIZE.h * k * (1 - 2 * REVEAL_EDGE)) / 2 && far.maxY <= after.centerY + (SIZE.h * k * (1 - 2 * REVEAL_EDGE)) / 2);
});

test("in view but at the edge: panned, a box touching the edge is not in view with a margin", () => {
  const t = at(40);   // 40 m across, 28 m high: the right edge is at x = 20, the margin starts at 20 - 2.4 = 17.6
  const edge = box(16, -1, 4, 2);
  const r = revealView(edge, edge, t, SIZE);
  assert.deepEqual(r, { kind: "pan", centerX: 18, centerY: 0 });
  assert.equal(revealView(box(13, -1, 4, 2), box(13, -1, 4, 2), t, SIZE), null, "17 m is inside the margin");
});

test("very small on screen: the room's apartment is fitted (the zoom comes in)", () => {
  const t = at(100);   // 10 px per metre: the room is 40 px
  assert.ok(px(ROOM, t) < REVEAL_MIN_PX);
  const r = revealView(ROOM, APT, t, SIZE);
  assert.deepEqual(r, { kind: "zoom", box: APT });
  assert.ok(fitBox(APT, SIZE).metresAcross < t.metresAcross, "it really zooms in");
});

test("very small and off screen: zoomed in on the apartment as well", () => {
  const t = at(100, 300, 300);
  const r = revealView(ROOM, APT, t, SIZE);
  assert.deepEqual(r, { kind: "zoom", box: APT });
});

test("a small room in an apartment that fills the canvas already: no nudging of the zoom", () => {
  const t = at(16);   // the apartment fills the canvas, the closet is 44 px
  assert.ok(px(CLOSET, t) < REVEAL_MIN_PX);
  assert.ok(fitBox(APT, SIZE).metresAcross >= t.metresAcross * 0.8, "fitting the apartment would barely change the view");
  assert.equal(revealView(CLOSET, APT, at(16, 0, 0), SIZE), null);
  // off screen at that zoom it only pans
  const r = revealView(CLOSET, APT, at(16, 30, 0), SIZE);
  assert.equal(r?.kind, "pan");
  assert.ok(r?.kind === "pan" && Math.abs(r.centerX - 2.35) < 1e-9 && Math.abs(r.centerY - 1.35) < 1e-9);
});

test("a box larger than the view with its margin: fitted, zooming out", () => {
  const t = at(40);
  const wide = box(-30, -5, 60, 10);
  const r = revealView(wide, wide, t, SIZE);
  assert.deepEqual(r, { kind: "zoom", box: wide });
  assert.ok(fitBox(wide, SIZE).metresAcross > t.metresAcross);
});

test("the zoom is never changed for a box that is readable, whatever the pan", () => {
  for (const [cx, cy] of [[60, 0], [-60, 10], [0, 50], [30, -40]] as const) {
    const t = at(40);
    const b = box(cx, cy, 4, 3);
    const r = revealView(b, box(cx - 3, cy - 2.5, 10, 8), t, SIZE);
    assert.equal(r?.kind, "pan", `${cx},${cy}`);
  }
});

// ── the boxes of a selection ─────────────────────────────────────────────────────────────────────────────────────────

const rooms: Record<string, Box> = { "A1|living": ROOM, "A2|bath": box(40, 0, 2, 3) };
const apts: Record<string, Box> = { A1: APT, A2: box(35, -2, 10, 8), A3: box(80, 0, 10, 8) };
const geo: RevealGeo = { room: (a, k) => rooms[`${a}|${k}`] ?? null, apartment: (a) => apts[a] ?? null };
const room = (apartment: string, key: string): SelectionItem => ({ apartment, room: { key } as SelectionItem["room"], design: null });
const apt = (apartment: string): SelectionItem => ({ apartment, room: null, design: null });

test("a room's box is the target and its apartment the context; an apartment is both", () => {
  assert.deepEqual(revealBoxes([room("A1", "living")], geo), { target: ROOM, context: APT });
  assert.deepEqual(revealBoxes([apt("A3")], geo), { target: apts.A3, context: apts.A3 });
});

test("a room the canvas does not draw falls back to its apartment; an unknown apartment is left out", () => {
  assert.deepEqual(revealBoxes([room("A1", "gone")], geo), { target: APT, context: APT });
  assert.deepEqual(revealBoxes([apt("nope"), apt("A3")], geo), { target: apts.A3, context: apts.A3 });
  assert.equal(revealBoxes([apt("nope")], geo), null);
  assert.equal(revealBoxes([], geo), null);
});

test("several references (Select all): the union is brought into view", () => {
  const b = revealBoxes([room("A1", "living"), room("A2", "bath")], geo);
  assert.deepEqual(b?.target, { minX: -3, minY: -2, maxX: 42, maxY: 3 });
  assert.deepEqual(b?.context, { minX: -5, minY: -4, maxX: 45, maxY: 6 });
  // 45 m wide does not fit a 40 m view with its margin: fitted
  const r = revealFor([room("A1", "living"), room("A2", "bath")], geo, at(40), SIZE);
  assert.deepEqual(r, { kind: "zoom", box: b?.target });
});

test("revealFor: nothing to show means no change", () => {
  assert.equal(revealFor([apt("nope")], geo, at(40), SIZE), null);
  assert.equal(revealFor([room("A1", "living")], geo, at(40), SIZE), null);
});

test("ringsBox: the box of the rings moved down by the floor's offset", () => {
  assert.deepEqual(ringsBox([[[0, 0], [4, 0], [4, 3]], [[1, 1], [2, 5]]], 10), { minX: 0, minY: 10, maxX: 4, maxY: 15 });
  assert.equal(ringsBox([]), null);
  assert.equal(ringsBox([[]]), null);
});

// ── the channel from the panel to the canvas ─────────────────────────────────────────────────────────────────────────

test("requestReveal reaches every listener once, nothing for an empty selection, nothing after unsubscribing", () => {
  const seen: string[][] = [];
  const off = onReveal((items) => seen.push(items.map((x) => x.apartment)));
  requestReveal([apt("A1"), apt("A2")]);
  requestReveal([]);
  assert.deepEqual(seen, [["A1", "A2"]]);
  off();
  requestReveal([apt("A3")]);
  assert.deepEqual(seen, [["A1", "A2"]]);
});

// ── a click on a bar of a line's histogram (PERFORMANCE.md 8.2, AP46; H123) ─────────────────────────────────────────

test("a click on a bar zooms to its units every time: the box of their apartments fitted, also when they are in view", () => {
  const t = at(40);
  const items = [room("A1", "living"), room("A2", "bath")];
  assert.equal(revealFor([room("A1", "living")], geo, t, SIZE), null, "a reference in view and readable: the view stays");
  assert.deepEqual(revealFor([room("A1", "living")], geo, t, SIZE, REVEAL_MIN_PX, true), { kind: "zoom", box: APT }, "a bar: its room's apartment fitted");
  assert.deepEqual(revealFor(items, geo, t, SIZE, REVEAL_MIN_PX, true), { kind: "zoom", box: { minX: -5, minY: -4, maxX: 45, maxY: 6 } }, "two apartments: both");
  assert.equal(revealFor([apt("Z9")], geo, t, SIZE, REVEAL_MIN_PX, true), null, "nothing placed: nothing");
  const seen: [string[], boolean][] = [];
  const off = onReveal((xs, fit) => seen.push([xs.map((x) => x.apartment), fit]));
  requestReveal([apt("A1")]);
  requestReveal([apt("A2")], true);
  off();
  assert.deepEqual(seen, [[["A1"], false], [["A2"], true]]);
});
