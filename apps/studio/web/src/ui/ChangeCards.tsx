/** @jsxRuntime automatic */
// The changes of the project the studio agent offered in a turn (the desk verb `change`; studio/changeCommands.ts), under
// its reply: one card a change, in the look of the chat's other cards. A card says what it is, what it does and what it
// sets off; Apply runs it on the page with the page's own control, Not now puts it aside. Applied, it shows a check and
// what happened; when it could not be applied, the reason and Try again. While a run is going or the studio agent is
// answering the cards say why they wait. More than one open card under a reply: Apply all runs them in their order and
// stops at the first that does not apply. In a file of its own so the page tests render it without the chat's styles.
import { useSyncExternalStore } from "react";
import { anyChangeBusy, applyCards, canApply, changeBusy, changeHostRev, changeWait, onChangeHost } from "../studio/changeCommands";
import type { ApplyDeps, ChangeCard } from "../studio/changeCommands";
import { Icon } from "./Header";

const KIND: Record<ChangeCard["command"]["do"], string> = {
  run: "Run",
  building: "Building",
  floor_plan: "Floor plan",
  option: "Interior",
  step_setting: "Step setting",
  criterion: "Criteria",
  lock: "Lock",
};

export function ChangeCardView({ card, wait, busy, onApply, onNotNow }: { card: ChangeCard; wait: string | null; busy: boolean; onApply: () => void; onNotNow: () => void }) {
  const state = busy && canApply(card) ? "applying" : card.state;
  const open = state === "open" || state === "failed";
  return (
    <div className={`sn-archive sn-change s-${state}`} data-change={card.id}>
      <span className="sn-options-from">Change · {KIND[card.command.do]}</span>
      <p className="sn-options-q">{card.title}</p>
      <p className="sn-archive-note">{card.words}</p>
      <p className="sn-archive-note">{card.effect}</p>
      {state === "failed" && <p className="sn-invalid">Not applied: {card.outcome ?? "it could not be applied."}</p>}
      {open && (
        <div className="sn-archive-act">
          <button type="button" className="st-btn st-btn--sm st-btn--primary" disabled={!!wait} onClick={onApply} title={wait ?? "Nothing changes before this click"}>
            {state === "failed" ? "Try again" : "Apply"}
          </button>
          <button type="button" className="st-btn st-btn--sm st-btn--ghost" onClick={onNotNow}>
            Not now
          </button>
          {wait && <span className="sn-archive-sum">{wait}</span>}
        </div>
      )}
      {state === "applying" && <p className="sn-archive-state">Applying ...</p>}
      {state === "applied" && (
        <p className="sn-archive-state s-done sn-change-done">
          <Icon name="check" />
          <span>{card.outcome ?? "Applied."}</span>
        </p>
      )}
      {state === "dismissed" && <p className="sn-archive-state">Not now.</p>}
    </div>
  );
}

/** The cards of one turn. `deps`: the server's word and the chat read again (ui/useChat.ts gives them). */
export function ChangeCards({ cards, folder, deps, say }: { cards: readonly ChangeCard[]; folder: string | null; deps: ApplyDeps; say?: (m: string, err?: boolean) => void }) {
  // why the cards wait and which are being applied are read again when the page says so
  useSyncExternalStore(onChangeHost, changeHostRev, changeHostRev);
  if (!cards.length || !folder) return null;
  const wait = changeWait(folder);
  const open = cards.filter(canApply);
  const working = anyChangeBusy(folder);
  const apply = (list: readonly ChangeCard[]) => {
    void applyCards(folder, list, deps).then((r) => {
      if (r.stopped && list.length > 1) say?.(`Apply all stopped after ${r.applied} of ${list.length}: ${r.stopped}`, true);
    });
  };
  const notNow = (c: ChangeCard) => {
    void deps
      .act(folder, c.id, "dismiss")
      .catch((e) => say?.(e instanceof Error ? e.message : String(e), true))
      .then(() => deps.changed?.());
  };
  return (
    <>
      {cards.map((c) => (
        <ChangeCardView key={c.id} card={c} wait={wait ?? (working && !changeBusy(folder, c.id) ? "Another change is being applied." : null)} busy={changeBusy(folder, c.id)} onApply={() => apply([c])} onNotNow={() => notNow(c)} />
      ))}
      {open.length > 1 && (
        <button type="button" className="st-btn st-btn--sm st-btn--secondary sn-confirm-all" disabled={!!wait || working} onClick={() => apply(open)} title={wait ?? "Applies the open cards in their order and stops at the first that does not apply"}>
          Apply all {open.length}
        </button>
      )}
    </>
  );
}
