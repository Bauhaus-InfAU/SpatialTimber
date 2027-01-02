// The four steps of the studio as one bar, the page's navigation and the place that makes a step (T022, IN78, IN79, H288;
// the proposal of round 2, H282): Building, Floor, Apartments, Walls. There is no Brief step and no Refine step: the brief
// is the panel on the left in every step, and editing works in every step (IN78). The ids stay those of the code that
// drives each step: `building` (the building), `apartments` (shown as Floor: the floor cut into apartments, the
// generator), `interiors` (shown as Apartments: the fill), `structure` (shown as Walls: the structure run).
// No React here: how far the steps are made (`madeUpTo`), what each step shows (`pillsOf`: done, the one shown, the next
// with its word, Generate, Fill or Find, the running one filling as it goes, those a run to the end waits for), what a
// press does (`pressOf`: go to a made step, make the next one, make every step up to a later one hands-free, make the
// shown one again, stop the running one), the steps a press makes (`stepsUpTo`), the step a project opens on
// (`openingStep`), the one line of a run (`runLine`); then the answers of the server's routes of the fill and the
// structure (`fill_*`, `structure_*`, stc_studio.fill and .structure) read through a `call` handed in, so a
// server without these routes (an older one) reads as "nothing yet" and the page goes on (`readSteps`), and the words of
// the panels (`fillSummary`, `structureNumbers`).
import { getLang, textsIn } from "@spatialtimber/ui/lang";
import { overOf, structureLoad } from "./structureFigures";
import { PERF } from "../texts/performance";
import { oneInterior } from "../texts/comply";
import { FRAME } from "../texts/frame";
import { STEPS as T } from "../texts/steps";
import { said, serverTables } from "../texts/server";
import type { Code } from "../texts/server";

const tx = () => textsIn(T);
/** A step's name in the language shown when it is read (texts/frame.ts; the Building step's own in texts/steps.ts). */
const nameNow = (id: Step): string => (id === "building" ? tx().building : textsIn(FRAME).stepName(id === "apartments" ? "floor" : id === "interiors" ? "apartments" : "walls"));
const step = (id: Step, n: number, verb: string | null) => ({ id, n, verb, get name() { return nameNow(id); } });

export type Step = "building" | "apartments" | "interiors" | "structure";
/** The steps in order; `n` from 0, shown from 1; `verb` the word of a step that makes something. */
export const STEPS: readonly { id: Step; n: number; name: string; verb: string | null }[] = [step("building", 0, null), step("apartments", 1, "Generate"), step("interiors", 2, "Fill"), step("structure", 3, "Find")];
export const stepN = (s: Step): number => STEPS.findIndex((x) => x.id === s);
export const stepAt = (n: number): Step => STEPS[Math.max(0, Math.min(STEPS.length - 1, n))].id;
export const stepName = (s: Step): string => STEPS[stepN(s)].name;
/** A step's name as the server knows it (Building, Floor, Apartments, Walls), whatever language is shown: the `step` of
 *  the chat's context, which the server checks against these four; the chip words it in the language shown. */
export const stepNameEn = (s: Step): string => (s === "building" ? textsIn(T, "en").building : textsIn(FRAME, "en").stepName(s === "apartments" ? "floor" : s === "interiors" ? "apartments" : "walls"));
export const verbOf = (s: Step): string | null => STEPS[stepN(s)].verb;
/** The last step. */
export const LAST_STEP: Step = STEPS[STEPS.length - 1].id;

/** What the page knows of the steps. */
export type StepFacts = {
  /** a subdivision is chosen (the project has a current one) */
  hasSubdivision: boolean;
  /** the apartments of the current subdivision, and of them those with a design in use */
  apartments: number;
  withDesign: number;
  /** a fill has been made on the current subdivision (`fill_read.run`) */
  filled: boolean;
  /** the newest structure run is of the designs in use now */
  structureCurrent: boolean;
};

/** The highest step made, every step before it made too: the building always (0); the floor with a subdivision (1);
 *  the apartments once every apartment has a design in use or a fill was made (2); the walls with a current structure
 *  run (3). */
export function madeUpTo(f: StepFacts): number {
  if (!f.hasSubdivision) return 0;
  const all = f.apartments > 0 && f.withDesign >= f.apartments;
  if (!all && !f.filled) return 1;
  if (!f.structureCurrent) return 2;
  return 3;
}

