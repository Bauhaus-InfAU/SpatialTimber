// The editor's gestures (src/studio/editor/gestures.ts, EDITOR.md 3.3 to 3.5): what a press lands on in the order of 3.3,
// the thresholds and tolerances per pointer type, what a click and a drag do, the keys of 3.4 turned into steps, the
// order of Esc, two-finger pan and zoom, the view fitted to an apartment. Since N1 (EDITOR2.md 3.1, 3.3, 3.4): a press
// moving along a wall marks a stretch, across it moves the wall; Shift+click adds and removes walls of the selection;
// the arrows and Delete on several walls and on a stretch; a dragged wall pausing at each detent. Since N3 (EDITOR2.md
// 4.1, 4.2, 4.6; AP44 supersedes AP29's "a drag inside a room draws nothing"): a drag on the floor or from a wall point
// draws a wall chain (on touch the floor only after a hold), a room's name is taken before the floor, the end handles of
// a selected free-standing wall, W, Enter and Esc in W mode. Since N4 (EDITOR2.md 3.6, 4.5, 4.6): a selected door's end
// handles, O on a wall or stretch, W on a stretch or room line, D. Since N5 (EDITOR2.md 4.4, 4.6): a room's name dragged
// moves the room, its cursor "move", Shift+click on names selects several rooms, the arrows move the selected rooms.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ENTER_REFUSED } from "../../src/studio/editor/check";
import { wallPointsOf } from "../../src/studio/editor/cut";
import { FIXED, aptOfRegion, floorSegments, startFloor } from "../../src/studio/editor/floor";
import type { FloorIn, FloorState } from "../../src/studio/editor/floor";
import { regionAt } from "../../src/studio/editor/grid";
import { canRedoFloor, canUndoFloor, dropFloorRefused, enterRefusal, floorHistory, pushFloor, redoFloor, releaseSteps, undoFloor, wallsUnsaved } from "../../src/studio/editor/outside";
import { apply } from "../../src/studio/editor/ops";
import { moveRange, segmentsOfState } from "../../src/studio/editor/move";
import { findSegment, refOf } from "../../src/studio/editor/segments";
import type { Shown } from "../../src/studio/editor/furniture";
import {
  DRAG_PX, PICK_PX, alongWall, boxInView, clickOf, cursorOf, detentSteps, dragOf, escapeAction, fillsLessThanHalf, fitBox, floorCursorOf, floorDragOf,
  floorRestWords, floorTakes, floorTargetAt, gripOf, isDoubleTap, isDragMove, keyAction, nearestPoint, pieceKeyMove, pinchView, pointerKind, pointsNear, restWords,
  roomKeyLeg, shiftClickOf, stretchOf, targetAt, wallKeySteps, worldAt,
} from "../../src/studio/editor/gestures";
import type { FloorTarget, HitInput, Target } from "../../src/studio/editor/gestures";
import { J22, J22_ENTRANCE, ctxOf, mk, st } from "./helpers";

const G = 0.625;
// y = 4 at the top: a living room and a bedroom over a hall, a bathroom below it; the entrance on the left of the hall
const PLAN = mk(
  ["lllbbbb", "lllbbbb", "hhhhhhh", "hhhhhhh", "tttthhh"],
  [
    { room: "h", from: "entrance", at: [0, 1.5] },
    { room: "h", from: "entrance", at: [0, 2.5] },
    { room: "l", from: "h", at: [0.5, 3] },
    { room: "l", from: "h", at: [1.5, 3] },
    { room: "b", from: "h", at: [4.5, 3] },
    { room: "b", from: "h", at: [5.5, 3] },
    { room: "t", from: "h", at: [1.5, 1] },
    { room: "t", from: "h", at: [2.5, 1] },
  ],
);
const CTX = ctxOf(PLAN, { entrance_wall: [{ side: "W", line: 0, from: 1, to: 3 }] });
const SEGS = segmentsOfState(st(PLAN));
const input = (over: Partial<HitInput> = {}): HitInput => ({ plan: PLAN, segs: SEGS, pieces: [], grip: null, entranceMovable: true, G, ...over });
const TOL = 0.25;   // metres (0.4 grid units)
const kindAt = (p: [number, number], over: Partial<HitInput> = {}, fixed = false) => targetAt(input(over), p, TOL, { fixed }).kind;
// a table in the living room touching the door to the hall (plan metres)
const TABLE: Shown = { room: "l", index: 0, mine: false, piece: { name: "Table", lines: [{ closed: true, points: [[0.3, 1.875], [0.95, 1.875], [0.95, 2.6], [0.3, 2.6]] }] } };
// a wardrobe of the architect's in the living room, flush against the wall to the bedroom (x = 3 cells, 1.875 m)
const WARDROBE: Shown = { room: "l", index: 1, mine: true, piece: { name: "Wardrobe", lines: [{ closed: true, points: [[1.3, 2.0], [1.875, 2.0], [1.875, 2.5], [1.3, 2.5]] }] } };

test("pointer kinds and the drag thresholds: 4 px for the mouse, 6 for the pen, 10 for a finger", () => {
  assert.equal(pointerKind("mouse"), "mouse");
  assert.equal(pointerKind("pen"), "pen");
  assert.equal(pointerKind("touch"), "touch");
  assert.equal(pointerKind(undefined), "mouse");
  assert.deepEqual(DRAG_PX, { mouse: 4, pen: 6, touch: 10 });
  assert.deepEqual(PICK_PX, { mouse: 6, pen: 8, touch: 14 });
  const o = { x: 100, y: 100 };
  assert.equal(isDragMove(o, { x: 104, y: 100 }, "mouse"), false);
  assert.equal(isDragMove(o, { x: 104.5, y: 100 }, "mouse"), true);
  assert.equal(isDragMove(o, { x: 106, y: 100 }, "pen"), false);
  assert.equal(isDragMove(o, { x: 106.5, y: 100 }, "pen"), true);
  assert.equal(isDragMove(o, { x: 106, y: 108 }, "touch"), false);   // 10 px
  assert.equal(isDragMove(o, { x: 107, y: 108 }, "touch"), true);
});

