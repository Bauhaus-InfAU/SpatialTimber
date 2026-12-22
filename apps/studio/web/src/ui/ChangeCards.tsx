/** @jsxRuntime automatic */
// The changes of the project the studio agent offered in a turn (the desk verb `change`; studio/changeCommands.ts), under
// its reply: one card a change, in the look of the chat's other cards. A card says what it is, what it does and what it
// sets off; Apply runs it on the page with the page's own control, Not now puts it aside. Applied, it shows a check and
// what happened; when it could not be applied, the reason and Try again. While a run is going or the studio agent is
// answering the cards say why they wait. More than one open card under a reply: Apply all runs them in their order and
// stops at the first that does not apply. A criteria card shows the criterion's name, before and after, the rule it comes
// from and what the change means for the design; the criteria cards of one document stand in a group under the
// document's name, with the count of all of them and their own Apply all. A run offered after such a group waits until
// its cards are applied or put aside, so the run is made under the criteria the reply spoke of. In a file of its own so
// the page tests render it without the chat's styles.
import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { anyChangeBusy, applyCards, canApply, changeBusy, cardSaid, cardSentences, changeHostRev, changeWait, countSaid, onChangeHost, outcomeShown } from "../studio/changeCommands";
import type { ApplyDeps, ChangeCard, ChangeGroup } from "../studio/changeCommands";
import { Icon } from "./Header";
import { textsIn, useTexts } from "@spatialtimber/ui/lang";
import { CHAT } from "../texts/chat";
import { said, saidError, useServerTexts } from "../texts/server";
import { documentSaid, ruleNoSaid } from "../texts/titles";

/** Why a run waits for the cards of a document before it (the English; `runWaits` says it in the language shown). */
export const RUN_WAITS = textsIn(CHAT, "en").runWaits;
export const runWaits = (): string => textsIn(CHAT).runWaits;


export function ChangeCardView({ card, wait, busy, onApply, onNotNow, grouped, counted }: { card: ChangeCard; wait: string | null; busy: boolean; onApply: () => void; onNotNow: () => void; grouped?: boolean; counted?: boolean }) {
  const t = useTexts(CHAT);
  useServerTexts();
  const state = busy && canApply(card) ? "applying" : card.state;
  const open = state === "open" || state === "failed";
  // a criteria card with its name and its before and after: these stand for the title and the sentence of what it does
  const delta = card.name !== undefined && card.before !== undefined && card.after !== undefined;
  const src = card.source;
  return (
    <div className={`sn-archive sn-change s-${state}`} data-change={card.id}>
      <span className="sn-options-from">
        {t.changeHead(t.changeKind(card.command.do), src?.rule ? t.ruleWords(ruleNoSaid(src.rule)) : null)}
      </span>
      <p className="sn-options-q">{delta ? cardSaid(card, "name", card.name!) : cardSaid(card, "title", card.title)}</p>
      {delta ? (
        <p className="sn-chdelta" title={cardSentences(card, "words", card.words)}>
          <span>{cardSaid(card, "before", card.before!)}</span>
          <span aria-hidden="true">→</span>
          <strong>{cardSaid(card, "after", card.after!)}</strong>
        </p>
      ) : (
        <p className="sn-archive-note">{cardSentences(card, "words", card.words)}</p>
      )}
      {src && (
        <p className="sn-chsource" title={documentSaid(src.document)}>
          {said(src.words, src.wordsCodes)}
          {!grouped && ` (${documentSaid(src.document)})`}
        </p>
      )}
      {/* the count was made when the card was offered: it stands only until a card of its document is applied or put aside */}
      {card.count && counted !== false && state !== "applied" && state !== "dismissed" && <p className="sn-chcount">{countSaid(card.count)}</p>}
      <p className="sn-archive-note">{cardSentences(card, "effect", card.effect)}</p>
      {state === "failed" && <p className="sn-invalid">{t.notApplied(outcomeShown(card))}</p>}
      {open && (
        <div className="sn-archive-act">
          <button type="button" className="st-btn st-btn--sm st-btn--primary" disabled={!!wait} onClick={onApply} title={wait ?? t.nothingBefore}>
            {state === "failed" ? t.tryAgain : t.apply}
          </button>
          <button type="button" className="st-btn st-btn--sm st-btn--ghost" onClick={onNotNow}>
            {t.notNow}
          </button>
          {wait && <span className="sn-archive-sum">{wait}</span>}
        </div>
      )}
      {state === "applying" && <p className="sn-archive-state">{t.applying}</p>}
      {state === "applied" && (
        <p className="sn-archive-state s-done sn-change-done">
          <Icon name="check" />
          <span>{outcomeShown(card) ?? t.appliedDot}</span>
        </p>
      )}
      {state === "dismissed" && <p className="sn-archive-state">{t.notNowDot}</p>}
    </div>
  );
}