/** The steps a press on `target` makes, in order: those with a word from the first not made up to the target. */
export function stepsUpTo(made: number, target: Step): Step[] {
  const t = stepN(target);
  return STEPS.filter((s) => s.verb && s.n > made && s.n <= t).map((s) => s.id);
}

/** A run of the page: the steps it makes, the step it arrives at, the one making now (its index). */
export type Run = { steps: Step[]; arrive: Step; at: number };

export type Press = { kind: "go"; step: Step } | { kind: "make"; steps: Step[]; arrive: Step; again: boolean } | { kind: "stop" } | { kind: "none"; why: string };

/** What a press on a pill does: while something runs, only its own pill answers (it stops the run); a made step is
 *  gone to, and the step shown is made again when it has a word; a later step makes every step up to it. */
export function pressOf(s: Step, made: number, shown: Step, running: Step | null, stale: Partial<Record<Step, boolean>> = {}): Press {
  if (running) return s === running ? { kind: "stop" } : { kind: "none", why: `${stepName(running)} is running: press it to stop, then go on` };      // not-text: no part of the page reads a press's `why` (the step bar is studio/ribbon.ts)
  const n = stepN(s);
  if (n <= made) {
    // the step shown is made again; so is a step an edit made outdated (R22: it runs again when pressed), with the
    // outdated steps before it
    if (stale[s] && verbOf(s)) {
      const before = STEPS.filter((x) => x.verb && x.n < n && stale[x.id]).map((x) => x.id);
      return { kind: "make", steps: [...before, s], arrive: s, again: true };
    }
    if (s === shown && verbOf(s)) return { kind: "make", steps: [s], arrive: s, again: true };
    return { kind: "go", step: s };
  }
  // a later step makes every step up to it, the outdated made ones before it first (H296: Walls after outlines moved)
  const stale0 = STEPS.filter((x) => x.verb && x.n <= made && stale[x.id]).map((x) => x.id);
  const steps = [...stale0, ...stepsUpTo(made, s)];
  return steps.length ? { kind: "make", steps, arrive: s, again: stale0.length > 0 } : { kind: "go", step: s };
}

export type PillState = "done" | "next" | "ahead" | "run" | "wait";
export type Pill = { id: Step; n: number; name: string; state: PillState; on: boolean; verb: string | null; fraction: number | null; title: string };

// `pillsOf` and `stepStatus` word the pills of the step bar before the ribbon (studio/ribbon.ts, ui/StepBar.tsx): no part
// of the page draws them any more, the tests keep their logic. Their English is therefore marked `not-text`.
/** Each pill: its state (made, the next to make, ahead, running, waited for by a run), whether it is the one shown, the
 *  word it carries (the step's own on the next step and on the step shown when it can be made again, "Stop" while it
 *  runs), how far a running step is (0 to 1, null when the server does not say) and its title. */
export function pillsOf(made: number, shown: Step, running: { step: Step; fraction: number | null } | null, run: Run | null): Pill[] {
  return STEPS.map((s) => {
    const isRun = running?.step === s.id;
    const waits = !!run && run.steps.indexOf(s.id) > run.at;
    const state: PillState = isRun ? "run" : waits ? "wait" : s.n <= made ? "done" : s.n === made + 1 && s.verb ? "next" : "ahead";
    const on = s.id === shown;
    const verb = isRun ? "Stop" : !running && s.verb && (state === "next" || (on && s.n <= made)) ? s.verb : null;
    const title = isRun
      ? `${s.name} is running: press to stop it here`      // not-text: the old pills, see above
      : waits
        ? `${s.name} waits for the run`      // not-text: the old pills
        : state === "done"
          ? on && s.verb
            ? `${s.name}: press to ${s.verb.toLowerCase()} again`      // not-text: the old pills
            : `${s.name}: made; press to go to it`      // not-text: the old pills
          : state === "next"
            ? `${s.name}: press to ${s.verb!.toLowerCase()}`      // not-text: the old pills
            : `${s.name}: press to make every step up to it`;      // not-text: the old pills
    return { id: s.id, n: s.n, name: s.name, state, on, verb, fraction: isRun ? running?.fraction ?? null : null, title };
  });
}

/** The view the canvas shows (IN79, 6B): the plan, the 3D scene (the Building step's, H286), the tree of variants or the
 *  design report (report/ReportView.tsx). */