test("a press lands on the first of: grip, selected piece, entrance, door, wall, piece, room", () => {
  // the room, far from every wall
  assert.deepEqual(targetAt(input(), [1.5, 4.5], TOL), { kind: "room", room: "l", cell: [1, 4] });
  // a movable wall (between the living room and the bedroom, x = 3)
  const w = targetAt(input(), [3.1, 4.4], TOL);
  assert.equal(w.kind, "wall");
  assert.equal((w as Extract<Target, { kind: "wall" }>).seg.axis, "v");
  assert.equal((w as Extract<Target, { kind: "wall" }>).seg.line, 3);
  // a door before its wall
  assert.deepEqual(targetAt(input(), [1, 3.05], TOL), { kind: "door", side: [0.5, 3] });
  // the entrance before anything on the outline
  assert.deepEqual(targetAt(input(), [0.05, 2], TOL), { kind: "entrance", movable: true });
  assert.deepEqual(targetAt(input({ entranceMovable: false }), [0.05, 2], TOL), { kind: "entrance", movable: false });
  // a door, a wall within the tolerance, then a piece: a press at the line of a door or wall with a piece standing
  // flush against it takes the door or the wall; inside the piece away from the line it takes the piece
  assert.equal(kindAt([1, 3.05], { pieces: [TABLE] }), "door");
  assert.equal(kindAt([1, 3.05], { pieces: [] }), "door");
  assert.equal(kindAt([1, 3.8], { pieces: [TABLE] }), "piece");
  assert.equal(kindAt([2.95, 3.6], { pieces: [WARDROBE] }), "wall");
  assert.equal(kindAt([2.4, 3.6], { pieces: [WARDROBE] }), "piece");
  // the selected piece keeps a press inside its box, also at the wall (so it can be dragged away from it)
  const selW = { room: "l", index: 1, mine: true };
  assert.deepEqual(targetAt(input({ pieces: [WARDROBE], selectedPiece: selW }), [2.95, 3.6], TOL), { kind: "piece", piece: WARDROBE });
  assert.equal(kindAt([1, 3.05], { pieces: [TABLE], selectedPiece: { room: "l", index: 0, mine: false } }), "piece");
  // another piece selected changes nothing at this wall; outside the selected piece's box the wall is taken
  assert.equal(kindAt([2.95, 3.6], { pieces: [TABLE, WARDROBE], selectedPiece: { room: "l", index: 0, mine: false } }), "wall");
  assert.equal(kindAt([3.05, 3.6], { pieces: [WARDROBE], selectedPiece: selW }), "wall");
  // the grip of the selected wall before the piece under it
  const seg = findSegment(SEGS, { axis: "h", line: 3, from: 0, to: 3 })!;
  assert.ok(seg, "the wall between the living room and the hall");
  assert.deepEqual(gripOf(seg), [1.5, 3]);
  assert.equal(kindAt([1.5, 3.05], { pieces: [TABLE], grip: { seg, at: gripOf(seg) } }), "grip");
  // the outline: the room inside it for a press, its reason for the hover
  assert.equal(kindAt([0.04, 4.5]), "room");
  assert.equal(kindAt([0.04, 4.5], {}, true), "fixed");
  assert.equal(restWords(targetAt(input(), [0.04, 4.5], TOL, { fixed: true })), "the apartment's outline: move it from outside");
  // outside the apartment: nothing
  assert.equal(kindAt([-2, 2]), "none");
});

test("what a drag and a click do; on touch a wall moves by its grip only", () => {
  const wall = targetAt(input(), [3.1, 4.4], TOL);
  assert.equal(dragOf(wall, "mouse"), "wall");
  assert.equal(dragOf(wall, "pen"), "wall");
  assert.equal(dragOf(wall, "touch"), null);
  const seg = (wall as Extract<Target, { kind: "wall" }>).seg;
  assert.equal(dragOf({ kind: "grip", seg }, "touch"), "wall");
  // a drag on the floor draws a wall chain (AP44, EDITOR2.md 7.4); a finger only after resting 0.5 s on it
  for (const k of ["mouse", "pen"] as const) assert.equal(dragOf({ kind: "room", room: "l", cell: [1, 4] }, k), "chain", k);
  assert.equal(dragOf({ kind: "room", room: "l", cell: [1, 4] }, "touch"), null, "a quick swipe of a finger draws nothing");
  assert.equal(dragOf({ kind: "room", room: "l", cell: [1, 4] }, "touch", { dx: 0, dy: 12 }, 520), "chain", "after a hold of 0.5 s it draws");
  assert.equal(dragOf({ kind: "entrance", movable: false }, "mouse"), null);
  assert.equal(dragOf({ kind: "entrance", movable: true }, "mouse"), "entrance");
  assert.equal(dragOf({ kind: "door", side: [0.5, 3] }, "touch"), "door");
  assert.equal(dragOf({ kind: "none" }, "mouse"), null);
  // a click on a wall selects it at the point clicked (on the line, within the segment)
  assert.deepEqual(clickOf(wall, [3.1, 4.4], null), { kind: "wall", seg, at: [3, 4.4] });
  assert.deepEqual(clickOf({ kind: "room", room: "b", cell: [5, 4] }, [5.5, 4.5], null), { kind: "room", room: "b" });
  assert.deepEqual(clickOf({ kind: "piece", piece: TABLE }, [1, 3], null), { kind: "piece", room: "l", index: 0, mine: false });
  assert.equal(clickOf({ kind: "none" }, [9, 9], { kind: "room", room: "l" }), null);
  // the grip keeps the selection
  const sel = { kind: "wall" as const, seg, at: [3, 4] as [number, number] };
  assert.equal(clickOf({ kind: "grip", seg }, [3, 4], sel), sel);
  assert.equal(cursorOf(wall), "ew-resize");
  assert.equal(cursorOf(targetAt(input(), [1.5, 3.1], TOL)), "move");   // the door
  assert.equal(restWords(wall), "1.25 m");
});

test("a wall point comes after the entrance and before doors and walls; a drag from it draws a new wall, a click selects its wall", () => {
  const points = wallPointsOf(st(PLAN));
  const at = (p: [number, number]) => targetAt(input({ points }), p, TOL);
  // the T-junction where the wall between the living room and the bedroom meets the hall
  const t = at([3.03, 3.02]);
  assert.equal(t.kind, "point");
  const pt = t as Extract<Target, { kind: "point" }>;
  assert.deepEqual(pt.point, { at: [3, 3], dirs: ["-y"] });
  assert.ok(pt.wall, "the wall under the point");
  assert.equal(dragOf(t, "mouse"), "chain", "a drag from a wall point draws a wall chain (AP28's start kept, default 12)");
  assert.equal(dragOf(t, "touch"), "chain");
  assert.equal(cursorOf(t), "crosshair");
  assert.equal(restWords(t), "drag to draw a wall from here (with Shift a room line)");
  const sel = clickOf(t, [3.03, 3.02], null);
  assert.equal(sel?.kind, "wall");
  // away from the point (beyond the tolerance) the wall is taken; without points the junction is a wall
  assert.equal(at([3.03, 3.6]).kind, "wall");
  assert.equal(targetAt(input(), [3.03, 3.02], TOL).kind, "wall");
  // the entrance before a point; a door before the wall next to it as before
  assert.equal(at([0.05, 2]).kind, "entrance");
  assert.equal(at([1, 3.05]).kind, "door");
  // the handles near the pointer: within the radius
  assert.deepEqual(pointsNear(points, [3.2, 2.6], 0.5).map((w) => w.at), [[3, 3]]);
  assert.deepEqual(nearestPoint(points, [3.2, 3.2], 0.1), null);
});

