// The German leftovers, sixth round: the job sheet's Measures tab (every value and detail by its code, the note over
// them, the lines once shown by their field names in plain words), the design report's words the studio wrote itself,
// what it says of a plan's windows, who made a variant; the opened card of a measure with one value for all (no scale,
// the value once), the worst unit of a row with its value apart, and the count of one interior in the singular. The
// answers are the server's own (tests/fixtures/german_leftovers6.json, written and held by the server's test
// `tests/unit/test_words.py`); the German is stc's table as it stands.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { setLang } from "@spatialtimber/ui/lang";
import { said, setServerTables } from "../src/texts/server";
import type { Code } from "../src/texts/server";
import { oneInterior } from "../src/texts/comply";
import { unitsBound } from "../src/texts/performance";
import type { MeasureRow, PlanDetails } from "../src/design/model";
import type { PerfUnits } from "../src/studio/contract";
import { complianceNotes, complianceOf } from "../src/studio/compliance";
import { endsOf, paintOf, stripOf } from "../src/studio/perfBrush";
import { unitHeadline } from "../src/studio/perfHist";
import { oneValue, rangeScale, rangeValue } from "../src/studio/perfRange";
import { normPlanFlags } from "../src/studio/planFlags";
import { canvasWordDe } from "../src/studio/canvasWords";
import { noticeSaid } from "../src/brief/notice";
import type { StandardNotice } from "../src/brief/model";
import { madeByWords } from "../src/studio/tree";
import { screenMeasures, uiCardOf } from "../src/studio/uiCommands";
import { MeasuresTab, ReportTab } from "../src/ui/PlanTabs";
import { PlanFlags } from "../src/ui/PlanFlags";
import { UiLines } from "../src/ui/UiLines";

type Tables = { sentences: Record<string, string>; names: Record<string, Record<string, string>> };
const read = <T,>(rel: string): T => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8")) as T;
const stc = (l: string) => read<Tables>(`../../../../stc/src/stc/text/${l}.json`);
type Fx = { measures: MeasureRow[]; note: PlanDetails["measures_note"]; flags: unknown[]; design: Record<string, string>; design_codes: PlanDetails["design_codes"]; done: { what: string; what_codes: Code[] } };
const FX = read<Fx>("./fixtures/german_leftovers6.json");

const german = <R,>(f: () => R): R => {
  setServerTables({ lang: "de", sentences: stc("de").sentences, names: stc("de").names, english: { criterion: stc("en").names.criterion } });
  setLang("de");
  try {
    return f();
  } finally {
    setLang("en");
  }
};
const details = { design: FX.design, design_codes: FX.design_codes, review: null, compare: null, measures: FX.measures, measures_note: FX.note, lines: {}, rooms: {} } as unknown as PlanDetails;
const text = (html: string): string => html.replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();
const ENGLISH = /\b(the|and|of|is|are|with|from|room|rooms|area|doors?|deep|hall|largest|clear|beyond|open|day|sleeping|wet|entrance|into|placed|interiors?|window|lies|ends|wall)\b|\d\.\d/i;

test("the Measures tab: English as the server words it, German without an English word or a decimal point", () => {
  const en = text(renderToStaticMarkup(createElement(MeasuresTab, { d: details })));
  assert.match(en, /Measured again with the current tools\./);
  assert.match(en, /86\.251 m² in 3 rooms Children \(b\) 11\.398 m², Living room \(c\) 15\.562 m²/);
  assert.match(en, /1 of 1 hall open to the day zone, openings of 2\.50 m in total Corridor \(e\) to Living room \(c\): 2\.50 m/);
  assert.doesNotMatch(en, /halls_open|_to_living|…/, "no field names of the tools");
  german(() => {
    const de = text(renderToStaticMarkup(createElement(MeasuresTab, { d: details })));
    assert.match(de, /Mit den aktuellen Werkzeugen neu gemessen\./);
    assert.match(de, /86,251 m² in 3 Räumen Kinderzimmer \(b\): 11,398 m²; Wohnzimmer \(c\): 15,562 m²; Flur \(e\): 10,324 m²/);
    assert.match(de, /kleinste lichte Breite 1,10 m/);
    assert.match(de, /vorderster Schlafraum 2 Türen hinter dem Wohnungseingang; jeder Schlafraum liegt tiefer als das Wohnzimmer/);
    assert.match(de, /in den Vorgaben fehlt: Ausrichtung nicht anwendbar/);
    assert.match(de, /das Möblierungsprogramm ist nicht gelaufen nicht berechnet/);
    for (const m of FX.measures) for (const [w, c] of [[m.value, m.value_code], [m.detail, m.detail_code]] as const) if (w) assert.doesNotMatch(said(w, c), ENGLISH, `${m.id}: ${said(w, c)}`);
  });
});

