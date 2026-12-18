/** @jsxRuntime automatic */
// A card of a part of the studio (EXTEND.md 3.4, E0; the server's `extend/cards.py`): what the studio agent posted with
// the desk verb `card <part>`, under its turn in the chat: the part's title, words and picture, its actions (Apply) and
// Not now. Only the architect's click runs an action (route `card_act`); after it the card says what was done, in the part's
// words, or that it was put aside. A refusal of the server (the project changed since the card was posted) is shown in
// the chat's alert line as every refusal is, and the card stays open with the reason.
import { textsIn, useTexts } from "@spatialtimber/ui/src/lang";
import type { PartCard } from "../studio/contract";
import { DESIGNS } from "../texts/designs";

export function PartCardView({ card, busy, onAct }: { card: PartCard; busy: boolean; onAct: (action: string) => void }) {
  const t = useTexts(DESIGNS);
  const open = card.state === "open";
  return (
    <div className={`sn-archive sn-partcard s-${card.state}`} data-part={card.part}>
      <span className="sn-options-from">{card.id} · {card.part}</span>
      <p className="sn-options-q">{card.title}</p>
      {card.text && <p className="sn-archive-note">{card.text}</p>}
      {card.picture_url && <img className="sn-partcard-pic" src={card.picture_url} alt={card.title} />}
      {card.problem && open && <p className="sn-invalid">{card.problem}</p>}
      {open ? (
        <div className="sn-archive-act">
          {card.actions.map((a) => (
            <button key={a.key} type="button" className="st-btn st-btn--sm st-btn--primary" disabled={busy} onClick={() => onAct(a.key)}>
              {a.label}
            </button>
          ))}
          <button type="button" className="st-btn st-btn--sm st-btn--ghost" disabled={busy} onClick={() => onAct("not_now")}>
            {t.notNow}
          </button>
        </div>
      ) : (
        <p className={`sn-archive-state s-${card.state}`}>{partCardDone(card)}</p>
      )}
    </div>
  );
}

/** What a closed card says: the action done with the part's words, or "Not now." */
export function partCardDone(card: PartCard): string {
  const t = textsIn(DESIGNS);
  if (card.state === "dismissed") return t.notNowDot;
  const a = card.acted;
  if (!a) return t.doneDot;
  return a.words ? `${a.label}: ${a.words}` : t.actedDone(a.label);
}
