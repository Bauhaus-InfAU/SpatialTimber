// The drawing in progress on the canvas, driven by the run:
// - noise: while the model draws, the outline glows and fills with flickering noise in the model's own cells (0.625 m,
//   its 64 by 64 grid), a scan running down it;
// - settle: when the model's labels arrive, the cells settle band by band, top down, into them;
// - labels: the labels held while the studio's code processes them;
// - plan: the processed plan with its furniture fades in (a design that is not valid keeps its labels, marked);
// - file: the plan shrinks off to the Designs panel; then noise again for the next design, or the run has ended.
import { useEffect, useMemo, useState } from "react";
import { roomGroup } from "@spatialtimber/ui";
import type { EditOutline, Pt } from "@spatialtimber/ui";
import { FurnitureLayer, PlanDetail, boundsOf, withClearRooms } from "./archiveParts";
import type { Design, View } from "./api";

const CELL = 0.625, NB = 12;
const NOISE = ["living", "bedroom", "children", "kitchen", "bathroom", "corridor"] as const;
const col = (g: string) => `var(--st-plan-${g})`;
type Phase = "noise" | "settle" | "labels" | "plan" | "file";
const HOLD = { settle: 1300, plan: 1700, file: 650 };

function inPoly(p: Pt, poly: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function rnd(seed: number) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; }

/** Which design the canvas shows and in which phase, from the session: the newest design with labels of the run. */
export function useLive(view: View | null, on: boolean): { n: number | null; phase: Phase; d: Design | null } {
  const [st, setSt] = useState<{ n: number | null; phase: Phase }>({ n: null, phase: "noise" });
  const designs = view?.designs ?? [];
  const latest = [...designs].reverse().find((d) => d.raw) ?? null;
  const shown = st.n == null ? null : designs.find((d) => d.n === st.n) ?? null;
  const drawing = view?.drawing ?? null;
  // a new design's labels while the noise plays: settle into them (from another phase the timers below hand over, so
  // each plan is seen before the next settles; designs come every 3.3 s or so)
  useEffect(() => {
    if (!on || !latest || latest.n === st.n) return;
    if (st.n == null || st.phase === "noise") setSt({ n: latest.n, phase: "settle" });
  }, [on, latest?.n, st.n, st.phase]); // eslint-disable-line react-hooks/exhaustive-deps
  // the phases' own times
  useEffect(() => {
    if (!on) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    // two or more designs behind the run (processing is slower than drawing now and then): shorter holds, and no
    // waiting for a processed plan when newer labels are there, so the canvas keeps up with the card
    const behind = latest && st.n != null && latest.n - st.n >= 2;
    if (st.phase === "settle") t = setTimeout(() => setSt((s) => ({ ...s, phase: "labels" })), HOLD.settle);
    else if (st.phase === "labels" && shown?.processed) setSt((s) => ({ ...s, phase: "plan" }));
    else if (st.phase === "labels" && behind) t = setTimeout(() => setSt({ n: latest!.n, phase: "settle" }), 500);
    else if (st.phase === "plan") {
      const next = (latest && latest.n !== st.n) || (drawing && drawing.n > (st.n ?? 0));
      if (next) t = setTimeout(() => setSt((s) => ({ ...s, phase: "file" })), behind ? 700 : HOLD.plan);
    } else if (st.phase === "file") t = setTimeout(() => setSt((s) => (latest && latest.n !== s.n ? { n: latest.n, phase: "settle" } : { ...s, phase: "noise" })), HOLD.file);
    return () => clearTimeout(t);
  }, [on, st.phase, st.n, !!shown?.processed, latest?.n, drawing?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!on) setSt({ n: null, phase: "noise" }); }, [on]);
  return { n: st.n, phase: st.phase, d: shown };
}

