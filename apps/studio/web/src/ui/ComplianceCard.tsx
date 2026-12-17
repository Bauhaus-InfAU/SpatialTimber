/** @jsxRuntime automatic */
// The design in use judged against the rules of a document (the desk verb `comply`; studio/compliance.ts), under the
// agent's reply: a compact table in the look of the chat's other cards. One row a rule: its number, the criterion it was
// checked as (the rule in the agent's words beneath), and how many interiors in use pass and fail; the failing
// apartments fold out, each with the number the check measured. A rule the studio has no check for is listed as such,
// never as met. In a file of its own so the page tests render it without the chat's styles.
import { complianceNotes, complianceSummary, failWords } from "../studio/compliance";
import type { ComplianceCard, ComplianceRule } from "../studio/compliance";

function Row({ r }: { r: ComplianceRule }) {
  if (!r.checkable) {
    return (
      <li className="sn-comply-row t-none" data-rule={r.rule}>
        <span className="sn-comply-rule">{r.rule}</span>
        <span className="sn-comply-what">
          {r.source || r.name}
          <small>{r.criterion ? `Not checked: ${r.why ?? "no check reads this line"}` : `No check in the Design Studio${r.why ? `: ${r.why}` : ""}`}</small>
        </span>
        <span className="sn-comply-n">not checked</span>
      </li>
    );
  }
  const n = r.pass + r.fail;
  return (
    <li className={`sn-comply-row ${r.fail ? "t-no" : "t-ok"}`} data-rule={r.rule}>
      <span className="sn-comply-rule">{r.rule}</span>
      <span className="sn-comply-what" title={r.source}>
        {r.name}
        {r.limit ? `: ${r.limit}` : ""}
        <small>{r.source}</small>
      </span>
      <span className="sn-comply-n" title={`${r.pass} of ${n} interiors in use pass, ${r.fail} fail${r.unknown ? `, ${r.unknown} not measured` : ""}`}>
        {r.pass} / {n}
      </span>
      {r.failing.length > 0 && (
        <details className="sn-comply-fails">
          <summary>
            {r.fail} failing
          </summary>
          <ul>
            {r.failing.map((f) => (
              <li key={f.apartment} data-apartment={f.apartment}>
                <b>{f.apartment}</b> {failWords(f)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

export function ComplianceCardView({ card }: { card: ComplianceCard }) {
  return (
    <div className="sn-archive sn-comply" data-compliance={card.id}>
      <span className="sn-options-from">Compliance · {card.document}</span>
      <p className="sn-options-q">{complianceSummary(card)}</p>
      <ul className="sn-comply-rows">
        {card.rules.map((r) => (
          <Row key={r.rule} r={r} />
        ))}
      </ul>
      {complianceNotes(card).map((s) => (
        <p key={s} className="sn-archive-note">
          {s}
        </p>
      ))}
      <p className="sn-archive-note">Checked by the Design Studio's own checks on the interiors in use. Nothing was changed.</p>
    </div>
  );
}

/** The compliance tables of one turn. */
export function ComplianceCards({ cards }: { cards: readonly ComplianceCard[] }) {
  if (!cards.length) return null;
  return (
    <>
      {cards.map((c) => (
        <ComplianceCardView key={c.id} card={c} />
      ))}
    </>
  );
}
