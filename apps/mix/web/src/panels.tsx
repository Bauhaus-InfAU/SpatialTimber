// The two panels. Left (what goes in): 1 · Building (the preset tiles and the layer cards Outline, Cores, Supports,
// closed by default with a summary, open when selected) and 2 · Target mix (the studio's editor from ui, fed by the
// engine). Right (what comes out): the reached mix against the target, the option on the canvas, the ranked options.
import type { ReactNode } from "react";
import { MEASURE_RAMP, MixEditor, PerformanceCard, RankTable, Section, ShareBars, SplitBar, aptType, betterShare, capacityOf, inRange, useLang, useNumbers, useTexts } from "@spatialtimber/ui";
import type { Lang, MeasureRange, Texts } from "@spatialtimber/ui";
import { T, saidBy } from "./texts";
import type { RankColumn, RankRow } from "@spatialtimber/ui";
import { balanceShares, rebalanceShares } from "../../../../engines/apartment-mix/apartment-mix-app/src/mix";
import type { ApartmentType, Building, Program } from "./model";
import type { MixOption, Plan } from "./engine/run";
import type { StudioScore } from "../../server/scores";
import { TYPES, typeVar } from "./plan";
import type { Paint } from "./plan";

export type { BuildingPart as Layer } from "@spatialtimber/ui/building";

// ---------------------------------------------------------------- the left panel
// 1 · Building: the shared building setup of ui (preset tiles, Outline, Cores, Supports; `building`), the same in the Mix
// and Structure Check. 2 · Target mix: the Mix's own.
export function LeftPanel(p: {
  b: Building; closed: boolean; running: boolean; building: ReactNode;
  types: ApartmentType[]; onTypes: (t: ApartmentType[]) => void; program: Program; onProgram: (patch: Partial<Program>) => void; onMixReset: () => void;
  plan: Plan | null; go?: ReactNode;
}) {
  const { b, closed, running } = p, t = useTexts(T);
  const nCore = b.cores.length, nCol = b.columns.length;
  return (
    <>
      <Section fold title={t.secBuilding} summary={closed ? t.notClosed : t.sumBuilding(nCore, nCol)}>
        {p.building}
      </Section>
      <Section fold title={t.secMix} summary={t.sumMix(p.program.floors, p.plan ? p.plan.units : null)} tag={t.storeys(p.program.floors)}>
        <MixEditor mixRow types={p.types} onTypes={p.onTypes} balance={balanceShares} rebalance={rebalanceShares}
          program={p.program} onProgram={p.onProgram} limits={{ floors: [1, 6], perCore: [1, 12] }}
          capacity={p.plan && !closed ? capacityOf(p.plan.foot, p.program.floors, p.plan.net, p.plan.units) : null} capacityEmpty={t.capacityEmpty}
          counts={p.plan?.counts} disabled={running} note={running ? t.mixWaits : undefined} onReset={p.onMixReset} />
      </Section>
      {p.go}
    </>
  );
}

// ---------------------------------------------------------------- the right panel
const countOf = (floors: any[]) => { const n: Record<string, number> = {}; for (const f of floors) for (const u of f.units) n[u.typeName] = (n[u.typeName] ?? 0) + 1; return n; };
const sharesOf = (types: ApartmentType[]) => Object.fromEntries(types.map((t) => [t.name, t.share]));
/** How close the option's mix came to the target, 100 = exact (100 minus half the summed share differences). */
export const matchOf = (types: ApartmentType[], floors: any[]) => { const n = countOf(floors), tot = Object.values(n).reduce((a, v) => a + v, 0) || 1, sh = sharesOf(types); return 100 - TYPES.reduce((a, t) => a + Math.abs(((n[t] ?? 0) / tot) * 100 - (sh[t] ?? 0)), 0) / 2; };
const stack = (n: Record<string, number>, height = 10) => {
  const total = Object.values(n).reduce((a, v) => a + v, 0) || 1;
  return <div style={{ display: "flex", height, borderRadius: 2, overflow: "hidden" }}>{TYPES.map((t) => <div key={t} style={{ width: `${((n[t] ?? 0) / total) * 100}%`, background: typeVar(t) }} />)}</div>;
};

