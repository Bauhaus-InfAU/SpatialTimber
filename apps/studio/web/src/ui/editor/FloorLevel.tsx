/** @jsxRuntime automatic */
// The plan editor outside the apartments (EDITOR.md 2.8, 3.1 to 3.7; package P5): the architect moves the walls between
// apartments on the floor's world grid. A movable apartment wall under the pointer is drawn in the accent; dragged, it
// follows the pointer in steps of 0.625 m up to the limit of the rooms behind it (the reason at the row that stops it),
// and the rooms of both apartments follow at once (`studio/editor/floor.ts`); each step of the drag is asked of the
// server (`walls_preview`, one request in flight, the latest step waiting), whose refusal shows at the wall, and a
// release on a refused step snaps back to the last one it allowed. A click selects a wall (its grip, a split chip,
// the arrow keys); an apartment's chip `F2-03 · 3r ▾ · 71.9 m²` lists the mix's types with their ranges (information);
// an entrance drags along its wall to the places the server names. While the subdivision has unsaved wall changes the
// walls card at the lower centre lists the changed apartments with their mix ranges and whose rooms follow, with Undo,
// Redo, discard and Save as new subdivision (`walls_save` with `carry`, then `S<n+1>` opens), and entering an apartment
// is refused. Kept outside React, as the inside session is (ui/editor/EditorLayer.tsx calls it while no apartment is
// entered).
import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { textsIn, useTexts, aptType } from "@spatialtimber/ui/lang";
import { call } from "../../api";
import { roomFill } from "../../design/model";
import type { XY } from "../../design/model";
import { LABEL, cellPx, detailOf } from "../../studio/canvasDraw";
import type { Detail } from "../../studio/canvasDraw";
import type { EditBrief, EditPlan } from "../../studio/editor/cells";
import { editDrawing } from "../../studio/editDraw";
import { Previewer, aptChip, enterRefused, notOffered, outsideRange, rangeNote, asShown, savedWords, typeChoices, wallsHead, wallsRows } from "../../studio/editor/check";
import type { FloorPreview } from "../../studio/editor/check";
import { applyFloor, aptCells, aptMapOf, aptOfRegion, bandRegions, carryOf, changedApartments, floorLimits, floorMapOf, floorSegments, localPlan, regionWords, roomOfRegion, startFloor } from "../../studio/editor/floor";
import type { FloorDesignIn, FloorIn, FloorOutcome, FloorSource, FloorState, FloorStep } from "../../studio/editor/floor";
import { G_DEFAULT, regionAt } from "../../studio/editor/grid";
import { canRedoFloor, canUndoFloor, dropFloorRefused, floorHistory, floorSteps, pushFloor, rebase, redoFloor, releaseSteps, undoFloor, wallsUnsaved } from "../../studio/editor/outside";
import type { FloorHistory } from "../../studio/editor/outside";
import { studioUndo } from "../../studio/undo";
import { clampSteps, endsOf, metres, piecesOf, refOf } from "../../studio/editor/segments";
import { dimText } from "../../studio/dims";
import type { Limit, Segment, Stop, WallPiece } from "../../studio/editor/segments";
import { PICK_PX, REST_MS, closedWallCursor, closedWallPress, closedWallRefusal, floorCursorOf, floorDragOf, floorRestWords, floorTakes, floorTargetAt, gripOf, handleTitle, handlesShown, isDragMove, keyAction, pointerKind, wallHandles, wallKeySteps } from "../../studio/editor/gestures";
import type { FloorHitInput, FloorTarget, PointerKind, WallHandle } from "../../studio/editor/gestures";
import { dragSteps } from "../../studio/editor/move";
import type { LayerKey, LayerPointer } from "../../studio/layers";
import { Chip, ChipRow, ChipSvg, chipPlace } from "./Chips";
import { FootCard } from "./EditCard";
import { REQUEST_ON } from "../../studio/requests";
import { boxAbove, screenBox } from "../../studio/boxPlace";
import type { EditorView, WallsSaveAnswer } from "./EditorLayer";
import { Grip, PlanBody, PlanDoors, PlanLabels } from "./PlanSvg";
import { SideHandle } from "../SideHandle";
import { DesignsButton, SheetIcon, designsButtonWidth } from "../NameTag";
import { OriginPill, UnmetBadge, originWidth } from "./OriginChip";
import { Icon } from "../Header";
import { EDITOR } from "../../texts/editor";
import { starWords } from "../../studio/starHint";
import { saidError } from "../../texts/server";

// ── the session of a subdivision's walls ──

type Probe = { kind: "probe"; drag: number; k: number; at: number };
type Steps = { kind: "steps"; key: string };
export type FloorDrag =
  | { kind: "wall"; id: number; fi: number; floor: number; seg: Segment; w0: XY; lim: { plus: Limit; minus: Limit }; k: number; stop: Stop | null; outcome: FloorOutcome | null; server: Record<number, string | null> }
  | { kind: "entrance"; fi: number; floor: number; apt: string; place: [XY, XY] | null };

export type FloorSession = {
  folder: string;
  sid: string;
  /** what the start state was built from (the designs read) */
  key: string;
  status: "loading" | "ready" | "saving" | "error";
  error: string | null;
  h: FloorHistory | null;
  /** the server's answer for the ops of the steps now (`previewFor`: their JSON) */
  preview: FloorPreview | null;
  previewFor: string;
  /** the server's answer for no ops: the mix's types, where each entrance can go at the start */
  base: FloorPreview | null;
  last: { notes: string[]; refused: string | null } | null;
  /** The architect tried to enter an apartment while the walls were unsaved */
  enterRefused: boolean;
  sel: { fi: number; floor: number; seg: Segment; at: XY } | null;
  drag: FloorDrag | null;
  /** the apartment whose type list is open */
  list: string | null;
  /** what lies under the pointer (mouse and pen), its words after a rest, and the pointer on the screen */
  hover: { fi: number; floor: number; target: FloorTarget; rest: boolean } | null;
  screen: { x: number; y: number } | null;
};

let F: FloorSession | null = null;
let previewer: Previewer | null = null;
let loading: string | null = null;
let dragIds = 0;
const listeners = new Set<() => void>();
const set = (next: FloorSession | null) => {
  F = next;
  for (const f of listeners) f();
};
export const patchFloor = (p: Partial<FloorSession>) => {
  if (F) set({ ...F, ...p });
};
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};
/** Told at every change of the session (the app draws again when the apartments the editor draws change). */
export const subscribeFloor = subscribe;
export const useFloor = () => useSyncExternalStore(subscribe, () => F);
export const floorSession = () => F;
const errText = (e: unknown) => saidError(e);
export const GF = G_DEFAULT;

/** The floor's history now (null before it was loaded): the inside level asks it before entering. */
export const floorHistoryNow = (): FloorHistory | null => F?.h ?? null;

// ── loading: the subdivision's floors and the accepted designs that fit ──

type OpenAnswer = { plan: EditPlan; brief: EditBrief };

/** The floor session for the open subdivision, built (again) once the designs were read or read again. */
export function ensureFloor(view: EditorView): void {
  const folder = view.folder ?? null;
  const sid = view.subdivision;
  if (!folder || !sid || !view.designsRead) return;
  const key = `${folder}|${sid}|${view.designsKey ?? ""}`;
  if ((F && F.key === key) || loading === key) return;
  loading = key;
  void loadFloor(view, folder, sid, key);
}

