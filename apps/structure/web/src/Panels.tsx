// The panels of Structure Check: the building and the walls on the left; on the right the building's two measures (the
// picked one's bar a range ramp), the element under the pointer and what is in the range; for Ask the
// model its bar on the canvas and its panel. One panel behaviour for every tool (ui, 2026-12-15): sections fold with a
// summary, every row in the same box (ui's ValueRow), and the one selected mark (a clay stripe, the title in clay) on what
// is on the plans now: the element under the pointer, the model's pick. Every word comes from texts.ts.
import type { ReactNode } from "react";
import { Icon, LayerChoice, LayerNote, LayerStepper, PerformanceCard, Section, ValueRow, loadInRange, textsIn, unit, useNumbers, useTexts, utilRangeSpec } from "@spatialtimber/ui";
import type { LoadStorey, MeasureRange, RangeSpec } from "@spatialtimber/ui";
import { BuildingSections } from "@spatialtimber/ui/building";
import type { Building, BuildingPart, BuildingSetup } from "@spatialtimber/ui/building";
import type { CheckResult, Piece } from "./api";
import { G, LIMITS, metres, pc, wallName, wallStats, words } from "./model";
import type { Measure, Pick } from "./model";
import { T } from "./texts";

const Note = ({ children }: { children: ReactNode }) => <p className="sc-note">{children}</p>;

// ---------------------------------------------------------------- left
export function LeftPanel({ b, setup, layer, onLayer, floors, onFloors, scope, onScope, facade, onFacade, nWalls, onClearWalls, tab, disabled }: {
  b: Building; setup: BuildingSetup; layer: BuildingPart | null; onLayer: (l: BuildingPart | null) => void; floors: number; onFloors: (n: number) => void;
  scope: "one" | "all"; onScope: (s: "one" | "all") => void; facade: boolean; onFacade: (on: boolean) => void; nWalls: number; onClearWalls: () => void; tab: "check" | "ask"; disabled?: boolean;
}) {
  const t = useTexts(T);
  const bTag = t.bTag(floors, b.columns.length), wTag = nWalls ? t.nDrawn(nWalls) : t.noneYet, grid = metres(G, 3);
  return (
    <>
      {/* folding the building closes the layer that is being edited on the plan */}
      <Section title={t.building} tag={bTag} fold summary={bTag} onOpen={(o) => { if (!o) onLayer(null); }}>
        <BuildingSections value={b} setup={setup} open={layer} onOpen={onLayer} disabled={disabled} why={b.why} />
        <div className="st-rows sc-after"><ValueRow label={t.floors}><LayerStepper label={t.floors} value={floors} min={1} max={LIMITS.maxFloors} disabled={disabled} onChange={onFloors} /></ValueRow></div>
      </Section>
      <Section title={tab === "check" ? t.wallsSec : t.wallsByHand} tag={wTag} fold summary={wTag}>
        <div className="st-rows">
          <ValueRow label={t.drawOn}><LayerChoice<"one" | "all"> label={t.drawOn} value={scope} disabled={disabled} onPick={onScope} options={[{ id: "one", label: t.thisFloor }, { id: "all", label: t.everyFloor }]} /></ValueRow>
          <ValueRow label={t.facadeWalls} title={facade ? t.facadeOn : t.facadeOff}>
            <label className="st-toggle" aria-label={t.facadeWalls}><input type="checkbox" checked={facade} disabled={disabled} onChange={(e) => onFacade(e.target.checked)} /><span className="track" /></label>
          </ValueRow>
          <ValueRow label={t.grid} title={t.gridTitle(grid)}><span className="sc-val">{t.gridVal(grid)}</span></ValueRow>
        </div>
        <LayerNote>{layer ? t.closeToDraw : tab === "check" ? t.drawNoteCheck : t.drawNoteAsk}</LayerNote>
        {nWalls ? <div className="sc-acts"><button type="button" className="st-btn st-btn--ghost st-btn--sm" disabled={disabled} onClick={onClearWalls}><Icon name="bin" />{t.clearAll}</button></div> : null}
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- the measures' range (ui's template, 6596e05)
/** the range bar of a measure: utilisation from ui's utilRangeSpec; deflection on the same ramp, 0 to 100 % of the
 *  building without inner walls, its slab area as the one series */
function rangeSpec(measure: Measure, storeys: LoadStorey[], range: MeasureRange | null, onRange: (r: MeasureRange | null) => void, marker: number): RangeSpec {
  if (measure === "util") return utilRangeSpec(storeys, range, onRange, marker);
  const t = textsIn(T);
  const v: number[] = [], w: number[] = [];
  for (const st of storeys) for (const c of st.slab) if (typeof c.util === "number") { v.push(c.util); w.push(G * G); }
  return { domain: [0, 1], ramp: "util", ticks: [{ v: 0 }, { v: 0.5 }, { v: 1, label: t.tick100 }], marker, markerLabel: t.theBuildingMark, value: range, onChange: onRange,
    series: [{ label: t.slabArea, values: v, weights: w, look: "area" }] };
}

/** A number as ui's value row: the name (and a second, quiet line) at the left, the value at the right. */
const Row = ({ name, value, sub }: { name: string; value: string; sub?: string }) => (
  <ValueRow label={<>{name}{sub ? <small className="sc-sub">{sub}</small> : null}</>}><b className="sc-val">{value}</b></ValueRow>
);

/** The element under the pointer: its head carries the one selected mark (it is marked on the plans now), its numbers
 *  follow as value rows. */
function ElementCard({ res, pick, d0 }: { res: CheckResult; pick: Pick; d0: number }) {
  const t = useTexts(T), { num } = useNumbers();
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
      wallName(pick.role), t.wallWhere(pick.storey + 1, metres(w.len), w.hor),
      <>
        <Row name={t.utilHigh} sub={t.utilHighSub(metres(0.6, 1))} value={pc(w.max)} />
        <Row name={t.utilMean} sub={t.utilMeanSub} value={pc(w.mean)} />
        {w.overM ? <Row name={t.over100} value={metres(w.overM, 1)} /> : null}
        <Row name={t.deflBeside} sub={t.deflBesideSub} value={pc(w.defl)} />
      </>);
  }
  const c = st.slab.find((q) => Math.abs(q.x - pick.x) < 1e-6 && Math.abs(q.y - pick.y) < 1e-6);
  if (!c) return null;
  return box(<svg width={28} height={28} aria-hidden><circle cx={14} cy={14} r={11} fill="none" stroke="var(--st-clay)" strokeWidth={1.5} /><rect x={10} y={10} width={8} height={8} fill="var(--st-ink)" /></svg>,
    t.slabSpot, `${pick.storey < res.floors ? t.floorN(pick.storey + 1) : t.roof} · ${num(0.6, 1)} × ${metres(0.6, 1)}`,
    <>
      <Row name={t.utilisation} value={pc(c.u)} />
      <Row name={t.deflection} sub={t.deflAgainst} value={pc(Math.abs(c.d) / d0)} />
    </>);
}

