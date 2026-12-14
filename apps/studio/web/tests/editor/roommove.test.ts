// Moving whole rooms (src/studio/editor/roommove.ts; EDITOR2.md 4.4, 4.6, default 7 of its section 7; package N5, handover
// H122; AP42): the J22-A to J27-A path of `scratch/H113/sketch_3_room_moves.png` in 9 actions, exactly; the areas kept by
// the flow; the pause before a room would be cut in two and the push after it, and the stop where the pushed room meets
// the outline; the kitchen's door staying where it was, a door moving with its room, a door dropped with its pause; the
// entrance staying in its room (and the stop where the brief fixes it); room lines and free-standing walls of the moved
// room moving with it, a free-standing wall of another room staying where it stands; several rooms as one block; one
// step of the history per move; the gesture's legs, corners and pauses; and on every fixture plan every room moved each
// way to its limit keeps the invariants of EDITOR2.md 2.2 and every room's area.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { EditBrief, EditPlan, Stretch, XYg } from "../../src/studio/editor/cells";
import { cellsOf } from "../../src/studio/editor/cells";
import type { XY } from "../../src/studio/editor/grid";
import { canUndo, push, replay, startHistory, undo } from "../../src/studio/editor/history";
import { apply, startState, stepWords } from "../../src/studio/editor/ops";
import type { Ctx, EditorState, Step } from "../../src/studio/editor/ops";
import { saveProblems } from "../../src/studio/editor/plan";
import { NOT_ALONG, NO_ROOM, draftLegs, roomBegin, roomFollow, roomMove, roomRange } from "../../src/studio/editor/roommove";
import type { RoomDraft, RoomOutcome } from "../../src/studio/editor/roommove";
import { invariantProblems, listedSides } from "../../src/studio/editor/walls";
import { lift } from "../../src/studio/plan2";
import type { Plan2 } from "../../src/studio/plan2";
import { J22, J22_ENTRANCE, count, ctxOf, mk } from "./helpers";

const here = path.dirname(fileURLToPath(import.meta.url));
const load = (...p: string[]) => JSON.parse(readFileSync(path.join(here, "..", "fixtures", ...p), "utf8"));
const G = 0.625;
const JCTX = ctxOf(J22, { entrance_wall: J22_ENTRANCE });

/** The architect's J27-A of F1-05 (`scratch/H113/J27_F1-05_A.layout.json`), its grid, legend and doors as stored. */
const J27 = mk(
  ["ssssssss", "ssssssss", "ssssssss", "sssssbbb", "sssssbbb", "sssssbbb", "sssssbbb", "sssssooo", "sssssooo", "sssssooo", "sssssooo", "sssssooo"],
  [
    { room: "b", from: "s", at: [6.5, 9] },
    { room: "b", from: "s", at: [7.5, 9] },
    { room: "s", from: "entrance", at: [5.5, 12] },
    { room: "s", from: "entrance", at: [6.5, 12] },
  ],
  { s: "Studio", b: "Bathroom", o: "Open kitchen" },
);

const typeGrid = (p: EditPlan) => p.grid.map((r) => [...r].map((ch) => (ch === "#" ? "#" : p.legend[ch])).join("|"));
const doorTypes = (p: EditPlan) =>
  p.doors.map((d) => `${d.at[0]},${d.at[1]}:${p.legend[d.room]}<${d.from === "entrance" ? "entrance" : p.legend[d.from]}`).sort();
const areas = (p: EditPlan) => Object.fromEntries([...cellsOf(p)].map(([ch, cs]) => [ch, cs.length]));
const ats = (p: EditPlan, pred: (d: EditPlan["doors"][number]) => boolean) => p.doors.filter(pred).map((d) => d.at).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

const run = (s0: EditorState, steps: Step[], ctx: Ctx) => {
  let s = s0;
  const outs: RoomOutcome[] = [];
  for (const step of steps) {
    const o = apply(s, step, ctx);
    assert.ok(o.changed, `${step.op}: ${o.refused}`);
    assert.deepEqual(invariantProblems(ctx.brief.rows, o.state.plan, ctx.zones ?? [], s.plan), [], `${step.op} keeps the invariants`);
    outs.push(o);
    s = o.state;
  }
  return { state: s, outs };
};

