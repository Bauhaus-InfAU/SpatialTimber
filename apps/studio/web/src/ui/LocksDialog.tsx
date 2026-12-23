/** @jsxRuntime automatic */
// The question before a change of the building removes the locks (2026-12-23): a change of the storeys, the apartment mix
// or anything else but the supports starts a new version of the building, on which no apartment is locked. Asked only
// while the design in use has locks; "Keep the locks" leaves everything as it is. `useLocksAsk` holds the question,
// `mayChange` is what the drawing (ui/useBuilding.ts) and the undo of a building change (ui/useStudioUndo.ts) ask.
import { useCallback, useEffect, useRef, useState } from "react";
import { useTexts } from "@spatialtimber/ui";
import type { AptMark } from "../studio/aptMarks";
import { locksLost } from "../studio/aptMarks";
import { FRAME } from "../texts/frame";
import type { MayChange } from "./useBuilding";

export type LocksNow = {
  /** the project shown: another one lets go of the question */
  key: string;
  /** a design is in use on a building whose change starts a new version (`Shown.edit` "new") */
  leaves: boolean;
  marks: () => Record<string, AptMark>;
};

export function useLocksAsk(now: () => LocksNow): { mayChange: MayChange; n: number | null; answer: (yes: boolean) => void; key: string } {
  const [n, setN] = useState<number | null>(null);
  const waits = useRef<((yes: boolean) => void) | null>(null);
  const nowRef = useRef(now);
  nowRef.current = now;
  const answer = useCallback((yes: boolean) => {
    const f = waits.current;
    waits.current = null;
    setN(null);
    f?.(yes);
  }, []);
  const mayChange = useCallback<MayChange>((before, after) => {
    const s = nowRef.current();
    const count = s.leaves ? locksLost(before, after, s.marks()) : 0;
    if (!count) return null;
    waits.current?.(false);
    setN(count);
    return new Promise<boolean>((r) => { waits.current = r; });
  }, []);
  const key = now().key;
  useEffect(() => () => answer(false), [key, answer]);
  return { mayChange, n, answer, key };
}

export function LocksDialog({ n, onAnswer }: { n: number; onAnswer: (yes: boolean) => void }) {
  const t = useTexts(FRAME);
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    keep.current?.focus();
    // the page's own keys (L, Delete, Ctrl+Z, Escape) do nothing while the question stands
    const key = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Escape") onAnswer(false);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onAnswer]);
  return (
    <div className="sd-modal" role="alertdialog" aria-modal="true" aria-label={t.locksAsk}>
      <div className="sd-dialog st-card sn-locksask">
        <b>{t.locksAsk}</b>
        <span className="sd-railsub">{t.locksAskWhy(n)}</span>
        <div className="sd-dialog-actions">
          <button ref={keep} type="button" className="st-btn st-btn--secondary" onClick={() => onAnswer(false)}>{t.locksKeep}</button>
          <button type="button" className="st-btn st-btn--primary" onClick={() => onAnswer(true)}>{t.locksGo}</button>
        </div>
      </div>
    </div>
  );
}
