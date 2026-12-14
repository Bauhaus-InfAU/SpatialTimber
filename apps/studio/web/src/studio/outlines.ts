// Editing the apartment outlines in the Floor step (H296; R24: "one can move the apartment outlines before the layouts
// are generated or after they are generated one can edit the rooms, interiors etc."; R22 and IN78: editing has no step
// of its own). In Floor her canvas draws the options and the subdivision in use; it cannot move the walls between
// apartments. A double click on an apartment there shows the design canvas's floor editor (ui/editor/FloorLevel.tsx) for
// the subdivision in use, in the same box with the same camera (studio/still.ts `planLayers`, its third state): the walls
// between apartments are dragged, Ctrl+Z takes a step back, Done or Esc leaves, and the steps made are saved as a new
// subdivision S<n> (`walls_save`), which becomes the one in use and the child of the old one in the tree of variants.
// The floor editor works on a saved subdivision (its export, its briefs): a ranked option that is not chosen has none,
// so the subdivision in use is the one edited, and the line on the plan says so when another option is shown.
// No React here: the apartment under a point of her plan (`apartmentAt`), the line on the plan (`outlineLine`), whether
// the edit may start (`outlineBlock`), and the steps an edit of the outlines makes outdated (`staleSteps`).
import { floorStackOffset } from "../building/her";
import type { ApartmentType, Point2D } from "../building/her";
import { floorLayoutsOf } from "../building/subdivision";
import type { ChosenSubdivision, Apartment } from "../building/subdivision";
import { hitAt } from "./anchor";
import type { Step } from "./steps";

/** The apartment of subdivision `sub` under the point `p` of the plan (metres, the stack's frame: floor f drawn `offset
 *  * f` lower, her `floorStackOffset` of the building's points), or null between the apartments and outside. */
export function apartmentAt(sub: ChosenSubdivision & { apartments: Apartment[] }, types: ApartmentType[], points: Point2D[], p: Point2D): string | null {
  const layouts = floorLayoutsOf(sub, types);
  return hitAt(p, { layouts, offset: floorStackOffset(points), apartments: sub.apartments, shown: {}, box: null })?.apartment ?? null;
}

/** Why a double click in Floor does not start the edit (null: it starts): only on the plan, in Floor, with a
 *  subdivision in use and nothing running. */
export function outlineBlock(f: { step: Step; plan: boolean; inUse: string | null; running: boolean }): string | null {
  if (f.step !== "apartments" || !f.plan) return "not in Floor";
  if (!f.inUse) return "Choose an option first: its outlines can be moved once it is the subdivision in use";
  if (f.running) return "Something is running: wait for it or stop it, then move the outlines";
  return null;
}

/** The line on the plan while the outlines are edited: what is edited, how, and how to leave. `shownKey` the option her
 *  canvas showed (null: the subdivision in use itself), `inUseKey` the key of the subdivision in use. */
export function outlineLine(sid: string, shownKey: string | null, inUseKey: string | null): string {
  const other = !!shownKey && shownKey !== inUseKey;
  const what = other ? `Moving the outlines of ${sid}, the subdivision in use (option ${shownKey} is edited once it is chosen)` : `Moving the outlines of ${sid}`;
  return `${what}: drag a wall between two apartments; Ctrl+Z takes a step back; Done or Esc saves them as a new subdivision.`;
}

/** What the step bar knows of the subdivision in use for its "outdated" (R22, H288; H296). */
export type StaleFacts = {
  /** it was made by moving the outlines of another subdivision (`from`, a walls save: the architect's or a job's they accepted) */
  edited: boolean;
  apartments: number;
  /** its apartments with an interior in use (the designs of the old subdivision come along, moved ones carried) */
  inUse: number;
  /** a fill was made on it (`fill_read.run`) */
  filled: boolean;
  /** a structure run was made on it, and whether it is of the interiors in use now */
  structureRun: boolean;
  structureCurrent: boolean;
  /** the subdivision it came from had a structure run */
  parentStructure: boolean;
  /** how far the steps are made (studio/steps.ts `madeUpTo`) */
  made: number;
  /** H342: the apartments whose interior was taken out (Delete) and not placed again yet */
  takenOut?: number;
};

/** The steps an edit made outdated; they run again when pressed (studio/steps.ts `pressOf`). Apartments: the outlines
 *  were moved after the interiors were made (they came along from the old subdivision, the moved ones carried with their
 *  rooms following), until a fill is made on the new subdivision. Walls: the interiors changed since the structure run;
 *  or the outlines were moved after the old subdivision's structure was found and none was found on the new one (also
 *  while Apartments is still to make again: the step bar says "outdated" on a step ahead too). */
export function staleSteps(f: StaleFacts): Partial<Record<Step, boolean>> {
  return {
    // a fill on the new subdivision makes it current, also when it left apartments empty (their reasons are the fill's
    // summary; 2026-12-04: the step kept saying "out of date" after a fill that found no archive interior)
    // H342: an interior taken out makes Apartments out of date until a run places it again (IN106 (5))
    interiors: (f.edited && f.inUse > 0 && !f.filled) || (f.takenOut ?? 0) > 0,
    // H300: a subdivision made in Floor starts without interiors (nothing came along): Walls is simply ahead, not outdated
    structure: f.structureRun ? f.made >= 2 && !f.structureCurrent : f.edited && f.parentStructure && f.inUse > 0,
  };
}