test("a drag on the floor of a room draws a wall chain (N3, AP44); a click on it selects the room; its name is taken first", () => {
  const t = targetAt(input({ points: wallPointsOf(st(PLAN)) }), [1.5, 4.5], TOL);
  assert.deepEqual(t, { kind: "room", room: "l", cell: [1, 4] });
  assert.equal(dragOf(t, "mouse"), "chain");
  assert.equal(dragOf(t, "pen"), "chain");
  assert.equal(dragOf(t, "touch"), null);
  assert.equal(cursorOf(t), "crosshair");
  assert.deepEqual(clickOf(t, [1.5, 4.5], null), { kind: "room", room: "l" });
  // the room's name (a box where the canvas draws it): after the walls, before the floor; a click selects the room, a
  // drag moves the room (N5, EDITOR2.md 4.4), on touch too
  const names = [{ room: "l", c: [1.5, 4.4] as [number, number], hw: 0.6, hh: 0.4 }];
  const n = targetAt(input({ names }), [1.2, 4.6], TOL);
  assert.deepEqual(n, { kind: "name", room: "l" });
  assert.equal(dragOf(n, "mouse", { dx: 6, dy: 0 }), "room");
  assert.equal(dragOf(n, "touch", { dx: 0, dy: 12 }), "room");
  assert.equal(cursorOf(n), "move");
  assert.equal(restWords(n), "drag to move the room (Shift+click adds rooms to move together)");
  assert.deepEqual(clickOf(n, [1.2, 4.6], null), { kind: "room", room: "l" });
  assert.equal(targetAt(input({ names }), [2.4, 4.6], TOL).kind, "room", "beside the name: the floor");
  assert.equal(targetAt(input({ names }), [3.05, 4.4], TOL).kind, "wall", "a wall before a name");
});

test("the end handles of a selected free-standing wall (N3, EDITOR2.md 4.2): after the grip; along the wall they move the end, across they go on as a chain", () => {
  // a handle given by hand at the upper end of the wall between the living room and the bedroom (the order of the
  // targets does not depend on the wall's kind)
  const seg = findSegment(SEGS, { axis: "v", line: 3, from: 3, to: 5 })!;
  assert.ok(seg);
  const ends = [{ seg, end: "to" as const, at: [3, 5] as [number, number] }];
  const e = targetAt(input({ ends, grip: { seg, at: gripOf(seg) } }), [3.05, 4.95], TOL);
  assert.deepEqual(e, { kind: "end", seg, end: "to", at: [3, 5] });
  assert.equal(targetAt(input({ ends, grip: { seg, at: gripOf(seg) } }), [3.02, 4.02], TOL).kind, "grip", "the grip first");
  assert.equal(dragOf(e, "mouse", { dx: 0, dy: 6 }), "end");
  assert.equal(dragOf(e, "mouse", { dx: 6, dy: 0 }), "chain");
  assert.equal(dragOf(e, "touch", { dx: 0, dy: 12 }), "end");
  assert.equal(cursorOf(e), "ns-resize");
  assert.equal(restWords(e), "drag along the wall to lengthen or shorten it, across to go on");
  const sel = { kind: "wall" as const, seg, at: [3, 4] as [number, number] };
  assert.equal(clickOf(e, [3, 5], sel), sel, "a click on a handle keeps the selection");
});

test("a press moving along a wall marks a stretch of it, across it moves the wall (N1, EDITOR2.md 3.4)", () => {
  const wall = targetAt(input(), [3.1, 4.4], TOL);
  assert.equal(wall.kind, "wall");
  const seg = (wall as Extract<Target, { kind: "wall" }>).seg;
  assert.equal(seg.axis, "v");
  // the first pixels of the drag decide: along the wall (up and down on the screen for a vertical wall) or across it
  assert.equal(alongWall("v", 1, 6), true);
  assert.equal(alongWall("v", 6, 1), false);
  assert.equal(alongWall("h", 6, 1), true);
  assert.equal(dragOf(wall, "mouse", { dx: 1, dy: 6 }), "stretch");
  assert.equal(dragOf(wall, "mouse", { dx: 6, dy: 1 }), "wall");
  assert.equal(dragOf(wall, "mouse"), "wall", "without the first movement: as before");
  assert.equal(dragOf(wall, "touch", { dx: 0, dy: 12 }), "stretch", "a finger along a wall marks a stretch too");
  assert.equal(dragOf(wall, "touch", { dx: 12, dy: 0 }), null, "a finger across a wall that is not selected moves nothing");
  assert.equal(dragOf({ kind: "grip", seg }, "mouse", { dx: 0, dy: 6 }), "wall", "the grip always moves the wall");
  // from a wall point (the first movement in the plan's frame): into a room a new wall (AP28), even in line with the
  // wall under it; along that wall where no room lies that way, a stretch
  const t = targetAt(input({ points: wallPointsOf(st(PLAN)) }), [3.03, 3.02], TOL) as Extract<Target, { kind: "point" }>;
  assert.equal(t.kind, "point");
  assert.deepEqual(t.point.dirs, ["-y"]);
  const ax = t.wall!.seg.axis;
  assert.equal(dragOf(t, "mouse", ax === "v" ? { dx: 0, dy: 6 } : { dx: 6, dy: 0 }), "stretch");
  assert.equal(dragOf(t, "mouse", ax === "v" ? { dx: 6, dy: 0 } : { dx: 0, dy: 6 }), "chain");
  assert.equal(dragOf(t, "mouse", { dx: 0, dy: -6 }), "chain", "down into the hall: a new wall, whichever wall the point lies on");
  assert.equal(dragOf(t, "mouse"), "chain");
  // the stretch: whole cell sides, at least one, inside the wall
  assert.deepEqual(stretchOf({ from: 2, to: 9 }, 3.4, 6.2), { from: 3, to: 7 });
  assert.deepEqual(stretchOf({ from: 2, to: 9 }, 6.2, 3.4), { from: 3, to: 7 });
  assert.deepEqual(stretchOf({ from: 2, to: 9 }, 4.5, 4.5), { from: 4, to: 5 });
  assert.deepEqual(stretchOf({ from: 2, to: 9 }, 0.5, 12), { from: 2, to: 9 });
  assert.deepEqual(stretchOf({ from: 2, to: 9 }, 9, 9), { from: 8, to: 9 });
  // a selected stretch takes a press on it before the wall (across it moves on its own, along it marks again); its
  // rest words are its length; a click on it keeps the selection
  const h = findSegment(SEGS, { axis: "h", line: 3, from: 3, to: 7 })!;
  assert.ok(h, "the wall between the bedroom and the hall");
  const stretch = { seg: h, from: 4, to: 6 };
  const on = targetAt(input({ stretch }), [5.2, 3.05], TOL);
  assert.deepEqual(on, { kind: "stretch", seg: h, from: 4, to: 6 });
  assert.equal(targetAt(input({ stretch }), [6.6, 3.05], TOL).kind, "wall", "off the stretch the wall is taken");
  assert.equal(dragOf(on, "touch", { dx: 0, dy: 12 }), "wall");
  assert.equal(dragOf(on, "mouse", { dx: 8, dy: 0 }), "stretch");
  assert.equal(cursorOf(on), "ns-resize");
  assert.equal(restWords(on), "1.25 m");
  const sel = { kind: "stretch" as const, ...stretch };
  assert.equal(clickOf(on, [5.2, 3], sel), sel);
});

