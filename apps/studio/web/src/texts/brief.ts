// The Design Brief's texts, English and German: the panel on the left with its four sections. Building (the site, its
// address search, the three layers Outline, Cores and Supports, what placing a layer again did), Programme (the
// storeys and the mix), Criteria and Strategies (the files of the brief:
// their entries, the standard, the checks of a criteria line). See common.ts for how the texts of the page are laid out.
//
// The German follows ui's glossary: the brief is "Entwurfsvorgaben", a layer "Ebene", to place "platzieren", a support
// "Auflager", a version of the building that is fixed "steht fest". A length the plan writes with a raised half
// centimetre ("9.37⁵", studio/dims.ts) comes in as that text and takes its decimal comma here (`de`). A line that
// another part words (a server's sentence, a name the architect gave) comes in as a value and stays as it was written.
import { list, plural, texts } from "@spatialtimber/ui/lang";
import type { StandardEffect } from "../brief/model";
import type { CityId } from "../site/sites";

type FileId = "criteria" | "goals" | "strategies" | "measures";
type Layer = "outline" | "cores" | "supports";
type CoreTypeId = "stair-wrap" | "twin-lift";

/** a length as the plan writes it ("9.37⁵"), with the decimal comma */
const de = (s: string) => s.replace(/\./g, ",");
/** a day the server writes ("2026-12-19", with or without a time after it) in German: "19.12.2026" */
const dayDe = (s: string) => s.replace(/\b(\d{4})-(\d{2})-(\d{2})(?!\d)/, "$3.$2.$1");
/** a core's name as the building holds it ("Core 2"), in German */
const kern = (name: string) => name.replace(/^Core (\d+)$/, "Kern $1");

// ---- the cities of the site picker (site/sites.ts) -------------------------------------------------------------------
const CITY_EN: Record<CityId, string> = { berlin: "Berlin", munich: "Munich" };
const CITY_DE: Record<CityId, string> = { berlin: "Berlin", munich: "München" };
/** the cities as a list in a sentence: "Berlin", "Berlin or Munich" (`or`), "Berlin and Munich" */
export const citiesEn = (cs: readonly CityId[], or = false) => list(cs.map((c) => CITY_EN[c]), "en", or);
export const citiesDe = (cs: readonly CityId[], or = false) => list(cs.map((c) => CITY_DE[c]), "de", or);

// ---- the files of the brief: what an entry is called -----------------------------------------------------------------
const ONE_EN: Record<FileId, string> = { criteria: "criterion", goals: "goal", strategies: "strategy", measures: "measure" };
const MANY_EN: Record<FileId, string> = { criteria: "criteria", goals: "goals", strategies: "strategies", measures: "measures" };
const ONE_DE: Record<FileId, string> = { criteria: "Kriterium", goals: "Ziel", strategies: "Strategie", measures: "Kennwert" };
const MANY_DE: Record<FileId, string> = { criteria: "Kriterien", goals: "Ziele", strategies: "Strategien", measures: "Kennwerte" };
const THIS_DE: Record<FileId, string> = { criteria: "dieses Kriterium", goals: "dieses Ziel", strategies: "diese Strategie", measures: "diesen Kennwert" };
const THE_DE: Record<FileId, string> = { criteria: "das Kriterium", goals: "das Ziel", strategies: "die Strategie", measures: "den Kennwert" };
const A_DE: Record<FileId, string> = { criteria: "Ein Kriterium", goals: "Ein Ziel", strategies: "Eine Strategie", measures: "Einen Kennwert" };
const LABEL_EN: Record<string, string> = { criteria: "Criteria", goals: "Goals", strategies: "Strategies" };
const LABEL_DE: Record<string, string> = { criteria: "Kriterien", goals: "Ziele", strategies: "Strategien" };
const HINT_EN: Record<FileId, string> = { criteria: "must hold, yes or no", goals: "directions for a good layout", strategies: "rules of thumb", measures: "numbers reported for a plan" };
const HINT_DE: Record<FileId, string> = { criteria: "müssen erfüllt sein, ja oder nein", goals: "Richtungen für einen guten Grundriss", strategies: "Faustregeln", measures: "Zahlen, die zu einem Grundriss ausgegeben werden" };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---- a criteria line without a check: why ---------------------------------------------------------------------------
const KIND_EN: Record<string, string> = {
  added: "a criterion the project added",
  reworded: "reworded: the standard's check no longer holds",
  unread: "a number the checks cannot read",
  "no tool": "no check of the tools reads it",
};
const KIND_DE: Record<string, string> = {
  added: "ein vom Projekt hinzugefügtes Kriterium",
  reworded: "umformuliert: Die Prüfung des Standards gilt nicht mehr",
  unread: "eine Zahl, die die Prüfungen nicht lesen können",
  "no tool": "keine Prüfung der Werkzeuge liest es",
};

// ---- the core types (the engine's two, in the studio's words) -------------------------------------------------------
const TYPE_NR: Record<CoreTypeId, number> = { "stair-wrap": 1, "twin-lift": 2 };
const TYPE_EN: Record<CoreTypeId, string> = { "stair-wrap": "L-stair", "twin-lift": "flat" };
const TYPE_DE: Record<CoreTypeId, string> = { "stair-wrap": "L-Treppe", "twin-lift": "gerade Treppe" };

