/** @jsxRuntime automatic */
// How a measure is worked out, behind one small info button (the project lead, 2026-12-16: an opened measure shows its
// chart only; no summary sentence, no list of rooms, no long description). The button is ui's IconButton with ui's
// info icon; a click opens one short section under the chart: the measure's definition, whole, and as one last quiet
// line its target, if it has one. Closed by default; it opens below the card, so nothing above it moves.
import type { ReactNode } from "react";
import { IconButton } from "@spatialtimber/ui";
import { textsIn, useTexts } from "@spatialtimber/ui/src/lang";
import { PERF } from "../texts/performance";

export const INFO_LABEL = textsIn(PERF, "en").howMeasured;      // the English, the source; the page reads the table

/** The info button of an opened measure. */
export function InfoButton({ open, onToggle }: { open: boolean; onToggle: () => void }): ReactNode {
  return <IconButton icon="info" label={useTexts(PERF).howMeasured} pressed={open} onClick={onToggle} />;
}

/** The section the button opens: how the measure is worked out, then its target in one quiet line. */
export function InfoSection({ text, target, children }: { text: string | null; target?: string | null; children?: ReactNode }): ReactNode {
  return (
    <div className="ms-info" role="note" aria-label={useTexts(PERF).howMeasured}>
      {text && <p className="ms-info-text">{text}</p>}
      {target && <p className="ms-info-target">{target}</p>}
      {children}
    </div>
  );
}
