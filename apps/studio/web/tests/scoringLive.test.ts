// H371 (the architect's pick C): the canvas flips through the options as the server scores them, each with its own numbers,
// then rests on the best with why. The fold of the server's events, the flip that never lags, the card's numbers, the
// words of the stage line, the rest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FLIP_MS, LEADERS, REST_MS, bestWhy, flipCard, foldAnswer, foldLive, leaderNext, liveStart, liveWords, nextFlip } from "../src/studio/scoringLive";
import type { LiveProgress } from "../src/studio/scoringLive";
import { floorStage } from "../src/studio/runStage";
import type { FloorFacts } from "../src/studio/runStage";
import type { OptionScore } from "../src/building/ranking";
import { DEFAULT_PIPELINE, rankFloor } from "../src/studio/pipeline";
import type { FloorRow } from "../src/studio/pipeline";

const keys = ["G1-1", "G1-2", "G2-1"];
const pr = (events: LiveProgress["events"], extra: Partial<LiveProgress> = {}): LiveProgress => ({ ticket: "t", known: true, done: false, events, next: events.length, ...extra });

function score(over: { yes?: number; shape?: number; st?: number | "pending"; total?: number | null }): OptionScore {
  const st = over.st ?? 0.66;
  return {
    index: 0,
    her: { combo: 0, rank: 0, score: 1 },
    apartments: 12,
    furnishable: { available: true, apartments: 12, yes: over.yes ?? 10, maybe: 1, none: 1, share: ((over.yes ?? 10) + 0.5) / 12, not_yes: [] },
    shape: { value: over.shape ?? 0.92, parts: null, weakest: null },
    structure: st === "pending" ? { state: "pending", value: null, queue: 3 } : { state: "done", value: st, outline: null, engine: "stbridge" },
    total: over.total === undefined ? 0.71 : over.total,
    rank: 1,
  };
}

