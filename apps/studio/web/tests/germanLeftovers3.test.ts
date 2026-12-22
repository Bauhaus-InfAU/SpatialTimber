// The German leftovers, third round: the server's words that reach the page with their codes are said in the language
// shown. The answers are the server's own (tests/fixtures/german_leftovers3.json, written and held by the server's test
// `tests/unit/test_words.py`: a plan's check file through `sheet._check_codes`, a row of the Performance panel through
// `perf.text_codes`, a compliance table through `comply.text_codes`); the German is stc's table as it stands.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setLang, textsIn } from "@spatialtimber/ui/lang";
import { setServerTables } from "../src/texts/server";
import type { Code } from "../src/texts/server";
import { checkRows, verdictWord } from "../src/studio/sheet";
import { PERF } from "../src/texts/performance";
import { stateWords } from "../src/studio/perfView";
import { complianceNotes, complianceOf, failWords, limitWords, ruleName, ruleWhy } from "../src/studio/compliance";
import { complyPaint, complyUnits } from "../src/studio/complyMarks";

type Tables = { sentences: Record<string, string>; names: Record<string, Record<string, string>> };
const read = <T,>(rel: string): T => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8")) as T;
const stc = (l: string) => read<Tables>(`../../../../stc/src/stc/text/${l}.json`);
type Line = { file: string; id: string; verdict: string; why: string; why_code: Code; why_codes: Code[] };
type Entry = { state: string; why: string; why_code: Code };
const FX = read<{ check: { lines: Line[] }; perf: Entry[]; card: Record<string, unknown> }>("./fixtures/german_leftovers3.json");

const german = <R,>(f: () => R): R => {
  setServerTables({ lang: "de", sentences: stc("de").sentences, names: stc("de").names });
  setLang("de");
  try {
    return f();
  } finally {
    setLang("en");
  }
};

const SIZES_DE =
  "das Möblierungsprogramm bringt alle Möbel dieses Raumtyps in Räumen von 7 x 8 oder 8 x 7 unter (Tür in einer Ecke) und in Räumen von 8 x 7 oder 7 x 9 (Tür in der Wandmitte); Angaben in Rasterfeldern, entlang der Fensterwand x Tiefe, Tür gegenüber der Fensterwand";

test("the Check tab: a rule's status line, a zone line's rows and a goal's measures in the language shown", () => {
  const d = { proposal: "J1/F1-01/A", lines: {}, check: { valid: false, target: false, failures: [], lines: FX.check.lines } } as unknown as Parameters<typeof checkRows>[0];
  // English: the checker's words as they are
  assert.deepEqual(checkRows(d).map((r) => r.why), FX.check.lines.map((l) => l.why));
  const de = german(() => checkRows(d).map((r) => r.why));
  assert.deepEqual(de, [
    "R1: erfüllt",
    "R2, R3: nicht erfüllt, erfüllt: Bad „c“: 3,1 m², Mindestwert 3,42 m²",
    "R3: nicht erfüllt: Flur „h“: 0,47 m breit, Mindestwert 1,1 m; Küche „c“: 1,1 m breit, Mindestwert 2,35 m",
    "R1: nicht erfüllt: 2 Küchen, das Kriterium verlangt genau 1; Räume, die die Tabelle in einer 2-Zimmer-Wohnung nicht zulässt: Kinderzimmer, WC",
    "R1: nicht erfüllt: WC fehlt (Tabelle Raumtypen, 5-Zimmer-Wohnung); Zonen: Loggia: 0 vorhanden, die Tabelle verlangt 1 (5-Zimmer-Wohnung)",
    `D1a: nicht erfüllt: Wohnzimmer „b“: kein Platz für: Sofa; ${SIZES_DE} (Ziel der Vorgaben: gültig, alle möblierten Räume vollständig möbliert, Punktzahl nicht unter dem Schwellenwert)`,
    "Loggia „g“: keine Fassade bekannt, weil die Vorgaben keine Wandarten nennen; Loggia „h“: keine Fassade bekannt, weil die Vorgaben keine Wandarten nennen",
    "Loggia „b“: 4,375 m Fassade (N 2,5 m, O 1,875 m)",
    "Loggia „g“: Zugang von „e“ (Schlafzimmer), das Kriterium verlangt den Zugang von: Wohnzimmer",
    "zoning-paths: der Grundriss hat kein Schlaf- oder Kinderzimmer; door-depth: der Erschließungsgraph hat keinen Raum am Eingang",
    "der Wert wird ausgewiesen; ein Ziel wird nicht als erfüllt oder nicht erfüllt gewertet",
    "KOPEN: nicht anwendbar, weil der Grundriss keine separate Küche hat (keine Küche oder nur offene Küchen)",
    // a part no row reads (a room type the tables do not have): the whole line as the checker wrote it
    "R2: fail: Loft 'c' 3.1 m² is below 3.42 m²",
  ]);
  // a check file of a server before the parts: the one code beside the words, as before
  const before = { ...d, check: { ...(d as { check: object }).check, lines: FX.check.lines.map(({ why_codes: _x, ...l }) => l) } } as unknown as Parameters<typeof checkRows>[0];
  const old = german(() => checkRows(before).map((r) => r.why));
  assert.equal(old[0], "R1: pass");
  assert.equal(old[10], de[10]);
});