export type View = "plan" | "3d" | "variants" | "report";
const viewOf = (id: View) => ({ id, get name() { return textsIn(FRAME).viewName(id); } });      // the name in the language shown when it is read
export const VIEWS: readonly { id: View; name: string }[] = [viewOf("plan"), viewOf("3d"), viewOf("variants"), viewOf("report")];
/** The page hides the 3D scene (mounted once opened, H286) whenever the view shown is not 3D (H294, the coordinator's
 *  finding A: Variants chosen after 3D left the city over the tree). In Plan the scene hands over to the 2D canvas by
 *  itself, with its short fade (site/SiteScene.tsx), so the page leaves it that turn; in any other view it is hidden at
 *  once, whatever the scene was asked for last. */
export const sceneHidden = (shown: View): boolean => shown !== "3d" && shown !== "plan";

/** What each step holds, in one line each, as the page knows it (null: nothing to say); `stale` the steps an edit made
 *  outdated (R22: they run again when pressed). */
export type StepLines = {
  lines: Partial<Record<Step, string | null>>;
  stale?: Partial<Record<Step, boolean>>;
  /** what works in a step outside a run, said in place of its line ("Furnishing 1 apartment", IN82 part 4, H310) */
  busy?: Partial<Record<Step, string | null>>;
};

/** The one line of status under a step's name (IN79, section 1 of the proposal): what runs now, what a run waits for,
 *  "outdated" after an edit, what a made step holds, what a press does on the next and on a later step. */
export function stepStatus(p: Pick<Pill, "id" | "state" | "verb">, l: StepLines, runWords: string | null): string {
  if (p.state === "run") return runWords || "running";
  if (p.state === "wait") return "waits for the run";      // not-text: the old pills
  const busy = l.busy?.[p.id];
  if (busy) return busy;
  if (p.state === "done") {
    if (l.stale?.[p.id]) return `outdated: press to ${(verbOf(p.id) ?? "run").toLowerCase()} again`;      // not-text: the old pills
    return l.lines[p.id] || "made";
  }
  if (p.state === "next") return l.stale?.[p.id] ? `outdated: press to ${(verbOf(p.id) ?? "run").toLowerCase()} again` : `press to ${(verbOf(p.id) ?? "run").toLowerCase()}`;      // not-text: the old pills
  // H296: a step made before an edit of the outlines and not again since, behind a step still to make
  return l.stale?.[p.id] ? "outdated: press to run up to here" : "press to run up to here";      // not-text: the old pills
}

/** The step a project opens on: the building while no subdivision is chosen, else the step after the last one made
 *  (Walls when every step is made). */
export function openingStep(f: StepFacts): Step {
  const made = madeUpTo(f);
  return made <= 0 ? "building" : stepAt(made + 1);
}

/** What a step of a run said when it ended. */
/** How a step of a run ended: made (ok), failed (not ok, with its reason), or skipped with its reason (2026-12-15: ok,
 *  `skipped`; the structure on an outline too large, Floor on an outline that is not a rectangle); `halt` ends the run
 *  there without a failure (nothing after it has anything to work on). */
export type RunEnd = { step: Step; ok: boolean; words: string; skipped?: boolean; halt?: boolean };

/** One ended step in the run's line: "done Floor: S3 in use", or "Walls skipped: outline too large". */
export const endedWords = (e: RunEnd): string => (e.skipped ? tx().skipped(stepName(e.step), e.words) : tx().ended(stepName(e.step), e.words));

/** The one line of a run for the chat line: one step alone in its words ("Interiors: placing 5 of 13"); a run of more
 *  steps as the steps with their state ("To Walls. done Floor: S3 · Interiors: placing 5 of 13 · Structure
 *  waits"); a stopped or failed run says where and why. */
export function runLine(run: Run, ended: readonly RunEnd[], now: string | null, stopped: boolean): string {
  const last = ended[ended.length - 1];
  const t = tx();
  if (last && !last.ok) return t.stepStopped(stepName(last.step), last.words);
  const cur = run.steps[run.at] ?? null;
  if (stopped) {
    const made = ended.filter((e) => e.ok).map(endedWords);
    return [t.stoppedAt(stepName(cur ?? run.arrive)), ...made].join(" · ");
  }
  if (run.steps.length === 1 && cur) return t.stepNow(stepName(cur), now || t.starting);
  const parts = run.steps.map((s, i) => {
    const e = ended.find((x) => x.step === s);
    if (e) return endedWords(e);
    if (i === run.at) return t.stepNow(stepName(s), now || t.starting);
    return t.stepWaits(stepName(s));
  });
  return t.runTo(stepName(run.arrive), parts.join(" · "));
}

