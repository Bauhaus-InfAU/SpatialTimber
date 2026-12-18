// The German of the tree of variants (src/texts/tree.ts; ui/TreeView.tsx, ui/VariantPreview.tsx, studio/tree.ts,
// studio/variantRecord.ts): English reads as it did, German says each sentence whole, the words follow the language
// shown at the moment they are read, and a variant's own name is said by its code while a typed name stays as typed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { setLang, textsIn } from "@spatialtimber/ui/lang";
import { TREE } from "../src/texts/tree";
import { said, setServerTables } from "../src/texts/server";
import { TREE_STEPS, compare, numbersLine } from "../src/studio/tree";
import type { Tree, TreeNode } from "../src/studio/tree";
import { recordRows } from "../src/studio/variantRecord";
import { TreeCompare, TreeView, variantName } from "../src/ui/TreeView";
import { VariantPreview } from "../src/ui/VariantPreview";

const node = (n: Partial<TreeNode> & { id: string; kind: TreeNode["kind"]; step: number; parent: string | null }): TreeNode => ({ auto: n.id, name: n.id, named: false, in_use: false, ...n });
const fill = { text: "Fill, 2 of 2", code: "variant.name.fill", params: { have: 2, total: 2 } };
const T: Tree = {
  current: "S1/R1",
  path: ["B1", "S1", "I1", "I3", "S1/R1"],
  brief: "b2",
  nodes: [
    node({ id: "B1", kind: "building", step: 1, parent: null, numbers: { subdivisions: 2 }, fixed: false }),
    node({ id: "S1", kind: "subdivision", step: 2, parent: "B1", building: "B1", numbers: { apartments: 2, designed: 2, key: "G1-1" }, recorded: { scores: { furnishable: 0.9, shape: 0.8, structure: null, total: 0.85, rank: 2, of: 12 } } }),
    node({ id: "I1", kind: "interiors", step: 3, parent: "S1", subdivision: "S1", designs: { A: "J1/A/A", B: "J1/B/A" }, auto: fill.text, name: fill.text, auto_code: fill, words: "the fill", words_code: { text: "the fill", code: "variant.by.fill", params: {} }, recorded: { numbers: { fit: 0.8, structure_p99: 0.845, timber_m3: 12.4 }, measures: {} } }),
    node({ id: "I2", kind: "interiors", step: 5, parent: "I1", subdivision: "S1", designs: { A: "J2/A/B", B: "J1/B/A" }, brief: { stamp: "b1", older: true }, auto: fill.text, auto_code: fill, name: "Fill, my own", named: true }),
    node({ id: "I3", kind: "interiors", step: 5, parent: "I1", subdivision: "S1", designs: { A: "J2/A/C", B: "J1/B/A" } }),
    node({ id: "S1/R1", kind: "structure", step: 5, parent: "I3", subdivision: "S1", run: "R1", numbers: { peak: 0.84, share: 0.3 }, by: { run: true } }),
  ].map((n) => ({ ...n, in_use: ["B1", "S1", "I1", "I3", "S1/R1"].includes(n.id) })),
};
const byId = (id: string) => T.nodes.find((n) => n.id === id)!;
const noop = () => {};
const has = (html: string, ...parts: string[]) => { for (const x of parts) assert.ok(html.includes(x), `"${x}" is not in: ${html}`); };

