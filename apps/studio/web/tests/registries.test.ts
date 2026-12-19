// The page's registries of the studio's parts (EXTEND.md 3.4, E0; T018 H107; studio/registries.ts): the example part
// (tests/examplePart.tsx) brings a canvas layer, a chip and a sheet block through them alone; a part never takes over
// another's tool or key; a part that throws draws nothing and adds nothing while the rest goes on; the plan flags
// beside the check (the sheet, the designs list, the edit bar), and the cards of the parts in the chat.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ReactElement } from "react";
import { clickRow, designRows } from "../src/studio/apartment";
import { buildContext, chips, removeChip } from "../src/studio/context";
import type { AptDesigns, JobSheet, SelectionItem, SheetPlan } from "../src/studio/contract";
import { answeredView, askedView } from "../src/studio/editor/check";
import type { StateAnswer } from "../src/studio/editor/check";
import { barTools, hiddenApartments, selectLayers, selectPointer, toolForKey } from "../src/studio/layers";
import type { CanvasLayer, LayerPointer, LayerView } from "../src/studio/layers";
import { normChat, partCardOf } from "../src/studio/normalize";
import { badFlags, normPlanFlags } from "../src/studio/planFlags";
import {
  MAX_CHIPS, guardLayer, onPartsChanged, partChipRemoved, partChips, partLayers, partProblems, partSheetBlocks, partTool, takenParts,
} from "../src/studio/registries";
import type { PagePart, SheetBlockView } from "../src/studio/registries";
import { PAGE_PARTS } from "../src/parts/index";
import { CANVAS_LAYERS } from "../src/ui/canvasLayers";
import { partCardDone } from "../src/ui/PartCard";
import { examplePart, exampleLayer, exampleState } from "./examplePart";

// the studio's own layers (the parts' layers come after them: the structure part, T022 H226)
const OWN = CANVAS_LAYERS.filter((l) => !l.tool.startsWith("part:"));
const view = (over: Partial<LayerView> = {}): LayerView =>
  ({ worldOf: () => ({ x: 1, y: 1 }), u: (px: number) => px / 100, selection: [], tool: "select", ...over }) as unknown as LayerView;
const pointer: LayerPointer = { clientX: 5, clientY: 5, button: 0, shiftKey: false, preventDefault: () => undefined };
const apt = (a: string): SelectionItem => ({ apartment: a, room: null, design: null });

test("the studio ships one part, structure (T022 H226): the canvas has its own eight layers (the daylight gradient, H152; the windows, H153; the measure's colours, IN95 H329; a compliance table of the chat; the always-on mark of an interior that does not comply) and the part's one layer after them", () => {
  assert.deepEqual(PAGE_PARTS.map((p) => p.name), ["structure"]);
  assert.equal(OWN.length, 8);
  assert.equal(CANVAS_LAYERS.length, 9);
  assert.deepEqual(CANVAS_LAYERS.slice(0, 8), OWN);
  assert.deepEqual(OWN.map((l) => l.tool), ["sketch", "windows", "plan", "perf", "comply", "fails", "measurepaint", "daylight"]);
  assert.deepEqual(partLayers(PAGE_PARTS, OWN).map((l) => l.tool), ["part:structure"]);
  assert.equal(CANVAS_LAYERS[8].tool, "part:structure");
  assert.deepEqual(partLayers([], OWN), []);
  assert.deepEqual(partProblems(PAGE_PARTS, OWN), []);
});

test("the example part's layer comes after the studio's own, lives in Select, guarded, with a tool of its own", () => {
  exampleState.reset();
  assert.deepEqual(partProblems([examplePart], OWN), []);
  const layers = partLayers([examplePart], OWN);
  assert.equal(layers.length, 1);
  assert.equal(layers[0].tool, "part:example_part");
  assert.notEqual(layers[0], exampleLayer, "a guarded copy");
  const all = [...OWN, ...layers];
  assert.deepEqual(selectLayers(all).map((l) => l.tool), ["windows", "plan", "perf", "comply", "fails", "measurepaint", "daylight", "part:example_part"], "the studio's layers get Select's events first");
  assert.deepEqual(barTools(all), [], "no tool on the bar");
  // a click on a mark selects it and is used; elsewhere it is not
  exampleState.set([{ id: "M1", apartment: "F1-02", words: "quiet side", at: [1, 1] }]);
  assert.equal(layers[0].onPointerDown!(pointer, view()), true);
  assert.equal(exampleState.selected, "M1");
  assert.equal(layers[0].onPointerDown!(pointer, view({ worldOf: () => ({ x: 9, y: 9 }) })), false);
  const drawn = layers[0].render!(view()) as { svg: ReactElement<{ children: unknown[] }> };
  assert.equal((drawn.svg.props.children as unknown[]).length, 1);
});

