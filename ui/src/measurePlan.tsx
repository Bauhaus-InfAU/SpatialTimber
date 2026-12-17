// What the plan draws when a performance measure is picked. Overlays in plan metres over level 1, 2 or 3, `k` metres per screen px, so lines
// and labels keep their size on screen; colours only from the measure ramp (oat good, clay poor) and the tokens. The
// app computes the geometry (daylight cells, door tree, shafts and pipes); these draw it in one look.
import type { ReactNode } from "react";
import { MEASURE_RAMP } from "./plan";
import { texts, useTexts } from "./lang";

const T = texts({ aria: ["Access from the entrance, room by room", "Erschließung vom Eingang, Raum für Raum"], walk: ["walk-through", "Durchgangszimmer"], crossed: ["crossed", "durchquert"] });
import type { RoomGroup } from "./plan";
import type { Pt } from "./planGeom";

const f = (v: number) => +v.toFixed(4);
const ringD = (p: Pt[]) => "M" + p.map((q) => `${f(q[0])} ${f(q[1])}`).join("L") + "Z";

/** A smooth path through `pts` (centripetal enough for door to door routes: a Catmull-Rom spline as cubic Béziers, its
 *  bends eased by `ease` 0..1), so a route reads as a walk, not a polyline as people would
 *  move. */
