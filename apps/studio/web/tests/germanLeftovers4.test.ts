// The German leftovers, fourth round: the rules of the regulations the studio holds (the compliance table, the cards of
// the criteria and of the mix), the Check tab's list of what fails in plain sentences, the legend chip of a measure on
// the plan and the units on its ramp. The answers are the server's own (tests/fixtures/german_leftovers4.json, written
// and held by the server's test `tests/unit/test_words.py`); the German is stc's table as it stands.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { setLang } from "@spatialtimber/ui/lang";
import { setServerTables } from "../src/texts/server";
import type { Code } from "../src/texts/server";
import { failureLines } from "../src/studio/sheet";
import { complianceOf, ruleSource, ruleWhy } from "../src/studio/compliance";
import { complyLegend, complyPaint } from "../src/studio/complyMarks";
import { changeCardOf } from "../src/studio/changeCommands";
import { documentSaid, ruleNoSaid } from "../src/texts/titles";
import { legendSaid, tagWords } from "../src/studio/perfOverlay";
import { endsOf } from "../src/studio/perfBrush";
import { unitValueWords } from "../src/studio/perfHist";
import { unitSaid } from "../src/texts/performance";
import type { PerfUnits } from "../src/studio/contract";
import { ComplianceCardView } from "../src/ui/ComplianceCard";
import { ChangeCardView } from "../src/ui/ChangeCards";

type Tables = { sentences: Record<string, string>; names: Record<string, Record<string, string>> };
const read = <T,>(rel: string): T => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8")) as T;
const stc = (l: string) => read<Tables>(`../../../../stc/src/stc/text/${l}.json`);
type Fx = {
  check: { failures: string[]; failures_codes: Code[][] };
  cards: Record<string, unknown>[];
  changes: Record<string, unknown>[];
  legends: { line: string; title: string; legend: string; legend_code: Code }[];
  bands: NonNullable<PerfUnits["bands"]>;
  jogs: PerfUnits; sleep: PerfUnits; halls: PerfUnits;
};
const FX = read<Fx>("./fixtures/german_leftovers4.json");
const TITLES = { "daylight-depth": "Dark area", "room-elongation": "Room proportions", "room-corners": "Simple room shapes" };

const german = <R,>(f: () => R): R => {
  setServerTables({ lang: "de", sentences: stc("de").sentences, names: stc("de").names, english: { measureline: TITLES } });
  setLang("de");
  try {
    return f();
  } finally {
    setLang("en");
  }
};

test("the compliance table of a held regulation: every rule, why one is not checked, the rule's number and the document", () => {
  const [bavaria, berlin, own] = FX.cards.map((c) => complianceOf(c)!);
  // English: as sent
  for (const c of [bavaria, berlin, own]) for (const r of c.rules) assert.equal(ruleSource(r), r.source);
  assert.equal(documentSaid(bavaria.document), "WFB 2023 (Bavaria), BayMBl. 2023 Nr. 206");
  assert.equal(ruleNoSaid("12.3 (3), bedrooms"), "12.3 (3), bedrooms");
  const en = renderToStaticMarkup(createElement(ComplianceCardView, { card: bavaria }));
  assert.match(en, /Binding: New apartments are barrier-free to DIN 18040-2/);
  german(() => {
    assert.equal(ruleSource(bavaria.rules[0]), "Muss: Schlaf- und Kinderzimmer sind keine Durchgangszimmer; kein Raum ist nur durch eines von ihnen erreichbar");
    assert.equal(bavaria.rules.filter((r) => ruleSource(r) === r.source).length, 0, "no rule stays English");
    assert.equal(berlin.rules.filter((r) => ruleSource(r) === r.source).length, 0);
    assert.equal(ruleSource(berlin.rules[1]), "Muss: Geförderte Wohnfläche höchstens 42,5 m² bei einem Zimmer, 56,5 m² bei zwei, 72,5 m² bei drei, 84,5 m² bei vier und 95,5 m² bei fünf Zimmern");
    assert.deepEqual(bavaria.rules.filter((r) => !r.checkable).map(ruleWhy), [
      "noch nicht geprüft, weil das Design Studio einen Laubengang nicht von einer anderen Fassade unterscheidet",
      "noch nicht geprüft, weil das Design Studio keine Prüfung nach DIN 18040-2 hat (Bewegungsflächen, Türbreiten, Schwellen)",
    ]);
    // a rule the agent read in a document of its own stays as written
    assert.deepEqual(own.rules.map(ruleSource), own.rules.map((r) => r.source));
    assert.equal(ruleWhy(own.rules[1]), "the studio draws no lift");
    assert.equal(documentSaid(own.document), "demo_rules.pdf");
    const html = renderToStaticMarkup(createElement(ComplianceCardView, { card: bavaria }));
    assert.match(html, /Regelprüfung · WFB 2023 \(Bayern\), BayMBl\. 2023 Nr\. 206/);
    assert.match(html, />12\.3 \(3\), Schlafzimmer</);
    assert.match(html, />12\.3 \(3\), Bäder</);
    assert.doesNotMatch(html, /Binding|Should|bedrooms<|bathrooms<|Bavaria|not checked yet/);
    assert.match(html, /data-rule="12\.3 \(3\), bedrooms"/, "the rule's key stays the server's");
    // on the plan and in 3D
    assert.match(complyLegend({ card: bavaria, rule: "12.3 (3), bathrooms" }), /^Regelprüfung: WFB 2023 \(Bayern\), BayMBl\. 2023 Nr\. 206 · Regel 12\.3 \(3\), Bäder · /);
    assert.equal(complyPaint({ card: bavaria, rule: null }).title, "Regelprüfung: WFB 2023 (Bayern), BayMBl. 2023 Nr. 206");
  });
});

