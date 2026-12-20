// Layout Generator.
// The archive's look and parts: the outline editor and the generator's settings on the canvas, the generated designs
// as a small archive on the left (ranked by the studio's rules, sortable), the selected design's performance on the
// right, the selected design furnished on the canvas; a switch between the raw and the processed version of every
// design. One session in memory on the server; nothing is saved, Start over clears it all.
import { useEffect, useMemo, useRef, useState } from "react";
import { AppShell, ContextMenu, RunButton, Section, KindLegend, OutlineTools, PlanApartment, PlanSupports, SupportLegend, useEngine, useOutlineEditor } from "@spatialtimber/ui";
import { aptType, inRange, num as numIn, pct as pctIn, roomName, serverText, textsIn, useLang, useNumbers, useTexts } from "@spatialtimber/ui";
import type { CodeTable, EditOutline, Lang,MeasureRange, MenuEntry, OutlineShape, Pt, RangeSeries, RoomGroup, ServerText } from "@spatialtimber/ui";
import { T } from "./texts";
import { serverDe, useServerDe, whyFirst } from "./serverTexts";
import { DaylightUnder, EfficiencyUnder, FurnitureLayer, MEASURES, MeasureOverlay, Performance, PlanDetail, PlanLegend, PlanPager, RoomWaffle, Tile, WindowsUnder, ZoomCanvas, boundsOf, detailLevel, measureFill, withClearRooms } from "./archiveParts";
import type { Measure, Row } from "./archiveParts";
import { api, merge } from "./api";
import type { Design, Mode, Run, Version, View } from "./api";
import { Drawing, useLive } from "./Drawing";
import { LAYOUT_LINKS } from "./links";
import { LAYOUT_HOW, LAYOUT_HOW_DE } from "./how";
import { carrySupports, near, snapToFacade, suggestSupports } from "./supports";
import type { Outline } from "./supports";
import "./layout.css";

const Dy = (p: Pt): Pt => [p[0], -p[1]];
const none = () => undefined;

// ---- the starting outlines (the editor's Shapes): drawn as the studio's buildings place apartments ----
const SHAPES: (OutlineShape & { rooms: number })[] = [
  { id: "deep", title: "Deep apartment", sub: "", rooms: 4,
    outline: { points: [[0, 0], [8.125, 0], [8.125, 13.75], [0, 13.75]], kinds: ["facade", "party", "facade", "facade"], entrance: { seg: 1, t0: 7.5, t1: 9.375 } } },
  { id: "wide", title: "Wide apartment", sub: "", rooms: 3,
    outline: { points: [[0, 0], [11.25, 0], [11.25, 7.5], [0, 7.5]], kinds: ["facade", "party", "party", "party"], entrance: { seg: 2, t0: 4.375, t1: 6.25 } } },
  { id: "corner", title: "Corner L", sub: "", rooms: 4,
    outline: { points: [[0, 0], [10, 0], [10, 6.25], [5, 6.25], [5, 11.25], [0, 11.25]], kinds: ["facade", "facade", "party", "party", "facade", "facade"], entrance: { seg: 2, t0: 1.25, t1: 3.125 } } },
  { id: "small", title: "Small apartment", sub: "", rooms: 2,
    outline: { points: [[0, 0], [6.25, 0], [6.25, 8.75], [0, 8.75]], kinds: ["facade", "party", "party", "facade"], entrance: { seg: 2, t0: 1.25, t1: 3.125 } } },
];
/** the shapes with their names and sizes in the language shown ("8.13 × 13.75", "8,13 × 13,75") */
function shapesIn(l: Lang): typeof SHAPES {
  const t = textsIn(T, l), size = (o: EditOutline) => { const xs = o.points.map((p) => p[0]), ys = o.points.map((p) => p[1]); return `${numIn(Math.max(...xs) - Math.min(...xs), 2, l)} × ${numIn(Math.max(...ys) - Math.min(...ys), 2, l)}`; };
  const name: Record<string, [string, (d: string) => string]> = { deep: [t.shapeDeep, t.shapeDeepSub], wide: [t.shapeWide, t.shapeWideSub], corner: [t.shapeCorner, t.shapeCornerSub], small: [t.shapeSmall, t.shapeSmallSub] };
  return SHAPES.map((s) => ({ ...s, title: name[s.id][0], sub: name[s.id][1](size(s.outline)) }));
}

