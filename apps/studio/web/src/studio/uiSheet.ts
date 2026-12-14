// ui's sheets over the studio (How it works, About, the Start over question; ui bdd5590) close on Escape by their own
// window listener. The studio's own key handlers that run first (the Options panel, the chat, the layer overlay: capture
// phase, stopping the key) leave the keys alone while one is open, so Escape closes the sheet and not what lies under it.
export const UI_SHEETS = ".st-how-back, .st-about-back, .st-startover-ask";
export const uiSheetOpen = (): boolean => typeof document !== "undefined" && !!document.querySelector?.(UI_SHEETS);
