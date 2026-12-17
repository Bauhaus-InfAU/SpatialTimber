// The building a visitor sets up (lifted from the Apartment Mix, apps/mix/web/src/model.ts, behaviour unchanged, so the
// Mix and the Structure Check set it up the same way; H22, 2026-12-13): an outline from a preset (the engine's reference
// inputs) or drawn, cores and columns placed automatically whenever the outline or the cores change (cores against the
// longest facade, evenly; on an L the first at the knee, against the shorter inner facade, the others along the legs; columns by the engine's own generateSupportPoints, made repeatable by a seeded random). A
// preset keeps its own prepared cores and columns until something changes. The engine (engines/apartment-mix) is used,
// never edited.
import type { EditOutline } from "../outlineEdit";
import { APARTMENT_CLEAR, GRID, snap, coreRotated, placeCores as placeCoresRule } from "./cores";
import type { CorePlaceOptions, CoresPlacement } from "./cores";
import { num, texts, textsIn, withGerman } from "../lang";

const T = texts({
  close: ["Close the outline to generate", "Umriss schließen, um zu generieren"], tooLarge: ["Too large for the structure model", "Zu groß für das Tragwerksmodell"],
  atMost: [(w: string, s: number, l: number) => `${w}: at most ${s} × ${l} m`, (w: string, s: number, l: number) => `${w}: höchstens ${num(s, s % 1 ? 2 : 0)} × ${num(l, l % 1 ? 2 : 0)} m`],
  placeCore: ["Place a core to generate", "Einen Kern setzen, um zu generieren"],
  deep: [(m: string) => `No room for a core: make the building at least ${m} m deep`, (m: string) => `Kein Platz für einen Kern: das Gebäude mindestens ${m} m tief machen`],
  long: [(m: string) => `No room for a core with an apartment at each end: make the building at least ${m} m long`, (m: string) => `Kein Platz für einen Kern mit einer Wohnung an jedem Ende: das Gebäude mindestens ${m} m lang machen`],
});
import type { Pt, WallKind } from "../planGeom";
import { CORE_TYPES, coreFrame, resizeCoreToType } from "../../../engines/apartment-mix/apartment-mix-app/src/corePlan";
import type { CoreTypeId } from "../../../engines/apartment-mix/apartment-mix-app/src/corePlan";
import { generateSupportPoints, syncCoreAnchors } from "../../../engines/apartment-mix/apartment-mix-app/src/supports";
import type { Shape, SupportPoint } from "../../../engines/apartment-mix/apartment-mix-app/src/types";
import barDoc from "../../../engines/apartment-mix/reference/inputs/bar-25x12.json";
import slabDoc from "../../../engines/apartment-mix/reference/inputs/A40-3S.json";

export type { CoreTypeId, Shape, SupportPoint };
export { GRID, snap, coreWhy, coreToward, coreMovedTo, coreRotated, isL, APARTMENT_CLEAR } from "./cores";
export type { CorePlaceOptions, CoreFacade } from "./cores";

export type Facing = "independent" | "mirrored";
export type CoreSettings = { count: number; type: CoreTypeId; width: number; depth: number };
export type Building = {
  outline: EditOutline;
  cores: Shape[];
  columns: SupportPoint[];
  /** Columns wanted: cleared by the visitor, none are placed again until asked. */
  withColumns: boolean;
  core: CoreSettings;
  facing: Facing;
  /** Something was moved by hand since the last automatic placement. */
  handCores: number;
  handColumns: number;
  /** The preset it came from, while unchanged ("own" when drawn or changed). */
  preset: string;
  /** Why no cores could be placed (the outline too small), if so. */
  why?: string;
  /** Cores left out by the placement (no room with an apartment at each end), if any. */
  dropped?: number;
};

