/** @jsxRuntime automatic */
// The outside frame on the design canvas at the three zoom levels (AP52, AP55, AP57 (b), AP58, AP59; H146, H147;
// studio/frame.ts: the columns are the support points of step 1, drawn in front of the facade), as
// on the canvas of the frame, version 4 (scratch/H144/gen.py `frame_l1`, `frame_l2`,
// `frame_l3`), in world metres with `u` turning screen pixels into metres. The walls stay the strongest element, the
// frame behind them; a used column is dark and joined to the building, an unused one a light empty ring on every level.
// Outline level (detail 0): the column lines thin and light around the building; a used column a dark dot joined to the
// facade by a short line (a corner column by a short diagonal to the corner); an unused one a light empty ring (a shade
// darker than the board, so it reads on the whole floor); a braced bay its piece of the column line a shade darker with
// a small X at mid-bay. Room level (detail 1): the tubes at true size (168.3 mm), a used one dark grey with a black
// bracket into the black wall, an unused one a light ring; the column lines as dash-dot centre lines; the braced bay a
// thin line on the axis with its X. Furniture level (detail 2), a plan detail at a small scale: the tube cut (used:
// filled, from 120 px a metre with its steel wall; unused: a light outline), a used column's bracket in black from the
// tube through the cladding, a thermal break across the insulation, its knife plate slotted 0.40 m into the wall end,
// the plate's dowels dashed (hidden in the timber) from 120 px a metre; the bracing rod on the axis with its X and the
// gusset plates at the tubes. The node tests render this too (hence the automatic JSX runtime above).
import type { ReactElement } from "react";
import type { XY } from "../design/model";
import type { Detail } from "../studio/canvasDraw";
import { FRAME, TUBE_R, frameReach } from "../studio/frame";
import type { Column, ColumnUse, Frame } from "../studio/frame";
import { planWeights } from "../studio/walls";
import type { WallsLook } from "../studio/walls";

const n4 = (v: number) => String(Math.round(v * 1e4) / 1e4);
const pt = (p: XY, dy: number) => `${n4(p[0])} ${n4(p[1] + dy)}`;
const seg = (a: XY, b: XY, dy: number) => `M${pt(a, dy)}L${pt(b, dy)}`;

/** The sizes in screen px (the boards' values): per level the column lines' width and dashes, the bracing rod's
 *  width, its X's half size and width; the outline level's least dot radius, its joint's width; the brackets' least
 *  widths; the zoom from which the tube's wall and the dowels are drawn (px a metre). */
export const FRAME_PX = {
  axis: [0.8, 0.6, 0.6],
  dash: [null, [9, 2.5, 1.5, 2.5], [12, 3, 2, 3]] as const,
  rod: [1.1, 0.9, 0.9],
  xHalf: [4, 4.5, 4],
  xLine: [1.1, 0.9, 1],
  dot: 2.6,
  join: 1.4,
  body: 1.8,
  plate: 1.2,
  detailFrom: 120,
} as const;

/** The frame's sizes in metres at the furniture level: the bracket's body and knife plate (least widths), the thermal
 *  break's width along the facade, how far the plate reaches into the wall from the grid line, the gusset plates'
 *  length and thickness, the dowels' depths into the wall end. */
export const FRAME_M = { body: 0.04, plate: 0.015, brk: 0.14, slot: 0.4, gusset: 0.22, gussetT: 0.015, dowels: [0.12, 0.24, 0.36] } as const;

/** How far out from the facade's grid line the dimensions outside the building start (`outerOff` the facade's outer
 *  face): past the frame's columns, their outer edge (at the outline level the dot's) and a pixel (AP56, H146: the
 *  overall and a selection's dimensions stand past the columns, as on the board). */
export const dimOffOf = (outerOff: number, detail: Detail, u: (px: number) => number): number =>
  Math.max(outerOff, frameReach(detail === 0 ? u(FRAME_PX.dot + 0.3) : 0) + u(1));

/** The thermal break's hatch (light blue), for the overlay's <defs> at the furniture level. */
export function FrameDefs({ u }: { u: (px: number) => number }) {
  return (
    <pattern id="fr-brk" patternUnits="userSpaceOnUse" width={u(3)} height={u(3)} patternTransform="rotate(45)">
      <rect width={u(3)} height={u(3)} className="fr-brk-bg" />
      <line x1={0} y1={0} x2={0} y2={u(3)} className="fr-brk-line" strokeWidth={u(0.4)} />
    </pattern>
  );
}

/** The X of a braced bay: two arms at 45 degrees to the axis `t`, `h` long each way from the middle `m`. */
function xMark(m: XY, t: XY, h: number, dy: number): string {
  const nx = -t[1];
  const ny = t[0];
  const k = h / Math.SQRT2;
  const p = (sx: number, sy: number): XY => [m[0] + (t[0] * sx + nx * sy) * k, m[1] + (t[1] * sx + ny * sy) * k];
  return seg(p(-1, -1), p(1, 1), dy) + seg(p(-1, 1), p(1, -1), dy);
}

