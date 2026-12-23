// The Options panel's texts, English and German (the second panel on the right: ui/OptionsPanel.tsx,
// studio/options.ts, building/ranking.ts, and the panel's lines in ui/App.tsx). See common.ts for how the texts of the
// page are laid out.
//
// The words follow ui's glossary: the panel is "Varianten", an option a "Variante"; a floor plan (the apartments of a
// floor) is a "Geschossgrundriss", an interior (an apartment with its rooms) a "Grundriss", as the frame says them; the
// measures are Möblierbarkeit, Zuschnitt, Tragwerk and the Gesamtwert, with the ranked list's heads "ges.", "möbl.",
// "Zuschn.", "Trag.". A tag is kept by its English id in the rows (the logic and its tests read it) and said through
// `tag`; a word the archive's part gives ("new", "in archive") passes through as it comes.
import { aptType, num, pct, plural, texts, unit } from "@spatialtimber/ui/lang";

type SectionId = "archive" | "generated" | "project" | "history";
type FloorKey = "rank" | "furnishable" | "shape" | "structure";
type AptKey = "furnishability" | "daylight" | "efficiency";
type Ranking = "none" | "scoring" | "structure" | "best" | "ranked" | "failed" | string;
type FitId = "generated" | "shape" | "stretched" | "similar";
type NotYes = { unit: string; type: string; verdict: string };

const SECTION_EN: Record<SectionId, string> = { archive: "Archive", generated: "Generated", project: "This project", history: "History" };
const SECTION_DE: Record<SectionId, string> = { archive: "Archiv", generated: "Generiert", project: "Dieses Projekt", history: "Verlauf" };
const TAG_DE: Record<string, string> = { "in use": "verwendet", "filled before": "schon mit Grundrissen", "used before": "früher verwendet", mirrored: "gespiegelt", picked: "gewählt" };
const FLOOR_EN: Record<FloorKey, string> = { rank: "all", furnishable: "furn.", shape: "shape", structure: "struct." };
const FLOOR_DE: Record<FloorKey, string> = { rank: "ges.", furnishable: "möbl.", shape: "Zuschn.", structure: "Trag." };
const FLOOR_SORT_EN: Record<FloorKey, string> = {
  rank: "The rank's total: furnishable, shape and structure weighted. Click for the ranked order.",
  furnishable: "Sort by furnishable: the apartments with an interior in the archive",
  shape: "Sort by shape",
  structure: "Sort by structure",
};
const FLOOR_SORT_DE: Record<FloorKey, string> = {
  rank: "Gesamtwert der Rangfolge: Möblierbarkeit, Zuschnitt und Tragwerk gewichtet. Klick: Reihenfolge nach Rang.",
  furnishable: "Nach Möblierbarkeit sortieren: die Wohnungen mit einem Grundriss im Archiv",
  shape: "Nach Zuschnitt sortieren",
  structure: "Nach Tragwerk sortieren",
};
const PART_EN: Record<Exclude<FloorKey, "rank">, string> = { furnishable: "furnishable", shape: "shape", structure: "structure" };
const PART_DE: Record<Exclude<FloorKey, "rank">, string> = { furnishable: "Möblierbarkeit", shape: "Zuschnitt", structure: "Tragwerk" };
const APT_EN: Record<AptKey, [string, string, string, string]> = {
  furnishability: ["Furnishability", "furn.", "Sort by furnishability: the furniture score, 0 to 100", "the furniture score of its rooms, 0 to 100"],
  daylight: ["Daylight", "daylight", "Sort by daylight: the share of the floor in daylight", "the share of its floor within reach of daylight"],
  efficiency: ["Efficiency", "effic.", "Sort by efficiency: the share of the floor that is rooms, not hall", "the share of its floor that is rooms, not hall"],
};
const APT_DE: Record<AptKey, [string, string, string, string]> = {
  furnishability: ["Möblierbarkeit", "möbl.", "Nach Möblierbarkeit sortieren: die Punktzahl der Möblierbarkeit, 0 bis 100", "die Punktzahl der Möblierbarkeit seiner Räume, 0 bis 100"],
  daylight: ["Belichtung", "Belicht.", "Nach Belichtung sortieren: der belichtete Anteil der Fläche", "der Anteil seiner Fläche, den das Tageslicht erreicht"],
  efficiency: ["Flächeneffizienz", "Effiz.", "Nach Flächeneffizienz sortieren: der Anteil der Fläche, der Raum ist und nicht Flur", "der Anteil seiner Fläche, der Raum ist und nicht Flur"],
};
const ORDER_EN: Record<string, string> = {
  ranked: "best first",
  best: "best first (the best is certain; the others' structure scores still coming)",
  scoring: "best first so far (ranking ...)",
  structure: "best first so far (ranking ...)",
  failed: "in the generator's order (the ranking failed)",
};
const ORDER_DE: Record<string, string> = {
  ranked: "der beste zuerst",
  best: "der beste zuerst (der beste steht fest; die Tragwerksbewertung der anderen folgt noch)",
  scoring: "der bisher beste zuerst (Rangfolge wird ermittelt ...)",
  structure: "der bisher beste zuerst (Rangfolge wird ermittelt ...)",
  failed: "in der Reihenfolge des Generators (die Rangfolge ist fehlgeschlagen)",
};
const FIT_EN: Record<FitId, string> = { generated: "generated", shape: "own shape", stretched: "stretched", similar: "similar shape" };
const FIT_DE: Record<FitId, string> = { generated: "generiert", shape: "eigener Zuschnitt", stretched: "angepasst (gestreckt)", similar: "ähnlicher Zuschnitt" };
const VERDICT_DE: Record<string, string> = { yes: "möblierbar", maybe: "bedingt", none: "keiner", no: "keiner" };
const EMPTY_EN: Record<SectionId, string> = {
  archive: "No interior from the archive was placed in this apartment yet: Fill places one.",
  generated: "No layout of the Layout Generator for this apartment yet.",
  project: "No edit of yours and no proposal of an agent for this apartment yet.",
  history: "No history yet.",
};
const EMPTY_DE: Record<SectionId, string> = {
  archive: "In diese Wohnung wurde noch kein Grundriss aus dem Archiv eingesetzt: Der Schritt Wohnungen setzt einen ein.",
  generated: "Für diese Wohnung gibt es noch keinen Grundriss des Layout Generator.",
  project: "Für diese Wohnung gibt es noch keine Bearbeitung von Hand und keinen Vorschlag eines Agenten.",
  history: "Noch kein Verlauf.",
};

