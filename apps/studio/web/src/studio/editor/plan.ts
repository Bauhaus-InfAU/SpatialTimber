// Why a plan is not a plan of this apartment at all, and whether the studio can save it. Since N2 (EDITOR2.md 2.2,
// handover H118) `planProblems` is P0's `malformed` (`studio/plan2.ts`): for a plan without `open` and `walls` the words
// of the server's `edits.malformed` (with `stc.floorplan.tools.plan_problems` first), word for word, plus where a door
// lies (never inside one room, on the outline only the entrance); for a plan with the lists of drawing format 2 also
// where each room line and free-standing wall lies. Kept equal by the fixture answers of `tests/fixtures/editor/
// plans.json` (written by `tests/integration/studio_fakes/editor_fixture.py`) and by P0's shared cases
// (`tests/fixtures/plan2/cases.json`). The page knows before a save what the server would refuse (EDITOR.md section 8:
// the page judges, the server checks).
import { TYPES9 as TYPES9_, isFormat2, malformed } from "../plan2";
import { textsIn } from "@spatialtimber/ui/lang";
import { EDITOR_OPS } from "../../texts/editorOps";
import { opsTexts } from "./opsTexts";

const tx = opsTexts;
const EN = textsIn(EDITOR_OPS, "en");

export const TYPES9 = TYPES9_;
export const MAX_FURNITURE_PIECES = 200;
export const FURNITURE_FORMAT = "stc-plan-furniture@1";

/** Why `plan` is not a plan of the apartment whose outline rows are `brief.rows` (`plan2.malformed`), with the ticked
 *  zone types `zones` (their titles) allowed as room types; empty when it is one. */
export function planProblems(brief: { rows: readonly string[] }, plan: unknown, zones: readonly string[] = []): string[] {
  return malformed(brief.rows, plan, zones);
}

/** The studio stores plans with room lines and free-standing walls (drawing format 2, P3 of `docs/open_walls.md`, on
 *  since H120): a plan with the lists is saved, checked and measured as it is, and deleting part of a wall between two
 *  rooms leaves the rest standing free (EDITOR2.md 7.8). Before P3 a plan with the lists was not saved and the editor's
 *  steps kept the architect's plans in today's form. */
export const LISTS_SAVED = true;

/** The words the edit card shows for a plan with free-standing walls or room lines; with `LISTS_UNDO` when the plan
 *  the edit started from had none (a step made them). */
export const LISTS_NOT_SAVED = EN.listsNotSaved;
export const LISTS_UNDO = EN.listsUndo;

/** Why the studio cannot save the plan as it is (empty: it can): with `listsSaved` false (before P3, `LISTS_SAVED`), a
 *  plan with room lines or free-standing walls; `base` the plan the edit started from. */
export function saveProblems(plan: unknown, opts: { base?: unknown; listsSaved?: boolean } = {}): string[] {
  if (opts.listsSaved ?? LISTS_SAVED) return [];
  if (!isFormat2(plan)) return [];
  return [opts.base !== undefined && opts.base !== null && !isFormat2(opts.base) ? tx().listsUndo : tx().listsNotSaved];
}
