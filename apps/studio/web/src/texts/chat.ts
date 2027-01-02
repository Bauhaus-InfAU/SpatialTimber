// The chat's texts, English and German: the talk bar at the foot of the plan (the chips, the field, attach, Send, the
// task pill, the Chat button), the open history (its header, the turns, the states while the studio agent answers),
// the cards under a reply (job proposals, questions of a job's agent, option cards, change cards, the table of a
// regulation check, tool cards, archive cards, the cards of a part), the lines under a reply (settings, what the agent
// set up on the screen), the documents of a message (uploads, research, the research sheet), the frame of the task
// list, and what the page answers when the studio agent's commands and change cards run (ui/App.tsx). See common.ts for
// how the texts of the page are laid out.
//
// The German follows ui's glossary: the chat agent is "Studio-Agent", a conversation "Gespräch", a job "Auftrag", a
// proposal "Vorschlag", to dismiss "verwerfen", to confirm "bestätigen", Apply "Übernehmen", the Run button
// „Berechnen“. The names the settings give four parts of the page (`names`) are English words; German says the
// glossary's. A line another part words (a job's kind and state, a step's name, a server's sentence) comes in as a
// value and stays in the language that part wrote it in.
import { aptType, list, num, plural, texts } from "@spatialtimber/ui/lang";
import type { UiCommand } from "../studio/uiCommands";
import { roomFull } from "./canvas";
import { lineName } from "./performance";
import { documentSaid, ruleNoSaid } from "./titles";

type Names = { knowledge: string; task: string; tasks: string; sheet: string; performance: string; documents: string };
type ChangeKind = "run" | "building" | "floor_plan" | "option" | "step_setting" | "criterion" | "room_type" | "mix_area" | "lock";

/** the settings' names in German: the glossary's words, whatever the English page is set to */
const NAMES_DE: Names = { knowledge: "Entwurfsvorgaben", task: "Auftrag", tasks: "Aufträge", sheet: "Auftragsblatt", performance: "Kennwerte", documents: "Dokumente" };

const MARK_EN: Record<string, string> = { ticked: "ticked", unticked: "unticked", number: "number", text: "reworded", added: "added", removed: "removed" };
const MARK_DE: Record<string, string> = { ticked: "aktiviert", unticked: "deaktiviert", number: "Zahl", text: "umformuliert", added: "hinzugefügt", removed: "entfernt" };

const KIND_EN: Record<ChangeKind, string> = { run: "Run", building: "Building", floor_plan: "Floor plan", option: "Interior", step_setting: "Step setting", criterion: "Criteria", room_type: "Room types", mix_area: "Apartment mix", lock: "Lock" };
const KIND_DE: Record<ChangeKind, string> = { run: "Berechnen", building: "Gebäude", floor_plan: "Geschossgrundriss", option: "Grundriss", step_setting: "Einstellung eines Schritts", criterion: "Kriterien", room_type: "Raumtypen", mix_area: "Wohnungsmix", lock: "Sperre" };

const STATUS_DE: Record<string, string> = { reading: "wird gelesen…", failed: "fehlgeschlagen", ready: "bereit" };

const cap = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);
const lowerFirst = (s: string): string => `${s.charAt(0).toLowerCase()}${s.slice(1)}`;
/** "F1-02", "F1-02 and F1-03", "F1-02, F1-03 and F1-04" (as studio/changeCommands.ts `listWords`) */
const listEn = (xs: readonly string[]): string => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const listDe = (xs: readonly string[]): string => list([...xs], "de");
/** a number as the English page writes it, with the decimal comma */
const de = (v: number | string): string => String(v).replace(".", ",");

/** the units a check sends with a number, after "gegenüber" (the limit's unit: "97 Punkten"); m and m² stay */
const AGAINST_UNIT_DE: Readonly<Record<string, string>> = { points: "Punkten", corners: "Ecken" };

const STEP_DE: Record<string, string> = { Building: "Gebäude", Floor: "Geschoss", Apartments: "Wohnungen", Walls: "Wände" };

const UI_VIEW_DE = { plan: "Zum Grundriss gewechselt", "3d": "Zur 3D-Ansicht gewechselt", variants: "Zum Variantenbaum gewechselt" } as const;
const UI_ZOOM_DE = { fit: "Grundriss eingepasst", apartments: "Auf die Wohnungen gezoomt", rooms: "Auf die Räume gezoomt", furniture: "Auf die Möbel gezoomt" } as const;
const UI_PANEL_DE = { brief: "Entwurfsvorgaben", options: "Seitenleiste Varianten", performance: "Seitenleiste Kennwerte", chat: "Chat" } as const;
const UI_SECTION_DE = { building: "Gebäude", programme: "Programm", criteria: "Kriterien", strategies: "Strategien" } as const;
/** A command of the studio agent on the screen, done, in German; the document of a compliance table stands in the server's
 *  words alone. */
function uiDoneDe(c: UiCommand): string {
  switch (c.do) {
    case "view":
      return UI_VIEW_DE[c.to];
    case "floor":
      return c.to === "all" ? "Alle Geschosse angezeigt" : `Geschoss ${c.to} angezeigt`;
    case "zoom":
      return UI_ZOOM_DE[c.to];
    case "select":
      if ("none" in c) return "Auswahl aufgehoben";
      if ("room" in c) return `Ausgewählt: ${roomFull(c.room.name, "de")} in ${c.apartment}`;
      return c.apartments.length <= 6 ? `Ausgewählt: ${list(c.apartments, "de")}` : `${c.apartments.length} Wohnungen ausgewählt`;
    case "panel":
      return `${UI_PANEL_DE[c.panel]} ${c.open ? "geöffnet" : "geschlossen"}${c.section ? `, Abschnitt ${UI_SECTION_DE[c.section]}` : ""}`;
    case "performance": {
      if (c.measure === null) return "Kein Kennwert mehr im Grundriss angezeigt";
      const name = lineName(c.measure, c.name ?? c.measure, "de");
      const n = (v: number) => String(Math.round(v * 1000) / 1000).replace(".", ",");
      return c.range ? `${name} von ${n(c.range[0])} bis ${n(c.range[1])} angezeigt` : c.on ? `${name} im Grundriss angezeigt` : `${name} nicht mehr angezeigt`;
    }
    case "options":
      return c.show === "table" ? "Varianten als Tabelle aufgelistet" : "Varianten als Kacheln aufgelistet";
    case "analysis": {
      if (!c.on) return "Regelprüfung nicht mehr im Grundriss angezeigt";
      const doc = /"(.+)"/.exec(c.words)?.[1];
      const of = doc ? ` „${documentSaid(doc, "de")}“` : "";
      return c.rule !== null ? `Regel ${ruleNoSaid(c.rule, "de")}${of && ` aus${of}`} im Grundriss angezeigt` : `Regelprüfung${of} im Grundriss angezeigt`;
    }
  }
}

/** The steps of the studio agent by the server's names (`STEPS` in chatsteps.py), English and German; a name without words
 *  here is said as `other`. */
