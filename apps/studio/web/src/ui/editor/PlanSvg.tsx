/** @jsxRuntime automatic */
// A plan drawn as the design canvas draws it (H059, studio/canvasDraw.ts): its rooms in their colours, the furniture
// (closest zoom), the walls with the open kitchen's open side dashed, every door with its leaf and swing and the
// entrance in clay, and the rooms' names and areas where they fit. Used by the editor layer (the plan being edited) and
// by the try-out page (the accepted designs of the other apartments). World units; `dy` is the floor's place in the
// stack; `u` turns screen pixels into world units.
// The walls (AP47, AP48, AP51; WALLS.md 5, W1; studio/walls.ts): inside the design canvas and the try-out page, which hand
// their floors down through `WallsContext`, a plan's walls are its timber panels from the rooms' level on, one solid
// shape in the ink with the doors cut through and no line inside it (AP51), the leaves hinged on the faces, the labels
// inside the clear rooms; from the furniture level (detail 2, W2, H129) the same walls in their structure with the line
// weights of a construction plan (AP57 (a), H145): the outline of the cut heaviest, the lines between layers and panels
// thin and solid, the CLT hatch and the insulation's wave lightest, the cladding a light band, the 0.625 m grid as short
// light ticks on the room side (R133, H135), the light walls white, the railing a thin band; `WallsSvg`); the windows on
// the facade (WINDOWS.md 1, W1; H153) as an architect's plan cut through the window (AP62, H161; studio/walls.ts
// `windowParts`): the wall cut heavy up to the jambs, in the opening the paper, at the rooms' level three thin lines in
// the wall's thickness (the parapet's two faces seen below the sill, the window between), at the furniture level the
// frame cut at each jamb and the glass between in the thin weight, the parapet below the sill seen in the lightest
// (the frame's bottom member, the sills' edges and ends), nothing above the head (`OpeningsSvg`); a wall between a room
// and a loggia is a plain wall (AP62); where no floor is handed down (the design sheet's pictures) or `walls` is "thin"
// (a design drawn faded), thin walls on the grid lines as before; "none" where the canvas draws the floor's walls
// itself (`WallsSvg`, the try-out page).
import { Fragment, createContext, useContext, useId, useMemo } from "react";
import type { ReactNode } from "react";
import { ringsPath, roomColour, roomFill, roomShort } from "../../design/model";
import type { Placed, XY } from "../../design/model";
import { LABEL, drawnDoors, planWalls, roomLabels, segsPath } from "../../studio/canvasDraw";
import type { Detail, DoorMark, DrawnLists } from "../../studio/canvasDraw";
import { WAVE, linesPath, loopsPath, ownShapesOf, planWeights, rectsPath, solidPath, structureOf, wavePath, windowParts } from "../../studio/walls";
import type { FloorInput, FloorShapes, Opening, Rect, WallsLook } from "../../studio/walls";
import type { DoorWidths } from "../../studio/settings";
import { gripOf } from "../../studio/editor/gestures";
import { endsOf } from "../../studio/editor/segments";
import type { Segment } from "../../studio/editor/segments";
import { entranceArrow } from "./entranceArrow";
import { useSettings } from "../useSettings";

/** The floors of the stack a canvas hands down to the plans it draws (the walls, W1): each floor's place in the stack
 *  and what its walls are made of, the thicknesses and the doors' drawn widths. */
export type WallsCtx = { floors: readonly { dy: number; input: FloorInput }[]; look: WallsLook; widths: DoorWidths };
export const WallsContext = createContext<WallsCtx | null>(null);

/** The floor a plan drawn at `dy` lies on, from the canvas's context (null: none handed down). */
function floorAt(ctx: WallsCtx | null, dy: number): FloorInput | null {
  return ctx?.floors.find((f) => Math.abs(f.dy - dy) < 1e-6)?.input ?? null;
}

/** An interior wall that does not carry (the Structure step, T022 Task 7) at the rooms' level, beside the load-bearing
 *  walls' solid ink: a band in a mid tone of the theme outlined finely in the ink (H335, 2026-12-08: the hollow
 *  wall of H226 kept a dark outline in the dark theme and was barely visible). The colours are the theme's tokens, set
 *  in styles/studio.css on `.dz-walls-light` and never as attributes, so the light and the dark theme each draw it in
 *  their own ink. The outline is 0.7 px while a 0.625 m cell is below 25 px on screen, 0.9 px from there. */
