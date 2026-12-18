// The 3D view's storey picker (site/SiteScene.tsx), asked from outside the scene: the chat's view command `floor`
// (studio/uiCommands.ts; ui/App.tsx) picks a storey with what the picker's own buttons call, and the page says which one
// is shown. The scene registers while it shows the storeys in 3D; without it nothing can be picked.
import { textsIn } from "@spatialtimber/ui/src/lang";
import { SITE } from "../texts/site";

/** Picks a floor (from 1) or all; null when done, else why not. */
export type StoreyTaker = (floor: number | "all") => string | null;

let taker: StoreyTaker | null = null;
let shown: number | "all" | null = null;

/** The scene says it takes picks (null when it stops; `was` so a later scene's taker is not taken away). */
export function setStoreyTaker(f: StoreyTaker | null, was?: StoreyTaker | null): void {
  if (f) taker = f;
  else if (!was || taker === was) taker = null;
}

/** The scene says which storey it shows: a floor from 1, all, or null while it shows no storeys. */
export function tellStorey(v: number | "all" | null): void {
  shown = v;
}

export const storeyShown = (): number | "all" | null => (taker ? shown : null);
export const storeysTaken = (): boolean => !!taker;

/** A pick asked of the scene: null when done, else why not. */
export function askStorey(floor: number | "all"): string | null {
  return taker ? taker(floor) : textsIn(SITE).showsNoStoreys;
}
