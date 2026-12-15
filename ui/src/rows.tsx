// One behaviour for every panel (the project lead's decision, 2026-12-15, the boxed version): three levels, panel,
// section, row. Every row sits in the same rounded box (card fill, hairline). Two kinds of row: a value row holds one
// control and never folds; a fold row has a chevron, a summary at the right and opens in place. The chevron says open;
// clay says "on the canvas now" (shown or edited): a clay stripe at the left edge and the title in clay, the one selected
// mark of every tool. A row that is on the canvas lets go on a second click (a toggle); a choice (a preset, a ranked
// option) keeps one always on.
import { useState } from "react";
import type { ReactNode } from "react";

/** The fold chevron: points right when closed, down when open (turned by the parent's aria-expanded). */
export function Chevron() {
  return (
    <span className="st-row-chev" aria-hidden="true">
      <svg width="10" height="10" viewBox="0 0 12 12"><path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </span>
  );
}

/** A fold row: the chevron, `title`, `summary` at the right; a click on the head opens and closes it in place.
 *  `open`/`onOpen` keep it controlled (leave out for its own state, `defaultOpen`). `selected`: what it holds is on the
 *  canvas now (the clay stripe and the title in clay). `summaryOpen`: the summary while open (default none). */
export function FoldRow({ title, summary, summaryOpen, open, defaultOpen = false, onOpen, selected = false, disabled = false, control, children }: {
  title: ReactNode; summary?: ReactNode; summaryOpen?: ReactNode; open?: boolean; defaultOpen?: boolean; onOpen?: (open: boolean) => void;
  selected?: boolean; disabled?: boolean;
  /** A control at the right end of the head, outside the fold button (a switch for a criterion or a strategy): a click
   *  on it does not fold the row. */
  control?: ReactNode; children?: ReactNode;
}) {
  const [own, setOwn] = useState(defaultOpen);
  const isOpen = open ?? own;
  const toggle = () => { if (open === undefined) setOwn(!isOpen); onOpen?.(!isOpen); };
  const head = (
    <button type="button" className="st-row-head" aria-expanded={isOpen} disabled={disabled} onClick={toggle}>
      <Chevron />
      <span className="st-row-title">{title}</span>
      <span className="st-row-sum">{isOpen ? summaryOpen : summary}</span>
    </button>
  );
  return (
    <div className="st-row" data-fold="" data-open={isOpen ? "" : undefined} data-selected={selected ? "" : undefined}>
      {control ? <div className="st-row-top">{head}<span className="st-row-ctl">{control}</span></div> : head}
      {isOpen && children ? <div className="st-row-body">{children}</div> : null}
    </div>
  );
}

/** A value row: one control at the right of its `label`, in the same box, never folding; the label lines up with the
 *  fold rows' titles. */
export function ValueRow({ label, children, title }: { label: ReactNode; children: ReactNode; title?: string }) {
  return (
    <div className="st-row st-row--value" title={title}>
      <span className="st-row-title">{label}</span>
      <span className="st-row-ctl">{children}</span>
    </div>
  );
}
