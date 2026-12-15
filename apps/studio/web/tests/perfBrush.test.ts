// The brushable strip of every measure (IN95, H329; src/studio/perfBrush.ts): one tick per unit placed by its value from
// good to bad, the threshold on the strip, one shared gradient, the brush's range and click to units, the words under
// the strip, and what the plan colours. On the building's answer of a copy of the architect's project (tests/fixtures/perf/
// rows.json) and on small made-up lines.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { PerfUnits, PerfUnitValue } from "../src/studio/contract";
import type { PerfAnswer } from "../src/studio/perf";
import { EDGE, MAX_ROWS, bandOf, goodness, indicesOf, litNow, merge, nearestTick, oneWords, paintOf, pickRange, pickWords, rampColour, spanWords, stackRows, stripOf, unitKey, worseOf } from "../src/studio/perfBrush";
import { MEASURE_RAMP } from "@spatialtimber/ui";

const B = (JSON.parse(readFileSync(new URL("./fixtures/perf/rows.json", import.meta.url), "utf8")) as { building: PerfAnswer }).building;
const unitsOf = (id: string): PerfUnits => B.rows.find((r) => r.id === id)!.units!;
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

const val = (apartment: string, room: string | null, value: number, extra: Partial<PerfUnitValue> = {}): PerfUnitValue => ({
  apartment,
  design: null,
  room: room ? { key: room, name: room === "b" ? "Bedroom" : room === "l" ? "Living room" : "Bathroom" } : null,
  value,
  yes: false,
  miss: null,
  ...extra,
});
const line = (over: Partial<PerfUnits>, values: PerfUnitValue[]): PerfUnits => ({
  unit: "room", units: "rooms", kind: "number", from: 0, whole: false, percent: false, value_unit: "", worse: "higher", finding: null,
  yes: null, no: null, compare: "value", target: null, values, ...over,
});

test("one tick per unit, never one per bar: every unit with a value of every line of the building gets its tick", () => {
  for (const r of B.rows) {
    const u = r.units;
    if (!u || !u.values.length) continue;
    const s = stripOf(u);
    const withValue = u.kind === "yesno" ? u.values.length : u.values.filter((x) => Number.isFinite(x.value)).length;
    assert.equal(s.ticks.length, withValue, `${r.id}: a tick per unit`);
    assert.deepEqual([...new Set(s.ticks.map((k) => k.i))].length, s.ticks.length, `${r.id}: each unit once`);
    for (const k of s.ticks) assert.ok(k.x >= EDGE - 1e-9 && k.x <= 1 - EDGE + 1e-9 && k.t >= 0 && k.t <= 1 && k.row >= 0 && k.row < MAX_ROWS, `${r.id}: on the strip`);
  }
});

test("the values' own span: Furnishability's 40 rooms spread from 42.5 (bad, right) to 100 (good, left), the target 90 on the strip, the misses in the accent", () => {
  const u = unitsOf("apartment-furniture-score");
  const s = stripOf(u);
  assert.equal(s.worse, "lower", "higher is better: turned round");
  assert.deepEqual([s.lo, s.hi], [42.5, 100]);
  const at = (v: number) => s.ticks.find((k) => u.values[k.i].value === v)!;
  assert.ok(near(at(100).x, EDGE) && near(at(42.5).x, 1 - EDGE), "the best room at the left end, the worst at the right");
  assert.ok(near(s.thr!, EDGE + (1 - 2 * EDGE) * (100 - 90) / (100 - 42.5)), "the threshold where 90 stands");
  assert.equal(s.ticks.filter((k) => k.miss).length, 3, "the 3 rooms below 90");
  for (const k of s.ticks) assert.equal(k.miss, k.x > s.thr!, "beyond the threshold exactly the misses");
  // the colour: ui's ramp, good (t 0) clay, bad (t 1) oat; a miss in the accent
  assert.equal(rampColour(1, true), "var(--sn-over)");
  assert.equal(rampColour(0), MEASURE_RAMP[9]);
  assert.equal(rampColour(1), MEASURE_RAMP[0]);
  assert.equal(rampColour(0.25), MEASURE_RAMP[7]);
  assert.deepEqual([goodness(0), goodness(1), goodness(2)], [1, 0, 0]);
});