/** The count a pill shows ("9/24" on Interiors, the apartments on Apartments), or null. */
export function stepCount(id: Step, f: StepFacts): string | null {
  if (!f.hasSubdivision) return null;
  if (id === "apartments") return String(f.apartments);
  if (id === "interiors") return `${f.withDesign}/${f.apartments}`;
  return null;
}


// ── the answers of the routes (PLAN Tasks 4 and 5) ──

export type FillPhase = "none" | "collecting" | "choosing" | "placing" | "done" | "failed";
export type FillState = { run: string | null; state: FillPhase; done?: number | null; total?: number | null; message?: string | null; error?: string | null; /** the codes of `message` (its sentences) and of `error` (texts/server.ts) */ message_codes?: readonly Code[] | null; error_code?: Code };
/** The rule lines failed: the server's list with titles (`[{id, title, count}]`), or an older answer's counts by id. */
export type Failing = readonly { id: string; title?: string | null; count: number }[] | Readonly<Record<string, number>>;
/** What the stretched step did for one apartment (H346, `parametric.step`): ran, or why not ("the stretched list was not
 *  ready; filled from the archive only", "the source is archive only", ...), and whether the run's time limit stopped it. */
export type FillStretched = { ran?: boolean; why?: string | null; why_code?: Code; stopped?: string | null; complying?: number | null; deferred?: boolean };
export type FillApartment = { apartment: string; unit?: string; fitting?: number; complying?: number; /** false: filled with an interior that does not comply (the nearest one, or a generated layout) */ chosen_complies?: boolean; chosen?: string | null; reason?: string | null; reason_codes?: readonly Code[] | null; failing?: Failing | null; chosen_fit?: string | null; stretched?: FillStretched | null };
export type FillRun = { format?: string; run: string | null; at?: string; scope?: string; job?: string | null; engine?: string; seconds?: number; apartments?: FillApartment[]; filled?: number; empty?: number; /** 2026-12-20: the apartments the run filled with an interior that does not comply */ not_complying?: readonly string[] | null; warnings?: string[] | null; warnings_codes?: readonly Code[] | null; details?: string[] | null; failing?: Failing | null; structure?: string | null; structure_error?: string | null };

/** `skipped` (2026-12-15): no run, the structure model cannot take the outline (`skipped` names why: "outline too large"). */
export type StructurePhase = "none" | "running" | "done" | "failed" | "skipped";
export type StructureState = { run?: string | null; state: StructurePhase; stage?: string | null; done?: number | null; total?: number | null; message?: string | null; message_code?: Code; seconds?: number | null; error?: string | null; skipped?: string | null; skipped_code?: Code };
export type Measures = { max_util: number | null; p99_util?: number | null; mean_util?: number | null; overloaded_px?: number | null; max_disp?: number | null; wall_m?: number | null };
export type ResultWall = { a: [number, number]; b: [number, number]; kind: "outline" | "interior"; load_bearing: boolean; util: number | null };
export type ResultSlab = { x: number; y: number; util: number | null; excluded: boolean };
export type StructureResult = {
  format: string;
  stages_done?: string[];
  measures?: { outline?: Measures | null; filled?: Measures | null; relooped?: Measures | null; thinned?: Measures | null };
  storeys?: { storey: number; walls: ResultWall[]; slab: ResultSlab[] }[];
  thinning?: { tol?: number; pieces?: number; pieces_all?: number; removed_m: number; interior_m: number } | null;
  warnings?: string[];
  /** per unit what was chosen; `moved` the world move [x, y] in metres that put its interior onto the grid (H276) */
  units?: { unit: string; storey: number; apartment?: string | null; chosen?: string | null; moved?: [number, number] | null }[];
};
export type StructureRead = { run: string | null; current: boolean; result: StructureResult | null; inputs?: { designs?: Record<string, string>; at?: string } | null; stale_since?: string | null };

/** The steps' answers as the page holds them; `missing` when the server does not know the routes (an older server),
 *  `note` a plain sentence when a read failed otherwise. */
export type StepsData = { fillState: FillState; fill: FillRun; structureState: StructureState; structure: StructureRead; missing: boolean; note: string | null };

export const NOTHING: StepsData = {
  fillState: { run: null, state: "none" },
  fill: { run: null },
  structureState: { run: null, state: "none" },
  structure: { run: null, current: false, result: null },
  missing: false,
  note: null,
};

