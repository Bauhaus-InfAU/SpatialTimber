// Level 0: rooms, next to level 0: apartments: one interior, legible at a glance.
// An interior read at a glance ("three weights, one ink"): rooms as flat fills, no wall
// bands; one light ink in three weights: the walls between rooms a hairline at 45 %, unbroken from junction to junction
// (no breaks for doors, open sides left out); the apartment's own walls one closed mitred contour; the facade a heavy
// band on the contour, its ends flush with the contour's outer face. No windows, no doors; the entrance a clay line
// across the wall. Geometry in metres (drawing frame, y down), strokes in screen px through `k` (metres per px).
// Inside <svg class="st-plan">.
import { useMemo } from "react";
import { WALL_M, insetPolygon, kindFromRuns, labelPoint, pointInPolygon, signedArea } from "./planGeom";
import type { Pt, WallKind } from "./planGeom";
import type { PlacedPlan } from "./outline";
import { GRID_M, inkOn, roomGroup, roomLabel } from "./plan";
import { num } from "./lang";

const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Pt, s: number): Pt => [a[0] * s, a[1] * s];
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
const len = (a: Pt) => Math.hypot(a[0], a[1]);
const f = (v: number) => +v.toFixed(4);
const ring = (q: Pt[]) => "M" + q.map((p) => `${f(p[0])} ${f(p[1])}`).join("L") + "Z";
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const EPS = 2e-3;
const same = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) < EPS && Math.abs(a[1] - b[1]) < EPS;

/** The line weights of level 0: rooms in screen px, from the px a grid cell (0.625 m) is drawn at: about 7 px on a card,
 *  25 px on a big canvas. Option B, "Three weights, one ink": between rooms a 1 px hairline at 45 %,
 *  the walls between rooms (`gap`) solid, 2 px (cards, below 12 px a cell) or 3 px; the apartment's own contour dashed,
 *  1 px dash 3 2.5 or 1.5 px dash 6 4 (`outerDash`); the facade 6 or 9 px. Below about 2.7 px a cell (a table row's
 *  38 px lead; the studio, 2026-12-17) the facade steps down with the cell, 2.2 cells wide in half px, never under 3 px,
 *  so the outline does not swamp the plan. */
export function roomsWeights(cellPx: number): { gap: number; outer: number; outerDash: string; facade: number; window: number; entrance: number } {
  const small = cellPx < 12;
  return { gap: small ? 2 : 3, outer: small ? 1 : 1.5, outerDash: small ? "3 2.5" : "6 4", facade: small ? Math.max(3, Math.min(6, Math.round(4.4 * cellPx) / 2)) : 9, window: 0, entrance: Math.max(9, 1.1 * cellPx) };
}

/** A polygon without repeated points and without points in the middle of a straight run, counter-clockwise in a y-down
 *  frame (positive signed area). */
function clean(poly: Pt[]): Pt[] {
  let p = poly.filter((q, i) => !same(q, poly[(i + 1) % poly.length]));
  for (let changed = true; changed && p.length > 3;) {
    changed = false;
    for (let i = 0; i < p.length; i++) {
      const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length], u = sub(b, a), v = sub(c, b);
      if (Math.abs(u[0] * v[1] - u[1] * v[0]) < 1e-6 * (len(u) + len(v) + 1)) { p = p.filter((_, j) => j !== i); changed = true; break; }
    }
  }
  return signedArea(p) < 0 ? p.slice().reverse() : p;
}

/** Segments on one line merged where they touch or overlap; `dir` the line's unit direction. */
type Seg = { a: Pt; b: Pt; cls?: string };
function mergeOnLines(segs: Seg[]): Seg[] {
  const groups = new Map<string, { d: Pt; o: number; iv: [number, number][]; cls?: string }>();
  for (const s of segs) {
    let d = sub(s.b, s.a); const l = len(d); if (l < EPS) continue; d = mul(d, 1 / l);
    if (d[0] < -1e-9 || (Math.abs(d[0]) < 1e-9 && d[1] < 0)) d = mul(d, -1);
    const o = d[0] * s.a[1] - d[1] * s.a[0], key = `${d[0].toFixed(4)},${d[1].toFixed(4)},${o.toFixed(3)},${s.cls ?? ""}`;
    const t0 = dot(s.a, d), t1 = dot(s.b, d);
    const g = groups.get(key) ?? { d, o, iv: [], cls: s.cls }; g.iv.push([Math.min(t0, t1), Math.max(t0, t1)]); groups.set(key, g);
  }
  const out: Seg[] = [];
  for (const g of groups.values()) {
    g.iv.sort((x, y) => x[0] - y[0]);
    const m: [number, number][] = [];
    for (const v of g.iv) { const last = m[m.length - 1]; if (last && v[0] <= last[1] + EPS) last[1] = Math.max(last[1], v[1]); else m.push([v[0], v[1]]); }
    const nrm: Pt = [-g.d[1], g.d[0]], base = mul(nrm, g.o);
    for (const [t0, t1] of m) out.push({ a: add(base, mul(g.d, t0)), b: add(base, mul(g.d, t1)), cls: g.cls });
  }
  return out;
}