// ── the walk-through: J22-A to J27-A by moving rooms (sketch_3) ──

/** The 9 actions of sketch_3 (EDITOR2.md 4.4, in J22-A's own frame, y up: the kitchen at the bottom, the bath on top,
 *  the entrance on the top edge; the architect's screen shows it mirrored, so "right" there is +x here and "up" is -y). Frame 6
 *  of the sketch is four actions: since N4 opening a wall removes a door on it, so the kitchen's old door is deleted
 *  first, then its side opened (O, a listed room line: the studio saves plans with lists since P3). */
const SKETCH_3: Step[] = [
  { op: "room_move", rooms: ["c"], legs: [[4, 0]] },                                       // 1 the kitchen by its name, 4 steps
  { op: "room_move", rooms: ["b"], legs: [[4, 0]] },                                       // 2 the bath, 4 steps: the entrance stays in the studio
  { op: "room_move", rooms: ["b"], legs: [[0, -4]] },                                      // 3 the bath toward the kitchen: it meets it
  { op: "moves", walls: [{ axis: "v", line: 4, from: 0, to: 4 }, { axis: "v", line: 4, from: 4, to: 8 }], kv: 1, kh: 0 },   // 4 Shift: two walls, one drag
  { op: "moves", walls: [{ axis: "h", line: 4, from: 5, to: 8 }, { axis: "h", line: 8, from: 5, to: 8 }], kv: 0, kh: 1 },   // 5 Shift: two more walls, one drag
  { op: "door_remove", door: [5, 1.5] },                                                   // 6 the kitchen's old door, Delete
  { op: "sides", wall: { axis: "v", line: 5, from: 0, to: 5 }, state: "open" },            // 7 O on the kitchen's side
  { op: "door_move", door: [5, 5.5], to: [7, 9.05] },                                       // 8 the bath's door dragged to its wall to the studio
  { op: "entrance", at: [6, 12] },                                                          // 9 the entrance one step along
];

test("the 9 actions of sketch_3 turn J22-A into J27-A exactly: the same rooms cell by cell, the open side, the doors and the entrance", () => {
  const { state, outs } = run(startState(J22), SKETCH_3, JCTX);
  // 1: the kitchen slides 4 steps, the studio flows into the place it leaves; both keep their areas; its door stays
  assert.deepEqual(outs[0].state.plan.grid.slice(8), ["aaaacccc", "aaaacccc", "aaaacccc", "aaaacccc"]);
  assert.deepEqual(areas(outs[0].state.plan), areas(J22));
  assert.deepEqual(ats(outs[0].state.plan, (d) => d.room === "c"), [[4, 1.5], [4, 2.5]]);
  assert.deepEqual(outs[0].notes, ["the door between the studio and the kitchen stays where it was"]);
  // 2: the bath covers the entrance: the entrance moves along its wall and stays in the studio
  assert.deepEqual(ats(outs[1].state.plan, (d) => d.from === "entrance"), [[2.5, 12], [3.5, 12]]);
  assert.ok(outs[1].notes.includes("the entrance moved along the entrance wall, staying in the studio"), outs[1].notes.join("; "));
  // 3: the bath 4 steps toward the kitchen, its door going with it on its side to the studio
  assert.deepEqual(outs[2].state.plan.grid.slice(4, 8), ["aaaabbbb", "aaaabbbb", "aaaabbbb", "aaaabbbb"]);
  assert.deepEqual(ats(outs[2].state.plan, (d) => d.room === "b"), [[4, 5.5], [4, 6.5]]);
  const p = state.plan;
  const goal = lift(J27 as unknown as Plan2) as unknown as EditPlan;
  assert.deepEqual(typeGrid(p), typeGrid(goal), "0 cells differ by room type");
  assert.deepEqual(doorTypes(p), doorTypes(goal), "the same doors and entrance (their details aside)");
  assert.deepEqual([...listedSides(p).open].sort(), [...listedSides(goal).open].sort(), "the same open side of the kitchen");
  assert.deepEqual([...listedSides(p).open].sort(), ["v:5:0", "v:5:1", "v:5:2", "v:5:3", "v:5:4"]);
  assert.equal(count(p, "a") * G * G, 26.953125);   // the studio 27.0 m², as J27-A
  assert.deepEqual(saveProblems(p, { base: J22 }), []);
  // one step each in the history, replayed from the start plan to the same plan; Undo takes a room move back whole
  let h = startHistory(J22, JCTX);
  for (const s of SKETCH_3) h = push(h, s, JCTX, "2026-10-22T00:00:00Z").history;
  assert.equal(h.at, 9);
  assert.deepEqual(replay(J22, JSON.parse(JSON.stringify(h.steps)), JCTX).at(-1)!.plan, p);
  let u = h;
  while (canUndo(u)) u = undo(u, JCTX);
  assert.deepEqual(u.state.plan, J22);
  assert.equal(stepWords(startState(J22), SKETCH_3[0], outs[0], JCTX), "the kitchen moved 2.5 m");
});

