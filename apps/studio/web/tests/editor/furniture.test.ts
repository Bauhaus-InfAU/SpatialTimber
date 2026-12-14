// Furniture in the editor (src/studio/editor/furniture.ts; EDITOR.md 1.4, 1.5, 2.7) on a mirrored frame (sx -1): the
// program's pieces read from the world with the room under their centre, a room taken over at the first touch (the
// step carries the program's pieces), a move snapped to 0.05 m and flush to a wall's face within 0.15 m (H148: the
// panel's face on the room's side, half a panel from the grid line; a room line on its line; a step saved before H148
// replays to the centre line), the face winning over the 0.05 m, a nudge keeping a piece on its face and stopping at
// one, a turn and a flip as seen on the screen (the canvas's y runs down), a piece dropped in another room joining it,
// outside going back, the room given back to the program, and the flags (a wall crossed past its face, an overlap, a
// door's swing hinged on the face); the faces checked against the walls as `studio/walls.ts` draws them.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Frame } from "../../src/studio/editor/cells";
import {
  FURNITURE_FORMAT, boxOf, centreOf, flagsOf, furnitureRooms, pieceAt, pieceStep, programFromWorld, programOfRoom, shownPieces,
} from "../../src/studio/editor/furniture";
import type { FPiece } from "../../src/studio/editor/furniture";
import { planToWorld } from "../../src/studio/editor/grid";
import { DOOR_DRAWN_M } from "../../src/studio/look";
import { editDrawing } from "../../src/studio/editDraw";
import { floorShapes } from "../../src/studio/walls";
import { swingsOf } from "../../src/studio/editor/doors";
import { faceWalls, panelOfBrief, sideInfoOf } from "../../src/studio/editor/furniture";
import { replay, resume, EDITOR } from "../../src/studio/editor/history";
import type { Step } from "../../src/studio/editor/ops";
import type { XY } from "../../src/studio/editor/grid";
import { planProblems } from "../../src/studio/editor/plan";
import { brief, ctxOf, mk, st } from "./helpers";

const FRAME: Frame = { sx: -1, sy: 1, ox: 10, oy: 0 };
// a bedroom b of 6 x 4 cells (3.75 x 2.5 m), a corridor h of 2 x 4 right of it, a door from the corridor at x = 6
const P = mk(["bbbbbbhh", "bbbbbbhh", "bbbbbbhh", "bbbbbbhh"], [{ room: "b", from: "h", at: [6, 1.5] }, { room: "b", from: "h", at: [6, 2.5] }], { b: "Bedroom", h: "Corridor" });
const CTX = ctxOf(P, { frame: FRAME });
const rect = (x0: number, y0: number, x1: number, y1: number) => ({ closed: true, points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as XY[] });
// the bed with its pillow at its left (plan) end, and a wardrobe, in plan metres; the program gives them in the world
const BED: FPiece = { name: "Bed", lines: [rect(0.5, 0.5, 2.5, 1.9), { closed: false, points: [[0.6, 0.7], [0.6, 1.7]] }] };
const WARDROBE: FPiece = { name: "Wardrobe", lines: [rect(0.1, 2.0, 1.3, 2.45)] };
const world = (p: FPiece) => ({ room: "Bedroom", name: p.name, lines: p.lines.map((l) => ({ closed: l.closed, points: l.points.map((q) => planToWorld(FRAME, q)) })) });
const PROGRAM = programFromWorld(P, FRAME, 0.625, [world(BED), world(WARDROBE)]);
const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
/** The pillow's place as seen on the screen relative to the bed's centre: the canvas draws world y downward. */
function pillowSeen(p: FPiece): "right" | "left" | "down" | "up" {
  const c = planToWorld(FRAME, centreOf(p));
  const q = planToWorld(FRAME, p.lines[1].points[0]);
  const [dx, dy] = [q[0] - c[0], q[1] - c[1]];
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
}
const mine = (p: typeof P) => furnitureRooms(p) ?? {};

