// Walls edited by their centre lines (furnisher, mix and studio, 2026-12-12): a network of nodes and segments in metres,
// drawn over the plan as thin clay lines with square control points, and pure helpers to find, add and remove points.
// The app keeps its own model and its dragging; this is the look and the arithmetic. Inside <svg class="st-plan">.
import type { PointerEvent as ReactPointerEvent } from "react";
import type { Pt } from "./planGeom";
import { withGerman } from "./lang";

/** A centre line network: nodes (control points) and segments between two nodes by index. `kind` is free (a wall
 *  kind, say) and lands on the line as data-kind for the app's own styling. */
export type CentreNet = { nodes: { at: Pt }[]; segs: { id: string; a: number; b: number; kind?: string }[] };

const f = (v: number) => +v.toFixed(4);

/** The network drawn: each segment a line (dashed clay at rest; solid 2 px on hover; selected: the running clay dash
 *  of a selected outline side with a white capsule handle across its middle, `onSegHandleDown`), each node a 7 px square (canvas fill, clay edge; filled clay on hover; clay with a white edge when
 *  selected). `k` metres per px; `yUp` flips an engine's y-up frame. `ghost` shows where a point would be added (a
 *  hollow square, from nearestOnNet). Pointer handlers get the segment's index or the node's index. */
export function PlanCentreLines({ net, k, yUp = false, selectedSeg, selectedNode, hoverSeg, hoverNode, ghost, onSegDown, onNodeDown, onSegHandleDown }: { net: CentreNet; k: number; yUp?: boolean; selectedSeg?: number | null; selectedNode?: number | null; hoverSeg?: number | null; hoverNode?: number | null; ghost?: Pt | null; onSegDown?: (i: number, e: ReactPointerEvent<SVGElement>) => void; onNodeDown?: (i: number, e: ReactPointerEvent<SVGElement>) => void;
  /** Pointer down on the selected segment's handle (a white capsule across its middle, as PlanOutline's): the app moves the wall. */
  onSegHandleDown?: (i: number, e: ReactPointerEvent<SVGElement>) => void }) {
  const P = (p: Pt): Pt => (yUp ? [p[0], -p[1]] : p);
  const s = 7 * k, hit = Math.max(10 * k, 0.12);
  return (
    <g className="st-cl">
      {net.segs.map((g, i) => {
        const a = P(net.nodes[g.a].at), b = P(net.nodes[g.b].at), d = `M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`;
        const state = i === selectedSeg ? "sel" : i === hoverSeg ? "hover" : undefined;
        return (
          <g key={g.id} data-kind={g.kind}>
            {onSegDown ? <path className="st-cl-hit" d={d} strokeWidth={f(hit)} onPointerDown={(e) => onSegDown(i, e)} /> : null}
            {state === "sel" ? <path className="st-outline-active" d={d} /> : <path className="st-cl-line" data-state={state} d={d} />}
          </g>
        );
      })}
      {net.nodes.map((n, i) => {
        const p = P(n.at), state = i === selectedNode ? "sel" : i === hoverNode ? "hover" : undefined;
        return <circle key={i} className="st-cl-pt" data-state={state} cx={f(p[0])} cy={f(p[1])} r={f(s / 2)} onPointerDown={onNodeDown ? (e) => onNodeDown(i, e) : undefined} />;
      })}
      {ghost ? (() => { const p = P(ghost); return <circle className="st-cl-pt" data-state="ghost" cx={f(p[0])} cy={f(p[1])} r={f(s / 2)} />; })() : null}
      {selectedSeg != null && net.segs[selectedSeg] ? (() => { // the selected wall's handle: a white capsule across its middle
        const g = net.segs[selectedSeg], a = P(net.nodes[g.a].at), b = P(net.nodes[g.b].at), c: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI, w = 30 * k, h = 10 * k, dir = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? "ns" : "ew";
        return <rect className="st-outline-side" data-dir={dir} x={f(c[0] - w / 2)} y={f(c[1] - h / 2)} width={f(w)} height={f(h)} rx={f(h / 2)}
          transform={`rotate(${f(ang)} ${f(c[0])} ${f(c[1])})`} onPointerDown={onSegHandleDown ? (e) => onSegHandleDown(selectedSeg, e) : undefined} />;
      })() : null}
    </g>
  );
}

/** The nearest point on the network to `p` (metres, the net's own frame): the segment's index, the point, its distance
 *  and where along the segment (0 to 1). Null when nothing lies within `within`. */
export function nearestOnNet(net: CentreNet, p: Pt, within = Infinity): { seg: number; at: Pt; dist: number; t: number } | null {
  let best: { seg: number; at: Pt; dist: number; t: number } | null = null;
  net.segs.forEach((g, i) => {
    const a = net.nodes[g.a].at, b = net.nodes[g.b].at, d: Pt = [b[0] - a[0], b[1] - a[1]], l2 = d[0] * d[0] + d[1] * d[1] || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l2)), at: Pt = [a[0] + d[0] * t, a[1] + d[1] * t], dist = Math.hypot(p[0] - at[0], p[1] - at[1]);
    if (dist <= within && (!best || dist < best.dist)) best = { seg: i, at, dist, t };
  });
  return best;
}