test("Proportions and Efficiency: lower is better, the target widens the span so the threshold always lies on the strip", () => {
  const p = stripOf(unitsOf("room-elongation"));
  assert.equal(p.worse, "higher");
  assert.deepEqual([p.lo, p.hi], [1, 2.5], "1.0 to 2.4, the target 2.5 at the right end");
  assert.ok(near(p.thr!, 1 - EDGE));
  const e = stripOf(unitsOf("hall-share"));
  assert.equal(e.worse, "higher");
  assert.equal(e.thr, null, "no per-unit target in this brief: no threshold");
  assert.ok(near(Math.max(...e.ticks.map((k) => k.x)), 1 - EDGE) && near(Math.min(...e.ticks.map((k) => k.x)), EDGE));
});

test("the worse end: the target's other side, else the line's own, else higher", () => {
  assert.equal(worseOf({ target: { better: "higher", value: 1, range: null }, worse: "higher" }), "lower");
  assert.equal(worseOf({ target: { better: "lower", value: 1, range: null }, worse: "lower" }), "higher");
  assert.equal(worseOf({ target: null, worse: "lower" }), "lower");
  assert.equal(worseOf({ target: null, worse: null }), "higher");
});

test("a yes/no line spreads its units over its two halves: without the finding on the good half, with it on the bad one", () => {
  const u = unitsOf("walk-through-rooms");
  const s = stripOf(u);
  const yes = s.ticks.filter((k) => u.values[k.i].yes);
  const no = s.ticks.filter((k) => !u.values[k.i].yes);
  assert.ok(yes.length > 0 && no.length > 0);
  assert.ok(yes.every((k) => k.x > 0.5 && k.t === 1) && no.every((k) => k.x < 0.5 && k.t === 0));
  assert.equal(new Set(no.map((k) => k.x.toFixed(6))).size, no.length, "spread, not stacked on one point");
  assert.equal(stripOf(line({ kind: "yesno" }, [val("A", "b", 1, { yes: true, miss: true }), val("A", "l", 0)])).thr, 0.5, "a target: the threshold in the middle");
});

test("all values alike: at the good end, or at the bad end when they miss; ticks that touch stack, at most MAX_ROWS rows", () => {
  const s = stripOf(line({}, [val("A", "b", 0), val("A", "l", 0), val("B", "b", 0)]));
  assert.ok(s.ticks.every((k) => near(k.x, EDGE)));
  assert.deepEqual(s.ticks.map((k) => k.row), [0, 1, 2]);
  assert.deepEqual(stackRows([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.9]), [0, 1, 2, 3, 3, 3, 0]);
  assert.deepEqual(stackRows([0.1, 0.105, 0.2]), [0, 1, 0], "side by side with room: one row");
});

test("Shafts: the fixed axis 0 to 3 and its bands, the soft and the hard reach marked, the words of a wet room and of a pick", () => {
  const u = line(
    { unit: "wet room", units: "wet rooms", axis: [0, 3], bands: [{ upto: 1, words: "within reach" }, { upto: 2, words: "with a long pipe" }, { upto: null, words: "beyond reach" }] },
    [val("F1-01", "t", 0.5, { words: "WC 1.25 m to S1" }), val("F1-02", "t", 1.5, { words: "shower 4.5 m to S1", yes: true }), val("F1-03", "k", 3, { words: "kitchen with no shaft within reach", yes: true })],
  );
  const s = stripOf(u);
  assert.deepEqual([s.lo, s.hi], [0, 3]);
  assert.deepEqual(s.marks.map((m) => [Math.round(m.x * 1000) / 1000, m.words]), [[0.343, "within reach"], [0.657, "with a long pipe"]]);
  assert.equal(bandOf(u, 1), "within reach");
  assert.equal(bandOf(u, 1.01), "with a long pipe");
  assert.equal(bandOf(u, 2.7), "beyond reach");
  assert.equal(oneWords(u.values[1], u), "F1-02 · Bathroom: shower 4.5 m to S1, with a long pipe");
  assert.equal(pickWords(u, [0, 1, 2]), "3 wet rooms: 1 within reach, 1 with a long pipe, 1 beyond reach");
  assert.equal(pickWords(u, [1, 2]), "2 wet rooms: 1 with a long pipe, 1 beyond reach");
});