export const lightWallPx = (pxPerMetre: number): number => (0.625 * pxPerMetre < 25 ? 0.7 : 0.9);
/** The ways of drawing a light wall at the rooms' level that were tried (H335; screenshots in scratch/H335/): "tone" a
 *  band in the theme's mid grey (`--st-gray-2`) with the ink outline, the one built; "outline" hollow, the canvas's
 *  paper inside (`--st-paper`) and the ink outline (the architect's convention: load-bearing solid, non-load-bearing
 *  outlined); "hatch" hollow with a light diagonal hatch in the mid grey. Switch by `LIGHT_LOOK`. */
export type LightLook = "tone" | "outline" | "hatch";
export const LIGHT_LOOK: LightLook = "tone";
/** The light walls at the rooms' level, drawn as `look`. */
export function LightWalls({ rects, dy, u, look = LIGHT_LOOK }: { rects: readonly Rect[]; dy: number; u: (px: number) => number; look?: LightLook }) {
  const id = useId();
  if (!rects.length) return null;
  const k = 1 / u(1);
  const d = rectsPath(rects, dy);
  const sw = u(lightWallPx(k));
  if (look !== "hatch") return <path d={d} className={`dz-walls-light ${look}`} strokeWidth={sw} />;
  const sp = u(4);
  return (
    <>
      <defs>
        <pattern id={`${id}lw`} patternUnits="userSpaceOnUse" width={sp} height={sp} patternTransform="rotate(45)">
          <rect width={sp} height={sp} className="dz-lw-bg" />
          <line x1={0} y1={0} x2={0} y2={sp} className="dz-lw-line" strokeWidth={u(1)} />
        </pattern>
      </defs>
      <path d={d} className="dz-walls-light hatch" fill={`url(#${id}lw)`} strokeWidth={sw} />
    </>
  );
}

/**
 * A floor's walls from the rooms' level on. At the rooms' level (`detail` 1) panels, insulation and cladding as one solid
 * shape in the ink (the outline of their union, `solid`), edged by a hairline of the same ink so no seam shows where two
 * shapes meet (the editor's apartment beside the canvas's floor), no line inside it (AP51); the railings thin in the
 * facade's outer plane. From the furniture level (`detail` 2, W2; WALLS.md 5) the structure with the line weights of a
 * construction plan (AP57 (a), DIN 1356; the board "Line weights", H144; studio/walls.ts `planWeights`): the outline of
 * the cut (panels, insulation and cladding together, `solid`) the heaviest line, its inner and outer face the same
 * weight, 1.8 px at 66 px a metre and 2.6 px at 200; the lines between a wall's layers and panels thin and solid (the
 * load-bearing panels' outline `faces`, the joints `seams` from face to face, the insulation's and the cladding's
 * outlines, a light wall's outline); the timber hatch and the insulation's wave the lightest (`light`), the hatch 3 px
 * apart at the level's start and 0.03 of a metre's pixels closer up; the cladding a light band between thin lines; the
 * 0.625 m grid as short light ticks on the room-side faces (`ticks`, R133 rule 8) at the thin weight; the railing a thin
 * band. The wave's runs and the layers' outlines are computed once per floor's shapes (`structureOf`), its path once per
 * shapes, place and (below 6 px a period) zoom step.
 */
