/** @jsxRuntime automatic */
// Daylight as a gradient (WINDOWS.md section 5, steps D1 and D2; AP61, AP62; H152, H156, H160; studio/daylight.ts).
// Shown while the Design performance line Daylight (the measure `daylight-depth`, shown as "Daylight" since AP62; it was
// "Dark area") is turned on, the way every overlay line is (ui/usePerfOverlay.ts: its row expanded in the panel, or its
// eye pinned), for the apartments that line covers (its scope: the panel's selection, a floor or the building; until the
// panel has said one, the canvas's selection, else the building: perfOverlay `scopeFor`), every room of each; selecting a
// room or an apartment alone shows nothing (AP62). It is the line's one view: the measure's dark cells are not drawn over
// it (ui/PerfLayer.tsx), the line's number keeps today's rule (`qual`, AP61 open point 6). At the rooms' and the
// furniture level the gradient replaces the room colour: the field of each daylight space as a small image the browser
// smooths, clipped to its rooms, along the shared good-to-bad gradient of every measure (IN99: bright the good end, dim
// the bad end); in a habitable room or separate kitchen (an open kitchen
// zone counted with the room it opens onto) the floor past the threshold (`daylight.depth_m`, 3.75 m) hatched as the
// analyses hatch (dark grey, --st-ink-2, 7 px at 45 degrees, AP46) along the smooth threshold line; a hall, a bathroom or a WC
// lit by its own facade or in the dim end, never hatched; the furniture, walls, doors and labels over it as over the room
// colour. Nothing at the outline level or in any measure. The legend is one line above the frame's. The plan editor shows
// the same in the apartment it edits while the line covers it (ui/editor/EditorLayer.tsx hands `DaylightRooms` to its
// PlanBody, `useDaylightCovers`).
// With windows (D2, AP61, AP65; H156, H163; studio/daylight.ts `apartmentLight`), per wall: a room's wall with a window
// The architect placed (the live ones of ui/WindowsLayer.tsx, a window being dragged at its live place) lets light in only
// through its windows, a wall without one counts as fully glazed; a room with a window takes method C through both, a
// room without keeps rule A from its facade (the line's number). The legend says "with your windows" while any room
// shown has one, and always "walls without a placed window count as fully glazed"; each hatched space lit through a
// window says so in its title ("dark 9.0 m² with your windows").
// A layer that lives in Select with no tool, no key and no handlers: render only. It draws into the canvas's plans
// (`rooms`, per apartment over its rooms' colours, under the rest: studio/layers.ts), each space's image and hatch computed
// once per geometry, light and threshold and kept (a few dozen spaces), so panning and zooming only place them again.
// While a change is live (a window being dragged, a space whose geometry or windows changed within the last 0.4 s, or
// more to compute in one render than a frame's budget) a changed space is drawn from the coarser field (every 0.31 m,
// window pieces every 0.156 m: WINDOWS.md 4 "Speed") and the fine one (every 0.156 m, pieces every 0.078 m) follows in
// idle chunks once the change has settled; every other space comes from the cache.
import { useContext, useEffect, useId, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { ringsPath } from "../design/model";
import type { Placed, XY } from "../design/model";
import { inRings } from "../studio/canvasDraw";
import type { DrawnLists } from "../studio/canvasDraw";
import { DAYLIGHT_LINE, apartmentLight, darkArea, darkLoops, daylightField, daylightSpaces, facadeSides, fieldImage, imageBox, legendWords, litKey, loopsPathOf, rampCss } from "../studio/daylight";
import type { DaylightSpace, LitWindow, RampStops } from "../studio/daylight";
import { RAMP_TOKENS } from "../studio/perfBrush";
import type { CanvasLayer, LayerView } from "../studio/layers";
import { scopeFor } from "../studio/perfOverlay";
import { DEFAULT_SETTINGS } from "../studio/settings";
import { litOf } from "../studio/windows";
import type { Win } from "../studio/windows";
import { WallsContext } from "./editor/PlanSvg";
import { overlayLineNow, secondLine, shownLine, usePerfOverlay } from "./usePerfOverlay";
import type { OverlayLine } from "./usePerfOverlay";
import { useWindowsForWalls, windowOpen, windowsNow } from "./WindowsLayer";

/** The hatch of the analyses (AP46; PerfLayer LOOK): 7 px apart at 45 degrees, lines of 1.4 px in the second ink (--st-ink-2). */
export const HATCH = { gap: 7, line: 1.4, ink: "var(--st-ink-2)" } as const;

// ── what is drawn of a space, kept per geometry, light and threshold ──

/** The fine field (every 0.156 m, method C's pieces every 0.078 m) and the live one (every 0.31 m, pieces 0.156 m). */
export type Quality = "fine" | "live";
const FIELD: Record<Quality, { n: number; div: number }> = { fine: { n: 4, div: 8 }, live: { n: 2, div: 4 } };

/** A space as drawn: its image and where it lies, the hatch's path (null: never hatched, or nothing dark), its dark m²,
 *  its light (rule A from the facade, or method C through the windows) and the field's fineness. */
export type DrawnSpace = { image: string; box: { x: number; y: number; w: number; h: number }; hatch: string | null; dark: number; method: "facade" | "sky"; quality: Quality };
// ── the colours: the shared gradient (IN99) ──

/** Steps of grey from pale to dark: the gradient where no stylesheet is there to read (a render without a page). */
export const GREY_STOPS: RampStops = RAMP_TOKENS.map((_, k) => {
  const v = Math.round(236 - (k * 120) / (RAMP_TOKENS.length - 1));
  return [v, v, v] as const;
});
const stopsKey = (stops: RampStops): string => stops.map((c) => c.join(",")).join(";");

/** A CSS colour as RGB (#rgb, #rrggbb, rgb()/rgba()); null when it is none of these. */
export function rgbOf(css: string): [number, number, number] | null {
  const t = css.trim();
  let m = /^#([0-9a-f]{6})$/i.exec(t);
  if (m) return [0, 2, 4].map((k) => parseInt(m![1].slice(k, k + 2), 16)) as [number, number, number];
  m = /^#([0-9a-f]{3})$/i.exec(t);
  if (m) return [0, 1, 2].map((k) => parseInt(m![1][k] + m![1][k], 16)) as [number, number, number];
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(t);
  return m ? [Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3])] : null;
}

