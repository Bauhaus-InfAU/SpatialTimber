// What the canvas shows while Floor scores its options (H371, the architect's pick C, 2026-12-09: "the canvas flips through
// the options as they are scored, each showing its score. and then stay for couple of seconds with the best one and
// lets the user know what is happening"). The server reports each option as it is scored (`scoring_live`, ranking's
// `progress` seam: its briefs made, its furnishable counts on the archive, its shape, then the stretched wait); after the
// answer the structure scores come 16 at a time. The page folds those events per option (`foldLive`), keeps the order
// they came in (`feed`), and the canvas goes through the scored options, one every `FLIP_MS` (`nextFlip`), as the
// Apartment Mix goes through its candidates. Nothing is drawn over the plan: the tag in the plan names the option and
// the count of the part scored now (`flipTag`, `scoredWords`). When every score is in it rests `REST_MS` on the best (the tag names why,
// `bestWhy`) before Floor takes it.
//
// No React here (tests/scoringLive.test.ts). Every number shown is one the server sent for that option.
import type { OptionScore } from "../building/ranking";
import { decidedBy } from "./pipeline";
import type { FloorPoints } from "./pipeline";

export const FLIP_MS = 200;        // a flip at most this often: five options a second, the pace of the Apartment Mix's candidates
export const FLIP_LAG = 5;         // the canvas is at most this many scored options behind the newest (one second of flips)
export const REST_MS = 2500;       // the rest on the best before Floor takes it ("a couple of seconds")
export const POLL_MS = 400;        // the page asks the server for new events this often while it scores
export const FEED_MAX = 400;       // the newest events kept (125 options give about 380 before the structure)

export type LiveEvent = {
  stage: "start" | "kept" | "briefs" | "furnishable" | "shape" | "stretched" | "stretched done" | string;
  t?: number;
  index?: number;
  done?: number;
  total?: number;
  apartments?: number;
  available?: boolean;
  yes?: number;
  maybe?: number;
  none?: number;
  share?: number;
  impossible?: number;
  value?: number | null;
  ready?: boolean;
  waited?: number;
  wait?: number;
};

/** The answer of `subdivision_scores_progress`. */
export type LiveProgress = {
  ticket: string;
  known: boolean;
  done: boolean;
  error?: string | null;
  total?: number | null;
  counts?: { briefs: number; furnishable: number; shape: number };
  stretched?: "waiting" | "ready" | "not ready" | null;
  events: LiveEvent[];
  next: number;
  seconds?: number;
};

/** What the page knows of one option while it is scored. */
export type LiveOption = {
  apartments?: number;
  furnishable?: { yes: number; maybe: number; none: number; apartments: number; share: number | null };
  shape?: number | null;
};

export type FeedItem = { key: string; stage: "briefs" | "furnishable" | "shape" | "structure"; seq: number };

export type LiveFold = {
  /** the option keys in the order sent: event `index` i is `keys[i]` */
  keys: readonly string[];
  total: number;
  counts: { briefs: number; furnishable: number; shape: number; structure: number };
  stretched: "waiting" | "ready" | "not ready" | null;
  /** the answer is in (the quick scores of every option) */
  answered: boolean;
  per: Record<string, LiveOption>;
  feed: FeedItem[];
  seq: number;
};

