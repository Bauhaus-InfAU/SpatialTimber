// The one place that knows the order of the steps a press makes (IN76, H272, choice 1a): a press on the next step makes
// it, a press on a later step makes every step up to it hands-free and arrives there, a press on the running step stops
// the run. Each step is driven where it is driven today: the generator's worker by the page (ui/useBuilding.ts), the
// fill and the structure run by the server (ui/StepPanel.tsx `useSteps`; a fill no longer starts a structure run by
// itself (review R21, H284): the structure step starts its own, or waits for one that runs already). A run reads the page's state through
// `now()` (kept current every render), so the waits see what the polls bring. A step that fails stops the run there with
// its reason in words; a stop cancels the generator, and leaves a fill or a structure run on the server to its end (the
// server cannot stop them).
import { useCallback, useRef, useState } from "react";
import type { Pending } from "../studio/steps";
import { CALL_LIMIT_MS, endedWords, fillRunOver, fillWords, withLimit, pct, progressWords, runLine, stepName, structureNumbers, structureRunning } from "../studio/steps";
import type { FillRun, FillState, Run, RunEnd, Step, StructureRead, StructureState } from "../studio/steps";
import type { GenEnd } from "./useBuilding";
import type { Started } from "./StepPanel";
import { scopeForRun } from "../studio/placeScope";
import type { PlaceScope } from "../studio/placeScope";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { STEPS as T } from "../texts/steps";
import { said } from "../texts/server";

const tx = () => textsIn(T);

/** What a run reads of the page, as it is now. */
export type RunNow = {
  blockers: readonly string[];
  genEnd: GenEnd;
  /** the server still ranks the options of the last generation (H274) */
  ranking: boolean;
  /** the progress of the generator in words, or null */
  genWords: string | null;
  /** the key of the subdivision the steps' answers are of (`folder|sid`, "" for none) and of the one open */
  stepsKey: string;
  openKey: string;
  apartments: number;
  withDesign: number;
  fillState: FillState;
  fill: FillRun;
  structureState: StructureState;
  structure: StructureRead;
  waiting: Pending;
  /** the words of the step the plan shows of a run played while it runs (H280, studio/live.ts), or null */
  liveWords?: string | null;
  /** whose run those words are (H372: a fill's last words never stand for Walls) */
  liveSource?: "fill" | "structure" | null;
  /** a floor plan is in use (a subdivision is current); without one a Generate on its own takes the top-ranked option */
  hasFloor?: boolean;
  /** what a run of Apartments places: the Apartments card's "Place" (H352: the one control of this choice) */
  place?: PlaceScope;
  /** H372: the designs read asked for at the fill's end is in (false while it is on its way) */
  designsRead?: boolean;
  /** 2026-12-15: a step skipped with its reason (building/outlineCheck.ts): Floor on an outline that is not a rectangle
   *  (ONLY_RECT_OR_L), the structure (Walls) on an outline too large for the structure model (STRUCTURE_SKIPPED) */
  skip?: { floor?: string | null; walls?: string | null };
};

/** H372: how long the Apartments step of a run waits, after its fill ended, for the designs it put in use to be read
 *  (the designs route draws every design and proposal; measured 8 to 16 s on the architect's 12 apartments). */
export const DESIGNS_WAIT_MS = 120000;

export type RunDeps = {
  now: () => RunNow;
  show: (s: Step) => void;
  generate: () => void;
  cancelGenerate: () => void;
  /** takes the first option of the last generation as the subdivision in use: its words, or why not */
  chooseFirst: () => Promise<{ ok: boolean; words: string; /** the subdivision taken, when one was */ id?: string | null }>;
  fill: (scope: "empty" | "unlocked") => Promise<Started>;
  find: () => Promise<Started>;
};

/** A run of the one Run button (H341, IN106): Floor always takes the floor plan with the most points, Apartments places
 *  with the scope of the card's "Place", Walls always runs (a changed tolerance leaves the interiors as they were). */
