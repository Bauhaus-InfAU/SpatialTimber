/** @jsxRuntime automatic */
// Steps 3 and 4 (T022, docs/integration/PLAN_steps-3-4.md; studio/steps.ts): the routes' answers of the open subdivision
// (`useSteps`), the starts the step bar asks for (`fill`, `runStructure`, each answering the run it started or why not),
// and the step's numbers in the list on the right (`StepNumbers`, IN76, H272: the starts are the step bar's pills, so
// the numbers carry no button).
// Interiors: "9 of 24 apartments filled" and every apartment still empty with its reason from the newest run
// (`fill_read`); a click on one selects it on the canvas; the progress of a run (`fill_state`, every 2 s while it works).
// Structure: the numbers of the run (`structure_read`): the floors' average load with what is above the limit
// (studio/structureFigures.ts), the highest utilisation and the share of the interior wall
// length that does not carry, always with "comparison between designs, not a structural proof", "out of date: the
// interiors changed since this run" when the designs in use changed since, and the canvas's two switches, "walls that
// do not carry" and "utilisation" (parts/structureLayer.ts).
// A server without these routes (an older one), or a project without a run: a plain sentence, no error.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { call } from "../api";
import { NOTHING, NO_PENDING, fillEnded, missingWords, notAProof, outOfDateWords, peakPlace, peakWords, pendingAfter, shouldPoll, POLL_MS, fillRunning, fillSummary, pct, progressWords, readSteps, structureNumbers, structureRunning, failureOf } from "../studio/steps";
import type { Caller, Pending, StepsData } from "../studio/steps";
import { overWords, structureLoad } from "../studio/structureFigures";
import { answerOrder } from "../studio/answerOrder";
import { PLACED_READING, busyWords } from "../studio/pipeline";
import { OVER, RAMP, onStructure, setStructure, structureNow } from "../parts/structureLayer";
import { ValueRow } from "@spatialtimber/ui";
import { textsIn, useTexts } from "@spatialtimber/ui/lang";
import { STEPS as T } from "../texts/steps";
import { saidError, useSaid } from "../texts/server";

// ── the data: read, polled while a run works, the runs started ──

/** `skipped` (2026-12-15): the server started no run and says why it skipped it ("outline too large"). */
export type Started = { run: string | null; note: string | null; skipped?: string | null };

export type StepsCtl = {
  data: StepsData;
  /** "fill" or "structure" while its start is being asked */
  busy: "fill" | "structure" | null;
  /** a refusal or failure of the last start, in words */
  note: string | null;
  /** the runs the page started and waits for (a short run can end between two polls) */
  waiting: Pending;
  /** the subdivision `data` was read for (`folder|sid`; "" until the first read) */
  key: string;
  /** starts a fill or a structure run: the run started, or why none was (the server's words) */
  fill: (scope: "empty" | "unlocked", extra?: Record<string, unknown>) => Promise<Started>;
  /** `extra` (H341): the pipeline's settings, `by_run` and the Walls tolerance sent with the start */
  runStructure: (extra?: Record<string, unknown>) => Promise<Started>;
  reload: () => Promise<void>;
};

/** The steps' answers of the open subdivision: read when it opens and when the designs in use change (`designsStamp`),
 *  every 2 s while a fill or a structure run works; `onFilled` is told when a fill ends (the designs are read again).
 *  The structure run is handed to the canvas (parts/structureLayer.ts). */
