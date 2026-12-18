// The building placed from parameters, in a chain (IN93, H328 package P; docs/integration/EDIT_LAYERS_proposal.md (c)):
// using a building places the outline from the roof with its offset, the grid inside it (automatic, not a layer: it is
// the plan's 0.625 m grid, centred on the roof when the building is picked, R33), the cores and the supports. Three
// layers carry parameters, stored with the building inputs (`params`): the Outline its offset (grid steps further in
// than the first grid line inside the roof, 0 = that line), the Cores how many, the Supports their largest span (IN134:
// one placement, by spacing; the independent/mirrored mode stored before is ignored). A project from before the
// parameters reads with today's values (`paramsOf`: the first grid line, the cores as they are, 6.25 m).
//
// Every core, support and outline corner records whether it was placed from the parameters or adjusted by hand (`by`:
// "auto" | "hand"; the outline's corners in `cornersBy`, one per point). A parameter change places its own layer again
// (its hand adjustments go; one Ctrl+Z brings them back, as the change is one step of the one undo) and then the layers
// after it, which keep the hand adjustments that still fit (IN93, the provisional default of question 5): a core that
// stays wholly inside the outline on one of its sides and clear of its ends (`coreFits`), a support that stays on the
// facade and outside every core; the rest is placed again. No React here.
import { CORE_TYPES, GRID_STEP } from "../building/her";
import type { CoreTypeId, Point2D, Shape, SupportPoint } from "../building/her";
import type { BuildingInputs } from "../building/model";
import { coreFits, placeCores } from "./cores";
import { SPAN_MAX, SPAN_MIN, handSupportsThatFit, placeSupportsKeeping } from "./supportsSpaced";
import { setbackProposal } from "./plan";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { BRIEF } from "../texts/brief";
import { FRAME } from "../texts/frame";

export type Layer = "outline" | "cores" | "supports";
export const LAYERS: readonly Layer[] = ["outline", "cores", "supports"];
export const LAYER_NAME: Readonly<Record<Layer, string>> = {      // in the language shown when a name is read (texts/frame.ts, the sections' names)
  get outline() { return textsIn(FRAME).sectionName("outline"); },
  get cores() { return textsIn(FRAME).sectionName("cores"); },
  get supports() { return textsIn(FRAME).sectionName("supports"); },
};
export type By = "auto" | "hand";
export type LayerParams = {
  /** grid steps further in than the first grid line inside the roof (0: that line) */
  offset: number;
  /** how many cores */
  cores: number;
  /** IN134: the largest span only (the independent/mirrored mode of old projects is ignored) */
  supports: { span: number };
  /** IN103: the size of the cores placed, along the facade (width) and into the building (depth) */
  coreSize: { width: number; depth: number };
  /** IN133: her core type the cores are placed as ("stair-wrap" or "twin-lift"); picking one sets `coreSize` to its size */
  coreType: CoreTypeId;
};
export { SPAN_MAX, SPAN_MIN };
export const OFFSET_MAX = 8;
export const CORES_MAX = 6;
/** IN103: the core sizes the Cores layer offers, on the grid; the default is the size placement used before IN103: the
 *  first core's type (her CORE_TYPES; "stair-wrap", 5.00 x 6.25 m, for a core without one). */
export const CORE_SIZE_MIN = 4 * GRID_STEP;
export const CORE_SIZE_MAX = 16 * GRID_STEP;
export function defaultCoreSize(shapes: readonly Shape[]): { width: number; depth: number } {
  return coreTypeSize(defaultCoreType(shapes));
}
/** IN133: her core type's width and depth (her CORE_TYPES; the first, stair-wrap, for an unknown id). */
export function coreTypeSize(id: CoreTypeId | string | undefined): { width: number; depth: number } {
  const t = CORE_TYPES.find((x) => x.id === id) ?? CORE_TYPES[0];
  return { width: t.width, depth: t.depth };
}
const isCoreType = (v: unknown): v is CoreTypeId => CORE_TYPES.some((t) => t.id === v);
/** IN133: the core type of a project from before the parameter: its first core's, else stair-wrap (her first type). */
export function defaultCoreType(shapes: readonly Shape[]): CoreTypeId {
  const k = shapes.find((s) => s.kind === "core");
  return isCoreType(k?.coreType) ? k!.coreType! : "stair-wrap";
}
const snapSize = (v: number) => Math.min(CORE_SIZE_MAX, Math.max(CORE_SIZE_MIN, Math.round(v / GRID_STEP) * GRID_STEP));

