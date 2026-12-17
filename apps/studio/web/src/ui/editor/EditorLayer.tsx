/** @jsxRuntime automatic */
// The plan editor inside an apartment (EDITOR.md sections 2 and 3, AP26, AP27; package P3): a canvas layer that lives in
// the Select tool and gets the pointer and key events before the canvas's own selection. Outside, a double-click (a
// double tap) on an apartment or Enter with it selected enters it: the others dim, the view fits it when it fills less
// than half of the canvas, the design it shows is the source (one that does not fit cannot be entered; none starts as
// one room), a draft started from the same design resumes with its steps. Inside, the architect moves the objects themselves:
// a wall dragged across itself in steps of 0.625 m (its limit and the reason at the row that stops it, the band in the
// colour of the room that grows, doors that would be dropped crossed out), a new wall drawn from a wall point (the end
// of a wall, shown as a handle near the pointer) divides a room once it reaches the opposite wall (AP28; a drag inside a
// room draws nothing, AP29), a door, the entrance and a piece of furniture dragged to where they snap. Since N1
// (EDITOR2.md 3.1 to 3.4, 3.7): a dragged wall pauses one step before each thing it would do (it meets another wall, a
// room is cut in two or gone, a door is dropped, the entrance moves), its words in amber, then goes on: past the old
// stop it lands on the next wall and the strip goes to the room that grows; only the outline stops it. Shift+click adds
// walls to the selection and dragging one moves them all; a press that moves along a wall marks a stretch of it, which
// then moves or goes on its own; a room divided by a new wall takes the type of the room it came from, its type list
// open beside its name (a click elsewhere keeps it). A click
// selects one object and its chips appear beside it (studio/editor/gestures.ts holds the order of what a press lands on,
// the thresholds per pointer and the keys). Every step goes through P1's model (studio/editor/ops.ts, history.ts) and is
// checked on the server at once (studio/editor/check.ts, latest wins); the edit card at the lower centre carries the
// check, Undo, Redo, Save as variant and discard. Esc cancels a drag, else clears the selection, else leaves; leaving
// keeps the draft. Two fingers pan and zoom the canvas at either level. Since N2 (walls as data, EDITOR2.md 2.2): the
// plan may hold room lines (drawn dashed) and free-standing walls (selected and deleted; moved with N3); a plan the
// studio cannot save yet (one with them, until P3) keeps Save greyed with the reason; Delete on a wall joins the two
// rooms as in N1 until then, and afterwards leaves the rest of the wall standing free (`plan.ts` LISTS_SAVED). Since N3
// (EDITOR2.md 4.1, 4.2, `studio/editor/chain.ts`): a drag on the floor of a room, or from a wall point, draws a wall chain
// on the 0.625 m grid (with Shift room lines), turning where the hand turns, crossing walls, ending free or on a wall;
// the rooms it would close are tinted while drawing, released they are made (the larger part keeps the room, the new
// one takes its type with its type list open), with no door; W starts a chain at the pointer with a click per corner
// (Enter, a double-click or a click on its start ends it, Esc ends it at its last corner, a second Esc undoes it); a
// selected free-standing wall shows a handle at each free end (dragged along, it lengthens or shortens the wall, across,
// it goes on as a chain), moves across itself like any wall and is deleted with Delete. Since N4 (EDITOR2.md 3.4, 3.6,
// 4.5; AP41): a marked stretch of a wall shows its chips beside it, open (O), wall (W, where it is open or carries a
// door), door (D: a door of the stretch's width) and remove; a selected wall gains open (O) or, a room line, wall (W);
// a selected door shows a handle at each end, dragged along it to widen or narrow the door; the Open kitchen is no
// longer refused a door (a kitchen opened to the living room is an open kitchen) and, once the studio saves room lines
// (`plan.ts` LISTS_SAVED, P3), no longer offered as a type. Since N5 (EDITOR2.md 4.4, `studio/editor/roommove.ts`): a
// room dragged by its name slides on the 0.625 m grid, one axis at a time (the hand turning adds a leg), the rooms it
// moves into flowing into the place it leaves; one step before a room would be cut in two it pauses with its words, then
// pushes that room along; the moving rooms are outlined in the accent, a pushed one in amber; Shift+click on names
// selects several rooms, which then move together, and the arrows move the selected rooms one step. An apartment is
// never entered before the page has read the designs (`view.designsRead`): until then the design it shows is not known,
// it would open from one room and its first check would write over the draft kept for its design; a double-click (or
// Enter, or a type picked from the overview) meanwhile waits, says so, and enters once they are read. Since H139 (AP53):
// one selected wall shows the clear distances from its faces to the next parallel walls on either side (a wall of the
// outline only on its inner side), live while it is dragged, kept clear of its length label and chips (`wallDimsNow`);
// a click inside a room on a wall of the apartment's outline (within the pick tolerance) selects that wall for its
// dimensions only (`Sel` kind `fixed`: no chips, it does not move), a click further into the room still selects the room. Its
// styles (styles/editor.css) are imported by the page's main.tsx: this module is imported by the node tests too (hence
// the automatic JSX runtime above).
import type { ChipOrigin } from "./OriginChip";
import { useEffect, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { ApiError, call } from "../../api";
import { ringsPath, roomFill, roomShort } from "../../design/model";
import type { Placed, XY } from "../../design/model";
import { LABEL, areaText, cellPx, detailOf, roomLabels } from "../../studio/canvasDraw";
import type { Detail, DrawnLists } from "../../studio/canvasDraw";
import { cellsOf, doorGroups, roomNames } from "../../studio/editor/cells";
import type { DoorGroup, EditBrief, EditPlan, Frame, XYg } from "../../studio/editor/cells";
import { editDrawing } from "../../studio/editDraw";
import { anchorAt, hitAt } from "../../studio/anchor";
import type { CanvasLayer, LayerHit, LayerKey, LayerPointer, LayerView } from "../../studio/layers";
import type { EditOverlay, EditStateOverlayFields, SelectionItem } from "../../studio/contract";
import { Checker, asShown, cardNotes, flagWords, furnitureNotes } from "../../studio/editor/check";
import type { CheckView, StateAnswer } from "../../studio/editor/check";
import { detailDoorWords, doorEndRange, doorOnWall, entranceDetails, entranceOf, groupAt, groupDetails, isEntranceFrom, isHandSet, spanOf } from "../../studio/editor/doors";
import type { DoorChange } from "../../studio/editor/doors";
import { boxOf, centreOf, flagsOf, panelOfBrief, programFromWorld, programInPlan, programOfRoom, roomUnder, shownPieces } from "../../studio/editor/furniture";
import type { FPiece, ProgramPiece, Shown } from "../../studio/editor/furniture";
import { FURNISH_NONE, badgeOf, furnishAnswered, furnishAsked, furnishOpened, geomKey, isStale } from "../../studio/editor/refurnish";
import type { Furnish } from "../../studio/editor/refurnish";
import { useSecond } from "../useSecond";
import {
  HOLD_MS, PICK_PX, REST_MS, boxInView, clickOf, cursorOf, detentSteps, dragOf, escapeAction, fillsLessThanHalf, gripOf, isDoubleTap, isDragMove, keyAction,
  pieceKeyMove, pinchView, pointerKind, pointsNear, restWords, roomKeyLeg, shiftClickOf, stretchOf, targetAt, wallKeySteps,
} from "../../studio/editor/gestures";
import type { Box, DragKind, HitInput, PointerKind, Sel, Target, View } from "../../studio/editor/gestures";
import { G_DEFAULT, OUT, cellWorldBox, gridToWorld, planToWorld, regionAt, worldToGrid } from "../../studio/editor/grid";
import { EDITOR, canRedo, canUndo, draftOf, push, redo, resume, startHistory, stepsOf, undo } from "../../studio/editor/history";
import { studioUndo } from "../../studio/undo";
import type { History } from "../../studio/editor/history";
import { dragAmount, moveRange, resolveWall, segmentsOfState } from "../../studio/editor/move";
import type { MoveEvent, MoveRange } from "../../studio/editor/move";
import { apply } from "../../studio/editor/ops";
import type { Ctx, EditorState, Outcome, Step } from "../../studio/editor/ops";
import { wallPointsOf } from "../../studio/editor/cut";
import { doorOnSpan, typesToOffer } from "../../studio/editor/rooms";
import { LISTS_SAVED, saveProblems } from "../../studio/editor/plan";
import type { WallPoint } from "../../studio/editor/cut";
import { chainBegin, chainCorner, chainCrossings, chainFollow, chainPoints, chainSides, chainStops, chainToCorner, closesAtStart, freeEnds, gridPoint, snapAlong, wallEnds } from "../../studio/editor/chain";
import type { ChainDraft } from "../../studio/editor/chain";
import { draftLegs, roomBegin, roomFollow, roomRange } from "../../studio/editor/roommove";
import type { LegAxis, RoomDraft, RoomEvent, RoomOutcome, RoomRange } from "../../studio/editor/roommove";
import { aptMap } from "../../studio/editor/grid";
import { bandOf, endsOf, findSegment, hitSegment, metres, refOf, roomWords, segmentId } from "../../studio/editor/segments";
import type { Axis, Segment, Stop } from "../../studio/editor/segments";
import { Chip, ChipRow, RoomChip, chipPlace, chipRowSize } from "./Chips";
import { DIM_BAND_PX, dimAlong, dimText, shiftDim, wallDimLine, wallDims } from "../../studio/dims";
import type { DimLine } from "../../studio/dims";
import { DimsSvg } from "../CanvasMarks";
import { PANEL_M } from "../../studio/walls";
import { screenBox } from "../../studio/boxPlace";
import { ringsBox } from "../../studio/reveal";
import { FloorHtml, FloorSvg, ensureFloor, floorCancel, floorDown, floorHidden, floorHistoryNow, floorKey, floorMove, floorRefuseEnter, floorUp, subscribeFloor } from "./FloorLevel";
import { enterRefusal } from "../../studio/editor/outside";
import { EditCard } from "./EditCard";
import type { SheetLink } from "../../studio/nameTag";
import type { DesignsToggle } from "../NameTag";
import { Grip, PlanBody, PlanDoors, PlanLabels } from "./PlanSvg";
import { DaylightRooms, useDaylightCovers } from "../DaylightLayer";
import { WindowsLivePlan } from "../WindowsLayer";

// ── what the page hands the layer (LayerView and the three seams of EDITOR.md section 6) ──

export type SaveAnswer = { job: string; design: string; variant: string; state: string; summary: string };

export type EditorView = LayerView & {
  /** set the canvas's selection (outside) */
  select: (items: SelectionItem[]) => void;
  /** fit the view to a world box (the stack's frame) */
  zoomTo: (box: Box) => void;
  /** her canvas's view and setting it (two fingers) */
  transform: View;
  setTransform: (t: View) => void;
  /** the design an apartment shows (accepted or previewed) and whether it fits its outline */
  sourceOf: (apt: string) => { design: string | null; drawing: Placed | null; fits: boolean };
  /** the canvas's cursor */
  setCursor?: (c: string) => void;
  /** the apartment's draft after leaving it: kept (the "draft" tag) or gone */
  onDraft?: (apt: string, kept: boolean) => void;
  /** a variant saved: the page lists and previews it */
  onSaved?: (apt: string, r: SaveAnswer) => void;
  /** outside (P5): the accepted design of an apartment and whether it fits (the rooms that follow start from it) */
  acceptedOf?: (apt: string) => { design: string | null; fits: boolean };
  /** outside: changes when the page has read the designs again (the floor's rooms are rebuilt from them) */
  designsKey?: string;
  /** outside: the page has read the designs at least once */
  designsRead?: boolean;
  /** outside: a walls save made `S<n+1>`; the page opens it and says `words` */
  onWallsSaved?: (r: WallsSaveAnswer, words: string) => void;
  /** outside (H300): the walls are moved in the Floor step, so the new subdivision starts without interiors (`walls_save`
   *  with `fresh`; a change of the subdivision empties Apartments and Walls) */
  fresh?: boolean;
  /** outside (H350): the walls between apartments are the open layer (Floor's edit of the outlines); false: they are not
   *  selectable or draggable and a click on them selects the apartment; absent (the try-out page): open */
  wallsOpen?: boolean;
  /** outside (H084): the design sheet a selected apartment's tag offers (that of its accepted design's task), or null */
  sheetFor?: (apt: string) => SheetLink | null;
  /** outside (H084): open a task's design sheet at one of its designs */
  openSheet?: (link: SheetLink) => void;
  /** outside (AP64): the designs button a selected apartment's chip carries beside the sheet icon (its number of designs,
   *  whether its list is open, the toggle), or null when it has no design */
  designsFor?: (apt: string) => DesignsToggle | null;
  /** outside (IN94, H328): a note in amber in a selected apartment's chip (a support in the middle of its facade), or null */
  noteFor?: (apt: string) => string | null;
  /** outside (H342): the lock and the bin a selected apartment's chip carries (L and Delete as buttons), or null */
  aptActsFor?: (apt: string) => AptChipActs | null;
  /** outside (D3 round 3, GL-P and GL-A): where a selected apartment's layout comes from, its variants to step through
   *  and the criteria it does not meet, or null without a design */
  originFor?: (apt: string) => ChipOrigin | null;
};
/** H342: the lock of an apartment's chip (locked, its title, the toggle) and its bin (null without an interior to take out). */
export type AptChipActs = { locked: boolean; title: string; onLock: () => void; onTakeOut: (() => void) | null };

/** `walls_save`'s answer as the page reads it. */
export type WallsSaveAnswer = {
  id: string;
  from: string;
  again?: boolean;
  not_fitting?: string[];
  carried?: { apartment: string; design: string; job: string; state: string }[];
  not_carried?: { apartment: string; why: string }[];
};

// ── the session inside one apartment, kept outside React so the layer's handlers reach it ──

type Zone = { title: string; outdoor: boolean | null };
type OpenAnswer = {
  subdivision: string;
  apartment: string;
  from: string | null;
  source: { design: string; job: string; variant: string; kind: string; title: string; concept: string | null } | null;
  plan: EditPlan;
  draft: { editor?: string | null; from: string | null; base: EditPlan | null; plan: EditPlan; ops: unknown[] | null; at: number | null } | null;
  brief: EditBrief;
  room_types: string[];
  zones: Zone[];
};

/** A wall drag (N1): `seg` the wall pressed (a stretch as a segment of its own), `walls` every wall moving (the pressed
 *  one, or every wall selected when it is one of them); the vertical ones `kv` steps, the horizontal ones `kh`; `k` the
 *  pressed wall's; `ranges` each axis's range one way, computed when the drag first goes that way; `held` the events one
 *  step past the detent the wall pauses at, `at` the events of the step it stands at, `stop` the outline when the
 *  pointer is past it. */
type WallDrag = {
  kind: "wall";
  seg: Segment;
  walls: Segment[];
  w0: XY;
  kv: number;
  kh: number;
  k: number;
  ranges: Partial<Record<string, MoveRange>>;
  held: MoveEvent[] | null;
  at: MoveEvent[];
  stop: Stop | null;
  outcome: Outcome | null;
};
type Drag =
  | WallDrag
  | { kind: "stretch"; seg: Segment; a0: number; from: number; to: number }
  | RoomDrag
  | ChainDrag
  | EndDrag
  | DoorEndDrag
  | { kind: "door"; side: XYg; to: XY; outcome: Outcome | null }
  | { kind: "entrance"; at: XY; outcome: Outcome | null }
  | { kind: "piece"; piece: Shown; m0: XY; by: XY; outcome: Outcome | null };

/** Rooms dragged by a name (N5, EDITOR2.md 4.4): `rooms` the rooms moving (the one pressed last), `w0` the world point
 *  pressed, `draft` the legs following the pointer, `legs` the step's legs now; `ranges` each leg's range one way,
 *  computed when the drag first goes that way (kept with the drag); `held` the events one step past the detent it
 *  pauses at, `at` the events of the step it stands at, `stop` the limit when the pointer is past it; `outcome` the step
 *  it would make. */
type RoomDrag = { kind: "room"; rooms: string[]; w0: XY; draft: RoomDraft; legs: XY[]; ranges: Partial<Record<string, RoomRange>>; held: RoomEvent[] | null; at: RoomEvent[]; stop: Stop | null; outcome: RoomOutcome | null };
/** A wall chain being drawn (N3, EDITOR2.md 4.1): by a drag, or in W mode (`w`) with a click per corner; `open` room
 *  lines (Shift); `outcome` the step it would make (its rooms tinted). */
type ChainDrag = { kind: "chain"; draft: ChainDraft; open: boolean; w: boolean; points: XY[]; outcome: Outcome | null };
/** A wall's end dragged along it (N3, EDITOR2.md 4.2): `at0` where the end was, `to` where it is now. */
type EndDrag = { kind: "end"; seg: Segment; end: "from" | "to"; at0: number; to: number; held: boolean; outcome: Outcome | null };
/** A door's end dragged along its line (N4, EDITOR2.md 3.6): the door's span (`line`, `lo`, `hi`), the end moving
 *  (`end`) and where it is now (`to`), within `min` to `max` (`doorEndRange`; `why` the words of the far stop, `stop`
 *  set while the pointer is past it); `outcome` the door step it would make. */
type DoorEndDrag = { kind: "door_end"; side: XYg; end: "lo" | "hi"; axis: Axis; line: number; lo: number; hi: number; to: number; min: number; max: number; why: string | null; stop: boolean; outcome: Outcome | null };

type Session = {
  folder: string;
  sid: string;
  apt: string;
  from: string | null;
  variant: string | null;
  status: "loading" | "ready" | "saving" | "error";
  error: string | null;
  brief: EditBrief | null;
  ctx: Ctx | null;
  types: string[];
  zones: string[];
  /** the plan the edit started from (the design's, or one room) */
  source: EditPlan | null;
  history: History | null;
  resumed: string | null;
  program: ProgramPiece[];
  /** the furnisher's busy state (IN82 part 4, H310; studio/editor/refurnish.ts): which plan the program's furniture is for,
   *  since when it is invalid, why the newest answer has none */
  furnish: Furnish;
  check: CheckView | null;
  sel: Sel | null;
  hover: { target: Target; rest: boolean } | null;
  drag: Drag | null;
  /** the room a new wall just divided off, its name waiting for a type (N1, EDITOR2.md 3.7: it took the type of the
   *  room it came from; its type list is open beside its name; a click elsewhere keeps the type) */
  fresh: string | null;
  list: boolean;
  last: { notes: string[]; refused: string | null } | null;
  folded: boolean;
  showFailed: boolean;
  /** the pointer in the plan's grid (the D key) and on the screen (the labels beside it) */
  pointer: XY | null;
  screen: { x: number; y: number } | null;
  /** Design performance on the canvas (PERFORMANCE.md 5.4, P3): the draft's items of every row with an overlay from the
   *  newest check that ended (`edit_state.overlay`, null for a malformed plan), and the step it is of (null before a
   *  check ended) */
  overlay: EditOverlay | null;
  overlaySeq: number | null;
  /** a W-mode chain was just ended by Esc: a second Esc right after undoes it (N3, EDITOR2.md 4.1) */
  justEnded: boolean;
};

let S: Session | null = null;
let checker: Checker | null = null;
const listeners = new Set<() => void>();
const emit = () => {
  for (const f of listeners) f();
};
const set = (next: Session | null) => {
  S = next;
  emit();
};
const patch = (p: Partial<Session>) => {
  if (S) set({ ...S, ...p });
};
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};
// the same snapshot on a server render (the node tests render the layer, H139)
const useSession = () => useSyncExternalStore(subscribe, () => S, () => S);
/** The apartment the editor is inside, or null (the page hides its own drawing of it). */
export const useEditorApartment = () => useSyncExternalStore(subscribe, () => S?.apt ?? null);
export const editorApartment = () => S?.apt ?? null;
/** The apartments the Furnisher works on now and since when (IN82 part 4, H310): the step band's "Furnishing 1
 *  apartment" and the task pill; null while none is refurnished. One apartment is edited at a time, so it is one or none. */
