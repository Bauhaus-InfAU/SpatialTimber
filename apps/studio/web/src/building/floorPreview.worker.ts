// The second worker of a Floor run (building/floorPreview.ts): it places, on request, the candidate the generator is
// placing at that moment, for the plan. The generator's own worker is not touched and gets nothing from this one.
//   {id, start: PreviewRequest} -> {id, total, lastOf}         {id, show: n} -> {id, cand}
import { candidateOf, previewJob } from "./floorPreview";
import type { Candidate, PreviewJob, PreviewRequest } from "./floorPreview";

export type PreviewAsk = { id: number; start?: PreviewRequest; show?: number };
export type PreviewAnswer = { id: number; total?: number; lastOf?: number[]; cand?: Candidate | null; error?: string };

let job: { id: number; j: PreviewJob } | null = null;
const post = (m: PreviewAnswer) => (self as unknown as { postMessage(m: PreviewAnswer): void }).postMessage(m);

self.onmessage = (e: MessageEvent<PreviewAsk>) => {
  const { id, start, show } = e.data;
  try {
    if (start) {
      const j = previewJob(start);
      job = j ? { id, j } : null;
      post({ id, total: j?.total ?? 0, lastOf: j?.lastOf ?? [] });
    } else if (show !== undefined) {
      post({ id, cand: job && job.id === id ? candidateOf(job.j, show) : null });
    }
  } catch (err) {
    post({ id, cand: null, error: err instanceof Error ? err.message : String(err) });
  }
};
