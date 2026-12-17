// The outline editor (the archive's "Outline editor: interaction spec"; lifted from the archive's
// Match an outline screen). An outline is { points, kinds, entrance }: corners in metres (y up), one wall kind per side
// (side i runs from point i to i + 1), the entrance zone metres along one side. The edit operations are pure and refuse
// (null) a change that breaks a rule; `useOutlineEditor` does the states, hit testing, drags, drawing and menus on any
// pan and zoom canvas that hands it pointer positions in metres and its metres per px.
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "./brand";
import type { IconName } from "./brand";
import { ContextMenu } from "./menu";
import type { MenuEntry } from "./menu";
import { CanvasPill } from "./shell";
import { ShapeTile } from "./explore";
import { PlanDimension, PlanHandles } from "./planDraw";
import { PlanOutline, outlineSideMenu } from "./outline";
import type { OutlineEntrance } from "./outline";
import { WALL_M } from "./planGeom";
import type { Pt, WallKind } from "./planGeom";
import { num, textsIn, texts, useLang, withGerman } from "./lang";

const T = texts({
  corners: [(n: number) => `Draw at least ${n === 4 ? "four" : n} corners.`, (n: number) => `Mindestens ${n === 4 ? "vier" : n} Ecken zeichnen.`],
  grid: ["Every side runs along the grid.", "Jede Seite verläuft entlang des Rasters."],
  entrance: ["Make one side an inner wall: the entrance goes there.", "Eine Seite zur Innenwand machen: dort liegt der Eingang."],
  side: [(i: number, m: string) => `Side ${i} · ${m} m`, (i: number, m: string) => `Seite ${i} · ${m} m`],
  point: [(i: number) => `Point ${i}`, (i: number) => `Punkt ${i}`],
  entranceHere: ["Entrance zone here", "Eingangszone hier"], split: ["Add a point (or double-click the side)", "Punkt hinzufügen (oder Doppelklick auf die Seite)"],
  remove: ["Remove the point (or double-click it)", "Punkt entfernen (oder Doppelklick darauf)"],
  preset: ["Start from a preset", "Mit einer Vorlage beginnen"], redraw: ["Clear it and draw a new one", "Löschen und neu zeichnen"],
  hintDraw: ["click the corners · click the first to close", "Ecken klicken · die erste klicken schließt"],
  hintEdit: ["click a side or a point · right-click for presets", "Seite oder Punkt klicken · Rechtsklick für Vorlagen"],
  place: ["Place a shape", "Form setzen"], draw: ["Draw outline", "Umriss zeichnen"], shapes: ["Shapes", "Formen"], cancel: ["Cancel", "Abbrechen"],
});

/** An outline being edited: corners in metres (y up), one wall kind per side, the entrance zone or none. */
export type EditOutline = { points: Pt[]; kinds: WallKind[]; entrance: OutlineEntrance | null };
/** What is selected: a side, a point, or nothing. */
export type OutlineSel = { seg: number } | { point: number } | null;
/** A predefined shape (the Shapes dropdown and the outline menu): its outline with kinds and entrance. */
export type OutlineShape = { id: string; title: string; sub?: string; outline: EditOutline };
/** The side menu's wall kinds; default outer and inner. */
export const OUTLINE_KINDS: { kind: WallKind; label: string; icon: IconName }[] = [
  { kind: "facade", label: "Outer wall (windows)", icon: "wallFacade" },
  { kind: "party", label: "Inner wall", icon: "wallParty" },
];
withGerman(OUTLINE_KINDS[0], { label: "Außenwand (Fenster)" });
withGerman(OUTLINE_KINDS[1], { label: "Innenwand" });
export const OUTLINE_GRID = 0.625;

