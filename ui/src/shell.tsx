/// <reference types="vite/client" />
// (the reference lets apps that type-check ui from their own tsconfig resolve the logo SVG imports)
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Icon, Mark, Wordmark } from "./brand";
import { APPS, LAUNCHER_URL, PROJECT, VERSION, toolCredits, appLine } from "./project";
import { fixedLang, setLang, texts, useLang, useTexts, visitorLang, withLang, LANGS } from "./lang";
import type { Lang } from "./lang";
import { LockButton } from "./lock";
import type { LockButtonProps } from "./lock";
import { LINK_KIND_DE, LINK_STATE_DE, linkTitle } from "./links";
import type { AppName } from "./project";
import { PROJECT_LINKS, linkAddress } from "./links";
import type { Link } from "./links";
import { qrPath } from "./qr";
import { Chevron } from "./rows";
import { HowItWorksPage } from "./how";
import { checkHeader, checkWanted, reportCheck, settled } from "./headerCheck";
import type { HowItWorks, HowPage } from "./how";
import zukunftbau from "./assets/zukunftbau_logo.svg";
import bmwsb from "./assets/bmwsb_logo.svg";

// ---- ui's own words in both languages (lang.ts) ---------------------------------------------------------------------
const T = texts({
  ready: ["Engine ready", "Engine bereit"], busy: ["Working", "In Arbeit"], down: ["Engine not reachable", "Engine nicht erreichbar"], unknown: ["Connecting", "Verbindung wird aufgebaut"],
  showQr: ["Show as QR code", "Als QR-Code zeigen"], notPublic: ["Not public yet", "Noch nicht öffentlich"],
  qrOf: [(t: string) => `Show ${t} as a QR code`, (t: string) => `${t} als QR-Code zeigen`],
  qrCode: [(v: string) => `QR code: ${v}`, (v: string) => `QR-Code: ${v}`],
  qrFor: [(v: string) => `QR code for ${v}`, (v: string) => `QR-Code für ${v}`],
  about: ["About", "Über das Projekt"], thisTool: ["This tool", "Dieses Werkzeug"], lead: ["lead", "Leitung"],
  projectLinks: ["Project links", "Links zum Projekt"], team: ["Research team", "Forschungsteam"], project: ["Project", "Projekt"], funding: ["Funding", "Förderung"],
  practice: ["Practice", "Praxis"], duration: ["Duration", "Laufzeit"], coordination: ["Coordination", "Koordination"], supervision: ["Supervision", "Betreuung"],
  fundingCode: ["Funding code", "Förderkennzeichen"], close: ["Close", "Schließen"], version: ["Version", "Version"], code: ["Demonstrator code", "Code des Demonstrators"],
  backAbout: ["Back to About", "Zurück zu „Über das Projekt“"], qrHint: ["Point your phone's camera at the code", "Richten Sie die Kamera Ihres Telefons auf den Code"],
  qrClose: ["Click or tap anywhere to go back", "Zum Zurückgehen irgendwo klicken oder tippen"],
  logoLater: [(n: string) => `${n}: the logo comes with the funder's official set`, (n: string) => `${n}: das Logo folgt mit dem offiziellen Satz des Fördergebers`],
  logo: ["logo", "Logo"], fundedBy: ["Funded by", "Gefördert von"],
  home: ["Home", "Startseite"], homeTitle: ["Home", "Startseite"], startOver: ["Start over", "Zurücksetzen"], startOverQ: ["Start over?", "Zurücksetzen?"], keepWorking: ["Keep working", "Weiterarbeiten"],
  startedOver: ["Started over", "Zurückgesetzt"], how: ["How it works", "So funktioniert es"], theme: ["Light or dark", "Hell oder dunkel"],
  lang: ["Language", "Sprache"],
  openPanel: [(t: string) => `Open the ${t} panel`, (t: string) => `Seitenleiste „${t}“ öffnen`],
  closePanel: [(t: string) => `Collapse the ${t} panel`, (t: string) => `Seitenleiste „${t}“ einklappen`],
  resize: ["Drag to resize, double-click to reset", "Ziehen ändert die Breite, Doppelklick stellt sie zurück"],
  stop: ["Stop", "Stopp"], input: ["Input", "Eingabe"], result: ["Result", "Ergebnis"], more: ["More", "Mehr"], results: ["Results", "Ergebnisse"],
  tryAgain: ["Try again", "Erneut versuchen"], generate: ["Generate", "Generieren"], generating: ["Generating", "Wird generiert"],
});
/** The credits' and the team's role words in German (project.ts writes them in English). */
const ROLE_DE: Record<string, string> = {
  concept: "Konzept", development: "Entwicklung", prototype: "Prototyp", interface: "Benutzeroberfläche",
  Chair: "Leitung der Professur", "Research associate": "Wissenschaftliche Mitarbeit",
};
const role = (r: string, l: Lang) => (l === "de" ? ROLE_DE[r] ?? r : r);

/** The language switch of the header: EN and DE side by side, the one in force in ink. One switch for every page of the
 *  ensemble (lang.ts carries it across the ports). */
export function LangSwitch() {
  const l = useLang(), t = useTexts(T);
  if (fixedLang()) return null; // an app with one language (fixLang) has no switch
  return (
    <span className="st-langswitch" role="group" aria-label={t.lang}>
      {LANGS.map((x) => <button key={x} type="button" lang={x} aria-pressed={l === x} onClick={() => setLang(x)} title={x === "de" ? "Deutsch" : "English"}>{x.toUpperCase()}</button>)}
    </span>
  );
}

// ---- theme (dark by default, as the studio) -------------------------------------------------------------------------
export type Theme = "dark" | "light";
const THEME_KEY = "spatialtimber.theme";
export function readTheme(): Theme {
  try { return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark"; } catch { return "dark"; }
}
export function applyTheme(t: Theme = readTheme()): void {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem(THEME_KEY, t); } catch { /* private mode */ }
}

// ---- engine state -------------------------------------------------------------------------------------------------
export type EngineState = "ready" | "busy" | "down" | "unknown";
export type Health = { ok: boolean; app?: string; engine?: Record<string, unknown>; gpu?: boolean };

/** Polls the app's own `/api/health` (contract in docs/APP_CONTRACT.md). `busy` is the app's own flag. */
export function useEngine(busy = false, everyMs = 4000): { state: EngineState; health: Health | null } {
  const [health, setHealth] = useState<Health | null>(null);
  const [down, setDown] = useState(false);
  useEffect(() => {
    let stop = false;
    const ask = async () => {
      try {
        const r = await fetch("/api/health", { cache: "no-store" });
        const h = (await r.json()) as Health;
        if (!stop) { setHealth(h); setDown(!r.ok || !h.ok); }
      } catch { if (!stop) setDown(true); }
    };
    void ask();
    const id = setInterval(ask, everyMs);
    return () => { stop = true; clearInterval(id); };
  }, [everyMs]);
  const state: EngineState = down ? "down" : health === null ? "unknown" : busy ? "busy" : "ready";
  return { state, health };
}

