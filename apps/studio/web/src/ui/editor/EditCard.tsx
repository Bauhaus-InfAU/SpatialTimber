/** @jsxRuntime automatic */
// The edit card (EDITOR.md 3.7): one line at the lower centre of the canvas while the architect is inside an apartment,
// `F2-03 · from J7-A · 4 steps · Valid, target met · 71.9 m² · 3r · furniture 92 · hall 11 %`, Undo and Redo as two
// small arrows beside the step count, `Save as variant` and `discard` once there is something to save; a second line
// only for notes (a door dropped, the old draft, a flag on their furniture) and the project's checks. A click on its head
// folds it to one line. Under a verdict short of the target the problems to fix (H091), one line each, most specific
// first: the room as the canvas names it, what is wrong and the numbers ("Bedroom 2: 1.88 m wide, at least 2.5 m"),
// the line it fails in small type; a click on one selects and outlines its room on the canvas. While a room with
// problems is selected (from the list or on the canvas) only its problems are listed, with a link back to all of them,
// so the card stays small and the room in view. A click on the verdict hides or shows them. Its words come from studio/editor/check.ts.
// Under the project's checks, the lines of the studio's parts about the draft (EXTEND.md 3.4, E0; ui/PlanFlags.tsx).
// Since N2 (walls as data): a plan the studio cannot save yet (one with a free-standing wall or an open piece of wall,
// until P3; `editor/plan.ts` saveProblems) keeps `Save as variant` greyed with the reason on it and in the notes line.
import { useLayoutEffect, useRef, useState } from "react";
import type { HTMLAttributes } from "react";
import { createPortal } from "react-dom";
import { textsIn } from "@spatialtimber/ui/lang";
import { cardHead, cardTone, problemLines } from "../../studio/editor/check";
import type { CheckView } from "../../studio/editor/check";
import { PlanFlags } from "../PlanFlags";
import { ProjectChecks } from "../ProjectChecks";
import { ChipSvg } from "./Chips";
import { EDITOR } from "../../texts/editor";

export type CardProps = {
  apartment: string;
  variant: string | null;
  steps: number;
  view: CheckView | null;
  notes: string[];
  canUndo: boolean;
  canRedo: boolean;
  /** there is something to save (steps, or a resumed draft that differs from its design) */
  dirty: boolean;
  /** why the studio cannot save the plan as it is (N2: lists before P3), or null */
  blocked?: string | null;
  saving: boolean;
  error: string | null;
  folded: boolean;
  /** the problems under the verdict are shown (the default; a click on the verdict hides them) */
  showFailed: boolean;
  /** a room's label on the canvas by its letter ("Child 1"), null for a letter the plan no longer has */
  roomName: (ch: string) => string | null;
  /** the grid in metres (the widths in the problems) */
  grid: number;
  /** a click on a problem of a room: select that room */
  onRoom: (ch: string) => void;
  /** the room selected on the canvas (its letter), or null */
  selected: string | null;
  /** back to every problem: the room's selection cleared */
  onAll: () => void;
  onFold: () => void;
  onFailed: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
  onDiscard: () => void;
};

