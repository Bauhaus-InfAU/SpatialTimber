// The canvas layer slot (STEP2.md section 9, WP0; EDITOR.md section 6, P6). The canvas (ui/DesignCanvas.tsx) owns the
// viewer, the selection and the comments; a layer brings its pointer and key handlers, what it draws, and the apartments
// it hides from the canvas's own drawing (an apartment being edited is drawn by the layer). Two kinds of layer:
// - a layer with a tool of its own (Sketch): its tool shows on the bar and its key picks it while its layer is
//   `enabled`, and it gets the pointer and key events while its tool is active;
// - a layer that lives in the Select tool (`inSelect`, the plan editor of EDITOR.md, AP26): no tool and no key; in Select
//   it gets the pointer, key and double-click events before the canvas's own selection, and a handler returning true
//   keeps the event. A click whose press a layer used selects nothing; else the layer may keep the click
//   (`onSelectClick`), and the canvas selects for the chat as ever (AP13; Shift adds).
// The canvas hands every layer a `LayerView`; `select`, `zoomTo` and the transform are the seam the editor needs.
import type { ReactNode } from "react";
import type { Point2D } from "../building/her";
import type { CanvasModel } from "./anchor";
import type { Detail } from "./canvasDraw";
import { pick } from "./context";
import type { AptFails, SelectionItem } from "./contract";
import type { Settings } from "./settings";
import type { BuildingLike } from "./windows";

/** The tools a layer may bring (Sketch), and the ids of the layers that live in Select and have no tool: the plan
 *  editor, Design performance's overlay (render only, ui/PerfLayer.tsx) and the daylight gradient (render only,
 *  ui/DaylightLayer.tsx) and the windows on the facade (ui/WindowsLayer.tsx, before the editor); a layer of a part of the studio (EXTEND.md 3.4, E0; studio/registries.ts) has the tool
 *  `part:<name>`. */
export type LayerTool = "sketch" | "plan" | "perf" | "comply" | "fails" | "measurepaint" | "daylight" | "windows" | `part:${string}`;

/** A world box of the stack's frame (an apartment's, for `zoomTo`). */
export type LayerBox = { minX: number; minY: number; maxX: number; maxY: number };
/** Her canvas's view: metres across the canvas and its centre in world metres. */
export type LayerTransform = { metresAcross: number; centerX: number; centerY: number };

/** What the canvas hands a layer at every call. */
export type LayerView = {
  /** the canvas as `anchor.ts` reads it: layouts, floor offset, apartments, what each shows */
  model: CanvasModel;
  /** the settings of the studio in use (H087): the zoom levels and the doors' drawn widths (none: the fallbacks) */
  settings?: Settings;
  /** the open subdivision's id */
  subdivision: string | null;
  selection: SelectionItem[];
  /** the tool that is active now (a layer's own, "select" or "comment") */
  tool: string;
  /** the canvas's size in screen pixels */
  size: { w: number; h: number };
  /** the canvas's level of detail now (canvasDraw `detailOf`, with its band; H059): 0 outlines, 1 rooms, 2 furniture */
  detail?: Detail;
  /** the world point (the stack's frame) under a pointer or mouse event, null when it is off the drawing */
  worldOf: (e: { clientX: number; clientY: number }) => Point2D | null;
  /** a world point in screen pixels of the canvas */
  toScreen: (p: Point2D) => { x: number; y: number };
  /** world units of a length in screen pixels (line widths, text sizes) */
  u: (px: number) => number;
  /** the apartments whose interior in use does not comply, with the reasons (studio/failMarks.ts `failsOf`) */
  fails?: Readonly<Record<string, AptFails>>;
  /** the open project's folder, for a layer that calls the server */
  folder?: string | null;
  /** her export of the open subdivision (`exportDocOf`), for a subdivision the server holds no export of */
  exportDoc?: () => unknown;
  /** set the canvas's selection (the chat's context, AP13): entering an apartment selects it */
  select?: (items: SelectionItem[]) => void;
  /** fit the view to a world box of the stack's frame (entering an apartment that fills less than half the canvas) */
  zoomTo?: (box: LayerBox) => void;
  /** her canvas's view and setting it (two fingers pan and zoom through a layer) */
  transform?: LayerTransform;
  setTransform?: (t: LayerTransform) => void;
  /** the canvas's cursor (a wall's direction under the pointer); "" gives it back */
  setCursor?: (c: string) => void;
  /** the building's inputs of the open subdivision's version (its shapes and floors: the facade the windows go on) */
  building?: BuildingLike;
  /** a layer takes the press it first left to the others (a press on a facade wall that moves along it places a window,
   *  H153): every other layer living in Select is told (`onPointerCancel`) and the press selects nothing on its click */
  claimPress?: (by: LayerTool) => void;
};

