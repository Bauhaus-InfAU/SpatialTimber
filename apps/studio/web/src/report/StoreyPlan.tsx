/** @jsxRuntime automatic */
// One storey as the report draws it: the walls as built in two tones (carrying and light, where the structure of this
// design is known), the windows cut through their frames, the doors, the stairs, the furniture in a fine grey, the
// rooms' names, the apartments' numbers, and the dimension chains on four sides. The geometry is the studio's own
// (studio/walls.ts, studio/canvasDraw.ts, the Apartment Mix's core plan); the pens are the sheet's (styles/report.css), in millimetres of
// paper at any scale: `k`, the scale over 100, multiplies them.
import { useMemo } from "react";
import type { CSSProperties } from "react";
import { textsIn } from "@spatialtimber/ui/lang";
import type { Lang } from "@spatialtimber/ui/lang";
import { corePlan, polygonArea, toWorld } from "../building/her";
import type { XY } from "../design/model";
import { drawnEntrance, furnitureOf, furniturePaths, planWalls, segsPath } from "../studio/canvasDraw";
import type { DoorMark } from "../studio/canvasDraw";
import { linesPath, loopsPath, rectsPath, solidPath, structureOf, windowParts } from "../studio/walls";
import type { Rect, WallsLook } from "../studio/walls";
import { DESIGNS } from "../texts/designs";
import { REPORT } from "../texts/report";
import { dimChains, marginsOf, scaleFor } from "./dims";
import type { Chain } from "./dims";
import { LINE, placeLabels } from "./labels";
import type { LabelIn, Row } from "./labels";
import type { Facts, ReportInput, Storey } from "./model";
import { ChainSvg, r3, u } from "./parts";

/** From the outline to the facade's outer face. */
export const faceOf = (l: WallsLook): number => l.panel / 2 + l.insulation + l.cladding;

/** The room a storey's drawing has on its sheet, in millimetres. */
export const PLAN_ROOM = { w: 384, h: 167 } as const;
const chainsAt = (f: Facts, s: Storey, k: number): Chain[] => dimChains(f.outline, s.grid, s.windows, faceOf(f.look), k);
/** The scale all storeys of a building are drawn at: the largest at which every one fits its sheet with its chains. */
export function storeyScale(f: Facts): number {
  if (!f.box || !f.storeys.length) return 100;
  return scaleFor((scale) => {
    const k = scale / 100;
    let w = 0, h = 0;
    for (const s of f.storeys) {
      const m = marginsOf(f.outline, chainsAt(f, s, k), faceOf(f.look), k);
      // the building stays in the middle of the sheet: the wider of its two margins counts twice
      w = Math.max(w, f.box!.w + 2 * Math.max(m.left, m.right));
      h = Math.max(h, f.box!.d + m.top + m.bottom);
    }
    return { w: (w * 1000) / scale, h: (h * 1000) / scale };
  }, PLAN_ROOM);
}

const path = (r: readonly XY[]) => `M${r.map((p) => `${r3(p[0])} ${r3(p[1])}`).join("L")}Z`;

