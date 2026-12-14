// The outline editor, live: hover shows the outline in clay with its corners; click a side to select it (a clay dashed
// line, its dashes running, a capsule handle across it: drag it to move the side); the menu box sits beside the side.
import { useRef, useState } from "react";
import { PlanOutline, outlineSideMenu } from "../src/index";
import type { Pt, WallKind } from "../src/index";

const START: Pt[] = [[0, 0], [10, 0], [10, 6.25], [5.625, 6.25], [5.625, 9.375], [0, 9.375]];
const KINDS: WallKind[] = ["facade", "facade", "corridor", "core", "party", "facade"];
const VIEW: [number, number, number, number] = [-1.2, -1.2, 11.2, 10.8];
export function OutlineDemo() {
  const [pts, setPts] = useState<Pt[]>(START);
  const [sel, setSel] = useState<number | null>(4);
  const [over, setOver] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const S = 44, k = 1 / S;
  const toM = (e: { clientX: number; clientY: number }): Pt => { const b = svg.current!.getBoundingClientRect(); return [VIEW[0] + (e.clientX - b.left) * k, VIEW[1] + (e.clientY - b.top) * k]; };
  const sideDown = (i: number, e: React.PointerEvent<SVGElement>) => {
    e.stopPropagation(); (e.target as Element).setPointerCapture(e.pointerId);
    const a = pts[i], b = pts[(i + 1) % pts.length], horiz = a[1] === b[1], p0 = toM(e), base = pts;
    const move = (ev: PointerEvent) => { const p = toM(ev), dv = Math.round((horiz ? p[1] - p0[1] : p[0] - p0[0]) / 0.125) * 0.125;
      setPts(base.map((q, j) => (j === i || j === (i + 1) % base.length ? (horiz ? [q[0], q[1] + dv] : [q[0] + dv, q[1]]) as Pt : q))); };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  const menu = sel != null ? outlineSideMenu(pts, sel, k, { w: 150, h: 64 }, VIEW) : null;
  return (
    <svg ref={svg} className="st-plan" viewBox={VIEW.slice(0, 2).concat([VIEW[2] - VIEW[0], VIEW[3] - VIEW[1]]).join(" ")} width={(VIEW[2] - VIEW[0]) * S} height={(VIEW[3] - VIEW[1]) * S} onClick={(e) => { if (e.target === svg.current) setSel(null); }}>
      <g onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)}>
        <path className="st-plan-room" data-room="other" d={"M" + pts.map((p) => p.join(" ")).join("L") + "Z"} style={{ opacity: 0.35 }} />
        <PlanOutline points={pts} kinds={KINDS} k={k} entrance={{ seg: 2, t0: 1.25, t1: 2.5 }} selectedSeg={sel} onSegClick={setSel} over={over} onSideDown={sideDown} />
      </g>
      {menu ? <rect id="outline-menu" data-side={menu.side} x={menu.at[0]} y={menu.at[1]} width={150 * k} height={64 * k} rx={6 * k} style={{ fill: "var(--st-card)", stroke: "var(--st-line)", strokeWidth: 1, vectorEffect: "non-scaling-stroke" }} /> : null}
    </svg>
  );
}