export function EngineChip({ state, label }: { state: EngineState; label?: string }) {
  const t = useTexts(T);
  const text = label ?? t[state];
  return <span className="st-engine" data-state={state} title={text}><i /><span className="st-engine-label">{text}</span></span>;
}

// ---- About --------------------------------------------------------------------------------------------------------
/** One link line of the About sheet: its kind, its title (a link when live), its state when not live, and a QR button
 *  (only a live link has a code to show). */
function LinkLine({ l, onQr }: { l: Link; onQr: (l: Link) => void }) {
  const live = l.state === "live" && !!l.url;
  const lang = useLang(), t = useTexts(T), title = linkTitle(l, lang);
  return (
    <div className="st-link-line">
      <span className="st-link-kind">{lang === "de" ? LINK_KIND_DE[l.kind] : l.kind}</span>
      {live ? <a className="st-link-text st-about-link" href={l.url} target="_blank" rel="noopener noreferrer">{title}</a> : <span className="st-link-text" data-later="">{title}</span>}
      {live ? null : <span className="st-link-state">{lang === "de" ? LINK_STATE_DE[l.state] : l.state}</span>}
      <button className="st-link-qr" disabled={!live} title={live ? t.showQr : t.notPublic} aria-label={t.qrOf(title)} onClick={() => onQr(l)}><Icon name="qr" /></button>
    </div>
  );
}

/** A QR code as SVG, dark on white, with its quiet zone. */
export function QrCode({ value, size = 260, label }: { value: string; size?: number; label?: string }) {
  const { size: n, d } = qrPath(value);
  const t = useTexts(T);
  return <svg className="st-qr" role="img" aria-label={label ?? t.qrCode(value)} viewBox={`0 0 ${n} ${n}`} width={size} height={size} shapeRendering="crispEdges"><rect width={n} height={n} fill="#fff" /><path d={d} fill="#141413" /></svg>;
}

/** The About sheet: one compact page that fits a 1440 x 900 screen.
 *  Always shown: the project, this tool's authors and `links`, the funders' logos. Project links, Research team, Project
 *  and Funding fold, one open at a time. A link's QR button lays its code over the whole sheet; a click anywhere on it,
 *  or Escape, goes back. */