test("a part never takes over a tool or a key; problems in words", () => {
  const steal = (over: Partial<CanvasLayer>): PagePart => ({ name: "thief", layers: [{ tool: partTool("thief"), key: "", label: "x", title: "x", enabled: true, ...over }] });
  assert.deepEqual(partLayers([steal({ tool: "sketch" })], OWN), []);
  assert.deepEqual(partLayers([steal({ tool: "part:example_part" })], OWN), [], "another part's tool");
  for (const key of ["v", "C", "s"]) assert.deepEqual(partLayers([steal({ key })], OWN), [], key);
  const two: PagePart[] = [steal({ key: "w" }), { name: "other", layers: [{ tool: "part:other", key: "W", label: "o", title: "o", enabled: true }] }];
  assert.deepEqual(partLayers(two, OWN).map((l) => l.tool), ["part:thief"], "the second W is left out");
  assert.equal(toolForKey([...OWN, ...partLayers(two, OWN)], { key: "w", ctrlKey: false, metaKey: false }), "part:thief");
  const probs = partProblems([steal({ tool: "sketch" }), steal({ key: "v" }), { name: "Bad Name" }, { name: "x", sheetBlocks: [{ id: "", where: "job", render: () => null }] }], OWN);
  assert.ok(probs.some((p) => p === "the part thief: a layer's tool must be part:thief (not sketch)"), probs.join("\n"));
  assert.ok(probs.some((p) => p === "the part thief is named twice"));
  assert.ok(probs.some((p) => p === "the part thief: the key V is taken"));
  assert.ok(probs.some((p) => p.startsWith('a part needs a name such as windows (not "Bad Name")')));
  assert.ok(probs.some((p) => p.startsWith("the part x: a sheet block needs an id of its own")));
  assert.deepEqual(takenParts([{ name: "a" }, { name: "a" }, { name: "B" }]).map((p) => p.name), ["a"]);
});

test("a part's layer that throws draws nothing and uses nothing; the canvas goes on", () => {
  const boom = () => {
    throw new Error("broken");
  };
  const broken: CanvasLayer = { tool: "part:broken", key: "", label: "b", title: "b", enabled: true, inSelect: true, onPointerDown: boom, onKey: boom, render: boom, hidden: boom, onSelectClick: boom };
  const g = guardLayer("broken", broken);
  const prev = console.warn;
  console.warn = () => undefined;
  try {
    assert.equal(g.onPointerDown!(pointer, view()), false);
    assert.equal(g.render!(view()), null);
    assert.equal(g.onSelectClick!(null, view()), false);
    assert.deepEqual([...hiddenApartments([g], view())], []);
    assert.equal(selectPointer([g, ...partLayers([examplePart], OWN)], "onPointerDown", pointer, view()), true, "the next layer still gets the event");
  } finally {
    console.warn = prev;
  }
});

test("the example part's chip goes with the message with its sentence; its cross leaves it out and tells the part", () => {
  exampleState.reset();
  exampleState.set([{ id: "M1", apartment: "F1-02", words: "quiet side", at: [1, 1] }]);
  let heard = 0;
  const stop = onPartsChanged(() => heard++);
  exampleState.select("M1");
  stop();
  assert.equal(heard, 1, "the chat is told to make the chips again");
  const input = { subdivision: "S1", selection: [apt("F1-02")] };
  const pc = partChips([examplePart], input);
  assert.deepEqual(pc, [{ key: "part:example_part:M1", kind: "part", label: "M1 · quiet side", title: "The mark M1 on F1-02", part: "example_part", partKey: "M1", words: "the mark M1 on F1-02: quiet side" }]);
  assert.deepEqual(partChips([examplePart], { subdivision: "S1", selection: [apt("F1-03")] }), [], "another apartment selected");
  const list = chips({ selection: input.selection, sheet: null, comments: [], excluded: new Set(), attached: new Set(), parts: pc });
  assert.deepEqual(list.map((c) => c.kind), ["selection", "part"]);
  assert.deepEqual(buildContext("S1", list), { subdivision: "S1", selection: [apt("F1-02")], comments: [], sheet: null, parts: [{ part: "example_part", key: "M1", words: "the mark M1 on F1-02: quiet side" }] });
  assert.deepEqual(buildContext("S1", list.slice(0, 1)), { subdivision: "S1", selection: [apt("F1-02")], comments: [], sheet: null }, "no parts key without part chips");
  const removed = removeChip(list[1], { selection: input.selection, excluded: new Set(), attached: new Set() });
  assert.ok(removed.excluded.has("part:example_part:M1"));
  assert.deepEqual(partChips([examplePart], input, removed.excluded), []);
  partChipRemoved([examplePart], pc[0]);
  assert.equal(exampleState.selected, null, "the part deselected its mark");
});

test("chips of a part are cleaned and cut; a part whose chips throw adds none", () => {
  const prev = console.warn;
  console.warn = () => undefined;
  try {
    const many: PagePart = { name: "many", chips: () => Array.from({ length: 30 }, (_, i) => ({ key: `k${i}`, label: "", words: `line\n ${i}` })).concat([{ key: "k0", label: "dup", words: "x" }, { key: "", label: "no key", words: "x" }, { key: "nw", label: "no words", words: " " }]) };
    const out = partChips([many], { subdivision: null, selection: [] });
    assert.equal(out.length, MAX_CHIPS);
    assert.equal(out[0].words, "line 0");
    assert.equal(out[0].label, "k0");
    const broken: PagePart = { name: "broken", chips: () => { throw new Error("no"); } };
    assert.deepEqual(partChips([broken, many], { subdivision: null, selection: [] }).length, MAX_CHIPS);
  } finally {
    console.warn = prev;
  }
});

