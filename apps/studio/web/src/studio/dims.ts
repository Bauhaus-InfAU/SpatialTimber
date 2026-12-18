// The canvas's dimensions (AP51, AP53, AP56; H136 board `Selected.dc.html`, H139, H143), as pure functions in the
// world metres of the canvas (x right, y down on the screen). One look for all of them: a thin dark grey line, short
// slanted ticks at its stops, small mono numbers in metres with two decimals and no unit (`dimText`; a half centimetre,
// which the 0.625 m grid makes common, written with its third digit raised, 9.37⁵, so a chain adds up to its overall).
// What is measured: the building's overall length along the bottom and its depth along the right, on each floor of the
// stack, set out where a selection's own chain leaves room (`buildingDims`; AP56: the chains of the apartments along the
// facades are gone); a selected apartment its chains to the axes along the bottom and the right: outside it where that
// side is on the facade, else inside it, never across another unit or core (`aptChains`); a selected room its clear
// width and depth, inside the walls (AP49), the same way (`roomClear`, `roomChains`); where a label of the canvas stands in the way of a number, the number moves along its line to a free
// spot, else to the other side of the line, and the line stays where it is (`placeNumbers`); in the interior edit mode a selected wall the clear distance from its faces to
// the faces of the next parallel walls on either side, a facade wall only on its inner side (`wallDims`; AP53). The px
// sizes are screen pixels, turned into metres by the caller's `u`. Nothing here changes a plan, a check, a measure or the
// archive.
import type { Placed, XY } from "../design/model";
import { getLang } from "@spatialtimber/ui/src/lang";
import { GRID_M, distToSeg, inRings, planWalls, ringSegs } from "./canvasDraw";
import type { DrawnLists, Seg } from "./canvasDraw";

/** The dimensions' look in screen pixels (the boards of H136): line and tick widths, the tick's half length, the gap
 *  and overrun of an extension line, the overrun of a dimension line past its end stops, the numbers' size and their
 *  gap off the line, and the offsets of a chain off the object, of the overall off the chain and of a room's dimension
 *  off its walls. Since R45 (H302) the line, the ticks and the numbers are her canvas's (apartment-mix-app Canvas.tsx
 *  BuildingDims: 1 px, straight ticks 5 px either side, no overrun, 11 px numbers), the look of Building and Floor. */
export const DIM_PX = { line: 1, tick: 1, tickHalf: 5, extGap: 3, overrun: 0, text: 11, textGap: 3.5, chain: 18, overall: 20, room: 16 };

/** The extent of a dimension around its line on the numbers' side, in px (the numbers and a margin): what must stay
 *  free for it. */
export const DIM_BAND_PX = DIM_PX.text + DIM_PX.textGap + 2;

/**
 * A length in metres as the dimensions write it: two decimals, rounded half up; a value on a half centimetre (the
 * 0.625 m grid gives x.xx5) keeps its half centimetre as a raised third digit (German practice: 9.37⁵), so the numbers
 * of a chain add up to its overall. 9.375 → "9.37⁵", 6.875 → "6.87⁵", 40 → "40.00", 2.35 → "2.35".
 */
export function dimText(m: number): string {
  if (!Number.isFinite(m)) return "";
  const a = Math.abs(m);
  const halves = a * 200;
  const hr = Math.round(halves);
  const two = (cm: number) => `${Math.floor(cm / 100)}.${String(cm % 100).padStart(2, "0")}`;
  const s = Math.abs(halves - hr) < 1e-6 && hr % 2 === 1 ? `${two((hr - 1) / 2)}⁵` : two(Math.round(a * 100 + 1e-9));
  const out = m < 0 && s !== "0.00" ? `-${s}` : s;
  return getLang() === "de" ? out.replace(".", ",") : out;      // the decimal comma in German
}

/** One dimension line: `axis` "x" a horizontal line at y = `at` measuring along x (stops are x values), "y" a vertical
 *  line at x = `at` measuring along y; `ext` per stop the coordinate across the line where its extension line starts
 *  (null: none); `side` the side of the line the numbers stand on (-1 above or left, 1 below or right); `labels` one per
 *  piece between two stops. */
export type DimLine = { axis: "x" | "y"; at: number; stops: number[]; ext: (number | null)[]; side: -1 | 1; labels: string[]; place?: NumberPlace[] };

