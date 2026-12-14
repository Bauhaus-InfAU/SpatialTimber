// The home page's parts, without data fetching: the live page (App.tsx) and the proposal boards (mock/boards.tsx)
// render the same components. Names and one-liners come from APPS in @spatialtimber/ui, never written here.
import { useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";
import { APPS, Icon, PROJECT, Section } from "@spatialtimber/ui";
import { LineIcon } from "./lineicons";
import type { AppName } from "@spatialtimber/ui";

/** What a visitor sees of a tool: ready to open, starting, loading its model (a model service), not running, or a problem. */
export type ToolState = "ready" | "starting" | "loading" | "stopped" | "problem";
/** `uses`: the model services the tool calls (app.json `uses`), each with its own state. */
export type ToolView = { name: AppName; state: ToolState; url: string; progress?: number; note?: ReactNode; uses?: { name: AppName; state: ToolState }[] };

/** The five tools in the order of the design, each with the step of the studio it stands for (proposal wording). */
export const TOOL_ORDER: { name: AppName; step: string }[] = [
  { name: "mix", step: "Floor" },
  { name: "archive", step: "Apartments, from the pool" },
  { name: "layout", step: "Apartments, generated" },
  { name: "furnisher", step: "Furniture" },
  { name: "structure", step: "Structure" },
];

const STATE_TEXT: Record<ToolState, string> = { ready: "Open", starting: "Starting", loading: "Loading the model", stopped: "Not running", problem: "Not available" };
const USE_TEXT: Record<ToolState, string> = { ready: "ready", starting: "starting", loading: "loading", stopped: "not running", problem: "not available" };

/** The model services a tool calls, in one quiet line: a visitor sees why a tool waits for another. */
function Uses({ uses }: { uses: { name: AppName; state: ToolState }[] }) {
  return (
    <span className="lh-uses">
      <span>Uses</span>
      {uses.map((u) => <span key={u.name} className="lh-use" data-state={u.state}><i />{APPS[u.name].title}{u.state === "ready" ? null : <em> · {USE_TEXT[u.state]}</em>}</span>)}
    </span>
  );
}

function StateLine({ tool }: { tool: ToolView }) {
  if (tool.state === "ready") return <span className="lh-state" data-state="ready">{STATE_TEXT.ready}<Icon name="next" /></span>;
  return (
    <span className="lh-state" data-state={tool.state}>
      <span>{STATE_TEXT[tool.state]}{tool.note ? <em> · {tool.note}</em> : null}</span>
      {tool.state === "starting" || tool.state === "loading" ? <span className="lh-bar" data-unknown={tool.progress === undefined ? "" : undefined}><i style={tool.progress === undefined ? undefined : { width: `${Math.round(tool.progress * 100)}%` }} /></span> : null}
    </span>
  );
}

/** One tool: the whole tile opens it when it is ready; a tool that is not running starts on a click (`onStart`: the
 *  apps start one by one, each on its own click); otherwise it shows what is happening. */
/** `icon` draws another icon in place of the line icon (proposal boards only). */
export type IconFn = (n: AppName, animated: boolean) => ReactNode;

export function ToolTile({ tool, step, size = "tool", hover = false, onStart, icon }: { tool: ToolView; step?: string; size?: "tool" | "hero"; hover?: boolean; onStart?: (n: AppName) => void; icon?: IconFn }) {
  const a = APPS[tool.name];
  const startable = !!onStart && (tool.state === "stopped" || tool.state === "problem");
  // The icon plays its loop only while the pointer is on the tile or it has the focus: both
  // versions are in the page and CSS shows one (home.css, .lh-glyph); `hover` shows the moving one on the boards.
  const body = (
    <>
      <span className="lh-glyph" data-hover={hover ? "" : undefined}>{icon ? <>{icon(tool.name, false)}{icon(tool.name, true)}</> : <><LineIcon name={tool.name} play={false} /><LineIcon name={tool.name} play anim /></>}</span>
      <span className="lh-tile-text">
        {step ? <span className="lh-step">{step}</span> : null}
        <span className="lh-name">{a.title}</span>
        <span className="lh-line">{a.line}</span>
        {tool.uses && tool.uses.length ? <Uses uses={tool.uses} /> : null}
      </span>
      {startable ? <span className="lh-state" data-state="startable">{tool.state === "problem" ? "Not available · start again" : "Start"}<Icon name="play" /></span> : <StateLine tool={tool} />}
    </>
  );
  const cls = "lh-tile" + (size === "hero" ? " lh-tile--hero" : "");
  if (tool.state === "ready") return <a className={cls} data-state="ready" data-hover={hover ? "" : undefined} href={tool.url}>{body}</a>;
  if (startable) return <button type="button" className={cls} data-state={tool.state} data-startable="" onClick={() => onStart!(tool.name)}>{body}</button>;
  return <div className={cls} data-state={tool.state}>{body}</div>;
}

/** The home page's block: about 1040 px wide, centered, and shrunk as one piece (never stretched) when the window is
 *  smaller. The scale
 *  is a transform, so it never changes the layout it is measured from. */
function Page({ children }: { children: ReactNode }) {
  const home = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const h = home.current, p = page.current;
    if (!h || !p || typeof ResizeObserver === "undefined") return;
    const fit = () => {
      const W = h.clientWidth, H = h.clientHeight;
      const mx = Math.min(96, Math.max(16, W * 0.05)), my = Math.min(64, Math.max(16, H * 0.05));
      const s = Math.min(1, (W - 2 * mx) / p.offsetWidth, (H - 2 * my) / p.offsetHeight);
      p.style.setProperty("--lh-fit", String(Math.max(0.3, s)));
    };
    const ro = new ResizeObserver(fit);
    ro.observe(h); ro.observe(p); fit();
    return () => ro.disconnect();
  }, []);
  return <div className="lh-home" ref={home}><div className="lh-page" ref={page}>{children}</div></div>;
}

