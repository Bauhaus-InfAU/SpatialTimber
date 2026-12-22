// Design performance P2, the panel's content (PERFORMANCE.md 1.3, 2, 3, 4 and 6; AP40; H103) on P1's golden answers of a
// copy of the architect's project (apps/studio/web/tests/fixtures/perf/rows.json, H102: S2, 21 apartments, 9 designed): which line
// goes where (the default view, the header, More, the programme, "does not apply"), the headlines with their
// denominators, one apartment's values and header, the coverage and outline lines, the header's marks with rings, the
// setting `performance.shown`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { SelectionItem } from "../src/studio/contract";
import type { PerfAnswer, PerfRow } from "../src/studio/perf";
import {
  CHECK,
  OUTLINE_LINES,
  SYSTEMIC,
  apartmentHead,
  designLabel,
  headline,
  idsWords,
  naSentence,
  notAsBriefed,
  outlineLine,
  panelView,
  placeOf,
  programmeLine,
  shownOf,
  stripEntries,
  stripSpec,
  titleOf,
  stateWords,
} from "../src/studio/perfView";
import { targetOf } from "../src/studio/perfMark";
import { setLang } from "@spatialtimber/ui/lang";
import { setServerTables } from "../src/texts/server";
import { PERF_SHOWN } from "../src/studio/settings";

const here = path.dirname(fileURLToPath(import.meta.url));
const G = JSON.parse(readFileSync(path.join(here, "fixtures", "perf", "rows.json"), "utf8")) as Record<string, PerfAnswer> & { scopes: Record<string, unknown> };
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const rowOf = (a: PerfAnswer, id: string) => a.rows.find((r) => r.id === id)!;
/** A copy of an answer with one line's values set per apartment (value and strip), and its worst apartment: the
 *  headline logic tested on values of its own as well as on the golden answer's. The line's units are taken away, so
 *  its headline speaks of apartments (the words of a row without units, PERFORMANCE.md 8.2). */
function pinned(a: PerfAnswer, id: string, values: Record<string, number>, worst?: string): PerfAnswer {
  const c = copy(a);
  const r = rowOf(c, id);
  r.units = null;
  r.per_apartment = r.per_apartment.map((e) => (e.apartment in values ? { ...e, state: "ok", value: values[e.apartment], strip: values[e.apartment] } : e));
  if (worst) r.worst = { apartment: worst, value: values[worst], label: r.worst?.label ?? "most" };
  return c;
}
const BESIDE = { "F1-02": 1, "F1-04": 0, "F1-05": 0, "F1-06": 0, "F1-07": 1, "F2-01": 1, "F2-03": 0, "F2-06": 0, "F2-07": 0 };
const WALL = { "F1-02": 0.3, "F1-04": 0.35, "F1-05": 0.229, "F1-06": 0.29, "F1-07": 0.35, "F2-01": 0.32, "F2-03": 0.25, "F2-06": 0.361, "F2-07": 0.29 };

// the line daylight-depth ("Dark area." in the fixtures, as the briefs title it) is shown as "Daylight" (AP62, H160)
const DEFAULT8 = ["Furnishability", "Daylight", "Circulation share", "Separation of day and sleeping zones", "Walk-through rooms", "Daylight in bathrooms and WCs", "Room proportions", "Sleeping rooms beside the day zone"];

test("the golden answers are P1's: six scopes of the copy of the architect's project", () => {
  assert.deepEqual(Object.keys(G.scopes).sort(), ["building", "floor_1", "floor_3_nothing_designed", "one_not_valid", "one_valid", "several_with_one_undesigned"]);
  assert.equal(G.building.scope.apartments.length, 21);
  assert.equal(G.building.coverage!.designed, 9);
});

