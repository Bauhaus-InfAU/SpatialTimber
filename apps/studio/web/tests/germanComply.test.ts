// The German of the compliance marks on the plan (texts/comply.ts): English reads as before, German whole.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setLang, textsIn } from "@spatialtimber/ui/src/lang";
import { COMPLY as T } from "../src/texts/comply";
import { numberWords, reasonWords, shortWords } from "../src/studio/complyMarks";
import type { FailingRoom } from "../src/studio/compliance";
import { complyLayer } from "../src/ui/ComplyLayer";

const german = <R,>(f: () => R): R => {
  setLang("de");
  try {
    return f();
  } finally {
    setLang("en");
  }
};
const room = (over: Partial<FailingRoom>): FailingRoom => ({ apartment: "F1-04", room: "hall", name: "Hall", measured: 12.5, limit: 11, unit: "m²", words: "the hall is too large", ...over }) as FailingRoom;

test("the table: English as it was written in the files, German whole", () => {
  const en = textsIn(T, "en"), de = textsIn(T, "de");
  assert.equal(en.legend("MBO", "3.2", 3, 18), "Compliance: MBO · rule 3.2 · 3 of 18 apartments fail");
  assert.equal(en.legend("MBO", null, 1, 18), "Compliance: MBO · all rules · 1 of 18 apartments fails");
  assert.equal(en.legend("MBO", null, 1, 1), "Compliance: MBO · all rules · 1 of 1 apartment fails");
  assert.equal(en.legend("MBO", null, 0, 0), "Compliance: MBO · all rules · nothing measured");
  assert.equal(de.legend("MBO", "3.2", 3, 18), "Kriterienprüfung: MBO · Regel 3.2 · 3 von 18 Wohnungen erfüllen sie nicht");
  assert.equal(de.legend("MBO", null, 1, 18), "Kriterienprüfung: MBO · alle Regeln · 1 von 18 Wohnungen erfüllt sie nicht");
  assert.equal(en.nFail("F1-04", 2), "F1-04 · 2 fail");
  assert.equal(en.tagTitle("F1-04", "Hall"), "F1-04 · Hall: click selects the room for the chat, Shift adds");
  assert.equal(en.tagTitle("F1-04", null), "F1-04: click selects the apartment for the chat, Shift adds");
  assert.equal(de.tagTitle("F1-04", null), "F1-04: Klick wählt die Wohnung für den Chat, Umschalt fügt hinzu");
  assert.equal(de.numberWords(2.05, "times"), "2,05-fach");
  assert.equal(de.numberWords(9, "corners"), "9 Ecken");
  for (const k of Object.keys(en) as (keyof typeof en)[]) if (typeof en[k] === "string") assert.notEqual(en[k], de[k], String(k));
});

test("a tag's words follow the language shown when they are read", () => {
  assert.equal(numberWords(12.5, "m²"), "12.5 m²");
  assert.equal(reasonWords(room({})), "Hall 12.5 m², at most 11");
  assert.equal(reasonWords(room({ measured: 8, limit: 10 })), "Hall 8 m², at least 10");
  assert.equal(shortWords(room({})), "hall too large");
  assert.equal(shortWords(room({ unit: "times", measured: 2.05, limit: 2 })), "hall too long");
  assert.equal(shortWords(room({ unit: "points", measured: 40, limit: 60 })), "furniture score too low");
  assert.equal(shortWords(room({ name: null, room: null, unit: "m²", measured: 30, limit: 35 })), "apartment too small");
  assert.equal(complyLayer.label, "Compliance");
  german(() => {
    assert.equal(numberWords(12.5, "m²"), "12,5 m²");
    assert.equal(reasonWords(room({})), "Flur 12,5 m², höchstens 11");
    assert.equal(shortWords(room({})), "Flur zu groß");
    assert.equal(shortWords(room({ name: null, room: null, unit: "m²", measured: 30, limit: 35 })), "Wohnung zu klein");
    assert.equal(complyLayer.label, "Kriterienprüfung");
  });
});