test("Shift+click adds a wall to the walls selected and removes one already there (N1, EDITOR2.md 3.3)", () => {
  const v = targetAt(input(), [3.1, 4.4], TOL) as Extract<Target, { kind: "wall" }>;
  const h = targetAt(input(), [2.5, 3.05], TOL) as Extract<Target, { kind: "wall" }>;
  assert.deepEqual([v.kind, h.kind], ["wall", "wall"]);
  assert.notEqual(v.seg.id, h.seg.id);
  const one = clickOf(v, [3.1, 4.4], null)!;
  assert.deepEqual(shiftClickOf(v, [3.1, 4.4], null), one, "nothing selected: a plain click");
  const two = shiftClickOf(h, [2.5, 3.05], one);
  assert.deepEqual(two, { kind: "wall", seg: h.seg, at: [2.5, 3], also: [v.seg] }, "the last clicked carries the chips");
  const back = shiftClickOf(v, [3.1, 4.4], two);
  assert.deepEqual(back, { kind: "wall", seg: h.seg, at: gripOf(h.seg) }, "Shift+click on a selected wall takes it out");
  assert.equal(shiftClickOf(h, [2.5, 3.05], back), null, "the last one out: nothing selected");
  assert.deepEqual(shiftClickOf({ kind: "room", room: "l", cell: [1, 4] }, [1.5, 4.5], two), { kind: "room", room: "l" }, "Shift on a room: a plain click");
  // the arrows move every wall across them; Delete removes a stretch; a stretch moves like a wall
  const k = (key: string) => ({ key, ctrlKey: false, metaKey: false, shiftKey: false });
  assert.deepEqual(keyAction(k("ArrowLeft"), "inside", { kind: "wall", axis: "h", axes: ["v", "h"] }), { do: "nudge", v: [-1, 0], big: false });
  assert.equal(keyAction(k("ArrowLeft"), "inside", { kind: "wall", axis: "h", axes: ["h"] }), null);
  assert.deepEqual(keyAction(k("ArrowRight"), "inside", { kind: "stretch", axis: "v" }), { do: "nudge", v: [1, 0], big: false });
  assert.equal(keyAction(k("ArrowUp"), "inside", { kind: "stretch", axis: "v" }), null);
  assert.deepEqual(keyAction(k("Delete"), "inside", { kind: "stretch", axis: "v" }), { do: "delete" });
});

test("Shift+click on names selects several rooms, again on one takes it out; the arrows move the selected rooms one step in the screen's direction (N5, EDITOR2.md 4.4)", () => {
  const l = { kind: "name" as const, room: "l" };
  const b = { kind: "name" as const, room: "b" };
  const one = clickOf(l, [1.2, 4.6], null);
  assert.deepEqual(one, { kind: "room", room: "l" });
  const two = shiftClickOf(b, [4.2, 4.6], one);
  assert.deepEqual(two, { kind: "room", room: "b", also: ["l"] }, "the last clicked carries the chips");
  // on the floor of a room too
  const three = shiftClickOf({ kind: "room", room: "t", cell: [1, 0] }, [1.5, 0.5], two);
  assert.deepEqual(three, { kind: "room", room: "t", also: ["l", "b"] });
  assert.deepEqual(shiftClickOf(l, [1.2, 4.6], three), { kind: "room", room: "t", also: ["b"] }, "Shift+click on a selected room takes it out");
  assert.equal(shiftClickOf(l, [1.2, 4.6], { kind: "room", room: "l" }), null, "the last one out: nothing selected");
  // a wall selected: Shift on a name is a plain click
  const v = targetAt(input(), [3.1, 4.4], TOL);
  assert.deepEqual(shiftClickOf(l, [1.2, 4.6], clickOf(v, [3.1, 4.4], null)), { kind: "room", room: "l" });
  // the arrows on rooms; the leg in the plan's frame (a frame mirrors: screen down is plan up where sy = -1)
  const k = (key: string, shiftKey = false) => ({ key, ctrlKey: false, metaKey: false, shiftKey });
  assert.deepEqual(keyAction(k("ArrowDown"), "inside", { kind: "room" }), { do: "nudge", v: [0, 1], big: false });
  assert.deepEqual(keyAction(k("ArrowLeft", true), "inside", { kind: "room" }), { do: "nudge", v: [-1, 0], big: false });
  assert.deepEqual(roomKeyLeg([0, 1], { sx: 1, sy: -1 }), [0, -1]);
  assert.deepEqual(roomKeyLeg([-1, 0], { sx: -1, sy: 1 }), [1, 0]);
  assert.deepEqual(roomKeyLeg([1, 0], { sx: 1, sy: 1 }), [1, 0]);
  // Delete on a selected room as before
  assert.deepEqual(keyAction(k("Delete"), "inside", { kind: "room" }), { do: "delete" });
});

