// The panels around an interior (lifted from apps/archive/web/src/Explore.tsx and overlays.tsx, design system
// 2026-12-13, for the archive and the layout app): the plan as a tile, a panel head, where the area goes, the
// Performance panel (each measure against every interior of its type; pointing previews it on the plans, a click keeps
// it), the colours of a measure on the plan and what they mean, and what the plan draws for each measure.
import { useId, useMemo } from "react";
import type { ReactNode } from "react";
import { MEASURE_NONE, rampColour, roomGroup, roomLabel, roomName, aptType } from "./plan";
import { getLang, num, pct, say, texts, useLang, useTexts, withGerman } from "./lang";
import type { RoomGroup } from "./plan";
import { PlanPreview } from "./planDraw";
import type { Pt } from "./planGeom";
import { RampLegend } from "./explore";
import { AreaWaffle, PerformanceCard } from "./measures";
import { AccessGraph, MeasureLegend, PlanAccessTree, PlanMeasureLine, PlanMeasurePill, PlanRoomMark, PlanShafts, rampMix } from "./measurePlan";
import type { AccessNode, MeasureMark } from "./measurePlan";
import { flipY } from "./interior";
import type { InteriorMeasures, InteriorPlan, InteriorRow } from "./interior";
import { darkLoops, field, fieldImage } from "./daylightField";
import type { MeasureRange, RangeSeries, RangeSpec } from "./range";
import { inRange } from "./range";

/** The measures of an interior (the archive's plot axes and Performance lines). */
export type InteriorMeasure = "furn" | "eff" | "day" | "win" | "walk" | "kitchen" | "wet" | "shafts";
export type InteriorMeasureDef = {
  id: InteriorMeasure; label: string; better: "high" | "low" | null;
  value: (r: InteriorRow) => string; unit?: (r: InteriorRow) => string; raw: (r: InteriorRow) => number | null;
  /** how well the interior does on its own scale, 0..1, full is as good as it gets (the Performance bar) */
  perf?: (r: InteriorRow) => number | null;
  /** the ramp legend under the plan: its name, the pale end, the clay end */
  legend?: [string, string, string];
  /** the range bar's scale (PerformancePanel with onRange): the raw value's domain and how a value reads */
  domain?: [number, number];
  format?: (v: number) => string;
};

const pc = (v: number) => pct(v);
const n_ = (v: number | null, f: (x: number) => string) => (v === null ? "–" : f(v));
/** Windows per 10 m² at which the Windows bar is full: one window for every 10 m² of floor. */
const WIN_FULL = 1;
/** The Performance panel's lines (the archive, 7e4e23f): every bar shows how well the interior does on its own scale
 *  (`perf`), full is as good as it gets, longer is better on every line; the line under it ranks it in its type. The
 *  open kitchen is a choice, not a performance: on the plot only, not in the panel. */
export const INTERIOR_MEASURES: InteriorMeasureDef[] = [
  { id: "furn", domain: [0, 100], format: (v) => num(v), perf: (r) => (r.furn === null ? null : r.furn / 100), label: "Furniture fits", better: "high", raw: (r) => r.furn, value: (r) => n_(r.furn, (v) => num(v, 1)), legend: ["Furniture score per room", "70", "100"] },
  { id: "eff", domain: [0, 1], format: pc, perf: (r) => r.eff, label: "Efficiency", better: "high", raw: (r) => r.eff, value: (r) => n_(r.eff, pc), unit: () => "rooms, not hall" },
  { id: "day", domain: [0, 1], format: pc, perf: (r) => r.day, label: "Daylight", better: "high", raw: (r) => r.day, value: (r) => n_(r.day, pc), unit: () => "daylit", legend: ["Distance to a window", "0 m", "3.75 m"] },
  { id: "win", domain: [0, 2], format: (v) => num(v, 2), perf: (r) => Math.min(1, r.win / WIN_FULL), label: "Windows", better: "high", raw: (r) => r.win, value: (r) => num(r.win, 2), unit: () => "per 10 m²", legend: ["Windows per room", "0", "3 or more"] },
  { id: "walk", domain: [6, 0], format: (v) => num(v), perf: (r) => (r.walk === null ? null : Math.max(0, 1 - r.walk / 4)), label: "Walk-through rooms", better: "low", raw: (r) => r.walk, value: (r) => n_(r.walk, String), unit: (r) => (r.walk === 1 ? "room" : "rooms") },
  { id: "kitchen", label: "Open kitchen", better: null, raw: () => null, value: (r) => r.kitchen ?? "–" },
  { id: "wet", domain: [0, 1], format: pc, perf: (r) => r.wet, label: "Wet rooms on the facade", better: "high", raw: (r) => r.wet, value: (r) => (r.wet_n ? `${r.wet_fac} of ${r.wet_n}` : "–") },
  { id: "shafts", domain: [6, 0], format: (v) => num(v), perf: (r) => (r.shafts === null ? null : Math.max(0, Math.min(1, (4 - r.shafts) / 3))), label: "Shafts", better: "low", raw: (r) => r.shafts, value: (r) => n_(r.shafts, String), unit: (r) => (r.shafts === 1 ? "shaft" : "shafts") },
];
// their German (glossary): each field below reads German while German is on
{
  const de: Record<string, Partial<InteriorMeasureDef>> = {
    furn: { label: "Möblierbarkeit", legend: ["Möblierbarkeit je Raum", "70", "100"] },
    eff: { label: "Flächeneffizienz", unit: () => "Räume, nicht Flur" },
    day: { label: "Belichtung", unit: () => "belichtet", legend: ["Abstand zum Fenster", "0 m", "3,75 m"] },
    win: { label: "Fenster", unit: () => "je 10 m²", legend: ["Fenster je Raum", "0", "3 oder mehr"] },
    walk: { label: "Durchgangszimmer", unit: () => "Zimmer" },
    kitchen: { label: "Offene Küche", value: (r) => (r.kitchen === "open" ? "offen" : r.kitchen === "separate" ? "eigener Raum" : r.kitchen ?? "–") },
    wet: { label: "Nassräume an der Außenwand", value: (r) => (r.wet_n ? `${r.wet_fac} von ${r.wet_n}` : "–") },
    shafts: { label: "Schächte", unit: (r) => (r.shafts === 1 ? "Schacht" : "Schächte") },
  };
  for (const m of INTERIOR_MEASURES) if (de[m.id]) withGerman(m, de[m.id]);
}

