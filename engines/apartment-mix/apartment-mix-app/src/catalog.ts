import type { Combination, FloorCombo } from "./combinations";
import type { FloorLayout } from "./layout";
import type { PlacementResult } from "./placement";
import { solvePlacement } from "./placement";
import { solveFreeform, thinCount } from "./freeform";
import { wingDepth, wingsOf } from "./lshape";
import { solveFreeformWings } from "./wings";
import type { ApartmentType, Program, Shape, SupportPoint } from "./types";
import type { Combination as Combo, ComboUnit } from "./combinations";
import { MIN_UNIT_SPAN, bandSlack } from "./layout";
import { snapToSupports } from "./snap";
import { FACADE_RULE, checkFacades, failsFacade } from "./frontage";
import { boundingBox } from "./geometry";
import { wallFactorFor } from "./walls";
import type { Building, Engine, Grouping, Selection, VariantSpace } from "./variants";
import { CANDIDATES, ENGINES, MAX_OPTIONS, buildVariantSpace, buildingIndexOf, clampSelection, floorSpec } from "./variants";
import { NEAR_COPY_THRESHOLD, filterNearCopies } from "./nearCopies";

/**
 * Every option of the variant space, placed: one floor layout per
 * (combination, floor, grouping, order, engine).
 *
 * `fillAll` places the whole space in one engine call per engine (geometry
 * built once) — what "Generate" does, and what an export will read. Between
 * generates, input changes (a dragged core, a slider) invalidate the catalog
 * and only the slots actually on screen are recomputed, on demand, so the
 * app stays responsive.
 */
export type CatalogInputs = {
  contours: Shape[];
  cores: Shape[];
  program: Program;
  supportPoints: SupportPoint[];
  /** The brief's types — a unit that lands in another type's band is re-typed to it. */
  types: ApartmentType[];
};

/**
 * A placed unit whose net area left its own band but sits inside another
 * type's band becomes that type: the geometry is what it is, and a "4r" of
 * 58 m² is a 2r. The band violation goes; the original type is remembered.
 * Units that fit no band at all keep their type and their warning.
 */
export function retypeUnits(layout: FloorLayout, types: ApartmentType[]): FloorLayout {
  const isBand = (v: string) => /minimum|maximum/.test(v);
  let changed = false;
  const units = layout.units.map((u) => {
    if (!u.violations.some(isBand)) return u;
    // The type follows the area ranges: the band the area falls in, else the
    // nearest band (the largest type above every band, the smallest below).
    // Distance outside a band, after the tolerance that also governs the red markers.
    const distance = (t: ApartmentType) =>
      Math.max(0, t.minArea - bandSlack(t.minArea) - u.area, u.area - t.maxArea - bandSlack(t.maxArea));
    const fits = [...types].sort(
      (a, b) => distance(a) - distance(b) || Math.abs(a.targetArea - u.area) - Math.abs(b.targetArea - u.area),
    );
    const t = fits[0];
    if (!t || t.id === u.typeId) return u;
    changed = true;
    const inBand = distance(t) <= 0;
    return {
      ...u,
      typeId: t.id,
      typeName: t.name,
      color: t.color,
      targetArea: t.targetArea,
      violations: inBand
        ? u.violations.filter((v) => !isBand(v))
        : u.violations.map((v) =>
            isBand(v)
              ? u.area < t.minArea
                ? `under its ${t.minArea.toFixed(0)} m² net minimum`
                : `over its ${t.maxArea.toFixed(0)} m² net maximum`
              : v,
          ),
      retypedFrom: u.retypedFrom ?? u.typeName,
    };
  });
  return changed ? { ...layout, units } : layout;
}

/**
 * What Generate did with the ranked buildings: how many it made, how many
 * it kept, how many it dropped as near copies of a better one (or over the
 * cap), and how many of the kept still have a shape defect.
 */
export type GenerateReport = {
  generated: number;
  kept: number;
  nearCopies: number;
  overCap: number;
  /** Kept options with at least one shape defect (shapeDefects) on some storey. */
  unclean: number;
  /** Time of the near-copy step, ms. */
  nearCopyMs: number;
};

/** Where a Generate run stands, for the progress display. */
export type GenerateProgress = { stage: string; fraction: number };

/** A ranked building, placed and snapped with its floors together. */
export type BuildingResult = {
  floors: FloorLayout[];
  supports: NonNullable<PlacementResult["supports"]>;
};

/** Everything a catalog holds, as plain data — what a worker hands back. */
export type CatalogSnapshot = {
  space: VariantSpace;
  entries: [string, FloorLayout | null][];
  preferred: [string, Engine][];
  /** Snapped floors of every ranked building, keyed combo:rank. */
  buildings: [string, BuildingResult][];
  axis: "x" | "y";
  fragmentCount: number;
  warnings: Record<Engine, string[]>;
  fillMs: number | null;
  /** What Generate kept and dropped; absent for catalogs not made by Generate. */
  report?: GenerateReport | null;
};

export type Catalog = {
  /** The space this catalog was built for — selections are read against it. */
  space: VariantSpace;
  /** The building this catalog was placed for. */
  inputs: CatalogInputs;
  /** Layout for one slot, computed on first use. */
  get: (a: number, f: number, b: number, c: number, engine: Engine) => FloorLayout | null;
  /** Place every slot now, in batches so progress can be reported. */
  fillAll: (onProgress?: (done: number, total: number, engine: Engine) => void) => void;
  /** Plain-data copy, to cross a worker boundary. */
  snapshot: () => CatalogSnapshot;
  /** The snapped floors of ranked building `k` of floor group `a`, when Generate produced it. */
  building: (a: number, k: number) => BuildingResult | null;
  /** Slots placed so far / total. */
  progress: () => { done: number; total: number };
  axis: () => "x" | "y";
  fragmentCount: () => number;
  /** Engine-level warnings (per engine), e.g. "no cores drawn". */
  warnings: Record<Engine, string[]>;
  /** Wall-clock cost of the last fillAll, ms; null until one ran. */
  fillMs: () => number | null;
  setFillMs: (ms: number) => void;
  /** What Generate kept and dropped (null when this catalog was not ranked by Generate). */
  report: () => GenerateReport | null;
  /**
   * The engine a ranked option was kept for. Both engines can still be viewed
   * for every option, but stepping through options shows this one.
   */
  preferred: (a: number, f: number, b: number, c: number) => Engine;
};

