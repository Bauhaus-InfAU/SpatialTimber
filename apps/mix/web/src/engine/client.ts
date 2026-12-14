// How the page asks the engine: one Web Worker runs it (worker.ts). Generate posts the building and gets the engine's
// stage and progress, then the options; Stop ends the worker (a run cannot be interrupted inside the engine) and starts a
// fresh one. A run asked while another works stops the old one first: the newest building wins.
import type { BuildingInputs, Progress, RunResult } from "./run";
import type { Candidate } from "./preview";
export type { Candidate };

type Msg = { id: number; progress?: Progress; result?: RunResult; error?: string };

export class Engine {
  private worker: Worker | null = null;
  private seq = 0;
  private current: { id: number; reject: (e: Error) => void } | null = null;

  private spawn(): Worker {
    if (!this.worker) this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    return this.worker;
  }

  /** Generate floor plans for `b`; `onProgress` gets the engine's stage and fraction 0..1. */
  run(b: BuildingInputs, onProgress?: (p: Progress) => void): Promise<RunResult> {
    if (this.current) this.stop();
    const w = this.spawn();
    const id = ++this.seq;
    return new Promise<RunResult>((resolve, reject) => {
      this.current = { id, reject };
      const on = (e: MessageEvent<Msg>) => {
        if (e.data.id !== id) return;
        if (e.data.progress) { onProgress?.(e.data.progress); return; }
        w.removeEventListener("message", on);
        if (this.current?.id === id) this.current = null;
        if (e.data.error !== undefined) reject(new Error(e.data.error));
        else resolve(e.data.result!);
      };
      w.addEventListener("message", on);
      w.postMessage({ id, run: b });
    });
  }

  /** Stop the run in progress: the worker ends and the next run starts a new one. */
  stop(): void {
    const c = this.current;
    this.current = null;
    this.worker?.terminate();
    this.worker = null;
    c?.reject(new Error("stopped"));
  }
}

/** The running animation's second worker (preview.ts): it places the candidate the engine is placing, on request.
 *  One request at a time; while one is out, newer wishes wait for the next tick. */
export class Preview {
  private worker: Worker | null = null;
  private id = 0;
  private busy = false;
  total = 0;

  start(b: BuildingInputs, onCandidate: (c: Candidate) => void): void {
    this.stop();
    const w = (this.worker = new Worker(new URL("./preview.ts", import.meta.url), { type: "module" }));
    const id = ++this.id;
    w.onmessage = (e: MessageEvent<{ id: number; total?: number; cand?: Candidate | null }>) => {
      if (e.data.id !== this.id) return;
      if (e.data.total !== undefined) { this.total = e.data.total; return; }
      this.busy = false;
      if (e.data.cand) onCandidate(e.data.cand);
    };
    this.busy = false; this.total = 0;
    w.postMessage({ id, start: b });
  }

  /** Ask for the candidate the engine has just placed (`done` of `total`). Ignored while a request is out. */
  want(done: number): void {
    if (!this.worker || this.busy || !this.total) return;
    this.busy = true;
    this.worker.postMessage({ id: this.id, show: done });
  }

  stop(): void { this.worker?.terminate(); this.worker = null; this.busy = false; this.total = 0; this.id++; }
}
