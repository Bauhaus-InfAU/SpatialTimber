/** @jsxRuntime automatic */
// The settings card of each step (T028, H341; proposal H337 v3, section 04; IN105, IN106: simple and lightweight, a real
// mixing control, little text). The same pattern for all three: the mixer, one line per criterion, the lock line, and
// "How it is measured" folded. A change marks the step out of date; it never runs it (Floor's re-sorts the kept floor
// plans at once, nothing is generated). H364 (IN132; the architect on v48): Floor and Apartments choose their criteria
// (ui/CriteriaMix.tsx: a × per row, "+ Add criterion" with a search, at most five); no presets in any card.
// Floor: each criterion's influence in points on the first floor plan, and the line "decided by". Apartments: the mixer
// on steps of 5 (the weighted search, H351, H363, reads it), "Interiors from" as a choice of several sources (at least
// one), "Also redo apartments that are not locked" with one line on what a run will do now, the archive's readiness and
// the candidate estimate of the floor plan in use; G3: with "Layout generator" ticked, its two numbers ("Most tries per
// apartment", "Layouts to collect"). Walls: the tolerance, 0 to 20 %.
import type { ReactNode } from "react";
import { LayerStepper } from "@spatialtimber/ui";
import { APT_MIX_STEP, COLLECT_MAX, SOURCES, SOURCE_WORDS, TOLERANCE_MAX, TRIES_MAX } from "../studio/pipeline";
import type { FloorPoints, Place, PipelineSettings, Source, StepId } from "../studio/pipeline";
import { criterionOf, howOf, lineOf, nameOf, notBuilt } from "../studio/criteria";
import type { MixStep } from "../studio/criteria";
import type { ArchiveReady } from "../api";
import { LOCK_ICON } from "./PipelineBar";
import { CriteriaMix } from "./CriteriaMix";
import { num, textsIn, useTexts } from "@spatialtimber/ui/lang";
import { COMMON } from "../texts/common";
import { FRAME } from "../texts/frame";
import { STEPS as T } from "../texts/steps";
import { useServerTexts } from "../texts/server";

export type FloorCardFacts = {
  /** the floor plans kept of the last Generate (0: none in this page) */
  kept: number;
  /** IN141: what her generator made and dropped (her `report()`), for the tooltip of the kept number only */
  tip?: string | null;
  /** the first by the shares now: its name and points */
  first: { name: string; points: FloorPoints } | null;
  decided: string | null;
};
export type AptCardFacts = {
  ready: ArchiveReady | null;
  checking: boolean;
  /** the candidate estimate of the floor plan in use: exact and near archive matches (null: not ranked in this page) */
  candidates: { exact: number; near: number; of: number; name: string } | null;
  /** what a run will do now with each choice of "Place" (`placeLine`; null before a floor plan is in use) */
  placeLines?: Partial<Record<Place, string | null>>;
};

export type StepCardProps = {
  step: StepId;
  settings: PipelineSettings;
  set: (s: PipelineSettings) => void;
  onClose: () => void;
  floor: FloorCardFacts;
  apartments: AptCardFacts;
};

export function StepCard(p: StepCardProps) {
  const { step } = p;
  // no hook here and in FloorBody (tests/pipeline.test.ts calls both as plain functions): the page draws the card again
  // on a change of the language (ui/App.tsx reads it), so the texts of the language now are the ones shown
  const t = textsIn(T);
  const c = textsIn(COMMON);
  const name = textsIn(FRAME).stepName(step);
  const head = step === "floor" ? [t.stepKick(1), name, p.floor.kept ? t.floorTakesKept(p.floor.kept) : t.floorTakesBest] : step === "apartments" ? [t.stepKick(2), name, t.apartmentsDoes] : [t.stepKick(3), name, t.wallsDoes];
  return (
    <section className={`sn-card sn-card-${step}`} aria-label={t.cardAria(head[1])}>
      <header className="c4h">
        <span className="kick">{head[0]}</span>
        <b>{head[1]}</b>
        <span className="c4s" title={step === "floor" ? p.floor.tip ?? undefined : undefined}>{head[2]}</span>
        <button type="button" className="x" aria-label={c.close} title={t.closeEsc} onClick={p.onClose}>
          ×
        </button>
      </header>
      {step === "floor" && <FloorBody {...p} />}
      {step === "apartments" && <AptBody {...p} />}
      {step === "walls" && <WallsBody {...p} />}
    </section>
  );
}