// One bar per type (ui's ShareBars): the reached share in the type colour, a tick at the target, the share and the count.
function MixBars({ types, floors, onHot }: { types: ApartmentType[]; floors: any[]; onHot?: (t: string | null) => void }) {
  const n = countOf(floors), total = Object.values(n).reduce((a, v) => a + v, 0), sh = sharesOf(types), lang = useLang();
  return <ShareBars onHot={onHot} rows={TYPES.map((t) => ({ id: t, label: aptType(t, lang), share: total ? ((n[t] ?? 0) / total) * 100 : 0, target: sh[t] ?? 0, count: n[t] ?? 0, colour: typeVar(t) }))} />;
}

// The options ranked as the studio ranks its floor plans: all, mix, furn., shape, struct., each a ramp from pale (lowest
// of this list) to deep orange (highest); sort by one tap. Furn., shape and struct. come from this app's scores route when
// it answers; without it they say not available and "all" falls back to the mix match.
export const rankCols = (t: Texts<typeof T>): RankColumn[] => [
  { key: "all", label: t.colAll, title: t.colAllTitle },
  { key: "mix", label: t.colMix, title: t.colMixTitle },
  { key: "furn", label: t.colFurn, title: t.colFurnTitle },
  { key: "shape", label: t.colShape, title: t.colShapeTitle },
  { key: "struct", label: t.colStruct, title: t.colStructTitle },
];
/** Why the scores did not answer: the server's English sentence with its code and values (server/text). */
export type Said = { why: string; code?: string; params?: Record<string, string> };
export type Scores = { state: "asking" | "done" | "off"; off?: Said; byIndex: Map<number, StudioScore>; de?: Record<string, string> };
const offWhy = (scores: Scores | null, lang: Lang) => (scores?.state === "off" && scores.off ? saidBy(scores.off.why, scores.off.code, scores.off.params, lang) : undefined);
type Words = { t: Texts<typeof T>; num: (v: number, digits?: number) => string; lang: Lang };
export function rowsOf(options: MixOption[], types: ApartmentType[], scores: Scores | null, shown: number, inUse: number, { t, num, lang }: Words, structHint?: string): RankRow[] {
  const pc = (v: number | null) => (v === null ? "[n]" : num(v * 100));
  const off = offWhy(scores, lang);
  return options.slice(0, shown).map((o, i) => {
    const sc = scores?.byIndex.get(i);
    const furn = sc && sc.furnishable.available ? sc.furnishable.share : null, shape = sc?.shape?.value ?? null, struct = sc?.structure?.state === "done" ? sc.structure.value : null, mix = matchOf(types, o.floors);
    return {
      id: String(i), lead: stack(countOf(o.floors)),
      values: { all: sc?.total ?? (scores?.state === "off" ? mix / 100 : null), mix, furn, shape, struct },
      text: { all: sc?.total != null ? num(sc.total, 2) : scores?.state === "off" ? num(mix / 100, 2) : "[n]", mix: num(mix), furn: furn === null ? "[n]" : `${(sc!.furnishable as any).yes}/${(sc!.furnishable as any).apartments}`, shape: pc(shape), struct: pc(struct) },
      titles: off ? { all: t.allIsMix, furn: t.cellOff(off), shape: t.cellOff(off), struct: t.cellOff(off) } : sc?.structure?.state === "pending" ? { struct: t.cellStructWorking } : struct === null && structHint ? { struct: structHint } : undefined,
    };
  });
}

