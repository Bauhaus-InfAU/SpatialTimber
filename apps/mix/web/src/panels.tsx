// The two panels. Left (what goes in): 1 · Building (the preset tiles and the layer cards Outline, Cores, Supports,
// closed by default with a summary, open when selected) and 2 · Target mix (the studio's editor from ui, fed by the
// engine). Right (what comes out): the reached mix against the target, the option on the canvas, the ranked options.
import type { ReactNode } from "react";
import { MEASURE_RAMP, MixEditor, PerformanceCard, RankTable, Section, betterShare, capacityOf, inRange } from "@spatialtimber/ui";
import type { MeasureRange } from "@spatialtimber/ui";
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
  const { b, closed, running } = p;
  const nCore = b.cores.length, nCol = b.columns.length;
  return (
    <>
      <Section fold title="1 · Building" summary={closed ? "outline not closed" : `${nCore} core${nCore === 1 ? "" : "s"} · ${nCol || "no"} columns`} tag={closed ? "outline not closed" : `${nCore} core${nCore === 1 ? "" : "s"} · ${nCol || "no"} columns`}>
        {p.building}
      </Section>
      <Section fold title="2 · Target mix" summary={`${p.program.floors} storeys${p.plan ? ` · ${p.plan.units} apartments` : ""}`} tag={`${p.program.floors} storeys`}>
        <MixEditor mixRow types={p.types} onTypes={p.onTypes} balance={balanceShares} rebalance={rebalanceShares}
          program={p.program} onProgram={p.onProgram} limits={{ floors: [1, 6], perCore: [1, 12] }}
          capacity={p.plan && !closed ? capacityOf(p.plan.foot, p.program.floors, p.plan.net, p.plan.units) : null} capacityEmpty="Draw the outline: the capacity follows from its roof."
          counts={p.plan?.counts} disabled={running} note={running ? "Generating: the mix waits." : undefined} onReset={p.onMixReset} />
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

function MixBars({ types, floors, onHot }: { types: ApartmentType[]; floors: any[]; onHot?: (t: string | null) => void }) {
  // One bar per type: the reached share in the type colour, a tick at the target, the reached share and the count.
  const n = countOf(floors), total = Object.values(n).reduce((a, v) => a + v, 0), sh = sharesOf(types);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {TYPES.map((t) => {
        const reached = total ? ((n[t] ?? 0) / total) * 100 : 0;
        return (
          <div key={t} data-t={t} onMouseEnter={onHot ? () => onHot(t) : undefined} onMouseLeave={onHot ? () => onHot(null) : undefined} style={{ display: "grid", gridTemplateColumns: "28px 1fr 92px", gap: 10, alignItems: "center", cursor: "default" }}>
            <span style={{ font: "700 13px var(--st-sans)", color: "var(--st-ink)" }}>{t}</span>
            <span style={{ position: "relative" }} title={`target ${(sh[t] ?? 0).toFixed(0)} %`}>
              <span className="st-bar" style={{ width: "auto" }}><i style={{ width: `${reached}%`, background: typeVar(t) }} /></span>
              <span style={{ position: "absolute", top: -3, bottom: -3, left: `calc(${sh[t] ?? 0}% - 1px)`, width: 2, background: "var(--st-ink)" }} />
            </span>
            <span className="st-blocks-text" style={{ textAlign: "right" }}>{reached.toFixed(0)} % · <b>{n[t] ?? 0}</b> apts</span>
          </div>
        );
      })}
    </div>
  );
}