export function About({ app, credits, links, onClose }: { app: AppName | "home"; credits?: ReactNode; links?: Link[]; onClose: () => void }) {
  const tool = toolCredits(app);
  const lang = useLang(), t = useTexts(T), de = lang === "de";
  const [open, setOpen] = useState<string | null>("links");
  const [qr, setQr] = useState<Link | null>(null);
  // subscribed once, the latest onClose and QR state read from refs (see HowItWorksPage)
  const latest = useRef({ onClose, qr }); latest.current = { onClose, qr };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { if (latest.current.qr) setQr(null); else latest.current.onClose(); } };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const authors = PROJECT.research.reduce((n, p) => n + p.authors.length, 0);
  const fold = (id: string, title: string, body: ReactNode, count?: number) => (
    <section className="st-about-fold" data-open={open === id ? "" : undefined}>
      <button className="st-about-fold-head" aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}>
        <h3>{title}{count ? <span className="st-about-fold-n">{count}</span> : null}</h3><Icon name="chevron" />
      </button>
      {open === id ? <div className="st-about-fold-body">{body}</div> : null}
    </section>
  );
  return (
    <div className="st-about-back" onClick={onClose}>
      <div className="st-about" role="dialog" aria-label={t.about} onClick={(e) => e.stopPropagation()}>
        <header className="st-about-head">
          <span className="st-label st-label--dot">{app === "home" ? t.about : APPS[app].title}</span>
          <h2>{PROJECT.name}</h2>
          <p className="st-about-title">{de ? PROJECT.titleDe : PROJECT.title}</p>
        </header>
        {/* who made this tool and its own links, first and highlighted */}
        {tool || credits ? (
            <section className="st-about-tool">
              <h3>{t.thisTool}</h3>
              {tool ? <ul className="st-about-credits">{tool.people.map((p) => (
                <li key={p.name} data-lead={p.lead ? "" : undefined}><b>{p.name}</b><span>{p.lead ? t.lead + " · " : ""}{p.roles.map((r) => role(r, lang)).join(", ")}</span></li>
              ))}</ul> : null}
              {credits ? <div className="st-about-tool-note">{credits}</div> : null}
              {links?.length ? <div className="st-about-tool-links">{links.map((l) => <LinkLine key={l.title} l={l} onQr={setQr} />)}</div> : null}
            </section>
          ) : null}
        <div className="st-about-folds">
          {fold("links", t.projectLinks, PROJECT_LINKS.map((l) => <LinkLine key={l.title} l={l} onQr={setQr} />), PROJECT_LINKS.length)}
          {fold("team", t.team, (
            <div className="st-about-orgs">
              {PROJECT.research.map((p) => (
                <section key={p.institution} className="st-about-org">
                  <span className="st-about-inst">{p.institution}</span>
                  <a className="st-about-chair" href={p.url} target="_blank" rel="noopener noreferrer">{de ? p.chairDe ?? p.chair : p.chair}</a>
                  <ul>{p.authors.map((a) => <li key={a.name}><span>{a.name}</span><span className="st-about-role">{de ? a.roleDe ?? role(a.role, lang) : a.role}</span></li>)}</ul>
                </section>
              ))}
            </div>
          ), authors)}
          {fold("project", t.project, (
            <dl>
              <dt>{t.practice}</dt><dd>{PROJECT.practice.map((p) => <div key={p.name}>{p.name}, {de ? p.roleDe ?? p.role : p.role.toLowerCase()}</div>)}</dd>
              <dt>{t.duration}</dt><dd>{de ? PROJECT.durationDe : PROJECT.duration}</dd>
              <dt>{t.coordination}</dt><dd>{PROJECT.coordination.join(", ")}</dd>
              <dt>{t.supervision}</dt><dd>{PROJECT.supervision.join(", ")}</dd>
            </dl>
          ))}
          {fold("funding", t.funding, (
            <div className="st-about-funding">
              {/* in German the prescribed acknowledgement alone; in English ours, then the prescribed one */}
              {de ? null : <p className="st-about-fund">{PROJECT.funding}</p>}
              <p className="st-about-fund" lang="de">{PROJECT.fundingDe}</p>
              <p className="st-about-code">{t.fundingCode} {PROJECT.fundingCode}</p>
            </div>
          ))}
        </div>
        {/* Zukunft Bau first on the About sheet */}
        <div className="st-about-logos"><FunderLogos order={["zukunftbau", "bmwsb", "bbsr"]} cls={(k) => (k === "zukunftbau" ? "st-about-zb" : undefined)} /></div>
        <div className="st-about-foot">
          <button className="st-btn st-btn--secondary st-btn--sm" onClick={onClose}>{t.close}</button>
          <span className="st-about-version">{t.version} {VERSION} · {t.code} {PROJECT.license}</span>
        </div>
        {qr?.url ? (
          <div className="st-about-qr" role="dialog" aria-label={t.qrCode(linkTitle(qr, lang))} onClick={() => setQr(null)}>
            <button className="st-about-qr-back"><Icon name="prev" />{t.backAbout}</button>
            <div className="st-about-qr-mid">
              <span className="st-label st-label--dot">{de ? LINK_KIND_DE[qr.kind] : qr.kind}</span>
              <b className="st-about-qr-title">{linkTitle(qr, lang)}</b>
              <div className="st-about-qr-card"><QrCode value={qr.url} size={260} label={t.qrFor(linkTitle(qr, lang))} /></div>
              <span className="st-about-qr-hint">{t.qrHint}</span>
              <span className="st-about-qr-addr">{linkAddress(qr)}</span>
            </div>
            <span className="st-about-qr-close">{t.qrClose}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ---- funder logos, from PROJECT.funders (a marked place stands in for any logo with have: false) ------------------
const LOGO_SRC: Record<string, string> = { bmwsb, zukunftbau };
function FunderLogos({ cls, order }: { cls?: (key: string) => string | undefined; order?: string[] }) {
  const list = order ? [...PROJECT.funders].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)) : PROJECT.funders;
  const lang = useLang(), t = useTexts(T), name = (f: (typeof list)[number]) => (lang === "de" ? f.nameDe ?? f.name : f.name);
  return <>{list.map((f) => f.have && LOGO_SRC[f.key]
    ? <img key={f.key} className={cls?.(f.key)} src={LOGO_SRC[f.key]} alt={name(f)} />
    : <span key={f.key} className="st-logo-missing" title={t.logoLater(name(f))}>{f.key.toUpperCase()} {t.logo}</span>)}</>;
}

// ---- partner logos -------------------------------------------------------------------------------------------------
/** The funder's logos as the header shows them, at its very right: the ministry and
 *  Zukunft Bau in their original colours under a small "Funded by" (PROJECT.funders), with nothing drawn around them. They need a light
 *  ground: the header is light in both themes. `height` is the ministry logo's height in px; the Zukunft Bau wordmark
 *  is drawn at 0.8 of it. `heading={false}` leaves out "Funded by". */
export function PartnerLogos({ height = 26, heading = true }: { height?: number; heading?: boolean }) {
  const t = useTexts(T);
  return (
    <span className="st-partners" style={{ ["--st-logo-h" as string]: height + "px" }}>
      {heading ? <span className="st-partners-head">{t.fundedBy}</span> : null}
      <span className="st-partners-logos">
        <FunderLogos cls={(k) => (k === "zukunftbau" ? "st-partners-zb" : undefined)} />
      </span>
    </span>
  );
}

// ---- header and frame ---------------------------------------------------------------------------------------------
/** The top line of every app: a 64 px bar across the window, light in both themes (the
 *  dark frame starts under it). Left: the lockup (links Home) with the two universities named under the wordmark, a
 *  hairline, the tool's name in text and its one line in mono (the launcher shows the project's line). Right, in this
 *  order: `children` (the app's own actions), the engine's state, Start over, a hairline, Home, How it works, About,
 *  the chat lock (`lock`, LockButton), light or dark, the language (EN DE, LangSwitch), a hairline, and at the very right the funder's logos under "Funded by" (`PartnerLogos`).
 *
 *  The template parts:
 *  - `onStartOver`: shows Start over. It takes the app back to its opening state, which the app defines and resets
 *    itself. With `startOverAsk` (say it only while work would be lost) a small confirm asks first; after it, a note
 *    "Started over" shows for a moment.
 *  - `how`: shows How it works, which opens the app's `HowItWorks` page over the app.
 *  - `links`: this tool's own links on the About sheet, above the project's. */
/** How the header gives way when the window is too narrow for it (APP_RULES, "The header never scrolls sideways"),
 *  step by step, each step only while the one before is not enough. Measured on the header itself (its scrollWidth
 *  against its width), after every render and whenever it or a part of it changes size, so a longer label in any
 *  language cannot break it. The fixed part never gives way: the lockup's wordmark, the tool's name (until step 6) and
 *  the funder's logos at their full size.
 *  1. Home, How it works and About show their icons only, all three together, their label as tooltip and aria-label
 *     (the project lead, 2026-12-18).
 *  2. Start over shows its icon only, the same way.
 *  3. The engine's state shows its dot only, its words as a tooltip.
 *  4. The lockup's subline (the two universities) hides.
 *  5. The tool's own actions (`children`) show their icon only where they have one.
 *  6. The tool's own actions move to a second line of the header.
 *  7. The tool's name is cut with an ellipsis.
 *  The tool's one line in mono shows only whole: it hides first of all, whenever it would be cut. */
export const HEADER_FIT_STEPS = 7;
function fitHeader(el: HTMLElement): number {
  for (let i = 1; i <= HEADER_FIT_STEPS; i++) el.removeAttribute("data-f" + i);
  el.removeAttribute("data-noline");
  const over = () => el.scrollWidth > el.clientWidth + 0.5;
  let k = 0;
  while (over() && k < HEADER_FIT_STEPS) el.setAttribute("data-f" + ++k, "");
  const line = el.querySelector<HTMLElement>(".st-topline-line");
  if (line && line.clientWidth < line.scrollWidth - 0.5) el.setAttribute("data-noline", "");
  el.querySelectorAll<HTMLElement>("[data-tip]").forEach((b) => { if (k >= Number(b.dataset.tipFrom ?? 1)) b.title = b.dataset.tip ?? ""; else b.removeAttribute("title"); });
  el.dataset.fit = String(k);
  return k;
}
/** The header's fit, kept by measurement (see HEADER_FIT_STEPS). */
function useHeaderFit(ref: { current: HTMLElement | null }): void {
  useLayoutEffect(() => { if (ref.current) fitHeader(ref.current); });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let busy = false;
    const ro = new ResizeObserver(() => { if (busy) return; busy = true; fitHeader(el); busy = false; });
    ro.observe(el);
    for (const c of Array.from(el.children)) ro.observe(c);
    document.fonts?.ready.then(() => fitHeader(el)).catch(() => {});
    return () => ro.disconnect();
  }, [ref]);
}