/** A door with its leaf and its swing on the wall's face; the entrance with the triangle that points in. */
function Door({ d, k, panel }: { d: DoorMark; k: number; panel: number }) {
  const f: XY = d.face ?? [0, 0];
  const leaf: XY = [d.leaf[0] + f[0], d.leaf[1] + f[1]];
  return (
    <>
      <path className="rp-leaf" d={`M${r3(d.a[0] + f[0])} ${r3(d.a[1] + f[1])}L${r3(leaf[0])} ${r3(leaf[1])}`} />
      <path className="rp-swing" d={`M${r3(leaf[0])} ${r3(leaf[1])}A${r3(d.width)} ${r3(d.width)} 0 0 ${d.sweep} ${r3(d.b[0] + f[0])} ${r3(d.b[1] + f[1])}`} />
      {d.entrance && <><path className="rp-sill" d={`M${r3(d.a[0])} ${r3(d.a[1])}L${r3(d.b[0])} ${r3(d.b[1])}`} /><Entrance a={d.a} b={d.b} inward={d.inward} opensOut={d.toward[0] * d.inward[0] + d.toward[1] * d.inward[1] < 0} k={k} panel={panel} /></>}
    </>
  );
}
/** The entrance's triangle: before the door, on the side its leaf does not swing to, pointing in. */
function Entrance({ a, b, inward: n, opensOut, k, panel }: { a: XY; b: XY; inward: XY; opensOut: boolean; k: number; panel: number }) {
  const w = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t: XY = [(b[0] - a[0]) / w, (b[1] - a[1]) / w];
  const m: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const near = panel / 2 + 0.02 * k, far = near + 0.13 * k, half = 0.075 * k;
  const at = (o: number, s: number): string => `${r3(m[0] + n[0] * o + t[0] * s)} ${r3(m[1] + n[1] * o + t[1] * s)}`;
  const [tip, base] = opensOut ? [far, near] : [-near, -far];
  return <path className="rp-entrance" d={`M${at(tip, 0)}L${at(base, half)}L${at(base, -half)}Z`} />;
}

/** A core's stair and lift as the Apartment Mix's canvas draws them, without the door marks. */
function Stair({ core, contours }: { core: Facts["cores"][number]; contours: Facts["contours"] }) {
  const plan = corePlan(core, contours);
  if (!plan) return null;
  const line = (e: { points: { u: number; v: number }[] }) => e.points.map((p, i) => { const q = toWorld(plan.frame, p.u, p.v); return `${i ? "L" : "M"}${r3(q.x)} ${r3(q.y)}`; }).join("");
  const thin = plan.elements.filter((e) => !/door|walking/.test(e.kind));
  const start = plan.elements.find((e) => e.kind === "walking-start");
  const at = start ? toWorld(plan.frame, start.points[0].u, start.points[0].v) : null;
  return (
    <g className="rp-stair">
      <path d={thin.map(line).join("")} />
      <path className="walk" d={plan.elements.filter((e) => e.kind === "walking-line").map(line).join("")} />
      <path d={plan.elements.filter((e) => e.kind === "walking-arrow").map(line).join("")} />
      {at && <circle cx={r3(at.x)} cy={r3(at.y)} r={0.045} />}
    </g>
  );
}

/** Where a core's words go: in its lobby, else in its middle. */
function coreAt(core: Facts["cores"][number], contours: Facts["contours"]): XY {
  const plan = corePlan(core, contours);
  if (plan) { const q = toWorld(plan.frame, plan.label.u, plan.label.v); return [q.x, q.y]; }
  const n = core.points.length;
  return [core.points.reduce((s, p) => s + p.x, 0) / n, core.points.reduce((s, p) => s + p.y, 0) / n];
}

const NUMBER = 0.27, NAME = 0.205, AREA = 0.19;      // the type sizes in metres at 1:100
/** The widest circle's middle of an outline, near enough: the point of a fine grid farthest from every edge. */
export function middleOf(rings: readonly XY[][]): XY {
  const xs = rings[0].map((p) => p[0]), ys = rings[0].map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let best: XY = [(x0 + x1) / 2, (y0 + y1) / 2], far = -1;
  const step = Math.max(0.2, Math.max(x1 - x0, y1 - y0) / 60);
  for (let x = x0 + step / 2; x < x1; x += step)
    for (let y = y0 + step / 2; y < y1; y += step) {
      let c = false, d = Infinity;
      for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const a = r[i], b = r[j];
        if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
        const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0;
        d = Math.min(d, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy));
      }
      if (c && d > far + 1e-9) { far = d; best = [x, y]; }
    }
  return best;
}

/** The labels of a storey: each room's name and area, the apartment's number with its largest hall (without one, with
 *  its main room), an apartment without an interior its number alone, the cores their words. */
