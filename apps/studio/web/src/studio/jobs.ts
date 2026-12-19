// Jobs on the page (AP11, AP12, AP19, AP25; DESIGN.md section 3): the agent names, the choice of agent, model and effort
// preset to the orchestrator's suggestion, Codex's second question (DP11), the rows of the jobs panel (time, cost or tokens, activity, queue) and a
// job agent's question to the architect (the job waits for them: "waiting for you"; no agent runs meanwhile).
import { fmtCost, fmtSecs, fmtTokens } from "../design/model";
import type { AgentInfo, JobQuestion, JobState, JobView, WindowsOption } from "./contract";
import { isArchitect } from "./architect";
import { settingsNow } from "./settings";
import type { Names } from "./settings";
import { textsIn } from "@spatialtimber/ui/lang";
import { JOBS } from "../texts/jobs";
import { said } from "../texts/server";

const tx = () => textsIn(JOBS);
const EN = textsIn(JOBS, "en");
/** The codes the server sends beside a job's sentences (texts.py): the page says them in the language shown. */
export type JobCodes = Pick<JobView, "title_code" | "summary_codes" | "error_code" | "activity_code">;
/** A job's title, its summary, its error and what it does now, in the language shown. */
export const jobTitle = (j: { title?: string | null } & JobCodes): string => said(j.title, j.title_code);
export const jobSummary = (j: { summary?: string | null } & JobCodes): string => said(j.summary, j.summary_codes ?? undefined);
export const jobError = (j: { error?: string | null } & JobCodes): string | null => (j.error == null ? null : said(j.error, j.error_code));
export const jobActivity = (j: { activity?: string | null } & JobCodes): string | null => (j.activity == null ? null : said(j.activity, j.activity_code));

export const ACTIVE: JobState[] = ["waiting", "working", "reviewing", "measuring"];
export const ENDED: JobState[] = ["done", "failed", "stopped"];
export const isActive = (s: JobState) => ACTIVE.includes(s);
export const isEnded = (s: JobState) => ENDED.includes(s);
/** H370: what of the jobs list the cards of the chat follow (the tool cards, the windows cards): the jobs and their
 *  states. A read of the list that changes neither (the poll every 5 s, a new array each time) reads no card again; the
 *  cards were read again on every render while the list had not come yet, which flooded the server's one lock on a
 *  busy start and kept the 3D view's files waiting behind those calls in the browser's six connections. */
export const jobsStamp = (jobs: readonly Pick<JobView, "id" | "state">[]): string => jobs.map((j) => `${j.id}:${j.state}`).join("|");
/** The job's agent asked the architect and waits for their answer (AP19): nothing runs, it can be stopped. */
export const isAsking = (s: JobState) => s === "asking";
/** Stop applies to a job that waits in the queue, works, or waits for the architect's answer. */
export const canStop = (s: JobState) => isActive(s) || isAsking(s);

/** A table of words by id that reads each word in the language shown at the moment it is read. */
const worded = <K extends string>(ids: readonly K[], word: (id: K) => string): Record<K, string> => {
  const out = {} as Record<K, string>;
  for (const id of ids) Object.defineProperty(out, id, { enumerable: true, get: () => word(id) });
  return out;
};

export const STATE_LABEL: Record<JobState, string> = worded<JobState>(["proposed", "dismissed", "waiting", "working", "reviewing", "measuring", "asking", "done", "failed", "stopped"], (s) => tx().state(s));

export const KIND_LABEL: Record<string, string> = worded(["design", "archive", "brief", "analytics", "research", "archive_check", "studio"], (k) => tx().kind(k));

/** The direct placement (no AI, AP22): an archive job placed by the tools alone (its English name; `agentLabel` says
 *  it in the language shown). */
export const PLACER_LABEL = EN.placer;

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** The page's names of the agents (DESIGN.md section 3): Claude Opus, Fable, Sonnet, Haiku; Codex Astra. */
export function agentLabel(agent: string | null | undefined, model: string | null | undefined): string {
  if (!agent) return "-";
  if (agent === "codex") return "Codex Astra";      // not-text: an agent's name
  if (agent === "placer") return tx().placer;
  if (isArchitect(agent)) return tx().byHand;      // an edit job: the architect drew it, no agent ran
  if (agent === "claude-code" || agent === "claude") return model ? `Claude ${cap(model)}` : "Claude";
  return model ? `${agent} · ${model}` : agent;
}

