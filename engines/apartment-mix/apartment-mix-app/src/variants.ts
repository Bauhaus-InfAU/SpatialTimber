import type { Combination, ComboUnit, CoreStrategy, FloorCombo } from "./combinations";
import { splitFloorToCores } from "./combinations";

/**
 * The variant space — every way a placement can differ, as three explicit,
 * independently steppable choices:
 *
 *   A. floor groups — which units land on which floor (one choice per
 *      building: changing floor 1's group changes the other floors too);
 *   B. core grouping — per floor, which units gather around which core;
 *   C. order — per floor, the order the units take around their core.
 *
 * Plus the engine that turns a (floor, grouping, order) into geometry.
 *
 * Generate enumerates a wider set of CANDIDATES at every step, places them
 * all, scores the results and keeps the MAX_OPTIONS best (see catalog.ts) —
 * so option 1 is the best the engines found, not the first one dealt.
 */

export const MAX_OPTIONS = 5;

/** How many candidates each step tries before the best MAX_OPTIONS are kept. */
export const CANDIDATES = { combos: 6, groupings: 8, orders: 8 };

export type SpaceLimits = { combos: number; groupings: number; orders: number };

export type Engine = "freeform" | "strips";
export const ENGINES: Engine[] = ["freeform", "strips"];
export const ENGINE_LABELS: Record<Engine, string> = {
  freeform: "Apartments-first",
  strips: "Fragments",
};

/** Per-core unit lists, left → right, each in placement (loop) order. */
export type Grouping = ComboUnit[][];

export type FloorOptions = {
  /** B options. */
  groupings: Grouping[];
  /** C options per B option: orders[b][c] is a grouping with re-ordered rows. */
  orders: Grouping[][];
};

export type FloorChoice = { grouping: number; order: number; engine: Engine };
export type Selection = { combo: number; floors: FloorChoice[] };

/**
 * A ranked whole-building option: one floor choice per floor, placed and
 * snapped to the support columns with its floors together. Floors are not
 * independent — a column one floor serves frees the others — so Generate
 * ranks buildings, not floors.
 */
export type Building = {
  floors: FloorChoice[];
  score: number;
  /** Columns no floor could serve and none has room beside (amber). */
  yellow: number;
  /** Columns without a wall on any floor. */
  unserved: number;
};

export type VariantSpace = {
  combos: Combination[];
  /** floors[a][f] — options for floor f of combination a. */
  floors: FloorOptions[][];
  coreCount: number;
  /** After Generate: the ranked buildings per floor group, best first. */
  buildings?: Building[][];
};

export const sameChoice = (a: FloorChoice, b: FloorChoice) => a.grouping === b.grouping && a.order === b.order && a.engine === b.engine;

/** Rank of the selection among its floor group's ranked buildings, or −1 for a hand-made mix of floor choices. */
export function buildingIndexOf(space: VariantSpace, sel: Selection): number {
  const list = space.buildings?.[sel.combo];
  if (!list) return -1;
  return list.findIndex((b) => b.floors.length === sel.floors.length && b.floors.every((ch, f) => sameChoice(ch, sel.floors[f])));
}

// ─── Generation ───────────────────────────────────────────────────────────────

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Units of the same type and size are interchangeable — swapping two 2r
 * between cores yields the same plan — so signatures use type + size, not id.
 */
const unitTag = (u: ComboUnit) => `${u.typeId}:${u.area.toFixed(1)}`;

/** Same units around the same cores, whatever their order. */
function groupingSignature(g: Grouping): string {
  return g.map((row) => [...row.map(unitTag)].sort().join(",")).join("|");
}

/** Exact order. */
function orderSignature(g: Grouping): string {
  return g.map((row) => row.map(unitTag).join(",")).join("|");
}

/**
 * B: up to MAX_OPTIONS distinct ways to gather a floor's units around its
 * cores. The two deterministic strategies first, then staggered deals with
 * successive seeds until the cap is reached or the seeds stop producing
 * anything new.
 */