/** A press of the pipeline's Run button: the fill's scope, and `floorKept` when Floor is out of date only by its shares
 *  and the page keeps the floor plans of the building in use (Floor then takes the first of them without generating). */
export type RunOpts = { pipeline: true; scope: "empty" | "unlocked"; floorKept?: boolean };

/** How the last run ended: done, failed at a step (its words), or stopped by you at a step. */
export type RunOutcome = { kind: "done" | "failed" | "stopped"; step: Step | null; words: string; at: number; ms?: number } | null;

export type RunCtl = {
  run: Run | null;
  ended: RunEnd[];
  /** the run's one line, kept after it ended until the next one starts */
  line: string | null;
  /** how the last run ended (null before the first and while one runs) */
  outcome: RunOutcome;
  start: (steps: Step[], arrive: Step, again: boolean, opts?: RunOpts) => void;
  stop: () => void;
  /** forget how the last run ended (another project opened: its failure is not this project's); nothing while one runs */
  clear: () => void;
};

const POLL = 300;
const LONG = 45 * 60 * 1000;
class Stopped extends Error {}

/** The words of a step running now, from the page's state. */
export function nowWords(step: Step, n: RunNow): string | null {
  if (step === "apartments") return n.genWords;
  const own = !n.liveSource || n.liveSource === (step === "interiors" ? "fill" : "structure");
  if ((step === "interiors" || step === "structure") && n.liveWords && own) return n.liveWords;
  const s = step === "interiors" ? n.fillState : step === "structure" ? n.structureState : null;
  if (!s || s.state === "none") return null;
  return progressWords(s);
}

