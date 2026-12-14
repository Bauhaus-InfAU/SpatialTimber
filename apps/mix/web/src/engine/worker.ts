// The engine in a Web Worker, so the page stays smooth while a run takes its seconds: {id, run: inputs} answers with
// {id, progress} messages and then {id, result} (or {id, error}); {id, plan: inputs} answers {id, plan} at once.
import { planBuilding, runBuilding } from "./run";
import type { BuildingInputs } from "./run";

const post = (m: object) => (self as unknown as Worker).postMessage(m);
self.onmessage = (e: MessageEvent<{ id: number; run?: BuildingInputs; plan?: BuildingInputs }>) => {
  const { id } = e.data;
  try {
    if (e.data.plan) { post({ id, plan: planBuilding(e.data.plan) }); return; }
    if (e.data.run) {
      let last = 0;
      const result = runBuilding(e.data.run, (p) => { const now = performance.now(); if (now - last > 80 || p.fraction >= 0.97) { last = now; post({ id, progress: p }); } });
      post({ id, result });
    }
  } catch (err) {
    post({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
