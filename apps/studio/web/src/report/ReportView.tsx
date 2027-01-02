/** @jsxRuntime automatic */
// The design report as a view beside Plan, 3D and Variants: the sheets under each other in the middle, a list of them to
// jump at the left, the report's settings at the right (its title, its language, its sheets) with the two buttons that
// make it a PDF. The project is the page's own, as it stands; what is missing or out of date is said above the sheets.
// Loaded when the view is first opened (ui/App.tsx), so the page's first load does not carry it.
//
// The PDF (report/pdf.ts) is made by the server from the same input the view draws. "Open PDF" opens its tab in the
// click itself, on the studio's waiting page, and leads it to the file; only when no PDF can be made does the browser's
// own print dialog stand in ("Print instead"): the print style shows the sheets alone.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLang, useTexts } from "@spatialtimber/ui";
import type { Lang } from "@spatialtimber/ui/lang";
import { textsIn } from "@spatialtimber/ui/lang";
import { api } from "../api";
import { REPORT } from "../texts/report";
import { loadServerTexts, serverTables } from "../texts/server";
import type { Win } from "../studio/windows";
import { useWindowsForWalls } from "../ui/WindowsLayer";
import "../styles/report.css";
import { TITLE_MAX, readKept, writeKept } from "./keep";
import type { Kept } from "./keep";
import { LightTokens } from "./light";
import { factsOf, inputOf, notesOf, sheetsOf } from "./model";
import type { SheetId } from "./model";
import { makePdf, pdfUrl } from "./pdf";
import type { PdfMade } from "./pdf";
import { Sheets, placeOf } from "./Sheets";
import { middleOnSite } from "./siteGeo";
import { readSite, siteForPrint, useSiteData } from "./useSiteData";
import type { SiteState } from "./useSiteData";

export type ReportProps = Omit<Parameters<typeof inputOf>[0], "windows"> & { folder: string };

/** The windows of the floor plan, read again when the interiors change (`stamp`) and when the canvas's own windows do (the
 *  studio places them by itself after the interiors, ui/WindowsLayer.tsx). */
function useWindows(folder: string, sid: string | null, stamp: unknown): Win[] | null {
  const onCanvas = useWindowsForWalls();
  const [got, setGot] = useState<{ key: string; list: Win[] } | null>(null);
  const key = `${folder}|${sid}`;
  useEffect(() => {
    if (!sid) return;
    let live = true;
    api.windows(folder, sid).then((r) => live && setGot({ key, list: r.windows ?? [] }), () => undefined);
    return () => { live = false; };
  }, [folder, sid, key, stamp, onCanvas]);
  return got?.key === key ? got.list : null;
}
/** The server's sentences in the report's language, when that is not the page's (the map's credit). */
function useTables(l: Lang): void {
  const [, bump] = useState(0);
  useEffect(() => { if (l !== "en" && !serverTables(l)) void loadServerTexts(l).then(() => bump((n) => n + 1)); }, [l]);
}

