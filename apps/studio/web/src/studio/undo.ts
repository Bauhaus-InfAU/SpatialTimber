// One undo for the whole studio (T022, H308; IN82 part 2; the architect's review round 3, R34: "i want a general ctrl z ctrl y
// functionally"). One history of every edit, in the order made, whatever step made it: the building (the outline, a
// core, a support, the grid, a pick, the storeys and the mix), the apartment walls outside (Floor), an apartment's plan
// inside (Apartments, Walls), the windows, the strokes of a sketch. Ctrl+Z undoes the newest, Ctrl+Y and Ctrl+Shift+Z
// redo; a new edit clears what could be redone. Each kind of edit keeps its own state as before (the editor's steps,
// the windows' steps, the building's inputs); an entry here names which kind made it (`domain`), where (`scope`: an
// apartment, a subdivision) and in words, and the kind's handler undoes or redoes it. Undoing a change of the building
// after a later step ran brings back the design in use before it (H300's rule, studio/chain.ts): nothing is deleted.
// No React here: the journal (pure functions, tested), one store for the page, and the keys.

import { textsIn } from "@spatialtimber/ui/src/lang";
import { EDITOR } from "../texts/editor";

/** One edit as the history keeps it. `data` is the kind's own (the building's inputs before and after, a stroke). */
export type Entry = { id: number; domain: string; scope: string | null; words: string; at: number; data?: unknown };
/** What can be undone (newest last) and what can be redone (the next to redo last). */
export type Journal = { done: Entry[]; undone: Entry[] };

export const EMPTY: Journal = { done: [], undone: [] };
/** The edits kept: older ones are forgotten. */
export const KEEP = 200;

/** A new edit: kept on top; what could be redone is gone. With `merge` (a drag sends a change per pointer move) it
 *  replaces the newest entry when that one is of the same kind and place and was made at most `merge` ms before: one
 *  drag, one step. The merged entry keeps its first `data.before` when both have one. */
export function record(j: Journal, e: Entry, merge = 0): Journal {
  const top = mergeable(j, e.domain, e.scope, e.at, merge);
  if (top) {
    const data = keepBefore(top.data, e.data);
    return { done: [...j.done.slice(0, -1), { ...e, id: top.id, data }], undone: [] };
  }
  return { done: [...j.done, e].slice(-KEEP), undone: [] };
}

/** The newest entry a new edit (`domain`, `scope`, made at `at`) would merge into, or null. */
export function mergeable(j: Journal, domain: string, scope: string | null, at: number, merge: number): Entry | null {
  const top = j.done[j.done.length - 1];
  return merge > 0 && top && j.undone.length === 0 && top.domain === domain && top.scope === scope && at - top.at <= merge ? top : null;
}

function keepBefore(a: unknown, b: unknown): unknown {
  if (a && b && typeof a === "object" && typeof b === "object" && "before" in a && "before" in b) return { ...(b as object), before: (a as { before: unknown }).before };
  return b;
}

/** The entry Ctrl+Z undoes, or null. */
export const toUndo = (j: Journal): Entry | null => j.done[j.done.length - 1] ?? null;
/** The entry Ctrl+Y redoes, or null. */
export const toRedo = (j: Journal): Entry | null => j.undone[j.undone.length - 1] ?? null;

/** The newest entry undone: it moves to what can be redone. */
export function undone(j: Journal): Journal {
  const e = toUndo(j);
  return e ? { done: j.done.slice(0, -1), undone: [...j.undone, e] } : j;
}
/** The entry to redo redone: it moves back on top. */
export function redone(j: Journal): Journal {
  const e = toRedo(j);
  return e ? { done: [...j.done, e], undone: j.undone.slice(0, -1) } : j;
}
/** The newest entry (to undo, or to redo with `which`) dropped: its kind can no longer undo or redo it. */
export function dropTop(j: Journal, which: "undo" | "redo"): Journal {
  return which === "undo" ? { ...j, done: j.done.slice(0, -1) } : { ...j, undone: j.undone.slice(0, -1) };
}
/** Every entry of a kind (and place, when given) dropped: an apartment closed, a sketch stored, another project. */
export function drop(j: Journal, domain: string, scope?: string | null): Journal {
  const keep = (e: Entry) => !(e.domain === domain && (scope === undefined || e.scope === scope));
  return { done: j.done.filter(keep), undone: j.undone.filter(keep) };
}
/** A kind undid its newest step by its own button (the edit card's chip, Esc right after a chain): the newest entry of
 *  it moves to what can be redone, so the keys stay in step with it. */
