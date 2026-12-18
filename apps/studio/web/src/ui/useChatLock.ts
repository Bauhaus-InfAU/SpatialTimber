// The chat's lock on the page (studio/chatLock.ts; server stc_studio/chatlock.py): what ui's header control needs
// (`lock`, undefined while no PIN is set) and whether the chat is on the canvas. The server is asked when the page
// opens, every few seconds after that (a restarted server is locked again) and whenever a route says "locked".
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LockButtonProps } from "@spatialtimber/ui";
import { ApiError, api } from "../api";
import { textsIn } from "@spatialtimber/ui/lang";
import { FRAME } from "../texts/frame";
import { LOCK_START, NO_LOCK, afterOpen, afterState, afterTick, afterUnlock, chatShown, lockOf, onLockRefused, pinOpen, setPinTyping, waitLeft } from "../studio/chatLock";
import type { LockView } from "../studio/chatLock";

const LOOK_MS = 5000;

export function useChatLock(say: (m: string, err?: boolean) => void): { shown: boolean; lock: LockButtonProps | undefined } {
  const [view, setView] = useState<LockView>(LOCK_START);
  const [now, setNow] = useState(() => Date.now());
  const sayRef = useRef(say);
  sayRef.current = say;

  const look = useCallback(async () => {
    try {
      const s = lockOf(await api.chatLockState());
      if (s) setView((v) => afterState(v, s, Date.now()));
    } catch (e) {
      // a server without the route has no lock; one that does not answer leaves the page as it is
      if (e instanceof ApiError && e.status === 404) setView((v) => afterState(v, NO_LOCK, Date.now()));
    }
  }, []);

  useEffect(() => {
    void look();
    const t = setInterval(() => void look(), LOOK_MS);
    const off = onLockRefused(() => void look());
    return () => {
      clearInterval(t);
      off();
    };
  }, [look]);

  // the wait counts down on the page; the server keeps the real one
  const waiting = view.state === "waiting";
  useEffect(() => {
    if (!waiting) return;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      setView((v) => afterTick(v, t));
    };
    tick();
    const t = setInterval(tick, 250);
    return () => clearInterval(t);
  }, [waiting]);

  const typing = pinOpen(view);
  useEffect(() => {
    setPinTyping(typing);
    return () => setPinTyping(false);
  }, [typing]);

  const onOpen = useCallback(() => {
    setView((v) => afterOpen(v, Date.now()));
    void look();      // a wait the server still counts shows at once
  }, [look]);
  const onCancel = useCallback(() => setView((v) => (pinOpen(v) ? { ...v, state: "locked" } : v)), []);
  const onSubmit = useCallback((pin: string) => {
    setView((v) => (pinOpen(v) ? { ...v, state: "checking" } : v));
    api.chatUnlock(pin).then(
      (r) => setView((v) => afterUnlock(v, r, Date.now())),
      () => {
        setView((v) => (v.state === "checking" ? { ...v, state: "entering" } : v));
        sayRef.current(textsIn(FRAME).lockNoAnswer, true);
      },
    );
  }, []);
  const onLock = useCallback(() => {
    setView((v) => (v.known && v.set ? { ...v, state: "locked", until: 0 } : v));      // off the canvas at once
    api.chatLock().then(
      (r) => {
        const s = lockOf(r);
        if (s) setView((v) => afterState(v, s, Date.now()));
      },
      () => {
        sayRef.current(textsIn(FRAME).lockNotLocked, true);
        void look();
      },
    );
  }, [look]);

  const wait = waiting ? waitLeft(view, now) : 0;
  const set = view.known && view.set;
  const lock = useMemo<LockButtonProps | undefined>(
    () => (set ? { state: view.state, wait, onOpen, onSubmit, onCancel, onLock } : undefined),
    [set, view.state, wait, onOpen, onSubmit, onCancel, onLock],
  );
  return { shown: chatShown(view), lock };
}
