// The editor's walls (src/studio/editor/segments.ts, move.ts; EDITOR.md 1.2, 2.1, 2.2; N1, EDITOR2.md 3.1 to 3.4) on
// hand-made plans: a T-junction splits the wall it touches into two segments, kinds (room wall, open side, outline), the
// hit test with a tolerance in metres, the old limits per direction with their reasons (an L-shaped room squeezed to
// one cell, a corridor that would fall into two parts), which since N1 are pauses: one step on, the wall meets the next
// wall and the strip goes to the room that grows, a corridor cut in two becomes two corridors, and only the outline
// stops a move; the architect's gesture on J22-A (the bath's upper wall up to the kitchen in one drag); several walls in one
// step (parallel walls as one, a room grown at its corner); a stretch of a wall moved on its own; and the zig-zag after
// a split.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aptMap } from "../../src/studio/editor/grid";
import type { RegionMap } from "../../src/studio/editor/grid";
import { asShown } from "../../src/studio/editor/check";
import { FURNITURE_FORMAT, furnitureRooms } from "../../src/studio/editor/furniture";
import { dragAmount, dragSteps, moveRange, moveWall, moveWalls, splitWall } from "../../src/studio/editor/move";
import { apply, stepWords } from "../../src/studio/editor/ops";
import { planProblems } from "../../src/studio/editor/plan";
import { aptLimits, aptSegments, clampSteps, hitSegment, junctionsOf, limitOf, piecesOf, reachOf, segmentOfPiece, segmentsOf } from "../../src/studio/editor/segments";
import type { Segment } from "../../src/studio/editor/segments";
import { J22, J22_ENTRANCE, brief, count, ctxOf, mk, parts, st } from "./helpers";

const ids = (segs: Segment[], kind?: string) => segs.filter((s) => !kind || s.kind === kind).map((s) => s.id).sort();

test("a T-junction splits the wall it touches into two segments, each with its own pair of rooms", () => {
  const p = mk(["aaabbb", "aaabbb", "cccccc", "cccccc"]);
  const segs = aptSegments(p);
  const room = segs.filter((s) => s.kind === "room");
  assert.deepEqual(ids(room), ["h2:0-3", "h2:3-6", "v3:2-4"]);
  const left = room.find((s) => s.id === "h2:0-3")!;
  assert.deepEqual([left.low, left.high, left.movable], ["c", "a", true]);
  assert.equal(room.find((s) => s.id === "h2:3-6")!.high, "b");
  assert.ok(segs.filter((s) => s.kind === "outline").every((s) => !s.movable), "the outline is fixed");
  const m = aptMap(p);
  for (const pc of piecesOf(m)) assert.equal(segs.filter((s) => s.axis === pc.axis && s.line === pc.line && s.from <= pc.at && pc.at < s.to).length, 1);
  const j = new Set(junctionsOf(m).map((q) => q.join(",")));
  for (const s of segs) for (const e of s.axis === "v" ? [[s.line, s.from], [s.line, s.to]] : [[s.from, s.line], [s.to, s.line]]) assert.ok(j.has(e.join(",")), `${s.id} ends at a junction`);
  assert.equal(segmentOfPiece(segs, { axis: "h", line: 2, at: 4, low: "c", high: "b" })!.id, "h2:3-6");
});

test("an open kitchen's side to its living room is an open side, movable; its other walls are room walls", () => {
  const p = mk(["oooll", "oooll", "bbbbb"], [], { o: "Open kitchen", l: "Living room", b: "Bedroom" });
  const segs = aptSegments(p);
  assert.deepEqual(ids(segs, "open"), ["v3:1-3"]);
  assert.ok(segs.find((s) => s.id === "v3:1-3")!.movable);
  assert.ok(ids(segs, "room").includes("h1:0-3"));
  // a living room sharing only one side is not opened onto
  const q = mk(["oooo", "oool", "bbbb"], [], { o: "Open kitchen", l: "Living room", b: "Bedroom" });
  assert.deepEqual(ids(aptSegments(q), "open"), []);
});

