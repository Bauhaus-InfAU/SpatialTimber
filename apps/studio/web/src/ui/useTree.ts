// The tree of variants as the page holds it (T022, H278; studio/tree.ts): read when the tree opens and again whenever the
// project changes while it is open (`stamp`); going back to a variant and naming one through the server's routes.
import { useCallback, useEffect, useRef, useState } from "react";
import { call } from "../api";
import { parseTree } from "../studio/tree";
import type { Tree } from "../studio/tree";

export type BackAnswer = { id: string; current: string | null; subdivision: string | null; step: string | null };
export type TreeCtl = {
  tree: Tree | null;
  error: string | null;
  busy: string | null;
  reload: () => Promise<void>;
  goBack: (id: string) => Promise<BackAnswer | null>;
  rename: (id: string, name: string) => Promise<boolean>;
};

export function useTree(folder: string | null, open: boolean, stamp: string, say: (msg: string, err?: boolean) => void): TreeCtl {
  const [tree, setTree] = useState<Tree | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const seq = useRef(0);
  const reload = useCallback(async () => {
    if (!folder) return;
    const k = ++seq.current;
    try {
      const t = parseTree(await call<unknown>("project_tree", { folder }));
      if (k === seq.current) {
        setTree(t);
        setError(null);
      }
    } catch (e) {
      if (k === seq.current) setError(e instanceof Error ? e.message : String(e));
    }
  }, [folder]);
  useEffect(() => {
    setTree(null);
  }, [folder]);
  useEffect(() => {
    if (open) void reload();
  }, [open, stamp, reload]);
  const goBack = useCallback(
    async (id: string): Promise<BackAnswer | null> => {
      if (!folder) return null;
      setBusy(id);
      try {
        const r = await call<BackAnswer>("variant_open", { folder, id });
        await reload();
        return r;
      } catch (e) {
        say(e instanceof Error ? e.message : String(e), true);
        return null;
      } finally {
        setBusy(null);
      }
    },
    [folder, reload, say],
  );
  const rename = useCallback(
    async (id: string, name: string): Promise<boolean> => {
      if (!folder) return false;
      try {
        await call("variant_name", { folder, id, name });
        await reload();
        return true;
      } catch (e) {
        say(e instanceof Error ? e.message : String(e), true);
        return false;
      }
    },
    [folder, reload, say],
  );
  return { tree, error, busy, reload, goBack, rename };
}
