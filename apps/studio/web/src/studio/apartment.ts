// The designs of one apartment (decision AP20; DESIGN.md section 4). When the selection is about one apartment, the
// canvas lists all its designs, newest job first: job title, variant, agent, the tools' check (decision DP25: no
// review by default) or the review's verdict where its job had one, the accepted one marked,
// the ones that no longer fit faded with the reason. Clicking a design that fits previews it on the canvas in place of
// the accepted one; clicking through the list moves the preview; selecting something else or closing the list returns
// to the accepted design; Accept (Replace when another one is accepted) keeps the previewed design. A design that does
// not fit is never drawn: clicking it opens its sheet. The architect's own edits (WP3, kind edit) are listed like any design,
// labelled "Your edit of J7-A" by you. The functions here hold that logic; DesignCanvas draws it.
// On demand (AP64, amending AP20's display): the list no longer opens when an apartment is selected. It opens from the
// designs button beside the design sheet icon (the apartment's chip, a selected room's tag) and closes with that button,
// its close button or Esc, keeping the selection; once open it stays open while the architect selects other single apartments
// (`listOpenNext`), and it is closed again when nothing (or more than one apartment) is selected or they enter one.
import { isPlaced } from "../design/model";
import type { Placed } from "../design/model";
import { approveAction, sealText, sourceChip } from "./archive";
import type { AptDesigns, DesignRow, SelectionItem } from "./contract";
import { agentLabel } from "./jobs";
import { checkChip } from "./sheet";
import { normPlanFlags } from "./planFlags";
import type { PlanFlag } from "./planFlags";
import type { CheckFields } from "./sheet";

/** The design shown on the canvas in place of the accepted one, until the architect accepts it or leaves the list. */
export type Preview = { apartment: string; proposal: string } | null;

/** The one apartment the selection is about (the apartment, or rooms of it), else null. */
export function selectedApartment(sel: SelectionItem[]): string | null {
  const ids = new Set(sel.map((x) => x.apartment));
  return ids.size === 1 ? [...ids][0] : null;
}

/** Whether the designs list stays open after the selection or the plan editor changed (AP64): it stays open while the
 *  selection is about one apartment (the architect browses from one to the next) and outside the plan editor; deselecting, a
 *  selection of several apartments or entering one closes it, so the next selection starts closed. */
export function listOpenNext(open: boolean, selection: SelectionItem[], inside: string | null): boolean {
  return open && !inside && selectedApartment(selection) !== null;
}

/** The designs button's words (AP64): its title and the label read out, for the apartment and its number of designs. */
export function designsButtonTitle(apartment: string, count: number, open: boolean): string {
  return `Designs of ${apartment} (${count}): ${open ? "close the list (Esc)" : "browse and preview"}`;
}

export type ListRow = {
  id: string;
  job: string;
  variant: string;
  title: string;
  agent: string;
  /** the review's verdict, only for a design whose job had a review (null without one, DP25) */
  verdict: string | null;
  /** the tools' check in words ("valid, target met", "not valid"), shown where there is no verdict; null while not judged */
  check: string | null;
  accepted: boolean;
  /** accepted before, now in the history */
  before: boolean;
  /** drawn for the current outline (unknown counts as fitting, as the server does) */
  fits: boolean;
  /** why it cannot be applied now, or null */
  why: string | null;
  /** it can be drawn on the canvas: it fits and the server placed its drawing */
  drawable: boolean;
  previewed: boolean;
  /** the button of the previewed row: Accept, Replace (another one is accepted), or none */
  action: "accept" | "replace" | null;
  /** the seal of an approved design (its words), else null */
  seal: string | null;
  /** Approve, or Withdraw approval (only for a design with measures), else null */
  approve: { label: string; approved: boolean } | null;
  /** "from the archive", "from J7-A (S1), mirrored" for a design taken over, else null */
  source: { text: string; title: string } | null;
  /** the lines of the studio's parts about it (EXTEND.md 3.4, E0), beside its check */
  flags: PlanFlag[];
};

