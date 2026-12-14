// The building's layers on the plan (IN93, H328 package D; the target layout):
// three layers, Outline, Cores and Supports, each opened by its row in the Building tab or by a click on its element on
// the plan, drawn in orange over whatever step the canvas shows (Floor, Apartments, Walls) and edited there; the others
// stay locked; Esc closes it. No React here: the words of a layer's row (`layerRow`), which dimensions the plan shows in
// which state (`dimsShown`, one set per object), the edits of the outline on the plan (`edgeDrag`, `cornerDrag`, `addCorner`, `removeCorner`, H365), and
// what a change of a layer does to the design today (`changeWords`: the supports keep it, IN94 package A; an outline or
// core change starts a new version with the later steps empty, until packages B and C).
import type { Point2D } from "../building/her";
import { GRID_STEP } from "../building/her";
import type { BuildingInputs } from "../building/model";
import type { Layer } from "../site/chain";
import { handCount, paramsOf } from "../site/chain";
import { placementWord } from "../site/cores";
import { dimText } from "./dims";

export type { Layer } from "../site/chain";

// ── which dimensions show (2026-12-04: "we get the dimensions here twice"): one set per object ──

/** What is being dragged on the plan in an open layer. */
export type LayerDrag = "edge" | "corner" | "core" | "core-size" | "core-new" | "support" | null;

export type DimsShown = {
  /** the roof's width and length, orange, outside, top and left (site/RoofGuide.tsx) */
  roof: boolean;
  /** the outline's overall length and depth as dimension lines, bottom and right, in the architect's numbers (9.37⁵) */
  outline: boolean;
  /** where the roof's depth stands: left (the outline's stands right, ui/PlanMarks.tsx `overallDimLines`) */
  roofDepthSide: -1 | 1;
  /** the outline's edge lengths beside its edges: only while an edge of the open Outline layer is dragged */
  edgeLabels: boolean;
  /** each core's width and depth: only while the Cores layer is open */
  coreSizes: boolean;
};

/** Which dimensions the plan shows: the roof's and the outline's always (one set each, on opposite sides), the edges'
 *  only while one is dragged in the Outline layer, the cores' sizes only in the Cores layer. Her canvas's own edge
 *  labels and core sizes are never shown (styles/studio.css `.sn-own-dims`); this layer draws its own. */
export function dimsShown(s: { layer: Layer | null; drag: LayerDrag }): DimsShown {
  return { roof: true, outline: true, roofDepthSide: -1, edgeLabels: s.layer === "outline" && s.drag === "edge", coreSizes: s.layer === "cores" };
}

// ── the rows of the Building tab ──

export type LayerFacts = {
  /** a floor plan is in use (Floor has run) */
  hasSubdivision: boolean;
  /** the supports over the largest span apart (red) */
  red: number;
  /** the next version's id, for the words of a change that starts one ("B6") */
  nextVersion: string | null;
};

export type LayerRow = {
  /** the closed row's value ("31.25 x 11.87⁵ m · offset to the first grid line") */
  value: string;
  /** "2 adjusted by hand", or "" */
  hand: string;
  /** what a change of this layer does to the design now, said before the edit; "" when nothing is made yet */
  change: string;
  /** the change keeps the design (the supports, IN94) or starts the later steps again (the outline, the cores, today) */
  keeps: boolean;
  /** the layer is set (placed): a tick in the row as on the step bar, else an empty ring (IN100) */
  set: boolean;
};

const box = (pts: readonly Point2D[]) => ({ x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)) });

/** The words of a change of a layer, before it is made: the supports keep the floor plan, the apartments and their
 *  interiors (IN94, package A); an outline or a core change starts a new version of the building with Floor,
 *  Apartments and Walls to make again (today's rule, H300, until packages B and C). Nothing to say without a floor plan. */
export function changeWords(layer: Layer, f: Pick<LayerFacts, "hasSubdivision" | "nextVersion">): { change: string; keeps: boolean } {
  if (!f.hasSubdivision) return { change: "", keeps: true };
  if (layer === "supports") return { change: "A change keeps the floor plan, the apartments and their interiors; the numbers are computed again.", keeps: true };
  const v = f.nextVersion ? `building ${f.nextVersion}` : "a new version of the building";
  return { change: `A change here starts ${v}: Floor, Apartments and Walls are made again on it (the design in use stays in Variants).`, keeps: false };
}