/** What a layer draws: `svg` into the canvas's overlay (world units), `html` into the layer over it (screen pixels),
 *  `rooms` per apartment into its plan as the canvas draws it, over its rooms' colours and under its furniture, walls,
 *  doors and labels (the daylight gradient, WINDOWS.md 5; world units, the floor's place in the stack its own). */
export type LayerDrawing = { svg?: ReactNode; html?: ReactNode; rooms?: Record<string, ReactNode> };

/** The slice of a pointer or keyboard event a layer needs; the canvas passes the React event itself. */
export type LayerPointer = { clientX: number; clientY: number; button: number; shiftKey: boolean; preventDefault: () => void };
export type LayerKey = { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; preventDefault: () => void };
/** Where a click in Select landed: an apartment (and what it shows), or nothing. */
export type LayerHit = { apartment: string; room: SelectionItem["room"]; design: string | null } | null;

export type CanvasLayer = {
  tool: LayerTool;
  /** the key that picks the tool (one letter, case does not matter; "" for a layer that lives in Select) */
  key: string;
  /** the label on the tool bar */
  label: string;
  /** the tooltip on the tool bar */
  title: string;
  /** a layer that is not enabled shows no tool and draws nothing */
  enabled: boolean;
  /** the layer lives in the Select tool: no tool on the bar, no key; it gets Select's events before the canvas */
  inSelect?: boolean;
  /** pointer events while this tool is active (Select for an `inSelect` layer); return true when the event was used, so
   *  the canvas leaves it alone */
  onPointerDown?: (e: LayerPointer, view: LayerView) => boolean;
  onPointerMove?: (e: LayerPointer, view: LayerView) => boolean;
  onPointerUp?: (e: LayerPointer, view: LayerView) => boolean;
  /** another layer took the press this layer saw (`LayerView.claimPress`): forget it */
  onPointerCancel?: () => void;
  /** key events while this tool is active (Esc, Enter, Ctrl+Z); return true when used */
  onKey?: (e: LayerKey, view: LayerView) => boolean;
  /** a double-click in Select (an `inSelect` layer); return true when used */
  onDoubleClick?: (e: { clientX: number; clientY: number }, view: LayerView) => boolean;
  /** a click in Select whose press no layer used, before the canvas selects; return true to keep it (nothing is
   *  selected), false to let the canvas select (the layer may act first, e.g. leave the apartment it edits) */
  onSelectClick?: (hit: LayerHit, view: LayerView) => boolean;
  /** drawn whenever the layer is enabled, whatever the tool (the sketches stay visible) */
  render?: (view: LayerView) => LayerDrawing | null;
  /** apartments whose own drawing the canvas leaves out while this layer draws them instead */
  hidden?: (view: LayerView) => ReadonlySet<string>;
};

// A layer whose hidden apartments follow its own state tells the canvas to draw again; the canvas listens
// (ui/DesignCanvas.tsx).
const changedListeners = new Set<() => void>();
export function onLayersChanged(f: () => void): () => void {
  changedListeners.add(f);
  return () => {
    changedListeners.delete(f);
  };
}
export function layersChanged(): void {
  for (const f of changedListeners) f();
}

/** The layers that are on. */
export const enabledLayers = (layers: readonly CanvasLayer[]): CanvasLayer[] => layers.filter((l) => l.enabled);

