// Wall chains and free-standing walls (src/studio/editor/chain.ts, the free walls of move.ts and walls.ts; EDITOR2.md 4.1,
// 4.2, package N3, handover H119; AP42, AP43, AP44 with the defaults of EDITOR2.md section 7): the J22-A to J27-A path of
// `scratch/H113/sketch_1_wall_chain.png` in 9 actions, exactly; elbows; backtracking and corners of the gesture; the
// detent where a leg meets a wall; crossings (the crossed wall two segments, the junction marked); closing several
// rooms at once; free ends; room lines with Shift; a free-standing wall drawn, moved (its end comes away from the wall it
// touched, it joins the wall it lands on), lengthened until it closes a room, shortened so the room opens again,
// continued from its end and deleted (sketch_2); a free wall attached to a moving wall stretching with it; Undo per
// chain; and on every fixture plan every chain of a script keeps the invariants of EDITOR2.md 2.2.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { EditBrief, EditPlan, Stretch, XYg } from "../../src/studio/editor/cells";
import {
  LINE_CLOSES_NOTHING, NOTHING_TO_DRAW, chainBegin, chainCorner, chainCrossings, chainFollow, chainPath, chainPoints, chainSides, chainStops, chainToCorner,
  closesAtStart, freeEnds, snapAlong, wallEnds,
} from "../../src/studio/editor/chain";
import type { ChainDraft } from "../../src/studio/editor/chain";
import { aptMap } from "../../src/studio/editor/grid";
import type { XY } from "../../src/studio/editor/grid";
import { canUndo, push, replay, startHistory, undo } from "../../src/studio/editor/history";
import { moveRange, moveWall } from "../../src/studio/editor/move";
import { apply, startState, stepWords } from "../../src/studio/editor/ops";
import type { Ctx, EditorState, Step } from "../../src/studio/editor/ops";
import { LISTS_UNDO, saveProblems } from "../../src/studio/editor/plan";
import { aptSegments, refOf } from "../../src/studio/editor/segments";
import { hasLists, impliedOpen, invariantProblems, listedSides } from "../../src/studio/editor/walls";
import type { Plan2 } from "../../src/studio/plan2";
import { J22, J22_ENTRANCE, count, ctxOf, mk } from "./helpers";

const here = path.dirname(fileURLToPath(import.meta.url));
const load = (...p: string[]) => JSON.parse(readFileSync(path.join(here, "..", "fixtures", ...p), "utf8"));
const G = 0.625;
const JCTX = ctxOf(J22, { entrance_wall: J22_ENTRANCE });

/** The architect's J27-A of F1-05 (`scratch/H113/J27_F1-05_A.layout.json`), its grid, legend and doors as stored (the door
 *  details kept; their furniture left out: no step here places furniture). */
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

/** Each cell's room type (rows top first): two plans with the same rooms whatever their letters. */
const typeGrid = (p: EditPlan) => p.grid.map((r) => [...r].map((ch) => (ch === "#" ? "#" : p.legend[ch])).join("|"));
/** The doors as their sides and the types of their two rooms (the entrance as "entrance"), sorted; the door details
 *  (hinge, opening side) left out. */
const doorTypes = (p: EditPlan) =>
  p.doors.map((d) => `${d.at[0]},${d.at[1]}:${p.legend[d.room]}<${d.from === "entrance" ? "entrance" : p.legend[d.from]}`).sort();

const run = (s0: EditorState, steps: Step[], ctx: Ctx) => {
  let s = s0;
  const outs = [];
  for (const step of steps) {
    const o = apply(s, step, ctx);
    assert.ok(o.changed, `${step.op}: ${o.refused}`);
    assert.deepEqual(invariantProblems(ctx.brief.rows, o.state.plan, ctx.zones ?? [], s.plan), [], `${step.op} keeps the invariants`);
    outs.push(o);
    s = o.state;
  }
  return { state: s, outs };
};

// ── the walk-through: J22-A to J27-A by wall chains (sketch_1) ──

