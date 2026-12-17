// The floors on the canvas, in metres with y down (the engine's y up flipped). Floor 1 sits at the building's own
// coordinates, so the outline, the cores and the columns are edited on it in place; floors 2, 3 ... follow below it with
// a gap, as the studio stacks them. Drawn at plan level 0 of ui/PLAN_SPEC.md: apartments in their type colours with the
// outline on their centre lines, no wall thickness, corridors washed, cores in clay, columns as squares with their
// state. While the engine runs
// every floor shows the real candidate plan the engine placed last for it.
import { PlanApartment, PlanColumns, PlanCore, PlanEntrance, PlanFloorTag, PlanLoad, WALL_M, useNumbers, useTexts } from "@spatialtimber/ui";
import { T as TEXTS } from "./texts";
import type { LoadStorey } from "@spatialtimber/ui";
import { boxOf, floorDy, fl } from "@spatialtimber/ui/building";
import type { Pt } from "@spatialtimber/ui";
import type { MixOption } from "./engine/run";
import type { Candidate } from "./engine/preview";
import type { Shape, SupportPoint } from "./model";

export const TYPES = ["1r", "2r", "3r", "4r", "5r"];
export const typeVar = (t: string) => `var(--st-type-${t})`;
type P2 = { x: number; y: number };
const d = (ring: Pt[]) => "M" + ring.map((q) => `${+q[0].toFixed(3)} ${+q[1].toFixed(3)}`).join("L") + "Z";
const clean = (ring: Pt[]) => { const r = ring.slice(); const f = r[0], l = r[r.length - 1]; if (r.length > 1 && Math.abs(f[0] - l[0]) < 1e-9 && Math.abs(f[1] - l[1]) < 1e-9) r.pop(); return r; };

/** The picked measure on the plans:
 *  a fill for each apartment (under its outline and label, which stay), an ink ring on a marked one, a note in the tag. */
export type Paint = { unit: (storey: number, u: any) => { fill: string; mark?: boolean }; tag: (storey: number, units: any[]) => string };
export type ColumnState = "served" | "unserved" | "awkward";
export const stateOf = (sp: MixOption["supports"] | undefined, id: string): ColumnState | undefined => (!sp ? undefined : sp.unserved.includes(id) ? "unserved" : sp.awkward.includes(id) ? "awkward" : "served");

const coreEntry = (r: Pt[], floorBox: { y: number; h: number }) => { const b = boxOf(r); return b.y + b.h / 2 < floorBox.y + floorBox.h / 2 ? "bottom" as const : "top" as const; };

/** One floor of an option at plan level 0, at canvas offset `dy`. Floor 1 leaves its cores and columns to ui's building layer. */
function FloorPlan({ f, i, dy, cores, columns, supports, k, label, editHere, paint, onHot, load }: { f: any; i: number; dy: number; cores: Shape[]; columns: SupportPoint[]; supports?: MixOption["supports"]; k: number; label: boolean; editHere: boolean; paint?: Paint; onHot?: (t: string | null) => void; load?: LoadStorey }) {
  const T = (q: Pt): Pt => [q[0], q[1] + dy];
  const t = useTexts(TEXTS), { num } = useNumbers();
  const apts: Pt[][] = f.units.map((u: any) => clean(u.rings[0].map(fl).map(T)));
  const coreR: Pt[][] = cores.map((s) => clean(s.points.map(fl).map(T)));
  const corr: Pt[][] = (f.corridors ?? []).map((r: P2[]) => clean(r.map(fl).map(T)));
  const all = [...apts, ...coreR, ...corr].flat(), box = all.length ? boxOf(all) : { x: 0, y: dy, w: 0, h: 0 };
  const coreBox = coreR.length ? boxOf(coreR.flat()) : box;
  return (
    <g className={paint ? "mix-painted" : undefined}>
      {load ? <g transform={`translate(0 ${dy})`}><PlanLoad storey={load} k={k} yUp /></g> : corr.map((r, j) => <path key={"c" + j} className="st-plan-common" d={d(r)} />)}
      {paint ? f.units.map((u: any, j: number) => { const p = paint.unit(f.floor ?? i, u); return <path key={"m" + j} data-t={u.typeName} d={d(apts[j])} fill={p.fill} stroke={p.mark ? "var(--st-ink)" : "none"} strokeWidth={p.mark ? 3 : 0} vectorEffect="non-scaling-stroke" />; }) : null}
      {f.units.map((u: any, j: number) => <g key={u.id} data-t={u.typeName} onPointerEnter={onHot ? () => onHot(u.typeName) : undefined} onPointerLeave={onHot ? () => onHot(null) : undefined}><PlanApartment points={apts[j]} type={u.typeName} area={num(u.area)} k={k} label={label} empty={!!paint} /></g>)}
      {editHere ? null : coreR.map((r, j) => { const b = boxOf(r); return <PlanCore key={j} x={b.x} y={b.y} w={b.w} h={b.h} k={k} type={cores[j].coreType === "twin-lift" ? "twin-lift" : "stair-wrap"} entry={coreEntry(r, coreBox)} />; })}
      {f.units.filter((u: any) => u.entrance).map((u: any, j: number) => { const a = T(fl(u.entrance.a)), b = T(fl(u.entrance.b)); return <PlanEntrance key={"e" + j} room={clean(u.rings[0].map(fl).map(T))} at={[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]} k={k} offset={WALL_M.boundary / 2 - 2.3 * k} />; })}
      {editHere ? null : <PlanColumns points={columns.map((p) => ({ id: p.id, at: T(fl(p)), state: stateOf(supports, p.id) }))} k={k} level={0} />}
      <PlanFloorTag x={box.x} y={box.y} text={paint ? t.floorTag(i + 1, f.units.length) + paint.tag(f.floor ?? i, f.units) : editHere ? t.floorTagEdit(i + 1, f.units.length) : t.floorTag(i + 1, f.units.length)} k={k} />
    </g>
  );
}