// The option on the canvas, its four measures as the archive shows an interior's performance: one
// row card each (mix, furnishable, shape, structure), the value, the bar on the oat to clay ramp and how it compares with
// the other options; the picked card opens its results under it. These stay on top; only the options list scrolls.
export type Measure = "mix" | "furn" | "shape" | "struct";
const MEASURES: { id: Measure; label: "mMix" | "mFurn" | "mShape" | "mStruct" }[] = [{ id: "mix", label: "mMix" }, { id: "furn", label: "mFurn" }, { id: "shape", label: "mShape" }, { id: "struct", label: "mStruct" }];

function measureOf(id: Measure, o: MixOption, sc: StudioScore | undefined, types: ApartmentType[]): number | null {
  if (id === "mix") return matchOf(types, o.floors) / 100;
  if (id === "furn") return sc && sc.furnishable.available ? sc.furnishable.share : null;
  if (id === "shape") return sc?.shape?.value ?? null;
  return sc?.structure?.state === "done" ? sc.structure.value : null;
}

function Measures({ options, pick, types, scores, on, setOn, onHot, range, setRange, structHint }: { structHint?: string; options: MixOption[]; pick: number; types: ApartmentType[]; scores: Scores | null; on: Measure | null; setOn: (m: Measure | null) => void; onHot?: (t: string | null) => void; range: MeasureRange | null; setRange: (r: MeasureRange | null) => void }) {
  const o = options[pick] ?? options[0], sc = scores?.byIndex.get(pick);
  const t = useTexts(T), { num, lang } = useNumbers(), off = offWhy(scores, lang);
  const studio = off ? t.notAvailableWhy(off) : scores?.state === "asking" || !scores ? t.scoring : t.notAvailable;
  const structWhy = sc?.structure?.why ? saidBy(sc.structure.why, sc.structure.why_code, sc.structure.why_params, lang) : undefined;
  const card = (m: (typeof MEASURES)[number]) => {
    const v = measureOf(m.id, o, sc, types);
    const pool = options.map((x, i) => measureOf(m.id, x, scores?.byIndex.get(i), types)).filter((x): x is number => x !== null);
    const rank = betterShare(pool, v, "high");
    const pending = m.id === "struct" && sc?.structure?.state === "pending";
    const value = v === null ? (pending ? t.running : t.na) : m.id === "furn" && sc?.furnishable.available ? t.ofN(sc.furnishable.yes, sc.furnishable.apartments) : num(v * 100);
    const unit = v === null || m.id === "furn" ? undefined : t.per100;
    const compare = v === null ? (m.id === "mix" ? "" : pending ? t.structWorking : m.id === "struct" && structHint ? structHint : m.id === "struct" && structWhy ? structWhy : studio)
      : pool.length > 1 ? t.better(Math.round((rank ?? 0) * 100), pool.length) : t.onlyOption;
    const sel = on === m.id;
    return (
      <div key={m.id} className="mix-perf-item">
        {/* ui's range template (6596e05): the picked card opens into the measure's ramp with the options' histogram, this
            option's marker and two handles; the options list keeps only the options in the range */}
        <PerformanceCard look="row" bar="range" label={t[m.label]} value={value} unit={unit} share={v} compare={compare} selected={sel} onClick={() => setOn(sel ? null : m.id)}
          range={{ domain: [0, 1], ramp: "measure", ticks: [{ v: 0 }, { v: 0.5 }, { v: 1 }], marker: v, markerLabel: t.thisOption, series: [{ label: t.options, values: pool }], value: range, onChange: setRange }} />
        {sel ? <div className="mix-perf-detail">{detailOf(m.id, o, sc, types, t, lang, scores?.de, onHot)}</div> : null}
      </div>
    );
  };
  return <div className="mix-perf-list">{MEASURES.map(card)}</div>;
}