/** A bay's ends at the tubes' faces (`r` the tubes' radius), its direction and its middle. */
function bayEnds(a: XY, b: XY, r: number): { a: XY; b: XY; t: XY; m: XY; L: number } {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const t: XY = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  return { a: [a[0] + t[0] * r, a[1] + t[1] * r], b: [b[0] - t[0] * r, b[1] - t[1] * r], t, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], L };
}

/** A rectangle from two opposite corners. */
function rect(key: string, p: XY, q: XY, dy: number, className: string, strokeWidth?: number) {
  const x = Math.min(p[0], q[0]);
  const y = Math.min(p[1], q[1]) + dy;
  return <rect key={key} className={className} x={n4(x)} y={n4(y)} width={n4(Math.abs(q[0] - p[0]))} height={n4(Math.abs(q[1] - p[1]))} strokeWidth={strokeWidth === undefined ? undefined : n4(strokeWidth)} />;
}

/** One floor's frame at the canvas's level of detail: `use` which columns the floor uses (studio/frame.ts `frameUse`),
 *  `look` the facade's layers (for the brackets at the furniture level), `dy` the floor's place in the stack. A column
 *  off the outline (an open point, `Frame.inside`) is drawn where it is, with no joint and no bracket. With `columns`
 *  false (the design canvas since H280, R12: the supports are drawn inside the plan as part of the structure,
 *  ui/SupportSquares.tsx) only the column lines, the braced bays and their gusset plates: no tube, joint, bracket or
 *  connection. */