/** Where one number of a dimension line stands when it is not in the middle of its piece on the line's side: `along`
 *  the coordinate of its centre along the line, `side` the side of the line. */
export type NumberPlace = { along: number; side: -1 | 1 };

const EPS = 1e-6;
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const uniq = (vs: number[]) => [...new Set(vs.map(r6))].sort((a, b) => a - b);

/** A chain through the stops, each piece's number its length (`dimText`). */
export function chainOf(axis: "x" | "y", at: number, stops: number[], ext: (number | null)[], side: -1 | 1): DimLine {
  return { axis, at, stops, ext, side, labels: stops.slice(1).map((s, i) => dimText(s - stops[i])) };
}

/** A dimension line moved down by `dy` (a floor's place in the stack). */
export function shiftDim(d: DimLine, dy: number): DimLine {
  if (!dy) return d;
  return d.axis === "x" ? { ...d, at: d.at + dy, ext: d.ext.map((e) => (e === null ? null : e + dy)) } : { ...d, stops: d.stops.map((s) => s + dy), ...(d.place ? { place: d.place.map((q) => ({ ...q, along: q.along + dy })) } : {}) };
}

/** The sum of a chain's pieces and its overall, in metres (for the checks: a chain adds up to its overall). */
export const chainLength = (d: DimLine): number => (d.stops.length ? d.stops[d.stops.length - 1] - d.stops[0] : 0);

/** A number's width in px: its characters at the dimensions' size (0.62 em each, at least a digit of the sans), a
 *  margin either end. */
export const numberPx = (text: string): number => [...text].length * DIM_PX.text * 0.62 + 4;

/** Where the i-th number of a dimension line stands: its centre along the line and its side. */
export const numberPlace = (d: DimLine, i: number): NumberPlace => d.place?.[i] ?? { along: (d.stops[i] + d.stops[i + 1]) / 2, side: d.side };

/** The extent across the line of a number on `side`, in px from the line (ui/CanvasMarks.tsx DimSvg writes it
 *  `DIM_PX.text + 2` px off the line on side 1, `DIM_PX.textGap` px off it on side -1, on its baseline). */
const numberAcross = (side: -1 | 1): [number, number] => (side > 0 ? [2, DIM_BAND_PX] : [-DIM_BAND_PX + 1.5, -1]);

/** The box [x0, y0, x1, y1] in world metres of a number at `along` on `side` of the line `d`. */
function numberBoxAt(d: DimLine, text: string, along: number, side: -1 | 1, u: (px: number) => number): Box4 {
  const w = u(numberPx(text)) / 2;
  const [c0, c1] = numberAcross(side);
  const a0 = along - w;
  const a1 = along + w;
  const b0 = d.at + u(c0);
  const b1 = d.at + u(c1);
  return d.axis === "x" ? [a0, b0, a1, b1] : [b0, a0, b1, a1];
}

/** The boxes of a dimension line's numbers as drawn, in world metres. */
export const numberBoxes = (d: DimLine, u: (px: number) => number): Box4[] =>
  d.labels.map((t, i) => {
    const q = numberPlace(d, i);
    return numberBoxAt(d, t, q.along, q.side, u);
  });

const boxesMeet = (a: Box4, b: Box4) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > EPS && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > EPS;

/** The box of a line itself (with its overrun and its ticks), in world metres. */
function lineBox(d: DimLine, u: (px: number) => number): Box4 {
  const lo = Math.min(...d.stops) - u(DIM_PX.overrun);
  const hi = Math.max(...d.stops) + u(DIM_PX.overrun);
  const t = u(DIM_PX.tickHalf);
  return d.axis === "x" ? [lo, d.at - t, hi, d.at + t] : [d.at - t, lo, d.at + t, hi];
}

/**
 * The numbers of the dimension lines kept clear of the labels of the canvas (`avoid`, boxes in world metres: the cores'
 * labels, the apartments' tags, the rooms' names) and of each other and of the other lines: the lines stay where they
 * are (a thin line may pass a label); a number in the way moves along its line, within its piece, to the free spot
 * nearest its middle; where its piece has none on its side, the same on the other side of the line; where neither has
 * one it stays in the middle. Returns the lines with `place` set where a number moved.
 */
