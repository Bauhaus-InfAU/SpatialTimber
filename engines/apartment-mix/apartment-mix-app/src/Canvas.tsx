import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, MouseEvent as ReactMouseEvent } from "react";
import type { FloorLayout, PlacedUnit } from "./layout";
import type { Draft, DrawMode, Point2D, Shape, SupportPoint, ToolId } from "./types";
import { GRID_STEP } from "./types";
import { coreAccessStrip, corePlan, corePlanWorld, toWorld } from "./corePlan";
import type { CorePlan as CorePlanGeometry } from "./corePlan";
import {
  boundingBox,
  constrainToOrthogonal,
  distance,
  edgeAngleDeg,
  findWallGroup,
  floorStackOffset,
  pointInPolygon,
  pointsToPath,
  polygonArea,
  polygonCentroid,
  rectanglePoints,
  snapToGrid,
} from "./geometry";

export type ViewerTransform = { metresAcross: number; centerX: number; centerY: number };

export const INITIAL_TRANSFORM: ViewerTransform = { metresAcross: 70, centerX: 0, centerY: 0 };

const MAJOR_EVERY = 8; // 8 × 0.625 m = 5 m

type CanvasProps = {
  shapes: Shape[];
  /** The drawn plan is repeated this many times down the canvas, one copy per floor. */
  floors: number;
  /** Placed apartments per floor, once a layout has been solved. */
  floorLayouts: FloorLayout[] | null;
  draft: Draft | null;
  tool: ToolId;
  drawMode: DrawMode;
  orthoMode: boolean;
  snapMode: boolean;
  selectedId: string | null;
  transform: ViewerTransform;
  onTransform: (t: ViewerTransform) => void;
  onDraftPoint: (p: Point2D) => void;
  onDraftCursor: (p: Point2D | null) => void;
  onCloseDraft: () => void;
  onSelect: (id: string | null) => void;
  onUpdateShape: (shapeId: string, points: Point2D[]) => void;
  /** Corridor width from the program — the strip a flat core carries along its entry edge. */
  corridorWidth: number;
  supportPoints: SupportPoint[];
  selectedSupportId: string | null;
  /** After placement: per floor, the columns a wall of that floor stands on, and those any floor serves. */
  supportCoverage: { hitOnFloor: string[][]; awkward: string[]; served: string[] } | null;
  /** Points sitting more than 6.25 m from a facade neighbour — drawn red. */
  overSpacedIds: Set<string>;
  onSelectSupport: (id: string | null) => void;
  onMoveSupport: (id: string, world: Point2D) => void;
  onAddSupport: (world: Point2D) => void;
  onDeleteSupport: (id: string) => void;
};

type EditDrag =
  | { kind: "vertex"; shapeId: string; index: number; original: Point2D[] }
  | {
      kind: "edge";
      shapeId: string;
      wallSet: Set<number>;
      normal: Point2D;
      start: Point2D;
      original: Point2D[];
    }
  | { kind: "move"; shapeId: string; start: Point2D; original: Point2D[] }
  | { kind: "support"; pointId: string };

