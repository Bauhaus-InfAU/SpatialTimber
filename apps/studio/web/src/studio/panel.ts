// The closed headers of the chat line and of the Tasks (T018, H101; IN76, H272): what the chat line says while it is
// closed (the last line of the last reply, "agent working"), the key of what arrived since (its dot), and the Tasks'
// counts for their header. The right panel's layout (three sections sharing the height by dividers, its width by its
// edge) went with the panel: the page has one list on the right and the chat as one line under the plan (IN76).
import type { JobState } from "./contract";
import { visibleTurns } from "./chat";
import { isActive, isAsking, isEnded } from "./jobs";
import { textsIn } from "@spatialtimber/ui/lang";
import { CHAT } from "../texts/chat";

// ── the closed headers ───────────────────────────────────────────────────────────────────────────────────────────────

/** The Tasks' counts for their header (open or closed): waiting for the architect's answer, working, waiting in the queue, ended. */
export function taskCounts(list: readonly { state: JobState }[]): { asking: number; working: number; waiting: number; ended: number } {
  const active = list.filter((x) => isActive(x.state));
  const working = active.filter((x) => x.state !== "waiting").length;
  return { asking: list.filter((x) => isAsking(x.state)).length, working, waiting: active.length - working, ended: list.filter((x) => isEnded(x.state)).length };
}

/** The ended tasks by how they ended, for the folded strip beside the chat: a failed one is never counted as done. */
export function endedCounts(list: readonly { state: JobState }[]): { done: number; failed: number; stopped: number } {
  const n = (s: JobState) => list.filter((x) => x.state === s).length;
  return { done: n("done"), failed: n("failed"), stopped: n("stopped") };
}

// ── the chat's header while it is closed ─────────────────────────────────────────────────────────────────────────────

type TurnLike = { state?: string | null; reply?: string | null; error?: string | null };

/** The last line of a text in plain words: the last line that is not empty, without the marks of Markdown. */
export function lastLineOf(text: string): string {
  const lines = text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const line = lines[lines.length - 1] ?? "";
  return line
    .replace(/^(#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)/, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|`)/g, "")
    .replace(/^\*(.+)\*$/, "$1")
    .trim()
    .slice(0, 240);
}

/** The chat's status in its closed header: "agent working" while the agent answers, else the last line of its last reply
 *  (or of its error), "" with nothing said yet or right after a clear (AP70: only the turns after the last clear count). */
export function chatStatus(turns: readonly TurnLike[], running: boolean): string {
  if (running) return textsIn(CHAT).agentWorking;
  const shown = visibleTurns(turns);
  for (let i = shown.length - 1; i >= 0; i--) {
    const t = shown[i];
    const line = lastLineOf(t.reply ?? "") || lastLineOf(t.error ?? "");
    if (line) return line;
  }
  return "";
}

/** The chat's dot waits this long after the chat's state first arrived before it counts anything as new: the cards of
 *  tools, walls and studio changes are read by their own requests and come a moment later than the turns. */
export const SETTLE_MS = 5000;

/** What has arrived in the chat, as a key that changes when a reply or a card arrives: the turns that ended (a reply or
 *  an error) and the cards, questions and notes placed between them (the version line is no news). While the chat is
 *  closed, a key other than the one last seen puts a dot on its header (chosen over opening the chat by itself). */
export function newsKey(items: readonly { kind: string; turn?: TurnLike }[]): string {
  let ended = 0;
  let cards = 0;
  for (const it of items) {
    if (it.kind === "turn") {
      if (it.turn?.state && it.turn.state !== "running") ended++;
    } else if (it.kind !== "version") cards++;
  }
  return `${ended}|${cards}`;
}