test("the hit test picks the nearest segment within the tolerance in metres", () => {
  const p = mk(["aaabbb", "aaabbb", "cccccc", "cccccc"]);
  const segs = aptSegments(p);
  const h = hitSegment(segs, [1.2, 2.05], 0.1);
  assert.equal(h!.seg.id, "h2:0-3");
  assert.ok(Math.abs(h!.d - 0.05) < 1e-9);
  assert.equal(hitSegment(segs, [1.2, 2.5], 0.1), null, "0.5 cells = 0.3125 m is beyond 0.1 m");
  assert.equal(hitSegment(segs, [2.95, 3.1], 0.1)!.seg.id, "v3:2-4");
  assert.equal(hitSegment(segs, [1.2, 2.05], 0.1, 0.625, (s) => s.kind === "outline"), null);
});

test("an L-shaped room squeezed to one cell: the old limit and its reason are now a pause; one step on, the wall meets the WC", () => {
  // b: x 2..5 at y 2..3 and x 2..3 at y 0..1 (an L); a left of it; c below its right arm
  const p = mk(["aabbbb", "aabbbb", "aabbcc", "aabbcc"], [], { a: "Living room", b: "Bathroom", c: "WC" });
  const s = aptSegments(p).find((x) => x.id === "v2:0-4")!;
  assert.deepEqual([s.low, s.high], ["a", "b"]);
  const lim = aptLimits(p, s);
  assert.equal(lim.plus.k, 1);
  assert.equal(lim.plus.stop.why, "narrow");
  assert.equal(lim.plus.stop.row, 0);
  assert.equal(lim.plus.stop.words, "the bathroom would be one grid step (0.625 m) wide");
  assert.equal(lim.minus.k, 1, "the living room keeps one cell");
  const ctx = ctxOf(p);
  const one = moveWall(st(p), s, 1, ctx);
  assert.ok(one.changed);
  assert.deepEqual(one.state.plan.grid, ["aaabbb", "aaabbb", "aaabcc", "aaabcc"]);
  assert.equal(parts(one.state.plan, "b"), 1);
  // since N1 (AP44, EDITOR2.md 3.1) the step past the old stop is made: in rows 0 and 1 the bathroom's strip goes to the
  // living room and the wall lands on the WC's wall; the bathroom keeps its upper arm, one piece (this test refused the
  // step before N1)
  const two = moveWall(st(p), s, 2, ctx);
  assert.ok(two.changed);
  assert.deepEqual(two.state.plan.grid, ["aaaabb", "aaaabb", "aaaacc", "aaaacc"]);
  assert.equal(parts(two.state.plan, "b"), 1);
  assert.deepEqual(two.notes, []);
  assert.deepEqual(planProblems(brief(p), two.state.plan), []);
  const range = moveRange(st(p), [s], "v", 1, ctx);
  assert.equal(range.hard, 4, "the outline four steps away");
  assert.deepEqual(range.detents, [1, 3], "a pause at the old stop and before the last step");
  assert.deepEqual(range.events.filter((e) => e.k === 2).map((e) => `${e.what}: ${e.more}`), ["the living room meets the wc: the bathroom's strip (0.8 m²) goes to the living room"]);
  assert.deepEqual(range.events.filter((e) => e.k === 4).map((e) => e.what).sort(), ["the bathroom is gone", "the living room meets the apartment's outline", "the wc is gone"]);
  const all = moveWall(st(p), s, 4, ctx);
  assert.deepEqual(all.state.plan.grid, ["aaaaaa", "aaaaaa", "aaaaaa", "aaaaaa"]);
  assert.deepEqual(all.state.plan.legend, { a: "Living room" });
  assert.deepEqual(all.gone, ["b", "c"]);
  assert.deepEqual(all.notes, ["the bathroom is gone", "the wc is gone"]);
  const over = moveWall(st(p), s, 5, ctx);
  assert.equal(over.changed, false);
  assert.equal(over.refused, "the living room reaches the apartment's outline");
  assert.equal(over.stop!.why, "outline");
  assert.deepEqual(clampSteps(lim, 3.4), { k: 1, stop: lim.plus.stop });
  assert.deepEqual(clampSteps(lim, -0.4), { k: 0, stop: null });
});