test("the brush: a range picks the ticks inside it (either direction), a click the nearest tick within reach, Shift adds", () => {
  const u = unitsOf("apartment-furniture-score");
  const s = stripOf(u);
  const right = pickRange(s, 1, s.thr! + 0.001);
  assert.deepEqual(right.map((i) => u.values[i].value).sort((a, b) => a - b), u.values.filter((x) => x.miss).map((x) => x.value).sort((a, b) => a - b), "from the threshold right: the misses");
  assert.deepEqual(pickRange(s, s.thr! + 0.001, 1), right);
  const worst = s.ticks.find((k) => near(k.x, 1 - EDGE))!;
  assert.equal(nearestTick(s, 1 - EDGE - 0.01), worst.i);
  assert.equal(nearestTick(s, 0.5, null, 0.001), null, "nothing that close: the empty strip");
  const keys = right.map((i) => unitKey(u.values[i]));
  assert.deepEqual(merge(["X|a"], keys, false), keys, "without Shift: the new pick only");
  assert.deepEqual(merge(["X|a"], keys, true), ["X|a", ...keys], "Shift adds");
  assert.deepEqual(merge(["X|a", "Y|b"], ["X|a"], true), ["Y|b"], "Shift on a tick already picked takes it out");
  assert.deepEqual(indicesOf(u, keys).sort(), [...right].sort(), "kept by keys across answers");
  assert.deepEqual(indicesOf(u, ["gone|z"]), []);
  assert.equal(unitKey({ apartment: "F1-04", room: null }), "F1-04|");
});

test("the words under the strip: one unit by name, several counted with their span, a yes/no line by its answers", () => {
  const u = line({}, [val("F1-04", "b", 61), val("F1-04", "l", 74), val("F1-05", "b", 68), val("F2-01", "l", 70)]);
  assert.equal(pickWords(u, [0, 1, 2, 3]), "4 rooms, 61 to 74");
  assert.equal(pickWords(u, [0]), "F1-04 · Bedroom 61");
  assert.equal(pickWords(u, []), "");
  const pct = line({ unit: "apartment", units: "apartments", percent: true }, [val("F1-01", null, 0.0837), val("F1-02", null, 0.1426)]);
  assert.equal(pickWords(pct, [0, 1]), "2 apartments, 8.4 to 14.3 %");
  assert.equal(pickWords(pct, [1]), "F1-02 14.3 %");
  assert.equal(spanWords(3.578, 7.214, { percent: false, value_unit: "m²", whole: false, kind: "number" }), "3.6 to 7.2 m²", "one decimal from 1 on, as the panel writes numbers");
  assert.equal(spanWords(100, 100, { percent: false, value_unit: "", whole: false, kind: "number" }), "100");
  const yn = line({ kind: "yesno", yes: "only through another room", no: "reached directly" }, [val("A", "b", 1, { yes: true }), val("A", "l", 0), val("B", "b", 1, { yes: true })]);
  assert.equal(pickWords(yn, [0, 1, 2]), "3 rooms: 2 only through another room, 1 reached directly");
  assert.equal(pickWords(yn, [0, 2]), "2 rooms only through another room");
  assert.equal(pickWords(yn, [1]), "A · Living room reached directly");
});

test("the plan: every unit with a value coloured along the strip's gradient; what is lit: the pointer's, else the brushed, else nothing", () => {
  const u = unitsOf("apartment-furniture-score");
  const p = paintOf("apartment-furniture-score", "Furnishability", u);
  assert.equal(p.units.length, 40, "every room with a value, not only the failing ones");
  assert.equal(p.units.filter((x) => x.miss).length, 3);
  assert.ok(p.units.every((x) => x.room !== null));
  const e = paintOf("hall-share", "Efficiency", unitsOf("hall-share"));
  assert.ok(e.units.length === 9 && e.units.every((x) => x.room === null), "an apartment's line colours the apartment");
  assert.equal(litNow(null, null), null, "nothing picked: nothing fades");
  assert.deepEqual(litNow(null, [1, 2]), [1, 2]);
  assert.deepEqual(litNow([3], [1, 2]), [3], "the pointer's preview first");
  assert.deepEqual(litNow(null, null, [4]), [4], "a held bar of the first round still lights");
});

