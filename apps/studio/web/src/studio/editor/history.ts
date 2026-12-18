// One history per apartment (EDITOR.md 2.9): the editor's steps from the plan it started from, undo and redo (one drag
// one step, a split a step, a click that changes nothing none), replay, and the draft's form. The server keeps the plan
// and the steps (`subdivisions/S<n>/drafts/<apt>.json` with `editor`), so a reload replays the steps from the start
// plan; a draft without `editor` (the old paint editor) resumes as its stored plan without steps. Since N2 (walls as
// data, EDITOR2.md 6) the editor writes `stc-plan-editor@2`: its plans may hold room lines and free-standing walls
// (drawing format 2) and its steps are N1's with what N2 adds (`remove_wall` with `rest`); a draft of N1's editor
// (`stc-plan-editor@1`) replays as it always did, since every step of it means what it meant.
import { planStamp } from "./cells";
import type { EditPlan } from "./cells";
import { apply, startState, stepWords } from "./ops";
import type { Ctx, EditorState, Outcome, Step } from "./ops";
import { textsIn } from "@spatialtimber/ui/lang";
import { EDITOR_OPS } from "../../texts/editorOps";
import { inLang } from "./opsTexts";
import { opsTexts } from "./opsTexts";

const tx = opsTexts;
const EN = textsIn(EDITOR_OPS, "en");

export const EDITOR = "stc-plan-editor@2";
/** The editors whose drafts replay their steps: N1's (cells only) and N2's (walls as data). */
export const EDITORS: readonly string[] = ["stc-plan-editor@1", EDITOR];
/** The English of the two notes, for a test; `resume` gives them in the language shown. */
export const OLD_EDITOR_NOTE = EN.oldEditorNote;
export const REPLAY_NOTE = EN.replayNote;

/** `state` is the state after the first `at` steps (kept so a step never replays the whole history). */
export type History = { base: EditPlan; steps: Step[]; at: number; state: EditorState };

/** The states after each of the first `n` steps, replayed from the start plan (index 0: the start). */
export function replay(base: EditPlan, steps: readonly Step[], ctx: Ctx, n: number = steps.length): EditorState[] {
  const out: EditorState[] = [startState(base)];
  for (const s of steps.slice(0, n)) {
    const r = apply(out[out.length - 1], s, ctx);
    out.push(r.state);
  }
  return out;
}

export function stateAt(base: EditPlan, steps: readonly Step[], n: number, ctx: Ctx): EditorState {
  let st = startState(base);
  for (const s of steps.slice(0, n)) st = apply(st, s, ctx).state;
  return st;
}

export function startHistory(base: EditPlan, ctx: Ctx, steps: Step[] = [], at?: number): History {
  const a = Math.max(0, Math.min(at ?? steps.length, steps.length));
  return { base, steps, at: a, state: stateAt(base, steps, a, ctx) };
}

export const canUndo = (h: History) => h.at > 0;
export const canRedo = (h: History) => h.at < h.steps.length;
export const undo = (h: History, ctx: Ctx): History => (canUndo(h) ? { ...h, at: h.at - 1, state: stateAt(h.base, h.steps, h.at - 1, ctx) } : h);
export const redo = (h: History, ctx: Ctx): History => (canRedo(h) ? { ...h, at: h.at + 1, state: apply(h.state, h.steps[h.at], ctx).state } : h);

/** A step taken on the current state: kept (stamped with its time and its words in both languages, the redo tail dropped) only when it
 *  changed something. */
export function push(h: History, step: Step, ctx: Ctx, t: string = new Date().toISOString()): { history: History; outcome: Outcome } {
  const outcome = apply(h.state, step, ctx);
  if (!outcome.changed) return { history: h, outcome };
  // the words are kept with the draft and the saved design: English in `words`, the German beside it (`stepShown`)
  const said = (l: "en" | "de") => inLang(l, () => stepWords(h.state, step, outcome, ctx));
  const stamped = { ...step, t, words: said("en"), words_de: said("de") } as Step;
  return { history: { base: h.base, steps: [...h.steps.slice(0, h.at), stamped], at: h.at + 1, state: outcome.state }, outcome };
}

/** The steps that count (the redo tail left out). */
export const stepsOf = (h: History): Step[] => h.steps.slice(0, h.at);

/** What the page sends with a check or a save: the plan now, the start plan, every step with the place in them. */
export type EditorDraft = { editor: string; base: EditPlan; plan: EditPlan; ops: Step[]; at: number };

export function draftOf(h: History): EditorDraft {
  return { editor: EDITOR, base: h.base, plan: h.state.plan, ops: h.steps, at: h.at };
}

/** A draft as the server keeps it (`edits.read_draft`), at least these fields. */
export type StoredDraft = { editor?: string | null; base?: EditPlan | null; plan: EditPlan; ops?: unknown[] | null; at?: number | null };

/** A history resumed from a draft: the editor's draft (N1's or N2's, `EDITORS`) replays its steps from its start plan
 *  (`start` when it kept none); one without `editor`, or whose steps no longer give its plan, resumes as its stored
 *  plan without steps, with the note the edit card shows. */
export function resume(draft: StoredDraft, start: EditPlan, ctx: Ctx): { history: History; note: string | null } {
  if (!draft.editor || !EDITORS.includes(draft.editor)) return { history: startHistory(draft.plan, ctx), note: tx().oldEditorNote };
  const steps = (draft.ops ?? []).filter((o): o is Step => !!o && typeof o === "object" && typeof (o as { op?: unknown }).op === "string");
  const h = startHistory(draft.base ?? start, ctx, steps, typeof draft.at === "number" ? draft.at : steps.length);
  if (planStamp(h.state.plan) !== planStamp(draft.plan) || JSON.stringify(h.state.plan.furniture ?? null) !== JSON.stringify(draft.plan.furniture ?? null))
    return { history: startHistory(draft.plan, ctx), note: tx().replayNote };
  return { history: h, note: null };
}