export const CORE_NAME: Record<CoreTypeId, string> = { "stair-wrap": "stair round lift", "twin-lift": "straight stair" };
export const CORE_TITLE: Record<CoreTypeId, string> = { "stair-wrap": "Stair wrapped round the lift, 5.00 × 6.25 m", "twin-lift": "Lift, hall and a straight stair, 5.63 × 3.13 m" };
withGerman(CORE_NAME, { "stair-wrap": "Treppe um den Aufzug", "twin-lift": "gerade Treppe" });
withGerman(CORE_TITLE, { "stair-wrap": "Treppe um den Aufzug, 5,00 × 6,25 m", "twin-lift": "Aufzug, Vorraum und gerade Treppe, 5,63 × 3,13 m" });
export const coreSize = (t: CoreTypeId) => { const c = CORE_TYPES.find((x) => x.id === t)!; return { width: c.width, depth: c.depth }; };

type P2 = { x: number; y: number };
const rect = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
/** An engine export's building (the reference inputs' form). */
export type BuildingDoc = { building: { floors?: number; contours: { id?: string; name?: string; points: P2[] }[]; cores?: { id?: string; name?: string; type?: string; points: P2[] }[]; supportPoints?: { id?: string; x: number; y: number }[] } };
const longDoc: BuildingDoc = { building: { floors: 4, contours: [{ id: "contour-1", name: "Contour 1", points: rect(-25, -6.25, 25, 6.25) }], cores: [{ id: "core-1", name: "Core 1", type: "stair-wrap", points: rect(-15, 0, -10, 6.25) }, { id: "core-2", name: "Core 2", type: "stair-wrap", points: rect(10, 0, 15, 6.25) }], supportPoints: [] } };

export type Preset = { key: string; name: string; size: string; floors: number; doc: BuildingDoc };
export const PRESETS: Preset[] = [
  { key: "bar", name: "Small bar", size: "25 × 12.5", floors: 2, doc: barDoc as unknown as BuildingDoc },
  { key: "slab", name: "Slab on columns", size: "40 × 13.75", floors: 3, doc: slabDoc as unknown as BuildingDoc },
  { key: "long", name: "Long bar", size: "50 × 12.5", floors: 4, doc: longDoc },
];
withGerman(PRESETS[0], { name: "Kleiner Riegel", size: "25 × 12,5" });
withGerman(PRESETS[1], { name: "Platte auf Stützen", size: "40 × 13,75" });
withGerman(PRESETS[2], { name: "Langer Riegel", size: "50 × 12,5" });

const facadeOutline = (pts: P2[]): EditOutline => ({ points: pts.map((p) => [p.x, p.y] as Pt), kinds: pts.map(() => "facade" as WallKind), entrance: null });
const pts = (p: P2[]) => p.map((q) => ({ x: Number(q.x), y: Number(q.y) }));

/** The shapes and columns of an engine export's building (the building half of the Mix's inputsFromExport). */
export function shapesOfDoc(doc: BuildingDoc): { contour: Shape; cores: Shape[]; columns: SupportPoint[] } {
  const c0 = doc.building.contours[0];
  return {
    contour: { id: c0.id ?? "contour-1", kind: "contour", name: c0.name ?? "Contour 1", points: pts(c0.points) },
    cores: (doc.building.cores ?? []).map((c, i) => ({
      id: c.id ?? `core-${i + 1}`, kind: "core" as const, name: c.name ?? `Core ${i + 1}`, points: pts(c.points),
      ...(CORE_TYPES.some((t) => t.id === c.type) ? { coreType: c.type as CoreTypeId } : {}),
    })),
    columns: (doc.building.supportPoints ?? []).map((p, i) => ({ id: p.id ?? `support-${i + 1}`, x: Number(p.x), y: Number(p.y) })),
  };
}

/** An L that also fits the Structure Check (within 19.375 × 59.375 m, 5 storeys): a 50 × 13.75 m bar along the top and a
 *  second leg 13.75 m wide reaching 19.375 m deep at its left end; two cores by the L rule (one at the knee, one on the
 *  other leg), the columns placed by the engine. Not in PRESETS: an app adds it to its own list. */
