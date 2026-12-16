// Reuse, approval and the archive on the page (decisions AP22, AR34, AR35; ARCHIVE.md sections 1.6 to 4).
// The architect's view stays simple: a seal on approved designs and one Approve button (the same button takes it back; only
// their click sets it), a small source chip on designs taken from the archive or the project, an archive card listing
// what an addition would do (a near duplicate is left out unless they tick it), an approval card the studio agent posts
// when they say "approve this" in the chat. The functions here hold that logic; the components draw it.
// Adding without the chat (the end of this file; ui/ArchiveAdd.tsx): the Options panel and the design sheet ask for the
// same card themselves, show its check in place (Add, Not now, no tick) and tag each interior new or in archive. The
// design sheet offers Add to archive where it offered Approve; a design approved before keeps its seal and its button
// to take the approval back.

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
  approved?: Approval | null;
  provenance?: { model?: string | null; project?: string | null; brief?: string | null; record?: string | null; time?: string | null } | null;
  adapted_from?: string | null;
};

/** The architect's approval in force: who, when, by which way (a button, or card V<n>). */
export type Approval = { by?: string | null; at?: string | null; via?: string | null; where?: string | null };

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
  approved?: Approval | null;
  near?: { hash?: string | null; agreement?: number | null; apt_type?: string | null; approved?: unknown; provenance?: SourceView["provenance"]; picture_url?: string | null } | null;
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

/** An approval card V<n>: the designs with their pictures, an Approve per design, Not now. */
export type ApprovalCard = {
  id: string;
  turn?: number | null;
  note?: string | null;
  state: "open" | "done" | "dismissed" | string;
  rows: { design: string; apartment: string; job: string; variant: string; picture_url?: string | null; approved?: Approval | null }[];
};

const DATE = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "";
};

/** The seal's words: "Approved, 18 Oct" (or null when not approved); whoever approved is the person at the studio. */
export function sealText(a: Approval | null | undefined): string | null {
  if (!a) return null;
  const when = DATE(a.at);
  return `Approved${when ? `, ${when}` : ""}${a.where === "archive" ? " (in the archive)" : ""}`;
}

/** The Approve button shows only on a design with measures; on an approved one it takes the approval back. */
export function approveAction(d: { measured?: boolean | null; approved?: Approval | null }): { label: string; approved: boolean } | null {
  if (!d.measured) return null;
  return d.approved ? { label: "Withdraw approval", approved: false } : { label: "Approve", approved: true };
}

/** The source chip of a design: "from the archive", "from J7-A (S1)", with "mirrored" and "adapted"; null for a design
 *  of its own. */
export function sourceChip(src: SourceView | null | undefined): { text: string; title: string } | null {
  if (!src || !src.kind || src.kind === "new") return null;
  if (src.kind === "stretched")   // H346: an archive interior stretched to this outline
    return { text: `stretched from the archive${src.mirrored ? ", mirrored" : ""}`, title: `Stretched from archive interior ${(src.drawing ?? "").slice(0, 12)}, checked in full before placing` };
  if (src.kind === "generated")   // G3: a layout of the Layout Generator, placed by a fill (fill.py, generator.SOURCE)
    return { text: "generated", title: "Generated by the Layout Generator" };
  const base = src.kind === "archive" ? "from the archive" : `from ${src.variant || src.design || "this project"}${src.subdivision ? ` (${src.subdivision})` : ""}`;
  const bits = [base];
  if (src.mirrored) bits.push("mirrored");
  if (src.changed) bits.push("adapted");
  const pv = src.provenance ?? {};
  const who = [pv.model, pv.brief, pv.record].filter(Boolean).join(", ");
  const title = src.kind === "archive" ? `From the archive${who ? `: ${who}` : ""}${src.changed ? ", adapted" : ", unchanged"}` : `From this project: ${src.design ?? ""}${src.changed ? ", adapted" : ", unchanged"}`;
  return { text: bits.join(", "), title };
}

/** The canvas badge of a plan from a source: "archive" or "J7-A · S1". */
export function sourceBadge(src: SourceView | null | undefined): string | null {
  if (!src || !src.kind || src.kind === "new") return null;
  if (src.kind === "archive") return "archive";
  if (src.kind === "stretched") return "stretched";
  if (src.kind === "generated") return "generated";
  return [src.variant || src.design, src.subdivision].filter(Boolean).join(" · ") || "project";
}

const STATE_WORDS: Record<string, string> = { met: "met", "not met": "not met", judge: "left to the agent", "not evaluated": "not evaluated" };

