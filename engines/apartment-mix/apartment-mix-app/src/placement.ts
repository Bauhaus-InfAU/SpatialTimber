import polygonClipping from "polygon-clipping";
import { handOverThinParts, sharedLength } from "./freeform";
import { bandSlack } from "./layout";
import type { Point2D, Program, Shape } from "./types";
import { GRID_STEP } from "./types";
import { boundingBox } from "./geometry";
import type { Combination, ComboUnit, CoreStrategy } from "./combinations";
import { balancedHalves, grossUpCombination, splitFloorToCores } from "./combinations";
import { coreAccessStrip, coreObstacle } from "./corePlan";
import type { FloorLayout, PlacedUnit } from "./layout";
import { frontageShortfall, rectsFrontage } from "./frontage";
import { middleCorridorWidth, usesMiddleCorridor } from "./middleCorridor";

/**
 * Stripe-loop placement — the geometry pass for the chosen combination.
 *
 * Per floor and per fragment (one fragment per core, split midway between
 * neighbouring cores):
 *
 *   1. The core's upper edge, extended across the fragment and offset one
 *      corridor width toward the core, bounds the corridor band.
 *   2. The fragment is walked as a clockwise loop of stripes, starting at the
 *      bottom stripe hugging the core's left flank: 0.625 m stripes outward,
 *      a ~3.125 m wrap stripe at the fragment end, the corridor piece above
 *      it (the corridor stops there — the corner apartment wraps through),
 *      then the upper band left → right, the mirrored wrap at the right end,
 *      and the bottom-right band back to the core.
 *   3. Apartments from the combination consume consecutive loop pieces until
 *      each one's area is met. Nothing is literally cut — pieces accumulate.
 *
 * Unit order along the loop is an inverted V: smallest units at the loop's
 * ends (hugging the core), biggest mid-loop (fragment corners and the long
 * outer wall) — the same rule the combination rows preview.
 */

// ─── Geometry plumbing ────────────────────────────────────────────────────────

type Pair = [number, number];
type Ring = Pair[];
type Poly = Ring[];
type MultiPoly = Poly[];

const S = GRID_STEP;
/** The wrap-around stripe at a fragment end: 6 modules = 3.75 m (the minimum part width). */
const CORNER_TARGET = 6 * S;
/** Minimum apartment part: no boundary may leave a run narrower than this. */
const MIN_RUN_STRIPS = 6; // 6 × 0.625 = 3.75 m = MIN_UNIT_WIDTH
/** Minimum overall width of an apartment (its bounding box along the facade). */
const MIN_SPAN_STRIPS = 7; // 7 × 0.625 = 4.375 m = MIN_UNIT_SPAN, double-aspect units only
/**
 * Shared edge a door straight from a core needs: two grid cells (1.25 m) on
 * the core's inner face. An apartment with that much frontage on the face,
 * or one that reaches the core flank inside the corridor band (the lobby
 * zone), needs no corridor.
 */
const DOOR_WIDTH = 2 * S;
/**
 * Shared edge a unit reached through the corridor needs: three grid cells
 * (1.875 m) — the door plus an entrance zone that furnishes well.
 */
const CORRIDOR_EDGE = 3 * S;
/**
 * A corridor stub serving one apartment and at most this many cells long is
 * swallowed by that apartment, which then opens straight onto the core flank.
 */
const MAX_GRAB_CELLS = 4;
/** Drawn door leaf, m. */
const DOOR_LEAF = 1.0;
/**
 * Narrowest corridor stretch worth grafting onto an apartment. Anything
 * slimmer merges with its neighbour or stays circulation — no 0.6 m notches.
 */
const MIN_ABSORB_WIDTH = 2.0;
const EPS = 1e-9;

function toRing(points: Point2D[]): Ring {
  const ring = points.map((p) => [p.x, p.y] as Pair);
  const [first] = ring;
  const last = ring[ring.length - 1];
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) ring.push([first[0], first[1]]);
  return ring;
}

function ringArea(ring: Ring): number {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return area / 2;
}

function multiPolyArea(mp: MultiPoly): number {
  let area = 0;
  for (const poly of mp) for (const ring of poly) area += Math.abs(ringArea(ring)) * (ring === poly[0] ? 1 : -1);
  return area;
}

function multiPolyToPoints(mp: MultiPoly): Point2D[][] {
  return mp.flatMap((poly) => poly.map((ring) => ring.map(([x, y]) => ({ x, y }))));
}

/** Corners of a multipolygon after dropping collinear points. */
function cornerCount(mp: MultiPoly): number {
  let n = 0;
  for (const poly of mp) {
    for (const ring of poly) {
      const pts = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[(i + pts.length - 1) % pts.length];
        const b = pts[i];
        const c = pts[(i + 1) % pts.length];
        if (Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) > 1e-6) n++;
      }
    }
  }
  return n;
}

function safeIntersection(a: MultiPoly, b: MultiPoly): MultiPoly {
  try {
    return polygonClipping.intersection(a, b) as MultiPoly;
  } catch {
    return [];
  }
}

function safeDifference(a: MultiPoly, b: MultiPoly): MultiPoly {
  try {
    return polygonClipping.difference(a, b) as MultiPoly;
  } catch {
    return a;
  }
}

function safeUnion(polys: MultiPoly[]): MultiPoly {
  try {
    if (polys.length === 0) return [];
    return polygonClipping.union(polys[0], ...polys.slice(1)) as MultiPoly;
  } catch {
    return polys.flat().length > 0 ? polys.flat() : [];
  }
}

// ─── Oriented frame ───────────────────────────────────────────────────────────
//
// All slicing happens in (u, v): u runs along the building's long side, v runs
// across it and *increases toward the edge the cores sit on*. That one frame
// serves buildings cut along x or y, cores at either edge.

type Frame = {
  axis: "x" | "y";
  vSign: 1 | -1;
  U0: number;
  U1: number;
  /** Far edge (away from the cores). */
  V0: number;
  /** Core-side edge. */
  V1: number;
};

function makeFrame(floorPoints: Point2D[], corePoints: Point2D[]): Frame {
  const box = boundingBox(floorPoints);
  const axis: "x" | "y" = box.maxX - box.minX >= box.maxY - box.minY ? "x" : "y";
  const cross = (p: Point2D) => (axis === "x" ? p.y : p.x);
  const along = (p: Point2D) => (axis === "x" ? p.x : p.y);

  const crossMin = Math.min(...floorPoints.map(cross));
  const crossMax = Math.max(...floorPoints.map(cross));
  const coreCross = corePoints.reduce((s, p) => s + cross(p), 0) / Math.max(1, corePoints.length);
  const vSign: 1 | -1 = coreCross >= (crossMin + crossMax) / 2 ? 1 : -1;

  const us = floorPoints.map(along);
  const vs = floorPoints.map((p) => vSign * cross(p));
  return { axis, vSign, U0: Math.min(...us), U1: Math.max(...us), V0: Math.min(...vs), V1: Math.max(...vs) };
}

function uOf(frame: Frame, p: Point2D): number {
  return frame.axis === "x" ? p.x : p.y;
}

function vOf(frame: Frame, p: Point2D): number {
  return frame.vSign * (frame.axis === "x" ? p.y : p.x);
}

/** Axis-aligned rectangle in (u, v), as a world-space polygon. */
function rectPoly(frame: Frame, u0: number, u1: number, v0: number, v1: number): Poly {
  const c0 = v0 * frame.vSign;
  const c1 = v1 * frame.vSign;
  const pts: Pair[] =
    frame.axis === "x"
      ? [
          [u0, c0],
          [u1, c0],
          [u1, c1],
          [u0, c1],
          [u0, c0],
        ]
      : [
          [c0, u0],
          [c0, u1],
          [c1, u1],
          [c1, u0],
          [c0, u0],
        ];
  return [pts];
}

// ─── Pieces ───────────────────────────────────────────────────────────────────

/**
 * Loop segments: bottom-left band, left wrap (bottom + corridor piece), the
 * upper band, right wrap, bottom-right band. Boundaries between apartments are
 * only legal at segment changes, or ≥ MIN_RUN_STRIPS into a strip segment.
 */
type Segment = "bl" | "wl" | "top" | "wr" | "br";

type Piece = {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  kind: "strip" | "wrap" | "corridor-wrap";
  seg: Segment;
  poly: MultiPoly;
  area: number;
};

/** k full stripes + one wrap piece of ≈ CORNER_TARGET at the region's far end. */
function cornerSplit(width: number): { strips: number; wrap: number } {
  if (width <= CORNER_TARGET + EPS) return { strips: 0, wrap: width };
  const strips = Math.floor((width - CORNER_TARGET) / S + EPS);
  return { strips, wrap: width - strips * S };
}