type ByShape = Shape & { by?: By; cornersBy?: By[] };
type BySupport = SupportPoint & { by?: By };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const snapSpan = (v: number) => clamp(Math.round(v / GRID_STEP) * GRID_STEP, SPAN_MIN, SPAN_MAX);

/** The parameters stored with the building, else today's values. */
export function paramsOf(b: Pick<BuildingInputs, "shapes"> & { params?: Partial<LayerParams> }): LayerParams {
  const p = b.params ?? {};
  const cores = b.shapes.filter((s) => s.kind === "core").length;
  const sp = (p.supports ?? {}) as Partial<LayerParams["supports"]>;
  return {
    offset: typeof p.offset === "number" && Number.isFinite(p.offset) ? clamp(Math.round(p.offset), 0, OFFSET_MAX) : 0,
    cores: typeof p.cores === "number" && Number.isFinite(p.cores) ? clamp(Math.round(p.cores), 0, CORES_MAX) : cores,
    supports: { span: typeof sp.span === "number" && Number.isFinite(sp.span) ? snapSpan(sp.span) : SPAN_MAX },
    coreType: isCoreType(p.coreType) ? p.coreType : defaultCoreType(b.shapes),
    coreSize: (() => {
      // a project from before IN103: the size of its type
      const d = coreTypeSize(isCoreType(p.coreType) ? p.coreType : defaultCoreType(b.shapes));
      const z = (p.coreSize ?? {}) as Partial<LayerParams["coreSize"]>;
      const ok = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
      return { width: ok(z.width) ? snapSize(z.width) : d.width, depth: ok(z.depth) ? snapSize(z.depth) : d.depth };
    })(),
  };
}

export const byOf = (x: { by?: By } | undefined | null): By => (x?.by === "hand" ? "hand" : "auto");

/** How many elements of a layer were adjusted by hand: the outline's corners, the cores, the supports. */
export function handCount(b: BuildingInputs, layer: Layer): number {
  if (layer === "supports") return (b.supportPoints as BySupport[]).filter((p) => p.by === "hand").length;
  if (layer === "cores") return (b.shapes as ByShape[]).filter((s) => s.kind === "core" && s.by === "hand").length;
  return (b.shapes as ByShape[]).filter((s) => s.kind === "contour").reduce((n, s) => n + (s.cornersBy ?? []).filter((x) => x === "hand").length, 0);
}

/** The layer an element of the plan belongs to (a contour, a core, a support id). */
export function layerOf(b: BuildingInputs, id: string): Layer | null {
  const s = b.shapes.find((x) => x.id === id);
  if (s) return s.kind === "contour" ? "outline" : "cores";
  return b.supportPoints.some((p) => p.id === id) ? "supports" : null;
}

// ── marking hand adjustments (useBuilding calls these on every edit on the plan) ──

/** A shape after a hand edit: a core `by: "hand"`; an outline's moved corners "hand" (all of them when the number of
 *  corners changed). */
export function markShape(before: Shape | null, after: Shape): Shape {
  if (after.kind === "core") return { ...after, by: "hand" } as ByShape;
  const was = before as ByShape | null;
  if (!was || was.points.length !== after.points.length) return { ...after, cornersBy: after.points.map(() => "hand" as By) } as ByShape;
  const prev = was.cornersBy ?? was.points.map(() => "auto" as By);
  const cornersBy = after.points.map((p, i) => (Math.abs(p.x - was.points[i].x) > 1e-9 || Math.abs(p.y - was.points[i].y) > 1e-9 ? "hand" : prev[i] ?? "auto"));
  return { ...after, cornersBy } as ByShape;
}
export const markSupport = (p: SupportPoint): SupportPoint => ({ ...p, by: "hand" }) as BySupport;

