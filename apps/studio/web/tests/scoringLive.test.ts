// H371 (the architect's pick C): the canvas flips through the options as the server scores them, then rests on the best
// with why. The fold of the server's events, the flip that goes through the options and never lags far, the tag in the
// plan (no card over the plan), the words of the stage line, the rest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FLIP_LAG, FLIP_MS, LEADERS, REST_MS, bestWhy, flipTag, foldAnswer, foldLive, leaderNext, liveStart, liveWords, nextFlip, scoredWords } from "../src/studio/scoringLive";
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

test("the flip: through the options scored one by one, at most FLIP_LAG behind the newest, never one already shown", () => {
  let l = liveStart(keys);
  assert.equal(nextFlip(l.feed, 0), null);
  l = foldLive(l, pr([0, 1, 2].map((i) => ({ stage: "briefs", index: i, done: i + 1, total: 3, apartments: 12 }))));
  const a0 = nextFlip(l.feed, 0)!;
  assert.equal(a0.seq, 1, "three came within one flip: the canvas goes through them one by one");
  assert.equal(nextFlip(l.feed, a0.seq)!.seq, 2);
  assert.equal(nextFlip(l.feed, 0, 0)!.key, "G2-1", "no lag allowed: the newest");
  const a = nextFlip(l.feed, 2)!;
  assert.equal(a.key, "G2-1");
  assert.equal(nextFlip(l.feed, a.seq), null, "nothing new: the canvas stays");
  // many came meanwhile: the canvas skips to FLIP_LAG before the newest, then goes on one by one
  const many = Array.from({ length: 40 }, (_x, i) => ({ key: `K${i}`, stage: "shape" as const, seq: i + 1 }));
  assert.equal(nextFlip(many, 3)!.seq, 40 - FLIP_LAG);
  assert.equal(nextFlip(many, 40 - FLIP_LAG)!.seq, 40 - FLIP_LAG + 1);
  assert.equal(nextFlip(many, 40), null);
  l = foldLive(l, pr([{ stage: "furnishable", index: 0, done: 1, total: 3, yes: 9, apartments: 12, maybe: 0, none: 3, share: 0.75 }]));
  assert.equal(nextFlip(l.feed, a.seq)!.key, "G1-1");
  assert.ok(FLIP_MS >= 140 && FLIP_MS <= 300, "several options a second, as the Apartment Mix shows its candidates");
  assert.ok(FLIP_LAG * FLIP_MS <= 1500, "never much more than a second behind the scoring");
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

test("the tag in the plan, one line: the option and the one count while scoring, the best and why on the rest; no card over the plan", () => {
  let l = foldLive(liveStart(keys), pr([{ stage: "briefs", index: 0, done: 2, total: 3, apartments: 12 }]));
  assert.equal(scoredWords(null, 3, { structure: 0, pending: 0 }), "");
  assert.equal(scoredWords(l, 3, { structure: 0, pending: 0 }), "worked out 2 of 3");
  l = foldLive(l, pr([{ stage: "furnishable", index: 0, done: 1, total: 3, yes: 9, apartments: 12, maybe: 0, none: 3, share: 0.75 }]));
  assert.equal(scoredWords(l, 3, { structure: 0, pending: 0 }), "furnishable 1 of 3", "each part named: its count never runs backwards");
  l = foldLive(l, pr([{ stage: "shape", index: 0, done: 1, total: 3, value: 0.9 }]));
  assert.equal(scoredWords(l, 3, { structure: 0, pending: 0 }), "shape 1 of 3");
  assert.equal(flipTag("G1-2", scoredWords(l, 3, { structure: 0, pending: 0 }), null), "G1-2 · shape 1 of 3");
  const a = foldAnswer(l, new Map(), new Map([["G1-1", score({ st: "pending" })]]), ["G1-1"]);
  assert.equal(scoredWords(a, 125, { structure: 32, pending: 93 }), "structure 32 of 125");
  assert.equal(scoredWords(a, 125, { structure: 125, pending: 0 }), "scored 125 of 125");
  assert.equal(flipTag("G1-2", "", null), "G1-2");
  // the rest: the best of all and why, the key not said twice
  assert.equal(flipTag("G1-2", "scored 125 of 125", { of: 125, why: "G1-2: 71.3 points, decided by Furnishable (+2.0 points over G1-1) (furnishable 10 of 12, shape 92, structure 66)" }),
    "G1-2 · the best of 125 · 71.3 points, decided by Furnishable (+2.0 points over G1-1) (furnishable 10 of 12, shape 92, structure 66)");
  assert.equal(flipTag("X", "", { of: 1, why: "" }), "X · the best of 1");
  assert.ok(!flipTag("G1-2", "scored 1 of 3", { of: 3, why: "G1-2: a\nb" }).startsWith("G1-2 · the best of 3 · G1-2"));
  // the page: the tag goes to the plan's own line; the card and its styles are gone
  const app = readFileSync(new URL("../src/ui/App.tsx", import.meta.url), "utf8");
  assert.match(app, /meta=\{flipShown \? flipTag\(flipShown, scoredCount, restHere \? \{ of: b\.options\.length, why: bestWhy\(restHere\.key, b\.scores, ranked\.order, ranked\.points, false\) \} : null\) : null\}/);
  assert.doesNotMatch(app, /FloorFlip|flipCard/, "no score card over the plan");
  const css = readFileSync(new URL("../src/styles/runstage.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /sn-flip/);
  assert.match(readFileSync(new URL("../src/styles/studio.css", import.meta.url), "utf8"), /\.sd-meta \.t \{ white-space: nowrap; overflow: hidden; text-overflow: ellipsis;/, "the tag stays one line");
  // the run's wait for the rest is as it was: the rest is owed from the last score until its timer ends it
  assert.match(app, /restOwedRef\.current = floorRun && !!b\.live && b\.live\.answered && finalNow && !\(rest && rest\.keys === b\.live\.keys && rest\.over\);/);
  assert.match(app, /setTimeout\(\(\) => setRest\(\(r\) => \(r === rest \? \{ \.\.\.r, over: true \} : r\)\), REST_MS\)/);
});

test("the rest on the best: why in words, the stage line says it, a couple of seconds", () => {
  const sc = new Map([["G1-1", score({ yes: 10, shape: 0.92, st: 0.66 })], ["G2-1", score({ yes: 8, shape: 0.95, st: 0.66 })]]);
  const shares = DEFAULT_PIPELINE.floor.mix;
  const rows = (m: Map<string, OptionScore>): FloorRow[] => [...m].map(([key, o], i) => ({ key, furnishable: o.furnishable.available ? o.furnishable.share : null, shape: o.shape.value, structure: o.structure.value, her: i, order: i }));
  const r = rankFloor(rows(sc), shares);
  assert.deepEqual(r.order, ["G1-1", "G2-1"]);
  const why = bestWhy("G1-1", sc, r.order, r.points);
  assert.match(why, /^G1-1: \d+\.\d points, decided by Furnishable \(\+\d+\.\d points over G2-1\) \(furnishable 10 of 12 and 1 maybe, shape 92, structure 66\)$/, why);
  assert.equal(bestWhy("G1-1", sc, r.order, r.points, false), why.slice(0, why.indexOf(" (furnishable")), "the short form of the tag: without the three scores");
  assert.equal(flipTag("G1-1", "", { of: 2, why: bestWhy("G1-1", sc, r.order, r.points, false) }), `G1-1 · the best of 2 · ${why.slice(6, why.indexOf(" (furnishable"))}`);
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
