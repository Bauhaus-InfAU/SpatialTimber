// The settings of the studio as the page reads them (AP31 layer 1, EXTEND.md sections 1.4 to 1.6; H087): the route
// `settings` answers `{rev, values (defaults filled in), schema}`; the page takes each value it knows only when it is of
// its kind and in its range (a number in its unit's range, a colour as `#rrggbb` only, a text of its length (a name 1
// to 30 characters, the lines of Design performance up to 600) without control characters, shown as text and never as
// markup), and keeps the fallback of look.ts for a bad one. A value is read where it is used: the canvas, the editor and
// the try-out page take the zoom levels and the door widths as arguments, the labels take the names, the type colours
// are put on the drawn units, Design performance its lines (`performance.shown`, H103). The values in use live in
// React's SettingsContext (ui/useSettings.ts); `settingsNow` is the same value for words made outside a render (a
// message after a click).
import { DAYLIGHT, DOOR_DRAWN_M, NAMES, TYPE_COLOURS, WALLS_LOOK, WINDOWS, ZOOM_PX } from "./look";
import { textsIn } from "@spatialtimber/ui/src/lang";
import { CHAT } from "../texts/chat";

export type TypeKey = keyof typeof TYPE_COLOURS;
export type Names = { knowledge: string; task: string; tasks: string; sheet: string; performance: string; documents: string };
export type Zoom = { rooms: number; furniture: number };
export type DoorWidths = { door: number; entrance: number };
/** The walls as drawn (WALLS.md, AP47, AP48; studio/walls.ts): the facade's insulation and cladding in metres
 *  (`walls.insulation_m`, `walls.cladding_m`). The panel's thickness is not a setting: the tools own it (`panel_m` in
 *  the drawing); the joints' zoom is gone with the joints at the rooms' level (AP51, H135). */
export type WallsSettings = { insulation: number; cladding: number };
/** Design performance (PERFORMANCE.md 1.3 and 8.2, AP40 and AP46): `shown` the ids of the lines in the panel's default
 *  view, separated by commas (studio/perfView.ts reads it; a line with a target always shows); `accent` the colour a bar
 *  of a line's histogram goes to on the bad side of the target (studio/perfHist.ts). */
export type PerformanceSettings = { shown: string; accent: string };
/** Daylight as a gradient while the Design performance line Daylight is on (WINDOWS.md 5, D1, AP62; studio/daylight.ts): `depth` the metres past which a
 *  spot is hatched, less light than that far in front of a full window (`daylight.depth_m`). */
export type DaylightSettings = { depth: number };
/** The windows on the facade (WINDOWS.md 1, W1; studio/windows.ts): the sill and head of a window that keeps none of its
 *  own and the width of a new one dragged out a little (`windows.sill_m`, `windows.head_m`, `windows.width_m`). */
export type WindowsSettings = { sill: number; head: number; width: number };
export type Settings = {
  /** the settings' revision on the server; null while they are not loaded */
  rev: number | null;
  zoom: Zoom;
  doors: DoorWidths;
  colours: Record<TypeKey, string>;
  names: Names;
  performance: PerformanceSettings;
  walls: WallsSettings;
  daylight: DaylightSettings;
  windows: WindowsSettings;
  /** values the server sent that the page did not take (each keeps its fallback), in words */
  bad: string[];
};

/** The lines of Design performance's default view (the schema's default of `performance.shown`): the Check and the 8
 *  kept lines of PERFORMANCE.md 1.2. */
export const PERF_SHOWN =
  "check, apartment-furniture-score, daylight-depth, hall-share, zoning-paths, walk-through-rooms, wet-rooms-outside-wall, room-elongation, sleeping-beside-day-zone";
/** The accent of Design performance's bars (the schema's default of `performance.accent`; the clay of mockup E, AP46). */
export const PERF_ACCENT = "#b5532f";

export const DEFAULT_SETTINGS: Settings = {
  rev: null,
  zoom: { ...ZOOM_PX },
  doors: { ...DOOR_DRAWN_M },
  colours: { ...TYPE_COLOURS },
  names: { ...NAMES },
  performance: { shown: PERF_SHOWN, accent: PERF_ACCENT },
  walls: { ...WALLS_LOOK },
  daylight: { ...DAYLIGHT },
  windows: { ...WINDOWS },
  bad: [],
};

type Kind = "number" | "colour" | "text";
type Part = "zoom" | "doors" | "colours" | "names" | "performance" | "walls" | "daylight" | "windows";
/** One setting the page reads: its key on the server, its kind and range (as in the schema; tests/settings.test.ts
 *  holds them equal), and where its value goes. */
export type SettingDef = { key: string; kind: Kind; min: number | null; max: number | null; part: Part; field: string };

const n = (key: string, min: number, max: number, part: Part, field: string): SettingDef => ({ key, kind: "number", min, max, part, field });
const c = (t: TypeKey): SettingDef => ({ key: `colours.type.${t}`, kind: "colour", min: null, max: null, part: "colours", field: t });
const t = (key: string, field: keyof Names): SettingDef => ({ key, kind: "text", min: 1, max: 30, part: "names", field });
const p = (key: string, field: keyof PerformanceSettings, max: number): SettingDef => ({ key, kind: "text", min: 1, max, part: "performance", field });

