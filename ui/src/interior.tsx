// An interior of the archive on a true canvas (lifted from apps/archive/web/src/plan.tsx and Match.tsx, design system
// 2026-12-13, for the archive and the layout app): the archive server's JSON types, the plan at level 2 or 3 by the zoom
// (PlanDrawing, the archive's PlanDetail), the Furnisher's pieces, the zoomable canvas, and an interior's outline for the
// outline editor. The server's plans are in metres, y up (the engine's frame); ui draws y down: `flipY` flips.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { GRID_M, PLAN_ZOOM_PX, planDetail, roomGroup, roomLabel } from "./plan";
import { num } from "./lang";
import type { RoomGroup } from "./plan";
import { PLAN_LABEL_SIZE, PlanDefs, PlanDimension, PlanDoor, PlanLabel, PlanOpenSides, PlanWalls, PlanWindow } from "./planDraw";
import { WALL_M, doorShape, isExteriorAt, kindFromRuns, nearestEdge, onOpenSide, outwardNormal, wallBand, wallThickness, windowDetail, windowWidth } from "./planGeom";
import type { KindOf, Pt, WallKind } from "./planGeom";
import { NorthMark, ScaleBar, ZoomPill } from "./explore";
import { OUTLINE_GRID } from "./outlineEdit";
import type { EditOutline } from "./outlineEdit";

// ---------------------------------------------------------------- the server's JSON (the archive's api.ts)
export type InteriorType = "1r" | "2r" | "3r" | "4r" | "5r";

/** One measured interior, as the plot and the panels read it. */
export interface InteriorRow {
  id: string; type: InteriorType; area: number; rooms: number; furn: number | null;
  hall: number; win: number; fac: number | null; outline: string | null; w: number; h: number; studio: boolean;
  /** the share of the floor that is rooms, not hall */
  eff: number | null;
  /** the daylit share of the day rooms' floor (within 3.75 m of a window) */
  day: number | null; dark_m2?: number; dark_rooms?: Record<string, number>;
  /** rooms reached through another room */
  walk: number | null; walk_rooms?: string[];
  kitchen: "open" | "separate" | null; kitchen_rooms?: string[];
  /** the share of bathrooms and WCs with an outside wall */
  wet: number | null; wet_n?: number | null; wet_fac?: number | null; wet_rooms?: Record<string, boolean>;
  /** the fewest shafts the interior needs on its own */
  shafts: number | null;
}

/** What a plan draws for each measure (the archive's GET /api/measures/<id>), metres, y up. */
export interface InteriorMeasures {
  id: string; dark_m: number;
  daylight: { room: string; windows: [Pt, Pt][]; cells: [number, number, number | null][] }[];
  walk: { rooms: string[]; entered_from: Record<string, string>; routes: Record<string, Pt[]>; points: Record<string, Pt>; entrance: Pt | null };
  kitchens: { room: string; kind: string; opens_onto?: string | null; side?: [Pt, Pt][] }[];
  wet: Record<string, boolean>;
  hall_m2: number | null;
  shafts: { count: number; at: Pt[]; beyond: number; fixtures: { kind: string; room: string; at: Pt; shaft: number | null }[] } | null;
}

export interface InteriorRoom { id: string; type: string; name: string; polygon: Pt[]; windows: Pt[]; area: number; area_drawn: number | null; score: number | null;
  /** The light space the room belongs to (the archive's plan, 2026-12-15): its own id, or for an open kitchen and the
   *  living room or studio it opens onto that room's id. Window light spreads over the rooms of one space. */
  space?: string }
export interface InteriorDoor { at: Pt; into: string; from?: string | null; entrance: boolean }
export interface InteriorWallRun { kind: string; a: Pt; b: Pt }
/** One interior's plan, metres, y up. */
export interface InteriorPlan {
  w: number; h: number; rooms: InteriorRoom[]; doors: InteriorDoor[]; walls: InteriorWallRun[]; entrance_wall: InteriorWallRun[];
  type: string | null; area: number | null; furn: number | null; summary?: InteriorRow | null;
}