export function WallsSvg({ s, dy, u, detail = 1, className = "" }: { s: FloorShapes; dy: number; u: (px: number) => number; detail?: Detail; className?: string }) {
  const id = useId();
  const k = 1 / u(1);
  const minPer = detail > 1 ? waveMinPer(s.insT, k) : 0;
  const st = detail > 1 ? structureOf(s) : null;
  const wave = useMemo(() => (st ? wavePath(st.runs, minPer, dy) : ""), [st, minPer, dy]);
  if (detail > 1 && st) {
    const w = planWeights(k);
    const sp = u(Math.max(3, 0.03 * k));
    return (
      <g className={`dz-walls-g dz-structure ${className}`}>
        <defs>
          <pattern id={`${id}clt`} patternUnits="userSpaceOnUse" width={sp} height={sp} patternTransform="rotate(45)">
            <rect width={sp} height={sp} className="dz-clt-bg" />
            <line x1={0} y1={0} x2={0} y2={sp} className="dz-clt-line" strokeWidth={u(w.light)} />
          </pattern>
        </defs>
        <OpeningsSvg openings={s.openings} dy={dy} u={u} detail={detail} part="paper" />
        {s.light.length > 0 && <path d={rectsPath(s.light, dy)} className="dz-lightwall" strokeWidth={u(w.div)} />}
        {st.insLoops.length > 0 && <path d={loopsPath(st.insLoops, dy)} className="dz-ins" strokeWidth={u(w.div)} />}
        {wave && <path d={wave} className="dz-ins-wave" strokeWidth={u(w.light)} />}
        {st.cladLoops.length > 0 && <path d={loopsPath(st.cladLoops, dy)} className="dz-clad" strokeWidth={u(w.div)} />}
        {s.faces.length > 0 && <path d={loopsPath(s.faces, dy)} className="dz-clt" fill={`url(#${id}clt)`} strokeWidth={u(w.div)} />}
        {s.ticks.length > 0 && <path d={linesPath(s.ticks, dy)} className="dz-tick" strokeWidth={u(w.div)} />}
        {s.seams.length > 0 && <path d={linesPath(s.seams, dy)} className="dz-seam" strokeWidth={u(w.div)} />}
        {s.solid.length > 0 && <path d={solidPath(s, dy)} className="dz-cut" strokeWidth={u(w.cut)} />}
        {s.railBands.length > 0 && <path d={rectsPath(s.railBands, dy)} className="dz-railband" strokeWidth={u(0.9)} />}
        <OpeningsSvg openings={s.openings} dy={dy} u={u} detail={detail} part="lines" />
      </g>
    );
  }
  return (
    <g className={`dz-walls-g ${className}`}>
      <OpeningsSvg openings={s.openings} dy={dy} u={u} detail={detail} part="paper" />
      <path d={solidPath(s, dy)} className="dz-walls" strokeWidth={u(0.5)} />
      <LightWalls rects={s.light} dy={dy} u={u} />
      {s.rails.length > 0 && <path d={linesPath(s.rails, dy)} className="dz-rail" strokeWidth={u(1)} />}
      <OpeningsSvg openings={s.openings} dy={dy} u={u} detail={detail} part="lines" />
    </g>
  );
}

/**
 * The windows on the facade (WINDOWS.md 1, W1; H153) as an architect's plan cut at about 1.1 m, through the window (AP62,
 * H161; studio/walls.ts `windowParts`). The walls are cut up to the jambs already (their heavy outline runs into the
 * reveal); in the opening the paper (the parapet below the sill seen from above). At the rooms' level, inside the wall's
 * thickness, three thin lines: the parapet's two faces and the window along its frame's middle. At the furniture level,
 * in the weights of AP57, the paper from the inside sill board's edge to the outside sill's edge: the frame cut at each
 * jamb (a paper rectangle outlined in the thin weight) and the glass between them in the thin weight; seen below the cut
 * in the lightest weight the frame's bottom member (its two faces), the inside sill board and the outside sill (their
 * edges and ends). Nothing above the head. `part`: the walls draw the paper under their outline (so the jambs' heavy line
 * stays whole) and the lines over it; the window being dragged, over walls not cut, draws both.
 */
export function OpeningsSvg({ openings, dy, u, detail, part = "all" }: { openings: readonly Opening[] | undefined; dy: number; u: (px: number) => number; detail: Detail; part?: "paper" | "lines" | "all" }) {
  if (!openings?.length || detail < 1) return null;
  const w = planWeights(1 / u(1));
  const seg = (a: XY, b: XY) => `M ${a[0]} ${a[1]} L ${b[0]} ${b[1]}`;
  const ring = (ps: readonly XY[]) => `M ${ps.map((q) => `${q[0]} ${q[1]}`).join(" L ")} Z`;
  const paper: string[] = [];
  const frames: string[] = [];
  const cut: string[] = [];
  const seen: string[] = [];
  for (const o of openings) {
    const p = windowParts(o, dy);
    paper.push(ring(detail < 2 ? p.paperIn : p.paper));
    if (detail < 2) {
      cut.push(seg(p.line.a, p.line.b));
      for (const x of p.faces) seen.push(seg(x.a, x.b));
      continue;
    }
    for (const f of p.frames) frames.push(ring(f));
    cut.push(seg(p.glass.a, p.glass.b));
    for (const x of p.seen) seen.push(seg(x.a, x.b));
  }
  return (
    <g className={`dz-openings d${detail}${part === "all" ? "" : ` ${part}`}`}>
      {part !== "lines" && <path d={paper.join(" ")} className="dz-win-gap" />}
      {part !== "paper" && (
        <>
          <path d={seen.join(" ")} className="dz-win-seen" strokeWidth={u(detail > 1 ? w.light : 0.55)} />
          {frames.length > 0 && <path d={frames.join(" ")} className="dz-win-frame" strokeWidth={u(w.div)} />}
          <path d={cut.join(" ")} className="dz-win-line" strokeWidth={u(detail > 1 ? w.div : 0.8)} />
        </>
      )}
    </g>
  );
}