/** Share of kept options per grouping that show the Fragments (vertical cut) plan. */
export const STRIPS_SHARE = 0.4;

type Slot = { a: number; f: number; b: number; c: number };

const slotKey = (a: number, f: number, b: number, c: number, engine: Engine) => `${a}:${f}:${b}:${c}:${engine}`;

/** Recipes placed per engine call while filling — small enough to report progress between. */
const FILL_BATCH = 48;

export function createCatalog(
  inputs: CatalogInputs,
  space: VariantSpace,
  prefilled?: Map<string, FloorLayout | null>,
  preferredEngines?: Map<string, Engine>,
  state?: Pick<CatalogSnapshot, "axis" | "fragmentCount" | "warnings" | "fillMs" | "report"> & { buildings?: Map<string, BuildingResult> },
): Catalog {
  const cache = prefilled ?? new Map<string, FloorLayout | null>();
  const preferredMap = preferredEngines ?? new Map<string, Engine>();
  const buildingMap = state?.buildings ?? new Map<string, BuildingResult>();
  const warnings: Record<Engine, string[]> = state?.warnings ?? { freeform: [], strips: [] };
  let axis: "x" | "y" = state?.axis ?? "x";
  let fragmentCount = state?.fragmentCount ?? 0;
  let fillMs: number | null = state?.fillMs ?? null;
  const report: GenerateReport | null = state?.report ?? null;

  const allSlots = (): Slot[] => {
    const out: Slot[] = [];
    space.floors.forEach((floors, a) =>
      floors.forEach((fo, f) =>
        fo.groupings.forEach((_g, b) => (fo.orders[b] ?? [fo.groupings[b]]).forEach((_o, c) => out.push({ a, f, b, c }))),
      ),
    );
    return out;
  };

  // An L-shaped floor is planned as two wings by Apartments-first; the
  // Fragments engine cuts along one frame and declines it (wings.ts).
  const wings = wingsOf(inputs.contours, inputs.cores);
  const declined = (why: string): PlacementResult => ({
    floors: [],
    axis: "x",
    fragmentCount: 0,
    corridorArea: 0,
    warnings: [why],
    unplaced: 0,
  });

  /** Run one engine over a bundle of recipes; results come back in recipe order. */
  const run = (engine: Engine, recipes: FloorCombo[]): PlacementResult => {
    const bundle: Combination = { index: 0, label: "catalog", floors: recipes, spread: 0, warnings: [] };
    const raw = !wings
      ? engine === "freeform"
        ? solveFreeform({ ...inputs, combination: bundle })
        : solvePlacement({ ...inputs, combination: bundle, coreStrategy: "balanced" })
      : "why" in wings
        ? declined(wings.why)
        : engine === "freeform"
          ? solveFreeformWings({ cuts: wings.cuts, program: inputs.program, combination: bundle, supportPoints: inputs.supportPoints })
          : declined("Fragments plans bars only; an L-shaped floor is planned by Apartments-first.");
    const result: PlacementResult = { ...raw, floors: raw.floors.map((fl) => checkFacades(retypeUnits(fl, inputs.types), inputs.contours)) };
    axis = result.axis;
    fragmentCount = Math.max(fragmentCount, result.fragmentCount);
    // Floor-specific messages are keyed by the recipe's floor number, which
    // repeats across recipes — keep only the general ones.
    warnings[engine] = result.warnings.filter((w) => !/^Floor \d/.test(w));
    return result;
  };

  const get: Catalog["get"] = (a, f, b, c, engine) => {
    const key = slotKey(a, f, b, c, engine);
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    if (!space.floors[a]?.[f]?.groupings[b]) return null;
    const result = run(engine, [floorSpec(space, a, f, b, c)]);
    const layout = result.floors[0] ?? null;
    cache.set(key, layout);
    return layout;
  };

  const fillAll: Catalog["fillAll"] = (onProgress) => {
    const t0 = performance.now();
    const slots = allSlots();
    const recipes = slots.map((s) => floorSpec(space, s.a, s.f, s.b, s.c));
    const total = slots.length * ENGINES.length;
    let done = 0;
    for (const engine of ENGINES) {
      const pending = slots.map((s, k) => ({ s, k })).filter(({ s }) => !cache.has(slotKey(s.a, s.f, s.b, s.c, engine)));
      done += slots.length - pending.length;
      for (let i = 0; i < pending.length; i += FILL_BATCH) {
        const batch = pending.slice(i, i + FILL_BATCH);
        const result = run(engine, batch.map(({ k }) => recipes[k]));
        batch.forEach(({ s }, j) => cache.set(slotKey(s.a, s.f, s.b, s.c, engine), result.floors[j] ?? null));
        done += batch.length;
        onProgress?.(done, total, engine);
      }
    }
    fillMs = performance.now() - t0;
  };

  const snapshot = (): CatalogSnapshot => ({
    space,
    entries: [...cache.entries()],
    preferred: [...preferredMap.entries()],
    buildings: [...buildingMap.entries()],
    axis,
    fragmentCount,
    warnings,
    fillMs,
    report,
  });

  return {
    space,
    inputs,
    get,
    fillAll,
    snapshot,
    building: (a, k) => buildingMap.get(`${a}:${k}`) ?? null,
    progress: () => ({ done: cache.size, total: allSlots().length * ENGINES.length }),
    axis: () => axis,
    fragmentCount: () => fragmentCount,
    warnings,
    fillMs: () => fillMs,
    setFillMs: (ms: number) => {
      fillMs = ms;
    },
    report: () => report,
    preferred: (a, f, b, c) => preferredMap.get(`${a}:${f}:${b}:${c}`) ?? "freeform",
  };
}

