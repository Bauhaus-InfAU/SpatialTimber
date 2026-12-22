// The analyses the Archive has too, drawn on the plan the way the Archive draws them (the project lead, 2026-12-15:
// "for the display on map see implementation in apartment archive"). The Archive draws one interior with ui's set
// (`measureFill` for the rooms' colours, `DaylightUnder`, `EfficiencyUnder`, `MeasureOverlay` with `PlanAccessTree`,
// `PlanShafts` and `PlanRoomMark`, and its legends); the studio draws many apartments on its own canvas, so it hands
// each apartment to the same ui parts as an interior of its own (`planOf`, `detailOf`) and colours its rooms by the
// Archive's rule (`roomFill`):
// - Furnishability: every room on the ramp by its score, 70 the oat end and 100 the clay end (`FURNITURE_AXIS`), a
//   room without a score in the neutral;
// - Daylight: the field (ui/DaylightLayer.tsx), lit clay at the window and dim oat inward, the dim floor hatched;
// - Efficiency: the rooms oat, the hall clay and hatched, the ways from the entrance as bands (ui's EfficiencyUnder);
// - Walk-through rooms: the rooms reached only through another room clay, the rest neutral, the access tree over them;
// - Wet rooms: one with an outside wall oat, one without clay and hatched, the rest neutral;
// - Shafts: the rooms with a drained appliance on the ramp by their pipe's reach, the rest neutral, ui's shafts and
//   drains over them.
// Every other analysis keeps the studio's own drawing, its units on the ramp (good clay, poor oat).
// Pure: no React. ui/MeasureMarks.tsx draws with it; tests in tests/measureLook.test.ts.
import { MEASURE_NONE, rampColour } from "@spatialtimber/ui";
import type { InteriorMeasure, InteriorMeasures, InteriorPlan } from "@spatialtimber/ui";
import type { PerfAccess, PerfUnits } from "./contract";
import { goodness } from "./perfBrush";
import type { Paint, PaintUnit } from "./perfBrush";
import { textsIn } from "@spatialtimber/ui/lang";
import { PERF } from "../texts/performance";

/** The analyses the Archive draws too, by the look they take from it. */
export type ArchiveLook = "furniture" | "daylight" | "efficiency" | "walk" | "wet" | "shafts";

/** The studio's lines the Archive has too. */
export const ARCHIVE_LOOK: Readonly<Record<string, ArchiveLook>> = {
  "apartment-furniture-score": "furniture",
  "daylight-depth": "daylight",
  "hall-share": "efficiency",
  "walk-through-rooms": "walk",
  "wet-rooms-outside-wall": "wet",
  shafts: "shafts",
};

/** The look of a line: the Archive's, or null for an analysis only the studio has. */
export const lookOf = (line: string | null | undefined): ArchiveLook | null => (line ? ARCHIVE_LOOK[line] ?? null : null);

/** ui's name of each (its `InteriorMeasure`), for its legend and its overlay. */
export const UI_MEASURE: Readonly<Record<ArchiveLook, InteriorMeasure>> = { furniture: "furn", daylight: "day", efficiency: "eff", walk: "walk", wet: "wet", shafts: "shafts" };

/** The furniture score's scale, as the Archive's plan has it (ui's `measureFill`: 70 the oat end, 100 the clay end). */
export const FURNITURE_AXIS: [number, number] = [70, 100];

/** A line's units on the scale its look gives them: the furniture scores on the Archive's 70 to 100 (a score below 70
 *  stands at the oat end), so a room has one colour on the plan, in 3D, on the card and in the Archive. Every other
 *  line as it is. */
export function lookUnits(line: string, u: PerfUnits | null): PerfUnits | null {
  if (!u || lookOf(line) !== "furniture" || u.axis) return u;
  return { ...u, axis: FURNITURE_AXIS };
}

/** The ramp's two ends as a mark (the Archive's: a hall, a walk-through room, a wet room without an outside wall in
 *  clay; a wet room with one in oat), and the neutral of a room the analysis says nothing about (ui's MEASURE_NONE). */
export const CLAY = rampColour(0.999);
export const OAT = rampColour(0);
export const NONE = MEASURE_NONE;

/** The hall, as the studio's plans name it. */
const HALL = "Corridor";

/** The colour of a room under the analysis shown; null leaves the room its own colour. `unit` the room's unit of the
 *  paint (or its apartment's, for a line that counts apartments), `covered` whether the paint holds any unit of its
 *  apartment. */
