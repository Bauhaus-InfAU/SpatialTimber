// Explore: the pool's panel folded at the left; the plot of every
// measured interior in a card across the top (drag a rail for a range); under it the archive in range as a grid of plans
// beside the picked one on its own framed canvas (pager, zoom, the legend of the colours under it); the right panel tells
// where its area goes and how it performs against every interior of its type, and picks the measure the plans show
// (click the chosen one again: no measure, the rooms in their own colours).
import { useEffect, useMemo, useRef, useState } from "react";
import { ContextMenu, ErrorNote, Icon, PlanPager, rampColour, useContextMenu } from "@spatialtimber/ui";
import { api } from "./api";
import type { Furniture, MeasureDetail, Plan, Row } from "./api";
import { DEFAULT_AXES, ParallelPlot, inRange, measureRange } from "./ParallelPlot";
import type { Measure, Ranges } from "./ParallelPlot";
import type { RoomGroup } from "@spatialtimber/ui";
import { flipY as D, FurnitureLayer, PlanDrawing as PlanDetail, ZoomCanvas, boundsOf, detailLevel, withClearRooms } from "@spatialtimber/ui";
import { DaylightUnder, EfficiencyUnder, INTERIOR_MEASURES, MeasureOverlay, PerformancePanel, PlanLegend, PlanTile, RoomWaffle, Section, WindowsUnder, betterShare, measureFill } from "@spatialtimber/ui";

// The archive's panels, legends and overlays are ui's (interiorPanels.tsx, design system b579c24, 9423038): one
// implementation for the archive and the layout app. The names Match imports stay.
export const MEASURES = INTERIOR_MEASURES;
export const share = betterShare;
export const Performance = PerformancePanel;
export const Tile = PlanTile;
export { measureFill, PlanLegend, RoomWaffle };

export type { Measure };
export const STARTS: { label: string; text: string; ranges: Ranges }[] = [
  { label: "Well furnished, efficient", text: "furniture 98 or more, efficiency 90 % or more", ranges: { furn: [98, 100], eff: [0.9, 1] } },
  { label: "Family apartments", text: "4 and 5 rooms, furniture 95 or more", ranges: { type: ["4r", "5r"], furn: [95, 100] } },
  { label: "Compact and bright", text: "up to 55 m², many windows", ranges: { area: [25, 55], win: [0.5, 1.2] } },
];

const usePlans = () => {
  const [plans, setPlans] = useState<Record<string, Plan>>({});
  const want = (ids: string[]) => {
    for (const id of ids) {
      if (plans[id] || pending.has(id)) continue;
      pending.add(id);
      api.interior(id).then((p) => setPlans((m) => ({ ...m, [id]: p }))).catch(() => undefined).finally(() => pending.delete(id));
    }
  };
  return { plans, want };
};
const pending = new Set<string>();

export function useExplore(rows: Row[]) {
  const [ranges, setRanges] = useState<Ranges>(STARTS[0].ranges);
  const [pickedId, setPicked] = useState<string | null>(null);
  // none at first: the plans in their rooms' colours; `measure` is what the plans show: the one
  // pointed at, else the kept one
  const [pinned, setMeasure] = useState<Measure | null>(null);
  const [preview, setPreview] = useState<Measure | null>(null);
  const measure = preview ?? pinned;
  const [shown, setShown] = useState(48);
  const [pool, setPool] = useState({ archive: true, studio: true });
  // the plot's axes in the visitor's order
  const [axes, setAxes] = useState<string[]>(DEFAULT_AXES);
  const pooled = useMemo(() => rows.filter((r) => (r.studio ? pool.studio : pool.archive)), [rows, pool]);
  const inr = useMemo(() => pooled.filter((r) => inRange(r, ranges, axes)).sort((a, b) => (b.furn ?? 0) - (a.furn ?? 0) || a.area - b.area), [pooled, ranges, axes]);
  const picked = rows.find((r) => r.id === pickedId) ?? inr[0] ?? null;
  const { plans, want } = usePlans();
  // what the picked plan draws for each measure (server measures.py), fetched when it is picked
  const [details, setDetails] = useState<Record<string, MeasureDetail | null>>({});
  const [hl, setHl] = useState<RoomGroup | null>(null);   // the room type pointed at in the waffle or the legend
  // anything a visitor changed since the opening state (Start over asks first then)
  const dirty = ranges !== STARTS[0].ranges || pickedId !== null || pinned !== null || axes !== DEFAULT_AXES || !pool.archive || !pool.studio;
  useEffect(() => {
    const id = picked?.id;
    if (!id || id in details) return;
    api.measures(id).then((d) => setDetails((m) => ({ ...m, [id]: d }))).catch(() => setDetails((m) => ({ ...m, [id]: null })));
  }, [picked?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setShown(48); }, [ranges, pool]);
  useEffect(() => { want(inr.slice(0, shown).map((r) => r.id)); if (picked) want([picked.id]); }, [inr, shown, picked]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ranges, setRanges, picked, setPicked, measure, pinned, setMeasure, setPreview, inr, plans, shown, setShown, pool, setPool, pooled, axes, setAxes, details, hl, setHl, dirty };
}
export type ExploreState = ReturnType<typeof useExplore>;