export function labelsOf(f: Facts, s: Storey, scale: number, lang: Lang): LabelIn[] {
  const k = scale * (scale >= 2 ? 0.85 : 1);      // a small scale has small rooms
  const t = textsIn(REPORT, lang), d = textsIn(DESIGNS, lang);
  const out: LabelIn[] = [];
  for (const a of s.apartments) {
    if (!a.plan) { out.push({ key: a.id, at: middleOf(a.rings), rings: a.rings, rows: [{ text: a.id, size: NUMBER * k, kind: "number" }, { text: t.noInterior, size: AREA * k, kind: "area" }] }); continue; }
    const size = (types: string[]) => a.plan!.rooms.filter((r) => types.includes(r.type)).sort((p, q) => q.area_m2 - p.area_m2)[0];
    const first = size(["Corridor", "Hall"]) ?? size(["Studio", "Living room"]) ?? size(a.plan.rooms.map((r) => r.type));      // not-text: room type ids
    // where the number goes when that room has no place for it: the largest rooms, beside their own name
    const spare = (rooms: typeof a.plan.rooms) => [...rooms].sort((p, q) => q.area_m2 - p.area_m2).slice(0, 3).map((q) => ({ at: [q.label[0], q.label[1] - 0.6 * k] as XY, rings: q.rings }));
    for (const r of a.plan.rooms) {
      const rows: Row[] = [{ text: d.roomShort(r.name), size: NAME * k, kind: "name" }, { text: t.m2(r.area_m2, 1), size: AREA * k, kind: "area" }];
      out.push({ key: `${a.id}/${r.key}`, at: [r.label[0], r.label[1]], rings: r.rings, ...(r === first ? { spare: spare(a.plan.rooms.filter((q) => q !== first)) } : {}), rows: r === first ? [{ text: a.id, size: NUMBER * k, kind: "number" }, ...rows] : rows });
    }
  }
  for (const c of f.cores) if (polygonArea(c.points) > 1) out.push({ key: c.id, at: coreAt(c, f.contours), rings: [c.points.map((p) => [p.x, p.y] as XY)], rows: [{ text: t.stairAndLift, size: NAME * k, kind: "name" }], short: [{ text: t.stair, size: NAME * k, kind: "name" }] });
  return out;
}

/** What no name may stand on: the walls, the windows in them, and the facade's layers outside. */
function solidOf(s: Storey, face: number): Rect[] {
  const out: Rect[] = [...(s.shapes?.panels ?? [])];
  for (const o of s.shapes?.openings ?? []) { const lo = o.at - face, hi = o.at + face; out.push(o.ax === "h" ? [o.g0, lo, o.g1, hi] : [lo, o.g0, hi, o.g1]); }
  return out;
}