export type Caller = <T>(name: string, body?: unknown) => Promise<T>;
type Failure = { missing: boolean; words: string };
const statusOf = (e: unknown): number | null => (e && typeof e === "object" && typeof (e as { status?: unknown }).status === "number" ? (e as { status: number }).status : null);
/** A failed call in words: a route the server does not know (404, or the server's own sentence for it) is `missing`. */
export function failureOf(e: unknown): Failure {
  const msg = e instanceof Error ? e.message : String(e);
  // only a 404 is a route the server does not know; a refusal (400) is shown in its own words
  const missing = statusOf(e) === 404;
  return { missing, words: missing ? tx().missingRoutes : tx().serverDidNotAnswer(msg) };
}
/** The English source (texts/steps.ts), for the tests; the page reads `missingWords()`. */
export const MISSING_WORDS = textsIn(T, "en").missingRoutes;
export const missingWords = (): string => tx().missingRoutes;

/** Reads the four answers of a subdivision; every one that fails reads as "nothing yet" (never throws). */
export async function readSteps(call: Caller, folder: string, subdivision: string): Promise<StepsData> {
  const body = { folder, subdivision };
  const fails: Failure[] = [];
  const get = async <T>(name: string, none: T): Promise<T> => {
    try {
      const r = await call<T>(name, body);
      return r && typeof r === "object" ? r : none;
    } catch (e) {
      fails.push(failureOf(e));
      return none;
    }
  };
  const [fillState, fill, structureState, structure] = await Promise.all([
    get<FillState>("fill_state", NOTHING.fillState),
    get<FillRun>("fill_read", NOTHING.fill),
    get<StructureState>("structure_state", NOTHING.structureState),
    get<StructureRead>("structure_read", NOTHING.structure),
  ]);
  const missing = fails.some((f) => f.missing);
  const note = missing ? missingWords() : fails[0]?.words ?? null;
  return {
    fillState: { ...NOTHING.fillState, ...fillState },
    fill: { ...NOTHING.fill, ...fill },
    structureState: { ...NOTHING.structureState, ...structureState },
    structure: { ...NOTHING.structure, ...structure, current: !!structure?.current && !!structure?.result },
    missing,
    note,
  };
}

/** A fill or a structure run is working now (the page polls every 2 s while one is). */
export const fillRunning = (s: FillState): boolean => s.state === "collecting" || s.state === "choosing" || s.state === "placing";

/** How long the Run waits for the server's answer to a call that starts or takes something (a floor plan taken, a
 *  fill or a structure run started) before the step fails with words and Retry (v52: a Run on the served machine, 2026-12-10,
 *  stayed on "Apartments: starting" for over 10 minutes with no answer; Stop and Run again went through). A fill's
 *  start may wait for the archive's readiness, hence minutes, not seconds. */
export const CALL_LIMIT_MS = 4 * 60 * 1000;

/** `p`, or a failure in words when it has not settled after `ms`. */
export function withLimit<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((ok, no) => {
    const t = setTimeout(() => no(new Error(tx().limit(what, ms))), ms);
    p.then(
      (v) => { clearTimeout(t); ok(v); },
      (e) => { clearTimeout(t); no(e); },
    );
  });
}

/** The Run's wait for the fill `run` is over: its state ended and nothing waits for it, and its answer is read, or it
 *  failed (a failed fill writes no answer, so waiting for one kept the Run on "the engine chooses the interiors" with
 *  Stop offered and no error shown: browser test on the served machine, 2026-12-10). */
export const fillRunOver = (state: FillState, waiting: boolean, fill: { run: string | null } | null | undefined, run: string): boolean =>
  state.run === run && !fillRunning(state) && !waiting && (state.state === "failed" || fill?.run === run);
export const structureRunning = (s: StructureState): boolean => s.state === "running";
export const POLL_MS = 2000;

/** The progress of a run in words ("placing interiors 5 of 13"). */
export type Progress = { state: string; done?: number | null; total?: number | null; message?: string | null; stage?: string | null; message_code?: Code; message_codes?: readonly Code[] | null };

/** The progress of a run in words: the server's sentence as it comes (the worker writes plain words, "choosing
 *  interiors: 3 of 10 apartments"), else the stage or the state; the count added only when the sentence has none and
 *  there is more than one step. */
export function progressWords(s: Progress): string {
  const t = tx();
  const msg = (s.message || "").trim();
  // the sentence in the language shown (by its code), else the stage or the state by its name
  const what = msg ? said(msg, s.message_codes ?? s.message_code) : t.phase(s.stage || s.state);
  const count = s.total && s.total > 1 ? t.countOf(s.done ?? 0, s.total) : "";
  return count && !/\d+ of \d+/.test(msg || s.stage || s.state) ? t.withCount(what, count) : what;
}