// ── the chain ──

export type Placed = { building: BuildingInputs; words: string; dropped: { cores: number; supports: number } };

let counter = 0;
const defaultId = (p: string) => `${p}-${Date.now().toString(36)}c${(++counter).toString(36)}`;

const autoShape = (s: Shape): Shape => {
  const { by: _b, cornersBy: _c, ...rest } = s as ByShape;
  return rest;
};

/** The cores to place for `n`: the ones there are (the first `n`), more as copies of the last one (or of her first
 *  core type when there is none), all from the parameters. */
function coresFor(cores: readonly Shape[], n: number, nextId: (p: string) => string, type: CoreTypeId): Shape[] {
  // IN133: every core placed from the parameters is of the layer's type
  const out = cores.slice(0, n).map((c) => ({ ...autoShape(c), coreType: type }));
  while (out.length < n) {
    const last = out[out.length - 1] ?? cores[cores.length - 1];
    const k = out.length + 1;
    const pts = last ? last.points.map((q) => ({ ...q })) : [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 6.25 }, { x: 0, y: 6.25 }];
    out.push({ id: nextId("core"), kind: "core", name: `Core ${k}`, points: pts, coreType: type });
  }
  return out.map((c, i) => ({ ...c, name: `Core ${i + 1}` }));
}

const boxOf = (pts: readonly Point2D[]) => ({ x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), y1: Math.max(...pts.map((p) => p.y)) });
const overlaps = (a: Shape, b: Shape, gap = 0) => {
  const p = boxOf(a.points), q = boxOf(b.points);
  return p.x0 < q.x1 + gap - 1e-6 && q.x0 < p.x1 + gap - 1e-6 && p.y0 < q.y1 + gap - 1e-6 && q.y0 < p.y1 + gap - 1e-6;
};
/** The supports placed from the parameters by spacing (IN134, `site/supportsSpaced.ts`), keeping `keep` (hand supports
 *  that still fit): the placed ones within two grid steps of a kept one are left out, then the stretches over the span
 *  cut evenly. */
function placeSupports(b: BuildingInputs, prm: LayerParams, keep: readonly SupportPoint[], nextId: (p: string) => string): SupportPoint[] {
  return placeSupportsKeeping(b, keep, prm.supports.span, () => nextId("support"));
}

/** Place `from` and the layers after it from the parameters `params` (default: the building's own, `paramsOf`), which
 *  are stored with the building. `from` itself is placed wholly from its parameters; a later layer keeps its hand
 *  adjustments that still fit. Without a site the outline stays as it is (it was drawn by hand); without an outline
 *  nothing is placed. */
