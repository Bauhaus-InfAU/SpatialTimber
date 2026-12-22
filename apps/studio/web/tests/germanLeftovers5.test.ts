// The German leftovers, fifth round: the chat's change cards of every kind (the name, before and after, what a card does
// and sets off, the count, what happened or why not), what the number after a criterion's name means in the compliance
// table, the Design Studio's own checks on the Check tab, a shaft tag, and the legend of a measure with one value for
// all. The answers are the server's own (tests/fixtures/german_leftovers5.json, written and held by the server's test
// `tests/unit/test_words.py`); the German is stc's table as it stands.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { setLang, textsIn } from "@spatialtimber/ui/lang";
import { said, setServerTables } from "../src/texts/server";
import type { Code } from "../src/texts/server";
import { CHAT } from "../src/texts/chat";
import { applyCards, cardSaid, cardSentences, changeCardOf, changeGroupOf, countSaid, forgetChanges, notApplied, outcomeShown, setChangeHost } from "../src/studio/changeCommands";
import type { ChangeCard } from "../src/studio/changeCommands";
import { complianceOf, limitWords } from "../src/studio/compliance";
import { checkRows, planTabs, verdictWord } from "../src/studio/sheet";
import { endsOf } from "../src/studio/perfBrush";
import { rampLegend } from "../src/studio/measureLook";
import type { PerfUnits } from "../src/studio/contract";
import type { PlanDetails } from "../src/design/model";
import type { SheetPlan } from "../src/studio/contract";
import { ChangeCardView, ChangeCards } from "../src/ui/ChangeCards";
import { ComplianceCardView } from "../src/ui/ComplianceCard";
import { LookLegend } from "../src/ui/MeasureMarks";
import { CheckTab } from "../src/ui/PlanTabs";

type Tables = { sentences: Record<string, string>; names: Record<string, Record<string, string>> };
const read = <T,>(rel: string): T => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8")) as T;
const stc = (l: string) => read<Tables>(`../../../../stc/src/stc/text/${l}.json`);
type Raw = Record<string, unknown>;
type Fx = { cards: Raw[]; done: Raw[]; failed: Raw[]; counts: Raw[]; table: Raw; checks: Record<string, unknown>; shaft_tag: { text: string } };
const FX = read<Fx>("./fixtures/german_leftovers5.json");
const EN = stc("en");

const german = <R,>(f: () => R): R => {
  setServerTables({ lang: "de", sentences: stc("de").sentences, names: stc("de").names, english: { criterion: EN.names.criterion } });
  setLang("de");
  try {
    return f();
  } finally {
    setLang("en");
  }
};
const cardOf = (x: Raw): ChangeCard => changeCardOf(x)!;
const view = (c: ChangeCard): string => renderToStaticMarkup(createElement(ChangeCardView, { card: c, wait: null, busy: false, onApply: () => undefined, onNotNow: () => undefined }));
const text = (html: string): string => html.replace(/<[^>]*>/g, " ").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();
/** English words no German card carries (the public names and a document's own words left out). */
const ENGLISH = /\b(the|and|of|is|are|with|room|rooms|area|apartments?|Sets|Switch(es)?|Adds|Presses|Runs?|Walls|Floor|Apartments|Archive|yes|no|on|off|any|comply|would|already)\b/;

test("every kind of change card: English as the server words it, German without an English word", () => {
  assert.ok(FX.cards.length >= 38);
  for (const raw of FX.cards) {
    const c = cardOf(raw);
    const en = text(view(c));
    assert.ok(en.includes(c.effect), en);
    assert.ok(en.includes(c.name !== undefined && c.before !== undefined ? c.name : c.title), en);
    german(() => {
      const de = text(view({ ...c, source: undefined }));
      assert.doesNotMatch(de.replace(/F1-0\d/g, ""), ENGLISH, de);
      assert.doesNotMatch(de, /\d\.\d/, `the decimal comma: ${de}`);
      assert.notEqual(cardSentences(c, "words", c.words), c.words);
      assert.doesNotMatch(cardSentences(c, "words", c.words), /\d\.\d/);
    });
  }
});

