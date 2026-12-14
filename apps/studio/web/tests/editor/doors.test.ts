// Doors and the entrance in the editor (src/studio/editor/doors.ts, move.ts; EDITOR.md 2.1, 2.6): a door on a moved
// wall moves with it, a door on a connected wall slides along its line or, with no room left (a WC of 2 cells), is
// dropped and named; a 1-side door keeps its width; the entrance pushed out of one room moves along the entrance wall
// into one room; doors are added (2 sides, refused on a short wall; since N4 an open kitchen's walls take them too),
// moved to the nearest place where they fit with `from` by the door tree, and removed (never the entrance).
// The door's direction (AP30, H080; AP60, H150): automatic unless set by hand: into its room, hinged at the end of the
// opening with the shorter stretch of its room's wall (`studio/doorRule.ts`; a straight room, both ties, an L-shaped room's
// re-entrant corner, a door at a corner, an open piece, a free-standing wall, the next door, the entrance), derived so
// that it follows a wall move and a door drag; the hinge and the opening side set by hand by a step each, both written
// on every entry of a door (on every entry of the entrance); the swing of all four combinations (the furniture flags
// read it); a hand-set direction kept while the door stays and dropped when it slides, moves with its wall, is dragged
// or resized, and when the entrance moves along its wall; the chip's way back to automatic; old plans' details read;
// the editor's rule equal to the canvas's on the drawing.
// Since N4 (EDITOR2.md 3.6, 4.5; AP41): a door on a marked stretch with the stretch's width, any width, the doors on it
// giving way with their direction kept (`door_span`); two doors in one room; a door's ends dragged within their range
// (`doorEndRange`); D at a point on a room line; `from` through openings; the Open kitchen no longer refused a door.
import { test } from "node:test";
import assert from "node:assert/strict";
import { entranceSidesNear } from "../../src/studio/editor/cells";
import { addDoor, autoDetails, doorAt, doorDirection, doorEndRange, doorOnWall, doorSpan, doorSpots, entranceDetails, entranceNear, fromOf, groupAt, handOf, isHandSet, moveDoor, reachDepth, removeDoor, setDoorAuto, setDoorDetail, settleDoors, spanOf, swingsOf } from "../../src/studio/editor/doors";
import { doorGroups } from "../../src/studio/editor/cells";
import { doorPieces, read } from "../../src/studio/plan2";
import type { Plan2 } from "../../src/studio/plan2";
import { invariantProblems } from "../../src/studio/editor/walls";
import { inSwing } from "../../src/studio/editor/furniture";
import type { Box } from "../../src/studio/editor/furniture";
import { apply, stepWords } from "../../src/studio/editor/ops";
import { moveWall } from "../../src/studio/editor/move";
import { planProblems } from "../../src/studio/editor/plan";
import { aptSegments } from "../../src/studio/editor/segments";
import { brief, ctxOf, doorsBetween, mk, st } from "./helpers";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { EditBrief, EditPlan, XYg } from "../../src/studio/editor/cells";
import type { XY } from "../../src/studio/editor/grid";
import { editDrawing } from "../../src/studio/editDraw";
import { planDoors } from "../../src/studio/canvasDraw";

// a bedroom b, a WC w of 2 cells and a bathroom t of 4 above a corridor h; doors from the corridor into all three
const HALL = () =>
  mk(
    ["bbwwtttt", "hhhhhhhh", "hhhhhhhh"],
    [
      { room: "b", from: "h", at: [0.5, 2] }, { room: "b", from: "h", at: [1.5, 2] },
      { room: "w", from: "h", at: [2.5, 2] }, { room: "w", from: "h", at: [3.5, 2] },
      { room: "t", from: "h", at: [4.5, 2] }, { room: "t", from: "h", at: [5.5, 2] },
    ],
  );
const seg = (p: ReturnType<typeof mk>, low: string, high: string) => aptSegments(p).find((s) => s.low === low && s.high === high)!;

test("a door on a connected wall slides along its line to the nearest place inside its two rooms", () => {
  const p = HALL();
  const r = moveWall(st(p), seg(p, "w", "t"), 1, ctxOf(p));
  assert.ok(r.changed);
  assert.equal(p.grid[0], "bbwwtttt");
  assert.equal(r.state.plan.grid[0], "bbwwwttt");
  assert.deepEqual(doorsBetween(r.state.plan, "t", "h").map((d) => d.at), [[5.5, 2], [6.5, 2]], "slid one side up the line");
  assert.deepEqual(doorsBetween(r.state.plan, "w", "h").map((d) => d.at), [[2.5, 2], [3.5, 2]], "the WC's door still holds");
  assert.deepEqual(r.notes, []);
  assert.deepEqual(r.dropped, []);
  assert.deepEqual(planProblems(brief(p), r.state.plan), []);
});

test("a door with no room left on its wall (a WC of 2 cells made 1 wide) is dropped and named", () => {
  const p = HALL();
  const r = moveWall(st(p), seg(p, "b", "w"), 1, ctxOf(p));
  assert.ok(r.changed);
  assert.equal(r.state.plan.grid[0], "bbbwtttt");
  assert.deepEqual(doorsBetween(r.state.plan, "w", "h"), []);
  assert.deepEqual(r.notes, ["the door between the corridor and the wc dropped: no room left for it"]);
  assert.deepEqual(r.dropped, [{ room: "w", from: "h", sides: [[2.5, 2], [3.5, 2]] }]);
  assert.equal(doorsBetween(r.state.plan, "b", "h").length, 2, "the bedroom's door is not touched");
});

test("a door on the moved wall moves with it; a 1-side door keeps 1 side when it slides", () => {
  const p = mk(["bbbbbb", "bbbbbb", "hhhhhh"], [{ room: "b", from: "h", at: [2.5, 1] }, { room: "b", from: "h", at: [3.5, 1] }]);
  const r = moveWall(st(p), seg(p, "h", "b"), 1, ctxOf(p));
  assert.deepEqual(r.state.plan.doors.map((d) => d.at), [[2.5, 2], [3.5, 2]]);
  const q = mk(["bbwwtttt", "hhhhhhhh"], [{ room: "t", from: "h", at: [4.5, 1] }]);
  const s = moveWall(st(q), seg(q, "w", "t"), 1, ctxOf(q));
  assert.deepEqual(s.state.plan.doors, [{ room: "t", from: "h", at: [5.5, 1] }]);
  const g = settleDoors(s.state.plan, q, brief(q));
  assert.deepEqual(g.slid, [], "settled once, it stays");
});