test("J22-A, the bath toward the kitchen: 4 steps, then the kitchen would be cut in two and, pushed along, meets the outline", () => {
  const s2 = run(startState(J22), SKETCH_3.slice(0, 2), JCTX).state;
  const r = roomRange(s2, ["b"], [], "y", -1, JCTX);
  assert.equal(r.hard, 4);
  assert.equal(r.stop?.words, "the kitchen would be cut in two, and pushed along it reaches the apartment's outline");
  // the step past it is refused with those words; the bath at the outline the other way at once
  const o = apply(r.outcomes[3].state, { op: "room_move", rooms: ["b"], legs: [[0, -1]] }, JCTX);
  assert.equal(o.changed, false);
  assert.equal(o.refused, "the kitchen would be cut in two, and pushed along it reaches the apartment's outline");
  const up = roomRange(s2, ["b"], [], "y", 1, JCTX);
  assert.equal(up.hard, 0);
  assert.equal(up.stop?.words, "the bathroom reaches the apartment's outline");
  // every step of the range keeps every room's area
  for (const x of r.outcomes) assert.deepEqual(areas(x.state.plan), areas(s2.plan));
});

/** F1-05's own brief in the architect's project (`jobs/J22/agent/apts/F1-05/brief.json`): the entrance wall is only x 3 to 8 of
 *  the upper edge, not the whole edge of sketch_3's stand-in brief (EDITOR2.md 1.2). */
const RCTX = ctxOf(J22, { entrance_wall: [{ side: "N", line: 12, from: 3, to: 8 }] });

/** The path of the browser try on the copy of the architect's project (H122): 8 actions, the bath in one drag of three legs. */
const REAL: Step[] = [
  { op: "room_move", rooms: ["c"], legs: [[4, 0]] },                                       // 1 the kitchen by its name, 4 steps
  { op: "room_move", rooms: ["b"], legs: [[0, -3], [4, 0], [0, -1]] },                     // 2 the bath: toward the middle, along, onto the kitchen
  SKETCH_3[3],                                                                              // 3 Shift: two walls, one step
  SKETCH_3[4],                                                                              // 4 Shift: two more walls, one step
  SKETCH_3[5],                                                                              // 5 the kitchen's old door, Delete
  SKETCH_3[6],                                                                              // 6 O on the kitchen's side
  { op: "door_move", door: [5.5, 9], to: [7, 9.05] },                                       // 7 the bath's door one step along its wall
  SKETCH_3[8],                                                                              // 8 the entrance one step along
];