function makePiece(
  frame: Frame,
  unitSpace: MultiPoly,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  kind: Piece["kind"],
  seg: Segment,
): Piece | null {
  if (u1 - u0 < EPS || v1 - v0 < EPS) return null;
  const poly = safeIntersection(unitSpace, [rectPoly(frame, u0, u1, v0, v1)]);
  const area = multiPolyArea(poly);
  if (area < EPS) return null;
  return { u0, u1, v0, v1, kind, seg, poly, area };
}

// ─── Core shadows ─────────────────────────────────────────────────────────────

/** Contours minus cores. */
function baseUnitSpace(contours: Shape[], cores: Shape[]): MultiPoly {
  const contourMP = contours.map((c) => [toRing(c.points)]) as MultiPoly;
  const unioned = safeUnion(contourMP.map((p) => [p]));
  if (cores.length === 0) return unioned;
  try {
    return polygonClipping.difference(unioned, cores.map((c) => [toRing(c.points)]) as MultiPoly) as MultiPoly;
  } catch {
    return unioned;
  }
}

/**
 * The dead pockets behind floating cores: for every core that does not reach
 * the facade the cores sit on, the region between its back edge and that
 * facade, over the core's own width.
 */
function shadowPolys(
  frame: Frame,
  unitSpace: MultiPoly,
  coreBoxes: { uLo: number; uHi: number; vBottom: number }[],
): MultiPoly[] {
  const out: MultiPoly[] = [];
  for (const core of coreBoxes) {
    if (core.vBottom >= frame.V1 - EPS) continue; // touches the facade — no pocket
    const pocket = safeIntersection(unitSpace, [rectPoly(frame, core.uLo, core.uHi, core.vBottom, frame.V1)]);
    if (pocket.length > 0) out.push(pocket);
  }
  return out;
}

/**
 * Area of those pockets on one floor, m² — for the program check, which must
 * exclude them from the net just like cores and corridors.
 */
export function coreShadowAreaPerFloor(contours: Shape[], cores: Shape[]): number {
  if (contours.length === 0 || cores.length === 0) return 0;
  const unitSpace = baseUnitSpace(contours, cores);
  const frame = makeFrame(
    contours.flatMap((c) => c.points),
    cores.flatMap((c) => c.points),
  );
  const coreBoxes = cores.map((core) => {
    const us = core.points.map((p) => uOf(frame, p));
    const vs = core.points.map((p) => vOf(frame, p));
    return { uLo: Math.min(...us), uHi: Math.max(...us), vBottom: Math.max(...vs) };
  });
  const shadows = shadowPolys(frame, unitSpace, coreBoxes);
  return shadows.length > 0 ? multiPolyArea(safeUnion(shadows)) : 0;
}

/** One corridor arm, from the core's flank to the wrap at the fragment end. */
type Arm = {
  side: "left" | "right";
  /** u at the arm's far end (where the wrap begins). */
  outer: number;
  /** u at the core's flank. */
  coreEdge: number;
};

type FragmentGeometry = {
  index: number;
  coreId: string;
  uLo: number;
  uHi: number;
  /** Core extents along u — the door zone spans the core's top edge. */
  coreULo: number;
  coreUHi: number;
  /** The clockwise loop, ready for consumption. */
  loop: Piece[];
  loopArea: number;
  /** Corridor band across v. */
  corrV: [number, number];
  arms: Arm[];
  /** The fragment's stretch of the far band: its own [uLo, uHi], or under a middle corridor the far splits. */
  farLo: number;
  farHi: number;
  /**
   * Deep building: the corridor runs in front of the core (middleCorridor.ts),
   * its stretch over the core is the lobby, and it runs on unbroken to the
   * neighbouring fragments: no wrap at a fragment end between two cores.
   */
  middle: boolean;
};

/**
 * Build one fragment's stripe loop. `coreBox` is the core's bbox in (u, v);
 * the core sits at the high-v edge (v grows toward the cores).
 */
function buildFragmentGeometry(
  frame: Frame,
  unitSpace: MultiPoly,
  index: number,
  coreId: string,
  uLo: number,
  uHi: number,
  coreULo: number,
  coreUHi: number,
  coreVTop: number,
  corridorWidth: number,
  /** Width of the middle corridor in front of the core, or 0 for today's corridor beside it. */
  middleWidth = 0,
  /** The fragment's stretch of the far band, when it differs from [uLo, uHi] (middle corridor). */
  farLo = uLo,
  farHi = uHi,
): FragmentGeometry {
  const middle = middleWidth > 0;
  const upperV: [number, number] = middle ? [frame.V0, coreVTop - middleWidth] : [frame.V0, coreVTop];
  const corrV: [number, number] = middle ? [coreVTop - middleWidth, coreVTop] : [coreVTop, Math.min(coreVTop + corridorWidth, frame.V1)];
  const botV: [number, number] = [corrV[1], frame.V1];

  const loop: Piece[] = [];
  const pushPiece = (p: Piece | null) => {
    if (p) loop.push(p);
  };

  // A middle corridor is not wrapped through between two cores: a fragment
  // end there is all stripes, and the corridor runs on to the next fragment.
  const noWrap = (width: number) => ({ strips: Math.round(width / S), wrap: 0 });

  // 1 · Bottom band, left of the core, marching outward (0, 1, 2, …).
  const wLeft = Math.max(0, coreULo - uLo);
  const left = middle && uLo > frame.U0 + EPS ? noWrap(wLeft) : cornerSplit(wLeft);
  for (let j = 0; j < left.strips; j++) {
    pushPiece(makePiece(frame, unitSpace, coreULo - (j + 1) * S, coreULo - j * S, botV[0], botV[1], "strip", "bl"));
  }
  if (wLeft > EPS) {
    // The wrap stripe at the fragment's left end, then the corridor piece
    // above it — the corridor stops here and the corner apartment wraps up.
    pushPiece(makePiece(frame, unitSpace, uLo, uLo + left.wrap, botV[0], botV[1], "wrap", "wl"));
    pushPiece(makePiece(frame, unitSpace, uLo, uLo + left.wrap, corrV[0], corrV[1], "corridor-wrap", "wl"));
  }

  // 2 · Upper band, the whole fragment, left → right.
  for (let u = farLo; u < farHi - EPS; u += S) {
    pushPiece(makePiece(frame, unitSpace, u, Math.min(u + S, farHi), upperV[0], upperV[1], "strip", "top"));
  }

  // 3 · Down over the right end: corridor wrap, bottom wrap, then back toward the core.
  const wRight = Math.max(0, uHi - coreUHi);
  const right = middle && uHi < frame.U1 - EPS ? noWrap(wRight) : cornerSplit(wRight);
  if (wRight > EPS) {
    pushPiece(makePiece(frame, unitSpace, uHi - right.wrap, uHi, corrV[0], corrV[1], "corridor-wrap", "wr"));
    pushPiece(makePiece(frame, unitSpace, uHi - right.wrap, uHi, botV[0], botV[1], "wrap", "wr"));
  }
  for (let j = right.strips - 1; j >= 0; j--) {
    pushPiece(makePiece(frame, unitSpace, coreUHi + j * S, coreUHi + (j + 1) * S, botV[0], botV[1], "strip", "br"));
  }

  // The corridor arms between the wrap pieces and the core — what the
  // per-floor post-processing keeps or hands to apartments.
  const arms: Arm[] = [];
  const corrLo = uLo + (wLeft > EPS ? left.wrap : 0);
  const corrHi = uHi - (wRight > EPS ? right.wrap : 0);
  if (coreULo - corrLo > EPS) arms.push({ side: "left", outer: corrLo, coreEdge: coreULo });
  if (corrHi - coreUHi > EPS) arms.push({ side: "right", outer: corrHi, coreEdge: coreUHi });

  return {
    index,
    coreId,
    uLo,
    uHi,
    coreULo,
    coreUHi,
    loop,
    loopArea: loop.reduce((s, p) => s + p.area, 0),
    corrV,
    arms,
    farLo,
    farHi,
    middle,
  };
}

// ─── Corridor post-processing ─────────────────────────────────────────────────

type Door = { u0: number; u1: number; v0: number; v1: number; inward: "u+" | "u-" | "v+" | "v-" };

/** A door leaf centred on a shared edge that runs along u, at height v. */
function doorAlongU(o0: number, o1: number, v: number, inward: "v+" | "v-"): Door {
  const half = Math.min(DOOR_LEAF, o1 - o0) / 2;
  const m = (o0 + o1) / 2;
  return { u0: m - half, u1: m + half, v0: v, v1: v, inward };
}

/** A door leaf centred on a shared edge that runs along v, at position u. */
function doorAlongV(u: number, o0: number, o1: number, inward: "u+" | "u-"): Door {
  const half = Math.min(DOOR_LEAF, o1 - o0) / 2;
  const m = (o0 + o1) / 2;
  return { u0: u, u1: u, v0: m - half, v1: m + half, inward };
}

