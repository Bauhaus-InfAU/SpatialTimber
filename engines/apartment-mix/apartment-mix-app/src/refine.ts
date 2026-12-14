import type { Program, Shape } from "./types";
import { effectiveWallFactor } from "./walls";
import type { Combination } from "./combinations";
import { trueUpUnits } from "./combinations";
import type { CoreStrategy } from "./combinations";
import { solvePlacement } from "./placement";
import type { PlacementResult } from "./placement";

/**
 * Corridor refinement — a modular wrapper around `solvePlacement`.
 *
 * The corridor area is a *result* of the layout (doors, arm reaches,
 * absorption), but the unit sizes were trued-up against an *estimated*
 * corridor. This wrapper closes that loop as a fixed-point iteration:
 *
 *   place → measure the kept corridor per floor → re-true the same units
 *   against (usable − measured corridor) → place again → repeat until the
 *   corridor stops moving (or maxPasses).
 *
 * Deliberately modular: it never touches the mix, the combinations list, or
 * the placement internals. Unit COUNTS and their floor/core assignment stay
 * exactly as the selected combination says — only the sizes breathe, clamped
 * to each type's band. Disable it (App's toggle) and you get the plain
 * single-pass `solvePlacement`.
 */
export function solvePlacementRefined({
  contours,
  cores,
  program,
  combination,
  coreStrategy,
  usableFloorArea,
  maxPasses = 3,
  tolerance = 0.5,
}: {
  contours: Shape[];
  cores: Shape[];
  program: Program;
  combination: Combination | null;
  coreStrategy: CoreStrategy;
  /** One floor's usable area (footprint − cores), m² — the corridor's base. */
  usableFloorArea: number;
  maxPasses?: number;
  /** Stop when no floor's corridor moves by more than this, m². */
  tolerance?: number;
}): PlacementResult {
  let current = combination;
  let result = solvePlacement({ contours, cores, program, combination: current, coreStrategy });
  let passes = 1;

  while (passes < maxPasses && current && result.floors.length > 0) {
    // Measured corridor per floor from the pass that just ran.
    const measured = result.floors.map((f) => f.corridorArea ?? 0);
    const wallFactor = effectiveWallFactor(current.floors.flatMap((f) => f.units));
    const drift = current.floors.map((f, i) => {
      const targetNet = Math.max(0, usableFloorArea - (measured[i] ?? 0)) / wallFactor;
      return Math.abs(targetNet - f.targetArea);
    });
    if (Math.max(0, ...drift) <= tolerance) break;

    current = retarget(current, usableFloorArea, measured, wallFactor);
    result = solvePlacement({ contours, cores, program, combination: current, coreStrategy });
    passes++;
  }

  return { ...result, passes };
}

/**
 * Clone a combination with every floor re-trued against its measured net
 * area. Same units, same floors, same core assignment — only the sizes move,
 * clamped to their bands.
 */
function retarget(
  combination: Combination,
  usableFloorArea: number,
  corridorPerFloor: number[],
  wallFactor: number,
): Combination {
  return {
    ...combination,
    floors: combination.floors.map((floor, i) => {
      // The combination is in net terms; the measured floor is geometric.
      const targetArea = Math.max(0, usableFloorArea - (corridorPerFloor[i] ?? 0)) / wallFactor;
      const units = floor.units.map((u) => ({ ...u }));
      trueUpUnits(units, targetArea);
      const unitArea = units.reduce((s, u) => s + u.area, 0);
      return { ...floor, targetArea, units, unitArea, leftover: targetArea - unitArea };
    }),
  };
}
