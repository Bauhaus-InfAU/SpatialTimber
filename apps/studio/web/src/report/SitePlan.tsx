/** @jsxRuntime automatic */
// The site plan 1:500 in one colour: the city round the building from the studio's own map data (report/siteGeo.ts), the
// extension in the fuller tone with its two measures and the distances to its neighbours, house numbers and street
// names where the data has them. Without a city (a building drawn by hand) `OutlinePlan`: the outline with its measures.
import { useId, useMemo } from "react";
import type { CSSProperties } from "react";
import { textsIn } from "@spatialtimber/ui/lang";
import type { Lang } from "@spatialtimber/ui/lang";
import type { XY } from "../design/model";
import { uprightDeg } from "../site/ground";
import type { SiteRef } from "../site/plan";
import { REPORT } from "../texts/report";
import { boxOf, dimChains, edgesOf, marginsOf, scaleFor } from "./dims";
import type { Facts } from "./model";
import { ChainSvg, Length, r3, u } from "./parts";
import { boxOfPolys, boxesMeet, dotsIn, freerSide, houseNumbers, onSite, polysOf, ringOf, sitePlanOf, thinned } from "./siteGeo";
import type { Box4, OutEdge, Poly } from "./siteGeo";
import type { SiteState } from "./useSiteData";
import { faceOf } from "./StoreyPlan";

export const SITE_SCALE = 500;
/** The plan on its sheet, in millimetres, and how far the building stands off its middle (metres, to the right and
 *  down: the left edge is the sheet's text column). */
export const SITE_MM = { w: 302, h: 297 } as const;
const OFF: XY = [8, 2];
/** The caption at the plan's lower right corner, in millimetres: no name is written under it. */
const CAPTION = { w: 138, h: 22 };

const r2 = (v: number) => Math.round(v * 100) / 100;
const d1 = (r: readonly XY[], close = true) => (r.length ? `M${r.map((p) => `${r2(p[0])} ${r2(p[1])}`).join("L")}${close ? "Z" : ""}` : "");
const dOf = (ps: readonly Poly[]) => ps.map((p) => p.map((r) => d1(r)).join("")).join("");

/** The edges of the extension on the site with the direction each looks to. */
export function outEdges(f: Facts, site: Pick<SiteRef, "anchor" | "bearingDeg">): OutEdge[] {
  const at = onSite(site), o = at([0, 0]);
  const dir = (v: XY): XY => { const p = at(v); return [p[0] - o[0], p[1] - o[1]]; };
  const out = { top: dir([0, -1]), bottom: dir([0, 1]), left: dir([-1, 0]), right: dir([1, 0]) };
  return edgesOf(f.outline).map((e) => ({ a: at(e.dir === "h" ? [e.lo, e.line] : [e.line, e.lo]), b: at(e.dir === "h" ? [e.hi, e.line] : [e.line, e.hi]), out: out[e.side], side: e.side }));
}

/** A measure between two points: its line with a tick at each end, its figure above; `off` moves it out of the edge it
 *  measures, with the two lines that lead to it. */
