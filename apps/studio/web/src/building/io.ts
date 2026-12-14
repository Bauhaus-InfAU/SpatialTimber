// Building inputs from an export of her app (the form `stc brief new` stubs and the reference inputs use).
import { CORE_TYPES, DEFAULT_PROGRAM, DEFAULT_TYPES, TYPE_PALETTE } from "./her";
import type { ApartmentType, CoreTypeId, Point2D, Shape } from "./her";
import type { BuildingInputs } from "./model";

export type RunParams = { shares: number[]; apartmentsPerCore: number; corridorWidth: number; diversifyFloors?: boolean };

type Doc = {
  format?: string;
  building?: {
    floors?: number;
    contours?: { id?: string; name?: string; points: Point2D[] }[];
    cores?: { id?: string; name?: string; type?: string; points: Point2D[] }[];
    supportPoints?: { id?: string; x: number; y: number }[];
  };
  types?: { id: string; name: string; color?: string; targetArea: number; minArea: number; maxArea: number }[];
};

/**
 * The building of an export, with the shares and programme of `params` (as the headless runner of her app reads it:
 * shapes and support points with their ids, types merged over her defaults, floors from the export).
 */
export function inputsFromExport(doc: Doc, params: RunParams): BuildingInputs {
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
  const defaults = new Map(DEFAULT_TYPES.map((t) => [t.id, t]));
  const types: ApartmentType[] = (doc.types ?? DEFAULT_TYPES).map((t, i) => ({
    ...(defaults.get(t.id) ?? {}),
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
    program: { floors: Number(doc.building.floors) || DEFAULT_PROGRAM.floors, apartmentsPerCore: params.apartmentsPerCore, corridorWidth: params.corridorWidth },
    diversifyFloors: !!params.diversifyFloors,
  };
}
