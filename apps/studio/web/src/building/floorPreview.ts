// What the generator places at this moment, for the plan while Floor generates (studio/floorTrial.ts): the same variant
// space as the engine's `buildRankedCatalog` deals (catalog.ts: the same pre-filter of the end units, the same limits, the
// one-floor recipes of "same plan on every floor"), its slots in the catalog's own order (`allSlots`), and candidate n of
// its count placed through the engine's own catalog. The engine is used unchanged; this only repeats its first steps to
// show them (her modules through building/her.ts, the studio's one door to them). No worker and no DOM here
// (building/floorPreview.worker.ts wraps it; tests/floorTrial.test.ts runs it against a real run of the engine).
import { CANDIDATES, ENGINES, MIN_UNIT_SPAN, boundingBox, buildVariantSpace, createCatalog, floorSpec, wallFactorFor, wingDepth, wingsOf } from "./her";
import type { Catalog, CatalogInputs, Combination, ComboUnit, Engine, FloorLayout, Grouping, VariantSpace } from "./her";

export type PreviewRequest = { inputs: CatalogInputs; combos: Combination[]; coreCount: number };
export type Slot = { a: number; f: number; b: number; c: number };
export type PreviewJob = {
  cat: Catalog;
  space: VariantSpace;
  slots: Slot[];
  /** the engine's count of candidates: every slot once per placement method */
  total: number;
  /** "same plan on every floor": one-floor recipes, the plan kept is repeated on every floor */
  every: boolean;
  /** per floor of the recipes, the number of the candidate placed last for it */
  lastOf: number[];
};

/** One candidate as the engine places it: number `n` of `total` in the engine's own count, the placement method, the
 *  floor of its recipe (`every`: the recipe of every floor), the apartments its recipe asks for, and the placed floor
 *  (null: the method placed nothing for it). */
export type Candidate = { n: number; total: number; engine: Engine; f: number; every: boolean; wanted: number; layout: FloorLayout | null };

/** The space and the slots of this run, as `buildRankedCatalog` makes them before it places. */
export function previewJob({ inputs, combos, coreCount }: PreviewRequest): PreviewJob | null {
  if (!combos.length) return null;
  // buildRankedSame: every combination with one recipe for all floors is placed as one floor, every floor group kept
  const every = combos.every((c) => c.sameFloors) && combos[0].floors.length > 1;
  const used = every ? combos.map((c) => ({ ...c, floors: [c.floors[0]] })) : combos;
  const floorGroupCandidates = every ? used.length : CANDIDATES.combos;
  // buildRankedCatalog's structural pre-filter, as the engine writes it
  const pts = inputs.contours.flatMap((c) => c.points);
  const box = pts.length ? boundingBox(pts) : null;
  const wings = wingsOf(inputs.contours, inputs.cores);
  const depth = wings && "wings" in wings ? wingDepth(wings.wings) : box ? Math.min(box.maxX - box.minX, box.maxY - box.minY) : 0;
  const minEndArea = MIN_UNIT_SPAN * depth;
  const canBeEnd = (u: ComboUnit) => u.max * wallFactorFor(u.max) >= minEndArea - 1;
  const orderOk = (g: Grouping) => {
    const first = g[0]?.[0];
    const lastRow = g[g.length - 1];
    const last = lastRow?.[lastRow.length - 1];
    return (!first || canBeEnd(first)) && (!last || canBeEnd(last));
  };
  const groupingOk = (g: Grouping) => {
    const firstRow = g[0] ?? [];
    const lastRow = g[g.length - 1] ?? [];
    return (firstRow.length === 0 || firstRow.some(canBeEnd)) && (lastRow.length === 0 || lastRow.some(canBeEnd));
  };
  const space = buildVariantSpace(used, coreCount, { ...CANDIDATES, combos: floorGroupCandidates }, depth > 0 ? { grouping: groupingOk, order: orderOk } : {});
  // the catalog's own slot order (allSlots)
  const slots: Slot[] = [];
  space.floors.forEach((floors, a) => floors.forEach((fo, f) => fo.groupings.forEach((_g, b) => (fo.orders[b] ?? [fo.groupings[b]]).forEach((_o, c) => slots.push({ a, f, b, c })))));
  if (!slots.length) return null;
  const lastOf: number[] = [];
  slots.forEach((s, i) => (lastOf[s.f] = (ENGINES.length - 1) * slots.length + i + 1));
  return { cat: createCatalog(inputs, space), space, slots, total: slots.length * ENGINES.length, every, lastOf };
}

/** Candidate `n` (1 to `total`) of the engine's count: `fillAll` places every slot with the first method, then every
 *  slot with the second. */
export function candidateOf(job: PreviewJob, n: number): Candidate {
  const i = Math.max(0, Math.min(job.total - 1, Math.round(n) - 1));
  const engine = ENGINES[Math.floor(i / job.slots.length)];
  const s = job.slots[i % job.slots.length];
  const layout = job.cat.get(s.a, s.f, s.b, s.c, engine);
  return { n: i + 1, total: job.total, engine, f: s.f, every: job.every, wanted: floorSpec(job.space, s.a, s.f, s.b, s.c).units.length, layout };
}