test("the tree's table: English as it read, German whole", () => {
  const en = textsIn(TREE, "en"), de = textsIn(TREE, "de");
  assert.deepEqual([1, 2, 3, 4, 5].map(en.column), ["Building", "Floor", "Apartments", "Walls", "Edits"]);
  assert.deepEqual([1, 2, 3, 4, 5].map(de.column), ["Gebäude", "Geschoss", "Wohnungen", "Wände", "Bearbeitungen"]);
  assert.equal(en.showTitle("I2", "the fill"), "Show I2 beside the tree, with its numbers against the variant in use (the fill)");
  assert.equal(en.showTitle("I2", null), "Show I2 beside the tree, with its numbers against the variant in use");
  assert.equal(de.showTitle("I2", "der Durchlauf"), "I2 neben dem Baum anzeigen, mit den Werten im Vergleich zur verwendeten Variante (der Durchlauf)");
  assert.equal(en.yourName("Fill, 2 of 2"), "Your name; its own: Fill, 2 of 2. Double-click to change it");
  assert.equal(en.differs(1, ["A"]), "The design differs in 1 apartment: A.");
  assert.equal(en.differs(2, ["A", "B"]), "The design differs in 2 apartments: A, B.");
  assert.equal(de.differs(1, ["A"]), "Der Entwurf unterscheidet sich in 1 Wohnung: A.");
  assert.equal(de.differs(2, ["A", "B"]), "Der Entwurf unterscheidet sich in 2 Wohnungen: A, B.");
  assert.equal(en.oneTicked("I2"), "I2 is ticked: tick a second one to compare the two.");
  assert.equal(en.subdivisions(1, false), "1 subdivision");
  assert.equal(en.subdivisions(2, true), "2 subdivisions, being changed");
  assert.equal(de.subdivisions(1, false), "1 Aufteilung");
  assert.equal(de.subdivisions(2, true), "2 Aufteilungen, wird geändert");
  assert.equal(en.share(0.84), "84\u202f%", "the tree's share keeps its narrow space in English");
  assert.equal(de.share(0.84), "84 %");
  assert.equal(en.pct(0.855), "86 %");
  assert.equal(en.two(0.845), (0.845).toFixed(2));
  assert.equal(de.two(0.84), "0,84");
  assert.equal(en.timberM3(1234.4), "1234 m³");
  assert.equal(en.rankOf(2, 12), "2 of 12");
  assert.equal(de.rankOf(2, 12), "2 von 12");
  assert.equal(en.rankOf(2, null), "2");
  assert.equal(en.madeBy("the fill"), "made by the fill");
  assert.equal(de.madeBy("der Durchlauf"), "Herkunft: der Durchlauf");
  // a variant the Run button made: the server's bare "by Run" is the page's own pair, and English does not say "by" twice
  assert.deepEqual([en.madeBy(en.byRun), de.madeBy(de.byRun)], ["made by Run", "Herkunft: über „Berechnen“"]);
  assert.equal(en.compareWith("S1/R1"), "Compare with S1/R1");
  assert.equal(de.idInUse("I3"), "I3, verwendet");
  assert.equal(de.byRun, "über „Berechnen“");
});

test("the tree's logic words follow the language shown at the moment they are read", () => {
  try {
    assert.deepEqual(TREE_STEPS.map((s) => s.name), ["Building", "Floor", "Apartments", "Walls", "Edits"]);
    assert.equal(numbersLine(T, byId("B1")), "2 subdivisions, being changed");
    assert.equal(numbersLine(T, byId("I2")), "2 of 2 designed · brief changed since");
    assert.equal(numbersLine(T, byId("S1/R1")), "highest 84\u202f% · 30\u202f% need not carry · by Run");
    assert.deepEqual(compare(T, "I2", "I3").rows.map((r) => r.label), ["Building", "Subdivision", "Option", "Apartments", "With a design", "Highest load", "Walls that need not carry"]);
    assert.deepEqual(recordRows(byId("S1")), [{ label: "Rank in Floor", value: "2 of 12" }, { label: "Total score", value: "85 %" }, { label: "Furnishable", value: "90 %" }, { label: "Shape", value: "80 %" }, { label: "Structure score", value: "not recorded" }]);
    assert.deepEqual(recordRows(byId("I1")).slice(0, 3), [{ label: "Program fit", value: "80 %" }, { label: "Structure, 99 %", value: (0.845).toFixed(2) }, { label: "Timber", value: "12 m³" }]);
    assert.deepEqual(recordRows({ ...byId("I1"), recorded: { numbers: { fit: null, structure_p99: null, timber_m3: null } } }).slice(0, 3).map((r) => r.value), ["-", "no run of these designs", "no run of these designs"]);
    setLang("de");
    assert.deepEqual(TREE_STEPS.map((s) => s.name), ["Gebäude", "Geschoss", "Wohnungen", "Wände", "Bearbeitungen"]);
    assert.equal(numbersLine(T, byId("B1")), "2 Aufteilungen, wird geändert");
    assert.equal(numbersLine(T, byId("I2")), "2 von 2 mit Entwurf · Vorgaben seither geändert");
    assert.equal(numbersLine(T, byId("S1/R1")), "höchste Ausnutzung 84 % · 30 % müssen nicht tragen · über „Berechnen“");
    assert.deepEqual(compare(T, "I2", "I3").rows.map((r) => r.label), ["Gebäude", "Aufteilung", "Variante", "Wohnungen", "Mit Entwurf", "Höchste Ausnutzung", "Wände, die nicht tragen müssen"]);
    assert.deepEqual(recordRows(byId("S1")), [{ label: "Rang in Geschoss", value: "2 von 12" }, { label: "Gesamtwert", value: "85 %" }, { label: "Möblierbarkeit", value: "90 %" }, { label: "Zuschnitt", value: "80 %" }, { label: "Punktzahl Tragwerk", value: "nicht erfasst" }]);
    assert.deepEqual(recordRows(byId("I1")).slice(0, 3), [{ label: "Programmerfüllung", value: "80 %" }, { label: "Tragwerk, 99 %", value: "0,85" }, { label: "Holz", value: "12 m³" }]);
    assert.ok(recordRows(byId("I3")).every((r) => r.value === "nicht erfasst"));
  } finally {
    setLang("en");
  }
  assert.equal(TREE_STEPS[1].name, "Floor");
});