test("the cards of a held regulation: the rule under a change, also on a card stored with an earlier wording", () => {
  const cards = FX.changes.map((c) => changeCardOf(c)!);
  const html = (i: number) => renderToStaticMarkup(createElement(ChangeCardView, { card: cards[i], wait: null, busy: false, onApply: () => undefined, onNotNow: () => undefined }));
  assert.match(html(0), /12\.3 \(3\), bathrooms/);
  assert.match(html(0), /Bathrooms and WCs are reached from a hall \(WFB 2023 \(Bavaria\), BayMBl\. 2023 Nr\. 206\)/);
  german(() => {
    assert.match(html(0), /Regel 12\.3 \(3\), Bäder/);
    assert.match(html(0), /Bäder und WCs sind von einem Flur aus zugänglich \(WFB 2023 \(Bayern\), BayMBl\. 2023 Nr\. 206\)/);
    assert.match(html(1), /Zwei Zimmer: Wohnfläche höchstens 55 m²; der Umriss ist um die Wände und die Loggia größer; die angerechnete Hälfte der Loggia darf zur Höchstfläche hinzukommen/);
    assert.match(html(2), /Zwei Zimmer: Wohnfläche höchstens 55 m²; der Umriss ist um die Wände und die Loggia größer; die Loggia darf zur Höchstfläche hinzukommen/);
    assert.match(html(3), /Habitable rooms at most 2\.0 times as long as wide \(demo_rules\.pdf\)/);
  });
});

test("the Check tab's list of what fails: plain sentences in both languages, no rule id and no variable", () => {
  assert.deepEqual(failureLines(FX.check).slice(0, 1), ["Furniture score 83.82, at least 90 required; not every room is fully furnished"]);
  assert.match(failureLines(FX.check)[1], /^Living room 'd': the Sofa fits nowhere; the furniture program places every piece of this room type in /);
  for (const x of failureLines(FX.check)) assert.doesNotMatch(x, /FAIL|furn2|needs|\bv\d/);
  german(() => {
    const de = failureLines(FX.check);
    assert.equal(de[0], "Möblierbarkeit 83,82 Punkte, verlangt sind mindestens 90; nicht alle Räume sind vollständig möbliert");
    assert.match(de[1], /^Wohnzimmer „d“: kein Platz für: Sofa; das Möblierungsprogramm bringt alle Möbel/);
    assert.equal(de[2], "Schlafzimmer „a“ wird über Kinderzimmer „b“ betreten; zulässig ist der Zugang über Flur, Wohnzimmer oder Wohn- und Schlafraum");
    assert.equal(de[3], "a line of another check");
  });
  // a server before the sentences: the checker's lines; no failures: none
  assert.deepEqual(failureLines({ failures: ["FAIL S1 x"] }), ["FAIL S1 x"]);
  assert.deepEqual(failureLines({}), []);
});