export function undidOwn(j: Journal, domain: string, scope: string | null): Journal {
  const i = lastIndex(j.done, domain, scope);
  if (i < 0) return j;
  return { done: [...j.done.slice(0, i), ...j.done.slice(i + 1)], undone: [...j.undone, j.done[i]] };
}
/** A kind redid a step by its own button: the entry to redo of it moves back on top. */
export function redidOwn(j: Journal, domain: string, scope: string | null): Journal {
  const i = lastIndex(j.undone, domain, scope);
  if (i < 0) return j;
  return { done: [...j.done, j.undone[i]], undone: [...j.undone.slice(0, i), ...j.undone.slice(i + 1)] };
}
function lastIndex(es: readonly Entry[], domain: string, scope: string | null): number {
  for (let i = es.length - 1; i >= 0; i--) if (es[i].domain === domain && es[i].scope === scope) return i;
  return -1;
}

/** The note at the foot after an undo or a redo. */
export const noteOf = (which: "undo" | "redo", e: Entry): string => (which === "undo" ? textsIn(EDITOR).undone(e.words) : textsIn(EDITOR).redone(e.words));

// ── the keys ──

export type UndoKeyLike = { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey?: boolean };
/** Ctrl+Z undo; Ctrl+Y and Ctrl+Shift+Z redo (Cmd on a Mac); anything else null. */
export function undoKeyOf(e: UndoKeyLike): "undo" | "redo" | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const k = e.key.toLowerCase();
  if (k === "z") return e.shiftKey ? "redo" : "undo";
  if (k === "y" && !e.shiftKey) return "redo";
  return null;
}
/** A field being typed in keeps its own undo (the browser's): an input that takes text, a text area, an editable box. */
export function typingIn(el: { tagName?: string; type?: string; isContentEditable?: boolean } | null | undefined): boolean {
  if (!el || !el.tagName) return false;
  if (el.isContentEditable) return true;
  const t = el.tagName.toUpperCase();
  if (t === "TEXTAREA") return true;
  if (t !== "INPUT") return false;
  const type = (el.type ?? "text").toLowerCase();
  return !["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"].includes(type);
}

// ── the page's one history ──

/** How a kind answers: done; gone (its state no longer has that step, e.g. the apartment was closed: the entry is
 *  dropped and the next one is tried); refused (it says why: the entry is dropped, nothing else happens). */
export type Outcome = "done" | "gone" | { refused: string };
export type Handler = { undo: (e: Entry) => Outcome | Promise<Outcome>; redo: (e: Entry) => Outcome | Promise<Outcome> };

let journal: Journal = EMPTY;
let nextId = 1;
let busy = false;
const handlers = new Map<string, Handler>();
const listeners = new Set<() => void>();
let sayNote: (msg: string, err?: boolean) => void = () => undefined;

function emit(): void {
  for (const l of listeners) l();
}

