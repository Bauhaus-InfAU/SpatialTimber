// The canvas as the chat's context: selection by click (drill-down to a room, Shift adds), the chips attached by
// default (selection, the open sheet, open comments not yet sent), a removed chip, and the context JSON sent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildContext, chips, pick, removeChip } from "../src/studio/context";
import type { Comment, SelectionItem } from "../src/studio/contract";

const A = { apartment: "F2-03", room: null, design: "J7/F2-03/A" };
const hitA = { apartment: "F2-03", room: { key: "c", name: "living room" }, design: "J7/F2-03/A" };
const hitA2 = { apartment: "F2-03", room: { key: "d", name: "bedroom 2" }, design: "J7/F2-03/A" };
const hitB = { apartment: "F2-04", room: null, design: null };

test("a click selects the apartment, a second click the room, a third goes back", () => {
  let s: SelectionItem[] = pick([], hitA, false);
  assert.deepEqual(s, [A]);
  s = pick(s, hitA, false);
  assert.deepEqual(s, [{ ...A, room: { key: "c", name: "living room" } }]);
  assert.deepEqual(pick(s, hitA2, false), [{ ...A, room: { key: "d", name: "bedroom 2" } }]);
  assert.deepEqual(pick(s, hitA, false), [A]);
  assert.deepEqual(pick(s, hitB, false), [hitB]);
  assert.deepEqual(pick(s, null, false), []);
});

test("Shift adds and removes, and drills into a room keeping the others", () => {
  let s = pick([], hitB, true);
  s = pick(s, hitA, true);
  assert.deepEqual(s, [hitB, A]);
  s = pick(s, hitA, true);
  assert.deepEqual(s, [hitB, { ...A, room: hitA.room }]);
  s = pick(s, hitA2, true);
  assert.equal(s.length, 3);
  s = pick(s, hitA, true);
  assert.deepEqual(s.map((x) => x.room?.name ?? x.apartment), ["F2-04", "bedroom 2"]);
  assert.deepEqual(pick(s, hitB, true).map((x) => x.apartment), ["F2-03"]);
  assert.deepEqual(pick(s, null, true), s);
});

const comment = (id: string, over: Partial<Comment> = {}): Comment => ({
  id,
  text: `comment ${id}, a longer text that will be shortened on the chip`,
  created: "2026-10-17T10:00:00",
  subdivision: "S1",
  anchor: { x: 1, y: 1, floor: 1, apartment: "F2-03", room: null, design: null, outline_key: null },
  status: "open",
  sent_in: [],
  ...over,
});

test("chips: the selection, the open sheet and the open comments not yet sent", () => {
  const comments = [comment("C1"), comment("C2", { sent_in: [3] }), comment("C3", { status: "used", archived: true }), comment("C4")];
  const list = chips({ selection: [A, { ...A, apartment: "F2-04", room: { key: "d", name: "bedroom 2" } }], sheet: "J7", comments, excluded: new Set(), attached: new Set() });
  assert.deepEqual(list.map((c) => c.kind), ["selection", "selection", "sheet", "comment", "comment"]);
  assert.deepEqual(list.map((c) => c.label.split(" ")[0]), ["F2-03", "F2-04", "Design", "C1", "C4"]);
  assert.deepEqual([list[2].label, list[2].title], ["Design sheet J7", "The design sheet of J7 is open"], "named as the architect reads it (H084)");
  assert.equal(list[1].label, "F2-04 · bedroom 2");
  assert.ok(list[3].label.length < 40 && list[3].label.endsWith("…"));
  // a click on the pin of a sent comment attaches it
  const more = chips({ selection: [], sheet: null, comments, excluded: new Set(), attached: new Set(["C2"]) });
  assert.deepEqual(more.map((c) => c.key), ["comment:C1", "comment:C2", "comment:C4"]);
});