/** One interior's furniture: the Furnisher's pieces per room, their linework in the plan's metres (y up). */
export interface InteriorFurniture {
  id: string; score: number | null; stored_score: number | null;
  /** the clear rooms the Furnisher was given, by room id (an open side kept on the room line) */
  clear: Record<string, [number, number][]>;
  rooms: { id: string | null; name: string; pieces: { name: string; fallback: boolean; lines: { closed: boolean; points: [number, number][] }[] }[] }[];
}

// ---------------------------------------------------------------- geometry
/** The server's frame (y up) to the drawing's (y down). */
export const flipY = (p: Pt): Pt => [p[0], -p[1]];

/** Sizes for a static design board: rendered without a browser, nothing measures itself, so the canvas takes its size
 *  from here and fits at once. Unused in an app. */
export const BoardSize = createContext<{ canvas: { w: number; h: number }; plot?: number } | null>(null);
const dpath = (pts: Pt[]) => "M" + pts.map(([x, y]) => `${+x.toFixed(4)} ${+y.toFixed(4)}`).join("L") + "Z";

function centroid(poly: Pt[]): Pt {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length], f = x1 * y2 - x2 * y1;
    a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
  }
  if (Math.abs(a) < 1e-9) return poly[0];
  return [cx / (3 * a), cy / (3 * a)];
}

/** Where a room's label goes: the point inside the room farthest from its walls (on a 0.3125 m raster), the centroid
 *  unless the room is clearly roomier elsewhere. */
function roomLabelPoint(poly: Pt[]): Pt {
  const inside = (x: number, y: number) => {
    let on = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) on = !on;
    }
    return on;
  };
  const edgeDist = (x: number, y: number) => {
    let d = Infinity;
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
      d = Math.min(d, Math.hypot(x - ax - dx * t, y - ay - dy * t));
    }
    return d;
  };
  const c = centroid(poly), b = boundsOf(poly);
  let best: Pt = c, bd = inside(c[0], c[1]) ? edgeDist(c[0], c[1]) : -1;
  for (let x = b.x0 + 0.15625; x < b.x1; x += 0.3125) for (let y = b.y0 + 0.15625; y < b.y1; y += 0.3125) {
    if (!inside(x, y)) continue;
    const d = edgeDist(x, y);
    if (d > bd * 1.25 + 0.05) { bd = d; best = [x, y]; }
  }
  return best;
}

export interface Bounds { x0: number; y0: number; x1: number; y1: number }
export function boundsOf(pts: Pt[]): Bounds {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1 };
}

/** The plan's rooms, kinds, windows and doors in the drawing frame (y down). */
function usePlanGeometry(plan: InteriorPlan | null, walls?: { kind: string; a: Pt; b: Pt }[]) {
  return useMemo(() => {
    if (!plan) return null;
    const R = plan.rooms.map((r) => r.polygon.map(flipY));
    const runs = (walls ?? plan.walls).map((w) => ({ kind: w.kind, a: flipY(w.a), b: flipY(w.b) }));
    const archive = kindFromRuns(runs, WALL_M.halfPanel);
    const kindOf: KindOf = (ri, ei, p, n) => archive(ri, ei, p, n);
    const kindAt = (ri: number, ei: number, p: Pt): WallKind => {
      const n = outwardNormal(R[ri], ei);
      return kindOf(ri, ei, p, n) ?? (isExteriorAt(R, ri, p, n) ? "facade" : "inner");
    };
    const winBand = wallBand(WALL_M.facade, "inner");
    const windows = plan.rooms.flatMap((r, ri) => r.windows.map((w, i) => ({ key: r.id + i, ri, centre: flipY(w), width: windowWidth(r.type) })));
    const idx = new Map(plan.rooms.map((r, i) => [r.id, i]));
    const doors = plan.doors.map((d, i) => {
      const ri = idx.get(d.into);
      if (ri === undefined) return null;
      const p = flipY(d.at), e = nearestEdge(R[ri], p);
      if (e.dist > 0.3) return null;
      const a = R[ri][e.i], b = R[ri][(e.i + 1) % R[ri].length];
      const foot: Pt = [a[0] + (b[0] - a[0]) * e.t, a[1] + (b[1] - a[1]) * e.t];
      if (!d.entrance && onOpenSide(R, foot)) return null;   // a passage between rooms open to each other: no door
      const kind = kindAt(ri, e.i, foot);
      return { key: i, ri, at: foot, band: wallBand(wallThickness(kind), "inner"), into: roomGroup(plan.rooms[ri].type), entrance: d.entrance };
    }).filter((x): x is NonNullable<typeof x> => !!x);
    const b = boundsOf(R.flat());
    return { R, kindOf, windows, winBand, doors, b };
  }, [plan, walls]);
}

