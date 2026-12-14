import type { ApartmentType, Program } from "./types";

export type TypeResult = {
  type: ApartmentType;
  /** Integer number of units of this type across the whole scheme. */
  count: number;
  /**
   * Size after the true-up: targetArea scaled so all counts × sizes fill the
   * net area exactly, clamped to the type's min/max band.
   */
  adjustedSize: number;
  /** count × adjustedSize. */
  area: number;
  /** Realized share of the unit count, in percent. */
  realizedSharePct: number;
};

export type MixResult = {
  /** Footprint × floors. */
  grossArea: number;
  /** Area taken by cores, across all floors. */
  coreArea: number;
  /** Corridor allowance across all floors (½ long side × corridor width per floor). */
  corridorArea: number;
  /** Dead pockets behind floating cores, across all floors. */
  coreShadowArea: number;
  /**
   * Gross − cores − core shadows − corridors, divided by the wall factor.
   * The net (usable) area apartments can occupy, in the same terms as the
   * users' unit sizes.
   */
  netArea: number;
  /**
   * XX — the area 100 units in the requested mix would need:
   * Σ share% × targetArea over all types.
   */
  mixAreaPer100: number;
  /** netArea / mixAreaPer100 — how many times the 100-unit package fits. */
  divider: number;
  totalUnits: number;
  /** Σ count × adjustedSize — equals netArea unless the bands clamp. */
  allocatedArea: number;
  leftoverArea: number;
  /** allocatedArea / totalUnits. */
  realizedAverageSize: number;
  perType: TypeResult[];
  /** Units the cores can serve: cores × apartmentsPerCore × floors. */
  coreCapacity: number;
  warnings: string[];
};

function apportionCounts(fractions: number[], totalUnits: number): number[] {
  const exact = fractions.map((f) => f * totalUnits);
  const counts = exact.map((v) => Math.floor(v));
  let remaining = totalUnits - counts.reduce((s, c) => s + c, 0);
  // Zero-share types never receive remainder units — a 0% type stays at 0.
  const order = exact
    .map((v, i) => ({ i, rem: v - Math.floor(v) }))
    .filter(({ i }) => fractions[i] > 0)
    .sort((a, b) => b.rem - a.rem);
  for (let k = 0; remaining > 0 && order.length > 0; k++, remaining--) {
    counts[order[k % order.length].i] += 1;
  }
  return counts;
}

/**
 * True-up: scale each type's size so Σ count × size lands exactly on netArea,
 * clamped to the type's min/max band. The drift is spread in proportion to
 * size — every unit grows or shrinks by the same percentage — so a 4r never
 * catches up with a 5r on the way to the target. A few passes let the
 * unclamped types re-absorb whatever the clamped ones could not take.
 */
function adjustSizes(
  types: ApartmentType[],
  counts: number[],
  netArea: number,
): number[] {
  const sizes = types.map((t) => t.targetArea);
  for (let pass = 0; pass < 6; pass++) {
    const total = sizes.reduce((s, v, i) => s + v * counts[i], 0);
    const drift = netArea - total;
    if (Math.abs(drift) < 0.05) break;
    const flexible = types
      .map((t, i) => ({ t, i }))
      .filter(({ t, i }) => counts[i] > 0 && (drift > 0 ? sizes[i] < t.maxArea - 1e-9 : sizes[i] > t.minArea + 1e-9));
    const flexArea = flexible.reduce((s, f) => s + counts[f.i] * sizes[f.i], 0);
    if (flexArea <= 0) break;
    const ratio = drift / flexArea;
    for (const f of flexible) {
      sizes[f.i] = Math.min(f.t.maxArea, Math.max(f.t.minArea, sizes[f.i] * (1 + ratio)));
    }
  }
  return sizes;
}

