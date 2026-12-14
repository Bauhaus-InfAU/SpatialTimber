// The picked option's slab load, for the Structure measure on the canvas. The options score is one number per building; the shared structure service's own question
// (POST /api/structure/check, structure-check@1, through this app's server) gives the load of every 0.625 m spot of every
// slab for a building and its walls, in about 0.1 s. The walls are the option's apartment outlines on each storey (the
// bare subdivision, as the options score reads it); the facade and the cores' walls the service adds itself.
import type { LoadStorey, Pt } from "@spatialtimber/ui";
import type { MixOption } from "./engine/run";
import type { Building } from "./model";

type P2 = { x: number; y: number };
type Wall = { storey: number; a: Pt; b: Pt };
const G = 0.625, snap = (v: number) => Math.round(v / G) * G;

/** Every apartment outline side of each storey once, on the grid, orthogonal (metres, y up). */
export function wallsOf(o: MixOption): Wall[] {
  const out: Wall[] = [], seen = new Set<string>();
  o.floors.forEach((f: any, s: number) => {
    for (const u of f.units ?? []) {
      const r: P2[] = u.rings?.[0] ?? [];
      for (let i = 0; i < r.length; i++) {
        const p = r[i], q = r[(i + 1) % r.length];
        const a: Pt = [snap(p.x), snap(p.y)], b: Pt = [snap(q.x), snap(q.y)];
        if ((a[0] === b[0]) === (a[1] === b[1])) continue;   // a point or a slanted side
        const [m, n] = a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? [a, b] : [b, a], key = `${s}:${m}:${n}`;
        if (!seen.has(key)) { seen.add(key); out.push({ storey: s, a: m, b: n }); }
      }
    }
  });
  return out;
}

type Answer = { storeys: { storey: number; slab: { x: number; y: number; u: number }[]; walls: { a: Pt; b: Pt; u: number; role: string }[] }[]; measures: { max_util: number; p99_util: number } };
export type SlabLoad = { storeys: LoadStorey[]; max: number; p99: number };

/** Ask the structure service for the option's loads; LoadStorey per storey (level i under floor i), as ui's PlanLoad reads it. */
export async function slabLoad(b: Building, o: MixOption, signal?: AbortSignal): Promise<SlabLoad> {
  const building = { outline: b.outline.points, floors: o.floors.length, supports: b.columns.map((c) => [c.x, c.y] as Pt), cores: b.cores.map((c) => c.points.map((p) => [p.x, p.y] as Pt)) };
  const r = await fetch("/api/structure/check", { method: "POST", headers: { "Content-Type": "application/json" }, signal, body: JSON.stringify({ client: "mix", building, walls: wallsOf(o) }) });
  const body = await r.json().catch(() => null);
  if (!r.ok) throw new Error(body?.error?.message ?? body?.why ?? `the structure service answered ${r.status}`);
  const a = body as Answer;
  return {
    max: a.measures.max_util, p99: a.measures.p99_util,
    storeys: a.storeys.map((st) => ({
      slab: st.slab.map((c) => ({ x: c.x, y: c.y, util: c.u })),
      walls: st.walls.filter((w) => w.role !== "core").map((w) => ({ a: w.a, b: w.b, kind: w.role === "facade" ? "outline" as const : "interior" as const, load_bearing: true, util: w.u })),
    })),
  };
}
