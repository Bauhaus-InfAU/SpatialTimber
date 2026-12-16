// Q7 (the architect on the rebuilt studio, 2026-12-11: "i want to move this partition wall, but i do not see the handle"): a
// handle at the middle of every wall between two apartments that Q1's drag moves, in Apartments and Walls, the plan's
// corner handle with the wall's resize cursor; beside a locked apartment muted with a lock, its title Q1's refusal; none
// with the switch `q1` off (version 53). The pure rules on a hand-made two-apartment floor, then their wiring in the
// components (read as source, as tests/q1.test.ts does).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { startFloor, floorSegments } from "../src/studio/editor/floor";
import type { FloorSource, HerPoint } from "../src/studio/editor/floor";
import { closedWallCursor, closedWallPress, closedWallRefusal, floorTargetAt, handleTitle, handlesShown, wallHandles } from "../src/studio/editor/gestures";
import type { FloorHitInput } from "../src/studio/editor/gestures";

const G = 0.625;
const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");

/** A rectangle of cells as her ring (counter-clockwise, closed, metres). */
const rect = (i0: number, j0: number, w: number, h: number): HerPoint[] =>
  [[i0, j0], [i0 + w, j0], [i0 + w, j0 + h], [i0, j0 + h], [i0, j0]].map(([x, y]) => ({ x: x * G, y: y * G }));

/** F3-01 (6 x 8 cells) left of F3-02 (6 x 8 cells), side by side on floor 3; nothing else. */
function twoApartments(): FloorSource {
  return {
    floors: [{ floor: 3, units: [
      { id: "u1", typeName: "2r", rings: [rect(0, 0, 6, 8)], entrance: null },
      { id: "u2", typeName: "3r", rings: [rect(6, 0, 6, 8)], entrance: null },
    ] }],
    apartments: [{ id: "F3-01", floor: 3, unitId: "u1" }, { id: "F3-02", floor: 3, unitId: "u2" }],
    designs: {},
    G,
  };
}

const segs = () => floorSegments(startFloor(twoApartments()), 3);
const open = { wallsOpen: false, q1: true };

test("the handles of a two-apartment floor: one, at the middle of the wall between them, left-right", () => {
  const movable = segs().filter((s) => s.movable);
  assert.equal(movable.length, 1, "one wall between the two apartments");
  const hs = wallHandles(segs(), () => false, open);
  assert.equal(hs.length, 1, "one handle, none on the outer walls");
  const [h] = hs;
  assert.equal(h.seg.axis, "v");
  assert.equal(h.seg.line, 6);
  assert.deepEqual([h.seg.low, h.seg.high].sort(), ["F3-01", "F3-02"]);
  assert.deepEqual(h.at, [6, 4], "at the wall's middle (grid units)");
  assert.equal(h.cursor, "ew-resize", "an upright wall moves left and right");
  assert.equal(h.refusal, null);
});

test("a level wall's handle moves up and down", () => {
  const s: FloorSource = {
    ...twoApartments(),
    floors: [{ floor: 3, units: [
      { id: "u1", typeName: "2r", rings: [rect(0, 0, 8, 5)], entrance: null },
      { id: "u2", typeName: "3r", rings: [rect(0, 5, 8, 5)], entrance: null },
    ] }],
  };
  const hs = wallHandles(floorSegments(startFloor(s), 3), () => false, open);
  assert.equal(hs.length, 1);
  assert.equal(hs[0].seg.axis, "h");
  assert.deepEqual(hs[0].at, [4, 5]);
  assert.equal(hs[0].cursor, "ns-resize");
  assert.equal(closedWallCursor({ axis: "v" }, null), "ew-resize");
  assert.equal(closedWallCursor({ axis: "h" }, null), "ns-resize");
});

test("beside a locked apartment: the handle stays, muted, its title Q1's refusal, the disabled cursor", () => {
  const hs = wallHandles(segs(), (a) => a === "F3-01", open);
  assert.equal(hs.length, 1);
  const why = closedWallRefusal(hs[0].seg, (a) => a === "F3-01");
  assert.equal(hs[0].refusal, why);
  assert.equal(hs[0].refusal, `the wall between ${hs[0].seg.low} and ${hs[0].seg.high} stays: F3-01 is locked (unlock to move it)`);
  assert.equal(handleTitle(hs[0].refusal!), `The wall between ${hs[0].seg.low} and ${hs[0].seg.high} stays: F3-01 is locked (unlock to move it)`);
  assert.equal(hs[0].cursor, "not-allowed");
});

