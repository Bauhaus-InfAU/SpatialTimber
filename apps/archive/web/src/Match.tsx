// Match an outline: the visitor draws or picks an outline on the canvas, sets each side's kind
// and the stretch where the entrance may be; the archive interiors with the same outline are counted at once and listed
// in the region below; Search has the engine place and judge them on the outline; the chosen one is drawn inside it.
import { useEffect, useMemo, useRef, useState } from "react";
import { ContextMenu, KindLegend, OUTLINE_GRID, OutlineTools, aptType, num, roomName, textsIn, useContextMenu, useLang, useOutlineEditor, useTexts, validOutline, withEntrance } from "@spatialtimber/ui";
import type { EditOutline, Lang, MenuEntry, OutlineShape, Pt, ServerText, WallKind } from "@spatialtimber/ui";
import { T, madeNote, stcName, useSay, useServerTexts } from "./texts";
import { api, asServerText } from "./api";
import type { AptType, Found, Furniture, LocalEdit, OutlineInfo, OutlineReq, Plan, Row, SearchView, StretchItem } from "./api";
import { TYPES } from "./api";
import { Performance, PlanLegend, RoomWaffle, Tile, measureFill, perfSummary } from "./Explore";
import type { Measure } from "./Explore";
import type { RoomGroup } from "@spatialtimber/ui";
import { FurnitureLayer, Section, PlanDrawing as PlanDetail, ZoomCanvas, boundsOf, detailLevel, withClearRooms } from "@spatialtimber/ui";

const G = OUTLINE_GRID;
/** Two kinds: outer (the facade, where windows go) and inner (no windows). The search runs with fit
 *  "outline", so the engine's other classes only order the results: an inner side is sent as a party wall, the one
 *  holding the entrance zone as the corridor wall (`engineKinds`). The entrance zone lies only on an inner side. */
const engineKinds = (o: Outline): WallKind[] => o.kinds.map((k, i) => (k === "facade" ? "facade" : o.entrance?.seg === i ? "corridor" : "party"));

/** The outline being matched: the ui outline editor's (corners in metres, y up; one kind per side; the entrance zone). */
export type Outline = EditOutline;
const Dy = (p: Pt): Pt => [p[0], -p[1]];
/** The entrance zone takes the whole side by default (2026-12-13): the engine finds a door in it for far more designs
 *  than in 2.5 m (7 of 7 against 3 of 7 on the rectangle); the visitor narrows it by its ends. */
const ENTRANCE: { length: number } = { length: Infinity };

/** An outline from an archive interior's plan: its corners from the outline key, split where the wall kind changes,
 *  each side's kind and the entrance stretch from the plan's runs. */
export function outlineOfPlan(key: string, plan: Plan): Outline {
  const corners: Pt[] = key.split(";").map((s) => s.split(",").map(Number) as Pt);
  const kindAt = (p: Pt): WallKind => {
    for (const w of plan.walls) {
      const minx = Math.min(w.a[0], w.b[0]) - 1e-6, maxx = Math.max(w.a[0], w.b[0]) + 1e-6, miny = Math.min(w.a[1], w.b[1]) - 1e-6, maxy = Math.max(w.a[1], w.b[1]) + 1e-6;
      if (p[0] >= minx && p[0] <= maxx && p[1] >= miny && p[1] <= maxy) return (w.kind === "facade" ? "facade" : "party") as WallKind;
    }
    return "party";
  };
  const pts: Pt[] = [], kinds: WallKind[] = [];
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i], b = corners[(i + 1) % corners.length], L = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]), n = Math.round(L / G);
    let cur: WallKind | null = null;
    for (let c = 0; c < n; c++) {
      const t = (c + 0.5) / n, mid: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], k = kindAt(mid);
      if (k !== cur) { pts.push([a[0] + ((b[0] - a[0]) * c) / n, a[1] + ((b[1] - a[1]) * c) / n]); kinds.push(k); cur = k; }
    }
  }
  const o: Outline = { points: pts, kinds, entrance: null };
  const e = plan.entrance_wall[0];
  if (e) {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const onLine = (p: Pt) => Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) < 1e-6 && p[0] >= Math.min(a[0], b[0]) - 1e-6 && p[0] <= Math.max(a[0], b[0]) + 1e-6 && p[1] >= Math.min(a[1], b[1]) - 1e-6 && p[1] <= Math.max(a[1], b[1]) + 1e-6;
      if (onLine(e.a) && onLine(e.b)) {
        const d = (p: Pt) => Math.abs(p[0] - a[0]) + Math.abs(p[1] - a[1]);
        const [t0, t1] = [d(e.a), d(e.b)].sort((x, y) => x - y);
        o.entrance = { seg: i, t0, t1 };
        break;
      }
    }
  }
  return o;
}

const RECT: Outline = { points: [[0, 0], [11.25, 0], [11.25, 7.5], [0, 7.5]], kinds: ["facade", "facade", "party", "party"], entrance: { seg: 2, t0: 0, t1: 11.25 } };

