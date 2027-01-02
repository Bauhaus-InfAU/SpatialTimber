/** @jsxRuntime automatic */
// The message of an ended task in the chat (studio/doneCards.ts): what was made and its result, "Show on the plan" and
// "Use this design" where they apply, else the way to the task's sheet. Green only for a result nothing speaks against.
import { useTexts } from "@spatialtimber/ui/lang";
import type { AptDesigns } from "../studio/contract";
import { doneActions, doneHead, doneSentence, doneTone } from "../studio/doneCards";
import type { DoneCard } from "../studio/doneCards";
import { CHAT } from "../texts/chat";
import { useSaid } from "../texts/server";
import { Icon } from "./Header";
import { useSettings } from "./useSettings";

/** What the page does for a card: the same acts as on the task's sheet (ui/App.tsx). */
export type DoneActs = {
  designs: Readonly<Record<string, AptDesigns>>;
  show: (job: string, plans: Record<string, string>) => void;
  use: (job: string, plans: string[]) => void;
};

export function DoneCardView({ card, acts, onOpenSheet }: { card: DoneCard; acts: DoneActs; onOpenSheet: (id: string) => void }) {
  const t = useTexts(CHAT);
  const S = useSettings();
  useSaid();      // the server's sentences in it (a title, an error) in the language shown, once their tables are in
  const tone = doneTone(card);
  const { show, use, inUse } = doneActions(card, acts.designs);
  const id = card.job.id;
  return (
    <div className={`sn-done is-${tone}`}>
      <span className="sn-done-mark"><Icon name={tone === "failed" ? "x" : card.job.state === "stopped" ? "stop" : "check"} /></span>
      <div className="sn-done-body">
        <p className="sn-done-head">{doneHead(card)}</p>
        <p className="sn-done-text">{doneSentence(card)}</p>
        <div className="sn-done-acts">
          {show && <button type="button" className="sn-done-btn primary" onClick={() => acts.show(id, show)}>{t.showOnPlan}</button>}
          {use && <button type="button" className="sn-done-btn" onClick={() => acts.use(id, use)}>{t.takeDesign(use.length)}</button>}
          {inUse && <span className="sn-done-used"><Icon name="check" /> {t.doneInUse}</span>}
          {!show && <button type="button" className="sn-done-btn" onClick={() => onOpenSheet(id)}>{t.openTaskSheet(t.name(S.names, "sheet"))}</button>}
        </div>
      </div>
    </div>
  );
}
