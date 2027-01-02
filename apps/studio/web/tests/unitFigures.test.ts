// The row of figures under every measure's scale (src/studio/unitFigures.ts): the average, the worst value by its word and
// the units that miss the target; a yes/no line its count and share; Shafts its apartments per shaft and its bands; with a
// range the units in it, the same the range lights on the plan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setLang } from "@spatialtimber/ui/lang";
import type { PerfUnits } from "../src/studio/contract";
import { keysIn } from "../src/studio/perfRange";
import { rangeHead, unitFigures } from "../src/studio/unitFigures";

const U = (over: Partial<PerfUnits>, values: readonly (number | boolean)[], miss?: (v: number) => boolean): PerfUnits =>
  ({
    unit: "room", units: "rooms", kind: "number", from: 0, whole: false, percent: false, value_unit: "", worse: "higher", finding: null, yes: null, no: null, compare: "value", target: null,
    ...over,
    values: values.map((v, i) => ({ apartment: `F1-0${i + 1}`, design: null, room: null, value: Number(v), yes: typeof v === "boolean" ? v : !!over.finding && (over.finding.above !== undefined ? v > over.finding.above : v < over.finding.below!), miss: miss ? miss(Number(v)) : null })),
  }) as unknown as PerfUnits;
const row = (fs: { label: string; value: string }[]) => fs.map((f) => `${f.label}: ${f.value}`);
const inGerman = (f: () => void) => { setLang("de"); try { f(); } finally { setLang("en"); } };

const FURN = U({ worse: "lower", finding: { below: 100, words: "below 100" }, target: { better: "higher", value: 90, range: null }, axis: [70, 100] }, [100, 60, 85, 99], (v) => v < 90);
const DARK = U({ value_unit: "m²", finding: { above: 0, words: "with dark floor" } }, [0, 3, 0, 1.5]);
const HALL = U({ unit: "apartment", units: "apartments", percent: true, target: { better: "lower", value: 0.15, range: null } }, [0.1, 0.25, 0.05], (v) => v > 0.15);
const WALK = U({ kind: "yesno", worse: null, yes: "only through another room", no: "reached directly", compare: "count" }, [false, true, false, false]);
const SHAFTS = U({ unit: "wet room", units: "wet rooms", axis: [0, 3], bands: [{ upto: 1, words: "within reach" }, { upto: 2, words: "with a long pipe" }, { upto: null, words: "beyond reach" }] }, [0.2, 0.9, 1.5, 0.7]);

test("a number measure: the average, the worst by its own word, how many miss the target or have the finding, in its own unit", () => {
  assert.deepEqual(row(unitFigures("apartment-furniture-score", FURN, null)), ["Average: 86", "Lowest: 60", "Below 90: 2 of 4"]);
  assert.deepEqual(row(unitFigures("daylight-depth", DARK, null)), ["Average dark floor: 1.1 m²", "Most: 3 m²", "With dark floor: 2 of 4"]);
  assert.deepEqual(row(unitFigures("hall-share", HALL, null)), ["Average hall share: 13.3 %", "Highest: 25 %", "Above 15 %: 1 of 3"]);
  assert.deepEqual(row(unitFigures("door-depth", U({ worse: "lower", whole: true, value_unit: "doors" }, [1, 3]), null)), ["Average: 2 doors", "Fewest: 1 door"]);
  assert.deepEqual(row(unitFigures("net-floor-area", U({ worse: null, value_unit: "m²" }, [30, 50]), null)), ["Average: 40 m²", "Least: 30 m²", "Most: 50 m²"], "no worse end: both ends");
  assert.deepEqual(row(unitFigures("x", U({ worse: null, target: { better: "range", value: null, range: [1, 2] } }, [1.5, 3], (v) => v > 2), null)), ["Average: 2.3", "Highest: 3", "Outside 1 to 2: 1 of 2"]);
  assert.deepEqual(unitFigures("x", U({}, []), null), []);
  inGerman(() => {
    assert.deepEqual(row(unitFigures("apartment-furniture-score", FURN, null)), ["Im Mittel: 86", "Niedrigster Wert: 60", "Unter 90: 2 von 4"]);
    assert.deepEqual(row(unitFigures("hall-share", HALL, null)), ["Fluranteil im Mittel: 13,3 %", "Höchster Wert: 25 %", "Über 15 %: 1 von 3"]);
  });
});

