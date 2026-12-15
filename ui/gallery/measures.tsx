// The performance measures, live: pick a line to draw it on the plan.
import { useState } from "react";
import { Icon, PerformanceCard, PERFORMANCE_MEASURES, AccessGraph } from "../src/index";

const C: Record<string, { value: string; unit?: string; share: number | null; compare: string; bar?: "solid" | "steps" | "share"; steps?: number; step?: number }> = {
  furniture: { value: "94.9", share: 0.24, compare: "better than 24 % of 4r" },
  efficiency: { value: "87", unit: "% rooms", share: 0.51, compare: "better than 51 % of 4r" },
  daylight: { value: "84", unit: "% daylit", share: 0.28, compare: "better than 28 % of 4r" },
  windows: { value: "0.66", unit: "per 10 m²", share: 0.64, compare: "better than 64 % of 4r" },
  walkthrough: { value: "1", unit: "room", share: null, compare: "better than 87 % of 4r", bar: "steps", steps: 8, step: 1 },
  kitchen: { value: "open", share: 0.93, compare: "like 93 % of 4r", bar: "share" },
  wet: { value: "1 of 2", share: 0.77, compare: "better than 77 % of 4r" },
  shafts: { value: "2", unit: "shafts", share: null, compare: "better than 18 % of 4r", bar: "steps", steps: 4, step: 1 },
};

export function MeasuresDemo() {
  const [sel, setSel] = useState<string | null>("daylight");
  return (
    <div style={{ display: "flex", gap: 40, alignItems: "flex-start", flexWrap: "wrap" }}>
      <div style={{ width: 380, display: "flex", flexDirection: "column" }}>
        {PERFORMANCE_MEASURES.map((m) => { const c = C[m.id]; return <PerformanceCard key={m.id} look="row" label={m.label} value={c.value} unit={c.unit} share={c.share} compare={c.compare} bar={c.bar ?? "solid"} steps={c.steps} step={c.step} selected={sel === m.id} onClick={() => setSel(sel === m.id ? null : m.id)} action={<button type="button" aria-label={`About ${m.label}`} title={`About ${m.label}`} onClick={() => {}}><Icon name="info" /></button>} />; })}
      </div>
      <div className="st-card"><AccessGraph root={{ label: "Entrance", group: "entrance", children: [{ label: "Hall", group: "corridor", children: [{ label: "Living", group: "living", crossed: true, children: [{ label: "Kitchen", group: "open-kitchen" }, { label: "Bath", group: "bathroom", walk: true }] }, { label: "WC", group: "wc" }, { label: "Child", group: "children" }, { label: "Bedroom", group: "bedroom" }] }] }} /></div>
    </div>
  );
}
