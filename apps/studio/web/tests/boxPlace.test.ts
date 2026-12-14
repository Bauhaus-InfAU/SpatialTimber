// The context box of a selected room or apartment (AP51, H135; src/studio/boxPlace.ts): above the object's outline,
// centred on it, a small gap off, when there is room above it on screen; pinned to the top of the visible canvas when
// there is none (zoomed in), horizontally over the object as far as it fits; never over the object's middle. The room's
// name tag (ui/NameTag.tsx), the editor's room chip (ui/editor/Chips.tsx RoomChip) and the walls level's apartment chip
// (ui/editor/FloorLevel.tsx) place their box so; the canvas's small selection tag too (ui/DesignCanvas.tsx).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { BOX_GAP, BOX_H, BOX_PAD, boxAbove, coversMiddle, screenBox } from "../src/studio/boxPlace";
import type { ScreenBox } from "../src/studio/boxPlace";
import { RoomNameTag } from "../src/ui/NameTag";
import { RoomChip } from "../src/ui/editor/Chips";

const here = path.dirname(fileURLToPath(import.meta.url));
const SIZE = { w: 1000, h: 700 };
const W = 180;

test("above the object when there is room: centred on it, the gap off its outline, not over its middle", () => {
  const obj: ScreenBox = { x0: 300, y0: 200, x1: 500, y1: 400 };
  const p = boxAbove(obj, SIZE, W);
  assert.deepEqual(p, { left: 400 - W / 2, top: 200 - BOX_GAP - BOX_H, at: "above" });
  assert.ok(p.top + BOX_H <= obj.y0, "the box ends above the outline");
  assert.ok(!coversMiddle(p, W, BOX_H, obj));
  // just room above: still above
  const tight = { ...obj, y0: BOX_PAD + BOX_GAP + BOX_H, y1: 300 };
  assert.equal(boxAbove(tight, SIZE, W).at, "above");
  assert.equal(boxAbove(tight, SIZE, W).top, BOX_PAD);
  // near the canvas's side: kept inside it, still above
  const side = boxAbove({ x0: -50, y0: 300, x1: 60, y1: 380 }, SIZE, W);
  assert.equal(side.left, BOX_PAD);
  assert.equal(side.at, "above");
});

test("pinned to the top of the canvas when there is no room above (zoomed in), over the object as far as it fits, never over its middle", () => {
  // a room larger than the screen: its top above the canvas, its middle on screen
  const big: ScreenBox = { x0: -400, y0: -300, x1: 1400, y1: 1000 };
  const p = boxAbove(big, SIZE, W);
  assert.equal(p.at, "top");
  assert.equal(p.top, BOX_PAD);
  assert.equal(p.left, 500 - W / 2, "centred on the part of the object on screen");
  assert.ok(!coversMiddle(p, W, BOX_H, big));
  // an object just below the top edge: no room above, pinned at the top over it
  const near: ScreenBox = { x0: 600, y0: 20, x1: 900, y1: 400 };
  const q = boxAbove(near, SIZE, W);
  assert.deepEqual(q, { left: 750 - W / 2, top: BOX_PAD, at: "top" });
  assert.ok(!coversMiddle(q, W, BOX_H, near));
  // partly off the right edge: over the part on screen, inside the canvas
  const off: ScreenBox = { x0: 900, y0: -100, x1: 1600, y1: 600 };
  const r = boxAbove(off, SIZE, W);
  assert.equal(r.at, "top");
  assert.equal(r.left, SIZE.w - W - BOX_PAD);
});

