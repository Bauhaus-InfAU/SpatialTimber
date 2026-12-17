// A compliance table of the chat on the plan (ui/useComplyOverlay.ts, studio/complyMarks.ts, ui/ComplyLayer.tsx,
// ui/ComplianceCard.tsx): the page's store (one table at a time, the newest only, never a stale one, off in another
// project), the switch it shares with the Performance overlay, the marks of a fixture plan (the apartments' outlines
// and the rooms' rings by the room's letter, each floor in its place of the stack, one floor picked), the tags' words
// against the table's numbers at each level of detail, the legend's words, the card's switch and its picked row, a
// stale card, the same as a paint for the 3D view, and the view command `analysis` as the page reads it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { complianceOf } from "../src/studio/compliance";
import type { ComplianceCard } from "../src/studio/compliance";
import { aptTagWords, complyLegend, complyMarks, complyPaint, complyUnits, numberWords, reasonWords, ruleOf, shortWords } from "../src/studio/complyMarks";
import type { MarksModel } from "../src/studio/complyMarks";
import type { LayerView } from "../src/studio/layers";
import { commandOf } from "../src/studio/uiCommands";
import { ComplianceCardView } from "../src/ui/ComplianceCard";
import { complyDrawn, complyLayer, complyTags } from "../src/ui/ComplyLayer";
import { CANVAS_LAYERS } from "../src/ui/canvasLayers";
import { complianceSeen, complyNow, hideCompliance, hoverCompliance, newestCard, offReason, pickRule, resetCompliance, selectFailing, setComplyHost, showCompliance, shownNow, subscribeComply } from "../src/ui/useComplyOverlay";
import { closeOverlay, overlayLineNow, pickMeasure, pinLine, pointMeasure, resetOverlayLine, setLine } from "../src/ui/usePerfOverlay";

const fail = (apartment: string, floor: number, rooms: unknown[], over: Record<string, unknown> = {}) => ({ apartment, design: `J1/${apartment}/A`, floor, words: "w", rooms, ...over });
const rule = (r: string, criterion: string | null, name: string, limit: string | null, pass: number, failing: unknown[], over: Record<string, unknown> = {}) => ({
  rule: r, source: `${name} as the document asks`, criterion, name, limit, project: { on: true, value: limit }, differs: false, checkable: !!criterion, why: null, pass, fail: failing.length, unknown: 0, failing, ...over,
});
const TABLE = {
  type: "compliance",
  id: 3,
  document: "Housing rules.pdf",
  stamp: "abc",
  stale: false,
  subdivision: "S1",
  apartments: { total: 5, checked: 4, ids: ["F1-01", "F1-02", "F2-01", "F2-02"], left_out: [{ apartment: "F1-03", why: "no interior in use" }], kept: [] },
  rules: [
    rule("2.3", "max-room-area", "Maximum room areas", null, 2, [fail("F1-01", 0, [{ room: "a", name: "Hall", measured: 12.5, limit: 11, unit: "m²", words: "Hall 12.5 m² against at most 11 m²" }])]),
    rule("3.2", "max-elongation", "No elongated habitable rooms", "2.0", 1, [
      fail("F1-01", 0, [{ room: "b", name: "Living room", measured: 2.0504, limit: 2, unit: "times", words: "room 'b' (Living room): value 2.05042, needs 2" }]),
      fail("F2-01", 1, [{ room: "h", name: "Bedroom", measured: 2.4, limit: 2, unit: "times", words: null }]),
    ]),
    rule("3.4", "furniture-quality-threshold", "Furniture score", "97", 2, [fail("F1-02", 0, [], { words: "furniture score 96.25 against at least 97", measured: 96.25, limit: 97, unit: "points" })]),
    rule("5.1", null, "", null, 0, [], { source: "Bicycle storage", why: "no check for bicycle storage" }),
  ],
  all: { rules: 3, pass: 0, fail: 3, unknown: 1, failing: [{ apartment: "F1-01", rules: ["2.3", "3.2"] }, { apartment: "F2-01", rules: ["3.2"] }, { apartment: "F1-02", rules: ["3.4"] }], not_measured: ["F2-02"] },
};
const card = (over: Record<string, unknown> = {}): ComplianceCard => {
  const c = complianceOf({ ...TABLE, ...over });
  assert.ok(c);
  return c;
};

