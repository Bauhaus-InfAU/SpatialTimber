// The building inputs of the studio and how they become the input of the Apartment Mix's generator.
// `prepare` follows the derived state of her App.tsx (footprint, cores inside the contour, core shadow, corridor
// allowance, wall factor, solveMix, buildCombinations) without React, so the browser and the headless tools share it.
import polygonClipping from "polygon-clipping";
import {
  buildCombinations,
  corridorAllowancePerFloor,
  coreShadowAreaPerFloor,
  effectiveWallFactor,
  polygonArea,
  solveMix,
} from "./her";
import { textsIn } from "@spatialtimber/ui/lang";
import { BRIEF } from "../texts/brief";
import { engineTypes } from "./mixRanges";
import type { SiteRef } from "../site/plan";
import type { ApartmentType, CatalogInputs, Combination, CoreTypeId, MixResult, Point2D, Program, Shape, SupportPoint } from "./her";

/** Everything the user sets for a building: drawn on the canvas (shapes, support points) or in the inputs rail. */
export type BuildingInputs = {
  shapes: Shape[];
  supportPoints: SupportPoint[];
  types: ApartmentType[];
  program: Program;
  diversifyFloors: boolean;
  /** the existing building picked in 3D (H286, DESIGN.md 5.3); absent in a project without a site */
  site?: SiteRef;
  /** the storey height in metres (H298, DESIGN.md 5.2): the 3D view's storeys; absent: 2.8 m, the briefs' value */
  storeyHeight?: number;
  /** IN93 (H328): the layers' parameters (src/site/chain.ts `paramsOf`); absent in a project from before them */
  params?: { offset: number; cores: number; supports: { span: number; /** before IN134 (H367): how the supports were placed; read nowhere now */ mode?: "independent" | "mirrored" }; coreSize?: { width: number; depth: number }; coreType?: CoreTypeId };
};

export type Prepared = {
  contours: Shape[];
  cores: Shape[];
  activeCores: Shape[];
  footprintArea: number;
  coreFootprintArea: number;
  mix: MixResult;
  combos: Combination[];
  inputs: CatalogInputs;
};

type Pair = [number, number];
type Ring = Pair[];
type MultiPoly = Ring[][];

function toRing(points: Point2D[]): Ring {
  const ring = points.map((p) => [p.x, p.y] as Pair);
  const [first] = ring;
  const last = ring[ring.length - 1];
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) ring.push([first[0], first[1]]);
  return ring;
}

function ringArea(ring: Ring): number {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return a / 2;
}

function multiPolyArea(mp: MultiPoly): number {
  let a = 0;
  for (const poly of mp) poly.forEach((r, i) => (a += Math.abs(ringArea(r)) * (i === 0 ? 1 : -1)));
  return a;
}

/** Area of `cores` inside the union of `contours` (her clippedCoreArea / coreAreaInsideContours). */
export function coreAreaInside(contours: Shape[], cores: Shape[]): number {
  if (contours.length === 0 || cores.length === 0) return 0;
  try {
    const u = polygonClipping.union(contours.map((c) => [toRing(c.points)]) as never) as MultiPoly;
    const o = polygonClipping.intersection(u as never, cores.map((c) => [toRing(c.points)]) as never) as MultiPoly;
    return multiPolyArea(o);
  } catch {
    return 0;
  }
}

/** The generator's input for a building, as her App.tsx derives it (no count overrides). `sameFloors` (Floor's setting
 *  "Same plan on every floor", studio/pipeline.ts): the engine then gives one-floor recipes, each marked `sameFloors`,
 *  and its Generate plans one floor and repeats it on every storey; the catalogue is all of that kind. */
export function prepare(b: BuildingInputs, opts: { sameFloors?: boolean } = {}): Prepared {
  const contours = b.shapes.filter((s) => s.kind === "contour");
  const cores = b.shapes.filter((s) => s.kind === "core");
  const activeCores = cores.filter((c) => coreAreaInside(contours, [c]) > 1e-6);
  const footprintArea = contours.reduce((s, c) => s + polygonArea(c.points), 0);
  const coreFootprintArea = coreAreaInside(contours, cores);
  // her App.tsx since e6c0f92 (middleCorridor.ts): 15 % of the long side times the corridor width, or with the middle
  // corridor of a deep building the stairs' span times its width
  const corridorAreaPerFloor = corridorAllowancePerFloor(contours, activeCores, b.program);
  // the types the engine gets: the building's own, or narrower ranges for a regulation's mix that asks for them
  // (mixRanges.ts); everything below that goes to the engine reads these, the page keeps showing `b.types`
  const types = engineTypes(b.types);
  const wallFactor = effectiveWallFactor(types.map((t) => ({ area: t.targetArea, weight: t.share })));
  const mix = solveMix({
    footprintArea,
    coreFootprintArea,
    coreShadowAreaPerFloor: coreShadowAreaPerFloor(contours, activeCores),
    corridorAreaPerFloor,
    coreCount: activeCores.length,
    drawnCoreCount: cores.length,
    types,
    program: b.program,
    countOverrides: {},
    wallFactor,
  });
  const combos =
    mix.totalUnits === 0
      ? []
      : buildCombinations({
          mix,
          floors: b.program.floors,
          floorNetArea: mix.netArea / b.program.floors,
          floorSlotCap: Infinity,
          // fixed off, as the Apartment Mix sends it (the project lead, 2026-12-15): the engine only sorts the floor
          // splits by it ("prefer different floors"); the storeys differ without it. A stored value is ignored.
          diversifyFloors: false,
          sameFloors: !!opts.sameFloors,
        });
  const inputs: CatalogInputs = { contours, cores: activeCores, program: b.program, supportPoints: b.supportPoints, types };
  return { contours, cores, activeCores, footprintArea, coreFootprintArea, mix, combos, inputs };
}

/** Why Generate cannot run yet (empty when it can). */
export function readiness(b: BuildingInputs, p: Prepared): string[] {
  const out: string[] = [];
  const t = textsIn(BRIEF);
  if (p.contours.length === 0) out.push(t.drawOutline);
  if (p.activeCores.length === 0) out.push(t.drawCore);
  const sum = b.types.reduce((s, x) => s + x.share, 0);
  if (Math.abs(sum - 100) > 0.05) out.push(t.mixSum(sum));
  if (p.contours.length > 0 && p.combos.length === 0) out.push(t.mixNoApartments);
  return out;
}
