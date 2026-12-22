// The few words and numbers the Apartment Mix's drawing canvas writes itself (building/herCanvas.ts: used, never
// edited), in German: an apartment's type ("3r": "3 Zi."), a core's area with a decimal comma, the tooltip of an apartment marked *, the name of the drawing
// for a screen reader. They are changed in the drawing after the canvas has drawn, and again when it redraws them; the
// page mounts the canvas anew when the language changes, so the English drawing is always its own. No React here:
// ui/useCanvasWords.ts calls it.
import { typeSaid } from "../texts/performance";
import { CANVAS } from "../texts/canvas";
import { textsIn } from "@spatialtimber/ui/lang";

const PLANNED = /^Planned as (.+); the placed area fits a (.+)$/;      // not-text: the engine's words, read, never shown
const TYPE = /^\d+r$/;
const NUMBER = /^(\d+)\.(\d+)$/;

/** One piece of the canvas's text in German, or null when it stays as it is. */
export function canvasWordDe(s: string): string | null {
  const m = PLANNED.exec(s);
  if (m) return textsIn(CANVAS, "de").plannedAs(typeSaid(m[1], "de"), typeSaid(m[2], "de"));
  if (TYPE.test(s)) return typeSaid(s, "de");
  return NUMBER.test(s) ? s.replace(NUMBER, "$1,$2") : null;
}
