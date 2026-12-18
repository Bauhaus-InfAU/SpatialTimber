// Reuse and the archive on the page (decisions AP22, AR34; ARCHIVE.md sections 1.6 to 4).
// The architect's view stays simple: a small source chip on designs taken from the archive or the project and an
// archive card listing what an addition would do (a near duplicate is left out unless they tick it). The functions
// here hold that logic; the components draw it.
// Adding without the chat (the end of this file; ui/ArchiveAdd.tsx): the Options panel and the design sheet ask for the
// same card themselves, show its check in place (Add, Not now, no tick) and tag each interior new or in archive. "In
// the archive" is the one status of an interior: the design sheet shows it, or the one button Add to archive.
// The words are those of the language shown at the moment a function is called (texts/designs.ts).
import { getLang, textsIn } from "@spatialtimber/ui/src/lang";
import { DESIGNS } from "../texts/designs";

const tx = () => textsIn(DESIGNS);

/** Where a plan came from (a plan of an archive job; the studio recomputes it, never the agent's claim). */
export type SourceView = {
  kind: "archive" | "project" | "new" | "stretched" | "generated" | string;
  fit?: string | null;
  design?: string | null;
  /** "J7-A" of a project design */
  variant?: string | null;
  subdivision?: string | null;
  drawing?: string | null;
  sym?: string | null;
  mirrored?: boolean;
  changed?: boolean | null;
  provenance?: { model?: string | null; project?: string | null; brief?: string | null; record?: string | null; time?: string | null } | null;
  adapted_from?: string | null;
};

/** One condition of a plan's candidate: met, not met, left to the agent (with its judgement), not evaluated. */
export type ConditionRow = { name: string; state: string; value?: unknown; why?: string | null; judged?: { state?: string | null; how?: string | null } | null };

/** One design of an archive card. */
export type ArchiveRow = {
  design: string;
  apartment: string;
  job: string;
  letter: string;
  variant: string;
  subdivision?: string | null;
  status: "new" | "exact" | "near" | "refused" | string;
  why?: string | null;
  picture_url?: string | null;
  near?: { hash?: string | null; agreement?: number | null; apt_type?: string | null; provenance?: SourceView["provenance"]; picture_url?: string | null } | null;
  /** the plan's source, and what made the design (the job's kind; a person or an agent) */
  source?: SourceView | null;
  made?: { kind?: string | null; by?: string | null; agent?: string | null } | null;
};

/** One design of `archive_status`: what the archive's check says of it now, and whether it is in the archive (an exact
 *  row, or an addition this project's ledger records: `added_at` is then the time of that addition). */
export type ArchiveStatus = { design: string; status: "new" | "exact" | "near" | "refused" | string; why?: string | null; in_archive: boolean; added_at?: string | null; card?: string | null };

/** An archive card R<n>: adding designs (kind add) or fixes of an archive check (kind fix). */
export type ArchiveCard = {
  id: string;
  kind: "add" | "fix" | string;
  turn?: number | null;
  state: "open" | "adding" | "done" | "failed" | "dismissed" | string;
  note?: string | null;
  job?: string | null;
  rows: (ArchiveRow & { id?: string; check?: string; what?: string; fix?: { what?: string; by?: string } | null })[];
  confirmed?: { at: string; near: string[] } | null;
  results?: { design?: string; id?: string; status?: string; problems?: string[] }[];
  problems?: string[];
};

const DATE = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString(getLang() === "de" ? "de-DE" : "en-GB", { day: "numeric", month: "short" }) : "";
};

/** The source chip of a design: "from the archive", "from J7-A (S1)", with "mirrored" and "adapted"; null for a design
 *  of its own. */
export function sourceChip(src: SourceView | null | undefined): { text: string; title: string } | null {
  if (!src || !src.kind || src.kind === "new") return null;
  const t = tx();
  if (src.kind === "stretched")   // H346: an archive interior stretched to this outline
    return { text: t.chipStretched(!!src.mirrored), title: t.chipStretchedTitle((src.drawing ?? "").slice(0, 12)) };
  if (src.kind === "generated")   // G3: a layout of the Layout Generator, placed by a fill (fill.py, generator.SOURCE)
    return { text: t.chipGenerated, title: t.chipGeneratedTitle };
  const base = src.kind === "archive" ? t.chipFromArchive : t.chipFrom(src.variant || src.design || null, src.subdivision || null);
  const bits = [base];
  if (src.mirrored) bits.push(t.mirrored);
  if (src.changed) bits.push(t.adapted);
  const pv = src.provenance ?? {};
  const who = [pv.model, pv.brief, pv.record].filter(Boolean).join(", ");
  const title = src.kind === "archive" ? t.chipTitleArchive(who, !!src.changed) : t.chipTitleProject(src.design ?? "", !!src.changed);
  return { text: bits.join(", "), title };
}