test("a yes/no measure: the count and the share, no average; Shafts: apartments per shaft and its wet rooms by reach", () => {
  assert.deepEqual(row(unitFigures("walk-through-rooms", WALK, null)), ["Only through another room: 1 of 4", "Share: 25 %"]);
  assert.deepEqual(row(unitFigures("shafts", SHAFTS, null, { count: 2, apartments_known: 3 })), ["Apartments per shaft: 1.5", "Within reach: 3 of 4", "With a long pipe: 1 of 4"]);
  assert.deepEqual(row(unitFigures("shafts", SHAFTS, null, { count: 0 })), ["Within reach: 3 of 4", "With a long pipe: 1 of 4"], "no shaft counted: no ratio");
  const coded = { ...SHAFTS, units_code: { text: "wet rooms", code: "shafts.units", params: {} } } as PerfUnits;
  assert.equal(unitFigures("shafts", coded, [0, 1])[0].label, "Wet rooms", "its unit's code stands beside the word");
  const far = { ...SHAFTS, values: [...SHAFTS.values, { ...SHAFTS.values[0], apartment: "F2-01", value: 2.5 }] };
  assert.deepEqual(row(unitFigures("shafts", far, null)), ["Within reach: 3 of 5", "Beyond reach: 1 of 5"], "the worst reach that holds a wet room");
});

test("a count that is 0 or 1 in every unit is counted, not averaged; an average reads to one decimal, a whole one without", () => {
  const open = U({ unit: "apartment", units: "apartments", worse: null, value_unit: "halls" }, [1, 0, 0, 0]);
  assert.deepEqual(row(unitFigures("open-hall", open, null)), ["With 1 hall: 1 of 4", "Share: 25 %"]);
  assert.deepEqual(row(unitFigures("open-hall", open, [0.5, 1])), ["Apartments: 1 of 4", "Share: 25 %"]);
  inGerman(() => assert.deepEqual(row(unitFigures("open-hall", open, null)), ["Mit 1 Flur: 1 von 4", "Anteil: 25 %"]));
  assert.equal(unitFigures("x", U({}, [95.9, 96.04]), null)[0].value, "96");
});

test("a range: the average in it and how many units of all, the ones it lights on the plan", () => {
  assert.deepEqual(row(unitFigures("apartment-furniture-score", FURN, [70, 90])), ["Average: 72.5", "Rooms: 2 of 4"], "the axis's low end holds what lies under it, on the plan and here");
  assert.equal(keysIn(FURN, [70, 90]).length, 2);
  assert.deepEqual(row(unitFigures("hall-share", HALL, [0.3, 0.4])), ["Average hall share: none", "Apartments: 0 of 3"]);
  assert.equal(rangeHead(FURN, [70, 90]), null, "two numbers: ui names them");
  assert.deepEqual(row(unitFigures("shafts", SHAFTS, [1, 2])), ["Wet rooms: 1 of 4", "Share: 25 %"]);
  assert.equal(rangeHead(SHAFTS, [0.5, 1.5]), "Selected: within reach to with a long pipe");
  // a yes/no measure: a range inside one half takes in that half's answer
  assert.deepEqual(row(unitFigures("walk-through-rooms", WALK, [0.6, 0.9])), ["Rooms: 1 of 4", "Share: 25 %"]);
  assert.deepEqual(row(unitFigures("walk-through-rooms", WALK, [0.1, 0.4])), ["Rooms: 3 of 4", "Share: 75 %"]);
  assert.deepEqual(row(unitFigures("walk-through-rooms", WALK, [0.1, Infinity])), ["Rooms: 4 of 4", "Share: 100 %"]);
  assert.equal(rangeHead(WALK, [0.6, 0.9]), "Selected: only through another room");
  assert.equal(rangeHead(WALK, null), null);
});
