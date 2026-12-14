// The architect's click on a card of a part of the studio (EXTEND.md 3.4; route `card_act`) told to the parts of the page that
// follow it (H158): the windows layer takes the windows a card placed into the canvas's timeline, so Ctrl+Z takes them
// back (WINDOWS.md section 1, step W4). Whoever sends the click (the chat's turn cards, a job's windows cards) calls
// `cardActed` with the server's answer; a part listens with `onCardActed`.
import type { PartCard } from "./contract";

type Listener = (folder: string, card: PartCard) => void;
const listeners = new Set<Listener>();

/** Listen to the architect's clicks on the parts' cards; returns the way to stop listening. */
export function onCardActed(f: Listener): () => void {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

/** The server's answer to a click (`{card}` of `card_act`), told to every listener; anything else is ignored. */
export function cardActed(folder: string, answer: unknown): void {
  const c = (answer as { card?: unknown } | null)?.card as PartCard | undefined;
  if (!c || typeof c !== "object" || typeof c.id !== "string" || typeof c.part !== "string") return;
  for (const f of [...listeners]) {
    try {
      f(folder, c);
    } catch {
      /* a listener must not stop the others */
    }
  }
}

// The runs of the automatic windows the chat's desk verb made (`windows auto`, H164; a card `windows` under a reply):
// the windows layer takes each new one into the canvas's timeline, so Ctrl+Z undoes it. The chat tells every poll's
// runs (`windowsRunsSeen`); those already there when a project's chat is first read are old and not told.
type RunListener = (folder: string, run: string) => void;
const runListeners = new Set<RunListener>();
const seenRuns = new Map<string, Set<string>>();

/** Listen to new runs of the automatic windows from the chat; returns the way to stop listening. */
export function onWindowsRun(f: RunListener): () => void {
  runListeners.add(f);
  return () => {
    runListeners.delete(f);
  };
}

/** The runs under the chat's replies now (their ids): the new ones since the last call for this project told. */
export function windowsRunsSeen(folder: string, runs: readonly string[]): void {
  const seen = seenRuns.get(folder);
  if (!seen) {
    seenRuns.set(folder, new Set(runs));
    return;
  }
  for (const r of runs) {
    if (seen.has(r)) continue;
    seen.add(r);
    for (const f of [...runListeners]) {
      try {
        f(folder, r);
      } catch {
        /* a listener must not stop the others */
      }
    }
  }
}