/**
 * Program solver — mix% + target areas + available area → integer unit counts.
 * Pure numbers, no geometry (spec §9.1).
 *
 * The calculation is exactly the brief's recipe:
 *   1. XX = Σ share% × targetArea — the area 100 units in this mix would need.
 *   2. divider = netArea / XX — how many of those 100-unit packages fit.
 *   3. count per type = share% × divider, made integer by largest remainder.
 *   4. Sizes are then trued-up (within each type's band) so counts × sizes
 *      fill the net area exactly.
 *
 * `countOverrides` pins a type's count to a user-chosen value. Pinned types
 * reserve their area first; the rest of the net area is re-split among the
 * unpinned types by their shares (renormalized among themselves — a 0% type
 * still gets nothing). Overrides last one iteration: the caller clears them
 * whenever the brief or the geometry changes.
 */
export function solveMix({
  footprintArea,
  coreFootprintArea,
  coreShadowAreaPerFloor = 0,
  corridorAreaPerFloor,
  coreCount,
  drawnCoreCount,
  types,
  program,
  countOverrides,
  wallFactor = 1,
}: {
  footprintArea: number;
  coreFootprintArea: number;
  /** Dead pocket behind floating cores, per floor, m². */
  coreShadowAreaPerFloor?: number;
  corridorAreaPerFloor: number;
  coreCount: number;
  drawnCoreCount?: number;
  types: ApartmentType[];
  program: Program;
  /** typeId → pinned unit count. */
  countOverrides?: Record<string, number>;
  /** Gross-up for partition walls — the geometric area is this much bigger than the net. */
  wallFactor?: number;
}): MixResult {
  const warnings: string[] = [];

  const grossArea = footprintArea * program.floors;
  const coreArea = coreFootprintArea * program.floors;
  const coreShadowArea = coreShadowAreaPerFloor * program.floors;
  const corridorArea = corridorAreaPerFloor * program.floors;
  const netArea = Math.max(0, grossArea - coreArea - coreShadowArea - corridorArea) / Math.max(1, wallFactor);

  const shareSum = types.reduce((s, t) => s + t.share, 0);
  if (Math.abs(shareSum - 100) > 0.01) {
    warnings.push(`Mix shares sum to ${shareSum.toFixed(1)}% — they must sum to 100%.`);
  }

  const fractions = shareSum > 0 ? types.map((t) => t.share / shareSum) : types.map(() => 0);

  // XX: what 100 units in the requested mix would occupy.
  const mixAreaPer100 = types.reduce((s, t, i) => s + fractions[i] * 100 * t.targetArea, 0);
  // How many times that package fits into what we actually have.
  const divider = mixAreaPer100 > 0 ? netArea / mixAreaPer100 : 0;

  // Pinned counts reserve their area first; the rest re-mixes over what is left.
  const overrides = countOverrides ?? {};
  const isPinned = (t: ApartmentType) => Object.prototype.hasOwnProperty.call(overrides, t.id);
  const pinnedArea = types.reduce((s, t) => (isPinned(t) ? s + Math.max(0, overrides[t.id]) * t.targetArea : s), 0);
  const remainingArea = Math.max(0, netArea - pinnedArea);

  const freeTypes = types.filter((t) => !isPinned(t));
  const freeShareSum = freeTypes.reduce((s, t) => s + t.share, 0);
  const freeFractions = freeTypes.map((t) => (freeShareSum > 0 ? t.share / freeShareSum : 0));
  const freeAreaPer100 = freeTypes.reduce((s, t, i) => s + freeFractions[i] * 100 * t.targetArea, 0);
  const freeTotal = freeAreaPer100 > 0 ? Math.max(0, Math.round((100 * remainingArea) / freeAreaPer100)) : 0;
  const freeCounts = apportionCounts(freeFractions, freeTotal);

  const counts = types.map((t) => {
    if (isPinned(t)) return Math.max(0, Math.round(overrides[t.id]));
    return freeCounts[freeTypes.indexOf(t)];
  });
  const totalUnits = counts.reduce((s, c) => s + c, 0);

  if (pinnedArea > netArea + 1) {
    warnings.push(
      `Pinned counts alone need ${pinnedArea.toFixed(0)} m² — more than the ${netArea.toFixed(0)} m² net area.`,
    );
  }

  const adjustedSizes = adjustSizes(types, counts, netArea);

  const perType: TypeResult[] = types.map((type, i) => ({
    type,
    count: counts[i],
    adjustedSize: adjustedSizes[i],
    area: counts[i] * adjustedSizes[i],
    realizedSharePct: totalUnits > 0 ? (counts[i] / totalUnits) * 100 : 0,
  }));

  const allocatedArea = perType.reduce((s, r) => s + r.area, 0);
  const realizedAverageSize = totalUnits > 0 ? allocatedArea / totalUnits : 0;
  const coreCapacity = coreCount * program.apartmentsPerCore * program.floors;

  for (const t of types) {
    if (t.targetArea < t.minArea || t.targetArea > t.maxArea) {
      warnings.push(`${t.name}: target ${t.targetArea} m² is outside its range ${t.minArea}–${t.maxArea} m².`);
    }
  }
  if (footprintArea <= 0) {
    warnings.push("No building contour drawn yet.");
  } else if (totalUnits === 0) {
    warnings.push("Available area is too small for a single apartment of the requested sizes.");
  }
  const residual = netArea - allocatedArea;
  if (totalUnits > 0 && Math.abs(residual) > 1) {
    warnings.push(
      residual > 0
        ? `${residual.toFixed(0)} m² cannot be absorbed — every type is already at its maximum size.`
        : `Units overshoot the net area by ${(-residual).toFixed(0)} m² — every type is already at its minimum size.`,
    );
  }
  const seenCoreCount = drawnCoreCount ?? coreCount;
  if (coreCount === 0 && footprintArea > 0) {
    if (seenCoreCount > 0) {
      warnings.push("Cores were drawn, but none overlaps the building contour; core capacity cannot be checked.");
    } else {
      warnings.push("No cores placed — core capacity cannot be checked.");
    }
  } else if (coreCount > 0 && totalUnits > coreCapacity) {
    warnings.push(
      `${totalUnits} units exceed core capacity of ${coreCapacity} ` +
        `(${coreCount} cores × ${program.apartmentsPerCore} per floor × ${program.floors} floors).`,
    );
  }
  return {
    grossArea,
    coreArea,
    coreShadowArea,
    corridorArea,
    netArea,
    mixAreaPer100,
    divider,
    totalUnits,
    allocatedArea,
    leftoverArea: netArea - allocatedArea,
    realizedAverageSize,
    perType,
    coreCapacity,
    warnings,
  };
}

