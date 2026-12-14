// What the canvas shows while a step of a Run works (T028, H352; IN104; the approved proposal H337 v3, section 05 "What
// the canvas shows while it runs"). From the press on the plan always shows something moving and the words in the step
// bar and the chat line change at least every two seconds. Where an algorithm reports real progress the canvas shows it;
// where it does not (the generator while it places, the structural model while it loads), the stand-in is driven by what
// the code does report (her stage and percent, the model's loading) and never draws plans that do not exist.
//
// No React here: which stage a running step is in and its words (`floorStage`, `apartmentsStage`, `wallsStage`), the
// drawing classes of each stage (`STAGE_CLASSES`, pinned by tests/runStage.test.ts), what her canvas may draw in Floor
// (`herDuringFloor`: nothing of a floor plan while she places), the hatch of the slab (`hatchSpan`), the strip of floor
// plans while they are scored (`stripOf`, `scoreCount`), the words of the weighted search (H351's seam, `searchWords`),
// the elapsed seconds (`withElapsed`) and the Run button while a design job works (IN138, `withDesigning`).
import type { ArchiveReady } from "../api";
import type { OptionScore } from "../building/ranking";
import type { FillState, StructureState } from "./steps";
import { liveWords } from "./scoringLive";
import type { LiveFold } from "./scoringLive";

export type StageId =
  | "floor-place"
  | "floor-rank"
  | "apt-ready"
  | "apt-check"
  | "apt-model"
  | "apt-build"
  | "apt-improve"
  | "apt-place"
  | "walls-model"
  | "walls-load"
  | "walls-out";

/** Whether a stage draws real progress (what the run reports) or a stand-in (driven by the reported stage and percent). */
export const STAGE_KIND: Readonly<Record<StageId, "real" | "stand-in">> = {
  "floor-place": "stand-in",
  "floor-rank": "real",
  "apt-ready": "real",
  "apt-check": "real",
  "apt-model": "stand-in",
  "apt-build": "real",
  "apt-improve": "real",
  "apt-place": "real",
  "walls-model": "stand-in",
  "walls-load": "real",
  "walls-out": "real",
};

/** The classes each stage draws with (the canvas's components use these names; the tests pin them):
 *  Floor placing: the slab hatched in clay up to her percent (`sn-rs-hatch`), no floor plan; Floor ranking: the strip of
 *  small plans (`sn-rs-strip`), the first on the plan; Apartments: the apartments in scope hatched and waiting
 *  (`dz-waiting`), the one judged glowing (`sn-judging`), each one's count of complying interiors (`sn-aptcount`, a gap
 *  `gap`); the model loading: the slab's grid fading in cell by cell (`sn-rs-grid`); the build and the improve: the
 *  apartment fitted now (`sn-fitting`, R10); Walls: the load of every spot
 *  (`st-live`), then the walls turning into the grey band of a non-load-bearing wall (`st-live-batch`, then `dz-walls-light`). */
export const STAGE_CLASSES: Readonly<Record<StageId, readonly string[]>> = {
  "floor-place": ["sn-rs-hatch"],
  "floor-rank": ["sn-rs-strip"],
  "apt-ready": ["dz-waiting"],
  "apt-check": ["dz-waiting", "sn-judging", "sn-aptcount"],
  "apt-model": ["sn-rs-grid"],
  "apt-build": ["sn-fitting", "st-live"],
  "apt-improve": ["sn-fitting", "st-live"],
  "apt-place": ["sn-aptcount"],
  "walls-model": ["sn-rs-grid"],
  "walls-load": ["st-live"],
  "walls-out": ["st-live-batch", "dz-walls-light"],
};

export type Stage = { id: StageId; words: string; fraction: number | null };

const pct = (f: number) => `${Math.round(Math.max(0, Math.min(1, f)) * 100)} %`;
const n0 = (n: number) => n.toLocaleString("en-GB");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ── Floor ────────────────────────────────────────────────────────────────────────────────────────────────────────────

