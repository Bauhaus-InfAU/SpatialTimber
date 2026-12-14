// What a variant was worth when it was made (H294; src/studio/variantRecord.ts, the server's `variant_record`): the page
// records the numbers it shows for the interiors in use once the building's measures are complete, a subdivision's
// step-2 scores when it is chosen; the preview beside the tree shows them, and "not recorded" for a variant made before.
import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { interiorRecord, recordRows, subdivisionScores } from "../src/studio/variantRecord";
import { RECORDED_MEASURES as MAIN_MEASURES } from "../src/studio/perfPanel";
import type { IndicatorFacts } from "../src/studio/perfPanel";
import { panelView } from "../src/studio/perfView";
import type { PerfAnswer } from "../src/studio/perf";
import type { OptionScore } from "../src/building/ranking";
import type { Tree, TreeNode } from "../src/studio/tree";
import { VariantPreview } from "../src/ui/VariantPreview";

const facts: IndicatorFacts = {
  drawn: { "1r": 3, "2r": 3, "3r": 1, "4r": 2, "5r": 1 },
  goal: [{ name: "1r", share: 30 }, { name: "2r", share: 30 }, { name: "3r", share: 10 }, { name: "4r", share: 20 }, { name: "5r", share: 10 }],
  check: { counted: 10, valid: 10, apartments: 10 },
  structure: { stage: "after walls left out", p99: 0.55, wallM: 809.4, removedM: 142.5, interiorM: 381, current: true },
};
// the building's answer of a copy of the architect's project (tests/fixtures/perf/rows.json, S2: the four main measures in it)
const B = (JSON.parse(readFileSync(new URL("./fixtures/perf/rows.json", import.meta.url), "utf8")) as { building: PerfAnswer }).building;
const perf = (over: Partial<PerfAnswer> = {}): PerfAnswer => ({ ...B, ...over });

test("the interiors' numbers once the building's measures are complete, with the words the panel shows; the structure only from a run of these designs", () => {
  const r = interiorRecord(facts, perf(), "S2")!;
  assert.deepEqual(r.numbers, { fit: 1, structure_p99: 0.55, timber_m3: 339.9 });
  assert.deepEqual(Object.keys(r.measures!).sort(), [...MAIN_MEASURES].sort(), "the four main measures, nothing else");
  const v = panelView(B, { main: MAIN_MEASURES });
  for (const id of MAIN_MEASURES) {
    const h = [...v.rows, ...v.more].find((x) => x.id === id)!.headline;
    assert.equal(r.measures![id].words, h.slice(0, 120), `${id}: the panel's headline`);
    assert.notEqual(r.measures![id].words, B.rows.find((x) => x.id === id)!.note, `${id}: not the row's note`);
  }
  assert.equal(interiorRecord(facts, perf({ computing: 2 }), "S2"), null, "values still computed: not yet");
  assert.equal(interiorRecord(facts, perf({ stale: 1 }), "S2"), null);
  assert.equal(interiorRecord(facts, perf({ scope: { ...B.scope, kind: "floor" } }), "S2"), null, "a floor is not the building");
  assert.equal(interiorRecord(facts, perf(), "S1"), null, "another subdivision's answer");
  assert.equal(interiorRecord(facts, null, "S2"), null);
  const old = interiorRecord({ ...facts, structure: { ...facts.structure!, current: false } }, perf(), "S2")!;
  assert.deepEqual(old.numbers, { fit: 1, structure_p99: null, timber_m3: null }, "an outdated run is not these designs'");
});

const node = (n: Partial<TreeNode> & { id: string; kind: TreeNode["kind"] }): TreeNode => ({ step: 3, parent: null, auto: n.id, name: n.id, named: false, in_use: false, ...n });

test("a subdivision's step-2 scores as Floor ranked it", () => {
  const o = { index: 0, her: { combo: 0, rank: 1, score: 1 }, apartments: 21, furnishable: { available: true, apartments: 21, yes: 19, maybe: 2, none: 0, share: 0.9, not_yes: [] }, shape: { value: 0.8, parts: null, weakest: null }, structure: { state: "pending", value: null, queue: 1 }, total: 0.85, rank: 2 } as OptionScore;
  assert.deepEqual(subdivisionScores(o, 12), { furnishable: 0.9, shape: 0.8, structure: null, total: 0.85, rank: 2, of: 12 });
  assert.equal(subdivisionScores(undefined, 12), null);
});

test("the preview: the numbers recorded against the variant in use; a variant made before says not recorded; who made it in words", () => {
  const rec = { numbers: { fit: 0.97, structure_p99: 0.55, timber_m3: 340 }, measures: { "daylight-depth": { value: 39, words: "39 of 61 rooms dark" } } };
  const t: Tree = {
    nodes: [
      node({ id: "S1", kind: "subdivision", step: 2, recorded: { scores: { furnishable: 0.9, shape: 0.8, structure: null, total: 0.85, rank: 2, of: 12 } } }),
      node({ id: "I1", kind: "interiors", parent: "S1", designs: { A: "J1/A/A" }, words: "the fill (F1)", recorded: rec }),
      node({ id: "I2", kind: "interiors", parent: "I1", designs: { A: "J2/A/A" }, words: "by hand (J2)", in_use: true }),
    ],
    current: "I2",
    path: ["S1", "I1", "I2"],
    brief: null,
  };
  const html = renderToStaticMarkup(createElement(VariantPreview, { tree: t, id: "I1", busy: null, onUse: () => {}, onClose: () => {} }));
  assert.ok(html.includes("made by the fill (F1)"));
  assert.ok(html.includes("<td>Program fit</td><td>97 %</td><td>not recorded</td>"), "its own numbers against the variant in use, made before");
  assert.ok(html.includes("<td>Timber</td><td>340 m³</td>"));
  assert.ok(html.includes("<td>Daylight</td><td>39 of 61 rooms dark</td>"));
  assert.deepEqual(recordRows(t.nodes[0]).map((r) => r.value), ["2 of 12", "85 %", "90 %", "80 %", "not recorded"]);
  assert.ok(recordRows(t.nodes[2]).every((r) => r.value === "not recorded"), "a variant without a record");
  assert.deepEqual(recordRows(node({ id: "B1", kind: "building", step: 1 })), []);
  // the variant in use a structure run of I1: its numbers are I1's
  const withRun: Tree = { ...t, nodes: [...t.nodes, node({ id: "S1/R1", kind: "structure", step: 4, parent: "I1", in_use: true })], current: "S1/R1" };
  const vs = renderToStaticMarkup(createElement(VariantPreview, { tree: withRun, id: "I2", busy: null, onUse: () => {}, onClose: () => {} }));
  assert.ok(vs.includes("<td>Program fit</td><td>not recorded</td><td>97 %</td>"), "the run in use compared by its interiors' record");
});