// ---------------------------------------------------------------- the plan at level 2 or 3
/** The level of a plan by the zoom: 2 (furniture on solid walls) below PLAN_ZOOM_PX.detail px a grid cell, 3 (the
 *  construction drawing) from there. `k` is metres per screen px. */
export const detailLevel = (k: number): 2 | 3 => (GRID_M / k >= PLAN_ZOOM_PX.detail ? 3 : 2);

/** An interior at level 2 or 3 by `k` (metres per px): rooms, walls (solid; at 3 with their build-up cut at the
 *  openings), windows, doors with leaf and swing, open sides, `under` (after the room fills, before the walls), `children` (furniture, measure overlays) over the walls,
 *  labels (larger at 3), dimensions. `fill` colours a room by id (rooms without one fade), `score` its label's chip. */
export function PlanDrawing({ plan, k, fill, score, dims = true, children, under, highlight }: {
  plan: InteriorPlan; k: number; fill?: (roomId: string) => string | undefined; score?: (roomId: string) => string | undefined; dims?: boolean; children?: ReactNode;
  /** drawn after the room fills, before walls and furniture (DaylightUnder) */
  under?: ReactNode;
  /** a room group pointed at (RoomWaffle, PlanLegend): the other rooms fade to 18 %, the furniture to 45 % */
  highlight?: RoomGroup | null;
}) {
  const g = usePlanGeometry(plan);
  const lv = detailLevel(k);
  const openings = useMemo(() => !g || lv !== 3 ? [] : [
    ...g.windows.map((w) => windowDetail(g.R[w.ri], w.centre, w.width, g.winBand).opening),
    ...g.doors.map((d) => doorShape(g.R[d.ri], d.at, d.entrance ? 1 : 0.9, d.band).opening),
  ], [g, lv]);
  if (!g) return null;
  const out = WALL_M.facade, d3 = lv === 3;
  return (
    <>
      <PlanDefs k={k} />
      {plan.rooms.map((r, i) => {
        const f = fill?.(r.id);
        return <path key={"r" + r.id} className={"st-plan-room" + (fill && !f ? " faded" : "")} data-room={roomGroup(r.type)} data-dim={highlight && highlight !== roomGroup(r.type) ? "" : undefined} d={dpath(g.R[i])} style={f ? { fill: f } : undefined} />;
      })}
      {under}
      <g className={"st-lod" + (d3 ? " st-plan-d3" : "")} key={"lod" + lv} data-hl={highlight ? "" : undefined}>
        <PlanWalls rooms={g.R} kindOf={g.kindOf} detail={d3 ? "buildup" : "solid"} k={k} openings={d3 ? openings : undefined} gridOrigin={[0, 0]}
          under={d3 ? g.windows.map((w) => <PlanWindow key={w.key} room={g.R[w.ri]} centre={w.centre} width={w.width} band={g.winBand} detail="cut" k={k} part="paper" />) : undefined} />
        <PlanOpenSides rooms={g.R} k={k} />
        {g.windows.map((w) => <PlanWindow key={w.key} room={g.R[w.ri]} centre={w.centre} width={w.width} band={g.winBand} detail={d3 ? "cut" : "plain"} k={k} part={d3 ? "lines" : "all"} />)}
        {g.doors.map((d) => <PlanDoor key={d.key} room={g.R[d.ri]} at={d.at} band={d.band} into={d.into} entrance={d.entrance} floor={fill?.(plan.rooms[d.ri].id)} k={k} />)}
        {children}
      </g>
      {plan.rooms.map((r, i) => {
        const rb = boundsOf(g.R[i]);
        if ((rb.x1 - rb.x0) / k < 52 || (rb.y1 - rb.y0) / k < 30) return null;
        const c = roomLabelPoint(g.R[i]), f = fill?.(r.id);
        return <PlanLabel key={"l" + r.id} x={c[0]} y={c[1]} room={g.R[i]} name={roomLabel(r.name, r.type)} group={roomGroup(r.type)} k={k} area={num(r.area, 1)} size={PLAN_LABEL_SIZE[lv]}
          score={score?.(r.id)} scoreFill={f ? "transparent" : undefined} floor={f} />;
      })}
      {dims ? <>
        <PlanDimension variant="outline" a={[g.b.x1 + out, g.b.y1 + out]} b={[g.b.x0 - out, g.b.y1 + out]} k={k} offset={30} />
        <PlanDimension variant="outline" a={[g.b.x0 - out, g.b.y1 + out]} b={[g.b.x0 - out, g.b.y0 - out]} k={k} offset={30} />
      </> : null}
    </>
  );
}