export function useMatch(rows: Row[]) {
  const [o, setRaw] = useState<Outline>(RECT);
  const setO = (x: Outline) => setRaw(withEntrance(x, ENTRANCE));
  const [type, setType] = useState<AptType>("3r");
  // `live` is the archive's answer for the outline as it is now (counts, type); `info` the one the tiles show: taken at
  // the first answer and then only when the visitor presses Search, so the list does not change while they draw
  const [live, setLive] = useState<{ key: string; info: OutlineInfo } | null>(null);
  const [shown, setShown] = useState<{ key: string; info: OutlineInfo; at: Pt } | null>(null);
  const info = shown?.info ?? null;
  const [err, setErr] = useState<ServerText | string | null>(null);
  const [job, setJob] = useState<SearchView | null>(null);
  // the interior the visitor picked: it stays while the outline changes, fitted to each new outline (as drawn or
  // stretched by whole bands, POST /api/fit), or kept as it was and marked lost when it cannot be fitted
  const [follow, setFollowRaw] = useState<Follow | null>(null);
  const followRef = useRef<Follow | null>(null);
  const setFollow = (f: Follow | null | ((x: Follow | null) => Follow | null)) => setFollowRaw((x) => { const v = typeof f === "function" ? f(x) : f; followRef.current = v; return v; });
  const chosen: string | null = null;
  const [plans, setPlans] = useState<Record<string, Plan>>({});
  const [fitKey, setFitKey] = useState(0);
  // as in Explore: none at first; the plans show the measure pointed at, else the kept one
  const [pinned, setMeasure] = useState<Measure | null>(null);
  const [preview, setPreview] = useState<Measure | null>(null);
  const [hl, setHl] = useState<RoomGroup | null>(null);   // the room type pointed at in the waffle or the legend
  const measure = preview ?? pinned;
  const [furn, setFurn] = useState<Record<string, Furniture | null>>({});
  const problem = validOutline(o);
  const req: OutlineReq = { points: o.points, kinds: engineKinds(o), entrance: o.entrance, type };
  const reqKey = JSON.stringify(req);
  const sorted = (i: OutlineInfo): OutlineInfo => ({ ...i, items: [...i.items].sort((x, y) => (y.furn ?? -1) - (x.furn ?? -1)) });
  // fit one interior to the outline of `r` (POST /api/fit): its new plan, or kept as it was and marked lost
  const refit = (f0: Follow, r0: OutlineReq, signal?: AbortSignal) =>
    api.fit({ ...r0, drawing: f0.drawing, t: f0.t }, signal).then((r) => { if (r.ok && r.type !== r0.type) setType(r.type); return r; }).then((r) => setFollow((f) => (!f || f.drawing !== r.drawing ? f
      : r.ok ? { ...f, plan: r.plan!, fit: r.fit!, dx: r.dx ?? 0, dy: r.dy ?? 0, t: r.t ?? f.t, local: r.local ?? null, rid: r.rid!, job: r.job!, judged: null, lost: null, at: lowLeft(r0.points) }
      : { ...f, lost: r.reason ? { text: r.reason, code: r.reason_code, params: r.reason_params } : LOST }))).catch(() => undefined);
  // the interior on the canvas while nothing is picked: the first tile (as in chosenOf)
  const shownFirst = (): Follow | null => {
    const at = shown?.at;
    const done = job?.state === "done" ? [...job.results, ...(job.stretched_results ?? [])] : [];
    if (done[0]) { const f = done[0]; return { drawing: f.drawing, type, plan: f.plan, fit: f.fit === "stretched" ? "stretched" : "same", dx: f.dx ?? 0, dy: f.dy ?? 0, t: SYM_T[f.sym] ?? null, local: f.local ?? null, rid: f.id, job: job!.id, judged: f.furn, failed: f.failed, lost: null, at }; }
    const it = info?.items[0], pl = it ? it.placed?.plan ?? plans[it.id] : undefined;
    if (it && pl) return { drawing: it.id, type: it.type, plan: pl, fit: "same", dx: 0, dy: 0, t: null, rid: it.placed?.rid ?? null, job: it.placed ? info?.placed_job ?? null : null, judged: null, lost: null, at };
    const x = info?.stretched_items[0];
    if (x) return { drawing: x.drawing, type: x.type, plan: x.placed.plan, fit: "stretched", dx: x.dx, dy: x.dy, t: x.t ?? null, local: x.local ?? null, rid: x.id, job: info?.placed_job ?? null, judged: null, lost: null, at };
    return null;
  };
  useEffect(() => {
    if (problem) { setLive(null); setErr(problem); return; }
    const ac = new AbortController();
    const t = setTimeout(() => {
      api.outline(req, ac.signal).then((i) => {
        const s = sorted(i);
        setLive({ key: reqKey, info: s }); setErr(null);
        // the first answer fills the tiles; a later one for the same outline too (the stretch index may have loaded since)
        setShown((x) => (!x || x.key === reqKey ? { key: reqKey, info: s, at: lowLeft(req.points) } : x));
      }).catch((e) => { if (!ac.signal.aborted) { setLive(null); setErr(asServerText(e)); } });
      // the interior on the canvas follows the outline: the picked one, else the first tile from now on
      if (shown && shown.key === reqKey && !followRef.current) return;
      const f0 = followRef.current ?? shownFirst();
      if (!f0) return;
      if (!followRef.current) setFollow(f0);
      refit(f0, req, ac.signal);
    }, 150);
    return () => { clearTimeout(t); ac.abort(); };
  }, [reqKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // the type follows the outline (shown as text): when no interior of this type has the outline, the type
  // the archive has most of for it
  const li = live?.info ?? null;
  useEffect(() => {
    const all = (t: AptType) => (li?.by_type[t] ?? 0) + (li?.stretched_by_type?.[t] ?? 0);
    if (!li || all(type) > 0 || (followRef.current && !followRef.current.lost)) return;   // a picked interior that fits keeps its type
    // most first; on a tie (a step or notch only says yes or no for the other types) the type nearest to the chosen one
    const near = (t: AptType) => Math.abs(TYPES.indexOf(t) - TYPES.indexOf(type));
    const best = (Object.keys(li.by_type) as AptType[]).map((t) => [t, all(t)] as [AptType, number]).sort((a, b) => b[1] - a[1] || near(a[0]) - near(b[0]))[0];
    if (best && best[1] > 0) setType(best[0]);
  }, [li, follow?.lost]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    for (const it of info?.items ?? []) if (!plans[it.id]) api.interior(it.id).then((p) => setPlans((m) => ({ ...m, [it.id]: p }))).catch(() => undefined);
  }, [info]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!job || job.state === "done" || job.state === "failed") return;
    const t = setTimeout(() => api.searchState(job.id).then(setJob).catch((e) => setJob({ ...job, state: "failed", error: String(e.message ?? e) })), 900);
    return () => clearTimeout(t);
  }, [job]);
  // Search: the tiles take the archive's answer for the outline as it is now, then the engine judges each one on it
  const search = () => {
    const k = reqKey, at = lowLeft(req.points);
    if (live?.key === k) setShown({ key: k, info: live.info, at });
    else api.outline(req).then((i) => setShown({ key: k, info: sorted(i), at })).catch((e) => setErr(asServerText(e)));
    setJob(null);
    api.search(req).then(setJob).catch((e) => setErr(asServerText(e)));
  };
  // the tiles were found for an earlier outline: Search updates them
  const stale = !!shown && shown.key !== reqKey;
  const found: Found[] = job?.state === "done" ? job.results : [];
  const foundSt: Found[] = job?.state === "done" ? job.stretched_results ?? [] : [];
  // picking a tile: that interior is followed from now on (its type with it)
  // (a tile found for an earlier outline is placed on that one first, then fitted to this one)
  const pick = (f: Follow) => {
    const nf = { ...f, at: stale ? shown!.at : lowLeft(o.points) };
    setFollow(nf);
    if (f.type !== type) setType(f.type);   // a new type is a new request: the effect above fits it
    else if (stale) refit(nf, req);
  };
  return { o, setO, type, setType, info, live: li, stale, shownAt: shown?.at ?? null, err, job, search, found, foundSt, chosen, follow, pick, plans, fitKey, setFitKey, problem, rows, measure, pinned, setMeasure, setPreview, furn, setFurn, hl, setHl, dirty: o !== RECT || type !== "3r" || job !== null || follow !== null || pinned !== null };
}

