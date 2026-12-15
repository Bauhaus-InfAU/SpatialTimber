// One behaviour for every panel (2026-12-15): sections that fold with a summary, fold rows and value rows in one box,
// the one selected mark (a clay stripe and the title in clay), a measure that lets go on a second click.
import { useState } from "react";
import { FoldRow, Icon, MixEditor, PerformanceCard, Section, ValueRow, capacityOf } from "../src/index";
import type { MixProgram, MixType } from "../src/index";

const TYPES: MixType[] = [
  { id: "1r", name: "1r", share: 30, minArea: 28, maxArea: 40, targetArea: 34, locked: false },
  { id: "2r", name: "2r", share: 30, minArea: 45, maxArea: 60, targetArea: 54, locked: false },
  { id: "3r", name: "3r", share: 10, minArea: 60, maxArea: 80, targetArea: 72, locked: false },
  { id: "4r", name: "4r", share: 20, minArea: 80, maxArea: 100, targetArea: 92, locked: false },
  { id: "5r", name: "5r", share: 10, minArea: 95, maxArea: 115, targetArea: 104, locked: false },
] as MixType[];

export function PanelDemo() {
  const [edit, setEdit] = useState<string | null>("Outline");
  const [types, setTypes] = useState(TYPES);
  const [prog, setProg] = useState<MixProgram>({ floors: 3, apartmentsPerCore: 4, corridorWidth: 1.5 });
  const [measure, setMeasure] = useState<string | null>("Shape");
  const rows: [string, string, string[]][] = [
    ["Outline", "40.00 × 13.75 m", ["Size 40.00 × 13.75 m", "Footprint 550 m²"]],
    ["Cores", "2 · stair round lift", ["Count 2", "Size 5.00 × 6.25 m"]],
    ["Supports", "18 columns · 6.25 m span", ["Columns 18"]],
  ];
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 320px) minmax(0, 340px)", gap: 32, alignItems: "start" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <Section title="1 · Building" fold summary="40 × 13.75 · 2 cores">
          <div className="st-rows">
            {rows.map(([t, sum, lines]) => (
              <FoldRow key={t} title={t} summary={sum} summaryOpen="editing on the plan" open={edit === t} selected={edit === t} onOpen={(o) => setEdit(o ? t : null)}>
                {lines.map((l) => <span key={l}>{l}</span>)}
              </FoldRow>
            ))}
            <ValueRow label="Site"><span style={{ font: "600 13px var(--st-sans)" }}>Berlin, Lindenstraße</span></ValueRow>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
            <button type="button" className="st-btn st-btn--panel st-btn--sm"><Icon name="layers" />Set in 3D</button>
            <button type="button" className="st-btn st-btn--panel st-btn--sm"><Icon name="swap" />Pick another building</button>
            <button type="button" className="st-btn st-btn--panel st-btn--sm"><Icon name="plus" />Add</button>
          </div>
        </Section>
        <Section title="2 · Target mix" fold summary={`${prog.floors} storeys · ${types.length} types`}>
          <MixEditor mixRow types={types} onTypes={setTypes} program={prog} onProgram={(p) => setProg((o) => ({ ...o, ...p }))} capacity={capacityOf(550, prog.floors, 776, 21)} />
        </Section>
        <Section title="Value rows" fold defaultOpen={false} summary="a control each, never folding">
          <div className="st-rows">
            <ValueRow label="Seed"><span style={{ font: "500 13px var(--st-mono)" }}>42</span></ValueRow>
          </div>
        </Section>
      </div>
      <Section title="The option on the canvas" fold note="21 apartments · 63.3 m² on average. Pick a measure to colour the plan." summary={measure ? `coloured by ${measure.toLowerCase()}` : "all 0.92"}>
        <div className="st-rows">
          {[["Mix match", 0.97], ["Furnishable", 0.95], ["Shape", 0.97], ["Structure", 0.61]].map(([n, v]) => (
            <PerformanceCard key={n as string} look="row" label={n as string} value={(v as number).toFixed(2)} share={v as number} selected={measure === n}
              compare={measure === n ? "Click again to let go." : undefined} onClick={() => setMeasure(measure === n ? null : (n as string))} />
          ))}
        </div>
      </Section>
    </div>
  );
}