test("the fold: each option's numbers as the server sent them, the counts, the order they came in", () => {
  let l = liveStart(keys);
  assert.equal(liveWords(l), null, "nothing came yet: floorStage keeps its own words");
  l = foldLive(l, pr([{ stage: "start", total: 3, t: 0 }, { stage: "briefs", index: 0, done: 1, total: 3, apartments: 12, t: 0.4 }, { stage: "briefs", index: 2, done: 2, total: 3, apartments: 11, t: 0.9 }]));
  assert.equal(l.counts.briefs, 2);
  assert.deepEqual(l.feed.map((f) => [f.key, f.stage]), [["G1-1", "briefs"], ["G2-1", "briefs"]]);
  assert.equal(liveWords(l)!.words, "scoring the floor plans: 2 of 3 worked out into apartments");
  l = foldLive(l, pr([{ stage: "furnishable", index: 2, done: 1, total: 3, available: true, apartments: 11, yes: 7, maybe: 2, none: 2, share: 0.727 }]));
  assert.deepEqual(l.per["G2-1"].furnishable, { yes: 7, maybe: 2, none: 2, apartments: 11, share: 0.727 });
  assert.equal(liveWords(l)!.words, "scoring furnishable on the archive: 1 of 3");
  l = foldLive(l, pr([{ stage: "shape", index: 2, done: 1, total: 3, value: 0.88 }]));
  assert.equal(l.per["G2-1"].shape, 0.88);
  assert.equal(liveWords(l)!.words, "scoring the shape: 1 of 3");
  l = foldLive(l, pr([{ stage: "stretched", waited: 3, wait: 10 }]));
  assert.match(liveWords(l)!.words, /waiting for the stretched layouts' count/);
  l = foldLive(l, pr([{ stage: "stretched done", ready: false }]));
  assert.equal(l.stretched, "not ready");
  assert.match(liveWords(l)!.words, /queueing the structure runs/);
  // an event of an index the page did not send is left out; the server's counts are taken when larger
  const l2 = foldLive(l, pr([{ stage: "briefs", index: 9, done: 3, total: 3 }], { counts: { briefs: 3, furnishable: 3, shape: 3 } }));
  assert.equal(l2.feed.length, l.feed.length);
  assert.deepEqual(l2.counts, { ...l.counts, briefs: 3, furnishable: 3, shape: 3 });
  assert.equal(foldLive(l, pr([], { known: false })), l, "an unknown ticket changes nothing");
});

test("the flip: the newest option scored, skipping what came meanwhile, never one already shown", () => {
  let l = liveStart(keys);
  assert.equal(nextFlip(l.feed, 0), null);
  l = foldLive(l, pr([0, 1, 2].map((i) => ({ stage: "briefs", index: i, done: i + 1, total: 3, apartments: 12 }))));
  const a = nextFlip(l.feed, 0)!;
  assert.equal(a.key, "G2-1", "three came within one flip: the newest is shown, the canvas is never behind");
  assert.equal(nextFlip(l.feed, a.seq), null, "nothing new: the canvas stays");
  l = foldLive(l, pr([{ stage: "furnishable", index: 0, done: 1, total: 3, yes: 9, apartments: 12, maybe: 0, none: 3, share: 0.75 }]));
  assert.equal(nextFlip(l.feed, a.seq)!.key, "G1-1");
  assert.ok(FLIP_MS >= 400 && FLIP_MS <= 1000, "readable: one to two options a second");
});

test("after the answer: the structure scores as they come go to the feed in the server's order, the count follows", () => {
  const l = foldLive(liveStart(keys), pr([{ stage: "briefs", index: 0, done: 1, total: 3, apartments: 12 }]));
  const prev = new Map<string, OptionScore>();
  const first = new Map([["G1-1", score({ st: "pending" })], ["G1-2", score({ st: 0.7 })], ["G2-1", score({ st: "pending" })]]);
  const a = foldAnswer(l, prev, first, ["G1-2", "G1-1", "G2-1"]);
  assert.ok(a.answered);
  assert.equal(a.counts.structure, 1);
  assert.deepEqual(a.feed.slice(-1).map((f) => [f.key, f.stage]), [["G1-2", "structure"]]);
  const second = new Map([["G1-1", score({ st: 0.6 })], ["G1-2", score({ st: 0.7 })], ["G2-1", score({ st: 0.5 })]]);
  const b = foldAnswer(a, first, second, ["G1-2", "G1-1", "G2-1"]);
  assert.deepEqual(b.feed.slice(-2).map((f) => f.key), ["G1-1", "G2-1"], "only the new ones, best first");
  assert.equal(b.counts.structure, 3);
  assert.equal(liveWords(b), null, "the answer is in: floorStage's structure words stand");
});

test("the card: the option's own numbers, the answer's when it is in, '...' for a score still to come", () => {
  let l = liveStart(keys);
  l = foldLive(l, pr([{ stage: "briefs", index: 1, done: 1, total: 3, apartments: 10 }]));
  let c = flipCard("G1-2", l, undefined, 125, null);
  assert.equal(c.head, "10 apartments");
  assert.deepEqual(c.parts.map((p) => [p.value, p.waiting]), [["...", true], ["...", true], ["...", true]]);
  l = foldLive(l, pr([{ stage: "furnishable", index: 1, done: 1, total: 3, yes: 6, maybe: 2, none: 2, apartments: 10, share: 0.7 }, { stage: "shape", index: 1, done: 1, total: 3, value: 0.915 }]));
  c = flipCard("G1-2", l, undefined, 125, null);
  assert.deepEqual(c.parts.map((p) => p.value), ["6 of 10", "92", "..."]);
  assert.equal(c.parts[0].frac, 0.7);
  c = flipCard("G1-2", l, score({ yes: 11, shape: 0.9, st: 0.655 }), 125, 3);
  assert.deepEqual(c.parts.map((p) => p.value), ["11 of 12", "90", "66"], "the answer replaces the live numbers (stretched counted there)");
  assert.equal(c.rank, "rank 3 of 125");
  const na = flipCard("G1-2", l, { ...score({}), structure: { state: "not available", value: null, why: "no engine" } }, 125, 1);
  assert.equal(na.parts[2].value, "n/a");
});

test("the rest on the best: why in words, the stage line says it, a couple of seconds", () => {
  const sc = new Map([["G1-1", score({ yes: 10, shape: 0.92, st: 0.66 })], ["G2-1", score({ yes: 8, shape: 0.95, st: 0.66 })]]);
  const shares = DEFAULT_PIPELINE.floor.mix;
  const rows = (m: Map<string, OptionScore>): FloorRow[] => [...m].map(([key, o], i) => ({ key, furnishable: o.furnishable.available ? o.furnishable.share : null, shape: o.shape.value, structure: o.structure.value, her: i, order: i }));
  const r = rankFloor(rows(sc), shares);
  assert.deepEqual(r.order, ["G1-1", "G2-1"]);
  const why = bestWhy("G1-1", sc, r.order, r.points);
  assert.match(why, /^G1-1: \d+\.\d points, decided by Furnishable \(\+\d+\.\d points over G2-1\) \(furnishable 10 of 12 and 1 maybe, shape 92, structure 66\)$/, why);
  assert.equal(why.split(" points")[0], `G1-1: ${r.points.get("G1-1")!.total!.toFixed(1)}`, "the pipeline's own points, the order's");
  const tie = new Map([["A", score({})], ["B", score({})]]);
  const rt = rankFloor(rows(tie), shares);
  assert.match(bestWhy("A", tie, rt.order, rt.points), /^A: \d+\.\d points, equal with B: the generator's own score breaks the tie \(/);
  assert.equal(bestWhy("X", new Map(), ["X"], new Map()), "X: the first of the rank");
  const fl = (x: Partial<FloorFacts>): FloorFacts => ({ solving: false, progress: null, ranking: "ranked", options: 125, scored: { quick: 125, structure: 125, pending: 0 }, ...x });
  assert.deepEqual(floorStage(fl({ resting: { key: "G1-1", why } })), { id: "floor-rank", words: `selecting the best: ${why}`, fraction: 1 });
  assert.deepEqual(floorStage(fl({ resting: { key: "G1-1", why, over: true } })), { id: "floor-rank", words: `taking the best: ${why}`, fraction: 1 }, "after the rest Floor takes it: the words stay with it");
  assert.equal(floorStage(fl({}))!.words, "all 125 scored: taking the first", "no rest (an older server): as before");
  assert.ok(REST_MS >= 2000 && REST_MS <= 4000);
  // while scoring with the live fold: its words; without (an older server): the words as before
  const l = foldLive(liveStart(keys), pr([{ stage: "briefs", index: 0, done: 1, total: 3, apartments: 12 }]));
  assert.equal(floorStage(fl({ ranking: "scoring", options: 3, live: l }))!.words, "scoring the floor plans: 1 of 3 worked out into apartments");
  assert.equal(floorStage(fl({ ranking: "scoring", options: 3, live: null }))!.words, "scoring the 3 floor plans: furnishable and shape");
});

test("while the structure runs give nothing: through the leaders of the order now, one per flip, round", () => {
  const order = Array.from({ length: 20 }, (_, i) => `K${i}`);
  assert.equal(leaderNext(order, null), "K0");
  assert.equal(leaderNext(order, "K0"), "K1");
  assert.equal(leaderNext(order, `K${LEADERS - 1}`), "K0", "round: only the first LEADERS");
  assert.equal(leaderNext(order, "K15"), "K0", "an option outside the leaders starts them again");
  assert.equal(leaderNext([], "K0"), null);
});