/** A catalog again, from a worker's snapshot. */
export function restoreCatalog(inputs: CatalogInputs, snap: CatalogSnapshot): Catalog {
  return createCatalog(inputs, snap.space, new Map(snap.entries), new Map(snap.preferred), {
    ...snap,
    buildings: new Map(snap.buildings ?? []),
  });
}

/** Floor plans of one floor group ranked as whole buildings: how many pairs are snapped, and kept. */
export const BUILDINGS_PER_COMBO = MAX_OPTIONS * MAX_OPTIONS;

/**
 * The limits of Generate. `floorGroups` and `buildingsPerGroup` are the
 * numbers that made 5 x 25 = 125 options; `maxOptions` caps the total;
 * `nearCopyThreshold` drops a building whose storeys are on average within
 * this share of a better one (nearCopies.ts; 0 drops only exact copies,
 * a negative value switches the step off).
 */
export type GenerateSettings = {
  floorGroups: number;
  buildingsPerGroup: number;
  maxOptions: number;
  nearCopyThreshold: number;
  /** Floor groups that are placed before the best `floorGroups` are kept. */
  floorGroupCandidates: number;
  /** Per floor, the best plans that enter the pairing. */
  floorCandidates: number;
};
export const DEFAULT_GENERATE_SETTINGS: GenerateSettings = {
  floorGroupCandidates: CANDIDATES.combos,
  floorCandidates: 8,
  floorGroups: MAX_OPTIONS,
  buildingsPerGroup: BUILDINGS_PER_COMBO,
  maxOptions: 100,
  nearCopyThreshold: NEAR_COPY_THRESHOLD,
};
/** The limits before near copies were dropped: 125 options, every one kept. */
export const UNFILTERED_SETTINGS: GenerateSettings = {
  floorGroupCandidates: CANDIDATES.combos,
  floorCandidates: 8,
  floorGroups: MAX_OPTIONS,
  buildingsPerGroup: BUILDINGS_PER_COMBO,
  maxOptions: Infinity,
  nearCopyThreshold: -1,
};
/** Per floor, the best plans that enter the pairing. */
export const FLOOR_CANDIDATES = 8;
/** Pairs per floor group that are always snapped and scored (the rest is cut by placement score). */
export const SNAP_CANDIDATES = 30;
/** Pairs a floor group snaps at most while it still lacks BUILDINGS_PER_COMBO buildings without an amber column. */
export const SNAP_LIMIT = 64;
/** Score penalties on a building: an amber column, an unserved column, a fragment repeated on two floors. */
export const YELLOW_PENALTY = 40;
export const UNSERVED_PENALTY = 4;
export const SAME_FRAGMENT_PENALTY = 15;
/** Shown when every building keeps an amber column and the least bad ones are offered. */
export const AMBER_WARNING =
  "No option avoids amber columns — every building leaves a support column with no wall on any floor and no room for one. Showing the least bad.";
/**
 * Score per apartment whose facade cannot hold its rooms with a window
 * (frontage.ts), on top of its violation: as bad as a missing unit, so floors
 * that pass rank before floors that do not.
 */
export const FACADE_PENALTY = 50;
/** Shown when every building keeps an apartment whose facade cannot hold its rooms. */
export const FACADE_WARNING =
  "No option gives every apartment enough facade for its rooms with a window. Showing the least bad.";

/** Per core, the outline of the units around it — equal on two floors means the fragment repeats. */
function fragmentSignatures(layout: FloorLayout): Map<string, string> {
  const byCore = new Map<string, string[]>();
  for (const u of layout.units) {
    const sig = u.rings.flat().map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(";");
    for (const id of u.coreIds) byCore.set(id, [...(byCore.get(id) ?? []), sig]);
  }
  return new Map([...byCore.entries()].map(([id, sigs]) => [id, sigs.sort().join("|")]));
}

/** Fragments that are the same on two floors of the building. */
export function repeatedFragments(floors: FloorLayout[]): number {
  const sigs = floors.map(fragmentSignatures);
  let n = 0;
  for (let f = 0; f < sigs.length; f++)
    for (let g = f + 1; g < sigs.length; g++)
      for (const [id, s] of sigs[f]) if (sigs[g].get(id) === s && floors[f].units.filter((u) => u.coreIds.includes(id)).length >= 2) n++;
  return n;
}

// ─── Ranking ──────────────────────────────────────────────────────────────────

/** Corners of a ring after dropping collinear points (a rectangle has 4). */
function cornerCount(ring: { x: number; y: number }[]): number {
  const pts = ring.length > 1 && ring[0].x === ring[ring.length - 1].x && ring[0].y === ring[ring.length - 1].y ? ring.slice(0, -1) : ring;
  let n = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[(i + pts.length - 1) % pts.length];
    const b = pts[i];
    const c = pts[(i + 1) % pts.length];
    if (Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) > 1e-6) n++;
  }
  return n;
}

// ─── Shape defects ────────────────────────────────────────────────────────────

