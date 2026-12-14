// A room divided by a new wall from a wall point (src/studio/editor/cut.ts; AP28, AP29): the wall points (segment ends and
// splits, never inside a door) with the directions into a room; the line that follows the pointer and reaches the
// opposite wall; the cut from a T-junction, from a corner and from a split point, the larger part keeping the room, the
// doors of the new part following it, its door in the middle of the new wall, the architect's furniture going with it; the
// refusals with their reasons; the step in the history (undo, redo, replay through JSON); and on every fixture plan
// every cut the page offers keeps the plan one the server accepts (`planProblems`, kept equal to `edits.malformed`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { freeChar } from "../../src/studio/editor/cells";
import type { EditBrief, EditPlan } from "../../src/studio/editor/cells";
import { NOT_A_POINT, REACH, cutLine, cutRoom, cutTo, cutWhere, dirsAt, wallPointAt, wallPointsOf } from "../../src/studio/editor/cut";
import type { WallPoint } from "../../src/studio/editor/cut";
import { FURNITURE_FORMAT, furnitureRooms } from "../../src/studio/editor/furniture";
import { aptMap, partsAll } from "../../src/studio/editor/grid";
import { draftOf, push, redo, replay, resume, startHistory, undo } from "../../src/studio/editor/history";
import { apply, startState } from "../../src/studio/editor/ops";
import type { Step } from "../../src/studio/editor/ops";
import { planProblems } from "../../src/studio/editor/plan";
import { aptSegments, refOf } from "../../src/studio/editor/segments";
import { brief, count, ctxOf, doorsBetween, hashes, mk, st } from "./helpers";

const has = (pts: WallPoint[], x: number, y: number) => pts.find((w) => w.at[0] === x && w.at[1] === y) ?? null;

// a living room and a bedroom over a hall (y = 3 at the top); the entrance on the hall's east end
const T = mk(
  ["lllbbbb", "lllbbbb", "hhhhhhh", "hhhhhhh"],
  [
    { room: "h", from: "entrance", at: [7, 0.5] },
    { room: "h", from: "entrance", at: [7, 1.5] },
    { room: "l", from: "h", at: [0.5, 2] },
    { room: "l", from: "h", at: [1.5, 2] },
    { room: "b", from: "h", at: [4.5, 2] },
    { room: "b", from: "h", at: [5.5, 2] },
  ],
  { l: "Living room", b: "Bedroom", h: "Corridor" },
);
const TCTX = ctxOf(T, { entrance_wall: [{ side: "E", line: 7, from: 0, to: 2 }] });

test("wall points: the ends of every segment, with the directions into a room along no wall", () => {
  const pts = wallPointsOf(st(T));
  // the T-junction where the wall between the living room and the bedroom meets the hall: down into the hall only
  assert.deepEqual(has(pts, 3, 2)?.dirs, ["-y"]);
  // the corners of the outline and the ends of the wall to the hall on the outline offer nothing (outside, or a wall)
  assert.equal(has(pts, 0, 0), null);
  assert.equal(has(pts, 0, 2), null);
  assert.equal(has(pts, 3, 4), null);
  // a straight point of a wall is no wall point until it is split
  assert.equal(has(pts, 5, 2), null);
  assert.equal(has(pts, 4, 2), null);
  // split there (x = 5 lies inside the bedroom's door, so the split goes to the nearest place outside it, x = 4)
  const split = apply(st(T), { op: "split", wall: refOf(aptSegments(T).find((s) => s.low === "h" && s.high === "b")!), at: 5 }, TCTX);
  assert.deepEqual(split.state.splits, [[4, 2]]);
  assert.deepEqual(has(wallPointsOf(split.state), 4, 2)?.dirs, ["+y", "-y"]);
  assert.equal(has(wallPointsOf(split.state), 5, 2), null, "inside the door");
  // never inside a door: a door on a corner's wall leaves its ends, a point inside it is no wall point
  const d = mk(["bbbb", "hhhh"], [{ room: "b", from: "h", at: [1.5, 1] }, { room: "b", from: "h", at: [2.5, 1] }]);
  const ds = apply(st(d), { op: "split", wall: refOf(aptSegments(d).find((s) => s.kind === "room")!), at: 2 }, ctxOf(d));
  assert.deepEqual(ds.state.splits, [[1, 1]], "the split goes to the door's end, never inside it");
  assert.deepEqual(has(wallPointsOf(ds.state), 1, 1)?.dirs, ["+y", "-y"]);
  assert.equal(has(wallPointsOf(ds.state), 2, 1), null);
});