test("a dragged wall pauses at each detent for about one more step of the pointer, then follows; the outline stops it (N1, EDITOR2.md 3.1)", () => {
  // J22-A: the bath's upper wall dragged up; pauses at 3 (the old stop), 6 and 7, the outline at 8
  const range = moveRange(st(J22), [{ axis: "h", line: 8, from: 0, to: 4 }], "h", -1, ctxOf(J22, { entrance_wall: J22_ENTRANCE }));
  assert.deepEqual([range.detents, range.hard], [[3, 6, 7], 8]);
  const at = (a: number, hold = 1) => detentSteps(a, range.detents, range.hard, hold);
  assert.deepEqual(at(2.4), { k: 2, held: null, stopped: false });
  assert.deepEqual(at(3.4), { k: 3, held: null, stopped: false });
  assert.deepEqual(at(3.6), { k: 3, held: 3, stopped: false }, "the pointer past the old stop: the wall pauses there");
  assert.deepEqual(at(4.4), { k: 3, held: 3, stopped: false });
  assert.deepEqual(at(4.6), { k: 4, held: null, stopped: false }, "one more step of the pointer: it meets the kitchen");
  assert.deepEqual(at(7.4), { k: 6, held: null, stopped: false });
  assert.deepEqual(at(7.6), { k: 6, held: 6, stopped: false });
  assert.deepEqual(at(8.6), { k: 7, held: null, stopped: false });
  assert.deepEqual(at(9.6), { k: 7, held: 7, stopped: false });
  assert.deepEqual(at(10.6), { k: 8, held: null, stopped: false });
  assert.deepEqual(at(11.6), { k: 8, held: null, stopped: true }, "past the outline: it stays there");
  // zoomed out a step is fewer than 12 px: the pause holds for more steps of the pointer
  assert.deepEqual(at(5.9, 2.5), { k: 3, held: 3, stopped: false });
  assert.deepEqual(at(6.1, 2.5), { k: 4, held: null, stopped: false });
  // a pause before the first step (a room the first step would cut in two)
  assert.deepEqual(detentSteps(0.4, [0], 4, 1), { k: 0, held: null, stopped: false });
  assert.deepEqual(detentSteps(0.6, [0], 4, 1), { k: 0, held: 0, stopped: false });
  assert.deepEqual(detentSteps(1.6, [0], 4, 1), { k: 1, held: null, stopped: false });
  // no detents: the pointer rounded, as before N1
  assert.deepEqual(detentSteps(2.5, [], 4, 1), { k: 3, held: null, stopped: false });
});

test("keys of EDITOR.md 3.4 for each selection, at both levels", () => {
  const k = (key: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }> = {}) => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, ...mods });
  const wallV = { kind: "wall" as const, axis: "v" as const };
  const wallH = { kind: "wall" as const, axis: "h" as const };
  const piece = { kind: "piece" as const };
  assert.deepEqual(keyAction(k("z", { ctrlKey: true }), "inside", null), { do: "undo" });
  assert.deepEqual(keyAction(k("Z", { ctrlKey: true, shiftKey: true }), "inside", null), { do: "redo" });
  assert.deepEqual(keyAction(k("y", { metaKey: true }), "inside", null), { do: "redo" });
  assert.deepEqual(keyAction(k("s", { ctrlKey: true }), "inside", null), { do: "save" });
  assert.deepEqual(keyAction(k("Delete"), "inside", { kind: "room" }), { do: "delete" });
  assert.deepEqual(keyAction(k("Backspace"), "inside", wallV), { do: "delete" });
  assert.deepEqual(keyAction(k("Delete"), "inside", { kind: "door" }), { do: "delete" });
  assert.equal(keyAction(k("Delete"), "inside", { kind: "entrance" }), null);
  assert.equal(keyAction(k("Delete"), "inside", null), null);
  assert.deepEqual(keyAction(k("ArrowLeft"), "inside", wallV), { do: "nudge", v: [-1, 0], big: false });
  assert.equal(keyAction(k("ArrowUp"), "inside", wallV), null);
  assert.deepEqual(keyAction(k("ArrowUp"), "inside", wallH), { do: "nudge", v: [0, -1], big: false });
  assert.equal(keyAction(k("ArrowRight"), "inside", wallH), null);
  assert.deepEqual(keyAction(k("ArrowDown", { shiftKey: true }), "inside", piece), { do: "nudge", v: [0, 1], big: true });
  assert.deepEqual(keyAction(k("r"), "inside", piece), { do: "turn", dir: 1 });
  assert.deepEqual(keyAction(k("R", { shiftKey: true }), "inside", piece), { do: "turn", dir: -1 });
  assert.deepEqual(keyAction(k("f"), "inside", piece), { do: "flip", axis: "x" });
  assert.deepEqual(keyAction(k("F", { shiftKey: true }), "inside", piece), { do: "flip", axis: "y" });
  assert.equal(keyAction(k("r"), "inside", wallV), null);
  assert.deepEqual(keyAction(k("d"), "inside", null), { do: "door" });
  assert.deepEqual(keyAction(k("Escape"), "inside", null), { do: "escape" });
  assert.deepEqual(keyAction(k("Enter"), "outside", null), { do: "enter" });
  assert.equal(keyAction(k("Delete"), "outside", null), null);
  assert.deepEqual(keyAction(k("Escape"), "outside", null), { do: "escape" });
  // outside (P5): undo, redo and save act on the apartment walls; the arrows move a selected apartment wall across
  // itself; Delete on an apartment or a wall says what is not offered; R, F, D are not the outside level's
  assert.deepEqual(keyAction(k("z", { ctrlKey: true }), "outside", null), { do: "undo" });
  assert.deepEqual(keyAction(k("Z", { ctrlKey: true, shiftKey: true }), "outside", null), { do: "redo" });
  assert.deepEqual(keyAction(k("y", { ctrlKey: true }), "outside", null), { do: "redo" });
  assert.deepEqual(keyAction(k("s", { metaKey: true }), "outside", null), { do: "save" });
  assert.deepEqual(keyAction(k("ArrowRight"), "outside", wallV), { do: "nudge", v: [1, 0], big: false });
  assert.equal(keyAction(k("ArrowUp"), "outside", wallV), null);
  assert.equal(keyAction(k("ArrowUp"), "outside", null), null);
  assert.deepEqual(keyAction(k("Delete"), "outside", { kind: "apartment" }), { do: "delete" });
  assert.equal(keyAction(k("d"), "outside", wallV), null);
  assert.equal(keyAction(k("r"), "outside", { kind: "apartment" }), null);
  // V, C and N stay the canvas's tools
  assert.equal(keyAction(k("v"), "inside", null), null);
  assert.equal(keyAction(k("c"), "inside", null), null);
  // N3: W starts a wall chain at the pointer inside an apartment (never outside); Enter ends one drawn with W
  assert.deepEqual(keyAction(k("w"), "inside", null), { do: "chain" });
  assert.deepEqual(keyAction(k("W", { shiftKey: true }), "inside", wallV), { do: "chain" });
  assert.equal(keyAction(k("w"), "outside", null), null);
  assert.deepEqual(keyAction(k("Enter"), "inside", null), { do: "enter" });
});

