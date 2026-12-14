// The page's two stages and the way between them (DESIGN.md section 6): stage "building" (steps 0 to 2 of the step bar:
// the building, the brief and the options of the generator) and stage "design" (steps 3 to 5 on the current
// subdivision). The step bar moves between them (`step`, IN76, H272): step 0 shows the building fixed, steps 1 and 2 open
// it for a change; a subdivision chosen in step 2 becomes the current one and the page stays on step 2. Opening another
// subdivision and coming back restores the selection and the open sheet where the architect left them; the designs, comments
// and jobs come from the server anyway.
//
// The building (AP18): a version of the building is fixed once a subdivision is chosen on it. "Choose another
// subdivision" shows the building of the subdivision the architect came from, fixed (Generate still works). "Change the
// building" opens the building step to change it: the version not fixed yet when there is one, else the building
// The architect came from, whose first change makes the next version (the server copies it); leaving without a change makes
// nothing. `shownBuilding` says which version the page shows and how it may be changed.
import type { BuildingVersion, SelectionItem, SubdivisionRef } from "./contract";
import { draftOf, nextVersionId, versionOf } from "./project";

export type Left = { selection: SelectionItem[]; sheet: string | null };
export type Workspace = {
  stage: "building" | "design";
  /** the folded strip is opened (lists the subdivisions) */
  strip: boolean;
  current: string | null;
  /** the subdivision the architect came from when they went back to the building step */
  returnTo: string | null;
  /** the building step was opened to change the building ("Change the building"), not only to choose another subdivision */
  changing: boolean;
  selection: SelectionItem[];
  sheet: string | null;
  left: Record<string, Left>;
};

export type StageEvent =
  | { type: "opened"; current: string | null }
  | { type: "cleared" }
  | { type: "chosen"; id: string; stay?: boolean }
  | { type: "step"; building: boolean; changing: boolean }
  | { type: "open"; id: string }
  | { type: "chooseAnother" }
  | { type: "changeBuilding" }
  | { type: "back" }
  | { type: "strip"; open?: boolean }
  | { type: "select"; selection: SelectionItem[] }
  | { type: "sheet"; job: string | null };

export const initialWorkspace: Workspace = { stage: "building", strip: false, current: null, returnTo: null, changing: false, selection: [], sheet: null, left: {} };

function keep(w: Workspace): Record<string, Left> {
  return w.current ? { ...w.left, [w.current]: { selection: w.selection, sheet: w.sheet } } : w.left;
}

function enter(w: Workspace, id: string, left: Record<string, Left>): Workspace {
  const back = left[id];
  return { ...w, stage: "design", strip: false, current: id, returnTo: null, changing: false, selection: back?.selection ?? [], sheet: back?.sheet ?? null, left };
}

/** To the building step from the design (or, changing, from the building step itself): the way back is kept. */
function toBuilding(w: Workspace, changing: boolean): Workspace {
  if (w.stage === "building") return { ...w, changing: w.changing || changing };
  return { ...w, stage: "building", strip: false, returnTo: w.current, changing, left: keep(w) };
}

export function stageReducer(w: Workspace, e: StageEvent): Workspace {
  switch (e.type) {
    case "opened":
      return e.current ? { ...initialWorkspace, stage: "design", current: e.current } : { ...initialWorkspace };
    case "cleared":
      // H300: a change of the building left no subdivision in use: the building stage, nothing to return to
      return { ...w, stage: "building", current: null, returnTo: null, changing: true, selection: [], sheet: null, left: keep(w) };
    case "chosen":
      // chosen in step 2 and staying there: the current one, the building stage kept, the way to the design is to it
      if (e.stay && w.stage === "building") return { ...w, current: e.id, returnTo: e.id, left: keep(w), selection: [], sheet: null };
      return { ...enter(w, e.id, keep(w)), selection: [], sheet: null };
    case "step":
      if (e.building) return w.stage === "building" ? { ...w, changing: e.changing } : toBuilding(w, e.changing);
      if (w.stage === "design") return w;
      if (w.returnTo) return enter(w, w.returnTo, w.left);
      return w.current ? enter(w, w.current, keep(w)) : w;
    case "open":
      if (e.id === w.current && w.stage === "design") return { ...w, strip: false };
      return enter(w, e.id, keep(w));
    case "chooseAnother":
      return toBuilding(w, false);
    case "changeBuilding":
      return toBuilding(w, true);
    case "back":
      return w.returnTo ? enter(w, w.returnTo, w.left) : w;
    case "strip":
      return { ...w, strip: e.open ?? !w.strip };
    case "select":
      return { ...w, selection: e.selection };
    case "sheet":
      return { ...w, sheet: e.job };
    default:
      return w;
  }
}

/** Which version of the building the page shows, and how a change goes to the server: into the version not fixed yet
 *  (`edit: "draft"`), as the first change of a new version from `from` (`edit: "new"`), or not at all (`edit: null`,
 *  fixed: the canvas, the rail, the support tools, Undo, the template and Clear change nothing). */
export type Shown = { version: string; edit: "draft" | "new" | null; from: string | null };

export function shownBuilding(w: Workspace, vs: BuildingVersion[], subs: SubdivisionRef[]): Shown {
  const draft = draftOf(vs);
  const of = (sid: string | null) => {
    const s = sid ? subs.find((x) => x.id === sid) : undefined;
    return s ? versionOf(s) : null;
  };
  const newest = vs[vs.length - 1]?.id ?? "B1";
  if (w.stage === "design") return { version: of(w.current) ?? newest, edit: null, from: null };
  const base = of(w.returnTo) ?? of(w.current);
  if (!base) return draft ? { version: draft.id, edit: "draft", from: draft.from } : { version: newest, edit: null, from: null };   // before the first choice
  if (!w.changing) return { version: base, edit: null, from: null };   // choose another subdivision of the same building
  if (draft) return { version: draft.id, edit: "draft", from: draft.from };   // the version not fixed yet is continued
  return { version: base, edit: "new", from: base };
}

/** What the rail says about the version of the building shown (AP18), and whether it offers "Change the building". */
export function versionNote(shown: Shown | null, buildings: BuildingVersion[]): { text: string; change: boolean } {
  const plain = "Draw on the canvas or set here, then generate the subdivisions.";
  if (!shown) return { text: plain, change: false };
  const v = buildings.find((x) => x.id === shown.version);
  if (shown.edit === "new")
    return { text: `Your first change starts building ${nextVersionId(buildings)}, a copy of ${shown.from} that you change, generate and choose on; the subdivisions and designs of ${shown.from} stay as they are. Leave without a change and nothing new is made.`, change: false };
  if (shown.edit === "draft")
    return { text: v?.from ? `Building ${shown.version}, a new version from ${v.from}: it is fixed once you choose a subdivision on it.` : plain, change: false };
  const subs = v?.subdivisions ?? [];
  return { text: `Building ${shown.version} is fixed: ${subs.length > 1 ? `subdivisions ${subs.join(", ")} were` : `subdivision ${subs[0] ?? ""} was`} chosen on it. Generate again to choose another subdivision of it, or change the building, which starts a new version.`, change: true };
}

/** Where a change of the building goes: into a version not fixed yet, or as the first change of a new version from
 *  `from` (into the version not fixed yet once that change has made it). */
export type SaveTarget = { version: string } | { from: string };

/** The save target of what the page shows: none while the building is fixed. */
export function saveTarget(shown: Shown | null): SaveTarget | null {
  if (!shown || !shown.edit) return null;
  return shown.edit === "draft" ? { version: shown.version } : { from: shown.from ?? shown.version };
}