async function loadFloor(view: EditorView, folder: string, sid: string, key: string): Promise<void> {
  if (!F || F.folder !== folder || F.sid !== sid) {
    previewer?.stop();
    set({ folder, sid, key: "", status: "loading", error: null, h: null, preview: null, previewFor: "", base: null, last: null, enterRefused: false, sel: null, drag: null, list: null, hover: null, screen: null });
    previewer = new Previewer({ call }, { folder, from: sid, doc: view.exportDoc ?? null }, onPreview, onPreviewError);
  }
  try {
    const designs: Record<string, FloorDesignIn> = {};
    const want = view.model.apartments.map((a) => ({ apt: a.id, acc: view.acceptedOf?.(a.id) ?? null })).filter((x) => x.acc?.design && x.acc.fits);
    for (let i = 0; i < want.length; i += 6)
      await Promise.all(
        want.slice(i, i + 6).map(async ({ apt, acc }) => {
          const o = await call<OpenAnswer>("edit_open", { folder, subdivision: sid, apartment: apt, from: acc!.design });
          designs[apt] = { id: acc!.design!, plan: o.plan, brief: o.brief };
        }),
      );
    if (loading !== key) return;
    const src: FloorSource = {
      floors: view.model.layouts.map((fl) => ({ floor: fl.floor, units: fl.units.map((u) => ({ id: u.id, rings: u.rings, typeName: u.typeName, entrance: u.entrance ?? null })) })),
      apartments: view.model.apartments.map((a) => ({ id: a.id, floor: a.floor, unitId: a.unitId })),
      designs,
      G: GF,
    };
    const start = startFloor(src);
    const h = F?.h ? rebase(F.h, start) : floorHistory(start);
    patchFloor({ key, status: F?.status === "saving" ? "saving" : "ready", h, error: null });
    if (F) seedFloorUndo(F, h);
    previewer?.ask([], { kind: "steps", key: "[]" } satisfies Steps);
    if (h.ops.length) askSteps();
  } catch (e) {
    if (loading === key) patchFloor({ status: "error", error: errText(e) });
  } finally {
    if (loading === key) loading = null;
  }
}

// ── the server's previews ──

function askSteps(): void {
  if (!F?.h || !previewer) return;
  const ops = F.h.ops;
  previewer.ask(ops, { kind: "steps", key: JSON.stringify(ops) } satisfies Steps);
}

function onPreview(tag: unknown, a: FloorPreview): void {
  const s = F;
  if (!s?.h) return;
  const t = tag as Steps | Probe;
  if (t.kind === "probe") {
    const d = s.drag;
    if (d?.kind !== "wall" || d.id !== t.drag) return;
    const why = a.refused.includes(t.at) ? a.problems.find((x) => x.op === t.at)?.why ?? textsIn(EDITOR).refusedByServer : null;
    patchFloor({ drag: { ...d, server: { ...d.server, [t.k]: why } } });
    return;
  }
  if (t.key === "[]") patchFloor({ base: a });
  if (t.key !== JSON.stringify(s.h.ops)) return;
  if (a.refused.length) {
    const why: Record<number, string> = {};
    for (const p of a.problems) why[p.op] = p.why;
    const r = dropFloorRefused(s.h, a.refused, why);
    patchFloor({ h: r.history, last: { notes: [], refused: r.dropped.map((x) => `${x.step.words ?? textsIn(EDITOR).aStep}: ${x.why}`).join("; ") } });
    seedFloorUndo(s, r.history);
    askSteps();
    return;
  }
  patchFloor({ preview: a, previewFor: t.key });
}

function onPreviewError(tag: unknown, error: string): void {
  if ((tag as Steps | Probe).kind === "steps") patchFloor({ error });
}

/** Ask the server about the step a drag has reached (its op after the ops of the steps now). */
export function probe(d: Extract<FloorDrag, { kind: "wall" }>): void {
  if (!F?.h || !previewer || !d.outcome?.op || d.k in d.server) return;
  previewer.ask([...F.h.ops, d.outcome.op], { kind: "probe", drag: d.id, k: d.k, at: F.h.ops.length } satisfies Probe);
}

export const newDragId = () => ++dragIds;

// ── steps, undo, redo, discard, save ──

/** The apartments a step names, as the architect reads them. */
export function floorStepWords(state: FloorState, step: FloorStep): string {
  const tx = textsIn(EDITOR);
  switch (step.op) {
    case "move":
    case "split": {
      const s = floorSegments(state, step.floor).find((x) => x.axis === step.wall.axis && x.line === step.wall.line && x.from === step.wall.from && x.to === step.wall.to);
      const what = s ? tx.wallBetween(s.low, s.high) : tx.anApartmentWall;
      return step.op === "split" ? tx.wallSplit(what) : tx.wallMoved(what, Math.abs(step.k), Math.abs(step.k) * GF);
    }
    case "type":
      return tx.becomesType(step.apartment, step.type);
    case "entrance":
      return tx.entranceMoved(step.apartment);
  }
}

/** One step outside: kept and previewed when it changed something; else its reason shown. */
export function floorStep(step: FloorStep, sel?: FloorSession["sel"]): FloorOutcome | null {
  const s = F;
  if (!s?.h || s.status !== "ready") return null;
  const r = pushFloor(s.h, step, floorStepWords(s.h.state, step));
  if (!r.outcome.changed) {
    patchFloor({ last: { notes: [], refused: r.outcome.refused }, drag: null });
    return r.outcome;
  }
  patchFloor({ h: r.history, last: { notes: r.outcome.notes, refused: null }, drag: null, list: null, enterRefused: false, sel: sel === undefined ? s.sel : sel });
  askSteps();
  studioUndo.record("floor", floorScope(s), floorNote(floorStepWords(s.h.state, step)));
  return r.outcome;
}

// H308: the apartment walls' steps in the studio's one undo (studio/undo.ts), by project and subdivision
const floorScope = (s: FloorSession) => `${s.folder}|${s.sid}`;
const floorNote = (w: string | undefined) => textsIn(EDITOR).apartmentWallsNote(w ? asShown(w) : textsIn(EDITOR).aStep);
/** The one undo's entries for the steps now (after a load, a refusal of the server or a discard). */
function seedFloorUndo(s: FloorSession, h: FloorHistory) {
  studioUndo.seed("floor", floorScope(s), floorSteps(h).map((x) => floorNote(x.words)));
}

/** Back one step: from the one undo (Ctrl+Z, `own` false) or the edit card's arrow (`own`: the one undo is told). */
export function floorUndo(own: unknown = true): boolean {
  if (!(F?.h && canUndoFloor(F.h))) return false;
  patchFloor({ h: undoFloor(F.h), last: null, sel: null, drag: null, enterRefused: false });
  askSteps();
  if (own !== false && F) studioUndo.undidOwn("floor", floorScope(F));
  return true;
}

export function floorRedo(own: unknown = true): boolean {
  if (!(F?.h && canRedoFloor(F.h))) return false;
  patchFloor({ h: redoFloor(F.h), last: null, sel: null, drag: null });
  askSteps();
  if (own !== false && F) studioUndo.redidOwn("floor", floorScope(F));
  return true;
}

studioUndo.register("floor", {
  undo: (e) => (F && floorScope(F) === e.scope && floorUndo(false) ? "done" : "gone"),
  redo: (e) => (F && floorScope(F) === e.scope && floorRedo(false) ? "done" : "gone"),
});

export function floorDiscard(): void {
  if (!F?.h) return;
  patchFloor({ h: floorHistory(F.h.start), last: null, sel: null, drag: null, list: null, enterRefused: false });
  studioUndo.drop("floor", floorScope(F));
  askSteps();
}

