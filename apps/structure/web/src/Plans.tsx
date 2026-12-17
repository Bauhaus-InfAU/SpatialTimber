// The plans' half of the stage: every floor stacked as in the Apartment Mix (floor 1 on top), the roof last. While the
// building is set up, ui's building setup on floor 1 and the floors below as ghosts; otherwise each level's loads
// (ui's PlanLoad, a range brushed on the measure's card), the cores as cores, the supports under floor 1, the walls being
// drawn, the element under the pointer, and in Ask the model the rated walls and the model's pick.
import type { ReactNode } from "react";
import { PlanColumns, PlanCore, PlanDefs, PlanFloorTag, PlanLoad, useTexts } from "@spatialtimber/ui";
import type { LoadSeg, LoadStorey, MeasureRange, Pt } from "@spatialtimber/ui";
import { BuildingGhosts, floorDy, fl } from "@spatialtimber/ui/building";
import type { Building, BuildingSetup } from "@spatialtimber/ui/building";
import type { FieldRow, Piece, Wall } from "./api";
import { G, canvasBox, coresCanvas } from "./model";
import type { Pick, CoreWall } from "./model";
import { T } from "./texts";

export type Rec = { piece: Piece; kind: "add" | "remove"; label: string };

/** a wall turned off: see-through, as in 3D */
const WALL_OFF = 0.3;

export function PlansLayer({ k, b, setup, setupMode, floors, storeys, off = { slabs: false, walls: false }, range, walls, pending, focus, pick, drawing, selected, field, rec }: {
  k: number; b: Building; setup: BuildingSetup; setupMode: boolean; floors: number;
  /** the answer's levels (floors and the roof), null before the first answer */
  storeys: LoadStorey[] | null; range: MeasureRange | null;
  /** sides turned off: slabs a quiet grey (as the 3D's slab), walls see-through */
  off?: { slabs: boolean; walls: boolean };
  walls: Wall[]; pending: boolean; focus: number | null; pick: Pick | null;
  drawing: { wall: Wall; label: string } | null; selected: Wall | null;
  field: { rows: FieldRow[]; mode: "add" | "remove" } | null; rec: Rec | null;
}) {
  const o = b.outline.points, t = useTexts(T);
  if (setupMode || o.length < 3) return <><PlanDefs k={k} /><BuildingGhosts b={b} floors={floors} k={k} />{setup.layer(k)}</>;
  const bb = canvasBox(o), cores = coresCanvas(b);
  const levels = storeys ? storeys.length : floors;
  const fr = field ? field.rows.filter((r) => (field.mode === "add" ? r[6] === 0 && r[5] < 0 : r[6] === 1)) : [];
  const ftop = fr.length ? Math.max(...fr.map((r) => Math.abs(r[5]))) : 1;
  const ring = "M" + o.map((p) => `${p[0]} ${-p[1]}`).join("L") + "Z";
  return (
    <>
      <PlanDefs k={k} />
      {Array.from({ length: levels }, (_, i) => {
        const dy = floorDy(i, bb.h), Y = (y: number) => -y + dy;
        const line = (w: { a: Pt; b: Pt }, props: Record<string, unknown>, key: string | number) => <line key={key} x1={w.a[0]} y1={Y(w.a[1])} x2={w.b[0]} y2={Y(w.b[1])} {...props} />;
        const sel: LoadSeg[] | undefined = selected && selected.storey === i ? [[selected.a, selected.b]] : undefined;
        return (
          <g key={i}>
            <PlanFloorTag x={bb.x} y={bb.y + dy} text={i < floors ? t.floorN(i + 1) : t.roof} k={k} />
            <path d={ring} transform={`translate(0 ${dy})`} fill={off.slabs ? "var(--st-gray)" : "none"} fillOpacity={off.slabs ? 0.18 : undefined} stroke="var(--st-line)" strokeWidth={1 * k} />
            {storeys?.[i] ? <g transform={`translate(0 ${dy})`}>
              <PlanLoad storey={{ slab: storeys[i].slab, walls: [] }} k={k} yUp range={range} />
              <g opacity={off.walls ? WALL_OFF : 1}><PlanLoad storey={{ slab: [], walls: storeys[i].walls }} k={k} yUp range={range} selected={sel} /></g>
            </g> : null}
            {i < floors ? cores.map((c, j) => <PlanCore key={j} x={c.x} y={c.y + dy} w={c.w} h={c.h} k={k} type={c.type} entry={c.entry} />) : null}
            {/* the cores' sides are walls in the analysis: their load drawn again over the core's drawing */}
            {storeys?.[i] && i < floors ? <g transform={`translate(0 ${dy})`} opacity={off.walls ? WALL_OFF : 1}><PlanLoad storey={{ slab: [], walls: storeys[i].walls.filter((w) => (w as CoreWall).core) }} k={k} yUp range={range} /></g> : null}
            {i === 0 ? <PlanColumns points={b.columns.map((p) => ({ id: p.id, at: fl(p) }))} k={k} level={1} /> : null}
            {/* drawn walls not yet in the answer: ink, at once */}
            {pending || !storeys ? walls.filter((w) => w.storey === i).map((w, j) => line(w, { stroke: "var(--st-ink)", strokeWidth: 3.5 * k, strokeLinecap: "square" }, "p" + j)) : null}
            {focus === i ? <rect x={bb.x - 0.6} y={bb.y + dy - 0.6} width={bb.w + 1.2} height={bb.h + 1.2} rx={0.5} fill="none" stroke="var(--st-clay)" strokeWidth={2 * k} pointerEvents="none" /> : null}
            {fr.filter((r) => r[0] === i).map((r, j) => {
              const [, ax, ay, bx, by, v] = r, w = { a: [ax, ay] as Pt, b: [bx, by] as Pt };
              if (field!.mode === "add") { const t = Math.sqrt(-v / ftop); return t < 0.15 ? null : line(w, { stroke: "var(--st-ink)", strokeWidth: (1 + 3 * t) * k, strokeOpacity: 0.12 + 0.6 * t }, "f" + j); }
              // take out: the walls that cost little, dashed light; the ones that carry, left as they are
              return v < 0.3 ? line(w, { stroke: "var(--st-ink)", strokeWidth: 2 * k, strokeDasharray: `${3 * k} ${3 * k}`, strokeOpacity: 0.8 }, "f" + j) : null;
            })}
            {rec && rec.piece.storeys.includes(i) ? <RecMark rec={rec} Y={Y} k={k} first={i === Math.min(...rec.piece.storeys)} /> : null}
            {pick && pick.storey === i ? <PickMark pick={pick} Y={Y} k={k} /> : null}
            {drawing && drawing.wall.storey === i ? <g pointerEvents="none">
              {line(drawing.wall, { stroke: "var(--st-ink)", strokeWidth: 5 * k, strokeLinecap: "round" }, "d")}
              <circle cx={drawing.wall.b[0]} cy={Y(drawing.wall.b[1])} r={6 * k} fill="var(--st-clay)" />
              <text x={drawing.wall.b[0] + 9 * k} y={Y(drawing.wall.b[1]) - 6 * k} style={{ font: `600 ${12 * k}px var(--st-mono)`, fill: "var(--st-ink)" }}>{drawing.label}</text>
            </g> : null}
          </g>
        );
      })}
    </>
  );
}