const inner = (k: WallKind) => k !== "facade";
const snapTo = (v: number, g: number) => Math.round(v / g) * g;
const Dy = (p: Pt): Pt => [p[0], -p[1]];
/** The length of side `i` (sides run along the grid). */
export const sideLength = (o: { points: Pt[] }, i: number) => { const a = o.points[i], b = o.points[(i + 1) % o.points.length]; return Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]); };
/** The point `t` metres along side `i` from its first point. */
export const alongSide = (o: { points: Pt[] }, i: number, t: number): Pt => { const a = o.points[i], b = o.points[(i + 1) % o.points.length], L = sideLength(o, i) || 1; return [a[0] + ((b[0] - a[0]) * t) / L, a[1] + ((b[1] - a[1]) * t) / L]; };
const inLine3 = (a: Pt, p: Pt, b: Pt) => (a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1]);
/** Is point `i` on a straight side (its two neighbours in line with it)? Such a point slides and can be removed. */
export const onStraight = (o: { points: Pt[] }, i: number) => { const n = o.points.length; return inLine3(o.points[(i - 1 + n) % n], o.points[i], o.points[(i + 1) % n]); };
const onSeg = (a: Pt, b: Pt, p: Pt) => Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) < 1e-6 && p[0] >= Math.min(a[0], b[0]) - 1e-6 && p[0] <= Math.max(a[0], b[0]) + 1e-6 && p[1] >= Math.min(a[1], b[1]) - 1e-6 && p[1] <= Math.max(a[1], b[1]) + 1e-6;
/** The corners alone (points on straight sides left out), as a key: two outlines with one key have one shape. */
export const cornerKey = (pts: Pt[]) => JSON.stringify(pts.filter((p, i, a) => !inLine3(a[(i - 1 + a.length) % a.length], p, a[(i + 1) % a.length])));

/** The entrance zone carried from `from` to `to` (same walls, points added, moved or removed); undefined when no side of
 *  `to` holds both its ends (it would straddle a point). */
function carryEntrance(from: EditOutline, to: EditOutline): OutlineEntrance | null | undefined {
  const e = from.entrance; if (!e) return null;
  const p0 = alongSide(from, e.seg, e.t0), p1 = alongSide(from, e.seg, e.t1), n = to.points.length;
  for (let i = 0; i < n; i++) {
    const a = to.points[i], b = to.points[(i + 1) % n];
    if (onSeg(a, b, p0) && onSeg(a, b, p1)) { const d = (p: Pt) => Math.abs(p[0] - a[0]) + Math.abs(p[1] - a[1]); const [t0, t1] = [d(p0), d(p1)].sort((x, y) => x - y); return { seg: i, t0, t1 }; }
  }
  return undefined;
}
const withCarried = (from: EditOutline, out: EditOutline): EditOutline | null => { const e = carryEntrance(from, out); return e === undefined ? null : { ...out, entrance: e }; };

/** A point added on side `i`, `t` metres from its start, snapped to the grid; the new side keeps the kind. Null at an
 *  end of the side or when the entrance zone would straddle it. */
export function splitAt(o: EditOutline, i: number, t: number, grid = OUTLINE_GRID): EditOutline | null {
  const L = sideLength(o, i), ts = snapTo(t, grid);
  if (ts <= 1e-9 || ts >= L - 1e-9) return null;
  return withCarried(o, { points: [...o.points.slice(0, i + 1), alongSide(o, i, ts), ...o.points.slice(i + 1)], kinds: [...o.kinds.slice(0, i + 1), o.kinds[i], ...o.kinds.slice(i + 1)], entrance: null });
}
/** A point whose two neighbours are in line with it removed. Null with `minCorners` points left, on a true corner, or
 *  when the entrance zone would straddle. */
export function removePoint(o: EditOutline, i: number, minCorners = 4): EditOutline | null {
  const n = o.points.length, a = o.points[(i - 1 + n) % n], b = o.points[(i + 1) % n];
  if (n <= minCorners || !(a[0] === b[0] || a[1] === b[1])) return null;
  return withCarried(o, { points: o.points.filter((_, j) => j !== i), kinds: o.kinds.filter((_, j) => j !== i), entrance: null });
}
/** Point `i` of a straight side slid toward `q`, snapped and kept a grid step inside its neighbours. Null with no room
 *  between them or when the entrance zone would straddle it. */
export function slidePoint(o: EditOutline, i: number, q: Pt, grid = OUTLINE_GRID): EditOutline | null {
  const n = o.points.length, a = o.points[(i - 1 + n) % n], b = o.points[(i + 1) % n], p = o.points[i], horiz = a[1] === p[1];
  const lo = Math.min(horiz ? a[0] : a[1], horiz ? b[0] : b[1]) + grid, hi = Math.max(horiz ? a[0] : a[1], horiz ? b[0] : b[1]) - grid;
  if (lo > hi) return null;
  const v = Math.max(lo, Math.min(hi, snapTo(horiz ? q[0] : q[1], grid)));
  const pts = o.points.map((x) => [...x] as Pt); pts[i] = horiz ? [v, p[1]] : [p[0], v];
  return withCarried(o, { ...o, points: pts, entrance: null });
}
/** Sides of no length removed; where that leaves two sides in line and of one kind, they become one. Null when fewer
 *  than `minCorners` corners are left or the entrance zone no longer lies on one side. */