test("the program's pieces come back to the plan's metres with the room under their centre", () => {
  assert.equal(PROGRAM.length, 2);
  assert.deepEqual(PROGRAM.map((p) => p.room), ["b", "b"]);
  assert.ok(near(boxOf(PROGRAM[0]), [0.5, 0.5, 2.5, 1.9]));
  assert.deepEqual(programOfRoom(PROGRAM, "h"), []);
  assert.equal(shownPieces(P, PROGRAM).filter((s) => !s.mine).length, 2);
  assert.equal(pieceAt(shownPieces(P, PROGRAM), [1, 2.2])!.piece.name, "Wardrobe");
});

test("the first touch takes the room over: the program's pieces are copied, the moved one snapped to 0.05 m", () => {
  const take = programOfRoom(PROGRAM, "b");
  assert.equal(pieceStep(st(P), { op: "piece_move", room: "b", index: 0, by: [0.52, 0.31] }, CTX).refused, "the program's furniture of the bedroom was not given");
  const r = pieceStep(st(P), { op: "piece_move", room: "b", index: 0, by: [0.52, 0.31], take }, CTX);
  assert.ok(r.changed);
  const f = r.state.plan.furniture as { format: string; rooms: Record<string, FPiece[]> };
  assert.equal(f.format, FURNITURE_FORMAT);
  assert.deepEqual(Object.keys(f.rooms), ["b"]);
  assert.equal(f.rooms.b.length, 2, "the wardrobe is taken over too, where the program put it");
  assert.ok(near(boxOf(f.rooms.b[0]), [1.0, 0.8, 3.0, 2.2]), `snapped: ${boxOf(f.rooms.b[0])}`);
  assert.ok(near(boxOf(f.rooms.b[1]), boxOf(WARDROBE)));
  assert.deepEqual(shownPieces(r.state.plan, PROGRAM).map((s) => [s.room, s.mine]), [["b", true], ["b", true]], "the program's pieces of the room are no longer shown");
  assert.deepEqual(planProblems(brief(P), r.state.plan), []);
  assert.deepEqual(planProblems(brief(P), { ...r.state.plan, furniture: { format: FURNITURE_FORMAT, rooms: { z: [] } } }), ["the furniture names the room 'z', which the legend lacks"]);
});

test("a step saved before H148 (no `snap`) replays as it was made: flush to a wall's centre line within 0.15 m", () => {
  const take = programOfRoom(PROGRAM, "b");
  const r = pieceStep(st(P), { op: "piece_move", room: "b", index: 0, by: [-0.38, 0.0], take }, CTX);
  // the bed's left side would be at 0.12 m: flush to the wall at 0; its bottom at 0.5 stays (0.5 m from the wall)
  assert.ok(near(boxOf(mine(r.state.plan).b[0]), [0, 0.5, 2.0, 1.9]), `${boxOf(mine(r.state.plan).b[0])}`);
  const s = pieceStep(r.state, { op: "piece_move", room: "b", index: 1, by: [2.33, 0.0] }, CTX);
  // the wardrobe's right side would be at 3.63 m: flush to the wall at 3.75 (6 cells), its top at 2.45 flush to 2.5
  assert.ok(near(boxOf(mine(s.state.plan).b[1]), [2.55, 2.05, 3.75, 2.5]), `${boxOf(mine(s.state.plan).b[1])}`);
  // a nudge by the arrow keys (0.05 m) away from the wall is not pulled back to it
  const nudge = pieceStep(s.state, { op: "piece_move", room: "b", index: 1, by: [-0.05, 0], flush: false }, CTX);
  assert.ok(near(boxOf(mine(nudge.state.plan).b[1]), [2.5, 2.05, 3.7, 2.5]), `${boxOf(mine(nudge.state.plan).b[1])}`);
  const pulled = pieceStep(s.state, { op: "piece_move", room: "b", index: 1, by: [-0.05, 0] }, CTX);
  assert.equal(pulled.changed, false, "a drag of 0.05 m snaps back flush: nothing changes");
});