// ─── Share balancing ──────────────────────────────────────────────────────────
//
// The mix always sums to exactly 100%. Raising one type lowers the others in
// proportion to their current shares; locked types never move and their total
// caps how much the rest can claim.

const round1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Round to 0.1 and dump the rounding residue on the first share in
 * `adjustableIds` that can absorb it without going negative. Callers pass the
 * ids in priority order, so the residue lands on a share that was already
 * moving rather than disturbing one that was meant to stay put.
 */
function settle(shares: Map<string, number>, types: ApartmentType[], adjustableIds: string[]): ApartmentType[] {
  const rounded = new Map<string, number>();
  for (const [id, v] of shares) rounded.set(id, round1(Math.max(0, v)));

  const residue = round1(100 - [...rounded.values()].reduce((s, v) => s + v, 0));
  if (Math.abs(residue) > 0.001 && adjustableIds.length > 0) {
    const sink =
      adjustableIds.find((id) => (rounded.get(id) ?? 0) + residue >= -0.001) ?? adjustableIds[0];
    rounded.set(sink, Math.max(0, round1((rounded.get(sink) ?? 0) + residue)));
  }
  return types.map((t) => ({ ...t, share: rounded.get(t.id) ?? t.share }));
}

/**
 * Set one type's share and rebalance the rest back to 100%.
 *
 * The change cascades from the *bottom* of the list, but only across rows
 * below the edited one: the last type absorbs it first, then pre-last, and so
 * on towards the edited row.
 *
 * Rows above the edited type stay untouched by this action. If the tail cannot
 * fund the requested increase, the edited share is clamped to the maximum the
 * later rows can release. A decrease is never clamped: the tail can always
 * take the freed share back, even from 0.
 *
 * The last unlocked row has no tail, so the rows above it give way instead,
 * again from the bottom up.
 */