/** A control point added on segment `seg` at `at` (snapped to `grid` metres along each axis when given): the segment is
 *  split in two, both keeping its kind. Returns the new network and the new node's index. */
export function addCentrePoint(net: CentreNet, seg: number, at: Pt, grid?: number): { net: CentreNet; node: number } {
  const q: Pt = grid ? [Math.round(at[0] / grid) * grid, Math.round(at[1] / grid) * grid] : at;
  const g = net.segs[seg], node = net.nodes.length;
  const segs = net.segs.flatMap((s, i) => (i === seg ? [{ ...g, id: `${g.id}.a`, b: node }, { ...g, id: `${g.id}.b`, a: node }] : [s]));
  return { net: { nodes: [...net.nodes, { at: q }], segs }, node };
}

/** A control point removed. A point between exactly two segments is dropped and they become one (the first one's
 *  kind); a corner of three or more walls, or an end, cannot be removed: null. */
export function removeCentrePoint(net: CentreNet, node: number): CentreNet | null {
  const touching = net.segs.map((s, i) => ({ s, i })).filter(({ s }) => s.a === node || s.b === node);
  if (touching.length !== 2) return null;
  const [x, y] = touching, ox = x.s.a === node ? x.s.b : x.s.a, oy = y.s.a === node ? y.s.b : y.s.a;
  if (ox === oy) return null;
  const merged = { ...x.s, id: x.s.id, a: ox, b: oy };
  const segs = net.segs.map((s, i) => (i === x.i ? merged : s)).filter((_, i) => i !== y.i).map((s) => ({ ...s, a: s.a > node ? s.a - 1 : s.a, b: s.b > node ? s.b - 1 : s.b }));
  return { nodes: net.nodes.filter((_, i) => i !== node), segs };
}

/** The menu entries for a centre line network: add a point on a segment, remove a point. */
export const CENTRE_LINE_ACTIONS = {
  addPoint: { id: "addPoint", label: "Add a point here", icon: "pointAdd" },
  removePoint: { id: "removePoint", label: "Remove this point", icon: "pointRemove", keys: "Del" },
} as const;
withGerman<{ label: string }>(CENTRE_LINE_ACTIONS.addPoint, { label: "Hier einen Punkt hinzufügen" });
withGerman<{ label: string; keys: string }>(CENTRE_LINE_ACTIONS.removePoint, { label: "Diesen Punkt entfernen", keys: "Entf" });

/** Where a menu goes beside a single line from `a` to `b` (metres, the drawing frame): on the side where it fits in
 *  `view` ([x0, y0, x1, y1] metres), preferring the side with more room, `gap` px clear of the line plus `reach` metres
 *  (half a wall), never across it; it slides only along the line. Returns the menu's top-left corner in metres and the
 *  side's normal. `menu` is in px, `k` metres per px. */
export function lineSideMenu(a: Pt, b: Pt, k: number, menu: { w: number; h: number }, view: [number, number, number, number], gap = 12, reach = 0): { at: Pt; normal: Pt } {
  const d: Pt = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(d[0], d[1]) || 1, u: Pt = [d[0] / l, d[1] / l], n: Pt = [u[1], -u[0]];
  const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], W = menu.w * k, H = menu.h * k;
  const place = (sg: 1 | -1): Pt => {
    const half = Math.abs(n[0]) * W / 2 + Math.abs(n[1]) * H / 2, c: Pt = [mid[0] + n[0] * sg * (reach / 2 + gap * k + half), mid[1] + n[1] * sg * (reach / 2 + gap * k + half)];
    let x = c[0] - W / 2, y = c[1] - H / 2;
    if (Math.abs(u[0]) >= Math.abs(u[1])) x = Math.min(Math.max(x, view[0]), view[2] - W); else y = Math.min(Math.max(y, view[1]), view[3] - H);
    return [x, y];
  };
  const fits = (q: Pt) => q[0] >= view[0] && q[1] >= view[1] && q[0] + W <= view[2] && q[1] + H <= view[3];
  const room = (sg: 1 | -1) => { const t = [n[0] * sg > 0 ? (view[2] - mid[0]) / n[0] : n[0] * sg < 0 ? (view[0] - mid[0]) / -n[0] : Infinity, n[1] * sg > 0 ? (view[3] - mid[1]) / n[1] : n[1] * sg < 0 ? (view[1] - mid[1]) / -n[1] : Infinity]; return Math.min(Math.abs(t[0]), Math.abs(t[1])); };
  const order: (1 | -1)[] = room(1) >= room(-1) ? [1, -1] : [-1, 1];
  for (const sg of order) { const q = place(sg); if (fits(q)) return { at: q, normal: [n[0] * sg, n[1] * sg] }; }
  return { at: place(order[0]), normal: [n[0] * order[0], n[1] * order[0]] };
}
