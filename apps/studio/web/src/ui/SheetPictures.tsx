/** @jsxRuntime automatic */
// The design sheet's small drawings (H085): a plan drawn as the canvas draws it (rooms in their colours, walls, doors,
// the entrance in clay, the rooms' names where they fit), fitted to its own box. Used for the design attempts
// (2026-10-20: "for each attempt also an image"), the sheet's inputs and its results (H099: the result in the
// building's orientation, not the tools' PNG in the plan's own grid frame). World units in the viewBox; `u` turns
// the picture's pixels into world units for the strokes and labels. A drawing fits its frame whole (H099, the architect
// 2026-10-20: "the final result was cropped and flipped"): the box holds the rooms, every door's leaf and swing at its
// drawn width and the entrance's arrow, and keeps its aspect (`fitBox`); shown large it is drawn again at that size.
import { useId, useMemo } from "react";
import { textsIn, useTexts } from "@spatialtimber/ui/src/lang";
import { JOBS } from "../texts/jobs";
import { said } from "../texts/server";
import type { Code } from "../texts/server";
import { isPlaced, ringsPath } from "../design/model";
import type { Placed, XY } from "../design/model";
import type { SheetPlan } from "../studio/contract";
import type { OutlineDrawing } from "../studio/sheet";
import { checkChip, planArea } from "../studio/sheet";
import type { CheckFields } from "../studio/sheet";
import { drawnDoors, furnitureOf, furniturePath } from "../studio/canvasDraw";
import type { DoorMark } from "../studio/canvasDraw";
import { PlanBody, PlanDoors, PlanLabels } from "./editor/PlanSvg";
import { ARROW_PX } from "./editor/entranceArrow";
import { useSettings } from "./useSettings";
import { BigImg, Zoomable } from "./PictureZoom";
import type { ZoomItem } from "./PictureZoom";

/** x, y, width, height */
export type Box = [number, number, number, number];

/** The box of a drawing's rooms (and of any extra rings), with a margin. */
export function boxOf(rings: XY[][], pad = 0.4): Box | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rings) for (const [x, y] of r) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  if (!Number.isFinite(x0)) return null;
  return [x0 - pad, y0 - pad, x1 - x0 + 2 * pad, y1 - y0 + 2 * pad];
}

/** The frames of the sheet's pictures in pixels (the boxes of sheet.css less their padding). */
export const FRAME = { attempt: [140, 104], input: [130, 110], result: [112, 104], detail: [420, 300] } as const satisfies Record<string, readonly [number, number]>;
/** Around a plan: a quarter metre, and the room of the entrance's arrow (drawn up to 12 px off its opening) in pixels. */
export const PLAN_PAD = 0.25;
export const PLAN_MARGIN_PX = ARROW_PX.far + 2;

/**
 * The view box of a drawing whose parts span `g` (world units) in a frame of `W` by `H` pixels: `g` with `pad` world
 * units around it and `margin` pixels more, and `k`, the world units per pixel at which the whole box fits the frame
 * with its aspect kept (`preserveAspectRatio="xMidYMid meet"`: the box fills the frame in its tighter direction).
 */
export function fitBox(g: Box, W: number, H: number, pad: number, margin: number): { vb: Box; k: number } {
  const [x, y, w, h] = g;
  const k = Math.max((w + 2 * pad) / Math.max(1, W - 2 * margin), (h + 2 * pad) / Math.max(1, H - 2 * margin));
  const e = pad + margin * k;
  return { vb: [x - e, y - e, w + 2 * e, h + 2 * e], k };
}

/** What a plan's picture must hold: its rooms and each door as drawn, the leaf and the square of its swing. */
export function planExtent(d: Placed, doors: readonly DoorMark[]): Box | null {
  const pts: XY[] = d.rooms.flatMap((r) => r.rings.flat());
  for (const x of doors) pts.push(x.a, x.b, x.leaf, [x.leaf[0] + x.b[0] - x.a[0], x.leaf[1] + x.b[1] - x.a[1]]);
  return boxOf([pts], 0);
}

/** A plan as a picture in a frame of `frame` pixels; `exact`: sized to the frame in pixels (shown large), else it
 *  fills its box on the sheet. `detail` 2 with `furniture` draws the furniture as the closest zoom of the canvas. */
