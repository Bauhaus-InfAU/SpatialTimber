// Setting up a building on a canvas (lifted from the Apartment Mix's App.tsx and plan.tsx, behaviour unchanged; H22,
// 2026-12-13): floor 1 is the building to edit, its outline with the outline editor, its cores and columns always shown
// as editable (dragged: a core along its facade, a column along the facade; a click opens its menu beside it, a
// right-click anywhere the full list), the floors below as greyed copies. The app keeps the Building in its state; every
// change comes through onChange (live while a drag goes on).
import { useMemo, useRef, useState } from "react";
import type { CSSProperties, MouseEvent as RMouseEvent, PointerEvent as RPointerEvent, ReactNode } from "react";
import { useOutlineEditor } from "../outlineEdit";
import type { EditOutline, OutlineShape } from "../outlineEdit";
import { ContextMenu } from "../menu";
import type { MenuEntry } from "../menu";
import { PlanColumns, PlanCore, PlanFloorTag, PlanHandles } from "../planDraw";
import type { Pt } from "../planGeom";
import type { CanvasView } from "../interior";
import { projectToFacade } from "../../../engines/apartment-mix/apartment-mix-app/src/supports";
import { CORE_NAME, PRESETS, boxOf, buildingOf, contourOf, coreMoved, fl, floorDy, handId, placeColumns, removeCore, replace, setCoreType, snap } from "./model";
import type { Building, CoreSettings, CoreTypeId, Facing, Preset, Shape, SupportPoint } from "./model";

/** What is picked on floor 1 (an app's layer section can follow it). */
export type BuildingPart = "outline" | "cores" | "supports";
type Drag = { kind: "core"; j: number; from: Pt; base: Building; axis: "x" | "y"; moved: boolean } | { kind: "col"; i: number; base: Building; moved: boolean };
type Menu = { x: number; y: number; on: "building" | "core" | "column"; i: number; look: "icons" | "list" };

const coreEntry = (r: Pt[], floorBox: { y: number; h: number }) => { const b = boxOf(r); return b.y + b.h / 2 < floorBox.y + floorBox.h / 2 ? "bottom" as const : "top" as const; };
const coreKind = (s: Shape) => (s.coreType === "twin-lift" ? "twin-lift" : "stair-wrap");