/** Always `floors` floors, so the canvas never jumps: the option's plans when there is one; while
 *  the building is being set up, nothing here: ui's BuildingGhosts greys the floors below floor 1. */
export function Floors({ outline, cores, columns, option, floors, k, running, trial, paint, onHot, label = true, load }: { outline: Pt[]; cores: Shape[]; columns: SupportPoint[]; option: MixOption | null; floors: number; k: number; running: boolean; trial?: Trial; paint?: Paint; onHot?: (t: string | null) => void; label?: boolean;
  /** the slab load per storey (the Structure measure picked), drawn under the apartment outlines */
  load?: LoadStorey[] }) {
  const o = outline.map((p) => [p[0], -p[1]] as Pt), bb = boxOf(o);
  if (running) return <>{Array.from({ length: floors }, (_, i) => <TrialFloor key={i} outline={o} cores={cores} columns={columns} i={i} dy={floorDy(i, bb.h)} k={k} cand={trial?.cands[i]} after={!!trial?.after} />)}</>;
  if (!option) return null;   // before a result the app draws ui's BuildingGhosts
  return (
    <>
      {option.floors.map((f, i) => <FloorPlan key={i} f={f} i={i} dy={floorDy(i, bb.h)} cores={cores} columns={columns} supports={option.supports} k={k} label={label} editHere={i === 0} paint={paint} onHot={onHot} load={load?.[i]} />)}
    </>
  );
}

// ---------------------------------------------------------------- while the engine runs
// While the engine runs, each floor shows the real candidate plan the engine placed last for it, replaced several times
// a second, its tag naming the candidate, the method and the apartments it fitted. A second worker places them
// (engine/preview.ts) in step with the engine's own count. Before the first candidate of a floor arrives, its bare slab.
// After placing, while the engine ranks and snaps, the floors keep their last candidate and the columns are ringed.
export const TRIAL_CSS = `.mix-painted .st-plan-apt-g[data-empty] .st-plan-apt{fill:none}
@keyframes mixIn{from{opacity:.35}to{opacity:1}}
.mix-cand{animation:mixIn .14s ease-out}
@media (prefers-reduced-motion: reduce){.mix-cand{animation:none}}`;
const METHOD: Record<string, "methodFree" | "methodStrips"> = { freeform: "methodFree", strips: "methodStrips" };
export type Trial = { cands: (Candidate | undefined)[]; after: boolean };
function TrialFloor({ outline, cores, columns, i, dy, k, cand, after }: { outline: Pt[]; cores: Shape[]; columns: SupportPoint[]; i: number; dy: number; k: number; cand?: Candidate; after: boolean }) {
  const T = (q: Pt): Pt => [q[0], q[1] + dy];
  const o = outline.map(T), bb = boxOf(o), coreR = cores.map((s) => clean(s.points.map(fl).map(T)));
  const t = useTexts(TEXTS), { num } = useNumbers();
  const tag = !cand ? t.trialWaiting(i + 1)
    : t.trial(i + 1, after, num(cand.n), METHOD[cand.engine] ? t[METHOD[cand.engine]] : cand.engine, cand.units.length, cand.wanted);
  return (
    <g>
      <path className="st-plan-common" d={d(o)} />
      {cand ? <g key={cand.n} className="mix-cand">
        {cand.corridors.map((r, j) => <path key={"c" + j} className="st-plan-common" d={d(clean(r.map(fl).map(T)))} />)}
        {cand.units.map((u, j) => <PlanApartment key={j} points={clean(u.ring.map(fl).map(T))} type={u.typeName} area={num(u.area)} k={k} label />)}
      </g> : null}
      {coreR.map((r, j) => { const b = boxOf(r); return <PlanCore key={j} x={b.x} y={b.y} w={b.w} h={b.h} k={k} type={cores[j].coreType === "twin-lift" ? "twin-lift" : "stair-wrap"} entry={b.y + b.h / 2 < bb.y + bb.h / 2 ? "bottom" : "top"} />; })}
      <PlanColumns points={columns.map((p) => ({ id: p.id, at: T(fl(p)) }))} k={k} level={0} editable={after} />
      <PlanFloorTag x={bb.x} y={bb.y} text={tag} k={k} />
    </g>
  );
}
