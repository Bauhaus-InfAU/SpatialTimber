// The home page's parts, without data fetching (the live page, App.tsx, fetches). Names and one-liners come from APPS
// in @spatialtimber/ui, never written here; every other word is in texts.ts, in English and German.
import { useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";
import { APPS, Glyph, Icon, PROJECT, Section, appLine, useLang, useNumbers, useTexts, withLang } from "@spatialtimber/ui";
import type { AppName, Texts } from "@spatialtimber/ui";
import { T } from "./texts";

type Words = Texts<typeof T>;

/** What a visitor sees of a tool: ready to open, starting, loading its model (a model service), not running, or a problem. */
export type ToolState = "ready" | "starting" | "loading" | "stopped" | "problem";
/** `uses`: the model services the tool calls (app.json `uses`), each with its own state. */
export type ToolView = { name: AppName; state: ToolState; url: string; progress?: number; note?: ReactNode; uses?: { name: AppName; state: ToolState }[] };

/** The five tools in the order of the design, each with the step of the studio it stands for (proposal wording). */
export const TOOL_ORDER: { name: AppName; step: "stepMix" | "stepArchive" | "stepLayout" | "stepFurnisher" | "stepStructure" }[] = [
  { name: "mix", step: "stepMix" },
  { name: "archive", step: "stepArchive" },
  { name: "layout", step: "stepLayout" },
  { name: "furnisher", step: "stepFurnisher" },
  { name: "structure", step: "stepStructure" },
];

const stateText = (t: Words): Record<ToolState, string> => ({ ready: t.tileOpen, starting: t.tileStarting, loading: t.tileLoading, stopped: t.tileStopped, problem: t.tileProblem });
const useText = (t: Words): Record<ToolState, string> => ({ ready: "", starting: t.useStarting, loading: t.useLoading, stopped: t.useStopped, problem: t.useProblem });

/** The model services a tool calls, in one quiet line: a visitor sees why a tool waits for another. */
function Uses({ uses }: { uses: { name: AppName; state: ToolState }[] }) {
  const t = useTexts(T), words = useText(t);
  return (
    <span className="lh-uses">
      <span>{t.uses}</span>
      {uses.map((u) => <span key={u.name} className="lh-use" data-state={u.state}><i />{APPS[u.name].title}{u.state === "ready" ? null : <em> · {words[u.state]}</em>}</span>)}
    </span>
  );
}

function StateLine({ tool }: { tool: ToolView }) {
  const words = stateText(useTexts(T));
  if (tool.state === "ready") return <span className="lh-state" data-state="ready">{words.ready}<Icon name="next" /></span>;
  return (
    <span className="lh-state" data-state={tool.state}>
      <span>{words[tool.state]}{tool.note ? <em> · {tool.note}</em> : null}</span>
      {tool.state === "starting" || tool.state === "loading" ? <span className="lh-bar" data-unknown={tool.progress === undefined ? "" : undefined}><i style={tool.progress === undefined ? undefined : { width: `${Math.round(tool.progress * 100)}%` }} /></span> : null}
    </span>
  );
}

/** One tool: the whole tile opens it when it is ready; a tool that is not running starts on a click (`onStart`: the
 *  apps start one by one, each on its own click); otherwise it shows what is happening. */
export function ToolTile({ tool, step, size = "tool", hover = false, onStart }: { tool: ToolView; step?: string; size?: "tool" | "hero"; hover?: boolean; onStart?: (n: AppName) => void }) {
  const a = APPS[tool.name], t = useTexts(T), lang = useLang();
  const startable = !!onStart && (tool.state === "stopped" || tool.state === "problem");
  // The glyph plays its loop only while the pointer is on the tile or it has the focus: both
  // versions are in the page and CSS shows one (home.css, .lh-glyph); `hover` shows the moving one on the boards.
  const body = (
    <>
      <span className="lh-glyph" data-hover={hover ? "" : undefined}><Glyph name={tool.name} /><Glyph name={tool.name} animated /></span>
      <span className="lh-tile-text">
        {step ? <span className="lh-step">{step}</span> : null}
        <span className="lh-name">{a.title}</span>
        <span className="lh-line">{appLine(tool.name, lang)}</span>
        {tool.uses && tool.uses.length ? <Uses uses={tool.uses} /> : null}
      </span>
      {startable ? <span className="lh-state" data-state="startable">{tool.state === "problem" ? t.tileStartAgain : t.tileStart}<Icon name="play" /></span> : <StateLine tool={tool} />}
    </>
  );
  const cls = "lh-tile" + (size === "hero" ? " lh-tile--hero" : "");
  // A ready tool opens in a new tab, so the home page stays open behind it; the link carries the language (?lang=).
  if (tool.state === "ready") return <a className={cls} data-state="ready" data-hover={hover ? "" : undefined} href={withLang(tool.url, lang)} target="_blank" rel="noopener">{body}</a>;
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
  const t = useTexts(T), de = useLang() === "de";
  return (
    <header className="lh-intro">
      <div>
        <span className="st-label st-label--dot">{t.research(de ? PROJECT.durationDe : PROJECT.duration)}</span>
        <h1>{de ? PROJECT.titleDe : PROJECT.title}</h1>
      </div>
      <p>{appLine("home", de ? "de" : "en")}</p>
    </header>
  );
}

/** Layout A (proposed): the studio first and large, the five tools below it in the order of the design. */
export function HomePath({ tools, hover, onStart }: { tools: ToolView[]; hover?: AppName; onStart?: (n: AppName) => void }) {
  const by = (n: AppName) => tools.find((x) => x.name === n)!;
  const t = useTexts(T);
  return (
    <Page>
      <Intro />
      <ToolTile tool={by("studio")} size="hero" hover={hover === "studio"} onStart={onStart} />
      <div className="lh-row-head"><span className="st-label">{t.toolsHead}</span><span className="lh-rule" /></div>
      <div className="lh-tools">
        {TOOL_ORDER.map((o) => <ToolTile key={o.name} tool={by(o.name)} step={t[o.step]} hover={hover === o.name} onStart={onStart} />)}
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
  network: "offline" | "online"; network_note?: string; network_note_code?: string | null; public_access: boolean;
};
/** A stop or restart that waits for the operator's word, shown under that server, not in a browser dialog: who uses it,
 *  and whether its own script stops it. The words are made when it is shown, in the language then. */
export type Warn = { name: AppName; action: "stop" | "restart"; usedBy: AppName[]; byScript: boolean };
/** What the panel's buttons do; left out on a board. */
export type PanelActions = {
  toggle: (n: AppName) => void; act: (n: AppName, what: "start" | "stop" | "restart") => void; log: (n: AppName) => void;
  startAll: () => void; confirm: () => void; cancel: () => void; setupCheck: () => void;
};

/** The two model services by the name the panel gives them (their pages keep the tools' names). */
export const SERVICES: Partial<Record<AppName, "serviceLayout" | "serviceStructure">> = { layout: "serviceLayout", structure: "serviceStructure" };
export const panelTitle = (n: AppName, t: Words) => { const k = SERVICES[n]; return k ? t[k] : APPS[n].title; };
const rowText = (t: Words): Record<PanelApp["state"], string> => ({ ready: t.rowReady, starting: t.tileStarting, loading: t.tileLoading, stopped: t.tileStopped, problem: t.tileProblem, ended: t.rowEnded });

/** The confirmation text for a stop or restart (who uses it; a stop by the app's own script). */
function warnText(w: Warn, t: Words, list: (x: string[]) => string): string {
  const parts: string[] = [];
  if (w.usedBy.length) parts.push(t.warnUsers(list(w.usedBy.map((u) => APPS[u].title)), w.usedBy.length > 1, w.name === "layout"));
  if (w.byScript) parts.push(t.warnScript(w.action === "restart"));
  return parts.join(" ");
}

function rowLine(a: PanelApp, t: Words): ReactNode {
  if (a.activity) return a.activity.text;
  if (a.note) return a.note;
  if (a.state === "ready" && a.owner === "elsewhere") return t.rowElsewhere;
  return rowText(t)[a.state];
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
  const t = useTexts(T), { pct } = useNumbers();
  return (
    <li data-state={a.state} data-open={open ? "" : undefined}>
      <button className="lh-row" aria-expanded={open} onClick={on ? () => on.toggle(a.name) : undefined}>
        <span className="lh-dot" />
        <span className="lh-m-name">{panelTitle(a.name, t)}<em>{rowLine(a, t)}</em></span>
        {a.activity?.progress !== undefined ? <span className="lh-row-pct">{pct(a.activity.progress)}</span> : null}
        <Icon name="chevron" />
      </button>
      {open ? <Detail a={a} warn={warn?.name === a.name ? warn : undefined} on={on} /> : null}
    </li>
  );
}

/** The selected server: what it is doing, what it uses or serves, its workers, and what the operator can do with it. */
function Detail({ a, warn, on }: { a: PanelApp; warn?: Warn; on?: PanelActions }) {
  const t = useTexts(T), { list } = useNumbers();
  const model = { loading: t.modelLoading, ready: t.modelReady, failed: t.modelFailed };
  const facts: [string, ReactNode][] = [];
  if (SERVICES[a.name]) facts.push([t.factPage, APPS[a.name].title]);
  if (a.model) facts.push([t.factModel, <>{model[a.model]}{a.modelNote ? <> · {a.modelNote}</> : null}</>]);
  if (a.usedBy?.length) facts.push([t.factUsedBy, a.usedBy.map((n) => APPS[n].title).join(", ")]);
  if (a.uses?.length) facts.push([t.factUses, a.uses.map((n) => panelTitle(n, t)).join(", ")]);
  if (a.activity?.queue !== undefined) facts.push([t.factQueue, a.activity.queue]);
  // a worker's name and state come from the tool's health as they are
  if (a.workers?.length) facts.push([t.factWorkers, a.workers.map((w) => `${w.name} ${w.state}`).join(" · ")]);
  if (a.since) facts.push([t.factSince, a.since]);
  if (a.owner) facts.push([t.factStarted, a.owner === "here" ? t.ownerHere : a.owner === "script" ? t.ownerScript : t.ownerElsewhere]);
  const c = can(a), busy = !!a.busy || !!warn;
  const act = (what: "start" | "stop" | "restart") => (on ? () => on.act(a.name, what) : undefined);
  return (
    <div className="lh-detail">
      {a.activity ? (
        <div className="lh-activity">
          <span>{a.activity.text}{a.activity.since ? <em> · {t.since(a.activity.since)}</em> : null}</span>
          <span className="lh-bar" data-unknown={a.activity.progress === undefined ? "" : undefined}><i style={a.activity.progress === undefined ? undefined : { width: `${Math.round(a.activity.progress * 100)}%` }} /></span>
        </div>
      ) : null}
      {facts.length ? <dl className="lh-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : null}
      <div className="lh-actions">
        {c.start ? <button className="st-btn st-btn--primary st-btn--sm" disabled={busy} onClick={act("start")}><Icon name="play" />{t.start}</button> : null}
        {c.restart ? <button className={"st-btn st-btn--sm " + (a.state === "ended" ? "st-btn--primary" : "st-btn--secondary")} disabled={busy} onClick={act("restart")}><Icon name="refresh" />{t.restart}</button> : null}
        {c.stop ? <button className="st-btn st-btn--ghost st-btn--sm" disabled={busy} onClick={act("stop")}>{t.stop}</button> : null}
        {!c.start && !c.restart && !c.stop && a.owner === "elsewhere" ? <span className="lh-m-quiet">{t.elsewhereQuiet}</span> : null}
        {!c.start && !c.restart && !c.stop && a.note ? <span className="lh-m-quiet">{a.note}</span> : null}
        <span style={{ flex: 1 }} />
        <button className="st-btn st-btn--ghost st-btn--sm" onClick={on ? () => on.log(a.name) : undefined}>{t.showLog}</button>
      </div>
      {warn ? (
        <div className="lh-warn" role="alert">
          <b>{warn.action === "stop" ? t.confirmStop(panelTitle(warn.name, t)) : t.confirmRestart(panelTitle(warn.name, t))}</b>
          <span>{warnText(warn, t, list)}</span>
          <span className="lh-actions">
            <button className="st-btn st-btn--primary st-btn--sm" onClick={on?.confirm}>{warn.action === "stop" ? t.stopAnyway : t.restartAnyway}</button>
            <button className="st-btn st-btn--ghost st-btn--sm" onClick={on?.cancel}>{t.keepRunning}</button>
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
  const t = useTexts(T), { num, pct, list } = useNumbers();
  const services = apps.filter((a) => SERVICES[a.name]);
  const others = apps.filter((a) => !SERVICES[a.name]);
  const ready = apps.filter((a) => a.state === "ready").length;
  const c = computer, card = c?.cards?.[0];
  const holding = list(services.filter((s) => s.model === "ready" || s.model === "loading").map((s) => panelTitle(s.name, t)));
  const row = (a: PanelApp) => <Row key={a.name} a={a} open={open === a.name} warn={warn ?? undefined} on={on} />;
  return (
    <>
      <Section title={t.secStart} tag={t.running(ready, apps.length)}>
        <div className="lh-actions lh-actions--top">
          <button className="st-btn st-btn--primary" disabled={starting} onClick={on?.startAll}><Icon name="play" />{starting ? t.startingAll : t.startAll}</button>
        </div>
        <span className="lh-m-quiet">{t.startNote}</span>
      </Section>
      <Section title={t.secServices}><ul className="lh-machine">{services.map(row)}</ul></Section>
      <Section title={t.secApps}><ul className="lh-machine">{others.map(row)}</ul></Section>
      <Section title={t.secComputer}>
        {c ? (
          <div className="lh-meters">
            {card ? <Meter label={t.gpu} value={t.gpuValue(num(card.used_mib / 1024, 1), num(card.total_mib / 1024, 1), pct(card.util_pct / 100))} share={card.used_mib / card.total_mib} /> : <Meter label={t.gpu} value={t.notFound} />}
            {holding ? <span className="lh-m-quiet">{t.holding(holding)}</span> : null}
            {c.cpu_pct !== null ? <Meter label={t.cpu} value={pct(c.cpu_pct / 100)} share={c.cpu_pct / 100} /> : null}
            <Meter label={t.memory} value={t.gbOf(num(c.ram_used_gb, 1), num(c.ram_total_gb, 1))} share={c.ram_used_gb / c.ram_total_gb} />
            {c.disk ? <Meter label={t.disk(c.disk.drive)} value={t.diskFree(num(c.disk.free_gb), c.disk.free_gb < 20)} share={1 - c.disk.free_gb / c.disk.total_gb} warn={c.disk.free_gb < 20} /> : null}
            <Meter label={t.network} value={c.network === "offline" ? t.offline : `${t.online}${c.network_note ? ` · ${c.network_note}` : ""}`} />
            <Meter label={t.publicAccess} value={c.public_access ? t.publicOn : t.publicOff} warn={c.public_access} />
          </div>
        ) : <span className="lh-m-quiet">{t.measuring}</span>}
        <div className="lh-actions">
          <button className="st-btn st-btn--ghost st-btn--sm" disabled={check?.running} onClick={on?.setupCheck}>{check?.running ? t.checking : t.runCheck}</button>
          {check && !check.running && check.summary ? <span className="lh-m-quiet" data-warn={check.ok === false ? "" : undefined}>{t.checkSummary(check.summary)}</span> : null}
        </div>
      </Section>
    </>
  );
}

/** The log of the selected server, last lines only, in the bottom panel; opened by the operator's click, never by itself. */
export function LogView({ lines, file }: { lines: string[]; file?: string | null }) {
  const t = useTexts(T);
  return <pre className="lh-log">{lines.length ? lines.join("\n") : file === null ? t.noLog : ""}</pre>;
}