test("the tree drawn: English as it read; in German a variant's own name by its code, a typed name as typed", () => {
  const stc = (l: string) => JSON.parse(readFileSync(new URL(`../../../../stc/src/stc/text/${l}.json`, import.meta.url), "utf8")) as { sentences: Record<string, string>; names: Record<string, Record<string, string>> };
  const en = stc("en"), de = stc("de");
  assert.ok(de.sentences["variant.name.fill"] && de.sentences["variant.by.fill"], "stc's tables have changed: pick other codes for this test");
  const draw = () => ({
    tree: renderToStaticMarkup(createElement(TreeView, { tree: T, error: null, focus: 1, busy: "I2", ticked: ["I2"], onTick: noop, onGoBack: noop, onRename: noop, onClose: noop })),
    failed: renderToStaticMarkup(createElement(TreeView, { tree: null, error: "no answer", focus: 0, busy: null, ticked: [], onTick: noop, onGoBack: noop, onRename: noop, onClose: noop })),
    one: renderToStaticMarkup(createElement(TreeCompare, { tree: T, ticked: ["I2"], rows: null, differ: null, onUntick: noop })),
    two: renderToStaticMarkup(createElement(TreeCompare, { tree: T, ticked: ["I1", "I3"], rows: compare(T, "I1", "I3").rows, differ: compare(T, "I1", "I3").differ, onUntick: noop })),
    picked: renderToStaticMarkup(createElement(VariantPreview, { tree: T, id: "I1", busy: null, onUse: noop, onClose: noop })),
    none: renderToStaticMarkup(createElement(VariantPreview, { tree: T, id: null, busy: null, onUse: noop, onClose: noop })),
  });
  const e = draw();
  has(e.tree, 'aria-label="The variants"', "<b>2</b> Floor", "going back ... · 2 of 2 designed", ">Fill, 2 of 2<", ">Fill, my own<");
  has(e.tree, 'title="Your name; its own: Fill, 2 of 2. Double-click to change it"', "with its numbers against the variant in use (the fill)");
  has(e.failed, "The variants could not be read: no answer");
  has(e.one, "In use: <b", "I2 is ticked: tick a second one to compare the two.");
  has(e.two, "Comparing two variants", 'title="Untick I1"', "The design differs in 1 apartment: A.");
  has(e.picked, "made by the fill", "Use this variant", "Compare with S1/R1", "<th>S1/R1, in use</th>", "<td>Program fit</td><td>80 %</td><td>not recorded</td>");
  has(e.none, "Click a variant in the tree to see it here");
  // A static render always reads English (ui's useLang answers "en" where there is no page), so the German of the drawn
  // tree is checked by its parts: the table above, and here the names and who made a variant as the components say them.
  setServerTables({ lang: "de", sentences: de.sentences, names: { ...en.names, ...de.names } });
  const sayDe = (text: string | null | undefined, code?: Parameters<typeof said>[1]) => said(text, code, "de");
  assert.equal(variantName(byId("I1"), sayDe), "Durchlauf, 2 von 2", "the own name by its code");
  assert.equal(variantName(byId("I2"), sayDe), "Fill, my own", "a typed name stays as typed");
  assert.equal(variantName(byId("I3"), sayDe), "I3", "a name without a code stays as sent");
  const t = textsIn(TREE, "de"), i1 = byId("I1"), i2 = byId("I2");
  assert.equal(t.yourName(sayDe(i2.auto, i2.auto_code)), "Ihr Name; der eigene: Durchlauf, 2 von 2. Doppelklick zum Ändern");
  assert.equal(t.madeBy(sayDe(i1.words, i1.words_code)), "Herkunft: der Durchlauf");
  assert.equal(t.showTitle("I1", sayDe(i1.words, i1.words_code)), "I1 neben dem Baum anzeigen, mit den Werten im Vergleich zur verwendeten Variante (der Durchlauf)");
});