/** How good `v` is among `pool` (0..1): the share of the pool it is better than. */
export function betterShare(pool: number[], v: number | null, better: "high" | "low"): number | null {
  if (v === null || !pool.length) return null;
  const n = pool.filter((x) => (better === "high" ? x < v : x > v)).length;
  return n / pool.length;
}

// ---------------------------------------------------------------- the colours of a measure on the plan
const NO_SCORE = MEASURE_NONE;   // a room the measure says nothing about (plan.ts)
const DAY = new Set(["Living room", "Studio", "Bedroom", "Children"]);

function newMeasureFill(plan: InteriorPlan, m: InteriorMeasure, row: InteriorRow | null | undefined, none: string) {
  const by = new Map(plan.rooms.map((r) => [r.id, r]));
  const OAT = rampColour(0), CLAY = rampColour(0.999), WET = new Set(["Bathroom", "WC", "Kitchen", "Open kitchen"]);
  return (id: string): string | undefined => {
    const r = by.get(id); if (!r) return undefined;
    switch (m) {
      case "eff": return r.type === "Corridor" ? CLAY : OAT;
      case "day": {
        if (!DAY.has(r.type)) return none;
        const dk = row?.dark_rooms?.[id];
        // the lit share, so a tile reads as the large plan's field: dim (oat) to bright (clay) (was the dark share, 2026-12-29)
        return dk === undefined ? none : rampColour(Math.max(0, Math.min(0.99, 1 - dk / Math.max(1, r.area))));
      }
      case "walk": return row?.walk_rooms?.includes(id) ? CLAY : none;
      case "kitchen": return row?.kitchen_rooms?.includes(id) ? (row.kitchen === "open" ? CLAY : OAT) : none;
      case "wet": { const ok = row?.wet_rooms?.[id]; return ok === undefined ? none : ok ? OAT : CLAY; }
      case "shafts": return WET.has(r.type) ? CLAY : none;
      default: return undefined;
    }
  };
}

/** Windows on a plan tile, too small for WindowsUnder's fans (the showreel, 2026-12-29: every tile read as one cream
 *  shape): each room flat in the ramp by its windows per 10 m² of floor, counted over its light space (an open kitchen
 *  with its living room), 0 (dim) to WIN_TILE_FULL and over (bright). */
const WIN_TILE_FULL = 1.2;
function windowsTileFill(plan: InteriorPlan): (id: string) => string | undefined {
  const by = new Map(plan.rooms.map((r) => [r.id, r]));
  return (id) => {
    const r = by.get(id); if (!r) return undefined;
    const space = r.space === undefined ? [r] : plan.rooms.filter((o) => o.space === r.space);
    const n = space.reduce((s, o) => s + o.windows.length, 0), a = space.reduce((s, o) => s + o.area, 0);
    return rampColour(a > 0 ? (n * 10) / a : 0, 0, WIN_TILE_FULL);
  };
}

