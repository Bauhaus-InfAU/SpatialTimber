// The canvas as the chat's context (AP13, DESIGN.md section 2 "Canvas context"): what is selected, the open sheet and
// the comments, shown as chips in the composer and sent with a message. Attached by default: the selection, the open
// sheet and every open comment not yet sent; a chip's cross removes it (a selection chip deselects on the canvas too,
// so what is selected is what is sent); a click on any pin attaches that comment, an archived one too. A comment may be
// a sketch (AP24): its chip carries a small sketch mark. Uploads and research are attached in the chat itself
// (studio/documents.ts) and join the context there. A part of the studio may add chips of its own (EXTEND.md 3.4, E0;
// studio/registries.ts `partChips`, kind `part`): each carries the sentence the studio agent reads (`context.parts`); its
// cross leaves it out of this message, as a sheet's or a comment's.
// The chat and task bar (IN82 part 5, H310) shows first what the agent will act on: the step shown and the subdivision
// in use, then the selection. A click on the step or the subdivision chip leaves it out of this message: the agent then
// gets no step, and no subdivision (`left_out: ["subdivision"]`, the server then names none; without it the server takes
// the current one). Every chip comes back after the message is sent.
import type { CanvasContext, Comment, RoomRef, SelectionItem } from "./contract";
import { commentLabel, commentTitle } from "./sketch";
import { settingsNow } from "./settings";
import { getLang, textsIn } from "@spatialtimber/ui/lang";
import { CHAT } from "../texts/chat";
import { roomWord } from "../texts/canvas";

const sameItem = (a: SelectionItem, b: SelectionItem) => a.apartment === b.apartment && (a.room?.key ?? null) === (b.room?.key ?? null);

/**
 * A click on the canvas in the Select tool. `hit` is the apartment under the pointer with the room under it (when a
 * design is drawn there). Without Shift: a click selects the apartment; a click inside the apartment that is selected
 * alone selects the room under the pointer; a click on that room again goes back to the apartment. With Shift the
 * same, but the other selected items stay. A click outside every apartment clears the selection (Shift keeps it).
 */
export function pick(sel: SelectionItem[], hit: { apartment: string; room: RoomRef | null; design: string | null } | null, shift: boolean): SelectionItem[] {
  if (!hit) return shift ? sel : [];
  const apt: SelectionItem = { apartment: hit.apartment, room: null, design: hit.design };
  const room: SelectionItem | null = hit.room ? { apartment: hit.apartment, room: hit.room, design: hit.design } : null;
  const mine = sel.filter((x) => x.apartment === hit.apartment);
  const aptOn = mine.some((x) => !x.room);
  const roomOn = !!room && mine.some((x) => sameItem(x, room));
  if (!shift) {
    if (room && mine.length === 1 && sel.length === 1 && (aptOn || !roomOn)) return [room];
    return [apt];
  }
  if (aptOn) return room ? sel.map((x) => (x.apartment === hit.apartment && !x.room ? room : x)) : sel.filter((x) => !(x.apartment === hit.apartment && !x.room));
  if (room && roomOn) return sel.filter((x) => !sameItem(x, room));
  if (room && mine.length) return [...sel, room];
  return [...sel, apt];
}

export type Chip =
  | { key: string; kind: "step"; label: string; title: string; step: string }
  | { key: string; kind: "subdivision"; label: string; title: string; subdivision: string }
  | { key: string; kind: "selection"; label: string; title: string; item: SelectionItem }
  | { key: string; kind: "sheet"; label: string; title: string; job: string }
  | { key: string; kind: "comment"; label: string; title: string; comment: string; sketch?: boolean }
  | { key: string; kind: "part"; label: string; title: string; part: string; partKey: string; words: string };

export const itemKey = (x: SelectionItem) => `sel:${x.apartment}:${x.room?.key ?? ""}`;
/** A selected item as its chip names it: English as before (the room's name as the plan holds it), German the room
 *  as the room bar over the plan names it (`roomWord`). What is sent to the chat is the item, not this label. */
export const itemLabel = (x: SelectionItem) => (x.room ? `${x.apartment} · ${getLang() === "de" ? roomWord(x.room.name, "de") : x.room.name}` : x.apartment);

/** Is a comment open and not yet sent in any turn (attached by default)? */
export const freshComment = (c: Comment) => c.status === "open" && !c.archived && !(c.sent_in?.length);

