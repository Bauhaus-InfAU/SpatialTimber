// IN133 (H366): her core types in the studio's words, and the menu a click on a core opens on the plan (ui/CoreMenu.tsx):
// the core's type, width and depth changed for that core alone. Her two types (studio/vendor/apartment-mix-app/src/
// corePlan.ts CORE_TYPES): Type 1 "stair-wrap", an L-stair round one lift, 5.00 x 6.25 m; Type 2 "twin-lift", a flat core
// with a lift, a hall and a straight stair, 5.625 x 3.125 m, which always carries a corridor strip along its entry edge.
// Width runs along the core's facade edge, depth from the facade into the building (her `coreFrame`). A change keeps the
// facade edge; a new width grows or shrinks at the core's far end along the facade, else (when that end is blocked) at
// its near end. The core must stay wholly inside the outline and clear of the other cores (IN102 `coreFree`), else the
// change is refused with the reason. "Rotate 90°" (the project lead, 2026-12-14) turns the core by ui's rule
// (`coreRotateEdit`). No React here.
import { coreRotated } from "@spatialtimber/ui/src/building/cores";
import { CORE_TYPES, GRID_STEP, coreFrame, resizeCoreToType, toWorld } from "../building/her";
import type { CoreTypeId, Point2D, Shape } from "../building/her";
import type { BuildingInputs } from "../building/model";
import { CORE_SIZE_MAX, CORE_SIZE_MIN } from "../site/chain";
import { coreFree } from "./buildingLayers";
import { dimText } from "./dims";

/** Her labels shortened ("Type 1 · L-stair round one lift" to "Type 1 · L-stair"). */
export const CORE_TYPE_SHORT: Record<CoreTypeId, string> = { "stair-wrap": "Type 1 · L-stair", "twin-lift": "Type 2 · flat" };

/** A type's size in the plan's numbers ("5.00 x 6.25 m"). */
export function typeSizeWords(id: CoreTypeId): string {
  const t = CORE_TYPES.find((x) => x.id === id) ?? CORE_TYPES[0];
  return `${dimText(t.width)} x ${dimText(t.depth)} m`;
}