// the fixture plan: two floors 20 m apart in the stack; F1-01 and F2-01 lie over each other
const box = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const unit = (id: string, x0: number) => ({ id, rings: [box(x0, 0, x0 + 10, 8).map(([x, y]) => ({ x, y }))] });
const room = (key: string, name: string, r: [number, number][]) => ({ key, name, rings: [r], label: [(r[0][0] + r[2][0]) / 2, (r[0][1] + r[2][1]) / 2] as [number, number] });
const MODEL: MarksModel = {
  offset: 20,
  layouts: [{ floor: 0, units: [unit("u1", 0), unit("u2", 10), unit("u3", 20)] }, { floor: 1, units: [unit("u4", 0), unit("u5", 10)] }],
  apartments: [{ id: "F1-01", floor: 0, unitId: "u1" }, { id: "F1-02", floor: 0, unitId: "u2" }, { id: "F1-03", floor: 0, unitId: "u3" }, { id: "F2-01", floor: 1, unitId: "u4" }, { id: "F2-02", floor: 1, unitId: "u5" }],
  shown: {
    "F1-01": { design: "J1/F1-01/A", drawing: { rooms: [room("a", "Hall", box(0, 0, 3, 4)), room("b", "Living room", box(3, 0, 10, 8))] } },
    "F1-02": { design: "J1/F1-02/A", drawing: { rooms: [room("c", "Studio", box(10, 0, 20, 8))] } },
    "F2-01": { design: "J1/F2-01/A", drawing: { rooms: [room("h", "Bedroom", box(0, 0, 4, 8))] } },
    "F2-02": { design: "J1/F2-02/A", drawing: { rooms: [] } },
  },
};
const viewOf = (detail: 0 | 1 | 2, model: MarksModel = MODEL): LayerView =>
  ({ model, detail, selection: [], size: { w: 800, h: 600 }, u: (px: number) => px / 10, toScreen: (p: { x: number; y: number }) => ({ x: p.x * 10 + 100, y: p.y * 10 + 50 }) }) as unknown as LayerView;

const fresh = () => {
  resetCompliance();
  resetOverlayLine();
};

test("the store: one table at a time, the newest only, a rule picked and let go, off in another project", () => {
  fresh();
  const old = card({ id: 1 });
  const c = card();
  let told = 0;
  const stop = subscribeComply(() => void told++);
  complianceSeen("p", [c, old]);
  assert.deepEqual([complyNow().cards.map((x) => x.id), complyNow().on, newestCard()?.id], [[1, 3], null, 3]);
  assert.equal(shownNow(), null);
  // the same tables told again by the next poll: nothing to tell
  const n = told;
  complianceSeen("p", [card({ id: 1 }), card()]);
  assert.equal(told, n);
  // only the newest can be shown
  assert.equal(showCompliance(1), "A newer check stands below: that one can be shown.");
  assert.equal(showCompliance(9), "the compliance table is no longer in the chat");
  assert.equal(complyNow().on, null);
  assert.equal(showCompliance(3), null);
  assert.deepEqual([shownNow()?.card.id, shownNow()?.rule], [3, null]);
  // a rule row: that rule alone, a second click all rules again; a rule that was not checked is all rules
  assert.equal(pickRule(3, "3.2"), null);
  assert.equal(shownNow()?.rule, "3.2");
  pickRule(3, "2.3");
  assert.equal(shownNow()?.rule, "2.3");
  pickRule(3, "2.3");
  assert.deepEqual([complyNow().on, shownNow()?.rule], [3, null]);
  showCompliance(3, "5.1");
  assert.equal(shownNow()?.rule, null);
  assert.equal(ruleOf(c, "5.1"), null);
  // the pointer on a tag or a row
  hoverCompliance({ apartment: "F1-01", room: "a" });
  assert.deepEqual(complyNow().hover, { apartment: "F1-01", room: "a" });
  hideCompliance();
  assert.deepEqual([complyNow().on, complyNow().rule, complyNow().hover], [null, null, null]);
  // a newer table arrives while one is shown: the shown one is no longer the newest and is taken off
  showCompliance(3);
  complianceSeen("p", [old, c, card({ id: 4 })]);
  assert.deepEqual([complyNow().on, newestCard()?.id], [null, 4]);
  // another project: nothing shown, its own tables
  showCompliance(4);
  complianceSeen("q", []);
  assert.deepEqual([complyNow().folder, complyNow().on, complyNow().cards.length], ["q", null, 0]);
  assert.ok(told > n);
  stop();
  // a click on a failing row goes to the page's hand
  const got: string[] = [];
  selectFailing("F1-01");
  setComplyHost((a) => void got.push(a));
  selectFailing("F1-02");
  setComplyHost(null);
  assert.deepEqual(got, ["F1-02"]);
});