/** The 9 actions of sketch_1 (EDITOR2.md 4.1, in J22-A's own frame, y up: the kitchen at the bottom, the bath on top,
 *  the entrance on the top edge; the architect's screen shows it mirrored). Action 7, "a drag along the kitchen's side and O
 *  opens it", is until N4 and P3 the type Open kitchen, whose side to the studio the editor reads as open (EDITOR.md
 *  since N2). */
const SKETCH_1: Step[] = [
  { op: "chain", points: [[5, 0], [5, 9], [8, 9]], kind: "wall" },   // 1 one stroke: along, then across to the outline
  { op: "retype", room: "s", type: "Kitchen" },                       // 2 the new room named Kitchen
  { op: "chain", points: [[5, 5], [8, 5]], kind: "wall" },             // 3 a second stroke across it
  { op: "retype", room: "k", type: "Bathroom" },                      // 4 its new part named Bathroom
  { op: "delete_room", room: "c" },                                   // 5 the old kitchen, Delete
  { op: "delete_room", room: "b" },                                   // 6 the old bath, Delete
  { op: "retype", room: "s", type: "Open kitchen" },                  // 7 the kitchen opened to the studio
  { op: "door_add", at: [6.9, 9.02] },                                // 8 D on the bath's wall to the studio
  { op: "entrance", at: [6, 12] },                                    // 9 the entrance one step along
];

test("the 9 actions of sketch_1 turn J22-A into J27-A exactly: the same rooms cell by cell, the open side, the doors and the entrance", () => {
  const { state, outs } = run(startState(J22), SKETCH_1, JCTX);
  // 1: the stroke closes 10.5 m² of the studio, which becomes "Studio 2" (the larger part, 37 cells, keeps the studio)
  assert.deepEqual(outs[0].made, [{ room: "s", from: "a", cells: 27 }]);
  assert.deepEqual(outs[0].notes, ["the studio is divided: its part of 10.5 m² is now the studio 2"]);
  assert.equal(count(outs[0].state.plan, "a"), 37);
  assert.equal(outs[0].state.plan.doors.length, 6, "no door added by itself (default 3)");
  // 3: across the new kitchen at 3.125 m: its lower part on the architect's screen (4.7 m²) is new, the kitchen keeps 5.9 m²
  assert.deepEqual(outs[2].made, [{ room: "k", from: "s", cells: 12 }]);
  assert.equal(outs[2].state.plan.legend.k, "Kitchen", "the new room takes its parent's type (default 2)");
  // 5, 6: the old kitchen and the old bath join the studio
  assert.deepEqual([outs[4].state.plan.legend.c, outs[5].state.plan.legend.b], [undefined, undefined]);
  const p = state.plan;
  assert.deepEqual(typeGrid(p), typeGrid(J27), "0 cells differ by room type");
  assert.deepEqual(doorTypes(p), doorTypes(J27), "the same doors and entrance (their details aside)");
  assert.deepEqual([...impliedOpen(p)].sort(), [...impliedOpen(J27)].sort(), "the same open side of the kitchen");
  assert.deepEqual([...impliedOpen(p)].sort(), ["v:5:0", "v:5:1", "v:5:2", "v:5:3", "v:5:4"]);
  assert.equal(count(p, "a") * G * G, 26.953125);   // the studio 27.0 m², as J27-A
  // the plan stays in today's form: the studio can save it
  assert.equal(hasLists(p), false);
  assert.deepEqual(saveProblems(p, { base: J22 }), []);
  // one step each in the history, replayed from the start plan to the same plan; Undo takes the first stroke back whole
  let h = startHistory(J22, JCTX);
  for (const s of SKETCH_1) h = push(h, s, JCTX, "2026-10-21T00:00:00Z").history;
  assert.equal(h.at, 9);
  assert.deepEqual(replay(J22, JSON.parse(JSON.stringify(h.steps)), JCTX).at(-1)!.plan, p);
  let u = h;
  while (canUndo(u)) u = undo(u, JCTX);
  assert.deepEqual(u.state.plan, J22);
  assert.equal(stepWords(startState(J22), SKETCH_1[0], outs[0], JCTX), "a new wall divides the studio: the studio 2 (10.5 m²) new");
});

