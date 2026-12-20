import test from "node:test";
import assert from "node:assert/strict";
import { missingGerman, textsIn } from "@spatialtimber/ui";
import { FALLBACK_IDS, T, fallbackLabel, hasGermanPiece } from "../src/texts";

// APP_RULES 27: every text a visitor reads has its German.
test("every text has its German", () => {
  assert.deepEqual(missingGerman(T), []);
});

// English is the source and reads as before; German is written whole, with the piece's article and case.
test("English reads as before, German says it whole", () => {
  const en = textsIn(T, "en"), de = textsIn(T, "de");
  assert.equal(en.rSmall(["Bed", "Wardrobe"]), "Bed and wardrobe fit only in a smaller variant");
  assert.equal(de.rSmall(["Bed", "Wardrobe"]), "Das Bett und der Kleiderschrank passen nur in einer kleineren Variante");
  assert.equal(en.mFree("Bed", "2.00 × 2.10", 3, 2.975, 3), "The bed itself fits (2.00 × 2.10 m). Its free area needs 3.00 m across, the room is 2.98 m: 3 cm short.");
  assert.equal(de.mFree("Bed", "2,00 × 2,10", 3, 2.975, 3), "Das Bett selbst passt (2,00 × 2,10 m). Die Bewegungsfläche braucht 3,00 m in der Breite, der Raum misst 2,98 m: Es fehlen 3 cm.");
  assert.equal(de.vOverlaps("Wardrobe"), "überschneidet den Kleiderschrank");
  assert.equal(de.takeOut("Sinc", "Bathroom"), "Den Waschtisch aus dem Bad nehmen");
  assert.equal(de.takeOut("Kitchen", "Kitchen"), "Die Küchenzeile aus der Küche nehmen");
  assert.equal(en.furnishedIn(5, 349), "5 rooms furnished in 349 ms");
  assert.equal(de.furnishedIn(1, 349), "1 Raum in 349 ms möbliert");
  // fallbacks: a smaller piece, a stand-in from another apartment type, two at once; the deduction as a range
  assert.equal(en.rFallback([{ a: "Bathtube160", b: "Bathtube" }], 2), "A smaller bathtub 1.60 m instead of the bathtub, 2 points off");
  assert.equal(de.rFallback([{ a: "Bathtube160", b: "Bathtube" }], 2), "Badewanne 1,60 m statt Badewanne, 2 Punkte Abzug");
  assert.equal(en.rFallback([{ a: "Sofa", b: "Sofa", from: 2 }], 5), "The sofa of a 2-room apartment, 5 points off");
  assert.equal(de.rFallback([{ a: "Sofa", b: "Sofa", from: 2 }, { a: "Dining", b: "Dining", from: 3 }], 10), "Sofa einer 2-Zimmer-Wohnung und Esstisch einer 3-Zimmer-Wohnung, 10 Punkte Abzug");
  assert.equal(en.howFallbackText(2, 15), "a smaller piece when one fits nowhere, 2 to 15 points off");
  assert.equal(de.howFallbackText(2, 2), "ein kleineres Möbelstück, wenn eines nirgends passt, 2 Punkte Abzug");
});

// The engine's piece names and fallback rules (furniture set furnisher-8b81e91) each have their German.
test("every piece and fallback rule of the engine has its German", () => {
  for (const n of ["Bathtube", "Bathtube160", "Bed", "Bed160", "Bed295", "Dining", "Dining4", "DiningC", "Kitchen", "Kitchen220", "Kitchen230", "Shower", "Sinc", "Sinc112", "Sofa", "SofaC", "Toilet", "Wardrobe"])
    assert.ok(hasGermanPiece(n), n);
  assert.deepEqual(FALLBACK_IDS.sort(), ["bathtub-160", "children-bed-end-80", "double-bed-160", "kitchen-220", "kitchen-L-230", "kitchen-of-3-rooms", "kitchen-of-3-rooms-L-230",
    "living-sofa-compact", "living-compact", "living-sofa-alone", "living-sofa-no-armchair", "living-table-4-sofa-compact", "living-table-5-sofa-compact",
    "living-table-4-sofa-no-armchair", "living-table-5-sofa-no-armchair", "living-smallest"].sort());
  assert.equal(fallbackLabel("kitchen-220", "kitchen counter 2.20 m (instead of 2.40 m)", "en"), "kitchen counter 2.20 m (instead of 2.40 m)");
  assert.equal(fallbackLabel("unknown", "as the engine says", "de"), "as the engine says");
});