export default function ReportView(p: ReportProps) {
  const t = useTexts(REPORT);
  const page = useLang();
  const { folder, sid, designs, structure } = p;
  const windows = useWindows(folder, sid, designs);
  const input = useMemo(
    () => inputOf({ ...p, windows }),
    // the fields of `p`, one by one: the page hands a new object at every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p.project, p.building, p.sub, sid, designs, windows, structure, p.wallsSkipped, p.upToDate.floor, p.upToDate.apartments, p.upToDate.walls, p.running, p.criteria, p.checked, p.settings],
  );
  const f = useMemo(() => factsOf(input), [input]);
  const at = useMemo(() => middleOnSite(input.building.site, f.box), [input, f]);
  const site = useSiteData(input.building.site ?? null, at);

  const [kept, setKept] = useState<{ folder: string; k: Kept }>(() => ({ folder, k: readKept(folder) }));
  const k = kept.folder === folder ? kept.k : readKept(folder);
  const keep = (next: Partial<Kept>) => { const n = { ...k, ...next }; setKept({ folder, k: n }); writeKept(folder, n); };
  const lang = k.lang ?? page;
  useTables(lang);
  const standard = textsIn(REPORT, lang).defaultTitle(placeOf(input, site, lang).street);
  const title = k.title[lang]?.trim() || standard;
  const all = useMemo(() => sheetsOf(f), [f]);
  const ids = all.filter((id) => !k.off.includes(id));

  // ── the list: which sheet stands at the top ──
  const area = useRef<HTMLDivElement>(null);
  const [here, setHere] = useState<SheetId | null>(null);
  const look = useCallback(() => {
    const el = area.current;
    if (!el) return;
    const mid = el.getBoundingClientRect().top + el.clientHeight * 0.4;
    let id: SheetId | null = null;
    for (const s of el.querySelectorAll<HTMLElement>(".rp-sheet")) if (!id || s.getBoundingClientRect().top <= mid) id = s.dataset.sheet as SheetId;
    setHere(id);
  }, []);
  const shown = ids.join(",");
  useEffect(() => look(), [look, shown]);
  const jump = (id: SheetId) =>
    area.current?.querySelector<HTMLElement>(`[data-sheet="${id}"]`)?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });

  // ── the PDF ──
  const [busy, setBusy] = useState<"open" | "save" | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [ready, setReady] = useState<PdfMade | null>(null);
  const going = useRef(false);
  useEffect(() => { setFailed(null); setReady(null); }, [folder]);
  const make = async (what: "open" | "save") => {
    if (going.current || !ids.length) return;
    going.current = true;
    // the tab is opened in the click itself (later the browser would block it), on the waiting page
    const tab = what === "open" ? window.open("/?report=wait", "_blank") : null;
    setBusy(what);
    setFailed(null);
    setReady(null);
    // the map still on its way belongs in the file: waited for here, not in the print
    const s = input.building.site;
    const city: SiteState = site.state === "loading" && s && at ? await readSite(s, at).then((d) => ({ state: "ready" as const, ...d }), () => ({ state: "failed" as const })) : site;
    const r = await makePdf(folder, { lang, title, sheets: ids, input, site: siteForPrint(city, at) });
    if ("made" in r) {
      if (what === "save") {
        const a = document.createElement("a");
        a.href = pdfUrl(r.made.id, true);
        a.download = r.made.name;
        a.click();
      } else if (!tab) setReady(r.made);
      else if (!tab.closed) tab.location.replace(pdfUrl(r.made.id));
    } else {
      setFailed(r.why);
      tab?.close();
    }
    going.current = false;
    setBusy(null);
  };
  const print = () => {
    const was = document.title;
    document.title = title;
    window.print();
    document.title = was;
  };

  if (!f.outline.length)
    return <div className="rp-view"><div className="rp-empty"><h3>{t.nothing}</h3><p>{t.nothingWhy}</p></div></div>;
  const notes = notesOf(input, f, site.state, t);
  const name = (id: SheetId) => (id === "site" && !input.building.site ? t.outlineName : t.sheetName(id));
  return (
    <section className="rp-view" aria-label={t.viewAria}>
      <LightTokens />
      <div className="rp-wrap">
        <nav className="rp-nav" aria-label={t.sheetsAria}>
          {ids.map((id, i) => <button key={id} type="button" aria-current={here === id} onClick={() => jump(id)}><i>{i + 1}</i>{name(id)}</button>)}
        </nav>
        <div className="rp-main">
          {notes.length > 0 && <div className="rp-notes" role="status">{notes.map((n) => <p key={n}>{n}</p>)}</div>}
          <div className="rp-area" ref={area} onScroll={look} tabIndex={0}>
            <div className="rp-pages"><Sheets input={input} site={site} lang={lang} title={title} ids={ids} /></div>
          </div>
        </div>
        <aside className="rp-set" aria-label={t.settings}>
          <div className="rp-set-body">
            <h3>{t.settings}</h3>
            <div className="rp-field"><span>{t.title}</span>
              <textarea className="st-input" aria-label={t.title} rows={2} maxLength={TITLE_MAX} value={k.title[lang] ?? standard}
                onChange={(e) => { const v = e.target.value.replace(/\n/g, " "); keep({ title: { ...k.title, [lang]: v === standard ? undefined : v } }); }} />
              {k.title[lang] !== undefined && <button type="button" className="rp-reset" onClick={() => keep({ title: { ...k.title, [lang]: undefined } })}>{t.titleReset}</button>}
            </div>
            <div className="rp-field"><span>{t.language}</span>
              <div className="st-seg" role="group" aria-label={t.language}>
                {(["en", "de"] as const).map((l) => <button key={l} type="button" aria-pressed={lang === l} className={lang === l ? "active" : ""} onClick={() => keep({ lang: l })}>{l === "en" ? t.english : t.german}</button>)}
              </div>
            </div>
            <fieldset className="rp-field sheets"><legend>{t.include}</legend>
              {all.map((id) => (
                <label key={id} className="st-toggle"><input type="checkbox" checked={!k.off.includes(id)} onChange={(e) => keep({ off: e.target.checked ? k.off.filter((x) => x !== id) : [...k.off, id] })} /><span className="track" />{name(id)}</label>
              ))}
            </fieldset>
          </div>
          <div className="rp-foot-set">
            <button type="button" className="st-btn st-btn--primary" disabled={!!busy || !ids.length} onClick={() => void make("open")}>{busy === "open" ? t.makingPdf : t.openPdf}</button>
            <button type="button" className="st-btn st-btn--secondary" disabled={!!busy || !ids.length} onClick={() => void make("save")}>{busy === "save" ? t.makingPdf : t.downloadPdf}</button>
            {!ids.length && <p role="status">{t.noSheet}</p>}
            {ready && <p role="status">{t.blocked} <a href={pdfUrl(ready.id)} target="_blank" rel="noreferrer">{ready.name}</a></p>}
            {failed !== null && <p role="alert">{t.pdfFailed(t.pdfWhy(failed))}</p>}
            {failed !== null && <button type="button" className="st-btn st-btn--sm st-btn--secondary" onClick={print}>{t.printInstead}</button>}
          </div>
        </aside>
      </div>
    </section>
  );
}