/** The parameter interval (along a→b, in metres) where segment c→d lies on the line a→b, or null. */
function overlapOn(a: Pt, b: Pt, c: Pt, d: Pt): [number, number] | null {
  const L = len(sub(b, a)); if (L < EPS) return null;
  const u = mul(sub(b, a), 1 / L), n: Pt = [-u[1], u[0]];
  if (Math.abs(dot(sub(c, a), n)) > EPS || Math.abs(dot(sub(d, a), n)) > EPS) return null;
  const t0 = clamp(Math.min(dot(sub(c, a), u), dot(sub(d, a), u)), 0, L), t1 = clamp(Math.max(dot(sub(c, a), u), dot(sub(d, a), u)), 0, L);
  return t1 - t0 > EPS ? [t0, t1] : null;
}

/** Distance from a point to a polygon's boundary. */
function toBoundary(p: Pt, poly: Pt[]): number {
  let best = Infinity;
  poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length], d = sub(b, a), l2 = dot(d, d) || 1, t = clamp(dot(sub(p, a), d) / l2, 0, 1); best = Math.min(best, len(sub(p, add(a, mul(d, t))))); });
  return best;
}

type Cls = "outer" | "facade";

/** Level 0: rooms. `plan` as for PlanPlaced (rooms, walls by kind, doors: only the entrance is used); `half` is how far
 *  a room face lies inside the walls' centre lines (0 for rooms given as cell unions that touch). Corners within `snap`
 *  metres of the 0.625 m grid are put on it, so the walls between rooms run straight. The outer wall's kind comes from
 *  `outline` and `kinds` (a visitor's outline, on the centre lines), else from `plan.walls`; without either every outer
 *  wall is the plain outer line. `fill` colours a room by id (a measure, rampColour), else its group's colour. `labels`
 *  "auto" shows name and area from 14 px a cell. `at` moves the plan, `yUp` flips an engine's frame first. `windows` and
 *  `doorWidth` are kept for callers and do nothing: level 0 shows no windows and no doors. */