/** The shared gradient's steps as the page's theme gives them (perfBrush `RAMP_TOKENS` on :root). */
export function readStops(): RampStops {
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") return GREY_STOPS;
  const cs = getComputedStyle(document.documentElement);
  const out = RAMP_TOKENS.map((v) => rgbOf(cs.getPropertyValue(v)));
  return out.every((c) => c) ? (out as [number, number, number][]) : GREY_STOPS;
}

/** The gradient's steps, read again when the theme changes (studio/theme.ts sets `data-theme` on <html>). */
export function useRampStops(): RampStops {
  const [stops, setStops] = useState<RampStops>(readStops);
  useEffect(() => {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return undefined;
    const el = document.documentElement;
    const o = new MutationObserver(() => setStops(readStops()));
    o.observe(el, { attributes: true, attributeFilter: ["data-theme"] });
    setStops(readStops());
    return () => o.disconnect();
  }, []);
  return stops;
}

const KEEP = 160;
const drawnCache = new Map<string, DrawnSpace>();
const spaceKey = (sp: DaylightSpace, depth: number, lit: readonly LitWindow[] | null, q: Quality, stops: RampStops) =>
  `${q}|${depth}|${stopsKey(stops)}|${sp.part}|${sp.grid.g},${sp.grid.ox},${sp.grid.oy}|${sp.cells.map((c) => c.join(",")).join(" ")}|${sp.windows.map((w) => w.flat().join(",")).join(" ")}|${litKey(lit)}`;

