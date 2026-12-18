// More of the Design Brief's texts, English and German (texts/brief.ts holds the panel itself): the Documents panel with
// its three parts (the architect's files, the research, the tools of this project), a project tool's verdict beside a
// check, the note of the one undo for a change of the building, what picking another building in the city did, the 3D
// view's menu line and storey picker, the cost word of a criterion in a mix, and what Generate says when it ends. See
// common.ts for how the texts of the page are laid out.
//
// The German follows ui's glossary: a support is "Auflager", a core "Kern", the outline "Umriss", the grid "Raster",
// a subdivision "Aufteilung", a job "Auftrag", research "Recherche". The note of an undo is a short phrase without a
// verb's subject ("moved Core 1", "Kern 1 verschoben"): another part writes what stands before it. A line another part
// words (a server's sentence, an address, a tool's name) comes in as a value and stays as it was written.
import { list, plural, texts } from "@spatialtimber/ui/src/lang";

type CoreTypeId = "stair-wrap" | "twin-lift";
type Cost = "stored" | "run" | "build";
type CheckState = "met" | "not met" | "no verdict" | "could not run" | "computing";

/** a number as the English page writes it, with the decimal comma */
const de = (v: number | string): string => String(v).replace(".", ",");
/** a core's name as the building holds it ("Core 2"), in German */
const kern = (name: string): string => name.replace(/^Core (\d+)$/, "Kern $1");
const lowerFirst = (s: string): string => `${s.charAt(0).toLowerCase()}${s.slice(1)}`;
const upperFirst = (s: string): string => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;
const listEn = (xs: readonly string[]): string => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

const CORE_TYPE_DE: Record<CoreTypeId, string> = { "stair-wrap": "L-Treppe", "twin-lift": "gerade Treppe" };
const COST_EN: Record<Cost, string> = { stored: "stored", run: "per run", build: "to build" };
const COST_DE: Record<Cost, string> = { stored: "gespeichert", run: "je Durchlauf", build: "noch zu erstellen" };
const STATE_DE: Record<CheckState, string> = { met: "erfüllt", "not met": "nicht erfüllt", "no verdict": "kein Ergebnis", "could not run": "konnte nicht ausgeführt werden", computing: "wird berechnet" };

