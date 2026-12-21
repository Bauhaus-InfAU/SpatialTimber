// The always-on mark of an apartment whose interior in use does not comply (studio/failMarks.ts, ui/FailLayer.tsx;
// 2026-12-20): which apartments of the designs read are marked (only where the reasons are of the design in use and of
// the design shown), the reasons as a compliance table's failing rooms, the words of a tag and of its hover in English
// and in German, the tags at each level of detail, that the layer gives way to a compliance table, and the counts of
// the lines that say how many apartments are filled.
import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement, Fragment } from "react";
import { setLang } from "@spatialtimber/ui/lang";
import { complianceOf, failingRooms } from "../src/studio/compliance";
import { marksOf } from "../src/studio/complyMarks";
import { setServerTables } from "../src/texts/server";
import type { AptDesigns, FailReason } from "../src/studio/contract";
import type { MarksModel } from "../src/studio/complyMarks";
import { asFailingRoom, failLines, failMarks, failReasons, failTag, failTitle, failUnits, failsOf, notComplying } from "../src/studio/failMarks";
import type { LayerView } from "../src/studio/layers";
import { NOTHING, fillSummary, fillWords, runHeadline } from "../src/studio/steps";
import { CANVAS_LAYERS } from "../src/ui/canvasLayers";
import { failDrawn, failLayer, failTags } from "../src/ui/FailLayer";
import { complianceSeen, resetCompliance, showCompliance } from "../src/ui/useComplyOverlay";

const line = (criterion: string, title: string, over: Partial<FailReason> = {}): FailReason => ({ criterion, title, title_code: null, room: null, name: null, measured: null, limit: null, unit: null, words: null, ...over });
const count = (name: string, measured = 0, limit = 1) => line("programme-rooms", "Rooms of the apartment type.", { name, measured, limit, unit: "count", words: "R1: fail" });
const DESIGNS: Record<string, AptDesigns> = {
  // the nearest interior, which lacks three rooms and is too large
  "F1-01": { accepted: "J2/F1-01/A", fails: { design: "J2/F1-01/A", reasons: [count("WC"), count("Loggia"), count("Storage room"), line("apartment-living-area", "Apartment living area.", { measured: 111.87, limit: 105, unit: "m²", words: "living area 111.87 m² is above 105 m² for 5 rooms" })] } },
  // one room too large
  "F1-02": { accepted: "J2/F1-02/A", fails: { design: "J2/F1-02/A", reasons: [line("max-room-area", "Maximum room areas.", { room: "c", name: "Hall", measured: 12.5, limit: 11, unit: "m²", words: "Hall 12.5 m² against at most 11 m²" })] } },
  // a line without numbers
  "F2-01": { accepted: "J2/F2-01/A", fails: { design: "J2/F2-01/A", reasons: [line("entrance-into-hall", "The entrance opens into the hall.")] } },
  // complies
  "F2-02": { accepted: "J1/F2-02/A", fails: null },
  // the reasons are of another design than the one in use (put in use since the read): not marked
  "F1-03": { accepted: "J3/F1-03/A", fails: { design: "J2/F1-03/A", reasons: [count("Loggia")] } },
};

const box = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const unit = (id: string, x0: number) => ({ id, rings: [box(x0, 0, x0 + 10, 8).map(([x, y]) => ({ x, y }))] });
const room = (key: string, name: string, r: [number, number][]) => ({ key, name, rings: [r], label: [(r[0][0] + r[2][0]) / 2, (r[0][1] + r[2][1]) / 2] as [number, number] });
const MODEL: MarksModel = {
  offset: 20,
  layouts: [{ floor: 0, units: [unit("u1", 0), unit("u2", 10), unit("u3", 20)] }, { floor: 1, units: [unit("u4", 0), unit("u5", 10)] }],
  apartments: [{ id: "F1-01", floor: 0, unitId: "u1" }, { id: "F1-02", floor: 0, unitId: "u2" }, { id: "F1-03", floor: 0, unitId: "u3" }, { id: "F2-01", floor: 1, unitId: "u4" }, { id: "F2-02", floor: 1, unitId: "u5" }],
  shown: {
    "F1-01": { design: "J2/F1-01/A", drawing: { rooms: [room("a", "Living room", box(0, 0, 10, 8))] } },
    "F1-02": { design: "J2/F1-02/A", drawing: { rooms: [room("c", "Hall", box(10, 0, 13, 4))] } },
    "F1-03": { design: "J3/F1-03/A", drawing: { rooms: [] } },
    "F2-01": { design: "J2/F2-01/A", drawing: { rooms: [] } },
    "F2-02": { design: "J1/F2-02/A", drawing: { rooms: [] } },
  },
};
const viewOf = (detail: 0 | 1 | 2, model: MarksModel = MODEL, fails = failsOf(DESIGNS)): LayerView =>
  ({ model, detail, fails, selection: [], size: { w: 800, h: 600 }, u: (px: number) => px / 10, toScreen: (p: { x: number; y: number }) => ({ x: p.x * 10 + 100, y: p.y * 10 + 50 }) }) as unknown as LayerView;
