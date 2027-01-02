// The texts of jobs and proposals, English and German: the jobs list (its rows, states, queue, the agents at once),
// a job's card words that the page writes itself (agent and effort, the windows line, the answer to its question), the
// job sheet (title block, task, inputs as pictures, attempts, result, report), the pictures shown large, the research
// sheet, and the walls a job proposes (its card, its options, the bar over the plan). See common.ts for how the texts
// of the page are laid out.
//
// A job's own sentences (title, summary, activity, error, a plan's concept and check) come from the server and are said
// by their codes (texts/server.ts); what an agent wrote in its own words (a report, a reason, a question) stays as
// written. The names the settings give the parts ("task", "Tasks", "design sheet", "Design Knowledge") are English
// names: English uses them as before, German says Auftrag, Aufträge, Auftragsblatt, Entwurfsvorgaben.
import { getLang, list, num, plural, texts } from "@spatialtimber/ui/lang";
import type { Lang } from "@spatialtimber/ui/lang";

/** A number with fixed digits as the page always wrote it in English ("72.5"), with the decimal comma in German. */
export const fix = (v: number, digits = 1, l: Lang = getLang()): string => (l === "de" ? num(v, digits, "de") : v.toFixed(digits));

type State = "proposed" | "dismissed" | "waiting" | "working" | "reviewing" | "measuring" | "asking" | "done" | "failed" | "stopped";
const STATE_EN: Record<State, string> = { proposed: "proposed", dismissed: "dismissed", waiting: "waiting", working: "working", reviewing: "reviewing", measuring: "measuring", asking: "waiting for you", done: "done", failed: "failed", stopped: "stopped" };
const STATE_DE: Record<State, string> = { proposed: "vorgeschlagen", dismissed: "verworfen", waiting: "wartend", working: "in Arbeit", reviewing: "in Begutachtung", measuring: "wird gemessen", asking: "wartet auf Antwort", done: "abgeschlossen", failed: "fehlgeschlagen", stopped: "angehalten" };
const KIND_EN: Record<string, string> = { design: "design", archive: "archive", brief: "brief", analytics: "analytics", research: "research", archive_check: "archive check", studio: "studio change" };
const KIND_DE: Record<string, string> = { design: "Entwurf", archive: "Archiv", brief: "Vorgaben", analytics: "Auswertung", research: "Recherche", archive_check: "Archivprüfung", studio: "Studio-Änderung" };
const EFFORT_DE: Record<string, string> = { minimal: "minimal", low: "niedrig", medium: "mittel", high: "hoch", xhigh: "sehr hoch", max: "maximal" };
const effortDe = (e: string) => EFFORT_DE[e] ?? e;
const CHANGE_EN: Record<string, string> = { ticked: "ticked", unticked: "unticked", number: "number", text: "reworded", added: "added", removed: "removed" };
const CHANGE_DE: Record<string, string> = { ticked: "aktiviert", unticked: "deaktiviert", number: "Zahl", text: "umformuliert", added: "hinzugefügt", removed: "entfernt" };
const VERDICT_DE: Record<string, string> = { met: "erfüllt", "not met": "nicht erfüllt", "left to judge": "dem Agenten überlassen", "not applicable": "nicht anwendbar", reported: "ausgewiesen", "not measured": "nicht gemessen", "no verdict": "kein Ergebnis" };
const CHECK_DE: Record<string, string> = { "not valid": "nicht gültig", "valid, target met": "gültig, Ziel erreicht", "valid, target not met": "gültig, Ziel nicht erreicht" };
/** The tools' check of a plan, when it reaches the page as English words without a code (a walls option's designs). */
const checkDe = (c: string) => CHECK_DE[c] ?? c;
const ordEn = (n: number) => (n === 1 ? "next" : `${n}${n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : n % 10 === 1 && n % 100 !== 11 ? "st" : "th"}`);

