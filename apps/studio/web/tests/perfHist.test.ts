// The histogram of a Design performance line (PERFORMANCE.md 8.2, decision AP46; H123; src/studio/perfHist.ts): 10 bars
// always, the round range (the architect's three designs of S4 give the ranges of mockup E), a value on a bar's edge in the bar
// above, the top value in the last bar, yes/no lines on the two outer bars, empty bars as stubs, grey on the good side
// and grey to the accent on the bad side (35 % at the target, the full accent at the far end), the target's place, the
// words of a bar and of a unit, the headline counting units; and on the golden answers of S2 (rows.json): every row's
// histogram counts every unit once and its headline's counts are the units'.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PerfUnitValue, PerfUnits } from "../src/studio/contract";
import type { PerfAnswer } from "../src/studio/perf";
import { targetOf } from "../src/studio/perfMark";
import type { Target } from "../src/studio/perfMark";
import { ACCENT, GREY, HIST, HIST_W, RAMP_FROM, STUB, barTip, barWords, binOf, histOf, mixColour, niceStep, rangeOf, unitHeadline, unitValueWords, unitWords, xOfValue } from "../src/studio/perfHist";
import { panelView } from "../src/studio/perfView";

const here = path.dirname(fileURLToPath(import.meta.url));
const G = JSON.parse(readFileSync(path.join(here, "fixtures", "perf", "rows.json"), "utf8")) as Record<string, PerfAnswer>;

const room = (apartment: string, name: string, value: number, extra: Partial<PerfUnitValue> = {}): PerfUnitValue => ({
  apartment, design: `J1/${apartment}/A`, room: { key: name[0].toLowerCase(), name }, value, yes: false, miss: null, ...extra,
});
const base = (over: Partial<PerfUnits>): PerfUnits => ({
  unit: "room", units: "rooms", kind: "number", from: 0, whole: false, percent: false, value_unit: "", worse: "higher", finding: null, yes: null, no: null,
  compare: "value", target: null, values: [], ...over,
});
const T90: Target = { better: "higher", value: 90, range: null, unit: "", words: "at least 90", factor: 1 };
const T25: Target = { better: "lower", value: 2.5, range: null, unit: "", words: "at most 2.5", factor: 1 };
const T0: Target = { better: "lower", value: 0, range: null, unit: "", words: "at most 0", factor: 1 };

// The architect's S4 (PERFORMANCE.md 8.1): F1-04 J26-A, F1-05 J22-A, F1-06 J23-A
const FURN = base({
  worse: "lower", finding: { below: 100, words: "below 100" }, target: { better: "higher", value: 90, range: null },
  values: [
    ...["Bedroom", "Children", "Bathroom", "Open kitchen"].map((n) => room("F1-04", n, 100, { miss: false })),
    room("F1-04", "Living room", 50, { miss: true, yes: true }),
    ...["Studio", "Bathroom", "Kitchen"].map((n) => room("F1-05", n, 100, { miss: false })),
    ...["Open kitchen", "Studio", "Bathroom"].map((n) => room("F1-06", n, 100, { miss: false })),
  ],
});
const DARK = base({
  value_unit: "m²", finding: { above: 0, words: "with dark floor" },
  values: [room("F1-04", "Bedroom", 2.3438, { yes: true }), room("F1-04", "Children", 1.9531, { yes: true }), room("F1-04", "Living room", 6.25, { yes: true }),
    room("F1-05", "Studio", 15.2344, { yes: true }), room("F1-05", "Kitchen", 0), room("F1-06", "Studio", 22.2656, { yes: true })],
});
const PROP = base({
  from: 1, target: { better: "lower", value: 2.5, range: null },
  values: [room("F1-04", "Bedroom", 1.1667, { miss: false }), room("F1-04", "Children", 1.4, { miss: false }), room("F1-04", "Living room", 1, { miss: false }),
    room("F1-05", "Studio", 1.5, { miss: false }), room("F1-05", "Kitchen", 1, { miss: false }), room("F1-06", "Studio", 1.5, { miss: false })],
});
const WALK = base({
  kind: "yesno", from: null, worse: null, yes: "only through another room", no: "reached directly", compare: "count",
  values: [
    ...["Bedroom", "Children", "Bathroom", "Corridor", "Open kitchen", "Living room"].map((n) => room("F1-04", n, 0, { miss: false })),
    room("F1-05", "Studio", 0, { miss: false }), room("F1-05", "Bathroom", 1, { yes: true, miss: true }), room("F1-05", "Kitchen", 1, { yes: true, miss: true }),
    room("F1-06", "Open kitchen", 0, { miss: false }), room("F1-06", "Studio", 0, { miss: false }), room("F1-06", "Bathroom", 1, { yes: true, miss: true }),
  ],
});
const CORNERS = base({
  from: 4, whole: true, value_unit: "corners", finding: { above: 4, words: "with more than 4 corners" }, compare: "count",
  values: ([["F1-04", "Bedroom", 4], ["F1-04", "Children", 4], ["F1-04", "Bathroom", 4], ["F1-04", "Corridor", 6], ["F1-04", "Open kitchen", 4], ["F1-04", "Living room", 6],
    ["F1-05", "Studio", 8], ["F1-05", "Bathroom", 4], ["F1-05", "Kitchen", 4], ["F1-06", "Open kitchen", 4], ["F1-06", "Studio", 8], ["F1-06", "Bathroom", 4]] as [string, string, number][])
    .map(([a, n, v]) => room(a, n, v, { yes: v > 4 })),
});