/** The plan with its rooms replaced by the clear rooms the Furnisher was given, so walls, open sides and pieces share
 *  one outline (an open kitchen meets its room on the room line). */
export function withClearRooms(plan: InteriorPlan | undefined, fu: InteriorFurniture | null | undefined): InteriorPlan | undefined {
  return plan && fu?.clear ? { ...plan, rooms: plan.rooms.map((r) => (fu.clear[r.id] ? { ...r, polygon: fu.clear[r.id] } : r)) } : plan;
}

/** The Furnisher's pieces as the design system's furniture (ink lines over a light wash; a fallback piece in clay). */
/** The furniture of a plan. look "analysis": dark ink, for plans coloured by a measure (clay and oat fills), where the
 *  plain furniture line is barely visible. */
export function FurnitureLayer({ furniture, look }: { furniture: InteriorFurniture | null | undefined; look?: "plain" | "analysis" }) {
  if (!furniture) return null;
  const path = (pts: Pt[], closed: boolean) => pts.map((p, i) => { const q = flipY(p); return `${i ? "L" : "M"}${q[0]} ${q[1]}`; }).join("") + (closed ? "Z" : "");
  return <g className="st-ar-furniture" data-look={look === "analysis" ? "analysis" : undefined}>{furniture.rooms.flatMap((r, ri) => r.pieces.flatMap((pc, pi) => pc.lines.map((g, j) => (
    <path key={`${ri}-${pi}-${j}`} className={(g.closed ? "st-plan-furniture" : "st-plan-furniture-detail") + (pc.fallback ? " fallback" : "")} d={path(g.points, g.closed)} />
  ))))}</g>;
}

// ---------------------------------------------------------------- the zoomable canvas
export type CanvasView = { s: number; tx: number; ty: number };

function fitView(bounds: Bounds, size: { w: number; h: number }, pad: number, padBottom = pad, minFit = 8): CanvasView {
  const w = Math.max(bounds.x1 - bounds.x0, 2), h = Math.max(bounds.y1 - bounds.y0, 2), avail = size.h - pad - padBottom;
  const s = Math.max(minFit, Math.min((size.w - 2 * pad) / w, avail / h, 260));
  return { s, tx: size.w / 2 - ((bounds.x0 + bounds.x1) / 2) * s, ty: pad + avail / 2 - ((bounds.y0 + bounds.y1) / 2) * s };
}

