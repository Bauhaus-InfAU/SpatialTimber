// The Performance panel's texts, English and German: General, Program and structure (Program fit, Structure,
// Material), Architectural quality with its analyses, each line's name, its headline and value words, the words of a
// line's mark and target, the requests the panel puts into the chat box, and the words a measure writes on the plan
// (its legend, an apartment's tag). See common.ts for how the texts of the page are laid out.
//
// What comes from the server is said by its code where it has one (texts/server.ts): a unit spec's words (`codes` of
// `units`: Raum, Räume, "mit unbelichteter Fläche"), a reason (`why_code`), `no_tool_code`. Three things the server
// sends without a code are worded here by what they are, so the panel reads German as a whole: a line's name (by the
// line's id, LINE_DE), a row's unit of a count (UNIT_DE) and a target's words ("at most 12 %", `targetSaid`). A line
// this table does not know (a project's own) keeps the name its measures file gives it.
//
// English reads as it always did, its numbers included (`nw` keeps the panel's own way of writing them); German
// writes them through ui's `num`.
import { getLang, list, num, plural, texts, aptType, roomLabel } from "@spatialtimber/ui/lang";
import type { Lang } from "@spatialtimber/ui/lang";
import { said, serverTables } from "./server";
import type { Code } from "./server";

// ---- numbers --------------------------------------------------------------------------------------------------------

/** A number as the panel writes it: a whole number as it is, else one decimal from 1 up ("87.0", "2.4"), two below
 *  ("0.32"); German with its decimal comma. */
export function nw(v: number, l: Lang = getLang()): string {
  if (l === "de") return Number.isInteger(v) ? num(v, 0, "de") : Math.abs(v) >= 1 ? num(v, 1, "de") : String(Math.round(v * 100) / 100).replace(".", ",");
  if (Number.isInteger(v)) return String(v);
  return Math.abs(v) >= 1 ? v.toFixed(1) : String(Math.round(v * 100) / 100);
}
/** A share in %, with one decimal at most: "41.7 %", "2 %"; German "41,7 %". */
export function pw(v: number, l: Lang = getLang()): string {
  const s = String(Math.round(v * 1000) / 10);
  return `${l === "de" ? s.replace(".", ",") : s} %`;
}
/** A number written with a point, in the language shown ("0.16" -> "0,16"). */
export const dot = (s: string, l: Lang = getLang()): string => (l === "de" ? s.replace(/(\d)\.(\d)/g, "$1,$2") : s);

// ---- names by id ----------------------------------------------------------------------------------------------------

/** The lines of the standard's measures file by id (the server sends their English titles without a code). */
const LINE_DE: Readonly<Record<string, string>> = {
  check: "Prüfung",
  "apartment-type-drawn": "Wohnungstyp wie gezeichnet",
  "net-floor-area": "Nettoraumfläche",
  "room-area": "Fläche jedes Raums",
  "room-width": "Abmessungen jedes Raums",
  "room-roles": "Räume und Fläche je Raumgruppe",
  "room-count": "Anzahl der Räume",
  "wet-room-count": "Bäder und WCs",
  "kitchen-kind": "Küche",
  "sleeping-places": "Schlafplätze",
  "room-outside-wall": "Außenwand",
  "door-tree": "Erschließung",
  "apartment-furniture-score": "Möblierbarkeit",
  "daylight-depth": "Belichtung",
  "hall-share": "Fluranteil",
  "zoning-paths": "Trennung von Tag- und Schlafbereich",
  "walk-through-rooms": "Durchgangszimmer",
  "door-depth": "Privatheit der Schlafräume",
  "window-directions": "Querlüftung",
  "wet-rooms-outside-wall": "Belichtung von Bädern und WCs",
  "hall-daylight": "Belichtung des Flurs",
  "room-elongation": "Raumproportionen",
  "room-corners": "Einfache Raumformen",
  "sleeping-beside-day-zone": "Schlafräume neben dem Tagbereich",
  "north-only-rooms": "Nur nach Norden orientierte Räume",
  "interior-wall-length": "Innenwandlänge",
  "open-hall": "Offener Flur",
  "day-space-shape": "Form des Tagbereichs",
  "wall-jogs": "Wandversprünge",
  "hall-area-per-door": "Flurfläche je Tür",
  "size-relations": "Raumgrößen im Verhältnis",
  shafts: "Schächte",
};
/** The ids of the lines that have a German name here (the lines of the standard's measures file, the Check, Shafts). */
export const LINE_IDS: readonly string[] = Object.keys(LINE_DE);
/** A line's name as shown: German by its id, else (and in English) the name given. For a name that is the studio's
 *  own (the Check, a line's shown name: perfView.ts `SHOWN_TITLES`); a title of the measures file goes through
 *  `lineTitle`. */
export function lineName(id: string, name: string, l: Lang = getLang()): string {
  return l === "de" ? LINE_DE[id] ?? name : name;
}

/** The lines whose title in the measures file is not the name the studio shows the line by (perfView.ts
 *  `SHOWN_TITLES`: "Dark area." in the file, "Daylight" on its row): the German of the file's title. */
const FILE_LINE_DE: Readonly<Record<string, string>> = { "daylight-depth": "Unbelichtete Fläche" };
/** The title of a line of the measures file as the file's list shows it, in German: by its id. */
export const fileLineName = (id: string, name: string, l: Lang = getLang()): string => (l === "de" ? FILE_LINE_DE[id] ?? LINE_DE[id] ?? name : name);

/** The title of a line of the measures file (without its full stop) as a row shows it: German by its id while the
 *  title is the standard's, which the server's tables say (`english.measureline`, the titles of the standard's
 *  measures file: texts/server.ts); a title a project reworded is shown as written. A line the tables do not hold (a
 *  row that is no line of the file, as Shafts) and every line until the tables are in: by its id, as `lineName`. */
export function lineTitle(id: string, title: string, l: Lang = getLang()): string {
  if (l !== "de") return title;
  const en = serverTables(l)?.english?.measureline?.[id];
  return en !== undefined && en !== title ? title : LINE_DE[id] ?? title;
}

