// A plan in the cell form (src/studio/editor/cells.ts), the helpers the architect's plan editor builds on: the first free
// character and the rooms' names, door groups and the door tree, the entrance only on the entrance wall, and the grid
// frame (grid units to the floor's metres and back, `grid.ts`); and the words of where edits show on the page (the jobs
// panel, the designs list, the edit card). They came from `studio/edit.ts` (EDITOR.md P6, H081, H083); the editor's own
// operations are tested beside this file.
// Fixtures: fixtures/edit/ops.json, written by tests/integration/studio_fakes/edit_fixture.py from T2-core briefs
// picked there by property (`picks`): K2 (F3-02: a one-room type, 8 x 12 cells, its entrance wall the whole top side) and
// K4 (F2-07: three entrance wall stretches, frame sx -1, cells outside the outline).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { editLabel } from "../../src/studio/apartment";
import { verdictWords } from "../../src/studio/editor/check";
import { cellsOf, doorDepth, doorGroups, freeChar, moveEntrance, roomNames, sideNear } from "../../src/studio/editor/cells";
import type { EditBrief, EditPlan } from "../../src/studio/editor/cells";
import { gridToWorld, worldToGrid } from "../../src/studio/editor/grid";
import { withoutEdits } from "../../src/studio/jobs";

const fx = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fixtures", "edit", "ops.json"), "utf8"));
const [K2, K4] = Object.keys(fx.cases) as [string, string];
const B2 = fx.cases[K2].brief as EditBrief;
const P2 = fx.cases[K2].plan as EditPlan;          // living room y 6..11, bedroom y 0..5, door b from l at [0.5, 6]
const B4 = fx.cases[K4].brief as EditBrief;
const S4 = fx.cases[K4].start as EditPlan;
// K4's entrance wall: two upright stretches (the lower one on its west line, one on its east line) and a level one
const east4 = Math.max(...B4.entrance_wall.filter((w) => w.side === "E").map((w) => w.line));
const west4 = Math.min(...B4.entrance_wall.filter((w) => w.side === "E").map((w) => w.line));
const level4 = B4.entrance_wall.find((w) => w.side === "S")!.line;
const count = (p: EditPlan, ch: string) => cellsOf(p).get(ch)?.length ?? 0;
const entrance = (p: EditPlan) => p.doors.filter((d) => d.from === "entrance");

test("the fixture: the fake plan of K2 and the start of K4", () => {
  assert.deepEqual([K2, K4], ["F3-02", "F2-07"], "the picks on T2-core option 0");
  assert.deepEqual(P2.legend, { l: "Living room", b: "Bedroom" });
  assert.equal(count(P2, "l"), 48);
  assert.equal(count(P2, "b"), 48);
  assert.deepEqual(P2.doors.filter((d) => d.from !== "entrance"), [{ room: "b", from: "l", at: [0.5, 6] }]);
  assert.deepEqual(B2.entrance_wall, [{ side: "N", line: 12, from: 0, to: 8 }]);
  assert.equal(B2.apartment_type, "1r");
  assert.deepEqual(Object.values(fx.cases[K2].start.legend), ["Studio"], "a 1-room type starts as a studio");
  assert.equal(Object.values(S4.legend).length, 1, "a start plan is one room");
  assert.equal(B4.entrance_wall.length, 3);
});

test("the first free character for a new room's type, and the rooms' names where a type repeats", () => {
  assert.equal(freeChar(P2, "Bathroom"), "t");
  assert.equal(freeChar(P2, "Bedroom"), "a", "b is taken: the first free character");
  // a second bedroom `a` of one cell in the lower right corner (grid row 11 is y 0)
  const twoBeds: EditPlan = { ...P2, grid: P2.grid.map((r, k) => (k === 11 ? r.slice(0, 7) + "a" : r)), legend: { ...P2.legend, a: "Bedroom" } };
  assert.deepEqual(roomNames(twoBeds), { l: "Living room", b: "Bedroom 1", a: "Bedroom 2" });
  assert.equal(freeChar(twoBeds, "Bedroom"), "c");
});

