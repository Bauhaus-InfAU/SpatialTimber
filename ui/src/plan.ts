import { getLang } from "./lang";
import type { Lang } from "./lang";
// How a plan is drawn: the numbers behind styles/plan.css. The colours: the old demonstrator's apartment-type pastels
// for apartments, measures on its ramp from oat to clay; rooms keep the muted function groups (room colours A), which
// carry furniture and detail when zoomed in.
// The levels of detail, the door widths and the walls follow the studio (Building_Composer studio-next next/look.ts,
// next/canvasDraw.ts detailOf). Apps draw their plans as SVG in metres with the classes of plan.css; colours come from
// the CSS variables, so the theme switch works. The hex values here are for canvases, images and tests.

/** The function group a room belongs to; plan.css colours `data-room` by it. */
export type RoomGroup = "living" | "studio" | "bedroom" | "children" | "kitchen" | "open-kitchen" | "bathroom" | "wc" | "corridor" | "core" | "other";

/** The room types the engines and the archive name (the studio's list), each to its group. */
export const ROOM_GROUP: Record<string, RoomGroup> = {
  "Living room": "living",
  Living: "living",
  Studio: "studio",
  Bedroom: "bedroom",
  Children: "children",
  "Children's room": "children",
  Kitchen: "kitchen",
  "Open kitchen": "open-kitchen",
  Bathroom: "bathroom",
  Bath: "bathroom",
  WC: "wc",
  Corridor: "corridor",
  Hall: "corridor",
  Core: "core",
};

/** The group of a room type; an unknown type is "other" (a neutral fill). */
export const roomGroup = (type: string): RoomGroup => ROOM_GROUP[type] ?? "other";

/** The room colours on the dark canvas (the default theme), as in plan.css: the apartment types' hues given to room
 *  functions, 62 % over the canvas (the project lead's pick A on the room colours board, 2026-12-15), the living room and studio a quiet plum (his L3, 2026-12-16); the light theme's
 *  are the same hues, 55 % over the light canvas. */
export const ROOM_COLOUR_DARK: Record<RoomGroup, string> = {
  living: "#6F5876",
  studio: "#67526E",
  bedroom: "#4C6A88",
  children: "#796037",
  kitchen: "#556143",
  "open-kitchen": "#556143",
  bathroom: "#466F6C",
  wc: "#506865",
  corridor: "#636059",
  core: "#3E2C24", // the core in clay: clay 18 % over the dark canvas (design canvas, 2026-12-11)
  other: "#45433E",
};

/** The same rooms in the light theme (plan.css :root --st-plan-<group>), for pictures and 3D that need a value. */
export const ROOM_COLOUR_LIGHT: Record<RoomGroup, string> = {
  living: "#D4B3C8",
  studio: "#D8BDCF",
  bedroom: "#A8C2DA",
  children: "#E0C496",
  kitchen: "#B0B99C",
  "open-kitchen": "#B0B99C",
  bathroom: "#A2C6C1",
  wc: "#BBD7D2",
  corridor: "#BCB8B0",
  core: "#EFDBD0", // clay 18 % over the light canvas
  other: "#E3DACC",
};

/** The colour of each apartment type: the old demonstrator's pastels, 5r its amber. */
export const TYPE_COLOUR = { "1r": "#EBC9B7", "2r": "#D97757", "3r": "#788C5D", "4r": "#6A9BCC", "5r": "#CF9F52" } as const;

/** The measure ramp, low to high, ten steps: oat to clay (the old demonstrator's). */
/** A room or apartment the measure says nothing about: the dark neutral under the ramp (also --st-measure-none). */
export const MEASURE_NONE = "#3A3833";

export const MEASURE_RAMP = ["#EAD9C6", "#E6CCB7", "#E2BEA7", "#DEB198", "#DAA389", "#D59679", "#D1886A", "#CD7B5B", "#C96D4B", "#C5603C"] as const;

/** The ramp's colour for a value between `lo` and `hi` (clamped). */
export function rampColour(value: number, lo = 0, hi = 1): string {
  const t = hi > lo ? (value - lo) / (hi - lo) : 0;
  return MEASURE_RAMP[Math.max(0, Math.min(9, Math.floor(t * 10)))];
}

/** The ink for text drawn on a fill: dark on light fills, light on dark ones. */
export function inkOn(hex: string): string {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] > 0.3 ? "#1A1917" : "#ECE9E1";
}

/** The grid of the plans: one cell in metres, a major line every 8 cells (5 m). */
export const GRID_M = 0.625;

