// Design performance: the words of numbers and the order worst first (PERFORMANCE.md 3, AP40; H103) on P1's golden
// answers (tests/fixtures/perf/rows.json). The strip they served (one dot per apartment in lanes by type, its band, its
// labels, its hit test) is superseded by the histogram of each line (PERFORMANCE.md 8.2, AP46; H123,
// tests/perfHist.test.ts); its tests went with it, the words and the order stay tested here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PerfAnswer } from "../src/studio/perf";
import { targetOf } from "../src/studio/perfMark";
import type { Target } from "../src/studio/perfMark";
import { hasOrder, numWords, pctWords, targetValues, valueWords, worstFirst } from "../src/studio/perfStrip";
import type { StripSpec } from "../src/studio/perfStrip";
import { stripEntries } from "../src/studio/perfView";

const here = path.dirname(fileURLToPath(import.meta.url));
const G = JSON.parse(readFileSync(path.join(here, "fixtures", "perf", "rows.json"), "utf8")) as Record<string, PerfAnswer>;
const B = G.building;
const rowOf = (id: string, a: PerfAnswer = B) => a.rows.find((r) => r.id === id)!;
const tgt = (better: Target["better"], value: number | null, range: [number, number] | null = null, factor: number | null = 1): Target => ({ better, value, range, unit: "", words: "", factor });

test("numbers in words: one decimal from 1, two below, a share in %", () => {
  assert.deepEqual([numWords(87.01), numWords(2.4), numWords(100), numWords(0.3231), numWords(14.375)], ["87.0", "2.4", "100", "0.32", "14.4"]);
  assert.deepEqual([pctWords(0.4167), pctWords(0.0187), pctWords(1), pctWords(0)], ["41.7 %", "1.9 %", "100 %", "0 %"]);
  assert.equal(valueWords(3.5156, { percent: false, integer: false, unit: "m²" }), "3.5 m²");
  assert.equal(valueWords(2, { percent: false, integer: true, unit: "rooms" }), "2");
  assert.deepEqual(targetValues(tgt("higher", 100, null, 0.01)), [1]);
  assert.deepEqual(targetValues(tgt("range", null, [1, 2])), [1, 2]);
  assert.deepEqual(targetValues(tgt("lower", 5, null, null)), [], "units that do not match: no band");
});

test("worst first: against the target the biggest miss, then the closest to missing; without a target by its worse end", () => {
  const es = [3, 1, 2].map((v, i) => ({ value: v, id: i }));
  const spec = (t: Target | null, worse: StripSpec["worse"]) => ({ target: t, worse });
  assert.deepEqual(worstFirst(es, spec(tgt("lower", 0), null)).map((x) => x.value), [3, 2, 1]);
  assert.deepEqual(worstFirst(es, spec(tgt("higher", 2.5), null)).map((x) => x.value), [1, 2, 3]);
  assert.deepEqual(worstFirst(es, spec(null, "lower")).map((x) => x.value), [1, 2, 3]);
  assert.deepEqual(worstFirst(es, spec(null, null)).map((x) => x.value), [3, 1, 2], "no order known: as given");
  assert.equal(hasOrder(spec(null, null)), false);
  assert.equal(hasOrder(spec(tgt("lower", 0), null)), true);
  // the golden Furnishability: F1-07 87.0 first, then the closest to 90
  const fe = stripEntries(rowOf("apartment-furniture-score"));
  assert.deepEqual(worstFirst(fe, { target: targetOf(rowOf("apartment-furniture-score")), worse: null }).slice(0, 3).map((x) => x.apartment), ["F1-07", "F2-01", "F2-07"]);
});