test("turned and flipped as seen on the screen, on a mirrored frame", () => {
  const take = programOfRoom(PROGRAM, "b");
  const base = pieceStep(st(P), { op: "piece_turn", room: "b", index: 0, dir: 1, take }, CTX);
  const before = take[0];
  assert.equal(pillowSeen(before), "right", "sx -1: the plan's left end is on the screen's right");
  const cw = mine(base.state.plan).b[0];
  assert.equal(pillowSeen(cw), "down", "clockwise on the screen: right goes down");
  assert.ok(near(centreOf(cw), centreOf(before)), "about the centre of its box");
  const ccw = pieceStep(st(P), { op: "piece_turn", room: "b", index: 0, dir: -1, take }, CTX);
  assert.equal(pillowSeen(mine(ccw.state.plan).b[0]), "up");
  const four = [1, 1, 1].reduce((s0) => pieceStep(s0, { op: "piece_turn", room: "b", index: 0, dir: 1 }, CTX).state, base.state);
  assert.ok(near(boxOf(mine(four.plan).b[0]), boxOf(before)) && near(mine(four.plan).b[0].lines[1].points[0], before.lines[1].points[0]), "four turns: where it was");
  const fx = pieceStep(st(P), { op: "piece_flip", room: "b", index: 0, axis: "x", take }, CTX);
  assert.equal(pillowSeen(mine(fx.state.plan).b[0]), "left", "F: left to right");
  const fy = pieceStep(base.state, { op: "piece_flip", room: "b", index: 0, axis: "y" }, CTX);
  assert.equal(pillowSeen(mine(fy.state.plan).b[0]), "up", "Shift+F: top to bottom");
  // a frame with sy -1 turns the other way round in the plan, the same on the screen
  const F2: Frame = { sx: 1, sy: -1, ox: 0, oy: 0 };
  const q = pieceStep(st(P), { op: "piece_turn", room: "b", index: 0, dir: 1, take }, ctxOf(P, { frame: F2 }));
  const t = mine(q.state.plan).b[0];
  const c = planToWorld(F2, centreOf(t));
  const pw = planToWorld(F2, t.lines[1].points[0]);
  const c0 = planToWorld(F2, centreOf(before));
  const p0 = planToWorld(F2, before.lines[1].points[0]);
  assert.ok(p0[0] < c0[0], "with sx 1 the pillow is on the screen's left");
  assert.ok(pw[1] < c[1], "clockwise on the screen: left goes up");
});

test("a piece dropped in another room joins it; outside the apartment it goes back; the room back to the program's", () => {
  const take = programOfRoom(PROGRAM, "b");
  const r = pieceStep(st(P), { op: "piece_move", room: "b", index: 1, by: [3.6, -1.0], take, take_into: [] }, CTX);
  assert.ok(r.changed);
  assert.deepEqual(Object.keys(mine(r.state.plan)), ["b", "h"]);
  assert.equal(mine(r.state.plan).b.length, 1);
  assert.equal(mine(r.state.plan).h[0].name, "Wardrobe");
  const out = pieceStep(st(P), { op: "piece_move", room: "b", index: 0, by: [-5, 0], take }, CTX);
  assert.equal(out.changed, false);
  assert.equal(out.refused, "outside the apartment: the piece goes back");
  const back = pieceStep(r.state, { op: "furniture_back", room: "b" }, CTX);
  assert.deepEqual(Object.keys(mine(back.state.plan)), ["h"]);
  const none = pieceStep(back.state, { op: "furniture_back", room: "h" }, CTX);
  assert.ok(!("furniture" in none.state.plan), "no room of the architect's left: the plan as without furniture");
  const rm = pieceStep(st(P), { op: "piece_remove", room: "b", index: 0, take }, CTX);
  assert.deepEqual(mine(rm.state.plan).b.map((p) => p.name), ["Wardrobe"]);
});