test("a stale table cannot be shown, and one shown is taken off when it turns stale", () => {
  fresh();
  complianceSeen("p", [card()]);
  assert.equal(offReason(card()), null);
  assert.equal(showCompliance(3, "3.2"), null);
  // the criteria changed: the next poll carries the same table as stale
  complianceSeen("p", [card({ stale: true })]);
  assert.deepEqual([complyNow().on, complyNow().rule], [null, null]);
  assert.match(showCompliance(3) ?? "", /^Made before the last change of the criteria or the interiors in use\./);
  assert.equal(complyNow().on, null);
  // a table without any checked rule has nothing to show
  const none = card({ id: 5, rules: [TABLE.rules[3]] });
  complianceSeen("p", [none]);
  assert.equal(offReason(none), "None of the rules was checked, so there is nothing to show.");
});

test("the table and a measure of the Performance panel share the plan: one turns the other off", () => {
  fresh();
  complianceSeen("p", [card()]);
  // a measure kept, then the table shown: the measure closes
  pickMeasure("daylight-depth");
  assert.equal(overlayLineNow().pinned, "daylight-depth");
  showCompliance(3);
  assert.deepEqual([overlayLineNow().pinned, complyNow().on], [null, 3]);
  // a measure only pointed at in the panel is a preview: the table stays (the canvas draws the preview in its place)
  pointMeasure("shafts");
  assert.equal(complyNow().on, 3);
  pointMeasure(null);
  // a measure kept, or a row opened: the table is taken off
  pickMeasure("shafts");
  assert.deepEqual([overlayLineNow().pinned, complyNow().on], ["shafts", null]);
  closeOverlay();
  showCompliance(3);
  setLine("check");
  assert.equal(complyNow().on, null);
  setLine(null);
  showCompliance(3);
  pinLine("walk-through-rooms");
  assert.equal(complyNow().on, null);
  // closing the measure does not bring the table back
  closeOverlay();
  assert.equal(complyNow().on, null);
});

test("the apartments of what is shown: who fails, who was not checked, N of M", () => {
  const c = card();
  const all = complyUnits({ card: c, rule: null });
  assert.deepEqual(all.fails.map((f) => [f.apartment, f.reasons.map((r) => r.rule)]), [["F1-01", ["2.3", "3.2"]], ["F2-01", ["3.2"]], ["F1-02", ["3.4"]]]);
  assert.deepEqual(all.unchecked, [{ apartment: "F1-03", why: "no interior in use" }, { apartment: "F2-02", why: "not measured" }]);
  assert.deepEqual([all.failing, all.measured], [3, 3]);
  const one = complyUnits({ card: c, rule: "3.2" });
  assert.deepEqual([one.fails.map((f) => f.apartment), one.failing, one.measured], [["F1-01", "F2-01"], 2, 3]);
  // a rule the table did not check is read as all rules
  assert.equal(complyUnits({ card: c, rule: "5.1" }).fails.length, 3);
});