/** A layer's row in the Building tab: its value when closed, its hand adjustments, what a change does. */
export function layerRow(layer: Layer, b: BuildingInputs, f: LayerFacts): LayerRow {
  const p = paramsOf(b);
  const n = handCount(b, layer);
  const hand = n ? `${n} adjusted by hand` : "";
  const ch = changeWords(layer, f);
  if (layer === "outline") {
    const pts = b.shapes.filter((s) => s.kind === "contour").flatMap((s) => s.points);
    if (!pts.length) return { value: "not placed yet", hand, ...ch, set: false };
    const q = box(pts);
    const off = p.offset === 0 ? "offset to the first grid line" : `offset ${p.offset} grid ${p.offset === 1 ? "step" : "steps"} in`;
    return { value: `${dimText(q.x1 - q.x0)} x ${dimText(q.y1 - q.y0)} m · ${off}`, hand, ...ch, set: true };
  }
  if (layer === "cores") {
    const k = b.shapes.filter((s) => s.kind === "core").length;
    // the number placed, and the number asked for when they differ (one found no room, or was removed by hand)
    const of = k !== p.cores ? ` of ${p.cores}` : "";
    return { value: k ? `${k}${of} · ${placementWord(b)}` : p.cores ? `none of ${p.cores} placed` : "none yet", hand, ...ch, set: k > 0 };
  }
  const k = b.supportPoints.length;
  return { value: k ? `${k}${f.red ? ` · ${f.red} too far apart` : ""} · max. span ${dimText(p.supports.span)} m` : "none yet", hand, ...ch, set: k > 0 };
}

// ── Esc ──

/** Esc in an open layer: it clears the layer's selection first, then closes the layer; nothing while typing. */
export function layerEsc(f: { layer: Layer | null; selected: boolean; typing: boolean }): "clear" | "close" | null {
  if (!f.layer || f.typing) return null;
  return f.selected ? "clear" : "close";
}

// ── Q1 (T033, 2026-12-10): place again, leave a layer the way it is entered ──

/** Whether a layer's section offers "Place from the settings". Q1 on: every placed layer (the architect: "would be good to have
 *  some simple UI element for each step to regenerate"; the Supports had none while nothing was moved by hand); off
 *  (version 53): only a layer with hand adjustments. */
export function placeOffered(f: { hand: string; off: boolean; q1: boolean }): boolean {
  return f.q1 ? !f.off : !!f.hand;
}

/** A click in a layer's section of the Building tab: it opens the layer (anywhere in a closed section, its controls
 *  too, as in version 53); Q1 on, a click on the open section outside its controls leaves it again, as Esc does (a step
 *  is left the way it is entered). Its title button toggles by itself and is not asked here. */
export function sectionClick(f: { active: boolean; off: boolean; control: boolean; q1: boolean }): "open" | "close" | null {
  if (f.off) return null;
  if (!f.active) return "open";
  return f.q1 && !f.control ? "close" : null;
}

/** Whether leaving a layer releases what showed it (Q1 on): the building's selection on the plan and the keyboard focus
 *  inside the layer's section (version 53 kept the title's focus ring after Esc, in the accent colour of the open
 *  layer: the outline looked selected still). Off: nothing. */
export function leaveReleases(f: { was: boolean; now: boolean; q1: boolean }): boolean {
  return f.q1 && f.was && !f.now;
}

// ── editing the outline on the plan (its corners and edges on the 0.625 m grid) ──

const snap = (v: number) => Math.round(v / GRID_STEP) * GRID_STEP;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

// H365 (2026-12-09, building B12: "aligning two lines does not work, it might be good to be able add control
// point by double clicking on existing line and removing them by double clicking on them"). Lining an edge up with a
// parallel one leaves the short edge between them with no length; before H365 such a move was refused and the edge
// snapped back. Now every edit of the outline (a drag of an edge or a corner, a corner added or removed) is tidied
// (`tidy`): corners that fall together merge, and a corner the edit leaves on a straight line between its neighbours
// (or at the tip of a fold-back of no width) is dropped; only an outline of no area, one that crosses itself or one
// turned inside out is refused, in words (`OutlineEdit.why`). Corners an edit did not touch stay, so a corner added by
// a double-click on a straight edge is kept until it is used.

/** An edit of the outline: the new corners, or why it is refused (the outline then stays as it was). */
export type OutlineEdit = { points: Point2D[]; why?: undefined } | { points?: undefined; why: string };