test("the round step of 10 bars: 1, 2, 2.5 or 5 times a power of ten; whole numbers at least 1 and never 2.5", () => {
  assert.deepEqual([niceStep(100), niceStep(22.27), niceStep(1.5), niceStep(0.6), niceStep(7)], [10, 2.5, 0.2, 0.1, 1]);
  assert.deepEqual([niceStep(4, true), niceStep(22, true), niceStep(0, true), niceStep(0)], [1, 5, 1, 0.1]);
});

test("the ranges of the architect's designs are those of mockup E: Furnishability 0 to 100, Dark area 0 to 25 m², Room proportions 1 to 3", () => {
  const r = (u: PerfUnits) => rangeOf(u.values.map((x) => x.value), u);
  assert.deepEqual(r(FURN), [0, 10]);
  assert.deepEqual(r(DARK), [0, 2.5]);
  assert.deepEqual(r(PROP), [1, 0.2], "the target 2.5 is inside");
  assert.deepEqual(r(CORNERS), [4, 1]);
});

test("a value on a bar's edge goes into the bar above, the top value into the last bar, below the start into the first", () => {
  assert.equal(binOf(1.4, 1, 0.2), 2, "1.4 on the edge of 1.2 to 1.4 and 1.4 to 1.6");
  assert.equal(binOf(1.3999, 1, 0.2), 1);
  assert.equal(binOf(100, 0, 10), 9);
  assert.equal(binOf(90, 0, 10), 9);
  assert.equal(binOf(-1, 0, 10), 0);
  const h = histOf(PROP);
  assert.deepEqual(h.bars.map((b) => b.units.length), [3, 0, 3, 0, 0, 0, 0, 0, 0, 0], "mockup E: 1.0 to 1.2 three rooms, 1.4 to 1.6 three");
  assert.deepEqual(histOf(DARK).bars.map((b) => b.units.length), [3, 0, 1, 0, 0, 0, 1, 0, 1, 0]);
  assert.deepEqual(histOf(FURN).bars.map((b) => b.units.length), [0, 0, 0, 0, 0, 1, 0, 0, 0, 10]);
});

test("10 bars always: yes/no lines on the two outer bars, empty bars as stubs, heights by the most units in a bar", () => {
  for (const u of [FURN, DARK, PROP, WALK, CORNERS, base({ values: [] })]) assert.equal(histOf(u).bars.length, HIST.bars);
  const w = histOf(WALK);
  assert.deepEqual(w.bars.map((b) => b.units.length), [3, 0, 0, 0, 0, 0, 0, 0, 0, 9]);
  assert.deepEqual([w.bars[0].words, w.bars[9].words, w.bars[4].words], ["only through another room", "reached directly", ""]);
  assert.equal(w.targetX, null, "a yes/no line draws no target line");
  const f = histOf(FURN);
  assert.equal(f.max, 10);
  assert.deepEqual(f.bars.map((b) => b.height), [3, 3, 3, 3, 3, 6, 3, 3, 3, 34], "a stub of 3, one unit at least 6, the most full height");
  assert.ok(f.bars.filter((b) => !b.units.length).every((b) => b.colour === STUB));
  assert.equal(HIST_W, 136);
});

test("colours: grey without a target or on the good side; a bar with a miss from 35 % of the way at the target to the accent at the far end", () => {
  const grey = `rgb(${GREY.join(",")})`;
  assert.ok(histOf(DARK).bars.filter((b) => b.units.length).every((b) => b.colour === grey && b.t === 0), "no target: grey");
  const f = histOf(FURN);
  assert.equal(f.bars[9].colour, grey, "the rooms at 100 meet 90");
  // the bar 50 to 60: its middle 55 is 35 from 90, the far end 0 is 90 from it
  assert.ok(Math.abs(f.bars[5].t - (RAMP_FROM + (1 - RAMP_FROM) * (35 / 90))) < 1e-9);
  assert.equal(f.bars[5].colour, mixColour(f.bars[5].t, ACCENT));
  const w = histOf(WALK);
  assert.equal(w.bars[0].t, 1, "a yes/no line's left bar is the far end");
  assert.equal(w.bars[0].colour, mixColour(1, ACCENT));
  assert.equal(mixColour(1, "#000000"), "rgb(0,0,0)");
  assert.equal(mixColour(0, "#000000"), grey);
  // a miss in the bar where the target stands: 35 % of the way
  const near = base({ target: { better: "higher", value: 90, range: null }, values: [room("A", "Living room", 92, { miss: true })] });
  assert.equal(histOf(near).bars[9].t, RAMP_FROM);
  // the accent of the settings
  assert.equal(histOf(WALK, "#6a9bcc").bars[0].colour, "rgb(106,155,204)");
});