/** The cards of one turn. `deps`: the server's word and the chat read again (ui/useChat.ts gives them). */
export function ChangeCards({ cards, groups, folder, deps, say }: { cards: readonly ChangeCard[]; groups?: readonly ChangeGroup[]; folder: string | null; deps: ApplyDeps; say?: (m: string, err?: boolean) => void }) {
  const t = useTexts(CHAT);
  useServerTexts();
  // why the cards wait and which are being applied are read again when the page says so
  useSyncExternalStore(onChangeHost, changeHostRev, changeHostRev);
  if (!cards.length || !folder) return null;
  const wait = changeWait(folder);
  const working = anyChangeBusy(folder);
  const groupOf = (c: ChangeCard): ChangeGroup | null => (c.group === undefined ? null : ((groups ?? []).find((g) => g.id === c.group && g.cards.includes(c.id)) ?? null));
  // a run after a group of criteria cards waits while one of them is still open
  const waitsFor = (c: ChangeCard, i: number): string | null => (c.command.do === "run" && canApply(c) && cards.slice(0, i).some((x) => groupOf(x) && canApply(x)) ? t.runWaits : null);
  // Apply all of the turn: the open cards that stand in no group and wait for none
  const open = cards.filter((c, i) => canApply(c) && !groupOf(c) && !waitsFor(c, i));
  const apply = (list: readonly ChangeCard[]) => {
    void applyCards(folder, list, deps).then((r) => {
      if (r.stopped && list.length > 1) say?.(textsIn(CHAT).applyAllStopped(r.applied, list.length, r.stopped), true);
    });
  };
  const notNow = (c: ChangeCard) => {
    void deps
      .act(folder, c.id, "dismiss")
      .catch((e) => say?.(saidError(e), true))
      .then(() => deps.changed?.());
  };
  const view = (c: ChangeCard, i: number, grouped: boolean, counted = true) => (
    <ChangeCardView
      key={c.id}
      card={c}
      grouped={grouped}
      counted={counted}
      wait={wait ?? (working && !changeBusy(folder, c.id) ? t.anotherApplying : waitsFor(c, i))}
      busy={changeBusy(folder, c.id)}
      onApply={() => apply([c])}
      onNotNow={() => notNow(c)}
    />
  );
  const out: ReactNode[] = [];
  const drawn = new Set<number>();
  cards.forEach((c, i) => {
    const g = groupOf(c);
    if (!g) {
      out.push(view(c, i, false));
      return;
    }
    if (drawn.has(g.id)) return;
    drawn.add(g.id);
    const members = cards.map((x, k) => [x, k] as const).filter(([x]) => groupOf(x)?.id === g.id);
    const todo = members.map(([x]) => x).filter(canApply);
    // counted against the criteria as they were at the offer: true only while none of the cards has changed them
    const fresh = members.every(([x]) => x.state === "open" || x.state === "failed");
    out.push(
      <div key={`g${g.id}`} className="sn-archive sn-chgroup" data-change-group={g.id}>
        <span className="sn-options-from">
          {t.groupHead(g.kind === "mix", members.length)}
        </span>
        <p className="sn-options-q">{documentSaid(g.title)}</p>
        <p className="sn-archive-note">{g.verified ? t.rulesVerified : t.rulesRead}</p>
        {g.count && fresh && <p className="sn-chcount">{countSaid(g.count)}</p>}
        {members.map(([x, k]) => view(x, k, true, fresh))}
        {todo.length > 1 && (
          <button type="button" className="st-btn st-btn--sm st-btn--secondary sn-confirm-all" disabled={!!wait || working} onClick={() => apply(todo)} title={wait ?? t.applyAllDocTitle}>
            {t.applyAll(todo.length)}
          </button>
        )}
      </div>,
    );
  });
  return (
    <>
      {out}
      {open.length > 1 && (
        <button type="button" className="st-btn st-btn--sm st-btn--secondary sn-confirm-all" disabled={!!wait || working} onClick={() => apply(open)} title={wait ?? t.applyAllTitle}>
          {t.applyAll(open.length)}
        </button>
      )}
    </>
  );
}