// ── the chain's path, its sides and what it writes ──

// one studio of 8 x 6 cells (y = 5 at the top), the entrance on the lower edge
const ONE = mk(["ssssssss", "ssssssss", "ssssssss", "ssssssss", "ssssssss", "ssssssss"], [{ room: "s", from: "entrance", at: [3.5, 0] }, { room: "s", from: "entrance", at: [4.5, 0] }], { s: "Studio" });
const ONE_CTX = ctxOf(ONE, { entrance_wall: [{ side: "S", line: 0, from: 0, to: 8 }] });

test("a chain's path: repeated points and points between legs in line go; a leg off the grid is no chain", () => {
  assert.deepEqual(chainPath([[1, 1], [1, 1], [1, 3], [1, 4], [3, 4]]), [[1, 1], [1, 4], [3, 4]]);
  assert.equal(chainPath([[0, 0], [2, 1]]), null);
  assert.equal(chainPath([[0, 0.5], [2, 0.5]]), null);
  assert.deepEqual(chainSides([[1, 1], [1, 3], [3, 3]]), ["v:1:1", "v:1:2", "h:3:1", "h:3:2"]);
  // going back over itself: each side once
  assert.deepEqual(chainSides([[0, 2], [3, 2], [1, 2]]), ["h:2:0", "h:2:1", "h:2:2"]);
  // shorter than a step, or only along walls: nothing
  assert.equal(apply(startState(ONE), { op: "chain", points: [[2, 2]], kind: "wall" }, ONE_CTX).refused, "a wall needs at least one step (0.625 m)");
  assert.equal(apply(startState(ONE), { op: "chain", points: [[0, 0], [0, 4], [3, 4]].slice(0, 2) as XY[], kind: "wall" }, ONE_CTX).refused, NOTHING_TO_DRAW);
  assert.equal(apply(startState(ONE), { op: "chain", points: [[0, 0], [2, 1]], kind: "wall" }, ONE_CTX).changed, false);
});

test("elbows: an L drawn on the floor stands free (a free-standing wall of 4 sides), no room changes, saved since P3", () => {
  const step: Step = { op: "chain", points: [[2, 1], [5, 1], [5, 3]], kind: "wall" };
  const r = apply(startState(ONE), step, ONE_CTX);
  assert.ok(r.changed, r.refused ?? "");
  const p = r.state.plan;
  assert.deepEqual(p.grid, ONE.grid);
  assert.deepEqual(p.legend, ONE.legend);
  assert.deepEqual(p.walls, [{ room: "s", at: [2.5, 1] }, { room: "s", at: [3.5, 1] }, { room: "s", at: [4.5, 1] }, { room: "s", at: [5, 1.5] }, { room: "s", at: [5, 2.5] }]);
  assert.deepEqual(r.made, []);
  assert.deepEqual(r.notes, ["the new wall stands free in the studio (3.125 m)"]);
  assert.equal(stepWords(startState(ONE), step, r, ONE_CTX), "a new wall of 3.125 m in the studio");
  assert.deepEqual(saveProblems(p, { base: ONE }), []);
  assert.deepEqual(saveProblems(p, { base: ONE, listsSaved: false }), [LISTS_UNDO]);
  // the free wall's segments: two, both free; both ends free (handles), the corner a junction of the two
  const free = aptSegments(p).filter((s) => s.kind === "free");
  assert.deepEqual(free.map((s) => s.id).sort(), ["h1:2-5", "v5:1-3"]);
  const m = aptMap(p);
  assert.deepEqual(wallEnds(m, free.find((s) => s.axis === "h")!).map((e) => [e.at, e.free]), [[[2, 1], true], [[5, 1], false]]);
  assert.deepEqual(freeEnds(aptMap(ONE), [[2, 1], [5, 1], [5, 3]]), [[2, 1], [5, 3]]);
  assert.deepEqual(invariantProblems(ONE_CTX.brief.rows, p, [], ONE), []);
});