test("Esc cancels a drag, else closes the chooser, else clears the selection, else leaves", () => {
  assert.equal(escapeAction({ dragging: true, open: true, selected: true, inside: true }), "cancel");
  assert.equal(escapeAction({ dragging: false, open: true, selected: true, inside: true }), "close");
  assert.equal(escapeAction({ dragging: false, open: false, selected: true, inside: true }), "clear");
  assert.equal(escapeAction({ dragging: false, open: false, selected: false, inside: true }), "leave");
  assert.equal(escapeAction({ dragging: false, open: false, selected: false, inside: false }), null);
  // N3: a chain drawn with W ends at its last corner first; right after that a second Esc undoes it
  assert.equal(escapeAction({ dragging: true, open: false, selected: false, inside: true, wmode: true }), "end");
  assert.equal(escapeAction({ dragging: false, open: false, selected: true, inside: true, justEnded: true }), "undo");
  assert.equal(escapeAction({ dragging: true, open: false, selected: false, inside: true, justEnded: false }), "cancel");
});

test("arrow keys turned into steps through the frame (a mirrored frame flips the sign)", () => {
  const v = { axis: "v" as const, line: 3, from: 3, to: 5 };
  const h = { axis: "h" as const, line: 3, from: 0, to: 3 };
  assert.equal(wallKeySteps(v, [-1, 0], { sx: 1, sy: 1 }), -1);
  assert.equal(wallKeySteps(v, [-1, 0], { sx: -1, sy: 1 }), 1);
  assert.equal(wallKeySteps(v, [0, -1], { sx: 1, sy: 1 }), 0);
  assert.equal(wallKeySteps(h, [0, -1], { sx: 1, sy: 1 }), -1);   // up on the screen is down in y
  assert.equal(wallKeySteps(h, [0, -1], { sx: 1, sy: -1 }), 1);
  assert.deepEqual(pieceKeyMove([1, 0], false, { sx: -1, sy: 1 }), [-0.05, 0]);
  assert.deepEqual(pieceKeyMove([0, 1], true, { sx: 1, sy: 1 }), [0, 0.625]);
  assert.deepEqual(pieceKeyMove([0, -1], false, { sx: 1, sy: -1 }), [0, 0.05]);
  // the step a key makes moves the wall one cell: Left on the wall between the living room and the bedroom
  const seg = findSegment(SEGS, { axis: "v", line: 3, from: 3, to: 5 })!;
  assert.ok(seg);
  const kk = wallKeySteps(seg, [-1, 0], CTX.brief.canonical_frame!);
  const r = apply(st(PLAN), { op: "move", wall: seg, k: kk }, CTX);
  assert.equal(r.changed, true);
  assert.deepEqual(r.state.plan.grid.slice(0, 2), ["llbbbbb", "llbbbbb"]);
  // a piece nudged by a key: piece_move without the flush snap
  const plan = { ...PLAN, furniture: { format: "stc-plan-furniture@1", rooms: { l: [TABLE.piece] } } };
  const by = pieceKeyMove([1, 0], false, CTX.brief.canonical_frame!);
  const m = apply(st(plan), { op: "piece_move", room: "l", index: 0, by, flush: false }, CTX);
  assert.equal(m.changed, true);
  const pts = (m.state.plan.furniture as { rooms: Record<string, { lines: { points: number[][] }[] }[]> }).rooms.l[0].lines[0].points;
  assert.deepEqual(pts[0], [0.35, 1.9]);   // moved 0.05 m and snapped to 0.05 m, not flush to the wall 0.025 m away
});

test("two fingers: the same spread keeps the view; a wider spread zooms in about the midpoint", () => {
  const size = { w: 1000, h: 600 };
  const t0 = { metresAcross: 50, centerX: 10, centerY: 20 };
  const a = { x: 400, y: 300 };
  const b = { x: 600, y: 300 };
  assert.deepEqual(pinchView(t0, size, a, b, a, b), t0);
  const t1 = pinchView(t0, size, a, b, { x: 300, y: 300 }, { x: 700, y: 300 });
  assert.equal(t1.metresAcross, 25);
  const w0 = worldAt(t0, size, { x: 500, y: 300 });
  const w1 = worldAt(t1, size, { x: 500, y: 300 });
  assert.ok(Math.abs(w0.x - w1.x) < 1e-9 && Math.abs(w0.y - w1.y) < 1e-9);
  // a pan: both fingers move by 100 px right, the world moves with them
  const t2 = pinchView(t0, size, a, b, { x: 500, y: 300 }, { x: 700, y: 300 });
  assert.equal(t2.metresAcross, 50);
  assert.ok(Math.abs(t2.centerX - (10 - 100 * 0.05)) < 1e-9);
  // her limits
  assert.equal(pinchView(t0, size, a, b, { x: 0, y: 300 }, { x: 1000, y: 300 }).metresAcross, 10);
  assert.equal(pinchView({ ...t0, metresAcross: 8 }, size, a, b, { x: 300, y: 300 }, { x: 700, y: 300 }).metresAcross, 6);
});

test("the apartment is fitted when it fills less than half of the canvas or lies partly off it", () => {
  const size = { w: 1000, h: 500 };
  const box = { minX: 0, minY: 0, maxX: 10, maxY: 8 };
  assert.equal(fillsLessThanHalf(box, { metresAcross: 100, centerX: 0, centerY: 0 }, size), true);
  assert.equal(fillsLessThanHalf(box, { metresAcross: 15, centerX: 0, centerY: 0 }, size), false);
  const f = fitBox(box, size);
  assert.deepEqual([f.centerX, f.centerY], [5, 4]);
  // the taller side decides on a wide canvas: 8 m and its margins fit the height
  assert.ok(Math.abs(f.metresAcross - 8 * 1.36 * 2) < 1e-9);
  assert.equal(fillsLessThanHalf(box, f, size), false);
  // an apartment partly off the canvas is fitted too
  assert.equal(boxInView(box, f, size), true);
  assert.equal(boxInView(box, { metresAcross: 15, centerX: 0, centerY: 0 }, size), false);
});

