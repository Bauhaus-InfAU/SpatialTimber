// Sending a message while a comment is still open on the canvas (T018 H065; STEP2.md section 1 and AP24: sending the chat
// message ends the sketch and stores it, as Done does). A comment is open while its box holds strokes or text. The order
// is fixed: store the comment, attach it to this message as a chip, send the message with it. When storing fails nothing
// is sent and the reason is shown; when no comment is open nothing changes. No new control: the send button does it.
import type { CanvasContext } from "./contract";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { CHAT } from "../texts/chat";

/** What storing the open comment came to: nothing was open, it was stored under `id`, or it failed with a reason. */
export type StoreResult = { kind: "none" } | { kind: "stored"; id: string } | { kind: "failed"; error: string };

/** The canvas's way of storing its open comment (null: there is no canvas). Registered by the canvas, called by the chat. */
export type StoreOpen = () => Promise<StoreResult>;

/** A ref the canvas fills and the chat reads (the two sit side by side in App). */
export type StoreOpenRef = { current: StoreOpen | null };

/** The chat's call: store through the ref when the canvas registered one, else nothing is open. */
export const storeThrough = (ref: StoreOpenRef): StoreOpen => () => (ref.current ? ref.current() : Promise.resolve({ kind: "none" }));

/** The context of a message with the comment just stored added once (a stale chip list does not know it yet). */
export function withComment(ctx: CanvasContext, id: string | null): CanvasContext {
  if (!id || ctx.comments.includes(id)) return ctx;
  return { ...ctx, comments: [...ctx.comments, id] };
}

/** The words the box shows when storing failed. */
export const notStoredText = (error: string) => textsIn(CHAT).notStored(error);

/**
 * Send a message: first store the open comment, then attach it, then send with it. `send(id)` gets the stored comment's
 * id (null when none was open) and answers whether the message went. Nothing is attached or sent when storing fails.
 */
export async function sendWithOpenComment(o: {
  store: StoreOpen | null;
  attach: (id: string) => void;
  send: (id: string | null) => Promise<boolean>;
}): Promise<{ sent: boolean; error: string | null }> {
  let id: string | null = null;
  if (o.store) {
    let r: StoreResult;
    try {
      r = await o.store();
    } catch (e) {
      r = { kind: "failed", error: e instanceof Error ? e.message : String(e) };
    }
    if (r.kind === "failed") return { sent: false, error: r.error };
    if (r.kind === "stored") {
      id = r.id;
      o.attach(id);
    }
  }
  return { sent: await o.send(id), error: null };
}

/** The field of the chat bar as a send sees it (H372): its words leave it at once when Send is pressed (the server can
 *  take a while to start the turn, and words still standing in the field read as "not sent"); they come back only when
 *  the message did not go, and only into an empty field (never over words typed meanwhile). */
export type Field = { clear: () => void; restore: (words: string) => void };

export async function sendFromField(words: string, field: Field, send: () => Promise<boolean>): Promise<boolean> {
  field.clear();
  let sent = false;
  try {
    sent = await send();
    return sent;
  } finally {
    if (!sent) field.restore(words);
  }
}