test("a move that cuts the corridor in two: the old stop is a pause, then the part cut off is a corridor of its own", () => {
  // the corridor h: two rows right of the living room l, and one cell above them that joins only through x = 1
  const p = mk(["thttt", "lhhhh", "lhhhh", "lllll"], [], { t: "Bathroom", h: "Corridor", l: "Living room" });
  const s = aptSegments(p).find((x) => x.low === "l" && x.high === "h" && x.axis === "v")!;
  assert.equal(s.id, "v1:1-3");
  const lim = aptLimits(p, s);
  assert.equal(lim.plus.k, 0);
  assert.equal(lim.plus.stop.why, "parts");
  assert.equal(lim.plus.stop.words, "the corridor would fall into two parts");
  // since N1 (AP44 default 6, EDITOR2.md 3.2) the step is made after a pause: the larger part keeps the corridor, the
  // cell cut off becomes "Corridor 2" with the architect's piece standing in it (this test refused the step before N1)
  const desk = { name: "Desk", lines: [{ closed: true, points: [[0.7, 2.0], [1.1, 2.0], [1.1, 2.3], [0.7, 2.3]] }] };
  const q = { ...p, furniture: { format: FURNITURE_FORMAT, rooms: { h: [desk] } } };
  const range = moveRange(st(q), [s], "v", 1, ctxOf(q));
  assert.deepEqual(range.detents, [0, 3], "a pause before the first step, and before the wall meets the outline");
  assert.deepEqual(range.events.filter((e) => e.k === 1).map((e) => `${e.what}: ${e.more}`), ["the corridor is cut in two: its part of 0.4 m² becomes the corridor 2"]);
  assert.equal(asShown(`one more step and ${range.events[0].what}`), "one more step and the hall is cut in two");
  const r = moveWall(st(q), s, 1, ctxOf(q));
  assert.ok(r.changed);
  assert.deepEqual(r.state.plan.grid, ["tattt", "llhhh", "llhhh", "lllll"]);
  assert.deepEqual(r.state.plan.legend, { t: "Bathroom", h: "Corridor", l: "Living room", a: "Corridor" });
  assert.deepEqual(r.made, [{ room: "a", from: "h", cells: 1 }]);
  assert.deepEqual(r.notes, ["the corridor is cut in two: its part of 0.4 m² is now the corridor 2"]);
  assert.deepEqual(furnitureRooms(r.state.plan), { h: [], a: [desk] }, "the desk went with the part it stands in");
  assert.deepEqual(planProblems(brief(p), r.state.plan), []);
  assert.equal(count(p, "h"), 9);
});

