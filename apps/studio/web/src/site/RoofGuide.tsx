// The existing roof under the drawing (H286; DESIGN.md 5.3): its outline as a guide on her plan, and the north arrow
// (IN18), drawn over her canvas without taking any input. Plain SVG in plan metres with her canvas's view box
// (ui/fit.ts `viewBoxOf`); no three.js.
import { useLayoutEffect, useRef, useState } from "react";
import type { ViewerTransform } from "../building/herCanvas";
import { viewBoxOf } from "../ui/fit";
import { roofDims } from "./plan";
import type { SiteRef } from "./plan";
import type { Box4 } from "../studio/dims";
import { dimsShown } from "../studio/buildingLayers";
import { textsIn, useLang } from "@spatialtimber/ui/src/lang";
import { SITE } from "../texts/site";

/** 2026-12-04: the roof's depth on the left, the outline's own on the right (one set per side, studio/buildingLayers.ts). */
const LEFT = dimsShown({ layer: null, drag: null }).roofDepthSide < 0;

/** The roof's dimensions in screen pixels: their lines' distance off the roof, the ticks' half length, the numbers' size. */
const ROOF_DIM_PX = { off: 22, tick: 5, text: 11 };

/** The boxes [x0, y0, x1, y1] in plan metres of the roof's two numbers as RoofGuide writes them (the length above, the
 *  depth left of the roof, both horizontal), for the building's own dimensions to keep clear of (R45, H302;
 *  ui/PlanMarks.tsx). `u` turns screen pixels into metres. */
export function roofLabelBoxes(site: SiteRef | null | undefined, u: (px: number) => number): Box4[] {
  const d = site ? roofDims(site.roof) : null;
  if (!d) return [];
  const w = (t: string) => u([...t].length * ROOF_DIM_PX.text * 0.62 + 4);
  const a = `${d.along.toFixed(2)} m`, c = `${d.across.toFixed(2)} m`;
  const ya = d.y0 - u(ROOF_DIM_PX.off + 4);
  const xc = LEFT ? d.x0 - u(ROOF_DIM_PX.off + 6) : d.x1 + u(ROOF_DIM_PX.off + 6);
  const ym = (d.y0 + d.y1) / 2;
  return [
    [(d.x0 + d.x1) / 2 - w(a) / 2, ya - u(ROOF_DIM_PX.text + 1), (d.x0 + d.x1) / 2 + w(a) / 2, ya + u(3)],
    LEFT ? [xc - w(c), ym - u(ROOF_DIM_PX.text / 2 + 2), xc + u(2), ym + u(ROOF_DIM_PX.text / 2 + 2)] : [xc - u(2), ym - u(ROOF_DIM_PX.text / 2 + 2), xc + w(c), ym + u(ROOF_DIM_PX.text / 2 + 2)],
  ];
}

export function RoofGuide({ site, transform }: { site: SiteRef; transform: ViewerTransform }) {
  useLang();      // drawn again when the language changes
  const ref = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 1000, height: 700 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setSize({ width: el.clientWidth || 1000, height: el.clientHeight || 700 });
    const o = new ResizeObserver(read);
    o.observe(el);
    read();
    return () => o.disconnect();
  }, []);
  const vb = viewBoxOf(transform, size.width, size.height);
  // the roof's width and length along the grid (R29), dimension lines above and left of it, numbers at 11 px
  const d = roofDims(site.roof);
  const mpp = vb[2] / Math.max(1, size.width);
  const off = ROOF_DIM_PX.off * mpp, tick = ROOF_DIM_PX.tick * mpp, fs = ROOF_DIM_PX.text * mpp;
  const xv = d ? (LEFT ? d.x0 - off : d.x1 + off) : 0;
  return (
    <>
      <svg ref={ref} className="ss-roof" viewBox={vb.join(" ")} aria-hidden="true">
        {site.roof.map((r, i) => (
          <polygon key={i} points={r.map(([x, y]) => `${x},${y}`).join(" ")} />
        ))}
        {d && (
          <g className="ss-dims">
            <line x1={d.x0} y1={d.y0 - off} x2={d.x1} y2={d.y0 - off} />
            <line x1={d.x0} y1={d.y0 - off - tick} x2={d.x0} y2={d.y0 - off + tick} />
            <line x1={d.x1} y1={d.y0 - off - tick} x2={d.x1} y2={d.y0 - off + tick} />
            <line x1={xv} y1={d.y0} x2={xv} y2={d.y1} />
            <line x1={xv - tick} y1={d.y0} x2={xv + tick} y2={d.y0} />
            <line x1={xv - tick} y1={d.y1} x2={xv + tick} y2={d.y1} />
            <text x={(d.x0 + d.x1) / 2} y={d.y0 - off - 4 * mpp} style={{ fontSize: fs }}>{textsIn(SITE).metres2(d.along)}</text>
            <text x={LEFT ? xv - 6 * mpp : xv + 6 * mpp} y={(d.y0 + d.y1) / 2} style={LEFT ? { fontSize: fs, textAnchor: "end" } : { fontSize: fs }} className="v">{textsIn(SITE).metres2(d.across)}</text>
          </g>
        )}
      </svg>
      <svg className="ss-north" viewBox="-20 -20 40 40" aria-label={textsIn(SITE).northAria(Math.round(site.northDeg))}>
        <g transform={`rotate(${site.northDeg})`}>
          <path d="M0 -15 L6 8 L0 4 L-6 8 Z" />
        </g>
        <text x="0" y="19">N</text>
      </svg>
    </>
  );
}