/** A piece of a wall up to this long between two other pieces of the same wall is a Z step (three grid cells). */
const STEP_MAX = 1.875 + 1e-6;
/** An end piece of a wall shorter than this is a hook. */
const HOOK_MAX = 1.2 - 1e-6;
/**
 * Score per shape defect of a floor: a Z step or a hook in a party or
 * corridor wall, a part of an apartment thinner than 1.875 m (a leg into a
 * bay). Dearer than a re-typed unit, so an unclean plan ranks after a clean
 * one of nearly the same fit; capped at DEFECT_CAP, below one violation.
 */
export const DEFECT_PENALTY = 4;
/** The most a floor's shape defects cost together: less than one violation (10), so a violation always weighs more. */
export const DEFECT_CAP = 8;

type XY = { x: number; y: number };

function inRings(rings: XY[][], x: number, y: number): boolean {
  let c = false;
  for (const r of rings)
    for (let i = 0, j = r.length - 1; i < r.length; j = i++)
      if (r[i].y > y !== r[j].y > y && x < ((r[j].x - r[i].x) * (y - r[i].y)) / (r[j].y - r[i].y) + r[i].x) c = !c;
  return c;
}

/** A ring's corners: closing point and collinear points dropped. */
function corners(ring: XY[]): XY[] {
  const raw = ring.length > 1 && ring[0].x === ring[ring.length - 1].x && ring[0].y === ring[ring.length - 1].y ? ring.slice(0, -1) : ring;
  return raw.filter((b, i) => {
    const a = raw[(i + raw.length - 1) % raw.length];
    const c = raw[(i + 1) % raw.length];
    return Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) > 1e-6;
  });
}

const defectCache = new WeakMap<FloorLayout, number>();

/**
 * Shape defects of one floor, as an architect would redraw them: Z steps
 * (a piece of at most 1.875 m between two other pieces of one wall) and
 * hooks (an end piece under 1.2 m) in the walls between two apartments and
 * between an apartment and the corridor, and thin parts of an apartment
 * (freeform.ts `thinCount`: strips under 1.875 m, legs under 2.5 m and 3 m²). A wall is the run of outline edges an
 * apartment shares with one neighbour; party walls are counted once.
 */
export function shapeDefects(layout: FloorLayout): number {
  const hit = defectCache.get(layout);
  if (hit !== undefined) return hit;
  const units = layout.units;
  const corridors = layout.corridors ?? [];
  const t = 0.625 / 4;
  /** Who is across the edge a-b from unit i: another unit's index, -2 for the corridor, -1 for anything else. */
  const across = (i: number, a: XY, b: XY): number => {
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = -(b.y - a.y) / L;
    const ny = (b.x - a.x) / L;
    for (const sgn of [1, -1]) {
      const px = mx + sgn * nx * t;
      const py = my + sgn * ny * t;
      if (inRings(units[i].rings, px, py)) continue;
      const j = units.findIndex((u, k) => k !== i && inRings(u.rings, px, py));
      if (j >= 0) return j;
      return corridors.length > 0 && inRings(corridors, px, py) ? -2 : -1;
    }
    return -1;
  };
  // Every vertex of every outline: an edge is split where a neighbour's corner lies on it.
  const verts: XY[] = [...units.flatMap((u) => u.rings.flat()), ...corridors.flat()];
  const splitEdge = (a: XY, b: XY): XY[] => {
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    const ts = verts
      .map((p) => {
        const tt = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (L * L);
        const off = Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / L;
        return off < 1e-6 && tt > 1e-6 && tt < 1 - 1e-6 ? tt : -1;
      })
      .filter((tt) => tt > 0)
      .sort((x, y) => x - y);
    return [a, ...ts.map((tt) => ({ x: a.x + tt * (b.x - a.x), y: a.y + tt * (b.y - a.y) }))];
  };
  let n = 0;
  units.forEach((u, i) => {
    for (const ring of u.rings) {
      const cs = corners(ring);
      if (cs.length < 3) continue;
      // Pieces: maximal straight stretches with one neighbour.
      type Piece = { len: number; who: number; dx: number; dy: number };
      const pieces: Piece[] = [];
      cs.forEach((a, k) => {
        const b = cs[(k + 1) % cs.length];
        const pts = [...splitEdge(a, b), b];
        const L = Math.hypot(b.x - a.x, b.y - a.y);
        const dx = (b.x - a.x) / L;
        const dy = (b.y - a.y) / L;
        for (let q = 0; q + 1 < pts.length; q++) {
          const who = across(i, pts[q], pts[q + 1]);
          const len = Math.hypot(pts[q + 1].x - pts[q].x, pts[q + 1].y - pts[q].y);
          const last = pieces[pieces.length - 1];
          if (last && q > 0 && last.who === who) last.len += len;
          else pieces.push({ len, who, dx, dy });
        }
      });
      // Close the loop: the first and last piece may be one straight stretch.
      if (pieces.length > 1) {
        const f = pieces[0];
        const l = pieces[pieces.length - 1];
        if (f.who === l.who && Math.abs(f.dx - l.dx) < 1e-9 && Math.abs(f.dy - l.dy) < 1e-9) {
          f.len += l.len;
          pieces.pop();
        }
      }
      const m = pieces.length;
      const start = pieces.findIndex((p, k) => p.who !== pieces[(k + m - 1) % m].who);
      if (start < 0) continue;
      for (let k = 0; k < m; ) {
        const e0 = (start + k) % m;
        const who = pieces[e0].who;
        let r = 1;
        while (r < m - k && pieces[(e0 + r) % m].who === who) r++;
        k += r;
        if (who === -1 || (who >= 0 && who < i) || r < 2) continue;
        for (let q = 0; q < r; q++) {
          const l = pieces[(e0 + q) % m].len;
          if (q === 0 || q === r - 1) {
            if (l < HOOK_MAX) n++;
          } else if (l <= STEP_MAX) n++;
        }
      }
    }
    n += thinCount(u.rings.map((r) => [r.map((p) => [p.x, p.y] as [number, number])]));
  });
  defectCache.set(layout, n);
  return n;
}