/** When Start over last ran: module-level, so the "Started over" note survives an app that resets by remounting itself under a new key (archive, 2026-12-13). */
let startedAt = 0;
const START_NOTE_MS = 2600;
export function AppHeader({ app, engine, credits, links, how, onStartOver, startOverAsk, lock, children }: {
  app: AppName | "home"; engine?: EngineState; credits?: ReactNode; links?: Link[]; how?: HowItWorks | HowPage;
  onStartOver?: () => void; startOverAsk?: string;
  /** the chat lock (LockButton), shown after About, before light or dark */
  lock?: LockButtonProps;
  children?: ReactNode;
}) {
  const [theme, setTheme] = useState<Theme>(readTheme());
  const lang = useLang(), t = useTexts(T);
  const head = useRef<HTMLElement>(null);
  useHeaderFit(head);
  // a tool's page opened with ?st-check=header reports its header's fit (headerCheck.ts, tools/header-check.mjs)
  useEffect(() => {
    if (checkWanted() !== "header") return;
    let on = true;
    void settled(1500).then(() => { if (on && head.current) reportCheck(checkHeader(head.current, true)); });
    return () => { on = false; };
  }, [lang]);
  const [about, setAbout] = useState(false);
  const [howOpen, setHowOpen] = useState(false);
  const [howAt, setHowAt] = useState<string | number | undefined>(undefined);
  // openHowItWorks(section) from anywhere in the app
  useEffect(() => {
    const open = (e: Event) => { setHowAt((e as CustomEvent<string | number | undefined>).detail); setHowOpen(true); };
    window.addEventListener("st-how-open", open);
    return () => window.removeEventListener("st-how-open", open);
  }, []);
  const [ask, setAsk] = useState(false);
  const [done, setDone] = useState(() => Date.now() - startedAt < START_NOTE_MS);
  useEffect(() => { if (!done) return; const t = window.setTimeout(() => setDone(false), Math.max(0, START_NOTE_MS - (Date.now() - startedAt))); return () => window.clearTimeout(t); }, [done]);
  const flip = () => { const t: Theme = theme === "dark" ? "light" : "dark"; applyTheme(t); setTheme(t); };
  const startOver = () => { setAsk(false); startedAt = Date.now(); onStartOver?.(); setDone(true); };
  useEffect(() => {
    if (!ask) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setAsk(false); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [ask]);
  return (
    <>
    <header className="st-header st-topline" ref={head}>
      <a className="st-lockup" href={withLang(LAUNCHER_URL, visitorLang())} title={t.homeTitle}>
        <span className="st-logo"><span className="st-mark"><Mark /></span><Wordmark /></span>
        <span className="st-topline-unis">Bauhaus-Universität Weimar &amp; TU Dresden</span>
      </a>
      <span className="st-lockup-div" />
      {app !== "home" ? <span className="st-topline-name">{APPS[app].title}</span> : null}
      <span className="st-topline-line">{appLine(app, lang)}</span>
      {children ? <span className="st-topline-own">{children}</span> : null}
      <nav className="st-topline-right">
        {engine ? <EngineChip state={engine} /> : null}
        {onStartOver ? (
          <span className="st-startover">
            <button className="st-topbtn st-topbtn--reset" aria-label={t.startOver} data-tip={t.startOver} data-tip-from="2" aria-expanded={ask} onClick={() => (startOverAsk ? setAsk(!ask) : startOver())}><Icon name="reset" /><span>{t.startOver}</span></button>
            {ask ? (
              <div className="st-startover-ask" role="dialog" aria-label={t.startOverQ}>
                <b>{t.startOverQ}</b>
                <p>{startOverAsk}</p>
                <div><button className="st-btn st-btn--secondary st-btn--sm" onClick={() => setAsk(false)}>{t.keepWorking}</button><button className="st-btn st-btn--primary st-btn--sm" onClick={startOver}>{t.startOver}</button></div>
              </div>
            ) : null}
          </span>
        ) : null}
        {onStartOver ? <span className="st-topline-div" /> : null}
        {app !== "home" ? <a className="st-topbtn st-topbtn--nav" aria-label={t.home} data-tip={t.home} href={withLang(LAUNCHER_URL, visitorLang())}><Icon name="back" /><span>{t.home}</span></a> : null}
        {how && app !== "home" ? <button className="st-topbtn st-topbtn--nav" aria-label={t.how} data-tip={t.how} aria-pressed={howOpen} onClick={() => { setHowAt(undefined); setHowOpen(true); }}><Icon name="book" /><span>{t.how}</span></button> : null}
        <button className="st-topbtn st-topbtn--nav" aria-label={t.about} data-tip={t.about} onClick={() => setAbout(true)}><Icon name="info" /><span>{t.about}</span></button>
        {lock ? <LockButton {...lock} /> : null}
        <button className="st-topbtn st-topbtn--icon" onClick={flip} title={t.theme} aria-label={t.theme}><Icon name={theme === "dark" ? "sun" : "moon"} /></button>
        <LangSwitch />
        <span className="st-topline-div" />
        <PartnerLogos />
      </nav>
    </header>
    {done ? <div className="st-startover-done" role="status"><Icon name="check" />{t.startedOver}</div> : null}
    {about ? <About app={app} credits={credits} links={links} onClose={() => setAbout(false)} /> : null}
    {howOpen && how && app !== "home" ? <HowItWorksPage app={app} how={how} at={howAt} onClose={() => setHowOpen(false)} /> : null}
    </>
  );
}

// ---- the frame: side panels, canvas, pills, run line -----------------------------
type Side = "left" | "right";
const PANEL_MIN = 240, PANEL_MAX = 560;
/** Dragged narrower than this a side panel folds to its strip; dragged wider than its column's widest (`dockMax`) it
 *  lies over the canvas, up to `overMax` (2026-12-15, for the studio). */
const PANEL_FOLD_AT = 150, PANEL_OVER_MAX = 900, PANEL_PULSE_MS = 1000;
const viewW = () => (typeof window === "undefined" ? 1440 : window.innerWidth);
const dockMax = (vw: number) => Math.max(PANEL_MAX, Math.round(vw * 0.25));
const overMax = (vw: number) => Math.max(dockMax(vw), Math.min(PANEL_OVER_MAX, Math.round(vw * 0.7)));
function usePanelState(key: string, width: number, defaultOpen = true) {
  // stored only once the visitor resizes or collapses, with the default it was made against: when an app changes its
  // default width, a width kept against an older default (or stored before the default was kept) gives way to the new one
  const read = (): { open: boolean; width: number } => {
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? "");
      if (typeof v?.width === "number") return { open: v.open !== false, width: v.base === width ? v.width : width };
    } catch { /* first visit */ }
    return { open: defaultOpen, width };
  };
  const [st, setState] = useState(read);
  const setSt = (next: { open: boolean; width: number }) => {
    setState(next);
    try { localStorage.setItem(key, JSON.stringify({ ...next, base: width })); } catch { /* private mode */ }
  };
  return [st, setSt] as const;
}

