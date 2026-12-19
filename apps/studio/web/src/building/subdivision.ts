// Subdivisions: the ranked options of a Generate, the one the user chooses, its apartments.
import { buildingIndexOf, clampSelection, exportCore, polygonCentroid } from "./her";
import { assembleShown } from "./mixRanges";
import type { ApartmentType, Catalog, ExportDoc, ExportedUnit, FloorLayout, PlacedUnit, Point2D, Selection } from "./her";
import type { BuildingInputs } from "./model";

/** One ranked option of a Generate: floor group `combo`, rank `rank` within it. */
export type OptionRef = { key: string; combo: number; rank: number; score: number; selection: Selection };

/** The first letter of an option's key: `G` for a catalogue with free floors, `R` for one made with "Same plan on every
 *  floor" (one plan repeated). The two kinds never share a key, so a floor plan taken from one is never read as an
 *  option of the other (the tags "in use" and "filled before", the kept floor plans, the Floor step's "first of"). */
export const KEY_FREE = "G";
export const KEY_SAME = "R";
/** An option (or a floor plan taken from it; an edited one keeps its key's start) is of a same-floors catalogue. */
export const isSameFloorsKey = (key: string | null | undefined): boolean => typeof key === "string" && key.startsWith(KEY_SAME);

/** The supports' coverage of a browsed option for a canvas that draws every storey: a same-floors building says its
 *  one plan's hits once (`hitOnFloor` of one entry for several storeys); the same plan stands on every storey, so the
 *  same supports are hit on each. Any other coverage as it is. */
export function repeatedCoverage<C extends { hitOnFloor: string[][] }>(c: C | null | undefined, floors: number): C | null {
  if (!c) return null;
  return c.hitOnFloor.length === 1 && floors > 1 ? { ...c, hitOnFloor: Array.from({ length: floors }, () => c.hitOnFloor[0]) } : c;
}

/** Every ranked building of the catalog, in her browsing order (floor group, then rank). `sameFloors`: the catalogue
 *  was generated with "Same plan on every floor" (its keys start with `R`). */