export function PlanRooms({ plan, k, at = [0, 0], yUp = false, half = WALL_M.halfPanel, outline, kinds, fill, labels = "auto", snap = 0.1, score }: { score?: (roomId: string) => string | undefined; plan: PlacedPlan; k: number; at?: Pt; yUp?: boolean; half?: number; outline?: Pt[]; kinds?: WallKind[]; fill?: (roomId: string) => string | undefined; labels?: boolean | "auto"; windows?: boolean; doorWidth?: number; snap?: number }) {
  const cellPx = GRID_M / k, w = roomsWeights(cellPx);
  const g = useMemo(() => {
    const D = (p: Pt): Pt => add(yUp ? [p[0], -p[1]] : [p[0], p[1]], at);
    const faces = plan.rooms.map((r) => r.polygon.map(D));
    const sn = (v: number) => { const q = Math.round(v / GRID_M) * GRID_M; return snap > 0 && Math.abs(q - v) < snap ? q : v; };
    const rooms = faces.map((p) => clean((half > 0 ? insetPolygon(p, -half) : p).map((q) => [sn(q[0]), sn(q[1])] as Pt)));
    // The kind of the outer wall at a point on the centre line, with the contour's outward normal.
    let kindAt: (p: Pt, n: Pt) => WallKind | null | undefined = () => null;
    if (outline?.length && kinds?.length) {
      kindAt = (p) => {
        let best: WallKind | null = null, bd = 0.08;
        outline.forEach((a, i) => { const b = outline[(i + 1) % outline.length], d = sub(b, a), l2 = dot(d, d) || 1, t = clamp(dot(sub(p, a), d) / l2, 0, 1), e = len(sub(p, add(a, mul(d, t)))); if (e < bd) { bd = e; best = kinds[i] ?? "facade"; } });
        return best;
      };
    } else if (plan.walls?.length) { const ko = kindFromRuns(plan.walls.map((r) => ({ ...r, a: D(r.a), b: D(r.b) })), 0, 0.08); kindAt = (p, n) => ko(-1, -1, p, n); }
    // Walls between rooms: the stretches two rooms share, whole, merged along their line; an open side (the two faces
    // touch, no wall between) is left out.
    const gaps: Seg[] = [], covered: [number, number][][][] = rooms.map((p) => p.map(() => []));
    rooms.forEach((P, i) => P.forEach((a, ei) => {
      const b = P[(ei + 1) % P.length];
      rooms.forEach((Q, j) => { if (j === i) return; Q.forEach((c, ej) => {
        const iv = overlapOn(a, b, c, Q[(ej + 1) % Q.length]); if (!iv) return;
        covered[i][ei].push(iv);
        if (j < i) return;
        const u = mul(sub(b, a), 1 / len(sub(b, a))), p0 = add(a, mul(u, iv[0])), p1 = add(a, mul(u, iv[1])), m = mul(add(p0, p1), 0.5);
        const open = half > 0 && toBoundary(m, faces[i]) < half * 0.4 && toBoundary(m, faces[j]) < half * 0.4;
        if (!open) gaps.push({ a: p0, b: p1 });
      }); });
    }));
    // The outline: every stretch of a room edge no other room shares, split where the kind changes, chained into closed
    // contours (all rooms run the same way round, so the outline does too).
    const outer: Seg[] = [];
    rooms.forEach((P, i) => P.forEach((a, ei) => {
      const b = P[(ei + 1) % P.length], L = len(sub(b, a)), u = mul(sub(b, a), 1 / L), n: Pt = [u[1], -u[0]];
      const iv = covered[i][ei].slice().sort((x, y) => x[0] - y[0]), free: [number, number][] = []; let t = 0;
      for (const [s0, s1] of iv) { if (s0 > t + EPS) free.push([t, s0]); t = Math.max(t, s1); }
      if (L > t + EPS) free.push([t, L]);
      for (const [t0, t1] of free) {
        const mid = add(a, mul(u, (t0 + t1) / 2));
        if (rooms.some((Q, j) => j !== i && pointInPolygon(add(mid, mul(n, 0.05)), Q))) continue;
        const cnt = Math.max(1, Math.round((t1 - t0) / 0.05)), h = (t1 - t0) / cnt;
        let cur: Cls | null = null, s = t0;
        for (let q = 0; q <= cnt; q++) {
          const c: Cls | null = q === cnt ? null : (kindAt(add(a, mul(u, t0 + (q + 0.5) * h)), n) === "facade" ? "facade" : "outer");
          if (c !== cur) { if (cur) outer.push({ a: add(a, mul(u, s)), b: add(a, mul(u, t0 + q * h)), cls: cur }); cur = c; s = t0 + q * h; }
        }
      }
    }));
    const loops: Seg[][] = [], pool = outer.slice();
    while (pool.length) {
      const loop = [pool.shift()!];
      for (;;) { const end = loop[loop.length - 1].b, nx = pool.findIndex((s) => same(s.a, end)); if (nx < 0) break; loop.push(pool.splice(nx, 1)[0]); }
      loops.push(loop);
    }
    // The contour: every loop as one closed ring (mitred). The facade: runs of facade segments as polylines, open where
    // the kind changes (their ends are pushed out by half the contour's weight when drawn, so they finish flush).
    const contour = loops.map((loop) => ring(loop.map((x) => x.a))).join("");
    const facade: { pts: Pt[]; closed: boolean }[] = [];
    for (const loop of loops) {
      if (loop.every((x) => x.cls === "facade")) { facade.push({ pts: loop.map((x) => x.a), closed: true }); continue; }
      let start = loop.findIndex((x, i) => x.cls !== loop[(i + loop.length - 1) % loop.length].cls); if (start < 0) start = 0;
      let run: Seg[] = [];
      const flush = () => { if (run.length && run[0].cls === "facade") facade.push({ pts: [run[0].a, ...run.map((x) => x.b)], closed: false }); run = []; };
      for (const x of loop.slice(start).concat(loop.slice(0, start))) { if (run.length && x.cls !== run[0].cls) flush(); run.push(x); }
      flush();
    }
    const gapD = mergeOnLines(gaps).map((s) => `M${f(s.a[0])} ${f(s.a[1])}L${f(s.b[0])} ${f(s.b[1])}`).join("");
    const lab = plan.rooms.map((_r, i) => { const c = labelPoint(faces[i]); const xs = faces[i].map((p) => p[0]), ys = faces[i].map((p) => p[1]); return { c, wM: Math.max(...xs) - Math.min(...xs), hM: Math.max(...ys) - Math.min(...ys) }; });
    // The entrance: the point on the outline nearest the entrance door, with the outline's direction there.
    const ent = (plan.doors ?? []).filter((d) => d.entrance).map((d) => {
      const c = D(d.at); let best = { e: Infinity, p: c, n: [0, 1] as Pt };
      for (const s of outer) { const v = sub(s.b, s.a), l2 = dot(v, v) || 1, t = clamp(dot(sub(c, s.a), v) / l2, 0, 1), p = add(s.a, mul(v, t)), e = len(sub(c, p)); if (e < best.e) { const l = Math.sqrt(l2); best = { e, p, n: [v[1] / l, -v[0] / l] }; } }
      return best;
    });
    return { faces, rooms, gapD, contour, facade, lab, ent };
  }, [plan, at, yUp, half, outline, kinds, snap]);
  const showLabels = labels === true || (labels === "auto" && cellPx >= 14);
  const eh = w.entrance / 2 * k, ew = Math.max(2, 0.12 * cellPx), ext = (w.outer / 2) * k;
  const push = (p: Pt, q: Pt): Pt => { const v = sub(p, q), l = len(v) || 1; return add(p, mul(v, ext / l)); };
  const facadeD = g.facade.map((r) => r.closed ? ring(r.pts) : "M" + [push(r.pts[0], r.pts[1]), ...r.pts.slice(1, -1), push(r.pts[r.pts.length - 1], r.pts[r.pts.length - 2])].map((p) => `${f(p[0])} ${f(p[1])}`).join("L")).join("");
  return (
    <g className="st-rooms0">
      {plan.rooms.map((r, i) => { const fc = fill?.(r.id); return <path key={r.id} className="st-plan-room" data-room={roomGroup(r.type)} d={ring(g.rooms[i])} style={fc ? { fill: fc } : undefined} />; })}
      <path className="st-rooms0-gap" d={g.gapD} strokeWidth={w.gap} />
      <path className="st-rooms0-outer" d={g.contour} strokeWidth={w.outer} strokeDasharray={w.outerDash} />
      <path className="st-rooms0-facade" d={facadeD} strokeWidth={w.facade} />
      {g.ent.map((x, i) => <path key={"e" + i} className="st-rooms0-entrance" d={`M${f(x.p[0] - x.n[0] * eh)} ${f(x.p[1] - x.n[1] * eh)}L${f(x.p[0] + x.n[0] * eh)} ${f(x.p[1] + x.n[1] * eh)}`} strokeWidth={ew} />)}
      {showLabels ? plan.rooms.map((r, i) => {
        const { c, wM, hM } = g.lab[i], fs = 12 * k, fa = 10.5 * k, name = roomLabel(r.name, r.type);
        if (wM < name.length * 0.55 * fs || hM < (score?.(r.id) !== undefined ? 3.8 : 2.6) * fs) return null;
        const fc = fill?.(r.id);
        return (
          <g key={"t" + r.id} className="st-rooms0-label" style={fc ? { fill: inkOn(fc) } : undefined}>
            {(() => {
              const sc = score?.(r.id);
              if (sc === undefined) return <>
                <text x={f(c[0])} y={f(c[1] - (r.area !== undefined ? 0.15 * fs : -0.35 * fs))} fontSize={f(fs)} textAnchor="middle">{name}</text>
                {r.area !== undefined ? <text className="st-rooms0-area" x={f(c[0])} y={f(c[1] + 1.05 * fs)} fontSize={f(fa)} textAnchor="middle">{num(r.area, 1)}</text> : null}
              </>;
              // with a score (archive round 2): the name, the score in a dark chip, the area in m²
              const cw = (sc.length * 0.62 + 0.9) * fa, ch = 1.3 * fa;
              return <>
                <text x={f(c[0])} y={f(c[1] - 0.95 * fs)} fontSize={f(fs)} textAnchor="middle">{name}</text>
                <rect className="st-rooms0-chip" x={f(c[0] - cw / 2)} y={f(c[1] - 0.55 * fs)} width={f(cw)} height={f(ch)} rx={f(0.2 * fa)} />
                <text className="st-rooms0-score" x={f(c[0])} y={f(c[1] - 0.55 * fs + 0.95 * fa)} fontSize={f(fa)} textAnchor="middle">{sc}</text>
                {r.area !== undefined ? <text className="st-rooms0-area" x={f(c[0])} y={f(c[1] + 0.95 * fs + 0.6 * fa)} fontSize={f(fa)} textAnchor="middle">{num(r.area, 1)} m²</text> : null}
              </>;
            })()}
          </g>
        );
      }) : null}
    </g>
  );
}
