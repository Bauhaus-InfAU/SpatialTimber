// The frame's texts, English and German: the header's project button and its menu, the project dialog, the step bar
// (the Brief button, the three steps and their states), the Run button with its estimate and status, and the notes
// the frame shows (a project started, a building saved or not, the server not answering). See common.ts for how the
// texts of the page are laid out.
//
// The step names follow ui's glossary by id (Floor, Apartments, Walls: Geschoss, Wohnungen, Wände; the Brief:
// Vorgaben). A line that another part of the page words (what a step holds, a run's stage, a failure's reason) comes
// in as a value and stays in the language that part wrote it in.
import { list, num, plural, texts } from "@spatialtimber/ui/lang";

type StepId = "floor" | "apartments" | "walls";
type SectionId = "building" | "outline" | "grid" | "cores" | "supports";
type SourceId = "archive" | "stretched" | "project" | "generated";
type ViewId = "plan" | "3d" | "variants" | "report";

const STEP_EN: Record<StepId, string> = { floor: "Floor", apartments: "Apartments", walls: "Walls" };
const STEP_DE: Record<StepId, string> = { floor: "Geschoss", apartments: "Wohnungen", walls: "Wände" };
// the Building tab's sections: as a name, and in a sentence (German: what is missing, and what a run needs)
const SECTION_EN: Record<SectionId, string> = { building: "Site", outline: "Outline", grid: "Grid", cores: "Cores", supports: "Supports" };
const SECTION_DE: Record<SectionId, string> = { building: "Grundstück", outline: "Umriss", grid: "Raster", cores: "Kerne", supports: "Auflager" };
const THE_EN: Record<SectionId, string> = { building: "the site", outline: "the outline", grid: "the grid", cores: "the cores", supports: "the supports" };
const NOM_DE: Record<SectionId, string> = { building: "das Grundstück", outline: "der Umriss", grid: "das Raster", cores: "die Kerne", supports: "die Auflager" };
const ACC_DE: Record<SectionId, string> = { building: "das Grundstück", outline: "den Umriss", grid: "das Raster", cores: "die Kerne", supports: "die Auflager" };
const SMALLER_DE: Record<SectionId, string> = { building: "ein kleineres Grundstück", outline: "ein kleinerer Umriss", grid: "ein kleineres Raster", cores: "kleinere Kerne", supports: "weniger Auflager" };
const SOURCE_EN: Record<SourceId, [string, string]> = {
  archive: ["Archive as drawn", "mirrored ones included"],
  stretched: ["Archive stretched to the outline", "tops up an apartment with fewer than 3 as drawn"],
  project: ["This project's designs", "by hand or by an agent"],
  generated: ["Layout generator", "before a layout that does not comply; without the tick only where an apartment would stay empty"],
};
const SOURCE_DE: Record<SourceId, [string, string]> = {
  archive: ["Archiv wie gezeichnet", "auch gespiegelte"],
  stretched: ["Archiv, an den Umriss angepasst", "ergänzt eine Wohnung mit weniger als 3 wie gezeichnet"],
  project: ["Entwürfe dieses Projekts", "von Hand oder von einem Agenten"],
  generated: ["Layout Generator", "vor einem Grundriss, der die Kriterien nicht erfüllt; ohne Haken nur, wo eine Wohnung sonst leer bliebe"],
};
const VIEW_EN: Record<ViewId, string> = { plan: "Plan", "3d": "3D", variants: "Variants", report: "Report" };
const VIEW_DE: Record<ViewId, string> = { plan: "Grundriss", "3d": "3D", variants: "Variantenbaum", report: "Bericht" };

const dec = (x: number) => (Number.isInteger(x) ? 0 : 1);