/** The picked interior as placed on the current outline (see `useMatch`): `judged` is the furniture score Search gave
 *  it on this outline (null until then), `lost` why it no longer fits (its last plan then stays, greyed). */
export type Follow = { drawing: string; type: AptType; plan: Plan; fit: "same" | "stretched"; dx: number; dy: number; t: number | null; local?: LocalEdit | null; rid: string | null; job: string | null; judged: number | null; failed?: string[]; lost: ServerText | null; at?: Pt };
/** Why a picked interior no longer fits when the server gave no reason (the page's own words). */
const LOST: ServerText = { text: "it cannot be fitted to this outline" };
const lowLeft = (ps: Pt[]): Pt => [Math.min(...ps.map((p) => p[0])), Math.min(...ps.map((p) => p[1]))];
export type MatchState = ReturnType<typeof useMatch>;

/** The chosen result: a judged placement (after Search) or an archive interior placed on the outline at once (its
 *  entrance in the zone; as drawn only when the engine could not place it). */
function chosenOf(m: MatchState, l: Lang): { plan: Plan; row: Row | null; furn: number | null; label: string; how: string; fit: string; rank: number; key: string; load: () => Promise<Furniture>; lost?: ServerText | null } | null {
  const fo = m.follow, t = textsIn(T, l), sc = (v: number) => num(v, 1, l);
  if (fo) {
    const row = m.rows.find((r) => r.id === fo.drawing) ?? null;
    const furn = fo.judged ?? row?.furn ?? null, st = fo.fit === "stretched";
    const list = st ? (m.foundSt.length ? m.foundSt : m.info?.stretched_items ?? []).map((x) => x.drawing) : m.found.length ? m.found.map((x) => x.drawing) : (m.info?.items ?? []).map((x) => x.id);
    return { plan: fo.plan, row, furn, label: furn === null ? "–" : sc(furn), lost: fo.lost,
      how: fo.lost ? t.keptNoFit : st ? (fo.judged !== null ? t.withJudged(fitWords(fo.dx, fo.dy, fo.local, l)) : fitWords(fo.dx, fo.dy, fo.local, l)) : fo.judged !== null ? t.judgedOn : t.placed,
      fit: st ? fitWords(fo.dx, fo.dy, fo.local, l) : t.sameOutline, rank: list.indexOf(fo.drawing) + 1,
      key: fo.job && fo.rid ? `follow:${fo.job}:${fo.rid}` : fo.drawing, load: () => (fo.job && fo.rid ? api.searchFurniture(fo.job, fo.rid) : api.furniture(fo.drawing)) };
  }
  const done = [...m.found, ...m.foundSt];
  const f = done.find((x) => x.id === m.chosen) ?? (m.chosen ? undefined : done[0]);
  if (f) {
    const st = f.fit === "stretched", list = st ? m.foundSt : m.found;
    return { plan: f.plan, row: m.rows.find((r) => r.id === f.drawing) ?? null, furn: f.furn, label: f.furn === null ? t.failsRule : sc(f.furn),
      how: st ? t.withJudged(fitWords(f.dx ?? 0, f.dy ?? 0, f.local, l)) : t.judgedOn, fit: st ? fitWords(f.dx ?? 0, f.dy ?? 0, f.local, l) : t.sameOutline,
      rank: list.indexOf(f) + 1, key: `found:${m.job?.id}:${f.id}`, load: () => api.searchFurniture(m.job!.id, f.id) };
  }
  const sts = m.info?.stretched_items ?? [], s = sts.find((x) => x.id === m.chosen);
  const items = m.info?.items ?? [];
  const sj = m.info?.placed_job;
  const stOf = (x: StretchItem) => {
    const row = m.rows.find((r) => r.id === x.drawing) ?? null;
    return { plan: x.placed.plan, row, furn: x.furn, label: x.furn == null ? "–" : sc(x.furn), how: fitWords(x.dx, x.dy, x.local, l), fit: fitWords(x.dx, x.dy, x.local, l),
      rank: sts.indexOf(x) + 1, key: `placed:${sj}:${x.id}`, load: () => api.searchFurniture(sj!, x.id) };
  };
  if (s && sj) return stOf(s);
  if (!m.chosen && !done.length && !items.length && sts.length && sj) return stOf(sts[0]);
  const id = m.chosen ?? (done.length ? null : items[0]?.id ?? null);
  const it = items.find((x) => x.id === id), job = m.info?.placed_job;
  const p = it?.placed?.plan ?? (id ? m.plans[id] : undefined);
  if (p && id) {
    const row = m.rows.find((r) => r.id === id) ?? null, pl = it?.placed;
    return { plan: p, row, furn: row?.furn ?? null, label: row?.furn == null ? "–" : sc(row.furn), how: pl ? t.placed : t.asDrawn, fit: t.sameOutline, rank: items.findIndex((x) => x.id === id) + 1,
      key: pl && job ? `placed:${job}:${pl.rid}` : id, load: () => (pl && job ? api.searchFurniture(job, pl.rid) : api.furniture(id)) };
  }
  return null;
}

