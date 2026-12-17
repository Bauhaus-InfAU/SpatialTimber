// The server's app routes (server/app.py): one session in memory, the outline, its runs and their designs.
import type { EditOutline, ServerText } from "@spatialtimber/ui";
import type { Furniture, MeasureDetail, Plan, Row } from "./archiveParts";

export type Mode = "raw" | "processed";
export interface Version {
  valid: boolean; why: string | null; why_say?: ServerText | null; why_says?: ServerText[]; plan: Plan | null;
  furniture?: Furniture | null; row?: Row | null; rank?: number[] | null; score?: number | null; complies?: boolean;
  failing?: string[]; seconds?: number; furnish_s?: number | null; detail?: MeasureDetail | null;
}
export interface Design {
  n: number; run: number; type: string; seed: string; stage: "processing" | "done"; sample_s: number; t: number; v: number;
  raw: Version | null; processed: Version | null;
}
export interface Run {
  id: number; rooms: number; type: string; designs: number; stop_after_valid: number | null;
  state: "starting" | "running" | "done" | "stopped" | "failed"; drawn: number; valid: number; valid_raw: number;
  started: number; ended: number | null; seconds: number; error: string | null; error_say?: ServerText | null; v: number; stop?: boolean;
}
export interface View {
  v: number; gen: number; outline: EditOutline | null; runs: Run[]; designs: Design[];
  drawing: { n: number; run: number; since: number } | null; error: string | null; worker: string; model: string;
}
export interface ArchiveRows { from: string | null; state?: "ready" | "stale" | "missing"; rows: Row[] }

async function call<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    // the server's sentence: its English as ever, and its code and values beside it when it has one (the page says it in German)
    const e = new Error(j?.error?.message ?? `${r.status} ${r.statusText}`) as Error & { say?: ServerText };
    e.say = { text: e.message, ...(j?.error?.say ? { code: j.error.say.code, params: j.error.say.params } : {}) };
    throw e;
  }
  return j as T;
}

export const api = {
  state: (after: number, gen: number, wait: number) => call<View>(`/api/app/state?after=${after}&gen=${gen}&wait=${wait}`),
  run: (b: { outline: EditOutline; rooms: number; designs: number; stop_after_valid: number | null }) => call<View>("/api/app/run", b),
  stop: () => call<View>("/api/app/stop", {}),
  reset: (outline: EditOutline | null) => call<View>("/api/app/reset", { outline }),
  outline: (outline: EditOutline) => call<View>("/api/app/outline", { outline }),
  archive: (type: string) => call<ArchiveRows>(`/api/app/archive?type=${type}`),
};

/** A newer view on an older one: another generation replaces it, the same one updates its runs and designs. */
export function merge(cur: View | null, x: View): View {
  if (!cur || cur.gen !== x.gen) return x;
  const runs = new Map(cur.runs.map((r) => [r.id, r]));
  for (const r of x.runs) runs.set(r.id, r);
  const ds = new Map(cur.designs.map((d) => [d.n, d]));
  for (const d of x.designs) ds.set(d.n, d);
  return { ...x, runs: [...runs.values()].sort((a, b) => a.id - b.id), designs: [...ds.values()].sort((a, b) => a.n - b.n) };
}