test("a double tap: two taps within 400 ms and 24 px", () => {
  assert.equal(isDoubleTap(null, { t: 1000, x: 0, y: 0 }), false);
  assert.equal(isDoubleTap({ t: 1000, x: 0, y: 0 }, { t: 1300, x: 10, y: 10 }), true);
  assert.equal(isDoubleTap({ t: 1000, x: 0, y: 0 }, { t: 1500, x: 0, y: 0 }), false);
  assert.equal(isDoubleTap({ t: 1000, x: 0, y: 0 }, { t: 1100, x: 30, y: 0 }), false);
});

// ── the outside level (P5) ──

const GF = 0.625;
/** A floor of two apartments side by side, each 4 x 3 cells (A left of B); her rings in metres, her entrances on top. */
function twoApts(): FloorState {
  const ring = (x0: number, x1: number) => [[x0, 0], [x1, 0], [x1, 3], [x0, 3], [x0, 0]].map(([x, y]) => ({ x: x * GF, y: y * GF }));
  const fl: FloorIn = {
    floor: 0,
    units: [
      { id: "ua", typeName: "2r", rings: [ring(0, 4)], entrance: { a: { x: 1 * GF, y: 3 * GF }, b: { x: 3 * GF, y: 3 * GF } } },
      { id: "ub", typeName: "3r", rings: [ring(4, 8)], entrance: { a: { x: 5 * GF, y: 3 * GF }, b: { x: 7 * GF, y: 3 * GF } } },
    ],
  };
  return startFloor({ floors: [fl], apartments: [{ id: "F1-01", floor: 0, unitId: "ua" }, { id: "F1-02", floor: 0, unitId: "ub" }] });
}

test("outside, a press lands on the first of: grip, entrance, apartment wall, (hover) fixed wall, apartment; only walls and entrances drag", () => {
  const f = twoApts();
  const segs = floorSegments(f, 0);
  const fm = f.floors[0].rooms;
  const inp = {
    segs,
    entrances: [{ apt: "F1-01", a: [1, 3] as [number, number], b: [3, 3] as [number, number] }, { apt: "F1-02", a: [5, 3] as [number, number], b: [7, 3] as [number, number] }],
    grip: null,
    aptAt: (c: [number, number]) => {
      const r = regionAt(fm, c[0], c[1]);
      return r === FIXED ? null : aptOfRegion(r);
    },
    G: GF,
  };
  const wall = floorTargetAt(inp, [4.1, 1.5], TOL);
  assert.equal(wall.kind, "wall");
  const seg = (wall as Extract<FloorTarget, { kind: "wall" }>).seg;
  assert.deepEqual([seg.axis, seg.line, seg.from, seg.to, seg.kind], ["v", 4, 0, 3, "apartment"]);
  assert.deepEqual(floorTargetAt(inp, [2, 3.05], TOL), { kind: "entrance", apt: "F1-01" });
  assert.deepEqual(floorTargetAt(inp, [2, 1.5], TOL), { kind: "apartment", apt: "F1-01" });
  assert.deepEqual(floorTargetAt(inp, [6, 1.5], TOL), { kind: "apartment", apt: "F1-02" });
  assert.equal(floorTargetAt(inp, [0.05, 1.5], TOL).kind, "apartment", "the outer wall is not taken by a press");
  const fx = floorTargetAt(inp, [0.05, 1.5], TOL, { fixed: true });
  assert.equal(fx.kind, "fixed");
  assert.equal(floorRestWords(fx), "fixed: the building's outline, a core or a corridor");
  assert.equal(floorRestWords(wall), "1.875 m");
  assert.deepEqual(floorTargetAt(inp, [-3, -3], TOL), { kind: "none" });
  assert.deepEqual(floorTargetAt({ ...inp, grip: { seg, at: gripOf(seg) } }, [4.05, 1.5], TOL), { kind: "grip", seg });
  assert.equal(floorDragOf(wall, "mouse"), "wall");
  assert.equal(floorDragOf(wall, "touch"), null);
  assert.equal(floorDragOf({ kind: "grip", seg }, "touch"), "wall");
  assert.equal(floorDragOf({ kind: "entrance", apt: "F1-01" }, "mouse"), "entrance");
  assert.equal(floorDragOf({ kind: "apartment", apt: "F1-01" }, "mouse"), null, "a drag inside an apartment never moves it");
  assert.equal(floorCursorOf(wall), "ew-resize");
});

test("outside, the history: steps kept, undo and redo, unsaved walls refuse entering an apartment, refused steps dropped", () => {
  const f = twoApts();
  const seg = floorSegments(f, 0).find((x) => x.movable)!;
  let h = floorHistory(f);
  assert.equal(wallsUnsaved(h), false);
  assert.equal(enterRefusal(h), null);
  assert.equal(enterRefusal(null), null);
  const same = pushFloor(h, { op: "move", floor: 0, wall: refOf(seg), k: 0 }, "nothing");
  assert.equal(same.history, h, "a step that changes nothing is none");
  const r = pushFloor(h, { op: "move", floor: 0, wall: refOf(seg), k: 1 }, "F1-01 takes a column of F1-02", "2026-10-19T12:00:00");
  assert.ok(r.outcome.changed);
  h = r.history;
  assert.deepEqual(h.ops, [{ op: "take", floor: 0, unit: "ua", cells: [[4, 0], [4, 1], [4, 2]] }]);
  assert.equal(wallsUnsaved(h), true);
  assert.equal(enterRefusal(h), ENTER_REFUSED);
  const t = pushFloor(h, { op: "type", apartment: "F1-02", type: "2r" }, "F1-02 becomes a 2r");
  h = t.history;
  assert.equal(h.ops.length, 2);
  const u = undoFloor(undoFloor(h));
  assert.equal(u.at, 0);
  assert.deepEqual(u.ops, []);
  assert.equal(enterRefusal(u), null, "undone to the start: entering is allowed again");
  assert.equal(canRedoFloor(u), true);
  assert.deepEqual(redoFloor(u).ops, [h.ops[0]]);
  // the server refuses the type: that step goes with its reason, the move stays
  const d = dropFloorRefused(h, [1], { 1: "no such type" });
  assert.deepEqual(d.history.ops, [h.ops[0]]);
  assert.deepEqual(d.dropped.map((x) => x.why), ["no such type"]);
  assert.equal(canUndoFloor(d.history), true);
});

test("outside, releasing a wall drag: on a step the server refused it snaps back to the last one it allowed", () => {
  assert.deepEqual(releaseSteps(3, { 1: null, 2: null, 3: null }), { k: 3, why: null });
  assert.deepEqual(releaseSteps(3, { 1: null, 2: null }), { k: 3, why: null }, "not answered yet: the step is made, the preview after it decides");
  assert.deepEqual(releaseSteps(3, { 1: null, 2: null, 3: "F2-04 would lose its wall to the core" }), { k: 2, why: "F2-04 would lose its wall to the core" });
  assert.deepEqual(releaseSteps(-3, { [-1]: null, [-2]: "x", [-3]: "y" }), { k: -1, why: "y" });
  assert.deepEqual(releaseSteps(2, { 1: "x", 2: "y" }), { k: 0, why: "y" });
});