export function useSteps(folder: string | null, sid: string | null, designsStamp: string, onFilled: () => void, caller: Caller = call): StepsCtl {
  const [data, setData] = useState<StepsData>(NOTHING);
  const [busy, setBusy] = useState<"fill" | "structure" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [readKey, setReadKey] = useState("");
  const key = folder && sid ? `${folder}|${sid}` : "";
  const keyRef = useRef(key);
  keyRef.current = key;
  const filledRef = useRef(onFilled);
  filledRef.current = onFilled;
  // the key of the fill's run and state at the last read (null: none read yet for this subdivision)
  const lastFill = useRef<string | null>(null);
  // the runs the page started and waits for (a short run can end between two polls)
  const [waiting, setWaiting] = useState<Pending>(NO_PENDING);

  // H372: the answers in the order the questions were sent (a poll every 2 s while a run works; an older answer that
  // comes late never replaces a newer one, studio/answerOrder.ts)
  const order = useRef(answerOrder());
  const reload = useCallback(async () => {
    if (!folder || !sid) return;
    const k = `${folder}|${sid}`;
    const n = order.current.send();
    const d = await readSteps(caller, folder, sid);
    if (keyRef.current !== k || !order.current.take(n)) return;
    setData(d);
    setReadKey(k);
    const f = fillEnded(lastFill.current, d);
    lastFill.current = f.key;
    if (f.ended) filledRef.current();
    setWaiting((w) => pendingAfter(d, w, Date.now()));
  }, [folder, sid, caller]);

  // another subdivision: nothing until read
  useEffect(() => {
    order.current.reset();
    setData(NOTHING);
    setReadKey("");
    setNote(null);
    lastFill.current = null;
    setWaiting(NO_PENDING);
    void reload();
  }, [reload]);
  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [designsStamp]);

  // polled while a run works or the page waits for one it started; each read drives the view and tells when a fill ended
  const polling = shouldPoll(data, waiting);
  useEffect(() => {
    if (!polling) return;
    const t = setInterval(() => void reload(), POLL_MS);
    return () => clearInterval(t);
  }, [polling, reload]);

  // the canvas draws the run (only when it is current: parts/structureLayer.ts `drawable`)
  useEffect(() => {
    setStructure({ subdivision: sid, read: data.structure });
  }, [sid, data.structure]);

  const start = async (what: "fill" | "structure", name: string, extra: Record<string, unknown>): Promise<Started> => {
    if (!folder || !sid) return { run: null, note: textsIn(T).noSubdivisionOpen };
    setBusy(what);
    setNote(null);
    let out: Started = { run: null, note: null };
    try {
      const r = await caller<{ run?: string; skipped?: string }>(name, { folder, subdivision: sid, ...extra });
      const run = r && typeof r.run === "string" ? r.run : null;
      const skipped = !run && r && typeof r.skipped === "string" ? r.skipped : null;
      if (run) setWaiting({ ...NO_PENDING, [what]: run, since: Date.now() });
      out = { run, note: run || skipped ? null : textsIn(T).noRunStarted, skipped };
    } catch (e) {
      const words = failureOf(e).missing ? data.note ?? missingWords() : saidError(e);
      setNote(words);
      out = { run: null, note: words };
    } finally {
      setBusy(null);
    }
    await reload();
    return out;
  };
  return {
    data,
    busy,
    note,
    waiting,
    key: readKey,
    fill: (scope, extra = {}) => start("fill", "fill_start", { ...extra, scope }),
    runStructure: (extra = {}) => start("structure", "structure_run", extra),
    reload,
  };
}

/** The canvas's switches (kept with the structure run, parts/structureLayer.ts). */
export function useStructureSwitches(): { light: boolean; util: boolean; set: (k: "light" | "util", on: boolean) => void } {
  const s = useSyncExternalStore(onStructure, structureNow, structureNow);
  return { light: s.light, util: s.util, set: (k, on) => setStructure({ [k]: on }) };
}

/** What the page (ui/App.tsx) holds of steps 3 and 4: the routes' answers and the canvas's switches. */
export function useStepSwitchesAndData(folder: string | null, sid: string | null, designsStamp: string, onFilled: () => void) {
  const ctl = useSteps(folder, sid, designsStamp, onFilled);
  const switches = useStructureSwitches();
  return { ctl, switches };
}

// ── the step's numbers in the list on the right ──

export type StepNumbersProps = {
  step: "interiors" | "structure";
  ctl: Pick<StepsCtl, "data" | "busy" | "note">;
  /** the apartments of the subdivision, in order, and those with a design in use */
  apartments: readonly string[];
  inUse: ReadonlySet<string>;
  /** 2026-12-20: those of them whose interior in use does not comply (studio/failMarks.ts `notComplying`) */
  notComplying?: ReadonlySet<string>;
  /** H372: the designs a fill just put in use are being read (the ones held are from before it): no count, no groups */
  reading?: boolean;
  switches: { light: boolean; util: boolean };
  onSwitch: (k: "light" | "util", on: boolean) => void;
  onSelectApartment: (apartment: string) => void;
};

export function StepNumbers(p: StepNumbersProps) {
  const t = useTexts(T);
  return <section className="sn-steppanel" aria-label={p.step === "interiors" ? t.interiorsAria : t.structureAria}>{p.step === "interiors" ? <Interiors {...p} /> : <Structure {...p} />}</section>;
}