/** The colour of each room under a measure (the measure ramp); no measure: undefined, the rooms' own colours. With
 *  Windows the large plan gets WINDOWS_GROUND under WindowsUnder's fans, and the function carries `tile`, the fill
 *  PlanTile draws in its place. */
export function measureFill(plan: InteriorPlan, m: InteriorMeasure | null, row?: InteriorRow | null, range?: MeasureRange | null): ((id: string) => string | undefined) | undefined {
  if (!m) return undefined;
  if (m === "win") return Object.assign(() => WINDOWS_GROUND, { tile: windowsTileFill(plan) });
  if (m !== "furn") return newMeasureFill(plan, m, row, NO_SCORE);
  const by = new Map(plan.rooms.map((r) => [r.id, r]));
  return (id) => {
    const r = by.get(id); if (!r) return undefined;
    // with a range (Furniture fits, the one measure scored room by room): a room outside steps back to the neutral
    return r.score === null || !inRange(r.score, range) ? NO_SCORE : rampColour(r.score, 70, 100);
  };
}

/** The legend under the plan for a measure drawn with marks; null for the measures read by the ramp alone. */
export function measureLegend(m: InteriorMeasure | null, around?: { m2: number; share: number } | null) {
  const de = getLang() === "de";
  const L: Partial<Record<InteriorMeasure, [MeasureMark, string][]>> = de ? {
    day: [["ramp", "Licht von den Fenstern: dunkel bis hell"], ["shade", "mehr als 3,75 m vom nächsten sichtbaren Fenster"], ["window", "Fenster"], ["faint", "kein Aufenthaltsraum"]],
    walk: [["route", "der Weg vom Eingang"], ["through", "der Weg durch einen anderen Raum"], ["ring", "der durchquerte Raum"], ["entrance", "Eingang"]],
    shafts: [["shaft", "Schacht"], ["pipe", "Leitung zum Schacht"]],
    wet: [["good", "mit Außenwand"], ["hatch", "ohne Außenwand"]],
    eff: [["route", around ? `Erschließung ${num(around.m2, 1)} m² · ${pct(around.share)} der Fläche` : "die Wege vom Eingang, 0,9 m breit"], ["hatch", "Flur"]],
    kitchen: [["edge", "wo sich die Küche zum Wohnzimmer öffnet"]],
    win: [["ramp", "Licht von jedem Fenster: dunkel 3 m im Raum bis hell am Fenster"], ["window", "Fenster"]],
  } : {
    day: [["ramp", "light from the windows: dim to bright"], ["shade", "more than 3.75 m from a window it sees"], ["window", "window"], ["faint", "not a day room"]],
    walk: [["route", "the way from the entrance"], ["through", "the way through another room"], ["ring", "the room it crosses"], ["entrance", "entrance"]],
    shafts: [["shaft", "shaft"], ["pipe", "drain to its shaft"]],
    wet: [["good", "with an outside wall"], ["hatch", "without one"]],
    eff: [["route", around ? `getting around ${num(around.m2, 1)} m² · ${pct(around.share)} of the floor` : "the ways from the entrance, 0.9 m wide"], ["hatch", "hall"]],
    kitchen: [["edge", "where the kitchen opens to the living room"]],
    win: [["ramp", "light from each window: dim 3 m in to bright at the window"], ["window", "window"]],
  };
  const items = m ? L[m] : undefined;
  return items ? <MeasureLegend items={items.map(([mark, label]) => ({ mark, label }))} /> : null;
}

/** What the colours of the plan mean: the measure's marks or ramp, or, with no measure, the rooms by their colours. */
export function PlanLegend({ plan, measure, detail, highlight, onHighlight }: { plan: InteriorPlan | undefined; measure: InteriorMeasure | null; detail?: InteriorMeasures | null;
  /** the room group pointed at (RoomWaffle, PlanDrawing): the other rooms' marks fade; pointing an entry reports its group */
  highlight?: RoomGroup | null; onHighlight?: (g: RoomGroup | null) => void }) {
  const m = INTERIOR_MEASURES.find((q) => q.id === measure);
  const lang = useLang();
  const marks = measureLegend(measure, measure === "eff" && plan && detail ? gettingAround(plan, detail) : null);
  if (marks) return marks;
  if (m?.legend) return <RampLegend wide label={m.legend[0]} lo={m.legend[1]} hi={m.legend[2]} />;
  if (!plan) return null;
  const seen = new Map<RoomGroup, string>();
  for (const r of plan.rooms) { const g = roomGroup(r.type); if (!seen.has(g)) seen.set(g, lang === "de" ? roomName(r.type, lang) : r.name); }
  return (
    <span className="st-ramp-legend st-ar-roomlegend" onMouseLeave={onHighlight ? () => onHighlight(null) : undefined}
      onMouseOver={onHighlight ? (e) => { const el = (e.target as Element).closest("span[data-group]"); onHighlight((el?.getAttribute("data-group") as RoomGroup | null) ?? null); } : undefined}>
      <b>{say("Rooms", "Räume", lang)}</b>
      {[...seen.entries()].map(([g, name]) => <span key={g} data-group={g}><svg width={10} height={10} aria-hidden="true"><rect className="st-plan-room" data-room={g} data-dim={highlight && highlight !== g ? "" : undefined} width={10} height={10} rx={2} /></svg>{name}</span>)}
    </span>
  );
}