type MainId = "daylight-depth" | "apartment-furniture-score" | "hall-share" | "room-elongation" | "shafts";
type QualityId = MainId | "wet-rooms-outside-wall" | "walk-through-rooms";
const MAIN_EN: Record<MainId, string> = { "daylight-depth": "Daylight", "apartment-furniture-score": "Furnishability", "hall-share": "Efficiency (circulation share)", "room-elongation": "Proportions", shafts: "Shafts" };
const MAIN_DE: Record<MainId, string> = { "daylight-depth": "Belichtung", "apartment-furniture-score": "Möblierbarkeit", "hall-share": "Flächeneffizienz (Fluranteil)", "room-elongation": "Raumproportionen", shafts: "Schächte" };
const QUALITY_EN: Record<QualityId, string> = { "apartment-furniture-score": "Furnishability", "daylight-depth": "Daylight", "hall-share": "Efficiency", shafts: "Shafts", "wet-rooms-outside-wall": "Wet rooms ventilation", "walk-through-rooms": "Walk-through rooms", "room-elongation": "Proportions" };
const QUALITY_DE: Record<QualityId, string> = { "apartment-furniture-score": "Möblierbarkeit", "daylight-depth": "Belichtung", "hall-share": "Flächeneffizienz", shafts: "Schächte", "wet-rooms-outside-wall": "Lüftung der Nassräume", "walk-through-rooms": "Durchgangszimmer", "room-elongation": "Raumproportionen" };
export const MAIN_IDS = Object.keys(MAIN_EN) as MainId[];
export const QUALITY_IDS = Object.keys(QUALITY_EN) as QualityId[];

/** An object of names by id that reads the language shown at the moment a name is read. */
export function namesBy<K extends string>(ids: readonly K[], name: (id: K) => string): Readonly<Record<string, string>> {
  const o: Record<string, string> = {};
  for (const id of ids) Object.defineProperty(o, id, { get: () => name(id), enumerable: true });
  return o;
}

/** A room's name in a line of the panel: English as the server names it, German by ui's names, its number kept. */
export const roomSaid = (name: string, l: Lang = getLang()): string => (l === "de" ? roomLabel(name, name, "de") : name);
/** An apartment type in a line of the panel: "2r", German "2 Zi." (ui's `aptType`); another name stays. */
export const typeSaid = (name: string, l: Lang = getLang()): string => (l === "de" ? aptType(name, "de") : name);

/** A row's unit of a count as the server names it, by count: English as before ("1 door", "2 doors"); German by this
 *  table (the server's own German plural too), a unit it does not know as it is. */
const UNIT_DE: Readonly<Record<string, [string, string]>> = {
  rooms: ["Raum", "Räume"], doors: ["Tür", "Türen"], apartments: ["Wohnung", "Wohnungen"], places: ["Platz", "Plätze"], kitchens: ["Küche", "Küchen"],
  corners: ["Ecke", "Ecken"], halls: ["Flur", "Flure"], steps: ["Versprung", "Versprünge"],
  Räume: ["Raum", "Räume"], Wohnungen: ["Wohnung", "Wohnungen"], Küchen: ["Küche", "Küchen"], Türen: ["Tür", "Türen"], Ecken: ["Ecke", "Ecken"], Flure: ["Flur", "Flure"], Plätze: ["Platz", "Plätze"], Versprünge: ["Versprung", "Versprünge"],
};
/** Whether a unit as the server names it counts things ("places", "halls"), so 1 of them is said in the singular. */
export const isCount = (unit: string): boolean => unit in UNIT_DE;
/** The lines whose places are not places to sleep: a place where a wall jogs is a jog. */
const JOGS = "wall-jogs";
/** `line`: the row's id, where the same unit means another thing by the row (its places). */
export function unitSaid(unit: string, n: number, l: Lang = getLang(), line?: string): string {
  if (l === "de") {
    const u = line === JOGS && /^places?$/.test(unit) ? UNIT_DE.steps : UNIT_DE[unit] ?? UNIT_DE[`${unit}s`];
    return u ? u[n === 1 ? 0 : 1] : unit;
  }
  return n === 1 ? unit.replace(/s$/, "") : unit;
}
/** A word of a line's unit spec as the server sends it (`units` of a row: its unit, its two answers, its finding),
 *  said by its code (`codes`) in the language shown; null where the spec has none. */
type Spec = { unit?: string | null; units?: string | null; yes?: string | null; no?: string | null; value_unit?: string | null; finding?: { words?: string } | null } | null | undefined;
export function specWord(u: Spec, key: "unit" | "units" | "yes" | "no" | "value_unit" | "finding", l: Lang = getLang()): string | null {
  if (!u) return null;
  const text = key === "finding" ? u.finding?.words : u[key];
  if (text == null || text === "") return text ?? null;
  // the Shafts line sends its unit's codes beside the words (`units_code`), the other lines in `codes`
  const code = (u as { codes?: Record<string, Code> }).codes?.[key] ?? (u as unknown as Record<string, Code | undefined>)[`${key}_code`];
  return said(text, code, l);
}
/** German after "von": the dative plural of a unit's name ("Räume" -> "Räumen", "Bäder und WCs" -> "Bädern und WCs"). */
export const dative = (units: string): string => units.replace(/([A-ZÄÖÜ][a-zäöüß]*(?:e|er|el))(?![a-zäöüß])/g, "$1n");

/** A target's words as the server reads them from the measures line ("at most 12 %", "at least 90", "between 1 and
 *  2"), in the language shown; words of another form stay as they are. */
export function targetSaid(words: string, l: Lang = getLang()): string {
  if (l !== "de") return words;
  const w = words.trim();
  const m = /^(at most|at least|between|exactly)\s+(.*)$/i.exec(w);
  const head: Record<string, string> = { "at most": "höchstens", "at least": "mindestens", between: "zwischen", exactly: "genau" };
  const rest = (m ? m[2] : w).replace(/\band\b/g, "und").replace(/\bto\b/g, "bis");
  return dot(m ? `${head[m[1].toLowerCase()]} ${rest}` : rest, "de");
}

type Mark = "good" | "ok" | "bad" | "none";
const MARK_EN: Record<Mark, string> = { good: "good", ok: "ok", bad: "bad", none: "not marked" };
const MARK_DE: Record<Mark, string> = { good: "gut", ok: "in Ordnung", bad: "schlecht", none: "nicht markiert" };
type Stage = "outlines only" | "with the interiors' walls" | "after walls left out";
const STAGE_DE: Record<Stage, string> = { "outlines only": "nur Umrisse", "with the interiors' walls": "mit den Wänden der Grundrisse", "after walls left out": "nach entfallenen Wänden" };
type Kind = "through" | "corner" | "single" | "none";
const KIND_EN: Record<Kind, string> = { through: "through", corner: "corner", single: "single", none: "no facade" };
const KIND_DE: Record<Kind, string> = { through: "durchgesteckt", corner: "über Eck", single: "einseitig", none: "ohne Fassade" };
const DIR_DE: Record<string, string> = { N: "N", E: "O", S: "S", W: "W", NE: "NO", SE: "SO", SW: "SW", NW: "NW" };
/** A line of the panel with every number bound to its unit (German: a no-break space, so "0,32 m/m²", "3,75 m",
 *  "2 Türen" and "Kinderzimmer 1:" never part at a line's end; English "15 %", "0.32 m/m²"). */