const L_OUTLINE: Pt[] = [[0, 0], [13.75, 0], [13.75, 5.625], [50, 5.625], [50, 19.375], [0, 19.375]];
const lDoc = (): BuildingDoc => {
  const placed = placeEditorCores(L_OUTLINE, { count: 2, type: "stair-wrap", ...coreSize("stair-wrap") });
  const cores = "cores" in placed ? placed.cores : [];
  return { building: { floors: 3, contours: [{ id: "contour-1", name: "Contour 1", points: L_OUTLINE.map(([x, y]) => ({ x, y })) }],
    cores: cores.map((c) => ({ id: c.id, name: c.name, type: c.coreType, points: c.points })),
    supportPoints: placeColumns(L_OUTLINE, cores, "independent").map((p, i) => ({ id: `support-${i + 1}`, x: p.x, y: p.y })) } };
};
let lCache: BuildingDoc | null = null;
export const L_PRESET: Preset = { key: "l", name: "L block", size: "50 × 19.38", floors: 3, get doc() { return (lCache ??= lDoc()); } };
withGerman(L_PRESET, { name: "Winkel", size: "50 × 19,38" });

/** A preset as the building to start from: its outline, its own cores and columns. */
export function buildingOf(p: Preset): Building {
  const { contour, cores, columns } = shapesOfDoc(p.doc);
  const type = (cores[0]?.coreType ?? "stair-wrap") as CoreTypeId;
  const box = cores[0] ? bboxOf(cores[0].points) : null;
  return {
    outline: facadeOutline(contour.points), cores, columns, withColumns: columns.length > 0,
    // a first core standing turned (on an L's upright leg) still has its type's width along its facade
    core: { count: cores.length || 1, type, ...(box && !(Math.abs(box.w - coreSize(type).depth) < 1e-6 && Math.abs(box.h - coreSize(type).width) < 1e-6) ? { width: box.w, depth: box.h } : coreSize(type)) },
    facing: "independent", handCores: 0, handColumns: 0, preset: p.key,
  };
}

export const bboxOf = (p: P2[]) => { const xs = p.map((q) => q.x), ys = p.map((q) => q.y); const x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }; };
const signedArea = (p: Pt[]) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; } return a / 2; };
export const outlineArea = (p: Pt[]) => Math.abs(signedArea(p));
export const outlineSize = (p: Pt[]) => { const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]); return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; };

/** Where a core's entry faces on the canvas (y down), by the engine's own rule (the side nearest the outline is the
 *  facade, the entry opposite it), so a core turned or moved by hand is drawn as the engine plans it. */
export function coreEntry(s: Shape, outline: Pt[]): "top" | "bottom" | "left" | "right" {
  const f = coreFrame(s, [contourOf(outline)]);
  if (!f) return "bottom";
  const fx = f.fv.x, fy = -f.fv.y;   // entry to facade, canvas y down
  return Math.abs(fy) >= Math.abs(fx) ? (fy > 0 ? "top" : "bottom") : (fx > 0 ? "left" : "right");
}

/** Cores placed automatically (the rules in ./cores.ts): on an L the first at the knee, the others along the legs;
 *  otherwise against the longest facade, evenly. `opts`: the Design Studio's placement (see cores.ts). The reason when
 *  they do not fit. */
export function placeCores(outline: Pt[], c: CoreSettings, opts?: CorePlaceOptions<Shape>): CoresPlacement<Shape> {
  return placeCoresRule<Shape>(outline, c, opts);
}

let colId = 0;
/** `f` with Math.random seeded by `key`: the engine spaces its columns at random, and the same building should get the
 *  same columns (no flicker while a corner is dragged, the same plan after Reset). The engine is called unchanged. */
function seeded<T>(key: string, f: () => T): T {
  let s = 0; for (let i = 0; i < key.length; i++) s = (s * 31 + key.charCodeAt(i)) % 233280;
  const r = Math.random; Math.random = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  try { return f(); } finally { Math.random = r; }
}
/** Columns placed automatically by the engine (generateSupportPoints), facing each facade or mirrored. */
export const placeColumns = (outline: Pt[], cores: Shape[], facing: Facing): SupportPoint[] =>
  seeded(JSON.stringify([outline, cores.map((c) => c.points), facing]), () => generateSupportPoints([contourOf(outline)], cores, () => `col-${++colId}`, facing));

