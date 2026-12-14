// SpatialTimber (home): the studio first, the five tools in the order of the design, and the operator's control panel
// on the right.
import { useCallback, useEffect, useState } from "react";
import { AppShell, ErrorNote } from "@spatialtimber/ui";
import type { AppName } from "@spatialtimber/ui";
import { ControlPanel, HomePath, LogView, SERVICE_NAME, warnText } from "./home";
import type { Computer, PanelActions, PanelApp, ToolState, ToolView, Warn } from "./home";
import "./home.css";

/** One app as GET /api/apps reports it (server/server.mjs, Launcher.list). */
type ApiApp = {
  name: AppName; title: string; url: string; port: number; service: boolean;
  state: "running" | "starting" | "loading" | "stopped" | "ended" | "error"; owner: "here" | "script" | "elsewhere" | null; busy: boolean;
  can_start: boolean; can_stop: boolean; can_restart: boolean; uses: AppName[]; used_by: AppName[];
  model: "loading" | "ready" | "failed" | null; activity: { busy?: boolean; text: string; progress?: number; queue?: number; since?: string } | null;
  workers: { name: string; pid?: number; state: string }[] | null; since: number | null; ended_at: number | null; note: string; error: string | null;
};

const TOOL: Record<ApiApp["state"], ToolState> = { running: "ready", starting: "starting", loading: "loading", stopped: "stopped", ended: "problem", error: "problem" };
const PANEL: Record<ApiApp["state"], PanelApp["state"]> = { running: "ready", starting: "starting", loading: "loading", stopped: "stopped", ended: "ended", error: "problem" };
const hhmm = (t: number | string) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

function usePoll<T>(url: string, everyMs: number, on = true) {
  const [data, setData] = useState<T | null>(null);
  const [down, setDown] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      setData(await r.json());
      setDown(false);
    } catch { setDown(true); }
  }, [url]);
  useEffect(() => {
    if (!on) return;
    load();
    const t = window.setInterval(load, everyMs);
    return () => window.clearInterval(t);
  }, [load, everyMs, on]);
  return { data, down, reload: load };
}

async function post(path: string, body: unknown = {}) {
  try {
    const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  } catch { return { status: 0, body: { error: "The launcher does not answer." } }; }
}

export function App() {
  const list = usePoll<{ apps: ApiApp[] }>("/api/apps", 2000);
  const computer = usePoll<Computer>("/api/computer", 4000);
  const [open, setOpen] = useState<AppName | null>(null);
  const [warn, setWarn] = useState<Warn | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [startingAll, setStartingAll] = useState(false);
  const [logFor, setLogFor] = useState<AppName | null>(null);
  const [check, setCheck] = useState<{ running: boolean; ok?: boolean; summary?: string; output?: string } | null>(null);
  const [showCheck, setShowCheck] = useState(false);
  const log = usePoll<{ file: string | null; lines: string[] }>(`/api/apps/${logFor ?? "none"}/log`, 2000, !!logFor);
  const apps = list.data?.apps ?? [];
  const by = (n: AppName) => apps.find((a) => a.name === n);

  const act = async (name: AppName, what: "start" | "stop" | "restart", confirm = false) => {
    setWarn(null);
    const r = await post(`/api/apps/${name}/${what}`, { confirm });
    if (r.status === 409 && r.body.needs_confirm && what !== "start") {
      setOpen(name);
      setWarn({ name, action: what, text: warnText(name, r.body.used_by ?? [], !!r.body.by_script, what) });
    } else if (r.status !== 200) setError(r.body.error ?? `Could not ${what} ${by(name)?.title ?? name}.`);
    list.reload();
  };

  const on: PanelActions = {
    toggle: (n) => { setOpen((o) => (o === n ? null : n)); setWarn(null); },
    act: (n, what) => act(n, what),
    log: (n) => { setShowCheck(false); setLogFor((l) => (l === n ? null : n)); },
    startAll: async () => {
      setStartingAll(true);
      const r = await post("/api/start-all");
      setStartingAll(false);
      const failed = Object.entries((r.body.results ?? {}) as Record<string, { ok: boolean; error?: string }>).filter(([, x]) => !x.ok);
      if (r.status !== 200) setError(r.body.error ?? "Start all did not work.");
      else if (failed.length) setError(failed.map(([, x]) => x.error).join(" "));
      list.reload();
    },
    confirm: () => { if (warn) act(warn.name, warn.action, true); },
    cancel: () => setWarn(null),
    setupCheck: async () => {
      setCheck({ running: true });
      const r = await post("/api/setup-check");
      setCheck({ running: false, ok: r.status === 200 && r.body.ok, summary: r.body.summary ?? r.body.error, output: r.body.output });
      setLogFor(null); setShowCheck(true);
    },
  };

  const tools: ToolView[] = apps.map((a) => ({
    name: a.name, state: TOOL[a.state], url: a.url,
    note: a.state === "loading" || a.state === "starting" ? a.activity?.text : undefined, progress: a.activity?.progress,
    uses: a.uses.filter((u) => by(u)).map((u) => ({ name: u, state: TOOL[by(u)!.state] })),
  }));
  const panel: PanelApp[] = apps.map((a) => ({
    name: a.name, state: PANEL[a.state], owner: a.owner, model: a.model, usedBy: a.used_by, uses: a.uses,
    activity: a.activity ? { text: a.activity.text, progress: a.activity.progress, queue: a.activity.queue, since: a.activity.since ? hhmm(a.activity.since) : undefined } : null,
    workers: a.workers, since: a.since ? hhmm(a.since) : undefined,
    note: a.state === "ended" && a.ended_at ? `Stopped unexpectedly at ${hhmm(a.ended_at)}` : a.note || undefined,
    canStart: a.can_start, canStop: a.can_stop, canRestart: a.can_restart, busy: a.busy,
  }));
  const ready = apps.filter((a) => a.state === "running").length;
  const logTitle = showCheck ? "Setup check" : logFor ? `Log · ${SERVICE_NAME[logFor] ?? by(logFor)?.title ?? logFor}` : "";
  const bottom = showCheck && check?.output ? <LogView lines={check.output.split(/\r?\n/)} /> : logFor ? <LogView lines={log.data?.lines ?? []} file={log.data?.file} /> : undefined;
  const close = <button className="st-btn st-btn--ghost st-btn--sm" onClick={() => { setLogFor(null); setShowCheck(false); }}>Close</button>;

  return (
    <AppShell app="home" grid={false} rightTitle="Control panel" rightBadge={apps.length ? `${ready}/${apps.length}` : undefined} rightWidth={400}
      right={<ControlPanel apps={panel} computer={computer.data} open={open} starting={startingAll} warn={warn} check={check} on={on} />}
      bottom={bottom} bottomTitle={logTitle} bottomCount={bottom ? close : undefined} bottomHeight={220}>
      {apps.length ? <HomePath tools={tools} onStart={(n) => act(n, "start")} /> : null}
      <div className="lh-notes">
        {list.down ? <ErrorNote title="The launcher's server does not answer" text="Start it with Start SpatialTimber in setup\buttons; this page fills in by itself." onRetry={list.reload} /> : null}
        {error ? <ErrorNote title="That did not work" text={error} onRetry={() => setError(null)} /> : null}
      </div>
    </AppShell>
  );
}
