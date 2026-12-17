/** @jsxRuntime automatic */
// The supports drawn as part of the structure on the design canvas (R12, H280; studio/supportSquares.ts): per floor of the
// stack a filled square of the panel's width in the walls' ink at each support point; at the rooms' level, where the
// walls are one solid black shape, a paper hairline inside its edge keeps it readable. The node tests render this too
// (hence the automatic JSX runtime above).
import type { Detail } from "../studio/canvasDraw";
import { SUPPORT_SQ_PX, squareSide } from "../studio/supportSquares";
import type { SupportSquare } from "../studio/supportSquares";

const n4 = (v: number) => String(Math.round(v * 1e4) / 1e4);

/** `unused` (2026-12-17): the supports no wall lands on, drawn in the warning colour without an outline. */
export function SupportSquaresSvg({ squares, dy = 0, u, detail, unused }: { squares: readonly SupportSquare[]; dy?: number; u: (px: number) => number; detail: Detail; unused?: ReadonlySet<string> }) {
  if (!squares.length) return null;
  const edge = detail === 1 ? u(SUPPORT_SQ_PX.edge) : 0;
  return (
    <g className={`st-support d${detail}`}>
      {squares.map((s) => {
        const a = squareSide(s, u);
        // the hairline drawn inside the square, so its outer edge stays the panel's faces
        const k = a - edge;
        return (
          <rect
            key={s.id}
            className={`st-support-sq${unused?.has(s.id) ? " unused" : ""}`}
            x={n4(s.at[0] - k / 2)}
            y={n4(s.at[1] + dy - k / 2)}
            width={n4(k)}
            height={n4(k)}
            strokeWidth={edge ? n4(edge) : undefined}
          />
        );
      })}
    </g>
  );
}
