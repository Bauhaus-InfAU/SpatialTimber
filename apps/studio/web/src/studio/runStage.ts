// What the canvas shows while a step of a Run works (T028, H352; IN104; the approved proposal H337 v3, section 05 "What
// the canvas shows while it runs"). From the press on the plan always shows something moving and the words in the step
// bar and the chat line change at least every two seconds. Where an algorithm reports real progress the canvas shows it;
// where it does not (the structural model while it loads), the stand-in is driven by what the code does report (the
// model's loading) and never draws plans that do not exist. While the generator places, the plan shows her real
// candidates (studio/floorTrial.ts).
//
// No React here: which stage a running step is in and its words (`floorStage`, `apartmentsStage`, `wallsStage`), the
// drawing classes of each stage (`STAGE_CLASSES`, pinned by tests/runStage.test.ts), what her canvas may draw in Floor
// (`herDuringFloor`: while she places neither the plan in use nor an option), the count of the scores in
// (`scoreCount`), the words of the weighted search (H351's seam, `searchWords`),
// the elapsed seconds (`withElapsed`) and the Run button while a design job works (IN138, `withDesigning`).
import type { ArchiveReady } from "../api";
import type { OptionScore } from "../building/ranking";
import type { FillState, StructureState } from "./steps";
import { liveWords } from "./scoringLive";
import type { LiveFold } from "./scoringLive";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { FRAME } from "../texts/frame";
import { STEPS as T } from "../texts/steps";
import { said } from "../texts/server";

const tx = () => textsIn(T);
/** A line begins with (or holds) these words in either language: the played run's words follow the language shown. */
const both = (pick: (t: ReturnType<typeof tx>) => string): string[] => [pick(textsIn(T, "en")), pick(textsIn(T, "de"))];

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
  "floor-place": "real",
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
 *  Floor placing: each floor's candidate, fading in (`sn-rs-cand`), named by the tag in the plan (`sn-rs-tag`); Floor
 *  ranking: the option of the flip on the plan, named by the same tag; Apartments: the apartments in scope hatched and waiting
 *  (`dz-waiting`), the one judged glowing (`sn-judging`), each one's count of complying interiors (`sn-aptcount`, a gap
 *  `gap`); the model loading: the slab's grid fading in cell by cell (`sn-rs-grid`); the build and the improve: the
 *  apartment fitted now (`sn-fitting`, R10); Walls: the load of every spot
 *  (`st-live`), then the walls turning into the grey band of a non-load-bearing wall (`st-live-batch`, then `dz-walls-light`). */
