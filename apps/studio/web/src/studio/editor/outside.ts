// The outside level's history (EDITOR.md 2.8, 2.9, 3.1; package P5): one history per subdivision, kept by the page,
// of the architect's steps on the apartment walls (`floor.ts` FloorStep), replayed from the subdivision's start state and
// compiled to the server's ops; undo and redo; a step that changes nothing is none; the steps the server refuses are
// dropped with their reasons. While it holds steps the subdivision has unsaved wall changes: entering an apartment is
// refused (the plans inside would no longer match their outlines). A drag of an apartment wall asks the server about
// each step it reaches; releasing on a step the server refused snaps back to the last one it allowed.
import { enterRefused } from "./check";
import { dropRefused, replayFloor } from "./floor";
import type { FloorOp, FloorOutcome, FloorState, FloorStep } from "./floor";
import { applyFloor } from "./floor";

/** `state` and `ops`: after the first `at` steps. */
export type FloorHistory = { start: FloorState; steps: FloorStep[]; at: number; state: FloorState; ops: FloorOp[] };

export function floorHistory(start: FloorState, steps: FloorStep[] = [], at?: number): FloorHistory {
  const a = Math.max(0, Math.min(at ?? steps.length, steps.length));
  const r = replayFloor(start, steps.slice(0, a));
  return { start, steps, at: a, state: r.state, ops: r.ops };
}

export const floorSteps = (h: FloorHistory): FloorStep[] => h.steps.slice(0, h.at);
export const canUndoFloor = (h: FloorHistory) => h.at > 0;
export const canRedoFloor = (h: FloorHistory) => h.at < h.steps.length;
export const undoFloor = (h: FloorHistory): FloorHistory => (canUndoFloor(h) ? floorHistory(h.start, h.steps, h.at - 1) : h);
export const redoFloor = (h: FloorHistory): FloorHistory => (canRedoFloor(h) ? floorHistory(h.start, h.steps, h.at + 1) : h);

/** A step on the state now: kept (stamped, the redo tail dropped) only when it changed something. */
export function pushFloor(h: FloorHistory, step: FloorStep, words: string, t: string = new Date().toISOString()): { history: FloorHistory; outcome: FloorOutcome } {
  const outcome = applyFloor(h.state, step);
  if (!outcome.changed) return { history: h, outcome };
  const steps = [...floorSteps(h), { ...step, t, words } as FloorStep];
  return { history: { start: h.start, steps, at: steps.length, state: outcome.state, ops: outcome.op ? [...h.ops, outcome.op] : h.ops }, outcome };
}

/** The subdivision has unsaved wall changes. */
export const wallsUnsaved = (h: FloorHistory | null | undefined): boolean => !!h && h.at > 0;

/** Why entering an apartment is refused now (null: it is not). */
export const enterRefusal = (h: FloorHistory | null | undefined): string | null => (wallsUnsaved(h) ? enterRefused() : null);

/** The history without the steps whose ops the server refused (indices into `h.ops`) and without the steps that then no
 *  longer apply, each named with its reason; the redo tail goes. */
export function dropFloorRefused(h: FloorHistory, refused: readonly number[], why: Record<number, string> = {}): { history: FloorHistory; dropped: { step: FloorStep; why: string }[] } {
  if (!refused.length) return { history: h, dropped: [] };
  const r = dropRefused(h.start, floorSteps(h), refused, why);
  return { history: floorHistory(h.start, r.steps), dropped: r.dropped };
}

/** The history replayed on a new start state (the accepted designs changed): the steps that no longer apply dropped. */
export function rebase(h: FloorHistory, start: FloorState): FloorHistory {
  const r = dropRefused(start, floorSteps(h), []);
  return floorHistory(start, r.steps);
}

/** The steps a wall drag makes on release at `k`, given what the server said of each step of the drag (`server[k]`:
 *  null allowed, a string refused with that reason, absent not answered yet): `k` when allowed or not answered (the
 *  preview after the step drops it if the server refuses it then), else the last step toward `k` the server allowed
 *  (0: none), with the reason. */
export function releaseSteps(k: number, server: Readonly<Record<number, string | null>>): { k: number; why: string | null } {
  const said = server[k];
  if (said === undefined || said === null) return { k, why: null };
  const dir = Math.sign(k);
  for (let j = k - dir; j !== 0; j -= dir) if (server[j] === null) return { k: j, why: said };
  return { k: 0, why: said };
}