export function ExploreLeft({ x }: { x: ExploreState }) {
  // the interiors in range as tiles (the left panel holds the archive, the plan gets the room)
  const m = MEASURES.find((q) => q.id === x.measure), p = x.picked;
  return (
    <div className="st-ar-left">
      <div className="st-ar-head"><span className="st-ar-sub"><b className="st-ar-count">{x.inr.length.toLocaleString("en")}</b> in range of {x.pooled.length.toLocaleString("en")}</span><span className="st-ar-headnote">{m ? `rooms coloured by ${m.label.toLowerCase()}` : "rooms in their own colours"}</span></div>
      <div className="st-ar-cards">
        {x.inr.slice(0, x.shown).map((r) => {
          const pl = x.plans[r.id];
          return <Tile key={r.id} plan={pl} fill={pl ? measureFill(pl, x.measure, r) : undefined} cap={`${r.type} · ${Math.round(r.area)} m²`} value={r.furn === null ? "–" : r.furn.toFixed(0)} selected={p?.id === r.id} onClick={() => x.setPicked(r.id)} />;
        })}
        {x.inr.length > x.shown ? <button className="st-btn st-btn--secondary st-btn--sm st-ar-more" onClick={() => x.setShown(x.shown + 48)}>Show {Math.min(48, x.inr.length - x.shown)} more</button> : null}
      </div>
      {!x.inr.length ? <p className="st-ar-note">No interior is in all ranges. Widen a range on the plot, or clear the ranges from its menu.</p> : null}
      <div className="st-ar-fill" />
      <p className="st-ar-note">Every interior inside all ranges of the plot, best furnished first. Click one to open it on the canvas.</p>
    </div>
  );
}

/** The folded Performance section's summary: the kept measure, else the furniture score. */
export function perfSummary(kept: string | null | undefined, row: Row): string {
  const m = kept ? INTERIOR_MEASURES.find((q) => q.id === kept) : undefined;
  return m ? `${m.label.toLowerCase()} kept` : row.furn === null ? "furniture fails" : `furniture ${row.furn.toFixed(0)}`;
}

export function ExploreRight({ rows, x }: { rows: Row[]; x: ExploreState }) {
  const p = x.picked, plan = p ? x.plans[p.id] : undefined;
  if (!p) return <p className="st-ar-note">No interior in range. Widen a range in the plot.</p>;
  return (
    <div className="st-ar-right">
      <Section fold look="label" title="Where the area goes" note="One square is 1 m²." summary={`${p.area.toFixed(0)} m²`}>
        {plan ? <RoomWaffle plan={plan} highlight={x.hl} onHighlight={x.setHl} /> : <p className="st-ar-note">Loading the plan…</p>}
      </Section>
      <div className="st-ar-rule" />
      <Section fold look="label" title="Performance" note={`Against all ${rows.filter((r) => r.type === p.type).length} ${p.type}. Pick one to colour the plans.`} summary={perfSummary(x.pinned, p)}>
        <Performance row={p} rows={rows} measure={x.pinned} onMeasure={x.setMeasure} onPreview={x.setPreview} plan={plan} detail={x.details[p.id]}
          rangeOf={(m) => measureRange(m, p, rows, x.ranges, (r) => { x.setPicked(p.id); x.setRanges(r); }, x.axes, x.setAxes)} />
      </Section>
      <div className="st-ar-fill" />
      <p className="st-ar-note">Longer bars are better on every line. Point at a measure to see it on the plans; click to keep it and drag on its ramp for a range: the plot and the plans keep only what lies in it.</p>
    </div>
  );
}