/** The lock line, then "How it is measured" folded: the end of every card. */
function Measured({ children }: { children: ReactNode }) {
  const t = useTexts(T);
  return (
    <>
      <div className="c4l" title={t.lockTitle}>
        {LOCK_ICON}
        <span>{t.lockLine}</span>
      </div>
      <details className="adv">
        <summary>{t.howMeasured}</summary>
        {children}
      </details>
    </>
  );
}

/** "How it is measured" of a mix's criteria, each in the registry's words, and the ones not built yet named. */
function Hows({ step, ids }: { step: MixStep; ids: readonly string[] }) {
  const t = useTexts(T);
  useServerTexts();      // a criterion's German name comes with the server's tables; how it is measured stays as the registry words it
  const later = notBuilt(step);
  return (
    <>
      {ids.map((id) => {
        const c = criterionOf(step, id);
        return c ? (
          <p key={id}>
            <b>{nameOf(step, c.id)}:</b> {howOf(c)}
          </p>
        ) : null;
      })}
      {later.length > 0 && <p className="mute">{t.notBuilt(later.map((c) => `${nameOf(step, c.id)} (${howOf(c).split(";")[1]?.trim() ?? lineOf(c)})`))}</p>}
    </>
  );
}

// ── Floor ──

function FloorBody({ settings: s, set, floor }: StepCardProps) {
  const t = textsIn(T);
  const mix = s.floor.mix;
  const first = floor.first;
  return (
    <>
      <CriteriaMix
        step="floor"
        mix={mix}
        onChange={(m) => set({ ...s, floor: { ...s.floor, mix: m } })}
        points={(id) => {
          const pts = first?.points.parts[id];
          return pts === null || pts === undefined ? null : { text: t.points(pts), title: t.pointsTitle(nameOf("floor", id), first!.name) };
        }}
      />
      <p className="c4i">
        {first && first.points.total !== null ? (
          <>
            <b>{first.name}</b>{t.firstWith(first.points.total, floor.decided, floor.kept)}
          </>
        ) : (
          t.noneKept
        )}
      </p>
      {/* the shared switch (`st-toggle`), as the sources of Apartments; a change generates the floor plans again */}
      <div className="c4src">
        <label className="ck st-toggle">
          <input type="checkbox" checked={s.floor.sameFloors} onChange={(e) => set({ ...s, floor: { ...s.floor, sameFloors: e.target.checked } })} />
          <span className="track" />
          <span>
            <b>{t.samePlan}</b> <span className="mute">{t.samePlanLine}</span>
          </span>
        </label>
      </div>
      <Measured>
        <p>{t.floorMeasured}</p>
        <Hows step="floor" ids={mix.map((x) => x.id)} />
      </Measured>
    </>
  );
}

// ── Apartments ──

