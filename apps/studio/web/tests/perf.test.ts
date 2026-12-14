// Design performance P2 (PERFORMANCE.md 3, 4 and 5.3; AP13, AP40; H103): what a reference in the panel selects (an
// issue's room, a dot's apartment, Select all, with Shift), the scope kept while the panel selects, the words of a design
// request, and the marks: a ring while a line rests on part of the scope, a mark per apartment, the Check's mark, the
// header's counts; on P1's golden answers (tests/fixtures/perf/rows.json).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { SelectionItem } from "../src/studio/contract";
import {
  choiceApartments,
  designRequest,
  followSelection,
  issueItem,
  issueTouches,
  keepScope,
  refSelect,
  scopeBody,
  scopeOptions,
  scopeWords,
  selectAll,
  selectionKey,
} from "../src/studio/perf";
import type { PerfAnswer, ScopeChoice } from "../src/studio/perf";
import { MARK_SLACK, apartmentMark, checkMark, headerMarks, isPartial, missBy, rowMark, targetOf } from "../src/studio/perfMark";

const here = path.dirname(fileURLToPath(import.meta.url));
const G = JSON.parse(readFileSync(path.join(here, "fixtures", "perf", "rows.json"), "utf8")) as Record<string, PerfAnswer>;
const B = G.building;
const rowOf = (id: string, a: PerfAnswer = B) => a.rows.find((r) => r.id === id)!;
const apt = (a: string, design: string | null = null): SelectionItem => ({ apartment: a, room: null, design });
const room = (a: string, key: string, name = key, design: string | null = null): SelectionItem => ({ apartment: a, room: { key, name }, design });

test("an issue selects its room by the plan's letter with the drawing's name, or the apartment; a draft names no stored design", () => {
  const walk = rowOf("walk-through-rooms").issues!;
  assert.deepEqual(issueItem(walk[0]), { apartment: "F1-02", room: { key: "b", name: "Bedroom" }, design: "J5/F1-02/A" });
  assert.deepEqual(issueItem({ apartment: "F1-05", design: "draft", room: null }), { apartment: "F1-05", room: null, design: null });
  // every issue of the golden answers has a room by letter (no apartment-level issue in the architect's project)
  for (const r of [...B.rows, B.check!]) for (const i of r.issues ?? []) assert.ok(i.room && /^[a-z]$/.test(i.room.key) && i.room.name, `${r.id}: ${JSON.stringify(i)}`);
});

test("a click on a reference selects that item alone; Shift adds it, or takes it away when it is selected", () => {
  const sel = [apt("F2-03"), room("F1-02", "a")];
  const it = room("F2-01", "b", "Kitchen");
  assert.deepEqual(refSelect(sel, it, false), [it]);
  assert.deepEqual(refSelect(sel, it, true), [...sel, it]);
  assert.deepEqual(refSelect([...sel, it], { ...it, room: { key: "b", name: "other name" } }, true), sel, "the same room by its letter");
  assert.deepEqual(refSelect(sel, apt("F2-03"), true), [room("F1-02", "a")]);
});

test("Select all: every issue's room once, worst first; with Shift added to the selection", () => {
  const sep = rowOf("walk-through-rooms").issues!;
  const all = selectAll([], sep);
  assert.deepEqual(all.map((x) => `${x.apartment} ${x.room?.name}`), ["F1-02 Bedroom", "F1-05 Bathroom", "F1-06 Bathroom", "F2-01 Kitchen", "F2-01 Bedroom"]);
  const dark = rowOf("daylight-depth").issues!;
  assert.equal(selectAll([], dark).length, 15);
  // the Check's two failures of F1-07 name the same living room: selected once
  assert.deepEqual(selectAll([], B.check!.issues).map((x) => `${x.apartment}:${x.room?.key}`), ["F1-05:k", "F1-05:s", "F1-07:l"]);
  assert.deepEqual(selectAll([apt("F3-01")], sep.slice(0, 1), true).map((x) => x.apartment), ["F3-01", "F1-02"]);
});

test("a selected room touches the issues that name it, as their own room or a room on their path or beside them", () => {
  const beside = rowOf("sleeping-beside-day-zone", G.one_valid).issues![0];
  assert.ok(issueTouches(beside, [room("F2-01", "c")]), "the bedroom itself");
  assert.ok(issueTouches(beside, [room("F2-01", "b")]), "the kitchen beside it");
  assert.ok(!issueTouches(beside, [room("F2-01", "d")]));
  assert.ok(!issueTouches(beside, [apt("F2-01")]), "an apartment selected touches no issue by itself");
  assert.ok(!issueTouches(beside, [room("F1-02", "c")]), "the same letter in another apartment");
});