// ---- ranking and sorting ----
const ver = (d: Design, m: Mode): Version | null => d[m];
const validIn = (d: Design, m: Mode) => !!ver(d, m)?.valid && !!ver(d, m)?.plan;
const cmp = (a: number[] | null | undefined, b: number[] | null | undefined) => {
  if (!a || !b) return (a ? -1 : 0) + (b ? 1 : 0);
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
};
type Sort = "rank" | "furn" | "eff" | "day" | "new";
const SORTS: [Sort, keyof typeof T][] = [["rank", "sortRank"], ["furn", "sortFurn"], ["eff", "sortEff"], ["day", "sortDay"], ["new", "sortNew"]];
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
/** why a version is not valid, short, in the language shown: in English as before; in German from the server's code
 *  (the raw reasons are this server's; the processed ones are stc's, its why_codes, worded by stc's table) */
function whyOf(v: Version | null | undefined, l: Lang): string {
  if (l === "en" || !v) return short(v?.why);
  if (v.why_say) return serverText(v.why_say, serverDe(), l);
  if (v.why_says?.length) return whyFirst(v.why_says, v.why ?? "", l);
  return v.why ? serverText({ text: short(v.why) }, undefined, l) : textsIn(T, l).notValidShort;
}
/** a failed request as the server's sentence (api.ts keeps its code and values beside the English) */
const sayOf = (e: unknown): ServerText => ((e as { say?: ServerText })?.say ?? { text: String((e as Error)?.message ?? e) });
/** a failed run's reason: the server's sentence when it sent one, else its words as they came (an engine's error) */
const runError = (r: Run | null, de: CodeTable | undefined, l: Lang) => (r?.error ? serverText(r.error_say ?? { text: r.error }, de, l) : "");
/** a plan with its room names in the language shown: German by the room's type (ui's roomName, the glossary) */
function namedIn<P extends { rooms: { type: string; name: string }[] }>(p: P, l: Lang): P {
  if (l === "en") return p;
  return { ...p, rooms: p.rooms.map((r) => ({ ...r, name: r.type === "none" ? textsIn(T, l).unread : roomName(r.type, l) })) };
}