// ---------------------------------------------------------------- what the plan draws for a measure
const G = 0.625;
/** What the plan draws for the measure picked (daylight, the access tree with its routes, shafts and drains, wet rooms
 *  and the hall as room marks, the kitchen's open side), over a PlanDrawing (put it in its children). */
export function MeasureOverlay({ plan, detail, measure, k }: { plan: InteriorPlan; detail: InteriorMeasures | null | undefined; measure: InteriorMeasure | null; k: number }) {
  if (!detail || !measure) return null;
  const room = new Map(plan.rooms.map((r) => [r.id, r]));
  const ring = (id: string) => room.get(id)?.polygon.map(flipY);
  if (measure === "day") {
    // the field itself is DaylightUnder, in PlanDrawing's `under` (under the walls and the furniture)
    return (
      <g pointerEvents="none">
        {/* washed out: a room no daylight space covers (an open kitchen merged into the living room's daylight is a day room) */}
        {plan.rooms.filter((r) => !DAY.has(r.type) && !detail.daylight.some((sp) => sp.cells.some(([x, y]) => inRing([(x + 0.5) * G, (y + 0.5) * G], r.polygon)))).map((r) => <PlanRoomMark key={r.id} points={r.polygon.map(flipY)} look="faint" k={k} />)}
        {detail.daylight.flatMap((d) => d.windows.map((w, i) => <PlanMeasureLine key={d.room + i} points={[flipY(w[0]), flipY(w[1])]} dashed={false} k={k} />))}
      </g>
    );
  }
  if (measure === "win") {
    return <g pointerEvents="none">{plan.rooms.filter((r) => !r.windows.length && !NO_WINDOW_OK.has(r.type)).map((r) => {
      const xs = r.polygon.map((p) => p[0]), ys = r.polygon.map((p) => p[1]);
      const c: Pt = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
      return <PlanMeasurePill key={r.id} at={flipY([c[0], c[1] - 0.55])} text={say("no window", "kein Fenster")} k={k} tone="good" />;
    })}</g>;
  }
  if (measure === "walk") {
    const w = detail.walk, hot = new Set(w.rooms), crossed = new Set(w.rooms.map((c) => w.entered_from[c]));
    return (
      <g pointerEvents="none">
        <PlanAccessTree k={k} entrance={flipY(w.entrance ?? Object.values(w.points)[0])}
          routes={Object.entries(w.routes).map(([ch, pts]) => ({ points: pts.map(flipY), through: hot.has(ch) }))}
          rooms={Object.entries(w.points).map(([ch, p]) => ({ at: flipY(p), crossed: crossed.has(ch) }))} />
      </g>
    );
  }
  if (measure === "shafts" && detail.shafts) {
    const S = detail.shafts;
    const pipes = S.fixtures.filter((f) => f.shaft !== null).map((f) => { const s = S.at[f.shaft!]; return [flipY(f.at), flipY([s[0], f.at[1]] as Pt), flipY(s)]; });
    return <g pointerEvents="none"><PlanShafts k={k} shafts={S.at.map((p) => ({ at: flipY(p) }))} pipes={pipes} /></g>;
  }
  if (measure === "wet") {
    return <g pointerEvents="none">{Object.entries(detail.wet).map(([ch, ok]) => ring(ch) ? <PlanRoomMark key={ch} points={ring(ch)} look={ok ? "good" : "bad"} k={k} /> : null)}</g>;
  }
  if (measure === "kitchen") {
    return <g pointerEvents="none">{detail.kitchens.flatMap((kk, i) => (kk.side ?? []).map((s, j) => <PlanMeasureLine key={`${i}-${j}`} points={[flipY(s[0]), flipY(s[1])]} k={k} />))}</g>;
  }
  return null;
}

function inRing(p: Pt, ring: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** The daylight hatch and its outline: a fixed dark that holds on the ramp's oat end in both themes (the project lead,
 *  2026-12-15: the dim floor draws the eye). */
export const DAY_SHADE = "#2B2925";

/** Daylight under the walls and the furniture (as the studio draws it; the archive, 6ad6d27): per daylight space the
 *  field of rule A from its windows as a smooth image along the ramp, clipped to the rooms the space covers, the floor
 *  past the threshold hatched along its smooth outline. Put it in PlanDrawing's `under` when the measure is daylight. */