test("a criteria card: the criterion or the cell by its name, before and after, what it sets off", () => {
  const by = (title: string) => cardOf(FX.cards.find((c) => c.title === title)!);
  german(() => {
    const lines = (title: string) => { const c = by(title); return [cardSaid(c, "name", c.name!), cardSaid(c, "before", c.before!), cardSaid(c, "after", c.after!)]; };
    assert.deepEqual(lines("WC, number in 4 room apartments: 0-1 to 1"), ["WC, Anzahl in 4-Zimmer-Wohnungen", "höchstens 1", "1"]);
    assert.deepEqual(lines("Bedroom, minimum area: 9.04 m² to 14 m²"), ["Schlafzimmer, Mindestfläche", "9,04 m²", "14 m²"]);
    assert.deepEqual(lines("Storage room, may be drawn: no to yes"), ["Abstellraum, darf gezeichnet werden", "nein", "ja"]);
    assert.deepEqual(lines("Loggia, number in every apartment: any to 1"), ["Loggia, Anzahl in jeder Wohnung", "beliebig", "1"]);
    assert.deepEqual(lines("No elongated habitable rooms: 2.5 to 2.0"), ["Keine lang gestreckten Aufenthaltsräume", "2,5", "2,0"]);
    assert.deepEqual(lines("Switch off: Loggia entered from the living room"), ["Loggia vom Wohnzimmer aus zugänglich", "aktiv", "nicht aktiv"]);
    assert.deepEqual(lines("1 room apartments, area: 27 / 33 / 40 m² to 38 / 40 / 42 m²"), ["1-Zimmer-Wohnungen, Fläche (Mindestwert / Zielwert / Höchstwert)", "27 / 33 / 40 m²", "38 / 40 / 42 m²"]);
    const c = by("Switch on: Short hall");
    assert.equal(cardSentences(c, "effect", c.effect), "Die Kriterien ändern sich sofort: Das Archiv wird erneut daran geprüft, und der Schritt Wohnungen kann danach veraltet sein. Bis zum nächsten Durchlauf ändert sich kein Grundriss.");
    // a criterion the project wrote itself keeps its name inside the German card
    const own = cardOf({ ...FX.cards.find((x) => x.title === "Switch on: Short hall")!, name: "A bench in every hall", name_code: { text: "A bench in every hall", code: null, params: {} } });
    assert.equal(cardSaid(own, "name", own.name!), "A bench in every hall");
  });
  // a server before the codes: every word as sent, a number with its comma
  const old = changeCardOf({ type: "change", id: 1, command: { do: "criterion", id: "x", value: "2.0", index: 0 }, title: "t", words: "w", effect: "e", name: "n", before: "2.5", after: "2.0" })!;
  assert.equal(old.codes, undefined);
  german(() => assert.deepEqual([cardSaid(old, "name", "n"), cardSaid(old, "before", "2.5"), cardSentences(old, "effect", "e")], ["n", "2,5", "e"]));
});

test("what happened to a card: the server's German of a card applied earlier is the page's own German of today", () => {
  const T = { en: textsIn(CHAT, "en"), de: textsIn(CHAT, "de") };
  type Texts = typeof T.en;
  const steps = { en: ["Floor", "Apartments", "Walls"], de: ["Geschoss", "Wohnungen", "Wände"] };
  const all: ((t: Texts, l: "en" | "de") => string)[] = [
    (t, l) => t.chStarted(steps[l]), (t) => t.chBuildingStarted("B3", "B2"), (t) => t.chBuildingHas("B3"), (t) => t.chPlanNow("S3", "G1-12"), (t) => t.chPlanAgain("S2"),
    (t) => t.chDesignNow("J4/F1-02/B", "F1-02"), (t) => t.chWallsTolerance(10), (t) => t.chApartmentsSettings, (t) => t.chCriterionOn(true), (t) => t.chCriterionOn(false),
    (t) => t.chCriterionNumber("1.875 m"), (t) => t.chRoomTypeAllowed(true), (t) => t.chRoomTypeAllowed(false), (t) => t.chRoomTypeCell("3.75"),
    (t) => t.chAreasStarted("1r", 38, 40, 42, "B2", "B1"), (t) => t.chAreasNext("2r", 52, 57, 61, "B2"), (t) => t.chLockedAlready(["F1-02"], true),
    (t) => t.chLockedAlready(["F1-02", "F1-03"], false), (t) => t.chLocked(["F1-02", "F1-03", "F1-04"], true), (t) => t.chLocked(["F1-02"], false),
  ];
  assert.equal(all.length, FX.done.length);
  FX.done.map(cardOf).forEach((c, i) => {
    assert.equal(c.outcome, all[i](T.en, "en"));
    assert.equal(outcomeShown(c), c.outcome);
    german(() => assert.equal(outcomeShown(c), all[i](T.de, "de")));
  });
});