/** The conditions table of a plan: each condition met, not met, or judged by the agent with its reason. */
export function conditionRows(rows: ConditionRow[] | null | undefined): { name: string; state: string; tone: "ok" | "no" | "judge" | "none"; detail: string }[] {
  return (rows ?? []).map((c) => {
    const judged = c.state === "judge" && c.judged?.state ? c.judged : null;
    const state = judged ? `judged by the agent: ${judged.state}` : STATE_WORDS[c.state] ?? c.state;
    const tone = judged ? (judged.state === "met" ? "ok" : "no") : c.state === "met" ? "ok" : c.state === "not met" ? "no" : c.state === "judge" ? "judge" : "none";
    const value = c.value === null || c.value === undefined || typeof c.value === "object" ? "" : String(c.value);
    const detail = [value, judged?.how ?? c.why ?? ""].filter(Boolean).join(" · ");
    return { name: c.name, state, tone, detail };
  });
}

/** The conditions of an archive job in a line of plain words, for the sheet's inputs. */
export function conditionsText(c: Record<string, unknown> | null | undefined): string | null {
  if (!c || !Object.keys(c).length) return null;
  const out: string[] = [];
  const fit: Record<string, string> = { shape: "exactly the same outline", outline: "the same outline", similar: "similar outlines" };
  if (Array.isArray(c.sources)) out.push(`from ${(c.sources as string[]).map((s) => (s === "project" ? "this project" : "the archive")).join(" and ")}`);
  if (typeof c.fit === "string") out.push(fit[c.fit] ?? c.fit);
  if (c.same_type === false) out.push("any apartment type");
  if (c.mirror === false) out.push("not mirrored");
  if (c.approved === true) out.push("approved only");
  if (c.brief === "meets") out.push("meeting the brief");
  for (const m of (Array.isArray(c.measures) ? c.measures : []) as { id?: string; min?: number; max?: number; equals?: unknown }[])
    out.push(`${m.id}${m.min !== undefined ? ` at least ${m.min}` : ""}${m.max !== undefined ? ` at most ${m.max}` : ""}${m.equals !== undefined ? ` equal to ${m.equals}` : ""}`);
  for (const j of (Array.isArray(c.judge) ? c.judge : []) as string[]) out.push(`"${j}" (judged by the agent)`);
  if (typeof c.n === "number") out.push(`${c.n} per apartment`);
  return out.join("; ");
}

/** What happens to one design of an archive card, in plain words. */
export function rowWords(r: ArchiveRow): string {
  if (r.status === "new") return "new design";
  if (r.status === "exact") return "already in the archive: recorded as one more use";
  if (r.status === "near") {
    const pct = typeof r.near?.agreement === "number" ? `${Math.round(r.near.agreement * 100)} % the same` : "nearly the same";
    return `looks like an existing design (${pct})`;
  }
  return `cannot be added${r.why ? `: ${r.why}` : ""}`;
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
  if (add) bits.push(`add ${add} design${add === 1 ? "" : "s"}`);
  if (n("exact")) bits.push(`record ${n("exact")} more use${n("exact") === 1 ? "" : "s"}`);
  if (near.length - inNear) bits.push(`leave ${near.length - inNear} out`);
  const s = bits.join(", ");
  return s ? s[0].toUpperCase() + s.slice(1) : "Nothing to add";
}

/** The card's state in words for the architect. */
export function cardStateText(c: ArchiveCard): string | null {
  if (c.state === "adding") return c.kind === "fix" ? "Applying the fixes ..." : "Adding to the archive ...";
  if (c.state === "dismissed") return "Dismissed: nothing was added.";
  if (c.state === "done") {
    if (c.kind === "fix") return "The fixes are applied.";
    const added = (c.results ?? []).filter((r) => r.status === "new" || r.status === "near").length;
    const uses = (c.results ?? []).filter((r) => r.status === "exact").length;
    const out = (c.results ?? []).filter((r) => r.status === "left_out").length;
    return `Done: ${added} added${uses ? `, ${uses} more use${uses === 1 ? "" : "s"} recorded` : ""}${out ? `, ${out} left out` : ""}.`;
  }
  if (c.state === "failed") {
    const why = [...(c.problems ?? []), ...(c.results ?? []).flatMap((r) => r.problems ?? [])];
    return `Finished with problems${why.length ? `: ${why.join("; ")}` : ""}. What was written stays; the archive check offers the missing step.`;
  }
  return null;
}

// ── adding without the chat (the Options panel, the design sheet): the page asks for the card itself ──

/** "J8-A" of the design "J8/F1-04/A" (the name the tiles and rows carry). */
export function variantOf(design: string): string {
  const p = design.split("/");
  return p.length === 3 ? `${p[0]}-${p[2]}` : design;
}