export function DaylightUnder({ plan, detail, k }: { plan: InteriorPlan; detail: InteriorMeasures | null | undefined; k: number }) {
  const uid = useId().replace(/:/g, "");
  const spaces = useMemo(() => {
    if (!detail) return [];
    const reach = detail.dark_m;
    return detail.daylight.map((sp) => {
      const f = field(sp);
      const rooms = plan.rooms.filter((r) => sp.cells.some(([x, y]) => inRing([(x + 0.5) * G, (y + 0.5) * G], r.polygon)));
      const loops = darkLoops(f, reach);
      return {
        image: fieldImage(f, reach),
        clip: rooms.map((r) => "M" + r.polygon.map((p) => flipY(p).map((v) => v.toFixed(3)).join(" ")).join("L") + "Z").join(""),
        hatch: loops.map((l) => "M" + l.map((p) => flipY(p).map((v) => v.toFixed(3)).join(" ")).join("L") + "Z").join(""),
      };
    });
  }, [plan, detail]);
  if (!spaces.length) return null;
  const s = 7 * k;
  return (
    <g pointerEvents="none" className="st-ar-daylight">
      <defs>
        <pattern id={uid + "h"} patternUnits="userSpaceOnUse" width={s} height={s} patternTransform="rotate(45)">
          <line x1={0} y1={0} x2={0} y2={s} stroke={DAY_SHADE} strokeWidth={1.8 * k} />
        </pattern>
        {spaces.map((sp, i) => <clipPath key={i} id={uid + "c" + i}><path d={sp.clip} /></clipPath>)}
      </defs>
      {spaces.map((sp, i) => sp.image && sp.clip ? (
        <g key={i} clipPath={`url(#${uid}c${i})`}>
          <image href={sp.image.href} x={sp.image.x} y={sp.image.y} width={sp.image.w} height={sp.image.h} preserveAspectRatio="none" style={{ imageRendering: "auto" }} />
          {sp.hatch ? <path d={sp.hatch} fill={`url(#${uid}h)`} fillRule="evenodd" /> : null}
          {sp.hatch ? <path d={sp.hatch} fill="none" stroke={DAY_SHADE} strokeWidth={1.5 * k} /> : null}
        </g>
      ) : null)}
    </g>
  );
}

/** The width of a way through the home (Efficiency): a person passing furniture. */
export const WAY_M = 0.9;