/** The end of a refusal's words: nothing changed. A drag let go there keeps its last allowed outline instead and says so. */
export const OUTLINE_KEPT = "the outline stays as it was";
const keep = OUTLINE_KEPT;
const P = (x: number, y: number): Point2D => ({ x, y });
const same = (a: Point2D, b: Point2D) => near(a.x, b.x) && near(a.y, b.y);
const hor = (a: Point2D, b: Point2D) => near(a.y, b.y);
const ver = (a: Point2D, b: Point2D) => near(a.x, b.x);

/** Twice the signed area (the sign is the outline's turning sense). */
function area2(pts: readonly Point2D[]): number {
  let s = 0;
  for (let k = 0; k < pts.length; k++) {
    const a = pts[k], b = pts[(k + 1) % pts.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s;
}

/** b on the line through a and c: "straight" when it lies between them, "fold" when the outline turns back at b (a
 *  spike of no width), null when b is a real corner. */
function onLine(a: Point2D, b: Point2D, c: Point2D): "straight" | "fold" | null {
  const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
  const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
  if (Math.abs(ux * vy - uy * vx) > 1e-6 * Math.max(1, lu * lv)) return null;
  return ux * vx + uy * vy >= 0 ? "straight" : "fold";
}

/** The outline cleaned after an edit: corners that fall together merge (into one, touched when either was), a corner
 *  at the tip of a fold-back of no width goes, and a touched corner on a straight line between its neighbours goes.
 *  Untouched corners on a straight line stay (a corner added by a double-click and not used yet). */
function tidy(pts: readonly Point2D[], touched: readonly boolean[]): Point2D[] {
  const p = pts.map((q) => ({ ...q }));
  const t = [...touched];
  for (let changed = true; changed && p.length >= 3; ) {
    changed = false;
    for (let k = 0; k < p.length && p.length >= 3; k++) {
      const n = p.length, j = (k + 1) % n;
      if (same(p[k], p[j])) {
        t[k] = t[k] || t[j];
        p.splice(j, 1);
        t.splice(j, 1);
        changed = true;
        break;
      }
      const a = p[(k - 1 + n) % n], c = p[j];
      const line = onLine(a, p[k], c);
      if (line === "fold" || (line === "straight" && t[k])) {
        p.splice(k, 1);
        t.splice(k, 1);
        changed = true;
        break;
      }
    }
  }
  return p;
}

/** Whether the segments ab and cd meet (crossing, touching or overlapping). */
function meet(a: Point2D, b: Point2D, c: Point2D, d: Point2D): boolean {
  const o = (p: Point2D, q: Point2D, r: Point2D) => {
    const v = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    return Math.abs(v) < 1e-9 ? 0 : Math.sign(v);
  };
  const on = (p: Point2D, q: Point2D, r: Point2D) => Math.min(p.x, q.x) - 1e-9 <= r.x && r.x <= Math.max(p.x, q.x) + 1e-9 && Math.min(p.y, q.y) - 1e-9 <= r.y && r.y <= Math.max(p.y, q.y) + 1e-9;
  const o1 = o(a, b, c), o2 = o(a, b, d), o3 = o(c, d, a), o4 = o(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  return (o1 === 0 && on(a, b, c)) || (o2 === 0 && on(a, b, d)) || (o3 === 0 && on(c, d, a)) || (o4 === 0 && on(c, d, b));
}

/** The outline crosses or touches itself: two edges that are not neighbours meet. */
export function selfCrossing(pts: readonly Point2D[]): boolean {
  const n = pts.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (meet(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
    }
  return false;
}

/** The tidied result of an edit of `before`, or why it is refused. */
function settle(before: readonly Point2D[], out: readonly Point2D[], touched: readonly boolean[], what: string): OutlineEdit {
  const pts = tidy(out, touched);
  const a = area2(pts);
  if (pts.length < 3 || Math.abs(a) < 1e-6) return { why: `${what} leaves no floor: ${keep}` };
  if (Math.sign(a) !== Math.sign(area2(before))) return { why: `${what} turns the outline inside out: ${keep}` };
  if (selfCrossing(pts)) return { why: `${what} makes the outline cross itself: ${keep}` };
  return { points: pts };
}

/** The outline with its edge `i` (from point i to point i+1) moved across itself to pass through `to`, on the grid; an
 *  axis-parallel edge keeps its direction, and its neighbours stretch with it. A neighbour on the same straight line
 *  (the edge was split by a corner added with a double-click) does not slope: the corner between them stays where it
 *  is and a step is made there. A sloping neighbour follows the moved corner (as before H365). Then tidied: an edge
 *  lined up with a parallel one takes the short edge between them away (the architect's B12). A sloping edge is not dragged. */
export function edgeDrag(points: readonly Point2D[], i: number, to: Point2D): OutlineEdit {
  const n = points.length;
  if (n < 3) return { why: `No outline to edit: ${keep}` };
  const ia = i % n, ib = (i + 1) % n;
  const a = points[ia], b = points[ib];
  const horizontal = hor(a, b), vertical = ver(a, b);
  if (!horizontal && !vertical) return { why: "A sloping edge is not dragged: drag one of its corners" };
  const moved = (p: Point2D): Point2D => (horizontal ? { ...p, y: snap(to.y) } : { ...p, x: snap(to.x) });
  // the neighbour edge p-q lies on the dragged edge's line
  const along = (p: Point2D, q: Point2D) => (horizontal ? hor(p, q) : ver(p, q));
  const out: Point2D[] = [], touched: boolean[] = [];
  const put = (p: Point2D, t: boolean) => {
    out.push({ ...p });
    touched.push(t);
  };
  for (let k = 0; k < n; k++) {
    const p = points[k];
    if (k === ia) {
      if (along(points[(ia - 1 + n) % n], a)) put(a, true); // the step's corner stays
      put(moved(a), true);
    } else if (k === ib) {
      put(moved(b), true);
      if (along(b, points[(ib + 1) % n])) put(b, true);
    } else put(p, false);
  }
  return settle(points, out, touched, "That move");
}

/** The outline with its corner `i` moved to `to`, on the grid; the two edges at the corner keep their directions (a
 *  neighbour joined by a horizontal edge shares the new y, by a vertical edge the new x; a neighbour on a straight line
 *  with its own next edge stays, and a step is made there instead, as for an edge). A corner on a straight line (added
 *  with a double-click) slides along that line. Then tidied, as an edge's drag. */
export function cornerDrag(points: readonly Point2D[], i: number, to: Point2D): OutlineEdit {
  const n = points.length;
  if (n < 3) return { why: `No outline to edit: ${keep}` };
  const ip = (i - 1 + n) % n, inx = (i + 1) % n;
  const p = points[i], prev = points[ip], next = points[inx];
  const x = snap(to.x), y = snap(to.y);
  const line = onLine(prev, p, next);
  if (line === "straight") {
    const out = points.map((q) => ({ ...q }));
    out[i] = hor(prev, p) ? { ...p, x } : ver(prev, p) ? { ...p, y } : p;
    return settle(points, out, points.map(() => false), "That move");
  }
  const np = P(x, y);
  // a neighbour q (joined to p by the edge p-q) moved to the new corner's line, or a step added beside it
  const follow = (q: Point2D, other: Point2D): { q: Point2D; step: Point2D | null } => {
    if (hor(q, p)) return hor(q, other) ? { q, step: P(q.x, y) } : { q: { ...q, y }, step: null };
    if (ver(q, p)) return ver(q, other) ? { q, step: P(x, q.y) } : { q: { ...q, x }, step: null };
    return { q, step: null }; // a sloping edge: the neighbour stays, the edge turns
  };
  const fp = follow(prev, points[(ip - 1 + n) % n]);
  const fn = follow(next, points[(inx + 1) % n]);
  const out: Point2D[] = [], touched: boolean[] = [];
  const put = (q: Point2D, t: boolean) => {
    out.push({ ...q });
    touched.push(t);
  };
  for (let k = 0; k < n; k++) {
    if (k === ip) {
      put(fp.q, !same(fp.q, prev));
      if (fp.step) put(fp.step, true);
    } else if (k === i) put(np, true);
    else if (k === inx) {
      if (fn.step) put(fn.step, true);
      put(fn.q, !same(fn.q, next));
    } else put(points[k], false);
  }
  return settle(points, out, touched, "That move");
}

/** A corner added on edge `i` (from point i to point i+1) where it was double-clicked: on an axis-parallel edge at the
 *  nearest grid point along it, on a sloping edge at the nearest point of the edge. It changes no shape (it stands on a
 *  straight line); dragging one of its two edges then makes a step there (`edgeDrag`). */
export function addCorner(points: readonly Point2D[], i: number, at: Point2D): OutlineEdit {
  const n = points.length;
  if (n < 3) return { why: `No outline to edit: ${keep}` };
  const a = points[i % n], b = points[(i + 1) % n];
  let q: Point2D;
  if (hor(a, b)) q = P(snap(at.x), a.y);
  else if (ver(a, b)) q = P(a.x, snap(at.y));
  else {
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / (dx * dx + dy * dy)));
    q = P(r4(a.x + t * dx), r4(a.y + t * dy));
  }
  // strictly inside the edge, not on one of its corners
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const s = ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / (len * len);
  if (!(s * len > 1e-6 && (1 - s) * len > 1e-6)) return { why: `Too close to a corner to add one (corners stand on the ${GRID_STEP} m grid): double-click further along the edge` };
  const out = points.map((p) => ({ ...p }));
  out.splice(i % n + 1, 0, q);
  return { points: out };
}

/** The outline with corner `i` removed. A corner on a straight line, or at a sloping edge, simply goes (its neighbours
 *  are joined). A corner of two axis-parallel edges would leave a sloping edge that way; so the rule (H365): the corner
 *  goes across to the far corner of the rectangle it spans with its two neighbours, and the neighbours, then on a
 *  straight line or folded back, fall away. So a step is taken out and the edges either side meet: the outer corner of
 *  a step pulls the long edge in to line up with the short one (B12's lower left), the inner corner pushes the short
 *  edge out; on a bump of the outline, a corner of the bump takes the bump away. Refused, in words, when that leaves no
 *  floor (a rectangle has no corner to spare), crosses the outline or turns it inside out. */
export function removeCorner(points: readonly Point2D[], i: number): OutlineEdit {
  const n = points.length;
  if (n <= 3) return { why: `An outline needs three corners at least: ${keep}` };
  const ip = (i - 1 + n) % n, inx = (i + 1) % n;
  const p = points[i], prev = points[ip], next = points[inx];
  const square = (hor(prev, p) && ver(p, next)) || (ver(prev, p) && hor(p, next));
  if (!square || onLine(prev, p, next)) {
    const out = points.filter((_, k) => k !== i);
    return settle(points, out, out.map(() => false), "Removing that corner");
  }
  const out = points.map((q, k) => (k === i ? P(prev.x + next.x - p.x, prev.y + next.y - p.y) : { ...q }));
  return settle(points, out, points.map((_, k) => k === i || k === ip || k === inx), "Removing that corner");
}

/** `edgeDrag`'s corners, or null when refused (the drag keeps the last allowed outline). */
export function dragEdge(points: readonly Point2D[], i: number, to: Point2D): Point2D[] | null {
  return edgeDrag(points, i, to).points ?? null;
}

/** `cornerDrag`'s corners, or null when refused. */
export function dragCorner(points: readonly Point2D[], i: number, to: Point2D): Point2D[] | null {
  return cornerDrag(points, i, to).points ?? null;
}

/** A core moved by the drag from `from` to `to`, snapped to the grid step. */
export function moveCore(points: readonly Point2D[], from: Point2D, to: Point2D): Point2D[] {
  const dx = snap(to.x - from.x), dy = snap(to.y - from.y);
  return points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
}

// ── the apartment outlines in Floor (H296), started from the plan ──

/** Whether the plan shows its "Edit apartment outlines" entry, and the words when the edit cannot start now. */
export function outlineEntry(f: { hasSubdivision: boolean; floorStep: boolean; layerOpen: boolean; editing: boolean; plan: boolean }): { show: boolean; refuse: string | null } {
  const show = f.hasSubdivision && f.floorStep && f.plan && !f.editing;
  if (!show) return { show: false, refuse: null };
  return { show, refuse: f.layerOpen ? "Close the building layer first (Esc): the apartment outlines are edited with no layer open" : null };
}

/** The words of a double click on the plan in Floor that does not land inside an apartment. */
export const notAnApartment = "Double-click inside an apartment to move the apartment outlines (that was a core, the corridor or outside the floor plan), or use Edit apartment outlines";

// ── IN100: picking another building in 3D ──

/** The step whose designed storeys the 3D view puts on the roof, or null for none. While the city is searched for
 *  another building (the Building tab's "Pick another building", "Find another building") the storeys go: with them on,
 *  a click selects a storey, the card with "Use this building" stays hidden and no building can be picked (IN100, the
 *  cause of "I cannot even select a new building" in v44, where IN93 left the 3D view in the design's step). */
export function storeysStep<S extends string>(step: S | null | undefined, mode: string | null | undefined): Exclude<S, "building"> | null {
  if (!step || step === "building" || mode === "search") return null;
  return step as Exclude<S, "building">;
}

// ── IN101: the layer drawn once, on the floor shown ──

/** Where the open layer is drawn, as a shift (m, down) of the first floor's place in the plan's camera: once, on the floor
 *  the plan shows (the architect on v44: with Floor 3 shown alone the cores and the outline were also drawn at the stacked
 *  places of floors 2 and 3, below the building over the map). One floor picked: the design canvas looks at the stack
 *  `offset * pose.f` lower down, so that floor sits at the first floor's place (`floorView.ts`); All: floor 1. While the
 *  selector rolls (`pose.f` between two floors) the shift follows the floor's way. No floor selector: floor 1. */
export function overlayDy(floor: { pick: number | "all"; pose: { f: number } } | null | undefined, offset: number): number {
  if (!floor || !(offset > 0)) return 0;
  const target = floor.pick === "all" ? 0 : floor.pick;
  const d = (target - floor.pose.f) * offset;
  return Math.abs(d) < 1e-9 ? 0 : d;
}

// ── IN102: cores by hand on the plan (no buttons) ──

/** The smallest side of a core drawn or resized by hand: two grid steps. */
export const CORE_MIN = 2 * GRID_STEP;

const rect = (x0: number, y0: number, x1: number, y1: number): Point2D[] => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const r4 = (v: number) => Math.round(v * 1e4) / 1e4 + 0;

/** A core resized by one of its edges or corners: `handle.x` 0 moves its left side, 1 its right side, `handle.y` 0 its
 *  top, 1 its bottom (a corner moves one of each); on the grid, as her cores drawn by hand snapped; never smaller than
 *  CORE_MIN, never turned inside out. */
export function resizeCore(points: readonly Point2D[], handle: { x?: 0 | 1; y?: 0 | 1 }, to: Point2D): Point2D[] {
  const q = box(points);
  let { x0, y0, x1, y1 } = q;
  if (handle.x === 0) x0 = Math.min(snap(to.x), x1 - CORE_MIN);
  if (handle.x === 1) x1 = Math.max(snap(to.x), x0 + CORE_MIN);
  if (handle.y === 0) y0 = Math.min(snap(to.y), y1 - CORE_MIN);
  if (handle.y === 1) y1 = Math.max(snap(to.y), y0 + CORE_MIN);
  return rect(r4(x0), r4(y0), r4(x1), r4(y1));
}

/** A new core drawn as a rectangle from one corner to the other, on the grid; null when a side is under CORE_MIN. */
export function drawCore(a: Point2D, b: Point2D): Point2D[] | null {
  const x0 = snap(Math.min(a.x, b.x)), x1 = snap(Math.max(a.x, b.x)), y0 = snap(Math.min(a.y, b.y)), y1 = snap(Math.max(a.y, b.y));
  if (x1 - x0 < CORE_MIN - 1e-9 || y1 - y0 < CORE_MIN - 1e-9) return null;
  return rect(r4(x0), r4(y0), r4(x1), r4(y1));
}

const inRing = (p: Point2D, ring: readonly Point2D[]): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], c = ring[j];
    if (a.y > p.y !== c.y > p.y && p.x < ((c.x - a.x) * (p.y - a.y)) / (c.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};

/** Whether a core may stand there, as words when it may not (null: it may): wholly inside the outline, clear of the other
 *  cores. Tested on a fine raster of the core, so a notch of the outline counts. */
export function coreFree(points: readonly Point2D[], outline: readonly Point2D[], others: readonly (readonly Point2D[])[]): string | null {
  const q = box(points);
  const n = 8;
  const at: Point2D[] = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) at.push({ x: q.x0 + ((q.x1 - q.x0) * (i + (i === 0 ? 0.01 : i === n ? -0.01 : 0))) / n, y: q.y0 + ((q.y1 - q.y0) * (j + (j === 0 ? 0.01 : j === n ? -0.01 : 0))) / n });
  if (!at.every((p) => inRing(p, outline))) return "A core stands inside the outline: not placed there";
  const hit = others.some((o) => {
    const k = box(o);
    return q.x0 < k.x1 - 1e-6 && k.x0 < q.x1 - 1e-6 && q.y0 < k.y1 - 1e-6 && k.y0 < q.y1 - 1e-6;
  });
  return hit ? "It would overlap another core: not placed there" : null;
}