test("closing: a U from the outline closes a room of the studio's type; the larger part keeps the studio and its entrance", () => {
  const r = apply(startState(ONE), { op: "chain", points: [[0, 3], [3, 3], [3, 6]], kind: "wall" }, ONE_CTX);
  assert.ok(r.changed);
  const p = r.state.plan;
  assert.deepEqual(p.grid, ["tttsssss", "tttsssss", "tttsssss", "ssssssss", "ssssssss", "ssssssss"].map((row) => row.replace(/t/g, "a")));
  assert.deepEqual(p.legend, { s: "Studio", a: "Studio" });
  assert.deepEqual(r.made, [{ room: "a", from: "s", cells: 9 }]);
  assert.equal(hasLists(p), false, "every side of the chain lies between two rooms: today's form");
  assert.deepEqual(p.doors.filter((d) => d.from === "entrance").map((d) => d.room), ["s", "s"]);
});

test("crossings: a chain across a wall closes parts of both rooms at once; the crossed wall is two segments with a junction", () => {
  // a living room beside a bedroom (y = 3 at the top), their wall at x = 3
  const p0 = mk(["lllbbb", "lllbbb", "lllbbb", "lllbbb"], [{ room: "b", from: "l", at: [3, 0.5] }, { room: "l", from: "entrance", at: [0.5, 0] }, { room: "l", from: "entrance", at: [1.5, 0] }], { l: "Living room", b: "Bedroom" });
  const ctx = ctxOf(p0, { entrance_wall: [{ side: "S", line: 0, from: 0, to: 6 }] });
  const pts: XY[] = [[0, 2], [6, 2]];
  assert.deepEqual(chainCrossings(aptMap(p0), pts), [[0, 2], [3, 2], [6, 2]]);
  const r = apply(startState(p0), { op: "chain", points: pts, kind: "wall" }, ctx);
  assert.ok(r.changed);
  const p = r.state.plan;
  // each room falls into two parts of 6 cells: on the tie the part whose first cell comes first in grid order (the upper
  // one, the grid's top row first) keeps the room (the rule of 2.4, P0's identity), the lower part is new
  assert.equal(r.made?.length, 2, "two rooms closed at once");
  assert.deepEqual(r.made?.map((x) => [x.from, x.cells]).sort(), [["b", 6], ["l", 6]]);
  const segs = aptSegments(p).filter((s) => s.axis === "v" && s.line === 3);
  assert.deepEqual(segs.map((s) => s.id).sort(), ["v3:0-2", "v3:2-4"]);
  assert.deepEqual(invariantProblems(ctx.brief.rows, p, [], p0), []);
  assert.equal(r.state.plan.doors.length, 3, "no door added");
});

test("room lines (Shift): a room divided without a wall, its line listed as open; a room line closing nothing is refused", () => {
  const r = apply(startState(ONE), { op: "chain", points: [[0, 3], [8, 3]], kind: "open" }, ONE_CTX);
  assert.ok(r.changed, r.refused ?? "");
  const p = r.state.plan;
  assert.equal(r.made?.length, 1);
  assert.equal((p.open as unknown[]).length, 8);
  assert.equal(hasLists(p), true);
  assert.deepEqual(aptSegments(p).filter((s) => s.kind === "open").map((s) => s.id), ["h3:0-8"]);
  assert.deepEqual(invariantProblems(ONE_CTX.brief.rows, p, [], ONE), []);
  assert.equal(stepWords(startState(ONE), { op: "chain", points: [[0, 3], [8, 3]], kind: "open" }, r, ONE_CTX).startsWith("a room line divides the studio"), true);
  // a room line ending on the floor closes nothing
  assert.equal(apply(startState(ONE), { op: "chain", points: [[0, 3], [5, 3]], kind: "open" }, ONE_CTX).refused, LINE_CLOSES_NOTHING);
  // a wall chain over the room line makes it a wall: the two rooms stay, the list goes
  const w = apply(r.state, { op: "chain", points: [[0, 3], [8, 3]], kind: "wall" }, ONE_CTX);
  assert.ok(w.changed);
  assert.equal(hasLists(w.state.plan), false);
  assert.deepEqual(w.state.plan.grid, p.grid);
});

