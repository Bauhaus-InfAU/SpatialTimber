// The run shown while it runs (R10, H280): the page's half of the engine's live lines (src/stc/structure/worker.py, the
// block "the run shown while it runs"; routes `fill_live` and `structure_live`). No React here: the lines as they come
// (`LiveFeed`, `addLines`), the load decoded (`decodeLoad`), what the plan shows after the first `at` steps
// (`liveFrame`: a structure run in the form the canvas draws, the interiors placed so far with their drawings, the
// apartment or walls of the step just shown, the words of the chat line) and the pace a person can follow
// (`paceMs`). The page plays the lines one step after the other; it never holds a result back: the run's own answers
// (the numbers, the step bar, the designs put in use) come as before, the playing only draws over the plan.
import type { Drawing, Placed } from "../design/model";
import { isPlaced } from "../design/model";
import type { ResultSlab, ResultWall, StructureRead } from "./steps";

export type LiveCell = [number, number, boolean];
export type LiveUnit = { storey: number; unit: string; apartment: string | null; fixed?: string | null; moved?: [number, number] | null };
export type LiveGrid = { seq: number; kind: "grid"; storeys: { storey: number; cells: LiveCell[] }[]; units: LiveUnit[] };
export type LiveStep =
  | { seq: number; kind: "start"; stage: string; load: string[] | null }
  | { seq: number; kind: "place"; stage: string; storey: number; unit: string; apartment: string | null; interior: string; moved?: [number, number] | null; n: number; of: number; load: string[] | null; drawing?: Drawing | null }
  | { seq: number; kind: "swap"; stage: string; storey: number; unit: string; apartment: string | null; from: string; to: string; moved?: [number, number] | null; words?: string | null; load: string[] | null; drawing?: Drawing | null }
  | { seq: number; kind: "thin"; stage: string; removed: [number, number, number, number, number][]; out: number | null; pieces: number | null; checked?: number | null; total?: number | null; load: string[] | null; metres?: [number, number] | null };
export type LiveLine = LiveGrid | LiveStep | { seq: number; kind: "end"; spent_s?: number };
export type LiveAnswer = { run: string | null; state: string | null; events: LiveLine[] };

/** The lines of one run as they came: `source` the route, `run` the run's id, `grid` its slab cells, `steps` the steps
 *  in order, `ended` when the run ended (its state done or failed). */
export type LiveFeed = { source: "fill" | "structure"; run: string; grid: LiveGrid | null; steps: LiveStep[]; last: number; ended: boolean };

export const isStep = (x: LiveLine): x is LiveStep => x.kind === "start" || x.kind === "place" || x.kind === "swap" || x.kind === "thin";

/** The feed with an answer of its route added: a new run (or another route) starts a new feed; lines already held are
 *  not added twice. */
export function addLines(feed: LiveFeed | null, source: "fill" | "structure", a: LiveAnswer): LiveFeed | null {
  if (!a.run) return feed && feed.source === source ? null : feed;
  const base: LiveFeed = feed && feed.source === source && feed.run === a.run ? feed : { source, run: a.run, grid: null, steps: [], last: -1, ended: false };
  let { grid, last } = base;
  const steps = [...base.steps];
  for (const x of a.events ?? []) {
    if (typeof x?.seq !== "number" || x.seq <= last) continue;
    last = x.seq;
    if (x.kind === "grid") grid = x as LiveGrid;
    else if (x.kind === "thin") steps.push(...splitThin(x as Extract<LiveStep, { kind: "thin" }>, lastOut(steps)));
    else if (isStep(x)) steps.push(x);
  }
  const ended = a.state === "done" || a.state === "failed" || a.state === "none";
  if (grid === base.grid && steps.length === base.steps.length && last === base.last && ended === base.ended) return base;
  return { ...base, grid, steps, last, ended };
}

