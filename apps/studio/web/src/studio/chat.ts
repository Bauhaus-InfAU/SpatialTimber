// The conversation as the page shows it (AP11, AP19; DESIGN.md sections 2 and 3): turns with their changed brief lines,
// job cards and option cards; a job's own option card appears as a message of the job once the job has ended done; a
// question a job's agent asked the architect while it worked appears as a card of the job at the time it asked.
import { fileLabel, plain } from "../brief/model";
import type { ChatState, JobQuestion, JobView, LineChange, OptionCard, Turn } from "./contract";

export type TimelineItem =
  | { kind: "turn"; turn: Turn }
  | { kind: "job-card"; card: OptionCard; job: JobView | null }
  | { kind: "question"; question: JobQuestion; job: JobView };

/** The turns the chat window shows (AP70): only those after the last "new conversation" marker, the marker itself not
 *  drawn. chat.json keeps every turn; this is the one place that decides what the chat shows. */
export function visibleTurns<T extends { state?: string | null }>(turns: readonly T[]): T[] {
  let from = 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].state === "new-conversation") {
      from = i + 1;
      break;
    }
  }
  return turns.slice(from);
}

/** Turns in order; each job's option card after the last turn that began before the card (when its job is done); each
 *  question of a job's agent after the last turn that began before it was asked. */
export function timeline(chat: Pick<ChatState, "turns" | "cards"> | null, jobs: JobView[]): TimelineItem[] {
  const turns = [...(chat?.turns ?? [])].sort((a, b) => a.n - b.n);
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const jobCards = (chat?.cards ?? []).filter((c) => c.job && (c.turn === null || c.turn === undefined));
  const items: TimelineItem[] = turns.map((t) => ({ kind: "turn", turn: t }));
  for (const c of jobCards) {
    const job = byId.get(c.job!) ?? null;
    if (job && job.state !== "done") continue;
    const at = Date.parse(c.at ?? job?.finished ?? "");
    let i = items.length;
    if (Number.isFinite(at)) {
      i = items.findIndex((x) => x.kind === "turn" && Date.parse(x.turn.at) > at);
      if (i < 0) i = items.length;
    }
    items.splice(i, 0, { kind: "job-card", card: c, job });
  }
  const asked = jobs.flatMap((j) => (j.questions ?? []).map((q) => ({ q, j }))).sort((a, b) => Date.parse(a.q.asked) - Date.parse(b.q.asked));
  for (const { q, j } of asked) {
    const at = Date.parse(q.asked);
    let i = items.length;
    if (Number.isFinite(at)) {
      i = items.findIndex((x) => (x.kind === "turn" ? Date.parse(x.turn.at) : x.kind === "question" ? Date.parse(x.question.asked) : Date.parse(x.card.at ?? "")) > at);
      if (i < 0) i = items.length;
    }
    items.splice(i, 0, { kind: "question", question: q, job: j });
  }
  return items;
}

/** The job cards under a turn, in the order the turn proposed them. */
export function turnJobs(t: Turn, jobs: JobView[]): JobView[] {
  const byId = new Map(jobs.map((j) => [j.id, j]));
  return (t.jobs ?? []).map((id) => byId.get(id)).filter((j): j is JobView => !!j);
}

/** The option cards a turn posted. */
export function turnCards(t: Turn, cards: OptionCard[] | undefined): OptionCard[] {
  const byId = new Map((cards ?? []).map((c) => [c.id, c]));
  return (t.cards ?? []).map((id) => byId.get(id)).filter((c): c is OptionCard => !!c);
}

/** "Confirm all" under a turn: its proposals still waiting for the architect. */
export const openProposals = (t: Turn, jobs: JobView[]) => turnJobs(t, jobs).filter((j) => j.state === "proposed");

const MARK: Record<string, string> = { ticked: "ticked", unticked: "unticked", number: "number", text: "reworded", added: "added", removed: "removed" };

/** One changed brief line, in a few words: mark, file and the line (numbers as before → after). */
export function describeChange(c: LineChange): { mark: string; where: string; what: string } {
  const after = plain(c.after);
  const before = plain(c.before);
  let what = after || before;
  if (c.change === "number") {
    const ob = [...(c.before ?? "").matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]);
    const nb = [...(c.after ?? "").matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]);
    const diffs = nb.map((v, i) => (ob[i] !== undefined && ob[i] !== v ? `${ob[i]} → ${v}` : null)).filter(Boolean);
    if (diffs.length) what = `${diffs.join(", ")}: ${after}`;
  }
  if (what.length > 110) what = `${what.slice(0, 108)}…`;
  return { mark: MARK[c.change] ?? c.change, where: fileLabel(c.file), what };
}

/** Seconds since an ISO time, as "12 s" or "3 min 04 s". */
export function since(iso: string | undefined | null, now: number): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}