/** The drawing of a space from the cache when computed already (null: not yet). */
export function cachedSpace(sp: DaylightSpace, depth: number, lit: readonly LitWindow[] | null = null, q: Quality = "fine", stops: RampStops = GREY_STOPS): DrawnSpace | null {
  const k = spaceKey(sp, depth, lit, q, stops);
  const hit = drawnCache.get(k);
  if (!hit) return null;
  drawnCache.delete(k);
  drawnCache.set(k, hit);
  return hit;
}

/** The drawing of a space at a threshold, rule A from its own windows or (with `lit`, D2) method C through those, from
 *  the cache (computed once per geometry, light, threshold and fineness). */
export function drawnSpace(sp: DaylightSpace, depth: number, lit: readonly LitWindow[] | null = null, q: Quality = "fine", stops: RampStops = GREY_STOPS): DrawnSpace {
  const hit = cachedSpace(sp, depth, lit, q, stops);
  if (hit) return hit;
  const f = daylightField(sp, { windows: lit }, FIELD[q].n, FIELD[q].div);
  const loops = sp.part === "dark" ? darkLoops(f, depth) : [];
  const out: DrawnSpace = {
    image: fieldImage(f, stops, depth),
    box: imageBox(f),
    hatch: loops.length ? loopsPathOf(loops) : null,
    dark: sp.part === "dark" ? darkArea(f, depth) : 0,
    method: f.method,
    quality: q,
  };
  drawnCache.set(spaceKey(sp, depth, lit, q, stops), out);
  while (drawnCache.size > KEEP) drawnCache.delete(drawnCache.keys().next().value as string);
  return out;
}

// ── live changes: the coarse field now, the fine one when the change has settled ──

/** A render's budget for fine fields, in ms: past it the rest are drawn coarse and refined after. */
export const FINE_BUDGET_MS = 12;
/** A space whose drawing changed this recently (ms) is being changed (a drag): drawn coarse until it settles. */
export const LIVE_MS = 400;
/** The pause after the last change before the fine fields are computed (ms), and the time one idle chunk may take. */
const SETTLE_MS = 150;
const CHUNK_MS = 12;
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

let pass: { open: boolean; spent: number } = { open: false, spent: 0 };
/** The time spent on fields in this render (one task: reset when it ends). */
function passSpent(): number {
  if (!pass.open) {
    pass = { open: true, spent: 0 };
    queueMicrotask(() => {
      pass.open = false;
    });
  }
  return pass.spent;
}
/** Per slot the drawing it showed last and when that last changed. */
const slots = new Map<string, { key: string; at: number }>();
const pending = new Map<string, () => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let refinedN = 0;
const refinedListeners = new Set<() => void>();
const subscribeRefined = (f: () => void) => {
  refinedListeners.add(f);
  return () => {
    refinedListeners.delete(f);
  };
};
const refinedNow = () => refinedN;
function refined(): void {
  refinedN++;
  for (const f of refinedListeners) f();
}

function runFine(): void {
  timer = null;
  if (windowsNow().drag) {
    timer = setTimeout(runFine, SETTLE_MS);
    return;
  }
  const t0 = now();
  for (const [k, job] of pending) {
    pending.delete(k);
    job();
    if (now() - t0 > CHUNK_MS) break;
  }
  refined();
  if (pending.size) timer = setTimeout(runFine, 0);
}

/** Every fine field asked for computed now (the tests, and a render that must be final). */
export function settleDaylight(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  for (const [k, job] of pending) {
    pending.delete(k);
    job();
  }
  refined();
}

/** The fine fields still to compute (the tests). */
export const daylightPending = (): number => pending.size;

/** The drawing of a space in a slot (a plan's instance and room): the fine field when cached; else the fine one at once
 *  unless a change is live (a window being dragged, the slot's drawing changed within LIVE_MS, the render's budget
 *  spent), when the coarse field is drawn now and the fine one asked for once the change has settled. */