test("the line follows the pointer in whole steps and reaches the opposite wall", () => {
  const m = aptMap(T);
  assert.deepEqual(cutLine(m, [3, 2], "-y"), { room: "h", end: [3, 0], len: 2 });
  assert.equal(cutLine(m, [3, 2], "+y"), null, "up is the wall between the living room and the bedroom");
  const w = wallPointAt(st(T), [3, 2])!;
  assert.equal(cutTo(m, w, [3.1, 2.1]), null, "the pointer has not left the point");
  assert.equal(cutTo(m, w, [3.4, 2.9]), null, "up is no direction of this point");
  const half = cutTo(m, w, [3.3, 1.2])!;
  assert.deepEqual([half.dir, half.steps, half.len, half.reached], ["-y", 1, 2, false]);
  assert.deepEqual(half.to, [3, 1]);
  const full = cutTo(m, w, [2.7, -3])!;
  assert.deepEqual([full.steps, full.reached, full.to], [2, true, [3, 0]], "past the wall it stays at the wall");
});

test("a cut from a T-junction: the larger part keeps the hall, the smaller is the new room with a door in the middle of the new wall", () => {
  const r = cutRoom(st(T), [3, 2], [3, 0], "WC", "w", TCTX);
  assert.ok(r.changed, r.refused ?? "");
  assert.deepEqual(r.state.plan.grid, ["lllbbbb", "lllbbbb", "wwwhhhh", "wwwhhhh"]);
  assert.equal(r.state.plan.legend.w, "WC");
  assert.equal(r.state.plan.legend.h, "Corridor", "the larger part keeps the room");
  // the living room's door now lies on the new room's wall: it is the new room's
  assert.deepEqual(doorsBetween(r.state.plan, "l", "w").map((x) => x.at), [[0.5, 2], [1.5, 2]]);
  assert.deepEqual(doorsBetween(r.state.plan, "l", "h"), []);
  // the door in the middle of the new wall, from the hall (nearer the entrance)
  assert.deepEqual(doorsBetween(r.state.plan, "w", "h"), [{ room: "w", from: "h", at: [3, 0.5] }, { room: "w", from: "h", at: [3, 1.5] }]);
  assert.deepEqual(r.notes, ["a door between the corridor and the new wc"]);
  assert.deepEqual(planProblems(brief(T), r.state.plan), []);
  assert.deepEqual(hashes(r.state.plan), hashes(T));
});

test("a cut from a corner: an L-shaped room cut either way from its inner corner", () => {
  const L = mk(["bbbllll", "bbbllll", "lllllll", "lllllll"], [], { b: "Bedroom", l: "Living room" });
  const ctx = ctxOf(L);
  assert.deepEqual(wallPointAt(st(L), [3, 2])?.dirs, ["+x", "-y"]);
  const down = cutRoom(st(L), [3, 2], [3, 0], "Kitchen", "k", ctx);
  assert.deepEqual(down.state.plan.grid, ["bbbllll", "bbbllll", "kkkllll", "kkkllll"]);
  const right = cutRoom(st(L), [3, 2], [7, 2], "Studio", "s", ctx);
  assert.deepEqual(right.state.plan.grid, ["bbbssss", "bbbssss", "lllllll", "lllllll"]);
  assert.deepEqual(doorsBetween(right.state.plan, "s", "l").map((x) => x.at), [[4.5, 2], [5.5, 2]], "in the middle of the 4 sides");
  // an open kitchen gets no door
  const open = cutRoom(st(L), [3, 2], [3, 0], "Open kitchen", "o", ctx);
  assert.ok(open.changed);
  assert.deepEqual(open.state.plan.doors, []);
  assert.deepEqual(open.notes, []);
});