test("the entrance pushed out of one room moves along the entrance wall into one room, with its width", () => {
  const p = mk(["hhhhll", "hhhhll", "bbbbbb"], [{ room: "h", from: "entrance", at: [2.5, 3] }, { room: "h", from: "entrance", at: [3.5, 3] }], { h: "Corridor", l: "Living room", b: "Bedroom" });
  const opts = { entrance_wall: [{ side: "N" as const, line: 3, from: 0, to: 6 }] };
  const r = moveWall(st(p), seg(p, "h", "l"), -1, ctxOf(p, opts));
  assert.ok(r.changed);
  assert.equal(r.state.plan.grid[0], "hhhlll");
  assert.deepEqual(r.state.plan.doors.filter((d) => d.from === "entrance"), [{ room: "h", from: "entrance", at: [1.5, 3] }, { room: "h", from: "entrance", at: [2.5, 3] }]);
  assert.deepEqual(r.notes, ["the entrance moved along the entrance wall into the corridor"]);
  // into one other room entirely: the entrance follows that room, no note
  const t = moveWall(st(p), seg(p, "h", "l"), -2, ctxOf(p, opts));
  assert.deepEqual(t.state.plan.doors.map((d) => [d.room, ...d.at]), [["l", 2.5, 3], ["l", 3.5, 3]]);
  assert.deepEqual(t.notes, []);
  // a brief that fixes the entrance keeps it where it is; the check reports it
  const f = moveWall(st(p), seg(p, "h", "l"), -1, ctxOf(p, { ...opts, entrance: [[2.5, 3], [3.5, 3]] }));
  assert.deepEqual(f.state.plan.doors.map((d) => [d.room, ...d.at]), [["h", 2.5, 3], ["l", 3.5, 3]]);
  assert.match(f.notes[0], /opens into two rooms/);
});

test("entranceNear of 2 sides is the place of entranceSidesNear", () => {
  const p = mk(["hhhhll", "hhhhll", "bbbbbb"]);
  const b = brief(p, { entrance_wall: [{ side: "N", line: 3, from: 0, to: 6 }] });
  for (const at of [[0, 3], [2.4, 3], [3, 3], [5.9, 3]] as [number, number][]) {
    const a = entranceNear(p, b, at, 2);
    const e = entranceSidesNear(p, b, at);
    assert.deepEqual(a && { sides: a.sides, room: a.room }, e && { sides: e.sides, room: e.room });
  }
});

test("a door added: 2 sides centred at the point, from by the door tree; refused on a short wall; an open kitchen's wall takes one (N4, AP41)", () => {
  const p = mk(["bbbtt", "hhhhh"], [{ room: "h", from: "entrance", at: [0, 0.5] }]);
  const r = addDoor(p, [1.3, 1.05]);
  assert.ok(r.changed);
  assert.deepEqual(r.plan.doors.slice(1), [{ room: "b", from: "h", at: [0.5, 1] }, { room: "b", from: "h", at: [1.5, 1] }], "the corridor is nearer the entrance");
  assert.equal(addDoor(r.plan, [1.2, 1.02]).refused, "there is a door here already");
  assert.equal(addDoor(p, [3, 1.6]).changed, false, "a vertical wall of 1 side between b and t is too short");
  assert.match(addDoor(p, [3, 1.6]).refused!, /too short/);
  assert.equal(addDoor(p, [2.5, 2]).refused, "a door goes on a wall between two rooms", "the outline");
  // before N4: "an open kitchen zone gets no door"; by AP41 the app refuses no door at an open kitchen
  const o = mk(["oooll", "oooll", "hhhhh"], [{ room: "h", from: "entrance", at: [0, 0.5] }], { o: "Open kitchen", l: "Living room", h: "Corridor" });
  const od = addDoor(o, [1.3, 1.02]);
  assert.equal(od.refused, null);
  assert.deepEqual(od.plan.doors.slice(1), [{ room: "o", from: "h", at: [0.5, 1] }, { room: "o", from: "h", at: [1.5, 1] }]);
  assert.deepEqual(planProblems(brief(o), od.plan), []);
  // a door dragged lands on the open kitchen's walls too, but never on its side open to the living room
  const spots = doorSpots(o, 1).map((x) => x.sides[0]);
  assert.ok(spots.some((x) => x[0] === 0.5 && x[1] === 1), "the wall to the corridor");
  assert.ok(!spots.some((x) => x[0] === 3), "not the open side to the living room");
});

test("a door moved snaps to the nearest wall between two rooms where its width fits; removed; never the entrance", () => {
  const p = HALL();
  const m = moveDoor(p, [2.5, 2], [6.4, 1.9]);
  assert.ok(m.changed);
  assert.deepEqual(doorsBetween(m.plan, "w", "h"), []);
  assert.deepEqual(doorsBetween(m.plan, "t", "h").map((d) => d.at).sort(), [[4.5, 2], [5.5, 2], [6.5, 2], [7.5, 2]], "a second door between the bathroom and the corridor, next to the first");
  const moved = m.plan.doors.filter((d) => d.at[0] >= 6.5);
  assert.deepEqual(moved.map((d) => [d.room, d.from]), [["t", "h"], ["t", "h"]]);
  const v = moveDoor(p, [2.5, 2], [4, 2.5]);
  assert.deepEqual(v.refused, null);
  assert.deepEqual(v.plan.doors.filter((d) => d.at[0] === 4), [], "a 2-side door does not fit the 1-side wall between the WC and the bathroom");
  const one = mk(["bbwwtttt", "hhhhhhhh"], [{ room: "w", from: "h", at: [2.5, 1] }]);
  const v1 = moveDoor(one, [2.5, 1], [4.1, 2.4]);
  assert.deepEqual(v1.plan.doors, [{ room: "t", from: "w", at: [4, 1.5] }], "a 1-side door fits there; no door tree: from the side it came from");
  const rm = removeDoor(p, [3.5, 2]);
  assert.equal(rm.note, "the door between the corridor and the wc removed");
  assert.equal(rm.plan.doors.length, 4);
  const e = mk(["hh"], [{ room: "h", from: "entrance", at: [0.5, 1] }]);
  assert.match(removeDoor(e, [0.5, 1]).refused!, /the entrance stays/);
  assert.equal(doorAt(p, [3.2, 2.1], 0.2)!.room, "w");
  assert.equal(doorAt(p, [3.2, 2.5], 0.2), null);
});

// ------------------------------------------------------------------------------ the door's direction (AP30, H080) --

const G = 0.625;
// a bedroom of 2 rows above a corridor of 2 rows, a door of 2 sides between them at the left (line y = 2, x 0 to 2)
const TWO = () => mk(["bbbbbb", "bbbbbb", "hhhhhh", "hhhhhh"], [{ room: "b", from: "h", at: [0.5, 2] }, { room: "b", from: "h", at: [1.5, 2] }]);
const det = (d: unknown) => [(d as { hinge?: string }).hinge, (d as { opens?: string }).opens];

