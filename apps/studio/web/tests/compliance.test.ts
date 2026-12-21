// The chat's criteria cards and the compliance table (studio/changeCommands.ts, ui/ChangeCards.tsx, studio/compliance.ts,
// ui/ComplianceCard.tsx): a criteria card read with its name, before and after, source and count; the cards of one
// document drawn as a group with the group's count and its own Apply all; a run that waits for the criteria cards
// before it; the compliance table read (a rule without a check is never read as met), its headline, its rows with the
// failing apartments folded, and the failing rooms as one flat list for a drawing on the plan. The shapes are the
// server's (changecmd.py, comply.py).
import { test } from "node:test";
import { setLang } from "@spatialtimber/ui/lang";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { applied, changeCardOf, changeCountOf, changeGroupOf, forgetChanges, ruleWords, setChangeHost } from "../src/studio/changeCommands";
import type { ChangeCard } from "../src/studio/changeCommands";
import { limitWords, complianceNotes, complianceOf, complianceSummary, failWords, failingRooms } from "../src/studio/compliance";
import { normChat } from "../src/studio/normalize";
import { ChangeCardView, ChangeCards, RUN_WAITS } from "../src/ui/ChangeCards";
import { ComplianceCardView, ComplianceCards } from "../src/ui/ComplianceCard";
import { setServerTables } from "../src/texts/server";

const COUNT = { interiors: 18, before: 18, after: 15, unknown: 0, no_longer: ["F1-02"], newly: [], archive: null, words: "Interiors in use: 18 of 18 comply now, 15 of 18 would after this change." };
const GROUP_COUNT = { ...COUNT, after: 11, archive: { complies: 546, interiors: 1762 }, words: "Interiors in use: 18 of 18 comply now, 11 of 18 would after all 2 changes. Archive: 546 of 1,762 interiors would comply." };
const rawCard = (id: number, over: Record<string, unknown> = {}) => ({
  type: "change",
  id,
  title: "No elongated habitable rooms: 2.5 to 2.0",
  words: 'Sets the number of the criterion "No elongated habitable rooms" from 2.5 to 2.0 in the Design Brief.',
  effect: "The criteria change at once.",
  state: "open",
  outcome: null,
  command: { do: "criterion", id: "max-elongation", value: "2.0", index: 0 },
  name: "No elongated habitable rooms",
  before: "2.5",
  after: "2.0",
  source: { document: "Funding rules.pdf", rule: "3.2", words: "Habitable rooms at most 2.0 times as long as wide" },
  count: COUNT,
  group: 2,
  ...over,
});
const SWITCH = { command: { do: "criterion", id: "max-room-area", on: true }, title: "Switch on: Maximum room areas", name: "Maximum room areas", before: "off", after: "on", source: { document: "Funding rules.pdf", rule: "Section 2", words: "No room above its maximum area" } };
const RUN = { type: "change", id: 4, title: "Run Apartments and Walls again", words: "Presses the Run button.", effect: "Every apartment is placed anew.", state: "open", outcome: null, command: { do: "run", from: "apartments" } };
const GROUP = { type: "change_group", id: 2, title: "Funding rules.pdf", cards: [2, 3], count: GROUP_COUNT };
const card = (raw: unknown): ChangeCard => {
  const c = changeCardOf(raw);
  assert.ok(c);
  return c;
};
const deps = { act: async () => ({}) };

