// The candidates on the plan while Floor generates (studio/floorTrial.ts): a second worker (building/floorPreview.worker.ts)
// started with the run's own request; every TRIAL_TICK_MS the candidate the generator is placing now is asked for, one
// request at a time. Null before the worker knows the count and whenever it fails or has nothing: the plan then shows
// the bare slab, never an error.
import { useEffect, useRef, useState } from "react";
import type { Candidate, PreviewRequest } from "../building/floorPreview";
import type { PreviewAnswer, PreviewAsk } from "../building/floorPreview.worker";
import { PLACING_END, TRIAL_TICK_MS, candidateAt, owedAfter, placedOf, trialStart, trialWith } from "../studio/floorTrial";
import type { Trial } from "../studio/floorTrial";
import type { FloorLayout } from "../building/her";

export type FloorTrial = Trial<FloorLayout>;

export function useFloorTrial(on: boolean, request: PreviewRequest, progress: { stage: string; fraction: number } | null, floors: number): FloorTrial | null {
  const [trial, setTrial] = useState<FloorTrial | null>(null);
  const live = useRef({ progress, request, floors });
  live.current = { progress, request, floors };
  useEffect(() => {
    if (!on) return;
    let worker: Worker | null = null;
    let total = 0;
    let busy = false;
    let placed = -1;
    let ticks = 0;
    let asked = 0;
    let lastOf: number[] = [];
    const shown: number[] = [];   // per floor of the recipes, the candidate the plan shows
    const end = () => {
      worker?.terminate();
      worker = null;
    };
    try {
      worker = new Worker(new URL("../building/floorPreview.worker.ts", import.meta.url), { type: "module" });
    } catch {
      return;
    }
    const id = 1;
    worker.onmessage = (e: MessageEvent<PreviewAnswer>) => {
      const m = e.data;
      if (m.id !== id) return;
      if (m.total !== undefined) {
        total = m.total;
        lastOf = m.lastOf ?? [];
        if (total > 0) setTrial(trialStart<FloorLayout>());
        else end();
        return;
      }
      busy = false;
      // a failed candidate: the floors keep what they show, the next tick asks again
      const c: Candidate | null | undefined = m.cand;
      if (c) shown[c.f] = c.n;
      if (c) setTrial((t) => trialWith(t ?? trialStart<FloorLayout>(), c, live.current.floors));
    };
    worker.onerror = () => {
      end();
      setTrial(null);
    };
    const ask: PreviewAsk = { id, start: live.current.request };
    worker.postMessage(ask);
    const tick = setInterval(() => {
      if (!worker || !total) return;
      const p = live.current.progress;
      const now = placedOf(p, total);
      if (now !== placed) {
        placed = now;
        ticks = 0;
      } else ticks++;
      // after placing, while she ranks and snaps: every floor with the candidate placed last for it
      const after = !!p && p.fraction >= PLACING_END;
      if (after) setTrial((t) => (t && !t.after ? { ...t, after: true } : t));
      const n = after ? owedAfter(lastOf, shown) : candidateAt(placed, total, ticks);
      if (busy || !n || n === asked) return;
      busy = true;
      asked = n;
      const show: PreviewAsk = { id, show: n };
      worker.postMessage(show);
    }, TRIAL_TICK_MS);
    return () => {
      clearInterval(tick);
      end();
      setTrial(null);
    };
    // one worker per run: started when the generator starts, ended when it ends
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on]);
  return on ? trial : null;
}
