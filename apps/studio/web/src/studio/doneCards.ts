// The message a task leaves in the chat when it ends while the page is open, without React: what was made and its result
// in one sentence, with "Show on the plan" and "Use this design" where they apply; a task that failed or was stopped says
// so. The cards are the page's own (ui/useDoneCards.ts): chat.json keeps nothing of them, so a reload brings none back.
// Every fact is the task's own: the plans and their check from its sheet (`job_sheet`), its error, its summary. "Meets
// all criteria" is said only where the check says so: valid, its target met and no criteria line left not met.
import { textsIn } from "@spatialtimber/ui/lang";
import { CHAT } from "../texts/chat";
import { titleSaid } from "../texts/titles";
import { canDraw } from "./apartment";
import type { AptDesigns, JobSheet, JobView } from "./contract";
import { apartmentsText, isEnded, jobError, jobSummary, jobTitle } from "./jobs";
import { settingsNow } from "./settings";
import { checkChip } from "./sheet";
import type { CheckFields } from "./sheet";

export type DonePlan = {
  proposal: string;
  apartment: string;
  /** the check says so itself: valid, target met, no criteria line not met */
  allMet: boolean;
  /** the criteria lines not met; null when the plan was never checked */
  unmet: { id: string; name: string }[] | null;
  check: CheckFields;
};
/** What the sheet of an ended task says it made; null where the sheet was not read (or could not be). */
export type DoneFacts = { plans: DonePlan[]; lines: number };
export type DoneCard = { job: JobView; facts: DoneFacts | null };
export type DoneItem = { kind: "done"; card: DoneCard };
export type DoneTone = "ok" | "plain" | "failed";

const PLAN_KINDS = ["design", "archive"];
const makesPlans = (job: JobView) => PLAN_KINDS.includes(job.kind);

/** The interiors a Run placed: a task in the list like any other, but with up to three plans for every apartment. Its
 *  sheet is not read for the card (it is large, and the Run goes on with Walls); its own summary says what it did, the apartments no
 *  complying interior was found for included. */
const isFill = (job: JobView) => job.title_code?.code === "job.title.fill";      // not-text: the server's code

/** The tasks of `ended` that get a card: each once (`had`: the ones that had theirs), never the architect's own edits. */
export const newlyDone = (ended: readonly JobView[], had: ReadonlySet<string>): JobView[] => ended.filter((j) => isEnded(j.state) && j.kind !== "edit" && !had.has(j.id));

/** Whether the card needs the task's sheet: for the plans of a design or archive task, and a brief task's lines. */
export const needsSheet = (job: JobView): boolean => job.state === "done" && !isFill(job) && (makesPlans(job) || job.kind === "brief");

export function factsOf(sheet: JobSheet): DoneFacts {
  const plans = (sheet.result.plans ?? []).map((p): DonePlan => {
    const check = p as typeof p & CheckFields;
    const unmet = p.unmet ?? null;
    return { proposal: p.proposal, apartment: p.apartment, allMet: check.valid === true && check.target === true && unmet?.length === 0, unmet, check };
  });
  return { plans, lines: sheet.result.lines?.length ?? 0 };
}

// ── the words ────────────────────────────────────────────────────────────────────────────────────────────────────────

export const doneHead = ({ job }: DoneCard): string => textsIn(CHAT).doneHead(job.state, jobTitle(job));

/** The result in one plain sentence, in the language shown. */
export function doneSentence({ job, facts }: DoneCard): string {
  const t = textsIn(CHAT);
  if (job.state === "failed") return t.doneFailed(jobError(job));
  if (job.state === "stopped") return t.doneStopped;
  if (isFill(job)) return jobSummary(job);
  const names = settingsNow().names;
  if (job.kind === "brief" && facts) return t.doneLines(facts.lines, t.name(names, "knowledge"));
  if (!makesPlans(job)) return t.doneOther;
  const apts = apartmentsText(job.apartments ?? []);
  if (!facts) return t.donePlans(job.plans ?? null, apts);
  const { plans } = facts;
  if (!plans.length) return t.donePlans(0, apts);
  if (plans.length > 1) return t.donePlansCheck(plans.length, apartmentsText([...new Set(plans.map((p) => p.apartment))].map((id) => ({ id }))), plans.filter((p) => p.allMet).length, plans.every((p) => p.unmet === null));
  const [p] = plans;
  if (p.allMet) return t.donePlanMet(p.apartment);
  if (p.unmet?.length) return t.donePlanUnmet(p.apartment, p.unmet.map((u) => titleSaid("criterion", u.id, u.name)));
  return t.donePlanCheck(p.apartment, checkChip(p.check)?.text ?? null);
}

