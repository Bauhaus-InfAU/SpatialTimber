// How the studio looks and what it calls things (H084, the architect's list of 2026-10-19, backlog item 20): the fallbacks of
// the settings the architect changes from the chat (AP31 layer 1, EXTEND.md section 1; H087). The values in use come from the
// server's route `settings` (studio/settings.ts, ui/useSettings.ts) and are read where they are used; these are taken only
// while the settings are not loaded or when a value from the server is bad. They equal the schema's defaults
// (apps/studio/server/src/stc_studio/settings.schema.json; tests/settings.test.ts holds them equal). Nothing here changes the
// stored plans, the check, the measures or the archive: they are how the page draws and names what it shows.

// The shared pastels, from the ui package's plan.ts by its path: this module is reached from vite.config.ts (through
// tools/mockApi.ts), and Node loads a config's bare imports as they are, which it cannot do with the package's .ts.
import { TYPE_COLOUR } from "../../../../../ui/src/plan";

/**
 * The zoom levels of the design canvas and the plan editor, as the size of one 0.625 m grid cell on screen in pixels:
 * below `rooms` the apartments' outlines only (each filled with its type's colour, its id in a tag), from `rooms` the
 * rooms with their names and areas, from `furniture` the furniture as well (canvasDraw.detailOf). Settings
 * `zoom.rooms_from_px`, `zoom.furniture_from_px`.
 */
export const ZOOM_PX = { rooms: 14, furniture: 40 } as const;

/**
 * The width a door is drawn at, in metres, centred on its opening in the plan (2 grid cells, 1.25 m): its leaf, its
 * swing and the gap in the wall. An opening narrower than this is drawn at its own width. The plan, the check, the
 * measures and the archive keep the opening of the plan; the editor's furniture flags use the drawn swing. Settings
 * `doors.inside_drawn_m`, `doors.entrance_drawn_m`.
 */
export const DOOR_DRAWN_M = { door: 0.9, entrance: 1.0 } as const;

/**
 * The walls as drawn from the rooms' level on (AP47, AP48; WALLS.md sections 2 and 5; studio/walls.ts): the
 * facade's insulation and cladding outside its panel on the cold side, in metres (settings `walls.insulation_m`,
 * `walls.cladding_m`). Drawing only: no check, measure or tool reads them. The panel's thickness is no setting: the
 * tools own it (studio/walls.ts `panelOf`). The rooms' level draws no joints (AP51, H135), so the joints' zoom
 * (`zoom.joints_from_px`) is gone; a value stored for it is ignored.
 */
export const WALLS_LOOK = { insulation: 0.12, cladding: 0.05 } as const;

/**
 * Daylight as a gradient while the Design performance line Daylight is on (WINDOWS.md 5, D1, AP62; studio/daylight.ts): the depth in metres past which a
 * spot is hatched, "less light than this far in front of a full window"; walls without a placed window count as fully
 * glazed (AP65), and in a room without one the distance to the nearest facade window it sees (RD4, DIN V 18599-4:
 * 3.75 m). Setting `daylight.depth_m`. Drawing only:
 * the Daylight line's number and the checks keep the archive's rule.
 */
export const DAYLIGHT = { depth: 3.75 } as const;

/**
 * The windows the architect draws on the facade (WINDOWS.md 1, W1; studio/windows.ts, ui/WindowsLayer.tsx): the sill and the head
 * of every window that keeps none of its own, in metres (settings `windows.sill_m`, `windows.head_m`; the head of the
 * daylight rule's basis), and the width a new window gets when it is dragged out only a little (`windows.width_m`, two
 * modules; WINDOWS.md open point 5). Drawing and the daylight with windows only: no check or measure reads them.
 */
export const WINDOWS = { sill: 0.9, head: 2.25, width: 1.25 } as const;

/** The colour of each apartment type on the canvas, the type list and the plan editor's outside level: the shared
 *  pastels of @spatialtimber/ui (`TYPE_COLOUR`: 1r peach, 2r clay, 3r olive, 4r sky, 5r amber; request Q4), written in
 *  small letters as the settings keep a colour. Settings `colours.type.1r` to `colours.type.5r`. */
export const TYPE_COLOURS: { readonly [K in keyof typeof TYPE_COLOUR]: string } = {
  "1r": TYPE_COLOUR["1r"].toLowerCase(),
  "2r": TYPE_COLOUR["2r"].toLowerCase(),
  "3r": TYPE_COLOUR["3r"].toLowerCase(),
  "4r": TYPE_COLOUR["4r"].toLowerCase(),
  "5r": TYPE_COLOUR["5r"].toLowerCase(),
};

/** The names the architect reads for the studio's parts (ids, files, routes and test ids keep their own names: a job stays
 *  `J<n>`, the brief stays `brief/`). Settings `names.*`. */
export const NAMES = {
  /** the project's brief: the panel at the top of the chat (`names.brief`) */
  knowledge: "Design Knowledge",   // not-text: a setting's default (names.*); its German: NAMES_DE in texts/chat.ts
  /** a job, as the architect reads it (`names.job`) */
  task: "task",
  /** the panel of the jobs (`names.jobs`) */
  tasks: "Tasks",
  /** a job's sheet: its inputs, its task and its results (`names.sheet`) */
  sheet: "design sheet",   // not-text: a setting's default (names.*); its German: NAMES_DE in texts/chat.ts
  /** the Numbers panel, and the measures in the Design Knowledge (`names.numbers`) */
  performance: "Design performance",   // not-text: a setting's default (names.*); its German: NAMES_DE in texts/chat.ts
  /** the panel of the project's documents (`names.documents`) */
  documents: "Documents",
} as const;
