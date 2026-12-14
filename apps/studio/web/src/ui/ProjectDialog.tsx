// New project (a name; the folder defaults to the projects folder, never the repository) or open one (copied from
// studio/src/ui/ProjectDialog.tsx and changed here: no save; the name is set once, when the project is made).
import { useEffect, useState } from "react";
import { api } from "../api";
import type { ProjectListItem } from "../studio/contract";
import { slug } from "../studio/project";
import { useSettings } from "./useSettings";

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
  const [tab, setTab] = useState(mode);
  const [name, setName] = useState("");
  const [folder, setFolder] = useState("");
  const [touched, setTouched] = useState(false);
  const [from, setFrom] = useState<string | null>(null);
  const [list, setList] = useState<ProjectListItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sep = root && root.includes("/") && !root.includes("\\") ? "/" : "\\";
  const defaultFolder = (n: string) => (root ? `${root.replace(/[\\/]+$/, "")}${sep}${slug(n || "project")}` : "");

  useEffect(() => {
    api.projects().then((r) => setList(r.projects ?? [])).catch(() => setList([]));
  }, []);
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
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sd-modal" role="dialog" aria-modal="true" aria-label={tab === "new" ? "New project" : "Open project"} onClick={() => canClose && onClose()}>
      <div className="sd-dialog st-card" onClick={(e) => e.stopPropagation()}>
        <div className="sd-dialog-head">
          <div className="st-seg sn-dialog-seg">
            <button className={tab === "new" ? "active" : ""} onClick={() => setTab("new")}>New project</button>
            <button className={tab === "open" ? "active" : ""} onClick={() => setTab("open")}>Open</button>
          </div>
          <span className="sd-railsub">
            {tab === "new" ? `A project holds the building, its subdivisions, its ${S.names.knowledge}, the conversation and the ${S.names.tasks.toLowerCase()}. The server saves every step.` : "Open a project of the new studio."}
          </span>
        </div>
        {tab === "new" && (
          <>
            <label className="st-field">
              <span className="st-flabel">Project name</span>
              <input
                className="st-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && name.trim() && void go(() => onNew(name.trim(), touched ? folder : undefined, from?.trim() || undefined))}
                placeholder="for example Haus A Weimar"
                autoFocus
              />
            </label>
            <label className="st-field">
              <span className="st-flabel">Project folder</span>
              <input className="st-input mono" value={folder} onChange={(e) => { setFolder(e.target.value); setTouched(true); }} spellCheck={false} />
              <span className="st-help">Outside this repository; a new or empty folder.</span>
            </label>
            {from === null ? (
              <button type="button" className="sn-linkbtn sn-from" onClick={() => setFrom("")}>
                start from a project of the current studio
              </button>
            ) : (
              <label className="st-field">
                <span className="st-flabel">Project of the current studio</span>
                <input className="st-input mono" value={from} onChange={(e) => setFrom(e.target.value)} spellCheck={false} placeholder="its folder" autoFocus />
                <span className="st-help">Its building and chosen subdivision start this project; the {S.names.knowledge} starts from the master copy. The old project is only read.</span>
              </label>
            )}
          </>
        )}
        {tab === "open" && (
          <div className="sd-projects">
            {list.length === 0 && <p className="sd-railsub">No project in {root ?? "the projects folder"} yet.</p>}
            {list.map((p) => (
              <button key={p.folder} className="sd-proj" disabled={busy} onClick={() => void go(() => onOpen(p.folder))}>
                <span>{p.name}</span>
                <span className="num">
                  {p.subdivisions !== undefined ? `${p.subdivisions} subdivision${p.subdivisions === 1 ? "" : "s"} · ` : ""}
                  {p.updated?.replace("T", " ").slice(0, 16)}
                </span>
              </button>
            ))}
          </div>
        )}
        {err && <div className="st-alert st-alert--warning">{err}</div>}
        <div className="sd-dialog-actions">
          {canClose && <button className="st-btn st-btn--secondary" onClick={onClose}>Cancel</button>}
          {tab === "new" && (
            <button className="st-btn st-btn--primary" disabled={busy || !name.trim()} onClick={() => void go(() => onNew(name.trim(), touched ? folder : undefined, from?.trim() || undefined))}>
              {busy ? "Working ..." : "Start the project"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
