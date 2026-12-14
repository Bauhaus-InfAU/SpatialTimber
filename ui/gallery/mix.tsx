// The target mix editor with a stand-in for the engine's balancing (the apps pass the apartment mix engine's own).
import { useState } from "react";
import { MixEditor, capacityOf } from "../src/index";
import type { MixProgram, MixType } from "../src/index";

const START: MixType[] = [
  { id: "1r", name: "1r", share: 15, minArea: 30, targetArea: 38, maxArea: 45 },
  { id: "2r", name: "2r", share: 30, minArea: 45, targetArea: 55, maxArea: 65 },
  { id: "3r", name: "3r", share: 30, locked: true, minArea: 65, targetArea: 75, maxArea: 85 },
  { id: "4r", name: "4r", share: 20, minArea: 85, targetArea: 95, maxArea: 110 },
  { id: "5r", name: "5r", share: 5, minArea: 105, targetArea: 118, maxArea: 130 },
];
// stand-in only: scale the unlocked shares so the sum is 100
const balance = <T extends MixType>(ts: T[]): T[] => {
  const fixed = ts.filter((t) => t.locked).reduce((a, t) => a + t.share, 0), free = ts.filter((t) => !t.locked).reduce((a, t) => a + t.share, 0);
  const f = free > 0 ? Math.max(0, 100 - fixed) / free : 0;
  return ts.map((t) => (t.locked ? t : { ...t, share: Math.round(t.share * f * 10) / 10 }));
};

export function MixDemo() {
  const [types, setTypes] = useState(START);
  const [prog, setProg] = useState<MixProgram>({ floors: 5, apartmentsPerCore: 6, corridorWidth: 1.5 });
  const [div, setDiv] = useState(false);
  const roof = 640, net = roof * prog.floors * 0.78;
  const avg = types.reduce((a, t) => a + (t.share / 100) * t.targetArea, 0) || 1, units = Math.round(net / avg);
  const counts = Object.fromEntries(types.map((t) => [t.id, { count: Math.round((units * t.share) / 100), size: t.targetArea }]));
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 380px) minmax(0, 380px)", gap: 32, alignItems: "start" }}>
      <MixEditor types={types} onTypes={setTypes} balance={balance} program={prog} onProgram={(p) => setProg((o) => ({ ...o, ...p }))}
        capacity={capacityOf(roof, prog.floors, net, units)} counts={counts} drawn={{ "2r": [52, 58.5], "3r": [71], "4r": [99] }}
        diversify={div} onDiversify={setDiv} onAddType={() => {}} onRemoveType={(id) => setTypes((ts) => ts.filter((t) => t.id !== id))} onReset={() => setTypes(START)} />
      <MixEditor types={START} onTypes={() => {}} capacity={null} disabled note="The engine runs: the mix is held until it is done." />
    </div>
  );
}
