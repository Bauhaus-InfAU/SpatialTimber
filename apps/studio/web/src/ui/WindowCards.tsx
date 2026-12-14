/** @jsxRuntime automatic */
// The windows cards of the jobs (WINDOWS.md sections 3 and 7, step W4; H158; studio/windowCards.ts): the cards of the
// windows a job's agent suggested, read again when the jobs list changes and after a click, drawn as every card of a
// part (ui/PartCard.tsx: the picture of the floor with the suggested windows, Apply per plan, Not now). A click goes
// through the route `card_act` only; the answer is told to the windows layer (studio/cardActs.ts), which takes the placed
// windows into the canvas's timeline.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, call } from "../api";
import { cardActed } from "../studio/cardActs";
import { normWindowCards } from "../studio/windowCards";
import type { WindowJobCard } from "../studio/windowCards";
import { PartCardView } from "./PartCard";

/** The project's windows cards of the jobs, read again when `stamp` changes (the jobs list) and after a click. */
export function useWindowCards(folder: string, stamp: unknown) {
  const [cards, setCards] = useState<WindowJobCard[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const folderRef = useRef(folder);
  folderRef.current = folder;
  const load = useCallback(async () => {
    if (!folder) return;
    try {
      const r = await call<{ cards: unknown[] }>("window_cards", { folder });
      if (folderRef.current === folder) setCards(normWindowCards(r));
    } catch {
      /* an older server without the route: no cards */
    }
  }, [folder]);
  useEffect(() => {
    setCards([]);
    setNotes({});
  }, [folder]);
  useEffect(() => {
    void load();
  }, [load, stamp]);
  const act = useCallback(
    async (card: string, action: string) => {
      if (!folder) return;
      setBusy(card);
      try {
        const r = await api.cardAct(folder, card, action);
        setNotes((n) => {
          const { [card]: _gone, ...rest } = n;
          return rest;
        });
        cardActed(folder, r);
      } catch (e) {
        setNotes((n) => ({ ...n, [card]: e instanceof Error ? e.message : String(e) }));
      } finally {
        setBusy(null);
        await load();
      }
    },
    [folder, load],
  );
  return { cards, busy, notes, act, reload: load };
}

export type WindowCardsCtl = ReturnType<typeof useWindowCards>;

/** One windows card of a job, as a message of the job. */
export function WindowCardView({ card, ctl }: { card: WindowJobCard; ctl: WindowCardsCtl }) {
  const note = ctl.notes[card.id];
  return (
    <div className="sn-wincard" data-job={card.job} data-floor={card.floor}>
      <PartCardView card={card} busy={ctl.busy === card.id} onAct={(a) => void ctl.act(card.id, a)} />
      {note && card.state === "open" && !card.problem && <p className="sn-invalid">{note}</p>}
    </div>
  );
}
