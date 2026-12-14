// The running animation: a second worker builds the
// same variant space as the engine's buildRankedCatalog (same pre-filters, same slot order, the two placement methods
// one after the other) and, asked for candidate n, places exactly the candidate the engine is placing at that moment
// through the engine's own catalog. The engine itself is used unchanged; this only repeats its first steps to show them.
//   {id, start: inputs} -> {id, total}         {id, show: done} -> {id, cand}
import { prepare } from "../../../server/engine";
import type { BuildingInputs } from "../../../server/engine";
import { createCatalog } from "../../../../../engines/apartment-mix/apartment-mix-app/src/catalog";
import { CANDIDATES, ENGINES, buildVariantSpace } from "../../../../../engines/apartment-mix/apartment-mix-app/src/variants";
import { floorSpec } from "../../../../../engines/apartment-mix/apartment-mix-app/src/variants";
import { MIN_UNIT_SPAN } from "../../../../../engines/apartment-mix/apartment-mix-app/src/layout";
import { wallFactorFor } from "../../../../../engines/apartment-mix/apartment-mix-app/src/walls";

export type Candidate = { n: number; total: number; engine: string; f: number; wanted: number; units: { typeName: string; area: number; ring: { x: number; y: number }[] }[]; corridors: { x: number; y: number }[][] };

type Slot = { a: number; f: number; b: number; c: number };
let job: { id: number; cat: ReturnType<typeof createCatalog>; space: any; slots: Slot[] } | null = null;
const post = (m: object) => (self as unknown as Worker).postMessage(m);

function start(id: number, b: BuildingInputs) {
  const p = prepare(b);
  if (!p.combos.length) { job = null; post({ id, total: 0 }); return; }
  // buildRankedCatalog's structural pre-filter, as the engine writes it
  const pts = p.inputs.contours.flatMap((c) => c.points);
  const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
  const depth = pts.length ? Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) : 0;
  const canBeEnd = (u: any) => u.max * wallFactorFor(u.max) >= MIN_UNIT_SPAN * depth - 1;
  const orderOk = (g: any[][]) => { const f = g[0]?.[0], lr = g[g.length - 1], l = lr?.[lr.length - 1]; return (!f || canBeEnd(f)) && (!l || canBeEnd(l)); };
  const groupingOk = (g: any[][]) => { const fr = g[0] ?? [], lr = g[g.length - 1] ?? []; return (fr.length === 0 || fr.some(canBeEnd)) && (lr.length === 0 || lr.some(canBeEnd)); };
  const space = buildVariantSpace(p.combos, p.activeCores.length, CANDIDATES, depth > 0 ? { grouping: groupingOk, order: orderOk } : {});
  // the catalog's own slot order (allSlots)
  const slots: Slot[] = [];
  space.floors.forEach((floors: any[], a: number) => floors.forEach((fo: any, f: number) => fo.groupings.forEach((_g: unknown, gb: number) => (fo.orders[gb] ?? [fo.groupings[gb]]).forEach((_o: unknown, c: number) => slots.push({ a, f, b: gb, c })))));
  job = { id, cat: createCatalog(p.inputs, space), space, slots };
  post({ id, total: slots.length * ENGINES.length });
}

function show(id: number, done: number) {
  if (!job || job.id !== id || !job.slots.length) return post({ id, cand: null });
  const total = job.slots.length * ENGINES.length, i = Math.max(0, Math.min(total - 1, done - 1));
  const engine = ENGINES[Math.floor(i / job.slots.length)], s = job.slots[i % job.slots.length];
  const L: any = job.cat.get(s.a, s.f, s.b, s.c, engine);
  const wanted = floorSpec(job.space, s.a, s.f, s.b, s.c).units.length;
  const cand: Candidate | null = L ? {
    n: i + 1, total, engine, f: s.f, wanted,
    units: L.units.map((u: any) => ({ typeName: u.typeName, area: u.area, ring: u.rings[0] })),
    corridors: L.corridors ?? [],
  } : { n: i + 1, total, engine, f: s.f, wanted, units: [], corridors: [] };
  post({ id, cand });
}

self.onmessage = (e: MessageEvent<{ id: number; start?: BuildingInputs; show?: number }>) => {
  try {
    if (e.data.start) start(e.data.id, e.data.start);
    else if (e.data.show !== undefined) show(e.data.id, e.data.show);
  } catch (err) {
    post({ id: e.data.id, cand: null, error: err instanceof Error ? err.message : String(err) });
  }
};