// The options ranked as the studio ranks its floor plans: all, mix, furn., shape, struct., each a ramp from pale (lowest
// of this list) to deep orange (highest); sort by one tap. Furn., shape and struct. come from this app's scores route when
// it answers; without it they say not available and "all" falls back to the mix match.
export const RANK_COLS: RankColumn[] = [
  { key: "all", label: "all", title: "The total: furnishable 60, shape 25, structure 15" },
  { key: "mix", label: "mix", title: "How close the mix came to the target, 100 = exact" },
  { key: "furn", label: "furn.", title: "Apartments with a furnished interior in the archive" },
  { key: "shape", label: "shape", title: "Compact, few corners, facade per room, depth" },
  { key: "struct", label: "struct.", title: "Structure surrogate on the bare subdivision" },
];
export type Scores = { state: "asking" | "done" | "off"; why?: string; byIndex: Map<number, StudioScore> };
export function rowsOf(options: MixOption[], types: ApartmentType[], scores: Scores | null, shown: number, inUse: number): RankRow[] {
  const pc = (v: number | null) => (v === null ? "[n]" : (v * 100).toFixed(0));
  return options.slice(0, shown).map((o, i) => {
    const sc = scores?.byIndex.get(i);
    const furn = sc && sc.furnishable.available ? sc.furnishable.share : null, shape = sc?.shape?.value ?? null, struct = sc?.structure?.state === "done" ? sc.structure.value : null, mix = matchOf(types, o.floors);
    const off = scores?.state === "off" ? scores.why : undefined;
    return {
      id: String(i), lead: stack(countOf(o.floors)),
      values: { all: sc?.total ?? (scores?.state === "off" ? mix / 100 : null), mix, furn, shape, struct },
      text: { all: sc?.total != null ? sc.total.toFixed(2) : scores?.state === "off" ? (mix / 100).toFixed(2) : "[n]", mix: mix.toFixed(0), furn: furn === null ? "[n]" : `${(sc!.furnishable as any).yes}/${(sc!.furnishable as any).apartments}`, shape: pc(shape), struct: pc(struct) },
      titles: off ? { all: "The scores are not available: all is the mix match here", furn: `Not available: ${off}`, shape: `Not available: ${off}`, struct: `Not available: ${off}` } : sc?.structure?.state === "pending" ? { struct: "The structure run is still working" } : undefined,
    };
  });
}

// The option on the canvas, its four measures as the archive shows an interior's performance: one
// row card each (mix, furnishable, shape, structure), the value, the bar on the oat to clay ramp and how it compares with
// the other options; the picked card opens its results under it. These stay on top; only the options list scrolls.
export type Measure = "mix" | "furn" | "shape" | "struct";
const MEASURES: { id: Measure; label: string }[] = [{ id: "mix", label: "Mix match" }, { id: "furn", label: "Furnishable" }, { id: "shape", label: "Shape" }, { id: "struct", label: "Structure" }];

function measureOf(id: Measure, o: MixOption, sc: StudioScore | undefined, types: ApartmentType[]): number | null {
  if (id === "mix") return matchOf(types, o.floors) / 100;
  if (id === "furn") return sc && sc.furnishable.available ? sc.furnishable.share : null;
  if (id === "shape") return sc?.shape?.value ?? null;
  return sc?.structure?.state === "done" ? sc.structure.value : null;
}

function Measures({ options, pick, types, scores, on, setOn, onHot, range, setRange }: { options: MixOption[]; pick: number; types: ApartmentType[]; scores: Scores | null; on: Measure | null; setOn: (m: Measure | null) => void; onHot?: (t: string | null) => void; range: MeasureRange | null; setRange: (r: MeasureRange | null) => void }) {
  const o = options[pick] ?? options[0], sc = scores?.byIndex.get(pick);
  const studio = scores?.state === "off" ? `not available: ${scores.why}` : scores?.state === "asking" || !scores ? "scoring" : "not available";
  const card = (m: { id: Measure; label: string }) => {
    const v = measureOf(m.id, o, sc, types);
    const pool = options.map((x, i) => measureOf(m.id, x, scores?.byIndex.get(i), types)).filter((x): x is number => x !== null);
    const rank = betterShare(pool, v, "high");
    const pending = m.id === "struct" && sc?.structure?.state === "pending";
    const value = v === null ? (pending ? "running" : "n/a") : m.id === "furn" && sc?.furnishable.available ? `${sc.furnishable.yes} of ${sc.furnishable.apartments}` : (v * 100).toFixed(0);
    const unit = v === null || m.id === "furn" ? undefined : "/ 100";
    const compare = v === null ? (m.id === "mix" ? "" : pending ? "the structure run is working" : m.id === "struct" && sc?.structure?.why ? sc.structure.why : studio)
      : pool.length > 1 ? `better than ${Math.round((rank ?? 0) * 100)} % of the ${pool.length} options` : "the only option";
    const sel = on === m.id;
    return (
      <div key={m.id} className="mix-perf-item">
        {/* ui's range template (6596e05): the picked card opens into the measure's ramp with the options' histogram, this
            option's marker and two handles; the options list keeps only the options in the range */}
        <PerformanceCard look="row" bar="range" label={m.label} value={value} unit={unit} share={v} compare={compare} selected={sel} onClick={() => setOn(sel ? null : m.id)}
          range={{ domain: [0, 1], ramp: "measure", ticks: [{ v: 0 }, { v: 0.5 }, { v: 1 }], marker: v, markerLabel: "this option", series: [{ label: "options", values: pool }], value: range, onChange: setRange }} />
        {sel ? <div className="mix-perf-detail">{detailOf(m.id, o, sc, types, onHot)}</div> : null}
      </div>
    );
  };
  return <div className="mix-perf-list">{MEASURES.map(card)}</div>;
}

