/** @jsxRuntime automatic */
// The jobs panel under the chat (AP12, AP19): one row per confirmed job with its agent, time, what it is doing now and
// its cost as API calls (tokens while a step works; the cost comes with the step's end), its place in the queue, Stop; a
// job whose agent asked the architect shows "waiting for you" with its question and the time it waited, apart from the working
// time. A click opens the sheet. Folds to one line by its header, which counts the tasks waiting for the architect, working,
// waiting and ended (open or closed; the right panel keeps it open or closed, H101); "Agents at once" is the panel's one
// setting. In the open chat window the panel is a column beside the chat (`place`, studio/talkWindow.ts) that folds to a
// narrow strip with the counts, what runs first. The architect's own interior edits (kind edit, WP3) are left out: they are designs, not work.
import { Fragment, useEffect, useState } from "react";
import { useTexts } from "@spatialtimber/ui/lang";
import { JOBS } from "../texts/jobs";
import { useSaid } from "../texts/server";
import { usageNote } from "../design/model";
import { isActive, jobRow, panelJobs, withoutEdits } from "../studio/jobs";
import { endedCounts, taskCounts } from "../studio/panel";
import type { TasksPlace } from "../studio/talkWindow";
import { useSettings } from "./useSettings";
import { Icon } from "./Header";
import type { JobsCtl } from "./useJobs";

export function JobsPanel({ j, sheet, onOpenSheet, place, ...fold }: { j: JobsCtl; sheet: string | null; onOpenSheet: (id: string) => void; open?: boolean; onToggle?: () => void; /** beside the chat in its open window; else the panel folds to its header */ place?: TasksPlace }) {
  const S = useSettings();
  const t = useTexts(JOBS);
  useSaid();      // the server's sentences of a row (studio/jobs.ts `jobRow`) in the language shown, once their tables are in
  const list = withoutEdits(panelJobs(j.jobs));
  const active = list.filter((x) => isActive(x.state));
  // open or closed as the right panel keeps it (H101), else by itself (open at first)
  const [own, setOwn] = useState(true);
  const open = place ? place !== "strip" : fold.open ?? own;
  const toggle = fold.onToggle ?? (() => setOwn((x) => !x));
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active.length) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active.length]);
  const { asking, working, waiting, ended } = taskCounts(list);
  const q = j.queue;
  if (!list.length && !j.error) return null;
  if (place === "strip") {
    const e = endedCounts(list);
    const counts = [
      asking > 0 && t.nAsking(asking),
      working > 0 && t.nWorking(working),
      waiting > 0 && t.nWaiting(waiting),
      e.failed > 0 && t.nFailed(e.failed),
      e.stopped > 0 && t.nStopped(e.stopped),
      e.done > 0 && t.nDone(e.done),
    ].filter(Boolean);
    const name = t.tasksName(S.names.tasks);
    return (
      <section className={`sn-jobs at-strip${asking + working > 0 ? " busy" : ""}`} aria-label={name}>
        <button type="button" className="sn-jobs-strip" onClick={toggle} aria-expanded={false} aria-label={`${t.openTasks(S.names.tasks)}: ${counts.join(", ")}`} title={[t.openTasks(S.names.tasks), counts.join(" · "), j.error].filter(Boolean).join("\n")}>
          <Icon name="prev" />
          <span className="t"><b>{name}</b>{counts.map((c) => ` · ${c}`).join("")}</span>
        </button>
      </section>
    );
  }
  return (
    <section className={`sn-jobs${open ? " open" : ""}${place ? ` at-${place}` : ""}`} aria-label={t.tasksName(S.names.tasks)}>
      <header className="sn-jobs-head">
        <button type="button" className="sn-jobs-toggle" onClick={toggle} aria-expanded={open} title={place ? t.foldTasksStrip(S.names.tasks) : open ? t.foldTasks(S.names.tasks) : t.openTasks(S.names.tasks)}>
          <span className="sd-eyebrow">{t.tasksName(S.names.tasks)}</span>
          <span className="bc-sub">
            {[
              asking > 0 && <>{t.nAsking(asking)}</>,
              working > 0 && <><span className="bp-pulse" /> {t.nWorking(working)}</>,
              waiting > 0 && <>{t.nWaiting(waiting)}</>,
              ended > 0 && <>{t.nEnded(ended)}</>,
            ]
              .filter(Boolean)
              .map((x, i) => (
                <Fragment key={i}>
                  {i > 0 && " · "}
                  {x}
                </Fragment>
              ))}
          </span>
          {place ? <span className="sn-fold"><Icon name="next" /></span> : <span className={`sn-fold${open ? " on" : ""}`}><Icon name="chevron" /></span>}
        </button>
        {open && q && (
          <span className="sn-limit" title={t.limitTitle}>
            {t.agentsAtOnce}
            <span className="sd-stepper sm">
              <button aria-label={t.fewerAgents} disabled={q.limit <= 1 || j.busy === "limit"} onClick={() => void j.setLimit(q.limit - 1)}>−</button>
              <span className="val">{q.limit}</span>
              <button aria-label={t.moreAgents} disabled={q.limit >= 12 || j.busy === "limit"} onClick={() => void j.setLimit(q.limit + 1)}>+</button>
            </span>
          </span>
        )}
      </header>
      {open && (
        <ol className="sn-jobs-list st-scroll">
          {list.map((job) => {
            const r = jobRow(job, now);
            return (
              <li key={job.id} className={`sn-row s-${job.state}${sheet === job.id ? " on" : ""}`}>
                <button type="button" className="sn-row-main" onClick={() => onOpenSheet(job.id)} title={t.openSheetOf(r.title, S.names.sheet)}>
                  <span className="sn-row-top">
                    <span className="sn-job-id">{r.id}</span>
                    <span className="sn-kind">{r.kind}</span>
                    <span className="sn-row-apts">{r.apartments}</span>
                    <span className={`sn-state s-${r.stateClass ?? r.state}`}>{r.stateLabel}</span>
                  </span>
                  <span className="sn-row-mid">
                    <span className="sn-row-agent">{r.agent}</span>
                    {r.time && <span className="num" title={t.timeWorked}>{r.time}</span>}
                    {r.waited && <span className="sn-row-wait" title={t.timeWaited}>{r.waited}</span>}
                    {r.money && <span className="num sn-money" title={r.state === "done" ? usageNote(S.names.task) : r.moneyTitle}>{r.money}</span>}
                    {r.queue && <span className="sn-queue">{r.queue}</span>}
                  </span>
                  {r.activity && <span className={`sn-row-act${r.state === "failed" ? " err" : ""}`}>{r.activity}</span>}
                </button>
                {r.canStop && (
                  <button type="button" className="sn-stop" onClick={() => void j.stop(job.id)} disabled={j.busy === job.id} title={t.stopOwn(job.id)}>
                    <Icon name="stop" />
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {j.error && <div className="st-alert st-alert--warning">{j.error}</div>}
    </section>
  );
}
