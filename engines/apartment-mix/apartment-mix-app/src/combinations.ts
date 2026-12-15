import type { MixResult } from "./mix";
import { wallFactorFor } from "./walls";

/**
 * Combination explorer — which apartments land on which floor, and around
 * which core.
 *
 * Two independent questions, two independent controls:
 *
 *  1. COMBINATION — how the fixed unit list splits across floors. Several
 *     packing personalities are run (balanced / clustered / staggered seeds),
 *     duplicates are collapsed, and the survivors are numbered — the slider
 *     strolls through them.
 *  2. VARIANT — how one floor's units are shuffled between its cores
 *     (balanced / clustered / staggered). Changing it never changes what is
 *     on the floor, only who serves what.
 *
 * Distilled from the two Grasshopper prototypes ("BFD packing + uniform area
 * adjustment per floor", "smart multi-strategy area distributor") — plain
 * arrays instead of DataTrees. Preference baked into every strategy: floors
 * mix big and small units where possible — big units suit the floor ends,
 * small ones sit well opposite the cores.
 */

// ─── Model ────────────────────────────────────────────────────────────────────

export type ComboUnit = {
  key: string;
  typeId: string;
  name: string;
  color: string;
  /** Net area after the per-floor true-up, m². */
  area: number;
  /** The size the mix assigned before the floor true-up. */
  baseArea: number;
  min: number;
  max: number;
  /**
   * gross / net applied by `grossUpCombination`. Absent (= 1) while the unit
   * is still in net terms.
   */
  wallFactor?: number;
};

export type FloorCombo = {
  floor: number;
  /** Net area this floor offers, m². */
  targetArea: number;
  /** All units on the floor, largest first. */
  units: ComboUnit[];
  unitArea: number;
  /** targetArea − unitArea after adjustment — non-zero only when bands clamp. */
  leftover: number;
  /** targetArea − Σ baseArea before adjustment — how tight the packing itself was. */
  rawLeftover: number;
  /**
   * Prescribed placement: one row per core, left → right, each row in the
   * order the units take around that core. Set by the variant space; when
   * absent the engine groups and orders the units itself.
   */
  groups?: ComboUnit[][];
};

export type Combination = {
  index: number;
  label: string;
  floors: FloorCombo[];
  /** Worst per-floor packing gap before adjustment, m² — lower is tighter. */
  spread: number;
  warnings: string[];
  /** Every floor carries the same recipe, and Generate repeats one plan on all of them (`sameFloors`). */
  sameFloors?: boolean;
};

export type CoreStrategy = "balanced" | "clustered" | "staggered";

export const STRATEGY_LABELS: Record<CoreStrategy, string> = {
  balanced: "Balanced",
  clustered: "Clustered",
  staggered: "Staggered",
};