export function placeNumbers(dims: readonly DimLine[], u: (px: number) => number, avoid: readonly Box4[] = []): DimLine[] {
  const taken: Box4[] = [...avoid];
  const lines = dims.map((d) => lineBox(d, u));
  const out: DimLine[] = [];
  dims.forEach((d, li) => {
    const others = lines.filter((_, k) => k !== li);
    const place: NumberPlace[] = [];
    let moved = false;
    d.labels.forEach((text, i) => {
      const lo = Math.min(d.stops[i], d.stops[i + 1]);
      const hi = Math.max(d.stops[i], d.stops[i + 1]);
      const mid = (lo + hi) / 2;
      const w = u(numberPx(text)) / 2;
      const free = (along: number, side: -1 | 1) => {
        const b = numberBoxAt(d, text, along, side, u);
        return !taken.some((x) => boxesMeet(b, x)) && !others.some((x) => boxesMeet(b, x));
      };
      const spot = (side: -1 | 1): number | null => {
        if (free(mid, side)) return mid;
        // the candidates: just beyond each box in the way, along the line, within the piece
        const cands = [...taken, ...others]
          .flatMap((x) => (d.axis === "x" ? [x[0] - w - u(1), x[2] + w + u(1)] : [x[1] - w - u(1), x[3] + w + u(1)]))
          .filter((v) => v - w >= lo - EPS && v + w <= hi + EPS && free(v, side));
        return cands.length ? cands.reduce((b, v) => (Math.abs(v - mid) < Math.abs(b - mid) ? v : b)) : null;
      };
      let q: NumberPlace = { along: mid, side: d.side };
      const own = spot(d.side);
      if (own !== null) q = { along: own, side: d.side };
      else {
        const flip = (-d.side) as -1 | 1;
        const other = spot(flip);
        if (other !== null) q = { along: other, side: flip };
      }
      if (Math.abs(q.along - mid) > EPS || q.side !== d.side) moved = true;
      place.push(q);
      taken.push(numberBoxAt(d, text, q.along, q.side, u));
    });
    out.push(moved ? { ...d, place } : d);
  });
  return out;
}

// -------------------------------------------------------------------------------------------- the building --

/** A dimension line's band in world metres: [along0, along1, across0, across1], the line with its overrun, its ticks
 *  and its numbers on their side. */
export function dimBand(d: DimLine, u: (px: number) => number): [number, number, number, number] {
  const lo = Math.min(...d.stops) - u(DIM_PX.overrun);
  const hi = Math.max(...d.stops) + u(DIM_PX.overrun);
  const a = d.side > 0 ? d.at - u(DIM_PX.tickHalf) : d.at - u(DIM_BAND_PX);
  const b = d.side > 0 ? d.at + u(DIM_BAND_PX) : d.at + u(DIM_PX.tickHalf);
  return [lo, hi, a, b];
}

/**
 * The building's overall dimensions (AP56): its length along the bottom and its depth along the right, between the axes
 * of its outermost facades (the contour's grid lines), the extension lines from the facade's outer face (`outerOff` past
 * the grid line). Each stands `DIM_PX.chain + DIM_PX.overall` px off the outer face, where the facade's overall stood,
 * so a selection's own chain fits between the building and it; where a line of `clear` (a selection's dimensions) lies
 * outside that facade along it, the overall moves out to `DIM_PX.overall` px beyond the outermost of them (nested: the
 * selection's chains inside, the building's overall outside). `room` is the room below the bottom facade's outer face
 * before something else is drawn there (the next floor of the stack), Infinity when nothing: where the length does not
 * fit at its place it moves in, at most to its chain's place, else it is left out (also when a selection pushed it).
 * The depth has the right to itself. Where a line of `clear` outside that facade already measures the building's whole
 * length or depth in one piece (an apartment as deep as the building, on the gable), the building's line on that side is
 * left out: it would only repeat the number.
 */