function segD(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
const aroundCache = new WeakMap<InteriorMeasures, { m2: number; share: number }>();
/** The floor used for getting around: the hall and the ways from the entrance to every room, WAY_M wide, inside the
 *  rooms (sampled every 0.125 m), in m² and as a share of the floor. Cached per `detail`. */
export function gettingAround(plan: InteriorPlan, detail: InteriorMeasures): { m2: number; share: number } {
  const hit = aroundCache.get(detail);
  if (hit) return hit;
  const st = 0.125, ways = Object.values(detail.walk.routes);
  let n = 0, all = 0;
  for (const r of plan.rooms) {
    const xs = r.polygon.map((p) => p[0]), ys = r.polygon.map((p) => p[1]);
    const hall = r.type === "Corridor";
    for (let y = Math.min(...ys) + st / 2; y < Math.max(...ys); y += st)
      for (let x = Math.min(...xs) + st / 2; x < Math.max(...xs); x += st) {
        if (!inRing([x, y], r.polygon)) continue;
        all++;
        if (hall || ways.some((w) => w.some((_, i) => i > 0 && segD([x, y], w[i - 1], w[i]) <= WAY_M / 2))) n++;
      }
  }
  const out = { m2: n * st * st, share: all ? n / all : 0 };
  aroundCache.set(detail, out);
  return out;
}

/** Efficiency on the plan (the archive, 7e4e23f): every way from the entrance to a room as a band WAY_M wide in clay,
 *  clipped to the rooms, its centre dotted; the hall hatched under it. Put it in PlanDrawing's `under` when the
 *  measure is efficiency (under the walls and the furniture). */
export function EfficiencyUnder({ plan, detail, k }: { plan: InteriorPlan; detail: InteriorMeasures | null | undefined; k: number }) {
  const uid = useId().replace(/:/g, "");
  if (!detail) return null;
  const ring = (pts: Pt[]) => "M" + pts.map((p) => flipY(p).map((v) => v.toFixed(3)).join(" ")).join("L") + "Z";
  const line = (pts: Pt[]) => "M" + pts.map((p) => flipY(p).map((v) => v.toFixed(3)).join(" ")).join("L");
  const ways = Object.values(detail.walk.routes).filter((w) => w.length > 1).map(line).join("");
  const s = 6 * k;
  return (
    <g pointerEvents="none" className="st-ar-efficiency">
      <defs>
        <clipPath id={uid + "c"}><path d={plan.rooms.map((r) => ring(r.polygon)).join("")} /></clipPath>
        <pattern id={uid + "h"} patternUnits="userSpaceOnUse" width={s} height={s} patternTransform="rotate(45)">
          <line x1={0} y1={0} x2={0} y2={s} stroke="var(--st-ink-2)" strokeWidth={1.4 * k} />
        </pattern>
      </defs>
      {plan.rooms.filter((r) => r.type === "Corridor").map((r) => <path key={r.id} d={ring(r.polygon)} fill={`url(#${uid}h)`} />)}
      <g clipPath={`url(#${uid}c)`}>
        <path d={ways} fill="none" stroke={rampColour(0.999)} strokeOpacity={0.62} strokeWidth={WAY_M} strokeLinecap="round" strokeLinejoin="round" />
        <path d={ways} fill="none" stroke="var(--st-ink-2)" strokeWidth={1.2 * k} strokeDasharray={`${1 * k} ${4 * k}`} strokeLinecap="round" />
      </g>
    </g>
  );
}

/** How deep a window's fan of light reaches into its room (Windows), metres, and how much it widens per metre on each side. */
const FAN_M = 3, FAN_SPREAD = 0.55;
/** The width a window is drawn at (WINDOW_M: 1.0 m in wet rooms and kitchens, else 1.5 m). */
const winWidth = (type: string) => (["Kitchen", "Open kitchen", "Bathroom", "WC"].includes(type) ? 1.0 : 1.5);
/** Rooms that need no window of their own (no "no window" pill). */
const NO_WINDOW_OK = new Set(["Corridor", "Open kitchen"]);

/** A window at `c` on the outline `ring`: the foot on its nearest side, the side's direction, the normal into the room. */
function windowFrame(c: Pt, ring: Pt[]): { foot: Pt; u: Pt; n: Pt } {
  let best = { d: Infinity, foot: c, u: [1, 0] as Pt };
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    const t = Math.max(0, Math.min(1, ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / (L * L)));
    const foot: Pt = [a[0] + t * dx, a[1] + t * dy], d = Math.hypot(c[0] - foot[0], c[1] - foot[1]);
    if (d < best.d) best = { d, foot, u: [dx / L, dy / L] };
  }
  let n: Pt = [-best.u[1], best.u[0]];
  if (!inRing([best.foot[0] + n[0] * 0.2, best.foot[1] + n[1] * 0.2], ring)) n = [-n[0], -n[1]];
  return { foot: best.foot, u: best.u, n };
}

/** Windows on the plan (the archive, 183e18e, in the measure ramp): each window's light as a soft fan into its room,
 *  clay (bright) at the window to oat (dim) 3 m in, clipped to the rooms of the window's light space (`space`, an open
 *  kitchen with its living room; the room alone without it), over rooms in WINDOWS_GROUND (measureFill does that for win).
 *  Put it in PlanDrawing's `under` when the measure is windows. */
export function WindowsUnder({ plan, k: _k }: { plan: InteriorPlan; k: number }) {
  const uid = useId().replace(/:/g, "");
  const ring = (pts: Pt[]) => "M" + pts.map((p) => flipY(p).map((v) => v.toFixed(3)).join(" ")).join("L") + "Z";
  const spaceOf = (r: InteriorPlan["rooms"][number]) => r.space ?? r.id;
  const clipOf = (r: InteriorPlan["rooms"][number]) => plan.rooms.filter((o) => o === r || (r.space !== undefined && spaceOf(o) === r.space)).map((o) => ring(o.polygon)).join("");
  const fans = plan.rooms.flatMap((r, ri) => r.windows.map((c, wi) => {
    const { foot, u, n } = windowFrame(c, r.polygon), h = winWidth(r.type) / 2, far = h + FAN_SPREAD * FAN_M;
    const q = (s: number, d: number): Pt => [foot[0] + u[0] * s + n[0] * d, foot[1] + u[1] * s + n[1] * d];
    const a = flipY(foot), b = flipY(q(0, FAN_M));
    return { key: `${ri}-${wi}`, clip: clipOf(r), shape: ring([q(-h, -0.05), q(h, -0.05), q(far, FAN_M), q(-far, FAN_M)]), a, b };
  }));
  return (
    <g pointerEvents="none" className="st-ar-windows">
      <defs>
        <filter id={uid + "b"} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation={0.22} /></filter>
        {fans.map((f) => (
          <linearGradient key={f.key} id={uid + "g" + f.key} gradientUnits="userSpaceOnUse" x1={f.a[0]} y1={f.a[1]} x2={f.b[0]} y2={f.b[1]}>
            <stop offset={0} stopColor={rampMix(1)} />
            <stop offset={0.5} stopColor={rampMix(0.55)} />
            <stop offset={1} stopColor={rampMix(0)} />
          </linearGradient>
        ))}
        {fans.map((f) => <clipPath key={f.key} id={uid + "c" + f.key}><path d={f.clip} /></clipPath>)}
      </defs>
      {fans.map((f) => (
        <g key={f.key} clipPath={`url(#${uid}c${f.key})`}>
          <path d={f.shape} fill={`url(#${uid}g${f.key})`} filter={`url(#${uid}b)`} />
        </g>
      ))}
    </g>
  );
}