test("a cut from a split point, either side of the wall", () => {
  const P = mk(["llllll", "llllll", "hhhhhh", "hhhhhh"], [{ room: "h", from: "entrance", at: [0, 0.5] }, { room: "h", from: "entrance", at: [0, 1.5] }], { l: "Living room", h: "Corridor" });
  const ctx = ctxOf(P, { entrance_wall: [{ side: "W", line: 0, from: 0, to: 2 }] });
  assert.equal(cutRoom(st(P), [4, 2], [4, 0], "WC", "w", ctx).refused, NOT_A_POINT, "not before the split");
  const s1 = apply(st(P), { op: "split", wall: refOf(aptSegments(P).find((s) => s.kind === "room")!), at: 4 }, ctx).state;
  const down = cutRoom(s1, [4, 2], [4, 0], "WC", "w", ctx);
  assert.deepEqual(down.state.plan.grid, ["llllll", "llllll", "hhhhww", "hhhhww"]);
  assert.deepEqual(down.state.splits, [], "the split point is a junction now");
  const up = cutRoom(s1, [4, 2], [4, 4], "Bedroom", "b", ctx);
  assert.deepEqual(up.state.plan.grid, ["llllbb", "llllbb", "hhhhhh", "hhhhhh"]);
  assert.deepEqual(doorsBetween(up.state.plan, "b", "l"), [{ room: "b", from: "l", at: [4, 2.5] }, { room: "b", from: "l", at: [4, 3.5] }]);
});

test("not reaching the opposite wall does nothing; refusals give their reason", () => {
  assert.equal(cutRoom(st(T), [3, 2], [3, 1], "WC", "w", TCTX).refused, REACH);
  assert.equal(cutRoom(st(T), [3, 2], [3, -1], "WC", "w", TCTX).refused, "the new wall ends at the first wall it meets");
  assert.equal(cutRoom(st(T), [3, 2], [3, 4], "WC", "w", TCTX).refused, "no room to divide in that direction");
  assert.equal(cutRoom(st(T), [3, 2], [2, 0], "WC", "w", TCTX).refused, "a new wall runs straight along the grid from a wall point");
  assert.equal(cutRoom(st(T), [5, 2], [5, 0], "WC", "w", TCTX).refused, NOT_A_POINT);
  assert.equal(cutRoom(st(T), [3, 2], [3, 0], "WC", "l", TCTX).refused, "the character l is taken");
  assert.equal(cutRoom(st(T), [3, 2], [3, 0], "Sauna", "w", TCTX).refused, "unknown room type Sauna");
  assert.ok(cutRoom(st(T), [3, 2], [3, 0], "Loggia", "z", ctxOf(T, {}, ["Loggia"])).changed, "a ticked zone type");
  // a wall from an island to the outline leaves the room in one piece
  const I = mk(["lllll", "lwwwl", "lwwwl", "lllll", "lllll"], [], { l: "Living room", w: "WC" });
  assert.deepEqual(dirsAt(aptMap(I), [1, 2]), ["-x", "-y"]);
  assert.equal(cutRoom(st(I), [1, 2], [0, 2], "WC", "x", ctxOf(I)).refused, "the living room would stay in one piece: the new wall must reach its opposite wall");
  assert.equal(cutRoom(st(I), [1, 2], [1, 0], "Bedroom", "b", ctxOf(I)).refused, "the living room would stay in one piece: the new wall must reach its opposite wall");
});