test("the rule of 1.3: the Check and the 8 kept lines by default, 4 outline facts in the header, 4 under More, the programme left out for several, north does not apply", () => {
  const shown = shownOf(PERF_SHOWN);
  assert.equal(shown.length, 9);
  assert.equal(shown[0], CHECK);
  const b = G.building;
  const where = Object.fromEntries(b.rows.map((r) => [r.id, placeOf(r, shown)]));
  assert.deepEqual(OUTLINE_LINES.map((id) => where[id]), ["header", "header", "header", "header"]);
  assert.deepEqual(["room-area", "room-width", "room-roles", "room-count", "wet-room-count", "kitchen-kind", "sleeping-places", "door-tree"].map((id) => where[id]), Array(8).fill("programme"));
  assert.deepEqual(["door-depth", "hall-daylight", "room-corners", "interior-wall-length"].map((id) => where[id]), Array(4).fill("more"));
  assert.equal(where["north-only-rooms"], "na");
  const v = panelView(b);
  assert.deepEqual(v.rows.map((r) => r.title), ["Check", ...DEFAULT8]);
  assert.deepEqual(v.more.map((r) => r.title), ["Privacy of the sleeping rooms", "Daylight in the hall", "Simple room shapes", "Interior wall length"]);
  assert.equal(v.na, "1 line does not apply: Rooms facing only north (the brief lacks orientation)");
  // 25 lines: 8 kept, 4 header, 4 More, 8 programme, 1 does not apply
  assert.equal(b.rows.length, 25);
});

test("why a line does not apply is said in the language shown, by the code the server sends beside it", () => {
  const stc = (l: string) => JSON.parse(readFileSync(path.join(here, `../../../../stc/src/stc/text/${l}.json`), "utf8")) as { sentences: Record<string, string>; names: Record<string, Record<string, string>> };
  const row = G.building.rows.find((r) => r.id === "north-only-rooms")!;
  const e = row.per_apartment.find((x) => x.state === "not applicable")!;
  assert.equal(e.why, "the brief lacks orientation");
  // the server's code of the checker's sentence (`perf.text_codes`, stc.text.checkwords): the parts a brief lacks as a list
  const coded = (parts: string[]): PerfRow => ({ ...row, per_apartment: row.per_apartment.map((x) => (x.state === "not applicable"
    ? { ...x, why: `the brief lacks ${parts.join(", ")}`, why_code: { text: `the brief lacks ${parts.join(", ")}`, code: "check.why.brief_lacks", params: { what: parts } } } : x)) });
  assert.equal(naSentence([coded(["orientation"])]), "1 line does not apply: Rooms facing only north (the brief lacks orientation)");
  setServerTables({ lang: "de", sentences: stc("de").sentences, names: stc("de").names });
  setLang("de");
  try {
    assert.equal(naSentence([coded(["orientation"])]), "1 Zeile nicht anwendbar: Nur nach Norden orientierte Räume (in den Vorgaben fehlt: Ausrichtung)");
    assert.equal(naSentence([coded(["orientation", "edges"])]), "1 Zeile nicht anwendbar: Nur nach Norden orientierte Räume (in den Vorgaben fehlt: Ausrichtung, Wandarten)");
    // an answer of a server before the code: the English as sent
    assert.equal(naSentence([row]), "1 Zeile nicht anwendbar: Nur nach Norden orientierte Räume (the brief lacks orientation)");
  } finally {
    setLang("en");
  }
});