export const OPTIONS = texts({
  // ---- names by id ----------------------------------------------------------------------------------------------
  panel: ["Options", "Varianten"],
  // what the page says after Apply (ui/App.tsx)
  appliedFloor: [
    (id: string, key: string) => `${id} (${key}) is in use: Apartments and Walls are empty until they run for it`,
    (id: string, key: string) => `${id} (${key}) wird verwendet: Die Schritte Wohnungen und Wände bleiben leer, bis sie dafür berechnet werden`,
  ],
  appliedDesign: [(label: string, apartment: string) => `${label} is in use for ${apartment}, which is now locked: Walls is out of date`, (label: string, apartment: string) => `${label} ist in ${apartment} eingesetzt, die Wohnung ist jetzt gesperrt: Der Schritt Wände ist veraltet`],
  sectionName: [(id: SectionId) => SECTION_EN[id], (id: SectionId) => SECTION_DE[id]],
  /** a row's tag by its id (the id is its English); a word of another part passes through */
  tag: [(id: string) => id, (id: string) => TAG_DE[id] ?? id],
  inUse: ["in use", "verwendet"],
  floorHead: [(k: FloorKey) => FLOOR_EN[k], (k: FloorKey) => FLOOR_DE[k]],
  /** the same heads beside a plan row's bars (the English leaves the full stop of "struct." out there) */
  floorBar: [(k: string) => (k === "structure" ? "struct" : FLOOR_EN[k as FloorKey] ?? k), (k: string) => FLOOR_DE[k as FloorKey] ?? k],
  floorSortTitle: [(k: FloorKey) => FLOOR_SORT_EN[k], (k: FloorKey) => FLOOR_SORT_DE[k]],
  partName: [(k: Exclude<FloorKey, "rank">) => PART_EN[k], (k: Exclude<FloorKey, "rank">) => PART_DE[k]],
  aptName: [(k: AptKey) => APT_EN[k][0], (k: AptKey) => APT_DE[k][0]],
  aptShort: [(k: AptKey) => APT_EN[k][1], (k: AptKey) => APT_DE[k][1]],
  aptSortTitle: [(k: AptKey) => APT_EN[k][2], (k: AptKey) => APT_DE[k][2]],
  aptTitle: [(k: AptKey) => APT_EN[k][3], (k: AptKey) => APT_DE[k][3]],

  // ---- a floor plan's row (studio/options.ts) -------------------------------------------------------------------------
  optionOf: [(i: number, n: number) => `option ${i} of ${n}`, (i: number, n: number) => `Variante ${i} von ${n}`],
  madeGenerated: ["generated", "generiert"],
  madeWalls: ["agent: walls moved", "Agent: Wände verschoben"],
  madeEdit: ["your edit of the outlines", "Umrisse von Hand bearbeitet"],
  made: ["made", "erstellt"],
  withInterior: [(designed: number, apartments: number) => `${designed} of ${apartments} with an interior`, (designed: number, apartments: number) => `${designed} von ${apartments} mit Grundriss`],
  rankTotalTitle: ["the rank's total: furnishable, shape and structure weighted", "Gesamtwert der Rangfolge: Möblierbarkeit, Zuschnitt und Tragwerk gewichtet"],
  rankTotalTaken: ["the rank's total when this floor plan was taken", "Gesamtwert der Rangfolge, als dieser Geschossgrundriss übernommen wurde"],
  partTaken: [(k: Exclude<FloorKey, "rank">) => `${PART_EN[k]} when it was taken, of 100`, (k: Exclude<FloorKey, "rank">) => `${PART_DE[k]} bei der Übernahme, von 100`],
  /** a score 0 to 1 written with two decimals ("0.67", "0,67"), and out of 100 ("92") */
  total: [(v: number) => num(v, 2, "en"), (v: number) => num(v, 2, "de")],
  of100: [(v: number) => num(Math.round(v * 100), 0, "en"), (v: number) => num(Math.round(v * 100), 0, "de")],

  // ---- the three scores of a generated floor plan (building/ranking.ts) ---------------------------------------------------
  notAvailable: ["n/a", "entfällt"],
  /** the same beside a plan row's bars (a 34 px column): the German word does not fit there, so a dash, and the word leads the label's tooltip */
  notAvailableBar: ["n/a", "–"],
  notAvailableWhy: [(why: string) => why, (why: string) => (why ? `entfällt: ${why}` : "entfällt")],
  /** the head of a table's lead column (the small plan) */
  planHead: ["plan", "Plan"],
  interiorHead: ["interior", "Grundriss"],
  furnTitle: [
    (yes: number, apartments: number, maybe: number, none: number, notYes: readonly NotYes[]) =>
      `${yes} of ${apartments} apartments have an interior in the archive for exactly their arrangement` +
      (maybe ? `, ${maybe} only for their outline (maybe)` : "") +
      (none ? `, ${none} none` : "") +
      (notYes.length ? `: ${notYes.map((x) => `${x.unit} (${x.type}, ${x.verdict})`).join(", ")}` : ""),
    (yes: number, apartments: number, maybe: number, none: number, notYes: readonly NotYes[]) =>
      `${yes} von ${apartments} Wohnungen haben im Archiv einen Grundriss für genau ihren Zuschnitt` +
      (maybe ? `, ${maybe} nur für ihren Umriss (bedingt)` : "") +
      (none ? `, ${none} keinen` : "") +
      (notYes.length ? `: ${notYes.map((x) => `${x.unit} (${aptType(x.type, "de")}, ${VERDICT_DE[x.verdict] ?? x.verdict})`).join(", ")}` : ""),
  ],
  shapeTitle: [
    (value: number, p: { compact: number; corners: number; facade: number; depth: number }, weakest: { unit: string; type: string; value: number } | null) =>
      `shape ${Math.round(value * 100)} of 100: compact ${Math.round(p.compact * 100)}, corners ${Math.round(p.corners * 100)}, facade per room ${Math.round(p.facade * 100)}, depth ${Math.round(p.depth * 100)}` +
      (weakest ? `; weakest ${weakest.unit} (${weakest.type}) ${Math.round(weakest.value * 100)}` : ""),
    (value: number, p: { compact: number; corners: number; facade: number; depth: number }, weakest: { unit: string; type: string; value: number } | null) =>
      `Zuschnitt ${Math.round(value * 100)} von 100: Kompaktheit ${Math.round(p.compact * 100)}, Ecken ${Math.round(p.corners * 100)}, Fassade je Raum ${Math.round(p.facade * 100)}, Tiefe ${Math.round(p.depth * 100)}` +
      (weakest ? `; schwächste Wohnung ${weakest.unit} (${aptType(weakest.type, "de")}) ${Math.round(weakest.value * 100)}` : ""),
  ],
  noApartments: ["no apartments", "keine Wohnungen"],
  structureTitle: [
    (value: number, outline: { max_util: number; p99_util: number } | null, standin: boolean) =>
      `structure ${Math.round(value * 100)} of 100 from the surrogate on the bare subdivision${outline ? `: highest load ${num(outline.max_util, 2, "en")}, typical (99 %) ${num(outline.p99_util, 2, "en")}` : ""}${standin ? " (stand-in engine, not the surrogate)" : ""}`,
    (value: number, outline: { max_util: number; p99_util: number } | null, standin: boolean) =>
      `Tragwerk ${Math.round(value * 100)} von 100 aus dem Tragwerksmodell für die Aufteilung ohne Grundrisse${outline ? `: höchste Ausnutzung ${num(outline.max_util, 2, "de")}, typische Spitzenausnutzung (99 %) ${num(outline.p99_util, 2, "de")}` : ""}${standin ? " (Ersatzverfahren, nicht das Tragwerksmodell)" : ""}`,
  ],
  structurePending: [(queue: number) => `structure: computing (${queue} ahead)`, (queue: number) => `Tragwerk: wird berechnet (${queue} davor)`],
  structureOff: [(why: string) => `structure not available${why ? `: ${why}` : ""}`, (why: string) => `Tragwerk nicht verfügbar${why ? `: ${why}` : ""}`],

  // ---- an interior's row (studio/options.ts) ----------------------------------------------------------------------------
  fit: [(id: FitId) => FIT_EN[id], (id: FitId) => FIT_DE[id]],
  whereGenerator: ["Layout Generator", "Layout Generator"],
  whereArchive: ["archive", "Archiv"],
  whereProject: [(subdivision: string | null) => `this project${subdivision ? `, ${subdivision}` : ""}`, (subdivision: string | null) => `dieses Projekt${subdivision ? `, ${subdivision}` : ""}`],
  yourEdit: ["your edit", "von Hand bearbeitet"],
  theFill: ["the fill", "Durchlauf der Wohnungen"],
  agentNamed: [(name: string) => `agent ${name}`, (name: string) => `Agent ${name}`],
  otherOutline: ["drawn for another outline", "für einen anderen Umriss gezeichnet"],
  notListed: ["not listed for this outline", "für diesen Umriss nicht aufgeführt"],
  fillOf: [(ref: string) => `fill ${ref}`.trim(), (ref: string) => `Durchlauf ${ref}`.trim()],
  carriedFrom: [(from: string) => `carried from ${from}`, (from: string) => `mitgeführt aus ${from}`],
  change: ["change", "Änderung"],
  now: ["Now", "Jetzt"],
  scoreOf100: [(score: number) => `${Math.round(score)} / 100`, (score: number) => `${Math.round(score)} / 100`],
  daylit: [(share: number) => `${pct(share, 0, "en")} daylit`, (share: number) => `${pct(share, 0, "de")} belichtet`],
  roomsShare: [(share: number) => `${pct(share, 0, "en")} rooms`, (share: number) => `${pct(share, 0, "de")} Räume`],
  share: [(share: number) => pct(share, 0, "en"), (share: number) => pct(share, 0, "de")],

  // ---- the chat's chips of the panel ------------------------------------------------------------------------------------
  chipFloor: ["Floor plans", "Geschossgrundrisse"],
  chipApartment: [(apartment: string) => `Options ${apartment}`, (apartment: string) => `Varianten ${apartment}`],
  chipFloorTitle: ["Options is open on the floor plan options of the building in use", "Varianten zeigt die Geschossgrundrisse des verwendeten Gebäudes"],
  chipApartmentTitle: [(apartment: string) => `Options is open on the interior options of apartment ${apartment}`, (apartment: string) => `Varianten zeigt die Grundrisse der Wohnung ${apartment}`],
  chipPick: [(label: string) => label.replace(/^floor plan /, "plan "), (label: string) => label],
  chipPickTitle: [
    (picked: boolean, label: string) => `${picked ? "Picked" : "Previewed"} in Options, not applied: ${label}`,
    (picked: boolean, label: string) => `In Varianten ${picked ? "gewählt" : "als Vorschau gezeigt"}, nicht übernommen: ${label}`,
  ],

  // ---- the panel ----------------------------------------------------------------------------------------------------
  floorPlanOf: [(label: string) => `floor plan ${label}`, (label: string) => `Geschossgrundriss ${label}`],
  order: [(ranking: Ranking) => ORDER_EN[ranking] ?? "in the generator's order", (ranking: Ranking) => ORDER_DE[ranking] ?? "in der Reihenfolge des Generators"],
  emptyGenerating: ["Generating; the floor plans come here.", "Wird generiert; die Geschossgrundrisse erscheinen hier."],
  emptyGenerated: [
    "Nothing generated in this session yet: Generate (or Run) lists the floor plans here, best first.",
    "In dieser Sitzung wurde noch nichts generiert: „Generieren“ (oder „Berechnen“) listet die Geschossgrundrisse hier auf, der beste zuerst.",
  ],
  emptyProject: ["No floor plan of this project was edited by you or proposed by an agent yet.", "Noch kein Geschossgrundriss dieses Projekts wurde von Hand bearbeitet oder von einem Agenten vorgeschlagen."],
  emptyHistory: ["No floor plan was used on this building yet.", "Für dieses Gebäude wurde noch kein Geschossgrundriss verwendet."],
  readingFloorPlans: ["Reading the project's floor plans ...", "Die Geschossgrundrisse des Projekts werden gelesen ..."],
  floorPlans: ["Floor plans", "Geschossgrundrisse"],
  floorLead: [
    "Nothing selected: the floor plans of this building. Point at one to see it on the plan, click to pick it; Apply makes it the design.",
    "Nichts gewählt: die Geschossgrundrisse dieses Gebäudes. Zeigen Sie auf einen, um ihn im Grundriss zu sehen, ein Klick wählt ihn; „Übernehmen“ macht ihn zum Entwurf.",
  ],
  floorCountRanked: [(n: number, order: string) => `${n} floor plans, ${order}`, (n: number, order: string) => `${n} ${plural(n, "Geschossgrundriss", "Geschossgrundrisse")}, ${order}`],
  floorCountSorted: [(n: number, head: string) => `${n} floor plans, the highest ${head} first`, (n: number, head: string) => `${n} ${plural(n, "Geschossgrundriss", "Geschossgrundrisse")}, höchster Wert ${head} zuerst`],
  none: ["none", "keine"],
  apartmentHead: [(apartment: string) => `Apartment ${apartment}`, (apartment: string) => `Wohnung ${apartment}`],
  apartmentLead: [
    (line: string) => `${line ? `${line} · ` : ""}its interiors. Point at one to see it in the apartment, click to pick it; applying one makes only Walls out of date.`,
    (line: string) => `${line ? `${line} · ` : ""}ihre Grundrisse. Zeigen Sie auf einen, um ihn in der Wohnung zu sehen, ein Klick wählt ihn; mit der Übernahme veraltet nur der Schritt Wände.`,
  ],
  emptyApt: [(id: SectionId) => EMPTY_EN[id], (id: SectionId) => EMPTY_DE[id]],
  nothingToChoose: [
    "Nothing to choose from yet. Fill places an interior from the archive, the studio agent can propose one, or you draw one. Each arrives here as an option.",
    "Noch keine Auswahl. Der Schritt Wohnungen setzt einen Grundriss aus dem Archiv ein, der Studio-Agent kann einen vorschlagen, oder Sie zeichnen einen. Jeder erscheint hier als Variante.",
  ],
  densityInteriors: ["How the interiors are listed", "Darstellung der Grundrisse"],
  densityFloorPlans: ["How the floor plans are listed", "Darstellung der Geschossgrundrisse"],
  tiles: ["Tiles", "Kacheln"],
  plans: ["Plans", "Pläne"],
  table: ["Table", "Tabelle"],
  tilesTitle: ["Tiles: each interior as a plan with its walls, the measures of one under the grid", "Kacheln: jeder Grundriss als Plan mit seinen Wänden, die Kennwerte eines Grundrisses unter den Kacheln"],
  plansTitle: ["Plan rows: a small plan and the measure bars of each floor plan", "Planzeilen: ein kleiner Plan und die Kennwertbalken jedes Geschossgrundrisses"],
  tableAptTitle: ["The table: one line per interior with its measures as numbers", "Tabelle: eine Zeile je Grundriss mit seinen Kennwerten als Zahlen"],
  tableFloorTitle: ["The table: one line per floor plan, all on one screen", "Tabelle: eine Zeile je Geschossgrundriss, alle auf einen Blick"],
  sortBy: ["Sort by", "Sortieren nach"],
  filledBar: ["filled", "berechnet"],
  filledWord: ["filled", "mit Grundrissen"],
  filledTitle: ["A floor plan made of it has interiors: Apply brings them back", "Ein daraus erstellter Geschossgrundriss hat Grundrisse: „Übernehmen“ holt sie zurück"],
  rowInUse: [(words: string) => `${words} · the floor plan in use`, (words: string) => `${words} · der verwendete Geschossgrundriss`],
  rampNote: ["Deep orange is the highest of this list, pale the lowest.", "Kräftiges Orange ist der höchste Wert dieser Liste, Hell der niedrigste."],
  criteriaNotMet: [(n: number) => `${n} criteria not met`, (n: number) => `${n} ${plural(n, "Kriterium", "Kriterien")} nicht erfüllt`],
  criteriaMet: ["all criteria met", "alle Kriterien erfüllt"],
  thumbLabel: [(label: string, floor: number) => `Floor plan ${label}, floor ${floor}`, (label: string, floor: number) => `Geschossgrundriss ${label}, Geschoss ${floor}`],

  // ---- the panel's lines of the page (ui/App.tsx) ---------------------------------------------------------------------
  offTree: [
    "The variants are shown. Go back to the plan to choose among the options of what is selected.",
    "Der Variantenbaum wird gezeigt. Wechseln Sie zum Grundriss, um unter den Varianten der Auswahl zu wählen.",
  ],
  offBuilding: [
    "The options come with the Floor step: the floor plans of this building, then the interiors of an apartment.",
    "Die Varianten kommen mit dem Schritt Geschoss: die Geschossgrundrisse dieses Gebäudes, dann die Grundrisse einer Wohnung.",
  ],
  offView: ["The options come with the plan or the 3D view.", "Die Varianten gibt es im Grundriss und in der 3D-Ansicht."],
  letGoNote: [(label: string) => `The pick of ${label} was let go.`, (label: string) => `Die Auswahl von ${label} wurde aufgehoben.`],
  aptLine: [(type: string, area: number) => `${type} · ${unit(area, 1, "m²", "en")}`, (type: string, area: number) => `${aptType(type, "de")} · ${unit(area, 1, "m²", "de")}`],
  fillNote: [(complying: number) => `The fill found ${complying} complying for this shape.`, (complying: number) => `Der Durchlauf fand für diesen Zuschnitt ${complying}, die die Kriterien erfüllen.`],
  markDesign: [(name: string) => `Preview · ${name}`, (name: string) => `Vorschau · ${name}`],
  markFloor: [(id: string) => `Preview · ${id} · not applied`, (id: string) => `Vorschau · ${id} · nicht übernommen`],
  footPicked: ["is picked, not applied.", "ist gewählt, nicht übernommen."],
  footDesign: ["Apply puts it in the apartment: only Walls is out of date.", "„Übernehmen“ setzt ihn in die Wohnung ein: Nur der Schritt Wände veraltet."],
  footBack: ["Apply brings it back with what was made for it.", "„Übernehmen“ holt ihn zurück, mit allem, was dafür berechnet wurde."],
  footFloor: ["Apply makes it the floor plan in use: Apartments and Walls run again for it.", "„Übernehmen“ macht ihn zum verwendeten Geschossgrundriss: Wohnungen und Wände werden dafür neu berechnet."],
  footStays: ["The design in use stays in History.", "Der verwendete Entwurf bleibt im Verlauf."],
  apply: ["Apply", "Übernehmen"],
  applyTitle: ["Make it the design (Enter)", "Zum Entwurf machen (Enter)"],
  letGo: ["Let go", "Auswahl aufheben"],
  letGoTitle: ["Drop the pick: the plan shows the design in use again (Esc)", "Auswahl aufheben: Der Grundriss zeigt wieder den verwendeten Entwurf (Esc)"],
});