/** Save as new subdivision (`walls_save` with the rooms that follow as `carry`); the page opens `S<n+1>`. */
export async function floorSave(view: EditorView): Promise<void> {
  const s = F;
  if (!s?.h || s.status !== "ready" || !wallsUnsaved(s.h)) return;
  patchFloor({ status: "saving", error: null });
  try {
    const now = JSON.stringify(s.h.ops);
    const previewed = s.previewFor === now ? (s.preview?.floors as FloorIn[] | undefined) ?? null : null;
    // H300: moved in Floor, the new subdivision starts empty (nothing carried); else the rooms that follow are carried
    const body: Record<string, unknown> = view.fresh
      ? { folder: s.folder, from: s.sid, ops: s.h.ops, fresh: true }
      : { folder: s.folder, from: s.sid, ops: s.h.ops, carry: carryOf(s.h.start, s.h.state, previewed).carry };
    if (previewer?.sendDoc && view.exportDoc) body.doc = view.exportDoc();
    const r = await call<WallsSaveAnswer>("walls_save", body);
    previewer?.stop();
    previewer = null;
    loading = null;
    set(null);
    view.onWallsSaved?.(r, savedWords(r));
  } catch (e) {
    if (F) patchFloor({ status: "ready", error: errText(e) });
  }
}

/** Delete outside: apartments are not removed, merged, split or drawn here. */
export const floorDelete = () => patchFloor({ last: { notes: [], refused: notOffered() } });

/** Entering an apartment was refused while the walls are unsaved: the card says why. */
export const floorRefuseEnter = () => patchFloor({ enterRefused: true });

// ── what is drawn now ──

/** The state drawn: the drag's outcome while a wall is dragged, else the state after the steps. */
export function drawnState(s: FloorSession): FloorState | null {
  if (!s.h) return null;
  const d = s.drag;
  return d?.kind === "wall" && d.outcome?.changed ? d.outcome.state : s.h.state;
}

/** The apartments the outside level draws itself (their outlines or types changed), which the page leaves out. */
export function floorChanged(s: FloorSession | null): string[] {
  if (!s?.h) return [];
  const st = drawnState(s)!;
  const out = new Set(changedApartments(s.h.start, st));
  for (const [a, x] of Object.entries(st.apts)) if (x.type !== s.h.start.apts[a]?.type || JSON.stringify(x.entrance) !== JSON.stringify(s.h.start.apts[a]?.entrance)) out.add(a);
  return [...out].sort();
}

/** The floor session when it belongs to the subdivision a view shows; null while it is another one's (until
 *  `ensureFloor` builds it again). */
export function floorFor(view: { folder?: string | null; subdivision: string | null }): FloorSession | null {
  return F && F.folder === (view.folder ?? null) && F.sid === view.subdivision ? F : null;
}

// the apartments drawn by this level, kept per drawn state (computed again only when a step or a drag changes it)
let hiddenNow: { st: FloorState | null; out: Set<string> } = { st: null, out: new Set() };
export function floorHidden(view: { folder?: string | null; subdivision: string | null }): Set<string> {
  const s = floorFor(view);
  const st = s ? drawnState(s) : null;
  if (!s || !st) return new Set();
  if (hiddenNow.st !== st) hiddenNow = { st, out: new Set(floorChanged(s)) };
  return hiddenNow.out;
}

/** The floor index of the stack (`model.layouts`) and the floor's grid point under a world point, or null. */
export function floorAt(view: EditorView, st: FloorState, w: { x: number; y: number }): { fi: number; floor: number; p: XY } | null {
  const m = view.model;
  for (let fi = 0; fi < m.layouts.length; fi++) {
    const floor = m.layouts[fi].floor;
    const fm = st.floors.find((f) => f.floor === floor);
    if (!fm) continue;
    const p: XY = [w.x / GF, (w.y - m.offset * fi) / GF];
    const r = fm.rooms;
    if (p[0] >= r.x0 && p[0] <= r.x0 + r.w && p[1] >= r.y0 && p[1] <= r.y0 + r.h) return { fi, floor, p };
  }
  return null;
}

/** The colour of a region of the floor's map of rooms: its room's type, else its apartment's type. */
export function regionColour(view: EditorView, st: FloorState, floor: number, region: string): string {
  const apt = aptOfRegion(region);
  const ch = roomOfRegion(region);
  const plan = st.plans[apt];
  if (ch && plan) return roomFill(plan.legend[ch] ?? "");
  const unit = view.model.layouts.find((f) => f.floor === floor)?.units.find((u) => u.id === st.apts[apt]?.unit);
  return unit?.color ?? "#c2c0b6";
}

/** The plan of an apartment on the floor now, as the canvas draws it (world metres of the floor's own frame). */
export function drawingOn(st: FloorState, floor: number, apt: string) {
  const fm = floorMapOf(st, floor);
  const lp = localPlan(st, fm.rooms, apt);
  return { drawing: editDrawing(lp.brief, lp.plan), cells: aptCells(fm.rooms, apt) };
}

/** The level of detail outside, as the page's at the zoom levels of the settings (H087; furniture never: the plans
 *  carried have the program's furniture only). */
let detailPrev: Detail | null = null;
export function detailOut(view: EditorView): Detail {
  const d = detailOf(cellPx(view.u(view.size.w), view.size.w, GF), detailPrev, view.settings?.zoom);
  detailPrev = d;
  return d;
}

/** The words of a region, for the stop reasons ("the WC of F2-04"). */
export const wordsOn = (st: FloorState, floor: number) => regionWords(st, floorMapOf(st, floor).rooms);

/** The apartment of a cell of a floor, or null (a core, a corridor, the outside). */
export function aptAtCell(st: FloorState, floor: number, c: XY): string | null {
  const r = regionAt(floorMapOf(st, floor).rooms, c[0], c[1]);
  const a = aptOfRegion(r);
  return a === "#" || r === "#" ? null : a;
}


// ── the pointer and the keys outside ──

type FPress = { id: number; kind: PointerKind; start: { x: number; y: number }; fi: number; floor: number; w0: XY; p0: XY; target: FloorTarget; dragging: boolean; dead: boolean; latent?: boolean };
let fpress: FPress | null = null;
let restTimer: ReturnType<typeof setTimeout> | null = null;

/** Whether an apartment is locked (its chip's lock, H342), as Q1's refusal reads it. */
const lockedOf = (view: EditorView) => (apt: string) => !!view.aptActsFor?.(apt)?.locked;
const typeOf = (e: LayerPointer) => (e as unknown as { pointerType?: string }).pointerType;
const idOf = (e: LayerPointer) => (e as unknown as { pointerId?: number }).pointerId ?? 1;
const FRAME = { sx: 1, sy: 1 };

function capture(e: LayerPointer) {
  try {
    const pe = e as unknown as { currentTarget?: Element | null; pointerId: number };
    (pe.currentTarget as Element | null)?.setPointerCapture?.(pe.pointerId);
  } catch {
    /* the drag still works while the pointer stays over the canvas */
  }
}

/** Her entrances of a floor's apartments now (the server's preview of the steps, else the steps' own), in grid units. */
export function entrancesOn(s: FloorSession, st: FloorState, floor: number): { apt: string; a: XY; b: XY }[] {
  const pv = s.preview && s.h && s.previewFor === JSON.stringify(s.h.ops) ? s.preview.floors.find((f) => f.floor === floor) : null;
  const out: { apt: string; a: XY; b: XY }[] = [];
  for (const [apt, x] of Object.entries(st.apts)) {
    if (x.floor !== floor) continue;
    const u = pv?.units.find((q) => q.id === x.unit);
    const e: [XY, XY] | null = u?.entrance ? [[u.entrance.a.x, u.entrance.a.y], [u.entrance.b.x, u.entrance.b.y]] : x.entrance;
    if (e) out.push({ apt, a: [e[0][0] / GF, e[0][1] / GF], b: [e[1][0] / GF, e[1][1] / GF] });
  }
  return out;
}

