import type { Catalog } from "./catalog";
import { assembleLayout, retypeUnits } from "./catalog";
import { coreAccessStrip, corePlan, corePlanWorld, coreTypeOf } from "./corePlan";
import { checkFacades } from "./frontage";
import type { FloorLayout, PlacedUnit } from "./layout";
import { snapToSupports } from "./snap";
import type { Point2D, Program, Shape } from "./types";
import { GRID_STEP } from "./types";
import type { Engine, Selection } from "./variants";
import { ENGINES, buildingIndexOf, decodeSelection, floorSpec, totalOptions } from "./variants";

/**
 * JSON export of a generation: the building, every placed floor plan the
 * catalog holds, and the full list of options as references to those plans.
 *
 * An option is one plan per floor. The plans of different floors combine
 * freely, so the 12 500 options of a two-floor building are 500 plans and a
 * table of 12 500 rows pointing at them — not 12 500 copies of the geometry.
 * Each plan in the library is snapped to the support columns on its own;
 * the building on screen (`current`) is snapped with its floors together,
 * which can differ slightly where one floor's wall lets another's stay.
 */

export type ExportedPolyline = { kind: string; points: Point2D[] };

export type ExportedCore = {
  id: string;
  name: string;
  /** Core type: "stair-wrap" (type 1) or "twin-lift" (type 2). */
  type: string;
  /** Outline, world coordinates. */
  points: Point2D[];
  /** Schematic stair-and-elevator drawing as closed or open polylines, world coordinates. */
  plan: ExportedPolyline[] | null;
  /** Corridor strip a flat core carries along its entry edge (also part of every plan's corridors); null for deep cores. */
  accessStrip: Point2D[] | null;
};

export type ExportedUnit = {
  id: string;
  typeId: string;
  typeName: string;
  /** Net area, m² (what the label shows). */
  area: number;
  geometricArea: number;
  /** Outline rings, world coordinates. */
  rings: Point2D[][];
  /** Front door: opening from a to b, `inward` points into the unit. */
  entrance: { a: Point2D; b: Point2D; inward: Point2D } | null;
  violations: string[];
  /** The type the brief asked for, when the placed area re-typed the unit. */
  plannedAs: string | null;
};

export type ExportedPlan = {
  id: string;
  combo: number;
  floor: number;
  grouping: number;
  order: number;
  engine: Engine;
  /** Per core, the unit types the recipe put around it, in order. */
  recipe: string[][];
  units: ExportedUnit[];
  corridors: Point2D[][];
  /** Support columns a wall of this plan stands on / has no room beside. */
  supports: { hit: string[]; awkward: string[] };
  /** Recipe units that found no place. */
  unplaced: number;
};

export type ExportDoc = {
  format: "apartment-mix-layouts";
  version: 1;
  exportedAt: string;
  units: "m";
  gridStep: number;
  building: {
    floors: number;
    contours: { id: string; name: string; points: Point2D[] }[];
    cores: ExportedCore[];
    supportPoints: { id: string; x: number; y: number }[];
  };
  types: { id: string; name: string; color: string; targetArea: number; minArea: number; maxArea: number }[];
  /** Every placed floor plan, by id. */
  plans: ExportedPlan[];
  /**
   * Every ranked option: one plan id per floor, in the app's browsing order,
   * with the floors as snapped together (which is what the app shows).
   */
  options: {
    index: number;
    combo: number;
    rank: number;
    plans: string[];
    score: number;
    floors: { floor: number; units: ExportedUnit[]; corridors: Point2D[][] }[];
    supports: { served: string[]; unserved: string[]; awkward: string[]; moved: number; swapped: number };
  }[];
  /** The option on screen, snapped with its floors together. */
  current: { index: number; selection: Selection; floors: { floor: number; plan: string; units: ExportedUnit[]; corridors: Point2D[][] }[]; supports: { served: string[]; unserved: string[]; awkward: string[] } } | null;
};

const planId = (a: number, f: number, b: number, c: number, e: Engine) => `c${a}-f${f}-g${b}-o${c}-${e}`;

function exportUnit(u: PlacedUnit): ExportedUnit {
  return {
    id: u.id,
    typeId: u.typeId,
    typeName: u.typeName,
    area: round(u.area),
    geometricArea: round(u.geometricArea),
    rings: u.rings.map((r) => r.map(pt)),
    entrance: u.entrance ? { a: pt(u.entrance.a), b: pt(u.entrance.b), inward: u.entrance.inward } : null,
    violations: u.violations,
    plannedAs: u.retypedFrom ?? null,
  };
}

const round = (v: number) => Math.round(v * 1000) / 1000;
const pt = (p: Point2D): Point2D => ({ x: round(p.x), y: round(p.y) });

export function exportCore(core: Shape, contours: Shape[], program: Program): ExportedCore {
  const plan = corePlan(core, contours);
  const strip = coreAccessStrip(core, contours, program);
  return {
    id: core.id,
    name: core.name,
    type: coreTypeOf(core).id,
    points: core.points.map(pt),
    plan: plan ? corePlanWorld(plan).map((e) => ({ kind: e.kind, points: e.points.map(pt) })) : null,
    accessStrip: strip ? strip.map(pt) : null,
  };
}

