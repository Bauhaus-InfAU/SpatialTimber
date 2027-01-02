// The structure's plain figures (the project lead, 2027-01-02; src/studio/structureFigures.ts): the average of the floors
// by area and of the walls by length, the spots above the limit, when a spot is small, the figures of a range, and the
// words every place shows, in both languages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { setLang, textsIn } from "@spatialtimber/ui/lang";
import { PERF } from "../src/texts/performance";
import type { Over } from "../src/texts/performance";
import { SMALL_SPOT_M2, overOf, rangeLoad, structureFigures, structureHow, structureLoad, upTo } from "../src/studio/structureFigures";
import type { LoadStoreys } from "../src/studio/structureFigures";
import { runHeadline, NOTHING } from "../src/studio/steps";
import { upToDateOf } from "../src/studio/perfKnown";
import { PerfPanel } from "../src/ui/PerfPanel";
import { seedBuilding } from "../src/ui/useBuilding";
import { prepare } from "../src/building/model";
import { setStructure } from "../src/parts/structureLayer";
import { LOAD, LOAD_STOREYS } from "./fixtures/load";

const C = 0.625;
const cell = (i: number, j: number, util: number | null, excluded = false) => ({ x: i * C, y: j * C, util, excluded });
const close = (a: number | null, b: number, d = 1e-9) => assert.ok(a !== null && Math.abs(a - b) < d, `${a} is not ${b}`);
const inGerman = (f: () => void) => { setLang("de"); try { f(); } finally { setLang("en"); } };

test("the averages: every rated cell of every storey by its area, a cell at a support left out; the carrying walls by their length", () => {
  const two: LoadStoreys = [
    { storey: 0, slab: [cell(0, 0, 0.1), cell(1, 0, 0.3), cell(2, 0, 9, true), cell(3, 0, null)], walls: [{ a: [0, 0], b: [4, 0], load_bearing: true, util: 0.1 }, { a: [0, 0], b: [0, 1], load_bearing: true, util: 0.6 }, { a: [0, 0], b: [0, 9], load_bearing: false, util: 0.9 }] },
    { storey: 1, slab: [cell(0, 0, 0.5)], walls: [] },
  ];
  const l = structureLoad(two)!;
  close(l.floors, 0.3);
  close(l.walls, (4 * 0.1 + 1 * 0.6) / 5);
  close(l.floorM2, 3 * C * C);
  assert.equal(l.highest, 0.6, "a carrying wall can be the highest; a cell at a support and a wall that carries nothing are not");
  assert.equal(l.spots.length, 0);
  assert.equal(structureLoad(two), l, "worked out once for a run");
  assert.equal(structureLoad(null), null);
  assert.equal(structureLoad([]), null, "a result without its cells has no average");
  assert.equal(structureLoad([{ storey: 0, slab: [cell(0, 0, 0.1)], walls: [] }])!.walls, null);
});

test("a spot is the cells above 1.0 that touch, at a side or a corner, on one storey; 1.0 itself is the limit, not above it", () => {
  const l = structureLoad([
    { storey: 0, slab: [cell(0, 0, 1.1), cell(1, 0, 1.2), cell(2, 1, 1.3), cell(5, 5, 1.01), cell(7, 5, 1.0)], walls: [] },
    { storey: 1, slab: [cell(0, 0, 1.4)], walls: [{ a: [0, 0], b: [C, 0], load_bearing: true, util: 1.2 }, { a: [C, 0], b: [C, C], load_bearing: true, util: 1.1 }] },
  ])!;
  assert.deepEqual(l.spots.map((s) => [s.storey, s.values.length]), [[0, 3], [0, 1], [1, 1]]);
  assert.deepEqual(l.spots[0].box, [0, 0, 3 * C, 2 * C]);
  close(l.overM2, 5 * C * C);
  assert.equal(l.overWalls.length, 1, "two sides of a wall that meet are one place");
  close(l.overWallM, 2 * C);
});

test("small is said only while every spot is small and they are little of the floor; else the area is said", () => {
  const base = { spots: [{ size: SMALL_SPOT_M2 }, { size: C * C }], overM2: SMALL_SPOT_M2 + C * C, floorM2: 1000, overWallM: 0 } as unknown as Parameters<typeof overOf>[0];
  assert.equal(overOf(base).small, true);
  assert.equal(overOf({ ...base, spots: [{ size: SMALL_SPOT_M2 + C * C }] as never }).small, false, "one spot is too large");
  assert.equal(overOf({ ...base, floorM2: 100 }).small, false, "together more than 1 % of the floor");
  const en = textsIn(PERF, "en");
  const de = textsIn(PERF, "de");
  const o = (spots: number, m2: number, small: boolean, wallM = 0): Over => ({ spots, m2, small, wallM });
  assert.deepEqual([o(3, 1.5625, true), o(1, 0.39, true), o(4, 4.6875, false), o(0, 0, false), o(3, 1.5625, true, 2.5), o(0, 0, false, 2.5)].map((x) => en.overLimit(x)), [
    "3 small spots above the limit", "1 small spot above the limit", "4.7 m² in 4 spots above the limit", "nothing above the limit", "3 small spots and 2.5 m of wall above the limit", "2.5 m of wall above the limit",
  ]);
  assert.deepEqual([o(3, 1.5625, true), o(1, 0.39, true), o(4, 4.6875, false), o(0, 0, false), o(3, 1.5625, true, 2.5)].map((x) => de.overLimit(x)), [
    "3 kleine Stellen über der Grenze", "1 kleine Stelle über der Grenze", "4,7 m² an 4 Stellen über der Grenze", "nichts über der Grenze", "3 kleine Stellen und 2,5 m Wand über der Grenze",
  ]);
  assert.deepEqual([en.overSize(o(3, 1.5625, true)), de.overSize(o(3, 1.5625, true)), en.overSize(o(0, 0, false)), de.overSize(o(0, 0, false))], ["1.6 m²", "1,6 m²", "nothing", "nichts"]);
  assert.deepEqual([o(3, 1.5625, true), o(4, 4.6875, false), o(0, 0, false), o(1, 0.39, true, 2.5)].map((x) => en.overShort(x)), ["3 above limit", "4.7 m² above limit", "none above limit", "0.4 m², 2.5 m wall above limit"]);
});