export function PlanThumb({ d, frame = FRAME.attempt, labels = true, detail = 1, furniture = false, exact = false, title }: {
  d: Placed;
  frame?: readonly [number, number];
  labels?: boolean;
  detail?: 1 | 2;
  furniture?: boolean;
  exact?: boolean;
  title?: string;
}) {
  const widths = useSettings().doors;
  const t = useTexts(JOBS);
  const [W, H] = frame;
  const fit = useMemo(() => {
    const g = planExtent(d, drawnDoors(d, widths));
    return g ? fitBox(g, W, H, PLAN_PAD, PLAN_MARGIN_PX) : null;
  }, [d, widths, W, H]);
  const fur = useMemo(() => (furniture ? furniturePath(furnitureOf(d)) || null : null), [d, furniture]);
  if (!fit) return <span className="ds-none">{t.noPicture}</span>;
  const { vb, k } = fit;
  const u = (p: number) => p * k;
  return (
    <svg className="sn-thumb" viewBox={vb.join(" ")} preserveAspectRatio="xMidYMid meet" role="img" aria-label={title ?? t.plan}      // not-text: an SVG attribute's value
      style={exact ? { width: Math.round(vb[2] / k), height: Math.round(vb[3] / k) } : undefined}>
      {title && <title>{title}</title>}
      <PlanBody d={d} dy={0} u={u} detail={detail} furniture={fur} />
      <PlanDoors d={d} dy={0} u={u} detail={detail} />
      {labels && <PlanLabels d={d} dy={0} u={u} />}
    </svg>
  );
}

/** A result plan's picture (H099): the plan placed in the building as the canvas places it (the sheet's `drawing`,
 *  `designs.proposal_drawing`: the building's orientation, the drawn door widths, the architect's door details), whole in its
 *  frame; the tools' PNG (the plan in its own grid frame, which can be mirrored or turned against the building) only
 *  where no drawing could be made. `big`: shown large, with the rooms' names, areas and furniture. */
export function ResultPic({ p, frame, big = false }: { p: Pick<SheetPlan, "drawing" | "picture" | "proposal">; frame: readonly [number, number]; big?: boolean }) {
  const d = p.drawing ?? null;
  const t = useTexts(JOBS);
  if (isPlaced(d)) return <PlanThumb d={d} frame={frame} labels={big} detail={big ? 2 : 1} furniture={big} exact={big} title={t.planOf(p.proposal)} />;
  if (p.picture) return big ? <BigImg src={p.picture} alt={t.planOf(p.proposal)} frame={[frame[0], frame[1]]} /> : <img className="sn-png" src={p.picture} alt={t.planOf(p.proposal)} />;
  return <span className="ds-none">{t.noPicture}</span>;
}

/** A plan's concept in the language shown: the server's sentences by their codes (`concept_codes`), an agent's own
 *  words as written. */
export const conceptSaid = (p: { concept?: string | null; concept_codes?: readonly Code[] | null }): string | null =>
  p.concept == null ? null : said(p.concept, p.concept_codes ?? undefined);

/** A result's plan shown large: its apartment and id, the tools' check and its numbers, the concept; the tools' PNG
 *  says what it is. */
export function resultItem(p: SheetPlan & CheckFields): ZoomItem {
  const area = planArea(p);
  const t = textsIn(JOBS);
  const facts = [checkChip(p)?.text, typeof p.furniture_score === "number" ? t.furniture(p.furniture_score) : null, area !== null ? t.m2(area) : null, p.accepted ? t.accepted : null];
  return {
    caption: t.designCaption(p.apartment, p.proposal),
    lines: [
      facts.filter(Boolean).join(" · ") || null,
      !isPlaced(p.drawing ?? null) && p.picture ? t.toolsPicture : null,
      conceptSaid(p),
    ],
    render: (f) => <ResultPic p={p} frame={f} big />,
  };
}

/** A result's picture on its plan card with the plan's letter: a click shows it large and the plan on the canvas. */
export function ResultThumb({ p, onShow }: { p: SheetPlan & CheckFields; onShow?: () => void }) {
  return (
    <Zoomable block="result" className="sn-plan-pic" item={resultItem(p)} onClick={onShow} title={textsIn(JOBS).showLargeCanvas(p.proposal)}>
      <ResultPic p={p} frame={FRAME.result} />
      <span className="sn-plan-k">{p.proposal.split("/").pop()}</span>
    </Zoomable>
  );
}