test("the words: a tag's number and limit as the table has them, the apartment's tag, the legend", () => {
  const c = card();
  const rs = complyUnits({ card: c, rule: null }).fails.flatMap((f) => f.reasons);
  assert.deepEqual(rs.map((r) => reasonWords(r)), ["Hall 12.5 m², at most 11", "Living room 2.05 times, at most 2", "Bedroom 2.4 times, at most 2", "96.25 points, at least 97"]);
  assert.deepEqual(rs.map(shortWords), ["hall too large", "living room too long", "bedroom too long", "furniture score too low"]);
  assert.equal(numberWords(12.504, "m²"), "12.5 m²");
  assert.equal(numberWords(9, "corners"), "9 corners");
  assert.equal(numberWords(2, null), "2");
  // below the limit: at least; without numbers the room's name, or the check's words cut short
  const base = { rule: "2.1", criterion: "min-room-area", apartment: "F1-01", design: null, floor: 0 };
  assert.equal(reasonWords({ ...base, room: "a", name: "Bedroom", measured: 7.8, limit: 8, unit: "m²", words: null }), "Bedroom 7.8 m², at least 8");
  assert.equal(shortWords({ ...base, room: "a", name: "Bedroom", measured: 7.8, limit: 8, unit: "m²", words: null }), "bedroom too small");
  assert.equal(shortWords({ ...base, room: "a", name: "Hall", measured: 1.1, limit: 1.25, unit: "m", words: null }), "hall too narrow");
  // the hall's floor per door: the tag names what the area is of
  const perDoor = { ...base, room: "a", name: "Hall", measured: 2.58, limit: 2, unit: "m²", words: "has 2.58 m² of floor per door" };
  assert.deepEqual([reasonWords(perDoor), shortWords(perDoor)], ["Hall 2.58 m² per door, at most 2", "hall too large for its doors"]);
  assert.equal(shortWords({ ...base, room: "a", name: "Living room", measured: 9, limit: 8, unit: "corners", words: null }), "living room: too many corners");
  assert.equal(reasonWords({ ...base, room: "a", name: "Kitchen", measured: null, limit: null, unit: null, words: "No window" }), "Kitchen: no window");
  assert.equal(reasonWords({ ...base, room: "a", name: "Kitchen", measured: null, limit: null, unit: null, words: "the kitchen has no wall on the facade and no window of its own" }), "Kitchen");
  assert.equal(reasonWords({ ...base, room: null, name: null, measured: null, limit: null, unit: null, words: null }), "fails");
  const long = reasonWords({ ...base, room: null, name: null, measured: null, limit: null, unit: null, words: "x".repeat(80) });
  assert.ok(long.length === 46 && long.endsWith("…"), long);
  // the apartment's one tag zoomed out: its id and the reason, or how many
  const fails = complyUnits({ card: c, rule: null }).fails;
  assert.deepEqual(fails.map(aptTagWords), ["F1-01 · 2 fail", "F2-01 · bedroom too long", "F1-02 · furniture score too low"]);
  assert.equal(aptTagWords(complyUnits({ card: c, rule: "2.3" }).fails[0]), "F1-01 · hall too large");
  // the legend
  assert.equal(complyLegend({ card: c, rule: null }), "Compliance: Housing rules.pdf · all rules · 3 of 3 apartments fail");
  assert.equal(complyLegend({ card: c, rule: "3.2" }), "Compliance: Housing rules.pdf · rule 3.2 · 2 of 3 apartments fail");
  assert.equal(complyLegend({ card: c, rule: "2.3" }), "Compliance: Housing rules.pdf · rule 2.3 · 1 of 3 apartments fails");
  assert.equal(complyLegend({ card: card({ all: { rules: 3, pass: 0, fail: 0, unknown: 4 } }), rule: null }), "Compliance: Housing rules.pdf · all rules · nothing measured");
});