/**
 * Trim each corridor arm to what access actually needs, hand the surplus to
 * apartments, and give every apartment its door.
 *
 * Access rules (the same as the apartments-first engine):
 *  - an apartment with ≥ DOOR_WIDTH of frontage on the core's inner face
 *    opens straight from the core;
 *  - otherwise the corridor runs from the core flank until the apartment has
 *    CORRIDOR_EDGE of frontage on it; the door sits on that frontage;
 *  - a stub that serves one apartment and is at most MAX_GRAB_CELLS long is
 *    swallowed by that apartment, whose door then sits on the core flank
 *    inside the band (the lobby zone).
 * Surplus stretches go to a flanking apartment: a stretch one apartment
 * flanks on both sides is a gap in its own column and always goes to it (so
 * graft edges stay flush with the apartment's own edges); other stretches
 * stick to the previous owner, else go to the bigger neighbour.
 */
function absorbCorridor(
  frame: Frame,
  unitSpace: MultiPoly,
  fragment: FragmentGeometry,
  assigned: { unit: ComboUnit; pieces: Piece[]; area: number }[],
): {
  corridor: MultiPoly;
  extras: Map<number, Poly[]>;
  extraArea: Map<number, number>;
  doors: Map<number, Door>;
  shortFront: Set<number>;
} {
  const [cv0, cv1] = fragment.corrV;
  const keptPolys: MultiPoly[] = [];
  const extras = new Map<number, Poly[]>();
  const extraArea = new Map<number, number>();
  const doors = new Map<number, Door>();
  /** Units whose corridor frontage is shorter than CORRIDOR_EDGE (the arm ends first). */
  const shortFront = new Set<number>();
  /** Band intervals grafted onto each unit — flank contact is read from them. */
  const grafted = new Map<number, [number, number][]>();

  const graft = (idx: number, s0: number, s1: number) => {
    if (s1 - s0 < EPS) return;
    const piece = safeIntersection(unitSpace, [rectPoly(frame, s0, s1, cv0, cv1)]);
    const area = multiPolyArea(piece);
    if (area < EPS) return;
    extras.set(idx, [...(extras.get(idx) ?? []), ...piece]);
    extraArea.set(idx, (extraArea.get(idx) ?? 0) + area);
    grafted.set(idx, [...(grafted.get(idx) ?? []), [s0, s1]]);
  };

  // A unit's frontage hull on one arm — the u-interval it touches the corridor.
  const frontage = (pieces: Piece[], lo: number, hi: number): [number, number] | null => {
    let fLo = Infinity;
    let fHi = -Infinity;
    for (const p of pieces) {
      const o0 = Math.max(p.u0, lo);
      const o1 = Math.min(p.u1, hi);
      if (o1 - o0 > EPS) {
        fLo = Math.min(fLo, o0);
        fHi = Math.max(fHi, o1);
      }
    }
    return fLo <= fHi ? [fLo, fHi] : null;
  };

  // Middle corridor: the stretch over the core is the lobby and always stays.
  if (fragment.middle) {
    const lobby = safeIntersection(unitSpace, [rectPoly(frame, fragment.coreULo, fragment.coreUHi, cv0, cv1)]);
    if (lobby.length > 0) keptPolys.push(lobby);
  }
  /** An arm toward the next core: under a middle corridor it stays whole, so the corridor runs on unbroken. */
  const inner = (arm: Arm) =>
    fragment.middle && (arm.side === "left" ? fragment.uLo > frame.U0 + EPS : fragment.uHi < frame.U1 - EPS);
  /** Frontage a door over the core needs: on the core's face, or (middle corridor) on the lobby in front of it. */
  const faceDoor = fragment.middle ? CORRIDOR_EDGE : DOOR_WIDTH;

  // Frontage on the core's inner face (far-band pieces over the core).
  const topOverlap = (pieces: Piece[]): [number, number] | null => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of pieces) {
      if (p.seg !== "top") continue;
      const o0 = Math.max(p.u0, fragment.coreULo);
      const o1 = Math.min(p.u1, fragment.coreUHi);
      if (o1 - o0 > EPS) {
        lo = Math.min(lo, o0);
        hi = Math.max(hi, o1);
      }
    }
    return hi - lo >= faceDoor - EPS ? [lo, hi] : null;
  };

  // Contacts per arm; a unit touching both arms only claims the closer one.
  // Units with a door straight from the core never pull the corridor.
  type Contact = { idx: number; dNear: number; hull: [number, number]; viaWrap: boolean };
  /** The unit's band piece at the far end of this arm (the corridor-wrap), if it owns one. */
  const wrapPieceOn = (pieces: Piece[], arm: Arm): Piece | undefined =>
    pieces.find(
      (p) => p.kind === "corridor-wrap" && (arm.side === "left" ? Math.abs(p.u1 - arm.outer) < EPS : Math.abs(p.u0 - arm.outer) < EPS),
    );
  const contactsPerArm = fragment.arms.map(() => [] as Contact[]);
  assigned.forEach((a, idx) => {
    if (topOverlap(a.pieces)) return;
    const options = fragment.arms.map((arm, ai) => {
      const lo = Math.min(arm.outer, arm.coreEdge);
      const hi = Math.max(arm.outer, arm.coreEdge);
      let hull = frontage(a.pieces, lo, hi);
      if (!hull) {
        // A wrap-only unit: its own band piece continues the arm — the
        // corridor runs to the arm's end and the door sits on that seam.
        if (wrapPieceOn(a.pieces, arm)) {
          const at = arm.outer;
          return { ai, contact: { idx, dNear: hi - lo, hull: [at, at] as [number, number], viaWrap: true } };
        }
        // A far-band unit entirely past the arm's end, under the wrap unit's
        // band piece: the arm will be extended over that piece to reach it.
        hull = frontage(
          a.pieces.filter((p) => p.seg === "top"),
          arm.side === "left" ? fragment.uLo : hi,
          arm.side === "left" ? lo : fragment.uHi,
        );
        if (!hull) return null;
      }
      const dNear = arm.side === "left" ? hi - hull[1] : hull[0] - lo;
      return { ai, contact: { idx, dNear, hull, viaWrap: false } };
    });
    const best = options
      .filter((o): o is NonNullable<typeof o> => o !== null)
      .sort((x, y) => x.contact.dNear - y.contact.dNear)[0];
    if (best) contactsPerArm[best.ai].push(best.contact);
  });

  /** Which side of the band a unit's frontage over [o0, o1] is on: the far band ("top") or the core-side band. */
  const frontSide = (pieces: Piece[], o0: number, o1: number): "far" | "near" => {
    const over = (p: Piece) => Math.min(p.u1, o1) - Math.max(p.u0, o0) > EPS;
    if (fragment.middle) {
      // An end unit borders the middle corridor on both sides: the door goes on the side with more of the stretch.
      const len = (far: boolean) =>
        pieces
          .filter((p) => p.kind !== "corridor-wrap" && (p.seg === "top") === far)
          .reduce((s, p) => s + Math.max(0, Math.min(p.u1, o1) - Math.max(p.u0, o0)), 0);
      return len(true) >= len(false) ? "far" : "near";
    }
    return pieces.some((p) => p.seg === "top" && over(p)) ? "far" : "near";
  };

  fragment.arms.forEach((arm, ai) => {
    let lo = Math.min(arm.outer, arm.coreEdge);
    let hi = Math.max(arm.outer, arm.coreEdge);
    const contacts = contactsPerArm[ai];

    // An apartment whose frontage continues past the arm's end (over the
    // wrap unit's band piece) may still be short of CORRIDOR_EDGE there. The
    // corridor then borrows whole cells of that band piece from the wrap
    // unit, so the edge apartment gets its full entrance edge.
    let extend = 0;
    for (const c of contacts) {
      if (c.viaWrap) continue;
      const need = c.dNear + CORRIDOR_EDGE - (hi - lo);
      if (need <= EPS) continue;
      const full = frontage(assigned[c.idx].pieces, fragment.uLo, fragment.uHi);
      if (!full) continue;
      const beyond = arm.side === "left" ? lo - full[0] : full[1] - hi;
      if (wrapPieceOn(assigned[c.idx].pieces, arm)) continue; // its own piece is its entrance zone
      extend = Math.max(extend, Math.min(need, beyond));
    }
    extend = Math.ceil(extend / S - EPS) * S;
    if (extend > EPS) {
      const take: [number, number] = arm.side === "left" ? [lo - extend, lo] : [hi, hi + extend];
      assigned.forEach((a) => {
        const wp = wrapPieceOn(a.pieces, arm);
        if (!wp) return;
        const o0 = Math.max(wp.u0, take[0]);
        const o1 = Math.min(wp.u1, take[1]);
        if (o1 - o0 <= EPS) return;
        const cut = safeIntersection(wp.poly, [rectPoly(frame, o0, o1, cv0, cv1)]);
        const cutArea = multiPolyArea(cut);
        wp.poly = safeDifference(wp.poly, cut);
        wp.area -= cutArea;
        a.area -= cutArea;
        if (arm.side === "left") wp.u1 = o0;
        else wp.u0 = o1;
      });
      if (arm.side === "left") lo -= extend;
      else hi += extend;
      for (const c of contacts) {
        if (c.viaWrap) {
          c.hull = arm.side === "left" ? [lo, lo] : [hi, hi];
          c.dNear = hi - lo;
        } else {
          c.hull = frontage(assigned[c.idx].pieces, lo, hi) ?? c.hull;
        }
      }
    }
    const armLen = hi - lo;
    /** Distance from the core flank, outward along the arm. */
    const dist = (u: number) => (arm.side === "left" ? hi - u : u - lo);

    // Reach: far enough that every needy apartment has CORRIDOR_EDGE of
    // frontage (or all it has, when its frontage is shorter), in whole cells.
    let reach = 0;
    for (const c of contacts) {
      const far = arm.side === "left" ? dist(c.hull[0]) : dist(c.hull[1]);
      reach = Math.max(reach, Math.min(far, c.dNear + CORRIDOR_EDGE));
    }
    reach = Math.min(armLen, Math.ceil(reach / S - EPS) * S);
    if (inner(arm)) reach = armLen;

    let grabbed = -1;
    const stub: [number, number] = arm.side === "left" ? [hi - reach, hi] : [lo, lo + reach];
    // Under a middle corridor no apartment swallows a stub: the corridor stays whole and the apartments rectangular.
    if (reach > EPS && contacts.length === 1 && contacts[0].dNear <= EPS && reach <= MAX_GRAB_CELLS * S + EPS && !fragment.middle) {
      // One apartment, flush with the core: it swallows the stub and opens onto the flank.
      grabbed = contacts[0].idx;
      graft(grabbed, stub[0], stub[1]);
      reach = 0;
    } else if (reach > EPS) {
      const kept = safeIntersection(unitSpace, [rectPoly(frame, stub[0], stub[1], cv0, cv1)]);
      if (kept.length > 0) keptPolys.push(kept);
      for (const c of contacts) {
        if (c.viaWrap) {
          const at = arm.side === "left" ? lo : hi;
          doors.set(c.idx, doorAlongV(at, cv0, cv1, arm.side === "left" ? "u-" : "u+"));
          continue;
        }
        // Door on the first CORRIDOR_EDGE of frontage counted from the core.
        const o: [number, number] =
          arm.side === "left"
            ? [Math.max(c.hull[0], c.hull[1] - CORRIDOR_EDGE, stub[0]), Math.min(c.hull[1], stub[1])]
            : [Math.max(c.hull[0], stub[0]), Math.min(c.hull[1], c.hull[0] + CORRIDOR_EDGE, stub[1])];
        if (o[1] - o[0] < EPS) continue;
        if (o[1] - o[0] < CORRIDOR_EDGE - EPS && !wrapPieceOn(assigned[c.idx].pieces, arm)) shortFront.add(c.idx);
        doors.set(
          c.idx,
          frontSide(assigned[c.idx].pieces, o[0], o[1]) === "far" ? doorAlongU(o[0], o[1], cv0, "v-") : doorAlongU(o[0], o[1], cv1, "v+"),
        );
      }
    }

    // Surplus: the stretch beyond what access needs.
    const surplus: [number, number] = arm.side === "left" ? [lo, hi - reach] : [lo + reach, hi];
    if (surplus[1] - surplus[0] < EPS) return;

    // A surplus too slim to be a room edge never stays corridor — the
    // corridor ends at the last door. It joins the apartment that swallowed
    // the stub, else the wrap unit whose band piece it extends (flush, no
    // tooth), else whoever flanks it.
    if (surplus[1] - surplus[0] < MIN_ABSORB_WIDTH - EPS) {
      let host = grabbed;
      if (host < 0) host = assigned.findIndex((a) => wrapPieceOn(a.pieces, arm) !== undefined);
      if (host < 0) {
        const flank = (predicate: (p: Piece) => boolean) =>
          assigned.findIndex((a) => a.pieces.some((p) => predicate(p) && Math.min(p.u1, surplus[1]) - Math.max(p.u0, surplus[0]) > EPS));
        const above = flank((p) => p.seg === "top");
        const below = flank((p) => p.seg !== "top" && p.kind !== "corridor-wrap");
        // Under a middle corridor the far-band unit stays a rectangle: the core side (the end unit) takes it.
        host =
          above >= 0 && below >= 0
            ? fragment.middle
              ? below
              : assigned[above].area >= assigned[below].area
                ? above
                : below
            : Math.max(above, below);
      }
      if (host >= 0) {
        graft(host, surplus[0], surplus[1]);
      } else {
        const slim = safeIntersection(unitSpace, [rectPoly(frame, surplus[0], surplus[1], cv0, cv1)]);
        if (slim.length > 0) keptPolys.push(slim);
      }
      return;
    }

    // Cut the surplus where the flanking owner (above or below the band)
    // changes, so every stretch has one owner on each side, then give each
    // stretch whole to one of them. Rules, in order: the outline stays
    // straightest (stretch ends that line up with an edge the host already
    // has cost nothing), the shallower band gets it, the previous stretch's
    // owner continues, then the bigger apartment. Overshooting a maximum is
    // only a soft cost — a tooth on someone's outline is worse.
    const ownerAt = (u: number, side: "above" | "below") => {
      const mid = u + S / 2;
      return assigned.findIndex((a) =>
        a.pieces.some(
          (q) =>
            (side === "above" ? q.seg === "top" : q.seg === "bl" || q.seg === "br" || q.kind === "wrap") &&
            q.u0 <= mid + EPS &&
            mid <= q.u1 - EPS,
        ),
      );
    };
    const stops: number[] = [surplus[0]];
    for (let u = surplus[0] + S; u < surplus[1] - EPS; u += S) {
      if (ownerAt(u, "above") !== ownerAt(u - S, "above") || ownerAt(u, "below") !== ownerAt(u - S, "below")) stops.push(u);
    }
    stops.push(surplus[1]);
    // Walk from the core outward so continuity follows the stub's owner. A
    // middle corridor has no stub owner: walk in from the floor's end, so the
    // end unit that owns the outermost stretch takes the rest whole.
    const order =
      (arm.side === "left") !== fragment.middle ? [...Array(stops.length - 1).keys()].reverse() : [...Array(stops.length - 1).keys()];
    const farDepth = cv0 - frame.V0;
    const nearDepth = frame.V1 - cv1;
    const preferBelow = nearDepth <= farDepth;

    let prevTarget = grabbed;
    for (const si of order) {
      const s0 = stops[si];
      const s1 = stops[si + 1];
      if (s1 - s0 < EPS) continue;
      const above = ownerAt(s0, "above");
      const below = ownerAt(s0, "below");

      const area = multiPolyArea(safeIntersection(unitSpace, [rectPoly(frame, s0, s1, cv0, cv1)]));
      if (area < EPS) continue;

      let target = -1;
      if (above >= 0 && above === below) {
        target = above; // the unit's own column — filling it straightens its outline
      } else if (above >= 0 || below >= 0) {
        /**
         * Corners the stretch adds to the host's outline: 0 when it continues
         * the outline flush, 2 for a step, 4 for a tooth in a straight edge.
         * Measured on the real polygons — ends that line up with some edge
         * the host has elsewhere do not make a bump any less of a bump.
         */
        const cornersAdded = (idx: number) => {
          const own = [...assigned[idx].pieces.map((q) => q.poly), ...(extras.get(idx) ?? []).map((q) => [q] as MultiPoly)];
          const before = safeUnion(own);
          const after = safeUnion([...own, safeIntersection(unitSpace, [rectPoly(frame, s0, s1, cv0, cv1)])]);
          return Math.max(0, cornerCount(after) - cornerCount(before));
        };
        const key = (idx: number, side: "above" | "below") => {
          const over = assigned[idx].area + (extraArea.get(idx) ?? 0) + area > assigned[idx].unit.max * 1.1 ? 1 : 0;
          const band = (side === "below") === preferBelow ? 0 : 1;
          return cornersAdded(idx) * 50 + band * 10 + over * 5 + (idx === prevTarget ? -2 : 0) - Math.min(1, assigned[idx].area / 1000);
        };
        const options = [above >= 0 ? { idx: above, k: key(above, "above") } : null, below >= 0 ? { idx: below, k: key(below, "below") } : null].filter(
          (o): o is { idx: number; k: number } => o !== null,
        );
        options.sort((x, y) => x.k - y.k);
        target = options[0].idx;
      }
      if (target === -1) {
        const piece = safeIntersection(unitSpace, [rectPoly(frame, s0, s1, cv0, cv1)]);
        keptPolys.push(piece); // nothing flanks it — stays circulation
        continue;
      }
      prevTarget = target;
      graft(target, s0, s1);
    }
  });

  // Doors straight from the core: on the inner face, or on the flank inside
  // the band for units whose own band piece, the stub or a graft reaches the flank.
  assigned.forEach((a, idx) => {
    if (doors.has(idx)) return;
    for (const p of a.pieces) {
      if (p.kind !== "corridor-wrap") continue;
      if (Math.abs(p.u1 - fragment.coreULo) < EPS) {
        doors.set(idx, doorAlongV(fragment.coreULo, cv0, cv1, "u-"));
        return;
      }
      if (Math.abs(p.u0 - fragment.coreUHi) < EPS) {
        doors.set(idx, doorAlongV(fragment.coreUHi, cv0, cv1, "u+"));
        return;
      }
    }
    const top = topOverlap(a.pieces);
    if (top) {
      doors.set(idx, doorAlongU(top[0], top[1], cv0, "v-"));
      return;
    }
    for (const [s0, s1] of grafted.get(idx) ?? []) {
      if (Math.abs(s1 - fragment.coreULo) < EPS) {
        doors.set(idx, doorAlongV(fragment.coreULo, cv0, cv1, "u-"));
        return;
      }
      if (Math.abs(s0 - fragment.coreUHi) < EPS) {
        doors.set(idx, doorAlongV(fragment.coreUHi, cv0, cv1, "u+"));
        return;
      }
    }
  });

  // Middle corridor: a far-band unit that reaches over the neighbouring core
  // (the far splits) and has no full entrance edge on this fragment's
  // corridor opens onto the neighbour's stretch, which always stays corridor.
  if (fragment.middle) {
    const foreign: ["left" | "right", number, number][] = [];
    if (fragment.farLo < fragment.uLo - EPS) foreign.push(["left", fragment.farLo, fragment.uLo]);
    if (fragment.farHi > fragment.uHi + EPS) foreign.push(["right", fragment.uHi, fragment.farHi]);
    assigned.forEach((a, idx) => {
      if (doors.has(idx) && !shortFront.has(idx)) return;
      for (const [side, f0, f1] of foreign) {
        const hull = frontage(a.pieces.filter((p) => p.seg === "top"), f0, f1);
        if (!hull || hull[1] - hull[0] < CORRIDOR_EDGE - EPS) continue;
        // The stretch nearest the fragment's own corridor.
        const o: [number, number] = side === "left" ? [hull[1] - CORRIDOR_EDGE, hull[1]] : [hull[0], hull[0] + CORRIDOR_EDGE];
        doors.set(idx, doorAlongU(o[0], o[1], cv0, "v-"));
        shortFront.delete(idx);
        return;
      }
    });
  }

  return { corridor: safeUnion(keptPolys), extras, extraArea, doors, shortFront };
}

