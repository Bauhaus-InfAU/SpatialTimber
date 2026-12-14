// Rooms in the editor (src/studio/editor/rooms.ts; EDITOR.md 2.3 to 2.5): delete a room into the neighbour it shares the
// longest wall with (ties since N1, EDITOR2.md 3.5: the larger, a door to it, the first in the legend), its doors and its
// entrance following; the walk-through's trap and slip on J22-A (H113 1.3 steps 2 and 13);
// remove a wall keeping the larger room (an open side: the open kitchen joins its living room); the door rule of a new
// room (kept for the cut of AP28; the rectangle drawing was dropped, AP29); a retype sending the architect's furniture back to
// the program's. Since N4 (EDITOR2.md 3.4, 3.6, 4.5; AP41): a wall or a stretch opened (a room line, the two rooms stay
// two rooms) and made a wall again; the doors on it; the kitchen opened to the living room is an open kitchen; an
// existing Open kitchen's side made a wall; the Open-kitchen refusals gone (a room joining or retyped to an open kitchen
// keeps its doors: the three tests that held those refusals changed by AP41); the types offered.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FURNITURE_FORMAT, furnitureRooms } from "../../src/studio/editor/furniture";
import { planProblems } from "../../src/studio/editor/plan";
import { apply } from "../../src/studio/editor/ops";
import { autoDoor, charFree, deleteRoom, removeWall, retypeRoom, typesToOffer } from "../../src/studio/editor/rooms";
import { aptSegments, refOf } from "../../src/studio/editor/segments";
import { stepWords } from "../../src/studio/editor/ops";
import type { Step } from "../../src/studio/editor/ops";
import { invariantProblems } from "../../src/studio/editor/walls";
import { openings, read } from "../../src/studio/plan2";
import type { Plan2 } from "../../src/studio/plan2";
import { J22, J22_ENTRANCE, brief, count, ctxOf, doorsBetween, mk, st } from "./helpers";

test("delete a room: its floor joins the neighbour it shares the longest wall with, doors and the entrance follow", () => {
  const p = mk(
    ["aaab", "RRRb", "RRRb"],
    [{ room: "R", from: "entrance", at: [0, 0.5] }, { room: "b", from: "R", at: [3, 0.5] }, { room: "a", from: "R", at: [1.5, 2] }],
    { a: "Living room", R: "Corridor", b: "Bedroom" },
  );
  const r = deleteRoom(st(p), "R", ctxOf(p));
  assert.ok(r.changed);
  assert.deepEqual(r.state.plan.grid, ["aaab", "aaab", "aaab"], "3 sides with a, 2 with b");
  assert.deepEqual(r.state.plan.legend, { a: "Living room", b: "Bedroom" });
  assert.deepEqual(r.state.plan.doors, [{ room: "a", from: "entrance", at: [0, 0.5] }, { room: "b", from: "a", at: [3, 0.5] }], "the door between the two removed, the door to b now from a, the entrance into a");
  assert.deepEqual(planProblems(brief(p), r.state.plan), []);
});

test("delete a room: on a tie the larger, then the room with a door to it, then the first in the legend (N1, EDITOR2.md 3.5)", () => {
  const larger = mk(["aaRb", "aaRb"], [], { a: "Bedroom", R: "WC", b: "Bathroom" });
  assert.deepEqual(deleteRoom(st(larger), "R", ctxOf(larger)).state.plan.grid, ["aaab", "aaab"], "a is larger");
  // before N1 a door to the smaller neighbour won over size (this case gave "aabb"): the trap of H113 1.3 step 2
  const door = mk(["aaRb", "aaRb"], [{ room: "R", from: "b", at: [3, 0.5] }], { a: "Bedroom", R: "WC", b: "Bathroom" });
  assert.deepEqual(deleteRoom(st(door), "R", ctxOf(door)).state.plan.grid, ["aaab", "aaab"], "the larger wins over a door to the smaller");
  const doorTie = mk(["aRb", "aRb"], [{ room: "R", from: "b", at: [2, 0.5] }], { a: "Bedroom", R: "WC", b: "Bathroom" });
  assert.deepEqual(deleteRoom(st(doorTie), "R", ctxOf(doorTie)).state.plan.grid, ["abb", "abb"], "the same size: the door to b decides");
  const same = mk(["aRb", "aRb"], [], { a: "Bedroom", R: "WC", b: "Bathroom" });
  assert.deepEqual(deleteRoom(st(same), "R", ctxOf(same)).state.plan.grid, ["aab", "aab"], "a is first in the legend");
  const later = mk(["aRb", "aRb"], [], { b: "Bathroom", R: "WC", a: "Bedroom" });
  assert.deepEqual(deleteRoom(st(later), "R", ctxOf(later)).state.plan.grid, ["abb", "abb"], "b is first in this legend");
  const only = mk(["aa"]);
  assert.equal(deleteRoom(st(only), "a", ctxOf(only)).refused, "the only room cannot go");
  assert.equal(deleteRoom(st(only), "z", ctxOf(only)).refused, "no such room");
});

