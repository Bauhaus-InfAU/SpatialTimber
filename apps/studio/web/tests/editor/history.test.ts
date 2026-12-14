// The editor's history (src/studio/editor/history.ts, ops.ts; EDITOR.md 2.9): a run of steps of every kind pushed one by
// one, replayed from the start plan through JSON (as the server keeps the draft) gives the plan after every step;
// undo and redo; a step that changes nothing is not kept and the redo tail goes with a new step; a draft without
// `editor` (the old paint editor) resumes as its plan without steps; a draft whose steps no longer give its plan too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { planStamp } from "../../src/studio/editor/cells";
import { programFromWorld, programOfRoom } from "../../src/studio/editor/furniture";
import { planToWorld } from "../../src/studio/editor/grid";
import { EDITOR, OLD_EDITOR_NOTE, REPLAY_NOTE, canRedo, canUndo, draftOf, push, redo, replay, resume, startHistory, stepsOf, undo } from "../../src/studio/editor/history";
import type { History } from "../../src/studio/editor/history";
import type { Step } from "../../src/studio/editor/ops";
import { aptSegments, refOf } from "../../src/studio/editor/segments";
import { ctxOf, mk } from "./helpers";

const P = mk(
  ["hhhhll", "hhhhll", "bbbbbb", "bbbbbb"],
  [{ room: "h", from: "entrance", at: [1.5, 4] }, { room: "h", from: "entrance", at: [2.5, 4] }, { room: "b", from: "h", at: [0.5, 2] }, { room: "b", from: "h", at: [1.5, 2] }, { room: "l", from: "h", at: [4, 3.5] }],
  { h: "Corridor", l: "Living room", b: "Bedroom" },
);
const FRAME = { sx: -1, sy: 1, ox: 5, oy: 0 };
const CTX = ctxOf(P, { entrance_wall: [{ side: "N", line: 4, from: 0, to: 6 }], frame: FRAME });
const PROGRAM = programFromWorld(P, FRAME, 0.625, [{ name: "Bed", lines: [{ closed: true, points: [[0.3, 0.2], [2.3, 0.2], [2.3, 1.0], [0.3, 1.0]].map((q) => planToWorld(FRAME, q as [number, number])) }] }]);
const T = (i: number) => `2026-10-19T10:00:${String(i).padStart(2, "0")}`;

/** Steps of every kind, each made from the state the page has at that moment (the walls as they are then). */
function run(): { h: History; plans: string[] } {
  let h = startHistory(P, CTX);
  const plans = [planStamp(P)];
  let i = 0;
  const step = (make: (h: History) => Step) => {
    const r = push(h, make(h), CTX, T(i++));
    assert.ok(r.outcome.changed, `step ${i} changed nothing: ${r.outcome.refused}`);
    h = r.history;
    plans.push(planStamp(h.state.plan) + JSON.stringify(h.state.plan.furniture ?? null));
  };
  const wall = (h: History, low: string, high: string) => refOf(aptSegments(h.state.plan, h.state.splits).find((s) => s.low === low && s.high === high && s.movable)!);
  step((h) => ({ op: "split", wall: wall(h, "b", "h"), at: 2 }));
  step((h) => ({ op: "move", wall: refOf(aptSegments(h.state.plan, h.state.splits).find((s) => s.id === "h2:2-4")!), k: 1 }));
  step((h) => ({ op: "move", wall: wall(h, "h", "l"), k: 1 }));
  step(() => ({ op: "cut", from: [4, 2], to: [4, 0], type: "WC", room: "w" }));   // a new wall from the T-junction down
  step(() => ({ op: "retype", room: "l", type: "Studio" }));
  step(() => ({ op: "door_add", at: [2.6, 3.02] }));
  step(() => ({ op: "door_move", door: [5, 3.5], to: [4.4, 2.9] }));
  step(() => ({ op: "entrance", at: [0.4, 4] }));
  step(() => ({ op: "piece_move", room: "b", index: 0, by: [0.4, 0.1], take: programOfRoom(PROGRAM, "b") }));
  step(() => ({ op: "piece_turn", room: "b", index: 0, dir: 1 }));
  step(() => ({ op: "door_remove", door: [0.5, 2] }));
  step(() => ({ op: "delete_room", room: "w" }));
  return { h, plans };
}

test("replaying the history from the start plan, through JSON as the draft keeps it, gives the plan after every step", () => {
  const { h, plans } = run();
  assert.equal(h.steps.length, 12);
  assert.ok(h.steps.every((s, i) => s.t === T(i) && typeof s.words === "string" && s.words.length > 0));
  assert.equal(h.steps[1].words, "the wall between the bedroom and the corridor moved 1 step (0.625 m)");
  const draft = JSON.parse(JSON.stringify(draftOf(h)));
  assert.equal(draft.editor, EDITOR);
  const states = replay(draft.base, draft.ops, CTX);
  assert.deepEqual(states.map((s) => planStamp(s.plan) + (s === states[0] ? "" : JSON.stringify(s.plan.furniture ?? null))), plans);
  const back = resume(draft, P, CTX);
  assert.equal(back.note, null);
  assert.deepEqual(back.history.state.plan, h.state.plan);
  assert.equal(back.history.at, 12);
});