test("the other reasons why a line does not apply, in the language shown", () => {
  const stc = (l: string) => JSON.parse(readFileSync(path.join(here, `../../../../stc/src/stc/text/${l}.json`), "utf8")) as { sentences: Record<string, string>; names: Record<string, Record<string, string>> };
  const row = G.building.rows.find((r) => r.id === "north-only-rooms")!;
  // the server's codes of the checker's sentences (`perf.text_codes`, stc.text.checkwords)
  const sleeping = { text: "the plan has no bedroom or children's room", code: "check.why.no_sleeping", params: {} };
  const loggia = { text: "the plan has no loggia", code: "check.why.no_zone", params: { zone: "loggia" } };
  const facade = { text: "loggia 'g': the brief gives no edge kinds, so no facade is known", code: "check.why.zone_no_facade", params: { zone: "loggia", c: "g" } };
  const bedl = { text: "BEDL: not applicable: the plan has no bedroom or no children's room", code: "check.why.na.bedl", params: { rules: "BEDL" } };
  const kopen = { text: "KOPEN: not applicable: the plan has no separate kitchen (none, or every kitchen open)", code: "check.why.na.kopen", params: { rules: "KOPEN" } };
  const none = { text: "ENTH: not applicable: the plan has no room it concerns", code: "check.why.na.no_room", params: { rules: "ENTH" } };
  const words = (c: { text: string; code: string; params: Record<string, string> }) => stateWords({ state: "not applicable", why: c.text, why_code: c });
  const coded = (c: typeof sleeping): PerfRow => ({ ...row, per_apartment: row.per_apartment.map((x) => (x.state === "not applicable" ? { ...x, why: c.text, why_code: c } : x)) });
  for (const c of [sleeping, loggia, facade, bedl, kopen, none]) assert.equal(c.text, stc("en").sentences[c.code].replace(/\{(\w+)(:\w+)?\}/g, (_m, k: string) => (c.params as Record<string, string>)[k]), c.code);
  assert.equal(words(sleeping), "does not apply (the plan has no bedroom or children's room)");
  assert.equal(naSentence([coded(sleeping)]), "1 line does not apply: Rooms facing only north (the plan has no bedroom or children's room)");
  setServerTables({ lang: "de", sentences: stc("de").sentences, names: stc("de").names });
  setLang("de");
  try {
    assert.equal(words(sleeping), "nicht anwendbar (der Grundriss hat kein Schlaf- oder Kinderzimmer)");
    assert.equal(words(loggia), "nicht anwendbar (Grundriss ohne Loggia)");
    assert.equal(words({ ...loggia, text: "the plan has no storage room", params: { zone: "storage room" } }), "nicht anwendbar (Grundriss ohne Abstellraum)");
    assert.equal(words(facade), "nicht anwendbar (Loggia „g“: keine Fassade bekannt, weil die Vorgaben keine Wandarten nennen)");
    assert.equal(words(bedl), "nicht anwendbar (BEDL: nicht anwendbar, weil der Grundriss kein Schlafzimmer oder kein Kinderzimmer hat)");
    assert.equal(words(kopen), "nicht anwendbar (KOPEN: nicht anwendbar, weil der Grundriss keine separate Küche hat (keine Küche oder nur offene Küchen))");
    assert.equal(words(none), "nicht anwendbar (ENTH: nicht anwendbar, weil der Grundriss keinen Raum hat, den die Regel betrifft)");
    assert.equal(naSentence([coded(sleeping)]), "1 Zeile nicht anwendbar: Nur nach Norden orientierte Räume (der Grundriss hat kein Schlaf- oder Kinderzimmer)");
  } finally {
    setLang("en");
  }
});

test("the setting performance.shown moves a line between the default view and More; a line with a target always shows", () => {
  const b = G.building;
  const v = panelView(b, { shown: `${PERF_SHOWN}, interior-wall-length` });
  assert.equal(v.rows.at(-1)!.id, "interior-wall-length", "in the file's order, after the last kept line");
  assert.ok(!v.more.some((r) => r.id === "interior-wall-length"));
  const w = panelView(b, { shown: "furnishability-nothing, daylight-depth" });
  assert.deepEqual(w.rows.map((r) => r.id), ["apartment-furniture-score", "daylight-depth", "zoning-paths", "walk-through-rooms", "wet-rooms-outside-wall", "room-elongation"], "the targets stay, the Check goes under More");
  assert.equal(w.more[0].id, CHECK);
  assert.deepEqual(shownOf(" Check ,daylight-depth;; daylight-depth  hall-share"), ["check", "daylight-depth", "hall-share"]);
  assert.deepEqual(shownOf(null), shownOf(PERF_SHOWN));
  // a line given a target in the Design Knowledge comes into the default view without code
  const t = copy(b);
  rowOf(t, "interior-wall-length").target = { better: "lower", value: 0.4, range: null, unit: "", words: "at most 0.4", factor: 1 };
  assert.equal(placeOf(rowOf(t, "interior-wall-length"), shownOf(PERF_SHOWN)), "default");
  // a line no tool computes goes under More (with its analytics request), never into the hidden programme
  const n = copy(rowOf(b, "room-count"));
  n.status = "no_tool";
  assert.equal(placeOf(n, shownOf(PERF_SHOWN)), "more");
});

