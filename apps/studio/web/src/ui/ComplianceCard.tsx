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
import { complianceNotes, complianceSummary, failWords, limitWords } from "../studio/compliance";
import type { ComplianceCard, ComplianceRule } from "../studio/compliance";
import { hideCompliance, hoverCompliance, offReason, pickRule, selectFailing, showCompliance, useComplyOverlay } from "./useComplyOverlay";
import { useTexts } from "@spatialtimber/ui/lang";
import { CHAT } from "../texts/chat";
import { useServerTexts } from "../texts/server";
import { titleSaid } from "../texts/titles";

/** The criterion a rule was checked as, by its title in the language shown (a zone's or a table cell's name, which is
 *  no title of the line, stays as sent). */
const ruleName = (r: ComplianceRule): string | null => (r.name && r.criterion ? titleSaid("criterion", r.criterion, r.name) : r.name);

/** How a row stands to the plan: `can` the table can be shown, `on` it is shown, `rule` the one rule shown, `hover`
 *  the apartment pointed at on the plan. */
type Plan = { id: number; can: boolean; on: boolean; rule: string | null; hover: string | null };

function Row({ r, plan }: { r: ComplianceRule; plan: Plan }) {
  const t = useTexts(CHAT);
  useServerTexts();
  if (!r.checkable) {
    return (
      <li className="sn-comply-row t-none" data-rule={r.rule}>
        <span className="sn-comply-rule">{r.rule}</span>
        <span className="sn-comply-what">
          {r.source || ruleName(r)}
          <small>{t.notCheckedWhy(!!r.criterion, r.why)}</small>
        </span>
        <span className="sn-comply-n">{t.notChecked}</span>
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
      onClick={plan.can ? (e) => !(e.target as HTMLElement).closest("details, button") && pick() : undefined}      // not-text: a selector
    >
      {plan.can ? (
        <button type="button" className="sn-comply-rule" aria-pressed={picked} title={t.ruleAloneTitle(picked)} onClick={pick}>
          {r.rule}
        </button>
      ) : (
        <span className="sn-comply-rule">{r.rule}</span>
      )}
      <span className="sn-comply-what" title={r.source}>
        {ruleName(r)}
        {r.limit ? `: ${limitWords(r.limit)}` : ""}
        <small>{r.source}</small>
      </span>
      <span className="sn-comply-n" title={t.passTitle(r.pass, n, r.fail, r.unknown)}>
        {r.pass} / {n}
      </span>
      {r.failing.length > 0 && (
        <details className="sn-comply-fails">
          <summary>
            {t.failing(r.fail)}
          </summary>
          <ul>
            {r.failing.map((f) => (
              <li
                key={f.apartment}
                data-apartment={f.apartment}
                className={plan.on && plan.hover === f.apartment ? "lit" : undefined}
                title={plan.on ? t.clickSelects : undefined}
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
  const t = useTexts(CHAT);
  const s = useComplyOverlay();
  // a table the store has not been told of (the page tests, the moment before the first poll) is judged alone
  const why = offReason(card, s.cards.some((c) => c.id === card.id) ? s : { ...s, cards: [card] });
  const on = !why && s.on === card.id;
  const plan: Plan = { id: card.id, can: !why, on, rule: on ? s.rule : null, hover: on ? (s.hover?.apartment ?? null) : null };
  return (
    <div className={`sn-archive sn-comply${card.stale ? " stale" : ""}`} data-compliance={card.id}>
      <div className="sn-comply-head">
        <span className="sn-options-from">{t.complianceHead(card.document)}</span>
        <label className="st-toggle sn-comply-switch" title={why ?? t.showSwitchTitle(on)}>
          <input type="checkbox" role="switch" checked={on} disabled={!!why} aria-label={t.showSwitchAria(on)} onChange={(e) => (e.target.checked ? void showCompliance(card.id, null) : hideCompliance())} />
          <span className="track" /> {t.showOnPlan}
        </label>
      </div>
      {card.stale && <p className="sn-archive-note sn-comply-stale">{t.staleNote}</p>}
      <p className="sn-options-q">{complianceSummary(card)}</p>
      <ul className="sn-comply-rows">
        {card.rules.map((r) => (
          <Row key={r.rule} r={r} plan={plan} />
        ))}
      </ul>
      {plan.can && <p className="sn-archive-note">{t.ruleAloneNote(on ? plan.rule : null)}</p>}
      {complianceNotes(card).map((s) => (
        <p key={s} className="sn-archive-note">
          {s}
        </p>
      ))}
      <p className="sn-archive-note">{t.checkedBy(card.verified ? t.rulesVerified : t.rulesRead)}</p>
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