test("a server before the codes: the values as it words them", () => {
  const old = { ...details, measures: FX.measures.map(({ value_code: _v, detail_code: _d, ...m }) => m), measures_note: { state: "again", words: FX.note!.words } } as unknown as PlanDetails;
  german(() => assert.match(text(renderToStaticMarkup(createElement(MeasuresTab, { d: old }))), /86\.251 m² in 3 rooms/));
});

test("the design report of a plan a run placed: the studio's own sentences in German, one after the other", () => {
  const en = text(renderToStaticMarkup(createElement(ReportTab, { d: details })));
  assert.ok(en.includes(FX.design.concept) && en.includes(FX.design.strategy) && /Outcome plan/.test(en), en);
  german(() => {
    const de = text(renderToStaticMarkup(createElement(ReportTab, { d: details })));
    assert.match(de, /Ergebnis Grundriss/);
    assert.doesNotMatch(de, ENGLISH, de);
    assert.doesNotMatch(de, /\.;/, "sentences follow each other with a blank, not with a semicolon");
    assert.doesNotMatch(said(FX.done.what, FX.done.what_codes), /\.;|\bthe\b/);
    // an agent's own words stay as written
    const own = { ...details, design: { outcome: "best attempt", concept: "A long hall." }, design_codes: { concept: [{ text: "A long hall.", code: null, params: {} }], strategy: null } } as unknown as PlanDetails;
    assert.match(text(renderToStaticMarkup(createElement(ReportTab, { d: own }))), /Ergebnis bester Versuch Konzept A long hall\./);
  });
});

test("what the studio says of a plan's windows, in the sheet, the designs list and the edit bar", () => {
  const flags = normPlanFlags(FX.flags);
  assert.equal(flags.length, FX.flags.length);
  const html = () => text(renderToStaticMarkup(createElement(PlanFlags, { flags, where: "sheet" })));
  assert.match(html(), /the wall between Children 2 and Storage room ends in W85/);
  german(() => {
    const de = html();
    assert.match(de, /die Wand zwischen Kinderzimmer 2 und Abstellraum endet in W85/);
    assert.match(de, /W91 liegt vor der offenen Loggia: Es belichtet keinen Raum/);
    assert.doesNotMatch(de, ENGLISH, de);
    assert.match(text(renderToStaticMarkup(createElement(PlanFlags, { flags: normPlanFlags([{ part: "x", words: "words of another part" }]), where: "bar" }))), /words of another part/);
  });
});

test("who made a variant: the Run button by the page's own words where the server sends no code", () => {
  const say = (w: string, c?: Code) => said(w, c);
  const n = { words: "by Run", words_code: null };
  assert.equal(madeByWords(n, say), "by Run");
  german(() => assert.equal(madeByWords(n, say), "über „Berechnen“"));
  assert.equal(madeByWords({ words: null }, say), null);
});

const U = (values: (number | [number, boolean])[], more: object = {}): PerfUnits =>
  ({ unit: "sleeping room", units: "sleeping rooms", kind: "number", from: 0, whole: true, percent: false, value_unit: "doors", worse: "lower", finding: null, yes: null, no: null, compare: "value", target: null,
    codes: { value_unit: { text: "doors", code: "perf.spec.value.doors", params: {} }, units: { text: "sleeping rooms", code: "perf.spec.units.sleeping", params: {} } },
    values: values.map((v, i) => ({ apartment: `F1-0${i + 1}`, design: "d", room: { key: "b", name: "Children 1" }, value: Array.isArray(v) ? v[0] : v, yes: false, miss: Array.isArray(v) ? v[1] : null })), ...more }) as unknown as PerfUnits;