test("undo and redo walk the history; a step that changes nothing is none; a new step drops the redo tail", () => {
  const { h, plans } = run();
  let u = h;
  for (let k = 12; k > 0; k--) {
    assert.ok(canUndo(u));
    u = undo(u, CTX);
    assert.equal(planStamp(u.state.plan) + (k === 1 ? "" : JSON.stringify(u.state.plan.furniture ?? null)), plans[k - 1]);
  }
  assert.equal(canUndo(u), false);
  assert.equal(undo(u, CTX), u);
  const r = redo(redo(u, CTX), CTX);
  assert.equal(r.at, 2);
  assert.equal(planStamp(r.state.plan) + JSON.stringify(r.state.plan.furniture ?? null), plans[2]);
  assert.ok(canRedo(r));
  const same = push(r, { op: "retype", room: "h", type: "Corridor" }, CTX);
  assert.equal(same.outcome.changed, false);
  assert.equal(same.history, r, "a step that changes nothing is not kept");
  const n = push(r, { op: "retype", room: "h", type: "Kitchen" }, CTX, T(50));
  assert.equal(n.history.steps.length, 3, "the redo tail went");
  assert.equal(canRedo(n.history), false);
  assert.deepEqual(stepsOf(n.history).map((s) => s.op), ["split", "move", "retype"]);
  const draft = draftOf(u);
  assert.equal(draft.ops.length, 12, "the draft keeps the redo tail with its place");
  assert.equal(draft.at, 0);
  assert.deepEqual(resume(JSON.parse(JSON.stringify(draft)), P, CTX).history.at, 0);
});

test("a draft without `editor` resumes as its plan without steps, with the note; so does one whose steps no longer give its plan", () => {
  const old = { format: "stc-studio-edit-draft@1", from: "J1/F1-02/A", base: P, plan: { ...P, grid: ["hhhhhl", "hhhhll", "bbbbbb", "bbbbbb"] }, ops: [{ op: "paint", room: "h", cells: [[4, 3]] }], at: 1 };
  const r = resume(old, P, CTX);
  assert.equal(r.note, OLD_EDITOR_NOTE);
  assert.deepEqual(r.history.state.plan, old.plan);
  assert.equal(r.history.steps.length, 0);
  assert.equal(canUndo(r.history), false);
  const { h } = run();
  const bad = { ...draftOf(h), plan: old.plan };
  const b = resume(bad, P, CTX);
  assert.equal(b.note, REPLAY_NOTE);
  assert.deepEqual(b.history.state.plan, old.plan);
});

test("the door's steps (AP30, AP60): each one step of the history, undone, redone and replayed through JSON", () => {
  let h = startHistory(P, CTX);
  const steps: Step[] = [
    { op: "door_hinge", door: [0.5, 2], hinge: "high" },
    { op: "door_opens", door: [1.5, 2], opens: "from" },
    { op: "door_opens", door: [2.5, 4], opens: "from" },   // the entrance: out of the apartment
    { op: "door_move", door: [0.5, 2], to: [3.1, 2.1] },   // dragged: automatic again (AP60)
    { op: "door_auto", door: [2.5, 4] },   // the entrance back to automatic (the chip)
  ];
  const plans = [planStamp(P)];
  steps.forEach((s, i) => {
    const r = push(h, s, CTX, T(i));
    assert.ok(r.outcome.changed, `${s.op}: ${r.outcome.refused}`);
    h = r.history;
    plans.push(planStamp(h.state.plan));
  });
  assert.equal(h.steps.length, 5);
  assert.deepEqual([...h.steps.slice(0, 3), h.steps[4]].map((s) => s.words), [
    "the door between the corridor and the bedroom hinged at its other end",
    "the door between the corridor and the bedroom opens into the corridor",
    "the entrance opens out of the apartment",
    "the entrance back to its automatic direction",
  ]);
  const det = (d: unknown) => [(d as { hinge?: string }).hinge, (d as { opens?: string }).opens];
  const bed = (q: typeof P) => q.doors.filter((d) => d.room === "b").map((d) => [d.at, ...det(d)]);
  assert.deepEqual(bed(h.state.plan), [[[2.5, 2], undefined, undefined], [[3.5, 2], undefined, undefined]], "dragged: automatic again");
  assert.ok(h.state.plan.doors.filter((d) => d.from === "entrance").every((d) => det(d).every((x) => x === undefined)), "the entrance back to automatic");
  // before the drag: set by hand, both details on both entries
  const before = undo(undo(h, CTX), CTX).state.plan;
  assert.deepEqual(bed(before), [[[0.5, 2], "high", "from"], [[1.5, 2], "high", "from"]]);
  // undo walks back through each plan, redo forward again
  let u = h;
  for (let k = 5; k > 0; k--) {
    u = undo(u, CTX);
    assert.equal(planStamp(u.state.plan), plans[k - 1]);
  }
  assert.deepEqual(u.state.plan, P, "back to the plan as it was, the details gone");
  const r = redo(redo(u, CTX), CTX);
  assert.equal(planStamp(r.state.plan), plans[2]);
  // replayed from the draft as the server keeps it
  const draft = JSON.parse(JSON.stringify(draftOf(h)));
  assert.deepEqual(replay(draft.base, draft.ops, CTX).map((s) => planStamp(s.plan)), plans);
  assert.deepEqual(resume(draft, P, CTX).history.state.plan, h.state.plan);
  // the same click again is no step
  const o = push(h, { op: "door_opens", door: [2.5, 4], opens: "from" }, CTX).history;
  assert.equal(push(o, { op: "door_opens", door: [2.5, 4], opens: "from" }, CTX).outcome.changed, false);
  assert.equal(push(h, { op: "door_auto", door: [2.5, 4] }, CTX).outcome.changed, false);
});