test("flagged, not checked: a wall crossed, an overlap of more than 0.01 m², a door's swing", () => {
  const take = programOfRoom(PROGRAM, "b");
  const clean = pieceStep(st(P), { op: "piece_move", room: "b", index: 0, by: [0, 0], take }, CTX);
  // on the centre lines (a panel of 0) nothing crosses; with the panel drawn (0.15 m) the hand-made wardrobe, its top
  // at 2.45 m, reaches 2.5 cm past the face at 2.5 - 0.075 = 2.425 m
  assert.deepEqual(flagsOf(clean.state.plan, 0.625, PROGRAM, DOOR_DRAWN_M, 0), []);
  assert.deepEqual(flagsOf(clean.state.plan, 0.625, PROGRAM), [{ room: "b", index: 1, why: ["crosses a wall of the bedroom"] }]);
  const plan = {
    ...P,
    furniture: { format: FURNITURE_FORMAT, rooms: { b: [
      { name: "Bed", lines: [rect(0.5, 0.5, 2.5, 1.9)] },
      { name: "Desk", lines: [rect(2.41, 1.8, 3.0, 2.4)] },           // overlaps the bed by 0.09 x 0.1 = 0.009 m²: not more than 0.01
      { name: "Chair", lines: [rect(3.2, 0.8, 3.6, 1.2)] },           // in the swing of the door at x = 3.75
      { name: "Shelf", lines: [rect(3.5, 2.0, 4.0, 2.3)] },           // crosses the wall to the corridor
      { name: "Lamp", lines: [rect(0.2, 0.2, 0.7, 0.7)] },            // overlaps the bed by 0.2 x 0.2
    ] } },
  };
  const flags = flagsOf(plan, 0.625, PROGRAM);
  const why = Object.fromEntries(flags.map((f) => [mine(plan).b[f.index].name, f.why]));
  assert.deepEqual(why, {
    Bed: ["overlaps the lamp"],
    Chair: ["stands in the swing of the door between the corridor and the bedroom"],
    Shelf: ["crosses a wall of the bedroom"],
    Lamp: ["overlaps the bed"],
  });
});

// ── H148: the faces of the walls ──

const G = 0.625;
const TAKE = programOfRoom(PROGRAM, "b");
/** A move as the editor makes it since H148 (`snap: "face"`). */
const faceMove = (state: ReturnType<typeof st>, by: XY, index = 0, more: Partial<Extract<Step, { op: "piece_move" }>> = {}, ctx = CTX) =>
  pieceStep(state, { op: "piece_move", room: "b", index, by, snap: "face", ...(furnitureRooms(state.plan)?.b ? {} : { take: TAKE }), ...more }, ctx);
const boxB = (r: { state: { plan: typeof P } }, i = 0) => boxOf(mine(r.state.plan).b[i]);

test("H148: a side within 0.15 m of a wall snaps flush to the wall's face, half a panel from its line, on all four sides", () => {
  assert.equal(panelOfBrief(CTX.brief), 0.15, "no panel in the brief: plan2.PANEL_M");
  // the bedroom's walls: x = 0 and y = 0, y = 2.5 (the outline), x = 3.75 (to the corridor); faces 0.075 m inside
  assert.ok(near(boxB(faceMove(st(P), [-0.38, 0])), [0.075, 0.5, 2.075, 1.9]), "left: 0.12 to 0.1 on the grid, then flush to the face at 0.075");
  assert.ok(near(boxB(faceMove(st(P), [1.1, 0])), [1.675, 0.5, 3.675, 1.9]), "right: 3.6 flush to the face at 3.75 - 0.075");
  assert.ok(near(boxB(faceMove(st(P), [0, -0.38])), [0.5, 0.075, 2.5, 1.475]), "bottom: flush to 0.075");
  assert.ok(near(boxB(faceMove(st(P), [0, 0.45])), [0.5, 1.025, 2.5, 2.425]), "top: 2.35 flush to the face at 2.5 - 0.075");
  // the thickness is the brief's (the tools' number the walls are drawn with), not a constant
  const thin = ctxOf(P, { frame: FRAME });
  thin.brief = { ...thin.brief, panel_m: 0.1 };
  assert.ok(near(boxB(faceMove(st(P), [-0.38, 0], 0, {}, thin)), [0.05, 0.5, 2.05, 1.9]), "a panel of 0.10 m: the face at 0.05");
  // a side past the face within 0.15 m comes back to it
  assert.ok(near(boxB(faceMove(st(P), [-0.55, 0])), [0.075, 0.5, 2.075, 1.9]), "-0.05 (in the wall) back to the face");
});