/** What the page waits for after a start: the run the answer named, until a poll shows it ended (a fill on the graphics
 *  card can start and end between two polls), at most `PENDING_MS`. */
export type Pending = { fill: string | null; structure: string | null; since: number };
export const PENDING_MS = 60000;
export const NO_PENDING: Pending = { fill: null, structure: null, since: 0 };

/** The waits still open after a read: a run is no longer waited for once a read shows it and it is not running; the
 *  structure run a fill started (`fill_read.structure`) is waited for until a read shows it. */
export function pendingAfter(d: StepsData, w: Pending, now: number): Pending {
  if (now - w.since > PENDING_MS) return NO_PENDING;
  const fill = w.fill && !(d.fillState.run === w.fill && !fillRunning(d.fillState)) ? w.fill : null;
  let structure = w.structure && !(d.structureState.run === w.structure && !structureRunning(d.structureState)) ? w.structure : null;
  const started = d.fill.structure ?? null;
  if (!fill && started && d.structureState.run !== started && !structure) structure = started;
  return fill || structure ? { fill, structure, since: w.since || now } : NO_PENDING;
}

/** The page polls while a run works or while it waits for a run it started. */
export const shouldPoll = (d: StepsData, w: Pending): boolean => fillRunning(d.fillState) || structureRunning(d.structureState) || !!w.fill || !!w.structure;

/** A fill ended since the last read: the key of its run and state changed to done or failed (null: the first read of
 *  this subdivision, which reports nothing). Seen or not seen running, a new run that is done counts. */
export function fillEnded(prev: string | null, d: StepsData): { key: string; ended: boolean } {
  const key = `${d.fillState.run ?? ""}|${d.fillState.state}`;
  const over = d.fillState.state === "done" || d.fillState.state === "failed";
  return { key, ended: prev !== null && over && key !== prev };
}