// ── the gesture ──

const follow = (d: ChainDraft, pts: XY[], plan: EditPlan = J22, auto = true) => pts.reduce((x, p) => chainFollow(x, p, { auto, map: aptMap(plan) }), d);

test("the gesture: the leg follows in whole steps, a corner where the hand turns, back over the corner takes it out", () => {
  let d = chainBegin([5, 0]);
  d = follow(d, [[5.1, 1.2], [5.2, 3.4]]);
  assert.deepEqual(chainPoints(d), [[5, 0], [5, 3]]);
  d = follow(d, [[5.1, 6.6], [5.3, 9.1]]);
  assert.deepEqual(chainPoints(d), [[5, 0], [5, 9]]);
  // the hand turns right: more than one step off the leg, the corner at the leg's grid point nearest to the turn
  d = follow(d, [[6.3, 9.2]]);
  assert.deepEqual(chainPoints(d), [[5, 0], [5, 9], [6, 9]]);
  d = follow(d, [[8.2, 9.1]]);
  assert.deepEqual(chainPoints(d), [[5, 0], [5, 9], [8, 9]], "the end held on the outline");
  // back over the corner: it goes, the leg runs on along the first line
  const back = follow(d, [[6.5, 9.1], [5.2, 9.0], [5.1, 7.2]]);
  assert.deepEqual(chainPoints(back), [[5, 0], [5, 7]]);
  // on past the corner in the first leg's direction: the corner goes too (the leg goes on straight)
  const on = follow(d, [[5.1, 9.6], [5.2, 10.8]]);
  assert.deepEqual(chainPoints(on), [[5, 0], [5, 11]]);
  // the step written is what the gesture shows
  assert.deepEqual(chainPoints(d), (SKETCH_1[0] as Extract<Step, { op: "chain" }>).points);
  // a turn after a diagonal start: the axis the pointer leads along, the corner where it left the leg
  const diag = follow(chainBegin([1, 1]), [[1.4, 2.2], [1.6, 4.3], [3.4, 4.2]]);
  assert.deepEqual(chainPoints(diag), [[1, 1], [1, 4], [3, 4]]);
});

test("the gesture: the end pauses where it meets a wall for half a step, then goes on across; the start attracts the end", () => {
  // from the bath's corner (5, 9) on J22-A to the left: the bath's wall at x = 4 is one step away
  const m = aptMap(J22);
  assert.deepEqual(chainStops(m, [5, 9], "x", -1).slice(0, 2), [1, 5]);
  assert.deepEqual(snapAlong(1.3, [1, 5]), { k: 1, held: false });
  assert.deepEqual(snapAlong(1.7, [1, 5]), { k: 1, held: true });
  assert.deepEqual(snapAlong(2.1, [1, 5]), { k: 2, held: false });
  assert.deepEqual(snapAlong(4.8, [1, 5]), { k: 5, held: false });
  assert.deepEqual(snapAlong(5.9, [1, 5]), { k: 5, held: true });
  const d = follow(chainBegin([5, 9]), [[4.6, 9.1], [3.3, 9.05]]);
  assert.equal(d.held, true);
  assert.deepEqual(chainPoints(d), [[5, 9], [4, 9]]);
  // a rectangle drawn back to its start: the end held there, the chain closes
  const r = follow(chainBegin([1, 1]), [[2, 1.1], [3.2, 1.1], [3.1, 2.4], [3.2, 3.2], [2.2, 3.1], [1.1, 3.2], [1.1, 2.2], [1.05, 1.4]], ONE);
  assert.deepEqual(chainPoints(r), [[1, 1], [3, 1], [3, 3], [1, 3], [1, 1]]);
  assert.equal(closesAtStart(r), true);
});

