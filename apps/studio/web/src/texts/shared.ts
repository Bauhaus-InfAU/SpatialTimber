// The words of logic files that several areas of the page show, English and German: a subdivision's key as the strips
// write it (studio/project.ts), the place of a comment's anchor (studio/anchor.ts), and where a window lies and why a
// windows step is refused (studio/windows.ts). See common.ts for how the texts of the page are laid out.
//
// The windows' refusals are the server's very words in English (`stc_studio.windows`, one golden file both sides
// check: tests/fixtures/windows/cases.json); the page says them itself because it checks a step before it sends it.
// The names of a step's fields (`floor`, `from`, `to`, `sill_m`) are the route's and stay as they are.
import { texts } from "@spatialtimber/ui/src/lang";
import { roomDe } from "./editorOps";

/** a length the logic wrote with a point ("3.125"), with the decimal comma */
const de = (m: string | number) => String(m).replace(".", ",");

export const SHARED = texts({
  // ---- a subdivision's key ----------------------------------------------------------------------------------------
  keyWallsBy: [(key: string, job: string, from: string) => `${key} walls by ${job} (from ${from})`, (key: string, job: string, from: string) => `${key} Wände von ${job} (aus ${from})`],
  keyEdited: [(key: string, from: string) => `${key} edited (from ${from})`, (key: string, from: string) => `${key} bearbeitet (aus ${from})`],

  // ---- the place of an anchor ---------------------------------------------------------------------------------------
  placeRoom: [(apartment: string, room: string) => `${apartment}, ${room}`, (apartment: string, room: string) => `${apartment}, ${roomDe(room)}`],
  placeFloor: [(n: number) => `floor ${n}`, (n: number) => `Geschoss ${n}`],
  placeOutside: ["outside the building", "außerhalb des Gebäudes"],

  // ---- windows: where one lies ------------------------------------------------------------------------------------
  winAtWall: [
    (floor: number, a: string, line: string, b: string, from: string, to: string) => `floor ${floor}, the wall at ${a} ${line} m from ${b} ${from} to ${to} m`,
    (floor: number, a: string, line: string, b: string, from: string, to: string) => `Geschoss ${floor}, die Wand bei ${a} ${de(line)} m von ${b} ${de(from)} bis ${de(to)} m`,
  ],
  winAtFacade: [
    (floor: number, a: string, line: string, b: string, from: string, to: string) => `floor ${floor}, the facade at ${a} ${line} m from ${b} ${from} to ${to} m`,
    (floor: number, a: string, line: string, b: string, from: string, to: string) => `Geschoss ${floor}, die Fassade bei ${a} ${de(line)} m von ${b} ${de(from)} bis ${de(to)} m`,
  ],

  // ---- windows: why a step is refused -----------------------------------------------------------------------------
  winWhole: [(what: string) => `${what} must be a whole number of grid steps (0.625 m)`, (what: string) => `${what} muss eine ganze Zahl von Rasterschritten (0,625 m) sein`],
  winMetres: [(what: string) => `${what} must be a number of metres or null (the setting)`, (what: string) => `${what} muss eine Zahl in Metern oder null (die Einstellung) sein`],
  winBetween: [(what: string, top: string) => `${what} must lie between 0 and ${top} m`, (what: string, top: string) => `${what} muss zwischen 0 und ${de(top)} m liegen`],
  winSide: [(sides: string) => `side must be one of ${sides} (the way the facade faces out)`, (sides: string) => `side muss einer der Werte ${sides} sein (die Richtung, in die die Fassade zeigt)`],
  winFloor: [(floors: number) => `floor must be 1 to ${floors} (the floors of the building)`, (floors: number) => `floor muss 1 bis ${floors} sein (die Geschosse des Gebäudes)`],
  winOneModule: ["a window is at least one module (0.625 m) wide: `to` must be past `from`", "ein Fenster ist mindestens ein Modul (0,625 m) breit: `to` muss hinter `from` liegen"],
  winFacadeOnly: [
    (where: string, onCore: boolean) => `windows go on the facade only: ${where} ` + (onCore ? "runs onto a core" : "is not all on one straight facade stretch of the building's outline"),
    (where: string, onCore: boolean) => `Fenster liegen nur in der Fassade: ${where} ` + (onCore ? "reicht auf einen Kern" : "liegt nicht ganz auf einem geraden Fassadenabschnitt des Gebäudeumrisses"),
  ],
  winLoggiaWall: [
    (apartment: string, where: string) => `a window on a loggia's wall goes on a wall of the loggia of ${apartment} in the plan shown: ${where} is not all on one`,
    (apartment: string, where: string) => `ein Fenster in der Wand einer Loggia liegt im gezeigten Grundriss in einer Wand der Loggia von ${apartment}: ${where} liegt nicht ganz auf einer`,
  ],
  winLoggiaDoor: [(where: string, apartment: string) => `${where} runs across the door to the loggia of ${apartment}`, (where: string, apartment: string) => `${where} verläuft über die Tür zur Loggia von ${apartment}`],
  winSillHead: [(sill: string, head: string) => `the sill (${sill} m) must lie below the head (${head} m)`, (sill: string, head: string) => `die Brüstung (${de(sill)} m) muss unter dem Sturz (${de(head)} m) liegen`],
  winOverlaps: [(where: string, id: string) => `${where} overlaps window ${id}`, (where: string, id: string) => `${where} überschneidet sich mit Fenster ${id}`],
  winBool: [(what: string) => `${what} must be true or false`, (what: string) => `${what} muss true oder false sein`],
  winOpsList: ["ops must be a list of steps (add, move, set, remove)", "ops muss eine Liste von Schritten sein (add, move, set, remove)"],
  winOpsMost: [(most: number) => `at most ${most} steps at once`, (most: number) => `höchstens ${most} Schritte auf einmal`],
  winStepOp: [(k: number) => `step ${k}: op must be add, move, set or remove`, (k: number) => `Schritt ${k}: op muss add, move, set oder remove sein`],
  winStepFloor: [(k: number, floors: number) => `step ${k}: floor must be 1 to ${floors} (the floors of the building)`, (k: number, floors: number) => `Schritt ${k}: floor muss 1 bis ${floors} sein (die Geschosse des Gebäudes)`],
  winStepId: [(k: number) => `step ${k}: a window's id is W and a number`, (k: number) => `Schritt ${k}: die Kennung eines Fensters ist W und eine Zahl`],
  winStepExists: [(k: number, id: string) => `step ${k}: window ${id} exists already`, (k: number, id: string) => `Schritt ${k}: Fenster ${id} gibt es schon`],
  winStepNone: [(k: number, id: string) => `step ${k}: there is no window ${id}`, (k: number, id: string) => `Schritt ${k}: Es gibt kein Fenster ${id}`],
  winStepNamesId: [(k: number) => `step ${k}: a step on a window names its id`, (k: number) => `Schritt ${k}: Ein Schritt an einem Fenster nennt dessen Kennung`],
});
