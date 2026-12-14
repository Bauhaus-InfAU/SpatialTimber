// One undo for the whole studio (H308; IN82 part 2; R34): the history's order, redo cleared by a new edit, a drag as
// one step, a kind's own undo kept in step, the keys (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z; not while typing), the store with
// its handlers (an entry whose kind is gone is skipped, a refusal stops), the words of a change of the building, and
// across steps: undoing a change of the building after a later step ran brings back the design in use before it
// (H300's rule, studio/chain.ts), Ctrl+Y the new version again; nothing is deleted.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY, drop, mergeable, noteOf, record, redidOwn, redone, studioUndo, toRedo, toUndo, typingIn, undidOwn, undoKeyOf, undone } from "../src/studio/undo";
import type { Entry, Journal, Outcome } from "../src/studio/undo";
import { buildingChangeWords } from "../src/studio/buildingWords";
import { seedBuilding } from "../src/ui/useBuilding";
import { buildingStep, sameDesign } from "../src/ui/useStudioUndo";
import type { BuildingEdit } from "../src/ui/useStudioUndo";
import { afterBuildingChange, inUseOf } from "../src/studio/chain";
import type { BuildingVersion, SubdivisionRef } from "../src/studio/contract";

let n = 0;
const E = (domain: string, words: string, at = 0, scope: string | null = null, data?: unknown): Entry => ({ id: ++n, domain, scope, words, at, data });
const words = (j: Journal) => [j.done.map((e) => e.words), j.undone.map((e) => e.words)];

test("the order: undo takes the newest edit of any step, redo brings it back; a new edit clears what could be redone", () => {
  let j = EMPTY;
  j = record(j, E("building", "moved Core 1", 0));
  j = record(j, E("floor", "moved a wall", 1000, "S3"));
  j = record(j, E("editor", "split the living room", 2000, "F1-02"));
  assert.equal(toUndo(j)?.words, "split the living room");
  j = undone(j);
  j = undone(j);
  assert.deepEqual(words(j), [["moved Core 1"], ["split the living room", "moved a wall"]]);
  assert.equal(toRedo(j)?.words, "moved a wall", "redo brings back the one undone last");
  j = redone(j);
  assert.deepEqual(words(j), [["moved Core 1", "moved a wall"], ["split the living room"]]);
  // a new edit: what could be redone is gone
  j = record(j, E("windows", "added a window", 3000, "S3"));
  assert.deepEqual(words(j), [["moved Core 1", "moved a wall", "added a window"], []]);
  assert.equal(toRedo(j), null);
  // nothing left: undo and redo do nothing
  assert.deepEqual(undone(undone(undone(undone(j)))).done, []);
  assert.equal(redone(EMPTY), EMPTY);
});

test("a drag is one step: changes of one kind and place at most 600 ms apart merge, keeping the state before the first", () => {
  let j = EMPTY;
  j = record(j, E("building", "moved Core 1", 0, null, { before: "A", after: "B" }), 600);
  j = record(j, E("building", "moved Core 1", 400, null, { before: "B", after: "C" }), 600);
  j = record(j, E("building", "moved Core 1", 900, null, { before: "C", after: "D" }), 600);   // 500 ms after the last
  assert.equal(j.done.length, 1);
  assert.deepEqual(j.done[0].data, { before: "A", after: "D" });
  // a pause, another place or another kind starts a new step
  j = record(j, E("building", "moved Core 2", 2000, null, { before: "D", after: "E" }), 600);
  j = record(j, E("floor", "moved a wall", 2100, "S3"), 600);
  j = record(j, E("floor", "moved a wall", 2200, "S4"), 600);
  assert.equal(j.done.length, 4);
  // never into an entry that was undone and redone over: after an undo the next edit is new
  const u = undone(j);
  assert.equal(mergeable(u, "floor", "S3", 2300, 600), null);
});

test("a kind's own buttons (the edit card's undo chip) and a closed apartment keep the history in step", () => {
  let j = EMPTY;
  j = record(j, E("editor", "moved a wall", 0, "F1-02"));
  j = record(j, E("building", "storeys 3 to 4", 1));
  j = undidOwn(j, "editor", "F1-02");
  assert.deepEqual(words(j), [["storeys 3 to 4"], ["moved a wall"]]);
  j = redidOwn(j, "editor", "F1-02");
  assert.deepEqual(words(j), [["storeys 3 to 4", "moved a wall"], []]);
  j = drop(j, "editor", "F1-02");
  assert.deepEqual(words(j), [["storeys 3 to 4"], []]);
  assert.equal(noteOf("undo", j.done[0]), "Undone: storeys 3 to 4");
  assert.equal(noteOf("redo", j.done[0]), "Redone: storeys 3 to 4");
});

