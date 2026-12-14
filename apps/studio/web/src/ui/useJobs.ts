// Jobs (AP11, AP12, AP19): read every 1.5 s while one waits or works, else every 5 s; confirm with the agent chosen
// (Codex asks a second time, DP11), dismiss, stop, answer the question a job's agent asked, the number of agents at
// once. A job that ends tells the page (designs and comments are read again).
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "../api";
import type { JobsAnswer, JobView, WindowsOption } from "../studio/contract";
import { confirmRequest, isActive, isEnded } from "../studio/jobs";
import type { AgentChoice } from "../studio/jobs";

const FAST_MS = 1500;
/** H370: one empty list while the first answer is awaited (a new [] each render made every follower read again) */
const NO_JOBS: JobView[] = [];
const NO_AGENTS: JobsAnswer["agents"] = [];
const IDLE_MS = 5000;

export function useJobs(folder: string | null, say: (m: string, err?: boolean) => void, onEnded: (jobs: JobView[]) => void) {
  const [data, setData] = useState<JobsAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /** a Codex job waiting for the second yes: job id and the choice */
  const [ask, setAsk] = useState<{ job: string; choice: AgentChoice } | null>(null);
  const states = useRef<Record<string, string>>({});
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  const folderRef = useRef(folder);
  folderRef.current = folder;

  const load = useCallback(async () => {
    if (!folder) return;
    try {
      const d = await api.jobs(folder);
      if (folderRef.current !== folder) return;
      const ended = d.jobs.filter((j) => isEnded(j.state) && states.current[j.id] !== undefined && !isEnded(states.current[j.id] as JobView["state"]));
      states.current = Object.fromEntries(d.jobs.map((j) => [j.id, j.state]));
      setData(d);
      setError(null);
      if (ended.length) onEndedRef.current(ended);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [folder]);

  useEffect(() => {
    setData(null);
    states.current = {};
    void load();
  }, [folder, load]);
  const live = !!data?.jobs.some((j) => isActive(j.state));
  useEffect(() => {
    if (!folder) return;
    const t = setInterval(() => void load(), live ? FAST_MS : IDLE_MS);
    return () => clearInterval(t);
  }, [folder, live, load]);

  const confirm = useCallback(
    async (job: JobView, choice: AgentChoice, secondYes = false) => {
      if (!folder) return;
      const r = confirmRequest(job, choice, secondYes);
      if (r.ask) {
        setAsk({ job: job.id, choice });
        return;
      }
      setBusy(job.id);
      try {
        await api.jobConfirm(folder, r.body.job, r.body.agent, r.body.model, r.body.confirm, r.body.effort);
        setAsk(null);
      } catch (e) {
        if (e instanceof ApiError && e.status === 409 && e.data.needs_confirmation) setAsk({ job: job.id, choice });
        else say(e instanceof Error ? e.message : String(e), true);
      } finally {
        setBusy(null);
      }
      await load();
    },
    [folder, load, say],
  );

  const act = useCallback(
    async (id: string, fn: () => Promise<unknown>) => {
      setBusy(id);
      try {
        await fn();
      } catch (e) {
        say(e instanceof Error ? e.message : String(e), true);
      } finally {
        setBusy(null);
      }
      await load();
    },
    [load, say],
  );

  return {
    data,
    jobs: data?.jobs ?? NO_JOBS,
    agents: data?.agents ?? NO_AGENTS,
    queue: data?.queue ?? null,
    error,
    busy,
    ask,
    cancelAsk: () => setAsk(null),
    reload: load,
    confirm,
    setWindows: (id: string, w: WindowsOption) => folder && act(id, () => api.jobWindows(folder, id, w)),
    dismiss: (id: string) => folder && act(id, () => api.jobDismiss(folder, id)),
    stop: (id: string) => folder && act(id, () => api.jobStop(folder, id)),
    answer: (id: string, key: string | null, text: string | null) => folder && act(id, () => api.jobAnswer(folder, id, key, text)),
    setLimit: (n: number) => act("limit", () => api.jobLimit(n)),
  };
}

export type JobsCtl = ReturnType<typeof useJobs>;
