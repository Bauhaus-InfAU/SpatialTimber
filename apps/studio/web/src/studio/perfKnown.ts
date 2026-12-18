// The Performance panel never shows a number from an out-of-date step (IN82 part 3, H306; option A of the proposal of
// round 3, R40): it shows what the steps done so far allow and names the step that brings each other measure. The
// building's rows are always known (the roof, the gross floor area of the storeys, the area for apartments less cores
// and corridor, the apartments the mix gives, the supports over 6.25 m apart: `buildingRows`, live from the drawing);
// a step's numbers only while that step and every step before it are done and up to date (`upToDateOf`); the facts of
// the indicators are cut to those (`knownFacts`). No React here.
import { inUseOf } from "./chain";
import type { BuildingVersion, SubdivisionRef } from "./contract";
import type { IndicatorFacts } from "./perfPanel";
import { versionOf } from "./project";
import type { Step } from "./steps";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { PERF } from "../texts/performance";

/** Which steps' results are done and up to date: Floor (the subdivision), Apartments (the interiors), Walls (the
 *  structure run). A step out of date makes every later one out of date too (one chain). */
export type UpToDate = { floor: boolean; apartments: boolean; walls: boolean };

/** From how far the steps are made (`madeUpTo`) and the steps an edit made out of date (the step band's `stale`, the
 *  same map `pressOf` reads; `apartments` is Floor, `interiors` Apartments, `structure` Walls). */
export function upToDateOf(made: number, stale: Partial<Record<Step, boolean>>): UpToDate {
  const floor = made >= 1 && !stale.apartments;
  const apartments = floor && made >= 2 && !stale.interiors;
  const walls = apartments && made >= 3 && !stale.structure;
  return { floor, apartments, walls };
}

/** Floor is out of date when the subdivision in use does not lie on the building in use (H300, studio/chain.ts `inUseOf`):
 *  the building changed after it was made. A version not fixed yet that is not in use (the architect went back to a design on
 *  B1 while the change B2 stays in the tree) makes nothing out of date. Without `buildingInUse` (an older server) the
 *  chain's fallback reads the version not fixed yet as the building in use. */
export function floorOutOfDate(vs: readonly BuildingVersion[], subs: readonly SubdivisionRef[], current: string | null, buildingInUse?: string | null): boolean {
  const sub = current ? subs.find((s) => s.id === current) ?? null : null;
  if (!sub) return false;
  return inUseOf(vs, subs, current, buildingInUse ?? null).building !== versionOf(sub);
}

/** The facts of the indicators cut to the steps up to date: the apartments drawn only with Floor, the interiors' check
 *  only with Apartments, the structure and the timber only with Walls. */
export function knownFacts(f: IndicatorFacts, u: UpToDate): IndicatorFacts {
  return {
    drawn: u.floor ? f.drawn : null,
    goal: f.goal,
    check: u.apartments ? f.check : null,
    structure: u.walls ? f.structure : null,
  };
}

/** One row of what the building alone tells. */
export type KnownRow = { key: "roof" | "gross" | "net" | "units" | "supports"; name: string; value: string; title: string };

/** The building's rows (IN82 part 3): the roof (the footprint), the gross floor area of the storeys, the area for
 *  apartments (less cores and corridor: the mix's net area), the apartments the mix gives, the supports over 6.25 m
 *  apart. Without an outline only the supports' row says anything. */
export function buildingRows(x: { footprintArea: number; floors: number; netArea: number; totalUnits: number; supports: number; overSpaced: number; outline: boolean }): KnownRow[] {
  const T = textsIn(PERF);
  const none = "-";
  const m2 = T.m2;
  return [
    { key: "roof", name: T.rowRoof, value: x.outline ? m2(x.footprintArea) : none, title: T.rowRoofTitle },
    { key: "gross", name: T.rowGross(x.floors), value: x.outline ? m2(x.footprintArea * x.floors) : none, title: T.rowGrossTitle },
    { key: "net", name: T.rowNet, value: x.outline ? `≈ ${m2(x.netArea)}` : none, title: T.rowNetTitle },
    { key: "units", name: T.rowUnits, value: x.outline ? `≈ ${x.totalUnits}` : none, title: T.rowUnitsTitle },
    { key: "supports", name: T.rowSupports, value: x.supports ? T.nOfM(x.overSpaced, x.supports) : T.nonePlaced, title: T.rowSupportsTitle },
  ];
}

/** The measures a step brings, greyed with the step's name while it is not done and up to date. */
export const LATER: readonly { step: "Floor" | "Apartments" | "Walls"; names: string }[] = [
  { step: "Floor", names: "Program fit" },      // not-text: no part of the page reads LATER
  { step: "Apartments", names: "Daylight, Furnishability, Efficiency, Proportions" },      // not-text: as above
  { step: "Walls", names: "Structure, Material" },      // not-text: as above
];
