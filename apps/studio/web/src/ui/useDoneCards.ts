// The messages of the tasks that end while the page is open (studio/doneCards.ts): each task once, its facts read from
// its sheet, and how many the closed chat holds unread. They live in the page alone: a reload starts without any, and
// so does another project (the tasks that had their message keep having had it).
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { JobView } from "../studio/contract";
import { factsOf, needsSheet, newlyDone, unreadAfter } from "../studio/doneCards";
import type { DoneCard, DoneFacts } from "../studio/doneCards";
import { normSheet } from "../studio/normalize";

const NONE: DoneCard[] = [];

export function useDoneCards(folder: string | null, open: boolean) {
  const [cards, setCards] = useState<DoneCard[]>(NONE);
  const [unread, setUnread] = useState(0);
  const had = useRef(new Map<string, Set<string>>());
  const folderRef = useRef(folder);
  folderRef.current = folder;
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    setCards(NONE);
    setUnread(0);
  }, [folder]);
  useEffect(() => {
    if (open) setUnread(0);
  }, [open]);

  /** The jobs that ended (ui/useJobs.ts `onEnded`: seen not ended before, ended now). */
  const add = useCallback(async (ended: JobView[]) => {
    const of = folderRef.current;
    if (!of) return;
    const mine = had.current.get(of) ?? new Set<string>();
    had.current.set(of, mine);
    const fresh = newlyDone(ended, mine);
    for (const j of fresh) mine.add(j.id);
    await Promise.all(
      fresh.map(async (job) => {
        let facts: DoneFacts | null = null;
        if (needsSheet(job)) {
          try {
            facts = factsOf(normSheet(await api.jobSheet(of, job.id), of));
          } catch {
            /* the card says what the list of tasks knows */
          }
        }
        if (folderRef.current !== of) return;
        setCards((c) => [...c, { job, facts }]);
        setUnread((n) => unreadAfter(n, 1, openRef.current));
      }),
    );
  }, []);
  return { cards, unread, add };
}