const html = (d: { svg: unknown; html: unknown } | null) => renderToStaticMarkup(createElement(Fragment, null, createElement("svg", null, d?.svg as never), d?.html as never));

test("the apartments marked: an interior in use with reasons of that design, nothing else", () => {
  const f = failsOf(DESIGNS);
  assert.deepEqual(Object.keys(f).sort(), ["F1-01", "F1-02", "F2-01"]);
  assert.deepEqual([...notComplying(["F1-01", "F1-02", "F1-03", "F2-01", "F2-02", "F9-09"], DESIGNS)].sort(), ["F1-01", "F1-02", "F2-01"]);
  assert.deepEqual(failsOf({ a: { accepted: null, fails: { design: "J1/a/A", reasons: [count("WC")] } }, b: { accepted: "J1/b/A", fails: { design: "J1/b/A", reasons: [] } } }), {});
});

test("the words of a tag and of its hover, English", () => {
  setLang("en");
  const by = new Map(failUnits(failsOf(DESIGNS)).map((u) => [u.apartment, u] as const));
  assert.deepEqual(failReasons(by.get("F1-01")!), ["No WC", "No loggia", "No storage room", "Apartment living area 111.87 m², at most 105"]);
  assert.equal(failTag(by.get("F1-01")!), "F1-01 · 4 fail");
  assert.equal(failTitle(by.get("F1-01")!), "F1-01 does not comply: No WC; No loggia; No storage room; Apartment living area 111.87 m², at most 105");
  assert.equal(failTag(by.get("F1-02")!), "F1-02 · 1 fail");
  assert.equal(failTitle(by.get("F1-02")!), "F1-02 does not comply: Hall 12.5 m², at most 11");
  // a line without numbers: the line's name is the reason, in the tag too
  assert.equal(failTag(by.get("F2-01")!), "F2-01 · 1 fail");
  // the reasons of a selected apartment, one a tag
  assert.deepEqual(failLines(by.get("F2-01")!), ["F2-01 · The entrance opens into the hall"]);
  assert.deepEqual(failLines(by.get("F1-01")!).slice(0, 2), ["F1-01 · No WC", "F1-01 · No loggia"]);
});

test("the same in German", () => {
  setLang("de");
  try {
    const by = new Map(failUnits(failsOf(DESIGNS)).map((u) => [u.apartment, u] as const));
    assert.deepEqual(failReasons(by.get("F1-01")!).slice(0, 3), ["WC fehlt", "Loggia fehlt", "Abstellraum fehlt"]);
    assert.match(failReasons(by.get("F1-01")!)[3], /111,87 m², höchstens 105$/);
    assert.equal(failTag(by.get("F1-01")!), "F1-01 · 4 nicht erfüllt");
    assert.match(failTitle(by.get("F1-01")!), /^F1-01 erfüllt die Kriterien nicht: WC fehlt; Loggia fehlt; Abstellraum fehlt; /);
    assert.equal(failTag(by.get("F1-02")!), "F1-02 · 1 nicht erfüllt");
  } finally {
    setLang("en");
  }
});