export const unitsBound = (s: string, l: Lang = getLang()): string => (l === "de" ? s.replace(/(\p{L}) (?=\d+:)/gu, "$1\u00a0").replace(/(\d) (?=(?:m\/m²|m²|m|%|Türen|Tür|Ecken|Ecke)(?![\p{L}\d/²]))/gu, "$1\u00a0") : s.replace(/(\d) (?=(?:m\/m²|m²|m|%)(?![\p{L}\d/²]))/gu, "$1\u00a0"));
/** which end a unit is named by */
export type End = "worst" | "highest" | "lowest" | "most" | "least";
const END_DE: Record<End, string> = { worst: "schlechtester Wert", highest: "höchster Wert", lowest: "niedrigster Wert", most: "höchster Wert", least: "niedrigster Wert" };
/** how a target is missed: below or above a number, outside a range (`words`: the number or the range), a plain
 *  miss, or the line's own words */
export type Miss = { kind: "below" | "above" | "outside" | "miss" | "words"; words?: string };
const missEn = (m: Miss) => (m.kind === "below" ? `below ${m.words}` : m.kind === "above" ? `above ${m.words}` : m.kind === "outside" ? `outside ${m.words}` : m.kind === "miss" ? "miss" : m.words ?? "");
const missDe = (m: Miss) => (m.kind === "below" ? `unter ${m.words}` : m.kind === "above" ? `über ${m.words}` : m.kind === "outside" ? `außerhalb ${m.words}` : m.kind === "miss" ? "verfehlt" : m.words ?? "");

// ---- the structure's figures (studio/structureFigures.ts) and the row of figures of a measure ------------------------------

/** What is above the limit: the spots of the floors (touching cells are one), their area together, whether they are
 *  small, and the length of the carrying walls above it. */
export type Over = { spots: number; m2: number; small: boolean; wallM: number };
type LoadFacts = { floors: number; walls: number | null; highest: number; p99: number | null; over: Over };
const pc0 = (v: number) => `${Math.round(v * 100)} %`;
/** A label's first letter in capitals ("rooms" -> "Rooms"). */
export const upperFirst = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
function overParts(o: Over, l: Lang): string[] {
  const out: string[] = [];
  const de = l === "de";
  const spots = de ? plural(o.spots, "Stelle", "Stellen") : o.spots === 1 ? "spot" : "spots";
  if (o.spots && o.small) out.push(de ? `${o.spots} kleine ${spots}` : `${o.spots} small ${spots}`);
  else if (o.spots) out.push(de ? `${num(o.m2, 1, l)} m² an ${o.spots} ${spots}` : `${num(o.m2, 1, l)} m² in ${o.spots} ${spots}`);
  if (o.wallM > 0) out.push(de ? `${num(o.wallM, 1, l)} m Wand` : `${num(o.wallM, 1, l)} m of wall`);
  return out;
}
const overBrief = (o: Over, l: Lang): string => (o.spots && o.small && !(o.wallM > 0) ? String(o.spots) : overSizes(o, l));
const overSizes = (o: Over, l: Lang): string => [o.spots ? `${num(o.m2, 1, l)} m²` : "", o.wallM > 0 ? `${num(o.wallM, 1, l)} m ${l === "de" ? "Wand" : "wall"}` : ""].filter(Boolean).join(", ");
/** The sentence of what is above the limit, and that it is ringed on the plan. */
function overHow(o: Over, l: Lang): string {
  const de = l === "de";
  if (!o.spots && !(o.wallM > 0)) return de ? "Nichts liegt über der Grenze." : "Nothing is above the limit.";
  const one = o.spots === 1;
  const floors = !o.spots ? "" : de ? `${o.spots} ${o.small ? "kleine " : ""}${one ? "Stelle" : "Stellen"} der Decken (${one ? "" : "zusammen "}${num(o.m2, 1, l)} m²)` : `${o.spots} ${o.small ? "small " : ""}${one ? "spot" : "spots"} on the floors (${num(o.m2, 1, l)} m²${one ? "" : " together"})`;
  const walls = !(o.wallM > 0) ? "" : de ? `${num(o.wallM, 1, l)} m tragende Wand` : `${num(o.wallM, 1, l)} m of carrying wall`;
  const single = floors && walls ? false : one || !floors;
  const what = [floors, walls].filter(Boolean).join(de ? " und " : " and ");
  return de ? `${what} ${single ? "liegt" : "liegen"} über der Grenze, im Grundriss umrandet.` : `${what} ${single ? "is" : "are"} above the limit, ringed on the plan.`;
}
/** The average's name where the line's name alone would say something else (Daylight counts the dark floor). */
const AVERAGE_EN: Readonly<Record<string, string>> = { "daylight-depth": "Average dark floor", "hall-daylight": "Average dark floor", "hall-share": "Average hall share" };
const AVERAGE_DE: Readonly<Record<string, string>> = { "daylight-depth": "Unbelichtet im Mittel", "hall-daylight": "Unbelichtet im Mittel", "hall-share": "Fluranteil im Mittel" };
/** The word of a measure's far value: a number of things, an area, else a value. */
export type FigEnd = "highest" | "lowest" | "most" | "least" | "fewest";
const FIG_END_EN: Record<FigEnd, string> = { highest: "Highest", lowest: "Lowest", most: "Most", least: "Least", fewest: "Fewest" };
const FIG_END_DE: Record<FigEnd, string> = { highest: "Höchster Wert", lowest: "Niedrigster Wert", most: "Höchster Wert", least: "Niedrigster Wert", fewest: "Niedrigster Wert" };

const andEn = (ids: readonly string[]) => (ids.length === 1 ? ids[0] : `${ids.slice(0, -1).join(", ")} and ${ids[ids.length - 1]}`);