/** The tag of an interior: "in archive", or "new" for one that is not there; null while not known. */
export function archiveTag(s: ArchiveStatus | null | undefined): "new" | "in archive" | null {
  return s ? (s.in_archive ? "in archive" : "new") : null;
}

/** The sheet's words for a design in the archive: "In the archive", with the day this project added it when the ledger
 *  has one. */
export function inArchiveText(s: ArchiveStatus): string {
  const when = DATE(s.added_at);
  return `In the archive${when ? `, ${when}` : ""}`;
}

/** The line of the panel's foot for one interior, null where there is nothing to say (not known yet, or in the archive:
 *  the tile says so). `generated`: it came from the Layout Generator, so a fill without it generates again. */
export function footLine(name: string, s: ArchiveStatus | null | undefined, generated: boolean): { text: string; add: boolean } | null {
  if (!s || s.in_archive) return null;
  if (s.status === "refused") return { text: `${name} cannot be added to the archive${s.why ? `: ${s.why}` : ""}.`, add: false };
  return { text: `${name} is not in the archive${generated ? ": the next fill would generate again" : ""}.`, add: true };
}

/** The question over the check: "Add J8-A to the archive?", or "Add 5 interiors to the archive?". */
export function checkHeading(c: ArchiveCard): string {
  return c.rows.length === 1 ? `Add ${c.rows[0].variant || variantOf(c.rows[0].design)} to the archive?` : `Add ${c.rows.length} interiors to the archive?`;
}

/** An exact row that repeats another design of the same check (the server's words name it: "the same drawing as
 *  J9/F1-02/A of this card"), not a drawing the archive already holds. */
export const repeatsInCheck = (r: ArchiveRow): boolean => r.status === "exact" && /of this card/.test(r.why ?? "");

/** What Add does with one design of the check, in plain words. A look-alike is added as a near duplicate: the check
 *  has no tick, Add takes every row that can be added. */
export function checkWords(r: ArchiveRow): string {
  if (repeatsInCheck(r)) return (r.why ?? "").replace(/ of this card/, "");
  if (r.status === "near") {
    const pct = typeof r.near?.agreement === "number" ? ` (${Math.round(r.near.agreement * 100)} % the same)` : "";
    return `looks like a stored one${pct}: it is added as a near duplicate`;
  }
  return rowWords(r);
}

/** The same for a check of one design, as a sentence under the question. */
export function checkSentence(r: ArchiveRow): string {
  if (r.status === "new") return "It is a new design.";
  if (repeatsInCheck(r)) return `It is ${checkWords(r)}.`;
  if (r.status === "exact") return "It is already in the archive: Add records one more use.";
  if (r.status === "near") return `It ${checkWords(r)}.`;
  return `It cannot be added${r.why ? `: ${r.why}` : ""}.`;
}

/** The count per kind of row, for a check of several designs: "3 new, 1 already in the archive". */
export function checkCounts(c: ArchiveCard): string {
  const n = (s: string) => c.rows.filter((r) => r.status === s && !repeatsInCheck(r)).length;
  const refused = c.rows.filter((r) => !["new", "exact", "near"].includes(r.status)).length;
  const same = c.rows.filter(repeatsInCheck).length;
  return [n("new") ? `${n("new")} new` : null, same ? `${same} with the drawing of another of these` : null, n("exact") ? `${n("exact")} already in the archive` : null, n("near") ? `${n("near")} looking like a stored one` : null, refused ? `${refused} that cannot be added` : null].filter(Boolean).join(", ");
}

/** Whether Add is offered: at least one row can be added (a check of only refused rows offers none). */
export const canAdd = (c: ArchiveCard): boolean => c.rows.some((r) => ["new", "exact", "near"].includes(r.status));

/** Add from the check, as the page sends it: every look-alike of the card goes in as a near duplicate. */
export const checkBody = (c: ArchiveCard): { card: string; near: string[] } => ({ card: c.id, near: nearRows(c).map((r) => r.design) });

/** Where a design of the check came from, in plain words. */
export function cameFrom(r: ArchiveRow): string {
  const k = r.source?.kind;
  if (k === "generated") return "generated by the Layout Generator";
  if (k === "stretched") return "stretched from an interior of the archive";
  if (k === "archive") return `placed from the archive${r.source?.changed ? ", adapted" : ""}`;
  if (k === "project") return `taken from ${r.source?.variant || r.source?.design || "another design"} of this project${r.source?.changed ? ", adapted" : ""}`;
  if (r.made?.kind === "edit" || r.made?.by === "human") return "drawn in the studio";
  if (r.made?.agent === "placer") return "placed by a fill";
  if (r.made?.by === "agent") return "designed by an agent of the studio";
  return "a design of this project";
}
