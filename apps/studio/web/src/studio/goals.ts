// Which measure a goal of the brief aims at (2026-12-15, the panels' proposal C: a goal is a tag on its measure in the
// Performance panel). The brief files hold no such link yet, so this is the panel's reading of the goal's words.
import { itemView } from "../brief/model";
import type { DesignFile } from "../brief/model";
import { lineSaid } from "../texts/titles";

/** The measure a goal of the brief aims at, read from its words (the brief files hold no such link yet, so this is the
 *  panel's reading: dark area is Daylight, hall or circulation area is Efficiency, furniture is Furnishability, room
 *  proportions are Proportions, shafts are Shafts); null when the words name none. */
export function goalMeasure(title: string): string | null {
  const t = title.toLowerCase();
  if (/\bdark\b|daylight/.test(t)) return "daylight-depth";
  if (/\bhall\b|circulation|corridor/.test(t)) return "hall-share";
  if (/furni/.test(t)) return "apartment-furniture-score";
  if (/proportion|elongat/.test(t)) return "room-elongation";
  if (/shaft/.test(t)) return "shafts";
  return null;
}

/** The goals switched on, by the measure each aims at: the goal's title in the language shown (the measure is read
 *  from the title as the file has it). */
export function goalsByMeasure(goals: DesignFile | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const bl of goals?.blocks ?? []) {
    if (bl.kind !== "item" || !bl.ticked) continue;
    const title = itemView(bl).title;
    const m = goalMeasure(title);
    if (m && !out[m]) out[m] = lineSaid("goals", bl.id, title);
  }
  return out;
}