test("the marks of a fixture plan: outlines and rooms by letter, each floor in its place, one floor picked", () => {
  const c = card();
  const m = complyMarks({ card: c, rule: null }, MODEL);
  assert.deepEqual(m.apartments.map((a) => [a.apartment, a.state, a.words]), [["F1-01", "fail", "F1-01 · 2 fail"], ["F2-01", "fail", "F2-01 · bedroom too long"], ["F1-02", "fail", "F1-02 · furniture score too low"], ["F1-03", "unchecked", "not checked"], ["F2-02", "unchecked", "not checked"]]);
  // the outline of the apartment as the canvas places it: floor 2 one offset down the stack
  assert.deepEqual(m.apartments[0].rings, [box(0, 0, 10, 8)]);
  assert.deepEqual(m.apartments[1].rings, [box(0, 20, 10, 28)]);
  assert.deepEqual([m.apartments[0].at, m.apartments[1].at], [[5, 4], [5, 24]]);
  // the rooms by their letter in the interior the apartment shows
  assert.deepEqual(m.rooms.map((r) => [r.key, r.name, r.words]), [["F1-01|a", "Hall", "Hall 12.5 m², at most 11"], ["F1-01|b", "Living room", "Living room 2.05 times, at most 2"], ["F2-01|h", "Bedroom", "Bedroom 2.4 times, at most 2"]]);
  assert.deepEqual(m.rooms[0].rings, [box(0, 0, 3, 4)]);
  assert.deepEqual([m.rooms[0].at, m.rooms[1].at], [[1.5, 2], [6.5, 4]]);
  assert.deepEqual(m.rooms[2].rings, [box(0, 20, 4, 28)]);
  assert.deepEqual(m.rooms[2].at, [2, 24]);
  // a rule that fails for the apartment (no room): the reason stays with the apartment
  assert.deepEqual(m.apartments[2].inside, ["96.25 points, at least 97"]);
  assert.deepEqual(m.apartments[0].inside, []);
  // one rule alone
  const one = complyMarks({ card: c, rule: "2.3" }, MODEL);
  assert.deepEqual([one.apartments.filter((a) => a.state === "fail").map((a) => a.apartment), one.rooms.map((r) => r.key)], [["F1-01"], ["F1-01|a"]]);
  // the floor picker: one floor of the stack
  const f2 = complyMarks({ card: c, rule: null }, { ...MODEL, only: 1 });
  assert.deepEqual([f2.apartments.map((a) => a.apartment), f2.rooms.map((r) => r.key)], [["F2-01", "F2-02"], ["F2-01|h"]]);
  const f1 = complyMarks({ card: c, rule: null }, { ...MODEL, only: 0 });
  assert.deepEqual(f1.apartments.map((a) => a.apartment), ["F1-01", "F1-02", "F1-03"]);
  // the apartment shows another interior than the table judged (a preview), or its room is gone: no room is marked,
  // the reason stays with the apartment
  const other = complyMarks({ card: c, rule: "2.3" }, { ...MODEL, shown: { ...MODEL.shown, "F1-01": { design: "J9/F1-01/B", drawing: MODEL.shown["F1-01"]!.drawing } } });
  assert.deepEqual([other.rooms, other.apartments[0].inside], [[], ["Hall 12.5 m², at most 11"]]);
  const gone = complyMarks({ card: c, rule: "2.3" }, { ...MODEL, shown: { ...MODEL.shown, "F1-01": { design: "J1/F1-01/A", drawing: { rooms: [] } } } });
  assert.deepEqual(gone.rooms, []);
  // a room that fails two rules: one mark, both reasons
  const twice = card({ rules: [TABLE.rules[0], rule("3.2", "max-elongation", "No elongated habitable rooms", "2.0", 2, [fail("F1-01", 0, [{ room: "a", name: "Hall", measured: 3, limit: 2, unit: "times", words: null }])])] });
  assert.deepEqual(complyMarks({ card: twice, rule: null }, MODEL).rooms.map((r) => r.words), ["Hall 12.5 m², at most 11; 3 times, at most 2"]);
  // an apartment the canvas does not hold is left out
  assert.deepEqual(complyMarks({ card: c, rule: null }, { ...MODEL, apartments: [], shown: {} }), { apartments: [], rooms: [] });
});