test("the building: the headlines count units (PERFORMANCE.md 8.2) with the architect's numbers, never a sum or a mean of a design measure", () => {
  // AP46: a row counts its units (rooms, sleeping rooms, wet rooms, halls; the apartment for circulation and wall
  // length); the numbers are those of section 1.2 counted per unit: 3 rooms below 90 (F1-07 Living 42.5, F2-01 Bedroom
  // 79, F2-07 Kitchen 75), 5 rooms walked through (1, 1, 1, 2 in F1-02, F1-05, F1-06, F2-01), no wet room with an outside
  // wall, 15 rooms with dark floor, 11 rooms with more than 4 corners
  const v = panelView(G.building);
  const h = Object.fromEntries(v.rows.map((r) => [r.title, r.headline]));
  assert.equal(h.Check, "7 of 9 valid · F1-05, F1-07");
  assert.equal(h.Furnishability, "3 of 40 rooms below 90 · worst F1-07 Living room: 42.5");
  assert.equal(h["Daylight"], "15 of 21 rooms with dark floor · most F2-06 Living room: 15.6 m²");
  assert.equal(h["Circulation share"], "highest F1-02: 13.6 % · 9 apartments");
  assert.equal(h["Separation of day and sleeping zones"], "2 of 11 sleeping rooms through the day zone · 3 do not apply");
  assert.equal(h["Walk-through rooms"], "5 of 47 rooms only through another room");
  assert.equal(h["Daylight in bathrooms and WCs"], "11 of 11 bathrooms and WCs without an outside wall");
  assert.equal(h["Room proportions"], "all 21 rooms meet at most 2.5 · highest F2-06 Bedroom: 2.4");
  // H105's fix of the measure (2fab15d8): F2-06 and F2-07 have a bedroom beside the living room too, as their issues say
  assert.equal(h["Sleeping rooms beside the day zone"], "5 of 11 sleeping rooms beside a day room");
  const beside = v.rows.find((r) => r.id === "sleeping-beside-day-zone")!;
  assert.deepEqual([...new Set(beside.units!.values.filter((x) => x.yes).map((x) => x.apartment))].sort(), [...new Set(beside.issues.map((i) => i.apartment))].sort(), "the units and the issues name the same apartments");
  const m = Object.fromEntries(v.more.map((r) => [r.title, r.headline]));
  assert.equal(m["Privacy of the sleeping rooms"], "lowest F1-04 Bedroom: 2 doors · 11 sleeping rooms · 3 do not apply");
  assert.equal(m["Simple room shapes"], "11 of 47 rooms with more than 4 corners · most F2-03 Studio: 8 corners");
  assert.equal(m["Interior wall length"], "highest F2-06: 0.33 m/m² · 9 apartments", "H105's fix: the open kitchens' sides left out");
  // none of the old sums: "564.8 m²", "47 rooms", "116.9 m", the mean 96.6
  const all = [...v.rows, ...v.more].map((r) => r.headline).join(" | ");
  // (47 is now the count of the rooms a line counts, "5 of 47 rooms", a denominator of units and no sum of a measure)
  for (const old of ["564.8", "116.9", "96.6", "96.5"]) assert.ok(!all.includes(old), `${old} in ${all}`);
  assert.ok(!/(^|\| )47 rooms/.test(all), "never the sum 47 rooms on its own");
});

test("a count of rooms and a value without a target, on values of their own: rooms in apartments, the worst and the spread", () => {
  const v = panelView(pinned(pinned(G.building, "sleeping-beside-day-zone", BESIDE, "F1-02"), "interior-wall-length", WALL, "F2-06"));
  assert.equal(v.rows.find((r) => r.id === "sleeping-beside-day-zone")!.headline, "3 rooms in 3 apartments · F1-02, F1-07, F2-01");
  assert.equal(v.more.find((r) => r.id === "interior-wall-length")!.headline, "worst F2-06: 0.36 m/m² · spread 0.23 to 0.36 m/m²");
});