test("a criteria card is read with its name, before and after, source, count and group", () => {
  const c = card(rawCard(2));
  assert.deepEqual([c.name, c.before, c.after, c.group], ["No elongated habitable rooms", "2.5", "2.0", 2]);
  assert.deepEqual(c.source, { document: "Funding rules.pdf", rule: "3.2", words: "Habitable rooms at most 2.0 times as long as wide" });
  assert.deepEqual(c.count, { words: COUNT.words, interiors: 18, before: 18, after: 15, unknown: 0, archive: null });
  assert.deepEqual(c.command, { do: "criterion", id: "max-elongation", value: "2.0", index: 0 });
  // each part is read alone: a card of round 2 (none of them) is still a card, and half a pair is left out
  const plain = card(rawCard(2, { name: undefined, before: undefined, after: undefined, source: undefined, count: undefined, group: undefined }));
  assert.deepEqual(Object.keys(plain).sort(), ["command", "effect", "id", "outcome", "state", "title", "words"]);
  assert.equal(card(rawCard(2, { after: undefined })).before, undefined);
  assert.equal(card(rawCard(2, { source: { document: "D.pdf" } })).source, undefined);
  assert.equal(card(rawCard(2, { source: { document: "D.pdf", words: "w" } })).source?.rule, null);
  assert.equal(card(rawCard(2, { count: { interiors: 3 } })).count, undefined);
  assert.equal(card(rawCard(2, { group: "2" })).group, undefined);
  // the fields belong to criteria cards only
  assert.equal(card({ ...RUN, name: "x", before: "a", after: "b", group: 2 }).name, undefined);
  // a count that could not be made keeps its line and has no numbers
  assert.deepEqual(changeCountOf({ words: "It could not be counted.", interiors: 0, before: null, after: null, unknown: 0, archive: null }), { words: "It could not be counted.", interiors: 0, before: null, after: null, unknown: 0, archive: null });
  assert.deepEqual(changeCountOf(GROUP_COUNT)?.archive, { complies: 546, interiors: 1762 });
  assert.equal(changeCountOf(null), null);
  // the group
  assert.deepEqual(changeGroupOf(GROUP), { id: 2, title: "Funding rules.pdf", cards: [2, 3], count: changeCountOf(GROUP_COUNT), kind: "criteria", verified: false });
  for (const bad of [null, { ...GROUP, type: "change" }, { ...GROUP, cards: [] }, { ...GROUP, title: "" }, { ...GROUP, id: 0 }]) assert.equal(changeGroupOf(bad), null);
  assert.equal(changeGroupOf({ ...GROUP, count: undefined })?.count, null);
  assert.equal(ruleWords("3.2"), "rule 3.2");
  assert.equal(ruleWords("Section 2"), "Section 2");
  // the chat's turn carries the group beside its cards
  const chat = normChat({ running: false, turns: [{ n: 1, user: "x", state: "done", cards: [GROUP, rawCard(2), rawCard(3, SWITCH), RUN] }] }, "F");
  assert.deepEqual(chat.turns[0].changeGroups?.map((g) => [g.id, g.cards]), [[2, [2, 3]]]);
  assert.deepEqual(chat.turns[0].changeCards?.map((c) => [c.id, c.group ?? null]), [[2, 2], [3, 2], [4, null]]);
});

