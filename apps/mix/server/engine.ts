// The one door to the apartment mix engine (engines/apartment-mix, 0a3147a0, used unchanged).
// `prepare` follows the derived state of the engine's own App.tsx (footprint, active cores, core shadow, corridor
// allowance, wall factor, solveMix, buildCombinations) without React; `generate` then runs its ranked catalog headless.
import polygonClipping from "polygon-clipping";
import { polygonArea } from "../../../engines/apartment-mix/apartment-mix-app/src/geometry";
import { solveMix } from "../../../engines/apartment-mix/apartment-mix-app/src/mix";
import type { MixResult } from "../../../engines/apartment-mix/apartment-mix-app/src/mix";
import { coreShadowAreaPerFloor } from "../../../engines/apartment-mix/apartment-mix-app/src/placement";
import { buildCombinations, sameFloorCounts } from "../../../engines/apartment-mix/apartment-mix-app/src/combinations";
import type { Combination } from "../../../engines/apartment-mix/apartment-mix-app/src/combinations";
import { buildRankedCatalog } from "../../../engines/apartment-mix/apartment-mix-app/src/catalog";
import type { Catalog, CatalogInputs, GenerateProgress } from "../../../engines/apartment-mix/apartment-mix-app/src/catalog";
import { effectiveWallFactor } from "../../../engines/apartment-mix/apartment-mix-app/src/walls";
import { corridorAllowancePerFloor } from "../../../engines/apartment-mix/apartment-mix-app/src/middleCorridor";
import { CORE_TYPES } from "../../../engines/apartment-mix/apartment-mix-app/src/corePlan";
import type { CoreTypeId } from "../../../engines/apartment-mix/apartment-mix-app/src/corePlan";
import { DEFAULT_TYPES, TYPE_PALETTE } from "../../../engines/apartment-mix/apartment-mix-app/src/types";
import type { ApartmentType, Point2D, Program, Shape, SupportPoint } from "../../../engines/apartment-mix/apartment-mix-app/src/types";

export type { Catalog, MixResult, Combination };

export type BuildingInputs = {
  shapes: Shape[];
  supportPoints: SupportPoint[];
  types: ApartmentType[];
  program: Program;
  diversifyFloors: boolean;
  /** The engine's same-floors mode: one plan repeated on every storey. Off or absent: every storey planned freely. */
  sameFloors?: boolean;
};

export type Prepared = {
  contours: Shape[];
  activeCores: Shape[];
  footprintArea: number;
  mix: MixResult;
  combos: Combination[];
  inputs: CatalogInputs;
};

type Pair = [number, number];
type Ring = Pair[];

function toRing(points: Point2D[]): Ring {
  const ring = points.map((p) => [p.x, p.y] as Pair);
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) ring.push([first[0], first[1]]);
  return ring;
}

function multiPolyArea(mp: Ring[][]): number {
  let a = 0;
  for (const poly of mp)
    poly.forEach((r, i) => {
      let s = 0;
      for (let k = 0; k < r.length - 1; k++) s += r[k][0] * r[k + 1][1] - r[k + 1][0] * r[k][1];
      a += Math.abs(s / 2) * (i === 0 ? 1 : -1);
    });
  return a;
}

/** Area of `cores` inside the union of `contours` (the engine App's clippedCoreArea). */
export function coreAreaInside(contours: Shape[], cores: Shape[]): number {
  if (contours.length === 0 || cores.length === 0) return 0;
  try {
    const u = polygonClipping.union(contours.map((c) => [toRing(c.points)]) as never) as unknown as Ring[][];
    const o = polygonClipping.intersection(u as never, cores.map((c) => [toRing(c.points)]) as never) as unknown as Ring[][];
    return multiPolyArea(o);
  } catch {
    return 0;
  }
}

/** The mix the engine plans for a building, without its combinations: cheap, for counts that follow the sliders live. */
export function planOf(b: BuildingInputs): { contours: Shape[]; activeCores: Shape[]; footprintArea: number; mix: MixResult } {

  const contours = b.shapes.filter((s) => s.kind === "contour");
  const cores = b.shapes.filter((s) => s.kind === "core");
  const activeCores = cores.filter((c) => coreAreaInside(contours, [c]) > 1e-6);
  const footprintArea = contours.reduce((s, c) => s + polygonArea(c.points), 0);
  const mix = solveMix({
    footprintArea,
    coreFootprintArea: coreAreaInside(contours, cores),
    coreShadowAreaPerFloor: coreShadowAreaPerFloor(contours, activeCores),
    corridorAreaPerFloor: corridorAllowancePerFloor(contours, activeCores, b.program),
    coreCount: activeCores.length,
    drawnCoreCount: cores.length,
    types: b.types,
    program: b.program,
    countOverrides: {},
    wallFactor: effectiveWallFactor(b.types.map((t) => ({ area: t.targetArea, weight: t.share }))),
  });
  return { contours, activeCores, footprintArea, mix };
}

