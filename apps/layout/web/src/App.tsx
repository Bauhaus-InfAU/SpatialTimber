// Layout Generator.
// The archive's look and parts: the outline editor and the generator's settings on the canvas, the generated designs
// as a small archive on the left (ranked by the studio's rules, sortable), the selected design's performance on the
// right, the selected design furnished on the canvas; a switch between the raw and the processed version of every
// design. One session in memory on the server; nothing is saved, Start over clears it all.
import { useEffect, useMemo, useRef, useState } from "react";
import { AppShell, ContextMenu, KindLegend, OutlineTools, PlanApartment, useEngine, useOutlineEditor } from "@spatialtimber/ui";
import { inRange } from "@spatialtimber/ui";
import type { EditOutline, MeasureRange, MenuEntry, OutlineShape, Pt, RangeSeries, RoomGroup } from "@spatialtimber/ui";
import { DaylightUnder, EfficiencyUnder, FurnitureLayer, Head, MEASURES, MeasureOverlay, Performance, PlanDetail, PlanLegend, PlanPager, RoomWaffle, Tile, WindowsUnder, ZoomCanvas, boundsOf, detailLevel, measureFill, withClearRooms } from "./archiveParts";
import type { Measure, Row } from "./archiveParts";
import { api, merge } from "./api";
import type { Design, Mode, Run, Version, View } from "./api";
import { Drawing, useLive } from "./Drawing";
import { LAYOUT_LINKS } from "./links";
import { LAYOUT_HOW } from "./how";
import "./layout.css";

const Dy = (p: Pt): Pt => [p[0], -p[1]];
const G = 0.625;
/** The outline with its optional support points (2026-12-14): points on outer walls where inner walls may meet the
 *  facade, the blue markers of the training floors. On the 0.625 m grid, inside a side, never at a corner. */
type Outline = EditOutline & { supports?: Pt[] };
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
/** The outer-wall side a point lies inside (not at its ends), or -1. */
function sideOf(o: EditOutline, q: Pt): number {
  const n = o.points.length;
  for (let i = 0; i < n; i++) {
    if ((o.kinds[i] ?? "facade") !== "facade") continue;
    const a = o.points[i], b = o.points[(i + 1) % n];
    if (near(a[0], b[0]) && near(q[0], a[0]) && q[1] > Math.min(a[1], b[1]) + 1e-6 && q[1] < Math.max(a[1], b[1]) - 1e-6) return i;
    if (near(a[1], b[1]) && near(q[1], a[1]) && q[0] > Math.min(a[0], b[0]) + 1e-6 && q[0] < Math.max(a[0], b[0]) - 1e-6) return i;
  }
  return -1;
}
/** The grid point inside an outer wall nearest to q (metres, y up), or null when the outline has no outer wall long enough. */
function snapToFacade(o: EditOutline, q: Pt): Pt | null {
  const n = o.points.length;
  let best: Pt | null = null, bd = Infinity;
  for (let i = 0; i < n; i++) {
    if ((o.kinds[i] ?? "facade") !== "facade") continue;
    const a = o.points[i], b = o.points[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 2 * G - 1e-6) continue;
    const u: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const t = Math.min(L - G, Math.max(G, Math.round(((q[0] - a[0]) * u[0] + (q[1] - a[1]) * u[1]) / G) * G));
    const p: Pt = [+(a[0] + u[0] * t).toFixed(6), +(a[1] + u[1] * t).toFixed(6)], dd = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (dd < bd) { bd = dd; best = p; }
  }
  return best;
}
/** The support points carried over an edit of the outline: a point keeps its relative place along its side when the
 *  side moved or changed length (same side, same direction), snapped to the grid; a point that no longer lies inside
 *  an outer wall is dropped. A new outline (drawn, or a starting shape) clears them (Stage: onDrawn, onPlace). */