export function tidy(o: EditOutline, minCorners = 4): EditOutline | null {
  const pts = o.points.map((p) => [...p] as Pt), kinds = [...o.kinds];
  const len = (j: number) => { const a = pts[j], b = pts[(j + 1) % pts.length]; return Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]); };
  for (let guard = 0; guard < 64; guard++) {
    const j = pts.findIndex((_, i) => len(i) < 1e-9);
    if (j < 0) break;
    pts.splice(j, 1); kinds.splice(j, 1);   // the zero side's start and the side; the side before now ends on the point left
    const n2 = pts.length, c = j % n2, prev = (c - 1 + n2) % n2, next = (c + 1) % n2;
    if (inLine3(pts[prev], pts[c], pts[next]) && kinds[prev] === kinds[c]) { pts.splice(c, 1); kinds.splice(c, 1); }
  }
  if (pts.length < minCorners) return null;
  return withCarried(o, { points: pts, kinds, entrance: null });
}
/** Side `i` moved across by `v` metres (whole grid steps); its neighbours stretch, a neighbour in line with it gets a
 *  jog so every side stays on the grid; then `tidy` (a side brought in line with another removes the side between them).
 *  The entrance zone on another side is clamped to it as it shortens. Returns the outline and the moved side's new index;
 *  null when less than two grid steps of the zone would be left or tidy refuses. */
/** The zone with its ends at `p0`, `p1` (metres) put on side `s` of `o`, clamped to the side; null when less than `min` is left. */
function clampZone(o: EditOutline, s: number, p0: Pt, p1: Pt, min: number): OutlineEntrance | null {
  const a = o.points[s], b = o.points[(s + 1) % o.points.length], L = sideLength(o, s), horiz = a[1] === b[1];
  const sg = Math.sign(horiz ? b[0] - a[0] : b[1] - a[1]) || 1, t = (p: Pt) => (horiz ? p[0] - a[0] : p[1] - a[1]) * sg;
  const t0 = Math.max(0, Math.min(L, Math.min(t(p0), t(p1)))), t1 = Math.max(0, Math.min(L, Math.max(t(p0), t(p1))));
  return t1 - t0 < min - 1e-9 ? null : { seg: s, t0, t1 };
}
export function moveSide(base: EditOutline, i: number, v: number, minCorners = 4, grid = OUTLINE_GRID): { o: EditOutline; seg: number } | null {
  if (Math.abs(v) < 1e-9) return { o: base, seg: i };
  const n = base.points.length, k = (i + 1) % n, a = base.points[i], b = base.points[k], horiz = a[1] === b[1];
  const shift = (p: Pt): Pt => (horiz ? [p[0], p[1] + v] : [p[0] + v, p[1]]);
  const inLine = (j: number) => { const p = base.points[j], q = base.points[(j + 1) % n]; return horiz ? p[1] === q[1] : p[0] === q[0]; };
  const pts: Pt[] = base.points.map((p) => [...p] as Pt), kinds = [...base.kinds];
  let ent = base.entrance ? { ...base.entrance } : null, seg = i;
  pts[i] = shift(a); pts[k] = shift(b);
  if (inLine(k)) {   // the next side in line: a jog from the moved end to its old start takes index k
    pts.splice(k + 1, 0, [...b] as Pt); kinds.splice(k, 0, base.kinds[k]);
    if (ent && ent.seg >= k) ent = { ...ent, seg: ent.seg + 1 };
    if (seg >= k) seg += 1;
  }
  if (inLine((i - 1 + n) % n)) {   // the previous side in line: a jog from its old end to the moved start
    pts.splice(seg, 0, [...a] as Pt); kinds.splice(seg, 0, base.kinds[(i - 1 + n) % n]);
    if (ent && ent.seg >= seg) ent = { ...ent, seg: ent.seg + 1 };
    seg += 1;
  }
  const raw: EditOutline = { points: pts, kinds, entrance: ent };
  // the zone on another side keeps where it is and is clamped to that side as it shortens (a zone spanning a whole side,
  // the archive's); refused only when less than two grid steps of it are left. On the moved side it moves with it.
  if (ent && base.entrance && base.entrance.seg !== i) {
    const z = clampZone(raw, ent.seg, alongSide(base, base.entrance.seg, base.entrance.t0), alongSide(base, base.entrance.seg, base.entrance.t1), 2 * grid);
    if (!z) return null;
    raw.entrance = z;
  }
  const o = tidy(raw, minCorners);
  if (!o) return null;
  const mid = alongSide(raw, seg, sideLength(raw, seg) / 2), n2 = o.points.length;
  const at = o.points.findIndex((p, j) => onSeg(p, o.points[(j + 1) % n2], mid));
  return { o, seg: at < 0 ? 0 : at };
}
/** The entrance zone set by itself: kept while its side is inner, else `length` (2.5 m, or the whole side if shorter) in
 *  the middle of the longest inner side at least `min` long; none without one. */