/** The canvas of every app (APP_RULES.md, "The canvas"): the 0.625 m grid, wheel zoom at the pointer (6 to 400 px a
 *  metre), drag on the empty canvas to pan (after 4 px), Fit; the view fits when `fitKey` changes and again while the
 *  canvas settles its size, until the visitor zooms or pans. Content in metres, y down (`yUp`: y up, for `bounds`, the
 *  children and the pointer). Elements marked `data-ui` (floating pills, CanvasFloat) keep their clicks and wheel.
 *  The zoom row (ScaleBar, ZoomPill) sits bottom right; `level` names what the pill shows (the plan level where the app
 *  has levels, default the zoom against Fit in %). Legends have their places: `legend` the one centred pill at the foot
 *  (lifted above the zoom row on a narrow canvas), `kinds` the wall kinds (KindLegend) bottom left; `footClear` lifts
 *  both by so many px where a run line sits at the foot. `onPointer` may take a press for itself (return true). */
export function ZoomCanvas({ bounds, fitKey, children, overlay, onBackground, onPointer, onDoubleClick, onLeave, onView, cursor, level, pad = 70, className, zoomAt = "bottom-right", yUp = false, legend, kinds, footClear = 0, legendReserve = 52, minFit = 8, north, foot = "centre" }: {
  bounds: Bounds | null; fitKey: unknown; children: (view: CanvasView, k: number) => ReactNode; overlay?: (view: CanvasView) => ReactNode;
  onBackground?: () => void; onPointer?: (kind: "down" | "move" | "up", p: Pt, e: ReactPointerEvent, view: CanvasView) => boolean | void; cursor?: string;
  onDoubleClick?: (p: Pt, e: React.MouseEvent) => void; onLeave?: () => void;
  /** the view after each change, before paint (for an app's menus and hit tests outside the callbacks) */
  onView?: (view: CanvasView) => void;
  level?: (zoom: number, pxPerM: number) => ReactNode; pad?: number; className?: string;
  /** default bottom right (the rule); top right only where a screen settled it */
  zoomAt?: "top-right" | "bottom-right";
  yUp?: boolean; legend?: ReactNode; kinds?: ReactNode; footClear?: number;
  /** px the legend slot keeps free at every Fit, however tall the legend shown (default 52: three rows), so switching a
   *  measure and its legend never moves the plan. 0: only the legend as shown. */
  legendReserve?: number;
  /** the least px a metre Fit goes down to (default 8); a tall drawing (stacked floors) may set 2. The wheel and the zoom
   *  pill go down to the lesser of this and 6. */
  minFit?: number;
  /** degrees north stands clockwise from the plan's up: a NorthMark first in the zoom row (rule 16). Leave out for none. */
  north?: number | null;
  /** "centre" (default): the legend centred at the foot (rule 17). "strip" (the studio, whose chat bar takes the
   *  centre): one row along the foot, the wall kinds and the legend at the left, the zoom row at the right. */
  foot?: "centre" | "strip";
}) {
  // y up: the content flipped once here, so fit, pan and zoom work in the drawing frame (y down)
  const fb = useMemo(() => (bounds && yUp ? { x0: bounds.x0, x1: bounds.x1, y0: -bounds.y1, y1: -bounds.y0 } : bounds), [bounds, yUp]);
  const host = useRef<HTMLDivElement>(null);
  const board = useContext(BoardSize);
  const [size, setSize] = useState(board?.canvas ?? { w: 0, h: 0 });
  const [view, setView] = useState<CanvasView>(() => (board && fb ? fitView(fb, board.canvas, pad, pad, minFit) : { s: 50, tx: 100, ty: 100 }));
  const drag = useRef<{ x: number; y: number; v: CanvasView; moved: boolean } | null>(null);
  useLayoutEffect(() => {
    const el = host.current; if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  const fitS = useRef(50);
  const fit = useCallback(() => {
    if (!fb || !isFinite(fb.x0)) return;
    // the legends and the zoom row at the foot are kept clear of the drawing (rule 10): Fit leaves their height free
    // the foot's height plus the pad, as on the other sides: room for the plan's dimensions outside its bounds
    // the legend slot counts at least legendReserve high: a taller or shorter legend later does not move the plan
    const foot = host.current ? measureFoot(host.current, legendReserve) : 0;
    const v = fitView(fb, size, pad, foot ? foot + pad : pad, minFit); fitS.current = v.s;
    setView(v);
  }, [fb, size.w, size.h, pad, legendReserve, minFit]); // eslint-disable-line react-hooks/exhaustive-deps
  // fit when the content changes, and again while the canvas settles its size, until the visitor zooms or pans
  const fitted = useRef<unknown>(Symbol()), touched = useRef(false);
  useEffect(() => {
    if (size.w <= 50 || size.h <= 50) return;
    if (fitted.current !== fitKey) { fitted.current = fitKey; touched.current = false; fit(); }
    else if (!touched.current) fit();
  }, [fitKey, fit, size.w, size.h]);
  // no re-fit when a legend appears or changes height (a measure switched on): the overlay changes, the plan stays
  //; Fit reserved the legend slot's room (legendReserve) already
  const onViewRef = useRef(onView); onViewRef.current = onView;
  useLayoutEffect(() => { onViewRef.current?.(view); }, [view]);
  useEffect(() => {
    const el = host.current; if (!el) return;
    const wheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest("[data-ui]")) return;
      e.preventDefault();
      const r = el.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      touched.current = true;
      setView((v) => { const s = Math.min(400, Math.max(Math.min(6, minFit), v.s * Math.exp(-e.deltaY * 0.0015))), f = s / v.s; return { s, tx: mx - (mx - v.tx) * f, ty: my - (my - v.ty) * f }; });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [minFit]);
  const zoom = (f: number) => (touched.current = true, setView((v) => { const s = Math.min(400, Math.max(Math.min(6, minFit), v.s * f)), q = s / v.s, mx = size.w / 2, my = size.h / 2; return { s, tx: mx - (mx - v.tx) * q, ty: my - (my - v.ty) * q }; }));
  const toW = (e: { clientX: number; clientY: number }): Pt => { const r = host.current!.getBoundingClientRect(), y = (e.clientY - r.top - view.ty) / view.s; return [(e.clientX - r.left - view.tx) / view.s, yUp ? -y : y]; };
  const cellPx = GRID_M * view.s, k = 1 / view.s;
  const lv = planDetail(cellPx);
  return (
    <div ref={host} className={"st-stage-fill st-canvas st-ar-canvas st-zc" + (className ? " " + className : "")} data-minor={cellPx < 4 ? "off" : undefined} data-level={lv}
      style={{ ["--st-cell" as string]: cellPx + "px", ["--st-grid-x" as string]: view.tx + "px", ["--st-grid-y" as string]: view.ty + "px", ["--st-foot" as string]: footClear + "px", cursor: drag.current?.moved ? "grabbing" : cursor }}
      onDoubleClick={onDoubleClick ? (e) => { if (!(e.target as HTMLElement).closest("[data-ui]")) onDoubleClick(toW(e), e); } : undefined}
      onPointerLeave={onLeave}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest("[data-ui]")) return;
        if (onPointer?.("down", toW(e), e, view)) return;
        drag.current = { x: e.clientX, y: e.clientY, v: view, moved: false };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) { onPointer?.("move", toW(e), e, view); return; }
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (!d.moved && Math.hypot(dx, dy) < 4) return;
        d.moved = true; touched.current = true;
        setView({ ...d.v, tx: d.v.tx + dx, ty: d.v.ty + dy });
      }}
      onPointerUp={(e) => {
        const d = drag.current; drag.current = null;
        if (d && !d.moved) { if (!onPointer?.("up", toW(e), e, view)) onBackground?.(); }
        else if (!d) onPointer?.("up", toW(e), e, view);
      }}>
      <svg className="st-plan" width={size.w} height={size.h} style={{ position: "absolute", inset: 0 }}>
        <g transform={`matrix(${view.s} 0 0 ${yUp ? -view.s : view.s} ${view.tx} ${view.ty})`}>{children(view, k)}</g>
      </svg>
      {overlay?.(view)}
      <CanvasFoot legend={legend} kinds={kinds} zoomAt={zoomAt} pxPerM={view.s} north={north} foot={foot}
        level={level ? level(view.s / fitS.current, view.s) : `${Math.round((view.s / fitS.current) * 100)} %`} onOut={() => zoom(1 / 1.25)} onIn={() => zoom(1.25)} onFit={() => { touched.current = false; fit(); }} />
    </div>
  );
}