export function EditCard(p: CardProps) {
  const t = textsIn(EDITOR);   // no hook: the card is also called as a plain function (its tests); the page draws again on a switch
  const head = cardHead({ apartment: p.apartment, variant: p.variant, steps: p.steps, view: p.view });
  const tone = cardTone(p.view);
  const problems = tone === "bad" || tone === "mid" || (tone === "wait" && !!p.view?.check) ? problemLines(p.view?.check ?? null, p.roomName, p.grid) : [];
  const stale = p.view?.state !== "done";
  const mine = p.selected ? problems.filter((x) => x.room === p.selected) : [];
  const listed = mine.length ? mine : problems;
  const project = p.view?.project ?? null;
  const flags = p.view?.flags ?? [];
  const blocked = p.dirty && p.blocked ? p.blocked : null;
  const second = p.notes.length > 0 || !!p.error || !!blocked || flags.length > 0 || (!!project && (project.checks.length > 0 || project.checking || !!project.error));
  return (
    <FootCard className={`ex-card sn-hit-ignore${p.folded ? " folded" : ""}`} role="region" aria-label={t.editing(p.apartment)} onPointerDown={(e) => e.stopPropagation()}>
      <div className="ex-card-line">
        <button type="button" className="ex-card-head" onClick={p.onFold} title={p.folded ? t.showNotes : t.foldLine}>
          <b>{head[0]}</b>
          <span>{head[1]}</span>
        </button>
        <span className="ex-steps num">
          <button type="button" className="ex-arrow" disabled={!p.canUndo} onClick={p.onUndo} title={t.undoKey} aria-label={t.undo}>
            <ChipSvg name="undo" />
          </button>
          {head[2]}
          <button type="button" className="ex-arrow" disabled={!p.canRedo} onClick={p.onRedo} title={t.redoKey} aria-label={t.redo}>
            <ChipSvg name="redo" />
          </button>
        </span>
        <button type="button" className={`ex-verdict t-${tone}`} disabled={!problems.length} onClick={p.onFailed} title={problems.length ? (p.showFailed ? t.hideProblems : t.showProblems) : undefined}>
          {head[3]}
        </button>
        {head.length > 4 && <span className="ex-nums num">{head.slice(4).join(" · ")}</span>}
        {p.dirty && (
          <span className="ex-card-act">
            <button type="button" className="sn-linkbtn" onClick={p.onDiscard} title={t.discardEdit}>{t.discard}</button>
            <button type="button" className="st-btn st-btn--sm st-btn--primary" disabled={p.saving || !!blocked} onClick={p.onSave} title={blocked ?? t.saveVariantTitle}>
              {p.saving ? t.saving : t.saveVariant}
            </button>
          </span>
        )}
      </div>
      {p.showFailed && !p.folded && problems.length > 0 && (
        <ul className={`ex-failed${stale ? " stale" : ""}`} aria-label={t.problemsToFix}>
          {listed.map((x, i) => (
            <li key={i}>
              {x.room ? (
                <button type="button" className="ex-problem" onClick={() => p.onRoom(x.room!)} title={t.selectRoom}>{x.text}</button>
              ) : (
                <span className="ex-problem">{x.text}</span>
              )}
              {x.title && <small>{x.title}</small>}
            </li>
          ))}
          {mine.length > 0 && mine.length < problems.length && (
            <li className="ex-all">
              <button type="button" className="sn-linkbtn" onClick={p.onAll} title={t.allProblemsTitle}>
                {t.allProblems(problems.length)}
              </button>
            </li>
          )}
        </ul>
      )}
      {second && !p.folded && (
        <div className="ex-card-notes">
          {p.notes.map((n, i) => (
            <span key={i}>{n}</span>
          ))}
          {p.error && <span className="ex-err">{p.error}</span>}
          {blocked && <span className="ex-err">{blocked}</span>}
          {project && <ProjectChecks checks={project.checks} checking={project.checking} error={project.error} where="bar" />}
          <PlanFlags flags={flags} where="bar" />
        </div>
      )}
    </FootCard>
  );
}

/** A card at the foot of the canvas (the edit card, the walls card, their waiting lines): a div drawn into the canvas
 *  itself (`.sd-viewer`), not into the layer it is rendered in. That layer is cut to the band of the floor shown
 *  (ui/DesignCanvas.tsx `layerClipStyle`, so the pins and chips of other floors do not show), and the cut took the card
 *  at the foot away with it: with one floor shown the walls card could not be seen. Outside a canvas (a test that
 *  renders the card alone) it is drawn in place. */
export function FootCard(props: HTMLAttributes<HTMLDivElement>) {
  const mark = useRef<HTMLSpanElement>(null);
  const [host, setHost] = useState<Element | null>(null);
  useLayoutEffect(() => {
    setHost(mark.current?.closest(".sd-viewer") ?? null);
  }, []);
  const card = <div {...props} />;
  return (
    <>
      <span ref={mark} hidden />
      {host ? createPortal(card, host) : card}
    </>
  );
}