test("a reason names its room in the language shown, whatever name the check shows the type by", () => {
  // the server names a failing room as the checks show its type (stc `roomtypes.SHOWN`: the name table `roomtype` of
  // stc.text) or as the plan's zone is called (`roomshort`): each of those names has its German, the table's own
  const stc = (l: string) => JSON.parse(readFileSync(new URL(`../../../../stc/src/stc/text/${l}.json`, import.meta.url), "utf8")) as { names: Record<string, Record<string, string>> };
  const en = stc("en").names, de = stc("de").names;
  const reason = (name: string, over: Partial<FailReason> = {}): FailReason => ({ criterion: "furniture-quality-threshold", title: "Furniture score.", room: "g", name, measured: null, limit: null, unit: null,
    words: `${name} 'g': the Kitchen fits nowhere; the furniture program places every piece of this room type in 2 x 8`, ...over });
  const words = (r: FailReason) => failReasons({ apartment: "F3-04", reasons: [asFailingRoom("F3-04", "J2/F3-04/A", r)] });
  assert.deepEqual(words(reason("Open kitchen zone")), ["Open kitchen zone"]);
  setLang("de");
  try {
    for (const [id, shown] of Object.entries(en.roomtype)) assert.deepEqual(words(reason(shown)), [de.roomtype[id]], shown);
    for (const zone of ["Loggia", "Storage room"]) assert.deepEqual(words(reason(zone)), [de.roomshort[zone]], zone);
    assert.deepEqual(words(reason("Open kitchen zone")), ["Offene Küche"]);
    assert.deepEqual(words(reason("Separate kitchen")), ["Küche"]);
    // counted and measured: the same name
    assert.deepEqual(words(reason("Separate kitchen", { room: null, measured: 0, limit: 1, unit: "count" })), ["Küche fehlt"]);
    assert.deepEqual(words(reason("Open kitchen zone", { measured: 4.2, limit: 6, unit: "m²" })), ["Offene Küche 4,2 m², mindestens 6"]);
    assert.equal(failTitle({ apartment: "F3-04", reasons: [asFailingRoom("F3-04", "J2/F3-04/A", reason("Open kitchen zone"))] }), "F3-04 erfüllt die Kriterien nicht: Offene Küche");
    assert.deepEqual(failLines({ apartment: "F3-04", reasons: [asFailingRoom("F3-04", "J2/F3-04/A", reason("Open kitchen zone"))] }), ["F3-04 · Offene Küche"]);
    // a zone of the project's own keeps its name
    assert.deepEqual(words(reason("Wintergarten")), ["Wintergarten"]);
  } finally {
    setLang("en");
  }
});

test("the check's own words on a mark and in its hover: by the codes the server sends beside them", () => {
  const stc = (l: string) => JSON.parse(readFileSync(new URL(`../../../../stc/src/stc/text/${l}.json`, import.meta.url), "utf8")) as { sentences: Record<string, string>; names: Record<string, Record<string, string>> };
  // a compliance table's failing apartments without a room: the words are the check's (`comply.words_codes`)
  const fail = (apartment: string, words: string, words_codes: unknown[]) => ({ apartment, design: `J2/${apartment}/A`, floor: 1, words, rooms: [], words_codes });
  const card = complianceOf({ type: "compliance", id: 7, document: "WFB 2023", apartments: { total: 3, checked: 3, ids: ["F1-01", "F1-02", "F2-01"] },
    all: { rules: 1, pass: 0, fail: 3, unknown: 0 },
    rules: [{ rule: "12.9", source: "A storage room", criterion: "programme-rooms", name: "Storage room", checkable: true, pass: 0, fail: 3, failing: [
      fail("F1-01", "the plan has no storage room", [{ text: "the plan has no storage room", code: "check.why.no_zone", params: { zone: "storage room" } }]),
      fail("F1-02", "living area 34.92 m² is below 35 m²", [{ text: "living area 34.92 m² is below 35 m²", code: "check.fail.living.below", params: { a: 34.92, lim: 35 } }]),
      fail("F2-01", "R8: fail", [{ text: "R8: fail", code: null, params: {} }]),
    ] }] })!;
  const units = () => failingRooms(card).map((r) => ({ apartment: r.apartment, reasons: [r] }));
  assert.deepEqual(units().map((u) => failReasons(u)), [["the plan has no storage room"], ["living area 34.92 m² is below 35 m²"], ["R8: fail"]]);
  setServerTables({ lang: "de", sentences: stc("de").sentences, names: stc("de").names });
  setLang("de");
  try {
    assert.deepEqual(units().map((u) => failReasons(u)), [["Grundriss ohne Abstellraum"], ["Wohnfläche 34,92 m², Mindestwert 35 m²"], ["R8: fail"]]);
    assert.equal(failTitle(units()[0]), "F1-01 erfüllt die Kriterien nicht: Grundriss ohne Abstellraum");
    assert.deepEqual(failLines(units()[1]), ["F1-02 · Wohnfläche 34,92 m², Mindestwert 35 m²"]);
    // on the plan: the tag of the table's mark
    assert.deepEqual(marksOf({ fails: units(), unchecked: [] }, MODEL).apartments.map((a) => a.inside), [["Grundriss ohne Abstellraum"], ["Wohnfläche 34,92 m², Mindestwert 35 m²"], ["R8: fail"]]);
    // the always-on mark: a room's reason without numbers keeps its short words in German, a German sentence its capital
    const r: FailReason = { criterion: "loggia-on-facade", title: "Every loggia lies on a facade.", room: "g", name: "Loggia", measured: null, limit: null, unit: null,
      words: "the plan has no loggia", words_codes: [{ text: "the plan has no loggia", code: "check.why.no_zone", params: { zone: "loggia" } }] };
    assert.deepEqual(failReasons({ apartment: "F3-04", reasons: [asFailingRoom("F3-04", "J2/F3-04/A", r)] }), ["Loggia: Grundriss ohne Loggia"]);
    // without codes (a server before them): the words as sent, as before
    assert.deepEqual(failReasons({ apartment: "F3-04", reasons: [asFailingRoom("F3-04", "J2/F3-04/A", { ...r, words_codes: undefined })] }), ["Loggia: the plan has no loggia"]);
  } finally {
    setLang("en");
  }
  assert.deepEqual(failReasons({ apartment: "F3-04", reasons: [asFailingRoom("F3-04", "J2/F3-04/A", { criterion: "x", room: "g", name: "Loggia", words: "The plan has no loggia", words_codes: [{ text: "The plan has no loggia", code: null }] })] }), ["Loggia: the plan has no loggia"]);
});