export function buildingDims(contours: XY[][], outerOff: number, u: (px: number) => number, clear: readonly DimLine[] = [], room = Infinity): DimLine[] {
  const pts = contours.flat();
  if (pts.length < 3) return [];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  if (x1 - x0 < EPS || y1 - y0 < EPS) return [];
  const base = u(DIM_PX.chain + DIM_PX.overall);
  const out: DimLine[] = [];
  // the outermost line of `clear` on this side beyond the face that overlaps the building along it
  const beyond = (axis: "x" | "y", face: number, lo: number, hi: number) =>
    clear
      .filter((d) => d.axis === axis && d.side > 0 && d.at > face + EPS && Math.min(hi, Math.max(...d.stops)) - Math.max(lo, Math.min(...d.stops)) > EPS)
      .reduce((m, d) => Math.max(m, d.at), -Infinity);
  // a line of `clear` beyond the face that measures the same span in one piece
  const repeats = (axis: "x" | "y", face: number, lo: number, hi: number) =>
    clear.some((d) => d.axis === axis && d.side > 0 && d.at > face + EPS && d.stops.length === 2 && Math.abs(Math.min(...d.stops) - lo) < EPS && Math.abs(Math.max(...d.stops) - hi) < EPS);
  // the length along the bottom
  if (!repeats("x", y1 + outerOff, x0, x1)) {
    const face = y1 + outerOff;
    const ext = [x0, x1].map((x) => Math.max(...pts.filter((p) => Math.abs(p[0] - x) < EPS).map((p) => p[1])) + outerOff);
    const sel = beyond("x", face, x0, x1);
    let at = Math.max(face + base, sel + u(DIM_PX.overall));
    if (at + u(DIM_BAND_PX) - face > room + EPS) at = sel === -Infinity && room >= u(DIM_PX.chain + DIM_BAND_PX) ? face + room - u(DIM_BAND_PX) : NaN;
    if (Number.isFinite(at)) out.push(chainOf("x", at, [x0, x1], ext, 1));
  }
  // the depth along the right
  if (!repeats("y", x1 + outerOff, y0, y1)) {
    const face = x1 + outerOff;
    const ext = [y0, y1].map((y) => Math.max(...pts.filter((p) => Math.abs(p[1] - y) < EPS).map((p) => p[0])) + outerOff);
    const sel = beyond("y", face, y0, y1);
    out.push(chainOf("y", Math.max(face + base, sel + u(DIM_PX.overall)), [y0, y1], ext, 1));
  }
  return out;
}

// ---------------------------------------------------------------------------------------- a selected apartment --

/** Does the straight segment a-b (axis-parallel) run through the inside of the rings (not merely along their edge)? */
export function crossesInside(a: XY, b: XY, rings: XY[][]): boolean {
  const vert = Math.abs(a[0] - b[0]) < EPS;
  const k = vert ? 1 : 0;
  const lo = Math.min(a[k], b[k]);
  const hi = Math.max(a[k], b[k]);
  const breaks = uniq([lo, hi, ...rings.flat().map((p) => p[k]).filter((v) => v > lo + EPS && v < hi - EPS)]);
  const d = 1e-4;
  for (let i = 1; i < breaks.length; i++) {
    const m = (breaks[i - 1] + breaks[i]) / 2;
    const p1: XY = vert ? [a[0] - d, m] : [m, a[1] - d];
    const p2: XY = vert ? [a[0] + d, m] : [m, a[1] + d];
    if (inRings(p1, rings) && inRings(p2, rings)) return true;
  }
  return false;
}


/** Does the axis-parallel segment a-b run inside the rings all along (sampled every few centimetres)? */
export function runsInside(a: XY, b: XY, rings: XY[][]): boolean {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!Number.isFinite(len)) return false;
  const n = Math.min(4000, Math.max(2, Math.ceil(len / 0.05)));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (!inRings([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], rings)) return false;
  }
  return true;
}

/** Do all of the ring's edges on the line (axis "x": the horizontal line y = `line`; "y": the vertical line x = `line`)
 *  lie on the contour? False where the ring has no edge there. */
function onContourAll(ring: XY[], axis: "x" | "y", line: number, contour: readonly Seg[]): boolean {
  const k = axis === "x" ? 1 : 0;
  const edges = ringSegs([ring]).filter((s) => Math.abs(s.a[k] - line) < EPS && Math.abs(s.b[k] - line) < EPS && Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) > EPS);
  return edges.length > 0 && edges.every((s) => contour.some((e) => distToSeg(s.a, e) < EPS && distToSeg(s.b, e) < EPS));
}