function carrySupports(prev: Outline, next: EditOutline): Pt[] | undefined {
  if (!prev.supports?.length) return undefined;
  const out: Pt[] = [];
  for (const q of prev.supports) {
    let p = q;
    const i = sideOf(prev, q);
    if (i >= 0 && next.points.length === prev.points.length) {
      const a = prev.points[i], b = prev.points[(i + 1) % prev.points.length], na = next.points[i], nb = next.points[(i + 1) % next.points.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), nL = Math.hypot(nb[0] - na[0], nb[1] - na[1]);
      const u: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], nu: Pt = [(nb[0] - na[0]) / nL, (nb[1] - na[1]) / nL];
      if (L > 0 && nL >= 2 * G - 1e-6 && near(u[0], nu[0]) && near(u[1], nu[1])) {
        const t = Math.hypot(q[0] - a[0], q[1] - a[1]) / L, tn = Math.min(nL - G, Math.max(G, Math.round((t * nL) / G) * G));
        p = [+(na[0] + nu[0] * tn).toFixed(6), +(na[1] + nu[1] * tn).toFixed(6)];
      }
    }
    if (sideOf(next, p) >= 0 && !out.some((r) => near(r[0], p[0]) && near(r[1], p[1]))) out.push(p);
  }
  return out.length ? out : undefined;
}
const none = () => undefined;
function insidePoly(pts: Pt[], q: Pt): boolean {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > q[1]) !== (yj > q[1]) && q[0] < ((xj - xi) * (q[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
/** Support points as numbered clay rings on the outer walls (look D, Martin 2026-12-14; to move into ui): a hollow
 *  ring of 9 px, the selected one filled, its number inside the apartment; a dashed ring where the next click places
 *  one. Drawn in plan metres (y down), sizes in screen px through k. */
function SupportMarks({ o, k, selected, ghost, onPick }: { o: Outline; k: number; selected: number | null; ghost: Pt | null;
  onPick?: (i: number, e: React.PointerEvent<SVGCircleElement>) => void }) {
  const inward = (q: Pt): Pt => {
    const i = sideOf(o, q); if (i < 0) return [0, 0];
    const a = o.points[i], b = o.points[(i + 1) % o.points.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n: Pt = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L], t = 0.3;
    return insidePoly(o.points, [q[0] + n[0] * t, q[1] + n[1] * t]) ? n : [-n[0], -n[1]];
  };
  const r = 9 * k;
  return <g className="lg-sup">
    {(o.supports ?? []).map((q, i) => {
      const [x, y] = Dy(q), n = inward(q), [tx, ty] = Dy([q[0] + n[0] * 24 * k, q[1] + n[1] * 24 * k]);
      return <g key={i} data-sel={i === selected ? "" : undefined}>
        <circle className="lg-sup-ring" cx={x} cy={y} r={r} />
        <text className="lg-sup-n" x={tx} y={ty} fontSize={12 * k} textAnchor="middle" dominantBaseline="central">{i + 1}</text>
        {onPick ? <circle className="lg-sup-hit" cx={x} cy={y} r={14 * k} onPointerDown={(e) => onPick(i, e)} /> : null}
      </g>;
    })}
    {ghost ? <circle className="lg-sup-ring lg-sup-ghost" cx={ghost[0]} cy={-ghost[1]} r={r} /> : null}
  </g>;
}

// ---- the starting outlines (the editor's Shapes): drawn as the studio's buildings place apartments ----
const SHAPES: (OutlineShape & { rooms: number })[] = [
  { id: "deep", title: "Deep apartment", sub: "8.13 × 13.75 · from the studio's building", rooms: 4,
    outline: { points: [[0, 0], [8.125, 0], [8.125, 13.75], [0, 13.75]], kinds: ["facade", "party", "facade", "facade"], entrance: { seg: 1, t0: 7.5, t1: 9.375 } } },
  { id: "wide", title: "Wide apartment", sub: "11.25 × 7.50 · one long facade", rooms: 3,
    outline: { points: [[0, 0], [11.25, 0], [11.25, 7.5], [0, 7.5]], kinds: ["facade", "party", "party", "party"], entrance: { seg: 2, t0: 4.375, t1: 6.25 } } },
  { id: "corner", title: "Corner L", sub: "10.00 × 11.25 · two facades", rooms: 4,
    outline: { points: [[0, 0], [10, 0], [10, 6.25], [5, 6.25], [5, 11.25], [0, 11.25]], kinds: ["facade", "facade", "party", "party", "facade", "facade"], entrance: { seg: 2, t0: 1.25, t1: 3.125 } } },
  { id: "small", title: "Small apartment", sub: "6.25 × 8.75 · end of a corridor", rooms: 2,
    outline: { points: [[0, 0], [6.25, 0], [6.25, 8.75], [0, 8.75]], kinds: ["facade", "party", "party", "facade"], entrance: { seg: 2, t0: 1.25, t1: 3.125 } } },
];

// ---- ranking and sorting ----
const ver = (d: Design, m: Mode): Version | null => d[m];
const validIn = (d: Design, m: Mode) => !!ver(d, m)?.valid && !!ver(d, m)?.plan;
const cmp = (a: number[] | null | undefined, b: number[] | null | undefined) => {
  if (!a || !b) return (a ? -1 : 0) + (b ? 1 : 0);
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
};
type Sort = "rank" | "furn" | "eff" | "day" | "new";
const SORTS: [Sort, string][] = [["rank", "Rank"], ["furn", "Furniture"], ["eff", "Efficiency"], ["day", "Daylight"], ["new", "Newest"]];
/** valid designs, best first: processed by the studio's rank (generated_rank.rank_key: all plan rules met first, then
 *  the weight of the rules it breaks), raw in the order drawn; or by a measure, or the newest first */
function ordered(ds: Design[], m: Mode, sort: Sort): Design[] {
  const ok = ds.filter((d) => validIn(d, m));
  const by = (f: (r: Row) => number | null | undefined) => [...ok].sort((a, b) => (f(b.processed!.row!) ?? -1) - (f(a.processed!.row!) ?? -1) || a.n - b.n);
  if (sort === "new") return [...ok].sort((a, b) => b.n - a.n);
  if (m === "raw") return ok;
  if (sort === "furn") return by((r) => r.furn);
  if (sort === "eff") return by((r) => r.eff);
  if (sort === "day") return by((r) => r.day);
  return [...ok].sort((a, b) => cmp(a.processed!.rank, b.processed!.rank) || a.n - b.n);
}
const short = (why: string | null | undefined) => (why ?? "not valid").split(";")[0].replace(/(\d+) (\w+) where (\d+)/, "$1 of $3 $2").replace("Children", "child rooms").replace("Bathroom", "baths").replace(/_/g, " ");

// ---- the session: a long poll on the server's state ----
const GEN_KEY = "layout-session-gen";

function useSession() {
  const [view, setView] = useState<View | null>(null);
  const cur = useRef<View | null>(null);
  const apply = (x: View) => { cur.current = merge(cur.current, x); setView(cur.current); };
  useEffect(() => {
    let stop = false;
    (async () => {
      while (!stop) {
        try {
          const c = cur.current;
          apply(await api.state(c?.v ?? 0, c?.gen ?? 0, c ? 25 : 0));
        } catch { await new Promise((r) => setTimeout(r, 1500)); }
      }
    })();
    return () => { stop = true; };
  }, []);
  return { view, apply };
}

/** The archive's interiors of a type, for the comparison (once per type). */
function useArchive(type: string | null): [Row[] | null, boolean] {
  const [got, setGot] = useState<Record<string, { rows: Row[]; stale: boolean }>>({});
  useEffect(() => {
    if (!type || got[type]) return;
    api.archive(type).then((a) => setGot((m) => ({ ...m, [type]: { rows: a.rows, stale: a.state === "stale" } }))).catch(() => setGot((m) => ({ ...m, [type]: { rows: [], stale: false } })));
  }, [type]); // eslint-disable-line react-hooks/exhaustive-deps
  const g = type ? got[type] : undefined;
  return [g ? g.rows : null, !!g?.stale];
}

type Gen = { rooms: number; designs: number; stop: number | null };
type MenuId = "rooms" | "designs" | "stop";

export function App() {
  const { state: engine } = useEngine();
  const { view, apply } = useSession();
  const [outline, setOutline] = useState<Outline>(SHAPES[0].outline);
  const [gen, setGen] = useState<Gen>({ rooms: SHAPES[0].rooms, designs: 10, stop: null });
  const [mode, setMode] = useState<Mode>("processed");
  const [sort, setSort] = useState<Sort>("rank");
  const [sel, setSel] = useState<number | null>(null);
  const [follow, setFollow] = useState(false);
  const [pinned, setPinned] = useState<Measure | null>(null);
  const [preview, setPreview] = useState<Measure | null>(null);
  const [hl, setHl] = useState<RoomGroup | null>(null);   // a room group pointed at in the waffle or the legend
  const [err, setErr] = useState<string | null>(null);
  const [fitKey, setFitKey] = useState(1);
  const measure = preview ?? pinned;
  // a range on the kept measure (ui range template, 2026-12-13): picked on its card, brushed onto the plans and the list
  const [range, setRange] = useState<MeasureRange | null>(null);
  const brush = measure === pinned ? range : null;

  // a fresh start when the page is opened (nothing is saved); a reload of the same tab (also the dev server's own reloads)
  // takes the session up again if no other page has started a new one since
  useEffect(() => {
    const fresh = () => api.reset(SHAPES[0].outline).then((x) => { sessionStorage.setItem(GEN_KEY, String(x.gen)); apply(x); }).catch((e) => setErr(String(e.message ?? e)));
    const mine = sessionStorage.getItem(GEN_KEY);
    if (mine == null) { fresh(); return; }
    api.state(0, -1, 0).then((x) => {
      if (String(x.gen) !== mine || !x.outline) { fresh(); return; }
      first.current = true; setOutline(x.outline); apply(x);
      const last = x.runs.length ? x.runs[x.runs.length - 1] : null;
      if (last) setGen({ rooms: last.rooms, designs: last.designs, stop: last.stop_after_valid });
      if (last && (last.state === "starting" || last.state === "running")) setFollow(true);
    }).catch(() => fresh());
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (view) sessionStorage.setItem(GEN_KEY, String(view.gen)); }, [view?.gen]); // eslint-disable-line react-hooks/exhaustive-deps

  // a changed outline starts from scratch: the server clears the designs
  const okey = JSON.stringify(outline);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setSel(null); setFollow(false);
    const t = setTimeout(() => api.outline(outline).then(apply).catch(() => undefined), 300);
    return () => clearTimeout(t);
  }, [okey]); // eslint-disable-line react-hooks/exhaustive-deps

  const designs = view?.designs ?? [];
  const runs = view?.runs ?? [];
  const running = runs.find((r) => r.state === "starting" || r.state === "running") ?? null;
  const live = useLive(view, follow && (!!running || designs.length > 0));
  const order = useMemo(() => ordered(designs, mode, sort), [designs, mode, sort]);
  // after a run that was followed: the best design, selected on the canvas
  useEffect(() => {
    if (!running && follow && view && live.phase === "plan") {
      const t = setTimeout(() => { const best = ordered(designs, mode, "rank")[0]; setFollow(false); if (best) setSel(best.n); }, 1800);
      return () => clearTimeout(t);
    }
  }, [!!running, follow, live.phase]); // eslint-disable-line react-hooks/exhaustive-deps
  const picked = sel != null ? designs.find((d) => d.n === sel) ?? null : null;
  const pv = picked ? ver(picked, mode) : null;
  const pickedRun = picked ? runs.find((r) => r.id === picked.run) ?? null : null;
  const [rows, stale] = useArchive(picked?.type ?? running?.type ?? null);

  const generate = () => {
    setErr(null); setFollow(true); setSel(null);
    api.run({ outline, rooms: gen.rooms, designs: gen.designs, stop_after_valid: gen.stop }).then(apply).catch((e) => { setFollow(false); setErr(String(e.message ?? e)); });
  };
  const stop = () => { api.stop().then(apply).catch(() => undefined); };
  const restart = () => {
    setOutline(SHAPES[0].outline); setGen({ rooms: SHAPES[0].rooms, designs: 10, stop: null }); setSel(null); setFollow(false); setPinned(null); setMode("processed"); setSort("rank"); setErr(null); setRange(null);
    first.current = true; setFitKey((f) => f + 1);
    api.reset(SHAPES[0].outline).then(apply).catch(() => undefined);
  };
  const pick = (n: number) => { setSel(n); setFollow(false); };
  // the panel's order: the valid ones as sorted, then the others; the pager on the canvas steps through it
  const list = useMemo(() => [...order, ...designs.filter((d) => ver(d, mode) && !validIn(d, mode))], [order, designs, mode]);
  const at = picked ? list.findIndex((d) => d.n === picked.n) : -1;
  const nav = at >= 0 && !follow ? { index: at, count: list.length, prev: () => pick(list[at - 1].n), next: () => pick(list[at + 1].n), close: () => setSel(null) } : null;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !(e.target as HTMLElement).closest?.("input, textarea")) setSel(null); };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, []);

  const valid = order.length;
  // work to lose (ui Start over asks only then): designs drawn, a run on, or an outline other than the first shape
  const dirty = designs.length > 0 || !!running || okey !== JSON.stringify(SHAPES[0].outline);
  return (
    <AppShell app="layout" engine={running ? "busy" : engine} links={LAYOUT_LINKS} how={LAYOUT_HOW} onStartOver={restart}
      startOverAsk={dirty ? `Back to the first outline: ${designs.length ? `the ${designs.length} designs drawn and the outline you drew are` : "the outline you drew is"} cleared.` : undefined}
      left2Title="Designs" left2Badge={String(valid)} left2Width={400}
      left2={<DesignsPanel designs={designs} runs={runs} order={order} mode={mode} sort={sort} setSort={setSort} sel={follow ? null : sel} pick={pick} measure={measure} brush={brush} drawing={view?.drawing ?? null} />}
      rightTitle="Performance" rightBadge={picked && !follow ? `#${picked.n}` : undefined}
      right={<PerfPanel d={follow ? null : picked} mode={mode} rows={rows} stale={stale} pinned={pinned} setPinned={setPinned} setPreview={setPreview} following={follow && !!running} hl={hl} setHl={setHl}
        range={range} setRange={setRange} extra={pinned && mode === "processed" ? sessionSeries(order, pinned) : undefined} />}>
      <Stage outline={outline} setOutline={setOutline} gen={gen} setGen={setGen} view={view} running={running} generate={generate} stop={stop}
        mode={mode} setMode={setMode} d={follow ? null : picked} run={pickedRun} measure={measure} brush={brush} live={follow ? live : null} err={err} setErr={setErr}
        fitKey={fitKey} setFitKey={setFitKey} engineReady={view?.model === "ready"}
        nav={nav} hl={hl} setHl={setHl} />
    </AppShell>
  );
}