export type Furnishing = { apartments: string[]; since: number };
let furnishingSnap: Furnishing | null = null;
const furnishingNow = (): Furnishing | null => {
  const s = S;
  const since = s && s.status !== "loading" ? s.furnish.since : null;
  if (!s || since === null) return (furnishingSnap = null);
  if (furnishingSnap && furnishingSnap.since === since && furnishingSnap.apartments[0] === s.apt) return furnishingSnap;
  return (furnishingSnap = { apartments: [s.apt], since });
};
export const useFurnishing = (): Furnishing | null => useSyncExternalStore(subscribe, furnishingNow, furnishingNow);

/** An apartment asked to be entered before the page had read the designs (H122): entered once they are read
 *  (`enterWhenRead`), with the type picked from the overview when there was one; dropped when another subdivision or
 *  project opens. */
type Waiting = { folder: string; sid: string; apt: string; retype: { room: string; type: string } | null };
let waiting: Waiting | null = null;
const setWaiting = (w: Waiting | null) => {
  waiting = w;
  emit();
};
const useWaiting = () => useSyncExternalStore(subscribe, () => waiting, () => waiting);
/** The apartment waiting for the designs to be read before it is entered, or null. */
export const waitingApartment = () => waiting?.apt ?? null;

const errText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : String(e));
const GOF = (s: Session) => s.brief?.grid_m || G_DEFAULT;
const frameOf = (s: Session): Frame => s.brief?.canonical_frame ?? { sx: 1, sy: 1, ox: 0, oy: 0 };
const ready = (s: Session | null): s is Session & { brief: EditBrief; ctx: Ctx; history: History; source: EditPlan } =>
  !!s && (s.status === "ready" || s.status === "saving") && !!s.brief && !!s.ctx && !!s.history && !!s.source;
const stateOf = (s: Session): EditorState => s.history!.state;

// ── what the app reads of the editor (EDITOR.md section 6, P6) ──

/** The session belongs to the subdivision a view shows (a session of another one is left, `settleEditor`). */
const sessionOf = (view: { folder?: string | null; subdivision: string | null }): Session | null =>
  S && S.folder === (view.folder ?? null) && S.sid === view.subdivision ? S : null;

/** The apartments the editor draws itself, which the canvas leaves out: the apartment entered, else those the unsaved
 *  apartment walls changed. */
function hiddenOf(view: { folder?: string | null; subdivision: string | null }): ReadonlySet<string> {
  const s = sessionOf(view);
  return s ? new Set([s.apt]) : floorHidden(view);
}

const subscribeBoth = (f: () => void) => {
  const a = subscribe(f);
  const b = subscribeFloor(f);
  return () => {
    a();
    b();
  };
};

/** The apartments the editor draws itself, as a key ("F2-03,F2-04"): the canvas draws again only when it changes. */
export const useEditorHidden = (folder: string | null | undefined, subdivision: string | null): string =>
  useSyncExternalStore(subscribeBoth, () => [...hiddenOf({ folder, subdivision })].sort().join(","));

/** The apartment's draft as the Numbers panel counts it (STEP2.md section 4, EDITOR.md 3.6): while inside, once the
 *  server has checked the draft (`edit_check` stores it); its stamp changes with every check. Null otherwise. */
const draftStamp = (): string | null => (S && ready(S) && S.check?.state === "done" ? `${S.apt}:${S.check.seq}` : null);
export function useEditorDraft(): { apartment: string; stamp: string } | null {
  const stamp = useSyncExternalStore(subscribe, draftStamp);
  return stamp ? { apartment: stamp.slice(0, stamp.lastIndexOf(":")), stamp } : null;
}

/** The draft's Design performance overlay as the canvas reads it (PERFORMANCE.md 5.4, P3): the apartment inside, the
 *  overlay of the newest check that ended (`edit_state.overlay`, null for a malformed plan), whether a check has ended
 *  (`checked`), and whether its items are drawn faded: a step being dragged, or a newer step checked (they return with
 *  the released step's check). Null outside. */
export type EditorOverlayNow = { folder: string; subdivision: string; apartment: string; overlay: EditOverlay | null; checked: boolean; faded: boolean };
let overlaySnap: EditorOverlayNow | null = null;
function overlayNow(): EditorOverlayNow | null {
  const s = S;
  if (!s || !ready(s)) return (overlaySnap = null);
  const checked = s.overlaySeq !== null;
  const faded = !!s.drag || !checked || s.check?.seq !== s.overlaySeq || s.check?.state !== "done";
  const o = overlaySnap;
  if (o && o.folder === s.folder && o.subdivision === s.sid && o.apartment === s.apt && o.overlay === s.overlay && o.checked === checked && o.faded === faded) return o;
  return (overlaySnap = { folder: s.folder, subdivision: s.sid, apartment: s.apt, overlay: s.overlay, checked, faded });
}
export const useEditorOverlay = (): EditorOverlayNow | null => useSyncExternalStore(subscribe, overlayNow, overlayNow);

/** The apartments whose apartment walls were moved and not saved (outside; their interiors are measured after saving),
 *  none while inside an apartment. */
export function wallsChangedOf(view: { folder?: string | null; subdivision: string | null }): ReadonlySet<string> {
  return sessionOf(view) ? new Set() : floorHidden(view);
}

// the segments and the wall points of a state, kept per state (they are derived after every step)
const segCache = new WeakMap<EditorState, Segment[]>();
function segsOf(st: EditorState): Segment[] {
  let v = segCache.get(st);
  if (!v) {
    v = segmentsOfState(st);
    segCache.set(st, v);
  }
  return v;
}
const pointCache = new WeakMap<EditorState, WallPoint[]>();
function pointsOf(st: EditorState): WallPoint[] {
  let v = pointCache.get(st);
  if (!v) {
    v = wallPointsOf(st);
    pointCache.set(st, v);
  }
  return v;
}

// ── where the apartment lies ──

type Place = { dy: number; rings: XY[][]; box: Box };
function placeOf(view: LayerView, apt: string): Place | null {
  const m = view.model;
  const a = m.apartments.find((x) => x.id === apt);
  if (!a) return null;
  const fi = m.layouts.findIndex((fl) => fl.floor === a.floor);
  if (fi < 0) return null;
  const u = m.layouts[fi].units.find((x) => x.id === a.unitId);
  if (!u) return null;
  const dy = m.offset * fi;
  const rings = u.rings.map((r) => r.map((q) => [q.x, q.y] as XY));
  const pts = rings.flat();
  const box = { minX: Math.min(...pts.map((p) => p[0])), maxX: Math.max(...pts.map((p) => p[0])), minY: Math.min(...pts.map((p) => p[1])) + dy, maxY: Math.max(...pts.map((p) => p[1])) + dy };
  return { dy, rings, box };
}

/** The plan's grid point under a pointer event. */
function gridOf(view: LayerView, s: Session, e: { clientX: number; clientY: number }): XY | null {
  const w = view.worldOf(e);
  const pl = placeOf(view, s.apt);
  if (!w || !pl || !s.brief?.canonical_frame) return null;
  return worldToGrid(s.brief.canonical_frame, GOF(s), [w.x, w.y - pl.dy]);
}

/** The level of detail inside, at the zoom levels of the settings (H059, H087). */
let detailPrev: Detail | null = null;
function detailIn(view: LayerView, G: number): Detail {
  const d = detailOf(cellPx(view.u(view.size.w), view.size.w, G), detailPrev, view.settings?.zoom);
  detailPrev = d;
  return d;
}

const entranceMovable = (b: EditBrief) => !(b.entrance && b.entrance.length) && (b.entrance_wall ?? []).length > 0;

function hitInputOf(s: Session, view: LayerView, plan: EditPlan = stateOf(s).plan, st: EditorState = stateOf(s)): HitInput {
  const segs = segsOf(st);
  const G = GOF(s);
  const pieces = detailIn(view, G) > 1 ? shownPieces(plan, s.program) : [];
  let grip: HitInput["grip"] = null;
  if (s.sel?.kind === "wall") {
    const seg = findSegment(segs, s.sel.seg);
    if (seg) grip = { seg, at: gripOf(seg) };
  }
  const selectedPiece = s.sel?.kind === "piece" ? { room: s.sel.room, index: s.sel.index, mine: s.sel.mine } : null;
  const stretch = s.sel?.kind === "stretch" ? { seg: s.sel.seg, from: s.sel.from, to: s.sel.to } : null;
  return { plan, segs, pieces, grip, stretch, selectedPiece, entranceMovable: entranceMovable(s.brief!), points: pointsOf(st), ends: endsOf_(s, st), doorEnds: doorEndsOf(s, plan), names: namesOf_(s, view, plan), G };
}

/** The end handles of the selected door (N4, EDITOR2.md 3.6): one at each end of its opening; none for the entrance. */
function doorEndsOf(s: Session, plan: EditPlan): { side: XYg; end: "lo" | "hi"; at: XY; axis: Axis }[] {
  const sel = s.sel;
  if (sel?.kind !== "door") return [];
  const g = groupAt(plan, sel.side);
  if (!g || isEntranceFrom(g.from)) return [];
  const sp = spanOf(g);
  const at = (t: number): XY => (sp.axis === "v" ? [sp.line, t] : [t, sp.line]);
  return [
    { side: g.sides[0], end: "lo", at: at(sp.lo), axis: sp.axis },
    { side: g.sides[0], end: "hi", at: at(sp.hi), axis: sp.axis },
  ];
}

/** The end handles of the selected wall (N3, EDITOR2.md 4.2): the free ends of a free-standing wall, and the end just
 *  dragged (`handle`), so a room its end closed opens again by dragging back. */
function endsOf_(s: Session, st: EditorState): { seg: Segment; end: "from" | "to"; at: XY }[] {
  const sel = s.sel;
  if (sel?.kind !== "wall" || sel.also?.length) return [];
  const seg = findSegment(segsOf(st), sel.seg);
  if (!seg || (seg.kind !== "free" && seg.kind !== "room")) return [];
  const m = aptMap(st.plan);
  return wallEnds(m, seg)
    .filter((e) => (seg.kind === "free" && e.free) || (!!sel.handle && e.at[0] === sel.handle[0] && e.at[1] === sel.handle[1]))
    .map((e) => ({ seg, end: e.end, at: e.at }));
}

/** The rooms' names as the canvas draws them (`canvasDraw.roomLabels`), as boxes in grid units: a press there is the
 *  name's (N3, EDITOR2.md 4.6), not the floor's. Kept per plan and zoom. */
const nameCache = new WeakMap<EditPlan, { k: number; names: { room: string; c: XY; hw: number; hh: number }[] }>();
function namesOf_(s: Session, view: LayerView, plan: EditPlan): { room: string; c: XY; hw: number; hh: number }[] {
  const k = view.u(1);
  const hit = nameCache.get(plan);
  if (hit && hit.k === k) return hit.names;
  const d = editDrawing(s.brief!, plan);
  const fr = frameOf(s);
  const G = GOF(s);
  const names = d
    ? roomLabels(d, view.u, roomShort).map((l) => {
        const w = Math.max(l.name.length * LABEL.name * LABEL.charSans, l.area ? l.area.length * LABEL.area * LABEL.charMono : 0) + 2 * LABEL.pad;
        const h = (l.area ? LABEL.name + LABEL.area + LABEL.gap : LABEL.name) + 2 * LABEL.pad;
        return { room: l.key, c: worldToGrid(fr, G, l.at), hw: view.u(w) / 2 / G, hh: view.u(h) / 2 / G };
      })
    : [];
  nameCache.set(plan, { k, names });
  return names;
}

// ── entering and leaving ──

/** Enter an apartment (double-click, double tap, Enter): refused for a design that no longer fits its outline. */
export async function enter(view: EditorView, apt: string): Promise<void> {
  const folder = view.folder ?? null;
  const sid = view.subdivision;
  if (!folder || !sid) return;
  if (S && S.apt === apt) return;
  // never before the designs are read: the apartment would open from one room and its first check would replace the
  // draft kept for its design (the server keeps one draft per apartment); it waits and opens once they are read
  if (view.designsRead === false) {
    setWaiting({ folder, sid, apt, retype: null });
    return;
  }
  if (waiting) setWaiting(null);
  if (!S && enterRefusal(floorHistoryNow())) {
    floorRefuseEnter();   // the plans inside would no longer match their outlines: the walls card says so
    return;
  }
  if (S) leave(view, false);
  const src = view.sourceOf(apt);
  const pl = placeOf(view, apt);
  view.select([{ apartment: apt, room: null, design: src.design }]);
  if (!src.fits) {
    set({ ...blank(folder, sid, apt, src.design), status: "error", error: "This design no longer fits the apartment's outline: adapt it through a job." });
    return;
  }
  set(blank(folder, sid, apt, src.design));
  // 2026-12-17: the view is fitted to the apartment only from the apartments level (no rooms shown); at the rooms and
  // furniture levels it stays where it is. A canvas that does not say its level keeps the rule of before.
  const far = fillsLessThanHalf(pl?.box ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 }, view.transform, view.size) || (!!pl && !boxInView(pl.box, view.transform, view.size));
  if (pl && (view.detail === undefined ? far : view.detail === 0)) view.zoomTo(pl.box);
  try {
    const o = await call<OpenAnswer>("edit_open", { folder, subdivision: sid, apartment: apt, from: src.design });
    if (!S || S.apt !== apt || S.folder !== folder) return;
    const ctx: Ctx = { brief: o.brief, zones: o.zones.map((z) => z.title) };
    let history = startHistory(o.plan, ctx);
    let resumed: string | null = null;
    if (o.draft) {
      const r = resume({ ...o.draft, ops: o.draft.ops ?? [] }, o.plan, ctx);
      history = r.history;
      resumed = r.note;
    }
    const G = o.brief.grid_m || G_DEFAULT;
    const fr = o.brief.canonical_frame;
    const world = ((src.drawing as (Placed & { furniture?: unknown }) | null)?.furniture ?? []) as { name?: string; by?: string; lines: FPiece["lines"] }[];
    const program = fr && Array.isArray(world) ? programFromWorld(history.state.plan, fr, G, world.filter((p) => p && p.by !== "martin" && Array.isArray(p.lines))) : [];
    const furnish = furnishOpened(geomKey(o.plan), geomKey(history.state.plan), performance.now());
    patch({ status: "ready", brief: o.brief, ctx, types: o.room_types, zones: o.zones.map((z) => z.title), source: o.plan, history, resumed, program, furnish, variant: o.source?.variant ?? null });
    if (S) seedUndo(S, history);   // H308: the draft's steps, undoable with Ctrl+Z as before
    // every answer of `edit_state` also brings the draft's Design performance overlay (P3): kept beside the check
    let mine: Checker | null = null;
    const io = {
      call: async <T,>(name: string, body: unknown): Promise<T> => {
        const a = await call<T>(name, body);
        if (name === "edit_state") keepOverlay(mine, apt, a as unknown as StateAnswer & EditStateOverlayFields);
        return a;
      },
      sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
    };
    mine = checker = new Checker(io, { folder, subdivision: sid, apartment: apt, from: src.design }, onCheck);
    void checker.ask(shownDraft(history));   // the plan as it starts is checked too, so the card shows where it stands
  } catch (e) {
    if (S && S.apt === apt) patch({ status: "error", error: errText(e) });
  }
}

function blank(folder: string, sid: string, apt: string, from: string | null): Session {
  return {
    folder, sid, apt, from, variant: null, status: "loading", error: null, brief: null, ctx: null, types: [], zones: [], source: null, history: null, resumed: null, program: [], furnish: FURNISH_NONE,
    check: null, sel: null, hover: null, drag: null, fresh: null, list: false, last: null, folded: false, showFailed: true, pointer: null, screen: null,
    overlay: null, overlaySeq: null, justEnded: false,
  };
}

/** An answer of `edit_state` read by the checker `ch` of apartment `apt`: the overlay of the newest step once its check
 *  ended (done: its overlay, null for a malformed plan; failed: the last one stays, faded). Older steps' answers and
 *  those of a checker that is gone are ignored, as the checker ignores them. */
