// The site's 3D states as JS values (three.js takes colours, not CSS variables): the building picked in the city, and a
// picked building that cannot be used (the Design Studio's selection, variant A "Muted and hatched"). `pick` keeps the
// studio's values as they are; `unavailable` is a warm grey from the ui's greys with a darker 45 degree hatch on the
// roof, as the plan's "not available" hatch (in the dark theme a step lighter, so it shows on a dark roof). The city's
// own buildings and trees stay the studio's styles.

import { MEASURE_RAMP, ROOM_COLOUR_LIGHT, type RoomGroup } from "./plan";

export type Site3DState = {
  /** walls */
  wall: string;
  /** roofs */
  roof: string;
  /** edges */
  edge: string;
};
export type Site3DTheme = {
  /** the picked building, usable: the clay pick */
  pick: Site3DState & {
    /** the lines drawn on its roof (dimensions, outline), the studio's clay */
    line: string;
  };
  /** a picked building that cannot be used: warm grey, a fine darker hatch on its roof */
  unavailable: Site3DState & {
    /** the hatch's lines */
    hatch: string;
  };
};

/** The site's 3D states in each theme, sRGB hex. */
export const SITE_3D: { dark: Site3DTheme; light: Site3DTheme; hatch: { angleDeg: number; pitch: number; width: number } } = {
  dark: {
    pick: { wall: "#C7704F", roof: "#F0A88E", edge: "#2B1A12", line: "#D97757" },
    // just above the dark city (look A: walls #2B2A26, roofs #3B3934) so it falls back with it rather than standing out;
    // on a dark roof the hatch is a step lighter than the roof, the edges the city's light edge muted
    unavailable: { wall: "#34322E", roof: "#46433D", edge: "#8F8B80", hatch: "#625E56" },
  },
  light: {
    pick: { wall: "#C7704F", roof: "#F0A88E", edge: "#2B1A12", line: "#D97757" },
    // --st-gray-2 walls, --st-mute-2 roof, ink edges; the hatch --st-gray
    unavailable: { wall: "#A8A498", roof: "#C2C0B6", edge: "#2B2A26", hatch: "#6F6C63" },
  },
  /** The roof hatch, metres on the roof: a line every `pitch` across the lines, `width` wide, at `angleDeg` to the
   *  plan's x axis. */
  hatch: { angleDeg: 45, pitch: 2, width: 0.4 },
};

// The extension in 3D, style A "Cardboard" (the project lead's choice, 2026-12-15): the
// rooms as light card in their plan colours with a line a darker hue of their own colour that steps back; the apartment
// line dashed, thick and the model's main line; the core white, its stairs flat card (treads only, no risers, no slab);
// one apartment selected fades the rest to near transparent and very light; a missing apartment or value is no box but
// a transparent volume with a slowly drifting hatch; the base building almost white once an extension stands, the clay
// pick while Design Brief > Building is edited or before any extension.

