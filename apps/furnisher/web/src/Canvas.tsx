// The stage: the plan on the shared canvas grid, the furniture the engine placed, and the drawing tools.
// Drawn with the plan components of @spatialtimber/ui in their order (rooms, walls, windows, doors, furniture, free
// areas, labels, selection, dimensions). The plan is kept with y up (the engine's frame); the drawing is y down (ui's),
// through `D` (walls.ts). Lines and text keep their size on screen at any zoom (k = metres per screen px).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as RPE, ReactNode } from "react";
import { ContextMenu, KindLegend, ZoomCanvas, detailLevel, PLAN_ACTIONS, PlanCentreLines, CENTRE_LINE_ACTIONS, lineSideMenu, wallThickness, GRID_M, PlanDefs, PlanDimension, PlanDoor, PlanHandles, PlanOpenSides, onOpenSide, PlanLabel, PlanWalls, PlanWindow, planDetail, planWalls, pointInPolygon, rampColour, roomGroup, windowAllowed, windowShape, windowWidth, doorShape, windowDetail } from "@spatialtimber/ui";
import type { MenuEntry, PlanDetail, WallKind } from "@spatialtimber/ui";
import { addPoint, moveNode, moveSeg, netOf, removePoint } from "./network";
import type { Net, Seg } from "./network";
import { isFitted, moveOf, pieceKey, startMove, stepsOf } from "./pieces";
import type { Move } from "./pieces";
import type { Pt } from "./engine/types";
import { addDoor, addWindow, bounds, centroid, deleteWindow, doorGroups, inside, moveWindow, nearestEdge, newId, outward, pieceName, r4, roomLabel, setWindowWidth, snap, toSeg, area as polyArea } from "./model";
import type { Doc, Plan, RoomVerdict } from "./model";
import { D, KIND_GROUP, KIND_NAME, bandOf, drawRooms, kindAt, kindOfPlan, setSegKind, wallOpts } from "./walls";

export type Tool = "select" | "rect" | "poly" | "door" | "window" | "scale" | "image";
export type Sel =
  | { kind: "room"; id: string }
  | { kind: "door"; pts: number[] }
  | { kind: "seg"; at: Pt }                           // a stretch of wall's centre line, found again by its middle (plan frame)
  | { kind: "node"; at: Pt }                          // a control point of the centre lines (plan frame)
  | { kind: "window"; id: string; i: number }
  | { kind: "piece"; room: string; i: number; name: string }   // a placed piece: room, step index in the engine's answer
  | null;
type View = { s: number; tx: number; ty: number };
/** What the piece menu asks the app for. */
export type PieceAction = "edit" | "newVariant" | "rules";

interface Props {
  doc: Doc; tool: Tool; sel: Sel; lit?: string | null; newType: string; zones: boolean; scoreView: boolean; fitKey: number;
  verdict: Record<string, RoomVerdict>; bad: Record<string, string[]>;
  quiet?: number;
  legend?: ReactNode;   // the plan legend: ZoomCanvas's centred pill at the canvas foot   // raised by undo and redo: the answers for that plan come in without motion
  onSel: (s: Sel) => void; onTool: (t: Tool) => void; onPiece: (a: PieceAction, s: { room: string; i: number; name: string }) => void; onDelete: () => void;
  apply: (d: Doc) => void; preview: (d: Doc) => void; commit: () => void; cancel: () => void;
  onScaleLine: (a: Pt, b: Pt) => void; scaleLine: [Pt, Pt] | null;
  children?: ReactNode;
}

const HIT_PX = 9;
const CAP_PX = 14;   // the capsule handle's hit radius around the selected line's middle (outline spec)
const WIN_MIN = 0.6, WIN_MAX = 4;
const path = (pts: Pt[], close = true) => "M" + pts.map(([x, y]) => `${+x.toFixed(4)} ${+(-y).toFixed(4)}`).join("L") + (close ? "Z" : "");
const dpath = (pts: Pt[]) => "M" + pts.map(([x, y]) => `${+x.toFixed(4)} ${+y.toFixed(4)}`).join("L") + "Z";