function keepOverlay(ch: Checker | null, apt: string, a: StateAnswer & EditStateOverlayFields) {
  const s = S;
  if (!s || !ch || checker !== ch || s.apt !== apt || a.seq !== ch.seq) return;
  if (a.state === "done") patch({ overlay: a.overlay ?? null, overlaySeq: a.seq });
}

function onCheck(v: CheckView) {
  const s = S;
  if (!s) return;
  const p: Partial<Session> = { check: v };
  if (v.state === "done" && v.furniture && ready(s)) p.program = programInPlan(stateOf(s).plan, GOF(s), v.furniture.pieces);
  if (ready(s)) {
    const names = roomNames(stateOf(s).plan);
    const r = furnishAnswered(s.furnish, v, (ch) => names[ch] ?? ch);
    if (r.f !== s.furnish) p.furnish = r.f;
    // the time from the edit to the new interior, for the record (H310: read with performance.getEntriesByType)
    if (s.furnish.since !== null && r.f.since === null) {
      try {
        performance.measure(`refurnish ${s.apt}${r.fresh ? "" : " (none)"}`, { start: s.furnish.since, end: performance.now() });
      } catch {
        /* an old browser: no record */
      }
    }
  }
  patch(p);
}

/** A room's type changed from the overview (EDITOR.md 3.1, H084): its apartment is entered and the change is the editor's
 *  first step (after the steps of a draft it resumes); nothing when it cannot be entered (the edit card says why) or the
 *  room is no longer there (the step is refused, the card says so). */
export async function enterRetyping(view: EditorView, apt: string, room: string, type: string): Promise<void> {
  if (view.designsRead === false && view.folder && view.subdivision && !(S && S.apt === apt)) {
    setWaiting({ folder: view.folder, sid: view.subdivision, apt, retype: { room, type } });
    return;
  }
  await enter(view, apt);
  const s = S;
  if (!ready(s) || s.apt !== apt) return;
  doStep({ op: "retype", room, type }, () => ({ kind: "room", room }));
}

/** The apartment waiting for the designs (`enter` before they were read) entered now that they are, with its type pick;
 *  dropped when the view shows another subdivision or project. Called after every render of the layer. */
export function enterWhenRead(view: EditorView): Promise<void> | null {
  const w = waiting;
  if (!w) return null;
  if (w.folder !== (view.folder ?? null) || w.sid !== view.subdivision) {
    setWaiting(null);
    return null;
  }
  if (view.designsRead === false) return null;
  setWaiting(null);
  return w.retype ? enterRetyping(view, w.apt, w.retype.room, w.retype.type) : enter(view, w.apt);
}

/** Leave the apartment: the draft stays on the server (the "draft" tag shows on it). */
export function leave(view: EditorView, keepSelected = true): void {
  const s = S;
  if (!s) return;
  checker?.stop();
  checker = null;
  press = null;
  const kept = !!s.history && (stepsOf(s.history).length > 0 || s.resumed !== null);
  studioUndo.drop("editor", scopeOf(s));   // H308: left, the apartment's steps leave the one undo (its draft stays)
  view.onDraft?.(s.apt, kept);
  set(null);
  view.setCursor?.("");
  if (!keepSelected) view.select([]);
}

// ── steps ──

/** A step's words as the architect reads them in the job sheet: the rooms named as the canvas names them. */
const shownStep = (o: Step): Step => (typeof o.words === "string" ? ({ ...o, words: asShown(o.words) } as Step) : o);
/** The draft sent with a check: every step's words as shown. */
const shownDraft = (h: History) => {
  const d = draftOf(h);
  return { ...d, ops: d.ops.map(shownStep) };
};

function ask() {
  if (S?.history && checker) {
    patch({ furnish: furnishAsked(S.furnish, geomKey(S.history.state.plan), performance.now()) });
    void checker.ask(shownDraft(S!.history!));
  }
}

/** One step on the current state: kept and checked when it changed something; the selection follows it. */
function doStep(step: Step, follow?: (st: EditorState, o: Outcome) => Sel | null): Outcome | null {
  const s = S;
  if (!ready(s)) return null;
  const r = push(s.history, step, s.ctx);
  if (!r.outcome.changed) {
    patch({ last: { notes: [], refused: r.outcome.refused }, drag: null });
    return r.outcome;
  }
  const sel = follow ? follow(r.history.state, r.outcome) : validSel(s.sel, r.history.state, s.program);
  patch({ history: r.history, last: { notes: r.outcome.notes, refused: null }, drag: null, sel, list: false, fresh: null, hover: null });
  ask();
  const made = r.history.steps[r.history.at - 1];
  studioUndo.record("editor", scopeOf(s), stepNote(s, typeof made?.words === "string" ? made.words : undefined));
  return r.outcome;
}

/** H308: the one undo of the studio (studio/undo.ts) names the apartment's steps by subdivision and apartment. */
const scopeOf = (s: Session) => `${s.folder}|${s.sid}|${s.apt}`;
const stepNote = (s: Session, w: string | undefined) => `${s.apt}: ${w ? asShown(w) : "a step"}`;
/** The one undo's entries for the apartment's steps now (entered with a draft, discarded). */
function seedUndo(s: Session, h: History) {
  studioUndo.seed("editor", scopeOf(s), stepsOf(h).map((x) => stepNote(s, typeof x.words === "string" ? x.words : undefined)));
}

/** Back one step: from the studio's one undo (Ctrl+Z, `own` false) or the edit card's chip and the Esc after a chain
 *  (`own`: the one undo is told, so the keys stay in step). */
function undoStep(own = true): boolean {
  const s = S;
  if (!ready(s) || !canUndo(s.history)) return false;
  const h = undo(s.history, s.ctx);
  patch({ history: h, last: null, sel: validSel(s.sel, h.state, s.program), drag: null, fresh: null, hover: null });
  ask();
  if (own) studioUndo.undidOwn("editor", scopeOf(s));
  return true;
}

function redoStep(own = true): boolean {
  const s = S;
  if (!ready(s) || !canRedo(s.history)) return false;
  const h = redo(s.history, s.ctx);
  patch({ history: h, last: null, sel: validSel(s.sel, h.state, s.program), drag: null, fresh: null, hover: null });
  ask();
  if (own) studioUndo.redidOwn("editor", scopeOf(s));
  return true;
}

// the apartment's steps in the one undo: only while it is entered (left, its entries are gone: its draft stays)
studioUndo.register("editor", {
  undo: (e) => (S && ready(S) && scopeOf(S) === e.scope && undoStep(false) ? "done" : "gone"),
  redo: (e) => (S && ready(S) && scopeOf(S) === e.scope && redoStep(false) ? "done" : "gone"),
});

/** The selection still there after a step, undo or redo (a wall by its place, a door by a side, a piece by its room
 *  and index), else none. */
function validSel(sel: Sel | null, st: EditorState, program: readonly ProgramPiece[]): Sel | null {
  if (!sel) return null;
  const plan = st.plan;
  switch (sel.kind) {
    case "wall": {
      const seg = findSegment(segsOf(st), sel.seg);
      if (!seg || !seg.movable) return null;
      const also = (sel.also ?? []).map((x) => findSegment(segsOf(st), x)).filter((x): x is Segment => !!x && x.movable);
      const h = sel.handle;
      const handle = h && endsOf(seg).some((q) => q[0] === h[0] && q[1] === h[1]) ? h : undefined;
      return { ...sel, seg, ...(also.length ? { also } : { also: undefined }), handle };
    }
    case "stretch": {
      const w = resolveWall(segsOf(st), sel.seg);
      return w && w.seg.movable ? { ...sel, seg: { ...w.seg, from: sel.seg.from, to: sel.seg.to } } : null;
    }
    case "room": {
      const here = (r: string) => plan.grid.some((row) => row.includes(r));
      const also = (sel.also ?? []).filter(here);
      if (!here(sel.room)) return also.length ? { kind: "room", room: also[also.length - 1], ...(also.length > 1 ? { also: also.slice(0, -1) } : {}) } : null;
      return { kind: "room", room: sel.room, ...(also.length ? { also } : {}) };
    }
    case "door":
      return groupAt(plan, sel.side) ? sel : null;
    case "entrance":
      return entranceOf(plan).idx.length ? sel : null;
    case "piece": {
      const p = shownPieces(plan, program).find((x) => x.room === sel.room && x.index === sel.index);
      return p ? { kind: "piece", room: p.room, index: p.index, mine: p.mine } : null;
    }
    case "fixed": {
      const seg = findSegment(segsOf(st), sel.seg);
      return seg && seg.kind === "outline" ? { kind: "fixed", seg } : null;
    }
  }
}

/** The walls several moved walls became (N1): each followed to its new line; the last one keeps the chips. */
function followWalls(st: EditorState, walls: readonly Segment[], kv: number, kh: number, at: XY): Sel | null {
  const found: Segment[] = [];
  for (const w of walls) {
    const f = followWall(st, w, w.axis === "v" ? kv : kh, at);
    if (f?.kind === "wall" && !found.some((x) => x.id === f.seg.id)) found.push(f.seg);
  }
  if (!found.length) return null;
  const last = found[found.length - 1];
  return { kind: "wall", seg: last, at: gripOf(last), ...(found.length > 1 ? { also: found.slice(0, -1) } : {}) };
}

/** The wall a moved wall became: on its new line, overlapping its old run the most. */
function followWall(st: EditorState, seg: Segment, k: number, at: XY): Sel | null {
  let best: { s: Segment; o: number } | null = null;
  for (const s of segsOf(st)) {
    if (s.axis !== seg.axis || s.line !== seg.line + k || !s.movable) continue;
    const o = Math.min(s.to, seg.to) - Math.max(s.from, seg.from);
    if (o > 0 && (!best || o > best.o)) best = { s, o };
  }
  if (!best) return null;
  const b = best.s;
  const along = seg.axis === "v" ? at[1] : at[0];
  const t = Math.max(b.from, Math.min(b.to, along));
  return { kind: "wall", seg: b, at: b.axis === "v" ? [b.line, t] : [t, b.line] };
}

/** The rooms just moved, selected (N5): those still there, the last one carrying the chips. */
function roomSel(st: EditorState, rooms: readonly string[]): Sel | null {
  const here = rooms.filter((r) => st.plan.grid.some((row) => row.includes(r)));
  if (!here.length) return null;
  return { kind: "room", room: here[here.length - 1], ...(here.length > 1 ? { also: here.slice(0, -1) } : {}) };
}

/** The piece of the architect's nearest to a point of the plan's metres (a piece just moved, turned or flipped). */
function followPiece(st: EditorState, program: readonly ProgramPiece[], c: XY): Sel | null {
  let best: { p: Shown; d: number } | null = null;
  for (const p of shownPieces(st.plan, program)) {
    if (!p.mine) continue;
    const q = centreOf(p.piece);
    const d = Math.hypot(q[0] - c[0], q[1] - c[1]);
    if (!best || d < best.d) best = { p, d };
  }
  return best ? { kind: "piece", room: best.p.room, index: best.p.index, mine: true } : null;
}

const takeOf = (s: Session, room: string): FPiece[] | undefined => {
  const mine = (stateOf(s).plan.furniture as { rooms?: Record<string, unknown> } | undefined)?.rooms ?? {};
  return room in mine ? undefined : programOfRoom(s.program, room);
};

function pieceMoveStep(s: Session, piece: Shown, by: XY, flush = true): Step {
  const G = GOF(s);
  const c = centreOf(piece.piece);
  const target = roomUnder(stateOf(s).plan, G, [c[0] + by[0], c[1] + by[1]]);
  const step: Step = { op: "piece_move", room: piece.room, index: piece.index, by, ...(flush ? {} : { flush: false }), snap: "face" };
  const take = takeOf(s, piece.room);
  if (take) (step as { take?: FPiece[] }).take = take;
  if (target && target !== piece.room) {
    const into = takeOf(s, target);
    if (into) (step as { take_into?: FPiece[] }).take_into = into;
  }
  return step;
}

function pieceSel(s: Session): Shown | null {
  const sel = s.sel;
  if (sel?.kind !== "piece") return null;
  return shownPieces(stateOf(s).plan, s.program).find((p) => p.room === sel.room && p.index === sel.index) ?? null;
}

function pieceStepOn(s: Session, p: Shown, op: "piece_turn" | "piece_flip" | "piece_remove", extra: Record<string, unknown> = {}): void {
  const step = { op, room: p.room, index: p.index, ...extra } as Step;
  const take = takeOf(s, p.room);
  if (take) (step as { take?: FPiece[] }).take = take;
  const c = centreOf(p.piece);
  doStep(step, op === "piece_remove" ? () => null : (st) => followPiece(st, s.program, c));
}

/** Remove what is selected (Delete): a room, a wall, a door or a piece; never the entrance. */
function removeSelected() {
  const s = S;
  if (!ready(s) || !s.sel) return;
  const sel = s.sel;
  // N2: once the studio saves plans with lists (P3), only the wall's own pieces go and the rest stands free (7.8)
  const rest = LISTS_SAVED ? { rest: "free" as const } : {};
  if (sel.kind === "room") doStep({ op: "delete_room", room: sel.room }, () => null);
  else if (sel.kind === "wall") doStep({ op: "remove_wall", wall: refOf(sel.seg), ...rest }, () => null);
  else if (sel.kind === "stretch") doStep({ op: "remove_wall", wall: stretchRef(sel), ...rest }, () => null);
  else if (sel.kind === "door") doStep({ op: "door_remove", door: sel.side }, () => null);
  else if (sel.kind === "piece") {
    const p = pieceSel(s);
    if (p) pieceStepOn(s, p, "piece_remove");
  }
}

/** The door (or the entrance) selected: its side and its door group, or null. */
function doorSel(s: Session): { side: XYg; plan: EditPlan } | null {
  const sel = s.sel;
  const plan = stateOf(s).plan;
  if (sel?.kind === "door") return groupAt(plan, sel.side) ? { side: sel.side, plan } : null;
  if (sel?.kind === "entrance") {
    const e = entranceOf(plan);
    return e.sides.length ? { side: e.sides[0], plan } : null;
  }
  return null;
}

/** The door a selected wall carries nearest to the point clicked (the architect's addition to AP30), or null. */
function wallDoor(s: Session): DoorGroup | null {
  const sel = s.sel;
  if (sel?.kind !== "wall") return null;
  const seg = findSegment(segsOf(stateOf(s)), sel.seg);
  return seg ? doorOnWall(stateOf(s).plan, seg, sel.at) : null;
}

/** The selected door (or the door at `side`, one a selected wall carries) hinged at its other end (`hinge`) or opening
 *  to the other side (`opens`): one step (AP30). */
function swingStep(what: "hinge" | "opens", side?: XYg) {
  const s = S;
  if (!ready(s)) return;
  const plan = stateOf(s).plan;
  const at = side ?? doorSel(s)?.side;
  const g = at ? groupAt(plan, at) : null;
  if (!at || !g) return;
  const det = isEntranceFrom(g.from) ? entranceDetails(plan) : groupDetails(plan, g);
  const step: Step = what === "hinge" ? { op: "door_hinge", door: at, hinge: det.hinge === "high" ? "low" : "high" } : { op: "door_opens", door: at, opens: det.opens === "from" ? "room" : "from" };
  doStep(step);   // the door (or the wall) stays selected (validSel)
}

/** The selected door (or the door at `side`) back to its automatic direction (AP60): one step. */
function autoStep(side?: XYg) {
  const s = S;
  if (!ready(s)) return;
  const at = side ?? doorSel(s)?.side;
  if (at) doStep({ op: "door_auto", door: at });
}

/** The number of chips `swingChips` shows for a door: its two arrows, and a third while its direction is set by hand. */
const swingChipCount = (plan: EditPlan, g: DoorGroup) => 2 + (isHandSet(plan, g) ? 1 : 0);

/** The two arrows of a door (AP30): along its opening (the hinge to the other end) and across it (the other side),
 *  their icons turned with the door on the screen; while its direction is set by hand a third chip, an A, takes it back
 *  to the automatic one (AP60). */
function swingChips(plan: EditPlan, g: DoorGroup, vertical: boolean, side?: XYg): ReactNode {
  const ent = isEntranceFrom(g.from);
  const who = ent ? "the entrance" : detailDoorWords(plan, g);
  const det = ent ? entranceDetails(plan) : groupDetails(plan, g);
  const other = ent ? (det.opens === "from" ? "into the apartment" : "out of the apartment") : `into ${roomWords(plan)(det.opens === "from" ? g.room : g.from)}`;
  const hand = isHandSet(plan, g);
  const how = hand ? "set by hand" : "automatic";
  return (
    <>
      <Chip icon={vertical ? "arrowsV" : "arrowsH"} title={asShown(`Hinge ${who} at its other end (F; now ${how})`)} onClick={() => swingStep("hinge", side)} />
      <Chip icon={vertical ? "arrowsH" : "arrowsV"} title={asShown(`Open ${who} ${other} (Shift+F; now ${how})`)} onClick={() => swingStep("opens", side)} />
      {hand && <Chip icon="auto" title={asShown(`${ent ? "The entrance" : "The door"} back to its automatic direction: into ${ent ? "the apartment" : roomWords(plan)(g.room)}, toward the larger part of the room`)} onClick={() => autoStep(side)} />}
    </>
  );
}

function addDoorAt(at: XY) {
  doStep({ op: "door_add", at }, (st) => {
    const d = st.plan.doors[st.plan.doors.length - 1];
    return d ? { kind: "door", side: d.at } : null;
  });
}

// ── open pieces and doors on a stretch (N4, EDITOR2.md 3.4, 3.6, 4.5) ──

/** The door a door step made or changed on `ref`, selected. */
function doorSelOn(plan: EditPlan, ref: { axis: Axis; line: number; from: number; to: number }): Sel | null {
  const side = doorOnSpan(plan, ref);
  return side ? { kind: "door", side } : null;
}

/** The wall a step on `ref` left: the segment that is exactly `ref` (selected as a wall, its chips at `at`), else the
 *  run `ref` of the segment holding it (selected as a stretch); none when no movable segment holds it. */