test("on F1-05's own brief the entrance wall stops sketch_3's second move at 1.25 m; the bath in one drag of three legs reaches J27-A in 8 actions", () => {
  const s1 = apply(startState(J22), SKETCH_3[0], RCTX).state;
  const r = roomRange(s1, ["b"], [], "x", 1, RCTX);
  assert.equal(r.hard, 2);
  assert.equal(r.stop?.words, "the bathroom would cover the entrance: no place on the entrance wall inside the studio");
  assert.deepEqual(ats(r.outcomes[1].state.plan, (d) => d.from === "entrance"), [[6.5, 12], [7.5, 12]]);
  const { state, outs } = run(startState(J22), REAL, RCTX);
  // the bath's three legs: 3 steps toward the middle (the 4th would cut the studio's corner off), 4 along, 1 onto the kitchen
  assert.deepEqual(outs[1].state.plan.grid.slice(4, 8), ["aaaabbbb", "aaaabbbb", "aaaabbbb", "aaaabbbb"]);
  assert.deepEqual(outs[1].notes, ["the door between the studio and the bathroom goes to the wall between them nearest to where it was"]);
  const h = push(push(startHistory(J22, RCTX), REAL[0], RCTX, "t").history, REAL[1], RCTX, "t").history;
  assert.equal(h.at, 2, "the bath's three legs are one step");
  assert.equal((h.steps[1] as { words?: string }).words, "the bathroom moved 1.875 m, then 2.5 m, then 0.625 m");
  const p = state.plan;
  const goal = lift(J27 as unknown as Plan2) as unknown as EditPlan;
  assert.deepEqual(typeGrid(p), typeGrid(goal), "0 cells differ by room type");
  assert.deepEqual(doorTypes(p), doorTypes(goal), "the same doors and entrance");
  assert.deepEqual([...listedSides(p).open].sort(), [...listedSides(goal).open].sort(), "the same open side of the kitchen");
});

// ── the flow, the pause and the push ──

/** A studio across, a bath and a kitchen in its two middle rows with studio between them; doors on their upper walls;
 *  the entrance on the lower edge. */
const PUSH = mk(
  ["ssssssss", "ttsskkss", "ttsskkss", "ssssssss"],
  [
    { room: "t", from: "s", at: [0.5, 3] },
    { room: "t", from: "s", at: [1.5, 3] },
    { room: "k", from: "s", at: [4.5, 3] },
    { room: "k", from: "s", at: [5.5, 3] },
    { room: "s", from: "entrance", at: [5.5, 0] },
    { room: "s", from: "entrance", at: [6.5, 0] },
  ],
  { s: "Studio", t: "Bathroom", k: "Kitchen" },
);
const PCTX = ctxOf(PUSH, { entrance_wall: [{ side: "S", line: 0, from: 0, to: 8 }] });

test("the flow keeps every area; one step before a room would be cut in two a pause with its words; on, it is pushed along until it meets the outline", () => {
  const r = roomRange(startState(PUSH), ["t"], [], "x", 1, PCTX);
  assert.equal(r.hard, 4);
  assert.equal(r.stop?.words, "the kitchen would be cut in two, and pushed along it reaches the apartment's outline");
  assert.deepEqual(r.events.map((e) => [e.k, e.kind]), [[3, "push"]]);
  assert.deepEqual(r.detents, [2]);
  assert.equal(r.events[0].ahead, "one more step cuts the kitchen in two: drag on to push it along");
  assert.equal(r.events[0].now, "pushes the kitchen along");
  const grids = r.outcomes.map((o) => o.state.plan.grid[1]);
  assert.deepEqual(grids, ["sttskkss", "ssttkkss", "sssttkks", "ssssttkk"]);
  for (const o of r.outcomes) assert.deepEqual(areas(o.state.plan), areas(PUSH), "every room keeps its area");
  // pushed: the kitchen moved 2 steps whole, its door with it; the bath 4 steps, its door with it
  const last = r.outcomes[3];
  assert.deepEqual(last.pushed, ["k"]);
  assert.deepEqual(last.shifted, { t: [4, 0], k: [2, 0] });
  assert.deepEqual(ats(last.state.plan, (d) => d.room === "k"), [[6.5, 3], [7.5, 3]]);
  assert.deepEqual(ats(last.state.plan, (d) => d.room === "t"), [[4.5, 3], [5.5, 3]]);
  assert.ok(last.notes.includes("the kitchen is pushed along 1.25 m"), last.notes.join("; "));
  // the step words
  const o = apply(startState(PUSH), { op: "room_move", rooms: ["t"], legs: [[4, 0]] }, PCTX);
  assert.deepEqual(o.state.plan, last.state.plan);
  assert.equal(stepWords(startState(PUSH), { op: "room_move", rooms: ["t"], legs: [[4, 0]] }, o, PCTX), "the bathroom moved 2.5 m, pushing the kitchen along");
});