test("a removed chip leaves the context; the context JSON is what the chips show", () => {
  const comments = [comment("C1"), comment("C4")];
  let st = { selection: [A, hitB] as SelectionItem[], excluded: new Set<string>() as ReadonlySet<string>, attached: new Set<string>() as ReadonlySet<string> };
  const all = chips({ ...st, sheet: "J7", comments });
  st = removeChip(all.find((c) => c.key === "comment:C1")!, st);
  st = removeChip(all.find((c) => c.kind === "sheet")!, st);
  st = removeChip(all.find((c) => c.key === "sel:F2-04:")!, st);
  const left = chips({ ...st, sheet: "J7", comments });
  assert.deepEqual(buildContext("S2", left), {
    subdivision: "S2",
    selection: [{ apartment: "F2-03", room: null, design: "J7/F2-03/A" }],
    comments: ["C4"],
    sheet: null,
  });
  assert.deepEqual(buildContext("S2", chips({ selection: [hitA], sheet: "J9", comments: [], excluded: new Set(), attached: new Set() })), {
    subdivision: "S2",
    selection: [{ apartment: "F2-03", room: { key: "c", name: "living room" }, design: "J7/F2-03/A" }],
    comments: [],
    sheet: "J9",
  });
});

test("chips of every kind (H063): a comment with a sketch carries its mark, an archived one goes again by a click, documents join the context", async () => {
  const { attachDoc, refreshChips, researchChip, uploadChip, withDocuments, reading } = await import("../src/studio/documents");
  const sketch = { floor: 1, strokes: [[[0, 0], [1, 1]]] as [number, number][][], resolved: { floor: 1, outside: 0, apartments: [{ id: "F2-03", share: 1, encloses: false, design: null, rooms: [{ key: "c", name: "living room", crossed: true, enclosed: false }] }] } };
  const comments = [comment("C1", { text: "", sketch }), comment("C2", { text: "wider", sketch }), comment("C3", { status: "used", archived: true })];
  const list = chips({ selection: [A], sheet: null, comments, excluded: new Set(), attached: new Set(["C3"]) });
  assert.deepEqual(list.map((c) => c.key), ["sel:F2-03:", "comment:C1", "comment:C2", "comment:C3"]);
  const c1 = list[1];
  assert.ok(c1.kind === "comment" && c1.sketch === true && c1.label === "C1 sketch F2-03", c1.label);
  assert.ok(c1.title.includes("Sketch across F2-03 (living room)"));
  assert.ok(list[2].kind === "comment" && list[2].label === "C2 wider" && list[2].sketch === true);
  assert.ok(list[3].kind === "comment" && !list[3].sketch);
  const base = buildContext("S1", list);
  assert.deepEqual(base, { subdivision: "S1", selection: [A], comments: ["C1", "C2", "C3"], sheet: null });
  // documents: an upload while read, ready, failed; research; attached once
  let docs = attachDoc([], uploadChip({ id: "U1", name: "plan.pdf", kind: "pdf", size: 10, added: "", status: "reading" }));
  docs = attachDoc(docs, uploadChip({ id: "U2", name: "x.png", kind: "picture", size: 10, added: "", status: "failed", problems: ["broken"] }));
  docs = attachDoc(docs, researchChip({ id: "J9", title: "Bedroom widths", created: "" }));
  docs = attachDoc(docs, researchChip({ id: "J9", title: "Bedroom widths", created: "" }));
  assert.equal(docs.length, 3);
  assert.ok(reading(docs));
  assert.deepEqual(withDocuments(base, docs), { ...base, research: ["J9"] });
  docs = refreshChips(docs, [{ id: "U1", name: "plan.pdf", kind: "pdf", size: 10, added: "", status: "ready", pages: 3 }]);
  assert.ok(!reading(docs));
  assert.deepEqual(withDocuments(base, docs), { ...base, uploads: ["U1"], research: ["J9"] });
  assert.equal(docs[0].title, "plan.pdf (PDF, 3 pages)");
  assert.deepEqual(withDocuments(base, []), base);
});