// Walls in steps a person can follow (H352; proposal H337 v3, section 05, Walls): the thinning reports a round at a
// time, and a round can take out many pieces at once. A round's line is played as steps of about `THIN_CHUNK` pieces,
// its walls shared out in their order; the count of pieces out climbs in proportion to the walls shown and is the
// round's own count at its last step; the load is the round's own prediction, shown with its last step (the steps
// before keep the load before the round: the engine predicted none for them).
export const THIN_CHUNK = 20;
type ThinStep = Extract<LiveStep, { kind: "thin" }>;
/** The pieces out after the last thin step held (0 before the first). */
export function lastOut(steps: readonly LiveStep[]): number {
  for (let i = steps.length - 1; i >= 0; i--) {
    const s = steps[i];
    if (s.kind === "thin" && typeof s.out === "number") return s.out;
  }
  return 0;
}
/** One round's line as steps of about `THIN_CHUNK` pieces each (the line itself when it holds no more). */
const lenOf = (w: [number, number, number, number, number]) => Math.hypot(w[3] - w[1], w[4] - w[2]);
export function splitThin(s: ThinStep, before: number): ThinStep[] {
  const n = s.removed.length;
  // a line without a count of pieces (H351's check: wall segments, `out` null) counts metres instead: out so far, of all
  const all = typeof s.out === "number" ? null : s.removed.reduce((a, w) => a + lenOf(w), 0);
  const gained = typeof s.out === "number" ? Math.max(0, s.out - before) : n;
  const parts = Math.min(n, Math.max(1, Math.round(gained / THIN_CHUNK)));
  if (parts <= 1) return [all === null ? s : { ...s, metres: [all, all] }];
  const out: ThinStep[] = [];
  for (let j = 0; j < parts; j++) {
    const a = Math.round((n * j) / parts);
    const b = Math.round((n * (j + 1)) / parts);
    const last = j === parts - 1;
    const metres: [number, number] | null = all === null ? null : [s.removed.slice(0, b).reduce((x, w) => x + lenOf(w), 0), all];
    out.push({ ...s, seq: s.seq + j / parts, removed: s.removed.slice(a, b), out: last || typeof s.out !== "number" ? s.out : before + Math.round((gained * b) / n), load: last ? s.load : null, ...(metres ? { metres } : {}) });
  }
  return out;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64I = new Map([...B64].map((c, i) => [c, i]));
/** A load line's storey (base64 of one byte a slab cell, the utilisation in hundredths) as numbers. */
export function decodeLoad(b64: string): number[] {
  const out: number[] = [];
  let buf = 0;
  let bits = 0;
  for (const ch of b64) {
    const v = B64I.get(ch);
    if (v === undefined) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push(((buf >> bits) & 0xff) / 100);
    }
  }
  return out;
}

/** What the plan shows after the first `at` steps of the feed. `read` the run in the form the canvas draws a structure
 *  run (parts/structureLayer.ts: the slab cells with their utilisation, the interior walls taken out so far as not
 *  carrying, the units the engine moved onto its grid), with `inputs.designs` the designs it stands for; `designs` per
 *  apartment the interior placed so far (its id and drawing); `mark` the apartment of the step just shown, `batch` the
 *  walls it took out (per storey index as the engine numbers them); `words` the chat line's. */
export type LiveFrame = {
  source: "fill" | "structure";
  run: string;
  at: number;
  of: number;
  read: StructureRead | null;
  designs: Record<string, { id: string; drawing: Placed }>;
  /** the apartments the run places later: shown without an interior until their step comes, so the interiors appear
   *  one by one (also on a fill again over interiors already in use) */
  hidden: string[];
  mark: { apartment: string; seq: number } | null;
  batch: { seq: number; walls: { storey: number; a: [number, number]; b: [number, number] }[] } | null;
  words: string | null;
};

/** The words of a step for the chat line and the step bar. */
export function stepWords(s: LiveStep): string {
  if (s.kind === "start") return s.stage === "thin" ? "the load of every spot with every wall in place" : "the engine starts placing interiors";
  if (s.kind === "place") return `placing ${s.n} of ${s.of}${s.apartment ? ` (${s.apartment})` : ""}`;
  if (s.kind === "swap") {
    const m = /apartment (\d+) of (\d+)/.exec(s.words ?? "");
    return `second pass${m ? `, apartment ${m[1]} of ${m[2]}` : ""}: ${s.apartment ?? s.unit} gets another interior`;
  }
  // H352: "pieces out: 20 of 52" (the proposal's words), with the checks done so far
  const checked = typeof s.checked === "number" && typeof s.total === "number" ? ` (${s.checked} of ${s.total} checked)` : "";
  if (typeof s.out === "number") return `pieces out: ${s.out}${typeof s.pieces === "number" ? ` of ${s.pieces}` : ""}${checked}`;
  if (s.metres) return `walls out: ${s.metres[0].toFixed(1)} of ${s.metres[1].toFixed(1)} m${checked}`;
  return `walls taken out${checked}`;
}

