// How it works in German (texts/how.ts, ui rule 31): one document per language, built from one table. English reads as
// it did; German keeps the lengths of ui's format, says each value in its own way, and the page with its drawings
// renders in German without an English word of the studio's left in it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { About, HowItWorksPage } from "@spatialtimber/ui";
import { setLang, textsIn } from "@spatialtimber/ui/src/lang";
import type { Lang } from "@spatialtimber/ui/src/lang";
import { STUDIO_HOW, STUDIO_STAGES, studioHow, studioStages } from "../src/how";
import { FigApartment, FigMix, FigWalls } from "../src/howFigures";
import { STUDIO_LINKS } from "../src/links";
import { HOW } from "../src/texts/how";

const german = <R,>(f: () => R): R => {
  setLang("de");
  try {
    return f();
  } finally {
    setLang("en");
  }
};
const atMost = (s: string, n: number, what: string) => assert.ok(s.length <= n, `${what}: ${s.length} > ${n}: ${s}`);

test("the table: English as it was written in the page, German whole and with its own numbers", () => {
  const en = textsIn(HOW, "en"), de = textsIn(HOW, "de");
  assert.equal(en.headline, "From a rooftop to a furnished, checked timber extension");
  assert.equal(de.headline, "Vom Dach zur möblierten, geprüften Aufstockung in Holz");
  assert.equal(en.metres1(20.39), "20.4 m");
  assert.equal(de.metres1(20.39), "20,4 m");
  assert.equal(en.spanNote(6.25), "span at most 6.25 m");
  assert.equal(de.spanNote(6.25), "Spannweite höchstens 6,25 m");
  assert.equal(en.fitComply(9, 4), "9 fit, 4 comply");
  assert.equal(de.fitComply(9, 4), "9 passen, 4 erfüllen die Kriterien");
  assert.equal(en.of100(97.71), "97.7 of 100");
  assert.equal(de.of100(97.71), "97,7 von 100");
  assert.equal(en.highestNote(2.3502), "in the slab; 2.35 with the apartment walls alone");
  assert.equal(de.highestNote(2.3502), "in der Decke; 2,35 allein mit den Wänden der Wohnungsumrisse");
  assert.equal(en.predictionsNote(0.5), "in 0.5 s on the graphics card");
  assert.equal(de.predictionsNote(0.5), "in 0,5 s auf der Grafikkarte");
  assert.equal(en.inArchiveValue, "1,762");
  assert.equal(de.inArchiveValue, "1762");
  assert.equal(en.metres(2.5), "2.5 m");
  assert.equal(de.metres(2.5), "2,5 m");
  assert.equal(de.metres(10), "10 m");
  assert.deepEqual([en.room("Open kitchen"), en.roomShort("Open kitchen"), en.roomShort("Living room"), en.room("Corridor")], ["Open kitchen", "Kitchen", "Living", "Corridor"]);
  assert.deepEqual([de.room("Open kitchen"), de.roomShort("Open kitchen"), de.roomShort("Living room"), de.room("Corridor")], ["Offene Küche", "Küche", "Wohnzimmer", "Flur"]);
  assert.deepEqual([en.source("stretched"), de.source("stretched"), de.source("none")], ["archive, stretched", "Archiv, angepasst", "leer"]);
  assert.match(en.s1Text(20.39), /the base is 20\.4 m above the ground/);
  assert.match(de.s1Text(20.39), /liegt die Basis 20,4 m über dem Gelände/);
  assert.match(en.s7Text(216.25, 281.875, 0.9628, 2.3502), /216 of 282 m of interior wall need not carry, and the highest value in the building is 0\.96\. With the apartment walls alone it would be 2\.35\.$/);
  assert.match(de.s7Text(216.25, 281.875, 0.9628, 2.3502), /müssen 216 von 282 m Innenwand nicht tragen, und der höchste Wert im Gebäude ist 0,96\. Allein mit den Wänden der Wohnungsumrisse wären es 2,35\.$/);
});