function followRef(st: EditorState, ref: { axis: Axis; line: number; from: number; to: number }, at: XY | null): Sel | null {
  const segs = segsOf(st);
  const exact = findSegment(segs, ref);
  if (exact && exact.movable && at) return { kind: "wall", seg: exact, at };
  const host = segs.find((x) => x.axis === ref.axis && x.line === ref.line && x.from <= ref.from && ref.to <= x.to && x.movable);
  return host ? { kind: "stretch", seg: host, from: ref.from, to: ref.to } : null;
}

/** The wall or stretch selected, as the run a step names, and where its chips go (a wall at the point clicked). */
function selRef(s: Session): { ref: { axis: Axis; line: number; from: number; to: number }; at: XY | null } | null {
  const sel = s.sel;
  if (sel?.kind === "stretch") return { ref: stretchRef(sel), at: null };
  if (sel?.kind === "wall" && !sel.also?.length) {
    const seg = findSegment(segsOf(stateOf(s)), sel.seg);
    return seg ? { ref: refOf(seg), at: sel.at } : null;
  }
  return null;
}

/** O or W on the selected wall or stretch: its pieces opened (a room line) or made a wall again; the same piece stays
 *  selected. */
function sidesSelected(to: "open" | "wall") {
  const s = S;
  if (!ready(s)) return;
  const r = selRef(s);
  if (!r) {
    patch({ last: { notes: [], refused: to === "open" ? "select a wall or mark a piece of one to open it (O)" : "select a room line or mark a piece of a wall to make it a wall (W)" } });
    return;
  }
  doStep({ op: "sides", wall: r.ref, state: to }, (st) => followRef(st, r.ref, r.at));
}

/** A door (not the entrance) has a side on the run `from` to `to` of a grid line. */
function doorGroupsOn(plan: EditPlan, axis: Axis, line: number, from: number, to: number): boolean {
  return doorGroups(plan).some((g) => !isEntranceFrom(g.from) && g.sides.some((x) => (axis === "v" ? x[0] === line && x[1] > from && x[1] < to : x[1] === line && x[0] > from && x[0] < to)));
}

/** D on the selected stretch: a door whose width is the stretch, selected (EDITOR2.md 3.6, 4.5). */
function doorOnStretch(): boolean {
  const s = S;
  if (!ready(s) || s.sel?.kind !== "stretch") return false;
  const ref = stretchRef(s.sel);
  doStep({ op: "door_span", wall: ref }, (st) => doorSelOn(st.plan, ref));
  return true;
}

async function discard() {
  const s = S;
  if (!ready(s)) return;
  try {
    await call("edit_discard", { folder: s.folder, subdivision: s.sid, apartment: s.apt });
    if (S !== s && S?.apt !== s.apt) return;
    const history = startHistory(s.source, s.ctx);
    patch({ history, resumed: null, last: null, sel: null, check: null, drag: null, fresh: null });
    studioUndo.drop("editor", scopeOf(s));
    if (checker) void checker.ask(shownDraft(history));
  } catch (e) {
    patch({ error: errText(e) });
  }
}

async function save(view: EditorView) {
  const s = S;
  if (!ready(s) || s.status === "saving") return;
  const blocked = saveProblems(s.history.state.plan, { base: s.history.base });
  if (blocked.length) {
    patch({ error: blocked[0] });
    return;
  }
  patch({ status: "saving", error: null });
  try {
    const h = s.history;
    const r = await call<SaveAnswer>("edit_save", { folder: s.folder, subdivision: s.sid, apartment: s.apt, from: s.from, plan: h.state.plan, ops: stepsOf(h).map(shownStep), base: h.base, editor: EDITOR });
    const apt = s.apt;
    checker?.stop();
    checker = null;
    set(null);
    view.onDraft?.(apt, false);
    view.onSaved?.(apt, r);
  } catch (e) {
    if (S?.apt === s.apt) patch({ status: "ready", error: errText(e) });
  }
}

/** The ref of a selected stretch (a run of a wall's pieces): a wall the steps move or remove on its own. */
const stretchRef = (x: { seg: Segment; from: number; to: number }) => ({ axis: x.seg.axis, line: x.seg.line, from: x.from, to: x.to });
/** A stretch as a segment of its own (the same two rooms). */
const stretchSeg = (seg: Segment, from: number, to: number): Segment => ({ ...seg, from, to, id: segmentId({ axis: seg.axis, line: seg.line, from, to }) });

/** The rooms a new step made from the room `from`: the first one selected with its type list open beside its name (N1,
 *  N3: it took the type of the room it came from; a click elsewhere keeps it). */
function openFresh(o: Outcome | null) {
  const made = o?.changed ? o.made ?? [] : [];
  if (made.length) patch({ list: true, fresh: made[0].room });
}

/** A wall chain made (N3, EDITOR2.md 4.1): one step; the new room selected with its type list open, else the new
 *  free-standing wall (its handles show). */
function chainNow(d: ChainDrag, draft: ChainDraft = d.draft) {
  const s = S;
  if (!ready(s)) return;
  const pts = chainPoints(draft);
  if (pts.length < 2) {
    patch({ drag: null });
    return;
  }
  const step: Step = { op: "chain", points: pts, kind: d.open ? "open" : "wall" };
  const mine = new Set(chainSides(pts));
  const last = pts[pts.length - 1];
  const o = doStep(step, (st, out) => {
    const made = out.made ?? [];
    if (made.length) return { kind: "room", room: made[0].room };
    const free = segsOf(st).filter((x) => x.kind === "free" && sidesOfSeg(x).every((k) => mine.has(k)));
    const seg = free.find((x) => endsOf(x).some((e) => e[0] === last[0] && e[1] === last[1])) ?? free[0];
    return seg ? { kind: "wall", seg, at: gripOf(seg) } : null;
  });
  if (o && !o.changed) patch({ drag: null });
  openFresh(o);
}

/** The side keys of a segment. */
const sidesOfSeg = (x: Pick<Segment, "axis" | "line" | "from" | "to">) => Array.from({ length: x.to - x.from }, (_, i) => `${x.axis}:${x.line}:${x.from + i}`);

/** A wall's end moved (N3, EDITOR2.md 4.2): one step; the wall at the new end stays selected with its handle there
 *  (dragged back, a room it closed opens again). */
function endNow(d: EndDrag) {
  const s = S;
  if (!ready(s)) return;
  if (d.to === d.at0 || !d.outcome?.changed) {
    patch({ drag: null, last: d.outcome?.refused ? { notes: [], refused: d.outcome.refused } : s.last });
    return;
  }
  // the wall stays selected with its handle at the new end: a room it closed is named in the note, and dragged back
  // the end opens it again
  doStep({ op: "wall_end", wall: refOf(d.seg), end: d.end, to: d.to }, (st) => {
    const seg = segsOf(st).find((x) => x.axis === d.seg.axis && x.line === d.seg.line && (x.kind === "free" || x.kind === "room") && (x.from === d.to || x.to === d.to) && x.from < x.to);
    if (!seg) return null;
    const handle: XY = seg.axis === "v" ? [seg.line, d.to] : [d.to, seg.line];
    return { kind: "wall", seg, at: gripOf(seg), handle };
  });
}

// ── pointers ──

type Press = { id: number; kind: PointerKind; start: { x: number; y: number }; w0: XY; p0: XY; target: Target; dragging: DragKind | null; dead: boolean; held: boolean; t0: number; shift: boolean; w?: boolean };
let press: Press | null = null;
let holdTimer: ReturnType<typeof setTimeout> | null = null;
let restTimer: ReturnType<typeof setTimeout> | null = null;
const touches = new Map<number, { x: number; y: number }>();
let pinch: { t0: View; a0: { x: number; y: number }; b0: { x: number; y: number }; ids: [number, number] } | null = null;
let pinchDone = false;
let tapStart: { id: number; x: number; y: number } | null = null;
let lastTap: { t: number; x: number; y: number } | null = null;

const clearTimers = () => {
  if (holdTimer) clearTimeout(holdTimer);
  holdTimer = null;
};

const typeOf = (e: LayerPointer) => (e as unknown as { pointerType?: string }).pointerType;
const idOf = (e: LayerPointer) => (e as unknown as { pointerId?: number }).pointerId ?? 1;

function local(view: LayerView, e: { clientX: number; clientY: number }): { x: number; y: number } | null {
  const w = view.worldOf(e);
  return w ? view.toScreen(w) : null;
}

function capture(e: LayerPointer) {
  try {
    const pe = e as unknown as { currentTarget?: Element | null; pointerId: number };
    (pe.currentTarget as Element | null)?.setPointerCapture?.(pe.pointerId);
  } catch {
    /* the drag still works while the pointer stays over the canvas */
  }
}

/** Is the world point inside the apartment entered? */
function insideApt(view: LayerView, s: Session, w: { x: number; y: number }): boolean {
  const a = anchorAt(w, view.model);
  return a.apartment === s.apt;
}

function onPointerDown(e: LayerPointer, view: LayerView): boolean {
  const ev = view as EditorView;
  const kind = pointerKind(typeOf(e));
  if (kind === "touch") {
    const at = local(view, e);
    if (at) touches.set(idOf(e), at);
    if (touches.size === 2 && at) {
      const [[ia, a0], [ib, b0]] = [...touches.entries()];
      pinch = { t0: { ...ev.transform }, a0, b0, ids: [ia, ib] };
      pinchDone = false;
      clearTimers();
      press = null;
      tapStart = null;
      if (S) patch({ drag: null });
      e.preventDefault();
      return true;
    }
    if (touches.size > 2) return true;
    tapStart = { id: idOf(e), x: e.clientX, y: e.clientY };
  }
  const s = S;
  if (!s) return floorDown(e, ev);   // outside: the apartment walls (P5)
  if (e.button !== 0 || !ready(s)) return false;
  const p = gridOf(view, s, e);
  const w = view.worldOf(e);
  if (!p || !w) return false;
  if (s.justEnded) patch({ justEnded: false });
  if (s.drag?.kind === "chain" && s.drag.w) {
    // W mode: a click fixes a corner (on the start: closes and ends the chain), on release
    press = { id: idOf(e), kind, start: { x: e.clientX, y: e.clientY }, w0: [w.x, w.y], p0: p, target: { kind: "none" }, dragging: null, dead: false, held: false, t0: Date.now(), shift: e.shiftKey, w: true };
    capture(e);
    e.preventDefault();
    return true;
  }
  const tolM = view.u(PICK_PX[kind]);
  const target = targetAt(hitInputOf(s, view), p, tolM);
  // outside the apartment only what lies on its outline within the tolerance (the entrance, a wall's end) is taken;
  // elsewhere the page selects (and the editor leaves)
  if (target.kind === "none" || (target.kind === "room" && !insideApt(view, s, w))) return false;
  press = { id: idOf(e), kind, start: { x: e.clientX, y: e.clientY }, w0: [w.x, w.y], p0: p, target, dragging: null, dead: false, held: false, t0: Date.now(), shift: e.shiftKey };
  clearTimers();
  if (kind === "touch" && target.kind === "wall") {
    const pr = press;
    holdTimer = setTimeout(() => {
      if (press !== pr || pr.dragging) return;
      pr.held = true;
      patch({ sel: clickOf(target, p, S?.sel ?? null), list: false });
    }, HOLD_MS);
  }
  capture(e);
  e.preventDefault();
  if (s.list || s.fresh) patch({ list: false, fresh: null });
  return true;
}

function startDrag(s: Session, pr: Press, first: { dx: number; dy: number }): Drag | null {
  const t = pr.target;
  const dk = dragOf(t, pr.kind, first, Date.now() - pr.t0);
  if (!dk) return null;
  pr.dragging = dk;
  switch (dk) {
    case "wall": {
      const seg = t.kind === "grip" || t.kind === "wall" ? t.seg : t.kind === "stretch" ? stretchSeg(t.seg, t.from, t.to) : null;
      if (!seg) return null;
      // a wall among the walls selected moves them all (N1, EDITOR2.md 3.3)
      const sel = s.sel;
      const group = sel?.kind === "wall" && sel.also?.length ? [...sel.also, sel.seg] : [];
      const walls = t.kind !== "stretch" && group.some((x) => x.id === seg.id) ? [seg, ...group.filter((x) => x.id !== seg.id)] : [seg];
      return { kind: "wall", seg, walls, w0: pr.w0, kv: 0, kh: 0, k: 0, ranges: {}, held: null, at: [], stop: null, outcome: null };
    }
    case "room": {
      // a room's name: the room, or every room selected with it (N5, EDITOR2.md 4.4), the one pressed last
      if (t.kind !== "name") return null;
      const sel = s.sel;
      const group = sel?.kind === "room" ? [...(sel.also ?? []), sel.room] : [];
      const rooms = group.includes(t.room) ? [...group.filter((r) => r !== t.room), t.room] : [t.room];
      return { kind: "room", rooms, w0: pr.w0, draft: roomBegin(), legs: [], ranges: {}, held: null, at: [], stop: null, outcome: null };
    }
    case "stretch": {
      const seg = t.kind === "wall" || t.kind === "stretch" ? t.seg : t.kind === "point" && t.wall ? t.wall.seg : null;
      if (!seg) return null;
      const a0 = seg.axis === "v" ? pr.p0[1] : pr.p0[0];
      return { kind: "stretch", seg, a0, ...stretchOf(seg, a0, a0) };
    }
    case "chain": {
      // from the floor (the grid point nearest to the press), a wall point or a free wall's end (EDITOR2.md 4.1, 4.2)
      const at: XY = t.kind === "point" ? t.point.at : t.kind === "end" ? t.at : gridPoint(pr.p0);
      return { kind: "chain", draft: chainBegin(at), open: pr.shift, w: false, points: [at], outcome: null };
    }
    case "end": {
      if (t.kind !== "end") return null;
      const a = t.end === "from" ? t.seg.from : t.seg.to;
      return { kind: "end", seg: t.seg, end: t.end, at0: a, to: a, held: false, outcome: null };
    }
    case "door":
      return t.kind === "door" ? { kind: "door", side: t.side, to: pr.p0, outcome: null } : null;
    case "door_end": {
      // a door's end along its line, within its range (N4, EDITOR2.md 3.6)
      if (t.kind !== "door_end") return null;
      const r = doorEndRange(stateOf(s).plan, t.side, t.end);
      if (!r) return null;
      const lo = r.span.from;
      const hi = r.span.to;
      return { kind: "door_end", side: t.side, end: t.end, axis: r.span.axis, line: r.span.line, lo, hi, to: t.end === "lo" ? lo : hi, min: r.min, max: r.max, why: r.why, stop: false, outcome: null };
    }
    case "entrance":
      return { kind: "entrance", at: pr.p0, outcome: null };
    case "piece":
      return t.kind === "piece" ? { kind: "piece", piece: t.piece, m0: [pr.p0[0] * GOF(s), pr.p0[1] * GOF(s)], by: [0, 0], outcome: null } : null;
  }
}

/** The axes of the walls of a drag, vertical first. */
const axesOf = (walls: readonly Segment[]): Axis[] => (["v", "h"] as Axis[]).filter((a) => walls.some((x) => x.axis === a));

/** A wall drag's range for one axis one way, computed the first time the drag goes that way (kept with the drag). */
function rangeOf(s: Session, d: WallDrag, axis: Axis, dir: 1 | -1): MoveRange {
  const key = `${axis}${dir}`;
  let r = d.ranges[key];
  if (!r) {
    r = moveRange(stateOf(s), d.walls.filter((x) => x.axis === axis).map(refOf), axis, dir, s.ctx!);
    d.ranges[key] = r;
  }
  return r;
}

/** A room drag's range for a leg one way after the legs before it, computed the first time the drag goes there (kept
 *  with the drag). */
function roomRangeOf(s: Session, d: RoomDrag, legs: readonly XY[], axis: LegAxis, dir: 1 | -1): RoomRange {
  const key = `${JSON.stringify(legs)}|${axis}${dir}`;
  let r = d.ranges[key];
  if (!r) {
    r = roomRange(stateOf(s), d.rooms, legs, axis, dir, s.ctx!);
    d.ranges[key] = r;
  }
  return r;
}

const sameEvents = (a: readonly MoveEvent[] | null, b: readonly MoveEvent[] | null) => (a ?? []).map((e) => e.what).join("|") === (b ?? []).map((e) => e.what).join("|") && !a === !b;

/** Shift held at the last pointer move (a chain drawn by dragging draws room lines while it is held, N3). */
let shiftNow: boolean | null = null;

/** The drag's preview at grid point `p` (world point `w`): the outcome of the step it would make. `hold`: how many
 *  steps of the pointer a detent holds the wall (about one, at least 12 px on the screen). */