/** The project in a few lines: the facts of PROJECT, nothing else. */
export function Intro() {
  return (
    <header className="lh-intro">
      <div>
        <span className="st-label st-label--dot">Zukunft Bau research project · {PROJECT.duration}</span>
        <h1>{PROJECT.title}</h1>
      </div>
      <p>{PROJECT.line}</p>
    </header>
  );
}

/** Layout A (proposed): the studio first and large, the five tools below it in the order of the design. */
export function HomePath({ tools, hover, onStart, icon }: { tools: ToolView[]; hover?: AppName; onStart?: (n: AppName) => void; icon?: IconFn }) {
  const by = (n: AppName) => tools.find((t) => t.name === n)!;
  return (
    <Page>
      <Intro />
      <ToolTile tool={by("studio")} size="hero" hover={hover === "studio"} onStart={onStart} icon={icon} />
      <div className="lh-row-head"><span className="st-label">The tools inside the studio, each on its own</span><span className="lh-rule" /></div>
      <div className="lh-tools">
        {TOOL_ORDER.map((t) => <ToolTile key={t.name} tool={by(t.name)} step={t.step} hover={hover === t.name} onStart={onStart} icon={icon} />)}
      </div>
    </Page>
  );
}

/** Layout B: six equal tiles, the studio one among six. */
export function HomeGrid({ tools }: { tools: ToolView[] }) {
  const order: AppName[] = ["studio", ...TOOL_ORDER.map((t) => t.name)];
  return (
    <Page>
      <Intro />
      <div className="lh-grid">{order.map((n) => <ToolTile key={n} tool={tools.find((t) => t.name === n)!} />)}</div>
    </Page>
  );
}

// ---- The control panel (the right panel; folded, a visitor sees only the tiles) ------------------------------------
// What it shows: the two model
// services and the apps, each with its state, what it is doing (`activity`), its background workers and log; the computer.

export type Card = { name: string; used_mib: number; total_mib: number; util_pct: number };
/** One server as the panel sees it. `owner`: started by this page (it can stop it), by its own script through app.json
 *  `stop` (stopped on the operator's click with a confirm), or elsewhere (a session or a script: shown as normal, no Stop).
 *  `canStart`, `canStop`, `canRestart` come from the launcher's server; left out (boards) they follow the state. */