test("why a card did not apply: a reason a reader understands, in both languages", () => {
  for (const c of FX.failed.map(cardOf)) {
    assert.doesNotMatch(c.outcome!, /^[a-z_]+: |steps: "due"|\{/, c.outcome!);
    german(() => {
      const de = text(view(c));
      assert.match(de, /Nicht übernommen: /);
      // (the tools' own words of a number they cannot read, and a program's error, stay as they are inside the sentence)
      if (!/cannot read the changed number|KeyError/.test(c.outcome!)) assert.doesNotMatch(outcomeShown(c)!.replace(/no-line|F1-0\d/g, ""), ENGLISH, outcomeShown(c)!);
      assert.notEqual(outcomeShown(c), c.outcome);
    });
  }
});

test("a card that does not apply on a German page: the English goes to the agent, the German beside it and into the message", async () => {
  const told: unknown[][] = [];
  setLang("de");
  try {
    setChangeHost({ folder: "p", wait: null, run: async () => notApplied("a run is going", "ein Durchlauf läuft") });
    const r = await applyCards("p", [cardOf(FX.cards[0])], { act: async (...a) => { told.push(a.slice(2)); return {}; } });
    assert.deepEqual(r, { applied: 0, stopped: "ein Durchlauf läuft" });
    assert.deepEqual(told, [["start"], ["failed", "a run is going", "ein Durchlauf läuft"]]);
  } finally {
    setLang("en");
    forgetChanges();
  }
});

test("the count of a card and of a group, sentence by sentence", () => {
  const groups = FX.counts.map((g) => changeGroupOf(g)!);
  for (const g of groups) assert.equal(countSaid(g.count!), g.count!.words);
  german(() => {
    assert.equal(countSaid(groups[0].count!), "Eingesetzte Grundrisse: Jetzt erfüllen 13 von 13 die Kriterien, nach dieser Änderung 11 von 13.");
    for (const g of groups) assert.doesNotMatch(countSaid(g.count!).replace("KeyError: 'x'", ""), ENGLISH);
    const c = cardOf({ ...FX.cards.find((x) => x.title === "Switch on: Short hall")!, id: 1, group: 1 });
    setChangeHost({ folder: "p", wait: null, run: async () => notApplied("x") });
    const html = text(renderToStaticMarkup(createElement(ChangeCards, { cards: [c], groups: [groups[1]], folder: "p", deps: { act: async () => ({}) } })));
    forgetChanges();
    assert.match(html, /nach allen 16 Änderungen 0 von 1\. 12 weitere sind nicht gemessen\. Archiv: Danach erfüllt 1 von 1804 Grundrissen die Kriterien\./);
  });
});

test("the compliance table: what the number after a criterion's name means, in both languages", () => {
  const table = complianceOf(FX.table)!;
  const words = () => Object.fromEntries(table.rules.slice(0, -5).map((r) => [r.criterion!, limitWords(r.limit!, r.limitCodes)]));
  const en = words();
  assert.equal(en["sleeping-rooms-off-the-hall"], "without exception");
  assert.equal(en["furniture-quality-threshold"], "at least 90 points");
  assert.equal(en["apartment-living-area"], "at least 35 m², at most 40 / 55 / 75 / 90 / 105 m² with 1 to 5 rooms");
  const html = renderToStaticMarkup(createElement(ComplianceCardView, { card: table }));
  assert.match(html, /Bathrooms off the hall: from 2 rooms on/);
  german(() => {
    const de = words();
    for (const [id, w] of Object.entries(de)) assert.ok(/[a-zäöü]/.test(w) && w !== en[id], `${id}: ${w}`);
    for (const w of Object.values(de)) assert.doesNotMatch(w, ENGLISH);
    assert.equal(de["sanitary-rooms-off-the-hall"], "ab 2 Zimmern");
    assert.equal(de["entrance-on-door-wall"], "Öffnung genau 1,25 m, Türblatt 1,0 m");
    const page = renderToStaticMarkup(createElement(ComplianceCardView, { card: table }));
    assert.match(page, /Möblierbarkeit: mindestens 90 Punkte/);
    assert.match(page, /Wohnfläche der Wohnung: höchstens 42,5 m² bei 1 Zimmer/);
    assert.match(page, />Loggia<small>/, "a zone's rule names no number that is not the zone's");
    assert.match(page, /Few corners: 6</, "a line under another title keeps its number as written");
  });
});

test("the Check tab: the Design Studio's own verdict on a line the tools do not know, and that it is its own", () => {
  const details = (k: string, status = "met"): PlanDetails => ({ design: { items: [{ file: "criteria", id: "loggia-largest-area", status }] }, check: FX.checks[k], measures: [], lines: {} }) as unknown as PlanDetails;
  const plan = { id: "J1/F1-01/A", valid: true, target: true, check: "valid, target met" } as unknown as SheetPlan;
  const rows = checkRows(details("not"));
  assert.deepEqual([rows[0].own, rows[1].own, rows.at(-1)!.own], [false, true, false]);
  assert.equal(rows[1].tools, "not met");
  assert.equal(rows.at(-1)!.tools, "left to judge");
  assert.equal(planTabs(details("not"))[3].count, 5);
  const tab = (k: string, status?: string) => text(renderToStaticMarkup(createElement(CheckTab, { plan, d: details(k, status) })));
  const en = tab("not");
  assert.equal(en.split("the Design Studio's own check").length - 1, 6, "each of its five lines says whose verdict it is, and the note over the table");
  assert.match(en, /Lines marked "the Design Studio's own check" were judged by the Design Studio itself, not by the tools\./);
  assert.match(en, /differs/);
  assert.doesNotMatch(en, /where the designer's report and the tools differ/, "the tools said nothing of that line");
  assert.deepEqual(checkRows(details("none")).slice(1, 6).map((r) => r.tools), Array(5).fill("not measured"));
  german(() => {
    const de = checkRows(details("met"));
    assert.equal(de[1].why, "Wohnfläche 54,25 m² (Loggia mit 4,5 m² zur Hälfte angerechnet), zulässig sind 35 bis 57,25 m² (55 m² und 2,25 m² angerechnete Loggiafläche)");
    assert.equal(checkRows(details("none"))[1].why, "für diesen Grundriss sind keine Messwerte gespeichert, daher ist das Kriterium nicht gemessen");
    assert.equal(tab("met").split("eigene Prüfung des Design Studio").length - 1, 6, "the five lines and the note over the table");
    assert.match(tab("none"), /nicht gemessen eigene Prüfung des Design Studio/);
    assert.deepEqual(["not measured", "no verdict"].map(verdictWord), ["nicht gemessen", "kein Ergebnis"]);
    for (const k of ["met", "not", "one"]) for (const r of checkRows(details(k)).slice(1, 6)) assert.doesNotMatch(r.why!, ENGLISH, r.why!);
  });
});

test("a measure with one value for every room: the legend names it once, no ramp between two ends that say the same", () => {
  const u = (values: number[], more: object = {}) => ({ unit: "sleeping room", units: "sleeping rooms", kind: "number", from: 0, whole: true, percent: false, value_unit: "doors", worse: "lower", target: null,
    codes: { value_unit: { text: "doors", code: "perf.spec.value.doors", params: {} } }, values: values.map((v, i) => ({ apartment: `F1-0${i + 1}`, design: null, room: null, value: v, yes: false, miss: null })), ...more }) as unknown as PerfUnits;
  assert.deepEqual(endsOf(u([2, 2, 2])), { poor: "2 doors", good: "2 doors", one: "same" });
  assert.deepEqual(endsOf(u([2, 3])), { poor: "2 doors", good: "3 doors" });
  assert.equal(endsOf(u([0.301, 0.302], { whole: false, value_unit: "" }))!.one, "about");
  const paint = { line: "door-depth", title: "Bedroom privacy", ends: endsOf(u([2, 2]))! };
  assert.deepEqual(rampLegend(paint), { all: "2 doors everywhere" });
  const html = renderToStaticMarkup(createElement(LookLegend, { paint: { ...paint, units: [{ apartment: "F1-01", room: null, t: 0, miss: false }] } }));
  assert.match(html, />2 doors everywhere</);
  assert.doesNotMatch(html, /st-ramp-bar|poor|good|Bedroom privacy/, "the chip's title names the measure already");
  german(() => assert.deepEqual(rampLegend({ ...paint, title: "Privatheit der Schlafräume", ends: endsOf(u([2, 2]))! }), { all: "überall 2 Türen" }));
});

test("the tag of an apartment while the shafts are shown says what its number is", () => {
  assert.equal(said(FX.shaft_tag.text, FX.shaft_tag as Code), "needs 2");
  german(() => assert.equal(said(FX.shaft_tag.text, FX.shaft_tag as Code), "2 nötig"));
});
