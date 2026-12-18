// The canvas's texts, English and German: the plan view's tool bar (Select, Comment), the floor switch, the legends
// (the frame, a measure's overlay, the compliance marks), the zoom row's level, the comments and sketches, the list of
// an apartment's designs, the locks and what Delete and L say, the tags on the plan and the canvas's empty states.
// See common.ts for how the texts of the page are laid out.
//
// The words follow ui's glossary: Variante (option), Aufteilung (subdivision), Grundriss (interior, plan), Entwurf
// (design), sperren (to lock), herausnehmen (to take out), übernehmen (to accept), Auflager (support). A name the
// settings give the English page ("design sheet", "task", "Design performance") is not a German word: the German says
// Entwurfsblatt, Aufgabe and Kennwerte. Keys are named as a German keyboard names them (Strg, Umschalt, Entf).
import { num, plural, texts } from "@spatialtimber/ui/src/lang";
import { getLang } from "@spatialtimber/ui/src/lang";
import type { Lang } from "@spatialtimber/ui/src/lang";
import { roomLabel } from "@spatialtimber/ui/src/plan";
import { roomShort } from "../design/model";

/** A room's name as the plan writes it: English short as before ("Living", "Bath", "Bedroom 2"), German by ui's names,
 *  the number kept ("Wohnzimmer", "Bad", "Schlafzimmer 2"). */
export function roomWord(name: string, l: Lang = getLang()): string {
  return l === "de" ? roomLabel(name, name, "de") : roomShort(name);
}
/** A room's full name in a sentence: English as the server names it, German by ui's names. */
export function roomFull(name: string, l: Lang = getLang()): string {
  return l === "de" ? roomLabel(name, name, "de") : name;
}

/** A core's name as the building gives it ("Core 1"): German "Kern 1" (glossary); a name of the visitor's own stays. */
export function coreName(name: string, l: Lang = getLang()): string {
  return l === "de" ? name.replace(/^Core (\d+)$/, "Kern $1") : name;
}

type LayerId = "outline" | "cores" | "supports";
type EditKind = "move" | "remove";
type CoreType = "stair-wrap" | "twin-lift";
/** why a core cannot stand somewhere: no outline, another core in the way, beyond the outline */
type CoreBar = "none" | "overlap" | "outside";
const EDIT_EN: Record<EditKind, string> = { move: "That move", remove: "Removing that corner" };
const EDIT_DE: Record<EditKind, string> = { move: "Diese Verschiebung", remove: "Das Entfernen dieser Ecke" };
const KEPT_EN = "the outline stays as it was";
const KEPT_DE = "der Umriss bleibt, wie er war";
const LAYER_DE: Record<LayerId, string> = { outline: "Umriss", cores: "Kerne", supports: "Auflager" };
const LAYER_EN: Record<LayerId, string> = { outline: "Outline", cores: "Cores", supports: "Supports" };
const LAYER_HINT_EN: Record<LayerId, string> = { supports: "drag a support, click a facade to add one, Delete removes", cores: "drag a core, Delete removes it", outline: "drag an edge or a corner, double-click an edge to add a corner, a corner to remove it" };
const LAYER_HINT_DE: Record<LayerId, string> = { supports: "Auflager ziehen, auf eine Fassade klicken, um eines hinzuzufügen, Entf entfernt", cores: "Kern ziehen, Entf entfernt ihn", outline: "Kante oder Ecke ziehen, Doppelklick auf eine Kante fügt eine Ecke hinzu, auf eine Ecke entfernt sie" };
const CORE_TYPE_EN: Record<CoreType, string> = { "stair-wrap": "Type 1 · L-stair", "twin-lift": "Type 2 · flat" };
const CORE_TYPE_DE: Record<CoreType, string> = { "stair-wrap": "Typ 1 · Treppe um den Aufzug", "twin-lift": "Typ 2 · gerade Treppe" };
const CORE_BARE_DE: Record<CoreType, string> = { "stair-wrap": "1 · L-Treppe", "twin-lift": "2 · gerade" };
const BAR_EN: Record<CoreBar, string> = { none: "has no outline to stand in", overlap: "would overlap another core: not changed", outside: "would reach outside the outline: not changed" };
const BAR_DE: Record<CoreBar, string> = { none: "hat keinen Umriss, in dem er stehen kann", overlap: "würde einen anderen Kern überlagern: nicht geändert", outside: "würde über den Umriss hinausragen: nicht geändert" };

type Level = 0 | 1 | 2;
const LEVEL_EN: Record<Level, string> = { 0: "apartments", 1: "rooms", 2: "furniture" };
const LEVEL_DE: Record<Level, string> = { 0: "Wohnungen", 1: "Räume", 2: "Möbel" };

