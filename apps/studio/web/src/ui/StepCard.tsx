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
import { criterionOf, notBuilt } from "../studio/criteria";
import type { MixStep } from "../studio/criteria";
import type { ArchiveReady } from "../api";
import { LOCK_ICON } from "./PipelineBar";
import { CriteriaMix } from "./CriteriaMix";
import { keptWords } from "../studio/floorKept";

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

const n0 = (x: number) => x.toLocaleString("en-GB");

export function StepCard(p: StepCardProps) {
  const { step } = p;
  const head = step === "floor" ? ["Step 1", "Floor", p.floor.kept ? `takes the best of ${keptWords(p.floor.kept)}` : "takes the best floor plan it generates"] : step === "apartments" ? ["Step 2", "Apartments", "places interiors and every shaft they need"] : ["Step 3", "Walls", "takes out the walls that need not carry"];
  return (
    <section className={`sn-card sn-card-${step}`} aria-label={`${head[1]} settings`}>
      <header className="c4h">
        <span className="kick">{head[0]}</span>
        <b>{head[1]}</b>
        <span className="c4s" title={step === "floor" ? p.floor.tip ?? undefined : undefined}>{head[2]}</span>
        <button type="button" className="x" aria-label="Close" title="Close (Esc)" onClick={p.onClose}>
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
  return (
    <>
      <div className="c4l" title="IN105: one lock rule in every step; the locks by hand come with package H342">
        {LOCK_ICON}
        <span>Locked apartments and rooms stay as they are.</span>
      </div>
      <details className="adv">
        <summary>How it is measured</summary>
        {children}
      </details>
    </>
  );
}

/** "How it is measured" of a mix's criteria, each in the registry's words, and the ones not built yet named. */
function Hows({ step, ids }: { step: MixStep; ids: readonly string[] }) {
  const later = notBuilt(step);
  return (
    <>
      {ids.map((id) => {
        const c = criterionOf(step, id);
        return c ? (
          <p key={id}>
            <b>{c.name}:</b> {c.how}
          </p>
        ) : null;
      })}
      {later.length > 0 && <p className="mute">Not built yet: {later.map((c) => `${c.name} (${c.how.split(";")[1]?.trim() ?? c.line})`).join("; ")}.</p>}
    </>
  );
}

// ── Floor ──

function FloorBody({ settings: s, set, floor }: StepCardProps) {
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
          return pts === null || pts === undefined ? null : { text: `${pts.toFixed(1)} pts`, title: `${criterionOf("floor", id)?.name ?? id} gives ${first!.name} this many of its points` };
        }}
      />
      <p className="c4i">
        {first && first.points.total !== null ? (
          <>
            <b>{first.name}</b> first with {first.points.total.toFixed(1)} points{floor.decided ? `, ${floor.decided}` : ""}. A change re-sorts the {floor.kept} kept floor plans at once.
          </>
        ) : (
          "No floor plans kept in this page yet: the next Run generates them and takes the one with the most points."
        )}
      </p>
      {/* the shared switch (`st-toggle`), as the sources of Apartments; a change generates the floor plans again */}
      <div className="c4src">
        <label className="ck st-toggle">
          <input type="checkbox" checked={s.floor.sameFloors} onChange={(e) => set({ ...s, floor: { ...s.floor, sameFloors: e.target.checked } })} />
          <span className="track" />
          <span>
            <b>Same plan on every floor</b> <span className="mute">One plan repeated on every storey. The mix is then matched by one floor alone, so less closely.</span>
          </span>
        </label>
      </div>
      <Measured>
        <p>Each floor plan gets a total from 0 to 100 points: each share times that criterion's score (0 worst, 1 best), added. A floor plan that cuts through a locked apartment, then one with an apartment no interior can satisfy, comes last whatever its points.</p>
        <Hows step="floor" ids={mix.map((x) => x.id)} />
      </Measured>
    </>
  );
}

// ── Apartments ──