export const STEP_WORDS: Record<string, readonly [string, string]> = {
  document: ["reading the document", "das Dokument wird gelesen"],
  picture: ["looking at the picture", "das Bild wird angesehen"],
  rules: ["looking up the rules", "die Regeln werden nachgeschlagen"],
  changes: ["preparing the proposed changes", "Änderungsvorschläge werden vorbereitet"],
  comply: ["comparing the interiors with the rules", "die Grundrisse werden mit den Regeln verglichen"],
  archive: ["searching the archive", "das Archiv wird durchsucht"],
  task: ["preparing a task", "ein Auftrag wird vorbereitet"],
  options: ["preparing options to choose from", "Varianten zur Auswahl werden vorbereitet"],
  answer: ["passing on your answer", "Ihre Antwort wird weitergegeben"],
  archive_card: ["preparing an entry for the archive", "ein Eintrag für das Archiv wird vorbereitet"],
  research: ["saving the research", "die Recherche wird gespeichert"],
  settings: ["reading the settings", "die Einstellungen werden gelesen"],
  settings_set: ["changing the settings", "die Einstellungen werden geändert"],
  windows: ["setting the windows", "die Fenster werden gesetzt"],
  view: ["setting up the view", "die Ansicht wird eingestellt"],
  log: ["reading the project log", "das Projektprotokoll wird gelesen"],
  log_write: ["updating the project log", "das Projektprotokoll wird ergänzt"],
  criteria: ["reading the criteria", "die Kriterien werden gelesen"],
  brief: ["reading the brief", "die Entwurfsvorgaben werden gelesen"],
  brief_write: ["editing the brief", "die Entwurfsvorgaben werden bearbeitet"],
  project: ["reading the project", "das Projekt wird gelesen"],
  files: ["looking through the project", "das Projekt wird durchgesehen"],
  web: ["searching the web", "im Web wird gesucht"],
  web_page: ["reading a web page", "eine Webseite wird gelesen"],
  other: ["working on your request", "Ihre Anfrage wird bearbeitet"],
};
const stepsSaid = (steps: readonly string[], lang: 0 | 1): string =>
  steps
    .slice(-4)
    .map((s) => (Object.hasOwn(STEP_WORDS, s) ? STEP_WORDS[s]! : STEP_WORDS.other!)[lang])
    .filter((w, i, all) => w !== all[i - 1])
    .join(" · ");