/** The drawing of design `id` placed in the building, from the designs answer. */
export function drawingOf(d: AptDesigns | undefined, id: string): Placed | null {
  if (!d) return null;
  if (d.accepted === id && isPlaced(d.drawing)) return d.drawing;
  const p = d.proposals?.find((x) => x.id === id);
  return p && isPlaced(p.drawing) ? p.drawing : null;
}

/** A design of the list can be drawn on the canvas: it fits and the server placed its drawing. */
export const canDraw = (d: AptDesigns | undefined, r: DesignRow) => r.fits !== false && !!drawingOf(d, r.id);

/** The row label of an edit in an apartment's designs list: "Your edit of J7-A", or "Your edit" from one room. */
export function editLabel(editedFrom: string | null | undefined): string {
  if (!editedFrom || editedFrom === "new") return "Your edit, from one room";
  const m = /^(J\d+)\/[^/]+\/([A-C])$/.exec(editedFrom);
  return `Your edit of ${m ? `${m[1]}-${m[2]}` : editedFrom}`;
}

/** The list of an apartment's designs as the canvas shows it. */
export function designRows(d: AptDesigns | undefined, preview: Preview, apartment: string): ListRow[] {
  const pv = preview && preview.apartment === apartment ? preview.proposal : null;
  const another = !!d?.accepted;
  return (d?.designs ?? []).map((r) => {
    const previewed = r.id === pv;
    const chk = checkChip(r as DesignRow & CheckFields);
    const why = r.why ?? null;
    const edit = r.kind === "edit";   // the architect's own edit (STEP2.md section 2): named by the design it started from
    return {
      id: r.id,
      job: r.job,
      variant: r.variant || `${r.job}-${r.letter}`,
      title: edit ? editLabel((r as DesignRow & { edited_from?: string | null }).edited_from) : (r.title ?? "").trim() || r.job,
      agent: edit ? "you" : r.agent ? agentLabel(r.agent.name, r.agent.model) : "-",
      verdict: r.verdict ?? null,
      check: chk?.text ?? null,
      accepted: !!r.accepted,
      before: (r.accepted_before?.length ?? 0) > 0,
      fits: r.fits !== false,
      why,
      drawable: canDraw(d, r),
      previewed,
      action: previewed && !r.accepted && !why ? (another ? "replace" : "accept") : null,
      seal: sealText(r.approved),
      approve: approveAction(r),
      source: sourceChip(r.source),
      flags: normPlanFlags(r.plan_flags),
    };
  });
}

/** A click on a row: a design that can be drawn is previewed (the accepted one ends the preview); any other opens its
 *  sheet. */
export function clickRow(d: AptDesigns | undefined, apartment: string, id: string): { preview: Preview; sheet: { job: string; proposal: string } | null } {
  const r = d?.designs?.find((x) => x.id === id);
  if (!r) return { preview: null, sheet: null };
  if (!canDraw(d, r)) return { preview: null, sheet: { job: r.job, proposal: r.id } };
  if (r.accepted || d?.accepted === r.id) return { preview: null, sheet: null };
  return { preview: { apartment, proposal: r.id }, sheet: null };
}

/** The preview lasts while the selection is about its apartment and the design can still be drawn and is not the
 *  accepted one (after Accept the canvas shows it as accepted). */
export function settlePreview(preview: Preview, selection: SelectionItem[], designs: Record<string, AptDesigns>): Preview {
  if (!preview) return null;
  if (selectedApartment(selection) !== preview.apartment) return null;
  const d = designs[preview.apartment];
  const r = d?.designs?.find((x) => x.id === preview.proposal);
  if (!r || r.accepted || d?.accepted === r.id || !canDraw(d, r)) return null;
  return preview;
}

/** What the preview draws on its apartment, or null. */
export function previewShown(preview: Preview, designs: Record<string, AptDesigns>): { apartment: string; design: string; drawing: Placed } | null {
  if (!preview) return null;
  const drawing = drawingOf(designs[preview.apartment], preview.proposal);
  return drawing ? { apartment: preview.apartment, design: preview.proposal, drawing } : null;
}
