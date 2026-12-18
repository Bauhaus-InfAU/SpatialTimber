/** @jsxRuntime automatic */
// The Documents panel (STEP2.md sections 6 and 7, "The architect's answers": no flags): the files the architect attached and the
// research of the project in one panel, opened by the Documents button beside Brief in the chat. Every item has Open
// (its readable form, never the original file) and Attach (it goes with the next message); an upload can be removed
// (its files stay in the project, it is no longer shown or given to an agent). Its third part, Tools of this project
// (agent-written tools the architect added to the toolbox, STEP2.md sections 5.3 and 7, H068): one row per tool with its
// title, current version and the line it serves; Open shows the plain explanation, the automatic checks and the script
// (read through `tool_file`); older versions are listed under the tool, each with its own Open. No Attach for tools, and
// no review (AP23: no tool reviewer). Open on a research, or on a text upload (txt, md, csv, json), shows it in the research
// sheet over the canvas, formatted (AP69, H167; ui/ResearchSheet.tsx); a PDF or a picture opens in a new tab.
import { useCallback, useEffect, useState } from "react";
import { useTexts } from "@spatialtimber/ui/src/lang";
import { call } from "../api";
import type { ResearchView, UploadView } from "../studio/contract";
import { kindWords, researchBy, researchChip, sizeWords, uploadChip, uploadInSheet, uploadOpenUrl } from "../studio/documents";
import type { DocChip } from "../studio/documents";
import { normToolbox } from "../studio/ptools";
import type { ToolboxTool } from "../studio/ptools";
import { Icon } from "./Header";
import { useOpenDoc } from "./ResearchSheet";
import { ToolsPart } from "./ToolsPart";
import { useSettings } from "./useSettings";
import { BRIEF2 } from "../texts/brief2";
import { CHAT } from "../texts/chat";

/** The panel is built (WP2): the Documents button and the panel show. */
export const DOCUMENTS_READY = true;

export type DocumentsPanelProps = {
  folder: string;
  open: boolean;
  onClose: () => void;
  /** chip keys already attached to the next message */
  attached?: ReadonlySet<string>;
  onAttach?: (c: DocChip) => void;
  /** changes when the chat added an upload, so the open panel reads the lists again */
  stamp?: number;
};

export function DocumentsButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const S = useSettings();
  const t = useTexts(BRIEF2);
  const tc = useTexts(CHAT);
  if (!DOCUMENTS_READY) return null;
  return (
    <button type="button" className={`sn-brief-btn${open ? " on" : ""}`} onClick={onToggle} title={t.documentsTitle}>
      {tc.name(S.names, "documents")}
    </button>
  );
}

const day = (s: string | null | undefined) => (s ? s.replace("T", " ").slice(0, 16) : "");

export function DocumentsPanel(props: DocumentsPanelProps) {
  const S = useSettings();
  const t = useTexts(BRIEF2);
  const tc = useTexts(CHAT);
  const { folder, open, attached, onAttach, stamp } = props;
  const openDoc = useOpenDoc();
  const [uploads, setUploads] = useState<UploadView[] | null>(null);
  const [research, setResearch] = useState<ResearchView[] | null>(null);
  const [tools, setTools] = useState<ToolboxTool[] | null>(null);
  const [openedTag, setOpenedTag] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const [u, r, t] = await Promise.all([
        call<{ uploads: UploadView[] }>("uploads", { folder }),
        call<{ research: ResearchView[] }>("research", { folder }),
        call<unknown>("tools", { folder }).catch(() => null),          // an older server without the toolbox: no tools
      ]);
      setUploads(u.uploads ?? []);
      setResearch(r.research ?? []);
      setTools(t ? normToolbox(t) : []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [folder]);
  useEffect(() => {
    if (open) void load();
  }, [open, load, stamp]);
  useEffect(() => {
    if (!open || !(uploads ?? []).some((u) => u.status === "reading")) return;
    const timer = setInterval(() => void load(), 1200);
    return () => clearInterval(timer);
  }, [open, uploads, load]);
  if (!DOCUMENTS_READY || !open) return null;
  const remove = async (id: string) => {
    try {
      await call("upload_remove", { folder, id });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    void load();
  };
  return (
    <aside className="dc-panel" aria-label={tc.name(S.names, "documents")}>
      <header className="dc-head">
        <b>{tc.name(S.names, "documents")}</b>
        <span>{t.documentsLead}</span>
        <button type="button" className="sd-iconbtn" aria-label={t.closeDocuments(S.names.documents)} onClick={props.onClose}>
          <Icon name="x" />
        </button>
      </header>
      {error && <p className="bc-error">{error}</p>}
      <section className="dc-part">
        <h4>{t.yourFiles}</h4>
        {uploads === null ? (
          <p className="dc-empty">{t.readingDots}</p>
        ) : uploads.length === 0 ? (
          <p className="dc-empty">{t.noFilesYet}</p>
        ) : (
          <ul>
            {uploads.map((u) => {
              const c = uploadChip(u);
              const url = u.status === "ready" ? uploadOpenUrl(folder, u) : null;
              return (
                <li key={u.id} className={`dc-row s-${u.status}`}>
                  <span className="dc-id">{u.id}</span>
                  <span className="dc-name" title={u.name}>{u.name}</span>
                  <span className="dc-meta">
                    {kindWords(u)} · {sizeWords(u.size)} · {day(u.added)}
                    {u.status !== "ready" && <span className="dc-state"> · {tc.uploadStatus(u.status)}</span>}
                  </span>
                  {u.status === "failed" && <span className="dc-why">{(u.problems ?? []).join("; ")}</span>}
                  <span className="dc-act">
                    {url && uploadInSheet(u) ? (
                      <button type="button" className="dc-open" onClick={() => openDoc({ kind: "upload", id: u.id })}>
                        {t.open}
                      </button>
                    ) : url ? (
                      <a href={url} target="_blank" rel="noreferrer">
                        {t.open}
                      </a>
                    ) : null}
                    {u.status === "ready" && onAttach && (
                      <button type="button" disabled={attached?.has(c.key)} onClick={() => onAttach(c)}>
                        {t.attach(!!attached?.has(c.key))}
                      </button>
                    )}
                    <button type="button" onClick={() => void remove(u.id)} title={t.removeTitle}>
                      {t.remove}
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className="dc-part">
        <h4>{t.researchHead}</h4>
        {research === null ? (
          <p className="dc-empty">{t.readingDots}</p>
        ) : research.length === 0 ? (
          <p className="dc-empty">{t.noResearchYet(S.names.task)}</p>
        ) : (
          <ul>
            {research.map((r) => {
              const c = researchChip(r);
              return (
                <li key={r.id} className="dc-row">
                  <span className="dc-id">{r.id}</span>
                  <span className="dc-name" title={r.asked ?? r.title}>{r.title}</span>
                  <span className="dc-meta">
                    {researchBy(r, S.names.task)} · {day(r.created)}
                    {(r.sources?.length ?? 0) > 0 ? t.sourcesCount(r.sources!.length) : ""}
                  </span>
                  <span className="dc-act">
                    <button type="button" className="dc-open" onClick={() => openDoc({ kind: "research", id: r.id })}>
                      {t.open}
                    </button>
                    {onAttach && (
                      <button type="button" disabled={attached?.has(c.key)} onClick={() => onAttach(c)}>
                        {t.attach(!!attached?.has(c.key))}
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <ToolsPart folder={folder} tools={tools} opened={openedTag} onOpen={setOpenedTag} />
    </aside>
  );
}