export type FloorFacts = {
  /** her worker works (`useBuilding` `solving`), with her own stage and fraction */
  solving: boolean;
  progress: { stage: string; fraction: number } | null;
  /** where the server's ranking stands (`useBuilding` `ranking`) */
  ranking: "none" | "scoring" | "structure" | "best" | "ranked" | "failed";
  options: number;
  /** the structure scores in and still pending (`scoreCount`) */
  scored: { quick: number; structure: number; pending: number };
  /** H371: the scoring as it runs (server `scoring_live`), absent from an older server */
  live?: LiveFold | null;
  /** H371: every score in, the canvas rests on the best before Floor takes it: its key and why (`over`: the rest is
   *  over and Floor takes it now) */
  resting?: { key: string; why: string; over?: boolean } | null;
};

/** How many options have their quick scores (furnishable and shape) and their structure score, and how many structure
 *  scores the server still owes. */
export function scoreCount(keys: readonly string[], scores: ReadonlyMap<string, OptionScore>): FloorFacts["scored"] {
  let quick = 0;
  let structure = 0;
  let pending = 0;
  for (const k of keys) {
    const s = scores.get(k);
    if (!s) continue;
    quick++;
    if (s.structure?.state === "pending") pending++;
    else structure++;
  }
  return { quick, structure, pending };
}

/** Floor's stage: generating with her words and percent (the generator sends no plans while it places), then the
 *  scores of the options as they come (H371: each option as the server scores it, then structure 16 at a time, with
 *  the count), then the rest on the best (H371) with why it is first. */
export function floorStage(f: FloorFacts): Stage | null {
  if (f.solving) {
    const fr = f.progress?.fraction ?? 0;
    return { id: "floor-place", words: `generating the floor plans: ${f.progress?.stage ?? "Starting"} ${pct(fr)}`, fraction: fr };
  }
  if (f.resting) return { id: "floor-rank", words: `${f.resting.over ? "taking the best" : "selecting the best"}: ${f.resting.why}`, fraction: 1 };
  if (f.ranking === "scoring") {
    const lw = liveWords(f.live ?? null);
    if (lw) return { id: "floor-rank", words: lw.words, fraction: lw.fraction };
    return { id: "floor-rank", words: `scoring the ${plural(f.options, "floor plan")}: furnishable and shape`, fraction: null };
  }
  if (f.ranking === "structure" || f.ranking === "best") {
    const all = f.scored.structure + f.scored.pending;
    const of = all || f.options;
    return { id: "floor-rank", words: `structure scores: ${n0(f.scored.structure)} of ${n0(of)}${f.ranking === "best" ? ", the first is certain" : ""}`, fraction: of ? f.scored.structure / of : null };
  }
  // every score in and the run still in Floor: it takes the first (a few seconds); the first stays drawn, the strip stays
  if (f.ranking === "ranked") return { id: "floor-rank", words: `all ${n0(f.options)} scored: taking the first`, fraction: 1 };
  return null;
}

/** What her canvas may draw while Floor runs: while she places nothing of a floor plan (neither the one in use, which
 *  is about to be replaced, nor an option: none exists yet), only the building's slab and cores under the stand-in;
 *  once the options are scored, the first of them (a real plan). */
export function herDuringFloor(stage: Stage | null): { inUse: boolean; option: boolean } {
  if (stage?.id === "floor-place") return { inUse: false, option: false };
  if (stage?.id === "floor-rank") return { inUse: false, option: true };
  return { inUse: true, option: false };
}

/** The hatch of the slab: the part of the building's box from its left edge that is hatched at fraction `f` (her
 *  percent): [x0, x1] in metres. */
export function hatchSpan(box: { minX: number; maxX: number }, f: number): [number, number] {
  const t = Math.max(0, Math.min(1, Number.isFinite(f) ? f : 0));
  return [box.minX, box.minX + (box.maxX - box.minX) * t];
}

/** The strip of small plans while the options are scored: the first `n` keys in the order now (the order re-sorts as
 *  the scores arrive), each with whether its structure score is in. */
export const STRIP_N = 6;
export function stripOf(order: readonly string[], scores: ReadonlyMap<string, OptionScore>, n = STRIP_N): { key: string; structure: boolean }[] {
  return order.slice(0, n).map((key) => ({ key, structure: !!scores.get(key) && scores.get(key)!.structure?.state !== "pending" }));
}

// ── Apartments ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** The fill's state with the fields of H352 (`fill.py` `STATE_KEYS`) and H351's search (all optional: an older server
 *  sends none of them). */
export type FillProgress = FillState & {
  apartments?: string[] | null;
  judging?: string[] | null;
  counts?: Record<string, number> | null;
  search?: SearchProgress | null;
};

