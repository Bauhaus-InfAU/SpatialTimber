// The always-on mark of an apartment whose interior in use does not comply with the criteria (2026-12-20): since a
// run of Apartments places the nearest interior where none complies, the plan says at once which apartments those
// are, without a compliance table of the chat. The server judges every interior in use by its stored measurements
// (`comply.failing_in_use`) and sends the reasons with the designs (`AptDesigns.fails`); the marks, their look and
// their words are the compliance table's (studio/complyMarks.ts), drawn by ui/FailLayer.tsx.
//
// No React here: the failing apartments of the designs read, their reasons as the table's failing rooms, the marks
// on the canvas, the words of a tag and of its hover, and the count for the lines that say how many are filled.
import type { AptDesigns, AptFails, FailReason } from "./contract";
import type { FailingRoom } from "./compliance";
import { marksOf, reasonWords } from "./complyMarks";
import type { ComplyFail, ComplyMarks, MarksModel } from "./complyMarks";
import { textsIn } from "@spatialtimber/ui/lang";
import { COMPLY } from "../texts/comply";
import { said } from "../texts/server";

/** A criteria line's name in the language shown, without the full stop the project's files end it with. */
const titleOf = (r: FailReason): string => said(r.title ?? "", r.title_code).trim().replace(/\.$/, "") || r.criterion;

/** A reason as a failing room of a compliance table. Where it names no room: with numbers of the whole apartment the
 *  line's name stands in the room's place ("Apartment living area 111.87 m², at most 105"); without numbers the
 *  line's name is the reason. */
export function asFailingRoom(apartment: string, design: string, r: FailReason): FailingRoom {
  const numbers = typeof r.measured === "number" && typeof r.limit === "number";
  const base = { rule: r.criterion, criterion: r.criterion, apartment, design, floor: null, room: r.room ?? null, measured: numbers ? r.measured! : null, limit: numbers ? r.limit! : null, unit: r.unit ?? null };
  if (r.room || r.name) return { ...base, name: r.name ?? null, words: r.words ?? null, wordsCodes: r.words_codes ?? null };
  return numbers ? { ...base, name: titleOf(r), words: r.words ?? null } : { ...base, name: null, words: titleOf(r) };
}

/** The apartments whose interior in use does not comply, in the designs' order: only where the reasons are of the
 *  design in use now (a design put in use since the read has none yet). */
export function failsOf(designs: Readonly<Record<string, AptDesigns>>): Record<string, AptFails> {
  const out: Record<string, AptFails> = {};
  for (const [apt, d] of Object.entries(designs)) {
    const f = d?.fails;
    if (f && d.accepted && f.design === d.accepted && Array.isArray(f.reasons) && f.reasons.length) out[apt] = f;
  }
  return out;
}

/** The same as the failing apartments of a table. */
export function failUnits(fails: Readonly<Record<string, AptFails>>): ComplyFail[] {
  return Object.entries(fails).map(([apartment, f]) => ({ apartment, reasons: f.reasons.map((r) => asFailingRoom(apartment, f.design, r)) }));
}

/** The marks on the canvas: every failing apartment that shows its interior in use, its failing rooms from the rooms'
 *  level on. An apartment that shows another design (a preview, an open sheet's proposal) is not marked: the reasons
 *  are not that design's. */
export function failMarks(fails: Readonly<Record<string, AptFails>>, model: MarksModel): ComplyMarks {
  const shown = failUnits(fails).filter((f) => model.shown[f.apartment]?.design === fails[f.apartment].design);
  return marksOf({ fails: shown, unchecked: [] }, model);
}

/** Every reason of an apartment in words, each once: "No loggia; Apartment living area 111.87 m², at most 105". */
export function failReasons(f: ComplyFail): string[] {
  return [...new Set(f.reasons.map((r) => reasonWords(r, 80)))];
}

/** The one tag of a failing apartment: its id and how many reasons ("F3-01 · 4 fail", "F1-02 · 1 fail"), the same
 *  short form for every apartment; the reasons themselves stand on the plan only for a selected apartment
 *  (`failLines`) and in the tag's hover (`failTitle`). */
export const failTag = (f: ComplyFail): string => textsIn(COMPLY).nFail(f.apartment, f.reasons.length);

/** The tags of a selected failing apartment: one a reason, each once ("F3-01 · No WC"). */
export const failLines = (f: ComplyFail): string[] => failReasons(f).map((w) => `${f.apartment} · ${w}`);

/** The hover of the tag: "F3-01 does not comply: no WC; ...". */
export const failTitle = (f: ComplyFail): string => textsIn(COMPLY).failTitle(f.apartment, failReasons(f).join("; "));

/** The apartments of `ids` that are filled with an interior that does not comply. */
export function notComplying(ids: readonly string[], designs: Readonly<Record<string, AptDesigns>>): Set<string> {
  const f = failsOf(designs);
  return new Set(ids.filter((a) => !!f[a]));
}
