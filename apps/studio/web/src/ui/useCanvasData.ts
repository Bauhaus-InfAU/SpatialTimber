// What the design canvas draws besides her subdivision: the accepted designs, proposals and working marks of the
// current subdivision (designs), and the comments (open ones always, archived ones on request).
import { useCallback, useEffect, useRef, useState } from "react";
import { api, call } from "../api";
import { normDesigns } from "../studio/normalize";
import { answerOrder } from "../studio/answerOrder";
import type { Anchor, AptDesigns, Comment, CommentSketch } from "../studio/contract";

export function useDesigns(folder: string | null, sid: string | null, say: (m: string, err?: boolean) => void) {
  const [map, setMap] = useState<Record<string, AptDesigns>>({});
  // the subdivision whose designs have been read at least once (the plan editor builds the floors' rooms from them)
  const [readFor, setReadFor] = useState<string | null>(null);
  const key = useRef("");
  key.current = `${folder}|${sid}`;
  // H372: an answer is taken only in the order the questions were sent (studio/answerOrder.ts): an older answer that
  // comes late (read before the fill put its designs in use) never replaces a newer one
  const order = useRef(answerOrder());
  // the number of the last question sent, and the highest one answered (taken, or failed): a read asked for at a
  // moment (the end of a fill) is in once `settled` reaches the number `asked()` gave then (studio/answerOrder.ts `readIn`)
  const asked = useRef(0);
  const [settled, setSettled] = useState(0);
  const load = useCallback(async () => {
    if (!folder || !sid) return;
    const k = `${folder}|${sid}`;
    const n = order.current.send();
    asked.current = n;
    try {
      const d = await api.designs(folder, sid);
      if (key.current === k && order.current.take(n)) setMap(normDesigns(d));
    } catch {
      /* the canvas keeps what it shows */
    } finally {
      if (key.current === k) {
        setReadFor(k);
        setSettled((x) => Math.max(x, n));
      }
    }
  }, [folder, sid]);
  useEffect(() => {
    order.current.reset();
    setMap({});
    void load();
  }, [load]);
  const run = useCallback(
    async (fn: () => Promise<unknown>, done: string) => {
      try {
        await fn();
        say(done);
      } catch (e) {
        say(e instanceof Error ? e.message : String(e), true);
      }
      await load();
    },
    [load, say],
  );
  return {
    map,
    /** the designs of this subdivision have been read (or tried) at least once */
    read: readFor === `${folder}|${sid}`,
    reload: load,
    /** the number of the last read asked for (taken at once after a `reload()`) */
    asked: () => asked.current,
    /** the highest read answered (H372: the run waits for the read asked at the fill's end before Walls starts) */
    settled,
    accept: (ids: string[]) => folder && run(() => api.accept(folder, ids), ids.length === 1 ? `${ids[0]} accepted` : `${ids.length} plans accepted`),
    acceptAll: (job: string) => folder && run(() => api.acceptAll(folder, job), `Every plan of ${job} accepted`),
    /** The architect's click: approve a design, or take the approval back (AR35); `card` when they clicked on an approval card */
    approve: (design: string, approved: boolean, card?: string | null) =>
      folder && run(() => api.designApprove(folder, design, approved, card), approved ? `${design} approved` : `The approval of ${design} is taken back`),
  };
}

export type DesignsCtl = ReturnType<typeof useDesigns>;

export function useComments(folder: string | null, sid: string | null, say: (m: string, err?: boolean) => void) {
  const [list, setList] = useState<Comment[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const load = useCallback(async () => {
    if (!folder || !sid) return;
    try {
      const r = await api.comments(folder, sid, true);
      setList(r.comments ?? []);
    } catch {
      /* keep */
    }
  }, [folder, sid]);
  useEffect(() => {
    setList([]);
    void load();
  }, [load]);
  const run = useCallback(
    async (fn: () => Promise<unknown>) => {
      try {
        await fn();
      } catch (e) {
        say(e instanceof Error ? e.message : String(e), true);
      }
      await load();
    },
    [load, say],
  );
  /** a comment: text, a sketch (AP24) or both; the comment, or why it was not stored (nothing is said aloud) */
  const store = async (text: string, anchor: Anchor, sketch?: Pick<CommentSketch, "floor" | "strokes" | "shown"> | null): Promise<{ comment: Comment } | { error: string }> => {
    if (!folder) return { error: "no project is open" };
    try {
      const r = sketch
        ? await call<{ comment: Comment }>("comment_add", { folder, subdivision: sid, text, anchor, sketch })
        : await api.commentAdd(folder, sid, text, anchor);
      await load();
      return r.comment ? { comment: r.comment } : { error: "the server returned no comment" };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  };
  const archived = (c: Comment) => !!c.archived || (c.status !== "open" && c.status !== undefined);
  return {
    all: list,
    open: list.filter((c) => !archived(c)),
    archivedCount: list.filter(archived).length,
    shown: showArchived ? list : list.filter((c) => !archived(c)),
    isArchived: archived,
    showArchived,
    setShowArchived,
    reload: load,
    store,
    /** a problem of the comments said in the toast */
    warn: (m: string) => say(m, true),
    /** the same, saying a failure in the toast; null when it failed */
    add: async (text: string, anchor: Anchor, sketch?: Pick<CommentSketch, "floor" | "strokes" | "shown"> | null) => {
      if (!folder) return null;
      const r = await store(text, anchor, sketch);
      if ("error" in r) {
        say(r.error, true);
        return null;
      }
      return r.comment;
    },
    edit: (id: string, text: string) => folder && run(() => api.commentEdit(folder, id, text)),
    archive: (id: string) => folder && run(() => api.commentArchive(folder, id)),
    /** The architect deletes a comment, with its sketch's picture (AP24) */
    remove: (id: string) => folder && run(() => call("comment_delete", { folder, id })),
  };
}

export type CommentsCtl = ReturnType<typeof useComments>;