/**
 * How bad one placed floor is — lower is better. Missing units and band
 * violations dominate; then re-typing, area drift and jagged outlines. A
 * floor whose largest apartment stands at a building end earns a bonus.
 */
/** Bonus when the floor's largest apartment stands at a building end (the preferred picture). */
const LARGEST_AT_END_BONUS = 6;

/** Score per m² of corridor on a floor. */
export const CORRIDOR_WEIGHT = 0.5;

export function scoreLayout(layout: FloorLayout | null, recipe: FloorCombo, _engine: Engine): number {
  if (!layout) return 1e6;
  let s = 50 * Math.max(0, recipe.units.length - layout.units.length);
  if (layout.units.length > 1) {
    const pts = layout.units.flatMap((u) => u.rings.flat());
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const alongX = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
    const along = (p: { x: number; y: number }) => (alongX ? p.x : p.y);
    const lo = alongX ? Math.min(...xs) : Math.min(...ys);
    const hi = alongX ? Math.max(...xs) : Math.max(...ys);
    // The brief's largest unit, whatever it was re-typed to after placement.
    const size = (u: FloorLayout["units"][number]) => u.briefArea ?? u.targetArea;
    const largest = layout.units.reduce((m, u) => (size(u) > size(m) ? u : m));
    const us = largest.rings.flat().map(along);
    if (Math.min(...us) <= lo + 1e-6 || Math.max(...us) >= hi - 1e-6) s -= LARGEST_AT_END_BONUS;
  }
  // Corridor is dead area: long stubs reaching far-off doors rank lower.
  s += CORRIDOR_WEIGHT * (layout.corridorArea ?? 0);
  for (const u of layout.units) {
    // A violation outweighs every shape defect the floor could have (DEFECT_CAP).
    s += (10 + DEFECT_CAP) * u.violations.length;
    if (failsFacade(u)) s += FACADE_PENALTY;
    // A re-typed unit is legal but bends the brief — cheaper than a violation, dearer than drift.
    if (u.retypedFrom) s += 3;
    s += (4 * Math.abs(u.area - u.targetArea)) / Math.max(1, u.targetArea);
    const corners = u.rings.reduce((sum, r) => sum + cornerCount(r), 0);
    s += 0.5 * Math.max(0, corners - 4);
  }
  s += Math.min(DEFECT_CAP, DEFECT_PENALTY * shapeDefects(layout));
  return s;
}

/**
 * Generate: try CANDIDATES at every step, place them all with both engines,
 * and keep the MAX_OPTIONS best — orders within a grouping, groupings within
 * a floor, then floor groups for the building — each list sorted best first.
 * Returns a catalog over the pruned space with every kept slot already placed.
 */