export const contourOf = (outline: Pt[]): Shape => ({ id: "contour-1", kind: "contour", name: "Contour 1", points: outline.map((p) => ({ x: p[0], y: p[1] })) });

/** The building with a new outline or core settings: cores and columns placed again automatically. */
/** The editor's placement, the one rule for every tool (the Design Studio's, ./cores.ts with options): one apartment
 *  clear of the facade's ends and between the cores, on the long facade the cores stand on (`standing`, the cores as
 *  they are), else the one with the larger y; on an L the knee core first. The cores that do not fit are left out (last
 *  first, `dropped`); the reason when none fits. Ids and names of the standing cores are kept. */
export function placeEditorCores(outline: Pt[], c: CoreSettings, standing: readonly Shape[] = []): { cores: Shape[]; dropped: number } | { why: string } {
  if (outline.length < 3) return { why: textsIn(T).close };
  // a new core takes the first id and name not in use (a preset's cores need not be core-1 .. n)
  const ids = new Set(standing.slice(0, c.count).map((s) => s.id)), names = new Set(standing.slice(0, c.count).map((s) => s.name));
  let nextN = 1;
  const keep: Shape[] = Array.from({ length: c.count }, (_, k) => {
    if (standing[k]) return { ...standing[k], coreType: c.type };
    while (ids.has(`core-${nextN}`) || names.has(`Core ${nextN}`)) nextN++;
    const id = `core-${nextN}`, name = `Core ${nextN}`;
    ids.add(id); names.add(name);
    return { id, kind: "core" as const, name, coreType: c.type, points: [] };
  });
  const r = placeCoresRule<Shape>(outline, c, { keep, clearance: APARTMENT_CLEAR, size: { width: c.width, depth: c.depth }, leaveOut: true });
  if ("why" in r) return r;
  if (r.cores.length && !r.unchanged) return { cores: r.cores, dropped: r.dropped };
  const { w, h } = outlineSize(outline);
  if (c.depth > Math.min(w, h) - 2 * GRID) return { why: textsIn(T).deep(num(c.depth + 2 * GRID, 2)) };
  return { why: textsIn(T).long(num(c.width + 2 * APARTMENT_CLEAR, 2)) };
}

export function replace(b: Building, patch: Partial<Pick<Building, "outline" | "core" | "facing" | "withColumns">>): Building {
  const next: Building = { ...b, ...patch, preset: "own", handCores: 0, handColumns: 0, why: undefined, dropped: undefined };
  const placed = placeEditorCores(next.outline.points, next.core, b.cores);
  if ("why" in placed) return { ...next, cores: [], columns: [], why: placed.why };
  return { ...next, cores: placed.cores, dropped: placed.dropped || undefined, columns: next.withColumns ? placeColumns(next.outline.points, placed.cores, next.facing) : [] };
}