test("the tags at each level: one an apartment zoomed out, one a room zoomed in, not checked at both", () => {
  const m = complyMarks({ card: card(), rule: null }, MODEL);
  assert.deepEqual(complyTags(m, 0).map((t) => [t.key, t.words, t.kind]), [
    ["a:F1-01", "F1-01 · 2 fail", "fail"], ["a:F2-01", "F2-01 · bedroom too long", "fail"], ["a:F1-02", "F1-02 · furniture score too low", "fail"],
    ["a:F1-03", "not checked", "unchecked"], ["a:F2-02", "not checked", "unchecked"]]);
  for (const d of [1, 2])
    assert.deepEqual(complyTags(m, d).map((t) => [t.key, t.words]), [
      ["r:F1-01|a", "Hall 12.5 m², at most 11"], ["r:F1-01|b", "Living room 2.05 times, at most 2"], ["r:F2-01|h", "Bedroom 2.4 times, at most 2"],
      ["a:F1-02:0", "F1-02 · 96.25 points, at least 97"], ["a:F1-03", "not checked"], ["a:F2-02", "not checked"]]);
  // a room's tag carries what a click selects: the room by its letter and name, in the interior shown
  const t = complyTags(m, 1)[0];
  assert.deepEqual([t.apartment, t.room, t.design], ["F1-01", { key: "a", name: "Hall" }, "J1/F1-01/A"]);
});