export function liveFrame(feed: LiveFeed, at: number, designsInUse: Readonly<Record<string, string>> = {}): LiveFrame {
  const n = Math.max(0, Math.min(at, feed.steps.length));
  const shown = feed.steps.slice(0, n);
  const designs: LiveFrame["designs"] = {};
  const moved = new Map<string, [number, number] | null>();
  for (const u of feed.grid?.units ?? []) moved.set(`${u.storey}|${u.unit}`, u.moved ?? null);
  let load: string[] | null = null;
  const removed: { storey: number; a: [number, number]; b: [number, number] }[] = [];
  let mark: LiveFrame["mark"] = null;
  let batch: LiveFrame["batch"] = null;
  for (const s of shown) {
    if (s.load) load = s.load;
    if (s.kind === "place" || s.kind === "swap") {
      const id = s.kind === "place" ? s.interior : s.to;
      moved.set(`${s.storey}|${s.unit}`, s.moved ?? null);
      if (s.apartment && isPlaced(s.drawing)) designs[s.apartment] = { id: `fill:${id}`, drawing: s.drawing };
      mark = s.apartment ? { apartment: s.apartment, seq: s.seq } : mark;
      batch = null;
    } else if (s.kind === "thin") {
      const walls = s.removed.map(([k, x1, y1, x2, y2]) => ({ storey: k, a: [x1, y1] as [number, number], b: [x2, y2] as [number, number] }));
      removed.push(...walls);
      batch = { seq: s.seq, walls };
      mark = null;
    }
  }
  let read: StructureRead | null = null;
  if (feed.grid) {
    const storeys = feed.grid.storeys.map((g, i) => {
      const vals = load && load[i] ? decodeLoad(load[i]) : null;
      const slab: ResultSlab[] = g.cells.map(([x, y, excluded], j) => ({ x, y, excluded, util: vals ? vals[j] ?? null : null }));
      const walls: ResultWall[] = removed.filter((w) => w.storey === g.storey).map((w) => ({ a: w.a, b: w.b, kind: "interior", load_bearing: false, util: null }));
      return { storey: g.storey, walls, slab };
    });
    const units = (feed.grid.units ?? []).map((u) => ({ unit: u.unit, storey: u.storey, apartment: u.apartment, moved: moved.get(`${u.storey}|${u.unit}`) ?? null }));
    read = { run: `live:${feed.run}`, current: true, result: { format: "stc-structure-live", storeys, units }, inputs: { designs: { ...designsInUse } } };
  }
  const last = shown[shown.length - 1];
  const later = new Set<string>();
  for (const s of feed.steps.slice(n)) if (s.kind === "place" && s.apartment && !designs[s.apartment]) later.add(s.apartment);
  return { source: feed.source, run: feed.run, at: n, of: feed.steps.length, read, designs, hidden: [...later].sort(), mark, batch, words: last ? stepWords(last) : null };
}

/** The time a step stays on the plan before the next (ms): 450 ms while the page keeps up, 300 ms when the lines run
 *  ahead (more than six waiting; the warm engine gives a fill's 21 placements within a second or two, so they play over
 *  about ten seconds, while the fill measures and puts them in use), and once the run has ended whatever is left plays
 *  within 4 s. Nothing waits for it: the run's answers show in the step bar and the list at once. */
export const PACE = { step: 450, fast: 300, behind: 6, rest: 4000 } as const;
export function paceMs(waiting: number, ended: boolean): number {
  if (waiting <= 0) return PACE.step;
  if (ended) return Math.max(40, Math.min(PACE.step, PACE.rest / waiting));
  return waiting > PACE.behind ? PACE.fast : PACE.step;
}

// The page stays usable while a run plays (H294, the coordinator's finding C: during a run to the end the main thread
// was busy about three quarters of the time, single tasks up to 2.9 s, so clicks, the panels and Stop waited). Two
// rules. The pace follows what a frame costs here: the next step waits at least `IDLE_SHARE` times the time the last
// step took to draw, so the page is idle at least two thirds of the time whatever the plan holds; and a frame whose
// picture did not change (only new lines arrived, or how many there are) is the frame before, so the plan is not drawn
// again for it.
export const IDLE_SHARE = 3;
export const PACE_MAX = 4000;
/** The wait before the next step: the pace a person can follow, at least `IDLE_SHARE` times the last frame's cost
 *  (ms; null before the first), never more than `PACE_MAX`. */
export function paceAfter(pace: number, cost: number | null): number {
  if (cost === null || !Number.isFinite(cost) || cost <= 0) return pace;
  return Math.min(PACE_MAX, Math.max(pace, Math.ceil(cost * IDLE_SHARE)));
}

/** What a frame draws: two frames with the same key draw the same picture (`of`, the count of lines held, is not in
 *  it). The steps before `at` never change once read (the lines only grow), so the run, `at`, the grid's cells and the
 *  designs in use fix the interiors and the structure drawn. */
export function frameKey(f: LiveFrame): string {
  return [f.source, f.run, f.at, f.hidden.join(","), f.mark ? `${f.mark.apartment}@${f.mark.seq}` : "", f.batch ? f.batch.seq : "", f.words ?? "", (f.read?.result?.storeys ?? []).map((x) => x.slab.length).join(","), JSON.stringify(f.read?.inputs?.designs ?? null)].join("|");
}

/** The frame before when the new one draws the same picture (the canvas is not drawn again), else the new one. */
export function steadyFrame(prev: LiveFrame | null, next: LiveFrame | null): LiveFrame | null {
  if (!prev || !next) return next;
  return frameKey(prev) === frameKey(next) ? prev : next;
}