/** The zoom levels, as one grid cell on screen in px: below `rooms` the apartments only (level 0), from `rooms` the rooms
 *  (1), from `furniture` the furniture too (2, the studio's defaults), from `detail` the construction drawing (3: the walls'
 *  build-up, the windows cut through their frames, the grid ticks; from 40 px a cell as in the studio, so the zoom goes 0, 1, 3 and level 2 is chosen by an app, not reached by zoom).
 *  Below `minorGrid` the canvas hides its minor grid. The full rules: PLAN_SPEC.md. */
export const PLAN_ZOOM_PX = { rooms: 14, furniture: 40, detail: 40, minorGrid: 4 } as const;

/** 0 apartments, 1 rooms, 2 furniture, 3 detail; a measure shown is an overlay drawn over level 1, 2 or 3. */
export type PlanDetail = 0 | 1 | 2 | 3;

/** The level of detail for a cell size in px; `prev` keeps the level inside a 10 % band around each threshold so the
 *  plan does not flicker while zooming (the dynamic zoom, PLAN_SPEC.md). */
export function planDetail(cellPx: number, prev: PlanDetail | null = null): PlanDetail {
  const edges = [PLAN_ZOOM_PX.rooms, PLAN_ZOOM_PX.furniture, PLAN_ZOOM_PX.detail];
  const plain = edges.filter((e) => cellPx >= e).length as PlanDetail;
  if (prev === null || prev === plain) return plain;
  // the thresholds between the two levels (level 3 starts where level 2 does, as in the studio: one edge, crossed at once)
  const between = edges.slice(Math.min(prev, plain), Math.max(prev, plain));
  const one = new Set(between).size === 1;
  return one && Math.abs(cellPx - between[0]) < between[0] * 0.1 ? prev : plain;
}

/** Line widths in metres (SVG in metres): walls, the apartment outlines, doors, furniture, dimensions. */
export const PLAN_LINE_M = { outerWall: 0.25, innerWall: 0.12, openSide: 0.05, aptOutline0: 0.16, aptOutline: 0.07, door: 0.045, furniture: 0.045, dim: 0.035 } as const;

/** The width a door is drawn at, in metres (the studio's): an inside door, the entrance. */
export const DOOR_DRAWN_M = { door: 0.9, entrance: 1.0 } as const;

/** Text sizes in metres: room name, area, a measure's value, an apartment's id tag, a dimension. */
export const PLAN_TEXT_M = { label: 0.42, area: 0.3, value: 0.4, idTag: 0.62, dim: 0.36 } as const;

/** The room types' names in German (glossary, GLOSSARY.md): one name for each room in every tool. English shows the
 *  type as the engines name it. */
export const ROOM_NAME_DE: Record<string, string> = {
  "Living room": "Wohnzimmer", Living: "Wohnzimmer", Studio: "Wohn- und Schlafraum", Bedroom: "Schlafzimmer", Children: "Kinderzimmer",
  "Children's room": "Kinderzimmer", Kitchen: "Küche", "Open kitchen": "Offene Küche", Bathroom: "Bad", Bath: "Bad", WC: "WC",
  Corridor: "Flur", Hall: "Flur", Core: "Kern",
  // the zones of the Bavarian set (the studio's regulation flow), labelled like rooms (glossary version 9)
  Loggia: "Loggia", "Storage room": "Abstellraum", Storage: "Abstellraum",
};
/** A room type's name in language `l`: German from ROOM_NAME_DE (an unknown type keeps its own name), English as given. */
export function roomName(type: string, l: Lang = getLang()): string { return l === "de" ? ROOM_NAME_DE[type] ?? type : type; }
/** An apartment type's short name: "2r" in English, "2 Zi." in German (Zimmer: the rooms to live and sleep in, as German
 *  listings count them). One form for every tool (glossary); `long` gives "2-room apartment" / "2-Zimmer-Wohnung". */
export function aptType(id: string, l: Lang = getLang(), long = false): string {
  const n = /^(\d+)r$/.exec(id)?.[1];
  if (!n) return id;
  if (l === "de") return long ? `${n}-Zimmer-Wohnung` : `${n} Zi.`;
  return long ? `${n}-room apartment` : id;
}
/** A room's label as an engine names it ("Bedroom 2", or its type) in language `l`: in German the type part from
 *  ROOM_NAME_DE, a number after it kept ("Schlafzimmer 2"); a name of the visitor's own stays as it is. */
export function roomLabel(name: string | undefined, type: string, l: Lang = getLang()): string {
  const n = name ?? type;
  if (l !== "de") return n;
  const m = /^(.*?)(\s+\d+)?$/.exec(n);
  const base = m?.[1] ?? n, tail = m?.[2] ?? "";
  return ROOM_NAME_DE[base] ? ROOM_NAME_DE[base] + tail : base === n && ROOM_NAME_DE[type] && n === type ? ROOM_NAME_DE[type] : n;
}