/** A judged result of Search as the interior to follow. */
const SYM_T: Record<string, number> = { id: 0, mx: 1, my: 2, mxy: 3 };
function foundFollow(m: MatchState, f: Found): Follow {
  return { drawing: f.drawing, type: m.type, plan: f.plan, fit: f.fit === "stretched" ? "stretched" : "same", dx: f.dx ?? 0, dy: f.dy ?? 0, t: SYM_T[f.sym] ?? null, local: f.local ?? null,
    rid: f.id, job: m.job?.id ?? null, judged: f.furn, failed: f.failed, lost: null };
}

/** How a stretched interior was fitted, in words: the bands (`stretchWords`) and the one room edited, e.g.
 *  "stretched +0.63 m, living room +4.7 m²". */
export function fitWords(dx: number, dy: number, local: LocalEdit | null | undefined, l: Lang): string {
  const t = textsIn(T, l);
  const bands = Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6 ? t.stretchedBy(stretchWords(dx, dy, l)) : "";
  const edit = local ? t.roomEdit(roomName(local.room, l), editWords(local, l)) : "";
  return [bands, edit].filter(Boolean).join(", ") || t.stretched;
}
/** The area one room gained or lost, e.g. "+4.7 m²". */
const editWords = (local: LocalEdit, l: Lang) => `${local.kind === "add" ? "+" : "−"}${num(local.m2, 1, l)} m²`;
/** The tile's tag for a stretched interior: the area one room gained or lost when one was edited (the room is named
 *  above the plan's breakdown, the tag has no room for it), else the bands to one decimal (ui's tile gives the tag
 *  about 60 px: "−1,25 +1,25" did not fit; the right panel keeps two decimals). */