/**
 * A selected apartment's chains (the Selected board, H143): along the bottom and along the right, each to the axes.
 * Where that side of the apartment is on the facade (all its edges on its outermost line lie on the contour), the chain
 * stands outside, `DIM_PX.chain` px off the facade's outer face (`outerOff` past the grid line; `below` px more for the
 * bottom one where the context box sits below the apartment), through the corners on the facade, the overall
 * `DIM_PX.overall` px further out where it has more than one piece: between the building and its overall. Where that
 * side faces a neighbour or a core, the chain stands inside the apartment, `DIM_PX.chain` px in from its innermost edge
 * on that side, over its own fill, through every corner seen from that side (an extension line from it crosses no
 * inside of the apartment), its numbers on the inner side and its overall `DIM_PX.overall` px further in, left out
 * where it equals the building's length or depth (the contour's extent, drawn already by `buildingDims`). Where an inside
 * chain would leave the apartment (an odd outline), it stands outside as on the facade. So a chain never crosses another
 * unit or core. `placeNumbers` then moves a number out of a label's way.
 */
export function aptChains(rings: XY[][], contour: readonly Seg[], outerOff: number, u: (px: number) => number, below = 0): DimLine[] {
  const ring = rings[0] ?? [];
  if (ring.length < 3) return [];
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const cpts = contour.flatMap((e) => [e.a, e.b]);
  const span = (k: 0 | 1): [number, number] => (cpts.length ? [Math.min(...cpts.map((p) => p[k])), Math.max(...cpts.map((p) => p[k]))] : [NaN, NaN]);
  const far = 1000;
  const out: DimLine[] = [];
  const side = (axis: "x" | "y") => {
    // axis "x": the bottom chain (stops x, seen from below); "y": the right chain (stops y, seen from the right)
    const k = axis === "x" ? 0 : 1;
    const edge = axis === "x" ? Math.max(...ys) : Math.max(...xs);
    const seen = ring.filter((p) => !crossesInside(p, axis === "x" ? [p[0], Math.max(...ys) + far] : [Math.max(...xs) + far, p[1]], [ring]));
    const outside = () => {
      const on = ring.filter((p) => Math.abs(p[1 - k] - edge) < EPS);
      const stops = uniq(on.map((p) => p[k]));
      if (stops.length < 2) return;
      const face = edge + outerOff;
      const at = face + u(DIM_PX.chain + (axis === "x" ? below : 0));
      out.push(chainOf(axis, at, stops, stops.map(() => face), 1));
      if (stops.length > 2) out.push(chainOf(axis, at + u(DIM_PX.overall), [stops[0], stops[stops.length - 1]], [at, at], 1));
    };
    if (onContourAll(ring, axis, edge, contour)) return outside();
    const stops = uniq(seen.map((p) => p[k]));
    if (stops.length < 2) return;
    // the line 18 px in from the innermost of the outermost corners per stop; each extension line from the stop's corner
    // nearest the line on its outer side
    const across = stops.map((v) => seen.filter((p) => Math.abs(p[k] - v) < EPS).map((p) => p[1 - k]));
    const at = Math.min(...across.map((c) => Math.max(...c))) - u(DIM_PX.chain);
    const ext = across.map((c) => Math.min(...c.filter((v) => v > at)));
    const P = (along: number): XY => (axis === "x" ? [along, at] : [at, along]);
    if (!runsInside(P(stops[0]), P(stops[stops.length - 1]), [ring])) return outside();
    out.push(chainOf(axis, at, stops, ext, -1));
    const [lo, hi] = span(k as 0 | 1);
    const whole = Math.abs(stops[0] - lo) < EPS && Math.abs(stops[stops.length - 1] - hi) < EPS;
    const atAll = at - u(DIM_PX.overall);
    if (stops.length > 2 && !whole && runsInside(P(stops[0]).map((v, i) => (i === 1 - k ? atAll : v)) as XY, P(stops[stops.length - 1]).map((v, i) => (i === 1 - k ? atAll : v)) as XY, [ring]))
      out.push(chainOf(axis, atAll, [stops[0], stops[stops.length - 1]], [at, at], -1));
  };
  side("x");
  side("y");
  return out;
}

// --------------------------------------------------------------------------------------------- a selected room --