/** A side panel of the frame: a title with a collapse button, its content scrolling, a grip on its inner edge to resize
 *  it (double-click: back to its width), collapsed a 40 px strip with the title upright, an optional `mark` above it and
 *  a `badge` under it (a count reads across; a longer text, such as a case id, upright like the title). `head` sits in the head between the title and the collapse button. Dragged narrower
 *  than 150 px it folds; dragged wider than its column's widest (560 px, or a quarter of a wide screen) it lies over
 *  the canvas with a shadow, up to 900 px (or 70 % of the screen). `pulse`: when the number changes the panel's edge
 *  lights for a second (only lit, not animated, with reduced motion). Width and open state are kept per app in the
 *  browser. Used by `AppShell`; an app does not place it itself. */
function Panel({ app, side, slot = side, title, badge, mark, head, pulse, open, onOpen, defaultOpen = true, width, foot, children }: { app: string; side: Side; slot?: string; title: string;
  /** pinned under the scrolling body, e.g. a PanelFoot with Apply (the studio's Variants, 2026-12-16) */
  foot?: ReactNode;
  /** folded on a first visit (the studio's Variants, 2026-12-15); the visitor's own fold or open is kept after that */
  defaultOpen?: boolean; badge?: ReactNode; mark?: ReactNode; head?: ReactNode; pulse?: number; open?: boolean; onOpen?: (open: boolean) => void; width: number; children: ReactNode }) {
  const [own, setOwn] = usePanelState(`spatialtimber.${app}.panel.${slot}`, width, defaultOpen);
  const t = useTexts(T);
  // `open`/`onOpen` make the open state controlled (an app opens a folded panel from outside); the width stays the panel's
  const st = open === undefined ? own : { ...own, open };
  const setSt = (next: { open: boolean; width: number }) => { setOwn(next); if (next.open !== st.open) onOpen?.(next.open); };
  const [vw, setVw] = useState(viewW);
  useEffect(() => { const on = () => setVw(viewW()); window.addEventListener("resize", on); return () => window.removeEventListener("resize", on); }, []);
  const [lit, setLit] = useState(false);
  useEffect(() => { if (!pulse) return; setLit(true); const t = setTimeout(() => setLit(false), PANEL_PULSE_MS); return () => clearTimeout(t); }, [pulse]);
  const drag = useRef<{ x: number; w: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const down = (e: React.PointerEvent) => { if (e.button !== 0) return; drag.current = { x: e.clientX, w: Math.min(st.width, overMax(vw)) }; setDragging(true); (e.target as Element).setPointerCapture(e.pointerId); };
  const move = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const w = drag.current.w + (e.clientX - drag.current.x) * (side === "left" ? 1 : -1);
    if (w < PANEL_FOLD_AT) { drag.current = null; setDragging(false); setSt({ open: false, width: st.width }); return; }
    setSt({ open: true, width: Math.round(Math.min(overMax(vw), Math.max(PANEL_MIN, w))) });
  };
  const up = () => { drag.current = null; setDragging(false); };
  if (!st.open) {
    return (
      <aside className="st-side st-side--closed" data-side={side} data-pulse={lit ? "" : undefined}>
        <button className="st-side-strip" onClick={() => setSt({ ...st, open: true })} aria-label={t.openPanel(title)} aria-expanded={false}>
          <Icon name={side === "left" ? "next" : "prev"} />
          {mark ? <span className="st-side-strip-mark">{mark}</span> : null}
          <span className="st-side-strip-title">{title}</span>
          {badge != null && badge !== "" ? <span className="st-side-strip-badge" data-long={(typeof badge === "string" || typeof badge === "number") && String(badge).length > 3 ? "" : undefined}>{badge}</span> : null}
        </button>
      </aside>
    );
  }
  const w = Math.min(st.width, overMax(vw)), dock = dockMax(vw), over = w > dock;
  // over the canvas: the panel keeps its column (dock) in the row and reaches past it by a negative margin
  const style = over ? { width: w, [side === "left" ? "marginRight" : "marginLeft"]: dock - w } : { width: w };
  return (
    <aside className="st-side" data-side={side} data-over={over ? "" : undefined} data-dragging={dragging ? "" : undefined} data-pulse={lit ? "" : undefined} style={style}>
      <div className="st-side-head">
        <span className="st-side-title">{title}</span>
        {head ? <span className="st-side-extra">{head}</span> : null}
        <button className="st-side-fold" onClick={() => setSt({ ...st, open: false })} aria-label={t.closePanel(title)} aria-expanded={true}><Icon name={side === "left" ? "prev" : "next"} /></button>
      </div>
      <div className="st-side-body">{children}</div>
      {foot ? <div className="st-side-foot">{foot}</div> : null}
      <div className="st-side-grip" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onDoubleClick={() => setSt({ open: true, width })} title={t.resize} />
    </aside>
  );
}

/** A panel's foot (the studio's Variants, 2026-12-16): one primary action (Apply: makes the picked option the design)
 *  and an optional quiet one (Let go), with a short `note` before them (what Apply would do, or why it cannot). Put it
 *  in SidePanel's `foot`: it stays pinned under the scrolling body. `primary.disabled` greys Apply out while nothing
 *  is picked; give `primary.title` to say why. */
export function PanelFoot({ primary, quiet, note }: {
  primary: { label: ReactNode; onClick: () => void; disabled?: boolean; title?: string };
  quiet?: { label: ReactNode; onClick: () => void; disabled?: boolean; title?: string };
  note?: ReactNode;
}) {
  return (
    <div className="st-panel-foot">
      {note ? <span className="st-panel-foot-note">{note}</span> : null}
      <span className="st-panel-foot-acts">
        {quiet ? <button type="button" className="st-btn st-btn--ghost" onClick={quiet.onClick} disabled={quiet.disabled} title={quiet.title}>{quiet.label}</button> : null}
        <button type="button" className="st-btn st-btn--primary" onClick={primary.onClick} disabled={primary.disabled} title={primary.title}>{primary.label}</button>
      </span>
    </div>
  );
}

/** The region under the canvas for results that are not a canvas (archive, 2026-12-12; APP_RULES 4 and 5): no grid,
 *  a title with a large count at its head (`count`, a ReactNode: put the number in <b> and a short breakdown after it),
 *  its content scrolling, a grip on its top edge to resize it (double-click: back to its height), folded a 40 px bar with
 *  the title and the count. Height and state are kept per app. Used by `AppShell` (`bottom`). */