test("the target's place: on a bar's edge in the gap before it, inside a bar by its share of the step", () => {
  assert.equal(histOf(FURN).targetX, 124, "90 of 0 to 100: the gap before the last bar (mockup E)");
  assert.equal(histOf(PROP).targetX, 7 * 14 + 5, "2.5 of 1 to 3: the middle of the bar 2.4 to 2.6");
  assert.equal(xOfValue(0, 0, 10), 0);
  assert.equal(xOfValue(100, 0, 10), HIST_W);
});

test("words: a bar's span, a whole step its value, a share in %; a unit with its apartment and room", () => {
  assert.equal(barWords(50, 60, FURN), "50 to 60");
  assert.equal(barWords(2.5, 5, DARK), "2.5 to 5 m²");
  assert.equal(barWords(6, 7, CORNERS), "6 corners");
  assert.equal(barWords(0.1, 0.2, base({ percent: true })), "10 to 20 %");
  assert.equal(unitValueWords(1, base({ whole: true, value_unit: "doors" })), "1 door");
  assert.equal(unitValueWords(0.1374, base({ percent: true })), "13.7 %");
  assert.equal(unitWords(FURN.values[4], FURN), "F1-04 · Living room 50");
  assert.equal(unitWords(WALK.values[7], WALK), "F1-05 · Bathroom");
  assert.equal(unitWords({ apartment: "F1-04", design: null, room: null, value: 0.2637, yes: false, miss: null }, base({ value_unit: "m/m²" })), "F1-04 0.26 m/m²");
  const tip = barTip(histOf(WALK).bars[0], WALK, 2);
  assert.deepEqual([tip.head, tip.units.length, tip.more], ["only through another room", 2, 1]);
});

test("the headline counts units: misses of a target, a finding without one, the worse end otherwise (PERFORMANCE.md 8.2)", () => {
  assert.equal(unitHeadline(FURN, T90), "1 of 11 rooms below 90 · worst F1-04 Living room: 50");
  assert.equal(unitHeadline(WALK, T0), "3 of 12 rooms only through another room");
  assert.equal(unitHeadline(PROP, T25), "all 6 rooms meet at most 2.5 · highest F1-05 Studio: 1.5");
  assert.equal(unitHeadline(DARK, null), "5 of 6 rooms with dark floor · most F1-06 Studio: 22.3 m²");
  assert.equal(unitHeadline(CORNERS, null), "4 of 12 rooms with more than 4 corners · most F1-05 Studio: 8 corners");
  const privacy = base({ unit: "sleeping room", units: "sleeping rooms", whole: true, value_unit: "doors", worse: "lower", values: [room("F1-04", "Bedroom", 2), room("F1-04", "Children", 2)] });
  assert.equal(unitHeadline(privacy, null), "lowest F1-04 Bedroom: 2 doors · 2 sleeping rooms");
  const none = { ...WALK, values: WALK.values.map((x) => ({ ...x, yes: false, miss: false })) };
  assert.equal(unitHeadline(none, T0), "none of 12 rooms only through another room");
  assert.equal(unitHeadline(base({ values: [] }), null), null);
});

test("the golden answers of S2: every row's histogram counts each unit once, its headline's counts are its units'", () => {
  for (const [scope, a] of Object.entries(G)) {
    if (!a || typeof a !== "object" || !("rows" in a)) continue;
    const v = panelView(a);
    for (const r of [...v.rows, ...v.more]) {
      if (!r.units) continue;
      const h = histOf(r.units);
      assert.equal(h.bars.reduce((s, b) => s + b.units.length, 0), r.units.values.length, `${scope} ${r.id}`);
      if (v.one || r.id === "check") continue;
      const m = /^(\d+) of (\d+) /.exec(r.headline);
      if (!m) continue;
      const t = r.row ? targetOf(r.row) : null;
      const marked = !!t && t.factor !== null && r.units.values.some((x) => x.miss !== null);
      const k = r.units.values.filter((x) => (marked ? x.miss === true : x.yes)).length;
      assert.deepEqual([Number(m[1]), Number(m[2])], [k, r.units.values.length], `${scope} ${r.id}: ${r.headline}`);
    }
  }
  // the building's Walk-through rooms: misses are the rooms the values name, worst F2-01 counted twice
  const walk = G.building.rows.find((r) => r.id === "walk-through-rooms")!;
  const per = walk.per_apartment.filter((e) => e.state === "ok").reduce((s, e) => s + (typeof e.value === "number" ? e.value : 0), 0);
  assert.equal(walk.units!.values.filter((x) => x.miss).length, per);
});
