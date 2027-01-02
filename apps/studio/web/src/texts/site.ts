// The texts of the 3D view and of the site view, English and German: the city in 3D with the building picked in it
// (its card, the cutting plane's knob, the hints, the storey picker), the roof's guide and the map's line on the plan,
// the bar beside what is selected of the building (outline, cores, supports, grid, roof) with "+ Add", the line the
// plan says after a building is picked, and the hover label of the extension in 3D. See common.ts for how the texts
// of the page are laid out.
//
// The German follows ui's glossary and the Design Brief's table (texts/brief.ts): the base is "Basis", a support
// "Auflager", the grid "Raster", a storey "Geschoss", the extension "Aufstockung", a wall on the facade "Außenwand",
// a wall between apartments "Wohnungstrennwand". Keys are named as a German keyboard names them (Strg, Umschalt, Entf).
//
// English reads as it always did, its numbers included (fixed decimals with a point); German writes them through
// ui's `num`.
import { getLang, list, num, plural, texts, aptType, roomLabel, textsIn } from "@spatialtimber/ui/lang";
import type { Lang } from "@spatialtimber/ui/lang";
import { CANVAS } from "./canvas";

/** A number with `d` decimals: English as the files wrote it (`toFixed`), German with its comma. */
export const fx = (v: number, d: number, l: Lang = getLang()): string => (l === "de" ? num(v, d, "de") : v.toFixed(d));
const en = (v: number, d: number) => v.toFixed(d);
const de = (v: number, d: number) => num(v, d, "de");

/** A core's name as the building gives it ("Core 1"): German "Kern 1"; a name of the visitor's own stays. */
const kern = (name: string) => name.replace(/^Core (\d+)$/, "Kern $1");
// the compass word of a facade (ui's `facing`), as the first part of "Nord-Fassade" (as texts/brief.ts)
const FACING_DE: Record<string, string> = { north: "Nord", "north-east": "Nordost", east: "Ost", "south-east": "Südost", south: "Süd", "south-west": "Südwest", west: "West", "north-west": "Nordwest" };

type WallKind = "facade" | "boundary" | "inner";
const WALL_EN: Record<WallKind, string> = { facade: "Facade wall", boundary: "Boundary wall", inner: "Inner wall" };
const WALL_DE: Record<WallKind, string> = { facade: "Außenwand", boundary: "Wohnungstrennwand", inner: "Innenwand" };

