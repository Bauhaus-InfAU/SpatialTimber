// What a variant was worth when it was made (H294; src/studio/variantRecord.ts, the server's `variant_record`): the page
// records the numbers it shows for the interiors in use once the building's measures are complete, a subdivision's
// step-2 scores when it is chosen; the preview beside the tree shows them, and "not recorded" for a variant made before.
import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { setLang } from "@spatialtimber/ui/lang";
import { interiorRecord, recordRows, recordedWords, subdivisionScores } from "../src/studio/variantRecord";
import { RECORDED_MEASURES as MAIN_MEASURES } from "../src/studio/perfPanel";
import type { IndicatorFacts } from "../src/studio/perfPanel";
import { headlineSource, panelView, sourceWords } from "../src/studio/perfView";
import type { PerfAnswer } from "../src/studio/perf";
import type { OptionScore } from "../src/building/ranking";
import type { Tree, TreeNode } from "../src/studio/tree";
import { VariantPreview } from "../src/ui/VariantPreview";
import { LOAD } from "./fixtures/load";

const facts: IndicatorFacts = {
  drawn: { "1r": 3, "2r": 3, "3r": 1, "4r": 2, "5r": 1 },
  goal: [{ name: "1r", share: 30 }, { name: "2r", share: 30 }, { name: "3r", share: 10 }, { name: "4r", share: 20 }, { name: "5r", share: 10 }],
  check: { counted: 10, valid: 10, apartments: 10 },
  structure: { stage: "after walls left out", load: LOAD, p99: 0.55, wallM: 809.4, removedM: 142.5, interiorM: 381, current: true },
};
// the building's answer of a copy of the architect's project (tests/fixtures/perf/rows.json, S2: the four main measures in it)
const B = (JSON.parse(readFileSync(new URL("./fixtures/perf/rows.json", import.meta.url), "utf8")) as { building: PerfAnswer }).building;
const perf = (over: Partial<PerfAnswer> = {}): PerfAnswer => ({ ...B, ...over });

test("the interiors' numbers once the building's measures are complete, with the words the panel shows; the structure only from a run of these designs", () => {
  const r = interiorRecord(facts, perf(), "S2")!;
  assert.deepEqual(r.numbers, { fit: 1, structure_p99: 0.55, structure_avg: 0.1594, structure_spots: 1, structure_over_m2: 0.7813, structure_over_wall_m: 0, timber_m3: 339.9 });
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
  assert.deepEqual(old.numbers, { fit: 1, structure_p99: null, structure_avg: null, structure_spots: null, structure_over_m2: null, structure_over_wall_m: null, timber_m3: null }, "an outdated run is not these designs'");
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
  assert.ok(html.includes("<td>Structure</td><td>99 of 100 places below 55 %</td><td>not recorded</td>"), "a record made before the averages were kept says what it has");
  assert.ok(html.includes("<td>Above the limit</td><td>not recorded</td>"), "and never a number it has not");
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

test("a recorded measure's headline is worded when it is shown, in the language shown then; a record made before shows its sentence as it is", () => {
  const v = (l: "en" | "de") => { setLang(l); const p = panelView(B, { main: MAIN_MEASURES }); return Object.fromEntries([...p.rows, ...p.more].map((x) => [x.id, x.headline])); };
  try {
    for (const [at, other] of [["de", "en"], ["en", "de"]] as const) {
      setLang(at);
      // recorded on a page in `at`, sent to the server and read back (JSON), shown on a page in `other`
      const rec = JSON.parse(JSON.stringify(interiorRecord(facts, perf(), "S2")!)) as NonNullable<ReturnType<typeof interiorRecord>>;
      const here = v(at);
      const there = v(other);
      const n = node({ id: "I1", kind: "interiors", parent: "S1", recorded: rec });
      for (const id of MAIN_MEASURES) {
        assert.ok(rec.measures![id].source, `${id}: the record keeps what the headline is worded from`);
        assert.equal(rec.measures![id].words, here[id].slice(0, 120), `${id}: and the sentence as shown at the recording (${at})`);
        assert.notEqual(here[id], there[id], `${id}: the two languages word it differently`);
        setLang(other);
        assert.equal(recordedWords(rec.measures![id]), there[id].slice(0, 120), `${id}: recorded in ${at}, shown in ${other}: the panel's own words of ${other}`);
        setLang(at);
        assert.equal(recordedWords(rec.measures![id]), here[id].slice(0, 120), `${id}: and in ${at} as it was`);
      }
      setLang(other);
      const rows = recordRows(n).slice(4).map((r) => r.value);
      assert.deepEqual(rows, MAIN_MEASURES.map((id) => there[id].slice(0, 120)), "the preview's rows say it in the language shown");
    }
    // a record made before: only the sentence, shown as it is in either language
    const old = { value: 39, words: "39 of 61 rooms dark" };
    for (const l of ["en", "de"] as const) {
      setLang(l);
      assert.equal(recordedWords(old), "39 of 61 rooms dark");
      assert.equal(recordRows(node({ id: "I1", kind: "interiors", parent: "S1", recorded: { measures: { "daylight-depth": old } } }))[4].value, "39 of 61 rooms dark");
    }
    // a source of a form this page does not know, or none and no words
    setLang("de");
    assert.equal(recordedWords({ words: "as recorded", source: { kind: "later" } as never }), "as recorded");
    assert.equal(recordedWords({ words: "as recorded", source: { kind: "units" } as never }), "as recorded", "a broken source: the sentence as recorded");
    assert.equal(recordedWords({ words: null }), null);
    // the server's own coded headline (the Shafts line) is kept by its codes
    const codes = [{ text: "8 shafts for 20 apartments", code: "x.none", params: {} }];
    const shafts = headlineSource({ headline: "8 shafts for 20 apartments", headline_codes: codes } as never, null, null);
    assert.deepEqual(shafts, { kind: "coded", text: "8 shafts for 20 apartments", codes });
    assert.equal(sourceWords(shafts!), "8 shafts for 20 apartments");
  } finally {
    setLang("en");
  }
});