/** A colour as HSL (h in degrees, s and l 0 to 1). */
function hsl(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hex([h, s, l]: [number, number, number]): string {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return "#" + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** A room's line in 3D: the same hue as its face, darker (lightness down by `by`, saturation a little up), so it reads
 *  as the face's own edge and steps back behind the apartment line. */
export function roomLine3D(face: string, by = 0.2): string {
  const [h, s, l] = hsl(face);
  return hex([h, Math.min(1, s * 1.1), Math.max(0, l - by)]);
}

const lines = (faces: Record<RoomGroup, string>) =>
  Object.fromEntries(Object.entries(faces).map(([k, v]) => [k, roomLine3D(v)])) as Record<RoomGroup, string>;

export type Extension3DTheme = {
  /** each room group's face: the plan's light room colours in both themes (cardboard reads light on either ground);
   *  the core white */
  room: Record<RoomGroup, string>;
  /** each room group's line: `roomLine3D` of its face, stepping back */
  roomLine: Record<RoomGroup, string>;
  /** the apartment's outline, the main line of the model: dashed, `widthPx` screen pixels, `dashM` drawn and `gapM` left
   *  in metres along the line */
  apartmentLine: { colour: string; widthPx: number; dashM: number; gapM: number;
    /** the gaps' own colour (a two-tone dash, so the line reads against a dark city at the silhouette); null: gaps empty */
    gapColour: string | null;
    /** a soft dark band under each dash only (the same dash, the gaps stay empty), `widthPx` wide at `opacity`, so the white
     *  dash reads on pale rooms and against a light city */
    halo: { colour: string; widthPx: number; opacity: number } };
  /** the core all white: its shaft, its landings and the shared circulation floors (`floor`), its flat card stairs
   *  (`tread`; `riser` for a caller that keeps risers) and its line; for `buildCore(c, h, EXTENSION_3D[t].core,
   *  { risers: false })` */
  core: { shaft: string; tread: string; riser: string; floor: string; line: string;
    /** the shaft's faces drawn at this opacity (its edges in `line` full), so it does not hide the stair */
    shaftOpacity: number };
  /** the rest of the building while one apartment is selected: each colour mixed toward `toward` by `mix`, faces drawn
   *  at `faceOpacity`, lines at `lineOpacity`; replaces the 0.72 mute */
  fade: { toward: string; mix: number; faceOpacity: number; lineOpacity: number;
    /** whether faded apartments keep their room lines (false: the apartment outline only) */
    roomLines: boolean };
  /** the storeys below the one the floor picker picked: a step apart from the base building in each theme. No longer
   *  used by the Design Studio since other storeys are hidden while one is picked (2026-12-15); kept. */
  below: { face: string; line: string };
  /** the other apartments on the selected apartment's storey (the old demonstrator's ghosts): faces in their own colour at
   *  `faceOpacity`, room edges in `edge` at `edgeOpacity`, the apartment line kept; other storeys are not drawn. Replaces
   *  `fade` for a selection. */
  ghost: { faceOpacity: number; edge: string; edgeOpacity: number };
  /** under the cursor, what can be picked (an apartment; a room once one apartment is selected): its face a lighter hue
   *  of its own colour, `hover3D(face, hover)` (HSL lightness `lighten` of the way to white, hue and saturation kept), the
   *  edges unchanged. `glow` and `intensity` were the old demonstrator's emissive glow, too bright on the type colours:
   *  intensity is 0, kept only so nothing breaks. */
  hover: { lighten: number; glow: string; intensity: number };
  /** an apartment placed without an interior (no archive interior): a still hatch over its faces in a darker tone of the
   *  colour under it, `unfurnished3D(face, unfurnished)` (HSL lightness down `darken`, hue kept), at `opacity` (on a
   *  ghost at ghost.edgeOpacity, so it reads like the ghost's edges). Lines at `angleDeg` to
   *  the plan's x axis, one every `spacingM` metres, `widthM` wide; the angle and rhythm of the 2D plan's no-design hatch
   *  (45 degrees), sparse so it marks without disturbing. On the analysis colours it darkens the ramp colour the same way. Never moves;
   *  not the `missing` hatch (an apartment the mix could not place). */
  unfurnished: { darken: number; angleDeg: number; spacingM: number; widthM: number; opacity: number };
  /** the analyses in 3D: rooms or apartments in the measure ramp (rampColour, oat to clay, as the old demonstrator); a
   *  value outside the hovered band of the histogram at `dimOpacity`; no value as `missing`. Walls utilisation: the
   *  carrying walls as wall slabs (their thickness, the storey's height) in utilColour3D, over 1.0 UTIL_OVER, the rooms
   *  ghosted at `roomsUnderWalls`, the walls that do not carry not drawn. */
  analysis: { dimOpacity: number; roomsUnderWalls: number;
    /** the facade's wall slabs in the Walls analysis at this opacity, so they do not wrap the building into one mass and
     *  the inner walls read through them; the inner and boundary walls stay solid */
    facadeOpacity: number };
  /** the selected apartment at level 3 (the plan's detail in 3D): walls with the plan's real build-up thickness (the
   *  Design Studio's floor shapes; WALL_M only for the Walls analysis slabs), their faces by kind and their cut tops in
   *  `cutTop` (a warm mid grey: the plan's ink read as a heavy black outline from above); openings cut through with a `frame` and `glass` at
   *  `glassOpacity`, a door leaf in `door`; the floor in the room's face colour (`room`), the furniture drawn on it in
   *  `furniture` at `furnitureOpacity`; no ceiling */
  detail: {
    wall: { facade: string; boundary: string; inner: string };
    cutTop: string;
    frame: string;
    glass: string;
    glassOpacity: number;
    door: string;
    furniture: string;
    furnitureOpacity: number;
  };
  /** the selected apartment at level 3, look A "plan on top" (the project lead's choice, 2026-12-15): the plan's level 3
   *  build-up laid on the walls' cut tops, one heavy cut line round the whole cut, paper wall sides shaded by the light,
   *  rooms' floors in their colours, furniture and doors drawn on the floor. Line widths in screen px (fat lines). Takes
   *  the place of `detail` for the Design Studio; `detail` is kept. */
  level3: Level3D;
  /** the rest of the building while one apartment is selected, context K3 "thin line" (the full view keeps the bold
   *  dash): the other apartments as see-through volumes with a thin outline (no dash, no halo), their rooms as hairlines
   *  on the floor only, the core in clay, the storeys below receding */
  context: Context3D;
  /** a missing apartment or value: no fill (`fillOpacity` 0), its outline `edge`, a hatch in `hatch` at `hatchOpacity`
   *  (geometry and drift in EXTENSION_3D.missingHatch) */
  missing: { fillOpacity: number; edge: string; hatch: string; hatchOpacity: number };
  /** the base building: `built` once an extension stands (almost white in the dark theme, a pale warm grey that still
   *  reads in the light one); `editing` while Design Brief > Building is edited (outline, cores, supports) or before any
   *  extension, the clay pick */
  base: { built: Site3DState; editing: Site3DState };
};

/** A line in screen px: its colour, width and opacity. */
export type Line3D = { colour: string; px: number; opacity: number };

/** Look A, the selected apartment at level 3 (see Extension3DTheme.level3). */
export type Level3D = {
  /** the walls' cut tops: the plan's build-up. CLT panels `clt` with a hatch in `hatch` at `angleDeg`, a line every
   *  max(`pitchPx` on screen, `pitchMinM`) (as PLAN_SPEC); insulation and cladding fills; every layer outlined by `layerLine` */
  cut: {
    clt: string;
    hatch: { colour: string; angleDeg: number; pitchPx: number; pitchMinM: number };
    insulation: string;
    cladding: string;
    layerLine: Line3D;
    /** one heavy line round the whole cut (the plan's cut line) */
    outline: Line3D;
    /** the height of the cut above the floor in metres (1.5, the project lead's choice); null: the walls' full height.
     *  Furniture rising above it is cut too: its cut top carries the CLT hatch (`clt`, `hatch`), its edges stay the
     *  furniture block's edge (no heavier line) */
    heightM: number | null;
  };
  /** the walls' sides: `paper` darkened by up to `shadeMax` away from the flat light, no seams; lines only at real
   *  corners and jambs (`corner`), along the wall's foot (`foot`) and at the openings' sills and heads (`opening`) */
  side: { paper: string; shadeMax: number; corner: Line3D; foot: Line3D; opening: Line3D };
  /** the floors in the room colours (`room`); each room's edge in its own darker hue (`roomLine`) at `px` and `opacity` */
  roomEdge: { px: number; opacity: number };
  /** the furniture: `style` "modelled" (the project lead's choice: opaque blocks, sides, tops and edges in `block`, small
   *  parts carrying their plan detail on top in `block.detail`: cushion seams, the hob, the sink, the duvet fold, the
   *  toilet seat) or "drawn" (lines on the floor over a wash of `line.colour` at `wash` on closed pieces) */
  furniture: {
    style: "drawn" | "modelled";
    line: Line3D;
    wash: number;
    block: { side: string; top: string; edge: Line3D; detail: Line3D };
  };
  /** the doors drawn on the floor: the leaf and the swing; the entrance's leaf in `entrance.colour`, its doorway closed
   *  by a panel in the wall's side colour darkened `panelDarken` with an edge `panelEdge` */
  door: { leaf: Line3D; swing: Line3D; entrance: { colour: string; leafPx: number; panelDarken: number; panelEdge: Line3D } };
  /** the windows: glass and frame */
  glass: { colour: string; opacity: number };
  frame: Line3D;
};

/** Context K3 (see Extension3DTheme.context). */
export type Context3D = {
  /** the other apartments: faces in their type colour at `faceOpacity`; their outline along the top and at the corners */
  apartment: { faceOpacity: number; outline: Line3D };
  /** their rooms: hairlines on the floor only, no room volumes */
  room: Line3D;
  /** the core: clay faces at `faceOpacity`, a clay outline */
  core: { face: string; faceOpacity: number; outline: Line3D };
  /** the storeys below the selected one, receding */
  below: { side: string; top: string; edge: Line3D };
};

const INK = "#2B2A26";
const LEVEL3: Level3D = {
  cut: {
    clt: "#FFFFFF",
    hatch: { colour: "#BFB6A6", angleDeg: 45, pitchPx: 3, pitchMinM: 0.03 },
    insulation: "#FFFFFF",
    cladding: "#E9E3D9",
    layerLine: { colour: "#45423D", px: 0.6, opacity: 1 },
    outline: { colour: INK, px: 2, opacity: 1 },
    heightM: 1.5,
  },
  side: {
    paper: "#F3F0E8",
    shadeMax: 0.09,
    corner: { colour: "#B8B1A3", px: 0.75, opacity: 1 },
    foot: { colour: "#8F8B80", px: 0.9, opacity: 1 },
    opening: { colour: "#A39E92", px: 0.6, opacity: 1 },
  },
  roomEdge: { px: 1, opacity: 0.75 },
  furniture: {
    style: "modelled",
    line: { colour: INK, px: 0.75, opacity: 0.6 },
    wash: 0.07,
    block: { side: "#FBFAF7", top: "#FFFFFF", edge: { colour: "#8F8B80", px: 0.5, opacity: 1 }, detail: { colour: INK, px: 0.5, opacity: 0.45 } },
  },
  door: {
    leaf: { colour: INK, px: 1.3, opacity: 0.85 },
    swing: { colour: INK, px: 0.6, opacity: 0.6 },
    entrance: { colour: "#9E4A30", leafPx: 1.6, panelDarken: 0.06, panelEdge: { colour: "#8F8B80", px: 0.6, opacity: 1 } },
  },
  glass: { colour: "#B9CDD6", opacity: 0.45 },
  frame: { colour: "#8F8B80", px: 0.6, opacity: 1 },
};
const CORE_CONTEXT: Context3D["core"] = { face: "#D97757", faceOpacity: 0.12, outline: { colour: "#D97757", px: 0.75, opacity: 0.55 } };

const rooms: Record<RoomGroup, string> = { ...ROOM_COLOUR_LIGHT, core: "#FFFFFF" };
// visible, not loud: clearly darker than the face (contrast to it 2.0 on 1r peach, 3.0 on 3r olive), a fine line every 0.8 m
const UNFURNISHED: Extension3DTheme["unfurnished"] = { darken: 0.3, angleDeg: 45, spacingM: 0.8, widthM: 0.06, opacity: 0.85 };
// the level 3 model is card on either ground: one set for both themes. Walls white card, the facade a step warmer; the
// cut tops a warm mid grey, so from above it reads as the plan without a heavy outline
const DETAIL: Extension3DTheme["detail"] = {
  wall: { facade: "#E6DFD2", boundary: "#EEEAE1", inner: "#F7F5F0" },
  cutTop: "#8F8B80",
  frame: "#8F8B80",
  glass: "#B9CDD6",
  glassOpacity: 0.45,
  door: "#FFFFFF",
  furniture: "#2B2A26",
  furnitureOpacity: 0.7,
};
const roomLines = lines(ROOM_COLOUR_LIGHT);

/** The extension in 3D in each theme (sRGB hex), style A "Cardboard". */
export const EXTENSION_3D: {
  dark: Extension3DTheme;
  light: Extension3DTheme;
  /** the missing hatch, metres: a line every `pitchM`, `widthM` wide, at `angleDeg` to the plan's x axis, drifting
   *  `driftMPerS` across its lines; standing still under prefers-reduced-motion */
  missingHatch: { angleDeg: number; pitchM: number; widthM: number; driftMPerS: number };
} = {
  dark: {
    room: rooms,
    roomLine: { ...roomLines, core: "#C9C5BD" },
    apartmentLine: { colour: "#FFFFFF", widthPx: 3, dashM: 0.8, gapM: 0.25, gapColour: null, halo: { colour: "#2B2A26", widthPx: 5, opacity: 0.3 } },
    core: { shaft: "#F1EEE7", tread: "#FFFFFF", riser: "#F1EEE7", floor: "#FFFFFF", line: "#C9C5BD", shaftOpacity: 0.35 },
    // toward the dark ground would vanish into it; toward white keeps a faint light trace
    fade: { toward: "#FFFFFF", mix: 0.6, faceOpacity: 0.14, lineOpacity: 0.06, roomLines: false },
    below: { face: "#A8A498", line: "#6F6C63" },
    // on the dark ground ink edges vanish: the ghosts' edges light
    ghost: { faceOpacity: 0.1, edge: "#ECE9E1", edgeOpacity: 0.4 },
    hover: { lighten: 0.32, glow: "#FFF1E8", intensity: 0 },
    unfurnished: UNFURNISHED,
    analysis: { dimOpacity: 0.12, roomsUnderWalls: 0.08, facadeOpacity: 0.25 },
    detail: DETAIL,
    level3: LEVEL3,
    context: {
      apartment: { faceOpacity: 0.08, outline: { colour: "#ECE9E1", px: 1.3, opacity: 0.7 } },
      room: { colour: "#ECE9E1", px: 0.5, opacity: 0.22 },
      core: CORE_CONTEXT,
      below: { side: "#242320", top: "#2A2925", edge: { colour: "#ECE9E1", px: 0.6, opacity: 0.18 } },
    },
    missing: { fillOpacity: 0, edge: "#C9C5BD", hatch: "#C9C5BD", hatchOpacity: 0.55 },
    base: {
      built: { wall: "#E6E2D9", roof: "#F7F5F0", edge: "#8F8B80" },
      editing: { wall: SITE_3D.dark.pick.wall, roof: SITE_3D.dark.pick.roof, edge: SITE_3D.dark.pick.edge },
    },
  },
  light: {
    room: rooms,
    roomLine: { ...roomLines, core: "#B9B2A5" },
    apartmentLine: { colour: "#FFFFFF", widthPx: 3, dashM: 0.8, gapM: 0.25, gapColour: null, halo: { colour: "#2B2A26", widthPx: 5, opacity: 0.45 } },
    core: { shaft: "#F1EEE7", tread: "#FFFFFF", riser: "#F1EEE7", floor: "#FFFFFF", line: "#B9B2A5", shaftOpacity: 0.35 },
    fade: { toward: "#FFFFFF", mix: 0.7, faceOpacity: 0.12, lineOpacity: 0.05, roomLines: false },
    below: { face: "#F1EEE7", line: "#A8A498" },
    ghost: { faceOpacity: 0.1, edge: "#6F6C63", edgeOpacity: 0.35 },
    hover: { lighten: 0.32, glow: "#FFF1E8", intensity: 0 },
    unfurnished: UNFURNISHED,
    analysis: { dimOpacity: 0.12, roomsUnderWalls: 0.08, facadeOpacity: 0.25 },
    detail: DETAIL,
    level3: LEVEL3,
    // on the light ground the light lines become ink, the outline at 0.8 of the dark theme's opacity
    context: {
      apartment: { faceOpacity: 0.08, outline: { colour: INK, px: 1.3, opacity: 0.56 } },
      room: { colour: INK, px: 0.5, opacity: 0.22 },
      core: CORE_CONTEXT,
      below: { side: "#E3DED3", top: "#ECE8DF", edge: { colour: INK, px: 0.6, opacity: 0.18 } },
    },
    missing: { fillOpacity: 0, edge: "#8F8B80", hatch: "#8F8B80", hatchOpacity: 0.6 },
    base: {
      built: { wall: "#D3CFC5", roof: "#E4E1D9", edge: "#6F6C63" },
      editing: { wall: SITE_3D.light.pick.wall, roof: SITE_3D.light.pick.roof, edge: SITE_3D.light.pick.edge },
    },
  },
  missingHatch: { angleDeg: 45, pitchM: 0.5, widthM: 0.08, driftMPerS: 0.2 },
};

/** A colour faded as `fade` says (mixed toward its `toward`); the opacity is the caller's. */
export function fade3D(colour: string, f: { toward: string; mix: number }): string {
  const a = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16)), b = [1, 3, 5].map((i) => parseInt(f.toward.slice(i, i + 2), 16));
  return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * f.mix).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** A utilisation's colour on the Cardboard model: the measure ramp from its fourth step (sand) to clay over 0 to 0.95, so
 *  a low value does not read as white against the light base and the white core; over 1.0 the ramp's top. The plans keep
 *  utilColour (oat at 0). */
export function utilColour3D(u: number): string {
  const ramp = MEASURE_RAMP.slice(3);
  if (!Number.isFinite(u)) return ramp[0];
  const t = Math.max(0, Math.min(1, u / 0.95)) * (ramp.length - 1), i = Math.min(ramp.length - 2, Math.floor(t)), k = t - i;
  const a = [1, 3, 5].map((j) => parseInt(ramp[i].slice(j, j + 2), 16)), b = [1, 3, 5].map((j) => parseInt(ramp[i + 1].slice(j, j + 2), 16));
  return "#" + a.map((v, j) => Math.round(v + (b[j] - v) * k).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** A face under the cursor: the same hue and saturation, its HSL lightness `lighten` of the way to white. */
export function hover3D(face: string, h: { lighten: number }): string {
  const [hh, ss, l] = hsl(face);
  return hex([hh, ss, l + (1 - l) * Math.max(0, Math.min(1, h.lighten))]);
}

/** The unfurnished hatch's colour on a face: the same hue, its HSL lightness down `darken` (the face's own colour, a type
 *  colour, a room colour or an analysis colour). */
export function unfurnished3D(face: string, u: { darken: number }): string {
  return roomLine3D(face, u.darken);
}