test("the row of the card, for the building and for a range, in both languages", () => {
  assert.deepEqual(structureFigures(LOAD_STOREYS, null), [{ label: "Average, floors", value: "16 %" }, { label: "Average, walls", value: "7 %" }, { label: "Above the limit", value: "0.8 m²" }]);
  const r = rangeLoad(LOAD_STOREYS, [1, Infinity]);
  close(r.floors, 1.1);
  assert.equal(r.walls, null);
  close(r.share, 2 / 202);
  assert.deepEqual(structureFigures(LOAD_STOREYS, [1, Infinity]), [{ label: "Average, floors", value: "110 %" }, { label: "Average, walls", value: "none" }, { label: "Floor area", value: "1 m², 1 %" }]);
  inGerman(() => assert.deepEqual(structureFigures(LOAD_STOREYS, [0, 0.5]), [{ label: "Decken im Mittel", value: "15 %" }, { label: "Wände im Mittel", value: "7 %" }, { label: "Deckenfläche", value: "78 m², 99 %" }]));
});

test("the explanation says this building's numbers in plain words; 'stays below' is never said of a number it does not stay below", () => {
  assert.deepEqual([upTo(0.492), upTo(0.55), upTo(0.5501)], [0.5, 0.55, 0.56]);
  assert.equal(structureHow(LOAD, 0.492), "100 % is all a place can carry: the limit. On average the floors use 16 % and the carrying walls 7 % of it. The highest value is 110 %; 99 of 100 places stay below 50 %. 1 small spot on the floors (0.8 m²) is above the limit, ringed on the plan.");
  const calm = structureLoad([{ storey: 0, slab: [cell(0, 0, 0.1)], walls: [] }])!;
  assert.equal(structureHow(calm, null), "100 % is all a place can carry: the limit. On average the floors use 10 % of it. The highest value is 10 %. Nothing is above the limit.");
  inGerman(() => assert.equal(structureHow(LOAD, 0.492), "100 % ist alles, was eine Stelle tragen kann: die Grenze. Im Mittel sind die Decken zu 16 % und die tragenden Wände zu 7 % ausgenutzt. Die höchste Ausnutzung ist 110 %; 99 von 100 Stellen bleiben unter 50 %. 1 kleine Stelle der Decken (0,8 m²) liegt über der Grenze, im Grundriss umrandet."));
});

test("the run's headline and the card say the same by the same function; opened, the card has no text, the marker at the average", () => {
  const d = { ...NOTHING, structure: { run: "R1", current: true, result: { format: "x", measures: { thinned: { max_util: 1.1, p99_util: 0.49 } }, storeys: LOAD_STOREYS } } } as never;
  assert.equal(runHeadline("structure", d, [], new Set()), "16\u202f% average, 1 above limit", "short: the folded section has one line");
  inGerman(() => assert.equal(runHeadline("structure", d, [], new Set()), "16\u202f% im Mittel, 1 über der Grenze"));
  const seed = seedBuilding();
  const s = { building: seed, prepared: prepare(seed), overSpacedIds: new Set<string>(), options: [], scores: new Map(), browsing: null };
  const facts = { drawn: null, goal: [], check: null, structure: { stage: "after walls left out", load: LOAD, p99: 0.49, wallM: 10, removedM: null, interiorM: null, current: true } };
  const panel = () => {
    const html = renderToStaticMarkup(createElement(PerfPanel, { step: "structure", facts, upToDate: upToDateOf(3, {}), s, shown: null, subdivisions: [], current: "S3", choosing: false, onChoose: () => undefined, onOpenSubdivision: () => undefined, measures: null } as never));
    return html.slice(html.indexOf('data-result="structure"'), html.indexOf('data-result="material"'));
  };
  setStructure({ subdivision: "S3", read: { run: "R1", current: true, result: { format: "x", storeys: LOAD_STOREYS } } as never, util: false, range: null, live: null });
  try {
    const folded = panel();
    assert.match(folded, /<span class="st-perf-num">16 % <span class="st-perf-unit">used on average<\/span><\/span>/);
    assert.match(folded, /<span class="pk-under"><span>1 small spot above the limit<\/span><span>limit<\/span><\/span>/);
    setStructure({ util: true });
    const open = panel();
    assert.match(open, /average, floors<\/span>/, "the marker named");
    assert.match(open, /<dl class="st-range-figrow"><div><dt>Average, floors<\/dt><dd>16 %<\/dd><\/div><div><dt>Average, walls<\/dt><dd>7 %<\/dd><\/div><div><dt>Above the limit<\/dt><dd>0\.8 m²<\/dd><\/div><\/dl>/);
    assert.ok(!open.includes("pk-under") && !open.includes("ms-info\""), "no text by default");
    setStructure({ range: [0.25, Infinity] });
    assert.match(panel(), /<p class="st-range-sel">25 to 150\+ selected<\/p><dl class="st-range-figrow"><div><dt>Average, floors<\/dt><dd>110 %/);
    for (const x of [folded, open]) assert.doesNotMatch(x.replace(/<svg.*?<\/svg>/gs, ""), /99|0\.49|49 %/, "the 99 % figure is gone from the card");
  } finally {
    setStructure({ subdivision: null, read: null, util: false, range: null });
  }
});
