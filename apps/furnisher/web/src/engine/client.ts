// How the page asks the engine. With the app's server (the fair machine, `npm run dev`), every request goes to
// /api/furnish, which runs the pinned engine (engines/furnisher, furnisher-8b81e91) unchanged. Without a server (the
// published preview) the same engine, bundled for the browser from the same commit, runs in a Web Worker (worker.ts;
// 52 of 52 archive apartments equal to the studio, tools/check_browser_engine.mjs). Latest request wins: an answer to
// a request that was overtaken while the engine worked is dropped, and only the newest waiting request is sent next.
// The Furnishing rules panel's own rules (a changed library, placement order, fallbacks or weights) always run in the
// worker, through the engine's furnish(request, rules) (browser build: the app interface of 0f0601a, setup/repos.lock.json browser_pin, with the set's changes 8130eaf..8b81e91 on top):
// the server's CLI (8b81e91, the studio's set) takes only the pinned ones. Without rules both answer the same. The worker also gives the pinned rules to the panel (`defaults`).
import type { Answer, Pt, Request, Rules, RunRules } from "./types";
type Shape = { furnitureName: string; bbox: Pt[]; smallBbox: Pt[] };
export type CheckInput = { room: { name: string; polygon: Pt[] }; doors?: Pt[]; piece: Shape; others?: Shape[] };
export type CheckResult = { ok: boolean; violations: { code: string; other?: number; door?: number }[] };

export const ENGINE_ID = "furnisher-8b81e91";
export type Where = "server" | "browser";
type Done = (a: Answer, ms: number) => void;
type Run = (req: Request, rules?: RunRules) => Promise<{ answer: Answer; ms: number }>;

async function serverAvailable(): Promise<boolean> {
  try {
    const r = await fetch("/api/health", { cache: "no-store" });
    if (!r.ok) return false;
    const h = await r.json();
    return h?.ok === true && h?.app === "furnisher";
  } catch { return false; }
}

function serverRun(): Run {
  return async (req) => {
    const r = await fetch("/api/furnish", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(req) });
    const j = await r.json().catch(() => ({ error: `the server answered ${r.status}` }));
    if (!r.ok || j.error) throw new Error(j.error || `the server answered ${r.status}`);
    return j;
  };
}

function makeWorker() {
  const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const pending = new Map<number, (v: { out: unknown; ms: number }) => void>();
  let n = 0;
  w.onmessage = (e: MessageEvent<{ id: number; out: unknown; ms: number }>) => { const p = pending.get(e.data.id); pending.delete(e.data.id); p?.(e.data); };
  const ask = (msg: object) => new Promise<{ out: unknown; ms: number }>((ok) => { const id = ++n; pending.set(id, ok); w.postMessage({ id, ...msg }); });
  return {
    run: (async (req, rules) => { const r = await ask({ req, rules }); return { answer: r.out as Answer, ms: r.ms }; }) as Run,
    defaults: async () => (await ask({ defaults: true })).out as Rules,
    check: async (input: CheckInput) => (await ask({ check: input })).out as CheckResult,
  };
}

export class Engine {
  where: Where | null = null;
  private run: Run | null = null;
  private seq = 0;
  private busy = false;
  private waiting: { id: number; req: Request; rules?: RunRules; done: Done } | null = null;
  private worker = makeWorker();
  /** The pinned rules: the furniture library, the placement order and the fallback rules of furnisher-8b81e91. */
  defaults(): Promise<Rules> { return this.worker.defaults(); }
  /** The engine's own rules for a piece placed by hand (checkPlacement), always in the worker. */
  check(input: CheckInput): Promise<CheckResult> { return this.worker.check(input); }
  onBusy: (busy: boolean) => void = () => {};
  onError: (msg: string | null) => void = () => {};
  ready: Promise<Where>;
  constructor() {
    this.ready = serverAvailable().then((s) => {
      this.where = s ? "server" : "browser";
      this.run = s ? serverRun() : this.worker.run;
      this.next();
      return this.where;
    });
  }
  furnish(req: Request, done: Done, rules?: RunRules) { this.waiting = { id: ++this.seq, req, rules, done }; this.next(); }
  private async next() {
    if (this.busy || !this.run) return;
    const job = this.waiting; this.waiting = null;
    if (!job) { this.onBusy(false); return; }
    this.busy = true; this.onBusy(true);
    try {
      const { answer, ms } = job.rules ? await this.worker.run(job.req, job.rules) : await this.run(job.req);
      if (job.id === this.seq) { this.onError(null); job.done(answer, ms); }
    } catch (e) {
      if (job.id === this.seq) this.onError(e instanceof Error ? e.message : String(e));
    }
    this.busy = false;
    this.next();
  }
}
