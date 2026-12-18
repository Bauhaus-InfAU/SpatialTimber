// Sketches (AP13). The architect's answer (AP24, STEP2.md "The architect's answers"): a sketch is a kind of comment, drawn with the
// Comment tool of the design canvas (ui/DesignCanvas.tsx, studio/sketch.ts), not a tool of its own. So the Sketch layer of
// the canvas's layer slot stays disabled and shows no tool; this file also holds the small sketch mark of the pins, the
// chips and the pop-ups.
import type { CanvasLayer } from "../studio/layers";
import { textsIn, useTexts } from "@spatialtimber/ui/src/lang";
import { CANVAS } from "../texts/canvas";

export const sketchLayer: CanvasLayer = {
  tool: "sketch",
  key: "s",
  get label() { return textsIn(CANVAS).sketchTool; },      // in the language shown when it is read
  get title() { return textsIn(CANVAS).sketchToolTitle; },
  enabled: false,
};

/** The mark of a comment that carries a sketch. */
export function SketchMark({ size = 12 }: { size?: number }) {
  const t = useTexts(CANVAS);
  return (
    <svg className="sn-sketch-mark" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-label={t.sketchMark}>
      <path d="M2 11c2-4 4-4 5-1s3 3 5-1 2-5 2-5" />
    </svg>
  );
}