export type PanelApp = {
  name: AppName; state: ToolState | "ended"; owner: "here" | "script" | "elsewhere" | null;
  model?: "loading" | "ready" | "failed" | null; modelNote?: ReactNode; usedBy?: AppName[]; uses?: AppName[];
  activity?: { text: string; progress?: number; queue?: number | string; since?: string } | null;
  workers?: { name: string; state: string }[] | null; since?: string; note?: ReactNode;
  canStart?: boolean; canStop?: boolean; canRestart?: boolean; busy?: boolean;
};
/** The computer as the launcher's server measures it (GET /api/computer). */
export type Computer = {
  cards: Card[] | null; cpu_pct: number | null; ram_used_gb: number; ram_total_gb: number;
  disk: { free_gb: number; total_gb: number; drive: string } | null;
  network: "offline" | "online"; network_note?: string; public_access: boolean;
};
/** A stop or restart that waits for the operator's word, shown under that server, not in a browser dialog. */
export type Warn = { name: AppName; action: "stop" | "restart"; text: ReactNode };
/** What the panel's buttons do; left out on a board. */
export type PanelActions = {
  toggle: (n: AppName) => void; act: (n: AppName, what: "start" | "stop" | "restart") => void; log: (n: AppName) => void;
  startAll: () => void; confirm: () => void; cancel: () => void; setupCheck: () => void;
};

export const SERVICE_NAME: Partial<Record<AppName, string>> = { layout: "Layout model", structure: "Structure model" };
const panelTitle = (n: AppName) => SERVICE_NAME[n] ?? APPS[n].title;
const ROW_TEXT: Record<PanelApp["state"], string> = { ready: "Running", starting: "Starting", loading: "Loading the model", stopped: "Not running", problem: "Not available", ended: "Stopped unexpectedly" };

/** The confirmation text for a stop or restart (who uses it; a stop by the app's own script). */
export function warnText(n: AppName, usedBy: AppName[], byScript: boolean, action: "stop" | "restart"): ReactNode {
  const parts: string[] = [];
  if (usedBy.length) parts.push(`${usedBy.map((u) => APPS[u].title).join(" and ")} ${usedBy.length > 1 ? "use" : "uses"} it and will show "not available" until it runs again${n === "layout" ? " (loading the model again takes about a minute)" : ""}.`);
  if (byScript) parts.push(`It was started by its own script; this runs its stop script${action === "restart" ? " and then its start script" : ""}.`);
  return parts.join(" ");
}

function rowLine(a: PanelApp): ReactNode {
  if (a.activity) return a.activity.text;
  if (a.note) return a.note;
  if (a.state === "ready" && a.owner === "elsewhere") return "Running, started elsewhere";
  return ROW_TEXT[a.state];
}

function can(a: PanelApp) {
  const live = a.state === "ready" || a.state === "loading" || a.state === "starting" || a.state === "problem";
  return {
    start: a.canStart ?? a.state === "stopped",
    stop: a.canStop ?? (live && a.owner !== "elsewhere" && a.owner !== null),
    restart: a.canRestart ?? (a.state === "ended" || (live && a.owner !== "elsewhere" && a.owner !== null)),
  };
}

function Row({ a, open, warn, on }: { a: PanelApp; open: boolean; warn?: Warn; on?: PanelActions }) {
  return (
    <li data-state={a.state} data-open={open ? "" : undefined}>
      <button className="lh-row" aria-expanded={open} onClick={on ? () => on.toggle(a.name) : undefined}>
        <span className="lh-dot" />
        <span className="lh-m-name">{panelTitle(a.name)}<em>{rowLine(a)}</em></span>
        {a.activity?.progress !== undefined ? <span className="lh-row-pct">{Math.round(a.activity.progress * 100)} %</span> : null}
        <Icon name="chevron" />
      </button>
      {open ? <Detail a={a} warn={warn?.name === a.name ? warn : undefined} on={on} /> : null}
    </li>
  );
}

