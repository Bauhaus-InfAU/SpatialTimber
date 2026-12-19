// The cards of the windows the jobs' agents suggested (WINDOWS.md sections 3 and 7, step W4; H158; the server's
// `window_cards.py`, route `window_cards`): a job with the option `place` that ended done gives one card of the part
// `windows` per floor, with one Apply per plan letter and Not now, shown in the chat as a message of its job, at the
// job's end (as the tool cards and the walls cards are). Only the architect's click places the windows (route `card_act`).
import type { PartCard } from "./contract";

export type WindowJobCard = PartCard & { job: string; floor: number; at: string | null };
export type WindowCardItem = { kind: "windows-card"; card: WindowJobCard };

/** The route's answer as cards; anything malformed is left out. */
export function normWindowCards(r: unknown): WindowJobCard[] {
  const cards = (r as { cards?: unknown } | null)?.cards;
  if (!Array.isArray(cards)) return [];
  return cards.filter(
    (c): c is WindowJobCard =>
      !!c && typeof c === "object" && typeof (c as WindowJobCard).id === "string" && typeof (c as WindowJobCard).job === "string" &&
      Array.isArray((c as WindowJobCard).actions),
  );
}

/** The windows cards placed among the chat's messages by time (a card at its job's end), newest last; `timeOf` gives the
 *  time of every other item. */
export function placeWindowCards<T>(items: T[], cards: WindowJobCard[], timeOf: (x: T) => number): (T | WindowCardItem)[] {
  const out: (T | WindowCardItem)[] = [...items];
  const when = (c: WindowJobCard) => {
    const t = Date.parse(c.at ?? "");
    return Number.isFinite(t) ? t : Infinity;
  };
  for (const c of [...cards].sort((a, b) => when(a) - when(b) || a.floor - b.floor)) {
    const at = when(c);
    let i = out.length;
    if (Number.isFinite(at)) {
      i = out.findIndex((x) => {
        const t = (x as WindowCardItem).kind === "windows-card" ? when((x as WindowCardItem).card) : timeOf(x as T);
        return Number.isFinite(t) && t > at;
      });
      if (i < 0) i = out.length;
    }
    out.splice(i, 0, { kind: "windows-card", card: c });
  }
  return out;
}

/** The card that placed a window (`by: {card: "O7"}`, the architect's Apply on it), else null (`by: "architect"`). */
export function cardOfWindow(by: unknown): string | null {
  const c = by && typeof by === "object" ? (by as { card?: unknown }).card : null;
  return typeof c === "string" ? c : null;
}