// ---------------------------------------------------------------- right: Draw and check
export function ResultPanel({ res, before, beforeSame, storeys, d0, dRef, measure, onMeasure, range, onRange, pick, error }: {
  res: CheckResult | null; before: CheckResult | null; beforeSame: boolean; storeys: LoadStorey[]; d0: number; dRef: number; measure: Measure; onMeasure: (m: Measure) => void;
  range: MeasureRange | null; onRange: (r: MeasureRange | null) => void; pick: Pick | null; error: string | null;
}) {
  const t = useTexts(T);
  if (!res) return <Section title={t.theBuilding}><Note>{error ?? t.asking}</Note></Section>;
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
  const hiText = range && !Number.isFinite(range[1]) ? t.andMore(pc(measure === "util" ? 1.5 : 1)) : range ? pc(range[1]) : "";
  return (
    <>
      <Section title={t.theBuilding} tag={t.answeredIn(unit(ms, 0, "ms"))} fold summary={t.summary(pc(value.util), pc(value.defl))}>
        <div className="st-rows">
          {card("util", t.utilisation, b ? t.spotsLessBefore(pc(b.p99_util)) : t.spotsLess)}
          {card("defl", t.deflection, b && beforeSame ? t.mostBendsBefore(pc(b.max_disp_mm / dRef)) : t.mostBends)}
        </div>
        <Note>{t.measureNote}</Note>
        {error ? <Note>{error}</Note> : null}
      </Section>
      <Section title={t.thisElement} tag={pick ? t.underPointer : undefined} fold summary={pick ? t.underPointer : t.none}>
        {pick ? <ElementCard res={res} pick={pick} d0={d0} /> : <div className="sc-element-empty">{t.pointAt}</div>}
      </Section>
      {range && inR ? <Section title={t.inRange} tag={t.rangeTag(pc(range[0]), hiText)} fold summary={t.rangeTag(pc(range[0]), hiText)}><div className="st-rows">
        {measure === "util" ? <Row name={t.walls} value={metres(inR.wallM, 0)} sub={t.ofTotal(metres(all.wallM, 0))} /> : null}
        <Row name={t.slab} value={unit(inR.slabM2, 0, "m²")} sub={t.ofTotal(unit(all.slabM2, 0, "m²"))} />
        <Row name={t.onRow} value={inR.levels.length ? inR.levels.map((k) => (k < res.floors ? `${k + 1}` : t.roofWord)).join(", ") : t.none} sub={t.floorsSub} />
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
  const t = useTexts(T);
  const big = (id: AskMode, sign: string, label: string) => (
    <button type="button" role="tab" aria-selected={mode === id} className={"sc-ask-mode" + (mode === id ? " active" : "")} disabled={running} onClick={() => onMode(id)}><span>{sign}</span>{label}</button>
  );
  const seg = <div className="st-seg sc-ask-seg" role="tablist" aria-label={t.mode}>{big("add", "+", t.addWalls)}{big("remove", "−", t.takeWallsOut)}</div>;
  if (!res) return <Section title={t.tabAsk}>{seg}<Note>{error ?? t.asking}</Note></Section>;
  const m = res.measures, rated = res.suggest?.candidates[mode] ?? 0;
  return (
    <>
      <Section title={t.tabAsk} tag={res.suggest ? t.nRated(rated) : t.rating} fold summary={mode === "add" ? t.sumAdd : t.sumRemove}>
        {seg}
        <Note>{mode === "add" ? t.noteAdd : t.noteRemove}</Note>
        {rec ? (
          <div className="st-row sc-pick" data-selected="">
            <span className="sc-pick-kicker">{mode === "add" ? t.nextAdd : t.nextRemove}{nRecs > 1 ? t.iOfN(recN + 1, nRecs) : ""}</span>
            <b>{words(rec, res.floors)}</b>
            <span>{t.highLoad} {pc(m.p99_util)} → <b>{pc(rec.measures.p99_util)}</b> · {t.highest} {pc(m.max_util)} → {pc(rec.measures.max_util)}</span>
            <div className="sc-acts">
              <button type="button" className="st-btn st-btn--primary st-btn--sm" onClick={onApply}>{mode === "add" ? t.addIt : t.takeOut}</button>
              {nRecs > 1 ? <button type="button" className="st-btn st-btn--ghost st-btn--sm" onClick={onNextBest}><Icon name="next" />{t.nextBest}</button> : null}
            </div>
          </div>
        ) : res.suggest ? <div className="sc-element-empty">{mode === "add" ? t.noneLeftAdd : t.noneDrawn}</div> : null}
        <div className="sc-run">
          <span>{mode === "add" ? t.runAdd : t.runRemove}</span>
          <div className="st-slider-row"><input className="st-slider" type="range" min={70} max={150} step={1} value={Math.round(threshold * 100)} disabled={running} onChange={(e) => onThreshold(+e.target.value / 100)} /><b>{pc(threshold)}</b></div>
          {running
            ? <button type="button" className="st-btn st-btn--secondary st-btn--sm" onClick={onStop}><Icon name="stop" />{t.stop}</button>
            : <button type="button" className="st-btn st-btn--secondary st-btn--sm" disabled={!rec} onClick={onRun}><Icon name="play" />{mode === "add" ? t.keepAdding : t.keepRemoving}</button>}
        </div>
        {error ? <Note>{error}</Note> : null}
      </Section>
      <Section title={mode === "add" ? t.addedSoFar : t.takenSoFar} tag={history.length ? t.nWalls(history.length) : t.noneYet} fold summary={history.length ? t.nWalls(history.length) : t.noneYet}>
        {status ? <p className="sc-status">{status}</p> : null}
        {history.length ? history.map((h, i) => (
          <div key={i} className="sc-step"><span>{i + 1}</span><span>{words(h.p, res.floors)}</span><b>{pc(h.after)}</b></div>
        )) : <Note>{t.byHandNote}</Note>}
      </Section>
      <Section title={t.buildingNow} fold summary={t.summary(pc(m.p99_util), pc(m.max_disp_mm / dRef))}><div className="st-rows">
        <Row name={t.utilisation} sub={t.spotsLess} value={pc(m.p99_util)} />
        <Row name={t.deflection} sub={t.deflNoInner} value={pc(m.max_disp_mm / dRef)} />
        <Row name={t.walls} sub={t.wallsAll} value={metres(m.wall_m, 0)} />
      </div></Section>
    </>
  );
}
