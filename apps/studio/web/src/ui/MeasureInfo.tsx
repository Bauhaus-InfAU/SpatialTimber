/** @jsxRuntime automatic */
// How a measure is worked out, behind one small info button (the project lead, 2026-12-16: an opened measure shows its
// chart only; no summary sentence, no list of rooms, no long description). The button is ui's IconButton with ui's
// info icon; a click opens one short section under the chart: the measure's definition, whole, and as one last quiet
// line its target, if it has one. Closed by default; it opens below the card, so nothing above it moves.
import type { ReactNode } from "react";
import { IconButton } from "@spatialtimber/ui";

export const INFO_LABEL = "How it is measured";

/** The info button of an opened measure. */
export function InfoButton({ open, onToggle }: { open: boolean; onToggle: () => void }): ReactNode {
  return <IconButton icon="info" label={INFO_LABEL} pressed={open} onClick={onToggle} />;
}

/** The button on a row of its own under a card whose head cannot hold a button (ui's card is one button as a whole). */
export function InfoRow({ open, onToggle }: { open: boolean; onToggle: () => void }): ReactNode {
  return (
    <div className="ms-info-row">
      <InfoButton open={open} onToggle={onToggle} />
    </div>
  );
}

/** The section the button opens: how the measure is worked out, then its target in one quiet line. */
export function InfoSection({ text, target, children }: { text: string | null; target?: string | null; children?: ReactNode }): ReactNode {
  return (
    <div className="ms-info" role="note" aria-label={INFO_LABEL}>
      {text && <p className="ms-info-text">{text}</p>}
      {target && <p className="ms-info-target">{target}</p>}
      {children}
    </div>
  );
}