export function withEntrance(o: EditOutline, opts: { length?: number; min?: number; grid?: number } = {}): EditOutline {
  const g = opts.grid ?? OUTLINE_GRID, length = opts.length ?? 2.5, min = opts.min ?? 2 * g;
  if (o.entrance && o.kinds[o.entrance.seg] && inner(o.kinds[o.entrance.seg])) return o;
  let best = -1;
  o.kinds.forEach((k, i) => { if (inner(k) && sideLength(o, i) >= min && (best < 0 || sideLength(o, i) > sideLength(o, best))) best = i; });
  if (best < 0) return o.entrance ? { ...o, entrance: null } : o;
  const L = sideLength(o, best), w = snapTo(Math.min(L, length), g), t0 = snapTo((L - w) / 2, g);
  return { ...o, entrance: { seg: best, t0, t1: t0 + w } };
}
/** What is wrong with an outline, as the message the app shows, or null. */
export function validOutline(o: EditOutline, minCorners = 4, entrance = true): string | null {
  const t = textsIn(T);
  if (o.points.length < minCorners) return t.corners(minCorners);
  for (let i = 0; i < o.points.length; i++) { const a = o.points[i], b = o.points[(i + 1) % o.points.length]; if (a[0] !== b[0] && a[1] !== b[1]) return t.grid; }
  if (entrance && !o.entrance) return t.entrance;
  return null;
}
/** A drawing closed: in-line corners dropped, every side outer except the longest, which is inner and takes the entrance;
 *  with `entrance: false` (a building's outline, no entrance zone) every side outer. */
export function closeDrawing(corners: Pt[], opts: { length?: number; grid?: number; entrance?: boolean } = {}): EditOutline {
  const pts = corners.filter((x, i) => !inLine3(corners[(i - 1 + corners.length) % corners.length], x, corners[(i + 1) % corners.length]));
  const lo = pts.reduce((b, _p, j) => (sideLength({ points: pts }, j) > sideLength({ points: pts }, b) ? j : b), 0);
  if (opts.entrance === false) return { points: pts, kinds: pts.map(() => "facade" as WallKind), entrance: null };
  return withEntrance({ points: pts, kinds: pts.map((_p, j) => (j === lo ? "party" : "facade")), entrance: null }, opts);
}
/** The next corner of a drawing: from the last one along the stronger axis toward `p`. */
export const alignTip = (last: Pt | undefined, p: Pt): Pt => (last ? (Math.abs(p[0] - last[0]) >= Math.abs(p[1] - last[1]) ? [p[0], last[1]] : [last[0], p[1]]) : p);

type View = { s: number; tx: number; ty: number };
type Drag = { kind: "side" | "slide" | "ent0" | "ent1"; i: number; base: EditOutline; from?: Pt };

/** The outline editor's behaviour on a host canvas. The host gives it pointer events as positions in metres on the canvas
 *  (y down) with its metres per px `k`, draws `layer(k)` inside its svg and `menu(view, size)` over the stage (view: px
 *  per metre `s` and offset; size: the stage in px). Hit radii are in px: entrance ends 9, the selected side's handle
 *  14, points 10, sides 10, tried in that order; a miss clears the selection. A selection menu closed by Escape or a
 *  click elsewhere hides only the menu. `pointer` returns true when the editor used the event (the host then does not
 *  pan). Every change reaches `onChange` already through `withEntrance`. */