/**
 * The whole generation as one document. `onProgress` reports plans done
 * over plans total while the library is snapped.
 */
export function buildExport(catalog: Catalog, selection: Selection, onProgress?: (done: number, total: number) => void): ExportDoc {
  const { contours, cores, supportPoints, types } = catalog.inputs;
  const space = catalog.space;

  // Plan library: every slot the catalog holds, snapped on its own.
  const plans: ExportedPlan[] = [];
  const slots: { a: number; f: number; b: number; c: number; e: Engine }[] = [];
  space.floors.forEach((floors, a) =>
    floors.forEach((fo, f) =>
      fo.groupings.forEach((_g, b) =>
        (fo.orders[b] ?? [fo.groupings[b]]).forEach((_o, c) => {
          for (const e of ENGINES) slots.push({ a, f, b, c, e });
        }),
      ),
    ),
  );
  slots.forEach(({ a, f, b, c, e }, i) => {
    const raw = catalog.get(a, f, b, c, e);
    const recipe = floorSpec(space, a, f, b, c);
    let units: ExportedUnit[] = [];
    let corridors: Point2D[][] = [];
    let hit: string[] = [];
    let awkward: string[] = [];
    if (raw) {
      const snapped = snapToSupports([raw], supportPoints, contours, cores, types);
      const fl: FloorLayout = checkFacades(retypeUnits(snapped.floors[0], types), contours);
      units = fl.units.map(exportUnit);
      corridors = (fl.corridors ?? []).map((r) => r.map(pt));
      hit = [...(snapped.coverage.hitOnFloor[0] ?? [])];
      awkward = [...snapped.coverage.awkward];
    }
    plans.push({
      id: planId(a, f, b, c, e),
      combo: a,
      floor: f,
      grouping: b,
      order: c,
      engine: e,
      recipe: (recipe.groups ?? [recipe.units]).map((g) => g.map((u) => u.name)),
      units,
      corridors,
      supports: { hit, awkward },
      unplaced: Math.max(0, recipe.units.length - units.length),
    });
    if (i % 25 === 0) onProgress?.(i + 1, slots.length);
  });

  // Option table: the ranked buildings in the browsing order of the app,
  // each with its floors as snapped together.
  const total = totalOptions(space);
  const options: ExportDoc["options"] = [];
  for (let i = 0; i < total; i++) {
    const sel = decodeSelection(space, i);
    const rank = buildingIndexOf(space, sel);
    const ready = rank >= 0 ? catalog.building(sel.combo, rank) : null;
    const b = space.buildings?.[sel.combo]?.[rank];
    options.push({
      index: i,
      combo: sel.combo,
      rank,
      plans: sel.floors.map((ch, f) => planId(sel.combo, f, ch.grouping, ch.order, ch.engine)),
      score: b ? round(b.score) : 0,
      floors: (ready?.floors ?? []).map((fl) => ({ floor: fl.floor, units: fl.units.map(exportUnit), corridors: (fl.corridors ?? []).map((r) => r.map(pt)) })),
      supports: ready?.supports ?? { served: [], unserved: [], awkward: [], moved: 0, swapped: 0 },
    });
  }

  // The building on screen, floors snapped together.
  const assembled = assembleLayout(catalog, selection);
  let current: ExportDoc["current"] = null;
  if (assembled) {
    const idx = options.findIndex(
      (o) => o.combo === selection.combo && o.plans.every((p, f) => p === planId(selection.combo, f, selection.floors[f]?.grouping ?? 0, selection.floors[f]?.order ?? 0, selection.floors[f]?.engine ?? "freeform")),
    );
    current = {
      index: idx,
      selection,
      floors: assembled.floors.map((fl, f) => ({
        floor: fl.floor,
        plan: planId(selection.combo, f, selection.floors[f]?.grouping ?? 0, selection.floors[f]?.order ?? 0, selection.floors[f]?.engine ?? "freeform"),
        units: fl.units.map(exportUnit),
        corridors: (fl.corridors ?? []).map((r) => r.map(pt)),
      })),
      supports: {
        served: assembled.supports?.served ?? [],
        unserved: assembled.supports?.unserved ?? [],
        awkward: assembled.supports?.awkward ?? [],
      },
    };
  }

  return {
    format: "apartment-mix-layouts",
    version: 1,
    exportedAt: new Date().toISOString(),
    units: "m",
    gridStep: GRID_STEP,
    building: {
      floors: catalog.inputs.program.floors,
      contours: contours.map((c) => ({ id: c.id, name: c.name, points: c.points.map(pt) })),
      cores: cores.map((c) => exportCore(c, contours, catalog.inputs.program)),
      supportPoints: supportPoints.map((p) => ({ id: p.id, x: round(p.x), y: round(p.y) })),
    },
    types: types.map((t) => ({ id: t.id, name: t.name, color: t.color, targetArea: t.targetArea, minArea: t.minArea, maxArea: t.maxArea })),
    plans,
    options,
    current,
  };
}
