// The plan editor's logic in words, English and German (src/studio/editor): what a step did ("the wall between the
// hall and the bathroom moved 1 step"), why one was refused or stopped, what a drag says ahead, the edit card's line
// and notes, the walls card outside. See common.ts for how the texts of the page are laid out.
//
// How rooms are named. English names a room with its article, in lower case ("the bedroom 2"), as the editor always
// did; German names it bare, as stc's sentences do ("Tür zu Flur", "Wand zwischen Küche und Flur"), and says "im Raum
// Küche" where a preposition needs a case. `roomDe` gives a room's German label from its English one, whatever its
// case and whether it is the legend's type ("Corridor"), the canvas's short word ("Hall") or numbered ("Bedroom 2").
// A wall is named without an article where it leads a line ("Wand zwischen Küche und Flur verschoben").
//
// The problems of a check (studio/editor/check.ts `problemLines`) are not here: the server sends them with their
// codes (`check.problems`) and German says them from stc's table.
import { getLang, plural, texts, ROOM_NAME_DE, aptType, pieceName } from "@spatialtimber/ui/lang";
import type { Lang } from "@spatialtimber/ui/lang";

// the canvas's short words for the room types (design/model.ts `roomShort`)
const SHORT: Record<string, string> = {
  living: "Living room", bath: "Bathroom", hall: "Corridor", child: "Children",      // not-text: room type ids
  // the names the checks and the room types table show two types by (stc `roomtypes.SHOWN`, the name table `roomtype`
  // of stc.text): a compliance mark's reason names its room so
  "open kitchen zone": "Open kitchen", "separate kitchen": "Kitchen",      // not-text: room type ids
};
const TYPE_BY_LOWER: Record<string, string> = Object.fromEntries(Object.keys(ROOM_NAME_DE).map((k) => [k.toLowerCase(), k]));

/** A room's German label from its English one: "the bedroom 2", "Bedroom 2", "Hall", "corridor" give "Schlafzimmer 2",
 *  "Flur", and the checks' own names of a type ("Open kitchen zone", "Separate kitchen") give the type's German name; a
 *  name that is no room type (a zone, a letter, a name already German) stays, with its capital. */
export function roomDe(name: string): string {
  const n = name.trim().replace(/^the\s+/i, "");
  const m = /^(.*?)(\s+\d+)?$/.exec(n);
  const base = (m?.[1] ?? n).toLowerCase();
  const type = TYPE_BY_LOWER[base] ?? SHORT[base];
  if (type && ROOM_NAME_DE[type]) return ROOM_NAME_DE[type] + (m?.[2] ?? "");
  return n.length > 1 && n === n.toLowerCase() ? n[0].toUpperCase() + n.slice(1) : n;      // a zone's name the editor wrote in lower case
}

/** A furniture piece's German name from the engine's id or English name ("Bed", "bed"). */
const pieceDe = (name: string): string => {
  if (!name) return "Möbelstück";
  const id = name[0].toUpperCase() + name.slice(1);
  return pieceName(id, "de");
};