/** The layers with a tool of their own that are on (an `inSelect` layer has none). */
const toolLayers = (layers: readonly CanvasLayer[]): CanvasLayer[] => enabledLayers(layers).filter((l) => !l.inSelect);

/** The layers that live in Select and are on, in their order: they get Select's events in this order, before the
 *  canvas. */
export const selectLayers = (layers: readonly CanvasLayer[]): CanvasLayer[] => enabledLayers(layers).filter((l) => !!l.inSelect);

/** The tools the bar shows for these layers, in order: only those whose layer is enabled and has a tool. */
export const barTools = (layers: readonly CanvasLayer[]): { tool: LayerTool; key: string; label: string; title: string }[] =>
  toolLayers(layers).map((l) => ({ tool: l.tool, key: l.key, label: l.label, title: l.title }));

/** The enabled layer that owns a tool, if any (a tool of a disabled layer cannot be active; a layer living in Select
 *  owns no tool). */
export const layerOfTool = (layers: readonly CanvasLayer[], tool: string): CanvasLayer | null => toolLayers(layers).find((l) => l.tool === tool) ?? null;

/** The tool a key press picks (no Ctrl or Meta), among the enabled layers with a tool; null for any other key. */
export function toolForKey(layers: readonly CanvasLayer[], e: { key: string; ctrlKey: boolean; metaKey: boolean }): LayerTool | null {
  if (e.ctrlKey || e.metaKey) return null;
  const k = e.key.toLowerCase();
  return toolLayers(layers).find((l) => !!l.key && l.key.toLowerCase() === k)?.tool ?? null;
}

/** Every apartment any enabled layer hides from the canvas's own drawing. */
export function hiddenApartments(layers: readonly CanvasLayer[], view: LayerView): ReadonlySet<string> {
  const out = new Set<string>();
  for (const l of enabledLayers(layers)) for (const a of l.hidden?.(view) ?? []) out.add(a);
  return out;
}

type PointerName = "onPointerDown" | "onPointerMove" | "onPointerUp";

/** A layer took the press it left to the others first (`LayerView.claimPress`): every other layer living in Select forgets
 *  it (`onPointerCancel`). */
export function cancelOthers(layers: readonly CanvasLayer[], by: LayerTool): void {
  for (const l of selectLayers(layers)) if (l.tool !== by) l.onPointerCancel?.();
}

/** A pointer event in Select: offered to the layers living in Select in their order until one uses it. True: a layer
 *  used it (the canvas leaves it alone, and a used press selects nothing on its click). */
export function selectPointer(layers: readonly CanvasLayer[], name: PointerName, e: LayerPointer, view: LayerView): boolean {
  for (const l of selectLayers(layers)) if (l[name]?.(e, view)) return true;
  return false;
}

/** A key in Select: offered to the layers living in Select first. True: a layer used it. */
export function selectKey(layers: readonly CanvasLayer[], e: LayerKey, view: LayerView): boolean {
  for (const l of selectLayers(layers)) if (l.onKey?.(e, view)) return true;
  return false;
}

/** A double-click in Select: offered to the layers living in Select. True: a layer used it. */
export function selectDoubleClick(layers: readonly CanvasLayer[], e: { clientX: number; clientY: number }, view: LayerView): boolean {
  for (const l of selectLayers(layers)) if (l.onDoubleClick?.(e, view)) return true;
  return false;
}

/** What a click in Select selects (AP13): nothing when a layer used its press (`pressUsed`: a wall, a chip, a drag) or
 *  keeps the click (inside the apartment it edits); else the canvas's own rule (`studio/context.ts` pick: an apartment, a
 *  second click its room, Shift adds). Null: the selection stays as it is. */
export function selectClick(layers: readonly CanvasLayer[], view: LayerView, hit: LayerHit, shift: boolean, pressUsed: boolean): SelectionItem[] | null {
  if (pressUsed) return null;
  for (const l of selectLayers(layers)) if (l.onSelectClick?.(hit, view)) return null;
  return pick(view.selection, hit, shift);
}