function BottomPanel({ app, title, count, height, children }: { app: string; title: string; count?: ReactNode; height: number; children: ReactNode }) {
  const [st, setSt] = usePanelState(`spatialtimber.${app}.panel.bottom`, height);
  const t = useTexts(T);
  const drag = useRef<{ y: number; h: number } | null>(null);
  const down = (e: React.PointerEvent) => { drag.current = { y: e.clientY, h: st.width }; (e.target as Element).setPointerCapture(e.pointerId); };
  const move = (e: React.PointerEvent) => { if (!drag.current) return; setSt({ open: true, width: Math.round(Math.min(BOTTOM_MAX, Math.max(BOTTOM_MIN, drag.current.h - (e.clientY - drag.current.y)))) }); };
  const up = () => { drag.current = null; };
  if (!st.open) {
    return (
      <section className="st-bottom st-bottom--closed">
        <button className="st-bottom-strip" onClick={() => setSt({ ...st, open: true })} aria-label={t.openPanel(title)}>
          <Icon name="chevron" /><span className="st-side-title">{title}</span>{count ? <span className="st-bottom-count st-bottom-count--small">{count}</span> : null}
        </button>
      </section>
    );
  }
  return (
    <section className="st-bottom" style={{ height: st.width }}>
      <div className="st-bottom-grip" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onDoubleClick={() => setSt({ open: true, width: height })} title={t.resize} />
      <div className="st-bottom-head">
        <span className="st-side-title">{title}</span>
        {count ? <span className="st-bottom-count">{count}</span> : null}
        <button className="st-side-fold" onClick={() => setSt({ ...st, open: false })} aria-label={t.closePanel(title)}><Icon name="chevron" /></button>
      </div>
      <div className="st-bottom-body">{children}</div>
    </section>
  );
}
const BOTTOM_MIN = 120, BOTTOM_MAX = 720;

/** AppShell's side panel for an app that keeps its own frame (the studio: its step bar spans the width between the header
 *  and the panels). Put it in a row with the class st-frame: the panels at its ends, the canvas between. The props are
 *  AppShell's per panel; `side` "left" or "right", `slot` names it when two share a side (width and open state are kept
 *  per app and slot). */
export const SidePanel = Panel;

/** A glass pill floating over the canvas, as in the studio: the result picker, a view switch, zoom, a legend chip.
 *  `at`: where on the canvas (top-left, top-right, left, bottom-right, bottom-left). Several at one place: put them in
 *  one pill. `round` gives the fully rounded shape of a switch. */
export function CanvasPill({ at, round, children }: { at: "top-left" | "top-right" | "left" | "bottom-left" | "bottom-right"; round?: boolean; children: ReactNode }) {
  return <div className={"st-pill" + (round ? " st-pill--round" : "")} data-at={at}>{children}</div>;
}

/** The run line at the canvas foot: what the next run will use and its action, or, while it runs, what it is doing,
 *  its progress and Stop. Idle: `children` (chips of what the run will use, class `st-chip`), `message`, then `action`
 *  (the run button). Running: `message`, `detail`, `progress` 0..1 (leave it out while unknown), Stop if `onStop`.
 *  `prominent`: the run as the main thing of the app (a clay edge, larger, a full-size primary button), for `runAt="top"`. */
export function RunLine({ running, message, detail, progress, onStop, action, prominent, children }: { prominent?: boolean; running?: boolean; message?: ReactNode; detail?: ReactNode; progress?: number; onStop?: () => void; action?: ReactNode; children?: ReactNode }) {
  const t = useTexts(T);
  if (running) {
    return (
      <div className="st-run st-run--running" role="status" data-prominent={prominent ? "" : undefined}>
        <div className="st-run-row">
          <span className="st-run-msg">{message}{detail ? <em> · {detail}</em> : null}</span>
          {onStop ? <button className="st-run-stop" onClick={onStop}>{t.stop}</button> : null}
        </div>
        <div className="st-run-bar" data-unknown={progress === undefined ? "" : undefined}><i style={progress === undefined ? undefined : { width: `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%` }} /></div>
      </div>
    );
  }
  return <div className="st-run" data-prominent={prominent ? "" : undefined}>{children}<span className="st-run-msg st-run-msg--quiet">{message}</span>{action}</div>;
}

/** The frame every app stands in: the header, then the canvas between two side panels. `left` and `right` are the
 *  panels' content (leave one out for no panel), `leftTitle`/`rightTitle` their names (default Input and Result),
 *  `leftBadge`/`rightBadge` a short value shown on the collapsed strip, `…Mark` a mark above it, `…Head` a slot in the
 *  open panel's head, `…Pulse` lights the panel's edge for a second when it changes (Panel). `left2` (with `left2Title`, `left2Badge`,
 *  `left2Width`) is an optional second left panel right of the first, folding and resizing on its own. `bottom` (with
 *  `bottomTitle`, `bottomCount`, `bottomHeight`) is an optional region under the canvas for results (BottomPanel). The canvas carries the 0.625 m grid unless
 *  `grid={false}` (the launcher has none); put pills (`CanvasPill`) and the run line (`run`, a `RunLine`) over it: at the canvas foot, with `runAt="top"` at its top centre (above the pills; keep the top free of them), or with `runAt="top-right"` at its top right, clear of a top-left pill. */