test("the hinge and the opening side set by hand (AP30, AP60): both written on every entry; the chip's way back to automatic", () => {
  const p = HALL();
  // automatic: the bedroom's door is as wide as its wall (both stretches 0): a tie, the low end, into the bedroom
  assert.deepEqual(doorDirection(p, groupAt(p, [0.5, 2])!), { hinge: "low", opens: "room", hand: false });
  const h = setDoorDetail(p, [1.5, 2], "hinge", "high");
  assert.ok(h.changed && h.refused === null);
  assert.deepEqual(doorsBetween(h.plan, "b", "h").map(det), [["high", "room"], ["high", "room"]], "both details written: set by hand");
  assert.deepEqual(h.plan.doors.filter((d) => d.room !== "b"), p.doors.filter((d) => d.room !== "b"), "the other doors untouched");
  assert.deepEqual(h.plan.doors.map((d) => [d.room, d.from, d.at]), p.doors.map((d) => [d.room, d.from, d.at]), "room, from and at never change");
  assert.deepEqual(planProblems(brief(p), h.plan), []);
  assert.equal(setDoorDetail(h.plan, [0.5, 2], "hinge", "high").changed, false, "set already: no step");
  const o = setDoorDetail(h.plan, [0.5, 2], "opens", "from");
  assert.deepEqual(doorDirection(o.plan, groupAt(o.plan, [0.5, 2])!), { hinge: "high", opens: "from", hand: true });
  // the automatic direction set by hand: drawn the same, but stored, so it no longer follows the room
  const same = setDoorDetail(p, [0.5, 2], "hinge", "low");
  assert.ok(same.changed);
  assert.deepEqual(doorsBetween(same.plan, "b", "h").map(det), [["low", "room"], ["low", "room"]]);
  assert.ok(isHandSet(same.plan, groupAt(same.plan, [0.5, 2])!) && !isHandSet(p, groupAt(p, [0.5, 2])!));
  // the chip's way back: the details dropped, the plan as before
  const back = setDoorAuto(o.plan, [0.5, 2]);
  assert.ok(back.changed);
  assert.deepEqual(back.plan, p, "automatic again: neither detail written");
  assert.equal(setDoorAuto(p, [0.5, 2]).changed, false, "automatic already: no step");
  assert.match(setDoorAuto(p, [3, 1.5]).refused!, /no door here/);
  assert.match(setDoorDetail(p, [3, 1.5], "hinge", "high").refused!, /no door here/);
  assert.match(setDoorDetail(p, [0.5, 2], "hinge", "left").refused!, /low or high/);
});

test("the entrance's details are set on every entry of the entrance, also where it opens onto two rooms", () => {
  const p = mk(["hhll", "hhll"], [{ room: "h", from: "entrance", at: [1.5, 2] }, { room: "h", from: "entrance", at: [2.5, 2] }, { room: "l", from: "h", at: [2, 0.5] }]);
  // automatic: the entrance (x 1 to 3) runs past the hall's wall (x 0 to 2) into the living room's: not on one wall of
  // its room, the rule's fallback, the low end, into the apartment
  assert.deepEqual(entranceDetails(p), { hinge: "low", opens: "room" });
  const r = setDoorDetail(p, [2.5, 2], "opens", "from");
  assert.ok(r.changed);
  assert.deepEqual(r.plan.doors.map(det), [["low", "from"], ["low", "from"], [undefined, undefined]], "both pieces of the entrance, not the door");
  assert.deepEqual(entranceDetails(r.plan), { hinge: "low", opens: "from" });
  assert.deepEqual(planProblems(brief(p), r.plan), []);
  assert.deepEqual(setDoorAuto(r.plan, [1.5, 2]).plan, p, "back to automatic on every piece");
});

test("the swing in all four combinations, as drawn: 0.90 m centred on the 2 cells, the hinge at the low or high end, the leaf into the room or into from", () => {
  const p = TWO();
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  // small boxes (plan metres) by the free edge of each of the four drawn quarter circles (H084: the door 0.90 m wide,
  // centred on its opening of 1.25 m, so hinged 0.175 m from either end)
  const box = (x: number, y: number): Box => [x - 0.05, y - 0.05, x + 0.05, y + 0.05];
  const P = { lowRoom: box(0.25, 2.05), highRoom: box(1.0, 2.05), lowFrom: box(0.25, 0.45), highFrom: box(1.0, 0.45) };
  const cases: ["low" | "high", "room" | "from", [number, number], [number, number], [number, number], keyof typeof P][] = [
    ["low", "room", [G - 0.45, 2 * G], [1, 0], [0, 1], "lowRoom"],
    ["high", "room", [G + 0.45, 2 * G], [-1, 0], [0, 1], "highRoom"],
    ["low", "from", [G - 0.45, 2 * G], [1, 0], [0, -1], "lowFrom"],
    ["high", "from", [G + 0.45, 2 * G], [-1, 0], [0, -1], "highFrom"],
  ];
  for (const [hinge, opens, c, dir, n, inside] of cases) {
    const q = setDoorDetail(setDoorDetail(p, [0.5, 2], "hinge", hinge).plan, [0.5, 2], "opens", opens).plan;
    const [s] = swingsOf(q, G);
    assert.ok(near(s.c[0], c[0]) && near(s.c[1], c[1]), `${hinge} ${opens}: the hinge ${s.c}`);
    assert.deepEqual([s.dir, s.n], [dir, n], `${hinge} ${opens}`);
    assert.ok(near(s.r, 0.9), `${hinge} ${opens}: the radius is the drawn width, ${s.r}`);
    for (const [k, b] of Object.entries(P)) assert.equal(inSwing(b, s), k === inside, `${hinge} ${opens}: ${k}`);
    // by the free edge of the plan's full opening (1.25 m), outside the drawn swing: no longer flagged
    const full = (opens === "room" ? box(hinge === "low" ? 0.15 : 1.1, 2.3) : box(hinge === "low" ? 0.15 : 1.1, 0.2));
    assert.equal(inSwing(full, s), false, `${hinge} ${opens}: the plan's opening is not the drawn swing`);
  }
  // a vertical door: the hinge at the upper end, the leaf into from (left of the line)
  const v = mk(["hhbb", "hhbb", "hhbb"], [{ room: "b", from: "h", at: [2, 0.5] }, { room: "b", from: "h", at: [2, 1.5] }]);
  const vq = setDoorDetail(setDoorDetail(v, [2, 0.5], "hinge", "high").plan, [2, 0.5], "opens", "from").plan;
  const [sv] = swingsOf(v, G);
  const [svq] = swingsOf(vq, G);
  assert.ok(near(sv.c[0], 2 * G) && near(sv.c[1], G - 0.45) && near(svq.c[0], 2 * G) && near(svq.c[1], G + 0.45));
  assert.deepEqual([sv.dir, sv.n, svq.dir, svq.n], [[0, 1], [1, 0], [0, -1], [-1, 0]]);
});