/** Widths of the contiguous runs a unit's room pieces form in each band (far band vs core-side band). */
function runWidths(pieces: Piece[]): number[] {
  const out: number[] = [];
  for (const band of ["far", "near"] as const) {
    const ps = pieces
      .filter((p) => (band === "far" ? p.seg === "top" : p.seg !== "top"))
      .sort((x, y) => x.u0 - y.u0);
    let lo = NaN;
    let hi = NaN;
    for (const p of ps) {
      if (Number.isNaN(lo) || p.u0 > hi + EPS) {
        if (!Number.isNaN(lo)) out.push(hi - lo);
        lo = p.u0;
        hi = p.u1;
      } else hi = Math.max(hi, p.u1);
    }
    if (!Number.isNaN(lo)) out.push(hi - lo);
  }
  return out;
}

// ─── Unit ordering & consumption ──────────────────────────────────────────────

/**
 * Order a fragment's units for the loop. The units split into two area-balanced
 * wings (one per side of the core, matching the combinations preview).
 *
 * The loop's first unit starts at the core's bottom-left flank and runs
 * OUTWARD — its footprint reaches the fragment end and wraps the corner. So
 * the left wing goes biggest-first (the big unit takes the corner), stepping
 * down toward the middle of the upper band; the right wing mirrors, growing
 * back so its biggest CLOSES the loop, running from the right corner back to
 * the core. Small units end up mid-loop: the top middle, opposite the core.
 *
 * `outer` says which fragment end is a floor edge — the wing with the biggest
 * unit faces it. This is the same sequence the combinations preview shows.
 */