export const CANVAS = texts({
  // ---- the tool bar, the zoom row, the floor switch -------------------------------------------------------------
  toolsAria: ["Canvas tools", "Werkzeuge der Zeichenfläche"],
  select: ["Select", "Auswählen"],
  selectTitle: [
    "Select an apartment; click it again for the room; Shift adds. Drag the walls between apartments; double-click an apartment to edit its plan (V)",
    "Wohnung wählen; erneut klicken für den Raum; Umschalt fügt hinzu. Wohnungstrennwände ziehen; Doppelklick auf eine Wohnung bearbeitet ihren Grundriss (V)",
  ],
  comment: ["Comment", "Kommentar"],
  commentTitle: ["Pin a comment anywhere, or press and drag to sketch (C)", "Kommentar an beliebiger Stelle setzen oder drücken und ziehen, um zu skizzieren (C)"],
  archivedTitle: ["Show the comments a task has used or that no longer fit", "Kommentare anzeigen, die eine Aufgabe verwendet hat oder die nicht mehr passen"],
  archivedCount: [(n: number) => `archived ${n}`, (n: number) => `archiviert ${n}`],
  levelName: [(d: Level) => LEVEL_EN[d], (d: Level) => LEVEL_DE[d]],
  fullScreen: ["Full screen", "Vollbild"],
  fullScreenLeave: ["Leave full screen (Esc)", "Vollbild verlassen (Esc)"],
  floorShown: ["Floor shown (PageUp, PageDown)", "Angezeigtes Geschoss (Bild auf, Bild ab)"],
  floorAll: ["All", "Alle"],
  floorAllTitle: ["Every floor, rolled out; the map fades (PageUp past the top floor)", "Alle Geschosse, aufgefächert; die Karte tritt zurück (Bild auf über das oberste Geschoss hinaus)"],
  floorOneTitle: [(n: number) => `Floor ${n} alone over the map`, (n: number) => `Geschoss ${n} allein über der Karte`],
  canvasHint: [
    "Click an apartment to talk about it, double-click it to draw its plan yourself, or pin a comment or a sketch anywhere. Ask in the chat for designs.",
    "Wohnung anklicken, um über sie zu sprechen, doppelklicken, um ihren Grundriss selbst zu zeichnen, oder an beliebiger Stelle einen Kommentar oder eine Skizze setzen. Entwürfe im Chat anfragen.",
  ],

  // ---- the plan of the Building and Floor steps: its line, its drawing tools -----------------------------------
  buildingVersion: [(version: string | null) => (version ? `Building ${version}` : "Building"), (version: string | null) => (version ? `Gebäude ${version}` : "Gebäude")],
  optionsOf: [(version: string | null) => `Options of ${(version ? `Building ${version}` : "Building").toLowerCase()}`, (version: string | null) => (version ? `Varianten von Gebäude ${version}` : "Varianten des Gebäudes")],
  buildingFixed: [(ver: string) => `${ver}, fixed`, (ver: string) => `${ver}, steht fest`],
  buildingNewVersion: [(ver: string) => `${ver}: a change starts a new version`, (ver: string) => `${ver}: Eine Änderung beginnt eine neue Version`],
  generatingFloors: ["generating the floor plans", "Geschossgrundrisse werden generiert"],
  optionTag: [
    (key: string, ranked: boolean, i: number, n: number, scoring: boolean) => `${key} · ${ranked ? "rank" : "option"} ${i} of ${n}${scoring ? " (ranking ...)" : ""}`,
    (key: string, ranked: boolean, i: number, n: number, scoring: boolean) => `${key} · ${ranked ? "Rang" : "Variante"} ${i} von ${n}${scoring ? " (Rangfolge wird ermittelt ...)" : ""}`,
  ],
  inUseTag: [(sid: string) => `${sid} in use`, (sid: string) => `${sid} verwendet`],
  generateForOthers: ["Generate to see other options", "Generieren, um weitere Varianten zu sehen"],
  drawThenGenerate: ["Draw, then generate", "Zeichnen, dann generieren"],
  drawOutlineFirst: ["Draw the outline to start", "Zum Start den Umriss zeichnen"],
  rect: ["Rect", "Rechteck"],
  rectTitle: ["Draw a rectangle", "Rechteck zeichnen"],
  lines: ["Lines", "Linien"],
  linesTitle: ["Draw a polygon point by point", "Polygon Punkt für Punkt zeichnen"],
  snap: ["snap", "Fang"],
  snapTitle: ["Grid snap (S)", "Am Raster fangen (S)"],
  ortho: ["ortho", "ortho"],
  orthoTitle: ["Orthogonal lines (O)", "Orthogonale Linien (O)"],
  view2d3d: ["2D or 3D", "2D oder 3D"],
  view2dTitle: ["The plan, for drawing", "Der Grundriss, zum Zeichnen"],
  view3dTitle: ["The site in 3D: pick the existing building", "Der Standort in 3D: Bestandsgebäude wählen"],

  // ---- the building's layers on the plan: Outline, Cores, Supports ----------------------------------------------
  layerName: [(l: LayerId) => LAYER_EN[l], (l: LayerId) => LAYER_DE[l]],
  layerChangeKeeps: [
    "A change keeps the floor plan, the apartments and their interiors; the numbers are computed again.",
    "Eine Änderung behält den Geschossgrundriss, die Wohnungen und ihre Grundrisse; die Kennwerte werden neu berechnet.",
  ],
  layerChangeNew: [
    (next: string | null | undefined) => `A change here starts ${next ? `building ${next}` : "a new version of the building"}: Floor, Apartments and Walls are made again on it (the design in use stays in Variants).`,
    (next: string | null | undefined) => `Eine Änderung hier beginnt ${next ? `Gebäude ${next}` : "eine neue Version des Gebäudes"}: Geschoss, Wohnungen und Wände werden darauf neu berechnet (der verwendete Entwurf bleibt unter Varianten erhalten).`,
  ],
  handAdjusted: [(n: number) => `${n} adjusted by hand`, (n: number) => `${n} von Hand angepasst`],
  notPlacedYet: ["not placed yet", "noch nicht gesetzt"],
  outlineValue: [
    (w: string, d: string, offset: number) => `${w} x ${d} m · ${offset === 0 ? "offset to the first grid line" : `offset ${offset} grid ${offset === 1 ? "step" : "steps"} in`}`,
    (w: string, d: string, offset: number) => `${w} x ${d} m · ${offset === 0 ? "Versatz bis zur ersten Rasterlinie" : `Versatz ${offset} ${plural(offset, "Rasterschritt", "Rasterschritte")} nach innen`}`,
  ],
  coresValue: [
    (k: number, of: number | null, inner: boolean) => `${k}${of !== null ? ` of ${of}` : ""} · ${inner ? "inner facades" : "least sun"}`,
    (k: number, of: number | null, inner: boolean) => `${k}${of !== null ? ` von ${of}` : ""} · ${inner ? "Innenfassaden" : "geringste Besonnung"}`,
  ],
  coresNonePlaced: [(n: number) => `none of ${n} placed`, (n: number) => `keiner von ${n} gesetzt`],
  noneYet: ["none yet", "noch keine"],
  supportsValue: [
    (k: number, red: number, span: string) => `${k}${red ? ` · ${red} too far apart` : ""} · max. span ${span} m`,
    (k: number, red: number, span: string) => `${k}${red ? ` · ${red} zu weit auseinander` : ""} · max. Spannweite ${span} m`,
  ],
  outlineKept: [KEPT_EN, KEPT_DE],
  dragStops: ["the drag stops at the last outline it could take", "das Ziehen endet beim letzten zulässigen Umriss"],
  editNoFloor: [(k: EditKind) => `${EDIT_EN[k]} leaves no floor: ${KEPT_EN}`, (k: EditKind) => `${EDIT_DE[k]} ließe keine Fläche übrig: ${KEPT_DE}`],
  editInsideOut: [(k: EditKind) => `${EDIT_EN[k]} turns the outline inside out: ${KEPT_EN}`, (k: EditKind) => `${EDIT_DE[k]} würde den Umriss umstülpen: ${KEPT_DE}`],
  editCrosses: [(k: EditKind) => `${EDIT_EN[k]} makes the outline cross itself: ${KEPT_EN}`, (k: EditKind) => `${EDIT_DE[k]} ließe den Umriss sich selbst schneiden: ${KEPT_DE}`],
  noOutlineToEdit: [`No outline to edit: ${KEPT_EN}`, `Kein Umriss zum Bearbeiten: ${KEPT_DE}`],
  slopingEdge: ["A sloping edge is not dragged: drag one of its corners", "Eine schräge Kante lässt sich nicht ziehen: eine ihrer Ecken ziehen"],
  tooCloseToCorner: [
    (grid: number) => `Too close to a corner to add one (corners stand on the ${grid} m grid): double-click further along the edge`,
    (grid: number) => `Zu nah an einer Ecke, um eine weitere einzufügen (Ecken liegen auf dem Raster ${num(grid, 3, "de")} m): weiter entlang der Kante doppelklicken`,
  ],
  threeCorners: [`An outline needs three corners at least: ${KEPT_EN}`, `Ein Umriss braucht mindestens drei Ecken: ${KEPT_DE}`],
  closeLayerFirst: [
    "Close the building layer first (Esc): the apartment outlines are edited with no layer open",
    "Zuerst die Gebäudeebene schließen (Esc): Die Wohnungsumrisse werden ohne geöffnete Ebene bearbeitet",
  ],
  notAnApartment: [
    "Double-click inside an apartment to move the apartment outlines (that was a core, the corridor or outside the floor plan), or use Edit apartment outlines",
    "In eine Wohnung doppelklicken, um die Wohnungsumrisse zu verschieben (das war ein Kern, der Flur oder außerhalb des Grundrisses), oder „Wohnungsumrisse bearbeiten“ verwenden",
  ],
  coreOutside: ["A core stands inside the outline: not placed there", "Ein Kern steht innerhalb des Umrisses: dort nicht gesetzt"],
  coreOverlap: ["It would overlap another core: not placed there", "Er würde einen anderen Kern überlagern: dort nicht gesetzt"],
  coreTooSmall: ["Too small for a core: drag a rectangle of at least two grid steps each way", "Zu klein für einen Kern: ein Rechteck von mindestens zwei Rasterschritten je Richtung ziehen"],
  noOutlineToStand: ["No outline to stand in", "Kein Umriss, in dem der Kern stehen kann"],
  coreDrawn: ["A core drawn by hand (Ctrl+Z takes it back)", "Kern von Hand gezeichnet (Strg+Z nimmt ihn zurück)"],
  takesBack: [(done: string) => `${done} (Ctrl+Z takes it back)`, (done: string) => `${done} (Strg+Z nimmt es zurück)`],
  layerOpened: [(l: LayerId) => `${LAYER_EN[l]} layer open: ${LAYER_HINT_EN[l]}; Esc closes it`, (l: LayerId) => `Ebene ${LAYER_DE[l]} geöffnet: ${LAYER_HINT_DE[l]}; Esc schließt sie`],
  layersAria: ["The building's layers: click an element to open its layer", "Die Ebenen des Gebäudes: Element anklicken, um seine Ebene zu öffnen"],
  outlineOpenTip: ["Outline: click to open its layer", "Umriss: klicken, um die Ebene zu öffnen"],
  coreOpenTip: [(name: string) => `${name}: click for its type and size`, (name: string) => `${name}: klicken für Typ und Größe`],
  supportOpenTip: ["Support: click to open the Supports layer", "Auflager: klicken, um die Ebene Auflager zu öffnen"],
  layerOpenAria: [(l: LayerId) => `${LAYER_EN[l]} layer, open: Esc closes it`, (l: LayerId) => `Ebene ${LAYER_DE[l]}, geöffnet: Esc schließt sie`],
  cornerAdded: [
    "A corner added: drag one of its edges to make a step there, double-click it to remove it",
    "Ecke hinzugefügt: eine ihrer Kanten ziehen, um dort einen Versprung zu bilden, Doppelklick entfernt sie",
  ],
  cornerRemoved: ["A corner removed", "Ecke entfernt"],
  drawCoreTip: ["Drag a rectangle on free floor to draw a core", "Auf freier Fläche ein Rechteck ziehen, um einen Kern zu zeichnen"],
  coreGrabTip: [
    (name: string) => `${name}: drag to move, its edges or corners to resize, click then Delete to remove`,
    (name: string) => `${name}: ziehen zum Verschieben, Kanten oder Ecken ziehen zum Ändern der Größe, anklicken und Entf zum Entfernen`,
  ],
  addSupportTip: ["Click a facade to add a support", "Auf eine Fassade klicken, um ein Auflager hinzuzufügen"],
  supportGrabTip: ["Support: drag along the facade, click then Delete to remove", "Auflager: entlang der Fassade ziehen, anklicken und Entf zum Entfernen"],
  deleteRemoves: ["Delete removes it · Esc", "Entf entfernt · Esc"],

  // ---- the menu of a core ---------------------------------------------------------------------------------------
  coreType: [(id: CoreType) => CORE_TYPE_EN[id], (id: CoreType) => CORE_TYPE_DE[id]],
  coreTypeBare: [(id: CoreType) => CORE_TYPE_EN[id].replace(/^Type /, ""), (id: CoreType) => CORE_BARE_DE[id]],
  coreTypeTitle: [(_id: CoreType, label: string, size: string, note: string) => `${label}, ${size}. ${note}`, (id: CoreType, _label: string, size: string, _note: string) => `${CORE_TYPE_DE[id]}, ${size}.`],
  sizeDiffers: [(size: string) => `Not the type's size (${size}): set by hand.`, (size: string) => `Nicht die Größe des Typs (${size}): von Hand festgelegt.`],
  noSuchCore: ["No such core", "Diesen Kern gibt es nicht"],
  coreIsAlready: [(name: string, id: CoreType) => `${name} is ${CORE_TYPE_EN[id]} already`, (name: string, id: CoreType) => `${name} ist bereits ${CORE_TYPE_DE[id]}`],
  coreAsRefused: [
    (name: string, id: CoreType, size: string, bar: CoreBar) => `${name} as ${CORE_TYPE_EN[id]} (${size}) ${BAR_EN[bar]}`,
    (name: string, id: CoreType, size: string, bar: CoreBar) => `${name} als ${CORE_TYPE_DE[id]} (${size}) ${BAR_DE[bar]}`,
  ],
  coreNotRect: [(name: string) => `${name} is not a rectangle: drag its edges instead`, (name: string) => `${name} ist kein Rechteck: stattdessen die Kanten ziehen`],
  coreAtLeast: [(size: string, width: boolean) => `A core is at least ${size} m ${width ? "wide" : "deep"}`, (size: string, width: boolean) => `Ein Kern ist mindestens ${size} m ${width ? "breit" : "tief"}`],
  coreAtMost: [(size: string, width: boolean) => `A core is at most ${size} m ${width ? "wide" : "deep"}`, (size: string, width: boolean) => `Ein Kern ist höchstens ${size} m ${width ? "breit" : "tief"}`],
  coreSizeRefused: [
    (name: string, size: string, width: boolean, bar: CoreBar) => `${name} ${size} m ${width ? "wide" : "deep"} ${BAR_EN[bar]}`,
    (name: string, size: string, width: boolean, bar: CoreBar) => `${name} mit ${size} m ${width ? "Breite" : "Tiefe"} ${BAR_DE[bar]}`,
  ],
  coreNoOutline: [(name: string) => `${name} has no outline to stand in`, (name: string) => `${name} hat keinen Umriss, in dem er stehen kann`],
  coreNotUpright: [(name: string) => `${name} is not an upright rectangle: it cannot be turned`, (name: string) => `${name} ist kein achsparalleles Rechteck: Drehen nicht möglich`],
  coreSquare: [(name: string) => `${name} is square: turning it changes nothing`, (name: string) => `${name} ist quadratisch: Drehen ändert nichts`],
  // `said`: ui's own refusal (`coreRotated`) in the language shown
  coreTurnRefused: [
    (name: string, said: string) => `${name} turned by 90° ${/leave the outline/.test(said) ? "would reach outside the outline" : /^it would /.test(said) ? said.replace(/^it /, "") : `has ${said} to turn`}: not changed`,
    (name: string, said: string) => `${name} um 90° drehen: ${said}; nicht geändert`,
  ],
  coreTypeNow: [(name: string, id: CoreType, size: string) => `${name} is ${CORE_TYPE_EN[id]} now, ${size}`, (name: string, id: CoreType, size: string) => `${name} ist jetzt ${CORE_TYPE_DE[id]}, ${size}`],
  coreSizeNow: [(name: string, size: string, width: boolean) => `${name} ${size} m ${width ? "wide" : "deep"}`, (name: string, size: string, width: boolean) => `${name} ${size} m ${width ? "breit" : "tief"}`],
  coreStepAria: [(name: string, width: boolean) => `${name} ${width ? "width" : "depth"}`, (name: string, width: boolean) => `${name} ${width ? "Breite" : "Tiefe"}`],
  coreStepLess: [(name: string, width: boolean) => `${name} ${width ? "width" : "depth"}: less`, (name: string, width: boolean) => `${name} ${width ? "Breite" : "Tiefe"}: weniger`],
  coreStepMore: [(name: string, width: boolean) => `${name} ${width ? "width" : "depth"}: more`, (name: string, width: boolean) => `${name} ${width ? "Breite" : "Tiefe"}: mehr`],
  coreMenuAria: [(name: string) => `${name}: type and size`, (name: string) => `${name}: Typ und Größe`],
  closeMenu: ["Close the menu (Esc)", "Menü schließen (Esc)"],
  closeEsc: ["Close (Esc)", "Schließen (Esc)"],
  type: ["Type", "Typ"],
  coreTypeAria: [(name: string) => `${name} type`, (name: string) => `${name} Typ`],
  width: ["Width", "Breite"],
  depth: ["Depth", "Tiefe"],
  coreTurnTitle: [
    (name: string) => `Turn ${name} by 90°, a core on the outline keeping its face on its facade (Ctrl+Z turns it back)`,
    (name: string) => `${name} um 90° drehen; ein Kern am Umriss bleibt mit seiner Seite an der Fassade (Strg+Z dreht ihn zurück)`,
  ],
  coreTurned: [(name: string) => `${name} turned by 90°`, (name: string) => `${name} um 90° gedreht`],
  rotate90: ["Rotate 90°", "90° drehen"],
  coreDeleted: [(name: string) => `${name} deleted (Ctrl+Z brings it back)`, (name: string) => `${name} gelöscht (Strg+Z holt ihn zurück)`],

  // ---- the legends ----------------------------------------------------------------------------------------------
  perfOnCanvas: [(name: string) => `${name} on the canvas`, (_name: string) => "Kennwerte auf der Zeichenfläche"],
  closeOverlay: ["Close the overlay", "Überlagerung schließen"],
  complyOnCanvas: ["Compliance on the canvas", "Kriterienprüfung auf der Zeichenfläche"],
  closeComply: ["Close the compliance marks", "Markierungen der Kriterienprüfung schließen"],
  frameAria: ["The frame", "Der Rahmen"],
  frame: ["frame", "Rahmen"],
  frameUsed: ["support, carries a wall", "Auflager, trägt eine Wand"],
  frameFree: ["support, no wall on it", "Auflager ohne Wand"],
  frameBay: ["braced bay", "ausgesteiftes Feld"],
  utilLow: ["little used", "gering ausgenutzt"],
  utilHigh: ["nearly full", "nahezu ausgelastet"],
  utilOver: ["over the limit", "über der Grenze"],
  utilExcluded: ["left out next to a support", "neben einem Auflager ausgenommen"],
  utilLegendAria: ["Utilisation legend", "Legende der Ausnutzung"],
  materialLegendAria: ["Material legend", "Legende Material"],
  material: ["Material", "Material"],
  wallNot: ["does not carry", "trägt nicht"],
  wallCarries: ["carries", "trägt"],
  wallCarriesUsed: [(percent: number) => `carries, used ${percent}\u202f%`, (percent: number) => `trägt, Ausnutzung ${percent}\u202f%`],
  structureTool: ["Structure", "Tragwerk"],
  structureToolTitle: [
    "The utilisation of the slab and the carrying walls (comparison between designs, not a structural proof)",
    "Ausnutzung der Decke und der tragenden Wände (Vergleich zwischen Entwürfen, kein Standsicherheitsnachweis)",
  ],
  daylight: ["daylight", "Tageslicht"],
  daylightWindows: ["daylight with your windows", "Tageslicht mit Ihren Fenstern"],
  daylightAria: ["Daylight", "Tageslicht"],
  daylightGlazed: ["walls without a placed window count as fully glazed", "Wände ohne gesetztes Fenster gelten als voll verglast"],
  daylightRamp: ["light from the windows: dim to bright", "Licht von den Fenstern: schwach bis hell"],
  daylightRampShort: ["bright to dim", "hell bis schwach"],
  daylightHatch: [(depth: string) => `less light than ${depth} m from a full window`, (depth: string) => `weniger Licht als ${depth.replace(".", ",")} m hinter einem vollen Fenster`],
  daylightDark: [(dark: string, windows: boolean) => `dark ${dark} m²${windows ? " with your windows" : ""}`, (dark: string, windows: boolean) => `unbelichtet ${dark.replace(".", ",")} m²${windows ? " mit Ihren Fenstern" : ""}`],
  daylightTool: ["Daylight", "Tageslicht"],
  daylightToolTitle: [
    "Daylight while its line in the numbers is turned on: lit clay at the window to dim oat, hatched past the threshold",
    "Tageslicht, solange seine Zeile in den Kennwerten eingeschaltet ist: Tonrot am Fenster bis Hell in der Raumtiefe, schraffiert jenseits des Schwellenwerts",
  ],
  hatchFirst: ["the first measure's hatch", "Schraffur des ersten Kennwerts"],
  hatchSecond: ["the second measure's hatch", "Schraffur des zweiten Kennwerts"],
  midWords: ["a support stands in the middle of its facade; Floor could place the walls on it again", "ein Auflager steht in der Mitte seiner Fassade; Geschoss könnte die Wände wieder darauf setzen"],
  midFacade: [(apt: string) => `${apt} · support mid-facade`, (apt: string) => `${apt} · Auflager in Fassadenmitte`],

  // ---- a variant saved in the plan editor, the walls saved ------------------------------------------------------
  saved: [(variant: string, summary: string) => `${variant} saved: ${summary}`, (variant: string, summary: string) => `${variant} gespeichert: ${summary}`],
  nowInUse: [
    (variant: string, apt: string) => `${variant} is now in use for ${apt}; the earlier design stays in its list`,
    (variant: string, apt: string) => `${variant} wird jetzt für ${apt} verwendet; der frühere Entwurf bleibt in der Liste`,
  ],
  notMeasured: [
    (variant: string, failed: boolean) => `${variant} could not be measured${failed ? "" : " yet"}: see its task`,
    (variant: string, failed: boolean) => `${variant} konnte ${failed ? "" : "noch "}nicht gemessen werden: siehe Aufgabe`,
  ],
  carriedNotMeasured: [
    (n: number, sid: string) => `${n} of the designs carried to ${sid} could not be measured: see their tasks`,
    (n: number, sid: string) => `${n} der nach ${sid} mitgeführten Entwürfe ${plural(n, "konnte", "konnten")} nicht gemessen werden: siehe Aufgaben`,
  ],
  floorNoRooms: [
    "In Floor the walls between apartments move; the rooms are drawn in Apartments",
    "In Geschoss werden die Wohnungstrennwände verschoben; die Räume werden in Wohnungen gezeichnet",
  ],

  // ---- comments and sketches ------------------------------------------------------------------------------------
  sketchStart: ["Start the sketch on a floor of the building.", "Die Skizze auf einem Geschoss des Gebäudes beginnen."],
  undoStroke: ["a stroke of the sketch", "ein Strich der Skizze"],
  notStored: [(why: string) => `Not stored: ${why}`, (why: string) => `Nicht gespeichert: ${why}`],
  noProject: ["no project is open", "kein Projekt geöffnet"],
  noComment: ["the server returned no comment", "der Server hat keinen Kommentar zurückgegeben"],
  commentUsed: [(by: string | null | undefined) => `used${by ? ` by ${by}` : ""}`, (by: string | null | undefined) => `verwendet${by ? ` von ${by}` : ""}`],
  commentOutdated: ["outdated", "veraltet"],
  commentArchived: ["archived", "archiviert"],
  commentSent: [(turns: readonly (string | number)[]) => `sent in turn ${turns.join(", ")}`, (turns: readonly (string | number)[]) => `gesendet in Runde ${turns.join(", ")}`],
  commentOpen: ["open", "offen"],
  sketchAcross: [(apts: readonly string[]) => `sketch${apts.length ? ` across ${apts.join(", ")}` : ""}`, (apts: readonly string[]) => `Skizze${apts.length ? ` über ${apts.join(", ")}` : ""}`],
  deleteAsk: [(id: string, sketch: boolean) => `Delete ${id}${sketch ? " and its sketch" : ""}?`, (id: string, sketch: boolean) => `${id}${sketch ? " und die zugehörige Skizze" : ""} löschen?`],
  deleteLow: ["delete", "löschen"],
  deleteForGood: ["Delete this comment for good", "Diesen Kommentar endgültig löschen"],
  keep: ["keep", "behalten"],
  goesWithNext: ["goes with your next message", "wird mit Ihrer nächsten Nachricht gesendet"],
  edit: ["edit", "bearbeiten"],
  archive: ["archive", "archivieren"],
  newSketch: ["New sketch", "Neue Skizze"],
  newComment: ["New comment", "Neuer Kommentar"],
  sketchPlaceholder: ["Words to the sketch (optional). Enter keeps it.", "Text zur Skizze (optional). Enter behält sie."],
  commentPlaceholder: ["What should change here? Enter pins it; or drag to sketch.", "Was soll sich hier ändern? Enter setzt den Kommentar; oder ziehen, um zu skizzieren."],
  strokes: [(n: number) => `${n} stroke${n === 1 ? "" : "s"}`, (n: number) => `${n} ${plural(n, "Strich", "Striche")}`],
  strokeBack: ["Take the last stroke back (Ctrl+Z)", "Letzten Strich zurücknehmen (Strg+Z)"],
  undoLow: ["undo", "rückgängig"],
  cancelLow: ["cancel", "abbrechen"],
  done: ["Done", "Fertig"],
  strokeShort: ["too short to be a stroke", "zu kurz für einen Strich"],
  strokesMost: [(n: number) => `a sketch has at most ${n} strokes`, (n: number) => `eine Skizze hat höchstens ${n} Striche`],
  pointsMost: [(n: number) => `a sketch has at most ${n} points`, (n: number) => `eine Skizze hat höchstens ${n} Punkte`],
  sketchLabel: [(id: string, apts: string) => `${id} sketch${apts ? ` ${apts}` : ""}`, (id: string, apts: string) => `${id} Skizze${apts ? ` ${apts}` : ""}`],
  sketchWhere: [(where: string) => `Sketch across ${where || "no apartment"}`, (where: string) => `Skizze über ${where || "keiner Wohnung"}`],
  sketchTool: ["Sketch", "Skizze"],
  sketchToolTitle: ["Draw on the plan (S)", "Auf dem Grundriss zeichnen (S)"],
  sketchMark: ["sketch", "Skizze"],

  // ---- proposals, previews and the list of an apartment's designs -----------------------------------------------
  showProposal: [(id: string) => `Show ${id}`, (id: string) => `${id} anzeigen`],
  accepted: ["accepted", "übernommen"],
  acceptFor: [(id: string, apt: string) => `Accept ${id} for ${apt}`, (id: string, apt: string) => `${id} für ${apt} übernehmen`],
  acceptOne: [(k: string | null | undefined) => `Accept${k ? ` ${k}` : ""}`, (k: string | null | undefined) => (k ? `${k} übernehmen` : "Übernehmen")],
  accept: ["Accept", "Übernehmen"],
  replace: ["Replace", "Ersetzen"],
  replaceTitle: [(apt: string, variant: string) => `Replace the accepted design of ${apt} with ${variant}`, (apt: string, variant: string) => `Den übernommenen Entwurf von ${apt} durch ${variant} ersetzen`],
  previewTag: [(variant: string) => `preview ${variant}`, (variant: string) => `Vorschau ${variant}`],
  designsOf: [(apt: string) => `Designs of ${apt}`, (apt: string) => `Entwürfe von ${apt}`],
  designsCount: [
    (n: number, previewing: boolean) => `${n === 1 ? "1 design" : `${n} designs`}${previewing ? " · previewing" : ""}`,
    (n: number, previewing: boolean) => `${n} ${plural(n, "Entwurf", "Entwürfe")}${previewing ? " · Vorschau" : ""}`,
  ],
  showAcceptedTitle: ["Show the accepted design again", "Den übernommenen Entwurf wieder anzeigen"],
  showAccepted: ["show accepted", "übernommenen zeigen"],
  endPreview: ["end preview", "Vorschau beenden"],
  closeList: ["Close the list", "Liste schließen"],
  closeListTitle: ["Close the list (Esc); the selection stays", "Liste schließen (Esc); die Auswahl bleibt"],
  rowAccepted: [(variant: string) => `${variant} is accepted`, (variant: string) => `${variant} ist übernommen`],
  rowShow: [(variant: string) => `Show ${variant} on the canvas`, (variant: string) => `${variant} auf der Zeichenfläche anzeigen`],
  rowOpens: [(why: string | null | undefined, sheet: string) => `${why ?? "It has no drawing"}: opens its ${sheet}`, (why: string | null | undefined, _sheet: string) => `${why ?? "Keine Zeichnung vorhanden"}: öffnet das Entwurfsblatt`],
  checkedByTools: ["checked by the tools; no review", "von den Werkzeugen geprüft; keine Begutachtung"],
  acceptedBefore: ["accepted before", "früher übernommen"],
  earlier: ["earlier", "früher"],
  openSheetAt: [(sheet: string, job: string, variant: string) => `Open the ${sheet} of ${job} at ${variant}`, (_sheet: string, job: string, variant: string) => `Entwurfsblatt von ${job} bei ${variant} öffnen`],
  sheetName: [(sheet: string) => sheet, (_sheet: string) => "Entwurfsblatt"],
  openSheetOf: [(sheet: string, variant: string, task: string, job: string) => `Open the ${sheet} of ${variant} (${task} ${job})`, (_sheet: string, variant: string, _task: string, job: string) => `Entwurfsblatt von ${variant} öffnen (Aufgabe ${job})`],
  oneAccepted: [(id: string) => `${id} accepted`, (id: string) => `${id} übernommen`],
  plansAccepted: [(n: number) => `${n} plans accepted`, (n: number) => `${n} Grundrisse übernommen`],
  allAccepted: [(job: string) => `Every plan of ${job} accepted`, (job: string) => `Alle Grundrisse von ${job} übernommen`],
  planFlagsAria: ["What the studio's parts say of this plan", "Hinweise der Studio-Bausteine zu diesem Grundriss"],
  planFlagFrom: [(part: string) => `from the studio's part ${part}`, (part: string) => `vom Studio-Baustein ${part}`],

  // ---- the tags on the plan -------------------------------------------------------------------------------------
  noComplying: [(apt: string) => `${apt}: no complying interior in the archive`, (apt: string) => `${apt}: kein Grundriss im Archiv erfüllt die Kriterien`],
  complyingSoFar: [(apt: string, n: number) => `${apt}: ${n} complying interiors so far`, (apt: string, n: number) => `${apt}: bisher ${plural(n, "erfüllt", "erfüllen")} ${n} ${plural(n, "Grundriss", "Grundrisse")} die Kriterien`],
  noneComply: ["none comply", "kein Treffer"],
  nComply: [(n: number) => `${n} comply`, (n: number) => `${n} Treffer`],
  draftTitle: ["Your edit of this apartment is kept as a draft: double-click it to go on", "Ihre Bearbeitung dieser Wohnung ist als Zwischenstand gesichert: Doppelklick, um fortzufahren"],
  draft: ["draft", "Zwischenstand"],
  retypeTitle: ["Change the type of this room: the apartment opens with the change", "Raumtyp dieses Raums ändern: Die Wohnung wird mit der Änderung geöffnet"],
  noLongerFits: ["This design no longer fits its outline", "Dieser Entwurf passt nicht mehr zu seinem Umriss"],
  roomType: ["Room type", "Raumtyp"],
  area: [(m2: number) => `${num(m2, 1, "en")} m²`, (m2: number) => `${num(m2, 1, "de")} m²`],

  // ---- the outlines moved in Floor ------------------------------------------------------------------------------
  outlinesHead: ["Floor: moving the outlines", "Geschoss: Umrisse verschieben"],
  outlinesAria: ["Moving the outlines", "Umrisse verschieben"],
  outlinesDoneTitle: ["Save the moved walls as a new subdivision and leave (Esc)", "Verschobene Wände als neue Aufteilung speichern und beenden (Esc)"],
  outlinesNotFloor: ["not in Floor", "nicht in Geschoss"],
  outlinesChoose: ["Choose an option first: its outlines can be moved once it is the subdivision in use", "Zuerst eine Variante wählen: Ihre Umrisse lassen sich verschieben, sobald sie die verwendete Aufteilung ist"],
  outlinesRunning: ["Something is running: wait for it or stop it, then move the outlines", "Es läuft noch eine Berechnung: abwarten oder stoppen, dann die Umrisse verschieben"],
  outlinesLine: [
    (sid: string, other: string | null) =>
      `${other ? `Moving the outlines of ${sid}, the subdivision in use (option ${other} is edited once it is chosen)` : `Moving the outlines of ${sid}`}: drag a wall between two apartments; Ctrl+Z takes a step back; Done or Esc saves them as a new subdivision.`,
    (sid: string, other: string | null) =>
      `${other ? `Umrisse von ${sid} verschieben, der verwendeten Aufteilung (Variante ${other} wird bearbeitet, sobald sie gewählt ist)` : `Umrisse von ${sid} verschieben`}: eine Wand zwischen zwei Wohnungen ziehen; Strg+Z nimmt einen Schritt zurück; Fertig oder Esc speichert sie als neue Aufteilung.`,
  ],

  editOutlines: ["Edit apartment outlines", "Wohnungsumrisse bearbeiten"],
  editOutlinesTitle: [
    "Move the walls between the apartments of the floor plan in use (or double-click an apartment); saved as a new subdivision",
    "Wände zwischen den Wohnungen des verwendeten Geschossgrundrisses verschieben (oder Doppelklick auf eine Wohnung); wird als neue Aufteilung gespeichert",
  ],

  // ---- the windows on the facade --------------------------------------------------------------------------------
  winNotFixed: [
    (building: string) => `building ${building} is not fixed yet: windows are drawn once a subdivision is chosen on it`,
    (building: string) => `Gebäude ${building} steht noch nicht fest: Fenster werden gezeichnet, sobald darauf eine Aufteilung gewählt ist`,
  ],
  winNotSaved: [(why: string) => `Not saved: ${why}`, (why: string) => `Nicht gespeichert: ${why}`],
  winNotDone: [(why: string) => `Not done: ${why}`, (why: string) => `Nicht ausgeführt: ${why}`],
  winStep: ["a windows step", "ein Fensterschritt"],
  winMore: [(n: number) => (n > 0 ? ` (and ${n} more)` : ""), (n: number) => (n > 0 ? ` (und ${n} weitere)` : "")],
  winAdded: [(id: string, more: string) => `added window ${id}${more}`.replace(/ +/g, " "), (id: string, more: string) => `Fenster ${id} hinzugefügt${more}`.replace(/ +/g, " ")],
  winMoved: [(id: string, more: string) => `moved window ${id}${more}`, (id: string, more: string) => `Fenster ${id} verschoben${more}`],
  winChanged: [(id: string, more: string) => `changed window ${id}${more}`, (id: string, more: string) => `Fenster ${id} geändert${more}`],
  winRemoved: [(id: string, more: string) => `removed window ${id}${more}`, (id: string, more: string) => `Fenster ${id} entfernt${more}`],
  winSwitched: [(floor: number, on: boolean, more: string) => `windows of floor ${floor} ${on ? "on" : "off"}${more}`, (floor: number, on: boolean, more: string) => `Fenster von Geschoss ${floor} ${on ? "ein" : "aus"}${more}`],
  winWallDeleted: [(on: boolean, more: string) => `${on ? "deleted" : "brought back"} a wall's windows${more}`, (on: boolean, more: string) => `Fenster einer Wand ${on ? "gelöscht" : "wiederhergestellt"}${more}`],
  winFollowed: ["the windows followed a changed design since", "die Fenster sind seither einem geänderten Entwurf gefolgt"],
  winNoUndo: [
    "That window step can no longer be undone: the windows followed a changed design since",
    "Dieser Fensterschritt lässt sich nicht mehr rückgängig machen: Die Fenster sind seither einem geänderten Entwurf gefolgt",
  ],
  winNoRedo: [
    "That window step can no longer be redone: the windows followed a changed design since",
    "Dieser Fensterschritt lässt sich nicht mehr wiederholen: Die Fenster sind seither einem geänderten Entwurf gefolgt",
  ],
  winDoorHere: ["A door lies here: a window goes beside it", "Hier liegt eine Tür: Ein Fenster kommt daneben"],
  winNoModule: ["No module of this facade is free here", "Hier ist kein Modul dieser Fassade frei"],
  winChip: [(id: string, auto: boolean) => `Window ${id}${auto ? ", automatic" : ""}`, (id: string, auto: boolean) => `Fenster ${id}${auto ? ", automatisch" : ""}`],
  winRemoveTitle: [
    (id: string, width: string, auto: boolean) => `Remove the window ${id}, ${width} m (Delete)${auto ? ": the automatic placement leaves it out while its wall stays as it is" : ""}`,
    (id: string, width: string, auto: boolean) => `Fenster ${id} entfernen, ${width} m (Entf)${auto ? ": Die automatische Platzierung lässt es aus, solange seine Wand bleibt, wie sie ist" : ""}`,
  ],
  winAutoAgain: [
    (id: string) => `Automatic again: the automatic placement takes ${id} back (it may move or resize it)`,
    (id: string) => `Wieder automatisch: Die automatische Platzierung übernimmt ${id} wieder (sie kann es verschieben oder seine Größe ändern)`,
  ],
  winAutoAria: [(floor: number) => `The automatic windows of floor ${floor}`, (floor: number) => `Die automatischen Fenster von Geschoss ${floor}`],
  winWhat: [
    (auto: boolean, room: string | null | undefined, placed: boolean) => (auto ? `Automatic${room ? `, ${room}` : ""}` : placed ? "Yours (was automatic)" : "Yours"),
    (auto: boolean, room: string | null | undefined, placed: boolean) => (auto ? `Automatisch${room ? `, ${roomFull(room, "de")}` : ""}` : placed ? "Ihres (war automatisch)" : "Ihres"),
  ],
  winAutoState: [(floor: number, off: boolean) => `Automatic windows on floor ${floor}: ${off ? "off" : "on"}`, (floor: number, off: boolean) => `Automatische Fenster in Geschoss ${floor}: ${off ? "aus" : "ein"}`],
  winTurnOn: ["Turn on", "Einschalten"],
  winTurnOff: ["Turn off", "Ausschalten"],
  winTurnOffTitle: ["Stop the automatic windows on this floor and remove them (yours stay)", "Automatische Fenster in diesem Geschoss beenden und entfernen (Ihre bleiben)"],
  winPlaceAgain: ["Place again", "Neu platzieren"],
  winPlaceAgainTitle: ["Place the automatic windows of this floor again, the ones you deleted too", "Die automatischen Fenster dieses Geschosses neu platzieren, auch die von Ihnen gelöschten"],
  winFlagsAria: [(id: string) => `What the studio says of window ${id}`, (id: string) => `Hinweise des Studios zu Fenster ${id}`],
  winTool: ["Windows", "Fenster"],
  winToolTitle: [
    "In Select: drag along a facade wall to place a window; click a window to select it, drag it or its ends; Delete removes it",
    "In Auswählen: entlang einer Außenwand ziehen, um ein Fenster zu setzen; ein Fenster anklicken, um es zu wählen, es oder seine Enden ziehen; Entf entfernt es",
  ],
  // what the studio says of a window (the flags): a neighbour of a wall is an apartment's id, a core or the hall
  flagCore: ["a core", "einem Kern"],
  flagHall: ["the hall", "dem Flur"],
  flagWallBetween: [(a: string, b: string, win: string) => `the wall between ${a} and ${b} ends in ${win}`, (a: string, b: string, win: string) => `die Wand zwischen ${a} und ${b} endet in ${win}`],
  flagRoomWall: [(a: string, b: string, win: string) => `the wall between ${a} and ${b} ends in ${win}`, (a: string, b: string, win: string) => `die Wand zwischen ${roomFull(a, "de")} und ${roomFull(b, "de")} endet in ${win}`],
  flagFreeWall: [(room: string, win: string) => `a free-standing wall in ${room} ends in ${win}`, (room: string, win: string) => `eine frei stehende Wand in ${roomFull(room, "de")} endet in ${win}`],
  flagLoggia: [(win: string) => `${win} lies in front of the loggia, which is open: it lights no room`, (win: string) => `${win} liegt vor der offenen Loggia: Es belichtet keinen Raum`],
  flagGable: [(win: string) => `${win} lies behind the gable bracing (a steel diagonal in front of it)`, (win: string) => `${win} liegt hinter der Giebelaussteifung (eine Stahldiagonale davor)`],
  flagLoggiaWall: [
    (win: string, apt: string, names: readonly string[]) => `${win} lies on the wall between the loggia of ${apt} and ${names.join(" and ")}`,
    (win: string, apt: string, names: readonly string[]) => `${win} liegt auf der Wand zwischen der Loggia von ${apt} und ${names.join(" und ")}`,
  ],
  flagDoor: [
    (apt: string, win: string) => `a door to the loggia of ${apt} takes part of ${win}: it is cut back to the part beside the door, or removed, when the plan is saved`,
    (apt: string, win: string) => `eine Tür zur Loggia von ${apt} nimmt einen Teil von ${win} ein: Beim Speichern des Grundrisses wird es auf den Teil neben der Tür gekürzt oder entfernt`,
  ],
  flagNoWindow: [(room: string) => `${room} has no window`, (room: string) => `${roomFull(room, "de")} hat kein Fenster`],
  flagEighth: [
    (room: string, glass: string, floor: string) => `${room} has ${glass} m² of window for ${floor} m² of floor, less than one eighth`,
    (room: string, glass: string, floor: string) => `${roomFull(room, "de")} hat ${glass.replace(".", ",")} m² Fensterfläche bei ${floor.replace(".", ",")} m² Grundfläche, weniger als ein Achtel`,
  ],

  // ---- locks, Delete and L --------------------------------------------------------------------------------------
  takenOut: ["taken out", "herausgenommen"],
  lockedByYou: [(apt: string) => `${apt} is locked by you: every step keeps it as it is (L unlocks)`, (apt: string) => `${apt} ist von Ihnen gesperrt: Die Wohnung bleibt in jedem Schritt, wie sie ist (L entsperrt)`],
  lockedAuto: [
    (apt: string) => `${apt} is locked: you chose, edited or had its interior redesigned, so every step keeps it (L unlocks)`,
    (apt: string) => `${apt} ist gesperrt: Sie haben den Grundriss gewählt, bearbeitet oder neu entwerfen lassen, deshalb bleibt er in jedem Schritt erhalten (L entsperrt)`,
  ],
  unlockedByYou: [(apt: string) => `${apt} is unlocked by you: a run may place it again (L locks)`, (apt: string) => `${apt} ist von Ihnen entsperrt: Ein Durchlauf kann den Grundriss neu einsetzen (L sperrt)`],
  unlocked: [(apt: string) => `${apt} is unlocked: a run may place it again (L locks)`, (apt: string) => `${apt} ist entsperrt: Ein Durchlauf kann den Grundriss neu einsetzen (L sperrt)`],
  roomLocked: [
    (name: string, apt: string) => `${name} of ${apt} is locked: its walls, doors and furniture stay when the apartment is placed again (L unlocks it)`,
    (name: string, apt: string) => `${name} von ${apt} ist gesperrt: Wände, Türen und Möbel bleiben, wenn in die Wohnung erneut ein Grundriss eingesetzt wird (L entsperrt)`,
  ],
  roomLock: [
    (name: string, apt: string) => `Lock ${name} of ${apt} (L): its walls, doors and furniture stay when the apartment is placed again`,
    (name: string, apt: string) => `${name} von ${apt} sperren (L): Wände, Türen und Möbel bleiben, wenn in die Wohnung erneut ein Grundriss eingesetzt wird`,
  ],
  nApartments: [(n: number) => `${n} apartments`, (n: number) => `${n} Wohnungen`],
  nSelected: [(n: number) => `${n} selected`, (n: number) => `${n} gewählt`],
  unlockAll: ["unlock all", "alle entsperren"],
  lockAll: ["lock all", "alle sperren"],
  takeOut: ["take out", "herausnehmen"],
  takeOutN: [(n: number) => `take out ${n}`, (n: number) => `${n} herausnehmen`],
  selectedAria: ["The selected apartments", "Die gewählten Wohnungen"],
  lockBarTitle: ["L: lock or unlock the selected apartments; every step keeps a locked apartment as it is", "L: gewählte Wohnungen sperren oder entsperren; eine gesperrte Wohnung bleibt in jedem Schritt, wie sie ist"],
  takeOutBarTitle: [
    "Delete: take the interiors out; the apartments stay, empty, and the next run of Apartments places them again",
    "Entf: Grundrisse herausnehmen; die Wohnungen bleiben leer bestehen, und der nächste Durchlauf von Wohnungen setzt wieder Grundrisse ein",
  ],
  variantBeforeUnknown: ["the variant before it is not known", "die vorherige Variante ist nicht bekannt"],
  notMadeInUse: [(id: string) => `${id} could not be made the one in use`, (id: string) => `${id} konnte nicht zur verwendeten Variante gemacht werden`],
  noInterior: [(apts: string, n: number) => `${apts} ${n === 1 ? "has" : "have"} no interior to take out`, (apts: string, n: number) => `${apts} ${plural(n, "hat", "haben")} keinen Grundriss zum Herausnehmen`],
  undoTakingOut: [(apts: string) => `taking out ${apts}`, (apts: string) => `Herausnehmen von ${apts}`],
  takenOutNote: [
    (apts: string, n: number) => `Taken out: ${apts}. The next run of Apartments places ${n === 1 ? "it" : "them"} again; Ctrl+Z brings ${n === 1 ? "it" : "them"} back`,
    (apts: string, _n: number) => `Herausgenommen: ${apts}. Der nächste Durchlauf von Wohnungen setzt dort wieder Grundrisse ein; Strg+Z macht das Herausnehmen rückgängig`,
  ],
  undoLocking: [(locking: boolean, what: string) => `${locking ? "locking" : "unlocking"} ${what}`, (locking: boolean, what: string) => `${locking ? "Sperren" : "Entsperren"} von ${what}`],
  lockedNote: [
    (apts: string, n: number) => `Locked: ${apts}. Every step keeps ${n === 1 ? "it" : "them"} as ${n === 1 ? "it is" : "they are"}`,
    (apts: string, n: number) => `Gesperrt: ${apts}. ${plural(n, "Bleibt", "Bleiben")} in jedem Schritt unverändert`,
  ],
  unlockedNote: [(what: string) => `Unlocked: ${what}`, (what: string) => `Entsperrt: ${what}`],
  onlyRoomsInUse: ["Only rooms of an interior in use can be locked", "Nur Räume eines verwendeten Grundrisses können gesperrt werden"],
  roomsLockedNote: [
    (rooms: string) => `Locked: ${rooms}. Its walls, doors and furniture stay when the apartment is placed again`,
    (rooms: string) => `Gesperrt: ${rooms}. Wände, Türen und Möbel bleiben, wenn in die Wohnung erneut ein Grundriss eingesetzt wird`,
  ],
});