export function liveSpace(slot: string, sp: DaylightSpace, depth: number, lit: readonly LitWindow[] | null, stops: RampStops = GREY_STOPS): DrawnSpace {
  const key = spaceKey(sp, depth, lit, "fine", stops);
  const fine = cachedSpace(sp, depth, lit, "fine", stops);
  const t = now();
  const was = slots.get(slot);
  // a change follows another within LIVE_MS: a drag
  const changing = !!was && was.key !== key && t - was.at < LIVE_MS;
  slots.delete(slot);
  slots.set(slot, { key, at: !was || was.key !== key ? t : was.at });
  if (slots.size > 400) slots.delete(slots.keys().next().value as string);
  if (fine) {
    pending.delete(slot);
    return fine;
  }
  if (!changing && !windowsNow().drag && passSpent() < FINE_BUDGET_MS) {
    const out = drawnSpace(sp, depth, lit, "fine", stops);
    pass.spent += now() - t;
    return out;
  }
  passSpent();
  const out = drawnSpace(sp, depth, lit, "live", stops);
  pass.spent += now() - t;
  pending.set(slot, () => void drawnSpace(sp, depth, lit, "fine", stops));
  if (timer) clearTimeout(timer);
  timer = setTimeout(runFine, SETTLE_MS);
  return out;
}

// ── the spaces and their light ──

/** The daylight spaces of a drawing on a floor with this contour (kept per drawing object and contour). */
const spacesCache = new WeakMap<object, Map<string, DaylightSpace[]>>();
export function spacesOn(d: Placed & DrawnLists, contours: readonly XY[][]): DaylightSpace[] {
  const ck = JSON.stringify(contours);
  let m = spacesCache.get(d);
  if (!m) spacesCache.set(d, (m = new Map()));
  let s = m.get(ck);
  if (!s) {
    const rings = contours as XY[][];
    s = daylightSpaces(d, facadeSides(d, (p) => !inRings(p, rings)));
    m.set(ck, s);
  }
  return s;
}

/** The windows of a floor (from 1) as the daylight takes them, in the floor's world metres: the windows of the open
 *  version (ui/WindowsLayer.tsx), the one being dragged at its live place (a new one too), sill and head the settings'
 *  where a window keeps none; none while the windows of another version (`want`, "folder|subdivision") are loaded. The
 *  same list while nothing changes. */
const floorWinsCache = new Map<string, { src: unknown[]; out: LitWindow[] }>();
export function floorWindows(floor: number, defaults: { sill: number; head: number }, want: string | null): LitWindow[] {
  const s = windowsNow();
  const L = s.loaded;
  if (!L || (want !== null && L.key !== want)) return [];
  const d = s.drag;
  const ck = `${floor}|${defaults.sill}|${defaults.head}`;
  const src: unknown[] = [L.windows, d?.kind, d && d.kind !== "place" ? d.win : null, d?.span?.from, d?.span?.to, s.loggias];
  const hit = floorWinsCache.get(ck);
  if (hit && hit.src.every((x, k) => x === src[k])) return hit.out;
  // the windows shown: one on a loggia's wall while its apartment's plan has the loggia (AP67, AP68)
  let wins: Win[] = L.windows.filter((w) => w.floor === floor && windowOpen(w, s.loggias));
  if (d && d.span) {
    const sp = d.span;
    if (d.kind === "place") {
      if (d.floor === floor && sp.to > sp.from) wins = [...wins, { id: "live", floor, side: d.stretch.side, line: d.stretch.line, from: sp.from, to: sp.to, sill_m: null, head_m: null }];
    } else if (d.win.floor === floor) wins = wins.flatMap((w) => (w.id !== d.win.id ? [w] : sp.to > sp.from ? [{ ...w, from: sp.from, to: sp.to }] : []));
  }
  const out = wins.map((w) => litOf(w, defaults));
  floorWinsCache.set(ck, { src, out });
  if (floorWinsCache.size > 16) floorWinsCache.delete(floorWinsCache.keys().next().value as string);
  return out;
}

/** What the layer's render hands the plans drawn in this render (the plan editor's too): each floor's place in the
 *  stack (dy -> floor from 1), the windows' default heights, the version whose windows apply. */
