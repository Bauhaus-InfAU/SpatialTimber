// Filling the chat box from elsewhere on the page (STEP2.md section 9, WP2's hook for WP1): a part such as the Numbers
// panel asks the chat to put a text into its box for the architect to send or change. A small window event, so the two parts
// need no wiring through App: `fillChat` returns true when the chat took the text, false when there is no chat or it
// waits for an answer.
export const FILL_EVENT = "sn-chat-fill";

export type FillDetail = { text: string };

/** Ask the chat to put `text` into its box; true when it did. */
export function fillChat(text: string, target: EventTarget = window): boolean {
  const ev = new CustomEvent<FillDetail>(FILL_EVENT, { detail: { text }, cancelable: true });
  return !target.dispatchEvent(ev);
}

/** The chat's side: `take(text)` returns true when it took the text. Returns the function that stops listening. */
export function onFillChat(take: (text: string) => boolean, target: EventTarget = window): () => void {
  const h = (e: Event) => {
    const d = (e as CustomEvent<FillDetail>).detail;
    if (d && typeof d.text === "string" && take(d.text)) e.preventDefault();
  };
  target.addEventListener(FILL_EVENT, h);
  return () => target.removeEventListener(FILL_EVENT, h);
}