function AptBody({ settings: s, set, apartments: a }: StepCardProps) {
  const t = useTexts(T);
  const ap = s.apartments;
  const setAp = (x: Partial<PipelineSettings["apartments"]>) => set({ ...s, apartments: { ...ap, ...x } });
  const r = a.ready;
  const unchecked = r?.unchecked?.length ?? 0;
  const toggle = (k: Source) => {
    const on = ap.sources.includes(k);
    if (on && ap.sources.length === 1) return;
    setAp({ sources: SOURCES.filter((x) => (x === k ? !on : ap.sources.includes(x))) });
  };
  const line = a.placeLines?.[ap.place] ?? null;
  const cand = a.candidates ? t.candidates(a.candidates.name, a.candidates.exact, a.candidates.of, a.candidates.near) : null;
  const setGen = (k: "tries" | "collect", v: string, hi: number) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || v.trim() === "") return;
    setAp({ generator: { ...ap.generator, [k]: Math.max(1, Math.min(hi, n)) } });
  };
  return (
    <>
      <CriteriaMix step="apartments" mix={ap.mix} onChange={(m) => setAp({ mix: m })} barStep={APT_MIX_STEP} big={25} nameAt={25} />
      <fieldset className="c4src">
        <legend className="mute">{t.interiorsFrom}</legend>
        {SOURCES.map((k) => {
          const on = ap.sources.includes(k);
          const last = on && ap.sources.length === 1;
          return (
            <label key={k} className={`ck st-toggle${last ? " last" : ""}`} title={last ? t.oneSourceStays : undefined}>
              <input type="checkbox" checked={on} aria-disabled={last || undefined} onChange={() => toggle(k)} />
              <span className="track" />
              <span>
                <b>{SOURCE_WORDS[k].name}</b> <span className="mute">{SOURCE_WORDS[k].line}</span>
              </span>
            </label>
          );
        })}
      </fieldset>
      {/* D3 round 2: the generator's two numbers as the package's steppers (− value +), indented under their source */}
      {ap.sources.includes("generated") && (
        <div className="c4gen">
          <div className="c4gen-r">
            <span>{t.mostTries}</span>
            <LayerStepper label={t.mostTries} value={ap.generator.tries} min={1} max={TRIES_MAX} step={1} onChange={(v) => setGen("tries", String(v), TRIES_MAX)} />
          </div>
          <div className="c4gen-r">
            <span>{t.layoutsToCollect}</span>
            <LayerStepper label={t.layoutsToCollect} value={ap.generator.collect} min={1} max={COLLECT_MAX} step={1} onChange={(v) => setGen("collect", String(v), COLLECT_MAX)} />
          </div>
        </div>
      )}
      <div className="c4place">
        <label className="ck st-toggle">
          <input type="checkbox" checked={ap.place === "unlocked"} onChange={(e) => setAp({ place: e.target.checked ? "unlocked" : "missing" })} />
          <span className="track" />
          <b>{t.alsoRedo}</b>
        </label>
        <p className="c4n" aria-live="polite">{line ? t.aRun(line) : ap.place === "unlocked" ? t.aRunRedoes : t.aRunPlacesEmpty}</p>
      </div>
      <div className="c4i">
        <span className={`ready${r?.ready ? " ok" : a.checking ? " busy" : " no"}`}>
          {a.checking && !r ? t.archiveChecking : r?.ready ? t.archiveReadyCard(r.comply ?? 0, r.total ?? 0) : r ? t.archiveNoCheck : t.readinessUnknown}
        </span>
        {unchecked > 0 && <span className="warn">{t.uncheckedLines(unchecked)}</span>}
        <span>
          {a.candidates ? (
            <>
              {cand![0]}<b>{cand![1]}</b>{cand![2]}
            </>
          ) : (
            t.candidatesLater
          )}
        </span>
      </div>
      <Measured>
        <Hows step="apartments" ids={ap.mix.map((x) => x.id)} />
        <p>
          <b>{t.weightedScore}</b>{t.weightedScoreHow}
        </p>
      </Measured>
    </>
  );
}

// ── Walls ──

function WallsBody({ settings: s, set }: StepCardProps) {
  const t = useTexts(T);
  const tol = s.walls.tolerance;
  const setT = (v: number) => set({ ...s, walls: { tolerance: v } });
  const words = t.tolerance(tol);
  return (
    <>
      <div className="c4m">
        <div className="rng">
          <div className="rl">
            <span>
              {words[0]}<b>{words[1]}</b>{words[2]}
            </span>
          </div>
          <input type="range" min={0} max={TOLERANCE_MAX} step={1} value={tol} aria-label={t.toleranceAria} aria-valuetext={`${tol} %`} onChange={(e) => setT(Number(e.target.value))} />
          <div className="ticks" aria-hidden="true">
            {[0, 5, 10, 15, 20].map((x) => (
              <span key={x}>{x === 0 || x === 20 ? `${num(x)} %` : x}</span>
            ))}
          </div>
        </div>
      </div>
      <div className="c4g">
        <div className="gl">
          <span className="dot g3" />
          <b>{t.fewerWalls}</b>
          <span className="gv">{tol} %</span>
          <span className="gt">{t.fewerWallsLine}</span>
        </div>
      </div>
      <Measured>
        <p>{t.wallsMeasured}</p>
        <p>{t.wallsMeasuredAt}</p>
      </Measured>
    </>
  );
}