export function AppShell({ app, engine, credits, links, how, onStartOver, startOverAsk, headerRight, left, right, leftTitle: leftTitle0, rightTitle: rightTitle0, leftBadge, rightBadge, leftMark, rightMark, left2Mark, leftHead, rightHead, left2Head, leftPulse, rightPulse, left2Pulse, leftOpen, onLeftOpen, rightOpen, onRightOpen, left2Open, onLeft2Open, leftWidth = 320, rightWidth = 340, left2, left2Title: left2Title0, left2Badge, left2Width = 330, bottom, bottomTitle: bottomTitle0, bottomCount, bottomHeight = 260, grid, run, runAt = "bottom", children }: {
  app: AppName | "home"; engine?: EngineState; credits?: ReactNode; headerRight?: ReactNode;
  /** passed on to `AppHeader`: this tool's links, its How it works page, Start over and its question */
  links?: Link[]; how?: HowItWorks | HowPage; onStartOver?: () => void; startOverAsk?: string;
  left?: ReactNode; right?: ReactNode; leftTitle?: string; rightTitle?: string; leftBadge?: ReactNode; rightBadge?: ReactNode;
  /** Per panel: `…Mark` above the title on the folded strip, `…Head` in the open head before the collapse button,
   *  `…Pulse` a number that lights the panel's edge for a second each time it changes. */
  leftMark?: ReactNode; rightMark?: ReactNode; left2Mark?: ReactNode; leftHead?: ReactNode; rightHead?: ReactNode; left2Head?: ReactNode;
  leftPulse?: number; rightPulse?: number; left2Pulse?: number;
  /** Per panel, optional: the open state held by the app (`…Open`) and told back on every fold or open (`on…Open`). */
  leftOpen?: boolean; onLeftOpen?: (open: boolean) => void; rightOpen?: boolean; onRightOpen?: (open: boolean) => void; left2Open?: boolean; onLeft2Open?: (open: boolean) => void;
  leftWidth?: number; rightWidth?: number; left2?: ReactNode; left2Title?: string; left2Badge?: ReactNode; left2Width?: number; bottom?: ReactNode; bottomTitle?: string; bottomCount?: ReactNode; bottomHeight?: number; grid?: boolean; run?: ReactNode; runAt?: "bottom" | "top" | "top-right"; children: ReactNode;
}) {
  const withGrid = grid ?? app !== "home";
  const t = useTexts(T);
  const leftTitle = leftTitle0 ?? t.input, rightTitle = rightTitle0 ?? t.result, left2Title = left2Title0 ?? t.more, bottomTitle = bottomTitle0 ?? t.results;
  return (
    <div className="st-app">
      <AppHeader app={app} engine={engine} credits={credits} links={links} how={how} onStartOver={onStartOver} startOverAsk={startOverAsk}>{headerRight}</AppHeader>
      <div className="st-frame">
        {left ? <Panel app={app} side="left" title={leftTitle} badge={leftBadge} mark={leftMark} head={leftHead} pulse={leftPulse} open={leftOpen} onOpen={onLeftOpen} width={leftWidth}>{left}</Panel> : null}
        {left2 ? <Panel app={app} side="left" slot="left2" title={left2Title} badge={left2Badge} mark={left2Mark} head={left2Head} pulse={left2Pulse} open={left2Open} onOpen={onLeft2Open} width={left2Width}>{left2}</Panel> : null}
        {(() => {
          const stage = (
            <main className={"st-stage" + (withGrid ? " st-canvas" : "")}>
              {children}
              {run ? <div className="st-run-dock" data-at={runAt}>{run}</div> : null}
            </main>
          );
          return bottom ? <div className="st-center">{stage}<BottomPanel app={app} title={bottomTitle} count={bottomCount} height={bottomHeight}>{bottom}</BottomPanel></div> : stage;
        })()}
        {right ? <Panel app={app} side="right" title={rightTitle} badge={rightBadge} mark={rightMark} head={rightHead} pulse={rightPulse} open={rightOpen} onOpen={onRightOpen} width={rightWidth}>{right}</Panel> : null}
      </div>
    </div>
  );
}

// ---- states over the stage ----------------------------------------------------------------------------------------
export function Busy({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="st-busy">
      <div className="st-busy-box">
        <span className="st-mark"><Mark /></span>
        <span className="st-busy-title">{title}</span>
        {sub ? <span className="st-busy-sub">{sub}</span> : null}
      </div>
    </div>
  );
}

export function ErrorNote({ title, text, onRetry }: { title: string; text?: string; onRetry?: () => void }) {
  const t = useTexts(T);
  return (
    <div className="st-error" role="alert">
      <span className="st-error-title">{title}</span>
      {text ? <span className="st-error-text">{text}</span> : null}
      {onRetry ? <div><button className="st-btn st-btn--secondary st-btn--sm" onClick={onRetry}>{t.tryAgain}</button></div> : null}
    </div>
  );
}

/** A titled group inside a rail (the mono section line of the studio's panels). `fold` (one panel behaviour,
 *  2026-12-15): a click on the header closes the section, and while closed the header shows `summary` (one line) at the
 *  right in place of `tag`; `open`/`onOpen` keep it controlled, else it keeps its own state from `defaultOpen`.
 *  `tag` is a short fact (a count, a reference): title and tag together at most 24 characters, which is what fits at
 *  the narrowest panel (240 px) in either look; the tag is always the mono. It stays on one line and a longer one is cut with
 *  an ellipsis, the full text in its tooltip. An instruction or a longer sentence goes in `note`: one quiet line under
 *  the header, shown while the section is open. */
export function Section({ title, tag, note, children, look = "mono", fold = false, summary, open, defaultOpen = true, onOpen }: {
  title: string; tag?: string; note?: ReactNode; children: ReactNode; look?: "mono" | "label";
  fold?: boolean; summary?: ReactNode; open?: boolean; defaultOpen?: boolean; onOpen?: (open: boolean) => void;
}) {
  const [own, setOwn] = useState(defaultOpen);
  const isOpen = !fold || (open ?? own);
  // look "label" (archive round 2): the head in the sans, 12 px bold capitals, for panels of figures
  const cls = "st-sec" + (look === "label" ? " st-sec--label" : "");
  // in a side or bottom panel the section is a card (the project lead's pick B, 2026-12-16): the head a band, the
  // content in .st-sec-body; elsewhere both read as before
  if (!fold) return (
    <section className="st-secbox">
      <h3 className={cls}><span>{title}</span>{tag ? <span className="tag" title={tag}>{tag}</span> : null}</h3>
      <div className="st-sec-body">
        {note ? <p className="st-sec-note">{note}</p> : null}
        {children}
      </div>
    </section>
  );
  const toggle = () => { if (open === undefined) setOwn(!isOpen); onOpen?.(!isOpen); };
  return (
    <section className="st-secbox st-sec-fold" data-open={isOpen ? "" : undefined}>
      <h3 className={cls}>
        <button type="button" className="st-sec-btn" aria-expanded={isOpen} onClick={toggle}>
          <Chevron /><span>{title}</span>
          {isOpen ? (tag ? <span className="tag" title={tag}>{tag}</span> : null) : summary ? <span className="st-sec-sum">{summary}</span> : null}
        </button>
      </h3>
      {isOpen ? (
        <div className="st-sec-body">
          {note ? <p className="st-sec-note">{note}</p> : null}
          {children}
        </div>
      ) : null}
    </section>
  );
}

/** The run as a tab hanging from the header (the project lead's pick, 2026-12-15): at the canvas top centre on the
 *  header's lower edge, square top corners, rounded bottom ones, 40 px; for `runAt="top"` (the run line's chips repeat
 *  the input panel, so there are none). Idle: clay, the play icon, `label` and the `estimate`. Running: paper with a clay edge, the progress
 *  (0..1, leave it out while unknown) as a fill behind `message` and `detail`, a round × for `onStop`. Blocked: quiet,
 *  `reason` says what is missing; with `onBlocked` a click goes there (to what is missing).
 *  The studio's run (2026-12-15), all optional: "failed" (clay, the refresh icon: a press runs again), "done" (nothing to
 *  run: quiet, a check, not pressable; `label` "Up to date", `estimate` the line after it) and "waiting" (reading:
 *  quiet, dots, not pressable). `menu` splits a chevron off the right end with a menu of choices for the next press
 *  (arrow keys, Enter, Esc; a dot while a choice other than the first is set). `onPreview` is told when the pointer or
 *  the focus rests on the button and leaves it, in idle and failed (the app shows what a press would do). `look`
 *  "inline": the same button with all corners rounded and ink in place of clay, for a bar of the app's own (it reads
 *  on clay); "tab" (default) as above. Label, estimate and detail are the app's own words.
 *  `choice` (the Mix's floors choice, the project lead's way B, 2026-12-15): a segmented choice inside the tab, right of
 *  the run part, always in sight while not running (hidden while running): two or more segments on a darker inset, the
 *  picked one in ink. A click on a segment sets the choice only, it never runs. `disabled` greys it out (with `title`
 *  saying why, e.g. below 2 storeys); while "waiting" it is disabled too. Arrow keys move between segments. */