const stretchTag = (dx: number, dy: number, local: LocalEdit | null | undefined, l: Lang) =>
  local ? editWords(local, l) : stretchWords(dx, dy, l, 1);

/** A stretch in words: the metres added (+) or taken (−) across and along, e.g. "+1.25 m", or "+1.25 −0.63" when both change. */
export function stretchWords(dx: number, dy: number, l: Lang, digits = 2): string {
  const f = (v: number) => `${v > 0 ? "+" : "−"}${num(Math.abs(v), digits, l)}`;
  const parts = [dx, dy].filter((v) => Math.abs(v) > 1e-6).map(f);
  return parts.length === 2 ? parts.join(" ") : parts.length ? `${parts[0]} m` : textsIn(T, l).stretched;
}

const cornersOf = (key: string): Pt[] => key.split(";").map((q) => q.split(",").map(Number) as Pt);

/** The four starting outlines' kinds (their names in the text table). */
export type PresetKind = "rect" | "l" | "step" | "studio";
const PRESET_NAME = { rect: "presetRect", l: "presetL", step: "presetStep", studio: "presetStudio" } as const;
export type Preset = { key: string; plan: Plan; n: number; name: PresetKind; area: number; type: string };

/** The archive's matches as tiles, the same panel as Explore's: before Search the interiors drawn for
 *  exactly this outline and those stretched to fit it by whole bands, each placed on it at once; after Search each one
 *  judged there (the same outline by the engine's search, the stretched by the Furnisher). */
export function MatchLeft({ m }: { m: MatchState }) {
  const items = m.info?.items ?? [];
  const same = m.info?.same_type ?? 0, st = m.info?.stretched ?? null, sts = m.info?.stretched_items ?? [];
  const t = useTexts(T), lang = useLang(), say = useSay(), sc = (v: number) => num(v, 1, lang);
  useServerTexts();   // stc's names of the rules the tiles may name
  const pickedId = chosenOf(m, lang) ? (m.chosen ?? m.found[0]?.id ?? m.foundSt[0]?.id ?? items[0]?.id ?? sts[0]?.id ?? null) : null;
  // the picked interior is marked by its drawing in whichever list it now sits (same outline or stretched)
  const sel = (drawing: string, id: string) => (m.follow ? m.follow.drawing === drawing : pickedId === id);
  return (
    <div className="st-ar-left">
      <div className="st-ar-head"><span className="st-ar-sub"><b className="st-ar-count">{same + (st ?? 0)}</b> {t.listHead(same, st === null ? "–" : String(st))}</span><span className="st-ar-headnote">{t.rankedBy}</span></div>
      <Section fold look="label" title={t.sameTitle} tag={String(m.found.length || same)} summary={String(m.found.length || same)}>
      {m.found.length ? (
        <div className="st-ar-cards">{m.found.map((f) => (
          <Tile key={f.id} plan={f.plan} fill={measureFill(f.plan, m.measure, m.rows.find((r) => r.id === f.drawing))} tag={f.failed.length ? ruleName(f.failed[0], lang) : madeOf(m, f.drawing) ? t.madeTag : t.sameTag} value={f.furn === null ? t.fails : sc(f.furn)} selected={sel(f.drawing, f.id)} onClick={() => m.pick(foundFollow(m, f))} />
        ))}</div>
      ) : items.length ? (
        <div className="st-ar-cards">{items.map((it) => (
          <Tile key={it.id} plan={it.placed?.plan ?? m.plans[it.id]} fill={(it.placed?.plan ?? m.plans[it.id]) ? measureFill((it.placed?.plan ?? m.plans[it.id])!, m.measure, m.rows.find((r) => r.id === it.id)) : undefined} tag={madeOf(m, it.id) ? t.madeTag : t.sameTag} value={it.furn === null ? "–" : sc(it.furn)} selected={sel(it.id, it.id)} onClick={() => { const pl = it.placed?.plan ?? m.plans[it.id]; if (pl) m.pick({ drawing: it.id, type: it.type, plan: pl, fit: "same", dx: 0, dy: 0, t: null, rid: it.placed?.rid ?? null, job: it.placed ? m.info?.placed_job ?? null : null, judged: null, lost: null }); }} />
        ))}</div>
      ) : <p className="st-ar-note">{m.err ? say(m.err) : t.noSame}</p>}
      </Section>
      <Section fold look="label" title={t.stretchedTitle} tag={String(st ?? "–")} summary={String(st ?? "–")}>
      {m.foundSt.length ? (
        <div className="st-ar-cards">{m.foundSt.map((f) => (
          <Tile key={f.id} plan={f.plan} fill={measureFill(f.plan, m.measure, m.rows.find((r) => r.id === f.drawing))} tag={f.failed.length ? ruleName(f.failed[0], lang) : madeOf(m, f.drawing) ? t.madeTag : stretchTag(f.dx ?? 0, f.dy ?? 0, f.local, lang)} value={f.furn === null ? (f.local ? t.fails : "–") : sc(f.furn)} selected={sel(f.drawing, f.id)} onClick={() => m.pick(foundFollow(m, f))} />
        ))}</div>
      ) : sts.length ? (
        <div className="st-ar-cards">{sts.map((x) => (
          <Tile key={x.id} plan={x.placed.plan} fill={measureFill(x.placed.plan, m.measure, m.rows.find((r) => r.id === x.drawing))} tag={madeOf(m, x.drawing) ? t.madeTag : stretchTag(x.dx, x.dy, x.local, lang)} value={x.furn === null ? "–" : sc(x.furn)} selected={sel(x.drawing, x.id)} onClick={() => m.pick({ drawing: x.drawing, type: x.type, plan: x.placed.plan, fit: "stretched", dx: x.dx, dy: x.dy, t: x.t ?? null, local: x.local ?? null, rid: x.id, job: m.info?.placed_job ?? null, judged: null, lost: null })} />
        ))}</div>
      ) : <p className="st-ar-note">{m.info?.stretched_error ? t.noStretching(m.info.stretched_error) : st === null ? t.readingIndex : t.noStretched}</p>}
      {sts.length ? <p className="st-ar-note">{t.stretchNote}{st! > sts.length ? t.bestShown(sts.length, st!) : ""}</p> : null}
      </Section>
      <div className="st-ar-fill" />
      <p className="st-ar-note">{m.stale ? t.staleNote : m.found.length ? t.judgedNote : t.foundNote}</p>
    </div>
  );
}