/** What the colours of the plan mean: the chosen measure's ramp, or, with no measure, the rooms by their colours. */
/** What the colours of the plan mean: the chosen measure's ramp, or, with no measure, the rooms by their colours. */
const Sw = ({ c, hatch, ring, line }: { c?: string; hatch?: boolean; ring?: boolean; line?: "route" | "hot" | "pipe" | "window" }) => (
  <svg width={line ? 22 : 12} height={12} aria-hidden="true">
    {line ? <line x1={1} y1={6} x2={21} y2={6} className={line === "pipe" ? "ar-pipe" : line === "window" ? "ar-ov-window" : line === "hot" ? "ar-route ar-route--hot" : "ar-route"} strokeWidth={line === "hot" ? 3 : 1.8} strokeDasharray={line === "pipe" ? "5 3" : line === "window" ? "8 3" : undefined} />
      : ring ? <circle cx={6} cy={6} r={4.5} className="ar-node ar-node--ring" strokeWidth={2} />
      : hatch ? <><defs><pattern id="ar-sw-h" patternUnits="userSpaceOnUse" width={5} height={5} patternTransform="rotate(45)"><rect width={5} height={5} className="ar-hatch-ground" /><line x1={0} y1={0} x2={0} y2={5} className="ar-hatch-line" strokeWidth={1.6} /></pattern></defs><rect width={12} height={12} rx={2} fill="url(#ar-sw-h)" /></>
      : <rect width={12} height={12} rx={2} fill={c} />}
  </svg>
);
const OATC = rampColour(0), CLAYC = rampColour(0.999);