test("the entrance swings as drawn: its pieces on one line joined, 1.00 m centred on them", () => {
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  // an entrance of 3 sides on the top edge (y = 0), the first two into the hall, the third into the kitchen
  const p = mk(["hhkk", "hhkk"], [{ room: "h", from: "entrance", at: [0.5, 0] }, { room: "h", from: "entrance", at: [1.5, 0] }, { room: "k", from: "entrance", at: [2.5, 0] }]);
  const sw = swingsOf(p, G);
  assert.equal(sw.length, 1, "one door");
  assert.ok(near(sw[0].r, 1.0) && near(sw[0].c[0], 1.5 * G - 0.5) && near(sw[0].c[1], 0), `${sw[0].c} ${sw[0].r}`);
  assert.equal(sw[0].door.from, "entrance");
  // an entrance of 1 side: drawn at its own width
  const one = mk(["hh", "hh"], [{ room: "h", from: "entrance", at: [0.5, 0] }]);
  assert.ok(near(swingsOf(one, G)[0].r, G));
});

test("a hand-set direction is dropped by a door that slides along its line or moves with its wall, kept by a door the step leaves in place (AP60)", () => {
  const p0 = HALL();
  const p1 = setDoorDetail(setDoorDetail(p0, [4.5, 2], "hinge", "high").plan, [4.5, 2], "opens", "from").plan;
  const p = setDoorDetail(p1, [2.5, 2], "opens", "from").plan;
  const r = apply(st(p), { op: "move", wall: seg(p, "w", "t"), k: 1 }, ctxOf(p));
  assert.ok(r.changed);
  const t = doorsBetween(r.state.plan, "t", "h");
  assert.deepEqual(t.map((d) => d.at), [[5.5, 2], [6.5, 2]], "slid one side up the line");
  assert.deepEqual(t.map(det), [[undefined, undefined], [undefined, undefined]], "slid: automatic again");
  assert.deepEqual(doorsBetween(r.state.plan, "w", "h").map((d) => [d.at, ...det(d)]), [[[2.5, 2], "low", "from"], [[3.5, 2], "low", "from"]], "the WC's door stayed: its hand-set direction kept");
  const q = setDoorDetail(TWO(), [0.5, 2], "hinge", "high").plan;
  const m = apply(st(q), { op: "move", wall: seg(q, "h", "b"), k: 1 }, ctxOf(q));
  assert.deepEqual(m.state.plan.doors.map((d) => [d.at, ...det(d)]), [[[0.5, 3], undefined, undefined], [[1.5, 3], undefined, undefined]], "moved with its wall: automatic again");
  // undone and redone the same: the step is a pure function of the plan
  assert.deepEqual(apply(st(q), { op: "move", wall: seg(q, "h", "b"), k: 1 }, ctxOf(q)).state.plan, m.state.plan);
});

test("the automatic direction follows the room: a wall of the room moved, the door staying, its hinge goes to the new near end (AP60)", () => {
  // a bedroom b from x 1 to 8 over a corridor; a door from x 4 to 6: 3 to the room's corner at x 1, 2 to the corner at
  // x 8: hinged high. The wall between a and b moved 2 to the right: b from x 3, 1 to its corner: hinged low
  const p = mk(["abbbbbbb", "hhhhhhhh"], [{ room: "b", from: "h", at: [4.5, 1] }, { room: "b", from: "h", at: [5.5, 1] }, { room: "a", from: "h", at: [0.5, 1] }]);
  const g = () => (q: typeof p) => groupAt(q, [4.5, 1])!;
  const a0 = autoDetails(p, g()(p));
  assert.deepEqual([a0.hinge, a0.rule.low, a0.rule.high], ["high", { len: 3, stop: "wall" }, { len: 2, stop: "wall" }]);
  const r = apply(st(p), { op: "move", wall: seg(p, "a", "b"), k: 2 }, ctxOf(p));
  assert.ok(r.changed, r.refused ?? "");
  assert.equal(r.state.plan.grid[0], "aaabbbbb");
  assert.deepEqual(doorsBetween(r.state.plan, "b", "h").map((d) => d.at), [[4.5, 1], [5.5, 1]], "the door stayed");
  const a1 = autoDetails(r.state.plan, g()(r.state.plan));
  assert.deepEqual([a1.hinge, a1.rule.low, a1.rule.high], ["low", { len: 1, stop: "wall" }, { len: 2, stop: "wall" }]);
  // and so drawn: the swing's hinge at the low end of the drawn door now (0.90 m centred on 1.25 m: 0.175 m in)
  const sw = (q: typeof p) => swingsOf(q, G).find((x) => x.door.room === "b")!;
  assert.ok(Math.abs(sw(p).c[0] - (6 * G - 0.175)) < 1e-9 && Math.abs(sw(r.state.plan).c[0] - (4 * G + 0.175)) < 1e-9, `${sw(p).c} ${sw(r.state.plan).c}`);
  // a hand-set direction stays as set through the same move (the door did not move)
  const h = setDoorDetail(p, [4.5, 1], "hinge", "high").plan;
  const rh = apply(st(h), { op: "move", wall: seg(h, "a", "b"), k: 2 }, ctxOf(h));
  assert.deepEqual(doorDirection(rh.state.plan, groupAt(rh.state.plan, [4.5, 1])!), { hinge: "high", opens: "room", hand: true });
});

test("a door dragged or resized is automatic again (AP60); dragged, its direction derived at the new place", () => {
  const p = setDoorDetail(setDoorDetail(TWO(), [0.5, 2], "hinge", "high").plan, [0.5, 2], "opens", "from").plan;
  const m = moveDoor(p, [0.5, 2], [4.1, 2.1]);
  assert.ok(m.changed);
  assert.deepEqual(m.plan.doors, [{ room: "b", from: "h", at: [3.5, 2] }, { room: "b", from: "h", at: [4.5, 2] }], "between the same two rooms: automatic");
  // at x 3 to 5 of 6: 3 to the low corner, 1 to the high one: hinged high
  assert.equal(doorDirection(m.plan, groupAt(m.plan, [3.5, 2])!).hinge, "high");
  const o = moveDoor(setDoorDetail(HALL(), [0.5, 2], "opens", "from").plan, [0.5, 2], [6.4, 1.9]);
  assert.deepEqual(o.plan.doors.filter((d) => d.at[0] >= 6.5), [{ room: "t", from: "h", at: [6.5, 2] }, { room: "t", from: "h", at: [7.5, 2] }], "between the bathroom and the corridor: automatic");
  const a = apply(st(p), { op: "door_move", door: [0.5, 2], to: [4.1, 2.1] }, ctxOf(p));
  assert.deepEqual(a.state.plan, m.plan, "the step as the function");
});