test("F and Shift+F on a door or the entrance turn its hinge and its opening side (AP30); not on a wall or a room", () => {
  const k = (key: string, shiftKey = false) => ({ key, ctrlKey: false, metaKey: false, shiftKey });
  for (const kind of ["door", "entrance"] as const) {
    assert.deepEqual(keyAction(k("f"), "inside", { kind }), { do: "swing", what: "hinge" });
    assert.deepEqual(keyAction(k("F", true), "inside", { kind }), { do: "swing", what: "opens" });
  }
  assert.equal(keyAction(k("f"), "inside", { kind: "wall", axis: "v" }), null);
  assert.equal(keyAction(k("f"), "inside", { kind: "room" }), null);
  assert.equal(keyAction(k("f"), "inside", null), null);
  assert.equal(keyAction(k("f"), "outside", { kind: "apartment" }), null);
  assert.deepEqual(keyAction(k("f"), "inside", { kind: "piece" }), { do: "flip", axis: "x" }, "a piece still flips");
});

test("F and Shift+F on a wall that carries a door turn that door (the architect's addition to AP30); on a wall without, nothing", () => {
  const k = (key: string, shiftKey = false) => ({ key, ctrlKey: false, metaKey: false, shiftKey });
  assert.deepEqual(keyAction(k("f"), "inside", { kind: "wall", axis: "h", door: true }), { do: "swing", what: "hinge" });
  assert.deepEqual(keyAction(k("F", true), "inside", { kind: "wall", axis: "v", door: true }), { do: "swing", what: "opens" });
  assert.equal(keyAction(k("f"), "inside", { kind: "wall", axis: "v", door: false }), null);
  assert.equal(keyAction(k("f"), "inside", { kind: "room", door: true }), null, "only a wall carries a door");
});

test("N4 (EDITOR2.md 3.6, 4.5, 4.6): a selected door's end handles after the grip; dragged they widen or narrow it; O, W and D", () => {
  // the handles of the door between the hall and the bedroom (y = 3, x 4 to 6), given as the layer gives them
  const doorEnds = [{ side: [4.5, 3] as [number, number], end: "lo" as const, at: [4, 3] as [number, number], axis: "h" as const }, { side: [4.5, 3] as [number, number], end: "hi" as const, at: [6, 3] as [number, number], axis: "h" as const }];
  const t = targetAt(input({ doorEnds }), [6.05, 3.02], TOL);
  assert.deepEqual(t, { kind: "door_end", side: [4.5, 3], end: "hi", at: [6, 3], axis: "h" });
  assert.equal(kindAt([5, 3.02], { doorEnds }), "door", "the middle of the door is the door");
  assert.equal(dragOf(t, "mouse", { dx: 6, dy: 0 }), "door_end");
  assert.equal(dragOf(t, "touch", { dx: 12, dy: 0 }), "door_end");
  assert.equal(cursorOf(t), "ew-resize");
  assert.equal(restWords(t), "drag to widen or narrow the door");
  const sel = { kind: "door" as const, side: [4.5, 3] as [number, number] };
  assert.equal(clickOf(t, [6, 3], sel), sel, "a click on a handle keeps the door selected");
  // a room line at rest says so
  const open = { ...SEGS.find((s) => s.kind === "room")!, kind: "open" as const };
  assert.equal(restWords({ kind: "wall", seg: open, along: 0 }), `open · ${+((open.to - open.from) * G).toFixed(3)} m`);
  // the keys: O opens a selected wall or stretch (nothing else); W makes a stretch or a room line a wall, otherwise it
  // starts a chain; D is the door (on the stretch or at the pointer, the layer decides)
  const k = (key: string, mods: Partial<{ shiftKey: boolean }> = {}) => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, ...mods });
  assert.deepEqual(keyAction(k("o"), "inside", { kind: "wall", axis: "v" }), { do: "open" });
  assert.deepEqual(keyAction(k("O"), "inside", { kind: "stretch", axis: "h" }), { do: "open" });
  assert.equal(keyAction(k("o"), "inside", { kind: "room" }), null);
  assert.equal(keyAction(k("o"), "inside", null), null);
  assert.equal(keyAction(k("o"), "outside", { kind: "wall", axis: "v" }), null);
  assert.deepEqual(keyAction(k("w"), "inside", { kind: "stretch", axis: "v" }), { do: "wall" });
  assert.deepEqual(keyAction(k("w"), "inside", { kind: "wall", axis: "v", open: true }), { do: "wall" });
  assert.deepEqual(keyAction(k("w"), "inside", { kind: "wall", axis: "v", open: false }), { do: "chain" });
  assert.deepEqual(keyAction(k("d"), "inside", { kind: "stretch", axis: "v" }), { do: "door" });
});

test("H350: a click near a wall between apartments selects the apartment unless wall editing is the open layer", () => {
  const f = twoApts();
  const fm = f.floors[0].rooms;
  const inp = {
    segs: floorSegments(f, 0),
    entrances: [{ apt: "F1-01", a: [1, 3] as [number, number], b: [3, 3] as [number, number] }],
    grip: null,
    aptAt: (c: [number, number]) => {
      const r = regionAt(fm, c[0], c[1]);
      return r === FIXED ? null : aptOfRegion(r);
    },
    G: GF,
  };
  const wall = floorTargetAt(inp, [4.1, 1.5], TOL);       // inside F1-02, a tenth of a square from the wall
  const door = floorTargetAt(inp, [2, 3.05], TOL);
  const inside = floorTargetAt(inp, [6, 1.5], TOL);
  assert.equal(wall.kind, "wall");
  assert.equal(door.kind, "entrance");
  // the Apartments step and the design canvas (single floor and All alike): walls closed, the canvas selects the apartment
  assert.equal(floorTakes(wall, false), false);
  assert.equal(floorTakes(door, false), false);
  assert.equal(floorTakes(inside, false), false);
  // Floor's edit of the outlines (or the try-out page): the wall and the entrance are the press's
  assert.equal(floorTakes(wall, true), true);
  assert.equal(floorTakes(door, true), true);
  assert.equal(floorTakes(inside, true), false);
  assert.equal(floorTakes({ kind: "none" }, true), false);
});
