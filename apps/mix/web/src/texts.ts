// Every word of the Apartment Mix's page, English and German side by side (ui README, "Language: English and German";
// APP_RULES 26 to 32). English is the source. How it works has its own table (how.tsx). The sentences the server sends
// are in server/text/en.json and de.json, shown through `saidBy` below. German after ui/GLOSSARY.md.
import { plural, serverText, texts } from "@spatialtimber/ui";
import type { Lang } from "@spatialtimber/ui";
import DE from "../../server/text/de.json";

export const T = texts({
  // ---- the frame
  input: ["Input", "Eingabe"],
  result: ["Result", "Ergebnis"],
  badge: [(n: number) => `${n} options`, (n: number) => `${n} ${plural(n, "Variante", "Varianten")}`],
  startOverAsk: ["Back to the start building and mix. Your building, the mix and the options are cleared.", "Zurück zum Ausgangsgebäude und Ausgangsmix. Ihr Gebäude, der Mix und die Varianten werden verworfen."],
  engineStopped: [(why: string) => `The engine stopped: ${why}`, (why: string) => `Die Engine hat abgebrochen: ${why}`],

  // ---- the Generate tab
  generate: ["Generate", "Generieren"],
  estimate: [(s: string) => `about ${s} s`, (s: string) => `etwa ${s} s`],
  floors: ["Floors", "Geschosse"],
  floorsOne: ["One storey: nothing to mix", "Ein Geschoss: nichts zu mischen"],
  floorsMixed: ["mixed floors", "gemischte Geschosse"],
  floorsMixedTitle: ["A different plan per storey: together they meet the mix", "Je Geschoss ein anderer Grundriss: Zusammen erfüllen sie den Mix"],
  floorsSame: ["same floors", "gleiche Geschosse"],
  floorsSameTitle: ["The same plan on every storey: one floor alone has to meet the mix", "Gleicher Grundriss in allen Geschossen: Ein Geschoss allein muss den Mix erfüllen"],
  starting: ["Generating floor plans", "Grundrisse werden generiert"],
  plansOf: [(done: string, total: string) => `${done} of ${total} plans`, (done: string, total: string) => `${done} von ${total} Grundrissen`],
  // the engine's stage names, said by the page (the engine sends fixed English strings; an unknown one is shown as sent)
  stageDealing: ["Dealing candidates", "Kandidaten werden verteilt"],
  stageFree: ["Placing with Apartments-first", "Platzieren mit „Wohnungen zuerst“"],
  stageStrips: ["Placing with Fragments", "Platzieren mit „Fragmente“"],
  stageRankFloors: ["Ranking the floor plans", "Grundrisse werden nach Rang geordnet"],
  stageSnap: ["Snapping buildings to the columns", "Gebäude werden an den Stützen ausgerichtet"],
  stageRank: ["Ranking the options", "Varianten werden nach Rang geordnet"],
  // a building larger than the structure model takes
  size: [(a: string, b: string) => `${a} × ${b} m`, (a: string, b: string) => `${a} × ${b} m`],
  largeTitle: ["Too large for the structure model", "Zu groß für das Tragwerksmodell"],
  largeHint: [(size: string, max: string) => `The building is ${size}, the structure model takes at most ${max}. You can still generate: Structure stays empty.`,
    (size: string, max: string) => `Das Gebäude misst ${size}, das Tragwerksmodell nimmt höchstens ${max} auf. Generieren ist weiterhin möglich: Tragwerk bleibt leer.`],
  largeStruct: [(size: string, max: string) => `Too large for the structure model. The building is ${size}, the structure model takes at most ${max}. You can still generate: Structure stays empty.`,
    (size: string, max: string) => `Zu groß für das Tragwerksmodell. Das Gebäude misst ${size}, das Tragwerksmodell nimmt höchstens ${max} auf. Generieren ist weiterhin möglich: Tragwerk bleibt leer.`],

  // ---- the left panel
  secBuilding: ["1 · Building", "1 · Gebäude"],
  notClosed: ["outline not closed", "Umriss nicht geschlossen"],
  sumBuilding: [(cores: number, cols: number) => `${cores} core${cores === 1 ? "" : "s"} · ${cols || "no"} columns`, (cores: number, cols: number) => `${cores} ${plural(cores, "Kern", "Kerne")} · ${cols || "keine"} ${plural(cols, "Stütze", "Stützen")}`],
  secMix: ["2 · Target mix", "2 · Zielmix"],
  storeys: [(n: number) => `${n} storeys`, (n: number) => `${n} ${plural(n, "Geschoss", "Geschosse")}`],
  sumMix: [(floors: number, units: number | null) => `${floors} storeys${units === null ? "" : ` · ${units} apartments`}`, (floors: number, units: number | null) => `${floors} ${plural(floors, "Geschoss", "Geschosse")}${units === null ? "" : ` · ${units} ${plural(units, "Wohnung", "Wohnungen")}`}`],
  capacityEmpty: ["Draw the outline: the capacity follows from its roof.", "Umriss zeichnen: Die Kapazität ergibt sich aus der Dachfläche."],
  mixWaits: ["Generating: the mix waits.", "Wird generiert: Der Mix wartet."],

  // ---- the right panel: before a result
  resWorking: ["The engine is working: the options arrive when it is done.", "Die Engine arbeitet: Die Varianten erscheinen, sobald sie fertig ist."],
  resChanged: ["The building changed. Generate to see its floor plans.", "Das Gebäude wurde geändert. Generieren, um seine Grundrisse zu sehen."],
  resEmpty: ["Generate to see the floor plans for this building and mix.", "Generieren, um die Grundrisse für dieses Gebäude und diesen Mix zu sehen."],
  resNone: ["The engine found no floor plans for this building and mix. Try fewer apartments per core or another mix.", "Die Engine hat für dieses Gebäude und diesen Mix keine Grundrisse gefunden. Weniger Wohnungen je Kern oder einen anderen Mix versuchen."],

  // ---- the option on the canvas and its measures
  optOnCanvas: ["The option on the canvas", "Die Variante auf der Zeichenfläche"],
  optSummary: [(n: number, total: string | null) => `${n} apts${total === null ? "" : ` · all ${total}`}`, (n: number, total: string | null) => `${n} Whg.${total === null ? "" : ` · ges. ${total}`}`],
  optNote: [(n: number, avg: string, total: string | null) => `${n} apartments · ${avg} m² on average${total === null ? "" : ` · all measures ${total}`}`,
    (n: number, avg: string, total: string | null) => `${n} ${plural(n, "Wohnung", "Wohnungen")} · im Mittel ${avg} m²${total === null ? "" : ` · alle Kennwerte ${total}`}`],
  mMix: ["Mix match", "Mixtreue"],
  mFurn: ["Furnishable", "Möblierbarkeit"],
  mShape: ["Shape", "Zuschnitt"],
  mStruct: ["Structure", "Tragwerk"],
  per100: ["/ 100", "/ 100"],
  running: ["running", "läuft"],
  na: ["n/a", "k. A."],
  ofN: [(a: number, b: number) => `${a} of ${b}`, (a: number, b: number) => `${a} von ${b}`],
  better: [(share: number, n: number) => `better than ${share} % of the ${n} options`, (share: number, n: number) => `besser als ${share} % der ${n} Varianten`],
  onlyOption: ["the only option", "die einzige Variante"],
  thisOption: ["this option", "diese Variante"],
  options: ["options", "Varianten"],
  structWorking: ["the structure run is working", "die Tragwerksberechnung läuft"],
  scoring: ["scoring", "wird bewertet"],
  notAvailable: ["not available", "nicht verfügbar"],
  notAvailableWhy: [(why: string) => `not available: ${why}`, (why: string) => `nicht verfügbar: ${why}`],
  // the details of a picked measure
  furnNoAnswer: ["Every apartment is checked against the archive of furnished interiors. It has not answered.", "Jede Wohnung wird mit dem Archiv möblierter Grundrisse abgeglichen. Es hat nicht geantwortet."],
  furnNoWhy: [(why: string) => `Every apartment is checked against the archive of furnished interiors. ${why}`, (why: string) => `Jede Wohnung wird mit dem Archiv möblierter Grundrisse abgeglichen. ${why}`],
  furnBar: ["Furnishable apartments", "Möblierbare Wohnungen"],
  fits: ["fits", "passt"],
  maybe: ["maybe", "bedingt"],
  none: ["none", "keiner"],
  furnText: ["For each apartment the archive is searched for a furnished interior of its type that fits its outline: fits, fits with small changes (maybe), or none. Where the archive has none, an interior of another size is stretched to the apartment; if that works, it counts as maybe.",
    "Für jede Wohnung wird im Archiv ein möblierter Grundriss ihres Typs gesucht, der zu ihrem Umriss passt: passt, passt mit kleinen Änderungen (bedingt) oder keiner. Hat das Archiv keinen, wird ein Grundriss anderer Größe auf die Wohnung gestreckt; gelingt das, zählt sie als bedingt."],
  shapeText: ["Every apartment's outline is read: compact, few corners, a facade for each room, a sensible depth. On the plans each apartment has the colour of its own value, deep orange the best; the weakest is ringed. 100 is the best shape it knows.",
    "Der Umriss jeder Wohnung wird ausgewertet: kompakt, wenige Ecken, Fassade für jeden Raum, eine sinnvolle Tiefe. In den Grundrissen trägt jede Wohnung die Farbe ihres eigenen Werts, kräftiges Orange ist der beste; die schwächste ist umrandet. 100 ist der beste Zuschnitt, den der Kennwert kennt."],
  colsCarry: ["Columns carrying a wall", "Stützen unter einer Wand"],
  colsAwkward: ["Columns in an awkward place", "Stützen an ungünstiger Stelle"],
  structText: ["The structure surrogate reads the bare subdivision of each floor over the columns: how well the walls carry the floor above. 100 is the best. On the plans each slab has the colour of its load, hatched where it is over the limit.",
    "Das Ersatzmodell für das Tragwerk liest die reine Wohnungsaufteilung jedes Geschosses über den Stützen: wie gut die Wände die Decke darüber tragen. 100 ist der beste Wert. In den Grundrissen trägt jede Decke die Farbe ihrer Ausnutzung, schraffiert, wo sie über der Grenze liegt."],

  // ---- the ranked list
  noOnCanvas: [(n: number) => `no. ${n} on the canvas`, (n: number) => `Nr. ${n} auf der Zeichenfläche`],
  inRange: [(a: number, b: number) => `${a} of ${b} options in the range`, (a: number, b: number) => `${a} von ${b} Varianten im Bereich`],
  ranked: [(n: number) => `${n} options, ranked`, (n: number) => `${n} ${plural(n, "Variante", "Varianten")} nach Rang`],
  scoresComing: ["The scores are still coming in.", "Die Bewertungen treffen noch ein."],
  rampNote: ["Deep orange is the highest of this list, pale the lowest.", "Kräftiges Orange ist der höchste Wert dieser Liste, blass der niedrigste."],
  offNote: [(why: string) => `Furnishable, shape and structure are not available (${why}). The options rank by the mix match.`, (why: string) => `Möblierbarkeit, Zuschnitt und Tragwerk sind nicht verfügbar (${why}). Die Rangfolge der Varianten folgt der Mixtreue.`],
  colLead: ["mix", "Mix"],
  colAll: ["all", "ges."],
  colAllTitle: ["The total: furnishable 60, shape 25, structure 15", "Gesamtwert: Möblierbarkeit 60, Zuschnitt 25, Tragwerk 15"],
  colMix: ["mix", "Mix"],
  colMixTitle: ["How close the mix came to the target, 100 = exact", "Wie nah der Mix dem Zielmix kommt, 100 = genau"],
  colFurn: ["furn.", "möbl."],
  colFurnTitle: ["Apartments with a furnished interior in the archive", "Wohnungen mit einem möblierten Grundriss im Archiv"],
  colShape: ["shape", "Zuschn."],
  colShapeTitle: ["Compact, few corners, facade per room, depth", "Kompakt, wenige Ecken, Fassade je Raum, Tiefe"],
  colStruct: ["struct.", "Trag."],
  colStructTitle: ["Structure surrogate on the bare subdivision", "Ersatzmodell für das Tragwerk auf der reinen Wohnungsaufteilung"],
  allIsMix: ["The scores are not available: all is the mix match here", "Die Bewertungen sind nicht verfügbar: Der Gesamtwert ist hier die Mixtreue"],
  cellOff: [(why: string) => `Not available: ${why}`, (why: string) => `Nicht verfügbar: ${why}`],
  cellStructWorking: ["The structure run is still working", "Die Tragwerksberechnung läuft noch"],

  // ---- on the canvas
  floorTag: [(floor: number, units: number) => `Floor ${floor} · ${units} units`, (floor: number, units: number) => `Geschoss ${floor} · ${units} ${plural(units, "Wohnung", "Wohnungen")}`],
  floorTagEdit: [(floor: number, units: number) => `Floor ${floor} · ${units} units · edit the building here`, (floor: number, units: number) => `Geschoss ${floor} · ${units} ${plural(units, "Wohnung", "Wohnungen")} · Gebäude hier bearbeiten`],
  tagFurn: [(yes: number, maybe: number, none: number) => ` · ${yes} fit, ${maybe} maybe, ${none} none`, (yes: number, maybe: number, none: number) => ` · ${yes} passen, ${maybe} bedingt, ${none} ohne`],
  tagWeak: [(type: string, value: string) => ` · weakest shape: ${type}, ${value} / 100`, (type: string, value: string) => ` · schwächster Zuschnitt: ${type}, ${value} / 100`],
  tagCols: [(served: number, n: number) => ` · ${served} of ${n} columns carry a wall`, (served: number, n: number) => ` · ${served} von ${n} Stützen tragen eine Wand`],
  tagNoCols: [" · no columns", " · keine Stützen"],
  trialWaiting: [(floor: number) => `Floor ${floor} · waiting for its first candidate`, (floor: number) => `Geschoss ${floor} · wartet auf den ersten Kandidaten`],
  trial: [(floor: number, after: boolean, n: string, method: string, got: number, wanted: number) => `Floor ${floor} · ${after ? "last " : ""}candidate ${n} · ${method} · ${got} of ${wanted} apartments`,
    (floor: number, after: boolean, n: string, method: string, got: number, wanted: number) => `Geschoss ${floor} · ${after ? "letzter " : ""}Kandidat ${n} · ${method} · ${got} von ${wanted} Wohnungen`],
  methodFree: ["Apartments-first", "Wohnungen zuerst"],
  methodStrips: ["Fragments", "Fragmente"],
});

/** A sentence of this app's server in the page's language: English as sent, German from server/text/de.json by its code.
 *  `more` holds the German of sentences that are not the server's own: stc's, sent with the scores (`texts.de`). */
export const saidBy = (text: string, code: string | null | undefined, params: Record<string, string> | undefined, lang: Lang, more?: Record<string, string>): string =>
  serverText({ text, code: code ?? undefined, params }, more ? { ...(DE as Record<string, string>), ...more } : (DE as Record<string, string>), lang);

/** The engine's stage name in the page's language; a stage the page does not know is shown as the engine sent it. */
export const stageKey: Record<string, "stageDealing" | "stageFree" | "stageStrips" | "stageRankFloors" | "stageSnap" | "stageRank"> = {
  "Dealing candidates": "stageDealing", "Placing with Apartments-first": "stageFree", "Placing with Fragments": "stageStrips",
  "Ranking the floor plans": "stageRankFloors", "Snapping buildings to the columns": "stageSnap", "Ranking the options": "stageRank",
};