export function useBuildingSetup({ value: b, onChange, disabled = false, presets = PRESETS, onPreset, onDrawn, onFit, onSelect, columnState }: {
  value: Building;
  /** Every change; `live` while a core or a column is dragged (no need to clear results until it ends). */
  onChange: (next: Building, how?: { live?: boolean }) => void;
  /** While the app runs: nothing on floor 1 reacts. */
  disabled?: boolean;
  presets?: Preset[];
  /** A preset was chosen (take its floor count, refit the view). */
  onPreset?: (p: Preset) => void;
  /** A drawn outline closed. */
  onDrawn?: () => void;
  /** Refit the view: a preset chosen or a drawing closed (bump the ZoomCanvas fitKey). */
  onFit?: () => void;
  /** A part of the building picked (or null). */
  onSelect?: (part: BuildingPart | null) => void;
  /** A column's state from the app's result (served, unserved, awkward). */
  columnState?: (id: string) => "served" | "unserved" | "awkward" | undefined;
}) {
  const latest = useRef(b); latest.current = b;
  const [selCore, setSelCore] = useState<number | null>(null);
  const [selCol, setSelCol] = useState<number | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const drag = useRef<Drag | null>(null);
  const viewRef = useRef<CanvasView>({ s: 20, tx: 0, ty: 0 }), kRef = useRef(0.05);
  const host = useRef<HTMLDivElement>(null);
  const change = (next: Building) => onChange(next);
  const pick = (part: BuildingPart | null) => onSelect?.(part);

  const addColumnOn = (side: number) => {
    const o = b.outline.points, a = o[side], c = o[(side + 1) % o.length], m = { x: snap((a[0] + c[0]) / 2), y: snap((a[1] + c[1]) / 2) };
    const p = projectToFacade([contourOf(o)], m);
    if (p) change({ ...b, columns: [...b.columns, { id: handId(), x: p.point.x, y: p.point.y }], withColumns: true, handColumns: b.handColumns + 1, preset: "own" });
  };
  const editor = useOutlineEditor({
    value: b.outline, onChange: (o: EditOutline) => change(replace(latest.current, { outline: o })), entrance: false, kinds: [],
    sideEntries: () => [{ id: "column", label: "Add a column here", icon: "plus" }],
    onSidePick: (id, side) => { if (id === "column") addColumnOn(side); },
    onDrawn: () => { onDrawn?.(); onFit?.(); pick(null); },
  });
  const shapes: OutlineShape[] = useMemo(() => presets.map((p) => ({ id: p.key, title: p.name, sub: `${p.size} m`, outline: buildingOf(p).outline })), [presets]);
  const closed = editor.drawing || b.outline.points.length < 4;

  // ---- actions (for the app's panel) ----
  const choosePreset = (key: string) => { const p = presets.find((x) => x.key === key); if (!p) return; editor.cancelDraw(); change(buildingOf(p)); onPreset?.(p); onFit?.(); };
  const startDraw = () => { editor.startDraw(); change(b); pick("outline"); };
  const setCores = (patch: Partial<CoreSettings>) => change(replace(b, { core: { ...b.core, ...patch } }));
  const setFacing = (f: Facing) => change(replace(b, { facing: f }));
  const setColumns = (on: boolean) => change(replace(b, { withColumns: on }));
  const resetColumns = () => change({ ...b, columns: placeColumns(b.outline.points, b.cores, b.facing), handColumns: 0 });
  const resetCores = () => change(replace(b, {}));
  const select = (part: { core?: number | null; column?: number | null } | null) => { setSelCore(part?.core ?? null); setSelCol(part?.column ?? null); if (!part) { editor.select(null); setMenu(null); } };

  // ---- floor 1: cores and columns picked and dragged ----
  const onCoreDown = (j: number, e: RPointerEvent) => {
    if (disabled || !host.current) return;
    const r = viewRef.current, hb = host.current.getBoundingClientRect();
    const q: Pt = [(e.clientX - hb.left - r.tx) / r.s, (e.clientY - hb.top - r.ty) / r.s];
    const cb = boxOf(b.cores[j].points.map(fl)), ob = boxOf(b.outline.points.map((p) => [p[0], -p[1]] as Pt));
    const onLong = Math.abs(cb.y - ob.y) < 1e-6 || Math.abs(cb.y + cb.h - (ob.y + ob.h)) < 1e-6;
    drag.current = { kind: "core", j, from: q, base: b, axis: onLong ? "x" : "y", moved: false };
    try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    editor.select(null); setSelCore(j); setSelCol(null); pick("cores"); setMenu(null);
  };
  const onColumnDown = (i: number, e: RPointerEvent) => {
    if (disabled) return;
    drag.current = { kind: "col", i, base: b, moved: false };
    try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    editor.select(null); setSelCol(i); setSelCore(null); pick("supports"); setMenu(null);
  };
  const openAt = (on: "core" | "column", i: number) => {
    const v = viewRef.current, cur = latest.current;
    if (on === "core") { const r = boxOf(cur.cores[i].points.map(fl)), top = r.y * v.s + v.ty - 52; setMenu({ x: (r.x + r.w) * v.s + v.tx + 12, y: top < 84 ? (r.y + r.h) * v.s + v.ty + 12 : top, on, i, look: "icons" }); }   // below the core when a run button is above it
    else { const p = cur.columns[i]; setMenu({ x: p.x * v.s + v.tx + 16, y: -p.y * v.s + v.ty - 52, on, i, look: "icons" }); }
  };
  const dragPointer = (kind: "down" | "move" | "up", q: Pt): boolean => {
    const d = drag.current;
    if (!d) return false;
    if (kind === "move") {
      if (d.kind === "core") {
        const dv = snap(d.axis === "x" ? q[0] - d.from[0] : -(q[1] - d.from[1]));
        const base = d.base.cores[d.j], ob = boxOf(d.base.outline.points), cb = boxOf(base.points.map((p) => [p.x, p.y] as Pt));
        const lo = d.axis === "x" ? ob.x - cb.x : ob.y - cb.y, hi = d.axis === "x" ? ob.x + ob.w - (cb.x + cb.w) : ob.y + ob.h - (cb.y + cb.h);
        const t = Math.max(lo, Math.min(hi, dv));
        const moved = { ...base, points: base.points.map((p) => (d.axis === "x" ? { x: p.x + t, y: p.y } : { x: p.x, y: p.y + t })) };
        if (t !== 0) d.moved = true;
        onChange({ ...d.base, cores: d.base.cores.map((c, j) => (j === d.j ? moved : c)) }, { live: true });
      } else {
        const p = projectToFacade([contourOf(d.base.outline.points)], { x: q[0], y: -q[1] });
        if (p) { d.moved = true; onChange({ ...d.base, columns: d.base.columns.map((c, i) => (i === d.i ? { ...c, x: p.point.x, y: p.point.y } : c)) }, { live: true }); }
      }
      return true;
    }
    if (kind === "up") {
      drag.current = null;
      if (!d.moved) { openAt(d.kind === "core" ? "core" : "column", d.kind === "core" ? d.j : d.i); return true; }
      const cur = latest.current;
      change(d.kind === "col" ? { ...cur, handColumns: cur.handColumns + 1, preset: "own" } : coreMoved(cur, d.j, d.base.cores[d.j]));
      return true;
    }
    return true;
  };

  // ---- the menus: a click on a core or a column opens its menu beside it (icons); a right-click anywhere the full
  // list (the building, a core, a column). Sides and points: the outline editor's own menu.
  const hitAt = (q: Pt): { on: "core" | "column"; i: number } | null => {
    const k = kRef.current;
    const ci = b.columns.findIndex((p) => Math.hypot(p.x - q[0], -p.y - q[1]) < 10 * k);
    if (ci >= 0) return { on: "column", i: ci };
    const cj = b.cores.findIndex((s) => { const r = boxOf(s.points.map(fl)); return q[0] >= r.x && q[0] <= r.x + r.w && q[1] >= r.y && q[1] <= r.y + r.h; });
    return cj >= 0 ? { on: "core", i: cj } : null;
  };
  const menuEntries = (m: Menu): { title: string; sub?: string; entries: MenuEntry[] } => {
    if (m.on === "core") {
      const t = (b.cores[m.i]?.coreType ?? "stair-wrap") as CoreTypeId;
      return { title: `Core ${m.i + 1}`, sub: CORE_NAME[t], entries: [{ title: "Stair" }, ...(["stair-wrap", "twin-lift"] as CoreTypeId[]).map((x) => ({ id: `type:${x}`, label: CORE_NAME[x], checked: t === x })), "-", { id: "core-add", label: "Add another core", icon: "duplicate" }, { id: "core-remove", label: "Remove the core", icon: "bin", danger: true, disabled: b.cores.length <= 1 }] };
    }
    if (m.on === "column") return { title: `Column ${m.i + 1}`, sub: "drag it along the facade", entries: [{ id: "col-remove", label: "Remove the column", icon: "bin", danger: true }] };
    const own = editor.outlineEntries(shapes);
    return { title: "Your building", entries: [...own.slice(0, -1), { title: "Add" }, { id: "core-add", label: "A core", icon: "plus" }, { id: "cols", label: "Columns along all facades", icon: "plus" }, { id: "cols-off", label: "Remove all columns", icon: "bin", disabled: !b.columns.length }, "-", own[own.length - 1]] };
  };
  const onMenu = (id: string) => {
    const m = menu; setMenu(null);
    if (id.startsWith("shape:")) return choosePreset(id.slice(6));
    if (id === "draw") return startDraw();
    if (id.startsWith("type:") && m) return change(setCoreType(b, m.i, id.slice(5) as CoreTypeId));
    if (id === "core-add") return setCores({ count: Math.min(4, b.core.count + 1) });
    if (id === "core-remove" && m) { setSelCore(null); return change(removeCore(b, m.i)); }
    if (id === "cols") return setColumns(true);
    if (id === "cols-off") return setColumns(false);
    if (id === "col-remove" && m) { change({ ...b, columns: b.columns.filter((_c, i) => i !== m.i), handColumns: b.handColumns + 1, preset: "own" }); setSelCol(null); }
  };

  // ---- what the app puts where ----
  const worldOf = (e: RMouseEvent): Pt | null => { if (!host.current) return null; const r = host.current.getBoundingClientRect(), v = viewRef.current; return [(e.clientX - r.left - v.tx) / v.s, (e.clientY - r.top - v.ty) / v.s]; };
  /** Spread on the element that holds the ZoomCanvas (the stage): double-click to draw, right-click for the menu. */
  const hostProps = {
    ref: host,
    onDoubleClick: (e: RMouseEvent) => { if ((e.target as HTMLElement).closest("[data-ui]") || disabled) return; const q = worldOf(e); if (q) editor.doubleClick(q, 1 / viewRef.current.s); },
    onContextMenu: (e: RMouseEvent) => {
      e.preventDefault();
      if ((e.target as HTMLElement).closest("[data-ui]") || editor.drawing || disabled || !host.current) return;
      const q = worldOf(e); if (!q) return;
      const r = host.current.getBoundingClientRect(), hit = hitAt(q); editor.select(null);
      setMenu({ x: e.clientX - r.left, y: e.clientY - r.top, on: hit?.on ?? "building", i: hit?.i ?? 0, look: "list" });
      if (hit?.on === "core") { setSelCore(hit.i); pick("cores"); } else if (hit?.on === "column") { setSelCol(hit.i); pick("supports"); }
    },
  };
  /** ZoomCanvas onPointer: a core or column drag first, then the outline editor. */
  const onPointer = (kind: "down" | "move" | "up", q: Pt, e: RPointerEvent): boolean => dragPointer(kind, q) || (!disabled && editor.pointer(kind, q, kRef.current, e));
  /** ZoomCanvas onBackground. */
  const onBackground = () => { editor.select(null); setSelCore(null); setSelCol(null); setMenu(null); };
  /** ZoomCanvas onView. */
  const onView = (v: CanvasView) => { viewRef.current = v; };
  /** Floor 1's editing in the drawing (pass the canvas's k): the outline editor, the cores, columns and corners. */
  const layer = (k: number, opts?: { columnState?: (id: string) => "served" | "unserved" | "awkward" | undefined }): ReactNode => {
    kRef.current = k;
    return <>
      {!disabled ? editor.layer(k, { placed: !editor.drawing, dims: true }) : null}
      {!disabled && !closed ? <EditLayer b={b} k={k} selCore={selCore} selColumn={selCol} onCoreDown={onCoreDown} onColumnDown={onColumnDown} columnState={opts?.columnState ?? columnState} /> : null}
    </>;
  };
  /** The overlay (pass ZoomCanvas overlay's view and the stage size): the outline editor's menu and the building menu. */
  const overlay = (view: CanvasView, size: { w: number; h: number }): ReactNode => {
    viewRef.current = view;
    return <div data-ui>
      {editor.menu(view, size)}
      {menu ? (() => { const m = menuEntries(menu); return <ContextMenu look={menu.look} x={menu.x} y={menu.y} title={m.title} sub={m.sub} entries={m.entries} onPick={onMenu} onClose={() => setMenu(null)} />; })() : null}
    </div>;
  };
  return {
    editor, shapes, closed, selCore, selColumn: selCol, select,
    choosePreset, startDraw, setCores, setFacing, setColumns, resetColumns, resetCores, addColumnOn,
    hostProps, onPointer, onBackground, onView, layer, overlay,
  };
}
export type BuildingSetup = ReturnType<typeof useBuildingSetup>;