test("J22-A, the walk-through's trap and slip (H113 1.3 steps 2 and 13): the old kitchen joins the studio; since N4 its door to the open kitchen stays (AP41)", () => {
  const ctx = ctxOf(J22, { entrance_wall: J22_ENTRANCE });
  // step 1: a new wall from the old kitchen's corner (4, 4) to the outline makes the studio's corner an open kitchen; the
  // cut moves the old kitchen's door onto it
  const c1 = apply(st(J22), { op: "cut", from: [4, 4], to: [8, 4], type: "Open kitchen", room: "o" }, ctx);
  assert.ok(c1.changed);
  assert.equal(count(c1.state.plan, "o"), 16);
  assert.equal(doorsBetween(c1.state.plan, "c", "o").length, 2);
  // Delete on the old kitchen: 4 sides with the open kitchen, 4 with the studio; the larger, the studio, wins (before N1
  // the door gave the old kitchen to the open kitchen)
  const del = apply(c1.state, { op: "delete_room", room: "c" }, ctx);
  assert.deepEqual([count(del.state.plan, "a"), count(del.state.plan, "o")], [64, 16]);
  // the door the cut put on the open kitchen now lies between the studio and the open kitchen and stays: by AP41 the
  // app removes no door into an open kitchen (N1 to N3 removed it, named: "an open kitchen zone gets no door")
  assert.equal(doorsBetween(del.state.plan, "a", "o").length, 2);
  assert.deepEqual(del.notes, []);
  // step 2 of the route: removing the old kitchen's lower wall gives the same
  const rw = apply(c1.state, { op: "remove_wall", wall: { axis: "h", line: 4, from: 0, to: 4 } }, ctx);
  assert.deepEqual(rw.state.plan.grid, del.state.plan.grid);
  assert.deepEqual(rw.state.plan.doors, del.state.plan.doors);
  assert.deepEqual(rw.notes, del.notes);
  assert.deepEqual(planProblems(brief(J22), rw.state.plan), []);
});

test("delete a room: its furniture goes; joining an open kitchen its doors stay (N4, AP41)", () => {
  const f = { format: FURNITURE_FORMAT, rooms: { R: [{ name: "Bed", lines: [{ closed: true, points: [[0.1, 0.1], [0.5, 0.1], [0.5, 0.5]] }] }] } };
  const p = { ...mk(["oooR", "oooR", "hhhh"], [{ room: "R", from: "h", at: [3.5, 1] }], { o: "Open kitchen", R: "Bedroom", h: "Corridor" }), furniture: f };
  const r = deleteRoom(st(p), "R", ctxOf(p));
  assert.deepEqual(r.state.plan.grid, ["oooo", "oooo", "hhhh"]);
  assert.equal(furnitureRooms(r.state.plan), null, "R's furniture went, and with it the part");
  assert.ok(!("furniture" in r.state.plan));
  // before N4 the door to the corridor was removed: "an open kitchen zone gets no door"
  assert.deepEqual(r.state.plan.doors, [{ room: "o", from: "h", at: [3.5, 1] }]);
  assert.deepEqual(r.notes, []);
  assert.deepEqual(planProblems(brief(p), r.state.plan), []);
});

test("remove a wall: the smaller room joins the larger, which keeps its name and type; an open side joins the open kitchen to its living room", () => {
  const p = mk(["llllbb", "llllbb"], [{ room: "b", from: "l", at: [4, 0.5] }], { l: "Living room", b: "Bedroom" });
  const w = aptSegments(p).find((s) => s.kind === "room")!;
  const r = removeWall(st(p), w, ctxOf(p));
  assert.deepEqual(r.state.plan.grid, ["llllll", "llllll"]);
  assert.deepEqual(r.state.plan.legend, { l: "Living room" });
  assert.deepEqual(r.state.plan.doors, []);
  const tie = mk(["aabb"], [], { a: "Bedroom", b: "Children" });
  assert.deepEqual(removeWall(st(tie), aptSegments(tie).find((s) => s.kind === "room")!, ctxOf(tie)).state.plan.legend, { a: "Bedroom" }, "on a tie the later in the legend goes");
  const o = mk(["oooooll", "oooooll"], [], { o: "Open kitchen", l: "Living room" });
  const side = aptSegments(o).find((s) => s.kind === "open")!;
  const q = removeWall(st(o), side, ctxOf(o));
  assert.deepEqual(q.state.plan.legend, { l: "Living room" }, "the open kitchen, though larger, joins the living room");
  assert.equal(count(q.state.plan, "l"), 14);
  const out = aptSegments(o).find((s) => s.kind === "outline")!;
  assert.equal(removeWall(st(o), out, ctxOf(o)).refused, "the apartment's outline: move it from outside");
});