export const STAGE_CLASSES: Readonly<Record<StageId, readonly string[]>> = {
  "floor-place": ["sn-rs-cand", "sn-rs-tag"],
  "floor-rank": ["sn-rs-tag"],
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

// ── Floor ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The first stage the page itself gives the generator (ui/useBuilding.ts). */
const GEN_STARTING = textsIn(T, "en").genStarting;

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

/** Floor's stage: generating with her words and percent, then the
 *  scores of the options as they come (H371: each option as the server scores it, then structure 16 at a time, with
 *  the count), then the rest on the best (H371) with why it is first. */
export function floorStage(f: FloorFacts): Stage | null {
  if (f.solving) {
    const fr = f.progress?.fraction ?? 0;
    // the generator's own stage words come as its worker writes them (English); only its first is the page's
    const stage = f.progress?.stage ?? null;
    return { id: "floor-place", words: tx().generating(stage === null || stage === GEN_STARTING ? tx().genStarting : stage, pct(fr)), fraction: fr };
  }
  if (f.resting) return { id: "floor-rank", words: f.resting.over ? tx().takingBest(f.resting.why) : tx().selectingBest(f.resting.why), fraction: 1 };
  if (f.ranking === "scoring") {
    const lw = liveWords(f.live ?? null);
    if (lw) return { id: "floor-rank", words: lw.words, fraction: lw.fraction };
    return { id: "floor-rank", words: tx().scoringQuick(f.options), fraction: null };
  }
  if (f.ranking === "structure" || f.ranking === "best") {
    const all = f.scored.structure + f.scored.pending;
    const of = all || f.options;
    return { id: "floor-rank", words: tx().structureScores(f.scored.structure, of, f.ranking === "best"), fraction: of ? f.scored.structure / of : null };
  }
  // every score in and the run still in Floor: it takes the first (a few seconds); the first stays drawn
  if (f.ranking === "ranked") return { id: "floor-rank", words: tx().allScored(f.options), fraction: 1 };
  return null;
}

/** What her canvas may draw while Floor runs: while she places neither the floor plan in use (it is about to be
 *  replaced) nor an option (none exists yet), only the building's slab and cores with her candidates on them
 *  (studio/floorTrial.ts); once the options are scored, the option of the flip (a real plan). */
export function herDuringFloor(stage: Stage | null): { inUse: boolean; option: boolean } {
  if (stage?.id === "floor-place") return { inUse: false, option: false };
  if (stage?.id === "floor-rank") return { inUse: false, option: true };
  return { inUse: true, option: false };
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

/** The words of the weighted search, or null when the run sends none. */
export function searchWords(s: SearchProgress | null | undefined): string | null {
  if (!s || typeof s !== "object" || !s.stage) return null;
  return tx().search(s);      // each language says the search whole (texts/steps.ts)
}

/** The archive's readiness for this brief in words: stored and read, or checked now and kept. */
export function readyWords(r: ArchiveReady | null): string | null {
  if (!r) return null;
  const t = tx();
  if (!r.ready) return t.archiveNoCheck;
  return t.archiveReady(r.comply ?? 0, r.total ?? 0, r.computed ? t.readyComputed(r.seconds ?? 0) : t.readyStored(r.seconds ?? 0));
}

const MODEL = /loading the structural model/;
/** The played run's words of walls taken out (studio/live.ts `stepWords`), in either language. */
const wallsLive = (live: string): boolean => [...both((t) => t.piecesOutHead), ...both((t) => t.wallsOutHead), ...both((t) => t.wallsTakenOut)].some((w) => live.startsWith(w));
/** The second pass, in the server's words or the played run's. */
const secondPass = (words: string): boolean => /second pass/.test(words) || both((t) => t.secondPass).some((w) => words.includes(w));
const READING_OWN = /reading which archive interiors comply/;

/** Apartments' stage from the fill's state: the readiness, the check of each apartment's interiors (the waiting ones
 *  hatched, the judged one glowing, the counts), the model loading (stand-in), the build and the improve (the engine's
 *  live lines; the search's words when it sends them), the apartment layouts placed and measured (the server's words). `live`: the words of the run
 *  played on the plan (studio/live.ts), `shafts` the building's shaft count beside the build when the run sends it. */
export function apartmentsStage(s: FillProgress, ready: ArchiveReady | null, live: string | null): Stage | null {
  if (s.state !== "collecting" && s.state !== "choosing" && s.state !== "placing") return null;
  // the stage is told by the server's English; the words shown are its sentence by its codes (texts/server.ts)
  const msg = (s.message ?? "").trim();
  const shown = msg ? said(msg, s.message_codes) : "";
  const t = tx();
  const frac = s.total ? Math.max(0, Math.min(1, (s.done ?? 0) / s.total)) : null;
  if (s.state === "collecting") {
    if (READING_OWN.test(msg) || msg === "starting" || /^collecting the interiors/.test(msg)) return { id: "apt-ready", words: readyWords(ready) ?? (shown || t.readingReadiness), fraction: null };
    return { id: "apt-check", words: shown || t.checkingInteriors, fraction: frac };
  }
  if (s.state === "choosing") {
    if (MODEL.test(msg)) return { id: "apt-model", words: t.loadingModel, fraction: null };
    const sw = searchWords(s.search);
    const stage = s.search?.stage;
    if (stage === "improve" && sw) return { id: "apt-improve", words: sw, fraction: frac };
    const shafts = typeof s.search?.shafts === "number" ? t.shaftsInBuilding(s.search.shafts) : "";
    return { id: secondPass(live ?? msg) ? "apt-improve" : "apt-build", words: `${live ?? shown ?? t.engineChooses}${shafts}`, fraction: frac };
  }
  // the server's own words: "placing 41 apartment layouts into 18 apartment outlines", then "5 of 41 apartment layouts measured"
  return { id: "apt-place", words: shown || t.placingLayouts, fraction: frac };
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
  if (s.stage === "load" || MODEL.test(msg)) return { id: "walls-model", words: tx().loadingModel, fraction: null };
  const frac = s.total ? Math.max(0, Math.min(1, (s.done ?? 0) / s.total)) : null;
  if (live && wallsLive(live)) return { id: "walls-out", words: live, fraction: frac };
  return { id: "walls-load", words: live ?? (msg ? said(msg, s.message_code) : tx().loadEverySpot), fraction: frac };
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
  const title = tx().withTail(button.title, tx().designingTail(designing));
  if (button.kind === "idle" || button.kind === "done") return { ...button, sub: textsIn(FRAME).designing(designing), title };
  return { ...button, title };
}