function orderForLoop(units: ComboUnit[], outer: "left" | "right" | "interior"): ComboUnit[] {
  if (units.length <= 1) return [...units];
  let [a, b] = balancedHalves(units);
  // balancedHalves puts the fragment's largest unit in `a`.
  if (outer === "right") [a, b] = [b, a];
  return [...a.sort((x, y) => y.area - x.area), ...b.sort((x, y) => x.area - y.area)];
}

/**
 * Legal apartment boundaries: at a segment change, or ≥ MIN_RUN_STRIPS into a
 * strip segment from either segment end — no run narrower than 3.125 m.
 */
function allowedBreaks(loop: Piece[]): number[] {
  const n = loop.length;
  const segStart = new Array<number>(n);
  const segEnd = new Array<number>(n);
  for (let i = 0; i < n; i++) segStart[i] = i > 0 && loop[i].seg === loop[i - 1].seg ? segStart[i - 1] : i;
  for (let i = n - 1; i >= 0; i--) segEnd[i] = i < n - 1 && loop[i].seg === loop[i + 1].seg ? segEnd[i + 1] : i;

  const out: number[] = [];
  for (let i = 1; i < n; i++) {
    const a = loop[i - 1];
    const b = loop[i];
    if (a.seg !== b.seg) {
      out.push(i);
      continue;
    }
    if (a.kind !== "strip" || b.kind !== "strip") continue; // never split a wrap
    const fromStart = i - segStart[i];
    const toEnd = segEnd[i] - i + 1;
    if (fromStart >= MIN_RUN_STRIPS && toEnd >= MIN_RUN_STRIPS) out.push(i);
  }
  return out;
}

/**
 * Cut the loop at legal boundaries so each unit's share lands as close to its
 * (area-scaled) target as possible — but never below the unit's own band
 * minimum. A cut is only valid when the slice it closes reaches that unit's
 * minimum AND the loop's tail can still cover the minimums of every unit
 * after it. Consecutive breaks inside the same strip segment stay
 * ≥ MIN_RUN_STRIPS apart. Units that cannot get a legal slice of their own
 * are returned in `unplaced`; `minInfeasible` reports a fragment that simply
 * cannot afford all minimums.
 */
/**
 * Cost per metre of corridor an apartment forces: a far-band unit whose
 * frontage starts past the core's flank needs the corridor to run out to it.
 * In m² of area error per metre — a boundary flush with the flank is worth a
 * few m² of drift on the units either side.
 */
const REACH_PENALTY = 6;

/**
 * Loop positions where consecutive pieces do not touch: under a middle
 * corridor a fragment end between two cores has no wrap, so the far band and
 * the core-side band meet there only across the corridor. A slice never spans
 * one (an apartment in two pieces); GAP_PENALTY makes that the last resort.
 */
function loopGaps(loop: Piece[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < loop.length; i++) {
    const a = loop[i - 1];
    const b = loop[i];
    if (a.kind === "strip" && b.kind === "strip" && (a.seg === "top") !== (b.seg === "top")) out.push(i);
  }
  return out;
}
const GAP_PENALTY = 1e5;

