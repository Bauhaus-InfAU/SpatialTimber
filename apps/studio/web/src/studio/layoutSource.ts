// Where a layout comes from (D3 round 3, Generated.dc.html GL-P-1 to GL-P-3 and GL-A): the source of the design an
// apartment shows in the board's words (Archive, Stretched, Project, Generated), its place among the outline's variants
// ("Variant 2 of 4", previous and next) and the criteria of the brief it does not meet (the server's `unmet`: the
// check's lines not met, a generated layout's broken lines; heaviest first). The selection chip and the design sheet's
// list of the task's apartments read these; pure.
import { textsIn } from "@spatialtimber/ui/src/lang";
import { DESIGNS } from "../texts/designs";
import type { SourceView } from "./archive";
import type { AptDesigns, Unmet } from "./contract";
import { canDraw } from "./apartment";

export type { Unmet };
/** The board's word of a source, in the language shown: Archive, Stretched, Project, Generated. */
export type SourceWord = string;

/** The source in the board's word: archive as drawn, archive stretched to the outline, the layout generator, or this
 *  project (a design of an agent or the architect's own edit, taken over or new); null without a source. */
export function sourceWord(src: SourceView | null | undefined): SourceWord | null {
  const k = src?.kind;
  if (!k) return null;
  return textsIn(DESIGNS).sourceWord(k === "archive" || k === "stretched" || k === "generated" ? k : "project");
}

/** An apartment's layout as the chip and the sheet say it: its source, its place n of `of` among the outline's
 *  variants (the designs that can be drawn), the neighbours to step to, the criteria not met; `shown` its id. */
export type AptOrigin = { source: SourceWord | null; n: number; of: number; prev: string | null; next: string | null; unmet: Unmet[] | null; shown: string | null };

/** The origin of the design shown on apartment `d` (`shownId`, else its accepted one); null when it has no design that
 *  can be drawn. A shown design that is not among the variants (a sheet's proposal not listed yet) counts as n 0. */
export function aptOrigin(d: AptDesigns | undefined, shownId: string | null): AptOrigin | null {
  const rows = (d?.designs ?? []).filter((r) => canDraw(d, r));
  if (!rows.length) return null;
  const id = shownId ?? d?.accepted ?? null;
  const i = id ? rows.findIndex((r) => r.id === id) : -1;
  const row = i >= 0 ? rows[i] : (d?.designs ?? []).find((r) => r.id === id) ?? null;
  return {
    source: sourceWord(row?.source ?? (id && id === d?.accepted ? d?.accepted_source : null)),
    n: i + 1,
    of: rows.length,
    prev: i > 0 ? rows[i - 1].id : null,
    next: i >= 0 && i < rows.length - 1 ? rows[i + 1].id : i < 0 && rows.length ? rows[0].id : null,
    unmet: row?.unmet ?? null,
    shown: id,
  };
}

/** "Variant 2 of 4"; "4 variants" when the shown design is not one of them. */
export function variantWords(o: AptOrigin): string {
  return o.n > 0 ? textsIn(DESIGNS).variantOf(o.n, o.of) : textsIn(DESIGNS).nVariants(o.of);
}

/** The criteria column of the sheet's list: "all met", "2 not met", "not checked". */
export function criteriaWords(unmet: Unmet[] | null | undefined): string {
  if (!unmet) return textsIn(DESIGNS).notChecked;
  return unmet.length ? textsIn(DESIGNS).nNotMet(unmet.length) : textsIn(DESIGNS).allMet;
}

/** The head of the list behind the clay count (GL-A): "2 criteria not met", "1 criterion not met". */
export function unmetTitle(unmet: Unmet[]): string {
  return textsIn(DESIGNS).criteriaNotMet(unmet.length);
}