test("door groups and the door tree: hall from the entrance, living room from the hall, bedroom from the living room", () => {
  assert.deepEqual(doorDepth(P2), new Map([["l", 0], ["b", 1]]));
  assert.deepEqual(doorDepth({ ...P2, doors: entrance(P2) }), new Map([["l", 0]]), "a room no door reaches is not in the tree");
  // the hall h along the top row takes the entrance; a door of 2 sides from it into the living room
  const hall: EditPlan = {
    ...P2,
    grid: P2.grid.map((r, k) => (k === 0 ? "hhhhhhhh" : r)),
    legend: { ...P2.legend, h: "Corridor" },
    doors: [...entrance(P2).map((d) => ({ ...d, room: "h" })), { room: "l", from: "h", at: [2.5, 11] }, { room: "l", from: "h", at: [3.5, 11] }, { room: "b", from: "l", at: [0.5, 6] }],
  };
  const g = doorGroups(hall).filter((x) => x.from === "h");
  assert.equal(g.length, 1, "two sides on one line between the same rooms are one door");
  assert.deepEqual(g[0].sides, [[2.5, 11], [3.5, 11]]);
  assert.deepEqual(doorDepth(hall), new Map([["h", 0], ["l", 1], ["b", 2]]));
  assert.deepEqual(sideNear([2.2, 5.05]), [2.5, 5]);
  assert.deepEqual(sideNear([3.97, 1.4]), [4, 1.5]);
});

test("the entrance moves only along the entrance wall, 2 consecutive sides of one room", () => {
  const r = moveEntrance(P2, B2, [6.1, 11.5]);
  assert.ok(r.changed);
  assert.deepEqual(entrance(r.plan), [
    { room: "l", from: "entrance", at: [5.5, 12] },
    { room: "l", from: "entrance", at: [6.5, 12] },
  ]);
  assert.equal(r.plan.doors.length, P2.doors.length - 3 + 2, "the old entrance of 3 sides is replaced");
  const far = moveEntrance(P2, B2, [6.1, 0.2]);   // far from the wall: still on it
  assert.ok(entrance(far.plan).every((d) => d.at[1] === 12));
  assert.equal(moveEntrance(P2, { ...B2, entrance: [[1.5, 12], [2.5, 12]] }, [6, 12]).note, "the brief fixes the entrance");
  assert.equal(moveEntrance(P2, { ...B2, entrance_wall: [] }, [6, 12]).note, "the outline has no entrance wall");
  // K4: three stretches; a point near the east stretch lands there
  assert.equal(B4.entrance_wall.length, 3);
  const e4 = moveEntrance(S4, B4, [east4 - 0.1, level4 + 0.4]);
  assert.ok(e4.changed, e4.note ?? "");
  assert.ok(entrance(e4.plan).every((d) => d.at[0] === east4 || d.at[1] === level4 || d.at[0] === west4));
  assert.equal(entrance(e4.plan).length, 2);
});

test("the grid frame: grid units to the floor's metres and back, mirrored too", () => {
  for (const f of [{ sx: 1, sy: 1, ox: -10, oy: -10 }, { sx: -1, sy: 1, ox: 10, oy: -10 }, { sx: 1, sy: -1, ox: 10, oy: -3.75 }]) {
    const w = gridToWorld(f, 0.625, [3.5, 7.25]);
    const g = worldToGrid(f, 0.625, w);
    assert.ok(Math.abs(g[0] - 3.5) < 1e-9 && Math.abs(g[1] - 7.25) < 1e-9, JSON.stringify(f));
  }
  assert.deepEqual([B2.canonical_frame!.sx, B2.canonical_frame!.sy], [1, 1]);
  assert.deepEqual(gridToWorld(B2.canonical_frame!, B2.grid_m, [0, 0]), [B2.canonical_frame!.ox, B2.canonical_frame!.oy], "the plan's origin is the frame's");
});

test("where edits show: left out of the jobs panel, a row label naming the design it started from, the bar's words", () => {
  assert.deepEqual(withoutEdits([{ id: "J1", kind: "design" }, { id: "J2", kind: "edit" }, { id: "J3", kind: "brief" }]).map((j) => j.id), ["J1", "J3"]);
  assert.equal(editLabel("J7/F2-03/A"), "Your edit of J7-A");
  assert.equal(editLabel("new"), "Your edit, from one room");
  assert.equal(verdictWords("queued", null), "Checking");
  assert.equal(verdictWords(null, null), "Not checked yet");
  assert.equal(verdictWords("done", { valid: false, target_met: false, failed: [{}, {}] }), "Not valid: 2 lines not met");
  assert.equal(verdictWords("done", { valid: true, target_met: true, failed: [] }), "Valid, target met");
  assert.equal(verdictWords("done", null, ["no room"]), "Not a plan yet: no room");
});
