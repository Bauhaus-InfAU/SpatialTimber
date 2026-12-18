/** @jsxRuntime automatic */
// The research sheet (AP69, H167; 2026-11-09: "i want it to open in a sheet over canvas with nicely formatted
// md"): a research of the project (a research task's report J<n>, or what the studio agent saved N<n>) opens over the
// canvas in the frame and light look of the design sheet, not as raw Markdown in a new tab. Its head: the id, who made
// it (the task, or "saved by the studio agent"), the date and the number of sources; then the question asked, when it
// is stored, the text formatted (studio/markdown.ts: headings, lists, tables, links in a new tab, quotes, code; nothing in
// the text runs), and the sources with their links. A text upload (.md formatted; .txt, .csv, .json as plain text)
// opens the same way; PDFs and pictures keep their new tab. Opened from the Documents panel, from the chat's line
// "Saved as research of the project: N1 ..." and from a research task's sheet (through `useOpenDoc`); closed by its
// button or Esc, which the canvas does not see, so the selection stays. It lies over the design sheet, which is there
// again when it closes.
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { call } from "../api";
import type { ResearchView, UploadView } from "../studio/contract";
import { docTextUrl, isMarkdownName, kindWords, researchBy, sheetKey, sizeWords } from "../studio/documents";
import type { DocOpen } from "../studio/documents";
import { renderMarkdown, renderPlain, safeHref } from "../studio/markdown";
import { Icon } from "./Header";
import { useSettings } from "./useSettings";
import { getLang, textsIn, useTexts, when } from "@spatialtimber/ui/src/lang";
import { JOBS } from "../texts/jobs";
import { saidError } from "../texts/server";

/** Opens a document in the research sheet; the page's App provides it (a no-op outside the design stage). */
export const DocSheetContext = createContext<(d: DocOpen) => void>(() => {});
export const useOpenDoc = () => useContext(DocSheetContext);

/** A stored moment: as the page always wrote it in English ("2026-11-09 14:05"), the German date and time in German. */
const day = (s: string | null | undefined) => {
  if (!s) return "";
  const d = getLang() === "de" ? new Date(s) : null;
  return d && Number.isFinite(d.getTime()) ? when(d, "datetime") : s.replace("T", " ").slice(0, 16);
};
const host = (u: string) => {
  try {
    return new URL(u).host.replace(/^www\./, "");
  } catch {
    return u;
  }
};

/** The formatted text (the HTML is made safe by studio/markdown.ts). */
export function MdDoc({ text, plain = false, className = "" }: { text: string; plain?: boolean; className?: string }) {
  const html = useMemo(() => (plain ? renderPlain(text) : renderMarkdown(text)), [text, plain]);
  return <article className={`md-doc ${className}`.trim()} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** The sources of a research, each a link in a new tab (only http, https or mailto). */
export function SourceList({ sources }: { sources: readonly string[] }) {
  const t = useTexts(JOBS);
  if (!sources.length) return null;
  return (
    <section className="rs-sources">
      <h3 className="sn-h">{t.sourcesN(sources.length)}</h3>
      <ol>
        {sources.map((u) => {
          const ok = safeHref(u);
          return (
            <li key={u}>
              {ok ? (
                <a href={ok} target="_blank" rel="noopener noreferrer">{/* not-text: a link's rel */}
                  <b>{host(u)}</b> <span>{u}</span>
                </a>
              ) : (
                <span>{u}</span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

type Meta = { research: ResearchView } | { upload: UploadView };

export function ResearchSheet({ folder, doc, onClose }: { folder: string; doc: DocOpen; onClose: () => void }) {
  const S = useSettings();
  const t = useTexts(JOBS);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = `${doc.kind}:${doc.id}`;

  useEffect(() => {
    let live = true;
    setMeta(null);
    setText(null);
    setError(null);
    (async () => {
      try {
        const [m, t] = await Promise.all([
          doc.kind === "research"
            ? call<{ research: ResearchView[] }>("research", { folder }).then((r) => {
                const x = (r.research ?? []).find((v) => v.id === doc.id);
                return x ? ({ research: x } as Meta) : null;
              })
            : call<{ uploads: UploadView[] }>("uploads", { folder }).then((r) => {
                const x = (r.uploads ?? []).find((v) => v.id === doc.id);
                return x ? ({ upload: x } as Meta) : null;
              }),
          fetch(docTextUrl(folder, doc)).then(async (r) => {
            if (!r.ok) throw new Error((await r.text().catch(() => "")) || textsIn(JOBS).textNotRead(doc.id, r.status));
            return r.text();
          }),
        ]);
        if (!live) return;
        setMeta(m);
        setText(t);
      } catch (e) {
        if (live) setError(saidError(e));
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folder, key]);

  // Esc closes the sheet; the canvas behind does not see the key, so its selection stays
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (sheetKey(e.key) !== "close") return;
      e.stopImmediatePropagation();
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const r = meta && "research" in meta ? meta.research : null;
  const u = meta && "upload" in meta ? meta.upload : null;
  const title = r?.title ?? u?.name ?? doc.id;
  const sources = r?.sources ?? [];
  const plain = doc.kind === "upload" && !isMarkdownName(u?.name ?? "");

  return (
    <aside className="bp-drawer ds-drawer st-reveal rs-drawer" aria-label={t.docLabel(doc.kind === "research", doc.id)} data-doc={doc.id}>
      <header className="ds-head">
        <div className="ds-title">
          <span className="sd-eyebrow">
            {doc.kind === "research" ? <b>{t.research}</b> : <>{t.yourFileHead}<b>{t.yourFileRest}</b></>}
          </span>
          <div className="ds-id">
            <span className="apt">{doc.id}</span>
            <span className="sn-kind">{doc.kind === "research" ? (r?.job ? t.researchTask : t.studioAgent) : u ? kindWords(u) : t.fileKind}</span>
          </div>
          <p className="sn-sheet-title">{title}</p>
        </div>
        <button type="button" className="sd-iconbtn bp-close" onClick={onClose} aria-label={t.closeDoc(doc.id)} title={t.closeEsc}>
          <Icon name="x" />
        </button>
      </header>
      <div className="ds-block rs-block">
        <div>
          <span className="k">{doc.kind === "research" ? t.madeBy : t.added}</span>
          <span className="v">{r ? researchBy(r, S.names.task) : u ? t.byYou : ""}</span>
        </div>
        <div>
          <span className="k">{t.date}</span>
          <span className="v num">{day(r?.created ?? u?.added)}</span>
        </div>
        <div>
          <span className="k">{doc.kind === "research" ? t.sources : t.size}</span>
          <span className="v num">{r ? sources.length : u ? sizeWords(u.size) : ""}</span>
        </div>
      </div>
      <div className="ds-body st-scroll rs-body">
        {error ? (
          <div className="st-alert st-alert--warning">{error}</div>
        ) : text === null ? (
          <p className="ds-none">{t.readingDoc(doc.id)}</p>
        ) : (
          <>
            {r?.asked && (
              <div className="ds-field rs-asked">
                <span className="k">{t.asked}</span>
                <span className="ds-quote">{r.asked}</span>
              </div>
            )}
            <MdDoc text={text} plain={plain} />
            <SourceList sources={sources} />
          </>
        )}
      </div>
    </aside>
  );
}