test("the panel's own selection keeps the scope: the list the architect clicked in stays; the canvas's selection moves it", () => {
  const b: ScopeChoice = { kind: "building" };
  assert.deepEqual(followSelection(b, [room("F2-01", "b")], true), b, "a click on an issue in the building keeps the building");
  assert.deepEqual(followSelection(b, [room("F2-01", "b")]), { kind: "selection" }, "a click on the canvas shows the selection");
  // Selection of three apartments: a click on an issue keeps the three in view
  const three = [apt("F1-02"), apt("F1-05"), apt("F2-01")];
  const kept = keepScope({ kind: "selection" }, three);
  assert.deepEqual(kept, { kind: "selection", keep: ["F1-02", "F1-05", "F2-01"] });
  const after = [room("F2-01", "b")];
  const c = followSelection(kept, after, true);
  assert.deepEqual(scopeBody(c, after), { apartments: ["F1-02", "F1-05", "F2-01"] });
  assert.deepEqual(choiceApartments(c, after), ["F1-02", "F1-05", "F2-01"]);
  assert.equal(scopeWords(c, after), "F1-02, F1-05 and F2-01");
  assert.deepEqual(scopeOptions([{ floor: 1, label: "Floor 1" }], after, c).map((o) => o.label), ["Selection (3 apartments)", "Floor 1", "Building"]);
  // then a click on the canvas: the kept list gives way to the new selection
  assert.deepEqual(followSelection(c, [apt("F1-04")]), { kind: "selection" });
  assert.deepEqual(keepScope(b, three), b, "a floor or the building stays as it is");
  assert.notEqual(selectionKey(three), selectionKey(after));
  assert.equal(selectionKey([room("F2-01", "b", "x")]), selectionKey([room("F2-01", "b", "y")]));
});

test("the words a design request puts into the chat box", () => {
  assert.equal(designRequest("F2-02", ["F2-02"]), "Please start a design task for F2-02.");
  assert.equal(designRequest("floor 3", ["F3-01", "F3-02", "F3-03"]), "Please start design tasks for the apartments of floor 3 that have no design yet (F3-01, F3-02 and F3-03).");
  assert.equal(designRequest("the building", []), "Please start design tasks for the apartments of the building that have no design yet.");
});

test("a ring while the mark rests on part of the scope; a dot when every apartment the line applies to is counted", () => {
  assert.equal(isPartial(rowOf("walk-through-rooms").counts), true, "9 of 21 counted");
  assert.equal(isPartial(rowOf("zoning-paths").counts), true, "6 of 18 it applies to");
  assert.equal(isPartial(rowOf("walk-through-rooms", G.one_valid).counts), false);
  assert.equal(isPartial({ apartments: 4, counted: 3, not_applicable: 1 }), false, "the one not counted does not apply");
  assert.equal(isPartial({ apartments: 7, counted: 0 }), false, "nothing counted: no mark at all");
});

test("a mark per apartment against the row's target (the dot's colour); the Check: bad when one design is not valid", () => {
  const fur = targetOf(rowOf("apartment-furniture-score"));
  assert.equal(apartmentMark(87.01, fur), "ok");
  assert.equal(apartmentMark(80, fur), "bad");
  assert.equal(apartmentMark(100, fur), "good");
  assert.equal(apartmentMark(null, fur), "none");
  assert.equal(apartmentMark(42, null), "none");
  const wet = targetOf(rowOf("wet-rooms-outside-wall"));
  assert.equal(apartmentMark(0, wet), "bad", "0 % against at least 100 % (factor 0.01)");
  assert.equal(apartmentMark(1, wet), "good");
  assert.ok(Math.abs(missBy(87.01, fur!) - 2.99) < 1e-9 && missBy(95, fur!) === 0);
  assert.ok(missBy(87.01, fur!) <= 90 * MARK_SLACK);
  assert.equal(checkMark(B.check!.counts), "bad");
  assert.equal(checkMark(G.one_valid.check!.counts), "good");
  assert.equal(checkMark(G.floor_3_nothing_designed.check!.counts), "none");
  // the row's mark is the worst counted apartment's (H093), unchanged
  assert.equal(rowMark(rowOf("apartment-furniture-score")).mark, "ok");
  assert.equal(rowMark(rowOf("apartment-furniture-score")).apartment, "F1-07");
});

test("the header counts lines, a mark drawn as a ring when one of its lines rests on part of the scope", () => {
  const h = headerMarks([{ mark: "bad", ring: true }, { mark: "bad", ring: false }, { mark: "good", ring: false }, { mark: "none", ring: false }]);
  assert.deepEqual(h.counts, { good: 1, ok: 0, bad: 2, none: 1 });
  assert.deepEqual(h.ring, { good: false, ok: false, bad: true, none: false });
});