test("H148: the face wins over the 0.05 m; a nudge keeps a piece on its face, steps off it by at most its step, and stops at a face", () => {
  const left = faceMove(st(P), [-0.38, 0]).state;   // the bed flush to the face at x 0.075
  // dragged along the wall: the corner goes to 0.05 m (x 0.078 to 0.1), then the face (within 0.15 m) takes it back
  assert.ok(near(boxB(faceMove(left, [0.003, 0.31])), [0.075, 0.8, 2.075, 2.2]), `${boxB(faceMove(left, [0.003, 0.31]))}`);
  // nudged along the wall: x stays on the face (the step of before H148 rounded it to 0.1, 2.5 cm off the face)
  assert.ok(near(boxB(faceMove(left, [0, 0.05], 0, { flush: false })), [0.075, 0.55, 2.075, 1.95]));
  const oldNudge = boxB(pieceStep(left, { op: "piece_move", room: "b", index: 0, by: [0, 0.05], flush: false }, CTX));
  assert.ok(Math.abs(oldNudge[0] - 0.075) > 0.02, `the old snap rounds x off the face: ${oldNudge}`);
  // nudged off the face: to the 0.05 m grid, the nearer of the two at a tie (0.125: 0.1, not 0.15)
  const off = faceMove(left, [0.05, 0], 0, { flush: false });
  assert.ok(near(boxB(off), [0.1, 0.5, 2.1, 1.9]), `${boxB(off)}`);
  // nudged back: stopped at the face it would pass
  assert.ok(near(boxB(faceMove(off.state, [-0.05, 0], 0, { flush: false })), [0.075, 0.5, 2.075, 1.9]));
  // from the face on into the wall: not stopped, shown by the flag
  const into = faceMove(left, [-0.05, 0], 0, { flush: false });
  assert.ok(near(boxB(into), [0.05, 0.5, 2.05, 1.9]), `${boxB(into)}`);
  assert.deepEqual(flagsOf(into.state.plan, G, PROGRAM).find((f) => f.index === 0)?.why, ["crosses a wall of the bedroom"]);
  // a big step (Shift, one grid) toward the wall stops at its face
  assert.ok(near(boxB(faceMove(st(P), [-0.625, 0], 0, { flush: false })), [0.075, 0.5, 2.075, 1.9]));
});

test("H148: the flag at the face: flush is clean, past the face by more than 1 cm crosses the wall", () => {
  const at = (b: [number, number, number, number]) => ({ ...P, furniture: { format: FURNITURE_FORMAT, rooms: { b: [{ name: "Bed", lines: [rect(...b)] }] } } });
  const crosses = (b: [number, number, number, number]) => flagsOf(at(b), G, PROGRAM).some((f) => f.why.includes("crosses a wall of the bedroom"));
  assert.equal(crosses([0.075, 0.5, 2.075, 1.9]), false, "flush to the left face");
  assert.equal(crosses([0.07, 0.5, 2.07, 1.9]), false, "half a centimetre past it: within the 1 cm of the flags");
  assert.equal(crosses([0.06, 0.5, 2.06, 1.9]), true, "1.5 cm into the panel");
  assert.equal(crosses([0, 0.5, 2.0, 1.9]), true, "on the centre line (where the editor before H148 put it): 7.5 cm into the panel");
  assert.equal(crosses([1.675, 0.5, 3.675, 1.9]), false, "flush to the right face");
  assert.equal(crosses([1.7, 0.5, 3.7, 1.9]), true);
  assert.equal(crosses([0.5, 0.075, 2.5, 1.475]), false, "flush to the bottom face");
  assert.equal(crosses([0.5, 1.025, 2.5, 2.425]), false, "flush to the top face");
  assert.equal(crosses([0.5, 1.05, 2.5, 2.45]), true);
  // on the centre lines (a panel of 0) the flag is the cells' test of before
  assert.equal(flagsOf(at([0, 0.5, 2.0, 1.9]), G, PROGRAM, DOOR_DRAWN_M, 0).length, 0);
});

