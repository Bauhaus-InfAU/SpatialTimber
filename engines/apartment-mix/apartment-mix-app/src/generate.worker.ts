import { buildRankedCatalog, restoreCatalog } from "./catalog";
import type { CatalogInputs, CatalogSnapshot, GenerateProgress } from "./catalog";
import type { Combination } from "./combinations";
import { buildExport } from "./exportLayouts";
import type { Selection } from "./variants";

/**
 * Generate, off the main thread: place and rank every candidate, reporting
 * progress, and hand the finished catalog back as plain data.
 */
export type GenerateRequest =
  | { job: "generate"; inputs: CatalogInputs; combos: Combination[]; coreCount: number }
  | { job: "export"; inputs: CatalogInputs; snapshot: CatalogSnapshot; selection: Selection };
export type GenerateMessage =
  | { type: "progress"; progress: GenerateProgress }
  | { type: "done"; snapshot: CatalogSnapshot }
  | { type: "exported"; json: string }
  | { type: "error"; message: string };

const ctx = self as unknown as { postMessage(m: GenerateMessage): void; onmessage: ((e: MessageEvent<GenerateRequest>) => void) | null };

ctx.onmessage = (e) => {
  const req = e.data;
  try {
    if (req.job === "export") {
      const cat = restoreCatalog(req.inputs, req.snapshot);
      const doc = buildExport(cat, req.selection, (done, total) =>
        ctx.postMessage({ type: "progress", progress: { stage: "Exporting plans", fraction: done / Math.max(1, total) } }),
      );
      ctx.postMessage({ type: "exported", json: JSON.stringify(doc) });
      return;
    }
    const cat = buildRankedCatalog(req.inputs, req.combos, req.coreCount, (progress) => ctx.postMessage({ type: "progress", progress }));
    ctx.postMessage({ type: "done", snapshot: cat.snapshot() });
  } catch (err) {
    ctx.postMessage({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