test("the door rule of a new room (kept for the cut, AP28, AP29): 2 sides in the middle of the longest straight shared wall", () => {
  const p = mk(["ttllll", "ttllll", "hhhhhh", "bbbbbb"], [], { l: "Living room", h: "Corridor", b: "Bedroom", t: "Bathroom" });
  const d = autoDoor(p, "l", "t", "l")!;
  assert.deepEqual(doorsBetween(d, "t", "l"), [{ room: "t", from: "l", at: [2, 2.5] }, { room: "t", from: "l", at: [2, 3.5] }]);
  assert.deepEqual(planProblems(brief(p), d), []);
  // the longest run: the bathroom shares 2 sides with the living room and 2 with the hall; a 5-side wall gets its middle
  const q = mk(["lllll", "hhhhh"], [], { l: "Living room", h: "Corridor" });
  assert.deepEqual(doorsBetween(autoDoor(q, "h", "l", "h")!, "l", "h").map((x) => x.at), [[1.5, 1], [2.5, 1]]);
  // none on a wall of one side, none at an open kitchen, none where a door takes the sides
  assert.equal(autoDoor(mk(["lw", "hh"], [], { l: "Living room", w: "WC", h: "Corridor" }), "l", "w", "l"), null);
  assert.equal(autoDoor(mk(["oooll", "oooll"], [], { o: "Open kitchen", l: "Living room" }), "o", "l", "l"), null);
  const taken = mk(["ttll", "ttll"], [{ room: "t", from: "l", at: [2, 0.5] }], { t: "Bathroom", l: "Living room" });
  assert.equal(autoDoor(taken, "l", "t", "l"), null);
  assert.equal(charFree(p, "l"), false);
  assert.equal(charFree(p, "w"), true);
  assert.equal(charFree(p, "ww"), false);
});

test("retype to an open kitchen keeps its doors (N4, AP41) and the architect's furniture of the room goes back to the program's", () => {
  const f = { format: FURNITURE_FORMAT, rooms: { k: [{ name: "Sink", lines: [{ closed: true, points: [[0.1, 1.4], [0.6, 1.4], [0.6, 1.8], [0.1, 1.8]] }] }] } };
  const p = { ...mk(["kkkll", "hhhhh"], [{ room: "k", from: "h", at: [0.5, 1] }, { room: "k", from: "h", at: [1.5, 1] }, { room: "l", from: "h", at: [3.5, 1] }], { k: "Kitchen", l: "Living room", h: "Corridor" }), furniture: f };
  const r = retypeRoom(st(p), "k", "Open kitchen", ctxOf(p));
  assert.ok(r.changed);
  assert.equal(r.state.plan.legend.k, "Open kitchen");
  // before N4 its door to the corridor was removed: "an open kitchen zone gets no door"
  assert.deepEqual(r.state.plan.doors, p.doors);
  assert.deepEqual(r.notes, ["your furniture of the kitchen goes back to the program's"]);
  assert.ok(!("furniture" in r.state.plan));
  assert.equal(retypeRoom(st(p), "k", "Kitchen", ctxOf(p)).changed, false, "the same type changes nothing");
  assert.equal(retypeRoom(st(p), "k", "Sauna", ctxOf(p)).refused, "unknown room type Sauna");
  const b = retypeRoom(st(p), "l", "Bedroom", ctxOf(p));
  assert.deepEqual(b.state.plan.doors.length, 3, "another type keeps the doors");
  assert.deepEqual(furnitureRooms(b.state.plan), f.rooms, "and the furniture of the other rooms");
});

// --------------------------------------------- a wall opened, a wall again, the open kitchen (N4, EDITOR2.md 4.5) --