/** The canvas badge of a plan from a source: "archive" or "J7-A · S1". */
export function sourceBadge(src: SourceView | null | undefined): string | null {
  if (!src || !src.kind || src.kind === "new") return null;
  if (src.kind === "archive" || src.kind === "stretched" || src.kind === "generated") return tx().badge(src.kind);
  return [src.variant || src.design, src.subdivision].filter(Boolean).join(" · ") || tx().badge("project");
}

/** The conditions table of a plan: each condition met, not met, or judged by the agent with its reason. */
export function conditionRows(rows: ConditionRow[] | null | undefined): { name: string; state: string; tone: "ok" | "no" | "judge" | "none"; detail: string }[] {
  const t = tx();
  return (rows ?? []).map((c) => {
    const judged = c.state === "judge" && c.judged?.state ? c.judged : null;
    const state = judged ? t.judgedBy(judged.state ?? "") : t.condState(c.state);
    const tone = judged ? (judged.state === "met" ? "ok" : "no") : c.state === "met" ? "ok" : c.state === "not met" ? "no" : c.state === "judge" ? "judge" : "none";   // not-text: the server's states
    const value = c.value === null || c.value === undefined || typeof c.value === "object" ? "" : String(c.value);
    const detail = [value, judged?.how ?? c.why ?? ""].filter(Boolean).join(" · ");
    return { name: c.name, state, tone, detail };
  });
}

/** The conditions of an archive job in a line of plain words, for the sheet's inputs. */
export function conditionsText(c: Record<string, unknown> | null | undefined): string | null {
  if (!c || !Object.keys(c).length) return null;
  const out: string[] = [];
  const t = tx();
  if (Array.isArray(c.sources)) out.push(t.condFrom(c.sources as string[]));
  if (typeof c.fit === "string") out.push(t.condFit(c.fit));
  if (c.same_type === false) out.push(t.anyType);
  if (c.mirror === false) out.push(t.notMirrored);
  if (c.brief === "meets") out.push(t.meetingBrief);
  for (const m of (Array.isArray(c.measures) ? c.measures : []) as { id?: string; min?: number; max?: number; equals?: unknown }[]) out.push(t.condMeasure(m.id, m.min, m.max, m.equals));
  for (const j of (Array.isArray(c.judge) ? c.judge : []) as string[]) out.push(t.condJudge(j));
  if (typeof c.n === "number") out.push(t.perApartment(c.n));
  return out.join("; ");
}

/** How far a look-alike agrees with the design, in per cent; null where the archive gave no number. */
const sameOf = (r: ArchiveRow): number | null => (typeof r.near?.agreement === "number" ? Math.round(r.near.agreement * 100) : null);

/** What happens to one design of an archive card, in plain words. */
export function rowWords(r: ArchiveRow): string {
  const t = tx();
  if (r.status === "new") return t.rowNew;
  if (r.status === "exact") return t.rowExact;
  if (r.status === "near") return t.rowNear(sameOf(r));
  return t.rowRefused(r.why);
}

/** The near duplicates of a card: their tick starts unticked (the architect decides each time). */
export const nearRows = (c: ArchiveCard) => c.rows.filter((r) => r.status === "near");

/** Add, as the page sends it: only the ticked designs that are near duplicates of the card. */
export function addBody(c: ArchiveCard, ticked: ReadonlySet<string>): { card: string; near: string[] } {
  return { card: c.id, near: nearRows(c).filter((r) => ticked.has(r.design)).map((r) => r.design) };
}

/** What Add would do: "Add 2 designs, record 1 more use, leave 1 out" (the refused ones are never sent). */
export function addSummary(c: ArchiveCard, ticked: ReadonlySet<string>): string {
  const n = (s: string) => c.rows.filter((r) => r.status === s).length;
  const near = nearRows(c);
  const inNear = near.filter((r) => ticked.has(r.design)).length;
  const add = n("new") + inNear;
  const bits = [];
  const t = tx();
  if (add) bits.push(t.sumAdd(add));
  if (n("exact")) bits.push(t.sumUses(n("exact")));
  if (near.length - inNear) bits.push(t.sumLeave(near.length - inNear));
  const s = bits.join(", ");
  return s ? s[0].toUpperCase() + s.slice(1) : t.nothingToAdd;
}

/** The card's state in words for the architect. */
export function cardStateText(c: ArchiveCard): string | null {
  const t = tx();
  if (c.state === "adding") return c.kind === "fix" ? t.applyingFixes : t.addingToArchive;
  if (c.state === "dismissed") return t.dismissedNothing;
  if (c.state === "done") {
    if (c.kind === "fix") return t.fixesApplied;
    const added = (c.results ?? []).filter((r) => r.status === "new" || r.status === "near").length;
    const uses = (c.results ?? []).filter((r) => r.status === "exact").length;
    const out = (c.results ?? []).filter((r) => r.status === "left_out").length;
    return t.cardDone(added, uses, out);
  }
  if (c.state === "failed") {
    const why = [...(c.problems ?? []), ...(c.results ?? []).flatMap((r) => r.problems ?? [])];
    return t.cardFailed(why.join("; "));
  }
  return null;
}

