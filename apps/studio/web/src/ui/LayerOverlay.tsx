/** @jsxRuntime automatic */
// The building's layers on the plan (IN93, H328 package D; studio/buildingLayers.ts): one SVG over both canvases of the plan, in
// their shared view (ui/fit.ts `viewBoxOf`), so it stands over every step (Floor on her canvas, Apartments and Walls on
// the design canvas). With no layer open it only holds thin hit areas on the building's elements of the first floor: a
// click on a core, a support or the outline's edge opens that layer. With a layer open it draws that layer in orange on
// every floor shown and makes it editable on the first floor: the outline's edges and corners dragged (on the grid,
// the edge lengths beside the edges while one is dragged; H365: a double-click on an edge adds a corner, on a corner
// removes it; edges lined up take the step between them away, studio/buildingLayers.ts), the cores dragged, selected and deleted (their sizes shown),
// the supports dragged along the facades, added by a click on a facade, selected and deleted. A drag is drawn here and
// sent once when the pointer is let go, so it is one change of the building (one step of the one undo; the supports'
// change keeps the design, IN94). Every other click passes through to the canvas below.
// 2026-12-15 (the board "The outline's size check in 2D"): while the Outline layer is open the outline as shown (the
// drag's too) is measured live against the structure model's frame (building/outlineCheck.ts `sizeCheck`, as the
// structure code counts it); too large, ui's PlanTooLarge draws it in caution (the part beyond the frame hatched, the
// frame dotted at its corner, the line by how much) over the dashed outline and under the handles, and the handles are
// ui's PlanHandles in caution. Nothing is refused for it.
// 2026-12-16: the handles are the shared ones of the demo apps (@spatialtimber/ui), as the Apartment Mix's building
// outline has them: every corner of the outline and of a core a round white handle (ui's PlanHandles), the edge under
// the pointer or being dragged the running clay dash with the white capsule across its middle (ui/SideHandle.tsx). The
// studio draws no handle of its own: its squares and edge lines stay as the unpainted hit areas, what a drag does is
// unchanged.
import { uiSheetOpen } from "../studio/uiSheet";
import { PlanHandles, PlanTooLarge } from "@spatialtimber/ui";
import { MAX_LONG, MAX_SHORT, outlinePoints, sizeCheck, sizeLines } from "../building/outlineCheck";
import { precheck } from "../site/precheck";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { Point2D, Shape } from "../building/her";
import { floorStackOffset } from "../building/her";
import { dimText } from "../studio/dims";
import { OUTLINE_KEPT, addCorner, coreFree, cornerDrag, dimsShown, drawCore, edgeDrag, layerEsc, moveCore, overlayDy, removeCorner, resizeCore } from "../studio/buildingLayers";
import type { OutlineEdit } from "../studio/buildingLayers";
import type { FloorShown } from "../studio/floorView";
import type { Layer, LayerDrag } from "../studio/buildingLayers";
import { LAYER_NAME } from "../site/chain";
import { CoreMenu } from "./CoreMenu";
import { viewBoxOf } from "./fit";
import { useSize } from "./PlanMarks";
import { SideHandle } from "./SideHandle";
import type { Building } from "./useBuilding";

type Drag =
  // H365: `why` holds the words of the last refused position (said when the pointer is let go there)
  | { kind: "edge" | "corner"; id: string; i: number; pts: Point2D[] | null; moved: boolean; x: number; y: number; why?: string | null }
  | { kind: "core"; id: string; from: Point2D; pts: Point2D[] | null; moved: boolean; x: number; y: number }
  // IN102: a core resized by an edge or a corner, a new one drawn on free floor
  | { kind: "core-size"; id: string; handle: { x?: 0 | 1; y?: 0 | 1 }; pts: Point2D[] | null; moved: boolean; x: number; y: number }
  | { kind: "core-new"; from: Point2D; pts: Point2D[] | null; moved: boolean; x: number; y: number }
  | { kind: "support"; id: string; at: Point2D | null; moved: boolean; x: number; y: number };