test("a room move refuses what is not one: a room no longer there, a leg off the grid; no leg changes nothing", () => {
  const s = startState(PUSH);
  assert.equal(roomMove(s, ["x"], [[1, 0]], PCTX).refused, NO_ROOM);
  assert.equal(roomMove(s, ["t"], [[1, 1]], PCTX).refused, NOT_ALONG);
  assert.equal(roomMove(s, ["t"], [[0.5, 0]], PCTX).refused, NOT_ALONG);
  const none = roomMove(s, ["t"], [], PCTX);
  assert.equal(none.changed, false);
  assert.equal(none.refused, null);
  assert.equal(roomMove(s, ["t"], [[-1, 0]], PCTX).refused, "the bathroom reaches the apartment's outline");
});

// ── doors ──

/** A corridor across the top, a kitchen below it on the left with its door to the corridor, the studio; the entrance on
 *  the lower edge. */
const DOORS = mk(
  ["hhhhhh", "kkssss", "kkssss", "ssssss"],
  [
    { room: "k", from: "h", at: [0.5, 3] },
    { room: "k", from: "h", at: [1.5, 3] },
    { room: "h", from: "s", at: [4.5, 3] },
    { room: "h", from: "s", at: [5.5, 3] },
    { room: "s", from: "entrance", at: [3.5, 0] },
    { room: "s", from: "entrance", at: [4.5, 0] },
  ],
  { h: "Corridor", k: "Kitchen", s: "Studio" },
);
const DCTX = ctxOf(DOORS, { entrance_wall: [{ side: "S", line: 0, from: 0, to: 6 }] });

test("doors stay in their rooms: the kitchen's door moves with it along its wall to the corridor; a door left without its wall is dropped, with the pause before", () => {
  const along = apply(startState(DOORS), { op: "room_move", rooms: ["k"], legs: [[2, 0]] }, DCTX);
  assert.ok(along.changed);
  assert.deepEqual(ats(along.state.plan, (d) => d.room === "k"), [[2.5, 3], [3.5, 3]]);
  assert.deepEqual(along.notes, []);
  // the corridor's door to the studio, which the kitchen does not touch, stays
  assert.deepEqual(ats(along.state.plan, (d) => d.room === "h"), [[4.5, 3], [5.5, 3]]);
  // away from the corridor: the door has no wall left between its two rooms; the pause one step before
  const r = roomRange(startState(DOORS), ["k"], [], "y", -1, DCTX);
  assert.equal(r.hard, 1);
  assert.deepEqual(r.events.map((e) => [e.k, e.kind, e.ahead]), [[1, "door", "one more step and the door between the corridor and the kitchen is dropped"]]);
  assert.deepEqual(r.detents, [0]);
  assert.deepEqual(r.outcomes[0].notes, ["the door between the corridor and the kitchen dropped: no room left for it"]);
  assert.deepEqual(ats(r.outcomes[0].state.plan, (d) => d.room === "k" || d.from === "k"), []);
});

