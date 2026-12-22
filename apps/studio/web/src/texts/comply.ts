// The compliance marks on the plan, English and German: an apartment's and a room's tag (why it fails a rule of the
// check shown), the legend, the layer's name, and why a table's marks cannot be shown. The table of the check itself
// stands in the chat and is worded there. See common.ts for how the texts of the page are laid out.
//
// A failing room comes from the check with its numbers (measured, limit, unit) and with words of the check; the tag
// is built from the numbers, so it reads whole in both languages. Where a row has no numbers the check's own words
// stand in the tag as they were sent.
import { plural, texts } from "@spatialtimber/ui/lang";

/** A number as the tags write it: two decimals at most, German with its comma. */
const n2 = (v: number) => String(Math.round(v * 100) / 100);
const n2de = (v: number) => n2(v).replace(".", ",");
/** The units a check sends with a number. */
const UNIT_DE: Readonly<Record<string, string>> = { times: "-fach", corners: "Ecken", points: "Punkte", "m² per door": "m² je Tür" };
const withUnit = (v: string, unit: string | null) => (unit ? `${v} ${unit}` : v);
const withUnitDe = (v: string, unit: string | null) => (unit ? (unit === "times" ? `${v}${UNIT_DE.times}` : `${v} ${UNIT_DE[unit] ?? unit}`) : v);
/** how a number misses its limit, by its unit */
export type Missed = "doors" | "large" | "small" | "wide" | "narrow" | "long" | "corners" | "score" | "above" | "below" | "none" | "few" | "many";
const MISSED_EN: Record<Missed, (name: string) => string> = {
  doors: (n) => `${n} too large for its doors`, large: (n) => `${n} too large`, small: (n) => `${n} too small`, wide: (n) => `${n} too wide`, narrow: (n) => `${n} too narrow`,
  long: (n) => `${n} too long`, corners: (n) => `${n}: too many corners`, score: () => "furniture score too low", above: (n) => `${n} above the limit`, below: (n) => `${n} below the limit`,
  // a room or zone of the programme counted (the always-on mark of an interior that does not comply)
  none: (n) => `no ${n}`, few: (n) => `too few: ${n}`, many: (n) => `too many: ${n}`,
};
const MISSED_DE: Record<Missed, (name: string) => string> = {
  doors: (n) => `${n} zu groß für die Türen`, large: (n) => `${n} zu groß`, small: (n) => `${n} zu klein`, wide: (n) => `${n} zu breit`, narrow: (n) => `${n} zu schmal`,
  long: (n) => `${n} zu lang`, corners: (n) => `${n}: zu viele Ecken`, score: () => "Möblierbarkeit zu gering", above: (n) => `${n} über dem Grenzwert`, below: (n) => `${n} unter dem Grenzwert`,
  none: (n) => `${n} fehlt`, few: (n) => `zu wenige: ${n}`, many: (n) => `zu viele: ${n}`,
};

/** Why a run left an apartment empty, in the server's English with its count of one in the singular: the server's words
 *  stay "1 interiors of this shape, none complies" (they are stored and matched by their pattern), a page says "1
 *  interior of this shape, it does not comply". */
export const oneInterior = (en: string): string =>
  en.replace(/(?<=^|; )1 interiors of this shape( in the archive)?, none complies/, (_m, where: string | undefined) => `1 interior of this shape${where ?? ""}, it does not comply`)
    .replace(/(?<=^|; )1 more do not comply on their own shape and were not tried/, "1 more does not comply on its own shape and was not tried");