test("J22-A of F1-05, the architect's gesture: the bath's upper wall dragged up to the kitchen in one drag (EDITOR2.md 1.2, 3.1)", () => {
  // The architect's plan in its own frame (y up): the bath on top, the studio, the kitchen below; the entrance on the top edge
  const ctx = ctxOf(J22, { entrance_wall: J22_ENTRANCE });
  const wall = aptSegments(J22).find((x) => x.id === "h8:0-4")!;
  assert.deepEqual([wall.low, wall.high], ["a", "b"]);
  // before N1 the wall stopped after 3 steps: "the studio would be one grid step (0.625 m) wide"
  assert.equal(aptLimits(J22, wall).minus.k, 3);
  assert.equal(aptLimits(J22, wall).minus.stop.words, "the studio would be one grid step (0.625 m) wide");
  const range = moveRange(st(J22), [wall], "h", -1, ctx);
  assert.equal(range.hard, 8);
  assert.equal(range.stop.words, "the bathroom reaches the apartment's outline");
  assert.deepEqual(range.detents, [3, 6, 7], "pauses at the old stop, before the kitchen's door goes, before the kitchen goes");
  const at = (k: number) => range.events.filter((e) => e.k === k).map((e) => (e.more ? `${e.what}: ${e.more}` : e.what));
  assert.deepEqual(at(4), ["the bathroom meets the kitchen: the studio's strip (1.6 m²) goes to the bathroom"]);
  assert.deepEqual(at(7), ["the door between the studio and the kitchen is dropped"]);
  assert.deepEqual(at(8), ["the bathroom meets the apartment's outline: the kitchen's strip (1.6 m²) goes to the bathroom", "the kitchen is gone"]);
  // the words at the pointer, as the canvas names the rooms (EDITOR2.md 3.7)
  assert.equal(asShown(`one more step and ${range.events[0].what}`), "one more step and the bath meets the kitchen");
  // the snap: 4 steps, one step of the history; the bath 12.5 m², the studio 18.75 m² in one piece, the doors stay
  const r = moveWall(st(J22), wall, -4, ctx);
  assert.ok(r.changed);
  assert.deepEqual(r.state.plan.grid, [...Array(8).fill("bbbbaaaa"), ...Array(4).fill("ccccaaaa")]);
  assert.deepEqual([count(r.state.plan, "b") * 0.390625, count(r.state.plan, "a") * 0.390625], [12.5, 18.75]);
  assert.equal(parts(r.state.plan, "a"), 1);
  assert.deepEqual(r.notes, []);
  assert.deepEqual(r.state.plan.doors, J22.doors);
  assert.deepEqual(planProblems(brief(J22), r.state.plan), []);
  assert.deepEqual(r.state.plan, range.outcomes[3].state.plan, "the drag's preview is the step made");
  assert.equal(stepWords(st(J22), { op: "move", wall, k: -4 }, r, ctx), "the wall between the studio and the bathroom moved 4 steps (2.5 m)");
  // on: the joined wall squeezes the kitchen; at the outline the kitchen is gone, Undo brings it back
  const five = moveWall(st(J22), wall, -5, ctx);
  assert.deepEqual(five.state.plan.grid.slice(8), ["bbbbaaaa", "ccccaaaa", "ccccaaaa", "ccccaaaa"]);
  const eight = moveWall(st(J22), wall, -8, ctx);
  assert.deepEqual(eight.state.plan.legend, { a: "Studio", b: "Bathroom" });
  assert.deepEqual(eight.gone, ["c"]);
  assert.deepEqual(eight.notes, ["the kitchen is gone", "the door between the studio and the kitchen dropped: no room left for it"]);
  assert.equal(moveWall(st(J22), wall, -9, ctx).refused, "the bathroom reaches the apartment's outline");
  assert.deepEqual(reachOf(aptMap(J22), wall, -1, "the bathroom"), { k: 8, stop: { why: "outline", region: "#", row: 0, words: "the bathroom reaches the apartment's outline" } });
});

test("several walls in one step (Shift, EDITOR2.md 3.3): parallel walls move as one; a room grown at its corner stays a rectangle", () => {
  // a corridor one cell wide between a living room and a bedroom: both its walls moved together shift it
  const p = mk(["aaahbbb", "aaahbbb", "aaahbbb"], [], { a: "Living room", h: "Corridor", b: "Bedroom" });
  const ctx = ctxOf(p);
  const segs = aptSegments(p);
  const left = segs.find((x) => x.id === "v3:0-3")!;
  const right = segs.find((x) => x.id === "v4:0-3")!;
  const two = moveWalls(st(p), [left, right], 2, 0, ctx);
  assert.ok(two.changed);
  assert.deepEqual(two.state.plan.grid, ["aaaaahb", "aaaaahb", "aaaaahb"], "the leading wall moves first, so the corridor keeps its width");
  assert.equal(apply(st(p), { op: "moves", walls: [left, right], kv: 2, kh: 0 }, ctx).state.plan.grid.join(), two.state.plan.grid.join());
  assert.equal(stepWords(st(p), { op: "moves", walls: [left, right], kv: 2, kh: 0 }, two, ctx), "2 walls moved together 2 steps (1.25 m)");
  // alone, the corridor's left wall swallows it at once (a pause before); together nothing is cut or gone on the way
  assert.deepEqual(moveRange(st(p), [left], "v", 1, ctx).detents, [0, 3]);
  const both = moveRange(st(p), [left, right], "v", 1, ctx);
  assert.equal(both.hard, 3, "the nearer outline holds both");
  assert.deepEqual(both.events.filter((e) => e.k < 3).map((e) => e.kind), []);
  assert.equal(moveWalls(st(p), [left, right], 4, 0, ctx).refused, "the corridor reaches the apartment's outline");
  // a room R at the corner of a bedroom above and a children's room beside: its right and its upper wall dragged
  // diagonally; the upper wall, found again after the right one moved, spans the new column too
  const q = mk(["bbbbbb", "bbbbbb", "RRRccc", "RRRccc", "RRRccc"], [], { b: "Bedroom", R: "Bathroom", c: "Children" });
  const qs = aptSegments(q);
  const r = moveWalls(st(q), [qs.find((x) => x.id === "v3:0-3")!, qs.find((x) => x.id === "h3:0-3")!], 1, 1, ctxOf(q));
  assert.ok(r.changed);
  assert.deepEqual(r.state.plan.grid, ["bbbbbb", "RRRRbb", "RRRRcc", "RRRRcc", "RRRRcc"]);
  assert.equal(count(r.state.plan, "R"), 16);
  assert.deepEqual(planProblems(brief(q), r.state.plan), []);
});