/** The engine's same-floors mode asked for and possible (more than one storey). */
export const sameFloorsOn = (b: BuildingInputs) => !!b.sameFloors && b.program.floors > 1;

/** Same-floors mode: the apartments per type of the engine's first recipe for one storey (the nearest to the mix), by type id. */
export function storeyCounts(b: BuildingInputs): Record<string, number> {
  const { mix } = planOf(b);
  const first = sameFloorCounts(mix, mix.netArea / b.program.floors)[0] ?? [];
  return Object.fromEntries(mix.perType.map((r, i) => [r.type.id, first[i] ?? 0]));
}

export function prepare(b: BuildingInputs): Prepared {
  const { contours, activeCores, footprintArea, mix } = planOf(b);
  const combos =
    mix.totalUnits === 0
      ? []
      : buildCombinations({ mix, floors: b.program.floors, floorNetArea: mix.netArea / b.program.floors, floorSlotCap: Infinity, diversifyFloors: b.diversifyFloors, sameFloors: sameFloorsOn(b) });
  const inputs: CatalogInputs = { contours, cores: activeCores, program: b.program, supportPoints: b.supportPoints, types: b.types };
  return { contours, activeCores, footprintArea, mix, combos, inputs };
}

export function generate(p: Prepared, onProgress?: (g: GenerateProgress) => void): Catalog {
  return buildRankedCatalog(p.inputs, p.combos, p.activeCores.length, onProgress);
}

export type RunParams = { shares: number[]; apartmentsPerCore: number; corridorWidth: number; floors?: number; diversifyFloors?: boolean };

type ExportDoc = {
  format?: string;
  building?: { floors?: number; contours?: { id?: string; name?: string; points: Point2D[] }[]; cores?: { id?: string; name?: string; type?: string; points: Point2D[] }[]; supportPoints?: { id?: string; x: number; y: number }[] };
  types?: { id: string; name: string; color?: string; targetArea: number; minArea: number; maxArea: number }[];
};

/** A building in the engine's own export form (the reference inputs use it), with the shares and programme of `params`. */
export function inputsFromExport(doc: ExportDoc, params: RunParams): BuildingInputs {
  if (doc.format !== "apartment-mix-layouts" || !doc.building?.contours?.length) throw new Error("not an apartment-mix export with a contour");
  const pts = (p: Point2D[]) => p.map((q) => ({ x: Number(q.x), y: Number(q.y) }));
  const shapes: Shape[] = [
    ...doc.building.contours.map((c, i) => ({ id: c.id ?? `contour-${i + 1}`, kind: "contour" as const, name: c.name ?? `Contour ${i + 1}`, points: pts(c.points) })),
    ...(doc.building.cores ?? []).map((c, i) => ({
      id: c.id ?? `core-${i + 1}`,
      kind: "core" as const,
      name: c.name ?? `Core ${i + 1}`,
      points: pts(c.points),
      ...(CORE_TYPES.some((t) => t.id === c.type) ? { coreType: c.type as CoreTypeId } : {}),
    })),
  ];
  const types: ApartmentType[] = (doc.types ?? DEFAULT_TYPES).map((t, i) => ({
    id: t.id,
    name: t.name,
    color: t.color ?? TYPE_PALETTE[i % TYPE_PALETTE.length],
    share: params.shares[i] ?? 0,
    locked: false,
    targetArea: Number(t.targetArea),
    minArea: Number(t.minArea),
    maxArea: Number(t.maxArea),
  }));
  return {
    shapes,
    supportPoints: (doc.building.supportPoints ?? []).map((p, i) => ({ id: p.id ?? `support-${i + 1}`, x: Number(p.x), y: Number(p.y) })),
    types,
    program: { floors: params.floors ?? (Number(doc.building.floors) || 2), apartmentsPerCore: params.apartmentsPerCore, corridorWidth: params.corridorWidth },
    diversifyFloors: !!params.diversifyFloors,
  };
}