function hitInput(s: FloorSession, st: FloorState, floor: number): FloorHitInput {
  const sel = s.sel && s.sel.floor === floor ? s.sel : null;
  const segs = floorSegments(st, floor);
  const seg = sel ? segs.find((x) => x.id === sel.seg.id) ?? null : null;
  return { segs, entrances: entrancesOn(s, st, floor), grip: seg ? { seg, at: gripOf(seg) } : null, aptAt: (c) => aptAtCell(st, floor, c), G: GF };
}

/** The wall a moved apartment wall became: on its new line, overlapping its old run the most. */
function followFloorWall(st: FloorState, fi: number, floor: number, seg: Segment, k: number, at: XY): FloorSession["sel"] {
  let best: { s: Segment; o: number } | null = null;
  for (const x of floorSegments(st, floor)) {
    if (x.axis !== seg.axis || x.line !== seg.line + k || !x.movable) continue;
    const o = Math.min(x.to, seg.to) - Math.max(x.from, seg.from);
    if (o > 0 && (!best || o > best.o)) best = { s: x, o };
  }
  if (!best) return null;
  const b = best.s;
  const t = Math.max(b.from, Math.min(b.to, seg.axis === "v" ? at[1] : at[0]));
  return { fi, floor, seg: b, at: b.axis === "v" ? [b.line, t] : [t, b.line] };
}

const samePlace = (a: [XY, XY] | null | undefined, b: [XY, XY]) => {
  if (!a) return false;
  const k = (q: XY) => `${Math.round(q[0] * 1000)},${Math.round(q[1] * 1000)}`;
  return [k(a[0]), k(a[1])].sort().join(" ") === [k(b[0]), k(b[1])].sort().join(" ");
};

/** The place for an entrance nearest to a point of the floor's frame (metres) within 2.5 m, from the server's places. */
function placeNear(s: FloorSession, apt: string, p: XY): [XY, XY] | null {
  const now = s.preview && s.h && s.previewFor === JSON.stringify(s.h.ops) ? s.preview : s.base;
  let best: { q: [XY, XY]; d: number } | null = null;
  for (const q of now?.entrances[apt] ?? []) {
    const d = Math.hypot((q[0][0] + q[1][0]) / 2 - p[0], (q[0][1] + q[1][1]) / 2 - p[1]);
    if (d <= 2.5 && (!best || d < best.d - 1e-9)) best = { q: [[q[0][0], q[0][1]], [q[1][0], q[1][1]]], d };
  }
  return best?.q ?? null;
}

export function floorDown(e: LayerPointer, view: EditorView): boolean {
  const s = floorFor(view);
  if (!s?.h || s.status !== "ready" || e.button !== 0) return false;
  const w = view.worldOf(e);
  if (!w) return false;
  const st = s.h.state;
  const at = floorAt(view, st, w);
  if (!at) return false;
  const kind = pointerKind(typeOf(e));
  const target = floorTargetAt(hitInput(s, st, at.floor), at.p, view.u(PICK_PX[kind]));
  // H350: the press is the walls' only while they are the open layer; else a click near a wall selects the apartment
  if (!floorTakes(target, view.wallsOpen !== false)) {
    if (s.sel || s.list) patchFloor({ sel: null, list: null });
    // Q1 (T033): a press on a wall between apartments while the walls are not the open layer is held back: its click
    // selects the apartment (H350), a drag takes the wall (floorMove)
    fpress = closedWallPress(target, { wallsOpen: view.wallsOpen !== false, q1: REQUEST_ON.q1 })
      ? { id: idOf(e), kind, start: { x: e.clientX, y: e.clientY }, fi: at.fi, floor: at.floor, w0: [w.x, w.y - view.model.offset * at.fi], p0: at.p, target, dragging: false, dead: false, latent: true }
      : null;
    return false;
  }
  fpress = { id: idOf(e), kind, start: { x: e.clientX, y: e.clientY }, fi: at.fi, floor: at.floor, w0: [w.x, w.y - view.model.offset * at.fi], p0: at.p, target, dragging: false, dead: false };
  capture(e);
  e.preventDefault();
  if (s.list) patchFloor({ list: null });
  return true;
}

export function floorMove(e: LayerPointer, view: EditorView): boolean {
  const s = floorFor(view);
  if (!s?.h || s.status !== "ready") return false;
  const w = view.worldOf(e);
  if (!w) return false;
  const st = s.h.state;
  const kind = pointerKind(typeOf(e));
  const screen = view.toScreen(w);
  const pr = fpress;
  if (!pr || pr.id !== idOf(e)) {
    if (kind === "touch") return false;
    const at = floorAt(view, st, w);
    const t0: FloorTarget = at ? floorTargetAt(hitInput(s, st, at.floor), at.p, view.u(PICK_PX[kind]), { fixed: true }) : { kind: "none" };
    const t: FloorTarget = view.wallsOpen === false ? { kind: "none" } : t0;   // H350: closed walls show no hover
    const shown = t.kind === "apartment" || t.kind === "none" ? null : t;
    // Q7: a wall that Q1's drag takes shows its resize cursor (beside a locked apartment the disabled one)
    const latent = t0.kind === "wall" && closedWallPress(t0, { wallsOpen: view.wallsOpen !== false, q1: REQUEST_ON.q1 });
    view.setCursor?.(latent && t0.kind === "wall" ? closedWallCursor(t0.seg, closedWallRefusal(t0.seg, lockedOf(view))) : floorCursorOf(t));
    const same = !!shown && !!s.hover && sameFloorTarget(s.hover.target, shown);
    if (restTimer) clearTimeout(restTimer);
    if (shown && at)
      restTimer = setTimeout(() => {
        if (F?.hover && sameFloorTarget(F.hover.target, shown)) patchFloor({ hover: { ...F.hover, rest: true } });
      }, REST_MS);
    if (shown || s.hover) patchFloor({ hover: shown && at ? { fi: at.fi, floor: at.floor, target: shown, rest: same ? s.hover!.rest : false } : null, screen });
    return false;
  }
  if (pr.dead) return true;
  const local: XY = [w.x, w.y - view.model.offset * pr.fi];
  if (pr.latent) {
    // Q1: a held-back press on a wall: the canvas keeps it until it moves as a drag, then the wall takes it (the click
    // that ends it selects nothing); a wall beside a locked apartment stays, and the walls card says why
    if (!isDragMove(pr.start, { x: e.clientX, y: e.clientY }, pr.kind)) return false;
    pr.latent = false;
    capture(e);
    view.claimPress?.("plan");
    const why = pr.target.kind === "wall" ? closedWallRefusal(pr.target.seg, (apt) => !!view.aptActsFor?.(apt)?.locked) : null;
    if (why) {
      pr.dead = true;
      patchFloor({ last: { notes: [], refused: why }, hover: null });
      return true;
    }
  }
  if (!pr.dragging) {
    if (!isDragMove(pr.start, { x: e.clientX, y: e.clientY }, pr.kind)) return true;
    const dk = floorDragOf(pr.target, pr.kind);
    if (!dk) {
      pr.dead = true;
      return true;
    }
    pr.dragging = true;
    if (dk === "wall" && (pr.target.kind === "wall" || pr.target.kind === "grip")) {
      const seg = pr.target.seg;
      patchFloor({ drag: { kind: "wall", id: newDragId(), fi: pr.fi, floor: pr.floor, seg, w0: pr.w0, lim: floorLimits(st, pr.floor, seg), k: 0, stop: null, outcome: null, server: {} }, hover: null, list: null });
    } else if (dk === "entrance" && pr.target.kind === "entrance") patchFloor({ drag: { kind: "entrance", fi: pr.fi, floor: pr.floor, apt: pr.target.apt, place: null }, hover: null, list: null });
  }
  const d = F?.drag;
  if (!d) return true;
  if (d.kind === "wall") {
    const c = clampSteps(d.lim, dragSteps(d.seg, d.w0, local, FRAME, GF));
    if (c.k === d.k && !!c.stop === !!d.stop) {
      patchFloor({ screen });
      return true;
    }
    const outcome = c.k ? applyFloor(st, { op: "move", floor: d.floor, wall: refOf(d.seg), k: c.k }) : null;
    const nd = { ...d, k: c.k, stop: c.stop, outcome };
    patchFloor({ drag: nd, screen });
    if (c.k) probe(nd);
  } else patchFloor({ drag: { ...d, place: placeNear(s, d.apt, local) }, screen });
  return true;
}