test("the entrance moved along its wall, pushed by a wall or dragged, is automatic again (AP60)", () => {
  const p0 = mk(["hhhhll", "hhhhll", "bbbbbb"], [{ room: "h", from: "entrance", at: [2.5, 3] }, { room: "h", from: "entrance", at: [3.5, 3] }], { h: "Corridor", l: "Living room", b: "Bedroom" });
  const opts = { entrance_wall: [{ side: "N" as const, line: 3, from: 0, to: 6 }] };
  const p = setDoorDetail(setDoorDetail(p0, [2.5, 3], "hinge", "high").plan, [2.5, 3], "opens", "from").plan;
  const r = apply(st(p), { op: "move", wall: seg(p, "h", "l"), k: -1 }, ctxOf(p, opts));
  assert.deepEqual(r.state.plan.doors, [{ room: "h", from: "entrance", at: [1.5, 3] }, { room: "h", from: "entrance", at: [2.5, 3] }]);
  const e = apply(st(p), { op: "entrance", at: [0.6, 3] }, ctxOf(p, opts));
  assert.ok(e.changed);
  assert.ok(e.state.plan.doors.every((d) => det(d)[0] === undefined && det(d)[1] === undefined));
  // automatic at x 0 to 2 of the hall's top edge: at its corner, hinged low, into the apartment
  assert.deepEqual(entranceDetails(e.state.plan), { hinge: "low", opens: "room" });
  // set by hand where it stands: kept by a step that leaves it there
  const s = apply(e.state, { op: "door_hinge", door: [0.5, 3], hinge: "high" }, ctxOf(p, opts));
  const k = apply(s.state, { op: "door_add", at: [3, 1.2] }, ctxOf(p, opts));
  assert.deepEqual(entranceDetails(k.state.plan), { hinge: "high", opens: "room" });
});

test("the two steps in words, and each a step of the editor", () => {
  const p = HALL();
  const ctx = ctxOf(p);
  const h = apply(st(p), { op: "door_hinge", door: [0.5, 2], hinge: "high" }, ctx);
  assert.ok(h.changed);
  assert.equal(stepWords(st(p), { op: "door_hinge", door: [0.5, 2], hinge: "high" }, h, ctx), "the door between the corridor and the bedroom hinged at its other end");
  const o = apply(h.state, { op: "door_opens", door: [0.5, 2], opens: "from" }, ctx);
  assert.equal(stepWords(h.state, { op: "door_opens", door: [0.5, 2], opens: "from" }, o, ctx), "the door between the corridor and the bedroom opens into the corridor");
  assert.equal(apply(o.state, { op: "door_opens", door: [0.5, 2], opens: "from" }, ctx).changed, false, "a click that changes nothing is no step");
  const e = mk(["hh"], [{ room: "h", from: "entrance", at: [0.5, 1] }, { room: "h", from: "entrance", at: [1.5, 1] }]);
  const eo = apply(st(e), { op: "door_opens", door: [1.5, 1], opens: "from" }, ctxOf(e));
  assert.equal(stepWords(st(e), { op: "door_opens", door: [1.5, 1], opens: "from" }, eo, ctxOf(e)), "the entrance opens out of the apartment");
  // the chip's way back (AP60): a step of its own, in words
  const a = apply(o.state, { op: "door_auto", door: [0.5, 2] }, ctx);
  assert.ok(a.changed);
  assert.deepEqual(a.state.plan, p);
  assert.equal(stepWords(o.state, { op: "door_auto", door: [0.5, 2] }, a, ctx), "the door between the corridor and the bedroom back to its automatic direction");
  assert.equal(apply(a.state, { op: "door_auto", door: [0.5, 2] }, ctx).changed, false);
  const ea = apply(eo.state, { op: "door_auto", door: [0.5, 1] }, ctxOf(e));
  assert.equal(stepWords(eo.state, { op: "door_auto", door: [0.5, 1] }, ea, ctxOf(e)), "the entrance back to its automatic direction");
});

test("a wall that carries doors turns the door nearest the point clicked (the architect's addition to AP30); one without, none", () => {
  // the corridor's wall to the bedroom, the WC and the bathroom: one segment per pair of rooms
  const p = HALL();
  const segs = aptSegments(p);
  const bh = segs.find((s) => s.low === "h" && s.high === "b")!;
  assert.equal(doorOnWall(p, bh, [1.2, 2])!.room, "b");
  // two doors on one wall: the nearer to the point, within a door or beside it
  const two = mk(["bbbbbbbb", "hhhhhhhh"], [{ room: "b", from: "h", at: [0.5, 1] }, { room: "b", from: "h", at: [1.5, 1] }, { room: "b", from: "h", at: [5.5, 1] }, { room: "b", from: "h", at: [6.5, 1] }]);
  const w = aptSegments(two).find((s) => s.low === "h" && s.high === "b")!;
  assert.deepEqual([w.from, w.to], [0, 8], "one segment carries both doors");
  assert.deepEqual(doorOnWall(two, w, [1, 1])!.sides, [[0.5, 1], [1.5, 1]]);
  assert.deepEqual(doorOnWall(two, w, [3.9, 1])!.sides, [[5.5, 1], [6.5, 1]], "3.9 lies 1.9 from the first door and 1.1 from the second");
  assert.deepEqual(doorOnWall(two, w, [3.5, 1])!.sides, [[0.5, 1], [1.5, 1]], "a tie: the lower one");
  assert.deepEqual(doorOnWall(two, w, [2.4, 1])!.sides, [[0.5, 1], [1.5, 1]]);
  // the two arrows' steps on the wall's door: the same steps as on the door itself
  const ctx = ctxOf(two);
  const g = doorOnWall(two, w, [6, 1])!;
  // the second door (x 5 to 7 of 8) is hinged high by the rule (1 to the corner, 3 to the first door): F hinges it low
  assert.equal(doorDirection(two, g).hinge, "high");
  const r = apply(st(two), { op: "door_hinge", door: g.sides[0], hinge: "low" }, ctx);
  assert.deepEqual(r.state.plan.doors.map(det), [[undefined, undefined], [undefined, undefined], ["low", "room"], ["low", "room"]]);
  // a wall without a door: none
  const plain = mk(["bbbb", "hhhh"]);
  assert.equal(doorOnWall(plain, aptSegments(plain).find((s) => s.low === "h")!, [2, 1]), null);
});

// ------------------------------------------------------------------- doors on a stretch, of any width (N4, AP41) --

const span = (axis: "v" | "h", line: number, from: number, to: number) => ({ axis, line, from, to });