/** The agent with its effort (AP25), as the sheet says it: "Claude Opus, effort high"; the name alone without a level. */
export function agentLine(agent: string | null | undefined, model: string | null | undefined, effort: string | null | undefined): string {
  const l = agentLabel(agent, model);
  return effort && agent ? tx().withEffort(l, effort) : l;
}

/** A choice of agent and model on a job card; `efforts` the levels the agent takes (none for the direct placement),
 *  `defaultEffort` its level for the job's kind, `effort` the level chosen on the card (AP25). */
export type AgentChoice = {
  key: string;
  agent: string;
  model: string | null;
  label: string;
  needsConfirmation: boolean;
  efforts: string[];
  defaultEffort: string | null;
  effort?: string | null;
};

/** One choice per agent and model the job's kind allows (Codex only where its `kinds` name the kind). */
export function agentChoices(agents: AgentInfo[], kind: string): AgentChoice[] {
  const out: AgentChoice[] = [];
  for (const a of agents) {
    if (a.kinds && a.kinds.length && !a.kinds.includes(kind)) continue;
    const models = a.models.length ? a.models : [a.default_model ?? null];
    const efforts = a.efforts ?? [];
    const def = efforts.length ? a.effort_by_kind?.[kind] ?? a.default_effort ?? efforts[0] : null;
    for (const m of models)
      out.push({
        key: `${a.name}|${m ?? ""}`,
        agent: a.name,
        model: m,
        label: (m && a.model_labels?.[m]) || agentLabel(a.name, m),
        needsConfirmation: !!a.needs_confirmation,
        efforts,
        defaultEffort: def && efforts.includes(def) ? def : efforts[0] ?? null,
      });
  }
  return out;
}

/** The level a choice starts with (AP25): the proposed one when its agent takes it, else that agent's default for the
 *  job's kind; none for an agent without levels. Changing the agent on the card starts again from here. */
export function presetEffort(job: Pick<JobView, "suggested">, choice: AgentChoice | null): string | null {
  if (!choice || !choice.efforts.length) return null;
  const s = job.suggested?.effort ?? null;
  return s && choice.efforts.includes(s) ? s : choice.defaultEffort;
}

/** The choice with the level on the card: the architect's pick when its agent takes it, else the preset. */
export function withEffort(job: Pick<JobView, "suggested">, choice: AgentChoice | null, picked?: string | null): AgentChoice | null {
  if (!choice) return null;
  const effort = picked && choice.efforts.includes(picked) ? picked : presetEffort(job, choice);
  return { ...choice, effort };
}

/** The levels offered beside the agent, the proposed one marked. */
export function effortOptions(job: Pick<JobView, "suggested">, choice: AgentChoice | null): { value: string; label: string }[] {
  if (!choice) return [];
  const s = job.suggested?.effort ?? null;
  return choice.efforts.map((e) => ({ value: e, label: tx().effortOption(e, e === s) }));
}

/** Whether the card differs from the proposal: another agent, model or level. */
export function choiceChanged(job: Pick<JobView, "suggested">, choice: AgentChoice | null): boolean {
  const s = job.suggested;
  if (!choice || !s) return false;
  return !(choice.agent === s.agent && (choice.model ?? "") === (s.model ?? "") && (choice.effort ?? null) === (s.effort ?? null));
}

/** The choice preset on a job card: the suggested agent and model, else that agent's first model, else the first choice. */
export function presetChoice(job: Pick<JobView, "suggested">, choices: AgentChoice[]): AgentChoice | null {
  const s = job.suggested;
  return (
    choices.find((c) => c.agent === s?.agent && (c.model ?? "") === (s?.model ?? "")) ??
    choices.find((c) => c.agent === s?.agent) ??
    choices[0] ??
    null
  );
}

/** The second question before a Codex job (DP11): its credits are limited and shared. */
export function secondQuestion(choice: AgentChoice, job: Pick<JobView, "id" | "title" | "title_code">): string {
  return tx().secondQuestion(choice.label, job.id, jobTitle(job));
}

/** Confirm, as the page sends it: a Codex job asks first and carries `confirm` only after the second yes; the level
 *  chosen on the card goes with it (AP25; null: the server takes the proposed level or the kind's default). */