export function StoreyPlan({ input, facts: f, storey: s, scale, lang }: { input: ReportInput; facts: Facts; storey: Storey; scale: number; lang: Lang }) {
  const k = scale / 100;
  const face = faceOf(f.look);
  const chains = useMemo(() => chainsAt(f, s, k), [f, s, k]);
  const furniture = useMemo(() => { const p = s.apartments.flatMap((a) => (a.plan ? furnitureOf(a.plan) : [])); return { ...furniturePaths(p), boxes: p.map((x) => { const q = x.lines.flatMap((l) => l.points); return [Math.min(...q.map((v) => v[0])), Math.min(...q.map((v) => v[1])), Math.max(...q.map((v) => v[0])), Math.max(...q.map((v) => v[1]))] as const; }).filter((b) => b.every(Number.isFinite)) }; }, [s]);
  const labels = useMemo(() => placeLabels(labelsOf(f, s, k, lang), solidOf(s, face), furniture.boxes, k), [f, s, k, lang, furniture]);
  const m = marginsOf(f.outline, chains, face, k), b = f.box!;
  const x0 = b.x0 - m.left, y0 = b.y0 - m.top, w = b.w + m.left + m.right, h = b.d + m.top + m.bottom;
  const mm = 1000 / scale;
  const sh = s.shapes;
  const st = sh ? structureOf(sh) : null;
  const wins = (sh?.openings ?? []).map((o) => windowParts(o));
  const seg = (q: { a: XY; b: XY }) => `M${r3(q.a[0])} ${r3(q.a[1])}L${r3(q.b[0])} ${r3(q.b[1])}`;
  const two = input.walls === "current";
  return (
    <svg className={`rp-plan${two ? "" : " one-tone"}`} viewBox={`${r3(x0)} ${r3(y0)} ${r3(w)} ${r3(h)}`} role="img" aria-label={textsIn(REPORT, lang).storeyAria(s.floor + 1, scale)}
      style={{ "--k": k, width: u(w * mm), height: u(h * mm) } as CSSProperties} data-scale={scale}>
      {!sh && f.outline.map((r, i) => <path key={i} className="rp-cut" d={path(r)} />)}
      {!sh && s.apartments.map((a) => <path key={a.id} className="rp-thin" d={a.rings.map(path).join("")} />)}
      {f.cores.map((c) => <Stair key={c.id} core={c} contours={f.contours} />)}
      {furniture.closed && <path className="rp-furn" d={furniture.closed} />}
      {furniture.open && <path className="rp-furn-line" d={furniture.open} />}
      {s.apartments.map((a) => { const o = a.plan ? planWalls(a.plan).open : []; return o.length ? <path key={a.id} className="rp-open" d={segsPath(o)} /> : null; })}
      {sh && st && (
        <>
          <path className="rp-ins" d={loopsPath(st.insLoops)} />
          <path className="rp-clad" d={loopsPath(st.cladLoops)} />
          <path className="rp-light" d={rectsPath(sh.light)} />
          <path className="rp-clt" d={loopsPath(sh.faces)} />
          <path className="rp-gap" d={wins.map((p) => path(p.paper)).join("")} />
          <path className="rp-cut" d={solidPath(sh)} />
          <path className="rp-win-seen" d={wins.flatMap((p) => p.seen.map(seg)).join("")} />
          <path className="rp-win" d={wins.flatMap((p) => p.frames.map(path)).join("") + wins.map((p) => seg(p.glass)).join("")} />
          <path className="rp-rail" d={rectsPath(sh.railBands) + linesPath(sh.rails)} />
        </>
      )}
      {s.apartments.map((a, i) => {
        const e = s.input.units[i]?.entrance;
        if (a.plan) return (s.doors[a.id] ?? []).map((d, j) => <Door key={`${a.id}-${j}`} d={d} k={k} panel={f.look.panel} />);
        const raw = s.input.units[i];
        if (!e || !raw) return null;
        const at = drawnEntrance({ a: { x: e.a[0], y: e.a[1] }, b: { x: e.b[0], y: e.b[1] }, inward: { x: 0, y: 0 } }, input.doors);
        return <Entrance key={a.id} a={[at.a.x, at.a.y]} b={[at.b.x, at.b.y]} inward={inwardOf(e.a, e.b, a.rings)} opensOut={false} k={k} panel={f.look.panel} />;
      })}
      {chains.map((c, i) => <ChainSvg key={i} c={c} k={k} lang={lang} />)}
      {labels.map((l) => {
        let y = -l.h / 2;
        return (
          <g key={l.key} transform={`translate(${r3(l.x)} ${r3(l.y)})${l.turn ? " rotate(-90)" : ""}`}>
            {l.rows.map((r, i) => { const at = y + r.size * 0.98; y += r.size * LINE; return <text key={i} className={`rp-${r.kind}`} y={r3(at)} fontSize={r3(r.size)} strokeWidth={r3(r.size * 0.36)}>{r.text}</text>; })}
          </g>
        );
      })}
    </svg>
  );
}

/** The side of an entrance its apartment lies on. */
function inwardOf(a: XY, b: XY, rings: readonly XY[][]): XY {
  const w = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n: XY = [-(b[1] - a[1]) / w, (b[0] - a[0]) / w];
  const p: XY = [(a[0] + b[0]) / 2 + n[0] * 0.3, (a[1] + b[1]) / 2 + n[1] * 0.3];
  let c = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > p[1] !== r[j][1] > p[1] && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c ? n : [-n[0], -n[1]];
}
