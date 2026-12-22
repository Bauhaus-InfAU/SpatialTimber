// The Archive's words, English and German side by side (ui's language mechanism, ui/README "Language: English and
// German"). English is the source and reads as before. How it works has its own documents (how.tsx); the server's
// sentences come with their codes from the server (/api/texts).
import { useEffect, useState } from "react";
import { aptType, num, plural, serverText, texts, textsIn, useLang, when } from "@spatialtimber/ui";
import type { CodeTable, Lang, NameTables, ServerText } from "@spatialtimber/ui";
import { api } from "./api";
import type { Made } from "./api";

/** A count as the page writes it: "1,762" in English as before, "1762" or "12.500" in German (ui `num`). */
/** A plan's caption, "3r · 84 m²": the type and the area each kept on one line (German "3 Zi." is longer). */
export const caption = (type: string, area: number, l: Lang): string => `${aptType(type, l).replace(/ /g, "\u00a0")} · ${num(Math.round(area), 0, l)}\u00a0m²`;
export const count = (n: number, l: Lang): string => (l === "en" ? n.toLocaleString("en") : num(n, 0, l));

export const T = texts({
  // the frame
  screen: ["Screen", "Ansicht"],
  explore: ["Explore", "Erkunden"],
  match: ["Match an outline", "Umriss abgleichen"],
  startOverAsk: ["Back to the opening view. Your ranges, picks and drawn outline are cleared.", "Zurück zur Ausgangsansicht. Ihre Bereiche, die gewählten Grundrisse und der gezeichnete Umriss werden gelöscht."],
  reading: ["Reading the archive", "Das Archiv wird gelesen"],
  readingSub: ["1,762 measured interiors", "1762 gemessene Grundrisse"],
  measuring: ["Measuring the archive", "Das Archiv wird gemessen"],
  measuringSub: [(done: string) => `again, with the current furniture set · ${done} · the page opens by itself`, (done: string) => `neu, mit dem aktuellen Möbelsatz · ${done} · die Seite öffnet sich von selbst`],
  archive: ["The archive", "Das Archiv"],
  selectedInterior: ["Selected interior", "Gewählter Grundriss"],
  selectedMatch: ["Selected match", "Gewählter Treffer"],
  loadError: ["The archive could not be read", "Das Archiv konnte nicht gelesen werden"],
  presetRect: ["Rectangle", "Rechteck"],
  presetL: ["L-shape", "L-Form"],
  presetStep: ["Step", "Versprung"],
  presetStudio: ["From the studio", "Aus dem Design Studio"],
  presetStudioSub: ["a building's apartment", "Wohnung eines Gebäudes"],
  levelDetail: ["detail", "Detail"],
  levelFurniture: ["furniture", "Möbel"],

  // Explore
  start0: ["Well furnished, efficient", "Gut möblierbar, effizient"],
  start1: ["Family apartments", "Familienwohnungen"],
  start2: ["Compact and bright", "Kompakt und hell"],
  inRangeOf: [(n: string) => `in range of ${n}`, (n: string) => `von ${n} in den Bereichen`],
  colouredBy: [(measure: string) => `rooms coloured by ${measure.toLowerCase()}`, (measure: string) => `Räume nach ${measure} eingefärbt`],
  ownColours: ["rooms in their own colours", "Räume in ihren eigenen Farben"],
  showMore: [(n: number) => `Show ${n} more`, (n: number) => `${n} weitere zeigen`],
  noneInRanges: ["No interior is in all ranges. Widen a range on the plot, or clear the ranges from its menu.", "Kein Grundriss liegt in allen Bereichen. Erweitern Sie einen Bereich im Diagramm oder löschen Sie die Bereiche über sein Menü."],
  exploreNote: ["Every interior inside all ranges of the plot, best furnished first. Click one to open it on the canvas.", "Alle Grundrisse innerhalb aller Bereiche des Diagramms, die am besten möblierbaren zuerst. Ein Klick öffnet einen Grundriss auf der Zeichenfläche."],
  kept: [(measure: string) => `${measure.toLowerCase()} kept`, (measure: string) => `${measure} festgehalten`],
  furnFails: ["furniture fails", "Möblierung scheitert"],
  furnScore: [(v: string) => `furniture ${v}`, (v: string) => `Möblierbarkeit ${v}`],
  noneInRange: ["No interior in range. Widen a range in the plot.", "Kein Grundriss im Bereich. Erweitern Sie einen Bereich im Diagramm."],
  areaGoes: ["Where the area goes", "Flächenverteilung"],
  oneSquare: ["One square is 1 m².", "Ein Quadrat entspricht 1 m²."],
  loadingPlan: ["Loading the plan…", "Der Grundriss wird geladen…"],
  performance: ["Performance", "Kennwerte"],
  against: [(n: number, type: string) => `Against all ${n} ${type}. Pick one to colour the plans.`, (n: number, type: string) => `Verglichen mit allen ${n} Wohnungen (${type.replace(/ /g, "\u00a0")}). Wählen Sie einen Kennwert, um die Grundrisse einzufärben.`],
  againstSet: [(n: number, type: string, set: string) => `Against the ${n} ${type} that meet the criteria set “${set}”. Pick one to colour the plans.`, (n: number, type: string, set: string) => `Verglichen mit den ${n} Wohnungen (${type.replace(/ /g, "\u00a0")}), die den Kriteriensatz „${set}“ erfüllen. Wählen Sie einen Kennwert, um die Grundrisse einzufärben.`],
  barsNote: ["Longer bars are better on every line. Point at a measure to see it on the plans; click to keep it and drag on its ramp for a range: the plot and the plans keep only what lies in it.", "Längere Balken sind in jeder Zeile besser. Zeigen Sie auf einen Kennwert, um ihn in den Grundrissen zu sehen; ein Klick hält ihn fest, Ziehen auf seiner Skala setzt einen Bereich: Diagramm und Grundrisse behalten nur, was darin liegt."],
  yourRanges: ["Your ranges", "Ihre Bereiche"],
  noRanges: ["No ranges", "Keine Bereiche"],
  ranges: [(n: number) => `${n} ${plural(n, "range", "ranges")}`, (n: number) => `${n} ${plural(n, "Bereich", "Bereiche")}`],
  plotHint: ["drag a rail: range · point at a name: move or remove · right-click: more", "Achse ziehen: Bereich · auf Namen zeigen: verschieben, entfernen · Rechtsklick: mehr"],
  thePlot: ["The plot", "Das Diagramm"],
  plotFold: ["Hide the plot (its ranges stay on)", "Diagramm ausblenden (seine Bereiche bleiben aktiv)"],
  plotUnfold: ["Show the plot", "Diagramm einblenden"],
  plotOpen: ["Plot", "Diagramm"],
  ofAll: [(a: string, b: string) => `${a} of ${b}`, (a: string, b: string) => `${a} von ${b}`],
  plotSub: [(ranges: string, a: string, b: string) => `${ranges} · ${a} of ${b} in range`, (ranges: string, a: string, b: string) => `${ranges} · ${a} von ${b} im Bereich`],
  startFrom: ["Start from", "Ausgehend von"],
  show: ["Show", "Zeigen"],
  meetsTitle: ["Criteria met", "Erfüllte Kriterien"],
  allPlans: ["All plans", "Alle Grundrisse"],
  notJudged: [(n: string, set: string) => `${n} plans not yet judged under ${set}`, (n: string, set: string) => `${n} Grundrisse noch nicht geprüft: ${set}`],
  meetsList: [(sets: string) => `Meets: ${sets}`, (sets: string) => `Erfüllt: ${sets}`],
  meetsNone: ["Meets none of the archive's criteria sets", "Erfüllt keinen der Kriteriensätze des Archivs"],
  measuredUnder: [(set: string, standard: string) => `Measured under ${set}: ${standard} does not know one of this plan's zones.`, (set: string, standard: string) => `Gemessen nach ${set}: ${standard} kennt eine Zone dieses Grundrisses nicht.`],
  judging: ["Checking the archive against its criteria", "Das Archiv wird nach seinen Kriterien geprüft"],
  judgingSub: [(n: string) => `${n} plans not yet judged · the page opens by itself`, (n: string) => `${n} Grundrisse noch nicht geprüft · die Seite öffnet sich von selbst`],
  archiveInteriors: ["Archive interiors", "Grundrisse des Archivs"],
  studioBuildings: ["Studio buildings", "Gebäude aus dem Design Studio"],
  clearRanges: ["Clear all ranges", "Alle Bereiche löschen"],
  grip: ["Drag to give the plot or the plan more room, double-click to reset", "Ziehen, um dem Diagramm oder dem Grundriss mehr Platz zu geben; Doppelklick setzt zurück"],

  // the plot's axes
  axType: ["Type", "Typ"], axTypeU: ["apartment", "Wohnung"],
  axArea: ["Area", "Fläche"],
  axRooms: ["Rooms", "Räume"], axRoomsU: ["count", "Anzahl"],
  axFurn: ["Furniture", "Möblierbarkeit"], axFurnU: ["score", "Bewertung"],
  axEff: ["Efficiency", "Effizienz"], axEffU: ["rooms, not hall", "Räume ohne Flur"],
  axWin: ["Windows", "Fenster"], axWinU: ["per 10 m²", "je 10 m²"],
  axDay: ["Daylight", "Belichtung"], axDayU: ["daylit floor", "belichtete Fläche"],
  axWalk: ["Walk-through", "Durchgangszimmer"], axWalkU: ["rooms, fewer up", "Räume, weniger oben"],
  axKitchen: ["Kitchen", "Küche"], axKitchenU: ["open or separate", "offen oder eigener Raum"],
  kOpen: ["open", "offen"], kSeparate: ["separate", "eigener Raum"],
  axWet: ["Wet on facade", "Nassräume außen"], axWetU: ["share", "Anteil"],
  axShafts: ["Shafts", "Schächte"], axShaftsU: ["fewer up", "weniger oben"],
  plotLabel: [(n: string) => `Parallel coordinates of ${n} interiors`, (n: string) => `Parallelkoordinaten von ${n} Grundrissen`],
  thisInterior: ["this interior", "dieser Grundriss"],
  allOfType: [(type: string) => `all ${type}`, (type: string) => `alle ${type}`],

  // Match
  failsRule: ["fails a rule", "verletzt eine Regel"],
  keptNoFit: ["kept, does not fit", "behalten, passt nicht"],
  judgedOn: ["judged on your outline", "auf Ihrem Umriss bewertet"],
  withJudged: [(fit: string) => `${fit}, judged on your outline`, (fit: string) => `${fit}, auf Ihrem Umriss bewertet`],
  placed: ["placed", "platziert"],
  asDrawn: ["as drawn", "wie gezeichnet"],
  sameOutline: ["same outline", "gleicher Umriss"],
  stretched: ["stretched", "gestreckt"],
  stretchedBy: [(by: string) => `stretched ${by}`, (by: string) => `gestreckt ${by}`],
  roomEdit: [(room: string, change: string) => `${room.toLowerCase()} ${change}`, (room: string, change: string) => `${room} ${change}`],
  listHead: [(same: number, st: string) => `${same} same outline · ${st} stretched`, (same: number, st: string) => `${same} gleich · ${st} gestreckt`],
  rankedBy: ["ranked by furniture score", "nach Möblierbarkeit sortiert"],
  sameTitle: ["Same outline", "Gleicher Umriss"],
  sameTag: ["same", "gleich"],
  madeTag: ["Added", "Ergänzt"],
  madeNote: [(d: string, human: boolean) => `Added from the Design Studio${d ? ` on ${d}` : ""}: ${human ? "drawn by a person" : "designed by a design agent"}, not one of the archive's original interiors.`,
    (d: string, human: boolean) => `${d ? `Am ${d} aus` : "Aus"} dem Design Studio hinzugefügt: ${human ? "von einer Person gezeichnet" : "von einem Entwurfsagenten entworfen"}, keiner der ursprünglichen Grundrisse des Archivs.`],
  fails: ["fails", "scheitert"],
  noSame: ["No interior of this type has exactly this outline. Change the outline, or start from a preset (right-click the canvas).", "Kein Grundriss dieses Typs hat genau diesen Umriss. Ändern Sie den Umriss oder beginnen Sie mit einer Vorlage (Rechtsklick auf die Zeichenfläche)."],
  stretchedTitle: ["Stretched to fit", "Angepasst (gestreckt)"],
  noStretching: [(why: string) => `Stretching is not available: ${why}`, (why: string) => `Strecken ist nicht verfügbar: ${why}`],
  readingIndex: ["Reading the stretch index…", "Der Streckungsindex wird gelesen…"],
  noStretched: ["No interior of this type fits by stretching it by whole bands.", "Kein Grundriss dieses Typs passt, wenn er um ganze Streifen gestreckt wird."],
  stretchNote: ["Other interiors widened or narrowed by whole 0.625 m bands, never through a bath, kitchen or door. On a step or a notch one room may also grow or shrink by a block; Search checks those plans on every rule.", "Andere Grundrisse, um ganze Streifen von 0,625 m verbreitert oder verschmälert, nie durch Bad, Küche oder Tür. An einem Versprung oder einem Einschnitt darf zusätzlich ein Raum um einen Block wachsen oder schrumpfen; Suchen prüft diese Grundrisse auf jede Regel."],
  bestShown: [(a: number, b: number) => ` The best ${a} of ${b} shown.`, (a: number, b: number) => ` Die besten ${a} von ${b} werden gezeigt.`],
  staleNote: ["Found for an earlier outline. Press Search to update the list for this one. Click one to fit it to your outline.", "Für einen früheren Umriss gefunden. Drücken Sie Suchen, um die Liste für diesen zu aktualisieren. Ein Klick passt einen Grundriss an Ihren Umriss an."],
  judgedNote: ["Every match placed and judged on your outline. Click one to place it.", "Jeder Treffer ist auf Ihrem Umriss platziert und bewertet. Ein Klick platziert ihn."],
  foundNote: ["Found for your outline and placed on it. Search judges each one there. Click one to see it.", "Für Ihren Umriss gefunden und darauf platziert. Suchen bewertet jeden dort. Ein Klick zeigt ihn."],
  noMatch: ["No interior of this type has this outline yet. Try another type or outline.", "Noch hat kein Grundriss dieses Typs diesen Umriss. Versuchen Sie einen anderen Typ oder Umriss."],
  rampNote: ["The ramp runs from oat (low) to clay (high) everywhere: in these bars, on the rooms of the plan and on the archive's plans. Point at a measure to see it on the plans; click to keep it, click it again to let go.", "Die Skala läuft überall von Hell (niedrig) bis Tonrot (hoch): in diesen Balken, auf den Räumen des Grundrisses und auf den Grundrissen des Archivs. Zeigen Sie auf einen Kennwert, um ihn in den Grundrissen zu sehen; ein Klick hält ihn fest, ein zweiter gibt ihn frei."],
  placing: [(n: number, s: string) => `Placing and judging ${n} on your outline · ${s} s`, (n: number, s: string) => `${n} werden auf Ihrem Umriss platziert und bewertet · ${s} s`],
  pillTitle: ["Found at once in the archive for the outline as it is now. Search lists them and places and judges each one on your outline, a few seconds a plan.", "Sofort im Archiv für den aktuellen Umriss gefunden. Suchen listet sie auf, platziert und bewertet jeden auf Ihrem Umriss, einige Sekunden je Grundriss."],
  nSame: [(n: number) => `${n} same`, (n: number) => `${n} gleich`],
  nStretched: [(n: string) => `${n} stretched`, (n: string) => `${n} gestreckt`],
  stopped: [(why: string) => `stopped: ${why}`, (why: string) => `abgebrochen: ${why}`],
  tryAgain: ["Try again", "Erneut versuchen"],
  search: ["Search", "Suchen"],
  outerWall: ["outer wall", "Außenwand"],
  innerWall: ["inner wall", "Innenwand"],
  frequent: ["the archive's most frequent outlines", "die häufigsten Umrisse des Archivs"],
  keptFromLast: ["kept from the last outline", "vom letzten Umriss behalten"],
  placedOn: ["placed on your outline", "auf Ihrem Umriss platziert"],
  doesNotFit: ["does not fit", "passt nicht"],
  yourOutline: ["Your outline", "Ihr Umriss"],
  size: ["Size", "Abmessungen"],
  area: ["Area", "Fläche"],
  type: ["Type", "Typ"],
  lookFor: ["Look for", "Gesucht wird"],
  sameN: [(n: string) => `Same outline · ${n}`, (n: string) => `Gleicher Umriss · ${n}`],
  stretchedN: [(n: string) => `Stretched to fit · ${n}`, (n: string) => `Angepasst (gestreckt) · ${n}`],
  lostTitle: ["This interior cannot be adapted to this outline", "Dieser Grundriss lässt sich nicht an diesen Umriss anpassen"],
  lostText: [(reason: string) => `${reason}. Pick another interior on the left, or change the outline back.`, (reason: string) => `${reason}. Wählen Sie links einen anderen Grundriss oder stellen Sie den Umriss wieder her.`],
  lostDefault: ["it cannot be fitted to this outline", "Er lässt sich nicht an diesen Umriss anpassen"],

  // the engine's rule ids the page names itself (the full list waits for stc's criterion names)
  ruleEntrance: ["entrance not on its wall", "Eingang nicht an seiner Wand"],
  ruleFurniture: ["furniture does not fit", "Möbel passen nicht"],
  ruleWindow: ["a room without a window", "ein Raum ohne Fenster"],
});