/** A box [x0, y0, x1, y1] in world metres. */
export type Box4 = [number, number, number, number];

/**
 * A room's clear box (AP49): its bounding box with each extreme side half a panel in where all of the room's sides on
 * that extreme are walled (a wall, a door, the outline, a free-standing wall), unchanged where any of them is open (a
 * room line, the open kitchen's side to the room it opens onto: `planWalls(d).open`). The same box as `plan2.clearRoom`'s
 * `bbox` (the clear parts of the extreme cells: their middle part stays unless the side is walled; a joint's square cuts
 * corner parts only). Null for a room not in the drawing.
 */
export function roomClear(d: Placed & DrawnLists, key: string, panel: number): Box4 | null {
  const r = d.rooms.find((q) => q.key === key);
  if (!r) return null;
  const pts = r.rings.flat();
  if (!pts.length) return null;
  const h = Math.max(0, panel) / 2;
  const open = planWalls(d).open;
  const segs = ringSegs(r.rings);
  const x0 = Math.min(...pts.map((p) => p[0]));
  const x1 = Math.max(...pts.map((p) => p[0]));
  const y0 = Math.min(...pts.map((p) => p[1]));
  const y1 = Math.max(...pts.map((p) => p[1]));
  // is some piece of the room's sides on this extreme line open?
  const openAt = (vertical: boolean, line: number) =>
    segs.some((s) => {
      const k = vertical ? 0 : 1;
      if (Math.abs(s.a[k] - line) > EPS || Math.abs(s.b[k] - line) > EPS) return false;
      const lo = Math.min(s.a[1 - k], s.b[1 - k]);
      const hi = Math.max(s.a[1 - k], s.b[1 - k]);
      return open.some((o) => {
        if (Math.abs(o.a[k] - line) > EPS || Math.abs(o.b[k] - line) > EPS) return false;
        const olo = Math.min(o.a[1 - k], o.b[1 - k]);
        const ohi = Math.max(o.a[1 - k], o.b[1 - k]);
        return Math.min(hi, ohi) - Math.max(lo, olo) > EPS;
      });
    });
  return [openAt(true, x0) ? x0 : x0 + h, openAt(false, y0) ? y0 : y0 + h, openAt(true, x1) ? x1 : x1 - h, openAt(false, y1) ? y1 : y1 - h];
}

/**
 * A selected room's dimensions (the Selected board, H143): its clear width along the bottom and its clear depth along
 * the right. Where that side of the room is on the facade, outside: `DIM_PX.room` px beyond the facade's outer face
 * (`outerOff` past the grid line), the extension lines from the clear corners; `below` px more for the bottom one where
 * the context box sits below the room. Where it faces another room (almost always), inside the room, `DIM_PX.room` px in
 * from the clear face of its innermost edge on that side, its numbers on the inner side, so it never crosses another
 * room; where no such place fits, outside beyond its wall as before. `dy` shifts the room down to its
 * floor's place in the stack.
 */