export type ChipInput = {
  selection: SelectionItem[];
  sheet: string | null;
  comments: Comment[];
  /** chip keys the architect removed for this message (sheet and comment chips) */
  excluded: ReadonlySet<string>;
  /** comment ids the architect attached by clicking their pin */
  attached: ReadonlySet<string>;
  /** the chips of the studio's parts (studio/registries.ts `partChips`, the removed ones already left out) */
  parts?: readonly Extract<Chip, { kind: "part" }>[];
  /** the step shown (its name as the step band says it), a chip of its own unless removed (key `step`) */
  step?: string | null;
  /** the subdivision in use, a chip of its own unless removed (key `subdivision`) */
  subdivision?: string | null;
};

export const STEP_KEY = "step";
export const SUBDIVISION_KEY = "subdivision";

export function chips(c: ChipInput, names = settingsNow().names): Chip[] {
  const out: Chip[] = [];
  const t = textsIn(CHAT);
  if (c.step && !c.excluded.has(STEP_KEY)) out.push({ key: STEP_KEY, kind: "step", label: t.chipStep(c.step), title: t.chipStepTitle(c.step), step: c.step });
  if (c.subdivision && !c.excluded.has(SUBDIVISION_KEY)) out.push({ key: SUBDIVISION_KEY, kind: "subdivision", label: c.subdivision, title: t.chipSubdivisionTitle(c.subdivision), subdivision: c.subdivision });
  out.push(...c.selection.map((x) => ({
    key: itemKey(x),
    kind: "selection" as const,
    label: itemLabel(x),
    title: x.design ? t.chipSelectionTitle(itemLabel(x), x.design) : itemLabel(x),
    item: x,
  })));
  if (c.sheet && !c.excluded.has(`sheet:${c.sheet}`)) out.push({ key: `sheet:${c.sheet}`, kind: "sheet", label: t.chipSheet(names.sheet, c.sheet), title: t.chipSheetTitle(names.sheet, c.sheet), job: c.sheet });
  for (const cm of c.comments) {
    const key = `comment:${cm.id}`;
    if (c.excluded.has(key)) continue;
    if (!freshComment(cm) && !c.attached.has(cm.id)) continue;
    out.push({ key, kind: "comment", label: commentLabel(cm), title: commentTitle(cm), comment: cm.id, sketch: !!cm.sketch });
  }
  for (const pc of c.parts ?? []) if (!c.excluded.has(pc.key)) out.push(pc);
  return out;
}

/** The context sent with chat_send: exactly what the chips show. `subdivision` the one in use; `excluded` the chips
 *  The architect removed: without the subdivision chip the context names none and says so (`left_out`). */
export function buildContext(subdivision: string | null, list: Chip[], excluded?: ReadonlySet<string>): CanvasContext {
  const selection: SelectionItem[] = [];
  const comments: string[] = [];
  const parts: { part: string; key: string; words: string }[] = [];
  let sheet: string | null = null;
  let step: string | null = null;
  for (const ch of list) {
    if (ch.kind === "step") step = ch.step;
    else if (ch.kind === "subdivision") continue;
    else if (ch.kind === "selection") selection.push({ apartment: ch.item.apartment, room: ch.item.room ? { key: ch.item.room.key, name: ch.item.room.name } : null, design: ch.item.design ?? null });
    else if (ch.kind === "sheet") sheet = ch.job;
    else if (ch.kind === "part") parts.push({ part: ch.part, key: ch.partKey, words: ch.words });
    else comments.push(ch.comment);
  }
  const without = !!subdivision && !!excluded?.has(SUBDIVISION_KEY);
  const out: CanvasContext = { subdivision: without ? null : subdivision, selection, comments, sheet };
  if (parts.length) out.parts = parts;
  if (step) out.step = step;
  if (without) out.left_out = ["subdivision"];
  return out;
}

/** What a chip's cross does: a selection chip deselects; a sheet or comment chip is left out of this message. */
export function removeChip(ch: Chip, state: { selection: SelectionItem[]; excluded: ReadonlySet<string>; attached: ReadonlySet<string> }) {
  if (ch.kind === "selection") return { ...state, selection: state.selection.filter((x) => itemKey(x) !== ch.key) };
  const excluded = new Set(state.excluded);
  excluded.add(ch.key);
  const attached = new Set(state.attached);
  if (ch.kind === "comment") attached.delete(ch.comment);
  return { ...state, excluded, attached };
}