test("none with the switch off (version 53), none while the walls are the open layer (Floor's edit of the outlines)", () => {
  assert.deepEqual(wallHandles(segs(), () => false, { wallsOpen: false, q1: false }), []);
  assert.deepEqual(wallHandles(segs(), () => false, { wallsOpen: true, q1: true }), []);
  const floor = src("ui/editor/FloorLevel.tsx");
  assert.match(floor, /\{view\.wallsOpen === false && REQUEST_ON\.q1 && \(\n\s*<g className="ex-wallhandles">/, "drawn only behind the switch, walls closed");
  assert.match(floor, /handlesShown\(wallHandles\(floorSegments\(st, fl\.floor\), lockedOf\(view\), \{ wallsOpen: view\.wallsOpen !== false, q1: REQUEST_ON\.q1 \}\), shown\)/);
  assert.match(floor, /if \(only !== null && only !== undefined && fi !== only\) return null;/, "on the floor shown only");
});

test("a press on the handle is a press on its wall: the same held-back press as Q1's, so the same drag", () => {
  const all = segs();
  const [h] = wallHandles(all, () => false, open);
  const inp: FloorHitInput = { segs: all, entrances: [], grip: null, aptAt: () => "F3-01", G };
  // the mouse's pick tolerance is 6 px; the handle (ui's capsule) is 30 px along the wall and 10 px across it: every
  // point of it lies at most 5 px across the wall
  const px = 0.02;   // metres per screen pixel
  const tol = 6 * px;
  for (const [along, across] of [[0, 0], [15, 5], [-15, -5], [15, -5], [-15, 5], [5, 5], [-5, -5]]) {
    const [dx, dy] = h.seg.axis === "v" ? [across, along] : [along, across];
    const p: [number, number] = [h.at[0] + (dx * px) / G, h.at[1] + (dy * px) / G];
    const t = floorTargetAt(inp, p, tol);
    assert.equal(t.kind, "wall", `the handle's point (${along} along, ${across} across) px hits the wall`);
    if (t.kind === "wall") assert.equal(t.seg.id, h.seg.id);
    assert.equal(closedWallPress(t, open), true, "held back for Q1's drag");
  }
  // the handle draws no drag of its own: it lets the pointer through to the canvas, whose press is floorDown's
  const floor = src("ui/editor/FloorLevel.tsx");
  const comp = floor.slice(floor.indexOf("export function WallHandleSvg"), floor.indexOf("export function FloorSvg"));
  assert.ok(comp.length > 0);
  assert.doesNotMatch(comp, /onPointer|onMouse|onClick/, "no handler of its own: Q1's code path only");
  assert.match(comp, /<g className=\{`ex-wallhandle\$\{h\.refusal \? " locked" : ""\}`\} data-wall=\{h\.seg\.id\}>\s*<SideHandle [^>]*line=\{false\} \/>/, "the shared side handle (ui's capsule), without a line of its own");
  assert.doesNotMatch(comp, /<rect|<path|st-plan-handle/, "no handle drawn by the studio");
  const side = src("ui/SideHandle.tsx");
  assert.match(side, /import \{ PlanCentreLines \} from "@spatialtimber\/ui";/, "drawn by ui");
  assert.doesNotMatch(side, /onPointer|onMouse|onClick/);
  assert.match(comp, /<Icon name="lock" \/>/, "the studio's lock");
  assert.match(comp, /<title>\{title\}<\/title>/);
  const css = src("styles/editor.css");
  assert.match(css, /\.ex-wallhandles \.ex-wallhandle \{ pointer-events: none; \}/);
  assert.match(css, /\.sd-handle \{ pointer-events: none; \}/, "the shared handle never takes the pointer");
  const q7 = css.split("\n").filter((l) => l.includes("ex-wallhandle"));
  assert.ok(q7.length >= 4);
  for (const l of q7) assert.doesNotMatch(l, /#[0-9a-fA-F]{3,8}\b|rgba?\(/, "colours from tokens only");
});

test("the cursor over a wall Q1 takes, set while hovering", () => {
  const floor = src("ui/editor/FloorLevel.tsx");
  assert.match(floor, /view\.setCursor\?\.\(latent && t0\.kind === "wall" \? closedWallCursor\(t0\.seg, closedWallRefusal\(t0\.seg, lockedOf\(view\)\)\) : floorCursorOf\(t\)\);/);
});

test("the handles are not drawn permanently: the wall under the pointer, the wall selected, the walls round a selected apartment", () => {
  const hs = wallHandles(segs(), () => false, { wallsOpen: false, q1: true });
  assert.ok(hs.length >= 1);
  const h = hs[0];
  assert.deepEqual(handlesShown(hs, { hover: null, sel: null, apartments: new Set() }), [], "none at rest");
  assert.ok(handlesShown(hs, { hover: h.seg.id, sel: null, apartments: new Set() }).includes(h));
  assert.ok(handlesShown(hs, { hover: null, sel: h.seg.id, apartments: new Set() }).includes(h));
  assert.ok(handlesShown(hs, { hover: null, sel: null, apartments: new Set([h.seg.low]) }).includes(h));
  assert.ok(handlesShown(hs, { hover: null, sel: null, apartments: new Set([h.seg.high]) }).includes(h));
  assert.deepEqual(handlesShown(hs, { hover: "none", sel: "none", apartments: new Set(["none"]) }), []);
});