test("a stretch of a wall (a run of its pieces, EDITOR2.md 3.4) moves on its own: the jog without a split; removing it joins the two rooms", () => {
  const p = mk(["aaaaaa", "aaaaaa", "cccccc", "cccccc"], [], { a: "Living room", c: "Bedroom" });
  const ctx = ctxOf(p);
  const piece = { axis: "h" as const, line: 2, from: 3, to: 6 };
  const mv = moveWall(st(p), piece, 1, ctx);
  assert.ok(mv.changed);
  assert.deepEqual(mv.state.plan.grid, ["aaaaaa", "aaaccc", "cccccc", "cccccc"], "as split then moved (the test of the zig-zag below)");
  assert.equal(stepWords(st(p), { op: "move", wall: piece, k: 1 }, mv, ctx), "a piece of the wall between the bedroom and the living room moved 1 step (0.625 m)");
  const range = moveRange(st(p), [piece], "h", 1, ctx);
  assert.equal(range.hard, 2);
  assert.deepEqual(range.outcomes[0].state.plan, mv.state.plan);
  // a stretch outside every wall is no wall
  assert.equal(moveWall(st(p), { axis: "h", line: 3, from: 3, to: 6 }, 1, ctx).refused, "this wall is no longer there");
  const gone = apply(st(p), { op: "remove_wall", wall: piece }, ctx);
  assert.deepEqual(gone.state.plan.grid, ["aaaaaa", "aaaaaa", "aaaaaa", "aaaaaa"], "on today's cell model the rest of the wall cannot stand free (N2)");
});

test("a drag across a wall in steps, not rounded (the detents round it, gestures.ts detentSteps)", () => {
  assert.equal(dragAmount("v", [10, 5], [11.0, 5.4], { sx: 1, sy: 1 }), 1.6);
  assert.equal(dragAmount("v", [10, 5], [11.0, 5.4], { sx: -1, sy: 1 }), -1.6);
  assert.ok(Math.abs(dragAmount("h", [10, 5], [10.2, 4.3], { sx: 1, sy: -1 }) - 1.12) < 1e-9);
});

test("a fixed wall does not move and says why; a move of 0 changes nothing", () => {
  const p = mk(["aabb", "aabb"]);
  const segs = aptSegments(p);
  const out = segs.find((s) => s.kind === "outline")!;
  assert.equal(moveWall(st(p), out, 1, ctxOf(p)).refused, "the apartment's outline: move it from outside");
  assert.equal(aptLimits(p, out).plus.k, 0);
  const wall = segs.find((s) => s.kind === "room")!;
  const r = moveWall(st(p), wall, 0, ctxOf(p));
  assert.equal(r.changed, false);
  assert.equal(r.refused, null);
});