function Measure({ p, q, m, off = [0, 0], own = false, lang }: { p: XY; q: XY; m: number; off?: XY; own?: boolean; lang: Lang }) {
  const n = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
  const vx = (q[0] - p[0]) / n, vy = (q[1] - p[1]) / n;
  const a: XY = [p[0] + off[0], p[1] + off[1]], b: XY = [q[0] + off[0], q[1] + off[1]];
  const ang = uprightDeg((Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI), r = (ang * Math.PI) / 180;
  const lead = off[0] || off[1] ? [p, q].map((z) => `M${r2(z[0] + off[0] * 0.25)} ${r2(z[1] + off[1] * 0.25)}L${r2(z[0] + off[0] * 1.15)} ${r2(z[1] + off[1] * 1.15)}`).join("") : "";
  return (
    <g className={`rp-measure${own ? " own" : ""}`}>
      <path className="line" d={`${lead}M${r2(a[0])} ${r2(a[1])}L${r2(b[0])} ${r2(b[1])}`} />
      <path className="tick" d={[a, b].map((z) => `M${r2(z[0] - (vx + vy) * 0.42)} ${r2(z[1] - (vy - vx) * 0.42)}L${r2(z[0] + (vx + vy) * 0.42)} ${r2(z[1] + (vy - vx) * 0.42)}`).join("")} />
      <Length x={(a[0] + b[0]) / 2 + 0.45 * Math.sin(r)} y={(a[1] + b[1]) / 2 - 0.45 * Math.cos(r)} m={m} size={1.15} turn={ang} lang={lang} />
    </g>
  );
}

const TREE_MIN = 1.3;
export function SitePlan({ facts: f, site, data, lang }: { facts: Facts; site: SiteRef; data: SiteState; lang: Lang }) {
  const id = useId();
  const W = (SITE_MM.w * SITE_SCALE) / 1000, H = (SITE_MM.h * SITE_SCALE) / 1000;
  const geo = useMemo(() => {
    const at = onSite(site);
    const b = f.box!;
    const mid = at([(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]);
    const c: XY = [mid[0] - OFF[0], mid[1] - OFF[1]];
    const view: Box4 = [c[0] - W / 2, c[1] - H / 2, c[0] + W / 2, c[1] + H / 2];
    const outline: Poly[] = f.outline.map((r) => [r.map(at)]);
    const edges = outEdges(f, site);
    const ready = data.state === "ready" ? data : null;
    const g = ready?.ground ?? null;
    const plan = sitePlanOf(ready?.area ?? { buildings: [] }, polysOf(g?.bld), site.buildings, outline, edges, f.top, view);
    const box = (ps: Poly[]) => ps.filter((p) => boxesMeet(boxOfPolys([p]), view));
    // the seams of the new roof run across its length, about 62 cm apart
    const h = b.w >= b.d, n = Math.round((h ? b.w : b.d) / 0.625);
    const seams = Array.from({ length: Math.max(0, n - 1) }, (_, i) => { const v = (h ? b.x0 : b.y0) + ((i + 1) * (h ? b.w : b.d)) / n; return d1((h ? [[v, b.y0], [v, b.y1]] : [[b.x0, v], [b.x1, v]]).map((p) => at(p as XY)), false); }).join("");
    const cores = f.cores.map((k) => d1(k.points.map((p) => at([p.x, p.y])))).join("");
    // the two measures, each on the side with less beside it
    const line = (s: OutEdge["side"]): OutEdge => { const p = { top: [[b.x0, b.y0], [b.x1, b.y0]], bottom: [[b.x0, b.y1], [b.x1, b.y1]], left: [[b.x0, b.y0], [b.x0, b.y1]], right: [[b.x1, b.y0], [b.x1, b.y1]] }[s] as [XY, XY]; const o = at([0, 0]), v = at(({ top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] } as Record<string, XY>)[s]); return { a: at(p[0]), b: at(p[1]), out: [v[0] - o[0], v[1] - o[1]], side: s }; };
    const own = [{ e: freerSide([line("top"), line("bottom")], plan.feet), m: b.w }, { e: freerSide([line("left"), line("right")], plan.feet), m: b.d }];
    return { view, plan, seams, cores, own, g, ready, box };
  }, [f, site, data, W, H]);
  const { view, plan, g, ready } = geo;
  const inView = (p: XY, by: number) => p[0] > view[0] + by && p[0] < view[2] - by && p[1] > view[1] + by && p[1] < view[3] - by;
  const k = SITE_SCALE / 1000;
  const caption: Box4 = [view[2] - CAPTION.w * k, view[3] - CAPTION.h * k, view[2], view[3]];
  const free = (b: Box4, taken: Box4[]) => inView([b[0], b[1]], 1) && inView([b[2], b[3]], 1) && !boxesMeet(b, caption) && !taken.some((t) => boxesMeet(b, t));
  const extBox = boxOf(plan.extension.map((p) => p[0]))!;
  const taken: Box4[] = [[extBox.x0 - 2, extBox.y0 - 2, extBox.x1 + 2, extBox.y1 + 2], ...plan.distances.map((m): Box4 => { const x = (m.from[0] + m.to[0]) / 2, y = (m.from[1] + m.to[1]) / 2; return [x - 1.8, y - 1.2, x + 1.8, y + 1.2]; })];
  const numbers = houseNumbers(ready?.addresses ?? [], new Set(site.buildings)).filter((n) => { const w = n.text.length * 0.36; const b: Box4 = [n.at[0] - w, n.at[1] - 0.8, n.at[0] + w, n.at[1] + 0.8]; if (!free(b, taken)) return false; taken.push(b); return true; });
  const names: { x: number; y: number; turn: number; text: string }[] = [];
  for (const [text, x0, y0, turn] of g?.strN ?? []) {
    const x = x0 / 10, y = y0 / 10, a = (turn * Math.PI) / 180, w = text.length * 0.52;
    const bx = Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)), by = Math.abs(Math.sin(a)) * w + Math.abs(Math.cos(a));
    const b: Box4 = [x - bx, y - by, x + bx, y + by];
    if (!free(b, taken) || names.some((n) => n.text === text && Math.hypot(n.x - x, n.y - y) < 38)) continue;
    taken.push(b);
    names.push({ x, y, turn: uprightDeg(turn), text });
  }
  const trees = (g?.tr ?? []).map(([x, y, w]) => ({ x: x / 10, y: y / 10, r: Math.max(TREE_MIN, (w / 20) * 0.8) })).filter((q) => inView([q.x, q.y], -6));
  const play = geo.box(polysOf(g?.pg));
  const seen = plan.roofs.concat(plan.own).filter((r) => boxesMeet(r.box, view));
  const faces = (tone: string) => seen.map((r) => r.faces.filter((q) => q.tone === tone).map((q) => dOf(q.polys)).join("")).join("");
  return (
    <svg className="rp-site" viewBox={`${r3(view[0])} ${r3(view[1])} ${W} ${H}`} style={{ width: u(SITE_MM.w), height: u(SITE_MM.h) } as CSSProperties} role="img" aria-label={textsIn(REPORT, lang).sitePlanAria(SITE_SCALE)}>
      <defs>
        <clipPath id={`${id}c`}><rect x={view[0]} y={view[1]} width={W} height={H} /></clipPath>
      </defs>
      <g clipPath={`url(#${id}c)`}>
        <path className="walk" d={dOf(geo.box(polysOf(g?.sb_gehweg)))} />
        <path className="park" d={dOf(geo.box(polysOf(g?.sb_parkflaeche)))} />
        <path className="road" d={dOf(geo.box(polysOf(g?.sb_fahrbahn)))} />
        <path className="rails" d={dOf(geo.box(polysOf(g?.sb_gleiskoerper)))} />
        <path className="play" d={dOf(play)} />
        <path className="dot" d={play.flatMap((p) => dotsIn(p)).filter((q) => inView(q, 0)).map((q) => `M${r2(q[0])} ${r2(q[1])}h0`).join("")} />
        <path className="plots" d={(g?.parE ?? []).map(ringOf).filter((r) => boxesMeet(boxOfPolys([[r]]), view)).map((r) => d1(r, false)).join("")} />
        <path className="shade" d={plan.shadows.filter((r) => boxesMeet(boxOfPolys([[r]]), view)).map((r) => d1(r)).join("")} />
        <g className="trees">
          {trees.map((q, i) => <circle key={i} cx={r2(q.x)} cy={r2(q.y)} r={r2(q.r)} />)}
          {trees.map((q, i) => <circle key={`t${i}`} className="trunk" cx={r2(q.x)} cy={r2(q.y)} r={0.16} />)}
        </g>
        <path className="roof flat" d={faces("flat") + plan.flat.map(dOf).join("")} />
        <path className="roof lit" d={faces("lit")} />
        <path className="roof dim" d={faces("dim")} />
        <path className="eaves" d={seen.map((r) => dOf(r.outline)).join("") + plan.flat.map(dOf).join("")} />
        <path className="new" d={dOf(plan.extension)} />
        <clipPath id={`${id}e`}><path d={dOf(plan.extension)} /></clipPath>
        <path className="seams" clipPath={`url(#${id}e)`} d={geo.seams} />
        <path className="core" d={geo.cores} />
        <path className="new-line" d={dOf(plan.extension.map((p) => p.map((r) => thinned(r, 0.001))))} />
        {plan.distances.filter((m) => inView(m.to, 2)).map((m) => <Measure key={m.side} p={m.from} q={m.to} m={m.m} lang={lang} />)}
        {geo.own.map(({ e, m }) => <Measure key={e.side} p={e.a} q={e.b} m={m} off={[e.out[0] * 2.1, e.out[1] * 2.1]} own lang={lang} />)}
        {numbers.map((n) => <text key={`${n.at}`} className="no" x={r2(n.at[0])} y={r2(n.at[1] + 0.4)}>{n.text}</text>)}
        {names.map((n) => <text key={`${n.x}|${n.y}`} className="street" x={r2(n.x)} y={r2(n.y)} transform={`rotate(${r2(n.turn)} ${r2(n.x)} ${r2(n.y)})`}>{n.text}</text>)}
      </g>
    </svg>
  );
}