/** The ground the window fans lie on: every room in the ramp's low (oat, dim) end. */
export const WINDOWS_GROUND = rampMix(0);

const NAME: Record<string, string> = { "Living room": "Living", Children: "Child", "Open kitchen": "Kitchen", Bathroom: "Bath", Corridor: "Hall" };
/** the short names of the access tree in German */
const NAME_DE: Record<string, string> = { "Living room": "Wohnen", Studio: "Wohnen", Bedroom: "Schlafen", Children: "Kind", "Open kitchen": "Küche", Kitchen: "Küche", Bathroom: "Bad", WC: "WC", Corridor: "Flur" };
const ORDER = ["Corridor", "Living room", "Studio", "Open kitchen", "Kitchen", "Bedroom", "Children", "Bathroom", "WC"];

const T = texts({
  notMeasured: ["not measured", "nicht gemessen"],
  better: [(p: string, type: string) => `better than ${p} of ${type}`, (p: string, type: string) => `besser als ${p} der ${/^\d+r$/.test(type) ? aptType(type, "de", true) + "en" : type}`],
  thisDesign: ["this design", "dieser Entwurf"],
  designs: [(type: string) => `${type} designs`, (type: string) => `Entwürfe ${aptType(type, "de")}`],
});

/** The access tree for the walk-through card: the entrance, then each room under the room it is entered from. */
export function InteriorAccessTree({ plan, detail }: { plan: InteriorPlan; detail: InteriorMeasures }) {
  const ef = detail.walk.entered_from, hot = new Set(detail.walk.rooms), crossed = new Set(detail.walk.rooms.map((c) => ef[c]));
  const type = new Map(plan.rooms.map((r) => [r.id, r.type]));
  const de = useLang() === "de";
  const kids = new Map<string, string[]>();
  for (const [c, p] of Object.entries(ef)) kids.set(p, [...(kids.get(p) ?? []), c]);
  const node = (id: string, seen = new Set<string>()): AccessNode => {
    seen.add(id);
    const t = type.get(id) ?? "";
    const ch = (kids.get(id) ?? []).filter((c) => !seen.has(c))
      .sort((a, b) => (ORDER.indexOf(type.get(a) ?? "") - ORDER.indexOf(type.get(b) ?? "")) || a.localeCompare(b));
    return { label: de ? NAME_DE[t] ?? roomName(t, "de") : NAME[t] ?? t, group: roomGroup(t), walk: hot.has(id), crossed: crossed.has(id), children: ch.map((c) => node(c, seen)) };
  };
  const root: AccessNode = { label: de ? "Eingang" : "Entrance", group: "entrance", children: (kids.get("entrance") ?? []).map((c) => node(c)) };
  return <AccessGraph root={root} />;
}

// ---------------------------------------------------------------- panels
/** A panel head: the name in small capitals, a note on the right. */
export function PanelHead({ title, note }: { title: ReactNode; note?: ReactNode }) {
  return <div className="st-ar-head"><span className="st-ar-lbl">{title}</span>{note ? <span className="st-ar-headnote">{note}</span> : null}</div>;
}

/** Where the area goes: one square a m², by room group. */
export function RoomWaffle({ plan, highlight, onHighlight }: { plan: InteriorPlan;
  /** the room group pointed at, and how pointing reports it (share one state with PlanDrawing and PlanLegend) */
  highlight?: RoomGroup | null; onHighlight?: (g: RoomGroup | null) => void }) {
  const lang = useLang();
  const rooms = useMemo(() => {
    const acc = new Map<RoomGroup, { group: RoomGroup; area: number; name: string }>();
    for (const r of plan.rooms) {
      const g = roomGroup(r.type), a = r.area_drawn ?? r.area;
      const cur = acc.get(g); if (cur) cur.area += a; else acc.set(g, { group: g, area: a, name: roomLabel(r.name, r.type) });
    }
    return [...acc.values()];
  }, [plan, lang]);
  return <AreaWaffle rooms={rooms} cols={16} cell={16} fit highlight={highlight} onHighlight={onHighlight} />;
}

