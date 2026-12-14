// The one brief of the project (AP10), read from the server while the panel is open (every 2.5 s, every 0.9 s while
// the orchestrator works, so its edits and hand edits show at once); each change is one small edit at once. Edits wait
// while a turn runs (the server refuses them then).
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { BriefOp } from "../api";
import type { BriefView, FileId } from "../brief/model";
import { settingsNow } from "../studio/settings";

const POLL_IDLE_MS = 2500;
const POLL_BUSY_MS = 900;

export function useBrief(folder: string | null, open: boolean, running: boolean, say: (m: string, err?: boolean) => void, firstTab: FileId = "goals") {
  const [view, setView] = useState<BriefView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<FileId>(firstTab);
  const viewRef = useRef<BriefView | null>(null);
  viewRef.current = view;

  const load = useCallback(
    async (force = false) => {
      if (!folder) return;
      try {
        const r = await api.briefRead(folder, force ? undefined : viewRef.current?.stamp);
        setError(null);
        if (!r.same) setView(r);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [folder],
  );

  useEffect(() => {
    if (open) void load(true);
  }, [folder, load, open]);
  useEffect(() => {
    if (!open || !folder) return;
    const t = setInterval(() => void load(), running ? POLL_BUSY_MS : POLL_IDLE_MS);
    return () => clearInterval(t);
  }, [folder, load, open, running]);

  const edit = useCallback(
    async (op: BriefOp) => {
      if (!folder) return false;
      if (running) {
        say("The studio agent is answering; your change waits until it has answered.", true);
        return false;
      }
      try {
        const r = await api.briefEdit(folder, op);
        if (r.brief) setView(r.brief);
        else void load(true);
        return true;
      } catch (e) {
        say(e instanceof Error ? e.message : String(e), true);
        void load(true);
        return false;
      }
    },
    [folder, load, running, say],
  );

  const reset = useCallback(async (files?: readonly FileId[]) => {
    if (!folder) return;
    try {
      await api.briefReset(folder, files);
      say(`${files ? files.join(", ") : `The ${settingsNow().names.knowledge}`}: set back to the standard; the replaced files are kept in brief/.history`);
    } catch (e) {
      say(e instanceof Error ? e.message : String(e), true);
    }
    await load(true);
  }, [folder, load, say]);

  /** IN75: one file takes the standard's current version over; the project's version is kept (named in the notice). */
  const takeOver = useCallback(async (file: FileId) => {
    if (!folder) return;
    try {
      const r = await api.briefTakeOver(folder, file);
      if (r.brief) setView(r.brief);
      say(`${file}: the standard is taken over${r.done?.kept ? `; the project's version is kept in ${r.done.kept}` : ""}`);
    } catch (e) {
      say(e instanceof Error ? e.message : String(e), true);
      void load(true);
    }
  }, [folder, load, say]);

  return { view, error, tab, setTab, edit, reset, takeOver, running, reload: () => load(true), folder };
}

export type BriefCtl = ReturnType<typeof useBrief>;