export function smoothPath(pts: Pt[], ease = 0.5): string {
  if (pts.length < 2) return "";
  if (pts.length === 2) return `M${f(pts[0][0])} ${f(pts[0][1])}L${f(pts[1][0])} ${f(pts[1][1])}`;
  const t = ease / 3;
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1: Pt = [p1[0] + (p2[0] - p0[0]) * t, p1[1] + (p2[1] - p0[1]) * t];
    const c2: Pt = [p2[0] - (p3[0] - p1[0]) * t, p2[1] - (p3[1] - p1[1]) * t];
    d += `C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
}

/** The ramp read continuously (0 oat .. 1 clay), for fields such as daylight where ten steps would band. */
export function rampMix(t: number): string {
  const x = Math.max(0, Math.min(1, t)) * (MEASURE_RAMP.length - 1), i = Math.min(MEASURE_RAMP.length - 2, Math.floor(x)), u = x - i;
  const a = MEASURE_RAMP[i], b = MEASURE_RAMP[i + 1];
  const c = [1, 3, 5].map((j) => Math.round(parseInt(a.slice(j, j + 2), 16) * (1 - u) + parseInt(b.slice(j, j + 2), 16) * u));
  return "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
}

/** A short label on the plan, a pill: `tone` "bad" clay ("7.4 m² dark", "no outside wall"), "good" ink ("window"). */
export function PlanMeasurePill({ at, text, k, tone = "bad" }: { at: Pt; text: string; k: number; tone?: "bad" | "good" }) {
  const h = 18 * k, w = (text.length * 6.3 + 18) * k;
  return (
    <g className="st-mpill" data-tone={tone}>
      <rect x={f(at[0] - w / 2)} y={f(at[1] - h / 2)} width={f(w)} height={f(h)} rx={f(h / 2)} />
      <text x={f(at[0])} y={f(at[1])} fontSize={f(11 * k)}>{text}</text>
    </g>
  );
}

/** Daylight as the studio measures it: each cell of a living room, studio, bedroom or child's room shaded by `d`, its
 *  distance to the nearest window it can see, oat at the window to clay at `reach` (3.75 m); beyond, or with no window
 *  in sight (`d` null), hatched in clay: no daylight there. `cells` x, y their corner, `s` their side, in metres.
 *  `dark` puts a pill on each dark patch ("7.4 m² dark"). Draw the rooms left out (kitchen, hall, bath, WC) faint with
 *  PlanRoomMark look="faint". */
export function PlanDaylight({ cells, k, reach = 3.75, dark }: { cells: { x: number; y: number; s: number; d: number | null }[]; k: number; reach?: number; dark?: { at: Pt; area: number }[] }) {
  return (
    <g className="st-daylight">
      {cells.map((c, i) => {
        const lit = c.d !== null && c.d <= reach;
        // a hair of overlap so neighbouring cells meet without seams
        return <rect key={i} x={f(c.x)} y={f(c.y)} width={f(c.s + 0.01)} height={f(c.s + 0.01)} className={lit ? "st-daylight-lit" : "st-daylight-dark"} fill={lit ? rampMix(1 - (c.d as number) / reach) : undefined} />;
      })}
      {dark?.map((p, i) => <PlanMeasurePill key={i} at={p.at} text={`${p.area.toFixed(1).replace(/\.0$/, "")} m² dark`} k={k} />)}
    </g>
  );
}

/** A room lit for a measure: "good" in the ramp's oat (a wet room with a window), "bad" hatched in clay (a wet room with
 *  no outside wall, the hall that Efficiency counts against), "faint" washed out (a room the measure leaves out). An
 *  optional `label` pill at `at` (else the first ring's centre of its box). */
export function PlanRoomMark({ points, rings, look, label, at, k }: { points?: Pt[]; rings?: Pt[][]; look: "good" | "bad" | "faint"; label?: string; at?: Pt; k: number }) {
  const shapes = rings ?? (points ? [points] : []);
  if (!shapes.length) return null;
  const xs = shapes[0].map((p) => p[0]), ys = shapes[0].map((p) => p[1]);
  const c: Pt = at ?? [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  return (
    <g className="st-roommark" data-look={look}>
      <path d={shapes.map(ringD).join("")} fillRule="evenodd" fill={look === "good" ? MEASURE_RAMP[0] : undefined} />
      {label ? <PlanMeasurePill at={c} text={label} k={k} tone={look === "good" ? "good" : "bad"} /> : null}
    </g>
  );
}

/** A line the measure points at, in clay: the side where the kitchen opens onto the living room (dashed), a window run. */
export function PlanMeasureLine({ points, k, dashed = true, label, at }: { points: Pt[]; k: number; dashed?: boolean; label?: string; at?: Pt }) {
  const mid = at ?? points[Math.floor(points.length / 2)];
  return (
    <g className="st-mline" data-dashed={dashed ? "" : undefined}>
      <path d={"M" + points.map((q) => `${f(q[0])} ${f(q[1])}`).join("L")} />
      {label ? <PlanMeasurePill at={mid} text={label} k={k} /> : null}
    </g>
  );
}

/** Walk-through rooms as the access tree (drawn as people would move): from the entrance door by door
 *  into every room, each route a smooth line through its door points to the room's centre. A route `through` another
 *  room is drawn in clay, the room it crosses (`crossed`) gets a clay ring, each room a small node; `tag` puts a pill on
 *  the walk ("through living"). */
export function PlanAccessTree({ entrance, routes, rooms, k, tag }: { entrance: Pt; routes: { points: Pt[]; through?: boolean }[]; rooms: { at: Pt; label?: string; crossed?: boolean }[]; k: number; tag?: { at: Pt; text: string } }) {
  const r = 4 * k, e = 9 * k;
  return (
    <g className="st-access">
      {routes.filter((t) => !t.through).map((t, i) => <path key={"r" + i} className="st-access-route" d={smoothPath(t.points)} />)}
      {routes.filter((t) => t.through).map((t, i) => <path key={"t" + i} className="st-access-route" data-through="" d={smoothPath(t.points)} />)}
      {rooms.map((m, i) => (
        <g key={i}>
          {m.crossed ? <circle className="st-access-ring" cx={f(m.at[0])} cy={f(m.at[1])} r={f(r * 2.1)} /> : null}
          <circle className="st-access-node" data-crossed={m.crossed ? "" : undefined} cx={f(m.at[0])} cy={f(m.at[1])} r={f(r)} />
          {m.label ? <text className="st-access-label" x={f(m.at[0])} y={f(m.at[1] - r * 2.6)} fontSize={f(11 * k)}>{m.label}</text> : null}
        </g>
      ))}
      <rect className="st-access-entrance" x={f(entrance[0] - e / 2)} y={f(entrance[1] - e / 2)} width={f(e)} height={f(e)} rx={f(1.5 * k)} />
      {tag ? <PlanMeasurePill at={tag.at} text={tag.text} k={k} /> : null}
    </g>
  );
}

/** Shafts: the fewest vertical shafts the interior needs on its own, each a square at its wall with its number, and the
 *  drain pipes dashed in clay from every WC, basin, bath and kitchen sink along the walls to its shaft; `fixtures` marks
 *  where each pipe starts when the furniture is not drawn. */
export function PlanShafts({ shafts, pipes, fixtures, k, size = 0.3, look = "ink" }: { shafts: { at: Pt; n?: number }[]; pipes: Pt[][]; fixtures?: Pt[]; k: number; size?: number;
  /** "clay": the shaft and its tag in the highlight clay, for a dark or neutral ground (the studio, 2026-12-16) */
  look?: "ink" | "clay" }) {
  const t = 13 * k;
  return (
    <g className="st-shafts" data-look={look}>
      {pipes.map((p, i) => <path key={i} className="st-shaft-pipe" d={"M" + p.map((q) => `${f(q[0])} ${f(q[1])}`).join("L")} />)}
      {fixtures?.map((p, i) => <circle key={"f" + i} className="st-shaft-fixture" cx={f(p[0])} cy={f(p[1])} r={f(3.5 * k)} />)}
      {shafts.map((s, i) => (
        <g key={i}>
          <rect className="st-shaft" x={f(s.at[0] - size / 2)} y={f(s.at[1] - size / 2)} width={f(size)} height={f(size)} />
          <rect className="st-shaft-tag" x={f(s.at[0] + size / 2)} y={f(s.at[1] - size / 2 - t)} width={f(t)} height={f(t)} rx={f(2 * k)} />
          <text className="st-shaft-n" x={f(s.at[0] + size / 2 + t / 2)} y={f(s.at[1] - size / 2 - t / 2)} fontSize={f(10 * k)}>{s.n ?? i + 1}</text>
        </g>
      ))}
    </g>
  );
}

/** One node of the access graph: a room by its `group` colour, `walk` when reached through another room, `crossed`
 *  when another room is reached through it. */
export type AccessNode = { label: string; group?: RoomGroup | "entrance"; walk?: boolean; crossed?: boolean; children?: AccessNode[] };

/** The access tree as a diagram for the card (walk-through rooms): from the entrance to the hall and on, room by room,
 *  smooth branches with few knocks; a way through another room and the room reached
 *  in clay, marked "walk-through", the room crossed marked "crossed". Sized to its tree. */
export function AccessGraph({ root, col = 88, row = 26 }: { root: AccessNode; col?: number; row?: number }) {
  type L = { n: AccessNode; x: number; y: number; parent?: L };
  const t = useTexts(T);
  const all: L[] = [];
  let leaf = 0;
  const place = (n: AccessNode, depth: number, parent?: L): L => {
    const me: L = { n, x: 14 + depth * col, y: 0, parent };
    all.push(me);
    const kids = (n.children ?? []).map((c) => place(c, depth + 1, me));
    me.y = kids.length ? (kids[0].y + kids[kids.length - 1].y) / 2 : 14 + row * leaf++;
    return me;
  };
  place(root, 0);
  for (const l of all) l.y += 14; // room for a label above the first branch
  const W = Math.max(...all.map((l) => l.x)) + 150, H = 28 + row * Math.max(1, leaf) - row + 18;
  const s = 5;
  const edge = (a: L, b: L) => { const x0 = a.x + s, x1 = b.x - s, m = (x1 - x0) * 0.55; return `M${x0} ${a.y}C${x0 + m} ${a.y} ${x1 - m} ${b.y} ${x1} ${b.y}`; };
  return (
    <svg className="st-agraph" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t.aria}>
      {all.filter((l) => l.parent).map((l, i) => <path key={i} className="st-agraph-edge" data-walk={l.n.walk ? "" : undefined} d={edge(l.parent as L, l)} />)}
      {all.map((l, i) => (
        <g key={i}>
          <rect className="st-agraph-node" data-group={l.n.group ?? "other"} data-walk={l.n.walk ? "" : undefined} x={l.x - s} y={l.y - s} width={2 * s} height={2 * s} rx={2} />
          {/* a room with rooms behind it is named above its node, so the branches stay clear; a last room beside it */}
          <text className="st-agraph-label" data-walk={l.n.walk ? "" : undefined} x={l.n.children?.length ? l.x : l.x + 10} y={l.n.children?.length ? l.y - 12 : l.y} textAnchor={l.n.children?.length ? "middle" : "start"} dominantBaseline="central">
            {l.n.label}{l.n.walk ? <tspan className="st-agraph-note" data-walk="" dx={5}>{t.walk}</tspan> : l.n.crossed ? <tspan className="st-agraph-note" dx={5}>{t.crossed}</tspan> : null}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** The legend under a plan with a measure drawn: each mark the overlay uses, named. */
export type MeasureMark = "ramp" | "hatch" | "shade" | "good" | "faint" | "route" | "through" | "ring" | "entrance" | "shaft" | "pipe" | "edge" | "window";
export function MeasureLegend({ items }: { items: { mark: MeasureMark; label: ReactNode }[] }) {
  return <span className="st-kind-legend st-mlegend">{items.map((it, i) => <span key={i}><i data-mark={it.mark} />{it.label}</span>)}</span>;
}

/** The preview mark on a plan (the studio's Variants, 2026-12-16): what a pointed-at option would put there, before
 *  it is applied. A dashed ink frame round `points` (or the outer ring of `rings`), `pad` px clear of it, and a small
 *  tag on its top-left corner ("PREVIEW · R1-3", an interior's name). Coordinates in the plan's own frame (y down, as
 *  drawn); `k` metres per screen px keeps the line and the tag one size at any zoom. Put it over the plan, above the
 *  walls. */
export function PlanPreviewMark({ points, rings, tag, k, pad = 6 }: { points?: Pt[]; rings?: Pt[][]; tag?: string; k: number; pad?: number }) {
  const all = rings ? rings.flat() : points ?? [];
  if (!all.length) return null;
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]), p = pad * k;
  const x0 = Math.min(...xs) - p, y0 = Math.min(...ys) - p, x1 = Math.max(...xs) + p, y1 = Math.max(...ys) + p;
  const fs = 10.5 * k, padX = 7 * k, h = 18 * k, w = tag ? tag.length * fs * 0.76 + 2 * padX : 0;
  return (
    <g className="st-previewmark" pointerEvents="none">
      <rect className="st-previewmark-frame" x={f(x0)} y={f(y0)} width={f(x1 - x0)} height={f(y1 - y0)} rx={f(3 * k)} />
      {tag ? <g transform={`translate(${f(x0)} ${f(y0 - h)})`}>
        <rect className="st-previewmark-tag" width={f(w)} height={f(h)} rx={f(3 * k)} />
        <text className="st-previewmark-text" x={f(padX)} y={f(h / 2)} dominantBaseline="central" fontSize={f(fs)}>{tag}</text>
      </g> : null}
    </g>
  );
}
