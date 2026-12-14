// IN140, IN141 (H375, finished in H376): the Floor step names only the floor plans her generator kept ("32 floor plans").
// What it made, dropped as near copies or over her cap, and how many of the kept still show a shape defect are in a
// tooltip only (her catalog's `report()`, engine ec84f0d5). No React here.
import type { GenerateReport } from "../building/her";

const n0 = (x: number) => x.toLocaleString("en-GB");

/** The kept number as the Floor step says it: "32 floor plans", "1 floor plan". */
export function keptWords(kept: number): string {
  return `${n0(kept)} floor plan${kept === 1 ? "" : "s"}`;
}

/** The tooltip of the kept number from her report: how many were made, dropped and kept, and how many of the kept still
 *  show a shape defect. null without a report (a catalog not made by Generate, or an older snapshot). */
export function keptTip(r: GenerateReport | null | undefined): string | null {
  if (!r || typeof r.generated !== "number" || typeof r.kept !== "number") return null;
  const parts = [`The generator made ${n0(r.generated)} floor plan${r.generated === 1 ? "" : "s"} and kept ${n0(r.kept)}`];
  const dropped: string[] = [];
  if (r.nearCopies > 0) dropped.push(`${n0(r.nearCopies)} as near copies of a better one`);
  if (r.overCap > 0) dropped.push(`${n0(r.overCap)} over its limit`);
  if (dropped.length) parts.push(`dropped ${dropped.join(" and ")}`);
  const tip = parts.join("; ");
  return r.unclean > 0 ? `${tip}. ${n0(r.unclean)} of the kept still show a shape defect.` : `${tip}.`;
}
