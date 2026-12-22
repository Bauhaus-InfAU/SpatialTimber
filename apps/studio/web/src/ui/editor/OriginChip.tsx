/** @jsxRuntime automatic */
// Where the selected apartment's layout comes from, in its chip (D3 round 3, board Generated GL-P-1 to GL-P-3 and GL-A;
// studio/layoutSource.ts): the clay count of the brief's criteria it does not meet (hover or click lists them), the
// source in the board's word, "Variant n of N" with previous and next stepping through the outline's variants (each
// shown as the designs list shows it, AP20). Screen pixels; no other control.
import { useState } from "react";
import { useTexts } from "@spatialtimber/ui/lang";
import { criteriaWords, unmetTitle, variantWords } from "../../studio/layoutSource";
import type { AptOrigin } from "../../studio/layoutSource";
import { EDITOR } from "../../texts/editor";
import { useServerTexts } from "../../texts/server";
import { titleSaid } from "../../texts/titles";

/** The chip's origin: the apartment's AptOrigin and the step to a variant (`id`, the design to show). */
export type ChipOrigin = AptOrigin & { onStep: (id: string) => void };

const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

/** The clay count of the criteria not met, with its list on hover or click (GL-A); nothing when all are met or unchecked. */
export function UnmetBadge({ origin }: { origin: AptOrigin }) {
  const [open, setOpen] = useState(false);
  const lang = useServerTexts();
  const unmet = origin.unmet ?? [];
  if (!unmet.length) return null;
  const title = unmetTitle(unmet);
  return (
    <span className={`sn-chipunmet${open ? " on" : ""}`} onPointerDown={stop}>
      <button type="button" className="sn-chipunmet-n" aria-label={title} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {unmet.length}
      </button>
      <span className="sn-chipunmet-list" role="note">
        <b>{title}</b>
        {unmet.map((c) => (
          <span key={c.id} className="sn-chipunmet-item">{titleSaid("criterion", c.id, c.name, lang)}</span>
        ))}
      </span>
    </span>
  );
}

/** The source and the variant with previous and next (GL-P-1 to GL-P-3). */
export function OriginPill({ origin }: { origin: ChipOrigin }) {
  const t = useTexts(EDITOR);
  const step = origin.of > 1;
  return (
    <span className="sn-origin" onPointerDown={stop} title={t.criteria(criteriaWords(origin.unmet))}>
      {origin.source && <span className="sn-origin-src">{origin.source}</span>}
      <span className="sn-origin-var">{variantWords(origin)}</span>
      {step && (
        <>
          <button type="button" className="sn-origin-step" aria-label={t.previousVariant} title={t.previousVariant} disabled={!origin.prev} onClick={() => origin.prev && origin.onStep(origin.prev)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 7l-5 5 5 5" /></svg>
          </button>
          <button type="button" className="sn-origin-step" aria-label={t.nextVariant} title={t.nextVariant} disabled={!origin.next} onClick={() => origin.next && origin.onStep(origin.next)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 7l5 5-5 5" /></svg>
          </button>
        </>
      )}
    </span>
  );
}

/** The width the origin adds to a chip (its gaps included), 0 without one; for its place above the apartment. */
export function originWidth(o: AptOrigin | null): number {
  if (!o) return 0;
  const words = (o.source?.length ?? 0) + variantWords(o).length;
  return 6 + 24 + words * 6.6 + (o.of > 1 ? 48 : 0) + ((o.unmet?.length ?? 0) > 0 ? 26 : 0);
}