/** "out of date since 14:32: the interiors changed" from `stale_since` (local time), else the words without a time. */
export function outOfDateWords(staleSince: string | null | undefined): string {
  const t = staleSince ? new Date(staleSince) : null;
  if (!t || Number.isNaN(t.getTime())) return tx().outOfDate;
  const hm = `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
  return tx().outOfDateSince(hm);
}

/** An apartment still empty after the newest fill: its id and, for "<n> interiors of this shape, none complies", the n. */
export type EmptyApt = { apartment: string; n: number | null; title: string };
/** The empty apartments grouped by reason, the largest group first; the "none complies" reasons are one group whatever
 *  their number of interiors. */
export type EmptyGroup = { reason: string; count: number; apartments: EmptyApt[] };
const NONE_COMPLIES = /^(\d+) interiors? of this shape, none complies$/;
const NO_INTERIOR_CHOSEN = textsIn(T, "en").noInteriorChosen;
/** The English source (texts/steps.ts), for the tests; a group's reason is in the language shown. */
export const NONE_COMPLIES_GROUP = textsIn(T, "en").noneCompliesGroup;
/** The group of an apartment the fill placed whose design is not in use now (H372: never "no interior chosen"). */
export const PLACED_NOT_IN_USE = textsIn(T, "en").placedNotInUse;

/** The rule lines failed most often, "R12 (7), R3 (2)" (none: null). */
/** A list of failed rule lines as `[label, count]`: the title when the server sends one, else the id. */
/** A rule line's title in the language shown: stc's name of the rule by its id where its table has one (texts/server.ts),
 *  else the title as the server sent it, else the id. */
function ruleTitle(id: string, title: string | null | undefined): string {
  const l = getLang();
  const name = l === "en" || !title ? undefined : serverTables(l)?.names.rule?.[id];
  return String(name || title || id);
}
export function failingEntries(failing: Failing | null | undefined): [string, number][] {
  if (!failing) return [];
  if (Array.isArray(failing)) return (failing as { id: string; title?: string | null; count: number }[]).filter((f) => f && typeof f.count === "number").map((f) => [ruleTitle(f.id, f.title), f.count]);
  return Object.entries(failing as Record<string, number>).filter(([, n]) => typeof n === "number");
}
export function topFailing(failing: Failing | null | undefined, k = 5): string | null {
  const top = failingEntries(failing).filter(([, n]) => n > 0).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, k);
  return top.length ? top.map(([id, n]) => `${id} (${n})`).join(", ") : null;
}

/** The result line of a fill for the chat line, true for the user (H278): a fill that found every apartment already
 *  designed says so ("all 21 apartments have an interior; nothing to fill"), never "0 filled"; otherwise how many it
 *  filled, how many it left empty and how many of the subdivision's `apartments` have an interior now (those outside
 *  its scope had one already). */
export function fillWords(fill: FillRun, apartments: number): string {
  const filled = fill.filled ?? fill.apartments?.filter((a) => a.chosen).length ?? 0;
  const empty = fill.empty ?? fill.apartments?.filter((a) => !a.chosen).length ?? 0;
  const t = tx();
  if (!filled && !empty) return apartments > 0 ? t.allHaveInterior(apartments) : t.noApartmentToFill;
  const bad = fill.not_complying?.length ?? fill.apartments?.filter((a) => a.chosen && a.chosen_complies === false).length ?? 0;
  return t.fillResult(filled, empty, apartments > 0 ? Math.max(0, apartments - empty) : null, apartments, bad);
}

/** The fill's summary: "9 of 24 apartments filled", every apartment still without a design in use grouped by the reason
 *  of the newest fill run (the apartments `inUse` lists have one now and are left out), the rule lines failed most often
 *  (the run's own count, else the sum over its apartments), and the run's warnings. */
/** The run's line about stretched layouts (H369, T027 open item): how many apartments it placed from a stretched layout,
 *  for how many the stretched list was not ready in time (those were filled from the archive only), and for how many the
 *  run's time limit for stretched layouts stopped the search. Null when the run says nothing of stretched layouts. */
const NONE: ReadonlySet<string> = new Set();
export function stretchedWords(fill: FillRun): string | null {
  const apts = fill.apartments ?? [];
  const placed = apts.filter((a) => a.chosen && a.chosen_fit === "stretched").length;
  const late = apts.filter((a) => !a.stretched?.ran && /not ready/.test(a.stretched?.why ?? "")).length;
  const limit = apts.filter((a) => a.stretched?.ran && a.stretched.stopped === "budget").length;
  return tx().stretched(placed, late, limit);
}

export function fillSummary(fill: FillRun, apartments: readonly string[], inUse: ReadonlySet<string>, notComplying: ReadonlySet<string> = NONE): { words: string; groups: EmptyGroup[]; failing: string | null; warnings: string[]; details: string[]; stretched: string | null } {
  const t = tx();
  const words = t.apartmentsFilled(apartments.filter((a) => inUse.has(a)).length, apartments.length, apartments.filter((a) => inUse.has(a) && notComplying.has(a)).length);
  const byApt = new Map((fill.apartments ?? []).map((a) => [a.apartment, a] as const));
  const groups = new Map<string, EmptyGroup>();
  const summed: Record<string, number> = {};
  for (const a of apartments) {
    if (inUse.has(a)) continue;
    const r = byApt.get(a);
    if (!r) continue;
    // H372: an apartment the fill placed is never "no interior chosen"; listed here, its design is not (or no longer) in use
    // the group is found by the server's English; its reason is said in the language shown (by the reason's codes)
    const en = (r.chosen ? PLACED_NOT_IN_USE : r.reason || NO_INTERIOR_CHOSEN).trim();
    const reason = r.chosen ? t.placedNotInUse : r.reason ? oneInterior(said(r.reason, r.reason_codes).trim()) : t.noInteriorChosen;
    const m = NONE_COMPLIES.exec(en);
    const key = m ? NONE_COMPLIES_GROUP : en;
    for (const [id, n] of failingEntries(r.failing)) summed[id] = (summed[id] ?? 0) + n;
    const own = topFailing(r.failing, 3);
    const g = groups.get(key) ?? { reason: m ? t.noneCompliesGroup : reason, count: 0, apartments: [] };
    g.count++;
    g.apartments.push({ apartment: a, n: m ? Number(m[1]) : null, title: own ? t.reasonWithFailing(reason, own) : reason });
    groups.set(key, g);
  }
  const failing = topFailing(failingEntries(fill.failing).length ? fill.failing : summed);
  const warnings = (fill.warnings ?? []).map((w, i) => (typeof w === "string" && w.trim() ? said(w, fill.warnings_codes?.[i]) : "")).filter(Boolean);
  const details = (fill.details ?? []).filter((w) => typeof w === "string" && w.trim());
  return { words, groups: [...groups.values()].sort((x, y) => y.count - x.count), failing, warnings, details, stretched: stretchedWords(fill) };
}

/** The structure run's numbers: the highest utilisation of a rated slab cell or a carrying wall, as the card says it (a
 *  result without its storeys: the engine's own peak, which also counts the cells at the supports), and the share of the
 *  interior wall length that does not carry. */
export function structureNumbers(r: StructureResult | null): { peak: number | null; p99: number | null; share: number | null; removed: number | null; interior: number | null } {
  const m = r?.measures;
  const last = m?.thinned ?? m?.relooped ?? m?.filled ?? m?.outline ?? null;
  const t = r?.thinning ?? null;
  const share = t && t.interior_m > 0 ? t.removed_m / t.interior_m : null;
  return { peak: structureLoad(r?.storeys)?.highest ?? last?.max_util ?? null, p99: last?.p99_util ?? null, share, removed: t?.removed_m ?? null, interior: t?.interior_m ?? null };
}

/** A share as a percentage with a narrow no-break space ("34\u202f%"). */
/** Where the most used place of a run lies, from the result alone: the slab cell or carrying wall side with the
 *  largest value, its floor (storey + 1, as the canvas counts floors) and what is next to it: a support (a cell left out
 *  of the count, the cell itself or one of its eight neighbours), the end of a wall (a carrying wall side ending at a
 *  corner of the cell, or the place is itself the last side of a wall), else in a wall or in the slab. */
export type PeakPlace = { floor: number; where: "next to a support" | "at the end of a wall" | "in a wall" | "in the slab"; value: number };
export function peakPlace(r: StructureResult | null): PeakPlace | null {
  let best: { storey: number; value: number; cell?: ResultSlab; wall?: ResultWall } | null = null;
  for (const st of r?.storeys ?? []) {
    for (const c of st.slab) if (!c.excluded && typeof c.util === "number" && (!best || c.util > best.value)) best = { storey: st.storey, value: c.util, cell: c };
    for (const w of st.walls) if (w.load_bearing && typeof w.util === "number" && (!best || w.util > best.value)) best = { storey: st.storey, value: w.util, wall: w };
  }
  if (!best) return null;
  const st = r!.storeys!.find((x) => x.storey === best!.storey)!;
  const key = (p: readonly number[]) => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`;
  const degree = new Map<string, number>();
  for (const w of st.walls) if (w.load_bearing) for (const p of [w.a, w.b]) degree.set(key(p), (degree.get(key(p)) ?? 0) + 1);
  const end = (p: readonly number[]) => degree.get(key(p)) === 1;
  let where: PeakPlace["where"];
  if (best.cell) {
    const c = best.cell;
    const near = (x: number, y: number) => Math.abs(x - c.x) < CELL + 1e-6 && Math.abs(y - c.y) < CELL + 1e-6;
    const corners = [[c.x, c.y], [c.x + CELL, c.y], [c.x, c.y + CELL], [c.x + CELL, c.y + CELL]];
    where = st.slab.some((o) => o.excluded && near(o.x, o.y)) ? "next to a support" : corners.some(end) ? "at the end of a wall" : "in the slab";      // not-text: the place's id; `peakWords` says it
  } else where = end(best.wall!.a) || end(best.wall!.b) ? "at the end of a wall" : "in a wall";      // not-text: the place's id
  return { floor: best.storey + 1, where, value: best.value };
}
const CELL = 0.625;

