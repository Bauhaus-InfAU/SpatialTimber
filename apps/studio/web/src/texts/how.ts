// How it works, English and German (ui rule 31: one document per language): the page's sections, the seven stages of
// one Run on the example, the labels in its drawings, and the studio's own links on the About sheet. See common.ts for
// how the texts of the page are laid out; src/how.tsx builds the page of a language from this table, src/howFigures.tsx
// its drawings.
//
// The German is written as prose of its own, not word for word, after ui's glossary: the plan rules are "die
// Kriterien" (the name of the brief's list), an interior is "Grundriss", the walls that need not carry are
// "nichttragende Wände", a piece of an interior wall is a "Wandabschnitt" (as the step Walls says it), Run is
// „Berechnen“ as the button and "Durchlauf" as the noun. The tools' public names stay English. The lengths are those
// of ui's format (ui/src/how.tsx: a step up to 120 characters, a stage's text up to 500); tests/germanHow.test.ts
// keeps them in both languages. A value in a sentence comes in as a number and is written by its language (a decimal
// comma in German). Every statement and its source: apps/studio/HOW.md.
import { num, texts } from "@spatialtimber/ui/lang";
import type { CityId } from "../site/sites";
import { citiesDe, citiesEn } from "./brief";

const de = (v: number, digits = 0) => num(v, digits, "de");

type RoomId = "Living room" | "Open kitchen" | "Bathroom" | "Corridor" | "Bedroom";
type SourceId = "archive" | "stretched" | "generated" | "none";
// a room of the example in its drawing: the name in full (a low room, with its area on the same line) and as short
// as its room is narrow
const ROOM_EN: Record<RoomId, [string, string]> = { "Living room": ["Living room", "Living"], "Open kitchen": ["Open kitchen", "Kitchen"], Bathroom: ["Bathroom", "Bath"], Corridor: ["Corridor", "Corridor"], Bedroom: ["Bedroom", "Bedroom"] };
const ROOM_DE: Record<RoomId, [string, string]> = { "Living room": ["Wohnzimmer", "Wohnzimmer"], "Open kitchen": ["Offene Küche", "Küche"], Bathroom: ["Bad", "Bad"], Corridor: ["Flur", "Flur"], Bedroom: ["Schlafzimmer", "Schlafzimmer"] };
const SOURCE_EN: Record<SourceId, string> = { archive: "from the archive", stretched: "archive, stretched", generated: "drawn by the model", none: "empty" };
const SOURCE_DE: Record<SourceId, string> = { archive: "aus dem Archiv", stretched: "Archiv, angepasst", generated: "vom Modell gezeichnet", none: "leer" };