function consumeLoop(
  loop: Piece[],
  units: ComboUnit[],
  loopArea: number,
  core: { uLo: number; uHi: number },
  /** The contour's outer lines: a slice is judged on the facade rule against them (frontage.ts). */
  frame?: { U0: number; U1: number; V0: number; V1: number },
  /** Positions no slice may span (loopGaps); none outside a middle corridor. */
  gaps: number[] = [],
): {
  assigned: { unit: ComboUnit; pieces: Piece[]; area: number }[];
  unplaced: ComboUnit[];
  minInfeasible: boolean;
} {
  if (units.length === 0) return { assigned: [], unplaced: [], minInfeasible: false };

  const prefix = [0];
  for (const p of loop) prefix.push(prefix[prefix.length - 1] + p.area);

  const candidates = allowedBreaks(loop);
  const usable = Math.min(units.length, candidates.length + 1);
  const placedUnits = units.slice(0, usable);
  const unplaced = units.slice(usable);

  const targetSum = placedUnits.reduce((s, u) => s + u.area, 0);
  const scale = targetSum > EPS ? loopArea / targetSum : 1;

  /** Breaks must keep ≥ MIN_RUN_STRIPS apart when both fall in one strip segment. */
  const compatible = (prev: number, next: number) => {
    if (prev === 0) return true;
    const sameSeg = loop[prev].seg === loop[next - 1].seg && loop[prev - 1].seg === loop[prev].seg;
    return !sameSeg || next - prev >= MIN_RUN_STRIPS;
  };

  // Slice cost for unit k spanning loop positions a…b: distance from its
  // scaled target, plus a heavy penalty for dipping under its band minimum.
  // The DP below then finds the globally best legal cutting — a greedy scan
  // can satisfy an early minimum in a way that makes a later one impossible.
  const BELOW_MIN_PENALTY = 1000;
  /** Overall width (bounding box along u) of the pieces a…b, in modules. */
  const spanModules = (a: number, b: number) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = a; i < b; i++) {
      lo = Math.min(lo, loop[i].u0);
      hi = Math.max(hi, loop[i].u1);
    }
    return (hi - lo) / S;
  };
  /** Reaches both facades: a wrap piece, or pieces from the far band and the core-side band. */
  const doubleAspect = (a: number, b: number) => {
    let top = false;
    let bottom = false;
    for (let i = a; i < b; i++) {
      if (loop[i].kind === "wrap") return true;
      if (loop[i].seg === "top") top = true;
      else if (loop[i].seg === "bl" || loop[i].seg === "br") bottom = true;
    }
    return top && bottom;
  };
  /**
   * Corridor a far-band-only slice forces: the gap between the core's flank
   * and the slice's near edge (0 when it overlaps the core — it gets a door
   * on the core face — or reaches the corridor wrap at the fragment end).
   */
  const reach = (a: number, b: number) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = a; i < b; i++) {
      if (loop[i].seg !== "top") return 0;
      lo = Math.min(lo, loop[i].u0);
      hi = Math.max(hi, loop[i].u1);
    }
    if (hi <= core.uLo + EPS) return core.uLo - hi;
    if (lo >= core.uHi - EPS) return lo - core.uHi;
    return 0;
  };
  /**
   * Squares of facade the slice a…b lacks for unit k's rooms (frontage.ts).
   * The loop is made of runs of pieces in one segment and one v-band; within
   * a run the pieces step monotonically along u, so the slice's part of each
   * run is one rectangle spanned by its first and last piece.
   */
  const groups: { start: number; end: number }[] = [];
  loop.forEach((p, i) => {
    const g = groups[groups.length - 1];
    if (g && loop[g.start].seg === p.seg && Math.abs(loop[g.start].v0 - p.v0) < EPS) g.end = i + 1;
    else groups.push({ start: i, end: i + 1 });
  });
  const facadeMemo = new Map<string, number>();
  const facadeShort = (k: number, a: number, b: number) => {
    if (!frame) return 0;
    const key = `${placedUnits[k].name}:${a}:${b}`;
    let short = facadeMemo.get(key);
    if (short === undefined) {
      const rects = groups
        .filter((g) => g.start < b && g.end > a)
        .map((g) => {
          const p = loop[Math.max(a, g.start)];
          const q = loop[Math.min(b, g.end) - 1];
          return { u0: Math.min(p.u0, q.u0), u1: Math.max(p.u1, q.u1), v0: p.v0, v1: p.v1 };
        });
      short = frontageShortfall(placedUnits[k].name, rectsFrontage(rects, frame));
      facadeMemo.set(key, short);
    }
    return short;
  };
  const sliceCost = (k: number, a: number, b: number) => {
    const slice = prefix[b] - prefix[a];
    const shortfall = Math.max(0, placedUnits[k].min - slice);
    // A double-aspect slice narrower than MIN_SPAN_STRIPS overall is a
    // corridor-like slab — as bad as missing its band minimum by that many
    // metres. A one-band slice only needs the part width.
    const need = doubleAspect(a, b) ? MIN_SPAN_STRIPS : MIN_RUN_STRIPS;
    const narrow = Math.max(0, need - spanModules(a, b) + EPS) * S;
    // A facade short of its rooms counts like a part that many squares too narrow.
    const facade = facadeShort(k, a, b) * S;
    return Math.abs(slice - placedUnits[k].area * scale) + BELOW_MIN_PENALTY * (shortfall + narrow + facade) + REACH_PENALTY * reach(a, b);
  };

  /** sliceCost, plus GAP_PENALTY for a slice that spans a gap in the loop. */
  const costOf =
    gaps.length === 0
      ? sliceCost
      : (k: number, a: number, b: number) => sliceCost(k, a, b) + (gaps.some((g) => g > a && g < b) ? GAP_PENALTY : 0);

  const K = placedUnits.length - 1; // cuts to choose
  const C = candidates.length;
  const n = loop.length;
  const breaks: number[] = [];
  let minInfeasible = false;

  if (K > 0) {
    // dp[k][j]: best cost of slicing units 0…k with cut k landing at candidates[j].
    const INF = Number.POSITIVE_INFINITY;
    const dp = Array.from({ length: K }, () => new Float64Array(C).fill(INF));
    const parent = Array.from({ length: K }, () => new Int32Array(C).fill(-1));

    for (let j = 0; j < C; j++) dp[0][j] = costOf(0, 0, candidates[j]);
    for (let k = 1; k < K; k++) {
      for (let j = k; j < C; j++) {
        for (let i = k - 1; i < j; i++) {
          if (dp[k - 1][i] === INF || !compatible(candidates[i], candidates[j])) continue;
          const cost = dp[k - 1][i] + costOf(k, candidates[i], candidates[j]);
          if (cost < dp[k][j]) {
            dp[k][j] = cost;
            parent[k][j] = i;
          }
        }
      }
    }

    // Close with the last unit sweeping to the loop's end.
    let bestJ = -1;
    let bestCost = INF;
    for (let j = K - 1; j < C; j++) {
      if (dp[K - 1][j] === INF) continue;
      const cost = dp[K - 1][j] + costOf(K, candidates[j], n);
      if (cost < bestCost) {
        bestCost = cost;
        bestJ = j;
      }
    }

    if (bestJ >= 0) {
      let j = bestJ;
      for (let k = K - 1; k >= 0; k--) {
        breaks.unshift(candidates[j]);
        j = parent[k][j];
      }
      // Below-minimum only when even the optimal cutting could not avoid it.
      let a = 0;
      [...breaks, n].forEach((b, k) => {
        if (prefix[b] - prefix[a] < placedUnits[k].min - 0.01) minInfeasible = true;
        a = b;
      });
    }
  }

  const bounds = [0, ...breaks, loop.length];
  const assigned: { unit: ComboUnit; pieces: Piece[]; area: number }[] = [];
  for (let k = 0; k < bounds.length - 1 && k < placedUnits.length; k++) {
    // The final slice sweeps to the loop's end even if earlier cuts ran out.
    const end = k === placedUnits.length - 1 ? loop.length : bounds[k + 1];
    const pieces = loop.slice(bounds[k], end);
    assigned.push({ unit: placedUnits[k], pieces, area: pieces.reduce((s, p) => s + p.area, 0) });
  }
  if (assigned.length < placedUnits.length) unplaced.push(...placedUnits.slice(assigned.length));

  return { assigned, unplaced, minInfeasible };
}

// ─── The solver ───────────────────────────────────────────────────────────────

export type PlacementResult = {
  floors: FloorLayout[];
  axis: "x" | "y";
  fragmentCount: number;
  /** Circulation corridor per floor, m². */
  corridorArea: number;
  warnings: string[];
  unplaced: number;
  /** Set by the corridor-refinement wrapper: how many placement passes ran. */
  passes?: number;
  /** Support columns: which floors' walls stand on which, after snapping (assembled buildings only). */
  supports?: { hitOnFloor: string[][]; awkward: string[]; served: string[]; unserved: string[]; moved: number; swapped: number };
};

