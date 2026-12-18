// D3 round 2 (the architect's go 2026-12-13, board "Left panel: Design Brief"): the states of the steps of the Building tab
// (Outline, Cores, Supports), divided by a line. Done: a clay check. Being edited on the plan: the clay rail on its left at
// full strength, the other steps at half, "editing on the plan" and a Done button. Not ready: an empty grey ring, its title
// grey, "not ready · needs <step>" on the right, its values shown as "–". No React here.
//
// The readiness is the one the code already knows (site/chain.ts `placeChain`): the outline is placed from the building
// picked (or drawn by hand), the cores need the outline, the supports are placed once there is a core.
import type { Layer } from "./buildingLayers";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { BRIEF } from "../texts/brief";

/** What each step needs before it can be placed, in the words of the "not ready" note. */
export const STEP_NEEDS: Readonly<Record<Layer, string>> = {      // in the language shown when a word is read (texts/brief.ts)
  get outline() { return textsIn(BRIEF).stepNeeds("outline"); },
  get cores() { return textsIn(BRIEF).stepNeeds("cores"); },
  get supports() { return textsIn(BRIEF).stepNeeds("supports"); },
};

/** What the tab knows of the building for the steps' states. */
export type StepFacts = { site: boolean; contour: boolean; cores: number; supports: number };

export type StepLook = {
  /** done: placed (the clay check); notReady: what it needs is missing; open: neither (an empty ring, the title in ink) */
  state: "done" | "notReady" | "open";
  /** the step edited on the plan (the full clay rail, "editing on the plan", Done) */
  editing: boolean;
  /** another step is edited on the plan: this one drops to half strength */
  dim: boolean;
  /** the step it needs, when not ready */
  needs: string | null;
  /** the note on the right of its title: "editing on the plan", "not ready · needs Cores", else its hand adjustments */
  note: string;
};

/** Whether a step's own element is placed. */
export function stepSet(l: Layer, f: StepFacts): boolean {
  return l === "outline" ? f.contour : l === "cores" ? f.cores > 0 : f.supports > 0;
}

/** Whether what a step needs is there (placeChain: outline from the building or drawn by hand, cores on the outline,
 *  supports once there is a core). */
export function stepReady(l: Layer, f: StepFacts): boolean {
  return l === "outline" ? f.site || f.contour : l === "cores" ? f.contour : f.cores > 0;
}

/** The look of one step of the Building tab. A step already placed counts as done even when what it needs went since
 *  (a core removed by hand leaves its supports): its values stay shown. */
export function stepLook(l: Layer, f: StepFacts, active: Layer | null, hand = ""): StepLook {
  const set = stepSet(l, f);
  const notReady = !set && !stepReady(l, f);
  const editing = active === l;
  const state = set ? "done" : notReady ? "notReady" : "open";
  const needs = notReady ? STEP_NEEDS[l] : null;
  return { state, editing, dim: active !== null && !editing, needs, note: editing ? textsIn(BRIEF).editingOnPlan : needs ? textsIn(BRIEF).notReady(l) : hand };
}