const stack: { floorAt: Map<number, number>; defaults: { sill: number; head: number }; want: string | null } = {
  floorAt: new Map(),
  defaults: { sill: DEFAULT_SETTINGS.windows.sill, head: DEFAULT_SETTINGS.windows.head },
  want: null,
};
const floorOfDy = (dy: number): number | null => {
  for (const [y, f] of stack.floorAt) if (Math.abs(y - dy) < 1e-6) return f;
  return null;
};

/** The light of each space of a drawing (`apartmentLight`: per space null for rule A, else method C's windows), kept
 *  per list of spaces, the floor's windows and the heights of a wall without a window. */
type Light = Map<string, LitWindow[] | null> | null;
const lightCache = new WeakMap<object, { wins: readonly LitWindow[]; sill: number; head: number; sup: readonly XY[] | undefined; out: Light }>();
function lightOf(d: Placed, spaces: readonly DaylightSpace[], wins: readonly LitWindow[], heights: { sill: number; head: number }, supports?: readonly XY[], half?: number): Light {
  const hit = lightCache.get(spaces);
  if (hit && hit.wins === wins && hit.sill === heights.sill && hit.head === heights.head && hit.sup === supports) return hit.out;
  // a support standing in a window is its mullion (R20, H284): no light through its square
  const out = apartmentLight(d, spaces, wins, heights, undefined, supports, half);
  lightCache.set(spaces, { wins, sill: heights.sill, head: heights.head, sup: supports, out });
  return out;
}

// ── the legend: shown while any gradient is drawn ──

/** What the gradients drawn are lit by: the facade only (no room shown has a window), the windows only, or both (rooms
 *  of each kind). */
export type LitBy = "facade" | "windows" | "both";
const live = new Map<string, LitBy>();
const liveListeners = new Set<() => void>();
let liveSnap: LitBy | null = null;
const setLive = (id: string, by: LitBy | null) => {
  if (by) live.set(id, by);
  else live.delete(id);
  const all = new Set(live.values());
  liveSnap = !all.size ? null : all.has("both") || (all.has("facade") && all.has("windows")) ? "both" : all.has("windows") ? "windows" : "facade";
  for (const l of liveListeners) l();
};
const subscribeLive = (f: () => void) => {
  liveListeners.add(f);
  return () => {
    liveListeners.delete(f);
  };
};
const litNow = () => liveSnap;

/** The legend's title: "daylight", or "daylight with your windows" while a room shown has a window (AP65: the rooms
 *  without one are lit as before, so "both" says the same). */
export const legendTitle = (by: LitBy | null): string => (by === "windows" || by === "both" ? "daylight with your windows" : "daylight");

/** The legend's plain line on the walls (AP65). */
export const GLAZED_WORDS = "walls without a placed window count as fully glazed";

/** The one-line legend (WINDOWS.md 5): the ramp bright to dim, the hatch's meaning at the threshold, the walls without a
 *  window fully glazed; above the frame's legend; "with your windows" while a room shown has a placed window (D2). Shown
 *  while a gradient is drawn (`shown` forces it and `by` its light, for the tests). */
export function DaylightLegend({ depth = DEFAULT_SETTINGS.daylight.depth, shown, by }: { depth?: number; shown?: boolean; by?: LitBy }) {
  const lit = useSyncExternalStore(subscribeLive, litNow, () => null);
  if (!(shown ?? !!lit)) return null;
  const w = legendWords(depth);
  return (
    <div className="dl-legend" aria-label="Daylight">
      <b>{legendTitle(by ?? lit)}</b>
      <span>
        <i className="dl-ramp" style={{ background: rampCss() }} /> {w.ramp}
      </span>
      <span>
        <i className="dl-hatch" /> {w.hatch}
      </span>
      <span className="dl-glazed">{GLAZED_WORDS}</span>
    </div>
  );
}

// ── the gradient in a plan ──

