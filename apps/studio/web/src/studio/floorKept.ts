// IN140, IN141 (H375, finished in H376): the Floor step names only the floor plans her generator kept ("32 floor plans").
// What it made, dropped as near copies or over her cap, and how many of the kept still show a shape defect are in a
// tooltip only (her catalog's `report()`, engine ec84f0d5). No React here.
import type { GenerateReport } from "../building/her";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { STEPS as T } from "../texts/steps";

/** The kept number as the Floor step says it: "32 floor plans", "1 floor plan". */
export function keptWords(kept: number): string {
  return textsIn(T).keptPlans(kept);
}

/** The tooltip of the kept number from her report: how many were made, dropped and kept, and how many of the kept still
 *  show a shape defect. null without a report (a catalog not made by Generate, or an older snapshot). */
export function keptTip(r: GenerateReport | null | undefined): string | null {
  if (!r || typeof r.generated !== "number" || typeof r.kept !== "number") return null;
  return textsIn(T).keptTip(r);
}