/** The weighted search's progress (H351; H363 took out its check and made the second goal structural stability; the
 *  seam is `fill_state.search` as DESIGN.md "The search of Apartments" names it; every field optional,
 *  whatever is missing is left out of the words): its stage (build, improve, done), the start tried now of all (the
 *  first is shown, the others run quietly), the round, the building's shaft count now and at the first layout, the
 *  stability (1 at the first layout, lower is better), what the last kept swap changed (negative is better). */
export type SearchProgress = {
  stage?: string | null;
  start?: number | null;
  starts?: number | null;
  round?: number | null;
  rounds?: number | null;
  shafts?: number | null;
  shafts_first?: number | null;
  stability?: number | null;
  gain?: { shafts?: number | null; stability?: number | null; total?: number | null } | null;
};

const pctOf = (x: number) => `${x < 0 ? "-" : "+"}${Math.round(Math.abs(x) * 100)} %`;

/** The words of the weighted search, or null when the run sends none. */
export function searchWords(s: SearchProgress | null | undefined): string | null {
  if (!s || typeof s !== "object" || !s.stage) return null;
  const st = String(s.stage);
  const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
  const shafts = num(s.shafts) ? plural(s.shafts, "shaft") : null;
  if (st === "build") return `build${shafts ? `: ${shafts} in the building` : ""}`;
  if (st === "improve") {
    const first0 = shafts && num(s.shafts_first) ? ` (${shafts}, ${s.shafts_first} at the start)` : shafts ? ` (${shafts})` : "";
    if (num(s.start) && s.start > 1) return `improve: another start, ${s.start}${num(s.starts) ? ` of ${s.starts}` : ""}, tried quietly${first0}`;
    const round = num(s.round) ? ` round ${s.round}${num(s.rounds) ? ` of ${s.rounds}` : ""}` : "";
    const g = s.gain ?? null;
    const bits = [
      g && num(g.shafts) && g.shafts !== 0 ? `${plural(Math.abs(g.shafts), "shaft")} ${g.shafts < 0 ? "fewer" : "more"}` : null,
      g && num(g.stability) && Math.round(g.stability * 100) !== 0 ? `stability ${pctOf(g.stability)}` : null,
      g && num(g.total) && Math.round(g.total * 100) !== 0 ? `weighted total ${pctOf(g.total)}` : null,
    ].filter(Boolean);
    return `improve,${round}${bits.length ? `: the last swap ${bits.join(", ")}` : ""}${first0}`;
  }
  if (st === "done") return `search done${shafts ? `: ${shafts}${num(s.shafts_first) ? ` (${s.shafts_first} at the start)` : ""}` : ""}`;
  return st;
}

/** The archive's readiness for this brief in words: stored and read, or checked now and kept. */
export function readyWords(r: ArchiveReady | null): string | null {
  if (!r) return null;
  if (!r.ready) return "no stored check of the archive: the fill measures every interior";
  const how = r.computed ? `checked now in ${(r.seconds ?? 0).toFixed(1)} s, kept for the next run` : `stored, read in ${(r.seconds ?? 0).toFixed(1)} s`;
  return `archive ready for this brief: ${n0(r.comply ?? 0)} of ${n0(r.total ?? 0)} comply (${how})`;
}

const MODEL = /loading the structural model/;
const WALLS_LIVE = /^(pieces out|walls out|walls taken out)/;
const READING_OWN = /reading which archive interiors comply/;
const MEASURED = /^(\d+) of (\d+) interiors measured$/;

/** Apartments' stage from the fill's state: the readiness, the check of each apartment's interiors (the waiting ones
 *  hatched, the judged one glowing, the counts), the model loading (stand-in), the build and the improve (the engine's
 *  live lines; the search's words when it sends them), the chosen interiors measured. `live`: the words of the run
 *  played on the plan (studio/live.ts), `shafts` the building's shaft count beside the build when the run sends it. */