function AptBody({ settings: s, set, apartments: a }: StepCardProps) {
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
  const setGen = (k: "tries" | "collect", v: string, hi: number) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || v.trim() === "") return;
    setAp({ generator: { ...ap.generator, [k]: Math.max(1, Math.min(hi, n)) } });
  };
  return (
    <>
      <CriteriaMix step="apartments" mix={ap.mix} onChange={(m) => setAp({ mix: m })} barStep={APT_MIX_STEP} big={25} nameAt={25} />
      <fieldset className="c4src">
        <legend className="mute">Interiors from</legend>
        {SOURCES.map((k) => {
          const on = ap.sources.includes(k);
          const last = on && ap.sources.length === 1;
          return (
            <label key={k} className={`ck st-toggle${last ? " last" : ""}`} title={last ? "At least one source stays on" : undefined}>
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
            <span>Most tries per apartment</span>
            <LayerStepper label="Most tries per apartment" value={ap.generator.tries} min={1} max={TRIES_MAX} step={1} onChange={(v) => setGen("tries", String(v), TRIES_MAX)} />
          </div>
          <div className="c4gen-r">
            <span>Layouts to collect</span>
            <LayerStepper label="Layouts to collect" value={ap.generator.collect} min={1} max={COLLECT_MAX} step={1} onChange={(v) => setGen("collect", String(v), COLLECT_MAX)} />
          </div>
        </div>
      )}
      <div className="c4place">
        <label className="ck st-toggle">
          <input type="checkbox" checked={ap.place === "unlocked"} onChange={(e) => setAp({ place: e.target.checked ? "unlocked" : "missing" })} />
          <span className="track" />
          <b>Also redo apartments that are not locked</b>
        </label>
        <p className="c4n" aria-live="polite">{line ? `A run ${line}.` : ap.place === "unlocked" ? "A run redoes every apartment that is not locked." : "A run places only the empty apartments."}</p>
      </div>
      <div className="c4i">
        <span className={`ready${r?.ready ? " ok" : a.checking ? " busy" : " no"}`}>
          {a.checking && !r ? "checking the archive against this brief" : r?.ready ? `archive ready for this brief: ${n0(r.comply ?? 0)} of ${n0(r.total ?? 0)} interiors comply` : r ? "no stored check of the archive: the fill measures every interior" : "readiness not known"}
        </span>
        {unchecked > 0 && <span className="warn">{unchecked} criteria lines not checked yet</span>}
        <span>
          {a.candidates ? (
            <>
              Candidates on {a.candidates.name}: <b>{a.candidates.exact} of {a.candidates.of}</b> apartments from the archive{a.candidates.near ? `, ${a.candidates.near} more near (same outline and type)` : ""}
            </>
          ) : (
            "Candidates: known once the floor plan in use is ranked in this page (after a Generate)."
          )}
        </span>
      </div>
      <Measured>
        <Hows step="apartments" ids={ap.mix.map((x) => x.id)} />
        <p>
          <b>Weighted score:</b> each value divided by the value of the run's first complete layout, times its share, added; the lowest total wins (IN107). A criterion of the interiors is the mean of the apartments' values. Only interiors that comply with the brief are candidates.
        </p>
      </Measured>
    </>
  );
}

// ── Walls ──

function WallsBody({ settings: s, set }: StepCardProps) {
  const t = s.walls.tolerance;
  const setT = (v: number) => set({ ...s, walls: { tolerance: v } });
  return (
    <>
      <div className="c4m">
        <div className="rng">
          <div className="rl">
            <span>
              No spot may carry more than <b>{t} %</b> more
            </span>
          </div>
          <input type="range" min={0} max={TOLERANCE_MAX} step={1} value={t} aria-label="Tolerance: how much more a spot may carry, in per cent" aria-valuetext={`${t} %`} onChange={(e) => setT(Number(e.target.value))} />
          <div className="ticks" aria-hidden="true">
            {[0, 5, 10, 15, 20].map((x) => (
              <span key={x}>{x === 0 || x === 20 ? `${x} %` : x}</span>
            ))}
          </div>
        </div>
      </div>
      <div className="c4g">
        <div className="gl">
          <span className="dot g3" />
          <b>Fewer load-bearing walls</b>
          <span className="gv">{t} %</span>
          <span className="gt">takes out every interior wall the slabs can do without</span>
        </div>
      </div>
      <Measured>
        <p>
          The interior walls are taken in pieces (a straight run between two wall joints; never apartment, corridor, core or facade walls). A piece becomes non-load-bearing when no spot then carries more than the tolerance above its load with every wall in place (Patrick's rule).
        </p>
        <p>Measured at 5 % only; higher values take more walls out and make the slabs work harder, not measured yet.</p>
      </Measured>
    </>
  );
}

