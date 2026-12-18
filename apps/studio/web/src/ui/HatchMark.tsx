/** @jsxRuntime automatic */
import { useTexts } from "@spatialtimber/ui/src/lang";
import { CANVAS } from "../texts/canvas";
// The small square of a measure's hatch (IN79 3B, H294): the first measure's hatch at 45 degrees ("a"), the second's
// the other way ("b"), as the canvas draws them (ui/PerfLayer.tsx); in the legend chip and on the measure's row.
export function HatchMark({ way }: { way: "a" | "b" }) {
  const t = useTexts(CANVAS);
  const d = way === "a" ? "M 1 9 L 9 1 M 1 5 L 5 1 M 5 9 L 9 5" : "M 1 1 L 9 9 M 1 5 L 5 9 M 5 1 L 9 5";
  return (
    <svg className={`pf-hatch pf-hatch-${way}`} viewBox="0 0 10 10" width="11" height="11" aria-label={way === "a" ? t.hatchFirst : t.hatchSecond} role="img">
      <rect x="0.5" y="0.5" width="9" height="9" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1" />
      <path d={d} stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}