export function buildRankedCatalog(
  inputs: CatalogInputs,
  combos: Combo[],
  coreCount: number,
  onProgress?: (p: GenerateProgress) => void,
  settings: Partial<GenerateSettings> = {},
): Catalog {
  if (combos.length > 0 && combos.every((c) => c.sameFloors) && combos[0].floors.length > 1) {
    return buildRankedSame(inputs, combos, coreCount, onProgress, settings);
  }
  const t0 = performance.now();
  const limits: GenerateSettings = { ...DEFAULT_GENERATE_SETTINGS, ...settings };
  onProgress?.({ stage: "Dealing candidates", fraction: 0 });

  // Structural pre-filter: the first unit of the first row and the last unit
  // of the last row stand full-depth at the building ends. A unit whose
  // maximum cannot span the depth at the minimum overall width can never work there.
  const pts = inputs.contours.flatMap((c) => c.points);
  const box = pts.length ? boundingBox(pts) : null;
  // An L's end units span the depth of a leg, not of its bounding box.
  const wings = wingsOf(inputs.contours, inputs.cores);
  const depth =
    wings && "wings" in wings ? wingDepth(wings.wings) : box ? Math.min(box.maxX - box.minX, box.maxY - box.minY) : 0;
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

  const wide = buildVariantSpace(combos, coreCount, { ...CANDIDATES, combos: limits.floorGroupCandidates }, depth > 0 ? { grouping: groupingOk, order: orderOk } : {});
  const staging = createCatalog(inputs, wide);
  // Placing is nearly all of the work; ranking and pruning take the last bit.
  staging.fillAll((done, total, engine) =>
    onProgress?.({
      stage: engine === "freeform" ? "Placing with Apartments-first" : "Placing with Fragments",
      fraction: 0.02 + (0.53 * done) / Math.max(1, total),
    }),
  );
  onProgress?.({ stage: "Ranking the floor plans", fraction: 0.56 });

  const score = (a: number, f: number, b: number, c: number, e: Engine) =>
    scoreLayout(staging.get(a, f, b, c, e), floorSpec(wide, a, f, b, c), e);
  /** Two options whose plans coincide are one option. */
  const planSignature = (a: number, f: number, b: number, c: number, e: Engine) => {
    const L = staging.get(a, f, b, c, e);
    return L
      ? L.units
          // Geometry only: the same outline labelled 4r once and 5r once is one plan.
          .map((u) => u.rings.flat().map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(";"))
          .sort()
          .join("|")
      : "-";
  };

  // An option is (order, engine). Each grouping keeps MAX_OPTIONS of them:
  // the best plans of each engine, with about STRIPS_SHARE of the seats for
  // the Fragments engine so the vertical-cut family is always represented.
  // When one engine has too few distinct plans the other fills the seats.
  const stripsSeats = Math.round(MAX_OPTIONS * STRIPS_SHARE);
  type Pick = { c: number; engine: Engine };
  type Keep = { b: number; cs: Pick[]; score: number };
  const keptPerFloor: Keep[][][] = wide.floors.map((floors, a) =>
    floors.map((fo, f) => {
      const seenPlans = new Set<string>();
      const groupings: Keep[] = fo.groupings.map((_g, b) => {
        const perEngine = (e: Engine): { pick: Pick; score: number }[] => {
          const ranked = (fo.orders[b] ?? []).map((_o, c) => ({ pick: { c, engine: e }, score: score(a, f, b, c, e) }));
          ranked.sort((x, y) => x.score - y.score);
          const out: { pick: Pick; score: number }[] = [];
          for (const r of ranked) {
            const sig = planSignature(a, f, b, r.pick.c, e);
            if (seenPlans.has(sig)) continue;
            seenPlans.add(sig);
            out.push(r);
          }
          return out;
        };
        // Complete plans (every unit placed) fill the seats first, whatever
        // the engine; incomplete ones only when nothing else is left.
        const complete = (r: { pick: Pick }) => {
          const L = staging.get(a, f, b, r.pick.c, r.pick.engine);
          return !!L && L.units.length >= floorSpec(wide, a, f, b, r.pick.c).units.length;
        };
        const seats = (pool: { strips: typeof ranked; freeform: typeof ranked }, open: number) => {
          const nStrips = Math.min(pool.strips.length, Math.max(Math.min(stripsSeats, open), open - pool.freeform.length));
          const nFree = Math.min(pool.freeform.length, open - nStrips);
          return [...pool.freeform.slice(0, nFree), ...pool.strips.slice(0, nStrips)];
        };
        type Ranked = { pick: Pick; score: number }[];
        const ranked: Ranked = [];
        const strips = perEngine("strips");
        const freeform = perEngine("freeform");
        const first = seats({ strips: strips.filter(complete), freeform: freeform.filter(complete) }, MAX_OPTIONS);
        const rest = seats(
          { strips: strips.filter((r) => !complete(r)), freeform: freeform.filter((r) => !complete(r)) },
          MAX_OPTIONS - first.length,
        );
        const chosen = [...first, ...rest].sort((x, y) => x.score - y.score);
        return { b, cs: chosen.map((k) => k.pick), score: chosen[0]?.score ?? 1e6 };
      });
      return groupings
        .filter((k) => k.cs.length > 0)
        .sort((x, y) => x.score - y.score)
        .slice(0, MAX_OPTIONS);
    }),
  );
  const comboScores = keptPerFloor.map((floors, a) => ({
    a,
    score: floors.reduce((sum, ks) => sum + (ks[0]?.score ?? 1e6), 0),
  }));
  comboScores.sort((x, y) => x.score - y.score);
  const keptCombos = comboScores.slice(0, limits.floorGroups).map((k) => k.a);

  // ── Buildings: the floors of a floor group are not independent — the mix
  // ties them, and a support column one floor serves frees the others. So
  // per floor group the best plans of each floor are paired, every pair is
  // snapped with its floors together, and the best pairs are kept as the
  // ranked options.
  const { contours, cores, supportPoints, types } = inputs;
  type Cand = { bi: number; ci: number; engine: Engine; score: number; layout: FloorLayout; recipe: FloorCombo };
  /** `facade`: apartments whose facade cannot hold their rooms, over all floors. */
  type Scored = { building: Building; result: BuildingResult; facade: number };
  const scoredPerCombo: Scored[][] = [];
  let snapped = 0;
  const snapTotal = keptCombos.length * SNAP_CANDIDATES;
  keptCombos.forEach((a) => {
    // Candidates per floor: the kept plans, best first, under their new indices.
    const perFloor: Cand[][] = keptPerFloor[a].map((keeps, f) => {
      const cands: Cand[] = [];
      keeps.forEach((k, bi) =>
        k.cs.forEach((p, ci) => {
          const layout = staging.get(a, f, k.b, p.c, p.engine);
          if (!layout) return;
          const recipe = floorSpec(wide, a, f, k.b, p.c);
          cands.push({ bi, ci, engine: p.engine, score: scoreLayout(layout, recipe, p.engine), layout, recipe });
        }),
      );
      cands.sort((x, y) => x.score - y.score);
      return cands.slice(0, limits.floorCandidates);
    });
    // Every combination of one candidate per floor, cheapest placement score first.
    let pairs: Cand[][] = [[]];
    for (const cands of perFloor) pairs = pairs.flatMap((p) => cands.map((c) => [...p, c]));
    pairs.sort((x, y) => x.reduce((s, c) => s + c.score, 0) - y.reduce((s, c) => s + c.score, 0));
    const scored: Scored[] = [];
    // The best SNAP_CANDIDATES pairs always; more, up to SNAP_LIMIT, while the
    // floor group still lacks a full set of buildings without amber columns
    // and without an apartment whose facade cannot hold its rooms.
    let clean = 0;
    for (let k = 0; k < Math.min(pairs.length, SNAP_LIMIT); k++) {
      if (k >= SNAP_CANDIDATES && clean >= limits.buildingsPerGroup) break;
      const pair = pairs[k];
      const snap = snapToSupports(pair.map((c) => c.layout), supportPoints, contours, cores, types);
      const floors = snap.floors.map((fl) => checkFacades(retypeUnits(fl, types), contours));
      const placement = floors.reduce((s, fl, f) => s + scoreLayout(fl, pair[f].recipe, pair[f].engine), 0);
      const yellow = snap.coverage.awkward.size;
      const facade = floors.reduce((s, fl) => s + fl.units.filter(failsFacade).length, 0);
      if (yellow === 0 && facade === 0) clean++;
      const unserved = snap.coverage.unserved.size;
      const repeats = repeatedFragments(floors);
      const score = placement + YELLOW_PENALTY * yellow + UNSERVED_PENALTY * unserved + SAME_FRAGMENT_PENALTY * repeats;
      scored.push({
        building: { floors: pair.map((c) => ({ grouping: c.bi, order: c.ci, engine: c.engine })), score, yellow, unserved },
        result: {
          floors,
          supports: {
            hitOnFloor: snap.coverage.hitOnFloor.map((s) => [...s]),
            awkward: [...snap.coverage.awkward],
            served: [...snap.coverage.served],
            unserved: [...snap.coverage.unserved],
            moved: snap.moved,
            swapped: snap.swapped,
          },
        },
        facade,
      });
      snapped++;
      if (snapped % 5 === 0)
        onProgress?.({ stage: "Snapping buildings to the columns", fraction: Math.min(0.95, 0.58 + (0.37 * snapped) / Math.max(1, snapTotal)) });
    }
    scored.sort((x, y) => x.building.score - y.building.score);
    scoredPerCombo.push(scored);
  });
  onProgress?.({ stage: "Ranking the options", fraction: 0.97 });

  // No option keeps an amber column (no wall on it on any floor, no room for
  // one beside it) while any floor group has a building without one: amber
  // buildings are dropped, and a floor group left with none is dropped whole.
  // Only when no building of any group avoids them are the least bad kept,
  // with a warning.
  // The facade rule goes first, the same way: buildings with an apartment
  // whose facade cannot hold its rooms are dropped while any building of any
  // group passes; the amber rule then applies to what is left.
  const anyFacadeClean = scoredPerCombo.some((list) => list.some((s) => s.facade === 0));
  const passing = scoredPerCombo.map((list) => (anyFacadeClean ? list.filter((s) => s.facade === 0) : list));
  const anyClean = passing.some((list) => list.some((s) => s.building.yellow === 0));
  const ranked = keptCombos
    .map((a, ai) => ({ a, kept: (anyClean ? passing[ai].filter((s) => s.building.yellow === 0) : passing[ai]).slice(0, limits.buildingsPerGroup) }))
    .filter((g) => g.kept.length > 0);

  // Near copies: over all floor groups, best building first, one is dropped
  // when a better one already kept is within the threshold (nearCopies.ts);
  // the best is always kept, and no more than maxOptions in all.
  const generated = ranked.reduce((s, g) => s + g.kept.length, 0);
  const flat = ranked.flatMap((g, gi) => g.kept.map((k, r) => ({ gi, r, floors: k.result.floors, score: k.building.score })));
  const filtering = limits.nearCopyThreshold >= 0 || Number.isFinite(limits.maxOptions);
  const nc = filtering
    ? filterNearCopies(flat, inputs.contours, limits.nearCopyThreshold >= 0 ? limits.nearCopyThreshold : -Infinity, limits.maxOptions)
    : { keep: flat.map(() => true), nearCopies: 0, capped: 0, ms: 0 };
  const keepSet = new Set(flat.filter((_f, i) => nc.keep[i]).map((f) => `${f.gi}:${f.r}`));
  const groups = ranked
    .map((g, gi) => ({ a: g.a, kept: g.kept.filter((_k, r) => keepSet.has(`${gi}:${r}`)) }))
    .filter((g) => g.kept.length > 0);
  const keptCount = groups.reduce((s, g) => s + g.kept.length, 0);
  const report: GenerateReport = {
    generated,
    kept: keptCount,
    nearCopies: nc.nearCopies,
    overCap: nc.capped,
    unclean: groups.reduce((s, g) => s + g.kept.filter((k) => k.result.floors.some((fl) => shapeDefects(fl) > 0)).length, 0),
    nearCopyMs: Math.round(nc.ms),
  };
  const amberWarnings = [...(anyClean ? [] : [AMBER_WARNING]), ...(anyFacadeClean || !FACADE_RULE ? [] : [FACADE_WARNING])];
  if (groups.length > 0) for (const e of ENGINES) staging.warnings[e] = [...staging.warnings[e], ...amberWarnings];

  // Floor groups in order of their best building.
  groups.sort((x, y) => x.kept[0].building.score - y.kept[0].building.score);
  const orderedCombos = groups.map((g) => g.a);
  const orderedBuildings = groups.map((g) => g.kept.map((k) => k.building));
  const orderedResults = new Map<string, BuildingResult>();
  groups.forEach((g, i) => g.kept.forEach((k, r) => orderedResults.set(`${i}:${r}`, k.result)));

  const space: VariantSpace = {
    coreCount,
    combos: orderedCombos.map((a, i) => ({
      ...wide.combos[a],
      index: i,
      label: `Floor groups ${i + 1}`,
      warnings: [...wide.combos[a].warnings, ...amberWarnings],
    })),
    floors: orderedCombos.map((a) =>
      keptPerFloor[a].map((keeps, f) => ({
        groupings: keeps.map((k) => wide.floors[a][f].groupings[k.b]),
        orders: keeps.map((k) => k.cs.map((p) => wide.floors[a][f].orders[k.b][p.c])),
      })),
    ),
    buildings: orderedBuildings,
  };

  // Carry the placed layouts over under their new indices, and remember
  // which engine each option was kept for.
  const prefilled = new Map<string, FloorLayout | null>();
  const preferred = new Map<string, Engine>();
  orderedCombos.forEach((a, ai) =>
    keptPerFloor[a].forEach((keeps, f) =>
      keeps.forEach((k, bi) =>
        k.cs.forEach((p, ci) => {
          for (const e of ENGINES) prefilled.set(slotKey(ai, f, bi, ci, e), staging.get(a, f, k.b, p.c, e));
          preferred.set(`${ai}:${f}:${bi}:${ci}`, p.engine);
        }),
      ),
    ),
  );
  // Engine-level state (axis, fragment count, warnings) carries over from the staging pass.
  const catalog = createCatalog(inputs, space, prefilled, preferred, {
    axis: staging.axis(),
    fragmentCount: staging.fragmentCount(),
    warnings: staging.warnings,
    fillMs: null,
    buildings: orderedResults,
    report,
  });
  catalog.setFillMs(performance.now() - t0);
  return catalog;
}