export function roomChains(d: Placed & DrawnLists, key: string, panel: number, contour: readonly Seg[], outerOff: number, u: (px: number) => number, dy = 0, below = 0): DimLine[] {
  const c = roomClear(d, key, panel);
  const r = d.rooms.find((q) => q.key === key);
  if (!c || !r) return [];
  const pts = r.rings.flat();
  const X1 = Math.max(...pts.map((p) => p[0]));
  const Y1 = Math.max(...pts.map((p) => p[1]));
  const h = Math.max(0, panel) / 2;
  const segs = ringSegs(r.rings);
  // all of the room's edges on that line on the facade: outside, beyond the facade's outer face
  const onFacade = (vertical: boolean, line: number) => {
    const k = vertical ? 0 : 1;
    const on = segs.filter((s) => Math.abs(s.a[k] - line) < EPS && Math.abs(s.b[k] - line) < EPS && Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) > EPS);
    return on.length > 0 && on.every((s) => contour.some((e) => distToSeg(s.a, e) < EPS && distToSeg(s.b, e) < EPS));
  };
  // the room's edges facing down (vertical false) or right (true): the room on their upper or left side only
  const facing = (vertical: boolean) => {
    const k = vertical ? 0 : 1;
    return segs
      .filter((q) => Math.abs(q.a[k] - q.b[k]) < EPS && Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]) > EPS)
      .map((q) => ({ line: q.a[k], lo: Math.min(q.a[1 - k], q.b[1 - k]), hi: Math.max(q.a[1 - k], q.b[1 - k]) }))
      .filter((e) => {
        const m = (e.lo + e.hi) / 2;
        const pt = (o: number): XY => (vertical ? [e.line + o, m] : [m, e.line + o]);
        return inRings(pt(-0.01), r.rings) && !inRings(pt(0.01), r.rings);
      });
  };
  // inside the room: `DIM_PX.room` px in from the clear face of its innermost edge on that side, each extension line
  // from the clear face of the edge at its stop
  const inside = (vertical: boolean): DimLine | null => {
    const es = facing(vertical);
    if (!es.length) return null;
    // the clear face lies `inset` in from the grid line: half a panel where walled, none where open (`roomClear`)
    const inset = vertical ? X1 - c[2] : Y1 - c[3];
    const at = Math.min(...es.map((e) => e.line)) - inset - u(DIM_PX.room);
    const [lo, hi] = vertical ? [c[1], c[3]] : [c[0], c[2]];
    if (!runsInside(vertical ? [at, lo] : [lo, at], vertical ? [at, hi] : [hi, at], r.rings)) return null;
    const extAt = (v: number) => {
      const on = es.filter((e) => v > e.lo - h - EPS && v < e.hi + h + EPS).map((e) => e.line - inset);
      return on.length ? Math.min(...on) : vertical ? c[2] : c[3];
    };
    return vertical
      ? chainOf("y", at, [lo + dy, hi + dy], [extAt(lo), extAt(hi)], -1)
      : chainOf("x", at + dy, [lo, hi], [extAt(lo) + dy, extAt(hi) + dy], -1);
  };
  // outside beyond the facade (or where no place inside fits), as before
  const bottomIn = onFacade(false, Y1) ? null : inside(false);
  const rightIn = onFacade(true, X1) ? null : inside(true);
  return [
    bottomIn ?? chainOf("x", Y1 + (onFacade(false, Y1) ? outerOff : h) + u(DIM_PX.room + below) + dy, [c[0], c[2]], [c[3] + dy, c[3] + dy], 1),
    rightIn ?? chainOf("y", X1 + (onFacade(true, X1) ? outerOff : h) + u(DIM_PX.room), [c[1] + dy, c[3] + dy], [c[2], c[2]], 1),
  ];
}

// ----------------------------------------------------------------------------------------------- a selected wall --

/** A selected wall in world metres: "v" a vertical wall on x = `line` from y = `lo` to `hi`, "h" a horizontal one on
 *  y = `line` from x = `lo` to `hi`. */
export type WallRef = { axis: "v" | "h"; line: number; lo: number; hi: number };

/** One side's dimension of a selected wall: `side` -1 toward smaller coordinates (left of a vertical wall, above a
 *  horizontal one on the screen), 1 the other way; `from` the selected wall's face, `to` the neighbour's face (across
 *  the wall), `clear` the distance between them, `along` where the dimension line runs, `facing` the part of the
 *  selected wall that faces the neighbour, `neighbour` the neighbour's grid line. */
export type WallDim = { side: -1 | 1; from: number; to: number; clear: number; along: number; facing: [number, number]; neighbour: number; text: string };

type Run = { line: number; lo: number; hi: number };

/** The axis-parallel runs of segments along one axis ("v": vertical ones, `line` their x). */
function runsOf(segs: readonly Seg[], axis: "v" | "h"): Run[] {
  const out: Run[] = [];
  for (const s of segs) {
    if (axis === "v" && Math.abs(s.a[0] - s.b[0]) < EPS) out.push({ line: s.a[0], lo: Math.min(s.a[1], s.b[1]), hi: Math.max(s.a[1], s.b[1]) });
    if (axis === "h" && Math.abs(s.a[1] - s.b[1]) < EPS) out.push({ line: s.a[1], lo: Math.min(s.a[0], s.b[0]), hi: Math.max(s.a[0], s.b[0]) });
  }
  return out;
}