test("a split makes two segments; moving one part makes the zig-zag and the split is forgotten", () => {
  const p = mk(["aaaaaa", "aaaaaa", "cccccc", "cccccc"], [], { a: "Living room", c: "Bedroom" });
  const ctx = ctxOf(p);
  const wall = aptSegments(p).find((s) => s.kind === "room")!;
  assert.equal(wall.id, "h2:0-6");
  const sp = splitWall(st(p), wall, 3.3);
  assert.ok(sp.changed);
  assert.deepEqual(sp.state.splits, [[3, 2]]);
  assert.deepEqual(sp.state.plan, p, "a split changes no cell");
  const segs = aptSegments(sp.state.plan, sp.state.splits).filter((s) => s.kind === "room");
  assert.deepEqual(ids(segs), ["h2:0-3", "h2:3-6"]);
  const mv = moveWall(sp.state, segs.find((s) => s.id === "h2:3-6")!, 1, ctx);
  assert.ok(mv.changed);
  assert.deepEqual(mv.state.plan.grid, ["aaaaaa", "aaaccc", "cccccc", "cccccc"]);
  assert.deepEqual(mv.state.splits, [], "the jog is a real corner: the split is forgotten");
  assert.deepEqual(ids(aptSegments(mv.state.plan, mv.state.splits), "room"), ["h2:0-3", "h3:3-6", "v3:2-3"]);
  // several splits on one segment; never strictly inside a door; a wall of one side cannot be split
  const d = mk(["aaaaaa", "cccccc"], [{ room: "a", from: "c", at: [2.5, 1] }, { room: "a", from: "c", at: [3.5, 1] }], { a: "Living room", c: "Bedroom" });
  const w = aptSegments(d).find((s) => s.kind === "room")!;
  const s1 = splitWall(st(d), w, 3);
  assert.deepEqual(s1.state.splits, [[2, 1]], "3 lies inside the door: the nearest allowed point, the lower on a tie");
  const w2 = aptSegments(d, s1.state.splits).find((s) => s.id === "h1:2-6")!;
  assert.deepEqual(splitWall(s1.state, w2, 5).state.splits, [[2, 1], [5, 1]]);
  const short = mk(["ab"]);
  assert.match(splitWall(st(short), aptSegments(short).find((s) => s.kind === "room")!, 0.5).refused!, /no place to split/);
});

test("a drag's steps: its distance along the segment's normal in the plan's frame, rounded to 0.625 m", () => {
  const v = { axis: "v" as const, line: 3, from: 0, to: 4 };
  const h = { axis: "h" as const, line: 2, from: 0, to: 6 };
  assert.equal(dragSteps(v, [10, 5], [11.0, 5.4], { sx: 1, sy: 1 }), 2, "1.0 m right: 1.6 steps, 2");
  assert.equal(dragSteps(v, [10, 5], [11.0, 5.4], { sx: -1, sy: 1 }), -2, "a mirrored frame: right on the screen is toward smaller x in the plan");
  assert.equal(dragSteps(h, [10, 5], [10.2, 4.3], { sx: 1, sy: -1 }), 1);
  assert.equal(dragSteps(h, [10, 5], [10.2, 5.2], { sx: 1, sy: 1 }), 0);
});

test("outside, the limits can be measured on another map: the rooms behind an apartment wall (P4)", () => {
  // two apartments A (x 0..2) and B (x 3..5); B's rooms: a WC of 2 columns in rows 0..1, a bedroom beyond and above it
  const cells = (f: (x: number, y: number) => string): RegionMap => {
    const out: string[] = [];
    for (let y = 0; y < 4; y++) for (let x = 0; x < 6; x++) out.push(f(x, y));
    return { x0: 0, y0: 0, w: 6, h: 4, cells: out };
  };
  const apts = cells((x) => (x < 3 ? "A" : "B"));
  const rooms = cells((x, y) => (x < 3 ? "A/l" : y < 2 && x < 5 ? "B/w" : "B/b"));
  const seg = segmentsOf(apts, [], (a, b) => (a === "#" || b === "#" ? "fixed" : "apartment")).find((s) => s.kind === "apartment")!;
  assert.equal(seg.id, "v3:0-4");
  const name = (r: string) => ({ "B/w": "the WC of B", "B/b": "the bedroom of B", "A/l": "the living room of A" })[r] ?? r;
  const plus = limitOf(apts, seg, 1, { name, depthMap: rooms });
  assert.deepEqual([plus.k, plus.stop.why, plus.stop.region, plus.stop.row, plus.stop.words], [1, "narrow", "B/w", 0, "the WC of B would be one grid step (0.625 m) wide"]);
  assert.equal(limitOf(apts, seg, 1).k, 2, "on the apartments alone B keeps one column of three");
  assert.equal(limitOf(apts, seg, -1, { name, depthMap: rooms }).k, 2);
  const p = mk(["aabbbb", "aabbbb", "aabbcc", "aabbcc"], [], { a: "Living room", b: "Bathroom", c: "WC" });
  const s = aptSegments(p).find((x) => x.id === "v2:0-4")!;
  assert.deepEqual(limitOf(aptMap(p), s, 1, { depthMap: aptMap(p) }), limitOf(aptMap(p), s, 1), "inside, the map itself");
});
