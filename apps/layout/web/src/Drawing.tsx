// The drawing in progress on the canvas, driven by the run, as the model makes a design (option A, round 2 board 10):
// FLUX.1-schnell draws in 8 Euler steps on the whole picture at once, each taking away an eighth of the noise
// (100, 87.5 ... 12.5 %, then none; schnell's schedule is not shifted).
// - noise: while the model draws, the outline holds grey noise in the model's own cells (0.625 m, its 64 by 64 grid);
// - steps: when the model's labels arrive, the 8 steps play at the model's pace (about 0.4 s each), every cell at once:
//   cell = noise level x noise + (1 - noise level) x its room colour. The engine returns only the result, so these
//   in-between pictures are reconstructed on the straight path flow matching is trained to follow;
// - labels: the labels held while the studio's code processes them;
// - plan: the processed plan with its furniture fades in (a design that is not valid keeps its labels, marked);
// - file: the plan shrinks off to the Designs panel; then noise again for the next design, or the run has ended.
import { useEffect, useMemo, useState } from "react";
import { pct, roomGroup, serverText, useLang, useTexts } from "@spatialtimber/ui";
import { T } from "./texts";
import { serverDe, whyFirst } from "./serverTexts";
import type { EditOutline, Pt } from "@spatialtimber/ui";
import { FurnitureLayer, PlanDetail, boundsOf, withClearRooms } from "./archiveParts";
import type { Design, View } from "./api";

const CELL = 0.625;
/** the noise left after each of the model's 8 steps, from all noise to none */
const LEVELS = [1, 0.875, 0.75, 0.625, 0.5, 0.375, 0.25, 0.125, 0];
/** a step at the model's pace (8 steps in about 3.3 s), and when the canvas has fallen two designs behind the run */
const STEP_MS = 410, STEP_FAST_MS = 150;
const col = (g: string) => `var(--st-plan-${g})`;
type Phase = "noise" | "steps" | "labels" | "plan" | "file";
const HOLD = { plan: 1700, file: 650 };

function inPoly(p: Pt, poly: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function rnd(seed: number) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; }
/** a grey for a noise cell, around the middle between canvas and ink (normal-ish, from three draws) */
const greyOf = (r: () => number) => `color-mix(in srgb, var(--st-ink) ${Math.round(Math.max(4, Math.min(80, 40 + ((r() + r() + r()) / 3 - 0.5) * 95)))}%, var(--st-canvas))`;

/** Which design the canvas shows and in which phase, from the session: the newest design with labels of the run. */
export function useLive(view: View | null, on: boolean): { n: number | null; phase: Phase; d: Design | null; stepMs: number } {
  const [st, setSt] = useState<{ n: number | null; phase: Phase }>({ n: null, phase: "noise" });
  const designs = view?.designs ?? [];
  const latest = [...designs].reverse().find((d) => d.raw) ?? null;
  const shown = st.n == null ? null : designs.find((d) => d.n === st.n) ?? null;
  const drawing = view?.drawing ?? null;
  // a new design's labels while the noise plays: its steps play (from another phase the timers below hand over, so
  // each plan is seen before the next settles; designs come every 3.3 s or so)
  useEffect(() => {
    if (!on || !latest || latest.n === st.n) return;
    if (st.n == null || st.phase === "noise") setSt({ n: latest.n, phase: "steps" });
  }, [on, latest?.n, st.n, st.phase]); // eslint-disable-line react-hooks/exhaustive-deps
  // the steps play out once, whatever else changes meanwhile (the run starts its next design every few seconds)
  useEffect(() => {
    if (!on || st.phase !== "steps") return;
    const behind = latest && st.n != null && latest.n - st.n >= 2;
    const t = setTimeout(() => setSt((s) => (s.phase === "steps" ? { ...s, phase: "labels" } : s)), 8 * (behind ? STEP_FAST_MS : STEP_MS) + 250);
    return () => clearTimeout(t);
  }, [on, st.phase, st.n]); // eslint-disable-line react-hooks/exhaustive-deps
  // the other phases' times
  useEffect(() => {
    if (!on || st.phase === "steps") return;
    let t: ReturnType<typeof setTimeout> | undefined;
    // two or more designs behind the run (processing is slower than drawing now and then): shorter holds, and no
    // waiting for a processed plan when newer labels are there, so the canvas keeps up with the card
    const behind = latest && st.n != null && latest.n - st.n >= 2;
    if (st.phase === "labels" && shown?.processed) setSt((s) => ({ ...s, phase: "plan" }));
    else if (st.phase === "labels" && behind) t = setTimeout(() => setSt({ n: latest!.n, phase: "steps" }), 500);
    else if (st.phase === "plan") {
      const next = (latest && latest.n !== st.n) || (drawing && drawing.n > (st.n ?? 0));
      if (next) t = setTimeout(() => setSt((s) => ({ ...s, phase: "file" })), behind ? 700 : HOLD.plan);
    } else if (st.phase === "file") t = setTimeout(() => setSt((s) => (latest && latest.n !== s.n ? { n: latest.n, phase: "steps" } : { ...s, phase: "noise" })), HOLD.file);
    return () => clearTimeout(t);
  }, [on, st.phase, st.n, !!shown?.processed, latest?.n, drawing?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!on) setSt({ n: null, phase: "noise" }); }, [on]);
  const behind = latest && st.n != null && latest.n - st.n >= 2;
  return { n: st.n, phase: st.phase, d: shown, stepMs: behind ? STEP_FAST_MS : STEP_MS };
}

