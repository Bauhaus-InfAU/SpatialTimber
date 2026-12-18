// The one-button pipeline's settings and the archive's readiness for the page (T028, H341): read with the project
// (`pipeline_read`), each change shown at once and stored a moment later (`pipeline_write`; a drag of the mixer stores
// once it rests), what each step last ran with (`made`, read again after every run), and the archive's readiness for the
// project's criteria (`archive_ready`, read when the project opens, when the criteria change and when the Apartments
// card opens).
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { ArchiveReady } from "../api";
import { DEFAULT_PIPELINE, pipelineOf } from "../studio/pipeline";
import type { Made, PipelineSettings } from "../studio/pipeline";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { FRAME } from "../texts/frame";
import { saidError } from "../texts/server";

const SAVE_MS = 400;

export type PipelineCtl = {
  settings: PipelineSettings;
  made: Made;
  /** read from the server (false before the first answer and on a server without the routes) */
  loaded: boolean;
  set: (next: PipelineSettings) => void;
  reload: () => Promise<void>;
  ready: ArchiveReady | null;
  /** the readiness is being read (or checked, when nothing is kept for the key) */
  checking: boolean;
  readReady: () => Promise<void>;
  /** Floor's `made` after a Run took a floor plan */
  floorMade: (entry: NonNullable<Made["floor"]>) => Promise<void>;
  /** what a step of a Run just ran with, shown at once (the server's stamp is read a moment later; after a fill the
   *  server can be busy for seconds, and the step must not show its old reason meanwhile) */
  noteMade: (part: Partial<Made>) => void;
};

export function usePipeline(folder: string | null, criteriaStamp: string, say: (m: string, err?: boolean) => void): PipelineCtl {
  const [settings, setSettings] = useState<PipelineSettings>(DEFAULT_PIPELINE);
  const [made, setMade] = useState<Made>({});
  const [loaded, setLoaded] = useState(false);
  const [ready, setReady] = useState<ArchiveReady | null>(null);
  const [checking, setChecking] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const key = useRef(folder);
  key.current = folder;

  const reload = useCallback(async () => {
    if (!folder) return;
    try {
      const r = await api.pipelineRead(folder);
      if (key.current !== folder) return;
      setSettings(pipelineOf(r.settings));
      setMade((r.made ?? {}) as Made);
      setLoaded(true);
    } catch {
      /* an older server: the defaults, nothing stored */
    }
  }, [folder]);

  useEffect(() => {
    setSettings(DEFAULT_PIPELINE);
    setMade({});
    setLoaded(false);
    setReady(null);
    void reload();
  }, [reload]);

  const readReady = useCallback(async () => {
    if (!folder) return;
    setChecking(true);
    try {
      const r = await api.archiveReady(folder);
      if (key.current === folder) setReady(r);
    } catch {
      if (key.current === folder) setReady(null);
    } finally {
      if (key.current === folder) setChecking(false);
    }
  }, [folder]);
  useEffect(() => {
    void readReady();
  }, [readReady, criteriaStamp]);

  const set = useCallback(
    (next: PipelineSettings) => {
      setSettings(next);
      if (!folder) return;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        api.pipelineWrite(folder, { settings: next }).then(
          (r) => key.current === folder && setMade((r.made ?? {}) as Made),
          (e) => say(textsIn(FRAME).settingsNotStored(saidError(e)), true),
        );
      }, SAVE_MS);
    },
    [folder, say],
  );

  const floorMade = useCallback(
    async (entry: NonNullable<Made["floor"]>) => {
      if (!folder) return;
      try {
        const r = await api.pipelineWrite(folder, { made: { floor: entry } });
        if (key.current === folder) setMade((r.made ?? {}) as Made);
      } catch {
        /* the bar then cannot name "its settings changed" for this floor plan */
      }
    },
    [folder],
  );

  const noteMade = useCallback((part: Partial<Made>) => setMade((m) => ({ ...m, ...part })), []);

  return { settings, made, loaded, set, reload, ready, checking, readReady, floorMade, noteMade };
}