export const CHAT = texts({
  // ---- the names the settings give (knowledge, task, tasks, sheet, performance, documents) --------------------------
  name: [(n: Names, which: keyof Names) => n[which], (_n: Names, which: keyof Names) => NAMES_DE[which]],

  // ---- the talk bar -------------------------------------------------------------------------------------------------
  talkWord: ["Chat", "Chat"],
  chatAria: ["Chat with the studio agent", "Chat mit dem Studio-Agenten"],
  goesWith: ["Goes with your message", "Wird mit Ihrer Nachricht gesendet"],
  chipTitle: [(title: string) => `${title}\nClick to leave it out of this message`, (title: string) => `${title}\nKlick: bei dieser Nachricht weglassen`],
  leaveOut: [(label: string) => `Leave out ${label}`, (label: string) => `${label} weglassen`],
  uploadFailedTitle: [
    (title: string, problems: string) => `${title}: ${problems || "it could not be read"}; it stays out of the message`,
    (title: string, problems: string) => `${title}: ${problems || "konnte nicht gelesen werden"}; wird nicht mitgesendet`,
  ],
  /** an upload's state while it is not ready */
  uploadStatus: [(status: string) => (status === "reading" ? "reading…" : status), (status: string) => STATUS_DE[status] ?? status],
  placeholder: [
    (running: boolean, sending: boolean) => (running ? "The studio agent is answering: wait for it, or Stop it." : sending ? "Sent: the studio agent starts" : 'Ask the studio agent, e.g. "make the 2r on floor 2 a bit wider"'),
    (running: boolean, sending: boolean) => (running ? "Der Studio-Agent antwortet: bitte warten oder anhalten." : sending ? "Gesendet: Der Studio-Agent beginnt" : "Den Studio-Agenten fragen, z. B. „die 2-Zimmer-Wohnung in Geschoss 2 etwas breiter machen“"),
  ],
  /** the same in few words, for a field too narrow to show the sentence whole (a placeholder cannot wrap) */
  placeholderShort: [
    (running: boolean, sending: boolean) => (running ? "The studio agent is answering" : sending ? "Sent" : "Ask the studio agent"),
    (running: boolean, sending: boolean) => (running ? "Der Studio-Agent antwortet" : sending ? "Gesendet" : "Den Studio-Agenten fragen"),
  ],
  fieldAria: [
    "Your message to the studio agent: Enter sends, Shift+Enter a new line, the up arrow opens the chat",
    "Ihre Nachricht an den Studio-Agenten: Die Eingabetaste sendet, Umschalt+Eingabetaste beginnt eine neue Zeile, die Pfeiltaste nach oben öffnet den Chat",
  ],
  attachTitle: [
    "Attach files: pictures, PDF or text, up to 20 MB each, 10 per message (or drop them here, or paste a picture)",
    "Dateien anhängen: Bilder, PDF oder Text, je bis 20 MB, 10 pro Nachricht (oder hier ablegen oder ein Bild einfügen)",
  ],
  attachFiles: ["Attach files", "Dateien anhängen"],
  send: ["Send", "Senden"],
  sendTitle: [
    (s: { running: boolean; sending: boolean; reading: boolean; empty: boolean }) =>
      s.running
        ? "The studio agent is answering your last message: wait for it, or Stop it, then send the next"
        : s.sending
          ? "Your message is being sent to the studio agent"
          : s.reading
            ? "Waits until your files are read"
            : s.empty
              ? "Write a message first; Enter sends it"
              : "Send to the studio agent (Enter)",
    (s: { running: boolean; sending: boolean; reading: boolean; empty: boolean }) =>
      s.running
        ? "Der Studio-Agent beantwortet Ihre letzte Nachricht: bitte warten oder anhalten, dann die nächste senden"
        : s.sending
          ? "Ihre Nachricht wird an den Studio-Agenten gesendet"
          : s.reading
            ? "Wartet, bis Ihre Dateien gelesen sind"
            : s.empty
              ? "Bitte zuerst eine Nachricht schreiben; die Eingabetaste sendet sie"
              : "An den Studio-Agenten senden (Eingabetaste)",
  ],
  stopBarTitle: [(running: boolean) => (running ? "Stop the studio agent's answer" : "The message is being sent"), (running: boolean) => (running ? "Antwort des Studio-Agenten anhalten" : "Die Nachricht wird gesendet")],
  openChatTitle: [
    (lastLine: string) => `Open the chat${lastLine ? `: ${lastLine}` : ""} (or the up arrow in the empty field)`,
    (lastLine: string) => `Chat öffnen${lastLine ? `: ${lastLine}` : ""} (oder Pfeiltaste nach oben im leeren Feld)`,
  ],
  openChat: ["Open the chat", "Chat öffnen"],
  closeChat: ["Close the chat", "Chat schließen"],
  closeChatEsc: ["Close the chat (Esc)", "Chat schließen (Esc)"],
  newInChat: ["new in the chat", "Neues im Chat"],
  newsTitle: ["A reply or a card arrived", "Eine Antwort oder eine Karte ist eingetroffen"],
  /** the count on the closed chat's button: messages of ended tasks not read yet */
  unreadTitle: [
    (n: number) => `${n} new ${n === 1 ? "message" : "messages"} about ended tasks`,
    (n: number) => `${n} neue ${plural(n, "Meldung", "Meldungen")} zu beendeten Aufträgen`,
  ],

  // ---- the open window's size ---------------------------------------------------------------------------------------
  sizeAria: ["Size of the chat window", "Größe des Chatfensters"],
  sizeTitle: [
    "Drag to change the size of the chat window, or use the arrow keys. Double click (or Enter): the default size",
    "Ziehen ändert die Größe des Chatfensters, ebenso die Pfeiltasten. Doppelklick (oder Eingabetaste): Standardgröße",
  ],
  sizeNow: [(w: number, h: number) => `${w} by ${h} pixels`, (w: number, h: number) => `${w} mal ${h} Pixel`],

  // ---- the message of an ended task ---------------------------------------------------------------------------------
  doneHead: [
    (state: string, title: string) => `${state === "failed" ? "Failed" : state === "stopped" ? "Stopped" : "Ready"}: ${title}`,
    (state: string, title: string) => `${state === "failed" ? "Fehlgeschlagen" : state === "stopped" ? "Angehalten" : "Fertig"}: ${title}`,
  ],
  doneFailed: [
    (error: string | null) => `The task ended without a result${error ? `: ${error}` : "."}`,
    (error: string | null) => `Der Auftrag endete ohne Ergebnis${error ? `: ${error}` : "."}`,
  ],
  doneStopped: ["The task was stopped before it had a result.", "Der Auftrag wurde angehalten, bevor ein Ergebnis vorlag."],
  donePlanMet: [(apt: string) => `The plan for ${apt} meets all criteria.`, (apt: string) => `Der Grundriss für ${apt} erfüllt alle Kriterien.`],
  donePlanUnmet: [
    (apt: string, lines: readonly string[]) => `The plan for ${apt} does not meet ${lines.length === 1 ? "1 criterion" : `${lines.length} criteria`}: ${lines.join(", ")}.`,
    (apt: string, lines: readonly string[]) => `Der Grundriss für ${apt} erfüllt ${lines.length} ${plural(lines.length, "Kriterium", "Kriterien")} nicht: ${lines.join(", ")}.`,
  ],
  /** neither: what its check says in its own words, or that there was none */
  donePlanCheck: [
    (apt: string, check: string | null) => `The plan for ${apt} ${check ? `was checked: ${check}` : "has not been checked against the criteria"}.`,
    (apt: string, check: string | null) => `Der Grundriss für ${apt} ${check ? `wurde geprüft: ${check}` : "wurde nicht gegen die Kriterien geprüft"}.`,
  ],
  /** several plans: how many meet all criteria */
  donePlansCheck: [
    (n: number, apts: string, met: number, unchecked: boolean) =>
      `${n} plans for ${apts}: ${unchecked ? "they have not been checked against the criteria" : met === n ? "all of them meet all criteria" : met === 0 ? "none of them meets all criteria" : `${met} of them ${met === 1 ? "meets" : "meet"} all criteria`}.`,
    (n: number, apts: string, met: number, unchecked: boolean) =>
      `${n} Grundrisse für ${apts}: ${unchecked ? "Sie wurden nicht gegen die Kriterien geprüft" : met === n ? "Sie erfüllen alle Kriterien" : met === 0 ? "Keiner erfüllt alle Kriterien" : `${met} davon ${met === 1 ? "erfüllt" : "erfüllen"} alle Kriterien`}.`,
  ],
  /** the task's own count of plans, where its sheet could not be read; null: not known */
  donePlans: [
    (n: number | null, apts: string) => (n === 0 ? `The task ended without a plan${apts ? ` for ${apts}` : ""}.` : n === null ? "The task has ended; its sheet has the result." : `It made ${n} ${n === 1 ? "plan" : "plans"}${apts ? ` for ${apts}` : ""}.`),
    (n: number | null, apts: string) => (n === 0 ? `Der Auftrag endete ohne Grundriss${apts ? ` für ${apts}` : ""}.` : n === null ? "Der Auftrag ist beendet; das Ergebnis steht auf seinem Auftragsblatt." : `${n} ${plural(n, "Grundriss wurde", "Grundrisse wurden")}${apts ? ` für ${apts}` : ""} erstellt.`),
  ],
  doneLines: [
    (n: number, knowledge: string) => (n ? `It proposes ${n} ${n === 1 ? "change" : "changes"} to the ${knowledge}.` : `It proposes no change to the ${knowledge}.`),
    (n: number, knowledge: string) => (n ? `${n} ${plural(n, "Änderung", "Änderungen")} an den ${knowledge} ${plural(n, "wird", "werden")} vorgeschlagen.` : `Es wird keine Änderung an den ${knowledge} vorgeschlagen.`),
  ],
  doneOther: ["The result is on the task's sheet.", "Das Ergebnis steht auf dem Auftragsblatt."],
  takeDesign: [(n: number) => (n === 1 ? "Use this design" : "Use these designs"), (n: number) => (n === 1 ? "Diesen Entwurf übernehmen" : "Diese Entwürfe übernehmen")],
  doneInUse: ["In use", "Wird verwendet"],
  openTaskSheet: [(sheet: string) => `Open the ${sheet}`, (_sheet: string) => `${NAMES_DE.sheet} öffnen`],
  notStored: [(error: string) => `Not stored: ${error}. Your message was not sent.`, (error: string) => `Nicht gespeichert: ${error}. Ihre Nachricht wurde nicht gesendet.`],

  // ---- the chips of the canvas context --------------------------------------------------------------------------------
  /** the step chip's label: the step by its name. The context sent keeps the English name, which the server checks. */
  chipStep: [(step: string) => step, (step: string) => STEP_DE[step] ?? step],
  chipStepTitle: [
    (step: string) => `The step shown, ${step}: the agent reads it with your message (click to leave it out)`,
    (step: string) => `Der gezeigte Schritt, ${STEP_DE[step] ?? step}: Der Agent liest ihn mit Ihrer Nachricht (Klick: weglassen)`,
  ],
  chipSubdivisionTitle: [
    (sid: string) => `The subdivision in use, ${sid}: the agent works on it (click to leave it out)`,
    (sid: string) => `Die verwendete Aufteilung, ${sid}: Der Agent arbeitet damit (Klick: weglassen)`,
  ],
  chipSelectionTitle: [(label: string, design: string) => `${label}, design ${design}`, (label: string, design: string) => `${label}, Entwurf ${design}`],
  chipSheet: [(sheet: string, id: string) => `${cap(sheet)} ${id}`, (_sheet: string, id: string) => `${NAMES_DE.sheet} ${id}`],
  chipSheetTitle: [(sheet: string, id: string) => `The ${sheet} of ${id} is open`, (_sheet: string, id: string) => `Das ${NAMES_DE.sheet} von ${id} ist geöffnet`],

  // ---- the task pill ------------------------------------------------------------------------------------------------
  pillRunTitle: [(words: string) => `${words}: the step band shows how far it is and stops it`, (words: string) => `${words}: Die Schrittleiste zeigt den Stand und hält an`],
  pillAsks: [(id: string) => `${id} asks you`, (id: string) => `${id} fragt Sie`],
  pillAgent: ["Studio agent: working", "Studio-Agent: arbeitet"],
  pillAgentTitle: [
    "The studio agent is answering your message: Open chat to follow it, Stop ends it",
    "Der Studio-Agent beantwortet Ihre Nachricht: Chat öffnen, um mitzulesen; „Stopp“ beendet die Antwort",
  ],
  pillWaits: [(id: string) => `${id} waits`, (id: string) => `${id} wartet`],
  pillWaitsTitle: [(head: string) => `${head}, waiting for a free agent`, (head: string) => `${head}, wartet auf einen freien Agenten`],
  pillFurnishing: [(n: number) => `Furnishing ${n}`, (n: number) => `Möblierung ${n}`],
  pillFurnishingTitle: [
    (n: number) => `The Furnisher furnishes ${n} apartment${n === 1 ? "" : "s"} after your edit`,
    (n: number) => `Der Furnisher möbliert ${n} ${plural(n, "Wohnung", "Wohnungen")} nach Ihrer Bearbeitung`,
  ],
  pillClickTitle: [(title: string) => `${title}\nClick to open the task list`, (title: string) => `${title}\nKlick: Auftragsliste öffnen`],
  pillAria: [
    (text: string, more: number) => `Running: ${text}${more ? `, ${more} more` : ""}. Open the task list`,
    (text: string, more: number) => `Läuft: ${text}${more ? `, ${more} weitere` : ""}. Auftragsliste öffnen`,
  ],

  // ---- the open history: its header ---------------------------------------------------------------------------------
  /** the eyebrow in two parts, the second bold: "Studio agent", "Studio-Agent" */
  agentHead: ["Studio ", "Studio-"],
  agentBold: ["agent", "Agent"],
  headIdle: ["talk, select, comment; it proposes, you confirm", "sprechen, auswählen, kommentieren; er schlägt vor, Sie bestätigen"],
  answering: [(since: string) => `answering · ${since}`, (since: string) => `antwortet · ${since}`],
  agentWorking: ["agent working", "Agent arbeitet"],
  knowledgeTitle: [
    (knowledge: string, performance: string) => `The project's ${knowledge}: goals, strategies, ${performance.toLowerCase()} (the criteria are in step 1)`,
    (_knowledge: string, _performance: string) => "Die Entwurfsvorgaben des Projekts: Ziele, Strategien, Kennwerte (die Kriterien stehen in Schritt 1)",
  ],
  clearTitle: [
    "Clear the chat and start a new conversation (earlier messages stay saved in the project; the agent keeps its project log)",
    "Chat leeren und ein neues Gespräch beginnen (frühere Nachrichten bleiben im Projekt gespeichert; der Agent behält sein Projektprotokoll)",
  ],
  clear: ["clear", "leeren"],

  // ---- the log --------------------------------------------------------------------------------------------------------
  emptyLead: [
    "Say what you want in plain words. Select apartments or rooms on the canvas, or pin comments, and they go with your message.",
    "Sagen Sie in einfachen Worten, was Sie möchten. Wählen Sie Wohnungen oder Räume auf der Zeichenfläche aus oder setzen Sie Kommentare; sie werden mit Ihrer Nachricht gesendet.",
  ],
  example1: ['"Design the 3-room apartments of floor 2, bedrooms to the courtyard."', "„Die 3-Zimmer-Wohnungen in Geschoss 2 entwerfen, Schlafzimmer zum Hof.“"],
  example2: ['"Find similar apartments in the archive for F1-04 and show me three."', "„Ähnliche Wohnungen im Archiv für F1-04 suchen und drei zeigen.“"],
  example3: ['"Add a rule: every bedroom at least 2.75 m wide."', "„Eine Regel hinzufügen: jedes Schlafzimmer mindestens 2,75 m breit.“"],
  working: [(since: string) => `working · ${since}`, (since: string) => `arbeitet · ${since}`],
  /** what the studio agent does now, the last four steps (server chatsteps.py): never a command */
  stepsLine: [(steps: readonly string[]) => stepsSaid(steps, 0), (steps: readonly string[]) => stepsSaid(steps, 1)],
  agentError: [(error: string) => `Studio agent: ${error}`, (error: string) => `Studio-Agent: ${error}`],

  // ---- a turn -------------------------------------------------------------------------------------------------------
  noAnswer: ["(no answer)", "(keine Antwort)"],
  stoppedDot: ["Stopped.", "Angehalten."],
  changesHead: [(n: number) => `${n} ${n === 1 ? "change" : "changes"} to the brief`, (n: number) => `${n} ${plural(n, "Änderung", "Änderungen")} an den Vorgaben`],
  changeMark: [(change: string) => MARK_EN[change] ?? change, (change: string) => MARK_DE[change] ?? change],
  /** the file of a changed line, as the list writes it */
  changeWhere: [(file: string) => file.toLowerCase(), (file: string) => file],
  fewer: ["fewer", "weniger"],
  allCount: [(n: number) => `all ${n}`, (n: number) => `alle ${n}`],
  ctrlZCanvas: ["Ctrl+Z on the canvas undoes it", "Strg+Z auf der Zeichenfläche macht es rückgängig"],
  answerPassed: [(jobs: readonly string[]) => `Your answer passed on to ${jobs.join(", ")}; the task goes on.`, (jobs: readonly string[]) => `Ihre Antwort wurde an ${jobs.join(", ")} weitergegeben; der Auftrag läuft weiter.`],
  savedResearch: ["Saved as research of the project:", "Als Recherche des Projekts gespeichert:"],
  openOverCanvas: [(id: string) => `Open ${id} over the canvas`, (id: string) => `${id} über der Zeichenfläche öffnen`],
  notTaken: [(what: string) => `Not taken: ${what}`, (what: string) => `Nicht übernommen: ${what}`],
  undoneList: [(what: string) => `Undone: ${what}`, (what: string) => `Rückgängig gemacht: ${what}`],
  costTitle: [(cost: string) => `This answer's own cost; the conversation so far: ${cost}`, (cost: string) => `Kosten dieser Antwort; das Gespräch bisher: ${cost}`],

  // ---- a job's card: the proposal -----------------------------------------------------------------------------------
  windowsOf: [(id: string) => `Windows of ${id}`, (id: string) => `Fenster von ${id}`],
  setByStudio: [
    "Set by the studio: the design step runs as the archive batch does; every other task gets its effort by the size of the task",
    "Vom Studio festgelegt: Der Entwurfsschritt läuft wie bei der Erzeugung des Archivs; jeder andere Auftrag erhält seinen Aufwand nach seinem Umfang",
  ],
  confirmCodex: ["Confirm the Codex task", "Codex-Auftrag bestätigen"],
  startWith: [(label: string) => `Start with ${label}`, (label: string) => `Mit ${label} starten`],
  confirm: ["Confirm", "Bestätigen"],
  confirmTitle: ["Your go for this task: it starts when an agent is free", "Ihre Freigabe für diesen Auftrag: Er beginnt, sobald ein Agent frei ist"],
  dismiss: ["Dismiss", "Verwerfen"],
  confirmAll: [(n: number) => `Confirm all ${n}`, (n: number) => `Alle ${n} bestätigen`],

  // ---- an option card and a question of a job's agent ---------------------------------------------------------------
  fromJob: [(id: string, title: string) => `from ${id} · ${title}`, (id: string, title: string) => `von ${id} · ${title}`],
  optionTitle: [
    (running: boolean, chosen: boolean, key: string) => (running ? "Waits until the studio agent has answered" : chosen ? "Chosen" : `Choose ${key}`),
    (running: boolean, chosen: boolean, key: string) => (running ? "Wartet, bis der Studio-Agent geantwortet hat" : chosen ? "Gewählt" : `${key} wählen`),
  ],
  asks: [
    (id: string, n: number, title: string) => `${id} asks${n > 1 ? ` (question ${n})` : ""} · ${title}`,
    (id: string, n: number, title: string) => `${id} fragt${n > 1 ? ` (Rückfrage ${n})` : ""} · ${title}`,
  ],
  then: [(what: string) => `Then: ${what}`, (what: string) => `Danach: ${what}`],
  pickTitle: [(key: string) => `Pick ${key}, add words if you like, then Answer`, (key: string) => `${key} wählen, bei Bedarf Text hinzufügen, dann „Antworten“`],
  yourWords: ["Your words (optional with a choice)", "Ihr Text (bei einer Auswahl optional)"],
  yourAnswer: ["Your answer", "Ihre Antwort"],
  answer: ["Answer", "Antworten"],
  sameAgentGoesOn: ["The same agent goes on with your answer. You can also answer in the chat.", "Derselbe Agent arbeitet mit Ihrer Antwort weiter. Sie können auch im Chat antworten."],
  stoppedBeforeAnswer: ["The task was stopped before you answered.", "Der Auftrag wurde angehalten, bevor Sie geantwortet haben."],
  notAnswered: ["Not answered.", "Nicht beantwortet."],

  // ---- the lines under a reply: settings, what the agent set up on the screen, a part's card --------------------------
  settingsChanged: [(id: string) => `Changed the studio's settings (${id}).`, (id: string) => `Einstellungen des Studios geändert (${id}).`],
  settingsUnreadable: [
    (id: string) => `Changed the studio's settings (${id}); the change could not be read.`,
    (id: string) => `Einstellungen des Studios geändert (${id}); die Änderung konnte nicht gelesen werden.`,
  ],
  undoneWord: ["undone", "rückgängig gemacht"],
  changedAgain: [
    (again: readonly { key: string; by: string | null }[]) => `changed again since (${again.map((x) => (x.by ? `${x.key} by ${x.by}` : x.key)).join(", ")})`,
    (again: readonly { key: string; by: string | null }[]) => `seitdem erneut geändert (${again.map((x) => (x.by ? `${x.key} durch ${x.by}` : x.key)).join(", ")})`,
  ],
  putBackTitle: [(id: string) => `Put back the values ${id} changed, for the whole studio`, (id: string) => `Die von ${id} geänderten Werte zurücksetzen, für das ganze Studio`],
  notDone: [(why: string) => ` not done: ${why}`, (why: string) => ` nicht ausgeführt: ${why}`],
  notNow: ["Not now", "Nicht jetzt"],
  notNowDot: ["Not now.", "Nicht jetzt."],

  // ---- the change cards -----------------------------------------------------------------------------------------------
  changeKind: [(kind: ChangeKind) => KIND_EN[kind], (kind: ChangeKind) => KIND_DE[kind]],
  /** "rule 3.2" for a rule given by its number, the passage as it was written otherwise (as studio/changeCommands.ts) */
  ruleWords: [(rule: string) => (/^[0-9]/.test(rule) ? `rule ${rule}` : rule), (rule: string) => (/^[0-9]/.test(rule) ? `Regel ${rule}` : rule)],
  changeHead: [(kind: string, rule: string | null) => `Change · ${kind}${rule ? ` · ${rule}` : ""}`, (kind: string, rule: string | null) => `Änderung · ${kind}${rule ? ` · ${rule}` : ""}`],
  runWaits: ["Apply the cards above first, or put them aside.", "Bitte zuerst die Karten darüber übernehmen oder zurückstellen."],
  notApplied: [
    (outcome: string | null | undefined) => `Not applied: ${outcome ?? "it could not be applied."}`,
    (outcome: string | null | undefined) => `Nicht übernommen: ${outcome ?? "Die Änderung konnte nicht übernommen werden."}`,
  ],
  nothingBefore: ["Nothing changes before this click", "Vor diesem Klick ändert sich nichts"],
  tryAgain: ["Try again", "Erneut versuchen"],
  apply: ["Apply", "Übernehmen"],
  applying: ["Applying ...", "Wird übernommen ..."],
  appliedDot: ["Applied.", "Übernommen."],
  applyAllStopped: [
    (applied: number, of: number, why: string) => `Apply all stopped after ${applied} of ${of}: ${why}`,
    (applied: number, of: number, why: string) => `„Alle übernehmen“ hielt nach ${applied} von ${of} an: ${why}`,
  ],
  anotherApplying: ["Another change is being applied.", "Eine andere Änderung wird gerade übernommen."],
  groupHead: [
    (mix: boolean, n: number) => `${mix ? "Apartment mix from a document" : "Criteria from a document"} · ${n} ${n === 1 ? "change" : "changes"}`,
    (mix: boolean, n: number) => `${mix ? "Wohnungsmix aus einem Dokument" : "Kriterien aus einem Dokument"} · ${n} ${plural(n, "Änderung", "Änderungen")}`,
  ],
  applyAllDocTitle: [
    "Applies the open cards of this document in their order and stops at the first that does not apply",
    "Übernimmt die offenen Karten dieses Dokuments der Reihe nach und hält bei der ersten an, die sich nicht übernehmen lässt",
  ],
  applyAllTitle: [
    "Applies the open cards in their order and stops at the first that does not apply",
    "Übernimmt die offenen Karten der Reihe nach und hält bei der ersten an, die sich nicht übernehmen lässt",
  ],
  applyAll: [(n: number) => `Apply all ${n}`, (n: number) => `Alle ${n} übernehmen`],

  // ---- the table of a regulation check (the design in use against the rules of a document) ----------------------------
  rulesVerified: ["Rules from the copy the Design Studio holds, checked.", "Regeln aus der Fassung, die dem Design Studio vorliegt, geprüft."],
  rulesRead: ["Rules as the studio agent read them in the document, not verified.", "Regeln, wie der Studio-Agent sie im Dokument gelesen hat, nicht überprüft."],
  notCheckedWhy: [
    (criterion: boolean, why: string | null) => (criterion ? `Not checked: ${why ?? "no check reads this line"}` : `No check in the Design Studio${why ? `: ${why}` : ""}`),
    (criterion: boolean, why: string | null) => (criterion ? `Nicht geprüft: ${why ?? "keine Prüfung liest diese Zeile"}` : `Keine Prüfung im Design Studio${why ? `: ${why}` : ""}`),
  ],
  notChecked: ["not checked", "nicht geprüft"],
  ruleAloneTitle: [
    (picked: boolean) => (picked ? "Shown alone on the plan: click for all rules again" : "Show only this rule on the plan"),
    (picked: boolean) => (picked ? "Allein im Grundriss gezeigt: Ein Klick zeigt wieder alle Regeln" : "Nur diese Regel im Grundriss anzeigen"),
  ],
  passTitle: [
    (pass: number, n: number, fail: number, unknown: number) => `${pass} of ${n} interiors in use pass, ${fail} fail${unknown ? `, ${unknown} not measured` : ""}`,
    (pass: number, n: number, fail: number, unknown: number) => `${pass} von ${n} eingesetzten Grundrissen bestehen, ${fail} nicht${unknown ? `, ${unknown} nicht gemessen` : ""}`,
  ],
  failing: [(n: number) => `${n} failing`, (n: number) => `${n} nicht bestanden`],
  clickSelects: ["Click selects the apartment on the plan", "Ein Klick wählt die Wohnung im Grundriss"],
  complianceHead: [(document: string) => `Compliance · ${document}`, (document: string) => `Regelprüfung · ${document}`],
  showSwitchTitle: [
    (on: boolean) => (on ? "On: the failing apartments and rooms are marked on the plan" : "Off: click to mark the failing apartments and rooms on the plan"),
    (on: boolean) => (on ? "Ein: Die Wohnungen und Räume, die nicht bestehen, sind im Grundriss markiert" : "Aus: Ein Klick markiert die Wohnungen und Räume, die nicht bestehen, im Grundriss"),
  ],
  showSwitchAria: [(on: boolean) => `Show on the plan: ${on ? "on" : "off"}`, (on: boolean) => `Im Grundriss anzeigen: ${on ? "ein" : "aus"}`],
  showOnPlan: ["Show on the plan", "Im Grundriss anzeigen"],
  staleNote: ["Made before the last change of the criteria or the interiors in use.", "Erstellt vor der letzten Änderung der Kriterien oder der eingesetzten Grundrisse."],
  ruleAloneNote: [
    (rule: string | null) => (rule !== null ? `Rule ${rule} alone is on the plan: click it again for all rules.` : "A click on a rule shows only that rule on the plan."),
    (rule: string | null) => (rule !== null ? `Nur Regel ${rule} ist im Grundriss gezeigt: Ein weiterer Klick zeigt wieder alle Regeln.` : "Ein Klick auf eine Regel zeigt nur diese Regel im Grundriss."),
  ],
  checkedBy: [
    (reading: string) => `${reading} Checked by the Design Studio's own checks on the interiors in use. Nothing was changed.`,
    (reading: string) => `${reading} Geprüft mit den eigenen Prüfungen des Design Studio an den eingesetzten Grundrissen. Es wurde nichts geändert.`,
  ],
  summaryNoCheck: ["None of the document's rules has a check in the Design Studio.", "Für keine Regel des Dokuments gibt es eine Prüfung im Design Studio."],
  summaryNoInterior: ["No interior is in use yet, so nothing was checked.", "Es ist noch kein Grundriss eingesetzt, daher wurde nichts geprüft."],
  summaryNoMeasure: ["The interiors in use have no stored measurements, so nothing was checked.", "Zu den eingesetzten Grundrissen sind keine Messwerte gespeichert, daher wurde nichts geprüft."],
  summary: [
    (pass: number, measured: number, checked: number) =>
      `${pass} of ${measured} ${plural(measured, "interior", "interiors")} in use ${plural(pass, "meets", "meet")} ${checked === 1 ? "the one rule checked" : `all ${checked} rules checked`}.`,
    (pass: number, measured: number, checked: number) =>
      `${pass} von ${measured} eingesetzten ${plural(measured, "Grundriss", "Grundrissen")} ${pass === 1 ? "erfüllt" : "erfüllen"} ${checked === 1 ? "die eine geprüfte Regel" : `alle ${checked} geprüften Regeln`}.`,
  ],
  noteNoCheck: [
    (n: number) => `${n} ${plural(n, "rule has", "rules have")} no check in the Design Studio and ${plural(n, "is", "are")} not counted.`,
    (n: number) => `${n} ${plural(n, "Regel hat", "Regeln haben")} keine Prüfung im Design Studio und ${plural(n, "wird", "werden")} nicht gezählt.`,
  ],
  noteUnknown: [(n: number) => `${n} ${plural(n, "interior is", "interiors are")} not measured.`, (n: number) => `${n} ${plural(n, "Grundriss ist", "Grundrisse sind")} nicht gemessen.`],
  noteLocked: [
    (ids: readonly string[]) => `Locked, ${plural(ids.length, "does", "do")} not comply: ${ids.join(", ")}. A run keeps a locked apartment as it is.`,
    (ids: readonly string[]) => `Gesperrt, ${plural(ids.length, "erfüllt", "erfüllen")} die Kriterien nicht: ${ids.join(", ")}. Ein Durchlauf lässt eine gesperrte Wohnung unverändert.`,
  ],
  noteLeftOut: [(items: string) => `Without an interior in use: ${items}.`, (items: string) => `Ohne eingesetzten Grundriss: ${items}.`],
  noteKept: [
    (ids: readonly string[]) => `Not made anew: the last run of Apartments placed no interior for ${ids.join(", ")}, so ${plural(ids.length, "it keeps its", "they keep their")} earlier one.`,
    (ids: readonly string[]) => `Nicht neu erstellt: Der letzte Durchlauf von Wohnungen hat für ${ids.join(", ")} keinen Grundriss eingesetzt, daher ${plural(ids.length, "bleibt der frühere", "bleiben die früheren")} erhalten.`,
  ],
  /** a measured number against its limit: "2.5 against 2.75 m" */
  against: [
    (measured: string, limit: string, unit: string | null) => `${measured} against ${limit}${unit ? ` ${unit}` : ""}`,
    (measured: string, limit: string, unit: string | null) =>
      unit === "times" ? `${de(measured)}-fach gegenüber ${de(limit)}-fach` : `${de(measured)} gegenüber ${de(limit)}${unit ? ` ${AGAINST_UNIT_DE[unit] ?? unit}` : ""}`,      // not-text: the unit as the check sends it
  ],
  roomWord: ["room", "Raum"],

  // ---- the card of a tool an agent proposed ---------------------------------------------------------------------------
  toolFrom: [(id: string, job: string, title: string | null | undefined) => `${id} from ${job}${title ? ` · ${title}` : ""}`, (id: string, job: string, title: string | null | undefined) => `${id} von ${job}${title ? ` · ${title}` : ""}`],
  toolFor: ["A tool for the project:", "Ein Werkzeug für das Projekt:"],
  thDesign: ["Design", "Entwurf"],
  thAgent: ["Worked out by the agent", "Vom Agenten ermittelt"],
  thScript: ["The script", "Das Skript"],
  notMet: ["not met", "nicht erfüllt"],
  checksLine: [
    (status: string, designs: number, open: boolean) => `${status}${designs ? ` · run on ${designs} designs` : ""} · ${open ? "hide" : "show"} the checks`,
    (status: string, designs: number, open: boolean) => `${status}${designs ? ` · an ${designs} ${plural(designs, "Entwurf", "Entwürfen")} ausgeführt` : ""} · Prüfungen ${open ? "ausblenden" : "anzeigen"}`,
  ],
  checkOk: [(ok: boolean) => (ok ? "ok" : "failed"), (ok: boolean) => (ok ? "ok" : "fehlgeschlagen")],
  scriptToggle: [(open: boolean) => `${open ? "hide" : "show"} the script`, (open: boolean) => `Skript ${open ? "ausblenden" : "anzeigen"}`],
  scriptRunToggle: [(open: boolean) => (open ? "hide" : "script and output"), (open: boolean) => (open ? "ausblenden" : "Skript und Ausgabe")],
  addToolTitle: [
    (performance: string, tasks: string) => `Add it to this project's toolbox: it computes the line for every design, the ${performance} and later ${tasks.toLowerCase()} use it`,
    (_performance: string, _tasks: string) => "Zum Werkzeugkasten dieses Projekts hinzufügen: Es berechnet die Zeile für jeden Entwurf; die Kennwerte und spätere Aufträge verwenden es",
  ],
  addToToolbox: ["Add to toolbox", "Zum Werkzeugkasten hinzufügen"],
  toolAdded: [(tag: string) => `Added to the toolbox as ${tag}`, (tag: string) => `Als ${tag} zum Werkzeugkasten hinzugefügt`],
  toolBroken: [(error: string | undefined) => `This card could not be read${error ? `: ${error}` : ""}`, (error: string | undefined) => `Diese Karte konnte nicht gelesen werden${error ? `: ${error}` : ""}`],
  toolChecksFailed: [
    (failed: number, all: number) => `${failed} of ${all} checks failed, so it cannot be added`,
    (failed: number, all: number) => `${failed} von ${all} Prüfungen fehlgeschlagen, daher kann es nicht hinzugefügt werden`,
  ],
  toolChecksPassed: [
    (replaces: number | null, version: number) => (replaces ? `All checks passed; it would replace version ${replaces} as version ${version}` : "All checks passed"),
    (replaces: number | null, version: number) => (replaces ? `Alle Prüfungen bestanden; es würde Version ${replaces} als Version ${version} ersetzen` : "Alle Prüfungen bestanden"),
  ],
  toolLineNew: [
    (criteria: boolean, line: string) => `A new ${criteria ? "criteria" : "measures"} line: ${line}`,
    (criteria: boolean, line: string) => `Eine neue Zeile der ${criteria ? "Kriterien" : "Kennwerte"}: ${line}`,
  ],
  toolLine: [
    (criteria: boolean, title: string | null, id: string) => `The ${criteria ? "criteria" : "measures"} line ${title ? `"${title}"` : id}`,
    (criteria: boolean, title: string | null, id: string) => `Die Zeile ${title ? `„${title}“` : id} der ${criteria ? "Kriterien" : "Kennwerte"}`,
  ],
  toolNone: ["none", "kein Wert"],
  yes: ["yes", "ja"],
  no: ["no", "nein"],
  toolError: [(error: string) => `error: ${error}`, (error: string) => `Fehler: ${error}`],
  projectTool: [(tool: string) => `the project's tool ${tool}`.trim(), (tool: string) => `Werkzeug des Projekts ${tool}`.trim()],
  scriptComputed: [
    (name: string, run: number | undefined) => `computed by the agent's own script ${name} (run ${run})`,
    (name: string, run: number | undefined) => `vom eigenen Skript des Agenten berechnet: ${name} (Durchlauf ${run})`,
  ],
  scriptClaimed: [
    (name: string, run: number | undefined, problem: string | undefined) => `marked as the agent's script ${name} (run ${run}), but ${problem ?? "that run was not found"}: shown as the agent's judgement`,
    (name: string, run: number | undefined, problem: string | undefined) => `als Skript des Agenten gekennzeichnet: ${name} (Durchlauf ${run}), aber ${problem ?? "dieser Durchlauf wurde nicht gefunden"}: als Einschätzung des Agenten gezeigt`,
  ],

  // ---- the documents of a message: uploads and research ---------------------------------------------------------------
  refused: ["This kind of file cannot be read by the agents yet; save it as PDF or as a picture", "Diese Art von Datei können die Agenten noch nicht lesen; bitte als PDF oder als Bild speichern"],
  fileRefused: [(name: string, why: string) => `${name}: ${why}`, (name: string, why: string) => `${name}: ${why}`],
  fileTooLarge: [(name: string, mb: number) => `${name} is larger than ${mb} MB`, (name: string, mb: number) => `${name} ist größer als ${mb} MB`],
  fileEmpty: [(name: string) => `${name} is empty`, (name: string) => `${name} ist leer`],
  tooManyFiles: [(name: string, max: number) => `${name}: at most ${max} files go with one message`, (name: string, max: number) => `${name}: höchstens ${max} Dateien pro Nachricht`],
  fileUnreadable: ["the file could not be read", "die Datei konnte nicht gelesen werden"],
  researchTitle: [(id: string, title: string) => `Research ${id}: ${title}`, (id: string, title: string) => `Recherche ${id}: ${title}`],
  kindPdf: [
    (pages: number | null | undefined) => (pages != null ? `PDF, ${pages} page${pages === 1 ? "" : "s"}` : "PDF"),
    (pages: number | null | undefined) => (pages != null ? `PDF, ${pages} ${plural(pages, "Seite", "Seiten")}` : "PDF"),
  ],
  kindOther: [(kind: string) => kind, (kind: string) => (kind === "picture" ? "Bild" : kind === "text" ? "Text" : kind)],
  sizeMb: [(mb: number) => `${mb.toFixed(1)} MB`, (mb: number) => `${num(mb, 1, "de")} MB`],
  researchBy: [(task: string, job: string | null | undefined) => (job ? `${task} ${job}` : "saved by the studio agent"), (_task: string, job: string | null | undefined) => (job ? `${NAMES_DE.task} ${job}` : "vom Studio-Agenten gespeichert")],

  // ---- the research sheet -------------------------------------------------------------------------------------------
  research: ["Research", "Recherche"],
  asked: ["Asked", "Gefragt"],

  /** what the studio agent set up on the screen, a line under its reply (ui/UiLines.tsx): English as the server words it,
   *  German from the command itself (studio/uiCommands.ts) */
  uiDone: [(c: UiCommand) => c.words, (c: UiCommand) => uiDoneDe(c)],

  // ---- what the page answers when the studio agent's commands run (ui/App.tsx; the line "not done: ...") --------------
  projectGone: ["the project is no longer open", "das Projekt ist nicht mehr geöffnet"],
  projectNotHere: ["The project is not open in this page.", "Das Projekt ist auf dieser Seite nicht geöffnet."],
  projectRefuses: ["the project no longer takes this change", "das Projekt nimmt diese Änderung nicht mehr an"],
  oneSourceStays: ["at least one source must stay on", "mindestens eine Quelle muss aktiv bleiben"],
  uiNoVariants: ["there are no variants to show yet", "es gibt noch keine Varianten zu zeigen"],
  uiFloorNotPlan: ["a floor is picked in the plan, and the plan is not shown", "ein Geschoss wird im Grundriss gewählt, und der Grundriss wird nicht gezeigt"],
  uiNoPicker: ["the plan shows no floor picker now", "der Grundriss zeigt gerade keine Geschosswahl"],
  uiOneFloor: ["the building has one floor", "das Gebäude hat ein Geschoss"],
  uiFloors: [(n: number) => `the building has ${n} floors`, (n: number) => `das Gebäude hat ${n} ${plural(n, "Geschoss", "Geschosse")}`],
  uiZoomNotPlan: ["the zoom levels belong to the plan, and the plan is not shown", "die Zoomstufen gehören zum Grundriss, und der Grundriss wird nicht gezeigt"],
  uiNoSize: ["the plan has no size yet", "der Grundriss hat noch keine Größe"],
  uiNotInShown: [
    (ids: readonly string[]) => `${ids.join(", ")} ${ids.length > 1 ? "are" : "is"} not in the floor plan shown`,
    (ids: readonly string[]) => `${ids.join(", ")} ${ids.length > 1 ? "sind" : "ist"} nicht im gezeigten Geschossgrundriss`,
  ],
  uiNothingToMeasure: ["there is no floor plan in use, so nothing to measure", "es wird kein Geschossgrundriss verwendet, daher gibt es nichts zu messen"],
  uiNoMeasure: [(name: string) => `the Performance panel has no measure ${name} for what is shown`, (name: string) => `die Seitenleiste Kennwerte hat für das Gezeigte keinen Kennwert ${name}`],
  uiNoAnswer: ["the Performance panel gave no answer in time", "die Seitenleiste Kennwerte hat nicht rechtzeitig geantwortet"],
  uiNoValues: [(name: string) => `${name} has no values to pick a range from yet`, (name: string) => `${name} hat noch keine Werte, aus denen ein Bereich gewählt werden kann`],
  uiNothingInRange: [(name: string) => `${name} is shown, but nothing lies in that range`, (name: string) => `${name} wird gezeigt, aber in diesem Bereich liegt nichts`],
  uiLookSetBut: [(why: string) => `the look is set, but ${lowerFirst(why)}`, (why: string) => `die Darstellung ist eingestellt, aber: ${why}`],
  uiNoTable: ["there is no compliance table in the chat", "im Chat steht keine Tabelle der Regelprüfung"],
  /** a reason another part words as a sentence, inside the line "not done: ..." */
  uiReason: [(why: string) => lowerFirst(why).replace(/\.$/, ""), (why: string) => why.replace(/\.$/, "")],
  uiShowsOncePlan: ["it is set, and shows once the plan is shown", "es ist eingestellt und erscheint, sobald der Grundriss gezeigt wird"],

  // ---- what a change card says once it ran, or why it did not apply (ui/App.tsx) ------------------------------------
  chWaits: [
    (what: "run" | "agent" | "plan") => (what === "run" ? "Waits until the run has ended." : what === "agent" ? "Waits until the studio agent has answered." : "Waits until the floor plan is taken."),
    (what: "run" | "agent" | "plan") => (what === "run" ? "Wartet, bis der Durchlauf beendet ist." : what === "agent" ? "Wartet, bis der Studio-Agent geantwortet hat." : "Wartet, bis der Geschossgrundriss übernommen ist."),
  ],
  chRunGoing: ["a run is going", "ein Durchlauf läuft"],
  chNothingToRun: ["every step is up to date, so there is nothing to run", "alle Schritte sind aktuell, daher gibt es nichts zu berechnen"],
  chRunWould: [
    (plan: readonly string[], only: readonly string[]) => `the Run button would run ${listEn(plan)} now, not ${listEn(only)} alone: the steps have changed since this card was made`,
    (plan: readonly string[], only: readonly string[]) => `„Berechnen“ würde jetzt ${listDe(plan)} berechnen, nicht nur ${listDe(only)}: Die Schritte haben sich geändert, seit diese Karte erstellt wurde`,
  ],
  chFloorNeeds: ["Floor needs the building first: the Design Brief says what is missing", "Geschoss braucht zuerst das Gebäude: Die Entwurfsvorgaben zeigen, was fehlt"],
  chStarted: [(steps: readonly string[]) => `Started: ${listEn(steps)}. The Run bar shows how far it is.`, (steps: readonly string[]) => `Gestartet: ${listDe(steps)}. Die Schrittleiste zeigt den Stand.`],
  chBuildingLocked: ["the building cannot be changed now", "das Gebäude kann jetzt nicht geändert werden"],
  chStoreysRange: [(lo: number, hi: number) => `the storeys go from ${lo} to ${hi}`, (lo: number, hi: number) => `die Geschosse reichen von ${lo} bis ${hi}`],
  chPerCoreRange: [(lo: number, hi: number) => `the apartments per core go from ${lo} to ${hi}`, (lo: number, hi: number) => `die Wohnungen je Kern reichen von ${lo} bis ${hi}`],
  chCorridorRange: [(lo: number, hi: number) => `the corridor width goes from ${lo} to ${hi} m`, (lo: number, hi: number) => `die Flurbreite reicht von ${de(lo)} bis ${de(hi)} m`],
  chMixTypes: [(types: readonly string[]) => `the mix of this building has the types ${listEn(types)}`, (types: readonly string[]) => `der Wohnungsmix dieses Gebäudes hat die Typen ${listDe(types.map((x) => aptType(x, "de")))}`],
  chBuildingNotSaved: ["the building was not saved", "das Gebäude wurde nicht gespeichert"],
  chLocksKept: ["the locks were kept, so the building stays as it is", "die Sperren wurden behalten, das Gebäude bleibt daher unverändert"],
  chBuildingStarted: [
    (now: string, was: string) => `Building ${now} started, a copy of ${was}, with the change. Floor, Apartments and Walls are empty until they run for it.`,
    (now: string, was: string) => `Gebäude ${now} begonnen, eine Kopie von ${was}, mit der Änderung. Die Schritte Geschoss, Wohnungen und Wände sind leer, bis sie dafür berechnet werden.`,
  ],
  chBuildingHas: [(now: string) => `Building ${now} has the change. Floor runs for it with the next Run.`, (now: string) => `Gebäude ${now} enthält die Änderung. Der Schritt Geschoss wird dafür beim nächsten Durchlauf berechnet.`],
  /** why the Options panel is off, as another part words it in a sentence */
  chOptionsOff: [(why: string) => lowerFirst(why), (why: string) => why],
  chNotAmong: [
    (n: number) => `the Options panel lists ${n} generated floor plans now, and this one is not among them`,
    (n: number) => `die Seitenleiste Varianten führt jetzt ${n} generierte ${plural(n, "Geschossgrundriss", "Geschossgrundrisse")} auf, und dieser ist nicht darunter`,
  ],
  chNoGenerated: [
    "the Options panel lists no generated floor plan now: Floor has to run first",
    "die Seitenleiste Varianten führt jetzt keinen generierten Geschossgrundriss auf: Zuerst muss Geschoss berechnet werden",
  ],
  chPlanInUse: [(label: string) => `floor plan ${label} is the one in use`, (label: string) => `Geschossgrundriss ${label} wird bereits verwendet`],
  chNoPlan: [(id: string) => `the project has no floor plan ${id}`, (id: string) => `das Projekt hat keinen Geschossgrundriss ${id}`],
  chIsPlanInUse: [(id: string) => `${id} is the floor plan in use`, (id: string) => `${id} ist der verwendete Geschossgrundriss`],
  chPlanNotTaken: ["the floor plan was not taken", "der Geschossgrundriss wurde nicht übernommen"],
  chPlanNow: [
    (now: string, id: string) => `${now} (${id}) is the floor plan in use. Apartments and Walls are empty until they run for it.`,
    (now: string, id: string) => `${now} (${id}) ist der verwendete Geschossgrundriss. Die Schritte Wohnungen und Wände sind leer, bis sie dafür berechnet werden.`,
  ],
  /** the message line after a walls proposal was accepted, and after an earlier floor plan was taken into use again */
  jobsDone: [
    (ids: readonly string[], sheet: string) => `${ids.join(", ")} done: open the ${sheet} from its message to see the result`,
    (ids: readonly string[], _sheet: string) => `${ids.join(", ")} abgeschlossen: Das Auftragsblatt aus der Nachricht öffnen, um das Ergebnis zu sehen`,
  ],
  wallsSetAside: [(job: string) => `${job}'s walls are set aside: nothing changed`, (job: string) => `Die Wände von ${job} sind zurückgestellt: nichts geändert`],
  acceptedOption: [(option: string, job: string) => `Accepted option ${option} of ${job}`, (option: string, job: string) => `Variante ${option} von ${job} übernommen`],
  inUseAgainSteps: [(id: string) => `${id} is in use again: the steps after it show what belongs to it`, (id: string) => `${id} wird wieder verwendet: Die Schritte danach zeigen, was dazu gehört`],
  inUseAgainMade: [(id: string) => `${id} is in use again, with what was made for it`, (id: string) => `${id} wird wieder verwendet, mit allem, was dafür erstellt wurde`],
  chPlanAgain: [(now: string) => `${now} is the floor plan in use again, with what was made for it.`, (now: string) => `${now} ist wieder der verwendete Geschossgrundriss, mit allem, was dafür erstellt wurde.`],
  chAptNotIn: [(apartment: string) => `${apartment} is not in the floor plan in use`, (apartment: string) => `${apartment} ist nicht im verwendeten Geschossgrundriss`],
  chDesignInUse: [(design: string, apartment: string) => `${design} is the interior in use of ${apartment}`, (design: string, apartment: string) => `${design} ist in ${apartment} bereits eingesetzt`],
  chDesignNotListed: [
    (design: string, apartment: string) => `${design} is not among the interiors listed for ${apartment}`,
    (design: string, apartment: string) => `${design} ist nicht unter den für ${apartment} aufgeführten Grundrissen`,
  ],
  chDesignNotUsed: [(design: string) => `${design} was not put in use`, (design: string) => `${design} wurde nicht übernommen`],
  chDesignNow: [(design: string, apartment: string) => `${design} is in use for ${apartment}. Walls is out of date.`, (design: string, apartment: string) => `${design} ist in ${apartment} eingesetzt. Der Schritt Wände ist veraltet.`],
  chSettingsNotRead: ["the steps' settings are not read yet", "die Einstellungen der Schritte sind noch nicht gelesen"],
  chWallsTolerance: [
    (tolerance: number) => `Walls' tolerance is ${tolerance} %. Nothing ran: Run makes Walls with it.`,
    (tolerance: number) => `Die Toleranz des Schritts Wände beträgt ${de(tolerance)} %. Es wurde nichts berechnet: Erst „Berechnen“ wendet sie auf den Schritt Wände an.`,
  ],
  chApartmentsSettings: [
    "The Apartments card has the new settings. Nothing ran: Run makes Apartments with them.",
    "Die Karte Wohnungen hat die neuen Einstellungen. Es wurde nichts berechnet: Erst „Berechnen“ wendet sie auf den Schritt Wohnungen an.",
  ],
  chBriefRefused: ["the Design Brief did not take the change", "die Entwurfsvorgaben haben die Änderung nicht übernommen"],
  chCriterionOn: [(on: boolean) => `The criterion is ${on ? "on" : "off"} in the Design Brief.`, (on: boolean) => `Das Kriterium ist in den Entwurfsvorgaben ${on ? "aktiv" : "nicht aktiv"}.`],
  chCriterionNumber: [(value: string) => `The criterion's number is ${value} in the Design Brief.`, (value: string) => `Der Zahlenwert des Kriteriums beträgt in den Entwurfsvorgaben jetzt ${de(value)}.`],
  chRoomTypeAllowed: [(on: boolean) => `The table Room types ${on ? "allows" : "no longer allows"} this type.`, (on: boolean) => `Die Tabelle Raumtypen lässt diesen Typ ${on ? "zu" : "nicht mehr zu"}.`],
  chRoomTypeCell: [(value: string | number) => `The table Room types has ${value} in this cell.`, (value: string | number) => `In dieser Zelle der Tabelle Raumtypen steht jetzt ${de(value)}.`],
  chAreasStarted: [
    (type: string, min: number, target: number, max: number, now: string, was: string) =>
      `${type} has ${min} / ${target} / ${max} m². Building ${now} started, a copy of ${was}: Floor, Apartments and Walls are empty until they run for it.`,
    (type: string, min: number, target: number, max: number, now: string, was: string) =>
      `Flächen für ${aptType(type, "de")}: ${de(min)} / ${de(target)} / ${de(max)} m². Gebäude ${now} begonnen, eine Kopie von ${was}: Die Schritte Geschoss, Wohnungen und Wände sind leer, bis sie dafür berechnet werden.`,
  ],
  chAreasNext: [
    (type: string, min: number, target: number, max: number, now: string) => `${type} has ${min} / ${target} / ${max} m². Floor runs for building ${now} with the next Run.`,
    (type: string, min: number, target: number, max: number, now: string) => `Flächen für ${aptType(type, "de")}: ${de(min)} / ${de(target)} / ${de(max)} m². Der Schritt Geschoss wird für Gebäude ${now} beim nächsten Durchlauf berechnet.`,
  ],
  chNotInPlan: [
    (ids: readonly string[]) => `${listEn(ids)} ${ids.length > 1 ? "are" : "is"} not in the floor plan in use`,
    (ids: readonly string[]) => `${listDe(ids)} ${ids.length > 1 ? "sind" : "ist"} nicht im verwendeten Geschossgrundriss`,
  ],
  chLockedAlready: [
    (ids: readonly string[], locked: boolean) => `${listEn(ids)} ${ids.length > 1 ? "were" : "was"} ${locked ? "locked" : "unlocked"} already.`,
    (ids: readonly string[], locked: boolean) => `${listDe(ids)} ${ids.length > 1 ? "waren" : "war"} bereits ${locked ? "gesperrt" : "entsperrt"}.`,
  ],
  chLocksNotChanged: ["the locks were not changed", "die Sperren wurden nicht geändert"],
  chLocked: [
    (ids: readonly string[], locked: boolean) => `${locked ? "Locked" : "Unlocked"}: ${listEn(ids)}. Ctrl+Z undoes it.`,
    (ids: readonly string[], locked: boolean) => `${locked ? "Gesperrt" : "Entsperrt"}: ${listDe(ids)}. Strg+Z macht es rückgängig.`,
  ],
});