export function useRun(deps: RunDeps): RunCtl {
  const d = useRef(deps);
  d.current = deps;
  const [run, setRun] = useState<Run | null>(null);
  const [ended, setEnded] = useState<RunEnd[]>([]);
  const [line, setLine] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<RunOutcome>(null);
  const stopRef = useRef(false);
  // the floor plan Floor took in this run: Apartments and Walls wait until the page has it open. Without it they read
  // the floor plan open before (its answers were in, so nothing waited) and filled that one (2026-12-15)
  const taken = useRef<string | null>(null);
  const openIsTaken = (x: RunNow): boolean => !!x.openKey && x.stepsKey === x.openKey && (!taken.current || x.openKey.endsWith(`|${taken.current}`));
  const going = useRef(false);

  const until = async (ok: (n: RunNow) => boolean, ms = LONG): Promise<RunNow> => {
    const t0 = Date.now();
    for (;;) {
      if (stopRef.current) throw new Stopped();
      const n = d.current.now();
      if (ok(n)) return n;
      if (Date.now() - t0 > ms) throw new Error(tx().noAnswerInTime);
      await new Promise((r) => setTimeout(r, POLL));
    }
  };

  // H352: a call to the server (the fill's or the structure run's start, taking the first floor plan) may take a while
  // (the start of a fill waits for the archive's readiness); Stop does not wait for its answer: the run ends at once and
  // the server's step goes on by itself, as after a Stop while it works
  const stoppable = <T,>(p: Promise<T>): Promise<T> =>
    new Promise<T>((ok, no) => {
      let done = false;
      const t = setInterval(() => {
        if (!done && stopRef.current) {
          done = true;
          clearInterval(t);
          no(new Stopped());
        }
      }, POLL);
      p.then(
        (v) => {
          if (done) return;
          done = true;
          clearInterval(t);
          ok(v);
        },
        (e) => {
          if (done) return;
          done = true;
          clearInterval(t);
          no(e);
        },
      );
    });

  const make = async (s: Step, again: boolean, choose: boolean, opts?: RunOpts): Promise<RunEnd> => {
    const D = d.current;
    if (s === "apartments") {
      const n0 = D.now();
      if (n0.blockers.length) return { step: s, ok: false, words: n0.blockers.join(" ") };
      // 2026-12-15: the apartment mix engine takes only a rectangle: no Generate (never an empty or wrong plan), and
      // nothing after it has a floor plan to work on
      if (n0.skip?.floor) return { step: s, ok: true, skipped: true, halt: true, words: n0.skip.floor };
      if (opts?.floorKept) {
        // H341: only the shares changed: the kept floor plans are already in their order, Floor takes the first
        await until((x) => !x.ranking, 10 * 60 * 1000);
        const c = await stoppable(withLimit(D.chooseFirst(), CALL_LIMIT_MS, tx().askChoice));
        if (c.ok && c.id) taken.current = c.id;
        return { step: s, ok: c.ok, words: c.words };
      }
      const seq = n0.genEnd.seq;
      D.generate();
      const n = await until((x) => x.genEnd.seq > seq);
      if (!n.genEnd.ok) return { step: s, ok: false, words: n.genEnd.words };
      // a project with no floor plan yet takes the top-ranked one, else the canvas (held in building mode) shows nothing
      if (!choose && n0.hasFloor !== false) return { step: s, ok: true, words: tx().chooseInList(n.genEnd.words) };
      // the first of the rank when the server ranks them (H274), her first when it cannot
      await until((x) => !x.ranking, 10 * 60 * 1000);
      const c = await stoppable(withLimit(D.chooseFirst(), CALL_LIMIT_MS, tx().askChoice));
      if (c.ok && c.id) taken.current = c.id;
      return { step: s, ok: c.ok, words: c.ok ? tx().madeAnd(n.genEnd.words, c.words) : c.words };
    }
    if (s === "interiors") {
      // the answers of the subdivision now open (after a choice the page opens the new one first)
      const n0 = await until(openIsTaken, 60000);
      // H341: the Run button passes the card's choice (opts.scope); any other start reads the same card (H352: one
      // control, `n0.place`): "only the missing" or "the missing and every unlocked one"; locked ones stay in both
      const scope = opts ? opts.scope : scopeForRun(n0.place ?? "empty", again, n0.apartments, n0.withDesign);
      const st = await stoppable(withLimit(D.fill(scope), CALL_LIMIT_MS, tx().askFill));
      if (!st.run) return { step: s, ok: false, words: st.note || tx().fillDidNotStart };
      const n = await until((x) => fillRunOver(x.fillState, !!x.waiting.fill, x.fill, st.run!));
      if (n.fillState.state === "failed") return { step: s, ok: false, words: (n.fillState.error ? said(n.fillState.error, n.fillState.error_code) : n.fillState.message ? said(n.fillState.message, n.fillState.message_codes) : "") || tx().fillNoReason };
      // H372: the step ends once the designs the fill put in use are read: Walls never starts over the designs from
      // before the fill (the architect's "0 of 12 placed" and an empty plan while Walls started)
      const m = await until((x) => x.designsRead !== false, DESIGNS_WAIT_MS).catch((e) => {
        if (e instanceof Stopped) throw e;
        return D.now();
      });
      return { step: s, ok: true, words: fillWords(m.fill, m.apartments) };
    }
    if (s === "structure") {
      const n0 = await until(openIsTaken, 60000);
      // 2026-12-15: the structure model cannot take the outline: Walls is skipped with the reason, not failed
      const ss0 = n0.structureState;
      const skip = n0.skip?.walls || (ss0.state === "skipped" ? (ss0.skipped ? said(ss0.skipped, ss0.skipped_code) : said(ss0.message, ss0.message_code)) || null : null);
      if (skip) return { step: s, ok: true, skipped: true, words: skip };
      let runId: string | null = null;
      if (structureRunning(n0.structureState) || n0.waiting.structure) runId = n0.structureState.run && structureRunning(n0.structureState) ? n0.structureState.run : n0.waiting.structure;
      else if (!again && !opts && n0.structure.current) return { step: s, ok: true, words: structureWords(n0.structure) };
      if (!runId) {
        const st = await stoppable(withLimit(D.find(), CALL_LIMIT_MS, tx().askStructure));
        if (!st.run && st.skipped) return { step: s, ok: true, skipped: true, words: st.skipped };
        if (!st.run) return { step: s, ok: false, words: st.note || tx().structureDidNotStart };
        runId = st.run;
      }
      const id = runId;
      const n = await until((x) => x.structureState.run === id && !structureRunning(x.structureState) && !x.waiting.structure);
      if (n.structureState.state === "failed") return { step: s, ok: false, words: n.structureState.error || (n.structureState.message ? said(n.structureState.message, n.structureState.message_code) : "") || tx().structureNoReason };
      const r = await until((x) => x.structure.run === id, 20000).catch(() => n);
      return { step: s, ok: true, words: structureWords(r.structure) };
    }
    return { step: s, ok: true, words: "" };
  };

  const start = useCallback((steps: Step[], arrive: Step, again: boolean, opts?: RunOpts) => {
    if (going.current || !steps.length) return;
    going.current = true;
    stopRef.current = false;
    taken.current = null;
    const done: RunEnd[] = [];
    setEnded([]);
    setOutcome(null);
    const r0: Run = { steps, arrive, at: 0 };
    const t0 = Date.now();
    setRun(r0);
    setLine(runLine(r0, [], null, false));
    const many = !!opts || steps.length > 1 || arrive !== steps[0];
    void (async () => {
      let stopped = false;
      let at = 0;
      try {
        for (at = 0; at < steps.length; at++) {
          const s = steps[at];
          setRun({ steps, arrive, at });
          d.current.show(s);
          // H316 (IN83): "again" is the first step's (a made step its group's button runs again: a fill of the unlocked
          // apartments, the structure run anew); the steps after it follow what it made
          const e = await make(s, at === 0 ? again : false, many, opts);
          done.push(e);
          setEnded([...done]);
          if (!e.ok || e.halt) break;
        }
      } catch (e) {
        if (e instanceof Stopped) stopped = true;
        else done.push({ step: steps[Math.min(at, steps.length - 1)], ok: false, words: e instanceof Error ? e.message : String(e) });
      }
      const r: Run = { steps, arrive, at: Math.min(at, steps.length - 1) };
      const failed = done.some((x) => !x.ok);
      const cur = steps[Math.min(at, steps.length - 1)];
      if (stopped) {
        const left = cur !== "apartments" ? tx().goesOnServer(cur === "interiors") : "";
        setLine(`${runLine(r, done, null, true)}${left}`);
        setOutcome({ kind: "stopped", step: cur, words: cur === "apartments" ? tx().madeStays : tx().endsOnServer(cur === "interiors"), at: Date.now() });
      } else if (failed) {
        setLine(runLine(r, done, null, false));
        const bad = done.find((x) => !x.ok)!;
        setOutcome({ kind: "failed", step: bad.step, words: bad.words, at: Date.now() });
      } else {
        // a step that halts the run (2026-12-15: Floor skipped) is where it arrives
        const halted = done.find((x) => x.halt)?.step ?? null;
        const end = halted ?? arrive;
        setOutcome({ kind: "done", step: end, words: done.map((x) => (x.skipped ? tx().skipped(stepName(x.step), x.words) : x.words)).filter(Boolean).join(" · "), at: Date.now(), ms: Date.now() - t0 });
        d.current.show(end);
        setLine(many && !halted ? tx().arrivedAt(stepName(arrive), done.map(endedWords).join(" · ")) : done.length ? done.map(endedWords).join(" · ") : tx().ended(stepName(steps[0]), ""));
      }
      setEnded([...done]);
      setRun(null);
      going.current = false;
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stop = useCallback(() => {
    if (!going.current) return;
    stopRef.current = true;
    d.current.cancelGenerate();
  }, []);

  const clear = useCallback(() => {
    if (going.current) return;
    setOutcome(null);
    setEnded([]);
    setLine(null);
  }, []);

  return { run, ended, line, outcome, start, stop, clear };
}

/** "highest 91 %, 31 % of the interior walls need not carry" from a structure read. */
export function structureWords(r: StructureRead): string {
  const n = structureNumbers(r.result);
  return tx().structureResult(n.peak !== null ? pct(n.peak) : null, n.share !== null ? pct(n.share) : null);
}