function detailOf(id: Measure, o: MixOption, sc: StudioScore | undefined, types: ApartmentType[], onHot?: (t: string | null) => void): ReactNode {
  if (id === "mix") return <MixBars types={types} floors={o.floors} onHot={onHot} />;
  if (id === "furn") {
    if (!sc || !sc.furnishable.available) return <p className="mix-quiet">Every apartment is checked against the archive of furnished interiors. {sc && !sc.furnishable.available ? sc.furnishable.why : "It has not answered."}</p>;
    const f = sc.furnishable, parts: [string, number, string][] = [["fits", f.yes, MEASURE_RAMP[9]], ["maybe", f.maybe, MEASURE_RAMP[5]], ["none", f.none, MEASURE_RAMP[0]]];
    return <>
      <div style={{ display: "flex", height: 10, borderRadius: 2, overflow: "hidden" }}>{parts.map(([k, n, c]) => <div key={k} style={{ width: `${(n / Math.max(1, f.apartments)) * 100}%`, background: c }} />)}</div>
      <div className="mix-perf-keys">{parts.map(([k, n, c]) => <span key={k}><i style={{ background: c }} />{n} {k}</span>)}</div>
      <p className="mix-quiet">For each apartment the archive is searched for a furnished interior of its type in the archive that fits its outline: fits, fits with small changes (maybe), or none.</p>
    </>;
  }
  if (id === "shape") return <p className="mix-quiet">Every apartment's outline is read: compact, few corners, a facade for each room, a sensible depth. On the plans each apartment has the colour of its own value, deep orange the best; the weakest is ringed. 100 is the best shape it knows.</p>;
  const nCol = (o.supports?.served?.length ?? 0) + (o.supports?.unserved?.length ?? 0) + (o.supports?.awkward?.length ?? 0);
  return <>
    {nCol ? <table className="st-table"><tbody>
      <tr><td>Columns carrying a wall</td><td className="num">{o.supports!.served!.length} of {nCol}</td></tr>
      {o.supports?.awkward?.length ? <tr><td>Columns in an awkward place</td><td className="num">{o.supports.awkward.length}</td></tr> : null}
    </tbody></table> : null}
    <p className="mix-quiet">The structure surrogate reads the bare subdivision of each floor over the columns: how well the walls carry the floor above. 100 is the best. On the plans each slab has the colour of its load, hatched where it is over the limit.</p>
  </>;
}