test("the Performance panel: why a design rule does not apply is said once, in both languages", () => {
  const words = (e: Entry) => stateWords(e as Parameters<typeof stateWords>[0]);
  const [kopen, bedl, none, loggia] = FX.perf;
  assert.equal(words(kopen), "does not apply (KOPEN: the plan has no separate kitchen (none, or every kitchen open))");
  assert.equal(words(bedl), "does not apply (BEDL: the plan has no bedroom or no children's room)");
  assert.equal(words(none), "does not apply (ENTH: the plan has no room it concerns)");
  assert.equal(words(loggia), "does not apply (the plan has no loggia)");
  german(() => {
    assert.equal(words(kopen), "nicht anwendbar (KOPEN: der Grundriss hat keine separate Küche (keine Küche oder nur offene Küchen))");
    assert.equal(words(bedl), "nicht anwendbar (BEDL: der Grundriss hat kein Schlafzimmer oder kein Kinderzimmer)");
    assert.equal(words(none), "nicht anwendbar (ENTH: der Grundriss hat keinen Raum, den die Regel betrifft)");
    assert.equal(words(loggia), "nicht anwendbar (Grundriss ohne Loggia)");
    for (const e of FX.perf) assert.doesNotMatch(words(e), /nicht anwendbar.*nicht anwendbar|not applicable/);
  });
  // every reason why a measure has no value for an apartment comes with a code the German table has
  const de = stc("de").sentences;
  for (const e of FX.perf) assert.ok(e.why_code?.code && de[e.why_code.code], e.why);
});