test("on a tie the part with fewer door sides of the room is the new one, then the part right of or above the line", () => {
  const E = mk(["bbbbbb", "hhhhhh", "hhhhhh"], [{ room: "b", from: "h", at: [0.5, 2] }], { b: "Bedroom", h: "Corridor" });
  const ctx = ctxOf(E);
  // no wall point inside the hall's top wall without a split: split it in the middle, then cut down
  const s1 = apply(st(E), { op: "split", wall: refOf(aptSegments(E).find((s) => s.kind === "room")!), at: 3 }, ctx).state;
  const r = cutRoom(s1, [3, 2], [3, 0], "WC", "w", ctx);
  assert.deepEqual(r.state.plan.grid, ["bbbbbb", "hhhwww", "hhhwww"], "the bedroom's door is on the left half, so the right half is new");
  const F = mk(["bbbbbb", "hhhhhh", "hhhhhh"], [], { b: "Bedroom", h: "Corridor" });
  const f1 = apply(st(F), { op: "split", wall: refOf(aptSegments(F).find((s) => s.kind === "room")!), at: 3 }, ctxOf(F)).state;
  assert.deepEqual(cutRoom(f1, [3, 2], [3, 0], "WC", "w", ctxOf(F)).state.plan.grid, ["bbbbbb", "hhhwww", "hhhwww"], "no doors: the right part");
});

test("a door the new wall ends in slides along its line; the entrance in the new part goes with it", () => {
  const D = mk(
    ["bbbbbb", "hhhhhh", "hhhhhh", "hhhttt"],
    [{ room: "b", from: "h", at: [2.5, 3] }, { room: "b", from: "h", at: [3.5, 3] }, { room: "h", from: "entrance", at: [6, 1.5] }, { room: "h", from: "entrance", at: [6, 2.5] }, { room: "t", from: "h", at: [3, 0.5] }],
    { b: "Bedroom", h: "Corridor", t: "Bathroom" },
  );
  const ctx = ctxOf(D, { entrance_wall: [{ side: "E", line: 6, from: 1, to: 3 }] });
  assert.deepEqual(wallPointAt(st(D), [3, 1])?.dirs, ["-x", "+y"]);
  const r = cutRoom(st(D), [3, 1], [3, 3], "Living room", "l", ctx);
  assert.ok(r.changed, r.refused ?? "");
  assert.deepEqual(r.state.plan.grid, ["bbbbbb", "hhhlll", "hhhlll", "hhhttt"]);
  // the bedroom's door, cut in the middle by the new wall's end, slid to the hall's side
  assert.deepEqual(doorsBetween(r.state.plan, "b", "h").map((x) => x.at), [[1.5, 3], [2.5, 3]]);
  // the entrance lies on the new room now: it enters the new room, which is the one nearer the entrance
  assert.deepEqual(r.state.plan.doors.filter((x) => x.from === "entrance").map((x) => x.room), ["l", "l"]);
  assert.deepEqual(doorsBetween(r.state.plan, "l", "h"), [{ room: "h", from: "l", at: [3, 1.5] }, { room: "h", from: "l", at: [3, 2.5] }]);
  assert.deepEqual(r.notes, ["a door between the new living room and the corridor"]);
  assert.deepEqual(planProblems(brief(D), r.state.plan), []);
});

test("The architect's furniture of the room standing in the new part goes with it", () => {
  const bed = { name: "Bed", lines: [{ closed: true, points: [[0.2, 0.2], [1.2, 0.2], [1.2, 1.0], [0.2, 1.0]] as [number, number][] }] };
  const table = { name: "Table", lines: [{ closed: true, points: [[3.0, 0.2], [3.6, 0.2], [3.6, 0.8], [3.0, 0.8]] as [number, number][] }] };
  const P = { ...T, furniture: { format: FURNITURE_FORMAT, rooms: { h: [bed, table] } } };
  const r = cutRoom(st(P), [3, 2], [3, 0], "Bedroom", "d", TCTX);
  const fr = furnitureRooms(r.state.plan)!;
  assert.deepEqual(fr.d.map((x) => x.name), ["Bed"]);
  assert.deepEqual(fr.h.map((x) => x.name), ["Table"]);
  assert.deepEqual(planProblems(brief(P), r.state.plan), []);
});