test("D on a stretch: a door whose width is the stretch, any width; the doors on it give way, the door keeping its rooms, its direction automatic again (AP60)", () => {
  const p = HALL();
  const ctx = ctxOf(p);
  // the bathroom's door hinged at its other end, then the stretch of 4 sides over it: one door of 2.5 m, the same door
  // between the same rooms, resized: automatic again
  const hinged = setDoorDetail(p, [4.5, 2], "hinge", "high").plan;
  const w = apply(st(hinged), { op: "door_span", wall: span("h", 2, 4, 8) }, ctx);
  assert.ok(w.changed, w.refused ?? "");
  assert.deepEqual(doorsBetween(w.state.plan, "t", "h").map((d) => [d.room, d.from, ...d.at, (d as { hinge?: string }).hinge]), [["t", "h", 4.5, 2, undefined], ["t", "h", 5.5, 2, undefined], ["t", "h", 6.5, 2, undefined], ["t", "h", 7.5, 2, undefined]]);
  assert.equal(stepWords(st(hinged), { op: "door_span", wall: span("h", 2, 4, 8) }, w, ctx), "the door between the corridor and the bathroom made 2.5 m wide");
  assert.deepEqual(planProblems(brief(p), w.state.plan), []);
  // narrowed to one side, the same door again
  const n = apply(w.state, { op: "door_span", wall: span("h", 2, 4, 5) }, ctx);
  assert.deepEqual(doorsBetween(n.state.plan, "t", "h").map((d) => d.at), [[4.5, 2]]);
  // a new door of 1 side on the wall between the WC and the bathroom: from the WC (the lower side on a tie of depth)
  const v = apply(st(p), { op: "door_span", wall: span("v", 4, 2, 3) }, ctx);
  assert.deepEqual(doorsBetween(v.state.plan, "w", "t"), [{ room: "t", from: "w", at: [4, 2.5] }]);
  assert.equal(stepWords(st(p), { op: "door_span", wall: span("v", 4, 2, 3) }, v, ctx), "a door of 0.625 m between the wc and the bathroom");
  // the stretch is a door already
  assert.equal(apply(st(p), { op: "door_span", wall: span("h", 2, 4, 6) }, ctx).refused, "this piece is a door already");
});

test("D on a stretch refused: on the outline, past the two rooms' wall, touching a door of the same two rooms, in a free-standing wall", () => {
  const p = HALL();
  const ctx = ctxOf(p);
  assert.equal(apply(st(p), { op: "door_span", wall: span("h", 3, 0, 2) }, ctx).refused, "a door goes on a wall between two rooms");
  assert.match(apply(st(p), { op: "door_span", wall: span("h", 2, 1, 3) }, ctx).refused!, /runs past the wall between the corridor and the bedroom/);
  assert.equal(apply(st(p), { op: "door_span", wall: span("h", 2, 6, 8) }, ctx).refused, "the door would touch the door between the corridor and the bathroom: the two would be one door (drag that door's end to widen it)");
  const free = { ...mk(["llll", "llll"]), walls: [{ room: "l", at: [2, 0.5] }] };
  assert.equal(doorSpan(free, span("v", 2, 0, 1)).refused, "a door goes in a wall between two rooms; this wall stands free");
  assert.equal(addDoor(free, [2, 0.6]).refused, "a door goes in a wall between two rooms; this wall stands free");
});

test("two doors in one room (AP41): a second door between the bathroom and the corridor, apart from the first; P0 reads two doors", () => {
  const p = HALL();
  const ctx = ctxOf(p);
  const r = apply(st(p), { op: "door_span", wall: span("h", 2, 7, 8) }, ctx);
  assert.ok(r.changed);
  const groups = doorGroups(r.state.plan).filter((g) => g.room === "t");
  assert.equal(groups.length, 2);
  assert.equal(doorPieces(read(r.state.plan as unknown as Plan2)).filter((d) => d.room === "t").length, 2);
  // and a third into the WC from the bathroom: the bathroom has three doors, every one a straight run of its two rooms
  const q = apply(r.state, { op: "door_span", wall: span("v", 4, 2, 3) }, ctx);
  assert.equal(doorGroups(q.state.plan).filter((g) => g.room === "t" || g.from === "t").length, 3);
  assert.deepEqual(planProblems(brief(p), q.state.plan), []);
});

test("a door's ends: dragged within their range, never past the two rooms' wall, another door, an open piece or a wall meeting its line", () => {
  // a long bedroom over a corridor: two doors between them, apart
  const p = mk(["bbbbbbbb", "hhhhhhhh"], [{ room: "b", from: "h", at: [0.5, 1] }, { room: "b", from: "h", at: [1.5, 1] }, { room: "b", from: "h", at: [5.5, 1] }, { room: "b", from: "h", at: [6.5, 1] }]);
  const hi = doorEndRange(p, [0.5, 1], "hi")!;
  assert.deepEqual([hi.min, hi.max], [1, 4], "one side at least; one side short of the other door");
  assert.equal(hi.why, "one more side and it touches the next door between the corridor and the bedroom");
  const lo = doorEndRange(p, [0.5, 1], "lo")!;
  assert.deepEqual([lo.min, lo.max], [0, 1]);
  assert.equal(lo.why, "the wall between the corridor and the bedroom ends here");
  const other = doorEndRange(p, [6.5, 1], "lo")!;
  assert.deepEqual([other.min, other.max], [3, 6]);
  // the HALL: the bathroom's door stops at the wall between the WC and the bathroom, and widens to the outline
  const h = HALL();
  assert.deepEqual([doorEndRange(h, [4.5, 2], "lo")!.min, doorEndRange(h, [4.5, 2], "hi")!.max], [4, 8]);
  // an open piece stops it
  const o = { ...p, open: [{ rooms: ["b", "h"], at: [3.5, 1] }] };
  assert.deepEqual([doorEndRange(o, [0.5, 1], "hi")!.max, doorEndRange(o, [0.5, 1], "hi")!.why], [3, "the wall is open here"]);
  // a wall meeting the door's line from one side (a free-standing wall in the bedroom touching it at x = 3)
  const f = { ...p, walls: [{ room: "b", at: [3, 1.5] }] };
  assert.deepEqual([doorEndRange(f, [0.5, 1], "hi")!.max, doorEndRange(f, [0.5, 1], "hi")!.why], [3, "a wall meets the door's line here"]);
  // the entrance has no ends to drag
  assert.equal(doorEndRange(mk(["hh"], [{ room: "h", from: "entrance", at: [0.5, 1] }]), [0.5, 1], "hi"), null);
});