test("the chat's compliance table: a limit of table cells, why a rule is not checked, why an apartment is left out", () => {
  const c = complianceOf(FX.card)!;
  const [cells, noCheck, agent] = c.rules;
  // English: as sent
  assert.equal(limitWords(cells.limit!, cells.limitCodes), "Loggia, number in every apartment 1; Loggia, minimum area 3.75 m²; Storage room, may be drawn yes; WC, number in 4 room apartments 1");
  assert.equal(ruleWhy(noCheck), noCheck.why);
  assert.equal(ruleName({ name: "Storage room", criterion: "programme-rooms" }), "Storage room");
  assert.equal(ruleWhy(agent), "the studio draws no lift");
  assert.equal(complianceNotes(c).at(-1), "Without an interior in use: F1-03 (12 interiors of this shape, none complies; 3 more do not comply on their own shape and were not tried), F1-04 (its interior cannot be read), F1-05, F1-06 (a reason nobody wrote a code for).");
  assert.equal(failWords(cells.failing[0]), "R1: fail: 2 kitchens where the line asks for exactly 1");
  german(() => {
    assert.equal(limitWords(cells.limit!, cells.limitCodes), "Loggia, Anzahl in jeder Wohnung 1; Loggia, Mindestfläche 3,75 m²; Abstellraum, darf gezeichnet werden: ja; WC, Anzahl in 4-Zimmer-Wohnungen 1");
    assert.equal(limitWords("2 m", noCheck.limitCodes), "2 m");
    // a rule named by a row of the room tables: the row's German name; a name no table knows stays
    assert.equal(ruleName({ name: "Storage room", criterion: "programme-rooms" }), "Abstellraum");
    assert.equal(ruleName({ name: "Winter garden", criterion: "programme-rooms" }), "Winter garden");
    assert.equal(ruleWhy(noCheck), "das Design Studio hat keine Prüfung, die dieses Kriterium auswertet: für dieses Kriterium gibt es keine Prüfung (vom Projekt hinzugefügt oder unter neuer Kennung umformuliert); der Entwurfsagent beurteilt es");
    // the rule without a line carries the agent's own words: as written
    assert.equal(ruleWhy(agent), "the studio draws no lift");
    assert.equal(
      complianceNotes(c).at(-1),
      "Ohne eingesetzten Grundriss: F1-03 (12 Grundrisse dieses Zuschnitts, keiner erfüllt die Kriterien; 3 weitere erfüllen die Kriterien auf ihrem eigenen Zuschnitt nicht und wurden nicht eingesetzt), F1-04 (der Grundriss ist nicht lesbar), F1-05, F1-06 (a reason nobody wrote a code for).",
    );
    assert.equal(failWords(cells.failing[0]), "2 Küchen, das Kriterium verlangt genau 1");
    // the furniture's words, cut by the server at their greatest length: the parts that are whole
    assert.equal(failWords(cells.failing[1]), `Wohnzimmer „b“: kein Platz für: Sofa; ${SIZES_DE}; WC „w“: kein Platz für: Waschtisch`);
    // the apartments not checked, as the marks on the plan name them
    assert.deepEqual(complyUnits({ card: c, rule: null }).unchecked.map((x) => x.why), [
      "kein Grundriss eingesetzt: 12 Grundrisse dieses Zuschnitts, keiner erfüllt die Kriterien; 3 weitere erfüllen die Kriterien auf ihrem eigenen Zuschnitt nicht und wurden nicht eingesetzt",
      "der Grundriss ist nicht lesbar",
      "kein Grundriss eingesetzt",
      "no interior in use: a reason nobody wrote a code for",
    ]);
  });
});

test("the 3D view's paint of a compliance table: its title and both ends in the language shown", () => {
  const c = complianceOf(FX.card)!;
  const en = complyPaint({ card: c, rule: null });
  assert.equal(en.title, "Compliance: WFB 2023");
  assert.deepEqual(en.ends, { poor: "fails", good: "passes" });
  assert.equal(en.line, "compliance");
  const de = german(() => complyPaint({ card: c, rule: null }));
  assert.equal(de.title, "Regelprüfung: WFB 2023");
  assert.deepEqual(de.ends, { poor: "nicht erfüllt", good: "erfüllt" });
  assert.equal(de.line, "compliance");
  assert.deepEqual(de.units.map((u) => u.apartment), en.units.map((u) => u.apartment));
});

test("the legend chip of a measure on the plan: the words the page writes, and a goal's status on the Check tab", () => {
  const en = textsIn(PERF, "en"), de = textsIn(PERF, "de");
  assert.equal(en.legendColoured("Open hall", 22), "Open hall: 22 coloured");
  assert.equal(de.legendColoured("Offener Flur", 22), "Offener Flur: 22 eingefärbt");
  assert.equal(en.legendDraft("F2-03"), "F2-03 draft");
  assert.equal(de.legendDraft("F2-03"), "F2-03 Zwischenstand");
  assert.equal(verdictWord("reported"), "reported");
  german(() => assert.equal(verdictWord("reported"), "ausgewiesen"));
});