/**
 * Generate for combinations marked `sameFloors`: the one recipe of each is
 * placed and ranked as a one-floor building by buildRankedCatalog itself
 * (every recipe is a floor group; all are kept unless `settings` says
 * otherwise, and every kept plan of the floor enters, not only the best
 * eight), and each plan it keeps is then repeated on every floor. A
 * column counts as served when the one plan has a wall on it. The score of a
 * building is its floor's score times the floors.
 */
function buildRankedSame(
  inputs: CatalogInputs,
  combos: Combo[],
  coreCount: number,
  onProgress?: (p: GenerateProgress) => void,
  settings: Partial<GenerateSettings> = {},
): Catalog {
  const t0 = performance.now();
  const n = combos[0].floors.length;
  const one = combos.map((c) => ({ ...c, floors: [c.floors[0]] }));
  const snap = buildRankedCatalog(inputs, one, coreCount, onProgress, {
    floorGroupCandidates: one.length,
    floorGroups: one.length,
    floorCandidates: BUILDINGS_PER_COMBO,
    ...settings,
  }).snapshot();
  const each = <T,>(make: (f: number) => T): T[] => Array.from({ length: n }, (_x, f) => make(f));
  const onFloor = (fl: FloorLayout, f: number): FloorLayout =>
    f === 0 ? fl : { ...fl, floor: f, units: fl.units.map((u) => ({ ...u, id: u.id.replace(/^f0-/, `f${f}-`) })) };
  const space: VariantSpace = {
    ...snap.space,
    combos: snap.space.combos.map((c) => ({ ...c, floors: each((f) => ({ ...c.floors[0], floor: f })) })),
    floors: snap.space.floors.map((fs) => each(() => fs[0])),
    buildings: (snap.space.buildings ?? []).map((list) =>
      list.map((b) => ({ ...b, floors: each(() => b.floors[0]), score: b.score * n })),
    ),
  };
  const entries = snap.entries.flatMap(([key, layout]) => {
    const [a, , b, c, e] = key.split(":");
    return each((f): [string, FloorLayout | null] => [`${a}:${f}:${b}:${c}:${e}`, layout ? onFloor(layout, f) : null]);
  });
  const preferred = snap.preferred.flatMap(([key, engine]) => {
    const [a, , b, c] = key.split(":");
    return each((f): [string, Engine] => [`${a}:${f}:${b}:${c}`, engine]);
  });
  const buildings = snap.buildings.map(([key, r]): [string, BuildingResult] => [
    key,
    { ...r, floors: each((f) => onFloor(r.floors[0], f)) },
  ]);
  const catalog = restoreCatalog(inputs, { ...snap, space, entries, preferred, buildings });
  catalog.setFillMs(performance.now() - t0);
  return catalog;
}