test("a measure with one value everywhere: the opened card says it once and draws no scale", () => {
  for (const worse of ["lower", "higher"]) {
    const u = U([2, 2, 2], { worse });
    assert.equal(rangeScale(u), null, `no scale (${worse} is worse)`);
    assert.deepEqual(oneValue(u), { words: "2 doors everywhere", lo: 2, hi: 2 });
    german(() => assert.equal(oneValue(u)!.words, "überall 2 Türen"));
  }
  // zero everywhere, one unit alone, and values the words cannot tell apart
  assert.equal(oneValue(U([0, 0]))!.words, "0 doors everywhere");
  assert.equal(oneValue(U([1]))!.words, "1 door everywhere");
  const near = U([0.301, 0.302], { whole: false, value_unit: "" });
  assert.equal(oneValue(near)!.words, "about 0.3 everywhere");
  assert.equal(rangeScale(near), null);
  german(() => assert.equal(oneValue(near)!.words, "überall rund 0,3"));
  const rooms = U([1, 1], { value_unit: "rooms", codes: { value_unit: { text: "rooms", code: "perf.spec.units.room", params: {} } } });
  assert.equal(oneValue(rooms)!.words, "1 room everywhere");
  german(() => assert.equal(oneValue(rooms)!.words, "überall 1 Raum"));
  // the plan's legend says the same of the same rows
  for (const u of [U([2, 2]), near, U([2, 3])]) assert.equal(!!endsOf(u)!.one, !!oneValue(u));
  // the agent still reads the span of the measure
  assert.deepEqual(screenMeasures([{ id: "door-depth", title: "Bedroom privacy", units: U([2, 2]) }], { "door-depth": "Bedroom privacy" })[0], { id: "door-depth", name: "Bedroom privacy", lo: 2, hi: 2, unit: "doors" });
  const np = readFileSync(new URL("../src/ui/NumbersPanel.tsx", import.meta.url), "utf8");
  assert.match(np, /meter=\{kept && only \? <><\/> : undefined\}\s+compare=\{kept \? only\?\.words :/, "the opened card: the value in words, no bar");
});

test("rows with different values, a target of their own, a fixed scale or two answers keep their scale", () => {
  assert.deepEqual(rangeScale(U([2, 3]))!.domain, [2, 3]);
  assert.deepEqual(rangeScale(U([2, 3], { worse: "higher" }))!.domain, [3, 2]);
  assert.deepEqual(rangeScale(U([95, 95], { whole: false, value_unit: "", target: { better: "higher", value: 90, range: null } }))!.domain, [90, 95]);
  assert.deepEqual(rangeScale(U([100, 100], { whole: false, value_unit: "", axis: [70, 100] }))!.domain, [70, 100]);
  assert.deepEqual(rangeScale(U([0, 0], { kind: "yesno", yes: "a", no: "b" }))!.domain, [1, 0]);
});

test("no value stands at the poor end of its card while the plan colours it good", () => {
  const target = (better: string, value: number) => ({ target: { better, value, range: null } });
  const cases = [U([2, 2]), U([2, 2], { worse: "higher" }), U([0, 0], { worse: "higher" }), U([2, 3]), U([2, 3], { worse: "higher" }), U([[90, false], [90, false]], target("higher", 90)),
    U([[2, false], [2, false]], target("lower", 2)), U([[2, false], [2, false]], target("lower", 5)), U([[95, false]], target("higher", 90)), U([100, 100], { axis: [70, 100] }), U([1.5, 1.5], { whole: false, target: { better: "range", value: null, range: [1, 2] } })];
  for (const u of cases) {
    const s = rangeScale(u);
    if (!s) continue;
    const t = new Map(paintOf("x", "x", u, stripOf(u)).units.map((p) => [p.apartment, p.t]));
    for (const v of u.values) if (t.get(v.apartment) === 0) assert.notEqual(rangeValue(v, u), s.domain[0], `${JSON.stringify(s.domain)}: ${v.value}`);
  }
});

test("the worst unit of a row: its name and its value apart, in both languages", () => {
  assert.equal(unitHeadline(U([2, 3]), null), "lowest F1-01 Children 1: 2 doors · 2 sleeping rooms");
  german(() => {
    assert.equal(unitHeadline(U([2, 3]), null), "niedrigster Wert F1-01 Kinderzimmer 1: 2 Türen · 2 Schlafräume");
    assert.equal(unitsBound("niedrigster Wert F1-01 Kinderzimmer 1: 2 Türen"), "niedrigster Wert F1-01 Kinderzimmer\u00a01: 2\u00a0Türen");
  });
});

test("one interior of a shape is counted in the singular, the stored words stay", () => {
  assert.equal(oneInterior("1 interiors of this shape, none complies"), "1 interior of this shape, it does not comply");
  assert.equal(oneInterior("1 interiors of this shape in the archive, none complies on its own shape under the project's files"), "1 interior of this shape in the archive, it does not comply on its own shape under the project's files");
  assert.equal(oneInterior("12 interiors of this shape, none complies; 1 more do not comply on their own shape and were not tried"), "12 interiors of this shape, none complies; 1 more does not comply on its own shape and was not tried");
  for (const same of ["21 interiors of this shape, none complies", "no interior of this shape in the archive", ""]) assert.equal(oneInterior(same), same);
  const code = { text: "1 interiors of this shape, none complies", code: "fill.reason.none_complies", params: { n: 1 } };
  const c = complianceOf({ type: "compliance", id: 1, document: "D", rules: [{ rule: "1", source: "x", criterion: null, checkable: false, failing: [] }], apartments: { total: 1, checked: 0, ids: [], kept: [], left_out: [{ apartment: "F2-06", why: "no interior in use: 1 interiors of this shape, none complies", reason_codes: [code] }] } })!;
  assert.match(complianceNotes(c).at(-1)!, /F2-06 \(1 interior of this shape, it does not comply\)/);
  german(() => assert.match(complianceNotes(c).at(-1)!, /F2-06 \(1 Grundriss dieses Zuschnitts, er erfüllt die Kriterien nicht\)/));
});

test("what the studio agent set up on the screen: the server's words in English, the command itself in German", () => {
  const D = "WFB 2023 (Bavaria), BayMBl. 2023 Nr. 206";
  const cs: [Record<string, unknown>, string][] = [
    [{ do: "view", to: "3d", words: "Switched to 3D" }, "Zur 3D-Ansicht gewechselt"],
    [{ do: "floor", to: "all", words: "Showing all floors" }, "Alle Geschosse angezeigt"],
    [{ do: "floor", to: 2, words: "Showing floor 2" }, "Geschoss 2 angezeigt"],
    [{ do: "zoom", to: "fit", words: "Fitted the plan to the screen" }, "Grundriss eingepasst"],
    [{ do: "select", none: true, words: "Cleared the selection" }, "Auswahl aufgehoben"],
    [{ do: "select", apartment: "F1-02", room: { key: "b", name: "Bedroom 2" }, design: "J1/F1-02/A", words: "Selected the Bedroom 2 of F1-02" }, "Ausgewählt: Schlafzimmer 2 in F1-02"],
    [{ do: "select", apartments: ["F1-01", "F1-02"], words: "Selected F1-01 and F1-02" }, "Ausgewählt: F1-01 und F1-02"],
    [{ do: "panel", panel: "brief", open: true, section: "criteria", words: "Opened the Design Brief at Criteria" }, "Entwurfsvorgaben geöffnet, Abschnitt Kriterien"],
    [{ do: "panel", panel: "performance", open: false, words: "Closed the Performance panel" }, "Seitenleiste Kennwerte geschlossen"],
    [{ do: "performance", measure: null, on: false, words: "No measure shown on the plan" }, "Kein Kennwert mehr im Grundriss angezeigt"],
    [{ do: "performance", measure: "daylight-depth", on: true, name: "Daylight", words: "Showing Daylight on the plan" }, "Belichtung im Grundriss angezeigt"],
    [{ do: "performance", measure: "room-elongation", on: true, range: [1, 2.5], name: "Proportions", words: "Showing Proportions between 1 and 2.5" }, "Raumproportionen von 1 bis 2,5 angezeigt"],
    [{ do: "options", show: "table", words: "Options listed as a table" }, "Varianten als Tabelle aufgelistet"],
    [{ do: "analysis", on: false, words: "Compliance no longer shown on the plan" }, "Regelprüfung nicht mehr im Grundriss angezeigt"],
    [{ do: "analysis", on: true, rule: null, card: 3, document: D, words: `Showing the compliance with "${D}" on the plan` }, "Regelprüfung „WFB 2023 (Bayern), BayMBl. 2023 Nr. 206“ im Grundriss angezeigt"],
    [{ do: "analysis", on: true, rule: "5.1", card: 3, document: "R.pdf", words: 'Showing rule 5.1 of "R.pdf" on the plan' }, "Regel 5.1 aus „R.pdf“ im Grundriss angezeigt"],
  ];
  const card = uiCardOf({ type: "ui", id: 1, commands: cs.map(([c]) => c) })!;
  assert.equal(card.commands.length, cs.length);
  const lines = () => [...renderToStaticMarkup(createElement(UiLines, { card, folder: null })).matchAll(/<span>(.*?)<\/span>/g)].map((m) => m[1].replace(/&quot;/g, '"'));
  assert.deepEqual(lines(), cs.map(([c]) => c.words));
  german(() => assert.deepEqual(lines(), cs.map(([, de]) => de)));
});

test("a notice of the standard is German from its own record, English as the server wrote it", () => {
  const line = "The standard has changed and this project follows it: criteria now 2026-12-19 (x changed: 2.5 m -> 2.75 m; y reworded); strategies now 2026-12-19 (no line changed). Of the project's 22 interiors, ...";
  const ch = (id: string, change: string, before: string, after: string) => ({ file: "criteria", id, change, before, after, words: "" });
  const n: StandardNotice = { at: "2026-12-21T01:26:56", kind: "standard", line, why: "follow", files: ["criteria", "strategies"], kept: "brief/.history/20261221-012656",
    changes: [ch("x", "number", "**Own line.** At least **2.5 m**.", "**Own line.** At least **2.75 m**."), ch("y", "text", "**Other line.** A **1**.", "**Other line.** The **1**.")],
    effect: { interiors: 22, pass_before: 1, pass_after: 1, no_longer: [], newly: [], unknown: Array(21).fill({}) } };
  assert.equal(noticeSaid(n, "en"), line);
  assert.equal(noticeSaid(n, "de"), "Der Standard hat sich geändert, und dieses Projekt folgt ihm: Kriterien vom 19.12.2026 (geändert: Own line (2,5 m → 2,75 m); neu formuliert: Other line); Strategien vom 19.12.2026 (keine Zeile geändert). "
    + "1 von 22 Grundrissen des Projekts ist gemessen; davon erfüllt jetzt 1 die Kriterien, vorher 1; 21 werden im Hintergrund gemessen. Die vorherige Fassung des Projekts liegt in brief/.history/20261221-012656.");
  const m: StandardNotice = { at: "", kind: "standard", line: "Measured ...", files: ["strategies", "measures"], measured: true, effect: { interiors: 21, pass_before: 11, pass_after: 9, no_longer: ["F1-01", "F1-02"], newly: [], unknown: [] } };
  assert.equal(noticeSaid(m, "de"), "Im Hintergrund neu gemessen, weil sich der Standard geändert hat (Strategien und Kennwerte): Von 21 Grundrissen des Projekts erfüllen jetzt 9 die Kriterien, vorher 11; nicht mehr erfüllt: F1-01, F1-02.");
  assert.equal(noticeSaid({ at: "", kind: "standard", line: "Something else" }, "de"), "Something else");
});

test("the words the engine's canvas writes itself, in German", () => {
  assert.equal(canvasWordDe("31.3"), "31,3");
  assert.equal(canvasWordDe("4r"), "4 Zi.");
  assert.equal(canvasWordDe("Planned as 2r; the placed area fits a 3r"), "Geplant als 2-Zimmer-Wohnung; die Fläche entspricht einer 3-Zimmer-Wohnung");
  assert.equal(canvasWordDe("Planned as 2 Zi.; the placed area fits a 3 Zi."), "Geplant als 2-Zimmer-Wohnung; die Fläche entspricht einer 3-Zimmer-Wohnung");
  for (const same of ["31,3", " m²", "F1-01", "4 Zi.", "12", ""]) assert.equal(canvasWordDe(same), null);
});