/** A type's full words for a tooltip: her label and her note. */
export function typeTitle(id: CoreTypeId): string {
  const t = CORE_TYPES.find((x) => x.id === id) ?? CORE_TYPES[0];
  return `${t.label}, ${dimText(t.width)} x ${dimText(t.depth)} m. ${t.note}`;
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** The words of the Cores section when the layer's width and depth are not its type's size, else null. */
export function sizeDiffers(type: CoreTypeId, size: { width: number; depth: number }): string | null {
  const t = CORE_TYPES.find((x) => x.id === type) ?? CORE_TYPES[0];
  if (near(t.width, size.width) && near(t.depth, size.depth)) return null;
  return `Not the type's size (${typeSizeWords(type)}): set by hand.`;
}

/** A core's width along its facade and depth into the building (her frame), or its box when it is no rectangle. */
export function coreDims(core: Shape, contours: readonly Shape[]): { width: number; depth: number } {
  const f = coreFrame(core, contours as Shape[]);
  if (f) return { width: r4(f.width), depth: r4(f.depth) };
  const xs = core.points.map((p) => p.x), ys = core.points.map((p) => p.y);
  return { width: r4(Math.max(...xs) - Math.min(...xs)), depth: r4(Math.max(...ys) - Math.min(...ys)) };
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4 + 0;
const pt = (p: Point2D): Point2D => ({ x: r4(p.x), y: r4(p.y) });

export type CoreEdit = { points: Point2D[]; coreType?: CoreTypeId } | { refuse: string };

function ctx(b: BuildingInputs, id: string) {
  const core = b.shapes.find((s) => s.id === id && s.kind === "core") ?? null;
  const contours = b.shapes.filter((s) => s.kind === "contour");
  const outline = contours.slice().sort((p, q) => q.points.length - p.points.length)[0] ?? null;
  const others = b.shapes.filter((s) => s.kind === "core" && s.id !== id).map((s) => s.points);
  return { core, contours, outline, others };
}

/** Where a core may stand (IN102 `coreFree`), as the end of a refusal when it may not (null: it may). */
function freeFor(points: readonly Point2D[], c: ReturnType<typeof ctx>): string | null {
  if (!c.outline) return "has no outline to stand in";
  const why = coreFree(points, c.outline.points, c.others);
  if (!why) return null;
  return /overlap/.test(why) ? "would overlap another core: not changed" : "would reach outside the outline: not changed";
}

/** The core `id` as type `type`, resized to the type's size as her app does (`resizeCoreToType`: the facade edge kept,
 *  centred on the old core, on the grid); refused when it would leave the outline or overlap another core. */
export function coreTypeEdit(b: BuildingInputs, id: string, type: CoreTypeId): CoreEdit {
  const c = ctx(b, id);
  const t = CORE_TYPES.find((x) => x.id === type);
  if (!c.core || !t) return { refuse: "No such core" };
  if ((c.core.coreType ?? "stair-wrap") === type) return { refuse: `${c.core.name} is ${CORE_TYPE_SHORT[type]} already` };
  const points = resizeCoreToType(c.core, c.contours, t).map(pt);
  const why = freeFor(points, c);
  if (why) return { refuse: `${c.core.name} as ${CORE_TYPE_SHORT[type]} (${typeSizeWords(type)}) ${why}` };
  return { points, coreType: type };
}


/** The core `id` with its width (along the facade) or depth (into the building) changed by `steps` grid steps, within
 *  the Cores layer's limits (IN103, 2.50 to 10.00 m); the facade edge stays; a width grows at the far end along the
 *  facade, else at the near end; refused, with the reason, when neither fits. */
export function coreSizeEdit(b: BuildingInputs, id: string, which: "width" | "depth", steps: number): CoreEdit {
  const c = ctx(b, id);
  if (!c.core) return { refuse: "No such core" };
  const f = coreFrame(c.core, c.contours);
  if (!f) return { refuse: `${c.core.name} is not a rectangle: drag its edges instead` };
  const w = which === "width" ? f.width + steps * GRID_STEP : f.width;
  const d = which === "depth" ? f.depth + steps * GRID_STEP : f.depth;
  const v = which === "width" ? w : d;
  if (v < CORE_SIZE_MIN - 1e-6) return { refuse: `A core is at least ${dimText(CORE_SIZE_MIN)} m ${which === "width" ? "wide" : "deep"}` };
  if (v > CORE_SIZE_MAX + 1e-6) return { refuse: `A core is at most ${dimText(CORE_SIZE_MAX)} m ${which === "width" ? "wide" : "deep"}` };
  // her frame: u along the entry edge (0 to width), v from the entry edge (0) to the facade (depth)
  const rect = (u0: number, u1: number): Point2D[] => [toWorld(f, u0, f.depth - d), toWorld(f, u1, f.depth - d), toWorld(f, u1, f.depth), toWorld(f, u0, f.depth)].map(pt);
  const tries = which === "width" ? [rect(0, w), rect(f.width - w, f.width)] : [rect(0, w)];
  let why: string | null = null;
  for (const points of tries) {
    why = freeFor(points, c);
    if (!why) return { points };
  }
  return { refuse: `${c.core.name} ${dimText(v)} m ${which === "width" ? "wide" : "deep"} ${why}` };
}

// ── turning a core by hand (the project lead, 2026-12-14) ──

/** The core `id` turned by 90 degrees: ui's rule (`coreRotated`, decision H22: a core with a side on the outline keeps
 *  that side on the facade line and its middle along it, a loose core turns about its centre, on the grid, nudged by up
 *  to two grid steps, never out of the outline or into another core), or refused with the reason in the menu's words. */
export function coreRotateEdit(b: BuildingInputs, id: string): CoreEdit {
  const c = ctx(b, id);
  if (!c.core) return { refuse: "No such core" };
  if (!c.outline) return { refuse: `${c.core.name} has no outline to stand in` };
  const k = c.core.points;
  const xs = k.map((p) => p.x), ys = k.map((p) => p.y);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  // her cores are upright rectangles; the rule turns a core's box
  if (k.length !== 4 || !k.every((p, i) => { const q = k[(i + 1) % 4]; return near(p.x, q.x) || near(p.y, q.y); })) return { refuse: `${c.core.name} is not an upright rectangle: it cannot be turned` };
  if (near(w, h)) return { refuse: `${c.core.name} is square: turning it changes nothing` };
  const cores = b.shapes.filter((s) => s.kind === "core");
  const r = coreRotated(c.outline.points.map((p) => [p.x, p.y] as [number, number]), cores, cores.findIndex((s) => s.id === id));
  if ("points" in r) return { points: r.points.map(pt) };
  const why = /leave the outline/.test(r.why) ? "would reach outside the outline" : /^it would /.test(r.why) ? r.why.replace(/^it /, "") : `has ${r.why} to turn`;
  return { refuse: `${c.core.name} turned by 90° ${why}: not changed` };
}

// ── where the menu stands ──

export type Box = { left: number; top: number; right: number; bottom: number };

/** Where the menu (`w` x `h` px) stands beside the core's box on the screen, without covering it where avoidable: right
 *  of it, else left, else below, else above, else the side with the most room; always wholly inside the view (`view`,
 *  with a margin), so also at phone width. */
export function menuPlace(core: Box, w: number, h: number, view: { width: number; height: number }, gap = 8, margin = 6): { left: number; top: number } {
  const clampX = (x: number) => Math.min(Math.max(margin, x), Math.max(margin, view.width - w - margin));
  const clampY = (y: number) => Math.min(Math.max(margin, y), Math.max(margin, view.height - h - margin));
  const room = { right: view.width - margin - core.right - gap, left: core.left - gap - margin, below: view.height - margin - core.bottom - gap, above: core.top - gap - margin };
  if (room.right >= w) return { left: core.right + gap, top: clampY(core.top) };
  if (room.left >= w) return { left: core.left - gap - w, top: clampY(core.top) };
  if (room.below >= h) return { left: clampX(core.left), top: core.bottom + gap };
  if (room.above >= h) return { left: clampX(core.left), top: core.top - gap - h };
  // no side has the room: the one with the most, kept on screen (it may then cover part of the core)
  const best = (Object.entries(room) as [keyof typeof room, number][]).sort((a, z) => z[1] / (z[0] === "right" || z[0] === "left" ? w : h) - a[1] / (a[0] === "right" || a[0] === "left" ? w : h))[0][0];
  if (best === "right") return { left: clampX(core.right + gap), top: clampY(core.top) };
  if (best === "left") return { left: clampX(core.left - gap - w), top: clampY(core.top) };
  if (best === "below") return { left: clampX(core.left), top: clampY(core.bottom + gap) };
  return { left: clampX(core.left), top: clampY(core.top - gap - h) };
}
