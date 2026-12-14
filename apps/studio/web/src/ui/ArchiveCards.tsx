// The parts of reuse, approval and the archive on the page (AP22, AR34, AR35; studio/archive.ts holds their logic): the
// seal of an approved design, the Approve button (the same button takes it back), the source chip of a design taken
// from the archive or the project, the conditions table of a plan, the archive card (Add, with each near duplicate's tick
// unticked by default; Dismiss) and the approval card (Approve per design; Not now).
import { useState } from "react";
import { addBody, addSummary, approveAction, cardStateText, conditionRows, rowWords, sealText, sourceChip } from "../studio/archive";
import type { Approval, ApprovalCard, ArchiveCard, ConditionRow, SourceView } from "../studio/archive";
import { Icon } from "./Header";

export function Seal({ a, short = false }: { a: Approval | null | undefined; short?: boolean }) {
  const t = sealText(a);
  if (!t) return null;
  return (
    <span className="sn-seal" title={t}>
      <Icon name="seal" />
      {!short && "approved"}
    </span>
  );
}

export function SourceChip({ src }: { src: SourceView | null | undefined }) {
  const c = sourceChip(src);
  if (!c) return null;
  return <span className={`sn-source k-${src?.kind}`} title={c.title}>{c.text}</span>;
}

/** Approve, or Withdraw approval, on a design with measures (only the architect's click sets it). */
export function ApproveButton({ d, onApprove, small = true }: { d: { measured?: boolean | null; approved?: Approval | null }; onApprove: (approved: boolean) => void; small?: boolean }) {
  const a = approveAction(d);
  if (!a) return null;
  return (
    <button
      type="button"
      className={a.approved ? `st-btn ${small ? "st-btn--sm " : ""}st-btn--secondary sn-approve` : "sn-linkbtn sn-unapprove"}
      onClick={() => onApprove(a.approved)}
      title={a.approved ? "Mark this design as approved by a designer; it travels with the design into the archive" : "Take your approval back"}
    >
      {a.approved && <Icon name="seal" />}
      {a.label}
    </button>
  );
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
      <span className="sn-options-from">{card.id} · {fix ? `fixes from ${card.job ?? "the archive check"}` : "add to the archive"}</span>
      <p className="sn-options-q">{fix ? "Apply these fixes to the archive?" : "Add these designs to the archive?"}</p>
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
                  <b>{r.apartment}</b> <span className="num">{r.variant}</span> <Seal a={r.approved} short />
                </span>
                <span className="sn-arow-what">{rowWords(r)}</span>
                {r.status === "near" && r.near && (
                  <span className="sn-arow-near">
                    {r.near.picture_url && <img className="sn-arow-pic near" src={r.near.picture_url} alt="the look-alike in the archive" />}
                    <span className="sn-arow-near-t">
                      the look-alike{r.near.provenance?.model ? ` by ${r.near.provenance.model}` : ""}{r.near.provenance?.brief ? ` for ${r.near.provenance.brief}` : ""}
                      {r.near.approved ? " · approved" : ""}
                    </span>
                    {open && (
                      <label className="sn-arow-tick st-toggle">
                        <input type="checkbox" checked={ticked.has(r.design)} onChange={() => toggle(r.design)} disabled={busy} />
                        <span className="track" />
                        add anyway, linked as a near duplicate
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
            {fix ? "Apply" : "Add"}
          </button>
          <button type="button" className="st-btn st-btn--sm st-btn--ghost" disabled={busy} onClick={onDismiss}>Dismiss</button>
          {!fix && <span className="sn-archive-sum">{addSummary(card, ticked)}</span>}
        </div>
      ) : (
        state && <p className={`sn-archive-state s-${card.state}`}>{state}</p>
      )}
    </div>
  );
}

/** An approval card V<n>: the designs the architect asked to approve, an Approve per design (their click), Not now. */
export function ApprovalCardView({ card, busy, onApprove, onNotNow }: { card: ApprovalCard; busy: boolean; onApprove: (design: string) => void; onNotNow: () => void }) {
  const open = card.state === "open";
  return (
    <div className={`sn-archive sn-approval s-${card.state}`}>
      <span className="sn-options-from">{card.id} · approve</span>
      <p className="sn-options-q">Approve {card.rows.length === 1 ? "this design" : "these designs"}?</p>
      {card.note && <p className="sn-archive-note">{card.note}</p>}
      <ul className="sn-archive-rows">
        {card.rows.map((r) => (
          <li key={r.design} className="sn-arow">
            {r.picture_url ? <img className="sn-arow-pic" src={r.picture_url} alt={r.design} /> : <span className="sn-arow-pic none" />}
            <span className="sn-arow-body">
              <span className="sn-arow-head">
                <b>{r.apartment}</b> <span className="num">{r.variant}</span>
              </span>
              {r.approved ? (
                <Seal a={r.approved} />
              ) : (
                open && (
                  <button type="button" className="st-btn st-btn--sm st-btn--secondary sn-approve" disabled={busy} onClick={() => onApprove(r.design)}>
                    <Icon name="seal" />
                    Approve
                  </button>
                )
              )}
            </span>
          </li>
        ))}
      </ul>
      {open ? (
        <div className="sn-archive-act">
          <button type="button" className="st-btn st-btn--sm st-btn--ghost" disabled={busy} onClick={onNotNow}>Not now</button>
        </div>
      ) : (
        <p className={`sn-archive-state s-${card.state}`}>{card.state === "dismissed" ? "Not now." : "Approved."}</p>
      )}
    </div>
  );
}