function detailOf(id: Measure, o: MixOption, sc: StudioScore | undefined, types: ApartmentType[], t: Texts<typeof T>, lang: Lang, de?: Record<string, string>, onHot?: (t: string | null) => void): ReactNode {
  if (id === "mix") return <MixBars types={types} floors={o.floors} onHot={onHot} />;
  if (id === "furn") {
    if (!sc || !sc.furnishable.available) {
      // the reason is stc's sentence (option_scores): its code and German come with the scores (worker.py with_texts)
      return <p className="mix-quiet">{sc && !sc.furnishable.available ? t.furnNoWhy(saidBy(sc.furnishable.why, sc.furnishable.why_code, sc.furnishable.why_params, lang, de)) : t.furnNoAnswer}</p>;
    }
    const f = sc.furnishable;
    return <>
      <SplitBar label={t.furnBar} parts={[{ id: "yes", label: t.fits, value: f.yes, colour: MEASURE_RAMP[9] }, { id: "maybe", label: t.maybe, value: f.maybe, colour: MEASURE_RAMP[5] }, { id: "none", label: t.none, value: f.none, colour: MEASURE_RAMP[0] }]} />
      <p className="mix-quiet">{t.furnText}</p>
    </>;
  }
  if (id === "shape") return <p className="mix-quiet">{t.shapeText}</p>;
  const nCol = (o.supports?.served?.length ?? 0) + (o.supports?.unserved?.length ?? 0) + (o.supports?.awkward?.length ?? 0);
  return <>
    {nCol ? <table className="st-table"><tbody>
      <tr><td>{t.colsCarry}</td><td className="num">{t.ofN(o.supports!.served!.length, nCol)}</td></tr>
      {o.supports?.awkward?.length ? <tr><td>{t.colsAwkward}</td><td className="num">{o.supports.awkward.length}</td></tr> : null}
    </tbody></table> : null}
    <p className="mix-quiet">{t.structText}</p>
  </>;
}

