// Which apartments a run of Apartments places (IN106 (3), T028, H342): "only the missing" (the default; the server's
// fill scope `empty`) or "the missing and every unlocked one" (`unlocked`). Locked apartments stay as they are under
// both (the one lock rule, `stc_studio.locks`). One control holds the choice (H352, H341's leftover d): the
// Apartments card's "Place" (`pipeline.json` `apartments.place`, stored with the project); the stand-in on the plan
// (H342's PlaceChoice, kept in the browser) is gone, and a run reads the card's setting (ui/useRun.ts).
export type PlaceScope = "empty" | "unlocked";

/** The scope a run of Apartments sends: the chosen one; "again" (every apartment has an interior and the step is run
 *  once more) re-places the unlocked ones as before. */
export function scopeForRun(chosen: PlaceScope, again: boolean, apartments: number, withDesign: number): PlaceScope {
  if (chosen === "unlocked") return "unlocked";
  return again && apartments > 0 && withDesign >= apartments ? "unlocked" : "empty";
}

/** The two choices in words (the card's control), and what each does (its title). */
// No part of the page shows them any more: the card's one switch words the choice (texts/steps.ts `alsoRedo`).
export const PLACE_WORDS: Record<PlaceScope, string> = { empty: "only the missing", unlocked: "the missing and every unlocked one" };      // not-text: not shown, see above
export const PLACE_TITLES: Record<PlaceScope, string> = {
  empty: "The apartments without an interior (taken out or never filled); every other interior stays",      // not-text: not shown
  unlocked: "Also every unlocked apartment again, around the locked ones",      // not-text: not shown
};