/** The drawing layer inside ZoomCanvas (metres, y down). */
export function Drawing({ outline, live, drawingN, k }: { outline: EditOutline; live: { n: number | null; phase: Phase; d: Design | null }; drawingN: number | null; k: number }) {
  const pts = outline.points as Pt[];
  const b = useMemo(() => boundsOf(pts), [pts]);
  const raw = live.d?.raw?.plan ?? null;
  const proc = live.d?.processed?.valid ? live.d.processed : null;
  const seedN = live.phase === "noise" ? drawingN ?? 0 : live.n ?? 0;
  const cells = useMemo(() => {
    const r = rnd(seedN * 7919 + 3), out: { x: number; y: number; band: number; noise: string; fill?: string; dur: number }[] = [];
    for (let y = b.y1 - CELL / 2; y > b.y0; y -= CELL) for (let x = b.x0 + CELL / 2; x < b.x1; x += CELL) {
      if (!inPoly([x, y], pts)) continue;
      const room = raw?.rooms.find((q) => inPoly([x, y], q.polygon as Pt[]));
      const f = (b.y1 - y) / (b.y1 - b.y0 || 1);
      out.push({ x, y, band: Math.min(NB - 1, Math.floor((f * 0.8 + r() * 0.2) * NB)), noise: col(NOISE[Math.floor(r() * NOISE.length)]),
        fill: room ? col(roomGroup(room.type)) : undefined, dur: 0.3 + Math.floor(r() * 4) * 0.13 });
    }
    return out;
  }, [b, pts, raw, seedN]);
  const ring = pts.map((q, i) => `${i ? "L" : "M"}${q[0]} ${-q[1]}`).join(" ") + "Z";
  const g = 0.05, ph = live.phase;
  const showNoise = ph === "noise" || ph === "settle";
  const showRaw = ph === "settle" || ph === "labels" || (ph === "plan" && !proc) || (ph === "file" && !proc);
  const shownPlan = proc?.plan ? withClearRooms(proc.plan, proc.furniture) : undefined;
  const caption = ph === "noise" ? `DRAWING #${drawingN ?? "…"} · 64 × 64 CELLS` : ph === "settle" ? `#${live.n} DRAWN` : ph === "labels" ? `PROCESSING #${live.n}` :
    !proc ? `#${live.n} NOT VALID${live.d?.processed?.why ? " · " + live.d.processed.why.split(";")[0].toUpperCase() : ""}` : `#${live.n} PROCESSED AND FURNISHED`;
  const key = `${ph}-${live.n}-${drawingN}`;
  return <g key={key}>
    {showNoise ? cells.map((c, i) => <rect key={"n" + i} className={ph === "settle" ? "lg-out" : "lg-noise"} style={ph === "settle" ? { animationDelay: `${(c.band * HOLD.settle * 0.75) / NB}ms` } : undefined}
      x={c.x - CELL / 2 + g} y={-c.y - CELL / 2 + g} width={CELL - 2 * g} height={CELL - 2 * g} rx={0.06} fill={c.noise}>
      {ph === "noise" ? <animate attributeName="opacity" values="1;.3;1" dur={`${c.dur}s`} repeatCount="indefinite" /> : null}</rect>) : null}
    {showRaw ? cells.map((c, i) => c.fill ? <rect key={"r" + i} className={ph === "settle" ? "lg-in-cell" : ph === "file" ? "lg-gone" : undefined} style={ph === "settle" ? { animationDelay: `${(c.band * HOLD.settle * 0.75) / NB}ms` } : undefined}
      x={c.x - CELL / 2 + g / 2} y={-c.y - CELL / 2 + g / 2} width={CELL - g} height={CELL - g} fill={c.fill} /> : null) : null}
    {ph === "noise" || ph === "settle" ? <g className={ph === "noise" ? "lg-scan-loop" : "lg-scan-once"} style={{ ["--lg-run" as string]: `${b.y1 - b.y0}px` }}>
      <rect x={b.x0 - 0.4} y={-b.y1 - 0.6} width={b.x1 - b.x0 + 0.8} height={0.6} fill="url(#lg-scan-g)" />
      <rect x={b.x0 - 0.4} y={-b.y1 - 0.03} width={b.x1 - b.x0 + 0.8} height={0.06} fill="var(--st-clay)" />
    </g> : null}
    <defs><linearGradient id="lg-scan-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--st-clay)" stopOpacity="0" /><stop offset="1" stopColor="var(--st-clay)" stopOpacity=".35" /></linearGradient></defs>
    {ph === "noise" || ph === "settle" || ph === "labels" ? <path className="lg-glow" d={ring} strokeWidth={0.14} strokeDasharray="2.5 1.2" /> : null}
    {(ph === "plan" || ph === "file") && shownPlan ? <g className={ph === "file" ? "lg-file" : "lg-appear"}><PlanDetail plan={shownPlan} k={k} dims={false}><FurnitureLayer furniture={proc!.furniture} /></PlanDetail></g> : null}
    <text className="lg-caption" x={(b.x0 + b.x1) / 2} y={-b.y1 - 0.9} textAnchor="middle" style={{ font: `600 ${11 * k}px var(--st-mono)`, letterSpacing: ".08em" }}>{caption}</text>
  </g>;
}
