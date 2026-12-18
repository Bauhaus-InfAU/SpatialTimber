/** @jsxRuntime automatic */
// The variant picked in the tree, beside it (R28, IN79 6B; H288; section 6 of the proposal): its plan large, who made it
// and when, its numbers against the variant in use (studio/tree.ts `compare`), the apartments whose design differs, and
// two acts: use it (go back to it, as the tree did on a click before) and compare, which splits the pane into two plans
// side by side, the picked one and the one in use, the differing apartments marked in clay. The numbers recorded when
// the variant was made (H294, studio/variantRecord.ts: the indicators and the four main measures of interiors, the step-2
// scores of a subdivision) come next; a variant made before they were recorded says "not recorded".
import { useState } from "react";
import { compare, planOf } from "../studio/tree";
import type { Tree } from "../studio/tree";
import { recordRows } from "../studio/variantRecord";
import { SmallPlanSvg, variantName } from "./TreeView";
import { useLang, useTexts, when as whenIn } from "@spatialtimber/ui/lang";
import type { Lang } from "@spatialtimber/ui/lang";
import { TREE } from "../texts/tree";
import { useSaid } from "../texts/server";

/** The rows of interiors that say "not recorded" while the variant has no record (made before H294). */
export const NOT_RECORDED: readonly string[] = recordRows({ id: "", kind: "interiors", step: 3, parent: null, auto: "", name: "", named: false, in_use: false }).map((r) => r.label);

// English as it always read (the browser's date, the hour and minute); German through ui's date
const when = (at: string | null | undefined, lang: Lang): string | null => {
  if (!at) return null;
  const d = new Date(at);
  if (lang !== "en" && !Number.isNaN(d.getTime())) return whenIn(d, "datetime", lang);
  return Number.isNaN(d.getTime()) ? at : `${d.toLocaleDateString()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** What the server writes, without a code, for a variant the Run button made: the page says it by its own pair (`byRun`). */
const BY_RUN = "by Run";      // not-text: the server's words, compared, never shown
const byWords = (by: Record<string, unknown> | null | undefined, words: string | null | undefined, madeBy: (who: string) => string): string | null => {
  if (words) return madeBy(words);
  if (!by) return null;
  const k = typeof by.kind === "string" ? by.kind : null;
  const title = typeof by.title === "string" ? by.title : null;
  return [k, title].filter(Boolean).join(": ") || null;
};

export function VariantPreview({ tree, id, busy, onUse, onClose }: { tree: Tree | null; id: string | null; busy: string | null; onUse: (id: string) => void; onClose: () => void }) {
  const [split, setSplit] = useState(false);
  const tt = useTexts(TREE);
  const say = useSaid();
  const lang = useLang();
  if (!tree) return null;
  const n = id ? tree.nodes.find((x) => x.id === id) ?? null : null;
  if (!n)
    return (
      <aside className="sn-vpre empty" aria-label={tt.picked}>
        <p className="sn-quiet">{tt.pickOne}</p>
      </aside>
    );
  const cur = tree.current;
  const isCur = cur === n.id;
  const c = cur && !isCur ? compare(tree, n.id, cur) : null;
  const other = cur ? tree.nodes.find((x) => x.id === cur) ?? null : null;
  return (
    <aside className={`sn-vpre${split && c ? " split" : ""}`} aria-label={tt.theVariant(n.id)}>
      <header className="sn-vpre-head">
        <span className="t">
          <b className="id">{n.kind === "structure" ? n.run ?? n.id : n.id}</b> {variantName(n, say)}
        </span>
        <button type="button" className="sn-px" onClick={onClose} aria-label={tt.closePreviewLabel} title={tt.closePreview}>
          {"×"}
        </button>
        <small>
          {[byWords(n.by, n.words ? (n.words === BY_RUN && !n.words_code?.code ? tt.byRun : say(n.words, n.words_code)) : null, tt.madeBy), when(n.at, lang), isCur ? tt.inUse : null, n.brief?.older ? tt.briefChangedSince : null].filter(Boolean).join(" · ") || tt.madeUnknown}
        </small>
      </header>
      <div className="sn-vpre-plans">
        <figure>
          <SmallPlanSvg plan={planOf(tree, n.id)} />
          {split && c && <figcaption>{n.id}</figcaption>}
        </figure>
        {split && c && other && (
          <figure>
            <SmallPlanSvg plan={planOf(tree, other.id)} />
            <figcaption>{tt.idInUse(other.id)}</figcaption>
          </figure>
        )}
      </div>
      <div className="sn-vpre-acts">
        {!isCur && (
          <button type="button" className="st-btn st-btn--sm st-btn--primary" onClick={() => onUse(n.id)} disabled={!!busy}>
            {busy === n.id ? tt.goingBackButton : tt.useThis}
          </button>
        )}
        {c && (
          <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={() => setSplit((x) => !x)} aria-pressed={split}>
            {split ? tt.onePlan : tt.compareWith(cur)}
          </button>
        )}
      </div>
      <table className="sn-vpre-nums">
        <thead>
          <tr>
            <th />
            <th>{n.id}</th>
            {c && <th>{tt.idInUse(cur)}</th>}
          </tr>
        </thead>
        <tbody>
          {(c ? c.rows : compare(tree, n.id, n.id).rows).map((r) => (
            <tr key={r.label} className={c && r.differs ? "differs" : ""}>
              <td>{r.label}</td>
              <td>{r.a}</td>
              {c && <td>{r.b}</td>}
            </tr>
          ))}
          {(() => {
            // a structure run stands for the interiors it was made with: their record (H294)
            const recOf = (x: typeof n | null) => (x?.kind === "structure" ? tree.nodes.find((y) => y.id === x.parent) ?? x : x);
            const mine = recordRows(recOf(n));
            const theirs = c ? recordRows(recOf(other)) : [];
            return mine.map((r) => {
              const b = theirs.find((x) => x.label === r.label)?.value ?? (c ? tt.notRecorded : null);
              const na = r.value === tt.notRecorded && (!c || b === tt.notRecorded);
              return (
                <tr key={r.label} className={na ? "na" : c && b !== r.value ? "differs" : ""}>
                  <td>{r.label}</td>
                  <td>{r.value}</td>
                  {c && <td>{b}</td>}
                </tr>
              );
            });
          })()}
        </tbody>
      </table>
      {c?.differ && <p className="sn-quiet">{c.differ.length ? tt.differs(c.differ.length, c.differ) : tt.sameDesigns}</p>}
    </aside>
  );
}
