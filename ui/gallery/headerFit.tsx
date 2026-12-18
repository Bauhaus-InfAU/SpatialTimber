// The header's fit, checked in every state of the header, in English and German, at the widths of common screens
// (APP_RULES, "The header never scrolls sideways"). In the gallery: the section "Header fit", run by its button. Headless:
// the gallery's address with ?st-check=gallery runs it at once and writes the result into the page
// (tools/header-check.mjs --gallery reads it).
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AppHeader, Icon, Section, checkHeader, getLang, setLang, useLang } from "../src/index";
import type { AppName, EngineState, HeaderCheck, Lang, LockButtonProps } from "../src/index";
import { reportCheck, settled } from "../src/headerCheck";

/** The widths a tool must fit (the orchestrator's list, 2026-12-18); 1024 is shown as well but not required. */
export const FIT_WIDTHS = [1280, 1366, 1440, 1536, 1600, 1920];
const EXTRA = [1024];
const LANGS: Lang[] = ["en", "de"];

function Seg({ a, b }: { a: [string, string]; b: [string, string] }) {
  const l = useLang() === "de" ? 1 : 0;
  return <div className="st-seg" role="tablist"><button className="active">{a[l]}</button><button>{b[l]}</button></div>;
}
function Project() {
  return <button type="button" className="st-topbtn"><Icon name="open" /><b>Wohnhaus Musterstraße 12</b><Icon name="chevron" /></button>;
}
function UndoRedo() {
  const l = useLang() === "de";
  return <><button className="st-topbtn" title="Ctrl+Z"><Icon name="undo" /><span>{l ? "Rückgängig" : "Undo"}</span></button><button className="st-topbtn" title="Ctrl+Y"><Icon name="redo" /><span>{l ? "Wiederholen" : "Redo"}</span></button></>;
}
const LOCK: LockButtonProps = { state: "locked", onOpen: () => {}, onSubmit: () => {}, onCancel: () => {}, onLock: () => {} };
type Variant = { id: string; app: AppName | "home"; engine?: EngineState; lock?: boolean; children?: ReactNode };
/** Every state of the header: without and with a mode switch, with the tool's own buttons, with the lock and the
 *  studio's project picker, and the launcher's. All with Start over and How it works where a tool has them. */
const VARIANTS: Variant[] = [
  { id: "plain", app: "layout", engine: "ready" },
  { id: "mode switch (Archive)", app: "archive", engine: "ready", children: <Seg a={["Explore", "Erkunden"]} b={["Match an outline", "Umriss abgleichen"]} /> },
  { id: "mode switch (Structure Check)", app: "structure", engine: "unknown", children: <Seg a={["Draw and check", "Zeichnen und prüfen"]} b={["Ask the model", "Das Modell fragen"]} /> },
  { id: "own buttons (Furnisher)", app: "furnisher", engine: "busy", children: <UndoRedo /> },
  { id: "lock and project (studio)", app: "studio", lock: true, children: <Project /> },
  { id: "home (launcher)", app: "home" },
];

export type FitRow = HeaderCheck & { variant: string; width: number; required: boolean };

function Matrix({ widths }: { widths: number[] }) {
  return (
    <div style={{ display: "grid", gap: 10, overflowX: "auto" }}>
      {VARIANTS.flatMap((v) => widths.map((w) => (
        <div key={v.id + w} data-fit-variant={v.id} data-fit-width={w} style={{ width: w, outline: "1px dashed var(--st-line)" }}>
          <AppHeader app={v.app} engine={v.engine} how={v.app === "home" ? undefined : { title: "", sections: [] } as never} onStartOver={v.app === "home" ? undefined : () => {}}
            lock={v.lock ? LOCK : undefined}>{v.children}</AppHeader>
        </div>
      )))}
    </div>
  );
}

/** Runs the check over the matrix in `root`, in both languages; the language in force before is restored. */
async function runCheck(root: HTMLElement): Promise<FitRow[]> {
  const before = getLang(), rows: FitRow[] = [];
  try {
    for (const l of LANGS) {
      setLang(l);
      await settled(300);
      for (const box of Array.from(root.querySelectorAll<HTMLElement>("[data-fit-variant]"))) {
        const width = Number(box.dataset.fitWidth);
        rows.push({ ...checkHeader(box.querySelector<HTMLElement>(".st-topline")), lang: l, variant: box.dataset.fitVariant ?? "", width, required: FIT_WIDTHS.includes(width) });
      }
    }
  } finally { setLang(before); }
  return rows;
}

function Results({ rows }: { rows: FitRow[] }) {
  const req = rows.filter((r) => r.required), bad = req.filter((r) => !r.ok), extra = rows.filter((r) => !r.required && !r.ok);
  return (
    <div style={{ font: "12px var(--st-mono)", display: "grid", gap: 6 }}>
      <b style={{ color: bad.length ? "var(--st-error)" : "var(--st-ok)" }}>{bad.length ? `${bad.length} of ${req.length} fail` : `all ${req.length} pass`} ({VARIANTS.length} states x {FIT_WIDTHS.length} widths x 2 languages)</b>
      {bad.map((r, i) => <span key={i}>FAIL {r.variant}, {r.width} px, {r.lang}: {r.problems.join("; ")}</span>)}
      <span>Steps used (required widths): {[0, 1, 2, 3, 4, 5, 6, 7].map((k) => `${k}: ${req.filter((r) => r.fit === k).length}`).join(", ")}</span>
      {extra.length ? <span>At 1024 px (not required): {extra.length} of {rows.length - req.length} do not fit.</span> : null}
    </div>
  );
}

/** The gallery's section. */
export function HeaderFitDemo() {
  const [show, setShow] = useState(false);
  const [rows, setRows] = useState<FitRow[] | null>(null);
  const [running, setRunning] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const run = async () => { setShow(true); setRunning(true); await settled(100); if (root.current) setRows(await runCheck(root.current)); setRunning(false); };
  return (
    <Section title="Header fit" tag="HEADER_FIT_STEPS, checkHeader" note="Every state of the header at 1280 to 1920 px, English and German: the header never scrolls and the funder's logos are whole. The headers below show the step each one stands at.">
      <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
        <button className="st-btn st-btn--secondary st-btn--sm" disabled={running} onClick={run}>{running ? "Checking" : "Run the check"}</button>
        <button className="st-btn st-btn--ghost st-btn--sm" onClick={() => setShow(!show)}>{show ? "Hide the headers" : "Show the headers"}</button>
      </div>
      {rows ? <Results rows={rows} /> : null}
      {show ? <div ref={root} style={{ marginTop: 10 }}><Matrix widths={[...EXTRA, ...FIT_WIDTHS]} /></div> : null}
    </Section>
  );
}

let started = false;
/** The page for a headless browser: ?st-check=gallery. Runs once (StrictMode mounts twice in development). */
export function HeaderFitPage() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { if (started) return; started = true; void settled(300).then(() => (root.current ? runCheck(root.current) : [])).then((rows) => reportCheck({ ok: rows.filter((r) => r.required).every((r) => r.ok), rows })); }, []);
  return <div ref={root} style={{ padding: 0 }}><Matrix widths={[...EXTRA, ...FIT_WIDTHS]} /></div>;
}