// ---- the session: a long poll on the server's state ----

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
  const [err, setErr] = useState<ServerText | null>(null);
  const t = useTexts(T), lang = useLang();
  useServerDe();
  const [fitKey, setFitKey] = useState(1);
  const measure = preview ?? pinned;
  // a range on the kept measure (ui range template, 2026-12-13): picked on its card, brushed onto the plans and the list
  const [range, setRange] = useState<MeasureRange | null>(null);
  const brush = measure === pinned ? range : null;

  // an opened page takes up the session the service holds (its outline, designs and a run going), so a page opened
  // later, or a second one, shows the same work; only Start over clears it (nothing is saved on disk either way)
  useEffect(() => {
    const fresh = () => api.reset(SHAPES[0].outline).then(apply).catch((e) => setErr(sayOf(e)));
    api.state(0, -1, 0).then((x) => {
      if (!x.outline) { fresh(); return; }
      first.current = true; setOutline(x.outline); apply(x);
      const last = x.runs.length ? x.runs[x.runs.length - 1] : null;
      if (last) setGen({ rooms: last.rooms, designs: last.designs, stop: last.stop_after_valid });
      if (last && (last.state === "starting" || last.state === "running")) setFollow(true);
    }).catch(() => fresh());
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
  // the Designs and Selected design panels stay folded while there is nothing to show; they open with the first design or a press of Generate
  const hasList = designs.length > 0 || !!running;
  const [listOpen, setListOpen] = useState(false);
  const [selOpen, setSelOpen] = useState(false);
  useEffect(() => { if (view) { setListOpen(hasList); setSelOpen(hasList); } }, [hasList, !!view]); // eslint-disable-line react-hooks/exhaustive-deps

  const generate = () => {
    setErr(null); setFollow(true); setSel(null); setListOpen(true); setSelOpen(true);
    api.run({ outline, rooms: gen.rooms, designs: gen.designs, stop_after_valid: gen.stop }).then(apply).catch((e) => { setFollow(false); setErr(sayOf(e)); });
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
    <AppShell app="layout" engine={running ? "busy" : engine} links={LAYOUT_LINKS} how={lang === "de" ? LAYOUT_HOW_DE : LAYOUT_HOW} onStartOver={restart}
      run={<RunTab gen={gen} running={running} drawing={view?.drawing ?? null} generate={generate} stop={stop} ready={view?.model === "ready"} />} runAt="top"
      startOverAsk={dirty ? (designs.length ? t.startOverBoth(designs.length) : t.startOverOutline) : undefined}
      left2Title={t.designsTitle} left2Badge={String(valid)} left2Width={400} left2Open={listOpen} onLeft2Open={setListOpen}
      left2={<DesignsPanel designs={designs} runs={runs} order={order} mode={mode} sort={sort} setSort={setSort} sel={follow ? null : sel} pick={pick} measure={measure} brush={brush} drawing={view?.drawing ?? null} />}
      rightTitle={t.selectedTitle} rightOpen={selOpen} onRightOpen={setSelOpen} rightBadge={picked && !follow ? `#${picked.n}` : undefined}
      right={<PerfPanel d={follow ? null : picked} mode={mode} rows={rows} stale={stale} pinned={pinned} setPinned={setPinned} setPreview={setPreview} following={follow && !!running} hl={hl} setHl={setHl}
        range={range} setRange={setRange} extra={pinned && mode === "processed" ? sessionSeries(order, pinned, t.sessionSeries) : undefined} />}>
      <Stage outline={outline} setOutline={setOutline} gen={gen} setGen={setGen} view={view} running={running}
        mode={mode} setMode={setMode} d={follow ? null : picked} run={pickedRun} measure={measure} brush={brush} live={follow ? live : null} err={err} setErr={setErr}
        fitKey={fitKey} setFitKey={setFitKey}
        nav={nav} hl={hl} setHl={setHl} />
    </AppShell>
  );
}

// ---- the left panel: the designs of this outline, ranked, sortable ----
function DesignsPanel({ designs, runs, order, mode, sort, setSort, sel, pick, measure, brush, drawing }: { designs: Design[]; runs: Run[]; order: Design[]; mode: Mode; sort: Sort; setSort: (s: Sort) => void; sel: number | null; pick: (n: number) => void; measure: Measure | null; brush: MeasureRange | null; drawing: View["drawing"] }) {
  const t = useTexts(T), lang = useLang(), { num, pct } = useNumbers();
  const pc = (v: number | null | undefined) => (v == null ? "–" : pct(v));
  const raw = brush && measure && mode === "processed" ? MEASURES.find((m) => m.id === measure)?.raw : undefined;
  const inside = (d: Design) => !raw || inRange(raw(d.processed!.row!), brush);
  const failed = designs.filter((d) => ver(d, mode) && !validIn(d, mode));
  const pending = designs.filter((d) => !ver(d, mode));
  if (!designs.length && !drawing) {
    return <div className="st-ar-left"><div className="st-ar-head"><span className="st-ar-sub"><b className="st-ar-count">0</b> {t.noneYet}</span></div>
      <p className="st-ar-note lg-empty">{t.emptyNote}</p></div>;
  }
  return (
    <div className="st-ar-left">
      <div className="st-ar-head"><span className="st-ar-sub">{raw ? <><b className="st-ar-count">{order.filter(inside).length}</b> {t.inRange(order.filter(inside).length, order.length)} · {t.runs(runs.length)}</> : <><b className="st-ar-count">{order.length}</b> {t.validOf(designs.length)}{designs.length ? ` (${pct(order.length / designs.length)})` : ""} · {t.runs(runs.length)}</>}</span><span className="st-ar-headnote">{mode === "processed" ? t.headProcessed : t.headRaw}</span></div>
      <div className="lg-sort">
        <span className="st-ar-lbl">{t.sort}</span>
        <select className="st-select" aria-label={t.sort} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>{SORTS.map(([id, key]) => <option key={id} value={id} disabled={mode === "raw" && id !== "new" && id !== "rank"}>{t[key] as string}</option>)}</select>
      </div>
      <div className="st-ar-cards">
        {order.map((d, i) => {
          const v = ver(d, mode)!, p = namedIn(v.plan!, lang);
          const value = mode === "processed" ? (sort === "eff" ? pc(v.row?.eff) : sort === "day" ? pc(v.row?.day) : v.row?.furn == null ? "–" : num(v.row.furn, 1)) : `${num(p.area ?? 0)} m²`;
          const tile = <Tile key={d.n} plan={p} fill={measureFill(p, measure, v.row, brush)} tag={`${i + 1} · #${d.n}${runs.length > 1 ? ` · ${t.tileRun(d.run)}` : ""}`} value={value} selected={d.n === sel} onClick={() => pick(d.n)} />;
          return inside(d) ? tile : <div key={d.n} className="lg-out" title={t.outsideRange}>{tile}</div>;
        })}
        {pending.map((d) => <div key={"p" + d.n} className="lg-wait">{t.processingN(d.n)}</div>)}
        {drawing ? <div className="lg-wait">{t.drawingN(drawing.n)}</div> : null}
      </div>
      {failed.length ? <Section look="label" fold title={t.notValid} tag={String(failed.length)} summary={t.designsN(failed.length)}>
        <div className="st-ar-cards lg-off">{failed.map((d) => <Tile key={d.n} plan={d.raw?.plan ? namedIn(d.raw.plan, lang) : undefined} tag={whyOf(ver(d, mode), lang)} value={`#${d.n}`} selected={d.n === sel} onClick={() => pick(d.n)} />)}</div></Section> : null}
      <div className="st-ar-fill" />
      <p className="st-ar-note">{mode === "processed" ? t.validNoteProcessed : t.validNoteRaw}</p>
    </div>
  );
}
/** this session's valid designs on the range bar, as a line over the archive's histogram */
function sessionSeries(order: Design[], m: Measure, label: string): RangeSeries {
  const raw = MEASURES.find((x) => x.id === m)?.raw;
  return { label, look: "line", values: raw ? order.map((d) => raw(d.processed!.row!)).filter((x): x is number => x != null) : [] };
}

// ---- the right panel: the selected design's performance, against the archive's interiors of its type ----
function PerfPanel({ d, mode, rows, stale, pinned, setPinned, setPreview, following, hl, setHl, range, setRange, extra }: { d: Design | null; mode: Mode; rows: Row[] | null; stale: boolean; pinned: Measure | null; setPinned: (m: Measure | null) => void; setPreview: (m: Measure | null) => void; following: boolean; hl: RoomGroup | null; setHl: (g: RoomGroup | null) => void; range: MeasureRange | null; setRange: (r: MeasureRange | null) => void; extra?: RangeSeries }) {
  const t = useTexts(T), lang = useLang(), { num } = useNumbers();
  if (!d) return <div className="st-ar-right"><p className="st-ar-note">{following ? t.following : t.pickOne}</p></div>;
  const v = ver(d, mode);
  const p0 = v?.plan ?? d.raw?.plan ?? null, p = p0 ? namedIn(p0, lang) : null;
  const type = aptType(d.type, lang);
  const mlabel = (m: Measure) => (MEASURES.find((x) => x.id === m)?.label ?? m);
  return (
    <div className="st-ar-right">
      <div className="st-ar-head"><span className="st-ar-headnote st-ar-headnote--ink">{type} · {num(p?.area ?? 0)} m² · #{d.n} · {t.tileRun(d.run)}</span></div>
      <p className="st-ar-note lg-times">{t.times(num(d.sample_s, 1), d.processed?.seconds != null ? num(d.processed.seconds, 1) : null, d.processed?.furnish_s != null ? num(d.processed.furnish_s, 1) : null)}</p>
      {p ? <><Section look="label" fold title={t.areaTitle} note={t.areaNote} summary={t.roomsArea(p.rooms.length, num(p.area ?? 0))}><RoomWaffle plan={p} highlight={hl} onHighlight={setHl} /></Section><div className="st-ar-rule" /></> : null}
      {mode === "processed" && v?.valid && v.row ? <>
        <Section look="label" fold title={t.perfTitle} note={rows === null ? t.perfLoading : rows.length ? t.perfAgainst(rows.length, type) : t.perfPick}
          summary={pinned ? t.perfColoured(mlabel(pinned)) : t.perfMeasures(MEASURES.filter((m) => m.perf).length)}>
        {rows !== null && !rows.length ? <p className="st-ar-note lg-noarchive">{t.noArchive}</p>
          : stale ? <p className="st-ar-note">{t.staleArchive}</p> : null}
        <div className={rows !== null && !rows.length ? "lg-nocompare" : undefined}><Performance row={v.row} rows={rows ?? []} measure={pinned} onMeasure={(m) => setPinned(m === pinned ? null : m)} onPreview={setPreview} plan={v.plan ?? undefined} detail={v.detail} range={range} onRange={setRange} extra={extra} /></div></Section>
      </> : mode === "processed" ? <p className="st-ar-note">{v ? t.notValidProcessed(whyOf(v, lang), type) : t.processing}</p>
        : <p className="st-ar-note">{t.rawNote}</p>}
      <div className="st-ar-fill" />
      <p className="st-ar-note">{t.rampNote}</p>
    </div>
  );
}

// ---- the canvas ----
const GEN_MENUS = (g: Gen, t: ReturnType<typeof textsIn<typeof T>>): Record<MenuId, { title: string; entries: MenuEntry[] }> => ({
  rooms: { title: t.menuRooms, entries: [1, 2, 3, 4, 5].map((n) => ({ id: String(n), label: t.menuRoomsEntry(n), checked: n === g.rooms })) },
  designs: { title: t.menuDesigns, entries: [4, 10, 16, 24].map((n) => ({ id: String(n), label: t.menuDesignsEntry(n, aboutS(n)), checked: n === g.designs })) },
  stop: { title: t.menuStop, entries: [{ id: "all", label: t.menuStopAll(g.designs), checked: g.stop == null }, "-", { title: t.menuStopEarlier }, ...[1, 3, 5].map((n) => ({ id: `v${n}`, label: t.menuStopAfter(n), checked: g.stop === n }))] },
});
const aboutS = (n: number) => Math.round((n * 4.4) / 5) * 5;

/** ui's run tab at the canvas top centre: Generate with the estimate; while running the progress, the count and the stop */
function RunTab({ gen, running, drawing, generate, stop, ready }: { gen: Gen; running: Run | null; drawing: View["drawing"]; generate: () => void; stop: () => void; ready: boolean }) {
  const t = useTexts(T);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!running) return; const i = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(i); }, [running]);
  if (running) {
    const r = running, s = Math.max(0, Math.round(now / 1000 - r.started)), done = r.drawn;
    const message = r.stop ? t.runStopping : r.state === "starting" ? t.runPreparing : drawing ? t.runDrawing(Math.min(r.designs, done + 1), r.designs) : t.runAllDrawn(done);
    return <RunButton state="running" message={message} detail={t.runDetail(r.valid, s)} progress={r.state === "starting" ? undefined : done / r.designs} onStop={r.stop ? undefined : stop} />;
  }
  if (!ready) return <RunButton state="blocked" label={t.generate} reason={t.modelLoading} />;
  return <RunButton state="idle" label={t.generate} estimate={t.estimate(gen.designs, aboutS(gen.designs))} onRun={generate} />;
}

