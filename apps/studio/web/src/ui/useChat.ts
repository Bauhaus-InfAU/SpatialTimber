// The conversation with the orchestrating agent (AP11): chat_state read every second while a turn runs, else every
// 4 s; sending carries the canvas context; an option choice sends the automatic turn.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { cardActed, windowsRunsSeen } from "../studio/cardActs";
import type { CanvasContext, ChatState } from "../studio/contract";
import { normChat } from "../studio/normalize";
import { uiCardsSeen } from "../studio/uiCommands";
import { complianceSeen } from "./useComplyOverlay";
import type { ApplyDeps } from "../studio/changeCommands";

const FAST_MS = 1000;
const IDLE_MS = 4000;

export function useChat(folder: string | null, say: (m: string, err?: boolean) => void) {
  const [chat, setChat] = useState<ChatState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const running = !!chat?.running;
  const folderRef = useRef(folder);
  folderRef.current = folder;

  const load = useCallback(async () => {
    if (!folder) return;
    try {
      const c = normChat(await api.chatState(folder), folder);
      if (folderRef.current === folder) {
        setChat(c);
        setError(null);
        // the automatic windows the chat changed: a new run joins the canvas's timeline (H164)
        windowsRunsSeen(folder, c.turns.flatMap((t) => (t.windows ?? []).map((w) => w.id).filter((x): x is string => !!x)));
        // what the agent set up on the screen (desk verb `ui`): each new card is handed to the page once
        // the compliance tables of the conversation, before the view commands (an `analysis` command shows the newest)
        complianceSeen(folder, c.turns.flatMap((t) => t.compliance ?? []));
        uiCardsSeen(folder, c.turns.flatMap((t) => t.ui ?? []));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [folder]);

  useEffect(() => {
    setChat(null);
    void load();
  }, [folder, load]);
  useEffect(() => {
    if (!folder) return;
    const t = setInterval(() => void load(), running || sending ? FAST_MS : IDLE_MS);
    return () => clearInterval(t);
  }, [folder, load, running, sending]);

  const send = useCallback(
    async (text: string, context: CanvasContext) => {
      if (!folder) return false;
      setSending(true);
      try {
        await api.chatSend(folder, text, context);
        await load();
        return true;
      } catch (e) {
        say(e instanceof Error ? e.message : String(e), true);
        return false;
      } finally {
        setSending(false);
      }
    },
    [folder, load, say],
  );
  const act = useCallback(
    async (fn: () => Promise<unknown>) => {
      try {
        await fn();
      } catch (e) {
        say(e instanceof Error ? e.message : String(e), true);
      }
      await load();
    },
    [load, say],
  );

  // what the change cards under a reply need (ui/ChangeCards.tsx): the server's word on a card and the chat read again
  const changeDeps = useMemo<ApplyDeps>(
    () => ({ act: (f, id, a, words, de) => api.changeCard(f, id, a, words, de), settle: () => new Promise((r) => setTimeout(r, 600)), changed: load }),
    [load],
  );

  return {
    chat,
    changeDeps,
    say,
    error,
    running,
    sending,
    reload: load,
    send,
    stop: () => folder && act(() => api.chatStop(folder)),
    newConversation: () => folder && act(() => api.chatNew(folder)),
    choose: (card: string, key: string) => folder && act(() => api.optionChoose(folder, card, key)),
    /** Add on an archive card (the near duplicates the architect ticked), or Dismiss (AR34) */
    archiveConfirm: (card: string, near: string[]) => folder && act(() => api.archiveConfirm(folder, card, near)),
    archiveDismiss: (card: string) => folder && act(() => api.archiveDismiss(folder, card)),
    /** The architect's click on a card of a part of the studio (EXTEND.md 3.4, E0): an action it offers, or "not_now" */
    cardAct: (card: string, action: string) =>
      folder &&
      act(async () => {
        const r = await api.cardAct(folder, card, action);
        cardActed(folder, r);   // the windows layer takes the windows a card placed into the canvas's timeline (W4)
      }),
  };
}

export type ChatCtl = ReturnType<typeof useChat>;
