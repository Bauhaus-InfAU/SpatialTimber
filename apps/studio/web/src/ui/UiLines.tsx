/** @jsxRuntime automatic */
// What the studio agent set up on the screen in a turn (the desk verb `ui`; studio/uiCommands.ts), under its reply: one
// quiet line a command, a check mark and its words. A command the page could not run says "not done" and why (kept in
// this browser only). In a file of its own so the page tests render it without the chat's styles.
import { useSyncExternalStore } from "react";
import { failOf, onUiResults, uiResultsRev } from "../studio/uiCommands";
import type { UiCard } from "../studio/uiCommands";
import { Icon } from "./Header";
import { useTexts } from "@spatialtimber/ui/lang";
import { CHAT } from "../texts/chat";
import { useServerTexts } from "../texts/server";

export function UiLines({ card, folder }: { card: UiCard; folder: string | null }) {
  const t = useTexts(CHAT);
  useServerTexts();      // a document's German name comes with the server's tables
  // the lines are read again when a card's results are kept
  useSyncExternalStore(onUiResults, uiResultsRev, uiResultsRev);
  return (
    <>
      {card.commands.map((c, i) => {
        const why = folder ? failOf(folder, card.id, i) : null;
        return (
          <p key={i} className={`bc-passed bc-ui${why ? " not" : ""}`} data-ui={`${card.id}:${i}`}>
            {!why && <Icon name="check" />}
            <span>
              {t.uiDone(c)}
              {why && <em className="bc-ui-why">{t.notDone(why)}</em>}
            </span>
          </p>
        );
      })}
    </>
  );
}
