// The furniture pieces by the furniture engine's ids, in English and German: one table for the Furnisher's page and
// for the name table `piece` of stc's sentences (asked by the studio, 2026-12-18; the names are the Furnisher's).
// `g` is the German grammatical gender, for a tool that writes an article before the name.
import { getLang } from "./lang";
import type { Lang } from "./lang";

export type Piece = { en: string; de: string; g: "m" | "f" | "n" };
export const PIECES: Readonly<Record<string, Piece>> = {
  Bed: { en: "Bed", de: "Bett", g: "n" },
  Bed160: { en: "Double bed 1.60 m", de: "Doppelbett 1,60 m", g: "n" },
  Bed295: { en: "Bed, shorter free strip", de: "Bett mit kürzerem Freistreifen", g: "n" },
  Wardrobe: { en: "Wardrobe", de: "Kleiderschrank", g: "m" },
  Sofa: { en: "Sofa", de: "Sofa", g: "n" },
  SofaC: { en: "Sofa, smaller free area", de: "Sofa mit kleinerer Bewegungsfläche", g: "n" },
  Dining: { en: "Dining table", de: "Esstisch", g: "m" },
  DiningC: { en: "Dining table, smaller free area", de: "Esstisch mit kleinerer Bewegungsfläche", g: "m" },
  Dining4: { en: "Dining table for 4", de: "Esstisch für 4 Personen", g: "m" },
  Kitchen: { en: "Kitchen", de: "Küchenzeile", g: "f" },
  Kitchen220: { en: "Kitchen 2.20 m", de: "Küchenzeile 2,20 m", g: "f" },
  Kitchen230: { en: "L kitchen 2.30 m", de: "L-Küche 2,30 m", g: "f" },
  Bathtube: { en: "Bathtub", de: "Badewanne", g: "f" },
  Bathtube160: { en: "Bathtub 1.60 m", de: "Badewanne 1,60 m", g: "f" },
  Shower: { en: "Shower", de: "Dusche", g: "f" },
  Toilet: { en: "Toilet", de: "WC-Becken", g: "n" },
  Sinc: { en: "Washbasin", de: "Waschtisch", g: "m" },
  Sinc112: { en: "Washbasin, smaller free area", de: "Waschtisch mit kleinerer Bewegungsfläche", g: "m" },
  Desk: { en: "Desk", de: "Schreibtisch", g: "m" },
};
/** A piece's name in language `l`; an unknown id is split at its capitals and digits ("CornerDesk" → "Corner Desk"). */
export function pieceName(id: string, l: Lang = getLang()): string {
  const p = PIECES[id];
  return p ? p[l] : id.replace(/([a-z])([A-Z0-9])/g, "$1 $2");
}
/** The pieces as a name table in language `l`, for `serverText`'s names: `{ piece: pieceNames(l) }`. */
export function pieceNames(l: Lang = getLang()): Record<string, string> {
  return Object.fromEntries(Object.entries(PIECES).map(([k, p]) => [k, p[l]]));
}
