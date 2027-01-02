/** @jsxRuntime automatic */
// The small drawn parts of the report's sheets: a length in the plan's type with its raised half centimetre, the scale
// bar, north, and the section through the storeys. All sizes on paper are units of `--u` (a millimetre of the sheet:
// styles/report.css), so a sheet reads the same on a screen and on A3.
import type { CSSProperties } from "react";
import { NorthMark, textsIn } from "@spatialtimber/ui";
import type { Lang } from "@spatialtimber/ui/lang";
import { REPORT } from "../texts/report";
import { FIGURE_M, barSteps, dimText, figures } from "./dims";
import type { Chain } from "./dims";

/** `n` millimetres of the sheet. */
export const u = (n: number): string => `calc(var(--u) * ${Math.round(n * 1000) / 1000})`;
export const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** A length with its raised half centimetre, as the text of a drawing: middle on (x, y), turned by `turn` degrees. */
export function Length({ x, y, m, size, turn = 0, lang, cls = "" }: { x: number; y: number; m: number; size: number; turn?: number; lang: Lang; cls?: string }) {
  const t = dimText(m, lang);
  return (
    <text x={r3(x)} y={r3(y)} fontSize={r3(size)} strokeWidth={r3(size * 0.4)} className={`rp-len ${cls}`} transform={turn ? `rotate(${r3(turn)} ${r3(x)} ${r3(y)})` : undefined}>
      {t.main}
      {t.half && <tspan dy={r3(-0.36 * size)} fontSize={r3(0.66 * size)}>{t.half}</tspan>}
    </text>
  );
}

/** A dimension chain: its line with a tick at each point, its extension lines, its figures. */
export function ChainSvg({ c, k, lang }: { c: Chain; k: number; lang: Lang }) {
  const h = c.dir === "h";
  const a = c.pts[0] - 0.2 * k, b = c.pts[c.pts.length - 1] + 0.2 * k, t = 0.085 * k;
  const ext = c.ext ? c.pts.map((p) => (h ? `M${r3(p)} ${r3(c.ext![0])}V${r3(c.ext![1])}` : `M${r3(c.ext![0])} ${r3(p)}H${r3(c.ext![1])}`)).join("") : "";
  const size = FIGURE_M * k * (k >= 2 ? 0.85 : 1);      // a small scale has short pieces
  return (
    <g className={`rp-chain${c.whole ? " whole" : ""}`}>
      <path className="line" d={(h ? `M${r3(a)} ${r3(c.at)}H${r3(b)}` : `M${r3(c.at)} ${r3(a)}V${r3(b)}`) + ext} />
      <path className="tick" d={c.pts.map((p) => { const [x, y] = h ? [p, c.at] : [c.at, p]; return `M${r3(x - t)} ${r3(y + t)}L${r3(x + t)} ${r3(y - t)}`; }).join("")} />
      {figures(c, size, lang).map((g, i) => {
        const off = g.under ? size * 1.02 : -0.1 * k;
        return h ? <Length key={i} x={g.mid} y={c.at + off} m={c.pts[i + 1] - c.pts[i]} size={size} lang={lang} /> : <Length key={i} x={c.at + off} y={g.mid} m={c.pts[i + 1] - c.pts[i]} size={size} turn={-90} lang={lang} />;
      })}
    </g>
  );
}

/** The scale bar of a drawing at 1:`scale`, in millimetres of the sheet. */
export function ScaleBar({ scale, steps = barSteps(scale) }: { scale: number; steps?: number[] }) {
  const mm = 1000 / scale, w = steps[steps.length - 1] * mm;
  return (
    <svg className="rp-bar" viewBox={`-0.3 0 ${r3(w + 8.3)} 7`} style={{ width: u(w + 8.3), height: u(7) }} aria-hidden="true">
      <path d={`M0 5.5H${r3(w)}${steps.map((s) => `M${r3(s * mm)} 4.4v2.2`).join("")}`} />
      {steps.map((s, i) => <text key={s} x={r3(s * mm)} y={2.9} textAnchor={i ? "middle" : "start"}>{i === steps.length - 1 ? `${s} m` : s}</text>)}
    </svg>
  );
}

/** North on a sheet: ui's mark, `size` millimetres wide. */
export function North({ deg, size, lang }: { deg: number; size: number; lang: Lang }) {
  return <span className="rp-north" style={{ "--rp-north": u(size) } as CSSProperties} role="img" aria-label={textsIn(REPORT, lang).north(((deg % 360) + 360) % 360)}><NorthMark deg={deg} /></span>;
}

/** The scales of the section, the largest first. */
export const SECTION_SCALES = [500, 750, 1000, 1500, 2000] as const;
/** The building from its narrow side: the existing block up to `base`, the new storeys on it, the storey `at` (from 0)
 *  filled, the heights over the ground. The largest scale that fits `room` millimetres. */
export function Section({ width, base, storeys, storeyH, at, lang, room }: { width: number; base: number | null; storeys: number; storeyH: number; at: number; lang: Lang; room: { w: number; h: number } }) {
  const t = textsIn(REPORT, lang);
  const b = base ?? 0, top = b + storeys * storeyH;
  const scale = SECTION_SCALES.find((s) => (top * 1000) / s + 3.5 <= room.h && (width * 1000) / s + 32 <= room.w) ?? SECTION_SCALES[SECTION_SCALES.length - 1];
  const k = 1000 / scale, w = width * k;
  const marks = [...new Set([0, b, top])];
  return (
    <svg className="rp-section" viewBox={`-9.5 ${r3(-top * k - 2)} ${r3(w + 32)} ${r3(top * k + 3.5)}`} style={{ width: u(w + 32), height: u(top * k + 3.5) }} role="img" aria-label={t.section(scale)} data-scale={scale}>
      <path className="ground" d={`M-9 0H${r3(w + 5)}`} />
      {b > 0 && <rect className="old" x={0} y={r3(-b * k)} width={r3(w)} height={r3(b * k)} />}
      {Array.from({ length: storeys }, (_, i) => <rect key={i} className={i === at ? "new on" : "new"} x={0} y={r3(-(b + storeyH * (i + 1)) * k)} width={r3(w)} height={r3(storeyH * k)} />)}
      {marks.map((v) => (
        <g key={v}>
          <path className="mark" d={`M${r3(w + 1.5)} ${r3(-v * k)}h4`} />
          <text x={r3(w + 6.3)} y={r3(-v * k + 0.85)}>{t.height(v)}</text>
        </g>
      ))}
    </svg>
  );
}