// an L-shaped bedroom (a corner of the outline turning into the room), a bathroom below, a corridor right
const L = mk(["bbb###", "bbb###", "bbbbbh", "bbbbbh", "tttthh"], [{ room: "b", from: "h", at: [5, 1.5] }, { room: "b", from: "h", at: [5, 2.5] }, { room: "t", from: "h", at: [4, 0.5] }], { b: "Bedroom", t: "Bathroom", h: "Corridor" });
const LOOK = { panel: 0.15, insulation: 0.12, cladding: 0.05 };
const P_OUT: XY[] = [[0, 0], [5, 0], [5, 2.5], [0, 2.5]];
const L_OUT: XY[] = [[0, 0], [3.75, 0], [3.75, 1.875], [1.875, 1.875], [1.875, 3.125], [0, 3.125]];
/** The plan drawn as the canvas draws a floor (identity frame: world = plan metres): its outline the building's, so
 *  every outline wall is a facade with its insulation and cladding outside. */
function drawn(plan: typeof P, outline: XY[]) {
  const d = editDrawing({ ...brief(plan), panel_m: 0.15 }, plan)!;
  return floorShapes({ contours: [outline], units: [{ apt: "A", rings: [outline], plan: d }] }, LOOK);
}
const inRects = (rs: readonly number[][], p: XY) => rs.some((r) => p[0] > r[0] && p[0] < r[2] && p[1] > r[1] && p[1] < r[3]);

test("H148: every face is where the walls are drawn (studio/walls.ts): the panel centred on its line, the facade's layers outside", () => {
  let faces = 0;
  let corners = 0;
  for (const [plan, outline] of [[P, P_OUT], [L, L_OUT]] as [typeof P, XY[]][]) {
    const { shapes } = drawn(plan, outline);
    const info = sideInfoOf(plan);
    const doorSides = new Set(plan.doors.map((d) => `${d.at[0]},${d.at[1]}`));
    for (const room of Object.keys(plan.legend)) {
      for (const w of faceWalls(plan, G, room, 0.15, info)) {
        assert.equal(w.half, 0.075, `${room}: every side here is a wall`);
        const pos = Math.round((w.lo + w.hi) / 2 / G - 0.5);
        const mid = (pos + 0.5) * G;
        const pt = (along: number, across: number): XY => (w.ax === "v" ? [across, along] : [along, across]);
        const key = w.ax === "v" ? `${w.at / G},${pos + 0.5}` : `${pos + 0.5},${w.at / G}`;
        for (const [side, s] of [[w.low, -1], [w.high, 1]] as [boolean, number][]) {
          if (!side) continue;
          const face = w.at + s * w.half;
          if (!doorSides.has(key)) {
            assert.ok(inRects(shapes.panels, pt(mid, face - s * 0.001)), `${room} ${w.ax} ${w.at}: a panel just behind the face`);
            assert.ok(!inRects([...shapes.panels, ...shapes.ins, ...shapes.clad], pt(mid, face + s * 0.001)), `${room} ${w.ax} ${w.at}: nothing drawn in front of the face`);
            faces++;
          }
          // a run grown at an end: the panels' corner is drawn there
          if (w.lo < pos * G - 1e-9) {
            assert.ok(inRects(shapes.panels, pt(w.lo + 0.01, face - s * 0.001)), `${room} ${w.ax} ${w.at}: the corner at its low end`);
            corners++;
          }
          if (w.hi > (pos + 1) * G + 1e-9) {
            assert.ok(inRects(shapes.panels, pt(w.hi - 0.01, face - s * 0.001)), `${room} ${w.ax} ${w.at}: the corner at its high end`);
            corners++;
          }
        }
      }
    }
    // the facade: the bedroom's left wall has the insulation outside, none inside
    assert.ok(inRects(shapes.ins, [-0.075 - 0.06, 1.0]) && !inRects(shapes.ins, [0.075 + 0.01, 1.0]), "the facade's insulation on the cold side");
  }
  assert.ok(faces > 40 && corners > 10, `faces ${faces}, corners ${corners}`);
});