test("the marks of the header: the Check counted, rings while only some apartments are counted (good 1, ok 1, bad 5 in the building)", () => {
  const b = panelView(G.building);
  assert.deepEqual(b.marks.counts, { good: 1, ok: 1, bad: 5, none: 0 }, "Daylight judged by its finding (R19, H284)");
  assert.deepEqual(b.marks.ring, { good: true, ok: true, bad: true, none: false });
  assert.equal(b.status, "9/21 designed");
  const marks = Object.fromEntries(b.rows.map((r) => [r.title, `${r.mark}${r.ring ? " ring" : ""}`]));
  assert.deepEqual(marks, {
    Check: "bad ring", Furnishability: "ok ring", Daylight: "bad ring", "Circulation share": "none", "Separation of day and sleeping zones": "bad ring",
    "Walk-through rooms": "bad ring", "Daylight in bathrooms and WCs": "bad ring", "Room proportions": "good ring", "Sleeping rooms beside the day zone": "none",
  });
  // one apartment: filled dots (F2-01: good 3, bad 3 as the sketch; F1-07: the Check and wet rooms bad, furniture ok)
  const one = panelView(G.one_valid);
  assert.deepEqual(one.marks.counts, { good: 3, ok: 0, bad: 4, none: 0 }, "Daylight bad by its finding: one room with dark floor (R19, H284)");
  assert.ok(!one.rows.some((r) => r.ring));
  assert.deepEqual(panelView(G.one_not_valid).marks.counts, { good: 3, ok: 1, bad: 3, none: 0 }, "Daylight bad by its finding (R19, H284)");
  // a systemic miss is one bad line, not nine
  assert.equal(b.rows.filter((r) => r.id === "wet-rooms-outside-wall").length, 1);
});

test("coverage and the outline facts: never a zero for the undesigned, the outline complete from the first minute", () => {
  const b = panelView(G.building);
  assert.deepEqual(b.lines, ["Building · 9 of 21 designed · 0 faded · 0 measuring", "1r 3/7 · 2r 3/6 · 3r 1/2 · 4r 2/4 · 5r 0/2", "Outline: 1457 m² in 21 · through 8, corner 4, single 9"]);
  const f3 = panelView(G.floor_3_nothing_designed);
  assert.equal(f3.nothing, true);
  assert.equal(f3.status, "nothing designed yet");
  assert.deepEqual(f3.marks.counts, { good: 0, ok: 0, bad: 0, none: 0 }, "no marks without a design");
  assert.deepEqual(f3.lines, ["Floor 3 · 0 of 7 designed · 0 faded · 0 measuring", "1r 0/2 · 2r 0/2 · 3r 0/1 · 4r 0/2", "Outline: 487.5 m² in 7 · through 4, single 3"]);
  assert.deepEqual(f3.without, ["F3-01", "F3-02", "F3-03", "F3-04", "F3-05", "F3-06", "F3-07"]);
  for (const r of f3.rows) assert.equal(r.headline, "no design measured yet", r.id);
  const sel = panelView(G.several_with_one_undesigned);
  assert.equal(sel.lines[0], "4 apartments · 3 of 4 designed · 0 faded · 0 measuring · F2-02 no design");
  assert.equal(sel.status, "3/4 designed");
  assert.equal(outlineLine({ apartments: 2, area_m2: 101.25, facade_m: 20, kinds: { through: 0, corner: 1, single: 0, none: 1 }, types: {} }), "Outline: 101.3 m² in 2 · corner 1, no facade 1");
  // a design that does not fit, one measuring, a preview: counted apart and named in the coverage line
  const c = copy(G.building);
  c.coverage = { ...c.coverage!, not_fitting: [{ apartment: "F1-02", design: "J5/F1-02/A", why: "the walls moved" }], computing: ["F1-04", "F2-01"], preview: 1 };
  const cv = panelView(c);
  assert.equal(cv.lines[0], "Building · 9 of 21 designed · 1 faded · 2 measuring · 1 preview");
  assert.equal(cv.status, "9/21 designed · measuring 2");
});