export const JOBS = texts({
  // ── states, kinds, agents ──────────────────────────────────────────────────────────────────────────────────────────
  state: [(s: string) => STATE_EN[s as State], (s: string) => STATE_DE[s as State]],
  kind: [(k: string) => KIND_EN[k], (k: string) => KIND_DE[k]],
  placer: ["Direct placement (no AI)", "Direktes Einsetzen (ohne KI)"],
  withEffort: [(agent: string, effort: string) => `${agent}, effort ${effort}`, (agent: string, effort: string) => `${agent}, Aufwand ${effortDe(effort)}`],
  effortOption: [(e: string, proposed: boolean) => `effort ${e}${proposed ? " (proposed)" : ""}`, (e: string, proposed: boolean) => `Aufwand ${effortDe(e)}${proposed ? " (vorgeschlagen)" : ""}`],
  secondQuestion: [
    (agent: string, id: string, title: string) => `${agent} uses credits that are limited and shared with other work. Start ${id} "${title}" with it?`,
    (agent: string, id: string, title: string) => `${agent} verbraucht Guthaben, das begrenzt ist und mit anderer Arbeit geteilt wird. ${id} „${title}“ damit starten?`,
  ],

  // ── a row of the jobs list ─────────────────────────────────────────────────────────────────────────────────────────
  moneyActive: ["Tokens of the step that works now; the cost as API calls comes when the step ends.", "Tokens des Schritts, der gerade läuft; die Kosten als API-Aufrufe folgen, wenn der Schritt endet."],
  moneyTask: [(task: string) => `What this ${task} would cost as API calls.`, (_task: string) => "Was dieser Auftrag als API-Aufrufe kosten würde."],
  asks: [(question: string | null) => `asks: ${question ?? "a question"}`, (question: string | null) => `fragt: ${question ?? "eine Rückfrage"}`],
  inQueue: [(n: number) => `${ordEn(n)} in the queue`, (n: number) => (n === 1 ? "als Nächster in der Warteschlange" : `Platz ${n} in der Warteschlange`)],
  waited: [(time: string) => `waited ${time}`, (time: string) => `${time} gewartet`],
  noOption: [(key: string) => `There is no option ${key}.`, (key: string) => `Es gibt keine Variante ${key}.`],
  chooseOrWrite: ["Choose an option or write your answer.", "Wählen Sie eine Variante oder schreiben Sie Ihre Antwort."],
  writeAnswer: ["Write your answer.", "Schreiben Sie Ihre Antwort."],
  answered: [
    (choice: string, words: string | null, chat: boolean, turn: number | string | null | undefined) =>
      `You answered ${[choice, words ? `"${words}"` : ""].filter(Boolean).join(": ")} ${chat ? `in the chat${turn ? ` (turn ${turn})` : ""}` : "on the card"}.`,
    (choice: string, words: string | null, chat: boolean, turn: number | string | null | undefined) =>
      `Ihre Antwort ${chat ? `im Chat${turn ? ` (Runde ${turn})` : ""}` : "auf der Karte"}: ${[choice, words ? `„${words}“` : ""].filter(Boolean).join(": ")}.`,
  ],
  wallsMayMany: [
    (task: string, first: string, last: string) => `May move the walls between the apartments of this ${task} (${first} to ${last}); their types, the building outline and the cores stay.`,
    (_task: string, first: string, last: string) => `Darf die Wände zwischen den Wohnungen dieses Auftrags (${first} bis ${last}) verschieben; ihre Typen, der Gebäudeumriss und die Kerne bleiben.`,
  ],
  wallsMay: [
    (ids: readonly string[]) => `May move the walls between ${ids.length > 1 ? `${ids.slice(0, -1).join(", ")} and ${ids[ids.length - 1]}` : ids[0] ?? "its apartments"}; their types, the building outline and the cores stay.`,
    (ids: readonly string[]) => `Darf die Wände zwischen ${ids.length ? list([...ids], "de") : "seinen Wohnungen"} verschieben; ihre Typen, der Gebäudeumriss und die Kerne bleiben.`,
  ],

  // ── the windows line of a job's card ───────────────────────────────────────────────────────────────────────────────
  windowsLabel: [
    (v: string) => (v === "respect" ? "Windows: respect yours" : v === "place" ? "Windows: respect and suggest" : "Windows: ignored, as now"),
    (v: string) => (v === "respect" ? "Fenster: Ihre berücksichtigen" : v === "place" ? "Fenster: berücksichtigen und vorschlagen" : "Fenster: nicht berücksichtigt, wie bisher"),
  ],
  windowsTitle: [
    (v: string) =>
      v === "respect" ? "Each apartment's brief gets the windows you drew on its facade; the agent keeps its walls out of them"
      : v === "place" ? "As respect, and the agent suggests windows; they come back on a card for you to apply or not"
      : "The agent designs as before; your windows are shown with their flags on its plans",
    (v: string) =>
      v === "respect" ? "Die Vorgaben jeder Wohnung erhalten die Fenster, die Sie an ihrer Fassade gezeichnet haben; der Agent hält seine Wände von ihnen frei"
      : v === "place" ? "Wie „berücksichtigen“, und der Agent schlägt Fenster vor; sie kommen auf einer Karte zurück, die Sie übernehmen können oder nicht"
      : "Der Agent entwirft wie bisher; Ihre Fenster werden mit ihren Hinweisen auf seinen Grundrissen gezeigt",
  ],
  windowsYours: ["your choice", "Ihre Wahl"],
  windowsSaid: [(words: string) => `you said: "${words}"`, (words: string) => `Sie sagten: „${words}“`],
  windowsDropped: ["the studio agent asked for windows without your words: ignored", "der Studio-Agent wollte Fenster ohne Ihre Worte: nicht berücksichtigt"],
  offerAsking: ["Looking in the archive first.", "Zuerst wird im Archiv gesucht."],

  // ── the jobs list ──────────────────────────────────────────────────────────────────────────────────────────────────
  tasksName: [(tasks: string) => tasks, (_tasks: string) => "Aufträge"],
  foldTasks: [(tasks: string) => `Fold the ${tasks.toLowerCase()} to their header`, (_tasks: string) => "Aufträge auf ihre Kopfzeile einklappen"],
  openTasks: [(tasks: string) => `Open the ${tasks.toLowerCase()}`, (_tasks: string) => "Aufträge öffnen"],
  nAsking: [(n: number) => `${n} waiting for you`, (n: number) => `${n} ${plural(n, "wartet", "warten")} auf Antwort`],
  nWorking: [(n: number) => `${n} working`, (n: number) => `${n} in Arbeit`],
  nWaiting: [(n: number) => `${n} waiting`, (n: number) => `${n} wartend`],
  nEnded: [(n: number) => `${n} ended`, (n: number) => `${n} beendet`],
  /** the folded strip beside the chat counts the ended ones by how they ended */
  nDone: [(n: number) => `${n} done`, (n: number) => `${n} abgeschlossen`],
  nFailed: [(n: number) => `${n} failed`, (n: number) => `${n} fehlgeschlagen`],
  nStopped: [(n: number) => `${n} stopped`, (n: number) => `${n} angehalten`],
  foldTasksStrip: [(tasks: string) => `Fold the ${tasks.toLowerCase()} to a narrow strip`, (_tasks: string) => "Aufträge auf einen schmalen Streifen einklappen"],
  limitTitle: ["How many agents work at once, over every project of this server", "Wie viele Agenten gleichzeitig arbeiten, über alle Projekte dieses Servers"],
  agentsAtOnce: ["agents at once", "Agenten gleichzeitig"],
  fewerAgents: ["fewer agents at once", "weniger Agenten gleichzeitig"],
  moreAgents: ["more agents at once", "mehr Agenten gleichzeitig"],
  openSheetOf: [(title: string, sheet: string) => `${title}: open the ${sheet}`, (title: string, _sheet: string) => `${title}: Auftragsblatt öffnen`],
  timeWorked: ["the time its agents worked", "die Arbeitszeit seiner Agenten"],
  timeWaited: ["the time it waited for your answers", "die Wartezeit auf Ihre Antworten"],
  stopOwn: [(id: string) => `Stop ${id} (only its own agents)`, (id: string) => `${id} anhalten (nur seine eigenen Agenten)`],

  // ── notes after an act on the sheet ────────────────────────────────────────────────────────────────────────────────
  linesApplied: [
    (n: number, c: number, knowledge: string) => `${n} line${n === 1 ? "" : "s"} applied to the ${knowledge}${c ? `, ${c} not applied (changed since)` : ""}`,
    (n: number, c: number, _knowledge: string) => `${n} ${plural(n, "Zeile", "Zeilen")} in die Entwurfsvorgaben übernommen${c ? `, ${c} nicht übernommen (inzwischen geändert)` : ""}`,
  ],
  answerSent: ["Your answer is with the task; its agent goes on when a place is free", "Ihre Antwort liegt beim Auftrag; sein Agent arbeitet weiter, sobald ein Platz frei ist"],

  // ── the sheet's model: inputs, report, tabs, check ─────────────────────────────────────────────────────────────────
  fInstructions: ["Instructions as sent", "Anweisungen wie gesendet"],
  fApartments: ["Apartments", "Wohnungen"],
  aptStart: [(id: string, start: string) => `${id} (${start})`, (id: string, start: string) => `${id} (${start})`],
  fConditions: ["Conditions", "Bedingungen"],
  condAdapt: ["; adapt the closest without asking", "; den ähnlichsten ohne Rückfrage anpassen"],
  condAsks: ["; asks you before adapting", "; fragt Sie vor dem Anpassen"],
  fComment: [(id: string, place: string | null | undefined) => `Comment ${id}${place ? `, ${place}` : ""}`, (id: string, place: string | null | undefined) => `Kommentar ${id}${place ? `, ${place}` : ""}`],
  fAgent: ["Agent", "Agent"],
  fSuggested: ["Suggested", "Vorgeschlagen"],
  fSuggestedKept: ["Suggested, and kept", "Vorgeschlagen und beibehalten"],
  startNew: ["new", "neu"],
  startDiffer: ["a different idea", "eine andere Idee"],
  startAccepted: ["adapt the accepted design", "den übernommenen Entwurf anpassen"],
  startAdapt: [(from: string) => `adapt ${from}`, (from: string) => `${from} anpassen`],
  rAsked: ["Asked", "Aufgabe"],
  rDone: ["Done", "Erledigt"],
  rDoneItem: [
    (apartment: string | null | undefined, what: string, plans: readonly string[] | null | undefined) => `${apartment ? `${apartment}: ` : ""}${what}${plans?.length ? ` (plan ${plans.join(", ")})` : ""}`,
    (apartment: string | null | undefined, what: string, plans: readonly string[] | null | undefined) => `${apartment ? `${apartment}: ` : ""}${what}${plans?.length ? ` (Grundriss ${plans.join(", ")})` : ""}`,
  ],
  rWorked: ["What worked", "Was funktioniert hat"],
  rDidNot: ["What did not work, and why", "Was nicht funktioniert hat und warum"],
  rSummary: ["Summary", "Zusammenfassung"],
  tabPlan: ["Plan", "Grundriss"],
  tabMeasures: ["Measures", "Kennwerte"],
  tabReport: ["Design report", "Entwurfsbericht"],
  tabReview: ["Review", "Begutachtung"],
  tabCheck: ["Check", "Prüfung"],
  notValid: ["not valid", "nicht gültig"],
  validMet: ["valid, target met", "gültig, Ziel erreicht"],
  validNotMet: ["valid, target not met", "gültig, Ziel nicht erreicht"],
  checkedByTools: [
    "Checked by the tools; no review. The studio's tools checked and measured every plan; no second agent reviewed them.",
    "Von den Werkzeugen geprüft; keine Begutachtung. Die Werkzeuge des Studios haben jeden Grundriss geprüft und gemessen; kein zweiter Agent hat sie begutachtet.",
  ],
  /** the server's sentences on how a job's plans were judged (sheet.py), which come without a code */
  checkedSaid: [
    (s: string) => s,
    (s: string) =>
      ({
        "Checked by the tools; no review. The studio's tools checked and measured every plan; no second agent reviewed them.": "Von den Werkzeugen geprüft; keine Begutachtung. Die Werkzeuge des Studios haben jeden Grundriss geprüft und gemessen; kein zweiter Agent hat sie begutachtet.",
        "Checked by the tools and reviewed by a second agent, as asked for this job.": "Von den Werkzeugen geprüft und von einem zweiten Agenten begutachtet, wie für diesen Auftrag verlangt.",
        "Checked by the tools; the review asked for this job did not run.": "Von den Werkzeugen geprüft; die für diesen Auftrag verlangte Begutachtung ist nicht gelaufen.",
        "Checked and measured by the tools; drawn by you, no agent and no review.": "Von den Werkzeugen geprüft und gemessen; von Ihnen gezeichnet, ohne Agent und ohne Begutachtung.",
      })[s] ?? s,
  ],
  verdict: [(v: string) => v, (v: string) => VERDICT_DE[v] ?? v],
  change: [(c: string) => CHANGE_EN[c] ?? c, (c: string) => CHANGE_DE[c] ?? c],
  fromAdapt: [(name: string) => `starts from ${name}`, (name: string) => `ausgehend von ${name}`],
  fromDiffer: [(name: string) => `a different idea from ${name}`, (name: string) => `eine andere Idee als ${name}`],
  fromEdit: [(name: string) => `you started from ${name}`, (name: string) => `Sie sind von ${name} ausgegangen`],

  // ── the sheet's task block ─────────────────────────────────────────────────────────────────────────────────────────
  less: ["less", "weniger"],
  more: ["more", "mehr"],
  m2: [(v: number) => `${v.toFixed(1)} m²`, (v: number) => `${num(v, 1, "de")} m²`],
  outlineCaption: ["outline and entrance wall", "Umriss und Eingangswand"],
  outlineBig: [(apt: string) => `${apt}: the outline and its entrance wall`, (apt: string) => `${apt}: der Umriss mit seiner Eingangswand`],
  outlineOf: [(apt: string) => `outline of ${apt}`, (apt: string) => `Umriss von ${apt}`],
  noOutlinePicture: ["no picture of the outline", "kein Bild des Umrisses"],
  noPicture: ["no picture", "kein Bild"],
  optionOutline: [(o: string) => `option ${o}: new outline`, (o: string) => `Variante ${o}: neuer Umriss`],
  optionOutlineBig: [(apt: string, o: string) => `${apt}: option ${o}, the new outline over today's (dashed)`, (apt: string, o: string) => `${apt}: Variante ${o}, der neue Umriss über dem heutigen (gestrichelt)`],
  optionOutlineOf: [(o: string, apt: string) => `option ${o}, new outline of ${apt}`, (o: string, apt: string) => `Variante ${o}, neuer Umriss von ${apt}`],
  captionOf: [(apt: string, words: string) => `${apt}: ${words}`, (apt: string, words: string) => `${apt}: ${words}`],
  yourEdit: ["Your edit", "Von Hand bearbeitet"],
  task: ["Task", "Aufgabe"],
  startedFrom: [(variant: string) => `Started from ${variant}`, (variant: string) => `Ausgehend von ${variant}`],
  startedFromRoom: ["Started from one room", "Ausgehend von einem Raum"],
  usedToggle: [
    (open: boolean, knowledge: string, differ: number) => `${open ? "hide" : "show"} the ${knowledge} as used${differ ? ` · ${differ} lines differ from today's` : ""}`,
    (open: boolean, _knowledge: string, differ: number) => `Entwurfsvorgaben wie verwendet ${open ? "ausblenden" : "anzeigen"}${differ ? ` · ${differ} ${plural(differ, "Zeile weicht", "Zeilen weichen")} von den heutigen ab` : ""}`,
  ],
  report: ["Report", "Bericht"],
  reportHide: ["hide the agent's report", "Bericht des Agenten ausblenden"],
  reportShow: [(keys: readonly string[]) => `show the agent's report (${keys.map((k) => k.toLowerCase()).join(", ")})`, (keys: readonly string[]) => `Bericht des Agenten anzeigen (${keys.join(", ")})`],

  // ── the attempts ───────────────────────────────────────────────────────────────────────────────────────────────────
  attemptsLabel: ["Design attempts", "Entwurfsversuche"],
  attempts: ["Attempts", "Versuche"],
  onWallsOf: [(o: string) => ` on the walls of option ${o}`, (o: string) => ` mit den Wänden der Variante ${o}`],
  attemptCaption: [
    (apt: string, option: string | null, n: string | number, tried: string | null) => `${apt}${option ? ` on the walls of option ${option}` : ""}, attempt ${n}${tried ? `: ${tried}` : ""}`,
    (apt: string, option: string | null, n: string | number, tried: string | null) => `${apt}${option ? ` mit den Wänden der Variante ${option}` : ""}, Versuch ${n}${tried ? `: ${tried}` : ""}`,
  ],
  attemptOf: [(n: number, apt: string) => `attempt ${n} of ${apt}`, (n: number, apt: string) => `Versuch ${n} von ${apt}`],
  notAPlan: ["not a plan of the outline", "kein Grundriss dieses Umrisses"],

  // ── the pictures ───────────────────────────────────────────────────────────────────────────────────────────────────
  plan: ["plan", "Grundriss"],
  planOf: [(proposal: string) => `plan ${proposal}`, (proposal: string) => `Grundriss ${proposal}`],
  outline: ["outline", "Umriss"],
  furniture: [(score: number) => `furniture ${Math.round(score)}`, (score: number) => `Möblierbarkeit ${Math.round(score)}`],
  accepted: ["accepted", "übernommen"],
  designCaption: [(apt: string, proposal: string) => `${apt}, design ${proposal}`, (apt: string, proposal: string) => `${apt}, Entwurf ${proposal}`],
  toolsPicture: [
    "The tools' picture: drawn in the plan's own grid frame, it may be mirrored or turned against the building.",
    "Bild der Werkzeuge: im eigenen Raster des Grundrisses gezeichnet, es kann gegenüber dem Gebäude gespiegelt oder gedreht sein.",
  ],
  showLargeCanvas: [(proposal: string) => `Show ${proposal} large, and on the canvas`, (proposal: string) => `${proposal} groß und auf der Zeichenfläche anzeigen`],
  showLarge: [(caption: string) => `Show large: ${caption}`, (caption: string) => `Groß anzeigen: ${caption}`],
  prevPicture: ["the previous picture", "das vorherige Bild"],
  prevPictureKey: ["the previous picture (left arrow)", "das vorherige Bild (Pfeil links)"],
  nextPicture: ["the next picture", "das nächste Bild"],
  nextPictureKey: ["the next picture (right arrow)", "das nächste Bild (Pfeil rechts)"],
  nOf: [(n: number, of: number) => `${n} of ${of}`, (n: number, of: number) => `${n} von ${of}`],
  closePicture: ["Close the picture", "Bild schließen"],
  closeEsc: ["Close (Esc)", "Schließen (Esc)"],

  // ── the job sheet ──────────────────────────────────────────────────────────────────────────────────────────────────
  sheetName: [(sheet: string) => sheet, (_sheet: string) => "Auftragsblatt"],
  verdictTitle: ["the review's verdict", "das Urteil der Begutachtung"],
  checkedTitle: ["checked by the tools", "von den Werkzeugen geprüft"],
  furnitureTitle: ["furniture score of the measures (0 to 100)", "Punktzahl der Möblierbarkeit aus den Kennwerten (0 bis 100)"],
  areaTitle: ["the area of its rooms", "die Fläche seiner Räume"],
  bestAttempt: ["best attempt", "bester Versuch"],
  bestAttemptTitle: ["the designer's report: no attempt met every criterion", "Bericht des Entwurfsagenten: kein Versuch erfüllte alle Kriterien"],
  nDiffer: [(n: number) => `${n} differ`, (n: number) => `${n} abweichend`],
  accept: ["Accept", "Übernehmen"],
  details: ["details", "Details"],
  aptsOfTask: ["Apartments of the task", "Wohnungen des Auftrags"],
  thApartment: ["Apartment", "Wohnung"],
  thArea: ["Area", "Fläche"],
  thSource: ["Source", "Quelle"],
  thVariant: ["Variant", "Variante"],
  thCriteria: ["Criteria", "Kriterien"],
  showOnPlan: [(proposal: string) => `Show ${proposal} on the plan`, (proposal: string) => `${proposal} im Grundriss anzeigen`],
  ownScripts: ["Computed by the agent's own scripts", "Mit eigenen Skripten des Agenten berechnet"],
  readingSheet: [(sheet: string) => `Reading the ${sheet} ...`, (_sheet: string) => "Das Auftragsblatt wird gelesen ..."],
  allOf: [(id: string) => `all of ${id}`, (id: string) => `alles von ${id}`],
  lookNotApply: [(why: string) => `${why}: you can look at it here, not apply it.`, (why: string) => `${why}: hier lässt es sich ansehen, nicht übernehmen.`],
  waitingForAnswer: ["Waiting for your answer", "Wartet auf Ihre Antwort"],
  itsQuestions: [(n: number) => (n === 1 ? "Its question" : "Its questions"), (n: number) => (n === 1 ? "Seine Rückfrage" : "Seine Rückfragen")],
  result: ["Result", "Ergebnis"],
  resultLater: ["The result appears here when the task is done.", "Das Ergebnis erscheint hier, wenn der Auftrag abgeschlossen ist."],
  acceptAll: [(n: number) => `Accept all ${n}`, (n: number) => `Alle ${n} übernehmen`],
  acceptAllLines: [(n: number) => `Accept all ${n} ${n === 1 ? "line" : "lines"}`, (n: number) => (n === 1 ? "Die Zeile übernehmen" : `Alle ${n} Zeilen übernehmen`)],
  changedSince: [(knowledge: string) => `changed in the ${knowledge} since; not applied`, (_knowledge: string) => "inzwischen in den Entwurfsvorgaben geändert; nicht übernommen"],
  inKnowledge: [(knowledge: string) => ` in the ${knowledge}`, (_knowledge: string) => " in den Entwurfsvorgaben"],
  acceptLine: ["accept", "übernehmen"],
  /** a file's name inside a line of small capitals: lower case in English, a German noun keeps its capital */
  fileWhere: [(label: string) => label.toLowerCase(), (label: string) => label],
  findings: [
    (n: number, fixable: boolean) => `${n} finding${n === 1 ? "" : "s"} of the archive check${fixable ? "; the studio can fix some on your click" : ""}`,
    (n: number, fixable: boolean) => `${n} ${plural(n, "Befund", "Befunde")} der Archivprüfung${fixable ? "; einige kann das Studio auf Ihren Klick beheben" : ""}`,
  ],
  openResearch: [(id: string) => `Open research ${id} over the canvas`, (id: string) => `Recherche ${id} über der Zeichenfläche öffnen`],
  reportPicture: [(name: string) => `the report's picture ${name}`, (name: string) => `Bild ${name} des Berichts`],
  cardAsks: [(id: string) => `${id} asks: `, (id: string) => `${id} fragt: `],
  chooseInChat: [" Choose in the chat.", " Wählen Sie im Chat."],
  noResult: ["No result to accept; the report says why.", "Kein Ergebnis zum Übernehmen; der Bericht nennt den Grund."],
  reportWhenEnds: ["The agent writes its report when it ends.", "Der Agent schreibt seinen Bericht, wenn er fertig ist."],
  noReport: ["No report.", "Kein Bericht."],
  closeSheet: [(sheet: string) => `Close the ${sheet}`, (_sheet: string) => "Auftragsblatt schließen"],
  agent: ["Agent", "Agent"],
  byHand: ["By hand", "Von Hand"],
  reviewBy: [(agent: string) => ` · review ${agent}`, (agent: string) => ` · Begutachtung ${agent}`],
  noReview: [" · no review", " · keine Begutachtung"],
  time: ["Time", "Zeit"],
  waitedAfter: [(time: string) => ` · waited ${time}`, (time: string) => ` · ${time} gewartet`],
  costLabel: ["Cost as API calls", "Kosten als API-Aufrufe"],
  costNone: ["none", "keine"],
  stopJob: [(id: string) => `Stop ${id}`, (id: string) => `${id} anhalten`],

  // ── the research sheet ─────────────────────────────────────────────────────────────────────────────────────────────
  sourcesN: [(n: number) => `Sources (${n})`, (n: number) => `Quellen (${n})`],
  research: ["Research", "Recherche"],
  file: ["File", "Datei"],
  docLabel: [(research: boolean, id: string) => `${research ? "Research" : "File"} ${id}`, (research: boolean, id: string) => `${research ? "Recherche" : "Datei"} ${id}`],
  yourFileHead: ["Your ", "Ihre "],
  yourFileRest: ["file", "Datei"],
  researchTask: ["research task", "Rechercheauftrag"],
  studioAgent: ["studio agent", "Studio-Agent"],
  fileKind: ["file", "Datei"],
  closeDoc: [(id: string) => `Close ${id}`, (id: string) => `${id} schließen`],
  madeBy: ["Made by", "Erstellt von"],
  added: ["Added", "Hinzugefügt"],
  byYou: ["you", "von Ihnen"],
  date: ["Date", "Datum"],
  sources: ["Sources", "Quellen"],
  size: ["Size", "Größe"],
  readingDoc: [(id: string) => `Reading ${id} ...`, (id: string) => `${id} wird gelesen ...`],
  asked: ["Asked", "Frage"],
  textNotRead: [(id: string, status: number) => `the text of ${id} could not be read (${status})`, (id: string, status: number) => `der Text von ${id} konnte nicht gelesen werden (${status})`],

  // ── the walls a job proposes ───────────────────────────────────────────────────────────────────────────────────────
  noDesigns: ["no designs", "keine Entwürfe"],
  oneDesign: [(check: string | null) => `1 design, ${check ?? "not checked yet"}`, (check: string | null) => `1 Entwurf, ${check ? checkDe(check) : "noch nicht geprüft"}`],
  designsChecked: [
    (n: number, valid: number, met: number, open: number) => {
      const v = valid === n ? (n === 2 ? "both valid" : "all valid") : valid === 0 ? (open === n ? "not checked yet" : "none valid") : `${valid} valid`;
      const bits = [`${n} designs`, v];
      if (valid > 0) bits.push(met === 0 ? "none meets the target" : met === valid && valid === n && n === 2 ? "both meet the target" : `${met} meet${met === 1 ? "s" : ""} the target`);
      if (open > 0 && open < n) bits.push(`${open} not checked yet`);
      return bits.join(", ");
    },
    (n: number, valid: number, met: number, open: number) => {
      const v = valid === n ? (n === 2 ? "beide gültig" : "alle gültig") : valid === 0 ? (open === n ? "noch nicht geprüft" : "keiner gültig") : `${valid} gültig`;
      const bits = [`${n} Entwürfe`, v];
      if (valid > 0) bits.push(met === 0 ? "keiner erreicht das Ziel" : met === valid && valid === n && n === 2 ? "beide erreichen das Ziel" : `${met} ${plural(met, "erreicht", "erreichen")} das Ziel`);
      if (open > 0 && open < n) bits.push(`${open} noch nicht geprüft`);
      return bits.join(", ");
    },
  ],
  mixRange: [(min: number, max: number) => ` (mix ${min} to ${max} m²)`, (min: number, max: number) => ` (Mix ${num(min, Number.isInteger(min) ? 0 : 1, "de")} bis ${num(max, Number.isInteger(max) ? 0 : 1, "de")} m²)`],
  outsideMix: ["outside the mix range", "außerhalb der Flächenspanne des Mix"],
  idsOutsideMix: [(ids: readonly string[]) => `${ids.join(", ")} outside the mix range`, (ids: readonly string[]) => `${ids.join(", ")} außerhalb der Flächenspanne des Mix`],
  proposesWalls: [
    (job: string, apartments: readonly string[], n: number) => `${job} proposes new walls${apartments.length ? ` · ${apartments.join(", ")}` : ""} · ${n} option${n === 1 ? "" : "s"}`,
    (job: string, apartments: readonly string[], n: number) => `${job} schlägt neue Wände vor${apartments.length ? ` · ${apartments.join(", ")}` : ""} · ${n} ${plural(n, "Variante", "Varianten")}`,
  ],
  todayLine: [(o: string) => `${o} · today's walls`, (o: string) => `${o} · aktuelle Wände`],
  openSub: [(sid: string) => `Open ${sid}`, (sid: string) => `${sid} öffnen`],
  acceptOption: [(o: string) => `Accept ${o}`, (o: string) => `${o} übernehmen`],
  takesDesigns: [
    (o: string, n: number) => `Takes ${o}'s ${n} design${n === 1 ? "" : "s"}`,
    (o: string, n: number) => `Übernimmt ${plural(n, "den 1 Entwurf", `die ${n} Entwürfe`)} von ${o}`,
  ],
  makesSubdivision: [
    (from: string, o: string, n: number) => `Makes a new subdivision from ${from} with these walls and takes ${o}'s ${n} design${n === 1 ? "" : "s"}`,
    (from: string, o: string, n: number) => `Erstellt aus ${from} eine neue Aufteilung mit diesen Wänden und übernimmt ${plural(n, "den 1 Entwurf", `die ${n} Entwürfe`)} von ${o}`,
  ],
  acceptedSub: [(o: string, sub: string, from: string) => `Accepted ${o}: ${sub} (from ${from})`, (o: string, sub: string, from: string) => `${o} übernommen: ${sub} (aus ${from})`],
  acceptedDesigns: [(o: string) => `Accepted ${o}: its designs are taken`, (o: string) => `${o} übernommen: ihre Entwürfe sind übernommen`],
  setAside: ["Set aside: you can still accept an option here", "Zurückgestellt: eine Variante lässt sich hier weiterhin übernehmen"],
  today: ["Today", "Heute"],
  viewToday: [(job: string) => `${job} · new walls · today's walls and designs`, (job: string) => `${job} · neue Wände · aktuelle Wände und Entwürfe`],
  viewOption: [
    (job: string, o: string, of: number, today: boolean) => `${job} · new walls · option ${o} of ${of}${today ? " (today's walls)" : ""}`,
    (job: string, o: string, of: number, today: boolean) => `${job} · neue Wände · Variante ${o} von ${of}${today ? " (aktuelle Wände)" : ""}`,
  ],
  cameFrom: [
    (from: string, job: string, came: string) => `shown on ${from}, where ${job} worked; you came from ${came}`,
    (from: string, job: string, came: string) => `gezeigt auf ${from}, wo ${job} gearbeitet hat; Sie kamen von ${came}`,
  ],
  entranceMoves: ["its entrance moves", "ihr Eingang wird versetzt"],
  furnitureBit: [(score: number) => `furniture ${Math.round(score)}`, (score: number) => `Möblierbarkeit ${Math.round(score)}`],
  checkSaid: [(c: string) => c, (c: string) => checkDe(c)],
  notAccepted: [(why: string) => `Not accepted: ${why}`, (why: string) => `Nicht übernommen: ${why}`],
  showOverPlan: [(line: string) => `${line}: show it over the plan`, (line: string) => `${line}: über dem Grundriss anzeigen`],
  optionFloor: [(o: string) => `Option ${o}: the changed floor`, (o: string) => `Variante ${o}: das geänderte Geschoss`],
  wallsAsToday: ["walls as today", "Wände wie heute"],
  todaysWalls: ["today's walls", "aktuelle Wände"],
  madeFromWalls: [(sid: string) => `${sid} was made from these walls: open it`, (sid: string) => `${sid} wurde aus diesen Wänden erstellt: öffnen`],
  wallsProposedBy: [(job: string) => `Walls proposed by ${job}`, (job: string) => `Von ${job} vorgeschlagene Wände`],
  wallsFrom: [(job: string, from: string) => `${job} · walls · from ${from}`, (job: string, from: string) => `${job} · Wände · aus ${from}`],
  open: ["open", "öffnen"],
  notNow: ["Not now", "Nicht jetzt"],
  notNowTitle: ["Changes nothing; you can still accept an option here later", "Ändert nichts; eine Variante lässt sich hier auch später übernehmen"],
  notNowTitleCard: ["Changes nothing; you can still accept an option on the card", "Ändert nichts; eine Variante lässt sich weiterhin auf der Karte übernehmen"],
  optionsFor: [
    (n: number, apartments: readonly string[]) => `${n === 1 ? "One option" : `${n} options`} for the walls between ${apartments.join(", ")}; each is accepted as a whole, its walls with its designs.`,
    (n: number, apartments: readonly string[]) => `${n === 1 ? "Eine Variante" : `${n} Varianten`} für die Wände zwischen ${apartments.join(", ")}; jede wird als Ganzes übernommen, ihre Wände mit ihren Entwürfen.`,
  ],
  optionLabel: [(o: string) => `Option ${o}`, (o: string) => `Variante ${o}`],
  optionTitle: [(today: boolean, check: string) => `${today ? "today's walls" : "new walls"} · ${check}`, (today: boolean, check: string) => `${today ? "aktuelle Wände" : "neue Wände"} · ${check}`],
  designAfter: [(after: string | null) => (after ? `design ${after}` : "no design"), (after: string | null) => (after ? `Entwurf ${after}` : "kein Entwurf")],
  todayBefore: [(before: string) => `; today ${before}`, (before: string) => `; heute ${before}`],
  showOnCanvas: ["Show on the canvas", "Auf der Zeichenfläche anzeigen"],
  closeProposal: ["Close the proposal", "Vorschlag schließen"],
  closeAndOpen: [(came: string) => `Close and open ${came} again (Esc)`, (came: string) => `Schließen und ${came} wieder öffnen (Esc)`],
  optionsAndToday: ["Options and today's walls", "Varianten und aktuelle Wände"],
  todayCompare: ["Today's walls and designs, to compare (0)", "Heutige Wände und Entwürfe zum Vergleich (0)"],
  optionKey: [(o: string, key: string) => `Option ${o} (${key})`, (o: string, key: string) => `Variante ${o} (${key})`],
  asToday: ["The walls and designs as they are today. Flip with 1, 2, 3 to compare.", "Die Wände und Entwürfe, wie sie heute sind. Mit 1, 2, 3 zum Vergleich wechseln."],
  designWord: ["design ", "Entwurf "],
  noDesignHere: ["no design in this option", "kein Entwurf in dieser Variante"],
  todayAfterDot: [(before: string) => ` · today ${before}`, (before: string) => ` · heute ${before}`],
});