export function liveStart(keys: readonly string[]): LiveFold {
  return { keys, total: keys.length, counts: { briefs: 0, furnishable: 0, shape: 0, structure: 0 }, stretched: null, answered: false, per: {}, feed: [], seq: 0 };
}

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** The fold with the new events of one progress answer (a new object; `l` is not changed). */
export function foldLive(l: LiveFold, pr: LiveProgress): LiveFold {
  if (!pr.known || !pr.events.length) {
    if (!pr.known || !pr.counts) return l;
  }
  const per = { ...l.per };
  const feed = [...l.feed];
  let seq = l.seq;
  const counts = { ...l.counts };
  let stretched = l.stretched;
  for (const e of pr.events) {
    const key = num(e.index) ? l.keys[e.index] : undefined;
    if (e.stage === "stretched") stretched = "waiting";
    else if (e.stage === "stretched done") stretched = e.ready ? "ready" : "not ready";
    else if (e.stage === "kept") counts.briefs = counts.furnishable = counts.shape = l.total;
    if (!key) continue;
    const o = { ...(per[key] ?? {}) };
    if (e.stage === "briefs") {
      if (num(e.apartments)) o.apartments = e.apartments;
      counts.briefs = Math.max(counts.briefs, e.done ?? 0);
    } else if (e.stage === "furnishable") {
      if (e.available !== false && num(e.yes) && num(e.apartments)) o.furnishable = { yes: e.yes, maybe: e.maybe ?? 0, none: e.none ?? 0, apartments: e.apartments, share: num(e.share) ? e.share : null };
      counts.furnishable = Math.max(counts.furnishable, e.done ?? 0);
    } else if (e.stage === "shape") {
      o.shape = num(e.value) ? e.value : null;
      counts.shape = Math.max(counts.shape, e.done ?? 0);
    } else continue;
    per[key] = o;
    feed.push({ key, stage: e.stage, seq: ++seq });
  }
  if (pr.counts) {
    counts.briefs = Math.max(counts.briefs, pr.counts.briefs);
    counts.furnishable = Math.max(counts.furnishable, pr.counts.furnishable);
    counts.shape = Math.max(counts.shape, pr.counts.shape);
  }
  if (pr.stretched) stretched = pr.stretched;
  return { ...l, per, feed: feed.slice(-FEED_MAX), seq, counts, stretched };
}

/** The fold once an answer of the ranking is in: the options whose structure score is new go to the feed (best first,
 *  as the server made them), the structure count follows the answer. `prev` and `next`: the scores by key before and now. */
export function foldAnswer(l: LiveFold, prev: ReadonlyMap<string, OptionScore>, next: ReadonlyMap<string, OptionScore>, order: readonly string[]): LiveFold {
  const done = (s: OptionScore | undefined) => !!s && s.structure.state !== "pending";
  const fresh = order.filter((k) => done(next.get(k)) && !done(prev.get(k)) && next.get(k)!.structure.state === "done");
  let seq = l.seq;
  const feed = [...l.feed, ...fresh.map((key) => ({ key, stage: "structure" as const, seq: ++seq }))];
  let structure = 0;
  for (const k of l.keys) if (done(next.get(k))) structure++;
  return { ...l, answered: true, feed: feed.slice(-FEED_MAX), seq, counts: { briefs: l.total, furnishable: l.total, shape: l.total, structure } };
}

/** The next option to show: the one scored after `lastSeq`, so the canvas goes through the options one by one; when
 *  more than `lag` came meanwhile it skips to `lag` before the newest (it never falls further behind the scoring), or
 *  null when nothing new came. */
export function nextFlip(feed: readonly FeedItem[], lastSeq: number, lag = FLIP_LAG): FeedItem | null {
  const last = feed[feed.length - 1];
  if (!last || last.seq <= lastSeq) return null;
  const from = Math.max(lastSeq + 1, last.seq - Math.max(0, lag));
  return feed.find((x) => x.seq >= from) ?? last;
}

export const IDLE_FLIPS = 3;       // after the answer, this many flips with nothing new: the canvas goes through the leaders
export const LEADERS = 8;          // ... the first this many of the order now (their quick scores in, structure to come)

/** While the structure runs give nothing new (the first chunk can take 10 s and more), the canvas goes through the
 *  first `n` of the order now, one per flip: real options with their real scores, the leaders the best is chosen from. */
export function leaderNext(order: readonly string[], current: string | null, n = LEADERS): string | null {
  const top = order.slice(0, n);
  if (!top.length) return null;
  const i = current ? top.indexOf(current) : -1;
  return top[(i + 1) % top.length];
}

const pct = (v: number) => `${Math.round(v * 100)}`;

/** The one count worth reading while the options are scored, named by what the server counts at that moment (it goes
 *  through all options once per part, so a count of one part never runs backwards): the options worked out into
 *  apartments, then their furnishable counts, then their shape, and once the quick scores of all are in, the structure
 *  scores in. */
