/** @jsxRuntime automatic */
// The windows on the facade on the canvas (WINDOWS.md section 1, step W1; AP9, AP61; H153; studio/windows.ts):
// a layer in the Select tool, before the plan editor, so it sees a press on a facade wall first. No tool, no mode
// (AP9): at the rooms' and the furniture level, in the normal view and inside an apartment alike,
// - a press on a facade wall that moves along it places a window: it grows from the press point in modules (at least
//   the setting `windows.width_m`, 1.25 m), stops at a corner, a core and a neighbouring window, shows its width live
//   and is saved on release (route `windows_edit`); a press that does not move, or moves across the wall, is left to the
//   editor and the canvas: a plain click still selects the wall (AP53) or the apartment (AP13), nothing appears;
// - a click on a window selects it: its two end handles, its width as a dimension in the one style (AP54) and a chip to
//   remove it; dragging its body moves it along its wall (never onto another), dragging an end widens or narrows it (an
//   end dragged onto the other removes it); Delete removes it, the arrows along its wall move it a module, Esc lets go;
// - Ctrl+Z and Ctrl+Y (or Ctrl+Shift+Z) undo and redo on the canvas's one timeline: a window step is undone by its
//   inverse step, saved at once, when it is newer than the plan's last step (inside an apartment the editor's steps,
//   outside the walls between apartments), else the editor undoes its own.
// Every step is checked on the page with the server's rules first (studio/windows.ts `applyOps`, the golden file), so it
// shows at once; a refusal of the server reloads the windows and says why. The windows are drawn with the walls as an
// architect's plan cut through the window (AP62, H161; studio/walls.ts `openingsOf`, `windowParts`, ui/editor/PlanSvg.tsx
// `OpeningsSvg`), in the editor's apartment too; this layer draws, zoomed out, a break in the outline with one thin line
// (the window), the selected window's handles and width, and the window being dragged. The windows belong to the
// building version (AP33): read for the open subdivision's version, each floor its own (AP61).
// The flags (WINDOWS.md 2, step W2; H155; studio/windowFlags.ts, the server's on one golden file): per floor from its
// windows (the one being dragged at its live place) and the plans shown (the plan editor's as it is now, a wall being
// dragged included, handed by `WindowsLivePlan`), a clash as a short red bar across the window where the wall meets the
// facade, live while a window or a wall is dragged, and the selected window's chip naming its flags in words. None
// blocks a step: they are drawn and said, never refused (AP34).
// The automatic windows (AP66 to AP68, H164; the server's `window_auto.py`, one implementation): drawn as any window;
// the selected one's chip says "automatic", one the architect took over (moved, resized) offers "Automatic again", and a line
// under the chip switches the floor's placement (on: "Place again", "Turn off"; off: "Turn on"). The architect's steps on an
// automatic window are their steps as any (the server makes it their, or remembers a deleted one); a run of the placement
// (the line's clicks, the chat's desk verb `windows auto`) is one step of the timeline with the inverse the server
// gives. When the designs shown change (accept, replace, a saved edit, another subdivision) the layer asks the server to
// follow them (`follow`: no step of the timeline; a later undo that no longer applies is dropped and said). Windows on a
// loggia's wall (AP67, AP68: `apartment`) are drawn, picked and edited like the facade's on the walls of the loggias of
// the plans shown (`loggiaSides`), shown only while that apartment's plan has the loggia.
import { useLayoutEffect, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { ApiError, api } from "../api";
import type { WindowsAuto, WindowsRun } from "../api";
import type { XY } from "../design/model";
import { dimText } from "../studio/dims";
import type { DimLine } from "../studio/dims";
import { PICK_PX, alongWall, isDragMove, pointerKind } from "../studio/editor/gestures";
import type { PointerKind } from "../studio/editor/gestures";
import type { CanvasLayer, LayerKey, LayerPointer, LayerTool, LayerView } from "../studio/layers";
import { DEFAULT_SETTINGS } from "../studio/settings";
import { frameOf } from "../studio/frame";
import { clashesOf, flagsOfWindow, windowFlags } from "../studio/windowFlags";
import { onCardActed, onWindowsRun } from "../studio/cardActs";
import { cardOfWindow } from "../studio/windowCards";
import type { FlagApt, FlagPlan, FlagWin, WindowFlag } from "../studio/windowFlags";
import { PANEL_M } from "../studio/walls";
import type { FloorWindow, Opening } from "../studio/walls";
import {
  WIN_G, WindowError, applyOps, axisOf, endSpan, facadeAt, inverseOps, isAuto, loggiaSides, loggiaStretches, moveSpan, outwardOf, placeSpan, segOf, stretchOfWin, stretchesOf,
  sameLoggias, widthOf, windowShown,
} from "../studio/windows";
import { sideKey as sideKeyOf } from "../studio/windows";
import type { BuildingLike, LoggiaFloors, LoggiaMap, Side, Stretch, Win, WinOp } from "../studio/windows";
import { DimsSvg } from "./CanvasMarks";
import { Chip, ChipRow, chipPlace } from "./editor/Chips";
import { OpeningsSvg } from "./editor/PlanSvg";
import { dimOffOf } from "./FrameSvg";
import { planStepsNow } from "./editor/EditorLayer";
import { studioUndo } from "../studio/undo";

const TOOL: LayerTool = "windows";

// ── the state: the windows of the open version, the selection, a press, a drag, the timeline ──

type Loaded = { key: string; folder: string; subdivision: string; building: string; fixed: boolean; windows: Win[]; next: number; auto?: WindowsAuto | null };
type Span = { from: number; to: number };
type Drag =
  | { kind: "place"; fi: number; floor: number; stretch: Stretch; a0: number; span: Span | null }
  | { kind: "move"; fi: number; win: Win; stretch: Stretch; a0: number; span: Span }
  | { kind: "end"; fi: number; win: Win; end: "from" | "to"; stretch: Stretch; span: Span };
type Press = { id: number; kind: PointerKind; start: { x: number; y: number }; fi: number; floor: number; stretch: Stretch; a0: number; on: Win | null; end: "from" | "to" | null; taken: boolean };
type Step = { ops: WinOp[]; inv: WinOp[]; plan: { ctx: string; n: number } };

let L: Loaded | null = null;
let loading: string | null = null;
let sel: string | null = null;
let press: Press | null = null;
let drag: Drag | null = null;
let undos: Step[] = [];
let redos: Step[] = [];
let note: { text: string; err: boolean; at: number } | null = null;
let queue: Promise<unknown> = Promise.resolve();
let snap = 0;
const listeners = new Set<() => void>();

function emit(): void {
  snap++;
  for (const f of listeners) f();
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
};

/** The layer's store as the tests listen to it (every change of the windows, the selection or the loggias' walls). */
export const subscribeWindows = subscribe;
/** Every step sent so far saved (or refused): the tests wait on it. */
export const windowsSaved = (): Promise<unknown> => queue;
/** The state as the tests read it. */
export const windowsNow = () => ({ loaded: L, sel, drag, undos: undos.length, redos: redos.length, note, loggias: curLoggias });
/** Back to nothing loaded (the tests). */
export function resetWindows(): void {
  L = null;
  loading = null;
  sel = null;
  press = null;
  drag = null;
  undos = [];
  redos = [];
  studioUndo.drop("windows");
  note = null;
  takenCards.clear();
  takenRuns.clear();
  followed = null;
  curLoggias = null;
  loggiaCache = null;
  emit();
}
/** Take the windows of a version as loaded (the tests, and the route's answer). */
export function setWindows(x: Loaded): void {
  L = x;
  emit();
}

function say(text: string, err = true): void {
  note = { text, err, at: Date.now() };
  emit();
  const at = note.at;
  setTimeout(() => {
    if (note?.at === at) {
      note = null;
      emit();
    }
  }, 4500);
}

type Answer = { building: string; fixed: boolean; floors: number; windows: Win[]; next: number; auto?: WindowsAuto };

/** The windows of the open subdivision's version, read once per project and subdivision. */
function ensure(view: LayerView): void {
  const folder = view.folder ?? null;
  const sid = view.subdivision;
  if (!folder || !sid) return;
  const key = `${folder}|${sid}`;
  if ((L && L.key === key) || loading === key) return;
  loading = key;
  void api
    .windows(folder, sid)
    .then((r: Answer) => {
      if (loading !== key) return;
      if (L?.key !== key) {
        undos = [];
        redos = [];
        studioUndo.drop("windows");
        sel = null;
        drag = null;
      }
      L = { key, folder, subdivision: sid, building: r.building, fixed: r.fixed, windows: r.windows ?? [], next: r.next ?? 1, auto: r.auto ?? null };
      loading = null;
      emit();
    })
    .catch(() => {
      if (loading === key) loading = null;
    });
}

function reload(): void {
  if (!L) return;
  const { folder, subdivision, key } = L;
  void api.windows(folder, subdivision).then((r: Answer) => {
    if (L?.key !== key) return;
    L = { ...L, building: r.building, fixed: r.fixed, windows: r.windows ?? [], next: r.next ?? 1, auto: r.auto ?? L.auto ?? null };
    emit();
  });
}

/** The page applies a step at once with the server's rules (its words when refused), then saves it in order. */
function commit(view: LayerView, ops: WinOp[], record: "do" | "undo" | "redo" = "do"): boolean {
  const b = view.building;
  if (!L || !b) return false;
  if (!L.fixed) {
    say(`building ${L.building} is not fixed yet: windows are drawn once a subdivision is chosen on it`);
    return false;
  }
  // a new window gets its id here, so the undo knows it and the server keeps it
  let next = L.next;
  const sent: WinOp[] = ops.map((o) => (o.op === "add" && !o.id ? { ...o, id: `W${next++}` } : o));
  const before = L.windows;
  let r;
  try {
    r = applyOps(b, { windows: before, next: L.next }, sent, "", "martin", curLoggias);
  } catch (e) {
    say(e instanceof WindowError ? e.message : String(e));
    return false;
  }
  const step: Step = { ops: sent, inv: inverseOps(before, sent, r.done), plan: planStepsNow() };
  lastView = view;
  if (record === "do") {
    undos.push(step);
    redos = [];
    studioUndo.record("windows", L.key, winWords(sent));   // H308: a step of the studio's one undo
  }
  L = { ...L, windows: r.windows, next: r.next };
  emit();
  const { folder, subdivision, key } = L;
  queue = queue
    .then(() => api.windowsEdit(folder, subdivision, sent))
    .then((ans: Answer) => {
      if (L?.key !== key) return;
      L = { ...L, windows: ans.windows, next: ans.next, fixed: ans.fixed, auto: ans.auto ?? L.auto ?? null };
      emit();
    })
    .catch((e) => {
      say(`Not saved: ${e instanceof ApiError ? e.message : String(e)}`);
      reload();
    });
  return true;
}

/** Whether the steps would apply to the windows as they are now (a step the windows following a changed design no
 *  longer fit is dropped, H164). */
function applies(view: LayerView, ops: WinOp[]): boolean {
  if (!L || !view.building) return false;
  try {
    applyOps(view.building, { windows: L.windows, next: L.next }, ops, "", "martin", curLoggias);
    return true;
  } catch {
    return false;
  }
}

/** The view the windows were last changed in: the one undo acts through it (H308). */
let lastView: LayerView | null = null;

/** A windows step in a few words, for the one undo's note. */
export function winWords(ops: readonly WinOp[]): string {
  const o = ops[0];
  if (!o) return "a windows step";
  const n = ops.length > 1 ? ` (and ${ops.length - 1} more)` : "";
  switch (o.op) {
    case "add": return `added window ${o.id ?? ""}${n}`.replace(/ +/g, " ");
    case "move": return `moved window ${o.id}${n}`;
    case "set": return `changed window ${o.id}${n}`;
    case "remove": return `removed window ${o.id}${n}`;
    case "switch": return `windows of floor ${o.floor} ${o.on ? "on" : "off"}${n}`;
    case "deleted": return `${o.on ? "deleted" : "brought back"} a wall's windows${n}`;
  }
}

// the windows' steps in the one undo: Ctrl+Z and Ctrl+Y reach them through it, in the order of every step of the studio
studioUndo.register("windows", {
  undo: (e) => {
    if (!L || L.key !== e.scope || !lastView || !undos.length) return "gone";
    const n = undos.length;
    undoWindows(lastView);
    return undos.length < n ? "done" : { refused: "the windows followed a changed design since" };
  },
  redo: (e) => {
    if (!L || L.key !== e.scope || !lastView || !redos.length) return "gone";
    const n = redos.length;
    redoWindows(lastView);
    return redos.length < n ? "done" : { refused: "the windows followed a changed design since" };
  },
});

function undoWindows(view: LayerView): void {
  const s = undos.pop();
  if (!s) return;
  if (L?.fixed && !applies(view, s.inv)) {
    say("That window step can no longer be undone: the windows followed a changed design since");
    emit();
    return;
  }
  if (commit(view, s.inv, "undo")) redos.push({ ...s, plan: planStepsNow() });
  else undos.push(s);
  emit();
}

function redoWindows(view: LayerView): void {
  const s = redos.pop();
  if (!s) return;
  if (L?.fixed && !applies(view, s.ops)) {
    say("That window step can no longer be redone: the windows followed a changed design since");
    emit();
    return;
  }
  if (commit(view, s.ops, "redo")) undos.push({ ...s, plan: planStepsNow() });
  else redos.push(s);
  emit();
}

// ── the automatic windows (AP66 to AP68, H164) ──

const takenRuns = new Set<string>();
let followed: string | null = null;

/** A run's answer taken in: the windows as the server has them, and the run as one step of the timeline (not a run that
 *  only followed the designs); its words said. */
function takeRun(key: string, ans: Answer & { run?: WindowsRun | null }, step: boolean): void {
  if (!L || L.key !== key) return;
  L = { ...L, building: ans.building, fixed: ans.fixed, windows: ans.windows ?? [], next: ans.next ?? 1, auto: ans.auto ?? L.auto ?? null };
  const run = ans.run;
  if (run) {
    if (step && !run.follow && run.ops.length && !takenRuns.has(`${L.folder}|${run.id}`)) {
      takenRuns.add(`${L.folder}|${run.id}`);
      undos.push({ ops: run.ops, inv: run.inv, plan: planStepsNow() });
      redos = [];
    }
    if (run.ops.length) say(run.words, false);
  }
  emit();
}

/** The line's clicks and the chip's "Automatic again": a run of the placement on the server, one step of the timeline. */
function runAuto(action: "place" | "on" | "off" | "clear" | "auto", floor: number | null, id: string | null = null): void {
  if (!L) return;
  if (!L.fixed) {
    say(`building ${L.building} is not fixed yet: windows are drawn once a subdivision is chosen on it`);
    return;
  }
  const { folder, subdivision, key } = L;
  queue = queue
    .then(() => api.windowsAuto(folder, subdivision, action, floor, id))
    .then((ans) => {
      takeRun(key, ans, true);
      if (action === "auto") sel = null;
    })
    .catch((e) => {
      say(`Not done: ${e instanceof ApiError ? e.message : String(e)}`);
      reload();
    });
}

/** The line's clicks, as the tests call them. */
export const windowsAutoRun = runAuto;

/** The accepted designs the canvas shows, per apartment (the ones the server follows; a preview or a sheet's proposal is
 *  none). */
function shownKey(view: LayerView): string {
  const sh = view.model.shown as Record<string, { design?: string | null; faded?: boolean; accepted?: boolean } | undefined>;
  const parts = Object.keys(sh ?? {})
    .filter((a) => sh[a]?.accepted === true)
    .sort()
    .map((a) => `${a}=${sh[a]?.design ?? ""}${sh[a]?.faded ? "~" : ""}`);
  return parts.length ? `${view.subdivision ?? ""}|${parts.join(",")}` : "";
}

/** When the designs shown change, the server places the automatic windows again where they follow them (`follow`). */
function follow(view: LayerView): void {
  if (!L || !L.fixed || L.key !== `${view.folder}|${view.subdivision}`) return;
  const k = shownKey(view);
  if (!k || k === followed) return;
  followed = k;
  const { folder, subdivision, key } = L;
  queue = queue
    .then(() => api.windowsAuto(folder, subdivision, "follow"))
    .then((ans) => takeRun(key, ans, false))
    .catch(() => undefined);
}

/** A run the chat's desk verb made (`windows auto`, a card `windows` under a reply): taken into the timeline once, so
 *  Ctrl+Z undoes it; nothing when the canvas shows another project. */
export function takeChatRun(folder: string, run: string): Promise<void> {
  if (!L || L.folder !== folder || takenRuns.has(`${folder}|${run}`)) return Promise.resolve();
  const { subdivision, key } = L;
  return api
    .windows(folder, subdivision)
    .then((r: Answer) => {
      if (L?.key !== key) return;
      const rec = (r.auto?.runs ?? []).find((x) => x.id === run) ?? null;
      takeRun(key, { ...r, run: rec }, true);
    })
    .catch(() => undefined);
}

// ── the loggias' walls of the plans shown (AP67, AP68) ──

let curLoggias: LoggiaFloors | null = null;
let loggiaCache: { deps: readonly unknown[]; out: LoggiaFloors } | null = null;

/** Per floor (from 1) the walls of the loggias of the plans shown (the plan editor's as it is now), kept until they
 *  change; the layer's last answer serves the walls and the daylight (`windowsNow().loggias`). The layer is told
 *  (`emit`) only when the walls themselves changed: the plan editor hands its plan anew at every drawing of the canvas
 *  (a new object, the same rooms), and telling the layer then drew the canvas again, which handed the plan anew, an
 *  endless round that froze the page once a floor had a loggia (H166). */
function loggiasOf(view: Pick<LayerView, "model" | "building">): LoggiaFloors {
  const m = view.model;
  const deps = [m.shown, m.layouts, m.apartments, liveSnap, view.building];
  if (loggiaCache && loggiaCache.deps.every((x, i) => x === deps[i])) return loggiaCache.out;
  const contour = contourOf(view.building);
  const out = new Map<number, LoggiaMap>();
  for (const fl of m.layouts) {
    const plans: { id: string; plan: FlagPlan | null }[] = [];
    for (const a of m.apartments) {
      if (a.floor !== fl.floor) continue;
      const sh = m.shown[a.id] as { drawing: FlagPlan | null; faded?: boolean } | undefined;
      const plan = livePlans.get(a.id) ?? (sh?.drawing && !sh.faded ? sh.drawing : null);
      if (plan) plans.push({ id: a.id, plan });
    }
    const ls = plans.length ? loggiaSides(plans, contour) : new Map();
    if (ls.size) out.set(fl.floor + 1, ls);
  }
  const before = curLoggias;
  if (before && sameLoggias(before, out)) {
    // the same walls: the same object kept (the caches keyed on it stay), nobody told
    loggiaCache = { deps, out: before };
    return before;
  }
  loggiaCache = { deps, out };
  curLoggias = out;
  if (before?.size || out.size) queueMicrotask(emit);
  return out;
}

/** The stretches a window lies on, on floor `floor` (from 1): the facade's and the loggias' walls (AP68), a loggia's
 *  door's sides included (a window a door now crosses is still picked); `place`: without the doors (a new window stops at
 *  a door). */
function stretchesOn(view: LayerView, floor: number, place = false): Stretch[] {
  const st = stretchesOf(view.building!) as Stretch[];
  const ls = loggiasOf(view).get(floor);
  return ls ? [...st, ...loggiaStretches(ls, !place)] : st;
}

/** The stretch a new window grows on from a press at `a0` on stretch `s`: the facade's as it is, on a loggia's wall the
 *  part between its doors (null on a door). */
function placeStretch(view: LayerView, floor: number, s: Stretch, a0: number): Stretch | null {
  if (!s.apartment) return s;
  return stretchesOn(view, floor, true).find((x) => sameWall({ ...x, id: "", floor, from: x.from, to: x.to, sill_m: null, head_m: null }, s) && x.from - 1e-9 <= a0 && a0 <= x.to + 1e-9) ?? null;
}

const sameWall = (w: Win, s: { side: Side; line: number; apartment?: string | null }) => w.side === s.side && w.line === s.line && (w.apartment ?? null) === (s.apartment ?? null);
const shownWin = (w: Win) => windowShown(w, curLoggias);
/** A window the walls cut and the daylight takes: shown, and no door of its loggia over it (a door placed there takes
 *  that stretch, AP68: the window is named by its flag until the next run cuts it back). */
export function windowOpen(w: Win, loggias: LoggiaFloors | null = curLoggias): boolean {
  if (!windowShown(w, loggias)) return false;
  if (!w.apartment) return true;
  const ls = loggias?.get(w.floor);
  for (let k = w.from; k < w.to; k++) if (ls?.get(sideKeyOf(w.side, w.line, k))?.kind === "door") return false;
  return true;
}

// ── the windows a card placed (WINDOWS.md 3 and 7, step W4; H158) ──

const takenCards = new Set<string>();

/** The architect's Apply on a windows card (route `card_act`, the server placed them `by: {card}`): the windows of the open
 *  version that card placed come in as one step of the canvas's timeline, so Ctrl+Z takes them back (their removal,
 *  saved at once through `windows_edit`) and Ctrl+Y puts them again. Once per card; nothing when the canvas shows another
 *  project or version (the card's windows are then not on it). */
export function takeCardStep(folder: string, card: string): Promise<void> {
  if (!L || L.folder !== folder || takenCards.has(`${folder}|${card}`)) return Promise.resolve();
  const { subdivision, key } = L;
  return api
    .windows(folder, subdivision)
    .then((r: Answer) => {
      if (L?.key !== key) return;
      const mine = (r.windows ?? []).filter((w) => cardOfWindow(w.by) === card);
      L = { ...L, building: r.building, fixed: r.fixed, windows: r.windows ?? [], next: r.next ?? 1 };
      if (mine.length && !takenCards.has(`${folder}|${card}`)) {
        takenCards.add(`${folder}|${card}`);
        const ops: WinOp[] = mine.map((w) => ({ op: "add", id: w.id, floor: w.floor, side: w.side, line: w.line, from: w.from, to: w.to, sill_m: w.sill_m, head_m: w.head_m }));
        undos.push({ ops, inv: mine.map((w) => ({ op: "remove", id: w.id })), plan: planStepsNow() });
        redos = [];
      }
      emit();
    })
    .catch(() => undefined);
}

onCardActed((folder, c) => {
  if (c.part === "windows" && c.state === "done") void takeCardStep(folder, c.id);
});

/** Whether the canvas's last step is a window's: the plan has made no step since (in the same place), or it was made
 *  in another place (another apartment, or outside). */
function windowsNewer(s: Step | undefined): boolean {
  if (!s) return false;
  const now = planStepsNow();
  return now.ctx !== s.plan.ctx || now.n <= s.plan.n;
}

// ── where things lie ──

/** The facade's band around its grid line, in metres: inward to the panel's room face, outward to the cladding's face,
 *  each with the pick tolerance. */
function bandOf(view: LayerView, kind: PointerKind): { inward: number; outward: number; tol: number } {
  const w = view.settings?.walls ?? DEFAULT_SETTINGS.walls;
  const tol = view.u(PICK_PX[kind]);
  return { inward: PANEL_M / 2 + tol, outward: PANEL_M / 2 + w.insulation + w.cladding + tol, tol };
}

/** The floor of the stack (index and number from 1) and the facade under a world point. */
function facadeUnder(view: LayerView, w: { x: number; y: number }, kind: PointerKind): { fi: number; floor: number; at: NonNullable<ReturnType<typeof facadeAt>> } | null {
  const b = view.building;
  if (!b) return null;
  const band = bandOf(view, kind);
  const m = view.model;
  for (let fi = 0; fi < m.layouts.length; fi++) {
    const at = facadeAt(stretchesOn(view, m.layouts[fi].floor + 1), [w.x, w.y - m.offset * fi], band);
    if (at) return { fi, floor: m.layouts[fi].floor + 1, at };
  }
  return null;
}

/** The window under a place on the facade (and which end, within the handle's reach, when it is the one selected). */
function windowAt(floor: number, at: { stretch: Stretch; along: number }, tolGrid: number): { win: Win; end: "from" | "to" | null } | null {
  if (!L) return null;
  const s = at.stretch;
  const on = L.windows.filter((x) => x.floor === floor && sameWall(x, s) && shownWin(x));
  const chosen = on.find((x) => x.id === sel);
  if (chosen) {
    if (Math.abs(at.along - chosen.from) <= tolGrid) return { win: chosen, end: "from" };
    if (Math.abs(at.along - chosen.to) <= tolGrid) return { win: chosen, end: "to" };
  }
  const w = on.find((x) => at.along >= x.from - 1e-9 && at.along <= x.to + 1e-9);
  return w ? { win: w, end: null } : null;
}

const typeOf = (e: LayerPointer) => (e as unknown as { pointerType?: string }).pointerType;
const idOf = (e: LayerPointer) => (e as unknown as { pointerId?: number }).pointerId ?? 1;
const buttonsOf = (e: LayerPointer) => (e as unknown as { buttons?: number }).buttons ?? 0;
const editable = (view: LayerView) => !!L && !!view.building && (view.detail ?? 0) >= 1 && view.tool === "select";

// ── the pointer ──

function onPointerDown(e: LayerPointer, view: LayerView): boolean {
  press = null;
  if (e.button !== 0 || !editable(view)) return false;
  const w = view.worldOf(e);
  if (!w) return false;
  const kind = pointerKind(typeOf(e));
  const f = facadeUnder(view, w, kind);
  if (!f) {
    if (sel) {
      sel = null;
      emit();
    }
    return false;
  }
  const hit = windowAt(f.floor, f.at, (bandOf(view, kind).tol * 1.6) / WIN_G);
  press = { id: idOf(e), kind, start: { x: e.clientX, y: e.clientY }, fi: f.fi, floor: f.floor, stretch: f.at.stretch, a0: f.at.along, on: hit?.win ?? null, end: hit?.end ?? null, taken: !!hit };
  if (!hit) {
    // a press on the facade with no window: left to the editor and the canvas until it moves along the wall
    if (sel) {
      sel = null;
      emit();
    }
    return false;
  }
  e.preventDefault();
  return true;
}

function onPointerMove(e: LayerPointer, view: LayerView): boolean {
  const pr = press;
  const w = view.worldOf(e);
  if (!pr || pr.id !== idOf(e)) {
    // the hover: a window and its handles show the cursor that moves them (no button pressed only, so a pan goes on)
    if (!editable(view) || !w || buttonsOf(e) !== 0) return false;
    const kind = pointerKind(typeOf(e));
    const f = facadeUnder(view, w, kind);
    const hit = f ? windowAt(f.floor, f.at, (bandOf(view, kind).tol * 1.6) / WIN_G) : null;
    if (!hit) return false;
    const h = axisOf(hit.win.side) === "h";
    view.setCursor?.(hit.end ? (h ? "ew-resize" : "ns-resize") : "grab");
    return true;
  }
  if (!w) return pr.taken;
  const along = (axisOf(pr.stretch.side) === "h" ? w.x : w.y - view.model.offset * pr.fi) / WIN_G;
  if (!drag) {
    if (!isDragMove(pr.start, { x: e.clientX, y: e.clientY }, pr.kind)) return pr.taken;
    const dx = e.clientX - pr.start.x;
    const dy = e.clientY - pr.start.y;
    if (!pr.taken) {
      // a press on a facade wall that moves along it places a window; across, it is the editor's
      if (!alongWall(axisOf(pr.stretch.side) === "h" ? "h" : "v", dx, dy)) {
        press = null;
        return false;
      }
      const ps = placeStretch(view, pr.floor, pr.stretch, pr.a0);
      if (!ps) {
        press = null;
        say("A door lies here: a window goes beside it");
        return false;
      }
      pr.taken = true;
      view.claimPress?.(TOOL);
      const min = (view.settings?.windows ?? DEFAULT_SETTINGS.windows).width / WIN_G;
      drag = { kind: "place", fi: pr.fi, floor: pr.floor, stretch: ps, a0: pr.a0, span: placeSpan(ps, othersOn(pr.floor, ps), pr.a0, along, min) };
    } else if (pr.on) {
      sel = pr.on.id;
      const st = stretchOfWin(stretchesOn(view, pr.on.floor).filter((x) => (x.apartment ?? null) === (pr.on!.apartment ?? null)), pr.on) ?? pr.stretch;
      drag = pr.end
        ? { kind: "end", fi: pr.fi, win: pr.on, end: pr.end, stretch: st, span: { from: pr.on.from, to: pr.on.to } }
        : { kind: "move", fi: pr.fi, win: pr.on, stretch: st, a0: pr.a0, span: { from: pr.on.from, to: pr.on.to } };
    }
    emit();
  }
  const d = drag;
  if (!d) return pr.taken;
  let span: Span | null;
  if (d.kind === "place") {
    const min = (view.settings?.windows ?? DEFAULT_SETTINGS.windows).width / WIN_G;
    span = placeSpan(d.stretch, othersOn(d.floor, d.stretch), d.a0, along, min);
  } else if (d.kind === "move") span = moveSpan(d.win, d.stretch, othersOn(d.win.floor, d.win), along - d.a0);
  else span = endSpan(d.win, d.end, d.stretch, othersOn(d.win.floor, d.win), along);
  const same = (a: Span | null, b: Span | null) => (a && b ? a.from === b.from && a.to === b.to : a === b);
  if (!same(span, d.span)) {
    drag = { ...d, span } as Drag;
    emit();
  }
  view.setCursor?.(d.kind === "move" ? "grabbing" : axisOf(d.stretch.side) === "h" ? "ew-resize" : "ns-resize");
  e.preventDefault();
  return true;
}

/** The windows of a floor a window on this wall meets: those shown, on the facade or on the same loggia's walls. */
const othersOn = (floor: number, s: { apartment?: string | null }): Win[] => (L ? L.windows.filter((x) => x.floor === floor && (x.apartment ?? null) === (s.apartment ?? null) && shownWin(x)) : []);

function onPointerUp(e: LayerPointer, view: LayerView): boolean {
  const pr = press;
  press = null;
  if (!pr || pr.id !== idOf(e)) return false;
  const d = drag;
  drag = null;
  if (!d) {
    if (!pr.taken) return false;
    // a click on a window selects it
    sel = pr.on?.id ?? null;
    emit();
    return true;
  }
  if (d.kind === "place") {
    if (d.span) {
      const s = d.stretch;
      const ok = commit(view, [{ op: "add", floor: d.floor, side: s.side, line: s.line, from: d.span.from, to: d.span.to, ...(s.apartment ? { apartment: s.apartment } : {}) }]);
      if (ok) sel = L?.windows.find((x) => x.floor === d.floor && sameWall(x, s) && x.from === d.span!.from)?.id ?? null;
    } else say("No module of this facade is free here");
  } else if (d.span.to <= d.span.from) {
    commit(view, [{ op: "remove", id: d.win.id }]);
    sel = null;
  } else if (d.span.from !== d.win.from || d.span.to !== d.win.to) commit(view, [{ op: "move", id: d.win.id, from: d.span.from, to: d.span.to }]);
  view.setCursor?.("");
  emit();
  return true;
}

/** Another layer took the press (the canvas tells each layer that saw it). */
function onPointerCancel(): void {
  press = null;
  if (drag) {
    drag = null;
    emit();
  }
}

// ── the keys ──

function onKey(e: LayerKey, view: LayerView): boolean {
  const k = e.key;
  const mod = e.ctrlKey || e.metaKey;
  // On the page Ctrl+Z and Ctrl+Y never reach a layer: the studio's one undo takes them first (H308, studio/undo.ts) and
  // comes here through its handler above. A caller of the layer's own keys (the tests) keeps the one undo in step.
  if (mod && (k === "z" || k === "Z") && !e.shiftKey) {
    if (!windowsNewer(undos[undos.length - 1])) return false;
    e.preventDefault();
    const n = undos.length;
    undoWindows(view);
    if (L && undos.length < n) studioUndo.undidOwn("windows", L.key);
    return true;
  }
  if (mod && (k === "y" || k === "Y" || ((k === "z" || k === "Z") && e.shiftKey))) {
    const s = redos[redos.length - 1];
    if (!s || !windowsNewer(s)) return false;
    e.preventDefault();
    const n = redos.length;
    redoWindows(view);
    if (L && redos.length < n) studioUndo.redidOwn("windows", L.key);
    return true;
  }
  const w = sel && L ? L.windows.find((x) => x.id === sel) : null;
  if (k === "Escape") {
    if (drag) {
      drag = null;
      press = null;
      emit();
      e.preventDefault();
      return true;
    }
    if (sel) {
      sel = null;
      emit();
      e.preventDefault();
      return true;
    }
    return false;
  }
  if (!w || mod) return false;
  if (k === "Delete" || k === "Backspace") {
    e.preventDefault();
    commit(view, [{ op: "remove", id: w.id }]);
    sel = null;
    emit();
    return true;
  }
  const h = axisOf(w.side) === "h";
  const dir = h ? (k === "ArrowLeft" ? -1 : k === "ArrowRight" ? 1 : 0) : k === "ArrowUp" ? -1 : k === "ArrowDown" ? 1 : 0;
  if (dir && view.building) {
    e.preventDefault();
    const st = stretchOfWin(stretchesOn(view, w.floor).filter((x) => (x.apartment ?? null) === (w.apartment ?? null)), w);
    if (!st) return true;
    const sp = moveSpan(w, st, othersOn(w.floor, w), dir);
    if (sp.from !== w.from) commit(view, [{ op: "move", id: w.id, from: sp.from, to: sp.to }]);
    return true;
  }
  return false;
}

// ── the flags (W2): the plans shown, the plan editor's live, and the windows as they are now ──

const livePlans = new Map<string, FlagPlan>();
let liveSnap = 0;
const liveListeners = new Set<() => void>();
const subscribeLive = (f: () => void) => {
  liveListeners.add(f);
  return () => {
    liveListeners.delete(f);
  };
};
function liveEmit(): void {
  liveSnap++;
  for (const f of liveListeners) f();
}

/** The plan editor hands its apartment's plan as it is now (a wall being dragged included), so the flags follow it live
 *  (its own store, so the canvas does not draw again for it), and draws the red bars of the clashes that concern its
 *  apartment over its own walls, which cover the canvas's (with `view`). */
export function WindowsLivePlan({ apt, d, view }: { apt: string; d: FlagPlan | null; view?: LayerView }): ReactNode {
  useLayoutEffect(() => {
    if (!d) return undefined;
    setLivePlan(apt, d);
    return () => {
      if (livePlans.get(apt) === d) setLivePlan(apt, null);
    };
  }, [apt, d]);
  useSyncExternalStore(subscribe, () => snap, () => snap);
  useSyncExternalStore(subscribeLive, () => liveSnap, () => liveSnap);
  if (!view || !L) return null;
  const a = view.model.apartments.find((x) => x.id === apt);
  const fi = a ? view.model.layouts.findIndex((l) => l.floor === a.floor) : -1;
  if (fi < 0) return null;
  const bars = clashBars(view, fi, Math.max(1, view.detail ?? 1), apt);
  return bars.length ? <path className="wn-clash" d={bars.join(" ")} strokeWidth={view.u(3.2)} /> : null;
}

/** The red bars of floor `fi`'s clashes (of those concerning `apt` only, when given), in the stack's frame: across the
 *  window where the wall meets the facade, from the panel's room face to the cladding's face and a little past both
 *  (zoomed out a few pixels either side of the outline). */
function clashBars(view: Pick<LayerView, "model" | "building" | "settings" | "u">, fi: number, detail: number, apt: string | null = null): string[] {
  const m = view.model;
  const look = view.settings?.walls ?? DEFAULT_SETTINGS.walls;
  const outer = PANEL_M / 2 + look.insulation + look.cladding;
  const u = view.u;
  const dy = m.offset * fi;
  const bars: string[] = [];
  for (const f of clashesOf(floorFlags(view, fi))) {
    if (apt && !f.apartments.includes(apt)) continue;
    const w = liveWindowsOn(m.layouts[fi].floor + 1).find((x) => x.id === f.windows[0]);
    if (!w) continue;
    const n = outwardOf(w.side);
    const i0 = detail === 0 ? u(5) : PANEL_M / 2 + u(3);
    const o1 = detail === 0 ? u(5) : outer + u(3);
    bars.push(`M ${f.at[0] - n[0] * i0} ${f.at[1] - n[1] * i0 + dy} L ${f.at[0] + n[0] * o1} ${f.at[1] + n[1] * o1 + dy}`);
  }
  return bars;
}

/** An apartment's plan as it is now for the flags (null: the one the canvas shows again). */
export function setLivePlan(apt: string, d: FlagPlan | null): void {
  if (d) livePlans.set(apt, d);
  else livePlans.delete(apt);
  liveEmit();
}

/** The windows of a floor (from 1) as they are now: the one being dragged at its live place, a new one with the next
 *  free id, one dragged to nothing left out. */
export function liveWindowsOn(floor: number): FlagWin[] {
  if (!L) return [];
  let ws: FlagWin[] = L.windows.filter((w) => w.floor === floor && shownWin(w));
  const d = drag;
  if (d && d.span) {
    const sp = d.span;
    if (d.kind === "place") {
      if (d.floor === floor && sp.to > sp.from) ws = [...ws, { id: `W${L.next}`, side: d.stretch.side, line: d.stretch.line, from: sp.from, to: sp.to, sill_m: null, head_m: null, apartment: d.stretch.apartment ?? null }];
    } else if (d.win.floor === floor) ws = ws.flatMap((w) => (w.id !== d.win.id ? [w] : sp.to > sp.from ? [{ ...w, from: sp.from, to: sp.to }] : []));
  }
  return ws;
}

const gableCache = new WeakMap<object, { a: XY; b: XY }[]>();
/** The braced bays across the gables as the frame draws them (studio/frame.ts, AP58), from the building's support points. */
/** The supports' points on the outline (R20, H284): a window's mullion where one stands in it. */
const supportCache = new WeakMap<object, XY[]>();
function supportsOf(b: BuildingLike | undefined): XY[] {
  if (!b || typeof b !== "object") return [];
  const hit = supportCache.get(b);
  if (hit) return hit;
  const shapes = (b.shapes ?? []) as readonly { kind?: string; points?: readonly { x: number; y: number }[] }[];
  const ofKind = (k: string) => shapes.filter((s) => s.kind === k).map((s) => (s.points ?? []).map((q) => [q.x, q.y] as XY));
  const pts = ((b as { supportPoints?: { id: string; x: number; y: number }[] }).supportPoints ?? []).filter((q) => q && typeof q === "object");
  const f = frameOf(ofKind("contour"), ofKind("core"), pts);
  const out = (f?.cols ?? []).flatMap((c) => (c.facade ? [[c.facade[0], c.facade[1]] as XY] : []));
  supportCache.set(b, out);
  return out;
}

function gablesOf(b: BuildingLike | undefined): { a: XY; b: XY }[] {
  if (!b || typeof b !== "object") return [];
  const hit = gableCache.get(b);
  if (hit) return hit;
  const shapes = (b.shapes ?? []) as readonly { kind?: string; points?: readonly { x: number; y: number }[] }[];
  const ofKind = (k: string) => shapes.filter((s) => s.kind === k).map((s) => (s.points ?? []).map((q) => [q.x, q.y] as XY));
  const pts = ((b as { supportPoints?: { id: string; x: number; y: number }[] }).supportPoints ?? []).filter((q) => q && typeof q === "object");
  const f = frameOf(ofKind("contour"), ofKind("core"), pts);
  const out = f ? f.bays.filter((x) => x.gable).map((x) => ({ a: x.a, b: x.b })) : [];
  gableCache.set(b, out);
  return out;
}

/** The building's cores as the flags read them (AP68: a window on a loggia's wall to a core), kept per building. */
const coreCache = new WeakMap<object, XY[][]>();
function coresOf(b: BuildingLike | undefined): XY[][] {
  if (!b || typeof b !== "object") return [];
  const hit = coreCache.get(b);
  if (hit) return hit;
  const shapes = (b.shapes ?? []) as readonly { kind?: string; points?: readonly { x: number; y: number }[] }[];
  const out = shapes.filter((s) => s.kind === "core").map((s) => (s.points ?? []).map((q) => [q.x, q.y] as XY)).filter((r) => r.length >= 3);
  coreCache.set(b, out);
  return out;
}

/** The building's outline as the flags read it (AP65: where a room's outside walls are), kept per building. */
const contourCache = new WeakMap<object, XY[][]>();
function contourOf(b: BuildingLike | undefined): XY[][] {
  if (!b || typeof b !== "object") return [];
  const hit = contourCache.get(b);
  if (hit) return hit;
  const shapes = (b.shapes ?? []) as readonly { kind?: string; points?: readonly { x: number; y: number }[] }[];
  const out = shapes.filter((s) => s.kind === "contour").map((s) => (s.points ?? []).map((q) => [q.x, q.y] as XY)).filter((r) => r.length >= 3);
  contourCache.set(b, out);
  return out;
}

let flagCache: { deps: readonly unknown[]; out: Map<number, WindowFlag[]> } | null = null;

/** The flags of floor `fi` of the stack (studio/windowFlags.ts): its windows as they are now, its apartments' outlines and
 *  the plans shown (the plan editor's live, a design that no longer fits none), the gable bays, the settings' heights.
 *  Kept until any of them changes. */
export function floorFlags(view: Pick<LayerView, "model" | "building" | "settings">, fi: number): WindowFlag[] {
  const fl = view.model.layouts[fi];
  if (!L || !fl) return [];
  const ws = view.settings?.windows ?? DEFAULT_SETTINGS.windows;
  const deps = [L.windows, L.next, drag, liveSnap, view.model.shown, view.model.layouts, view.model.apartments, view.building, ws.sill, ws.head, curLoggias];
  if (!flagCache || flagCache.deps.length !== deps.length || flagCache.deps.some((x, i) => x !== deps[i])) flagCache = { deps, out: new Map() };
  const hit = flagCache.out.get(fi);
  if (hit) return hit;
  const wins = liveWindowsOn(fl.floor + 1);
  let out: WindowFlag[] = [];
  if (wins.length) {
    const apartments: FlagApt[] = [];
    for (const u of fl.units) {
      const a = view.model.apartments.find((q) => q.floor === fl.floor && q.unitId === u.id);
      if (!a) continue;
      const sh = view.model.shown[a.id] as { drawing: FlagPlan | null; faded?: boolean } | undefined;
      const plan = livePlans.get(a.id) ?? (sh?.drawing && !sh.faded ? sh.drawing : null);
      apartments.push({ id: a.id, rings: u.rings.map((r) => r.map((q) => [q.x, q.y] as XY)), plan });
    }
    out = windowFlags({ windows: wins, sill: ws.sill, head: ws.head, apartments, gables: gablesOf(view.building), contour: contourOf(view.building), cores: coresOf(view.building), supports: supportsOf(view.building) });
  }
  flagCache.out.set(fi, out);
  return out;
}

// ── what is drawn ──

/** The opening of a window span as the walls cut it (without the clearance at a meeting panel), for the window being
 *  dragged. */
function openingOf(side: Side, line: number, span: Span, look: { insulation: number; cladding: number }): Opening {
  const n = outwardOf(side);
  const c = axisOf(side) === "h" ? n[1] : n[0];
  const h = PANEL_M / 2;
  return { ax: axisOf(side), at: line * WIN_G, g0: span.from * WIN_G, g1: span.to * WIN_G, c, inner: h, outer: h + look.insulation + look.cladding, kind: "window" };
}

/** A window's width as a dimension outside the facade (AP54), on its floor at `dy`. */
export function widthDim(side: Side, line: number, span: Span, dy: number, off: number): DimLine {
  const n = outwardOf(side);
  const a = span.from * WIN_G;
  const b = span.to * WIN_G;
  const lab = [dimText(widthOf(span))];
  if (axisOf(side) === "h") {
    const y = line * WIN_G + n[1] * off + dy;
    return { axis: "x", at: y, stops: [a, b], ext: [line * WIN_G + dy, line * WIN_G + dy], side: n[1] < 0 ? -1 : 1, labels: lab };
  }
  const x = line * WIN_G + n[0] * off;
  return { axis: "y", at: x, stops: [a + dy, b + dy], ext: [line * WIN_G, line * WIN_G], side: n[0] < 0 ? -1 : 1, labels: lab };
}

function Svg({ view }: { view: LayerView }): ReactNode {
  useSyncExternalStore(subscribe, () => snap, () => snap);
  useSyncExternalStore(subscribeLive, () => liveSnap, () => liveSnap);
  if (!L || !view.building) return null;
  const m = view.model;
  const u = view.u;
  const detail = view.detail ?? 0;
  const look = view.settings?.walls ?? DEFAULT_SETTINGS.walls;
  const outer = PANEL_M / 2 + look.insulation + look.cladding;
  // the width stands outside the facade past the frame's columns, as the canvas's other dimensions (H146)
  const dimOff = dimOffOf(outer, detail, u) + u(12);
  const dyOf = (floor: number) => {
    const fi = m.layouts.findIndex((l) => l.floor === floor - 1);
    return fi < 0 ? null : m.offset * fi;
  };
  const P = (p: XY, dy: number) => `${p[0]} ${p[1] + dy}`;
  // the clashes (W2): a short red bar across the window where the wall meets the facade, on every floor, live in a
  // drag (the plan editor draws those of its apartment again over its own walls: WindowsLivePlan)
  const bars: string[] = [];
  for (let fi = 0; fi < m.layouts.length; fi++) bars.push(...clashBars(view, fi, detail));
  const clashes = bars.length ? <path key="clash" className="wn-clash" d={bars.join(" ")} strokeWidth={u(3.2)} /> : null;
  if (detail === 0) {
    // zoomed out: a break in the outline where each window lies, with one thin line along it (the window, AP62)
    const marks: string[] = [];
    for (const w of L.windows) {
      if (!shownWin(w)) continue;
      const dy = dyOf(w.floor);
      if (dy === null) continue;
      const s = segOf(w);
      marks.push(`M ${P(s.a, dy)} L ${P(s.b, dy)}`);
    }
    if (!marks.length && !clashes) return null;
    return (
      <g className="wn-layer">
        {marks.length > 0 && <path className="wn-mark" d={marks.join(" ")} strokeWidth={u(2.2)} />}
        {marks.length > 0 && <path className="wn-mark-line" d={marks.join(" ")} strokeWidth={u(0.7)} />}
        {clashes}
      </g>
    );
  }
  const out: ReactNode[] = [];
  const chosen = sel ? L.windows.find((x) => x.id === sel) : null;
  const d = drag;
  // the window being dragged, at its live place (the walls leave its old gap closed meanwhile)
  if (d && d.span && d.span.to > d.span.from) {
    const side = d.kind === "place" ? d.stretch.side : d.win.side;
    const line = d.kind === "place" ? d.stretch.line : d.win.line;
    const floor = d.kind === "place" ? d.floor : d.win.floor;
    const dy = dyOf(floor) ?? 0;
    const o = openingOf(side, line, d.span, look);
    out.push(<OpeningsSvg key="live" openings={[o]} dy={dy} u={u} detail={detail} />);
    out.push(<path key="live-ring" className="wn-live" d={ringOf(o, dy)} strokeWidth={u(1.6)} />);
    out.push(<DimsSvg key="live-dim" dims={[widthDim(side, line, d.span, dy, dimOff)]} u={u} className="wn-dim" />);
  } else if (chosen) {
    const dy = dyOf(chosen.floor);
    if (dy !== null) {
      const o = openingOf(chosen.side, chosen.line, chosen, look);
      out.push(<path key="sel" className="wn-sel" d={ringOf(o, dy)} strokeWidth={u(1.6)} />);
      const s = segOf(chosen);
      for (const [i, p] of [s.a, s.b].entries()) out.push(<circle key={`h${i}`} className="wn-handle" cx={p[0]} cy={p[1] + dy} r={u(4.5)} strokeWidth={u(1.4)} />);
      out.push(<DimsSvg key="dim" dims={[widthDim(chosen.side, chosen.line, chosen, dy, dimOff)]} u={u} className="wn-dim" />);
    }
  }
  if (clashes) out.push(clashes);
  return out.length ? <g className="wn-layer">{out}</g> : null;
}

function ringOf(o: Opening, dy: number): string {
  const P = (along: number, across: number): XY => (o.ax === "h" ? [along, across + dy] : [across, along + dy]);
  const c0 = o.at - o.c * o.inner;
  const c1 = o.at + o.c * o.outer;
  const ps = [P(o.g0, c0), P(o.g1, c0), P(o.g1, c1), P(o.g0, c1)];
  return `M ${ps.map((q) => `${q[0]} ${q[1]}`).join(" L ")} Z`;
}

function Html({ view }: { view: LayerView }): ReactNode {
  useSyncExternalStore(subscribe, () => snap, () => snap);
  useSyncExternalStore(subscribeLive, () => liveSnap, () => liveSnap);
  if (!L) return null;
  const nodes: ReactNode[] = [];
  const chosen = sel && !drag && (view.detail ?? 0) >= 1 ? L.windows.find((x) => x.id === sel) : null;
  if (chosen) {
    const fi = view.model.layouts.findIndex((l) => l.floor === chosen.floor - 1);
    if (fi >= 0) {
      const s = segOf(chosen);
      const n = outwardOf(chosen.side);
      const dy = view.model.offset * fi;
      const mid: XY = [(s.a[0] + s.b[0]) / 2 + n[0] * 0.6, (s.a[1] + s.b[1]) / 2 + n[1] * 0.6 + dy];
      const at = view.toScreen({ x: mid[0], y: mid[1] });
      const side = n[0] > 0 ? "right" : n[0] < 0 ? "left" : n[1] > 0 ? "below" : "above";
      const place = chipPlace(at, 1, side, 18, view.size);
      const flags = flagsOfWindow(floorFlags(view, fi), chosen.id);
      const auto = isAuto(chosen);
      nodes.push(
        <ChipRow key="chips" place={place} label={`Window ${chosen.id}${auto ? ", automatic" : ""}`}>
          <Chip icon="remove" title={`Remove the window ${chosen.id}, ${dimText(widthOf(chosen))} m (Delete)${auto ? ": the automatic placement leaves it out while its wall stays as it is" : ""}`} onClick={() => {
            commit(view, [{ op: "remove", id: chosen.id }]);
            sel = null;
            emit();
          }} />
          {!auto && chosen.placed && (
            <Chip icon="auto" title={`Automatic again: the automatic placement takes ${chosen.id} back (it may move or resize it)`} onClick={() => runAuto("auto", chosen.floor, chosen.id)} />
          )}
        </ChipRow>,
      );
      // the automatic placement of this floor: what the window is, and the switch (AP66)
      const off = (L.auto?.off ?? []).includes(chosen.floor);
      const below = Math.min(view.size.h - 30, place.top + 40);
      nodes.push(
        <div key="auto" className="wn-auto sn-hit-ignore" style={{ left: Math.max(8, place.left - 4), top: below }} role="group" aria-label={`The automatic windows of floor ${chosen.floor}`}>
          <span className="wn-auto-what">{auto ? `Automatic${chosen.placed?.room ? `, ${chosen.placed.room}` : ""}` : chosen.placed ? "Yours (was automatic)" : "Yours"}</span>
          <span className="wn-auto-sep">·</span>
          <span>{`Automatic windows on floor ${chosen.floor}: ${off ? "off" : "on"}`}</span>
          {off ? (
            <button type="button" className="wn-auto-btn" onClick={() => runAuto("on", chosen.floor)}>Turn on</button>
          ) : (
            <>
              <button type="button" className="wn-auto-btn" title="Place the automatic windows of this floor again, the ones you deleted too" onClick={() => runAuto("place", chosen.floor)}>Place again</button>
              <button type="button" className="wn-auto-btn" title="Stop the automatic windows on this floor and remove them (yours stay)" onClick={() => runAuto("off", chosen.floor)}>Turn off</button>
            </>
          )}
        </div>,
      );
      if (flags.length) {
        // the window's flags in words beside its chip (W2), to its right (to its left near the canvas's edge), so the
        // window's width stays readable: red for a clash, grey for information
        const width = 300;
        const right = place.left + 38 + width <= view.size.w - 8;
        const pos = right ? { left: place.left + 38 } : { right: Math.max(8, view.size.w - place.left + 8) };
        // below the floor's switch line (H164), so neither covers the other
        const top = Math.max(8, Math.min(view.size.h - 8 - 22 * flags.length, below + 34));
        nodes.push(
          <div key="flags" className="wn-flags sn-hit-ignore" style={{ ...pos, top, maxWidth: width }} role="note" aria-label={`What the studio says of window ${chosen.id}`}>
            {flags.map((f, i) => (
              <div key={i} className={`wn-flag t-${f.tone}`}>
                {f.words}
              </div>
            ))}
          </div>,
        );
      }
    }
  }
  if (note) nodes.push(<div key="note" className={`wn-note sn-hit-ignore${note.err ? " err" : ""}`} role="status">{note.text}</div>);
  return nodes.length ? <>{nodes}</> : null;
}

// ── what the walls take: the windows of each floor, the one being dragged left out ──

let cutCache: { wins: readonly Win[] | null; skip: string | null; lg: LoggiaFloors | null; out: ReadonlyMap<number, readonly FloorWindow[]> } | null = null;

/** Per floor (from 1) the windows the walls cut, in the floor's world metres; the window being moved or widened is left
 *  out while it is dragged (the layer draws it at its live place). The same object while neither changes, so the canvas
 *  cuts the walls again only then. */
export function windowsForWalls(): ReadonlyMap<number, readonly FloorWindow[]> {
  const skip = drag && drag.kind !== "place" ? drag.win.id : null;
  const wins = L?.windows ?? null;
  if (cutCache && cutCache.wins === wins && cutCache.skip === skip && cutCache.lg === curLoggias) return cutCache.out;
  const out = new Map<number, FloorWindow[]>();
  for (const w of L?.windows ?? []) {
    if (w.id === skip || !windowOpen(w)) continue;
    const s = segOf(w);
    if (!out.has(w.floor)) out.set(w.floor, []);
    out.get(w.floor)!.push({ a: s.a, b: s.b, id: w.id });
  }
  cutCache = { wins, skip, lg: curLoggias, out };
  return out;
}

/** The canvas's hook: the windows the walls cut, kept the same object until a window changes or a drag starts or ends. */
export function useWindowsForWalls(): ReadonlyMap<number, readonly FloorWindow[]> {
  useSyncExternalStore(subscribe, () => snap, () => snap);
  return windowsForWalls();
}

onWindowsRun((folder, run) => void takeChatRun(folder, run));

export const windowsLayer: CanvasLayer = {
  tool: TOOL,
  key: "",
  label: "Windows",
  title: "In Select: drag along a facade wall to place a window; click a window to select it, drag it or its ends; Delete removes it",
  enabled: true,
  inSelect: true,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onKey,
  render: (view) => {
    ensure(view);
    if (view.building) loggiasOf(view);
    follow(view);
    return { svg: <Svg view={view} />, html: <Html view={view} /> };
  },
};

/** For the tests: a building and the view as the canvas hands them. */
export type { BuildingLike };