export const STRATEGY_NOTES: Record<CoreStrategy, string> = {
  balanced: "Each core gets a spread of big and small",
  clustered: "Big units grouped on one core, small ones spread",
  staggered: "Asymmetric mix — one large seed per core, rest shuffled",
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Bin = {
  capacity: number;
  slots: number;
  units: ComboUnit[];
  sum: number;
};

function makeBins(count: number, capacity: number, slots: number): Bin[] {
  return Array.from({ length: count }, () => ({ capacity, slots, units: [], sum: 0 }));
}

function push(bin: Bin, unit: ComboUnit) {
  bin.units.push(unit);
  bin.sum += unit.area;
  bin.slots -= 1;
}

/** Bin with slots left whose fill ratio is lowest; ties go to the roomier bin. */
function leastFilled(bins: Bin[]): Bin | null {
  let best: Bin | null = null;
  for (const b of bins) {
    if (b.slots <= 0 || b.capacity <= 0) continue;
    if (
      !best ||
      b.sum / b.capacity < best.sum / best.capacity - 1e-9 ||
      (Math.abs(b.sum / b.capacity - best.sum / best.capacity) < 1e-9 && b.capacity > best.capacity)
    ) {
      best = b;
    }
  }
  return best;
}

const byAreaDesc = (a: ComboUnit, b: ComboUnit) => b.area - a.area;

// ─── The three packing strategies ─────────────────────────────────────────────

/**
 * Balanced — the GH "pairwise" variant. Feed units largest, smallest, next
 * largest, next smallest… each into the emptiest bin, so every bin ends up
 * with a spread of big and small.
 */
function assignBalanced(units: ComboUnit[], bins: Bin[]): ComboUnit[] {
  const sorted = [...units].sort(byAreaDesc);
  const order: ComboUnit[] = [];
  let hi = 0;
  let lo = sorted.length - 1;
  while (hi <= lo) {
    order.push(sorted[hi++]);
    if (hi <= lo) order.push(sorted[lo--]);
  }
  const overflow: ComboUnit[] = [];
  for (const unit of order) {
    const bin = leastFilled(bins);
    if (bin) push(bin, unit);
    else overflow.push(unit);
  }
  return overflow;
}

/**
 * Clustered — the GH "cluster extremes" variant. The two largest units land
 * together in the first open bin; everything else fills up smallest-first.
 */
function assignClustered(units: ComboUnit[], bins: Bin[]): ComboUnit[] {
  const sorted = [...units].sort(byAreaDesc);
  const overflow: ComboUnit[] = [];

  const roomiest = bins.find((b) => b.slots >= 2 && b.capacity > 0) ?? null;
  if (roomiest && sorted.length > 2) {
    push(roomiest, sorted.shift()!);
    push(roomiest, sorted.shift()!);
  }

  for (const unit of sorted.reverse()) {
    const bin = leastFilled(bins);
    if (bin) push(bin, unit);
    else overflow.push(unit);
  }
  return overflow;
}

/**
 * Staggered — the GH asymmetric variant. Each bin is seeded with one large
 * unit, then the rest is shuffled and dealt out with a "pick two random bins,
 * take the emptier" rule: random enough to differ per seed, tame enough not
 * to starve a bin.
 */
function assignStaggered(units: ComboUnit[], bins: Bin[], seed: number): ComboUnit[] {
  const rand = mulberry32(seed);
  const sorted = [...units].sort(byAreaDesc);
  const overflow: ComboUnit[] = [];

  for (const bin of bins) {
    if (sorted.length === 0) break;
    if (bin.slots > 0 && bin.capacity > 0) push(bin, sorted.shift()!);
  }

  for (let i = sorted.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
  }

  for (const unit of sorted) {
    const open = bins.filter((b) => b.slots > 0 && b.capacity > 0);
    if (open.length === 0) {
      overflow.push(unit);
      continue;
    }
    const a = open[Math.floor(rand() * open.length)];
    const b = open[Math.floor(rand() * open.length)];
    push(a.sum / a.capacity <= b.sum / b.capacity ? a : b, unit);
  }
  return overflow;
}

function assign(strategy: CoreStrategy, units: ComboUnit[], bins: Bin[], seed: number): ComboUnit[] {
  if (strategy === "balanced") return assignBalanced(units, bins);
  if (strategy === "clustered") return assignClustered(units, bins);
  return assignStaggered(units, bins, seed);
}

// ─── Fillable floors ──────────────────────────────────────────────────────────

/**
 * Every floor must be fillable: its units, each kept within its type band,
 * have to be able to cover the floor (Σ max ≥ capacity) without overflowing
 * it (Σ min ≤ capacity). The strategies deal by fill ratio only, so a floor
 * can end up with three units for a four-unit floor — the engines then leave
 * floor unassigned or blow a unit up into another type.
 *
 * Repair: move one unit from a floor to another, or swap two units of
 * different types between floors — always the change that cuts the total
 * shortfall most (ties: the tighter packing) — until every floor is fillable
 * or no single change helps. Units are only reshuffled, never added or
 * dropped, so the building's mix is exactly the brief's. Returns the floors
 * still not fillable.
 */
function makeFloorsFillable(bins: Bin[]): number[] {
  const shortfall = (b: Bin) => {
    const lo = b.units.reduce((s, u) => s + u.min, 0);
    const hi = b.units.reduce((s, u) => s + u.max, 0);
    return Math.max(0, lo - b.capacity) + Math.max(0, b.capacity - hi);
  };
  const totalShortfall = () => bins.reduce((s, b) => s + shortfall(b), 0);
  const gap = () => bins.reduce((s, b) => s + Math.abs(b.capacity - b.units.reduce((t, u) => t + u.baseArea, 0)), 0);
  const resum = (...bs: Bin[]) => bs.forEach((b) => (b.sum = b.units.reduce((s, u) => s + u.area, 0)));
  const stuck = () => bins.flatMap((b, i) => (shortfall(b) > 1e-9 ? [i] : []));

  for (let step = 0; step < 4 * bins.length * bins.length; step++) {
    const now = totalShortfall();
    if (now <= 1e-9) return [];
    let best: { shortfall: number; gap: number; apply: () => void } | null = null;
    // Score a change by doing it, measuring, and undoing it.
    const consider = (apply: () => void, undo: () => void) => {
      apply();
      const s = totalShortfall();
      const g = gap();
      undo();
      if (s >= now - 1e-9) return;
      if (!best || s < best.shortfall - 1e-9 || (Math.abs(s - best.shortfall) <= 1e-9 && g < best.gap - 1e-9))
        best = { shortfall: s, gap: g, apply };
    };
    for (const a of bins) {
      for (const b of bins) {
        if (a === b) continue;
        for (let i = 0; i < a.units.length; i++) {
          if (b.slots > 0) {
            consider(
              () => {
                b.units.push(a.units.splice(i, 1)[0]);
                a.slots += 1;
                b.slots -= 1;
                resum(a, b);
              },
              () => {
                a.units.splice(i, 0, b.units.pop()!);
                a.slots -= 1;
                b.slots += 1;
                resum(a, b);
              },
            );
          }
          for (let j = 0; j < b.units.length; j++) {
            if (a.units[i].typeId === b.units[j].typeId) continue;
            const swap = () => {
              [a.units[i], b.units[j]] = [b.units[j], a.units[i]];
              resum(a, b);
            };
            consider(swap, swap);
          }
        }
      }
    }
    if (!best) return stuck();
    (best as { apply: () => void }).apply();
  }
  return stuck();
}

// ─── Uniform adjustment ───────────────────────────────────────────────────────

/**
 * The GH script's "uniform adjustment": spread (target − Σ areas) equally over
 * the bin's units — but clamp each to its type band and let the still-flexible
 * units re-absorb what the clamped ones refused.
 *
 * Exported for the corridor-refinement pass, which re-trues a combination's
 * floors against the measured (instead of estimated) corridor.
 */
/**
 * Clone a combination with every unit grossed up from net to geometric
 * (wall-to-wall) terms by its own size-dependent wall factor. The engines
 * call this on entry and divide by `unit.wallFactor` on the way out.
 */
export function grossUpCombination(combination: Combination): Combination {
  return {
    ...combination,
    floors: combination.floors.map((floor) => {
      const units = floor.units.map((u) => {
        const f = wallFactorFor(u.area);
        return { ...u, area: u.area * f, baseArea: u.baseArea * f, min: u.min * f, max: u.max * f, wallFactor: f };
      });
      const byKey = new Map(units.map((u) => [u.key, u]));
      const groups = floor.groups?.map((row) => row.map((u) => byKey.get(u.key) ?? u));
      const unitArea = units.reduce((s, u) => s + u.area, 0);
      const scale = floor.unitArea > 0 ? unitArea / floor.unitArea : 1;
      const targetArea = floor.targetArea * scale;
      return { ...floor, units, groups, unitArea, targetArea, leftover: targetArea - unitArea };
    }),
  };
}

/**
 * Scale the units so their areas sum to `target`, each within its band. The
 * drift is spread in proportion to size — the same percentage for every unit
 * — so the ordering between types survives (a 4r stays smaller than a 5r).
 */
export function trueUpUnits(units: ComboUnit[], target: number): void {
  for (let pass = 0; pass < 6; pass++) {
    const total = units.reduce((s, u) => s + u.area, 0);
    const drift = target - total;
    if (Math.abs(drift) < 0.05 || units.length === 0) break;
    const flexible = units.filter((u) => (drift > 0 ? u.area < u.max - 1e-9 : u.area > u.min + 1e-9));
    const flexArea = flexible.reduce((s, u) => s + u.area, 0);
    if (flexArea <= 0) break;
    const ratio = drift / flexArea;
    for (const u of flexible) {
      u.area = Math.min(u.max, Math.max(u.min, u.area * (1 + ratio)));
    }
  }
}

/**
 * Split a fragment's units into two halves of near-equal area — the two wings
 * either side of the core. Greedy: largest first, each unit to the lighter
 * half, so a heavy unit gets padded with light ones ("larger of the small
 * units go with the smaller of the big ones"). The first half always holds
 * the fragment's largest unit.
 */
export function balancedHalves(units: ComboUnit[]): [ComboUnit[], ComboUnit[]] {
  const a: ComboUnit[] = [];
  const b: ComboUnit[] = [];
  let sumA = 0;
  let sumB = 0;
  for (const u of [...units].sort(byAreaDesc)) {
    if (sumA <= sumB) {
      a.push(u);
      sumA += u.area;
    } else {
      b.push(u);
      sumB += u.area;
    }
  }
  return [a, b];
}

/**
 * Placement order within one fragment, left → right: the units split into two
 * area-balanced halves (one per side of the core); each half puts its biggest
 * unit at its fragment end and steps down towards the core in the middle.
 *
 * `outer` orients the run: the half holding the fragment's largest unit faces
 * the floor edge ("left" for the first fragment, "right" for the last), so
 * the biggest units of the floor always sit at the very edges.
 */
function orderFragment(units: ComboUnit[], outer: "left" | "right" | "interior"): ComboUnit[] {
  if (units.length <= 1) return [...units];
  let [a, b] = balancedHalves(units);
  // balancedHalves puts the largest unit in `a` — flip it to the outer side.
  if (outer === "right") [a, b] = [b, a];
  return [...a.sort(byAreaDesc), ...b.sort((x, y) => x.area - y.area)];
}

// ─── Combinations: units per floor ────────────────────────────────────────────

/** Order-insensitive fingerprint of a floor split, for dropping duplicates. */
function signatureOf(bins: Bin[]): string {
  return bins
    .map((b) =>
      b.units
        .map((u) => `${u.typeId}`)
        .sort()
        .join(","),
    )
    .sort()
    .join("|");
}

/**
 * All distinct ways the unit list splits across floors. Every packing
 * personality is tried; splits that put the same set of units on the same
 * floors are collapsed into one, so the slider only walks real alternatives.
 */
export function buildCombinations({
  mix,
  floors,
  floorNetArea,
  floorSlotCap,
  staggeredSeeds = 8,
  diversifyFloors = false,
  sameFloors = false,
}: {
  mix: MixResult;
  floors: number;
  /** Net area available on one floor, m². */
  floorNetArea: number;
  /** Units the cores can serve on one floor; Infinity when no cores are placed. */
  floorSlotCap: number;
  staggeredSeeds?: number;
  /**
   * Soft preference: surface combinations whose floors differ from each other
   * first. Not a hard filter — same-floor combos just rank last.
   */
  diversifyFloors?: boolean;
  /**
   * Hard restriction: every floor gets the same recipe, and Generate repeats
   * one plan on all floors (sameFloorCombinations). The requested mix is then
   * matched by one floor alone, so it is matched worse.
   */
  sameFloors?: boolean;
}): Combination[] {
  if (mix.totalUnits === 0 || floors <= 0 || floorNetArea <= 0) return [];
  if (sameFloors) return sameFloorCombinations({ mix, floors, floorNetArea });

  const attempts: { strategy: CoreStrategy; seed: number }[] = [
    { strategy: "balanced", seed: 0 },
    { strategy: "clustered", seed: 0 },
    ...Array.from({ length: staggeredSeeds }, (_, i) => ({ strategy: "staggered" as const, seed: i + 1 })),
  ];

  const seen = new Set<string>();
  const out: Combination[] = [];

  for (const attempt of attempts) {
    // Fresh unit list per attempt — areas get mutated by the true-up.
    const units: ComboUnit[] = [];
    for (const r of mix.perType) {
      for (let i = 0; i < r.count; i++) {
        units.push({
          key: `${r.type.id}-${i}`,
          typeId: r.type.id,
          name: r.type.name,
          color: r.type.color,
          area: r.adjustedSize,
          baseArea: r.adjustedSize,
          min: r.type.minArea,
          max: r.type.maxArea,
        });
      }
    }

    const bins = makeBins(floors, floorNetArea, floorSlotCap);
    const overflow = assign(attempt.strategy, units, bins, attempt.seed * 7919 + 17);
    const unfillable = makeFloorsFillable(bins);

    const signature = signatureOf(bins);
    if (seen.has(signature)) continue;
    seen.add(signature);

    const warnings: string[] = [];
    if (overflow.length > 0) {
      warnings.push(`${overflow.length} unit(s) exceed what the cores can serve and were left out.`);
    }
    for (const f of unfillable) {
      warnings.push(`Floor ${f + 1}: its units cannot fill it within their area ranges.`);
    }

    const floorCombos: FloorCombo[] = bins.map((bin, floorIndex) => {
      const rawLeftover = bin.capacity - bin.units.reduce((s, u) => s + u.baseArea, 0);
      trueUpUnits(bin.units, bin.capacity);
      const ordered = orderFragment(bin.units, "left");
      const unitArea = ordered.reduce((s, u) => s + u.area, 0);
      return {
        floor: floorIndex,
        targetArea: bin.capacity,
        units: ordered,
        unitArea,
        leftover: bin.capacity - unitArea,
        rawLeftover,
      };
    });

    out.push({
      index: out.length,
      label: `Combination ${out.length + 1}`,
      floors: floorCombos,
      spread: floorCombos.reduce((m, f) => Math.max(m, Math.abs(f.rawLeftover)), 0),
      warnings,
    });
  }

  if (diversifyFloors) {
    // Rank by how many *different* floor recipes a combination contains,
    // tightest packing first among equals; then renumber.
    const distinctFloors = (c: Combination) =>
      new Set(c.floors.map((f) => f.units.map((u) => u.typeId).sort().join(","))).size;
    out.sort((a, b) => distinctFloors(b) - distinctFloors(a) || a.spread - b.spread);
    out.forEach((c, i) => {
      c.index = i;
      c.label = `Combination ${i + 1}`;
    });
  }

  return out;
}

// ─── Same floors: one recipe repeated on every floor ─────────────────────────

/** How many one-floor recipes the same-floors mode offers at most. */
export const SAME_FLOOR_RECIPES = 18;

/**
 * Unit counts per type (in the order of `mix.perType`) for ONE floor that is
 * repeated on every floor, best first. A recipe is a count per type whose
 * units can fill the floor inside their area bands. Counts within two of the
 * type's ideal count on one floor (its share of the floor) are tried; a 0 %
 * type stays out. Ranked by the distance to the requested shares in percent
 * points plus the size drift (how far the units at their mix sizes are from
 * filling the floor, in percent of the floor). When no recipe fits the bands
 * the one that misses them least is returned alone.
 */
export function sameFloorCounts(mix: MixResult, floorNetArea: number, limit = SAME_FLOOR_RECIPES): number[][] {
  const types = mix.perType;
  const shareSum = types.reduce((s, r) => s + r.type.share, 0);
  if (shareSum <= 0 || floorNetArea <= 0) return [];
  const frac = types.map((r) => r.type.share / shareSum);
  const size = types.map((r) => (r.adjustedSize > 0 ? r.adjustedSize : r.type.targetArea));
  const per100 = types.reduce((s, _r, i) => s + frac[i] * size[i], 0);
  const ideal = frac.map((f) => (per100 > 0 ? (f * floorNetArea) / per100 : 0));
  const ranges = types.map((_r, i) =>
    frac[i] <= 0 ? [0] : Array.from({ length: 6 }, (_x, k) => Math.floor(ideal[i]) - 2 + k).filter((v) => v >= 0),
  );
  type Scored = { counts: number[]; off: number; miss: number };
  const all: Scored[] = [];
  const walk = (i: number, counts: number[]) => {
    if (i === types.length) {
      const total = counts.reduce((a, c) => a + c, 0);
      if (total === 0) return;
      const lo = counts.reduce((a, c, k) => a + c * types[k].type.minArea, 0);
      const hi = counts.reduce((a, c, k) => a + c * types[k].type.maxArea, 0);
      const at = counts.reduce((a, c, k) => a + c * size[k], 0);
      const shares = counts.reduce((a, c, k) => a + Math.abs(c / total - frac[k]) * 100, 0);
      all.push({
        counts: [...counts],
        off: shares + (Math.abs(floorNetArea - at) / floorNetArea) * 100,
        miss: Math.max(0, lo - floorNetArea - 0.05) + Math.max(0, floorNetArea - hi - 0.05),
      });
      return;
    }
    for (const v of ranges[i]) walk(i + 1, [...counts, v]);
  };
  walk(0, []);
  const byOff = (a: Scored, b: Scored) => a.off - b.off || a.counts.join(",").localeCompare(b.counts.join(","));
  const fits = all.filter((r) => r.miss === 0).sort(byOff);
  if (fits.length > 0) return fits.slice(0, limit).map((r) => r.counts);
  return all.sort((a, b) => a.miss - b.miss || byOff(a, b)).slice(0, 1).map((r) => r.counts);
}

/**
 * The same-floors mode: one Combination per one-floor recipe of
 * sameFloorCounts, each with that recipe on every floor and marked
 * `sameFloors`, so buildRankedCatalog plans one floor and repeats it.
 */
export function sameFloorCombinations({
  mix,
  floors,
  floorNetArea,
  limit = SAME_FLOOR_RECIPES,
}: {
  mix: MixResult;
  floors: number;
  floorNetArea: number;
  limit?: number;
}): Combination[] {
  if (floors <= 0 || floorNetArea <= 0) return [];
  return sameFloorCounts(mix, floorNetArea, limit).map((counts, index) => {
    const recipe = (floorIndex: number): FloorCombo => {
      const units: ComboUnit[] = [];
      mix.perType.forEach((r, i) => {
        const size = r.adjustedSize > 0 ? r.adjustedSize : r.type.targetArea;
        for (let k = 0; k < counts[i]; k++) {
          units.push({
            key: `${r.type.id}-${k}`,
            typeId: r.type.id,
            name: r.type.name,
            color: r.type.color,
            area: size,
            baseArea: size,
            min: r.type.minArea,
            max: r.type.maxArea,
          });
        }
      });
      const rawLeftover = floorNetArea - units.reduce((s, u) => s + u.baseArea, 0);
      trueUpUnits(units, floorNetArea);
      const ordered = orderFragment(units, "left");
      const unitArea = ordered.reduce((s, u) => s + u.area, 0);
      return { floor: floorIndex, targetArea: floorNetArea, units: ordered, unitArea, leftover: floorNetArea - unitArea, rawLeftover };
    };
    const floorCombos = Array.from({ length: floors }, (_x, f) => recipe(f));
    const warnings: string[] = [];
    if (Math.abs(floorCombos[0].leftover) > 0.5) warnings.push("The floor's units cannot fill it within their area ranges.");
    return {
      index,
      label: `Combination ${index + 1}`,
      floors: floorCombos,
      spread: Math.abs(floorCombos[0].rawLeftover),
      warnings,
      sameFloors: true,
    };
  });
}

// ─── Variant: one floor's units shuffled between its cores ───────────────────

/**
 * Split a floor's units between its cores — one row per core, since a unit
 * must connect to exactly one core. Independent of the combination: changing
 * the strategy re-deals the same units.
 *
 * The rows come back in placement order, left → right along the floor, and
 * each row is ordered the way the units will be placed:
 *   - the floor's biggest units sit at the very edges of the floor,
 *   - the next-biggest at the fragment edges inside the floor,
 *   - the smallest in the middle of each fragment.
 * To honour that, the fragments holding the two largest units are moved to the
 * floor's ends (cores are interchangeable until the geometry pass names them).
 */
export function splitFloorToCores(
  units: ComboUnit[],
  coreCount: number,
  strategy: CoreStrategy,
  seed: number,
): ComboUnit[][] {
  if (units.length === 0) return coreCount > 0 ? Array.from({ length: coreCount }, () => []) : [[]];
  // No cores: the whole floor is one fragment, both of its ends are floor edges.
  if (coreCount <= 0) return [orderFragment(units, "left")];

  // Core capacity (apartments per core) is advisory — the program check warns
  // when it is exceeded, but the split never drops or blocks a unit.
  const totalArea = units.reduce((s, u) => s + u.area, 0);
  const bins = makeBins(coreCount, totalArea / coreCount, Number.POSITIVE_INFINITY);
  assign(strategy, units, bins, seed * 104729 + 7);

  let groups = bins.map((b) => b.units);

  // Edge fragments carry the floor's biggest units: the fragment with the
  // largest unit goes first, the one with the second-largest max goes last.
  if (groups.length > 2) {
    const ranked = [...groups].sort(
      (a, b) => Math.max(0, ...b.map((u) => u.area)) - Math.max(0, ...a.map((u) => u.area)),
    );
    groups = [ranked[0], ...ranked.slice(2), ranked[1]];
  }

  return groups.map((g, i) =>
    orderFragment(g, i === 0 ? "left" : i === groups.length - 1 ? "right" : "interior"),
  );
}