/**
 * The gradient in the rooms `rooms` (plan keys) of a drawing at `dy`: each daylight space holding one of them drawn whole
 * (an Open kitchen with its room), its image clipped to its rooms, the hatch past `depth` in a habitable space. The
 * floor's contour (the facade) from the canvas's floors (WallsContext) unless given; nothing without it. The windows of
 * its floor (D2): `windows` when given, else the live ones of the open version on the floor at `dy` (`floor`, from 1,
 * unless the layer's render placed it) at `heights` where a window keeps none (the settings'); per wall (AP65): a space
 * with a window on one of its walls is lit by method C through its windows and its other walls glazed at `heights`, a
 * space without one by its facade (rule A).
 * Drawn where the room colours are, under the furniture, the walls and the labels.
 */
export function DaylightRooms({ d, dy, rooms, u, depth = DEFAULT_SETTINGS.daylight.depth, contours, windows, floor: floorNo, heights: given }: {
  d: Placed & DrawnLists;
  dy: number;
  rooms: ReadonlySet<string>;
  u: (px: number) => number;
  depth?: number;
  contours?: readonly XY[][] | null;
  windows?: readonly LitWindow[] | null;
  floor?: number;
  heights?: { sill: number; head: number };
}): ReactNode {
  const ctx = useContext(WallsContext);
  const id = useId();
  // the field's colours: the shared gradient as the theme gives it (IN99)
  const stops = useRampStops();
  // drawn again when a window changes or moves, and when the fine fields of a settled change are ready
  useWindowsForWalls();
  useSyncExternalStore(subscribeRefined, refinedNow, refinedNow);
  const floor = contours ?? ctx?.floors.find((f) => Math.abs(f.dy - dy) < 1e-6)?.input.contours ?? null;
  const all = floor && floor.length && rooms.size ? spacesOn(d, floor) : [];
  const spaces = all.filter((s) => s.rooms.some((k) => rooms.has(k)));
  const heights = given ?? stack.defaults;
  let wins: readonly LitWindow[] = [];
  if (windows !== undefined) wins = windows ?? [];
  else {
    const fno = floorNo ?? floorOfDy(dy);
    if (fno !== null) wins = floorWindows(fno, heights, stack.want);
  }
  const sup = ctx?.floors.find((f) => Math.abs(f.dy - dy) < 1e-6)?.input.supports;
  const light = spaces.length && wins.length ? lightOf(d, all, wins, heights, sup, ctx ? ctx.look.panel / 2 : undefined) : null;
  const lits = spaces.map((sp) => light?.get(sp.room) ?? null);
  const by: LitBy | null = !spaces.length ? null : !lits.some((l) => l) ? "facade" : lits.every((l) => l) ? "windows" : "both";
  useEffect(() => {
    if (!by) return undefined;
    setLive(id, by);
    return () => setLive(id, null);
  }, [id, by]);
  if (!by) return null;
  const ringsOf = new Map(d.rooms.map((r) => [r.key, r.rings]));
  const gap = u(HATCH.gap);
  return (
    <g className="dl-rooms" transform={dy ? `translate(0 ${dy})` : undefined}>
      <defs>
        <pattern id={`${id}h`} patternUnits="userSpaceOnUse" width={gap} height={gap} patternTransform="rotate(45)">
          <line x1={0} y1={0} x2={0} y2={gap} style={{ stroke: HATCH.ink }} strokeWidth={u(HATCH.line)} />
        </pattern>
      </defs>
      {spaces.map((sp, k) => {
        const lit = lits[k];
        const dr = liveSpace(`${id}|${sp.room}`, sp, depth, lit, stops);
        const clip = `${id}c${sp.room}`;
        const rings = sp.rooms.flatMap((k) => ringsOf.get(k) ?? []);
        const dark = (Math.round(dr.dark * 10) / 10).toFixed(1);
        return (
          <g key={sp.room} className={`dl-space ${sp.part}${dr.method === "sky" ? " windows" : ""}`} data-dark={sp.part === "dark" ? dark : undefined} data-quality={dr.quality}>
            {sp.part === "dark" && <title>{`dark ${dark} m²${dr.method === "sky" ? " with your windows" : ""}`}</title>}
            <clipPath id={clip}>
              <path d={ringsPath(rings, 0)} />
            </clipPath>
            <image href={dr.image} x={dr.box.x} y={dr.box.y} width={dr.box.w} height={dr.box.h} preserveAspectRatio="none" clipPath={`url(#${clip})`} />
            {dr.hatch && <path d={dr.hatch} className="dl-dark" fill={`url(#${id}h)`} fillRule="evenodd" clipPath={`url(#${clip})`} />}
          </g>
        );
      })}
    </g>
  );
}