test("the layer: registered beside the Performance overlay, drawn per level, nothing without a table", () => {
  fresh();
  const tools = CANVAS_LAYERS.map((l) => l.tool);
  assert.equal(tools.indexOf("comply"), tools.indexOf("perf") + 1);
  assert.ok(complyLayer.inSelect && complyLayer.key === "" && !complyLayer.onPointerDown);
  assert.equal(complyLayer.render?.(viewOf(1)), null);
  assert.equal(complyDrawn(null, viewOf(1)), null);
  const shown = { card: card(), rule: null };
  const html = (d: 0 | 1 | 2, hover: { apartment: string; room: string | null } | null = null) => {
    const x = complyDrawn(shown, viewOf(d), hover);
    assert.ok(x);
    return [renderToStaticMarkup(createElement("svg", null, x.svg)), renderToStaticMarkup(createElement("div", null, x.html))];
  };
  // zoomed out: the failing apartments tinted, no room; their tags and "not checked"
  const [s0, h0] = html(0);
  assert.equal((s0.match(/class="cy-apt"/g) ?? []).length, 3);
  assert.match(s0, /<g class="cy-marks l0"/);
  // with the canvas's analysis hatch under the outline (a tint alone reads as one more type colour)
  assert.match(s0, /<pattern id="cy-hatch"[^>]*><line[^>]*class="pf-area-line"/);
  assert.equal((s0.match(/class="cy-apt-hatch" fill="url\(#cy-hatch\)"/g) ?? []).length, 3);
  assert.doesNotMatch(s0, /cy-room/);
  assert.match(s0, /d="M0 0L10 0L10 8L0 8Z"/);
  assert.match(s0, /d="M0 20L10 20L10 28L0 28Z"/);
  assert.equal((h0.match(/class="cy-tag /g) ?? []).length, 5);
  assert.match(h0, /class="cy-tag sn-hit-ignore fail"[^>]*data-apartment="F2-01"[^>]*>F2-01 · bedroom too long<\/button>/);
  assert.match(h0, /class="cy-tag sn-hit-ignore unchecked"[^>]*data-apartment="F1-03"[^>]*>not checked<\/button>/);
  // from the rooms' level on: the failing rooms in ui's hatch of a measure's poor part, each with its tag
  for (const d of [1, 2] as const) {
    const [s, h] = html(d);
    assert.match(s, /<g class="cy-marks"/);
    assert.doesNotMatch(s, /cy-hatch/);
    assert.equal((s.match(/<g class="cy-room">/g) ?? []).length, 3);
    assert.equal((s.match(/class="st-roommark" data-look="bad"/g) ?? []).length, 3);
    assert.match(s, /class="cy-room-line"/);
    assert.match(h, /data-apartment="F1-01" data-room="a"[^>]*>Hall 12\.5 m², at most 11<\/button>/);
    assert.match(h, /data-apartment="F1-02"[^>]*>F1-02 · 96\.25 points, at least 97<\/button>/);
  }
  // the tag of the room stands under the room's name and area (29 px below its label point)
  assert.match(html(1)[1], /style="left:115px;top:99px"[^>]*data-apartment="F1-01" data-room="a"/);
  // a row of the card pointed at: the apartment's shapes and tags are lit
  const [s1, h1] = html(1, { apartment: "F1-01", room: null });
  assert.equal((s1.match(/class="cy-room lit"/g) ?? []).length, 2);
  assert.match(s1, /class="cy-apt lit"/);
  assert.equal((h1.match(/class="cy-tag sn-hit-ignore fail lit"/g) ?? []).length, 2);
  // a tag pointed at: its own room only
  assert.equal((html(1, { apartment: "F1-01", room: "a" })[0].match(/class="cy-room lit"/g) ?? []).length, 1);
  // through the store: shown, the layer draws; hidden, nothing
  complianceSeen("p", [card()]);
  showCompliance(3);
  assert.ok(complyLayer.render?.(viewOf(0))?.svg);
  hideCompliance();
  assert.equal(complyLayer.render?.(viewOf(0)), null);
  // the look is the studio's: tokens only in the layer's rules, no colour or font of its own in the component
  for (const f of ["../src/ui/ComplyLayer.tsx", "../src/studio/complyMarks.ts", "../src/ui/useComplyOverlay.ts"]) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /#[0-9a-fA-F]{3,8}\b|font-family|rgb\(/, f);
  const css = readFileSync(new URL("../src/styles/perfoverlay.css", import.meta.url), "utf8").split("\n").filter((l) => /^\.(sd-overlay \.)?cy-/.test(l));
  assert.ok(css.length >= 10, String(css.length));
  for (const l of css) assert.doesNotMatch(l, /#[0-9a-fA-F]{3,8}\b|font-family|--st-clay/, l);
  assert.ok(css.some((l) => l.includes("var(--st-warn)")));
});

test("the card: its switch, the picked rule's row, a failing row lit; a stale card says so and its switch is off and disabled", () => {
  fresh();
  const c = card();
  const draw = (x: ComplianceCard) => renderToStaticMarkup(createElement(ComplianceCardView, { card: x }));
  complianceSeen("p", [c]);
  let html = draw(c);
  assert.match(html, /<label class="st-toggle sn-comply-switch" title="Off: click to mark the failing apartments and rooms on the plan"><input type="checkbox" role="switch" aria-label="Show on the plan: off"\/><span class="track"><\/span> Show on the plan<\/label>/);
  assert.match(html, /<p class="sn-archive-note">A click on a rule shows only that rule on the plan\.<\/p>/);
  assert.doesNotMatch(html, /sn-comply-stale|disabled/);
  // a rule without a check has no button
  assert.match(html, /<li class="sn-comply-row t-none" data-rule="5\.1"><span class="sn-comply-rule">5\.1<\/span>/);
  showCompliance(3, "3.2");
  hoverCompliance({ apartment: "F2-01", room: "h" });
  html = draw(c);
  assert.match(html, /<input type="checkbox" role="switch" aria-label="Show on the plan: on" checked=""\/>/);
  assert.match(html, /<li class="sn-comply-row t-no pick on" data-rule="3\.2"><button type="button" class="sn-comply-rule" aria-pressed="true" title="Shown alone on the plan: click for all rules again">3\.2<\/button>/);
  assert.equal((html.match(/sn-comply-row t-(no|ok) pick on"/g) ?? []).length, 1);
  assert.match(html, /<li data-apartment="F2-01" class="lit" title="Click selects the apartment on the plan">/);
  assert.match(html, /Rule 3\.2 alone is on the plan: click it again for all rules\./);
  // an older table beside the newest: its switch is disabled with the reason
  const old = card({ id: 1 });
  complianceSeen("p", [old, c]);
  assert.match(draw(old), /<label class="st-toggle sn-comply-switch" title="A newer check stands below: that one can be shown\."><input type="checkbox" role="switch" disabled="" aria-label="Show on the plan: off"\/>/);
  assert.doesNotMatch(draw(old), /class="sn-comply-row t-no pick/);
  // stale: said on the card, the switch off and disabled, no row to pick
  const stale = card({ stale: true });
  complianceSeen("p", [stale]);
  assert.equal(complyNow().on, null);
  html = draw(stale);
  assert.match(html, /^<div class="sn-archive sn-comply stale" data-compliance="3">/);
  assert.match(html, /<label class="st-toggle sn-comply-switch" title="Made before the last change of the criteria or the interiors in use\. Ask to check again\."><input type="checkbox" role="switch" disabled="" aria-label="Show on the plan: off"\/>/);
  assert.match(html, /<p class="sn-archive-note sn-comply-stale">Made before the last change of the criteria or the interiors in use\.<\/p>/);
  assert.doesNotMatch(html, /<button|pick/);
  fresh();
});

test("in 3D: the apartments the checks measured as a paint, the failing ones at the poor end with their reasons", () => {
  const p = complyPaint({ card: card(), rule: null });
  assert.deepEqual([p.line, p.title, p.ends], ["compliance", "Compliance: Housing rules.pdf", { poor: "fails", good: "passes" }]);
  // F2-02 is not measured: no unit (the view draws it as missing); F1-03 has no interior and is not among the checked
  assert.deepEqual(p.units.map((u) => [u.apartment, u.room, u.miss, u.words]), [
    ["F1-01", null, true, "Hall 12.5 m², at most 11; Living room 2.05 times, at most 2"], ["F1-02", null, true, "96.25 points, at least 97"], ["F2-01", null, true, "Bedroom 2.4 times, at most 2"]]);
  const one = complyPaint({ card: card(), rule: "2.3" });
  assert.deepEqual(one.units.map((u) => [u.apartment, u.miss, u.t, u.words]), [["F1-01", true, 1, "Hall 12.5 m², at most 11"], ["F1-02", false, 0, "passes"], ["F2-01", false, 0, "passes"]]);
});

test("the view command as the page reads it", () => {
  assert.deepEqual(commandOf({ do: "analysis", on: true, rule: "3.2", card: 3, document: "D.pdf", words: "Showing rule 3.2" }), { do: "analysis", on: true, rule: "3.2", card: 3, words: "Showing rule 3.2" });
  assert.deepEqual(commandOf({ do: "analysis", on: true, rule: null, card: null, words: "w" }), { do: "analysis", on: true, rule: null, card: null, words: "w" });
  assert.deepEqual(commandOf({ do: "analysis", on: false, rule: "3.2", words: "w" }), { do: "analysis", on: false, rule: null, card: null, words: "w" });
  assert.equal(commandOf({ do: "analysis", words: "w" }), null);
  assert.equal(commandOf({ do: "analysis", on: true }), null);
});
