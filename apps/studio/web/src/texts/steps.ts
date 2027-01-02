// The texts of the step cards and of a run's stages, English and German: the settings card of Floor, Apartments and
// Walls (ui/StepCard.tsx, ui/CriteriaMix.tsx, ui/MixBar.tsx), the step's numbers in the list on the right
// (ui/StepPanel.tsx), the words of a run (studio/steps.ts, ui/useRun.ts), of its stages (studio/runStage.ts), of the
// scoring of Floor (studio/scoringLive.ts), of the run played on the plan (studio/live.ts) and of Floor's candidates
// (studio/floorKept.ts, studio/floorTrial.ts). See common.ts for how the texts of the page are laid out.
//
// The steps' names come from the frame's table (FRAME.stepName). A sentence the server sent (a run's message, a
// reason, a warning) comes in as a value, said by its code where it has one (texts/server.ts). The names of the
// criteria (studio/criteria.ts, the server's criteria_pool.json) and the generator's own stage words come in as they
// are written there.
import { list, num, plural, texts } from "@spatialtimber/ui/lang";

type L = "en" | "de";
type PeakWhere = "next to a support" | "at the end of a wall" | "in a wall" | "in the slab";
type Search = {
  stage?: string | null; start?: number | null; starts?: number | null; round?: number | null; rounds?: number | null; shafts?: number | null; shafts_first?: number | null;
  stability?: number | null; gain?: { shafts?: number | null; stability?: number | null; total?: number | null } | null;
};
type Report = { generated: number; kept: number; nearCopies: number; overCap: number; unclean: number };

const n0 = (v: number, l: L) => num(v, 0, l);
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const signed = (x: number) => `${x < 0 ? "-" : "+"}${Math.round(Math.abs(x) * 100)} %`;
const floorPlansEn = (n: number) => `${n0(n, "en")} floor plan${n === 1 ? "" : "s"}`;
const floorPlansDe = (n: number) => `${n0(n, "de")} ${plural(n, "Geschossgrundriss", "Geschossgrundrisse")}`;
const aptsEn = (k: number) => `${k} apartment${k === 1 ? "" : "s"}`;
const aptsDe = (k: number) => `${k} ${plural(k, "Wohnung", "Wohnungen")}`;
const shaftsEn = (k: number) => `${k} ${plural(k, "shaft", "shafts")}`;
const shaftsDe = (k: number) => `${k} ${plural(k, "Schacht", "Schächte")}`;
const upper = (s: string) => s[0].toUpperCase() + s.slice(1);

const WHERE_DE: Record<PeakWhere, string> = { "next to a support": "neben einem Auflager", "at the end of a wall": "am Ende einer Wand", "in a wall": "in einer Wand", "in the slab": "in der Decke" };
const PHASE_DE: Record<string, string> = { none: "kein Durchlauf", collecting: "wird zusammengestellt", choosing: "wird gewählt", placing: "wird eingesetzt", running: "wird berechnet", done: "fertig", failed: "fehlgeschlagen", skipped: "übersprungen", load: "wird geladen", fill: "Grundrisse werden gewählt", reloop: "zweiter Durchlauf", thin: "Wände werden geprüft" };
const METHOD_EN: Record<string, string> = { freeform: "Apartments-first", strips: "Fragments" };
const METHOD_DE: Record<string, string> = { freeform: "Wohnungen zuerst", strips: "Fragmente" };

/** the words of the weighted search of Apartments, whole in each language (studio/runStage.ts `searchWords`) */
function searchEn(s: Search): string {
  const st = String(s.stage);
  const shafts = isNum(s.shafts) ? shaftsEn(s.shafts) : null;
  if (st === "build") return `build${shafts ? `: ${shafts} in the building` : ""}`;
  if (st === "improve") {
    const first0 = shafts && isNum(s.shafts_first) ? ` (${shafts}, ${s.shafts_first} at the start)` : shafts ? ` (${shafts})` : "";
    if (isNum(s.start) && s.start > 1) return `improve: another start, ${s.start}${isNum(s.starts) ? ` of ${s.starts}` : ""}, tried quietly${first0}`;
    const round = isNum(s.round) ? ` round ${s.round}${isNum(s.rounds) ? ` of ${s.rounds}` : ""}` : "";
    const g = s.gain ?? null;
    const bits = [
      g && isNum(g.shafts) && g.shafts !== 0 ? `${shaftsEn(Math.abs(g.shafts))} ${g.shafts < 0 ? "fewer" : "more"}` : null,
      g && isNum(g.stability) && Math.round(g.stability * 100) !== 0 ? `stability ${signed(g.stability)}` : null,
      g && isNum(g.total) && Math.round(g.total * 100) !== 0 ? `weighted total ${signed(g.total)}` : null,
    ].filter(Boolean);
    return `improve,${round}${bits.length ? `: the last swap ${bits.join(", ")}` : ""}${first0}`;
  }
  if (st === "done") return `search done${shafts ? `: ${shafts}${isNum(s.shafts_first) ? ` (${s.shafts_first} at the start)` : ""}` : ""}`;
  return st;
}
function searchDe(s: Search): string {
  const st = String(s.stage);
  const shafts = isNum(s.shafts) ? shaftsDe(s.shafts) : null;
  if (st === "build") return `Aufbau${shafts ? `: ${shafts} im Gebäude` : ""}`;
  if (st === "improve") {
    const first0 = shafts && isNum(s.shafts_first) ? ` (${shafts}, ${s.shafts_first} am Anfang)` : shafts ? ` (${shafts})` : "";
    if (isNum(s.start) && s.start > 1) return `Verbesserung: weiterer Start, ${s.start}${isNum(s.starts) ? ` von ${s.starts}` : ""}, im Hintergrund versucht${first0}`;
    const round = isNum(s.round) ? ` Runde ${s.round}${isNum(s.rounds) ? ` von ${s.rounds}` : ""}` : "";
    const g = s.gain ?? null;
    const bits = [
      g && isNum(g.shafts) && g.shafts !== 0 ? `${shaftsDe(Math.abs(g.shafts))} ${g.shafts < 0 ? "weniger" : "mehr"}` : null,
      g && isNum(g.stability) && Math.round(g.stability * 100) !== 0 ? `Stabilität ${signed(g.stability)}` : null,
      g && isNum(g.total) && Math.round(g.total * 100) !== 0 ? `gewichteter Gesamtwert ${signed(g.total)}` : null,
    ].filter(Boolean);
    return `Verbesserung,${round}${bits.length ? `: letzter Tausch ${bits.join(", ")}` : ""}${first0}`;
  }
  if (st === "done") return `Suche abgeschlossen${shafts ? `: ${shafts}${isNum(s.shafts_first) ? ` (${s.shafts_first} am Anfang)` : ""}` : ""}`;
  return st;
}