export function roomFill(look: ArchiveLook | null, room: { type: string }, unit: PaintUnit | null, covered: boolean): string | null {
  const ramp = unit ? rampColour(goodness(unit.t)) : null;
  switch (look) {
    case null:
      return ramp;
    case "daylight":
      return null;   // the field is its colour
    case "efficiency":
      return covered ? (room.type === HALL ? CLAY : OAT) : null;
    case "walk":
      return covered ? (unit?.yes ? CLAY : NONE) : null;
    case "wet":
      return unit ? (unit.yes ? CLAY : OAT) : covered ? NONE : null;
    default:
      return ramp ?? (covered ? NONE : null);   // the furniture score, the shafts' wet rooms
  }
}

type XY = readonly [number, number];
/** The studio's canvas has y down, ui's interiors y up (its parts flip them back with `flipY`). */
const up = (p: XY): [number, number] => [p[0], -p[1]];

/** An apartment's drawing as the interior ui's parts take (y up; its rooms by the plan's letters, each by its outer
 *  ring). Only what the measure parts read is filled: the rooms. */
export function planOf(rooms: readonly { key: string; type: string; name: string; area_m2: number; rings: readonly (readonly XY[])[] }[]): InteriorPlan {
  return {
    w: 0,
    h: 0,
    rooms: rooms.filter((r) => r.rings.length > 0 && r.rings[0].length > 2).map((r) => ({ id: r.key, type: r.type, name: r.name, polygon: r.rings[0].map(up), windows: [], area: r.area_m2, area_drawn: null, score: null })),
    doors: [],
    walls: [],
    entrance_wall: [],
    type: null,
    area: null,
    furn: null,
  };
}

/** What ui's parts draw for an apartment (their `InteriorMeasures`, y up): the ways from the entrance (the server's
 *  `access`), the wet rooms' answers (`wet`: true with an outside wall). */
export function detailOf(id: string, access: PerfAccess | null, wet: Readonly<Record<string, boolean>> = {}): InteriorMeasures {
  const a = access;
  return {
    id,
    dark_m: 0,
    daylight: [],
    walk: {
      rooms: a ? [...a.walk] : [],
      entered_from: a ? { ...a.entered_from } : {},
      routes: a ? Object.fromEntries(Object.entries(a.routes).map(([k, pts]) => [k, pts.map(up)])) : {},
      points: a ? Object.fromEntries(Object.entries(a.points).map(([k, p]) => [k, up(p)])) : {},
      entrance: a?.entrance ? up(a.entrance) : null,
    },
    kitchens: [],
    wet: { ...wet },
    hall_m2: null,
    shafts: null,
  };
}

/** The wet rooms' answers of an apartment from the paint's units: true with an outside wall. */
export function wetOf(units: Iterable<PaintUnit>): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const u of units) if (u.room !== null && u.yes !== undefined) out[u.room] = !u.yes;
  return out;
}

/** A shaft's number from its name ("S3", "S3 free"); undefined when it has none. */
export function shaftNumber(text: string | null | undefined): number | undefined {
  const m = /(\d+)/.exec(text ?? "");
  return m ? Number(m[1]) : undefined;
}

/** The legend's words of the plan's colours for an analysis only the studio has, or the furniture score: the name, the
 *  ramp's poor end (oat, left) and its good end (clay, right). Null for the analyses that have marks of their own. */
export function rampLegend(p: Pick<Paint, "line" | "title" | "ends">): { label: string; lo: string; hi: string } | { all: string } | null {
  const look = lookOf(p.line);
  if (!p.ends || (look !== null && look !== "furniture")) return null;
  // the ends say in words which is which: the clay end is always the good one, also for a measure that counts
  // something bad (a share of circulation, a dark floor), where the good end is the low value
  const T = textsIn(PERF);
  // one value for every unit: no ramp between two ends that say the same; the value once, after the chip's own title
  if (p.ends.one) return { all: T.rampOne(p.ends.good, p.ends.one === "about") };
  return { label: look === "furniture" ? T.furniturePerRoom : p.title, lo: T.rampPoor(p.ends.poor), hi: T.rampGood(p.ends.good) };
}

/** Whether the ramp's name only says the chip's title again ("Trennung von Tag- und Schlafbereich: 10 Wohnungen", then
 *  the same name): the chip shows it once. A ramp with a name of its own ("Möblierbarkeit je Raum") keeps it. */
export function saysTitleAgain(p: Pick<Paint, "line" | "title" | "ends"> | null, title: string): boolean {
  const r = p ? rampLegend(p) : null;
  return !!r && "label" in r && title.startsWith(`${r.label}:`);
}

/** What the shafts' plan says of its rooms' colours beside ui's marks (the shaft, the drain): the reach of a wet
 *  room's pipe, from its poor end to its good end. */
export function reachWords(p: Pick<Paint, "ends">): string | null {
  return p.ends ? textsIn(PERF).reach(p.ends.poor, p.ends.good) : null;
}