test("a criteria card shows the name, before and after, the rule and the count", () => {
  const html = renderToStaticMarkup(createElement(ChangeCardView, { card: card(rawCard(2)), wait: null, busy: false, onApply: () => {}, onNotNow: () => {} }));
  assert.match(html, /<span class="sn-options-from">Change · Criteria · rule 3\.2<\/span>/);
  assert.match(html, /<p class="sn-options-q">No elongated habitable rooms<\/p>/);
  assert.match(html, /<p class="sn-chdelta"[^>]*><span>2\.5<\/span><span aria-hidden="true">→<\/span><strong>2\.0<\/strong><\/p>/);
  assert.match(html, /<p class="sn-chsource" title="Funding rules\.pdf">Habitable rooms at most 2\.0 times as long as wide \(Funding rules\.pdf\)<\/p>/);
  assert.match(html, /<p class="sn-chcount">Interiors in use: 18 of 18 comply now, 15 of 18 would after this change\.<\/p>/);
  assert.match(html, /<p class="sn-archive-note">The criteria change at once\.<\/p>/);
  assert.match(html, />Apply<\/button>/);
  assert.match(html, />Not now<\/button>/);
  // a switch: off to on; inside a group the document is the heading, not repeated on the card
  const sw = renderToStaticMarkup(createElement(ChangeCardView, { card: card(rawCard(3, SWITCH)), wait: null, busy: false, onApply: () => {}, onNotNow: () => {}, grouped: true }));
  assert.match(sw, /Change · Criteria · Section 2</);
  assert.match(sw, /<span>off<\/span><span aria-hidden="true">→<\/span><strong>on<\/strong>/);
  assert.match(sw, /<p class="sn-chsource" title="Funding rules\.pdf">No room above its maximum area<\/p>/);
  // a card without the new fields is drawn as before: its title and its sentence
  const old = renderToStaticMarkup(createElement(ChangeCardView, { card: card(rawCard(2, { name: undefined, source: undefined, count: undefined })), wait: null, busy: false, onApply: () => {}, onNotNow: () => {} }));
  assert.match(old, /<span class="sn-options-from">Change · Criteria<\/span><p class="sn-options-q">No elongated habitable rooms: 2\.5 to 2\.0<\/p><p class="sn-archive-note">Sets the number/);
  assert.doesNotMatch(old, /sn-chdelta|sn-chsource|sn-chcount/);
  for (const h of [html, sw, old]) assert.doesNotMatch(h, /style=|#[0-9a-fA-F]{3,6}\b|font-family/);
});

test("the cards of one document stand in a group with its count and its own Apply all; a run after them waits", () => {
  forgetChanges();
  setChangeHost({ folder: "F", wait: null, run: async () => applied("x") });
  const groups = [changeGroupOf(GROUP)!];
  const cards = [card(rawCard(2)), card(rawCard(3, SWITCH)), card(RUN)];
  const html = renderToStaticMarkup(createElement(ChangeCards, { cards, groups, folder: "F", deps }));
  const group = /<div class="sn-archive sn-chgroup" data-change-group="2">(.*?)<\/div><div class="sn-archive sn-change s-open" data-change="4">/.exec(html);
  assert.ok(group, html);
  assert.match(group[1], /^<span class="sn-options-from">Criteria from a document · 2 changes<\/span><p class="sn-options-q">Funding rules\.pdf<\/p><p class="sn-archive-note">Rules as the studio agent read them in the document, not verified\.<\/p><p class="sn-chcount">Interiors in use: 18 of 18 comply now, 11 of 18 would after all 2 changes\. Archive: 546 of 1,762 interiors would comply\.<\/p>/);
  assert.equal((group[1].match(/data-change="/g) ?? []).length, 2);
  assert.match(group[1], /sn-confirm-all[^>]*>Apply all 2<\/button>$/);
  assert.doesNotMatch(group[1], /\(Funding rules\.pdf\)/);
  // per card Apply and Not now stay
  assert.equal((group[1].match(/>Apply<\/button>/g) ?? []).length, 2);
  assert.equal((group[1].match(/>Not now<\/button>/g) ?? []).length, 2);
  // the run stands outside the group and waits for its cards; it is no part of an Apply all
  const run = html.slice(html.indexOf('data-change="4"'));
  assert.match(run, /st-btn--primary" disabled=""[^>]*>Apply<\/button>/);
  assert.ok(run.includes(`<span class="sn-archive-sum">${RUN_WAITS}</span>`));
  assert.equal((html.match(/Apply all/g) ?? []).length, 1);
  // the criteria applied (or put aside): the run can be pressed, the group has no Apply all left
  const after = [card(rawCard(2, { state: "applied", outcome: "The criterion's number is 2.0 in the Design Brief." })), card(rawCard(3, { ...SWITCH, state: "dismissed" })), card(RUN)];
  const done = renderToStaticMarkup(createElement(ChangeCards, { cards: after, groups, folder: "F", deps }));
  assert.doesNotMatch(done, /Apply all/);
  assert.doesNotMatch(done.slice(done.indexOf('data-change="4"')), /disabled|Apply the criteria cards above first/);
  // one of the two applied: one open card in the group, no Apply all for one, the run still waits
  const half = renderToStaticMarkup(createElement(ChangeCards, { cards: [after[0], cards[1], cards[2]], groups, folder: "F", deps }));
  assert.doesNotMatch(half, /Apply all/);
  assert.ok(half.includes(RUN_WAITS));
  // the counts were made against the criteria at the offer: once a card of the document has changed them, none is shown
  assert.equal((html.match(/sn-chcount/g) ?? []).length, 3);
  assert.doesNotMatch(half, /sn-chcount/);
  assert.doesNotMatch(done, /sn-chcount/);
  // a card that names a group the turn does not carry is drawn alone, as a card of its own
  const loose = renderToStaticMarkup(createElement(ChangeCards, { cards, groups: [], folder: "F", deps }));
  assert.doesNotMatch(loose, /sn-chgroup/);
  assert.match(loose, /sn-confirm-all[^>]*>Apply all 3<\/button>/);
  assert.doesNotMatch(loose, /Apply the criteria cards above first/);
  // a run is going: the group's Apply all is off too
  setChangeHost({ folder: "F", wait: "Waits until the run has ended.", run: async () => applied("x") });
  assert.match(renderToStaticMarkup(createElement(ChangeCards, { cards, groups, folder: "F", deps })), /sn-confirm-all" disabled=""/);
  forgetChanges();
  const src = readFileSync(new URL("../src/ui/ChangeCards.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b|font-family|rgb\(/);
});

// ── the compliance table ────────────────────────────────────────────────────────────────────────────────────────────

const TABLE = {
  type: "compliance",
  id: 1,
  format: "stc-studio-compliance@1",
  document: "Funding rules.pdf",
  subdivision: "S2",
  apartments: { total: 19, checked: 18, measured: 18, ids: ["F1-01", "F1-02"], left_out: [{ apartment: "F2-01", why: "no interior in use" }], kept: [{ apartment: "F1-02", design: "J1/F1-02/A", run: "F5", why: "5 interiors of this shape, none complies" }] },
  rules: [
    { rule: "2.1", source: "Minimum room areas by type", criterion: "min-room-area", name: "Minimum room areas", limit: null, project: { on: true, value: null }, differs: false, checkable: true, why: null, pass: 18, fail: 0, unknown: 0, failing: [] },
    {
      rule: "3.2",
      source: "Habitable rooms at most 2.0 times as long as wide",
      criterion: "max-elongation",
      name: "No elongated habitable rooms",
      limit: "2.0",
      project: { on: true, value: "2.5" },
      differs: true,
      checkable: true,
      why: null,
      pass: 15,
      fail: 3,
      unknown: 0,
      failing: [
        { apartment: "F1-02", design: "J6/F1-02/A", floor: 0, words: "Studio 'a' 2.0504 against 2 times", rooms: [{ room: "a", name: "Studio", measured: 2.0504, limit: 2, unit: "times", words: "room 'a' (Studio): value 2.05042, needs 2" }] },
        { apartment: "F3-02", design: "J6/F3-02/A", floor: 2, words: "Bedroom 'h' 2.0504 against 2 times", rooms: [{ room: "h", name: "Bedroom", measured: 2.0504, limit: 2, unit: "times", words: null }] },
      ],
    },
    { rule: "3.4", source: "Furniture score of at least 97", criterion: "furniture-quality-threshold", name: "Furniture score", limit: "97", project: { on: true, value: "90" }, differs: true, checkable: true, why: null, pass: 17, fail: 1, unknown: 0, failing: [{ apartment: "F2-07", design: "J6/F2-07/A", floor: 1, words: "furniture score 96.25 against at least 97", rooms: [], measured: 96.25, limit: 97, unit: "points" }] },
    { rule: "4.2", source: "A hall is at most 1.5 m wide", criterion: "max-hall-width", name: "Maximum hall width", limit: "1.725 m", project: { on: false, value: "1.725 m" }, differs: true, checkable: false, why: "the studio has no check that reads this line", pass: 0, fail: 0, unknown: 0, failing: [] },
    { rule: "5.1", source: "Bicycle storage for every apartment", criterion: null, name: null, limit: null, project: null, differs: false, checkable: false, why: "no check for bicycle storage", pass: 0, fail: 0, unknown: 0, failing: [] },
  ],
  all: { rules: 3, pass: 14, fail: 4, unknown: 0, failing: [{ apartment: "F1-02", rules: ["3.2"] }] },
  unmapped: 1,
};

test("the compliance table is read; a rule without a check is never read as met", () => {
  const c = complianceOf(TABLE);
  assert.ok(c);
  assert.deepEqual([c.id, c.document, c.subdivision, c.rules.length], [1, "Funding rules.pdf", "S2", 5]);
  assert.deepEqual(c.apartments, { total: 19, checked: 18, ids: ["F1-01", "F1-02"], leftOut: [{ apartment: "F2-01", why: "no interior in use" }], kept: [{ apartment: "F1-02", why: "5 interiors of this shape, none complies" }] });
  assert.deepEqual(c.all, { rules: 3, pass: 14, fail: 4, unknown: 0, failing: [{ apartment: "F1-02", rules: ["3.2"] }], notMeasured: [], locked: [] });
  assert.equal(c.stale, false);
  assert.deepEqual(c.rules.map((r) => [r.rule, r.checkable, r.pass, r.fail]), [["2.1", true, 18, 0], ["3.2", true, 15, 3], ["3.4", true, 17, 1], ["4.2", false, 0, 0], ["5.1", false, 0, 0]]);
  assert.deepEqual(c.rules[1].project, { on: true, value: "2.5" });
  assert.equal(c.rules[1].differs, true);
  assert.deepEqual(c.rules[1].failing[0].rooms[0], { room: "a", name: "Studio", measured: 2.0504, limit: 2, unit: "times", words: "room 'a' (Studio): value 2.05042, needs 2" });
  // a rule said to be checkable without a line is not: nothing counts as met by default
  assert.equal(complianceOf({ ...TABLE, rules: [{ rule: "9", source: "s", criterion: null, checkable: true, pass: 18 }] })?.rules[0].checkable, false);
  assert.equal(complianceOf({ ...TABLE, rules: [{ rule: "9", source: "s", criterion: "x", pass: 18 }] })?.rules[0].checkable, false);
  for (const bad of [null, { ...TABLE, type: "change" }, { ...TABLE, document: "" }, { ...TABLE, rules: [] }, { ...TABLE, id: "1" }]) assert.equal(complianceOf(bad), null);
  // the chat's turn carries it
  const chat = normChat({ running: false, turns: [{ n: 1, user: "x", state: "done", cards: [TABLE] }] }, "F");
  assert.equal(chat.turns[0].compliance?.[0].document, "Funding rules.pdf");
  assert.equal(chat.turns[0].changeCards, undefined);
});

test("the headline and the notes say what was checked and what was not", () => {
  const c = complianceOf(TABLE)!;
  assert.equal(complianceSummary(c), "14 of 18 interiors in use meet all 3 rules checked.");
  assert.deepEqual(complianceNotes(c), ["2 rules have no check in the Design Studio and are not counted.", "Without an interior in use: F2-01.", "Not made anew: the last run of Apartments placed no interior for F1-02, so it keeps its earlier one."]);
  assert.equal(complianceSummary(complianceOf({ ...TABLE, rules: [TABLE.rules[0]], all: { rules: 1, pass: 1, fail: 0, unknown: 0, failing: [] } })!), "1 of 1 interior in use meets the one rule checked.");
  assert.equal(complianceSummary(complianceOf({ ...TABLE, rules: [TABLE.rules[4]] })!), "None of the document's rules has a check in the Design Studio.");
  assert.equal(complianceSummary(complianceOf({ ...TABLE, apartments: { total: 19, checked: 0 }, all: { rules: 3, pass: 0, fail: 0, unknown: 0 } })!), "No interior is in use yet, so nothing was checked.");
  const unmeasured = complianceOf({ ...TABLE, all: { rules: 3, pass: 0, fail: 0, unknown: 18 } })!;
  assert.equal(complianceSummary(unmeasured), "The interiors in use have no stored measurements, so nothing was checked.");
  assert.ok(complianceNotes(unmeasured).includes("18 interiors are not measured."));
  assert.equal(failWords(c.rules[1].failing[0]), "Studio 2.05 against 2 times");
  assert.equal(failWords(c.rules[2].failing[0]), "96.25 against 97 points");
  // a room's name in the language shown: German by ui's name of the type, also for the names the checks show a type by
  const kitchen = { apartment: "F3-04", design: null, floor: 2, words: null, rooms: [{ room: "g", name: "Open kitchen zone", measured: 4.2, limit: 6, unit: "m²", words: null }, { room: "c", name: "Hall", measured: null, limit: null, unit: null, words: null }], measured: null, limit: null, unit: null };
  assert.equal(failWords(kitchen), "Open kitchen zone 4.2 against 6 m²; Hall");
  setLang("de");
  try {
    assert.equal(failWords(kitchen), "Offene Küche 4,2 gegenüber 6 m²; Flur");
  } finally {
    setLang("en");
  }
  assert.equal(failWords({ apartment: "F1-01", design: null, floor: null, words: "a wall steps aside", rooms: [], measured: null, limit: null, unit: null }), "a wall steps aside");
});

test("German: a number's unit and its decimal comma, and the check's own words by their codes", () => {
  const stc = (l: string) => JSON.parse(readFileSync(new URL(`../../../../stc/src/stc/text/${l}.json`, import.meta.url), "utf8")) as { sentences: Record<string, string>; names: Record<string, Record<string, string>> };
  const c = complianceOf(TABLE)!;
  // the check's words of a failing apartment as the server sends them, part by part (`comply.words_codes`)
  const missing = "R1: fail: a WC is missing (the table Room types in a 4-room apartment); zones: 0 loggia zone(s) where the table asks for 1 in a 4-room apartment";
  const coded = complianceOf({ ...TABLE, rules: [{ ...TABLE.rules[0], fail: 3, failing: [
    { apartment: "F1-04", design: "J1/F1-04/A", floor: 1, words: "the plan has no storage room", rooms: [],
      words_codes: [{ text: "the plan has no storage room", code: "check.why.no_zone", params: { zone: "storage room" } }] },
    { apartment: "F1-05", design: "J1/F1-05/A", floor: 1, words: "living area 34.92 m² is below 35 m²", rooms: [],
      words_codes: [{ text: "living area 34.92 m² is below 35 m²", code: "check.fail.living.below", params: { a: 34.92, lim: 35 } }] },
    { apartment: "F1-07", design: "J1/F1-07/A", floor: 1, words: missing, rooms: [],
      words_codes: [{ text: "a WC is missing (the table Room types in a 4-room apartment)", code: "check.fail.room_missing.apt", params: { room: "WC", n: 4 } },
                    { text: "0 loggia zone(s) where the table asks for 1 in a 4-room apartment", code: "check.fail.zone_count", params: { n: 0, zone: "loggia", lo: 1, k: 4 } }] },
    // words the server has no code for: as sent
    { apartment: "F1-08", design: "J1/F1-08/A", floor: 1, words: "R8: fail", rooms: [], words_codes: [{ text: "R8: fail", code: null, params: {} }] },
  ] }] })!;
  const fails = coded.rules[0].failing;
  // English: the words as sent, whatever codes stand beside them
  assert.deepEqual(fails.map(failWords), ["the plan has no storage room", "living area 34.92 m² is below 35 m²", missing, "R8: fail"]);
  assert.equal(limitWords("2.5 m"), "2.5 m");
  setServerTables({ lang: "de", sentences: stc("de").sentences, names: stc("de").names });
  setLang("de");
  try {
    // "times" and "points" in German, the numbers with their comma
    assert.equal(failWords(c.rules[1].failing[0]), "Wohn- und Schlafraum 2,05-fach gegenüber 2-fach");
    assert.equal(failWords(c.rules[2].failing[0]), "96,25 gegenüber 97 Punkten");
    assert.equal(failWords({ apartment: "F1-01", design: null, floor: null, words: null, rooms: [{ room: "b", name: "Bedroom", measured: 9, limit: 8, unit: "corners", words: null }], measured: null, limit: null, unit: null }), "Schlafzimmer 9 gegenüber 8 Ecken");
    assert.equal(failWords({ apartment: "F1-01", design: null, floor: null, words: null, rooms: [{ room: "c", name: "Hall", measured: 1.05, limit: 1.1, unit: "m", words: null }], measured: null, limit: null, unit: null }), "Flur 1,05 gegenüber 1,1 m");
    // the number a rule was checked at, as the line writes it
    assert.equal(limitWords("2.5 m"), "2,5 m");
    assert.equal(limitWords("35 m², 41.5 m²"), "35 m², 41,5 m²");
    assert.equal(limitWords("60"), "60");
    // the check's own words
    assert.deepEqual(fails.map(failWords), [
      "Grundriss ohne Abstellraum",
      "Wohnfläche 34,92 m², Mindestwert 35 m²",
      "WC fehlt (Tabelle Raumtypen, 4-Zimmer-Wohnung); Loggia: 0 vorhanden, die Tabelle verlangt 1 (4-Zimmer-Wohnung)",
      "R8: fail",
    ]);
    // a table of a server before the codes: as sent
    assert.equal(failWords({ ...fails[0], wordsCodes: null }), "the plan has no storage room");
    // the table's row shows the limit with its comma
    const html = renderToStaticMarkup(createElement(ComplianceCardView, { card: complianceOf({ ...TABLE, rules: [{ ...TABLE.rules[1], limit: "2.5" }] })! }));
    assert.match(html, /: 2,5</);
    assert.match(html, /Wohn- und Schlafraum 2,05-fach gegenüber 2-fach/);
    assert.doesNotMatch(html, /against|: 2\.5</);
  } finally {
    setLang("en");
  }
});

test("the table: one row a rule, the failing apartments folded, the rules without a check marked", () => {
  const c = complianceOf(TABLE)!;
  const html = renderToStaticMarkup(createElement(ComplianceCardView, { card: c }));
  assert.match(html, /^<div class="sn-archive sn-comply" data-compliance="1"><div class="sn-comply-head"><span class="sn-options-from">Compliance · Funding rules\.pdf<\/span><label class="st-toggle sn-comply-switch"[^>]*><input type="checkbox" role="switch" aria-label="Show on the plan: off"\/><span class="track"><\/span> Show on the plan<\/label><\/div><p class="sn-options-q">14 of 18 interiors in use meet all 3 rules checked\.<\/p>/);
  assert.equal((html.match(/<li class="sn-comply-row /g) ?? []).length, 5);
  assert.match(html, /<li class="sn-comply-row t-ok pick" data-rule="2\.1"><button type="button" class="sn-comply-rule" aria-pressed="false" title="Show only this rule on the plan">2\.1<\/button><span class="sn-comply-what" title="Minimum room areas by type">Minimum room areas<small>Minimum room areas by type<\/small><\/span><span class="sn-comply-n"[^>]*>18 \/ 18<\/span><\/li>/);
  const row = /<li class="sn-comply-row t-no pick" data-rule="3\.2">(.*?)<\/li><li class="sn-comply-row/.exec(html);
  assert.ok(row, html);
  assert.match(row[1], /No elongated habitable rooms: 2\.0<small>Habitable rooms at most 2\.0 times as long as wide<\/small>/);
  assert.match(row[1], /<span class="sn-comply-n" title="15 of 18 interiors in use pass, 3 fail">15 \/ 18<\/span>/);
  assert.match(row[1], /<details class="sn-comply-fails"><summary>3 failing<\/summary><ul><li data-apartment="F1-02"><b>F1-02<\/b> Studio 2\.05 against 2 times<\/li><li data-apartment="F3-02"><b>F3-02<\/b> Bedroom 2\.05 against 2 times<\/li><\/ul><\/details>$/);
  assert.doesNotMatch(html, /<details[^>]*open/);
  // not checked: said, with the reason, and no count that could read as a pass
  assert.match(html, /<li class="sn-comply-row t-none" data-rule="4\.2">.*?<small>Not checked: the studio has no check that reads this line<\/small><\/span><span class="sn-comply-n">not checked<\/span><\/li>/);
  assert.match(html, /<li class="sn-comply-row t-none" data-rule="5\.1"><span class="sn-comply-rule">5\.1<\/span><span class="sn-comply-what">Bicycle storage for every apartment<small>No check in the Design Studio: no check for bicycle storage<\/small><\/span><span class="sn-comply-n">not checked<\/span><\/li>/);
  assert.match(html, /<p class="sn-archive-note">2 rules have no check in the Design Studio and are not counted\.<\/p><p class="sn-archive-note">Without an interior in use: F2-01\.<\/p><p class="sn-archive-note">Not made anew: the last run of Apartments placed no interior for F1-02, so it keeps its earlier one\.<\/p><p class="sn-archive-note">Rules as the studio agent read them in the document, not verified\. Checked by the Design Studio&#x27;s own checks on the interiors in use\. Nothing was changed\.<\/p><\/div>$/);
  assert.equal(renderToStaticMarkup(createElement(ComplianceCards, { cards: [] })), "");
  assert.equal((renderToStaticMarkup(createElement(ComplianceCards, { cards: [c, { ...c, id: 2 }] })).match(/data-compliance=/g) ?? []).length, 2);
  // the look is ui's: no colour and no font of its own, in the markup, the component and the rules of the stylesheet
  assert.doesNotMatch(html, /style=|#[0-9a-fA-F]{3,6}\b|font-family/);
  for (const f of ["../src/ui/ComplianceCard.tsx", "../src/studio/compliance.ts"]) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /#[0-9a-fA-F]{3,8}\b|font-family|rgb\(/);
  const css = readFileSync(new URL("../src/styles/table.css", import.meta.url), "utf8");
  const mine = css.split("\n").filter((l) => /^\.sn-(comply|ch(delta|source|count|group))/.test(l));
  assert.ok(mine.length >= 15, String(mine.length));
  for (const l of mine) assert.doesNotMatch(l, /#[0-9a-fA-F]{3,8}\b|font-family|rgb\(/, l);
  for (const cls of ["sn-comply-rows", "sn-comply-row", "sn-comply-rule", "sn-comply-what", "sn-comply-n", "sn-comply-fails", "sn-chdelta", "sn-chsource", "sn-chcount", "sn-chgroup"]) assert.ok(css.includes(`.${cls}`), cls);
});

test("the failing rooms as one list: what a drawing on the plan needs", () => {
  const c = complianceOf(TABLE)!;
  const all = failingRooms(c);
  assert.deepEqual(all.map((x) => [x.rule, x.apartment, x.room]), [["3.2", "F1-02", "a"], ["3.2", "F3-02", "h"], ["3.4", "F2-07", null]]);
  assert.deepEqual(all[0], { rule: "3.2", criterion: "max-elongation", apartment: "F1-02", design: "J6/F1-02/A", floor: 0, room: "a", name: "Studio", measured: 2.0504, limit: 2, unit: "times", words: "room 'a' (Studio): value 2.05042, needs 2" });
  // an apartment that fails as a whole (no room named) gives one entry with the apartment's own number
  assert.deepEqual([all[2].measured, all[2].limit, all[2].unit, all[2].design], [96.25, 97, "points", "J6/F2-07/A"]);
  assert.deepEqual(failingRooms(c, "3.4").map((x) => x.apartment), ["F2-07"]);
  assert.deepEqual(failingRooms(c, "5.1"), []);
});

test("a held regulation: the group and the table say that the rules are the studio's checked ones; locked and empty apartments are said", () => {
  setChangeHost({ folder: "F", wait: null, run: async () => applied("x") });
  const mixCard = (id: number, type: string) => ({ type: "change", id, title: "t", words: "w", effect: "e", state: "open", command: { do: "mix_area", type, min: 38, target: 40, max: 42 }, name: `${type[0]} room apartments, area (min / target / max)`, before: "27 / 33 / 40 m²", after: "38 / 40 / 42 m²", source: { document: "WFB 2023 (Bavaria), BayMBl. 2023 Nr. 206", rule: "12.2", words: "One room: living area 35 to 40 m²" }, group: 5 });
  const g = changeGroupOf({ type: "change_group", id: 5, kind: "mix", title: "WFB 2023 (Bavaria), BayMBl. 2023 Nr. 206", cards: [5, 6], count: null, verified: true })!;
  assert.deepEqual([g.kind, g.verified, g.count], ["mix", true, null]);
  assert.deepEqual([changeGroupOf(GROUP)!.kind, changeGroupOf(GROUP)!.verified], ["criteria", false]);
  const html = renderToStaticMarkup(createElement(ChangeCards, { cards: [changeCardOf(mixCard(5, "1r"))!, changeCardOf(mixCard(6, "2r"))!], groups: [g], folder: "F", deps }));
  assert.match(html, /<span class="sn-options-from">Apartment mix from a document · 2 changes<\/span><p class="sn-options-q">WFB 2023 \(Bavaria\), BayMBl\. 2023 Nr\. 206<\/p><p class="sn-archive-note">Rules from the copy the Design Studio holds, checked\.<\/p>/);
  assert.match(html, /Change · Apartment mix · rule 12\.2<\/span><p class="sn-options-q">1 room apartments, area \(min \/ target \/ max\)<\/p><p class="sn-chdelta" title="w"><span>27 \/ 33 \/ 40 m²<\/span><span aria-hidden="true">→<\/span><strong>38 \/ 40 \/ 42 m²<\/strong><\/p>/);
  assert.match(html, /Apply all 2<\/button>/);
  const c = complianceOf({ ...TABLE, verified: true, all: { ...TABLE.all, locked: ["F1-02"] }, apartments: { ...TABLE.apartments, left_out: [{ apartment: "F2-01", why: "no interior in use: no interior of the archive meets the criteria." }] } })!;
  assert.equal(c.verified, true);
  const notes = complianceNotes(c);
  assert.ok(notes.includes("Locked, does not comply: F1-02. A run keeps a locked apartment as it is."), notes.join("|"));
  assert.ok(notes.includes("Without an interior in use: F2-01 (no interior of the archive meets the criteria)."), notes.join("|"));
  assert.match(renderToStaticMarkup(createElement(ComplianceCardView, { card: c })), /<p class="sn-archive-note">Rules from the copy the Design Studio holds, checked\. Checked by the Design Studio&#x27;s own checks/);
  assert.equal(complianceOf(TABLE)!.verified, false);
});