/** Floor 1's editing layer, always on, bigger and always visible so it is clear these
 *  are there to be edited: the outline's corners as handles, the cores in clay with their handles, every column marked
 *  editable. A press on a core or a column starts its drag (a click opens its menu). */
function EditLayer({ b, k, selCore, selColumn, onCoreDown, onColumnDown, columnState }: { b: Building; k: number; selCore: number | null; selColumn: number | null; onCoreDown: (j: number, e: RPointerEvent) => void; onColumnDown: (i: number, e: RPointerEvent) => void; columnState?: (id: string) => "served" | "unserved" | "awkward" | undefined }) {
  const all = b.cores.flatMap((s) => s.points.map(fl));
  const box = all.length ? boxOf(all) : { y: 0, h: 0 };
  const hit: CSSProperties = { pointerEvents: "all" };
  return (
    <g>
      {b.cores.map((s, j) => { const r = s.points.map(fl), bb = boxOf(r); return (
        <g key={s.id} className="st-bld-core" onPointerDown={(e) => { if (e.button === 0) { e.stopPropagation(); onCoreDown(j, e); } }}>
          <rect x={bb.x} y={bb.y} width={bb.w} height={bb.h} fill="transparent" style={hit} />
          <PlanCore x={bb.x} y={bb.y} w={bb.w} h={bb.h} k={k} type={coreKind(s)} entry={coreEntry(r, box)} selected={selCore === j} onHandleDown={(_end, e) => { e.stopPropagation(); onCoreDown(j, e); }} />
        </g>); })}
      <PlanColumns points={b.columns.map((p) => ({ id: p.id, at: fl(p), state: columnState?.(p.id) }))} k={k} level={0} editable selected={selColumn} onPick={(i, e) => { e.stopPropagation(); onColumnDown(i, e); }} />
      <PlanHandles points={b.outline.points.map((p) => [p[0], -p[1]] as Pt)} k={k} />
    </g>
  );
}

