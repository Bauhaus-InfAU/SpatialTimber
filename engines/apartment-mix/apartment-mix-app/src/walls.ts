/**
 * Partition-wall allowance.
 *
 * Users state apartment sizes as net (usable) area, but the plan is drawn
 * wall-to-wall. Small apartments have few rooms and lose little to walls; big
 * ones are cut into many rooms and lose more. The wall share of the GROSS
 * (geometric) area therefore grows with size — linearly between the two
 * anchors below, flat outside them.
 *
 *   net 30 m²  →  6.5 % walls  →  factor 1.070  (30 m² drawn as 32.1 m²)
 *   net 100 m² → 11.5 % walls  →  factor 1.130  (100 m² drawn as 113 m²)
 *
 * Every engine grosses each unit up by `wallFactorFor(net)` before placing it
 * and scales the placed geometric area back down by the same factor for
 * display, so a "40 m²" unit is drawn at ~43 m² and still labelled 40 m².
 */

/** Wall share of gross area for the smallest apartments (at or below SMALL_AREA net). */
export const WALL_SHARE_SMALL = 0.065;
/** Wall share of gross area for the biggest apartments (at or above LARGE_AREA net). */
export const WALL_SHARE_LARGE = 0.115;
export const SMALL_AREA = 30;
export const LARGE_AREA = 100;

/** Share of the gross area taken by walls for a unit of this net area. */
export function wallShareFor(netArea: number): number {
  const t = Math.min(1, Math.max(0, (netArea - SMALL_AREA) / (LARGE_AREA - SMALL_AREA)));
  return WALL_SHARE_SMALL + t * (WALL_SHARE_LARGE - WALL_SHARE_SMALL);
}

/** gross / net for a unit of this net area. */
export function wallFactorFor(netArea: number): number {
  return 1 / (1 - wallShareFor(netArea));
}

/**
 * One aggregate factor for a whole brief or floor: gross-up weighted by how
 * much area each item contributes. Used where a single number is needed —
 * the mix's area budget and the corridor refinement loop.
 */
export function effectiveWallFactor(items: { area: number; weight?: number }[]): number {
  let gross = 0;
  let net = 0;
  for (const it of items) {
    const w = (it.weight ?? 1) * Math.max(0, it.area);
    net += w;
    gross += w * wallFactorFor(it.area);
  }
  return net > 0 ? gross / net : 1;
}