const comma = (s: string) => s.replace(".", ",");
const andEn = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const undDe = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} und ${xs[xs.length - 1]}`);
const s = (n: number) => (n === 1 ? "" : "s");
const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const gridSteps = (n: number) => `${n} ${plural(n, "Rasterschritt", "Rasterschritte")}`;
const PIECE_VERB_EN = { piece_move: "moved", piece_turn: "turned", piece_flip: "flipped", piece_remove: "removed" };
const PIECE_VERB_DE = { piece_move: "verschoben", piece_turn: "gedreht", piece_flip: "gespiegelt", piece_remove: "entfernt" };
type PieceOp = keyof typeof PIECE_VERB_EN;
/** The wall a free-standing wall touches: the apartment's outline, another free-standing wall, a wall between two rooms. */
export type Touched = { kind: "outline" } | { kind: "free"; room: string } | { kind: "between"; a: string; b: string };
const touchedEn = (w: Touched) => (w.kind === "outline" ? "the apartment's outline" : w.kind === "free" ? `the free-standing wall in ${w.room}` : `the wall between ${w.a} and ${w.b}`);
const touchedAcc = (w: Touched) => (w.kind === "outline" ? "den Wohnungsumriss" : w.kind === "free" ? `die frei stehende Wand im Raum ${w.room}` : `die Wand zwischen ${w.a} und ${w.b}`);
const touchedDat = (w: Touched) => (w.kind === "outline" ? "dem Wohnungsumriss" : w.kind === "free" ? `der frei stehenden Wand im Raum ${w.room}` : `der Wand zwischen ${w.a} und ${w.b}`);
export type Saved = { id: string; from: string; again?: boolean; carried: string[]; notCarried: string[]; notFitting: string[] };

export const EDITOR_OPS = texts({
  // ── names and numbers ──
  theRoom: [(name: string) => `the ${name}`, (name: string) => roomDe(name)],
  roomOfApt: [(name: string, apt: string) => `the ${name} of ${apt}`, (name: string, apt: string) => `${roomDe(name)} von ${apt}`],
  outside: ["the outside", "Außenbereich"],
  fixedRegion: ["the core, a corridor or the outside", "Kern, Flur oder Außenbereich"],
  aRoom: ["a room", "ein Raum"],
  aWall: ["a wall", "eine Wand"],
  aDoor: ["a door", "eine Tür"],
  theWall: ["the wall", "die Wand"],
  theEntrance: ["the entrance", "Eingang"],
  itself: ["itself", "sich selbst"],
  metres: [(v: number) => `${+v.toFixed(3)} m`, (v: number) => `${comma(String(+v.toFixed(3)))} m`],
  metres2: [(v: number) => `${Math.round(v * 100) / 100} m`, (v: number) => `${comma(String(Math.round(v * 100) / 100))} m`],
  area: [(m2: number) => `${m2.toFixed(1)} m²`, (m2: number) => `${comma(m2.toFixed(1))} m²`],
  areaOrDash: [(v: number | null | undefined) => `${typeof v === "number" ? v.toFixed(1) : "–"} m²`, (v: number | null | undefined) => `${typeof v === "number" ? comma(v.toFixed(1)) : "–"} m²`],
  andList: [(xs: readonly string[]) => andEn(xs), (xs: readonly string[]) => undDe(xs)],
  nameArea: [(name: string, area: string) => `${name} (${area})`, (name: string, area: string) => `${name} (${area})`],
  parts: [(n: number) => `${NUMBER_WORDS[n] ?? String(n)} parts`, (n: number) => `${n} Teile`],
  nParts: [(n: number) => `${n} parts`, (n: number) => `${n} Teile`],
  steps: [(n: number) => `${n} step${s(n)}`, (n: number) => `${n} ${plural(n, "Schritt", "Schritte")}`],
  aptTypeName: [(id: string) => id, (id: string) => aptType(id, "de")],

  // ── the walls named ──
  wallBetween: [(a: string, b: string) => `the wall between ${a} and ${b}`, (a: string, b: string) => `Wand zwischen ${a} und ${b}`],
  freeWallIn: [(room: string) => `the free-standing wall in ${room}`, (room: string) => `frei stehende Wand im Raum ${room}`],
  roomLineBetween: [(a: string, b: string) => `the room line between ${a} and ${b}`, (a: string, b: string) => `Raumgrenze zwischen ${a} und ${b}`],
  doorBetween: [(a: string, b: string) => `the door between ${a} and ${b}`, (a: string, b: string) => `Tür zwischen ${a} und ${b}`],
  stepWall: [
    (a: string, b: string, piece: boolean) => `${piece ? "a piece of " : ""}the wall between ${a} and ${b}`,
    (a: string, b: string, piece: boolean) => `${piece ? "Abschnitt der Wand" : "Wand"} zwischen ${a} und ${b}`,
  ],
  stepFreeWall: [
    (room: string, piece: boolean) => `${piece ? "a piece of " : ""}a free-standing wall in ${room}`,
    (room: string, piece: boolean) => `${piece ? "Abschnitt einer frei stehenden Wand" : "frei stehende Wand"} im Raum ${room}`,
  ],

  // ── a step in a few words (the edit card, the undo list, the job sheet) ──
  stepKindGone: [(op: string) => `a step of the kind ${op} is no longer made`, (op: string) => `ein Schritt der Art ${op} wird nicht mehr ausgeführt`],
  moved: [
    (what: string, n: number | null, m: string) => (n === null ? `${what} moved` : `${what} moved ${n} step${s(n)} (${m})`),
    (what: string, n: number | null, m: string) => (n === null ? `${what} verschoben` : `${what} um ${gridSteps(n)} (${m}) verschoben`),
  ],
  wallsTogether: [
    (count: number, n: number | null, m: string) => `${count} walls moved together${n === null ? "" : ` ${n} step${s(n)} (${m})`}`,
    (count: number, n: number | null, m: string) => `${count} Wände gemeinsam ${n === null ? "" : `um ${gridSteps(n)} (${m}) `}verschoben`,
  ],
  split: [(what: string) => `${what} split`, (what: string) => `${what} geteilt`],
  removed: [(what: string) => `${what} removed`, (what: string) => `${what} entfernt`],
  cutByWall: [
    (room: string, type: string, n: number) => `${room} divided by a new wall: a new ${type.toLowerCase()} of ${n} cell${s(n)}`,
    (room: string, type: string, n: number) => `${room} durch eine neue Wand geteilt: neuer Raum ${roomDe(type)} mit ${n} ${plural(n, "Rasterfeld", "Rasterfeldern")}`,
  ],
  lengthened: [(whose: string, m: string) => `${whose} lengthened by ${m}`, (whose: string, m: string) => `${whose} um ${m} verlängert`],
  removedFromEnd: [(whose: string) => `${whose} removed from its end`, (whose: string) => `${whose} vom Ende her entfernt`],
  shortened: [(whose: string, m: string) => `${whose} shortened by ${m}`, (whose: string, m: string) => `${whose} um ${m} gekürzt`],
  opened: [(what: string, len: string) => `${what} opened (${len})`, (what: string, len: string) => `${what} geöffnet (${len})`],
  wallAgainBetween: [
    (a: string, b: string, piece: boolean, len: string) => `a wall again ${piece ? "on a piece " : ""}between ${a} and ${b} (${len})`,
    (a: string, b: string, piece: boolean, len: string) => `wieder eine Wand${piece ? " auf einem Abschnitt" : ""} zwischen ${a} und ${b} (${len})`,
  ],
  wallAgain: [(len: string) => `a wall again (${len})`, (len: string) => `wieder eine Wand (${len})`],
  madeWide: [(door: string, w: string) => `${door} made ${w} wide`, (door: string, w: string) => `${door} auf ${w} Breite gesetzt`],
  doorOfBetween: [(w: string, a: string, b: string) => `a door of ${w} between ${a} and ${b}`, (w: string, a: string, b: string) => `eine Tür mit ${w} zwischen ${a} und ${b}`],
  doorOf: [(w: string) => `a door of ${w}`, (w: string) => `eine Tür mit ${w}`],
  retyped: [(room: string, type: string) => `${room} made a ${type.toLowerCase()}`, (room: string, type: string) => `${room} zu ${roomDe(type)} geändert`],
  aDoorBetween: [(a: string, b: string) => `a door between ${a} and ${b}`, (a: string, b: string) => `eine Tür zwischen ${a} und ${b}`],
  thingMoved: [(what: string) => `${what} moved`, (what: string) => `${what} verschoben`],
  aDoorMoved: ["a door moved", "eine Tür verschoben"],
  aDoorRemoved: ["a door removed", "eine Tür entfernt"],
  hingedOther: [(door: string) => `${door} hinged at its other end`, (door: string) => `Bandseite von ${door} gewechselt`],
  entranceOpensOut: ["the entrance opens out of the apartment", "der Eingang öffnet nach außen"],
  entranceOpensIn: ["the entrance opens into the apartment", "der Eingang öffnet in die Wohnung"],
  opensInto: [(door: string, into: string) => `${door} opens into ${into}`, (door: string, into: string) => `${door} öffnet in den Raum ${into}`],
  doorOtherWay: ["a door opens the other way", "eine Tür öffnet zur anderen Seite"],
  backToAuto: [(door: string) => `${door} back to its automatic direction`, (door: string) => `${door} wieder mit automatischer Öffnungsrichtung`],
  entranceMoved: ["the entrance moved", "Eingang verschoben"],
  pieceStep: [
    (room: string, op: PieceOp) => `a piece of furniture in ${room} ${PIECE_VERB_EN[op]}`,
    (room: string, op: PieceOp) => `ein Möbelstück im Raum ${room} ${PIECE_VERB_DE[op]}`,
  ],
  furnitureBack: [(room: string) => `the furniture of ${room} back to the program's`, (room: string) => `Möbel im Raum ${room} wieder wie vom Möblierungsprogramm`],
  chainDivides: [
    (what: string, froms: readonly string[], made: readonly string[]) => `${what} divides ${froms.join(" and ")}: ${made.join(" and ")} new`,
    (what: string, froms: readonly string[], made: readonly string[]) => `${what} teilt ${froms.join(" und ")}: ${made.join(" und ")} neu`,
  ],
  chainOf: [
    (what: string, m: string, rooms: readonly string[]) => `${what} of ${m}${rooms.length ? ` in ${rooms.join(" and ")}` : ""}`,
    (what: string, m: string, rooms: readonly string[]) => `${what} mit ${m}${rooms.length ? ` (${rooms.join(" und ")})` : ""}`,
  ],
  aRoomLine: ["a room line", "Raumgrenze"],
  aNewWall: ["a new wall", "neue Wand"],
  roomsMoved: [
    (who: string, together: boolean, by: readonly string[], pushed: readonly string[]) => `${who} moved${together ? " together" : ""} ${by.join(", then ")}${pushed.length ? `, pushing ${andEn(pushed)} along` : ""}`,
    (who: string, together: boolean, by: readonly string[], pushed: readonly string[]) => `${who} ${together ? "gemeinsam " : ""}um ${by.join(", dann ")} verschoben${pushed.length ? `, ${undDe(pushed)} mitgeschoben` : ""}`,
  ],

  // ── walls: refusals, stops and what a drag says ahead ──
  wallGone: ["this wall is no longer there", "diese Wand gibt es nicht mehr"],
  wallFixed: ["this wall does not move", "diese Wand lässt sich nicht verschieben"],
  wallStops: ["the wall stops here", "die Wand lässt sich nicht weiter verschieben"],
  outlineFromOutside: ["the apartment's outline: move it from outside", "Wohnungsumriss: wird auf Geschossebene verschoben"],
  fixedOutline: ["fixed: the building's outline, a core or a corridor", "fest: Gebäudeumriss, Kern oder Flur"],
  noPlaceToGo: [(wall: string) => `${wall} has no place to go`, (wall: string) => `${wall} lässt sich nicht verschieben: kein Platz`],
  fallInto: [(name: string, parts: string) => `${name} would fall into ${parts}`, (name: string, parts: string) => `${name} würde in ${parts} zerfallen`],
  oneStepWide: [(name: string, m: string) => `${name} would be one grid step (${m}) wide`, (name: string, m: string) => `${name} wäre nur einen Rasterschritt (${m}) breit`],
  reachesOutline: [(what: string) => `${what} reaches the apartment's outline`, (what: string) => `${what} erreicht den Wohnungsumriss`],
  isGone: [(room: string) => `${room} is gone`, (room: string) => `${room} entfällt`],
  cutIn: [
    (room: string, parts: number) => `${room} is cut in ${parts === 2 ? "two" : `${NUMBER_WORDS[parts] ?? String(parts)} parts`}`,
    (room: string, parts: number) => `${room} wird in ${parts} Teile geteilt`,
  ],
  cutInTwoNow: [
    (room: string, area: string, now: string) => `${room} is cut in two: its part of ${area} is now ${now}`,
    (room: string, area: string, now: string) => `${room} wird geteilt: der Teil mit ${area} ist jetzt ${now}`,
  ],
  cutInParts: [
    (room: string, parts: number, made: readonly string[]) => `${room} is cut in ${NUMBER_WORDS[parts] ?? String(parts)} parts: ${made.join(" and ")} are new rooms`,
    (room: string, parts: number, made: readonly string[]) => `${room} wird in ${parts} Teile geteilt: ${made.join(" und ")} sind neue Räume`,
  ],
  partBecomes: [(area: string, now: string) => `its part of ${area} becomes ${now}`, (area: string, now: string) => `der Teil mit ${area} wird zu ${now}`],
  dividedNow: [
    (room: string, area: string, now: string) => `${room} is divided: its part of ${area} is now ${now}`,
    (room: string, area: string, now: string) => `${room} wird geteilt: der Teil mit ${area} ist jetzt ${now}`,
  ],
  roomJoins: [(room: string, into: string) => `${room} joins ${into}`, (room: string, into: string) => `${room} geht in ${into} auf`],
  meets: [(room: string, to: string) => `${room} meets ${to}`, (room: string, to: string) => `${room} trifft auf ${to}`],
  meetsOutline: [(room: string) => `${room} meets the apartment's outline`, (room: string) => `${room} trifft auf den Wohnungsumriss`],
  stripsGo: [
    (strips: readonly (readonly [string, string])[], to: string) => `${strips.map(([r, a]) => `${r}'s strip (${a})`).join(" and ")} ${strips.length > 1 ? "go" : "goes"} to ${to}`,
    (strips: readonly (readonly [string, string])[], to: string) => `${strips.map(([r, a]) => `der Streifen von ${r} (${a})`).join(" und ")} ${strips.length > 1 ? "gehen" : "geht"} an ${to}`,
  ],
  freeReachesOutline: ["the free-standing wall reaches the apartment's outline", "die frei stehende Wand erreicht den Wohnungsumriss"],
  freeJoins: [(w: Touched) => `the free-standing wall joins ${touchedEn(w)}`, (w: Touched) => `die frei stehende Wand trifft auf ${touchedAcc(w)}`],
  // a stop "… joins …" said ahead as "… meets …" (German says "trifft auf" both times)
  joinsWord: ["joins", "trifft auf"],
  meetsWord: ["meets", "trifft auf"],
  joinsThatWall: ["it joins that wall", "sie schließt dort an"],
  endComesAway: [(w: Touched) => `the free-standing wall's end comes away from ${touchedEn(w)}`, (w: Touched) => `das Ende der frei stehenden Wand löst sich von ${touchedDat(w)}`],
  standsFreeThere: ["it stands free there", "sie steht dort frei"],
  doorDropped: [(door: string) => `${door} is dropped`, (door: string) => `${door} entfällt`],
  entranceMovesAlong: [
    (into: string | null) => `the entrance moves along its wall${into ? ` into ${into}` : ""}`,
    (into: string | null) => `Eingang verschiebt sich entlang seiner Wand${into ? `, dahinter liegt ${into}` : ""}`,
  ],
  noSplitDoor: ["no place to split this wall (too short, or a door fills it)", "diese Wand lässt sich nicht teilen (zu kurz oder von einer Tür belegt)"],
  noSplitShort: ["no place to split this wall (too short)", "diese Wand lässt sich nicht teilen (zu kurz)"],

  // ── a wall chain and a wall's end ──
  notOnGrid: ["a wall runs along the grid: each leg straight across or along", "eine Wand verläuft im Raster: jeder Abschnitt gerade, quer oder längs"],
  tooShort: ["a wall needs at least one step (0.625 m)", "eine Wand braucht mindestens einen Rasterschritt (0,625 m)"],
  nothingToDraw: ["the new wall runs only along walls, doors and the outline: nothing to draw", "die neue Wand verläuft nur auf Wänden, Türen und dem Umriss: nichts zu zeichnen"],
  lineClosesNothing: ["a room line divides a room into two: this one closes no part of a room", "eine Raumgrenze teilt einen Raum in zwei: diese schließt keinen Teil eines Raums ab"],
  chainNot: [(kind: string) => `a chain draws walls or room lines, not ${kind}`, (kind: string) => `ein Wandzug zeichnet Wände oder Raumgrenzen, nicht ${kind}`],
  newWallPartFree: [
    (m: string, n: number, rooms: readonly string[]) => `${m} of the new wall stand${n === 1 ? "s" : ""} free in ${rooms.join(" and ")}`,
    (m: string, _n: number, rooms: readonly string[]) => `${m} der neuen Wand stehen frei (${rooms.join(" und ")})`,
  ],
  newWallFree: [
    (rooms: readonly string[], m: string) => `the new wall stands free in ${rooms.join(" and ")} (${m})`,
    (rooms: readonly string[], m: string) => `die neue Wand steht frei: ${rooms.join(" und ")} (${m})`,
  ],
  lineEndFixed: ["a room line's end does not move: draw a wall over it", "das Ende einer Raumgrenze lässt sich nicht verschieben: eine Wand darüber zeichnen"],
  endWholeSteps: ["the end moves along its wall in whole steps", "das Ende verschiebt sich entlang seiner Wand in ganzen Rasterschritten"],
  endMeetsWall: ["the wall's end meets a wall there", "das Wandende trifft dort auf eine Wand"],
  doorFillsEnd: ["a door fills this end of the wall", "an diesem Wandende liegt eine Tür"],
  freeWallGone: [(room: string) => `the free-standing wall in ${room} is gone`, (room: string) => `die frei stehende Wand im Raum ${room} entfällt`],
  restStandsFree: [
    (a: string, b: string, m: string) => `what is left of the wall between ${a} and ${b} stands free (${m})`,
    (a: string, b: string, m: string) => `der Rest der Wand zwischen ${a} und ${b} steht frei (${m})`,
  ],

  // ── a room divided by a new wall ──
  reach: ["reach the opposite wall to divide the room", "bis zur gegenüberliegenden Wand ziehen, um den Raum zu teilen"],
  notAPoint: ["start the new wall at the end of a wall: a corner, a junction or a split point", "die neue Wand am Ende einer Wand beginnen: an einer Ecke, einem Anschluss oder einem Teilungspunkt"],
  newWallStraight: ["a new wall runs straight along the grid from a wall point", "eine neue Wand verläuft gerade im Raster ab einem Wandpunkt"],
  noRoomToDivide: ["no room to divide in that direction", "in dieser Richtung liegt kein Raum zum Teilen"],
  endsAtFirstWall: ["the new wall ends at the first wall it meets", "die neue Wand endet an der ersten Wand, auf die sie trifft"],
  staysOnePiece: [
    (room: string) => `${room} would stay in one piece: the new wall must reach its opposite wall`,
    (room: string) => `${room} bliebe ungeteilt: die neue Wand muss die gegenüberliegende Wand erreichen`,
  ],
  charTaken: [(ch: string) => `the character ${ch} is taken`, (ch: string) => `das Zeichen ${ch} ist vergeben`],
  unknownType: [(type: string) => `unknown room type ${type}`, (type: string) => `unbekannter Raumtyp ${type}`],
  doorToNew: [
    (room: string, type: string, roomFirst: boolean) => (roomFirst ? `a door between ${room} and the new ${type.toLowerCase()}` : `a door between the new ${type.toLowerCase()} and ${room}`),
    (room: string, type: string, roomFirst: boolean) => (roomFirst ? `eine Tür zwischen ${room} und dem neuen Raum ${roomDe(type)}` : `eine Tür zwischen dem neuen Raum ${roomDe(type)} und ${room}`),
  ],

  // ── rooms: removed, retyped, their sides opened or closed ──
  wouldBeInParts: [(room: string, n: number) => `${room} would be in ${n === 2 ? "two" : n} parts`, (room: string, n: number) => `${room} bestünde aus ${n} Teilen`],
  noSuchRoom: ["no such room", "diesen Raum gibt es nicht"],
  onlyRoom: ["the only room cannot go", "der einzige Raum kann nicht entfallen"],
  touchesNoRoom: [(room: string) => `${room} touches no other room`, (room: string) => `${room} grenzt an keinen anderen Raum`],
  yourFurnitureBack: [(room: string) => `your furniture of ${room} goes back to the program's`, (room: string) => `Ihre Möbel im Raum ${room} werden durch die des Möblierungsprogramms ersetzt`],
  doorNowWide: [(door: string, m: string) => `${door} is now ${m} wide`, (door: string, m: string) => `${door} ist jetzt ${m} breit`],
  doorGoes: [(door: string) => `${door} goes`, (door: string) => `${door} entfällt`],
  freeNotOpened: ["a free-standing wall stands inside one room: it cannot be opened, only removed (Delete)", "eine frei stehende Wand steht in einem Raum: sie lässt sich nicht öffnen, nur entfernen (Entf)"],
  wallAlready: ["this is a wall already", "das ist schon eine Wand"],
  pieceOpenAlready: ["this piece of the wall is open already", "dieser Wandabschnitt ist schon offen"],
  pieceWallAlready: ["this piece is a wall already", "dieser Abschnitt ist schon eine Wand"],
  kitchenWithOpening: [
    (kitchen: string, host: string) => `${kitchen}'s side to ${host} is now a wall here and open beside it: a kitchen with an opening`,
    (kitchen: string, host: string) => `die Seite von ${kitchen} zu ${host} ist hier jetzt eine Wand und daneben offen: eine Küche mit Öffnung`,
  ],
  kitchenClosed: [
    (kitchen: string, host: string) => `${kitchen}'s side to ${host} is now a wall: a closed kitchen`,
    (kitchen: string, host: string) => `die Seite von ${kitchen} zu ${host} ist jetzt eine Wand: eine geschlossene Küche`,
  ],
  joinsIt: [(door: string) => `${door} joins it`, (door: string) => `${door} geht darin auf`],
  oneDoorOf: [(m: string, gone: readonly string[]) => `one door of ${m}: ${gone.join(", ")}`, (m: string, gone: readonly string[]) => `eine Tür mit ${m}: ${gone.join(", ")}`],

  // ── doors and the entrance ──
  droppedNoRoom: [(door: string) => `${door} dropped: no room left for it`, (door: string) => `${door} entfällt: kein Platz mehr`],
  entranceMovedInto: [
    (room: string, sides: number | null) => `the entrance moved along the entrance wall into ${room}${sides === null ? "" : `, now ${sides} sides wide`}`,
    (room: string, sides: number | null) => `Eingang verschoben entlang der Eingangswand, dahinter liegt ${room}${sides === null ? "" : `, jetzt ${sides} Rasterschritte breit`}`,
  ],
  entranceMovedStaying: [(room: string) => `the entrance moved along the entrance wall, staying in ${room}`, (room: string) => `Eingang verschoben entlang der Eingangswand, bleibt im Raum ${room}`],
  entranceOpensInto: [
    (rooms: readonly string[]) => `the entrance now opens into ${rooms.join(" and ")}: drag it along its wall`,
    (rooms: readonly string[]) => `Eingang führt jetzt in ${rooms.join(" und ")}: entlang seiner Wand ziehen`,
  ],
  entranceTwoRooms: ["the entrance now opens into two rooms: no place on the entrance wall inside one room", "Eingang führt jetzt in zwei Räume: kein Platz an der Eingangswand innerhalb eines Raums"],
  entrancePartlyOutside: [
    "the entrance now lies partly outside the apartment: no place for it on its entrance wall inside one room",
    "Eingang liegt jetzt teilweise außerhalb der Wohnung: kein Platz an der Eingangswand innerhalb eines Raums",
  ],
  // what every note about the entrance starts with, and the moved entrance said ahead ("moved" becomes "moves")
  entranceMovesLead: ["the entrance moves", "Eingang verschiebt sich"],
  entranceBack: ["the entrance goes back to where it was", "Eingang kehrt an seine Stelle zurück"],
  entranceHere: ["the entrance is here", "hier liegt der Eingang"],
  doorHereAlready: ["there is a door here already", "hier ist schon eine Tür"],
  doorOnWallBetween: ["a door goes on a wall between two rooms", "eine Tür liegt auf einer Wand zwischen zwei Räumen"],
  wallTooShortForDoor: ["the wall between these rooms is too short here for a door of 2 sides", "die Wand zwischen diesen Räumen ist hier zu kurz für eine Tür mit 2 Rasterschritten"],
  freeDoor: ["a door goes in a wall between two rooms; this wall stands free", "eine Tür liegt in einer Wand zwischen zwei Räumen; diese Wand steht frei"],
  doorWholeSides: ["a door spans whole cell sides", "eine Tür reicht über ganze Rasterschritte"],
  doorRunsPast: [
    (a: string, b: string) => `a door lies on the wall between two rooms: this piece runs past the wall between ${a} and ${b}`,
    (a: string, b: string) => `eine Tür liegt auf der Wand zwischen zwei Räumen: dieser Abschnitt reicht über die Wand zwischen ${a} und ${b} hinaus`,
  ],
  doorWouldTouch: [
    (door: string) => `the door would touch ${door}: the two would be one door (drag that door's end to widen it)`,
    (door: string) => `die Tür würde eine andere berühren (${door}): beide wären eine Tür (zum Verbreitern das Ende jener Tür ziehen)`,
  ],
  pieceIsDoor: ["this piece is a door already", "dieser Abschnitt ist schon eine Tür"],
  wallEndsHere: [(a: string, b: string) => `the wall between ${a} and ${b} ends here`, (a: string, b: string) => `die Wand zwischen ${a} und ${b} endet hier`],
  anotherDoor: ["another door is here", "hier liegt eine andere Tür"],
  wallOpenHere: ["the wall is open here", "die Wand ist hier offen"],
  wallMeetsDoorLine: ["a wall meets the door's line here", "hier trifft eine Wand auf die Linie der Tür"],
  touchesNextDoor: [
    (a: string, b: string) => `one more side and it touches the next door between ${a} and ${b}`,
    (a: string, b: string) => `ein Rasterschritt weiter berührt sie die nächste Tür zwischen ${a} und ${b}`,
  ],
  noDoorHere: ["no door here", "hier ist keine Tür"],
  entranceStays: ["the entrance stays: drag it along the entrance wall", "der Eingang bleibt: entlang der Eingangswand ziehen"],
  dragEntrance: ["drag the entrance along the entrance wall", "den Eingang entlang der Eingangswand ziehen"],
  noWallForDoor: [(n: number) => `no wall between two rooms takes a door of ${n} side${s(n)}`, (n: number) => `keine Wand zwischen zwei Räumen nimmt eine Tür mit ${n} ${plural(n, "Rasterschritt", "Rasterschritten")} auf`],
  briefFixesEntrance: ["the brief fixes the entrance", "die Vorgaben legen den Eingang fest"],
  noEntranceWall: ["the outline has no entrance wall", "der Umriss hat keine Eingangswand"],
  noEntrancePlace: ["no place on the entrance wall where one room meets it over 2 cells", "kein Platz an der Eingangswand, an dem ein Raum über 2 Rasterfelder anliegt"],

  // ── whole rooms moved ──
  notAlong: ["a room moves along the grid: each leg straight along x or along y, in whole steps", "ein Raum verschiebt sich im Raster: jeder Abschnitt gerade in x oder y, in ganzen Rasterschritten"],
  noRoom: ["this room is no longer there", "diesen Raum gibt es nicht mehr"],
  freeWouldCut: [(room: string) => `a free-standing wall would cut ${room} in two`, (room: string) => `eine frei stehende Wand würde ${room} teilen`],
  pushedReaches: [
    (pushed: readonly string[], who: string | null) => `${andEn(pushed)} would be cut in two, and pushed along ${who ?? "it"} reaches the apartment's outline`,
    (pushed: readonly string[], who: string | null) => (who === null ? `${undDe(pushed)} würde geteilt und erreicht mitgeschoben den Wohnungsumriss` : `${undDe(pushed)} würde geteilt; mitgeschoben erreicht ${who} den Wohnungsumriss`),
  ],
  doorStays: [(door: string) => `${door} stays where it was`, (door: string) => `${door} bleibt an ihrer Stelle`],
  doorGoesNearest: [(door: string) => `${door} goes to the wall between them nearest to where it was`, (door: string) => `${door} rückt an die nächstgelegene Wand zwischen beiden Räumen`],
  wouldCoverEntrance: [(rooms: readonly string[]) => `${andEn(rooms)} would cover the entrance`, (rooms: readonly string[]) => `${undDe(rooms)} würde den Eingang verdecken`],
  wouldLeaveEntrance: [(room: string) => `${room} would leave the entrance`, (room: string) => `${room} würde sich vom Eingang lösen`],
  briefFixesIt: [(lead: string) => `${lead}: the brief fixes it`, (lead: string) => `${lead}: die Vorgaben legen ihn fest`],
  noPlaceInside: [(lead: string, room: string) => `${lead}: no place on the entrance wall inside ${room}`, (lead: string, room: string) => `${lead}: kein Platz an der Eingangswand im Raum ${room}`],
  freeStaysNowIn: [
    (room: string, into: string) => `the free-standing wall of ${room} stays where it stood, now in ${into}`,
    (room: string, into: string) => `die frei stehende Wand aus ${room} bleibt stehen, jetzt im Raum ${into}`,
  ],
  pushedAlong: [(room: string, m: string) => `${room} is pushed along ${m}`, (room: string, m: string) => `${room} wird ${m} mitgeschoben`],
  roomStops: ["the room stops here", "der Raum lässt sich nicht weiter verschieben"],
  pushAhead: [
    (rooms: readonly string[]) => `one more step cuts ${andEn(rooms)} in two: drag on to push ${rooms.length > 1 ? "them" : "it"} along`,
    (rooms: readonly string[]) => `ein Rasterschritt weiter teilt ${undDe(rooms)}: weiterziehen, um ${rooms.length > 1 ? "die Räume" : "den Raum"} mitzuschieben`,
  ],
  pushesNow: [(rooms: readonly string[]) => `pushes ${andEn(rooms)} along`, (rooms: readonly string[]) => `schiebt ${undDe(rooms)} mit`],
  oneMoreAnd: [(what: string) => `one more step and ${what}`, (what: string) => `ein Rasterschritt weiter: ${what}`],
  freeMeets: [
    (by: string, of: string) => `one more step and ${by} meets the free-standing wall of ${of}: it stays where it stands`,
    (by: string, of: string) => `ein Rasterschritt weiter trifft ${by} auf die frei stehende Wand aus ${of}: sie bleibt stehen`,
  ],
  freeStays: [(of: string) => `the free-standing wall of ${of} stays where it stands`, (of: string) => `die frei stehende Wand aus ${of} bleibt stehen`],

  // ── the apartment walls outside (the floor) ──
  noFrame: ["its brief has no canonical frame", "die Vorgaben der Wohnung haben keinen Bezugsrahmen"],
  planOffGrid: ["its plan is not on the floor's 0.625 m grid", "der Grundriss liegt nicht im 0,625-m-Raster des Geschosses"],
  notCover: [
    (outside: number, missing: number) => `its plan does not cover its outline (${outside} cell(s) outside, ${missing} without a room)`,
    (outside: number, missing: number) => `der Grundriss deckt den Umriss nicht (Rasterfelder außerhalb: ${outside}, ohne Raum: ${missing})`,
  ],
  listFollows: [(what: string, len: string) => `${what} follows the moved wall (${len} longer)`, (what: string, len: string) => `${what} folgt der verschobenen Wand (${len} länger)`],
  listDropped: [(what: string) => `${what} dropped: no place left for it`, (what: string) => `${what} entfällt: kein Platz mehr`],
  listShorter: [
    (what: string, len: string) => `${what} is ${len} shorter: its piece where the wall moved dropped`,
    (what: string, len: string) => `${what} ist ${len} kürzer: der Abschnitt an der verschobenen Wand entfällt`,
  ],
  noFloor: [(floor: number | string) => `the subdivision has no floor ${floor}`, (floor: number | string) => `die Aufteilung hat kein Geschoss ${floor}`],
  noApartment: [(id: string) => `no apartment ${id}`, (id: string) => `keine Wohnung ${id}`],
  entranceThere: [(apt: string) => `the entrance of ${apt} is there already`, (apt: string) => `der Eingang von ${apt} liegt schon dort`],
  refusedByServer: ["refused by the server", "vom Server abgelehnt"],
  cellsNoRoom: [
    (n: number) => `${n} cell${s(n)} of its new outline ${n === 1 ? "has" : "have"} no room`,
    (n: number) => `${n} ${plural(n, "Rasterfeld", "Rasterfelder")} des neuen Umrisses ${plural(n, "gehört", "gehören")} zu keinem Raum`,
  ],
  outlineNotCells: ["its new outline is not the moved cells (an edge off the 0.625 m grid)", "der neue Umriss entspricht nicht den verschobenen Rasterfeldern (eine Kante außerhalb des 0,625-m-Rasters)"],
  lockedStays: [
    (low: string, high: string, locked: readonly string[]) => `the wall between ${low} and ${high} stays: ${locked.join(" and ")} ${locked.length === 1 ? "is" : "are"} locked (unlock to move it)`,
    (low: string, high: string, locked: readonly string[]) => `die Wand zwischen ${low} und ${high} bleibt: ${locked.join(" und ")} ${locked.length === 1 ? "ist" : "sind"} gesperrt (zum Verschieben die Sperre aufheben)`,
  ],

  // ── what lies under the pointer ──
  restFree: [(m: string) => `free-standing · ${m}`, (m: string) => `frei stehend · ${m}`],
  restOpen: [(m: string) => `open · ${m}`, (m: string) => `offen · ${m}`],
  entranceFixed: ["the entrance is fixed by the brief", "der Eingang ist durch die Vorgaben festgelegt"],
  dragPoint: ["drag to draw a wall from here (with Shift a room line)", "ziehen, um von hier eine Wand zu zeichnen (mit Umschalt eine Raumgrenze)"],
  dragEnd: ["drag along the wall to lengthen or shorten it, across to go on", "entlang der Wand ziehen, um sie zu verlängern oder zu kürzen; quer dazu, um weiterzuzeichnen"],
  dragDoorEnd: ["drag to widen or narrow the door", "ziehen, um die Tür zu verbreitern oder zu verschmälern"],
  dragName: ["drag to move the room (Shift+click adds rooms to move together)", "ziehen, um den Raum zu verschieben (Umschalt+Klick nimmt weitere Räume hinzu)"],
  dragEntranceFloor: ["drag the entrance along its wall to the core or the corridor", "den Eingang entlang seiner Wand zum Kern oder zum Flur ziehen"],

  // ── the plan as the page checks it before a save ──
  regionHolds: [(at: string, letters: string) => `the region at ${at} holds the rooms ${letters}`, (at: string, letters: string) => `der Bereich bei ${at} enthält die Räume ${letters}`],
  meetAcrossNothing: [
    (a: string, b: string, at: string) => `the rooms ${a} and ${b} meet across nothing at ${at}`,
    (a: string, b: string, at: string) => `die Räume ${a} und ${b} grenzen bei ${at} ohne Wand oder Raumgrenze aneinander`,
  ],
  lineMayNot: [(at: string) => `a room line at ${at} lies where it may not`, (at: string) => `eine Raumgrenze bei ${at} liegt an unzulässiger Stelle`],
  lineInside: [(at: string) => `a room line at ${at} lies inside one room`, (at: string) => `eine Raumgrenze bei ${at} liegt innerhalb eines Raums`],
  notStoredForm: ["the plan is not in its stored form", "der Grundriss liegt nicht in seiner gespeicherten Form vor"],
  cellOutsideChanged: ["a cell outside the outline changed", "ein Rasterfeld außerhalb des Umrisses wurde geändert"],
  listsNotSaved: ["the studio cannot save a free-standing wall or an open piece of wall yet", "das Studio kann eine frei stehende Wand oder einen offenen Wandabschnitt noch nicht speichern"],
  listsUndo: [
    "the studio cannot save a free-standing wall or an open piece of wall yet: undo the step that made it to save",
    "das Studio kann eine frei stehende Wand oder einen offenen Wandabschnitt noch nicht speichern: zum Speichern den Schritt rückgängig machen, der sie erzeugt hat",
  ],
  oldEditorNote: ["earlier steps were made with the old editor and cannot be undone", "frühere Schritte stammen aus dem alten Editor und lassen sich nicht rückgängig machen"],
  replayNote: [
    "the draft's steps no longer give its plan: resumed as its plan, without its steps",
    "die Schritte des Zwischenstands ergeben seinen Grundriss nicht mehr: als Grundriss fortgesetzt, ohne seine Schritte",
  ],

  // ── the architect's furniture ──
  programNotGiven: [(room: string) => `the program's furniture of ${room} was not given`, (room: string) => `die Möbel des Möblierungsprogramms im Raum ${room} wurden nicht übergeben`],
  noSuchPiece: ["no such piece", "dieses Möbelstück gibt es nicht"],
  pieceOutside: ["outside the apartment: the piece goes back", "außerhalb der Wohnung: das Möbelstück kehrt zurück"],
  crossesWall: [(room: string) => `crosses a wall of ${room}`, (room: string) => `schneidet eine Wand im Raum ${room}`],
  overlaps: [(piece: string) => `overlaps the ${(piece || "piece").toLowerCase()}`, (piece: string) => `überschneidet sich mit: ${pieceDe(piece)}`],
  inEntranceSwing: ["stands in the swing of the entrance door", "steht in der Türfläche der Eingangstür"],
  inDoorSwing: [(a: string, b: string) => `stands in the swing of the door between ${a} and ${b}`, (a: string, b: string) => `steht in der Türfläche der Tür zwischen ${a} und ${b}`],
  flag: [
    (piece: string, room: string, why: readonly string[]) => `The ${(piece || "piece").toLowerCase()} in ${room} ${why.join(", ")}.`,
    (piece: string, room: string, why: readonly string[]) => `${pieceDe(piece)} (${roomDe(room)}) ${why.join(", ")}.`,
  ],
  noPlaceFor: [
    (room: string, pieces: readonly string[]) => `${room}: no place for ${pieces.join(", ")}`,
    (room: string, pieces: readonly string[]) => `${roomDe(room)}: kein Platz für ${pieces.map((p) => pieceName(p, "de")).join(", ")}`,
  ],
  furnisherNothing: ["the Furnisher placed no furniture in this plan", "der Furnisher hat in diesem Grundriss keine Möbel platziert"],
  notAPlanLower: [(problem: string) => `not a plan yet: ${problem}`, (problem: string) => `noch kein Grundriss: ${problem}`],
  checkNoFurniture: ["the check brought no furniture", "die Prüfung lieferte keine Möbel"],
  checkFailedLower: [(error: string | null) => `the check failed${error ? `: ${error}` : ""}`, (error: string | null) => `die Prüfung ist fehlgeschlagen${error ? `: ${error}` : ""}`],
  refurnishing: [(apt: string, seconds: number) => `Refurnishing ${apt} · ${seconds} s`, (apt: string, seconds: number) => `${apt} wird neu möbliert · ${seconds} s`],
  notFurnished: [(why: string) => `Not furnished: ${why}`, (why: string) => `Nicht möbliert: ${why}`],
  furnishing: [(n: number) => `Furnishing ${n} apartment${s(n)}`, (n: number) => `${n} ${plural(n, "Wohnung wird", "Wohnungen werden")} möbliert`],

  // ── the edit card ──
  notAPlan: [(problem: string) => `Not a plan yet: ${problem}`, (problem: string) => `Noch kein Grundriss: ${problem}`],
  notChecked: ["Not checked yet", "Noch nicht geprüft"],
  checking: ["Checking", "Wird geprüft"],
  checkFailed: ["The check failed", "Prüfung fehlgeschlagen"],
  notJudged: ["Not judged", "Nicht bewertet"],
  notValid: [(n: number) => `Not valid: ${n} line${s(n)} not met`, (n: number) => `Nicht gültig: ${n} ${plural(n, "Kriterium", "Kriterien")} nicht erfüllt`],
  validTarget: ["Valid, target met", "Gültig, Ziel erreicht"],
  validNoTarget: ["Valid, target not met", "Gültig, Ziel nicht erreicht"],
  fromVariant: [(id: string) => `from ${id}`, (id: string) => `aus ${id}`],
  fromOneRoom: ["from one room", "aus einem Raum"],
  typeBriefed: [(drawn: string, briefed: string) => `${drawn} (brief ${briefed})`, (drawn: string, briefed: string) => `${aptType(drawn, "de")} (Vorgabe ${aptType(briefed, "de")})`],
  furnitureScore: [(score: number) => `furniture ${score}`, (score: number) => `Möblierbarkeit ${score}`],
  hallShare: [(percent: number) => `hall ${percent} %`, (percent: number) => `Flur ${percent} %`],
  notDone: [(why: string) => `Not done: ${why}.`, (why: string) => `Nicht ausgeführt: ${why}.`],
  checkFailedWhy: [(error: string) => `The check failed: ${error}`, (error: string) => `Prüfung fehlgeschlagen: ${error}`],
  // a type list's item: the canvas's short word; German tells the open kitchen from the kitchen by its tag, as English
  typeLabel: [(short: string, _type: string) => short, (_short: string, type: string) => (type === "Open kitchen" ? roomDe("Kitchen") : roomDe(type))],
  tagOpen: ["open", "offen"],
  tagZone: ["zone", "Zone"],

  // ── the walls card outside ──
  rangeNote: [
    "The mix's area ranges are information only after an edit: an apartment outside its range is shown, never refused.",
    "Die Flächenspannen des Wohnungsmix dienen nach einer Bearbeitung nur zur Information: Eine Wohnung außerhalb ihrer Spanne wird angezeigt, nie abgelehnt.",
  ],
  outsideRange: ["outside the mix range: allowed after an edit", "außerhalb der Flächenspanne des Mix: nach einer Bearbeitung zulässig"],
  enterRefused: [
    "save or discard the apartment walls first: the plans inside would no longer match their outlines",
    "zuerst die Wohnungswände speichern oder verwerfen: die Grundrisse darin würden nicht mehr zu ihren Umrissen passen",
  ],
  notOffered: [
    "apartments are not removed, merged, split or drawn here: move the walls between them",
    "Wohnungen werden hier nicht entfernt, zusammengelegt, geteilt oder gezeichnet: die Wände zwischen ihnen verschieben",
  ],
  noType: ["no type", "kein Typ"],
  rangeTo: [(min: number, max: number) => `${min} to ${max} m²`, (min: number, max: number) => `${comma(String(min))} bis ${comma(String(max))} m²`],
  mixRange: [(min: number, max: number) => ` (mix ${min} to ${max} m²)`, (min: number, max: number) => ` (Mix ${comma(String(min))} bis ${comma(String(max))} m²)`],
  roomsFollow: ["its rooms follow", "die Räume werden mitgeführt"],
  designStays: [(why: string) => `its design stays as it was, shown faded: ${why}`, (why: string) => `der Entwurf bleibt, wie er war, und wird blass dargestellt: ${why}`],
  wallsOf: [(sid: string) => `Walls of ${sid}`, (sid: string) => `Wände von ${sid}`],
  saved: [
    (r: Saved) => {
      if (r.again) return `${r.id} has these walls already: opened again`;
      let t = `Saved as ${r.id} (from ${r.from})`;
      if (r.carried.length) t += `; the rooms of ${andEn(r.carried)} followed (being measured)`;
      if (r.notCarried.length) t += `; the designs of ${andEn(r.notCarried)} did not follow`;
      if (r.notFitting.length) t += `; ${andEn(r.notFitting)} ${r.notFitting.length === 1 ? "has" : "have"} no design that fits now`;
      return t;
    },
    (r: Saved) => {
      if (r.again) return `${r.id} hat diese Wände bereits: erneut geöffnet`;
      let t = `Gespeichert als ${r.id} (aus ${r.from})`;
      if (r.carried.length) t += `; die Räume von ${undDe(r.carried)} wurden mitgeführt (werden gemessen)`;
      if (r.notCarried.length) t += `; die Entwürfe von ${undDe(r.notCarried)} wurden nicht mitgeführt`;
      if (r.notFitting.length) t += `; ${undDe(r.notFitting)} ${r.notFitting.length === 1 ? "hat" : "haben"} keinen Entwurf, der jetzt passt`;
      return t;
    },
  ],
});

/** A step's note about the entrance, in the language it was worded in (the notes above that begin with the entrance). */
export const isEntranceNote = (x: string, l: Lang = getLang()): boolean => (l === "de" ? /^(der |den )?Eingang(?![a-zäöü])/.test(x) : x.startsWith("the entrance"));
/** A step's note that a room, a door or a free-standing wall joins another (roomJoins, freeJoins, joinsIt above). */
export const isJoinNote = (x: string, l: Lang = getLang()): boolean => (l === "de" ? / trifft auf | geht in .+ auf| geht darin auf/.test(x) : x.includes(" joins "));
