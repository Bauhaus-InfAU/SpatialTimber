// The open job sheet (AP12): read when opened, again while the job waits or works (every 3 s) and when its state
// changes in the jobs panel; accept per plan, all, or brief lines.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { JobSheet, JobState } from "../studio/contract";
import { isActive } from "../studio/jobs";
import { normSheet } from "../studio/normalize";
import { settingsNow } from "../studio/settings";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { JOBS } from "../texts/jobs";
import { saidError } from "../texts/server";

export function useSheet(folder: string | null, job: string | null, state: JobState | null, say: (m: string, err?: boolean) => void) {
  const [sheet, setSheet] = useState<JobSheet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cur = useRef<string | null>(null);
  cur.current = job;

  const load = useCallback(async () => {
    if (!folder || !job) return;
    try {
      const s = normSheet(await api.jobSheet(folder, job), folder);
      if (cur.current === job) {
        setSheet(s);
        setError(null);
      }
    } catch (e) {
      if (cur.current === job) setError(saidError(e));
    }
  }, [folder, job]);

  useEffect(() => {
    setSheet(null);
    setError(null);
    void load();
  }, [load]);
  // the job's state moved on (from the jobs panel): read again
  useEffect(() => {
    if (state) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  useEffect(() => {
    if (!state || !isActive(state)) return;
    const t = setInterval(() => void load(), 3000);
    return () => clearInterval(t);
  }, [load, state]);

  const acceptBrief = useCallback(
    async (lines: string[] | "all") => {
      if (!folder || !job) return;
      try {
        const r = await api.acceptBrief(folder, job, lines);
        const n = Array.isArray(r.applied) ? r.applied.length : 0;
        const c = Array.isArray(r.conflicts) ? r.conflicts.length : 0;
        say(textsIn(JOBS).linesApplied(n, c, settingsNow().names.knowledge), c > 0);
      } catch (e) {
        say(saidError(e), true);
      }
      await load();
    },
    [folder, job, load, say],
  );

  const answer = useCallback(
    async (key: string | null, text: string | null) => {
      if (!folder || !job) return;
      try {
        await api.jobAnswer(folder, job, key, text);
        say(textsIn(JOBS).answerSent);
      } catch (e) {
        say(saidError(e), true);
      }
      await load();
    },
    [folder, job, load, say],
  );

  return { sheet, error, reload: load, acceptBrief, answer, folder };
}

export type SheetCtl = ReturnType<typeof useSheet>;