export function Canvas(p: Props) {
  const host = useRef<HTMLDivElement>(null);
  // the view is ui ZoomCanvas's (wheel, pan, Fit, the zoom row); mirrored here for the hit tests and the menus
  const [view, setView] = useState<View>({ s: 60, tx: 100, ty: 600 });
  const detailRef = useRef<PlanDetail | null>(null);
  const [hover, setHover] = useState<{ kind: "node"; k: number } | { kind: "seg"; s: Seg } | { kind: "cap"; s: Seg } | { kind: "piece"; fitted: boolean } | null>(null);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [draft, setDraft] = useState<Pt[]>([]);           // polygon tool points, or the rectangle's two corners
  const [chip, setChip] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);  // a short message after a click that did nothing
  const drag = useRef<null | { kind: string; start: Pt; sx: number; sy: number; base: Doc; n?: Pt; id?: string; i?: number; moved?: boolean; v?: View; to?: Pt; seg?: Seg; node?: number; net?: Net; key?: string; mv?: Move; wk?: WallKind }>(null);
  const [, setTick] = useState(0);
  const [menuOn, setMenuOn] = useState(true);             // the selection's menu; closed with Escape or a click outside
  const plan = p.doc.plan, W = p.doc.walls;
  const net = useMemo(() => netOf(plan), [plan]);

  // ---- walls, windows, doors in the drawing frame ---------------------------------------------------------------------
  const R = useMemo(() => drawRooms(plan), [plan]);
  const kindOf = useMemo(() => kindOfPlan(plan), [plan]);
  const opts = useMemo(() => wallOpts(W, kindOf), [W, kindOf]);
  const shapes = useMemo(() => planWalls(R, opts), [R, opts]);
  const winBand = bandOf(W, "facade");
  const windows = useMemo(() => plan.rooms.flatMap((r, ri) => r.windows.map((w, i) => {
    const width = r.widths?.[i] ?? windowWidth(r.type);
    return { id: r.id, ri, i, centre: D(w), width, custom: r.widths?.[i] != null, shape: windowShape(R[ri], D(w), width, winBand) };
  })), [plan.rooms, R, winBand]);
  const segNear = (at: Pt, within = 0.05) => { let best: Seg | null = null, bd = within; for (const s of net.segs) { const d = toSeg(at, net.nodes[s.a].at, net.nodes[s.b].at).d; if (d < bd) { bd = d; best = s; } } return best; };
  const nodeNear = (at: Pt, within = 0.03) => { let best = -1, bd = within; net.nodes.forEach((n, k) => { const d = Math.hypot(n.at[0] - at[0], n.at[1] - at[1]); if (d < bd) { bd = d; best = k; } }); return best; };
  const selSeg = p.sel?.kind === "seg" ? segNear(p.sel.at) : null;
  const selNode = p.sel?.kind === "node" ? nodeNear(p.sel.at) : -1;
  useEffect(() => setMenuOn(true), [p.sel]);
  // the placed pieces, moves applied, per room
  const placedOf = useMemo(() => Object.fromEntries(plan.rooms.map((r) => [r.id, stepsOf(p.verdict[r.id]?.out, r.id, p.doc.moves)])), [plan.rooms, p.verdict, p.doc.moves]);
  const selPiece = p.sel?.kind === "piece" ? placedOf[p.sel.room]?.find((x) => x.i === (p.sel as { i: number }).i) : undefined;
  // ---- furniture coming in (a short settle for new pieces, a glide for moved ones) --------------------------------------
  // Each answer is compared with the pieces drawn before: a new piece settles (fade in, 104 % to its size, clay edge to
  // ink, 280 ms), a piece the engine moved glides from its old place (240 ms). Pieces 40 ms apart per room. Nothing plays
  // while dragging, for pieces placed by hand, or for the answers to an undo or redo (p.quiet); reduced motion: app.css.
  const seen = useRef(new Map<string, { sig: string; c: Pt }>());   // empty at first: the first answer comes in too
  const quietPlan = useRef<Plan | null>(null);
  useLayoutEffect(() => { if (p.quiet) quietPlan.current = p.doc.plan; }, [p.quiet]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [motion, setMotion] = useState<{ gen: number; m: Record<string, { d: number; dx?: number; dy?: number }> }>({ gen: 0, m: {} });
  useLayoutEffect(() => {
    const now = new Map<string, { sig: string; c: Pt }>(), m: Record<string, { d: number; dx?: number; dy?: number }> = {};
    const still = !!drag.current || (quietPlan.current != null && quietPlan.current === plan);
    for (const r of plan.rooms) {
      const nth: Record<string, number> = {}; let order = 0;
      for (const x of placedOf[r.id] ?? []) {
        const n = (nth[x.step.furnitureName] = (nth[x.step.furnitureName] ?? -1) + 1), id = `${r.id}|${x.step.furnitureName}|${n}`;
        const b = bounds(x.step.smallBbox), c: Pt = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
        const sig = x.step.geometry.map((g) => g.points.map(([a, y]) => `${(a - c[0]).toFixed(2)},${(y - c[1]).toFixed(2)}`).join(" ")).join("|");
        now.set(id, { sig, c });
        const was = seen.current.get(id);
        if (still || x.moved) continue;
        const key = pieceKey(r.id, x.i, x.step.furnitureName), d = Math.min(order, 6) * 40;
        if (!was || was.sig !== sig) { m[key] = { d }; order++; }
        else if (Math.hypot(was.c[0] - c[0], was.c[1] - c[1]) > 0.01) { m[key] = { d, dx: was.c[0] - c[0], dy: -(was.c[1] - c[1]) }; order++; }
      }
    }
    seen.current = now;
    if (!Object.keys(m).length) return;
    setMotion((s) => ({ gen: s.gen + 1, m }));
    const t = setTimeout(() => setMotion((s) => ({ gen: s.gen, m: {} })), 700);
    return () => clearTimeout(t);
  }, [placedOf]);   // eslint-disable-line react-hooks/exhaustive-deps
  /** The kind of a segment's wall, read on its first room's face. */
  const segKind = (s: Seg): WallKind => {
    const ref = s.refs[0], ri = plan.rooms.findIndex((r) => r.id === ref.room); if (ri < 0) return "inner";
    const A = net.nodes[s.a].at, B = net.nodes[s.b].at, h = net.offs[ref.room]?.[ref.edge] ?? 0, m: Pt = [(A[0] + B[0]) / 2 - s.n[0] * h, (A[1] + B[1]) / 2 - s.n[1] * h];
    return kindAt(R, kindOf, ri, ref.edge, D(m));
  };

  // ---- view: what Fit frames (in the drawing frame, y down), taken when the app asks for a fit (a new plan, F) --------
  const fitBounds = useMemo(() => {
    const pts = plan.rooms.flatMap((r) => r.polygon), img = p.doc.image;
    if (img) pts.push([img.x, img.y], [img.x + img.w * img.m, img.y - img.h * img.m]);
    const b = pts.length ? bounds(pts) : { x0: 0, y0: 0, x1: 12, y1: 9 };
    return { x0: b.x0, y0: -b.y1, x1: b.x1, y1: -b.y0 };
  }, [p.fitKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const toW = useCallback((cx: number, cy: number): Pt => { const r = host.current!.getBoundingClientRect(); return [(cx - r.left - view.tx) / view.s, -(cy - r.top - view.ty) / view.s]; }, [view]);
  const X = (x: number) => x * view.s + view.tx, Y = (y: number) => -y * view.s + view.ty;
  const k = 1 / view.s;
  const cellPx = GRID_M * view.s;
  const detail = planDetail(cellPx, detailRef.current); detailRef.current = detail;
  // the dynamic zoom, the studio's (ui PLAN_SPEC.md), levels 2 and 3 only (this app is about
  // furniture): 2 the furniture at any zoom out to the whole plan, 3 the detail from PLAN_ZOOM_PX.detail (the walls'
  // build-up, the windows cut through their frames, the grid ticks)
  const lv = Math.max(2, detail) as 2 | 3;

  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(null), 2600); return () => clearTimeout(t); }, [note]);

  // ---- snapping: 5 cm, and the coordinates of other rooms (their faces and the face across a wall) ---------------
  const snapPt = useCallback((q: Pt, skip?: string): Pt => {
    const tol = HIT_PX / view.s;
    const xs: number[] = [], ys: number[] = [];
    for (const r of plan.rooms) if (r.id !== skip) for (const [x, y] of r.polygon) { xs.push(x, x - plan.panel, x + plan.panel); ys.push(y, y - plan.panel, y + plan.panel); }
    const pick = (v: number, c: number[]) => { let best = snap(v), d = tol; for (const u of c) if (Math.abs(u - v) < d) { d = Math.abs(u - v); best = u; } return r4(best); };
    return [pick(q[0], xs), pick(q[1], ys)];
  }, [plan, view.s]);

  /** A control point dragged: 5 cm, and the coordinates of the other control points within the hit distance. */
  const snapNode = (q: Pt, nt: Net, skip: number): Pt => {
    const at = nt.nodes[skip].at;
    const tol = HIT_PX / view.s, xs: number[] = [], ys: number[] = [];
    nt.nodes.forEach((n, k) => { if (k !== skip) { xs.push(n.at[0]); ys.push(n.at[1]); } });
    const pick = (v: number, c: number[], o: number) => { let best = o + snap(v - o), d = tol; for (const u of c) if (Math.abs(u - v) < d) { d = Math.abs(u - v); best = u; } return r4(best); };
    return [pick(q[0], xs, at[0]), pick(q[1], ys, at[1])];
  };

  // ---- hits -------------------------------------------------------------------------------------------------------
  const doorAt = (q: Pt) => {
    const tol = HIT_PX / view.s;
    return doorGroups(plan).find((g) => g.pts.some((i) => Math.hypot(plan.doors[i][0] - q[0], plan.doors[i][1] - q[1]) < tol));
  };
  const windowAt = (q: Pt) => {
    const d = D(q), tol = HIT_PX / view.s;
    return windows.find((w) => pointInPolygon(d, w.shape.opening) || Math.hypot(w.centre[0] - d[0], w.centre[1] - d[1]) < tol);
  };
  const nodeHit = (q: Pt) => nodeNear(q, HIT_PX / view.s);
  /** The centre line under q: within the hit distance of it, or anywhere on its wall's band. */
  const segHit = (q: Pt) => segNear(q, Math.max(HIT_PX / view.s, plan.panel / 2));
  const pieceAt = (q: Pt) => {
    for (const r of [...plan.rooms].reverse()) for (const x of [...(placedOf[r.id] ?? [])].reverse()) if (inside(q, x.step.smallBbox)) return { room: r.id, ...x, step: x.step };
    return null;
  };
  const roomAt = (q: Pt) => [...plan.rooms].reverse().find((r) => inside(q, r.polygon));
  /** The window's edge: the edge of its room nearest to it, and q's foot on it, kept 5 cm from the corners. */
  const footOn = (id: string, near: Pt, q: Pt): Pt | null => {
    const e = nearestEdge(plan, near, 0.6, id); if (!e) return null;
    const r = plan.rooms.find((x) => x.id === id)!, a = r.polygon[e.edge], b = r.polygon[(e.edge + 1) % r.polygon.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), t = Math.max(0.05 / L, Math.min(1 - 0.05 / L, snap(toSeg(q, a, b).t * L) / L));
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  };

  // ---- pointer --------------------------------------------------------------------------------------------------
  /** A press: true when the app takes it (a drag, a tool, a selection), false to let ZoomCanvas pan. */
  const down = (e: RPE): boolean => {
    if (downOn(e) === false) return false;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    return true;
  };
  const downOn = (e: RPE): boolean | void => {
    const q = toW(e.clientX, e.clientY);
    const base = p.doc;
    const pan = () => false as const;   // ZoomCanvas pans
    if (e.button === 1) return pan();
    if (p.tool === "select" || e.button === 2) {
      const right = e.button === 2;
      const at = { start: q, sx: e.clientX, sy: e.clientY, base };
      // the selected line's capsule handle first (it alone moves a wall: outline spec), then the control points, doors and
      // windows, the centre lines (a press only selects), the pieces, the rooms
      if (selSeg && !right) { const A = net.nodes[selSeg.a].at, B = net.nodes[selSeg.b].at; if (Math.hypot(q[0] - (A[0] + B[0]) / 2, q[1] - (A[1] + B[1]) / 2) < CAP_PX / view.s) { drag.current = { kind: "seg", ...at, seg: selSeg, net, n: selSeg.n, wk: segKind(selSeg) }; return; } }
      const k = nodeHit(q);
      if (k >= 0) { p.onSel({ kind: "node", at: net.nodes[k].at }); if (!right) drag.current = { kind: "node", ...at, node: k, net }; return; }
      const d = doorAt(q);
      if (d) { p.onSel({ kind: "door", pts: d.pts }); return; }
      const w = windowAt(q);
      if (w) { p.onSel({ kind: "window", id: w.id, i: w.i }); if (!right) drag.current = { kind: "window", ...at, id: w.id, i: w.i }; return; }
      const s = segHit(q);
      if (s) { const A = net.nodes[s.a].at, B = net.nodes[s.b].at; p.onSel({ kind: "seg", at: [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2] }); return; }
      const pc = pieceAt(q);
      if (pc) {
        p.onSel({ kind: "piece", room: pc.room, i: pc.i, name: pc.step.furnitureName });
        if (!right) drag.current = { kind: "piece", ...at, key: pieceKey(pc.room, pc.i, pc.step.furnitureName), mv: moveOf(base.moves, pc.room, pc.i, pc.engine) ?? startMove(pc.engine), id: pc.room };
        return;
      }
      const r = roomAt(q);
      if (r) { p.onSel({ kind: "room", id: r.id }); return right ? undefined : pan(); }
      p.onSel(null); return pan();
    }
    if (p.tool === "rect") { const a = snapPt(q); setDraft([a, a]); drag.current = { kind: "rect", start: a, sx: e.clientX, sy: e.clientY, base }; return; }
    if (p.tool === "poly") {
      const last = draft[draft.length - 1];
      let a = snapPt(q);
      if (last && !e.shiftKey) a = Math.abs(a[0] - last[0]) > Math.abs(a[1] - last[1]) ? [a[0], last[1]] : [last[0], a[1]];
      if (draft.length >= 3 && Math.hypot(a[0] - draft[0][0], a[1] - draft[0][1]) < (HIT_PX * 1.5) / view.s) return closePoly();
      if (e.detail >= 2 && draft.length >= 3) return closePoly();
      setDraft([...draft, a]); return;
    }
    if (p.tool === "door") { const next = addDoor(plan, q); if (next) p.apply({ ...base, plan: next }); return; }
    if (p.tool === "window") {
      const ed = nearestEdge(plan, q, Math.max(W.facade, W.boundary) + HIT_PX / view.s);
      if (!ed) { setNote("Click on a facade wall to add a window"); return; }
      const ri = plan.rooms.findIndex((x) => x.id === ed.room), foot = footOn(ed.room, ed.foot, ed.foot)!;
      const kind = kindAt(R, kindOf, ri, ed.edge, D(foot));
      if (!windowAllowed(kind)) { setNote(`Windows go in facade walls; this is ${KIND_NAME[kind].toLowerCase()}`); return; }
      const r = plan.rooms[ri];
      p.apply({ ...base, plan: addWindow(plan, ed.room, foot) });
      p.onSel({ kind: "window", id: ed.room, i: r.windows.length }); p.onTool("select"); return;
    }
    if (p.tool === "scale") {
      if (!p.doc.image) return;
      drag.current = { kind: "scale", start: q, sx: e.clientX, sy: e.clientY, base }; setDraft([q, q]); return;
    }
    if (p.tool === "image") { if (p.doc.image) drag.current = { kind: "image", start: q, sx: e.clientX, sy: e.clientY, base }; else pan(); }
  };

  const move = (e: RPE) => {
    const q = toW(e.clientX, e.clientY);
    setCursor(q);
    const d = drag.current;
    if (!d) {
      if (p.tool === "select") {
        const k = nodeHit(q), capA = selSeg ? net.nodes[selSeg.a].at : null, capB = selSeg ? net.nodes[selSeg.b].at : null;
        if (selSeg && capA && capB && Math.hypot(q[0] - (capA[0] + capB[0]) / 2, q[1] - (capA[1] + capB[1]) / 2) < CAP_PX / view.s) setHover({ kind: "cap", s: selSeg });
        else if (k >= 0) setHover({ kind: "node", k });
        else if (doorAt(q) || windowAt(q)) setHover(null);
        else { const s = segHit(q); if (s) setHover({ kind: "seg", s }); else { const pc = pieceAt(q); setHover(pc ? { kind: "piece", fitted: isFitted(pc.step.furnitureName) } : null); } }
      }
      return;
    }
    d.moved = d.moved || Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 3;
    if (!d.moved && d.kind !== "rect" && d.kind !== "scale" && d.kind !== "image") return;
    if (d.kind === "seg") {
      const n = d.n!, dd = snap((q[0] - d.start[0]) * n[0] + (q[1] - d.start[1]) * n[1]);
      setChip(`${dd >= 0 ? "+" : ""}${dd.toFixed(2)} m`);
      const A = d.net!.nodes[d.seg!.a].at, B = d.net!.nodes[d.seg!.b].at; d.to = [(A[0] + B[0]) / 2 + n[0] * dd, (A[1] + B[1]) / 2 + n[1] * dd];
      // the wall keeps its kind where it goes (kinds are stored by position, so a moved wall would read as a facade)
      const moved = moveSeg(d.base.plan, d.net!, d.seg!, dd), o: Pt = [n[0] * dd, n[1] * dd];
      p.preview({ ...d.base, plan: dd && d.wk ? setSegKind(moved, [A[0] + o[0], A[1] + o[1]], [B[0] + o[0], B[1] + o[1]], d.wk) : moved }); return;
    }
    if (d.kind === "node") {
      const at = d.net!.nodes[d.node!].at, v = snapNode([at[0] + q[0] - d.start[0], at[1] + q[1] - d.start[1]], d.net!, d.node!);
      setChip(`${v[0] - at[0] >= 0 ? "+" : ""}${(v[0] - at[0]).toFixed(2)}, ${v[1] - at[1] >= 0 ? "+" : ""}${(v[1] - at[1]).toFixed(2)} m`);
      d.to = v;
      p.preview({ ...d.base, plan: moveNode(d.base.plan, d.net!, d.node!, [r4(v[0] - at[0]), r4(v[1] - at[1])]) }); return;
    }
    if (d.kind === "piece") {
      if (isFitted(d.key!.split("|")[2])) { setNote("A fitted kitchen stays where the engine puts it"); drag.current = null; return; }
      const mv = d.mv!, nd: Pt = [r4(mv.d[0] + snap(q[0] - d.start[0])), r4(mv.d[1] + snap(q[1] - d.start[1]))];
      setChip(`${(nd[0]).toFixed(2)}, ${(nd[1]).toFixed(2)} m from the engine's place`);
      p.preview({ ...d.base, moves: { ...(d.base.moves ?? {}), [d.key!]: { ...mv, d: nd } } }); return;
    }
    if (d.kind === "window") {
      const r = d.base.plan.rooms.find((x) => x.id === d.id)!, w = r.windows[d.i!];
      const foot = footOn(d.id!, w, q); if (!foot) return;
      p.preview({ ...d.base, plan: moveWindow(d.base.plan, d.id!, d.i!, foot) }); return;
    }
    if (d.kind === "rect") { const b = snapPt(q); setDraft([d.start, b]); setChip(`${Math.abs(b[0] - d.start[0]).toFixed(2)} × ${Math.abs(b[1] - d.start[1]).toFixed(2)} m`); return; }
    if (d.kind === "scale") { setDraft([d.start, q]); return; }
    if (d.kind === "image") { const img = d.base.image!; p.preview({ ...d.base, image: { ...img, x: img.x + q[0] - d.start[0], y: img.y + q[1] - d.start[1] } }); }
  };

  const up = () => {
    const d = drag.current; drag.current = null; setChip(null); setTick((t) => t + 1);   // draw again: the menu waits for the drag to end
    if (!d) return;
    if (d.kind === "seg" || d.kind === "node" || d.kind === "piece" || d.kind === "window" || d.kind === "image") {
      if (d.moved || d.kind === "image") p.commit(); else p.cancel();
      if (d.moved && d.to) p.onSel(d.kind === "seg" ? { kind: "seg", at: d.to } : { kind: "node", at: d.to });
      return;
    }
    if (d.kind === "rect") {
      const [a, b] = draft; setDraft([]);
      if (!a || !b || Math.abs(b[0] - a[0]) < 0.6 || Math.abs(b[1] - a[1]) < 0.6) return;
      const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
      const id = newId(plan);
      p.apply({ ...p.doc, plan: { ...plan, rooms: [...plan.rooms, { id, type: p.newType, polygon: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], windows: [] }] } });
      p.onSel({ kind: "room", id }); p.onTool("select"); return;
    }
    if (d.kind === "scale") { const [a, b] = draft; setDraft([]); if (a && b && Math.hypot(b[0] - a[0], b[1] - a[1]) * view.s > 12) p.onScaleLine(a, b); }
  };

  const closePoly = useCallback(() => {
    if (draft.length < 3) return;
    let pts = draft;
    if (polyArea(pts) < 0.5) { setDraft([]); return; }
    const sa = pts.reduce((s, a, i) => { const b = pts[(i + 1) % pts.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0);
    if (sa < 0) pts = [...pts].reverse();
    const id = newId(plan);
    p.apply({ ...p.doc, plan: { ...plan, rooms: [...plan.rooms, { id, type: p.newType, polygon: pts, windows: [] }] } });
    setDraft([]); p.onSel({ kind: "room", id }); p.onTool("select");
  }, [draft, plan, p]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, select, textarea")) return;
      if (e.key === "Escape") { setDraft([]); if (p.tool !== "select") p.onTool("select"); else if (menuOn && p.sel) setMenuOn(false); else p.onSel(null); }
      if ((e.key === "Delete" || e.key === "Backspace") && selNode >= 0) { e.preventDefault(); removeNode(selNode); }
      if (e.key.toLowerCase() === "r" && !e.ctrlKey && !e.metaKey && selPiece) { e.stopImmediatePropagation(); turnPiece(); }
      if (e.key === "Enter" && p.tool === "poly") closePoly();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [p, closePoly, menuOn, selNode, selPiece]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setDraft([]); }, [p.tool]);

  // ---- the selection's menu (ui ContextMenu, look "icons"), beside what is selected, not over it ---------------------------
  const closeMenu = useCallback(() => setMenuOn(false), []);
  const addPointAt = (s: Seg, at: Pt) => { const next = addPoint(plan, net, s, at); if (next !== plan) { p.apply({ ...p.doc, plan: next }); p.onSel({ kind: "node", at }); } };
  const removeNode = (kk: number) => { const next = removePoint(plan, net, kk); if (next) { p.apply({ ...p.doc, plan: next }); p.onSel(null); } else setNote("A room keeps at least three corners"); };
  const turnPiece = () => {
    if (!selPiece || p.sel?.kind !== "piece") return;
    if (isFitted(selPiece.step.furnitureName)) { setNote("A fitted kitchen stays where the engine puts it"); return; }
    const key = pieceKey(p.sel.room, selPiece.i, selPiece.step.furnitureName), mv = moveOf(p.doc.moves, p.sel.room, selPiece.i, selPiece.engine) ?? startMove(selPiece.engine);
    p.apply({ ...p.doc, moves: { ...(p.doc.moves ?? {}), [key]: { ...mv, rot: (mv.rot + 1) % 4 } } });
  };
  const resetPiece = () => {
    if (!selPiece || p.sel?.kind !== "piece") return;
    const m = { ...(p.doc.moves ?? {}) }; delete m[pieceKey(p.sel.room, selPiece.i, selPiece.step.furnitureName)]; p.apply({ ...p.doc, moves: m });
  };
  const sx = (q: Pt) => q[0] * view.s + view.tx, sy = (q: Pt) => -q[1] * view.s + view.ty;
  const selMenu = () => {
    const sel = p.sel; if (!sel) return null;
    const pick = (id: string, f: Record<string, () => void>) => f[id]?.();
    if (sel.kind === "seg" && selSeg) {
      const A = net.nodes[selSeg.a].at, B = net.nodes[selSeg.b].at, m: Pt = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], kd = segKind(selSeg), L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      // beside the line, never across it (ui lineSideMenu, in the drawing frame: y flipped); about 250 x 44 px the menu
      const Wc = host.current?.clientWidth ?? 1e4, Hc = host.current?.clientHeight ?? 1e4, s0 = view.s;
      const lm = lineSideMenu([A[0], -A[1]], [B[0], -B[1]], 1 / s0, { w: 250, h: 44 }, [(8 - view.tx) / s0, (8 - view.ty) / s0, (Wc - 8 - view.tx) / s0, (Hc - 8 - view.ty) / s0], 12, wallThickness(kd, W));
      const mx = lm.at[0] * s0 + view.tx, my = lm.at[1] * s0 + view.ty;
      const set = (kind: WallKind) => () => { if (KIND_GROUP(kind) !== KIND_GROUP(kd)) p.apply({ ...p.doc, plan: setSegKind(plan, A, B, kind) }); };
      const ent: MenuEntry[] = [
        { id: "info", label: KIND_NAME[kd], icon: "info" }, "-",
        { id: "facade", label: "Facade", icon: "wallFacade", checked: kd === "facade" },
        { id: "boundary", label: "Boundary wall (to the neighbour, the corridor or the core)", icon: "wallParty", checked: KIND_GROUP(kd) === "boundary" },
        { id: "inner", label: "Inner wall", checked: kd === "inner" }, "-",
        { ...CENTRE_LINE_ACTIONS.addPoint, label: "Add a point in the middle (double-click: where you click)" },
      ];
      return <ContextMenu x={mx} y={my} title={KIND_NAME[kd]} sub="Wall" facts={[["Length", `${L.toFixed(2)} m`], ["Thickness", `${wallThickness(kd, W).toFixed(2)} m`]]} entries={ent} onClose={closeMenu}
        onPick={(id) => pick(id, { facade: set("facade"), boundary: set("party"), inner: set("inner"), addPoint: () => addPointAt(selSeg, m) })} />;
    }
    if (sel.kind === "node" && selNode >= 0) {
      const at = net.nodes[selNode].at;
      return <ContextMenu x={sx(at) + 14} y={sy(at) - 48} title="Point" sub="Centre line" entries={[{ ...CENTRE_LINE_ACTIONS.removePoint, danger: true }]} onClose={closeMenu} onPick={() => removeNode(selNode)} />;
    }
    if (sel.kind === "window") {
      const w = windows.find((x) => x.id === sel.id && x.i === sel.i); if (!w) return null;
      const setW = (v: number | null) => p.apply({ ...p.doc, plan: setWindowWidth(plan, w.id, w.i, v) });
      return <ContextMenu x={w.centre[0] * view.s + view.tx + 16} y={w.centre[1] * view.s + view.ty - 52} title="Window" facts={[["Width", `${w.width.toFixed(2)} m${w.custom ? "" : ", as the engine assumes"}`]]}
        entries={[{ id: "info", label: "Window", icon: "info" }, "-", { id: "narrower", label: "Narrower by 10 cm", icon: "minus" }, { id: "wider", label: "Wider by 10 cm", icon: "plus" }, { id: "reset", label: "The width the engine assumes", icon: "reset", disabled: !w.custom }, "-", { ...PLAN_ACTIONS.delete }]}
        onClose={closeMenu} onPick={(id) => pick(id, { narrower: () => setW(Math.max(WIN_MIN, r4(w.width - 0.1))), wider: () => setW(Math.min(WIN_MAX, r4(w.width + 0.1))), reset: () => setW(null), delete: () => { p.apply({ ...p.doc, plan: deleteWindow(plan, w.id, w.i) }); p.onSel(null); } })} />;
    }
    if (sel.kind === "door") {
      const d = doors.find((x) => x.pts.includes(sel.pts[0])); if (!d) return null;
      return <ContextMenu x={d.at[0] * view.s + view.tx + 16} y={d.at[1] * view.s + view.ty - 52} title={d.entrance ? "Entrance" : "Door"} entries={[{ ...PLAN_ACTIONS.delete }]} onClose={closeMenu} onPick={() => p.onDelete()} />;
    }
    if (sel.kind === "room") {
      const r = plan.rooms.find((x) => x.id === sel.id); if (!r) return null;
      const b = bounds(r.polygon), v = p.verdict[r.id];
      return <ContextMenu x={sx([b.x1, b.y1]) + 10} y={sy([b.x1, b.y1])} title={roomLabel(r.type)} sub={`${polyArea(r.polygon).toFixed(1)} m²`} facts={v ? [["Score", v.ok ? v.score.toFixed(0) : "fails"]] : undefined}
        entries={[{ id: "info", label: roomLabel(r.type), icon: "info" }, "-", { ...PLAN_ACTIONS.delete, label: "Delete the room" }]} onClose={closeMenu} onPick={(id) => { if (id === "delete") p.onDelete(); }} />;
    }
    if (sel.kind === "piece" && selPiece) {
      const b = bounds(selPiece.step.smallBbox), fitted = isFitted(selPiece.step.furnitureName), s0 = { room: sel.room, i: sel.i, name: sel.name };
      return <ContextMenu x={sx([b.x1, b.y1]) + 12} y={sy([b.x1, b.y1]) - 8} title={pieceName(selPiece.step.furnitureName)} sub={selPiece.moved ? "placed by hand" : "placed by the engine"}
        entries={[
          { id: "turn", label: fitted ? "A fitted kitchen stays where the engine puts it" : "Turn 90°", icon: "rotate", keys: "R", disabled: fitted },
          { id: "reset", label: "Back to the engine's place", icon: "reset", disabled: !selPiece.moved }, "-",
          { id: "edit", label: "Edit this variant…", icon: "edit" },
          { id: "newVariant", label: "New variant from this…", icon: "duplicate" },
          { id: "rules", label: "Show it in the Furnishing rules", icon: "info" },
        ]}
        onClose={closeMenu} onPick={(id) => pick(id, { turn: turnPiece, reset: resetPiece, edit: () => p.onPiece("edit", s0), newVariant: () => p.onPiece("newVariant", s0), rules: () => p.onPiece("rules", s0) })} />;
    }
    return null;
  };

  // ---- drawing --------------------------------------------------------------------------------------------------
  const selRoom = p.sel?.kind === "room" ? p.sel.id : null;
  const failed = (id: string) => p.verdict[id] && !p.verdict[id].ok;
  const img = p.doc.image;
  const cursorStyle = drag.current?.kind === "pan" ? "grabbing" : drag.current?.kind === "piece" ? "grabbing" : p.tool === "select" ? (!hover ? "default" : hover.kind === "node" ? "move" : hover.kind === "piece" ? (hover.fitted ? "not-allowed" : "grab") : hover.kind === "seg" ? "pointer" : Math.abs(hover.s.n[0]) > Math.abs(hover.s.n[1]) ? "ew-resize" : "ns-resize") : p.tool === "image" ? "move" : "crosshair";
  const scoreFill = (id: string) => { const v = p.verdict[id]; return v ? rampColour(v.ok ? v.score : 0, 0, 100) : undefined; };

  // doors: one per group, drawn on the room it opens into (the engine's door gives the room and the hinge); a door
  // alone on a wall that is not inner is the apartment's entrance
  const doors = doorGroups(plan).map((g, gi) => {
    let into = -1, at: Pt = plan.doors[g.pts[0]], hinge: "start" | "end" = "start", width: number | undefined;
    for (const [id, v] of Object.entries(p.verdict)) {
      const dd = v.out.doors?.find((x) => g.pts.some((i) => Math.hypot((x.rect[0][0] + x.rect[1][0]) / 2 - plan.doors[i][0], (x.rect[0][1] + x.rect[1][1]) / 2 - plan.doors[i][1]) < 0.02));
      if (!dd) continue;
      into = plan.rooms.findIndex((r) => r.id === id);
      const mid: Pt = [(dd.rect[0][0] + dd.rect[1][0]) / 2, (dd.rect[0][1] + dd.rect[1][1]) / 2], h = dd.hingeAtIndex === 0 ? dd.rect[0] : dd.rect[1];
      at = mid; width = dd.width;
      const e = nearestEdge(plan, mid, plan.panel + 0.05, id);   // the engine's door may sit on the far face of the wall
      if (e) { const r = plan.rooms[into], a = D(r.polygon[e.edge]), b = D(r.polygon[(e.edge + 1) % r.polygon.length]), u = [b[0] - a[0], b[1] - a[1]], hd = D(h), md = D(mid); hinge = (hd[0] - md[0]) * u[0] + (hd[1] - md[1]) * u[1] < 0 ? "start" : "end"; }
      break;
    }
    let edge = -1;
    if (into < 0) { const e = nearestEdge(plan, at, 0.03); if (!e) return null; into = plan.rooms.findIndex((r) => r.id === e.room); edge = e.edge; }
    else { const e = nearestEdge(plan, at, plan.panel + 0.05, plan.rooms[into].id); if (!e) return null; edge = e.edge; at = e.foot; }
    const kind: WallKind = kindAt(R, kindOf, into, edge, D(at));
    const entrance = g.pts.length === 1 && kind !== "inner";
    const r = plan.rooms[into];
    // on an open side (two rooms touching, no wall) the archive's door is a passage: nothing to draw
    if (onOpenSide(R, D(at))) return null;
    const band = bandOf(W, kind);
    return { key: gi, pts: g.pts, room: R[into], at: D(at), band, into: roomGroup(r.type), floor: p.scoreView ? scoreFill(r.id) : undefined, entrance, hinge, width: entrance ? undefined : width };
  }).filter((x): x is NonNullable<typeof x> => !!x);

  const freeFor = (id: string) => (placedOf[id] ?? []).filter((x) => x.step.bbox?.length).map((x) => <path key={id + "z" + x.i} className="st-plan-free" fillRule="evenodd" d={path(x.step.bbox) + path(x.step.smallBbox)} />);
  const all = plan.rooms.flatMap((r) => r.polygon.map(D));
  const bb = all.length ? (() => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of all) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } return { x0, y0, x1, y1 }; })() : null;
  const out = W.side === "inner" ? W.facade : W.side === "mid" ? W.facade / 2 : 0;
  const selWin = p.sel?.kind === "window" ? windows.find((w) => w.id === (p.sel as { id: string }).id && w.i === (p.sel as { i: number }).i) : undefined;
  const selDoor = p.sel?.kind === "door" ? doors.find((d) => d.pts.includes((p.sel as { pts: number[] }).pts[0])) : undefined;

  // level 3: the openings where the walls' cut turns at the jambs (memoised on their geometry: panning re-renders often)
  const openKey = lv === 3 ? JSON.stringify([doors.map((d) => [d.at, d.width, d.band, d.hinge, d.entrance]), windows.map((w) => [w.ri, w.centre, w.width]), winBand, R]) : "";
  const openings = useMemo(() => lv !== 3 ? [] : [
    ...windows.map((w) => windowDetail(R[w.ri], w.centre, w.width, winBand).opening),
    ...doors.map((d) => doorShape(d.room, d.at, d.width ?? (d.entrance ? 1 : 0.9), d.band, d.hinge).opening),
  ], [openKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={host} className="st-stage-fill fu-canvas" onPointerLeave={() => setCursor(null)} onContextMenu={(e) => e.preventDefault()}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("[data-ui]")) return;
        if (p.tool === "poly") { closePoly(); return; }
        // a double-click on a centre line adds a control point there
        if (p.tool !== "select") return;
        const q = toW(e.clientX, e.clientY); if (nodeHit(q) >= 0) return;
        const s = segHit(q); if (!s) return;
        addPointAt(s, toSeg(q, net.nodes[s.a].at, net.nodes[s.b].at).foot);
      }}>
      <ZoomCanvas onView={setView} bounds={fitBounds} fitKey={p.fitKey} pad={90} footClear={48} legend={p.legend}
        kinds={<KindLegend kinds={["facade", "party", "inner"]} labels={{ party: "boundary wall" }} />} cursor={cursorStyle} level={(_z, s) => (detailLevel(1 / s) === 3 ? "detail" : "furniture")}
        onPointer={(kind, _q, e) => { if (kind === "down") return down(e); if (kind === "move") move(e); else up(); return true; }}
        overlay={() => <div data-ui style={{ display: "contents" }}>
      {menuOn && !drag.current && p.tool === "select" ? selMenu() : null}
      {chip && cursor ? <div className="fu-chip" style={{ left: X(cursor[0]) + 16, top: Y(cursor[1]) + 16 }}>{chip}</div> : null}
      {note ? <div className="fu-hint fu-note-hint" data-ui>{note}</div>
        : p.tool === "poly" && draft.length ? <div className="fu-hint" data-ui>Click to add corners · click the first corner, double-click or Enter to close · Shift for a free angle · Esc to cancel</div>
        : p.tool === "select" && (p.sel?.kind === "seg" || p.sel?.kind === "node" || p.sel?.kind === "room") && !drag.current ? <div className="fu-hint" data-ui>Click a centre line, drag its handle to move the wall · drag a point · double-click a centre line to add a point · Delete removes the selected point</div>
        : p.tool === "select" && p.sel?.kind === "piece" && !drag.current ? <div className="fu-hint" data-ui>Drag the piece to place it by hand · R turns it · the engine checks its rules</div>
        : p.tool === "rect" ? <div className="fu-hint" data-ui>Drag to draw a room · it snaps to the walls of the rooms around it</div>
        : p.tool === "door" ? <div className="fu-hint" data-ui>Click on a wall to place a door</div>
        : p.tool === "window" ? <div className="fu-hint" data-ui>Click on a facade wall to add a window</div>
        : p.tool === "scale" && !p.scaleLine ? <div className="fu-hint" data-ui>Drag along a length you know on the image, a wall or a dimension</div>
        : p.tool === "image" ? <div className="fu-hint" data-ui>Drag to move the image under the plan</div> : null}
        </div>}>
        {() => <>
          {img ? <image href={img.src} x={img.x} y={-img.y} width={img.w * img.m} height={img.h * img.m} opacity={img.opacity} preserveAspectRatio="none" style={{ pointerEvents: "none" }} /> : null}
          <PlanDefs k={k} />
          {plan.rooms.map((r, i) => {
            const fill = p.scoreView ? scoreFill(r.id) : undefined;
            return <path key={"r" + r.id} className={"st-plan-room" + (p.scoreView && !fill ? " faded" : "")} data-room={roomGroup(r.type)} d={dpath(R[i])} style={fill ? { fill } : undefined} />;
          })}
          <g className={"st-lod" + (lv === 3 ? " st-plan-d3" : "")} key={"lod" + lv}>
          <PlanWalls rooms={R} {...opts} detail={lv === 3 ? "buildup" : "solid"} k={k} openings={lv === 3 ? openings : undefined} gridOrigin={[0, 0]}
            under={lv === 3 ? windows.map((w) => <PlanWindow key={w.id + w.i} room={R[w.ri]} centre={w.centre} width={w.width} band={winBand} detail="cut" k={k} part="paper" />) : undefined} />
          <PlanOpenSides rooms={R} k={k} />
          {windows.map((w) => <PlanWindow key={w.id + w.i} room={R[w.ri]} centre={w.centre} width={w.width} band={winBand} detail={lv === 3 ? "cut" : "plain"} k={k} part={lv === 3 ? "lines" : "all"} />)}
          {doors.map((d) => <PlanDoor key={d.key} room={d.room} at={d.at} band={d.band} into={d.into} floor={d.floor} entrance={d.entrance} hinge={d.hinge} width={d.width} k={k} />)}
          {lv >= 2 ? plan.rooms.flatMap((r) => (placedOf[r.id] ?? []).map((x) => {
            const pk = pieceKey(r.id, x.i, x.step.furnitureName), a = motion.m[pk];
            const cls = "st-plan-furniture" + (x.step.replaces || p.bad[pk] ? " fallback" : "");
            const style = a ? ({ animationDelay: `${a.d}ms`, "--fu-dx": a.dx ?? 0, "--fu-dy": a.dy ?? 0 } as CSSProperties) : undefined;
            return <g key={pk + (a ? ":" + motion.gen : "")} className={a ? (a.dx != null ? "fu-glide" : "fu-settle") : undefined} style={style}>
              {x.step.geometry.map((g, j) => <path key={j} className={cls} style={a ? { animationDelay: `${a.d}ms` } : undefined} d={path(g.points, g.closed)} />)}
            </g>;
          })) : null}
          {lv >= 2 ? (p.zones ? plan.rooms.flatMap((r) => freeFor(r.id)) : selRoom ? freeFor(selRoom) : selPiece && p.sel?.kind === "piece" ? <path className="st-plan-free" fillRule="evenodd" d={path(selPiece.step.bbox) + path(selPiece.step.smallBbox)} /> : null) : null}
          </g>
          {plan.rooms.map((r, i) => {
            const b = bounds(r.polygon); if ((b.x1 - b.x0) * view.s < 52 || (b.y1 - b.y0) * view.s < 30) return null;
            const c = D(centroid(R[i].map(D))), v = p.verdict[r.id], fill = scoreFill(r.id);
            return <PlanLabel key={"l" + r.id} x={c[0]} y={c[1]} name={roomLabel(r.type)} group={roomGroup(r.type)} k={k} area={polyArea(r.polygon).toFixed(1)}
              score={v && (lv >= 2 || p.scoreView) ? (v.ok ? v.score.toFixed(0) : "fails") : undefined} scoreFill={p.scoreView ? "transparent" : fill} floor={p.scoreView ? fill : undefined} />;
          })}
          {plan.rooms.map((r, i) => (failed(r.id) ? <path key={"f" + r.id} className="st-plan-over" d={dpath(R[i])} /> : null))}
          {selRoom ? (() => { const i = plan.rooms.findIndex((x) => x.id === selRoom); return i >= 0 ? <path className="st-plan-selected" d={dpath(R[i])} /> : null; })() : null}
          {selPiece ? <path className="st-plan-selected" d={path(selPiece.step.smallBbox)} /> : null}
          {/* the walls' centre lines and their control points: what the walls are edited by (ui PlanCentreLines); the ghost
              square where a double-click adds a point */}
          {p.tool === "select" ? (
            <PlanCentreLines net={{ nodes: net.nodes, segs: net.segs.map((s) => ({ id: s.id, a: s.a, b: s.b, kind: segKind(s) })) }} k={k} yUp
              selectedSeg={selSeg ? net.segs.indexOf(selSeg) : null} selectedNode={selNode >= 0 ? selNode : null}
              hoverSeg={hover?.kind === "seg" && !drag.current ? net.segs.indexOf(hover.s) : null} hoverNode={hover?.kind === "node" ? hover.k : null}
              ghost={hover?.kind === "seg" && !drag.current && cursor ? toSeg(cursor, net.nodes[hover.s.a].at, net.nodes[hover.s.b].at).foot : null} />
          ) : null}
          {selWin ? <path className="st-plan-selected" d={dpath(selWin.shape.opening)} /> : null}
          {selDoor ? <path className="st-plan-selected" d={dpath(doorShape(selDoor.room, selDoor.at, selDoor.width ?? (selDoor.entrance ? 1 : 0.9), selDoor.band, selDoor.hinge).opening)} /> : null}
          {p.lit ? (() => { const i = plan.rooms.findIndex((x) => x.id === p.lit); return i >= 0 ? <path className="fu-lit" d={dpath(R[i])} /> : null; })() : null}
          {draft.length && p.tool === "rect" ? <path className="fu-draft" d={path([draft[0], [draft[1][0], draft[0][1]], draft[1], [draft[0][0], draft[1][1]]])} /> : null}
          {draft.length && p.tool === "poly" ? <path className="fu-draft" d={path(cursor ? [...draft, snapPt(cursor)] : draft, false)} /> : null}
          {p.tool === "scale" && (draft.length === 2 || p.scaleLine) ? (() => { const [a, b] = draft.length === 2 ? draft : p.scaleLine!; return <g className="fu-scale"><path d={path([a, b], false)} /><circle cx={a[0]} cy={-a[1]} r={6 * k} /><circle cx={b[0]} cy={-b[1]} r={6 * k} /></g>; })() : null}
          {bb ? <>
            <PlanDimension a={[bb.x1 + out, bb.y1 + out]} b={[bb.x0 - out, bb.y1 + out]} k={k} offset={22} />
            <PlanDimension a={[bb.x0 - out, bb.y1 + out]} b={[bb.x0 - out, bb.y0 - out]} k={k} offset={22} />
          </> : null}
        </>}
      </ZoomCanvas>
      <div data-ui style={{ display: "contents" }}>{p.children}</div>
    </div>
  );
}

export type { Plan };
