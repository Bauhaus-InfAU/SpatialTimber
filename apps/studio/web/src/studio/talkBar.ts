// The chat and task bar at the foot of the plan (IN82 part 5, R43, H310): what its task pill says. The pill names the
// one thing running now that the architect waits for, with its seconds, and how many more run: first a step run (the step
// band's), then a task's agent that asked them, then the studio agent answering, then a working task, then a task in
// the queue, then the Furnisher refurnishing an apartment after an edit. A click on the pill opens the task list.
import { fmtSecs } from "../design/model";
import type { JobView } from "./contract";
import { KIND_LABEL, isActive, isAsking, withoutEdits } from "./jobs";

export type PillItem = { key: string; label: string; secs: number | null; spin: boolean; title: string };
export type Pill = PillItem & { more: number; text: string };

export type PillInput = {
  /** the step run, in the step band's words ("Apartments: placing 5 of 13") */
  run: { words: string } | null;
  /** the studio agent answering since (ISO), or null */
  agent: { since: string | null } | null;
  jobs: readonly JobView[];
  /** the apartments the Furnisher works on and the seconds it has worked */
  furnishing: { n: number; secs: number } | null;
};

const secsSince = (iso: string | null | undefined, now: number): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.max(0, (now - t) / 1000) : null;
};

/** The seconds a job has worked: its own count, else since it started. */
function jobSecs(j: JobView, now: number): number | null {
  if (typeof j.seconds === "number") return j.seconds;
  return secsSince(j.started, now);
}

const kindOf = (j: JobView) => KIND_LABEL[j.kind] ?? j.kind;

/** Everything running now, in the pill's order. `now` epoch milliseconds. */
export function runningItems(p: PillInput, now: number): PillItem[] {
  const out: PillItem[] = [];
  if (p.run) out.push({ key: "run", label: p.run.words, secs: null, spin: true, title: `${p.run.words}: the step band shows how far it is and stops it` });
  const jobs = withoutEdits(p.jobs.filter((j) => isActive(j.state) || isAsking(j.state)));
  for (const j of jobs.filter((x) => isAsking(x.state))) out.push({ key: `job:${j.id}`, label: `${j.id} asks you`, secs: null, spin: false, title: `${j.id} ${kindOf(j)}: ${j.question?.question ?? j.title}` });
  if (p.agent) out.push({ key: "agent", label: "Studio agent: working", secs: secsSince(p.agent.since, now), spin: true, title: "The studio agent is answering your message: Open chat to follow it, Stop ends it" });
  for (const j of jobs.filter((x) => !isAsking(x.state) && x.state !== "waiting")) out.push({ key: `job:${j.id}`, label: `${j.id} ${kindOf(j)}`, secs: jobSecs(j, now), spin: true, title: `${j.id} ${kindOf(j)}: ${j.title}${j.activity ? ` (${j.activity})` : ""}` });
  for (const j of jobs.filter((x) => x.state === "waiting")) out.push({ key: `job:${j.id}`, label: `${j.id} waits`, secs: null, spin: false, title: `${j.id} ${kindOf(j)}: ${j.title}, waiting for a free agent` });
  if (p.furnishing && p.furnishing.n > 0) out.push({ key: "furnish", label: `Furnishing ${p.furnishing.n}`, secs: p.furnishing.secs, spin: true, title: `The Furnisher furnishes ${p.furnishing.n} apartment${p.furnishing.n === 1 ? "" : "s"} after your edit` });
  return out;
}

/** The pill: the first item running, "· 6 s" when its seconds are known, "+2" for the others; null when nothing runs. */
export function pillOf(p: PillInput, now: number): Pill | null {
  const items = runningItems(p, now);
  if (!items.length) return null;
  const first = items[0];
  const more = items.length - 1;
  const text = `${first.label}${first.secs !== null ? ` · ${fmtSecs(first.secs)}` : ""}`;
  const title = items.map((x) => x.title).join("\n");
  return { ...first, more, text, title };
}

/** Does the pill count seconds (so the shared clock runs)? */
export const pillTicks = (p: PillInput): boolean => !!p.agent || !!p.furnishing?.n || p.jobs.some((j) => isActive(j.state) && j.state !== "waiting" && j.kind !== "edit");

/** Send's title (H372): why it is greyed out, else what it does. While the studio agent answers, a message waits for
 *  the answer (or Stop); while one is being sent, it is on its way. */
export function sendTitle(s: { running: boolean; sending: boolean; reading: boolean; empty: boolean }): string {
  if (s.running) return "The studio agent is answering your last message: wait for it, or Stop it, then send the next";
  if (s.sending) return "Your message is being sent to the studio agent";
  if (s.reading) return "Waits until your files are read";
  if (s.empty) return "Write a message first; Enter sends it";
  return "Send to the studio agent (Enter)";
}

// D3 round 3 (board Chat): the bar is one line at every width (chips, the field with attach, Send as an arrow, the task
// pill, Chat); it stands TALK_BOTTOM_PX above the canvas foot, leaving the line of the map's attribution under it, and is
// TALK_BAR_PX high while its field holds one line (a longer message grows it, as before; `--sn-talk-h` on the plan area
// is its height as measured, ui/talkRoom.ts). Open, the history grows up from it and leaves TALK_TOP_FREE_PX of the
// canvas free at the top, where Options and Select stand.
export const TALK_BAR_PX = 52;
export const TALK_BOTTOM_PX = 22;
export const TALK_TOP_FREE_PX = 100;
/** The button that opens and closes the history: one word, the chevron says which way. */
export const TALK_WORD = "Chat";

/** The open history's height on a canvas `h` px high: a third of it plus the bar (at least 300 px), never into the top
 *  `TALK_TOP_FREE_PX` (mirrors styles/talkbar.css `.sn-talk.open`). */
export function talkOpenPx(h: number): number {
  return Math.max(0, Math.min(h - TALK_BOTTOM_PX - TALK_TOP_FREE_PX, Math.max(300, h * 0.334 + 64)));
}