test("several apartments of a selection: the counts with their denominators; all that miss are named when few", () => {
  const v = panelView(G.several_with_one_undesigned);
  const h = Object.fromEntries(v.rows.map((r) => [r.title, r.headline]));
  assert.equal(h.Check, "2 of 3 valid · F1-05");
  assert.equal(h.Furnishability, "1 of 11 rooms below 90 · worst F2-01 Bedroom: 79");
  assert.equal(h["Separation of day and sleeping zones"], "2 of 2 sleeping rooms through the day zone · 1 does not apply");
  assert.equal(h["Walk-through rooms"], "4 of 13 rooms only through another room");
  assert.equal(h["Daylight in bathrooms and WCs"], "3 of 3 bathrooms and WCs without an outside wall");
  assert.ok(SYSTEMIC > 3);
  const m = Object.fromEntries(v.more.map((r) => [r.title, r.headline]));
  assert.equal(m["Privacy of the sleeping rooms"], "lowest F1-02 Bedroom: 3 doors · 2 sleeping rooms · 1 does not apply");
  // a row without units speaks of apartments, as before
  const nu = copy(G.several_with_one_undesigned);
  rowOf(nu, "walk-through-rooms").units = null;
  assert.equal(panelView(nu).rows.find((r) => r.id === "walk-through-rooms")!.headline, "0 of 3 meet · F2-01 (2), F1-02, F1-05");
});

test("one apartment (F2-01, the sketch): the header with the outline facts, the programme, each row's value with its target", () => {
  const v = panelView(G.one_valid);
  assert.equal(v.one, true);
  assert.equal(v.status, "");
  assert.deepEqual(v.lines, ["F2-01 · 2r as briefed · 50.8 m² · corner N W · 14.4 m facade · J8-A", "Living, Kitchen, Bedroom, Hall, Bath · sleeps 2"]);
  const h = Object.fromEntries(v.rows.map((r) => [r.title, r.headline]));
  assert.deepEqual(h, {
    Check: "valid",
    Furnishability: "94.8, at least 90",
    Daylight: "2.7 m² (6.4 %)",
    "Circulation share": "6.9 %",
    "Separation of day and sleeping zones": "1, target 0",
    "Walk-through rooms": "2, target 0",
    "Daylight in bathrooms and WCs": "0 %, at least 100 %",
    "Room proportions": "1.2, at most 2.5",
    "Sleeping rooms beside the day zone": "1 room",
  });
  // the rooms follow as references: the issues of the row, in the plan's letters with the drawing's names
  const walk = v.rows.find((r) => r.id === "walk-through-rooms")!;
  assert.deepEqual(walk.issues.map((i) => [i.words, i.room?.key]), [["Kitchen: through Living", "b"], ["Bedroom: through Living", "c"]]);
  const more = Object.fromEntries(v.more.map((r) => [r.title, r.headline]));
  assert.deepEqual(more, { "Privacy of the sleeping rooms": "3 doors", "Daylight in the hall": "3.5 m²", "Simple room shapes": "0 rooms", "Interior wall length": "0.32 m/m²" });
});

test("one apartment not valid (F1-07): the Check's failures as references, the outline's area with the net area of the design, a loggia taken out", () => {
  const v = panelView(G.one_not_valid);
  assert.equal(v.lines[0], "F1-07 · 4r as briefed · 114.1 m² (net 104.7) · through N E S · 30.6 m facade · J10-A");
  assert.equal(v.lines[1], "Living, Kitchen (open), Bedroom, Child ×2, Hall, Bath, WC · sleeps 4");
  const check = v.rows[0];
  assert.equal(check.headline, "not valid");
  assert.equal(check.mark, "bad");
  assert.deepEqual(check.issues.map((i) => i.words), ["Living: the furniture does not fit: no place for Dining", "Furniture score 87.0, the threshold is 90: lowest rooms Living 43"]);
  assert.equal(v.rows.find((r) => r.id === "apartment-furniture-score")!.mark, "ok", "87.0 is within a tenth of 90");
});