test("the entrance stays in the room it opened into: it moves along its wall; where the brief fixes it, the room stops before it", () => {
  const o = apply(startState(J22), { op: "room_move", rooms: ["b"], legs: [[1, 0]] }, JCTX);
  assert.deepEqual(ats(o.state.plan, (d) => d.from === "entrance"), [[5.5, 12], [6.5, 12]]);
  assert.deepEqual(o.state.plan.doors.filter((d) => d.from === "entrance").map((d) => d.room), ["a", "a"]);
  // the pause before the entrance first moves, then on
  const r = roomRange(startState(J22), ["b"], [], "x", 1, JCTX);
  assert.equal(r.hard, 4);
  assert.deepEqual(r.events.map((e) => [e.k, e.kind, e.ahead]), [[1, "entrance", "one more step and the entrance moves along the entrance wall, staying in the studio"]]);
  // the brief fixes the entrance: the bath stops before covering it
  const fixed = ctxOf(J22, { entrance_wall: J22_ENTRANCE, entrance: [[4.5, 12], [5.5, 12]] });
  const no = apply(startState(J22), { op: "room_move", rooms: ["b"], legs: [[1, 0]] }, fixed);
  assert.equal(no.changed, false);
  assert.equal(no.refused, "the bathroom would cover the entrance: the brief fixes it");
  assert.equal(roomRange(startState(J22), ["b"], [], "x", 1, fixed).hard, 0);
  // the kitchen, far from it, moves as before
  assert.ok(apply(startState(J22), { op: "room_move", rooms: ["c"], legs: [[4, 0]] }, fixed).changed);
});

// ── room lines and free-standing walls ──

/** A living room with a free-standing wall in it and its side to the studio open; a free-standing wall stub in the
 *  studio beside it; the entrance on the lower edge. */
const LISTS = {
  ...mk(
    ["ssssssss", "ssssssss", "llllssss", "llllssss", "llllssss", "ssssssss"],
    [{ room: "s", from: "entrance", at: [5.5, 0] }, { room: "s", from: "entrance", at: [6.5, 0] }],
    { s: "Studio", l: "Living room" },
  ),
  open: [{ rooms: ["l", "s"], at: [4, 1.5] }, { rooms: ["l", "s"], at: [4, 2.5] }, { rooms: ["l", "s"], at: [4, 3.5] }],
  walls: [{ room: "l", at: [1.5, 2] }, { room: "l", at: [2.5, 2] }, { room: "s", at: [6, 2.5] }],
} as EditPlan;
const LCTX = ctxOf(LISTS, { entrance_wall: [{ side: "S", line: 0, from: 0, to: 8 }] });

test("room lines and free-standing walls of the moved room move with it; a free-standing wall of another room stays where it stands", () => {
  const o = apply(startState(LISTS), { op: "room_move", rooms: ["l"], legs: [[1, 0]] }, LCTX);
  assert.ok(o.changed, o.refused ?? "");
  assert.deepEqual(invariantProblems(LCTX.brief.rows, o.state.plan, [], LISTS), []);
  const ls = listedSides(o.state.plan);
  assert.deepEqual([...ls.open].sort(), ["v:5:1", "v:5:2", "v:5:3"], "its side to the studio still open, one step on");
  assert.deepEqual([...ls.free].sort(), ["h:2:2", "h:2:3", "v:6:2"], "its own free wall one step on, the studio's where it stood");
  // the range: the pause where the living room first meets the studio's free wall
  const r = roomRange(startState(LISTS), ["l"], [], "x", 1, LCTX);
  assert.equal(r.hard, 4);
  const free = r.events.find((e) => e.kind === "free");
  assert.deepEqual(free && [free.k, free.ahead], [2, "one more step and the living room meets the free-standing wall of the studio: it stays where it stands"]);
  // past it, the studio's free wall stands in the living room, named in the note
  const past = r.outcomes[2];
  assert.deepEqual(invariantProblems(LCTX.brief.rows, past.state.plan, [], LISTS), []);
  assert.ok(past.notes.includes("the free-standing wall of the studio stays where it stood, now in the living room"), past.notes.join("; "));
  assert.deepEqual((past.state.plan.walls as { room: string; at: number[] }[]).map((e) => [e.room, e.at]), [["l", [4.5, 2]], ["l", [5.5, 2]], ["l", [6, 2.5]]]);
  assert.deepEqual([...listedSides(past.state.plan).open].sort(), ["v:7:1", "v:7:2", "v:7:3"]);
  for (const x of r.outcomes) assert.deepEqual(areas(x.state.plan), areas(LISTS));
});

