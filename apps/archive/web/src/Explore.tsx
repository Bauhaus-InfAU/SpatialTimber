// Explore: the pool's panel folded at the left; the plot of every
// measured interior in a card across the top (drag a rail for a range); under it the archive in range as a grid of plans
// beside the picked one on its own framed canvas (pager, zoom, the legend of the colours under it); the right panel tells
// where its area goes and how it performs against every interior of its type, and picks the measure the plans show
// (click the chosen one again: no measure, the rooms in their own colours).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ContextMenu, ErrorNote, Icon, PlanPager, aptType, num, rampColour, textsIn, useContextMenu, useLang, useNumbers, useTexts } from "@spatialtimber/ui";
import type { Lang } from "@spatialtimber/ui";
import { T, caption, count, madeNote, setName, useServerTexts } from "./texts";
import { api } from "./api";
import type { CriteriaSet, Furniture, MeasureDetail, Plan, Row } from "./api";
import { ParallelPlot, defaultAxes, inRange, measureRange } from "./ParallelPlot";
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
export const STARTS: { label: "start0" | "start1" | "start2"; ranges: Ranges }[] = [
  { label: "start0", ranges: { furn: [98, 100], eff: [0.9, 1] } },   // furniture 98 or more, efficiency 90 % or more
  { label: "start1", ranges: { type: ["4r", "5r"], furn: [95, 100] } },   // 4 and 5 rooms, furniture 95 or more
  { label: "start2", ranges: { area: [25, 55], win: [0.5, 1.2] } },   // up to 55 m², many windows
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

/** The criteria set the page opens on: every claim of How it works holds for it (orchestrator, 2026-12-20). */
export const OPEN_SET = "standard";

export function useExplore(rows: Row[], sets: CriteriaSet[] = []) {
  const [ranges, setRanges] = useState<Ranges>(STARTS[0].ranges);
  const [pickedId, setPicked] = useState<string | null>(null);
  // none at first: the plans in their rooms' colours; `measure` is what the plans show: the one
  // pointed at, else the kept one
  const [pinned, setMeasure] = useState<Measure | null>(null);
  const [preview, setPreview] = useState<Measure | null>(null);
  const measure = preview ?? pinned;
  const [shown, setShown] = useState(48);
  const [pool, setPool] = useState({ archive: true, studio: true });
  // the criteria set a plan must meet (null: all plans); a plan not judged under it is in neither side, and counted
  const [crit, setCrit] = useState<string | null>(OPEN_SET);
  // the plot's axes in the visitor's order; until the visitor changes them, as many of the defaults as fit the plot's width
  const [chosen, setAxes] = useState<string[] | null>(null);
  const [plotW, setPlotW] = useState(0);
  const fit = useMemo(() => defaultAxes(plotW), [plotW]);
  const axes = chosen ?? fit;
  const inPool = useMemo(() => rows.filter((r) => (r.studio ? pool.studio : pool.archive)), [rows, pool]);
  const pooled = useMemo(() => (crit === null ? inPool : inPool.filter((r) => r.meets?.includes(crit))), [inPool, crit]);
  const notJudged = useMemo(() => (crit === null ? 0 : inPool.filter((r) => !r.judged?.includes(crit)).length), [inPool, crit]);
  const inr = useMemo(() => pooled.filter((r) => inRange(r, ranges, axes)).sort((a, b) => (b.furn ?? 0) - (a.furn ?? 0) || a.area - b.area), [pooled, ranges, axes]);
  const picked = rows.find((r) => r.id === pickedId) ?? inr[0] ?? null;
  const { plans, want } = usePlans();
  // what the picked plan draws for each measure (server measures.py), fetched when it is picked
  const [details, setDetails] = useState<Record<string, MeasureDetail | null>>({});
  const [hl, setHl] = useState<RoomGroup | null>(null);   // the room type pointed at in the waffle or the legend
  // anything a visitor changed since the opening state (Start over asks first then)
  const dirty = ranges !== STARTS[0].ranges || pickedId !== null || pinned !== null || chosen !== null || !pool.archive || !pool.studio || crit !== OPEN_SET;
  useEffect(() => {
    const id = picked?.id;
    if (!id || id in details) return;
    api.measures(id).then((d) => setDetails((m) => ({ ...m, [id]: d }))).catch(() => setDetails((m) => ({ ...m, [id]: null })));
  }, [picked?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setShown(48); }, [ranges, pool, crit]);
  useEffect(() => { want(inr.slice(0, shown).map((r) => r.id)); if (picked) want([picked.id]); }, [inr, shown, picked]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ranges, setRanges, picked, setPicked, measure, pinned, setMeasure, setPreview, inr, plans, shown, setShown, pool, setPool, pooled, crit, setCrit, sets, notJudged, axes, setAxes, setPlotW, details, hl, setHl, dirty };
}
export type ExploreState = ReturnType<typeof useExplore>;

export function ExploreLeft({ x }: { x: ExploreState }) {
  // the interiors in range as tiles (the left panel holds the archive, the plan gets the room)
  const m = MEASURES.find((q) => q.id === x.measure), p = x.picked;
  const t = useTexts(T), lang = useLang();
  return (
    <div className="st-ar-left">
      <div className="st-ar-head"><span className="st-ar-sub"><b className="st-ar-count">{count(x.inr.length, lang)}</b> {t.inRangeOf(count(x.pooled.length, lang))}</span><span className="st-ar-headnote">{m ? t.colouredBy(m.label) : t.ownColours}</span></div>
      <div className="st-ar-cards">
        {x.inr.slice(0, x.shown).map((r) => {
          const pl = x.plans[r.id];
          return <Tile key={r.id} plan={pl} fill={pl ? measureFill(pl, x.measure, r) : undefined} cap={caption(r.type, r.area, lang)} tag={r.made ? t.madeTag : undefined} value={r.furn === null ? "–" : num(r.furn, 0, lang)} selected={p?.id === r.id} onClick={() => x.setPicked(r.id)} />;
        })}
        {x.inr.length > x.shown ? <button className="st-btn st-btn--secondary st-btn--sm st-ar-more" onClick={() => x.setShown(x.shown + 48)}>{t.showMore(Math.min(48, x.inr.length - x.shown))}</button> : null}
      </div>
      {!x.inr.length ? <p className="st-ar-note">{t.noneInRanges}</p> : null}
      {x.crit !== null && x.notJudged ? <p className="st-ar-note">{t.notJudged(count(x.notJudged, lang), setName(x.crit, lang, true))}</p> : null}
      <div className="st-ar-fill" />
      <p className="st-ar-note">{t.exploreNote}</p>
    </div>
  );
}

/** The folded Performance section's summary: the kept measure, else the furniture score. */
export function perfSummary(kept: string | null | undefined, row: Row, l: Lang): string {
  const m = kept ? INTERIOR_MEASURES.find((q) => q.id === kept) : undefined, t = textsIn(T, l);
  return m ? t.kept(m.label) : row.furn === null ? t.furnFails : t.furnScore(num(row.furn, 0, l));
}

export function ExploreRight({ rows, x }: { rows: Row[]; x: ExploreState }) {
  const p = x.picked, plan = p ? x.plans[p.id] : undefined;
  const t = useTexts(T), lang = useLang(), { num } = useNumbers();
  useServerTexts();   // stc's names of the criteria sets
  // the comparison speaks of the same plans as the list: those of the chosen criteria set, all plans under "All plans"
  const crit = x.crit;
  const cmp = useMemo(() => (crit === null ? rows : rows.filter((r) => r.meets?.includes(crit))), [rows, crit]);
  if (!p) return <p className="st-ar-note">{t.noneInRange}</p>;
  return (
    <div className="st-ar-right">
      {p.made ? <p className="st-ar-note">{madeNote(p.made, lang)}</p> : null}
      {p.judged?.length ? <p className="st-ar-note">{p.meets?.length ? t.meetsList(p.meets.map((s) => setName(s, lang)).join(", ")) : t.meetsNone}</p> : null}
      {p.under ? <p className="st-ar-note">{t.measuredUnder(setName(p.under, lang), setName(OPEN_SET, lang))}</p> : null}
      <Section fold look="label" title={t.areaGoes} note={t.oneSquare} summary={`${num(p.area)} m²`}>
        {plan ? <RoomWaffle plan={plan} highlight={x.hl} onHighlight={x.setHl} /> : <p className="st-ar-note">{t.loadingPlan}</p>}
      </Section>
      <div className="st-ar-rule" />
      <Section fold look="label" title={t.performance} note={crit === null ? t.against(cmp.filter((r) => r.type === p.type).length, aptType(p.type, lang)) : t.againstSet(cmp.filter((r) => r.type === p.type).length, aptType(p.type, lang), setName(crit, lang))} summary={perfSummary(x.pinned, p, lang)}>
        <Performance row={p} rows={cmp} measure={x.pinned} onMeasure={x.setMeasure} onPreview={x.setPreview} plan={plan} detail={x.details[p.id]}
          rangeOf={(m) => measureRange(m, p, cmp, x.ranges, (r) => { x.setPicked(p.id); x.setRanges(r); }, x.axes, x.setAxes, lang)} />
      </Section>
      <div className="st-ar-fill" />
      <p className="st-ar-note">{t.barsNote}</p>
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
  const lang = useLang();
  const shown = useMemo(() => withClearRooms(plan, fu), [plan, fu, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const bounds = useMemo(() => (plan ? boundsOf(plan.rooms.flatMap((r) => r.polygon.map(D))) : null), [plan]);
  const fill = plan ? measureFill(plan, x.measure, p) : undefined;
  const stage = useRef<HTMLDivElement>(null);
  const [plotH, setPlotH] = usePlotHeight();
  const [plotOpen, setPlotOpen] = usePlotOpen();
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
  useServerTexts();   // stc's names of the criteria sets in the menu
  const t = useTexts(T);
  const plotBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = plotBox.current; if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => x.setPlotW(el.clientWidth)); ro.observe(el); x.setPlotW(el.clientWidth);
    return () => ro.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const n = Object.keys(x.ranges).length;
  const start = STARTS.find((q) => JSON.stringify(q.ranges) === JSON.stringify(x.ranges));
  const pick = (id: string) => {
    if (id.startsWith("start:")) x.setRanges(STARTS[Number(id.slice(6))].ranges);
    else if (id === "clear") x.setRanges({});
    else if (id === "pool:archive") x.setPool({ ...x.pool, archive: !x.pool.archive });
    else if (id === "pool:studio") x.setPool({ ...x.pool, studio: !x.pool.studio });
    else if (id === "crit:all") x.setCrit(null);
    else if (id.startsWith("crit:")) x.setCrit(id.slice(5));
  };
  return (
    <div className="st-ar-explore" ref={stage}>
      <div className="st-ar-plot" ref={plotBox} data-folded={!plotOpen} onContextMenu={(e) => ctx.openAt(e, "plot", stage.current)}>
        {/* folded (Martin, 2026-12-20, variant A): the bar alone, its ranges still on (ui: .st-ar-plot[data-folded="true"]) */}
        <div className="st-ar-plotbar">
          <button type="button" className="st-ar-rangepill" aria-haspopup="menu" onClick={(e) => ctx.openAt(e, "plot", stage.current)}>
            <Icon name="more" /><b>{start ? t[start.label] : n ? t.yourRanges : t.noRanges}</b><span>{t.ranges(n)}</span>
          </button>
          {plotOpen ? <PlotHint text={t.plotHint} /> : <span className="st-ar-hint">{t.ofAll(count(x.inr.length, lang), count(x.pooled.length, lang))}</span>}
          {plotOpen
            ? <button type="button" className="st-side-fold" onClick={() => setPlotOpen(false)} aria-label={t.plotFold} title={t.plotFold} aria-expanded={true}><Icon name="chevronUp" /></button>
            : <button type="button" className="st-shapes-btn" onClick={() => setPlotOpen(true)} aria-label={t.plotUnfold} title={t.plotUnfold} aria-expanded={false}>{t.plotOpen}<Icon name="chevron" /></button>}
        </div>
        {plotOpen ? <ParallelPlot rows={x.pooled} ranges={x.ranges} onRanges={x.setRanges} picked={p} onPick={(r) => x.setPicked(r.id)} measure={x.measure} axes={x.axes} onAxes={x.setAxes} height={plotH} /> : null}
      </div>
      {ctx.menu ? <ContextMenu look="list" x={ctx.menu.x} y={ctx.menu.y} title={t.thePlot} sub={t.plotSub(t.ranges(n), count(x.inr.length, lang), count(x.pooled.length, lang))} onPick={pick} onClose={ctx.close}
        entries={[{ title: t.startFrom }, ...STARTS.map((q, i) => ({ id: `start:${i}`, label: t[q.label], checked: q === start })), "-",
          ...(x.sets.length ? [{ title: t.meetsTitle }, ...x.sets.map((s) => ({ id: `crit:${s.id}`, label: setName(s.id, lang), checked: x.crit === s.id })),
            { id: "crit:all", label: t.allPlans, checked: x.crit === null }, "-" as const] : []),
          { title: t.show }, { id: "pool:archive", label: t.archiveInteriors, checked: x.pool.archive, disabled: x.pool.archive && !x.pool.studio },
          { id: "pool:studio", label: t.studioBuildings, checked: x.pool.studio, disabled: x.pool.studio && !x.pool.archive }, "-",
          { id: "clear", label: t.clearRanges, danger: true, disabled: !n }]} /> : null}
      <div className="st-ar-below" style={{ position: "relative" }}>
        {plotOpen ? <div className="st-bottom-grip" style={{ top: -11 }} onPointerDown={gripDown} onPointerMove={gripMove} onPointerUp={gripUp} onPointerCancel={gripUp}
          onDoubleClick={() => setPlotH(PLOT_H)} title={t.grip} /> : null}
        <div className="st-ar-view">
          {plan ? (
            <ZoomCanvas zoomAt="bottom-right" legend={<PlanLegend plan={shown} measure={x.measure} detail={p ? x.details[p.id] : null} highlight={x.hl} onHighlight={x.setHl} />} bounds={bounds} fitKey={`${p?.id}:${plotOpen ? plotH : 0}`} level={(_z, s) => (detailLevel(1 / s) === 3 ? t.levelDetail : t.levelFurniture)} pad={95}>
              {(_v, k) => <PlanDetail plan={shown!} k={k} fill={fill} highlight={x.hl} under={x.measure === "day" ? <DaylightUnder plan={shown!} detail={x.details[p!.id]} k={k} /> : x.measure === "eff" ? <EfficiencyUnder plan={shown!} detail={x.details[p!.id]} k={k} /> : x.measure === "win" ? <WindowsUnder plan={shown!} k={k} /> : undefined} score={(id) => { const r = plan.rooms.find((q) => q.id === id); return x.measure === "furn" && r?.score != null ? num(r.score, 0, lang) : undefined; }}><FurnitureLayer furniture={fu} look={x.measure ? "analysis" : undefined} /><MeasureOverlay plan={shown!} detail={x.details[p!.id]} measure={x.measure} k={k} /></PlanDetail>}
            </ZoomCanvas>
          ) : <div className="st-stage-fill st-canvas" />}
          {p ? <div data-ui className="st-ar-float" data-at="top-left"><PlanPager title={caption(p.type, p.area, lang)} index={Math.max(0, idx)} count={x.inr.length} onPrev={() => step(-1)} onNext={() => step(1)} /></div> : null}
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

/** Whether the plot is shown or folded to its bar (its ranges stay on either way). Shown on every load and after Start
 *  over (Martin, 2026-12-20), so not kept in the browser. */
function usePlotOpen(): [boolean, (v: boolean) => void] {
  return useState(true);
}

export function LoadError({ error, retry }: { error: string; retry: () => void }) {
  const t = useTexts(T);
  return <div className="st-stage-fill st-ar-center"><ErrorNote title={t.loadError} text={error} onRetry={retry} /></div>;
}

/** The plot's hint in whole parts: the parts (split at " · ") that fit the room ui's plot bar leaves it (two lines), never
 *  one cut mid-word; the whole hint is its tooltip. Measured against the bar, whose width does not follow the hint. */
function PlotHint({ text }: { text: string }) {
  const el = useRef<HTMLSpanElement>(null);
  const parts = text.split(" · ");
  const [k, setK] = useState(parts.length);
  const [w, setW] = useState(0);
  useEffect(() => {
    const bar = el.current?.parentElement; if (!bar || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setW(bar.clientWidth)); ro.observe(bar);
    return () => ro.disconnect();
  }, []);
  useLayoutEffect(() => { setK(parts.length); }, [w, text]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const e = el.current; if (!e || k !== parts.length) return;
    // ui's hint box wraps to two lines and cuts past them (design system daf3eb3): a part fits when every line box of it
    // lies inside the box
    const box = e.getBoundingClientRect();
    const inside = (c: Element) => [...c.getClientRects()].every((r) => r.right <= box.right + 0.5 && r.bottom <= box.bottom + 0.5);
    let fit = 0;
    while (fit < e.children.length && inside(e.children[fit])) fit++;
    if (fit !== k) setK(fit);
  });
  return <span className="st-ar-hint" ref={el} title={text}>{parts.slice(0, k).map((p, i) => <span key={i}>{i ? ` · ${p}` : p}</span>)}</span>;
}