// ---- the left panel: the designs of this outline, ranked, sortable ----
function DesignsPanel({ designs, runs, order, mode, sort, setSort, sel, pick, measure, brush, drawing }: { designs: Design[]; runs: Run[]; order: Design[]; mode: Mode; sort: Sort; setSort: (s: Sort) => void; sel: number | null; pick: (n: number) => void; measure: Measure | null; brush: MeasureRange | null; drawing: View["drawing"] }) {
  const raw = brush && measure && mode === "processed" ? MEASURES.find((m) => m.id === measure)?.raw : undefined;
  const inside = (d: Design) => !raw || inRange(raw(d.processed!.row!), brush);
  const failed = designs.filter((d) => ver(d, mode) && !validIn(d, mode));
  const pending = designs.filter((d) => !ver(d, mode));
  if (!designs.length && !drawing) {
    return <div className="st-ar-left"><div className="st-ar-head"><span className="st-ar-sub"><b className="st-ar-count">0</b> designs yet</span></div>
      <p className="st-ar-note lg-empty">Draw an outline or pick a shape, set the rooms, press Generate. The model draws each design in about 3.4 s; each is then processed and furnished, and lands here, best first. Every run adds to them; a new outline starts again.</p></div>;
  }
  return (
    <div className="st-ar-left">
      <div className="st-ar-head"><span className="st-ar-sub">{raw ? <><b className="st-ar-count">{order.filter(inside).length}</b> in range of {order.length} valid · {runs.length} {runs.length === 1 ? "run" : "runs"}</> : <><b className="st-ar-count">{order.length}</b> valid of {designs.length} drawn{designs.length ? ` (${Math.round((order.length / designs.length) * 100)} %)` : ""} · {runs.length} {runs.length === 1 ? "run" : "runs"}</>}</span><span className="st-ar-headnote">{mode === "processed" ? "processed" : "raw, as the model drew"}</span></div>
      <div className="lg-sort">
        <span className="st-ar-lbl">Sort</span>
        <div className="st-seg" role="tablist" aria-label="Sort">{SORTS.map(([id, label]) => <button key={id} className={sort === id ? "active" : ""} disabled={mode === "raw" && id !== "new" && id !== "rank"} onClick={() => setSort(id)}>{label}</button>)}</div>
      </div>
      <div className="st-ar-cards">
        {order.map((d, i) => {
          const v = ver(d, mode)!, p = v.plan!;
          const value = mode === "processed" ? (sort === "eff" ? pct(v.row?.eff) : sort === "day" ? pct(v.row?.day) : v.row?.furn == null ? "–" : v.row.furn.toFixed(1)) : `${(p.area ?? 0).toFixed(0)} m²`;
          const tile = <Tile key={d.n} plan={p} fill={measureFill(p, measure, v.row, brush)} tag={`${i + 1} · #${d.n}${runs.length > 1 ? ` · run ${d.run}` : ""}`} value={value} selected={d.n === sel} onClick={() => pick(d.n)} />;
          return inside(d) ? tile : <div key={d.n} className="lg-out" title="outside the range">{tile}</div>;
        })}
        {pending.map((d) => <div key={"p" + d.n} className="lg-wait">processing #{d.n}</div>)}
        {drawing ? <div className="lg-wait">drawing #{drawing.n}</div> : null}
      </div>
      {failed.length ? <><div className="st-ar-head"><span className="st-ar-lbl">Not valid</span><span className="st-ar-headnote st-ar-mono-v">{failed.length}</span></div>
        <div className="st-ar-cards lg-off">{failed.map((d) => <Tile key={d.n} plan={d.raw?.plan ?? undefined} tag={short(ver(d, mode)?.why)} value={`#${d.n}`} selected={d.n === sel} onClick={() => pick(d.n)} />)}</div></> : null}
      <div className="st-ar-fill" />
      <p className="st-ar-note">Valid: a plan with the right number of rooms{mode === "processed" ? ", as the studio reads it" : ", counted as the model drew them"}. Every other rule only orders them. Nothing is saved; Start over clears it all.</p>
    </div>
  );
}
/** this session's valid designs on the range bar, as a line over the archive's histogram */
function sessionSeries(order: Design[], m: Measure): RangeSeries {
  const raw = MEASURES.find((x) => x.id === m)?.raw;
  return { label: "designs of this session", look: "line", values: raw ? order.map((d) => raw(d.processed!.row!)).filter((x): x is number => x != null) : [] };
}
const pct = (v: number | null | undefined) => (v == null ? "–" : `${Math.round(v * 100)} %`);

// ---- the right panel: the selected design's performance, against the archive's interiors of its type ----
function PerfPanel({ d, mode, rows, stale, pinned, setPinned, setPreview, following, hl, setHl, range, setRange, extra }: { d: Design | null; mode: Mode; rows: Row[] | null; stale: boolean; pinned: Measure | null; setPinned: (m: Measure | null) => void; setPreview: (m: Measure | null) => void; following: boolean; hl: RoomGroup | null; setHl: (g: RoomGroup | null) => void; range: MeasureRange | null; setRange: (r: MeasureRange | null) => void; extra?: RangeSeries }) {
  if (!d) return <div className="st-ar-right"><p className="st-ar-note">{following ? "The canvas follows the design being drawn. Its measures appear here once it is processed and furnished; pick any design on the left to stop following the run." : "Pick a design to see where its area goes and how it performs against the archive's apartments of its size."}</p></div>;
  const v = ver(d, mode);
  const p = v?.plan ?? d.raw?.plan ?? null;
  return (
    <div className="st-ar-right">
      <div className="st-ar-head"><span className="st-ar-headnote st-ar-headnote--ink">{d.type} · {(p?.area ?? 0).toFixed(0)} m² · #{d.n} · run {d.run}</span></div>
      <p className="st-ar-note lg-times">Drawn by the model in {d.sample_s.toFixed(1)} s{d.processed?.seconds != null ? `, processed in ${d.processed.seconds.toFixed(1)} s` : ""}{d.processed?.furnish_s != null ? `, furnished in ${d.processed.furnish_s.toFixed(1)} s` : ""}.</p>
      {p ? <><Head title="Where the area goes" note="one square = 1 m²" /><RoomWaffle plan={p} highlight={hl} onHighlight={setHl} /><div className="st-ar-rule" /></> : null}
      {mode === "processed" && v?.valid && v.row ? <>
        <Head title="Performance" note={rows === null ? "the archive's interiors are loading" : rows.length ? `vs. all ${rows.length} ${d.type} of the archive · pick one to colour the plans` : "pick one to colour the plans"} />
        {rows !== null && !rows.length ? <p className="st-ar-note lg-noarchive">Comparison with the archive not available: its measured interiors have not been prepared on this machine. The bars show the design on its own scale.</p>
          : stale ? <p className="st-ar-note">Compared with the archive as last measured; it has changed since.</p> : null}
        <div className={rows !== null && !rows.length ? "lg-nocompare" : undefined}><Performance row={v.row} rows={rows ?? []} measure={pinned} onMeasure={(m) => setPinned(m === pinned ? null : m)} onPreview={setPreview} plan={v.plan ?? undefined} detail={v.detail} range={range} onRange={setRange} extra={extra} /></div>
      </> : mode === "processed" ? <p className="st-ar-note">{v ? `Not valid after processing: ${short(v.why)}. The studio's code could not read a plan of ${d.type} from the model's labels, so there is nothing to measure.` : "Processing…"}</p>
        : <p className="st-ar-note">A raw design is the model's labels as drawn: no doors, no windows, no furniture. The measures need the processed version: switch to Processed on the canvas.</p>}
      <div className="st-ar-fill" />
      <p className="st-ar-note">The ramp runs from oat (low) to clay (high) everywhere: in these bars, on the rooms of the plan and on the designs' tiles. Point at a measure to see it on the plans; click to keep it, click it again to let go.</p>
    </div>
  );
}

// ---- the canvas ----
const GEN_MENUS = (g: Gen): Record<MenuId, { title: string; entries: MenuEntry[] }> => ({
  rooms: { title: "Rooms per design", entries: [1, 2, 3, 4, 5].map((n) => ({ id: String(n), label: `${n} ${n === 1 ? "room" : "rooms"} · ${n === 1 ? "a studio" : `${n - 1} bedroom${n === 2 ? "" : "s"}`}`, checked: n === g.rooms })) },
  designs: { title: "Designs the model draws in one run", entries: [4, 10, 16, 24].map((n) => ({ id: String(n), label: `${n} designs · about ${aboutS(n)} s`, checked: n === g.designs })) },
  stop: { title: "When the run ends", entries: [{ id: "all", label: `When all ${g.designs} designs are drawn`, checked: g.stop == null }, "-", { title: "Or earlier, once enough are valid" }, ...[1, 3, 5].map((n) => ({ id: `v${n}`, label: `After ${n} valid design${n === 1 ? "" : "s"}`, checked: g.stop === n }))] },
});
const aboutS = (n: number) => Math.round((n * 4.4) / 5) * 5;

function GenPill({ g, open, onOpen, running, drawing, generate, stop, ready }: { g: Gen; open: MenuId | null; onOpen: (m: MenuId, el: HTMLElement) => void; running: Run | null; drawing: View["drawing"]; generate: () => void; stop: () => void; ready: boolean }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!running) return; const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, [running]);
  if (running) {
    const r = running, s = Math.max(0, Math.round(now / 1000 - r.started));
    const done = r.drawn;
    return <span className="st-ar-search" role="status"><span className="st-ar-search-n">{r.state === "starting" ? "Preparing the outline" : drawing ? `Drawing ${Math.min(r.designs, done + 1)} of ${r.designs}` : `All ${done} drawn, processing`} · {r.valid} valid · {s} s</span>
      <span className="st-ar-search-bar"><i style={{ width: `${Math.round((done / r.designs) * 100)}%` }} /></span>
      <button type="button" className="st-ar-search-go" style={{ background: "var(--st-hair)" }} onClick={stop} disabled={!!r.stop}>{r.stop ? "Stopping" : "Stop"}</button></span>;
  }
  const btn = (id: MenuId, small: string, title: string, body: React.ReactNode) => (
    <button className="lg-gen-set" aria-expanded={open === id} title={title} onClick={(e) => onOpen(id, e.currentTarget)}><small>{small}</small><span>{body}</span></button>
  );
  return (
    <span className="lg-gen">
      {btn("rooms", "Rooms per design", "How many rooms each design gets: the living room plus the bedrooms", <><b>{g.rooms}</b> {g.rooms === 1 ? "room" : "rooms"}</>)}
      <span className="st-ar-search-sep" />
      {btn("designs", "Designs per run", "How many designs the model draws for this outline in one run, about 4.5 s each", <><b>{g.designs}</b> · about {aboutS(g.designs)} s</>)}
      <span className="st-ar-search-sep" />
      {btn("stop", "Stop the run", "The run ends when all designs are drawn, or earlier once this many valid ones are found", g.stop == null ? <>when <b>all</b> are drawn</> : <>after <b>{g.stop} valid</b></>)}
      <button type="button" className="st-ar-search-go" onClick={generate} disabled={!ready} title={ready ? undefined : "The model is loading"}>{ready ? "Generate" : "Model loading"}</button>
    </span>
  );
}

const total = (d: Design) => d.sample_s + (d.processed?.seconds ?? 0) + (d.processed?.furnish_s ?? 0);
function Stage({ outline, setOutline, gen, setGen, view, running, generate, stop, mode, setMode, d, run, measure, brush, live, err, setErr, fitKey, setFitKey, engineReady, nav, hl, setHl }: {
  outline: Outline; setOutline: React.Dispatch<React.SetStateAction<Outline>>; gen: Gen; setGen: (g: Gen) => void; view: View | null; running: Run | null; generate: () => void; stop: () => void;
  mode: Mode; setMode: (m: Mode) => void; d: Design | null; run: Run | null; measure: Measure | null; brush: MeasureRange | null; live: ReturnType<typeof useLive> | null; err: string | null; setErr: (e: string | null) => void;
  fitKey: number; setFitKey: (f: (x: number) => number) => void; engineReady: boolean;
  nav: { index: number; count: number; prev: () => void; next: () => void; close: () => void } | null;
  hl: RoomGroup | null; setHl: (g: RoomGroup | null) => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const viewRef = useRef({ s: 50, tx: 0, ty: 0 });
  const kRef = useRef(0.02);
  const [menu, setMenu] = useState<{ id: MenuId; x: number; y: number } | null>(null);
  // support points: added from an outer wall's menu, dragged along the outer walls, a click opens their menu
  const latest = useRef(outline); latest.current = outline;
  const [selSup, setSelSup] = useState<number | null>(null);
  const [supMenu, setSupMenu] = useState<{ i: number; x: number; y: number } | null>(null);
  const supDrag = useRef<{ i: number; moved: boolean } | null>(null);
  // placing mode (the Support points button): each click near an outer wall puts a point there, snapped to the grid
  const [placing, setPlacing] = useState(false);
  const [ghost, setGhost] = useState<Pt | null>(null);
  useEffect(() => { if (!placing) setGhost(null); }, [placing]);
  useEffect(() => {
    if (!placing) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setPlacing(false); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [placing]);
  useEffect(() => { if (running || ed.drawing) setPlacing(false); }, [running]); // eslint-disable-line react-hooks/exhaustive-deps
  const placePointer = (kind: "down" | "move" | "up", q: Pt): boolean => {
    if (!placing) return false;
    const o = latest.current, w: Pt = [q[0], -q[1]], p = snapToFacade(o, w);
    const ok = !!p && Math.hypot(p[0] - w[0], p[1] - w[1]) <= 1 && !(o.supports ?? []).some((r) => near(r[0], p[0]) && near(r[1], p[1]));
    if (kind === "move") setGhost((g) => (ok ? (g && near(g[0], p![0]) && near(g[1], p![1]) ? g : p) : null));
    if (kind === "down" && ok) { setSupports([...(o.supports ?? []), p!]); setGhost(null); }
    return true;
  };
  const setSupports = (sp: Pt[]) => setOutline({ ...latest.current, supports: sp.length ? sp : undefined });
  const addSupport = (side: number) => {
    const o = latest.current, a = o.points[side], b = o.points[(side + 1) % o.points.length];
    const p = snapToFacade({ ...o, kinds: o.kinds.map((kd, j) => (j === side ? kd : "party")) }, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    if (p && !(o.supports ?? []).some((r) => near(r[0], p[0]) && near(r[1], p[1]))) setSupports([...(o.supports ?? []), p]);
  };
  const supPointer = (kind: "down" | "move" | "up", q: Pt): boolean => {
    const dd = supDrag.current;
    if (!dd) return false;
    if (kind === "move") {
      const o = latest.current, p = snapToFacade(o, [q[0], -q[1]]), cur = o.supports ?? [];
      if (p && !(near(p[0], cur[dd.i][0]) && near(p[1], cur[dd.i][1])) && !cur.some((r, j) => j !== dd.i && near(r[0], p[0]) && near(r[1], p[1]))) {
        dd.moved = true; setSupports(cur.map((r, j) => (j === dd.i ? p : r)));
      }
    }
    if (kind === "up") {
      supDrag.current = null;
      if (!dd.moved) { const p = (latest.current.supports ?? [])[dd.i], v = viewRef.current; if (p) setSupMenu({ i: dd.i, x: p[0] * v.s + v.tx + 16, y: -p[1] * v.s + v.ty - 52 }); }
    }
    return true;
  };
  const ed = useOutlineEditor({ value: outline, onChange: (o) => setOutline({ ...o, supports: carrySupports(latest.current, o) }), entranceLength: Infinity,
    sideEntries: (i) => ((latest.current.kinds[i] ?? "facade") === "facade" ? [{ id: "support", label: "Add a support point here", icon: "plus" }] : []),
    onSidePick: (id, i) => { if (id === "support") addSupport(i); },
    onDrawn: () => { setOutline((o) => ({ ...o, supports: undefined })); setFitKey((f) => f + 1); },
    onPlace: (s) => { setOutline((o) => ({ ...o, supports: undefined })); const sh = SHAPES.find((q) => q.id === s.id); if (sh) setGen({ ...gen, rooms: sh.rooms }); setFitKey((f) => f + 1); } });
  const v = d ? ver(d, mode) : null;
  const p = v?.plan ?? null;
  const fu = mode === "processed" ? v?.furniture ?? null : null;
  const shown = useMemo(() => (p ? withClearRooms(p, fu) : undefined), [p, fu]);
  const bounds = useMemo(() => boundsOf(outline.points.map(Dy)), [fitKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const fill = p ? measureFill(p, measure, v?.row, brush) : undefined;
  const following = !!live;
  const placed = !!p && !following && !ed.drawing;
  // setting up the outline (no design on the canvas): plan level 0, abstract: no wall thickness,
  // the apartment in its type colour with type and area, the sides as lines by kind as in the kinds legend
  const l0 = !placed && !following && !ed.drawing;
  const size = () => ({ w: stage.current?.clientWidth ?? 1000, h: stage.current?.clientHeight ?? 800 });
  const openMenu = (id: MenuId, el: HTMLElement) => {
    if (menu?.id === id) { setMenu(null); return; }
    const r = el.getBoundingClientRect(), s = stage.current!.getBoundingClientRect();
    setMenu({ id, x: Math.min(r.left - s.left, s.width - 290), y: r.bottom - s.top + 6 });
  };
  const pickMenu = (id: string) => {
    if (!menu) return;
    if (menu.id === "rooms") setGen({ ...gen, rooms: Number(id) });
    if (menu.id === "designs") setGen({ ...gen, designs: Number(id) });
    if (menu.id === "stop") setGen({ ...gen, stop: id === "all" ? null : Number(id.slice(1)) });
    setMenu(null);
  };
  const mm = menu ? GEN_MENUS(gen)[menu.id] : null;
  const hasDesigns = (view?.designs.length ?? 0) > 0;
  return (
    <div className="st-ar-stage lg-stage" ref={stage} data-l0={l0 ? "" : undefined}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("[data-ui]") || !stage.current || running) return;
        const r = stage.current.getBoundingClientRect(), vv = viewRef.current;
        ed.doubleClick([(e.clientX - r.left - vv.tx) / vv.s, (e.clientY - r.top - vv.ty) / vv.s], 1 / vv.s);
      }}>
      <ZoomCanvas zoomAt="bottom-right" level={(_z, s) => (l0 ? "outline" : detailLevel(1 / s) === 3 ? "detail" : "furniture")} bounds={bounds} fitKey={fitKey} pad={130} cursor={ed.drawing || placing ? "crosshair" : undefined}
        onBackground={() => { ed.select(null); setSelSup(null); setSupMenu(null); }}
        legend={placed ? <PlanLegend plan={p!} measure={measure} detail={mode === "processed" ? v?.detail : null} highlight={hl} onHighlight={setHl} /> : undefined}
        kinds={<span className="lg-kinds"><KindLegend kinds={["facade", "party", "entrance"]} labels={{ facade: "outer wall", party: "inner wall" }} /><span className="lg-sup-key"><i />support point{outline.supports?.length ? ` · ${outline.supports.length}` : ""}</span></span>}
        onPointer={(kind, q, e) => (running ? false : supPointer(kind, q) || placePointer(kind, q) || ed.pointer(kind, q, kRef.current, e))}
        overlay={(view_) => { viewRef.current = view_; return <div data-ui>{running ? null : ed.menu(view_, size())}</div>; }}>
        {(_v, k) => {
          kRef.current = k;
          return <>
            {l0 ? <Level0 outline={outline} type={`${gen.rooms}r`} k={k} /> : null}
            {live ? <Drawing outline={outline} live={live} drawingN={view?.drawing?.n ?? null} k={k} /> : null}
            {placed && shown ? <PlanDetail plan={shown} k={k} fill={fill} dims={false} highlight={hl} under={measure === "win" ? <WindowsUnder plan={shown} k={k} /> : mode !== "processed" ? undefined : measure === "day" ? <DaylightUnder plan={shown} detail={v?.detail} k={k} /> : measure === "eff" ? <EfficiencyUnder plan={shown} detail={v?.detail} k={k} /> : undefined}
              score={(id) => { const r = p!.rooms.find((q) => q.id === id); return measure === "furn" && r?.score != null ? r.score.toFixed(0) : undefined; }}>
              <FurnitureLayer furniture={fu} look={measure ? "analysis" : undefined} />{mode === "processed" ? <MeasureOverlay plan={shown} detail={v?.detail} measure={measure} k={k} /> : null}</PlanDetail> : null}
            {ed.layer(k, { placed: placed || following })}
            {outline.supports?.length || ghost ? <SupportMarks o={outline} k={k} selected={selSup} ghost={ghost}
              onPick={running ? undefined : (i, e) => { if (e.button !== 0) return; e.stopPropagation(); ed.select(null); setSelSup(i); setSupMenu(null); supDrag.current = { i, moved: false }; }} /> : null}
          </>;
        }}
      </ZoomCanvas>
      <div data-ui><OutlineTools editor={ed} shapes={SHAPES} note={hasDesigns ? "a new outline clears the designs" : "a few starting outlines"} /></div>
      <div data-ui className="st-ar-float" data-at="top-right"><GenPill g={gen} open={menu?.id ?? null} onOpen={openMenu} running={running} drawing={view?.drawing ?? null} generate={generate} stop={stop} ready={engineReady} /></div>
      {!ed.drawing && !running ? <div data-ui className="st-ar-float" data-at="top-left" style={{ top: 60 }}>
        <div className="lg-toprow">
          <div className="st-seg"><button className={placing ? "active" : ""} aria-pressed={placing} title="Optional: where inner walls may meet the outer walls" onClick={() => { setPlacing(!placing); setSupMenu(null); ed.select(null); }}>
            Support points{outline.supports?.length ? ` · ${outline.supports.length}` : ""}</button></div>
          {placing ? <span className="lg-hint">click an outer wall to place a point · drag a point to move it, click it to delete · Esc to finish</span> : null}
          {hasDesigns && !placing ? <><div className="st-seg" role="tablist" aria-label="Version"><button className={mode === "raw" ? "active" : ""} onClick={() => setMode("raw")}>Raw</button><button className={mode === "processed" ? "active" : ""} onClick={() => setMode("processed")}>Processed</button></div>
          {nav && d && !live ? <span className="lg-pick">
            <PlanPager title={`#${d.n} · ${d.type} · ${(p?.area ?? 0).toFixed(0)} m²`} index={nav.index} count={nav.count} onPrev={nav.prev} onNext={nav.next} />
            <button type="button" className="lg-pick-x" title="Show only the outline (Esc)" aria-label="Show only the outline" onClick={nav.close}>×</button>
          </span> : null}</> : null}
        </div>
      </div> : null}
      {err || run?.error || running?.error ? <div data-ui className="st-ar-float st-ar-placed lg-toast" data-at="top-right-2" onClick={() => setErr(null)}><span className="lg-err">could not run</span><b>{err ?? running?.error ?? run?.error}</b></div> : null}
      {supMenu && outline.supports?.[supMenu.i] ? <div data-ui><ContextMenu look="list" x={supMenu.x} y={supMenu.y} title={`Support point ${supMenu.i + 1}`} sub="drag it along the outer walls"
        entries={[{ id: "remove", label: "Delete the support point", icon: "bin", danger: true }]}
        onPick={(id) => { if (id === "remove") { setSupports((outline.supports ?? []).filter((_, j) => j !== supMenu.i)); setSelSup(null); } setSupMenu(null); }} onClose={() => setSupMenu(null)} /></div> : null}
      {mm && menu ? <div data-ui><ContextMenu look="list" x={menu.x} y={menu.y} title={mm.title} entries={mm.entries} onPick={pickMenu} onClose={() => setMenu(null)} /></div> : null}
    </div>
  );
}

/** The outline at plan level 0 (ui PLAN_SPEC): the apartment filled in its type colour with type and area, no walls;
 *  each side a line of its kind (outer wall 6 px, inner wall 2 px, as KindLegend draws them), the entrance zone a clay
 *  line. The editor's own layer goes on top for the handles, the selection and the dimensions. */
function Level0({ outline: o, type, k }: { outline: EditOutline; type: string; k: number }) {
  const n = o.points.length;
  let a2 = 0; for (let i = 0; i < n; i++) { const p = o.points[i], q = o.points[(i + 1) % n]; a2 += p[0] * q[1] - q[0] * p[1]; }
  const e = o.entrance, ea = e ? o.points[e.seg] : null, eb = e ? o.points[(e.seg + 1) % n] : null;
  const along = (t: number): Pt => { const L = Math.hypot(eb![0] - ea![0], eb![1] - ea![1]) || 1; return Dy([ea![0] + ((eb![0] - ea![0]) * t) / L, ea![1] + ((eb![1] - ea![1]) * t) / L]); };
  return <g className="lg-l0">
    <PlanApartment points={o.points.map(Dy)} type={type} area={Math.abs(a2 / 2).toFixed(0)} k={k} outline={false} />
    {o.points.map((p, i) => {
      // an outer wall's line runs on past a corner by half its width only where the next side is an outer wall too,
      // so the corner closes and nothing sticks out over an inner wall
      const q = o.points[(i + 1) % n], kd = o.kinds[i] ?? "facade", fac = (j: number) => (o.kinds[(j + n) % n] ?? "facade") === "facade";
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, u: Pt = [(q[0] - p[0]) / L, (q[1] - p[1]) / L], h = kd === "facade" ? 7 * k : 1 * k;
      const e0 = kd !== "facade" || fac(i - 1) ? h : 0, e1 = kd !== "facade" || fac(i + 1) ? h : 0;
      const A = Dy([p[0] - u[0] * e0, p[1] - u[1] * e0]), B = Dy([q[0] + u[0] * e1, q[1] + u[1] * e1]);
      return <line key={i} className="lg-l0-side" data-kind={kd} x1={A[0]} y1={A[1]} x2={B[0]} y2={B[1]} />;
    })}
    {e && ea && eb ? (() => { const A = along(e.t0), B = along(e.t1); return <line className="lg-l0-entrance" x1={A[0]} y1={A[1]} x2={B[0]} y2={B[1]} />; })() : null}
  </g>;
}

void none;