/** Another layer took the press (the windows layer, H153): forget it. */
export function floorCancel(): void {
  fpress = null;
}

export function floorUp(e: LayerPointer, _view: EditorView): boolean {
  const pr = fpress;
  fpress = null;
  if (!pr || pr.id !== idOf(e)) return false;
  if (pr.latent) return false;   // Q1: a held-back press that never moved stays the canvas's click (the apartment)
  const s = F;
  if (!s?.h) return true;
  if (pr.dead) return true;
  if (!pr.dragging) {
    // a click: a wall is selected at the point clicked (its grip and chips); the grip and an entrance keep the selection
    if (pr.target.kind === "wall") {
      const seg = pr.target.seg;
      const t = Math.max(seg.from, Math.min(seg.to, seg.axis === "v" ? pr.p0[1] : pr.p0[0]));
      patchFloor({ sel: { fi: pr.fi, floor: pr.floor, seg, at: seg.axis === "v" ? [seg.line, t] : [t, seg.line] }, list: null });
    }
    return true;
  }
  const d = s.drag;
  if (!d) return true;
  if (d.kind === "wall") {
    const rel = releaseSteps(d.k, d.server);
    if (rel.k) {
      const at: XY = s.sel?.seg.id === d.seg.id ? s.sel.at : gripOf(d.seg);
      const next = applyFloor(s.h.state, { op: "move", floor: d.floor, wall: refOf(d.seg), k: rel.k });
      const sel = next.changed ? followFloorWall(next.state, d.fi, d.floor, d.seg, rel.k, at) : null;
      const out = floorStep({ op: "move", floor: d.floor, wall: refOf(d.seg), k: rel.k }, sel);
      if (rel.why && out?.changed) patchFloor({ last: { notes: F?.last?.notes ?? [], refused: textsIn(EDITOR).backToLastAllowed(rel.why) } });
    } else patchFloor({ drag: null, last: rel.why ? { notes: [], refused: rel.why } : d.stop ? { notes: [], refused: d.stop.words } : s.last });
  } else {
    const cur = entrancesOn(s, s.h.state, d.floor).find((x) => x.apt === d.apt);
    const now: [XY, XY] | null = cur ? [[cur.a[0] * GF, cur.a[1] * GF], [cur.b[0] * GF, cur.b[1] * GF]] : null;
    if (d.place && !samePlace(now, d.place)) floorStep({ op: "entrance", apartment: d.apt, at: d.place });
    else patchFloor({ drag: null });
  }
  return true;
}

/** Split the selected apartment wall at the point it was clicked (the chip). */
export function floorSplit(): void {
  const s = F;
  if (!s?.sel) return;
  const { fi, floor, seg, at } = s.sel;
  const along = seg.axis === "v" ? at[1] : at[0];
  const next = applyFloor(s.h!.state, { op: "split", floor, wall: refOf(seg), at: along });
  const part = next.changed ? floorSegments(next.state, floor).find((x) => x.axis === seg.axis && x.line === seg.line && x.from <= along && along <= x.to) ?? null : null;
  floorStep({ op: "split", floor, wall: refOf(seg), at: along }, part ? { fi, floor, seg: part, at } : null);
}

/** The keys outside (EDITOR.md 3.4): undo, redo, save, the arrows on a selected wall, Delete, Esc; Enter is the inside
 *  level's (it enters the selected apartment). True: the key was taken. */
export function floorKey(e: LayerKey, view: EditorView): boolean {
  const s = floorFor(view);
  if (!s?.h) return false;
  const selApt = view.selection.length === 1 && !view.selection[0].room ? view.selection[0].apartment : null;
  const a = keyAction(e, "outside", s.sel ? { kind: "wall", axis: s.sel.seg.axis } : selApt ? { kind: "apartment" } : null);
  if (!a || a.do === "enter") return false;
  switch (a.do) {
    case "escape":
      if (fpress?.dragging || s.drag) {
        fpress = null;
        patchFloor({ drag: null });
      } else if (s.list) patchFloor({ list: null });
      else if (s.sel) patchFloor({ sel: null });
      else return false;
      break;
    case "undo":
      floorUndo(true);
      break;
    case "redo":
      floorRedo(true);
      break;
    case "save":
      void floorSave(view);
      break;
    case "nudge":
      if (s.sel) {
        const { fi, floor, seg, at } = s.sel;
        const k = wallKeySteps(seg, a.v, FRAME, GF);
        if (k) {
          const next = applyFloor(s.h.state, { op: "move", floor, wall: refOf(seg), k });
          floorStep({ op: "move", floor, wall: refOf(seg), k }, next.changed ? followFloorWall(next.state, fi, floor, seg, k, at) : s.sel);
        }
      }
      break;
    case "delete":
      // H342: a selected apartment (no wall): Delete takes its interior out (the canvas's key, after this one)
      if (!s.sel && selApt) return false;
      floorDelete();
      break;
    default:
      return false;
  }
  e.preventDefault();
  return true;
}

function sameFloorTarget(a: FloorTarget, b: FloorTarget): boolean {
  if (a.kind !== b.kind) return false;
  if ((a.kind === "wall" || a.kind === "fixed" || a.kind === "grip") && (b.kind === "wall" || b.kind === "fixed" || b.kind === "grip")) return a.seg.id === b.seg.id;
  if (a.kind === "entrance" && b.kind === "entrance") return a.apt === b.apt;
  return true;
}

// ── drawing outside (world units of the stack; floor copy `fi` lies `offset * fi` lower) ──

const cellsPath = (cells: readonly XY[], dy: number) =>
  cells.map(([i, j]) => `M ${i * GF} ${j * GF + dy} L ${(i + 1) * GF} ${j * GF + dy} L ${(i + 1) * GF} ${(j + 1) * GF + dy} L ${i * GF} ${(j + 1) * GF + dy} Z`).join(" ");
const pieceLine = (p: WallPiece, dy: number) =>
  p.axis === "v" ? `M ${p.line * GF} ${p.at * GF + dy} L ${p.line * GF} ${(p.at + 1) * GF + dy}` : `M ${p.at * GF} ${p.line * GF + dy} L ${(p.at + 1) * GF} ${p.line * GF + dy}`;
const segLine = (s: Pick<Segment, "axis" | "line" | "from" | "to">, dy: number) =>
  s.axis === "v" ? `M ${s.line * GF} ${s.from * GF + dy} L ${s.line * GF} ${s.to * GF + dy}` : `M ${s.from * GF} ${s.line * GF + dy} L ${s.to * GF} ${s.line * GF + dy}`;