function dragTo(s: Session, d: Drag, p: XY, w: XY, hold = 1): Drag {
  const st = stateOf(s);
  const ctx = s.ctx!;
  const G = GOF(s);
  switch (d.kind) {
    case "wall": {
      // each axis: the pointer's steps across the walls, held at the detents of the range that way, never past the
      // outline (EDITOR2.md 3.1)
      let kv = 0;
      let kh = 0;
      let held: MoveEvent[] | null = null;
      let stop: Stop | null = null;
      const at: MoveEvent[] = [];
      const one = axesOf(d.walls).length === 1;
      let single: Outcome | null = null;
      for (const axis of axesOf(d.walls)) {
        const u = dragAmount(axis, d.w0, w, frameOf(s), G);
        const dir: 1 | -1 = u >= 0 ? 1 : -1;
        const range = rangeOf(s, d, axis, dir);
        const r = detentSteps(Math.abs(u), range.detents, range.hard, hold);
        if (axis === "v") kv = dir * r.k;
        else kh = dir * r.k;
        if (r.held !== null) held = [...(held ?? []), ...range.events.filter((e) => e.k === r.held! + 1)];
        if (r.stopped) stop = range.stop;
        if (r.k > 0) at.push(...range.events.filter((e) => e.k === r.k));
        if (one && r.k > 0) single = range.outcomes[r.k - 1] ?? null;
      }
      if (kv === d.kv && kh === d.kh && sameEvents(held, d.held) && !!stop === !!d.stop) return d;
      let outcome: Outcome | null = single;
      if (!one && (kv || kh)) {
        outcome = apply(st, { op: "moves", walls: d.walls.map(refOf), kv, kh }, ctx);
        // both axes at once and refused (a wall found nowhere after the others moved): the last allowed place stays
        if (!outcome.changed) return { ...d, stop: outcome.stop ?? { why: "outline", region: OUT, row: null, words: outcome.refused ?? "the walls stop here" } };
      }
      const k = d.seg.axis === "v" ? kv : kh;
      return { ...d, kv, kh, k, held, at, stop, outcome };
    }
    case "room": {
      // the legs follow the pointer on the grid, one axis at a time, held at the detents of each leg's range, never past
      // its limit (EDITOR2.md 4.4)
      const fr = frameOf(s);
      const v: XY = [dragAmount("v", d.w0, w, fr, G), dragAmount("h", d.w0, w, fr, G)];
      const draft = roomFollow(d.draft, v, (legs, axis, dir) => roomRangeOf(s, d, legs, axis, dir), hold);
      const legs = draftLegs(draft);
      const rg = draft.axis ? roomRangeOf(s, d, draft.legs, draft.axis, draft.dir) : null;
      const held = rg && draft.held !== null ? rg.events.filter((e) => e.k === draft.held! + 1) : null;
      const stop = rg && draft.stopped ? rg.stop : null;
      const at = rg && draft.k ? rg.events.filter((e) => e.k === Math.abs(draft.k)) : [];
      const same = JSON.stringify(legs) === JSON.stringify(d.legs) && JSON.stringify(held) === JSON.stringify(d.held) && JSON.stringify(stop) === JSON.stringify(d.stop);
      if (same) return { ...d, draft };
      let outcome: RoomOutcome | null = null;
      if (rg && draft.k) outcome = rg.outcomes[Math.abs(draft.k) - 1] ?? null;
      else if (legs.length) outcome = apply(st, { op: "room_move", rooms: d.rooms, legs }, ctx) as RoomOutcome;
      return { ...d, draft, legs, held, at, stop, outcome };
    }
    case "stretch": {
      const a1 = d.seg.axis === "v" ? p[1] : p[0];
      const r = stretchOf(d.seg, d.a0, a1);
      return r.from === d.from && r.to === d.to ? d : { ...d, ...r };
    }
    case "chain": {
      // the chain follows the pointer on the grid, a corner where the hand turns (EDITOR2.md 4.1); the step it would
      // make, its rooms tinted
      const draft = chainFollow(d.draft, p, { auto: !d.w, map: aptMap(st.plan) });
      const points = chainPoints(draft);
      const open = d.w ? d.open : shiftNow ?? d.open;
      if (JSON.stringify(points) === JSON.stringify(d.points) && open === d.open && draft.held === d.draft.held) return { ...d, draft };
      const outcome = points.length > 1 ? apply(st, { op: "chain", points, kind: open ? "open" : "wall" }, ctx) : null;
      return { ...d, draft, points, open, outcome };
    }
    case "end": {
      // the end follows the pointer along the wall in whole steps, pausing where it meets a wall (EDITOR2.md 4.2)
      const a1 = d.seg.axis === "v" ? p[1] : p[0];
      const dir: 1 | -1 = a1 >= d.at0 ? 1 : -1;
      const outward = d.end === "from" ? dir < 0 : dir > 0;
      const at: XY = d.seg.axis === "v" ? [d.seg.line, d.at0] : [d.at0, d.seg.line];
      const stops = outward ? chainStops(aptMap(st.plan), at, d.seg.axis === "v" ? "y" : "x", dir) : [];
      const r = snapAlong(Math.abs(a1 - d.at0), stops);
      const m = aptMap(st.plan);
      const lim = d.seg.axis === "v" ? [m.y0, m.y0 + m.h] : [m.x0, m.x0 + m.w];
      const to = Math.max(lim[0], Math.min(lim[1], d.at0 + dir * r.k));
      if (to === d.to && r.held === d.held) return d;
      const outcome = to === d.at0 ? null : apply(st, { op: "wall_end", wall: refOf(d.seg), end: d.end, to }, ctx);
      return { ...d, to, held: r.held, outcome };
    }
    case "door": {
      const outcome = apply(st, { op: "door_move", door: d.side, to: p }, ctx);
      return { ...d, to: p, outcome };
    }
    case "door_end": {
      // the end follows the pointer along the door's line in whole sides, never past its range (EDITOR2.md 3.6)
      const a1 = Math.round(d.axis === "v" ? p[1] : p[0]);
      const far = d.end === "lo" ? d.min : d.max;
      const stop = d.end === "lo" ? a1 < d.min : a1 > d.max;
      const to = Math.max(d.min, Math.min(d.max, a1));
      if (to === d.to && stop === d.stop) return d;
      const was = d.end === "lo" ? d.lo : d.hi;
      const span = d.end === "lo" ? { from: to, to: d.hi } : { from: d.lo, to };
      const outcome = to === was ? null : apply(st, { op: "door_span", wall: { axis: d.axis, line: d.line, ...span } }, ctx);
      return { ...d, to, stop: stop && to === far, outcome };
    }
    case "entrance": {
      const outcome = apply(st, { op: "entrance", at: p }, ctx);
      return { ...d, at: p, outcome };
    }
    case "piece": {
      const by: XY = [p[0] * G - d.m0[0], p[1] * G - d.m0[1]];
      const outcome = apply(st, pieceMoveStep(s, d.piece, by), ctx);
      return { ...d, by, outcome };
    }
  }
}

function sameTarget(a: Target | undefined, b: Target): boolean {
  if (!a || a.kind !== b.kind) return false;
  if ((a.kind === "wall" || a.kind === "fixed" || a.kind === "grip") && (b.kind === "wall" || b.kind === "fixed" || b.kind === "grip")) return a.seg.id === b.seg.id;
  if (a.kind === "door" && b.kind === "door") return a.side[0] === b.side[0] && a.side[1] === b.side[1];
  if (a.kind === "stretch" && b.kind === "stretch") return a.seg.id === b.seg.id && a.from === b.from && a.to === b.to;
  if (a.kind === "piece" && b.kind === "piece") return a.piece.room === b.piece.room && a.piece.index === b.piece.index && a.piece.mine === b.piece.mine;
  if (a.kind === "room" && b.kind === "room") return a.room === b.room;
  return true;
}

function onPointerMove(e: LayerPointer, view: LayerView): boolean {
  const ev = view as EditorView;
  const kind = pointerKind(typeOf(e));
  if (kind === "touch") {
    const at = local(view, e);
    if (at && touches.has(idOf(e))) touches.set(idOf(e), at);
    if (pinch) {
      const a1 = touches.get(pinch.ids[0]);
      const b1 = touches.get(pinch.ids[1]);
      if (a1 && b1) ev.setTransform(pinchView(pinch.t0, view.size, pinch.a0, pinch.b0, a1, b1));
      e.preventDefault();
      return true;
    }
    if (pinchDone) return true;
  }
  const s = S;
  if (!s) return floorMove(e, ev);
  if (!ready(s)) return false;
  const p = gridOf(view, s, e);
  const w = view.worldOf(e);
  if (!p || !w) return false;
  const screen = view.toScreen(w);
  const pr = press;
  shiftNow = e.shiftKey;
  if (s.drag?.kind === "chain" && s.drag.w) {
    // W mode: the leg in progress follows the pointer, pressed or not
    patch({ drag: dragTo(s, s.drag, p, [w.x, w.y]), screen, pointer: p });
    ev.setCursor?.("crosshair");
    return true;
  }
  if (!pr || pr.id !== idOf(e)) {
    // the hover (mouse and pen): what lies under the pointer, its length or reason after a rest
    if (kind === "touch") return false;
    const inside = insideApt(view, s, w);
    const t0: Target = targetAt(hitInputOf(s, view), p, view.u(PICK_PX[kind]), { fixed: true });
    const t: Target = !inside && t0.kind === "room" ? { kind: "none" } : t0;
    ev.setCursor?.(cursorOf(t));
    const same = sameTarget(s.hover?.target, t);
    if (restTimer) clearTimeout(restTimer);
    restTimer = setTimeout(() => {
      if (S && S.hover && sameTarget(S.hover.target, t)) patch({ hover: { target: t, rest: true } });
    }, REST_MS);
    patch({ pointer: inside ? p : null, screen, hover: t.kind === "none" ? null : { target: t, rest: same ? !!s.hover?.rest : false } });
    return false;
  }
  if (pr.dead) return true;
  if (!pr.dragging) {
    if (!isDragMove(pr.start, { x: e.clientX, y: e.clientY }, pr.kind)) return true;
    clearTimers();
    if (pr.held) {
      pr.dead = true;
      return true;
    }
    // the first movement in the plan's frame: the screen's axes with the frame's signs (a frame mirrors, never turns)
    const f = frameOf(s);
    const d = startDrag(s, pr, { dx: f.sx * (e.clientX - pr.start.x), dy: f.sy * (e.clientY - pr.start.y) });
    if (!d) {
      pr.dead = true;
      return true;
    }
    patch({ drag: dragTo(s, d, p, [w.x, w.y], holdOf(view, s)), hover: null, screen, fresh: null, list: false });
    return true;
  }
  if (s.drag) patch({ drag: dragTo(s, s.drag, p, [w.x, w.y], holdOf(view, s)), screen });
  return true;
}

/** Another layer took the press the editor saw (the windows layer, a press on a facade wall moving along it; H153): the
 *  editor forgets it, inside and outside. */
function onPointerCancel(): void {
  press = null;
  clearTimers();
  floorCancel();
}

/** Where the canvas's plan timeline stands (the windows layer's one timeline with the plan, WINDOWS.md 1; H153): inside
 *  an apartment its steps, outside the steps on the walls between apartments; `ctx` names which. */
export function planStepsNow(): { ctx: string; n: number } {
  if (S) return { ctx: `apt:${S.apt}`, n: S.history?.at ?? 0 };
  return { ctx: "floor", n: floorHistoryNow()?.at ?? 0 };
}

/** How many steps of the pointer a detent holds a dragged wall: one step, at least 12 px on the screen (EDITOR2.md 1.4). */
const holdOf = (view: LayerView, s: Session) => Math.max(1, view.u(12) / GOF(s));

function onPointerUp(e: LayerPointer, view: LayerView): boolean {
  const ev = view as EditorView;
  const kind = pointerKind(typeOf(e));
  if (kind === "touch") {
    touches.delete(idOf(e));
    if (pinch) {
      pinch = null;
      pinchDone = touches.size > 0;
      return true;
    }
    if (pinchDone) {
      pinchDone = touches.size > 0;
      return true;
    }
  }
  const pr = press;
  press = null;
  clearTimers();
  const s = S;
  // a tap that did not move: two of them are a double tap (enters an apartment, or leaves outside it)
  if (kind === "touch" && tapStart && tapStart.id === idOf(e) && !isDragMove(tapStart, { x: e.clientX, y: e.clientY }, "touch") && !(pr && pr.dragging)) {
    const now = { t: Date.now(), x: e.clientX, y: e.clientY };
    if (isDoubleTap(lastTap, now)) {
      lastTap = null;
      tapStart = null;
      if (!pr && doubleAt(e, ev)) return true;
    } else lastTap = now;
  }
  tapStart = null;
  if (!s) return floorUp(e, ev);
  if (!pr || pr.id !== idOf(e) || !ready(s)) return false;
  if (pr.w) {
    // W mode: a click fixes a corner; a click on the chain's start closes it and ends it
    const d = s.drag;
    if (d?.kind === "chain" && d.w) {
      if (closesAtStart(d.draft)) chainNow(d);
      else patch({ drag: { ...d, draft: chainCorner(d.draft) } });
    }
    return true;
  }
  if (pr.dead || pr.held) return true;
  if (!pr.dragging) {
    const p = gridOf(view, s, e) ?? pr.p0;
    // a click inside a room on a wall of the apartment's outline (within the pick tolerance) selects that wall for its
    // dimensions (H139, AP53); a click further into the room still selects the room, a drag from there still draws
    const fixed = !e.shiftKey && pr.target.kind === "room" ? hitSegment(segsOf(stateOf(s)), p, view.u(PICK_PX[pr.kind]), GOF(s), (x) => x.kind === "outline") : null;
    // Shift+click adds a wall to the walls selected (N1, EDITOR2.md 3.3)
    const sel: Sel | null = fixed ? { kind: "fixed", seg: fixed.seg } : e.shiftKey ? shiftClickOf(pr.target, p, s.sel) : clickOf(pr.target, p, s.sel);
    patch({ sel, list: false, fresh: null, drag: null, last: s.last?.refused ? null : s.last });
    return true;
  }
  const d = s.drag;
  if (!d) return true;
  switch (d.kind) {
    case "wall":
      if (d.walls.length > 1 && (d.kv || d.kh)) {
        const at: XY = s.sel?.kind === "wall" ? s.sel.at : gripOf(d.seg);
        // the wall pressed keeps the chips (the last of the walls followed)
        doStep({ op: "moves", walls: d.walls.map(refOf), kv: d.kv, kh: d.kh }, (st) => followWalls(st, [...d.walls.slice(1), d.walls[0]], d.kv, d.kh, at));
      } else if (d.k) {
        const at: XY = s.sel?.kind === "wall" ? s.sel.at : gripOf(d.seg);
        doStep({ op: "move", wall: refOf(d.seg), k: d.k }, (st) => followWall(st, d.seg, d.k, at));
      } else patch({ drag: null, last: d.stop ? { notes: [], refused: d.stop.words } : s.last });
      break;
    case "stretch":
      patch({ drag: null, sel: { kind: "stretch", seg: d.seg, from: d.from, to: d.to }, list: false, fresh: null });
      break;
    case "room":
      // released: the move is one step (its legs), the rooms moved stay selected (N5, EDITOR2.md 4.4)
      if (d.legs.length && d.outcome?.changed) doStep({ op: "room_move", rooms: d.rooms, legs: d.legs }, (st) => roomSel(st, d.rooms));
      else patch({ drag: null, last: d.stop ? { notes: [], refused: d.stop.words } : s.last });
      break;
    case "chain":
      // released: the chain is made (one step); a chain shorter than a step makes nothing
      if (d.points.length > 1) chainNow(d);
      else patch({ drag: null });
      break;
    case "end":
      endNow(d);
      break;
    case "door_end": {
      // released: the door's new width is one step; the door stays selected
      const span = d.end === "lo" ? { from: d.to, to: d.hi } : { from: d.lo, to: d.to };
      const ref = { axis: d.axis, line: d.line, ...span };
      if (d.outcome?.changed) doStep({ op: "door_span", wall: ref }, (st) => doorSelOn(st.plan, ref));
      else patch({ drag: null, last: d.outcome?.refused ? { notes: [], refused: d.outcome.refused } : s.last });
      break;
    }
    case "door":
      if (d.outcome?.changed) doStep({ op: "door_move", door: d.side, to: d.to }, (st) => {
        const g = st.plan.doors[st.plan.doors.length - 1];
        return g ? { kind: "door", side: g.at } : null;
      });
      else patch({ drag: null, last: d.outcome?.refused ? { notes: [], refused: d.outcome.refused } : s.last });
      break;
    case "entrance":
      if (d.outcome?.changed) doStep({ op: "entrance", at: d.at }, () => ({ kind: "entrance" }));
      else patch({ drag: null, last: d.outcome?.refused ? { notes: [], refused: d.outcome.refused } : s.last });
      break;
    case "piece": {
      const c = centreOf(d.piece.piece);
      if (d.by[0] || d.by[1]) doStep(pieceMoveStep(s, d.piece, d.by), (st) => followPiece(st, s.program, [c[0] + d.by[0], c[1] + d.by[1]]));
      else patch({ drag: null });
      break;
    }
  }
  return true;
}

/** A double-click (double tap): outside, on an apartment, enters it; inside, outside the apartment, leaves it. */
function doubleAt(e: { clientX: number; clientY: number }, view: EditorView): boolean {
  const w = view.worldOf(e);
  if (!w) return false;
  const s = S;
  if (s) {
    if (s.drag?.kind === "chain" && s.drag.w) {
      chainNow(s.drag);
      return true;
    }
    if (insideApt(view, s, w)) return true;
    leave(view);
    return true;
  }
  const hit = hitAt(w, view.model);
  if (!hit) return false;
  void enter(view, hit.apartment);
  return true;
}

export function onDoubleClick(e: { clientX: number; clientY: number }, view: LayerView): boolean {
  return doubleAt(e, view as EditorView);
}

/** A click outside the apartment while inside: on another apartment the editor leaves and the page selects it. */
export function onClickOutside(view: EditorView): void {
  if (S) leave(view);
}

/** A click in the app's Select whose press the editor did not take (EDITOR.md 3.1, P6): inside the apartment entered it
 *  is the editor's (nothing is selected); elsewhere the editor leaves (the draft stays) and the canvas selects what the
 *  click hit, for the chat as ever (AP13). Outside an apartment the canvas selects. */
function onSelectClick(hit: LayerHit, view: LayerView): boolean {
  if (!S) return false;
  if (hit?.apartment === S.apt) return true;
  leave(view as EditorView);
  return false;
}

/** The app leaves the apartment entered (the draft stays) when the editor is off (a job's walls proposal over the plan,
 *  the canvas gone) or the canvas shows another project or subdivision. */
export function settleEditor(view: EditorView, on: boolean): void {
  if (S && (!on || !sessionOf(view))) leave(view);
}

