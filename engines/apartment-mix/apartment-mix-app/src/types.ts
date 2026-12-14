export type Point2D = { x: number; y: number };

/** The structural module everything snaps to. */
export const GRID_STEP = 0.625;

export type ShapeKind = "contour" | "core";

export type Shape = {
  id: string;
  kind: ShapeKind;
  name: string;
  points: Point2D[];
  /** Cores only: which stair/lift arrangement is drawn inside (see corePlan.ts). Absent = type 1. */
  coreType?: "stair-wrap" | "twin-lift";
};

export type Draft = {
  kind: ShapeKind;
  points: Point2D[];
  cursor: Point2D | null;
};

export type ToolId = "select" | "contour" | "core" | "support";

/**
 * An external support column for the rooftop add-on, standing on the facade
 * line. Repeated on every floor — one plan position, one column per level.
 */
export type SupportPoint = {
  id: string;
  x: number;
  y: number;
};
export type DrawMode = "rectangle" | "lines";

/** One unit size class from the housing brief. */
export type ApartmentType = {
  id: string;
  /** Short label, e.g. "3r". */
  name: string;
  color: string;
  /** Target share of the mix, in percent. Shares across all types always sum to 100. */
  share: number;
  /** When locked, this share is pinned and never absorbs another type's change. */
  locked: boolean;
  /** Target (average) area for this type, m² — the slider handle. */
  targetArea: number;
  /** Allowed area range, m² — the slider ends. */
  minArea: number;
  maxArea: number;
};

export type Program = {
  floors: number;
  /** "Spänner" — apartments served per core per floor. */
  apartmentsPerCore: number;
  /**
   * Assumed corridor width, m. The corridor allowance per floor is
   * half the floor's long side × this width — a placeholder rule until
   * corridors are actually drawn (they will be refined with the geometry pass).
   */
  corridorWidth: number;
};

/**
 * Per-apartment tones, in type order: 1r dark clay, 2r yellow-orange, 3r
 * mustard, 4r sage, 5r sky. The rest are spares for added types.
 */
export const TYPE_PALETTE = [
  "#B85C38",
  "#F2A54A",
  "#B39129",
  "#788C5D",
  "#6A9BCC",
  "#4F6B70",
  "#B08A9B",
  "#6f6c63",
];

/**
 * Wished sizes and area domains from the HOWOGE brief, as set in the
 * Grasshopper definition ("Define Apartment Size per Type").
 */
export const DEFAULT_TYPES: ApartmentType[] = [
  { id: "t1", name: "1r", color: TYPE_PALETTE[0], share: 30, locked: false, targetArea: 33, minArea: 27, maxArea: 40 },
  { id: "t2", name: "2r", color: TYPE_PALETTE[1], share: 30, locked: false, targetArea: 52, minArea: 40, maxArea: 60 },
  { id: "t3", name: "3r", color: TYPE_PALETTE[2], share: 10, locked: false, targetArea: 70, minArea: 60, maxArea: 80 },
  { id: "t4", name: "4r", color: TYPE_PALETTE[3], share: 20, locked: false, targetArea: 93, minArea: 80, maxArea: 100 },
  { id: "t5", name: "5r", color: TYPE_PALETTE[4], share: 10, locked: false, targetArea: 100, minArea: 100, maxArea: 115 },
];

export const DEFAULT_PROGRAM: Program = {
  floors: 2,
  apartmentsPerCore: 4,
  corridorWidth: 1.5,
};
