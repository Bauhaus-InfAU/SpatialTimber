// An option as a plan row (the studio's Variants, form B, the project lead's pick, 2026-12-16): the rank, a small plan
// of the floor (about 128 px, drawn by the app) with a caption under it, and the measure bars beside it. A row that
// picks, in panels B: plain, split by hairlines, the picked row the raised card. Put the rows in a `.st-rows` list.
import type { ReactNode } from "react";
import { MeasureBlocks } from "./measures";
import { say, useLang } from "./lang";

export type PlanRowBar = { label: ReactNode; value: number | null; text?: ReactNode };

/** One option: `n` its rank, `plan` the small plan (about 128 px wide, the app's own drawing), `caption` under the plan
 *  (e.g. "24 apts · 1r 2r 3r"), `bars` the measures (MeasureBlocks, solid). `selected` is the picked row (the card),
 *  `inUse` the design's own (a tag in the caption). A click picks (`onPick`); `onHover(true/false)` for the preview on
 *  the canvas. */
export function PlanRow({ n, plan, caption, bars, selected, inUse, inUseLabel: inUseLabel0, onPick, onHover, title }: {
  n?: ReactNode; plan: ReactNode; caption?: ReactNode; bars: PlanRowBar[]; selected?: boolean; inUse?: boolean; inUseLabel?: string;
  onPick?: () => void; onHover?: (on: boolean) => void; title?: string;
}) {
  const inUseLabel = inUseLabel0 ?? say("in use", "verwendet", useLang());
  return (
    <button type="button" className="st-row st-prow" data-selected={selected ? "" : undefined} data-in-use={inUse ? "" : undefined} aria-pressed={!!selected} title={title}
      onClick={onPick} onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)} onFocus={() => onHover?.(true)} onBlur={() => onHover?.(false)}>
      <span className="st-prow-n">{n}</span>
      <span className="st-prow-thumb">
        <span className="st-prow-plan">{plan}</span>
        {caption || inUse ? <span className="st-prow-cap">{caption}{inUse ? <span className="st-prow-use">{inUseLabel}</span> : null}</span> : null}
      </span>
      <span className="st-prow-bars">{bars.map((b, i) => <MeasureBlocks key={i} value={b.value} label={b.label} text={b.text} />)}</span>
    </button>
  );
}