export function confirmRequest(
  job: Pick<JobView, "id">,
  choice: AgentChoice,
  secondYes: boolean,
): { ask: boolean; body: { job: string; agent: string; model: string | null; confirm: boolean; effort: string | null } } {
  const ask = choice.needsConfirmation && !secondYes;
  return { ask, body: { job: job.id, agent: choice.agent, model: choice.model, confirm: choice.needsConfirmation && secondYes, effort: choice.effort ?? null } };
}

/** "F2-03, F2-04" or "F2-03, F2-04 +5". */
export function apartmentsText(apts: { id: string }[], n = 3): string {
  if (!apts.length) return "";
  const ids = apts.map((a) => a.id);
  return ids.length <= n ? ids.join(", ") : `${ids.slice(0, n - 1).join(", ")} +${ids.length - n + 1}`;
}

function elapsed(job: JobView, now: number): number | null {
  if (typeof job.seconds === "number") return job.seconds;
  if (!job.started) return null;
  const a = Date.parse(job.started);
  const b = job.finished ? Date.parse(job.finished) : now;
  return Number.isFinite(a) && Number.isFinite(b) ? Math.max(0, (b - a) / 1000) : null;
}

export type JobRow = {
  id: string;
  kind: string;
  title: string;
  apartments: string;
  agent: string;
  state: JobState;
  stateLabel: string;
  time: string;
  money: string;
  moneyTitle: string;
  activity: string | null;
  queue: string | null;
  canStop: boolean;
  error: string | null;
  /** how long the job waited for the architect's answers ("waited 3 min 05 s"), apart from the working time */
  waited: string | null;
  /** the class of the state chip when it is not the job's state (a studio change shows its stage) */
  stateClass?: string;
};

/** One row of the jobs panel. While a step works there is no cost yet (it comes with the step's end), so the row shows
 *  that step's tokens, after the cost of the ended steps if any. */
export function jobRow(job: JobView, now: number): JobRow {
  const w = tx();
  const active = isActive(job.state);
  const asking = isAsking(job.state);
  let money = "";
  if (job.state === "waiting") money = "";
  else if (active && typeof job.tokens === "number") money = job.cost_usd ? `${fmtCost(job.cost_usd)} + ${fmtTokens(job.tokens)}` : fmtTokens(job.tokens);
  else if (typeof job.cost_usd === "number") money = fmtCost(job.cost_usd);
  const t = elapsed(job, now);
  return {
    id: job.id,
    kind: KIND_LABEL[job.kind] ?? job.kind,
    title: jobTitle(job),
    apartments: apartmentsText(job.apartments ?? []),
    agent: agentLabel(job.agent?.name ?? job.suggested?.agent, job.agent ? job.agent.model : job.suggested?.model),
    state: job.state,
    stateLabel: STATE_LABEL[job.state] ?? job.state,
    time: (job.state === "waiting" && !job.started) || t === null ? "" : fmtSecs(t),
    money,
    moneyTitle: active ? w.moneyActive : w.moneyTask(settingsNow().names.task),
    activity: asking
      ? w.asks(job.question?.question ?? null)
      : active && job.state !== "waiting" ? jobActivity(job) : job.state === "failed" ? jobError(job) : null,
    queue: job.state === "waiting" && typeof job.position === "number" ? w.inQueue(job.position) : null,
    canStop: canStop(job.state),
    error: jobError(job),
    waited: typeof job.asking_s === "number" ? w.waited(fmtSecs(job.asking_s)) : null,
  };
}

/** The apartments a waiting or working job of the subdivision is on, with its job ids: the canvas's pulsing dots. */
export function workingByApartment(jobs: JobView[], subdivision: string | null): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const j of jobs) {
    if (!isActive(j.state) || (j.subdivision && subdivision && j.subdivision !== subdivision)) continue;
    for (const a of j.apartments ?? []) (out[a.id] ??= []).push(j.id);
  }
  return out;
}

/** The jobs panel leaves the architect's edits out: they are designs, not work. */
export const withoutEdits = <T extends { kind?: string | null }>(jobs: T[]): T[] => jobs.filter((j) => j.kind !== "edit");

/** The jobs of the panel: confirmed ones, those waiting for the architect's answer first, then the working ones, then waiting
 *  by place, then ended, newest first. */
export function panelJobs(jobs: JobView[]): JobView[] {
  const rank = (j: JobView) => (isAsking(j.state) ? -1 : ["working", "reviewing", "measuring"].includes(j.state) ? 0 : j.state === "waiting" ? 1 : 2);
  const num = (id: string) => Number(id.replace(/\D+/g, "")) || 0;
  return jobs
    .filter((j) => j.state !== "proposed" && j.state !== "dismissed")
    .sort((a, b) => rank(a) - rank(b) || (rank(a) === 1 ? (a.position ?? 0) - (b.position ?? 0) : num(b.id) - num(a.id)));
}

