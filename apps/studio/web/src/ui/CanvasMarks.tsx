/** @jsxRuntime automatic */
// What the canvas and the plan editor draw of the dimensions and of the support points at the room level (H139; AP51,
// AP53; studio/dims.ts, studio/supportLook.ts), in world metres with `u` turning screen pixels into metres: a dimension line
// thin and grey with straight ticks at its stops, its extension lines leaving a small gap at the object, its numbers in
// the sans with a halo in the canvas's colour, in the look of her canvas in Building and Floor (R45, H302;
// styles/studio.css `.dz-dim`, `--plan-dim-*`); a support point knocked out of the black wall,
// a light square where it carries, a thin light ring where it is idle (`.dz-spa`; no longer drawn on the design canvas
// since H146, the frame stands outside: ui/FrameSvg.tsx). The node tests render these too (hence
// the automatic JSX runtime above).
import { DIM_PX, numberPlace } from "../studio/dims";
import type { DimLine } from "../studio/dims";
import { SP_A_PX, markScale } from "../studio/supportLook";
import type { SupportMark } from "../studio/supportLook";

const n4 = (v: number) => String(Math.round(v * 1e4) / 1e4);

/** One dimension line with its ticks, extension lines and numbers. */
export function DimSvg({ d, u, className = "" }: { d: DimLine; u: (px: number) => number; className?: string }) {
  if (d.stops.length < 2) return null;
  const P = (along: number, across: number): [number, number] => (d.axis === "x" ? [along, across] : [across, along]);
  const parts: string[] = [];
  d.stops.forEach((s, i) => {
    const o = d.ext[i];
    if (o === null || o === undefined) return;
    const dir = d.at > o ? 1 : -1;
    const a = P(s, o + dir * u(DIM_PX.extGap));
    const b = P(s, d.at + dir * u(DIM_PX.extGap));
    parts.push(`M${n4(a[0])} ${n4(a[1])}L${n4(b[0])} ${n4(b[1])}`);
  });
  const first = P(d.stops[0] - u(DIM_PX.overrun), d.at);
  const last = P(d.stops[d.stops.length - 1] + u(DIM_PX.overrun), d.at);
  parts.push(`M${n4(first[0])} ${n4(first[1])}L${n4(last[0])} ${n4(last[1])}`);
  const t = u(DIM_PX.tickHalf);
  // straight ticks across the line, as her canvas draws them (R45, H302)
  const ticks = d.stops
    .map((s) => {
      const [x0, y0] = P(s, d.at - t);
      const [x1, y1] = P(s, d.at + t);
      return `M${n4(x0)} ${n4(y0)}L${n4(x1)} ${n4(y1)}`;
    })
    .join("");
  const off = (side: -1 | 1) => (side < 0 ? -u(DIM_PX.textGap) : u(DIM_PX.text + 2));
  return (
    <g className={`dz-dim${className ? ` ${className}` : ""}`}>
      <path d={parts.join("")} className="dz-dim-line" strokeWidth={u(DIM_PX.line)} />
      <path d={ticks} className="dz-dim-tick" strokeWidth={u(DIM_PX.tick)} />
      {d.labels.map((lab, i) => {
        // in the middle of its piece on the line's side, or where placeNumbers moved it (H143)
        const q = numberPlace(d, i);
        const [x, y] = P(q.along, d.at + off(q.side));
        return (
          <text key={i} x={n4(x)} y={n4(y)} fontSize={u(DIM_PX.text)} strokeWidth={u(3)} className="dz-dim-num" transform={d.axis === "y" ? `rotate(-90 ${n4(x)} ${n4(y)})` : undefined}>
            {lab}
          </text>
        );
      })}
    </g>
  );
}

/** Several dimension lines. */
export function DimsSvg({ dims, u, className = "" }: { dims: readonly DimLine[]; u: (px: number) => number; className?: string }) {
  if (!dims.length) return null;
  return (
    <g className={`dz-dims${className ? ` ${className}` : ""}`}>
      {dims.map((d, i) => (
        <DimSvg key={i} d={d} u={u} />
      ))}
    </g>
  );
}

/** The support points of one floor at the room level, option A (`supportMarks`), shifted down by `dy`. */
export function SupportsSvg({ marks, dy = 0, u }: { marks: readonly SupportMark[]; dy?: number; u: (px: number) => number }) {
  return (
    <g className="dz-spa-floor">
      {marks.map((m) => {
        const x = m.at[0];
        const y = m.at[1] + dy;
        const cls = `dz-spa ${m.onWall ? "cut" : "ink"} ${m.carrying ? "carrying" : "idle"}`;
        const k = markScale(m, u);
        if (m.carrying) {
          const s = u(SP_A_PX.square * k);
          return <rect key={m.id} className={cls} x={n4(x - s / 2)} y={n4(y - s / 2)} width={n4(s)} height={n4(s)} />;
        }
        return <circle key={m.id} className={cls} cx={n4(x)} cy={n4(y)} r={n4(u(SP_A_PX.ring * k))} strokeWidth={n4(u(SP_A_PX.ringLine * k))} />;
      })}
    </g>
  );
}