test("never over the middle: a flat object whose middle lies in the top row goes below it, or beside the middle when it fills the canvas", () => {
  const flat: ScreenBox = { x0: 200, y0: 5, x1: 600, y1: 35 };
  const p = boxAbove(flat, SIZE, W);
  assert.equal(p.at, "below");
  assert.equal(p.top, 35 + BOX_GAP);
  assert.ok(!coversMiddle(p, W, BOX_H, flat));
  // a box filling the canvas from far above to far below whose middle lies in the top row: beside the middle
  const odd: ScreenBox = { x0: 0, y0: -2000, x1: 1000, y1: 2040 };
  const q = boxAbove(odd, SIZE, W);
  assert.equal(q.top, BOX_PAD);
  assert.ok(!coversMiddle(q, W, BOX_H, odd), JSON.stringify(q));
  // a sweep of objects over the screen: the box never covers the middle and stays inside the canvas; above wherever
  // there is room above
  let n = 0;
  for (let x = -600; x <= 1200; x += 75)
    for (let y = -600; y <= 900; y += 50)
      for (const [w, h] of [[40, 30], [200, 160], [900, 700], [2400, 1800]]) {
        const o: ScreenBox = { x0: x, y0: y, x1: x + w, y1: y + h };
        const b = boxAbove(o, SIZE, W);
        n++;
        assert.ok(!coversMiddle(b, W, BOX_H, o), `${JSON.stringify(o)} -> ${JSON.stringify(b)}`);
        assert.ok(b.left >= BOX_PAD && b.left + W <= SIZE.w - BOX_PAD && b.top >= BOX_PAD && b.top + BOX_H <= SIZE.h - BOX_PAD, `${JSON.stringify(o)} -> ${JSON.stringify(b)}`);
        if (o.y0 - BOX_GAP - BOX_H >= BOX_PAD && o.y0 - BOX_GAP - BOX_H <= SIZE.h - BOX_H - BOX_PAD) assert.equal(b.at, "above");
      }
  assert.ok(n > 2000);
  assert.deepEqual(screenBox({ x: 5, y: 9 }, { x: 1, y: 2 }), { x0: 1, y0: 2, x1: 5, y1: 9 });
});

test("the room's name tag and the editor's room chip sit above the room, not on its label point; the boxes' content unchanged", () => {
  const box: ScreenBox = { x0: 300, y0: 260, x1: 520, y1: 420 };
  const style = (out: string) => {
    const m = out.match(/style="left:([\d.]+)px;top:([\d.]+)px"/);
    assert.ok(m, out);
    return { left: Number(m![1]), top: Number(m![2]) };
  };
  const tag = renderToString(createElement(RoomNameTag, { box, size: SIZE, name: "Bedroom 2", area: "12.5 m²", type: "Bedroom", open: false, onToggle: () => undefined, onRetype: () => undefined, sheet: null, onOpenSheet: () => undefined, editable: true }));
  assert.equal(style(tag).top, 260 - BOX_GAP - BOX_H);
  assert.ok(tag.includes("Bedroom 2") && tag.includes("12.5 m²"));
  const chip = renderToString(createElement(RoomChip, { box, size: SIZE, name: "Bedroom 2", area: "12.5 m²", open: false, onToggle: () => undefined, types: ["Bedroom"], zones: [], current: "Bedroom", onPick: () => undefined, onRemove: () => undefined }));
  assert.equal(style(chip).top, 260 - BOX_GAP - BOX_H);
  assert.ok(chip.includes("Remove this room"), "the remove chip beside it as before");
  // zoomed in: the room fills the canvas, the tag at the top
  const zoomed = renderToString(createElement(RoomNameTag, { box: { x0: -200, y0: -150, x1: 1300, y1: 900 }, size: SIZE, name: "Bedroom 2", area: "12.5 m²", type: "Bedroom", open: false, onToggle: () => undefined, onRetype: () => undefined, sheet: null, onOpenSheet: () => undefined, editable: true }));
  assert.equal(style(zoomed).top, BOX_PAD);
  // the walls level's apartment chip and the canvas's selection tag use the same placement (no box over the middle)
  const src = (f: string) => readFileSync(path.join(here, "..", "src", ...f.split("/")), "utf8");
  assert.match(src("ui/editor/FloorLevel.tsx"), /const place = boxAbove\(box, size, width\);/);
  assert.doesNotMatch(src("ui/editor/FloorLevel.tsx"), /chipPlace\(at, 1, "below", -15/);
  assert.match(src("ui/DesignCanvas.tsx"), /boxAbove\(screenBox\(toScreen\(\{ x: ob\.minX, y: ob\.minY \}\), toScreen\(\{ x: ob\.maxX, y: ob\.maxY \}\)\), size, wPx, 18\)/);
  assert.doesNotMatch(src("ui/DesignCanvas.tsx"), /p\.c\.y - u\(34\)/);
});