/** The question a job waits on, or null. */
export const openQuestion = (job: Pick<JobView, "state" | "question" | "questions">): JobQuestion | null =>
  isAsking(job.state) ? job.question ?? [...(job.questions ?? [])].reverse().find((q) => !q.answer) ?? null : null;

/** The answer as the page sends it (`job_answer`): an option's key, the architect's words, or both; an error when neither is
 *  given or the key is not an option of the question. */
export function answerRequest(q: Pick<JobQuestion, "options">, key: string | null, text: string): { body: { key: string | null; text: string | null } } | { error: string } {
  const words = text.trim();
  if (key && !q.options.some((o) => o.key === key)) return { error: tx().noOption(key) };
  if (!key && !words) return { error: q.options.length ? tx().chooseOrWrite : tx().writeAnswer };
  return { body: { key: key || null, text: words || null } };
}

/** The architect's answer in a few words: "You answered B (Open kitchen): "keep it open" on the card." */
export function answerText(q: Pick<JobQuestion, "answer">): string | null {
  const a = q.answer;
  if (!a) return null;
  const choice = a.key ? `${a.key}${a.title ? ` (${a.title})` : ""}` : "";
  return tx().answered(choice, a.text || null, a.via === "chat", a.turn);
}

/** The permission line of a design job that may move apartment walls (AP14; STEP3.md section 1), under its summary on
 *  the job card and at the head of its sheet's inputs: "May move the walls between F2-03 and F2-04; their types, the
 *  building outline and the cores stay."; with more than three apartments "between the apartments of this task (F2-01 to
 *  F2-06)". A line, not a control: the architect's Confirm covers it. */
export function wallsPermission(apts: { id: string }[], names: Names = settingsNow().names): string {
  const ids = apts.map((a) => a.id);
  if (ids.length > 3) {
    const s = [...ids].sort();
    return tx().wallsMayMany(names.task, s[0], s[s.length - 1]);
  }
  return tx().wallsMay(ids);
}

// ---------------------------------------------------------------------------------------- the windows option --

/** The windows option of a design or archive job (AP61, WINDOWS.md 3, step W3), one line on its card: ignored by
 *  default (the agent designs as before), or the architect's windows respected, or respected with windows suggested. */
const windowsChoice = (value: WindowsOption) => ({ value, get label() { return tx().windowsLabel(value); }, get title() { return tx().windowsTitle(value); } });
export const WINDOWS_CHOICES: { readonly value: WindowsOption; readonly label: string; readonly title: string }[] = [windowsChoice("ignore"), windowsChoice("respect"), windowsChoice("place")];

/** Whether a job's card shows the windows line: design and archive jobs. */
export const takesWindows = (job: Pick<JobView, "kind">): boolean => job.kind === "design" || job.kind === "archive";

/** The job's windows option, `ignore` when the server answered none. */
export const windowsOf = (job: Pick<JobView, "windows">): WindowsOption =>
  job.windows === "respect" || job.windows === "place" ? job.windows : "ignore";

/** The small words under the windows line: whose choice it is. */
export function windowsNote(job: Pick<JobView, "windows" | "windows_because" | "windows_dropped" | "windows_by">): string | null {
  if (isArchitect(job.windows_by)) return tx().windowsYours;
  if (job.windows_because && windowsOf(job) !== "ignore") return tx().windowsSaid(job.windows_because);
  if (job.windows_dropped) return tx().windowsDropped;
  return null;
}

/** R9 (H270): a design proposal waits for the architect's answer to the archive's offer (the card under the job carries "use
 *  these" and "design new ones"); no Confirm on the job card meanwhile. */
export const offerWaits = (job: Pick<JobView, "state" | "offer">): boolean =>
  job.state === "proposed" && (job.offer?.state === "asking" || job.offer?.state === "offered");

/** The line the job card shows about the archive's offer, or null. */
export function offerNote(job: Pick<JobView, "state" | "offer">): string | null {
  if (job.state !== "proposed" || !job.offer) return null;
  if (job.offer.state === "asking") return tx().offerAsking;
  return job.offer.words == null ? null : said(job.offer.words, job.offer.words_code);
}