export const handId = () => `col-hand-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
/** The columns after one core changed (`before` to `after`): placed again while none was moved by hand, else the
 *  engine's own syncCoreAnchors keeps the hand-moved ones and moves only those the core carried. */
function columnsAfter(b: Building, cores: Shape[], before: Shape | null, after: Shape | null): SupportPoint[] {
  if (!b.withColumns) return [];
  if (!b.handColumns || !before || !after) return placeColumns(b.outline.points, cores, b.facing);
  return syncCoreAnchors(b.columns, [contourOf(b.outline.points)], cores, before, after, handId);
}
/** Core `j` changed to another type, in place (the engine's resizeCoreToType keeps it against its facade). */
export function setCoreType(b: Building, j: number, type: CoreTypeId): Building {
  const t = CORE_TYPES.find((x) => x.id === type)!, before = b.cores[j];
  const after: Shape = { ...before, coreType: type, points: resizeCoreToType(before, [contourOf(b.outline.points)], t) };
  const cores = b.cores.map((c, i) => (i === j ? after : c));
  return { ...b, cores, columns: columnsAfter(b, cores, before, after), core: cores.every((c) => c.coreType === type) ? { ...b.core, type, ...coreSize(type) } : b.core, handCores: b.handCores + 1, preset: "own" };
}
/** Core `j` removed (one stays). */
export function removeCore(b: Building, j: number): Building {
  if (b.cores.length <= 1) return b;
  const cores = b.cores.filter((_c, i) => i !== j);
  return { ...b, cores, columns: b.withColumns ? (b.handColumns ? b.columns : placeColumns(b.outline.points, cores, b.facing)) : [], core: { ...b.core, count: cores.length }, handCores: b.handCores + 1, preset: "own" };
}
/** The columns after core `j` was moved by hand from `before`: the engine's syncCoreAnchors moves those it carried. */
export function coreMoved(b: Building, j: number, before: Shape): Building {
  const after = b.cores[j];
  const columns = b.columns.length ? syncCoreAnchors(b.columns, [contourOf(b.outline.points)], b.cores, before, after, handId) : b.columns;
  return { ...b, columns, handCores: b.handCores + 1, preset: "own" };
}

/** Core `j` turned by 90° (the rule in ./cores.ts, coreRotated), the columns following it, or the reason
 *  it cannot turn. */
export function rotateCore(b: Building, j: number): { building: Building } | { why: string } {
  const before = b.cores[j], turned = coreRotated(b.outline.points, b.cores, j);
  if ("why" in turned) return turned;
  const after: Shape = { ...before, points: turned.points }, cores = b.cores.map((c, i) => (i === j ? after : c));
  return { building: { ...b, cores, columns: columnsAfter(b, cores, before, after), handCores: b.handCores + 1, preset: "own" } };
}

/** What an app's engine can take (the Structure Check: 1 to 5 storeys, an envelope within 19.375 x 59.375 m). */
export type BuildingLimits = {
  /** The most floors the app's engine takes (the floor stepper's maximum). */
  maxFloors?: number;
  /** The largest envelope [short, long] in metres, either way round. */
  maxSize?: [number, number];
  /** Words for an envelope over maxSize (default "Too large for the structure model"). */
  tooLarge?: string;
};

/** The reason the building cannot be used yet, or null. */
export function blockedWhy(b: Building, drawing: boolean, limits?: BuildingLimits): string | null {
  const t = textsIn(T);
  if (drawing || b.outline.points.length < 4) return t.close;
  if (limits?.maxSize) {
    const { w, h } = outlineSize(b.outline.points), [s, l] = [...limits.maxSize].sort((x, y) => x - y);
    if (Math.min(w, h) > s + 1e-6 || Math.max(w, h) > l + 1e-6) return t.atMost(limits.tooLarge ?? t.tooLarge, s, l);
  }
  if (b.why) return b.why;
  if (!b.cores.length) return t.placeCore;
  return null;
}

// ---- the floors on the canvas: metres with y down (the engine's y up turned); floor 1 at the building's own place,
// floors 2, 3 ... below it with a gap, as the studio stacks them
export const FLOOR_GAP = 6;
export const fl = (p: P2): Pt => [p.x, -p.y];
export const boxOf = (p: Pt[]) => { const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; };
/** The canvas offset (y, metres) of floor `i` (0 = floor 1, on top; the next ones below), `h` the outline's depth. */
export const floorDy = (i: number, h: number) => i * (h + FLOOR_GAP);
/** The bounds of `floors` stacked floors over the outline, in canvas metres. */
export function stackBounds(outline: Pt[], floors: number) {
  const b = boxOf(outline.map((p) => [p[0], -p[1]] as Pt));
  return { x0: b.x, y0: b.y - 2, x1: b.x + b.w, y1: b.y + b.h + floorDy(floors - 1, b.h) + 2 };
}