test("the gesture in W mode: the leg follows the pointer, a click fixes each corner, Esc ends at the last corner", () => {
  let d = chainBegin([1, 1]);
  d = follow(d, [[3.2, 1.3]], ONE, false);
  assert.deepEqual(chainPoints(d), [[1, 1], [3, 1]]);
  d = chainCorner(d);
  d = follow(d, [[3.4, 3.1]], ONE, false);
  assert.deepEqual(chainPoints(d), [[1, 1], [3, 1], [3, 3]]);
  // no corner by turning in W mode: the leg goes where the pointer leads
  d = follow(d, [[5.2, 1.4]], ONE, false);
  assert.deepEqual(d.end, [5, 1]);
  assert.deepEqual(chainPoints(d), [[1, 1], [5, 1]], "a corner in line with its legs is no corner");
  assert.deepEqual(chainPoints(chainToCorner(d)), [[1, 1], [3, 1]]);
});

// ── free-standing walls (sketch_2) ──

/** J27-A as the 9 actions make it (the editor's letters). */
const J27E = run(startState(J22), SKETCH_1, JCTX).state.plan;

test("a free-standing wall: drawn from the bath's corner, lengthened to the outline it closes the entry, dragged back it opens it", () => {
  // 1: a stroke from the bath's corner 1.25 m to the left, released in the studio: it stands free
  const a = apply(startState(J27E), { op: "chain", points: [[5, 9], [3, 9]], kind: "wall" }, JCTX);
  assert.ok(a.changed);
  assert.deepEqual(a.made, []);
  const free = aptSegments(a.state.plan).find((s) => s.kind === "free")!;
  assert.equal(free.id, "h9:3-5");
  assert.deepEqual(wallEnds(aptMap(a.state.plan), free).map((e) => e.free), [true, false], "a handle at its free end, a dot at the bath's corner");
  // 2: its end dragged to the outline: the studio is divided, the larger part (45 cells) keeps it, the entry (24) is new
  const b = apply(a.state, { op: "wall_end", wall: refOf(free), end: "from", to: 0 }, JCTX);
  assert.ok(b.changed, b.refused ?? "");
  assert.deepEqual(b.made?.map((x) => x.cells), [24]);
  assert.equal(count(b.state.plan, "a"), 45);
  assert.equal(hasLists(b.state.plan), false, "the wall bounds two rooms now");
  const entry = b.made![0].room;
  assert.deepEqual(b.state.plan.doors.filter((d) => d.from === "entrance").map((d) => d.room), [entry, entry]);
  assert.equal(stepWords(a.state, { op: "wall_end", wall: refOf(free), end: "from", to: 0 }, b, JCTX), "a free-standing wall in the studio lengthened by 1.875 m");
  // 3: the end dragged back to x = 2 (the wall now runs from the outline): the entry joins the studio, the rest stands free
  const wall = aptSegments(b.state.plan).find((s) => s.axis === "h" && s.line === 9 && s.from === 0)!;
  assert.equal(wall.kind, "room");
  const c = apply(b.state, { op: "wall_end", wall: refOf(wall), end: "from", to: 2 }, JCTX);
  assert.ok(c.changed, c.refused ?? "");
  assert.deepEqual(c.state.plan.grid, a.state.plan.grid);
  assert.ok(c.notes.some((n) => n.includes("joins the studio")), c.notes.join(" | "));
  assert.deepEqual(aptSegments(c.state.plan).filter((s) => s.kind === "free").map((s) => s.id), ["h9:2-5"]);
  for (const o of [a, b, c]) assert.deepEqual(invariantProblems(JCTX.brief.rows, o.state.plan), []);
});