export const SETTING_DEFS: readonly SettingDef[] = [
  n("doors.inside_drawn_m", 0.6, 1.25, "doors", "door"),
  n("doors.entrance_drawn_m", 0.8, 1.25, "doors", "entrance"),
  n("zoom.rooms_from_px", 2, 40, "zoom", "rooms"),
  n("zoom.furniture_from_px", 4, 80, "zoom", "furniture"),
  c("1r"),
  c("2r"),
  c("3r"),
  c("4r"),
  c("5r"),
  t("names.brief", "knowledge"),
  t("names.jobs", "tasks"),
  t("names.job", "task"),
  t("names.numbers", "performance"),
  t("names.sheet", "sheet"),
  t("names.documents", "documents"),
  p("performance.shown", "shown", 600),
  { key: "performance.accent", kind: "colour", min: null, max: null, part: "performance", field: "accent" },
  n("walls.insulation_m", 0, 0.3, "walls", "insulation"),
  n("walls.cladding_m", 0, 0.1, "walls", "cladding"),
  n("daylight.depth_m", 1.25, 10, "daylight", "depth"),
  n("windows.sill_m", 0, 3, "windows", "sill"),
  n("windows.head_m", 0.5, 4, "windows", "head"),
  n("windows.width_m", 0.625, 5, "windows", "width"),
];

/** The fallback of a setting (look.ts). */
export const fallbackOf = (d: SettingDef): number | string => (DEFAULT_SETTINGS[d.part] as Record<string, number | string>)[d.field];

const COLOUR = /^#[0-9a-fA-F]{6}$/;
/** A control character, or a line or paragraph separator: never in a name. */
const isControl = (s: string): boolean =>
  [...s].some((ch) => {
    const k = ch.codePointAt(0) ?? 0;
    return k < 0x20 || (k >= 0x7f && k <= 0x9f) || k === 0x2028 || k === 0x2029;
  });

/** A value of a setting as the page takes it, or null when it is bad (not of its kind, out of its range). */
export function valueOf(d: SettingDef, v: unknown): number | string | null {
  if (d.kind === "number") {
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    return (d.min === null || v >= d.min) && (d.max === null || v <= d.max) ? v : null;
  }
  if (typeof v !== "string") return null;
  if (d.kind === "colour") return COLOUR.test(v) ? v.toLowerCase() : null;
  const s = v.trim();
  const len = [...s].length;
  if (isControl(s) || len < (d.min ?? 1) || len > (d.max ?? 30)) return null;
  return s;
}

const shown = (v: unknown): string => {
  const s = typeof v === "string" ? JSON.stringify(v) : String(v);
  return s.length > 40 ? `${s.slice(0, 38)}...` : s;
};

/** The settings from the answer of the route `settings` (or of `settings_undo`): every value checked, a bad or missing
 *  one at its fallback (a bad one named in `bad`), the furniture's zoom above the rooms' (else both at their
 *  fallbacks). */
export function settingsOf(raw: unknown): Settings {
  const r = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const vals = r.values && typeof r.values === "object" && !Array.isArray(r.values) ? (r.values as Record<string, unknown>) : {};
  const out: Settings = {
    rev: typeof r.rev === "number" && Number.isInteger(r.rev) && r.rev >= 0 ? r.rev : null,
    zoom: { ...DEFAULT_SETTINGS.zoom },
    doors: { ...DEFAULT_SETTINGS.doors },
    colours: { ...DEFAULT_SETTINGS.colours },
    names: { ...DEFAULT_SETTINGS.names },
    performance: { ...DEFAULT_SETTINGS.performance },
    walls: { ...DEFAULT_SETTINGS.walls },
    daylight: { ...DEFAULT_SETTINGS.daylight },
    windows: { ...DEFAULT_SETTINGS.windows },
    bad: [],
  };
  for (const d of SETTING_DEFS) {
    if (!(d.key in vals)) continue;
    const v = valueOf(d, vals[d.key]);
    if (v === null) out.bad.push(`${d.key}: ${shown(vals[d.key])} is not a ${d.kind}${d.min !== null ? ` of ${d.min} to ${d.max}${d.kind === "text" ? " characters" : ""}` : d.kind === "colour" ? " #rrggbb" : ""}; kept ${shown(fallbackOf(d))}`);      // not-text: kept in `bad`, which no part of the page shows
    else (out[d.part] as Record<string, number | string>)[d.field] = v;
  }
  if (!(out.zoom.furniture > out.zoom.rooms)) {
    out.bad.push(`zoom.furniture_from_px (${out.zoom.furniture}) is not above zoom.rooms_from_px (${out.zoom.rooms}); kept both at ${DEFAULT_SETTINGS.zoom.rooms} and ${DEFAULT_SETTINGS.zoom.furniture}`);      // not-text: kept in `bad`, which no part of the page shows
    out.zoom = { ...DEFAULT_SETTINGS.zoom };
  }
  return out;
}