/** The grid lines of an outline's box at `g` from its lower corner (the outline's corners lie on the grid). */
export function gridLines(box: Box, g: number, pad: number): string {
  const [x, y, w, h] = box;
  const x0 = x + pad, y0 = y + pad, x1 = x + w - pad, y1 = y + h - pad;
  const out: string[] = [];
  const n = (a: number, b: number) => Math.min(400, Math.round((b - a) / g));
  for (let i = 1; i < n(x0, x1); i++) out.push(`M ${x0 + i * g} ${y0} L ${x0 + i * g} ${y1}`);
  for (let j = 1; j < n(y0, y1); j++) out.push(`M ${x0} ${y0 + j * g} L ${x1} ${y0 + j * g}`);
  return out.join(" ");
}

const segD = (s: { a: XY; b: XY }) => `M ${s.a[0]} ${s.a[1]} L ${s.b[0]} ${s.b[1]}`;

/** An apartment's outline as a small picture (H085, the inputs): its cells of the grid, the walls by kind (facade
 *  dark, core and corridor dark grey, party walls light), the stretch where the entrance may go (clay, wide), a fixed
 *  entrance or the building's door (clay, solid), and the fixed parts (shafts hatched, walls that must stay, supports).
 *  `ghost`: an earlier outline drawn dashed under it (a walls option over today's walls). Whole in its frame (H099):
 *  half a metre around it and 4 px for the widest stroke. */
export function OutlineThumb({ o, frame = FRAME.input, ghost = null, exact = false, title }: { o: OutlineDrawing; frame?: readonly [number, number]; ghost?: OutlineDrawing | null; exact?: boolean; title?: string }) {
  const id = useId().replace(/[^A-Za-z0-9_-]/g, "");
  const [W, H] = frame;
  const t = useTexts(JOBS);
  const fit = useMemo(() => {
    const g = boxOf([...o.rings, ...(ghost?.rings ?? [])], 0);
    return g ? fitBox(g, W, H, 0.5, 4) : null;
  }, [o, ghost, W, H]);
  if (!fit) return <span className="ds-none">{t.noPicture}</span>;
  const { vb: box, k } = fit;
  const u = (p: number) => p * k;
  const own = boxOf(o.rings, 0)!;
  return (
    <svg className="sn-thumb sn-outline" viewBox={box.join(" ")} preserveAspectRatio="xMidYMid meet" role="img" aria-label={title ?? t.outline}      // not-text: an SVG attribute's value
      style={exact ? { width: Math.round(box[2] / k), height: Math.round(box[3] / k) } : undefined}>
      {title && <title>{title}</title>}
      <defs>
        <clipPath id={`ol${id}`}><path d={ringsPath(o.rings)} fillRule="evenodd" /></clipPath>
        <pattern id={`hs${id}`} width={u(4)} height={u(4)} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2={u(4)} className="ol-hatch" strokeWidth={u(1)} />
        </pattern>
      </defs>
      {ghost && <path d={ringsPath(ghost.rings)} className="ol-ghost" strokeWidth={u(1)} strokeDasharray={`${u(3)} ${u(2)}`} fillRule="evenodd" />}
      <path d={ringsPath(o.rings)} className="ol-fill" fillRule="evenodd" />
      <path d={gridLines([own[0], own[1], own[2], own[3]], o.grid_m, 0)} className="ol-grid" strokeWidth={u(0.5)} clipPath={`url(#ol${id})`} />
      {o.fixed.shafts.map((s, i) => <path key={`s${i}`} d={ringsPath(s.rings)} fill={`url(#hs${id})`} className="ol-shaft" strokeWidth={u(0.8)} />)}
      {o.edges.map((e, i) => <path key={`e${i}`} d={segD(e)} className={`ol-edge k-${e.kind ?? "wall"}`} strokeWidth={u(e.kind === "facade" ? 2.6 : 1.6)} />)}
      {o.fixed.walls.map((w, i) => <path key={`w${i}`} d={segD(w)} className="ol-wall" strokeWidth={u(2)} />)}
      {o.entrance_wall.map((e, i) => <path key={`ew${i}`} d={segD(e)} className="ol-entrwall" strokeWidth={u(5)} />)}
      {o.entrance.map((e, i) => <path key={`en${i}`} d={segD(e)} className="ol-entr" strokeWidth={u(5)} />)}
      {o.fixed.supports.map((s, i) => <rect key={`p${i}`} x={s.at[0] - u(2.5)} y={s.at[1] - u(2.5)} width={u(5)} height={u(5)} className="ol-support" />)}
    </svg>
  );
}