// ── several rooms, one block ──

test("several rooms move as one block (Shift): the kitchen and the bath together, the studio flowing, one step of the history", () => {
  const step: Step = { op: "room_move", rooms: ["c", "b"], legs: [[4, 0]] };
  const o = apply(startState(J22), step, JCTX);
  assert.ok(o.changed);
  assert.deepEqual(o.state.plan.grid, ["aaaabbbb", "aaaabbbb", "aaaabbbb", "aaaabbbb", "aaaaaaaa", "aaaaaaaa", "aaaaaaaa", "aaaaaaaa", "aaaacccc", "aaaacccc", "aaaacccc", "aaaacccc"]);
  assert.deepEqual(areas(o.state.plan), areas(J22));
  assert.equal(stepWords(startState(J22), step, o, JCTX), "the bathroom and the kitchen moved together 2.5 m");
  let h = startHistory(J22, JCTX);
  h = push(h, step, JCTX, "t").history;
  assert.equal(h.at, 1);
  assert.deepEqual(undo(h, JCTX).state.plan, J22);
  // together they cannot go along the other axis: the kitchen and the bath each touch the outline that way
  assert.equal(apply(o.state, { op: "room_move", rooms: ["c", "b"], legs: [[0, 1]] }, JCTX).refused, "the bathroom reaches the apartment's outline");
  // two legs (the hand turning during the drag) are one step: the kitchen along, then toward the middle
  const two: Step = { op: "room_move", rooms: ["c"], legs: [[4, 0], [0, 1]] };
  let h2 = push(startHistory(J22, JCTX), two, JCTX, "t").history;
  assert.equal(h2.at, 1, "two legs, one step");
  assert.deepEqual(h2.state.plan.grid.slice(7), ["aaaacccc", "aaaacccc", "aaaacccc", "aaaacccc", "aaaaaaaa"]);
  assert.equal((h2.steps[0] as { words?: string }).words, "the kitchen moved 2.5 m, then 0.625 m");
  h2 = undo(h2, JCTX);
  assert.deepEqual(h2.state.plan, J22);
});

// ── the gesture: legs, corners and pauses ──

test("the drag's legs follow the pointer: whole steps along the axis it leads, a corner where the hand turns, back over it the corner goes; it pauses at a detent and stops at the limit", () => {
  const free = () => ({ hard: 20, detents: [] as number[] });
  let d: RoomDraft = roomBegin();
  d = roomFollow(d, [0.3, 0.1], free);
  assert.deepEqual([d.axis, d.k, d.legs], ["x", 0, []]);
  d = roomFollow(d, [2.4, 0.2], free);
  assert.deepEqual([d.axis, d.k, draftLegs(d)], ["x", 2, [[2, 0]]]);
  d = roomFollow(d, [4.2, 0.3], free);
  assert.deepEqual(draftLegs(d), [[4, 0]]);
  // the hand turns: a corner at 4, the new leg across
  d = roomFollow(d, [4.1, -1.6], free);
  assert.deepEqual([d.axis, d.legs, draftLegs(d)], ["y", [[4, 0]], [[4, 0], [0, -2]]]);
  d = roomFollow(d, [4.2, -3.1], free);
  assert.deepEqual(draftLegs(d), [[4, 0], [0, -3]]);
  // back onto the first leg's line: the corner goes
  d = roomFollow(d, [2.9, 0.1], free);
  assert.deepEqual([d.axis, draftLegs(d)], ["x", [[3, 0]]]);
  // a detent at 2 holds for one more step of the pointer; the limit at 4
  const lim = () => ({ hard: 4, detents: [2] });
  let e = roomFollow(roomBegin(), [2.8, 0], lim, 1);
  assert.deepEqual([e.k, e.held, e.stopped], [2, 2, false]);
  e = roomFollow(e, [3.6, 0], lim, 1);
  assert.deepEqual([e.k, e.held], [3, null]);
  e = roomFollow(e, [9, 0], lim, 1);
  assert.deepEqual([e.k, e.stopped], [4, true]);
  // a leg that cannot move makes no corner: the pointer's lead decides the axis again
  const stuck = (_l: XY[], axis: "x" | "y") => ({ hard: axis === "x" ? 0 : 5, detents: [] as number[] });
  let f = roomFollow(roomBegin(), [1.2, 0.2], stuck);
  assert.deepEqual([f.axis, f.k], ["x", 0]);
  f = roomFollow(f, [0.8, 2.6], stuck);
  assert.deepEqual([f.axis, draftLegs(f)], ["y", [[0, 3]]]);
});