export const FRAME = texts({
  // ---- names by id ----------------------------------------------------------------------------------------------
  stepName: [(id: StepId) => STEP_EN[id], (id: StepId) => STEP_DE[id]],
  sectionName: [(id: SectionId) => SECTION_EN[id], (id: SectionId) => SECTION_DE[id]],
  sourceName: [(id: SourceId) => SOURCE_EN[id][0], (id: SourceId) => SOURCE_DE[id][0]],
  sourceLine: [(id: SourceId) => SOURCE_EN[id][1], (id: SourceId) => SOURCE_DE[id][1]],
  viewName: [(id: ViewId) => VIEW_EN[id], (id: ViewId) => VIEW_DE[id]],
  tabBuilding: ["Building", "Gebäude"],
  tabProgramme: ["Programme", "Programm"],

  // ---- the header: the project button and its menu ----------------------------------------------------------------
  projectTitle: [(name: string | null, folder: string) => `${name ?? "This project"}: ${folder}`, (name: string | null, folder: string) => `${name ?? "Dieses Projekt"}: ${folder}`],
  projectTitleNone: ["Start a new project or open one", "Neues Projekt beginnen oder eines öffnen"],
  noProject: ["no project open", "kein Projekt geöffnet"],
  projectMenu: ["Project", "Projekt"],
  newProject: ["New project", "Neues Projekt"],
  newProjectTitle: ["Start a new project", "Neues Projekt beginnen"],
  openProjectItem: ["Open a project…", "Projekt öffnen …"],
  openProjectTitle: ["Open a project", "Projekt öffnen"],
  projectFolderOf: ["This project's folder", "Ordner dieses Projekts"],
  selectAndCopy: ["Select and copy", "Markieren und kopieren"],
  startedOver: ["Started over", "Zurückgesetzt"],
  startOverAsk: [
    "This project closes and stays saved in its folder; the studio goes back to its start and the undo history is cleared.",
    "Dieses Projekt wird geschlossen und bleibt in seinem Ordner gespeichert; das Studio kehrt zum Anfang zurück und der Rückgängig-Verlauf wird geleert.",
  ],
  /** the same question for a project with a kept start (the server's `start_state`): it becomes empty again */
  startOverEmptyAsk: [
    "This project becomes empty again, ready for a new Run; the design made here stays saved on this computer.",
    "Dieses Projekt wird wieder leer und ist bereit für einen neuen Durchlauf; der bisherige Entwurf bleibt auf diesem Computer gespeichert.",
  ],
  startOverFailed: [(why: string) => `The project could not be made empty again: ${why}`, (why: string) => `Das Projekt konnte nicht geleert werden: ${why}`],
  startOverNotSaved: [
    "The building was not saved, so the studio did not start over; try again",
    "Das Gebäude wurde nicht gespeichert, deshalb hat das Studio nicht neu begonnen; bitte erneut versuchen",
  ],

  // ---- a change of the building while apartments are locked (ui/LocksDialog.tsx) -------------------------------------
  locksAsk: ["This change removes the locks", "Diese Änderung hebt die Sperren auf"],
  /** `n` apartments that are locked, whole or with one of their rooms */
  locksAskWhy: [
    (n: number) => `${n === 1 ? "A lock is set in 1 apartment" : `Locks are set in ${n} apartments`}. A changed building gets a new floor plan, and the locks do not apply there. The design as it is now stays in Variants, with its locks.`,
    (n: number) => `${n === 1 ? "In 1 Wohnung ist eine Sperre gesetzt" : `In ${n} Wohnungen sind Sperren gesetzt`}. Ein geändertes Gebäude erhält einen neuen Geschossgrundriss, für den die Sperren nicht gelten. Der jetzige Entwurf bleibt mit seinen Sperren im Variantenbaum erhalten.`,
  ],
  locksKeep: ["Keep the locks", "Sperren behalten"],
  locksGo: ["Change the building", "Gebäude ändern"],

  // ---- the project dialog ---------------------------------------------------------------------------------------
  dialogOpen: ["Open project", "Projekt öffnen"],
  dialogNewLead: [
    (knowledge: string, tasks: string) => `A project holds the building, its subdivisions, its ${knowledge}, the conversation and the ${tasks.toLowerCase()}. The server saves every step.`,
    // the German names the two parts as the glossary does; the names set for the English page are not German words
    (_knowledge: string, _tasks: string) => "Ein Projekt enthält das Gebäude, seine Aufteilungen, die Entwurfsvorgaben, das Gespräch und die Aufträge. Der Server speichert jeden Schritt.",
  ],
  dialogOpenLead: ["Open a project of the new studio.", "Ein Projekt des neuen Studios öffnen."],
  projectName: ["Project name", "Projektname"],
  projectNameExample: ["for example Haus A Weimar", "zum Beispiel Haus A Weimar"],
  projectFolder: ["Project folder", "Projektordner"],
  projectFolderHelp: [
    "A name in the projects folder, or a full path outside this repository; a new or empty folder.",
    "Ein Name im Projektordner oder ein vollständiger Pfad außerhalb dieses Repositorys; ein neuer oder leerer Ordner.",
  ],
  fromOld: ["start from a project of the current studio", "von einem Projekt des bisherigen Studios ausgehen"],
  fromOldLabel: ["Project of the current studio", "Projekt des bisherigen Studios"],
  fromOldPlaceholder: ["its folder", "dessen Ordner"],
  fromOldHelp: [
    (knowledge: string) => `Its building and chosen subdivision start this project; the ${knowledge} starts from the master copy. The old project is only read.`,
    (_knowledge: string) => "Sein Gebäude und die gewählte Aufteilung bilden den Anfang dieses Projekts; die Entwurfsvorgaben beginnen mit der Vorlage. Das alte Projekt wird nur gelesen.",
  ],
  noProjectYet: ["No project in the projects folder yet.", "Noch kein Projekt im Projektordner."],
  subdivisionsCount: [(n: number) => `${n} subdivision${n === 1 ? "" : "s"} · `, (n: number) => `${n} ${plural(n, "Aufteilung", "Aufteilungen")} · `],
  startProject: ["Start the project", "Projekt beginnen"],

  // ---- the step bar: the Brief button ---------------------------------------------------------------------------
  brief: ["Brief", "Vorgaben"],
  briefAria: [
    (line: string, changed: string | null) => `Brief: ${line}${changed ? `, building ${changed} changed` : ""}`,
    (line: string, changed: string | null) => `Vorgaben: ${line}${changed ? `, Gebäude ${changed} geändert` : ""}`,
  ],
  briefReady: ["ready", "vollständig"],
  briefMissing: [(n: number) => `${n} missing`, (n: number) => (n === 1 ? "1 fehlt" : `${n} fehlen`)],
  briefTitle: [
    (ready: boolean, missing: string[], count: number, changed: { version: string; from: string } | null) =>
      `${ready ? "The brief is ready: every Building section is set and the programme is valid." : `The brief is not ready: ${list(missing, "en")} ${count === 1 ? "is" : "are"} missing.`}${changed ? ` Building ${changed.version} is changed from ${changed.from}; the design does not use it until Floor runs again.` : ""} Click: open the brief on its Building tab.`,
    (ready: boolean, missing: string[], count: number, changed: { version: string; from: string } | null) =>
      `${ready ? "Die Vorgaben sind vollständig: Alle Abschnitte des Gebäudes sind festgelegt und das Programm ist gültig." : `Die Vorgaben sind unvollständig: Es ${count === 1 ? "fehlt" : "fehlen"} ${list(missing, "de")}.`}${changed ? ` Gebäude ${changed.version} wurde gegenüber ${changed.from} geändert; der Entwurf verwendet es erst, wenn Geschoss erneut berechnet wird.` : ""} Klick: Vorgaben im Abschnitt Gebäude öffnen.`,
  ],
  /** a section that is missing, as the Brief button's title lists it */
  sectionMissing: [(id: SectionId) => THE_EN[id], (id: SectionId) => NOM_DE[id]],
  /** a section drawn but refused (an outline too large): "a smaller outline (why)" */
  sectionSmaller: [(id: SectionId, why: string) => `a smaller ${SECTION_EN[id].toLowerCase()} (${why})`, (id: SectionId, why: string) => `${SMALLER_DE[id]} (${why})`],
  programmeMissing: ["a valid programme", "ein gültiges Programm"],
  /** what a run still needs: "needs the outline and the supports" */
  needsSections: [(ids: SectionId[]) => `needs ${list(ids.map((id) => THE_EN[id]), "en")}`, (ids: SectionId[]) => `braucht ${list(ids.map((id) => ACC_DE[id]), "de")}`],
  needsProgramme: ["needs a valid programme", "braucht ein gültiges Programm"],
  needsTitle: [(words: string, tab: string) => `${words}: Brief, ${tab}`, (words: string, tab: string) => `${words}: Vorgaben, ${tab}`],

  // ---- the step bar: the three steps ------------------------------------------------------------------------------
  stepsAria: ["Floor, Apartments and Walls: a click opens a step's settings", "Geschoss, Wohnungen und Wände: Ein Klick öffnet die Einstellungen eines Schritts"],
  stepTitle: [(name: string, line: string) => `${name}: ${line}. Click: its settings (a click never runs)`, (name: string, line: string) => `${name}: ${line}. Klick: Einstellungen (ein Klick startet nie eine Berechnung)`],
  locked: [(n: number) => `${n} locked`, (n: number) => `${n} gesperrt`],
  viewsAria: ["What the canvas shows", "Was die Zeichenfläche zeigt"],
  stateStarting: ["starting", "startet"],
  stateWaits: [(step: string) => `waits for ${step}`, (step: string) => `wartet auf ${step}`],
  stateFailed: [(why: string) => `failed: ${why}; Run tries again`, (why: string) => `fehlgeschlagen: ${why}; „Berechnen“ versucht es erneut`],
  stateStopped: [(why: string) => `stopped: ${why}; Run goes on`, (why: string) => `angehalten: ${why}; „Berechnen“ setzt fort`],
  stateReading: ["reading the project", "Projekt wird gelesen"],
  statePlacedReading: ["reading the placed interiors", "eingesetzte Grundrisse werden gelesen"],
  stateSkipped: [(why: string) => `skipped: ${why}`, (why: string) => `übersprungen: ${why}`],
  noFloorPlan: ["no floor plan", "kein Geschossgrundriss"],
  stateStale: [(reasons: string[]) => `out of date: ${reasons.join("; ")}`, (reasons: string[]) => `veraltet: ${reasons.join("; ")}`],
  stateNone: ["not made yet", "noch nicht erstellt"],
  stateGaps: [
    (have: number, all: number, empty: number, bad = 0) => `${have} of ${all} placed${bad ? `, ${bad} ${bad === 1 ? "does" : "do"} not comply · ${empty} empty` : ` · ${empty} ${plural(empty, "apartment", "apartments")} without an archive interior`}`,
    (have: number, all: number, empty: number, bad = 0) => `${have} von ${all} eingesetzt${bad ? `, ${bad} ${plural(bad, "erfüllt", "erfüllen")} die Kriterien nicht · ${empty} leer` : ` · ${empty} ${plural(empty, "Wohnung", "Wohnungen")} ohne Grundriss aus dem Archiv`}`,
  ],
  stateDone: ["done", "fertig"],
  withNote: [(line: string, note: string) => `${line} · ${note}`, (line: string, note: string) => `${line} · ${note}`],
  designing: [
    (apts: readonly string[]) => (apts.length <= 3 ? `${apts.join(", ")} being designed` : `${apts.length} apartments being designed`),
    (apts: readonly string[]) => (apts.length <= 3 ? `${apts.join(", ")} ${apts.length === 1 ? "wird" : "werden"} entworfen` : `${apts.length} Wohnungen werden entworfen`),
  ],
  /** "a, b, c and 2 more" */
  namesMore: [
    (xs: readonly string[], max: number) => (xs.length <= max ? xs.join(", ") : `${xs.slice(0, max).join(", ")} and ${xs.length - max} more`),
    (xs: readonly string[], max: number) => (xs.length <= max ? xs.join(", ") : `${xs.slice(0, max).join(", ")} und ${xs.length - max} weitere`),
  ],

  // ---- why a step is out of date --------------------------------------------------------------------------------
  whyMix: ["the brief's mix changed", "der Wohnungsmix der Vorgaben wurde geändert"],
  whyBuilding: [(version: string | null | undefined) => `the building changed${version ? ` (${version})` : ""}`, (version: string | null | undefined) => `das Gebäude wurde geändert${version ? ` (${version})` : ""}`],
  whySettings: ["its settings changed", "die Einstellungen wurden geändert"],
  whyCriteria: ["the criteria changed", "die Kriterien wurden geändert"],
  whyCriteriaCount: [
    (comply: number, total: number) => `the criteria changed (${num(comply, 0, "en")} of ${num(total, 0, "en")} archive interiors comply)`,
    (comply: number, total: number) => `Kriterien geändert (Archiv: bei ${num(comply, 0, "de")} von ${num(total, 0, "de")} erfüllt)`,
  ],
  whyOtherFloorPlan: ["another floor plan", "ein anderer Geschossgrundriss"],
  whyOutlines: ["the outlines moved", "die Umrisse wurden verschoben"],
  whyMissing: [(n: number) => `${n} missing`, (n: number) => (n === 1 ? "1 fehlt" : `${n} fehlen`)],
  whyOneInterior: [(apartment: string) => `${apartment} changed`, (apartment: string) => `${apartment} geändert`],
  whyInteriors: [(n: number) => `${n} ${plural(n, "interior", "interiors")} changed`, (n: number) => `${n} ${plural(n, "Grundriss", "Grundrisse")} geändert`],
  whyInteriorsAny: ["the interiors changed", "die Grundrisse wurden geändert"],
  whyTolerance: ["its tolerance changed", "die Toleranz wurde geändert"],
  whySupports: ["the supports changed", "die Auflager wurden geändert"],

  // ---- the Run button: its words, estimate and status -------------------------------------------------------------
  timeSeconds: [(a: number, b: number) => `about ${a} to ${b} s`, (a: number, b: number) => `etwa ${a} bis ${b} s`],
  timeMinutes: [(a: number, b: number) => `about ${num(a, dec(a), "en")} to ${num(b, dec(b), "en")} minutes`, (a: number, b: number) => `etwa ${num(a, dec(a), "de")} bis ${num(b, dec(b), "de")} Minuten`],
  runSteps: [(n: number) => `Run ${n} ${plural(n, "step", "steps")}`, (n: number) => `${n} ${plural(n, "Schritt", "Schritte")} berechnen`],
  runAgainFrom: [(step: string) => `Run again from ${step}`, (step: string) => `Ab ${step} neu berechnen`],
  runAgainTitle: [
    (names: string, n: number) => `Runs ${names} again in order, though ${n === 1 ? "it is" : "they are"} current; locked apartments stay`,
    (names: string, n: number) => `Berechnet ${names} der Reihe nach neu, obwohl ${n === 1 ? "der Schritt aktuell ist" : "die Schritte aktuell sind"}; gesperrte Wohnungen bleiben`,
  ],
  retryStep: [(step: string) => `Retry ${step}`, (step: string) => `${step} erneut versuchen`],
  retryTitle: [(names: string, why: string) => `Runs ${names} again: ${why}`, (names: string, why: string) => `Berechnet ${names} erneut: ${why}`],
  runTitle: [
    (names: string, stopAfter: string | null) => `Runs ${names} in order${stopAfter ? `, stops after ${stopAfter}` : ""}`,
    (names: string, stopAfter: string | null) => `Berechnet ${names} der Reihe nach${stopAfter ? `, hält nach ${stopAfter} an` : ""}`,
  ],
  runSub: [(names: string, time: string) => `${names} · ${time}`, (names: string, time: string) => `${names} · ${time}`],
  runningSub: [
    (step: string, at: number, of: number, elapsed: string | null) => `${step}, step ${at} of ${of}${elapsed ? ` · ${elapsed}` : ""}`,
    (step: string, at: number, of: number, elapsed: string | null) => `${step}, Schritt ${at} von ${of}${elapsed ? ` · ${elapsed}` : ""}`,
  ],
  stopTitle: ["Stop at the next safe point; what was made stays", "Am nächsten sicheren Punkt anhalten; das Erstellte bleibt erhalten"],
  running: ["Running", "Wird berechnet"],
  reading: ["Reading", "Wird gelesen"],
  readingSub: ["the project's state", "Stand des Projekts"],
  readingTitle: ["The studio reads the designs, the fill and the walls of the floor plan in use", "Das Studio liest die Entwürfe, den Durchlauf der Wohnungen und die Wände des verwendeten Geschossgrundrisses"],
  upToDate: ["Up to date", "Aktuell"],
  everyStepCurrent: ["every step is current", "alle Schritte sind aktuell"],
  upToDateSince: [(time: string) => `Up to date since ${time}`, (time: string) => `Aktuell seit ${time}`],
  upToDateTitle: ["Every step is current: a press does nothing", "Alle Schritte sind aktuell: Ein Klick bewirkt nichts"],
  doneIn: [(took: string) => `Done in ${took}`, (took: string) => `Fertig nach ${took}`],
  doneInWith: [(took: string, what: string) => `Done in ${took} · ${what}`, (took: string, what: string) => `Fertig nach ${took} · ${what}`],
  doneTitle: [
    (words: string) => (words ? `The run is done; every step is current: ${words}` : "The run is done; every step is current"),
    (words: string) => (words ? `Der Durchlauf ist abgeschlossen; alle Schritte sind aktuell: ${words}` : "Der Durchlauf ist abgeschlossen; alle Schritte sind aktuell"),
  ],
  blockedSub: [(needs: string) => `the building ${needs}`, (needs: string) => `das Gebäude ${needs}`],
  blockedTitle: [(needs: string) => `The building ${needs}: open the brief to set it`, (needs: string) => `Das Gebäude ${needs}: Vorgaben öffnen und ergänzen`],
  nextPress: ["What the next press runs", "Was der nächste Klick berechnet"],
  nextPressHint: ["For the next press only.", "Gilt nur für den nächsten Klick."],
  runToEnd: ["Run to the end", "Bis zum Ende berechnen"],
  stopAfter: [(step: string) => `Stop after ${step}`, (step: string) => `Nach ${step} anhalten`],
  stopsAfter: [(step: string) => ` Stops after ${step}.`, (step: string) => ` Hält nach ${step} an.`],

  // ---- what a press will do ---------------------------------------------------------------------------------------
  placeAll: [(all: number) => `will place all ${all} apartments`, (all: number) => `berechnet alle ${all} Wohnungen`],
  placeAllDetail: [(all: number) => `all ${all} apartments`, (all: number) => `alle ${all} Wohnungen`],
  placeUnlocked: ["will place the missing and every unlocked apartment", "berechnet die fehlenden und alle nicht gesperrten Wohnungen"],
  placeUnlockedDetail: [
    (n: number, all: number, locked: number) => `up to ${n} of ${all} apartments${locked ? `, ${locked} ${plural(locked, "locked one", "locked ones")} kept` : ""}`,
    (n: number, all: number, locked: number) => `bis zu ${n} von ${all} Wohnungen${locked ? `, ${locked} ${plural(locked, "gesperrte bleibt", "gesperrte bleiben")}` : ""}`,
  ],
  placeNothing: ["will place nothing new: no apartment is missing", "berechnet nichts Neues: Es fehlt keine Wohnung"],
  placeNothingDetail: ["no apartment missing", "keine Wohnung fehlt"],
  placeMissing: [(n: number) => `will place the ${n} ${plural(n, "missing apartment", "missing apartments")}`, (n: number) => (n === 1 ? "berechnet die eine fehlende Wohnung" : `berechnet die ${n} fehlenden Wohnungen`)],
  placeMissingDetail: [(n: number, all: number, names: string) => `${n} of ${all} apartments: ${names}`, (n: number, all: number, names: string) => `${n} von ${all} Wohnungen: ${names}`],
  placesAll: [(all: number) => `places all ${all} ${plural(all, "apartment", "apartments")}`, (all: number) => (all === 1 ? "berechnet die eine Wohnung" : `berechnet alle ${all} Wohnungen`)],
  redoes: [
    (n: number, locked: number) => `redoes ${n} ${plural(n, "apartment", "apartments")}, keeps ${locked} locked`,
    (n: number, locked: number) => `berechnet ${n} ${plural(n, "Wohnung", "Wohnungen")} neu, behält ${locked} gesperrte`,
  ],
  placesNothing: ["places nothing: no apartment is empty", "berechnet nichts: Keine Wohnung ist leer"],
  placesEmpty: [
    (n: number, names: string) => `places the ${n === 1 ? "1 empty apartment" : `${n} empty apartments`} (${names})`,
    (n: number, names: string) => `berechnet die ${n === 1 ? "eine leere Wohnung" : `${n} leeren Wohnungen`} (${names})`,
  ],
  previewNothing: ["Nothing to run: every step is up to date.", "Nichts zu berechnen: Alle Schritte sind aktuell."],
  previewApartments: [(detail: string) => `Apartments (${detail})`, (detail: string) => `Wohnungen (${detail})`],
  previewFloorKept: [(kept: number) => `Floor (takes the first of the ${kept} kept floor plans, no new Generate)`, (kept: number) => `Geschoss (nimmt den ersten der ${kept} behaltenen Geschossgrundrisse, ohne neues Generieren)`],
  previewFloorBest: ["Floor (takes the floor plan with the most points)", "Geschoss (nimmt den Geschossgrundriss mit den meisten Punkten)"],
  /** the whole line: the steps that run (in order), what stays, the time */
  preview: [
    (parts: string[], stay: string, time: string) => `Will run: ${parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")}, then ${parts[parts.length - 1]}`}.${stay} ${time.charAt(0).toUpperCase()}${time.slice(1)}.`,
    (parts: string[], stay: string, time: string) => `Berechnet wird: ${parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")}, dann ${parts[parts.length - 1]}`}.${stay} ${time.charAt(0).toUpperCase()}${time.slice(1)}.`,
  ],
  floorStays: [(line: string) => ` Floor stays (${line}).`, (line: string) => ` Geschoss bleibt (${line}).`],
  stepsStay: [(names: string[]) => ` ${names.join(" and ")} stay${names.length === 1 ? "s" : ""}.`, (names: string[]) => ` ${names.join(" und ")} ${names.length === 1 ? "bleibt" : "bleiben"}.`],
  willFloorKept: [(kept: number) => `will take the first of ${kept} kept`, (kept: number) => `nimmt den ersten von ${kept} behaltenen`],
  willFloorBest: ["will generate and take the best", "generiert und nimmt den besten"],
  willWalls: ["will run on the interiors then in use", "rechnet mit den dann eingesetzten Grundrissen"],
  decidedBy: [
    (criterion: string, lead: number, over: string) => `decided by ${criterion} (+${leadWords(lead, "en")} points over ${over})`,
    (criterion: string, lead: number, over: string) => `entschieden durch ${criterion} (+${leadWords(lead, "de")} Punkte vor ${over})`,
  ],

  // ---- the frame's notes ------------------------------------------------------------------------------------------
  projectOpened: [(name: string) => `Opened ${name}`, (name: string) => `${name} geöffnet`],
  projectStarted: [(name: string, folder: string) => `Project ${name} started in ${folder}`, (name: string, folder: string) => `Projekt ${name} in ${folder} begonnen`],
  buildingAgain: [
    (version: string, sid: string) => `Building ${version} again: its supports are the ones you set, with ${sid} and its interiors`,
    (version: string, sid: string) => `Wieder Gebäude ${version}: mit den von Ihnen gesetzten Auflagern, mit ${sid} und den zugehörigen Grundrissen`,
  ],
  buildingSupports: [
    (version: string, from: string | null | undefined, sid: string) => `Building ${version} from ${from}: the supports changed; the floor plan, the interiors and the walls stay (${sid})`,
    (version: string, from: string | null | undefined, sid: string) => `Gebäude ${version} aus ${from}: Die Auflager wurden geändert; Geschossgrundriss, Grundrisse und Wände bleiben (${sid})`,
  ],
  structureAgain: [(sid: string, run: string) => `The structure runs again on ${sid} with the new supports (${run})`, (sid: string, run: string) => `Das Tragwerk wird für ${sid} mit den neuen Auflagern erneut berechnet (${run})`],
  structureNotAgain: [(why: string) => `The structure did not run again: ${why}`, (why: string) => `Das Tragwerk wurde nicht erneut berechnet: ${why}`],
  buildingStarted: [
    (version: string, from: string) => `Building ${version} started from ${from}: the subdivisions and designs of ${from} stay as they are; Floor, Apartments and Walls are made again on it`,
    (version: string, from: string) => `Gebäude ${version} aus ${from} begonnen: Die Aufteilungen und Entwürfe von ${from} bleiben unverändert; Geschoss, Wohnungen und Wände werden dafür neu berechnet`,
  ],
  buildingNotSaved: [(why: string) => `The building was not saved: ${why}`, (why: string) => `Das Gebäude wurde nicht gespeichert: ${why}`],
  subdivisionAgain: [
    (id: string, key: string, building: string) => `Subdivision ${id} (${key}) of building ${building} opened again`,
    (id: string, key: string, building: string) => `Aufteilung ${id} (${key}) von Gebäude ${building} wieder geöffnet`,
  ],
  subdivisionChosen: [
    (id: string, key: string, building: string, apartments: number) => `Subdivision ${id} (${key}) chosen on building ${building}: ${apartments} apartments; ${building} is fixed now`,
    (id: string, key: string, building: string, apartments: number) => `Aufteilung ${id} (${key}) für Gebäude ${building} gewählt: ${apartments} ${plural(apartments, "Wohnung", "Wohnungen")}; ${building} steht jetzt fest`,
  ],
  noDrawing: [(id: string) => `The server sent no drawing of ${id}.`, (id: string) => `Der Server hat keine Zeichnung von ${id} gesendet.`],
  noDrawingPlan: [
    (id: string | null | undefined) => `The server sent no drawing of ${id}, so the plan cannot show it; the chat and the panels work.`,
    (id: string | null | undefined) => `Der Server hat keine Zeichnung von ${id} gesendet, daher kann der Grundriss sie nicht zeigen; der Chat und die Bereiche funktionieren.`,
  ],
  settingsNotStored: [(why: string) => `The settings could not be stored: ${why}`, (why: string) => `Die Einstellungen konnten nicht gespeichert werden: ${why}`],
  serverSilent: [(why: string) => `The studio's server does not answer (${why}).`, (why: string) => `Der Server des Studios antwortet nicht (${why}).`],
  noRoutes: ["the studio's routes are not on this server yet", "die Schnittstellen des Studios sind auf diesem Server noch nicht vorhanden"],
  // the chat's lock (ui's LockButton words the control itself; these are the page's notes)
  chatLocked: ["The chat is locked.", "Der Chat ist gesperrt."],
  lockNoAnswer: ["The server did not answer; the chat stays locked.", "Der Server hat nicht geantwortet; der Chat bleibt gesperrt."],
  lockNotLocked: ["The server did not answer; the chat may not be locked.", "Der Server hat nicht geantwortet; der Chat ist möglicherweise nicht gesperrt."],
});

/** a lead in points: one digit, two under 0.1, "<0.01" under that, so a small lead keeps its size readable */
function leadWords(lead: number, l: "en" | "de"): string {
  const s = lead >= 0.095 ? lead.toFixed(1) : lead >= 0.005 ? lead.toFixed(2) : "<0.01";      // the digits as the English always had them
  return l === "de" ? s.replace(".", ",") : s;
}