/** The placement for one selection, read (and if needed computed) from the catalog. */
export function assembleLayout(catalog: Catalog, selection: Selection): PlacementResult | null {
  const space = catalog.space;
  if (space.combos.length === 0) return null;
  const sel = clampSelection(space, selection);
  const floors: FloorLayout[] = [];
  const warnings = new Set<string>();
  let unplaced = 0;
  space.floors[sel.combo]?.forEach((_fo, f) => {
    const ch = sel.floors[f];
    if (!ch) return;
    const layout = catalog.get(sel.combo, f, ch.grouping, ch.order, ch.engine);
    const recipe = space.combos[sel.combo]?.floors[f];
    if (layout) {
      floors.push(layout);
      unplaced += Math.max(0, (recipe?.units.length ?? 0) - layout.units.length);
    } else if (recipe) {
      floors.push({ floor: f, units: [], placedArea: 0, leftoverArea: 0, corridors: [], corridorArea: 0 });
      unplaced += recipe.units.length;
      warnings.add(`Floor ${f + 1}: no layout for this option.`);
    }
    for (const w of catalog.warnings[ch.engine]) warnings.add(w);
  });
  if (unplaced > 0) warnings.add(`${unplaced} unit(s) could not be placed.`);
  const corridorArea = floors.length ? floors.reduce((s, fl) => s + (fl.corridorArea ?? 0), 0) / floors.length : 0;
  const base = { axis: catalog.axis(), fragmentCount: catalog.fragmentCount(), corridorArea, warnings: [...warnings], unplaced };
  // A ranked building was snapped when Generate ranked it — reuse that.
  const rank = buildingIndexOf(space, sel);
  const ready = rank >= 0 ? catalog.building(sel.combo, rank) : null;
  if (ready && ready.floors.length === floors.length) return { ...base, floors: ready.floors, supports: ready.supports };
  // A hand-made mix of floor choices: walls slide onto the support columns
  // now, floors accounted together — a column one floor's wall stands on
  // needs nothing from the other floors.
  const { contours, cores, supportPoints, types } = catalog.inputs;
  const snapped = snapToSupports(floors, supportPoints, contours, cores, types);
  return {
    ...base,
    floors: snapped.floors.map((fl) => checkFacades(retypeUnits(fl, types), contours)),
    supports: {
      hitOnFloor: snapped.coverage.hitOnFloor.map((s) => [...s]),
      awkward: [...snapped.coverage.awkward],
      served: [...snapped.coverage.served],
      unserved: [...snapped.coverage.unserved],
      moved: snapped.moved,
      swapped: snapped.swapped,
    },
  };
}