test("the cut is one step of the history: undo, redo, replayed through JSON as the draft keeps it", () => {
  let h = startHistory(T, TCTX);
  const r1 = push(h, { op: "cut", from: [3, 2], to: [3, 0], type: "WC", room: "w" }, TCTX, "2026-10-19T12:00:00");
  assert.ok(r1.outcome.changed);
  h = r1.history;
  assert.equal(h.steps[0].words, "the corridor divided by a new wall: a new wc of 6 cells");
  const r2 = push(h, { op: "move", wall: refOf(aptSegments(h.state.plan).find((s) => s.low === "w" && s.high === "h")!), k: 1 }, TCTX, "2026-10-19T12:00:01");
  assert.ok(r2.outcome.changed, r2.outcome.refused ?? "");
  h = r2.history;
  assert.equal(count(h.state.plan, "w"), 8);
  const u = undo(undo(h, TCTX), TCTX);
  assert.deepEqual(u.state.plan, T);
  assert.deepEqual(redo(u, TCTX).state.plan, r1.history.state.plan);
  const draft = JSON.parse(JSON.stringify(draftOf(h)));
  const states = replay(draft.base, draft.ops, TCTX);
  assert.deepEqual(states[2].plan, h.state.plan);
  const back = resume(draft, T, TCTX);
  assert.equal(back.note, null);
  assert.deepEqual(back.history.state.plan, h.state.plan);
  // a draft holding a step the editor no longer makes (the dropped rectangle) resumes as its plan without steps
  const old = { ...draft, ops: [{ op: "new_room", rect: [0, 0, 2, 2], type: "WC", room: "w" }], plan: h.state.plan };
  const o = resume(old, T, TCTX);
  assert.ok(o.note);
  assert.equal(o.history.steps.length, 0);
  assert.deepEqual(o.history.state.plan, h.state.plan);
  assert.equal(apply(st(T), old.ops[0] as Step, TCTX).refused, "a step of the kind new_room is no longer made");
});

// ── on the fixture plans ──

type Case = { id: string; brief: EditBrief; plan: EditPlan; steps: { plan: EditPlan | null }[] };
const fx = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "editor", "plans.json"), "utf8")) as { zones: string[]; cases: Case[] };

test("on every fixture plan every cut the page offers keeps the plan whole: no problems, # unchanged, no room in more parts", () => {
  let cuts = 0;
  let refused = 0;
  for (const c of fx.cases) {
    const ctx = { brief: c.brief, zones: fx.zones };
    for (const plan of [c.plan, ...c.steps.filter((s) => s.plan).map((s) => s.plan!)]) {
      const before = partsAll(aptMap(plan));
      const state = startState(plan);
      for (const w of wallPointsOf(state))
        for (const d of w.dirs) {
          const line = cutLine(aptMap(plan), w.at, d)!;
          const where = cutWhere(state, w.at, line.end);
          const ch = freeChar(plan, "WC");
          const r = cutRoom(state, w.at, line.end, "WC", ch, ctx);
          if ("why" in where) {
            assert.equal(r.refused, where.why);
            refused++;
            continue;
          }
          const at = `${c.id}: ${w.at} ${d}`;
          assert.ok(r.changed, `${at}: ${r.refused}`);
          cuts++;
          assert.deepEqual(planProblems(c.brief, r.state.plan, fx.zones), [], at);
          assert.deepEqual(hashes(r.state.plan), hashes(plan), `${at}: # unchanged`);
          const after = partsAll(aptMap(r.state.plan));
          for (const [room, n] of after) if (room !== ch) assert.ok(n <= (before.get(room) ?? 0), `${at}: ${room} in ${n} parts`);
          assert.equal(after.get(ch), 1, `${at}: the new room is one part`);
          assert.equal(count(r.state.plan, ch), where.part.length);
          assert.ok(where.part.length <= where.keep.length, `${at}: the larger part keeps the room`);
        }
    }
  }
  assert.ok(cuts > 100, `${cuts} cuts made`);
  assert.ok(refused > 0, `${refused} refused`);
});