test("the keys: Ctrl+Z undo, Ctrl+Y and Ctrl+Shift+Z redo (Cmd too), not while typing in a text field", () => {
  const k = (key: string, o: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, ...o });
  assert.equal(undoKeyOf(k("z", { ctrlKey: true })), "undo");
  assert.equal(undoKeyOf(k("Z", { ctrlKey: true, shiftKey: true })), "redo");
  assert.equal(undoKeyOf(k("y", { ctrlKey: true })), "redo");
  assert.equal(undoKeyOf(k("z", { metaKey: true })), "undo");
  assert.equal(undoKeyOf(k("z")), null);
  assert.equal(undoKeyOf(k("s", { ctrlKey: true })), null);
  assert.equal(undoKeyOf(k("z", { ctrlKey: true, altKey: true })), null);
  assert.equal(typingIn({ tagName: "INPUT", type: "text" }), true);
  assert.equal(typingIn({ tagName: "INPUT", type: "number" }), true);
  assert.equal(typingIn({ tagName: "TEXTAREA" }), true);
  assert.equal(typingIn({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(typingIn({ tagName: "INPUT", type: "checkbox" }), false, "a switch is not a text field");
  assert.equal(typingIn({ tagName: "BUTTON" }), false);
  assert.equal(typingIn({ tagName: "SELECT" }), false);
  assert.equal(typingIn(null), false);
});

test("the store: each kind's handler undoes its own; a kind that is gone is skipped; a refusal stops with its reason", async () => {
  studioUndo.clear();
  const said: string[] = [];
  studioUndo.setSay((m) => said.push(m));
  const log: string[] = [];
  const off = [
    studioUndo.register("a", { undo: (e) => (log.push(`undo ${e.words}`), "done"), redo: (e) => (log.push(`redo ${e.words}`), "done") }),
    studioUndo.register("b", { undo: async (e): Promise<Outcome> => (log.push(`undo ${e.words}`), "done"), redo: async (): Promise<Outcome> => ({ refused: "the windows followed a changed design" }) }),
    studioUndo.register("gone", { undo: () => "gone", redo: () => "gone" }),
  ];
  studioUndo.record("a", null, "one", undefined, 0, 1);
  studioUndo.record("gone", "F1-01", "closed apartment's step", undefined, 0, 2);
  studioUndo.record("b", "S3", "two", undefined, 0, 3);
  assert.equal((await studioUndo.undo())?.words, "two");
  // the next is of a kind that is gone: dropped, and the one before it undone in the same press
  assert.equal((await studioUndo.undo())?.words, "one");
  assert.deepEqual(log, ["undo two", "undo one"]);
  assert.equal(await studioUndo.undo(), null);
  assert.equal(said[said.length - 1], "Nothing to undo");
  assert.equal((await studioUndo.redo())?.words, "one");
  assert.equal(await studioUndo.redo(), null, "the refusal stops");
  assert.match(said[said.length - 1], /^Cannot redo two: the windows followed a changed design$/);
  assert.deepEqual(said.slice(0, 2), ["Undone: two", "Undone: one"]);
  assert.deepEqual(words(studioUndo.now()), [["one"], []]);
  // a kind no page registers (its layer is not mounted) counts as gone
  studioUndo.record("nobody", null, "x", undefined, 0, 4);
  assert.equal((await studioUndo.undo())?.words, "one");
  off.forEach((f) => f());
  studioUndo.clear();
});

test("the words of a change of the building", () => {
  const a = seedBuilding();
  const core = a.shapes.find((s) => s.kind === "core")!;
  const moved = { ...a, shapes: a.shapes.map((s) => (s.id === core.id ? { ...s, points: s.points.map((p) => ({ x: p.x + 1.25, y: p.y })) } : s)) };
  assert.equal(buildingChangeWords(a, moved), "moved Core 1");
  const resized = { ...a, shapes: a.shapes.map((s) => (s.id === core.id ? { ...s, points: s.points.map((p, i) => (i === 1 ? { x: p.x + 1.25, y: p.y } : p)) } : s)) };
  assert.equal(buildingChangeWords(a, resized), "resized Core 1");
  assert.equal(buildingChangeWords(a, { ...a, shapes: a.shapes.filter((s) => s.id !== core.id) }), "deleted Core 1");
  assert.equal(buildingChangeWords(a, { ...a, shapes: a.shapes.filter((s) => s.kind !== "contour") }), "deleted the outline");
  assert.equal(buildingChangeWords(a, { ...a, shapes: a.shapes.filter((s) => s.kind !== "core") }), "deleted 2 cores");
  assert.equal(buildingChangeWords(a, { ...a, supportPoints: [{ id: "s1", x: 0, y: 0 }, { id: "s2", x: 1, y: 0 }] }), "added 2 supports");
  assert.equal(buildingChangeWords({ ...a, supportPoints: [{ id: "s1", x: 0, y: 0 }] }, a), "deleted a support");
  assert.equal(buildingChangeWords({ ...a, supportPoints: [{ id: "s1", x: 0, y: 0 }] }, { ...a, supportPoints: [{ id: "s1", x: 2, y: 0 }] }), "moved a support");
  assert.equal(buildingChangeWords(a, { ...a, program: { ...a.program, floors: 4 } }), "storeys 3 to 4");
  assert.equal(buildingChangeWords(a, { ...a, types: a.types.map((t, i) => (i ? t : { ...t, share: t.share + 5 })) }), "changed the apartment mix");
  assert.equal(buildingChangeWords(a, { ...a, shapes: a.shapes.map((s) => (s.id === core.id ? { ...s, coreType: "twin-lift" } : s)) }), "made Core 1 twin lift");
});

// The project of tests/inUse.test.ts, a step further: S3 chosen on B2 (fixed), Apartments made on it
const B = (id: string, from: string | null, subs: string[]): BuildingVersion => ({ id, from, created: null, building: null, fixed: subs.length > 0, subdivisions: subs });
const S = (id: string, building: string): SubdivisionRef => ({ id, key: "G4-4", apartments: 20, building, from: null });

test("across steps: undoing a change of the building after a later step ran brings back the design in use before it; redo the new version", () => {
  const before = seedBuilding();
  const after = { ...before, program: { ...before.program, floors: 4 } };
  const subs = [S("S1", "B1"), S("S3", "B2")];
  // The architect is in Building on B2 with S3 in use (Floor and Apartments made) and changes the storeys: the first change of
  // a fixed version, so it leaves B2 (ui/useStudioUndo.ts records `leave` with the subdivision in use)
  const edit: BuildingEdit = { before: { b: before, on: "B2", leave: { from: "B2", sub: "S3" } }, after };
  // the server makes B3 from B2; B3 in use, nothing after it (H300)
  let vs = [B("B1", null, ["S1"]), B("B2", "B1", ["S3"]), B("B3", "B2", [])];
  let u = afterBuildingChange({ building: "B2", subdivision: "S3" }, "B3", subs);
  assert.deepEqual(u, { building: "B3", subdivision: null });
  const created = { id: "B3", from: "B2" };
  // they go on to Floor and generates (nothing chosen yet), then presses Ctrl+Z: S3 is opened again
  const undo = buildingStep("undo", edit, { buildingInUse: u.building, current: u.subdivision, buildings: vs }, created);
  assert.deepEqual(undo, { kind: "open", sub: "S3" });
  // opening S3 makes B2 the building in use with S3 (the server's rule); B3 stays, nothing is deleted
  u = inUseOf(vs, subs, "S3", "B2");
  assert.deepEqual(u, { building: "B2", subdivision: "S3" });
  assert.deepEqual(vs.map((v) => v.id), ["B1", "B2", "B3"]);
  // Ctrl+Y: the change again from B2, saved as a change of a fixed version (`from`), which the page sends into B3, the
  // version that change made (ui/useProject.ts `flushBuilding`: `created`), so B3 is in use again
  const redo = buildingStep("redo", edit, { buildingInUse: u.building, current: u.subdivision, buildings: vs }, created);
  assert.deepEqual(redo, { kind: "put", b: after, target: { from: "B2" } });
  // a change of a version not fixed is undone into it (no subdivision on it to bring back)
  const draftEdit: BuildingEdit = { before: { b: after, on: "B3", leave: null }, after: { ...after, program: { ...after.program, floors: 5 } } };
  assert.deepEqual(buildingStep("undo", draftEdit, { buildingInUse: "B3", current: null, buildings: vs }, created), { kind: "put", b: after, target: { version: "B3" } });
  // after a choice on B3 (fixed now, Apartments made on S4) it is undone as the Building step would change B3: a new version
  vs = [...vs.slice(0, 2), B("B3", "B2", ["S4"])];
  assert.deepEqual(buildingStep("undo", draftEdit, { buildingInUse: "B3", current: "S4", buildings: vs }, created), { kind: "put", b: after, target: { from: "B3" } });
  // a change made while B2 was being left (before the server named B3) belongs to B3
  assert.equal(sameDesign("B2", "B3", created), true);
  // a change of another design than the one in use (another variant opened from the tree since) is not undone there
  const other = buildingStep("undo", draftEdit, { buildingInUse: "B1", current: "S1", buildings: vs }, created);
  assert.equal(other.kind, "refused");
  // while a subdivision is being chosen: refused
  assert.equal(buildingStep("undo", draftEdit, { buildingInUse: "B3", current: null, buildings: vs }, created, true).kind, "refused");
});
