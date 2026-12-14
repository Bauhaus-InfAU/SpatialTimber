// Step 2's ranking on the page (H274): the options sent as one export, put in the server's order, the score words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildRankedCatalog } from "../src/building/her";
import { inputsFromExport } from "../src/building/io";
import { prepare } from "../src/building/model";
import { herLabel, inRankOrder, scoresByKey, scoreWords } from "../src/building/ranking";
import type { OptionScore, ScoresAnswer } from "../src/building/ranking";
import { choose, optionsDocOf, rankedOptions } from "../src/building/subdivision";
import type { OptionRef } from "../src/building/subdivision";

const ref = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "engines", "apartment-mix", "reference");
const params = { shares: [30, 30, 10, 20, 10], apartmentsPerCore: 4, corridorWidth: 1.5 };
const bar = () => inputsFromExport(JSON.parse(readFileSync(path.join(ref, "inputs", "bar-25x12.json"), "utf8")), params);

test("every option of a Generate goes as one export: index i is option i, its floors as choosing it gives", () => {
  const b = bar();
  const p = prepare(b);
  const cat = buildRankedCatalog(p.inputs, p.combos, p.activeCores.length);
  const opts = rankedOptions(cat);
  const doc = optionsDocOf(b, cat, opts);
  assert.equal(doc.format, "apartment-mix-layouts");
  assert.equal(doc.options.length, opts.length);
  assert.deepEqual(doc.plans, []);
  for (const i of [0, opts.length - 1]) {
    const ch = choose(cat, opts[i], null)!;
    assert.equal(doc.options[i].index, i);
    assert.equal(doc.options[i].combo, opts[i].combo);
    assert.deepEqual(doc.options[i].floors, ch.floors);
  }
});

const opt = (key: string, combo: number, rank: number, score: number): OptionRef => ({ key, combo, rank, score, selection: { combo, floors: [] } });
const sc = (index: number, rank: number, over: Partial<OptionScore> = {}): OptionScore => ({
  index,
  her: { combo: 0, rank: index, score: 10 + index },
  apartments: 21,
  furnishable: { available: true, apartments: 21, yes: 20, maybe: 1, none: 0, share: 0.9762, not_yes: [{ storey: 2, unit: "f2-313", type: "1r", verdict: "maybe" }] },
  shape: { value: 0.95, parts: { compact: 1, corners: 0.9, facade: 1, depth: 0.9 }, weakest: null },
  structure: { state: "pending", value: null, queue: 3 },
  total: 0.9,
  rank,
  ...over,
});

test("the options in the server's order; unscored ones keep her order after them; scores by key", () => {
  const sent = [opt("G1-1", 0, 0, 10), opt("G1-2", 0, 1, 11), opt("G2-1", 1, 0, 12), opt("G2-2", 1, 1, 13)];
  const ans = { format: "f", key: "k", options: [sc(2, 1), sc(0, 2), sc(1, 3)], order: [2, 0, 1], weights: {}, structure_pending: 3, seconds: {} } as ScoresAnswer;
  assert.deepEqual(inRankOrder(sent, ans).map((o) => o.key), ["G2-1", "G1-1", "G1-2", "G2-2"]);
  const m = scoresByKey(sent, ans);
  assert.equal(m.get("G2-1")!.rank, 1);
  assert.equal(m.has("G2-2"), false);
  assert.equal(herLabel(sent[2]), "her G2-1 · group 2, rank 1 · score 12.0");
});

test("the score words: furnishable counts, shape and structure out of 100, the reasons as titles", () => {
  const w = scoreWords(sc(0, 1));
  assert.deepEqual(w.map((x) => [x.key, x.value]), [["furnishable", "20/21"], ["shape", "95"], ["structure", "..."]]);
  assert.match(w[0].title, /1 only for their outline \(maybe\): f2-313 \(1r, maybe\)/);
  assert.equal(w[0].weak, true);
  assert.match(w[1].title, /corners 90/);
  const done = scoreWords(sc(0, 1, { structure: { state: "done", value: 0.47, outline: { max_util: 5.51, p99_util: 1.11 }, engine: "stbridge" } }));
  assert.equal(done[2].value, "47");
  assert.match(done[2].title, /highest load 5\.51/);
  const na = scoreWords(sc(0, 1, { structure: { state: "not available", value: null, why: "no weights" } }));
  assert.equal(na[2].value, "n/a");
  assert.match(na[2].title, /no weights/);
  assert.deepEqual(scoreWords(undefined), []);
});