/** Q7: the handle of a wall between apartments, the shared side handle (ui/SideHandle.tsx: ui's white capsule across the
 *  wall's middle, without the line along the wall). It lets the pointer through (a press on it is
 *  the press on its wall, Q1's drag). Beside a locked apartment it is muted with the studio's lock beside it, and takes
 *  the pointer only for its title: Q1's refusal (a press still reaches the canvas: the wall stays, the card says why). */
export function WallHandleSvg({ h, dy, u }: { h: WallHandle; dy: number; u: (px: number) => number }) {
  const x = h.at[0] * GF;
  const y = h.at[1] * GF + dy;
  const r = u(5);   // ui's capsule: 10 px across the wall
  const [a, b] = endsOf(h.seg);
  const square = (
    <g className={`ex-wallhandle${h.refusal ? " locked" : ""}`} data-wall={h.seg.id}>
      <SideHandle a={[a[0] * GF, a[1] * GF + dy]} b={[b[0] * GF, b[1] * GF + dy]} k={u(1)} line={false} />
    </g>
  );
  if (!h.refusal) return square;
  // the lock beside the handle on a small round ground, across the wall (right of an upright wall, below a level one)
  const s = u(12);
  const R = u(8.5);
  const [cx, cy] = h.seg.axis === "v" ? [x + r + u(3) + R, y] : [x, y + r + u(3) + R];
  const title = handleTitle(h.refusal);
  return (
    <g className="ex-wallhandle-locked" aria-label={title}>
      <title>{title}</title>
      {square}
      <circle cx={cx} cy={cy} r={R} className="ex-wallhandle-lockbg" strokeWidth={u(1)} />
      <svg x={cx - s / 2} y={cy - s / 2} width={s} height={s} viewBox="0 0 24 24" className="ex-wallhandle-lock" overflow="visible">
        <Icon name="lock" />
      </svg>
    </g>
  );
}

export function FloorSvg({ view }: { view: EditorView }) {
  const s = useFloor();
  if (!s?.h || floorFor(view) !== s) return null;
  const st = drawnState(s)!;
  const u = view.u;
  const detail = Math.max(1, detailOut(view)) as Detail;
  const changed = floorChanged(s);
  const d = s.drag;
  const hov = !d ? s.hover : null;
  return (
    <g className="ex-floor">
      {view.model.layouts.map((fl, fi) => {
        const dy = view.model.offset * fi;
        const fm = st.floors.find((f) => f.floor === fl.floor);
        if (!fm) return null;
        const apts = changed.filter((a) => st.apts[a]?.floor === fl.floor);
        if (!apts.length && !(d && d.fi === fi) && !(hov && hov.fi === fi) && !(s.sel && s.sel.fi === fi)) return null;
        const drawn = new Map(apts.map((a) => [a, st.plans[a] && !st.plans[a].off ? drawingOn(st, fl.floor, a) : { drawing: null, cells: aptCells(fm.rooms, a) }]));
        const outline = piecesOf(aptMapOf(fm.rooms)).filter((p) => apts.includes(p.low) || apts.includes(p.high));
        const ents = entrancesOn(s, st, fl.floor).filter((x) => apts.includes(x.apt));
        return (
          <g key={fl.floor}>
            {apts.map((a) => {
              const x = drawn.get(a)!;
              return (
                <g key={`b${a}`}>
                  <path d={cellsPath(x.cells, dy)} className="dz-ground" />
                  {x.drawing ? (
                    <PlanBody d={x.drawing} dy={dy} u={u} detail={detail} />
                  ) : (
                    <path d={cellsPath(x.cells, dy)} className={`ex-apt-fill${st.plans[a]?.off ? " faded" : ""}`} style={{ fill: regionColour(view, st, fl.floor, `${a}\u0001`) }} />
                  )}
                </g>
              );
            })}
            {d?.kind === "wall" && d.fi === fi && d.k !== 0 && s.h && (() => {
              const band = bandRegions(floorMapOf(s.h.state, d.floor).rooms, d.seg, d.k);
              const byColour = new Map<string, XY[]>();
              for (const [x, y, r] of band) {
                const c = regionColour(view, s.h.state, d.floor, r);
                if (!byColour.has(c)) byColour.set(c, []);
                byColour.get(c)!.push([x, y]);
              }
              return [...byColour].map(([c, cells]) => <path key={`band${c}`} d={cellsPath(cells, dy)} className="ex-band" style={{ fill: c }} strokeWidth={u(1.2)} />);
            })()}
            {outline.length > 0 && <path d={outline.map((p) => pieceLine(p, dy)).join(" ")} className="dz-apt" strokeWidth={u(2.4)} />}
            {apts.map((a) => {
              const x = drawn.get(a)!;
              return x.drawing ? <PlanDoors key={`d${a}`} d={x.drawing} dy={dy} u={u} detail={detail} /> : null;
            })}
            {ents.map((e) => (
              <line key={`e${e.apt}`} className="ex-entr" x1={e.a[0] * GF} y1={e.a[1] * GF + dy} x2={e.b[0] * GF} y2={e.b[1] * GF + dy} strokeWidth={u(5)} />
            ))}
            {apts.map((a) => {
              const x = drawn.get(a)!;
              if (x.drawing) return <PlanLabels key={`l${a}`} d={x.drawing} dy={dy} u={u} />;
              if (!x.cells.length) return null;
              // at the apartment's cell nearest to its centre (inside it, also for an L-shaped one)
              const mx = x.cells.reduce((t, q) => t + q[0] + 0.5, 0) / x.cells.length;
              const my = x.cells.reduce((t, q) => t + q[1] + 0.5, 0) / x.cells.length;
              const c = x.cells.reduce((b, q) => (Math.hypot(q[0] + 0.5 - mx, q[1] + 0.5 - my) < Math.hypot(b[0] + 0.5 - mx, b[1] + 0.5 - my) ? q : b));
              const cx = (c[0] + 0.5) * GF;
              const cy = (c[1] + 0.5) * GF + dy;
              const area = rowsOf(s).find((r) => r.id === a)?.area;
              return (
                <g key={`l${a}`} className="dz-labels">
                  <text x={cx} y={cy - u(7)} fontSize={u(LABEL.id)} className="dz-aptid">{a}</text>
                  <text x={cx} y={cy + u(8)} fontSize={u(LABEL.area)} className="dz-label dz-area">{textsIn(EDITOR).apartmentLabel(st.apts[a]?.type ?? "", typeof area === "number" ? area : null)}</text>
                </g>
              );
            })}
          </g>
        );
      })}
      {/* Q7: the handles of the walls Q1's drag moves, on the floor shown (none while the walls are the open layer) */}
      {view.wallsOpen === false && REQUEST_ON.q1 && (
        <g className="ex-wallhandles">
          {view.model.layouts.map((fl, fi) => {
            const only = view.model.only;
            if (only !== null && only !== undefined && fi !== only) return null;
            if (!st.floors.some((f) => f.floor === fl.floor)) return null;
            const dy = view.model.offset * fi;
            // not permanently: the wall under the pointer, the wall selected, the walls round a selected apartment
            const shown = { hover: hov && hov.fi === fi && (hov.target.kind === "wall" || hov.target.kind === "grip") ? hov.target.seg.id : null, sel: s.sel && s.sel.fi === fi ? s.sel.seg.id : null, apartments: new Set(view.selection.map((x) => x.apartment)) };
            return handlesShown(wallHandles(floorSegments(st, fl.floor), lockedOf(view), { wallsOpen: view.wallsOpen !== false, q1: REQUEST_ON.q1 }), shown).map((h) => <WallHandleSvg key={`${fl.floor}:${h.seg.id}`} h={h} dy={dy} u={u} />);
          })}
        </g>
      )}
      {/* a wall being dragged (its band is drawn with the floor, under the labels): the stop in red at its row, the
          server's refusal along the wall's new place */}
      {d?.kind === "wall" && (d.stop || typeof d.server[d.k] === "string") && (() => {
        const dy = view.model.offset * d.fi;
        const L = d.seg.line + d.k;
        const r = d.stop?.row ?? null;
        const path = !d.stop || r === null ? segLine({ ...d.seg, line: L }, dy) : d.seg.axis === "v" ? segLine({ axis: "v", line: L, from: r, to: r + 1 }, dy) : segLine({ axis: "h", line: L, from: r, to: r + 1 }, dy);
        return <path d={path} className="ex-stop" strokeWidth={u(4)} />;
      })()}
      {d?.kind === "entrance" && d.place && (
        <line className="ex-entr new" x1={d.place[0][0]} y1={d.place[0][1] + view.model.offset * d.fi} x2={d.place[1][0]} y2={d.place[1][1] + view.model.offset * d.fi} strokeWidth={u(6)} />
      )}
      {/* the selected apartment wall with its grip; the wall or the entrance under the pointer */}
      {s.sel && !d && (() => {
        const seg = floorSegments(st, s.sel.floor).find((x) => x.id === s.sel!.seg.id);
        const dy = view.model.offset * s.sel.fi;
        return seg ? <Grip seg={seg} W={(p) => [p[0] * GF, p[1] * GF + dy]} u={u} /> : null;
      })()}
      {hov && (hov.target.kind === "wall" || hov.target.kind === "grip") && <path d={segLine(hov.target.seg, view.model.offset * hov.fi)} className="ex-hover" strokeWidth={u(4)} />}
      {hov && hov.target.kind === "entrance" && (() => {
        const t = hov.target;
        const e = entrancesOn(s, st, hov.floor).find((x) => x.apt === t.apt);
        const dy = view.model.offset * hov.fi;
        return e ? <line className="ex-hover" x1={e.a[0] * GF} y1={e.a[1] * GF + dy} x2={e.b[0] * GF} y2={e.b[1] * GF + dy} strokeWidth={u(6)} /> : null;
      })()}
    </g>
  );
}