/** Whether drawing `id` came into the archive from the Design Studio (its row carries `made`). */
function madeOf(m: MatchState, id: string): boolean { return !!m.rows.find((r) => r.id === id)?.made; }

export function MatchRight({ m }: { m: MatchState }) {
  const t = useTexts(T), lang = useLang(), say = useSay();
  const c = chosenOf(m, lang);
  if (!c) return <p className="st-ar-note">{m.err ? say(m.err) : t.noMatch}</p>;
  const row = c.row ? { ...c.row, furn: c.furn } : null;
  return (
    <div className="st-ar-right">
      <div className="st-ar-head"><span className="st-ar-headnote st-ar-headnote--ink">{c.plan.type ? aptType(c.plan.type, lang) : ""} · {num(c.plan.area ?? c.row?.area ?? 0, 0, lang)} m² · {c.how}</span></div>
      {c.row?.made ? <p className="st-ar-note">{madeNote(c.row.made, lang)}</p> : null}
      <Section fold look="label" title={t.areaGoes} note={t.oneSquare} summary={`${num(c.plan.area ?? c.row?.area ?? 0, 0, lang)} m²`}>
        <RoomWaffle key={lang} plan={c.plan} highlight={m.hl} onHighlight={m.setHl} />
      </Section>
      <div className="st-ar-rule" />
      {row ? <Section fold look="label" title={t.performance} note={t.against(m.rows.filter((r) => r.type === row.type).length, aptType(row.type, lang))} summary={perfSummary(m.pinned, row, lang)}><Performance row={row} rows={m.rows} measure={m.pinned} onMeasure={m.setMeasure} onPreview={m.setPreview} /></Section> : null}
      <div className="st-ar-fill" />
      <p className="st-ar-note">{t.rampNote}</p>
    </div>
  );
}

/** The search pill at the top of the canvas: the counts, Search; while the engine runs, its progress. */
function SearchPill({ m }: { m: MatchState }) {
  const j = m.job, n = m.live?.same_type ?? 0, st = m.live?.stretched ?? null;
  const t = useTexts(T), lang = useLang();
  if (j && (j.state === "queued" || j.state === "running")) {
    return <span className="st-ar-search" role="status"><span className="st-ar-search-n">{t.placing(j.designs, num(j.seconds, 0, lang))}</span>
      <span className="st-ar-search-bar"><i style={{ width: `${Math.round((j.progress ?? 0) * 100)}%` }} /></span></span>;
  }
  return (
    <span className="st-ar-search" title={t.pillTitle}>
      <span className="st-ar-search-n">{t.nSame(n)}</span><span className="st-ar-search-sep" /><span className="st-ar-search-n">{t.nStretched(st === null ? "–" : String(st))}</span>
      {j?.state === "failed" ? <span className="st-ar-search-err">{t.stopped(j.error ?? "")}</span> : null}
      <button type="button" className="st-ar-search-go" disabled={!(n || st) || !!m.problem} onClick={m.search}>{j?.state === "failed" ? t.tryAgain : t.search}</button>
    </span>
  );
}

// ---- the canvas: the ui outline editor (useOutlineEditor) and the placed plan ----