function onKey(e: LayerKey, view: LayerView): boolean {
  const ev = view as EditorView;
  const s = S;
  if (!s) {
    if (floorKey(e, ev)) return true;   // outside: undo, redo, save, the arrows on an apartment wall, Delete, Esc
    const a = keyAction(e, "outside", null);
    if (a?.do === "enter" && view.selection.length === 1 && !view.selection[0].room) {
      e.preventDefault();
      void enter(ev, view.selection[0].apartment);
      return true;
    }
    return false;
  }
  const sel = s.sel;
  const axes = sel?.kind === "wall" && sel.also?.length ? axesOf([...sel.also, sel.seg]) : undefined;
  const a = keyAction(e, "inside", sel ? { kind: sel.kind, axis: sel.kind === "wall" || sel.kind === "stretch" ? sel.seg.axis : undefined, axes, door: sel.kind === "wall" ? !!wallDoor(s) : undefined, open: sel.kind === "wall" ? sel.seg.kind === "open" : undefined } : null);
  if (!a) return false;
  const wd = s.drag?.kind === "chain" && s.drag.w ? s.drag : null;
  // Enter is the editor's only to end a chain drawn with W
  if (a.do === "enter" && !wd) return false;
  if (a.do === "escape") {
    const what = escapeAction({ dragging: !!s.drag || !!press?.dragging, open: s.list, selected: !!s.sel, inside: true, wmode: !!wd, justEnded: s.justEnded });
    e.preventDefault();
    if (what === "end" && wd) {
      // W mode: the chain ends at its last corner; a second Esc right after undoes it
      const before = S?.history?.at ?? 0;
      chainNow(wd, chainToCorner(wd.draft));
      if ((S?.history?.at ?? 0) > before) patch({ justEnded: true });
      else patch({ drag: null });
    } else if (what === "undo") {
      patch({ justEnded: false });
      undoStep();
    } else if (what === "cancel") {
      press = null;
      patch({ drag: null });
    } else if (what === "close") patch({ list: false, fresh: null });
    else if (what === "clear") patch({ sel: null });
    else if (what === "leave") leave(ev);
    return true;
  }
  if (!ready(s)) return false;
  e.preventDefault();
  if (s.justEnded) patch({ justEnded: false });
  switch (a.do) {
    case "undo":
      undoStep();
      break;
    case "redo":
      redoStep();
      break;
    case "save":
      if (dirty(s)) void save(ev);
      break;
    case "delete":
      removeSelected();
      break;
    case "nudge":
      if (sel?.kind === "wall" && sel.also?.length) {
        // several walls: an arrow moves those across it one step (N1, EDITOR2.md 3.3)
        const walls = [...sel.also, sel.seg];
        const kv = wallKeySteps({ axis: "v", line: 0, from: 0, to: 1 }, a.v, frameOf(s), GOF(s));
        const kh = wallKeySteps({ axis: "h", line: 0, from: 0, to: 1 }, a.v, frameOf(s), GOF(s));
        const moving = walls.filter((x) => (x.axis === "v" ? kv : kh) !== 0);
        if (moving.length) doStep({ op: "moves", walls: moving.map(refOf), kv, kh }, (st) => followWalls(st, walls, kv, kh, sel.at));
      } else if (sel?.kind === "wall") {
        const k = wallKeySteps(sel.seg, a.v, frameOf(s), GOF(s));
        if (k) doStep({ op: "move", wall: refOf(sel.seg), k }, (st) => followWall(st, sel.seg, k, sel.at));
      } else if (sel?.kind === "stretch") {
        const k = wallKeySteps(sel.seg, a.v, frameOf(s), GOF(s));
        const seg = stretchSeg(sel.seg, sel.from, sel.to);
        if (k) doStep({ op: "move", wall: stretchRef(sel), k }, (st) => followWall(st, seg, k, gripOf(seg)));
      } else if (sel?.kind === "room") {
        // the selected rooms one step (N5, EDITOR2.md 4.4)
        const rooms = [...(sel.also ?? []), sel.room];
        const leg = roomKeyLeg(a.v, frameOf(s));
        if (leg[0] || leg[1]) doStep({ op: "room_move", rooms, legs: [leg] }, (st) => roomSel(st, rooms));
      } else if (sel?.kind === "piece") {
        const p = pieceSel(s);
        if (p) {
          const by = pieceKeyMove(a.v, a.big, frameOf(s), GOF(s));
          const c = centreOf(p.piece);
          doStep(pieceMoveStep(s, p, by, false), (st) => followPiece(st, s.program, [c[0] + by[0], c[1] + by[1]]));
        }
      }
      break;
    case "turn": {
      const p = pieceSel(s);
      if (p) pieceStepOn(s, p, "piece_turn", { dir: a.dir });
      break;
    }
    case "flip": {
      const p = pieceSel(s);
      if (p) pieceStepOn(s, p, "piece_flip", { axis: a.axis });
      break;
    }
    case "swing":
      swingStep(a.what, sel?.kind === "wall" ? wallDoor(s)?.sides[0] : undefined);
      break;
    case "door":
      // a door of the marked stretch's width (N4), else a door at the pointer
      if (doorOnStretch()) break;
      if (s.pointer) addDoorAt(s.pointer);
      else patch({ last: { notes: [], refused: "point at a wall between two rooms for a door (D)" } });
      break;
    case "open":
      sidesSelected("open");
      break;
    case "wall":
      sidesSelected("wall");
      break;
    case "chain":
      // W: a chain starts at the grid point under the pointer, a click per corner (EDITOR2.md 4.1); not while dragging
      if (press?.dragging || s.drag) break;
      if (s.pointer) {
        const at = gridPoint(s.pointer);
        patch({ drag: { kind: "chain", draft: chainBegin(at), open: e.shiftKey, w: true, points: [at], outcome: null }, sel: null, list: false, fresh: null, hover: null });
      } else patch({ last: { notes: [], refused: "point inside the apartment to start a wall there (W)" } });
      break;
    case "enter":
      if (wd) chainNow(wd);
      break;
  }
  return true;
}

/** The remove chip's words for a selected wall (N2: a free-standing wall just goes; once the studio saves plans with
 *  lists, the rest of a wall between the two rooms stands free). */
function removeTitle(seg: Segment): string {
  if (seg.kind === "free") return "Remove the free-standing wall (Delete)";
  if (seg.kind === "room" && LISTS_SAVED) return "Remove the wall: the two rooms become one, the rest of the wall between them stands free (Delete)";
  return "Remove the wall: the two rooms become one (Delete)";
}

/** The number of chips beside a selected wall (EditorHtml): door, split and remove (a free-standing wall: split and
 *  remove), open or wall for one wall between two rooms or a room line, and the door's two arrows where it carries one. */
function wallChipCount(plan: EditPlan, seg: Segment, sel: Extract<Sel, { kind: "wall" }>): number {
  const one = !sel.also?.length;
  const opens = one && seg.kind === "room";
  const walls = one && seg.kind === "open";
  const wd = doorOnWall(plan, seg, sel.at);
  return (seg.kind === "free" ? 2 : 3) + (opens || walls ? 1 : 0) + (wd ? swingChipCount(plan, wd) : 0);
}

/**
 * A selected wall's contextual dimensions as drawn (AP53, H139; studio/dims.ts `wallDims`): of the wall being dragged alone
 * (the numbers follow it live), else of the one wall selected or of a wall of the outline selected for its dimensions,
 * in the plan drawn now (`drawing`, the dragged state's while a drag changes it). Each dimension line runs through the
 * middle of the wall (or of the part facing the neighbour) unless the wall's length label or its chips stand there:
 * then along the wall to the nearest clear place (`dimAlong`).
 */
function wallDimsNow(view: EditorView, s: Session, st: EditorState, drawing: Placed & DrawnLists): DimLine[] {
  const d = s.drag;
  let seg: Pick<Segment, "axis" | "line" | "from" | "to"> | null = null;
  let picked: { seg: Segment; sel: Extract<Sel, { kind: "wall" }> } | null = null;
  if (d?.kind === "wall") {
    if (d.walls.length !== 1) return [];
    seg = { axis: d.seg.axis, line: d.seg.line + (d.outcome?.changed ? d.k : 0), from: d.seg.from, to: d.seg.to };
  } else if (d) return [];
  else if (s.sel?.kind === "wall" && !s.sel.also?.length) {
    const f = findSegment(segsOf(st), s.sel.seg);
    if (f) picked = { seg: f, sel: s.sel };
    seg = f;
  } else if (s.sel?.kind === "fixed") seg = findSegment(segsOf(st), s.sel.seg);
  if (!seg) return [];
  const G = GOF(s);
  const fr = frameOf(s);
  const [a, b] = endsOf(seg).map((q) => gridToWorld(fr, G, q));
  const v = seg.axis === "v";
  const ref = { axis: seg.axis, line: v ? a[0] : a[1], lo: Math.min(v ? a[1] : a[0], v ? b[1] : b[0]), hi: Math.max(v ? a[1] : a[0], v ? b[1] : b[0]) };
  const dims = wallDims(drawing, ref, drawing.panel_m ?? PANEL_M);
  if (!dims.length) return [];
  const dy = placeOf(view, s.apt)?.dy ?? 0;
  // screen pixels along the wall
  const scr = (t: number) => {
    const q = view.toScreen(v ? { x: ref.line, y: t + dy } : { x: t, y: ref.line + dy });
    return v ? q.y : q.x;
  };
  const k = scr(1) - scr(0);
  const busy: Record<"-1" | "1", [number, number][]> = { "-1": [], "1": [] };
  if (picked && Math.abs(k) > 1e-9) {
    const m = scr((ref.lo + ref.hi) / 2);
    // the wall's length label (EditorHtml `ex-len`): left of a vertical wall's middle, below a horizontal one's
    if (v) busy["-1"].push([m - 11, m + 11]);
    else busy["1"].push([m - 32, m + 32]);
    // its chips: right of a vertical wall, above a horizontal one, at the point clicked
    const at = gridToWorld(fr, G, picked.sel.at);
    const n = wallChipCount(stateOf(s).plan, picked.seg, picked.sel);
    const place = chipPlace(view.toScreen({ x: at[0], y: at[1] + dy }), n, v ? "right" : "above", 16, view.size);
    const sz = chipRowSize(n);
    if (v) busy["1"].push([place.top - 2, place.top + sz.h + 2]);
    else busy["-1"].push([place.left - 2, place.left + sz.w + 2]);
  }
  return dims.map((w) => {
    let along = w.along;
    if (Math.abs(k) > 1e-9) {
      const lo = Math.min(scr(w.facing[0]), scr(w.facing[1]));
      const hi = Math.max(scr(w.facing[0]), scr(w.facing[1]));
      const pos = dimAlong(scr(w.along), lo + 6, hi - 6, busy[w.side < 0 ? "-1" : "1"], [-DIM_BAND_PX, 2]);
      along = (pos - scr(0)) / k;
    }
    return shiftDim(wallDimLine(seg.axis, w, along), dy);
  });
}

/** There is something to save: steps, or a resumed draft whose plan differs from the design it started from. */
function dirty(s: Session): boolean {
  if (!s.history) return false;
  if (stepsOf(s.history).length > 0) return true;
  return s.resumed !== null && !!s.source && JSON.stringify(s.history.state.plan) !== JSON.stringify(s.source);
}

// ── drawing (world units; `dy` the floor's place in the stack) ──