export function solvePlacement({
  contours,
  cores,
  program,
  combination,
  coreStrategy,
}: {
  contours: Shape[];
  cores: Shape[];
  program: Program;
  combination: Combination | null;
  coreStrategy: CoreStrategy;
}): PlacementResult {
  const warnings: string[] = [];
  const empty: PlacementResult = { floors: [], axis: "x", fragmentCount: 0, corridorArea: 0, warnings, unplaced: 0 };

  if (contours.length === 0) {
    warnings.push("Draw a building contour first.");
    return empty;
  }
  if (cores.length === 0) {
    warnings.push("Place at least one core — the stripe loop wraps around cores.");
    return empty;
  }
  if (!combination || combination.floors.length === 0) {
    warnings.push("No combination selected — check the mix and the Combinations step.");
    return empty;
  }
  // The brief is net; the plan is wall-to-wall. Work in geometric terms.
  const grossCombination = grossUpCombination(combination);

  // Flat cores carry a corridor strip along their entry edge; core + strip is
  // one obstacle whose faces doors may open onto, and the strip is circulation.
  const drawnCores = cores;
  cores = drawnCores.map((c) => coreObstacle(c, contours, program));
  const fixedCorridors: MultiPoly = drawnCores
    .map((c) => coreAccessStrip(c, contours, program))
    .filter((p): p is Point2D[] => !!p)
    .map((p) => [toRing(p)]);

  let unitSpace = baseUnitSpace(contours, cores);

  const floorPoints = contours.flatMap((c) => c.points);
  const frame = makeFrame(
    floorPoints,
    cores.flatMap((c) => c.points),
  );

  // One fragment per core, split midway between neighbouring cores (snapped to grid).
  const coreBoxes = cores
    .map((core) => {
      const us = core.points.map((p) => uOf(frame, p));
      const vs = core.points.map((p) => vOf(frame, p));
      return { id: core.id, uLo: Math.min(...us), uHi: Math.max(...us), vTop: Math.min(...vs), vBottom: Math.max(...vs) };
    })
    .sort((a, b) => a.uLo - b.uLo);

  // A floating core's shadow — the pocket between it and the facade the cores
  // sit on — is dead area: no apartment can reach it. Carve it out of the
  // usable space so no accounting or split sees it.
  const shadows = shadowPolys(frame, unitSpace, coreBoxes);
  if (shadows.length > 0) {
    try {
      unitSpace = polygonClipping.difference(unitSpace, safeUnion(shadows)) as MultiPoly;
    } catch {
      /* keep the un-carved space */
    }
  }

  /** Usable area with u below `s` — monotone in s, so splits can be bisected. */
  const usableAreaUpTo = (s: number) =>
    multiPolyArea(safeIntersection(unitSpace, [rectPoly(frame, frame.U0 - 1, s, frame.V0 - 1, frame.V1 + 1)]));
  const totalUsable = usableAreaUpTo(frame.U1 + 1);

  /**
   * Split-lines between neighbouring cores, positioned so every fragment's
   * usable area matches the demand of the apartments assigned to it — a
   * fragment squeezed between two cores otherwise stays too small for its
   * units' band minimums. Snapped to the grid, clamped to the gap between the
   * cores. With no demand given, splits fall back to the geometric midpoints.
   */
  const computeSplits = (demands: number[] | null): number[] => {
    const splits: number[] = [frame.U0];
    const totalDemand = demands ? demands.reduce((s, d) => s + d, 0) : 0;
    let cumDemand = 0;
    for (let i = 0; i < coreBoxes.length - 1; i++) {
      const gapLo = coreBoxes[i].uHi;
      const gapHi = coreBoxes[i + 1].uLo;
      let split = (gapLo + gapHi) / 2;
      if (demands && totalDemand > EPS) {
        cumDemand += demands[i];
        const targetArea = totalUsable * (cumDemand / totalDemand);
        let lo = gapLo;
        let hi = gapHi;
        for (let it = 0; it < 24; it++) {
          const mid = (lo + hi) / 2;
          if (usableAreaUpTo(mid) < targetArea) lo = mid;
          else hi = mid;
        }
        split = (lo + hi) / 2;
      }
      split = Math.min(gapHi, Math.max(gapLo, Math.round(split / S) * S));
      // The runs the split leaves beside each core are apartment parts: none
      // at all, or at least MIN_RUN_STRIPS wide — never a 1–4 module leg.
      const minRun = MIN_RUN_STRIPS * S;
      const nearLo = split - gapLo;
      const nearHi = gapHi - split;
      if (nearLo > EPS && nearLo < minRun - EPS) split = nearLo < minRun / 2 ? gapLo : Math.min(gapHi, gapLo + minRun);
      if (nearHi > EPS && nearHi < minRun - EPS) split = nearHi < minRun / 2 ? gapHi : Math.max(gapLo, gapHi - minRun);
      if (split - gapLo > EPS && split - gapLo < minRun - EPS) split = gapLo; // gap too small for both
      split = Math.max(split, splits[splits.length - 1] + S);
      splits.push(split);
    }
    splits.push(frame.U1);
    return splits;
  };

  // Deep building: the corridor runs in front of the cores (middleCorridor.ts).
  const innerFace = Math.min(...coreBoxes.map((c) => c.vTop));
  const middleWidth = usesMiddleCorridor(Math.round(innerFace / S) * S - frame.V0) ? middleCorridorWidth(program) : 0;

  /**
   * Under a middle corridor the far band may change fragment elsewhere than
   * the core side does: anywhere from the one core's far flank to the
   * other's. The split between two cores alone can leave a fragment more (or
   * less) floor than its units can take, e.g. an end unit alone in its
   * fragment above its type's maximum. Where it does, the far split follows
   * the demand instead; elsewhere it stays with the split.
   */
  const computeFarSplits = (splits: number[], groups: ComboUnit[][]): number[] => {
    const farSplits = [...splits];
    if (middleWidth <= 0) return farSplits;
    const farTop = Math.round(innerFace / S) * S - middleWidth;
    const cLo = coreBoxes[0].uLo;
    const cHi = coreBoxes[coreBoxes.length - 1].uHi;
    const area = (u0: number, u1: number, v0: number, v1: number) =>
      u1 > u0 + EPS ? multiPolyArea(safeIntersection(unitSpace, [rectPoly(frame, u0, u1, v0, v1)])) : 0;
    /** Floor of fragment i with the far band [f0, f1]: both bands, and the corridor band beyond the cores (the end units take it). */
    const fragArea = (i: number, f0: number, f1: number) =>
      area(f0, f1, frame.V0, farTop) +
      area(splits[i], splits[i + 1], innerFace, frame.V1) +
      area(splits[i], Math.min(splits[i + 1], cLo), farTop, innerFace) +
      area(Math.max(splits[i], cHi), splits[i + 1], farTop, innerFace);
    const misfit = (i: number, a: number) => {
      const lo = groups[i].reduce((s, u) => s + u.min, 0);
      const hi = groups[i].reduce((s, u) => s + u.max, 0);
      return Math.max(0, lo - a, a - hi);
    };
    const demands = groups.map((g) => g.reduce((s, u) => s + u.area, 0));
    const totalDemand = demands.reduce((s, d) => s + d, 0);
    const scale = coreBoxes.reduce((s, _c, i) => s + fragArea(i, splits[i], splits[i + 1]), 0) / Math.max(EPS, totalDemand);
    for (let i = 0; i < coreBoxes.length - 1; i++) {
      if ((groups[i]?.length ?? 0) === 0 || (groups[i + 1]?.length ?? 0) === 0) continue;
      const last = i + 2 === coreBoxes.length;
      const cost = (f: number) => misfit(i, fragArea(i, farSplits[i], f)) + (last ? misfit(i + 1, fragArea(i + 1, f, frame.U1)) : 0);
      if (cost(splits[i + 1]) <= EPS) continue;
      const gLo = Math.max(Math.ceil(coreBoxes[i].uLo / S - EPS), Math.round(farSplits[i] / S) + 1);
      const gHi = Math.floor(coreBoxes[i + 1].uHi / S + EPS);
      let bestErr = Infinity;
      const minRun = MIN_RUN_STRIPS * S;
      const thin = (u: number, edge: number) => Math.abs(u - edge) > EPS && Math.abs(u - edge) < minRun - EPS;
      for (let g = gLo; g <= gHi; g++) {
        // No strip of far band narrower than a room left over a core's far flank.
        if (thin(g * S, Math.ceil(coreBoxes[i].uLo / S - EPS) * S) || thin(g * S, gHi * S)) continue;
        const err = 1000 * cost(g * S) + Math.abs(fragArea(i, farSplits[i], g * S) - demands[i] * scale);
        if (err < bestErr) {
          bestErr = err;
          farSplits[i + 1] = g * S;
        }
      }
    }
    return farSplits;
  };

  const buildFragments = (splits: number[], farSplits: number[] = splits) =>
    coreBoxes.map((core, i) =>
      buildFragmentGeometry(
        frame,
        unitSpace,
        i,
        core.id,
        splits[i],
        splits[i + 1],
        Math.max(core.uLo, splits[i]),
        Math.min(core.uHi, splits[i + 1]),
        core.vTop,
        Math.max(0.1, program.corridorWidth),
        middleWidth,
        farSplits[i],
        farSplits[i + 1],
      ),
    );

  // ─── Per floor: split units to cores, walk each fragment's loop ────────────
  const floors: FloorLayout[] = [];
  let corridorAreaTotal = 0;
  let unplaced = 0;
  let idCounter = 0;

  grossCombination.floors.forEach((floorCombo) => {
    const floorIndex = floorCombo.floor;
    // A prescribed recipe (variant space) fixes both grouping and order;
    // otherwise deal the floor's units to the cores by strategy.
    const prescribed = floorCombo.groups !== undefined && floorCombo.groups.length === cores.length;
    const groups = prescribed
      ? floorCombo.groups!
      : splitFloorToCores(floorCombo.units, cores.length, coreStrategy, floorIndex + 1);

    // This floor's split-lines follow its own demand — floors can differ.
    const demands = groups.map((g) => g.reduce((s, u) => s + u.area, 0));
    const splits = computeSplits(demands);
    const fragments = buildFragments(splits, computeFarSplits(splits, groups));

    const placed: PlacedUnit[] = [];
    /** Per placed unit, its band (geometric m²) — for the thin-part clean-up below. */
    const bands: { min: number; max: number }[] = [];
    const floorCorridors: Point2D[][] = multiPolyToPoints(fixedCorridors);
    let floorCorridorArea = multiPolyArea(fixedCorridors);

    fragments.forEach((fragment, fi) => {
      const group = groups[fi] ?? [];
      if (group.length === 0) return;
      if (fragment.loop.length === 0) {
        unplaced += group.length;
        warnings.push(`Floor ${floorIndex + 1}, core ${fi + 1}: no usable stripe loop.`);
        return;
      }
      const outer: "left" | "right" | "interior" =
        fi === 0 ? "left" : fi === fragments.length - 1 ? "right" : "interior";
      const ordered = prescribed ? [...group] : orderForLoop(group, outer);
      const { assigned, unplaced: leftOut, minInfeasible } = consumeLoop(
        fragment.loop,
        ordered,
        fragment.loopArea,
        { uLo: fragment.coreULo, uHi: fragment.coreUHi },
        frame,
        fragment.middle ? loopGaps(fragment.loop) : [],
      );
      if (minInfeasible) {
        warnings.push(
          `Floor ${floorIndex + 1}, core ${fi + 1}: too small to give every apartment its band minimum — ` +
            `some fall below (fewer or smaller types would fit better here).`,
        );
      }
      if (leftOut.length > 0) {
        unplaced += leftOut.length;
        warnings.push(
          `Floor ${floorIndex + 1}, core ${fi + 1}: ${leftOut.length} apartment(s) have no legal slice ` +
            `(every boundary must keep runs ≥ ${(MIN_RUN_STRIPS * S).toFixed(3)} m).`,
        );
      }

      // Post-processing: keep only the corridor that access needs, hand the
      // surplus stretches to the bigger flanking apartments.
      const { corridor, extras, extraArea, doors, shortFront } = absorbCorridor(frame, unitSpace, fragment, assigned);
      const toPt = (uu: number, vv: number): Point2D =>
        frame.axis === "x" ? { x: uu, y: vv * frame.vSign } : { x: vv * frame.vSign, y: uu };
      const inwardOf = (dir: Door["inward"]): Point2D => {
        const du = dir === "u+" ? 1 : dir === "u-" ? -1 : 0;
        const dv = dir === "v+" ? 1 : dir === "v-" ? -1 : 0;
        return frame.axis === "x" ? { x: du, y: dv * frame.vSign } : { x: dv * frame.vSign, y: du };
      };
      floorCorridors.push(...multiPolyToPoints(corridor));
      floorCorridorArea += multiPolyArea(corridor);

      assigned.forEach((a, idx) => {
        const extraPolys = extras.get(idx) ?? [];
        const area = a.area + (extraArea.get(idx) ?? 0);
        const merged = safeUnion([...a.pieces.map((p) => p.poly), ...extraPolys.map((p) => [p])]);
        const rings = multiPolyToPoints(merged);
        const wf = a.unit.wallFactor ?? 1;
        const violations: string[] = [];
        if (area < a.unit.min - bandSlack(a.unit.min)) violations.push(`below ${(a.unit.min / wf).toFixed(0)} m² net minimum`);
        if (area > a.unit.max + bandSlack(a.unit.max)) violations.push(`above ${(a.unit.max / wf).toFixed(0)} m² net maximum`);
        // Only when no other cutting exists does a slice span a gap in the loop.
        if (fragment.middle && merged.length > 1) violations.push("in two pieces across the corridor");
        const rooms = a.pieces.filter((p) => p.kind !== "corridor-wrap");
        const runs = runWidths(rooms);
        if (runs.some((w) => w < MIN_RUN_STRIPS * S - EPS)) violations.push(`a part narrower than ${(MIN_RUN_STRIPS * S).toFixed(3)} m`);
        else {
          const twoSided = rooms.some((p) => p.kind === "wrap") || (rooms.some((p) => p.seg === "top") && rooms.some((p) => p.seg === "bl" || p.seg === "br"));
          const needSpan = (twoSided ? MIN_SPAN_STRIPS : MIN_RUN_STRIPS) * S;
          if (rooms.length > 0 && Math.max(...rooms.map((p) => p.u1)) - Math.min(...rooms.map((p) => p.u0)) < needSpan - EPS)
            violations.push(`narrower than ${needSpan.toFixed(3)} m overall`);
        }
        const door = doors.get(idx);
        if (!door) violations.push("no entrance from a core");
        else if (shortFront.has(idx)) violations.push(`entrance edge shorter than ${CORRIDOR_EDGE.toFixed(3)} m`);
        const entrance = door
          ? { a: toPt(door.u0, door.v0), b: toPt(door.u1, door.v1), inward: inwardOf(door.inward) }
          : undefined;

        placed.push({
          id: `f${floorIndex}-${idCounter++}`,
          typeId: a.unit.typeId,
          typeName: a.unit.name,
          color: a.unit.color,
          // Reported net of walls — what the brief and the label talk about.
          area: area / wf,
          targetArea: a.unit.area / wf,
          briefArea: a.unit.area / wf,
          geometricArea: area,
          rings,
          centroid: ringsCentroid(rings),
          fragmentIndex: fragment.index,
          coreIds: [fragment.coreId],
          onEdge: a.pieces.some((p) => p.u0 <= fragment.uLo + EPS || p.u1 >= fragment.uHi - EPS),
          violations,
          entrance,
        });
        bands.push({ min: a.unit.min, max: a.unit.max });
      });
    });

    // Thin parts (a leg into a bay of the outline, a strip beside a step)
    // go to or take from a neighbour so the wall stays straight
    // (freeform.ts handOverThinParts): never a front door's piece, never a
    // piece on the corridor, never out of a band.
    const shapes: (MultiPoly | null)[] = placed.map((u) => (u.rings.length ? (u.rings.map((r) => [toRing(r)]) as MultiPoly) : null));
    const before = shapes.map((sh) => (sh ? multiPolyArea(sh) : 0));
    const corridorMP = floorCorridors.map((r) => [toRing(r)]) as MultiPoly;
    const geoOf = (k: number, polyArea: number) => placed[k].geometricArea + polyArea - before[k];
    const moves = handOverThinParts(shapes, (from, to, region, fromArea, toArea) => {
      for (const k of [from, to]) {
        const e = placed[k].entrance;
        if (!e) continue;
        const m = { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
        const pp = region.flatMap((poly) => poly[0] ?? []);
        if (
          m.x >= Math.min(...pp.map((q) => q[0])) - EPS &&
          m.x <= Math.max(...pp.map((q) => q[0])) + EPS &&
          m.y >= Math.min(...pp.map((q) => q[1])) - EPS &&
          m.y <= Math.max(...pp.map((q) => q[1])) + EPS
        )
          return false;
      }
      if (corridorMP.length > 0 && sharedLength(region, corridorMP) > EPS) return false;
      const inBand = (k: number, a: number) => a >= bands[k].min - bandSlack(bands[k].min) - EPS && a <= bands[k].max + bandSlack(bands[k].max) + EPS;
      return inBand(from, geoOf(from, fromArea)) && inBand(to, geoOf(to, toArea));
    });
    if (moves > 0) {
      shapes.forEach((sh, k) => {
        if (!sh) return;
        const polyArea = multiPolyArea(sh);
        if (Math.abs(polyArea - before[k]) < 1e-9) return;
        const u = placed[k];
        const wf = u.area > EPS ? u.geometricArea / u.area : 1;
        const geo = geoOf(k, polyArea);
        const rings = multiPolyToPoints(sh);
        const violations = u.violations.filter((v) => !/net minimum|net maximum/.test(v));
        if (geo < bands[k].min - bandSlack(bands[k].min)) violations.push(`below ${(bands[k].min / wf).toFixed(0)} m² net minimum`);
        if (geo > bands[k].max + bandSlack(bands[k].max)) violations.push(`above ${(bands[k].max / wf).toFixed(0)} m² net maximum`);
        placed[k] = { ...u, rings, geometricArea: geo, area: geo / wf, centroid: ringsCentroid(rings), violations };
      });
    }

    corridorAreaTotal += floorCorridorArea;
    floors.push({
      floor: floorIndex,
      units: placed,
      placedArea: placed.reduce((s, u) => s + u.area, 0),
      leftoverArea: 0,
      corridors: floorCorridors,
      corridorArea: floorCorridorArea,
    });
  });

  if (unplaced > 0) warnings.push(`${unplaced} apartment(s) could not be placed.`);

  return {
    floors,
    axis: frame.axis,
    fragmentCount: coreBoxes.length,
    corridorArea: floors.length > 0 ? corridorAreaTotal / floors.length : 0,
    warnings: [...new Set(warnings)],
    unplaced,
  };
}

/** Label anchor: vertex average of the largest ring. */
function ringsCentroid(rings: Point2D[][]): Point2D {
  let best: Point2D[] | null = null;
  let bestArea = -1;
  for (const ring of rings) {
    const area = Math.abs(ringArea(toRing(ring)));
    if (area > bestArea) {
      bestArea = area;
      best = ring;
    }
  }
  if (!best || best.length === 0) return { x: 0, y: 0 };
  const sum = best.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
  return { x: sum.x / best.length, y: sum.y / best.length };
}