/** The drawing layer inside ZoomCanvas (metres, y down). */
export function Drawing({ outline, live, drawingN, k }: { outline: EditOutline; live: { n: number | null; phase: Phase; d: Design | null; stepMs: number }; drawingN: number | null; k: number }) {
  const t = useTexts(T), lang = useLang();
  const pts = outline.points as Pt[];
  const b = useMemo(() => boundsOf(pts), [pts]);
  const raw = live.d?.raw?.plan ?? null;
  const proc = live.d?.processed?.valid ? live.d.processed : null;
  const ph = live.phase;
  // one noise for a design from the noise phase into its steps: seeded by the design's number
  const seedN = ph === "noise" ? drawingN ?? 0 : live.n ?? 0;
  const cells = useMemo(() => {
    const r = rnd(seedN * 7919 + 3), out: { x: number; y: number; noise: string; fill?: string }[] = [];
    for (let y = b.y1 - CELL / 2; y > b.y0; y -= CELL) for (let x = b.x0 + CELL / 2; x < b.x1; x += CELL) {
      if (!inPoly([x, y], pts)) continue;
      const room = raw?.rooms.find((q) => inPoly([x, y], q.polygon as Pt[]));
      out.push({ x, y, noise: greyOf(r), fill: room ? col(roomGroup(room.type)) : undefined });
    }
    return out;
  }, [b, pts, raw, seedN]);
  // the step the model is at (reconstructed, module comment): 0 (all noise) to 8 (the labels), one every stepMs
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (ph !== "steps") { setStep(ph === "noise" ? 0 : 8); return; }
    setStep(0);
    let s = 0;
    const t = setInterval(() => { s += 1; setStep(s); if (s >= 8) clearInterval(t); }, live.stepMs);
    return () => clearInterval(t);
  }, [ph, live.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const ring = pts.map((q, i) => `${i ? "L" : "M"}${q[0]} ${-q[1]}`).join(" ") + "Z";
  const g = 0.05, noiseLeft = LEVELS[step];
  const showNoise = ph === "noise" || (ph === "steps" && noiseLeft > 0);
  const showRaw = ph === "steps" || ph === "labels" || (ph === "plan" && !proc) || (ph === "file" && !proc);
  const shownPlan = proc?.plan ? withClearRooms(proc.plan, proc.furniture) : undefined;
  // noise left as the model has it: 87.5 %, 100 % (one decimal only where there is one)
  const pctOf = (v: number) => pct(v, Number.isInteger(Math.round(v * 1000) / 10) ? 0 : 1, lang);
  const pr = live.d?.processed, why = !pr?.why ? "" : lang === "en" ? pr.why.split(";")[0] : (pr.why_say ? serverText(pr.why_say, serverDe(), lang) : whyFirst(pr.why_says, pr.why, lang));
  const caption = ph === "noise" ? t.capDrawing(drawingN == null ? "…" : String(drawingN)) : ph === "steps" ? (step < 8 ? t.capStep(live.n, step, pctOf(noiseLeft)) : t.capDrawn(live.n)) : ph === "labels" ? t.capProcessing(live.n) :
    !proc ? t.capNotValid(live.n, why.toUpperCase()) : t.capDone(live.n);
  const cx = (b.x0 + b.x1) / 2, tw = 26 * k, tg = 5 * k, tx = cx - (8 * tw + 7 * tg) / 2, ty = -b.y1 - 12 * k;
  return <g key={`${ph === "steps" || ph === "labels" ? "s" : ph}-${live.n}-${ph === "noise" ? drawingN : ""}`}>
    {showNoise ? cells.map((c, i) => <rect key={"n" + i} x={c.x - CELL / 2 + g} y={-c.y - CELL / 2 + g} width={CELL - 2 * g} height={CELL - 2 * g} style={{ fill: c.noise }} />) : null}
    {showRaw ? cells.map((c, i) => c.fill ? <rect key={"r" + i} className={ph === "steps" ? "lg-step" : ph === "file" ? "lg-gone" : undefined} style={ph === "steps" ? { opacity: 1 - noiseLeft } : undefined}
      x={c.x - CELL / 2 + g} y={-c.y - CELL / 2 + g} width={CELL - 2 * g} height={CELL - 2 * g} fill={c.fill} /> : null) : null}
    {ph === "noise" || ph === "steps" || ph === "labels" ? <path className="lg-ring" d={ring} strokeWidth={1.5 * k} /> : null}
    {ph === "noise" || ph === "steps" ? Array.from({ length: 8 }, (_, s) => <rect key={"t" + s} className={s < step ? "lg-tick lg-tick--done" : "lg-tick"} x={tx + s * (tw + tg)} y={ty} width={tw} height={3 * k} />) : null}
    {(ph === "plan" || ph === "file") && shownPlan ? <g className={ph === "file" ? "lg-file" : "lg-appear"}><PlanDetail plan={shownPlan} k={k} dims={false}><FurnitureLayer furniture={proc!.furniture} /></PlanDetail></g> : null}
    <text className="lg-caption" x={cx} y={ty - 8 * k} textAnchor="middle" style={{ font: `600 ${11 * k}px var(--st-mono)`, letterSpacing: ".08em" }}>{caption}</text>
  </g>;
}