function EditorSvg({ view }: { view: EditorView }) {
  const s = useSession();
  // the daylight gradient while the Design performance line Daylight covers this apartment (AP62)
  const daylight = useDaylightCovers(s?.apt ?? null, view);
  if (!s) return null;
  const pl = placeOf(view, s.apt);
  if (!pl) return null;
  const u = view.u;
  const veil = <path className="ex-dim" d={`M -100000 -100000 L 100000 -100000 L 100000 100000 L -100000 100000 Z ${ringsPath(pl.rings, pl.dy)}`} fillRule="evenodd" />;
  if (!ready(s)) {
    return (
      <g className="ex-layer">
        {veil}
        <path d={ringsPath(pl.rings, pl.dy)} className="dz-apt ex-outline" strokeWidth={u(2.6)} fillRule="evenodd" />
      </g>
    );
  }
  const G = GOF(s);
  const fr = frameOf(s);
  const dy = pl.dy;
  const W = (p: XY): XY => {
    const q = gridToWorld(fr, G, p);
    return [q[0], q[1] + dy];
  };
  const PW = (p: XY): XY => {
    const q = planToWorld(fr, p);
    return [q[0], q[1] + dy];
  };
  const d = s.drag;
  const st: EditorState = d && "outcome" in d && d.outcome?.changed ? d.outcome.state : stateOf(s);
  const plan = st.plan;
  const drawing = editDrawing(s.brief, plan);
  const detail = detailIn(view, G);
  const shown = detail > 1 ? shownPieces(plan, s.program) : [];
  const stale = isStale(s.furnish);
  const flags = new Map(flagsOf(plan, G, s.program, view.settings?.doors, panelOfBrief(s.brief)).map((f) => [`${f.room}:${f.index}`, f.why]));
  const line = (a: XY, b: XY) => `M ${a[0]} ${a[1]} L ${b[0]} ${b[1]}`;
  const segPath = (sg: Pick<Segment, "axis" | "line" | "from" | "to">) => {
    const [a, b] = endsOf(sg);
    return line(W(a), W(b));
  };
  const boxPath = (b: [number, number, number, number]) => {
    const pts = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].map((q) => PW(q as XY));
    return "M " + pts.map((q) => `${q[0]} ${q[1]}`).join(" L ") + " Z";
  };
  const piecePath = (pc: FPiece) =>
    pc.lines
      .filter((l) => l.points.length > 1)
      .map((l) => "M " + l.points.map((q) => PW(q).join(" ")).join(" L ") + (l.closed ? " Z" : ""))
      .join(" ");
  const doorPath = (sides: XYg[]) => {
    const sp = spanOf({ sides });
    return sp.axis === "v" ? line(W([sp.line, sp.lo]), W([sp.line, sp.hi])) : line(W([sp.lo, sp.line]), W([sp.hi, sp.line]));
  };
  const cellsPath = (cells: readonly [number, number][]) =>
    cells
      .map(([x, y]) => {
        const b = cellWorldBox(fr, G, x, y);
        return `M ${b[0]} ${b[1] + dy} L ${b[2]} ${b[1] + dy} L ${b[2]} ${b[3] + dy} L ${b[0]} ${b[3] + dy} Z`;
      })
      .join(" ");
  const selRoom = s.sel?.kind === "room" ? s.sel.room : null;
  const hov = !d ? s.hover?.target ?? null : null;
  const wallSel = s.sel?.kind === "wall" && !d ? findSegment(segsOf(stateOf(s)), s.sel.seg) : null;
  const pieceKey = (p: { room: string; index: number; mine: boolean }) => `${p.mine ? "m" : "p"}:${p.room}:${p.index}`;
  const selPiece = s.sel?.kind === "piece" ? pieceKey(s.sel) : null;
  return (
    <g className="ex-layer">
      {veil}
      <path d={ringsPath(pl.rings, dy)} className="dz-ground" fillRule="evenodd" />
      {drawing && <PlanBody d={drawing} dy={dy} u={u} detail={Math.max(1, detail) as Detail} over={daylight ? <DaylightRooms d={drawing} dy={dy} u={u} rooms={new Set(drawing.rooms.map((r) => r.key))} depth={view.settings?.daylight?.depth} /> : null} />}
      {/* furniture: the program's in its rooms, the architect's in their (a flagged piece amber) */}
      {/* the program's pieces of an earlier plan while the Furnisher works on this one: a faint dashed trace; the new
          ones fade in (IN82 part 4, H310) */}
      {shown.length > 0 && (
        <g key={`fu${s.furnish.at}`} className={`ex-furniture${s.furnish.at > 0 ? " arrived" : ""}`}>
          {shown.map((p) => (
            <path
              key={pieceKey(p)}
              d={piecePath(p.piece)}
              className={`ex-piece${p.mine ? " mine" : ""}${p.mine && flags.has(`${p.room}:${p.index}`) ? " flagged" : ""}${!p.mine && stale ? " stale" : ""}`}
              strokeWidth={u(p.mine ? 0.95 : 0.75)}
              strokeDasharray={!p.mine && stale ? `${u(3)} ${u(2.5)}` : undefined}
            />
          ))}
          {shown
            .filter((p) => p.mine && flags.has(`${p.room}:${p.index}`))
            .map((p) => (
              <path key={`f${pieceKey(p)}`} d={boxPath(boxOf(p.piece))} className="ex-flag" strokeWidth={u(1.4)} />
            ))}
        </g>
      )}
      {/* walls being dragged: each band in the colour of the room that grows; the outline that stops them in red at its
          row; a wall pausing at a detent in amber (N1) */}
      {d?.kind === "wall" &&
        d.walls.map((x) => {
          const k = x.axis === "v" ? d.kv : d.kh;
          return k && x.kind !== "free" ? <path key={`b${x.id}`} d={cellsPath(bandOf(x, k))} className="ex-band" style={{ fill: roomFill(stateOf(s).plan.legend[k > 0 ? x.low : x.high] ?? "") }} strokeWidth={u(1.2)} /> : null;
        })}
      {d?.kind === "wall" && d.stop && (() => {
        const L = d.seg.line + d.k;
        const r = d.stop.row;
        const path = r === null ? segPath({ ...d.seg, line: L }) : d.seg.axis === "v" ? line(W([L, r]), W([L, r + 1])) : line(W([r, L]), W([r + 1, L]));
        return <path d={path} className="ex-stop" strokeWidth={u(4)} />;
      })()}
      {d?.kind === "wall" && d.held && !d.stop && <path d={segPath({ ...d.seg, line: d.seg.line + d.k })} className="ex-stop" style={{ stroke: AMBER }} strokeWidth={u(4)} />}
      {/* the plan as it is now for the windows' flags, and their clashes' red bars over these walls (W2, H155) */}
      <WindowsLivePlan apt={s.apt} d={drawing} view={view} />
      {/* a stretch of a wall, being marked or selected (N1, EDITOR2.md 3.4) */}
      {(() => {
        const x = d?.kind === "stretch" ? d : !d && s.sel?.kind === "stretch" ? s.sel : null;
        if (!x) return null;
        const a: XY = x.seg.axis === "v" ? [x.seg.line, x.from] : [x.from, x.seg.line];
        const b: XY = x.seg.axis === "v" ? [x.seg.line, x.to] : [x.to, x.seg.line];
        const tick = (q: XY) => (x.seg.axis === "v" ? line(W([q[0] - 0.3, q[1]]), W([q[0] + 0.3, q[1]])) : line(W([q[0], q[1] - 0.3]), W([q[0], q[1] + 0.3])));
        return <path d={`${line(W(a), W(b))} ${tick(a)} ${tick(b)}`} className="ex-sel-wall" strokeWidth={u(6)} />;
      })()}
      {/* a wall chain or a wall's end: the rooms it would close tinted (N3, EDITOR2.md 4.1, 4.2) */}
      {(d?.kind === "chain" || d?.kind === "end") && d.outcome?.changed && (d.outcome.made ?? []).length > 0 && (() => {
        const cells = cellsOf(d.outcome.state.plan);
        const all = (d.outcome.made ?? []).flatMap((x) => cells.get(x.room) ?? []);
        return <path d={cellsPath(all)} className="ex-newroom" strokeWidth={u(1.4)} />;
      })()}
      {drawing && <path d={ringsPath(pl.rings, dy)} className="dz-apt ex-outline" strokeWidth={u(2.6)} fillRule="evenodd" />}
      {drawing && <PlanDoors d={drawing} dy={dy} u={u} detail={Math.max(1, detail) as Detail} />}
      {/* doors a wall move would drop: crossed out */}
      {d && "outcome" in d &&
        (d.outcome?.dropped ?? []).map((x: DoorChange, i: number) => {
          const sp = spanOf({ sides: x.sides });
          const c: XY = sp.axis === "v" ? [sp.line, (sp.lo + sp.hi) / 2] : [(sp.lo + sp.hi) / 2, sp.line];
          const h = (sp.hi - sp.lo) / 2;
          return <path key={`x${i}`} d={`${line(W([c[0] - h, c[1] - h]), W([c[0] + h, c[1] + h]))} ${line(W([c[0] - h, c[1] + h]), W([c[0] + h, c[1] - h]))}`} className="ex-dropped" strokeWidth={u(2)} />;
        })}
      {/* the wall chain in the accent (a room line dashed): a dot where it meets a wall, an open circle at a free end;
          refused (it would draw nothing) in red (N3, EDITOR2.md 4.1) */}
      {d?.kind === "chain" && (() => {
        const m0 = aptMap(stateOf(s).plan);
        const pts = d.points;
        const bad = !!d.outcome && !d.outcome.changed;
        const cross = (q: XY, r: number) => `${line(W([q[0] - r, q[1]]), W([q[0] + r, q[1]]))} ${line(W([q[0], q[1] - r]), W([q[0], q[1] + r]))}`;
        return (
          <g>
            {pts.length > 1 && <path d={"M " + pts.map((q) => W(q).join(" ")).join(" L ")} className={`ex-cutline ok${bad ? " refused" : ""}`} strokeWidth={u(4)} strokeLinejoin="miter" strokeDasharray={d.open ? `${u(7)} ${u(4)}` : undefined} />}
            {pts.length === 1 && <path d={cross(pts[0], 0.3)} className="ex-cutline ok" strokeWidth={u(1.6)} />}
            {chainCrossings(m0, pts).map((q) => {
              const c = W(q);
              return <circle key={`j${q[0]},${q[1]}`} cx={c[0]} cy={c[1]} r={u(3.6)} className="ex-joint" />;
            })}
            {freeEnds(m0, pts).map((q) => {
              const c = W(q);
              return <circle key={`f${q[0]},${q[1]}`} cx={c[0]} cy={c[1]} r={u(4.6)} className="ex-handle" strokeWidth={u(1.6)} />;
            })}
          </g>
        );
      })()}
      {/* a wall's end dragged: the wall's new extent in the accent (N3, EDITOR2.md 4.2) */}
      {d?.kind === "end" && (() => {
        const other = d.end === "from" ? d.seg.to : d.seg.from;
        const P = (t: number): XY => (d.seg.axis === "v" ? [d.seg.line, t] : [t, d.seg.line]);
        const bad = !!d.outcome && !d.outcome.changed;
        const c = W(P(d.to));
        return (
          <g>
            {d.to !== other && <path d={line(W(P(other)), W(P(d.to)))} className={`ex-cutline ok${bad ? " refused" : ""}`} strokeWidth={u(4)} />}
            <circle cx={c[0]} cy={c[1]} r={u(5)} className="ex-handle on" strokeWidth={u(1.6)} />
          </g>
        );
      })()}
      {/* the floor under the pointer: a small cross at the grid point a wall drawn from here starts at (4.1) */}
      {!d && hov?.kind === "room" && s.pointer && (() => {
        const q = [Math.round(s.pointer[0]), Math.round(s.pointer[1])] as XY;
        return <path d={`${line(W([q[0] - 0.22, q[1]]), W([q[0] + 0.22, q[1]]))} ${line(W([q[0], q[1] - 0.22]), W([q[0], q[1] + 0.22]))}`} className="ex-snap" strokeWidth={u(1.4)} />;
      })()}
      {/* the wall points near the pointer, where a new wall can start; the one under it, or dragged from, larger */}
      {(() => {
        const at = d?.kind === "chain" ? d.draft.start : hov?.kind === "point" ? hov.point.at : null;
        const near = !d && s.pointer ? pointsNear(pointsOf(stateOf(s)), s.pointer, u(56) / G) : [];
        const all = at && !near.some((w) => w.at[0] === at[0] && w.at[1] === at[1]) && (d?.kind !== "chain" || pointsOf(stateOf(s)).some((w) => w.at[0] === at[0] && w.at[1] === at[1])) ? [...near, { at, dirs: [] }] : near;
        if (d && d.kind !== "chain") return null;
        return all.map((w) => {
          const c = W(w.at);
          const hot = !!at && at[0] === w.at[0] && at[1] === w.at[1];
          return <circle key={`p${w.at[0]},${w.at[1]}`} cx={c[0]} cy={c[1]} r={u(hot ? 5 : 3.4)} className={`ex-point${hot ? " on" : ""}`} strokeWidth={u(1.3)} />;
        });
      })()}
      {/* the selection: a wall in the accent with its grip, a room's outline, a door's or a piece's */}
      {selRoom && drawing && (() => {
        const r = drawing.rooms.find((x) => x.key === selRoom);
        return r ? <path d={ringsPath(r.rings, dy)} className="ex-sel-room" strokeWidth={u(2.6)} fillRule="evenodd" /> : null;
      })()}
      {s.sel?.kind === "wall" && !d && (s.sel.also ?? []).map((x) => <path key={`a${x.id}`} d={segPath(x)} className="ex-sel-wall" strokeWidth={u(4)} />)}
      {/* the rooms selected with Shift, or the rooms a drag moves in the accent and a room it pushes in amber (N5, 4.4) */}
      {drawing && (() => {
        const keys = d?.kind === "room" ? d.rooms : !d && s.sel?.kind === "room" ? s.sel.also ?? [] : [];
        const pushed = d?.kind === "room" && d.outcome?.changed ? (d.outcome.pushed ?? []).filter((r) => !keys.includes(r)) : [];
        return [...keys.map((k) => ({ k, amber: false })), ...pushed.map((k) => ({ k, amber: true }))].map(({ k, amber }) => {
          const r = drawing.rooms.find((x) => x.key === k);
          return r ? <path key={`r${k}`} d={ringsPath(r.rings, dy)} className="ex-sel-room" style={amber ? { stroke: AMBER } : undefined} strokeWidth={u(2.6)} fillRule="evenodd" /> : null;
        });
      })()}
      {wallSel && <Grip seg={wallSel} W={W} u={u} />}
      {/* a wall of the outline selected for its dimensions (H139): a subtle line in the accent */}
      {!d && s.sel?.kind === "fixed" && (() => {
        const f = findSegment(segsOf(st), s.sel.seg);
        return f ? <path d={segPath(f)} className="ex-sel-fixed" strokeWidth={u(3)} /> : null;
      })()}
      {/* a selected wall's contextual dimensions (AP53, H139), live while it is dragged */}
      {drawing && <DimsSvg dims={wallDimsNow(view, s, st, drawing)} u={u} className="ex-wall-dims" />}
      {/* a selected free-standing wall: a white handle at each free end, a dot where it touches a wall (N3, 4.2) */}
      {wallSel && (wallSel.kind === "free" || (s.sel?.kind === "wall" && s.sel.handle)) && (() => {
        const ends = wallEnds(aptMap(stateOf(s).plan), wallSel);
        const h = s.sel?.kind === "wall" ? s.sel.handle : undefined;
        return ends.map((e) => {
          const c = W(e.at);
          const handle = (wallSel.kind === "free" && e.free) || (!!h && h[0] === e.at[0] && h[1] === e.at[1]);
          if (!handle && wallSel.kind !== "free") return null;
          return handle
            ? <circle key={`h${e.end}`} cx={c[0]} cy={c[1]} r={u(hov?.kind === "end" && hov.end === e.end ? 6 : 5)} className={`ex-handle${hov?.kind === "end" && hov.end === e.end ? " on" : ""}`} strokeWidth={u(1.6)} />
            : <circle key={`h${e.end}`} cx={c[0]} cy={c[1]} r={u(3.6)} className="ex-joint" />;
        });
      })()}
      {s.sel?.kind === "door" && !d && (() => {
        const g = groupAt(plan, s.sel.side);
        return g ? <path d={doorPath(g.sides)} className="ex-sel-door" strokeWidth={u(6)} /> : null;
      })()}
      {/* a selected door's end handles, or the door being widened or narrowed by one (N4, EDITOR2.md 3.6) */}
      {(() => {
        const x = d?.kind === "door_end" ? d : null;
        const ends = x ? [] : !d ? doorEndsOf(s, plan) : [];
        if (x) {
          const P = (t: number): XY => (x.axis === "v" ? [x.line, t] : [t, x.line]);
          const lo = x.end === "lo" ? x.to : x.lo;
          const hi = x.end === "hi" ? x.to : x.hi;
          const c = W(P(x.to));
          return (
            <g>
              <path d={line(W(P(lo)), W(P(hi)))} className={`ex-sel-door${x.stop ? " refused" : ""}`} strokeWidth={u(6)} />
              <circle cx={c[0]} cy={c[1]} r={u(5)} className="ex-handle on" strokeWidth={u(1.6)} />
            </g>
          );
        }
        return ends.map((e) => {
          const c = W(e.at);
          const on = hov?.kind === "door_end" && hov.end === e.end;
          return <circle key={`de${e.end}`} cx={c[0]} cy={c[1]} r={u(on ? 6 : 5)} className={`ex-handle${on ? " on" : ""}`} strokeWidth={u(1.6)} />;
        });
      })()}
      {s.sel?.kind === "entrance" && !d && (() => {
        const e = entranceOf(plan);
        return e.sides.length ? <path d={doorPath(e.sides)} className="ex-sel-door" strokeWidth={u(6)} /> : null;
      })()}
      {selPiece && !d && (() => {
        const p = shown.find((x) => pieceKey(x) === selPiece);
        return p ? <path d={boxPath(boxOf(p.piece))} className="ex-sel-piece" strokeWidth={u(1.6)} /> : null;
      })()}
      {/* the hover: a movable wall in the accent, a door, the entrance or a piece outlined */}
      {hov && (hov.kind === "wall" || hov.kind === "grip") && <path d={segPath(hov.seg)} className="ex-hover" strokeWidth={u(4)} />}
      {hov?.kind === "door" && (() => {
        const g = groupAt(plan, hov.side);
        return g ? <path d={doorPath(g.sides)} className="ex-hover" strokeWidth={u(5)} /> : null;
      })()}
      {hov?.kind === "entrance" && (() => {
        const e = entranceOf(plan);
        return e.sides.length ? <path d={doorPath(e.sides)} className="ex-hover" strokeWidth={u(5)} /> : null;
      })()}
      {hov?.kind === "piece" && <path d={boxPath(boxOf(hov.piece.piece))} className="ex-hover-piece" strokeWidth={u(1.4)} />}
      {drawing && <PlanLabels d={drawing} dy={dy} u={u} skip={d ? null : selRoom} />}
    </g>
  );
}

// ── what appears beside the selection, the labels at the pointer, the card (screen pixels) ──

