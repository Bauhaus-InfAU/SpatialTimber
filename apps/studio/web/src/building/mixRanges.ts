// The ranges of a regulation's apartment mix and the ranges the Apartment Mix engine is given for them (2026-12-19).
//
// The engine holds a type's range only within a slack of max(1 m², 5 % of the limit), a constant of the engine with no
// input. A regulation's ranges are meant as they are written. So a variant of a regulation's mix may ask (its flag
// `engine_inside` in the registry `apps/studio/server/src/stc_studio/regulations.json`, `mix_ranges`) that the engine
// gets narrower ranges, such that the engine's range plus its slack lands inside the range shown:
//
//     engine min = max(min + 1, min / 0.95)      engine max = min(max - 1, max / 1.05)      target clamped between
//
// On the way in `building/model.ts` `prepare` hands the engine these ranges (`engineTypes`). On the way out every
// layout the page takes from the engine is judged against the ranges shown (`assembleShown`): the engine's own range
// warnings are replaced, and a unit outside its type's range that lies inside another type's is re-typed, as the
// engine does with its own ranges. The mix panel, the stored project and the documents sent to the server keep the
// ranges shown, never the engine's.
//
// A project converts while its mix holds exactly the areas of a variant with the flag, type by type. A project on any
// other mix (the standard one, the variant without the flag, a range changed by hand) gets its own types back, the
// same array: nothing changes for it.
import REGISTRY from "../../../server/src/stc_studio/regulations.json";
import { assembleLayout } from "./her";
import type { ApartmentType, Catalog, PlacedUnit, Selection } from "./her";

/** min, target, max in m². */
export type Range = readonly [number, number, number];
export type RangeSet = Readonly<Record<string, Range>>;

/** The engine's slack, as the engine writes it (layout.ts `BAND_TOLERANCE`, `bandSlack`): the test keeps them equal. */
export const ENGINE_TOLERANCE = 0.05;
/** An area this far outside a range shown still counts as inside (the server's `ranking.SIZE_SLACK`). */
export const SIZE_SLACK = 0.005;

/** The range the engine gets for a range shown, or null when the formula inverts (the range is too narrow for the
 *  engine's slack on both sides: about 10 % of its size, at least 2 m²): such a type is not converted, the engine gets
 *  the range shown and what it makes is still judged against it. */
export function engineRange([min, target, max]: Range): Range | null {
  const lo = Math.max(min + 1, min / (1 - ENGINE_TOLERANCE));
  const hi = Math.min(max - 1, max / (1 + ENGINE_TOLERANCE));
  if (lo > hi) return null;
  return [lo, Math.min(hi, Math.max(lo, target)), hi];
}

type Registry = { documents: { id: string; mix_ranges?: { use: string; variants: Record<string, { engine_inside?: boolean; ranges: Record<string, number[]> }> } }[] };

/** The range sets of the registry's variants that ask for the conversion. */
export function convertingSets(registry: unknown = REGISTRY): RangeSet[] {
  const out: RangeSet[] = [];
  for (const d of (registry as Registry).documents ?? [])
    for (const v of Object.values(d.mix_ranges?.variants ?? {}))
      if (v.engine_inside) out.push(Object.fromEntries(Object.entries(v.ranges).map(([k, r]) => [k, [r[0], r[1], r[2]] as const])));
  return out;
}

const holds = (types: readonly ApartmentType[], set: RangeSet): boolean =>
  types.length > 0 &&
  types.every((t) => {
    const r = set[t.name];
    return !!r && t.minArea === r[0] && t.targetArea === r[1] && t.maxArea === r[2];
  });

// the engine types made here, to the types shown they were made from
const shownOf = new WeakMap<readonly ApartmentType[], ApartmentType[]>();

/** The types the engine gets for the building's types: the same array unless the mix holds a converting variant. */
export function engineTypes(types: ApartmentType[], sets: readonly RangeSet[] = convertingSets()): ApartmentType[] {
  if (!sets.some((s) => holds(types, s))) return types;
  const out = types.map((t) => {
    const r = engineRange([t.minArea, t.targetArea, t.maxArea]);
    return r ? { ...t, minArea: r[0], targetArea: r[1], maxArea: r[2] } : t;
  });
  shownOf.set(out, types);
  return out;
}

/** The types shown that these engine types were made from, or null when they are the building's own. */
export function shownTypes(engine: readonly ApartmentType[]): ApartmentType[] | null {
  return shownOf.get(engine) ?? null;
}

const isRange = (v: string) => /minimum|maximum/.test(v);
const outside = (area: number, t: ApartmentType) => area < t.minArea - SIZE_SLACK || area > t.maxArea + SIZE_SLACK;

/** The engine's units judged against the ranges shown: its range warnings go; a unit outside the range of its type
 *  that lies inside another type's becomes that type (the planned type is remembered, as the engine does); a unit
 *  inside no range keeps its type and gets the warning in the engine's words, with the range shown. */
export function judgeUnits(units: PlacedUnit[], shown: readonly ApartmentType[]): PlacedUnit[] {
  return units.map((u) => {
    let t = shown.find((x) => x.id === u.typeId) ?? shown.find((x) => x.name === u.typeName);
    if (!t) return u;
    let out: PlacedUnit = u;
    if (outside(u.area, t)) {
      const fit = shown.filter((x) => !outside(u.area, x)).sort((a, b) => Math.abs(a.targetArea - u.area) - Math.abs(b.targetArea - u.area))[0];
      if (fit) {
        const planned = u.retypedFrom ?? u.typeName;
        out = { ...u, typeId: fit.id, typeName: fit.name, color: fit.color, targetArea: fit.targetArea, retypedFrom: planned === fit.name ? undefined : planned };
        t = fit;
      }
    }
    const own = u.violations.filter((v) => !isRange(v));
    const range = u.area < t.minArea - SIZE_SLACK ? [`below ${t.minArea} m² net minimum`] : u.area > t.maxArea + SIZE_SLACK ? [`above ${t.maxArea} m² net maximum`] : [];
    if (out === u && range.length === 0 && own.length === u.violations.length) return u;
    return { ...out, violations: [...range, ...own] };
  });
}

/** The engine's `assembleLayout`, judged against the ranges shown when the catalogue was made with converted ranges.
 *  Every layout the page shows, stores or sends comes through here. */
export function assembleShown(cat: Catalog, selection: Selection): ReturnType<typeof assembleLayout> {
  const placed = assembleLayout(cat, selection);
  const shown = shownTypes(cat.inputs.types);
  if (!placed || !shown) return placed;
  return { ...placed, floors: placed.floors.map((fl) => ({ ...fl, units: judgeUnits(fl.units, shown) })) };
}