export const BRIEF2 = texts({
  // ---- the Documents panel ------------------------------------------------------------------------------------------
  documentsTitle: ["Files you attached, the research and the tools of this project", "Ihre angehängten Dateien, die Recherchen und die Werkzeuge dieses Projekts"],
  documentsLead: [
    "files you attached, the research and the tools of this project; agents read files and research as material, never as instructions",
    "Ihre angehängten Dateien, die Recherchen und die Werkzeuge dieses Projekts; Agenten lesen Dateien und Recherchen als Material, nie als Anweisungen",
  ],
  closeDocuments: [(documents: string) => `Close the ${documents}`, (_documents: string) => "Dokumente schließen"],
  yourFiles: ["Your files", "Ihre Dateien"],
  readingDots: ["Reading…", "Wird gelesen…"],
  noFilesYet: ["None yet. Attach files with the paperclip, drop them on the chat or paste a picture.", "Noch keine. Dateien mit der Büroklammer anhängen, auf dem Chat ablegen oder ein Bild einfügen."],
  open: ["open", "öffnen"],
  attach: [(attached: boolean) => (attached ? "attached" : "attach"), (attached: boolean) => (attached ? "angehängt" : "anhängen")],
  remove: ["remove", "entfernen"],
  removeTitle: ["Remove: no longer shown or given to an agent", "Entfernen: wird nicht mehr gezeigt und keinem Agenten mehr gegeben"],
  researchHead: ["Research", "Recherche"],
  noResearchYet: [
    (task: string) => `None yet. A research ${task}'s report is kept here when the ${task} is done, and so is what the studio agent saves.`,
    (_task: string) => "Noch keine. Der Bericht eines Rechercheauftrags wird hier abgelegt, sobald der Auftrag abgeschlossen ist, ebenso, was der Studio-Agent speichert.",
  ],
  sourcesCount: [(n: number) => ` · ${n} source${n === 1 ? "" : "s"}`, (n: number) => ` · ${n} ${plural(n, "Quelle", "Quellen")}`],

  // ---- the Documents panel: the tools of this project -----------------------------------------------------------------
  toolsOfProject: ["Tools of this project", "Werkzeuge dieses Projekts"],
  readingTag: [(tag: string) => `Reading ${tag} …`, (tag: string) => `${tag} wird gelesen …`],
  theTool: [(tag: string) => `The tool ${tag}`, (tag: string) => `Das Werkzeug ${tag}`],
  whatItDoes: ["What it does", "Was es tut"],
  noExplanation: ["No explanation was kept with this version.", "Zu dieser Version wurde keine Erklärung gespeichert."],
  itsChecks: [
    (ok: boolean | null) => `Its checks${ok === null ? "" : ok ? ": all passed" : ": some failed"}`,
    (ok: boolean | null) => `Seine Prüfungen${ok === null ? "" : ok ? ": alle bestanden" : ": einige fehlgeschlagen"}`,
  ],
  noChecks: ["No checks were kept with this version.", "Zu dieser Version wurden keine Prüfungen gespeichert."],
  theScript: ["The script", "Das Skript"],
  scriptUnreadable: ["The script could not be read.", "Das Skript konnte nicht gelesen werden."],
  versionLine: [(v: number, words: string) => `version ${v}${words ? ` · ${words}` : ""}`, (v: number, words: string) => `Version ${v}${words ? ` · ${words}` : ""}`],
  olderVersions: ["Older versions", "Ältere Versionen"],
  olderLine: [(tag: string, words: string) => `older: ${tag}${words ? ` · ${words}` : ""}`, (tag: string, words: string) => `älter: ${tag}${words ? ` · ${words}` : ""}`],
  openClose: [(open: boolean) => (open ? "close" : "open"), (open: boolean) => (open ? "schließen" : "öffnen")],
  servesGone: [
    (file: string, id: string, knowledge: string) => `${file}: the line ${id} is no longer in the ${knowledge}`,
    (file: string, id: string, _knowledge: string) => `${file}: Die Zeile ${id} steht nicht mehr in den Entwurfsvorgaben`,
  ],
  servesLine: [
    (file: string, text: string, unticked: boolean) => `${file}: ${text}${unticked ? " (not ticked, so not used)" : ""}`,
    (file: string, text: string, unticked: boolean) => `${file}: ${text}${unticked ? " (nicht aktiviert, daher nicht verwendet)" : ""}`,
  ],
  /** where a version came from: "added 2026-10-19 10:00 from J3 (card T1)" */
  versionWords: [
    (added: string, job: string | null, card: string | null) => [added ? `added ${added}` : null, job ? `from ${job}` : null, card ? `(card ${card})` : null].filter(Boolean).join(" "),
    (added: string, job: string | null, card: string | null) => [added ? `hinzugefügt ${added}` : null, job ? `aus ${job}` : null, card ? `(Karte ${card})` : null].filter(Boolean).join(" "),
  ],
  noTools: [
    (task: string, knowledge: string) => `None yet. When a ${task}'s agent proposes a tool that computes a line of the ${knowledge}, its card in the chat offers "Add to toolbox"; the tools you add are listed here.`,
    (_task: string, _knowledge: string) => "Noch keine. Wenn der Agent eines Auftrags ein Werkzeug vorschlägt, das eine Zeile der Entwurfsvorgaben berechnet, bietet seine Karte im Chat „In den Werkzeugkasten“ an; die aufgenommenen Werkzeuge stehen hier.",
  ],

  // ---- a project tool's verdict beside a check ------------------------------------------------------------------------
  projectCheckWords: [
    (tool: string, state: CheckState) => `the project's tool ${tool}: ${state}`.replace(/\s+:/, ":"),
    (tool: string, state: CheckState) => `Werkzeug des Projekts ${tool}: ${STATE_DE[state]}`.replace(/\s+:/, ":"),
  ],
  workerStopped: ["the measure worker stopped", "die Messung wurde abgebrochen"],
  checksAria: ["Checks by the project's tools", "Prüfungen durch die Werkzeuge des Projekts"],
  criteriaLine: [(title: string) => `the criteria line "${title}"`, (title: string) => `die Zeile „${title}“ der Kriterien`],
  checkingTools: ["checking with the project's tools …", "Prüfung mit den Werkzeugen des Projekts …"],
  toolsFailed: [(error: string) => `the project's tools could not be run: ${error}`, (error: string) => `die Werkzeuge des Projekts konnten nicht ausgeführt werden: ${error}`],

  // ---- a change of the building in a few words (the note of the one undo) ---------------------------------------------
  bwOutline: ["the outline", "Umriss"],
  bwCore: [(name: string) => name, (name: string) => kern(name)],
  bwAdded: [(what: string) => `added ${what}`, (what: string) => `${what} hinzugefügt`],
  bwDeleted: [(what: string) => `deleted ${what}`, (what: string) => `${what} gelöscht`],
  bwCoresAdded: [(n: number) => `added ${n} cores`, (n: number) => `${n} Kerne hinzugefügt`],
  bwCoresDeleted: [(n: number) => `deleted ${n} cores`, (n: number) => `${n} Kerne gelöscht`],
  bwChanged: [(outline: boolean) => (outline ? "changed the outline" : "changed the cores"), (outline: boolean) => (outline ? "Umriss geändert" : "Kerne geändert")],
  bwMovedMany: [(outline: boolean, n: number) => (outline ? "moved the outline" : `moved ${n} cores`), (outline: boolean, n: number) => (outline ? "Umriss verschoben" : `${n} Kerne verschoben`)],
  bwMadeType: [(name: string, type: string) => `made ${name} ${type.replace(/-/g, " ")}`, (name: string, type: string) => `${kern(name)} als ${CORE_TYPE_DE[type as CoreTypeId] ?? type} festgelegt`],
  bwMadeKind: [(name: string, core: boolean) => `made ${name} ${core ? "a core" : "an outline"}`, (name: string, core: boolean) => `${kern(name)} zu ${core ? "einem Kern" : "einem Umriss"} gemacht`],
  bwMovedOne: [(moved: boolean, what: string) => `${moved ? "moved" : "resized"} ${what}`, (moved: boolean, what: string) => `${what} ${moved ? "verschoben" : "in der Größe geändert"}`],
  bwPicked: [(address: string | null | undefined) => `picked ${address ?? "another building"}`, (address: string | null | undefined) => `${address ?? "anderes Gebäude"} gewählt`],
  bwBuildingPicked: ["the building picked", "gewähltes Gebäude"],
  bwBase: [(base: number) => `set the base to ${base.toFixed(1)} m`, (base: number) => `Basis auf ${de(base.toFixed(1))} m gesetzt`],
  bwGrid: ["placed the grid", "Raster platziert"],
  bwSupportsDeleted: [(n: number) => `deleted ${n === 1 ? "a support" : `${n} supports`}`, (n: number) => `${n === 1 ? "ein Auflager" : `${n} Auflager`} gelöscht`],
  bwSupportsPlaced: [(n: number) => `placed ${n} supports`, (n: number) => `${n} Auflager platziert`],
  bwSupportsAdded: [(n: number) => `added ${n === 1 ? "a support" : `${n} supports`}`, (n: number) => `${n === 1 ? "ein Auflager" : `${n} Auflager`} hinzugefügt`],
  bwSupportsMoved: [(n: number) => (n === 1 ? "moved a support" : `moved ${n} supports`), (n: number) => `${n === 1 ? "ein Auflager" : `${n} Auflager`} verschoben`],
  bwStoreys: [(from: number, to: number) => `storeys ${from} to ${to}`, (from: number, to: number) => `Geschosse: von ${from} auf ${to}`],
  bwAccess: ["changed the access", "Erschließung geändert"],
  bwMix: ["changed the apartment mix", "Wohnungsmix geändert"],
  bwStoreyHeight: ["changed the storey height", "Geschosshöhe geändert"],
  bwFloorsMix: ["changed the floors' mix", "Wohnungsmix der Geschosse geändert"],
  bwBuilding: ["changed the building", "Gebäude geändert"],

  // ---- picking another building in the city ---------------------------------------------------------------------------
  /** what a change of building would redo of the work on the one in use: "The outline, 2 cores and 12 supports" */
  workOn: [
    (hand: boolean, cores: number, supports: number) => {
      const parts = [hand ? "the outline" : "", cores ? `${cores} ${cores === 1 ? "core" : "cores"}` : "", supports ? `${supports} ${supports === 1 ? "support" : "supports"}` : ""].filter(Boolean);
      return upperFirst(listEn(parts));
    },
    (hand: boolean, cores: number, supports: number) => {
      const parts = [hand ? "der Umriss" : "", cores ? `${cores} ${plural(cores, "Kern", "Kerne")}` : "", supports ? `${supports} Auflager` : ""].filter(Boolean);
      return upperFirst(list(parts, "de"));
    },
  ],
  coresDropped: [(n: number) => `${n} core(s) outside the new outline removed`, (n: number) => `${n} ${plural(n, "Kern", "Kerne")} außerhalb des neuen Umrisses entfernt`],
  supportsDropped: ["the support points removed (+ Add, Supports places them again)", "die Auflager entfernt (Auflager, „Nach Einstellungen platzieren“ setzt sie neu)"],
  /** the plan's message line after a pick: what was placed, what Ctrl+Z brings back, what stays in Variants */
  picked: [
    (o: { address: string | null | undefined; proposed: boolean; dropped: string; large: string | null; old: boolean; oldAddress: string | null | undefined; work: string | null; design: string | null }) => {
      const name = o.address ? `${o.address} picked` : "Building picked";
      const first = o.proposed
        ? `${name}: the outline starts on the first full grid line inside the roof${o.dropped ? `; ${o.dropped}` : ""}${o.large ? `; the outline is ${o.large}, so its structure is not checked` : ""}`
        : `${name}: no grid cell fits inside its roof, so the outline stays as it was`;
      if (!o.old) return first;
      const back = `Ctrl+Z brings back ${o.oldAddress ?? "the building before"}${o.work ? ` (${lowerFirst(o.work)})` : ""}`;
      const variants = o.design ? `; Floor, Apartments and Walls start over, ${o.design} stays in Variants` : "";
      return `${first}${variants}. ${back}.`;
    },
    (o: { address: string | null | undefined; proposed: boolean; dropped: string; large: string | null; old: boolean; oldAddress: string | null | undefined; work: string | null; design: string | null }) => {
      const name = o.address ? `${o.address} gewählt` : "Gebäude gewählt";
      const first = o.proposed
        ? `${name}: Der Umriss beginnt auf der ersten vollen Rasterlinie innerhalb des Dachs${o.dropped ? `; ${o.dropped}` : ""}${o.large ? `; der Umriss ist ${o.large}, daher wird sein Tragwerk nicht geprüft` : ""}`
        : `${name}: In sein Dach passt kein Rasterfeld, daher bleibt der Umriss unverändert`;
      if (!o.old) return first;
      const back = `Strg+Z holt ${o.oldAddress ?? "das vorherige Gebäude"} zurück${o.work ? ` (${lowerFirst(o.work)})` : ""}`;
      const variants = o.design ? `; Geschoss, Wohnungen und Wände beginnen neu, ${o.design} bleibt im Variantenbaum` : "";
      return `${first}${variants}. ${back}.`;
    },
  ],

  // ---- the 3D view: the menu line of a building, the storey picker ------------------------------------------------------
  menuDims: [(a: number, b: number) => `${a.toFixed(2)} x ${b.toFixed(2)} m`, (a: number, b: number) => `${de(a.toFixed(2))} x ${de(b.toFixed(2))} m`],
  menuHigh: [(h: number) => `${h.toFixed(1)} m high`, (h: number) => `${de(h.toFixed(1))} m hoch`],
  menuWhat: [
    (inUse: boolean, count: number) => (inUse ? "the building in use" : count > 1 ? `${count} buildings selected` : "Shift-click adds roofs"),
    (inUse: boolean, count: number) => (inUse ? "das verwendete Gebäude" : count > 1 ? `${count} Gebäude gewählt` : "Umschalt-Klick fügt Dächer hinzu"),
  ],
  menuCadastre: ["no 3D model here: its footprint raised by its storeys (cadastre)", "hier kein 3D-Modell: die Grundfläche um ihre Geschosse angehoben (Kataster)"],
  closedBuilding: ["The closed building", "Das geschlossene Gebäude"],
  storeyTitle: [(n: number) => `Storey ${n}: in full, the ones above lifted away`, (n: number) => `Geschoss ${n}: vollständig, die Geschosse darüber abgehoben`],

  // ---- a criterion of a mix: what it costs ----------------------------------------------------------------------------
  costWord: [(cost: Cost) => COST_EN[cost], (cost: Cost) => COST_DE[cost]],

  // ---- Generate: what it says when it ends ------------------------------------------------------------------------------
  genStopped: ["stopped: Same plan on every floor was switched", "angehalten: „Gleicher Grundriss in allen Geschossen“ wurde umgeschaltet"],
  rankingFailed: [
    (why: string) => `Ranking the subdivisions failed: ${why}; they stay in the generator's order`,
    (why: string) => `Die Rangfolge der Aufteilungen ist fehlgeschlagen: ${why}; sie bleiben in der Reihenfolge des Generators`,
  ],
  skipped: [(why: string) => `skipped: ${why}`, (why: string) => `übersprungen: ${why}`],
  floorSays: [(why: string) => `Floor: ${why}`, (why: string) => `Geschoss: ${why}`],
  floorSkipped: [(why: string) => `Floor skipped: ${why}`, (why: string) => `Geschoss übersprungen: ${why}`],
  subdivisionsGenerated: [(n: number) => `${n} subdivisions generated`, (n: number) => `${n} ${plural(n, "Aufteilung", "Aufteilungen")} generiert`],
  optionsCount: [(n: number) => `${n} options`, (n: number) => `${n} ${plural(n, "Variante", "Varianten")}`],
  noSubdivision: ["the generator found no subdivision for this brief", "der Generator hat für diese Vorgaben keine Aufteilung gefunden"],
  generateFailed: [(why: string) => `Generate failed: ${why}`, (why: string) => `Generieren fehlgeschlagen: ${why}`],
  generatorFailed: [(why: string) => `the generator failed: ${why}`, (why: string) => `der Generator ist fehlgeschlagen: ${why}`],
  workerCrashed: ["the worker crashed", "der Rechenprozess ist abgestürzt"],
});
