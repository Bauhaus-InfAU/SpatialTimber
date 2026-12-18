// What the plan shows while Floor generates: the real candidates, as the Apartment Mix shows them. Each floor carries
// the candidate the generator placed last for it, replaced several times a second; the tag in the plan names the
// candidate, the placement method and the apartments it fitted. A second worker places them (building/floorPreview.ts)
// in step with the generator's own count, read from its progress; after placing, while it ranks and snaps, the floors
// keep their last candidate. If the second worker gives nothing, the plan shows the bare slab.
//
// No React here (tests/floorTrial.test.ts): which candidate to ask for, the floors to draw and the tag's words.

import { textsIn } from "@spatialtimber/ui/src/lang";
import { STEPS as T } from "../texts/steps";

/** The plan asks for a candidate this often (ms): about seven a second, the Apartment Mix's pace. */
export const TRIAL_TICK_MS = 140;
/** The generator places its candidates in batches of this many and reports after each (catalog.ts `FILL_BATCH`). */
export const FILL_BATCH = 48;

const PLACING_FROM = 0.02;
const PLACING_SPAN = 0.53;
/** From this fraction on the generator ranks and snaps: nothing new is placed. */
export const PLACING_END = 0.56;

/** How many candidates the generator has placed, from its own progress (`buildRankedCatalog`: while it places, the
 *  fraction is 0.02 + 0.53 * done / total). Before placing 0, after it all of them. */
export function placedOf(p: { stage: string; fraction: number } | null, total: number): number {
  if (!p || total <= 0) return 0;
  if (p.fraction >= PLACING_END) return total;
  if (!p.stage.startsWith("Placing")) return 0;
  return Math.max(0, Math.min(total, Math.round(((p.fraction - PLACING_FROM) / PLACING_SPAN) * total)));
}

/** The candidate to show at tick `ticks` since the generator last reported `placed`: one of the batch it is placing
 *  now (`placed` + 1 up to the batch's end), one further per tick; once all are placed, the last. */
export function candidateAt(placed: number, total: number, ticks: number): number {
  if (total <= 0) return 0;
  if (placed >= total) return total;
  const end = Math.min(total, placed + FILL_BATCH);
  return Math.min(end, placed + 1 + Math.max(0, Math.floor(ticks)));
}

/** After placing every floor keeps the candidate placed last for it: the first of them the plan does not show yet
 *  (`lastOf` per floor of the recipes, `shown` the candidate each shows now), 0 when all are shown. */
export function owedAfter(lastOf: readonly number[], shown: readonly (number | undefined)[]): number {
  for (let f = 0; f < lastOf.length; f++) if (lastOf[f] && shown[f] !== lastOf[f]) return lastOf[f];
  return 0;
}

/** The placement methods' names, in the language shown when they are read (texts/steps.ts). */
export const METHOD: Readonly<Record<string, string>> = { get freeform() { return textsIn(T).method("freeform"); }, get strips() { return textsIn(T).method("strips"); } };

/** What the tag needs of a candidate (building/floorPreview.ts `Candidate`, its floor left out). */
export type TrialCand<L = unknown> = { n: number; total: number; engine: string; f: number; every: boolean; wanted: number; layout: L | null };

/** The candidates on the plan: per floor the one placed last for it, and the newest of all. */
export type Trial<L = unknown> = { cands: (TrialCand<L> | undefined)[]; last: TrialCand<L> | null; after: boolean };

export const trialStart = <L,>(): Trial<L> => ({ cands: [], last: null, after: false });

/** The trial with a new candidate on its floor ("same plan on every floor": on every floor of `floors`). */
export function trialWith<L>(t: Trial<L>, c: TrialCand<L>, floors: number): Trial<L> {
  const cands = t.cands.slice();
  if (c.every) for (let i = 0; i < Math.max(1, floors); i++) cands[i] = c;
  else cands[c.f] = c;
  return { ...t, cands, last: c };
}

/** The floors the canvas draws: per floor of the building its candidate's placed floor, a hole where none came yet or
 *  the method placed nothing (the bare slab). */
export function trialFloors<L>(t: Trial<L>, floors: number): (L | undefined)[] {
  return Array.from({ length: Math.max(1, floors) }, (_x, i) => t.cands[i]?.layout ?? undefined);
}

/** The tag in the plan, one line, as the Apartment Mix names a candidate: "Floor 2 · candidate 1,234 · Fragments ·
 *  5 of 6 apartments". `floor`: the one floor the plan shows (0 the first), null when it shows all: then the newest
 *  candidate with its floor. */
export function trialTag(t: Trial<{ units: readonly unknown[] }>, floor: number | null): string {
  const c = floor === null ? t.last : t.cands[floor];
  const w = textsIn(T);
  if (!c) return floor === null ? w.trialWaiting : w.trialWaitingFloor(floor + 1);
  return w.trialTag(c.every ? null : (floor ?? c.f) + 1, t.after, c.n, w.method(c.engine), c.layout?.units.length ?? 0, c.wanted);
}