test("D at a point on a room line: those sides become a wall with the door in it (EDITOR2.md 4.5); `from` through openings", () => {
  const p = { ...mk(["kkkllll", "kkkllll", "hhhhhhh"], [{ room: "h", from: "entrance", at: [0, 0.5] }, { room: "k", from: "h", at: [0.5, 1] }, { room: "l", from: "h", at: [4.5, 1] }], { k: "Kitchen", l: "Living room", h: "Corridor" }), open: [{ rooms: ["k", "l"], at: [3, 1.5] }, { rooms: ["k", "l"], at: [3, 2.5] }] };
  assert.deepEqual(planProblems(brief(p), p), []);
  const r = addDoor(p, [3.02, 1.6]);
  assert.equal(r.refused, null);
  assert.ok(!("open" in r.plan), "the room line's sides are the door's now");
  assert.deepEqual(doorsBetween(r.plan, "k", "l").map((d) => d.at), [[3, 1.5], [3, 2.5]]);
  assert.deepEqual(invariantProblems(brief(p).rows, r.plan, [], p), []);
  // the kitchen and the living room are both one door from the corridor; with the door to the living room gone, the
  // living room is reached through the opening from the kitchen (N4: through openings too)
  const q = { ...p, doors: p.doors.filter((d) => d.room !== "l") };
  assert.deepEqual([...reachDepth(q).entries()].sort(), [["h", 0], ["k", 1], ["l", 2]]);
  assert.equal(fromOf(q, "l", "h", "h", 1, null), "h");
});

// --------------------------------------------------------------- the automatic direction (AP60, H150, doorRule.ts) --

/** The automatic hinge of the door with a side at `at`, and its two stretches as [length, stop]. */
const ruleAt = (p: EditPlan, at: XYg) => {
  const a = autoDetails(p, groupAt(p, at)!);
  return [a.hinge, [a.rule.low.len, a.rule.low.stop], [a.rule.high.len, a.rule.high.stop]];
};
const ROW = (x: number) => mk(["bbbbbbbb", "bbbbbbbb", "hhhhhhhh"], [{ room: "b", from: "h", at: [x + 0.5, 1] }, { room: "b", from: "h", at: [x + 1.5, 1] }]);

test("the rule in a straight room: the hinge at the end nearer the room's corner; a tie (centred, or as wide as the wall) at the low end", () => {
  assert.deepEqual(ruleAt(ROW(1), [1.5, 1]), ["low", [1, "wall"], [5, "wall"]]);
  assert.deepEqual(ruleAt(ROW(5), [5.5, 1]), ["high", [5, "wall"], [1, "wall"]]);
  assert.deepEqual(ruleAt(ROW(3), [3.5, 1]), ["low", [3, "wall"], [3, "wall"]], "centred: a tie");
  assert.deepEqual(ruleAt(ROW(0), [0.5, 1]), ["low", [0, "wall"], [6, "wall"]], "at the corner");
  assert.deepEqual(ruleAt(ROW(6), [6.5, 1]), ["high", [6, "wall"], [0, "wall"]], "at the other corner");
  const full = mk(["bb", "hh"], [{ room: "b", from: "h", at: [0.5, 1] }, { room: "b", from: "h", at: [1.5, 1] }]);
  assert.deepEqual(ruleAt(full, [0.5, 1]), ["low", [0, "wall"], [0, "wall"]], "as wide as its wall: a tie");
  // the leaf opens into `room` whichever side of the line it lies (the bedroom below the corridor here), measured there
  const below = mk(["hhhhhhhh", "bbbbbbbb", "bbbbbbbb"], [{ room: "b", from: "h", at: [5.5, 2] }, { room: "b", from: "h", at: [6.5, 2] }]);
  assert.deepEqual(ruleAt(below, [5.5, 2]), ["high", [5, "wall"], [1, "wall"]]);
  const sw = swingsOf(below, G)[0];
  assert.deepEqual([sw.n, sw.dir], [[0, -1], [-1, 0]], "into the bedroom, hinged at the high end");
  // measured in the room the leaf opens into, not in `from`: the corridor's walls do not count
  const wide = mk(["bbbb####", "hhhhhhhh"], [{ room: "b", from: "h", at: [2.5, 1] }, { room: "b", from: "h", at: [3.5, 1] }]);
  assert.deepEqual(ruleAt(wide, [2.5, 1]), ["high", [2, "wall"], [0, "wall"]]);
});

test("the rule in an L-shaped room: a re-entrant corner is no wall to rest against, the hinge goes to the corner with a wall", () => {
  // the bedroom: the top row x 0 to 8 and x 0 to 3 below; the door from the corridor below at x 4 to 6: 1 to the
  // re-entrant corner at x 3 (the room goes on round it), 2 to the room's corner at x 8: hinged high
  const L = mk(["bbbbbbbb", "bbbhhhhh", "bbbhhhhh"], [{ room: "b", from: "h", at: [4.5, 2] }, { room: "b", from: "h", at: [5.5, 2] }]);
  assert.deepEqual(ruleAt(L, [4.5, 2]), ["high", [1, "turn"], [2, "wall"]]);
  // the same door with both ends at re-entrant corners: the shorter, as between two walls
  const T = mk(["bbbbbbbbb", "bbbhhhbbb", "bbbhhhbbb"], [{ room: "b", from: "h", at: [4.5, 2] }]);
  assert.deepEqual(ruleAt(T, [4.5, 2]), ["low", [1, "turn"], [1, "turn"]], "a tie: the low end");
});

test("the rule's other stops: the next door, an open piece (no wall to rest against), a free-standing wall meeting the wall", () => {
  // two doors from the corridor into the bedroom: the second (x 5 to 7) is 3 from the first, 1 from the corner
  const two = mk(["bbbbbbbb", "hhhhhhhh"], [{ room: "b", from: "h", at: [0.5, 1] }, { room: "b", from: "h", at: [1.5, 1] }, { room: "b", from: "h", at: [5.5, 1] }, { room: "b", from: "h", at: [6.5, 1] }]);
  assert.deepEqual(ruleAt(two, [5.5, 1]), ["high", [3, "door"], [1, "wall"]]);
  const near = mk(["bbbbbbbb", "hhhhhhhh"], [{ room: "b", from: "h", at: [0.5, 1] }, { room: "b", from: "h", at: [3.5, 1] }, { room: "b", from: "h", at: [4.5, 1] }]);
  assert.deepEqual(ruleAt(near, [3.5, 1]), ["low", [2, "door"], [3, "wall"]], "the next door ends the stretch like a wall");
  // an open piece (a room line) from x 1 to 3 on the bedroom's wall to the corridor: the door at x 3 to 5 lies right
  // beside it (0) and 3 from the corner: hinged high, the leaf against the wall, not in the opening
  const p = mk(["bbbbbbbb", "hhhhhhhh"], [{ room: "b", from: "h", at: [3.5, 1] }, { room: "b", from: "h", at: [4.5, 1] }]);
  const o = { ...p, open: [{ rooms: ["b", "h"], at: [1.5, 1] }, { rooms: ["b", "h"], at: [2.5, 1] }] } as EditPlan;
  assert.deepEqual(ruleAt(o, [3.5, 1]), ["high", [0, "open"], [3, "wall"]]);
  assert.deepEqual(ruleAt(p, [3.5, 1]), ["low", [3, "wall"], [3, "wall"]], "without it: a tie");
  // a free-standing wall in the bedroom meeting its wall at x 6: 1 from the door's high end
  const f = { ...p, walls: [{ room: "b", at: [6, 1.5] }] } as EditPlan;
  assert.deepEqual(ruleAt(f, [3.5, 1]), ["high", [3, "wall"], [1, "wall"]]);
  // an open kitchen's side to the living room (no wall by its type) counts as an open piece too
  const k = mk(["oooolll", "oooolll", "hhhhhhh"], [{ room: "o", from: "h", at: [2.5, 1] }, { room: "o", from: "h", at: [3.5, 1] }, { room: "l", from: "h", at: [5.5, 1] }], { o: "Open kitchen", l: "Living room", h: "Corridor" });
  assert.deepEqual(ruleAt(k, [2.5, 1]), ["low", [2, "wall"], [0, "open"]]);
  // a door in the room's other wall at the corner: the leaf would stand in front of it, the corner counts as open
  const c = mk(["abbbbbbb", "hhhhhhhh"], [{ room: "b", from: "h", at: [2.5, 1] }, { room: "b", from: "h", at: [3.5, 1] }, { room: "b", from: "a", at: [1, 1.5] }, { room: "a", from: "h", at: [0.5, 1] }]);
  assert.deepEqual(ruleAt(c, [2.5, 1]), ["high", [1, "open"], [4, "wall"]]);
  const c0 = { ...c, doors: c.doors.filter((d) => d.from !== "a") };
  assert.deepEqual(ruleAt(c0, [2.5, 1]), ["low", [1, "wall"], [4, "wall"]], "without it: the near corner");
});