// the run's settings as a pill at the canvas top right, hidden while a run is on
function GenPill({ g, open, onOpen, running }: { g: Gen; open: MenuId | null; onOpen: (m: MenuId, el: HTMLElement) => void; running: Run | null }) {
  const t = useTexts(T);
  if (running) return null;
  const btn =(id: MenuId, small: string, title: string, body: React.ReactNode) => (
    <button className="lg-gen-set" aria-expanded={open === id} title={title} onClick={(e) => onOpen(id, e.currentTarget)}><small>{small}</small><span>{body}</span></button>
  );
  return (
    <span className="lg-gen">
      {btn("rooms", t.pillRooms, t.pillRoomsTitle, <><b>{g.rooms}</b> {t.pillRoomsWord(g.rooms)}</>)}
      <span className="st-ar-search-sep" />
      {btn("designs", t.pillDesigns, t.pillDesignsTitle, <><b>{g.designs}</b> · {t.pillAbout(aboutS(g.designs))}</>)}
      <span className="st-ar-search-sep" />
      {btn("stop", t.pillStop, t.pillStopTitle, g.stop == null ? <>{t.pillWhen} <b>{t.pillAll}</b> {t.pillAreDrawn}</> : <>{t.pillAfter} <b>{t.pillValid(g.stop)}</b></>)}
    </span>
  );
}