export const pct = (x: number): string => `${Math.round(x * 100)}\u202f%`;
/** The English sources (texts/steps.ts), for the tests; the page reads `notAProof()` and `outOfDateWords`. */
export const NOT_A_PROOF = textsIn(T, "en").notAProof;
export const OUT_OF_DATE = textsIn(T, "en").outOfDate;
export const notAProof = (): string => tx().notAProof;
/** Where the most used place lies, in the language shown. */
export const peakWords = (p: PeakPlace): string => tx().peakAt(p.where, p.floor);

/** The headline of a step's run, the summary of the Performance panel's folded section "The run": for Walls the
 *  floors' average load and what is above the limit, for Apartments how many apartments are filled; null without a run to speak of. */
export function runHeadline(step: Step, d: StepsData, apartments: readonly string[], inUse: ReadonlySet<string>, notComplying: ReadonlySet<string> = NONE): string | null {
  if (step === "structure") {
    const load = structureLoad(d.structure.result?.storeys);
    return load === null ? tx().noRunYet : tx().averageShort(pct(load.floors), textsIn(PERF).overShort(overOf(load)));
  }
  if (step === "interiors") return apartments.length ? tx().filledShort(apartments.filter((a) => inUse.has(a)).length, apartments.length, apartments.filter((a) => inUse.has(a) && notComplying.has(a)).length) : null;
  return null;
}