export type RunChoice = { label: string; items: { id: string; label: ReactNode; title?: string }[]; value: string; onChange: (id: string) => void; disabled?: boolean; title?: string };
export type RunMenu = { label: string; items: { id: string; label: ReactNode }[]; value: string; onChange: (id: string) => void; hint?: ReactNode };
export function RunButton({ state = "idle", label: label0, estimate, message: message0, detail, progress, reason, onRun, onStop, onBlocked, onPreview, menu, choice, look = "tab" }: {
  state?: "idle" | "running" | "blocked" | "failed" | "done" | "waiting"; label?: ReactNode; estimate?: ReactNode; message?: ReactNode; detail?: ReactNode; progress?: number; reason?: ReactNode;
  onRun?: () => void; onStop?: () => void; onBlocked?: () => void; onPreview?: (on: boolean) => void; menu?: RunMenu; choice?: RunChoice; look?: "tab" | "inline";
}) {
  const [open, setOpen] = useState(false);
  const t = useTexts(T), label = label0 ?? t.generate, message = message0 ?? t.generating;
  const wrap = useRef<HTMLDivElement | null>(null), more = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const items = () => Array.from(wrap.current?.querySelectorAll<HTMLButtonElement>(".st-runbtn-menu [role=menuitemradio]") ?? []);
    (items().find((b) => b.getAttribute("aria-checked") === "true") ?? items()[0])?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); more.current?.focus(); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const l = items(), at = l.indexOf(document.activeElement as HTMLButtonElement);
      l[(at + (e.key === "ArrowDown" ? 1 : l.length - 1)) % l.length]?.focus();
    };
    const away = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", key); window.addEventListener("pointerdown", away);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("pointerdown", away); };
  }, [open]);
  if (state === "running") {
    const p = progress === undefined ? undefined : Math.round(Math.max(0, Math.min(1, progress)) * 100);
    return (
      <div className="st-runbtn" data-state="running" data-look={look} role="status" style={p === undefined ? undefined : { ["--st-run-p" as string]: `${p}%` }} data-unknown={p === undefined ? "" : undefined}>
        <span className="st-runbtn-msg">{message}</span>
        {detail ? <span className="st-runbtn-detail">{detail}</span> : null}
        {onStop ? <button type="button" className="st-runbtn-stop" onClick={onStop} aria-label={t.stop} title={t.stop}><Icon name="x" /></button> : null}
      </div>
    );
  }
  const blocked = state === "blocked", still = state === "done" || state === "waiting", previews = state === "idle" || state === "failed";
  const pv = (on: boolean) => { if (previews) onPreview?.(on); };
  const icon = state === "failed" ? "refresh" : state === "done" ? "check" : state === "waiting" ? "more" : "play";
  const main = (
    <button type="button" className="st-runbtn" data-state={state} data-look={look} data-split={menu || choice ? "" : undefined}
      disabled={(blocked && !onBlocked) || still} aria-disabled={still || undefined}
      onClick={blocked ? onBlocked : still ? undefined : () => { setOpen(false); onRun?.(); }}
      onMouseEnter={() => pv(true)} onMouseLeave={() => pv(false)} onFocus={() => pv(true)} onBlur={() => pv(false)}
      title={blocked && typeof reason === "string" ? reason : undefined}>
      <Icon name={icon} />
      <span className="st-runbtn-msg">{label}</span>
      {blocked ? (reason ? <span className="st-runbtn-detail" title={typeof reason === "string" ? reason : undefined}>{reason}</span> : null) : estimate ? <span className="st-runbtn-detail" title={typeof estimate === "string" ? estimate : undefined}>{estimate}</span> : null}
    </button>
  );
  if (!menu && !choice) return main;
  const chOff = !!choice?.disabled || state === "waiting";
  const chKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!choice || chOff || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
    e.preventDefault();
    const at = choice.items.findIndex((it) => it.id === choice.value), n = choice.items.length;
    const next = choice.items[(Math.max(at, 0) + (e.key === "ArrowRight" ? 1 : n - 1)) % n];
    if (next) { choice.onChange(next.id); (e.currentTarget.querySelector(`[data-id="${next.id}"]`) as HTMLButtonElement | null)?.focus(); }
  };
  const seg = choice ? (
    <div className="st-runbtn-choice" role="radiogroup" aria-label={choice.label} aria-disabled={chOff || undefined} title={chOff ? choice.title : undefined}
      data-state={state} data-look={look} data-split={menu ? "" : undefined} data-off={chOff ? "" : undefined} onKeyDown={chKey}>
      <span className="st-runbtn-seg">
        {choice.items.map((it) => {
          const on = it.id === choice.value;
          return <button key={it.id} type="button" role="radio" aria-checked={on} data-id={it.id} tabIndex={on ? 0 : -1} disabled={chOff}
            title={chOff ? choice.title : it.title} onClick={() => { if (!on) choice.onChange(it.id); }}>{it.label}</button>;
        })}
      </span>
    </div>
  ) : null;
  if (!menu) return <div className="st-runbtn-wrap" data-look={look} ref={wrap}>{main}{seg}</div>;
  const set = menu.value !== menu.items[0]?.id;
  return (
    <div className="st-runbtn-wrap" data-look={look} ref={wrap}>
      {main}
      {seg}
      <button type="button" ref={more} className="st-runbtn-more" data-state={state} data-look={look} aria-haspopup="menu" aria-expanded={open}
        aria-label={menu.label} title={menu.label} onClick={() => setOpen(!open)}>
        <Icon name="chevron" />{set ? <i className="st-runbtn-dot" aria-hidden="true" /> : null}
      </button>
      {open ? (
        <div className="st-runbtn-menu" role="menu" aria-label={menu.label}>
          {menu.items.map((it) => (
            <button key={it.id} type="button" role="menuitemradio" aria-checked={menu.value === it.id}
              onClick={() => { menu.onChange(it.id); setOpen(false); more.current?.focus(); }}>
              <span className="st-runbtn-ck" aria-hidden="true">{menu.value === it.id ? <Icon name="check" /> : null}</span>{it.label}
            </button>
          ))}
          {menu.hint ? <p className="st-runbtn-hint">{menu.hint}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