/** Whether two settings draw and name the same (the revision aside). */
export const sameSettings = (a: Settings, b: Settings): boolean =>
  JSON.stringify([a.zoom, a.doors, a.colours, a.names, a.performance, a.walls, a.daylight, a.windows, a.bad]) === JSON.stringify([b.zoom, b.doors, b.colours, b.names, b.performance, b.walls, b.daylight, b.windows, b.bad]);

// ---------------------------------------------------------------------------------------- the values in use now --

let now: Settings = DEFAULT_SETTINGS;
/** The settings in use, for words made outside a render (React reads them through SettingsContext). */
export const settingsNow = (): Settings => now;
export function setSettingsNow(s: Settings): void {
  now = s;
}

// ------------------------------------------------------------------------------------------------------- helpers --

/** "design sheet" -> "Design sheet": a name at the start of a sentence or as a title. */
export const cap = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** A name as a drawer's title: its first word plain and the rest in bold ("Design **sheet**"); a name of one word all
 *  in bold. */
export function titleParts(name: string): { head: string; rest: string } {
  const words = cap(name).split(/\s+/).filter(Boolean);
  return words.length > 1 ? { head: words[0], rest: words.slice(1).join(" ") } : { head: "", rest: words[0] ?? "" };
}

/** The type key ("1r" to "5r") of an apartment type by its name ("2r", "2 R") or, else, its id ("t2"); null for a type
 *  the settings do not colour. */
export function typeKeyOf(x: { name?: string | null; typeName?: string | null; id?: string | null; typeId?: string | null }): TypeKey | null {
  const name = x.name ?? x.typeName ?? "";
  const m = /^\s*([1-5])\s*r\s*$/i.exec(name);
  if (m) return `${m[1]}r` as TypeKey;
  const id = x.id ?? x.typeId ?? "";
  const k = name ? null : /^t([1-5])$/.exec(id);
  return k ? (`${k[1]}r` as TypeKey) : null;
}

/** The colour an apartment type is drawn in: its setting, or its own colour for a type the settings do not colour. */
export function typeColour(s: Settings, x: { name?: string | null; typeName?: string | null; id?: string | null; typeId?: string | null; color?: string | null }, fallback = "#c2c0b6"): string {
  const k = typeKeyOf(x);
  return k ? s.colours[k] : x.color ?? fallback;
}

/** Apartment types with the colours of the settings (for the type list and the mix strip; the project keeps its own). */
export const typesColoured = <T extends { name: string; id: string; color: string }>(types: T[], s: Settings): T[] => types.map((x) => ({ ...x, color: typeColour(s, x) }));

/** Her canvas's floor layouts with every unit in its type's colour of the settings (what is drawn; the subdivision
 *  stored keeps its own). */
export function layoutsColoured<L extends { units: { typeName?: string; typeId?: string; color: string }[] }>(layouts: L[], s: Settings): L[] {
  return layouts.map((l) => ({ ...l, units: l.units.map((u) => ({ ...u, color: typeColour(s, { typeName: u.typeName, typeId: u.typeId, color: u.color }) })) }));
}

// ----------------------------------------------------------------------------------- the change line in the chat --

/** A change of the settings under the orchestrator's reply (chat_state's card `settings`, EXTEND.md 1.5). */
export type SettingsCard = {
  id: string;
  text: string;
  undone: string | null;
  can_undo: boolean;
  undo_of: string | null;
  changed_again: { key: string; by: string | null }[];
};

/** A card `settings` of a turn as the page reads it, or null when it carries no change. */
export function settingsCardOf(raw: unknown): SettingsCard | null {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const s = r && r.settings && typeof r.settings === "object" ? (r.settings as Record<string, unknown>) : null;
  const id = typeof s?.id === "string" ? s.id : typeof r?.id === "string" ? r.id : null;
  if (!s || !id) return id ? { id, text: textsIn(CHAT).settingsUnreadable(id), undone: null, can_undo: false, undo_of: null, changed_again: [] } : null;
  const again = Array.isArray(s.changed_again) ? s.changed_again : [];
  return {
    id,
    text: typeof s.text === "string" ? s.text : textsIn(CHAT).settingsChanged(id),
    undone: typeof s.undone === "string" ? s.undone : null,
    can_undo: s.can_undo === true,
    undo_of: typeof s.undo_of === "string" ? s.undo_of : null,
    changed_again: again
      .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
      .map((x) => ({ key: String(x.key ?? ""), by: typeof x.by === "string" ? x.by : null })),
  };
}

/** What the line shows after its text: Undo, "undone", or the keys changed again since (no Undo left). */
export function settingsLineEnd(c: SettingsCard): { undo: boolean; note: string | null } {
  if (c.undone) return { undo: false, note: textsIn(CHAT).undoneWord };
  if (c.can_undo) return { undo: true, note: null };
  if (c.undo_of) return { undo: false, note: null };
  return { undo: false, note: c.changed_again.length ? textsIn(CHAT).changedAgain(c.changed_again) : null };
}