test("the legend chip of a measure: the row by its name and the count, in the language shown when the canvas draws", () => {
  const ov = (i: number) => ({ line: FX.legends[i].line, title: FX.legends[i].title, legend: FX.legends[i].legend, legendCode: FX.legends[i].legend_code, draft: null as string | null, apartments: [], issues: [] });
  assert.deepEqual(FX.legends.map((_, i) => legendSaid(ov(i))), ["Daylight: 2 apartments", "Room proportions: no issues", "Simple room shapes: 1 apartment", "Check: all valid", "Check: 1 not valid", "A line of the project: no issues"]);
  german(() => {
    assert.deepEqual(FX.legends.map((_, i) => legendSaid(ov(i))), ["Belichtung: 2 Wohnungen", "Raumproportionen: keine Hinweise", "Einfache Raumformen: 1 Wohnung", "Prüfung: alle gültig", "Prüfung: 1 nicht gültig", "A line of the project: keine Hinweise"]);
    // with a draft swapped in the page counts itself
    const issue = { apartment: "F1-01" } as never;
    assert.equal(legendSaid({ ...ov(1), draft: "F1-01", issues: [issue] }), "Raumproportionen: 1 Wohnung");
    // the shafts' own legend has no title in its values
    const shafts = { line: "shafts", title: "Shafts", legend: "Shafts: 14 shafts, 31 if every apartment had its own", legendCode: { code: "shafts.legend", params: { n: 14, own: 31 } }, draft: null, apartments: [], issues: [] };
    assert.equal(legendSaid(shafts), "Schächte: 14 Schächte, 31, wenn jede Wohnung eigene Schächte hätte");
  });
});

test("an apartment's tag while a measure is shown: its words by their code, a number with its comma, the Check's verdict", () => {
  const tag = (value: number | boolean, words: string, words_code: Code = null) => ({ apartment: "F1-01", floor: 1, design: "J1/F1-01/A", state: "ok", value, words, words_code, mark: "none", preview: false, draft: false, stale: false, issues: 0, why: null }) as Parameters<typeof tagWords>[0];
  const own = tag(2, "needs 2", { text: "needs 2", code: "shafts.own", params: { n: 2 } });
  const all = [own, tag(87.5, "87.5"), tag(0.42, "42 %"), tag(true, "valid"), tag(false, "not valid")];
  assert.deepEqual(all.map((a) => tagWords(a)), ["needs 2", "87.5", "42 %", "valid", "not valid"]);
  german(() => assert.deepEqual(all.map((a) => tagWords(a)), ["2 nötig", "87,5", "42 %", "gültig", "nicht gültig"]));
});

test("the ramp's ends: the shafts' bands by their codes, a place that is a wall jog, one of a thing in the singular", () => {
  const v = (value: number) => ({ apartment: `F1-0${value + 1}`, design: null, room: null, value, yes: false, miss: null });
  const bands = { ...FX.halls, bands: FX.bands, axis: [0, 3], values: [v(0), v(2)], target: null } as unknown as PerfUnits;
  const jogs = { ...FX.jogs, worse: "higher", target: null, values: [v(0), v(1)] } as unknown as PerfUnits;
  assert.deepEqual(endsOf(bands), { poor: "beyond reach", good: "within reach" });
  assert.deepEqual(endsOf(jogs), { poor: "1 place", good: "0 places" });
  assert.equal(unitValueWords(1, FX.halls), "1 hall");
  german(() => {
    assert.deepEqual(endsOf(bands), { poor: "außer Reichweite", good: "in Reichweite" });
    assert.deepEqual(endsOf(jogs), { poor: "1 Versprung", good: "0 Versprünge" });
    assert.equal(unitValueWords(1, FX.halls), "1 Flur");
    assert.equal(unitValueWords(4, FX.sleep), "4 Plätze");
    assert.equal(unitSaid("places", 1, "de", "wall-jogs"), "Versprung");
    assert.equal(unitSaid("places", 1, "de", "sleeping-places"), "Platz");
  });
});