test("one apartment without a design: the outline facts and 'no design yet', no programme, no marks", () => {
  const a = copy(G.several_with_one_undesigned);
  const one: PerfAnswer = {
    ...a,
    scope: { kind: "apartments", label: "F2-02", apartments: ["F2-02"] },
    rows: a.rows.map((r) => ({ ...r, per_apartment: r.per_apartment.filter((e) => e.apartment === "F2-02"), counts: { ...r.counts, apartments: 1, with_design: 0, without_design: 1, counted: 0, not_applicable: 0 } })),
    check: { ...a.check!, per_apartment: a.check!.per_apartment.filter((e) => e.apartment === "F2-02"), counts: { ...a.check!.counts, apartments: 1, counted: 0, valid: 0, not_valid: 0 }, issues: [], issues_total: 0 },
    apartments: a.apartments!.filter((x) => x.apartment === "F2-02"),
    outline: { "F2-02": a.outline!["F2-02"] },
    coverage: { ...a.coverage!, apartments: 1, designed: 0, without_design: ["F2-02"], by_type: { "5r": { apartments: 1, designed: 0 } } },
  };
  const v = panelView(one);
  assert.equal(v.nothing, true);
  assert.equal(v.status, "no design yet");
  const o = a.outline!["F2-02"];
  assert.equal(v.lines.length, 1, v.lines.join(" | "));
  assert.ok(v.lines[0].startsWith(`F2-02 · ${o.type} · `), v.lines[0]);
  assert.ok(!v.lines[0].includes("as briefed"));
  assert.deepEqual(v.marks.counts, { good: 0, ok: 0, bad: 0, none: 0 });
  assert.equal(apartmentHead(one, "F2-02"), v.lines[0]);
});

test("a selected room brings its rows first, with the issues that name it", () => {
  const sel: SelectionItem[] = [{ apartment: "F2-01", room: { key: "a", name: "Living room" }, design: "J8/F2-01/A" }];
  const v = panelView(G.one_valid, { selection: sel });
  const touched = v.rows.filter((r) => r.touches).map((r) => r.id);
  assert.deepEqual(touched, ["daylight-depth", "zoning-paths", "walk-through-rooms", "sleeping-beside-day-zone"], "the rooms through or beside the living room");
  assert.deepEqual(v.rows.slice(0, touched.length).map((r) => r.id), touched);
  // the building keeps its order (the rows are not re-sorted for several)
  assert.equal(panelView(G.building, { selection: sel }).rows[0].id, CHECK);
});

test("words: titles, ids, design labels, the type as drawn against the brief", () => {
  assert.equal(titleOf("Walk-through rooms. "), "Walk-through rooms");
  assert.equal(idsWords(["a", "b", "c", "d", "e", "f"]), "a, b, c, d +2");
  assert.equal(designLabel("J8/F2-01/A"), "J8-A");
  assert.equal(designLabel("draft"), "draft");
  assert.equal(designLabel(null), null);
  assert.deepEqual(notAsBriefed(G.building.rows, G.building.outline), []);
  const c = copy(G.building);
  const drawn = rowOf(c, "apartment-type-drawn").per_apartment.find((e) => e.apartment === "F1-04")!;
  drawn.value = "2r";
  assert.deepEqual(notAsBriefed(c.rows, c.outline), ["F1-04 2r drawn, 3r briefed"]);
  assert.equal(panelView(c).lines.at(-1), "Not as briefed: F1-04 2r drawn, 3r briefed");
  assert.equal(programmeLine([]), null);
});

test("a row's strip values: the share for Dark area, the type for the lanes, marks per apartment against the target", () => {
  const dark = rowOf(G.building, "daylight-depth");
  const e = stripEntries(dark);
  assert.equal(e.length, 9);
  assert.deepEqual(e.find((x) => x.apartment === "F1-05"), { apartment: "F1-05", type: "1r", value: 0.4167, mark: "none", draft: false, preview: false });
  const s = stripSpec(dark, e)!;
  assert.deepEqual([s.percent, s.integer, s.worse], [true, false, "higher"]);
  const fur = rowOf(G.building, "apartment-furniture-score");
  const fe = stripEntries(fur);
  assert.deepEqual(fe.map((x) => `${x.apartment} ${x.mark}`), ["F1-02 good", "F1-04 good", "F1-05 good", "F1-06 good", "F1-07 ok", "F2-01 good", "F2-03 good", "F2-06 good", "F2-07 good"]);
  const walk = rowOf(G.building, "walk-through-rooms");
  assert.deepEqual(stripSpec(walk), { percent: false, integer: true, unit: "rooms", target: targetOf(walk), worse: null });
  const privacy = stripSpec(rowOf(G.building, "door-depth"))!;
  assert.equal(privacy.worse, "lower", "the shallowest is the worst");
  assert.equal(stripSpec(rowOf(G.building, "net-floor-area")), null, "an outline fact has no strip");
});