/** the model's pick: to add, a clay wall in a clay band; to take out, the wall cut to a dashed clay line; a label pill */
function RecMark({ rec, Y, k, first }: { rec: Rec; Y: (y: number) => number; k: number; first: boolean }) {
  const [ax, ay] = rec.piece.a, [bx, by] = rec.piece.b, mx = (ax + bx) / 2, my = Y((ay + by) / 2), hor = Math.abs(ay - by) < 1e-6;
  const lx = hor ? mx : mx + 10 * k, ly = hor ? my - 12 * k : my;
  return (
    <g pointerEvents="none">
      <line x1={ax} y1={Y(ay)} x2={bx} y2={Y(by)} stroke="var(--st-clay)" strokeWidth={14 * k} strokeOpacity={0.3} strokeLinecap="round" />
      <line x1={ax} y1={Y(ay)} x2={bx} y2={Y(by)} stroke={rec.kind === "add" ? "var(--st-clay)" : "var(--st-canvas)"} strokeWidth={5 * k} strokeLinecap="round" />
      {rec.kind === "remove" ? <line x1={ax} y1={Y(ay)} x2={bx} y2={Y(by)} stroke="var(--st-clay)" strokeWidth={2.5 * k} strokeDasharray={`${5 * k} ${4 * k}`} /> : null}
      {first ? <g>
        <rect x={lx - (hor ? 44 * k : 0)} y={ly - 9 * k} width={88 * k} height={18 * k} rx={9 * k} fill="var(--st-clay)" />
        <text x={lx + (hor ? 0 : 44 * k)} y={ly + 4 * k} textAnchor="middle" style={{ font: `600 ${10.5 * k}px var(--st-sans)`, fill: "var(--st-on-clay)" }}>{rec.label}</text>
      </g> : null}
    </g>
  );
}

/** the element under the pointer, framed in clay (as its card in the result panel) */
function PickMark({ pick, Y, k }: { pick: Pick; Y: (y: number) => number; k: number }): ReactNode {
  if (pick.kind === "wall") {
    const x0 = Math.min(pick.a[0], pick.b[0]), x1 = Math.max(pick.a[0], pick.b[0]), y0 = Math.min(Y(pick.a[1]), Y(pick.b[1])), y1 = Math.max(Y(pick.a[1]), Y(pick.b[1])), p = 7 * k;
    return <rect x={x0 - p} y={y0 - p} width={x1 - x0 + 2 * p} height={y1 - y0 + 2 * p} rx={4 * k} fill="var(--st-clay)" fillOpacity={0.18} stroke="var(--st-clay)" strokeWidth={2.6 * k} pointerEvents="none" />;
  }
  const cx = pick.x + G / 2, cy = Y(pick.y + G / 2);
  return <g pointerEvents="none">
    <rect x={pick.x} y={Y(pick.y + G)} width={G} height={G} fill="none" stroke="var(--st-ink)" strokeWidth={1 * k} />
    <circle cx={cx} cy={cy} r={12 * k} fill="var(--st-clay)" fillOpacity={0.18} stroke="var(--st-clay)" strokeWidth={2.6 * k} />
  </g>;
}