/** The apartments the Daylight line covers while it is turned on (AP62): null while it is off (its row neither expanded
 *  nor pinned); else the apartments of its scope (as the overlay's: `scopeFor`, the panel's, until it has said one the
 *  selection, else the building): the apartments listed, those of a floor (from 1; an apartment's `floor` from 0), or
 *  every apartment. */
export function daylightCover(
  ol: Pick<OverlayLine, "expanded" | "pinned" | "scope"> & { also?: string | null },
  selection: readonly { apartment: string }[],
  apartments: readonly { id: string; floor: number }[],
): Set<string> | null {
  // the first measure or the second one beside it (IN79 3B, H294)
  if (shownLine(ol as OverlayLine) !== DAYLIGHT_LINE && secondLine(ol as OverlayLine) !== DAYLIGHT_LINE) return null;
  const sc = scopeFor(ol.scope, selection);
  if ("apartments" in sc) return new Set(sc.apartments);
  if ("floor" in sc) return new Set(apartments.filter((a) => a.floor === sc.floor - 1).map((a) => a.id));
  return new Set(apartments.map((a) => a.id));
}

/** Does the Daylight line cover this apartment now (the plan editor's apartment)? Drawn again when the line changes. */
export function useDaylightCovers(apt: string | null, view: Pick<LayerView, "selection" | "model">): boolean {
  const ol = usePerfOverlay();
  if (!apt) return false;
  return !!daylightCover(ol, view.selection, view.model.apartments)?.has(apt);
}

/** An apartment's place in the stack (its floor's copy). */
const dyOf = (view: LayerView, apt: string): number | null => {
  const a = view.model.apartments.find((q) => q.id === apt);
  const fi = a ? view.model.layouts.findIndex((l) => l.floor === a.floor) : -1;
  return fi < 0 ? null : view.model.offset * fi;
};

export const daylightLayer: CanvasLayer = {
  tool: "daylight",
  key: "",
  label: "Daylight",
  title: "Daylight while its line in the numbers is turned on: bright to dim, hatched past the threshold",
  enabled: true,
  inSelect: true,
  render: (view) => {
    const depth = view.settings?.daylight?.depth ?? DEFAULT_SETTINGS.daylight.depth;
    // the floors' places in the stack, the windows' heights and the version whose windows apply, for every plan drawn
    // in this render (the plan editor's too)
    const m = view.model;
    stack.floorAt = new Map(m.layouts.map((l, fi) => [m.offset * fi, l.floor + 1] as [number, number]));
    const ws = view.settings?.windows ?? DEFAULT_SETTINGS.windows;
    if (stack.defaults.sill !== ws.sill || stack.defaults.head !== ws.head) stack.defaults = { sill: ws.sill, head: ws.head };
    stack.want = view.folder && view.subdivision ? `${view.folder}|${view.subdivision}` : null;
    const html = <DaylightLegend depth={depth} />;
    const cover = daylightCover(overlayLineNow(), view.selection, view.model.apartments);
    if ((view.detail ?? 0) < 1 || !cover?.size) return { html };
    const rooms: Record<string, ReactNode> = {};
    for (const apt of cover) {
      const d = view.model.shown[apt]?.drawing;
      const dy = dyOf(view, apt);
      const a = view.model.apartments.find((q) => q.id === apt);
      if (!d || dy === null || !a) continue;
      rooms[apt] = <DaylightRooms key={`dl${apt}`} d={d} dy={dy} rooms={new Set(d.rooms.map((r) => r.key))} u={view.u} depth={depth} floor={a.floor + 1} />;
    }
    return { rooms, html };
  },
};