export const COMPLY = texts({
  noInterior: ["no interior in use", "kein Grundriss eingesetzt"],
  notMeasured: ["not measured", "nicht gemessen"],
  notChecked: ["not checked", "nicht geprüft"],
  room: ["Room", "Raum"],
  roomLower: ["room", "Raum"],
  apartmentLower: ["apartment", "Wohnung"],
  fails: ["fails", "nicht erfüllt"],
  numberWords: [(v: number, unit: string | null) => withUnit(n2(v), unit), (v: number, unit: string | null) => withUnitDe(n2de(v), unit)],
  /** "Hall 12.5 m², at most 11": `over` when the measured number lies above its limit */
  reasonNumbers: [
    (name: string, measured: number, unit: string | null, over: boolean, limit: number) => `${name ? `${name} ` : ""}${withUnit(n2(measured), unit)}, ${over ? "at most" : "at least"} ${n2(limit)}`,
    (name: string, measured: number, unit: string | null, over: boolean, limit: number) => `${name ? `${name} ` : ""}${withUnitDe(n2de(measured), unit)}, ${over ? "höchstens" : "mindestens"} ${n2de(limit)}`,
  ],
  missed: [(how: Missed, name: string) => MISSED_EN[how](name), (how: Missed, name: string) => MISSED_DE[how](name)],
  nFail: [(apt: string, n: number) => `${apt} · ${n} fail`, (apt: string, n: number) => `${apt} · ${n} nicht erfüllt`],
  legend: [
    (document: string, rule: string | null, failing: number, measured: number) =>
      `Compliance: ${document} · ${rule !== null ? `rule ${rule}` : "all rules"} · ${!measured ? "nothing measured" : `${failing} of ${measured} ${measured === 1 ? "apartment fails" : failing === 1 ? "apartments fails" : "apartments fail"}`}`,
    (document: string, rule: string | null, failing: number, measured: number) =>
      `Regelprüfung: ${document} · ${rule !== null ? `Regel ${rule}` : "alle Regeln"} · ${!measured ? "nichts gemessen" : `${failing} von ${measured} ${plural(measured, "Wohnung", "Wohnungen")} ${plural(failing, "erfüllt", "erfüllen")} sie nicht`}`,
  ],
  /** the 3D view's paint of the table shown (studio/complyMarks.ts `complyPaint`): its title and the two ends */
  paintTitle: [(document: string) => `Compliance: ${document}`, (document: string) => `Regelprüfung: ${document}`],
  passes: ["passes", "erfüllt"],
  tagTitle: [
    (apt: string, room: string | null) => `${apt}${room ? ` · ${room}` : ""}: click selects ${room ? "the room" : "the apartment"} for the chat, Shift adds`,
    (apt: string, room: string | null) => `${apt}${room ? ` · ${room}` : ""}: Klick wählt ${room ? "den Raum" : "die Wohnung"} für den Chat, Umschalt fügt hinzu`,
  ],
  // ---- the always-on mark of an apartment whose interior in use does not comply (studio/failMarks.ts) ----------------
  /** the hover of its tag: "F3-01 does not comply: no WC; living area 111.87 m², at most 105" */
  failTitle: [(apt: string, reasons: string) => `${apt} does not comply: ${reasons}`, (apt: string, reasons: string) => `${apt} erfüllt die Kriterien nicht: ${reasons}`],
  failLayer: ["Does not comply", "Kriterien nicht erfüllt"],
  failLayerTitle: [
    "The apartments whose interior in use does not comply with the criteria, on the plan",
    "Die Wohnungen, deren eingesetzter Grundriss die Kriterien nicht erfüllt, im Grundriss",
  ],
  layer: ["Compliance", "Regelprüfung"],
  layerTitle: ["Where the design fails the rules of the compliance check shown, on the plan", "Wo der Entwurf die Regeln der angezeigten Regelprüfung nicht erfüllt, im Grundriss"],
  offStale: [
    "Made before the last change of the criteria or the interiors in use. Ask to check again.",
    "Vor der letzten Änderung der Kriterien oder der eingesetzten Grundrisse erstellt. Bitte erneut prüfen lassen.",
  ],
  offNewer: ["A newer check stands below: that one can be shown.", "Weiter unten steht eine neuere Prüfung: Diese lässt sich anzeigen."],
  offNoRule: ["None of the rules was checked, so there is nothing to show.", "Keine der Regeln wurde geprüft, daher gibt es nichts anzuzeigen."],
  tableGone: ["the compliance table is no longer in the chat", "die Tabelle der Regelprüfung steht nicht mehr im Chat"],
});