export function rebalanceShares(types: ApartmentType[], id: string, requested: number): ApartmentType[] {
  const index = types.findIndex((t) => t.id === id);
  if (index < 0) return types;

  const lockedSum = types.reduce((s, t, i) => (i !== index && t.locked ? s + t.share : s), 0);
  const headroom = Math.max(0, 100 - lockedSum);

  // Who gives way, in order: the tail below the edited row (last first) or,
  // for the last unlocked row, the rows above it (nearest first).
  const donors: number[] = [];
  for (let i = types.length - 1; i > index; i--) if (!types[i].locked) donors.push(i);
  if (donors.length === 0) for (let i = index - 1; i >= 0; i--) if (!types[i].locked) donors.push(i);

  const shares = new Map<string, number>(types.map((t) => [t.id, t.share]));
  const donorCapacity = donors.reduce((sum, i) => sum + types[i].share, 0);

  if (donors.length === 0) {
    // Every other row is locked, so this row stays where it is.
    shares.set(id, types[index].share);
    return settle(shares, types, [id]);
  }

  // Only an increase is capped; lowering is always possible, since the donors
  // take the freed share back.
  const maxShare = Math.min(headroom, types[index].share + donorCapacity);
  const share = Math.min(maxShare, Math.max(0, Number.isFinite(requested) ? requested : 0));
  shares.set(id, share);

  let delta = share - types[index].share;
  if (delta > 0) {
    // Take from each donor in turn until the increase is funded.
    for (const i of donors) {
      if (delta <= 0.0001) break;
      const available = shares.get(types[i].id) ?? 0;
      const taken = Math.min(available, delta);
      shares.set(types[i].id, available - taken);
      delta -= taken;
    }
  } else if (delta < 0) {
    // Hand the freed share back to the tail, last type first.
    let give = -delta;
    for (const i of donors) {
      if (give <= 0.0001) break;
      const cur = shares.get(types[i].id) ?? 0;
      const room = 100 - cur;
      const added = Math.min(room, give);
      shares.set(types[i].id, cur + added);
      give -= added;
    }
  }

  return settle(shares, types, donors.map((i) => types[i].id));
}

/**
 * Settle the mix back to exactly 100% — the "Balance to 100%" action.
 * Locked shares are held and the unlocked ones are scaled to fill what is left.
 * If the locks alone already overshoot 100, everything scales down together.
 */
export function balanceShares(types: ApartmentType[]): ApartmentType[] {
  const locked = types.filter((t) => t.locked);
  const free = types.filter((t) => !t.locked);
  const lockedSum = locked.reduce((s, t) => s + t.share, 0);

  const shares = new Map<string, number>(types.map((t) => [t.id, t.share]));

  if (free.length === 0 || lockedSum > 100) {
    const total = types.reduce((s, t) => s + t.share, 0);
    for (const t of types) {
      shares.set(t.id, total > 0.0001 ? (t.share / total) * 100 : 100 / types.length);
    }
    return settle(shares, types, types.map((t) => t.id));
  }

  const remaining = 100 - lockedSum;
  const freeSum = free.reduce((s, t) => s + t.share, 0);
  for (const t of free) {
    shares.set(t.id, freeSum > 0.0001 ? remaining * (t.share / freeSum) : remaining / free.length);
  }
  return settle(shares, types, free.map((t) => t.id));
}

/** Drop a type and hand its share to whoever can still absorb it. */
export function removeTypeBalanced(types: ApartmentType[], id: string): ApartmentType[] {
  if (types.length <= 1) return types;
  const kept = types.filter((t) => t.id !== id);
  const free = kept.filter((t) => !t.locked);
  // If everything left is locked, they all have to give way — nothing else can absorb.
  const absorbers = free.length > 0 ? free : kept;
  const absorberSum = absorbers.reduce((s, t) => s + t.share, 0);

  const shares = new Map<string, number>(kept.map((t) => [t.id, t.share]));
  const slack = 100 - kept.reduce((s, t) => s + t.share, 0);
  for (const t of absorbers) {
    shares.set(t.id, t.share + (absorberSum > 0.0001 ? slack * (t.share / absorberSum) : slack / absorbers.length));
  }
  return settle(shares, kept, absorbers.map((t) => t.id));
}