const total = (d: Design) => d.sample_s + (d.processed?.seconds ?? 0) + (d.processed?.furnish_s ?? 0);
function Stage({ outline, setOutline, gen, setGen, view, running, mode, setMode, d, run, measure, brush, live, err, setErr, fitKey, setFitKey, nav, hl, setHl }: {
  outline: Outline; setOutline: React.Dispatch<React.SetStateAction<Outline>>; gen: Gen; setGen: (g: Gen) => void; view: View | null; running: Run | null;
  mode: Mode; setMode: (m: Mode) => void; d: Design | null; run: Run | null; measure: Measure | null; brush: MeasureRange | null; live: ReturnType<typeof useLive> | null; err: ServerText | null; setErr: (e: ServerText | null) => void;
  fitKey: number; setFitKey: (f: (x: number) => number) => void;
  nav: { index: number; count: number; prev: () => void; next: () => void; close: () => void } | null;
  hl: RoomGroup | null; setHl: (g: RoomGroup | null) => void;
}) {
  const t = useTexts(T), lang = useLang(), { num } = useNumbers();
  const de = useServerDe();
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
    sideEntries: (i) => ((latest.current.kinds[i] ?? "facade") === "facade" ? [{ id: "support", label: textsIn(T).supportHere, icon: "plus" }] : []),
    onSidePick: (id, i) => { if (id === "support") addSupport(i); },
    onDrawn: () => { setOutline((o) => ({ ...o, supports: undefined })); setFitKey((f) => f + 1); },
    onPlace: (s) => { setOutline((o) => ({ ...o, supports: undefined })); const sh = SHAPES.find((q) => q.id === s.id); if (sh) setGen({ ...gen, rooms: sh.rooms }); setFitKey((f) => f + 1); } });
  const v = d ? ver(d, mode) : null;
  const p0 = v?.plan ?? null;
  const p = useMemo(() => (p0 ? namedIn(p0, lang) : null), [p0, lang]);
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
  const mm = menu ? GEN_MENUS(gen, t)[menu.id] : null;
  const hasDesigns = (view?.designs.length ?? 0) > 0;
  return (
    <div className="st-ar-stage lg-stage" ref={stage} data-l0={l0 ? "" : undefined} data-placing={placing ? "" : undefined} data-running={running ? "" : undefined}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("[data-ui]") || !stage.current || running) return;
        const r = stage.current.getBoundingClientRect(), vv = viewRef.current;
        ed.doubleClick([(e.clientX - r.left - vv.tx) / vv.s, (e.clientY - r.top - vv.ty) / vv.s], 1 / vv.s);
      }}>
      <ZoomCanvas zoomAt="bottom-right" level={(_z, s) => (l0 ? t.zoomOutline : detailLevel(1 / s) === 3 ? t.zoomDetail : t.zoomFurniture)} bounds={bounds} fitKey={fitKey} pad={130} cursor={ed.drawing || placing ? "crosshair" : undefined}
        onBackground={() => { ed.select(null); setSelSup(null); setSupMenu(null); }}
        legend={placed ? <PlanLegend plan={p!} measure={measure} detail={mode === "processed" ? v?.detail : null} highlight={hl} onHighlight={setHl} /> : undefined}
        kinds={<span className="lg-kinds"><KindLegend kinds={["facade", "party", "entrance"]} labels={{ facade: t.outerWall, party: t.innerWall }} /><SupportLegend count={outline.supports?.length} /></span>}
        onPointer={(kind, q, e) => (running ? false : supPointer(kind, q) || placePointer(kind, q) || ed.pointer(kind, q, kRef.current, e))}
        overlay={(view_) => { viewRef.current = view_; return <div data-ui>{running ? null : ed.menu(view_, size())}</div>; }}>
        {(_v, k) => {
          kRef.current = k;
          return <>
            {l0 ? <Level0 outline={outline} type={aptType(`${gen.rooms}r`, lang)} k={k} /> : null}
            {live ? <Drawing outline={outline} live={live} drawingN={view?.drawing?.n ?? null} k={k} /> : null}
            {placed && shown ? <PlanDetail plan={shown} k={k} fill={fill} dims={false} highlight={hl} under={measure === "win" ? <WindowsUnder plan={shown} k={k} /> : mode !== "processed" ? undefined : measure === "day" ? <DaylightUnder plan={shown} detail={v?.detail} k={k} /> : measure === "eff" ? <EfficiencyUnder plan={shown} detail={v?.detail} k={k} /> : undefined}
              score={(id) => { const r = p!.rooms.find((q) => q.id === id); return measure === "furn" && r?.score != null ? num(r.score) : undefined; }}>
              <FurnitureLayer furniture={fu} look={measure ? "analysis" : undefined} />{mode === "processed" ? <MeasureOverlay plan={shown} detail={v?.detail} measure={measure} k={k} /> : null}</PlanDetail> : null}
            {ed.layer(k, { placed: placed || following })}
            {!ed.drawing && (outline.supports?.length || ghost) ? <PlanSupports points={(outline.supports ?? []).map((q) => ({ at: Dy(q) }))} outline={outline.points.map(Dy)} k={k} selected={selSup} ghost={ghost ? Dy(ghost) : null}
              onPick={running ? undefined : (i, e) => { if (e.button !== 0) return; e.stopPropagation(); ed.select(null); setSelSup(i); setSupMenu(null); supDrag.current = { i, moved: false }; }} /> : null}
          </>;
        }}
      </ZoomCanvas>
      <div data-ui><OutlineTools editor={ed} shapes={shapesIn(lang)} note={hasDesigns ? t.shapesNoteClears : t.shapesNote}
        tools={running ? [] : [{ id: "supports", label: t.supportsTool(outline.supports?.length ?? 0), icon: "support", pressed: placing,
          title: t.supportsTitle, onClick: () => { setPlacing(!placing); setSupMenu(null); ed.select(null); } },
          { id: "suggest", label: t.suggest, title: t.suggestTitle,
            onClick: () => { setSupports(suggestSupports(latest.current)); setSelSup(null); setSupMenu(null); } }]}
        hint={placing ? t.placingHint : undefined} /></div>
      <div data-ui className="st-ar-float lg-genat" data-at="top-left"><GenPill g={gen} open={menu?.id ?? null} onOpen={openMenu} running={running} /></div>
      {hasDesigns ? <div data-ui className="st-ar-float lg-under" data-at="top-left">
        <div className="lg-toprow">
          <div className="st-seg" role="tablist" aria-label={t.version}><button className={mode === "raw" ? "active" : ""} onClick={() => setMode("raw")}>{t.raw}</button><button className={mode === "processed" ? "active" : ""} onClick={() => setMode("processed")}>{t.processed}</button></div>
          {nav && d && !live ? <span className="lg-pick">
            <PlanPager title={`#${d.n} · ${aptType(d.type, lang)} · ${num(p?.area ?? 0)} m²`} index={nav.index} count={nav.count} onPrev={nav.prev} onNext={nav.next} />
            <button type="button" className="lg-pick-x" title={t.showOutlineEsc} aria-label={t.showOutline} onClick={nav.close}>×</button>
          </span> : null}
        </div>
      </div> : null}
      {err || run?.error || running?.error ? <div data-ui className="st-ar-float st-ar-placed lg-toast" data-at="top-right-2" onClick={() => setErr(null)}><span className="lg-err">{t.couldNotRun}</span><b>{err ? serverText(err, de, lang) : runError(running ?? run, de, lang)}</b></div> : null}
      {supMenu && outline.supports?.[supMenu.i] ? <div data-ui><ContextMenu look="list" x={supMenu.x} y={supMenu.y} title={t.supportN(supMenu.i + 1)} sub={t.supportSub}
        entries={[{ id: "remove", label: t.supportDelete, icon: "bin", danger: true }]}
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
    <PlanApartment points={o.points.map(Dy)} type={type} area={numIn(Math.abs(a2 / 2))} k={k} outline={false} />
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
