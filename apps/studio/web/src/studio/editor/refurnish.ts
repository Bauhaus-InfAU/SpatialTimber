// The furnisher's busy state inside the apartment editor (IN82 part 4, R41, H310). The program's furniture shown in an
// apartment is the Furnisher's answer for one plan; an edit that changes the plan's rooms, walls or doors makes it
// invalid until the check of the new plan brings the new furniture (`edit_state.furniture`, studio/editor/check.ts).
// From that moment until the answer: the old pieces are drawn as a faint dashed trace, a badge in the apartment says
// "Refurnishing F2-04 · 6 s" (one timer for every badge, ui/useSecond.ts), and the step band says "Furnishing 1
// apartment". The answer's pieces fade in; when the Furnisher placed nothing, the badge gives its reason. The architect's own
// pieces (the plan's `furniture` part) are their, not the Furnisher's: a step that moves only them invalidates nothing.
import type { CheckView, Furnisher } from "./check";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { EDITOR_OPS } from "../../texts/editorOps";

const tx = () => textsIn(EDITOR_OPS);

/** The furnishing of one apartment: `key` the plan the shown program furniture is for (`geomKey`), `asked` the plan
 *  of the newest check, `since` when the shown furniture became invalid (performance.now() ms; null: valid, or no
 *  newer answer is coming), `why` why the newest answer has no furniture (null: it has some), `at` counts the answers
 *  that brought new furniture (the fade-in plays once for each). */
export type Furnish = { key: string | null; asked: string | null; since: number | null; why: string | null; at: number };

export const FURNISH_NONE: Furnish = { key: null, asked: null, since: null, why: null, at: 0 };

/** The plan without the architect's own furniture: what the Furnisher's answer depends on. Same rooms, walls and doors give the
 *  same key whatever the architect's pieces do. */
export function geomKey(plan: unknown): string {
  if (!plan || typeof plan !== "object") return "";
  const rest: Record<string, unknown> = { ...(plan as Record<string, unknown>) };
  delete rest.furniture;
  return JSON.stringify(rest);
}

/** The furnishing as the editor opens: the furniture drawn is the saved design's, for the plan `source`; a resumed draft
 *  with other rooms (`now`) shows it as invalid from the start. */
export function furnishOpened(source: string, now: string, t: number): Furnish {
  return { key: source, asked: now, since: source === now ? null : t, why: null, at: 0 };
}

/** A check asked for the plan `key` at `t`: invalid from now (the first time) when its plan is not the furniture's;
 *  back to valid when an undo returned to the furniture's plan. */
export function furnishAsked(f: Furnish, key: string, t: number): Furnish {
  const stale = f.key !== key;
  return { ...f, asked: key, since: stale ? f.since ?? t : null };
}

/** Is the shown program furniture for another plan than the one drawn (the trace)? */
export const isStale = (f: Furnish): boolean => f.key !== null && f.asked !== null && f.key !== f.asked;

/** The reason the Furnisher placed nothing: its own words, else the rooms it found no place in, else a plain line. */
export function nothingWhy(why: string | null | undefined, fu: Furnisher | null | undefined, roomName: (ch: string) => string = (c) => c): string {
  if (why && why.trim()) return why.trim();
  const rooms = Object.entries(fu?.rooms ?? {})
    .filter(([, r]) => (r.missing_steps?.length ?? 0) > 0)
    .map(([ch, r]) => tx().noPlaceFor(roomName(ch), r.missing_steps ?? []));
  if (rooms.length) return rooms.slice(0, 2).join("; ");
  return tx().furnisherNothing;
}

/** The newest check of the plan `f.asked` answered `v`: done with furniture, the new pieces (valid again; `fresh` when
 *  they replace an invalid set, so they fade in); done or failed without furniture, no new pieces are coming: the
 *  trace stays and the badge says why. Views still checking change nothing. */
export function furnishAnswered(f: Furnish, v: CheckView, roomName?: (ch: string) => string): { f: Furnish; fresh: boolean } {
  if (v.state === "done" && v.furniture) {
    const pieces = v.furniture.pieces ?? [];
    const why = pieces.length ? null : nothingWhy(v.furniture.why, v.check?.furnisher, roomName);
    return { f: { key: f.asked, asked: f.asked, since: null, why, at: f.at + (f.since !== null ? 1 : 0) }, fresh: f.since !== null && pieces.length > 0 };
  }
  if (v.state === "done") {
    const why = v.problems.length ? tx().notAPlanLower(v.problems[0]) : tx().checkNoFurniture;
    return { f: { ...f, since: null, why }, fresh: false };
  }
  if (v.state === "failed") return { f: { ...f, since: null, why: tx().checkFailedLower(v.error) }, fresh: false };
  return { f, fresh: false };
}

/** Seconds since `since` (ms), whole: 0, 1, 2 ... */
export const secondsSince = (since: number, now: number): number => Math.max(0, Math.floor((now - since) / 1000));

/** The badge in the apartment: "Refurnishing F2-04 · 6 s" while busy; the reason when the newest answer has no
 *  furniture; null while the furniture shown is valid. */
export function badgeOf(f: Furnish, apt: string, now: number): { busy: boolean; text: string } | null {
  if (f.since !== null) return { busy: true, text: tx().refurnishing(apt, secondsSince(f.since, now)) };
  if (f.why) return { busy: false, text: tx().notFurnished(f.why) };
  return null;
}

/** The step band's line while apartments are refurnished: "Furnishing 1 apartment", "Furnishing 2 apartments". */
export const furnishingWords = (n: number): string | null => (n > 0 ? tx().furnishing(n) : null);