// ---------------------------------------------------------------- an interior's outline for the outline editor
/** The outline of an interior (its corners as the server's "x,y;x,y;..." key, server frame) with each side's kind from
 *  the plan's wall runs on the 0.625 m grid (facade or party) and the entrance from its entrance wall. */
export function outlineOfPlan(key: string, plan: InteriorPlan): EditOutline {
  const G = OUTLINE_GRID;
  const corners: Pt[] = key.split(";").map((s) => s.split(",").map(Number) as Pt);
  const kindAt = (p: Pt): WallKind => {
    for (const w of plan.walls) {
      const minx = Math.min(w.a[0], w.b[0]) - 1e-6, maxx = Math.max(w.a[0], w.b[0]) + 1e-6, miny = Math.min(w.a[1], w.b[1]) - 1e-6, maxy = Math.max(w.a[1], w.b[1]) + 1e-6;
      if (p[0] >= minx && p[0] <= maxx && p[1] >= miny && p[1] <= maxy) return (w.kind === "facade" ? "facade" : "party") as WallKind;
    }
    return "party";
  };
  const pts: Pt[] = [], kinds: WallKind[] = [];
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i], b = corners[(i + 1) % corners.length], L = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]), n = Math.round(L / G);
    let cur: WallKind | null = null;
    for (let c = 0; c < n; c++) {
      const t = (c + 0.5) / n, mid: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], k = kindAt(mid);
      if (k !== cur) { pts.push([a[0] + ((b[0] - a[0]) * c) / n, a[1] + ((b[1] - a[1]) * c) / n]); kinds.push(k); cur = k; }
    }
  }
  const o: EditOutline = { points: pts, kinds, entrance: null };
  const e = plan.entrance_wall[0];
  if (e) {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const onLine = (p: Pt) => Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) < 1e-6 && p[0] >= Math.min(a[0], b[0]) - 1e-6 && p[0] <= Math.max(a[0], b[0]) + 1e-6 && p[1] >= Math.min(a[1], b[1]) - 1e-6 && p[1] <= Math.max(a[1], b[1]) + 1e-6;
      if (onLine(e.a) && onLine(e.b)) {
        const d = (p: Pt) => Math.abs(p[0] - a[0]) + Math.abs(p[1] - a[1]);
        const [t0, t1] = [d(e.a), d(e.b)].sort((x, y) => x - y);
        o.entrance = { seg: i, t0, t1 };
        break;
      }
    }
  }
  return o;
}