/** A building without a site: its outline with its measures and its stairs, in the place of the site plan. */
export function outlineScale(f: Facts): number {
  const chains = (k: number) => dimChains(f.outline, null, [], faceOf(f.look), k);
  return scaleFor((s) => { const m = marginsOf(f.outline, chains(s / 100), faceOf(f.look), s / 100); return { w: ((f.box!.w + m.left + m.right) * 1000) / s, h: ((f.box!.d + m.top + m.bottom) * 1000) / s }; }, { w: 250, h: 215 });
}
export function OutlinePlan({ facts: f, scale, lang }: { facts: Facts; scale: number; lang: Lang }) {
  const k = scale / 100, face = faceOf(f.look), b = f.box!;
  const chains = dimChains(f.outline, null, [], face, k);
  const m = marginsOf(f.outline, chains, face, k);
  const w = b.w + m.left + m.right, h = b.d + m.top + m.bottom, mm = 1000 / scale;
  return (
    <svg className="rp-plan rp-outline" viewBox={`${r3(b.x0 - m.left)} ${r3(b.y0 - m.top)} ${r3(w)} ${r3(h)}`} style={{ "--k": k, width: u(w * mm), height: u(h * mm) } as CSSProperties} role="img" aria-label={textsIn(REPORT, lang).outlinePlan(scale)}>
      {f.outline.map((r, i) => <path key={i} className="body" d={d1(r)} />)}
      {f.cores.map((c) => <path key={c.id} className="core" d={d1(c.points.map((p) => [p.x, p.y] as XY))} />)}
      {chains.map((c, i) => <ChainSvg key={i} c={c} k={k} lang={lang} />)}
    </svg>
  );
}