function EditorHtml({ view }: { view: EditorView }) {
  const s = useSession();
  if (!s) return null;
  const pl = placeOf(view, s.apt);
  if (!ready(s) || !pl) {
    return (
      <div className="ex-card sn-hit-ignore ex-card-wait" role="status">
        <div className="ex-card-line">
          <b>{s.apt}</b>
          <span className={s.status === "error" ? "ex-err" : ""}>{s.status === "error" ? s.error : "Opening …"}</span>
          {s.status === "error" && (
            <button type="button" className="sn-linkbtn" onClick={() => leave(view)}>leave</button>
          )}
        </div>
      </div>
    );
  }
  const G = GOF(s);
  const fr = frameOf(s);
  const dy = pl.dy;
  const scr = (p: XY) => {
    const q = gridToWorld(fr, G, p);
    return view.toScreen({ x: q[0], y: q[1] + dy });
  };
  const pscr = (p: XY) => {
    const q = planToWorld(fr, p);
    return view.toScreen({ x: q[0], y: q[1] + dy });
  };
  const st = stateOf(s);
  const plan = st.plan;
  const words = roomWords(plan);
  const h = s.history;
  const size = view.size;
  const d = s.drag;
  const sel = d ? null : s.sel;
  let chips: ReactNode = null;
  if (sel?.kind === "wall") {
    const seg = findSegment(segsOf(st), sel.seg);
    if (seg) {
      const at = scr(sel.at);
      const m = scr(gripOf(seg));
      const side = seg.axis === "v" ? "right" : "above";
      // a wall that carries a door (or the entrance): the door's two arrows too, for the door nearest the point clicked
      const wd = doorOnWall(plan, seg, sel.at);
      const [w0, w1] = endsOf(seg).map((q) => scr(q));
      // N4 (EDITOR2.md 4.5): a wall between two rooms opens (O), a room line becomes a wall again (W); one wall at a time
      const one = !sel.also?.length;
      const opens = one && seg.kind === "room";
      const walls = one && seg.kind === "open";
      const place = chipPlace(at, wallChipCount(plan, seg, sel), side, 16, size);
      const lenAt = seg.axis === "v" ? { left: m.x - 70, top: m.y - 9 } : { left: m.x - 30, top: m.y + 14 };
      chips = (
        <>
          <span className="ex-len num sn-hit-ignore" style={{ left: Math.max(4, lenAt.left), top: lenAt.top }}>{dimText((seg.to - seg.from) * G)}</span>
          <ChipRow place={place} label={seg.kind === "free" ? "The selected free-standing wall" : "The selected wall"}>
            {seg.kind !== "free" && <Chip icon="door" title="A door here (D)" onClick={() => addDoorAt(sel.at)} />}
            {opens && <Chip icon="open" title={asShown(`Open the wall: no wall between ${words(seg.low)} and ${words(seg.high)}, still two rooms (O)`)} onClick={() => sidesSelected("open")} />}
            {walls && <Chip icon="wall" title="Make it a wall again (W)" onClick={() => sidesSelected("wall")} />}
            <Chip icon="split" title="Split the wall here: each part then moves alone" onClick={() => doStep({ op: "split", wall: refOf(seg), at: seg.axis === "v" ? sel.at[1] : sel.at[0] }, (n) => {
              const after = segsOf(n).find((x) => x.axis === seg.axis && x.line === seg.line && x.from <= (seg.axis === "v" ? sel.at[1] : sel.at[0]) && (seg.axis === "v" ? sel.at[1] : sel.at[0]) < x.to);
              return after ? { kind: "wall", seg: after, at: sel.at } : null;
            })} />
            <Chip icon="remove" title={removeTitle(seg)} onClick={() => removeSelected()} tone="warn" />
            {wd && swingChips(plan, wd, Math.abs(w1.y - w0.y) > Math.abs(w1.x - w0.x), wd.sides[0])}
          </ChipRow>
        </>
      );
    }
  } else if (sel?.kind === "stretch") {
    // a stretch of a wall: its length and its chips: open (O), a wall again (W, where it is open or carries a door), a
    // door of its width (D), remove; dragged across it moves on its own (N1, N4: EDITOR2.md 3.4, 3.6, 4.5); a stretch of
    // a free-standing wall only goes
    const m = scr(sel.seg.axis === "v" ? [sel.seg.line, (sel.from + sel.to) / 2] : [(sel.from + sel.to) / 2, sel.seg.line]);
    const side = sel.seg.axis === "v" ? "right" : "above";
    const lenAt = sel.seg.axis === "v" ? { left: m.x - 70, top: m.y - 9 } : { left: m.x - 30, top: m.y + 14 };
    const between = sel.seg.kind !== "free";
    const isOpen = sel.seg.kind === "open";
    const len = metres((sel.to - sel.from) * G);
    const door = between && doorGroupsOn(plan, sel.seg.axis, sel.seg.line, sel.from, sel.to);
    const n = between ? 3 + (!isOpen && door ? 1 : 0) : 1;
    chips = (
      <>
        <span className="ex-len num sn-hit-ignore" style={{ left: Math.max(4, lenAt.left), top: lenAt.top }}>{dimText((sel.to - sel.from) * G)}</span>
        <ChipRow place={chipPlace(m, n, side, 16, size)} label="The selected stretch of a wall">
          {between && !isOpen && <Chip icon="open" title={asShown(`Open this piece: no wall between ${words(sel.seg.low)} and ${words(sel.seg.high)} over ${len}, still two rooms (O)`)} onClick={() => sidesSelected("open")} />}
          {between && (isOpen || door) && <Chip icon="wall" title={isOpen ? "Make this piece a wall again (W)" : "Make this piece all wall: its door goes (W)"} onClick={() => sidesSelected("wall")} />}
          {between && <Chip icon="door" title={`A door of ${len} here (D)`} onClick={() => doorOnStretch()} />}
          <Chip icon="remove" title={sel.seg.kind === "free" ? "Remove this piece of the free-standing wall (Delete)" : asShown(`Remove: ${words(sel.seg.low)} and ${words(sel.seg.high)} become one room${LISTS_SAVED ? ", the rest of the wall stands free" : ""} (Delete)`)} onClick={() => removeSelected()} tone="warn" />
        </ChipRow>
      </>
    );
  } else if (sel?.kind === "room") {
    const drawing = editDrawing(s.brief, plan);
    const r = drawing?.rooms.find((x) => x.key === sel.room);
    const rb = r ? ringsBox(r.rings, dy) : null;
    if (r && rb) {
      // above the room's outline (AP51, H135), not over its middle
      const box = screenBox(view.toScreen({ x: rb.minX, y: rb.minY }), view.toScreen({ x: rb.maxX, y: rb.maxY }));
      chips = (
        <RoomChip
          box={box}
          size={size}
          name={roomShort(roomNames(plan)[sel.room] ?? r.name)}
          area={areaText(r.area_m2)}
          open={s.list}
          onToggle={() => patch({ list: !s.list })}
          types={typesToOffer(s.types, plan.legend[sel.room] ?? null)}
          zones={s.zones}
          current={plan.legend[sel.room] ?? null}
          onPick={(t) => doStep({ op: "retype", room: sel.room, type: t }, () => ({ kind: "room", room: sel.room }))}
          onRemove={() => removeSelected()}
          fresh={s.fresh === sel.room}
          listTitle={s.fresh === sel.room ? `The new room is a … (a click elsewhere keeps ${roomShort(plan.legend[sel.room] ?? "")})` : undefined}
        />
      );
    }
  } else if (sel?.kind === "door" || sel?.kind === "entrance") {
    // a door or the entrance: two arrows (AP30), along the opening (the hinge to its other end) and across it (the
    // other side), beside the door past the end of its opening, clear of either swing; a door also its remove chip
    const g = sel.kind === "door" ? groupAt(plan, sel.side) : null;
    const e = sel.kind === "entrance" ? entranceOf(plan) : null;
    const sides = g ? g.sides : e && e.sides.length ? e.sides : null;
    if (sides) {
      const sp = spanOf({ sides });
      const [p0, p1] = (sp.axis === "v" ? [[sp.line, sp.lo], [sp.line, sp.hi]] : [[sp.lo, sp.line], [sp.hi, sp.line]]).map((q) => scr(q as XY));
      const vertical = Math.abs(p1.y - p0.y) > Math.abs(p1.x - p0.x);
      const end = vertical ? (p0.y > p1.y ? p0 : p1) : p0.x > p1.x ? p0 : p1;
      const eg = e ? groupAt(plan, e.sides[0]) : null;
      const n = (g ? 1 : 0) + ((g ?? eg) ? swingChipCount(plan, (g ?? eg)!) : 0);
      chips = (
        <ChipRow place={chipPlace(end, n, vertical ? "below" : "right", 12, size)} label={g ? "The selected door" : "The entrance"}>
          {(g ?? eg) && swingChips(plan, (g ?? eg)!, vertical)}
          {g && <Chip icon="remove" title="Remove the door (Delete)" onClick={() => removeSelected()} tone="warn" />}
        </ChipRow>
      );
    }
  } else if (sel?.kind === "piece") {
    const p = shownPieces(plan, s.program).find((x) => x.room === sel.room && x.index === sel.index);
    if (p) {
      const b = boxOf(p.piece);
      const c1 = pscr([b[0], b[1]]);
      const c2 = pscr([b[2], b[3]]);
      const right = { x: Math.max(c1.x, c2.x), y: (c1.y + c2.y) / 2 };
      const n = p.mine ? 4 : 3;
      chips = (
        <ChipRow place={chipPlace(right, n, "right", 12, size)} label="The selected piece of furniture">
          <Chip icon="turn" title="Turn clockwise (R; Shift+R the other way)" onClick={(sh) => pieceStepOn(s, p, "piece_turn", { dir: sh ? -1 : 1 })} />
          <Chip icon="flip" title="Flip left to right (F; Shift+F top to bottom)" onClick={(sh) => pieceStepOn(s, p, "piece_flip", { axis: sh ? "y" : "x" })} />
          <Chip icon="remove" title="Remove the piece (Delete)" onClick={() => removeSelected()} tone="warn" />
          {p.mine && <Chip icon="program" title={`Let the program place ${asShown(words(p.room))}`} onClick={() => doStep({ op: "furniture_back", room: p.room }, () => null)} />}
        </ChipRow>
      );
    }
  }
  // the label at the pointer while dragging, the length or reason at rest
  let tip: { text: string; tone: string } | null = null;
  if (d?.kind === "wall") {
    // the words of EDITOR2.md 3.1 and 3.7: what the step made does, what one more step would do (amber), the outline
    const n = Math.max(Math.abs(d.kv), Math.abs(d.kh));
    const parts = [...(n ? [`+${metres(n * G)}`] : []), ...(d.walls.length > 1 ? [`${d.walls.length} walls`] : [])];
    const head = parts.length ? `${parts.join(" · ")} · ` : "";
    if (d.stop) tip = { text: `${head}stops: ${asShown(d.stop.words)}`, tone: "stop" };
    else if (d.held?.length) tip = { text: `${head}one more step and ${asShown(d.held.map((x) => x.what).join(" and "))}`, tone: "held" };
    else if (d.at.length) tip = { text: `${head}${asShown(d.at.map((x) => (x.more ? `${x.what}: ${x.more}` : x.what)).join("; "))}`, tone: "" };
    else if (d.walls.length === 1 && d.k && d.seg.kind !== "free") {
      const left = beyondWidth(stateOf(s), d.seg, d.k);
      tip = { text: left ? `${head}${asShown(words(left.room))} ${metres(left.cells * G)} wide` : head.slice(0, -3), tone: "" };
    } else if (d.kv || d.kh) tip = { text: head.slice(0, -3), tone: "" };
  } else if (d?.kind === "room") {
    // the way the rooms went (each leg), what the step does, what one more step would do (amber), the limit (N5, 4.4)
    const by = d.legs.map((l) => metres((Math.abs(l[0]) + Math.abs(l[1])) * G)).join(", then ");
    const head = [...(d.legs.length ? [by] : []), ...(d.rooms.length > 1 ? [`${d.rooms.length} rooms`] : [])].join(" · ");
    const pre = head ? `${head} · ` : "";
    const pushed = d.outcome?.changed ? (d.outcome.pushed ?? []).filter((r) => !d.rooms.includes(r)) : [];
    if (d.stop) tip = { text: `${pre}stops: ${asShown(d.stop.words)}`, tone: "stop" };
    else if (d.held?.length) tip = { text: `${pre}${asShown(d.held.map((x) => x.ahead).join("; "))}`, tone: "held" };
    else if (d.at.length) tip = { text: `${pre}${asShown(d.at.map((x) => x.now).join("; "))}`, tone: "" };
    else if (pushed.length) tip = { text: `${pre}pushes ${asShown(pushed.map(words).join(" and "))} along`, tone: "" };
    else tip = { text: head || "drag to move the room, the others make place", tone: "" };
  } else if (d?.kind === "stretch") {
    tip = { text: `${metres((d.to - d.from) * G)} of the wall · drag it across to move it on its own, or open it (O), a door (D)`, tone: "why" };
  } else if (d?.kind === "door_end") {
    // the door's width; at the far end of its range why it stops there (N4, EDITOR2.md 3.6)
    const w = (d.end === "lo" ? d.hi - d.to : d.to - d.lo) * G;
    const far = d.end === "lo" ? d.to === d.min : d.to === d.max;
    const o = d.outcome;
    if (o && !o.changed && o.refused) tip = { text: asShown(o.refused), tone: "stop" };
    else tip = { text: `door ${metres(w)}${far && d.why ? ` · ${asShown(d.why)}` : ""}`, tone: d.stop ? "stop" : far ? "held" : "" };
  } else if (d?.kind === "chain") {
    // the leg in progress, its length; what the chain closes, or that it ends free (EDITOR2.md 4.1)
    const pts = d.points;
    const last = pts.length > 1 ? pts[pts.length - 2] : pts[0];
    const end = pts[pts.length - 1];
    const leg = Math.abs(end[0] - last[0]) + Math.abs(end[1] - last[1]);
    const o = d.outcome;
    const made = o?.changed ? o.made ?? [] : [];
    const parts: string[] = [];
    if (d.open) parts.push("room line");
    if (pts.length > 1) parts.push(metres(leg * G));
    if (made.length === 1) parts.push(`closes a room of ${areaText(made[0].cells * G * G)}`);
    else if (made.length > 1) parts.push(`closes ${made.length} rooms: ${made.map((x) => areaText(x.cells * G * G)).join(" and ")}`);
    else if (pts.length > 1 && o?.changed && freeEnds(aptMap(stateOf(s).plan), pts).length) parts.push("ends free");
    if (d.draft.held) parts.push("on the wall: drag on to cross it");
    const entrance = o?.notes.find((x) => x.startsWith("the entrance"));
    if (entrance) parts.push(asShown(entrance));
    if (d.w) parts.push(pts.length > 1 ? "click a corner · Enter ends" : "move to draw · click a corner");
    if (pts.length < 2 && !d.w) parts.push("drag to draw a wall (with Shift a room line)");
    if (o && !o.changed && o.refused) tip = { text: asShown(o.refused), tone: "stop" };
    else tip = { text: parts.join(" · "), tone: d.draft.held || entrance ? "held" : "" };
  } else if (d?.kind === "end") {
    const o = d.outcome;
    const len = Math.abs(d.to - (d.end === "from" ? d.seg.to : d.seg.from));
    const made = o?.changed ? o.made ?? [] : [];
    const joins = o?.changed ? o.notes.filter((x) => x.includes(" joins ")) : [];
    const parts = [metres(len * G)];
    if (made.length) parts.push(`closes a room of ${areaText(made[0].cells * G * G)}`);
    if (joins.length) parts.push(asShown(joins.join("; ")));
    if (!len) parts.push("the wall goes");
    if (d.held) parts.push("on the wall: drag on to cross it");
    if (o && !o.changed && o.refused) tip = { text: asShown(o.refused), tone: "stop" };
    else tip = { text: parts.join(" · "), tone: d.held ? "held" : "" };
  } else if (d && "outcome" in d && d.outcome && !d.outcome.changed && d.outcome.refused) {
    tip = { text: asShown(d.outcome.refused), tone: "stop" };
  } else if (!d && s.hover?.rest && !isSelected(s.hover.target, s.sel)) {
    const t = s.hover.target;
    const flag = t.kind === "piece" && t.piece.mine ? flagsOf(plan, G, s.program, view.settings?.doors, panelOfBrief(s.brief)).find((f) => f.room === t.piece.room && f.index === t.piece.index) : null;
    const w = flag ? flag.why.join(", ") : restWords(t, G);
    if (w) tip = { text: asShown(w), tone: t.kind === "fixed" || flag ? "why" : "" };
  }
  const notes = cardNotes({
    resumed: s.resumed,
    notes: s.last?.notes ?? [],
    refused: s.last?.refused ?? null,
    flags: flagsOf(plan, G, s.program, view.settings?.doors, panelOfBrief(s.brief)).map((f) => {
      const p = shownPieces(plan, s.program).find((x) => x.mine && x.room === f.room && x.index === f.index);
      return flagWords(p?.piece.name ?? "piece", words(f.room), f.why);
    }),
    error: s.check?.state === "failed" ? s.check.error : null,
    furniture: s.check?.state === "done" ? furnitureNotes(s.check.check, (ch) => {
      const nm = roomNames(plan)[ch];
      return nm ? roomShort(nm) : null;
    }) : [],
  });
  const centre = view.toScreen({ x: (pl.box.minX + pl.box.maxX) / 2, y: (pl.box.minY + pl.box.maxY) / 2 });
  return (
    <>
      {chips}
      <RefurnishBadge f={s.furnish} apt={s.apt} at={centre} size={size} />
      {tip && s.screen && (() => {
        const w = tip.text.length * 7 + 24;   // one line of 11 px monospace
        const left = s.screen.x + 16 + w > size.w - 8 ? Math.max(8, s.screen.x - 16 - w) : s.screen.x + 16;
        const amber = tip.tone === "held" ? { color: AMBER, borderColor: AMBER } : {};
        return <span className={`ex-tip sn-hit-ignore ${tip.tone}`} style={{ left, top: Math.max(6, s.screen.y - 30), ...amber }}>{tip.text}</span>;
      })()}
      <EditCard
        apartment={s.apt}
        variant={s.variant}
        steps={stepsOf(h).length}
        view={s.check}
        notes={notes}
        canUndo={canUndo(h)}
        canRedo={canRedo(h)}
        dirty={dirty(s)}
        blocked={saveProblems(plan, { base: h.base })[0] ?? null}
        saving={s.status === "saving"}
        error={s.error}
        folded={s.folded}
        showFailed={s.showFailed}
        onFold={() => patch({ folded: !s.folded })}
        onFailed={() => patch({ showFailed: !s.showFailed })}
        roomName={(ch) => {
          const nm = roomNames(plan)[ch];
          return nm ? roomShort(nm) : null;
        }}
        grid={G}
        onRoom={(ch) => patch({ sel: roomNames(stateOf(S ?? s).plan)[ch] ? { kind: "room", room: ch } : null, list: false, fresh: null })}
        selected={s.sel?.kind === "room" ? s.sel.room : null}
        onAll={() => patch({ sel: null })}
        onUndo={() => undoStep(true)}
        onRedo={() => redoStep(true)}
        onSave={() => void save(view)}
        onDiscard={() => void discard()}
      />
    </>
  );
}

/** The furnisher's badge in the apartment (IN82 part 4, H310): "Refurnishing F2-04 · 6 s" with a spinner while the
 *  Furnisher works on the plan drawn, the reason when it placed nothing; the seconds come from the one shared clock
 *  (ui/useSecond.ts), which runs only while a badge counts. */
function RefurnishBadge({ f, apt, at, size }: { f: Furnish; apt: string; at: { x: number; y: number }; size: { w: number; h: number } }) {
  const now = useSecond(f.since !== null);
  const b = badgeOf(f, apt, now || performance.now());
  if (!b) return null;
  const x = Math.min(Math.max(at.x, 120), Math.max(120, size.w - 120));
  const y = Math.min(Math.max(at.y, 40), Math.max(40, size.h - 40));
  return (
    <span className={`ex-furnish sn-hit-ignore${b.busy ? " busy" : " none"}`} role="status" aria-live="polite" style={{ left: x, top: y }} title={b.text}>
      {b.busy && <i className="spin" aria-hidden="true" />}
      <span className="t">{b.text}</span>
    </span>
  );
}

/** The hovered target is the object selected (its length or reason is shown by the selection already). */
function isSelected(t: Target, sel: Sel | null): boolean {
  if (!sel) return false;
  if ((t.kind === "wall" || t.kind === "grip") && sel.kind === "wall") return t.seg.id === sel.seg.id;
  if (t.kind === "stretch" && sel.kind === "stretch") return true;
  if (t.kind === "piece" && sel.kind === "piece") return t.piece.room === sel.room && t.piece.index === sel.index && t.piece.mine === sel.mine;
  return false;
}

/** The amber of a pause (a detent, EDITOR2.md 1.4): the editor's own token (styles/editor.css). */
const AMBER = "var(--ex-amber)";

/** The room just beyond a wall moved `k` steps and how many cells of it are left there in the narrowest row (on the plan
 *  before the move), or null at the outline: "the studio 1.25 m wide" at the pointer. */
function beyondWidth(st: EditorState, seg: Segment, k: number): { room: string; cells: number } | null {
  const m = aptMap(st.plan);
  const dir = k > 0 ? 1 : -1;
  const at = (i: number, r: number) => (seg.axis === "v" ? regionAt(m, dir > 0 ? seg.line + i : seg.line - 1 - i, r) : regionAt(m, r, dir > 0 ? seg.line + i : seg.line - 1 - i));
  let best: { room: string; cells: number } | null = null;
  const n = Math.abs(k);
  for (let r = seg.from; r < seg.to; r++) {
    const room = at(n, r);
    if (room === OUT) continue;
    let c = 0;
    while (c <= m.w + m.h && at(n + c, r) === room) c++;
    if (!best || c < best.cells) best = { room, cells: c };
  }
  return best;
}

// ── the layer: inside one apartment, else outside (the apartment walls, ui/editor/FloorLevel.tsx) ──

function LayerSvg({ view }: { view: EditorView }) {
  const s = useSession();
  if (s && !sessionOf(view)) return null;   // another subdivision's session, until the app leaves it
  return s ? <EditorSvg view={view} /> : <FloorSvg view={view} />;
}

function LayerHtml({ view }: { view: EditorView }) {
  const s = useSession();
  const w = useWaiting();
  useEffect(() => {
    if (!S) ensureFloor(view);
    void enterWhenRead(view);   // an apartment double-clicked while the designs were read opens now
  });
  if (s && !sessionOf(view)) return null;
  if (s) return <EditorHtml view={view} />;
  return (
    <>
      {w && (
        <div className="ex-card sn-hit-ignore ex-card-wait" role="status">
          <div className="ex-card-line">
            <b>{w.apt}</b>
            <span>opens once the designs are read …</span>
            <button type="button" className="sn-linkbtn" onClick={() => setWaiting(null)}>cancel</button>
          </div>
        </div>
      )}
      <FloorHtml view={view} />
    </>
  );
}

// The layer lives in the Select tool (EDITOR.md section 6, P6): no tool on the bar and no key; in Select it gets the
// pointer, key and double-click events before the canvas's own selection (`studio/layers.ts` inSelect), in the app as on
// the try-out page.
export const editorLayer: CanvasLayer & {
  onDoubleClick: typeof onDoubleClick;
  onClickOutside: typeof onClickOutside;
  enter: typeof enter;
  leave: typeof leave;
} = {
  tool: "plan",
  key: "",
  label: "Plan editor",
  title: "In Select: drag the walls between apartments; double-click an apartment to edit its plan",
  enabled: true,
  inSelect: true,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onKey,
  onSelectClick,
  render: (view) => ({ svg: <LayerSvg view={view as EditorView} />, html: <LayerHtml view={view as EditorView} /> }),
  hidden: (view) => hiddenOf(view),
  onDoubleClick,
  onClickOutside,
  enter,
  leave,
};