/** what was set by hand on a building: the outline, cores, supports */
export type Work = { outline: boolean; cores: number; supports: number };
const workEn = (w: Work): string[] => [w.outline ? "the outline" : "", w.cores ? `${w.cores} ${w.cores === 1 ? "core" : "cores"}` : "", w.supports ? `${w.supports} ${w.supports === 1 ? "support" : "supports"}` : ""].filter(Boolean);
const workDe = (w: Work): string[] => [w.outline ? "der Umriss" : "", w.cores ? `${w.cores} ${plural(w.cores, "Kern", "Kerne")}` : "", w.supports ? `${w.supports} Auflager` : ""].filter(Boolean);
const andEn = (xs: readonly string[]) => (xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** an apartment type in the hover label: "4r" as "4-room apartment", German by ui's `aptType`; another name stays */
const typeEn = (name: string) => {
  const m = /^(\d+)\s*r(?:oom)?$/i.exec(name.trim());
  return m ? `${m[1]}-room apartment` : name;
};
const typeDe = (name: string) => {
  const m = /^(\d+)\s*r(?:oom)?$/i.exec(name.trim());
  return m ? `${m[1]}-Zimmer-Wohnung` : aptType(name, "de");
};

export const SITE = texts({
  // ---- the bar beside what is selected of the building -------------------------------------------------------------
  theBuilding: ["The building", "Das Gebäude"],
  roofSize: [(along: number, across: number) => `roof ${en(along, 2)} m x ${en(across, 2)} m`, (along: number, across: number) => `Dach ${de(along, 2)} m x ${de(across, 2)} m`],
  baseAt: [(h: number) => `base at ${en(h, 1)} m`, (h: number) => `Basis auf ${de(h, 1)} m`],
  grid: ["Grid", "Raster"],
  gridStep: [(g: number) => `${g} m`, (g: number) => `${String(g).replace(".", ",")} m`],
  /** the gaps from the roof's edges to the first grid line, along and across; each a pair of metres */
  gridGaps: [
    (a: [number, number], c: [number, number]) => {
      const pair = (p: number, q: number) => (Math.abs(p - q) < 0.006 ? `${en(p, 2)} m at both ends` : `${en(p, 2)} m and ${en(q, 2)} m`);
      return `to the roof's edges: ${pair(a[0], a[1])} along, ${pair(c[0], c[1])} across`;
    },
    (a: [number, number], c: [number, number]) => {
      const pair = (p: number, q: number) => (Math.abs(p - q) < 0.006 ? `${de(p, 2)} m an beiden Enden` : `${de(p, 2)} m und ${de(q, 2)} m`);
      return `bis zu den Dachkanten: ${pair(a[0], a[1])} längs, ${pair(c[0], c[1])} quer`;
    },
  ],
  north: [(deg: number) => `north ${deg}°`, (deg: number) => `Norden ${deg}°`],
  nSelected: [(n: number) => `${n} selected`, (n: number) => `${n} gewählt`],
  /** what a selection of several holds: "the outline, 2 cores, 5 supports" */
  parts: [(w: Work) => workEn(w).join(", "), (w: Work) => workDe(w).join(", ")],
  farApart: [(n: number) => `${n} over 6.25 m apart`, (n: number) => `${n} mit über 6,25 m Abstand`],
  support: ["Support", "Auflager"],
  fromLeftTop: [(x: number, y: number) => `${en(x, 2)} m from the left, ${en(y, 2)} m from the top`, (x: number, y: number) => `${de(x, 2)} m von links, ${de(y, 2)} m von oben`],
  atXY: [(x: number, y: number) => `${en(x, 2)} m, ${en(y, 2)} m`, (x: number, y: number) => `${de(x, 2)} m; ${de(y, 2)} m`],
  overFromNext: ["over 6.25 m from the next", "über 6,25 m vom nächsten"],
  outline: ["Outline", "Umriss"],
  size: [(w: number, h: number) => `${en(w, 2)} m x ${en(h, 2)} m`, (w: number, h: number) => `${de(w, 2)} m x ${de(h, 2)} m`],
  area: [(a: number) => `${en(a, 0)} m²`, (a: number) => `${de(a, 0)} m²`],
  coreName: [(name: string) => name, (name: string) => kern(name)],
  placeAgain: [
    (why: "inner" | "north" | "even", facing: string | null) => (why === "inner" ? "Place all on the inner facades" : why === "north" && facing ? `Place all on the ${facing} facade` : "Space all evenly"),
    (why: "inner" | "north" | "even", facing: string | null) => (why === "inner" ? "Alle an den Innenfassaden platzieren" : why === "north" && facing ? `Alle an der ${FACING_DE[facing] ?? facing}-Fassade platzieren` : "Alle gleichmäßig verteilen"),
  ],
  placeAgainTitle: [
    (inner: boolean) =>
      `Every core placed again, ${inner ? "the first at the inner corner of the L, the others along its inner facades, alternating legs" : "evenly spaced along the long facade that gets the least sun, so the sunny one stays free for living rooms"}; the supports generated again with them, none over 6.25 m apart (one Ctrl+Z brings both back)`,
    (inner: boolean) =>
      `Alle Kerne werden neu platziert, ${inner ? "der erste an der Innenecke des L, die weiteren entlang seiner Innenfassaden, abwechselnd an beiden Schenkeln" : "gleichmäßig verteilt an der langen Fassade mit der geringsten Besonnung, damit die sonnige für Wohnräume frei bleibt"}; die Auflager werden mit ihnen neu generiert, keines mit über 6,25 m Abstand (einmal Strg+Z stellt beides wieder her)`,
  ],
  /** a core type in the bar's list: English the type's own label, German the plan's short name (texts/canvas.ts) */
  coreTypeOption: [(_id: "stair-wrap" | "twin-lift", label: string) => label, (id: "stair-wrap" | "twin-lift", _label: string) => textsIn(CANVAS, "de").coreType(id)],
  barAria: [(title: string) => `${title}: its numbers and actions`, (title: string) => `${title}: Werte und Aktionen`],
  typeOf: [(name: string) => `type of ${name}`, (name: string) => `Typ von ${kern(name)}`],
  findAnother: ["Find another building", "Anderes Gebäude suchen"],
  gridAgain: ["Place it on the roof again", "Erneut auf dem Dach platzieren"],
  gridAgainTitle: [
    "The grid on the roof in 3D: its origin at a roof corner, its direction along a roof edge",
    "Das Raster auf dem Dach in 3D: sein Ursprung an einer Dachecke, seine Richtung entlang einer Dachkante",
  ],
  selectAllSupports: ["Select all supports", "Alle Auflager auswählen"],
  delete: ["Delete", "Löschen"],
  deleteTitle: ["Delete (Del); Ctrl+Z brings it back", "Löschen (Entf); Strg+Z stellt es wieder her"],

  // ---- "+ Add" ---------------------------------------------------------------------------------------------------------
  add: ["+ Add", "+ Hinzufügen"],
  stop: ["Stop", "Beenden"],
  stopTitle: ["Stop adding (Esc)", "Hinzufügen beenden (Esc)"],
  addOutline: ["Outline", "Umriss"],
  addOutlineHint: ["the footprint of the extension", "die Grundfläche der Aufstockung"],
  addCore: ["Core", "Kern"],
  addCoreHint: ["a stair core, two corners", "ein Treppenkern, zwei Ecken"],
  addSupport: ["Support", "Auflager"],
  addSupportHint: ["one point on a facade", "ein Punkt an einer Fassade"],
  addSupports: ["Supports: generate", "Auflager: generieren"],
  addSupportsHint: [
    "around the outline at most the span apart, at the cores' corners, facing each other",
    "entlang des Umrisses höchstens im Abstand der Spannweite, an den Ecken der Kerne, einander gegenüber",
  ],
  generateAgain: ["Generate again", "Neu generieren"],
  generateAgainHint: ["The supports placed again along every facade (Ctrl+Z brings these back)", "Die Auflager werden an jeder Fassade neu platziert (Strg+Z stellt die bisherigen wieder her)"],
  clearAll: ["Clear all", "Alle entfernen"],
  clearAllHint: ["Every support removed (Ctrl+Z brings them back)", "Alle Auflager werden entfernt (Strg+Z stellt sie wieder her)"],
  addingOutlineRect: ["Outline: click two corners", "Umriss: zwei Ecken anklicken"],
  addingOutline: ["Outline: click its corners, Enter closes it", "Umriss: die Ecken anklicken, die Eingabetaste schließt ihn"],
  addingCore: ["Core: click two corners", "Kern: zwei Ecken anklicken"],
  addingSupport: ["Support: click a facade", "Auflager: eine Fassade anklicken"],

  // ---- the city in 3D --------------------------------------------------------------------------------------------------
  loadingSite: ["Loading the site model ...", "Das Modell der Umgebung wird geladen ..."],
  loading3d: ["Loading the 3D view ...", "Die 3D-Ansicht wird geladen ..."],
  storeyShown: ["Storey shown", "Angezeigtes Geschoss"],
  closedBuilding: ["The closed building", "Das geschlossene Gebäude"],
  storeyTitle: [(n: number) => `Storey ${n}: in full, the ones above lifted away`, (n: number) => `Geschoss ${n}: vollständig, die Geschosse darüber abgehoben`],
  showsStoreys: [(n: number) => `the 3D view shows ${n} storey${n === 1 ? "" : "s"}`, (n: number) => `die 3D-Ansicht zeigt ${n} ${plural(n, "Geschoss", "Geschosse")}`],
  showsNoStoreys: ["the 3D view shows no storeys now", "die 3D-Ansicht zeigt derzeit keine Geschosse"],
  selectedAria: ["the building selected", "das gewählte Gebäude"],
  nBuildings: [(n: number) => `${n} ${n === 1 ? "building" : "buildings"}`, (n: number) => `${n} Gebäude`],
  rowBase: ["base", "Basis"],
  rowOutline: ["outline", "Umriss"],
  backToIt: ["Back to it", "Zurück zum Gebäude"],
  useThis: ["Use this building", "Dieses Gebäude verwenden"],
  clearSelection: ["Clear the selection", "Auswahl aufheben"],
  clearSelectionTitle: ["Clear the selection (Esc)", "Auswahl aufheben (Esc)"],
  baseHeight: ["Base height", "Höhe der Basis"],
  metres1: [(v: number) => `${en(v, 1)} m`, (v: number) => `${de(v, 1)} m`],
  metres2: [(v: number) => `${en(v, 2)} m`, (v: number) => `${de(v, 2)} m`],
  baseKnobTitle: [
    "Drag up or down to set the base (Alt: no snap). Arrows: 0.1 m, Shift and an arrow: the next snap. Double-click: back to the start.",
    "Nach oben oder unten ziehen, um die Basis festzulegen (Alt: ohne Einrasten). Pfeiltasten: 0,1 m, Umschalt und Pfeiltaste: der nächste Rastpunkt. Doppelklick: zurück zum Anfang.",
  ],
  hintStoreysToday: [
    "Click a storey or pick one on the left; on the storey picked, a click selects an apartment, as on the plan.",
    "Ein Geschoss anklicken oder links eines wählen; im gewählten Geschoss wählt ein Klick eine Wohnung aus, wie im Grundriss.",
  ],
  hintStoreys: [
    "Click an apartment on any storey to select it, as on the plan; pick a storey on the left to see it alone.",
    "Eine Wohnung in einem beliebigen Geschoss anklicken, um sie auszuwählen, wie im Grundriss; links ein Geschoss wählen, um es allein zu sehen.",
  ],
  hintFixedPicked: ["This version's building is fixed; the 3D view shows it.", "Das Gebäude dieser Version steht fest; die 3D-Ansicht zeigt es."],
  hintFixed: ["This version is fixed; start a change of the building to pick one.", "Diese Version steht fest; eine Änderung des Gebäudes beginnen, um eines zu wählen."],
  loadingAround: [(label: string) => `Loading the buildings around ${label} ...`, (label: string) => `Die Gebäude um ${label} werden geladen ...`],
  notLoaded: [(label: string, why: string) => `The buildings around ${label} could not be loaded: ${why}`, (label: string, why: string) => `Die Gebäude um ${label} konnten nicht geladen werden: ${why}`],
  buildingInUse: ["the building in use", "das verwendete Gebäude"],
  buildingClicked: ["the building clicked", "das angeklickte Gebäude"],
  /** "2 roofs, base at 19.2 m" (`base` given) or "2 roofs, 21.4 m high" */
  roofsLine: [
    (n: number, base: number | null, high: number) => `${n} ${n === 1 ? "roof" : "roofs"}, ${base !== null ? `base at ${en(base, 1)} m` : `${en(high, 1)} m high`}`,
    (n: number, base: number | null, high: number) => `${n} ${plural(n, "Dach", "Dächer")}, ${base !== null ? `Basis auf ${de(base, 1)} m` : `${de(high, 1)} m hoch`}`,
  ],
  hintGridTurn: [
    "Move along a roof edge to turn the grid, click to fix it and go to the plan. Esc: back.",
    "Entlang einer Dachkante bewegen, um das Raster zu drehen; ein Klick legt es fest und führt zum Grundriss. Esc: zurück.",
  ],
  hintGridOrigin: ["Click a roof corner for the grid's origin. Esc: back.", "Eine Dachecke als Ursprung des Rasters anklicken. Esc: zurück."],
  hintInUse: [
    (address: string | null | undefined, line: string) => `The building in use in its city: ${address ? `${address}, ` : ""}${line}.`,
    (address: string | null | undefined, line: string) => `Das verwendete Gebäude in seiner Stadt: ${address ? `${address}, ` : ""}${line}.`,
  ],
  hintSearch: [
    "Search an address in the Design Brief's Building tab, or click the building to build on. Shift-click adds more roofs.",
    "In den Entwurfsvorgaben unter Gebäude eine Adresse suchen oder das Gebäude anklicken, auf dem gebaut werden soll. Umschalt-Klick fügt weitere Dächer hinzu.",
  ],
  sentence: [(line: string) => `${line}.`, (line: string) => `${line}.`],
  noBuildingAt: [(address: string) => `No building of the model stands at ${address}`, (address: string) => `An der Adresse ${address} steht kein Gebäude des Modells`],
  currentBuilding: ["current building", "aktuelles Gebäude"],
  /** the card's second line: the size, the height, and what Shift does or how many are selected */
  menuLine: [
    (s: { dims: [number, number] | null; height: number; inUse: boolean; count: number; cadastre: boolean }) =>
      [
        s.dims ? `${en(s.dims[0], 2)} x ${en(s.dims[1], 2)} m` : "",
        `${en(s.height, 1)} m high`,
        s.inUse ? "the building in use" : s.count > 1 ? `${s.count} buildings selected` : "Shift-click adds roofs",
        s.cadastre ? "no 3D model here: its footprint raised by its storeys (cadastre)" : "",
      ].filter(Boolean).join(" · "),
    (s: { dims: [number, number] | null; height: number; inUse: boolean; count: number; cadastre: boolean }) =>
      [
        s.dims ? `${de(s.dims[0], 2)} x ${de(s.dims[1], 2)} m` : "",
        `${de(s.height, 1)} m hoch`,
        s.inUse ? "das verwendete Gebäude" : s.count > 1 ? `${s.count} Gebäude gewählt` : "Umschalt-Klick fügt Dächer hinzu",
        s.cadastre ? "hier kein 3D-Modell: die Grundfläche um ihre Geschosse angehoben (Kataster)" : "",
      ].filter(Boolean).join(" · "),
  ],

  // ---- the plan under the building -------------------------------------------------------------------------------------
  /** the courtesy credit of the Berlin map data under the 3D site (the 2D map's credit, and another city's, come with the
   *  server's answer, by their codes: site/mapData.ts `cityCredit`): the holder and the licence are names and stay */
  credit: ["Geodata (c) Geoportal Berlin, dl-de/zero-2.0", "Geodaten (c) Geoportal Berlin, dl-de/zero-2.0"],
  noMap: [(why: string) => `No map: the server did not answer (${why}).`, (why: string) => `Keine Karte: Der Server hat nicht geantwortet (${why}).`],
  northAria: [(deg: number) => `north, ${deg} degrees from the plan's up`, (deg: number) => `Norden, ${deg} Grad gegenüber oben im Plan`],

  // ---- after a building is picked ---------------------------------------------------------------------------------------
  /** what was set by hand on the building before: "The outline, 2 cores and 5 supports" (`capital`), or as a part of a sentence */
  work: [(w: Work, capital: boolean) => (capital ? cap(andEn(workEn(w))) : andEn(workEn(w))), (w: Work, capital: boolean) => (capital ? cap(list(workDe(w), "de")) : list(workDe(w), "de"))],
  coresRemoved: [(n: number) => `${n} core(s) outside the new outline removed`, (n: number) => `${n} ${plural(n, "Kern", "Kerne")} außerhalb des neuen Umrisses entfernt`],
  supportsRemoved: ["the support points removed (+ Add, Supports places them again)", "die Auflagerpunkte entfernt (+ Hinzufügen, Auflager platziert sie neu)"],
  picked: [(address: string | null | undefined) => (address ? `${address} picked` : "Building picked"), (address: string | null | undefined) => (address ? `${address} gewählt` : "Gebäude gewählt")],
  pickedProposed: [
    (name: string, dropped: string, large: string | null) => `${name}: the outline starts on the first full grid line inside the roof${dropped ? `; ${dropped}` : ""}${large ? `; the outline is ${large}, so its structure is not checked` : ""}`,
    (name: string, dropped: string, large: string | null) => `${name}: Der Umriss beginnt auf der ersten vollen Rasterlinie innerhalb der Dachfläche${dropped ? `; ${dropped}` : ""}${large ? `; der Umriss ist ${large}, sein Tragwerk wird daher nicht geprüft` : ""}`,
  ],
  pickedKept: [
    (name: string) => `${name}: no grid cell fits inside its roof, so the outline stays as it was`,
    (name: string) => `${name}: In die Dachfläche passt kein Rasterfeld, der Umriss bleibt daher, wie er war`,
  ],
  bringsBack: [
    (address: string | null | undefined, work: Work | null) => `Ctrl+Z brings back ${address ?? "the building before"}${work ? ` (${andEn(workEn(work))})` : ""}`,
    (address: string | null | undefined, work: Work | null) => `Strg+Z stellt ${address ?? "das vorherige Gebäude"} wieder her${work ? ` (${list(workDe(work), "de")})` : ""}`,
  ],
  startOver: [
    (design: string) => `; Floor, Apartments and Walls start over, ${design} stays in Variants`,
    (design: string) => `; Geschoss, Wohnungen und Wände beginnen neu, ${design} bleibt im Variantenbaum`,
  ],
  pickedWhole: [(first: string, variants: string, back: string) => `${first}${variants}. ${back}.`, (first: string, variants: string, back: string) => `${first}${variants}. ${back}.`],

  // ---- the hover label of the extension in 3D ---------------------------------------------------------------------------
  wallKind: [(k: WallKind) => WALL_EN[k], (k: WallKind) => WALL_DE[k]],
  wallLabel: [(kind: string, m: number) => `${kind} · ${en(m, 1)} m`, (kind: string, m: number) => `${kind} · ${de(m, 1)} m`],
  tipMaterial: ["Material", "Material"],
  tipUtilisation: ["Utilisation", "Ausnutzung"],
  takenOut: ["taken out", "entfallen"],
  kept: ["kept", "verbleibend"],
  percent: [(v: number) => `${Math.round(v * 100)} %`, (v: number) => `${Math.round(v * 100)} %`],
  typeWords: [(name: string) => typeEn(name), (name: string) => typeDe(name)],
  tipRoom: [(name: string) => name, (name: string) => roomLabel(name, name, "de")],
  tipArea: [(a: number) => `${en(a, 1)} m²`, (a: number) => `${de(a, 1)} m²`],
});