// ---------------------------------------------------------------- the server's sentences (rule 32)
// The server keeps its English and sends a code with raw params beside it; its German lives with the server
// (server/text/de.json, served at /api/texts) and ui's `serverText` fills it in the language shown.
let serverDe: CodeTable | undefined;
let serverNames: Record<"en" | "de", NameTables> | undefined;
const waiting = new Set<() => void>();
let asked = false;
function askServer(): void {
  if (asked) return;
  asked = true;
  api.texts().then((x) => { serverDe = x.de; serverNames = x.names; for (const f of waiting) f(); }).catch(() => { asked = false; });
}
/** A server's sentence, or a plain string of ui's or the page's own (said as it is), in the language shown. */
export function useSay(): (m: ServerText | string | null | undefined) => string {
  const lang = useLang();
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); waiting.add(f); askServer(); return () => { waiting.delete(f); }; }, []);
  return (m) => (m == null ? "" : typeof m === "string" ? m : serverText(m, serverDe, lang, serverNames?.[lang]));
}
/** A criterion's or rule's name from stc (stc.text, by its id), in language `l`; null while the names load or for an
 *  id stc does not name. */
export function stcName(id: string, l: Lang): string | null {
  const n = serverNames?.[l];
  return n?.criterion?.[id] ?? n?.rule?.[id] ?? null;
}
/** A criteria set's name from stc (`criteriaset`, or `criteriaset_long` for sentences), in language `l`; the id while
 *  the names load. */
export function setName(id: string, l: Lang, long = false): string {
  return serverNames?.[l]?.[long ? "criteriaset_long" : "criteriaset"]?.[id] ?? id;
}
/** Load the server's sentences and stc's names (once), and draw again when they arrive. */
export function useServerTexts(): void {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); waiting.add(f); askServer(); return () => { waiting.delete(f); }; }, []);
}

/** The note of an interior added from the Design Studio (unpublished: never shown as one of the archive's own). */
export function madeNote(m: Made, l: Lang): string {
  const d = m.time ? new Date(m.time) : null;
  return textsIn(T, l).madeNote(d && !Number.isNaN(d.getTime()) ? when(d, "date", l) : "", m.designer === "human");
}