test("the rule for the entrance: into the apartment, hinged at the end nearer the corner of the room it opens into", () => {
  const e = mk(["hhhhhh", "hhhhhh"], [{ room: "h", from: "entrance", at: [3.5, 2] }, { room: "h", from: "entrance", at: [4.5, 2] }]);
  assert.deepEqual(ruleAt(e, [3.5, 2]), ["high", [3, "wall"], [1, "wall"]]);
  assert.deepEqual(entranceDetails(e), { hinge: "high", opens: "room" });
  const sw = swingsOf(e, G)[0];
  assert.deepEqual([sw.n, sw.dir], [[0, -1], [-1, 0]], "into the apartment (below the top edge), hinged at the high end");
});

test("old plans: a door entry with hinge \"high\" or opens \"from\" counts as set by hand, the other detail its old default; one without details is automatic", () => {
  const old = (x: Record<string, unknown>) => mk(["bbbbbbbb", "hhhhhhhh"], [{ room: "b", from: "h", at: [5.5, 1], ...x } as never, { room: "b", from: "h", at: [6.5, 1], ...x } as never]);
  assert.deepEqual(handOf(old({ hinge: "high" }).doors[0]), { hinge: "high", opens: "room" });
  assert.deepEqual(handOf(old({ opens: "from" }).doors[0]), { hinge: "low", opens: "from" });
  assert.equal(handOf(old({}).doors[0]), null);
  assert.equal(handOf(old({ hinge: null, opens: null }).doors[0]), null, "null details (a well-formed old plan): automatic");
  // drawn: the old plan's opens "from" keeps its hinge at the low end as it was drawn before; without details the rule's
  const g = (p: EditPlan) => groupAt(p, [5.5, 1])!;
  assert.deepEqual(doorDirection(old({ opens: "from" }), g(old({ opens: "from" }))), { hinge: "low", opens: "from", hand: true });
  assert.deepEqual(doorDirection(old({}), g(old({}))), { hinge: "high", opens: "room", hand: false });
  // the plan reads as before (the check's door rule never sees the details)
  assert.deepEqual(planProblems(brief(old({ hinge: "low", opens: "room" })), old({ hinge: "low", opens: "room" })), []);
});

test("the editor's rule (on the plan, grid units) and the canvas's (on the drawing, world metres) hinge every fixture door at the same end", () => {
  type Ed = { id: string; brief: EditBrief; plan: EditPlan; steps: { plan: EditPlan | null }[] };
  const ED = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "editor", "plans.json"), "utf8")) as { cases: Ed[] };
  const P0 = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "plan2", "cases.json"), "utf8")) as { plans: { id: string; plan: EditPlan; answer: { malformed: string[] } }[] };
  const sets: { id: string; brief: Pick<EditBrief, "grid_m" | "canonical_frame">; plan: EditPlan }[] = [];
  for (const c of ED.cases) for (const [k, p] of [c.plan, ...c.steps.map((x) => x.plan)].entries()) if (p) sets.push({ id: `${c.id} ${k}`, brief: c.brief, plan: p });
  // P0's cases in two frames, one mirroring both axes (the tie's low end is the plan's, not the world's)
  for (const c of P0.plans.filter((x) => !x.answer.malformed.length))
    for (const f of [{ sx: 1, sy: 1, ox: 0, oy: 0 }, { sx: -1, sy: -1, ox: 1.25, oy: 0.625 }]) sets.push({ id: `${c.id} ${f.sx}`, brief: { grid_m: G, canonical_frame: f }, plan: c.plan });
  let doors = 0;
  let highs = 0;
  for (const { id, brief: b, plan } of sets) {
    const f = b.canonical_frame!;
    const d = editDrawing(b, plan);
    assert.ok(d, id);
    const marks = planDoors(d!);
    const W = (q: XY): XY => [f.sx * (q[0] * G + f.ox), f.sy * (q[1] * G + f.oy)];
    const nearP = (u: XY, v: XY) => Math.abs(u[0] - v[0]) < 1e-3 && Math.abs(u[1] - v[1]) < 1e-3;
    for (const g of doorGroups(plan)) {
      const dir = doorDirection(plan, g);
      const sp = spanOf(g);
      const lo = W(sp.axis === "v" ? [sp.line, sp.lo] : [sp.lo, sp.line]);
      const hi = W(sp.axis === "v" ? [sp.line, sp.hi] : [sp.hi, sp.line]);
      const m = marks.find((x) => (nearP(x.a, lo) && nearP(x.b, hi)) || (nearP(x.a, hi) && nearP(x.b, lo)));
      assert.ok(m, `${id}: the door ${JSON.stringify(g.sides)} drawn`);
      assert.ok(nearP(m!.a, dir.hinge === "high" ? hi : lo), `${id}: the door ${JSON.stringify(g.sides)} hinged ${dir.hinge} in the editor, at ${m!.a} on the canvas`);
      assert.equal(m!.hand, dir.hand, `${id}: set by hand in both or in neither`);
      doors++;
      if (dir.hinge === "high") highs++;
    }
  }
  assert.ok(doors > 300 && highs > 50, `${doors} doors, ${highs} hinged high`);
  console.log(`# the editor's and the canvas's rule agree on ${doors} fixture doors (${highs} hinged high) in ${sets.length} plans`);
});
