// One run of the engine (engines/apartment-mix, 0a3147a0, unchanged) on a building: the mix it plans, then its ranked
// catalog, flattened into the options the page lists. Pure, so the worker, the tests and the mock-ups share it.
import { generate, planOf, prepare, sameFloorsOn, storeyCounts } from "../../../server/engine";
import type { BuildingInputs } from "../../../server/engine";

export type { BuildingInputs };
export type Supports = { served: string[]; unserved: string[]; awkward: string[] };
/** One option: the floors of one ranked building of the engine, its column coverage, the engine's score (lower better). */
export type MixOption = { combo: number; rank: number; score: number; floors: any[]; supports: Supports };
export type Plan = { units: number; net: number; foot: number; counts: Record<string, { count: number; size: number }>; warnings: string[] };
export type RunResult = Plan & { ms: number; options: MixOption[] };
export type Progress = { stage: string; fraction: number };

/** The mix the engine plans for the building: counts per type id with their size, the net area and the units. */
export function planBuilding(b: BuildingInputs): Plan {
  const p = planOf(b);
  const counts: Record<string, { count: number; size: number }> = {};
  for (const t of p.mix.perType) counts[t.type.id] = { count: t.count, size: t.adjustedSize };
  let units = p.mix.totalUnits;
  if (sameFloorsOn(b)) {
    // the same plan on every storey: the engine's nearest recipe for one storey, times the storeys
    const one = storeyCounts(b);
    units = 0;
    for (const t of p.mix.perType) { const n = (one[t.type.id] ?? 0) * b.program.floors; counts[t.type.id] = { count: n, size: t.adjustedSize }; units += n; }
  }
  return { units, net: p.mix.netArea, foot: p.footprintArea, counts, warnings: [...(p.mix.warnings ?? [])] };
}

/** Generate: the engine's ranked catalog, every building it kept as one option, best (lowest score) first. */
export function runBuilding(b: BuildingInputs, onProgress?: (p: Progress) => void): RunResult {
  const t = performance.now();
  const p = prepare(b);
  const plan = planBuilding(b);
  if (!p.combos.length) return { ...plan, ms: performance.now() - t, options: [] };
  const snap = generate(p, onProgress).snapshot();
  const byKey = new Map(snap.buildings);
  const options: MixOption[] = [];
  (snap.space.buildings ?? []).forEach((list, a) => list.forEach((bld, k) => {
    const r = byKey.get(`${a}:${k}`);
    if (r) options.push({ combo: a, rank: k, score: bld.score, floors: r.floors, supports: { served: r.supports.served ?? [], unserved: r.supports.unserved ?? [], awkward: r.supports.awkward ?? [] } });
  }));
  options.sort((x, y) => x.score - y.score);
  return { ...plan, ms: performance.now() - t, options };
}