test("the marks: every failing apartment that shows its interior in use, its rooms by their letter", () => {
  const m = failMarks(failsOf(DESIGNS), MODEL);
  assert.deepEqual(m.apartments.map((a) => [a.apartment, a.state]), [["F1-01", "fail"], ["F1-02", "fail"], ["F2-01", "fail"]]);
  assert.deepEqual(m.rooms.map((r) => [r.apartment, r.room, r.words]), [["F1-02", "c", "Hall 12.5 m², at most 11"]]);
  // an apartment that shows another design (a preview, a proposal of an open sheet) is not marked
  const other: MarksModel = { ...MODEL, shown: { ...MODEL.shown, "F1-01": { design: "J9/F1-01/B", drawing: { rooms: [] } } } };
  assert.deepEqual(failMarks(failsOf(DESIGNS), other).apartments.map((a) => a.apartment), ["F1-02", "F2-01"]);
  // one floor of the stack shown
  assert.deepEqual(failMarks(failsOf(DESIGNS), { ...MODEL, only: 1 }).apartments.map((a) => a.apartment), ["F2-01"]);
});

test("the tags: one an apartment at every level with every reason in its hover, one a failing room from the rooms' level on", () => {
  const f = failsOf(DESIGNS);
  const zoomedOut = failTags(f, viewOf(0));
  assert.deepEqual(zoomedOut.map((t) => t.words), ["F1-01 · 4 fail", "F1-02 · 1 fail", "F2-01 · 1 fail"]);
  assert.ok(zoomedOut.every((t) => t.room === null && t.kind === "fail" && /does not comply: /.test(t.title ?? "")));
  const rooms = failTags(f, viewOf(1));
  assert.deepEqual(rooms.map((t) => [t.apartment, t.room?.key ?? null, t.words]), [["F1-01", null, "F1-01 · 4 fail"], ["F1-02", null, "F1-02 · 1 fail"], ["F2-01", null, "F2-01 · 1 fail"]]);
  // a selected apartment says its reasons: one tag a reason, and its failing room's own tag from the rooms' level on
  const sel = [{ apartment: "F1-02", room: null, design: null }];
  assert.deepEqual(failTags(f, { ...viewOf(0), selection: sel }).map((t) => t.words), ["F1-01 · 4 fail", "F1-02 · Hall 12.5 m², at most 11", "F2-01 · 1 fail"]);
  assert.deepEqual(failTags(f, { ...viewOf(1), selection: sel }).map((t) => [t.room?.key ?? null, t.words]).slice(0, 1), [["c", "Hall 12.5 m², at most 11"]]);
  assert.equal(failTags(f, { ...viewOf(0), selection: [{ apartment: "F1-01", room: null, design: null }] }).filter((t) => t.apartment === "F1-01").length, 4);
});