test("the example part's sheet block shows in a plan's details of a marked apartment only", () => {
  exampleState.reset();
  exampleState.set([{ id: "M1", apartment: "F1-02", words: "quiet side", at: [1, 1] }]);
  const v = (apartment: string | null): SheetBlockView => ({ sheet: {} as JobSheet, job: null, plan: apartment ? ({ proposal: `J1/${apartment}/A`, apartment } as SheetPlan) : null, folder: "/p" });
  const b = partSheetBlocks([examplePart], "plan", v("F1-02"));
  assert.deepEqual(b.map((x) => [x.key, x.part, x.title]), [["example_part:marks", "example_part", "Marks"]]);
  assert.deepEqual(partSheetBlocks([examplePart], "plan", v("F1-03")), []);
  assert.deepEqual(partSheetBlocks([examplePart], "job", v(null)), [], "it has no block for the task");
  const prev = console.warn;
  console.warn = () => undefined;
  try {
    const broken: PagePart = { name: "broken", sheetBlocks: [{ id: "b", where: "plan", render: () => { throw new Error("no"); } }] };
    assert.deepEqual(partSheetBlocks([broken, examplePart], "plan", v("F1-02")).map((x) => x.part), ["example_part"]);
  } finally {
    console.warn = prev;
  }
});

test("plan flags: cleaned, in the designs list and the edit card, never touching the check", () => {
  const raw = [{ part: "example_part", words: " example: F1-02 is marked ", tone: "bad" }, { part: "w", words: "rooms without a window: Bedroom 2", tone: "info" }, { words: "x", tone: "loud" }, { words: "" }, 7, null];
  const flags = normPlanFlags(raw);
  assert.deepEqual(flags, [
    { part: "example_part", words: "example: F1-02 is marked", tone: "bad" },
    { part: "w", words: "rooms without a window: Bedroom 2", tone: "info" },
    { part: "", words: "x", tone: "bad" },
  ]);
  assert.equal(badFlags(flags), 2);
  assert.deepEqual(normPlanFlags(undefined), []);
  const d = { accepted: null, designs: [{ id: "J1/F1-02/A", job: "J1", letter: "A", variant: "J1-A", accepted: false, valid: true, plan_flags: raw }, { id: "J2/F1-02/A", job: "J2", letter: "A", variant: "J2-A", accepted: false, valid: true }] } as unknown as AptDesigns;
  const rows = designRows(d, null, "F1-02");
  assert.deepEqual(rows[0].flags, flags);
  assert.deepEqual(rows[1].flags, []);
  assert.deepEqual(clickRow(d, "F1-02", "J1/F1-02/A").sheet, { job: "J1", proposal: "J1/F1-02/A" }, "a row behaves as before");
  const a = (over: Partial<StateAnswer>): StateAnswer => ({ seq: 2, state: "done", check: { valid: true, target_met: true, failed: [] }, bar: {}, plan_problems: [], error: null, ...over });
  const v = answeredView(askedView(null, 2), a({ plan_flags: raw }), 2)!.view;
  assert.deepEqual(v.flags, flags);
  assert.deepEqual(v.check, { valid: true, target_met: true, failed: [] });
  assert.deepEqual(askedView(v, 3).flags, flags, "kept while the next step is checked");
  assert.equal("flags" in answeredView(null, a({}), 2)!.view, false, "no key without flags");
});

test("a card of a part: read from chat_state under its turn, its closed words", () => {
  const raw = { id: "O1", type: "part", part: "example_part", turn: 1, title: "Mark F1-04", text: "\"south light\" on F1-04", actions: [{ key: "apply", label: "Mark it" }, { label: "no key" }], state: "open", picture_url: "/api/studio/card_picture?folder=x&card=O1&key=picture", acted: null, problem: null };
  const c = partCardOf(raw)!;
  assert.deepEqual(c.actions, [{ key: "apply", label: "Mark it" }]);
  assert.equal(c.state, "open");
  assert.equal(partCardOf({ id: "O1" }), null);
  const chat = normChat({ turns: [{ n: 1, at: "2026-10-21T10:00:00", user: "w", state: "done", cards: [{ type: "part", id: "O1", part: "example_part", part_card: raw }, { type: "part", id: "O2" }] }] }, "/p");
  assert.deepEqual(chat.turns[0].parts!.map((x) => x.id), ["O1"]);
  assert.equal(partCardDone({ ...c, state: "done", acted: { action: "apply", label: "Mark it", at: "t", words: "M2 on F1-04" } }), "Mark it: M2 on F1-04");
  assert.equal(partCardDone({ ...c, state: "done", acted: { action: "apply", label: "Mark it", at: "t", words: null } }), "Mark it: done.");
  assert.equal(partCardDone({ ...c, state: "dismissed" }), "Not now.");
});