export function placeChain(b0: BuildingInputs, from: Layer, opts: { params?: LayerParams; nextId?: (p: string) => string } = {}): Placed {
  const nextId = opts.nextId ?? defaultId;
  const prm = opts.params ?? paramsOf(b0);
  let b: BuildingInputs = { ...b0, params: prm };
  const words: string[] = [];
  const dropped = { cores: 0, supports: 0 };
  const at = LAYERS.indexOf(from);
  // 1. the outline
  if (at <= 0 && b.site) {
    const ring = setbackProposal(b.site.roof, GRID_STEP, prm.offset);
    if (ring) {
      const old = b.shapes.find((s) => s.kind === "contour");
      const contour: Shape = { id: old?.id ?? nextId("contour"), kind: "contour", name: "Contour 1", points: ring.map(([x, y]) => ({ x, y })) };
      b = { ...b, shapes: [contour, ...b.shapes.filter((s) => s.kind !== "contour")] };
    } else words.push(textsIn(BRIEF).noGridCell);
  }
  const outline = b.shapes.filter((s) => s.kind === "contour").sort((p, q) => q.points.length - p.points.length)[0] ?? null;
  if (!outline) return { building: b, words: words.join("; "), dropped };
  // 2. the cores: placed from the parameters; after a change of the outline the hand ones that still fit stay
  if (at <= 1) {
    const cores = b.shapes.filter((s) => s.kind === "core") as ByShape[];
    const kept = at === 1 ? [] : cores.filter((c) => c.by === "hand" && coreFits(c, outline.points));
    const auto = coresFor(cores.filter((c) => !kept.includes(c)), Math.max(0, prm.cores - kept.length), nextId, prm.coreType);
    // IN103: at the size the Cores layer sets
    const placed = auto.length ? placeCores({ ...b, shapes: [outline, ...auto], supportPoints: [] }, { size: prm.coreSize }) : null;
    // only the cores placeCores placed: when none fits (no facade, or no room with an apartment at each end) it hands
    // back the building as it was, and the cores would stay at their old places, outside a new outline (H328b, IN100:
    // Damerowstrasse 4 picked after Stiftsweg 14 kept the core 8 m beyond the outline)
    let mine = placed && placed.placed > 0 ? placed.building.shapes.filter((s) => s.kind === "core") : [];
    const clash = mine.filter((c) => kept.some((k) => overlaps(c, k, 0)));
    mine = mine.filter((c) => !clash.includes(c));
    dropped.cores = auto.length - mine.length;
    const others = b.shapes.filter((s) => s.kind !== "core");
    b = { ...b, shapes: [...others, ...kept, ...mine.map(autoShape)] };
    if (dropped.cores) words.push(textsIn(BRIEF).coresNoRoom(dropped.cores));
    if (kept.length) words.push(textsIn(BRIEF).coresKept(kept.length));
  }
  // 3. the supports: placed from the parameters; after a change of the outline or the cores the hand ones that still
  // fit (on the facade, outside every core) stay
  const keep = at === 2 ? [] : handSupportsThatFit(b);
  const lost = at === 2 ? 0 : (b.supportPoints as BySupport[]).filter((p) => p.by === "hand").length - keep.length;
  // as before IN134: placed once there is a core (an outline alone carries no work, site/apply.ts workOn)
  if (b.shapes.some((s) => s.kind === "core")) b = { ...b, supportPoints: placeSupports(b, prm, keep, nextId) };
  else b = { ...b, supportPoints: keep.slice() };
  dropped.supports = lost;
  if (keep.length) words.push(textsIn(BRIEF).supportsKept(keep.length));
  if (lost) words.push(textsIn(BRIEF).supportsLost(lost));
  return { building: b, words: words.join("; "), dropped };
}

/** Which layer a change of the parameters places first: the first one whose parameters differ. */
export function firstChanged(a: LayerParams, b: LayerParams): Layer | null {
  if (a.offset !== b.offset) return "outline";
  if (a.cores !== b.cores || a.coreType !== b.coreType || Math.abs(a.coreSize.width - b.coreSize.width) > 1e-9 || Math.abs(a.coreSize.depth - b.coreSize.depth) > 1e-9) return "cores";
  if (Math.abs(a.supports.span - b.supports.span) > 1e-9) return "supports";
  return null;
}

/** A change of the parameters (`patch`), as one change of the building: stored, and the layer it belongs to placed again
 *  with the ones after it. Unchanged (the same object) when nothing differs. */
export function withParams(b: BuildingInputs, patch: Partial<Omit<LayerParams, "supports">> & { supports?: Partial<LayerParams["supports"]> }, nextId?: (p: string) => string): Placed {
  const was = paramsOf(b);
  // IN133: picking a core type sets the cores' width and depth to its size (unless the patch sets a size itself)
  const sized = patch.coreType && patch.coreType !== was.coreType && !patch.coreSize ? { ...patch, coreSize: coreTypeSize(patch.coreType) } : patch;
  const prm: LayerParams = paramsOf({ shapes: b.shapes, params: { ...was, ...sized, supports: { ...was.supports, ...(patch.supports ?? {}) } } as LayerParams });
  const from = firstChanged(was, prm);
  if (!from) return { building: b, words: "", dropped: { cores: 0, supports: 0 } };
  return placeChain(b, from, { params: prm, nextId });
}

/** The parameters after a core was deleted on the plan (IN93: Delete removes one, the count follows). */
export function afterCoreDeleted(b: BuildingInputs): BuildingInputs {
  const n = b.shapes.filter((s) => s.kind === "core").length;
  return { ...b, params: { ...paramsOf(b), cores: n } };
}
