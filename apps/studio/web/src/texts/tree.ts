// The texts of the tree of variants, English and German: the tree in place of the plan (ui/TreeView.tsx: its columns,
// a variant's card, the comparison of two variants on the right), the variant picked beside it (ui/VariantPreview.tsx)
// and the words the logic makes (studio/tree.ts: the line of numbers under a name, the rows of a comparison;
// studio/variantRecord.ts: the rows of what a variant was worth when it was made). See common.ts for how the texts of
// the page are laid out.
//
// A variant's own name and who made it come from the server with their codes (`auto_code`, `words_code`) and are said
// through texts/server.ts; a name the architect typed stays as typed. The step names are the frame's (FRAME.stepName).
import { num, plural, texts } from "@spatialtimber/ui/lang";
import { FRAME } from "./frame";

const [STEP_EN, STEP_DE] = FRAME.stepName;
// the columns of the tree by the server's step number: 2 to 4 are the frame's steps
const COL_EN: Record<number, string> = { 1: "Building", 2: STEP_EN("floor"), 3: STEP_EN("apartments"), 4: STEP_EN("walls"), 5: "Edits" };
const COL_DE: Record<number, string> = { 1: "Gebäude", 2: STEP_DE("floor"), 3: STEP_DE("apartments"), 4: STEP_DE("walls"), 5: "Bearbeitungen" };