/** A floating piece over a canvas (a pager, a tool pill, a note) at one of the canvas's places; it keeps its own
 *  clicks and wheel (data-ui). Legends go in ZoomCanvas's `legend` and `kinds`, the zoom row is ZoomCanvas's own. */
export function CanvasFloat({ at, children, className }: { at: "top-left" | "top-right" | "top-right-2" | "top-center" | "under-zoom" | "bottom-left" | "bottom-center" | "bottom"; children: ReactNode; className?: string }) {
  return <div data-ui className={"st-ar-float" + (className ? " " + className : "")} data-at={at}>{children}</div>;
}

/** The foot of a canvas (APP_RULES.md 17, 18): the one centred legend pill, the wall kinds bottom left, the zoom row
 *  (ScaleBar, ZoomPill) bottom right, stacking themselves on a narrow canvas. ZoomCanvas draws it; an app with its own
 *  canvas renders it inside its canvas host, which carries the class `st-zc` (the width the stacking reads) and
 *  `--st-foot` (px to lift it over a bar at the foot, ZoomCanvas's footClear). Leave out `onOut` for no zoom pill;
 *  `north` (degrees clockwise from up) puts a NorthMark first in the zoom row. `foot="strip"`: one row along the
 *  foot, kinds and legend at the left (`.st-foot-strip`), the zoom row at the right (`.st-foot-tools`); a 3D view
 *  without a plan scale renders the same CanvasFoot (no pxPerM) or those two classes, so its foot stands in the same
 *  place as the plan's. */