const ring = (pts: readonly Point2D[], dy = 0) => pts.map((p) => `${p.x},${p.y + dy}`).join(" ");

/** IN101: the overlay is drawn once, on the floor the plan shows: one floor picked, on it at its true place; All (or no
 *  floor selector), on floor 1. `floor` is the floor selector's state (App.tsx `floorShown`, H333). */
export function LayerOverlay({ s, layer, onOpen, onClose, floor = null, off, say }: { s: Building; layer: Layer | null; onOpen: (l: Layer) => void; onClose: () => void; floor?: FloorShown | null; off: boolean; say: (msg: string) => void }) {
  const [ref, size] = useSize<SVGSVGElement>();
  const vb = viewBoxOf(s.transform, size.width, size.height);
  const u = (px: number) => (px * s.transform.metresAcross) / (size.width || 1);
  const b = s.building;
  const contours = useMemo(() => b.shapes.filter((x) => x.kind === "contour"), [b.shapes]);
  const cores = useMemo(() => b.shapes.filter((x) => x.kind === "core"), [b.shapes]);
  const stack = useMemo(() => floorStackOffset(b.shapes.flatMap((x) => x.points)), [b.shapes]);
  const [sel, setSel] = useState<string | null>(null);
  // IN133 (H366): the core whose menu is open (ui/CoreMenu.tsx); a click on a core with no layer open opens the layer
  // and then this menu (`menuNext`)
  const [menu, setMenu] = useState<string | null>(null);
  const menuNext = useRef<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  // the edge under the pointer (of the outline, of a core): it shows the shared side handle
  const [hot, setHot] = useState<{ id: string; i: number } | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  // the drag kept in the ref at once: a fast drag (press, one move, release before a render) still ends as a drag
  const put = (d: Drag | null) => {
    dragRef.current = d;
    setDrag(d);
  };
  useEffect(() => {
    setSel(layer === "cores" ? menuNext.current : null);
    setMenu(layer === "cores" ? menuNext.current : null);
    menuNext.current = null;
    setDrag(null);
    setHot(null);
  }, [layer]);
  const locked = s.locked;

  // Delete removes the layer's selected element; Esc clears the selection, then closes the layer (before the canvas
  // below sees either key)
  const keys = useRef({ layer, sel, locked });
  keys.current = { layer, sel, locked };
  useEffect(() => {
    if (!layer || off) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t?.closest?.("input, textarea, select, [contenteditable]");
      const k = keys.current;
      if (uiSheetOpen()) return;   // How it works, About or Start over is open: its keys
      if (e.key === "Escape") {
        const a = layerEsc({ layer: k.layer, selected: !!k.sel, typing });
        if (!a) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (a === "clear") {
          setSel(null);
          setMenu(null);
        }
        else onClose();
      } else if ((e.key === "Delete" || e.key === "Backspace") && k.sel && !typing && !k.locked) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (k.layer === "supports") s.onDeleteSupport(k.sel);
        else if (k.layer === "cores") s.deleteShape(k.sel);
        setSel(null);
        setMenu(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [layer, off, onClose, s.onDeleteSupport, s.deleteShape]);

  if (off) return <svg ref={ref} className="ly-overlay" viewBox={vb.join(" ")} aria-hidden="true" />;

  const world = (e: { clientX: number; clientY: number }): Point2D | null => {
    const svg = ref.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return null;
    const p = svg.createSVGPoint();
    p.x = e.clientX;
    p.y = e.clientY;
    const w = p.matrixTransform(m.inverse());
    return { x: w.x, y: w.y - dy };
  };
  const start = (e: ReactPointerEvent<SVGElement>, d: Drag) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    put(d);
  };
  const move = (e: ReactPointerEvent<SVGElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const w = world(e);
    if (!w) return;
    const moved = d.moved || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 3;
    if (!moved) return;
    const c = contours[0];
    if ((d.kind === "edge" || d.kind === "corner") && c) {
      const r = d.kind === "edge" ? edgeDrag(c.points, d.i, w) : cornerDrag(c.points, d.i, w);
      put({ ...d, moved, pts: r.points ?? d.pts, why: r.why ?? null });
    } else if (d.kind === "core") {
      const k = cores.find((x) => x.id === d.id);
      if (k) put({ ...d, moved, pts: moveCore(k.points, d.from, w) });
    } else if (d.kind === "core-size") {
      const k = cores.find((x) => x.id === d.id);
      if (k) put({ ...d, moved, pts: resizeCore(k.points, d.handle, w) });
    } else if (d.kind === "core-new") put({ ...d, moved, pts: drawCore(d.from, w) });
    else if (d.kind === "support") put({ ...d, moved, at: w });
  };
  const end = (e: ReactPointerEvent<SVGElement>) => {
    const d = dragRef.current;
    put(null);
    if (!d) return;
    setHot(null);   // the edges may be others now: the next move over one shows its handle again
    e.stopPropagation();
    (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
    if (!d.moved) {
      // a click: select the element (a core, a support); on free floor, nothing
      if (d.kind === "core" || d.kind === "support") setSel(d.id);
      if (d.kind === "core") setMenu(d.id);
      if (d.kind === "core-new") setSel(null);
      return;
    }
    if (locked) return;
    // IN102: a core moved, resized or drawn stands wholly inside the outline, clear of the other cores; else it is said
    if (d.kind === "core" || d.kind === "core-size" || d.kind === "core-new") {
      if (!d.pts) {
        if (d.kind === "core-new") say("Too small for a core: drag a rectangle of at least two grid steps each way");
        return;
      }
      const own = d.kind === "core-new" ? null : d.id;
      const why = contours[0] ? coreFree(d.pts, contours[0].points, cores.filter((x) => x.id !== own).map((x) => x.points)) : "No outline to stand in";
      if (why) {
        say(why);
        return;
      }
      if (d.kind === "core-new") {
        s.addCore(d.pts);
        say("A core drawn by hand (Ctrl+Z takes it back)");
      } else s.onUpdateShape(d.id, d.pts);
      return;
    }
    if (d.kind === "edge" || d.kind === "corner") {
      // let go where the outline would be refused: the drag keeps the last outline it could take, and says why
      if (d.why) say(d.pts ? d.why.replace(OUTLINE_KEPT, "the drag stops at the last outline it could take") : d.why);
      if (d.pts) s.onUpdateShape(d.id, d.pts);
    } else if (d.kind === "support" && d.at) s.onMoveSupport(d.id, d.at);
  };
  const handlers = { onPointerMove: move, onPointerUp: end, onPointerCancel: end };
  // an edge's own: the pointer over it (no drag going on) shows its handle
  const hover = (id: string, i: number) => {
    if (!dragRef.current && (hot?.id !== id || hot.i !== i)) setHot({ id, i });
  };
  const edgeHandlers = (id: string, i: number) => ({
    onPointerEnter: () => hover(id, i),
    onPointerLeave: () => { if (!dragRef.current) setHot((h) => (h && h.id === id && h.i === i ? null : h)); },
    onPointerMove: (e: ReactPointerEvent<SVGElement>) => { hover(id, i); move(e); },
    onPointerUp: end,
    onPointerCancel: end,
  });
  /** The edge of `id` that shows the handle: the one being dragged, else the one under the pointer. */
  const activeEdge = (id: string, dragged: number | null): number | null => (dragged !== null ? dragged : !drag && hot?.id === id ? hot.i : null);
  // a core's edges in the order of its hit lines: left, right, top, bottom
  const coreEdge = (h: { x?: 0 | 1; y?: 0 | 1 }): number | null => (h.x !== undefined && h.y !== undefined ? null : h.x !== undefined ? h.x : h.y !== undefined ? 2 + h.y : null);
  // H365: a double-click on an edge adds a corner there, on a corner removes it; one change of the building (one undo
  // step), or the refusal in words with nothing changed. Kept from the plan below (the apartment outlines' double-click).
  const edit = (id: string, e: React.MouseEvent<SVGElement>, r: () => OutlineEdit, done: string) => {
    e.stopPropagation();
    e.preventDefault();
    if (locked) return;
    const o = r();
    if (!o.points) {
      say(o.why);
      return;
    }
    s.onUpdateShape(id, o.points);
    say(`${done} (Ctrl+Z takes it back)`);
  };
  // the free floor catches the press that draws a core; its wheel goes on to the plan below (zoom as ever)
  const passWheel = (e: React.WheelEvent<SVGElement>) => {
    const el = e.currentTarget;
    el.style.pointerEvents = "none";
    const below = document.elementFromPoint(e.clientX, e.clientY);
    el.style.pointerEvents = "";
    if (below && below !== el) below.dispatchEvent(new WheelEvent("wheel", e.nativeEvent));
  };

  const r = u(5);
  const dragKind: LayerDrag = drag?.moved ? drag.kind : null;
  const dims = dimsShown({ layer, drag: dragKind });
  const shownContour = (c: Shape) => (drag && (drag.kind === "edge" || drag.kind === "corner") && drag.id === c.id && drag.pts ? drag.pts : c.points);
  const shownCore = (k: Shape) => (drag && (drag.kind === "core" || drag.kind === "core-size") && drag.id === k.id && drag.pts ? drag.pts : k.points);
  const supportAt = (p: { id: string; x: number; y: number }) => (drag && drag.kind === "support" && drag.id === p.id && drag.at ? drag.at : p);
  // the one floor the layer is drawn on, in the plan's camera (0 at rest; while the selector rolls, the floor's way)
  const dy = overlayDy(floor, stack);
  const shift = dy ? `translate(0 ${dy})` : undefined;
  // the outline as shown against the structure model's frame (the switch of the pre-check off: never too large)
  const shownContours = contours.map((c) => ({ id: c.id, points: shownContour(c) }));
  const fit = layer === "outline" && precheck.on ? sizeCheck(outlinePoints(shownContours)) : null;
  const over = !!fit && !fit.fits;

  // ── no layer open: hit areas on the first floor's elements open their layer ──
  if (!layer) {
    if (locked) return <svg ref={ref} className="ly-overlay" viewBox={vb.join(" ")} aria-hidden="true" />;
    const open = (l: Layer) => (e: React.MouseEvent) => {
      e.stopPropagation();
      onOpen(l);
      say(`${LAYER_NAME[l]} layer open: ${l === "supports" ? "drag a support, click a facade to add one, Delete removes" : l === "cores" ? "drag a core, Delete removes it" : "drag an edge or a corner, double-click an edge to add a corner, a corner to remove it"}; Esc closes it`);
    };
    return (
      <svg ref={ref} className="ly-overlay" viewBox={vb.join(" ")} aria-label="The building's layers: click an element to open its layer">
        <g transform={shift}>
        {contours.map((c) => (
          <polygon key={c.id} points={ring(c.points)} className="ly-hit-edge" strokeWidth={u(5)} onClick={open("outline")}>
            <title>Outline: click to open its layer</title>
          </polygon>
        ))}
        {cores.map((k) => (
          <polygon key={k.id} points={ring(k.points)} className="ly-hit-area" onClick={(e) => { menuNext.current = k.id; open("cores")(e); }}>
            <title>{`${k.name}: click for its type and size`}</title>
          </polygon>
        ))}
        {b.supportPoints.map((p) => (
          <circle key={p.id} cx={p.x} cy={p.y} r={u(8)} className="ly-hit-area" onClick={open("supports")}>
            <title>Support: click to open the Supports layer</title>
          </circle>
        ))}
        </g>
      </svg>
    );
  }

  // ── a layer open ──
  const red = s.overSpacedIds;
  const tw = (text: string) => text.length * u(11) * 0.62;
  return (
    <>
    <svg ref={ref} className={`ly-overlay on ly-${layer}${drag ? " dragging" : ""}`} viewBox={vb.join(" ")} aria-label={`${LAYER_NAME[layer]} layer, open: Esc closes it`}>
      <g transform={shift}>
      {/* the floor shown (IN101: once, never at the stacked places of the other floors): the layer in orange */}
      <g className="ly-floor">
        {/* the outline's line leaves out the edge that shows the handle, so its running dash has real gaps (as ui's outline editor) */}
        {layer === "outline" && contours.map((c) => {
          const pts = shownContour(c);
          const on = activeEdge(c.id, drag?.kind === "edge" && drag.id === c.id ? drag.i : null);
          const open = on !== null && !!pts[on];
          const run = open ? pts.map((_p, j) => pts[(on + 1 + j) % pts.length]) : pts;
          return <path key={c.id} d={`M ${run.map((q) => `${q.x} ${q.y}`).join(" L ")}${open ? "" : " Z"}`} className="ly-line" strokeWidth={u(2.5)} />;
        })}
        {layer === "cores" && cores.map((k) => <polygon key={k.id} points={ring(shownCore(k))} className={`ly-core${sel === k.id ? " sel" : ""}`} strokeWidth={u(2)} />)}
        {/* D3 round 3 (ui 7cc97fd, PlanColumns `editable`; the architect: editable elements bigger and always visible): a 15 px
            clay square behind every support while the layer is open, the selected one stronger */}
        {layer === "supports" && b.supportPoints.map((p) => {
          const q = supportAt(p);
          return <rect key={`e${p.id}`} className="st-plan-col-edit ly-sup-edit" data-sel={sel === p.id ? "" : undefined} x={q.x - u(7.5)} y={q.y - u(7.5)} width={u(15)} height={u(15)} rx={u(2)} />;
        })}
        {layer === "supports" && b.supportPoints.map((p) => {
          const q = supportAt(p);
          return <circle key={p.id} cx={q.x} cy={q.y} r={r} className={`ly-sup${red.has(p.id) ? " red" : ""}${sel === p.id ? " sel" : ""}`} strokeWidth={u(1.5)} />;
        })}
      </g>
      {/* 2026-12-15: too large for the structure model, over the dashed outline and under the handles */}
      {over && shownContours.map((c) => (
        <PlanTooLarge key={`t${c.id}`} outline={c.points.map((q) => [q.x, q.y] as [number, number])} frame={[MAX_SHORT, MAX_LONG]} k={u(1)} words={sizeLines(fit).join("; ")} />
      ))}
      {/* the first floor: the handles */}
      {layer === "outline" && contours.map((c) => {
        const pts = shownContour(c);
        const on = activeEdge(c.id, drag?.kind === "edge" && drag.id === c.id ? drag.i : null);
        return (
          <g key={c.id}>
            {pts.map((a, i) => {
              const z = pts[(i + 1) % pts.length];
              return <line key={`e${i}`} x1={a.x} y1={a.y} x2={z.x} y2={z.y} className={`ly-grab-edge ly-size-${Math.abs(a.y - z.y) < 1e-6 ? "y" : "x"}`} strokeWidth={u(10)} onPointerDown={(e) => start(e, { kind: "edge", id: c.id, i, pts: null, moved: false, x: e.clientX, y: e.clientY })} onDoubleClick={(e) => { const w = world(e); if (w) edit(c.id, e, () => addCorner(c.points, i, w), "A corner added: drag one of its edges to make a step there, double-click it to remove it"); }} {...edgeHandlers(c.id, i)} />;
            })}
            {pts.map((a, i) => <rect key={`c${i}`} x={a.x - u(5)} y={a.y - u(5)} width={u(10)} height={u(10)} className="ly-corner" onPointerDown={(e) => start(e, { kind: "corner", id: c.id, i, pts: null, moved: false, x: e.clientX, y: e.clientY })} onDoubleClick={(e) => edit(c.id, e, () => removeCorner(c.points, i), "A corner removed")} {...handlers} />)}
            {/* the handles, ui's (the squares above are their hit areas): the capsule on the edge under the pointer or
                being dragged, a round handle on every corner, in caution while the outline is too large */}
            {on !== null && pts[on] && <SideHandle a={[pts[on].x, pts[on].y]} b={[pts[(on + 1) % pts.length].x, pts[(on + 1) % pts.length].y]} k={u(1)} />}
            <g pointerEvents="none"><PlanHandles points={pts.map((q) => [q.x, q.y] as [number, number])} k={u(1)} tone={over ? "caution" : undefined} /></g>
            {dims.edgeLabels && pts.map((a, i) => {
              const z = pts[(i + 1) % pts.length];
              const len = Math.hypot(z.x - a.x, z.y - a.y);
              const horizontal = Math.abs(a.y - z.y) < 1e-6;
              const mx = (a.x + z.x) / 2, my = (a.y + z.y) / 2;
              return (
                <text key={`l${i}`} x={horizontal ? mx : mx + u(8)} y={horizontal ? my - u(8) : my} fontSize={u(11)} strokeWidth={u(3)} className="ly-label" textAnchor={horizontal ? "middle" : "start"}>
                  {dimText(len)}
                </text>
              );
            })}
          </g>
        );
      })}
      {/* IN102: a rectangle dragged on free floor draws a new core */}
      {layer === "cores" && contours.map((c) => (
        <polygon key={`f${c.id}`} points={ring(c.points)} className="ly-grab-floor" onWheel={passWheel} onPointerDown={(e) => { const w = world(e); if (w) start(e, { kind: "core-new", from: w, pts: null, moved: false, x: e.clientX, y: e.clientY }); }} {...handlers}>
          <title>Drag a rectangle on free floor to draw a core</title>
        </polygon>
      ))}
      {layer === "cores" && drag?.kind === "core-new" && drag.moved && drag.pts && <polygon points={ring(drag.pts)} className="ly-core ly-core-new" strokeWidth={u(2)} pointerEvents="none" />}
      {layer === "cores" && cores.map((k) => {
        const pts = shownCore(k);
        const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
        const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
        const sides = [[x0, y0, x0, y1], [x1, y0, x1, y1], [x0, y0, x1, y0], [x0, y1, x1, y1]] as const;
        const on = activeEdge(k.id, drag?.kind === "core-size" && drag.id === k.id ? coreEdge(drag.handle) : null);
        const side = on !== null ? sides[on] : null;
        return (
          <g key={k.id}>
            <polygon points={ring(pts)} className="ly-grab-area" onPointerDown={(e) => { const w = world(e); if (w) start(e, { kind: "core", id: k.id, from: w, pts: null, moved: false, x: e.clientX, y: e.clientY }); }} {...handlers}>
              <title>{`${k.name}: drag to move, its edges or corners to resize, click then Delete to remove`}</title>
            </polygon>
            {/* IN102: its edges and corners resize it */}
            {([[{ x: 0 }, x0, y0, x0, y1], [{ x: 1 }, x1, y0, x1, y1], [{ y: 0 }, x0, y0, x1, y0], [{ y: 1 }, x0, y1, x1, y1]] as const).map(([h, ax, ay, bx, by], i) => (
              <line key={`e${i}`} x1={ax} y1={ay} x2={bx} y2={by} className={`ly-grab-edge ly-size-${"x" in h ? "x" : "y"}`} strokeWidth={u(8)} onPointerDown={(e) => start(e, { kind: "core-size", id: k.id, handle: h, pts: null, moved: false, x: e.clientX, y: e.clientY })} {...edgeHandlers(k.id, i)} />
            ))}
            {([[{ x: 0, y: 0 }, x0, y0], [{ x: 1, y: 0 }, x1, y0], [{ x: 1, y: 1 }, x1, y1], [{ x: 0, y: 1 }, x0, y1]] as const).map(([h, cx, cy], i) => (
              <rect key={`c${i}`} x={cx - u(4)} y={cy - u(4)} width={u(8)} height={u(8)} className={`ly-corner ly-size-${h.x === h.y ? "a" : "b"}`} onPointerDown={(e) => start(e, { kind: "core-size", id: k.id, handle: h, pts: null, moved: false, x: e.clientX, y: e.clientY })} {...handlers} />
            ))}
            {/* the handles, ui's: the capsule on the edge under the pointer or being dragged, a round handle on every corner */}
            {side && <SideHandle a={[side[0], side[1]]} b={[side[2], side[3]]} k={u(1)} />}
            <g pointerEvents="none"><PlanHandles points={[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]} k={u(1)} /></g>
            {dims.coreSizes && (
              <>
                <text x={(x0 + x1) / 2} y={y1 + u(14)} fontSize={u(11)} strokeWidth={u(3)} className="ly-label" textAnchor="middle">{dimText(x1 - x0)}</text>
                <text x={x1 + u(6)} y={(y0 + y1) / 2} fontSize={u(11)} strokeWidth={u(3)} className="ly-label" textAnchor="start" dominantBaseline="middle">{dimText(y1 - y0)}</text>
              </>
            )}
          </g>
        );
      })}
      {layer === "supports" && (
        <>
          {/* a click on a facade adds a support there */}
          {contours.map((c) => (
            <polygon key={c.id} points={ring(c.points)} className="ly-grab-facade" strokeWidth={u(12)} onClick={(e) => { e.stopPropagation(); const w = world(e); if (w && !locked) s.onAddSupport(w); }}>
              <title>Click a facade to add a support</title>
            </polygon>
          ))}
          {b.supportPoints.map((p) => {
            const q = supportAt(p);
            return (
              <circle key={p.id} cx={q.x} cy={q.y} r={u(8)} className="ly-grab-area" onPointerDown={(e) => start(e, { kind: "support", id: p.id, at: null, moved: false, x: e.clientX, y: e.clientY })} {...handlers}>
                <title>Support: drag along the facade, click then Delete to remove</title>
              </circle>
            );
          })}
        </>
      )}
      {sel && layer !== "outline" && sel !== menu && (() => {
        const p = layer === "supports" ? b.supportPoints.find((x) => x.id === sel) : null;
        const k = layer === "cores" ? cores.find((x) => x.id === sel) : null;
        const at = p ? { x: p.x, y: p.y - u(14) } : k ? { x: Math.min(...k.points.map((q) => q.x)), y: Math.min(...k.points.map((q) => q.y)) - u(10) } : null;
        if (!at) return null;
        const words = "Delete removes it · Esc";
        return (
          <g className="ly-tip" pointerEvents="none">
            <rect x={at.x - u(4)} y={at.y - u(12)} width={tw(words) + u(8)} height={u(16)} rx={u(3)} />
            <text x={at.x} y={at.y} fontSize={u(11)}>{words}</text>
          </g>
        );
      })()}
      </g>
    </svg>
    {layer === "cores" && menu && !drag?.moved && (() => {
      const k = cores.find((x) => x.id === menu);
      return k ? <CoreMenu s={s} core={k} svg={ref} dy={dy} onClose={() => { setMenu(null); setSel(null); }} say={say} /> : null;
    })()}
    </>
  );
}