export function MatchStage({ m, presets = [] }: { m: MatchState; presets?: Preset[] }) {
  const stage = useRef<HTMLDivElement>(null);
  const ctx = useContextMenu<"canvas">();
  const viewRef = useRef({ s: 50, tx: 0, ty: 0 });
  const kRef = useRef(0.02);
  const o = m.o;
  const t = useTexts(T), lang = useLang();
  // the presets as the editor's shapes: the archive's most frequent outlines, each with its own kinds and entrance
  const shapes: OutlineShape[] = useMemo(() => presets.slice(0, 4).map((p, i) => ({ id: String(i), title: t[PRESET_NAME[p.name]], sub: presetSub(p, lang), outline: outlineOfPlan(p.key, p.plan) })), [presets, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const ed = useOutlineEditor({ value: o, onChange: m.setO, entranceLength: Infinity,
    onDrawn: () => m.setFitKey((f) => f + 1),
    onPlace: (s) => { const p = presets[Number(s.id)]; if (p?.plan.type) m.setType(p.plan.type as AptType); m.setFitKey((f) => f + 1); } });
  const minx = Math.min(...o.points.map((p) => p[0])), miny = Math.min(...o.points.map((p) => p[1]));
  const c = chosenOf(m, lang);
  // the placed plan as in Explore: level 2 or 3 by the zoom, with its furniture, in the Furnisher's clear rooms
  useEffect(() => {
    if (!c || c.key in m.furn) return;
    const key = c.key;
    c.load().then((f) => m.setFurn((x) => ({ ...x, [key]: f }))).catch(() => m.setFurn((x) => ({ ...x, [key]: null })));
  }, [c?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const fu = c ? m.furn[c.key] : null;
  // the plan moves to each new fit (useTween): the picked interior is seen adapting, not replaced
  const at: Pt = (m.follow && m.follow.at) ?? m.shownAt ?? [minx, miny];
  const tw = useTween(c ? { plan: c.plan, ox: at[0], oy: at[1] } : null);
  const moving = !!tw && !!c && tw.plan !== c.plan;
  const shown = useMemo(() => (tw ? withClearRooms(tw.plan, moving ? null : fu) : undefined), [tw, fu, moving, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const lost = c?.lost ?? null;
  const fill = c ? measureFill(c.plan, m.measure, c.row) : undefined;
  const bounds = useMemo(() => boundsOf(o.points.map(Dy)), [m.fitKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const size = () => ({ w: stage.current?.clientWidth ?? 1000, h: stage.current?.clientHeight ?? 800 });

  // the outline's menu (minimal, on the canvas): right-click the canvas
  const xs = o.points.map((p) => p[0]), ys = o.points.map((p) => p[1]);
  const ow = Math.max(...xs) - Math.min(...xs), oh = Math.max(...ys) - Math.min(...ys);
  const own = ed.outlineEntries(shapes);   // presets, "-", Clear it and draw a new one: Look for goes before the last
  const entries: MenuEntry[] = [...own.slice(0, -1), { title: t.lookFor }, { id: "same", label: t.sameN(String(m.live?.same_type ?? 0)), checked: true, disabled: true },
    { id: "stretch", label: t.stretchedN(m.live?.stretched == null ? "–" : String(m.live.stretched)), checked: true, disabled: true }, "-", own[own.length - 1]];
  const placed = !!c && !ed.drawing;

  return (
    <div className="st-ar-stage" ref={stage}
      onDoubleClick={(e) => {   // double-click a side to add a point (snapped to the grid on it), a point to remove it
        if ((e.target as HTMLElement).closest("[data-ui]") || !stage.current) return;
        const r = stage.current.getBoundingClientRect(), v = viewRef.current;
        ed.doubleClick([(e.clientX - r.left - v.tx) / v.s, (e.clientY - r.top - v.ty) / v.s], 1 / v.s);
      }}
      onContextMenu={(e) => { if ((e.target as HTMLElement).closest("[data-ui]") || ed.drawing) { e.preventDefault(); return; } ed.select(null); ctx.openAt(e, "canvas", stage.current); }}>
      <ZoomCanvas zoomAt="bottom-right" legend={placed ? <PlanLegend plan={c!.plan} measure={m.measure} highlight={m.hl} onHighlight={m.setHl} /> : undefined} kinds={<KindLegend kinds={["facade", "party", "entrance"]} labels={{ facade: t.outerWall, party: t.innerWall }} />} level={(_z, s) => (detailLevel(1 / s) === 3 ? t.levelDetail : t.levelFurniture)} bounds={bounds} fitKey={m.fitKey} pad={110} cursor={ed.drawing ? "crosshair" : undefined}
        onBackground={() => ed.select(null)}
        onPointer={(kind, q, e) => ed.pointer(kind, q, kRef.current, e)}
        overlay={(view) => { viewRef.current = view; return <div data-ui>{ed.menu(view, size())}{placed && lost ? <LostNote o={o} view={view} reason={lost} /> : null}</div>; }}>
        {(_v, k) => {
          kRef.current = k;
          return <>
            {placed && shown && tw ? <g transform={`translate(${tw.ox} ${-tw.oy})`} style={lost ? { opacity: 0.3, filter: "grayscale(1)" } : undefined}>
              <PlanDetail plan={shown} k={k} fill={fill} highlight={m.hl} dims={false} score={(id) => { const r = c!.plan.rooms.find((q) => q.id === id); return m.measure === "furn" && r?.score != null ? num(r.score, 0, lang) : undefined; }}>{moving ? null : <FurnitureLayer furniture={fu} look={m.measure ? "analysis" : undefined} />}</PlanDetail>
            </g> : null}
            {ed.layer(k, { placed })}
          </>;
        }}
      </ZoomCanvas>
      <div data-ui><OutlineTools editor={ed} shapes={shapes} note={t.frequent} /></div>
      <div data-ui className="st-ar-float" data-at="top-right"><SearchPill m={m} /></div>
      {placed ? <div data-ui className="st-ar-float st-ar-placed" data-at="top-right-2"><span>{lost ? t.keptFromLast : t.placedOn}</span><b>{c!.rank > 0 ? `#${c!.rank} · ` : ""}{lost ? t.doesNotFit : c!.fit} · <span className="st-ar-mono-v">{c!.label}</span></b></div> : null}
      {ctx.menu ? <div data-ui><ContextMenu look="list" x={ctx.menu.x} y={ctx.menu.y} title={t.yourOutline} facts={[[t.size, `${num(ow, 2, lang)} × ${num(oh, 2, lang)} m`], [t.area, m.live ? `${num(m.live.area, 1, lang)} m²` : "–"], [t.type, aptType(m.type, lang)]]}
        onPick={(id) => { ed.pickOutline(id, shapes); }} onClose={ctx.close} entries={entries} /></div> : null}
    </div>
  );
}

/** The note in the middle of the outline when the picked interior cannot be fitted to it (its last plan greyed under it). */
function LostNote({ o, view, reason }: { o: Outline; view: { s: number; tx: number; ty: number }; reason: ServerText }) {
  const t = useTexts(T), say = useSay(), lang = useLang();
  const why = reason === LOST ? t.lostDefault : say(reason);
  const xs = o.points.map((p) => p[0]), ys = o.points.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return (
    <div className="st-pill" role="status" style={{ left: view.tx + cx * view.s, top: view.ty - cy * view.s, transform: "translate(-50%, -50%)", flexDirection: "column", alignItems: "flex-start", gap: 4, maxWidth: 320, padding: "10px 14px", pointerEvents: "none" }}>
      <b>{t.lostTitle}</b>
      <span lang={lang}>{t.lostText(why.charAt(0).toUpperCase() + why.slice(1))}</span>
    </div>
  );
}

/** A value moved smoothly to each new target (0.45 s, ease in and out): numbers in matching places are blended, anything
 *  whose shape changed (a room more, a window more) takes the new value at once. A new target mid-way starts from where
 *  it is, so dragging the outline stays smooth. */
type Placed = { plan: Plan; ox: number; oy: number };
function useTween(target: Placed | null, ms = 450): Placed | null {
  const [cur, setCur] = useState<Placed | null>(target);
  const ref = useRef<Placed | null>(target);
  useEffect(() => {
    const from = ref.current;
    if (!target || !from || !sameRooms(from.plan, target.plan)) { ref.current = target; setCur(target); return; }
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const u = Math.min(1, (now - t0) / ms), e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
      const v = u >= 1 ? target : (blend(from, target, e) as Placed);
      ref.current = v; setCur(v);
      if (u < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target?.plan, target?.ox, target?.oy]); // eslint-disable-line react-hooks/exhaustive-deps
  return cur;
}
const sameRooms = (a: Plan, b: Plan) => a.rooms.length === b.rooms.length && a.rooms.every((r, i) => r.id === b.rooms[i].id && r.polygon.length === b.rooms[i].polygon.length);
function blend(a: unknown, b: unknown, u: number): unknown {
  if (typeof a === "number" && typeof b === "number") return a + (b - a) * u;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length ? b.map((x, i) => blend(a[i], x, u)) : b;
  if (a && b && typeof a === "object" && typeof b === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(b as Record<string, unknown>)) o[k] = k in (a as object) ? blend((a as Record<string, unknown>)[k], v, u) : v;
    return o;
  }
  return b;
}

const presetSub = (p: Preset, l: Lang) => { const c = cornersOf(p.key), w = Math.max(...c.map((q) => q[0])) - Math.min(...c.map((q) => q[0])), h = Math.max(...c.map((q) => q[1])) - Math.min(...c.map((q) => q[1])); return p.name === "rect" ? `${num(w, 2, l)} × ${num(h, 2, l)}` : p.name === "studio" ? textsIn(T, l).presetStudioSub : `${aptType(p.type, l)} · ${num(Math.round(p.area), 0, l)} m²`; };

/** Public names for the engine's rule ids: the page's own short tags for three, else stc's name of the criterion or
 *  rule (stc.text, through /api/texts), else the id with spaces. */
const RULE_NAME = { "entrance-on-door-wall": "ruleEntrance", "furniture-quality-threshold": "ruleFurniture", "window-habitable": "ruleWindow" } as const;
export function ruleName(id: string, l: Lang) { const k = RULE_NAME[id as keyof typeof RULE_NAME]; return k ? textsIn(T, l)[k] : stcName(id, l) ?? id.replace(/-/g, " "); }
