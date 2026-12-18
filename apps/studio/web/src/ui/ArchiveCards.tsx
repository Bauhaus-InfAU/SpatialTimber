// The parts of reuse and the archive on the page (AP22, AR34; studio/archive.ts holds their logic): the source chip of
// a design taken from the archive or the project, the conditions table of a plan and the archive card (Add, with each
// near duplicate's tick unticked by default; Dismiss).
import { useState } from "react";
import { addBody, addSummary, cardStateText, conditionRows, rowWords, sourceChip } from "../studio/archive";
import type { ArchiveCard, ConditionRow, SourceView } from "../studio/archive";
import { useTexts } from "@spatialtimber/ui/src/lang";
import { CHAT } from "../texts/chat";

export function SourceChip({ src }: { src: SourceView | null | undefined }) {
  const c = sourceChip(src);
  if (!c) return null;
  return <span className={`sn-source k-${src?.kind}`} title={c.title}>{c.text}</span>;
}

export function ConditionsTable({ rows }: { rows: ConditionRow[] | undefined }) {
  const list = conditionRows(rows);
  if (!list.length) return null;
  return (
    <table className="sn-conds">
      <tbody>
        {list.map((r, i) => (
          <tr key={i} className={`t-${r.tone}`}>
            <td className="n">{r.name}</td>
            <td className="s">{r.state}</td>
            <td className="d">{r.detail}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** An archive card R<n>: what adding each design would do; Add sends only the near duplicates the architect ticked. */
export function ArchiveCardView({ card, busy, onAdd, onDismiss }: { card: ArchiveCard; busy: boolean; onAdd: (near: string[]) => void; onDismiss: () => void }) {
  const t = useTexts(CHAT);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const open = card.state === "open";
  const fix = card.kind === "fix";
  const state = cardStateText(card);
  const toggle = (d: string) =>
    setTicked((s) => {
      const n = new Set(s);
      if (n.has(d)) n.delete(d);
      else n.add(d);
      return n;
    });
  return (
    <div className={`sn-archive s-${card.state}`}>
      <span className="sn-options-from">{t.archiveHead(card.id, fix, card.job)}</span>
      <p className="sn-options-q">{t.archiveAsk(fix)}</p>
      {card.note && <p className="sn-archive-note">{card.note}</p>}
      <ul className="sn-archive-rows">
        {card.rows.map((r, i) =>
          fix ? (
            <li key={r.id ?? i} className="sn-arow fix">
              <span className="sn-arow-id num">{r.id}</span>
              <span className="sn-arow-what">{r.what}{r.fix?.what ? ` · ${r.fix.what}` : ""}</span>
            </li>
          ) : (
            <li key={r.design} className={`sn-arow st-${r.status}`}>
              {r.picture_url ? <img className="sn-arow-pic" src={r.picture_url} alt={r.design} /> : <span className="sn-arow-pic none" />}
              <span className="sn-arow-body">
                <span className="sn-arow-head">
                  <b>{r.apartment}</b> <span className="num">{r.variant}</span>
                </span>
                <span className="sn-arow-what">{rowWords(r)}</span>
                {r.status === "near" && r.near && (
                  <span className="sn-arow-near">
                    {r.near.picture_url && <img className="sn-arow-pic near" src={r.near.picture_url} alt={t.lookAlikeAlt} />}
                    <span className="sn-arow-near-t">
                      {t.lookAlike(r.near.provenance?.model, r.near.provenance?.brief)}
                    </span>
                    {open && (
                      <label className="sn-arow-tick st-toggle">
                        <input type="checkbox" checked={ticked.has(r.design)} onChange={() => toggle(r.design)} disabled={busy} />
                        <span className="track" />
                        {t.addAnyway}
                      </label>
                    )}
                  </span>
                )}
              </span>
            </li>
          ),
        )}
      </ul>
      {open ? (
        <div className="sn-archive-act">
          <button type="button" className="st-btn st-btn--sm st-btn--primary" disabled={busy} onClick={() => onAdd(addBody(card, ticked).near)}>
            {t.archiveAct(fix)}
          </button>
          <button type="button" className="st-btn st-btn--sm st-btn--ghost" disabled={busy} onClick={onDismiss}>{t.dismiss}</button>
          {!fix && <span className="sn-archive-sum">{addSummary(card, ticked)}</span>}
        </div>
      ) : (
        state && <p className={`sn-archive-state s-${card.state}`}>{state}</p>
      )}
    </div>
  );
}