test("the English page is the source; both languages keep ui's lengths and counts", () => {
  assert.deepEqual(studioStages("en").map((s) => [s.title, s.text, s.steps, s.measured]), STUDIO_STAGES.map((s) => [s.title, s.text, s.steps, s.measured]));
  assert.equal(STUDIO_HOW.headline, textsIn(HOW, "en").headline);
  for (const l of ["en", "de"] as Lang[]) {
    const h = studioHow(l), stages = studioStages(l);
    atMost(h.headline, 60, `${l} headline`);
    atMost(h.lead ?? "", 400, `${l} lead`);
    assert.equal(h.kind, "Procedure");
    assert.equal(h.sections.length, 6);
    for (const x of h.sections) { atMost(x.title, 40, `${l} section title`); atMost(x.short ?? "", 24, `${l} section short`); }
    assert.equal(stages.length, 7);
    for (const st of stages) {
      atMost(st.title, 40, `${l} stage title`);
      atMost(st.text, 500, `${l} stage text`);
      for (const s of st.steps ?? []) atMost(s, 120, `${l} step`);
      for (const m of st.measured ?? []) { atMost(m.label, 28, `${l} measured label`); atMost(m.value, 40, `${l} measured value`); atMost(m.note ?? "", 120, `${l} measured note`); }
      assert.ok(!/\u2014/.test(st.text + (st.steps ?? []).join("")), "no em dash");
    }
    // the stages follow each other in the same order and with the same number of steps and measures
    assert.deepEqual(stages.map((s) => [s.by === STUDIO_STAGES[stages.indexOf(s)].by || l === "de", s.steps?.length, s.measured?.length]), STUDIO_STAGES.map((s) => [true, s.steps?.length, s.measured?.length]));
  }
  const t = textsIn(HOW, "de");
  for (const k of ["factTools", "factArchive", "factComplying", "factGrid"] as const) atMost(t[k], 60, `de ${k}`);
  // the values of the example are the same numbers in both languages
  const digits = (s: string) => (s.match(/\d+(?:[.,]\d+)?/g) ?? []).map((x) => x.replace(/[.,]/g, ""));
  const en = studioStages("en"), de = studioStages("de");
  en.forEach((s, i) => (s.measured ?? []).forEach((m, j) => assert.deepEqual(digits(de[i].measured![j].value), digits(m.value), `${s.title}: ${m.label}`)));
});

test("the page renders in German, drawings included, and in English as before", () => {
  const page = (l: Lang) => renderToStaticMarkup(createElement(HowItWorksPage, { app: "studio", how: studioHow(l), onClose() {} }));
  const en = page("en");
  assert.match(en, /From a rooftop to a furnished, checked timber extension/);
  assert.match(en, /Storey 1 · 4 apartments/);
  assert.match(en, /35\.625 m · 57 grid cells/);
  assert.match(en, /aria-label="Apartment F2-02 close up: rooms, walls and doors"/);
  assert.match(en, />1r</);
  assert.ok(!/Geschoss|Wohnung|Grundriss/.test(en), "no German in the English page");
  const de = german(() => page("de"));
  assert.match(de, /Vom Dach zur möblierten, geprüften Aufstockung in Holz/);
  assert.match(de, /Geschoss 1 · 4 Wohnungen/);
  assert.match(de, /35,625 m · 57 Rasterfelder/);
  assert.match(de, /aria-label="Wohnung F2-02 aus der Nähe: Räume, Wände und Türen"/);
  assert.match(de, />1 Zi\.</);
  assert.match(de, />Regelbasiertes Verfahren</);      // ui says the kinds
  assert.match(de, />Regeln und ein trainiertes Modell</);
  assert.match(de, /So funktioniert es/);
  // the tools keep their public names
  for (const name of ["Apartment Mix", "Apartment Archive", "Furnisher", "Layout Generator", "Structure Check", "Design Studio"]) assert.ok(de.includes(name), name);
  // none of the page's English is left: the words that only the English document has
  // what a visitor reads or hears: the text and the labels of the drawings, without the papers' published titles
  const read = [...de.matchAll(/aria-label="([^"]*)"/g)].map((m) => m[1]).join(" | ") + " | " + de.replace(/<a [^>]*>.*?<\/a>/g, "").replace(/Rooftop Chess[^<]*|Modular Cross-scale[^<]*/g, "").replace(/<[^>]*>/g, " | ");
  for (const w of [" the ", " and ", " of ", "storey", "Storey", "apartment", "interior", "walls", "Walls", "carry", "furnish", "measured", "outline"]) {
    const at = read.indexOf(w);
    assert.equal(at, -1, `"${w}" in the German page: ${read.slice(Math.max(0, at - 60), at + 60)}`);
  }
});

test("a drawing alone follows the language shown; the About sheet names the studio's links in German", () => {
  const draw = (c: Parameters<typeof createElement>[0]) => renderToStaticMarkup(createElement(c as never));
  assert.match(draw(FigMix), /Share of the apartments/);
  assert.match(draw(FigWalls), /0\.95 · limit 1\.0/);
  assert.match(draw(FigApartment), />Living<\/text>.*>6\.3 m²</s);
  german(() => {
    assert.match(draw(FigMix), /Anteil an den Wohnungen.*>2 Zi\.<.*Balken: kleinste bis größte · Punkt: Ziel/s);
    assert.match(draw(FigWalls), /höchster Wert im Geschoss.*0 ungenutzt.*0,95 · Grenze 1,0.*trägt nichts/s);
    assert.match(draw(FigApartment), />Wohnzimmer<\/text>.*>Flur <tspan[^>]*>6,3 m²</s);
    const about = renderToStaticMarkup(createElement(About, { app: "studio", links: STUDIO_LINKS, onClose() {} }));
    assert.match(about, /Der Quellcode des Design Studio/);
    assert.match(about, /Die Bibliothek des Design Studio/);
  });
  assert.deepEqual(STUDIO_LINKS.map((l) => l.title), ["The Design Studio's code", "The Design Studio's library"]);
});