test("a free-standing wall moved across itself: its end comes away from the bath's corner, it joins the wall it lands on", () => {
  const a = apply(startState(J27E), { op: "chain", points: [[5, 9], [2, 9]], kind: "wall" }, JCTX).state;
  const free = aptSegments(a.plan).find((s) => s.kind === "free")!;
  // one step up on the grid (down on the architect's screen): free at both ends now
  const range = moveRange(a, [refOf(free)], "h", 1, JCTX);
  assert.equal(range.hard, 3, "three steps to the outline, where it joins it");
  assert.equal(range.stop.why, "meets");
  assert.deepEqual(range.events.filter((e) => e.kind === "free").map((e) => [e.k, e.what]), [[1, "the free-standing wall's end comes away from the wall between the studio and the bathroom"]]);
  assert.deepEqual(range.detents, [0, 2]);
  const r = moveWall(a, refOf(free), 1, JCTX);
  assert.ok(r.changed, r.refused ?? "");
  assert.deepEqual(aptSegments(r.state.plan).filter((s) => s.kind === "free").map((s) => s.id), ["h10:2-5"]);
  assert.deepEqual(wallEnds(aptMap(r.state.plan), aptSegments(r.state.plan).find((s) => s.kind === "free")!).map((e) => e.free), [true, true]);
  assert.equal(stepWords(a, { op: "move", wall: refOf(free), k: 1 }, r, JCTX), "a free-standing wall in the studio moved 1 step (0.625 m)");
  // down on the grid its end slides along the bath's wall and the kitchen's open side, touching them all the way; on the
  // outline it joins it (gone); beyond, refused
  const down = moveRange(a, [refOf(free)], "h", -1, JCTX);
  assert.equal(down.hard, 9);
  assert.deepEqual(down.events.filter((e) => e.kind === "free"), []);
  const j = moveWall(a, refOf(free), -9, JCTX);
  assert.ok(j.changed);
  assert.equal(listedSides(j.state.plan).free.size, 0, "the wall joined the outline");
  assert.equal(moveWall(a, refOf(free), -10, JCTX).refused, "the free-standing wall joins the apartment's outline");
  for (const o of range.outcomes) assert.deepEqual(invariantProblems(JCTX.brief.rows, o.state.plan), []);
  // Delete removes it and nothing else changes
  const del = apply(a, { op: "remove_wall", wall: refOf(free) }, JCTX);
  assert.deepEqual(del.state.plan, J27E);
});

test("a free-standing wall continued from its end: a chain from the end handle across its line; shortened to nothing it is gone", () => {
  const a = apply(startState(ONE), { op: "chain", points: [[2, 2], [5, 2]], kind: "wall" }, ONE_CTX).state;
  const free = aptSegments(a.plan).find((s) => s.kind === "free")!;
  const c = apply(a, { op: "chain", points: [[5, 2], [5, 4]], kind: "wall" }, ONE_CTX);
  assert.ok(c.changed);
  assert.equal(listedSides(c.state.plan).free.size, 5);
  const gone = apply(a, { op: "wall_end", wall: refOf(free), end: "to", to: 2 }, ONE_CTX);
  assert.ok(gone.changed);
  assert.deepEqual(gone.state.plan, ONE);
  assert.ok(gone.notes.includes("the free-standing wall in the studio is gone"));
  assert.equal(stepWords(a, { op: "wall_end", wall: refOf(free), end: "to", to: 2 }, gone, ONE_CTX), "a free-standing wall in the studio removed from its end");
  // the outline's end does not move
  const outline = aptSegments(a.plan).find((s) => s.kind === "outline")!;
  assert.equal(apply(a, { op: "wall_end", wall: refOf(outline), end: "to", to: outline.to + 1 }, ONE_CTX).changed, false);
});

test("a free-standing wall attached to a moving wall stretches with it: shorter on the side it moves to, longer on the other", () => {
  // a bedroom over a bathroom (y = 3 at the top); a free wall hangs from the bathroom's wall (y = 1) up 2 sides at x = 3
  const p0 = { ...mk(["aaaaaa", "aaaaaa", "aaaaaa", "tttttt"], [{ room: "a", from: "t", at: [1.5, 1] }, { room: "a", from: "t", at: [2.5, 1] }, { room: "a", from: "entrance", at: [4.5, 4] }, { room: "a", from: "entrance", at: [5.5, 4] }], { a: "Bedroom", t: "Bathroom" }), walls: [{ room: "a", at: [3, 1.5] }, { room: "a", at: [3, 2.5] }] } as EditPlan;
  const ctx = ctxOf(p0, { entrance_wall: [{ side: "N", line: 4, from: 0, to: 6 }] });
  assert.deepEqual(invariantProblems(ctx.brief.rows, p0), []);
  const wall = aptSegments(p0).find((s) => s.kind === "room")!;
  // the wall one step up: the free wall shortens to 1 side
  const up = moveWall(startState(p0), wall, 1, ctx);
  assert.ok(up.changed, up.refused ?? "");
  assert.deepEqual(up.state.plan.walls, [{ room: "a", at: [3, 2.5] }]);
  // two steps up: it is gone
  const up2 = moveWall(startState(p0), wall, 2, ctx);
  assert.equal(hasLists(up2.state.plan), false);
  // the bathroom's wall... cannot go down (the outline); a free wall hanging down from the bedroom's top: see HANG in
  // walls.test.ts. Here the free wall moved itself carries nothing; its own move is free of the wall it hangs on:
  const free = aptSegments(p0).find((s) => s.kind === "free")!;
  const side = moveWall(startState(p0), free, 2, ctx);
  assert.ok(side.changed);
  assert.deepEqual(side.state.plan.walls, [{ room: "a", at: [5, 1.5] }, { room: "a", at: [5, 2.5] }]);
  for (const o of [up, up2, side]) assert.deepEqual(invariantProblems(ctx.brief.rows, o.state.plan, [], p0), []);
});