export function RightPanel({ structHint, options, shown, types, pick, view, onPeek, onPick, sortBy, onSort, scores, changed, running, go, measure, onMeasure, onHot, range, setRange }: {
  /** Why no option has a structure value (the building is larger than the structure model takes), for the card and the grey cells. */
  structHint?: string;
  options: MixOption[] | null; shown: number; types: ApartmentType[]; pick: number;
  /** The option on the canvas: the row under the pointer while there is one, else the picked one. */
  view: number; onPeek: (i: number | null) => void; onPick: (i: number) => void; sortBy: string; onSort: (k: string) => void;
  scores: Scores | null; changed: boolean; running: boolean; go?: ReactNode; measure: Measure | null; onMeasure: (m: Measure | null) => void; onHot?: (t: string | null) => void;
  range: MeasureRange | null; setRange: (r: MeasureRange | null) => void;
}) {
  const t = useTexts(T), { num, lang } = useNumbers(), off = offWhy(scores, lang);
  if (!options) return (
    <>
      {go}
      <Section title={t.result}>
        <p className="mix-quiet">{running ? t.resWorking : changed ? t.resChanged : t.resEmpty}</p>
      </Section>
    </>
  );
  if (!options.length) return <>{go}<Section title={t.result}><p className="mix-quiet">{t.resNone}</p></Section></>;
  const o = options[view] ?? options[0];
  const units = o.floors.flatMap((f: any) => f.units);
  const avg = units.reduce((a: number, u: any) => a + u.area, 0) / Math.max(1, units.length);
  const total = scores?.byIndex.get(view)?.total;
  const all = rowsOf(options, types, scores, shown, pick, { t, num, lang }, structHint);
  // the range picked on the measure's card brushes the list: only the options with a value in it stay
  const rows = range && measure ? all.filter((r) => inRange(measureOf(measure, options[Number(r.id)], scores?.byIndex.get(Number(r.id)), types), range)) : all;
  return (
    <>
      {go}
      <Section fold title={t.optOnCanvas} summary={t.optSummary(units.length, total != null ? num(total, 2) : null)} note={t.optNote(units.length, num(avg, 1), total != null ? num(total, 2) : null)}>
        <Measures options={options} pick={view} types={types} scores={scores} on={measure} setOn={onMeasure} onHot={onHot} range={range} setRange={setRange} structHint={structHint} />
      </Section>
      <Section fold summary={t.noOnCanvas(view + 1)} title={rows.length < all.length ? t.inRange(rows.length, options.length) : t.ranked(options.length)} note={scores?.state === "asking" ? t.scoresComing : undefined}>
          {/* every option; only this list scrolls (ui's st-side-fill), the option on the canvas stays above it */}
          <div className="st-side-fill">
          <RankTable look="focus" ramp="high" columns={rankCols(t)} rows={rows} sort={sortBy} onSort={onSort} sortRow selected={String(pick)} onPick={(id) => onPick(Number(id))} onHover={(id) => onPeek(id === null ? null : Number(id))} lead={t.colLead} />
          <p className="mix-quiet" style={{ marginTop: 6, fontSize: 11.5 }}>{t.rampNote}</p>
          {off ? <p className="mix-quiet" style={{ marginTop: 8 }}>{t.offNote(off)}</p> : null}
          </div>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- the picked measure on the canvas
// The picked measure, shown on the canvas. Mix: the type colours as always (they are the mix). Furnishable: each
// apartment by its verdict, fits deep orange, maybe mid, none pale (deep orange is high, as in the table). Shape: each
// apartment by its own value, the weakest ringed. Structure: apartments clear, the slab load under them (load.ts) and
// the columns with their state from the engine (carries a wall or not).
const NEUTRAL = "color-mix(in srgb, var(--st-ink) 9%, transparent)";
export function paintOf(m: Measure | null, sc: StudioScore | undefined, o: MixOption | null, { t, num, lang }: Words): Paint | undefined {
  if (!o || !m || m === "mix") return undefined;
  if (m === "furn") {
    if (!sc || !sc.furnishable.available) return undefined;
    const f = sc.furnishable, v = new Map((f.not_yes ?? []).map((x) => [`${x.storey}:${x.unit}`, x.verdict]));
    const verdict = (s: number, u: any) => v.get(`${s}:${u.id}`) ?? "yes";
    const fill = (x: string) => (x === "yes" ? MEASURE_RAMP[9] : x === "maybe" ? MEASURE_RAMP[5] : MEASURE_RAMP[0]);
    return {
      unit: (s, u) => ({ fill: fill(verdict(s, u)) }),
      tag: (s, units) => { const n = { yes: 0, maybe: 0, none: 0 } as Record<string, number>; for (const u of units) { const x = verdict(s, u); n[x === "yes" || x === "maybe" ? x : "none"]++; } return t.tagFurn(n.yes, n.maybe, n.none); },
    };
  }
  if (m === "shape") {
    // every apartment by its own shape value (stc's by_unit) on the measure ramp, deep orange the best; the weakest ringed
    const w = sc?.shape?.weakest, by = new Map((sc?.shape?.by_unit ?? []).map((x) => [`${x.storey}:${x.unit}`, x.value]));
    const fill = (v: number | undefined) => (typeof v === "number" ? MEASURE_RAMP[Math.max(0, Math.min(9, Math.floor(v * 10)))] : NEUTRAL);
    return {
      unit: (s, u) => ({ fill: fill(by.get(`${s}:${u.id}`)), mark: !!(w && w.storey === s && w.unit === u.id) }),
      tag: (s) => (w && w.storey === s ? t.tagWeak(aptType(w.type, lang), num(w.value * 100)) : ""),
    };
  }
  // structure: the apartments clear, so the slab load under them (App asks the structure service) and the columns read
  const sp = o.supports, n = sp.served.length + sp.unserved.length + sp.awkward.length;
  return { unit: () => ({ fill: "none" }), tag: () => (n ? t.tagCols(sp.served.length, n) : t.tagNoCols) };
}