/** The selected server: what it is doing, what it uses or serves, its workers, and what the operator can do with it. */
function Detail({ a, warn, on }: { a: PanelApp; warn?: Warn; on?: PanelActions }) {
  const facts: [string, ReactNode][] = [];
  if (SERVICE_NAME[a.name]) facts.push(["Page", APPS[a.name].title]);
  if (a.model) facts.push(["Model", <>{a.model}{a.modelNote ? <> · {a.modelNote}</> : null}</>]);
  if (a.usedBy?.length) facts.push(["Used by", a.usedBy.map((n) => APPS[n].title).join(", ")]);
  if (a.uses?.length) facts.push(["Uses", a.uses.map(panelTitle).join(", ")]);
  if (a.activity?.queue !== undefined) facts.push(["Queue", a.activity.queue]);
  if (a.workers?.length) facts.push(["Workers", a.workers.map((w) => `${w.name} ${w.state}`).join(" · ")]);
  if (a.since) facts.push(["Running since", a.since]);
  if (a.owner) facts.push(["Started", a.owner === "here" ? "from this page" : a.owner === "script" ? "by its start script" : "elsewhere (a session or a script)"]);
  const c = can(a), busy = !!a.busy || !!warn;
  const act = (what: "start" | "stop" | "restart") => (on ? () => on.act(a.name, what) : undefined);
  return (
    <div className="lh-detail">
      {a.activity ? (
        <div className="lh-activity">
          <span>{a.activity.text}{a.activity.since ? <em> · since {a.activity.since}</em> : null}</span>
          <span className="lh-bar" data-unknown={a.activity.progress === undefined ? "" : undefined}><i style={a.activity.progress === undefined ? undefined : { width: `${Math.round(a.activity.progress * 100)}%` }} /></span>
        </div>
      ) : null}
      {facts.length ? <dl className="lh-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : null}
      <div className="lh-actions">
        {c.start ? <button className="st-btn st-btn--primary st-btn--sm" disabled={busy} onClick={act("start")}><Icon name="play" />Start</button> : null}
        {c.restart ? <button className={"st-btn st-btn--sm " + (a.state === "ended" ? "st-btn--primary" : "st-btn--secondary")} disabled={busy} onClick={act("restart")}><Icon name="refresh" />Restart</button> : null}
        {c.stop ? <button className="st-btn st-btn--ghost st-btn--sm" disabled={busy} onClick={act("stop")}>Stop</button> : null}
        {!c.start && !c.restart && !c.stop && a.owner === "elsewhere" ? <span className="lh-m-quiet">Started elsewhere: stop it where it was started.</span> : null}
        {!c.start && !c.restart && !c.stop && a.note ? <span className="lh-m-quiet">{a.note}</span> : null}
        <span style={{ flex: 1 }} />
        <button className="st-btn st-btn--ghost st-btn--sm" onClick={on ? () => on.log(a.name) : undefined}>Show log</button>
      </div>
      {warn ? (
        <div className="lh-warn" role="alert">
          <b>{warn.action === "stop" ? "Stop" : "Restart"} the {panelTitle(warn.name)}?</b>
          <span>{warn.text}</span>
          <span className="lh-actions">
            <button className="st-btn st-btn--primary st-btn--sm" onClick={on?.confirm}>{warn.action === "stop" ? "Stop anyway" : "Restart anyway"}</button>
            <button className="st-btn st-btn--ghost st-btn--sm" onClick={on?.cancel}>Keep it running</button>
          </span>
        </div>
      ) : null}
    </div>
  );
}

function Meter({ label, value, share, warn }: { label: string; value: ReactNode; share?: number; warn?: boolean }) {
  return (
    <div className="lh-meter" data-warn={warn ? "" : undefined}>
      <span className="lh-meter-head"><span>{label}</span><b>{value}</b></span>
      {share !== undefined ? <span className="lh-gpu-bar"><i style={{ width: `${Math.min(100, Math.max(0, share * 100)).toFixed(1)}%` }} /></span> : null}
    </div>
  );
}

/** The control panel. `open`: the server whose detail is shown. `warn`: a stop or restart waiting for the operator's word.
 *  `check`: the setup check, running or its last line. `on`: the buttons (left out on a board). */
export function ControlPanel({ apps, computer, open, starting, warn, check, on }: {
  apps: PanelApp[]; computer: Computer | null; open?: AppName | null; starting?: boolean; warn?: Warn | null;
  check?: { running: boolean; ok?: boolean; summary?: string } | null; on?: PanelActions;
}) {
  const services = apps.filter((a) => SERVICE_NAME[a.name]);
  const others = apps.filter((a) => !SERVICE_NAME[a.name]);
  const ready = apps.filter((a) => a.state === "ready").length;
  const c = computer, card = c?.cards?.[0];
  const holding = services.filter((s) => s.model === "ready" || s.model === "loading").map((s) => SERVICE_NAME[s.name]).join(" and ");
  const row = (a: PanelApp) => <Row key={a.name} a={a} open={open === a.name} warn={warn ?? undefined} on={on} />;
  return (
    <>
      <Section title="Start" tag={`${ready} of ${apps.length} running`}>
        <div className="lh-actions lh-actions--top">
          <button className="st-btn st-btn--primary" disabled={starting} onClick={on?.startAll}><Icon name="play" />{starting ? "Starting all" : "Start all"}</button>
        </div>
        <span className="lh-m-quiet">The model services start with this page. Start all starts every app that is not running; a tile that is not running starts on a click. Nothing restarts by itself.</span>
      </Section>
      <Section title="Model services"><ul className="lh-machine">{services.map(row)}</ul></Section>
      <Section title="Apps"><ul className="lh-machine">{others.map(row)}</ul></Section>
      <Section title="Computer">
        {c ? (
          <div className="lh-meters">
            {card ? <Meter label="Graphics card" value={`${(card.used_mib / 1024).toFixed(1)} of ${(card.total_mib / 1024).toFixed(1)} GB · ${card.util_pct} % busy`} share={card.used_mib / card.total_mib} /> : <Meter label="Graphics card" value="not found" />}
            {holding ? <span className="lh-m-quiet">Holding a model: {holding}</span> : null}
            {c.cpu_pct !== null ? <Meter label="Processor" value={`${c.cpu_pct} %`} share={c.cpu_pct / 100} /> : null}
            <Meter label="Memory" value={`${c.ram_used_gb.toFixed(1)} of ${c.ram_total_gb.toFixed(1)} GB`} share={c.ram_used_gb / c.ram_total_gb} />
            {c.disk ? <Meter label={`Disk ${c.disk.drive}`} value={`${Math.round(c.disk.free_gb)} GB free${c.disk.free_gb < 20 ? ": below 20 GB" : ""}`} share={1 - c.disk.free_gb / c.disk.total_gb} warn={c.disk.free_gb < 20} /> : null}
            <Meter label="Network" value={c.network === "offline" ? "Offline" : `Online${c.network_note ? ` · ${c.network_note}` : ""}`} />
            <Meter label="Public access" value={c.public_access ? "On: the machine answers from outside" : "Off"} warn={c.public_access} />
          </div>
        ) : <span className="lh-m-quiet">Measuring ...</span>}
        <div className="lh-actions">
          <button className="st-btn st-btn--ghost st-btn--sm" disabled={check?.running} onClick={on?.setupCheck}>{check?.running ? "Checking ..." : "Run the setup check"}</button>
          {check && !check.running && check.summary ? <span className="lh-m-quiet" data-warn={check.ok === false ? "" : undefined}>{check.summary}</span> : null}
        </div>
      </Section>
    </>
  );
}

/** The log of the selected server, last lines only, in the bottom panel; opened by the operator's click, never by itself. */
export function LogView({ lines, file }: { lines: string[]; file?: string | null }) {
  return <pre className="lh-log">{lines.length ? lines.join("\n") : file === null ? "No log for this server yet." : ""}</pre>;
}