/** The wave's shortest period in world units at a zoom of `k` px a metre: none while the insulation is at least 6 px
 *  thick on screen (the period is its thickness), else 6 px rounded up to a quarter step of a power of two, so the
 *  path is drawn again only at those steps while zooming. */
export function waveMinPer(t: number, k: number): number {
  if (!(k > 0) || t * k >= WAVE.minPx) return 0;
  return 2 ** (Math.ceil(Math.log2(WAVE.minPx / k) * 4) / 4);
}

/** A door in plan symbols: the opening cut out of the walls, the leaf swung to the side it opens to and its swing; the
 *  entrance in clay with an arrow pointing in, beside the opening on the side its leaf does not swing to (outside, or
 *  just inside when it opens out; `entranceArrow`). Zoomed out (detail 0) only the entrance, as its opening and arrow.
 *  A door on the panels (`face`, studio/walls.ts) has its gap cut out of the walls already and its leaf and swing on the
 *  wall's face. Used by the design canvas, the editor and the try-out page. */
export function DoorMarkSvg({ d, dy, detail, u }: { d: DoorMark; dy: number; detail: Detail; u: (px: number) => number }) {
  const a: XY = [d.a[0], d.a[1] + dy];
  const b: XY = [d.b[0], d.b[1] + dy];
  const f: XY = detail > 0 && d.face ? d.face : [0, 0];
  const fa: XY = [a[0] + f[0], a[1] + f[1]];
  const fb: XY = [b[0] + f[0], b[1] + f[1]];
  const leaf: XY = [d.leaf[0] + f[0], d.leaf[1] + dy + f[1]];
  const [tip, c1, c2] = entranceArrow({ a, b, inward: d.inward, toward: d.toward }, u).points;
  return (
    <g className={d.entrance ? "dz-entr" : "dz-dr"}>
      {!(d.cut && detail > 0) && <line className="dz-gap" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={u(d.entrance ? 4.6 : 2.8)} />}
      {detail > 0 && (
        <>
          <line className="dz-leaf" x1={fa[0]} y1={fa[1]} x2={leaf[0]} y2={leaf[1]} strokeWidth={u(d.entrance ? 1.8 : 1.1)} />
          <path className="dz-swing" d={`M ${leaf[0]} ${leaf[1]} A ${d.width} ${d.width} 0 0 ${d.sweep} ${fb[0]} ${fb[1]}`} strokeWidth={u(detail > 1 ? planWeights(1 / u(1)).div : 0.7)} />
        </>
      )}
      {d.entrance && (
        <>
          <line className="dz-sill" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={u(1.6)} />
          <path className="dz-arrow" d={`M ${tip[0]} ${tip[1]} L ${c1[0]} ${c1[1]} L ${c2[0]} ${c2[1]} Z`} />
        </>
      )}
    </g>
  );
}

/** The plan's own walls in its floor (null: no floor handed down, or none asked for). */
function useOwn(d: Placed & DrawnLists, dy: number, on: boolean) {
  const ctx = useContext(WallsContext);
  const floor = floorAt(ctx, dy);
  const own = useMemo(() => (on && ctx && floor ? ownShapesOf(floor, d, ctx.look, ctx.widths) : null), [on, ctx, floor, d]);
  return { ctx, own };
}

/** How a plan's walls are drawn: its own panels in the floor handed down (else thin), thin on the grid lines, or not
 *  at all (the canvas draws the floor's). */
export type PlanWallsMode = "own" | "thin" | "none";

/** The plan's rooms, walls and furniture (under the apartments' outlines): from the rooms' level on its panels when a
 *  floor is handed down (`walls` "own", the default), else its thin walls. `over`: drawn over the rooms' colours and
 *  under the rest (the daylight gradient of the rooms selected, ui/DaylightLayer.tsx). */
export function PlanBody({ d, dy, u, detail, furniture, className = "", walls = "own", over = null }: { d: Placed; dy: number; u: (px: number) => number; detail: Detail; furniture?: string | null; className?: string; walls?: PlanWallsMode; over?: ReactNode }) {
  const w = useMemo(() => planWalls(d), [d]);
  const { ctx, own } = useOwn(d, dy, walls === "own" && detail > 0);
  return (
    <g className={`dz-plan d${detail} ${className}`}>
      {detail > 0 &&
        d.rooms.map((r) => <path key={r.key} d={ringsPath(r.rings, dy)} fill={roomColour(r.type)} className="dz-room" style={{ fill: roomFill(r.type) }} fillRule="evenodd" />)}
      {detail > 0 && over}
      {detail > 1 && furniture && <path d={furniture} className="dz-furniture" strokeWidth={u(0.75)} />}
      {detail > 0 && !own && walls !== "none" && <path d={segsPath(w.walls, dy)} className="dz-wall" strokeWidth={u(1)} />}
      {detail > 0 && w.open.length > 0 && <path d={segsPath(w.open, dy)} className="dz-open" strokeWidth={u(1.1)} strokeDasharray={`${u(4)} ${u(3)}`} />}
      {detail > 0 && own && ctx && <WallsSvg s={own.shapes} dy={dy} u={u} detail={detail} />}
    </g>
  );
}