export function CanvasFoot({ legend, kinds, pxPerM, level, onOut, onIn, onFit, zoomAt = "bottom-right", north, foot = "centre" }: {
  legend?: ReactNode; kinds?: ReactNode; pxPerM?: number; level?: ReactNode; onOut?: () => void; onIn?: () => void; onFit?: () => void; zoomAt?: "top-right" | "bottom-right";
  north?: number | null; foot?: "centre" | "strip";
}) {
  const zoom = !!(onOut && onIn && onFit), hasNorth = north !== undefined && north !== null && Number.isFinite(north);
  const tools = zoom || hasNorth ? (
    <span className="st-zoomrow">
      {hasNorth ? <NorthMark deg={north as number} /> : null}
      {pxPerM ? <ScaleBar pxPerM={pxPerM} /> : null}
      {zoom ? <ZoomPill level={level} onOut={onOut} onIn={onIn} onFit={onFit} /> : null}
    </span>
  ) : null;
  if (foot === "strip") return (
    <>
      {legend || kinds ? <div data-ui className="st-zc-legend st-foot-strip">{kinds}{legend}</div> : <div className="st-zc-legend st-foot-strip" data-empty="" aria-hidden="true" />}
      {tools ? <div data-ui className="st-zc-zoom st-foot-tools">{tools}</div> : null}
    </>
  );
  return (
    <>
      {legend ? <div data-ui className="st-zc-legend">{legend}</div> : <div className="st-zc-legend" data-empty="" aria-hidden="true" />}
      {kinds ? <div data-ui className="st-zc-kinds">{kinds}</div> : null}
      {tools ? <div data-ui className="st-ar-float st-zc-zoom" data-at={zoomAt}>{tools}</div> : null}
    </>
  );
}

/** The px at the bottom of a canvas host that its foot (CanvasFoot) takes, 0 with none: what a Fit leaves free, with
 *  room for the plan's dimensions on top (ZoomCanvas adds its pad), so the drawing stays clear of the legends
 *  (rule 10). Measured on the host as rendered, so it follows the narrow stacking and a two-line legend. */
export function measureFoot(host: HTMLElement, legendReserve = 0): number {
  const bottom = host.getBoundingClientRect().bottom;
  let foot = 0;
  host.querySelectorAll(":scope > .st-zc-legend, :scope > .st-zc-kinds, :scope > .st-zc-zoom").forEach((f) => {
    if (f.hasAttribute("data-empty") && !legendReserve) return;   // an empty legend slot takes room only when reserved
    const r = f.getBoundingClientRect();
    // the legend slot counts at least legendReserve px high (its empty slot too, when it sits on the canvas)
    const top = f.classList.contains("st-zc-legend") ? Math.min(r.top, r.bottom - legendReserve) : r.top;
    foot = Math.max(foot, bottom - top);
  });
  return foot;
}