test("an L of free walls: moving one leg stretches the other at their corner", () => {
  const a = apply(startState(ONE), { op: "chain", points: [[2, 1], [5, 1], [5, 3]], kind: "wall" }, ONE_CTX).state;
  const leg = aptSegments(a.plan).find((s) => s.kind === "free" && s.axis === "v")!;
  const r = moveWall(a, refOf(leg), 1, ONE_CTX);
  assert.ok(r.changed, r.refused ?? "");
  assert.deepEqual(aptSegments(r.state.plan).filter((s) => s.kind === "free").map((s) => s.id).sort(), ["h1:2-6", "v6:1-3"]);
  const back = moveWall(a, refOf(leg), -2, ONE_CTX);
  assert.deepEqual(aptSegments(back.state.plan).filter((s) => s.kind === "free").map((s) => s.id).sort(), ["h1:2-3", "v3:1-3"]);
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

test("on every fixture plan every chain of a script (across, along, an L, a free stroke, room lines) keeps the invariants and replays", () => {
  const plans = [
    ...ED.cases.map((c) => ({ id: c.id, plan: c.plan, ctx: { brief: c.brief, zones: ED.zones } as Ctx })),
    ...P0.plans.filter((c) => !c.answer.malformed.length).map((c) => ({ id: c.id, plan: c.plan as unknown as EditPlan, ctx: { brief: p0Brief(c), zones: P0.zones } as Ctx })),
  ];
  let made = 0;
  let steps = 0;
  for (const c of plans) {
    const H = c.plan.grid.length;
    const W = Math.max(...c.plan.grid.map((r) => r.length));
    const my = Math.floor(H / 2);
    const mx = Math.floor(W / 2);
    const script: Step[] = [
      { op: "chain", points: [[0, my], [W, my]], kind: "wall" },
      { op: "chain", points: [[mx, 0], [mx, H]], kind: "wall" },
      { op: "chain", points: [[1, 1], [mx, 1], [mx, my]], kind: "wall" },
      { op: "chain", points: [[mx, my], [mx + 1, my], [mx + 1, my + 1]], kind: "wall" },
      { op: "chain", points: [[0, 1], [W, 1]], kind: "open" },
    ];
    let s = startState(c.plan);
    let h = startHistory(c.plan, c.ctx);
    for (const step of script) {
      const o = apply(s, step, c.ctx);
      if (!o.changed) continue;
      steps++;
      made += o.made?.length ?? 0;
      assert.deepEqual(invariantProblems(c.ctx.brief.rows, o.state.plan, c.ctx.zones ?? [], s.plan), [], `${c.id}: ${JSON.stringify(step)}`);
      h = push(h, step, c.ctx, "t").history;
      s = o.state;
    }
    assert.deepEqual(replay(c.plan, JSON.parse(JSON.stringify(h.steps)), c.ctx).at(-1)!.plan, s.plan, c.id);
  }
  assert.ok(steps > 40, `${steps} chains`);
  assert.ok(made > 20, `${made} rooms closed`);
});