// ---- the layers ---------------------------------------------------------------------------------------------------
const NEEDS_EN: Record<Layer, string> = { outline: "a building", cores: "Outline", supports: "Cores" };
const NEEDS_DE: Record<Layer, string> = { outline: "ein Gebäude", cores: "Umriss", supports: "Kerne" };
const NEEDS_ACC_DE: Record<Layer, string> = { outline: "ein Gebäude", cores: "den Umriss", supports: "die Kerne" };
// the compass word of a facade (ui's `facing`), as the first part of "Nordost-Fassade"
const FACING_DE: Record<string, string> = { north: "Nord", "north-east": "Nordost", east: "Ost", "south-east": "Südost", south: "Süd", "south-west": "Südwest", west: "West", "north-west": "Nordwest" };
const listEn = (n: readonly string[]) => (n.length === 1 ? n[0] : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`);

export const BRIEF = texts({
  // ---- the panel and its four sections ------------------------------------------------------------------------------
  panelTitle: ["Design Brief", "Entwurfsvorgaben"],
  building: ["Building", "Gebäude"],
  programme: ["Programme", "Programm"],
  criteria: ["Criteria", "Kriterien"],
  strategies: ["Strategies", "Strategien"],
  changedByAgent: ["changed by the studio agent", "vom Studio-Agenten geändert"],
  agentAnswering: ["The studio agent is answering; your own edits wait until it has.", "Der Studio-Agent antwortet; Ihre eigenen Änderungen warten, bis er fertig ist."],
  changeBuilding: ["Change the building", "Gebäude ändern"],
  setOf: [(set: string, total: string) => `${set} of ${total} set`, (set: string, total: string) => `${set} von ${total} festgelegt`],
  theMix: ["The mix", "Der Wohnungsmix"],
  strategiesFor: [(n: number) => `${n} for the studio agent`, (n: number) => `${n} für den Studio-Agenten`],
  countedOver: [(n: number) => `Counted over the ${n} interiors in use.`, (n: number) => (n === 1 ? "Gezählt über den einen eingesetzten Grundriss." : `Gezählt über die ${n} eingesetzten Grundrisse.`)],
  notCheckedYetList: [
    (n: number, names: string) => `${n} ${n === 1 ? "criterion" : "criteria"} not checked yet (never counted as met): ${names}`,
    (n: number, names: string) => `${n} ${plural(n, "Kriterium", "Kriterien")} noch nicht geprüft (nie als erfüllt gezählt): ${names}`,
  ],

  // ---- the version of the building, over the brief --------------------------------------------------------------------
  buildingHead: [(version: string | null) => (version ? `Building ${version}` : "Building"), (version: string | null) => (version ? `Gebäude ${version}` : "Gebäude")],
  changedFrom: [
    (version: string, from: string) => `, changed from ${from}: the design stays on ${from} (in Variants) until Floor runs again on ${version}.`,
    (version: string, from: string) => `, geändert gegenüber ${from}: Der Entwurf bleibt bei ${from} (unter Varianten), bis Geschoss für ${version} erneut berechnet wird.`,
  ],
  versionPlain: ["Draw on the canvas or set here, then generate the subdivisions.", "Auf der Zeichenfläche zeichnen oder hier festlegen, dann die Aufteilungen generieren."],
  versionFirstChange: [
    (next: string, from: string | null) => `Your first change starts building ${next}, a copy of ${from} that you change, generate and choose on; the subdivisions and designs of ${from} stay as they are. Leave without a change and nothing new is made.`,
    (next: string, from: string | null) => `Ihre erste Änderung beginnt Gebäude ${next}, eine Kopie von ${from}, die Sie ändern und für die Sie generieren und wählen; die Aufteilungen und Entwürfe von ${from} bleiben unverändert. Ohne Änderung entsteht nichts Neues.`,
  ],
  versionDraft: [
    (version: string, from: string) => `Building ${version}, a new version from ${from}: it is fixed once you choose a subdivision on it.`,
    (version: string, from: string) => `Gebäude ${version}, eine neue Version aus ${from}: Es steht fest, sobald Sie dafür eine Aufteilung wählen.`,
  ],
  versionFixed: [
    (version: string, subs: readonly string[]) => `Building ${version} is fixed: ${subs.length > 1 ? `subdivisions ${subs.join(", ")} were` : `subdivision ${subs[0] ?? ""} was`} chosen on it. Generate again to choose another subdivision of it, or change the building, which starts a new version.`,
    (version: string, subs: readonly string[]) => `Gebäude ${version} steht fest: ${subs.length > 1 ? `Die Aufteilungen ${subs.join(", ")} wurden` : `Die Aufteilung ${subs[0] ?? ""} wurde`} dafür gewählt. Erneut generieren, um eine andere Aufteilung zu wählen, oder das Gebäude ändern; das beginnt eine neue Version.`,
  ],
  /** how far the building is set: "3 of 5 set: cores next" (`next`: the section's name, null when all are set) */
  setWords: [
    (done: number, all: number, next: string | null) => `${done} of ${all} set: ${next ? `${next.toLowerCase()} next` : "ready for Floor"}`,
    (done: number, all: number, next: string | null) => `${done} von ${all} festgelegt: ${next ? `als Nächstes ${next}` : "bereit für Geschoss"}`,
  ],

  // ---- Building: the Site row -----------------------------------------------------------------------------------------
  inputsAria: ["The building's inputs", "Eingaben zum Gebäude"],
  site: ["Site", "Grundstück"],
  buildingsCount: [(n: number) => `${n} ${n === 1 ? "building" : "buildings"}`, (n: number) => `${n} Gebäude`],
  noBuildingYet: ["no building yet", "noch kein Gebäude"],
  address: ["Address", "Adresse"],
  roof: ["Roof", "Dach"],
  north: ["North", "Norden"],
  base: ["Base", "Basis"],
  roofSize: [(along: string, across: string) => `${along} × ${across} m`, (along: string, across: string) => `${de(along)} × ${de(across)} m`],
  setIn3d: ["Set in 3D", "In 3D festlegen"],
  setIn3dTitle: [
    "The building in use in 3D with its cutting plane: drag the plane, then Use this building",
    "Das verwendete Gebäude in 3D mit seiner Schnittebene: die Ebene ziehen, dann das Gebäude verwenden",
  ],
  pickAnother: ["Pick another building", "Anderes Gebäude wählen"],
  pickAnotherTitle: [
    "The city in 3D: pick another building; Floor, Apartments and Walls start over on it (the design in use stays in Variants)",
    "Die Stadt in 3D: ein anderes Gebäude wählen; Geschoss, Wohnungen und Wände beginnen dafür neu (der verwendete Entwurf bleibt unter Varianten)",
  ],
  siteNote: [
    "Search the address, or pick the building in the city in 3D: the outline, the cores and the supports are then placed from the settings below.",
    "Adresse suchen oder das Gebäude in der Stadt in 3D wählen: Umriss, Kerne und Auflager werden dann nach den Einstellungen unten platziert.",
  ],
  pickIn3d: ["Pick in 3D", "In 3D wählen"],
  pickIn3dTitle: ["The city in 3D, where a click on a building picks it", "Die Stadt in 3D; ein Klick auf ein Gebäude wählt es"],
  /** the Base row: "19.2 m, flat roof" (`at`: where the base sits; `removed`: metres of roof above it) */
  siteBase: [
    (base: number, kind: "flat" | "pitched" | "removed", removed: number) => (kind === "flat" ? `${m1(base)}, flat roof` : kind === "pitched" ? `${m1(base)}, pitched roof removed` : `${m1(base)}, ${m1(removed)} of roof removed`),
    (base: number, kind: "flat" | "pitched" | "removed", removed: number) => (kind === "flat" ? `${m1de(base)}, Flachdach` : kind === "pitched" ? `${m1de(base)}, geneigtes Dach abgetragen` : `${m1de(base)}, ${m1de(removed)} Dach abgetragen`),
  ],
  /** the 3D card's base row: "19.2 m, the flat top", "16.0 m, the eaves · 3.2 m of roof removed" */
  cutBase: [
    (base: number, at: "flat" | "top" | "eaves" | null, removed: number) => {
      if (at === "flat") return `${m1(base)}, the flat top`;
      if (at === "top") return `${m1(base)}, the highest point`;
      const rm = removed >= 0.05 ? `${m1(removed)} of roof removed` : "";
      if (at === "eaves") return `${m1(base)}, the eaves${rm ? ` · ${rm}` : ""}`;
      return rm ? `${m1(base)} · ${rm}` : m1(base);
    },
    (base: number, at: "flat" | "top" | "eaves" | null, removed: number) => {
      if (at === "flat") return `${m1de(base)}, Oberkante Flachdach`;
      if (at === "top") return `${m1de(base)}, der höchste Punkt`;
      const rm = removed >= 0.05 ? `${m1de(removed)} Dach abgetragen` : "";
      if (at === "eaves") return `${m1de(base)}, die Traufe${rm ? ` · ${rm}` : ""}`;
      return rm ? `${m1de(base)} · ${rm}` : m1de(base);
    },
  ],
  cutNoOutline: ["no outline fits at this base", "auf dieser Basis passt kein Umriss"],
  cutOutline: [(w: number, h: number) => `up to ${w.toFixed(2)} x ${h.toFixed(2)} m`, (w: number, h: number) => `bis zu ${de(w.toFixed(2))} x ${de(h.toFixed(2))} m`],

  // ---- the address search -----------------------------------------------------------------------------------------
  searchAddress: [(cs: readonly CityId[]) => `Search an address in ${citiesEn(cs, true)}`, (cs: readonly CityId[]) => `Adresse in ${citiesDe(cs, true)} suchen`],
  searchTitle: [
    "Street and number; Enter or a click flies the 3D view there, where the building can be picked",
    "Straße und Hausnummer; die Eingabetaste oder ein Klick führt die 3D-Ansicht dorthin, wo das Gebäude gewählt werden kann",
  ],
  searchMatches: ["Addresses that match", "Passende Adressen"],
  city: ["City", "Stadt"],
  cityName: [(c: CityId) => CITY_EN[c], (c: CityId) => CITY_DE[c]],
  searching: [(cs: readonly CityId[]) => `Searching ${citiesEn(cs)} ...`, (cs: readonly CityId[]) => `${citiesDe(cs)} ${plural(cs.length, "wird", "werden")} durchsucht ...`],
  noAddress: [(cs: readonly CityId[]) => `No address in ${citiesEn(cs, true)} matches`, (cs: readonly CityId[]) => `Keine passende Adresse in ${citiesDe(cs, true)}`],

  // ---- Building: the three layers -------------------------------------------------------------------------------------
  placeFromSettings: ["Place from the settings", "Nach Einstellungen platzieren"],
  tooLarge: ["too large", "zu groß"],
  size: ["Size", "Größe"],
  notPlacedYet: ["not placed yet", "noch nicht platziert"],
  offsetToGrid: ["Offset to the grid", "Versatz zum Raster"],
  offset: ["Offset", "Versatz"],
  firstGridLine: ["first grid line", "erste Rasterlinie"],
  stepsIn: [(n: number) => `${n} ${n === 1 ? "step" : "steps"} in`, (n: number) => `${n} ${plural(n, "Schritt", "Schritte")} nach innen`],
  count: ["Count", "Anzahl"],
  cores: ["Cores", "Kerne"],
  countOf: [(k: number, n: number) => `${k} of ${n}`, (k: number, n: number) => `${k} von ${n}`],
  placement: ["Placement", "Lage"],
  placementWord: [(inner: boolean) => (inner ? "inner facades" : "least sun"), (inner: boolean) => (inner ? "Innenseiten des L" : "geringste Besonnung")],
  placementTitle: [
    (inner: boolean) => (inner ? "On the inner facades of the L, the first at its inner corner" : "On the facade with the least sun"),
    (inner: boolean) => (inner ? "An den Innenseiten des L, der erste Kern an der Innenecke" : "An der Fassade mit der geringsten Besonnung"),
  ],
  type: ["Type", "Typ"],
  coreType: ["Core type", "Kerntyp"],
  width: ["Width", "Breite"],
  coreWidth: ["Core width", "Kernbreite"],
  depth: ["Depth", "Tiefe"],
  coreDepth: ["Core depth", "Kerntiefe"],
  metres: [(text: string) => `${text} m`, (text: string) => `${de(text)} m`],
  placedOf: [(k: number, n: number) => `${k} of ${n} placed: no room for more, or removed by hand.`, (k: number, n: number) => `${k} von ${n} platziert: kein Platz für weitere, oder von Hand entfernt.`],
  maxSpan: ["Max. span", "Max. Spannweite"],
  points: ["Points", "Punkte"],
  pointsValue: [(n: number, far: number) => `${n}${far ? ` · ${far} too far apart` : ""}`, (n: number, far: number) => `${n}${far ? ` · ${far} zu weit auseinander` : ""}`],
  /** a folded layer's summary: the outline's size, the cores, the supports */
  outlineSummary: [(value: string) => value.split(" · ")[0].replace(" x ", " × "), (value: string) => value.split(" · ")[0].replace(" x ", " × ")],
  coresSummary: [
    (k: number, asked: number, type: CoreTypeId, w: string, d: string) => `${k !== asked ? `${k} of ${asked}` : k} · ${TYPE_EN[type]} · ${w} × ${d}`,
    (k: number, asked: number, type: CoreTypeId, w: string, d: string) => `${k !== asked ? `${k} von ${asked}` : k} · ${TYPE_DE[type]} · ${de(w)} × ${de(d)}`,
  ],
  supportsSummary: [
    (n: number, far: number, span: string) => `${n}${far ? ` · ${far} too far` : ""} · span ${span} m`,
    (n: number, far: number, span: string) => `${n}${far ? ` · ${far} zu weit` : ""} · Spannweite ${de(span)} m`,
  ],
  hint: [
    (l: Layer) =>
      l === "outline"
        ? "On the plan, over any step: drag an edge or a corner (on the grid); line an edge up with another and the step between them goes. Double-click an edge to add a corner, a corner to remove it. A new offset places it again. Esc stops editing."
        : l === "cores"
          ? "On the plan, over any step: drag a core to move it, drag its edges or corners to resize it, drag a rectangle on free floor to draw a new one, click one then Delete to remove it (all on the grid). Click a core for its menu: its type, width and depth, or Delete. A new count, type or size places them all again. Esc stops editing."
          : "On the plan, over any step: drag a support along its facade, click a facade to add one, click one then Delete to remove it. A new setting places them all again and drops the hand changes (one Ctrl+Z brings them back). Esc stops editing.",
    (l: Layer) =>
      l === "outline"
        ? "Im Grundriss, über jedem Schritt: eine Kante oder eine Ecke ziehen (auf dem Raster); wird eine Kante auf eine andere ausgerichtet, entfällt der Versprung dazwischen. Ein Doppelklick auf eine Kante fügt eine Ecke hinzu, ein Doppelklick auf eine Ecke entfernt sie. Ein neuer Versatz platziert den Umriss neu. Esc beendet die Bearbeitung."
        : l === "cores"
          ? "Im Grundriss, über jedem Schritt: einen Kern ziehen, um ihn zu verschieben; seine Kanten oder Ecken ziehen, um seine Größe zu ändern; auf freier Fläche ein Rechteck aufziehen, um einen neuen zu zeichnen; einen Kern anklicken und Entf drücken, um ihn zu entfernen (alles auf dem Raster). Ein Klick auf einen Kern öffnet sein Menü: Typ, Breite und Tiefe oder Löschen. Eine neue Anzahl, ein neuer Typ oder eine neue Größe platziert alle Kerne neu. Esc beendet die Bearbeitung."
          : "Im Grundriss, über jedem Schritt: ein Auflager entlang seiner Fassade ziehen; auf eine Fassade klicken, um eines hinzuzufügen; eines anklicken und Entf drücken, um es zu entfernen. Eine neue Einstellung platziert alle Auflager neu und verwirft die Änderungen von Hand (einmal Strg+Z holt sie zurück). Esc beendet die Bearbeitung.",
  ],
  /** a step of the Building tab that cannot be placed yet, and the open one */
  stepNeeds: [(l: Layer) => NEEDS_EN[l], (l: Layer) => NEEDS_DE[l]],
  notReady: [(l: Layer) => `not ready · needs ${NEEDS_EN[l]}`, (l: Layer) => `nicht bereit · braucht ${NEEDS_ACC_DE[l]}`],
  editingOnPlan: ["editing on the plan", "Bearbeitung im Grundriss"],

  // ---- placing the layers again: what happened ------------------------------------------------------------------------
  noGridCell: ["no grid cell fits that far inside the roof: the outline stays", "so weit innen passt kein Rasterfeld in die Dachfläche: der Umriss bleibt"],
  coresNoRoom: [(n: number) => `${n} ${n === 1 ? "core" : "cores"} found no room`, (n: number) => `${n} ${n === 1 ? "Kern fand" : "Kerne fanden"} keinen Platz`],
  coresKept: [(n: number) => `${n} ${n === 1 ? "core" : "cores"} adjusted by hand kept`, (n: number) => `${n} von Hand ${n === 1 ? "angepasster Kern" : "angepasste Kerne"} behalten`],
  supportsKept: [(n: number) => `${n} ${n === 1 ? "support" : "supports"} adjusted by hand kept`, (n: number) => `${n} von Hand ${n === 1 ? "angepasstes Auflager" : "angepasste Auflager"} behalten`],
  supportsLost: [
    (n: number) => `${n} adjusted by hand no longer fit${n === 1 ? "s" : ""} and ${n === 1 ? "was" : "were"} placed again`,
    (n: number) => `${n} von Hand ${n === 1 ? "angepasstes passte nicht mehr und wurde" : "angepasste passten nicht mehr und wurden"} neu platziert`,
  ],
  /** where the cores were placed: "the 2 cores on the north-east facade, the one with the least sun, evenly spaced" */
  coresPlaced: [
    (why: "north" | "today" | "inner", facing: string | null, placed: number, dropped: number) => {
      const left = dropped ? `; ${dropped} ${dropped === 1 ? "core" : "cores"} left out (no room with an apartment at each end)` : "";
      if (why === "inner") return placed ? `${placed === 1 ? "the core at the inner corner of the L" : `the ${placed} cores on the inner facades of the L, the first at its inner corner`}${left}` : `no room for the cores${left}`;
      const where = why === "north" && facing ? `the ${facing} facade, the one with the least sun` : "the facade they stood on";
      return placed ? `${placed === 1 ? "the core" : `the ${placed} cores`} on ${where}, evenly spaced${left}` : `no room for the cores${left}`;
    },
    (why: "north" | "today" | "inner", facing: string | null, placed: number, dropped: number) => {
      const left = dropped ? `; ${dropped} ${plural(dropped, "Kern", "Kerne")} weggelassen (kein Platz mit einer Wohnung an jedem Ende)` : "";
      if (why === "inner") return placed ? `${placed === 1 ? "der Kern an der Innenecke des L" : `die ${placed} Kerne an den Innenseiten des L, der erste an der Innenecke`}${left}` : `kein Platz für die Kerne${left}`;
      const where = why === "north" && facing ? `der ${FACING_DE[facing] ?? facing}-Fassade, der mit der geringsten Besonnung` : "der Fassade, an der sie standen";
      return placed ? `${placed === 1 ? "der Kern" : `die ${placed} Kerne`} an ${where}, gleichmäßig verteilt${left}` : `kein Platz für die Kerne${left}`;
    },
  ],
  coresRefitMoved: [
    (names: readonly string[]) => `${listEn(names)} no longer fitted the outline: placed again at ${names.length === 1 ? "its" : "their"} type and size`,
    (names: readonly string[]) => `${list(names.map(kern), "de")} ${names.length === 1 ? "passte" : "passten"} nicht mehr in den Umriss: mit Typ und Größe neu platziert`,
  ],
  coresRefitStuck: [
    (names: readonly string[]) => `${listEn(names)} no longer ${names.length === 1 ? "fits" : "fit"} the outline and found no room: left where ${names.length === 1 ? "it was" : "they were"}, move ${names.length === 1 ? "it" : "them"} by hand or change the outline`,
    (names: readonly string[]) => `${list(names.map(kern), "de")} ${names.length === 1 ? "passt nicht mehr in den Umriss und fand" : "passen nicht mehr in den Umriss und fanden"} keinen Platz: an der alten Stelle belassen; von Hand verschieben oder den Umriss ändern`,
  ],

  // ---- the core types -----------------------------------------------------------------------------------------------
  /** the type as a choice's label: "1 · L-stair" */
  coreTypeChoice: [(id: CoreTypeId) => `${TYPE_NR[id]} · ${TYPE_EN[id]}`, (id: CoreTypeId) => `${TYPE_NR[id]} · ${TYPE_DE[id]}`],

  // ---- the outline against the engines' limits --------------------------------------------------------------------
  limitWords: [(long: number, short: number) => `at most ${long.toFixed(2)} x ${short.toFixed(2)} m`, (long: number, short: number) => `höchstens ${de(long.toFixed(2))} x ${de(short.toFixed(2))} m`],
  sizeRow: [
    (long: number, short: number) => `Too large for the structure model: at most ${long.toFixed(2)} x ${short.toFixed(2)} m. The structure will not be checked.`,
    (long: number, short: number) => `Zu groß für das Tragwerksmodell: höchstens ${de(long.toFixed(2))} x ${de(short.toFixed(2))} m. Das Tragwerk wird nicht geprüft.`,
  ],
  structureSkipped: ["outline too large", "Umriss zu groß"],
  onlyRectOrL: ["only rectangular and L-shaped outlines for now", "vorerst nur rechteckige und L-förmige Umrisse"],
  lNeedsCores: [
    "each leg of the L needs a core wholly inside it, or one core against the seam between the legs to serve both: move a core, or Place from the settings",
    "jeder Schenkel des L braucht einen Kern, der ganz in ihm liegt, oder einen Kern an der Naht zwischen den Schenkeln für beide: einen Kern verschieben oder „Nach Einstellungen platzieren“ wählen",
  ],
  tooLong: [(v: number, max: number) => `${v.toFixed(2)} m long: the structure model takes at most ${max.toFixed(2)} m`, (v: number, max: number) => `${de(v.toFixed(2))} m lang: Das Tragwerksmodell nimmt höchstens ${de(max.toFixed(2))} m auf`],
  tooDeep: [(v: number, max: number) => `${v.toFixed(2)} m deep: the structure model takes at most ${max.toFixed(2)} m`, (v: number, max: number) => `${de(v.toFixed(2))} m tief: Das Tragwerksmodell nimmt höchstens ${de(max.toFixed(2))} m auf`],
  storeysOver: [(floors: number, max: number) => `${floors} storeys: the structure model takes at most ${max}.`, (floors: number, max: number) => `${floors} Geschosse: Das Tragwerksmodell nimmt höchstens ${max} auf.`],
  /** the site's pre-check (`limit`: "19.375 x 59.375 m") */
  largerThanModel: [
    (w: number, h: number, limit: string) => `${w.toFixed(2)} x ${h.toFixed(2)} m: larger than the structure model takes (at most ${limit})`,
    (w: number, h: number, limit: string) => `${de(w.toFixed(2))} x ${de(h.toFixed(2))} m: größer, als das Tragwerksmodell aufnimmt (höchstens ${de(limit)})`,
  ],
  needsSmaller: [(limit: string) => `needs a smaller outline: the structure model takes at most ${limit}`, (limit: string) => `braucht einen kleineren Umriss: Das Tragwerksmodell nimmt höchstens ${de(limit)} auf`],

  // ---- why Generate cannot run yet ------------------------------------------------------------------------------------
  drawOutline: ["Draw the outline.", "Bitte den Umriss zeichnen."],
  drawCore: ["Draw at least one core inside the outline.", "Bitte mindestens einen Kern innerhalb des Umrisses zeichnen."],
  mixSum: [(sum: number) => `The mix sums to ${sum.toFixed(1)} %, not 100 %.`, (sum: number) => `Der Wohnungsmix ergibt ${de(sum.toFixed(1))} %, nicht 100 %.`],
  mixNoApartments: ["The mix gives no apartments for this outline.", "Der Wohnungsmix ergibt für diesen Umriss keine Wohnungen."],

  // ---- Programme --------------------------------------------------------------------------------------------------
  capacityEmpty: ["Draw the outline in Building: the capacity follows from its roof.", "Den Umriss unter Gebäude zeichnen: Die Kapazität ergibt sich aus seiner Dachfläche."],
  drawnInFloor: ["the apartments drawn in Floor", "die in Geschoss gezeichneten Wohnungen"],
  mix: ["Mix", "Wohnungsmix"],
  programmeSummary: [(floors: number, units: number) => `${floors} ${floors === 1 ? "storey" : "storeys"} · ${units}`, (floors: number, units: number) => `${floors} ${plural(floors, "Geschoss", "Geschosse")} · ${units}`],

  // ---- Criteria and Strategies: the files of the brief ----------------------------------------------------------------
  fileLabel: [(f: string) => LABEL_EN[f] ?? f, (f: string) => LABEL_DE[f] ?? f],
  fileHint: [(f: FileId) => HINT_EN[f], (f: FileId) => HINT_DE[f]],
  entryOne: [(f: FileId) => ONE_EN[f], (f: FileId) => ONE_DE[f]],
  entryMany: [(f: FileId) => MANY_EN[f], (f: FileId) => MANY_DE[f]],
  entriesCount: [(f: FileId, n: number) => `${n} ${n === 1 ? ONE_EN[f] : MANY_EN[f]}`, (f: FileId, n: number) => `${n} ${n === 1 ? ONE_DE[f] : MANY_DE[f]}`],
  onOf: [(on: number, all: number) => `${on} of ${all} on`, (on: number, all: number) => `${on} von ${all} aktiv`],
  /** the same on a group's row, beside its name (a narrow place): German in its short form */
  onOfShort: [(on: number, all: number) => `${on} of ${all} on`, (on: number, all: number) => `${on}/${all} aktiv`],
  reading: [(f: FileId) => `Reading the ${MANY_EN[f]} ...`, (f: FileId) => `${MANY_DE[f]} werden gelesen ...`],
  hide: ["hide", "ausblenden"],
  aboutFile: ["about this file", "über diese Datei"],
  missingInFolder: [(names: string) => `Missing in the folder: ${names}. Set the file back to the standard.`, (names: string) => `Im Ordner fehlt: ${names}. Bitte die Datei auf den Standard zurücksetzen.`],
  yes: ["yes", "ja"],
  no: ["no", "nein"],

  // ---- one entry ------------------------------------------------------------------------------------------------------
  newValueFor: [(value: string) => `new value for ${value}`, (value: string) => `neuer Wert für ${value}`],
  clickToChange: [(value: string) => `${value}: click to change`, (value: string) => `${value}: zum Ändern klicken`],
  switchTitle: [
    (f: FileId, on: boolean) => (on ? `On: click to switch this ${ONE_EN[f]} off` : `Off: click to switch this ${ONE_EN[f]} on`),
    (f: FileId, on: boolean) => (on ? `Ein: Ein Klick schaltet ${THIS_DE[f]} aus` : `Aus: Ein Klick schaltet ${THIS_DE[f]} ein`),
  ],
  switchAria: [(title: string, on: boolean) => `${title}: ${on ? "on" : "off"}`, (title: string, on: boolean) => `${title}: ${on ? "aktiviert" : "deaktiviert"}`],
  noOwnTitle: [" (no title of its own yet)", " (noch kein eigener Titel)"],
  /** how many interiors meet a criterion: the count (shown bold), then the rest of the line */
  metBy: [(met: number, of: number): [string, string] => [`${met} of ${of}`, " interiors meet it"], (met: number, of: number): [string, string] => [`${met} von ${of}`, of === 1 ? " Grundriss erfüllt es" : " Grundrissen erfüllen es"]],
  metByNone: ["applies to none of the interiors", "gilt für keinen der Grundrisse"],
  changed: ["changed", "geändert"],
  changedTitle: ["Changed by the studio agent in its last answer", "Vom Studio-Agenten in seiner letzten Antwort geändert"],
  own: ["own", "eigen"],
  ownTitle: [(f: FileId) => `A ${ONE_EN[f]} added in this project, not in the standard`, (_f: FileId) => "In diesem Projekt hinzugefügt, im Standard nicht enthalten"],
  differs: ["differs", "abweichend"],
  differsTitle: [(standard: string) => `The standard: ${standard}`, (standard: string) => `Der Standard: ${standard}`],
  editText: ["Edit text", "Text bearbeiten"],
  editTextTitle: ["Edit the title and the sentence", "Titel und Satz bearbeiten"],
  removeAsk: ["Remove?", "Entfernen?"],
  removeAgainTitle: [(f: FileId) => `Click again to remove the ${ONE_EN[f]}`, (f: FileId) => `Erneut klicken, um ${THE_DE[f]} zu entfernen`],
  removeConfirmAria: [(f: FileId) => `confirm removing the ${ONE_EN[f]}`, (f: FileId) => `Entfernen bestätigen: ${ONE_DE[f]}`],
  removeThis: [(f: FileId) => `Remove this ${ONE_EN[f]}`, (f: FileId) => `${cap(THIS_DE[f])} entfernen`],
  addA: [(f: FileId) => `Add a ${ONE_EN[f]}`, (f: FileId) => `${ONE_DE[f]} hinzufügen`],
  addTo: [(f: FileId, section: string) => `Add a ${ONE_EN[f]} to ${section}`, (f: FileId, section: string) => `${A_DE[f]} zu „${section}“ hinzufügen`],
  add: ["Add", "Hinzufügen"],

  // ---- the editor of an entry's text ------------------------------------------------------------------------------
  writeSentence: ["Write the sentence.", "Bitte den Satz schreiben."],
  noCommentMarks: ["The sentence cannot hold comment marks.", "Der Satz darf keine Kommentarzeichen enthalten."],
  titlePlaceholder: ["A short title, for example: Wide bedrooms.", "Ein kurzer Titel, zum Beispiel: Breite Schlafzimmer."],
  titleAria: ["title", "Titel"],
  sentencePlaceholder: [
    "One plain sentence or a few, with the numbers, for example: Every bedroom is at least 3.125 m wide.",
    "Ein einfacher Satz oder wenige Sätze mit den Zahlen, zum Beispiel: Jedes Schlafzimmer ist mindestens 3,125 m breit.",
  ],
  sentenceAria: ["sentence", "Satz"],
  starsTitle: [
    "Numbers between two pairs of stars (**2.5 m**) stay editable on their own; in a sentence without stars every number becomes one.",
    "Zahlen zwischen zwei Sternpaaren (**2,5 m**) bleiben einzeln änderbar; in einem Satz ohne Sterne wird jede Zahl änderbar.",
  ],
  sayWhich: ["Say which apartments it is for, if not all. Numbers stay editable.", "Angeben, für welche Wohnungen es gilt, wenn nicht für alle. Zahlen bleiben änderbar."],
  titleEmpty: ["Give it a short title.", "Bitte einen kurzen Titel angeben."],
  titleNoStars: ["A title cannot hold stars or comment marks.", "Ein Titel darf keine Sterne oder Kommentarzeichen enthalten."],
  titleNeedsWord: ["A title needs at least one word.", "Ein Titel braucht mindestens ein Wort."],

  // ---- a file and the standard ------------------------------------------------------------------------------------
  noFile: [(f: FileId) => `This project has no ${MANY_EN[f]} file.`, (f: FileId) => `Dieses Projekt hat keine Datei für die ${MANY_DE[f]}.`],
  differFromStandard: [
    (f: FileId, n: number, since: boolean) => `This project's ${MANY_EN[f]} differ from the standard${n ? ` (${n} ${n === 1 ? "change" : "changes"})` : ""}.${since ? " The standard has changed since." : ""}`,
    (f: FileId, n: number, since: boolean) => `Die ${MANY_DE[f]} dieses Projekts weichen vom Standard ab${n ? ` (${n} ${plural(n, "Änderung", "Änderungen")})` : ""}.${since ? " Der Standard wurde seitdem geändert." : ""}`,
  ],
  fileMissing: ["The file is missing in the project.", "Die Datei fehlt im Projekt."],
  followsStandard: [
    (date: string | null) => `Follows the standard${date ? ` of ${date}` : ""}: a change of the standard reaches this project by itself.`,
    (date: string | null) => `Folgt dem Standard${date ? ` vom ${dayDe(date)}` : ""}: Eine Änderung des Standards erreicht dieses Projekt von selbst.`,
  ],
  changedInProject: [
    (n: number, date: string | null, since: boolean) => `Changed in this project, so it keeps its own version; ${n} ${n === 1 ? "entry differs" : "entries differ"} from the standard${date ? ` of ${date}` : ""}.${since ? " The standard has changed since this project's version was made." : ""}`,
    (n: number, date: string | null, since: boolean) => `In diesem Projekt geändert, daher behält es seine eigene Fassung; ${n} ${n === 1 ? "Eintrag weicht" : "Einträge weichen"} vom Standard${date ? ` vom ${dayDe(date)}` : ""} ab.${since ? " Der Standard wurde geändert, seit die Fassung dieses Projekts entstand." : ""}`,
  ],
  replaceAsk: [
    (f: FileId) => `Replace this project's ${MANY_EN[f]} with the standard? Its own version is kept in brief/.history.`,
    (f: FileId) => `Die ${MANY_DE[f]} dieses Projekts durch den Standard ersetzen? Die eigene Fassung bleibt in brief/.history erhalten.`,
  ],
  useStandard: ["Use the standard", "Standard übernehmen"],
  keep: ["Keep", "Behalten"],
  whatDiffers: ["what differs", "Abweichungen"],
  whatUseChanges: ["What using the standard would change", "Was sich mit dem Standard ändern würde"],
  /** a differing line's tooltip: the project's text, then the standard's */
  hereAndStandard: [
    (here: string | null, standard: string | null) => [here && `here: ${here}`, standard && `standard: ${standard}`].filter(Boolean).join("\n"),
    (here: string | null, standard: string | null) => [here && `hier: ${here}`, standard && `Standard: ${standard}`].filter(Boolean).join("\n"),
  ],
  measuringNewer: ["The interiors are being measured in the background for the newer file.", "Die Grundrisse werden im Hintergrund für die neuere Datei gemessen."],
  standardChanges: [(n: number) => `what the standard changed here (${n})`, (n: number) => `Änderungen des Standards hier (${n})`],
  /** a notice of the standard in German (brief/notice.ts words it from its record; the English is the server's line) */
  noticeAt: [(at: string) => at.replace("T", " "), (at: string) => dayDe(at.replace("T", " "))],
  noticeHead: [
    (why: string | undefined) => (why === "take_over" ? "Took the standard over:" : "The standard has changed and this project follows it:"),
    (why: string | undefined) => (why === "take_over" ? "Vom Standard übernommen:" : "Der Standard hat sich geändert, und dieses Projekt folgt ihm:"),
  ],
  noticeFile: [
    (f: FileId, date: string | null, changes: string) => `${MANY_EN[f]}${date ? ` of ${date}` : ""} (${changes || "no line changed"})`,
    (f: FileId, date: string | null, changes: string) => `${MANY_DE[f]}${date ? ` vom ${dayDe(date)}` : ""} (${changes || "keine Zeile geändert"})`,
  ],
  noticeChange: [
    (change: string) => ({ number: "changed", text: "reworded" } as Record<string, string>)[change] ?? change,
    (change: string) => ({ number: "geändert", text: "neu formuliert", added: "neu", removed: "entfernt", ticked: "aktiviert", unticked: "deaktiviert" } as Record<string, string>)[change] ?? change,
  ],
  noticeMeasured: [
    (files: readonly FileId[]) => `Measured in the background for the newer ${list(files.map((f) => MANY_EN[f]), "en")}:`,
    (files: readonly FileId[]) => `Im Hintergrund neu gemessen, weil sich der Standard geändert hat (${list(files.map((f) => MANY_DE[f]), "de")}):`,
  ],
  noticeUnmeasured: [
    (files: readonly FileId[]) => `The interiors could not be measured for the newer ${list(files.map((f) => MANY_EN[f]), "en")}.`,
    (files: readonly FileId[]) => `Die Grundrisse ließen sich nach der Änderung des Standards nicht neu messen (${list(files.map((f) => MANY_DE[f]), "de")}).`,
  ],
  noticeEffect: [
    (e: StandardEffect, _measured: boolean) => `${e.pass_after} of the project's ${e.interiors} interiors pass now, ${e.pass_before} before.`,
    (e: StandardEffect, measured: boolean) => {
      if (!e.interiors) return "Im Projekt ist noch kein Grundriss eingesetzt.";
      const k = e.interiors - e.unknown.length;
      const of = e.unknown.length ? `${k} von ${e.interiors} Grundrissen des Projekts ${plural(k, "ist", "sind")} gemessen; davon` : `Von ${e.interiors} ${plural(e.interiors, "Grundriss", "Grundrissen")} des Projekts`;
      const out = [`${of} ${plural(e.pass_after, "erfüllt", "erfüllen")} jetzt ${e.pass_after} die Kriterien, vorher ${e.pass_before}`];
      if (e.no_longer.length) out.push(`nicht mehr erfüllt: ${e.no_longer.join(", ")}`);
      if (e.newly.length) out.push(`neu erfüllt: ${e.newly.join(", ")}`);
      if (e.unknown.length) out.push(measured ? `${e.unknown.length} ${plural(e.unknown.length, "ließ", "ließen")} sich nicht messen` : `${e.unknown.length} ${plural(e.unknown.length, "wird", "werden")} im Hintergrund gemessen`);
      return `${out.join("; ")}.`;
    },
  ],
  noticeKept: [(where: string) => `The project's version before is kept in ${where}.`, (where: string) => `Die vorherige Fassung des Projekts liegt in ${where}.`],
  hideStandardChanges: ["hide what the standard changed here", "Änderungen des Standards ausblenden"],
  agentBusyEdit: ["The studio agent is answering; your change waits until it has answered.", "Der Studio-Agent antwortet; Ihre Änderung wartet, bis er geantwortet hat."],
  /** `files`: the files set back (null: all of them, under the name the settings give the design knowledge) */
  setBack: [
    (files: readonly string[] | null, knowledge: string) => `${files ? files.join(", ") : `The ${knowledge}`}: set back to the standard; the replaced files are kept in brief/.history`,
    (files: readonly string[] | null, _knowledge: string) => `${files ? files.map((f) => LABEL_DE[f] ?? MANY_DE[f as FileId] ?? f).join(", ") : "Die Entwurfsvorgaben"}: auf den Standard zurückgesetzt; die ersetzten Dateien bleiben in brief/.history erhalten`,
  ],
  takenOver: [
    (file: string, kept: string | null | undefined) => `${file}: the standard is taken over${kept ? `; the project's version is kept in ${kept}` : ""}`,
    (file: string, kept: string | null | undefined) => `${MANY_DE[file as FileId] ?? file}: Standard übernommen${kept ? `; die Fassung des Projekts bleibt in ${kept} erhalten` : ""}`,
  ],

  // ---- what enforces a criteria line: its check -------------------------------------------------------------------
  projectCheck: ["project check", "Projektprüfung"],
  approvedCheck: [(check: string) => `Approved project check ${check}`, (check: string) => `Freigegebene Projektprüfung ${check}`],
  notCheckedYet: [(kind: string) => `not checked yet${KIND_EN[kind] ? ` · ${KIND_EN[kind]}` : ""}`, (kind: string) => `noch nicht geprüft${KIND_DE[kind] ? ` · ${KIND_DE[kind]}` : ""}`],
  checkWriting: [(job: string | null) => `A studio agent writes the check (${job ?? ""}) and tries it on the archive.`, (job: string | null) => `Ein Studio-Agent schreibt die Prüfung (${job ?? ""}) und probiert sie am Archiv aus.`],
  checkFailed: [(id: string, words: string) => `The check ${id} did not pass: ${words}`, (id: string, words: string) => `Die Prüfung ${id} wurde nicht bestanden: ${words}`],
  jobFailed: ["the job failed", "der Auftrag ist fehlgeschlagen"],
  writeAgain: ["write it again", "erneut schreiben"],
  notMetExample: ["Not met, for example:", "Nicht erfüllt, zum Beispiel:"],
  approve: ["Approve", "Freigeben"],
  reject: ["Reject", "Ablehnen"],
  writeCheck: ["write a check", "Prüfung schreiben"],
});

/** a height in metres; the number and its unit kept on one line (a no-break space). The digits as the English always
 *  had them. */
function m1(v: number): string {
  return `${v.toFixed(1)}\u00a0m`;
}
function m1de(v: number): string {
  return `${v.toFixed(1).replace(".", ",")}\u00a0m`;
}
