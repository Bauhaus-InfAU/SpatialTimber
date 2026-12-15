// The panels of Structure Check: the building and the walls on the left; on the right the building's two measures (the
// picked one's bar a range ramp), the element under the pointer and what is in the range; for Ask the
// model its bar on the canvas and its panel. One panel behaviour for every tool (ui, 2026-12-15): sections fold with a
// summary, every row in the same box (ui's ValueRow), and the one selected mark (a clay stripe, the title in clay) on what
// is on the plans now: the element under the pointer, the model's pick.
import type { ReactNode } from "react";
import { Icon, LayerChoice, LayerNote, LayerStepper, PerformanceCard, Section, ValueRow, loadInRange, utilRangeSpec } from "@spatialtimber/ui";
import type { LoadStorey, MeasureRange, RangeSpec } from "@spatialtimber/ui";
import { BuildingSections } from "@spatialtimber/ui/building";
import type { Building, BuildingPart, BuildingSetup } from "@spatialtimber/ui/building";
import type { CheckResult, Piece } from "./api";
import { G, LIMITS, pc, wallStats, words } from "./model";
import type { Measure, Pick } from "./model";

const Note = ({ children }: { children: ReactNode }) => <p className="sc-note">{children}</p>;

// ---------------------------------------------------------------- left
export function LeftPanel({ b, setup, layer, onLayer, floors, onFloors, scope, onScope, facade, onFacade, nWalls, onClearWalls, tab, disabled }: {
  b: Building; setup: BuildingSetup; layer: BuildingPart | null; onLayer: (l: BuildingPart | null) => void; floors: number; onFloors: (n: number) => void;
  scope: "one" | "all"; onScope: (s: "one" | "all") => void; facade: boolean; onFacade: (on: boolean) => void; nWalls: number; onClearWalls: () => void; tab: "check" | "ask"; disabled?: boolean;
}) {
  const bTag = `${floors} floors · ${b.columns.length} columns`, wTag = nWalls ? `${nWalls} drawn` : "none yet";
  return (
    <>
      {/* folding the building closes the layer that is being edited on the plan */}
      <Section title="1 · Building" tag={bTag} fold summary={bTag} onOpen={(o) => { if (!o) onLayer(null); }}>
        <BuildingSections value={b} setup={setup} open={layer} onOpen={onLayer} disabled={disabled} why={b.why} />
        <div className="st-rows sc-after"><ValueRow label="Floors"><LayerStepper label="Floors" value={floors} min={1} max={LIMITS.maxFloors} disabled={disabled} onChange={onFloors} /></ValueRow></div>
      </Section>
      <Section title={tab === "check" ? "2 · Walls" : "2 · Walls by hand"} tag={wTag} fold summary={wTag}>
        <div className="st-rows">
          <ValueRow label="Draw on"><LayerChoice<"one" | "all"> label="Draw on" value={scope} disabled={disabled} onPick={onScope} options={[{ id: "one", label: "this floor" }, { id: "all", label: "every floor" }]} /></ValueRow>
          <ValueRow label="Facade walls" title={facade ? "The outline stands as walls on every floor" : "Off: the building stands on its cores and the walls you draw"}>
            <label className="st-toggle" aria-label="Facade walls"><input type="checkbox" checked={facade} disabled={disabled} onChange={(e) => onFacade(e.target.checked)} /><span className="track" /></label>
          </ValueRow>
          <ValueRow label="Grid" title="Walls run from wall to wall on a 0.625 m grid"><span className="sc-val">0.625 m, wall to wall</span></ValueRow>
        </div>
        <LayerNote>{layer ? "Close the building's section to draw walls." : tab === "check" ? "Drag on a floor to draw a wall; click a wall for its menu. Each change is checked at once." : "Drag on a plan to draw a wall; click one for its menu. The model's pick follows every change."}</LayerNote>
        {nWalls ? <div className="sc-acts"><button type="button" className="st-btn st-btn--ghost st-btn--sm" disabled={disabled} onClick={onClearWalls}><Icon name="bin" />Clear all walls</button></div> : null}
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- the measures' range (ui's template, 6596e05)
/** the range bar of a measure: utilisation from ui's utilRangeSpec; deflection on the same ramp, 0 to 100 % of the
 *  building without inner walls, its slab area as the one series */
function rangeSpec(measure: Measure, storeys: LoadStorey[], range: MeasureRange | null, onRange: (r: MeasureRange | null) => void, marker: number): RangeSpec {
  if (measure === "util") return utilRangeSpec(storeys, range, onRange, marker);
  const v: number[] = [], w: number[] = [];
  for (const st of storeys) for (const c of st.slab) if (typeof c.util === "number") { v.push(c.util); w.push(G * G); }
  return { domain: [0, 1], ramp: "util", ticks: [{ v: 0 }, { v: 0.5 }, { v: 1, label: "100 no inner walls" }], marker, markerLabel: "the building", value: range, onChange: onRange,
    series: [{ label: "slab area", values: v, weights: w, look: "area" }] };
}

/** A number as ui's value row: the name (and a second, quiet line) at the left, the value at the right. */
const Row = ({ name, value, sub }: { name: string; value: string; sub?: string }) => (
  <ValueRow label={<>{name}{sub ? <small className="sc-sub">{sub}</small> : null}</>}><b className="sc-val">{value}</b></ValueRow>
);

/** The element under the pointer: its head carries the one selected mark (it is marked on the plans now), its numbers
 *  follow as value rows. */
function ElementCard({ res, pick, d0 }: { res: CheckResult; pick: Pick; d0: number }) {
  const st = res.storeys[pick.storey];
  const box = (icon: ReactNode, title: string, where: string, rows: ReactNode) => (
    <div className="st-rows">
      <div className="st-row sc-element" data-selected="">{icon}<div><b>{title}</b><span>{where}</span></div></div>
      {rows}
    </div>
  );
  if (pick.kind === "wall") {
    const w = wallStats(st, pick, d0);
    return box(<svg width={28} height={28} aria-hidden><rect x={3} y={3} width={22} height={22} rx={4} fill="none" stroke="var(--st-clay)" strokeWidth={1.5} /><line x1={14} y1={7} x2={14} y2={21} stroke="var(--st-ink)" strokeWidth={3.5} /></svg>,
      pick.role === "facade" ? "Facade wall" : pick.role === "core" ? "Core wall" : "Inner wall", `Floor ${pick.storey + 1} · ${w.len.toFixed(2)} m ${w.hor ? "along" : "across"}`,
      <>
        <Row name="Utilisation, highest" sub="its most loaded 0.6 m" value={pc(w.max)} />
        <Row name="Utilisation, average" sub="along the whole wall" value={pc(w.mean)} />
        {w.overM ? <Row name="Over 100 %" value={`${w.overM.toFixed(1)} m`} /> : null}
        <Row name="Deflection beside it" sub="the slab along the wall, at most" value={pc(w.defl)} />
      </>);
  }
  const c = st.slab.find((q) => Math.abs(q.x - pick.x) < 1e-6 && Math.abs(q.y - pick.y) < 1e-6);
  if (!c) return null;
  return box(<svg width={28} height={28} aria-hidden><circle cx={14} cy={14} r={11} fill="none" stroke="var(--st-clay)" strokeWidth={1.5} /><rect x={10} y={10} width={8} height={8} fill="var(--st-ink)" /></svg>,
    "Slab spot", `${pick.storey < res.floors ? `Floor ${pick.storey + 1}` : "Roof"} · 0.6 × 0.6 m`,
    <>
      <Row name="Utilisation" value={pc(c.u)} />
      <Row name="Deflection" sub="against the building without inner walls" value={pc(Math.abs(c.d) / d0)} />
    </>);
}

// ---------------------------------------------------------------- right: Draw and check
export function ResultPanel({ res, before, beforeSame, storeys, d0, dRef, measure, onMeasure, range, onRange, pick, error }: {
  res: CheckResult | null; before: CheckResult | null; beforeSame: boolean; storeys: LoadStorey[]; d0: number; dRef: number; measure: Measure; onMeasure: (m: Measure) => void;
  range: MeasureRange | null; onRange: (r: MeasureRange | null) => void; pick: Pick | null; error: string | null;
}) {
  if (!res) return <Section title="The building"><Note>{error ?? "Asking the model…"}</Note></Section>;
  const m = res.measures, b = before?.measures;
  const value = { util: m.p99_util, defl: m.max_disp_mm / dRef };
  const ms = Math.max(1, Math.round(res.seconds.predict * 1000));
  // the measures are a choice, one always on (the project lead, 2026-12-15): a selected card has no click
  const card = (id: Measure, label: string, compare: string) => (
    <PerformanceCard look="row" bar="range" label={label} value={pc(value[id])} share={Math.min(1, id === "util" ? value[id] / 3 : value[id])} compare={compare}
      selected={measure === id} onClick={measure === id ? undefined : () => onMeasure(id)}
      range={measure === id ? rangeSpec(id, storeys, range, onRange, value[id]) : undefined} />
  );
  const inR = range ? loadInRange(storeys, range) : null;
  const all = loadInRange(storeys, null);
  const hiText = range && !Number.isFinite(range[1]) ? (measure === "util" ? "150 % and more" : "100 % and more") : range ? pc(range[1]) : "";
  return (
    <>
      <Section title="The building" tag={`answered in ${ms} ms`} fold summary={`utilisation ${pc(value.util)} · deflection ${pc(value.defl)}`}>
        <div className="st-rows">
          {card("util", "Utilisation", b ? `${pc(b.p99_util)} before · 99 of 100 spots use less` : "99 of 100 spots use less")}
          {card("defl", "Deflection", b && beforeSame ? `${pc(b.max_disp_mm / dRef)} before · the most a slab bends` : "the most a slab bends")}
        </div>
        <Note>Click a measure to show it on the plans and in 3D; drag on its ramp to keep only a range in colour. Utilisation: 100 % is the limit. Deflection: 100 % is the same building without inner walls.</Note>
        {error ? <Note>{error}</Note> : null}
      </Section>
      <Section title="This element" tag={pick ? "under the pointer" : undefined} fold summary={pick ? "under the pointer" : "none"}>
        {pick ? <ElementCard res={res} pick={pick} d0={d0} /> : <div className="sc-element-empty">Point at a wall or a slab on the plans to see its own numbers here.</div>}
      </Section>
      {range && inR ? <Section title="In the range" tag={`${pc(range[0])} to ${hiText}`} fold summary={`${pc(range[0])} to ${hiText}`}><div className="st-rows">
        {measure === "util" ? <Row name="Walls" value={`${inR.wallM.toFixed(0)} m`} sub={`of ${all.wallM.toFixed(0)} m`} /> : null}
        <Row name="Slab" value={`${inR.slabM2.toFixed(0)} m²`} sub={`of ${all.slabM2.toFixed(0)} m²`} />
        <Row name="On" value={inR.levels.length ? inR.levels.map((k) => (k < res.floors ? `${k + 1}` : "roof")).join(", ") : "none"} sub="floors" />
      </div></Section> : null}
    </>
  );
}

// ---------------------------------------------------------------- Ask the model
export type AskMode = "add" | "remove";
/** The bar on the canvas: the two modes, the threshold, one step, the run until the threshold (or Stop). */
export type Step = { p: Piece; after: number };
/** Ask the model, in one place: the mode, the model's pick with its one step, and the run to a threshold. */
export function AskPanel({ res, mode, onMode, rec, recN, nRecs, onApply, onNextBest, threshold, onThreshold, onRun, running, onStop, history, status, error, dRef }: {
  res: CheckResult | null; mode: AskMode; onMode: (m: AskMode) => void; rec: Piece | null; recN: number; nRecs: number; onApply: () => void; onNextBest: () => void;
  threshold: number; onThreshold: (t: number) => void; onRun: () => void; running: boolean; onStop: () => void;
  history: Step[]; status: string | null; error: string | null; dRef: number;
}) {
  const big = (id: AskMode, sign: string, t: string) => (
    <button type="button" role="tab" aria-selected={mode === id} className={"sc-ask-mode" + (mode === id ? " active" : "")} disabled={running} onClick={() => onMode(id)}><span>{sign}</span>{t}</button>
  );
  const seg = <div className="st-seg sc-ask-seg" role="tablist" aria-label="Mode">{big("add", "+", "Add walls")}{big("remove", "−", "Take walls out")}</div>;
  if (!res) return <Section title="Ask the model">{seg}<Note>{error ?? "Asking the model…"}</Note></Section>;
  const m = res.measures, rated = res.suggest?.candidates[mode] ?? 0;
  return (
    <>
      <Section title="Ask the model" tag={res.suggest ? `${rated} walls rated` : "rating…"} fold summary={mode === "add" ? "adding walls" : "taking walls out"}>
        {seg}
        <Note>{mode === "add" ? "Every wall that could be added, on one floor or on all, is rated; the best is checked exactly." : "Every wall there is, is rated; the one that costs least to take out is checked exactly."}</Note>
        {rec ? (
          <div className="st-row sc-pick" data-selected="">
            <span className="sc-pick-kicker">{mode === "add" ? "Next to add" : "Next to take out"}{nRecs > 1 ? ` · ${recN + 1} of ${nRecs}` : ""}</span>
            <b>{words(rec, res.floors)}</b>
            <span>typical high load {pc(m.p99_util)} → <b>{pc(rec.measures.p99_util)}</b> · highest {pc(m.max_util)} → {pc(rec.measures.max_util)}</span>
            <div className="sc-acts">
              <button type="button" className="st-btn st-btn--primary st-btn--sm" onClick={onApply}>{mode === "add" ? "Add it" : "Take it out"}</button>
              {nRecs > 1 ? <button type="button" className="st-btn st-btn--ghost st-btn--sm" onClick={onNextBest}><Icon name="next" />Show the next best</button> : null}
            </div>
          </div>
        ) : res.suggest ? <div className="sc-element-empty">{mode === "add" ? "No wall left to add." : "No drawn wall to take out: draw some first, or add them."}</div> : null}
        <div className="sc-run">
          <span>{mode === "add" ? "Or keep adding until the typical high load is under" : "Or keep taking out while the typical high load stays under"}</span>
          <div className="st-slider-row"><input className="st-slider" type="range" min={70} max={150} step={1} value={Math.round(threshold * 100)} disabled={running} onChange={(e) => onThreshold(+e.target.value / 100)} /><b>{pc(threshold)}</b></div>
          {running
            ? <button type="button" className="st-btn st-btn--secondary st-btn--sm" onClick={onStop}><Icon name="stop" />Stop</button>
            : <button type="button" className="st-btn st-btn--secondary st-btn--sm" disabled={!rec} onClick={onRun}><Icon name="play" />{mode === "add" ? "Keep adding" : "Keep taking out"}</button>}
        </div>
        {error ? <Note>{error}</Note> : null}
      </Section>
      <Section title={mode === "add" ? "Added so far" : "Taken out so far"} tag={history.length ? `${history.length} walls` : "none yet"} fold summary={history.length ? `${history.length} walls` : "none yet"}>
        {status ? <p className="sc-status">{status}</p> : null}
        {history.length ? history.map((h, i) => (
          <div key={i} className="sc-step"><span>{i + 1}</span><span>{words(h.p, res.floors)}</span><b>{pc(h.after)}</b></div>
        )) : <Note>Walls can still be drawn and taken out by hand, as in Draw and check.</Note>}
      </Section>
      <Section title="The building now" fold summary={`utilisation ${pc(m.p99_util)} · deflection ${pc(m.max_disp_mm / dRef)}`}><div className="st-rows">
        <Row name="Utilisation" sub="99 of 100 spots use less" value={pc(m.p99_util)} />
        <Row name="Deflection" sub="the most a slab bends, against no inner walls" value={pc(m.max_disp_mm / dRef)} />
        <Row name="Walls" sub="all floors, every wall the model sees" value={`${m.wall_m.toFixed(0)} m`} />
      </div></Section>
    </>
  );
}