export function FrameSvg({ f, use, dy = 0, u, detail, look, columns = true }: { f: Frame; use: Readonly<Record<string, ColumnUse>>; dy?: number; u: (px: number) => number; detail: Detail; look: WallsLook; columns?: boolean }) {
  const k = 1 / u(1);
  const lv = `l${detail}`;
  const dash = FRAME_PX.dash[detail];
  // a point `s` along the column's side and `r` out from the facade's grid line (in its own axes)
  const L = (o: XY, c: Column, s: number, r: number): XY => [o[0] + c.t[0] * s + c.n[0] * r, o[1] + c.t[1] * s + c.n[1] * r];
  const used = f.cols.filter((c) => use[c.id]?.used);
  const free = f.cols.filter((c) => !use[c.id]?.used);
  // the tube's radius on screen: true size, at least 2.6 px at the outline level
  const r = !columns ? 0 : detail === 0 ? Math.max(TUBE_R, u(FRAME_PX.dot)) : TUBE_R;
  const ring = f.rings.map((q) => `M${q.map((p) => pt(p, dy)).join("L")}Z`).join("");
  const bays = f.bays.map((b) => bayEnds(b.a, b.b, r));
  const rods = bays.map((b) => seg(b.a, b.b, dy)).join("");
  const xs = bays.map((b) => xMark(b.m, b.t, u(detail === 2 ? FRAME_PX.xHalf[2] + 0.025 * k : FRAME_PX.xHalf[detail]), dy)).join("");
  const rodW = detail === 2 ? u(FRAME_PX.rod[2] + 0.0025 * k) : u(FRAME_PX.rod[detail]);
  const out: ReactElement[] = [
    <path key="axis" d={ring} className={`fr-axis ${lv}`} strokeWidth={n4(u(FRAME_PX.axis[detail]))} strokeDasharray={dash ? dash.map((v) => n4(u(v))).join(" ") : undefined} />,
    <path key="rods" d={rods} className={`fr-bay ${lv}`} strokeWidth={n4(rodW)} />,
    <path key="xs" d={xs} className={`fr-x ${lv}`} strokeWidth={n4(u(FRAME_PX.xLine[detail]))} />,
  ];
  if (!columns) {
    if (detail === 2) {
      const gT = Math.max(u(1), FRAME_M.gussetT);
      out.push(<path key="gussets" d={bays.map((b) => seg(b.a, [b.a[0] + b.t[0] * FRAME_M.gusset, b.a[1] + b.t[1] * FRAME_M.gusset], dy) + seg(b.b, [b.b[0] - b.t[0] * FRAME_M.gusset, b.b[1] - b.t[1] * FRAME_M.gusset], dy)).join("")} className="fr-gusset" strokeWidth={n4(gT)} />);
    }
    return <g className={`fr-frame ${lv} no-columns`}>{out}</g>;
  }
  const { panel, insulation, cladding } = look;
  const outer = panel / 2 + insulation + cladding;
  // the used columns joined to the building (on a side or at a corner)
  const joined = used.filter((c): c is Column & { facade: XY } => !!c.facade);
  if (detail === 0) {
    // a used column joined to the facade (a corner column to the outline's corner)
    if (joined.length) out.push(<path key="join" d={joined.map((c) => seg(c.at, c.facade, dy)).join("")} className="fr-join l0" strokeWidth={n4(u(FRAME_PX.join))} />);
    for (const c of used) out.push(<circle key={c.id} className="fr-col used l0" cx={n4(c.at[0])} cy={n4(c.at[1] + dy)} r={n4(r + u(0.3))} />);
  } else if (detail === 1) {
    // the bracket a black bar from the tube into the wall's black (the facade's outer face, a little into it; at a
    // corner along the mitre)
    const body = Math.max(u(FRAME_PX.body), FRAME_M.body);
    const into = u(0.6);
    const d = joined.map((c) => seg(c.at, L(c.facade, c, 0, outer - into), dy)).join("");
    if (d) out.push(<path key="brackets" d={d} className="fr-bracket l1" strokeWidth={n4(body)} />);
    for (const c of used) out.push(<circle key={c.id} className="fr-col used l1" cx={n4(c.at[0])} cy={n4(c.at[1] + dy)} r={n4(TUBE_R)} />);
  } else {
    const w = planWeights(k);
    // the gusset plates at the tubes of each braced bay
    const gT = Math.max(u(1), FRAME_M.gussetT);
    out.push(<path key="gussets" d={bays.map((b) => seg(b.a, [b.a[0] + b.t[0] * FRAME_M.gusset, b.a[1] + b.t[1] * FRAME_M.gusset], dy) + seg(b.b, [b.b[0] - b.t[0] * FRAME_M.gusset, b.b[1] - b.t[1] * FRAME_M.gusset], dy)).join("")} className="fr-gusset" strokeWidth={n4(gT)} />);
    const body = Math.max(u(FRAME_PX.body), FRAME_M.body);
    const plate = Math.max(u(FRAME_PX.plate), FRAME_M.plate);
    const dowels: string[] = [];
    const insOut = panel / 2 + insulation;
    for (const c of joined) {
      if (c.corner) {
        // the corner: a thermal break in the insulation's corner square, the bracket a diagonal to the panels' corner
        const pc = L(c.facade, c, 0, panel / 2);
        out.push(rect(`b${c.id}`, pc, L(c.facade, c, 0, insOut), dy, "fr-break", u(w.div)));
        out.push(<path key={`k${c.id}`} d={seg(c.at, pc, dy)} className="fr-bracket l2" strokeWidth={n4(body)} />);
        continue;
      }
      const wall = use[c.id]?.wall ?? c.facade;
      // the thermal break across the insulation, the body from the tube's face to it, the knife plate into the wall end
      out.push(rect(`b${c.id}`, L(c.facade, c, -FRAME_M.brk / 2, panel / 2), L(c.facade, c, FRAME_M.brk / 2, insOut), dy, "fr-break", u(w.div)));
      out.push(rect(`k${c.id}`, L(c.facade, c, -body / 2, FRAME.off - TUBE_R), L(c.facade, c, body / 2, insOut), dy, "fr-steel"));
      out.push(rect(`p${c.id}`, L(wall, c, -plate / 2, insOut), L(wall, c, plate / 2, -(FRAME_M.slot - panel / 2)), dy, "fr-steel"));
      if (k >= FRAME_PX.detailFrom)
        for (const t of FRAME_M.dowels) {
          const at = -(t - panel / 2 + 0.02);
          dowels.push(seg(L(wall, c, -panel / 2 + u(2), at), L(wall, c, panel / 2 - u(2), at), dy));
        }
    }
    if (dowels.length) out.push(<path key="dowels" d={dowels.join("")} className="fr-dowel" strokeWidth={n4(u(w.div))} strokeDasharray={`${n4(u(3))} ${n4(u(2))}`} />);
    // the tube cut: used filled (from 120 px a metre with its steel wall), unused a light outline
    const t = Math.max(u(0.9), FRAME.wall);
    for (const c of used)
      out.push(
        k >= FRAME_PX.detailFrom ? (
          <circle key={c.id} className="fr-col used l2 rim" cx={n4(c.at[0])} cy={n4(c.at[1] + dy)} r={n4(TUBE_R - t / 2)} strokeWidth={n4(t)} />
        ) : (
          <circle key={c.id} className="fr-col used l2" cx={n4(c.at[0])} cy={n4(c.at[1] + dy)} r={n4(TUBE_R)} />
        ),
      );
    for (const c of free) out.push(<circle key={c.id} className="fr-col free l2" cx={n4(c.at[0])} cy={n4(c.at[1] + dy)} r={n4(TUBE_R - t / 2)} strokeWidth={n4(t)} />);
    return <g className="fr-frame l2">{out}</g>;
  }
  // an unused column a light empty ring
  for (const c of free) out.push(<circle key={c.id} className={`fr-col free ${lv}`} cx={n4(c.at[0])} cy={n4(c.at[1] + dy)} r={n4(r - u(0.5))} strokeWidth={n4(u(detail === 0 ? 1.1 : 1))} />);
  return <g className={`fr-frame ${lv}`}>{out}</g>;
}