/** The apartments' rows of the server's preview of the steps now (empty until it answered). */
const rowsOf = (s: FloorSession) => (s.h && s.preview && s.previewFor === JSON.stringify(s.h.ops) ? s.preview.apartments : []);

/** The depth of the squeezed region next to an apartment wall, in its narrowest row (cells), on the map of rooms. */
function squeezedDepth(st: FloorState, floor: number, seg: Segment, dir: 1 | -1): { region: string; depth: number } {
  const rooms = floorMapOf(st, floor).rooms;
  let best = { region: "", depth: Infinity };
  for (let r = seg.from; r < seg.to; r++) {
    const at = (c: number) => (seg.axis === "v" ? regionAt(rooms, c, r) : regionAt(rooms, r, c));
    const sq = at(dir > 0 ? seg.line : seg.line - 1);
    let k = 0;
    while (k < 400 && at(dir > 0 ? seg.line + k : seg.line - 1 - k) === sq) k++;
    if (k < best.depth) best = { region: sq, depth: k };
  }
  return Number.isFinite(best.depth) ? best : { region: "", depth: 0 };
}

export function FloorHtml({ view }: { view: EditorView }) {
  const s = useFloor();
  const tx = useTexts(EDITOR);
  if (!s || floorFor(view) !== s) return null;
  if (!s.h) {
    return s.status === "error" ? (
      <FootCard className="ex-card ex-walls sn-hit-ignore" role="status">
        <div className="ex-card-line">
          <b>{tx.wallsOf(s.sid)}</b>
          <span className="ex-err">{s.error}</span>
        </div>
      </FootCard>
    ) : null;
  }
  const h = s.h;
  const st = drawnState(s)!;
  const size = view.size;
  const d = s.drag;
  const now = s.preview && s.previewFor === JSON.stringify(h.ops) ? s.preview : null;
  const types = (now ?? s.base)?.types ?? [];
  const rowsNow = now?.apartments ?? [];
  const toScreen = (fi: number, p: XY) => view.toScreen({ x: p[0] * GF, y: p[1] * GF + view.model.offset * fi });
  // the chips of a selected apartment wall: its length and the split chip
  let chips: ReactNode = null;
  if (s.sel && !d) {
    const seg = floorSegments(st, s.sel.floor).find((x) => x.id === s.sel!.seg.id);
    if (seg) {
      const at = toScreen(s.sel.fi, s.sel.at);
      const m = toScreen(s.sel.fi, gripOf(seg));
      const lenAt = seg.axis === "v" ? { left: m.x - 70, top: m.y - 9 } : { left: m.x - 30, top: m.y + 14 };
      chips = (
        <>
          <span className="ex-len num sn-hit-ignore" style={{ left: Math.max(4, lenAt.left), top: lenAt.top }}>{dimText((seg.to - seg.from) * GF)}</span>
          <ChipRow place={chipPlace(at, 1, seg.axis === "v" ? "right" : "above", 16, size)} label={tx.selectedApartmentWall}>
            <Chip icon="split" title={tx.splitWall} onClick={() => floorSplit()} />
          </ChipRow>
        </>
      );
    }
  }
  // the chip of a selected apartment: `F2-03 · 3r ▾ · 71.9 m²`, its list the mix's types with their ranges
  const selApt = !d && view.selection.length === 1 && !view.selection[0].room ? view.selection[0].apartment : null;
  if (selApt && st.apts[selApt] && !chips) {
    const a = st.apts[selApt];
    const fi = view.model.layouts.findIndex((f) => f.floor === a.floor);
    const cells = aptCells(floorMapOf(st, a.floor).rooms, selApt);
    if (fi >= 0 && cells.length) {
      // above the apartment's outline (AP51, H135; studio/boxPlace.ts), or at the top of the canvas, not over its middle
      const box = screenBox(toScreen(fi, [Math.min(...cells.map((q) => q[0])), Math.min(...cells.map((q) => q[1]))]), toScreen(fi, [Math.max(...cells.map((q) => q[0])) + 1, Math.max(...cells.map((q) => q[1])) + 1]));
      const unit = view.model.layouts[fi].units.find((x) => x.id === a.unit);
      const area = rowsNow.find((r) => r.id === selApt)?.area ?? unit?.area ?? null;
      // the star of the plan's label beside the type, its sentence under the chip while the type is the plan's own
      const star = unit && a.type === unit.typeName ? starWords(unit) : null;
      const [id, name, m2] = aptChip({ id: selApt, type: a.type, area });
      const type = star ? `${name}*` : name;
      const open = s.list === selApt;
      // the design sheet icon beside it (H084): the sheet of the accepted design's task, when there is one
      const sheet = view.openSheet ? view.sheetFor?.(selApt) ?? null : null;
      // and the designs button beside it (AP64): the apartment's list of designs on demand
      const designs = view.designsFor?.(selApt) ?? null;
      // H342: the lock and the bin (L and Delete as buttons)
      const acts = view.aptActsFor?.(selApt) ?? null;
      // D3 round 3 (GL-P, GL-A): where its layout comes from, the variants to step through, the criteria not met
      const origin = view.originFor?.(selApt) ?? null;
      const width = Math.max(150, (id.length + type.length + m2.length) * 7.2 + 60) + (sheet ? 36 : 0) + designsButtonWidth(designs) + (acts ? (acts.onTakeOut ? 64 : 32) : 0) + originWidth(origin);
      const place = boxAbove(box, size, width);
      chips = (
        <div className={`ex-chips ex-roomchip sn-hit-ignore${place.top > size.h - 360 ? " up" : ""}`} style={{ left: place.left, top: place.top }}>
          <button type="button" className={`ex-label-chip${open ? " on" : ""}`} title={tx.changeTypeOf(selApt)} aria-expanded={open} onPointerDown={(e) => e.stopPropagation()} onClick={() => patchFloor({ list: open ? null : selApt })}>
            <span className="n">{id}</span>
            <span className="n">· {type}</span>
            <ChipSvg name="chevron" />
            <span className="a">· {m2}</span>
          </button>
          {star && !open && <span className="ex-tip why sn-starnote" role="note">{star}</span>}
          {origin && <UnmetBadge origin={origin} />}
          {origin && <OriginPill origin={origin} />}
          {view.noteFor?.(selApt) && <span className="ex-amber" title={view.noteFor(selApt) ?? undefined}>{tx.supportMidFacade}</span>}
          {sheet && <SheetIcon link={sheet} onOpen={view.openSheet!} />}
          {designs && designs.count > 0 && <DesignsButton {...designs} />}
          {acts && (
            <button type="button" className={`ex-chip-act sn-lockbtn${acts.locked ? " on" : ""}`} title={acts.title} aria-label={acts.title} aria-pressed={acts.locked} onPointerDown={(e) => e.stopPropagation()} onClick={acts.onLock}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden="true">
                <path d={acts.locked ? "M6 11h12v9H6Z M8.5 11V8a3.5 3.5 0 0 1 7 0v3" : "M6 11h12v9H6Z M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2"} />
              </svg>
            </button>
          )}
          {acts?.onTakeOut && (
            <button type="button" className="ex-chip-act sn-binbtn" title={tx.takeOutTitle} aria-label={tx.takeOut} onPointerDown={(e) => e.stopPropagation()} onClick={acts.onTakeOut}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} aria-hidden="true">
                <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10.5 10.5v6M13.5 10.5v6" />
              </svg>
            </button>
          )}
          {open && (
            <div className="ex-list" role="menu" aria-label={tx.typeOf(selApt)} onPointerDown={(e) => e.stopPropagation()}>
              <div className="ex-list-head">{tx.typeListHead(selApt)}</div>
              {typeChoices(types, a.type).map((t) => (
                <button key={t.name} type="button" role="menuitem" className={`ex-list-item${t.on ? " on" : ""}`} disabled={t.on} onClick={() => floorStep({ op: "type", apartment: selApt, type: t.name })}>
                  {aptType(t.name)}
                  <span className="ex-zone">{t.range}</span>
                </button>
              ))}
              {!types.length && <div className="ex-list-head">{tx.typesBeingRead}</div>}
            </div>
          )}
        </div>
      );
    }
  }
  // the label at the pointer: the distance and the width left while dragging, the stop, the server's refusal; at rest
  // a wall's length or why it is fixed
  let tip: { text: string; tone: string } | null = null;
  if (d?.kind === "wall") {
    const said = d.server[d.k];
    const words = wordsOn(h.state, d.floor);
    if (d.stop && d.k === 0) tip = { text: tx.stops(asShown(d.stop.words)), tone: "stop" };
    else if (typeof said === "string") tip = { text: `+${metres(Math.abs(d.k) * GF)} · ${tx.notAllowed(said)}`, tone: "stop" };
    else if (d.k) {
      const q = squeezedDepth(h.state, d.floor, d.seg, d.k > 0 ? 1 : -1);
      const left = tx.wide(asShown(words(q.region)), metres((q.depth - Math.abs(d.k)) * GF));
      tip = d.stop ? { text: `+${metres(Math.abs(d.k) * GF)} · ${tx.stops(asShown(d.stop.words))}`, tone: "stop" } : { text: `+${metres(Math.abs(d.k) * GF)} · ${left}${said === undefined ? ` · ${tx.asking}` : ""}`, tone: "" };
    }
  } else if (d?.kind === "entrance") tip = d.place ? { text: tx.entranceOf(d.apt), tone: "" } : { text: tx.noPlaceForEntrance, tone: "why" };
  else if (s.hover?.rest) {
    const w = floorRestWords(s.hover.target, GF);
    if (w) tip = { text: w, tone: s.hover.target.kind === "fixed" ? "why" : "" };
  }
  const steps = floorSteps(h);
  const showCard = h.steps.length > 0 || s.enterRefused || !!s.last?.refused || !!s.error;
  const previewed = now ? (now.floors as FloorIn[]) : null;
  const carry = wallsUnsaved(h) ? carryOf(h.start, h.state, previewed) : null;
  const rows = wallsRows(rowsNow, carry);
  const head = wallsHead(s.sid, steps.length);
  return (
    <>
      {chips}
      {tip && s.screen && (() => {
        const w = tip.text.length * 7 + 24;
        const left = s.screen.x + 16 + w > size.w - 8 ? Math.max(8, s.screen.x - 16 - w) : s.screen.x + 16;
        return <span className={`ex-tip sn-hit-ignore ${tip.tone}`} style={{ left, top: Math.max(6, s.screen.y - 30) }}>{tip.text}</span>;
      })()}
      {showCard && (
        <FootCard className="ex-card ex-walls sn-hit-ignore" role="region" aria-label={tx.movingApartmentWalls} onPointerDown={(e) => e.stopPropagation()}>
          <div className="ex-card-line">
            <b className="ex-card-title">{head[0]}</b>
            <span className="ex-steps num">
              <button type="button" className="ex-arrow" disabled={!canUndoFloor(h)} onClick={() => floorUndo(true)} title={tx.undoKey} aria-label={tx.undo}>
                <ChipSvg name="undo" />
              </button>
              {head[1]}
              <button type="button" className="ex-arrow" disabled={!canRedoFloor(h)} onClick={() => floorRedo(true)} title={tx.redoKey} aria-label={tx.redo}>
                <ChipSvg name="redo" />
              </button>
            </span>
            {!rows.length && <span className="ex-quiet">{wallsUnsaved(h) ? (now ? tx.nothingChangedYet : tx.askingServer) : tx.nothingChanged}</span>}
            <span className="ex-card-act">
              <button type="button" className="sn-linkbtn" disabled={!h.steps.length} onClick={floorDiscard} title={tx.discardSteps}>{tx.discard}</button>
              <button type="button" className="st-btn st-btn--sm st-btn--primary" disabled={!wallsUnsaved(h) || s.status === "saving"} onClick={() => void floorSave(view)}
                title={tx.saveSubdivisionTitle(s.sid)}>
                {s.status === "saving" ? tx.saving : tx.saveSubdivision}
              </button>
            </span>
          </div>
          <div className="ex-card-notes">
            {rows.map((r) => (
              <span key={r.id} className={r.outside ? "ex-out" : ""}>
                <b className="num">{r.text}</b>
                {r.outside ? `; ${outsideRange()}` : ""}
                {r.follow ? ` · ${r.follow}` : ""}
              </span>
            ))}
            {rows.length > 0 && <span className="ex-quiet">{rangeNote()}</span>}
            {(s.last?.notes ?? []).map((n, i) => (
              <span key={`n${i}`}>{asShown(n)}.</span>
            ))}
            {s.last?.refused && <span className="ex-err">{tx.notDone(asShown(s.last.refused))}</span>}
            {s.enterRefused && <span className="ex-err">{tx.toEnter(enterRefused())}</span>}
            {s.error && <span className="ex-err">{s.error}</span>}
          </div>
        </FootCard>
      )}
    </>
  );
}
