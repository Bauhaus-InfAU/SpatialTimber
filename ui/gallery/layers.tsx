// Layer sections and the ranked options, as the Mix uses them (values as the studio scores them).
import { useState } from "react";
import { LayerChoice, LayerNote, LayerRow, LayerSection, LayerStepper, RankTable, TYPE_COLOUR } from "../src/index";
import type { RankColumn, RankRow } from "../src/index";

export function LayersDemo() {
  const [sel, setSel] = useState<string | null>("cores");
  const [cores, setCores] = useState(2);
  const [type, setType] = useState<"1" | "2">("1");
  const [w, setW] = useState(5);
  const [d, setD] = useState(6.25);
  const [span, setSpan] = useState(6.25);
  const pick = (l: string) => (on: boolean) => setSel(on ? l : null);
  return (
    <div style={{ width: 320 }}>
      <LayerSection name="Outline" set selected={sel === "outline"} onSelect={pick("outline")} help="Drag a corner or a side on the plan; double-click a side for a new corner.">
        <LayerRow label="Size">40.00 × 12.50 m</LayerRow>
      </LayerSection>
      <LayerSection name="Cores" set selected={sel === "cores"} onSelect={pick("cores")} onPlace={() => {}} hand="1 moved by hand">
        <LayerRow label="Count"><LayerStepper label="Cores" value={cores} onChange={setCores} min={1} max={4} /></LayerRow>
        <LayerRow label="Placement">one long facade, evenly</LayerRow>
        <LayerRow label="Type"><LayerChoice label="Core type" value={type} onPick={setType} options={[{ id: "1", label: "1", title: "Type 1 · stair round the lift, 5.00 × 6.25 m" }, { id: "2", label: "2", title: "Type 2 · lift, hall, straight stair, 5.63 × 3.13 m" }]} /></LayerRow>
        <LayerRow label="Width"><LayerStepper label="Core width" value={w} shown={`${w.toFixed(2)} m`} onChange={setW} step={0.625} min={2.5} max={10} /></LayerRow>
        <LayerRow label="Depth"><LayerStepper label="Core depth" value={d} shown={`${d.toFixed(2)} m`} onChange={setD} step={0.625} min={2.5} max={10} /></LayerRow>
        {cores > 3 ? <LayerNote>3 of {cores} placed: no room for more.</LayerNote> : null}
      </LayerSection>
      <LayerSection name="Supports" selected={sel === "supports"} onSelect={pick("supports")} onPlace={() => {}} onClear={() => {}}>
        <LayerRow label="Max. span"><LayerStepper label="Max. span" value={span} shown={`${span.toFixed(2)} m`} onChange={setSpan} step={0.625} min={3.125} max={8.75} /></LayerRow>
        <LayerRow label="Columns">14</LayerRow>
      </LayerSection>
      <LayerSection name="Walls" off />
      <LayerSection name="General (long labels wrap, never cut)">
        <LayerRow label="Gross floor area, 3 storeys">1,195 m²</LayerRow>
        <LayerRow label="For apartments (less cores, corridor)">≈ 893 m²</LayerRow>
        <LayerRow label="Supports over 6.25 m apart">3 of 16</LayerRow>
        <LayerRow label="Bruttogrundfläche, 3 Geschosse">1.195 m²</LayerRow>
      </LayerSection>
    </div>
  );
}

const COLS: RankColumn[] = [
  { key: "all", label: "all", title: "The studio's total: furnishable 60, shape 25, structure 15" },
  { key: "mix", label: "mix", title: "How close the mix came to the target, 100 = exact" },
  { key: "furn", label: "furn.", title: "Apartments with a furnished interior in the archive" },
  { key: "shape", label: "shape", title: "Compact, few corners, facade per room, depth" },
  { key: "struct", label: "struct.", title: "Structure surrogate on the bare subdivision" },
];
const RAW: [number | null, number, number | null, string, number | null, number | null][] = [
  [0.71, 94, 0.83, "10/12", 0.62, 0.58], [0.66, 88, 0.75, "9/12", 0.66, 0.41], [0.64, 97, 0.67, "8/12", 0.58, 0.63],
  [0.59, 91, 0.58, "7/12", 0.71, null], [0.52, 79, 0.5, "6/12", 0.49, 0.55], [null, 85, null, "", 0.44, null],
];
const MIXES = [[2, 4, 4, 2, 0], [3, 3, 4, 1, 1], [2, 5, 3, 2, 0], [1, 4, 5, 2, 0], [4, 3, 3, 1, 1], [2, 3, 4, 3, 0]];
const bar = (m: number[]) => { const t = m.reduce((a, v) => a + v, 0); return <span style={{ display: "flex", height: 10, borderRadius: 2, overflow: "hidden" }}>{m.map((v, i) => <span key={i} style={{ width: `${(v / t) * 100}%`, background: (TYPE_COLOUR as Record<string, string>)[`${i + 1}r`] }} />)}</span>; };
const ROWS: RankRow[] = RAW.map(([all, mix, furn, ft, shape, struct], i) => ({
  id: `o${i}`, values: { all, mix, furn, shape, struct }, lead: bar(MIXES[i]), inUse: i === 1,
  text: { mix: mix.toFixed(0), furn: furn === null ? "[n]" : ft, shape: shape === null ? "[n]" : (shape * 100).toFixed(0), struct: struct === null ? "[n]" : (struct * 100).toFixed(0) },
}));

const MIX_ROWS: RankRow[] = ROWS.map((r) => ({ ...r, inUse: false }));
const STUDIO_ROWS: RankRow[] = ROWS.map((r, i) => ({ ...r, inUse: i === 3 }));

export function RankDemo() {
  const [sort, setSort] = useState("all");
  const [sel, setSel] = useState<string | null>("o0");
  const [pick, setPick] = useState<string | null>(null);
  return (
    <div style={{ width: 380 }}>
      <RankTable columns={COLS} rows={ROWS} sort={sort} onSort={setSort} sortRow selected={sel} onPick={setSel} lead="mix" limit={5}
        action={() => <button type="button" className="st-btn st-btn--sm st-btn--primary">Use</button>} />
      <p className="st-rank-more" style={{ margin: "12px 0 4px" }}>look="focus" ramp="high" (the Mix)</p>
      <RankTable look="focus" ramp="high" columns={COLS} rows={MIX_ROWS} sort={sort} onSort={setSort} selected={sel} onPick={setSel} lead="mix" limit={5} />
      <p className="st-rank-more" style={{ margin: "12px 0 4px" }}>look="focus" pinUse, a row in use (the studio's Options): click a row to pick it, again to let go</p>
      <RankTable look="focus" ramp="high" pinUse columns={COLS} rows={STUDIO_ROWS} sort={sort} onSort={setSort} selected={pick} onPick={(id) => setPick(pick === id ? null : id)} lead="mix" limit={5}
        action={() => <button type="button" className="st-btn st-btn--sm st-btn--primary">Apply</button>} />
    </div>
  );
}