// a kitchen k of 4 x 4 cells beside a living room l of 4 x 4 above a corridor h; the entrance into the corridor; a door
// from the corridor into each room and a door of 2 sides between the kitchen and the living room (x = 4, y 2 to 4)
const KL = () =>
  mk(
    ["kkkkllll", "kkkkllll", "kkkkllll", "kkkkllll", "hhhhhhhh"],
    [
      { room: "h", from: "entrance", at: [0, 0.5] },
      { room: "k", from: "h", at: [0.5, 1] }, { room: "k", from: "h", at: [1.5, 1] },
      { room: "l", from: "h", at: [5.5, 1] }, { room: "l", from: "h", at: [6.5, 1] },
      { room: "l", from: "k", at: [4, 2.5] }, { room: "l", from: "k", at: [4, 3.5] },
    ],
    { k: "Kitchen", l: "Living room", h: "Corridor" },
  );
const KW = { axis: "v" as const, line: 4, from: 1, to: 5 };

test("O opens a stretch: a room line, the two rooms stay two rooms; W makes it a wall again, the plan as before", () => {
  const p = KL();
  const ctx = ctxOf(p);
  const piece = { ...KW, from: 4, to: 5 };
  const o = apply(st(p), { op: "sides", wall: piece, state: "open" }, ctx);
  assert.ok(o.changed, o.refused ?? "");
  assert.deepEqual(o.state.plan.open, [{ rooms: ["k", "l"], at: [4, 4.5] }]);
  assert.deepEqual(o.state.plan.grid, p.grid, "no room changes");
  assert.deepEqual(o.state.plan.legend, p.legend);
  assert.deepEqual(o.notes, []);
  assert.equal(stepWords(st(p), { op: "sides", wall: piece, state: "open" }, o, ctx), "a piece of the wall between the kitchen and the living room opened (0.625 m)");
  assert.deepEqual(invariantProblems(brief(p).rows, o.state.plan, [], p), []);
  assert.deepEqual(planProblems(brief(p), o.state.plan), []);
  // the wall now runs: wall, door, wall, open (segments break where the state changes)
  assert.deepEqual(aptSegments(o.state.plan).filter((s) => s.axis === "v" && s.line === 4).map((s) => `${s.id} ${s.kind}`), ["v4:1-4 room", "v4:4-5 open"]);
  const w = apply(o.state, { op: "sides", wall: piece, state: "wall" }, ctx);
  assert.deepEqual(w.state.plan, p, "a wall again: the plan as before, no list");
  assert.equal(stepWords(o.state, { op: "sides", wall: piece, state: "wall" }, w, ctx), "a wall again between the kitchen and the living room (0.625 m)");
  // unchanged where the sides are so already
  assert.equal(apply(st(p), { op: "sides", wall: piece, state: "wall" }, ctx).refused, "this piece is a wall already");
  assert.equal(apply(o.state, { op: "sides", wall: piece, state: "open" }, ctx).refused, "this piece of the wall is open already");
});

test("a door on a stretch opened goes, or narrows when only part of it lies there, named; W on a stretch with a door makes it all wall", () => {
  const p = KL();
  const ctx = ctxOf(p);
  const part = apply(st(p), { op: "sides", wall: { ...KW, from: 1, to: 3 }, state: "open" }, ctx);
  assert.deepEqual(part.notes, ["the door between the kitchen and the living room is now 0.625 m wide"]);
  assert.deepEqual(doorsBetween(part.state.plan, "k", "l").map((d) => d.at), [[4, 3.5]]);
  assert.deepEqual(part.state.plan.open, [{ rooms: ["k", "l"], at: [4, 1.5] }, { rooms: ["k", "l"], at: [4, 2.5] }]);
  const all = apply(st(p), { op: "sides", wall: KW, state: "open" }, ctx);
  assert.deepEqual(all.notes, ["the door between the kitchen and the living room goes"]);
  assert.deepEqual(doorsBetween(all.state.plan, "k", "l"), []);
  const walled = apply(st(p), { op: "sides", wall: { ...KW, from: 2, to: 4 }, state: "wall" }, ctx);
  assert.deepEqual(walled.notes, ["the door between the kitchen and the living room goes"]);
  assert.ok(!("open" in walled.state.plan));
  // refused: the outline, a free-standing wall (it only goes)
  assert.equal(apply(st(p), { op: "sides", wall: { axis: "v", line: 0, from: 1, to: 5 }, state: "open" }, ctx).refused, "the apartment's outline: move it from outside");
  const free = { ...mk(["llll", "llll"]), walls: [{ room: "l", at: [2, 0.5] }] };
  assert.equal(apply(st(free), { op: "sides", wall: { axis: "v", line: 2, from: 0, to: 1 }, state: "open" }, ctxOf(free)).refused, "a free-standing wall stands inside one room: it cannot be opened, only removed (Delete)");
});