/** The card's colour: green only for a task that ended done with a result nothing speaks against. */
export function doneTone({ job, facts }: DoneCard): DoneTone {
  if (job.state === "failed") return "failed";
  if (job.state !== "done") return "plain";
  if (isFill(job)) return job.summary_codes?.some((c) => c?.code === "job.summary.fill.fallback") ? "plain" : "ok";      // not-text: the server's code
  if (!makesPlans(job)) return "ok";
  return facts?.plans.some((p) => p.allMet) ? "ok" : "plain";
}

// ── the actions ──────────────────────────────────────────────────────────────────────────────────────────────────────

export type DoneActions = {
  /** per apartment the plan to show on the canvas; null: none of them can be drawn on the floor plan in use */
  show: Record<string, string> | null;
  /** the plans "Use this design" takes, one for each apartment; null: a set of candidates, one that cannot be taken, or
   *  all of them in use already */
  use: string[] | null;
  inUse: boolean;
};

/** What the card offers now, from the designs of the floor plan shown (`designs`, read again after every change): so a
 *  design taken in another place, or one the floor plan left behind, is not offered. */
export function doneActions({ job, facts }: DoneCard, designs: Readonly<Record<string, AptDesigns>>): DoneActions {
  const none: DoneActions = { show: null, use: null, inUse: false };
  // the walls a task proposes have a card of their own, which takes its plans with their walls
  if (job.state !== "done" || job.walls || !facts?.plans.length) return none;
  const rows = facts.plans.map((p) => {
    const d = designs[p.apartment];
    const row = d?.designs?.find((r) => r.id === p.proposal);
    return row && canDraw(d, row) ? { ...p, used: d.accepted === row.id || row.accepted, why: row.why ?? null } : null;
  });
  const drawn = rows.filter((r): r is NonNullable<typeof r> => !!r);
  if (!drawn.length) return none;
  const show: Record<string, string> = {};
  for (const r of drawn) show[r.apartment] ??= r.proposal;
  const single = drawn.length === facts.plans.length && Object.keys(show).length === drawn.length;
  const inUse = single && drawn.every((r) => r.used);
  return { show, use: single && !inUse && drawn.every((r) => r.used || !r.why) ? drawn.map((r) => r.proposal) : null, inUse };
}

// ── among the messages ───────────────────────────────────────────────────────────────────────────────────────────────

const at = (c: DoneCard) => {
  const t = Date.parse(c.job.finished ?? "");
  return Number.isFinite(t) ? t : Infinity;      // without a time it goes last
};

/** The cards among the chat's messages by the time their task ended; `timeOf` gives the time of every other item. A
 *  cleared chat (`cleared`: when) leaves out the ones before it, as it does the turns. */
export function placeDoneCards<T>(items: readonly T[], cards: readonly DoneCard[], timeOf: (x: T) => number, cleared: string | null = null): (T | DoneItem)[] {
  const from = Date.parse(cleared ?? "");
  const out: (T | DoneItem)[] = [...items];
  const isDone = (x: T | DoneItem): x is DoneItem => (x as DoneItem).kind === "done";
  for (const card of [...cards].filter((c) => !(at(c) <= from)).sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)))) {
    const i = out.findIndex((x) => (isDone(x) ? at(x.card) : timeOf(x)) > at(card));
    out.splice(i < 0 ? out.length : i, 0, { kind: "done", card });
  }
  return out;
}

/** The cards not read yet, for the count on the closed chat's button: new ones count while it is closed, opening it
 *  reads them all. */
export const unreadAfter = (unread: number, added: number, open: boolean): number => (open ? 0 : unread + added);