export function RightPanel({ options, shown, types, pick, onPick, sortBy, onSort, scores, changed, running, go, measure, onMeasure, onHot, range, setRange }: {
  options: MixOption[] | null; shown: number; types: ApartmentType[]; pick: number; onPick: (i: number) => void; sortBy: string; onSort: (k: string) => void;
  scores: Scores | null; changed: boolean; running: boolean; go?: ReactNode; measure: Measure | null; onMeasure: (m: Measure | null) => void; onHot?: (t: string | null) => void;
  range: MeasureRange | null; setRange: (r: MeasureRange | null) => void;
}) {
  if (!options) return (
    <>
      {go}
      <Section title="Result">
        <p className="mix-quiet">{running ? "The engine is working: the options arrive when it is done." : changed ? "The building changed. Generate to see its floor plans." : "Generate to see the floor plans for this building and mix."}</p>
      </Section>
    </>
  );
  if (!options.length) return <>{go}<Section title="Result"><p className="mix-quiet">The engine found no floor plans for this building and mix. Try fewer apartments per core or another mix.</p></Section></>;
  const o = options[pick] ?? options[0];
  const units = o.floors.flatMap((f: any) => f.units);
  const avg = units.reduce((a: number, u: any) => a + u.area, 0) / Math.max(1, units.length);
  const total = scores?.byIndex.get(pick)?.total;
  const all = rowsOf(options, types, scores, shown, pick);
  // the range picked on the measure's card brushes the list: only the options with a value in it stay
  const rows = range && measure ? all.filter((r) => inRange(measureOf(measure, options[Number(r.id)], scores?.byIndex.get(Number(r.id)), types), range)) : all;
  return (
    <>
      {go}
      <Section fold title="The option on the canvas" summary={`${units.length} apts${total != null ? ` · all ${total.toFixed(2)}` : ""}`} tag={`${units.length} apts · ${avg.toFixed(1)} m²`} note={total != null ? `All measures together: ${total.toFixed(2)} of 1` : undefined}>
        <Measures options={options} pick={pick} types={types} scores={scores} on={measure} setOn={onMeasure} onHot={onHot} range={range} setRange={setRange} />
      </Section>
      <Section fold summary={`no. ${pick + 1} on the canvas`} title={rows.length < all.length ? `${rows.length} of ${options.length} options in the range` : `${options.length} options, ranked`} tag={scores?.state === "asking" ? "scoring" : scores?.state === "off" ? "scores not available" : undefined}>
          {/* every option; only this list scrolls (ui's st-side-fill), the option on the canvas stays above it */}
          <div className="st-side-fill">
          <RankTable look="focus" ramp="high" columns={RANK_COLS} rows={rows} sort={sortBy} onSort={onSort} sortRow selected={String(pick)} onPick={(id) => onPick(Number(id))} lead="mix" />
          <p className="mix-quiet" style={{ marginTop: 6, fontSize: 11.5 }}>Deep orange is the highest of this list, pale the lowest.</p>
          {scores?.state === "off" ? <p className="mix-quiet" style={{ marginTop: 8 }}>Furnishable, shape and structure are not available ({scores.why}). The options rank by the mix match.</p> : null}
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
export function paintOf(m: Measure | null, sc: StudioScore | undefined, o: MixOption | null): Paint | undefined {
  if (!o || !m || m === "mix") return undefined;
  if (m === "furn") {
    if (!sc || !sc.furnishable.available) return undefined;
    const f = sc.furnishable, v = new Map((f.not_yes ?? []).map((x) => [`${x.storey}:${x.unit}`, x.verdict]));
    const verdict = (s: number, u: any) => v.get(`${s}:${u.id}`) ?? "yes";
    const fill = (x: string) => (x === "yes" ? MEASURE_RAMP[9] : x === "maybe" ? MEASURE_RAMP[5] : MEASURE_RAMP[0]);
    return {
      unit: (s, u) => ({ fill: fill(verdict(s, u)) }),
      tag: (s, units) => { const n = { yes: 0, maybe: 0, none: 0 } as Record<string, number>; for (const u of units) { const x = verdict(s, u); n[x === "yes" || x === "maybe" ? x : "none"]++; } return ` · ${n.yes} fit, ${n.maybe} maybe, ${n.none} none`; },
    };
  }
  if (m === "shape") {
    // every apartment by its own shape value (stc's by_unit) on the measure ramp, deep orange the best; the weakest ringed
    const w = sc?.shape?.weakest, by = new Map((sc?.shape?.by_unit ?? []).map((x) => [`${x.storey}:${x.unit}`, x.value]));
    const fill = (v: number | undefined) => (typeof v === "number" ? MEASURE_RAMP[Math.max(0, Math.min(9, Math.floor(v * 10)))] : NEUTRAL);
    return {
      unit: (s, u) => ({ fill: fill(by.get(`${s}:${u.id}`)), mark: !!(w && w.storey === s && w.unit === u.id) }),
      tag: (s) => (w && w.storey === s ? ` · weakest shape: ${w.type}, ${(w.value * 100).toFixed(0)} / 100` : ""),
    };
  }
  // structure: the apartments clear, so the slab load under them (App asks the structure service) and the columns read
  const sp = o.supports, n = sp.served.length + sp.unserved.length + sp.awkward.length;
  return { unit: () => ({ fill: "none" }), tag: () => (n ? ` · ${sp.served.length} of ${n} columns carry a wall` : " · no columns") };
}