test("the kitchen opened to the living room is an open kitchen (AP41): a Kitchen with an opening of 2.5 m, the open kitchen's line", () => {
  const p = KL();
  const ctx = ctxOf(p);
  const o = apply(st(p), { op: "sides", wall: KW, state: "open" }, ctx);
  assert.equal(o.state.plan.legend.k, "Kitchen", "no Open kitchen type");
  const ops = openings(read(o.state.plan as unknown as Plan2));
  assert.equal(ops.length, 1);
  assert.deepEqual([ops[0].rooms, ops[0].sides], [["k", "l"], 4], "4 grids, 2.5 m: at least the open kitchen line (open_walls.md 2.4)");
  // the kitchen is still reached: through its door from the corridor and through the opening; a second door into the
  // living room from the kitchen's side is a second door of the living room
  const d = apply(o.state, { op: "door_span", wall: { ...KW, from: 2, to: 3 } }, ctx);
  assert.ok(d.changed, d.refused ?? "");
  assert.deepEqual(d.state.plan.open, [{ rooms: ["k", "l"], at: [4, 1.5] }, { rooms: ["k", "l"], at: [4, 3.5] }, { rooms: ["k", "l"], at: [4, 4.5] }]);
  assert.deepEqual(planProblems(brief(p), d.state.plan), []);
});

test("an existing Open kitchen reads as before; a piece of its open side made a wall makes it a Kitchen open beside it (P0's lift)", () => {
  const p = mk(
    ["oooolll", "oooolll", "oooolll", "hhhhhhh"],
    [{ room: "h", from: "entrance", at: [0, 0.5] }, { room: "o", from: "h", at: [0.5, 1] }, { room: "o", from: "h", at: [1.5, 1] }, { room: "l", from: "h", at: [5.5, 1] }],
    { o: "Open kitchen", l: "Living room", h: "Corridor" },
  );
  const ctx = ctxOf(p);
  const side = aptSegments(p).find((s) => s.kind === "open")!;
  assert.deepEqual(side && side.id, "v4:1-4", "its side to the living room open by its type");
  assert.equal(apply(st(p), { op: "sides", wall: refOf(side), state: "open" }, ctx).refused, "this piece of the wall is open already");
  const w = apply(st(p), { op: "sides", wall: { ...refOf(side), from: 1, to: 2 }, state: "wall" }, ctx);
  assert.ok(w.changed, w.refused ?? "");
  assert.equal(w.state.plan.legend.o, "Kitchen");
  assert.deepEqual(w.state.plan.open, [{ rooms: ["l", "o"], at: [4, 2.5] }, { rooms: ["l", "o"], at: [4, 3.5] }]);
  assert.deepEqual(w.notes, ["the open kitchen's side to the living room is now a wall here and open beside it: a kitchen with an opening"]);
  assert.deepEqual(invariantProblems(brief(p).rows, w.state.plan, [], p), []);
  // the whole side a wall: a closed Kitchen, today's form (no list)
  const all = apply(st(p), { op: "sides", wall: refOf(side), state: "wall" }, ctx);
  assert.equal(all.state.plan.legend.o, "Kitchen");
  assert.ok(!("open" in all.state.plan));
  assert.deepEqual(all.notes, ["the open kitchen's side to the living room is now a wall: a closed kitchen"]);
  // a door on the open side: it stays an Open kitchen (a side holding a door is a door, as in the lift)
  const d = apply(st(p), { op: "door_span", wall: { ...refOf(side), from: 2, to: 3 } }, ctx);
  assert.ok(d.changed, d.refused ?? "");
  assert.equal(d.state.plan.legend.o, "Open kitchen");
  assert.ok(!("open" in d.state.plan));
  assert.deepEqual(planProblems(brief(p), d.state.plan), []);
});

test("the types a room's list offers: without the Open kitchen once the studio saves room lines, except as a room's own type", () => {
  const types = ["Living room", "Kitchen", "Open kitchen", "Bathroom"];
  assert.deepEqual(typesToOffer(types, "Kitchen", true), ["Living room", "Kitchen", "Bathroom"]);
  assert.deepEqual(typesToOffer(types, "Open kitchen", true), types);
  assert.deepEqual(typesToOffer(types, "Kitchen", false), types, "before P3 the Open kitchen is the way to an open kitchen the studio saves");
  // a step of each kind in words
  const p = KL();
  const s: Step = { op: "sides", wall: KW, state: "open" };
  assert.equal(stepWords(st(p), s, apply(st(p), s, ctxOf(p)), ctxOf(p)), "the wall between the kitchen and the living room opened (2.5 m)");
});