export function scoredWords(l: LiveFold | null, options: number, scored: { structure: number; pending: number }): string {
  if (!l) return "";
  if (!l.answered) return l.counts.shape ? `shape ${l.counts.shape} of ${l.total}` : l.counts.furnishable ? `furnishable ${l.counts.furnishable} of ${l.total}` : `worked out ${l.counts.briefs} of ${l.total}`;
  return scored.pending ? `structure ${scored.structure} of ${options}` : `scored ${options} of ${options}`;
}

/** The tag in the plan while Floor scores, one line: "G1-2 · furnishable 34 of 125" for the option shown now; on the rest
 *  "G1-2 · the best of 125 · 71.3 points, decided by ..." (`best`: the count of options and `bestWhy`'s words in
 *  their short form, the key they begin with not said twice; the step bar says them in full). */
export function flipTag(key: string, count: string, best: { of: number; why: string } | null): string {
  if (!best) return count ? `${key} · ${count}` : key;
  const why = best.why.startsWith(`${key}: `) ? best.why.slice(key.length + 2) : best.why;
  return `${key} · the best of ${best.of}${why ? ` · ${why}` : ""}`;
}

/** Why the best is first, in words, by the pipeline's own points (`rankFloor`: the mix of Floor's card): its points,
 *  what decided it over the second (`decidedBy`), or that the two are equal and her own score breaks the tie, and its
 *  three scores (`withScores` false leaves them out: the short form of the tag in the plan). */
export function bestWhy(best: string, scores: ReadonlyMap<string, OptionScore>, order: readonly string[], points: ReadonlyMap<string, FloorPoints>, withScores = true): string {
  const s = scores.get(best);
  const pa = points.get(best)?.total ?? null;
  const second = order.find((k) => k !== best) ?? null;
  const pb = second ? points.get(second)?.total ?? null : null;
  const head = pa != null ? `${best}: ${pa.toFixed(1)} points` : `${best}: the first of the rank`;
  let lead = "";
  if (pa != null && pb != null && second) {
    if (Math.abs(pa - pb) < 1e-9) lead = `, equal with ${second}: the generator's own score breaks the tie`;
    else {
      const d = decidedBy(new Map(points), [best, second]);
      lead = d ? `, ${d.words}` : `, next ${second} ${pb.toFixed(1)}`;
    }
  }
  const bits = s && withScores
    ? [
        s.furnishable.available ? `furnishable ${s.furnishable.yes} of ${s.furnishable.apartments}${s.furnishable.maybe ? ` and ${s.furnishable.maybe} maybe` : ""}` : null,
        s.shape.value != null ? `shape ${pct(s.shape.value)}` : null,
        s.structure.state === "done" && s.structure.value != null ? `structure ${pct(s.structure.value)}` : null,
      ].filter(Boolean)
    : [];
  return `${head}${lead}${bits.length ? ` (${bits.join(", ")})` : ""}`;
}

/** Floor's words while the options are scored, from the live fold (null when the server sends no events: an older
 *  server, then the words of `floorStage` stand). */
export function liveWords(l: LiveFold | null): { words: string; fraction: number | null } | null {
  if (!l || l.answered) return null;
  const n = l.total;
  const c = l.counts;
  if (!c.briefs && !c.furnishable && !c.shape && !l.stretched) return null;
  const frac = n ? (c.briefs + c.furnishable + c.shape) / (3 * n) : null;
  if (l.stretched === "waiting") return { words: `scoring: ${n} of ${n} scored on the archive, waiting for the stretched layouts' count`, fraction: frac };
  if (l.stretched) return { words: `scoring: ${n} of ${n} scored, queueing the structure runs`, fraction: frac };
  if (c.shape) return { words: `scoring the shape: ${c.shape} of ${n}`, fraction: frac };
  if (c.furnishable) return { words: `scoring furnishable on the archive: ${c.furnishable} of ${n}`, fraction: frac };
  return { words: `scoring the floor plans: ${c.briefs} of ${n} worked out into apartments`, fraction: frac };
}
