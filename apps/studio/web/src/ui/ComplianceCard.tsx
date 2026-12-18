/** @jsxRuntime automatic */
// The design in use judged against the rules of a document (the desk verb `comply`; studio/compliance.ts), under the
// agent's reply: a compact table in the look of the chat's other cards. One row a rule: its number, the criterion it was
// checked as (the rule in the agent's words beneath), and how many interiors in use pass and fail; the failing
// apartments fold out, each with the number the check measured. A rule the studio has no check for is listed as such,
// never as met. In a file of its own so the page tests render it without the chat's styles.
// The switch "Show on the plan" (ui/useComplyOverlay.ts, ui/ComplyLayer.tsx) marks the failing apartments and rooms
// on the canvas; a click on a checked rule's row shows that rule alone (the row is marked; a second click: all rules
// again). Only the newest table can be shown, and only while it is of the state that stands on the plan: a table made
// before the last change of the criteria or the interiors says so, its switch off and disabled. A failing apartment's
// line lights its tags on the plan while the pointer is on it, and a click selects the apartment.
import { RULES_READ, RULES_VERIFIED, complianceNotes, complianceSummary, failWords } from "../studio/compliance";
import type { ComplianceCard, ComplianceRule } from "../studio/compliance";
import { hideCompliance, hoverCompliance, offReason, pickRule, selectFailing, showCompliance, useComplyOverlay } from "./useComplyOverlay";

/** How a row stands to the plan: `can` the table can be shown, `on` it is shown, `rule` the one rule shown, `hover`
 *  the apartment pointed at on the plan. */
type Plan = { id: number; can: boolean; on: boolean; rule: string | null; hover: string | null };

function Row({ r, plan }: { r: ComplianceRule; plan: Plan }) {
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
  const picked = plan.on && plan.rule === r.rule;
  const pick = () => void pickRule(plan.id, r.rule);
  return (
    <li
      className={`sn-comply-row ${r.fail ? "t-no" : "t-ok"}${plan.can ? " pick" : ""}${picked ? " on" : ""}`}
      data-rule={r.rule}
      onClick={plan.can ? (e) => !(e.target as HTMLElement).closest("details, button") && pick() : undefined}
    >
      {plan.can ? (
        <button type="button" className="sn-comply-rule" aria-pressed={picked} title={picked ? "Shown alone on the plan: click for all rules again" : "Show only this rule on the plan"} onClick={pick}>
          {r.rule}
        </button>
      ) : (
        <span className="sn-comply-rule">{r.rule}</span>
      )}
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
              <li
                key={f.apartment}
                data-apartment={f.apartment}
                className={plan.on && plan.hover === f.apartment ? "lit" : undefined}
                title={plan.on ? "Click selects the apartment on the plan" : undefined}
                onMouseEnter={plan.on ? () => hoverCompliance({ apartment: f.apartment, room: null }) : undefined}
                onMouseLeave={plan.on ? () => hoverCompliance(null) : undefined}
                onClick={plan.on ? () => selectFailing(f.apartment) : undefined}
              >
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
  const s = useComplyOverlay();
  // a table the store has not been told of (the page tests, the moment before the first poll) is judged alone
  const why = offReason(card, s.cards.some((c) => c.id === card.id) ? s : { ...s, cards: [card] });
  const on = !why && s.on === card.id;
  const plan: Plan = { id: card.id, can: !why, on, rule: on ? s.rule : null, hover: on ? (s.hover?.apartment ?? null) : null };
  return (
    <div className={`sn-archive sn-comply${card.stale ? " stale" : ""}`} data-compliance={card.id}>
      <div className="sn-comply-head">
        <span className="sn-options-from">Compliance · {card.document}</span>
        <label className="st-toggle sn-comply-switch" title={why ?? (on ? "On: the failing apartments and rooms are marked on the plan" : "Off: click to mark the failing apartments and rooms on the plan")}>
          <input type="checkbox" role="switch" checked={on} disabled={!!why} aria-label={`Show on the plan: ${on ? "on" : "off"}`} onChange={(e) => (e.target.checked ? void showCompliance(card.id, null) : hideCompliance())} />
          <span className="track" /> Show on the plan
        </label>
      </div>
      {card.stale && <p className="sn-archive-note sn-comply-stale">Made before the last change of the criteria or the interiors in use.</p>}
      <p className="sn-options-q">{complianceSummary(card)}</p>
      <ul className="sn-comply-rows">
        {card.rules.map((r) => (
          <Row key={r.rule} r={r} plan={plan} />
        ))}
      </ul>
      {plan.can && <p className="sn-archive-note">{on && plan.rule !== null ? `Rule ${plan.rule} alone is on the plan: click it again for all rules.` : "A click on a rule shows only that rule on the plan."}</p>}
      {complianceNotes(card).map((s) => (
        <p key={s} className="sn-archive-note">
          {s}
        </p>
      ))}
      <p className="sn-archive-note">{card.verified ? RULES_VERIFIED : RULES_READ} Checked by the Design Studio's own checks on the interiors in use. Nothing was changed.</p>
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
