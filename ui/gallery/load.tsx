// The load layer of a structure estimate (planLoad.tsx): a made-up storey of 10 x 7.5 m in the engine's form.
import { useState } from "react";
import { LoadLegend, PlanLoad, LOAD_CELL_M } from "../src/index";
import type { LoadSeg, LoadStorey, LoadWall } from "../src/index";

const W = 10, H = 7.5, G = LOAD_CELL_M;
const slab = Array.from({ length: Math.round(W / G) * Math.round(H / G) }, (_, i) => {
  const x = (i % Math.round(W / G)) * G, y = Math.floor(i / Math.round(W / G)) * G;
  // most used halfway between the outline and the carrying wall at x = 5, over capacity in one corner
  const u = 0.15 + 0.85 * Math.sin((Math.PI * (x + G / 2)) / 5) ** 2 * (0.6 + 0.4 * (y / H)) + (x > 8 && y > 6 ? 0.3 : 0);
  return { x, y, util: u, excluded: Math.abs(x + G / 2 - 5) < G && y < G };
});
const walls: LoadWall[] = [
  { a: [0, 0], b: [W, 0], kind: "outline", load_bearing: true, util: 0.4 },
  { a: [W, 0], b: [W, H], kind: "outline", load_bearing: true, util: 0.7 },
  { a: [W, H], b: [0, H], kind: "outline", load_bearing: true, util: 0.55 },
  { a: [0, H], b: [0, 0], kind: "outline", load_bearing: true, util: 0.3 },
  { a: [5, 0], b: [5, H], kind: "interior", load_bearing: true, util: 0.85 },
  { a: [0, 3.75], b: [5, 3.75], kind: "interior", load_bearing: false, util: null },
  { a: [5, 3.75], b: [10, 3.75], kind: "interior", load_bearing: true, util: 1.08 },
  { a: [7.5, 0], b: [7.5, 3.75], kind: "interior", load_bearing: false, util: null },
];
const STOREY: LoadStorey = { walls, slab };

export function LoadDemo() {
  const [sel, setSel] = useState<LoadSeg | null>(null);
  const PPM = 40, k = 1 / PPM;
  const removed: LoadSeg[] = [[[2.5, 3.75], [2.5, 7.5]]];
  return (
    <div style={{ display: "grid", gap: 10, justifyItems: "start" }}>
      <svg width={11 * PPM} height={8.5 * PPM} viewBox={`-0.5 ${-H - 0.5} 11 8.5`} style={{ background: "var(--st-canvas)", borderRadius: 8 }}
        onClick={() => setSel((s) => (s ? null : [[5, 0], [5, H]]))}>
        <PlanLoad storey={STOREY} k={k} yUp selected={sel ? [sel] : undefined} removed={removed} />
      </svg>
      <LoadLegend removed />
      <p className="st-rank-more">Click the drawing to select the carrying wall at x = 5 m (clay).</p>
    </div>
  );
}