// ── the store and the plan (src/ui/usePerfOverlay.ts, src/ui/MeasurePaint.tsx) ──

import { clearBrush, closeOverlay, overlayLineNow, pickMeasure, previewUnits, refreshBrush, resetOverlayLine, setBrush, setPaint } from "../src/ui/usePerfOverlay";
import { paintByApartment, paintNow } from "../src/ui/MeasurePaint";

test("the brush in the store: a brush on a line not shown shows it; a measure picked beside it keeps it (IN79 3B); another measure, Esc or the cross let it go", () => {
  resetOverlayLine();
  setBrush("hall-share", ["F1-01|", "F1-02|"], [{ apartment: "F1-01", room: null }, { apartment: "F1-02", room: null }]);
  let s = overlayLineNow();
  assert.equal(s.pinned, "hall-share", "brushing Efficiency selects it: every measure is selectable");
  assert.deepEqual(s.brush, { line: "hall-share", keys: ["F1-01|", "F1-02|"] });
  pickMeasure("room-elongation", true);
  assert.deepEqual(overlayLineNow().brush?.keys, ["F1-01|", "F1-02|"], "a second measure beside it: the brush stays");
  setBrush("room-elongation", ["F1-04|b"], [{ apartment: "F1-04", room: "b" }]);
  s = overlayLineNow();
  assert.deepEqual([s.pinned, s.also, s.brush?.line], ["hall-share", "room-elongation", "room-elongation"], "brushing the second keeps both measures");
  pickMeasure("daylight-depth");
  assert.equal(overlayLineNow().brush, null, "another measure alone: the brush goes");
  setBrush("daylight-depth", ["F1-04|a"], [{ apartment: "F1-04", room: "a" }]);
  previewUnits([{ apartment: "F2-01", room: "c" }]);
  assert.deepEqual(overlayLineNow().preview, [{ apartment: "F2-01", room: "c" }]);
  previewUnits(null);
  refreshBrush([], []);
  assert.equal(overlayLineNow().brush, null, "every brushed unit gone from the answer: the brush goes");
  setBrush("daylight-depth", ["F1-04|a"], [{ apartment: "F1-04", room: "a" }]);
  setBrush("daylight-depth", [], []);
  assert.equal(overlayLineNow().brush, null, "an empty pick (a click on the empty strip) lets it go");
  setBrush("daylight-depth", ["F1-04|a"], [{ apartment: "F1-04", room: "a" }]);
  clearBrush();
  assert.equal(overlayLineNow().brushUnits, null, "Esc");
  setBrush("daylight-depth", ["F1-04|a"], [{ apartment: "F1-04", room: "a" }]);
  closeOverlay();
  assert.deepEqual([overlayLineNow().pinned, overlayLineNow().brush], [null, null], "the legend's cross");
  resetOverlayLine();
});

test("the plan's colours: only the measure shown, never Daylight (its own field, AP62); by apartment, a room's own or the apartment's", () => {
  resetOverlayLine();
  const p = paintOf("apartment-furniture-score", "Furnishability", unitsOf("apartment-furniture-score"));
  setPaint(p);
  assert.equal(paintNow(), null, "not shown: not coloured");
  pickMeasure("apartment-furniture-score");
  assert.equal(paintNow(), overlayLineNow().paint);
  const by = paintByApartment(p);
  const first = p.units[0];
  assert.equal(by.get(first.apartment)!.rooms.get(first.room!), first);
  pickMeasure("daylight-depth");
  setPaint(paintOf("daylight-depth", "Daylight", unitsOf("daylight-depth")));
  assert.equal(paintNow(), null, "Daylight keeps its field");
  const e = paintOf("hall-share", "Efficiency", unitsOf("hall-share"));
  assert.ok([...paintByApartment(e).values()].every((x) => x.all !== null && x.rooms.size === 0));
  resetOverlayLine();
});