export const PERF = texts({
  // ---- names ----------------------------------------------------------------------------------------------------------
  mainName: [(id: MainId) => MAIN_EN[id], (id: MainId) => MAIN_DE[id]],
  qualityName: [(id: QualityId) => QUALITY_EN[id], (id: QualityId) => QUALITY_DE[id]],
  check: ["Check", "Prüfung"],

  // ---- General --------------------------------------------------------------------------------------------------------
  general: ["General", "Allgemein"],
  generalAria: ["What the building tells now", "Was das Gebäude jetzt aussagt"],
  variantTag: [(id: string) => `variant ${id}`, (id: string) => `Variante ${id}`],
  generalSummary: [(gross: string, units: string) => `${gross} gross · ${units} apts`, (gross: string, units: string) => `${gross} brutto · ${units} Whg.`],
  noOutlineYet: ["no outline yet", "noch kein Umriss"],
  m2: [(v: number) => `${String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")} m²`, (v: number) => `${num(Math.round(v), 0, "de")} m²`],
  rowRoof: ["Roof (footprint)", "Dach (Grundfläche)"],
  rowRoofTitle: ["the area of the outline, the roof the storeys stand on", "die Fläche des Umrisses, das Dach, auf dem die Geschosse stehen"],
  rowGross: [(floors: number) => `Gross floor area, ${floors} ${floors === 1 ? "storey" : "storeys"}`, (floors: number) => `Bruttogrundfläche, ${floors} ${plural(floors, "Geschoss", "Geschosse")}`],
  rowGrossTitle: ["the roof times the storeys", "Dachfläche mal Anzahl der Geschosse"],
  rowNet: ["For apartments (less cores, corridor)", "Für Wohnungen (ohne Kerne, Flur)"],
  rowNetTitle: [
    "the gross floor area less the cores, their shadow and the corridor, as the mix reckons it",
    "die Bruttogrundfläche abzüglich der Kerne, ihres Schattens und des Flurs, wie der Wohnungsmix sie ansetzt",
  ],
  rowUnits: ["Apartments the mix gives", "Wohnungen laut Wohnungsmix"],
  rowUnitsTitle: ["how many apartments of the brief's mix fit the area for apartments", "wie viele Wohnungen des vorgegebenen Wohnungsmix auf die Fläche für Wohnungen passen"],
  rowSupports: ["Supports over 6.25 m apart", "Auflager mit über 6,25 m Abstand"],
  rowSupportsTitle: ["the support points on the facade further than 6.25 m from the next", "die Auflagerpunkte an der Fassade, die weiter als 6,25 m vom nächsten entfernt sind"],
  nOfM: [(n: number, of: number) => `${n} of ${of}`, (n: number, of: number) => `${n} von ${of}`],
  nonePlaced: ["none placed", "keine gesetzt"],

  // ---- Program and structure --------------------------------------------------------------------------------------------
  programAndStructure: ["Program and structure", "Programm und Tragwerk"],
  programAndStructureAria: ["Program fit and structure", "Programmerfüllung und Tragwerk"],
  fit: ["Program fit", "Programmerfüllung"],
  structure: ["Structure", "Tragwerk"],
  material: ["Material", "Material"],
  quality: ["Architectural quality", "Architektonische Qualität"],
  afterFloor: ["after Floor", "nach Geschoss"],
  afterApartments: ["after Apartments", "nach Wohnungen"],
  afterWalls: ["after Walls", "nach Wände"],
  toCome: ["to come", "folgt"],
  /** `sep`: "; " in the whole sentence, ", " in the one line under the value */
  fitLine: [
    (n: number, fit: number | null, check: { valid: number; apartments: number } | null, sep: string) =>
      `${n} apartments drawn${sep}mix ${fit === null ? "not comparable" : `${Math.round(fit * 100)} % of the goal`}${check ? `; ${check.valid} of ${check.apartments} interiors meet the criteria` : "; the interiors: Apartments fills this"}`,
    (n: number, fit: number | null, check: { valid: number; apartments: number } | null, sep: string) =>
      `${n} ${plural(n, "Wohnung", "Wohnungen")} gezeichnet${sep}Wohnungsmix ${fit === null ? "nicht vergleichbar" : `${Math.round(fit * 100)} % des Ziels`}${check ? `; ${check.valid} von ${check.apartments} Grundrissen erfüllen die Kriterien` : "; die Grundrisse folgen mit dem Schritt Wohnungen"}`,
  ],
  fitWaits: [
    "Filled when the floor is cut into apartments: the outlines against the goal's mix, then the interiors that meet the criteria.",
    "Wird gefüllt, sobald das Geschoss in Wohnungen aufgeteilt ist: die Umrisse gegenüber dem Zielmix, dann die Grundrisse, die die Kriterien erfüllen.",
  ],
  fitHow: [
    "The share of each apartment type among the apartments drawn, against the share the programme asks for; the figure is how much of the goal the drawn mix covers.",
    "Der Anteil jedes Wohnungstyps an den gezeichneten Wohnungen, gegenüber dem Anteil, den das Programm verlangt; der Wert gibt an, wie weit der gezeichnete Wohnungsmix das Ziel abdeckt.",
  ],
  typesDrawn: ["The types drawn", "Die gezeichneten Wohnungstypen"],
  structureTakes: [(limit: string) => `the structure model takes ${limit}`, (limit: string) => `das Tragwerksmodell nimmt ${limit}`],
  /** follows the average: "16 % used on average" */
  structureUnit: ["used on average", "Ausnutzung im Mittel"],
  structureUsed: [(avg: number) => `${Math.round(avg * 100)} % used on average`, (avg: number) => `${Math.round(avg * 100)} % Ausnutzung im Mittel`],
  /** what is above the limit, in one line (studio/structureFigures.ts says when a spot is small) */
  overLimit: [
    (o: Over) => `${overParts(o, "en").join(" and ") || "nothing"} above the limit`,
    (o: Over) => `${overParts(o, "de").join(" und ") || "nichts"} über der Grenze`,
  ],
  /** in the folded run's one short line: "3 above limit", "38 m² above limit" */
  overShort: [
    (o: Over) => `${overBrief(o, "en") || "none"} above limit`,
    (o: Over) => `${overBrief(o, "de") || "nichts"} über der Grenze`,
  ],
  /** the same as a figure: "1.6 m²" */
  overSize: [(o: Over) => overSizes(o, "en") || "nothing", (o: Over) => overSizes(o, "de") || "nichts"],
  structureLine: [
    (avg: number, over: string, stage: Stage, current: boolean) => `${Math.round(avg * 100)} % used on average, ${over} (${stage})${current ? "" : "; outdated, Walls runs it again"}`,
    (avg: number, over: string, stage: Stage, current: boolean) => `${Math.round(avg * 100)} % Ausnutzung im Mittel, ${over} (${STAGE_DE[stage]})${current ? "" : "; veraltet, der Schritt Wände berechnet sie neu"}`,
  ],
  structureShort: [(over: string, current: boolean) => `${over}${current ? "" : "; outdated"}`, (over: string, current: boolean) => `${over}${current ? "" : "; veraltet"}`],
  limit: ["limit", "Grenze"],
  figFloors: ["Average, floors", "Decken im Mittel"],
  figWalls: ["Average, walls", "Wände im Mittel"],
  figOver: ["Above the limit", "Über der Grenze"],
  figFloorArea: ["Floor area", "Deckenfläche"],
  areaShare: [(m2: number, share: number) => `${num(Math.round(m2), 0, "en")} m², ${Math.round(share * 100)} %`, (m2: number, share: number) => `${num(Math.round(m2), 0, "de")} m², ${Math.round(share * 100)} %`],
  markerAverage: ["average, floors", "Decken im Mittel"],
  keyFloorArea: ["floor area", "Deckenfläche"],
  structureWaits: [
    "The share of the slab's capacity: from the outlines, then with the interiors' walls, then with walls left out. Walls fills this.",
    "Die Ausnutzung der Decke: aus den Umrissen, dann mit den Wänden der Grundrisse, dann ohne die entfallenen Wände. Wird im Schritt Wände gefüllt.",
  ],
  /** the card's i: this building's numbers in plain words; `p99` rounded up, what 99 of 100 places stay below */
  structureHow: [
    (f: LoadFacts) =>
      [
        "100 % is all a place can carry: the limit.",
        `On average the floors use ${pc0(f.floors)}${f.walls === null ? "" : ` and the carrying walls ${pc0(f.walls)}`} of it.`,
        `The highest value is ${pc0(f.highest)}${f.p99 === null ? "." : `; 99 of 100 places stay below ${pc0(f.p99)}.`}`,
        overHow(f.over, "en"),
      ].join(" "),
    (f: LoadFacts) =>
      [
        "100 % ist alles, was eine Stelle tragen kann: die Grenze.",
        `Im Mittel sind die Decken zu ${pc0(f.floors)}${f.walls === null ? "" : ` und die tragenden Wände zu ${pc0(f.walls)}`} ausgenutzt.`,
        `Die höchste Ausnutzung ist ${pc0(f.highest)}${f.p99 === null ? "." : `; 99 von 100 Stellen bleiben unter ${pc0(f.p99)}.`}`,
        overHow(f.over, "de"),
      ].join(" "),
  ],
  structureProof: ["An estimate by the structure model to compare designs, not a structural proof.", "Eine Schätzung des Tragwerksmodells zum Vergleich von Entwürfen, kein Standsicherheitsnachweis."],

  // ---- the row of figures of an opened measure (studio/unitFigures.ts) ----
  figAverage: [(line: string) => AVERAGE_EN[line] ?? "Average", (line: string) => AVERAGE_DE[line] ?? "Im Mittel"],
  figEnd: [(end: FigEnd) => FIG_END_EN[end], (end: FigEnd) => FIG_END_DE[end]],
  /** the units that miss the target ("Below 90") or have the line's finding ("With dark floor") */
  figMiss: [(m: Miss) => upperFirst(missEn(m)), (m: Miss) => upperFirst(missDe(m))],
  figShare: ["Share", "Anteil"],
  /** a count that is 0 or 1 in every unit: "With 1 hall" */
  figWith: [(value: string) => `With ${value}`, (value: string) => `Mit ${value}`],
  oneDecimal: [(v: number) => num(v, 1, "en"), (v: number) => num(v, 1, "de")],
  figPerShaft: ["Apartments per shaft", "Wohnungen je Schacht"],
  /** the line over the figures where the range is said by its words, not by two numbers */
  selectedWords: [(words: string) => `Selected: ${words}`, (words: string) => `Auswahl: ${words}`],
  runNotOfDesigns: ["its run is not of the designs in use now", "der Durchlauf gehört nicht zu den derzeit verwendeten Entwürfen"],
  percent: [(share: number) => `${Math.round(share * 100)} %`, (share: number) => `${Math.round(share * 100)} %`],
  materialValue: [(m3: number) => `${Math.round(m3)} m³`, (m3: number) => `${num(Math.round(m3), 0, "de")} m³`],
  materialLineInd: [
    (wallM: number, h: number, t: number, left: { removed: number; interior: number } | null) =>
      `cross-laminated timber of ${wallM.toFixed(1)} m of wall, ${h} m high, ${t} m thick${left ? `; ${left.removed.toFixed(2)} m of ${Math.round(left.interior)} m interior wall left out` : ""}; the decks and the CO2 come with the take-off`,
    (wallM: number, h: number, t: number, left: { removed: number; interior: number } | null) =>
      `Brettsperrholz für ${num(wallM, 1, "de")} m Wand, ${dot(String(h), "de")} m hoch, ${dot(String(t), "de")} m dick${left ? `; ${num(left.removed, 2, "de")} m von ${Math.round(left.interior)} m Innenwand entfallen` : ""}; Decken und CO2 folgen mit der Mengenermittlung`,
  ],
  materialShort: [(wallM: number) => `cross-laminated timber, ${Math.round(wallM)} m of wall`, (wallM: number) => `Brettsperrholz, ${Math.round(wallM)} m Wand`],
  materialWaits: ["The timber of the walls, from the structure run in Walls.", "Das Holz der Wände, aus dem Tragwerksdurchlauf im Schritt Wände."],
  qualityWaits: ["The indicators we still have to agree on.", "Die Kennwerte, die noch abzustimmen sind."],
  materialHow: [
    (h: number, t: number) =>
      `Walls checks which interior walls have to carry and takes the others out of the timber structure. The figure is the length taken out as a share of all interior wall: the more is out, the less timber the building needs. The timber is the length of the walls that stay, ${h} m high and ${t} m thick, as cross-laminated timber; the decks are not counted.`,
    (h: number, t: number) =>
      `Der Schritt Wände prüft, welche Innenwände tragen müssen, und nimmt die anderen aus dem Holztragwerk heraus. Der Wert ist die entfallene Länge als Anteil an allen Innenwänden: Je mehr entfällt, desto weniger Holz braucht das Gebäude. Das Holz ist die Länge der verbleibenden Wände, ${dot(String(h), "de")} m hoch und ${dot(String(t), "de")} m dick, als Brettsperrholz; die Decken sind nicht mitgezählt.`,
  ],
  legendOut: ["taken out: less timber (good)", "entfallen: weniger Holz (gut)"],
  legendKept: ["kept: carries", "verbleibend: trägt"],
  wallsOutUnit: ["walls out", "Wände entfallen"],
  timberUnit: ["timber", "Holz"],
  materialLine: [
    (m: { outM: number | null; interiorM: number | null; timberM3: number; wallM: number }, pieces: { out: number; all: number } | null) =>
      `${m.outM !== null && m.interiorM !== null ? `${m.outM.toFixed(1)} m of ${m.interiorM.toFixed(1)} m interior wall taken out${pieces ? `, ${pieces.out} of ${pieces.all} pieces` : ""}; ` : ""}${Math.round(m.timberM3)} m³ of timber in the ${m.wallM.toFixed(1)} m of wall that stay.`,
    (m: { outM: number | null; interiorM: number | null; timberM3: number; wallM: number }, pieces: { out: number; all: number } | null) =>
      `${m.outM !== null && m.interiorM !== null ? `${num(m.outM, 1, "de")} m von ${num(m.interiorM, 1, "de")} m Innenwand entfallen${pieces ? `, ${pieces.out} von ${pieces.all} Wandabschnitten` : ""}; ` : ""}${num(Math.round(m.timberM3), 0, "de")} m³ Holz in den ${num(m.wallM, 1, "de")} m Wand, die bleiben.`,
  ],
  wallOutKept: ["Interior wall taken out and kept", "Entfallene und verbleibende Innenwand"],
  mWallOut: ["m interior wall out", "m Innenwand entfallen"],
  mKept: ["m kept", "m verbleibend"],
  mOut: ["m out", "m entfallen"],
  timberSavedStays: ["Timber saved and timber of the walls that stay", "Eingespartes Holz und Holz der verbleibenden Wände"],
  m3Saved: ["m³ timber saved", "m³ Holz eingespart"],
  m3Stays: ["m³ in the walls that stay", "m³ in den verbleibenden Wänden"],
  theRun: ["The run", "Durchlauf"],
  runTag: [(structure: boolean) => (structure ? "structure" : "fill"), (structure: boolean) => (structure ? "Tragwerk" : "Wohnungen")],
  runLater: [
    (structure: boolean) => `after Floor: the building changed since this subdivision was made; its ${structure ? "structure run" : "fill"} is shown again once Floor is made on the new building.`,
    (structure: boolean) => `nach Geschoss: Das Gebäude wurde geändert, seit diese Aufteilung erstellt wurde; der ${structure ? "Tragwerksdurchlauf" : "Durchlauf"} wird wieder angezeigt, sobald Geschoss für das neue Gebäude berechnet ist.`,
  ],

  // ---- Architectural quality: the section and a measure's card ------------------------------------------------------------
  howMeasured: ["How it is measured", "So wird gemessen"],
  askAnalytics: ["Ask for an analytics task", "Analyseauftrag anfragen"],
  chatWaits: [(text: string) => `The chat waits for an answer; ask later: ${text}`, (text: string) => `Der Chat wartet auf eine Antwort; später anfragen: ${text}`],
  allN: [(n: number) => `all ${n}`, (n: number) => `alle ${n}`],
  measuresHint: ["Point at a measure to preview it on the plan, click to keep it.", "Auf einen Kennwert zeigen, um ihn im Grundriss einzublenden, klicken, um ihn zu behalten."],
  nothingDesigned: ["Nothing designed yet in the building: Apartments fills the analyses.", "Im Gebäude ist noch nichts entworfen: Der Schritt Wohnungen füllt die Analysen."],
  moreMeasures: [(n: number) => `More measures (${n})`, (n: number) => `Weitere Kennwerte (${n})`],
  changedByAgent: ["changed by the studio agent", "vom Studio-Agenten geändert"],
  goalsAndMeasures: ["Goals and measures", "Ziele und Kennwerte"],
  fromBrief: ["from the brief", "aus den Vorgaben"],
  goals: ["Goals", "Ziele"],
  measures: ["Measures", "Kennwerte"],
  // the side panel's name (ui/App.tsx); as a noun in a sentence it is "Seitenleiste Kennwerte" (glossary, version 8)
  panel: ["Performance", "Kennwerte"],
  qualitySummary: [
    (status: string, n: number) => [status.replace(/^(\d+)\/(\d+) designed/, "$1 of $2 designed"), `${n} analyses`].filter(Boolean).join(" · "),
    (status: string, n: number) => [status.replace(/^(\d+)\/(\d+) entworfen/, "$1 von $2 entworfen"), `${n} ${plural(n, "Analyse", "Analysen")}`].filter(Boolean).join(" · "),
  ],
  limitTick: [(v: string) => `${v} limit`, (v: string) => `Grenze ${v}`],
  yes: ["yes", "ja"],
  no: ["no", "nein"],
  none: ["none", "keine"],
  noValue: ["no value", "kein Wert"],
  valid: ["valid", "gültig"],
  notValid: ["not valid", "nicht gültig"],
  notJudged: ["not judged", "nicht bewertet"],

  // ---- the panel's status -------------------------------------------------------------------------------------------------
  noDesignYet: ["no design yet", "noch kein Entwurf"],
  measuring: ["measuring", "wird gemessen"],
  nothingDesignedYet: ["nothing designed yet", "noch nichts entworfen"],
  statusSeveral: [
    (designed: number, of: number, measuring: number) => `${designed}/${of} designed${measuring ? ` · measuring ${measuring}` : ""}`,
    (designed: number, of: number, measuring: number) => `${designed}/${of} entworfen${measuring ? ` · ${measuring} ${plural(measuring, "wird", "werden")} gemessen` : ""}`,
  ],

  // ---- an apartment that is not counted ---------------------------------------------------------------------------------------
  stateNotFitting: [(why: string | null) => `the design does not fit any more${why ? ` (${why})` : ""}`, (why: string | null) => `der Entwurf passt nicht mehr${why ? ` (${why})` : ""}`],
  stateNotApplicable: [(why: string | null) => `does not apply${why ? ` (${why})` : ""}`, (why: string | null) => `nicht anwendbar${why ? ` (${why})` : ""}`],
  stateFailed: [(why: string | null) => `measuring failed${why ? ` (${why})` : ""}`, (why: string | null) => `Messung fehlgeschlagen${why ? ` (${why})` : ""}`],
  noTool: ["no tool computes it", "kein Werkzeug berechnet es"],
  notComputed: ["not computed", "nicht berechnet"],

  // ---- a row's headline for several apartments ----------------------------------------------------------------------------------
  /** follows a headline: " · 3 do not apply" */
  naTail: [(n: number) => (n > 0 ? ` · ${n} do${n === 1 ? "es" : ""} not apply` : ""), (n: number) => (n > 0 ? ` · ${n} nicht anwendbar` : "")],
  measuringN: [(n: number) => `measuring ${n}`, (n: number) => `${n} ${plural(n, "wird", "werden")} gemessen`],
  measuringFailedFor: [(n: number) => `measuring failed for ${n}`, (n: number) => `Messung für ${n} fehlgeschlagen`],
  noDesignMeasured: [(na: string) => `no design measured yet${na}`, (na: string) => `noch kein Entwurf gemessen${na}`],
  allMeet: [(m: number, worst: string, na: string) => `${m} of ${m} meet · worst ${worst}${na}`, (m: number, worst: string, na: string) => `${m} von ${m} erfüllt · schlechtester Wert ${worst}${na}`],
  noneMeet: [
    (m: number, systemic: boolean, named: string, na: string) => `0 of ${m} meet · ${systemic ? "every designed apartment misses it" : named}${na}`,
    (m: number, systemic: boolean, named: string, na: string) => `0 von ${m} erfüllt · ${systemic ? "jede entworfene Wohnung verfehlt das Ziel" : named}${na}`,
  ],
  someMiss: [
    (k: number, m: number, miss: Miss, named: string, na: string) => `${k} of ${m} ${missEn(miss.kind === "outside" ? { kind: "words", words: "outside the target" } : miss)} · ${named}${na}`,
    (k: number, m: number, miss: Miss, named: string, na: string) => `${k} von ${m} ${missDe(miss.kind === "outside" ? { kind: "words", words: "außerhalb des Ziels" } : miss)} · ${named}${na}`,
  ],
  noneInApartments: [(m: number, na: string) => `none in ${m} ${m === 1 ? "apartment" : "apartments"}${na}`, (m: number, na: string) => `keine in ${m} ${plural(m, "Wohnung", "Wohnungen")}${na}`],
  roomsInApartments: [
    (rooms: number, apts: number, ids: string, na: string) => `${rooms} ${rooms === 1 ? "room" : "rooms"} in ${apts} ${apts === 1 ? "apartment" : "apartments"} · ${ids}${na}`,
    (rooms: number, apts: number, ids: string, na: string) => `${rooms} ${plural(rooms, "Raum", "Räume")} in ${apts} ${plural(apts, "Wohnung", "Wohnungen")} · ${ids}${na}`,
  ],
  worstOf: [(apt: string, value: string) => `worst ${apt}: ${value}`, (apt: string, value: string) => `schlechtester Wert ${apt}: ${value}`],
  allValue: [(value: string) => `all ${value}`, (value: string) => `alle ${value}`],
  spread: [(lo: string, hi: string) => `spread ${lo} to ${hi}`, (lo: string, hi: string) => `Spanne ${lo} bis ${hi}`],
  ofTheFloor: [(share: string) => `${share} of the floor`, (share: string) => `${share} der Fläche`],
  doNotApply: [(w: string, n: number) => `${w} · ${n} do${n === 1 ? "es" : ""} not apply`, (w: string, n: number) => `${w} · ${n} nicht anwendbar`],
  checkValid: [
    (valid: number, judged: number, bad: string, notJudged: number) => `${valid} of ${judged} valid${bad ? ` · ${bad}` : ""}${notJudged > 0 ? ` · ${notJudged} not judged` : ""}`,
    (valid: number, judged: number, bad: string, notJudged: number) => `${valid} von ${judged} gültig${bad ? ` · ${bad}` : ""}${notJudged > 0 ? ` · ${notJudged} nicht bewertet` : ""}`,
  ],
  targetZero: [", target 0", ", Ziel 0"],
  toRange: [(lo: string, hi: string) => `${lo} to ${hi}`, (lo: string, hi: string) => `${lo} bis ${hi}`],
  checkNoData: ["no data yet: no design judged", "noch keine Daten: kein Entwurf bewertet"],
  checkWhy: [(mark: Mark, valid: number, counted: number) => `${mark}: ${valid} of ${counted} valid`, (mark: Mark, valid: number, counted: number) => `${MARK_DE[mark]}: ${valid} von ${counted} gültig`],
  linesNotApply: [
    (n: number, lines: string) => `${n === 1 ? "1 line does not apply" : `${n} lines do not apply`}: ${lines}`,
    (n: number, lines: string) => `${n} ${plural(n, "Zeile", "Zeilen")} nicht anwendbar: ${lines}`,
  ],

  // ---- the header of one apartment ------------------------------------------------------------------------------------------------
  asBriefed: [(type: string) => `${type} as briefed`, (type: string) => `${typeSaid(type, "de")} wie vorgegeben`],
  drawnBriefed: [(drawn: string, briefed: string) => `${drawn} drawn, ${briefed} briefed`, (drawn: string, briefed: string) => `${typeSaid(drawn, "de")} gezeichnet, ${typeSaid(briefed, "de")} vorgegeben`],
  typeName: [(type: string) => type, (type: string) => typeSaid(type, "de")],
  areaNet: [(area: string, net: string | null) => `${area} m²${net !== null ? ` (net ${net})` : ""}`, (area: string, net: string | null) => `${dot(area, "de")} m²${net !== null ? ` (netto ${dot(net, "de")})` : ""}`],
  ventKind: [
    (kind: Kind, directions: readonly string[]) => (kind === "none" ? KIND_EN.none : `${KIND_EN[kind] ?? kind}${directions.length ? ` ${directions.join(" ")}` : ""}`),
    (kind: Kind, directions: readonly string[]) => (kind === "none" ? KIND_DE.none : `${KIND_DE[kind] ?? kind}${directions.length ? ` ${directions.map((d) => DIR_DE[d] ?? d).join(" ")}` : ""}`),
  ],
  mFacade: [(m: string) => `${m} m facade`, (m: string) => `${m} m Fassade`],
  designState: [(design: string, draft: boolean, preview: boolean) => `${design}${draft ? " · draft" : preview ? " · preview" : ""}`, (design: string, draft: boolean, preview: boolean) => `${design}${draft ? " · Zwischenstand" : preview ? " · Vorschau" : ""}`],

  // ---- a line counted in its units (rooms, sleeping rooms, halls) -------------------------------------------------------------------
  /** `units`: the unit's name for the count `n`, in the nominative */
  unitsYes: [(k: number, n: number, units: string, words: string) => `${k ? `${k} of ${n}` : `none of ${n}`} ${units} ${words}`.trim(), (k: number, n: number, units: string, words: string) => `${k} von ${n} ${n === 1 ? units : dative(units)} ${words}`.trim()],
  unitsAllMeet: [(n: number, units: string, target: string, tail: string) => `all ${n} ${units} meet ${target}${tail}`, (n: number, units: string, target: string, tail: string) => `${n === 1 ? `1 ${units} erfüllt` : `alle ${n} ${units} erfüllen`} ${target}${tail}`],
  unitsMiss: [
    (k: number, n: number, units: string, miss: Miss, tail: string) => `${k} of ${n} ${units} ${missEn(miss)}${tail}`,
    (k: number, n: number, units: string, miss: Miss, tail: string) => `${k} von ${n} ${n === 1 ? units : dative(units)} ${missDe(miss)}${tail}`,
  ],
  unitsEnd: [(end: End, unit: string, count: string) => `${unit ? `${end} ${unit} · ` : ""}${count}`, (end: End, unit: string, count: string) => `${unit ? `${END_DE[end]} ${unit} · ` : ""}${count}`],
  /** follows a headline: " · worst F1-04 Living room: 50" */
  namedTail: [(end: End, unit: string) => ` · ${end} ${unit}`, (end: End, unit: string) => ` · ${END_DE[end]} ${unit}`],
  unitFallback: [(n: number) => (n === 1 ? "unit" : "units"), (n: number) => (n === 1 ? "Einheit" : "Einheiten")],
  noUnits: ["no units", "keine Einheiten"],

  // ---- the mark of a line and its target -----------------------------------------------------------------------------------------------
  dotNoData: ["no data yet: nothing counted", "noch keine Daten: nichts gezählt"],
  dotNoValue: ["no data yet: no value to check against the target", "noch keine Daten: kein Wert zum Vergleich mit dem Ziel"],
  dotAgainst: [(mark: Mark, target: string) => `${MARK_EN[mark]} against the target: ${target}`, (mark: Mark, target: string) => `${MARK_DE[mark]} gegenüber dem Ziel: ${target}`],
  dotFinding: [(mark: Mark, words: string) => `${MARK_EN[mark]}: ${words}`, (mark: Mark, words: string) => `${MARK_DE[mark]}: ${words}`],
  dotNotJudged: [
    (target: boolean, why: string | null) => (target ? `not judged: ${why ?? "the target's unit does not match the value"}` : "not judged: the measures line states no threshold"),
    (target: boolean, why: string | null) => (target ? `nicht bewertet: ${why ?? "die Einheit des Ziels passt nicht zum Wert"}` : "nicht bewertet: Die Zeile des Kennwerts nennt keinen Schwellenwert"),
  ],
  findingWords: [(k: number, n: number, units: string, words: string) => `${k} of ${n} ${units} ${words}`.trim(), (k: number, n: number, units: string, words: string) => `${k} von ${n} ${n === 1 ? units : dative(units)} ${words}`.trim()],
  /** `source`: the name the settings give the Design Knowledge; German names the Design Brief as the glossary does.
   *  The example keeps the form the server reads a target in. */
  targetNone: [
    (source: string) => `No target: the line in the ${source} states none, so it is not marked (write one into the line, for example "Target: at most 12 %.").`,
    (_source: string) => "Kein Ziel: Die Zeile in den Entwurfsvorgaben nennt keines, deshalb wird sie nicht markiert (eines in die Zeile schreiben, zum Beispiel „Target: at most 12 %.“).",
  ],
  targetHead: [(target: string, source: string) => `Target: ${target} (${source})`, (target: string, _source: string) => `Ziel: ${target} (Entwurfsvorgaben)`],
  targetNoUnit: [(head: string, why: string | null) => `${head}, but ${why ?? "its unit does not match the value"}; not marked.`, (head: string, why: string | null) => `${head}, aber ${why ?? "seine Einheit passt nicht zum Wert"}; nicht markiert.`],
  targetNoValue: [(head: string) => `${head}; no value to check yet.`, (head: string) => `${head}; noch kein Wert zu prüfen.`],
  targetOk: [
    (head: string, worst: { apartment: string; value: string } | null) => `${head}; a miss of at most a tenth of it is ok.${worst ? ` Checked per apartment, the worst: ${worst.apartment} (${worst.value}).` : ""}`,
    (head: string, worst: { apartment: string; value: string } | null) => `${head}; eine Abweichung von höchstens einem Zehntel davon ist in Ordnung.${worst ? ` Je Wohnung geprüft, schlechtester Wert: ${worst.apartment} (${dot(worst.value, "de")}).` : ""}`,
  ],
  misses: ["misses", "verfehlt"],

  // ---- what the panel puts into the chat box ---------------------------------------------------------------------------------------------
  theBuilding: ["the building", "das Gebäude"],
  floorN: [(n: number) => `floor ${n}`, (n: number) => `Geschoss ${n}`],
  theSelection: ["the selection", "die Auswahl"],
  idsAnd: [(ids: readonly string[]) => andEn(ids), (ids: readonly string[]) => list([...ids], "de")],
  designRequestOne: [(apt: string) => `Please start a design task for ${apt}.`, (apt: string) => `Bitte einen Entwurfsauftrag für ${apt} starten.`],
  designRequest: [
    (words: string, ids: readonly string[]) => `Please start design tasks for the apartments of ${words} that have no design yet${ids.length ? ` (${andEn(ids)})` : ""}.`,
    (words: string, ids: readonly string[]) => `Bitte Entwurfsaufträge für die Wohnungen starten, die noch keinen Entwurf haben (Bereich: ${words}${ids.length ? `; ${list([...ids], "de")}` : ""}).`,
  ],
  analyticsRequest: [(title: string, words: string) => `Please compute '${title}' for ${words} (an analytics task).`, (title: string, words: string) => `Bitte „${title}“ für ${words} berechnen (ein Analyseauftrag).`],

  // ---- a measure on the plan --------------------------------------------------------------------------------------------------------------
  legendCheck: [(title: string, n: number) => (n ? `${title}: ${n} not valid` : `${title}: all valid`), (title: string, n: number) => (n ? `${title}: ${n} nicht gültig` : `${title}: alle gültig`)],
  legendIssues: [
    (title: string, bad: number) => (bad ? `${title}: ${bad} apartment${bad !== 1 ? "s" : ""}` : `${title}: no issues`),
    (title: string, bad: number) => (bad ? `${title}: ${bad} ${plural(bad, "Wohnung", "Wohnungen")}` : `${title}: keine Hinweise`),
  ],
  /** the legend chip of a line the plan's colours show (no items of its own), and a draft counted in a legend */
  legendColoured: [(title: string, n: number) => `${title}: ${n} coloured`, (title: string, n: number) => `${title}: ${n} eingefärbt`],
  legendDraft: [(apartment: string) => `${apartment} draft`, (apartment: string) => `${apartment} Zwischenstand`],
  afterSaving: ["after saving", "nach dem Speichern"],
  measuredAfterSaving: ["measured after saving", "wird nach dem Speichern gemessen"],
  noLongerFits: ["no longer fits", "passt nicht mehr"],
  failed: ["failed", "fehlgeschlagen"],
  notApplicableShort: ["n/a", "entfällt"],
  farFromTarget: ["far from the target", "weit vom Ziel"],
  inTargetRange: ["in the target's range", "im Zielbereich"],
  furniturePerRoom: ["Furniture score per room", "Möblierbarkeit je Raum"],
  rampPoor: [(end: string) => `poor ${end}`, (end: string) => `schlecht ${end}`],
  rampGood: [(end: string) => `${end} good`, (end: string) => `${end} gut`],
  /** the legend of a measure with one value for every room or apartment it counts */
  rampOne: [(value: string, about: boolean) => `${about ? "about " : ""}${value} everywhere`, (value: string, about: boolean) => `überall ${about ? "rund " : ""}${value}`],
  reach: [(poor: string, good: string) => `wet rooms: pale ${poor}, clay ${good}`, (poor: string, good: string) => `Nassräume: Hell ${poor}, Tonrot ${good}`],
  shaft: ["shaft", "Schacht"],
  drain: ["drain to its shaft", "Leitung zum Schacht"],
  issueTitle: [
    (apt: string, words: string, room: boolean) => `${apt} · ${words}: click selects ${room ? "the room" : "the apartment"} for the chat, Shift adds`,
    (apt: string, words: string, room: boolean) => `${apt} · ${words}: Klick wählt ${room ? "den Raum" : "die Wohnung"} für den Chat, Umschalt fügt hinzu`,
  ],
  overlayLayer: ["Overlay", "Überlagerung"],
  overlayLayerTitle: ["The issues of the row that is open or pinned in the numbers, on the plan", "Die Hinweise der Zeile, die in den Kennwerten geöffnet oder angeheftet ist, im Grundriss"],
  paintLayer: ["Measure colours", "Farben des Kennwerts"],
  paintLayerTitle: [
    "The analysis shown on a neutral plan, each room (or apartment) on the measure ramp: good clay, poor oat",
    "Die angezeigte Analyse auf einem neutralen Grundriss, jeder Raum (oder jede Wohnung) auf der Farbskala des Kennwerts: gut Tonrot, schlecht Hell",
  ],
});