test("a headline without anything counted says so, in words", () => {
  const r = copy(rowOf(G.building, "walk-through-rooms")) as PerfRow;
  r.per_apartment = r.per_apartment.map((e) => ({ ...e, strip: null, state: e.state === "ok" ? "computing" : e.state }));
  r.counts = { ...r.counts, counted: 0, computing: 9 };
  assert.equal(headline(r, [], stripSpec(r, []), targetOf(r)), "measuring 9");
  r.counts = { ...r.counts, computing: 0, failed: 2 };
  assert.equal(headline(r, [], null, targetOf(r)), "measuring failed for 2");
});

// R19 (review round 2, H284): the dot before a measure's name means one thing everywhere. A line with a threshold and
// data is good, ok or bad by its data: the target of its measures line, else the finding of its units (Daylight: a room
// with floor farther than 3.75 m from a window; PERFORMANCE.md 8.1); a ring while only some apartments are counted. A
// line with data but no threshold is "open" (a grey dash, not judged); "none" (a faint grey dot) only without data.
test("R19: the dot before a measure's name: judged by the target or the units' finding, open without a threshold, none only without data", () => {
  const b = panelView(G.building);
  const dots = Object.fromEntries(b.rows.map((r) => [r.title, `${r.dot}${r.ring ? " ring" : ""}`]));
  assert.deepEqual(dots, {
    Check: "bad ring", Furnishability: "ok ring", Daylight: "bad ring", "Circulation share": "open", "Separation of day and sleeping zones": "bad ring",
    "Walk-through rooms": "bad ring", "Daylight in bathrooms and WCs": "bad ring", "Room proportions": "good ring", "Sleeping rooms beside the day zone": "open",
  });
  const daylight = b.rows.find((r) => r.id === "daylight-depth")!;
  assert.equal(daylight.mark, "bad", "counted in the header as a bad line");
  assert.match(daylight.why, /15 of 21 rooms with dark floor/);
  assert.match(b.rows.find((r) => r.id === "hall-share")!.why, /no threshold/);
  assert.equal(b.marks.counts.bad, 5, "Daylight joins the four bad lines");
  // one apartment whose rooms are all simple: good by the finding; with a dark room: bad
  const corners = panelView(G.one_valid).more.concat(panelView(G.one_valid).rows).find((r) => r.id === "room-corners");
  if (corners) assert.equal(corners.dot, "good");
  assert.equal(panelView(G.one_not_valid).rows.find((r) => r.id === "daylight-depth")!.dot, "bad");
  // nothing designed: no data on any line, whatever its threshold
  const f3 = panelView(G.floor_3_nothing_designed);
  assert.deepEqual([...new Set(f3.rows.map((r) => r.dot))], ["none"]);
  assert.ok(f3.rows.every((r) => /no data/.test(r.why)));
});

test("a row that brings its own headline (the Shafts line, H312, IN84) shows it as is, under More, with no threshold", () => {
  const c = copy(G.building);
  const base = rowOf(c, "hall-share");
  const units = base.units ? { ...copy(base.units), target: null } : null;
  const headline = "8 shafts for 20 apartments · 22 if every apartment had its own · 18 with a long pipe · optimal";
  const detail = "Each apartment on its own, no sharing: F1-01 1 · F1-02 2 (together 3).";
  c.rows.push({ ...copy(base), id: "shafts", title: "Shafts", headline, detail, target: null, units });
  const v = panelView(c, { main: ["daylight-depth", "apartment-furniture-score", "hall-share", "room-elongation"] });
  const r = v.more.find((x) => x.id === "shafts");
  assert.ok(r, "the Shafts line is under More");
  assert.equal(r!.headline, headline);
  assert.equal(r!.row?.detail, detail, "the expanded row has each apartment's own number");
  // no threshold and no grading (IN84): no target, the open dot of a line with data and no threshold
  assert.equal(r!.target, null);
  assert.equal(r!.dot, "open");
  // a row without its own headline keeps the page's words
  assert.equal(v.rows.find((x) => x.id === "hall-share")!.headline, panelView(G.building, { main: ["hall-share"] }).rows[0].headline);
});