test("what the layer draws: the warning outline without the table's tint and hatch, and nothing while a table is shown", () => {
  resetCompliance();
  assert.ok(CANVAS_LAYERS.includes(failLayer));
  assert.equal(failDrawn({}, viewOf(0)), null);
  assert.equal(failDrawn(undefined, viewOf(0)), null);
  const out = html(failDrawn(failsOf(DESIGNS), viewOf(0)));
  assert.match(out, /class="cy-marks quiet"/);
  assert.equal((out.match(/class="cy-apt"/g) ?? []).length, 3);
  assert.doesNotMatch(out, /cy-apt-hatch|cy-hatch/);
  assert.match(out, /title="F1-01 does not comply: No WC; No loggia; No storage room; Apartment living area 111.87 m², at most 105"/);
  assert.match(out, />F1-02 · 1 fail</);
  // from the rooms' level on the failing room carries the table's room mark
  assert.match(html(failDrawn(failsOf(DESIGNS), viewOf(1))), /class="cy-room"/);
  assert.ok(failLayer.render?.(viewOf(0)));
  // a compliance table on the plan says more about the same apartments: the always-on mark gives way
  const card = complianceOf({ type: "compliance", id: 1, document: "Rules", stamp: "s", stale: false, subdivision: "S1", apartments: { total: 1, checked: 1, ids: ["F1-01"], left_out: [], kept: [] },
    rules: [{ rule: "1", source: "x", criterion: "max-room-area", name: "Maximum room areas", limit: null, project: { on: true, value: null }, differs: false, checkable: true, why: null, pass: 1, fail: 0, unknown: 0, failing: [] }],
    all: { rules: 1, pass: 1, fail: 0, unknown: 0, failing: [], not_measured: [] } });
  assert.ok(card);
  complianceSeen("p", [card]);
  assert.equal(showCompliance(1), null);
  assert.equal(failLayer.render?.(viewOf(0)), null);
  resetCompliance();
});

test("the counts: an apartment filled with an interior that does not comply counts as filled and is named as not complying", () => {
  setLang("en");
  const apts = ["F1-01", "F1-02", "F1-03", "F2-01", "F2-02", "F2-03"];
  const inUse = new Set(["F1-01", "F1-02", "F1-03", "F2-01", "F2-02"]);
  const bad = notComplying(apts, DESIGNS);
  const fill = { run: "F2", filled: 3, empty: 1, not_complying: ["F1-01", "F2-01"], apartments: [] };
  assert.equal(fillSummary(fill, apts, inUse, bad).words, "5 of 6 apartments filled, 3 of them do not comply");
  assert.equal(fillSummary(fill, apts, inUse).words, "5 of 6 apartments filled");
  assert.equal(runHeadline("interiors", NOTHING, apts, inUse, bad), "5 of 6 filled, 3 do not comply");
  assert.equal(runHeadline("interiors", NOTHING, apts, inUse, new Set(["F1-01"])), "5 of 6 filled, 1 does not comply");
  assert.equal(fillWords(fill, 6), "3 filled (2 with an interior that does not comply), 1 left empty; 5 of 6 apartments have an interior");
  assert.equal(fillWords({ run: "F2", filled: 3, empty: 1, apartments: [] }, 6), "3 filled, 1 left empty; 5 of 6 apartments have an interior");
  // an older log without the list: the rows say it
  assert.equal(fillWords({ run: "F2", filled: 1, empty: 0, apartments: [{ apartment: "F1-01", chosen: "x", chosen_complies: false }] }, 1), "1 filled (1 with an interior that does not comply); 1 of 1 apartments have an interior");
  setLang("de");
  try {
    assert.equal(fillSummary(fill, apts, inUse, bad).words, "5 von 6 Wohnungen mit Grundriss, 3 davon erfüllen die Kriterien nicht");
    assert.equal(runHeadline("interiors", NOTHING, apts, inUse, new Set(["F1-01"])), "5 von 6 mit Grundriss, 1 erfüllt die Kriterien nicht");
    assert.equal(fillWords(fill, 6), "3 eingesetzt (2 mit einem Grundriss, der die Kriterien nicht erfüllt), 1 leer geblieben; 5 von 6 Wohnungen haben einen Grundriss");
  } finally {
    setLang("en");
  }
});