export function useOutlineEditor({ value: o, onChange, grid = OUTLINE_GRID, minCorners = 4, kinds = OUTLINE_KINDS, entranceLength = 2.5, entrance: useEnt = true, sideEntries, onSidePick, onDrawn, onPlace }: {
  value: EditOutline; onChange: (o: EditOutline) => void; grid?: number; minCorners?: number;
  /** The side menu's wall kinds; `[]` hides them (a building's outline: facade sides only, the Mix 2026-12-13). */
  kinds?: { kind: WallKind; label: string; icon: IconName }[]; entranceLength?: number;
  /** false: no entrance zone (none set by itself, no "Entrance zone here" entry, a drawing closes all facade). */
  entrance?: boolean;
  /** The app's own entries in a side's menu, after the editor's (e.g. "Add a column here"); a pick goes to `onSidePick`. */
  sideEntries?: (side: number) => MenuEntry[];
  onSidePick?: (id: string, side: number) => void;
  /** A drawing closed (refit the view). */
  onDrawn?: (o: EditOutline) => void;
  /** A shape placed from the dropdown or the outline menu (refit the view, take its type). */
  onPlace?: (s: OutlineShape) => void;
}) {
  const [sel, setSel] = useState<OutlineSel>(null);
  const t = textsIn(T, useLang());
  const [draw, setDraw] = useState<Pt[] | null>(null);
  const [tip, setTip] = useState<Pt | null>(null);
  const [over, setOver] = useState(false);
  const [menuOff, setMenuOff] = useState(false);
  const drag = useRef<Drag | null>(null);
  const [dragging, setDragging] = useState(false);
  const selKey = JSON.stringify(sel);
  useEffect(() => { setMenuOff(false); }, [selKey]);
  const ent = { length: entranceLength, grid };
  const set = (x: EditOutline) => onChange(useEnt ? withEntrance(x, ent) : x);
  const snapP = (q: Pt): Pt => [snapTo(q[0], grid), snapTo(-q[1], grid)];   // canvas (y down) to the outline, snapped

  const hitPoint = (q: Pt, k: number) => o.points.findIndex((p) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 10 * k);
  const hitSeg = (q: Pt, k: number) => {
    let best = -1, bd = 10 * k;
    o.points.forEach((a, i) => {
      const b = o.points[(i + 1) % o.points.length], d = [b[0] - a[0], b[1] - a[1]], l2 = d[0] ** 2 + d[1] ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * d[0] + (q[1] - a[1]) * d[1]) / l2)), dist = Math.hypot(q[0] - a[0] - d[0] * t, q[1] - a[1] - d[1] * t);
      if (dist < bd) { bd = dist; best = i; }
    });
    return best;
  };
  const startDraw = () => { setDraw([]); setSel(null); setTip(null); setOver(false); };
  const cancelDraw = () => { setDraw(null); setTip(null); };
  const place = (s: OutlineShape) => { set(s.outline); setSel(null); onPlace?.(s); };

  const capture = (e?: { currentTarget: unknown; pointerId: number }) => { try { (e?.currentTarget as Element | undefined)?.setPointerCapture?.(e!.pointerId); } catch { /* not capturable */ } };
  /** A pointer event at `q` (metres on the canvas, y down); true when used. */
  const pointer = (kind: "down" | "move" | "up", q: Pt, k: number, e?: { currentTarget: unknown; pointerId: number; button?: number }): boolean => {
    if (draw) {
      const p = snapP(q);
      if (kind === "move") { setTip(p); return true; }
      if (kind !== "down" || (e?.button ?? 0) !== 0) return true;
      if (draw.length >= minCorners && Math.hypot(draw[0][0] - p[0], draw[0][1] - p[1]) < 1e-6) {
        const out = closeDrawing(draw, { ...ent, entrance: useEnt }); onChange(out); setDraw(null); setTip(null); setSel(null); onDrawn?.(out); return true;
      }
      const last = draw[draw.length - 1], a = alignTip(last, p);
      if (!last || a[0] !== last[0] || a[1] !== last[1]) setDraw([...draw, a]);
      return true;
    }
    const qy: Pt = [q[0], -q[1]];
    if (kind === "down") {
      if ((e?.button ?? 0) !== 0) return false;
      if (o.entrance) for (const [end, t] of [["ent0", o.entrance.t0], ["ent1", o.entrance.t1]] as const) {
        const p = alongSide(o, o.entrance.seg, t);
        if (Math.hypot(p[0] - qy[0], p[1] - qy[1]) < 9 * k) { drag.current = { kind: end, i: o.entrance.seg, base: o }; setDragging(true); capture(e); return true; }
      }
      if (sel && "seg" in sel && o.points[sel.seg]) {
        const mid = alongSide(o, sel.seg, sideLength(o, sel.seg) / 2);
        if (Math.hypot(mid[0] - qy[0], mid[1] - qy[1]) < 14 * k) { drag.current = { kind: "side", i: sel.seg, base: o, from: qy }; setDragging(true); capture(e); return true; }
      }
      const pi = hitPoint(qy, k);
      if (pi >= 0) { setSel({ point: pi }); if (onStraight(o, pi)) { drag.current = { kind: "slide", i: pi, base: o }; setDragging(true); capture(e); } return true; }
      const si = hitSeg(qy, k);
      if (si >= 0) { setSel({ seg: si }); return true; }
      setSel(null);
      return false;
    }
    const d = drag.current;
    if (kind === "move" && !d) { const on = hitPoint(qy, k) >= 0 || hitSeg(qy, k) >= 0; if (on !== over) setOver(on); return false; }
    if (kind === "move" && d) {
      if (d.kind === "slide") { const r = slidePoint(d.base, d.i, qy, grid); if (r) set(r); }
      else if (d.kind === "side") {
        const a = d.base.points[d.i], b = d.base.points[(d.i + 1) % d.base.points.length], horiz = a[1] === b[1];
        const moved = moveSide(d.base, d.i, snapTo(horiz ? qy[1] - d.from![1] : qy[0] - d.from![0], grid), minCorners, grid);
        if (moved) { set(moved.o); setSel({ seg: moved.seg }); }
      } else if (o.entrance) {
        const a = o.points[d.i], L = sideLength(o, d.i), t = snapTo(Math.max(0, Math.min(L, Math.abs(qy[0] - a[0]) + Math.abs(qy[1] - a[1]))), grid), en = o.entrance;
        set({ ...o, entrance: d.kind === "ent0" ? { ...en, t0: Math.min(t, en.t1 - 2 * grid) } : { ...en, t1: Math.max(t, en.t0 + 2 * grid) } });
      }
      return true;
    }
    if (kind === "up" && d) { drag.current = null; setDragging(false); return true; }
    return false;
  };
  /** A double-click at `q`: a point removed, or a point added on a side (snapped); true when used. */
  const doubleClick = (q: Pt, k: number): boolean => {
    if (draw) return true;
    const qy: Pt = [q[0], -q[1]], pi = hitPoint(qy, k);
    if (pi >= 0) { const out = removePoint(o, pi, minCorners); if (out) { set(out); setSel(null); } return true; }
    const si = hitSeg(qy, k);
    if (si < 0) return false;
    const a = o.points[si], b = o.points[(si + 1) % o.points.length], out = splitAt(o, si, a[1] === b[1] ? Math.abs(qy[0] - a[0]) : Math.abs(qy[1] - a[1]), grid);
    if (out) { set(out); setSel({ point: si + 1 }); }
    return true;
  };

  const pick = (id: string) => {
    if (!sel) return;
    if ("seg" in sel) {
      const i = sel.seg, kd = kinds.find((x) => x.kind === id);
      if (kd) { set({ ...o, kinds: o.kinds.map((x, j) => (j === i ? kd.kind : x)) }); return; }
      if (id === "entrance" && inner(o.kinds[i])) { const L = sideLength(o, i), w = snapTo(Math.min(L, entranceLength), grid), t0 = snapTo((L - w) / 2, grid); set({ ...o, entrance: { seg: i, t0, t1: t0 + w } }); return; }
      if (id === "split") { const r = splitAt(o, i, sideLength(o, i) / 2, grid); if (r) { set(r); setSel({ point: i + 1 }); } return; }
      onSidePick?.(id, i);
    } else if (id === "remove") { const r = removePoint(o, sel.point, minCorners); if (r) { set(r); setSel(null); } }
  };

  /** The outline, its dimensions and the selected side's length; while drawing, the draft with its live length. */
  const layer = (k: number, { placed = false, dims = true }: { placed?: boolean; dims?: boolean } = {}): ReactNode => {
    if (draw) {
      const last = draw[draw.length - 1], t = tip ? alignTip(last, tip) : null, L = t && last ? Math.abs(t[0] - last[0]) + Math.abs(t[1] - last[1]) : 0;
      return <g className="st-outline-drawing">
        <path className="st-outline-draft" d={"M" + [...draw, ...(t ? [t] : [])].map((p) => `${p[0]} ${-p[1]}`).join("L")} />
        {t && last && L > 1e-9 ? <PlanDimension variant="outline" a={Dy(last)} b={Dy(t)} k={k} offset={22} /> : null}
        <PlanHandles points={draw.map(Dy)} k={k} />
      </g>;
    }
    const xs = o.points.map((p) => p[0]), ys = o.points.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), off = 30 + WALL_M.facade / 2 / k;
    let side: ReactNode = null;
    if (sel && "seg" in sel && o.points[sel.seg]) {   // the selected side's length, outside, nearer than the overall ones
      const n = o.points.length, a = o.points[sel.seg], b = o.points[(sel.seg + 1) % n];
      let area = 0; for (let j = 0; j < n; j++) { const p = o.points[j], q = o.points[(j + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
      const [A, B] = area > 0 ? [Dy(b), Dy(a)] : [Dy(a), Dy(b)];
      side = <PlanDimension variant="outline" a={A} b={B} k={k} offset={14 + WALL_M.facade / 2 / k} />;
    }
    return <g className="st-outline-editor" data-placed={placed ? "" : undefined}>
      {placed ? null : <path className="st-plan-common" d={"M" + o.points.map((p) => `${p[0]} ${-p[1]}`).join("L") + "Z"} />}
      {placed ? (() => { // over a placed plan the hover look stays on: the 3 px clay line, leaving out the
        // selected side, whose running dash then shows with real gaps
        const n = o.points.length, s0 = sel && "seg" in sel && o.points[sel.seg] ? sel.seg : -1;
        const pts = s0 < 0 ? [...o.points, o.points[0]] : Array.from({ length: n }, (_, j) => o.points[(s0 + 1 + j) % n]);
        // a casing in the canvas colour under the clay line keeps it on any room fill (the living room is clay too, room colours A)
        const d = "M" + pts.map((p) => `${p[0]} ${-p[1]}`).join("L") + (s0 < 0 ? "Z" : "");
        return <><path className="st-outline-case" d={d} /><path className="st-outline-on" d={d} /></>;
      })() : null}
      <PlanOutline points={o.points.map(Dy)} kinds={o.kinds} k={k} side="mid" bands={!placed} entrance={o.entrance}
        selectedSeg={sel && "seg" in sel ? sel.seg : null} selectedPoint={sel && "point" in sel ? sel.point : null} over={!placed && (over || dragging)}
        corners={placed ? (over || dragging || sel ? "always" : "never") : "active"} />
      {dims ? <>
        <PlanDimension variant="outline" a={[x1, -y0]} b={[x0, -y0]} k={k} offset={off} />
        <PlanDimension variant="outline" a={[x0, -y0]} b={[x0, -y1]} k={k} offset={off} />
      </> : null}
      {side}
    </g>;
  };

  /** The side or point menu over the stage, beside what it acts on; none while drawing, dragging or closed. */
  const menu = (view: View, size: { w: number; h: number }): ReactNode => {
    if (!sel || draw || menuOff || dragging) return null;
    let x: number, y: number, title: string, entries: MenuEntry[];
    if ("seg" in sel) {
      const i = sel.seg; if (!o.points[i]) return null;
      title = t.side(i + 1, num(sideLength(o, i), 2));
      const kindItems: MenuEntry[] = kinds.map((kd) => ({ id: kd.kind, label: kd.label, icon: kd.icon, checked: inner(kd.kind) ? inner(o.kinds[i]) && (kinds.filter((z) => inner(z.kind)).length === 1 || o.kinds[i] === kd.kind) : o.kinds[i] === kd.kind }));
      const groups: MenuEntry[][] = [kindItems, useEnt ? [{ id: "entrance", label: t.entranceHere, icon: "entrance" as IconName, checked: o.entrance?.seg === i, disabled: !inner(o.kinds[i]) }] : [],
        [{ id: "split", label: t.split, icon: "pointAdd" as IconName }], sideEntries?.(i) ?? []];
      entries = groups.filter((g) => g.length).flatMap((g, gi) => (gi ? ["-" as const, ...g] : g));
      const p = outlineSideMenu(o.points.map(Dy), i, 1 / view.s, { w: 220, h: 40 }, [-view.tx / view.s, -view.ty / view.s, (size.w - view.tx) / view.s, (size.h - view.ty) / view.s], 40);
      x = p.at[0] * view.s + view.tx; y = p.at[1] * view.s + view.ty;
    } else {
      const i = sel.point; if (!o.points[i]) return null;
      title = t.point(i + 1);
      entries = [{ id: "remove", label: t.remove, icon: "pointRemove" as IconName, danger: true, disabled: !onStraight(o, i) || o.points.length <= minCorners }];
      x = o.points[i][0] * view.s + view.tx + 16; y = -o.points[i][1] * view.s + view.ty - 52;
    }
    return <ContextMenu x={x} y={y} title={title} entries={entries} onPick={pick} onClose={() => setMenuOff(true)} />;
  };

  /** The outline menu's own entries (presets, clear and draw); add the app's groups around them. */
  const outlineEntries = (shapes: OutlineShape[] = []): MenuEntry[] => {
    const cur = cornerKey(o.points);
    return [...(shapes.length ? [{ title: t.preset }, ...shapes.slice(0, 4).map((s) => ({ id: `shape:${s.id}`, label: s.sub ? `${s.title} · ${s.sub}` : s.title, checked: cornerKey(s.outline.points) === cur })), "-" as const] : []),
      { id: "draw", label: t.redraw, danger: true }];
  };
  /** An outline menu pick: true when it was one of the editor's own entries. */
  const pickOutline = (id: string, shapes: OutlineShape[] = []): boolean => {
    if (id === "draw") { startDraw(); return true; }
    if (id.startsWith("shape:")) { const s = shapes.find((x) => x.id === id.slice(6)); if (s) place(s); return true; }
    return false;
  };

  return { value: o, sel, select: setSel, drawing: !!draw, startDraw, cancelDraw, over, dragging, pointer, doubleClick, layer, menu, outlineEntries, pickOutline, place,
    hint: draw ? t.hintDraw : t.hintEdit };
}
export type OutlineEditor = ReturnType<typeof useOutlineEditor>;

/** The Shapes dropdown: "Place a shape", the shapes as tiles in two columns, the one matching the outline highlighted;
 *  closes on Escape or a click outside. Positioned at (x, y) px in the stage. */
export function ShapesMenu({ x, y, shapes, current, note, onPick, onClose }: { x: number; y: number; shapes: OutlineShape[]; current?: Pt[]; note?: ReactNode; onPick: (s: OutlineShape) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close.current(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    document.addEventListener("pointerdown", down, true); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", down, true); document.removeEventListener("keydown", key); };
  }, []);
  const cur = current ? cornerKey(current) : null;
  const t = textsIn(T, useLang());
  return <div ref={ref} className="st-ctx st-shapes-menu" role="menu" aria-label={t.place} style={{ left: x, top: y }}>
    <div className="st-ctx-head"><b>{t.place}</b>{note ? <span>{note}</span> : null}</div>
    <div className="st-shapes-grid">{shapes.slice(0, 4).map((s) => <ShapeTile key={s.id} shape={s.outline.points.map(Dy)} title={s.title} sub={s.sub} selected={cornerKey(s.outline.points) === cur} onClick={() => { onPick(s); onClose(); }} />)}</div>
  </div>;
}

/** The editor's tool pill (top left): Draw outline (pressed while drawing), Shapes with its dropdown, the hint, Cancel. */
/** One more tool in the outline pill (after Shapes, hidden while drawing): a toggle in the Draw outline look. */
export type OutlineTool = { id: string; label: ReactNode; icon?: IconName; pressed?: boolean; onClick: () => void; title?: string };

/** The outline pill: Draw outline, Shapes, the app's own `tools`, the hint. `hint` replaces the editor's hint while
 *  given (an app's tool that is pressed, its instructions). */
export function OutlineTools({ editor, shapes = [], note, at = "top-left", tools = [], hint }: { editor: OutlineEditor; shapes?: OutlineShape[]; note?: ReactNode; at?: "top-left" | "top-right" | "bottom-left"; tools?: OutlineTool[]; hint?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const shut = useRef(0);
  const tx = textsIn(T, useLang());
  return <CanvasPill at={at}>
    <button className="st-outline-drawbtn" aria-pressed={editor.drawing} onClick={() => (editor.drawing ? editor.cancelDraw() : editor.startDraw())}><Icon name="pen" />{tx.draw}</button>
    {!editor.drawing && shapes.length ? <span className="st-shapes-anchor">
      <button className="st-shapes-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => { if (Date.now() - shut.current < 300) return; setOpen(true); }}>{tx.shapes}<Icon name="chevron" /></button>
      {open ? <ShapesMenu x={0} y={0} shapes={shapes} current={editor.value.points} note={note} onPick={editor.place} onClose={() => { setOpen(false); shut.current = Date.now(); }} /> : null}
    </span> : null}
    {!editor.drawing ? tools.map((t) => <button key={t.id} className="st-outline-drawbtn" aria-pressed={!!t.pressed} title={t.title} onClick={t.onClick}>{t.icon ? <Icon name={t.icon} /> : null}{t.label}</button>) : null}
    <span className="st-outline-hint">{hint ?? editor.hint}</span>
    {editor.drawing ? <button className="st-outline-cancel" onClick={editor.cancelDraw}>{tx.cancel}</button> : null}
  </CanvasPill>;
}