export const TREE = texts({
  // the columns
  column: [(step: number) => COL_EN[step] ?? String(step), (step: number) => COL_DE[step] ?? String(step)],

  // the tree (ui/TreeView.tsx)
  theVariants: ["The variants", "Die Varianten"],
  notRead: [(error: string) => `The variants could not be read: ${error}`, (error: string) => `Die Varianten konnten nicht gelesen werden: ${error}`],
  reading: ["Reading the variants ...", "Varianten werden gelesen ..."],
  none: ["No variant yet: they are kept by themselves as you make the steps.", "Noch keine Variante: Sie werden von selbst festgehalten, sobald die Schritte berechnet werden."],
  foot: [
    "Click a variant to see it beside the tree; use it or compare it there. Double-click a name, or its pencil, to change it.",
    "Ein Klick auf eine Variante zeigt sie neben dem Baum; dort lässt sie sich verwenden oder vergleichen. Ein Doppelklick auf einen Namen oder ein Klick auf den Stift ändert ihn.",
  ],
  showTitle: [
    (id: string, by: string | null | undefined) => `Show ${id} beside the tree, with its numbers against the variant in use${by ? ` (${by})` : ""}`,
    (id: string, by: string | null | undefined) => `${id} neben dem Baum anzeigen, mit den Werten im Vergleich zur verwendeten Variante${by ? ` (${by})` : ""}`,
  ],
  show: [(id: string) => `Show ${id} beside the tree`, (id: string) => `${id} neben dem Baum anzeigen`],
  yourName: [(auto: string) => `Your name; its own: ${auto}. Double-click to change it`, (auto: string) => `Ihr Name; der eigene: ${auto}. Doppelklick zum Ändern`],
  renameHint: ["Double-click to change the name", "Doppelklick, um den Namen zu ändern"],
  renameOf: [(id: string) => `Change the name of ${id}`, (id: string) => `Namen von ${id} ändern`],
  rename: ["Change the name", "Namen ändern"],
  nameOf: [(id: string) => `The name of ${id}`, (id: string) => `Name von ${id}`],
  goingBack: ["going back ...", "geht zurück ..."],
  inUse: ["in use", "verwendet"],

  // the comparison on the right while the tree is open
  inUseLabel: ["In use:", "Verwendet:"],
  oneTicked: [(id: string) => `${id} is ticked: tick a second one to compare the two.`, (id: string) => `${id} ist ausgewählt: Wählen Sie eine zweite aus, um beide zu vergleichen.`],
  tickTwo: ["Tick two variants to compare them side by side.", "Wählen Sie zwei Varianten aus, um sie nebeneinander zu vergleichen."],
  comparing: ["Comparing two variants", "Vergleich zweier Varianten"],
  untick: [(id: string) => `Untick ${id}`, (id: string) => `Auswahl von ${id} aufheben`],
  differs: [
    (n: number, apartments: string[]) => `The design differs in ${n} apartment${n > 1 ? "s" : ""}: ${apartments.join(", ")}.`,
    (n: number, apartments: string[]) => `Der Entwurf unterscheidet sich in ${n} ${plural(n, "Wohnung", "Wohnungen")}: ${apartments.join(", ")}.`,
  ],
  sameDesigns: ["Every apartment has the same design in both.", "Jede Wohnung hat in beiden denselben Entwurf."],
  nothingDiffers: ["Nothing listed here differs between the two.", "Nichts von dem hier Aufgeführten unterscheidet die beiden."],

  // the variant picked, beside the tree (ui/VariantPreview.tsx)
  picked: ["The variant picked", "Die gewählte Variante"],
  pickOne: [
    "Click a variant in the tree to see it here: its plan, its numbers against the variant in use, and the apartments that differ.",
    "Ein Klick auf eine Variante im Baum zeigt sie hier: ihren Grundriss, ihre Werte im Vergleich zur verwendeten Variante und die Wohnungen, die sich unterscheiden.",
  ],
  theVariant: [(id: string) => `The variant ${id}`, (id: string) => `Die Variante ${id}`],
  closePreviewLabel: ["close the preview", "Vorschau schließen"],
  closePreview: ["Close the preview", "Vorschau schließen"],
  madeBy: [(who: string) => (who.startsWith("by ") ? `made ${who}` : `made by ${who}`), (who: string) => `Herkunft: ${who}`],
  briefChangedSince: ["the brief changed since", "die Vorgaben wurden seither geändert"],
  madeUnknown: ["how it was made is not recorded", "wie sie entstanden ist, ist nicht erfasst"],
  idInUse: [(id: string | null) => `${id}, in use`, (id: string | null) => `${id}, verwendet`],
  goingBackButton: ["Going back ...", "Geht zurück ..."],
  useThis: ["Use this variant", "Diese Variante verwenden"],
  onePlan: ["One plan", "Ein Grundriss"],
  compareWith: [(id: string | null) => `Compare with ${id}`, (id: string | null) => `Mit ${id} vergleichen`],

  // the rows of a comparison (studio/tree.ts)
  rowBuilding: ["Building", "Gebäude"],
  rowSubdivision: ["Subdivision", "Aufteilung"],
  rowOption: ["Option", "Variante"],
  rowApartments: ["Apartments", "Wohnungen"],
  rowDesigned: ["With a design", "Mit Entwurf"],
  rowPeak: ["Highest load", "Höchste Ausnutzung"],
  rowShare: ["Walls that need not carry", "Wände, die nicht tragen müssen"],
  // a share in the tree: English with the narrow space it always had (U+202F, written as an escape)
  share: [(x: number) => `${Math.round(x * 100)}\u202f%`, (x: number) => `${num(Math.round(x * 100), 0, "de")} %`],

  // the line of numbers under a variant's name (studio/tree.ts)
  subdivisions: [
    (n: number | string, changing: boolean) => `${n} subdivision${n === 1 ? "" : "s"}${changing ? ", being changed" : ""}`,
    (n: number | string, changing: boolean) => `${n} ${n === 1 ? "Aufteilung" : "Aufteilungen"}${changing ? ", wird geändert" : ""}`,
  ],
  designed: [(have: number, of: number) => `${have} of ${of} designed`, (have: number, of: number) => `${have} von ${of} mit Entwurf`],
  highest: [(share: string | null) => `highest ${share}`, (share: string | null) => `höchste Ausnutzung ${share}`],
  needNotCarry: [(share: string | null) => `${share} need not carry`, (share: string | null) => `${share} müssen nicht tragen`],
  briefChanged: ["brief changed since", "Vorgaben seither geändert"],
  byRun: ["by Run", "über „Berechnen“"],

  // what a variant was worth when it was made (studio/variantRecord.ts)
  notRecorded: ["not recorded", "nicht erfasst"],
  rankInFloor: ["Rank in Floor", "Rang in Geschoss"],
  rankOf: [(rank: number, of: number | null) => `${rank}${of ? ` of ${of}` : ""}`, (rank: number, of: number | null) => `${rank}${of ? ` von ${of}` : ""}`],
  totalScore: ["Total score", "Gesamtwert"],
  furnishable: ["Furnishable", "Möblierbarkeit"],
  shape: ["Shape", "Zuschnitt"],
  structureScore: ["Structure score", "Punktzahl Tragwerk"],
  programFit: ["Program fit", "Programmerfüllung"],
  structureLoad: ["Structure", "Tragwerk"],
  usedOnAverage: [(avg: number) => `${Math.round(avg * 100)} % used on average`, (avg: number) => `${num(Math.round(avg * 100), 0, "de")} % Ausnutzung im Mittel`],
  /** a record made before 2027-01-02 has only the value 99 of 100 places stay below (rounded up) */
  mostBelow: [(p: number) => `99 of 100 places below ${Math.round(p * 100)} %`, (p: number) => `99 von 100 Stellen unter ${num(Math.round(p * 100), 0, "de")} %`],
  aboveLimit: ["Above the limit", "Über der Grenze"],
  spotsSize: [(n: number, size: string) => `${n} ${n === 1 ? "spot" : "spots"}, ${size}`, (n: number, size: string) => `${n} ${n === 1 ? "Stelle" : "Stellen"}, ${size}`],
  timber: ["Timber", "Holz"],
  noRun: ["no run of these designs", "kein Tragwerksdurchlauf mit diesen Entwürfen"],
  pct: [(x: number) => `${Math.round(x * 100)} %`, (x: number) => `${num(Math.round(x * 100), 0, "de")} %`],
  timberM3: [(m3: number) => `${Math.round(m3)} m³`, (m3: number) => `${num(Math.round(m3), 0, "de")} m³`],
});