/** The floors still to come while the building is set up: floor 1's slab, cores and columns greyed, at their places
 *  below floor 1 (floors 2 .. `floors`), each with its tag; and floor 1's own tag. */
export function BuildingGhosts({ b, floors, k, tag = (n) => `Floor 1 of ${n} · set up the building here` }: { b: Building; floors: number; k: number; tag?: (floors: number) => string }) {
  const o = b.outline.points.map((p) => [p[0], -p[1]] as Pt);
  if (o.length < 3) return null;
  const bb = boxOf(o);
  return <>
    <PlanFloorTag x={bb.x} y={bb.y} text={tag(floors)} k={k} />
    {Array.from({ length: Math.max(0, floors - 1) }, (_, j) => <Ghost key={j} outline={o} cores={b.cores} columns={b.columns} i={j + 1} dy={floorDy(j + 1, bb.h)} k={k} />)}
  </>;
}
function Ghost({ outline, cores, columns, i, dy, k }: { outline: Pt[]; cores: Shape[]; columns: SupportPoint[]; i: number; dy: number; k: number }) {
  const T = (q: Pt): Pt => [q[0], q[1] + dy];
  const o = outline.map(T), bb = boxOf(o);
  const d = "M" + o.map((q) => `${+q[0].toFixed(3)} ${+q[1].toFixed(3)}`).join("L") + "Z";
  return (
    <g>
      <g className="st-bld-ghost">
        <path className="st-plan-common" d={d} />
        {cores.map((s, j) => { const b = boxOf(s.points.map(fl).map(T)); return <PlanCore key={j} x={b.x} y={b.y} w={b.w} h={b.h} k={k} type={coreKind(s)} entry={b.y + b.h / 2 < bb.y + bb.h / 2 ? "bottom" : "top"} />; })}
        <PlanColumns points={columns.map((p) => ({ id: p.id, at: T(fl(p)) }))} k={k} level={0} />
      </g>
      <PlanFloorTag x={bb.x} y={bb.y} text={`Floor ${i + 1} · as floor 1`} k={k} />
    </g>
  );
}