test("H148: the corner of an L-shaped room, the facade wall, a room line and a free-standing wall", () => {
  const atL = (b: [number, number, number, number]) => ({ ...L, furniture: { format: FURNITURE_FORMAT, rooms: { b: [{ name: "Desk", lines: [rect(...b)] }] } } });
  const cr = (plan: typeof P) => flagsOf(plan, G, []).some((f) => f.why.some((x) => x.startsWith("crosses")));
  // the bedroom turns at (1.875, 1.875): the panels' corner reaches 7.5 cm into it both ways
  assert.equal(cr(atL([1.0, 1.0, 1.8, 1.8])), false, "flush to both faces at the corner");
  assert.equal(cr(atL([1.0, 1.0, 1.85, 1.85])), true, "into the corner of the panels");
  // the facade (the outline, x = 0): flush to its panel's face, not its cladding
  const take = [{ name: "Desk", lines: [rect(0.5, 1.0, 1.3, 1.6)] }];
  const r = pieceStep(st(L), { op: "piece_move", room: "b", index: 0, by: [-0.38, 0], take, snap: "face" }, ctxOf(L));
  assert.ok(near(boxOf(mine(r.state.plan).b[0]), [0.075, 1.0, 0.875, 1.6]), `${boxOf(mine(r.state.plan).b[0])}`);
  // a room line has no panel: its face is the line (the kitchen k opens to the living room l at x = 1.25)
  const O = { ...mk(["kkllll", "kkllll"], [], { k: "Kitchen", l: "Living room" }), open: [{ rooms: ["k", "l"], at: [2, 0.5] }, { rooms: ["k", "l"], at: [2, 1.5] }] };
  const ro = pieceStep(st(O), { op: "piece_move", room: "l", index: 0, by: [-0.07, 0], take: [{ name: "Sofa", lines: [rect(1.4, 0.35, 2.0, 0.85)] }], snap: "face" }, ctxOf(O));
  assert.ok(near(boxOf((furnitureRooms(ro.state.plan) ?? {}).l[0]), [1.25, 0.35, 1.85, 0.85]), `flush on the room line: ${boxOf((furnitureRooms(ro.state.plan) ?? {}).l[0])}`);
  assert.equal(cr(ro.state.plan), false);
  // a free-standing wall inside the room (x = 1.875 from y 1.25 to the outline): a face on either side
  const Fw = { ...mk(["aaaaaa", "aaaaaa", "aaaaaa", "aaaaaa"], [], { a: "Living room" }), walls: [{ room: "a", at: [3, 2.5] }, { room: "a", at: [3, 3.5] }] };
  const mv = (b: [number, number, number, number], by: XY) => boxOf((furnitureRooms(pieceStep(st(Fw), { op: "piece_move", room: "a", index: 0, by, take: [{ name: "Shelf", lines: [rect(...b)] }], snap: "face" }, ctxOf(Fw)).state.plan) ?? {}).a[0]);
  assert.ok(near(mv([1.0, 1.5, 1.7, 2.2], [0.05, 0]), [1.1, 1.5, 1.8, 2.2]), "from the left: the face at 1.875 - 0.075");
  assert.ok(near(mv([2.05, 1.5, 2.6, 2.2], [-0.06, 0]), [1.95, 1.5, 2.5, 2.2]), "from the right: the face at 1.875 + 0.075");
  const across = { ...Fw, furniture: { format: FURNITURE_FORMAT, rooms: { a: [{ name: "Table", lines: [rect(1.5, 1.5, 2.3, 2.2)] }] } } };
  assert.equal(cr(across), true, "a box across the free-standing wall crosses it");
  const below = { ...Fw, furniture: { format: FURNITURE_FORMAT, rooms: { a: [{ name: "Table", lines: [rect(1.5, 0.5, 2.3, 1.25)] }] } } };
  assert.equal(cr(below), false, "below its free end (no corner there)");
});