export const HOW = texts({
  // ---- the page ----------------------------------------------------------------------------------------------------
  headline: ["From a rooftop to a furnished, checked timber extension", "Vom Dach zur möblierten, geprüften Aufstockung in Holz"],
  lead: [
    "You set a building on an existing roof, an apartment mix and the plan rules. One Run takes them through the project's tools: the mix engine cuts every storey into apartments, every apartment gets a checked and furnished interior from the archive, and the structure model shows how hard every wall works and which walls need not carry. Below, one Run on one example.",
    "Sie legen ein Gebäude auf einem bestehenden Dach, einen Wohnungsmix und die Kriterien fest. Ein Durchlauf führt sie durch die Werkzeuge des Projekts: Apartment Mix teilt jedes Geschoss in Wohnungen auf, jede Wohnung erhält einen geprüften, möblierten Grundriss aus dem Archiv, und das Tragwerksmodell zeigt, wie stark jede Wand ausgenutzt ist und welche nicht tragen müssen. Unten: ein Beispiel.",
  ],

  // ---- 1 what goes in and what comes out ---------------------------------------------------------------------------
  ioTitle: ["What goes in and what comes out", "Was hineingeht und was herauskommt"],
  ioShort: ["Inputs and outputs", "Eingaben und Ergebnisse"],
  inSite: ["Site and building", "Grundstück und Gebäude"],
  inSiteText: ["An existing flat roof, the outline on the 0.625 m grid, stair cores and the columns that carry the extension.", "Ein bestehendes Flachdach, der Umriss im Raster von 0,625 m, Treppenhauskerne und die Stützen, die die Aufstockung tragen."],
  storeys: ["Storeys", "Geschosse"],
  inSiteStoreys: ["1 to 5 for the structure model", "1 bis 5 für das Tragwerksmodell"],
  inMix: ["Apartment mix", "Wohnungsmix"],
  inMixText: ["Share and size range of one- to five-room apartments.", "Anteil und Flächenspanne der 1- bis 5-Zimmer-Wohnungen."],
  inRules: ["Plan rules", "Kriterien"],
  inRulesText: ["The Design Brief's criteria every interior must meet: rooms, sizes, windows, doors, furniture.", "Die Kriterien der Entwurfsvorgaben, die jeder Grundriss erfüllen muss: Räume, Größen, Fenster, Türen, Möbel."],
  pipeline: ["Design pipeline", "Entwurfsablauf"],
  pipelineDetail: ["Floor, Apartments, Walls in one Run", "Geschoss, Wohnungen, Wände in einem Durchlauf"],
  floor: ["Floor", "Geschoss"],
  apartments: ["Apartments", "Wohnungen"],
  walls: ["Walls", "Wände"],
  seconds: [(a: number, b: number) => `${a} to ${b} s`, (a: number, b: number) => `${a} bis ${b} s`],
  outFloors: ["Floor plans", "Geschossgrundrisse"],
  outFloorsText: ["Every storey cut into apartments of the mix, each reached from a core.", "Jedes Geschoss in Wohnungen des Mix aufgeteilt, jede von einem Kern aus erschlossen."],
  outInteriors: ["Furnished interiors", "Möblierte Grundrisse"],
  outInteriorsText: ["A checked, furnished and measured interior for every apartment.", "Für jede Wohnung ein geprüfter, möblierter und gemessener Grundriss."],
  outWalls: ["Walls that carry", "Tragende Wände"],
  outWallsText: ["How hard every wall and slab cell works; the walls that need not carry.", "Wie stark jedes Wandstück und jedes Deckenfeld ausgenutzt ist; die Wände, die nicht tragen müssen."],

  // ---- 2 one Run, step by step -------------------------------------------------------------------------------------
  runTitle: ["One Run, step by step", "Ein Durchlauf, Schritt für Schritt"],
  runShort: ["Step by step", "Schritt für Schritt"],
  runNote: ["one example", "ein Beispiel"],
  runIntro: [
    "The example: a timber extension of four storeys on the flat roof of an apartment block in Berlin. Every drawing below is this building, as the studio made it.",
    "Das Beispiel: eine Aufstockung in Holz mit vier Geschossen auf dem Flachdach eines Wohnblocks in Berlin. Jede Zeichnung unten zeigt dieses Gebäude, so wie das Studio es erzeugt hat.",
  ],
  byRules: ["Rules and a learned model", "Regeln und ein trainiertes Modell"],

  // stage 1: the site
  s1Title: ["Site: an existing building", "Grundstück: ein Bestandsgebäude"],
  s1Text: [
    (h: number, cs: readonly CityId[] = ["berlin"]) => `Pick an existing building on the 3D city model of ${citiesEn(cs, true)} and drag its cutting plane to the height you build on; the building is cut there and the extension stands on the cut. The studio reads the cut's outline and sets the new outline back to the first full 0.625 m grid line inside it. In the example the base is ${h.toFixed(1)} m above the ground. A building can also be drawn by hand, without a site.`,
    (h: number, cs: readonly CityId[] = ["berlin"]) => `Wählen Sie im 3D-Stadtmodell von ${citiesDe(cs, true)} ein Bestandsgebäude und ziehen Sie die Schnittebene auf die Höhe, auf der Sie bauen; dort wird das Gebäude geschnitten, und die Aufstockung steht auf dem Schnitt. Das Studio liest den Umriss des Schnitts und setzt den neuen Umriss auf die erste volle Rasterlinie von 0,625 m darin zurück. Im Beispiel liegt die Basis ${de(h, 1)} m über dem Gelände. Ein Gebäude lässt sich auch ohne Grundstück von Hand zeichnen.`,
  ],
  s1Step1: ["The plane starts on the flat roof (faces within 5° of level, levels within 1 m), else at the eaves.", "Die Ebene beginnt auf dem Flachdach (Flächen bis 5° Neigung, Höhen innerhalb von 1 m), sonst an der Traufe."],
  s1Step2: ["The grid runs along the roof's longest edge; the outline keeps the grid cells wholly inside the roof, right angles only.", "Das Raster folgt der längsten Dachkante; der Umriss behält die Rasterfelder, die ganz im Dach liegen, nur rechte Winkel."],
  s1Step3: ["Nothing is refused: an outline over 19.4 × 59.4 m turns yellow, and its structure is not checked.", "Nichts wird abgelehnt: Ein Umriss über 19,4 × 59,4 m wird gelb, und sein Tragwerk wird nicht geprüft."],
  baseHeight: ["Base height", "Höhe der Basis"],
  metres1: [(v: number) => `${v.toFixed(1)} m`, (v: number) => `${de(v, 1)} m`],
  newOutline: ["New outline", "Neuer Umriss"],
  newOutlineValue: ["35.625 × 10 m", "35,625 × 10 m"],
  newOutlineNote: ["57 × 16 grid cells, 356 m² a storey", "57 × 16 Rasterfelder, 356 m² je Geschoss"],

  // stage 2: the building
  s2Title: ["Building: cores and columns", "Gebäude: Kerne und Stützen"],
  s2Text: [
    "Stair cores and columns are placed by rule and can be moved by hand. The cores go along the long facade that faces north, each in the middle of an equal stretch and at least one apartment (4.375 m) from the ends and from each other; on an L-shaped building the first stands at the inner corner, the others along the inner facades. The external columns that carry the extension stand on the facade line, at most 6.25 m apart. Every storey has the same outline and is 2.8 m high.",
    "Kerne und Stützen werden nach Regeln gesetzt und sind von Hand verschiebbar. Die Kerne liegen an der langen Nordfassade, jeder mittig in einem gleich langen Abschnitt und mindestens eine Wohnung (4,375 m) von den Enden und voneinander entfernt; bei einem L-förmigen Gebäude steht der erste an der Innenecke, die anderen an den inneren Fassaden. Die Stützen der Aufstockung stehen außen auf der Fassadenlinie, höchstens 6,25 m auseinander. Alle Geschosse haben denselben Umriss und sind 2,8 m hoch.",
  ],
  s2Step1: ["Cores: count, type and size from the Building tab; a stair round a lift takes 5 × 6.25 m.", "Kerne: Anzahl, Typ und Größe aus dem Abschnitt Gebäude; eine Treppe um den Aufzug braucht 5 × 6,25 m."],
  s2Step2: ["Core corners within 2.5 m of the facade anchor a column; the others are spaced evenly, at most the span apart.", "Kernecken bis 2,5 m vor der Fassade legen eine Stütze fest; die anderen stehen gleichmäßig, Abstand bis zur Spannweite."],
  s2Step3: ["The far facade mirrors the columns of the side with the cores.", "Die gegenüberliegende Fassade spiegelt die Stützen der Seite mit den Kernen."],
  storeysNote: ["2.8 m each", "je 2,8 m"],
  stairCores: ["Stair cores", "Treppenhauskerne"],
  stairCoresNote: ["5 × 6.25 m, a stair round a lift", "5 × 6,25 m, Treppe um den Aufzug"],
  columns: ["Columns", "Stützen"],
  spanNote: [(m: number) => `span at most ${m} m`, (m: number) => `Spannweite höchstens ${de(m, 2)} m`],

  // stage 3: the mix
  s3Title: ["Mix: which apartments, how large", "Mix: welche Wohnungen, wie groß"],
  s3Text: [
    "The apartment mix gives each type a share and a size range: here 30 % one-room, 30 % two-room, 10 % three-room, 20 % four-room and 10 % five-room apartments. The mix engine turns it into a list of apartments whose sizes together fill the floor area of all storeys.",
    "Der Wohnungsmix gibt jedem Typ einen Anteil und eine Flächenspanne: hier 30 % 1-Zimmer-, 30 % 2-Zimmer-, 10 % 3-Zimmer-, 20 % 4-Zimmer- und 10 % 5-Zimmer-Wohnungen. Apartment Mix macht daraus eine Liste von Wohnungen, deren Flächen zusammen die Fläche aller Geschosse füllen.",
  ],
  s3Step1: ["Net area = (outline × storeys − cores − corridors) ÷ a wall factor of 1.07 to 1.13 for the partitions.", "Nettofläche = (Umriss × Geschosse − Kerne − Flure) ÷ einen Wandfaktor von 1,07 bis 1,13 für die Innenwände."],
  s3Step2: ["Count = 100 × net area ÷ the area 100 apartments of this mix need (the sum of share × target size), rounded.", "Anzahl = 100 × Nettofläche ÷ die Fläche von 100 Wohnungen dieses Mix (Summe aus Anteil × Zielgröße), gerundet."],
  s3Step3: ["Each type gets its share of the count by largest remainder; a type at 0 % stays out.", "Jeder Typ erhält seinen Anteil an der Anzahl nach dem größten Rest; ein Typ mit 0 % entfällt."],
  s3Step4: ["All sizes are scaled by the same percentage until they fill the net area, each kept within its range.", "Alle Größen werden um denselben Prozentsatz skaliert, bis sie die Nettofläche füllen, jede innerhalb ihrer Spanne."],
  s3Count: ["5 one-room, 5 two-room, 2 three-room, 3 four-room, 2 five-room", "5 × 1 Zi., 5 × 2 Zi., 2 × 3 Zi., 3 × 4 Zi., 2 × 5 Zi."],

  // stage 4: the floors
  s4Title: ["Floor: every storey cut into apartments", "Geschoss: in Wohnungen aufgeteilt"],
  s4Text: [
    "The mix engine deals the apartments onto the storeys and cuts each storey along the grid around the cores, in many variants, and keeps up to 100 whole buildings. The studio scores every one and takes the best. In the example 30 were kept; the first has four, five, three and five apartments on its four storeys, every one reached from a core.",
    "Apartment Mix verteilt die Wohnungen auf die Geschosse und teilt jedes Geschoss entlang des Rasters um die Kerne auf, in vielen Varianten, und behält bis zu 100 ganze Gebäude. Das Studio bewertet jedes und nimmt das beste. Im Beispiel blieben 30; das erste hat vier, fünf, drei und fünf Wohnungen auf seinen vier Geschossen, jede von einem Kern aus erschlossen.",
  ],
  s4Step1: ["Deal the apartments onto the storeys in up to 10 ways (balanced, clustered, staggered) so each storey can be filled.", "Wohnungen auf bis zu 10 Arten auf die Geschosse verteilen (gleichmäßig, gruppiert, versetzt), sodass jedes gefüllt wird."],
  s4Step2: ["Give each storey's apartments to the cores, the largest to the ends of the building and to the outer ends of a core.", "Die Wohnungen eines Geschosses den Kernen zuweisen, die größten an die Gebäudeenden und die äußeren Enden eines Kerns."],
  s4Step3: ["Try up to 8 orders around each core; place each along the facade, and again in stripes round the core.", "Bis zu 8 Reihenfolgen je Kern versuchen; jede entlang der Fassade anordnen und noch einmal in Streifen um den Kern."],
  s4Step4: ["Score each storey: missing apartments, rule breaks, corridor area, size errors, corners; keep the best few.", "Jedes Geschoss bewerten: fehlende Wohnungen, Regelverstöße, Flurfläche, Flächenabweichungen, Ecken; die besten behalten."],
  s4Step5: ["Pair the storeys into buildings, slide walls within 3 grid cells onto the columns, drop near copies; keep up to 100.", "Geschosse zu Gebäuden fügen, Wände bis 3 Rasterfelder auf die Stützen schieben, fast Gleiche streichen; bis 100 bleiben."],
  s4Step6: ["Rank them: furnishable 60 %, shape 25 %, structure 15 % (see What is measured); Run takes the first.", "Rangfolge: Möblierbarkeit 60 %, Zuschnitt 25 %, Tragwerk 15 % (siehe Was gemessen wird); „Berechnen“ nimmt die erste."],
  optionsKept: ["Options kept", "Behaltene Varianten"],
  theFirst: ["The first", "Die erste"],
  theFirstValue: ["71 of 100 points", "71 von 100 Punkten"],
  theFirstNote: ["furnishable 0.62, shape 0.93, structure 0.71", "Möblierbarkeit 0,62, Zuschnitt 0,93, Tragwerk 0,71"],
  lead2: ["Lead over the second", "Vorsprung vor der zweiten"],
  lead2Value: ["2.0 points", "2,0 Punkte"],
  lead2Note: ["decided by furnishable", "entschieden durch Möblierbarkeit"],

  // stage 5: the interiors
  s5Title: ["Apartments: a checked interior for each", "Wohnungen: je ein geprüfter Grundriss"],
  s5Text: [
    "Every apartment gets a finished interior. The studio searches the archive of 1,762 checked interiors and the project's own designs for those of the same outline, judges each against the plan rules, and lets the structure model choose among those that comply. Where none complies, the nearest is placed and marked. On storey 2 three interiors come from the archive and two from the layout model, which this project allowed. One of the 17 apartments stayed empty: no interior fits its shape.",
    "Jede Wohnung erhält einen fertigen Grundriss. Das Studio sucht im Archiv (1762 geprüfte Grundrisse) und in den Entwürfen des Projekts nach solchen gleichen Umrisses, prüft jeden gegen die Kriterien und lässt das Tragwerksmodell unter denen wählen, die sie erfüllen. Erfüllt keiner sie, wird der nächstliegende eingesetzt und markiert. In Geschoss 2 kommen drei aus dem Archiv und zwei vom Layout Generator, den das Projekt zulässt. Eine der 17 Wohnungen blieb leer: Keiner passt zu ihrem Zuschnitt.",
  ],
  s5Step1: ["Find every interior with the same outline, mirrored too; first those with the same facades and entrance wall.", "Alle Grundrisse mit gleichem Umriss suchen, auch gespiegelt; zuerst die mit gleichen Fassaden und gleicher Eingangswand."],
  s5Step2: ["Judge each: the plan rules first (rooms, sizes, windows, doors), then the furniture test; only a full pass counts.", "Jeden prüfen: erst die Kriterien (Räume, Größen, Fenster, Türen), dann die Möblierung; es zählt nur, was alles besteht."],
  s5Step3: ["Stop at 12 that comply with different walls; with fewer than 3, try archive interiors stretched to fit as well.", "Bei 12, die die Kriterien mit verschiedenen Wänden erfüllen, aufhören; bei weniger als 3 auch angepasste (gestreckte)."],
  s5Step4: ["Still none: the nearest, marked. None of its shape at all: the layout model draws one (5 tries, judged the same way).", "Noch keiner: der nächstliegende, markiert. Keiner mit ihrem Zuschnitt: einer vom Layout Generator (5 Versuche, geprüft)."],
  s5Step5: ["Choose one interior at a time: the one the structure model says strains the building least; fewer shafts break ties.", "Je einen Grundriss wählen: den, der das Gebäude laut Tragwerksmodell am wenigsten beansprucht; sonst weniger Schächte."],
  s5Step6: ["Then swap interiors while the total of shafts (50 %) and structural stability (50 %) falls, up to 3 rounds.", "Dann Grundrisse tauschen, solange die Summe aus Schächten (50 %) und Standsicherheit (50 %) sinkt, bis zu 3 Runden."],
  inArchive: ["Interiors in the archive", "Grundrisse im Archiv"],
  inArchiveValue: ["1,762", "1762"],
  withInterior: ["Apartments with an interior", "Wohnungen mit Grundriss"],
  withInteriorValue: ["16 of 17", "16 von 17"],
  withInteriorNote: ["the archive had none of its shape, the layout model none with the right rooms in 5 tries", "im Archiv keiner mit ihrem Zuschnitt, vom Layout Generator in 5 Versuchen keiner mit den richtigen Räumen"],
  apartmentId: [(id: string) => `Apartment ${id}`, (id: string) => `Wohnung ${id}`],
  fitComply: [(fit: number, comply: number) => `${fit} fit, ${comply} comply`, (fit: number, comply: number) => `${fit} passen, ${comply} erfüllen die Kriterien`],

  // stage 6: one apartment
  s6Title: ["One apartment close up", "Eine Wohnung aus der Nähe"],
  s6Text: [
    (id: string, net: number) => `Apartment ${id} is a two-room apartment of ${net.toFixed(1)} m², taken unchanged from the archive. Every interior placed is furnished and measured. The Furnisher tries every piece a room needs in every position along its walls, with doors, windows and clearances kept free.`,
    (id: string, net: number) => `Wohnung ${id} ist eine 2-Zimmer-Wohnung mit ${de(net, 1)} m², unverändert aus dem Archiv übernommen. Jeder eingesetzte Grundriss wird möbliert und gemessen. Der Furnisher versucht jedes Möbelstück, das ein Raum braucht, an jeder Position entlang seiner Wände; Türen, Fenster und Bewegungsflächen bleiben frei.`,
  ],
  s6Step1: ["Each room needs its pieces: a bedroom a bed and a wardrobe, a living room a sofa and a table, a bath a tub, WC, basin.", "Jeder Raum braucht seine Möbel: Schlafzimmer Bett und Schrank, Wohnzimmer Sofa und Tisch, Bad Wanne, WC und Waschtisch."],
  s6Step2: ["A piece that fits in two or more places scores 1, in one place 0.75, nowhere 0; if only a smaller size fits, × 0.85.", "Ein Möbelstück mit zwei oder mehr Positionen zählt 1, mit einer 0,75, ohne 0; passt nur eine kleinere Größe, × 0,85."],
  s6Step3: ["A room's score weighs its pieces (a bed 60 %, a wardrobe 40 %); the apartment's is the mean weighted by room area.", "Die Punktzahl eines Raums gewichtet seine Möbel (Bett 60 %, Schrank 40 %); die der Wohnung ist das Mittel nach Fläche."],
  s6Step4: ["The plan rule asks for every piece placed and at least 90 of 100.", "Das Kriterium verlangt, dass jedes Möbelstück Platz findet, und mindestens 90 von 100."],
  furnishability: ["Furnishability", "Möblierbarkeit"],
  of100: [(v: number) => `${v.toFixed(1)} of 100`, (v: number) => `${de(v, 1)} von 100`],
  netFloor: ["Net floor area", "Wohnfläche"],
  squareMetres1: [(v: number) => `${v.toFixed(1)} m²`, (v: number) => `${de(v, 1)} m²`],
  darkArea: ["Dark area", "Unbelichtete Fläche"],
  darkAreaNote: [(m: number) => `floor farther than ${m} m from a window of its room`, (m: number) => `Fläche, die weiter als ${de(m, 2)} m von einem Fenster ihres Raums entfernt ist`],

  // stage 7: the walls
  s7Title: ["Walls: which ones carry", "Wände: welche tragen"],
  s7Text: [
    (removed: number, interior: number, max: number, before: number) =>
      `The structure model reads the whole building as a raster of 0.625 m cells and tells how much of its capacity every wall and slab cell uses. Then the studio looks for interior walls that need not carry: they can be built as light partitions. In the example ${Math.round(removed)} of ${Math.round(interior)} m of interior wall need not carry, and the highest value in the building is ${max.toFixed(2)}. With the apartment walls alone it would be ${before.toFixed(2)}.`,
    (removed: number, interior: number, max: number, before: number) =>
      `Das Tragwerksmodell liest das ganze Gebäude als Raster aus Feldern von 0,625 m und gibt an, wie stark jedes Wandstück und jedes Deckenfeld ausgenutzt ist. Dann sucht das Studio nach Innenwänden, die nicht tragen müssen: Sie können als leichte Trennwände gebaut werden. Im Beispiel müssen ${Math.round(removed)} von ${Math.round(interior)} m Innenwand nicht tragen, und der höchste Wert im Gebäude ist ${de(max, 2)}. Allein mit den Wänden der Wohnungsumrisse wären es ${de(before, 2)}.`,
  ],
  s7Step1: ["Encode: 17 yes/no layers of 32 × 96 cells; per storey the slab and the walls along x and y; the roof; the columns.", "Kodieren: 17 Ja/Nein-Ebenen mit 32 × 96 Feldern; je Geschoss die Decke und die Wände in x und y; das Dach; die Stützen."],
  s7Step2: ["Predict the utilisation of every wall and slab cell: the share of its capacity in use; above 1.0 is over the limit.", "Ausnutzung jedes Wandstücks und Deckenfelds vorhersagen: der genutzte Anteil der Tragfähigkeit; über 1,0 ist überlastet."],
  s7Step3: ["Rank the interior wall pieces by how little taking each out should raise the strain, from the model's gradient.", "Die Wandabschnitte danach ordnen, wie wenig ihr Entfall die Beanspruchung erhöht, nach dem Gradienten des Modells."],
  s7Step4: ["Check the best 48 exactly; take the largest set of up to 16 that lets no spot rise above its value + 5 % or 1.0.", "Die besten 48 genau prüfen; die größte Gruppe bis 16 nehmen, mit der keine Stelle über ihren Wert + 5 % oder 1,0 steigt."],
  s7Step5: ["Repeat until no piece can go; a piece that failed once is not tried again; apartment outlines always carry.", "Wiederholen, bis kein Abschnitt mehr entfallen kann; ein gescheiterter wird nicht neu versucht; Wohnungsumrisse tragen."],
  highest: ["Highest utilisation", "Höchste Ausnutzung"],
  value2: [(v: number) => v.toFixed(2), (v: number) => de(v, 2)],
  highestNote: [(before: number) => `in the slab; ${before.toFixed(2)} with the apartment walls alone`, (before: number) => `in der Decke; ${de(before, 2)} allein mit den Wänden der Wohnungsumrisse`],
  notCarrying: ["Interior wall not carrying", "Nichttragende Innenwand"],
  ofMetres: [(a: number, b: number) => `${Math.round(a)} of ${Math.round(b)} m`, (a: number, b: number) => `${Math.round(a)} von ${Math.round(b)} m`],
  over1: ["Cells over 1.0", "Felder über 1,0"],
  over1Note: [(n: number) => `${n} with the apartment walls alone`, (n: number) => `${n} allein mit den Wänden der Wohnungsumrisse`],
  predictions: ["Predictions", "Vorhersagen"],
  predictionsNote: [(s: number) => `in ${s} s on the graphics card`, (s: number) => `in ${de(s, 1)} s auf der Grafikkarte`],

  // ---- 3 what is measured ------------------------------------------------------------------------------------------
  measuredTitle: ["What is measured", "Was gemessen wird"],
  toChoose: ["To choose a floor plan (Floor)", "Für die Wahl eines Geschossgrundrisses (Geschoss)"],
  zeroToOne: ["0 to 1", "0 bis 1"],
  furnishable: ["Furnishable", "Möblierbarkeit"],
  furnishableNote: ["per apartment: an archive interior fits it exactly (1), one of its outline and type only (0.5), none (0); the mean", "je Wohnung: Ein Grundriss des Archivs passt genau (1), nur in Umriss und Typ (0,5), keiner (0); davon das Mittel"],
  shape: ["Shape", "Zuschnitt"],
  shapeNote: ["per apartment the mean of: compactness, 4 ÷ corners, facade for its rooms, depth behind one facade", "je Wohnung das Mittel aus: Kompaktheit, 4 ÷ Ecken, Fassade für ihre Räume, Tiefe hinter einer Fassade"],
  structure: ["Structure", "Tragwerk"],
  structureFloorNote: ["the structure model on the apartment walls alone: the mean of 1 ÷ highest and 1 ÷ 99th percentile, each at most 1", "das Tragwerksmodell allein mit den Wänden der Wohnungsumrisse: das Mittel aus 1 ÷ Höchstwert und 1 ÷ 99. Perzentil, je höchstens 1"],
  everyInterior: ["Every interior and the building (Performance)", "Jeder Grundriss und das Gebäude (Kennwerte)"],
  daylight: ["Daylight", "Belichtung"],
  daylightValue: ["m² and share", "m² und Anteil"],
  daylightNote: ["floor of living and sleeping rooms farther than 3.75 m from a window of the room", "Fläche von Wohn- und Schlafräumen, die weiter als 3,75 m von einem Fenster des Raums entfernt ist"],
  zeroTo100: ["0 to 100", "0 bis 100"],
  furnishabilityNote: ["the Furnisher's score (step 6 above); the rule asks for at least 90", "die Punktzahl des Furnisher (Schritt 6 oben); das Kriterium verlangt mindestens 90"],
  circulation: ["Circulation share", "Flächeneffizienz"],
  circulationNote: ["hall floor ÷ net floor area; the target is at most 15 %", "Fluranteil: Flurfläche ÷ Wohnfläche; das Ziel ist höchstens 15 %"],
  proportions: ["Proportions", "Raumproportionen"],
  ratio: ["ratio", "Verhältnis"],
  proportionsNote: ["longer ÷ shorter side of the rectangle round each habitable room; the target is at most 2.5", "längere ÷ kürzere Seite des Rechtecks um jeden Aufenthaltsraum; das Ziel ist höchstens 2,5"],
  shafts: ["Shafts", "Schächte"],
  count: ["count", "Anzahl"],
  shaftsNote: ["fewest shared vertical shafts so every WC, basin, bath and sink is within 2.5 to 4 m of one", "die wenigsten gemeinsamen vertikalen Schächte, mit denen jedes WC, jeder Waschtisch, jede Wanne und jede Spüle höchstens 2,5 bis 4 m von einem entfernt liegt"],
  utilisation: ["utilisation", "Ausnutzung"],
  structureNote: ["the average of the floors and of the carrying walls, and the spots above the limit; 100 % is all a place can carry", "das Mittel der Decken und der tragenden Wände sowie die Stellen über der Grenze; 100 % ist alles, was eine Stelle tragen kann"],
  material: ["Material", "Material"],
  materialNote: ["length of the walls that carry × 2.8 m × 0.15 m of cross-laminated timber", "Länge der tragenden Wände × 2,8 m × 0,15 m Brettsperrholz"],

  // ---- 4 where it comes from ---------------------------------------------------------------------------------------
  originTitle: ["Where it comes from", "Woher es kommt"],
  originNote: ["method", "Methode"],
  factTools: ["tools in one Run: two rule engines, two learned models", "Werkzeuge je Durchlauf: zwei regelbasiert, zwei trainiert"],
  factArchive: ["checked interiors in the archive", "geprüfte Grundrisse im Archiv"],
  factComplying: ["complying interiors per apartment, at most", "Grundrisse je Wohnung, die die Kriterien erfüllen, höchstens"],
  factGrid: ["grid every wall, apartment and interior is drawn on", "Raster, in dem jede Wand, Wohnung und jeder Grundriss liegt"],
  factGridValue: ["0.625 m", "0,625 m"],
  originText: ["The studio trains nothing itself: it joins the project's tools, each with its own page.", "Das Studio trainiert selbst nichts: Es verbindet die Werkzeuge des Projekts, von denen jedes seine eigene Seite hat."],
  toolsCaption: ["The tools in one Run", "Die Werkzeuge in einem Durchlauf"],
  ruleEngine: ["rule engine", "regelbasiertes Verfahren"],
  learnedModel: ["learned model", "trainiertes Modell"],
  toolMix: ["cuts storeys into apartments of a mix; written for the project, runs in the browser", "teilt Geschosse in Wohnungen eines Mix auf; für das Projekt geschrieben, läuft im Browser"],
  archiveCount: ["1,762 interiors", "1762 Grundrisse"],
  toolArchive: ["designed to written briefs; each checked by the plan rules and the Furnisher before it entered", "nach schriftlichen Vorgaben entworfen; jeder vor der Aufnahme mit den Kriterien und dem Furnisher geprüft"],
  toolFurnisher: ["the furnishing test of a housing guideline as a program: which pieces fit, and where", "die Möblierungsprüfung einer Wohnungsbaurichtlinie als Programm: welche Möbel passen, und wo"],
  toolLayout: ["draws a room layout for an outline; learned from a manually cleaned subset of Swiss Dwellings", "zeichnet eine Raumaufteilung für einen Umriss; trainiert mit einem von Hand bereinigten Teil von Swiss Dwellings"],
  toolStructure: ["13.9 million parameters; learned from finite element results of synthetic timber wall-and-slab structures", "13,9 Millionen Parameter; trainiert mit Finite-Elemente-Ergebnissen synthetischer Tragwerke aus Holzwänden und Holzdecken"],

  // ---- 5 how to read the result ------------------------------------------------------------------------------------
  readTitle: ["How to read the result", "Wie man das Ergebnis liest"],
  read1: ["A wall or slab cell from oat to clay carries: the darker, the more of its capacity it uses (the ramp ends at 0.95).", "Ein Wandstück oder Deckenfeld von Hell bis Tonrot trägt: je dunkler, desto stärker ist es ausgenutzt (die Farbskala endet bei 0,95)."],
  read2: ["A hollow wall carries nothing: it can be built as a light partition.", "Eine hohl gezeichnete Wand trägt nichts: Sie kann als leichte Trennwand gebaut werden."],
  read3: ["Above 1.0 a spot is over the limit; the plan hatches it and the Walls panel names where it is.", "Über 1,0 ist eine Stelle überlastet; der Grundriss schraffiert sie, und der Schritt Wände nennt, wo sie liegt."],
  read4: ["The step bar shows which steps are current; Run brings the rest up to date in order.", "Die Schrittleiste zeigt, welche Schritte aktuell sind; „Berechnen“ bringt die übrigen der Reihe nach auf den Stand."],

  // ---- 6 limits ----------------------------------------------------------------------------------------------------
  limitsTitle: ["Limits", "Grenzen"],
  limSlab: ["Only slab-like buildings", "Nur zeilenförmige Gebäude"],
  limSlabText: [
    "One outline for every storey, a rectangle or an L, and at most 5 storeys. Over 19.4 × 59.4 m (the structure model's raster) the floors are planned but the structure is not checked.",
    "Ein Umriss für alle Geschosse, ein Rechteck oder ein Winkel, und höchstens 5 Geschosse. Über 19,4 × 59,4 m (das Raster des Tragwerksmodells) werden die Geschosse geplant, das Tragwerk aber nicht geprüft.",
  ],
  limCities: [(cs: readonly CityId[]) => `Only buildings in ${citiesEn(cs)}`, (cs: readonly CityId[]) => `Nur Gebäude in ${citiesDe(cs)}`],
  limCitiesText: [
    (n: number) => `The site picker knows ${n === 1 ? "one city model" : n === 2 ? "two city models" : `${n} city models`}; anywhere else the building is drawn by hand.`,
    (n: number) => `Die Wahl des Grundstücks kennt ${n === 1 ? "ein einziges Stadtmodell" : n === 2 ? "zwei Stadtmodelle" : `${n} Stadtmodelle`}; anderswo wird das Gebäude von Hand gezeichnet.`,
  ],
  limEmpty: ["Not every apartment gets an interior", "Nicht jede Wohnung erhält einen Grundriss"],
  limEmptyText: [
    "An outline the archive has no interior for gets one from the layout model; it may break a rule and is then marked. It stays empty only when the layout model does not run or cannot take the outline.",
    "Eine Wohnung, für deren Zuschnitt das Archiv keinen Grundriss hat, erhält einen vom Layout Generator; dieser kann ein Kriterium verletzen und ist dann markiert. Leer bleibt sie nur, wenn der Layout Generator nicht läuft oder den Umriss nicht verarbeiten kann.",
  ],
  limProof: ["No structural proof", "Kein Standsicherheitsnachweis"],
  limProofText: [
    "The structure model sees walls as grid lines, without openings, thickness or loads; its numbers compare designs. An engineer checks the building.",
    "Das Tragwerksmodell sieht Wände als Rasterlinien, ohne Öffnungen, Dicke oder Lasten; seine Zahlen vergleichen Entwürfe. Das Gebäude prüft eine Tragwerksplanerin oder ein Tragwerksplaner.",
  ],
  limHeight: ["One storey height", "Eine Geschosshöhe"],
  limHeightText: ["Every storey is 2.8 m high; the studio does not change it yet.", "Jedes Geschoss ist 2,8 m hoch; das Studio ändert das noch nicht."],

  // ---- the drawings (howFigures.tsx) -------------------------------------------------------------------------------
  figSite: ["The existing apartment block in section with four timber storeys on its roof, and the roof from above with the new outline", "Der bestehende Wohnblock im Schnitt mit vier Holzgeschossen auf dem Dach, daneben das Dach von oben mit dem neuen Umriss"],
  newStoreys: ["4 new storeys", "4 neue Geschosse"],
  timber: ["timber", "Holz"],
  existingBlock: ["existing block", "Bestandsgebäude"],
  baseAt: [(h: number) => `base at ${h.toFixed(1)} m`, (h: number) => `Basis auf ${de(h, 1)} m`],
  roofAbove: ["the roof from above", "das Dach von oben"],
  figBuilding: ["The building: a 35.6 by 10 metre outline on the 0.625 metre grid, two stair cores on the long side, eighteen columns", "Das Gebäude: ein Umriss von 35,6 mal 10 Metern im Raster von 0,625 Metern, zwei Treppenhauskerne an der Längsseite, achtzehn Stützen"],
  buildingLength: ["35.625 m · 57 grid cells", "35,625 m · 57 Rasterfelder"],
  stairCore: ["stair core", "Treppenhauskern"],
  support: ["column", "Stütze"],
  figMix: ["The apartment mix: shares of one- to five-room apartments and the size range of each", "Der Wohnungsmix: die Anteile der 1- bis 5-Zimmer-Wohnungen und die Flächenspanne jedes Typs"],
  mixShare: ["Share of the apartments", "Anteil an den Wohnungen"],
  mixSize: ["Size of each, m²", "Größe je Typ, m²"],
  mixKey: ["bar: smallest to largest · dot: target", "Balken: kleinste bis größte · Punkt: Ziel"],
  figFloors: ["The four storeys, each cut into apartments of the mix: four, five, three and five apartments", "Die vier Geschosse, jedes in Wohnungen des Mix aufgeteilt: vier, fünf, drei und fünf Wohnungen"],
  storeyLine: [(n: number, apartments: number) => `Storey ${n} · ${apartments} apartments`, (n: number, apartments: number) => `Geschoss ${n} · ${apartments} Wohnungen`],
  figInteriors: ["Storey 2 with the interior of every apartment: three from the archive, two drawn by the layout model", "Geschoss 2 mit dem Grundriss jeder Wohnung: drei aus dem Archiv, zwei vom Layout Generator gezeichnet"],
  source: [(s: string) => SOURCE_EN[s as SourceId] ?? s, (s: string) => SOURCE_DE[s as SourceId] ?? s],
  figApartment: [(id: string) => `Apartment ${id} close up: rooms, walls and doors`, (id: string) => `Wohnung ${id} aus der Nähe: Räume, Wände und Türen`],
  room: [(name: string) => ROOM_EN[name as RoomId]?.[0] ?? name, (name: string) => ROOM_DE[name as RoomId]?.[0] ?? name],
  roomShort: [(name: string) => ROOM_EN[name as RoomId]?.[1] ?? name, (name: string) => ROOM_DE[name as RoomId]?.[1] ?? name],
  figWalls: ["Storey 2: the slab and the walls that carry coloured from oat (idle) to clay (near the limit), the walls that carry nothing drawn hollow", "Geschoss 2: die Decke und die tragenden Wände gefärbt von Hell (ungenutzt) bis Tonrot (nahe der Grenze), die nichttragenden Wände hohl gezeichnet"],
  idle: ["0 idle", "0 ungenutzt"],
  rampEnd: ["0.95 · limit 1.0", "0,95 · Grenze 1,0"],
  carriesNothing: ["carries nothing", "trägt nichts"],
  highestHere: [(v: number) => `${v.toFixed(2)}, the highest on this storey`, (v: number) => `${de(v, 2)}, höchster Wert im Geschoss`],
  ioBuilding: ["The building: outline, two stair cores, columns", "Das Gebäude: Umriss, zwei Treppenhauskerne, Stützen"],
  ioBuildingLine: ["35.6 × 10 m · 4 storeys", "35,6 × 10 m · 4 Geschosse"],
  ioMix: ["The mix: five apartment types and their shares", "Der Mix: fünf Wohnungstypen und ihre Anteile"],
  ioMixLine: ["share and size of each type", "Anteil und Größe je Typ"],
  ioRules: ["The plan rules: a list of criteria", "Die Kriterien als Liste"],
  ioRule1: ["Rooms of the apartment type", "Räume des Wohnungstyps"],
  ioRule2: ["Minimum room areas and widths", "Mindestflächen und -breiten der Räume"],
  ioRule3: ["A window in every habitable room", "Ein Fenster in jedem Aufenthaltsraum"],
  ioRule4: ["Doors 1.25 m, rooms off the hall", "Türen 1,25 m, Räume vom Flur aus"],
  ioRule5: ["Every piece of furniture fits", "Jedes Möbelstück findet Platz"],
  ioFloors: ["A storey cut into apartments of the mix", "Ein Geschoss, in Wohnungen des Mix aufgeteilt"],
  ioFloorsLine: ["storey 2 · 5 apartments", "Geschoss 2 · 5 Wohnungen"],
  ioInteriors: ["The storey with an interior in every apartment", "Das Geschoss mit einem Grundriss in jeder Wohnung"],
  ioInteriorsLine: ["checked, furnished, measured", "geprüft, möbliert, gemessen"],
  ioWalls: ["The walls and the slab coloured by how hard they work", "Wände und Decke, gefärbt nach ihrer Ausnutzung"],
  ioWallsLine: ["utilisation · walls that need not carry", "Ausnutzung · nichttragende Wände"],
  metres: [(v: number) => `${v} m`, (v: number) => `${de(v, Number.isInteger(v) ? 0 : 1)} m`],

  // ---- the studio's own links (links.ts) ---------------------------------------------------------------------------
  linkCode: ["The Design Studio's code", "Der Quellcode des Design Studio"],
  linkLibrary: ["The Design Studio's library", "Die Bibliothek des Design Studio"],
  /** the licence of Munich's map data, among the sources where Munich is offered */
  linkMunichData: ["Map data of Munich: Bayerische Vermessungsverwaltung, edited · CC BY 4.0", "Kartendaten von München: Bayerische Vermessungsverwaltung, bearbeitet · CC BY 4.0"],
});