export function rankedOptions(cat: Catalog, sameFloors = false): OptionRef[] {
  const out: OptionRef[] = [];
  const letter = sameFloors ? KEY_SAME : KEY_FREE;
  (cat.space.buildings ?? []).forEach((list, combo) =>
    list.forEach((b, rank) =>
      out.push({ key: `${letter}${combo + 1}-${rank + 1}`, combo, rank, score: b.score, selection: { combo, floors: b.floors.map((f) => ({ ...f })) } }),
    ),
  );
  return out;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const pt = (p: Point2D): Point2D => ({ x: r3(p.x), y: r3(p.y) });

/** A placed unit in the export form of her app (exportLayouts.ts `exportUnit`, which is not exported). */
export function unitOf(u: PlacedUnit): ExportedUnit {
  return {
    id: u.id,
    typeId: u.typeId,
    typeName: u.typeName,
    area: r3(u.area),
    geometricArea: r3(u.geometricArea),
    rings: u.rings.map((r) => r.map(pt)),
    entrance: u.entrance ? { a: pt(u.entrance.a), b: pt(u.entrance.b), inward: u.entrance.inward } : null,
    violations: u.violations,
    plannedAs: u.retypedFrom ?? null,
  };
}

/** The chosen subdivision as the project stores it: the option and its geometry (stable when the generator changes). */
export type ChosenSubdivision = {
  key: string;
  combo: number;
  rank: number;
  score: number;
  selection: Selection;
  floors: { floor: number; units: ExportedUnit[]; corridors: Point2D[][] }[];
  supports: { served: string[]; unserved: string[]; awkward: string[] };
  generator: { commit: string | null };
  chosenAt: string;
};

export function choose(cat: Catalog, opt: OptionRef, commit: string | null): ChosenSubdivision | null {
  const sel = clampSelection(cat.space, opt.selection);
  const placed = assembleShown(cat, sel);
  if (!placed) return null;
  return {
    key: opt.key,
    combo: opt.combo,
    rank: buildingIndexOf(cat.space, sel),
    score: r3(opt.score),
    selection: sel,
    floors: placed.floors.map((fl) => ({ floor: fl.floor, units: fl.units.map(unitOf), corridors: (fl.corridors ?? []).map((r) => r.map(pt)) })),
    supports: { served: placed.supports?.served ?? [], unserved: placed.supports?.unserved ?? [], awkward: placed.supports?.awkward ?? [] },
    generator: { commit },
    chosenAt: new Date().toISOString(),
  };
}

/** Her canvas draws FloorLayouts; a stored subdivision becomes one again (colour from the type, centroid recomputed). */
export function floorLayoutsOf(ch: ChosenSubdivision, types: ApartmentType[]): FloorLayout[] {
  const color = new Map(types.map((t) => [t.id, t.color]));
  return ch.floors.map((fl) => ({
    floor: fl.floor,
    corridors: fl.corridors,
    placedArea: fl.units.reduce((s, u) => s + u.area, 0),
    leftoverArea: 0,
    units: fl.units.map((u) => ({
      id: u.id,
      typeId: u.typeId,
      typeName: u.typeName,
      color: color.get(u.typeId) ?? "#c2c0b6",
      area: u.area,
      targetArea: u.area,
      geometricArea: u.geometricArea,
      rings: u.rings,
      centroid: polygonCentroid(u.rings[0] ?? []),
      fragmentIndex: 0,
      coreIds: [],
      onEdge: false,
      violations: u.violations,
      entrance: u.entrance ?? undefined,
      retypedFrom: u.plannedAs ?? undefined,
    })),
  }));
}

/** One apartment of the chosen subdivision. `id` is the studio's: F<storey>-<number on that storey>. */
export type Apartment = { id: string; floor: number; unitId: string; typeName: string; area: number; plannedAs: string | null };

export function apartmentsOf(ch: ChosenSubdivision): Apartment[] {
  const out: Apartment[] = [];
  for (const fl of ch.floors) {
    fl.units.forEach((u, i) =>
      out.push({ id: `F${fl.floor + 1}-${String(i + 1).padStart(2, "0")}`, floor: fl.floor, unitId: u.id, typeName: u.typeName, area: u.area, plannedAs: u.plannedAs }),
    );
  }
  return out;
}

/** The chosen subdivision as an app export with that one option: what the server's brief derivation reads. */
export function exportDocOf(b: BuildingInputs, ch: ChosenSubdivision): ExportDoc {
  const contours = b.shapes.filter((s) => s.kind === "contour");
  const cores = b.shapes.filter((s) => s.kind === "core");
  return {
    format: "apartment-mix-layouts",
    version: 1,
    exportedAt: ch.chosenAt,
    units: "m",
    gridStep: 0.625,
    building: {
      floors: b.program.floors,
      contours: contours.map((c) => ({ id: c.id, name: c.name, points: c.points.map(pt) })),
      cores: cores.map((c) => exportCore(c, contours, b.program)),
      supportPoints: b.supportPoints.map((p) => ({ id: p.id, x: r3(p.x), y: r3(p.y) })),
    },
    types: b.types.map((t) => ({ id: t.id, name: t.name, color: t.color, targetArea: t.targetArea, minArea: t.minArea, maxArea: t.maxArea })),
    plans: [],
    options: [
      {
        index: 0,
        combo: ch.combo,
        rank: ch.rank,
        plans: [],
        score: ch.score,
        floors: ch.floors,
        supports: { ...ch.supports, moved: 0, swapped: 0 },
      },
    ],
    current: null,
  };
}

/** Every option of a Generate as one export of her app (H274), option `index` i = `opts[i]`: what the server's
 *  ranking (`subdivision_scores`) reads. Plans and the current selection are left out (the server derives the briefs
 *  from the floors); an option that cannot be assembled has no floors and is scored as not available. */
export function optionsDocOf(b: BuildingInputs, cat: Catalog, opts: OptionRef[]): ExportDoc {
  const contours = b.shapes.filter((s) => s.kind === "contour");
  const cores = b.shapes.filter((s) => s.kind === "core");
  return {
    format: "apartment-mix-layouts",
    version: 1,
    exportedAt: new Date().toISOString(),
    units: "m",
    gridStep: 0.625,
    building: {
      floors: b.program.floors,
      contours: contours.map((c) => ({ id: c.id, name: c.name, points: c.points.map(pt) })),
      cores: cores.map((c) => exportCore(c, contours, b.program)),
      supportPoints: b.supportPoints.map((p) => ({ id: p.id, x: r3(p.x), y: r3(p.y) })),
    },
    types: b.types.map((t) => ({ id: t.id, name: t.name, color: t.color, targetArea: t.targetArea, minArea: t.minArea, maxArea: t.maxArea })),
    plans: [],
    options: opts.map((o, i) => {
      const placed = assembleShown(cat, clampSelection(cat.space, o.selection));
      return {
        index: i,
        combo: o.combo,
        rank: o.rank,
        plans: [],
        score: r3(o.score),
        floors: (placed?.floors ?? []).map((fl) => ({ floor: fl.floor, units: fl.units.map(unitOf), corridors: (fl.corridors ?? []).map((r) => r.map(pt)) })),
        supports: { served: placed?.supports?.served ?? [], unserved: placed?.supports?.unserved ?? [], awkward: placed?.supports?.awkward ?? [], moved: 0, swapped: 0 },
      };
    }),
    current: null,
  };
}

/** The ids the server should give the apartments: "<storey index>/<unit id>" to the studio id. */
export function idMap(apts: Apartment[]): Record<string, string> {
  return Object.fromEntries(apts.map((a) => [`${a.floor}/${a.unitId}`, a.id]));
}
