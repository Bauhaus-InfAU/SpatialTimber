// The language mechanism (lang.ts): numbers per language, text tables, the link that carries the language, and that
// ui itself has German for every text it writes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { num, pct, texts, textsIn, missingGerman, withLang, plural, when, getLang, list, unit, duration, money, fixLang, fixedLang, setLang } from "../src/lang";
import { fillTemplate, serverText, missingCodes } from "../src/codes";
import type { CodeParam, NameTables } from "../src/codes";
import { aptType, roomLabel, roomName } from "../src/plan";

test("numbers: decimal comma in German; thousands in English from 1,000 on, in German from 10 000 on", () => {
  assert.equal(num(2136, 0, "en"), "2,136");
  assert.equal(num(999, 0, "en"), "999");
  assert.equal(num(2136, 0, "de"), "2136");
  assert.equal(num(72.45, 1, "en"), "72.5");
  assert.equal(num(72.45, 1, "de"), "72,5");
  assert.equal(num(1250, 0, "de"), "1250");
  assert.equal(num(12500, 0, "de"), "12.500");
  assert.equal(num(12500, 0, "en"), "12,500");
  assert.equal(num(Number.NaN, 1, "de"), "–");
  assert.equal(pct(0.375, 1, "de"), "37,5 %");
  assert.equal(pct(0.42, 0, "en"), "42 %");
});

test("dates: German and English", () => {
  const d = new Date(2027, 0, 11, 10, 5);
  assert.equal(when(d, "time", "de"), "10:05");
  assert.equal(when(d, "date", "de"), "11. Januar 2027");
  assert.equal(when(d, "date", "en"), "11 January 2027");
});

test("text tables: both languages, functions, missing German", () => {
  const T = texts({ run: ["Run", "Berechnen"], n: [(k: number) => `${k} ${plural(k, "room", "rooms")}`, (k: number) => `${k} ${plural(k, "Raum", "Räume")}`], later: ["Later", null] });
  assert.equal(getLang(), "en");
  assert.equal(textsIn(T, "de").run, "Berechnen");
  assert.equal(textsIn(T, "de").n(1), "1 Raum");
  assert.equal(textsIn(T, "de").n(3), "3 Räume");
  assert.equal(textsIn(T, "en").n(3), "3 rooms");
  assert.equal(textsIn(T, "de").later, "Later");
  assert.deepEqual(missingGerman(T), ["later"]);
});

test("a link carries the language", () => {
  assert.equal(withLang("http://127.0.0.1:8765/", "de"), "http://127.0.0.1:8765/?lang=de");
  assert.equal(withLang("http://127.0.0.1:8765/?a=1#x", "en"), "http://127.0.0.1:8765/?a=1&lang=en#x");
});

test("names: rooms and apartment types", () => {
  assert.equal(roomName("Living room", "de"), "Wohnzimmer");
  assert.equal(roomName("Living room", "en"), "Living room");
  assert.equal(roomName("Sauna", "de"), "Sauna");
  assert.equal(roomLabel("Storage room", "Storage room", "de"), "Abstellraum");
  assert.equal(roomLabel("Storage room 2", "Storage room", "de"), "Abstellraum 2");
  assert.equal(roomLabel("Loggia", "Loggia", "de"), "Loggia");
  assert.equal(aptType("2r", "de"), "2 Zi.");
  assert.equal(aptType("2r", "de", true), "2-Zimmer-Wohnung");
  assert.equal(aptType("2r", "en"), "2r");
});

test("ui writes no text without German", () => {
  const files: string[] = [];
  const walk = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.tsx?$/.test(e.name)) files.push(p); } };
  walk(join(import.meta.dirname, "..", "src"));
  const open = files.filter((f) => /,\s*null\]/.test(readFileSync(f, "utf8").replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, "")));
  assert.deepEqual(open, []);
});

test("lists, units, durations, money", () => {
  assert.equal(list(["A", "B", "C"], "de"), "A, B und C");
  assert.equal(list(["A", "B"], "en", true), "A or B");
  assert.equal(list(["A"], "de"), "A");
  assert.equal(unit(40, 2, "m", "de"), "40,00 m");
  assert.equal(duration(45), "45 s");
  assert.equal(duration(150), "2 min 30 s");
  assert.equal(duration(4800), "1 h 20 min");
  assert.equal(money(1250, 0, "de").replace(/\s/g, " "), "1.250 €");
  assert.equal(money(1250, 0, "en"), "€1,250");
});

test("a server's sentence: English as sent, German by code", () => {
  const de = { overloaded: "{n} Wände überlastet, höchste Ausnutzung {u} %" };
  const m = { text: "3 walls overloaded, highest utilisation 127.5 %", code: "overloaded", params: { n: 3, u: 127.5 } };
  assert.equal(serverText(m, de, "en"), m.text);
  assert.equal(serverText(m, de, "de"), "3 Wände überlastet, höchste Ausnutzung 127,5 %");
  assert.equal(serverText({ text: "Unknown" }, de, "de"), "Unknown");
  assert.deepEqual(missingCodes({ overloaded: "", other: "" }, de), ["other"]);
});

test("templates: the golden examples shared with stc", () => {
  const g = JSON.parse(readFileSync(join(import.meta.dirname, "lang-golden.json"), "utf8")) as { names: Record<"en" | "de", NameTables>; sentences: Record<"en" | "de", Record<string, string>>; cases: { tpl: string; params: Record<string, CodeParam>; lang: "en" | "de"; out: string }[] };
  for (const c of g.cases) assert.equal(fillTemplate(c.tpl, c.params, c.lang, g.names[c.lang], g.sentences[c.lang]), c.out, c.tpl);
});

// last in this file: it fixes the module's language for the rest of the run
test("fixLang: one language whatever the switch says", () => {
  assert.equal(fixedLang(), null);
  fixLang("en");
  setLang("de");
  assert.equal(getLang(), "en");
  assert.equal(fixedLang(), "en");
});
