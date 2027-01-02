/** @jsxRuntime automatic */
// New project (a name; the folder defaults to the projects folder, never the repository) or open one (copied from
// studio/src/ui/ProjectDialog.tsx and changed here: no save; the name is set once, when the project is made).
// With no project open the studio starts on the list, the prepared Start projects first (the project lead, 2027-01-02);
// only where there is no project at all it starts on the form for a new one.
import { useEffect, useState } from "react";
import { api } from "../api";
import type { ProjectListItem } from "../studio/contract";
import { slug } from "../studio/project";
import { defaultShown, typedFolder } from "../studio/folderShown";
import { startsFirst } from "../studio/startOver";
import { useSettings } from "./useSettings";
import { useTexts } from "@spatialtimber/ui";
import { COMMON } from "../texts/common";
import { FRAME } from "../texts/frame";
import { saidError } from "../texts/server";

export function ProjectDialog({
  mode,
  root,
  canClose,
  onNew,
  onOpen,
  onClose,
}: {
  mode: "new" | "open";
  root: string | null;
  canClose: boolean;
  onNew: (name: string, folder?: string, fromStudio?: string) => Promise<unknown>;
  onOpen: (folder: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const S = useSettings();
  const t = useTexts(FRAME);
  const c = useTexts(COMMON);
  const [tab, setTab] = useState(mode);
  const [name, setName] = useState("");
  const [folder, setFolder] = useState("");
  const [touched, setTouched] = useState(false);
  const [from, setFrom] = useState<string | null>(null);
  const [list, setList] = useState<ProjectListItem[] | null>(null);      // null: not read yet
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // the field shows the folder from the projects folder on ("projects\\my project"), never the machine's path
  // (studio/folderShown.ts); a name typed there is sent as a name, which the server reads under its projects folder
  const defaultFolder = (n: string) => defaultShown(slug(n || "project"), root);
  const start = () => onNew(name.trim(), touched && folder.trim() ? typedFolder(folder, root) : undefined, from?.trim() || undefined);

  useEffect(() => {
    const have = (ps: ProjectListItem[]) => {
      setList(startsFirst(ps));
      if (!ps.length && !canClose) setTab("new");
    };
    api.projects().then((r) => have(r.projects ?? [])).catch(() => have([]));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!touched) setFolder(defaultFolder(name));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, touched, root]);

  async function go(fn: () => Promise<unknown>) {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      onClose();
    } catch (e) {
      setErr(saidError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sd-modal" role="dialog" aria-modal="true" aria-label={tab === "new" ? t.newProject : t.dialogOpen} onClick={() => canClose && onClose()}>
      <div className="sd-dialog st-card" onClick={(e) => e.stopPropagation()}>
        <div className="sd-dialog-head">
          <div className="st-seg sn-dialog-seg">
            <button className={tab === "new" ? "active" : ""} onClick={() => setTab("new")}>{t.newProject}</button>
            <button className={tab === "open" ? "active" : ""} onClick={() => setTab("open")}>{c.open}</button>
          </div>
          {tab === "new" && <span className="sd-railsub">{t.dialogNewLead(S.names.knowledge, S.names.tasks)}</span>}
        </div>
        {tab === "new" && (
          <>
            <label className="st-field">
              <span className="st-flabel">{t.projectName}</span>
              <input
                className="st-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && name.trim() && void go(start)}
                placeholder={t.projectNameExample}
                autoFocus
              />
            </label>
            <label className="st-field">
              <span className="st-flabel">{t.projectFolder}</span>
              <input className="st-input mono" value={folder} onChange={(e) => { setFolder(e.target.value); setTouched(true); }} spellCheck={false} />
              <span className="st-help">{t.projectFolderHelp}</span>
            </label>
            {from === null ? (
              <button type="button" className="sn-linkbtn sn-from" onClick={() => setFrom("")}>
                {t.fromOld}
              </button>
            ) : (
              <label className="st-field">
                <span className="st-flabel">{t.fromOldLabel}</span>
                <input className="st-input mono" value={from} onChange={(e) => setFrom(e.target.value)} spellCheck={false} placeholder={t.fromOldPlaceholder} autoFocus />
                <span className="st-help">{t.fromOldHelp(S.names.knowledge)}</span>
              </label>
            )}
          </>
        )}
        {tab === "open" && (
          <div className="sd-projects">
            {list?.length === 0 && <p className="sd-railsub">{t.noProjectYet}</p>}
            {list?.map((p, i) => (
              <button key={p.folder} className={`sd-proj${i > 0 && !p.start && list[i - 1].start ? " sd-proj--rest" : ""}`} disabled={busy} onClick={() => void go(() => onOpen(p.folder))}>
                <span>{p.name}</span>
                <span className="num">
                  {p.subdivisions !== undefined ? t.subdivisionsCount(p.subdivisions) : ""}
                  {p.updated?.replace("T", " ").slice(0, 16)}
                </span>
              </button>
            ))}
          </div>
        )}
        {err && <div className="st-alert st-alert--warning">{err}</div>}
        <div className="sd-dialog-actions">
          {canClose && <button className="st-btn st-btn--secondary" onClick={onClose}>{c.cancel}</button>}
          {tab === "new" && (
            <button className="st-btn st-btn--primary" disabled={busy || !name.trim()} onClick={() => void go(start)}>
              {busy ? c.working : t.startProject}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