export function apartmentsStage(s: FillProgress, ready: ArchiveReady | null, live: string | null): Stage | null {
  if (s.state !== "collecting" && s.state !== "choosing" && s.state !== "placing") return null;
  const msg = (s.message ?? "").trim();
  const frac = s.total ? Math.max(0, Math.min(1, (s.done ?? 0) / s.total)) : null;
  if (s.state === "collecting") {
    if (READING_OWN.test(msg) || msg === "starting" || /^collecting the interiors/.test(msg)) return { id: "apt-ready", words: readyWords(ready) ?? (msg || "reading the archive's readiness"), fraction: null };
    return { id: "apt-check", words: msg || "checking interiors", fraction: frac };
  }
  if (s.state === "choosing") {
    if (MODEL.test(msg)) return { id: "apt-model", words: "loading the structural model", fraction: null };
    const sw = searchWords(s.search);
    const stage = s.search?.stage;
    if (stage === "improve" && sw) return { id: "apt-improve", words: sw, fraction: frac };
    const shafts = typeof s.search?.shafts === "number" ? ` · ${plural(s.search.shafts, "shaft")} in the building` : "";
    return { id: /second pass/.test(live ?? msg) ? "apt-improve" : "apt-build", words: `${live ?? msg ?? "the engine chooses the interiors"}${shafts}`, fraction: frac };
  }
  const m = MEASURED.exec(msg);
  return { id: "apt-place", words: m ? `measured ${m[1]} of ${m[2]}` : msg || "placing the chosen interiors", fraction: frac };
}

/** What the plan shows of each apartment while Apartments checks the archive: hatched and waiting (in scope, not judged
 *  yet), judged now (glows), and per apartment judged its count of complying interiors (0: a gap, shown before the run
 *  ends). Empty outside the check. */
export type AptWait = { waiting: string[]; judging: string[]; counts: Record<string, number> };
export function aptWait(s: FillProgress, stage: Stage | null): AptWait | null {
  if (!stage || (stage.id !== "apt-ready" && stage.id !== "apt-check" && stage.id !== "apt-model")) return null;
  const scope = Array.isArray(s.apartments) ? s.apartments : [];
  const counts = s.counts && typeof s.counts === "object" ? s.counts : {};
  const judging = Array.isArray(s.judging) ? s.judging : [];
  return { waiting: scope.filter((a) => !(a in counts) && !judging.includes(a)), judging: judging.filter((a) => scope.includes(a) || !scope.length), counts };
}

// ── Walls ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Walls' stage: the model loading (stand-in), the load with every wall in place, then the walls taken out. */
export function wallsStage(s: StructureState, live: string | null): Stage | null {
  if (s.state !== "running") return null;
  const msg = (s.message ?? "").trim();
  if (s.stage === "load" || MODEL.test(msg)) return { id: "walls-model", words: "loading the structural model", fraction: null };
  const frac = s.total ? Math.max(0, Math.min(1, (s.done ?? 0) / s.total)) : null;
  if (live && WALLS_LIVE.test(live)) return { id: "walls-out", words: live, fraction: frac };
  return { id: "walls-load", words: live ?? (msg || "the load of every spot with every wall in place"), fraction: frac };
}

// ── words that move ──────────────────────────────────────────────────────────────────────────────────────────────────

/** The stage's words with the seconds the step has run ("Placing with Fragments 23 % · 14 s"): real time, so the line
 *  changes every second even while a stage reports nothing new. */
export function withElapsed(words: string, ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const t = s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
  return `${words} · ${t}`;
}

/** The tick of the words while a step runs (ms): at most every second, so they change at least every two. */
export const TICK_MS = 1000;

// ── a design job works (IN138, superseding the armed run of IN104 scenario 7) ────────────────────────────────────────

/** The Run button while agent design jobs work on apartments of the floor plan in use: it runs now what can run now
 *  (nothing is armed, nothing starts by itself); when it has nothing to run, its sub-line says what is being designed,
 *  and its title says that a press after the design is put in use runs what it changed. */
export function withDesigning<B extends { kind: string; sub: string; title: string }>(button: B, designing: readonly string[]): B {
  if (!designing.length || button.kind === "running" || button.kind === "reading") return button;
  const names = designing.length <= 3 ? designing.join(", ") : `${designing.length} apartments`;
  const tail = `${names} ${designing.length === 1 ? "is" : "are"} being designed by an agent; once a design is put in use, the steps after it are out of date and run on your press`;
  if (button.kind === "idle" || button.kind === "done") return { ...button, sub: `${names} being designed`, title: `${button.title}. ${tail}` };
  return { ...button, title: `${button.title}. ${tail}` };
}