function Interiors({ ctl, apartments, inUse, notComplying, reading, onSelectApartment }: StepNumbersProps) {
  const t = useTexts(T);
  const say = useSaid();
  const { data, note } = ctl;
  const fs = data.fillState;
  const running = fillRunning(fs) || !!reading;
  const sum = fillSummary(data.fill, apartments, inUse, notComplying);
  return (
    <>
      <div className="sn-sp-state">
        {running ? (
          <p className="sn-sp-progress" role="status" title={fs.message ? say(fs.message, fs.message_codes) : undefined}>
            <span className="sn-sp-dot" />
            {fillRunning(fs) ? progressWords(fs) : busyWords(PLACED_READING)}
          </p>
        ) : (
          <p className="sn-sp-sum">{sum.words}</p>
        )}
        {!running && sum.stretched && <p className="sn-sp-quiet sn-sp-stretched">{sum.stretched}</p>}
        {fs.state === "failed" && <p className="sn-sp-note">{t.lastFillStopped(fs.error ? say(fs.error, fs.error_code) : fs.message ? say(fs.message, fs.message_codes) : t.noReason)}</p>}
        {!running && data.fill.structure_error && <p className="sn-sp-note">{t.structureAfterFill(data.fill.structure_error)}</p>}
        {note && <p className="sn-sp-note">{note}</p>}
        {!note && data.note && <p className="sn-sp-note">{data.note}</p>}
        {!note && !data.note && !running && data.fill.run === null && fs.state === "none" && <p className="sn-sp-quiet">{t.noFillYet}</p>}
      </div>
      {!running && (sum.groups.length > 0 || sum.failing || sum.warnings.length > 0) && (
        <div className="sn-sp-empty" aria-label={t.withoutInterior}>
          {sum.failing && (
            <p className="sn-sp-failing">
              {t.failedMostOften}<b>{sum.failing}</b>
            </p>
          )}
          {sum.warnings.map((w, i) => (
            <p key={i} className="sn-sp-warning">
              {w}
            </p>
          ))}
          {sum.details.length > 0 && (
            <details className="sn-sp-details">
              <summary>{t.details}</summary>
              {sum.details.map((w, i) => (
                <p key={i}>{w}</p>
              ))}
            </details>
          )}
          {sum.groups.map((g) => (
            <div key={g.reason} className="sn-sp-group">
              <span className="sn-sp-reason">
                {g.reason} <b>{g.count}</b>
              </span>
              <span className="sn-sp-apts">
                {g.apartments.map((e) => (
                  <button key={e.apartment} type="button" onClick={() => onSelectApartment(e.apartment)} title={e.title}>
                    {e.apartment}
                    {e.n !== null && <i>{t.checkedCount(e.n)}</i>}
                  </button>
                ))}
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function Structure({ ctl, switches, onSwitch }: StepNumbersProps) {
  const t = useTexts(T);
  const say = useSaid();
  const { data, note } = ctl;
  const ss = data.structureState;
  const running = structureRunning(ss);
  const read = data.structure;
  const nums = structureNumbers(read.result);
  const load = structureLoad(read.result?.storeys);
  const place = peakPlace(read.result);
  // while this step is open a click on an interior wall shows its note on the canvas (parts/structureLayer.ts)
  useEffect(() => {
    setStructure({ active: true });
    return () => setStructure({ active: false, note: null });
  }, []);
  const has = !!read.result;
  return (
    <>
      <div className="sn-sp-state">
        {running && (
          <p className="sn-sp-progress" role="status" title={ss.message ? say(ss.message, ss.message_code) : undefined}>
            <span className="sn-sp-dot" />
            {progressWords(ss)}
          </p>
        )}
        {!running && has && (
          <p className="sn-sp-nums">
            {load && (
              <span>
                {t.averageLoad(overWords(load))[0]}<b>{pct(load.floors)}</b>{t.averageLoad(overWords(load))[1]}
              </span>
            )}
            {nums.peak !== null && (
              <span>
                {t.highest}<b>{pct(nums.peak)}</b>
                {place && peakWords(place)}
              </span>
            )}
            {nums.share !== null && (
              <span>
                <b>{pct(nums.share)}</b>{t.notCarrying(nums.removed!, nums.interior!)}
              </span>
            )}
          </p>
        )}
        {has && <p className="sn-sp-proof">{notAProof()}</p>}
        {has && !read.current && <p className="sn-sp-stale">{outOfDateWords(read.stale_since)}</p>}
        {ss.state === "failed" && !running && <p className="sn-sp-note">{t.lastRunStopped(ss.error || (ss.message ? say(ss.message, ss.message_code) : t.noReason))}</p>}
        {ss.state === "skipped" && !has && <p className="sn-sp-note sn-sp-skipped">{t.skippedModel(ss.skipped ? say(ss.skipped, ss.skipped_code) : say(ss.message, ss.message_code))}</p>}
        {note && <p className="sn-sp-note">{note}</p>}
        {!note && data.note && <p className="sn-sp-note">{data.note}</p>}
        {!note && !data.note && !running && !has && ss.state !== "failed" && ss.state !== "skipped" && <p className="sn-sp-quiet">{t.noStructureYet}</p>}
      </div>
      {/* the two layers of the plan, each a value row with its switch (the panels' proposal C) */}
      <div className="st-rows sn-sp-switches">
        <ValueRow label={<><span className="sn-sp-swatch hollow" /> {t.wallsNotCarrying}</>}>
          <label className={`st-toggle${has && read.current ? "" : " off"}`}>
            <input type="checkbox" checked={switches.light} aria-label={t.wallsNotCarrying} onChange={(e) => onSwitch("light", e.target.checked)} />
            <span className="track" />
          </label>
        </ValueRow>
        <ValueRow label={<><span className="sn-sp-ramp" style={{ background: `linear-gradient(90deg, ${RAMP.map(([v, c]) => `${c} ${Math.round((v / 1.05) * 100)}%`).join(", ")}, ${RAMP[RAMP.length - 1][1]} 95%, ${OVER} 95%)` }} /> {t.utilisation}</>}>
          <label className={`st-toggle${has && read.current ? "" : " off"}`}>
            <input type="checkbox" checked={switches.util} aria-label={t.utilisation} onChange={(e) => onSwitch("util", e.target.checked)} />
            <span className="track" />
          </label>
        </ValueRow>
      </div>
    </>
  );
}