/** Intervals joined where they meet or overlap, sorted. */
function merge(iv: [number, number][]): [number, number][] {
  const s = [...iv].sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [a, b] of s) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + EPS) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/**
 * A selected wall's contextual dimensions (AP53): on each side of it that has a room of the plan beside it (so a facade
 * or any other wall of the apartment's outline only on its inner side), the clear distance from its face to the face of
 * the nearest parallel wall of the plan that faces it (overlapping its length; a room line or an open kitchen's side is
 * no wall), each wall `panel` thick on its grid line. The dimension line runs through the middle of the selected wall,
 * or through the middle of the part facing the neighbour where that is shorter.
 */
export function wallDims(d: Placed & DrawnLists, sel: WallRef, panel: number): WallDim[] {
  const G = d.grid_m || GRID_M;
  const h = Math.max(0, panel) / 2;
  const walls = runsOf(planWalls(d).walls, sel.axis);
  const rings = d.rooms.flatMap((r) => r.rings);
  const out: WallDim[] = [];
  const len = sel.hi - sel.lo;
  if (len <= EPS) return out;
  for (const side of [-1, 1] as const) {
    // a room of the plan beside the wall on this side (probed every half cell along it)
    const n = Math.max(1, Math.round(len / (G / 2)));
    let room = false;
    for (let i = 0; i < n && !room; i++) {
      const t = sel.lo + ((i + 0.5) * len) / n;
      const q: XY = sel.axis === "v" ? [sel.line + side * G * 0.25, t] : [t, sel.line + side * G * 0.25];
      room = d.rooms.some((r) => inRings(q, r.rings));
    }
    if (!room || !rings.length) continue;
    const cands = walls.filter((w) => side * (w.line - sel.line) > EPS && Math.min(w.hi, sel.hi) - Math.max(w.lo, sel.lo) > EPS);
    if (!cands.length) continue;
    const near = cands.reduce((b, w) => (Math.abs(w.line - sel.line) < Math.abs(b.line - sel.line) ? w : b));
    const facing = merge(cands.filter((w) => Math.abs(w.line - near.line) < EPS).map((w) => [Math.max(w.lo, sel.lo), Math.min(w.hi, sel.hi)] as [number, number]));
    const covered = facing.reduce((s, [a, b]) => s + (b - a), 0);
    const longest = facing.reduce((b, f) => (f[1] - f[0] > b[1] - b[0] ? f : b));
    const part: [number, number] = covered >= len - EPS ? [sel.lo, sel.hi] : longest;
    const from = sel.line + side * h;
    const to = near.line - side * h;
    const clear = Math.abs(to - from);
    out.push({ side, from, to, clear, along: (part[0] + part[1]) / 2, facing: part, neighbour: near.line, text: dimText(clear) });
  }
  return out;
}

/** A wall's dimension as a dimension line (`along` may be moved off the middle, `dimAlong`): "v" wall, a horizontal line
 *  at y = along; "h" wall, a vertical one at x = along; the numbers above or left of it. */
export function wallDimLine(axis: "v" | "h", w: WallDim, along: number = w.along): DimLine {
  const a = Math.min(w.from, w.to);
  const b = Math.max(w.from, w.to);
  return { axis: axis === "v" ? "x" : "y", at: along, stops: [a, b], ext: [null, null], side: -1, labels: [w.text] };
}

/**
 * Where a dimension line goes along a wall so that it and its numbers (`occupy`: its extent around the line, [-before,
 * after], in px) keep clear of what already stands there (`busy`: bands along the same axis, in px): the preferred place
 * if it is clear, else the clear place nearest to it within [lo, hi] (all in screen px along the wall); the preferred
 * place when no clear one is left.
 */
export function dimAlong(pref: number, lo: number, hi: number, busy: readonly [number, number][], occupy: [number, number]): number {
  const clear = (v: number) => busy.every(([b0, b1]) => v + occupy[1] <= b0 || v + occupy[0] >= b1);
  const inside = (v: number) => v >= Math.min(lo, hi) - EPS && v <= Math.max(lo, hi) + EPS;
  if (clear(pref)) return pref;
  const cands = busy.flatMap(([b0, b1]) => [b0 - occupy[1] - 1, b1 - occupy[0] + 1]).filter((v) => inside(v) && clear(v));
  if (!cands.length) return pref;
  return cands.reduce((b, v) => (Math.abs(v - pref) < Math.abs(b - pref) ? v : b));
}