test("H148: the door's swing is hinged on the wall's face and as wide as drawn (studio/walls.ts doorsOnPanels)", () => {
  const [s0] = swingsOf(P, G, DOOR_DRAWN_M, 0);
  const [s1] = swingsOf(P, G, DOOR_DRAWN_M, 0.15);
  assert.ok(near(s0.c, [3.75, 0.8]) && near(s1.c, [3.675, 0.8]) && s1.r === s0.r, `${s0.c} ${s1.c}`);
  // against the doors as the walls draw them: the hinge on the line moved onto the face, the radius the drawn width
  const one = mk(["bbhh", "bbww"], [{ room: "b", from: "h", at: [2, 1.5] }, { room: "w", from: "h", at: [3.5, 1] }], { b: "Bedroom", h: "Corridor", w: "WC" });
  const ONE_OUT: XY[] = [[0, 0], [2.5, 0], [2.5, 1.25], [0, 1.25]];
  for (const [plan, outline] of [[P, P_OUT], [L, L_OUT], [one, ONE_OUT]] as [typeof P, XY[]][]) {
    const marks = drawn(plan, outline).doors.A.filter((m) => !m.entrance) as (ReturnType<typeof drawn>["doors"]["A"][number] & { face: XY })[];
    const sw = swingsOf(plan, G, DOOR_DRAWN_M, 0.15);
    assert.equal(sw.length, marks.length);
    for (const m of marks) {
      const hinge: XY = [m.a[0] + m.face[0], m.a[1] + m.face[1]];
      const s = sw.find((x) => near(x.c, hinge));
      assert.ok(s, `a swing hinged at ${hinge} (${sw.map((x) => x.c).join(" | ")})`);
      assert.ok(Math.abs(s!.r - m.width) < 1e-9, `radius ${s!.r} = drawn width ${m.width}`);
    }
  }
  // the one-cell door of `one` between two walls: kept half a panel clear of each, 0.625 - 0.15 wide
  const narrow = swingsOf(one, G, DOOR_DRAWN_M, 0.15).find((x) => x.door.room === "b")!;
  assert.ok(Math.abs(narrow.r - 0.475) < 1e-9, `${narrow.r}`);
});

test("H148: an old draft replays to the centre lines and resumes with its steps; a new step snaps to the face", () => {
  const old: Step = { op: "piece_move", room: "b", index: 0, by: [-0.38, 0], take: TAKE };
  const neu: Step = { op: "piece_move", room: "b", index: 0, by: [-0.38, 0], take: TAKE, snap: "face" };
  const a = replay(P, [old], CTX)[1];
  const b = replay(P, [neu], CTX)[1];
  assert.ok(near(boxOf(mine(a.plan).b[0]), [0, 0.5, 2.0, 1.9]), "a step saved before H148: on the centre line, as made");
  assert.ok(near(boxOf(mine(b.plan).b[0]), [0.075, 0.5, 2.075, 1.9]), "a step of H148: on the face");
  const r = resume({ editor: EDITOR, base: P, plan: a.plan, ops: [old], at: 1 }, P, CTX);
  assert.equal(r.note, null, "the old draft keeps its steps");
  assert.equal(r.history.steps.length, 1);
  assert.deepEqual(r.history.state.plan.furniture, a.plan.furniture);
});
