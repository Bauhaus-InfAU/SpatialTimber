// The page's side of the one undo (H308, IN82 part 2; studio/undo.ts): the keys for every step, the note at the foot,
// the history forgotten when another project opens, and the building's handler. A change of the building is recorded
// with its inputs before and after; undone, the inputs before are shown and saved into the building in use (H300's
// rule, studio/chain.ts), and a change that started a new version from a fixed one (the steps after it emptied) brings
// back the design in use before it: its subdivision is opened again, which makes its building the one in use. Nothing
// is deleted: the new version stays, as a variant in the tree, and Ctrl+Y brings it back.
import { useEffect, useRef } from "react";
import { textsIn } from "@spatialtimber/ui/lang";
import type { MutableRefObject } from "react";
import type { BuildingInputs } from "../building/model";
import { buildingChangeWords } from "../studio/buildingWords";
import { shownInUse, supportsOnly, supportsRoot } from "../studio/chain";
import type { BuildingVersion } from "../studio/contract";
import type { OpenedProject } from "../studio/project";
import { saveTarget } from "../studio/stages";
import type { SaveTarget, Shown } from "../studio/stages";
import { installUndoKeys, mergeable, studioUndo } from "../studio/undo";
import type { Entry, Outcome } from "../studio/undo";
import { EDITOR } from "../texts/editor";
import type { Building, BuildingRecord, MayChange } from "./useBuilding";

/** A drag sends a change per pointer move: changes at most this far apart are one step of the undo. */
export const BUILDING_MERGE_MS = 600;

/** A change of the building as the history keeps it. `on`: the version shown when it was made; `leave`: set on the
 *  first change of a fixed version (it starts a new version and empties the steps after it), with the subdivision that
 *  was in use. */
export type BuildingEdit = { before: { b: BuildingInputs; on: string | null; leave: { from: string; sub: string | null } | null }; after: BuildingInputs };

/** The keys, the note at the foot (the page's toast) and a fresh history for every project opened. */
export function useStudioUndoKeys(say: (msg: string, err?: boolean) => void, projectKey: string): void {
  useEffect(() => installUndoKeys(), []);
  useEffect(() => studioUndo.setSay(say), [say]);
  useEffect(() => studioUndo.clear(), [projectKey]);
}

/** Whether an entry made on version `on` still belongs to the building in use `inUse`: the same version, or the new
 *  version a first change of `on` made (`created`). */
export function sameDesign(on: string | null, inUse: string, created: { id: string; from: string } | null, vs: readonly BuildingVersion[] = []): boolean {
  // IN94 (H328): versions a change of the supports made belong to the design they came from (undo goes back through them)
  return !on || on === inUse || (!!created && created.from === on && created.id === inUse) || (vs.length > 0 && supportsRoot(on, vs) === supportsRoot(inUse, vs));
}

/** What undoing (or redoing) a change of the building does, decided from the project as the page has it: open the
 *  subdivision that was in use before a change that left a fixed version (`open`), or show and save inputs into the
 *  building in use (`put`, with the save target the Building step would use), or nothing, with the reason. */
export type BuildingStep = { kind: "open"; sub: string } | { kind: "put"; b: BuildingInputs; target: SaveTarget | null } | { kind: "refused"; why: string } | { kind: "gone" };
export function buildingStep(which: "undo" | "redo", d: BuildingEdit, o: Pick<OpenedProject, "buildingInUse" | "current" | "buildings"> | null, created: { id: string; from: string } | null, choosing = false): BuildingStep {
  if (!o) return { kind: "gone" };
  if (choosing) return { kind: "refused", why: textsIn(EDITOR).subdivisionBeingChosen };
  const leaves = !!d.before.leave;
  if (!(which === "redo" && leaves) && !sameDesign(d.before.on, o.buildingInUse, created, o.buildings))
    return { kind: "refused", why: textsIn(EDITOR).madeOnOtherBuilding(d.before.on, o.buildingInUse) };
  if (which === "undo" && d.before.leave?.sub) return { kind: "open", sub: d.before.leave.sub };
  const target = saveTarget(shownInUse(false, { building: o.buildingInUse, subdivision: o.current }, o.buildings));
  return { kind: "put", b: which === "undo" ? d.before.b : d.after, target };
}

type Ctx = {
  b: Building;
  opened: OpenedProject | null;
  shown: Shown | null;
  created: MutableRefObject<{ id: string; from: string } | null>;
  choosing: boolean;
  saveBuilding: (b: BuildingInputs, target: SaveTarget | null) => void;
  /** asked before the building in use changes (ui/LocksDialog.tsx): null when it may */
  mayChange?: MayChange;
  /** open a subdivision and show the Building step (the page's `openSubdivision(id, true)`) */
  openSubdivision: (id: string) => Promise<boolean>;
  /** show the Building step (an undone change of the building is shown where it was made) */
  showBuilding: () => void;
};

/** The building's part of the one undo: returns what the drawing calls for every change (`useBuilding`'s `onRecord`). */
export function useBuildingUndo(ctx: Ctx): BuildingRecord {
  const ref = useRef(ctx);
  ref.current = ctx;
  // the version a first change has left (its later changes, until the server names the new version, start nothing)
  const leaving = useRef<string | null>(null);
  const shownKey = `${ctx.shown?.version ?? ""}|${ctx.shown?.edit ?? ""}`;
  useEffect(() => {
    const sh = ref.current.shown;
    if (!sh || sh.edit !== "new" || sh.version !== leaving.current) leaving.current = null;
  }, [shownKey]);

  useEffect(() => {
    const act = async (which: "undo" | "redo", e: Entry): Promise<Outcome> => {
      const c = ref.current;
      const st = buildingStep(which, e.data as BuildingEdit, c.opened, c.created.current, c.choosing);
      if (st.kind === "gone") return "gone";
      if (st.kind === "refused") return { refused: st.why };
      if (st.kind === "open") {
        // the design in use before the change: its subdivision, and with it its building (the drawing follows it)
        leaving.current = null;
        const ok = await c.openSubdivision(st.sub);
        return ok ? "done" : { refused: textsIn(EDITOR).subdivisionNotOpened(st.sub) };
      }
      const answer = c.mayChange?.(c.b.building, st.b) ?? null;
      if (answer && !(await answer)) return { refused: textsIn(EDITOR).locksKept };
      c.b.restore(st.b, (y) => c.saveBuilding(y, st.target));
      c.showBuilding();
      return "done";
    };
    return studioUndo.register("building", { undo: (e) => act("undo", e), redo: (e) => act("redo", e) });
  }, []);

  return (before, after) => {
    const c = ref.current;
    const sh = c.shown;
    let leave: BuildingEdit["before"]["leave"] = null;
    // IN94 (H328): a change of the supports keeps the design, so its undo puts the supports back (no subdivision to reopen)
    if (sh?.edit === "new" && leaving.current !== sh.version && !supportsOnly(before, after)) {
      leave = { from: sh.version, sub: c.opened?.current ?? null };
      leaving.current = sh.version;
    }
    const at = Date.now();
    const top = mergeable(studioUndo.now(), "building", null, at, BUILDING_MERGE_MS);
    const first = top ? (top.data as BuildingEdit).before.b : before;
    const data: BuildingEdit = { before: { b: before, on: sh?.version ?? null, leave }, after };
    studioUndo.record("building", null, buildingChangeWords(first, after), data, BUILDING_MERGE_MS, at);
  };
}