export function Canvas({
  shapes,
  floors,
  floorLayouts,
  draft,
  tool,
  drawMode,
  orthoMode,
  snapMode,
  selectedId,
  transform,
  onTransform,
  onDraftPoint,
  onDraftCursor,
  onCloseDraft,
  onSelect,
  onUpdateShape,
  corridorWidth,
  supportPoints,
  selectedSupportId,
  supportCoverage,
  overSpacedIds,
  onSelectSupport,
  onMoveSupport,
  onAddSupport,
  onDeleteSupport,
}: CanvasProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const panRef = useRef<{ clientX: number; clientY: number; centerX: number; centerY: number } | null>(null);
  const dragRef = useRef<EditDrag | null>(null);
  const draggedRef = useRef(false);
  const [size, setSize] = useState({ width: 1000, height: 700 });

  useLayoutEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      setSize({ width: el.clientWidth || 1000, height: el.clientHeight || 700 });
    });
    observer.observe(el);
    setSize({ width: el.clientWidth || 1000, height: el.clientHeight || 700 });
    return () => observer.disconnect();
  }, []);

  // Non-passive wheel listener so preventDefault actually blocks browser zoom.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      const factor = event.deltaY > 0 ? 1.1 : 0.9;
      onTransform({
        ...transform,
        metresAcross: Math.min(600, Math.max(6, transform.metresAcross * factor)),
      });
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [transform, onTransform]);

  const ppm = size.width / transform.metresAcross; // pixels per metre
  const metresDown = size.height / ppm;
  const viewBox = [
    transform.centerX - transform.metresAcross / 2,
    transform.centerY - metresDown / 2,
    transform.metresAcross,
    metresDown,
  ].join(" ");

  /** World-unit length that renders as `px` screen pixels at the current zoom. */
  const u = (px: number) => px / ppm;
  const showMinorGrid = ppm * GRID_STEP > 4;

  function eventToWorld(clientX: number, clientY: number): Point2D | null {
    const svg = svgRef.current;
    if (!svg) return null;
    const matrix = svg.getScreenCTM();
    if (!matrix) return null;
    const point = svg.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    const w = point.matrixTransform(matrix.inverse());
    return { x: w.x, y: w.y };
  }

  /** Apply ortho constraint, then grid snap — the order that keeps runs axis-aligned. */
  function resolveDrawPoint(world: Point2D): Point2D {
    let p = world;
    const anchor = draft && draft.points.length > 0 ? draft.points[draft.points.length - 1] : null;
    if (orthoMode && anchor && drawMode === "lines") p = constrainToOrthogonal(p, anchor);
    if (snapMode) p = snapToGrid(p);
    return p;
  }

  function handlePointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.button !== 2 && event.button !== 1) return;
    event.preventDefault();
    panRef.current = {
      clientX: event.clientX,
      clientY: event.clientY,
      centerX: transform.centerX,
      centerY: transform.centerY,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.classList.add("panning");
  }

  function handlePointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    if (panRef.current) {
      event.currentTarget.releasePointerCapture(event.pointerId);
      event.currentTarget.classList.remove("panning");
      panRef.current = null;
    }
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (panRef.current) {
      onTransform({
        ...transform,
        centerX: panRef.current.centerX - (event.clientX - panRef.current.clientX) / ppm,
        centerY: panRef.current.centerY - (event.clientY - panRef.current.clientY) / ppm,
      });
      return;
    }

    const world = eventToWorld(event.clientX, event.clientY);
    if (!world) return;

    const drag = dragRef.current;
    if (drag) {
      draggedRef.current = true;
      if (drag.kind === "support") {
        onMoveSupport(drag.pointId, world);
      } else if (drag.kind === "vertex") {
        const p = snapMode ? snapToGrid(world) : world;
        onUpdateShape(
          drag.shapeId,
          drag.original.map((pt, i) => (i === drag.index ? p : pt)),
        );
      } else if (drag.kind === "move") {
        // Slide the whole shape; the offset snaps so every wall stays on grid.
        let dx = world.x - drag.start.x;
        let dy = world.y - drag.start.y;
        if (snapMode) {
          dx = Math.round(dx / GRID_STEP) * GRID_STEP;
          dy = Math.round(dy / GRID_STEP) * GRID_STEP;
        }
        onUpdateShape(
          drag.shapeId,
          drag.original.map((pt) => ({ x: pt.x + dx, y: pt.y + dy })),
        );
      } else {
        // Slide the whole wall along its own normal.
        let offset = (world.x - drag.start.x) * drag.normal.x + (world.y - drag.start.y) * drag.normal.y;
        if (snapMode) offset = Math.round(offset / GRID_STEP) * GRID_STEP;
        onUpdateShape(
          drag.shapeId,
          drag.original.map((pt, i) =>
            drag.wallSet.has(i)
              ? { x: pt.x + drag.normal.x * offset, y: pt.y + drag.normal.y * offset }
              : pt,
          ),
        );
      }
      return;
    }

    if (tool !== "select" && tool !== "support") onDraftCursor(resolveDrawPoint(world));
  }

  function handleClick(event: ReactMouseEvent<SVGSVGElement>) {
    if (panRef.current) return; // swallow the click that ends a pan
    const world = eventToWorld(event.clientX, event.clientY);
    if (!world) return;

    if (tool === "select") {
      onSelect(null);
      onSelectSupport(null);
      return;
    }

    if (tool === "support") {
      onAddSupport(world);
      return;
    }

    const p = resolveDrawPoint(world);

    // Clicking the first vertex again closes a lines-mode polygon.
    if (drawMode === "lines" && draft && draft.points.length >= 3 && distance(p, draft.points[0]) < u(12)) {
      onCloseDraft();
      return;
    }
    onDraftPoint(p);
  }

  function startEdit(event: ReactPointerEvent<SVGElement>, drag: EditDrag) {
    event.stopPropagation();
    event.preventDefault();
    dragRef.current = drag;
    draggedRef.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function endEdit(event: ReactPointerEvent<SVGElement>) {
    if (!dragRef.current) return;
    dragRef.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
  }

  /** Grab a core anywhere on its body and slide the whole shape. */
  function startMove(event: ReactPointerEvent<SVGElement>, shape: Shape) {
    if (event.button !== 0) return;
    const world = eventToWorld(event.clientX, event.clientY);
    if (!world) return;
    onSelect(shape.id);
    startEdit(event, { kind: "move", shapeId: shape.id, start: world, original: shape.points });
  }

  const allPoints = shapes.flatMap((s) => s.points);
  const contourShapes = shapes.filter((s) => s.kind === "contour");
  const contourPoints = contourShapes.flatMap((s) => s.points);
  const contourBox = contourPoints.length ? boundingBox(contourPoints) : null;
  const planBox = allPoints.length ? boundingBox(allPoints) : { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  const stackOffset = floorStackOffset(allPoints);

  const draftPreview: Point2D[] = (() => {
    if (!draft) return [];
    if (drawMode === "rectangle" && draft.points.length === 1 && draft.cursor) {
      return rectanglePoints(draft.points[0], draft.cursor);
    }
    return [...draft.points, ...(draft.cursor ? [draft.cursor] : [])];
  })();
  const draftClosed = drawMode === "rectangle" && draftPreview.length === 4;

  return (
    <svg
      ref={svgRef}
      className={`viewer-grid${tool === "select" ? "" : " drawing"}`}
      viewBox={viewBox}
      aria-label="Building layout drawing surface"
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={() => onDraftCursor(null)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <defs>
        <pattern id="grid-minor" width={GRID_STEP} height={GRID_STEP} patternUnits="userSpaceOnUse">
          <path
            className="grid-minor-line"
            d={`M ${GRID_STEP} 0 L 0 0 0 ${GRID_STEP}`}
            strokeWidth={u(1)}
          />
        </pattern>
        <pattern
          id="grid-major"
          width={GRID_STEP * MAJOR_EVERY}
          height={GRID_STEP * MAJOR_EVERY}
          patternUnits="userSpaceOnUse"
        >
          <path
            className="grid-major-line"
            d={`M ${GRID_STEP * MAJOR_EVERY} 0 L 0 0 0 ${GRID_STEP * MAJOR_EVERY}`}
            strokeWidth={u(1)}
          />
        </pattern>
      </defs>

      <rect className="grid-fill" x={-2000} y={-2000} width={4000} height={4000} fill="var(--bg-canvas)" />
      {showMinorGrid && <rect x={-2000} y={-2000} width={4000} height={4000} fill="url(#grid-minor)" />}
      <rect x={-2000} y={-2000} width={4000} height={4000} fill="url(#grid-major)" />
      <line className="axis-line" x1={-2000} y1={0} x2={2000} y2={0} strokeWidth={u(1)} />
      <line className="axis-line" x1={0} y1={-2000} x2={0} y2={2000} strokeWidth={u(1)} />

      {shapes.length > 0 &&
        Array.from({ length: floors }, (_, floor) => {
          const isBase = floor === 0;
          return (
            <g
              key={`floor-${floor}`}
              className={
                (isBase ? "floor floor-base" : "floor floor-copy") + (floorLayouts?.[floor] ? " has-layout" : "")
              }
              transform={isBase ? undefined : `translate(0 ${stackOffset * floor})`}
              pointerEvents={isBase ? undefined : "none"}
            >
              {floors > 1 && (
                <text className="floor-tag" x={planBox.minX} y={planBox.minY - u(12)} fontSize={u(11)}>
                  FLOOR {floor + 1}
                  {floorLayouts?.[floor] ? ` · ${floorLayouts[floor].units.length} units` : ""}
                </text>
              )}
              {floorLayouts?.[floor] && (
                <UnitsLayer
                  units={floorLayouts[floor].units}
                  corridors={floorLayouts[floor].corridors ?? []}
                  u={u}
                />
              )}
              {shapes.map((shape) => (
                <ShapeView
                  key={shape.id}
                  shape={shape}
                  contours={contourShapes}
                  corridorWidth={corridorWidth}
                  selected={isBase && shape.id === selectedId}
                  thin={!isBase}
                  selectable={isBase && tool === "select"}
                  u={u}
                  onSelect={onSelect}
                  onEditDown={startEdit}
                  onEditUp={endEdit}
                  onMoveDown={startMove}
                />
              ))}
              {/* Doors sit above the core outlines, or the core stroke hides the opening. */}
              {floorLayouts?.[floor] && <DoorsLayer units={floorLayouts[floor].units} u={u} />}
              {supportPoints.length > 0 && (
                <SupportsLayer
                  points={supportPoints}
                  selectedId={isBase ? selectedSupportId : null}
                  overSpacedIds={overSpacedIds}
                  hitHere={supportCoverage && floorLayouts?.[floor] ? new Set(supportCoverage.hitOnFloor[floor] ?? []) : null}
                  servedAnywhere={supportCoverage && floorLayouts?.[floor] ? new Set(supportCoverage.served) : null}
                  awkward={supportCoverage && floorLayouts?.[floor] ? new Set(supportCoverage.awkward) : null}
                  interactive={isBase && (tool === "select" || tool === "support")}
                  u={u}
                  onSelect={onSelectSupport}
                  onEditDown={startEdit}
                  onEditUp={endEdit}
                  onDelete={onDeleteSupport}
                />
              )}
              {contourBox && <BuildingDims box={contourBox} u={u} />}
            </g>
          );
        })}

      {draftPreview.length > 0 && (
        <g className={`draft draft-${draft?.kind ?? "contour"}`}>
          <path d={pointsToPath(draftPreview, draftClosed)} strokeWidth={u(2)} strokeDasharray={`${u(7)} ${u(5)}`} />
          <EdgeLabels points={draftPreview} closed={draftClosed} u={u} />
          {draft?.points.map((p, i) => (
            <circle
              key={i}
              className={i === 0 && draft.points.length >= 3 ? "draft-vertex close-target" : "draft-vertex"}
              cx={p.x}
              cy={p.y}
              r={i === 0 && draft.points.length >= 3 ? u(6) : u(3.5)}
              strokeWidth={u(1.5)}
            />
          ))}
          {draft?.cursor && (
            <circle className="draft-cursor" cx={draft.cursor.x} cy={draft.cursor.y} r={u(3.5)} strokeWidth={u(1.5)} />
          )}
        </g>
      )}

      <ScaleBar transform={transform} metresDown={metresDown} u={u} />
    </svg>
  );
}

// ─── Placed apartments ────────────────────────────────────────────────────────

function UnitsLayer({
  units,
  corridors,
  u,
}: {
  units: PlacedUnit[];
  corridors: Point2D[][];
  u: (px: number) => number;
}) {
  return (
    <g className="units-layer" pointerEvents="none">
      {corridors.map((ring, i) => (
        <path
          key={`corridor-${i}`}
          className="corridor"
          d={pointsToPath(ring, true)}
          strokeWidth={u(1)}
          strokeDasharray={`${u(4)} ${u(3)}`}
        />
      ))}
      {units.map((unit) => {
        const d = unit.rings.map((ring) => pointsToPath(ring, true)).join(" ");
        const box = unit.rings.length ? boundingBox(unit.rings.flat()) : null;
        const wide = box ? box.maxX - box.minX : 0;
        const tall = box ? box.maxY - box.minY : 0;
        // Only label a unit that has room for the text.
        const labelled = wide > u(46) && tall > u(28);
        return (
          <g key={unit.id} className={`unit${unit.violations.length ? " invalid" : ""}`}>
            <path d={d} fill={unit.color} fillRule="evenodd" fillOpacity={0.55} />
            <path d={d} fill="none" stroke="var(--ink)" strokeWidth={u(1.5)} fillRule="evenodd" />
            {labelled && (
              <>
                <text className="unit-label-name" x={unit.centroid.x} y={unit.centroid.y - u(7)} fontSize={u(11)}>
                  {unit.typeName}
                  {unit.retypedFrom ? "*" : ""}
                  {unit.retypedFrom && <title>{`Planned as ${unit.retypedFrom}; the placed area fits a ${unit.typeName}`}</title>}
                </text>
                <text className="unit-label-area" x={unit.centroid.x} y={unit.centroid.y + u(7)} fontSize={u(10)}>
                  {unit.area.toFixed(1)} m²
                  {unit.violations.some((v) => /over|above/.test(v))
                    ? " ▲"
                    : unit.violations.some((v) => /under|below/.test(v))
                      ? " ▼"
                      : unit.violations.length
                        ? " !"
                        : ""}
                  {unit.violations.length > 0 && <title>{unit.violations.join("; ")}</title>}
                </text>
              </>
            )}
          </g>
        );
      })}
    </g>
  );
}

function DoorsLayer({ units, u }: { units: PlacedUnit[]; u: (px: number) => number }) {
  return (
    <g className="doors-layer" pointerEvents="none">
      {units.map((unit) => (unit.entrance ? <DoorSymbol key={unit.id} door={unit.entrance} u={u} /> : null))}
    </g>
  );
}

/**
 * Plan symbol for a front door: the opening cut out of the wall, the leaf
 * swung 90° into the unit, and its quarter-circle swing.
 */
function DoorSymbol({ door, u }: { door: NonNullable<PlacedUnit["entrance"]>; u: (px: number) => number }) {
  const { a, b, inward } = door;
  const w = Math.hypot(b.x - a.x, b.y - a.y);
  if (w < 1e-6) return null;
  const leafEnd = { x: a.x + inward.x * w, y: a.y + inward.y * w };
  // Sweep direction: positive cross product = clockwise on screen (y down).
  const cross = (leafEnd.x - a.x) * (b.y - a.y) - (leafEnd.y - a.y) * (b.x - a.x);
  const sweep = cross > 0 ? 1 : 0;
  return (
    <g className="unit-door">
      <line className="door-gap" x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={u(4)} />
      <line className="door-leaf" x1={a.x} y1={a.y} x2={leafEnd.x} y2={leafEnd.y} strokeWidth={u(1.5)} />
      <path className="door-swing" d={`M ${leafEnd.x} ${leafEnd.y} A ${w} ${w} 0 0 ${sweep} ${b.x} ${b.y}`} strokeWidth={u(0.8)} />
    </g>
  );
}

// ─── Support points ───────────────────────────────────────────────────────────

/**
 * External support columns along the facades, one dot per column. Drag slides
 * a point along its facade; the selected point grows a small "−" button just
 * up-left of it that deletes the column.
 */
function SupportsLayer({
  points,
  selectedId,
  overSpacedIds,
  hitHere,
  servedAnywhere,
  awkward,
  interactive,
  u,
  onSelect,
  onEditDown,
  onEditUp,
  onDelete,
}: {
  points: SupportPoint[];
  selectedId: string | null;
  overSpacedIds: Set<string>;
  /** Columns a wall of this floor stands on; null before any placement. */
  hitHere: Set<string> | null;
  /** Columns some floor's wall stands on. */
  servedAnywhere: Set<string> | null;
  /** Unserved columns with a wall too close for a room on every floor — the same on every plan. */
  awkward: Set<string> | null;
  interactive: boolean;
  u: (px: number) => number;
  onSelect: (id: string | null) => void;
  onEditDown: (e: ReactPointerEvent<SVGElement>, drag: EditDrag) => void;
  onEditUp: (e: ReactPointerEvent<SVGElement>) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <g className="supports-layer" pointerEvents={interactive ? undefined : "none"}>
      {points.map((p) => {
        const over = overSpacedIds.has(p.id);
        const selected = p.id === selectedId;
        // With a plan on screen: a wall of this floor lands here (filled),
        // another floor's wall does (ring), no wall does but there is room
        // for a partition later (white), or a wall sits awkwardly near (amber).
        const cover = !hitHere
          ? ""
          : hitHere.has(p.id)
            ? " hit"
            : servedAnywhere?.has(p.id)
              ? " elsewhere"
              : awkward?.has(p.id)
                ? " unserved"
                : " free";
        const title = !hitHere
          ? null
          : hitHere.has(p.id)
            ? "A wall of this floor stands on this column"
            : servedAnywhere?.has(p.id)
              ? "Carried by a wall on another floor"
              : awkward?.has(p.id)
                ? "No wall reaches this column, and on every floor the nearest one is too close for a room"
                : "No wall reaches this column yet — a floor has room for a partition wall here";
        return (
          <g key={p.id}>
            {title && <title>{title}</title>}
            <circle
              className={`support-point${over ? " over" : ""}${selected ? " selected" : ""}${cover}`}
              cx={p.x}
              cy={p.y}
              r={u(selected ? 6.5 : 5)}
              strokeWidth={u(selected ? 2 : 1.5)}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={
                interactive
                  ? (e) => {
                      if (e.button !== 0) return;
                      onSelect(p.id);
                      onEditDown(e, { kind: "support", pointId: p.id });
                    }
                  : undefined
              }
              onPointerUp={onEditUp}
              onPointerCancel={onEditUp}
            />
            {interactive && selected && (
              <g
                className="support-delete"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(p.id);
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                }}
              >
                <title>Delete support point</title>
                <circle cx={p.x - u(16)} cy={p.y - u(14)} r={u(8)} strokeWidth={u(1)} />
                <line
                  x1={p.x - u(16) - u(3.5)}
                  y1={p.y - u(14)}
                  x2={p.x - u(16) + u(3.5)}
                  y2={p.y - u(14)}
                  strokeWidth={u(1.8)}
                />
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
}

// ─── Core plan (stair + elevator) ─────────────────────────────────────────────

/**
 * Schematic plan drawn inside a rectangular core, from the plan's labelled
 * elements. Pure decoration — the core outline stays the editable thing.
 */
function CorePlanView({ plan, u }: { plan: CorePlanGeometry; u: (px: number) => number }) {
  const thin = u(0.8);
  const wall = u(1.6);
  const path = (pts: Point2D[], close: boolean) =>
    pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ") + (close ? " Z" : "");
  const world = corePlanWorld(plan);
  const byKind = (kinds: string[]) => world.filter((e) => kinds.includes(e.kind));
  const closed = (e: { points: Point2D[] }) => e.points.length > 2;
  const join = (kinds: string[]) => byKind(kinds).map((e) => path(e.points, closed(e))).join(" ");
  const start = byKind(["walking-start"])[0]?.points[0];
  return (
    <g className="core-plan" pointerEvents="none">
      <path className="core-plan-line" d={join(["tread", "landing", "lobby-line", "hall-line", "elevator-cab", "service-room", "stair-run"])} strokeWidth={thin} />
      <path className="core-plan-wall" d={join(["elevator-shaft"])} strokeWidth={wall} />
      <path className="core-plan-cross" d={join(["elevator-cross"])} strokeWidth={thin} />
      <path className="core-plan-door" d={join(["elevator-door", "entry-door"])} strokeWidth={u(3)} />
      <path className="core-plan-walk" d={join(["walking-line", "walking-arrow"])} strokeWidth={thin} />
      {start && <circle className="core-plan-walk-start" cx={start.x} cy={start.y} r={u(2.5)} />}
    </g>
  );
}

// ─── Shapes ───────────────────────────────────────────────────────────────────

function ShapeView({
  shape,
  contours,
  corridorWidth,
  selected,
  thin,
  selectable,
  u,
  onSelect,
  onEditDown,
  onEditUp,
  onMoveDown,
}: {
  shape: Shape;
  contours: Shape[];
  corridorWidth: number;
  selected: boolean;
  /** Floor copies draw their outlines a touch lighter than the base floor. */
  thin: boolean;
  selectable: boolean;
  u: (px: number) => number;
  onSelect: (id: string) => void;
  onEditDown: (e: ReactPointerEvent<SVGElement>, drag: EditDrag) => void;
  onEditUp: (e: ReactPointerEvent<SVGElement>) => void;
  onMoveDown: (e: ReactPointerEvent<SVGElement>, shape: Shape) => void;
}) {
  const centroid = polygonCentroid(shape.points);
  const area = polygonArea(shape.points);
  const inside = pointInPolygon(centroid, shape.points);
  const d = pointsToPath(shape.points, true);
  // Cores carry a schematic stair + elevator plan; their label moves into the lobby.
  const plan = shape.kind === "core" ? corePlan(shape, contours) : null;
  // A flat core always brings its corridor strip; show it with the core so the
  // reserved space is visible before any placement.
  const accessStrip =
    shape.kind === "core" ? coreAccessStrip(shape, contours, { floors: 1, apartmentsPerCore: 1, corridorWidth }) : null;
  const labelAt = plan ? toWorld(plan.frame, plan.label.u, plan.label.v) : centroid;

  // Cores can be grabbed anywhere on their body and dragged whole.
  const movable = selectable && shape.kind === "core";
  const handleMoveDown = movable ? (e: ReactPointerEvent<SVGElement>) => onMoveDown(e, shape) : undefined;

  return (
    <g className={`shape shape-${shape.kind}${selected ? " selected" : ""}`}>
      <path
        d={d}
        strokeWidth={u(selected ? 3 : thin ? 1.2 : 2)}
        style={{
          cursor: movable ? "move" : selectable ? "pointer" : "crosshair",
          pointerEvents: selectable ? "all" : "none",
        }}
        onClick={selectable ? (e) => { e.stopPropagation(); onSelect(shape.id); } : undefined}
        onPointerDown={handleMoveDown}
        onPointerUp={movable ? onEditUp : undefined}
        onPointerCancel={movable ? onEditUp : undefined}
      />
      {/* Fat invisible outline so a fill-less shape can still be picked. */}
      {selectable && (
        <path
          className="shape-hit"
          d={d}
          fill="none"
          strokeWidth={u(11)}
          onClick={(e) => { e.stopPropagation(); onSelect(shape.id); }}
          onPointerDown={handleMoveDown}
          onPointerUp={movable ? onEditUp : undefined}
          onPointerCancel={movable ? onEditUp : undefined}
        />
      )}
      {accessStrip && (
        <path
          className="core-access-strip"
          d={pointsToPath(accessStrip, true)}
          strokeWidth={u(1)}
          strokeDasharray={`${u(4)} ${u(3)}`}
          pointerEvents="none"
        />
      )}
      {plan && <CorePlanView plan={plan} u={u} />}
      {/* Cores get just width × height (bounding box) — one label per edge is noise. */}
      {shape.kind === "core" ? <BoxDims points={shape.points} u={u} /> : <EdgeLabels points={shape.points} closed u={u} />}
      {inside && (
        <g className="shape-label" pointerEvents="none">
          <text x={labelAt.x} y={labelAt.y - u(plan ? 3 : 8)} fontSize={u(plan ? 11 : 13)} className="shape-label-name">
            {shape.name}
          </text>
          <text x={labelAt.x} y={labelAt.y + u(plan ? 10 : 9)} fontSize={u(plan ? 10 : 12)} className="shape-label-area">
            {area.toFixed(1)} m²
          </text>
        </g>
      )}
      {selected && (
        <g className="edit-handles">
          {shape.points.map((a, i) => {
            const b = shape.points[(i + 1) % shape.points.length];
            return (
              <line
                key={`e${i}`}
                className="edge-handle"
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                strokeWidth={u(12)}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => {
                  const { wallSet, normal } = findWallGroup(shape.points, i);
                  onEditDown(e, {
                    kind: "edge",
                    shapeId: shape.id,
                    wallSet,
                    normal,
                    start: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
                    original: shape.points,
                  });
                }}
                onPointerUp={onEditUp}
                onPointerCancel={onEditUp}
              />
            );
          })}
          {shape.points.map((p, i) => (
            <circle
              key={`v${i}`}
              className="vertex-handle"
              cx={p.x}
              cy={p.y}
              r={u(5)}
              strokeWidth={u(1.5)}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) =>
                onEditDown(e, { kind: "vertex", shapeId: shape.id, index: i, original: shape.points })
              }
              onPointerUp={onEditUp}
              onPointerCancel={onEditUp}
            />
          ))}
        </g>
      )}
    </g>
  );
}

const EDGE_LABEL_MIN_PX = 34;

/**
 * Overall building dimensions: a dimension line with end ticks below the
 * outline for the width and one beside it for the depth. Drawn on every
 * floor, clear of the column dots and the cores' own size labels.
 */
function BuildingDims({ box, u }: { box: { minX: number; maxX: number; minY: number; maxY: number }; u: (px: number) => number }) {
  const w = box.maxX - box.minX;
  const h = box.maxY - box.minY;
  if (w < 1e-6 || h < 1e-6) return null;
  const off = u(34); // below / beside the outline
  const tick = u(5);
  const yLine = box.maxY + off;
  const xLine = box.maxX + off;
  return (
    <g className="building-dims" pointerEvents="none">
      <line x1={box.minX} y1={yLine} x2={box.maxX} y2={yLine} strokeWidth={u(1)} />
      <line x1={box.minX} y1={yLine - tick} x2={box.minX} y2={yLine + tick} strokeWidth={u(1)} />
      <line x1={box.maxX} y1={yLine - tick} x2={box.maxX} y2={yLine + tick} strokeWidth={u(1)} />
      <text className="edge-label building-dim-label" x={(box.minX + box.maxX) / 2} y={yLine + u(11)} fontSize={u(11)}>
        {w.toFixed(2)} m
      </text>
      <line x1={xLine} y1={box.minY} x2={xLine} y2={box.maxY} strokeWidth={u(1)} />
      <line x1={xLine - tick} y1={box.minY} x2={xLine + tick} y2={box.minY} strokeWidth={u(1)} />
      <line x1={xLine - tick} y1={box.maxY} x2={xLine + tick} y2={box.maxY} strokeWidth={u(1)} />
      {/* Reads bottom-up, on the inner side of the line, like a drawn dimension. */}
      <text
        className="edge-label building-dim-label"
        x={xLine - u(9)}
        y={(box.minY + box.maxY) / 2}
        fontSize={u(11)}
        transform={`rotate(-90, ${xLine - u(9)}, ${(box.minY + box.maxY) / 2})`}
      >
        {h.toFixed(2)} m
      </text>
    </g>
  );
}

/**
 * Two dimensions for a core: bounding-box width below, height beside.
 * If the core is not rectangular, the bounding box is what counts.
 */
function BoxDims({ points, u }: { points: Point2D[]; u: (px: number) => number }) {
  if (points.length < 2) return null;
  const box = boundingBox(points);
  const w = box.maxX - box.minX;
  const h = box.maxY - box.minY;
  const offset = u(11);
  return (
    <g className="edge-labels" pointerEvents="none">
      {w > u(EDGE_LABEL_MIN_PX) && (
        <text className="edge-label" x={(box.minX + box.maxX) / 2} y={box.maxY + offset} fontSize={u(11)}>
          {w.toFixed(2)} m
        </text>
      )}
      {h > u(EDGE_LABEL_MIN_PX) && (
        <text
          className="edge-label"
          x={box.minX - offset}
          y={(box.minY + box.maxY) / 2}
          fontSize={u(11)}
          transform={`rotate(-90, ${box.minX - offset}, ${(box.minY + box.maxY) / 2})`}
        >
          {h.toFixed(2)} m
        </text>
      )}
    </g>
  );
}

function EdgeLabels({ points, closed, u }: { points: Point2D[]; closed: boolean; u: (px: number) => number }) {
  const edgeCount = closed ? points.length : points.length - 1;
  if (edgeCount < 1) return null;

  return (
    <g className="edge-labels" pointerEvents="none">
      {Array.from({ length: edgeCount }, (_, i) => {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        const len = distance(a, b);
        if (len < u(EDGE_LABEL_MIN_PX)) return null;

        const nx = -(b.y - a.y) / len;
        const ny = (b.x - a.x) / len;
        let ox = nx;
        let oy = ny;
        if (closed) {
          const mid = { x: (a.x + b.x) / 2 + nx * 0.05, y: (a.y + b.y) / 2 + ny * 0.05 };
          if (!pointInPolygon(mid, points)) {
            ox = -nx;
            oy = -ny;
          }
        }
        const offset = u(11);
        const lx = (a.x + b.x) / 2 + ox * offset;
        const ly = (a.y + b.y) / 2 + oy * offset;

        return (
          <text
            key={i}
            className="edge-label"
            x={lx}
            y={ly}
            fontSize={u(11)}
            transform={`rotate(${edgeAngleDeg(a, b)}, ${lx}, ${ly})`}
          >
            {len.toFixed(2)} m
          </text>
        );
      })}
    </g>
  );
}

// ─── Scale bar ────────────────────────────────────────────────────────────────

function ScaleBar({
  transform,
  metresDown,
  u,
}: {
  transform: ViewerTransform;
  metresDown: number;
  u: (px: number) => number;
}) {
  // Longest "nice" length that fits in roughly a fifth of the view.
  const candidates = [1, 2, 5, 10, 20, 50, 100];
  const target = transform.metresAcross / 5;
  const length = candidates.filter((c) => c <= target).pop() ?? candidates[0];

  const x = transform.centerX - transform.metresAcross / 2 + u(24);
  const y = transform.centerY + metresDown / 2 - u(24);

  return (
    <g className="scale-bar" pointerEvents="none">
      <line x1={x} y1={y} x2={x + length} y2={y} strokeWidth={u(2)} />
      <line x1={x} y1={y - u(4)} x2={x} y2={y + u(4)} strokeWidth={u(2)} />
      <line x1={x + length} y1={y - u(4)} x2={x + length} y2={y + u(4)} strokeWidth={u(2)} />
      <text x={x + length / 2} y={y - u(8)} fontSize={u(11)}>
        {length} m
      </text>
    </g>
  );
}