export const studioUndo = {
  /** The journal now (the tests, and a page that shows whether undo is possible). */
  now: (): Journal => journal,
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  /** Where the note at the foot goes (the page's toast). */
  setSay(fn: (msg: string, err?: boolean) => void): void {
    sayNote = fn;
  },
  /** A kind's handler; the newest registration of a kind wins. Returns the unregistration. */
  register(domain: string, h: Handler): () => void {
    handlers.set(domain, h);
    return () => {
      if (handlers.get(domain) === h) handlers.delete(domain);
    };
  },
  /** An edit made: kept on top, the redo list cleared (see `record`). */
  record(domain: string, scope: string | null, words: string, data?: unknown, merge = 0, at: number = Date.now()): void {
    journal = record(journal, { id: nextId++, domain, scope, words, at, data }, merge);
    emit();
  },
  /** A kind's steps as they are now (an apartment entered with the steps of its draft, steps a server refused dropped):
   *  its entries of `scope` replaced by one per step, on top. */
  seed(domain: string, scope: string | null, words: readonly string[], at: number = Date.now()): void {
    let j = drop(journal, domain, scope);
    for (const w of words) j = { done: [...j.done, { id: nextId++, domain, scope, words: w, at }].slice(-KEEP), undone: j.undone };
    journal = j;
    emit();
  },
  drop(domain: string, scope?: string | null): void {
    const j = drop(journal, domain, scope);
    if (j.done.length === journal.done.length && j.undone.length === journal.undone.length) return;
    journal = j;
    emit();
  },
  undidOwn(domain: string, scope: string | null): void {
    journal = undidOwn(journal, domain, scope);
    emit();
  },
  redidOwn(domain: string, scope: string | null): void {
    journal = redidOwn(journal, domain, scope);
    emit();
  },
  /** Everything forgotten (another project opened; the tests). */
  clear(): void {
    journal = EMPTY;
    busy = false;
    emit();
  },
  undo: (): Promise<Entry | null> => step("undo"),
  redo: (): Promise<Entry | null> => step("redo"),
};

/** Undo or redo the newest entry: its kind's handler acts; an entry whose kind is gone is dropped and the next one
 *  tried. One at a time: a key pressed while a step is under way (the server answering) is ignored. Resolves to the
 *  entry undone or redone, or null. */
async function step(which: "undo" | "redo"): Promise<Entry | null> {
  if (busy) return null;
  busy = true;
  try {
    for (;;) {
      const e = which === "undo" ? toUndo(journal) : toRedo(journal);
      if (!e) {
        sayNote(which === "undo" ? textsIn(EDITOR).nothingToUndo : textsIn(EDITOR).nothingToRedo);
        return null;
      }
      const h = handlers.get(e.domain);
      let out: Outcome;
      try {
        out = h ? await h[which](e) : "gone";
      } catch (err) {
        out = { refused: err instanceof Error ? err.message : String(err) };
      }
      if (out === "gone") {
        journal = dropTop(journal, which);
        emit();
        continue;
      }
      if (out !== "done") {
        journal = dropTop(journal, which);
        emit();
        sayNote(which === "undo" ? textsIn(EDITOR).cannotUndo(e.words, out.refused) : textsIn(EDITOR).cannotRedo(e.words, out.refused), true);
        return null;
      }
      // the entry may have been dropped or moved meanwhile (the handler's own bookkeeping): move it only if still on top
      const top = which === "undo" ? toUndo(journal) : toRedo(journal);
      if (top?.id === e.id) journal = which === "undo" ? undone(journal) : redone(journal);
      emit();
      sayNote(noteOf(which, e));
      return e;
    }
  } finally {
    busy = false;
  }
}

/** The page's keys: one listener before every other (capture), so Ctrl+Z and Ctrl+Y act on the one history in every
 *  step and no layer undoes on its own; a field being typed in keeps its own undo. Returns the removal. */
export function installUndoKeys(target: Pick<Window, "addEventListener" | "removeEventListener"> = window): () => void {
  const onKey = (e: KeyboardEvent) => {
    const which = undoKeyOf(e);
    if (!which) return;
    if (typingIn(e.target as HTMLInputElement | null)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    void (which === "undo" ? studioUndo.undo() : studioUndo.redo());
  };
  target.addEventListener("keydown", onKey as EventListener, true);
  return () => target.removeEventListener("keydown", onKey as EventListener, true);
}