/** The plan's doors (over the outlines), each drawn at its width centred on its opening (the settings of the studio,
 *  H087: 0.90 m, the entrance 1.00 m by default; H084); zoomed out the entrance only. On the panels (a floor handed
 *  down, from the rooms' level on) kept clear of the walls meeting them, the leaves on the faces. */
export function PlanDoors({ d, dy, u, detail, className = "", walls = "own", onPanels = null }: { d: Placed; dy: number; u: (px: number) => number; detail: Detail; className?: string; walls?: PlanWallsMode; onPanels?: DoorMark[] | null }) {
  const widths = useSettings().doors;
  const { own } = useOwn(d, dy, walls === "own" && detail > 0 && !onPanels);
  const plain = useMemo(() => drawnDoors(d, widths), [d, widths]);
  const doors = detail > 0 && onPanels ? onPanels : own ? own.doors : plain;
  return (
    <g className={`dz-doors ${className}`}>
      {doors
        .filter((x) => detail > 0 || x.entrance)
        .map((x, i) => (
          <DoorMarkSvg key={i} d={x} dy={dy} detail={detail} u={u} />
        ))}
    </g>
  );
}

/** The rooms' names and areas where they fit (the areas the server's); `skip` a room whose label is shown as a chip
 *  instead. Inside the clear rooms where a floor is handed down (half a panel from every wall). */
export function PlanLabels({ d, dy, u, skip = null, className = "" }: { d: Placed; dy: number; u: (px: number) => number; skip?: string | null; className?: string }) {
  const ctx = useContext(WallsContext);
  const inset = ctx && floorAt(ctx, dy) ? ctx.look.panel / 2 : 0;
  const labels = useMemo(() => roomLabels(d, u, roomShort, inset), [d, u, inset]);
  const two = u((LABEL.name + LABEL.area + LABEL.gap) / 2);
  return (
    <g className={`dz-labels ${className}`}>
      {labels
        .filter((l) => l.key !== skip)
        .map((l) => (
          <Fragment key={l.key}>
            <text x={l.at[0]} y={l.at[1] + dy + (l.area ? -two + u(LABEL.name / 2) : 0)} fontSize={u(LABEL.name)} className="dz-label">{l.name}</text>
            {l.area && <text x={l.at[0]} y={l.at[1] + dy + two - u(LABEL.area / 2)} fontSize={u(LABEL.area)} className="dz-label dz-area">{l.area}</text>}
          </Fragment>
        ))}
    </g>
  );
}

/** The grip of a selected wall: a short double arrow across it at its middle. */
export function Grip({ seg, W, u }: { seg: Pick<Segment, "axis" | "line" | "from" | "to">; W: (p: XY) => XY; u: (px: number) => number }) {
  const [a, b] = endsOf(seg);
  const m = gripOf(seg);
  const A = W(a);
  const B = W(b);
  const M = W(m);
  const len = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
  const n: XY = [-(B[1] - A[1]) / len, (B[0] - A[0]) / len];
  const t: XY = [(B[0] - A[0]) / len, (B[1] - A[1]) / len];
  const r = u(13);
  const h = u(4.5);
  const p1: XY = [M[0] + n[0] * r, M[1] + n[1] * r];
  const p2: XY = [M[0] - n[0] * r, M[1] - n[1] * r];
  const head = (p: XY, s: number) => `M ${p[0] - n[0] * h * s + t[0] * h} ${p[1] - n[1] * h * s + t[1] * h} L ${p[0]} ${p[1]} L ${p[0] - n[0] * h * s - t[0] * h} ${p[1] - n[1] * h * s - t[1] * h}`;
  return (
    <g className="ex-grip">
      <path d={`M ${A[0]} ${A[1]} L ${B[0]} ${B[1]}`} className="ex-sel-wall" strokeWidth={u(4)} />
      <circle cx={M[0]} cy={M[1]} r={u(9)} className="ex-grip-bg" strokeWidth={u(1.2)} />
      <path d={`M ${p1[0]} ${p1[1]} L ${p2[0]} ${p2[1]} ${head(p1, 1)} ${head(p2, -1)}`} className="ex-grip-arrow" strokeWidth={u(1.8)} />
    </g>
  );
}