/** The measures of one interior against every interior of its type in `rows`. `measure` is the kept one (clicked);
 *  pointing at a card previews its measure through `onPreview`. With `plan` and `detail` the walk-through card opens
 *  its access tree when kept. */
export function PerformancePanel({ row, rows, measure, onMeasure, onPreview, plan, detail, range, onRange, extra, rangeOf }: {
  row: InteriorRow; rows: InteriorRow[]; measure?: InteriorMeasure | null; onMeasure?: (m: InteriorMeasure | null) => void; onPreview?: (m: InteriorMeasure | null) => void;
  plan?: InteriorPlan; detail?: InteriorMeasures | null;
  /** with onRange, the kept measure's card opens into the range bar: its
   *  domain from the measure, the same type's designs as the histogram (plus `extra`, e.g. this session's designs),
   *  the design's own value as the marker. A change of measure clears the range. */
  range?: MeasureRange | null; onRange?: (r: MeasureRange | null) => void; extra?: RangeSeries;
  /** a spec of the app's own per measure (the archive: its plot axis's span and range); wins over range/onRange */
  rangeOf?: (m: InteriorMeasure) => RangeSpec | undefined;
}) {
  const same = rows.filter((r) => r.type === row.type);
  const t = useTexts(T);
  return (
    <div className="st-ar-perf-list" data-pick={onMeasure ? "" : undefined}
      onMouseOver={(e) => { const c = (e.target as HTMLElement).closest("[data-measure]"); const id = c?.getAttribute("data-measure") as InteriorMeasure | null; onPreview?.(id ?? null); }}
      onMouseLeave={() => onPreview?.(null)}>
      {INTERIOR_MEASURES.filter((m) => m.better !== null).map((m) => {
        const on = measure === m.id;
        const pool = same.map(m.raw).filter((x): x is number => x !== null);
        const rank = betterShare(pool, m.raw(row), m.better ?? "high"), s = m.perf?.(row) ?? null;
        const compare = rank === null ? t.notMeasured : t.better(pct(rank), row.type);
        return (
          <div key={m.id} data-measure={m.id} className="st-ar-perf-item">
            <PerformanceCard look="row" label={m.label} value={m.value(row)} unit={m.unit?.(row)} share={s} compare={compare} selected={on}
              bar={rangeOf?.(m.id) || (onRange && m.domain) ? "range" : undefined}
              range={on ? rangeOf?.(m.id) ?? (onRange && m.domain ? { domain: m.domain, ramp: "measure", format: m.format, ticks: [m.domain[0], (m.domain[0] + m.domain[1]) / 2, m.domain[1]].map((v) => ({ v, label: m.format ? m.format(v) : undefined })),
                marker: m.raw(row), markerLabel: t.thisDesign, value: range ?? null, onChange: onRange,
                series: [{ label: t.designs(row.type), values: pool, look: "area" }, ...(extra ? [{ look: "line" as const, ...extra }] : [])] } : undefined) : undefined}
              onClick={onMeasure ? () => { onRange?.(null); onMeasure(on ? null : m.id); } : undefined} />
            {on && m.id === "walk" && plan && detail ? <div className="st-ar-graph"><InteriorAccessTree plan={plan} detail={detail} /></div> : null}
          </div>
        );
      })}
    </div>
  );
}

/** An interior as a tile: the plan, under it what it is (`cap`, or a `tag`) and its `value`. */
export function PlanTile({ plan, size = 92, fill, cap, tag, value, selected, onClick, onHover }: {
  plan: InteriorPlan | undefined; size?: number; fill?: (roomId: string) => string | undefined; cap?: ReactNode; tag?: string; value: string; selected: boolean; onClick: () => void;
  /** pointer or focus on the tile and off it (the studio's options, 2026-12-16: a preview on the canvas) */
  onHover?: (on: boolean) => void;
}) {
  // a measure drawn on the large plan by marks (Windows) carries its own fill for a tile (measureFill's `tile`)
  const tileFill = (fill as { tile?: (roomId: string) => string | undefined } | undefined)?.tile ?? fill;
  return (
    <button type="button" className="st-ar-card" aria-pressed={selected} onClick={onClick}
      onMouseEnter={onHover ? () => onHover(true) : undefined} onMouseLeave={onHover ? () => onHover(false) : undefined}
      onFocus={onHover ? () => onHover(true) : undefined} onBlur={onHover ? () => onHover(false) : undefined}>
      <span className="st-ar-card-plan">{plan ? <PlanPreview look="rooms" plan={plan} yUp size={size} fill={tileFill} /> : null}</span>
      <span className="st-ar-card-cap">{tag ? <span className="st-ar-tag">{tag}</span> : <span>{cap}</span>}<b>{value}</b></span>
    </button>
  );
}