export const STEPS = texts({
  // ---- names --------------------------------------------------------------------------------------------------------
  /** the Building step's name; Floor, Apartments and Walls are FRAME.stepName */
  building: ["Building", "Gebäude"],
  /** a state or a stage of a run shown as it is when the server sends no sentence */
  phase: [(id: string) => id, (id: string) => PHASE_DE[id] ?? id],
  method: [(id: string) => METHOD_EN[id] ?? id, (id: string) => METHOD_DE[id] ?? id],

  // ---- the settings card: its head ----------------------------------------------------------------------------------
  stepKick: [(n: number) => `Step ${n}`, (n: number) => `Schritt ${n}`],
  cardAria: [(name: string) => `${name} settings`, (name: string) => `Einstellungen: ${name}`],
  closeEsc: ["Close (Esc)", "Schließen (Esc)"],
  floorTakesKept: [(kept: number) => `takes the best of ${floorPlansEn(kept)}`, (kept: number) => (kept === 1 ? "nimmt den einen Geschossgrundriss" : `nimmt den besten von ${n0(kept, "de")} Geschossgrundrissen`)],
  floorTakesBest: ["takes the best floor plan it generates", "nimmt den besten generierten Geschossgrundriss"],
  apartmentsDoes: ["places interiors and every shaft they need", "setzt Grundrisse ein, mit allen Schächten, die sie brauchen"],
  wallsDoes: ["takes out the walls that need not carry", "nimmt die Wände heraus, die nicht tragen müssen"],
  lockTitle: ["IN105: one lock rule in every step; the locks by hand come with package H342", "Eine Sperrregel für alle Schritte"],
  lockLine: ["Locked apartments and rooms stay as they are.", "Gesperrte Wohnungen und Räume bleiben unverändert."],
  howMeasured: ["How it is measured", "So wird gemessen"],
  notBuilt: [(items: string[]) => `Not built yet: ${items.join("; ")}.`, (items: string[]) => `Noch nicht umgesetzt: ${items.join("; ")}.`],

  // ---- the criteria mixer -------------------------------------------------------------------------------------------
  takeOutAria: [(name: string) => `Take ${name} out of the mix`, (name: string) => `${name} aus der Gewichtung nehmen`],
  takeOutTitle: ["Take out (its share goes to the others)", "Herausnehmen (der Anteil geht an die anderen)"],
  addCriterion: ["+ Add criterion", "+ Kriterium hinzufügen"],
  criteriaFull: [(max: number) => `${max} in use: take one out first`, (max: number) => `${max} verwendet: zuerst eines herausnehmen`],
  searchMeasures: ["Search measures", "Kennwerte suchen"],
  noMeasureMatches: ["No measure matches.", "Kein Kennwert passt."],
  everyCriterionInUse: ["Every criterion is in use.", "Alle Kriterien sind verwendet."],
  borderAria: [(a: string, b: string) => `Border between ${a} and ${b}`, (a: string, b: string) => `Grenze zwischen ${a} und ${b}`],

  // ---- the Floor card -----------------------------------------------------------------------------------------------
  points: [(pts: number) => `${num(pts, 1, "en")} pts`, (pts: number) => `${num(pts, 1, "de")} Pkt.`],
  pointsTitle: [(criterion: string, first: string) => `${criterion} gives ${first} this many of its points`, (criterion: string, first: string) => `So viele Punkte von ${first} kommen aus ${criterion}`],
  /** follows the first floor plan's name, which stands in bold before it */
  firstWith: [
    (total: number, decided: string | null, kept: number) => ` first with ${num(total, 1, "en")} points${decided ? `, ${decided}` : ""}. A change re-sorts the ${kept} kept floor plans at once.`,
    (total: number, decided: string | null, kept: number) => ` liegt mit ${num(total, 1, "de")} Punkten vorn${decided ? `, ${decided}` : ""}. Eine Änderung sortiert die ${kept} behaltenen Geschossgrundrisse sofort neu.`,
  ],
  noneKept: [
    "No floor plans kept in this page yet: the next Run generates them and takes the one with the most points.",
    "Auf dieser Seite sind noch keine Geschossgrundrisse behalten: Das nächste „Berechnen“ generiert sie und nimmt den mit den meisten Punkten.",
  ],
  samePlan: ["Same plan on every floor", "Gleicher Grundriss in allen Geschossen"],
  samePlanLine: [
    "One plan repeated on every storey. The mix is then matched by one floor alone, so less closely.",
    "Ein Grundriss, in jedem Geschoss wiederholt. Den Wohnungsmix trifft dann ein Geschoss allein, also weniger genau.",
  ],
  floorMeasured: [
    "Each floor plan gets a total from 0 to 100 points: each share times that criterion's score (0 worst, 1 best), added. A floor plan that cuts through a locked apartment, then one with an apartment no interior can satisfy, comes last whatever its points.",
    "Jeder Geschossgrundriss erhält einen Gesamtwert von 0 bis 100 Punkten: jeder Anteil mal der Bewertung des Kriteriums (0 schlechteste, 1 beste), aufsummiert. Ein Geschossgrundriss, der eine gesperrte Wohnung durchschneidet, und danach einer mit einer Wohnung, für die kein Grundriss passt, steht unabhängig von seinen Punkten am Ende.",
  ],

  // ---- the Apartments card ------------------------------------------------------------------------------------------
  interiorsFrom: ["Interiors from", "Grundrisse aus"],
  oneSourceStays: ["At least one source stays on", "Mindestens eine Quelle bleibt aktiv"],
  mostTries: ["Most tries per apartment", "Höchstzahl der Versuche je Wohnung"],
  layoutsToCollect: ["Layouts to collect", "Zu sammelnde Grundrisse"],
  alsoRedo: ["Also redo apartments that are not locked", "Auch nicht gesperrte Wohnungen neu berechnen"],
  /** `line`: what a run will do, in the frame's words ("places all 12 apartments") */
  aRun: [(line: string) => `A run ${line}.`, (line: string) => `Ein Durchlauf ${line}.`],
  aRunRedoes: ["A run redoes every apartment that is not locked.", "Ein Durchlauf berechnet alle nicht gesperrten Wohnungen neu."],
  aRunPlacesEmpty: ["A run places only the empty apartments.", "Ein Durchlauf berechnet nur die leeren Wohnungen."],
  archiveChecking: ["checking the archive against this brief", "Archiv wird gegen diese Vorgaben geprüft"],
  archiveReadyCard: [
    (comply: number, total: number) => `archive ready for this brief: ${n0(comply, "en")} of ${n0(total, "en")} interiors comply`,
    (comply: number, total: number) => `Archiv für diese Vorgaben bereit: ${n0(comply, "de")} von ${n0(total, "de")} Grundrissen erfüllen die Kriterien`,
  ],
  archiveNoCheck: ["no stored check of the archive: the fill measures every interior", "keine gespeicherte Prüfung des Archivs: Der Durchlauf misst jeden Grundriss"],
  readinessUnknown: ["readiness not known", "Stand des Archivs unbekannt"],
  uncheckedLines: [(n: number) => `${n} criteria lines not checked yet`, (n: number) => `${n} ${plural(n, "Kriterium", "Kriterien")} noch nicht geprüft`],
  /** the sentence in three parts, the middle one in bold */
  candidates: [
    (name: string, exact: number, of: number, near: number) => [`Candidates on ${name}: `, `${exact} of ${of}`, ` apartments from the archive${near ? `, ${near} more near (same outline and type)` : ""}`] as const,
    (name: string, exact: number, of: number, near: number) => [`Kandidaten für ${name}: `, `${exact} von ${of}`, ` Wohnungen aus dem Archiv${near ? `, ${near} weitere ähnlich (gleicher Umriss und Typ)` : ""}`] as const,
  ],
  candidatesLater: [
    "Candidates: known once the floor plan in use is ranked in this page (after a Generate).",
    "Kandidaten: bekannt, sobald der verwendete Geschossgrundriss auf dieser Seite bewertet ist (nach einem Generieren).",
  ],
  weightedScore: ["Weighted score:", "Gewichtete Bewertung:"],
  weightedScoreHow: [
    " each value divided by the value of the run's first complete layout, times its share, added; the lowest total wins (IN107). A criterion of the interiors is the mean of the apartments' values. Interiors that comply with the brief are the candidates; an apartment for which none complies gets the nearest one, marked on the plan as not complying.",
    " jeder Wert geteilt durch den Wert der ersten vollständigen Lösung des Durchlaufs, mal seinem Anteil, aufsummiert; der niedrigste Gesamtwert gewinnt. Ein Kriterium der Grundrisse ist der Mittelwert der Werte der Wohnungen. Kandidaten sind die Grundrisse, die die Kriterien der Vorgaben erfüllen; eine Wohnung, für die keiner sie erfüllt, erhält den nächstliegenden, im Grundriss als nicht erfüllt markiert.",
  ],

  // ---- the Walls card -----------------------------------------------------------------------------------------------
  /** the sentence in three parts, the middle one (the tolerance) in bold */
  tolerance: [(t: number) => ["No spot may carry more than ", `${t} %`, " more"] as const, (t: number) => ["Keine Stelle darf mehr als ", `${t} %`, " zusätzlich tragen"] as const],
  toleranceAria: ["Tolerance: how much more a spot may carry, in per cent", "Toleranz: wie viel mehr eine Stelle tragen darf, in Prozent"],
  fewerWalls: ["Fewer load-bearing walls", "Weniger tragende Wände"],
  fewerWallsLine: ["takes out every interior wall the slabs can do without", "nimmt jede Innenwand heraus, auf die die Decken verzichten können"],
  wallsMeasured: [
    "The interior walls are taken in pieces (a straight run between two wall joints; never apartment, corridor, core or facade walls). A piece becomes non-load-bearing when no spot then carries more than the tolerance above its load with every wall in place.",
    "Die Innenwände werden in Wandabschnitten betrachtet (ein gerades Stück zwischen zwei Wandanschlüssen; nie Wohnungstrenn-, Flur-, Kern- oder Außenwände). Ein Wandabschnitt wird nichttragend, wenn danach keine Stelle mehr als die Toleranz über ihrer Last mit allen Wänden trägt.",
  ],
  wallsMeasuredAt: [
    "Measured at 5 % only; higher values take more walls out and make the slabs work harder, not measured yet.",
    "Nur bei 5 % gemessen; höhere Werte nehmen mehr Wände heraus und beanspruchen die Decken stärker, das ist noch nicht gemessen.",
  ],

  // ---- the step's numbers in the list on the right ------------------------------------------------------------------
  interiorsAria: ["Interiors", "Grundrisse"],
  structureAria: ["Structure", "Tragwerk"],
  noReason: ["no reason given", "kein Grund angegeben"],
  lastFillStopped: [(why: string) => `The last fill stopped: ${why}`, (why: string) => `Der letzte Durchlauf wurde abgebrochen: ${why}`],
  structureAfterFill: [(why: string) => `The structure run after the fill did not start: ${why}`, (why: string) => `Der Tragwerksdurchlauf nach dem Durchlauf der Wohnungen wurde nicht gestartet: ${why}`],
  noFillYet: ["No fill yet.", "Noch kein Durchlauf."],
  withoutInterior: ["Apartments without an interior", "Wohnungen ohne Grundriss"],
  failedMostOften: ["Rule lines failed most often: ", "Am häufigsten nicht erfüllte Regeln: "],
  details: ["details", "Details"],
  checkedCount: [(n: number) => `${n} checked`, (n: number) => `${n} geprüft`],
  /** each in two parts around the number in bold */
  averageLoad: [(over: string) => ["floors used ", ` on average, ${over}`] as const, (over: string) => ["Decken im Mittel zu ", ` ausgenutzt, ${over}`] as const],
  highest: ["highest ", "höchste "],
  peakAt: [(where: PeakWhere, floor: number) => `, ${where}, floor ${floor}`, (where: PeakWhere, floor: number) => `, ${WHERE_DE[where]}, Geschoss ${floor}`],
  notCarrying: [
    (removed: number, interior: number) => ` of the interior wall length does not carry (${num(removed, 1, "en")} of ${num(interior, 1, "en")} m)`,
    (removed: number, interior: number) => ` der Innenwandlänge trägt nicht (${num(removed, 1, "de")} von ${num(interior, 1, "de")} m)`,
  ],
  notAProof: ["comparison between designs, not a structural proof", "Vergleich zwischen Entwürfen, kein Standsicherheitsnachweis"],
  outOfDate: ["out of date: the interiors changed since this run", "veraltet: die Grundrisse wurden seit diesem Durchlauf geändert"],
  outOfDateSince: [(time: string) => `out of date since ${time}: the interiors changed`, (time: string) => `veraltet seit ${time}: die Grundrisse wurden geändert`],
  lastRunStopped: [(why: string) => `The last run stopped: ${why}`, (why: string) => `Der letzte Durchlauf wurde abgebrochen: ${why}`],
  skippedModel: [
    (why: string) => `Skipped: ${why}. The structure model takes at most 59.38 x 19.38 m.`,
    (why: string) => `Übersprungen: ${why}. Das Tragwerksmodell nimmt höchstens ${num(59.38, 2, "de")} x ${num(19.38, 2, "de")} m.`,
  ],
  noStructureYet: ["No structure run yet.", "Noch kein Tragwerksdurchlauf."],
  wallsNotCarrying: ["walls that do not carry", "nichttragende Wände"],
  utilisation: ["utilisation", "Ausnutzung"],
  noSubdivisionOpen: ["no subdivision is open", "keine Aufteilung geöffnet"],
  noRunStarted: ["the server started no run", "der Server hat keinen Durchlauf gestartet"],
  missingRoutes: ["This server does not run steps 3 and 4 yet.", "Dieser Server berechnet die Schritte 3 und 4 noch nicht."],
  serverDidNotAnswer: [(why: string) => `The server did not answer: ${why}`, (why: string) => `Der Server hat nicht geantwortet: ${why}`],

  // ---- a fill in words ----------------------------------------------------------------------------------------------
  countOf: [(done: number, total: number) => `${done} of ${total}`, (done: number, total: number) => `${done} von ${total}`],
  withCount: [(what: string, count: string) => `${what} ${count}`, (what: string, count: string) => `${what} ${count}`],
  allHaveInterior: [(n: number) => `all ${n} apartments have an interior; nothing to fill`, (n: number) => `alle ${n} Wohnungen haben einen Grundriss; nichts zu berechnen`],
  noApartmentToFill: ["no apartment to fill", "keine Wohnung zu berechnen"],
  // `bad` (2026-12-20): the apartments filled with an interior that does not comply (where none complies the run places
  // the nearest one): counted as filled, and named as not complying
  fillResult: [
    (filled: number, empty: number, have: number | null, all: number, bad = 0) =>
      `${filled} filled${bad ? ` (${bad} with an interior that does not comply)` : ""}${empty ? `, ${empty} left empty` : ""}${have !== null ? `; ${have} of ${all} apartments have an interior` : ""}`,
    (filled: number, empty: number, have: number | null, all: number, bad = 0) =>
      `${filled} eingesetzt${bad ? ` (${bad} mit einem Grundriss, der die Kriterien nicht erfüllt)` : ""}${empty ? `, ${empty} leer geblieben` : ""}${have !== null ? `; ${have} von ${all} Wohnungen haben einen Grundriss` : ""}`,
  ],
  apartmentsFilled: [
    (have: number, all: number, bad = 0) => `${have} of ${all} apartments filled${bad ? `, ${bad} of them ${bad === 1 ? "does" : "do"} not comply` : ""}`,
    (have: number, all: number, bad = 0) => `${have} von ${all} Wohnungen mit Grundriss${bad ? `, ${bad} davon ${plural(bad, "erfüllt", "erfüllen")} die Kriterien nicht` : ""}`,
  ],
  filledShort: [
    (have: number, all: number, bad = 0) => `${have} of ${all} filled${bad ? `, ${bad} ${bad === 1 ? "does" : "do"} not comply` : ""}`,
    (have: number, all: number, bad = 0) => `${have} von ${all} mit Grundriss${bad ? `, ${bad} ${plural(bad, "erfüllt", "erfüllen")} die Kriterien nicht` : ""}`,
  ],
  noInteriorChosen: ["no interior chosen", "kein Grundriss gewählt"],
  noneCompliesGroup: ["interiors of this shape exist, none complies", "Grundrisse dieses Zuschnitts vorhanden, keiner erfüllt die Kriterien"],
  placedNotInUse: ["placed by the fill, its design not in use now", "vom Durchlauf eingesetzt, der Entwurf wird derzeit nicht verwendet"],
  reasonWithFailing: [(reason: string, own: string) => `${reason}; failed most often: ${own}`, (reason: string, own: string) => `${reason}; am häufigsten nicht erfüllt: ${own}`],
  /** the run's line about stretched layouts, one sentence; null when it says nothing of them */
  stretched: [
    (placed: number, late: number, limit: number) => {
      const parts = [
        placed ? `${aptsEn(placed)} placed from stretched layouts` : null,
        late ? `stretched layouts not ready in time for ${aptsEn(late)}: filled from the archive only` : null,
        limit ? `the time limit for stretched layouts was reached for ${aptsEn(limit)}` : null,
      ].filter((x): x is string => x !== null);
      return parts.length ? `${upper(parts.join("; "))}.` : null;
    },
    (placed: number, late: number, limit: number) => {
      const parts = [
        placed ? `${aptsDe(placed)} aus angepassten (gestreckten) Grundrissen eingesetzt` : null,
        late ? `angepasste (gestreckte) Grundrisse lagen für ${aptsDe(late)} nicht rechtzeitig vor: allein aus dem Archiv berechnet` : null,
        limit ? `das Zeitlimit für angepasste (gestreckte) Grundrisse wurde für ${aptsDe(limit)} erreicht` : null,
      ].filter((x): x is string => x !== null);
      return parts.length ? `${upper(parts.join("; "))}.` : null;
    },
  ],

  // ---- the structure run in words -------------------------------------------------------------------------------------
  noRunYet: ["no run yet", "noch kein Durchlauf"],
  averageShort: [(avg: string, over: string) => `${avg} average, ${over}`, (avg: string, over: string) => `${avg} im Mittel, ${over}`],
  structureResult: [
    (peak: string | null, share: string | null) => [peak !== null ? `highest load ${peak}` : null, share !== null ? `${share} of the interior walls need not carry` : null].filter(Boolean).join(", ") || "done, but the run gave no numbers",
    (peak: string | null, share: string | null) => [peak !== null ? `höchste Ausnutzung ${peak}` : null, share !== null ? `${share} der Innenwände müssen nicht tragen` : null].filter(Boolean).join(", ") || "fertig, aber der Durchlauf lieferte keine Zahlen",
  ],

  // ---- a run of the Run button in words -----------------------------------------------------------------------------
  ended: [(step: string, words: string) => `done ${step}: ${words}`, (step: string, words: string) => `${step} fertig: ${words}`],
  skipped: [(step: string, words: string) => `${step} skipped: ${words}`, (step: string, words: string) => `${step} übersprungen: ${words}`],
  stepStopped: [(step: string, words: string) => `${step} stopped: ${words}`, (step: string, words: string) => `${step} angehalten: ${words}`],
  stoppedAt: [(step: string) => `Stopped at ${step}; you take over here.`, (step: string) => `Bei ${step} angehalten; ab hier übernehmen Sie.`],
  starting: ["starting", "startet"],
  runningWord: ["running", "läuft"],
  stepNow: [(step: string, now: string) => `${step}: ${now}`, (step: string, now: string) => `${step}: ${now}`],
  stepWaits: [(step: string) => `${step} waits`, (step: string) => `${step} wartet`],
  runTo: [(step: string, parts: string) => `To ${step}. ${parts}`, (step: string, parts: string) => `Bis ${step}. ${parts}`],
  arrivedAt: [(step: string, parts: string) => `Arrived at ${step}. ${parts}`, (step: string, parts: string) => `${step} erreicht. ${parts}`],
  goesOnServer: [
    (fill: boolean) => ` The ${fill ? "fill" : "structure run"} goes on to its end on the server, which cannot stop it; the step after it was not started.`,
    (fill: boolean) => ` Der ${fill ? "Durchlauf" : "Tragwerksdurchlauf"} läuft auf dem Server bis zum Ende weiter, der ihn nicht anhalten kann; der Schritt danach wurde nicht gestartet.`,
  ],
  runsOnServer: [
    (fill: boolean) => `The ${fill ? "fill" : "structure run"} runs on the server, which cannot stop it; it ends by itself`,
    (fill: boolean) => `Der ${fill ? "Durchlauf" : "Tragwerksdurchlauf"} läuft auf dem Server, der ihn nicht anhalten kann; er endet von selbst`,
  ],
  stillOnServer: [(stopped: string, running: string) => `${stopped} Still running on the server: ${running}`, (stopped: string, running: string) => `${stopped} Läuft noch auf dem Server: ${running}`],
  madeStays: ["what was made stays", "das Erstellte bleibt erhalten"],
  endsOnServer: [(fill: boolean) => `the ${fill ? "fill" : "structure run"} ends on the server`, (fill: boolean) => `der ${fill ? "Durchlauf" : "Tragwerksdurchlauf"} endet auf dem Server`],
  noAnswerInTime: ["no answer in time", "keine rechtzeitige Antwort"],
  limit: [
    (what: string, ms: number) => `the server did not answer ${what} in ${ms >= 60000 ? `${Math.round(ms / 60000)} min` : `${Math.round(ms / 1000)} s`}; Run tries again`,
    (what: string, ms: number) => `der Server hat ${what} nicht innerhalb von ${ms >= 60000 ? `${Math.round(ms / 60000)} min` : `${Math.round(ms / 1000)} s`} beantwortet; „Berechnen“ versucht es erneut`,
  ],
  /** what a call asks for, as `limit` names it (German: in the accusative) */
  askChoice: ["the choice of the floor plan", "die Wahl des Geschossgrundrisses"],
  askFill: ["the start of the fill", "den Start des Durchlaufs"],
  askStructure: ["the start of the structure run", "den Start des Tragwerksdurchlaufs"],
  chooseInList: [(made: string) => `${made}; choose one in the list`, (made: string) => `${made}; einen in der Liste wählen`],
  madeAnd: [(made: string, taken: string) => `${made}; ${taken}`, (made: string, taken: string) => `${made}; ${taken}`],
  fillDidNotStart: ["the fill did not start", "der Durchlauf wurde nicht gestartet"],
  fillNoReason: ["the fill stopped without a reason", "der Durchlauf wurde ohne Angabe eines Grundes abgebrochen"],
  structureDidNotStart: ["the structure run did not start", "der Tragwerksdurchlauf wurde nicht gestartet"],
  structureNoReason: ["the structure run stopped without a reason", "der Tragwerksdurchlauf wurde ohne Angabe eines Grundes abgebrochen"],
  // Floor takes the first floor plan (ui/App.tsx)
  noOption: ["the generator gave no option to take", "der Generator hat keinen Geschossgrundriss geliefert"],
  noneKeepsLocked: [
    (n: number, missing: string[]) => `none of the ${n} floor plans keeps the locked apartments (${missing.join(", ")} would be cut): unlock them, or keep the floor plan in use`,
    (n: number, missing: string[]) => `keiner der ${n} Geschossgrundrisse erhält die gesperrten Wohnungen (${missing.join(", ")} ${missing.length === 1 ? "würde" : "würden"} durchschnitten): Sperren aufheben oder den verwendeten Geschossgrundriss behalten`,
  ],
  takenFirst: [
    (id: string, key: string, of: number, decided: string | null) => `${id} (${key}) in use, the first of ${floorPlansEn(of)}${decided ? `, ${decided}` : ""}`,
    (id: string, key: string, of: number, decided: string | null) => `${id} (${key}) verwendet, der erste von ${n0(of, "de")} ${plural(of, "Geschossgrundriss", "Geschossgrundrissen")}${decided ? `, ${decided}` : ""}`,
  ],
  notTaken: [(key: string) => `${key} could not be taken`, (key: string) => `${key} ließ sich nicht übernehmen`],
  // what each step holds, in the step bar (ui/App.tsx)
  floorLine: [
    (id: string, byRun: boolean, of: number) => `${id} · ${byRun ? `first of ${of ? floorPlansEn(of) : "the kept"}` : "chosen by you"}`,
    (id: string, byRun: boolean, of: number) => `${id} · ${byRun ? (of ? `erster von ${n0(of, "de")} ${plural(of, "Geschossgrundriss", "Geschossgrundrissen")}` : "erster der behaltenen") : "von Ihnen gewählt"}`,
  ],
  placedLine: [
    (have: number, all: number, bad = 0) => `${have} of ${all} placed${bad ? `, ${bad} ${bad === 1 ? "does" : "do"} not comply` : ""}`,
    (have: number, all: number, bad = 0) => `${have} von ${all} eingesetzt${bad ? `, ${bad} ${plural(bad, "erfüllt", "erfüllen")} die Kriterien nicht` : ""}`,
  ],
  piecesOutLine: [(out: number, all: number) => `${out} of ${all} pieces out`, (out: number, all: number) => `${out} von ${all} Wandabschnitten entfallen`],
  wallOutLine: [(m: number) => `${num(m, 2, "en")} m of wall out`, (m: number) => `${num(m, 2, "de")} m Wand entfallen`],

  // ---- the stages of a run ------------------------------------------------------------------------------------------
  generating: [(stage: string, pct: string) => `generating the floor plans: ${stage} ${pct}`, (stage: string, pct: string) => `Geschossgrundrisse werden generiert: ${stage} ${pct}`],
  /** the generator's stage before it reports one */
  genStarting: ["Starting", "Start"],
  takingBest: [(why: string) => `taking the best: ${why}`, (why: string) => `der beste wird übernommen: ${why}`],
  selectingBest: [(why: string) => `selecting the best: ${why}`, (why: string) => `der beste wird ausgewählt: ${why}`],
  scoringQuick: [
    (n: number) => `scoring the ${n} ${plural(n, "floor plan", "floor plans")}: furnishable and shape`,
    (n: number) => `${n} ${plural(n, "Geschossgrundriss wird", "Geschossgrundrisse werden")} bewertet: Möblierbarkeit und Zuschnitt`,
  ],
  structureScores: [
    (done: number, of: number, certain: boolean) => `structure scores: ${n0(done, "en")} of ${n0(of, "en")}${certain ? ", the first is certain" : ""}`,
    (done: number, of: number, certain: boolean) => `Tragwerksbewertungen: ${n0(done, "de")} von ${n0(of, "de")}${certain ? ", der erste steht fest" : ""}`,
  ],
  // the words of Floor running now, as the run reads them from the page's state (ui/App.tsx `genWords`): the
  // generator's own stage words come as its worker writes them (English)
  genNow: [(stage: string | null | undefined, percent: number) => `${stage ?? "Generating"} ${percent} %`, (stage: string | null | undefined, percent: number) => `${stage ?? "Wird generiert"} ${percent} %`],
  rankingNow: [
    (n: number, structure: boolean) => `ranking the ${n} options${structure ? " (the structure scores)" : ""}`,
    (n: number, structure: boolean) => `${n} Varianten werden nach Rang geordnet${structure ? " (die Tragwerksbewertungen)" : ""}`,
  ],
  takingFirstOption: ["taking the first option", "die erste Variante wird übernommen"],
  allScored: [(n: number) => `all ${n0(n, "en")} scored: taking the first`, (n: number) => `alle ${n0(n, "de")} bewertet: der erste wird übernommen`],
  search: [searchEn, searchDe],
  readyStored: [(seconds: number) => `stored, read in ${num(seconds, 1, "en")} s`, (seconds: number) => `gespeichert, in ${num(seconds, 1, "de")} s gelesen`],
  readyComputed: [(seconds: number) => `checked now in ${num(seconds, 1, "en")} s, kept for the next run`, (seconds: number) => `jetzt in ${num(seconds, 1, "de")} s geprüft, für den nächsten Durchlauf behalten`],
  archiveReady: [
    (comply: number, total: number, how: string) => `archive ready for this brief: ${n0(comply, "en")} of ${n0(total, "en")} comply (${how})`,
    (comply: number, total: number, how: string) => `Archiv für diese Vorgaben bereit: ${n0(comply, "de")} von ${n0(total, "de")} erfüllen die Kriterien (${how})`,
  ],
  readingReadiness: ["reading the archive's readiness", "Stand des Archivs wird gelesen"],
  checkingInteriors: ["checking interiors", "Grundrisse werden geprüft"],
  loadingModel: ["loading the structural model", "Tragwerksmodell wird geladen"],
  shaftsInBuilding: [(n: number) => ` · ${shaftsEn(n)} in the building`, (n: number) => ` · ${shaftsDe(n)} im Gebäude`],
  engineChooses: ["the engine chooses the interiors", "das Verfahren wählt die Grundrisse"],
  placingLayouts: ["placing the apartment layouts", "die Grundrisse werden eingesetzt"],
  loadEverySpot: ["the load of every spot with every wall in place", "die Last an jeder Stelle mit allen Wänden"],
  designingTail: [
    (apts: readonly string[]) => `${apts.length <= 3 ? apts.join(", ") : `${apts.length} apartments`} ${apts.length === 1 ? "is" : "are"} being designed by an agent; once a design is put in use, the steps after it are out of date and run on your press`,
    (apts: readonly string[]) => `${apts.length <= 3 ? list([...apts], "de") : `${apts.length} Wohnungen`} ${apts.length === 1 ? "wird" : "werden"} von einem Agenten entworfen; sobald ein Entwurf verwendet wird, sind die Schritte danach veraltet und werden auf Ihren Klick berechnet`,
  ],
  withTail: [(title: string, tail: string) => `${title}. ${tail}`, (title: string, tail: string) => `${title}. ${tail}`],

  // ---- Floor's scoring on the plan ----------------------------------------------------------------------------------
  scoredShape: [(a: number, of: number) => `shape ${a} of ${of}`, (a: number, of: number) => `Zuschnitt ${a} von ${of}`],
  scoredFurnishable: [(a: number, of: number) => `furnishable ${a} of ${of}`, (a: number, of: number) => `Möblierbarkeit ${a} von ${of}`],
  scoredWorkedOut: [(a: number, of: number) => `worked out ${a} of ${of}`, (a: number, of: number) => `aufgeteilt ${a} von ${of}`],
  scoredStructure: [(a: number, of: number) => `structure ${a} of ${of}`, (a: number, of: number) => `Tragwerk ${a} von ${of}`],
  scoredAll: [(a: number, of: number) => `scored ${a} of ${of}`, (a: number, of: number) => `bewertet ${a} von ${of}`],
  tag: [(key: string, count: string) => `${key} · ${count}`, (key: string, count: string) => `${key} · ${count}`],
  tagBest: [(key: string, of: number, why: string) => `${key} · the best of ${of}${why ? ` · ${why}` : ""}`, (key: string, of: number, why: string) => `${key} · der beste von ${of}${why ? ` · ${why}` : ""}`],
  bestPoints: [(key: string, points: number) => `${key}: ${num(points, 1, "en")} points`, (key: string, points: number) => `${key}: ${num(points, 1, "de")} Punkte`],
  bestFirst: [(key: string) => `${key}: the first of the rank`, (key: string) => `${key}: der erste der Rangfolge`],
  bestEqual: [(second: string) => `, equal with ${second}: the generator's own score breaks the tie`, (second: string) => `, gleichauf mit ${second}: die eigene Bewertung des Generators entscheidet`],
  bestNext: [(second: string, points: number) => `, next ${second} ${num(points, 1, "en")}`, (second: string, points: number) => `, danach ${second} ${num(points, 1, "de")}`],
  bitFurnishable: [(yes: number, of: number, maybe: number) => `furnishable ${yes} of ${of}${maybe ? ` and ${maybe} maybe` : ""}`, (yes: number, of: number, maybe: number) => `möblierbar ${yes} von ${of}${maybe ? ` und ${maybe} bedingt` : ""}`],
  bitShape: [(v: string) => `shape ${v}`, (v: string) => `Zuschnitt ${v}`],
  bitStructure: [(v: string) => `structure ${v}`, (v: string) => `Tragwerk ${v}`],
  liveWaitStretched: [
    (n: number) => `scoring: ${n} of ${n} scored on the archive, waiting for the stretched layouts' count`,
    (n: number) => `Bewertung: ${n} von ${n} mit dem Archiv bewertet, die Zahl der angepassten (gestreckten) Grundrisse steht noch aus`,
  ],
  liveQueueing: [(n: number) => `scoring: ${n} of ${n} scored, queueing the structure runs`, (n: number) => `Bewertung: ${n} von ${n} bewertet, Tragwerksdurchläufe werden eingereiht`],
  liveShape: [(a: number, n: number) => `scoring the shape: ${a} of ${n}`, (a: number, n: number) => `Zuschnitt wird bewertet: ${a} von ${n}`],
  liveFurnishable: [(a: number, n: number) => `scoring furnishable on the archive: ${a} of ${n}`, (a: number, n: number) => `Möblierbarkeit wird mit dem Archiv bewertet: ${a} von ${n}`],
  liveBriefs: [(a: number, n: number) => `scoring the floor plans: ${a} of ${n} worked out into apartments`, (a: number, n: number) => `Geschossgrundrisse werden bewertet: ${a} von ${n} in Wohnungen aufgeteilt`],

  // ---- the run played on the plan -----------------------------------------------------------------------------------
  engineStarts: ["the engine starts placing interiors", "das Verfahren beginnt, Grundrisse einzusetzen"],
  placingOf: [(n: number, of: number, apartment: string | null) => `placing ${n} of ${of}${apartment ? ` (${apartment})` : ""}`, (n: number, of: number, apartment: string | null) => `Grundriss ${n} von ${of} wird eingesetzt${apartment ? ` (${apartment})` : ""}`],
  /** `secondPass` begins the line, so a stage is told by it in either language (studio/runStage.ts) */
  secondPass: ["second pass", "zweiter Durchlauf"],
  secondPassLine: [
    (at: [string, string] | null, who: string) => `second pass${at ? `, apartment ${at[0]} of ${at[1]}` : ""}: ${who} gets another interior`,
    (at: [string, string] | null, who: string) => `zweiter Durchlauf${at ? `, Wohnung ${at[0]} von ${at[1]}` : ""}: ${who} erhält einen anderen Grundriss`,
  ],
  checkedOf: [(a: number, of: number) => ` (${a} of ${of} checked)`, (a: number, of: number) => ` (${a} von ${of} geprüft)`],
  /** the three lines of the walls taken out each begin with their own words, so the stage is told by them */
  piecesOutHead: ["pieces out", "Wandabschnitte entfallen"],
  wallsOutHead: ["walls out", "Wände entfallen"],
  wallsTakenOut: ["walls taken out", "Wände herausgenommen"],
  piecesOut: [(out: number, pieces: number | null, checked: string) => `pieces out: ${out}${pieces !== null ? ` of ${pieces}` : ""}${checked}`, (out: number, pieces: number | null, checked: string) => `Wandabschnitte entfallen: ${out}${pieces !== null ? ` von ${pieces}` : ""}${checked}`],
  wallsOut: [(a: number, b: number, checked: string) => `walls out: ${num(a, 1, "en")} of ${num(b, 1, "en")} m${checked}`, (a: number, b: number, checked: string) => `Wände entfallen: ${num(a, 1, "de")} von ${num(b, 1, "de")} m${checked}`],
  wallsTakenOutLine: [(checked: string) => `walls taken out${checked}`, (checked: string) => `Wände herausgenommen${checked}`],

  // ---- Floor's candidates -------------------------------------------------------------------------------------------
  keptPlans: [floorPlansEn, floorPlansDe],
  keptTip: [
    (r: Report) => {
      const dropped = [r.nearCopies > 0 ? `${n0(r.nearCopies, "en")} as near copies of a better one` : null, r.overCap > 0 ? `${n0(r.overCap, "en")} over its limit` : null].filter(Boolean);
      const tip = [`The generator made ${floorPlansEn(r.generated)} and kept ${n0(r.kept, "en")}`, ...(dropped.length ? [`dropped ${dropped.join(" and ")}`] : [])].join("; ");
      return r.unclean > 0 ? `${tip}. ${n0(r.unclean, "en")} of the kept still show a shape defect.` : `${tip}.`;
    },
    (r: Report) => {
      const dropped = [r.nearCopies > 0 ? `${n0(r.nearCopies, "de")} als nahe Kopien eines besseren` : null, r.overCap > 0 ? `${n0(r.overCap, "de")} über seiner Obergrenze` : null].filter(Boolean);
      const tip = [`Der Generator hat ${floorPlansDe(r.generated)} erstellt und ${n0(r.kept, "de")} behalten`, ...(dropped.length ? [`verworfen: ${dropped.join(" und ")}`] : [])].join("; ");
      return r.unclean > 0 ? `${tip}. ${n0(r.unclean, "de")} der behaltenen ${r.unclean === 1 ? "zeigt" : "zeigen"} noch einen Mangel im Zuschnitt.` : `${tip}.`;
    },
  ],
  trialWaiting: ["waiting for the first candidate", "wartet auf den ersten Kandidaten"],
  trialWaitingFloor: [(floor: number) => `Floor ${floor} · waiting for its first candidate`, (floor: number) => `Geschoss ${floor} · wartet auf den ersten Kandidaten`],
  trialTag: [
    (floor: number | null, after: boolean, n: number, method: string, fitted: number, wanted: number) => `${floor === null ? "Every floor" : `Floor ${floor}`} · ${after ? "last " : ""}candidate ${n0(n, "en")} · ${method} · ${fitted} of ${wanted} apartments`,
    (floor: number | null, after: boolean, n: number, method: string, fitted: number, wanted: number) => `${floor === null ? "Alle Geschosse" : `Geschoss ${floor}`} · ${after ? "letzter " : ""}Kandidat ${n0(n, "de")} · ${method} · ${fitted} von ${wanted} Wohnungen`,
  ],
});