// ── every fixture plan ──

type EdCase = { id: string; brief: EditBrief; plan: EditPlan };
const ED = load("editor", "plans.json") as { zones: string[]; cases: EdCase[] };
type P0Case = { id: string; rows: string[]; plan: Plan2; answer: { malformed: string[] } };
const P0 = load("plan2", "cases.json") as { zones: string[]; plans: P0Case[] };

function p0Brief(c: P0Case): EditBrief {
  const ent = (c.plan.doors ?? []).filter((d) => d.from === "entrance").map((d) => d.at as XYg);
  const wall: Stretch[] = [];
  if (ent.length) {
    const vertical = Number.isInteger(ent[0][0]);
    const along = ent.map((s) => (vertical ? s[1] : s[0]));
    const line = vertical ? ent[0][0] : ent[0][1];
    wall.push({ side: vertical ? (line === 0 ? "W" : "E") : line === 0 ? "S" : "N", line, from: Math.min(...along) - 0.5, to: Math.max(...along) + 0.5 });
  }
  return { id: c.id, grid_m: G, rows: c.rows, entrance_wall: wall, entrance: null, default_entrance: null, canonical_frame: { sx: 1, sy: 1, ox: 0, oy: 0 } };
}

test("on every fixture plan every room moved each way to its limit keeps the invariants and every room's area, and replays", () => {
  const plans = [
    ...ED.cases.map((c) => ({ id: c.id, plan: c.plan, ctx: { brief: c.brief, zones: ED.zones } as Ctx })),
    ...P0.plans.filter((c) => !c.answer.malformed.length).map((c) => ({ id: c.id, plan: c.plan as unknown as EditPlan, ctx: { brief: p0Brief(c), zones: P0.zones } as Ctx })),
  ];
  let moves = 0;
  let pushes = 0;
  for (const c of plans) {
    const s0 = startState(c.plan);
    const before = areas(c.plan);
    for (const r of Object.keys(before)) {
      for (const [axis, dir] of [["x", 1], ["x", -1], ["y", 1], ["y", -1]] as const) {
        const rg = roomRange(s0, [r], [], axis, dir, c.ctx);
        rg.outcomes.forEach((o, i) => {
          moves++;
          if ((o.pushed ?? []).length) pushes++;
          const where = `${c.id}: ${r} ${axis}${dir > 0 ? "+" : "-"}${i + 1}`;
          assert.deepEqual(invariantProblems(c.ctx.brief.rows, o.state.plan, c.ctx.zones ?? [], c.plan), [], where);
          if (!(o.made ?? []).length) assert.deepEqual(areas(o.state.plan), before, `${where}: every area kept`);
        });
        if (rg.hard) {
          const step: Step = { op: "room_move", rooms: [r], legs: [axis === "x" ? [dir * rg.hard, 0] : [0, dir * rg.hard]] };
          const o = apply(s0, step, c.ctx);
          assert.deepEqual(o.state.plan, rg.outcomes[rg.hard - 1].state.plan, `${c.id}: the step gives the range's last plan`);
          const h = push(startHistory(c.plan, c.ctx), step, c.ctx, "t").history;
          assert.deepEqual(replay(c.plan, JSON.parse(JSON.stringify(h.steps)), c.ctx).at(-1)!.plan, o.state.plan);
        }
      }
    }
  }
  assert.ok(moves > 150, `${moves} moves`);
  assert.ok(pushes > 0, `${pushes} pushes`);
});