export function ExploreStage({ rows, x }: { rows: Row[]; x: ExploreState }) {
  const p = x.picked, plan = p ? x.plans[p.id] : undefined;
  const idx = p ? x.inr.findIndex((r) => r.id === p.id) : -1;
  const step = (d: number) => { if (!x.inr.length) return; const i = Math.max(0, Math.min(x.inr.length - 1, (idx < 0 ? 0 : idx + d))); x.setPicked(x.inr[i].id); };
  const [furn, setFurn] = useState<Record<string, Furniture | null>>({});
  useEffect(() => {
    if (!p || p.id in furn) return;
    api.furniture(p.id).then((f) => setFurn((m) => ({ ...m, [p.id]: f }))).catch(() => setFurn((m) => ({ ...m, [p.id]: null })));
  }, [p?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // the selected plan in the rooms the Furnisher was given, so walls, open sides and pieces share one outline
  const fu = p ? furn[p.id] : null;
  const shown = useMemo(() => withClearRooms(plan, fu), [plan, fu]);
  const bounds = useMemo(() => (plan ? boundsOf(plan.rooms.flatMap((r) => r.polygon.map(D))) : null), [plan]);
  const fill = plan ? measureFill(plan, x.measure, p) : undefined;
  const stage = useRef<HTMLDivElement>(null);
  const [plotH, setPlotH] = usePlotHeight();
  const grip = useRef<{ y: number; h: number } | null>(null);
  const gripDown = (e: React.PointerEvent) => { grip.current = { y: e.clientY, h: plotH }; (e.target as Element).setPointerCapture(e.pointerId); };
  const gripMove = (e: React.PointerEvent) => {
    if (!grip.current) return;
    // the plan keeps at least 200 px under the plot
    const max = Math.max(PLOT_MIN, (stage.current?.clientHeight ?? 900) - 300);
    setPlotH(Math.round(Math.min(max, Math.max(PLOT_MIN, grip.current.h + e.clientY - grip.current.y))));
  };
  const gripUp = () => { grip.current = null; };
  const ctx = useContextMenu<"plot">();
  const n = Object.keys(x.ranges).length;
  const start = STARTS.find((q) => JSON.stringify(q.ranges) === JSON.stringify(x.ranges));
  const pick = (id: string) => {
    if (id.startsWith("start:")) x.setRanges(STARTS[Number(id.slice(6))].ranges);
    else if (id === "clear") x.setRanges({});
    else if (id === "pool:archive") x.setPool({ ...x.pool, archive: !x.pool.archive });
    else if (id === "pool:studio") x.setPool({ ...x.pool, studio: !x.pool.studio });
  };
  return (
    <div className="st-ar-explore" ref={stage}>
      <div className="st-ar-plot" onContextMenu={(e) => ctx.openAt(e, "plot", stage.current)}>
        <div className="st-ar-plotbar">
          <button type="button" className="st-ar-rangepill" style={{ flex: "none", whiteSpace: "nowrap", borderColor: "var(--st-line)" }} aria-haspopup="menu" onClick={(e) => ctx.openAt(e, "plot", stage.current)}>
            <Icon name="more" /><b>{start ? start.label : n ? "Your ranges" : "No ranges"}</b><span>{n} {n === 1 ? "range" : "ranges"}</span>
          </button>
          <span className="st-ar-hint" style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>drag on a rail for a range · point at a name to move or remove it · right-click for more</span>
        </div>
        <ParallelPlot rows={x.pooled} ranges={x.ranges} onRanges={x.setRanges} picked={p} onPick={(r) => x.setPicked(r.id)} measure={x.measure} axes={x.axes} onAxes={x.setAxes} height={plotH} />
      </div>
      {ctx.menu ? <ContextMenu look="list" x={ctx.menu.x} y={ctx.menu.y} title="The plot" sub={`${n} ${n === 1 ? "range" : "ranges"} · ${x.inr.length.toLocaleString("en")} of ${x.pooled.length.toLocaleString("en")} in range`} onPick={pick} onClose={ctx.close}
        entries={[{ title: "Start from" }, ...STARTS.map((q, i) => ({ id: `start:${i}`, label: q.label, checked: q === start })), "-",
          { title: "Show" }, { id: "pool:archive", label: "Archive interiors", checked: x.pool.archive, disabled: x.pool.archive && !x.pool.studio },
          { id: "pool:studio", label: "Studio buildings", checked: x.pool.studio, disabled: x.pool.studio && !x.pool.archive }, "-",
          { id: "clear", label: "Clear all ranges", danger: true, disabled: !n }]} /> : null}
      <div className="st-ar-below" style={{ position: "relative" }}>
        <div className="st-bottom-grip" style={{ top: -11 }} onPointerDown={gripDown} onPointerMove={gripMove} onPointerUp={gripUp} onPointerCancel={gripUp}
          onDoubleClick={() => setPlotH(PLOT_H)} title="Drag to give the plot or the plan more room, double-click to reset" />
        <div className="st-ar-view">
          {plan ? (
            <ZoomCanvas zoomAt="bottom-right" legend={<PlanLegend plan={shown} measure={x.measure} detail={p ? x.details[p.id] : null} highlight={x.hl} onHighlight={x.setHl} />} bounds={bounds} fitKey={`${p?.id}:${plotH}`} level={(_z, s) => (detailLevel(1 / s) === 3 ? "detail" : "furniture")} pad={95}>
              {(_v, k) => <PlanDetail plan={shown!} k={k} fill={fill} highlight={x.hl} under={x.measure === "day" ? <DaylightUnder plan={shown!} detail={x.details[p!.id]} k={k} /> : x.measure === "eff" ? <EfficiencyUnder plan={shown!} detail={x.details[p!.id]} k={k} /> : x.measure === "win" ? <WindowsUnder plan={shown!} k={k} /> : undefined} score={(id) => { const r = plan.rooms.find((q) => q.id === id); return x.measure === "furn" && r?.score != null ? r.score.toFixed(0) : undefined; }}><FurnitureLayer furniture={fu} look={x.measure ? "analysis" : undefined} /><MeasureOverlay plan={shown!} detail={x.details[p!.id]} measure={x.measure} k={k} /></PlanDetail>}
            </ZoomCanvas>
          ) : <div className="st-stage-fill st-canvas" />}
          {p ? <div data-ui className="st-ar-float" data-at="top-left"><PlanPager title={`${p.type} · ${Math.round(p.area)} m²`} index={Math.max(0, idx)} count={x.inr.length} onPrev={() => step(-1)} onNext={() => step(1)} /></div> : null}
        </div>
      </div>
    </div>
  );
}

/** The plot's height, dragged on the grip between the plot and the plan, kept in this browser. */
const PLOT_H = 300, PLOT_MIN = 200, PLOT_KEY = "spatialtimber.archive.plot.height";
function usePlotHeight(): [number, (h: number) => void] {
  const [h, setH] = useState(() => { const v = Number(localStorage.getItem(PLOT_KEY)); return v >= PLOT_MIN ? v : PLOT_H; });
  return [h, (v) => { setH(v); localStorage.setItem(PLOT_KEY, String(v)); }];
}

export function LoadError({ error, retry }: { error: string; retry: () => void }) {
  return <div className="st-stage-fill st-ar-center"><ErrorNote title="The archive could not be read" text={error} onRetry={retry} /></div>;
}