export function groupingOptions(
  units: ComboUnit[],
  coreCount: number,
  limit: number = MAX_OPTIONS,
  accept: (g: Grouping) => boolean = () => true,
): Grouping[] {
  const attempts: { strategy: CoreStrategy; seed: number }[] = [
    { strategy: "balanced", seed: 1 },
    { strategy: "clustered", seed: 1 },
    ...Array.from({ length: 40 }, (_, i) => ({ strategy: "staggered" as const, seed: i + 1 })),
  ];
  const seen = new Set<string>();
  const out: Grouping[] = [];
  for (const { strategy, seed } of attempts) {
    const g = splitFloorToCores(units, coreCount, strategy, seed);
    const sig = groupingSignature(g);
    if (seen.has(sig)) continue;
    seen.add(sig);
    if (!accept(g)) continue;
    out.push(g);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * C: up to MAX_OPTIONS distinct orders for one grouping. Option 0 is the
 * grouping's own order (big units at the fragment ends, small in the middle);
 * option 1 reverses every row; the rest are seeded shuffles of each row.
 */
export function orderOptions(
  grouping: Grouping,
  limit: number = MAX_OPTIONS,
  accept: (g: Grouping) => boolean = () => true,
): Grouping[] {
  const seen = new Set<string>();
  const out: Grouping[] = [];
  const push = (g: Grouping) => {
    const sig = orderSignature(g);
    if (seen.has(sig)) return;
    seen.add(sig);
    if (accept(g)) out.push(g);
  };
  push(grouping.map((row) => [...row]));
  push(grouping.map((row) => [...row].reverse()));
  for (let seed = 1; seed <= 200 && out.length < limit; seed++) {
    const rng = mulberry32(seed * 7919 + 13);
    push(
      grouping.map((row) => {
        const arr = [...row];
        for (let i = arr.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
      }),
    );
  }
  return out.slice(0, limit);
}

/** Cheap structural checks applied before any candidate is placed. */
export type CandidateFilters = {
  /** Can this grouping produce any workable order at all? */
  grouping?: (g: Grouping) => boolean;
  /** Is this order worth placing? */
  order?: (g: Grouping) => boolean;
};

export function buildVariantSpace(
  combos: Combination[],
  coreCount: number,
  limits: SpaceLimits = { combos: MAX_OPTIONS, groupings: MAX_OPTIONS, orders: MAX_OPTIONS },
  filters: CandidateFilters = {},
): VariantSpace {
  const kept = combos.slice(0, limits.combos);
  return {
    combos: kept,
    coreCount,
    floors: kept.map((combo) =>
      combo.floors.map((floor) => {
        let groupings = groupingOptions(floor.units, coreCount, limits.groupings, filters.grouping);
        // Never leave a floor without options — fall back to the unfiltered deal.
        if (groupings.length === 0) groupings = groupingOptions(floor.units, coreCount, limits.groupings);
        const orders = groupings.map((g) => {
          const os = orderOptions(g, limits.orders, filters.order);
          return os.length > 0 ? os : orderOptions(g, limits.orders);
        });
        return { groupings, orders };
      }),
    ),
  };
}

// ─── Selection helpers ────────────────────────────────────────────────────────

export function defaultSelection(space: VariantSpace): Selection {
  const floors = space.combos[0]?.floors.length ?? 0;
  return {
    combo: 0,
    floors: Array.from({ length: floors }, () => ({ grouping: 0, order: 0, engine: "freeform" as Engine })),
  };
}

/** Clamp a selection into the space (options can shrink when inputs change). */
export function clampSelection(space: VariantSpace, sel: Selection): Selection {
  if (space.combos.length === 0) return { combo: 0, floors: [] };
  const combo = Math.min(sel.combo, space.combos.length - 1);
  const opts = space.floors[combo];
  return {
    combo,
    floors: opts.map((fo, f) => {
      const prev = sel.floors[f] ?? { grouping: 0, order: 0, engine: "freeform" as Engine };
      const grouping = Math.min(prev.grouping, Math.max(0, fo.groupings.length - 1));
      const order = Math.min(prev.order, Math.max(0, (fo.orders[grouping]?.length ?? 1) - 1));
      return { grouping, order, engine: prev.engine };
    }),
  };
}

/** The floor recipe an engine places: the floor's units plus the chosen grouping/order. */
export function floorSpec(space: VariantSpace, combo: number, floor: number, grouping: number, order: number): FloorCombo {
  const base = space.combos[combo].floors[floor];
  const groups = space.floors[combo][floor].orders[grouping]?.[order];
  // With no cores there is nothing to group around — the engine decides itself.
  return space.coreCount > 0 && groups ? { ...base, groups } : base;
}

// ─── Browse-all enumeration ───────────────────────────────────────────────────
// Every (A, per-floor B × C × engine) tuple gets one index, combination-major.

function floorSize(fo: FloorOptions, engines: number): number {
  return fo.groupings.reduce((s, _g, b) => s + (fo.orders[b]?.length ?? 1), 0) * engines;
}

export function totalOptions(space: VariantSpace, engines: number = ENGINES.length): number {
  if (space.buildings) return space.buildings.reduce((s, list) => s + list.length, 0);
  return space.floors.reduce((sum, floors) => sum + floors.reduce((p, fo) => p * floorSize(fo, engines), 1), 0);
}

export function decodeSelection(space: VariantSpace, index: number, engines: Engine[] = ENGINES): Selection {
  let rest = Math.max(0, index);
  if (space.buildings) {
    // Ranked buildings, floor group by floor group.
    for (let a = 0; a < space.buildings.length; a++) {
      const list = space.buildings[a];
      if (rest < list.length) return { combo: a, floors: list[rest].floors.map((ch) => ({ ...ch })) };
      rest -= list.length;
    }
    const last = space.buildings.length - 1;
    const tail = space.buildings[last]?.[space.buildings[last].length - 1];
    return tail ? { combo: last, floors: tail.floors.map((ch) => ({ ...ch })) } : clampSelection(space, { combo: 0, floors: [] });
  }
  for (let a = 0; a < space.floors.length; a++) {
    const floors = space.floors[a];
    const size = floors.reduce((p, fo) => p * floorSize(fo, engines.length), 1);
    if (rest >= size) {
      rest -= size;
      continue;
    }
    // Mixed radix, last floor fastest.
    const choices: FloorChoice[] = [];
    for (let f = floors.length - 1; f >= 0; f--) {
      const fo = floors[f];
      const n = floorSize(fo, engines.length);
      let local = rest % n;
      rest = Math.floor(rest / n);
      const engine = engines[local % engines.length];
      local = Math.floor(local / engines.length);
      let grouping = 0;
      while (local >= (fo.orders[grouping]?.length ?? 1)) {
        local -= fo.orders[grouping]?.length ?? 1;
        grouping++;
      }
      choices.unshift({ grouping, order: local, engine });
    }
    return { combo: a, floors: choices };
  }
  return clampSelection(space, { combo: space.floors.length - 1, floors: [] });
}

export function encodeSelection(space: VariantSpace, sel: Selection, engines: Engine[] = ENGINES): number {
  let index = 0;
  if (space.buildings) {
    for (let a = 0; a < sel.combo; a++) index += space.buildings[a]?.length ?? 0;
    // A hand-made mix of floor choices is not in the list: it counts as its group's first option.
    return index + Math.max(0, buildingIndexOf(space, sel));
  }
  for (let a = 0; a < sel.combo; a++) {
    index += space.floors[a].reduce((p, fo) => p * floorSize(fo, engines.length), 1);
  }
  const floors = space.floors[sel.combo] ?? [];
  let acc = 0;
  for (let f = 0; f < floors.length; f++) {
    const fo = floors[f];
    const ch = sel.floors[f] ?? { grouping: 0, order: 0, engine: engines[0] };
    let local = 0;
    for (let b = 0; b < ch.grouping; b++) local += fo.orders[b]?.length ?? 1;
    local += ch.order;
    local = local * engines.length + Math.max(0, engines.indexOf(ch.engine));
    acc = acc * floorSize(fo, engines.length) + local;
  }
  return index + acc;
}