// ── adding without the chat (the Options panel, the design sheet): the page asks for the card itself ──

/** "J8-A" of the design "J8/F1-04/A" (the name the tiles and rows carry). */
export function variantOf(design: string): string {
  const p = design.split("/");
  return p.length === 3 ? `${p[0]}-${p[2]}` : design;
}

/** The tag of an interior: "in archive", or "new" for one that is not there (in the language shown); null while not
 *  known. */
export function archiveTag(s: ArchiveStatus | null | undefined): string | null {
  return s ? (s.in_archive ? tx().tagInArchive : tx().tagNew) : null;
}

/** The sheet's words for a design in the archive: "In the archive", with the day this project added it when the ledger
 *  has one. */
export function inArchiveText(s: ArchiveStatus): string {
  return tx().inArchive(DATE(s.added_at));
}

/** The line of the panel's foot for one interior, null where there is nothing to say (not known yet, or in the archive:
 *  the tile says so). `generated`: it came from the Layout Generator, so a fill without it generates again. */
export function footLine(name: string, s: ArchiveStatus | null | undefined, generated: boolean): { text: string; add: boolean } | null {
  if (!s || s.in_archive) return null;
  if (s.status === "refused") return { text: tx().footRefused(name, s.why), add: false };
  return { text: tx().footNotIn(name, generated), add: true };
}

/** The question over the check: "Add J8-A to the archive?", or "Add 5 interiors to the archive?". */
export function checkHeading(c: ArchiveCard): string {
  return c.rows.length === 1 ? tx().checkHeadingOne(c.rows[0].variant || variantOf(c.rows[0].design)) : tx().checkHeadingMany(c.rows.length);
}

/** An exact row that repeats another design of the same check (the server's words name it: "the same drawing as
 *  J9/F1-02/A of this card"), not a drawing the archive already holds. */
export const repeatsInCheck = (r: ArchiveRow): boolean => r.status === "exact" && /of this card/.test(r.why ?? "");

/** What Add does with one design of the check, in plain words. A look-alike is added as a near duplicate: the check
 *  has no tick, Add takes every row that can be added. */
export function checkWords(r: ArchiveRow): string {
  if (repeatsInCheck(r)) return (r.why ?? "").replace(/ of this card/, "");
  if (r.status === "near") return tx().checkNear(sameOf(r));
  return rowWords(r);
}

/** The same for a check of one design, as a sentence under the question. */
export function checkSentence(r: ArchiveRow): string {
  const t = tx();
  if (r.status === "new") return t.sentNew;
  if (repeatsInCheck(r)) return t.sentRepeat(checkWords(r));
  if (r.status === "exact") return t.sentExact;
  if (r.status === "near") return t.sentNear(checkWords(r));
  return t.sentRefused(r.why);
}

/** The count per kind of row, for a check of several designs: "3 new, 1 already in the archive". */
export function checkCounts(c: ArchiveCard): string {
  const n = (s: string) => c.rows.filter((r) => r.status === s && !repeatsInCheck(r)).length;
  const refused = c.rows.filter((r) => !["new", "exact", "near"].includes(r.status)).length;
  const same = c.rows.filter(repeatsInCheck).length;
  const t = tx();
  return [n("new") ? t.cntNew(n("new")) : null, same ? t.cntSame(same) : null, n("exact") ? t.cntExact(n("exact")) : null, n("near") ? t.cntNear(n("near")) : null, refused ? t.cntRefused(refused) : null].filter(Boolean).join(", ");
}

/** Whether Add is offered: at least one row can be added (a check of only refused rows offers none). */
export const canAdd = (c: ArchiveCard): boolean => c.rows.some((r) => ["new", "exact", "near"].includes(r.status));

/** Add from the check, as the page sends it: every look-alike of the card goes in as a near duplicate. */
export const checkBody = (c: ArchiveCard): { card: string; near: string[] } => ({ card: c.id, near: nearRows(c).map((r) => r.design) });

/** Where a design of the check came from, in plain words. */
export function cameFrom(r: ArchiveRow): string {
  const k = r.source?.kind;
  const t = tx();
  if (k === "generated") return t.fromGenerated;
  if (k === "stretched") return t.fromStretched;
  if (k === "archive") return t.fromArchive(!!r.source?.changed);
  if (k === "project") return t.fromProject(r.source?.variant || r.source?.design || null, !!r.source?.changed);
  if (r.made?.kind === "edit" || r.made?.by === "human") return t.fromDrawn;
  if (r.made?.agent === "placer") return t.fromFill;
  if (r.made?.by === "agent") return t.fromAgent;
  return t.fromThisProject;
}
